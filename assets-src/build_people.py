"""Persone con scheletro e animazioni, costruite con Blender senza schermo.

Uso:  python build_people.py <cartella_uscita> [id ...]
Per ogni personaggio produce:
  people/<id>.glb   corpo con tre livelli di dettaglio legati allo scheletro BIPEDE_BASE, e le clip
                    fermo, passo, corsa (sul posto: lo spostamento lo fa il gioco).
                    Armi e attrezzi sono oggetti separati appesi all'osso della mano o dell'avambraccio
                    (nodi "arma_*"): il gioco può nasconderli o sostituirli.
  people/<id>.json  misure, clip, triangoli, controlli QA
  icons/<id>.png    icona 256x256
Scheletro BIPEDE_BASE (congelato il 2026-12-13): stessi nomi e stessa gerarchia per uomini e donne, proporzioni diverse.
Dati per la simulazione: dati_persone.py li ricava dai modelli in data/persone/.
Il corpo è costruito qui (metaball): MakeHuman non è raggiungibile da questo ambiente.
Assi come gli altri asset: Blender Z in alto, davanti = +X; Y = sinistra del personaggio.
"""
import bpy, math, os, sys, json
from mathutils import Vector, Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_props as bp
import build_animals as ba
from build_props import material, metaball_mesh, paint_region, link, join, tri_count, apply_all, lathe, jitter

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/people"
ONLY = set(sys.argv[2:])
bp.OUT = OUT
FPS = 24
CARICHI = ("fascio",)  # oggetti portati solo in certi stati (nodi carico_*, nascosti dal gioco quando non servono)
LAVORO_SEGNO = 1  # verso della rotazione delle braccia in avanti (verificato col render di lato)
STD = bp.STD

# ---------- corpi ----------
def rif(k):
    return STD["riferimenti_umani"][k]["valore"]

CORPI = {
    "uomo": dict(H=rif("uomo_adulto_m"), spalle=1.0, fianchi=1.0, massa=1.0),
    "donna": dict(H=rif("donna_adulta_m"), spalle=0.88, fianchi=1.1, massa=0.9),
}

# ---------- personaggi (età regia, 753-509 a.C.) ----------
# colori sRGB 0-1; "veste": orlo in frazione di altezza (0.37 = sopra il ginocchio, 0.04 = alle caviglie)
PERSONAGGI = {
    "guerriero_latino": dict(corpo="uomo", veste=(0.36, (0.42, 0.31, 0.19), (0.55, 0.42, 0.28)), barba=True,
                             capelli=(0.13, 0.09, 0.06), calzari=True, elmo=True, disco=True, cintura=True,
                             armi=["lancia", "scudo_rotondo"], braccio_dx=0.35),
    "contadino": dict(corpo="uomo", veste=(0.38, (0.5, 0.44, 0.33), (0.62, 0.56, 0.44)), barba=True,
                      capelli=(0.2, 0.14, 0.09), calzari=True, mantello=(0.33, 0.24, 0.16), cintura=True,
                      armi=["bastone"], carichi=["fascio"], braccio_dx=0.35),
    "donna": dict(corpo="donna", veste=(0.04, (0.3, 0.36, 0.32), (0.4, 0.46, 0.4)), barba=False,
                  capelli=(0.16, 0.1, 0.07), calzari=True, crocchia=True, collana=True, cintura=True, armi=[], carichi=["fascio"]),
}

def deg(a): return math.radians(a)

def tf(o):
    """applica posizione, rotazione e scala al solo oggetto o"""
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o

def piatto(nome, col, rough=0.8, metal=0.0):
    """materiale semplice esportabile in glTF senza cottura (armi e attrezzi)"""
    m = bpy.data.materials.new(nome); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*bp.lin(col), 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m

# ---------- scheletro ----------
def scheletro(c):
    H, s, f = c["H"], c["spalle"], c["fianchi"]
    p = {}
    p["bacino"] = Vector((0, 0, 0.55 * H)); p["schiena"] = Vector((0, 0, 0.66 * H))
    p["torace"] = Vector((0, 0, 0.82 * H)); p["collo"] = Vector((0.005 * H, 0, 0.855 * H))
    p["testa"] = Vector((0.01 * H, 0, 0.895 * H)); p["cima"] = Vector((0.01 * H, 0, 1.0 * H))
    for lato, k in (("sx", 1), ("dx", -1)):
        p[f"clav_{lato}"] = Vector((0, k * 0.025 * H, 0.82 * H))
        p[f"spalla_{lato}"] = Vector((-0.005 * H, k * 0.122 * H * s, 0.81 * H))
        p[f"gomito_{lato}"] = Vector((-0.012 * H, k * 0.15 * H * s, 0.625 * H))
        p[f"polso_{lato}"] = Vector((0.01 * H, k * 0.172 * H * s, 0.48 * H))  # mano staccata dalla coscia: se si fondono, alzando il braccio la pelle del fianco segue la mano
        p[f"dita_{lato}"] = Vector((0.015 * H, k * 0.175 * H * s, 0.41 * H))
        p[f"anca_{lato}"] = Vector((0, k * 0.055 * H * f, 0.52 * H))
        p[f"ginocchio_{lato}"] = Vector((0.01 * H, k * 0.052 * H * f, 0.285 * H))
        p[f"caviglia_{lato}"] = Vector((-0.005 * H, k * 0.05 * H * f, 0.045 * H))
        p[f"punta_{lato}"] = Vector((0.12 * H, k * 0.055 * H * f, 0.012 * H))
    return p

OSSA = [("radice", None, None, None),
        ("bacino", "bacino", "schiena", "radice"), ("torace", "schiena", "torace", "bacino"),
        ("collo", "collo", "testa", "torace"), ("testa", "testa", "cima", "collo")]
for _l in ("sx", "dx"):
    OSSA += [(f"spalla_{_l}", f"clav_{_l}", f"spalla_{_l}", "torace"),
             (f"braccio_{_l}", f"spalla_{_l}", f"gomito_{_l}", f"spalla_{_l}"),
             (f"avambraccio_{_l}", f"gomito_{_l}", f"polso_{_l}", f"braccio_{_l}"),
             (f"mano_{_l}", f"polso_{_l}", f"dita_{_l}", f"avambraccio_{_l}"),
             (f"coscia_{_l}", f"anca_{_l}", f"ginocchio_{_l}", "bacino"),
             (f"gamba_{_l}", f"ginocchio_{_l}", f"caviglia_{_l}", f"coscia_{_l}"),
             (f"piede_{_l}", f"caviglia_{_l}", f"punta_{_l}", f"gamba_{_l}")]

# ---------- corpo ----------
def ell(co, r, size):
    return {"co": tuple(co), "r": r, "type": 'ELLIPSOID', "size": size}

def corpo(c, p, ch):
    H, s, f, m = c["H"], c["spalle"], c["fianchi"], c["massa"]
    cap = ba.capsula
    e = []
    e.append(ell((0, 0, 0.535 * H), 0.095 * H * f, (0.8, 1.1, 0.85)))           # bacino
    e.append(ell((0.004 * H, 0, 0.62 * H), 0.082 * H * m, (0.82, 1.05, 1.0)))     # ventre
    e.append(ell((0.006 * H, 0, 0.725 * H), 0.095 * H * m, (0.8, 1.12 * s, 0.95)))  # torace
    e.append(cap(p["spalla_sx"] + Vector((0, -0.02 * H, 0)), p["spalla_dx"] + Vector((0, 0.02 * H, 0)), 0.034 * H))
    e.append(cap(Vector((0, 0, 0.8 * H)), Vector((0.006 * H, 0, 0.875 * H)), 0.024 * H))  # collo
    hc = Vector((0.012 * H, 0, 0.928 * H))
    e.append(ell(hc, 0.062 * H, (1.05, 0.85, 1.12)))                                 # cranio
    e.append(ell(hc + Vector((0.024 * H, 0, -0.036 * H)), 0.038 * H, (1.0, 0.95, 0.85)))  # mascella
    e.append(cap(hc + Vector((0.06 * H, 0, 0.002 * H)), hc + Vector((0.07 * H, 0, -0.022 * H)), 0.011 * H))  # naso
    for l in ("sx", "dx"):
        k = 1 if l == "sx" else -1
        e.append(ell(hc + Vector((-0.002 * H, k * 0.055 * H, -0.005 * H)), 0.016 * H, (0.5, 0.5, 1.0)))  # orecchio
        e.append(cap(p[f"spalla_{l}"], p[f"gomito_{l}"], 0.029 * H * m))
        e.append(cap(p[f"gomito_{l}"], p[f"polso_{l}"], 0.023 * H * m))
        e.append(ell((p[f"polso_{l}"] + p[f"dita_{l}"]) / 2, 0.026 * H, (0.55, 0.35, 1.0)))
        mid = p[f"anca_{l}"].lerp(p[f"ginocchio_{l}"], 0.4)
        e.append(cap(p[f"anca_{l}"] + Vector((0, 0, 0.02 * H)), mid, 0.05 * H * m))
        e.append(cap(mid, p[f"ginocchio_{l}"], 0.036 * H * m))
        e.append(cap(p[f"ginocchio_{l}"], p[f"caviglia_{l}"], 0.027 * H))
        e.append(ell(p[f"ginocchio_{l}"].lerp(p[f"caviglia_{l}"], 0.3) + Vector((-0.012 * H, 0, 0)), 0.032 * H, (0.9, 0.85, 1.6)))  # polpaccio
        e.append(cap(p[f"caviglia_{l}"] + Vector((-0.02 * H, 0, -0.01 * H)), p[f"punta_{l}"], 0.022 * H))
    for x in e: x["r"] *= 1.75  # con soglia 0,6 la superficie di una sfera isolata sta a circa metà del raggio
    o = metaball_mesh("corpo", e, res=0.012, threshold=0.6)
    return o

def segno(o, osso):
    """pezzo rigido: segue un solo osso (gruppo con prefisso _)"""
    g = o.vertex_groups.new(name="_" + osso)
    g.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
    return o

def veste(c, ch):
    """gonna della tunica: dalla vita all'orlo, svasata, con pieghe"""
    H = c["H"]; hem = ch["veste"][0] * H; fw = c["fianchi"]
    prof = [(0.1 * H * fw, 0.615 * H), (0.122 * H * fw, 0.55 * H), (0.135 * H * fw, 0.47 * H)]
    z = 0.47 * H; r = 0.135 * H * fw
    while z - 0.05 * H > hem:
        z -= 0.05 * H; r += 0.009 * H * (0.6 if hem < 0.1 * H else 1.0); prof.append((r, z))
    prof.append((r + 0.004 * H, hem))
    prof.reverse()
    o = lathe("veste", prof, segs=28, cap_bottom=False)
    for v in o.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        t = max(0.0, (0.55 * H - v.co.z) / (0.55 * H))
        k = 1 + 0.06 * t * math.sin(a * 9) + 0.025 * t * math.sin(a * 21 + 1)
        v.co.x *= k * 0.82; v.co.y *= k * 1.05
    return o

def accessori(c, p, ch):
    H = c["H"]; out = []
    hc = Vector((0.012 * H, 0, 0.928 * H))
    if ch.get("elmo"):
        # calotta in lamina con cresta: tipo villanoviano [Probabile]
        prof = [(0.079 * H, -0.004 * H), (0.078 * H, 0.012 * H), (0.07 * H, 0.04 * H), (0.05 * H, 0.062 * H), (0.02 * H, 0.074 * H), (0.0, 0.076 * H)]
        o = lathe("elmo", prof, segs=24, cap_bottom=False); o.location = hc + Vector((-0.004 * H, 0, 0.0)); o.scale = (1.05, 0.9, 1.0)
        tf(o)
        bpy.ops.mesh.primitive_cube_add(size=1); cr = bpy.context.object
        cr.scale = (0.13 * H, 0.006 * H, 0.035 * H); cr.location = hc + Vector((-0.004 * H, 0, 0.085 * H))
        tf(bpy.context.object)
        b = join([o, cr], "elmo"); out.append(("metallo", segno(b, "testa")))
    if ch.get("disco"):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.05 * H, depth=0.006 * H)
        d = bpy.context.object; d.rotation_euler = (0, deg(90) - deg(8), 0); d.location = (0.098 * H, 0, 0.74 * H)
        tf(bpy.context.object)
        out.append(("metallo", segno(d, "torace")))
    if ch.get("cintura"):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.108 * H * c["fianchi"], minor_radius=0.008 * H, major_segments=28, minor_segments=5)
        t = bpy.context.object; t.scale = (0.82, 1.05, 1.0); t.location = (0, 0, 0.6 * H)
        tf(bpy.context.object)
        out.append(("cuoio", segno(t, "bacino")))
    if ch.get("mantello"):
        prof = [(0.07 * H, 0.845 * H), (0.125 * H, 0.82 * H), (0.142 * H, 0.775 * H), (0.148 * H, 0.7 * H), (0.152 * H, 0.64 * H)]
        prof.reverse()
        mt = lathe("mantello", prof, segs=26, cap_bottom=False)
        for v in mt.data.vertices: v.co.x *= 0.78; v.co.y *= 1.12
        jitter(mt, 0.004 * H, 20, seed=5)
        out.append(("mantello", segno(mt, "torace")))
    if ch.get("crocchia"):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.032 * H)
        cr = bpy.context.object; cr.location = hc + Vector((-0.07 * H, 0, -0.02 * H)); cr.scale = (0.8, 1.0, 0.9)
        tf(bpy.context.object)
        out.append(("capelli", segno(cr, "testa")))
    if ch.get("collana"):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.05 * H, minor_radius=0.006 * H, major_segments=20, minor_segments=4)
        t = bpy.context.object; t.location = (0.025 * H, 0, 0.815 * H); t.rotation_euler = (0, deg(-25), 0); t.scale = (1.1, 1.15, 1)
        tf(bpy.context.object)
        out.append(("ambra", segno(t, "torace")))
    return out

def occhi(c):
    H = c["H"]; hc = Vector((0.012 * H, 0, 0.928 * H)); out = []
    for k in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.0075 * H)
        o = bpy.context.object; o.location = hc + Vector((0.058 * H, k * 0.022 * H, 0.004 * H))
        tf(bpy.context.object)
        out.append(segno(o, "testa"))
    return out

# ---------- armi e attrezzi (oggetti separati appesi a un osso) ----------
def arma(nome, c, p, arm):
    H = c["H"]
    legno = piatto("legno_" + nome, (0.42, 0.3, 0.19))
    bronzo = piatto("bronzo_" + nome, (0.62, 0.45, 0.2), 0.35, 0.9)
    ferro = piatto("ferro_" + nome, (0.38, 0.38, 0.4), 0.4, 0.85)
    hd = p["polso_dx"].lerp(p["dita_dx"], 0.5); parti = []
    if nome in ("lancia", "bastone"):
        L = 2.05 if nome == "lancia" else 1.55
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.014, depth=L)
        a = bpy.context.object; a.location = (hd.x + 0.01, hd.y - 0.012, L / 2 + 0.01); bp.set_mat(a, legno); parti.append(a)
        if nome == "lancia":
            bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.028, depth=0.24)
            t = bpy.context.object; t.scale = (1, 0.3, 1); t.location = (hd.x + 0.01, hd.y - 0.012, L + 0.12); bp.set_mat(t, ferro); parti.append(t)
        osso = "mano_dx"
    elif nome == "scudo_rotondo":
        # scudo rotondo rivestito di bronzo [Ipotesi: forse solo da parata]
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.3, depth=0.03)
        s = bpy.context.object; s.rotation_euler = (deg(90), 0, deg(-25))
        cen = p["gomito_sx"].lerp(p["polso_sx"], 0.5) + Vector((0.03, 0.07, 0))
        s.location = cen; bp.set_mat(s, bronzo); parti.append(s)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.06)
        u = bpy.context.object; u.scale = (1, 0.45, 1); u.rotation_euler = (0, 0, deg(-25))
        u.location = cen + Vector((0.008, 0.02, 0)); bp.set_mat(u, bronzo); parti.append(u)
        osso = "avambraccio_sx"
    elif nome == "fascio":
        # fascio di rami (legna dal taglio alla catasta), portato in braccio davanti al petto, di traverso
        for i in range(7):
            a_ = i * 2 * math.pi / 7; r_ = 0.05 if i else 0.0
            bpy.ops.mesh.primitive_cylinder_add(vertices=5, radius=0.022 + 0.006 * (i % 3), depth=0.95 + 0.08 * (i % 2))
            b_ = bpy.context.object; b_.rotation_euler = (deg(90), 0, deg(4 * (i % 3) - 4))
            b_.location = (0.15 * H + r_ * math.cos(a_), 0, 0.675 * H + r_ * math.sin(a_)); bp.set_mat(b_, legno); parti.append(b_)
        for yy in (-0.22, 0.22):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.008, major_segments=10, minor_segments=4)
            l_ = bpy.context.object; l_.rotation_euler = (deg(90), 0, 0); l_.location = (0.15 * H, yy, 0.675 * H)
            bp.set_mat(l_, piatto("corda", (0.5, 0.42, 0.28))); parti.append(l_)
        osso = "torace"
    o = join(parti, ("carico_" if nome in CARICHI else "arma_") + nome)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    arm.data.bones.active = arm.data.bones[osso]
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='BONE', keep_transform=True)
    return o

# ---------- pelle ----------
def lega(mesh, arm):
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    vg = mesh.vertex_groups
    rig = [g.name for g in vg if g.name.startswith("_")]
    for v in mesh.data.vertices:
        nomi = [vg[g.group].name for g in v.groups if g.weight > 0 and vg[g.group].name.startswith("_")]
        if nomi:
            dest = nomi[0][1:]
            for g in list(v.groups):
                n = vg[g.group].name
                if not n.startswith("_") and n != dest: vg[g.group].remove([v.index])
            if dest not in vg: vg.new(name=dest)
            vg[dest].add([v.index], 1.0, 'REPLACE')
    for n in rig: vg.remove(vg[n])
    if "~veste" in vg:
        iv = vg["~veste"].index
        braccia = [g for g in vg if any(k in g.name for k in ("braccio", "mano", "spalla"))]
        for v in mesh.data.vertices:
            if not any(g.group == iv and g.weight > 0.5 for g in v.groups): continue
            for g in braccia: g.remove([v.index])
            if not any(g.weight > 0.01 for g in v.groups if g.group != iv):
                if "bacino" not in vg: vg.new(name="bacino")
                vg["bacino"].add([v.index], 1.0, 'REPLACE')
        vg.remove(vg["~veste"])
    # fianchi vicini alle mani: tiene il peso del braccio solo se il vertice è davvero sul braccio (distanza meno spessore tipico)
    H = max(v.co.z for v in mesh.data.vertices)
    seg = {b.name: (b.head_local, b.tail_local) for b in arm.data.bones}
    def dseg(c, n):
        a, b = seg[n]; ab = b - a; t = max(0.0, min(1.0, (c - a).dot(ab) / max(ab.length_squared, 1e-9)))
        return (a + ab * t - c).length
    tronco = {n: (0.085 if n == "torace" else 0.065) for n in seg if n.startswith(("coscia", "bacino", "torace"))}
    for v in mesh.data.vertices:
        if v.co.z > 0.72 * H: continue
        ga = [g for g in v.groups if any(k in vg[g.group].name for k in ("braccio", "mano")) and g.weight > 0]
        if not ga: continue
        da = min(dseg(v.co, vg[g.group].name) for g in ga) - 0.03 * H
        dg = min(dseg(v.co, n) - r * H for n, r in tronco.items())
        if dg < da:
            for g in ga: vg[g.group].remove([v.index])
            if not any(g.weight > 0.01 for g in v.groups):
                vg["bacino"].add([v.index], 1.0, 'REPLACE')
    ossa = [(b.name, b.head_local, b.tail_local) for b in arm.data.bones if b.name != "radice"]
    def dist(c, a, b):
        ab = b - a; t = max(0.0, min(1.0, (c - a).dot(ab) / max(ab.length_squared, 1e-9)))
        return (a + ab * t - c).length
    for v in mesh.data.vertices:
        if not any(g.weight > 0.01 for g in v.groups):
            n = min(ossa, key=lambda o: dist(v.co, o[1], o[2]))[0]
            if n not in vg: vg.new(name=n)
            vg[n].add([v.index], 1.0, 'REPLACE')
    return sum(1 for v in mesh.data.vertices if not any(g.weight > 0.01 for g in v.groups))

# ---------- animazioni ----------
# angoli in gradi attorno all'asse laterale Y: ossa che scendono (gambe, braccia) avanti = negativo;
# ossa che salgono (tronco, testa) avanti = positivo; ginocchio piegato = positivo, gomito piegato = negativo
def animazioni(arm, ch):
    bd = ch.get("braccio_dx", 1.0)  # chi regge una lancia muove poco il braccio destro
    def fermo(t):
        r = math.sin(2 * math.pi * t)
        return {"torace": (1.2 * r, 0, 0), "testa": (-0.8 * r, 3 * math.sin(2 * math.pi * t + 1), 0),
                "braccio_sx": (1.5 * r, 0, 0), "braccio_dx": (1.5 * r * bd, 0, 0), "avambraccio_sx": (-4, 0, 0), "avambraccio_dx": (-4, 0, 0),
                "sobbalzo": 0.003 * r}
    def ciclo(t, amp, piega, braccia, gomito, chino, sob):
        out = {}
        for l, ph in (("sx", 0.0), ("dx", 0.5)):
            u = (t + ph) % 1.0; sw = math.sin(2 * math.pi * u)
            inaria = math.sin(math.pi * u * 2) if u < 0.5 else 0.0
            out[f"coscia_{l}"] = (-sw * amp, 0, 0)
            out[f"gamba_{l}"] = (piega * max(0.0, inaria) + 6, 0, 0)
            out[f"piede_{l}"] = (-0.4 * piega * max(0.0, inaria) - 4 * sw, 0, 0)
            k = bd if l == "dx" else 1.0
            out[f"braccio_{l}"] = (sw * braccia * k, 0, 0)  # braccio opposto alla gamba dello stesso lato
            out[f"avambraccio_{l}"] = ((-gomito - max(0.0, -sw) * gomito * 0.5) * (k if k < 1 else 1.0) * (0.3 if k < 1 else 1.0), 0, 0)  # chi regge la lancia tiene l'avambraccio quasi fermo
        out["torace"] = (chino, 4 * math.sin(2 * math.pi * t), 0)
        out["bacino"] = (0, -4 * math.sin(2 * math.pi * t), 0)
        out["testa"] = (-chino * 0.6, 0, 0)
        out["sobbalzo"] = sob * abs(math.cos(2 * math.pi * t))
        return out
    def lavoro(t):
        # zappare: alza l'attrezzo lentamente (0-0,55), colpo rapido (0,55-0,7), tira la terra verso di sé (0,7-1)
        if t < 0.55: u = t / 0.55; su = 0.5 - 0.5 * math.cos(math.pi * u)          # 0 -> 1 alzata
        elif t < 0.7: u = (t - 0.55) / 0.15; su = 1 - u * u                         # 1 -> 0 colpo
        else: u = (t - 0.7) / 0.3; su = -0.15 * math.sin(math.pi * u)               # tirata
        colpo = max(0.0, 1 - abs(t - 0.66) / 0.06)
        b = LAVORO_SEGNO * (-20 - 60 * su)  # oltre ~80° la pelle dell'ascella si strappa (corpo a metaball)
        return {"torace": (18 + 14 * (1 - su) + 4 * colpo, 0, 0), "testa": (-10 - 6 * (1 - su), 0, 0), "collo": (0, 0, 0),
                "braccio_sx": (b, 0, 0), "braccio_dx": (b * 0.9, 0, 0),
                "avambraccio_sx": (-35 + 20 * su, 0, 0), "avambraccio_dx": (-45 + 25 * su, 0, 0),
                "coscia_sx": (-18, 0, 0), "gamba_sx": (20, 0, 0), "piede_sx": (-2, 0, 0),
                "coscia_dx": (10, 0, 0), "gamba_dx": (16, 0, 0), "piede_dx": (-8, 0, 0),
                "bacino": (6, 0, 0), "sobbalzo": -0.03 - 0.01 * colpo}
    def porta(t):
        # passo con un carico in braccio davanti al petto: gambe del passo, passo un po' più corto, braccia ferme sotto il fascio
        out = ciclo(t, 18, 40, 0, 0, -3, 0.014)
        for l in ("sx", "dx"):
            out[f"braccio_{l}"] = (LAVORO_SEGNO * -20, 0, 0)
            out[f"avambraccio_{l}"] = (-70, 0, 0)  # avambracci orizzontali sotto il fascio
        return out
    acts = [ba.clip(arm, "fermo", 2 * FPS, fermo),
            ba.clip(arm, "passo", FPS, lambda t: ciclo(t, 22, 45, 16, 10, 3, 0.018)),
            ba.clip(arm, "corsa", 16, lambda t: ciclo(t, 38, 85, 32, 70, 10, 0.04)),
            ba.clip(arm, "lavoro", int(1.6 * FPS), lavoro),
            ba.clip(arm, "porta", FPS, porta)]
    return acts

# ---------- materiali ----------
def materiali(c, p, ch, o, veste_o, acc, occ):
    H = c["H"]
    pelle = material("pelle", (0.62, 0.42, 0.31), (0.74, 0.53, 0.4), scale=18, detail=4, rough=0.6, bump_strength=0.15)
    v1, v2 = ch["veste"][1], ch["veste"][2]
    stoffa = material("stoffa", v1, v2, scale=40, detail=3, wave=(60, 'Z', 0.8), rough=0.95, bump_strength=0.4)
    capelli = material("capelli", ch["capelli"], tuple(min(1, x * 1.6) for x in ch["capelli"]), scale=60, wave=(90, 'Z', 2), rough=0.8)
    cuoio = material("cuoio", (0.22, 0.14, 0.08), (0.36, 0.24, 0.14), scale=20, rough=0.7)
    hc = Vector((0.012 * H, 0, 0.928 * H))
    barba = ch.get("barba")
    def f(cn):
        d = cn - hc
        if cn.z > 0.8 * H:
            if d.z > 0.012 * H and d.x < 0.045 * H: return 2  # calotta dei capelli
            if d.x < -0.03 * H and d.z > -0.05 * H and abs(d.y) < 0.06 * H: return 2  # nuca
            if c["H"] < 1.6 and d.x < -0.02 * H and cn.z > 0.86 * H and abs(d.y) < 0.065 * H: return 2  # capelli lunghi raccolti
            if barba and d.z < -0.012 * H and d.x > -0.01 * H and cn.z > 0.86 * H: return 2
            if barba and d.z < 0.0 and cn.z > 0.88 * H and abs(d.y) > 0.04 * H and d.x > -0.02 * H and d.x < 0.03 * H: return 2  # basette
            return 0
        if ch.get("calzari") and cn.z < 0.07 * H: return 3
        if 0.5 * H < cn.z < 0.835 * H:
            if abs(cn.y) < 0.122 * H * c["spalle"] or cn.z > 0.73 * H: return 1  # tunica e maniche corte
        if cn.z < 0.5 * H and cn.z > ch["veste"][0] * H - 0.02 * H: return 1
        return 0
    paint_region(o, [pelle, stoffa, capelli, cuoio], f)
    bp.set_mat(veste_o, stoffa)
    tinte = {"metallo": material("bronzo", (0.5, 0.36, 0.16), (0.78, 0.6, 0.3), scale=12, rough=0.4, metal=0.0),  # cotto nel colore: niente metallo sul corpo intero
             "cuoio": cuoio, "capelli": capelli, "ambra": material("ambra", (0.6, 0.3, 0.06), (0.85, 0.5, 0.12), scale=8, rough=0.3),
             "mantello": material("mantello", ch.get("mantello", (0.3, 0.25, 0.2)), tuple(min(1, x * 1.3) for x in ch.get("mantello", (0.3, 0.25, 0.2))), scale=30, wave=(40, 'Z', 1), rough=0.95, bump_strength=0.5)}
    for k, a in acc: bp.set_mat(a, tinte[k])
    occhio = material("occhio", (0.05, 0.035, 0.03), (0.12, 0.08, 0.06), scale=4, rough=0.15, bump_strength=0.0)
    for x in occ: bp.set_mat(x, occhio)

# ---------- esportazione e controlli ----------
def esporta(arm, lods, armi, ident, acts):
    os.makedirs(os.path.join(OUT, "people"), exist_ok=True)
    arm.animation_data_create()
    for a in acts:
        tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
        st = tr.strips.new(a.name, 1, a); st.name = a.name
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for o in lods + armi: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "people", ident + ".glb"), use_selection=True, export_format='GLB',
                              export_yup=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_skins=True,
                              export_def_bones=False, export_optimize_animation_size=True)

def qa(ident, c, h_corpo, lods, vuoti, acts):
    out = []
    r = lambda n, e, m: out.append({"controllo": n, "esito": e, "motivo": m})
    H = c["H"]
    ok = abs(h_corpo - H) <= 0.03 * H
    r("scala", "PASS" if ok else "FAIL", f"corpo alto {h_corpo:.3f} m, riferimento {H} m ±3% (PROBABILE, standard_scala.json)")
    zmin = min(v.co.z for v in lods[0].data.vertices)
    r("origine", "PASS" if abs(zmin) < 0.02 else "FAIL", f"base a {zmin:.3f} m")
    t0 = tri_count(lods[0])
    for prof in ("telefono", "pc"):
        lim = STD["profili"][prof]["triangoli_LOD0_max"]["personaggio"]
        r(f"budget_{prof}", "PASS" if t0 <= lim else "FAIL", f"LOD0 {t0} triangoli, massimo {lim}")
    r("pelle", "PASS" if not any(vuoti) else "FAIL", f"vertici senza osso per livello: {vuoti}")
    nomi = sorted(a.name for a in acts)
    r("clip", "PASS" if nomi == ["corsa", "fermo", "lavoro", "passo", "porta"] else "FAIL", ", ".join(nomi))
    kb = os.path.getsize(os.path.join(OUT, "people", ident + ".glb")) / 1024
    r("peso_file", "PASS" if kb <= STD["profili"]["pc"]["glb_kb_max"] else "WARNING", f"{kb:.0f} KB")
    return out

def costruisci(ident):
    ch = PERSONAGGI[ident]; c = CORPI[ch["corpo"]]
    bp.reset()
    p = scheletro(c)
    o = corpo(c, p, ch)
    h_corpo = max(v.co.z for v in o.data.vertices) - min(v.co.z for v in o.data.vertices)
    # i piedi poggiano a quota 0
    zmin = min(v.co.z for v in o.data.vertices)
    vs = veste(c, ch)
    acc = accessori(c, p, ch)
    occ = occhi(c)
    materiali(c, p, ch, o, vs, acc, occ)
    g = vs.vertex_groups.new(name="~veste"); g.add(list(range(len(vs.data.vertices))), 1.0, 'REPLACE')  # la gonna non segue le braccia
    o = join([o, vs] + [a for _, a in acc] + occ, ident)
    for v in o.data.vertices: v.co.z -= zmin
    cap = STD["profili"]["telefono"]["triangoli_LOD0_max"]["personaggio"] - 100
    if tri_count(o) > cap:
        d = o.modifiers.new("cap", 'DECIMATE'); d.ratio = cap / tri_count(o); apply_all(o)
    bp.bake(o, ident)
    for k in p: p[k].z -= zmin
    arm = ba.crea_armatura(p, OSSA, "BIPEDE_BASE")
    lods = bp.make_lods(o, ident)
    vuoti = [lega(lods[0], arm)] + [ba.trasferisci(lods[0], l, arm) for l in lods[1:]]
    armi = [arma(n, c, p, arm) for n in ch.get("armi", []) + ch.get("carichi", [])]
    acts = animazioni(arm, ch)
    esporta(arm, lods, armi, ident, acts)
    for tr in arm.animation_data.nla_tracks: tr.mute = True
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion(); pb.location = Vector()
    arm.rotation_euler.z = math.radians(-100)
    for a in armi: a.hide_render = False
    bpy.context.view_layer.update()
    bp.icon(lods, ident)
    L = (p["anca_sx"] - p["caviglia_sx"]).length
    meta = {"id": ident, "scheletro": "BIPEDE_BASE", "corpo": ch["corpo"], "altezza_m": round(h_corpo, 3), "era": "eta_regia",
            "armi": ["arma_" + n for n in ch.get("armi", [])],
            "carichi": ["carico_" + n for n in ch.get("carichi", [])],
            "clip": {"fermo": {"durata_s": 2},
                     "passo": {"durata_s": 1, "velocita_ms": round(2 * 2 * L * math.sin(deg(22)), 3)},
                     "corsa": {"durata_s": round(16 / FPS, 3), "velocita_ms": round(2 * 2 * L * math.sin(deg(38)) / (16 / FPS) * 1.15, 3)},
                     "lavoro": {"durata_s": round(int(1.6 * FPS) / FPS, 3)},
                     "porta": {"durata_s": 1, "velocita_ms": round(2 * 2 * L * math.sin(deg(18)), 3)}},
            "triangoli_lod": [tri_count(l) for l in lods]}
    meta["qa"] = qa(ident, c, h_corpo, lods, vuoti, acts)
    meta["stato"] = "BLOCCATO_QA" if any(x["esito"] == "FAIL" for x in meta["qa"]) else "IN_REVISIONE"
    meta["versione"] = os.environ.get("VERSIONE_ASSET", "0.1.0"); meta["approvazione"] = None
    json.dump(meta, open(os.path.join(OUT, "people", ident + ".json"), "w"), ensure_ascii=False, indent=1)
    print("FATTO", ident, meta["triangoli_lod"], "vertici senza osso:", vuoti, [x["controllo"] + ":" + x["esito"] for x in meta["qa"]], flush=True)

if __name__ == "__main__":
    for ident in PERSONAGGI:
        if ONLY and ident not in ONLY: continue
        costruisci(ident)
