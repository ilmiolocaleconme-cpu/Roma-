"""Capanne dell'età regia in alta qualità: texture fotografiche CC0 ripetute (UV in metri), condivise da tutti
gli edifici, e occlusione/sporco cotti nei colori dei vertici. Quattro forme + variante di paglia vecchia.
Uso: python3 capanne_hd.py <cartella_uscita> [tipo ...]"""
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, noise

OUT = sys.argv[1]; SOLO = set(sys.argv[2:])
TEX = os.environ.get("TEX", "/tmp/hd/tex/")

# forme [Probabile/Ipotesi]: capanna A del Cermalo (rettangolare ~17,6 m² interni, colmo su palo centrale);
# ovale e tonda dalle urne a capanna laziali; grande del capo = ipotesi di gioco
TIPI = {
    "capanna_ovale":        dict(A=2.3,  B=1.62, n=2.0, muro=1.55, colmo=4.1, gronda=1.13, meta=0.42, pali=12, seme=3),
    "capanna_rettangolare": dict(A=2.45, B=1.75, n=4.5, muro=1.6,  colmo=4.5, gronda=1.12, meta=0.68, pali=14, seme=5),
    "capanna_tonda":        dict(A=2.0,  B=2.0,  n=2.0, muro=1.5,  colmo=4.4, gronda=1.16, meta=0.0,  pali=11, seme=7),
    "capanna_grande":       dict(A=4.15, B=2.45, n=4.0, muro=2.0,  colmo=5.4, gronda=1.1,  meta=0.45, pali=20, seme=9, portico=True),
}

def nuova_scena():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    return sc

def mat(nome, col, nor=None, alpha=False, rough=0.9, ns=1.0):
    m = bpy.data.materials.new(nome); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = rough
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(TEX + col)
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if alpha:
        nt.links.new(t.outputs["Alpha"], b.inputs["Alpha"]); m.use_backface_culling = False
    if nor:
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = bpy.data.images.load(TEX + nor); tn.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = ns
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m

def materiali(vecchia):
    M = dict(paglia=mat("paglia_vecchia" if vecchia else "paglia", "paglia_vecchia_col.jpg" if vecchia else "paglia_col.jpg", "paglia_nor.jpg", ns=1.2),
             frangia=mat("frangia_vecchia" if vecchia else "frangia", "frangia_vecchia.png" if vecchia else "frangia.png", alpha=True),
             argilla=mat("argilla", "argilla_col.jpg", "argilla_nor.jpg", ns=3.0),
             legno=mat("legno", "legno_col.jpg", "legno_nor.jpg"),
             vimini=mat("vimini", "vimini_col.jpg", "vimini_nor.jpg"))
    b = bpy.data.materials.new("buio"); b.use_nodes = True
    p = b.node_tree.nodes["Principled BSDF"]; p.inputs["Base Color"].default_value = (0.014, 0.011, 0.008, 1); p.inputs["Roughness"].default_value = 1
    M["buio"] = b
    return M

def capanna(ident, A, B, n, muro, colmo, gronda, meta, pali, seme, portico=False, vecchia=False):
    rng = random.Random(seme); META = A * meta
    MAT = materiali(vecchia); ORD = list(MAT.keys())
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new("UVMap")

    def quad(vs, uvs, m):
        f = bm.faces.new([bm.verts.new(v) for v in vs]); f.material_index = ORD.index(m); f.smooth = True
        for l, uv in zip(f.loops, uvs): l[uvl].uv = uv

    def griglia(P, U, V, m):
        ni, nj = len(P), len(P[0]); vv = [[bm.verts.new(P[i][j]) for j in range(nj)] for i in range(ni)]
        for i in range(ni - 1):
            for j in range(nj - 1):
                f = bm.faces.new([vv[i][j], vv[i + 1][j], vv[i + 1][j + 1], vv[i][j + 1]])
                f.material_index = ORD.index(m); f.smooth = True
                for l, (a, b) in zip(f.loops, [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]): l[uvl].uv = (U[a][b], V[a][b])

    def ell(t, s=1.0, dx=0.0):
        c, sn = math.cos(t), math.sin(t)
        x = A * s * math.copysign(abs(c) ** (2 / n), c); y = B * s * math.copysign(abs(sn) ** (2 / n), sn)
        return x + dx * max(-1.0, min(1.0, x / (0.35 * A * s))), y

    # parametro ad arco: pali e muro distribuiti a passi uguali anche sugli angoli delle forme quasi rettangolari
    fine = [2 * math.pi * k / 2000 for k in range(2001)]; cum = [0.0]
    for k in range(1, 2001): cum.append(cum[-1] + math.dist(ell(fine[k - 1]), ell(fine[k])))
    PER = cum[-1]
    def t_di(lung):
        lung %= PER; lo, hi = 0, 2000
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if cum[mid] <= lung: lo = mid
            else: hi = mid
        f = (lung - cum[lo]) / max(1e-9, cum[hi] - cum[lo]); return fine[lo] + (fine[hi] - fine[lo]) * f

    def tronco(p0, p1, r, segs=6, curva=0.04, s0=0, m="legno"):
        p0, p1 = Vector(p0), Vector(p1); ax = p1 - p0; L = ax.length; d = ax.normalized()
        u = d.orthogonal().normalized(); w = d.cross(u); k = max(1, int(L / 0.6)) + 1
        lato = Vector((noise.noise(Vector((s0, 1.3, 2))), noise.noise(Vector((2, s0, 1.7))), 0))
        lato = lato.normalized() if lato.length > 1e-6 else u
        S, Uu, Vv = [], [], []
        for s in range(segs + 1):
            a = 2 * math.pi * s / segs; row, ur, vr = [], [], []
            for j in range(k + 1):
                f = j / k; c = p0 + ax * f + lato * curva * math.sin(math.pi * f)
                rr = r * (1.08 - 0.16 * f) * (1 + 0.07 * noise.noise(Vector((s * 0.7, j * 0.9, s0))))
                row.append(c + (u * math.cos(a) + w * math.sin(a)) * rr); ur.append(a * r * 2 / 0.6); vr.append(f * L / 0.8)
            S.append(row); Uu.append(ur); Vv.append(vr)
        griglia(S, Uu, Vv, m)

    # ---------- muro di graticcio intonacato ----------
    LP = 0.5  # mezza larghezza della porta (m), a +X
    ell0 = lambda l: ell(t_di(l))
    # la porta sta a lunghezza 0 (t=0, +X): il muro va da LP a PER-LP
    NM = max(40, int(PER / 0.3))
    ls = [LP + (PER - 2 * LP) * k / NM for k in range(NM + 1)]
    zs = [0, 0.1, 0.3, 0.55, 0.8, 1.05, 1.3, muro]
    zs = [z * muro / 1.55 if 0 < z < muro else z for z in zs]; zs[-1] = muro
    passo_pali = PER / pali
    def bozza_muro(l, z):
        t = t_di(l); x, y = ell(t)
        nrm = Vector((x / A ** 2, y / B ** 2, 0)).normalized() if n <= 2.01 else Vector((math.copysign(abs(x / A) ** (n - 1), x) / A, math.copysign(abs(y / B) ** (n - 1), y) / B, 0)).normalized()
        # argilla più spessa a metà tra due pali (il graticcio si gonfia), bozze e piede allargato
        fra = (l / passo_pali - 0.5) % 1.0
        off = 0.035 * math.sin(math.pi * fra) ** 2 + 0.03 * noise.noise(Vector((x * 1.4, y * 1.4, z * 1.4 + seme))) + 0.012 * noise.noise(Vector((x * 6, y * 6, z * 6)))
        off += 0.05 * max(0.0, 1 - z / 0.25)
        return Vector((x, y, z)) + nrm * off, nrm
    P, Nn = [], []
    for l in ls:
        row, nr = [], []
        for z in zs:
            p, q = bozza_muro(l, z); row.append(p); nr.append(q)
        P.append(row); Nn.append(nr)
    U = [[l / 1.0 for _ in zs] for l in ls]; V = [[z / 1.0 for z in zs] for _ in ls]
    griglia(P, U, V, "argilla")
    Pin = [[p - q * 0.14 for p, q in zip(row, nr)] for row, nr in zip(P, Nn)]
    for i in range(len(ls) - 1):
        quad([P[i][-1], Pin[i][-1], Pin[i + 1][-1], P[i + 1][-1]], [(U[i][-1], 0), (U[i][-1], 0.14), (U[i + 1][-1], 0.14), (U[i + 1][-1], 0)], "argilla")
    for i, verso in ((0, 1), (len(ls) - 1, -1)):
        for j in range(len(zs) - 1):
            a, b, c, d = P[i][j], P[i][j + 1], Pin[i][j + 1], Pin[i][j]
            quad([a, b, c, d] if verso > 0 else [d, c, b, a], [(0, zs[j]), (0, zs[j + 1]), (0.14, zs[j + 1]), (0.14, zs[j])], "argilla")
    xd = ell(0)[0]
    quad([(xd - 0.9, -0.6, 0), (xd - 0.9, 0.6, 0), (xd - 0.9, 0.6, 1.6), (xd - 0.9, -0.6, 1.6)], [(0, 0)] * 4, "buio")
    quad([(xd - 0.1, -0.6, 0.005), (xd - 0.1, 0.6, 0.005), (xd - 0.9, 0.6, 0.005), (xd - 0.9, -0.6, 0.005)], [(0, 0)] * 4, "buio")

    # ---------- pali sul giro, anello, porta, portico ----------
    cime = []
    for i in range(pali):
        l = passo_pali * (i + 0.5); x, y = ell(t_di(l), 1.012); cime.append((x, y))
        if l < LP + 0.25 or l > PER - LP - 0.25: continue
        tronco((x, y, -0.03), (x, y, muro - 0.04 + rng.uniform(-0.04, 0.04)), 0.075 + rng.uniform(-0.012, 0.014), s0=seme * 10 + i)
    for i in range(pali):
        (x0, y0), (x1, y1) = cime[i], cime[(i + 1) % pali]
        tronco((x0, y0, muro - 0.08), (x1, y1, muro - 0.08), 0.06, segs=5, curva=0.02, s0=200 + i)
    xs = xd + 0.03
    for sy in (-LP, LP):
        tronco((xs, sy, -0.03), (xs, sy, 1.45), 0.085, s0=40 + int(sy * 10))
    tronco((xs + 0.02, -LP - 0.15, 1.42), (xs + 0.02, LP + 0.15, 1.44), 0.075, s0=44)
    # porta di vimini aperta verso l'interno
    pv = Vector((xs - 0.04, -LP + 0.05, 0.02)); ang = math.radians(70); w_, h_ = 2 * LP - 0.15, 1.35
    dvec = Vector((-math.sin(ang), math.cos(ang), 0)) * w_
    quad([pv, pv + dvec, pv + dvec + Vector((0, 0, h_)), pv + Vector((0, 0, h_))], [(0, 0), (w_ / 0.3, 0), (w_ / 0.3, h_ / 0.3), (0, h_ / 0.3)], "vimini")
    quad([pv + Vector((0, 0, h_)), pv + dvec + Vector((0, 0, h_)), pv + dvec, pv], [(0, 0), (w_ / 0.3, 0), (w_ / 0.3, h_ / 0.3), (0, h_ / 0.3)], "vimini")
    # soglia di pietre e legno battuto
    tronco((xs + 0.08, -LP, 0.03), (xs + 0.08, LP, 0.03), 0.06, segs=5, curva=0.0, s0=45)
    if portico:
        for sy in (-LP - 0.35, LP + 0.35):
            tronco((A + 0.4, sy, -0.03), (A + 0.4, sy, muro - 0.25), 0.09, s0=50 + int(sy * 10))
        tronco((A + 0.4, -LP - 0.6, muro - 0.27), (A + 0.4, LP + 0.6, muro - 0.27), 0.07, segs=5, s0=55)

    # ---------- tetto di paglia a corsi ----------
    prof = [(gronda, muro - 0.25), (gronda * 0.93, muro - 0.05), (0.62, muro + (colmo - muro) * 0.55), (0.28, colmo - 0.25), (0.06 if META > 0 else 0.03, colmo)]
    segl = [math.dist(prof[i], prof[i + 1]) for i in range(len(prof) - 1)]; tot = sum(segl)
    def profilo(h):
        d = h * tot
        for i, s in enumerate(segl):
            if d <= s or i == len(segl) - 1:
                f = min(1, d / s); (r0, z0), (r1, z1) = prof[i], prof[i + 1]
                return r0 + (r1 - r0) * f, z0 + (z1 - z0) * f
            d -= s
    def tettoP(t, h, sporge=0.0, amp=0.05):
        r, z = profilo(h); x, y = ell(t, r + sporge, META * min(1, h * 1.15))
        v = Vector((x, y, z)); nrm = Vector((x / A, y / B, 0.6)).normalized()
        return v + nrm * (noise.noise(v * 1.3 + Vector((5, 5, seme))) * amp)
    def lung_di(t):
        k = t / (2 * math.pi) * 2000; i = min(1999, int(k)); f = k - i
        return cum[i] + (cum[i + 1] - cum[i]) * f
    NT = max(48, int(PER * gronda / 0.32)); tt = [t_di(PER * k / NT) for k in range(NT)] + [2 * math.pi]
    ripet = round(PER * gronda / 1.3)
    CORSI = [(0.0, 0.30), (0.24, 0.55), (0.49, 0.80), (0.74, 1.0)]
    for ci, (h0, h1) in enumerate(CORSI):
        hs = [h0 + (h1 - h0) * f for f in (0, 0.25, 0.5, 0.75, 1.0)] if ci < 3 else [h0 + (h1 - h0) * f for f in (0, 0.33, 0.66, 1.0)]
        sp = lambda h: 0.09 * (1 - (h - h0) / (h1 - h0)) + 0.03 * (3 - ci)
        Pr = [[tettoP(t, h, sporge=sp(h)) for h in hs] for t in tt]
        Ur = [[lung_di(t) / PER * ripet for h in hs] for t in tt]; Vr = [[-h * tot / 1.1 for h in hs] for t in tt]
        griglia(Pr, Ur, Vr, "paglia")
        Fr, Uf, Vf = [], [], []
        for k, t in enumerate(tt):
            top = Pr[k][0]; dv = ((Pr[k][0] - Pr[k][1]).normalized() + Vector((0, 0, -0.6))).normalized()
            L = (0.32 if ci == 0 else 0.22) * (1 + 0.15 * noise.noise(Vector((t * 3, ci, seme))))
            Fr.append([top - dv * 0.06, top + dv * L]); Uf.append([lung_di(t) / PER * ripet * 1.2] * 2); Vf.append([1.0, 0.0])
        griglia(Fr, Uf, Vf, "frangia")
        if ci > 0:
            hb = h0 + 0.05
            pts = [tettoP(t, hb, sporge=sp(hb) + 0.012) for t in tt[::2]]
            for a, b in zip(pts, pts[1:]): tronco(a, b, 0.016, segs=4, curva=0, s0=99)
    if META > 0:
        # colmo: fascio di paglia legato e travi incrociate alle testate (urne a capanna del Lazio)
        rz = colmo + 0.05; S, Uu, Vv = [], [], []
        for s in range(13):
            a = 2 * math.pi * s / 12; row = []
            for j in range(9):
                f = j / 8; x = -META * 1.05 + 2 * META * 1.05 * f; rr = 0.17 * (1 - 0.25 * (2 * f - 1) ** 6)
                row.append(Vector((x, math.cos(a) * rr, rz + math.sin(a) * rr * 0.8)))
            S.append(row); Uu.append([s / 12 * 1.2] * 9); Vv.append([j / 8 * META * 1.5 for j in range(9)])
        griglia(S, Uu, Vv, "paglia")
        for x in [META * f for f in (-0.6, 0, 0.6)]:
            pts = [Vector((x, math.cos(2 * math.pi * s / 8) * 0.18, rz + math.sin(2 * math.pi * s / 8) * 0.15)) for s in range(9)]
            for a, b in zip(pts, pts[1:]): tronco(a, b, 0.018, segs=4, curva=0, s0=98)
        lx = META + 0.1
        for sx in (-1, 1):
            for sy in (-1, 1):
                tronco((sx * (lx - 0.1), -sy * 0.24, colmo - 0.12), (sx * (lx + 0.12), sy * 0.24, colmo + 0.5), 0.045, segs=5, curva=0.03, s0=70 + sx * 3 + sy)
    else:
        # tonda: punta legata e pertiche che escono dalla cima
        for s in range(5):
            a = 2 * math.pi * s / 5 + 0.3
            tronco((0.12 * math.cos(a), 0.12 * math.sin(a), colmo - 0.5), (0.3 * math.cos(a), 0.3 * math.sin(a), colmo + 0.35), 0.035, segs=5, curva=0.02, s0=80 + s)
        pts = [Vector((math.cos(2 * math.pi * s / 8) * 0.16, math.sin(2 * math.pi * s / 8) * 0.16, colmo - 0.18)) for s in range(9)]
        for a, b in zip(pts, pts[1:]): tronco(a, b, 0.02, segs=4, curva=0, s0=97)

    me = bpy.data.meshes.new(ident); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(ident + "_LOD0", me); bpy.context.collection.objects.link(o)
    for m in ORD: me.materials.append(MAT[m])
    return o, ORD

def cuoci_ao(o, ORD, seme):
    me = o.data
    terra = bpy.data.meshes.new("terra"); g = bpy.data.objects.new("terra", terra); bpy.context.collection.objects.link(g)
    bt = bmesh.new(); bmesh.ops.create_grid(bt, x_segments=1, y_segments=1, size=14); bt.to_mesh(terra); bt.free()
    ca = me.color_attributes.new("ao", 'BYTE_COLOR', 'POINT'); me.color_attributes.active_color = ca
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    sc = bpy.context.scene; sc.cycles.samples = 64; sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO')
    fr = set(v for p in me.polygons if p.material_index == ORD.index("frangia") for v in p.vertices)
    arg = set(v for p in me.polygons if p.material_index == ORD.index("argilla") for v in p.vertices)
    for i, c in enumerate(ca.data):
        v = 0.25 + 0.75 * c.color[0]
        if i in fr: v = max(v, 0.9)
        co = me.vertices[i].co
        v *= 0.7 + 0.3 * min(1.0, co.z / 0.45)          # schizzi di terra al piede
        v *= 0.92 + 0.08 * noise.noise(co * 1.7 + Vector((seme, 0, 0)))
        r = g_ = b = v
        if i in arg:  # rappezzi di argilla fresca, più chiari e più gialli
            p = noise.noise(co * 0.9 + Vector((0, seme, 3)))
            if p > 0.25: r, g_, b = v * 1.1, v * 1.07, v * 0.98
        c.color = (min(1, r), min(1, g_), min(1, b), 1)
    bpy.data.objects.remove(g)

def tri(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    lista = [(k, False) for k in TIPI] + [("capanna_ovale", True)]
    for ident, vecchia in lista:
        nome = ident + ("_vecchia" if vecchia else "")
        if SOLO and nome not in SOLO: continue
        nuova_scena()
        o, ORD = capanna(ident, vecchia=vecchia, **TIPI[ident])
        cuoci_ao(o, ORD, TIPI[ident]["seme"])
        print(nome, "triangoli", tri(o))
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, nome + ".glb"), use_selection=True, export_format='GLB', export_vertex_color='ACTIVE')
