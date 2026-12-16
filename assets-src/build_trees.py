"""Alberi e piante d'acqua dell'età regia, costruiti con Blender senza schermo.

Uso:  python build_trees.py <cartella_uscita> [specie ...]
Per ogni specie e fase di crescita produce:
  trees/<id>_<fase>.glb  nodi <id>_<fase>_LOD{0,1,2}_legno (corteccia cotta) e _foglie (carte con trasparenza a soglia)
                         le foglie sono un nodo a parte: il gioco le spegne in inverno per le specie che le perdono
  trees/<id>.json        fasi, età, altezze, triangoli, QA
  icons/<id>_<fase>.png  icona 256x256
Fasi: piantina, giovane, adulto, vecchio, ceppo (dopo il taglio). Le canne hanno una sola fase (cespo).
Le età e le altezze sono valori di gioco: affidabilità indicata in standard_scala.json.
"""
import bpy, math, os, sys, json, random, zlib
import numpy as np
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_props as bp
from build_props import material, link, join, tri_count, apply_all

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/trees"
ONLY = set(sys.argv[2:])
bp.OUT = OUT
FOGLIA_TEX = 256
CANNE_TEX = 512

# ---------- specie ----------
# H altezza adulta (m), tronco: quota dove comincia la chioma (frazione di H), largh: diametro chioma / H,
# forma: profilo della chioma, rami: rami principali, ang: gradi dalla verticale, foglia: forma nella texture,
# fs: lato della carta di foglie (m, adulto), dens: carte per metro di ramo secondario, sempre: sempreverde,
# fusti: tronchi che partono da terra, pendulo: rami che ricadono, dominante: il tronco arriva in cima
SPECIE = {
    "quercia": dict(nome="Quercia (roverella, cerro)", H=16, tronco=0.32, largh=0.9, forma="tonda", rami=7, ang=55, foglia="lobata",
                    fs=1.3, dens=2.2, verde=((0.17, 0.26, 0.08), (0.3, 0.4, 0.13)), cort=((0.18, 0.16, 0.13), (0.36, 0.33, 0.28)),
                    legno="duro", eta=(2, 15, 60, 200), d_tronco=0.7),
    "leccio": dict(nome="Leccio", H=13, tronco=0.25, largh=0.95, forma="tonda", rami=8, ang=50, foglia="piccola",
                   fs=1.1, dens=3.0, verde=((0.09, 0.15, 0.06), (0.18, 0.25, 0.1)), cort=((0.12, 0.11, 0.1), (0.25, 0.23, 0.21)),
                   legno="duro", eta=(2, 15, 60, 250), d_tronco=0.6, sempre=True),
    "olmo": dict(nome="Olmo campestre", H=18, tronco=0.35, largh=0.6, forma="ovale", rami=8, ang=35, foglia="ovale",
                 fs=1.2, dens=2.2, verde=((0.18, 0.28, 0.08), (0.32, 0.44, 0.14)), cort=((0.2, 0.17, 0.13), (0.38, 0.33, 0.26)),
                 legno="duro", eta=(2, 10, 40, 120), d_tronco=0.6, dominante=True),
    "pioppo": dict(nome="Pioppo bianco", H=22, tronco=0.25, largh=0.45, forma="ovale", rami=10, ang=30, foglia="tonda",
                   fs=1.2, dens=2.0, verde=((0.26, 0.33, 0.18), (0.52, 0.58, 0.44)), cort=((0.5, 0.5, 0.45), (0.72, 0.72, 0.66)),
                   legno="tenero", eta=(1, 6, 25, 70), d_tronco=0.7, dominante=True),
    "salice": dict(nome="Salice bianco", H=12, tronco=0.25, largh=0.9, forma="tonda", rami=6, ang=45, foglia="lanceolata",
                   fs=1.2, dens=2.6, verde=((0.3, 0.37, 0.22), (0.5, 0.56, 0.4)), cort=((0.22, 0.19, 0.15), (0.38, 0.34, 0.28)),
                   legno="tenero", eta=(1, 5, 20, 60), d_tronco=0.6, pendulo=0.5, fusti=2),
    "ontano": dict(nome="Ontano nero", H=15, tronco=0.2, largh=0.45, forma="conica", rami=11, ang=55, foglia="tonda",
                   fs=1.0, dens=2.2, verde=((0.1, 0.2, 0.06), (0.2, 0.3, 0.1)), cort=((0.12, 0.11, 0.1), (0.25, 0.22, 0.2)),
                   legno="tenero", eta=(1, 6, 30, 80), d_tronco=0.45, dominante=True),
    "fico": dict(nome="Fico", H=6, tronco=0.18, largh=1.25, forma="ombrello", rami=5, ang=55, foglia="fico",
                 fs=1.0, dens=2.0, verde=((0.15, 0.25, 0.07), (0.28, 0.38, 0.12)), cort=((0.42, 0.42, 0.4), (0.6, 0.6, 0.57)),
                 legno="tenero", eta=(1, 4, 15, 60), d_tronco=0.35, fusti=3),
    "corniolo": dict(nome="Corniolo", H=5, tronco=0.12, largh=0.95, forma="tonda", rami=6, ang=45, foglia="ovale",
                     fs=0.7, dens=2.8, verde=((0.17, 0.27, 0.08), (0.3, 0.42, 0.13)), cort=((0.28, 0.2, 0.14), (0.45, 0.33, 0.24)),
                     legno="duro", eta=(2, 8, 25, 100), d_tronco=0.2, fusti=3),
    # colture permanenti (src/core/colture.ts): arrivano come progressi durante l'età regia
    "olivo": dict(nome="Olivo coltivato", H=6.5, tronco=0.3, largh=1.15, forma="tonda", rami=5, ang=55, foglia="olivo",
                  fs=0.9, dens=3.0, verde=((0.24, 0.29, 0.2), (0.48, 0.52, 0.42)), cort=((0.28, 0.27, 0.24), (0.5, 0.48, 0.43)),
                  legno="duro", eta=(1, 6, 15, 200), d_tronco=0.55, sempre=True, contorto=True),
    "vite": dict(nome="Vite legata al palo", H=1.7, tronco=0.3, largh=0.45, forma="ovale", rami=7, ang=40, foglia="vite",
                 fs=0.24, dens=2.6, verde=((0.2, 0.32, 0.08), (0.36, 0.48, 0.14)), cort=((0.22, 0.16, 0.11), (0.4, 0.31, 0.22)),
                 legno="tenero", eta=(1, 2, 5, 40), d_tronco=0.055, filare=dict(giogo=1.15, meta=1.25, tutore=1.7, nodo=0.22)),
}
# piante d'acqua: cespo di steli e lame, una sola fase
CANNE = {
    "canna_palustre": dict(nome="Canna palustre (Phragmites)", H=3.3, steli=110, raggio=1.2, pennacchio=True,
                           verde=((0.32, 0.4, 0.16), (0.55, 0.6, 0.3)), largh_lama=0.045),
    "tifa": dict(nome="Tifa (mazza sorda)", H=2.0, steli=55, raggio=0.8, spiga=True,
                 verde=((0.25, 0.36, 0.12), (0.42, 0.52, 0.2)), largh_lama=0.035),
    "giunco": dict(nome="Giunco", H=1.1, steli=110, raggio=0.55,
                   verde=((0.16, 0.26, 0.08), (0.26, 0.38, 0.12)), largh_lama=0.012),
}
FASI = ("piantina", "giovane", "adulto", "vecchio")

# ---------- texture delle foglie (disegnata, niente immagini esterne) ----------

def _foglia_mask(xx, yy, forma):
    """maschera di una foglia lunga 1 sull'asse x, da 0 (attacco) a 1 (punta)"""
    t = np.clip(xx, 0, 1)
    if forma == "vite":
        # foglia palmata a 5 lobi con il margine dentato e l'insenatura del picciolo
        du, dv = xx - 0.5, yy
        r, th = np.hypot(du, dv), np.arctan2(dv, du)
        rmax = 0.47 * (0.74 + 0.26 * np.cos(5 * th)) * (1 + 0.035 * np.cos(44 * th))
        rmax = np.where(np.abs(np.abs(th) - np.pi) < 0.32, rmax * 0.35, rmax)
        return r < rmax
    if forma == "olivo": w = 0.085 * np.sin(np.pi * t) ** 0.7
    elif forma == "lanceolata": w = 0.13 * np.sin(np.pi * t) ** 0.8
    elif forma == "tonda": w = 0.42 * np.sin(np.pi * t) ** 0.6
    elif forma == "piccola": w = 0.3 * np.sin(np.pi * t) ** 0.7
    elif forma == "lobata": w = 0.3 * np.sin(np.pi * t) ** 0.7 * (0.78 + 0.22 * np.cos(t * 2 * np.pi * 3.5))
    elif forma == "fico": w = 0.5 * np.sin(np.pi * t) ** 0.5 * (0.7 + 0.3 * np.abs(np.cos(t * np.pi * 1.5)))
    else: w = 0.3 * np.sin(np.pi * t) ** 0.75
    return (xx > 0) & (xx < 1) & (np.abs(yy) < w)

# le foglie si disegnano 4 volte più grandi e si riducono alla fine: bordi puliti e nervature visibili,
# stessa texture (FOGLIA_TEX) e quindi stesso peso nel gioco
FOGLIA_SS = 4

def texture_foglie(ident, sp):
    """rametto con foglie su sfondo trasparente: una sola texture per specie"""
    n = FOGLIA_TEX * FOGLIA_SS
    rng = np.random.default_rng(zlib.crc32(ident.encode()))
    img = np.zeros((n, n, 4), np.float32)
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / n
    c1, c2 = np.array(sp["verde"][0]) * 1.35, np.array(sp["verde"][1]) * 1.35
    forma = sp["foglia"]
    num = {"fico": 9, "vite": 11, "tonda": 26, "lanceolata": 60, "olivo": 90, "piccola": 70}.get(forma, 34)
    lung = {"fico": 0.36, "vite": 0.3, "tonda": 0.17, "lanceolata": 0.22, "olivo": 0.17, "piccola": 0.1}.get(forma, 0.16)
    argento = np.array((0.62, 0.66, 0.6))  # rovescio delle foglie d'olivo
    for k in range(num):
        r = math.sqrt(rng.uniform(0.0, 1.0)) * 0.36
        a = rng.uniform(0, 2 * math.pi)
        cx, cy = 0.5 + r * math.cos(a), 0.5 + r * math.sin(a)
        ang = a + rng.uniform(-0.6, 0.6)
        L = lung * rng.uniform(0.8, 1.2)
        dx, dy = X - cx, Y - cy
        u = (dx * math.cos(ang) + dy * math.sin(ang)) / L + 0.15
        v = (-dx * math.sin(ang) + dy * math.cos(ang)) / L
        m = _foglia_mask(u, v, forma)
        mix = rng.uniform(0, 1)
        col = c1 * (1 - mix) + c2 * mix
        if forma == "olivo" and rng.random() < 0.4: col = argento * rng.uniform(0.85, 1.05)
        if forma == "vite":
            th = np.arctan2(v, u - 0.5); rr = np.hypot(u - 0.5, v)
            nerv = np.zeros_like(m)
            for a0 in (0.0, 1.25, -1.25, 2.4, -2.4):  # 5 nervature dal picciolo
                nerv |= (np.abs(np.sin(th - a0)) * rr < 0.008) & (np.cos(th - a0) > 0)
            luce = 0.8 + 0.3 * (1 - rr / 0.47)
        else:
            luce = 0.75 + 0.35 * (v / 0.5) + 0.15 * u  # nervatura e lato in luce
            nerv = np.abs(v) < (0.006 if forma == "olivo" else 0.012)
        for ch in range(3):
            val = col[ch] * np.clip(luce, 0.55, 1.25) * np.where(nerv, 0.78, 1.0)
            img[..., ch] = np.where(m, val, img[..., ch])
        img[..., 3] = np.where(m, 1.0, img[..., 3])
    # frutti dipinti nella texture (nessun triangolo in più): grappoli sulla vite, olive sull'olivo
    frutti = {"vite": (3, 26, 0.022, (0.2, 0.12, 0.22)), "olivo": (9, 1, 0.016, (0.16, 0.18, 0.1))}.get(forma)
    if frutti:
        gruppi, chicchi, rag, colf = frutti
        for g in range(gruppi):
            a = rng.uniform(0, 2 * math.pi); r = rng.uniform(0.1, 0.3)
            gx, gy = 0.5 + r * math.cos(a), 0.5 + r * math.sin(a)
            for c in range(chicchi):
                t = c / max(1, chicchi - 1)
                px = gx + rng.normal(0, 0.03 * (1 - 0.7 * t)); py = gy - 0.09 * t  # grappolo a cono che pende
                d = np.hypot(X - px, (Y - py) * (1.0 if forma == "vite" else 0.7))
                mm = d < rag
                ombra = np.clip(1.15 - d / rag * 0.5, 0.6, 1.2)
                for ch in range(3): img[..., ch] = np.where(mm, colf[ch] * ombra, img[..., ch])
                img[..., 3] = np.where(mm, 1.0, img[..., 3])
    # rametti al centro
    for k in range(5):
        a = rng.uniform(0, 2 * math.pi)
        for s in np.linspace(0, 0.38, 60 * FOGLIA_SS):
            px, py = int((0.5 + s * math.cos(a)) * n), int((0.5 + s * math.sin(a)) * n)
            for w in range(FOGLIA_SS):
                q = min(n - 1, px + w)
                if 0 <= q < n and 0 <= py < n and img[py, q, 3] < 1: img[py, q] = (0.22, 0.17, 0.12, 1)
    # riduzione: media pesata dall'opacità (niente aloni scuri sui bordi)
    f, N = FOGLIA_SS, FOGLIA_TEX
    blocchi = img.reshape(N, f, N, f, 4)
    a = blocchi[..., 3].sum(axis=(1, 3))
    rgb = (blocchi[..., :3] * blocchi[..., 3:4]).sum(axis=(1, 3)) / np.maximum(a, 1e-6)[..., None]
    piccola = np.concatenate([rgb, (a / (f * f))[..., None]], axis=-1).astype(np.float32)
    return _immagine(f"{ident}_foglie", piccola)

def texture_canne(ident, sp):
    """metà sinistra: lama (verde in basso, paglia in alto); metà destra in alto: pennacchio; in basso: spiga di tifa;
    striscia a destra (x > 0.84): muro di canne per il livello lontano"""
    n = CANNE_TEX
    img = np.zeros((n, n, 4), np.float32)
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / n  # Y=0 riga in basso (convenzione Blender)
    c1, c2 = np.array(sp["verde"][0]), np.array(sp["verde"][1]); paglia = np.array((0.62, 0.55, 0.36))
    # lama: colonna x in [0.05,0.45], si stringe in punta
    w = 0.2 * (1 - Y) ** 0.6
    m = np.abs(X - 0.25) < w
    t = Y[..., None]
    col = (c1 * (1 - t) + c2 * t) * (1 - np.clip((Y[..., None] - 0.8) * 4, 0, 1)) + paglia * np.clip((Y[..., None] - 0.8) * 4, 0, 1)
    col = col * (0.85 + 0.3 * (np.abs(X - 0.25)[..., None] < 0.01))
    img[..., :3] = np.where(m[..., None], col, 0); img[..., 3] = m
    # pennacchio: nuvola di fili bruno-viola
    rng = np.random.default_rng(3)
    pm = np.zeros((n, n), bool)
    for k in range(260):
        y0 = rng.uniform(0.55, 0.95); x0 = 0.68 + rng.normal(0, 0.025)
        L = rng.uniform(0.05, 0.15); a = rng.uniform(-0.9, 0.9) + math.pi / 2
        for s in np.linspace(0, L, 24):
            px, py = int(min(0.82, x0 + s * math.cos(a) * 0.6) * n), int((y0 - s * math.sin(a) * 0.3 + s * 0.2) * n)
            if 0 <= px < n and 0 <= py < n: pm[py, px] = True; pm[min(py + 1, n - 1), px] = True
    img[pm] = (0.42, 0.33, 0.3, 1.0)
    # spiga della tifa: cilindro bruno scuro x in [0.68,0.82], y in [0.08,0.4]
    sm = (np.abs(X - 0.7) < 0.07 * np.sqrt(np.clip(1 - ((Y - 0.24) / 0.16) ** 2, 0, 1))) & (Y > 0.08) & (Y < 0.4)
    img[sm] = (0.25, 0.15, 0.08, 1.0)
    # muro di canne visto da lontano: x in [0.84,1.0] per tutta l'altezza (y 0 -> 1 = base -> cima)
    rng2 = np.random.default_rng(5)
    x0, x1 = 0.84, 1.0
    for k in range(130):
        cx = rng2.uniform(x0 + 0.005, x1 - 0.005); h = rng2.uniform(0.7, 1.0); lean = rng2.normal(0, 0.01)
        wl = rng2.uniform(0.003, 0.007)
        mm = (np.abs(X - (cx + lean * Y)) < wl * (1.2 - Y)) & (Y < h) & (X > x0) & (X < x1)
        mix = rng2.uniform(0, 1)
        colw = (c1 * (1 - mix) + c2 * mix)
        img[mm, :3] = colw * 0.9; img[mm, 3] = 1
        if sp.get("pennacchio") and rng2.random() < 0.35:
            pm2 = ((X - (cx + lean * h)) ** 2 / 0.004 ** 2 + (Y - h + 0.03) ** 2 / 0.03 ** 2 < 1) & (X > x0) & (X < x1)
            img[pm2] = (0.45, 0.36, 0.32, 1.0)
    return _immagine(f"{ident}_canne", img)

def _immagine(nome, arr, dati=False):
    n = arr.shape[0]
    im = bpy.data.images.new(nome, n, n, alpha=True)
    if dati: im.colorspace_settings.name = 'Non-Color'
    im.pixels[:] = arr.reshape(-1).tolist()
    im.file_format = 'PNG'
    im.pack()
    return im

def materiale_carte(nome, img):
    m = bpy.data.materials.new(nome); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.75
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = img
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    # alpha a soglia: l'esportatore glTF lo scrive come alphaMode MASK
    r = nt.nodes.new("ShaderNodeMath"); r.operation = 'ROUND'
    nt.links.new(t.outputs["Alpha"], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs["Alpha"])
    m.use_backface_culling = False
    return m

# ---------- crescita della struttura ----------

def profilo(forma, t):
    """raggio relativo della chioma alla quota relativa t (0 base, 1 cima)"""
    t = min(max(t, 0.0), 1.0)
    if forma == "conica": return max(0.05, (1 - t) ** 0.9)
    if forma == "ovale": return max(0.08, math.sin(math.pi * (0.15 + 0.85 * t)) ** 0.8)
    if forma == "ombrello": return max(0.1, math.sin(math.pi * (0.3 + 0.7 * t)) ** 0.4)
    return max(0.1, math.sin(math.pi * (0.1 + 0.9 * t)) ** 0.55)  # tonda

class Albero:
    def __init__(self, sp, fase, seme):
        self.sp, self.fase = sp, fase
        self.rng = random.Random(seme)
        k = {"piantina": 0.05, "giovane": 0.35, "adulto": 1.0, "vecchio": 1.12}[fase]
        self.H = max(0.45, sp["H"] * k)
        self.livelli = {"piantina": 1, "giovane": 2, "adulto": 3, "vecchio": 3}[fase]
        self.rami = []   # (punti, raggio base, raggio punta, livello)
        self.foglie = []  # (centro, normale, lato)
        self.centro = Vector((0, 0, self.H * (sp["tronco"] + (1 - sp["tronco"]) * 0.5)))

    def piega(self, a, d, L, n, gravita):
        pts = [a]; p = a.copy(); d = d.normalized()
        for i in range(n):
            j = Vector((self.rng.gauss(0, 1), self.rng.gauss(0, 1), self.rng.gauss(0, 0.5))) * 0.12
            d = (d + j + Vector((0, 0, -gravita * (i + 1) / n))).normalized()
            p = p + d * (L / n); pts.append(p.copy())
        return pts

    def cresci(self):
        sp, rng = self.sp, self.rng
        if sp.get("filare") and self.fase != "piantina": return self.cresci_filare()
        if self.fase == "piantina":
            pts = self.piega(Vector((0, 0, 0)), Vector((0, 0, 1)), self.H, 4, 0)
            self.rami.append((pts, 0.012, 0.004, 0))
            for i in range(5):
                p = pts[1 + i % 4] + Vector((0, 0, 0.03 * i))
                self.foglie.append((p, Vector((math.cos(i * 2.4), math.sin(i * 2.4), 0.6)).normalized(), min(0.3, self.H * 0.3)))
            return
        H = self.H; r0 = sp["d_tronco"] * 0.7 * (H / sp["H"]) ** 1.1
        if self.fase == "vecchio": r0 *= 1.35
        nf = sp.get("fusti", 1) if self.fase != "giovane" else max(1, sp.get("fusti", 1) - 1)
        for f in range(nf):
            a0 = rng.uniform(0, 2 * math.pi)
            base = Vector((math.cos(a0), math.sin(a0), 0)) * (0.0 if nf == 1 else r0 * 0.8)
            incl = 0.0 if nf == 1 else 0.18 + 0.1 * f
            d0 = Vector((math.cos(a0) * incl, math.sin(a0) * incl, 1)).normalized()
            alto = H * (0.92 if sp.get("dominante") else sp["tronco"] + 0.12)
            tronco = self.piega(base, d0, alto, 6, 0)
            if sp.get("contorto"):  # olivo: tronco che gira e si allarga
                tronco = [q + Vector((math.sin(q.z * 2.3 + f) * 0.12, math.cos(q.z * 1.9 + f) * 0.12, 0)) * (1 if q.z > 0.05 else 0) for q in tronco]
            rt = r0 / math.sqrt(nf)
            self.rami.append((tronco, rt, rt * (0.35 if sp.get("dominante") else 0.6), 0))
            self.rami_principali(tronco, rt, nf)

    def cresci_filare(self):
        """vite legata al giogo di canne (Varrone I 8): tronco fino al giogo, due braccia lungo il filare (asse x),
        tralci che salgono e ricadono con le foglie"""
        sp, rng, F = self.sp, self.rng, self.sp["filare"]
        giovane = self.fase == "giovane"
        z = F["giogo"] * (0.6 if giovane else 1.0)
        r0 = sp["d_tronco"] * 0.5 * (1.4 if self.fase == "vecchio" else 1.0)
        tronco = [Vector((0, 0, 0))]
        for i in range(1, 6):
            t = i / 5
            tronco.append(Vector((math.sin(t * 5.1) * 0.03 + 0.035 * t, math.cos(t * 4.3) * 0.025, z * t)))  # si torce e si accosta al tutore
        self.rami.append((tronco, r0, r0 * 0.75, 0))
        self.centro = Vector((0, 0, z + 0.2))
        braccio = F["meta"] * (0.35 if giovane else 0.8)
        for lato in (-1, 1):
            # il braccio si avvolge attorno alla canna del giogo (un giro ogni 0,6 m), non le sta sopra
            pts = [tronco[-1].copy()]
            avv = 0.022 if not giovane else 0.0
            for i in range(1, 9):
                x = lato * braccio * i / 8; fi = abs(x) / 0.6 * 2 * math.pi
                pts.append(Vector((x, avv * math.sin(fi), z + avv * math.cos(fi))))
            self.rami.append((pts, r0 * 0.6, r0 * 0.35, 1))
            n = 2 if giovane else 4
            for k in range(n):
                p = pts[1 + k * (len(pts) - 2) // max(1, n - 1)] if n > 1 else pts[-1]
                d = Vector((lato * rng.uniform(0.1, 0.4), rng.uniform(-0.5, 0.5), 1.0)).normalized()
                L = rng.uniform(0.45, 0.7) * (0.6 if giovane else 1.0)
                q = self.piega(p, d, L, 4, 0.35)  # il tralcio sale e poi ricade
                self.rami.append((q, r0 * 0.25, r0 * 0.1, 2))
                self.metti_foglie(q)

    def rami_principali(self, tronco, rt, nf):
        sp, rng, H = self.sp, self.rng, self.H
        z0, z1 = H * sp["tronco"], H * 0.95
        n = max(3, int(sp["rami"] * (0.7 if self.fase == "giovane" else 1.0) / math.sqrt(nf) + 0.5))
        R = sp["largh"] * H * 0.5 * (1.3 if self.fase == "vecchio" else 1.0)
        if self.fase == "vecchio": n += 2
        if sp.get("dominante"): n = int(n * 1.4)
        for i in range(n):
            if sp.get("dominante"):
                t = (i + 0.5) / n; z = z0 + (z1 - z0) * t * 0.85
            else:
                t = (i + 0.5) / n; z = z0 + (tronco[-1].z - z0) * (0.3 + 0.7 * t)
            a = i * 2.39996 + rng.uniform(-0.3, 0.3)
            # punto del tronco a quella quota
            p = min(tronco, key=lambda q: abs(q.z - z)).copy()
            tc = (z - z0) / max(1e-3, (z1 - z0))
            L = R * profilo(sp["forma"], tc) * rng.uniform(0.85, 1.15) + H * 0.05
            ang = math.radians(sp["ang"] + rng.uniform(-10, 10) - (15 * tc if sp.get("dominante") else 0))
            if not sp.get("dominante"):  # rami che salgono a formare la chioma
                L = L * 1.25; ang = math.radians(sp["ang"] * 0.75 + rng.uniform(-8, 8))
            d = Vector((math.cos(a) * math.sin(ang), math.sin(a) * math.sin(ang), math.cos(ang)))
            if self.fase == "vecchio" and rng.random() < 0.12:  # ramo spezzato: corto e senza foglie
                self.rami.append((self.piega(p, d, L * 0.3, 2, 0), rt * 0.3, rt * 0.2, 1)); continue
            pts = self.piega(p, d, L, 4, sp.get("pendulo", 0) * 0.3)
            r1 = rt * 0.55 * (L / (R + 1e-3)) ** 0.5
            self.rami.append((pts, r1, r1 * 0.3, 1))
            if self.livelli >= 2: self.rametti(pts, r1, L, 2)
            else: self.metti_foglie(pts)

    def rametti(self, pts, r, L, liv):
        sp, rng = self.sp, self.rng
        n = 3 if liv == 2 else 2
        n += 1 if self.livelli >= 3 and liv == 2 else 0
        for i in range(n):
            t = 0.35 + 0.6 * (i + rng.uniform(0, 0.5)) / n
            k = min(int(t * (len(pts) - 1)), len(pts) - 2)
            p = pts[k].lerp(pts[k + 1], 0.5)
            dir_ = (pts[k + 1] - pts[k]).normalized()
            lato = dir_.cross(Vector((0, 0, 1)))
            if lato.length < 0.1: lato = Vector((1, 0, 0))
            lato = lato.normalized() * (1 if i % 2 else -1)
            d = (dir_ * 0.6 + lato * 0.6 + Vector((0, 0, 0.3 - sp.get("pendulo", 0)))).normalized()
            l2 = L * rng.uniform(0.35, 0.5)
            q = self.piega(p, d, l2, 3, sp.get("pendulo", 0))
            self.rami.append((q, r * 0.45, r * 0.15, liv))
            if liv < self.livelli and liv < 3: self.rametti(q, r * 0.45, l2, liv + 1)
            else: self.metti_foglie(q)
        self.metti_foglie(pts[-2:])

    def metti_foglie(self, pts):
        sp, rng = self.sp, self.rng
        lung = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
        fs = sp["fs"] * 1.5 * (0.6 if self.fase == "giovane" else 1.0) * (0.95 if self.fase == "vecchio" else 1.0)
        n = max(1, int(lung * sp["dens"] * 2.2 / max(fs, 0.3) + 0.5))
        for i in range(n):
            t = rng.uniform(0.3, 1.0)
            k = min(int(t * (len(pts) - 1)), len(pts) - 2)
            p = pts[k].lerp(pts[k + 1], t * (len(pts) - 1) - k)
            p += Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))) * fs * 0.2
            nrm = (p - self.centro); nrm.z *= 0.6
            self.foglie.append((p, nrm.normalized() if nrm.length > 1e-3 else Vector((0, 0, 1)), fs * rng.uniform(0.8, 1.2)))

# ---------- mesh ----------

def mesh_rami(rami, nome, lati_tronco=8, res_grossi=2):
    """tutti i rami in due curve (tronchi e rami grossi più rotondi), convertite in mesh"""
    oggetti = []
    for gruppo, res in (([r for r in rami if r[3] <= 1], res_grossi), ([r for r in rami if r[3] >= 2], 0)):
        if not gruppo: continue
        cu = bpy.data.curves.new(nome, 'CURVE'); cu.dimensions = '3D'
        cu.bevel_depth = 1.0; cu.bevel_resolution = res; cu.resolution_u = 2 if res else 1
        if res_grossi == 0: cu.use_fill_caps = False
        cu.use_fill_caps = True
        for pts, r0, r1, _ in gruppo:
            spl = cu.splines.new('POLY'); spl.points.add(len(pts) - 1)
            for i, p in enumerate(pts):
                t = i / (len(pts) - 1)
                spl.points[i].co = (*p, 1); spl.points[i].radius = r0 + (r1 - r0) * t
        ob = link(bpy.data.objects.new(nome + "_c", cu))
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob)
        oggetti.append(link(bpy.data.objects.new(nome, me)))
    o = join(oggetti, nome) if len(oggetti) > 1 else oggetti[0]
    # radici: allarga la base del tronco
    for v in o.data.vertices:
        if v.co.z < 0.5 and v.co.xy.length < 2.0:
            k = 1 + 0.6 * max(0.0, 1 - v.co.z / 0.5) ** 2
            v.co.x *= k; v.co.y *= k
    bp.smooth(o, 60)
    return o

def canne_filare(sp, fase, nodi=True):
    """canne di fiume del filare: tutore = fascio di 3 canne legate (cuspides di Varrone I 8), giogo = una canna
    orizzontale lunga quanto il passo fra due viti, così i giochi vicini fanno un filare continuo. Con nodi=True
    ogni canna ha i suoi nodi (le "falangi") ogni F['nodo'] m: un piccolo rigonfiamento, pochi triangoli in più."""
    F = sp["filare"]; r = 0.011
    def canna(a, b):
        L = (b - a).length; n = max(1, int(L / F["nodo"]))
        pts, rad = [a.copy()], [r]
        for i in range(1, n + 1):
            t = i / (n + 1) if i <= n else 1
            c = a.lerp(b, i * F["nodo"] / L) if i * F["nodo"] < L else None
            if c is None: break
            if nodi:
                d = (b - a).normalized() * 0.012
                pts += [c - d, c, c + d]; rad += [r, r * 1.45, r]
        pts.append(b.copy()); rad.append(r * 0.8)
        return pts, rad
    canne = []
    alto = F["tutore"] * (0.7 if fase == "giovane" else 1.0)
    for k in range(3):  # fascio di tre canne appena divaricate alla base
        a = Vector((0.07 + 0.018 * math.cos(k * 2.1), 0.018 * math.sin(k * 2.1), -0.15))
        canne.append(canna(a, Vector((0.075, 0.0, alto))))
    if fase != "giovane":
        z = F["giogo"]
        canne.append(canna(Vector((-F["meta"], 0.0, z)), Vector((F["meta"], 0.0, z))))
    if nodi:  # legature di vimini (il "salictarius" di Catone 11): solo da vicino
        def legaccio(c, asse):
            q = []
            for k in range(5):
                a = k * math.pi / 2
                d = Vector((0, math.cos(a), math.sin(a))) if asse == "x" else Vector((math.cos(a), math.sin(a), 0))
                q.append(c + d * 0.03)
            return q, [0.005] * 5
        for zt in (0.45, alto * 0.8):
            canne.append(legaccio(Vector((0.06, 0.0, zt)), "z"))  # ceppo legato al tutore
        if fase != "giovane":
            for x in (-0.9, -0.5, -0.15, 0.15, 0.5, 0.9):
                canne.append(legaccio(Vector((x, 0.0, F["giogo"])), "x"))  # braccio legato al giogo
    return canne

def mesh_canne(canne, nome):
    """curve a sezione di 5 lati, raggio per punto (i nodi), senza l'allargamento delle radici degli alberi"""
    cu = bpy.data.curves.new(nome, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = 1.0; cu.bevel_resolution = 0; cu.resolution_u = 1; cu.use_fill_caps = True
    for pts, rad in canne:
        spl = cu.splines.new('POLY'); spl.points.add(len(pts) - 1)
        for i, p in enumerate(pts): spl.points[i].co = (*p, 1); spl.points[i].radius = rad[i]
    ob = link(bpy.data.objects.new(nome + "_c", cu))
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob)
    o = link(bpy.data.objects.new(nome, me))
    for p_ in o.data.polygons: p_.use_smooth = True
    return o

def con_canne(legno, sp, fase, nome, canna_mat, nodi):
    """aggiunge le canne del filare al legno della vite, con il loro materiale (secondo slot)"""
    if not sp.get("filare") or fase in ("piantina", "ceppo"): return legno
    c = mesh_canne(canne_filare(sp, fase, nodi), nome + "_canne")
    c.data.materials.clear(); c.data.materials.append(legno.data.materials[0]); c.data.materials.append(canna_mat)
    for p_ in c.data.polygons: p_.material_index = 1
    for u in c.data.uv_layers: pass
    if not c.data.uv_layers: c.data.uv_layers.new()
    o = join([legno, c], legno.name)
    return o

def mesh_carte(foglie, nome, rng, croce=True):
    """ogni ciuffo di foglie = due carte incrociate; normali verso fuori dalla chioma (luce morbida come una nuvola)"""
    verts, faces, uvs, nrms = [], [], [], []
    for c, nrm, s in foglie:
        a = rng.uniform(0, math.pi)
        assi = [Vector((math.cos(a), math.sin(a), 0))]
        if croce: assi.append(Vector((-math.sin(a), math.cos(a), 0)))
        for ax in assi:
            up = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 1)).normalized()
            up = (up - ax * ax.dot(up)).normalized()
            h = s * 0.5; b = len(verts)
            for (u, v) in ((0, 0), (1, 0), (1, 1), (0, 1)):
                verts.append(c + ax * (u - 0.5) * 2 * h + up * (v - 0.5) * 2 * h); uvs.append((u, v)); nrms.append(nrm)
            faces.append((b, b + 1, b + 2, b + 3))
    o = bp.mesh_obj(nome, [tuple(v) for v in verts], faces)
    uvl = o.data.uv_layers.new(name="UVMap")
    for poly in o.data.polygons:
        for li in poly.loop_indices:
            uvl.data[li].uv = uvs[o.data.loops[li].vertex_index]
    o.data.normals_split_custom_set_from_vertices([tuple(n) for n in nrms])
    return o

def riduci_carte(foglie, quota, rng):
    """meno carte, più grandi: stessa copertura della chioma vista da lontano"""
    if len(foglie) <= quota: return foglie
    scelte = rng.sample(foglie, quota)
    k = math.sqrt(len(foglie) / quota) * 0.85
    return [(c, n, s * k) for c, n, s in scelte]

def ceppo(sp, nome):
    r = sp["d_tronco"] * 0.5 * 1.1
    prof = [(r * 1.5, 0.0), (r * 1.15, 0.12), (r, 0.3), (r * 0.98, 0.45)]
    o = bp.lathe(nome, prof, segs=12, cap_bottom=False, cap_top=True)
    for v in o.data.vertices:  # taglio un po' obliquo
        if v.co.z > 0.4: v.co.z += v.co.x * 0.15
    return o

def decima(o, bersaglio):
    t = tri_count(o)
    if t > bersaglio:
        d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = max(0.02, bersaglio / t); apply_all(o)
    return o

def texture_corteccia(ident, sp, n=256):
    """corteccia ripetibile (si ripete senza giunture) disegnata con funzioni periodiche, più la sua normal map"""
    rng = np.random.default_rng(zlib.crc32(ident.encode()))
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / n
    h = np.zeros((n, n), np.float32)
    for k in range(6):  # solchi verticali ondulati
        f = int(rng.integers(3, 9)); ph = rng.uniform(0, 2 * np.pi); a = rng.uniform(0.3, 1.0)
        w = int(rng.integers(1, 4))
        h += a * np.abs(np.sin(np.pi * f * X + 0.6 * np.sin(2 * np.pi * w * Y + ph)))
    for k in range(4):  # placche orizzontali
        f = int(rng.integers(4, 12)); ph = rng.uniform(0, 2 * np.pi)
        h += 0.25 * np.sin(2 * np.pi * f * Y + ph) * np.sin(2 * np.pi * int(rng.integers(2, 6)) * X)
    h = (h - h.min()) / (h.max() - h.min() + 1e-6)
    c1, c2 = np.array(sp["cort"][0]), np.array(sp["cort"][1])
    col = c1[None, None, :] * (1 - h[..., None]) + c2[None, None, :] * h[..., None]
    col *= (0.7 + 0.3 * h[..., None])
    img = np.concatenate([col, np.ones((n, n, 1), np.float32)], -1)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 3; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 3
    nz = 1 / np.sqrt(gx ** 2 + gy ** 2 + 1)
    nm = np.stack([(-gx * nz + 1) / 2, (-gy * nz + 1) / 2, (nz + 1) / 2, np.ones_like(nz)], -1)
    return _immagine(f"{ident}_corteccia", img.astype(np.float32)), _immagine(f"{ident}_corteccia_nrm", nm.astype(np.float32), dati=True)

def materiale_corteccia(ident, sp):
    col, nrm = texture_corteccia(ident, sp)
    m = bpy.data.materials.new(ident + "_corteccia"); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.9
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = col
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = nrm
    nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = 0.8
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    m.use_backface_culling = True  # i rami sono chiusi: niente facce interne da disegnare
    return m

def materiale_tinta(nome, c):
    m = bpy.data.materials.new(nome); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*c, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
    return m

def uv_tubi(o, lato=1.2):
    """UV della corteccia in metri: lungo il ramo (u) e attorno (v), così una sola texture ripetuta va bene
    per tutti i rami e tutte le fasi. Le curve convertite danno u = 0..1 lungo il ramo e v = 0..1 attorno."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    uv = bm.loops.layers.uv.active
    visti = set()
    for f0 in bm.faces:
        if f0.index in visti: continue
        isola, pila = [], [f0]; visti.add(f0.index)
        while pila:
            f = pila.pop(); isola.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in visti: visti.add(g.index); pila.append(g)
        loops = [l for f in isola for l in f.loops]
        base = [l.vert.co for l in loops if l[uv].uv.x < 0.01]; cima = [l.vert.co for l in loops if l[uv].uv.x > 0.99]
        if not base or not cima: continue
        cb = sum(base, Vector()) / len(base); cc = sum(cima, Vector()) / len(cima)
        L = max(0.05, (cc - cb).length)
        r = sum((p - cb).length for p in base) / len(base)
        giri = max(1, round(2 * math.pi * r / lato))
        for l in loops:
            l[uv].uv = (l[uv].uv.x * L / lato, l[uv].uv.y * giri)
    bm.to_mesh(o.data); bm.free()

def uv_ceppo(o, lato=1.2):
    """ceppo: corteccia avvolta attorno (cilindrica)"""
    if not o.data.uv_layers: o.data.uv_layers.new(name="UVMap")
    uvl = o.data.uv_layers.active
    for p in o.data.polygons:
        for li in p.loop_indices:
            v = o.data.vertices[o.data.loops[li].vertex_index].co
            uvl.data[li].uv = ((math.atan2(v.y, v.x) / (2 * math.pi) + 0.5) * 2, v.z / lato)

def costruisci_fase(ident, fase, mats):
    """una fase (piantina, giovane, adulto, vecchio, ceppo) nella scena già pronta; restituisce i LOD"""
    sp = SPECIE[ident]; nome = f"{ident}_{fase}"
    rng = random.Random(zlib.crc32(nome.encode()))
    cort, taglio, mf = mats[:3]
    if fase == "ceppo":
        legno = ceppo(sp, nome + "_LOD0_legno"); uv_ceppo(legno)
        legno.data.materials.clear(); legno.data.materials.append(cort); legno.data.materials.append(taglio)
        for p_ in legno.data.polygons: p_.material_index = 1 if p_.normal.z > 0.8 else 0
        foglie = []
        H = 0.5
    else:
        al = Albero(sp, fase, rng.randrange(1 << 30)); al.cresci()
        legno = mesh_rami(al.rami, nome + "_LOD0_legno"); uv_tubi(legno); bp.set_mat(legno, cort)
        foglie = al.foglie; H = al.H
    decima(legno, {"piantina": 100, "giovane": 600, "adulto": 1400, "vecchio": 1700, "ceppo": 200}[fase])
    legno.name = nome + "_LOD0_legno"
    c = legno.copy(); c.data = legno.data.copy(); link(c); c.name = f"{nome}_LOD1_legno"
    decima(c, max(24, int(tri_count(legno) * 0.3)))
    canna_mat = mats[3] if len(mats) > 3 else None
    if canna_mat:  # canne dopo la riduzione: i nodi restano interi vicino, da lontano canne lisce
        legno = con_canne(legno, sp, fase, nome + "_LOD0_legno", canna_mat, True); legno.name = nome + "_LOD0_legno"
        c = con_canne(c, sp, fase, nome + "_LOD1_legno", canna_mat, False); c.name = nome + "_LOD1_legno"
    lods = [[legno], [c]]
    # da lontano: solo tronco e i rami principali più lunghi, con metà dei punti e quattro lati (boschi interi)
    if fase == "ceppo":
        c2 = legno.copy(); c2.data = legno.data.copy(); link(c2); decima(c2, 24)
    else:
        grossi = [r for r in al.rami if r[3] == 0] + sorted([r for r in al.rami if r[3] == 1], key=lambda r: -len(r[0]))[:5]
        semplici = [(r[0][::2] + ([r[0][-1]] if len(r[0]) % 2 == 0 else []), r[1], r[2], 0) for r in grossi]
        c2 = mesh_rami(semplici, f"{nome}_LOD2_legno", res_grossi=0); uv_tubi(c2); bp.set_mat(c2, cort)
        if canna_mat: c2 = con_canne(c2, sp, fase, f"{nome}_LOD2_legno", canna_mat, False)
    c2.name = f"{nome}_LOD2_legno"
    lods.append([c2])
    if foglie:
        r2 = random.Random(7)
        for i, quota in ((0, len(foglie)), (1, max(4, len(foglie) // 3)), (2, max(3, min(16, len(foglie) // 12)))):
            o = mesh_carte(riduci_carte(foglie, quota, r2), f"{nome}_LOD{i}_foglie", r2, croce=(i < 2 or fase == "piantina"))
            bp.set_mat(o, mf)
            lods[i].append(o)
    tri = [sum(tri_count(o) for o in g) for g in lods]
    return lods, {"fase": fase, "altezza_m": round(H, 2), "triangoli_lod": tri, "carte_foglie": len(foglie)}

def costruisci_albero(ident):
    """tutte le fasi di una specie in un solo file: corteccia e foglie condivise (una texture ciascuna)"""
    sp = SPECIE[ident]
    bp.reset()
    mats = (materiale_corteccia(ident, sp), materiale_tinta("taglio", (0.62, 0.48, 0.3)), materiale_carte(ident + "_foglie", texture_foglie(ident, sp)))
    if sp.get("filare"): mats = mats + (materiale_tinta("canna", (0.6, 0.53, 0.34)),)  # canna di fiume secca
    tutte, fasi = [], []
    for fase in FASI + ("ceppo",):
        lods, info = costruisci_fase(ident, fase, mats)
        tutte.append((fase, lods)); fasi.append(info)
    os.makedirs(os.path.join(OUT, "trees"), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for _, lods in tutte:
        for g in lods:
            for o in g: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "trees", ident + ".glb"), use_selection=True, export_format='GLB',
                              export_yup=True, export_apply=True)
    # icone: una per fase, solo il LOD0 di quella fase visibile
    for fase, lods in tutte:
        for f2, l2 in tutte:
            for i, g in enumerate(l2):
                for o in g: o.hide_render = not (f2 == fase and i == 0)
        pts = [o.matrix_world @ Vector(c) for o in lods[0] for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        cornice = bp.mesh_obj("cornice", [tuple(lo), tuple(hi)], [])
        for ob in [o for o in bpy.data.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(ob)
        bp.icon([cornice], f"{ident}_{fase}")
        bpy.data.objects.remove(cornice)
    return fasi

# ---------- canne ----------

def costruisci_canne(ident):
    sp = CANNE[ident]; nome = f"{ident}_cespo"
    bp.reset()
    rng = random.Random(11)
    img = texture_canne(ident, sp); m = materiale_carte(ident + "_canne", img)

    def genera(nome_o, frazione, larg):
        """frazione degli steli e lame più larghe: da lontano meno steli ma la stessa massa verde"""
        rng = random.Random(11)
        verts, faces, uvs, nrms = [], [], [], []
        def nastro(p0, d, L, w, u0, u1, v0, v1, curva, seg=4):
            w *= larg
            lato = d.cross(Vector((0, 0, 1))); lato = lato.normalized() if lato.length > 1e-3 else Vector((1, 0, 0))
            b = len(verts)
            for i in range(seg + 1):
                t = i / seg
                p = p0 + Vector((0, 0, L * t)) + d * (curva * L * t * t)
                for s_, u in ((-1, u0), (1, u1)):
                    verts.append(p + lato * s_ * w * 0.5); uvs.append((u, v0 + (v1 - v0) * t))
                    nrms.append((d * 0.6 + Vector((0, 0, 0.4)) + lato * s_ * 0.3).normalized())
                if i: faces.append((b + 2 * i - 2, b + 2 * i - 1, b + 2 * i + 1, b + 2 * i))
        vento = Vector((rng.gauss(0, 1), rng.gauss(0, 1), 0)).normalized()  # tutto il cespo piega un po' dallo stesso lato
        for k in range(sp["steli"]):
            r = math.sqrt(rng.random()) * sp["raggio"]; a = rng.uniform(0, 2 * math.pi)
            tieni = rng.random() < frazione
            p = Vector((math.cos(a) * r, math.sin(a) * r, 0))
            d = (vento * 0.5 + Vector((math.cos(a), math.sin(a), 0)) * 0.4 * (r / sp["raggio"]) + Vector((rng.gauss(0, 0.25), rng.gauss(0, 0.25), 0))).normalized()
            # più alte al centro del cespo, più basse ai bordi
            L = sp["H"] * rng.uniform(0.8, 1.05) * (1.0 - 0.25 * (r / sp["raggio"]) ** 2)
            if not tieni: continue
            if ident == "giunco":
                nastro(p, d, L, sp["largh_lama"], 0.2, 0.3, 0.0, 0.85, 0.05)
                continue
            nastro(p, d, L, sp["largh_lama"] * 0.35, 0.235, 0.265, 0.0, 0.7, 0.06)
            nl = 3 if ident == "canna_palustre" else 2
            for j in range(nl):
                h = (0.25 + 0.2 * j) * L if ident == "canna_palustre" else 0.0
                d2 = (d + Vector((rng.gauss(0, 0.7), rng.gauss(0, 0.7), 0))).normalized()
                nastro(p + Vector((0, 0, h)), d2, L * (0.35 if ident == "canna_palustre" else 0.95), sp["largh_lama"], 0.05, 0.45, 0.0, 1.0,
                       0.6 if ident == "canna_palustre" else 0.2)
            top = p + Vector((0, 0, L)) + d * (0.06 * L)
            if sp.get("pennacchio") and rng.random() < 0.85:
                nastro(top - Vector((0, 0, 0.08)), d, 0.4, 0.2, 0.55, 0.82, 0.55, 0.95, 0.5, seg=2)
            if sp.get("spiga") and rng.random() < 0.6:
                nastro(top - Vector((0, 0, L * 0.25)), d, 0.3, 0.07, 0.63, 0.77, 0.06, 0.42, 0.0, seg=1)
        o = bp.mesh_obj(nome_o, [tuple(v) for v in verts], faces)
        uvl = o.data.uv_layers.new(name="UVMap")
        for poly in o.data.polygons:
            for li in poly.loop_indices:
                uvl.data[li].uv = uvs[o.data.loops[li].vertex_index]
        o.data.normals_split_custom_set_from_vertices([tuple(n) for n in nrms])
        bp.set_mat(o, m)
        return o
    def muro(nome_o):
        """da lontano: quattro carte incrociate con la texture del muro di canne (pochi triangoli, massa piena)"""
        R, H = sp["raggio"] * 1.05, sp["H"] * 0.95
        verts, faces, uvs = [], [], []
        for k in range(4):
            a = k * math.pi / 4; ax = Vector((math.cos(a), math.sin(a), 0)); b = len(verts)
            for (u, v) in ((0, 0), (1, 0), (1, 1), (0, 1)):
                verts.append(ax * (u - 0.5) * 2 * R + Vector((0, 0, v * H))); uvs.append((0.84 + 0.16 * u, v))
            faces.append((b, b + 1, b + 2, b + 3))
        o = bp.mesh_obj(nome_o, [tuple(v) for v in verts], faces)
        uvl = o.data.uv_layers.new(name="UVMap")
        for poly in o.data.polygons:
            for li in poly.loop_indices:
                uvl.data[li].uv = uvs[o.data.loops[li].vertex_index]
        o.data.normals_split_custom_set_from_vertices([tuple((Vector(v) * Vector((1, 1, 0)) + Vector((0, 0, 0.8))).normalized()) for v in verts])
        bp.set_mat(o, m)
        return o
    lods = [genera(nome + "_LOD0_foglie", 1.0, 1.0), genera(nome + "_LOD1_foglie", 0.3, 1.6), muro(nome + "_LOD2_foglie")]
    os.makedirs(os.path.join(OUT, "trees"), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for x in lods: x.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "trees", ident + ".glb"), use_selection=True, export_format='GLB',
                              export_yup=True, export_apply=True)
    bp.icon(lods, nome)
    return {"fase": "cespo", "altezza_m": sp["H"], "triangoli_lod": [tri_count(x) for x in lods]}

# ---------- QA ----------

def qa(ident, fasi):
    std = bp.STD["oggetti"].get(ident)
    out = []
    r = lambda n, e, m: out.append({"controllo": n, "esito": e, "motivo": m})
    ad = next((f for f in fasi if f["fase"] in ("adulto", "cespo")), None)
    if not std: r("scala", "WARNING", "specie senza misure nello standard")
    else:
        h = ad["altezza_m"]; lo, hi = std["altezza_m"]
        r("scala", "PASS" if lo <= h <= hi else "FAIL", f"altezza adulta {h} m; atteso {std['altezza_m']} ({std['affidabilita']})")
    lim = 6000
    peg = max(f["triangoli_lod"][0] for f in fasi)
    r("budget_telefono", "PASS" if peg <= lim else "FAIL", f"LOD0 più pesante {peg} triangoli, massimo {lim} (albero vicino)")
    lon = max(f["triangoli_lod"][2] for f in fasi)
    r("budget_lontano", "PASS" if lon <= 150 else "WARNING", f"LOD2 più pesante {lon} triangoli (boschi interi: obiettivo 150)")
    return out

def main():
    for ident, sp in SPECIE.items():
        if ONLY and ident not in ONLY: continue
        fasi = costruisci_albero(ident)
        meta = {"id": ident, "nome": sp["nome"], "tipo": "albero", "sempreverde": bool(sp.get("sempre")), "legname": sp["legno"],
                "eta_fasi_anni": dict(zip(FASI, sp["eta"])), "fasi": fasi}
        meta["qa"] = qa(ident, fasi)
        meta["stato"] = "BLOCCATO_QA" if any(c["esito"] == "FAIL" for c in meta["qa"]) else "IN_REVISIONE"
        meta["versione"] = os.environ.get("VERSIONE_ASSET", "0.1.0"); meta["approvazione"] = None
        json.dump(meta, open(os.path.join(OUT, "trees", ident + ".json"), "w"), ensure_ascii=False, indent=1)
        print("FATTO", ident, [(f["fase"], f["triangoli_lod"]) for f in fasi], meta["stato"], flush=True)
    for ident, sp in CANNE.items():
        if ONLY and ident not in ONLY: continue
        fasi = [costruisci_canne(ident)]
        meta = {"id": ident, "nome": sp["nome"], "tipo": "canneto", "fasi": fasi}
        meta["qa"] = qa(ident, fasi)
        meta["stato"] = "BLOCCATO_QA" if any(c["esito"] == "FAIL" for c in meta["qa"]) else "IN_REVISIONE"
        meta["versione"] = os.environ.get("VERSIONE_ASSET", "0.1.0"); meta["approvazione"] = None
        json.dump(meta, open(os.path.join(OUT, "trees", ident + ".json"), "w"), ensure_ascii=False, indent=1)
        print("FATTO", ident, fasi[0]["triangoli_lod"], meta["stato"], flush=True)

if __name__ == "__main__":
    main()
