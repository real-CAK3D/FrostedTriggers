# Turns the downloaded grenade models into small ones for the game.
#   blender -b --factory-startup -P tools/prepare-grenades.py -- frag
# Result: public/guns/<name>.glb, standing upright, in metres, with the origin in the middle.
import bpy, sys, os
import mathutils as mu
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name = sys.argv[sys.argv.index('--') + 1]
G = {'frag': dict(file='m67', tall=.096), 'flash': dict(file='flashbang_grenade', tall=.14), 'fire': dict(file='molotov_cocktail', tall=.25)}[name]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f"{ROOT}/models-original/{G['file']}.glb")
S = bpy.context.scene
meshes = lambda: [o for o in S.objects if o.type == 'MESH']
pts = lambda os_: np.array([o.matrix_world @ v.co for o in os_ for v in o.data.vertices])
for o in meshes(): m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m
for o in [o for o in S.objects if o.type != 'MESH']: bpy.data.objects.remove(o)
for o in meshes():
    P = pts([o]); print('PART', o.name, len(o.data.polygons), P.min(0).round(3), P.max(0).round(3))
if name == 'frag': # the file holds one with the pin in and one pulled apart: keep the first
    spoon = {k: pts([o for o in meshes() if o.name.startswith('m67_spoon') and ('.001' in o.name) == k])[:, 2].min() for k in (False, True)}
    for o in meshes():
        if ('.001' in o.name) != (spoon[True] < spoon[False]): bpy.data.objects.remove(o)
if name == 'fire': # its flat pictures of flames go: the game draws its own
    for o in meshes():
        if o.name.startswith('Png'): bpy.data.objects.remove(o)
for o in meshes(): o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = mu.Matrix.Identity(4)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes(): o.select_set(True)
bpy.context.view_layer.objects.active = meshes()[0]
if len(meshes()) > 1: bpy.ops.object.join()
o = meshes()[0]; o.name = o.data.name = name
if name == 'fire': # it leans in its file: stand it up along the bottle
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=max(o.dimensions) * 1e-5); bm.verts.ensure_lookup_table(); seen, best = set(), []
    for v in bm.verts:
        if v in seen: continue
        st, isl = [v], []; seen.add(v)
        while st:
            q = st.pop(); isl.append(q)
            for e in q.link_edges:
                w = e.other_vert(q)
                if w not in seen: seen.add(w); st.append(w)
        P = np.array([q.co[:] for q in isl]); 
        if len(P) > 50: print('ISLAND', len(P), P.min(0).round(3), P.max(0).round(3))
        if not len(best) or np.linalg.norm(np.ptp(P, 0)) > np.linalg.norm(np.ptp(best, 0)): best = P
    bm.free(); c = best.mean(0); axis = np.linalg.svd(best - c, full_matrices=False)[2][0]; t = (best - c) @ axis
    far = np.linalg.norm((best - c) - np.outer(t, axis), axis=1); mid = (t.max() + t.min()) / 2
    if far[t > mid].max() > far[t < mid].max(): axis = -axis # the neck is the narrow end
    o.data.transform(mu.Vector(axis).rotation_difference(mu.Vector((0, 0, 1))).to_matrix().to_4x4() @ mu.Matrix.Translation(-mu.Vector(c)))
P = pts([o]); lo, hi = P.min(0), P.max(0); k = G['tall'] / (hi[2] - lo[2])
o.data.transform(mu.Matrix.Scale(k, 4) @ mu.Matrix.Translation(-mu.Vector((lo + hi) / 2)))
for i in bpy.data.images:
    if not i.size[0]: continue
    if max(i.size) > 1024: i.scale(1024, 1024)
if name == 'fire': # paint out the beer label and the printed cap
    m = o.data.materials[0]; done = set()
    def tex(sock):
        s = m.node_tree.nodes['Principled BSDF'].inputs[sock]
        while s.links:
            n = s.links[0].from_node
            if n.type == 'TEX_IMAGE': return n.image
            s = next(q for q in n.inputs if q.links)
    i = tex('Base Color'); w, h = i.size; a = np.empty(len(i.pixels), 'f'); i.pixels.foreach_get(a); a = a.reshape(h, w, -1)[::-1].copy(); c = a[..., :3]
    y, x = np.mgrid[0:h, 0:w] / h; brown = np.median(c[int(.3 * h):int(.55 * h), int(.3 * w):int(.5 * w)].reshape(-1, 3), 0)
    grain = c[int(.33 * h):int(.33 * h) + int(.23 * h), int(.29 * w):int(.29 * w) + int(.22 * w)]
    label = ((x > .337) & (x < .53) & (y > .075) & (y < .295)) | ((x > .131) & (x < .175) & (y > .11) & (y < .255))
    yy, xx = np.nonzero(label); c[yy, xx] = grain[yy % len(grain), xx % grain.shape[1]]
    blue = (c[..., 2] > c[..., 0] * 1.12) | ((c.min(-1) > .72) & (y > .28)); 
    for _ in range(4): blue = blue | np.roll(blue, 1, 0) | np.roll(blue, -1, 0) | np.roll(blue, 1, 1) | np.roll(blue, -1, 1)
    c[blue] = np.array([.30, .29, .27]) * (.55 + .9 * c[blue].min(-1, keepdims=True))
    a[..., :3] = c; i.pixels.foreach_set(a[::-1].ravel()); i.update(); i.pack(); print('LABEL painted', brown.round(2), int(blue.sum()))
if name == 'fire': # the bag shows the bottle and the rag before they are put together, so keep them as two parts
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-6); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    parts = meshes(); cloth = max(parts, key=lambda q: len(q.data.vertices))
    for q in parts: q.select_set(q is not cloth)
    bpy.context.view_layer.objects.active = next(q for q in parts if q is not cloth); bpy.ops.object.join()
    b = bpy.context.view_layer.objects.active; b.name = b.data.name = 'bottle'; cloth.name = cloth.data.name = 'rag'
    print('INFO parts', [(q.name, len(q.data.polygons)) for q in meshes()])
bpy.ops.export_scene.gltf(filepath=f'{ROOT}/public/guns/{name}.glb', export_format='GLB', export_image_format='WEBP', export_image_quality=86, export_animations=False)
P = pts(meshes()); print('INFO', name, sum(len(q.data.polygons) for q in meshes()), 'faces', round(os.path.getsize(f'{ROOT}/public/guns/{name}.glb') / 1e6, 2), 'MB', P.min(0).round(3), P.max(0).round(3))
