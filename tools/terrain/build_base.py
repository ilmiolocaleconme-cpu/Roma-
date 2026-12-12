"""Costruisce il terreno di base della fase 0 (Palatino, 3x3 km).

Fonte: Copernicus DEM GLO-30 (DSM a 30 m, include edifici e alberi).
Passi: ritaglio -> ricampionamento a 10 m -> rimozione edifici (apertura morfologica + smussatura)
-> correzioni storiche (data/terrain/correzioni_753ac.json) -> file binario letto dal nucleo.
Il nucleo porta poi la griglia a 2 m con interpolazione intera deterministica.

Uso: python3 -I tools/terrain/build_base.py <tile.tif> data/terrain/correzioni_753ac.json data/terrain/palatino_base.bin [anteprima.png]
"""
import json, math, struct, sys
import numpy as np
from PIL import Image

SOIL = {"tufo": 0, "argilla": 1, "alluvionale": 2, "fango": 3, "sabbia": 4}
VEG = {"nessuna": 0, "prato": 1, "macchia": 2, "bosco": 3, "canneto": 4}

def main():
    tif, corr_path, out_path = sys.argv[1:4]
    preview = sys.argv[4] if len(sys.argv) > 4 else None
    corr = json.load(open(corr_path, encoding="utf-8"))
    area = corr["area"]
    clat, clon = area["centro"]
    side = area["lato_m"]; cb = area["cella_base_m"]
    n = int(side // cb)  # 300 campioni a 10 m

    dem = np.array(Image.open(tif), dtype=np.float64)  # tile 1x1 grado, 3600 px
    m_lat = 111_320.0
    m_lon = 111_320.0 * math.cos(math.radians(clat))

    def geo_to_local(lat, lon):
        return ((lon - clon) * m_lon + side / 2, (lat - clat) * m_lat + side / 2)

    # coordinate dei campioni (x verso est, y verso nord, origine angolo sud-ovest)
    xs = (np.arange(n) + 0.5) * cb
    ys = (np.arange(n) + 0.5) * cb
    X, Y = np.meshgrid(xs, ys)
    lat = clat + (Y - side / 2) / m_lat
    lon = clon + (X - side / 2) / m_lon
    r = (42.0 - lat) * 3600 - 0.5
    c = (lon - 12.0) * 3600 - 0.5
    h = bicubic(dem, r, c)

    # 1. rimozione edifici e alberi: apertura (min poi max) su ~160 m, poi media
    h = grey_open(h, 8)
    h = box_blur(box_blur(h, 3), 2)

    soil = np.full((n, n), SOIL["tufo"], np.uint8)
    veg = np.full((n, n), VEG["bosco"], np.uint8)
    water = np.zeros((n, n), np.float64)
    # pianure basse: alluvionali e a prato; colli: tufo e bosco
    soil[h < 20] = SOIL["alluvionale"]
    veg[h < 20] = VEG["prato"]
    veg[(h >= 20) & (h < 30)] = VEG["macchia"]

    # 2. Tevere: alveo = celle basse collegate; superficie fissa, argini moderni abbassati
    tv = corr["tevere"]
    raw = bicubic(dem, r, c)
    river = raw < tv["soglia_alveo_m"]
    river = keep_largest(river)
    river = dilate(river, 1)
    dist = distance_to(river, cb)
    bank = (dist > 0) & (dist < tv["fascia_argine_m"])
    t = np.clip(dist / tv["fascia_argine_m"], 0, 1)
    h = np.where(bank, np.minimum(h, tv["argine_basso_m"] + (h - tv["argine_basso_m"]) * t), h)
    h = np.where(river, tv["superficie_m"] - tv["profondita_m"], h)
    water[river] = tv["profondita_m"]
    soil[river] = SOIL["sabbia"]; veg[river] = VEG["nessuna"]
    soil[bank] = SOIL["alluvionale"]

    # 3. forme storiche
    P = np.stack([X, Y], -1)
    for f in corr["forme"]:
        pts = [geo_to_local(a, b) for a, b in f["punti"]]
        if f["tipo"] == "poligono":
            d = poly_signed_dist(P, pts)  # negativo dentro
        else:
            d = polyline_dist(P, pts) - f["larghezza_m"] / 2
        fe = f["sfumatura_m"]
        w = np.clip(1 - d / fe, 0, 1)  # 1 dentro, 0 oltre la sfumatura
        w = w * w * (3 - 2 * w)
        target = f["quota_m"]
        alza = f.get("modo") == "alza"
        shaped = np.maximum(h, target) if alza else np.minimum(h, target)
        h = np.where(w > 0, h * (1 - w) + shaped * w, h)
        inside = d <= 0
        if alza:
            water = np.where(w > 0.5, 0, water)
        if f.get("superficie_acqua_m"):
            # palude piena fino alla soglia: profondità = livello dell'acqua - quota del fondo
            lvl = np.maximum(0, f["superficie_acqua_m"] - h)
            water = np.where(inside & ~river, np.maximum(water, lvl), water)
        if f.get("acqua_m", 0) > 0:
            water = np.where(inside & ~river, np.maximum(water, f["acqua_m"]), water)
        soil[inside & ~river] = SOIL[f["suolo"]]
        veg[inside & ~river] = VEG[f["vegetazione"]]

    # sorgenti: coordinate di griglia fine (2 m) per il nucleo
    fine = area["cella_m"]
    src = []
    for so in corr.get("sorgenti", []):
        x, y = geo_to_local(*so["punto"])
        src.append({"nome": so["nome"], "x": int(x // fine), "y": int(y // fine),
                    "raggio": max(1, int(round(so["raggio_m"] / fine))), "mmPerPasso": so["mm_per_passo"]})
    acque_path = out_path.rsplit("/", 1)[0] + "/palatino_acque.json"
    json.dump({"sorgenti": src}, open(acque_path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    hc = np.round(h * 100).astype(np.int32)
    wc = np.round(water * 100).astype(np.int32)
    assert hc.min() > -32768 and hc.max() < 32767
    # formato: magic, versione, n, cella_cm, poi int16 quote cm, uint16 acqua cm, uint8 suolo, uint8 vegetazione
    with open(out_path, "wb") as fo:
        fo.write(b"RMTB")
        fo.write(struct.pack("<IIII", 1, n, n, int(cb * 100)))
        fo.write(hc.astype("<i2").tobytes())
        fo.write(wc.astype("<u2").tobytes())
        fo.write(soil.tobytes()); fo.write(veg.tobytes())
    print("scritto", out_path, n, "x", n, "quote", hc.min() / 100, hc.max() / 100, "m")
    if preview:
        shade = hillshade(h, cb)
        rgb = np.stack([shade] * 3, -1)
        wet = water > 0
        rgb[wet] = rgb[wet] * 0.4 + np.array([40, 90, 160]) * 0.6
        Image.fromarray(np.flipud(rgb).astype(np.uint8)).resize((900, 900)).save(preview)

def bicubic(img, r, c):
    # interpolazione bilineare sufficiente per un DEM già campionato a 30 m
    r0 = np.floor(r).astype(int); c0 = np.floor(c).astype(int)
    fr = r - r0; fc = c - c0
    a = img[r0, c0]; b = img[r0, c0 + 1]; d = img[r0 + 1, c0]; e = img[r0 + 1, c0 + 1]
    return a * (1 - fr) * (1 - fc) + b * (1 - fr) * fc + d * fr * (1 - fc) + e * fr * fc

def shift_stack(a, k):
    p = np.pad(a, k, mode="edge")
    n0, n1 = a.shape
    return [p[k + dy:k + dy + n0, k + dx:k + dx + n1] for dy in range(-k, k + 1) for dx in range(-k, k + 1) if dx * dx + dy * dy <= k * k]

def grey_open(a, k):
    return np.max(np.stack(shift_stack(np.min(np.stack(shift_stack(a, k)), 0), k)), 0)

def box_blur(a, k):
    return np.mean(np.stack(shift_stack(a, k)), 0)

def dilate(m, k):
    return np.max(np.stack(shift_stack(m.astype(np.uint8), k)), 0).astype(bool)

def keep_largest(m):
    from collections import deque
    lab = np.zeros(m.shape, np.int32); best = (0, 0); cur = 0
    for y, x in zip(*np.nonzero(m)):
        if lab[y, x]: continue
        cur += 1; q = deque([(y, x)]); lab[y, x] = cur; size = 0
        while q:
            cy, cx = q.popleft(); size += 1
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < m.shape[0] and 0 <= nx < m.shape[1] and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = cur; q.append((ny, nx))
        if size > best[0]: best = (size, cur)
    return lab == best[1]

def distance_to(m, cell):
    ys, xs = np.nonzero(m)
    n0, n1 = m.shape
    out = np.full(m.shape, 1e9)
    gy, gx = np.mgrid[0:n0, 0:n1]
    for i in range(0, len(ys), 400):
        dy = gy[..., None] - ys[None, None, i:i + 400]
        dx = gx[..., None] - xs[None, None, i:i + 400]
        out = np.minimum(out, np.sqrt(dy * dy + dx * dx).min(-1))
    out[m] = 0
    return out * cell

def seg_dist(P, a, b):
    a = np.array(a); b = np.array(b); ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    q = a + t[..., None] * ab
    return np.linalg.norm(P - q, axis=-1)

def polyline_dist(P, pts):
    return np.min(np.stack([seg_dist(P, pts[i], pts[i + 1]) for i in range(len(pts) - 1)]), 0)

def poly_signed_dist(P, pts):
    d = np.min(np.stack([seg_dist(P, pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]), 0)
    x, y = P[..., 0], P[..., 1]; inside = np.zeros(x.shape, bool)
    for i in range(len(pts)):
        (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % len(pts)]
        cond = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1)
        inside ^= cond
    return np.where(inside, -d, d)

def hillshade(h, cell):
    gy, gx = np.gradient(h, cell)
    s = (-gx * 0.6 + gy * 0.6 + 1) / np.sqrt(gx * gx + gy * gy + 1)
    base = np.clip(s * 200, 0, 255)
    return base * (0.6 + 0.4 * np.clip((h - h.min()) / (h.max() - h.min() + 1e-9), 0, 1))

if __name__ == "__main__":
    main()
