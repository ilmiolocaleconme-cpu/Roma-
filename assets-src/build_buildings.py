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
        "argilla": bp.material("argilla", (0.56, 0.43, 0.29), (0.74, 0.62, 0.45), scale=13, bump_strength=0.6),  # grana stretta (era 5: macchie da 20 cm)
        "palo": bp.material("palo", (0.22, 0.16, 0.10), (0.40, 0.30, 0.19), scale=14, wave=(8, 'Z', 5), bump_strength=0.7),
        "buio": bp.material("buio", (0.012, 0.01, 0.008), (0.03, 0.025, 0.02), scale=4, bump_strength=0.0),
        "tufo": bp.material("tufo", (0.55, 0.47, 0.30), (0.72, 0.63, 0.42), scale=6, bump_strength=0.8),
        "pietra": bp.material("pietra", (0.42, 0.38, 0.31), (0.63, 0.58, 0.48), scale=7, bump_strength=0.9),  # tufo/cappellaccio locale: grigio caldo, non bluastro
        "terra": bp.material("terra", (0.36, 0.28, 0.19), (0.52, 0.42, 0.29), scale=6, bump_strength=0.5),
        "spighe": bp.material("spighe", (0.55, 0.42, 0.20), (0.82, 0.68, 0.40), scale=18, wave=(60, 'Z', 2), bump_strength=1.0),
        "pula": bp.material("pula", (0.66, 0.58, 0.42), (0.86, 0.80, 0.64), scale=30, bump_strength=0.4),  # glume e polvere chiare
        "grano": bp.material("grano", (0.40, 0.25, 0.12), (0.62, 0.44, 0.24), scale=40, bump_strength=0.8),  # farro vestito: chicchi bruno-rossicci
        "corteccia": bp.material("corteccia", (0.22, 0.17, 0.12), (0.45, 0.36, 0.26), scale=14, wave=(6, 'Z', 6), bump_strength=0.8),
    }

PASSI = 16
def F(o, k, p=0):
    """Segna fase del cantiere (indice in 'fasi' dei dati) e passo dentro la fase su tutte le facce
    (valore k*16+p): il modello si divide in <id>_F<k>_P<p> e la pagina mostra i passi in ordine.
    I passi seguono l'ordine vero del lavoro: prima ciò che regge, poi ciò che vi appoggia sopra."""
    a = o.data.attributes.get("fase") or o.data.attributes.new("fase", 'INT', 'FACE')
    for i in range(len(a.data)):
        a.data[i].value = k * PASSI + p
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
    # ordine vero del lavoro: prima l'ossatura intera (pali di colmo e trave di colmo, pali del giro, anello, puntoni),
    # poi le pareti, infine la paglia. Nelle piccole l'ossatura è tutta nella fase "pali", nella grande i puntoni sono
    # la fase "travi del tetto". Passi dentro la fase: 0 pali di colmo, 1 trave di colmo, 2 pali del giro, 3 anello, 4 puntoni
    FA = (dict(pali=0, travi=0, graticcio=1, intonaco=1, tetto=2, finiture=2) if not grande else
          dict(pali=0, travi=1, graticcio=2, intonaco=3, tetto=4, finiture=5))
    PT = 4 if not grande else 0  # passo dei puntoni
    # pavimento di argilla battuta appena rialzato
    pav = bp.lathe("pavimento", [(1.0, 0.0), (1.0, 0.06)], segs=40, cap_top=True); superellisse(pav, A + 0.08, B + 0.08, n)
    bp.set_mat(pav, m["argilla"]); parti.append(F(pav, FA["finiture"], 2 if not grande else 0))
    # muro: esterno, cima, interno
    mu = bp.lathe("muro", [(1.0, 0.0), (1.0, muro), (0.94, muro + 0.04), (0.90, muro), (0.90, 0.0)], segs=48, cap_bottom=False)
    superellisse(mu, A, B, n); bp.jitter(mu, 0.025, scale=2.5, seed=seme)
    porta = scatola("taglio_porta", (A, 0, 0.62), (0.9, 0.85, 1.24))
    sottrai(mu, porta)
    bp.set_mat(mu, m["argilla"]); parti.append(F(mu, FA["intonaco"]))
    if grande:
        # graticcio di verghe intrecciate, poi coperto dall'argilla: una fase a sé nelle opere grandi
        gr_m = bp.material("graticcio", (0.40, 0.30, 0.18), (0.63, 0.51, 0.33), scale=12, wave=(60, 'Z', 2), bump_strength=1.0)  # verghe scortecciate: più chiare (prima quasi nere)
        gt = bp.lathe("graticcio", [(0.965, 0.0), (0.965, muro - 0.02)], segs=48, cap_bottom=False)
        superellisse(gt, A, B, n); solidifica(gt, 0.03)
        sottrai(gt, scatola("taglio_porta2", (A, 0, 0.62), (0.9, 0.85, 1.24)))
        bp.set_mat(gt, gr_m); parti.append(F(gt, FA["graticcio"]))
    # buio dentro la porta (l'interno non si modella): appare col tetto
    parti.append(F(scatola("interno", (A - 1.0, 0, 0.62), (0.1, 0.8, 1.24), m["buio"]), FA["tetto"], 0))
    # pali nel muro, a metà fuori
    k = 10 if n <= 2 else 12
    cime = []
    for i in range(k):
        a = 2 * math.pi * (i + 0.5) / k
        c, s = math.cos(a), math.sin(a)
        x = A * math.copysign(abs(c) ** (2 / n), c) * 1.01; y = B * math.copysign(abs(s) ** (2 / n), s) * 1.01
        cime.append((x, y))
        if x > A * 0.85 and abs(y) < 0.5:
            continue  # niente palo davanti alla porta
        parti.append(F(cil(f"palo{i}", (x, y, 0), (x, y, muro - 0.06 + rng.uniform(-0.02, 0.02)), 0.075, 6, m["palo"]), FA["pali"], 2))
    # corrente: anello di travi legate in testa ai pali (sopra la porta passa sull'architrave). Tiene insieme i pali
    # e regge i puntoni del tetto; senza, lo scheletro restava una fila di pali isolati con il tetto sospeso nel vuoto
    zc = muro - 0.08
    for i in range(k):
        (x0, y0), (x1, y1) = cime[i], cime[(i + 1) % k]
        parti.append(F(cil(f"corrente{i}", (x0, y0, zc), (x1, y1, zc), 0.06, 5, m["palo"]), FA["pali"], 3))
    # pali di colmo: due pali interni a forcella reggono la trave di colmo (resti di buche centrali nelle capanne
    # del Palatino [Probabile]); dentro, a lavoro finito non si vedono
    lx0 = A * 0.42 + 0.1
    for sx in (-1, 1):
        parti.append(F(cil("palo_colmo", (sx * (lx0 - 0.25), 0, 0), (sx * (lx0 - 0.25), 0, colmo + 0.02), 0.085, 6, m["palo"]), FA["pali"], 0))
    # stipiti della porta
    for sy in (-0.45, 0.45):
        parti.append(F(cil("stipite", (A + 0.02, sy, 0), (A + 0.02, sy, 1.32), 0.08, 6, m["palo"]), FA["pali"], 2))
    parti.append(F(cil("architrave", (A + 0.02, -0.55, 1.3), (A + 0.02, 0.55, 1.3), 0.07, 6, m["palo"]), FA["pali"], 3))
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
    bp.set_mat(tetto, m["paglia"]); parti.append(F(tetto, FA["tetto"], 0))
    # trave di colmo e travi incrociate alle due estremità
    lx = meta + 0.1
    # la trave di colmo va subito sui due pali di colmo: è il primo pezzo orizzontale dell'ossatura
    parti.append(F(cil("colmo", (-lx, 0, colmo + 0.08), (lx, 0, colmo + 0.08), 0.09, 6, m["palo"]), FA["pali"], 1))
    if True:
        # orditura del tetto: puntoni dall'anello in testa ai pali fino al colmo, prima della paglia
        kr = 10
        for i in range(kr):
            a = 2 * math.pi * (i + 0.5) / kr
            c, s_ = math.cos(a), math.sin(a)
            x = A * math.copysign(abs(c) ** (2 / n), c) * 0.98; y = B * math.copysign(abs(s_) ** (2 / n), s_) * 0.98
            parti.append(F(cil("puntone", (x * 1.06, y * 1.06, muro - 0.06), (max(-lx, min(lx, x)), 0, colmo + 0.02), 0.06, 5, m["palo"]), FA["travi"], PT))
    if grande:
        # focolare di pietre davanti alla porta, sotto il portico (dentro non si vede)
        for i in range(5):
            a = 2 * math.pi * i / 5
            parti.append(F(scatola("focolare", (A - 1.6 + 0.35 * math.cos(a), 0.35 * math.sin(a), 0.08), (0.18, 0.14, 0.12), m["pietra"]), FA["finiture"], 1))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parti.append(F(cil("corna", (sx * (lx - 0.05), -sy * 0.22, colmo - 0.1), (sx * (lx + 0.12), sy * 0.22, colmo + 0.45), 0.045, 5, m["palo"]), FA["tetto"], 1))
    # portico: due pali che reggono la gronda davanti alla porta
    if portico:
        for sy in (-0.75, 0.75):
            parti.append(F(cil("portico", (A + 0.28, sy, 0), (A + 0.28, sy, muro - 0.22), 0.08, 6, m["palo"]), FA["finiture"] if grande else FA["pali"], 2))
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
            parti.append(F(cil("lastra", (x, y, 0.85), (x, y, 0.93), 0.3, 10, m["pietra"]), 0, 1))  # dopo tutti i pilastri
    parti.append(F(scatola("piano", (0, 0, 1.0), (3.2, 3.2, 0.14), m["palo"]), 1))
    mu = bp.lathe("pareti", [(1.0, 1.07), (1.0, 2.35), (0.93, 2.35), (0.93, 1.07)], segs=40, cap_bottom=False)
    superellisse(mu, 1.5, 1.5, 6); bp.jitter(mu, 0.02, scale=3, seed=2)
    sottrai(mu, scatola("taglio_porta", (1.5, 0, 1.6), (0.5, 0.7, 1.0)))
    bp.set_mat(mu, m["argilla"]); parti.append(F(mu, 2))
    parti.append(F(scatola("interno", (1.25, 0, 1.6), (0.08, 0.65, 0.95), m["buio"]), 3))
    t = bp.lathe("tetto", [(1.25, 2.15), (1.17, 2.35), (0.55, 3.05), (0.05, 3.55)], segs=40, cap_top=True, cap_bottom=False)
    superellisse(t, 1.5, 1.5, 4); bp.jitter(t, 0.04, scale=2, seed=4); solidifica(t, 0.18)
    bp.set_mat(t, m["paglia"]); parti.append(F(t, 3, 1))
    # puntoni del tetto: dalla cima delle pareti al vertice, prima della paglia
    for i in range(6):
        a = 2 * math.pi * (i + 0.5) / 6
        parti.append(F(cil("puntone", (1.42 * math.cos(a), 1.42 * math.sin(a), 2.3), (0, 0, 3.45), 0.05, 5, m["palo"]), 3, 0))
    # scala a pioli davanti alla porta
    for sy in (-0.25, 0.25):
        parti.append(F(cil("montante", (1.98, sy, 0), (1.62, sy, 1.12), 0.04, 5, m["palo"]), 2, 1))
    for k in range(1, 4):
        f = k / 4
        x = 1.98 + (1.62 - 1.98) * f; z = 1.12 * f
        parti.append(F(cil("piolo", (x, -0.27, z), (x, 0.27, z), 0.03, 5, m["palo"]), 2, 1))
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
        buca.location = (x, y, 0); bp.set_mat(buca, m["buio"]); parti.append(F(buca, 0, 1))  # prima si toglie il cappellaccio, poi si scava
    # pietre sparse e un pestello: dettaglio vicino
    for k in range(10):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(2.0, 2.5)
        s = scatola("sasso", (r * math.cos(a), r * math.sin(a), 0.12), (rng.uniform(0.15, 0.3), rng.uniform(0.15, 0.3), 0.12), m["pietra"])
        bp.jitter(s, 0.03, scale=5, seed=k); parti.append(F(s, 1, 1))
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
        parti.append(F(cil("trave", (-2.7, y, h), (2.7, y, h), 0.08, 6, m["palo"]), 1, 0))
    # travicelli traversi dalla trave bassa a quella alta: reggono la falda (prima la paglia poggiava su due travi sole)
    for x in (-2.5, -1.25, 0, 1.25, 2.5):
        parti.append(F(cil("travicello", (x, -1.75, 1.93), (x, 1.75, 2.57), 0.05, 5, m["palo"]), 1, 1))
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
                parti.append(F(cil("tronco", (cx - lun, y + rng.uniform(-0.02, 0.02), z), (cx + lun, y, z), rng.uniform(0.14, 0.17), 8, m["corteccia"]), 2, 1))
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
    # niente covoni nel modello: sull'aia si vedono solo quelli che ci sono davvero (pezzi U_covone, M_grano, U_paglia dal nucleo)
    for o in parti:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return bp.join(parti, "aia")

# ---------- ondata 2: allevamento (richiesta del thread animali: pascoli, stazzi e pastori) ----------
def _graticcio_m():
    return bp.material("graticcio", (0.40, 0.30, 0.18), (0.63, 0.51, 0.33), scale=12, wave=(60, 'Z', 2), bump_strength=1.0)

def _falda(nome, x0, x1, y_gronda, z_gronda, y_colmo, z_colmo, sp, mat, seme):
    """falda di paglia piana da gronda a colmo, lunga da x0 a x1, spessa sp"""
    lun = math.hypot(y_colmo - y_gronda, z_colmo - z_gronda)
    f = scatola(nome, ((x0 + x1) / 2, (y_gronda + y_colmo) / 2, (z_gronda + z_colmo) / 2), (x1 - x0, lun, sp), mat)
    f.rotation_euler = (math.atan2(z_colmo - z_gronda, y_colmo - y_gronda), 0, 0)
    bpy.context.view_layer.objects.active = f
    bpy.ops.object.select_all(action='DESELECT'); f.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bp.jitter(f, 0.04, scale=2, seed=seme)
    return f

def build_stazzo():
    """Recinto 16×12 m: pali (fase 0), siepe di verghe tra i pali (fase 1), riparo del pastore e cancello (fase 2).
    Ordine vero: i pali reggono la siepe; nel riparo prima i pali (passo 0), poi la trave (1), poi la paglia (2)."""
    m = M(); gr = _graticcio_m(); parti = []; rng = random.Random(41)
    LX, LY, H = 7.6, 5.6, 1.25
    # perimetro a pali ogni ~1,6 m, varco del cancello sul lato +X (2,4 m)
    pts = []
    def lato(a, b, n):
        for k in range(n):
            t = k / n; pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    angoli = [(-LX, -LY), (LX, -LY), (LX, LY), (-LX, LY)]
    for i in range(4):
        a, b = angoli[i], angoli[(i + 1) % 4]
        lato(a, b, max(1, round(math.hypot(b[0] - a[0], b[1] - a[1]) / 1.6)))
    varco = lambda x, y: x > LX - 0.1 and abs(y) < 1.2
    pali = [p for p in pts if not varco(*p)] + [(LX, -1.2), (LX, 1.2)]
    for x, y in pali:
        h = H + 0.15 + rng.uniform(-0.05, 0.08)
        parti.append(F(cil("palo", (x, y, 0), (x + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.03, 0.03), h), 0.07, 6, m["palo"]), 0))
    # siepe: pannelli di verghe intrecciate tra un palo e il successivo lungo il perimetro (non nel varco)
    giro = pts + [pts[0]]
    for (x0, y0), (x1, y1) in zip(giro[:-1], giro[1:]):
        xm, ym = (x0 + x1) / 2, (y0 + y1) / 2
        if varco(xm, ym) or varco(x0, y0) and varco(x1, y1): continue
        lun = math.hypot(x1 - x0, y1 - y0)
        pn = scatola("siepe", (xm, ym, H / 2 + 0.05), (lun, 0.07, H - 0.1), gr)
        pn.rotation_euler = (0, 0, math.atan2(y1 - y0, x1 - x0)); bp.jitter(pn, 0.02, scale=5, seed=len(parti))
        parti.append(F(pn, 1))
    # cancello di verghe su due cardini (lato +X), chiuso
    cg = scatola("cancello", (LX, 0, H / 2 + 0.05), (0.07, 2.3, H - 0.15), gr); parti.append(F(cg, 2, 1))
    # riparo del pastore nell'angolo -X -Y: 4 pali, trave alta, falda unica di paglia verso l'interno
    rx0, rx1, ry0, ry1 = -LX + 0.3, -LX + 2.8, -LY + 0.3, -LY + 2.3
    for x, y, h in ((rx0, ry0, 2.1), (rx1, ry0, 2.1), (rx0, ry1, 1.5), (rx1, ry1, 1.5)):
        parti.append(F(cil("palo_riparo", (x, y, 0), (x, y, h), 0.08, 6, m["palo"]), 2, 0))
    for y, h in ((ry0, 2.1), (ry1, 1.5)):
        parti.append(F(cil("trave_riparo", (rx0 - 0.15, y, h), (rx1 + 0.15, y, h), 0.07, 6, m["palo"]), 2, 1))
    parti.append(F(_falda("falda_riparo", rx0 - 0.3, rx1 + 0.3, ry1 + 0.35, 1.35, ry0 - 0.2, 2.22, 0.16, m["paglia"], 3), 2, 2))
    return bp.join(parti, "stazzo")

def build_stalla_buoi():
    """Capanna lunga 9,2×4,8 m. Fasi: pali (0), travi del tetto (1), pareti di graticcio (2), tetto e mangiatoia (3).
    Ordine vero (regola utente): pali di colmo (0/P0) → trave di colmo (1/P0) → pali del giro (0/P1) → correnti di gronda (1/P1)
    → puntoni (1/P2) → graticcio (2) → paglia (3/P0) → mangiatoia (3/P1)."""
    m = M(); gr = _graticcio_m(); parti = []
    LX, LY, MURO, COLMO = 4.6, 2.4, 1.9, 3.5
    for x in (-LX, 0, LX):
        parti.append(F(cil("palo_colmo", (x, 0, 0), (x, 0, COLMO), 0.11, 7, m["palo"]), 0, 0))
    parti.append(F(cil("trave_colmo", (-LX - 0.25, 0, COLMO), (LX + 0.25, 0, COLMO), 0.09, 7, m["palo"]), 1, 0))
    xs = [-LX + i * (2 * LX) / 5 for i in range(6)]
    for y in (-LY, LY):
        for x in xs:
            parti.append(F(cil("palo", (x, y, 0), (x, y, MURO + 0.1), 0.09, 6, m["palo"]), 0, 1))
        parti.append(F(cil("corrente", (-LX - 0.15, y, MURO + 0.1), (LX + 0.15, y, MURO + 0.1), 0.075, 6, m["palo"]), 1, 1))
    for x in xs:
        for y in (-LY, LY):
            parti.append(F(cil("puntone", (x, y * 1.18, MURO - 0.15), (x, 0, COLMO + 0.08), 0.06, 5, m["palo"]), 1, 2))
    # pareti di graticcio non intonacato (l'aria passa: stalla, non casa); porta larga sul lato -X
    for y in (-LY, LY):
        pn = scatola("parete", (0, y, MURO / 2), (2 * LX, 0.08, MURO), gr); bp.jitter(pn, 0.02, scale=5, seed=int(y)); parti.append(F(pn, 2))
    pn = scatola("parete_fondo", (LX, 0, MURO / 2), (0.08, 2 * LY, MURO), gr); parti.append(F(pn, 2))
    for y in (-1.45, 1.45):
        pn = scatola("parete_porta", (-LX, y * 1.13, MURO / 2), (0.08, 2 * LY - 3.1 + 0.4, MURO), gr); parti.append(F(pn, 2))
    parti.append(F(scatola("interno", (-LX + 0.6, 0, 0.9), (0.1, 1.9, 1.8), m["buio"]), 3, 0))
    # tetto a due falde di paglia, sporge oltre i muri
    for lato in (-1, 1):
        parti.append(F(_falda("falda", -LX - 0.3, LX + 0.3, lato * (LY + 0.45), MURO - 0.25, 0, COLMO + 0.22, 0.22, m["paglia"], 10 + lato), 3, 0))
    # mangiatoia di legno lungo la parete di fondo, sotto la gronda (si vede dalla porta e dal fianco)
    mg = scatola("mangiatoia", (LX - 0.55, 0, 0.45), (0.6, 3.6, 0.3), m["palo"]); parti.append(F(mg, 3, 1))
    return bp.join(parti, "stalla_buoi")

def build_fienile():
    """Tettoia a due falde aperta sui lati, 7,4×5,2 m. Fasi: pali (0), travi (1), tetto (2).
    Ordine: pali di colmo (0/P0) → pali del giro (0/P1) → trave di colmo (1/P0) → correnti (1/P1) → puntoni (1/P2) → paglia (2)."""
    m = M(); parti = []
    LX, LY, GRONDA, COLMO = 3.5, 2.4, 2.9, 4.1
    for x in (-LX, LX):
        parti.append(F(cil("palo_colmo", (x, 0, 0), (x, 0, COLMO), 0.12, 7, m["palo"]), 0, 0))
    for y in (-LY, LY):
        for x in (-LX, 0, LX):
            parti.append(F(cil("palo", (x, y, 0), (x, y, GRONDA), 0.1, 7, m["palo"]), 0, 1))
    parti.append(F(cil("trave_colmo", (-LX - 0.3, 0, COLMO), (LX + 0.3, 0, COLMO), 0.1, 7, m["palo"]), 1, 0))
    for y in (-LY, LY):
        parti.append(F(cil("corrente", (-LX - 0.3, y, GRONDA), (LX + 0.3, y, GRONDA), 0.08, 6, m["palo"]), 1, 1))
    for x in (-LX, -LX / 2, 0, LX / 2, LX):
        for y in (-LY, LY):
            parti.append(F(cil("puntone", (x, y * 1.15, GRONDA - 0.15), (x, 0, COLMO + 0.08), 0.06, 5, m["palo"]), 1, 2))
    for lato in (-1, 1):
        parti.append(F(_falda("falda", -LX - 0.4, LX + 0.4, lato * (LY + 0.4), GRONDA - 0.2, 0, COLMO + 0.22, 0.22, m["paglia"], 20 + lato), 2, 0))
    # piano di frasche sotto il fieno (lo tiene sollevato dall'umido): appare coi pali
    pf = scatola("piano_frasche", (0, 0, 0.08), (2 * LX - 0.3, 2 * LY - 0.3, 0.14), _graticcio_m()); parti.append(F(pf, 0, 2))
    return bp.join(parti, "fienile")

# ---------- campate per l'ampliamento (DECISO utente 2026-12-15) ----------
# Ogni campata è lunga 'celle'×2 m lungo x, centrata nell'origine; la pagina la mette dopo la base sul lato +x
# (base lunga impronta[0]×2 m, campata k al centro base/2 + (k-0,5)·lunghezza). I pali al bordo -x sono quelli della
# base o della campata prima: la campata porta solo i pali del bordo +x. Stesso ordine dei lavori della base.
def build_legnaia_campata():
    m = M(); parti = []; L = DATI["edifici"]["legnaia"]["campata"]["celle"] * 2; x1 = L / 2
    for y, h in ((-1.5, 2.0), (1.5, 2.55)):
        parti.append(F(cil("palo", (x1 - 0.2, y, 0), (x1 - 0.2, y, h), 0.09, 7, m["palo"]), 0))
        parti.append(F(cil("trave", (-x1 + 0.04, y, h), (x1 - 0.04, y, h), 0.08, 6, m["palo"]), 1, 0))
    for x in (-x1 + 1.0, x1 - 0.2):
        parti.append(F(cil("travicello", (x, -1.75, 1.93), (x, 1.75, 2.57), 0.05, 5, m["palo"]), 1, 1))
    falda = scatola("falda", (0, 0, 2.3), (L - 0.1, 3.6, 0.2), m["paglia"])
    falda.rotation_euler = (math.atan2(0.55, 3.0), 0, 0)
    bpy.context.view_layer.objects.active = falda; bpy.ops.object.select_all(action='DESELECT'); falda.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bp.jitter(falda, 0.04, scale=2, seed=81); parti.append(F(falda, 2))
    return bp.join(parti, "legnaia_campata")

def build_fienile_campata():
    m = M(); parti = []; L = DATI["edifici"]["fienile"]["campata"]["celle"] * 2; x1 = L / 2
    LY, GRONDA, COLMO = 2.4, 2.9, 4.1
    parti.append(F(cil("palo_colmo", (x1 - 0.2, 0, 0), (x1 - 0.2, 0, COLMO), 0.12, 7, m["palo"]), 0, 0))
    for y in (-LY, LY):
        parti.append(F(cil("palo", (x1 - 0.2, y, 0), (x1 - 0.2, y, GRONDA), 0.1, 7, m["palo"]), 0, 1))
    parti.append(F(cil("trave_colmo", (-x1 + 0.05, 0, COLMO), (x1 - 0.05, 0, COLMO), 0.1, 7, m["palo"]), 1, 0))
    for y in (-LY, LY):
        parti.append(F(cil("corrente", (-x1 + 0.05, y, GRONDA), (x1 - 0.05, y, GRONDA), 0.08, 6, m["palo"]), 1, 1))
        for x in (-x1 + 1.0, x1 - 0.2):
            parti.append(F(cil("puntone", (x, y * 1.15, GRONDA - 0.15), (x, 0, COLMO + 0.08), 0.06, 5, m["palo"]), 1, 2))
    for lato in (-1, 1):
        parti.append(F(_falda("falda", -x1 + 0.05, x1 - 0.05, lato * (LY + 0.4), GRONDA - 0.2, 0, COLMO + 0.22, 0.22, m["paglia"], 90 + lato), 2, 0))
    pf = scatola("piano_frasche", (0, 0, 0.08), (L - 0.1, 2 * LY - 0.3, 0.14), _graticcio_m()); parti.append(F(pf, 0, 2))
    return bp.join(parti, "fienile_campata")

def build_stalla_buoi_campata():
    m = M(); gr = _graticcio_m(); parti = []; L = DATI["edifici"]["stalla_buoi"]["campata"]["celle"] * 2; x1 = L / 2
    LY, MURO, COLMO = 2.4, 1.9, 3.5
    parti.append(F(cil("palo_colmo", (x1 - 0.2, 0, 0), (x1 - 0.2, 0, COLMO), 0.11, 7, m["palo"]), 0, 0))
    parti.append(F(cil("trave_colmo", (-x1 + 0.05, 0, COLMO), (x1 - 0.05, 0, COLMO), 0.09, 7, m["palo"]), 1, 0))
    for y in (-LY, LY):
        for x in (0.0, x1 - 0.2):
            parti.append(F(cil("palo", (x, y, 0), (x, y, MURO + 0.1), 0.09, 6, m["palo"]), 0, 1))
        parti.append(F(cil("corrente", (-x1 + 0.05, y, MURO + 0.1), (x1 - 0.05, y, MURO + 0.1), 0.075, 6, m["palo"]), 1, 1))
        for x in (0.0, x1 - 0.2):
            parti.append(F(cil("puntone", (x, y * 1.18, MURO - 0.15), (x, 0, COLMO + 0.08), 0.06, 5, m["palo"]), 1, 2))
    for y in (-LY, LY):
        parti.append(F(scatola("parete", (0, y, MURO / 2), (L - 0.06, 0.08, MURO), gr), 2))
    # la campata chiude il fondo: la parete di fondo di prima resta come tramezzo (con un varco)
    parti.append(F(scatola("parete_fondo", (x1 - 0.2, 0, MURO / 2), (0.08, 2 * LY, MURO), gr), 2))
    for lato in (-1, 1):
        parti.append(F(_falda("falda", -x1 + 0.05, x1 - 0.05, lato * (LY + 0.45), MURO - 0.25, 0, COLMO + 0.22, 0.22, m["paglia"], 70 + lato), 3, 0))
    return bp.join(parti, "stalla_buoi_campata")

def build_granaio_pali_campata():
    """seconda cella gemella (il granaio rotondo non si allunga): stesso corpo senza scala, unita da un ballatoio"""
    o = build_granaio_pali()
    # toglie la scala (fase 2 passo 1) e sposta la cella; il ballatoio verso la base va nella fase 'piano'
    bpy.context.view_layer.objects.active = o
    bm = bmesh.new(); bm.from_mesh(o.data)
    lay = bm.faces.layers.int.get("fase")
    via = [f for f in bm.faces if lay and f[lay] == 2 * PASSI + 1]
    bmesh.ops.delete(bm, geom=via, context='FACES'); bm.to_mesh(o.data); bm.free()
    m = M(); L = DATI["edifici"]["granaio_pali"]["campata"]["celle"] * 2
    ba = F(scatola("ballatoio", (-L / 2 + 0.42, 0, 1.0), (0.8, 1.2, 0.1), m["palo"]), 1)
    o2 = bp.join([o, ba], "granaio_pali_campata")
    return o2

# ---------- ondata 3: botteghe dei mestieri (thread mestieri, id dei loro dati) ----------
def _fissa(parti):
    """applica posizione/rotazione/scala a ogni pezzo prima di unirli (join applica solo rotazione e scala)"""
    for o in parti:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return parti

def _a(o, loc):
    o.location = loc; return o

def _tettoia(parti, m, x0, x1, ly, gronda, colmo, fp, ft, fk, n=3, seme=0):
    """Tettoia a due falde da x0 a x1, larga 2·ly. Ordine vero dei lavori: pali di colmo → pali del giro (fase fp)
    → trave di colmo → correnti di gronda → puntoni (fase ft) → paglia (fase fk). Se più gruppi cadono nella stessa
    fase, i passi seguono quell'ordine. Restituisce il passo successivo libero dell'ultima fase."""
    gruppi = [fp, fp, ft, ft, ft, fk]; passo = []
    for i, f in enumerate(gruppi): passo.append(sum(1 for g in gruppi[:i] if g == f))
    for x in (x0, x1):
        parti.append(F(cil("palo_colmo", (x, 0, 0), (x, 0, colmo), 0.11, 7, m["palo"]), fp, passo[0]))
    xs = [x0 + i * (x1 - x0) / (n - 1) for i in range(n)]
    for y in (-ly, ly):
        for x in xs:
            parti.append(F(cil("palo", (x, y, 0), (x, y, gronda), 0.09, 7, m["palo"]), fp, passo[1]))
        parti.append(F(cil("corrente", (x0 - 0.2, y, gronda), (x1 + 0.2, y, gronda), 0.075, 6, m["palo"]), ft, passo[3]))
    parti.append(F(cil("trave_colmo", (x0 - 0.25, 0, colmo), (x1 + 0.25, 0, colmo), 0.09, 7, m["palo"]), ft, passo[2]))
    nx = max(2, round((x1 - x0) / 1.3) + 1)
    for i in range(nx):
        x = x0 + i * (x1 - x0) / (nx - 1)
        for y in (-ly, ly):
            parti.append(F(cil("puntone", (x, y * 1.16, gronda - 0.15), (x, 0, colmo + 0.08), 0.055, 5, m["palo"]), ft, passo[4]))
    for lato in (-1, 1):
        parti.append(F(_falda("falda", x0 - 0.35, x1 + 0.35, lato * (ly + 0.4), gronda - 0.22, 0, colmo + 0.22, 0.2, m["paglia"], seme + lato), fk, passo[5]))
    return passo[5] + 1

def build_fucina():
    """Tettoia alta 7×5 m aperta su tre lati, parete di riparo a nord (+Y). Fasi: pali 0, travi 1, tetto e parete 2,
    forgia e incudine 3 (sotto il tetto già fatto: l'argilla asciuga al riparo). Forgia: zoccolo di pietre (3/P0),
    cassa d'argilla col bacino del fuoco (3/P1), ugello del mantice in terracotta (3/P2), incudine di pietra (3/P3)."""
    m = M(); gr = _graticcio_m(); parti = []
    _tettoia(parti, m, -3.2, 3.2, 2.2, 2.6, 4.2, 0, 1, 2, n=3, seme=90)
    parti.append(F(scatola("parete_riparo", (0, 2.2, 1.25), (6.4, 0.08, 2.5), gr), 2, 1))
    zoc = scatola("zoccolo_forgia", (-1.0, 1.1, 0.3), (1.5, 1.1, 0.6), m["pietra"]); bp.jitter(zoc, 0.03, scale=4, seed=91); parti.append(F(zoc, 3, 0))
    cassa = scatola("cassa_forgia", (-1.0, 1.1, 0.75), (1.4, 1.0, 0.3), m["argilla"]); parti.append(F(cassa, 3, 1))
    bac = _a(bp.lathe("bacino", [(0.32, 0.0), (0.0, 0.0)], segs=12, cap_bottom=False), (-1.0, 1.1, 0.905)); bp.set_mat(bac, m["buio"]); parti.append(F(bac, 3, 1))
    parti.append(F(cil("ugello", (-1.0, 1.75, 0.8), (-1.0, 1.35, 0.8), 0.07, 6, m["argilla"]), 3, 2))
    inc = scatola("incudine", (0.5, 0.6, 0.3), (0.45, 0.35, 0.6), m["pietra"]); bp.jitter(inc, 0.02, scale=5, seed=92); parti.append(F(inc, 3, 3))
    return bp.join(_fissa(parti), "fucina")

def build_fornace():
    """Fornace verticale a due camere a -X, tettoia del vasaio a +X. Fasi: fossa e camera del fuoco 0 (anello di pietre P0,
    bocca del fuoco P1), piano forato 1, cupola 2, tettoia e tornio 3 (pali P0, travi P1, paglia P2, tornio P3)."""
    m = M(); parti = []; cx = -1.6
    buca = _a(bp.lathe("camera", [(1.0, 0.04), (0.0, 0.04)], segs=20, cap_bottom=False), (cx, 0, 0)); bp.set_mat(buca, m["buio"]); parti.append(F(buca, 0, 0))
    an = _a(bp.lathe("anello", [(1.25, 0.0), (1.25, 0.55), (1.0, 0.55), (1.0, 0.0)], segs=20, cap_bottom=False), (cx, 0, 0))
    bp.jitter(an, 0.03, scale=4, seed=101); bp.set_mat(an, m["pietra"]); parti.append(F(an, 0, 0))
    for y in (-0.38, 0.38):
        parti.append(F(scatola("bocca", (cx - 1.55, y, 0.25), (0.75, 0.22, 0.5), m["pietra"]), 0, 1))
    parti.append(F(scatola("bocca_buia", (cx - 1.5, 0, 0.2), (0.7, 0.5, 0.4), m["buio"]), 0, 1))
    parti.append(F(scatola("bocca_cielo", (cx - 1.55, 0, 0.55), (0.75, 1.0, 0.12), m["pietra"]), 0, 1))
    pf = _a(bp.lathe("piano_forato", [(1.02, 0.5), (1.02, 0.6), (0.0, 0.6)], segs=20, cap_bottom=False), (cx, 0, 0)); bp.set_mat(pf, m["argilla"]); parti.append(F(pf, 1))
    cup = _a(bp.lathe("cupola", [(1.25, 0.55), (1.22, 1.05), (1.05, 1.5), (0.7, 1.85), (0.28, 2.0), (0.22, 1.98)], segs=24, cap_bottom=False), (cx, 0, 0))
    bp.jitter(cup, 0.03, scale=3, seed=102); bp.set_mat(cup, m["argilla"]); parti.append(F(cup, 2))
    sf = _a(bp.lathe("sfiato", [(0.22, 1.97), (0.0, 1.97)], segs=12, cap_bottom=False), (cx, 0, 0)); bp.set_mat(sf, m["buio"]); parti.append(F(sf, 2))
    # tettoia del vasaio, lontana dalla bocca del fuoco
    pt = _tettoia(parti, m, 1.0, 3.4, 2.0, 2.2, 3.2, 3, 3, 3, n=2, seme=104)
    tor = _a(bp.lathe("tornio", [(0.35, 0.0), (0.35, 0.12), (0.0, 0.12)], segs=16, cap_bottom=False), (2.2, 0.4, 0.45)); bp.set_mat(tor, m["palo"]); parti.append(F(tor, 3, pt + 1))
    parti.append(F(cil("perno", (2.2, 0.4, 0), (2.2, 0.4, 0.46), 0.06, 6, m["palo"]), 3, pt))
    return bp.join(_fissa(parti), "fornace")

def build_conceria():
    """Sei vasche rivestite d'argilla a -X, tettoia a +X con il cavalletto per scarnare, telai per le pelli sul lato -Y.
    Fasi: vasche 0 (scavo buio P0, orlo d'argilla P1, liquido di concia P2), pali 1, tetto 2 (travi P0, paglia P1),
    cavalletto e telai 3."""
    m = M(); parti = []
    concia = bp.material("concia", (0.16, 0.10, 0.05), (0.30, 0.20, 0.10), scale=6, bump_strength=0.1)
    for x in (-4.6, -3.2, -1.8):
        for y in (-0.9, 0.9):
            b = _a(bp.lathe("fossa", [(0.6, 0.02), (0.0, 0.02)], segs=14, cap_bottom=False), (x, y, 0)); bp.set_mat(b, m["buio"]); parti.append(F(b, 0, 0))
            o = _a(bp.lathe("orlo", [(0.68, 0.0), (0.66, 0.12), (0.56, 0.12), (0.55, 0.03)], segs=14, cap_bottom=False), (x, y, 0)); bp.set_mat(o, m["argilla"]); parti.append(F(o, 0, 1))
            l = _a(bp.lathe("liquido", [(0.56, 0.07), (0.0, 0.07)], segs=14, cap_bottom=False), (x, y, 0)); bp.set_mat(l, concia); parti.append(F(l, 0, 2))
    # tettoia: pali (1), travi (2/P0), paglia (2/P1): stessa regola, le travi prima della paglia
    _tettoia(parti, m, 0.4, 5.0, 2.4, 2.3, 3.2, 1, 2, 2, n=3, seme=110)
    # cavalletto per scarnare: tronco inclinato su due gambe
    parti.append(F(cil("cavalletto", (1.6, 0.0, 0.05), (3.4, 0.0, 1.0), 0.16, 8, m["corteccia"]), 3, 0))
    for y in (-0.3, 0.3):
        parti.append(F(cil("gamba", (3.0, y, 0), (3.1, 0.0, 0.85), 0.05, 5, m["palo"]), 3, 0))
    # telai per stendere le pelli, all'aperto sul lato -Y
    for x0 in (-4.6, -2.4):
        for x in (x0 - 0.8, x0 + 0.8):
            parti.append(F(cil("montante", (x, -3.1, 0), (x, -3.1, 1.8), 0.05, 5, m["palo"]), 3, 1))
        for z in (0.35, 1.7):
            parti.append(F(cil("traverso", (x0 - 0.85, -3.1, z), (x0 + 0.85, -3.1, z), 0.04, 5, m["palo"]), 3, 1))
    return bp.join(_fissa(parti), "conceria")

def build_bottega_carpentiere():
    """Tettoia lunga 8×5 m aperta sul davanti (-Y), parete di fondo di graticcio. Fasi: pali 0, travi 1,
    tetto e parete 2, banco e cavalletti 3."""
    m = M(); gr = _graticcio_m(); parti = []
    _tettoia(parti, m, -4.0, 4.0, 2.2, 2.6, 3.7, 0, 1, 2, n=4, seme=120)
    parti.append(F(scatola("parete_fondo", (0, 2.2, 1.25), (8.0, 0.08, 2.5), gr), 2, 1))
    parti.append(F(scatola("piano_banco", (-1.2, 0.9, 0.82), (2.6, 0.6, 0.12), m["palo"]), 3, 1))
    for x in (-2.3, -0.1):
        for y in (0.7, 1.1):
            parti.append(F(cil("gamba_banco", (x, y, 0), (x, y, 0.77), 0.06, 5, m["palo"]), 3, 0))
    for x in (1.3, 3.0):
        parti.append(F(cil("trave_cavalletto", (x, -0.6, 0.7), (x, 0.6, 0.7), 0.08, 6, m["palo"]), 3, 1))
        for y in (-0.5, 0.5):
            for dx in (-0.25, 0.25):
                parti.append(F(cil("gamba_cav", (x + dx, y, 0), (x, y, 0.7), 0.04, 5, m["palo"]), 3, 0))
    return bp.join(_fissa(parti), "bottega_carpentiere")

def build_tintoria():
    """Tre focolari con caldaie d'impasto sotto una tettoia a -X, stenditoi di pertiche a +X.
    Fasi: focolari e caldaie 0 (pietre P0, caldaia P1), pali 1, tetto 2 (travi P0, paglia P1), stenditoi 3."""
    m = M(); parti = []
    tinta = bp.material("tinta", (0.30, 0.05, 0.04), (0.50, 0.10, 0.07), scale=6, bump_strength=0.1)  # robbia
    for i, x in enumerate((-3.6, -2.2, -0.8)):
        an = _a(bp.lathe("focolare", [(0.55, 0.0), (0.55, 0.28), (0.4, 0.28), (0.4, 0.0)], segs=12, cap_bottom=False), (x, 0.3, 0))
        bp.jitter(an, 0.03, scale=4, seed=130 + i); bp.set_mat(an, m["pietra"]); parti.append(F(an, 0, 0))
        cal = _a(bp.lathe("caldaia", [(0.25, 0.22), (0.45, 0.4), (0.5, 0.65), (0.42, 0.85), (0.45, 0.9)], segs=16, cap_bottom=True), (x, 0.3, 0))
        bp.set_mat(cal, m["argilla"]); parti.append(F(cal, 0, 1))
        bg = _a(bp.lathe("bagno", [(0.42, 0.82), (0.0, 0.82)], segs=16, cap_bottom=False), (x, 0.3, 0)); bp.set_mat(bg, tinta); parti.append(F(bg, 0, 1))
    _tettoia(parti, m, -4.3, 0.0, 2.1, 2.6, 3.4, 1, 2, 2, n=3, seme=135)
    for y in (-1.6, 0.0, 1.6):
        for x in (1.4, 4.4):
            parti.append(F(cil("forca", (x, y, 0), (x, y, 2.0), 0.05, 5, m["palo"]), 3, 0))
    for x in (1.4, 4.4):
        parti.append(F(cil("pertica_t", (x, -1.7, 2.0), (x, 1.7, 2.0), 0.04, 5, m["palo"]), 3, 1))
    for y in (-1.6, 0.0, 1.6):
        parti.append(F(cil("pertica", (1.3, y, 1.95), (4.5, y, 1.95), 0.035, 5, m["palo"]), 3, 1))
    return bp.join(_fissa(parti), "tintoria")

# ---------- acqua: pozzo e cisterna (richiesta utente 2026-12-15) ----------
def build_pozzo():
    """Pozzo a canna circolare. Fasi: scavo 0 (bocca buia P0, terra smossa attorno P1), camicia di pietre e argilla 1,
    bocca e forcella 2 (anello di pietre P0, pali a forcella P1, traversa P2, fune e secchio P3)."""
    m = M(); parti = []; rng = random.Random(201)
    buca = bp.lathe("canna", [(0.55, 0.02), (0.0, 0.02)], segs=16, cap_bottom=False); bp.set_mat(buca, m["buio"]); parti.append(F(buca, 0, 0))
    ts = bp.lathe("terra", [(1.5, 0.0), (1.3, 0.06), (0.7, 0.06), (0.62, 0.0)], segs=20, cap_bottom=False)
    bp.jitter(ts, 0.03, scale=2, seed=202, axis_mask=(0, 0, 1)); bp.set_mat(ts, m["terra"]); parti.append(F(ts, 0, 1))
    cm = bp.lathe("camicia", [(0.68, 0.0), (0.68, 0.1), (0.55, 0.1), (0.55, 0.0)], segs=16, cap_bottom=False); bp.set_mat(cm, m["pietra"]); parti.append(F(cm, 1))
    for k in range(12):
        a = 2 * math.pi * k / 12 + rng.uniform(-0.05, 0.05)
        for z in (0.2, 0.45):
            r = 0.72
            s_ = scatola("pietra_bocca", (r * math.cos(a + (0.26 if z > 0.3 else 0)), r * math.sin(a + (0.26 if z > 0.3 else 0)), z + 0.02),
                         (0.4, 0.26, 0.24), m["pietra"])
            s_.rotation_euler = (0, 0, a + (0.26 if z > 0.3 else 0) + math.pi / 2)
            bp.jitter(s_, 0.025, scale=5, seed=k * 3 + int(z * 10)); parti.append(F(s_, 2, 0))
    for y in (-1.25, 1.25):
        parti.append(F(cil("forcella", (0, y, 0), (0, y, 2.1), 0.08, 6, m["palo"]), 2, 1))
        for dx in (-0.12, 0.12):
            parti.append(F(cil("rebbio", (0, y, 2.05), (dx, y, 2.35), 0.045, 5, m["palo"]), 2, 1))
    parti.append(F(cil("traversa", (0, -1.4, 2.2), (0, 1.4, 2.2), 0.07, 6, m["palo"]), 2, 2))
    parti.append(F(cil("fune", (0, 0.25, 2.18), (0, 0.25, 0.95), 0.012, 4, m["palo"]), 2, 3))
    sec = bp.lathe("secchio", [(0.12, 0.0), (0.17, 0.12), (0.16, 0.3), (0.14, 0.34)], segs=12, cap_bottom=True)
    sec.location = (0, 0.25, 0.62); bp.set_mat(sec, m["argilla"]); parti.append(F(sec, 2, 3))
    return bp.join(_fissa(parti), "pozzo")

def build_cisterna():
    """Cisterna a campana nel tufo: la campana è sotto terra, si vede la bocca. Fasi: scavo 0 (piano di tufo P0, bocca buia P1),
    intonaco d'argilla 1 (orlo d'argilla nella bocca), bocca e canaletta 2 (anello P0, coperchio P1, canaletta P2)."""
    m = M(); parti = []; rng = random.Random(211)
    pt = bp.lathe("piano", [(2.6, 0.0), (2.5, 0.05), (0.0, 0.05)], segs=28, cap_bottom=False)
    bp.jitter(pt, 0.02, scale=2, seed=212, axis_mask=(0, 0, 1)); bp.set_mat(pt, m["tufo"]); parti.append(F(pt, 0, 0))
    bocca = bp.lathe("bocca", [(0.45, 0.07), (0.0, 0.07)], segs=16, cap_bottom=False); bp.set_mat(bocca, m["buio"]); parti.append(F(bocca, 0, 1))
    orlo = bp.lathe("intonaco", [(0.47, 0.06), (0.47, 0.1), (0.42, 0.1), (0.42, 0.06)], segs=16, cap_bottom=False); bp.set_mat(orlo, m["argilla"]); parti.append(F(orlo, 1))
    an = bp.lathe("anello", [(0.78, 0.05), (0.76, 0.42), (0.5, 0.42), (0.48, 0.05)], segs=18, cap_bottom=False)
    bp.jitter(an, 0.03, scale=4, seed=213); bp.set_mat(an, m["pietra"]); parti.append(F(an, 2, 0))
    cp = bp.lathe("coperchio", [(0.6, 0.42), (0.6, 0.48), (0.0, 0.5)], segs=16, cap_bottom=True); bp.set_mat(cp, m["palo"]); parti.append(F(cp, 2, 1))
    # canaletta dell'acqua piovana: arriva da +X, due sponde di pietre e il fondo d'argilla
    parti.append(F(scatola("fondo_canale", (1.7, 0, 0.06), (1.8, 0.3, 0.04), m["argilla"]), 2, 2))
    for y in (-0.22, 0.22):
        for k in range(5):
            x = 0.95 + k * 0.38
            st = scatola("sponda", (x, y, 0.11), (0.34, 0.14, 0.12), m["pietra"]); bp.jitter(st, 0.02, scale=5, seed=k + int(y * 10)); parti.append(F(st, 2, 2))
    return bp.join(_fissa(parti), "cisterna")

# ---------- luce di notte: falò e fiaccola (richiesta utente 2026-12-16 via thread Palatino) ----------
# Il punto da cui parte la luce sta nei dati (funzione.luceOrigine): la fiamma la disegna il gioco, solo quando il nucleo
# dice che brucia (niente fuoco finto nel modello).
def build_falo():
    """Fasi: buca 0, anello di pietre 1, prima catasta di legna 2 (a capanna, come si accende)."""
    m = M(); parti = []; rng = random.Random(221)
    b = bp.lathe("buca", [(0.55, 0.015), (0.0, 0.015)], segs=14, cap_bottom=False)
    cen = bp.material("cenere", (0.10, 0.09, 0.08), (0.22, 0.20, 0.18), scale=8, bump_strength=0.3); bp.set_mat(b, cen); parti.append(F(b, 0))
    for k in range(11):
        a = 2 * math.pi * k / 11 + rng.uniform(-0.06, 0.06); r = 0.68
        st = scatola("pietra", (r * math.cos(a), r * math.sin(a), 0.1), (0.3, 0.22, 0.2), m["pietra"])
        st.rotation_euler = (rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), a + math.pi / 2)
        bp.jitter(st, 0.03, scale=5, seed=k); parti.append(F(st, 1))
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.3
        parti.append(F(cil("legna", (0.42 * math.cos(a), 0.42 * math.sin(a), 0.03), (0.04 * math.cos(a), 0.04 * math.sin(a), 0.62), 0.045, 6, m["corteccia"]), 2))
    return bp.join(_fissa(parti), "falo")

def build_fiaccola():
    """Fasi: buca e palo 0, rincalzo di pietre 1, fiaccola di schegge resinose legata in cima 2."""
    m = M(); parti = []
    resina = bp.material("resina", (0.16, 0.09, 0.04), (0.35, 0.22, 0.10), scale=12, wave=(30, 'Z', 3), bump_strength=0.8)
    parti.append(F(cil("palo", (0, 0, 0), (0, 0, 2.05), 0.06, 6, m["palo"]), 0))
    for k in range(6):
        a = 2 * math.pi * k / 6
        st = scatola("rincalzo", (0.17 * math.cos(a), 0.17 * math.sin(a), 0.07), (0.16, 0.13, 0.14), m["pietra"])
        st.rotation_euler = (0, 0, a); bp.jitter(st, 0.02, scale=5, seed=k); parti.append(F(st, 1))
    parti.append(F(cil("fiaccola", (0, 0, 1.95), (0, 0, 2.35), 0.085, 7, resina), 2))
    for z in (2.0, 2.12):
        parti.append(F(cil("legatura", (0, 0, z), (0, 0, z + 0.03), 0.092, 7, m["palo"]), 2))
    return bp.join(_fissa(parti), "fiaccola")

OBJECTS = {
    "capanna_ovale": build_capanna_ovale,
    "capanna_rettangolare": build_capanna_rettangolare,
    "capanna_grande": build_capanna_grande,
    "granaio_pali": build_granaio_pali,
    "fosse_granarie": build_fosse_granarie,
    "legnaia": build_legnaia,
    "aia": build_aia,
    "stazzo": build_stazzo,
    "stalla_buoi": build_stalla_buoi,
    "fienile": build_fienile,
    "legnaia_campata": build_legnaia_campata,
    "fienile_campata": build_fienile_campata,
    "stalla_buoi_campata": build_stalla_buoi_campata,
    "granaio_pali_campata": build_granaio_pali_campata,
    "fucina": build_fucina,
    "fornace": build_fornace,
    "conceria": build_conceria,
    "bottega_carpentiere": build_bottega_carpentiere,
    "tintoria": build_tintoria,
    "pozzo": build_pozzo,
    "cisterna": build_cisterna,
    "falo": build_falo,
    "fiaccola": build_fiaccola,
}

# controllo in più: la pianta del modello sta nell'impronta di gioco
_qa = bp.qa
def qa_edificio(ident, lods, glb_path):
    o = lods[0]
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lx = max(p.x for p in bb) - min(p.x for p in bb); ly = max(p.y for p in bb) - min(p.y for p in bb)
    dims, tris, out = _qa(ident, lods, glb_path)
    if ident.endswith("_campata"):  # campata: lunga 'celle', profonda quanto l'edificio
        d = DATI["edifici"][ident[:-len("_campata")]]; w, h = d["campata"]["celle"], d["impronta"][1]
    else:
        w, h = DATI["edifici"][ident]["impronta"]
    ok = lx <= w * 2 + 1e-3 and ly <= h * 2 + 1e-3
    out.append({"controllo": "impronta", "esito": "PASS" if ok else "FAIL",
                "motivo": f"pianta {lx:.2f} x {ly:.2f} m, impronta di gioco {w * 2} x {h * 2} m"})
    return dims, tris, out

# ---------- cantiere: lo stesso modello diviso per fasi + mucchi di materiali ----------

def dividi_per_fase(o, ident, per_passo=True):
    """Divide il modello in un oggetto per passo (<id>_F<k>_P<j>) o, con per_passo=False, per fase (<id>_F<k>)."""
    att = o.data.attributes["fase"]
    chiave = (lambda v: v) if per_passo else (lambda v: v // PASSI)
    fasi = sorted({chiave(d.value) for d in att.data})
    out = []
    for k in fasi:
        c = o.copy(); c.data = o.data.copy(); bp.link(c)
        c.name = f"{ident}_F{k // PASSI}_P{k % PASSI}" if per_passo else f"{ident}_F{k}"
        bm = bmesh.new(); bm.from_mesh(c.data)
        lay = bm.faces.layers.int.get("fase")
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if chiave(f[lay]) != k], context='FACES')
        bm.to_mesh(c.data); bm.free()
        out.append(c)
    bpy.data.objects.remove(o)
    return out

def mucchi():
    """Materiali da cantiere a PEZZI: un palo, un fascio di verghe, un fascio di paglia, un sasso (U_<materiale>).
    La pagina ne impila tanti quanti sono i kg davvero presenti sul posto (kg per pezzo in prova-edifici/main.ts).
    L'argilla resta un mucchio unico (M_argilla, ~1000 kg) che si scala: è terra sciolta, non pezzi."""
    m = M(); out = {}
    def fine(nome, parti):
        o = bp.join(parti, nome) if len(parti) > 1 else parti[0]
        o.name = nome
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        out[nome] = o
    # tutti i pezzi lunghi stanno lungo X, centrati, appoggiati a z = 0
    f_ = cil("palo", (-1.6, 0, 0.09), (1.6, 0, 0.09), 0.09, 7, m["corteccia"]); fine("U_legnoDuro", [f_])
    f_ = cil("fascio", (-1.0, 0, 0.14), (1.0, 0, 0.14), 0.14, 7, m["palo"]); bp.jitter(f_, 0.015, scale=8, seed=3)
    fine("U_legnoTenero", [f_, cil("legaccio", (-0.03, 0, 0.14), (0.03, 0, 0.14), 0.15, 7, m["corteccia"])])
    f_ = cil("fascio", (-0.75, 0, 0.19), (0.75, 0, 0.19), 0.19, 8, m["paglia"]); bp.jitter(f_, 0.025, scale=6, seed=7)
    fine("U_paglia", [f_] + [cil("legaccio", (lx_ - 0.03, 0, 0.19), (lx_ + 0.03, 0, 0.19), 0.2, 8, m["palo"]) for lx_ in (-0.35, 0.35)])
    sa = scatola("sasso", (0, 0, 0.1), (0.26, 0.24, 0.2), m["pietra"]); bp.jitter(sa, 0.03, scale=5, seed=11)
    fine("U_pietra", [sa])
    # argilla: mucchio di terra argillosa
    c = bp.lathe("argilla", [(0.9, 0.0), (0.7, 0.3), (0.35, 0.55), (0.0, 0.62)], segs=16, cap_top=True)
    bp.jitter(c, 0.06, scale=3, seed=4); bp.set_mat(c, m["argilla"]); fine("M_argilla", [c])
    # attrezzo di cantiere: scala a pioli (appoggiata al muro durante pareti e tetto)
    p = [cil("montante", (0, -0.24, 0), (0, -0.24, 3.6), 0.045, 6, m["palo"]), cil("montante", (0, 0.24, 0), (0, 0.24, 3.6), 0.045, 6, m["palo"])]
    for k in range(1, 11):
        z = k * 0.33
        p.append(cil("piolo", (0, -0.27, z), (0, 0.27, z), 0.03, 5, m["palo"]))
    fine("A_scala", p)
    # ---- raccolto (piano campi visibili, passo 9) ----
    # covone di farro [Ipotesi] ~6 kg, di cui ~2,5 kg di grano. Fatto di NASTRI di steli (piani sottili a due facce, la pagina
    # li disegna DoubleSide): larghi e aperti alla base tagliata, stretti al legaccio, aperti di nuovo in cima con le spighe.
    # Così ha il profilo sfrangiato delle foto (covoni veri, richiesta utente) invece di un cono pieno.
    rng_c = random.Random(9)
    def covone(nome, seed, nastri=20):
        r_ = random.Random(seed); v, f = [], []
        livelli = ((0.0, 0.20, 0.055), (0.45, 0.055, 0.022), (0.93, 0.16, 0.05), (1.10, 0.22, 0.035))
        for k in range(nastri):
            dentro = k % 2 == 1  # un nastro su tre più interno: riempie il centro
            a = 2 * math.pi * k / nastri + r_.uniform(-0.15, 0.15)
            dx, dy, tx, ty = math.cos(a), math.sin(a), -math.sin(a), math.cos(a)
            i0 = len(v)
            for z, r, w in livelli:
                rr = r * (0.55 if dentro else 1.0) * r_.uniform(0.85, 1.15); zz = z + (r_.uniform(-0.06, 0.05) if z > 1.0 else (r_.uniform(0, 0.04) if z == 0 else 0))
                v += [(dx * rr - tx * w / 2, dy * rr - ty * w / 2, zz), (dx * rr + tx * w / 2, dy * rr + ty * w / 2, zz)]
            for q in range(len(livelli) - 1):
                f.append((i0 + 2 * q, i0 + 2 * q + 1, i0 + 2 * q + 3, i0 + 2 * q + 2))
        o = bp.mesh_obj(nome, v, f)
        # le spighe (sopra il legaccio, metà alta) prendono il materiale delle spighe, gli steli quello della paglia
        bp.set_mat(o, m["paglia"]); o.data.materials.append(m["spighe"])
        for pf in o.data.polygons:
            pf.material_index = 1 if pf.center.z > 0.7 else 0
        lg = bp.lathe("legaccio", [(0.065, 0.42), (0.065, 0.50)], segs=6, cap_bottom=False); bp.set_mat(lg, m["paglia"])
        return [o, lg]
    # pezzo da impilare sull'aia e sui carichi: covone steso lungo X, come gli altri pezzi lunghi
    parti = covone("covone", 21)
    for o in parti:
        o.rotation_euler = (0, math.pi / 2, 0); o.location = (-0.55, 0, 0.2)
    fine("U_covone", parti)
    # sul campo dopo la mietitura: bica A TENDA, due file di 3 covoni in piedi appoggiati a coppie con le spighe che si toccano
    # (si asciugano prima del trasporto). ~630 triangoli: si usa solo da vicino, oltre c'è S_bica_1.
    parti = []
    for i_, x in enumerate((-0.42, 0.0, 0.42)):
        for lato in (-1, 1):
            for o in covone("covone", 30 + i_ * 2 + (lato > 0)):
                o.rotation_euler = (lato * 0.30 + rng_c.uniform(-0.05, 0.05), rng_c.uniform(-0.08, 0.08), rng_c.uniform(-0.4, 0.4))
                o.location = (x + rng_c.uniform(-0.04, 0.04), lato * 0.30, 0)
                parti.append(o)
    fine("S_bica", parti)
    # la stessa bica da lontano: due falde di paglia a tenda, svasate in basso (~40 triangoli)
    parti = []
    for lato in (-1, 1):
        fa = bp.lathe("falda", [(0.30, 0.0), (0.12, 0.45), (0.24, 0.95), (0.10, 1.10)], segs=5, cap_bottom=False, cap_top=False)
        fa.scale = (2.2, 0.9, 1.0); fa.rotation_euler = (lato * 0.30, 0, 0); fa.location = (0, lato * 0.30, 0)
        bp.jitter(fa, 0.03, scale=6, seed=60 + lato); bp.set_mat(fa, m["spighe"]); parti.append(fa)
    fine("S_bica_1", parti)
    # aiata: covoni slegati e sparsi in cerchio sul pavimento dell'aia per la battitura (~300 kg di grano, strato ~30 cm).
    # La pagina la abbassa e la scurisce mentre si batte, la toglie spagliando.
    # profilo dal bordo esterno verso il centro (raggio che cala), così le normali guardano in su come negli altri mucchi
    c = bp.lathe("aiata", [(3.75, 0.0), (3.4, 0.24), (2.6, 0.31), (1.6, 0.30), (0.9, 0.22), (0.7, 0.0)], segs=40, cap_bottom=False)
    bp.jitter(c, 0.05, scale=7, seed=13, axis_mask=(0.3, 0.3, 1)); bp.set_mat(c, m["spighe"]); fine("M_aiata", [c])
    # pula separata dal vento: mucchio basso e chiaro, allungato sottovento (~100 kg)
    c = bp.lathe("pula", [(0.9, 0.0), (0.6, 0.16), (0.25, 0.27), (0.0, 0.30)], segs=12, cap_top=True)
    c.scale = (1.6, 1.0, 1.0); bp.jitter(c, 0.04, scale=3, seed=8); bp.set_mat(c, m["pula"]); fine("M_pula", [c])
    # grano trebbiato e vagliato sull'aia, mucchio unico che si scala (~500 kg)
    c = bp.lathe("grano", [(0.75, 0.0), (0.55, 0.18), (0.25, 0.36), (0.0, 0.42)], segs=14, cap_top=True)
    bp.jitter(c, 0.02, scale=4, seed=5); bp.set_mat(c, m["grano"]); fine("M_grano", [c])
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
        # ogni fase cotta con presenti solo le fasi già fatte: le parti coperte dopo (graticcio sotto l'intonaco,
        # travi e anello sotto la paglia) non vengono più nere proprio quando sono scoperte. Texture 256 px per fase.
        # una texture per FASE (i passi della fase la condividono: un'immagine sola nel file), poi divisione in passi
        fasi_o = dividi_per_fase(o, ident, per_passo=False)
        tex0 = bp.TEX; bp.TEX = 256
        for i, c in enumerate(fasi_o):
            for j, x in enumerate(fasi_o): x.hide_render = j > i
            bp.bake(c, c.name)
        for x in fasi_o: x.hide_render = False
        bp.TEX = tex0
        parti = []
        for c in fasi_o: parti += dividi_per_fase(c, ident)
        bpy.ops.object.select_all(action='DESELECT')
        for c in parti: c.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, "cantieri", ident + ".glb"), use_selection=True,
                                  export_format='GLB', export_yup=True, export_apply=True, export_attributes=False)
        print("CANTIERE", ident, [(c.name, bp.tri_count(c)) for c in parti], flush=True)
    if not solo or "mucchi" in solo:
        bp.reset()
        ms = mucchi()
        # i mucchi sono piccoli e si vedono solo da vicino nei cantieri: texture a 256 px bastano (un quarto della memoria)
        bp.TEX = 256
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

# ---------- alleggerimento per il telefono (come per gli alberi) ----------
# LOD0 sotto il budget del telefono (standard_scala.json "edificio": 2500) con un margine;
# LOD1 e LOD2 più leggeri di quelli degli oggetti: un villaggio ne mostra decine insieme.
TRI_MAX_LOD0 = 2300
# (triangoli obiettivo, pezzi più piccoli di questa diagonale in metri tolti prima della riduzione)
LOD_PIANO = ((300, 0.35), (110, 1.6))

_bake_originale = bp.bake
def _bake_edificio(o, ident):
    # il tetto ai triangoli va messo prima della cottura (le UV si fanno dopo la riduzione);
    # i cantieri no: la riduzione mescolerebbe l'attributo "fase" tra facce vicine
    if not ident.endswith("_cantiere") and not ident.startswith(("M_", "A_")) and bp.tri_count(o) > TRI_MAX_LOD0:
        d = o.modifiers.new("tetto", 'DECIMATE'); d.ratio = TRI_MAX_LOD0 / bp.tri_count(o)
        bp.apply_all(o)
    return _bake_originale(o, ident)
bp.bake = _bake_edificio

def _isole(bm):
    bm.faces.ensure_lookup_table()
    visti, out = set(), []
    for f0 in bm.faces:
        if f0.index in visti: continue
        isola, coda = [], [f0]; visti.add(f0.index)
        while coda:
            f = coda.pop(); isola.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in visti: visti.add(g.index); coda.append(g)
        vs = {v for f in isola for v in f.verts}
        lo = [min(v.co[i] for v in vs) for i in range(3)]; hi = [max(v.co[i] for v in vs) for i in range(3)]
        out.append((isola, lo, hi))
    return out

def togli_pezzi_piccoli(o, diag_min):
    """Toglie i pezzi staccati più piccoli di diag_min (pali, sassi, travicelli: da lontano non si vedono, ma
    ridurli insieme al resto obbliga il decimatore a mangiarsi il tetto) e quelli chiusi dentro un altro pezzo
    (buio interno, focolare, porta): con meno triangoli le pareti si assottigliano e da fuori comparirebbero scuri."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    isole = _isole(bm); via = []
    dentro = lambda a, b: all(b[1][i] - 0.05 <= a[1][i] and a[2][i] <= b[2][i] + 0.05 for i in range(3))
    for k, a in enumerate(isole):
        # i pali che toccano terra restano sempre: senza, il granaio su pali galleggerebbe a un metro da terra
        palo = a[1][2] < 0.05 and a[2][2] - a[1][2] > 0.5
        piccolo = math.dist(a[1], a[2]) < diag_min and not palo
        chiuso = any(j != k and len(b[0]) > len(a[0]) and dentro(a, b) for j, b in enumerate(isole))
        if piccolo or chiuso: via.extend(a[0])
    if len(via) < len(bm.faces):
        bmesh.ops.delete(bm, geom=via, context='FACES')
    bm.to_mesh(o.data); bm.free()

def guscio(c, sorgente):
    """LOD lontano delle capanne: l'involucro esterno (tetto + pareti) con la texture copiata dal modello pieno.
    Il decimatore da solo, a 100 triangoli, apre buchi nel tetto di paglia."""
    bm = bmesh.new(); bm.from_mesh(c.data)
    ris = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    tieni = set(ris["geom"])
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in tieni], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # la base del guscio sta a terra e non si vede: via le facce rivolte in basso
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.9], context='FACES')
    # texture: ogni faccia prende un solo punto della texture cotta, quello della faccia più vicina del modello
    # pieno (paglia sul tetto, graticcio sulle pareti). Copiare le UV per interpolazione attraversa le cuciture.
    from mathutils.bvhtree import BVHTree
    sb = bmesh.new(); sb.from_mesh(sorgente.data); sb.faces.ensure_lookup_table()
    suv = sb.loops.layers.uv.active; albero = BVHTree.FromBMesh(sb)
    uv = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    img = next(n.image for m in sorgente.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.name.endswith("_col"))
    W, H = img.size; px = img.pixels[:]
    def luce(u):
        x = min(W - 1, max(0, int(u.x * W))); y = min(H - 1, max(0, int(u.y * H))); k = (y * W + x) * 4
        return px[k] + px[k + 1] + px[k + 2]
    for f in bm.faces:
        cen = f.calc_center_median()
        prove = []
        for q in [cen] + [cen.lerp(v.co, 0.6) for v in f.verts]:
            _, _, idx, _ = albero.find_nearest(q)
            sf = sb.faces[idx]
            u = sum((l[suv].uv for l in sf.loops), Vector((0, 0))) / len(sf.loops)
            prove.append((luce(u), u))
        # luminosità mediana: scarta la trave scura o l'angolo in ombra capitati per caso
        u = sorted(prove, key=lambda t: t[0])[len(prove) // 2][1]
        for l in f.loops: l[uv].uv = u
        f.smooth = True
    sb.free()
    bm.to_mesh(c.data); bm.free()

def _lod_edificio(o, ident):
    o.name = ident + "_LOD0"
    lods = [o]
    for i, (obiettivo, diag) in enumerate(LOD_PIANO, start=1):
        c = o.copy(); c.data = o.data.copy(); bp.link(c); c.name = f"{ident}_LOD{i}"
        togli_pezzi_piccoli(c, diag)
        r = min(1.0, obiettivo / max(bp.tri_count(c), 1))
        if r < 0.99:
            mod = c.modifiers.new("dec", 'DECIMATE'); mod.ratio = r
            bp.apply_all(c)
        if i == 2 and ident.startswith("capanna"):
            guscio(c, o)
        # tolti i sassi e ridotto il resto, la base può alzarsi di qualche cm: ogni livello poggia a terra come il pieno
        zmin = min(v.co.z for v in c.data.vertices)
        for v in c.data.vertices: v.co.z -= zmin
        lods.append(c)
    return lods
bp.make_lods = _lod_edificio

if __name__ == "__main__":
    if os.environ.get("CANTIERI"):
        costruisci_cantieri(bp.OUT, set(sys.argv[2:]))
    else:
        bp.OBJECTS = OBJECTS
        bp.qa = qa_edificio
        bp.main()
