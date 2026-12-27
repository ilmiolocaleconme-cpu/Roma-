"""Taglialegna dell'Età Regia (753 a.C., Italia centrale) — prima versione MASTER e GAME READY.

Uso:  python build_taglialegna.py <cartella_uscita> <cartella_texture_ambientcg>
Produce:
  taglialegna_master.glb       tutte le parti, texture 1K PBR CC0 (ambientCG)
  taglialegna_gameready.glb    stesse parti, geometria decimata, texture 512
  render_*.png                 viste frontale, laterale, posteriore per il controllo visivo
Assi: Z in alto, il personaggio guarda +X, metri reali (altezza ~1.76 m).

Limiti dichiarati nel repo: corpo ricavato da scheletro con modificatore Skin (non scolpito a mano);
volto minimale; sandali e cinture procedurali; nessun riferimento archeologico per le proporzioni.
"""
import bpy, bmesh, math, os, sys, random, json
from mathutils import Vector

OUT = os.path.abspath(sys.argv[1])
TEX = os.path.abspath(sys.argv[2])
os.makedirs(OUT, exist_ok=True)
random.seed(753)

bpy.ops.wm.read_factory_settings(use_empty=True)
SCENE = bpy.context.scene

# ---------- materiali ----------
def tex_path(asset, kind):
    return os.path.join(TEX, asset, f"{asset}_1K-JPG_{kind}.jpg")

def make_mat(name, color=(0.5, 0.5, 0.5), asset=None, rough=0.6, nstr=1.0, tint=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    if asset:
        col = nt.nodes.new("ShaderNodeTexImage")
        col.image = bpy.data.images.load(tex_path(asset, "Color"))
        col.image.colorspace_settings.name = "sRGB"
        nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
        if tint is not None:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[7].default_value = (*tint, 1.0)
            nt.links.new(col.outputs["Color"], mix.inputs[6])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        rgh = nt.nodes.new("ShaderNodeTexImage")
        rgh.image = bpy.data.images.load(tex_path(asset, "Roughness"))
        rgh.image.colorspace_settings.name = "Non-Color"
        nt.links.new(rgh.outputs["Color"], bsdf.inputs["Roughness"])
        nrm = nt.nodes.new("ShaderNodeTexImage")
        nrm.image = bpy.data.images.load(tex_path(asset, "NormalGL"))
        nrm.image.colorspace_settings.name = "Non-Color"
        mp = nt.nodes.new("ShaderNodeNormalMap")
        mp.inputs["Strength"].default_value = nstr
        nt.links.new(nrm.outputs["Color"], mp.inputs["Color"])
        nt.links.new(mp.outputs["Normal"], bsdf.inputs["Normal"])
    else:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    return m

# ---------- costruzione da scheletro (Skin) ----------
def skin_object(name, nodes, edges, mat, subs=2, roots=None):
    """nodes: dict nome -> (x,y,z,rx,ry). edges: coppie di nomi. Ritorna oggetto con modificatori applicati."""
    keys = list(nodes.keys())
    idx = {k: i for i, k in enumerate(keys)}
    verts = [nodes[k][:3] for k in keys]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [(idx[a], idx[b]) for a, b in edges], [])
    me.update()
    ob = bpy.data.objects.new(name, me)
    SCENE.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    skin = ob.modifiers.new("Skin", "SKIN")
    bpy.ops.mesh.primitive_plane_add  # no-op, keep API warm
    bpy.ops.object.mode_set(mode="OBJECT")
    sv = me.skin_vertices[0].data
    for i, k in enumerate(keys):
        sv[i].radius = (nodes[k][3], nodes[k][4])
        if roots and k in roots:
            sv[i].use_root = True
    skin.branch_smoothing = 0.6
    ob.modifiers.new("Subsurf", "SUBSURF").levels = 1
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    ss = ob.modifiers.new("Subsurf", "SUBSURF")
    ss.levels = subs
    ss.render_levels = subs + 1
    bpy.ops.object.modifier_apply(modifier=ss.name)
    ob.data.materials.append(mat)
    return ob

def unwrap(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")

def smooth(ob):
    for p in ob.data.polygons:
        p.use_smooth = True

def mirror_nodes(base, side_nodes):
    nodes = dict(base)
    for k, (x, y, z, rx, ry) in side_nodes.items():
        for s, suf in ((1, "_S"), (-1, "_D")):
            nodes[k + suf] = (x, s * y, z, rx, ry)
    return nodes

# ---------- corpo ----------
CORPO_CENTRO = {
    "bacino": (0.00, 0.00, 0.95, 0.16, 0.12),
    "vita": (0.00, 0.00, 1.08, 0.14, 0.105),
    "petto": (0.01, 0.00, 1.28, 0.17, 0.12),
    "collo": (0.00, 0.00, 1.45, 0.055, 0.055),
    "testa": (0.01, 0.00, 1.60, 0.095, 0.11),
    "cima": (0.00, 0.00, 1.72, 0.06, 0.07),
}
CORPO_LATI = {
    "spalla": (0.00, 0.19, 1.40, 0.06, 0.06),
    "gomito": (0.02, 0.23, 1.13, 0.045, 0.045),
    "polso": (0.05, 0.26, 0.87, 0.03, 0.025),
    "mano": (0.08, 0.27, 0.77, 0.04, 0.02),
    "anca": (0.00, 0.105, 0.93, 0.085, 0.085),
    "ginocchio": (0.01, 0.11, 0.52, 0.06, 0.055),
    "caviglia": (0.02, 0.11, 0.10, 0.038, 0.035),
    "punta": (0.13, 0.11, 0.03, 0.035, 0.025),
}
CORPO_EDGES_C = [("bacino", "vita"), ("vita", "petto"), ("petto", "collo"), ("collo", "testa"), ("testa", "cima")]
def corpo_edges():
    e = list(CORPO_EDGES_C)
    for s in ("_S", "_D"):
        e += [("petto", "spalla" + s), ("spalla" + s, "gomito" + s), ("gomito" + s, "polso" + s), ("polso" + s, "mano" + s),
              ("bacino", "anca" + s), ("anca" + s, "ginocchio" + s), ("ginocchio" + s, "caviglia" + s), ("caviglia" + s, "punta" + s)]
    return e

def build_body():
    nodes = mirror_nodes(CORPO_CENTRO, CORPO_LATI)
    ob = skin_object("Corpo", nodes, corpo_edges(), make_mat("Pelle", color=(0.55, 0.38, 0.28), rough=0.55), subs=2,
                     roots=("bacino",))
    unwrap(ob); smooth(ob)
    return ob

# ---------- tunica (tessuto Fabric087) ----------
def build_tunica():
    tun = {
        "petto": (0.01, 0.00, 1.30, 0.19, 0.14),
        "vita": (0.00, 0.00, 1.08, 0.17, 0.13),
        "orlo": (0.00, 0.00, 0.56, 0.23, 0.20),
        "spallaT": (0.00, 0.19, 1.36, 0.09, 0.09),
        "manicaT": (0.01, 0.23, 1.20, 0.07, 0.07),
    }
    nodes = dict(tun)
    nodes["spallaT_D"] = (0.00, -0.19, 1.36, 0.09, 0.09)
    nodes["manicaT_D"] = (0.01, -0.23, 1.20, 0.07, 0.07)
    e = [("petto", "vita"), ("vita", "orlo"), ("petto", "spallaT"), ("spallaT", "manicaT"),
         ("petto", "spallaT_D"), ("spallaT_D", "manicaT_D")]
    ob = skin_object("Tunica", nodes, e, make_mat("Tunica", asset="Fabric087", rough=0.9, nstr=1.2,
                     tint=(0.62, 0.50, 0.34)), subs=2, roots=("petto",))
    # orlo sfrangiato: vertici in basso spostati in modo irregolare
    bpy.context.view_layer.objects.active = ob
    me = ob.data
    for v in me.vertices:
        if v.co.z < 0.62:
            v.co.x += random.uniform(-0.012, 0.012)
            v.co.y += random.uniform(-0.012, 0.012)
            v.co.z += random.uniform(-0.02, 0.0)
    smooth(ob)
    sol = ob.modifiers.new("Spessore", "SOLIDIFY")
    sol.thickness = 0.008
    bpy.ops.object.modifier_apply(modifier=sol.name)
    unwrap(ob)
    return ob

# ---------- capelli ----------
def build_capelli():
    nodes = {
        "fronte": (0.05, 0.00, 1.64, 0.11, 0.12),
        "cima": (0.00, 0.00, 1.71, 0.10, 0.105),
        "nuca": (-0.07, 0.00, 1.60, 0.115, 0.125),
    }
    ob = skin_object("Capelli", nodes, [("fronte", "cima"), ("cima", "nuca")],
                     make_mat("Capelli", color=(0.08, 0.05, 0.035), rough=0.75), subs=2)
    unwrap(ob); smooth(ob)
    return ob


def tubo(name, pts, r, seg=10, mat=None):
    """Tubo chiuso lungo una curva di punti (sezione circolare di raggio r). Costruito con bmesh, niente operatori di conversione."""
    n = len(pts)
    bm = bmesh.new()
    rings = []
    for i in range(n):
        p0 = Vector(pts[i]); p1 = Vector(pts[(i + 1) % n]); pm = Vector(pts[i - 1])
        t = (p1 - pm).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        a = t.cross(up).normalized(); b = t.cross(a).normalized()
        ring = []
        for k in range(seg):
            ang = 2 * math.pi * k / seg
            ring.append(bm.verts.new(p0 + (a * math.cos(ang) + b * math.sin(ang)) * r))
        rings.append(ring)
    for i in range(n):
        r0 = rings[i]; r1 = rings[(i + 1) % n]
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    SCENE.collection.objects.link(ob)
    if mat is not None:
        ob.data.materials.append(mat)
    return ob

# ---------- cintura (cuoio) ----------
def build_cintura():
    pts = [(0.18 * math.cos(2 * math.pi * i / 40), 0.135 * math.sin(2 * math.pi * i / 40), 1.04) for i in range(40)]
    ob = tubo("Cintura", pts, 0.012, seg=10, mat=make_mat("Cuoio", asset="Leather037", rough=0.55, nstr=1.0))
    unwrap(ob)
    return ob

# ---------- borsa (cuoio) ----------
def build_borsa():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.0, 0.17, 0.97))
    ob = bpy.context.active_object
    ob.name = "Borsa"
    ob.scale = (0.07, 0.035, 0.09)
    bpy.ops.object.transform_apply(scale=True)
    bev = ob.modifiers.new("Smusso", "BEVEL"); bev.width = 0.012; bev.segments = 3
    ss = ob.modifiers.new("Subsurf", "SUBSURF"); ss.levels = 2
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    ob.data.materials.append(make_mat("Cuoio borsa", asset="Leather037", rough=0.5, nstr=1.2, tint=(0.9, 0.85, 0.8)))
    unwrap(ob); smooth(ob)
    return ob

# ---------- sandali (suola + lacci) ----------
def build_sandali():
    out = []
    for s, lab in ((1, "S"), (-1, "D")):
        sole = {
            "tallone": (-0.04, s * 0.11, 0.035, 0.045, 0.035),
            "mezzo": (0.05, s * 0.11, 0.02, 0.05, 0.03),
            "punta": (0.13, s * 0.11, 0.02, 0.04, 0.03),
        }
        ob = skin_object("Suola" + lab, sole, [("tallone", "mezzo"), ("mezzo", "punta")],
                         make_mat("Suola cuoio", asset="Leather037", rough=0.6, nstr=1.0), subs=1)
        unwrap(ob); smooth(ob)
        out.append(ob)
        # lacci: anelli di cuoio attorno al polpaccio
        for z in (0.16, 0.24, 0.32):
            pts = [(0.02 + 0.042 * math.cos(2 * math.pi * i / 24), s * 0.11 + 0.038 * math.sin(2 * math.pi * i / 24),
                    z + 0.02 * math.sin(2 * math.pi * i / 24)) for i in range(24)]
            lo = tubo(f"Laccio{lab}{z}", pts, 0.006, seg=6, mat=make_mat("Cuoio laccio", asset="Leather037", rough=0.55))
            unwrap(lo)
            out.append(lo)
    return out

# ---------- ascia (ferro + manico) ----------
def build_ascia():
    # testa: profilo a cuneo estruso e smussato
    bm = bmesh.new()
    prof = [(0.0, 0.0), (0.03, 0.0), (0.21, 0.11), (0.21, 0.19), (0.03, 0.15), (0.0, 0.15)]
    vs = []
    for x, z in prof:
        vs.append(bm.verts.new((x, -0.016, z)))
    for x, z in prof:
        vs.append(bm.verts.new((x, 0.016, z)))
    n = len(prof)
    bm.faces.new(vs[:n]); bm.faces.new(vs[n:][::-1])
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((vs[i], vs[j], vs[n + j], vs[n + i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("AsciaTesta"); bm.to_mesh(me); bm.free()
    head = bpy.data.objects.new("AsciaTesta", me)
    SCENE.collection.objects.link(head)
    head.location = (0.05, 0.27, 1.02)
    bpy.context.view_layer.objects.active = head
    bev = head.modifiers.new("Smusso", "BEVEL"); bev.width = 0.004; bev.segments = 2
    ss = head.modifiers.new("Subsurf", "SUBSURF"); ss.levels = 1
    for m in list(head.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    head.data.materials.append(make_mat("Ferro", asset="Metal064", rough=0.7, nstr=1.0))
    unwrap(head); smooth(head)
    # manico: tubo di legno lungo
    hnd = {
        "impugnatura": (0.04, 0.27, 0.78, 0.017, 0.017),
        "centro": (0.05, 0.28, 0.92, 0.02, 0.02),
        "testa_m": (0.06, 0.28, 1.04, 0.02, 0.02),
        "tacca": (0.07, 0.28, 1.12, 0.018, 0.018),
    }
    handle = skin_object("AsciaManico", hnd, [("impugnatura", "centro"), ("centro", "testa_m"), ("testa_m", "tacca")],
                         make_mat("Manico legno", asset="Bark016", rough=0.8, nstr=1.0, tint=(0.75, 0.55, 0.35)), subs=1)
    unwrap(handle); smooth(handle)
    return [head, handle]

# ---------- creazione e controlli ----------
def set_viewport_mats():
    pass

def stats(objs):
    tris = 0
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
    return tris

def bounds(objs):
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
            mx = Vector((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
    return mn, mx

def build_all():
    parti = []
    parti.append(build_body())
    parti.append(build_tunica())
    parti.append(build_capelli())
    parti.append(build_cintura())
    parti.append(build_borsa())
    parti.extend(build_sandali())
    parti.extend(build_ascia())
    return parti

def render_views(objs, prefix):
    scene = SCENE
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.render.resolution_x = 540
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = "PNG"
    world = bpy.data.worlds.new("Mondo"); scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.5, 0.52, 1)
    sun = bpy.data.lights.new("Sole", "SUN"); sun.energy = 3.5
    so = bpy.data.objects.new("Sole", sun); SCENE.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), 0, math.radians(35))
    cam_d = bpy.data.cameras.new("Cam"); cam_d.lens = 60
    cam = bpy.data.objects.new("Cam", cam_d); SCENE.collection.objects.link(cam)
    scene.camera = cam
    target = Vector((0, 0, 0.9))
    views = {"fronte": Vector((3.2, 0, 1.0)), "lato": Vector((0, -3.2, 1.0)), "retro": Vector((-3.2, 0, 1.0))}
    paths = []
    for name, pos in views.items():
        cam.location = pos
        direction = target - pos
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(OUT, f"{prefix}_{name}.png")
        bpy.ops.render.render(write_still=True)
        paths.append(scene.render.filepath)
    return paths

def export_glb(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                              export_image_format="AUTO", export_yup=True)

def gameready(objs):
    """Copia decimata e texture ridotte: l'originale MASTER resta intatto."""
    out = []
    ratio = {"Corpo": 0.45, "Tunica": 0.6, "Capelli": 0.5}
    for o in objs:
        c = o.copy(); c.data = o.data.copy(); c.name = o.name + "_GR"
        SCENE.collection.objects.link(c)
        bpy.context.view_layer.objects.active = c
        r = ratio.get(o.name, 0.8)
        dm = c.modifiers.new("Decim", "DECIMATE"); dm.ratio = r
        bpy.ops.object.modifier_apply(modifier=dm.name)
        c.data.materials.clear()
        for m in o.data.materials:
            c.data.materials.append(m)
        out.append(c)
    done = set()
    for im in bpy.data.images:
        if im.filepath and im.size[0] > 512 and im.name not in done:
            im.scale(512, 512)
            done.add(im.name)
    return out

if __name__ == "__main__":
    parti = build_all()
    tris_m = stats(parti)
    mn, mx = bounds(parti)
    rep = {"parti": [o.name for o in parti], "triangoli_master": tris_m,
           "altezza_m": round(mx.z - mn.z, 3), "larghezza_m": round(mx.y - mn.y, 3),
           "profondita_m": round(mx.x - mn.x, 3)}
    print(json.dumps(rep, ensure_ascii=False))
    render_views(parti, "master")
    export_glb(parti, os.path.join(OUT, "taglialegna_master.glb"))
    gr = gameready(parti)
    tris_g = stats(gr)
    export_glb(gr, os.path.join(OUT, "taglialegna_gameready.glb"))
    rep["triangoli_gameready"] = tris_g
    with open(os.path.join(OUT, "taglialegna_report.json"), "w", encoding="utf-8") as f:
        json.dump(rep, f, ensure_ascii=False, indent=2)
    print("OK", json.dumps(rep, ensure_ascii=False))
