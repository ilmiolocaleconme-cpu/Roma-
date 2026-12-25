"""Territorio largo: da Roma al mare e alle miniere dei Monti della Tolfa (78 x 69 km), a 100 m per punto.

Sta INTORNO a roma_veio.json (24 x 30 km, a 30 m), che resta com'e': dove i due si sovrappongono vale quello fine.
RILIEVO APPROSSIMATO [Ipotesi]: quote note di monti e pianure [Probabile], poi erosione. Non e' satellite.

Costa: quella di oggi, arretrata alla foce del Tevere: fra VIII e V secolo a.C. il fiume sfociava nella zona dei porti di
Claudio e Traiano, piu' a nord di Ostia (Giraudi 2007) [Probabile]; forma esatta e stagni [Ipotesi].
Miniere: rame a Poggio Malinverno (scavi dell'Istituto Archeologico Germanico) e ferro nel distretto Allumiere-Tolfa
[Certo che ci fossero minerali; sfruttamento nel 753 a.C. e posizione al metro: Ipotesi].

Uso: python3 tools/territorio/tirreno.py [anteprima.png]   ->  public/territorio/tirreno.json
"""
import base64, heapq, json, math, sys, zlib
from pathlib import Path
import numpy as np
from numba import njit
from scipy import ndimage as ndi
from scipy.interpolate import RBFInterpolator

QUI = Path(__file__).resolve().parents[2]
LAT0, LON0 = 41.8895, 12.483
MLAT = 111_320.0; MLON = MLAT * math.cos(math.radians(LAT0))
P = 100.0
X0, X1, Z0, Z1 = -64500, 13500, -43500, 25500  # riquadri interi da 3 km
NX, NZ = int((X1 - X0) / P) + 1, int((Z1 - Z0) / P) + 1
xz = lambda lat, lon: ((lon - LON0) * MLON, -(lat - LAT0) * MLAT)
rng = np.random.default_rng(753)
gx = X0 + np.arange(NX) * P; gz = Z0 + np.arange(NZ) * P
XX, ZZ = np.meshgrid(gx, gz)
ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
def rumore(scala, seme):
    r = np.random.default_rng(seme); n = r.standard_normal((int((Z1-Z0)/scala)+4, int((X1-X0)/scala)+4))
    return ndi.map_coordinates(n, [(ZZ - Z0) / scala + 1, (XX - X0) / scala + 1], order=3, mode="nearest")
def liscia(p, giri=3):
    p = [tuple(map(float, q)) for q in p]
    for _ in range(giri):
        r = [p[0]]
        for a, b in zip(p, p[1:]): r += [(a[0]*.75+b[0]*.25, a[1]*.75+b[1]*.25), (a[0]*.25+b[0]*.75, a[1]*.25+b[1]*.75)]
        p = r + [p[-1]]
    return p
def passo(p, d):
    p = np.array(p, float); s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2, int(round(s[-1] / d)) + 1); t = np.linspace(0, s[-1], n)
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]
@njit(cache=True)
def dist(P0, Y, XX, ZZ, R):
    D = np.full(XX.shape, 1e9); Q = np.zeros(XX.shape); dx = XX[0, 1] - XX[0, 0]; x0 = XX[0, 0]; z0 = ZZ[0, 0]; nz, nx = XX.shape
    for k in range(len(P0) - 1):
        ax, az = P0[k]; ux, uz = P0[k+1, 0] - ax, P0[k+1, 1] - az; q = max(1e-9, ux * ux + uz * uz)
        i0 = max(0, int((min(ax, ax+ux) - R - x0) / dx)); i1 = min(nx - 1, int((max(ax, ax+ux) + R - x0) / dx) + 1)
        j0 = max(0, int((min(az, az+uz) - R - z0) / dx)); j1 = min(nz - 1, int((max(az, az+uz) + R - z0) / dx) + 1)
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                x, z = XX[j, i], ZZ[j, i]; t = min(1., max(0., ((x-ax)*ux + (z-az)*uz) / q)); d = math.hypot(x-ax-ux*t, z-az-uz*t)
                if d < D[j, i]: D[j, i] = d; Q[j, i] = Y[k] + (Y[k+1] - Y[k]) * t
    return D, Q
@njit(cache=True)
def dentro_poli(P0, XX, ZZ):
    M = np.zeros(XX.shape, np.bool_); n = len(P0)
    for j in range(XX.shape[0]):
        for i in range(XX.shape[1]):
            x, z = XX[j, i], ZZ[j, i]; c = False; b = n - 1
            for a in range(n):
                if (P0[a, 1] > z) != (P0[b, 1] > z) and x < (P0[b, 0] - P0[a, 0]) * (z - P0[a, 1]) / (P0[b, 1] - P0[a, 1]) + P0[a, 0]: c = not c
                b = a
            M[j, i] = c
    return M

# ---------- mare, stagni, lago ----------
COSTA = [(42.34,11.58),(42.28,11.645),(42.25,11.680),(42.227,11.702),(42.205,11.715),(42.18,11.728),(42.16,11.735),(42.145,11.742),(42.128,11.752),(42.115,11.765),(42.098,11.785),(42.085,11.795),
 (42.07,11.808),(42.05,11.818),(42.035,11.823),(42.027,11.833),(42.030,11.850),(42.034,11.865),(42.036,11.885),(42.032,11.905),(42.024,11.925),(42.018,11.945),(42.013,11.958),(42.005,11.980),
 (41.990,12.005),(41.975,12.030),(41.958,12.055),(41.945,12.075),(41.935,12.095),(41.928,12.105),(41.915,12.130),(41.900,12.148),(41.880,12.165),(41.860,12.182),(41.840,12.200),(41.820,12.218),
 (41.800,12.234),(41.785,12.242),(41.777,12.243),(41.768,12.250),(41.755,12.266),(41.740,12.285),(41.720,12.310),(41.700,12.340),(41.680,12.370),(41.660,12.405),(41.640,12.430),(41.600,12.480)]
costa = np.array(liscia([xz(*q) for q in COSTA], 2)); poli = np.r_[costa, [(costa[-1][0], 90000), (-120000, 90000), (-120000, costa[0][1])]]
Dc = dist(costa, np.zeros(len(costa)), XX, ZZ, 1500.)[0]; mare = dentro_poli(poli, XX, ZZ)
S = np.where(mare, -np.minimum(Dc, 1270), np.minimum(Dc, 1270)) + rumore(700, 41) * 12
def ovale(lat, lon, a, b, gradi, seme):
    x, z = xz(lat, lon); g = math.radians(gradi); u, v = (XX-x)*math.cos(g) + (ZZ-z)*math.sin(g), -(XX-x)*math.sin(g) + (ZZ-z)*math.cos(g)
    r = np.hypot(u / a, v / b); return ((r - 1) * min(a, b) + rumore(1300, seme) * b * .07).clip(-1270, 1270)
STAGNI = np.minimum(ovale(41.7540, 12.3150, 2500, 800, 40, 42), ovale(41.8420, 12.2420, 2900, 850, 52, 43))  # Ostia e Maccarese: acqua salmastra, saline
LAGO = ovale(42.1210, 12.2310, 4700, 4250, 20, 44); YLAGO = 164.0
ferma = np.minimum(np.minimum(S, STAGNI), LAGO)      # distanza dalla riva piu' vicina, negativa in acqua

# ---------- fiumi ----------
dentro_json = json.loads((QUI / "public/territorio/roma_veio.json").read_text())
fi = {f["nome"]: f for f in dentro_json["fiumi"]}; capo = lambda f, k: (f["p"][k], f["p"][k + 1])
tv = fi["Tevere a valle"]; tn = fi["Tevere"]; an = fi["Aniene"]
foce = liscia([capo(tv, -2)] + [xz(*q) for q in [(41.803,12.407),(41.792,12.414),(41.783,12.402),(41.787,12.384),(41.798,12.372),(41.801,12.354),(41.791,12.342),(41.780,12.336),(41.777,12.320),(41.786,12.306),(41.788,12.290),(41.779,12.280),(41.775,12.264),(41.777,12.247),(41.7775,12.236)]])
monte = liscia([xz(*q) for q in [(42.281,12.552),(42.262,12.575),(42.243,12.590),(42.225,12.603),(42.205,12.608),(42.185,12.624),(42.165,12.616),(42.145,12.626),(42.128,12.614)]] + [capo(tn, 0)])
anm = liscia([xz(41.9330, 12.6455), xz(41.9300, 12.636), capo(an, 0)])
FIUMI = [dict(nome="Tevere alla foce", larghezza=100, profondita=3.5, p=passo(foce, 60), da=tv["y"][-1], a=.15), dict(nome="Tevere a monte", larghezza=90, profondita=3.2, p=passo(monte, 60), da=21.0, a=tn["y"][0]),
         dict(nome="Aniene a monte", larghezza=34, profondita=2.0, p=passo(anm, 60), da=17.6, a=an["y"][0])]
TORR = [("Arrone", 10, .7, [(42.083,12.268),(42.060,12.280),(42.030,12.266),(42.000,12.272),(41.970,12.255),(41.935,12.248),(41.905,12.226),(41.882,12.212),(41.868,12.190),(41.8630,12.1740)]),
        ("Mignone", 14, .8, [(42.180,12.110),(42.200,12.075),(42.205,12.030),(42.196,11.985),(42.212,11.940),(42.208,11.890),(42.198,11.850),(42.204,11.810),(42.192,11.775),(42.1870,11.7200)]),
        ("Marta", 16, .9, [(42.281,11.815),(42.266,11.782),(42.250,11.762),(42.240,11.735),(42.2330,11.7060),(42.2310,11.6950)]),
        ("Fosso Vaccina", 6, .5, [(42.062,12.115),(42.035,12.122),(42.010,12.092),(41.985,12.085),(41.962,12.072),(41.9480,12.0620)])]

# ---------- quote note (m) [Probabile] ----------
NOTE = [(42.160,11.900,520),(42.152,11.885,600),(42.150,11.937,480),(42.118,11.935,560),(42.135,11.965,430),(42.175,11.930,400),(42.180,11.880,330),(42.130,11.860,330),(42.100,11.870,250),(42.075,11.880,180),(42.110,11.810,60),
 (42.090,11.805,20),(42.050,11.850,70),(42.060,11.950,150),(42.030,11.980,50),(42.090,12.000,330),(42.060,12.040,300),(42.075,12.070,400),(42.045,12.100,280),(42.002,12.108,85),(42.020,12.150,200),(41.975,12.105,35),(41.950,12.110,12),
 (41.985,12.180,130),(41.955,12.200,80),(41.920,12.200,35),(41.880,12.220,12),(41.870,12.280,55),(41.920,12.290,85),(41.835,12.300,28),(41.810,12.290,8),(41.840,12.240,2),(41.785,12.260,1),(41.755,12.300,1),(41.730,12.330,3),(41.780,12.370,55),(41.760,12.400,60),(41.740,12.380,25),
 (41.700,12.390,12),(41.680,12.440,45),(41.720,12.460,70),(41.760,12.470,72),(41.700,12.520,95),(41.750,12.540,120),(41.690,12.600,210),(41.740,12.630,260),(41.790,12.560,90),(41.800,12.630,130),(41.810,12.480,40),(41.850,12.640,75),(41.900,12.640,60),
 (42.095,12.175,290),(42.135,12.120,370),(42.160,12.135,430),(42.155,12.290,600),(42.175,12.240,470),(42.175,12.180,420),(42.080,12.215,190),(42.090,12.270,185),(42.110,12.320,250),(42.055,12.220,170),(42.050,12.300,170),(42.195,12.100,380),(42.220,12.105,390),(42.240,12.060,300),(42.270,12.030,260),
 (42.245,12.225,290),(42.270,12.170,380),(42.200,12.310,270),(42.240,12.345,220),(42.270,12.400,190),(42.140,12.380,270),(42.115,12.395,290),(42.155,12.430,240),(42.205,12.480,240),(42.150,12.505,200),(42.180,12.550,140),(42.240,12.560,90),(42.270,12.460,170),(42.150,12.590,70),(42.120,12.550,95),(42.200,12.640,120),(42.260,12.640,200),(42.100,12.645,140),(42.030,12.645,130),(41.970,12.645,80),
 (42.255,11.800,150),(42.245,11.770,120),(42.270,11.850,140),(42.230,11.830,110),(42.225,11.740,20),(42.200,11.760,30),(42.170,11.780,70),(42.150,11.790,100),(42.220,11.920,190),(42.250,11.950,220),(42.190,12.010,240),(42.145,12.020,320),(42.110,12.060,340)]
pn = np.array([xz(a, b) for a, b, _ in NOTE]); vn = np.array([c for *_, c in NOTE], float)
fx, fz = np.meshgrid(gx[::8], gz[::8])
B = RBFInterpolator(pn / 1000, vn, smoothing=.3, kernel="linear")(np.c_[fx.ravel(), fz.ravel()] / 1000).reshape(fx.shape)
B = ndi.map_coordinates(B, [(ZZ - Z0) / P / 8, (XX - X0) / P / 8], order=3, mode="nearest").clip(2, 650)
sx, sz = xz(42.245, 12.502); B = B + 520 * np.exp(-(((XX-sx)*.8+(ZZ-sz)*.6)/900)**2 - ((-(XX-sx)*.6+(ZZ-sz)*.8)/2100)**2)  # Soratte, isolato
ruv = np.clip(B / 160, .08, 1.6); B = B + (rumore(4200, 1) * 26 + rumore(1800, 2) * 18 + rumore(800, 3) * 9 + rumore(330, 4) * 4) * ruv
# pianura costiera: sale piano dalla riva, piu' larga verso il delta
B = np.minimum(B, .6 + np.maximum(0, S) * .006 + 900 * ss(150, 1270, S) ** 2); B = np.minimum(B, 1.2 + np.maximum(0, STAGNI) * .003 + 900 * ss(500, 1270, STAGNI))
B = np.maximum(B, .8)
B = np.where(LAGO < 1270, YLAGO + 1 + (np.maximum(B, YLAGO + 4) - YLAGO - 1) * ss(-50, 1100, LAGO), B)

# ---------- valli dei fiumi ----------
def leggi(M, p): return ndi.map_coordinates(M, [(p[:, 1] - Z0) / P, (p[:, 0] - X0) / P], order=1, mode="nearest")
for n, l, pr, q in TORR:
    p = passo(liscia([xz(*k) for k in q]), 60); y = np.minimum.accumulate(ndi.minimum_filter1d(leggi(ndi.gaussian_filter(B, 3), p), 9))
    if n == "Arrone": y[0] = YLAGO - .4
    s = np.linspace(0, 1, len(p)); y = np.minimum(y, y[0]) * (1 - .28 * np.sin(np.pi * s)) ; y = ndi.uniform_filter1d(np.minimum.accumulate(y), 15); y = np.minimum.accumulate(np.maximum(y, .1)); k = np.flatnonzero(leggi(S, p) < 260)
    if len(k): y[k[0]:] = np.minimum(y[k[0]:], .1)
    y = np.minimum.accumulate(ndi.uniform_filter1d(y, 9)); FIUMI.append(dict(nome=n, larghezza=l, profondita=pr, p=p, y=y))
vic = np.full(B.shape, 1e9); Q = np.zeros(B.shape)
for f in FIUMI:
    if "y" not in f:
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(f["p"], axis=0).T))]; f["y"] = f["da"] + (f["a"] - f["da"]) * s / s[-1]
    D, q = dist(f["p"], f["y"], XX, ZZ, 4500.); g = f["larghezza"] > 50; L = (900 + rumore(2600, 5) * 260).clip(420) if g else 130 + 6 * f["larghezza"]
    piana = q + (3.0 if g else 1.4) + D * .0012; B = np.minimum(B, piana + (np.maximum(B, piana) - piana) * ss(L, L * 2.3 + 300, D))
    m = D < vic; vic = np.where(m, D, vic); Q = np.where(m, q, Q)

# ---------- il pezzo fine (Roma-Veio) al suo posto ----------
def gonfia(b64, tipo, nx, nz):
    a = np.frombuffer(zlib.decompress(base64.b64decode(b64), -15), tipo).reshape(nz, nx).astype(np.int64).copy(); a[:, 0] = np.cumsum(a[:, 0]); return np.cumsum(a, axis=1).astype(tipo)
J = dentro_json; HI = gonfia(J["quote"], "<i2", J["nx"], J["nz"]) / 10.0
ix0, iz0, ix1, iz1 = J["x0"], J["z0"], J["x0"] + (J["nx"] - 1) * J["passo"], J["z0"] + (J["nz"] - 1) * J["passo"]
def interno(M, ps): return ndi.map_coordinates(ndi.uniform_filter(M, 3), [(ZZ.clip(iz0, iz1) - iz0) / ps, (XX.clip(ix0, ix1) - ix0) / ps], order=1, mode="nearest")
fuori = np.hypot(np.maximum(0, np.maximum(ix0 - XX, XX - ix1)), np.maximum(0, np.maximum(iz0 - ZZ, ZZ - iz1))); den = fuori <= 0
H0 = interno(HI, J["passo"]); Hs = H0.copy()
for s in (3, 8, 18): Hs = np.where(fuori > s * 90, ndi.gaussian_filter(H0, s), Hs)
w = 1 - ss(0, 2600, fuori); w = np.where(vic < 1500, w * ss(200, 1500, vic), w)
B = np.where(den, H0, Hs * w + B * (1 - w)); B = np.where(den, B, np.maximum(B, np.where(vic < 700, Q + 1, .8)))

# ---------- erosione ----------
@njit(cache=True)
def incidi(h, B, semi, fermo, giri, K, dx, risale, minimo):
    nz, nx = h.shape; N = nz * nx
    dj = np.array([-1,-1,-1,0,0,1,1,1]); di = np.array([-1,0,1,-1,1,-1,0,1]); area = np.ones(N)
    for g in range(giri):
        rec = np.full(N, -1, np.int64); fatto = np.zeros(N, np.bool_); ordine = np.empty(N, np.int64); m = 0; coda = [(0.0, 0)]; coda.pop()
        for j in range(nz):
            for i in range(nx):
                k = j * nx + i
                if fermo[j, i] == 2 or j == 0 or i == 0 or j == nz-1 or i == nx-1: heapq.heappush(coda, (h[j, i], k)); fatto[k] = True; rec[k] = k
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
            L = dx * (1.41421 if (abs(r - k) != 1 and abs(r - k) != nx) else 1.); f = K * area[k] ** .46 * semi[j, i] / L; hr = h[r // nx, r % nx]
            v = h[j, i] + risale * (B[j, i] - h[j, i]); v = (v + f * hr) / (1 + f) if v > hr else v; h[j, i] = max(v, minimo[j, i])
    return h
CITTA = {k: xz(*v) for k, v in dict(Caere=(42.0030,12.1060), Tarquinia=(42.2545,11.7990), Pyrgi=(42.0185,11.9640), Ficana=(41.7790,12.3660), Elceto=(42.1640,11.8900)).items()}
RAGGIO = dict(Caere=(800,70), Tarquinia=(900,80), Pyrgi=(300,16), Ficana=(260,18), Elceto=(260,16))
MINIERE = [dict(nome="Rame di Malinverno", tipo="rame", q=xz(42.1690,11.9150)), dict(nome="Ferro della Tolfa", tipo="ferro", q=xz(42.1360,11.9180))]
RES = np.ones(B.shape)
for k, (x, z) in CITTA.items():
    ra = RAGGIO[k][0]; d = np.hypot(XX - x, ZZ - z); RES *= .06 + .94 * ss(ra * .6, ra * 1.2, d); q = 1 - ss(ra * .5, ra * 1.1, d); q *= S > 60; B = B * (1 - q * .85) + q * .85 * np.median(B[d < ra * .7])
fermo = np.zeros(B.shape, np.int64); fermo[den] = 1; fermo[(vic < 90) | (ferma < 30)] = 2
livello = np.where(LAGO < 200, YLAGO, 0); minimo = np.where(vic < 700, Q + 1.1, .6); minimo = np.where(LAGO < 1200, np.maximum(minimo, YLAGO + .6), minimo)
h = B.copy(); a = (vic < 90) & ~den; h[a] = (Q + .8)[a]; a = (ferma < 30) & ~den; h[a] = (livello + .6)[a]
h = incidi(h, B, np.exp(rumore(330, 12) * .35) * RES, fermo, 36, 3.2, P, .07, minimo)
V = np.minimum(B - minimo, .45 * (B - h) + .55 * ndi.gaussian_filter(B - h, 1.1)); h = np.where(den, H0, np.where(fermo == 2, h, B - V))
w = 1 - ss(0, 500, fuori); w = np.where(vic < 900, w * ss(150, 900, vic), w); h = np.where(den, H0, Hs * w + h * (1 - w))
h = np.where(ferma < 0, livello - np.minimum(40, -ferma * .03), h)

# ---------- strade: il percorso meno faticoso fra tappe [Ipotesi] ----------
pend = np.hypot(*np.gradient(h, P))
@njit(cache=True)
def cammino(costo, a, b):
    nz, nx = costo.shape; best = np.full(nz * nx, 1e18); prev = np.full(nz * nx, -1, np.int64); A = a[0] * nx + a[1]; Z = b[0] * nx + b[1]; best[A] = 0; coda = [(0.0, A)]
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
Dte = np.minimum(vic, dist(np.array(tv["p"]).reshape(-1, 2), np.zeros(len(tv["p"]) // 2), XX, ZZ, 3000.)[0]); grande = np.minimum(dist(FIUMI[0]["p"], FIUMI[0]["y"], XX, ZZ, 400.)[0], dist(np.array(tv["p"]).reshape(-1, 2), np.zeros(len(tv["p"]) // 2), XX, ZZ, 400.)[0])
fatte = np.zeros(h.shape, bool)
def via(nome, tappe):
    out = []
    for a, b in zip(tappe, tappe[1:]):
        costo = 1 + (pend / .06) ** 2 * 1.2 + 400 * (grande < 130) + 300 * (ferma < 70) + 5 * (Dte < 120) + np.abs(rumore(900, 11)) * .35
        costo = np.where((np.abs(XX) < 1600) & (np.abs(ZZ) < 1600), 500, costo); costo = np.where(fatte, costo * .45, costo)
        k = np.array(cammino(costo, cel(a), cel(b))); q = np.c_[gx[k % NX], gz[k // NX]]; q[0], q[-1] = a, b; out += list(q[(1 if out else 0):])
    k = np.array(out); fatte[((k[:, 1] - Z0) / P).round().astype(int), ((k[:, 0] - X0) / P).round().astype(int)] = True
    s = passo(k, 260); s = np.r_[s[:1], ndi.uniform_filter1d(s, 3, axis=0)[1:-1], s[-1:]]; return dict(nome=nome, p=passo(liscia(s, 3), 20))
VEIO = [(c["x"], c["z"]) for c in J["citta"] if c["nome"] == "Veio"][0]; RM, FE = MINIERE[0]["q"], MINIERE[1]["q"]
STRADE = [via("Via del sale, fino al mare", [(-760, 1620), CITTA["Ficana"], xz(41.7680, 12.2900), xz(41.7715, 12.2560)]),
          via("Via delle miniere, da Veio alla Tolfa", [VEIO, CITTA["Caere"], FE, CITTA["Elceto"], RM]),
          via("Via di Pyrgi, da Caere al mare", [CITTA["Caere"], CITTA["Pyrgi"]]), via("Via di Tarquinia, dalle miniere", [CITTA["Elceto"], CITTA["Tarquinia"]])]

# ---------- copertura del suolo ----------
b_citta = np.zeros(h.shape)
for k, r in dict(Caere=3200, Tarquinia=3400, Pyrgi=1500, Ficana=1500, Elceto=900).items(): d = np.hypot(XX - CITTA[k][0], ZZ - CITTA[k][1]); b_citta = np.maximum(b_citta, 1 - ss(r * .45, r, d))
Dstr = np.minimum.reduce([dist(s["p"][::4], np.zeros(len(s["p"][::4])), XX, ZZ, 900.)[0] for s in STRADE])
cas = ndi.gaussian_filter((rng.random(h.shape) < .0011).astype(float), 3.2); cas = np.clip(cas / cas.max() * 1.6, 0, 1); piatto = 1 - ss(.08, .19, pend)
coltivo = np.clip(b_citta * .95 + cas * .7 + (1 - ss(60, 500, Dstr)) * .25, 0, 1) * piatto * ss(90, 200, vic) * ss(150, 500, ferma) * (1 - ss(330, 450, h)); coltivo = np.clip((coltivo + rumore(500, 21) * .13 - .30) * 2.2, 0, 1)
umido = np.clip((1 - ss(60, 300, vic)) * .7 + (1 - ss(60, 900, STAGNI)) * .9 + (1 - ss(20, 160, LAGO)) * .6 + rumore(500, 22) * .1, 0, 1) * (pend < .1)
piana = ss(9, 2, h - np.where(vic < 4000, Q + 3, -99))
bosco = .52 + ss(.05, .17, pend) * .42 + ss(200, 420, h) * .2 + rumore(1500, 23) * .22 + rumore(420, 24) * .13 - piana * .45 - b_citta * .5 - (1 - ss(20, 260, Dstr)) * .15 - (1 - ss(60, 900, STAGNI)) * .5
bosco = np.clip(bosco, 0, 1) * (1 - coltivo) * ss(40, 200, ferma)
for k, (x, z) in CITTA.items(): r = RAGGIO[k][0]; s = ss(r * .75, r * 1.2, np.hypot(XX - x, ZZ - z) + rumore(300, 31) * 30); bosco *= s; coltivo *= s
for m in MINIERE: s = ss(150, 420, np.hypot(XX - m["q"][0], ZZ - m["q"][1]) + rumore(300, 32) * 40); bosco *= s; coltivo *= s
cop = {}
for k, v in dict(bosco=bosco, coltivo=coltivo, umido=umido).items():
    c = J["copertura"]; M = gonfia(c[k], "u1", c["nx"], c["nz"]) / 255.0; I = interno(M, c["passo"]); q = 1 - ss(0, 1200, fuori); cop[k] = np.where(den, I, I * q + v * (1 - q))

# ---------- capanne ----------
CASE = []
for k, (r, num) in RAGGIO.items():
    c = np.array(CITTA[k]); pr = []; nuclei = [c] * 3 + [c + rng.normal(0, r * .35, 2) for _ in range(max(1, num // 14))]
    for _ in range(9000):
        if len(pr) >= num: break
        q = np.round((nuclei[rng.integers(len(nuclei))] + rng.normal(0, 28 + num * .3, 2)) / 2) * 2
        if np.hypot(*(q - c)) > r or any(np.hypot(*(q - o)) < 18 for o in pr) or leggi(ferma, q[None])[0] < 60: continue
        if np.ptp(leggi(h, np.array([[q[0] + a, q[1] + b] for a in (-7, 7) for b in (-7, 7)]))) > 1.6 or min(np.hypot(*(s["p"] - q).T).min() for s in STRADE) < 10: continue
        pr.append(q)
    for q in pr: CASE.append([int(q[0]), int(q[1]), int(rng.choice([0, 1, 2], p=[.55, .33, .12])), int(rng.integers(4))])
    print(k, len(pr), "capanne, quota", leggi(h, c[None]).round(1), [round(v) for v in c])
for m in MINIERE:                    # quattro capanne di minatori accanto a ogni scavo
    n = 0
    for i in range(400):
        q = np.round((np.array(m["q"]) + rng.uniform(125, 185) * np.array([math.cos(i * 2.4), math.sin(i * 2.4)])) / 2) * 2
        if n == 4: break
        if min(np.hypot(*(s["p"] - q).T).min() for s in STRADE) < 12 or any(math.hypot(q[0] - c[0], q[1] - c[1]) < 20 for c in CASE): continue
        CASE.append([int(q[0]), int(q[1]), int(rng.integers(2)), int(rng.integers(4))]); n += 1
for m in MINIERE: print(m["nome"], "quota", leggi(h, np.array([m["q"]])).round(0), "km da Roma", round(np.hypot(*m["q"]) / 1000, 1))

# ---------- pacchetto ----------
def comprimi(a, tipo):
    a = np.asarray(a).astype(tipo); d = np.diff(a.astype(np.int64), axis=1, prepend=0); d[:, 0] = np.diff(a[:, 0].astype(np.int64), prepend=0)
    z = zlib.compressobj(9, zlib.DEFLATED, -15); return base64.b64encode(z.compress(d.astype(tipo).tobytes()) + z.flush()).decode()
linea = lambda p: [round(float(v), 1) for q in p for v in q]
q8 = lambda v: comprimi((v * 63).round() * 4, "u1")   # 64 gradini bastano e pesano meno
pacco = dict(versione=1, nota="Territorio largo, approssimato [Ipotesi]. Generato da tools/territorio/tirreno.py", x0=X0, z0=Z0, passo=int(P), nx=NX, nz=NZ, quote=comprimi((h * 5).round() * 2, "<i2"),
    copertura=dict(passo=int(P), nx=NX, nz=NZ, **{k: q8(v) for k, v in cop.items()}), riva=comprimi((128 + ferma / 10).round().clip(0, 255), "u1"),
    lago=dict(nome="Lago di Bracciano", x=round(xz(42.121, 12.231)[0]), z=round(xz(42.121, 12.231)[1]), r=6500, y=YLAGO),
    fiumi=[dict(nome=f["nome"], larghezza=f["larghezza"], profondita=f["profondita"], p=linea(f["p"]), y=[round(float(v), 2) for v in f["y"]]) for f in FIUMI], strade=[dict(nome=s["nome"], p=linea(s["p"])) for s in STRADE],
    citta=[dict(nome=k, x=round(v[0]), z=round(v[1])) for k, v in CITTA.items()], case=CASE, miniere=[dict(nome=m["nome"], tipo=m["tipo"], x=round(m["q"][0]), z=round(m["q"][1])) for m in MINIERE])
out = QUI / "public/territorio/tirreno.json"; out.write_text(json.dumps(pacco, separators=(",", ":"), ensure_ascii=False)); print(out.stat().st_size // 1024, "KB", "quote", h.min().round(1), h.max().round(1), "bosco %.2f coltivo %.2f mare %.2f" % ((bosco > .5).mean(), (coltivo > .5).mean(), (ferma < 0).mean()))
for s in STRADE: print(s["nome"], round(np.hypot(*np.diff(s["p"], axis=0).T).sum() / 1000, 1), "km")
if len(sys.argv) > 1:
    from PIL import Image, ImageDraw
    gy, gx_ = np.gradient(h, P); luce = (1 - gx_ * 4 - gy * 4).clip(.3, 1.8); base = np.stack([h * .25 + 95, h * .15 + 115, h * .12 + 70], -1) * (1 - cop["bosco"][..., None] * .5) + cop["coltivo"][..., None] * np.array([80, 55, 0]); im = base * luce[..., None]
    im[ferma < 0] = (40, 85, 130); im = Image.fromarray(im.clip(0, 255).astype("u1")); d = ImageDraw.Draw(im); t = lambda p: [((x - X0) / P, (z - Z0) / P) for x, z in p]
    for f in FIUMI: d.line(t(f["p"]), fill=(60, 110, 190), width=2 if f["larghezza"] > 50 else 1)
    for s in STRADE: d.line(t(s["p"]), fill=(255, 235, 180), width=1)
    d.rectangle(t([(ix0, iz0), (ix1, iz1)]), outline=(255, 255, 255))
    for x, z, *_ in CASE: d.point(t([(x, z)]), fill=(255, 60, 30))
    for m in MINIERE: x, z = t([m["q"]])[0]; d.ellipse((x-4, z-4, x+4, z+4), outline=(255, 120, 0) if m["tipo"] == "rame" else (200, 0, 0))
    im.save(sys.argv[1])
