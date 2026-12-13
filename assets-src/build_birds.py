"""Uccelli da cortile e di palude con lo scheletro condiviso UCCELLO_BASE.

Uso:  python build_birds.py <cartella_uscita> [specie ...]
Stessa uscita di build_animals.py (animals/<id>.glb, .json, icons/<id>.png) e stessi controlli.
Clip: fermo, passo, beccare, ali. Nell'età regia il pollo è raro e rituale: questi modelli servono
soprattutto alle ere successive (catalogo: cibo comune dal IV sec. a.C.).
"""
import bpy, math, os, sys, json
from mathutils import Vector, Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_props as bp
import build_animals as ba
from build_props import material, metaball_mesh, paint_region, tube, join, tri_count, apply_all

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/animals"
ONLY = set(sys.argv[2:])
bp.OUT = OUT; ba.OUT = OUT
deg = math.radians

# anca: altezza dell'anca da terra; corpo: lunghezza, altezza, larghezza; collo: lunghezza e gradi sull'orizzontale;
# testa: raggio; becco: lunghezza e larghezza; coda: lunghezza e gradi sopra l'orizzontale
SPECIE = {
    "gallina": dict(anca=0.15, corpo=(0.3, 0.2, 0.17), collo=(0.11, 72), testa=0.034, becco=(0.025, 0.012), coda=(0.11, 45),
                    piume=((0.45, 0.28, 0.14), (0.66, 0.45, 0.25)), zampe=(0.72, 0.6, 0.28), becco_col=(0.78, 0.66, 0.36),
                    cresta=0.5, bargigli=0.5),
    "gallo": dict(anca=0.19, corpo=(0.34, 0.22, 0.18), collo=(0.14, 76), testa=0.038, becco=(0.028, 0.013), coda=(0.26, 60),
                  piume=((0.5, 0.2, 0.08), (0.72, 0.38, 0.12)), zampe=(0.72, 0.6, 0.28), becco_col=(0.78, 0.66, 0.36),
                  cresta=1.0, bargigli=1.0, falcate=True, coda_col=((0.04, 0.08, 0.06), (0.1, 0.2, 0.14))),
    "oca": dict(anca=0.15, corpo=(0.46, 0.26, 0.26), collo=(0.3, 66), testa=0.045, becco=(0.06, 0.022), coda=(0.08, 20),
                piume=((0.62, 0.6, 0.56), (0.85, 0.83, 0.78)), zampe=(0.88, 0.5, 0.18), becco_col=(0.9, 0.52, 0.16)),
    "anatra": dict(anca=0.08, corpo=(0.34, 0.16, 0.18), collo=(0.12, 50), testa=0.036, becco=(0.05, 0.02), coda=(0.06, 25),
                   piume=((0.36, 0.3, 0.24), (0.55, 0.48, 0.4)), zampe=(0.9, 0.52, 0.16), becco_col=(0.82, 0.74, 0.22),
                   testa_col=((0.03, 0.16, 0.08), (0.08, 0.3, 0.15)), becco_piatto=True),
}

OSSA = [
    ("radice", None, None, None),
    ("bacino", "dietro", "davanti", "radice"),
    ("collo", "collo0", "collo1", "bacino"), ("testa", "collo1", "punta", "collo"),
    ("coda1", "coda0", "coda1", "bacino"),
    ("ala_sx", "spalla_sx", "aletta_sx", "bacino"), ("ala_dx", "spalla_dx", "aletta_dx", "bacino"),
] + [(f"zampa_{l}_{i}", f"zampa_{l}_{i - 1}", f"zampa_{l}_{i}", (f"zampa_{l}_{i - 1}" if i > 1 else "bacino"))
     for l in ("sx", "dx") for i in (1, 2, 3)]

def scheletro(sp):
    L, Dh, W = sp["corpo"]; a = sp["anca"]
    zc = a + Dh * 0.38
    p = {"dietro": Vector((-L * 0.45, 0, zc)), "davanti": Vector((L * 0.4, 0, zc + Dh * 0.08))}
    p["collo0"] = Vector((L * 0.32, 0, zc + Dh * 0.22))
    nl, na = sp["collo"]
    p["collo1"] = p["collo0"] + Vector((math.cos(deg(na)) * nl, 0, math.sin(deg(na)) * nl))
    p["punta"] = p["collo1"] + Vector((sp["testa"] * 1.1 + sp["becco"][0], 0, -sp["testa"] * 0.25))
    cl, ca = sp["coda"]
    p["coda0"] = Vector((-L * 0.42, 0, zc + Dh * 0.15))
    p["coda1"] = p["coda0"] + Vector((-math.cos(deg(ca)) * cl, 0, math.sin(deg(ca)) * cl))
    for l, s in (("sx", 1), ("dx", -1)):
        # cerniera dell'ala in alto sul dorso: l'ala chiusa pende sotto e, ruotando, si apre verso fuori
        p[f"spalla_{l}"] = Vector((L * 0.25, s * W * 0.3, zc + Dh * 0.42))
        p[f"aletta_{l}"] = Vector((-L * 0.4, s * W * 0.34, zc + Dh * 0.3))
        y = s * W * 0.28
        p[f"zampa_{l}_0"] = Vector((-L * 0.02, y, a + Dh * 0.1))
        p[f"zampa_{l}_1"] = Vector((-L * 0.06, y, a * 0.45))
        p[f"zampa_{l}_2"] = Vector((-L * 0.02, y, 0.006))
        p[f"zampa_{l}_3"] = Vector((L * 0.02 + a * 0.35, y, 0.004))
    return p

def corpo(sp, p):
    L, Dh, W = sp["corpo"]
    cap = ba.capsula
    e = []
    zc = p["dietro"].z
    e.append({"co": (0, 0, zc), "r": Dh * 0.55, "type": 'ELLIPSOID', "size": (L / Dh * 0.95, W / Dh, 1.0)})
    e.append({"co": tuple(p["davanti"] + Vector((-L * 0.05, 0, 0))), "r": Dh * 0.45, "type": 'ELLIPSOID', "size": (1.0, W / Dh * 1.05, 1.0)})  # petto
    nr = sp["testa"] * (0.55 if sp["collo"][0] > 0.2 else 0.75)
    e.append(cap(p["collo0"], p["collo1"], nr))
    e.append({"co": tuple(p["collo1"] + Vector((sp["testa"] * 0.3, 0, 0))), "r": sp["testa"], "type": 'ELLIPSOID', "size": (1.2, 0.85, 0.95)})
    # coda: ventaglio piatto
    e.append({"co": tuple((p["coda0"] + p["coda1"]) / 2), "r": sp["coda"][0] * 0.6, "type": 'ELLIPSOID', "size": (1.0, 0.55, 0.25),
              "rot": tuple(Vector((1, 0, 0)).rotation_difference(p["coda0"] - p["coda1"]).to_euler())})
    if sp.get("falcate"):  # penne falcate del gallo: archi che ricadono
        for k, dy in enumerate((-0.02, 0.0, 0.02)):
            a = p["coda0"]; b = p["coda1"] + Vector((0.0, dy, 0.02 * k)); c = b + Vector((-0.08, dy, -0.14))
            e.append(cap(a, b, 0.012)); e.append(cap(b, c, 0.01))
    # ali chiuse sui fianchi
    for l, s in (("sx", 1), ("dx", -1)):
        a, b = p[f"spalla_{l}"], p[f"aletta_{l}"]
        a = Vector((a.x, s * W * 0.42, zc + Dh * 0.22)); b = Vector((b.x, s * W * 0.48, zc + Dh * 0.05))  # ala chiusa sul fianco
        e.append({"co": tuple((a + b) / 2 + Vector((0, 0, -Dh * 0.12))), "r": (a - b).length * 0.55, "type": 'ELLIPSOID', "size": (1.0, 0.22, 0.45),
                  "rot": tuple(Vector((1, 0, 0)).rotation_difference(a - b).to_euler())})
        # zampe: coscia piumata, stinco sottile, dita
        q = [p[f"zampa_{l}_{i}"] for i in range(4)]
        e.append(cap(q[0], q[1], Dh * 0.13))
        e.append(cap(q[1], q[2], 0.011 if L < 0.4 else 0.013))
        for ang in (-35, 0, 35):
            d = Vector((math.cos(deg(ang)), math.sin(deg(ang)), 0)) * (q[3] - q[2]).length
            e.append(cap(q[2], q[2] + d, 0.007 if not sp.get("becco_piatto") and sp["corpo"][0] < 0.4 else 0.009))
        if sp.get("becco_piatto") or sp["corpo"][0] > 0.4:  # palmate: membrana tra le dita
            e.append({"co": tuple(q[2] + Vector((0.025, 0, 0.003))), "r": 0.035, "type": 'ELLIPSOID', "size": (0.8, 0.8, 0.12)})
    # cresta e bargigli
    h = p["collo1"]; t = sp["testa"]
    if sp.get("cresta"):
        k = sp["cresta"]
        for i in range(4):
            e.append({"co": tuple(h + Vector((t * (0.5 - 0.35 * i), 0, t * (0.95 + 0.25 * k * (1 - abs(i - 1.5) / 2))))), "r": t * 0.45 * (0.6 + 0.4 * k),
                      "type": 'ELLIPSOID', "size": (0.6, 0.25, 1.0)})
    if sp.get("bargigli"):
        e.append({"co": tuple(h + Vector((t * 0.75, 0, -t * 0.9))), "r": t * 0.45 * (0.6 + 0.4 * sp["bargigli"]), "type": 'ELLIPSOID', "size": (0.5, 0.45, 1.0)})
    for el in e: el["r"] *= 1.15
    o = metaball_mesh("corpo", e, res=max(0.004, p["collo1"].z * 0.012), threshold=0.25)
    return o

def becco(sp, p):
    h = p["collo1"]; t = sp["testa"]; bl, bw = sp["becco"]
    a = h + Vector((t * 0.95, 0, -t * 0.15)); b = a + Vector((bl, 0, -bl * (0.15 if sp.get("becco_piatto") else 0.35)))
    o = tube("becco", [tuple(a), tuple((a + b) / 2), tuple(b)], bw * 0.6, bw * 0.15)
    if sp.get("becco_piatto"):  # becco d'anatra: più largo e più basso
        c = (a + b) / 2
        for v in o.data.vertices:
            v.co.y = c.y + (v.co.y - c.y) * 1.6; v.co.z = c.z + (v.co.z - c.z) * 0.6
    return ba.gruppo(o, "_testa")

def occhi(sp, p, o):
    """occhi scuri e lucidi appoggiati sulla superficie della testa (punto più vicino della pelle)"""
    h = p["collo1"]; t = sp["testa"]; out = []
    for s_ in (1, -1):
        ok, pt, nrm, _ = o.closest_point_on_mesh(h + Vector((t * 0.6, s_ * t * 2.5, t * 0.3)))
        c = pt - nrm * t * 0.06
        e = ba.ellissoide("occhio", c, (t * 0.17, t * 0.12, t * 0.17))
        out.append(ba.gruppo(e, "_testa"))
    return out

def materiali(sp, o, p, rig):
    pi = material("piume", *sp["piume"], scale=16, detail=8, rough=0.9, bump_strength=0.5)
    za = material("zampe", tuple(c * 0.8 for c in sp["zampe"]), sp["zampe"], scale=12, rough=0.6, bump_strength=0.2)
    ro = material("cresta", (0.6, 0.08, 0.06), (0.8, 0.16, 0.1), scale=10, rough=0.5, bump_strength=0.3)
    co = material("coda", *(sp.get("coda_col") or sp["piume"]), scale=16, rough=0.5, bump_strength=0.3)
    te = material("testa", *(sp.get("testa_col") or sp["piume"]), scale=14, rough=0.6, bump_strength=0.3)
    h = p["collo1"]; t = sp["testa"]; a = sp["anca"]
    def f(c):
        if c.z < a * 0.55: return 1
        rel = c - h
        if (sp.get("cresta") and rel.z > t * 0.75 and rel.length < t * 2.2) or (sp.get("bargigli") and rel.z < -t * 0.55 and rel.x > t * 0.3 and rel.length < t * 1.6): return 2
        if sp.get("falcate") and c.x < p["coda0"].x + 0.02: return 3
        if sp.get("testa_col") and rel.length < t * 1.4: return 4
        return 0
    paint_region(o, [pi, za, ro, co, te], f)
    bp.set_mat(rig, material("becco", tuple(c * 0.8 for c in sp["becco_col"]), sp["becco_col"], scale=10, rough=0.4, bump_strength=0.1))

def pesi_ali(mesh, p, sp):
    """le ali chiuse aderiscono al fianco e il calore le dà al bacino: le assegno all'osso dell'ala per posizione"""
    L, Dh, W = sp["corpo"]
    vg = mesh.vertex_groups
    n = 0
    for v in mesh.data.vertices:
        for l, s in (("sx", 1), ("dx", -1)):
            a, b = p[f"spalla_{l}"], p[f"aletta_{l}"]
            if s * v.co.y < W * 0.36 or not (b.x - 0.02 <= v.co.x <= a.x + 0.02) or v.co.z < p["dietro"].z - Dh * 0.3:
                continue
            w = min(1.0, (s * v.co.y - W * 0.36) / (W * 0.1))  # sfumato verso il corpo
            for g in list(v.groups):
                vg[g.group].add([v.index], g.weight * (1 - w), 'REPLACE')
            vg[f"ala_{l}"].add([v.index], w, 'ADD')
            n += 1
    return n

def animazioni(arm, sp):
    acts = []
    clip = ba.clip
    def fermo(t):
        s = math.sin(2 * math.pi * t)
        return {"collo": (3 * s, 10 * math.sin(2 * math.pi * t * 2 + 0.3), 0), "testa": (0, 15 * math.sin(2 * math.pi * t * 3), 0), "coda1": (2 * s, 0, 0)}
    acts.append(clip(arm, "fermo", 48, fermo))
    def passo(t):
        d = {}
        for l, ph in (("sx", 0.0), ("dx", 0.5)):
            u = (t + ph) % 1.0
            sw = math.sin(2 * math.pi * u)
            su = max(0.0, math.sin(2 * math.pi * u + math.pi / 2)) if u < 0.5 else 0.0
            d[f"zampa_{l}_1"] = (-sw * 22, 0, 0)
            d[f"zampa_{l}_2"] = (su * 35, 0, 0)
            d[f"zampa_{l}_3"] = (-su * 30, 0, 0)
        # testa che va avanti e indietro a ogni passo (gallinacei); ondeggio per oche e anatre
        k = math.sin(4 * math.pi * t)
        d["collo"] = (-6 * k, 0, 0)
        d["testa"] = (6 * k, 0, 0)
        d["bacino"] = (0, 0, 5 * math.sin(2 * math.pi * t))
        d["sobbalzo"] = 0.006 * abs(math.sin(2 * math.pi * t))
        return d
    acts.append(clip(arm, "passo", 16, passo))
    def beccare(t):
        k = max(0.0, math.sin(2 * math.pi * t * 2)) ** 3
        return {"bacino": (18, 0, 0), "collo": (45 + 15 * k, 0, 0), "testa": (25 + 20 * k, 0, 0), "coda1": (-10, 0, 0),
                "zampa_sx_1": (-18, 0, 0), "zampa_dx_1": (-18, 0, 0)}
    acts.append(clip(arm, "beccare", 24, beccare))
    def ali(t):
        k = 0.5 + 0.5 * math.sin(2 * math.pi * t)
        return {"ala_sx": (0, 0, 40 + 80 * k), "ala_dx": (0, 0, -(40 + 80 * k)), "collo": (-10, 0, 0), "coda1": (-8 * k, 0, 0),
                "sobbalzo": 0.01 * k}
    acts.append(clip(arm, "ali", 10, ali))
    return acts

def costruisci(ident):
    sp = SPECIE[ident]
    bp.reset()
    p = scheletro(sp)
    o = corpo(sp, p)
    rig = becco(sp, p)
    materiali(sp, o, p, rig)
    eyes = occhi(sp, p, o)
    occhio = material("occhio", (0.03, 0.02, 0.015), (0.09, 0.06, 0.04), scale=4, rough=0.15, bump_strength=0.0)
    for x in eyes: bp.set_mat(x, occhio)
    o = join([o, rig] + eyes, ident)
    if tri_count(o) > 2400:
        d = o.modifiers.new("cap", 'DECIMATE'); d.ratio = 2400 / tri_count(o); apply_all(o)
    bp.bake(o, ident)
    arm = ba.crea_armatura(p, OSSA, "UCCELLO_BASE")
    lods = bp.make_lods(o, ident)
    vuoti = [ba.lega(lods[0], arm, {})]
    print("vertici delle ali:", pesi_ali(lods[0], p, sp))
    vuoti += [ba.trasferisci(lods[0], l, arm) for l in lods[1:]]
    acts = animazioni(arm, sp)
    ba.esporta(arm, lods, ident, acts)
    for tr in arm.animation_data.nla_tracks: tr.mute = True
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion(); pb.location = Vector()
    arm.rotation_euler.z = math.radians(-60)  # tre quarti davanti
    bpy.context.view_layer.update()
    bp.icon(lods, ident)
    L = p["zampa_sx_0"].z
    meta = {"id": ident, "scheletro": "UCCELLO_BASE", "altezza_garrese_m": round(p["collo1"].z + sp["testa"], 3),
            "clip": {"fermo": {"durata_s": 2}, "beccare": {"durata_s": 1}, "ali": {"durata_s": 10 / ba.FPS},
                     "passo": {"durata_s": 16 / ba.FPS, "velocita_ms": round(2 * L * math.sin(deg(22)) / (16 / ba.FPS), 3)}},
            "triangoli_lod": [tri_count(l) for l in lods]}
    meta["qa"] = ba.qa(ident, lods, vuoti, acts, ("ali", "beccare", "fermo", "passo"))
    meta["stato"] = "BLOCCATO_QA" if any(c["esito"] == "FAIL" for c in meta["qa"]) else "IN_REVISIONE"
    meta["versione"] = os.environ.get("VERSIONE_ASSET", "0.1.0"); meta["approvazione"] = None
    json.dump(meta, open(os.path.join(OUT, "animals", ident + ".json"), "w"), ensure_ascii=False, indent=1)
    print("FATTO", ident, [tri_count(l) for l in lods], "vertici senza osso:", vuoti, flush=True)

if __name__ == "__main__":
    for ident in SPECIE:
        if ONLY and ident not in ONLY: continue
        costruisci(ident)
