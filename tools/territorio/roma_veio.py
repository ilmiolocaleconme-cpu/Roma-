"""Territorio intorno al Palatino, da Roma a Veio (24 x 30 km), a 30 m per punto.

RILIEVO APPROSSIMATO [Ipotesi]: non viene dal satellite. Si parte da poche quote note di colli e pianure [Probabile],
si fanno scendere le acque e si scavano le valli (erosione), e si aggancia tutto al bordo vero del Palatino
(data/terrain/palatino_base.bin). Quando ci saranno i riquadri Copernicus basta sostituire la matrice `h` qui sotto:
il formato del pacchetto e il gioco non cambiano.

Coordinate: metri di scena del gioco, x = est, z = sud, origine al centro del Palatino (41.8895 N, 12.483 E).
Uso: python3 tools/territorio/roma_veio.py [anteprima.png]   ->  public/territorio/roma_veio.json
"""
import base64, heapq, json, math, struct, sys, zlib
from pathlib import Path
import numpy as np
from numba import njit
from scipy import ndimage as ndi
from scipy.interpolate import RBFInterpolator

QUI = Path(__file__).resolve().parents[2]
LAT0, LON0 = 41.8895, 12.483
MLAT = 111_320.0; MLON = MLAT * math.cos(math.radians(LAT0))
P = 30.0                                  # passo della matrice (m)
X0, X1, Z0, Z1 = -13500, 10500, -22500, 7500  # riquadri interi da 3 km, il Palatino e' quello centrale
NX, NZ = int((X1 - X0) / P) + 1, int((Z1 - Z0) / P) + 1
xz = lambda lat, lon: ((lon - LON0) * MLON, -(lat - LAT0) * MLAT)
rng = np.random.default_rng(753)

# ---------- fiumi: dal monte alla foce; larghezza e profondita' [Ipotesi], tracciato a memoria di carta [Probabile] ----------
def liscia(p, giri=3):
    p = [tuple(map(float, q)) for q in p]
    for _ in range(giri):
        r = [p[0]]
        for a, b in zip(p, p[1:]):
            r += [(a[0]*.75+b[0]*.25, a[1]*.75+b[1]*.25), (a[0]*.25+b[0]*.75, a[1]*.25+b[1]*.75)]
        p = r + [p[-1]]
    return p
def passo(p, d):
    p = np.array(p, float); s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2, int(round(s[-1] / d)) + 1); t = np.linspace(0, s[-1], n)
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]

nord = [xz(*q) for q in [(42.110,12.606),(42.095,12.590),(42.081,12.578),(42.070,12.556),(42.058,12.552),(42.048,12.531),(42.036,12.533),(42.027,12.515),(42.016,12.517),
        (42.006,12.503),(41.997,12.494),(41.988,12.499),(41.980,12.494),(41.971,12.501),(41.962,12.496),(41.953,12.503),(41.9450,12.501),
        (41.9462,12.491),(41.9425,12.482),(41.9440,12.474),(41.9385,12.468),(41.931,12.464),(41.924,12.459),(41.916,12.465),(41.910,12.472)]]
# nella mappa del Palatino il fiume entra dal lato ovest: l'ansa del Vaticano resta poco fuori dall'angolo
tevere_n = liscia(nord + [(-1080,-1960),(-1760,-1700),(-1990,-1420),(-1850,-1245),(-1640,-1014),(-1500,-860),(-1440,-794)])
tevere_s = liscia([(-1054,1440),(-1040,1500),(-1005,1650)] + [xz(*q) for q in [(41.868,12.4725),(41.860,12.4780),(41.852,12.4690),(41.848,12.455),(41.840,12.452),(41.832,12.436),(41.824,12.440),(41.812,12.425)]])
aniene = liscia([xz(*q) for q in [(41.925,12.625),(41.931,12.608),(41.927,12.590),(41.934,12.575),(41.930,12.560),(41.936,12.548),(41.934,12.535),(41.941,12.525),(41.939,12.514),(41.9465,12.508),(41.9475,12.5015)]])
cremera = liscia([xz(*q) for q in [(42.095,12.330),(42.075,12.350),(42.060,12.372),(42.046,12.385),(42.038,12.402),(42.030,12.413),(42.020,12.420),(42.012,12.436),(42.009,12.455),(42.003,12.472),(41.998,12.4945)]])
piordo = liscia([xz(*q) for q in [(42.050,12.352),(42.036,12.368),(42.024,12.380),(42.016,12.392),(42.013,12.408),(42.014,12.424),(42.012,12.436)]])
def quote(p, da, a):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; return da + (a - da) * s / s[-1]
FIUMI = []
for nome, p, larg, prof, da, a in [("Tevere", tevere_n, 100, 3.5, 13.0, 6.0), ("Tevere a valle", tevere_s, 100, 3.5, 6.0, 4.6),
                                   ("Aniene", aniene, 34, 2.0, 17.0, 9.6), ("Cremera", cremera, 9, .7, 122, 11.4), ("Fosso Piordo", piordo, 5, .5, 116, 0)]:
    q = passo(p, 40 if larg > 20 else 25)
    FIUMI.append(dict(nome=nome, larghezza=larg, profondita=prof, p=q, y=None if a == 0 else quote(q, da, a)))

# ---------- quote note (m s.l.m., arrotondate) [Probabile]; il resto e' interpolazione ----------
NOTE = [(41.9220,12.4520,128),(41.9300,12.4400,95),(41.916,12.446,95),(41.905,12.448,70),(41.889,12.458,72),(41.880,12.459,74),(41.870,12.445,60),(41.9250,12.4880,58),(41.9390,12.4995,60),
 (41.920,12.505,55),(41.905,12.515,58),(41.89,12.53,52),(41.87,12.51,45),(41.85,12.50,48),(41.84,12.54,70),(41.83,12.49,38),(41.835,12.40,50),(41.86,12.40,70),(41.90,12.41,88),
 (41.94,12.42,100),(41.955,12.44,92),(41.965,12.46,78),(41.975,12.475,62),(41.985,12.44,98),(42.0,12.42,108),(42.0245,12.4000,124),(42.030,12.392,130),(42.005,12.39,122),(42.05,12.40,150),(42.07,12.37,195),
 (42.09,12.33,260),(42.09,12.42,190),(42.06,12.45,135),(42.035,12.47,105),(42.02,12.48,72),(41.97,12.39,115),(41.99,12.35,135),(42.03,12.34,165),(41.94,12.35,95),(41.90,12.34,75),(41.86,12.34,55),(41.83,12.34,35),
 (41.970,12.5130,58),(41.985,12.525,60),(42.018,12.5330,82),(42.03,12.55,70),(42.05,12.60,110),(42.02,12.58,95),(41.99,12.57,72),(41.96,12.55,50),(41.945,12.58,45),(41.92,12.60,45),(41.955,12.60,48),(42.08,12.53,75),(42.09,12.49,130),(41.88,12.60,55),(41.85,12.60,85)]
gx = X0 + np.arange(NX) * P; gz = Z0 + np.arange(NZ) * P
XX, ZZ = np.meshgrid(gx, gz)
pn = np.array([xz(a, b) for a, b, _ in NOTE]); vn = np.array([c for *_, c in NOTE], float)
c = 10                                       # si interpola ogni 300 m e poi si infittisce
cx, cz = gx[::c], gz[::c]; CX, CZ = np.meshgrid(cx, cz)
B = RBFInterpolator(pn / 1000, vn, smoothing=.6, kernel="linear")(np.c_[CX.ravel(), CZ.ravel()] / 1000).reshape(CX.shape)
B = ndi.map_coordinates(B, [(ZZ - Z0) / P / c, (XX - X0) / P / c], order=3, mode="nearest").clip(22, 320)
def rumore(scala, seme):
    r = np.random.default_rng(seme); n = r.standard_normal((int((Z1-Z0)/scala)+4, int((X1-X0)/scala)+4))
    return ndi.map_coordinates(n, [(ZZ - Z0) / scala + 1, (XX - X0) / scala + 1], order=3, mode="nearest")
B = B + rumore(1700, 1) * 8 + rumore(700, 2) * 5 + rumore(260, 3) * 2.2 + rumore(90, 4) * .9

# distanza dai fiumi (e quota del pelo piu' vicino)
@njit(cache=True)
def dist(P0, Y, XX, ZZ, R):
    D = np.full(XX.shape, 1e9); Q = np.zeros(XX.shape)
    for j in range(XX.shape[0]):
        for i in range(XX.shape[1]):
            x, z = XX[j, i], ZZ[j, i]; b = 1e18
            for k in range(len(P0) - 1):
                ax, az = P0[k]; ux, uz = P0[k+1, 0] - ax, P0[k+1, 1] - az
                if abs(x - ax) > R or abs(z - az) > R: continue
                t = min(1., max(0., ((x-ax)*ux + (z-az)*uz) / (ux*ux + uz*uz))); d = (x-ax-ux*t)**2 + (z-az-uz*t)**2
                if d < b: b = d; Q[j, i] = Y[k] + (Y[k+1] - Y[k]) * t
            D[j, i] = math.sqrt(b) if b < 1e17 else 1e9
    return D, Q
ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))

# fondovalle del Tevere e dell'Aniene: pianura alluvionale piatta, larga 1-2 km a monte, stretta in citta'
Tn = np.array(FIUMI[0]["p"]); D0, Q0 = dist(Tn, FIUMI[0]["y"], XX, ZZ, 4000.)
Dv, Qv = dist(FIUMI[1]["p"], FIUMI[1]["y"], XX, ZZ, 4000.); D2, Q2 = dist(FIUMI[2]["p"], FIUMI[2]["y"], XX, ZZ, 3000.)
D3, Q3 = dist(FIUMI[3]["p"], FIUMI[3]["y"], XX, ZZ, 1500.)
largh = np.maximum(260, 460 + 330 * ss(-6000, -11000, ZZ) + rumore(1900, 5) * 210 + rumore(700, 8) * 110)
# Monte Mario e il Gianicolo scendono ripidi quasi sul fiume
largh = largh * (1 - .62 * (1 - ss(1100, 1700, np.hypot((XX + 2750) / .8, ZZ + 3700))))
def valle(B, D, Q, L, spalla, alto): # alto: quanto la pianura sta sopra il pelo
    piana = Q + alto + D * .0012
    return np.minimum(B, piana + (np.maximum(B, piana) - piana) * ss(L, L + np.minimum(spalla, L * 1.3), D))
B = valle(B, D0, Q0, largh, 520, 3.2); B = valle(B, Dv, Qv, np.maximum(280, 640 + rumore(1900, 6) * 230 + rumore(700, 9) * 110), 500, 3.0); B = valle(B, D2, Q2, np.maximum(120, 330 + rumore(1200, 7) * 150 + rumore(500, 10) * 60), 350, 2.6)
D4 = dist(FIUMI[4]['p'], np.zeros(len(FIUMI[4]['p'])), XX, ZZ, 700.)[0]; B = B - 34 * (1 - ss(25, 260, D4)) * ss(105, 125, B)
B = valle(B, D3, Q3, 45 + 90 * ss(-13500, -12500, ZZ), 260, 1.2)

# il Palatino vero: matrice a 10 m -> media a 30 m
raw = open(QUI / "data/terrain/palatino_base.bin", "rb").read(); n = 300
core = np.frombuffer(raw, "<i2", n * n, 20).reshape(n, n) / 100.0
def nucleo(x, z): return ndi.map_coordinates(ndi.uniform_filter(core, 3), [(1500 - z) / 10 - .5, (x + 1500) / 10 - .5], order=1, mode="nearest")
bordo = np.maximum(np.abs(XX), np.abs(ZZ)) - 1500           # <0 dentro
H0 = nucleo(XX.clip(-1500, 1500), ZZ.clip(-1500, 1500))
dentro = bordo <= 0
peso = 1 - ss(0, 900, np.maximum(0, bordo))
# fuori, il bordo si allunga sfocandosi: niente righe
Hs = H0.copy()
for s in (2, 5, 10):
    Hs = np.where(bordo > s * 25, ndi.gaussian_filter(H0, s), Hs)
B = np.where(dentro, H0, Hs * peso + B * (1 - peso))

# ---------- erosione: l'acqua scende e incide le valli nell'altopiano di tufo ----------
@njit(cache=True)
def incidi(h, B, semi, fermo, giri, K, dx, risale, minimo):
    nz, nx = h.shape; N = nz * nx
    dj = np.array([-1,-1,-1,0,0,1,1,1]); di = np.array([-1,0,1,-1,1,-1,0,1])
    area = np.ones(N)
    for g in range(giri):
        # allagamento a priorita': ogni punto trova da dove esce l'acqua, anche dalle conche
        rec = np.full(N, -1, np.int64); fatto = np.zeros(N, np.bool_); ordine = np.empty(N, np.int64); m = 0
        coda = [(0.0, 0)]; coda.pop()
        for j in range(nz):
            for i in range(nx):
                k = j * nx + i
                if fermo[j, i] == 2 or j == 0 or i == 0 or j == nz-1 or i == nx-1:
                    heapq.heappush(coda, (h[j, i], k)); fatto[k] = True; rec[k] = k
        while coda:
            q, k = heapq.heappop(coda); ordine[m] = k; m += 1; j, i = k // nx, k % nx
            for a in range(8):
                y, x = j + dj[a], i + di[a]
                if 0 <= y < nz and 0 <= x < nx:
                    r = y * nx + x
                    if not fatto[r]: fatto[r] = True; rec[r] = k; heapq.heappush(coda, (max(q + 1e-4, h[y, x]), r))
        area[:] = 1
        for a in range(m - 1, -1, -1):
            k = ordine[a]
            if rec[k] != k: area[rec[k]] += area[k]
        for a in range(m):
            k = ordine[a]; r = rec[k]
            if r == k: continue
            j, i = k // nx, k % nx
            if fermo[j, i]: continue
            L = dx * (1.41421 if (abs(r - k) != 1 and abs(r - k) != nx) else 1.)
            f = K * area[k] ** .46 * semi[j, i] / L; hr = h[r // nx, r % nx]
            v = h[j, i] + risale * (B[j, i] - h[j, i])
            v = (v + f * hr) / (1 + f) if v > hr else v
            h[j, i] = max(v, minimo[j, i])
    return h, area.reshape(nz, nx)
# le citta' stanno su cime piatte: il tufo sotto di loro resiste [Probabile per Veio]
RESISTE = np.ones(B.shape)
for la, lo, ra in [(42.0240,12.4010,1000),(41.9715,12.5130,420),(41.9392,12.4985,320),(42.0185,12.5325,420)]:
    d = np.hypot(XX - xz(la, lo)[0], ZZ - xz(la, lo)[1]); RESISTE *= .06 + .94 * ss(ra * .6, ra * 1.1, d)
    w = 1 - ss(ra * .5, ra, d); w = w * (B > 40); B = B * (1 - w * .8) + w * .8 * np.median(B[d < ra * .4])
fermo = np.zeros(B.shape, np.int64); fermo[dentro] = 1
fermo[(D0 < 60) | (Dv < 60) | (D2 < 30)] = 2; fermo[dentro & (H0 < 6.2)] = 2
Q = np.where(D0 < np.minimum(Dv, D2), Q0, np.where(Dv < D2, Qv, Q2)); vicino = np.minimum(np.minimum(D0, Dv), D2)
minimo = np.where(vicino < 3000, Q + 1.2, 4)
h = B.copy(); h[(fermo == 2) & ~dentro] = (Q + .8)[(fermo == 2) & ~dentro]
h, area = incidi(h, B, np.exp(rumore(120, 12) * .35) * RESISTE, fermo, 50, 1.0, P, .06, minimo)
# le valli dei torrenti si allargano: fondo stretto e versanti ripidi, l'altopiano resta piano in cima
V = B - h; V = np.minimum(B - minimo, .25 * V + 1.0 * ndi.gaussian_filter(V, 1.5) + .75 * ndi.gaussian_filter(V, 3.5))
h = np.where(dentro, H0, B - V)
peso2 = 1 - ss(0, 260, np.maximum(0, bordo)); h = np.where(dentro, H0, Hs * peso2 + h * (1 - peso2))
# altopiano di Veio: cima piatta tra i due fossi [Probabile]
# quota dei torrenti: quella del fondovalle trovato, sempre in discesa
def leggi(p): return ndi.map_coordinates(h, [(p[:, 1] - Z0) / P, (p[:, 0] - X0) / P], order=1, mode="nearest")
for f in FIUMI[3:]:
    y = np.minimum.accumulate(ndi.minimum_filter1d(leggi(f["p"]), 5) - .4); 
    if f["nome"] == "Cremera": y = np.maximum(y, 11.4)
    f["y"] = ndi.uniform_filter1d(np.minimum.accumulate(y), 9)
f = FIUMI[4]; k = np.argmin(np.hypot(*(FIUMI[3]["p"] - f["p"][-1]).T)); f["y"] = np.maximum(f["y"], FIUMI[3]["y"][k])

# ---------- strade: il percorso meno faticoso tra tappe note [Ipotesi] ----------
pend = np.hypot(*np.gradient(h, P))
acqua = (D0 < 62) | (Dv < 62) | (D2 < 24)
GUADO = xz(41.9395, 12.4688)
@njit(cache=True)
def cammino(costo, a, b):
    nz, nx = costo.shape; best = np.full(nz * nx, 1e18); prev = np.full(nz * nx, -1, np.int64)
    A = a[0] * nx + a[1]; Z = b[0] * nx + b[1]; best[A] = 0; coda = [(0.0, A)]
    while coda:
        q, k = heapq.heappop(coda)
        if k == Z: break
        if q > best[k]: continue
        j, i = k // nx, k % nx
        for dj in range(-2, 3):
            for di in range(-2, 3):
                if dj == 0 and di == 0 or (abs(dj) == 2 and di % 2 == 0) or (abs(di) == 2 and dj % 2 == 0): continue
                y, x = j + dj, i + di
                if 0 <= y < nz and 0 <= x < nx:
                    c = q + math.sqrt(dj*dj + di*di) * (costo[j, i] + costo[y, x]) * .5; r = y * nx + x
                    if c < best[r]: best[r] = c; prev[r] = k; heapq.heappush(coda, (c, r))
    out = [Z]
    while out[-1] != A: out.append(prev[out[-1]])
    return out[::-1]
cel = lambda p: (int(round((p[1] - Z0) / P)), int(round((p[0] - X0) / P)))
fatte = np.zeros(h.shape, bool)
def via(nome, tappe):
    out = []
    for a, b in zip(tappe, tappe[1:]):
        costo = 1 + (pend / .055) ** 2 * 1.2 + 60 * acqua + np.where(vicino < 160, .8, 0) + np.abs(rumore(500, 11)) * .35
        costo = np.where(np.hypot(XX - GUADO[0], ZZ - GUADO[1]) < 130, 1, costo); costo = np.where(fatte, costo * .45, costo)
        k = np.array(cammino(costo, cel(a), cel(b))); q = np.c_[gx[k % NX], gz[k // NX]]; q[0], q[-1] = a, b
        out += list(q[(1 if out else 0):])
    k = np.array(out); fatte[((k[:, 1] - Z0) / P).round().astype(int), ((k[:, 0] - X0) / P).round().astype(int)] = True
    s = passo(k, 90); s = np.r_[s[:1], ndi.uniform_filter1d(s, 3, axis=0)[1:-1], s[-1:]]
    return dict(nome=nome, p=passo(liscia(s, 2), 12))
VILL = (330, -150)
CITTA = {k: xz(*v) for k, v in dict(Veio=(42.0240,12.4010), Fidenae=(41.9715,12.5130), Antemnae=(41.9392,12.4985), Crustumerium=(42.0185,12.5325)).items()}
STRADE = [via("Via di Veio", [VILL, (150,-620), xz(41.905,12.482), xz(41.9365,12.4725), GUADO, xz(41.951,12.4600), CITTA["Veio"]]),
          via("Via del sale, verso Fidene", [xz(41.905,12.482), xz(41.930,12.494), CITTA["Antemnae"], xz(41.9475,12.5045), CITTA["Fidenae"], CITTA["Crustumerium"]]),
          via("Sentiero di Veio alla Cremera", [CITTA["Veio"], xz(42.010,12.445), xz(42.003,12.485)])]

# ---------- copertura del suolo: 0..255 a 60 m ----------
b_citta = np.zeros(h.shape); 
for k, r in dict(Veio=2600, Fidenae=1500, Antemnae=900, Crustumerium=1500).items():
    d = np.hypot(XX - CITTA[k][0], ZZ - CITTA[k][1]); b_citta = np.maximum(b_citta, 1 - ss(r * .45, r, d))
Dstr = np.minimum.reduce([dist(s["p"][::4], np.zeros(len(s["p"][::4])), XX, ZZ, 900.)[0] for s in STRADE])
casali = ndi.gaussian_filter((rng.random(h.shape) < .00020).astype(float), 9); casali = np.clip(casali / casali.max() * 1.5, 0, 1)
piatto = 1 - ss(.09, .2, pend)
coltivo = np.clip(b_citta * .95 + casali * .7 + (1 - ss(60, 420, Dstr)) * .28, 0, 1) * piatto * ss(70, 130, vicino)
coltivo = np.clip((coltivo + rumore(420, 21) * .13 - .30) * 2.2, 0, 1)
umido = np.clip((1 - ss(40, 170, vicino)) * .75 + (1 - ss(8, 40, D3)) * .5 + rumore(300, 22) * .12, 0, 1) * (pend < .1)
piana = ss(9, 2, h - np.where(vicino < 3000, Q + 3, -99))
bosco = .56 + ss(.05, .16, pend) * .45 + rumore(900, 23) * .22 + rumore(260, 24) * .13 - piana * .5 - b_citta * .55 - (1 - ss(20, 220, Dstr)) * .18
bosco = np.clip(bosco, 0, 1) * (1 - coltivo)
# vicino al Palatino la copertura vera continua un po' oltre il bordo
vnuc = np.frombuffer(raw, "u1", n * n, 20 + 5 * n * n).reshape(n, n)
vb = ndi.map_coordinates(ndi.uniform_filter((vnuc == 3).astype(float), 9), [(1500 - ZZ.clip(-1490, 1490)) / 10, (XX.clip(-1490, 1490) + 1500) / 10], order=1)
pb = 1 - ss(0, 500, bordo); bosco = bosco * (1 - pb) + vb * pb; coltivo *= 1 - pb
# villaggi: spiazzi senza alberi ne' campi
for k, r in dict(Veio=620, Fidenae=230, Antemnae=170, Crustumerium=240).items():
    d = np.hypot(XX - CITTA[k][0], ZZ - CITTA[k][1]); s = ss(r * .8, r * 1.15, d + rumore(150, 31) * 25); bosco *= s; coltivo *= s
print("bosco %.2f coltivo %.2f" % ((bosco > .5).mean(), (coltivo > .5).mean()), "quote", h.min().round(1), h.max().round(1), "Veio", leggi(np.array([CITTA["Veio"]])).round(1))

# ---------- capanne dei villaggi vicini: solo aspetto [Ipotesi] ----------
CASE = []
for k, (num, r) in dict(Veio=(150, 480), Fidenae=(34, 210), Antemnae=(20, 150), Crustumerium=(36, 220)).items():
    pr = []
    nuclei = [np.array(CITTA[k])] * 3 + [np.array(CITTA[k]) + rng.normal(0, r * .42, 2) for _ in range(max(1, num // 26))]  # un nucleo fitto e gruppi sparsi, come i villaggi villanoviani [Probabile]
    for _ in range(9000):
        if len(pr) >= num: break
        q = nuclei[rng.integers(len(nuclei))] + rng.normal(0, 26 + num * .2, 2); q = np.round(q / 2) * 2
        a = np.array([[q[0] + dx, q[1] + dz] for dx in (-7, 7) for dz in (-7, 7)]); y = leggi(a)
        if np.ptp(y) > 1.5 or np.hypot(*(q - CITTA[k])) > r or any(np.hypot(*(q - o)) < 17 for o in pr): continue
        if min(np.hypot(*(s["p"] - q).T).min() for s in STRADE) < 9: continue
        pr.append(q)
    for q in pr: CASE.append([int(q[0]), int(q[1]), int(rng.choice([0, 1, 2], p=[.55, .33, .12])), int(rng.integers(4))])
    print(k, len(pr), "capanne")

# ---------- pacchetto ----------
def comprimi(a, tipo):
    a = np.asarray(a).astype(tipo); d = np.diff(a.astype(np.int64), axis=1, prepend=0); d[:, 0] = np.diff(a[:, 0].astype(np.int64), prepend=0)
    z = zlib.compressobj(9, zlib.DEFLATED, -15); return base64.b64encode(z.compress(d.astype(tipo).tobytes()) + z.flush()).decode()
def linea(p): return [int(round(v)) if abs(v - round(v)) < .05 else round(float(v), 1) for q in p for v in q]
pacco = dict(versione=1, nota="Rilievo approssimato [Ipotesi], fuori dal Palatino non e' satellite. Generato da tools/territorio/roma_veio.py",
    x0=X0, z0=Z0, passo=P, nx=NX, nz=NZ, quote=comprimi((h * 10).round(), "<i2"),
    copertura=dict(passo=2 * P, nx=(NX + 1) // 2, nz=(NZ + 1) // 2, **{k: comprimi((v[::2, ::2] * 255).round(), "u1") for k, v in dict(bosco=bosco, coltivo=coltivo, umido=umido).items()}),
    fiumi=[dict(nome=f["nome"], larghezza=f["larghezza"], profondita=f["profondita"], p=linea(f["p"]), y=[round(float(v), 2) for v in f["y"]]) for f in FIUMI],
    strade=[dict(nome=s["nome"], p=linea(s["p"])) for s in STRADE], guado=[round(v) for v in GUADO],
    citta=[dict(nome=k, x=round(v[0]), z=round(v[1])) for k, v in CITTA.items()], case=CASE)
out = QUI / "public/territorio/roma_veio.json"; out.write_text(json.dumps(pacco, separators=(",", ":"), ensure_ascii=False)); print(out, out.stat().st_size // 1024, "KB")
for s in STRADE: print(s["nome"], round(np.hypot(*np.diff(s["p"], axis=0).T).sum() / 1000, 1), "km")
if len(sys.argv) > 1:
    from PIL import Image, ImageDraw
    gy, gx_ = np.gradient(h, P); luce = (1 - gx_ * 3 - gy * 3).clip(.3, 1.8)
    base = np.stack([h * .9 + 70, h * .6 + 100, h * .5 + 60], -1)
    base = base * (1 - bosco[..., None] * .55) + coltivo[..., None] * np.array([90, 60, 0]); im = (base * luce[..., None]).clip(0, 255).astype("u1")
    im = Image.fromarray(im); d = ImageDraw.Draw(im); t = lambda p: [((x - X0) / P, (z - Z0) / P) for x, z in p]
    for f in FIUMI: d.line(t(f["p"]), fill=(60, 110, 190), width=max(1, round(f["larghezza"] / P)))
    for s in STRADE: d.line(t(s["p"]), fill=(255, 235, 180), width=1)
    for x, z, *_ in CASE: d.point(t([(x, z)]), fill=(255, 60, 30))
    im.save(sys.argv[1])
