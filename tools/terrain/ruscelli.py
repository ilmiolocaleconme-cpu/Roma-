"""Traccia i ruscelli dalla sorgente al Tevere per la via piu' bassa. Scrive data/terrain/palatino_ruscelli.json (celle da 2 m).
Lo scavo del letto lo fa il nucleo (src/core/ruscelli.ts). Sorgenti e portate [Ipotesi]: i luoghi vengono dalla tradizione antica.
Uso: python3 -I tools/terrain/ruscelli.py data/terrain/palatino_base.bin data/terrain/palatino_ruscelli.json
"""
import heapq, json, struct, sys
import numpy as np
SORG = [ # nome, x, y in celle da 10 m, portata di ogni polla (mm per cella ogni 5 tick), nota
    ("Ruscello della Valle Murcia", 199, 97, 8, "raccoglie l'acqua fra Palatino, Celio e Aventino"),
    ("Fonte del Lupercale", 157, 141, 10, "ai piedi del Palatino, lato fiume"),
    ("Petronia", 176, 238, 8, "scende dal Quirinale verso il Campo Marzio"),
    ("Fosso del Gianicolo", 28, 118, 9, "sulla riva destra"),
]
b = open(sys.argv[1], "rb").read(); n = struct.unpack("<I", b[8:12])[0]; c = n * n
h = np.frombuffer(b, "<i2", c, 20).reshape(n, n) / 100.0; w = np.frombuffer(b, "<u2", c, 20 + 2 * c).reshape(n, n)
fiume = w >= 150; palude = (w > 0) & ~fiume
# la palude del Foro la prosciuga il giocatore, non un ruscello: si passa ad almeno 50 m (le celle basse accanto al Tevere non contano)
yf, xf = np.nonzero(palude); vicino_f = lambda y, x: fiume[max(0, y - 3):y + 4, max(0, x - 3):x + 4].any()
stagno = np.zeros((n, n), bool)
for y, x in zip(yf, xf):
    if not vicino_f(y, x): stagno[max(0, y - 5):y + 6, max(0, x - 5):x + 6] = True
out = []; presi = np.zeros((n, n), bool)
for nome, x0, y0, q, nota in SORG:
    # la sorgente sta nel punto piu' basso li' intorno
    yy, xx = np.mgrid[y0 - 4:y0 + 5, x0 - 4:x0 + 5]; k = h[yy, xx].argmin(); s = (int(yy.ravel()[k]), int(xx.ravel()[k])) if nome != "Fonte del Lupercale" else (y0, x0)
    D = {s: 0.0}; P = {}; Q = [(0.0, s)]; fine = None
    while Q:
        d, u = heapq.heappop(Q)
        if d > D[u]: continue
        if fiume[u] or (presi[u] and u != s): fine = u; break  # al Tevere, o in un altro ruscello
        for a in (-1, 0, 1):
            for e in (-1, 0, 1):
                v = (u[0] + a, u[1] + e)
                if (a or e) and 0 <= v[0] < n and 0 <= v[1] < n and not stagno[v]:
                    nd = d + (a * a + e * e) ** 0.5 * (1 + (0.45 * max(0.0, h[v] - 9)) ** 2 + 3 * max(0.0, h[v] - h[u]))
                    if nd < D.get(v, 1e18): D[v] = nd; P[v] = u; heapq.heappush(Q, (nd, v))
    via = [fine]
    while via[-1] != s: via.append(P[via[-1]])
    via = via[::-1]
    def taglio(v): # quanto si dovrebbe scavare per far scendere sempre il letto
        m = 1e9; t = 0.0
        for c_ in v: m = min(m, h[c_]); t = max(t, h[c_] - m)
        return t
    while taglio(via) > 4.5: via = via[1:] # un ruscello non buca un colle: nasce al di qua
    for y, x in via: presi[y, x] = True
    p = np.array([(x * 5 + 2, y * 5 + 2) for y, x in via], float)
    r = np.random.default_rng(len(nome)); t = np.arange(len(p)) # curve dolci: il ruscello non va a scatti di 45 gradi
    for asse in (0, 1): p[1:-1, asse] += (np.interp(t, np.arange(0, len(p) + 7, 7), r.uniform(-5, 5, len(p) // 7 + 2 if len(p) % 7 == 0 else (len(p) + 6) // 7 + 1)[:len(np.arange(0, len(p) + 7, 7))]))[1:-1]
    for _ in range(5): p[1:-1] = p[:-2] * 0.25 + p[1:-1] * 0.5 + p[2:] * 0.25
    pts = [[int(round(a)), int(round(e))] for a, e in p[::2]] + ([[int(p[-1][0]), int(p[-1][1])]] if len(p) % 2 == 0 else [])
    out.append({"nome": nome, "certezza": "Ipotesi", "nota": nota, "mmPerPasso": q, "punti": pts})
    print(nome, len(via) * 10, "m circa, da", h[s], "quote", [round(float(h[y, x]), 1) for y, x in via[::12]])
json.dump({"nota": "Ruscelli del Palatino, tracciati da tools/terrain/ruscelli.py. Punti in celle da 2 m, dalla sorgente al fiume.",
    "portataMese": [130, 130, 120, 110, 100, 85, 70, 60, 65, 90, 120, 130], "ruscelli": out}, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
