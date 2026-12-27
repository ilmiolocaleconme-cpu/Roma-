"""Rimodella il terreno di base: colli che si leggono (scarpate di tufo, vallette, cime piane) senza toccare pianure e fiume.

Perche': build_base.py toglie gli edifici moderni con un'apertura larga ~160 m e poi sfuma: restano gobbe dolci. Le scarpate
antiche dei colli erano molto piu' ripide [Probabile]; quanto e dove e' [Ipotesi]. L'altezza e' accentuata per scelta di gioco.
Sotto PIANA_M e intorno all'acqua le quote restano identiche, quindi campi di pianura, palude e Tevere non cambiano.

Uso: python3 -I tools/terrain/rilievo.py data/terrain/palatino_base_v2.bin data/terrain/palatino_base.bin [anteprima.png]
"""
import struct, sys
import numpy as np

PIANA_M = 15.0                    # sotto questa quota non si tocca niente
PIEDE_M, CIGLIO_M = 7.0, 17.0     # altezza sul fondovalle: da qui a qui c'e' la scarpata, sopra il pianoro
RIPIDA, DOLCE, BASSA = 3.3, 1.15, 0.7  # quanto si moltiplica il dislivello: scarpata, pianoro, gobbe di pianura
MAX_M = 96.0
NESSUNA, PRATO, MACCHIA, BOSCO = 0, 1, 2, 3

def rumore(n, passo, seme):
    """rumore morbido su griglia n x n, fra -1 e 1"""
    r = np.random.default_rng(seme); k = int(n / passo) + 3
    g = r.uniform(-1, 1, (k, k)); t = np.arange(n) / passo; i = t.astype(int); f = t - i; f = f * f * (3 - 2 * f)
    a = g[i][:, i] * (1 - f) + g[i][:, i + 1] * f; b = g[i + 1][:, i] * (1 - f) + g[i + 1][:, i + 1] * f
    return a * (1 - f[:, None]) + b * f[:, None]

def sfuma(a, giri):
    for _ in range(giri):
        p = np.pad(a, 1, mode="edge"); a = (p[1:-1, 1:-1] * 4 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8
    return a

def minimo(a, k):
    """minimo in un quadrato di lato 2k+1"""
    for asse in (0, 1):
        p = np.pad(a, [(k, k) if i == asse else (0, 0) for i in (0, 1)], mode="edge")
        a = np.lib.stride_tricks.sliding_window_view(p, 2 * k + 1, axis=asse).min(-1)
    return a

def erodi(h, ferma, m, giri, forza, cede):
    """Vallette: ogni cella manda l'acqua alla vicina piu' ripida; dove se ne raccoglie molta e si scende, si scava."""
    n = h.shape[0]; h = h.copy()
    viz = [(-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0), (-1, -1, 1.414), (-1, 1, 1.414), (1, -1, 1.414), (1, 1, 1.414)]
    ii = np.arange(n * n).reshape(n, n)
    for _ in range(giri):
        p = np.pad(h, 1, constant_values=1e9)
        d = np.stack([(h - p[1 + a:1 + a + n, 1 + b:1 + b + n]) / (l * m) for a, b, l in viz]); k = d.argmax(0); s = d.max(0)
        verso = ii + np.array([a * n + b for a, b, _ in viz])[k]; verso = np.where(s > 0, verso, ii).ravel()
        area = np.ones(n * n)
        for c in np.argsort(-h, axis=None):
            if verso[c] != c: area[verso[c]] += area[c]
        giu = h.ravel()[verso].reshape(n, n)
        taglio = np.minimum(forza * cede * np.sqrt(np.minimum(area, 400)).reshape(n, n) * np.maximum(0, s) * (area.reshape(n, n) > 5), (h - giu) * 0.6)
        h = np.where(ferma, h, h - np.maximum(0, taglio))
        h = np.where(ferma, h, h * 0.80 + sfuma(h, 1) * 0.20)
    return h

def main():
    b = open(sys.argv[1], "rb").read()
    assert b[:4] == b"RMTB"
    _, n, _, cm = struct.unpack("<IIII", b[4:20]); c = n * n; m = cm / 100
    h = np.frombuffer(b, "<i2", c, 20).reshape(n, n) / 100.0
    acqua = np.frombuffer(b, "<u2", c, 20 + 2 * c); suolo = np.frombuffer(b, "u1", c, 20 + 4 * c)
    veg = np.frombuffer(b, "u1", c, 20 + 5 * c).reshape(n, n).copy(); w = acqua.reshape(n, n)
    # altezza sul fondovalle piu' vicino (minimo entro 250 m, sfumato), con un margine irregolare
    fondo = sfuma(minimo(h, 25), 220); alto = np.maximum(0, h - fondo)
    alto_r = np.maximum(0, alto + rumore(n, 18, 1) * 1.3 + rumore(n, 8, 2) * 0.7)
    prof = np.minimum(alto_r, PIEDE_M) * BASSA + np.clip(alto_r - PIEDE_M, 0, CIGLIO_M - PIEDE_M) * RIPIDA + np.maximum(0, alto_r - CIGLIO_M) * DOLCE
    # non tutti i colli hanno pareti: verso il Tevere (Campidoglio, Palatino, Aventino) scarpate di tufo; a est Celio, Esquilino,
    # Viminale e Quirinale sono dorsali che salgono dolci [Probabile]. Un rumore largo mette anche ai colli ripidi un lato facile
    est = np.arange(n)[None, :].repeat(n, 0); ripido = np.clip(1.15 - np.clip((est - 196) / 34, 0, 1) * 1.05 + rumore(n, 34, 5) * 0.75, 0, 1); ripido = ripido * ripido * (3 - 2 * ripido)
    prof = prof * ripido + sfuma(alto, 12) * 1.55 * (1 - ripido)
    # il Campo Marzio e le altre piane fino a ~20 m restano piane: la scarpata vale solo dove c'e' davvero un colle
    colle = np.clip((sfuma(h, 6) - 21) / 6, 0, 1); colle = colle * colle * (3 - 2 * colle)
    su = fondo + prof * colle + alto * BASSA * (1 - colle)
    su = erodi(np.where(w > 0, h, np.maximum(su, np.minimum(h, 12))), (w > 0) | (h < PIANA_M), m, 30, 0.20, (1 - 0.85 * np.clip((alto - CIGLIO_M) / 5, 0, 1)) * (0.25 + 0.75 * ripido))
    su = np.where(su > 78, 78 + (MAX_M - 78) * (1 - np.exp(-(su - 78) / (MAX_M - 78))), su)
    t = np.clip((h - PIANA_M) / 4, 0, 1); t = t * t * (3 - 2 * t)
    nuovo = np.maximum(h * (1 - t) + su * t, np.minimum(h, PIANA_M))
    nuovo[w > 0] = h[w > 0]
    q = np.round(nuovo * 100).astype(np.int32)
    gy, gx = np.gradient(q / 100.0, m); pend = np.hypot(gx, gy)
    # sul tufo troppo ripido non cresce niente; sotto, macchia bassa: cosi' il fianco del colle si vede
    veg[(pend > 0.50) & (veg == BOSCO)] = MACCHIA
    veg[(pend > 0.70) & (w == 0) & (nuovo > PIANA_M)] = NESSUNA
    with open(sys.argv[2], "wb") as f:
        f.write(b[:20]); f.write(q.astype("<i2").tobytes()); f.write(acqua.tobytes()); f.write(suolo.tobytes()); f.write(veg.tobytes())
    g = np.degrees(np.arctan(pend[w == 0]))
    print("quote", q.min() / 100, q.max() / 100, "| pendenza 50/90/95/99%", np.percentile(g, [50, 90, 95, 99]).round(1),
          "| oltre 25 gradi", round(float((g > 25).mean()) * 100, 1), "% | celle sotto", PIANA_M, "m cambiate", int(((q != np.round(h * 100)) & (h < PIANA_M)).sum()),
          "| bosco", int((veg == BOSCO).sum()), "macchia", int((veg == MACCHIA).sum()), "nuda", int((veg == NESSUNA).sum()))
    if len(sys.argv) > 3:
        from PIL import Image
        az, al = np.radians(315), np.radians(40); gg = np.arctan(pend); asp = np.arctan2(-gy, -gx)
        o = np.clip(np.sin(al) * np.cos(gg) + np.cos(al) * np.sin(gg) * np.cos(az - np.pi / 2 - asp), 0, 1) * 255
        rgb = np.stack([o] * 3, -1); rgb[w > 0] = rgb[w > 0] * 0.4 + np.array([40, 90, 160]) * 0.6
        Image.fromarray(np.flipud(rgb).astype(np.uint8)).resize((900, 900), Image.BICUBIC).save(sys.argv[3])

if __name__ == "__main__":
    main()
