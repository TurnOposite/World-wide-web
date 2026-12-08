"""
The walkable boat, from the blockout to the two looks — run in Blender (the `bpy` module, Blender 5):

    python3 build.py BLOCKOUT.glb TILES_DIR OUT_DIR [--size 4096] [--samples 64] [--looks vaporwave,retro]

1. fixes what does not hold up in 3D: the hammock gets thickness, spreader bars and ropes to its posts; the awning a
   thickness; the pendant lamp's cord reaches the ceiling; the deck and cabin floor become a surface of their own (they
   were the hull's top face); a chrome railing runs round the gunwale, as both paintings have it; the hull's underside
   (always under water) and a rug doubled under the other go.
2. gives every surface a role (floor, wall, chrome, walnut, the hammock's weave …) and each role a material per look,
   from the palettes of the live paintings: vaporwave marble, chrome and pink-white; retro walnut planks, cream and
   dark wood. Things keep their names, so the walk still knows what is clicked.
3. lays two UV sets: the first in metres for the seamless tiles (box-projected, the grain along each thing's length),
   the second a shared lightmap atlas.
4. bakes each look's light (Cycles: its sun, its sky, the lanterns) into that atlas, and writes boat-<look>.glb with
   the lightmap as the occlusion texture on the second UV set.
"""
import bpy, bmesh, sys, os, math, json, struct, re, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
pos = [a for a in argv if not a.startswith('--')]
opt = {a.split('=')[0][2:]: (a.split('=') + [True])[1] for a in argv if a.startswith('--')}
BLOCKOUT, TILES, OUT = pos[0], pos[1], pos[2]
SIZE = int(opt.get('size', 4096))
SAMPLES = int(opt.get('samples', 64))
LOOKS = str(opt.get('looks', 'vaporwave,retro')).split(',')
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)

# ------------------------------------------------------------------------------------------------ the roles
# sRGB colours. tile: which picture (per look when a dict), scale: metres per repeat, fit: the picture laid once per
# face (a rug, a book's spine), metal: 1 for metals (the walk gives them a reflection), glow: lit from within.
WHITE = (1.0, 1.0, 1.0)
ROLES = {
    'floor':     dict(tile={'vaporwave': 'marble', 'retro': 'planks'}, scale=1.8,
                      col={'vaporwave': (1.0, 0.975, 1.0), 'retro': WHITE}, rough=0.35),
    'hull':      dict(tile='wood', scale=1.4, col={'vaporwave': (0.44, 0.26, 0.2), 'retro': (0.47, 0.19, 0.13)}),
    'gunwale':   dict(tile={'vaporwave': 'marble', 'retro': 'plain'}, scale=1.7,
                      col={'vaporwave': (0.98, 0.96, 0.98), 'retro': (0.95, 0.9, 0.78)}),
    'wall':      dict(tile={'vaporwave': 'marble', 'retro': 'plaster'}, scale=2.2,
                      col={'vaporwave': (1.0, 0.985, 1.0), 'retro': (0.96, 0.91, 0.8)}),
    'ceiling':   dict(tile='plaster', scale=2.0, col={'vaporwave': (0.97, 0.94, 0.97), 'retro': (0.95, 0.9, 0.8)}),
    'roof':      dict(tile='wood', scale=1.6, col={'vaporwave': (0.38, 0.24, 0.19), 'retro': (0.33, 0.2, 0.12)}),
    'chrome':    dict(tile='metal', scale=0.6, col=(0.86, 0.87, 0.91), metal=1, rough=0.2),
    # the railing: chrome too, a role of its own because the paintings do not have it where the model does (the walk
    # does not paint it from them)
    'rail':      dict(tile='metal', scale=0.6, col=(0.86, 0.87, 0.91), metal=1, rough=0.2),
    'frame':     dict(tile={'vaporwave': 'metal', 'retro': 'wood'}, scale=0.8,
                      col={'vaporwave': (0.88, 0.88, 0.92), 'retro': (0.31, 0.19, 0.11)}, metal={'vaporwave': 1, 'retro': 0}),
    'legs':      dict(tile={'vaporwave': 'wood', 'retro': 'lacquer'}, scale=0.8,
                      col={'vaporwave': (0.33, 0.21, 0.15), 'retro': (0.93, 0.88, 0.76)}),
    'desk':      dict(tile='lacquer', scale=1.0, col={'vaporwave': (0.97, 0.95, 0.97), 'retro': (0.94, 0.89, 0.78)}),
    'darkwood':  dict(tile='wood', scale=0.8, col={'vaporwave': (0.5, 0.33, 0.22), 'retro': (0.33, 0.2, 0.12)}),
    'lightwood': dict(tile='wood', scale=0.8, col={'vaporwave': (0.66, 0.47, 0.33), 'retro': (0.52, 0.33, 0.2)}),
    'pine':      dict(tile='wood', scale=0.6, col={'vaporwave': (0.82, 0.66, 0.48), 'retro': (0.74, 0.56, 0.36)}),
    'canvas':    dict(tile='canvas', scale=0.5, col={'vaporwave': (0.98, 0.94, 0.95), 'retro': (0.95, 0.9, 0.78)}),
    'hammock':   dict(tile='woven', scale=0.35, col={'vaporwave': (0.96, 0.67, 0.58), 'retro': (0.97, 0.95, 0.9)}),
    'rope':      dict(tile='canvas', scale=0.2, col=(0.8, 0.7, 0.52)),
    'black':     dict(tile='plain', scale=0.5, col={'vaporwave': (0.13, 0.11, 0.15), 'retro': (0.11, 0.1, 0.09)}, rough=0.4),
    'steel':     dict(tile='metal', scale=0.4, col=(0.72, 0.73, 0.76), metal=1, rough=0.35),
    'brass':     dict(tile='metal', scale=0.4, col=(0.86, 0.67, 0.32), metal=1, rough=0.3),
    'lacquer':   dict(tile='lacquer', scale=1.0, col=(0.66, 0.09, 0.11), rough=0.25),
    'lacquer2':  dict(tile='lacquer', scale=1.0, col=(0.45, 0.06, 0.08), rough=0.25),
    'glass':     dict(tile='plain', scale=1.0, col={'vaporwave': (0.92, 0.82, 0.96), 'retro': (0.82, 0.92, 0.92)},
                      alpha=0.2, metal=1, rough=0.05),
    'rug':       dict(tile='rug', fit=True, col=WHITE),
    'cushion':   dict(tile='cloth', scale=0.3, col={'vaporwave': (0.34, 0.68, 0.68), 'retro': (0.23, 0.52, 0.52)}),
    'LIVE_screen': dict(keep=True), 'LIVE_board': dict(keep=True), 'map': dict(keep=True),
    # the families whose colour is each original's own: book-, label-, paper-, glow-, photo-, plain- + the material's number
    'book':  dict(tile='spine', fit=True),
    'label': dict(tile='paper', scale=0.2),
    'paper': dict(tile='paper', scale=0.3),
    'photo': dict(tile='paper', scale=0.3),
    'plain': dict(tile='plain', scale=0.5),
    'glow':  dict(tile='plain', scale=0.5, glow=True),
}
FAMILY = {}
for i in (6, 7, 8, 29, 33, 41, 42, 52, 57, 59): FAMILY[f'Material_{i}'] = 'glow'
for i in range(44, 51): FAMILY[f'Material_{i}'] = 'book'
for i in list(range(16, 22)) + [23, 55]: FAMILY[f'Material_{i}'] = 'label'
for i in (22, 28, 56, 65): FAMILY[f'Material_{i}'] = 'paper'
for i in range(61, 65): FAMILY[f'Material_{i}'] = 'photo'
for i in (26, 27, 60): FAMILY[f'Material_{i}'] = 'plain'
FIXED = {
    'Material_2': 'gunwale', 'Material_4': 'canvas', 'Material_5': 'black', 'Material_10': 'steel', 'Material_11': 'LIVE_screen',
    'Material_12': 'black', 'Material_13': 'lacquer', 'Material_14': 'brass', 'Material_15': 'black', 'Material_24': 'steel',
    'Material_25': 'hammock', 'Material_30': 'lacquer2', 'Material_31': 'black', 'Material_32': 'brass', 'Material_34': 'black',
    'Material_35': 'LIVE_board', 'Material_36': 'wall', 'Material_37': 'glass', 'Material_38': 'ceiling', 'Material_39': 'rug',
    'Material_43': 'black', 'Material_51': 'map', 'Material_53': 'cushion', 'Material_54': 'pine', 'Material_58': 'chrome',
}


def per_look(v, look):
    return v.get(look) if isinstance(v, dict) else v


def lin(c):
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def thing_of(o):
    p = o
    while p:
        if re.match(r'^\d\d ', p.name): return p.name
        p = p.parent
    return None


def bbox(o):
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return Vector([min(v[i] for v in bb) for i in range(3)]), Vector([max(v[i] for v in bb) for i in range(3)])


# ------------------------------------------------------------------------------------------------ 1. the blockout
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BLOCKOUT)
for o in [o for o in bpy.data.objects if o.type in ('LIGHT', 'CAMERA')]:
    bpy.data.objects.remove(o, do_unlink=True)
# every object its own mesh: the lightmap is laid per object
for o in bpy.data.objects:
    if o.type == 'MESH' and o.data.users > 1: o.data = o.data.copy()
# Everything in metres, every node at the origin: the blockout's meshes carry their size in their nodes (a unit cube
# scaled into a wall), and the fixes, the tiles and the lightmap below all measure the mesh itself.
from mathutils import Matrix
W = {o.name: o.matrix_world.copy() for o in bpy.data.objects}
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.data.transform(W[o.name])
        if W[o.name].determinant() < 0: o.data.flip_normals()
depth = lambda o: 0 if o.parent is None else 1 + depth(o.parent)
for o in sorted(bpy.data.objects, key=depth):
    o.matrix_world = Matrix.Identity(4)
bpy.context.view_layer.update()
src_mats = {o.name: [s.material.name if s.material else None for s in o.material_slots] for o in bpy.data.objects if o.type == 'MESH'}
coll = bpy.context.scene.collection


def new_mesh_obj(name, bm, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    if parent: o.parent = parent
    return o


def cylinder_between(name, a, b, r, segs=10):
    a, b = Vector(a), Vector(b)
    bm = bmesh.new()
    d = b - a
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=d.length)
    q = d.normalized().to_track_quat('Z', 'Y')
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=q.to_matrix())
    bmesh.ops.translate(bm, verts=bm.verts, vec=(a + b) / 2)
    return new_mesh_obj(name, bm)


def solidify(o, t, offset=0.0):
    m = o.modifiers.new('solid', 'SOLIDIFY'); m.thickness = t; m.offset = offset; m.use_even_offset = True
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier=m.name)


ROLE_OF_NEW = {}

# the hammock: thickness, a spreader bar at each end, two ropes from each bar's ends to its post's top
ham = bpy.data.objects['Mesh_147']
solidify(ham, 0.014)
hv = [ham.matrix_world @ v.co for v in ham.data.vertices]
for end, post in ((min(v.y for v in hv), 'Mesh_149'), (max(v.y for v in hv), 'Mesh_148')):
    ends = [v for v in hv if abs(v.y - end) < 0.02]
    x0, x1 = min(v.x for v in ends), max(v.x for v in ends)
    z = sum(v.z for v in ends) / len(ends)
    xc = (x0 + x1) / 2
    bar = cylinder_between(f'hammock bar {post}', (x0 - 0.05, end, z), (x1 + 0.05, end, z), 0.016)
    ROLE_OF_NEW[bar.name] = 'lightwood'
    pmn, pmx = bbox(bpy.data.objects[post])
    top = Vector(((pmn.x + pmx.x) / 2, (pmn.y + pmx.y) / 2, pmx.z - 0.06))
    for x in (x0 - 0.03, x1 + 0.03):
        r = cylinder_between(f'hammock rope {post} {x:.2f}', (x, end, z), top, 0.006, 6)
        ROLE_OF_NEW[r.name] = 'rope'
    # a ring where the ropes meet the post
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.07, radius2=0.07, depth=0.03)
    bmesh.ops.translate(bm, verts=bm.verts, vec=top)
    ROLE_OF_NEW[new_mesh_obj(f'hammock collar {post}', bm).name] = 'brass'
log('hammock hung')

# the awning: a sheet becomes a canvas with a thickness
solidify(bpy.data.objects['Mesh_7'], 0.02, -1.0)

# the pendant lamp's cord reaches the ceiling
ceiling_z = min(bbox(o)[0].z for o in bpy.data.objects if o.type == 'MESH' and src_mats.get(o.name, [])[:1] == ['Material_38'])
cord = bpy.data.objects['Mesh_239']
mw = cord.matrix_world
top_z = max((mw @ v.co).z for v in cord.data.vertices)
for v in cord.data.vertices:
    w = mw @ v.co
    if w.z > top_z - 0.01:
        w.z = ceiling_z + 0.005
        v.co = mw.inverted() @ w

# a rug doubled under the other: one rug, with its own border
for o in [o for o in bpy.data.objects if o.type == 'MESH' and src_mats.get(o.name, [])[:1] == ['Material_40']]:
    bpy.data.objects.remove(o, do_unlink=True)

# the hull: its top face is the deck and the cabin floor; its underside is always under water
hull = bpy.data.objects['Mesh_0']
bm = bmesh.new(); bm.from_mesh(hull.data)
nm = hull.matrix_world.to_3x3()
bmesh.ops.delete(bm, geom=[f for f in bm.faces if (nm @ f.normal).z < -0.9], context='FACES')
floor_faces = set()
for f in bm.faces:
    if (nm @ f.normal).z > 0.9 and abs((hull.matrix_world @ f.calc_center_median()).z) < 0.02: floor_faces.add(f.index)
bm.to_mesh(hull.data); bm.free()
log('hull split', len(floor_faces), 'floor faces')

# the railing: chrome stanchions on the gunwale and a rail at hand height, as both paintings have it
gun = bpy.data.objects['Mesh_1']
gv = [gun.matrix_world @ v.co for v in gun.data.vertices]
gtop = max(v.z for v in gv)
inner, outer = {}, {}
for v in gv:
    if v.z < gtop - 0.005: continue
    k = (round(v.y, 2), v.x > 0)
    if k not in inner or abs(v.x) < abs(inner[k]): inner[k] = v.x
    if k not in outer or abs(v.x) > abs(outer[k]): outer[k] = v.x
ys = sorted(set(k[0] for k in inner))
# along the middle of the gunwale's top
side = lambda s: [Vector(((inner[(y, s)] + outer[(y, s)]) / 2, y, gtop)) for y in ys if (y, s) in inner]
star, port = side(True), side(False)
ring = star + list(reversed(port)) + [star[0]]  # stern → bow along starboard, back along port, across the stern
# leave the stern open where the steps go down (none here) — the whole outline is railed, the bow tip closed
rail_h = 0.62
posts, d_acc, prev = [], 1e9, None
pts = [p for p in ring]
for i, p in enumerate(pts):
    if prev is not None: d_acc += (p - prev).length
    if d_acc >= 1.05: posts.append(p.copy()); d_acc = 0
    prev = p
rail_objs = []
for i, p in enumerate(posts):
    rail_objs.append(cylinder_between(f'rail post {i}', p, p + Vector((0, 0, rail_h)), 0.018, 8))
for i in range(len(pts) - 1):
    a, b = pts[i] + Vector((0, 0, rail_h)), pts[i + 1] + Vector((0, 0, rail_h))
    if (b - a).length > 0.001: rail_objs.append(cylinder_between(f'rail {i}', a, b, 0.022, 8))
    a2, b2 = pts[i] + Vector((0, 0, rail_h * 0.5)), pts[i + 1] + Vector((0, 0, rail_h * 0.5))
    if (b2 - a2).length > 0.001: rail_objs.append(cylinder_between(f'rail low {i}', a2, b2, 0.012, 6))
# one object for the whole railing
bpy.ops.object.select_all(action='DESELECT')
for o in rail_objs: o.select_set(True)
bpy.context.view_layer.objects.active = rail_objs[0]
with bpy.context.temp_override(active_object=rail_objs[0], selected_editable_objects=rail_objs, selected_objects=rail_objs):
    bpy.ops.object.join()
rail = bpy.context.view_layer.objects.active
rail.name = 'railing'
ROLE_OF_NEW['railing'] = 'rail'
log('railing', len(posts), 'posts')
for o in bpy.data.objects:
    if o.type == 'MESH' and o.name not in src_mats: src_mats[o.name] = []

# ------------------------------------------------------------------------------------------------ 2. the roles
def role_of(o, mat, face_up_floor=False):
    if o.name in ROLE_OF_NEW: return ROLE_OF_NEW[o.name]
    if o.name == 'Mesh_0': return 'floor' if face_up_floor else 'hull'
    if mat in FIXED: return FIXED[mat]
    if mat in FAMILY: return f'{FAMILY[mat]}-{mat.split("_")[1]}'
    t = thing_of(o)
    mn, mx = bbox(o); s = sorted(mx - mn); c = (mn + mx) / 2
    if mat == 'Material_3':
        if t: return 'darkwood'
        if s[2] > 4 and s[0] < 0.2 and mx.z > 2.2: return 'roof'
        if c.y > 0.85:
            if mx.z < 0.8: return 'legs'
            return 'chrome'
        return 'frame'
    if mat == 'Material_9':
        if t: return 'lightwood'
        if c.y > 0.85: return 'desk'
        return 'lightwood'
    return 'plain-x'


mats = {}  # role → material
orig_col = {}
for m in bpy.data.materials:
    if m.node_tree:
        b = [n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED']
        if b: orig_col[m.name] = tuple(b[0].inputs['Base Color'].default_value[:3])
orig_img = {}
for m in bpy.data.materials:
    if m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image: orig_img[m.name] = n.image


def srgb(c):
    return tuple((x * 12.92) if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055 for x in c)


def role_def(role):
    fam = role.split('-')[0]
    d = dict(ROLES.get(role) or ROLES[fam])
    if '-' in role and fam in ('book', 'label', 'paper', 'photo', 'plain', 'glow'):
        src = f'Material_{role.split("-")[1]}'
        d['col'] = srgb(orig_col.get(src, (0.8, 0.8, 0.8))) if src in orig_col else (0.8, 0.8, 0.8)
    return d


def material_for(role):
    if role in mats: return mats[role]
    if role in ('LIVE_screen', 'LIVE_board', 'map'):
        src = {'LIVE_screen': 'Material_11', 'LIVE_board': 'Material_35', 'map': 'Material_51'}[role]
        m = bpy.data.materials[src]
        m.name = role
    else:
        m = bpy.data.materials.new(role)
    m.use_nodes = True
    mats[role] = m
    return m


face_role = {}  # object name → list of role per face
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = o.data
    roles = []
    for p in me.polygons:
        mat = src_mats[o.name][p.material_index] if p.material_index < len(src_mats[o.name]) else None
        roles.append(role_of(o, mat, o.name == 'Mesh_0' and p.index in floor_faces))
    uniq = sorted(set(roles))
    me.materials.clear()
    for r in uniq: me.materials.append(material_for(r))
    for p, r in zip(me.polygons, roles): p.material_index = uniq.index(r)
    face_role[o.name] = roles
log('roles', len(mats), sorted(mats))

# ------------------------------------------------------------------------------------------------ 3. the UVs
from PIL import Image
tile_mean = {}
for f in os.listdir(TILES):
    if f.endswith('.jpg'):
        a = np.asarray(Image.open(os.path.join(TILES, f)).convert('RGB'), dtype=np.float64) / 255
        tile_mean[f[:-4]] = tuple(a.reshape(-1, 3).mean(0))

AX = ((1, 2), (0, 2), (0, 1))  # the two axes across a face whose normal is along x, y, z
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = o.data
    keep = any(r in ('LIVE_screen', 'LIVE_board', 'map') for r in face_role[o.name])
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    uv = me.uv_layers[0]
    if 'lightmap' not in me.uv_layers: me.uv_layers.new(name='lightmap')
    if keep: continue
    mw = o.matrix_world; nm = mw.to_3x3()
    mn, mx = bbox(o); ext = mx - mn
    longest = max(range(3), key=lambda i: ext[i])
    jitter = (hash(o.name) % 997) / 997.0
    for p, r in zip(me.polygons, face_role[o.name]):
        d = role_def(r)
        n = nm @ p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a1, a2 = AX[ax]
        if d.get('fit'):
            # once over the face: v up the thing where it stands up, else along its length
            if ax != 2: u_ax, v_ax = (a1 if a1 != 2 else a2), 2
            else: u_ax, v_ax = (0, 1) if ext[0] >= ext[1] else (1, 0)
            for li in p.loop_indices:
                w = mw @ me.vertices[me.loops[li].vertex_index].co
                uv.data[li].uv = ((w[u_ax] - mn[u_ax]) / max(ext[u_ax], 1e-4), (w[v_ax] - mn[v_ax]) / max(ext[v_ax], 1e-4))
            continue
        s = d.get('scale', 1.0)
        u_ax, v_ax = (a1, a2) if a2 == longest else (a2, a1) if a1 == longest else (a1, a2)
        if r == 'floor' or ax == 2 and r in ('desk',): u_ax, v_ax = 0, 1
        off = 0 if r in ('floor', 'wall', 'gunwale', 'ceiling') else jitter
        for li in p.loop_indices:
            w = mw @ me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (w[u_ax] / s + off, w[v_ax] / s + off * 0.37)
log('tile UVs laid')

# the lightmap atlas: all objects packed together, islands sized by their area
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes: o.data.uv_layers.active = o.data.uv_layers['lightmap']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0,
                         correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')


def lm_weight(o):
    """The share of the atlas an object's square metre gets: the walls, decks and ceilings you walk past have the light's
    detail; furniture less; the small and the thin (books, wires, the railing's tubes) very little."""
    roles = set(r.split('-')[0] for r in face_role[o.name])
    mn, mx = bbox(o); ext = sorted(mx - mn)
    if o.name == 'railing' or roles <= {'rope'} or ext[1] < 0.03: return 0.12
    if roles & {'floor', 'wall', 'ceiling', 'roof', 'canvas', 'gunwale'}: return 1.0
    if 'hull' in roles: return 0.6
    if roles & {'book', 'label', 'glow', 'photo', 'paper'}: return 0.3
    if ext[2] < 0.4: return 0.35
    return 0.7


for o in meshes:
    uvl = o.data.uv_layers['lightmap'].data
    if not len(uvl): continue
    a = np.empty(len(uvl) * 2, dtype=np.float32); uvl.foreach_get('uv', a); a = a.reshape(-1, 2)
    c = a.mean(0)
    uvl.foreach_set('uv', ((a - c) * lm_weight(o) + c).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='ADD', margin=2.0 / SIZE, shape_method='AABB')
bpy.ops.object.mode_set(mode='OBJECT')
log('lightmap UVs packed')

# ------------------------------------------------------------------------------------------------ 4. light, per look
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = SAMPLES
sc.cycles.max_bounces = 4
sc.cycles.diffuse_bounces = 3
sc.render.bake.margin = 6
sc.cycles.sample_clamp_indirect = 3.0
sc.cycles.sample_clamp_direct = 8.0
LIGHT = {  # the paintings' light: vaporwave dusk from the side, pink-violet sky; retro a high warm sun, a pale sky
    'vaporwave': dict(sun=(-0.55, -0.7, 0.45), sun_col=(1.0, 0.74, 0.86), sun_e=3.2, sky=(0.78, 0.55, 0.92), sky_e=1.0),
    'retro':     dict(sun=(0.5, -0.35, 0.8), sun_col=(1.0, 0.9, 0.76), sun_e=3.6, sky=(0.74, 0.88, 0.88), sky_e=0.95),
}
sun_data = bpy.data.lights.new('sun', 'SUN')
sun = bpy.data.objects.new('sun', sun_data); coll.objects.link(sun)
world = bpy.data.worlds.new('sky'); world.use_nodes = True; sc.world = world
bg = world.node_tree.nodes['Background']

glass_objs = [o for o in meshes if any(r == 'glass' for r in face_role[o.name])]
# Cycles bakes one object in one pass; six hundred objects would be six hundred passes. So one copy of everything but
# the glass (the sun comes in through the windows), joined, is baked, then thrown away.
copies = []
for o in meshes:
    if o in glass_objs: continue
    c = o.copy(); c.data = o.data.copy(); coll.objects.link(c)
    c.matrix_world = o.matrix_world.copy(); c.parent = None
    c.matrix_world = o.matrix_world.copy()
    copies.append(c)
bpy.ops.object.select_all(action='DESELECT')
for c in copies: c.select_set(True)
bpy.context.view_layer.objects.active = copies[0]
with bpy.context.temp_override(active_object=copies[0], selected_editable_objects=copies, selected_objects=copies):
    bpy.ops.object.join()
bake_obj = bpy.context.view_layer.objects.active
bake_obj.name = 'bake'
bake_obj.data.uv_layers.active = bake_obj.data.uv_layers['lightmap']
log('joined for the bake', len(bake_obj.data.polygons), 'faces')


def set_bake_materials(look, img):
    for role, m in mats.items():
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.name.startswith('lightmap'): nt.nodes.remove(n)
        b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b is None:
            b = nt.nodes.new('ShaderNodeBsdfPrincipled')
            out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) or nt.nodes.new('ShaderNodeOutputMaterial')
            nt.links.new(b.outputs[0], out.inputs[0])
        for l in list(b.inputs['Base Color'].links): nt.links.remove(l)
        d = role_def(role)
        if d.get('keep'):
            col = (0.6, 0.6, 0.6)
        else:
            t = per_look(d['tile'], look)
            c = per_look(d['col'], look)
            col = tuple(lin(c)[i] * lin(tile_mean.get(t, WHITE))[i] for i in range(3))
        b.inputs['Base Color'].default_value = (*col, 1)
        b.inputs['Metallic'].default_value = 0.0  # light for a matte surface: the walk adds the shine
        b.inputs['Roughness'].default_value = 1.0
        glow = d.get('glow') or role in ('LIVE_screen', 'LIVE_board')
        b.inputs['Emission Color'].default_value = (*(col if glow else (0, 0, 0)), 1)
        b.inputs['Emission Strength'].default_value = 2.5 if glow else 0.0
        n = nt.nodes.new('ShaderNodeTexImage'); n.name = 'lightmap'; n.image = img
        nt.nodes.active = n


lightmaps = {}
for look in LOOKS:
    L = LIGHT[look]
    sun.rotation_euler = Vector(L['sun']).normalized().to_track_quat('Z', 'Y').to_euler()
    sun_data.energy = L['sun_e']; sun_data.color = L['sun_col']; sun_data.angle = math.radians(4)
    bg.inputs[0].default_value = (*L['sky'], 1); bg.inputs[1].default_value = L['sky_e']
    img = bpy.data.images.new(f'light-{look}', SIZE, SIZE, alpha=True, float_buffer=True)
    img.pixels.foreach_set(np.zeros(SIZE * SIZE * 4, dtype=np.float32))
    set_bake_materials(look, img)
    for o in meshes: o.hide_render = True
    bake_obj.hide_render = False
    bpy.ops.object.select_all(action='DESELECT')
    bake_obj.select_set(True)
    bpy.context.view_layer.objects.active = bake_obj
    log('baking', look, SIZE, 'px', SAMPLES, 'samples')
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, use_clear=False)
    px = np.empty(SIZE * SIZE * 4, dtype=np.float32); img.pixels.foreach_get(px)
    px = px.reshape(SIZE, SIZE, 4)[::-1]  # Blender's rows start at the bottom
    lightmaps[look] = px
    log('baked', look, 'mean light', float(px[..., :3][px[..., 3] > 0].mean()))


def finish_lightmap(px):
    """Quiet the bake's noise without bleeding across islands: a blur weighted by where the bake wrote; then encoded
    (light / 2, gamma 2.2) so the walk decodes pow(x, 2.2) * 2."""
    from scipy.ndimage import gaussian_filter
    rgb, a = px[..., :3].astype(np.float64), (px[..., 3] > 0).astype(np.float64)
    def blur(ch, r):
        return gaussian_filter(ch, r, mode='nearest')
    r = max(1.0, SIZE / 2048 * 2.0)
    wa = blur(a, r) + 1e-6
    out = np.stack([blur(rgb[..., i] * a, r) / wa for i in range(3)], -1)
    # fill what no island touched with the nearest written light, so mipmaps do not pull black in
    fill_r = 6
    for _ in range(3):
        wa2 = blur(a, fill_r) + 1e-6
        fill = np.stack([blur(out[..., i] * a, fill_r) / wa2 for i in range(3)], -1)
        out = np.where(a[..., None] > 0, out, fill)
        a = np.maximum(a, (wa2 > 0.02).astype(np.float64))
        fill_r *= 2
    enc = np.clip(out / 2.0, 0, 1) ** (1 / 2.2)
    return Image.fromarray((enc * 255 + 0.5).astype(np.uint8))


# ------------------------------------------------------------------------------------------------ 5. the glbs
tile_imgs = {name: bpy.data.images.load(os.path.join(TILES, f'{name}.jpg')) for name in tile_mean}
bpy.data.objects.remove(bake_obj, do_unlink=True)
for o in meshes: o.hide_render = False


def set_export_materials(look):
    for role, m in mats.items():
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.name.startswith('lightmap') or n.name.startswith('tile'): nt.nodes.remove(n)
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Emission Strength'].default_value = 0.0
        b.inputs['Emission Color'].default_value = (0, 0, 0, 1)
        d = role_def(role)
        if d.get('keep'):
            img = orig_img.get({'LIVE_screen': 'Material_11', 'LIVE_board': 'Material_35', 'map': 'Material_51'}[role])
            # (the importer named them after their material; the original image keeps its node)
            if img is None: continue
            t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'tile'; t.image = img
        else:
            t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'tile'; t.image = tile_imgs[per_look(d['tile'], look)]
        uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.name = 'tile uv'; uvn.uv_map = 'UVMap'
        nt.links.new(uvn.outputs[0], t.inputs[0])
        for l in list(b.inputs['Base Color'].links): nt.links.remove(l)
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])


def patch_glb(path, look, light_png):
    """Factors per role (colour, metal, roughness, glow, glass) and the look's lightmap as occlusion on TEXCOORD_1."""
    data = open(path, 'rb').read()
    magic, ver, total = struct.unpack('<III', data[:12])
    jlen, jtype = struct.unpack('<II', data[12:20])
    js = json.loads(data[20:20 + jlen])
    rest = data[20 + jlen:]
    blen, btype = struct.unpack('<II', rest[:8])
    binb = bytearray(rest[8:8 + blen])
    while len(binb) % 4: binb.append(0)
    off = len(binb)
    binb += light_png
    while len(binb) % 4: binb.append(0)
    js['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(light_png)})
    js['images'] = js.get('images', []) + [{'name': f'light-{look}', 'mimeType': 'image/jpeg', 'bufferView': len(js['bufferViews']) - 1}]
    js['samplers'] = js.get('samplers', []) + [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}]
    js['textures'] = js.get('textures', []) + [{'source': len(js['images']) - 1, 'sampler': len(js['samplers']) - 1}]
    li = len(js['textures']) - 1
    js['buffers'][0]['byteLength'] = len(binb)
    for m in js['materials']:
        role = m['name']
        d = role_def(role)
        pbr = m.setdefault('pbrMetallicRoughness', {})
        if d.get('keep'):
            pbr['baseColorFactor'] = [1, 1, 1, 1]
        else:
            pbr['baseColorFactor'] = [*lin(per_look(d['col'], look)), d.get('alpha', 1.0)]
        pbr['metallicFactor'] = float(per_look(d.get('metal', 0), look) or 0)
        pbr['roughnessFactor'] = float(d.get('rough', 0.8))
        m['doubleSided'] = True
        if d.get('alpha'): m['alphaMode'] = 'BLEND'
        if d.get('glow'): m['emissiveFactor'] = [1, 1, 1]
        m.pop('emissiveTexture', None)
        m['occlusionTexture'] = {'index': li, 'texCoord': 1}
        m['extras'] = {'role': role.split('-')[0]}
    jb = json.dumps(js, separators=(',', ':')).encode()
    while len(jb) % 4: jb += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(binb))
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb + struct.pack('<II', len(binb), 0x004E4942) + bytes(binb)
    open(path, 'wb').write(out)


import io
for look in LOOKS:
    set_export_materials(look)
    path = os.path.join(OUT, f'boat-{look}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='JPEG', export_image_quality=86,
                              export_texcoords=True, export_normals=True, export_materials='EXPORT', export_yup=True,
                              export_cameras=False, export_lights=False, export_apply=False, use_selection=False)
    buf = io.BytesIO()
    finish_lightmap(lightmaps[look]).save(buf, 'JPEG', quality=88)
    buf.seek(0)
    open(os.path.join(OUT, f'light-{look}.jpg'), 'wb').write(buf.getvalue())
    patch_glb(path, look, buf.getvalue())
    log('wrote', path, os.path.getsize(path) // 1024, 'KB')
