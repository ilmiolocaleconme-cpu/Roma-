#!/usr/bin/env python3
"""Passo 2: ridipinge il colore dei modelli delle persone, calcolandolo dalla posizione di ogni punto sul corpo.
Uso: persone.py ORIGINALI_JSON DUMP USCITA  (servono numpy e Pillow)

Perché: nelle immagini di prima le mani erano dipinte come stoffa, i capelli avevano buchi di pelle e la stoffa sulle
braccia finiva a macchie. Qui ogni zona ha un bordo netto. L'alfa dell'immagine dice al gioco che cosa ritingere:
255 = niente (pelle, capelli, cuoio, bordi tessuti), 150 = veste, 60 = mantello. Solo aspetto; colori [Ipotesi]."""
import base64, io, json, struct, sys
import numpy as np
from PIL import Image

N = 1024
ORIG, DUMP, USCITA = sys.argv[1:4]
MODELLI = {  # capelli (sRGB 0..1), barba, pelle
    "contadino": ((.20, .125, .075), 1, (.70, .455, .325)), "boscaiolo": ((.33, .185, .09), 1, (.72, .47, .34)), "pastore": ((.115, .08, .06), 1, (.63, .40, .28)),
    "guerriero_leva": ((.17, .11, .07), 1, (.68, .44, .31)), "guerriero_latino": ((.14, .095, .065), 1, (.68, .44, .31)), "anziano": ((.74, .72, .68), 1, (.68, .455, .345)),
    "donna": ((.19, .115, .07), 0, (.76, .53, .40)), "anziana": ((.66, .645, .615), 0, (.72, .50, .385)), "bambino": ((.27, .165, .09), 0, (.78, .54, .405)), "bambina": ((.31, .19, .10), 0, (.79, .555, .42))}
GRIGIO = .60  # chiarezza media della stoffa: è la tinta di base scritta in persone.json

def rumore(p, passo, seme=0):
    """rumore liscio 0..1 nello spazio"""
    q = p / passo; i = np.floor(q).astype(np.int64); f = q - i; f = f * f * (3 - 2 * f); out = 0
    for a in range(8):
        d = np.array([a & 1, a >> 1 & 1, a >> 2 & 1]); c = i + d
        h = (c[..., 0] * 374761393 + c[..., 1] * 668265263 + c[..., 2] * 2147483647 + seme * 1274126177) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff; h = ((h ^ (h >> 16)) & 0xffff) / 65535
        out = out + h * np.prod(np.where(d, f, 1 - f), axis=-1)
    return out
liscio = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def misto(a, b, t): return a * (1 - t)[..., None] + np.asarray(b) * t[..., None]

def apri(b64):
    b = base64.b64decode(b64); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), bytearray(b[28 + n:])
def chiudi(j, bn):
    while len(bn) % 4: bn.append(0)
    j["buffers"][0]["byteLength"] = len(bn); t = json.dumps(j, separators=(",", ":")).encode(); t += b" " * (-len(t) % 4)
    return base64.b64encode(struct.pack("<4sII", b"glTF", 2, 28 + len(t) + len(bn)) + struct.pack("<I4s", len(t), b"JSON") + t + struct.pack("<I4s", len(bn), b"BIN\0") + bytes(bn)).decode()
def immagine_colore(j):
    t = j["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]; x = j["textures"][t]; s = x.get("source", x.get("extensions", {}).get("EXT_texture_webp", {}).get("source")); return j["images"][s]["bufferView"]

def stendi(dump):
    """per ogni punto dell'immagine: posizione, normale, osso, maschera"""
    pos = np.zeros((N, N, 3)); osso = np.full((N, N), -1); masc = np.zeros((N, N, 2)); pieno = np.zeros((N, N), bool)
    for l in ("0", "1", "2"):
        for d in dump["lod"].get(l, []):
            P = np.array(d["pos"]).reshape(-1, 3); U = np.array(d["uv"]).reshape(-1, 2) * N; O = np.array(d["osso"]); M = np.array(d["masc"]).reshape(-1, 2)
            for t in np.array(d["idx"]).reshape(-1, 3):
                a, b, c = U[t]; x0, y0 = np.floor(U[t].min(0) - .5).astype(int); x1, y1 = np.ceil(U[t].max(0) + .5).astype(int); x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, N - 1), min(y1, N - 1)
                det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
                if abs(det) < 1e-9 or x1 < x0 or y1 < y0: continue
                Y, X = np.mgrid[y0:y1 + 1, x0:x1 + 1]; px, py = X + .5, Y + .5
                u = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det; v = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det; w = 1 - u - v
                k = (u > -.02) & (v > -.02) & (w > -.02) & ~pieno[y0:y1 + 1, x0:x1 + 1]
                if not k.any(): continue
                B = np.stack([u[k], v[k], w[k]], -1); yy, xx = Y[k], X[k]
                pos[yy, xx] = B @ P[t]; masc[yy, xx] = B @ M[t]; osso[yy, xx] = O[t][B.argmax(-1)]; pieno[yy, xx] = True
    return pos, osso, masc, pieno, dump["lod"]["0"][0]["ossa"]

def dipingi(nome):
    j, bn = apri(json.load(open(f"{ORIG}/{nome}.json"))["glb"]); d = json.load(open(f"{DUMP}/{nome}.dump.json")); vi = immagine_colore(j); bv = j["bufferViews"][vi]; o0 = bv.get("byteOffset", 0)
    vecchia = np.asarray(Image.open(io.BytesIO(bytes(bn[o0:o0 + bv["byteLength"]]))).convert("RGB").resize((N, N), Image.BICUBIC)) / 255.
    pos, osso, masc, pieno, ossa = stendi(d); capelli, barba, pelle = MODELLI[nome]; J = d["ossa"]; k = pieno
    p = pos[k]; v0 = vecchia[k]; m = masc[k]; b = np.array(ossa)[osso[k]]; x, y, z = p.T
    e = lambda *n: np.isin(b, [q + s for q in n for s in ("", "_dx", "_sx")])
    n1, n2, n3 = rumore(p, .05), rumore(p, .016, 1), rumore(p, .006, 2); grana = (n2 - .5) * .5 + (n3 - .5) * .5
    alto = J["testa"][1] + .17; scala = J["testa"][1] / 1.493
    eta_pelle = v0.max(-1) > .42; pellosa = eta_pelle & (v0[:, 0] > v0[:, 1] * 1.22) & (v0[:, 0] > v0[:, 2] * 1.45) & (v0[:, 2] > v0[:, 0] * .30)
    # ---------- pelle
    pelle = tuple(min(1, q * 1.07) for q in pelle); c = np.tile(np.array(pelle), (len(p), 1)) * (1 + (n1 - .5) * .10 + grana * .10)[:, None]
    c = misto(c, np.array(pelle) * (.80, .70, .66), (e("mano") * .35 + e("avambraccio") * .22 + e("gamba") * .25 + e("piede") * .45) * (.6 + .8 * n1))
    a = np.full(len(p), 255.)
    # ---------- zone
    mantello = m[:, 1] > .5; veste = (m[:, 0] > .5)
    orlo = y[veste & e("bacino", "radice")].min() if (veste & e("bacino", "radice")).any() else .6
    gomito, spalla = J["avambraccio_dx"][1], J["braccio_dx"][1]; manica = gomito + (spalla - gomito) * .42
    r_collo = np.hypot(x - J["collo"][0], z); collo = (r_collo < .078 * scala + .010 * (n2 - .5)) & (y > J["collo"][1] - .07 * scala)
    stoffa = (veste & e("bacino", "radice", "torace")) | (e("braccio") & (y > manica)) | (e("spalla") & ~collo) | (e("torace") & pellosa & ~collo & ~mantello)
    monile = (v0[:, 0] > .35) & (v0[:, 2] < v0[:, 0] * .30) & (m.max(-1) < .5) & e("torace", "spalla", "collo")
    stoffa &= ~mantello & ~monile & ~collo; mantello &= ~collo | e("torace")
    altro = (v0.max(-1) < .42) & (m.max(-1) < .5) & ~e("testa", "mano", "gamba", "coscia", "avambraccio") | ((m.max(-1) < .5) & ~pellosa & ~e("testa", "mano", "coscia", "braccio", "gamba", "avambraccio", "piede") & (v0.max(-1) > .1))
    # ---------- veste di lana: pieghe che si aprono verso l'orlo, trama, bordo tessuto
    ang = np.arctan2(z, x); giu = np.clip((J["bacino"][1] + .12 - y) / max(.1, J["bacino"][1] + .12 - orlo), 0, 1)
    onda = np.sin(ang * 13 + 2.2 * np.sin(ang * 3) + (n1 - .5) * 1.6) * .6 + np.sin(ang * 23 + 1.3) * .4; tiro = np.sin((y * 38 + np.abs(z) * 55) + n1 * 4) * .5
    pieghe = np.where(e("bacino", "radice") & veste, onda * (.07 + .17 * giu), tiro * .09)
    trama = (np.sin(y * 1100) * np.sin(ang * 260 + y * 40)) * .035
    val = GRIGIO * (1 + pieghe + trama + grana * .12 + (n1 - .5) * .12)
    val *= 1 - .30 * liscio(.10, .0, y - orlo) * (n1 * .7 + .3) * .7                           # orlo impolverato
    cint = J["bacino"][1] + .10 * scala; val *= 1 - .22 * np.exp(-((y - cint) / .035) ** 2)       # ombra alla cintura
    if mantello.any(): val = np.where(stoffa & (y < y[mantello].min() + .01), val * (1 - .45 * liscio(.09, .0, y[mantello].min() - y)), val)
    c[stoffa] = val[stoffa, None]; a[stoffa] = 150
    def bordo(dove, dist, largo, col1, col2, giro):
        q = dove & (dist > .006) & (dist < largo); t = (dist - .006) / (largo - .006); dente = np.abs(((giro % 1) * 2 - 1)) > np.abs(t * 2 - 1) * .95
        r = np.where((t < .16) | (t > .84), 0., np.where(dente, 1., 0.)); c[q] = (np.array(col1) * r[:, None] + np.array(col2) * (1 - r[:, None]))[q] * (1 + pieghe * .7 + grana * .2)[q, None]; a[q] = 255
    rosso, panna, bruno = (.44, .15, .10), (.74, .66, .52), (.23, .15, .10)
    raggio = np.hypot(x, z)
    if nome not in ("pastore", "boscaiolo"): bordo(stoffa & e("bacino", "radice"), y - orlo, .040 * scala + .004, panna, rosso if nome in ("donna", "bambina", "guerriero_latino") else bruno, ang * raggio / .030)
    bordo(stoffa & e("braccio"), y - manica, .026 * scala, panna, bruno, ang * 9)
    # ---------- mantello: panno pesante che cade dalle spalle
    if mantello.any():
        y0, y1 = y[mantello].min(), y[mantello].max(); g = np.clip((y1 - y) / (y1 - y0), 0, 1); th = np.arctan2(z, x + .02)
        pm = np.sin(th * 9 + 3.2 * np.sin(th * 2 + .6) + g * 2.4 + n1 * 1.4) * (.06 + .20 * g) + np.sin(th * 17 - g * 3) * .05 * g
        w = GRIGIO * (1.04 + pm + trama * 1.4 + grana * .22 + (n1 - .5) * .10) * (1 - .18 * liscio(.05, 0, y - y0)); c[mantello] = w[mantello, None]; a[mantello] = 60
        q = mantello & (y - y0 > .018) & (y - y0 < .032); c[q] = c[q] * .55
        fr = mantello & (y - y0 < .010) & (np.sin(th * 95) > .1); c[fr] *= .5                      # frangia
        f = np.hypot(z - .115 * scala, (y - (y1 - .055 * scala)) * 1.0); q = mantello & (x > .02) & (f < .026); r = f[q] / .026   # fibula di bronzo
        c[q] = np.array((.62, .43, .17)) * (1.15 - .75 * np.abs(r - .55))[:, None]; a[q] = 255
    # ---------- quello che resta com'era: cintura, collana, armi addosso, calzari
    altro = altro | monile; altro &= ~stoffa & ~mantello; c[altro] = np.clip(v0[altro] * (1 + grana[altro] * .5)[:, None] * 1.12, 0, 1); a[altro] = 255
    scarpa = e("piede", "gamba") & ~pellosa & (y < .135 * scala) & (nome not in ("bambino", "bambina"))
    c[scarpa] = (np.array((.30, .19, .115)) * (1 + grana * .6 + (n1 - .5) * .3)[:, None])[scarpa]; q = scarpa & (np.abs(((y * 40 + x * 14) % 1) - .5) < .13) & (y > .05); c[q] *= .55; q = scarpa & (y < .016); c[q] *= .5
    # ---------- ombre dove la luce non arriva
    sotto = e("coscia") & (y < orlo + .02); c[e("coscia")] *= .55; c[sotto] /= .55; c[sotto] *= (1 - .55 * liscio(.14, .0, orlo - y))[sotto, None]
    q = e("collo") | (collo & e("torace", "spalla")); c[q] *= (1 - .38 * liscio(-.03, .035, y - J["collo"][1]) * (x < .09))[q, None]
    # ---------- testa
    t = e("testa"); scuro = t & (v0.max(-1) < .13); 
    fr = t & (x > .06 * scala) & scuro & (np.abs(z) > .015); ey = np.median(y[fr]) if fr.any() else alto - .09; ez = np.median(np.abs(z[fr])) if fr.any() else .038
    if nome == "guerriero_latino": ey, ez = 1.555, .036   # l'elmo confonde la ricerca
    nb = (rumore(p, .012, 5) - .5) * .012; xc = J["testa"][0]
    ciocche = np.sin(np.arctan2(z, x - xc + 1e-6) * 26 + n1 * 5 + y * 60) * .5 + .5
    testa_alta = y[t].max() - ey
    lunghi = nome in ("donna", "anziana", "bambina")   # riga in mezzo e capelli raccolti dietro
    linea = ey + testa_alta * (.80 if lunghi else .56) - np.abs(z) * (.95 if lunghi else .20) + nb
    h = np.maximum.reduce([y - linea, np.minimum(xc + .020 - x + nb, y - (ey - .030 + nb)), np.minimum(xc - .022 - x + nb, y - (ey - (.110 if lunghi else .085) * scala + nb))])
    orecchio = (np.abs(z) > .094 * scala) & (np.abs(x - xc) < .034) & (y < ey + .035) & (y > ey - .05); h[orecchio] = -.01
    chioma = t & (x < xc - .085 * scala); h[chioma & ~pellosa] = .01
    cap = np.array(capelli)[None] * (.72 + .55 * ciocche + grana * .35)[:, None]
    viso = c.copy(); g = lambda dy, dz, sy, sz: np.exp(-((y - ey - dy * scala) / (sy * scala)) ** 2 - ((np.abs(z) - dz) / (sz * scala)) ** 2) * (x > xc + .02)
    viso = misto(viso, np.array(pelle) * (1.02, .72, .66), .42 * g(-.045, ez * 1.15, .022, .020))    # gote
    viso = misto(viso, np.array(pelle) * .52, .75 * g(.002, ez, .014, .018))                          # occhiaia
    viso = misto(viso, np.array(capelli) * .75, np.clip(1.35 * g(.024, ez, .0055, .020), 0, 1) * .9)      # sopracciglia
    viso = misto(viso, np.array(pelle) * .62, .5 * g(-.040, .012, .006, .006))                           # narici
    bocca = -.066 if barba else -.068; viso = misto(viso, np.array((.50, .22, .19)) if nome != "anziana" else np.array((.52, .30, .26)), np.clip(1.3 * g(bocca, .0, .0065, .021), 0, 1) * .85)
    if nome.startswith("anzian"): viso *= (1 - .16 * (np.abs(((y * 95 + np.abs(z) * 20) % 1) - .5) < .12) * (y > ey + .028))[:, None]
    if barba:
        bb = np.minimum(ey - .046 * scala - y + nb + np.clip(np.abs(z) - .035, 0, 1) * .95, x - (xc - .025)); lab = g(bocca, 0, .009, .022); baffi = g(bocca + .014, .010, .0075, .024)
        tb = np.clip(liscio(-.004, .004, bb) * (1 - np.clip(lab * 1.6, 0, 1)) + baffi * .95, 0, 1) * (~orecchio); viso = misto(viso, cap * .92, tb * .95)
    testa_c = misto(viso, cap, liscio(-.0025, .0025, h)); testa_c *= (1 - .30 * np.exp(-((h) / .006) ** 2) * (h > 0))[:, None]   # attaccatura
    occhi = scuro & (x > .05 * scala) & (np.abs(np.abs(z) - ez) < .02) & (np.abs(y - ey) < .02)
    c[t] = testa_c[t]
    if occhi.any():
        r = np.hypot(y - ey, (np.abs(z) - ez) * .85); q = occhi; c[q] = np.where((r < .0062 * scala)[:, None], np.array((.09, .055, .035)), np.array((.80, .76, .70)))[q]; q = occhi & (y > ey + .0055 * scala); c[q] = (.10, .065, .045)
    # ---------- elmo a calotta e disco di bronzo sul petto (kardiophylax), solo per chi li ha nel modello
    if nome == "guerriero_latino":
        gialla = (v0[:, 2] < v0[:, 0] * .47) & (v0.max(-1) > .28); disco = e("torace") & (x > .115) & (np.hypot(y - 1.24, z) < .086) & gialla
        elmo = t & (y > 1.535) & (gialla | (np.hypot(x - .015, z) > .108)); cresta = t & (y > 1.668)
        rd = np.hypot(y - 1.24, z) / .083; lustro = np.where(disco, .92 + .22 * np.exp(-((rd - .30) / .10) ** 2) - .35 * np.exp(-((rd - .62) / .05) ** 2) + .25 * np.exp(-((rd - .92) / .07) ** 2), .86 + .30 * liscio(1.54, 1.70, y) - .4 * np.exp(-((y - 1.562) / .004) ** 2))
        q = disco | elmo; c[q] = (np.array((.70, .50, .21)) * (lustro * (1 + (n1 - .5) * .18 + grana * .10))[:, None])[q]; c[cresta] = (np.array((.36, .11, .08)) * (.8 + .5 * ciocche)[:, None])[cresta]; a[q | cresta] = 255
    # ---------- scrive, allargando i bordi delle isole
    img = np.zeros((N, N, 4)); img[k, :3] = np.clip(c, 0, 1) * 255; img[k, 3] = a; pn = k.copy()
    for _ in range(10):
        s = np.zeros((N, N, 4)); q = np.zeros((N, N))
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): r = np.roll(pn, (dy, dx), (0, 1)); s += np.roll(img, (dy, dx), (0, 1)) * r[..., None]; q += r
        nuovo = ~pn & (q > 0); img[nuovo] = s[nuovo] / q[nuovo][:, None]; pn |= nuovo
    img[~pn] = (90, 70, 55, 255)
    f = io.BytesIO(); Image.fromarray(img.round().astype(np.uint8), "RGBA").save(f, "WEBP", quality=82, alpha_quality=70, method=6, exact=True); nuovo = f.getvalue()
    # toglie l'immagine vecchia e mette la nuova in coda
    fine = o0 + bv["byteLength"]; fine += -fine % 4; tolti = fine - o0; del bn[o0:fine]
    for i, w in enumerate(j["bufferViews"]):
        for r in [w] + list(w.get("extensions", {}).values()):
            if i != vi and r.get("buffer", 0) == 0 and r.get("byteOffset", 0) >= fine: r["byteOffset"] -= tolti
    while len(bn) % 4: bn.append(0)
    bv["byteOffset"] = len(bn); bv["byteLength"] = len(nuovo); bn += nuovo
    json.dump({"glb": chiudi(j, bn)}, open(f"{USCITA}/{nome}.json", "w")); Image.fromarray(img.round().astype(np.uint8)[..., :3]).save(f"{DUMP}/{nome}.png"); print(nome, len(nuovo), "occhi", round(ey, 3), round(ez, 3), int(occhi.sum()))

for n in (sys.argv[4].split(",") if len(sys.argv) > 4 else MODELLI): dipingi(n)
