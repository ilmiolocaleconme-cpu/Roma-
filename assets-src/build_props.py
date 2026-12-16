"""Costruisce gli oggetti della prova grafica con Blender senza schermo.

Uso:  python build_props.py <cartella_uscita> [nome_oggetto ...]
Serve il modulo bpy (pip install bpy). Per ogni oggetto produce:
  props/<id>.glb   con tre livelli di dettaglio (<id>_LOD0, _LOD1, _LOD2)
  icons/<id>.png   icona 256x256 a sfondo trasparente
Texture: colore e occlusione cotti in una immagine 512x512 per oggetto.
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, noise

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/props"
ONLY = set(sys.argv[2:])
TEX = 512

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 48
    s.unit_settings.system = 'METRIC'
    w = bpy.data.worlds.new("mondo"); s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.82, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.6

def link(obj):
    bpy.context.collection.objects.link(obj)
    return obj

def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces); me.update()
    return link(bpy.data.objects.new(name, me))

def lathe(name, profile, segs=24, cap_bottom=True, cap_top=False):
    """profile: lista (raggio, quota) dal basso verso l'alto."""
    verts, faces = [], []
    n = len(profile)
    for i in range(segs):
        a = 2 * math.pi * i / segs
        for r, z in profile:
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(segs):
        j = (i + 1) % segs
        for k in range(n - 1):
            faces.append((i*n+k, j*n+k, j*n+k+1, i*n+k+1))
    if cap_bottom:
        verts.append((0, 0, profile[0][1])); c = len(verts) - 1
        for i in range(segs):
            j = (i + 1) % segs; faces.append((j*n, i*n, c))
    if cap_top:
        verts.append((0, 0, profile[-1][1])); c = len(verts) - 1
        for i in range(segs):
            j = (i + 1) % segs; faces.append((i*n+n-1, j*n+n-1, c))
    o = mesh_obj(name, verts, faces)
    smooth(o)
    return o

def smooth(o, angle=50):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    try:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
        o.select_set(False)
    except Exception:
        pass

def jitter(o, amp, scale=3.0, seed=0, axis_mask=(1, 1, 1)):
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.7))
    for v in o.data.vertices:
        p = v.co * scale + off
        d = noise.noise_vector(p)
        v.co += Vector((d.x * axis_mask[0], d.y * axis_mask[1], d.z * axis_mask[2])) * amp

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o

def metaball_mesh(name, elems, res=0.06, threshold=0.6):
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res; mb.render_resolution = res; mb.threshold = threshold
    ob = link(bpy.data.objects.new(name + "_mb", mb))
    for e in elems:
        el = mb.elements.new(type=e.get("type", 'BALL'))
        el.co = e["co"]; el.radius = e["r"]
        el.use_negative = e.get("neg", False)  # elementi negativi: scavano (narici, orbite)
        if "size" in e:
            el.size_x, el.size_y, el.size_z = e["size"]
        if "rot" in e:
            from mathutils import Euler
            el.rotation = Euler(e["rot"]).to_quaternion()
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    o = link(bpy.data.objects.new(name, me))
    smooth(o, 80)
    return o

# ---------- materiali procedurali (poi cotti in texture) ----------

def lin(c):
    """I colori sono scritti in sRGB (come in un programma di disegno); Blender lavora in lineare."""
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

def material(name, c1, c2, scale=8.0, detail=6.0, rough=0.8, metal=0.0, stripes=None, wave=None, bump_strength=0.35):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bsdf = N["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    tc = N.new("ShaderNodeTexCoord")
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = detail
    L.new(tc.outputs["Object"], nz.inputs["Vector"])
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*lin(c1), 1); ramp.color_ramp.elements[1].color = (*lin(c2), 1)
    ramp.color_ramp.elements[0].position = 0.42; ramp.color_ramp.elements[1].position = 0.62
    src = nz.outputs["Fac"]
    if wave:
        wv = N.new("ShaderNodeTexWave"); wv.inputs["Scale"].default_value = wave[0]
        wv.wave_type = 'BANDS'; wv.bands_direction = wave[1]
        wv.inputs["Distortion"].default_value = wave[2]
        L.new(tc.outputs["Object"], wv.inputs["Vector"])
        mix = N.new("ShaderNodeMath"); mix.operation = 'MULTIPLY_ADD'
        mix.inputs[1].default_value = 0.5
        L.new(wv.outputs["Fac"], mix.inputs[0]); L.new(nz.outputs["Fac"], mix.inputs[2])
        src = mix.outputs[0]
    L.new(src, ramp.inputs["Fac"])
    # grana fine: variazione piccola che toglie l'aspetto di plastica
    fine = N.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = scale * 8
    fine.inputs["Detail"].default_value = 4
    L.new(tc.outputs["Object"], fine.inputs["Vector"])
    fr = N.new("ShaderNodeMapRange"); fr.inputs[3].default_value = 0.78; fr.inputs[4].default_value = 1.08
    L.new(fine.outputs["Fac"], fr.inputs[0])
    mul = N.new("ShaderNodeMix"); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.0
    L.new(ramp.outputs["Color"], mul.inputs[6]); L.new(fr.outputs[0], mul.inputs[7])
    L.new(mul.outputs[2], bsdf.inputs["Base Color"])
    # rilievo: grana fine + forma grande; viene cotto in una normal map
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.02
    hsum = N.new("ShaderNodeMath"); hsum.operation = 'MULTIPLY_ADD'; hsum.inputs[1].default_value = 0.6
    L.new(fine.outputs["Fac"], hsum.inputs[0]); L.new(src, hsum.inputs[2])
    L.new(hsum.outputs[0], bump.inputs["Height"])
    L.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    m["rough"] = rough; m["metal"] = metal
    return m

def set_mat(o, m):
    o.data.materials.clear(); o.data.materials.append(m)

# ---------- cottura delle texture ----------

def uv_unwrap(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')

def bake(o, ident):
    """Cuoce colore (diffuse) e occlusione, li moltiplica e mette un materiale semplice."""
    uv_unwrap(o)
    s = bpy.context.scene
    imgs = {}
    for kind in ("DIFFUSE", "AO", "NORMAL"):
        img = bpy.data.images.new(f"{ident}_{kind}", TEX, TEX, alpha=False, float_buffer=(kind == "NORMAL"))
        if kind == "NORMAL":
            img.colorspace_settings.name = 'Non-Color'
            s.render.bake.normal_space = 'TANGENT' 
        for m in o.data.materials:
            nt = m.node_tree
            for n in [n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.name.startswith("bake")]:
                nt.nodes.remove(n)
            node = nt.nodes.new("ShaderNodeTexImage"); node.name = "bake"; node.image = img
            nt.nodes.active = node
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); bpy.context.view_layer.objects.active = o
        s.cycles.samples = 64 if kind == "AO" else 8
        if kind == "DIFFUSE":
            s.render.bake.use_pass_direct = False
            s.render.bake.use_pass_indirect = False
            s.render.bake.use_pass_color = True
        s.render.bake.margin = 4
        bpy.ops.object.bake(type=kind)
        imgs[kind] = img
    # combinazione: colore * (0.35 + 0.65 * occlusione)
    import numpy as np
    d = np.array(imgs["DIFFUSE"].pixels[:]).reshape(-1, 4)
    a = np.array(imgs["AO"].pixels[:]).reshape(-1, 4)[:, :1]
    d[:, :3] *= 0.35 + 0.65 * a
    out = bpy.data.images.new(f"{ident}_col", TEX, TEX, alpha=False)
    out.pixels[:] = d.reshape(-1).tolist()
    out.file_format = 'PNG'
    # materiale finale unico per l'export
    rough = max(m.get("rough", 0.8) for m in o.data.materials)
    metal = max(m.get("metal", 0.0) for m in o.data.materials)
    fm = bpy.data.materials.new(ident)
    fm.use_nodes = True
    nt = fm.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = out
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    nimg = bpy.data.images.new(f"{ident}_nrm", TEX, TEX, alpha=False)
    nimg.colorspace_settings.name = 'Non-Color'
    nimg.pixels[:] = imgs["NORMAL"].pixels[:]
    nimg.file_format = 'PNG'
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = nimg
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    o.data.materials.clear(); o.data.materials.append(fm)
    return out

# ---------- LOD, export, icona ----------

def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def make_lods(o, ident):
    """LOD1 ~ un quarto, LOD2 ~ sagoma; gli oggetti già leggeri si riducono meno, per non deformarli."""
    o.name = ident + "_LOD0"
    lods = [o]
    t = max(tri_count(o), 1)
    ratios = (min(1.0, max(0.25, 350 / t)), min(1.0, max(0.06, 120 / t)))
    for i, r in enumerate(ratios, start=1):
        c = o.copy(); c.data = o.data.copy(); link(c)
        c.name = f"{ident}_LOD{i}"
        if r < 0.99:
            mod = c.modifiers.new("dec", 'DECIMATE'); mod.ratio = r
            apply_all(c)
        lods.append(c)
    return lods

def export(lods, ident):
    os.makedirs(os.path.join(OUT, "props"), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in lods:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "props", ident + ".glb"),
        use_selection=True, export_format='GLB', export_yup=True,
        export_apply=True, export_image_format='WEBP' if hasattr(bpy.types, 'Image') else 'AUTO',
    )

def icon(lods, ident):
    for o in lods[1:]:
        o.hide_render = True
    o = lods[0]
    s = bpy.context.scene
    s.cycles.samples = 64
    s.render.resolution_x = s.render.resolution_y = int(os.environ.get("ICONA_PX", "256"))  # anteprime più grandi solo a richiesta
    s.render.film_transparent = True
    s.view_settings.view_transform = 'Standard'
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    ctr = sum(bb, Vector()) / 8
    rad = max((p - ctr).length for p in bb)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = rad * 2.1
    el, az = math.radians(30), math.radians(-40)
    d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    cam.location = ctr + d * rad * 6
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    s.camera = cam
    sun = bpy.data.objects.new("sole", bpy.data.lights.new("sole", 'SUN')); link(sun)
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(40), math.radians(-25), math.radians(-60))
    os.makedirs(os.path.join(OUT, "icons"), exist_ok=True)
    s.render.filepath = os.path.join(OUT, "icons", ident + ".png")
    bpy.ops.render.render(write_still=True)

# ---------- oggetti ----------

def build_catasta():
    rng = random.Random(1)
    bark = material("corteccia", (0.22, 0.17, 0.12), (0.45, 0.36, 0.26), scale=14, wave=(6, 'Z', 6), bump_strength=0.8)
    end = material("sezione", (0.66, 0.5, 0.3), (0.84, 0.68, 0.46), scale=20, wave=(30, 'X', 2))
    logs = []
    rows = [(5, 0.13), (4, 0.13), (3, 0.13)]
    for ri, (n, r) in enumerate(rows):
        for i in range(n):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=r * rng.uniform(0.85, 1.1), depth=2.0 + rng.uniform(-0.15, 0.15))
            o = bpy.context.object
            x = (i - (n - 1) / 2) * 0.27 + ri * 0.0
            z = 0.13 + ri * 0.235
            o.location = (x, rng.uniform(-0.08, 0.08), z)
            o.rotation_euler = (math.radians(90), 0, math.radians(rng.uniform(-3, 3)))
            o.data.materials.append(bark); o.data.materials.append(end)
            for p in o.data.polygons:
                p.material_index = 1 if len(p.vertices) > 4 else 0
            jitter(o, 0.012, 6, seed=ri * 10 + i)
            logs.append(o)
    o = join(logs, "catasta")
    smooth(o, 35)
    return o

def build_sacco():
    cloth = material("juta", (0.5, 0.4, 0.26), (0.68, 0.57, 0.4), scale=60, detail=2, wave=(80, 'X', 0.5))
    prof = [(0.0, 0.0), (0.2, 0.01), (0.27, 0.08), (0.29, 0.25), (0.27, 0.42), (0.2, 0.52), (0.07, 0.58), (0.06, 0.63), (0.1, 0.7), (0.0, 0.72)]
    o = lathe("sacco", prof, segs=20, cap_bottom=False)
    jitter(o, 0.03, 4, seed=3)
    bpy.ops.object.select_all(action='DESELECT')
    set_mat(o, cloth)
    o.scale = (1.0, 0.85, 1.0)
    return o

def build_dolio():
    clay = material("impasto", (0.2, 0.14, 0.1), (0.55, 0.36, 0.22), scale=4, detail=8)
    prof = [(0.0, 0.0), (0.16, 0.0), (0.24, 0.08), (0.36, 0.3), (0.40, 0.48), (0.37, 0.66), (0.26, 0.78), (0.2, 0.82), (0.22, 0.86), (0.23, 0.9), (0.19, 0.9), (0.17, 0.85), (0.1, 0.83)]
    o = lathe("dolio", prof, segs=28)
    jitter(o, 0.008, 5, seed=5)
    set_mat(o, clay)
    return o

def build_cesto():
    wick = material("vimini", (0.48, 0.35, 0.18), (0.74, 0.58, 0.34), scale=10, wave=(40, 'Z', 1.5), bump_strength=1.0)
    prof = [(0.0, 0.0), (0.18, 0.0), (0.24, 0.05), (0.3, 0.25), (0.32, 0.3), (0.29, 0.3), (0.27, 0.27), (0.21, 0.06), (0.0, 0.05)]
    o = lathe("cesto", prof, segs=24)
    grain = material("farro", (0.62, 0.45, 0.2), (0.8, 0.64, 0.34), scale=120, detail=1)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.27, location=(0, 0, 0.22))
    g = bpy.context.object; g.scale = (1, 1, 0.22); set_mat(g, grain)
    set_mat(o, wick)
    return join([o, g], "cesto")

def build_macina():
    stone = material("lava", (0.16, 0.15, 0.15), (0.36, 0.33, 0.31), scale=60, detail=12, bump_strength=0.9)
    bpy.ops.mesh.primitive_cube_add(size=1)
    base = bpy.context.object; base.scale = (0.6, 0.32, 0.12); base.location = (0, 0, 0.06)
    m = base.modifiers.new("b", 'BEVEL'); m.width = 0.04; m.segments = 3
    m2 = base.modifiers.new("s", 'SUBSURF'); m2.levels = 1
    apply_all(base); jitter(base, 0.02, 4, seed=7)
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.07, depth=0.36, location=(0.05, 0, 0.17), rotation=(math.radians(90), 0, 0))
    top = bpy.context.object
    m = top.modifiers.new("b", 'BEVEL'); m.width = 0.02; m.segments = 2
    apply_all(top); jitter(top, 0.008, 8, seed=8)
    set_mat(base, stone); set_mat(top, stone)
    return join([base, top], "macina")

def build_lancia():
    wood = material("frassino", (0.5, 0.37, 0.22), (0.68, 0.53, 0.34), scale=40, wave=(12, 'Z', 3))
    iron = material("ferro", (0.17, 0.16, 0.15), (0.35, 0.33, 0.3), scale=25, rough=0.55, metal=0.8)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.016, depth=2.1, location=(0, 0, 1.05))
    shaft = bpy.context.object; set_mat(shaft, wood)
    # punta a foglia
    prof = [(0.018, 0), (0.02, 0.06), (0.045, 0.14), (0.04, 0.22), (0.0, 0.34)]
    tip = lathe("punta", prof, segs=8, cap_bottom=False); tip.scale = (1, 0.25, 1); tip.location = (0, 0, 2.08)
    set_mat(tip, iron)
    butt = lathe("puntale", [(0.0, 0.0), (0.02, 0.09), (0.018, 0.13)], segs=8, cap_bottom=False)
    butt.location = (0, 0, -0.08); set_mat(butt, iron)
    return join([shaft, tip, butt], "lancia")

def build_scudo():
    wood = material("legno_scudo", (0.38, 0.27, 0.16), (0.55, 0.4, 0.25), scale=18, wave=(10, 'X', 4))
    hide = material("cuoio", (0.36, 0.22, 0.12), (0.55, 0.36, 0.2), scale=12, detail=8, rough=0.6)
    bronze = material("bronzo", (0.45, 0.32, 0.14), (0.72, 0.55, 0.28), scale=20, rough=0.45, metal=0.9)
    prof = [(0.0, 0.0), (0.42, 0.0), (0.45, 0.02), (0.44, 0.04), (0.0, 0.06)]
    disc = lathe("disco", prof, segs=32); set_mat(disc, hide)
    rim = lathe("bordo", [(0.43, -0.005), (0.46, 0.0), (0.46, 0.045), (0.43, 0.05)], segs=32, cap_bottom=False)
    set_mat(rim, wood)
    boss = lathe("umbone", [(0.11, 0.05), (0.1, 0.08), (0.07, 0.11), (0.0, 0.12)], segs=20, cap_bottom=False)
    set_mat(boss, bronze)
    o = join([disc, rim, boss], "scudo")
    o.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    o.location = (0, 0, 0.47)
    bpy.ops.object.transform_apply(location=True)
    return o

def paint_region(o, mats, fn):
    """Assegna i materiali per zona: fn(centro_faccia) -> indice del materiale."""
    o.data.materials.clear()
    for m in mats:
        o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index = fn(p.center)

def tube(name, pts, r0, r1, res=8):
    """Corno o coda: tubo curvo che si assottiglia, da una curva con smussatura."""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = 1.0; cu.bevel_resolution = 2; cu.resolution_u = res
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, pt in enumerate(pts):
        t = i / (len(pts) - 1)
        sp.points[i].co = (*pt, 1); sp.points[i].radius = r0 + (r1 - r0) * t
    ob = link(bpy.data.objects.new(name + "_c", cu))
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    o = link(bpy.data.objects.new(name, me)); smooth(o, 60)
    return o

def build_pecora():
    wool = material("lana", (0.62, 0.57, 0.48), (0.86, 0.82, 0.72), scale=28, detail=6, rough=0.95, bump_strength=0.9)
    skin = material("muso", (0.1, 0.08, 0.07), (0.24, 0.19, 0.16), scale=10, bump_strength=0.2)
    legs = []
    for x in (0.27, -0.27):
        for y in (0.13, -0.13):
            legs += [{"co": (x, y, 0.3), "r": 0.055, "type": 'CAPSULE', "size": (0.24, 1, 1), "rot": (0, math.radians(90), 0)},
                     {"co": (x + 0.02, y, 0.03), "r": 0.05, "type": 'ELLIPSOID', "size": (1.3, 1, 0.55)}]
    o = metaball_mesh("pecora", [
        {"co": (0, 0, 0.62), "r": 0.45, "type": 'ELLIPSOID', "size": (1.25, 0.85, 0.78)},
        {"co": (0.3, 0, 0.66), "r": 0.33}, {"co": (-0.32, 0, 0.62), "r": 0.33},
        {"co": (0.52, 0, 0.78), "r": 0.2},
        {"co": (0.72, 0, 0.82), "r": 0.15, "type": 'ELLIPSOID', "size": (1.35, 0.7, 0.8)},
        {"co": (0.86, 0, 0.76), "r": 0.09, "type": 'ELLIPSOID', "size": (1.2, 0.8, 0.8)},
        {"co": (0.66, 0.15, 0.86), "r": 0.06, "type": 'ELLIPSOID', "size": (0.5, 1.8, 0.35)},
        {"co": (0.66, -0.15, 0.86), "r": 0.06, "type": 'ELLIPSOID', "size": (0.5, 1.8, 0.35)},
    ] + legs, res=0.03)
    # vello solo sul corpo: spostamento dei vertici dove la lana c'è
    for v in o.data.vertices:
        c = v.co
        if c.z > 0.34 and c.x < 0.6:
            d = noise.noise(c * 18) * 0.035 + noise.noise(c * 6) * 0.02
            v.co += v.normal * d
    paint_region(o, [wool, skin], lambda c: 1 if (c.z < 0.36 or c.x > 0.6) else 0)
    return o

def build_bue():
    hide = material("pelo_bue", (0.46, 0.34, 0.24), (0.66, 0.53, 0.4), scale=5, detail=8, rough=0.85, bump_strength=0.4)
    dark = material("zampe_bue", (0.16, 0.12, 0.1), (0.3, 0.24, 0.2), scale=8)
    horn = material("corno", (0.3, 0.26, 0.2), (0.78, 0.72, 0.6), scale=6, rough=0.45, bump_strength=0.2)
    legs = []
    for x in (0.6, -0.62):
        for y in (0.25, -0.25):
            legs += [{"co": (x, y, 0.68), "r": 0.17, "type": 'ELLIPSOID', "size": (1.0, 0.85, 1.7)},
                     {"co": (x, y, 0.32), "r": 0.085, "type": 'CAPSULE', "size": (0.3, 1, 1), "rot": (0, math.radians(90), 0)},
                     {"co": (x + 0.02, y, 0.05), "r": 0.09, "type": 'ELLIPSOID', "size": (1.15, 1, 0.55)}]
    o = metaball_mesh("bue", [
        {"co": (0, 0, 1.02), "r": 0.62, "type": 'ELLIPSOID', "size": (1.55, 0.8, 0.8)},
        {"co": (0.6, 0, 1.12), "r": 0.48}, {"co": (0.62, 0, 1.38), "r": 0.22},
        {"co": (-0.62, 0, 1.04), "r": 0.44},
        {"co": (0.95, 0, 0.84), "r": 0.2, "type": 'ELLIPSOID', "size": (0.7, 0.55, 1.5)},
        {"co": (1.05, 0, 1.2), "r": 0.27, "type": 'ELLIPSOID', "size": (1.1, 0.85, 1.0)},
        {"co": (1.38, 0, 1.12), "r": 0.22, "type": 'ELLIPSOID', "size": (1.3, 0.85, 1.0)},
        {"co": (1.62, 0, 0.98), "r": 0.15, "type": 'ELLIPSOID', "size": (1.0, 1.0, 0.9)},
        {"co": (1.26, 0.27, 1.22), "r": 0.08, "type": 'ELLIPSOID', "size": (0.6, 1.6, 0.35)},
        {"co": (1.26, -0.27, 1.22), "r": 0.08, "type": 'ELLIPSOID', "size": (0.6, 1.6, 0.35)},
    ] + legs, res=0.045)
    paint_region(o, [hide, dark], lambda c: 1 if (c.z < 0.42 or c.x > 1.66) else 0)
    parts = [o]
    for sgn in (1, -1):
        h = tube("corno", [(1.32, 0.16 * sgn, 1.3), (1.3, 0.34 * sgn, 1.38), (1.36, 0.46 * sgn, 1.52), (1.46, 0.5 * sgn, 1.68)], 0.06, 0.012)
        set_mat(h, horn); parts.append(h)
    t = tube("coda", [(-1.0, 0, 1.0), (-1.06, 0, 0.8), (-1.07, 0, 0.55)], 0.035, 0.03)
    set_mat(t, dark); parts.append(t)
    return join(parts, "bue")

def build_carro():
    wood = material("legno_carro", (0.36, 0.26, 0.16), (0.56, 0.42, 0.27), scale=12, wave=(8, 'X', 5))
    parts = []
    for y in (0.62, -0.62):
        w = lathe("ruota", [(0.0, -0.06), (0.45, -0.06), (0.47, -0.04), (0.47, 0.04), (0.45, 0.06), (0.1, 0.06), (0.09, 0.1), (0.0, 0.1)], segs=24)
        w.rotation_euler = (math.radians(90 if y > 0 else -90), 0, 0)
        w.location = (0, y, 0.47); parts.append(w)
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.05, depth=1.4, location=(0, 0, 0.47), rotation=(math.radians(90), 0, 0))
    parts.append(bpy.context.object)
    for i in range(7):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.6 + i * 0.2, 0, 0.6))
        p = bpy.context.object; p.scale = (0.18, 1.05, 0.04); parts.append(p)
    for y in (0.5, -0.5):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.05, y, 0.75))
        p = bpy.context.object; p.scale = (1.35, 0.05, 0.26); parts.append(p)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.05, depth=2.4, location=(1.6, 0, 0.62), rotation=(0, math.radians(86), 0))
    parts.append(bpy.context.object)
    for p in parts:
        bpy.context.view_layer.objects.active = p
        if p.type == 'MESH' and len(p.data.polygons) < 40:
            m = p.modifiers.new("b", 'BEVEL'); m.width = 0.012; m.segments = 2
            apply_all(p)
        jitter(p, 0.004, 10, seed=len(p.name))
        set_mat(p, wood)
    return join(parts, "carro")

OBJECTS = {
    "legno_duro_catasta": build_catasta,
    "farro_sacco": build_sacco,
    "dolio": build_dolio,
    "cesto": build_cesto,
    "macina_a_sella": build_macina,
    "lancia": build_lancia,
    "scudo_legno_cuoio": build_scudo,
    "pecora": build_pecora,
    "bue": build_bue,
    "carro": build_carro,
}

import json
STD = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "standard_scala.json")))
VERSIONE = os.environ.get("VERSIONE_ASSET", "0.1.0")

def qa(ident, lods, glb_path):
    """Controlli automatici: ogni voce è PASS, WARNING o FAIL con il motivo. Un FAIL blocca la revisione."""
    out = []
    def r(nome, esito, motivo): out.append({"controllo": nome, "esito": esito, "motivo": motivo})
    spec = STD["oggetti"].get(ident)
    o = lods[0]
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lx = max(p.x for p in bb) - min(p.x for p in bb); ly = max(p.y for p in bb) - min(p.y for p in bb)
    hz = max(p.z for p in bb); zmin = min(p.z for p in bb)
    dims = {"lunghezza_m": round(max(lx, ly), 3), "larghezza_m": round(min(lx, ly), 3), "altezza_m": round(hz - zmin, 3)}
    if not spec:
        r("scala", "FAIL", "oggetto assente dallo standard delle misure")
    else:
        bad = [f"{k} {dims[k]} fuori da {spec[k]}" for k in ("lunghezza_m", "altezza_m") if k in spec and not (spec[k][0] <= dims[k] <= spec[k][1])]
        r("scala", "FAIL" if bad else "PASS", "; ".join(bad) or f"misure entro lo standard ({spec['affidabilita']})")
    r("origine", "PASS" if abs(zmin) < 0.005 else "FAIL", f"base a quota {zmin:.3f} m")
    sc = tuple(round(v, 4) for v in o.scale); rot = tuple(round(v, 4) for v in o.rotation_euler)
    r("trasformazioni", "PASS" if sc == (1, 1, 1) and rot == (0, 0, 0) else "FAIL", f"scala {sc}, rotazione {rot}")
    bm = bmesh.new(); bm.from_mesh(o.data)
    degeneri = sum(1 for f in bm.faces if f.calc_area() < 1e-9)
    bm.free()
    r("geometria", "PASS" if degeneri == 0 else "WARNING", f"{degeneri} facce degeneri")
    r("uv", "PASS" if all(l.data.uv_layers for l in lods) else "FAIL", "coordinate UV su tutti i livelli")
    tex = [n.image for m in o.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    r("texture", "PASS" if len(tex) >= 2 else "FAIL", f"{len(tex)} texture collegate (colore + rilievo)")
    tris = [tri_count(l) for l in lods]
    r("lod", "PASS" if tris[0] >= tris[1] >= tris[2] else "FAIL", f"triangoli per livello {tris}")
    cat = spec["categoria"] if spec else "oggetto"
    for prof, lim in STD["profili"].items():
        if not isinstance(lim, dict):  # note di testo tra i profili (es. nota_personaggio)
            continue
        mx = lim["triangoli_LOD0_max"][cat]
        r(f"budget {prof}", "PASS" if tris[0] <= mx else "WARNING", f"LOD0 {tris[0]} triangoli, limite {mx}")
    # reimportazione: il file esportato deve riaprirsi con le stesse misure
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb_path)
    imp = [x for x in bpy.data.objects if x.name.endswith("_LOD0")]
    if not imp:
        r("reimportazione", "FAIL", "LOD0 non trovato nel file")
    else:
        bpy.context.view_layer.update()
        b2 = [imp[0].matrix_world @ Vector(c) for c in imp[0].bound_box]
        h2 = max(p.z for p in b2) - min(p.z for p in b2)
        diff = abs(h2 - dims["altezza_m"])
        r("reimportazione", "PASS" if diff < 0.01 else "FAIL", f"altezza dopo la reimportazione {h2:.3f} m (scarto {diff * 100:.1f} cm)")
    kb = os.path.getsize(glb_path) / 1024
    r("peso file", "PASS" if kb <= STD["profili"]["pc"]["glb_kb_max"] else "WARNING", f"{kb:.0f} KB prima della compressione")
    return dims, tris, out

def main():
    report = []
    catalogo = []
    for ident, fn in OBJECTS.items():
        if ONLY and ident not in ONLY:
            continue
        reset()
        o = fn()
        # correzioni di misura decise dal controllo di scala (animali antichi più piccoli dei moderni)
        o.scale = o.scale * {"bue": 0.85, "pecora": 0.93}.get(ident, 1.0)
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        # origine a terra al centro
        zmin = min((o.matrix_world @ Vector(c)).z for c in o.bound_box)
        o.location.z -= zmin
        bpy.ops.object.transform_apply(location=True)
        MAXTRI = {"bue": 3500, "pecora": 2400}
        if ident in MAXTRI and tri_count(o) > MAXTRI[ident]:
            d = o.modifiers.new("cap", 'DECIMATE'); d.ratio = MAXTRI[ident] / tri_count(o)
            apply_all(o)
        bake(o, ident)
        lods = make_lods(o, ident)
        export(lods, ident)
        icon(lods, ident)
        glb = os.path.join(OUT, "props", ident + ".glb")
        dims, tris, controlli = qa(ident, lods, glb)
        esiti = [c["esito"] for c in controlli]
        stato = "BLOCCATO_QA" if "FAIL" in esiti else "IN_REVISIONE"
        catalogo.append({
            "id": ident, "versione": VERSIONE, "era": "eta_regia", "categoria": STD["oggetti"].get(ident, {}).get("categoria"),
            "dimensioni": dims, "affidabilita_misure": STD["oggetti"].get(ident, {}).get("affidabilita"),
            "triangoli_lod": tris, "file": {"glb": f"props/{ident}.glb", "icona": f"icons/{ident}.png"},
            "qa": controlli, "stato": stato, "approvazione": None,
        })
        print("FATTO", ident, tris, stato, [f"{c['controllo']}:{c['esito']}" for c in controlli if c["esito"] != "PASS"], flush=True)

    # il catalogo si aggiorna voce per voce: gli oggetti non ricostruiti restano come erano
    cat_path = os.path.join(OUT, "catalogo_asset.json")
    old = {c["id"]: c for c in json.load(open(cat_path))} if os.path.exists(cat_path) else {}
    for c in catalogo:
        prev = old.get(c["id"])
        if prev and prev.get("approvazione") and prev["versione"] == c["versione"]:
            raise SystemExit(f"{c['id']} {c['versione']} è già approvato: serve una nuova versione, non lo sovrascrivo")
        old[c["id"]] = c
    json.dump(sorted(old.values(), key=lambda c: c["id"]), open(cat_path, "w"), ensure_ascii=False, indent=1)
    print("CATALOGO", cat_path)


if __name__ == "__main__":
    main()
