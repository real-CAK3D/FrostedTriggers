# Turns the downloaded models into small, phone-friendly ones with named moving parts.
#   blender -b --factory-startup -P tools/prepare-guns.py -- pistol
# Result: public/guns/<name>.glb, in metres, pointing along -Z, origin at the trigger.
import bpy, sys, math, os, json
import mathutils as mu
import numpy as np
# Brand names and serial numbers, smoothed over. Left, right, top, bottom as fractions of the picture.
px = lambda *r: tuple(v / 1900 for v in r)
MARKS = {
  'pistol': [px(436, 460, 280, 355), px(484, 526, 200, 415), px(1000, 1090, 824, 892), px(955, 1140, 1262, 1316), px(786, 897, 1225, 1255), px(935, 1160, 1494, 1550), px(1646, 1718, 955, 1102)],
  '12gauge_federal': [(.14, .66, .055, .40)],
  'R870': [(.545, .58, .32, .45), (.585, .615, .445, .58), (.13, .16, .50, .685), (.892, .93, .445, .585)],
  'Lower_1': [(.20, .32, .095, .185), (.21, .32, .44, .56)],
  'Handguard_Short': [(.69, .76, .70, .77)],
  'Upper.001': [(.385, .665, .515, .58), (.735, .905, .515, .58)],
  'Base.001': [(.07, .17, .155, .24), (.07, .17, .415, .50)],
  'Pistol_grip_ar15_magpul.001': [(.56, .78, .75, .835), (.62, .83, .925, .98)],
  'Mag_ar15_pmag_gen2_30': [(.035, .29, .065, .28), (.035, .095, .53, .75), (.24, .35, .665, .725), (.58, .82, .805, .865)],
  'Charge_Handle_ar15_Qraptor': [(.13, .66, .335, .395), (0, .055, .34, .39), (.795, .92, .54, .65), (0, .115, .77, .815)],
}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name = sys.argv[sys.argv.index('--') + 1]
G = {
  'pistol': dict(file='sig_sauer_p229_legion', scale=.0235, turn=0, trigger='p229L_trigger_', drop=['2_'], tex=2048,
    parts={'slide': ['p229Lslide'], 'mag': ['p229L_mag', 'p229L_rounds']}),
  'smg': dict(file='mp5_submachine_gun', scale=1, turn=180, trigger='Trigger_low', tex=2048,
    parts={'slide': ['Bolt_low'], 'mag': ['Mag_low'], 'handle': ['CH_low']}),
  'rifle': dict(file='q_honey_badger_remake_ver_1.4', scale=1.12, turn=90, at=(-.062, .02, .035), tex=1024, small=['Q_Barrel', 'nut', 'Gas', 'Muzzle'],
    parts={'slide': ['carrier'], 'mag': ['Mag_ar15'], 'handle': ['Charge_Handle']}),
  'shotgun': dict(file='remington_870_police_magnum_12_gauge_shotgun', scale=.1, turn=0, tex=2048, parts={'slide': ['pump'], 'mag': ['shell']}),
  'sniper': dict(file='sniper', scale=.0072, turn=180, trigger='trigger_sniper', tex=2048, parts={'slide': ['bolt_sniper', 'boltback'], 'mag': ['mag_sniper', 'bullet_sniper']}),
  'lmg': dict(file='lmg', scale=1, turn=180, trigger='trigger_minimi', tex=2048,
    parts={'slide': ['bolt_minimi'], 'mag': ['mag_minimi', 'bullet'], 'cover': ['cover_minimi', 'loaderlid']}),
}[name]
bpy.ops.wm.read_factory_settings(use_empty=True)
src = f"{ROOT}/models-original/{G['file']}.glb"
bpy.ops.import_scene.gltf(filepath=src)
S = bpy.context.scene
meshes = lambda: [o for o in S.objects if o.type == 'MESH']
def bounds(os_):
    P = np.array([o.matrix_world @ v.co for o in os_ for v in o.data.vertices]); return P.min(0), P.max(0)
def pick(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def split(o, weld):
    pick(o); before = set(meshes())
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=weld)
    bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    return [o] + [q for q in meshes() if q not in before]

for o in meshes():
    m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m
for d in G.get('drop', []):
    for o in meshes():
        if d in o.name: bpy.data.objects.remove(o)
for o in [o for o in S.objects if o.type != 'MESH']: bpy.data.objects.remove(o)

if name == 'shotgun':
    for o in meshes():
        if o.name.startswith('Object_3'): bpy.data.objects.remove(o)
        elif o.name.startswith('Object_2'): o.name = 'shell'
    for q in split(max(meshes(), key=lambda o: len(o.data.vertices)), .0002):
        lo, hi = bounds([q])
        if (1.3 < lo[1] and hi[1] < 3.45) or (-.6 < lo[1] < -.2 and hi[1] < .3 and lo[2] > .45) or (lo[1] < -.2 and 1.4 < hi[1] < 1.5): q.name = 'pump'
        elif -1.4 < lo[1] and hi[1] < -1.15 and hi[2] < .25: trig = q
if name == 'rifle':
    for q in split([o for o in meshes() if 'Bolt_LP3' in o.name][0], .00002):
        lo, hi = bounds([q]); 
        if lo[2] > .045: q.name = 'carrier'

# Same direction, size and origin for every weapon.
if 'trigger' in G: lo, hi = bounds([o for o in meshes() if G['trigger'] in o.name])
elif name == 'shotgun': lo, hi = bounds([trig])
if 'at' in G: origin = mu.Vector(G['at'])
else: origin = mu.Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]))
M = mu.Matrix.Rotation(math.radians(G['turn']), 4, 'Z') @ mu.Matrix.Scale(G['scale'], 4) @ mu.Matrix.Translation(-origin)
for o in meshes(): o.data = o.data.copy(); o.data.transform(M @ o.matrix_world); o.matrix_world = mu.Matrix.Identity(4)
if name == 'rifle': # it sits crooked in its file: straighten it by its barrel and magazine
    pts = lambda key: np.array([v.co for o in meshes() if key in o.name for v in o.data.vertices])
    turn = lambda R: [o.data.transform(R) for o in meshes()]
    B = pts('Barrel_7'); axis = np.linalg.svd(B - B.mean(0), full_matrices=False)[2][0]; axis = mu.Vector(axis * np.sign(axis[1]))
    turn(axis.rotation_difference(mu.Vector((0, 1, 0))).to_matrix().to_4x4())
    X = pts('Mag_ar15'); wide = lambda d: np.ptp(X[:, 0] * math.cos(math.radians(d)) + X[:, 2] * math.sin(math.radians(d)))
    roll = min(np.arange(-40, 40, .1), key=wide); turn(mu.Matrix.Rotation(math.radians(roll), 4, 'Y'))
    B = pts('Barrel_7'); dx = -(B[:, 0].min() + B[:, 0].max()) / 2; turn(mu.Matrix.Translation((dx, 0, 0)))
    print('STRAIGHT axis', [round(float(v), 3) for v in axis], 'roll', round(float(roll), 1), 'dx', round(float(dx), 4))
    for o in meshes(): lo, hi = bounds([o]); print('PART', o.name, len(o.data.polygons), lo.round(3), hi.round(3))

if name == 'pistol': # this one stores its materials in an older style, converted by tools/convert-pistol.py
    mat = bpy.data.materials.new('pistol'); mat.use_nodes = True; N = mat.node_tree; b = N.nodes['Principled BSDF']
    def img(f, data):
        t = N.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{ROOT}/.shots/tex/{f}.png'); t.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return t
    N.links.new(img('base', 0).outputs[0], b.inputs['Base Color'])
    sep = N.nodes.new('ShaderNodeSeparateColor'); N.links.new(img('orm', 1).outputs[0], sep.inputs[0])
    N.links.new(sep.outputs[1], b.inputs['Roughness']); N.links.new(sep.outputs[2], b.inputs['Metallic'])
    nm = N.nodes.new('ShaderNodeNormalMap'); N.links.new(img('normal', 1).outputs[0], nm.inputs['Color']); N.links.new(nm.outputs[0], b.inputs['Normal'])
    for o in meshes(): o.data.materials.clear(); o.data.materials.append(mat)

for i in list(bpy.data.images): # grey-only pictures can't be saved as WebP, so give them three channels
    if not i.size[0]: continue
    print('IMG', i.name, tuple(i.size), i.channels, i.depth)
    if i.channels >= 3 and i.depth >= 24: continue
    px = np.empty(len(i.pixels), 'f'); i.pixels.foreach_get(px); px = px.reshape(-1, i.channels)
    n = bpy.data.images.new(i.name + '_rgb', *i.size); n.colorspace_settings.name = i.colorspace_settings.name
    n.pixels.foreach_set(np.hstack([px[:, :1]] * 3 + [np.ones((len(px), 1), 'f')]).ravel()); n.pack()
    for m in bpy.data.materials:
        for d in (m.node_tree.nodes if m.node_tree else []):
            if d.type == 'TEX_IMAGE' and d.image == i: d.image = n
for i in bpy.data.images:
    if not i.size[0]: continue
    want = G['tex']
    if any(k.lower() in m.name.lower() for k in G.get('small', []) for m in bpy.data.materials if m.use_nodes and m.node_tree for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image == i): want //= 2
    if max(i.size) > want: k = want / max(i.size); i.scale(int(i.size[0] * k), int(i.size[1] * k))

for m in bpy.data.materials:
    rects = MARKS.get(m.name)
    if not rects or not m.node_tree: continue
    for i in {n.image for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}:
        w, h = i.size; a = np.empty(len(i.pixels), 'f'); i.pixels.foreach_get(a); a = a.reshape(h, w, -1)[::-1].copy()
        for l, r, t, b_ in rects:
            x0, x1, y0, y1 = max(1, int(l * w)), min(w - 2, int(r * w)), max(1, int(t * h)), min(h - 2, int(b_ * h))
            # Fill from the four edges, nearest edge counting most, so the patch blends in.
            u = np.linspace(0, 1, x1 - x0)[None, :, None]; v = np.linspace(0, 1, y1 - y0)[:, None, None]
            side = a[y0:y1, x0 - 1][:, None] * (1 - u) + a[y0:y1, x1][:, None] * u; tall = a[y0 - 1, x0:x1][None] * (1 - v) + a[y1, x0:x1][None] * v
            ws, wt = 1 / (np.minimum(u, 1 - u) * (x1 - x0) + 1), 1 / (np.minimum(v, 1 - v) * (y1 - y0) + 1)
            a[y0:y1, x0:x1] = (side * ws + tall * wt) / (ws + wt)
        if m.name == '12gauge_federal': # the stamped base: reuse the plain one next to it
            y0, y1, x0, x1 = int(.64 * h), int(.925 * h), int(.27 * w), int(.535 * w); d = int(.265 * w); a[y0:y1, x0:x1] = a[y0:y1, x0 - d:x1 - d]
        i.pixels.foreach_set(a[::-1].ravel()); i.update(); i.pack()
        print('CLEANED', m.name, i.name)

groups = {}
for o in meshes():
    part = next((p for p, keys in G['parts'].items() if any(o.name.startswith(k) or k in o.name for k in keys)), 'body')
    groups.setdefault(part, []).append(o)
info = {}
for part, os_ in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in os_: o.select_set(True)
    bpy.context.view_layer.objects.active = os_[0]
    if len(os_) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = part; o.data.name = part
    lo, hi = [[float(v) for v in b] for b in bounds([o])]; info[part] = dict(tris=sum(len(p.vertices) - 2 for p in o.data.polygons), x=[round(lo[0], 3), round(hi[0], 3)], y=[round(lo[2], 3), round(hi[2], 3)], z=[round(-hi[1], 3), round(-lo[1], 3)])
bpy.ops.export_scene.gltf(filepath=f'{ROOT}/public/guns/{name}.glb', export_format='GLB', export_image_format='WEBP', export_image_quality=86, export_animations=False, export_tangents=False)
print('INFO', name, round(os.path.getsize(f'{ROOT}/public/guns/{name}.glb') / 1e6, 1), 'MB', json.dumps(info))
