"""Animali con scheletro e animazioni, costruiti con Blender senza schermo.

Uso:  python build_animals.py <cartella_uscita> [specie ...]
Per ogni specie produce:
  animals/<id>.glb  mesh con tre livelli di dettaglio legati allo stesso scheletro, e le clip
                    fermo, passo, trotto, pascolo (sul posto: lo spostamento lo fa il gioco)
  icons/<id>.png    icona 256x256
Scheletro QUADRUPEDE_BASE: stessi nomi e stessa gerarchia per tutte le specie, proporzioni diverse.
Le clip ruotano solo le ossa (più un piccolo sobbalzo del bacino): valgono per ogni specie dello scheletro.
Misure e aspetto: vedi standard_scala.json (affidabilità indicata per ogni specie).
"""
import bpy, math, os, sys, json
from mathutils import Vector, Quaternion, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_props as bp
from build_props import material, metaball_mesh, paint_region, tube, link, join, tri_count, apply_all

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/animals"
ONLY = set(sys.argv[2:])
bp.OUT = OUT
FPS = 24

# ---------- specie ----------
# H altezza al garrese, B distanza spalla-anca, D altezza del tronco, W larghezza, collo (lunghezza, gradi sull'orizzontale),
# testa (lunghezza, altezza), coda (lunghezza, gradi sotto l'orizzontale), orecchie (lunghezza, gradi: 90 dritte, 0 di lato, <0 pendenti)
SPECIE = {
    "pecora": dict(H=0.66, B=0.5, D=0.4, W=0.36, collo=(0.24, 45), testa=(0.24, 0.13), coda=(0.26, 78), orecchie=(0.11, -15),
                   zampe=0.032, piede="zoccolo", pelo=((0.62, 0.57, 0.48), (0.86, 0.82, 0.72)), scuro=((0.12, 0.09, 0.08), (0.26, 0.2, 0.17)),
                   vello=1.0, muso_scuro=True),
    "capra": dict(H=0.66, B=0.52, D=0.36, W=0.28, collo=(0.26, 50), testa=(0.24, 0.12), coda=(0.1, -30), orecchie=(0.12, 0),
                  zampe=0.03, piede="zoccolo", pelo=((0.25, 0.17, 0.11), (0.48, 0.36, 0.25)), scuro=((0.08, 0.06, 0.05), (0.2, 0.15, 0.12)),
                  corna="capra", barba=True),
    "maiale": dict(H=0.6, B=0.56, D=0.44, W=0.36, collo=(0.12, 12), testa=(0.34, 0.2), coda=(0.12, 40), orecchie=(0.1, 60),
                   zampe=0.04, piede="zoccolo", pelo=((0.42, 0.33, 0.29), (0.6, 0.48, 0.42)), scuro=((0.2, 0.15, 0.13), (0.34, 0.26, 0.22)),
                   grugno=True, muso_giu=0.2, dettaglio=True, disco=True, liscio=True),
    "bue": dict(H=1.3, B=0.98, D=0.74, W=0.58, collo=(0.38, 18), testa=(0.5, 0.26), coda=(0.68, 85), orecchie=(0.16, 5),
                zampe=0.075, piede="zoccolo", pelo=((0.46, 0.34, 0.24), (0.66, 0.53, 0.4)), scuro=((0.16, 0.12, 0.1), (0.3, 0.24, 0.2)),
                corna="bue", giogaia=True, ciuffo=True, dettaglio=True, muso_chiaro=True, liscio=True),
    "cane": dict(H=0.5, B=0.36, D=0.28, W=0.2, collo=(0.2, 40), testa=(0.24, 0.12), coda=(0.22, 20), orecchie=(0.08, 80),
                 zampe=0.03, piede="zampa", pelo=((0.42, 0.3, 0.18), (0.66, 0.52, 0.36)), scuro=((0.1, 0.08, 0.07), (0.24, 0.18, 0.14)),
                 muso_lungo=True, muso_giu=0.3),
    "cervo": dict(H=1.15, B=0.82, D=0.48, W=0.34, collo=(0.52, 58), testa=(0.42, 0.18), coda=(0.12, 40), orecchie=(0.17, 30),
                  zampe=0.04, piede="zoccolo", pelo=((0.38, 0.22, 0.12), (0.58, 0.38, 0.22)), scuro=((0.12, 0.09, 0.07), (0.28, 0.2, 0.14)),
                  palchi=True, specchio=True),
    "cinghiale": dict(H=0.82, B=0.72, D=0.56, W=0.4, collo=(0.12, 5), testa=(0.46, 0.26), coda=(0.22, 80), orecchie=(0.11, 65),
                      zampe=0.045, piede="zoccolo", pelo=((0.12, 0.1, 0.08), (0.3, 0.25, 0.2)), scuro=((0.06, 0.05, 0.04), (0.16, 0.13, 0.1)),
                      grugno=True, zanne=True, cresta=0.07, petto=1.3, muso_giu=0.3),
    "lupo": dict(H=0.72, B=0.64, D=0.36, W=0.26, collo=(0.25, 32), testa=(0.3, 0.15), coda=(0.42, 60), orecchie=(0.1, 80),
                 zampe=0.035, piede="zampa", pelo=((0.36, 0.32, 0.27), (0.62, 0.57, 0.5)), scuro=((0.14, 0.12, 0.1), (0.3, 0.27, 0.23)),
                 muso_lungo=True, coda_folta=True, petto=1.1, muso_giu=0.3),
    # aggiunti su richiesta (non ★ nel catalogo): equini e selvaggina
    "cavallo": dict(H=1.32, B=0.9, D=0.62, W=0.42, collo=(0.6, 52), testa=(0.55, 0.22), coda=(0.7, 72), orecchie=(0.13, 75),
                    zampe=0.05, piede="zoccolo", pelo=((0.32, 0.19, 0.11), (0.5, 0.32, 0.19)), scuro=((0.07, 0.05, 0.04), (0.17, 0.12, 0.09)),
                    muso_giu=0.85, coda_folta=True, criniera=0.06, dettaglio=True, ciuffo_fronte=True, coda_scura=True),
    "asino": dict(H=1.02, B=0.7, D=0.5, W=0.34, collo=(0.42, 45), testa=(0.46, 0.2), coda=(0.5, 82), orecchie=(0.26, 72),
                  zampe=0.042, piede="zoccolo", pelo=((0.4, 0.37, 0.34), (0.58, 0.55, 0.5)), scuro=((0.12, 0.1, 0.09), (0.26, 0.23, 0.2)),
                  muso_giu=0.75, ciuffo=True, criniera=0.035, muso_chiaro=True, dettaglio=True, riga=True, ventre_chiaro=True),
    "capriolo": dict(H=0.72, B=0.55, D=0.34, W=0.22, collo=(0.36, 62), testa=(0.24, 0.11), coda=(0.05, 30), orecchie=(0.12, 40),
                     zampe=0.026, piede="zoccolo", pelo=((0.42, 0.28, 0.16), (0.6, 0.43, 0.27)), scuro=((0.1, 0.08, 0.06), (0.24, 0.18, 0.13)),
                     palchi="capriolo", specchio=True),
    "lepre": dict(H=0.3, B=0.26, D=0.2, W=0.14, collo=(0.06, 40), testa=(0.12, 0.085), coda=(0.05, -40), orecchie=(0.13, 78),
                  zampe=0.016, piede="zampa", pelo=((0.42, 0.33, 0.22), (0.62, 0.52, 0.38)), scuro=((0.12, 0.1, 0.08), (0.28, 0.22, 0.16)),
                  muso_giu=0.3, salta=True),
    "volpe": dict(H=0.38, B=0.38, D=0.2, W=0.14, collo=(0.13, 35), testa=(0.18, 0.09), coda=(0.4, 45), orecchie=(0.08, 80),
                  zampe=0.016, piede="zampa", pelo=((0.58, 0.28, 0.1), (0.78, 0.45, 0.2)), scuro=((0.08, 0.06, 0.05), (0.2, 0.14, 0.1)),
                  muso_lungo=True, coda_folta=True, muso_giu=0.25),
    "orso": dict(H=1.0, B=0.78, D=0.68, W=0.6, collo=(0.22, 15), testa=(0.38, 0.27), coda=(0.08, 60), orecchie=(0.07, 85),
                 zampe=0.09, piede="zampa", pelo=((0.2, 0.13, 0.08), (0.36, 0.25, 0.16)), scuro=((0.08, 0.06, 0.04), (0.18, 0.13, 0.09)),
                 petto=1.15, cresta=0.1, muso_giu=0.35),
}

def deg(a): return math.radians(a)

# ---------- scheletro ----------

def scheletro(sp):
    """Posizioni delle articolazioni (metri, X avanti, Y sinistra, Z su), comuni a tutte le specie."""
    H, B, D, W = sp["H"], sp["B"], sp["D"], sp["W"]
    top = H; zc = top - D * 0.5  # asse del tronco
    xs, xh = B / 2, -B / 2  # spalla, anca
    p = {}
    p["bacino"] = Vector((xh, 0, zc)); p["torace"] = Vector((xs, 0, zc + D * 0.05))
    p["schiena"] = Vector((0, 0, zc + D * 0.02))
    nl, na = sp["collo"]
    p["collo"] = p["torace"] + Vector((D * 0.15, 0, D * 0.1))
    p["testa"] = p["collo"] + Vector((math.cos(deg(na)) * nl, 0, math.sin(deg(na)) * nl))
    hl, _ = sp["testa"]
    inc = sp.get("muso_giu", 0.5)  # quanto punta in basso il muso
    p["muso"] = p["testa"] + Vector((hl * 0.85, 0, -hl * inc))
    tl, ta = sp["coda"]
    p["coda1"] = p["bacino"] + Vector((-D * 0.5, 0, D * 0.22))
    p["coda2"] = p["coda1"] + Vector((-math.cos(deg(ta)) * tl * 0.5, 0, -math.sin(deg(ta)) * tl * 0.5))
    p["coda3"] = p["coda2"] + Vector((-math.cos(deg(ta)) * tl * 0.5, 0, -math.sin(deg(ta)) * tl * 0.5))
    zl = zc - D * 0.15  # attacco delle zampe dentro il tronco
    for lato, y in (("sx", W * 0.32), ("dx", -W * 0.32)):
        # anteriore: spalla, gomito, carpo, piede
        a = Vector((xs + D * 0.05, y, zl))
        p[f"ant_{lato}_0"] = a
        p[f"ant_{lato}_1"] = Vector((xs - D * 0.02, y, zl * 0.56))
        p[f"ant_{lato}_2"] = Vector((xs + D * 0.0, y, zl * 0.22))
        p[f"ant_{lato}_3"] = Vector((xs + D * 0.04, y, 0.0))
        # posteriore: anca, ginocchio, garretto, piede
        h = Vector((xh - D * 0.02, y, zl + D * 0.05))
        p[f"post_{lato}_0"] = h
        p[f"post_{lato}_1"] = Vector((xh + D * 0.12, y, zl * 0.6))
        p[f"post_{lato}_2"] = Vector((xh - D * 0.12, y, zl * 0.3))
        p[f"post_{lato}_3"] = Vector((xh - D * 0.08, y, 0.0))
        if sp.get("salta"):  # lepre: zampe posteriori lunghe e ripiegate, garretto a terra, piede lungo in avanti
            p[f"post_{lato}_1"] = Vector((xh + D * 0.35, y, zl * 0.5))
            p[f"post_{lato}_2"] = Vector((xh - D * 0.4, y, 0.03))
            p[f"post_{lato}_3"] = Vector((xh - D * 0.4 + B * 0.42, y, 0.0))
    return p

OSSA = [  # nome, testa, coda, genitore
    ("radice", None, None, None),
    ("bacino", "bacino", "schiena", "radice"), ("torace", "schiena", "torace", "bacino"),
    ("collo", "collo", "testa", "torace"), ("testa", "testa", "muso", "collo"),
    ("coda1", "coda1", "coda2", "bacino"), ("coda2", "coda2", "coda3", "coda1"),
] + [(f"{g}_{l}_{i}", f"{g}_{l}_{i - 1}", f"{g}_{l}_{i}", (f"{g}_{l}_{i - 1}" if i > 1 else ("torace" if g == "ant" else "bacino")))
     for g in ("ant", "post") for l in ("sx", "dx") for i in (1, 2, 3)]

def crea_armatura(p, ossa=None, nome="QUADRUPEDE_BASE"):
    arm = bpy.data.armatures.new(nome)
    ob = link(bpy.data.objects.new("scheletro", arm))
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    for n, h, t, par in (ossa or OSSA):
        b = eb.new(n)
        if n == "radice":
            b.head = Vector((0, 0, 0)); b.tail = Vector((0, 0, 0.2))
        else:
            b.head = p[h]; b.tail = p[t]
        # rollio scelto in modo che l'asse X locale stia sul lato (così le rotazioni sono "avanti/indietro")
        b.align_roll(Vector((0, 1, 0)))
        if par:
            b.parent = eb[par]
            b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob

# ---------- corpo ----------

def capsula(a, b, r):
    """metaball a capsula da a a b"""
    d = b - a
    rot = Vector((1, 0, 0)).rotation_difference(d.normalized()).to_euler()
    return {"co": tuple((a + b) / 2), "r": r, "type": 'CAPSULE', "size": (d.length / 2, 1, 1), "rot": tuple(rot)}

def corpo(sp, p):
    D, W = sp["D"], sp["W"]
    pet = sp.get("petto", 1.0)
    vel = sp.get("vello", 0.0)
    e = []
    zc = p["bacino"].z
    # tronco: groppa, ventre, petto
    e.append({"co": tuple((p["bacino"] + p["torace"]) / 2), "r": D * 0.5, "type": 'ELLIPSOID',
              "size": ((p["torace"].x - p["bacino"].x) / D + 0.85, W / D * 1.05 + vel * 0.15, 1.0 + vel * 0.1)})
    e.append({"co": tuple(p["torace"] + Vector((0, 0, D * 0.03))), "r": D * 0.5 * pet, "type": 'ELLIPSOID', "size": (0.9, W / D * 1.1, 1.05)})
    e.append({"co": tuple(p["bacino"] + Vector((0, 0, 0))), "r": D * 0.47, "type": 'ELLIPSOID', "size": (0.95, W / D * 1.1 + vel * 0.1, 1.0)})
    if sp.get("cresta"):  # garrese alto (cinghiale, maiale antico): dentro il tronco, non sopra
        e.append({"co": tuple(p["torace"] + Vector((-D * 0.1, 0, D * 0.2))), "r": D * 0.38, "type": 'ELLIPSOID', "size": (1.3, 0.7, 1.0)})
    # collo e testa
    nr = D * (0.28 if sp["collo"][0] < D * 0.5 else 0.2)
    e.append(capsula(p["torace"] + Vector((D * 0.05, 0, 0)), p["testa"], nr))
    hl, hh = sp["testa"]
    dirh = (p["muso"] - p["testa"]).normalized()
    e.append({"co": tuple(p["testa"] + dirh * hl * 0.12), "r": hh * 0.85, "type": 'ELLIPSOID', "size": (1.2, 0.85, 1.0)})
    mr = hh * (0.36 if sp.get("muso_lungo") else 0.5)
    e.append(capsula(p["testa"] + dirh * hl * 0.35, p["muso"] - dirh * mr * 0.3, mr))
    if sp.get("grugno"):
        e.append({"co": tuple(p["muso"] + dirh * 0.01), "r": hh * 0.3, "type": 'ELLIPSOID', "size": (0.5, 1.0, 0.95)})
    if sp.get("giogaia"):
        e.append(capsula(p["torace"] + Vector((D * 0.35, 0, -D * 0.3)), p["testa"] + Vector((-hl * 0.2, 0, -hh * 0.6)), D * 0.12))
    # orecchie e coda dentro la stessa superficie del corpo: nessuna giuntura
    ol, oa = sp["orecchie"]
    for s_ in (1, -1):
        base = p["testa"] + Vector((-hl * 0.08, s_ * hh * 0.4, hh * 0.38))
        d = Vector((-math.cos(deg(oa)) * 0.25, s_ * math.cos(deg(oa)), math.sin(deg(oa)))).normalized()
        e.append({"co": tuple(base + d * ol * 0.42), "r": ol * 0.62, "type": 'ELLIPSOID', "size": (0.42, 1.0, 0.3),
                  "rot": tuple(Vector((0, 1, 0)).rotation_difference(d).to_euler())})
    folta = sp.get("coda_folta")
    r0 = (0.05 if folta else 0.03) * max(1.0, sp["H"] / 0.7)
    radice = p["bacino"] + Vector((-D * 0.3, 0, D * 0.15))  # parte da dentro la groppa
    e.append(capsula(radice, p["coda1"], r0 * 1.2))
    e.append(capsula(p["coda1"], p["coda2"], r0 * (1.0 if folta else 0.9)))
    e.append(capsula(p["coda2"], p["coda3"], r0 * (1.5 if folta else 0.65)))
    if sp.get("ciuffo"):
        e.append({"co": tuple(p["coda3"]), "r": r0 * 2.2, "type": 'ELLIPSOID', "size": (0.6, 0.6, 1.4)})
    if sp.get("barba"):
        m = p["muso"]
        e.append(capsula(m + Vector((-hl * 0.3, 0, -hh * 0.3)), m + Vector((-hl * 0.33, 0, -hh * 0.9)), 0.022))
    if sp.get("criniera"):  # criniera: cresta lungo il bordo superiore del collo, dentro la sua superficie
        a, b = criniera_linea(sp, p)
        e.append(capsula(a, b, sp["criniera"]))
    # zampe: cosce grosse che si assottigliano
    z = sp["zampe"]
    for g in ("ant", "post"):
        for l in ("sx", "dx"):
            q = [p[f"{g}_{l}_{i}"] for i in range(4)]
            e.append(capsula(q[0], q[1], z * (2.4 if g == "post" else 2.0) * (1 + vel * 0.3)))
            e.append(capsula(q[1], q[2], z * 1.25))
            e.append(capsula(q[2], q[3] + Vector((0, 0, z)), z))
            if sp["piede"] == "zoccolo":
                e.append({"co": tuple(q[3] + Vector((z * 0.4, 0, z * 0.7))), "r": z * 1.25, "type": 'ELLIPSOID', "size": (1.2, 1.0, 0.7)})
            else:
                e.append({"co": tuple(q[3] + Vector((z * 0.9, 0, z * 0.7))), "r": z * 1.4, "type": 'ELLIPSOID', "size": (1.5, 1.0, 0.6)})
    if sp.get("dettaglio"):
        e += dettagli(sp, p)
    # soglia bassa: con 0,6 la superficie di una sfera isolata sta al 40% del raggio e gli animali vengono scheletrici
    for el in e: el["r"] *= 1.15
    res = max(0.008, sp["H"] * (0.015 if sp.get("dettaglio") else 0.022))
    o = metaball_mesh("corpo", e, res=res, threshold=0.25)
    if vel:
        for v in o.data.vertices:
            c = v.co
            if c.z > p["ant_sx_1"].z and p["bacino"].x - D * 0.6 < c.x < p["torace"].x + D * 0.3:
                v.co += v.normal * (noise.noise(c * 18) * 0.03 + noise.noise(c * 6) * 0.015)
    return o

def collo_asse(sp, p):
    a = p["torace"] + Vector((sp["D"] * 0.05, 0, 0)); b = p["testa"]
    return a, b

def criniera_linea(sp, p):
    """dalla nuca al garrese, sul dorso del collo (normale verso l'alto dell'asse del collo)"""
    a, b = collo_asse(sp, p)
    d = (b - a).normalized(); n = Vector((-d.z, 0, d.x))
    if n.z < 0: n = -n
    nr = sp["D"] * (0.28 if sp["collo"][0] < sp["D"] * 0.5 else 0.2)
    if sp.get("dettaglio") and sp["collo"][0] >= sp["D"] * 0.5: nr = sp["D"] * 0.24
    return b + n * nr * 0.75 - d * sp["testa"][1] * 0.3, a + d * (b - a).length * 0.12 + n * nr * 1.25

def dettagli(sp, p):
    """muscoli e ossa che si vedono sotto la pelle: scapola, coscia, ventre, ginocchia, nodelli, guance, narici"""
    D, W = sp["D"], sp["W"]; hl, hh = sp["testa"]; z = sp["zampe"]
    dirh = (p["muso"] - p["testa"]).normalized()
    e = []
    for s_ in (1, -1):
        # scapola inclinata e massa della spalla
        a = p["torace"] + Vector((D * 0.12, s_ * W * 0.3, D * 0.28)); b = p[f"ant_{'sx' if s_ > 0 else 'dx'}_0"] + Vector((D * 0.05, 0, -D * 0.05))
        if not sp.get("liscio"): e.append(capsula(a, b, D * 0.2))
        # groppa e coscia posteriore
        h = p[f"post_{'sx' if s_ > 0 else 'dx'}_0"]
        e.append({"co": tuple(h + Vector((-D * 0.12, 0, D * 0.12))), "r": D * 0.36, "type": 'ELLIPSOID', "size": (1.0, 0.55, 1.2)})
        # guancia (ganascia)
        e.append({"co": tuple(p["testa"] + dirh * hl * 0.1 + Vector((0, s_ * hh * 0.28, -hh * 0.35))), "r": hh * 0.5, "type": 'ELLIPSOID', "size": (1.0, 0.45, 0.9)})
        # narici e orbite scavate
        e.append({"co": tuple(p["muso"] + Vector((0, s_ * hh * 0.18, hh * 0.05))), "r": hh * 0.11, "neg": True})
        e.append({"co": tuple(p["testa"] + dirh * hl * 0.2 + Vector((0, s_ * hh * 0.5, hh * 0.3))), "r": hh * 0.16, "neg": True})
        for g in ("ant", "post"):
            l = "sx" if s_ > 0 else "dx"
            q = [p[f"{g}_{l}_{i}"] for i in range(4)]
            e.append({"co": tuple(q[2]), "r": z * 1.5, "type": 'ELLIPSOID', "size": (1.1, 0.9, 1.2)})  # ginocchio / garretto
            e.append({"co": tuple(q[3] + Vector((0, 0, z * 2.2))), "r": z * 1.3})  # nodello
            if g == "ant":
                e.append(capsula(q[0] + Vector((D * 0.06, 0, 0)), q[1], z * 2.3))  # avambraccio muscoloso
    # ventre più basso al centro, garrese
    e.append({"co": tuple(p["schiena"] + Vector((0, 0, -D * 0.22))), "r": D * 0.45, "type": 'ELLIPSOID', "size": (1.5, W / D * 0.95, 0.75)})
    if not sp.get("liscio"):
        e.append({"co": tuple(p["torace"] + Vector((-D * 0.02, 0, D * 0.38))), "r": D * 0.22, "type": 'ELLIPSOID', "size": (1.4, 0.6, 0.7)})
    if sp["collo"][0] >= D * 0.5:  # collo lungo: base larga che si stringe verso la nuca
        a, b = collo_asse(sp, p)
        e.append(capsula(a, a + (b - a) * 0.55, D * 0.3))
    if sp.get("ciuffo_fronte"):  # ciuffo sulla fronte (cavallo)
        e.append({"co": tuple(p["testa"] + dirh * hl * 0.05 + Vector((0, 0, hh * 0.55))), "r": hh * 0.3, "type": 'ELLIPSOID', "size": (1.4, 0.7, 0.6)})
    if sp.get("gobba"):  # gobba del bue sopra il garrese
        e.append({"co": tuple(p["torace"] + Vector((D * 0.05, 0, D * 0.5))), "r": D * 0.3, "type": 'ELLIPSOID', "size": (1.2, 0.8, 0.7)})
    if sp.get("disco"):  # disco del grugno, piatto in avanti
        e.append({"co": tuple(p["muso"] + dirh * hh * 0.08), "r": hh * 0.36, "type": 'ELLIPSOID', "size": (0.35, 1.0, 0.85)})
        e.append({"co": tuple(p["torace"] + Vector((D * 0.2, 0, -D * 0.25))), "r": D * 0.3, "type": 'ELLIPSOID', "size": (1.0, 0.9, 0.8)})  # pappagorgia
    return e

def occhi(sp, p):
    """occhi scuri e lucidi, rigidi sulla testa"""
    hl, hh = sp["testa"]
    dirh = (p["muso"] - p["testa"]).normalized()
    out = []
    for s_ in (1, -1):
        c = p["testa"] + dirh * hl * 0.2 + Vector((0, s_ * hh * 0.52, hh * 0.3))
        o = ellissoide("occhio", c, (hh * 0.13, hh * 0.09, hh * 0.11))
        out.append(gruppo(o, "_testa"))
    return out

def ellissoide(nome, centro, raggi, direzione=None):
    """ellissoide a bassa risoluzione: raggi lungo (direzione, laterale, su)"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=1.0)
    o = bpy.context.active_object; o.name = nome
    o.scale = raggi
    if direzione is not None:
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(direzione.normalized())
    o.location = centro
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bp.smooth(o, 80)
    return o

def gruppo(o, nome):
    g = o.vertex_groups.new(name=nome); g.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
    return o

def parti_morbide(sp, p):
    """non più usate: orecchie, coda e barba sono nel corpo (vedi corpo())"""
    return []

def accessori(sp, p):
    """corna, palchi, zanne: oggetti rigidi legati alla testa"""
    parts = []
    hl, hh = sp["testa"]
    t = p["testa"]
    if sp.get("corna") == "bue":
        for s in (1, -1):
            parts.append(tube("corno", [tuple(t + Vector((-hl * 0.1, s * hh * 0.4, hh * 0.45))), tuple(t + Vector((-hl * 0.05, s * hh * 0.95, hh * 0.6))),
                                        tuple(t + Vector((hl * 0.15, s * hh * 1.6, hh * 1.1))), tuple(t + Vector((hl * 0.35, s * hh * 1.7, hh * 1.8)))], 0.065, 0.015))
    if sp.get("corna") == "capra":
        for s in (1, -1):
            parts.append(tube("corno", [tuple(t + Vector((0, s * 0.03, hh * 0.5))), tuple(t + Vector((-0.06, s * 0.05, hh * 0.5 + 0.1))),
                                        tuple(t + Vector((-0.16, s * 0.08, hh * 0.5 + 0.14))), tuple(t + Vector((-0.24, s * 0.1, hh * 0.5 + 0.1)))], 0.022, 0.006))
    if sp.get("palchi") == "capriolo":  # palchi corti a tre punte
        for s in (1, -1):
            b0 = t + Vector((-hl * 0.05, s * hh * 0.35, hh * 0.5))
            top = b0 + Vector((-0.02, s * 0.03, 0.2))
            parts.append(tube("palco", [tuple(b0), tuple(b0 + Vector((0, s * 0.02, 0.1))), tuple(top)], 0.016, 0.006))
            for d in (Vector((0.06, 0, 0.04)), Vector((-0.06, 0, 0.05))):
                a = b0 + Vector((0, s * 0.02, 0.11)); parts.append(tube("punta", [tuple(a), tuple(a + d)], 0.01, 0.004))
    elif sp.get("palchi"):
        for s in (1, -1):
            b0 = t + Vector((-hl * 0.05, s * hh * 0.35, hh * 0.5))
            pts = [b0, b0 + Vector((-0.06, s * 0.12, 0.22)), b0 + Vector((-0.12, s * 0.22, 0.48)), b0 + Vector((-0.08, s * 0.3, 0.75))]
            parts.append(tube("palco", [tuple(x) for x in pts], 0.025, 0.01))
            for k, (i, d) in enumerate(((1, Vector((0.16, s * 0.02, 0.06))), (2, Vector((0.14, s * 0.06, 0.1))), (3, Vector((0.1, -s * 0.06, 0.14))))):
                a = pts[i]; parts.append(tube("punta", [tuple(a), tuple(a + d * 0.5 + Vector((0, 0, 0.02))), tuple(a + d)], 0.014, 0.005))
    if sp.get("zanne"):
        for s in (1, -1):
            m = p["muso"]
            parts.append(tube("zanna", [tuple(m + Vector((-hl * 0.25, s * hh * 0.28, -hh * 0.15))), tuple(m + Vector((-hl * 0.18, s * hh * 0.42, hh * 0.05))),
                                        tuple(m + Vector((-hl * 0.25, s * hh * 0.4, hh * 0.22)))], 0.016, 0.004))
    for o in parts: gruppo(o, "_testa")
    return parts

def materiali(sp, o, p, acc, morbide):
    c1, c2 = sp["pelo"]; c1 = tuple(a * 0.6 + b * 0.4 for a, b in zip(c1, c2))  # meno macchie
    pelo = material("pelo", c1, c2, scale=22 if sp.get("vello") else 14, detail=8, rough=0.9, bump_strength=0.9 if sp.get("vello") else 0.45)
    scuro = material("scuro", *sp["scuro"], scale=10, bump_strength=0.2)
    chiaro = material("chiaro", (0.75, 0.68, 0.58), (0.88, 0.82, 0.72), scale=10, bump_strength=0.2)
    corno = material("corno", (0.3, 0.26, 0.2), (0.78, 0.72, 0.6), scale=6, rough=0.45, bump_strength=0.2)
    zlow = p["ant_sx_2"].z + 0.02
    mz = p["muso"]; D = sp["D"]
    crin = criniera_linea(sp, p) if sp.get("criniera") else None
    def dseg(c, a, b):
        ab = b - a; t = max(0.0, min(1.0, (c - a).dot(ab) / ab.length_squared))
        return (c - (a + ab * t)).length
    def f(c):
        if c.z < zlow: return 1  # stinchi e piedi
        if sp.get("muso_scuro") and c.x > p["testa"].x - 0.04: return 1
        if (mz - c).length < sp["testa"][1] * 0.45: return 1  # naso
        if sp.get("ciuffo") and (p["coda3"] - c).length < 0.09 * max(1.0, sp["H"] / 0.7): return 1
        if sp.get("criniera") and dseg(c, *crin) < sp["criniera"] * 1.9 and abs(c.y) < sp["criniera"] * 1.6: return 1
        if sp.get("muso_chiaro") and (mz - c).length < sp["testa"][0] * 0.4: return 2
        if sp.get("coda_scura") and c.x < p["coda1"].x + 0.03 and c.z > p["coda3"].z - 0.1: return 1
        if sp.get("riga") and abs(c.y) < D * 0.06 and c.z > p["schiena"].z + D * 0.4 and p["coda1"].x < c.x < p["torace"].x + D * 0.15: return 1  # riga scura sul dorso (asino)
        if sp.get("ventre_chiaro") and c.z < p["schiena"].z - D * 0.38 and p["bacino"].x < c.x < p["torace"].x: return 2
        if sp.get("specchio") and c.x < p["bacino"].x - D * 0.3 and c.z > p["bacino"].z - D * 0.4: return 2
        return 0
    paint_region(o, [pelo, scuro, chiaro], f)
    for a in acc:
        bp.set_mat(a, corno)
    for m in morbide:
        bp.set_mat(m, scuro if (m.name.startswith("orecchio") and sp.get("muso_scuro")) or m.name.startswith("ciuffo") else pelo)

# ---------- pelle legata alle ossa ----------

def lega(mesh, arm, rigidi):
    """pelle legata alle ossa con i pesi automatici di Blender (calore), poi i pezzi rigidi corretti a mano"""
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True); arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # i pezzi rigidi seguono un solo osso: corna, orecchie e barba la testa; la coda le sue due ossa
    vg = mesh.vertex_groups
    gi = {g.name: g.index for g in vg}
    c2x = rigidi.get("coda2", 0.0)
    for v in mesh.data.vertices:
        nomi = {mesh.vertex_groups[g.group].name for g in v.groups if g.weight > 0}
        dest = None
        if "_testa" in nomi: dest = {"testa": 1.0}
        elif "_coda" in nomi: dest = {"coda2": 1.0} if v.co.x < c2x else {"coda1": 1.0}
        if dest:
            for g in list(v.groups):
                n = vg[g.group].name
                if not n.startswith("_") and n not in dest: vg[g.group].remove([v.index])
            for n, w in dest.items(): vg[n].add([v.index], w, 'REPLACE')
    for n in ("_testa", "_coda"):
        if n in gi: vg.remove(vg[n])
    # dove il calore non arriva (punte sottili), osso più vicino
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

def trasferisci(src, dst, arm):
    """i livelli ridotti prendono i pesi dal livello pieno (il calore sulle mesh decimate spesso fallisce)"""
    for g in src.vertex_groups: dst.vertex_groups.new(name=g.name)
    m = dst.modifiers.new("pesi", 'DATA_TRANSFER')
    m.object = src; m.use_vert_data = True; m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'; m.layers_vgroup_select_src = 'ALL'; m.layers_vgroup_select_dst = 'NAME'
    bpy.ops.object.select_all(action='DESELECT'); dst.select_set(True); bpy.context.view_layer.objects.active = dst
    bpy.ops.object.modifier_apply(modifier="pesi")
    dst.parent = arm
    am = dst.modifiers.new("Armature", 'ARMATURE'); am.object = arm
    return sum(1 for v in dst.data.vertices if not any(g.weight > 0.01 for g in v.groups))

# ---------- animazioni ----------

def posa_mondo(pb, q_mondo):
    """rotazione espressa nello spazio dell'armatura -> rotazione locale dell'osso"""
    r = pb.bone.matrix_local.to_quaternion()
    return r.inverted() @ q_mondo @ r

def clip(arm, nome, frames, fn, ciclo=True):
    """fn(t in [0,1)) -> {osso: (gradi attorno a Y laterale, gradi attorno a Z, gradi attorno a X)}, e 'sobbalzo' in metri.
    ciclo=False: clip che non si ripete (caduta, colpo ricevuto): l'ultimo fotogramma è t=1, non di nuovo t=0"""
    act = bpy.data.actions.new(nome)
    arm.animation_data_create(); arm.animation_data.action = act
    for f in range(frames + 1):
        t = (f % frames) / frames if ciclo else f / frames
        pose = fn(t)
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            a = pose.get(pb.name, (0, 0, 0))
            q = Quaternion((0, 1, 0), deg(a[0])) @ Quaternion((0, 0, 1), deg(a[1])) @ Quaternion((1, 0, 0), deg(a[2]))
            pb.rotation_quaternion = posa_mondo(pb, q)
            pb.keyframe_insert("rotation_quaternion", frame=f + 1)
        rb = arm.pose.bones["radice"]
        rb.location = Vector((0, pose.get("sobbalzo", 0), 0))  # radice: asse Y locale = su
        rb.keyframe_insert("location", frame=f + 1)
    for fc in getattr(act, "fcurves", []) or []:
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'
    arm.animation_data.action = None
    act.use_fake_user = True
    return act

def gambe(t, fasi, ampiezza, alza):
    """una zampa: avanti/indietro con la coscia, piega del secondo segmento quando è in aria"""
    out = {}
    for nome, ph in fasi.items():
        u = (t + ph) % 1.0
        sw = math.sin(2 * math.pi * u)
        inaria = max(0.0, math.sin(2 * math.pi * u + math.pi / 2)) if u < 0.5 else 0.0  # prima metà del ciclo: zampa sollevata
        ant = nome.startswith("ant")
        out[nome + "_1"] = (-sw * ampiezza, 0, 0)
        piega = inaria * alza
        out[nome + "_2"] = ((piega if ant else -piega), 0, 0)
        out[nome + "_3"] = ((-piega * 0.6 if ant else piega * 0.8), 0, 0)
    return out

def animazioni_lepre(arm, sp):
    """lepre: fermo = seduta dritta sulle zampe posteriori; passo/trotto = salti a zampe posteriori unite; pascolo = a quattro zampe"""
    acts = []
    su = 55  # quanto si alza il busto
    def fermo(t):
        s = math.sin(2 * math.pi * t)
        k = 1.0 if (t % 0.5) < 0.04 else 0.0  # piccolo scatto delle orecchie/testa
        d = {"bacino": (-su, 0, 0), "torace": (-5 + 0.8 * s, 0, 0), "collo": (su * 0.7, 6 * math.sin(2 * math.pi * t), 0),
             "testa": (su * 0.25 + 2 * s, 8 * math.sin(2 * math.pi * t + 0.5) + 6 * k, 0), "coda1": (-15, 0, 0),
             "sobbalzo": 0.004 * s}
        for l in ("sx", "dx"):
            d[f"post_{l}_1"] = (su, 0, 0)            # le zampe posteriori restano dov'erano: piedi a terra
            d[f"ant_{l}_1"] = (su * 0.75, 0, 0)        # zampe anteriori pendono sul petto
            d[f"ant_{l}_2"] = (-35, 0, 0); d[f"ant_{l}_3"] = (-25, 0, 0)
        return d
    acts.append(clip(arm, "fermo", 48, fermo))
    def salto(alto, amp):
        def fn(t):
            u = 2 * math.pi * t
            aria = max(0.0, math.sin(u))  # prima metà: in volo
            d = {"bacino": (-12 * math.cos(u), 0, 0), "torace": (4 * math.cos(u), 0, 0),
                 "collo": (6 * math.cos(u), 0, 0), "testa": (-4 * math.cos(u), 0, 0), "coda1": (-20 * aria, 0, 0),
                 "sobbalzo": alto * aria}
            for l, ph in (("sx", 0.0), ("dx", 0.08)):
                c = math.cos(u - ph)
                d[f"post_{l}_1"] = (amp * c + 12 * math.cos(u), 0, 0)          # spinta all'indietro poi raccolte sotto la pancia
                d[f"post_{l}_2"] = (amp * 0.8 * max(0.0, c), 0, 0)            # garretto che si distende
                d[f"post_{l}_3"] = (-amp * 0.6 * max(0.0, c), 0, 0)
                d[f"ant_{l}_1"] = (-amp * 0.9 * math.sin(u - ph * 2), 0, 0)    # anteriori avanti in volo, atterrano per prime
                d[f"ant_{l}_2"] = (amp * 0.6 * aria, 0, 0)
            return d
        return fn
    acts.append(clip(arm, "passo", 24, salto(0.035, 25)))
    acts.append(clip(arm, "trotto", 14, salto(0.11, 38)))
    def pascolo(t):
        k = math.sin(6 * math.pi * t)
        return {"collo": (55 + 3 * k, 4 * math.sin(2 * math.pi * t), 0), "testa": (25 - 5 * k, 0, 0),
                "ant_sx_1": (6, 0, 0), "ant_dx_1": (6, 0, 0), "bacino": (4, 0, 0)}
    acts.append(clip(arm, "pascolo", 48, pascolo))
    return acts

def animazioni(arm, sp):
    if sp.get("salta"): return animazioni_lepre(arm, sp)
    acts = []
    def fermo(t):
        s = math.sin(2 * math.pi * t)
        return {"torace": (0.6 * s, 0, 0), "collo": (1.5 * math.sin(2 * math.pi * t + 1), 4 * math.sin(2 * math.pi * t), 0),
                "testa": (2 * s, 3 * math.sin(2 * math.pi * t + 0.5), 0), "coda1": (0, 6 * math.sin(4 * math.pi * t), 0), "coda2": (0, 8 * math.sin(4 * math.pi * t + 1), 0)}
    acts.append(clip(arm, "fermo", 48, fermo))
    # passo: sequenza diagonale (posteriore sx, anteriore sx, posteriore dx, anteriore dx)
    fasi_passo = {"post_sx": 0.0, "ant_sx": 0.25, "post_dx": 0.5, "ant_dx": 0.75}
    def passo(t):
        d = gambe(t, fasi_passo, 18, 40)
        d.update({"collo": (3 * math.sin(4 * math.pi * t), 0, 0), "testa": (-2 * math.sin(4 * math.pi * t), 0, 0),
                  "coda1": (0, 8 * math.sin(2 * math.pi * t), 0), "sobbalzo": 0.012 * sp["H"] * math.sin(4 * math.pi * t)})
        return d
    acts.append(clip(arm, "passo", 24, passo))
    # trotto: coppie diagonali insieme
    fasi_trotto = {"post_sx": 0.0, "ant_dx": 0.0, "post_dx": 0.5, "ant_sx": 0.5}
    def trotto(t):
        d = gambe(t, fasi_trotto, 26, 60)
        d.update({"collo": (4 * math.sin(4 * math.pi * t), 0, 0), "coda1": (-10, 6 * math.sin(2 * math.pi * t), 0),
                  "sobbalzo": 0.03 * sp["H"] * abs(math.sin(2 * math.pi * t))})
        return d
    acts.append(clip(arm, "trotto", 16, trotto))
    # pascolo: collo e testa giù fino a terra, piccoli strappi d'erba
    na = sp["collo"][1]
    giu = na + 25  # quanto scende il collo
    def pascolo(t):
        k = math.sin(6 * math.pi * t)
        return {"collo": (giu + 2 * k, 3 * math.sin(2 * math.pi * t), 0), "testa": (20 - 4 * k, 0, 0),
                "ant_sx_1": (4, 0, 0), "ant_dx_1": (4, 0, 0), "coda1": (0, 6 * math.sin(2 * math.pi * t), 0)}
    acts.append(clip(arm, "pascolo", 48, pascolo))
    # tiro: sotto il giogo, col tronco a strascico o col basto carico: passo corto e lento, collo basso e teso in
    # avanti, schiena che spinge (torace in avanti), coda ferma
    def tiro(t):
        d = gambe(t, fasi_passo, 14, 28)
        d.update({"collo": (12 + 2 * math.sin(4 * math.pi * t), 0, 0), "testa": (-8, 0, 0), "torace": (-3, 0, 0),
                  "bacino": (2, 0, 0), "coda1": (8, 2 * math.sin(2 * math.pi * t), 0),
                  "sobbalzo": 0.008 * sp["H"] * math.sin(4 * math.pi * t)})
        return d
    acts.append(clip(arm, "tiro", 36, tiro))
    return acts

def esporta(arm, lods, ident, acts):
    os.makedirs(os.path.join(OUT, "animals"), exist_ok=True)
    # ogni clip su una traccia NLA: l'esportatore glTF le scrive come animazioni separate
    arm.animation_data_create()
    for a in acts:
        tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
        st = tr.strips.new(a.name, 1, a); st.name = a.name
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for o in lods: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "animals", ident + ".glb"), use_selection=True, export_format='GLB',
                              export_yup=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_skins=True,
                              export_def_bones=False, export_optimize_animation_size=True,
                              export_image_format='WEBP')

def qa(ident, lods, vuoti, acts, clip_attese=("fermo", "pascolo", "passo", "trotto")):
    """controlli PASS/WARNING/FAIL come per gli oggetti (standard_scala.json)"""
    std = bp.STD["oggetti"].get(ident)
    out = []
    r = lambda n, e, m: out.append({"controllo": n, "esito": e, "motivo": m})
    o = lods[0]
    pts = [v.co.copy() for v in o.data.vertices]  # spazio dello scheletro (l'icona lo ruota)
    h = max(p.z for p in pts) - min(p.z for p in pts); l = max(p.x for p in pts) - min(p.x for p in pts)
    if not std: r("scala", "WARNING", "specie senza misure nello standard")
    else:
        ok = std["altezza_m"][0] <= h <= std["altezza_m"][1] and std["lunghezza_m"][0] <= l <= std["lunghezza_m"][1]
        r("scala", "PASS" if ok else "FAIL", f"altezza {h:.2f} m, lunghezza {l:.2f} m; atteso {std['altezza_m']} e {std['lunghezza_m']} ({std['affidabilita']})")
    zmin = min(p.z for p in pts)
    r("origine", "PASS" if abs(zmin) < 0.02 else "FAIL", f"base a {zmin:.3f} m")
    t0 = tri_count(o)
    lim = bp.STD["profili"]["telefono"]["triangoli_LOD0_max"]["animale"]
    r("budget_telefono", "PASS" if t0 <= lim else "FAIL", f"{t0} triangoli, massimo {lim}")
    r("pelle", "PASS" if not any(vuoti) else "FAIL", f"vertici senza osso per livello: {vuoti}")
    nomi = sorted(a.name for a in acts)
    r("clip", "PASS" if nomi == sorted(clip_attese) else "FAIL", ", ".join(nomi))
    return out

def costruisci(ident):
    sp = SPECIE[ident]
    bp.reset()
    p = scheletro(sp)
    o = corpo(sp, p)
    acc = accessori(sp, p)
    morbide = parti_morbide(sp, p)
    eyes = occhi(sp, p)
    materiali(sp, o, p, acc, morbide)
    occhio = material("occhio", (0.03, 0.02, 0.015), (0.09, 0.06, 0.04), scale=4, rough=0.15, bump_strength=0.0)
    for x in eyes: bp.set_mat(x, occhio)
    o = join([o] + acc + morbide + eyes, ident)
    o.name = ident
    # tetto di triangoli dello standard (animale telefono: 4000)
    cap = 3950 if sp.get("dettaglio") else 3200  # standard telefono: 4000 per gli animali
    if tri_count(o) > cap:
        d = o.modifiers.new("cap", 'DECIMATE'); d.ratio = cap / tri_count(o); apply_all(o)
    bp.bake(o, ident)
    arm = crea_armatura(p)
    lods = bp.make_lods(o, ident)
    vuoti = [lega(lods[0], arm, {"coda2": p["coda2"].x})] + [trasferisci(lods[0], l, arm) for l in lods[1:]]
    acts = animazioni(arm, sp)
    esporta(arm, lods, ident, acts)
    # icona in posa di riposo: tracce spente e ossa azzerate (resta l'ultima posa scritta)
    for tr in arm.animation_data.nla_tracks: tr.mute = True
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion(); pb.location = Vector()
    arm.rotation_euler.z = math.radians(-100)  # l'icona guarda l'animale di tre quarti davanti
    bpy.context.view_layer.update()
    bp.icon(lods, ident)
    # velocità a cui i piedi non scivolano: passo = 2 * lunghezza zampa * sin(ampiezza) per ciclo
    L = p["ant_sx_0"].z
    if sp.get("salta"):  # salto: lunghezza ≈ distanza che il corpo fa in volo (stima, da verificare a vista)
        vp, vt = round(0.18 / 1.0, 3), round(0.55 / (14 / FPS), 3)
    else:
        vp, vt = round(2 * L * math.sin(deg(18)) / 1.0, 3), round(2 * L * math.sin(deg(26)) / (16 / FPS), 3)
    meta = {"id": ident, "scheletro": "QUADRUPEDE_BASE", "altezza_garrese_m": sp["H"],
            "clip": {"fermo": {"durata_s": 2}, "pascolo": {"durata_s": 2},
                     "passo": {"durata_s": 1, "velocita_ms": vp},
                     "trotto": {"durata_s": (14 if sp.get("salta") else 16) / FPS, "velocita_ms": vt}},
            "triangoli_lod": [tri_count(l) for l in lods]}
    if not sp.get("salta"):
        meta["clip"]["tiro"] = {"durata_s": 36 / FPS, "velocita_ms": round(2 * L * math.sin(deg(14)) / (36 / FPS), 3)}
    meta["qa"] = qa(ident, lods, vuoti, acts)
    meta["stato"] = "BLOCCATO_QA" if any(c["esito"] == "FAIL" for c in meta["qa"]) else "IN_REVISIONE"
    meta["versione"] = os.environ.get("VERSIONE_ASSET", "0.1.0"); meta["approvazione"] = None
    json.dump(meta, open(os.path.join(OUT, "animals", ident + ".json"), "w"), ensure_ascii=False, indent=1)
    print("FATTO", ident, [tri_count(l) for l in lods], "vertici senza osso:", vuoti, flush=True)

if __name__ == "__main__":
    for ident in SPECIE:
        if ONLY and ident not in ONLY: continue
        costruisci(ident)
