"""Edifici dell'età regia (ondata 1) con la stessa pipeline di build_props.py.

Uso:  python build_buildings.py <cartella_uscita> [nome_edificio ...]
Produce props/<id>.glb (3 LOD), icons/<id>.png e aggiorna catalogo_asset.json, con i controlli
QA di build_props più uno in più: la pianta deve stare dentro l'impronta di gioco
(data/edifici/eta_regia.json, celle da 2 m), così il modello occupa davvero le celle che la simulazione blocca.
Davanti = +X (porta). Origine al centro della base, a quota 0.
"""
import os, sys, math, json, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_props as bp
import bpy, bmesh
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATI = json.load(open(os.path.join(ROOT, "data", "edifici", "eta_regia.json")))

# ---------- materiali dell'età regia ----------
def M():
    return {
        "paglia": bp.material("paglia", (0.42, 0.33, 0.18), (0.70, 0.58, 0.36), scale=10, wave=(40, 'Z', 3), bump_strength=0.9),
        "argilla": bp.material("argilla", (0.56, 0.43, 0.29), (0.74, 0.62, 0.45), scale=5, bump_strength=0.6),
        "palo": bp.material("palo", (0.22, 0.16, 0.10), (0.40, 0.30, 0.19), scale=14, wave=(8, 'Z', 5), bump_strength=0.7),
        "buio": bp.material("buio", (0.012, 0.01, 0.008), (0.03, 0.025, 0.02), scale=4, bump_strength=0.0),
        "tufo": bp.material("tufo", (0.55, 0.47, 0.30), (0.72, 0.63, 0.42), scale=6, bump_strength=0.8),
        "pietra": bp.material("pietra", (0.38, 0.36, 0.33), (0.58, 0.55, 0.50), scale=7, bump_strength=0.9),
        "terra": bp.material("terra", (0.36, 0.28, 0.19), (0.52, 0.42, 0.29), scale=6, bump_strength=0.5),
        "corteccia": bp.material("corteccia", (0.22, 0.17, 0.12), (0.45, 0.36, 0.26), scale=14, wave=(6, 'Z', 6), bump_strength=0.8),
    }

def F(o, k):
    """Segna la fase del cantiere (indice in 'fasi' dei dati) su tutte le facce: serve a dividere il modello per fasi."""
    a = o.data.attributes.get("fase") or o.data.attributes.new("fase", 'INT', 'FACE')
    for i in range(len(a.data)):
        a.data[i].value = k
    return o

def superellisse(o, A, B, n):
    """Porta un solido di rotazione (raggio unitario) su una pianta a superellisse: n=2 ovale, n>=4 rettangolo arrotondato."""
    for v in o.data.vertices:
        r = math.hypot(v.co.x, v.co.y)
        if r < 1e-6:
            continue
        a = math.atan2(v.co.y, v.co.x)
        c, s = math.cos(a), math.sin(a)
        v.co.x = r * A * math.copysign(abs(c) ** (2 / n), c)
        v.co.y = r * B * math.copysign(abs(s) ** (2 / n), s)
    o.data.update()

def cil(name, p0, p1, r, segs=8, mat=None):
    """Cilindro tra due punti (pali, travi, tronchi)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=r, depth=d.length, location=(p0 + p1) / 2)
    o = bpy.context.active_object; o.name = name
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    if mat: bp.set_mat(o, mat)
    return o

def scatola(name, ctr, dim, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=ctr)
    o = bpy.context.active_object; o.name = name; o.scale = dim
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat: bp.set_mat(o, mat)
    return o

def sottrai(o, taglio):
    mod = o.modifiers.new("buco", 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = taglio
    mod.solver = 'EXACT'
    bp.apply_all(o)
    bpy.data.objects.remove(taglio)

def solidifica(o, t):
    mod = o.modifiers.new("spessore", 'SOLIDIFY'); mod.thickness = t; mod.offset = -1
    bp.apply_all(o)

def capanna(A, B, n, muro, colmo, gronda, seme, portico=True, grande=False):
    """Capanna su pali: muro di graticcio e argilla, tetto di paglia, porta a +X, pali nel muro, travi incrociate sul colmo.
    Fasi (indici in 'fasi' dei dati). Piccola: pali 0, pareti 1, tetto 2.
    Grande (una fase per pezzo): pali 0, travi del tetto 1, graticcio 2, intonaco 3, tetto 4, focolare/pavimento/portico 5."""
    m = M(); rng = random.Random(seme); parti = []
    FA = (dict(pali=0, travi=2, graticcio=1, intonaco=1, tetto=2, finiture=2) if not grande else
          dict(pali=0, travi=1, graticcio=2, intonaco=3, tetto=4, finiture=5))
    # pavimento di argilla battuta appena rialzato
    pav = bp.lathe("pavimento", [(1.0, 0.0), (1.0, 0.06)], segs=40, cap_top=True); superellisse(pav, A + 0.08, B + 0.08, n)
    bp.set_mat(pav, m["argilla"]); parti.append(F(pav, FA["finiture"]))
    # muro: esterno, cima, interno
    mu = bp.lathe("muro", [(1.0, 0.0), (1.0, muro), (0.94, muro + 0.04), (0.90, muro), (0.90, 0.0)], segs=48, cap_bottom=False)
    superellisse(mu, A, B, n); bp.jitter(mu, 0.025, scale=2.5, seed=seme)
    porta = scatola("taglio_porta", (A, 0, 0.62), (0.9, 0.85, 1.24))
    sottrai(mu, porta)
    bp.set_mat(mu, m["argilla"]); parti.append(F(mu, FA["intonaco"]))
    if grande:
        # graticcio di verghe intrecciate, poi coperto dall'argilla: una fase a sé nelle opere grandi
        gr_m = bp.material("graticcio", (0.30, 0.22, 0.13), (0.52, 0.40, 0.25), scale=12, wave=(60, 'Z', 2), bump_strength=1.0)
        gt = bp.lathe("graticcio", [(0.965, 0.0), (0.965, muro - 0.02)], segs=48, cap_bottom=False)
        superellisse(gt, A, B, n); solidifica(gt, 0.03)
        sottrai(gt, scatola("taglio_porta2", (A, 0, 0.62), (0.9, 0.85, 1.24)))
        bp.set_mat(gt, gr_m); parti.append(F(gt, FA["graticcio"]))
    # buio dentro la porta (l'interno non si modella): appare col tetto
    parti.append(F(scatola("interno", (A - 1.0, 0, 0.62), (0.1, 0.8, 1.24), m["buio"]), FA["tetto"]))
    # pali nel muro, a metà fuori
    k = 10 if n <= 2 else 12
    for i in range(k):
        a = 2 * math.pi * (i + 0.5) / k
        c, s = math.cos(a), math.sin(a)
        x = A * math.copysign(abs(c) ** (2 / n), c) * 1.01; y = B * math.copysign(abs(s) ** (2 / n), s) * 1.01
        if x > A * 0.85 and abs(y) < 0.5:
            continue  # niente palo davanti alla porta
        parti.append(F(cil(f"palo{i}", (x, y, 0), (x, y, muro - 0.12 + rng.uniform(-0.03, 0.03)), 0.075, 6, m["palo"]), FA["pali"]))
    # stipiti della porta
    for sy in (-0.45, 0.45):
        parti.append(F(cil("stipite", (A + 0.02, sy, 0), (A + 0.02, sy, 1.32), 0.08, 6, m["palo"]), FA["pali"]))
    parti.append(F(cil("architrave", (A + 0.02, -0.55, 1.3), (A + 0.02, 0.55, 1.3), 0.07, 6, m["palo"]), FA["pali"]))
    # tetto di paglia: gronda bassa e sporgente, colmo allungato
    gr = gronda
    tetto = bp.lathe("tetto", [(gr, muro - 0.25), (gr * 0.93, muro - 0.05), (0.62, muro + (colmo - muro) * 0.55),
                               (0.28, colmo - 0.25), (0.06, colmo)], segs=48, cap_top=True, cap_bottom=False)
    superellisse(tetto, A, B, n)
    # colmo allungato lungo X (le urne a capanna mostrano un colmo, non un cono)
    meta = A * 0.42
    for v in tetto.data.vertices:
        h = max(0.0, (v.co.z - (muro - 0.25)) / (colmo - muro + 0.25))
        v.co.x += math.copysign(meta * h, v.co.x) if abs(v.co.x) > 1e-6 else 0
    bp.jitter(tetto, 0.05, scale=1.6, seed=seme + 1)
    solidifica(tetto, 0.22)
    bp.set_mat(tetto, m["paglia"]); parti.append(F(tetto, FA["tetto"]))
    # trave di colmo e travi incrociate alle due estremità
    lx = meta + 0.1
    parti.append(F(cil("colmo", (-lx, 0, colmo + 0.08), (lx, 0, colmo + 0.08), 0.09, 6, m["palo"]), FA["travi"]))
    if grande:
        # orditura del tetto: travi dalla cima del muro al colmo, si vedono prima della paglia
        kr = 10
        for i in range(kr):
            a = 2 * math.pi * (i + 0.5) / kr
            c, s_ = math.cos(a), math.sin(a)
            x = A * math.copysign(abs(c) ** (2 / n), c) * 0.98; y = B * math.copysign(abs(s_) ** (2 / n), s_) * 0.98
            parti.append(F(cil("puntone", (x * 1.06, y * 1.06, muro - 0.15), (max(-lx, min(lx, x)), 0, colmo - 0.05), 0.06, 5, m["palo"]), FA["travi"]))
        # focolare di pietre davanti alla porta, sotto il portico (dentro non si vede)
        for i in range(5):
            a = 2 * math.pi * i / 5
            parti.append(F(scatola("focolare", (A - 1.6 + 0.35 * math.cos(a), 0.35 * math.sin(a), 0.08), (0.18, 0.14, 0.12), m["pietra"]), FA["finiture"]))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parti.append(F(cil("corna", (sx * (lx - 0.05), -sy * 0.22, colmo - 0.1), (sx * (lx + 0.12), sy * 0.22, colmo + 0.45), 0.045, 5, m["palo"]), FA["tetto"]))
    # portico: due pali che reggono la gronda davanti alla porta
    if portico:
        for sy in (-0.75, 0.75):
            parti.append(F(cil("portico", (A + 0.28, sy, 0), (A + 0.28, sy, muro - 0.22), 0.08, 6, m["palo"]), FA["finiture"] if grande else FA["pali"]))
    return bp.join(parti, "capanna")

def build_capanna_ovale():
    return capanna(A=2.3, B=1.62, n=2.0, muro=1.55, colmo=4.1, gronda=1.13, seme=3)

def build_capanna_rettangolare():
    return capanna(A=2.35, B=1.6, n=4.5, muro=1.65, colmo=4.3, gronda=1.12, seme=5)

def build_capanna_grande():
    return capanna(A=4.15, B=2.45, n=4.0, muro=2.0, colmo=5.4, gronda=1.1, seme=9, grande=True)

def build_granaio_pali():
    m = M(); parti = []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            x, y = i * 1.35, j * 1.35
            parti.append(F(cil("pilastro", (x, y, 0), (x, y, 0.85), 0.11, 7, m["palo"]), 0))
            # lastra contro i topi in cima ai pali
            parti.append(F(cil("lastra", (x, y, 0.85), (x, y, 0.93), 0.3, 10, m["pietra"]), 0))
    parti.append(F(scatola("piano", (0, 0, 1.0), (3.2, 3.2, 0.14), m["palo"]), 1))
    mu = bp.lathe("pareti", [(1.0, 1.07), (1.0, 2.35), (0.93, 2.35), (0.93, 1.07)], segs=40, cap_bottom=False)
    superellisse(mu, 1.5, 1.5, 6); bp.jitter(mu, 0.02, scale=3, seed=2)
    sottrai(mu, scatola("taglio_porta", (1.5, 0, 1.6), (0.5, 0.7, 1.0)))
    bp.set_mat(mu, m["argilla"]); parti.append(F(mu, 2))
    parti.append(F(scatola("interno", (1.25, 0, 1.6), (0.08, 0.65, 0.95), m["buio"]), 3))
    t = bp.lathe("tetto", [(1.25, 2.15), (1.17, 2.35), (0.55, 3.05), (0.05, 3.55)], segs=40, cap_top=True, cap_bottom=False)
    superellisse(t, 1.5, 1.5, 4); bp.jitter(t, 0.04, scale=2, seed=4); solidifica(t, 0.18)
    bp.set_mat(t, m["paglia"]); parti.append(F(t, 3))
    # scala a pioli davanti alla porta
    for sy in (-0.25, 0.25):
        parti.append(F(cil("montante", (1.98, sy, 0), (1.62, sy, 1.12), 0.04, 5, m["palo"]), 2))
    for k in range(1, 4):
        f = k / 4
        x = 1.98 + (1.62 - 1.98) * f; z = 1.12 * f
        parti.append(F(cil("piolo", (x, -0.27, z), (x, 0.27, z), 0.03, 5, m["palo"]), 2))
    return bp.join(parti, "granaio")

def build_fosse_granarie():
    m = M(); parti = []; rng = random.Random(11)
    base = bp.lathe("banco", [(1.0, 0.0), (0.97, 0.08)], segs=40, cap_top=True); superellisse(base, 2.8, 2.8, 4)
    bp.jitter(base, 0.04, scale=1.5, seed=6, axis_mask=(0, 0, 1)); bp.set_mat(base, m["tufo"]); parti.append(F(base, 0))
    for (x, y) in [(-1.4, -1.4), (1.4, -1.4), (-1.4, 1.4), (1.4, 1.4), (0.0, 0.0)]:
        # anello di pietre e coperchio di argilla a cupola (sigillo contro aria e topi)
        anello = bp.lathe("anello", [(0.72, 0.06), (0.72, 0.16), (0.58, 0.16), (0.58, 0.06)], segs=16, cap_bottom=False)
        anello.location = (x, y, 0); bp.jitter(anello, 0.03, scale=4, seed=int(x * 10 + y)); bp.set_mat(anello, m["pietra"]); parti.append(F(anello, 1))
        cup = bp.lathe("coperchio", [(0.6, 0.1), (0.5, 0.3), (0.28, 0.42), (0.0, 0.46)], segs=16, cap_top=True)
        cup.location = (x, y, 0); bp.set_mat(cup, m["argilla"]); parti.append(F(cup, 2))
        # la fossa scavata (fase "scavo"): poi la coprono anello e coperchio
        buca = bp.lathe("buca", [(0.6, 0.085), (0.0, 0.085)], segs=16, cap_bottom=False)
        buca.location = (x, y, 0); bp.set_mat(buca, m["buio"]); parti.append(F(buca, 0))
    # pietre sparse e un pestello: dettaglio vicino
    for k in range(10):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(2.0, 2.5)
        s = scatola("sasso", (r * math.cos(a), r * math.sin(a), 0.12), (rng.uniform(0.15, 0.3), rng.uniform(0.15, 0.3), 0.12), m["pietra"])
        bp.jitter(s, 0.03, scale=5, seed=k); parti.append(F(s, 1))
    for o in parti:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.ops.object.transform_apply(location=True)
    return bp.join(parti, "fosse")

def build_legnaia():
    m = M(); parti = []; rng = random.Random(21)
    pali = [(-2.5, -1.5, 2.0), (0, -1.5, 2.0), (2.5, -1.5, 2.0), (-2.5, 1.5, 2.55), (0, 1.5, 2.55), (2.5, 1.5, 2.55)]
    for x, y, h in pali:
        parti.append(F(cil("palo", (x, y, 0), (x, y, h), 0.09, 7, m["palo"]), 0))
    for y, h in ((-1.5, 2.0), (1.5, 2.55)):
        parti.append(F(cil("trave", (-2.7, y, h), (2.7, y, h), 0.08, 6, m["palo"]), 1))
    # falda unica di paglia, inclinata, che sporge
    falda = scatola("falda", (0, 0, 2.3), (5.6, 3.6, 0.2), m["paglia"])
    falda.rotation_euler = (math.atan2(0.55, 3.0), 0, 0)
    bpy.context.view_layer.objects.active = falda
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bp.jitter(falda, 0.04, scale=2, seed=8); parti.append(F(falda, 2))
    # cataste di tronchi sotto la tettoia
    for cx in (-1.3, 1.3):
        for fila in range(4):
            nfila = 5 - fila
            for k in range(nfila):
                y = (k - (nfila - 1) / 2) * 0.36
                z = 0.17 + fila * 0.31
                lun = rng.uniform(1.0, 1.15)
                parti.append(F(cil("tronco", (cx - lun, y + rng.uniform(-0.02, 0.02), z), (cx + lun, y, z), rng.uniform(0.14, 0.17), 8, m["corteccia"]), 2))
    return bp.join(parti, "legnaia")

def build_aia():
    m = M(); parti = []; rng = random.Random(31)
    pav = bp.lathe("aia", [(1.0, 0.0), (1.0, 0.05), (0.98, 0.07)], segs=48, cap_top=True)
    pav.scale = (4.4, 4.4, 1); bp.set_mat(pav, m["argilla"]); parti.append(F(pav, 2))
    # spianatura: terra smossa e livellata, poi coperta dall'argilla battuta
    sp = bp.lathe("spianata", [(1.0, 0.0), (1.0, 0.03)], segs=32, cap_top=True)
    sp.scale = (4.5, 4.5, 1); bp.jitter(sp, 0.02, scale=2, seed=77, axis_mask=(0, 0, 1)); bp.set_mat(sp, m["terra"]); parti.append(F(sp, 0))
    for k in range(44):
        a = 2 * math.pi * k / 44 + rng.uniform(-0.02, 0.02)
        r = 4.55
        s = scatola("cordolo", (r * math.cos(a), r * math.sin(a), 0.09), (rng.uniform(0.4, 0.6), rng.uniform(0.25, 0.4), rng.uniform(0.14, 0.22)), m["pietra"])
        s.rotation_euler = (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), a + math.pi / 2 + rng.uniform(-0.3, 0.3))
        bp.jitter(s, 0.06, scale=4, seed=k); parti.append(F(s, 1))
    # covoni appoggiati in attesa della battitura
    for k, (x, y) in enumerate([(-2.0, 1.2), (-1.5, 1.9), (-2.4, 2.0), (-1.9, 2.6), (2.3, -1.5), (2.7, -0.9)]):
        cov = bp.lathe("covone", [(0.3, 0.0), (0.15, 0.45), (0.3, 0.92), (0.04, 1.05)], segs=10, cap_top=True)
        cov.location = (x, y, 0); cov.rotation_euler = (rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), 0); bp.jitter(cov, 0.04, scale=6, seed=40 + k); bp.set_mat(cov, m["paglia"]); parti.append(F(cov, 2))
    for o in parti:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return bp.join(parti, "aia")

OBJECTS = {
    "capanna_ovale": build_capanna_ovale,
    "capanna_rettangolare": build_capanna_rettangolare,
    "capanna_grande": build_capanna_grande,
    "granaio_pali": build_granaio_pali,
    "fosse_granarie": build_fosse_granarie,
    "legnaia": build_legnaia,
    "aia": build_aia,
}

# controllo in più: la pianta del modello sta nell'impronta di gioco
_qa = bp.qa
def qa_edificio(ident, lods, glb_path):
    o = lods[0]
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lx = max(p.x for p in bb) - min(p.x for p in bb); ly = max(p.y for p in bb) - min(p.y for p in bb)
    dims, tris, out = _qa(ident, lods, glb_path)
    w, h = DATI["edifici"][ident]["impronta"]
    ok = lx <= w * 2 + 1e-3 and ly <= h * 2 + 1e-3
    out.append({"controllo": "impronta", "esito": "PASS" if ok else "FAIL",
                "motivo": f"pianta {lx:.2f} x {ly:.2f} m, impronta di gioco {w * 2} x {h * 2} m"})
    return dims, tris, out

# ---------- cantiere: lo stesso modello diviso per fasi + mucchi di materiali ----------

def dividi_per_fase(o, ident):
    """Divide il modello cotto in un oggetto per fase (<id>_F<k>), con le facce che quella fase aggiunge."""
    att = o.data.attributes["fase"]
    fasi = sorted({d.value for d in att.data})
    out = []
    for k in fasi:
        c = o.copy(); c.data = o.data.copy(); bp.link(c); c.name = f"{ident}_F{k}"
        bm = bmesh.new(); bm.from_mesh(c.data)
        lay = bm.faces.layers.int.get("fase")
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != k], context='FACES')
        bm.to_mesh(c.data); bm.free()
        out.append(c)
    bpy.data.objects.remove(o)
    return out

def mucchi():
    """Mucchi di materiali da cantiere, uno per materiale, alla misura di circa 1000 kg (la pagina li scala con i kg)."""
    m = M(); rng = random.Random(51); out = {}
    def fine(nome, parti):
        o = bp.join(parti, nome) if len(parti) > 1 else parti[0]
        o.name = nome
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        out[nome] = o
    # legno duro: pali scortecciati sovrapposti su due traversi (~1000 kg = una ventina di pali)
    p = [cil("trav", (-0.4, -1.3, 0.07), (-0.4, 1.3, 0.07), 0.07, 6, m["palo"]), cil("trav", (0.4, -1.3, 0.07), (0.4, 1.3, 0.07), 0.07, 6, m["palo"])]
    for fila in range(4):
        for k in range(6 - fila):
            y = (k - (5 - fila) / 2) * 0.2; z = 0.2 + fila * 0.17
            p.append(cil("palo", (-1.6 + rng.uniform(-0.1, 0.1), y, z), (1.6 + rng.uniform(-0.1, 0.1), y, z), 0.09, 7, m["corteccia"]))
    fine("M_legnoDuro", p)
    # legno tenero: fasci di verghe legati
    p = []
    for k in range(6):
        y = (k - 2.5) * 0.34; z = 0.14 + (0.26 if k % 2 else 0)
        p.append(cil("fascio", (-1.0, y, 0.14), (1.0, y + rng.uniform(-0.05, 0.05), 0.14 + (0.0 if k < 3 else 0.25)), 0.14, 7, m["palo"]))
    fine("M_legnoTenero", p)
    # paglia: fasci legati, impilati a piramide (così si portano e si posano sul tetto)
    p = []
    for fila, n in enumerate((5, 4, 3, 2)):
        for k in range(n):
            y = (k - (n - 1) / 2) * 0.38; z = 0.18 + fila * 0.31
            x0 = rng.uniform(-0.08, 0.08)
            f_ = cil("fascio", (x0 - 0.75, y, z), (x0 + 0.75, y, z), 0.19, 8, m["paglia"]); bp.jitter(f_, 0.025, scale=6, seed=fila * 10 + k)
            p.append(f_)
            for lx_ in (-0.35, 0.35):  # legacci di vimini
                p.append(cil("legaccio", (x0 + lx_ - 0.03, y, z), (x0 + lx_ + 0.03, y, z), 0.2, 8, m["palo"]))
    fine("M_paglia", p)
    # argilla: mucchio di terra argillosa
    c = bp.lathe("argilla", [(0.9, 0.0), (0.7, 0.3), (0.35, 0.55), (0.0, 0.62)], segs=16, cap_top=True)
    bp.jitter(c, 0.06, scale=3, seed=4); bp.set_mat(c, m["argilla"]); fine("M_argilla", [c])
    # pietra: cumulo di sassi
    p = []
    for k in range(14):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(0, 0.55); z = 0.12 + (0.55 - r) * 0.5
        s = scatola("sasso", (r * math.cos(a), r * math.sin(a), z), (rng.uniform(0.2, 0.32), rng.uniform(0.18, 0.3), rng.uniform(0.15, 0.25)), m["pietra"])
        s.rotation_euler = (rng.uniform(0, 1), rng.uniform(0, 1), rng.uniform(0, 3)); bp.jitter(s, 0.04, scale=5, seed=k); p.append(s)
    fine("M_pietra", p)
    # attrezzo di cantiere: scala a pioli (appoggiata al muro durante pareti e tetto)
    p = [cil("montante", (0, -0.24, 0), (0, -0.24, 3.6), 0.045, 6, m["palo"]), cil("montante", (0, 0.24, 0), (0, 0.24, 3.6), 0.045, 6, m["palo"])]
    for k in range(1, 11):
        z = k * 0.33
        p.append(cil("piolo", (0, -0.27, z), (0, 0.27, z), 0.03, 5, m["palo"]))
    fine("A_scala", p)
    return out

def costruisci_cantieri(out_dir, solo):
    os.makedirs(os.path.join(out_dir, "cantieri"), exist_ok=True)
    for ident, fn in OBJECTS.items():
        if solo and ident not in solo:
            continue
        bp.reset()
        o = fn()
        zmin = min((o.matrix_world @ Vector(c)).z for c in o.bound_box)
        o.location.z -= zmin
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        bp.bake(o, ident + "_cantiere")
        parti = dividi_per_fase(o, ident)
        bpy.ops.object.select_all(action='DESELECT')
        for c in parti: c.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, "cantieri", ident + ".glb"), use_selection=True,
                                  export_format='GLB', export_yup=True, export_apply=True, export_attributes=False)
        print("CANTIERE", ident, [(c.name, bp.tri_count(c)) for c in parti], flush=True)
    if not solo or "mucchi" in solo:
        bp.reset()
        ms = mucchi()
        for nome, o in ms.items():
            # i mucchi stanno tutti nell'origine: nascondo gli altri, se no l'occlusione li cuoce neri
            for x in ms.values(): x.hide_render = x is not o
            bp.bake(o, nome)
        for x in ms.values(): x.hide_render = False
        bpy.ops.object.select_all(action='DESELECT')
        for o in ms.values(): o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, "cantieri", "mucchi.glb"), use_selection=True,
                                  export_format='GLB', export_yup=True, export_apply=True)
        print("MUCCHI", [(n, bp.tri_count(o)) for n, o in ms.items()], flush=True)

if __name__ == "__main__":
    if os.environ.get("CANTIERI"):
        costruisci_cantieri(bp.OUT, set(sys.argv[2:]))
    else:
        bp.OBJECTS = OBJECTS
        bp.qa = qa_edificio
        bp.main()
