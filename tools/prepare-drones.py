# Turns the downloaded drone models into small ones for the game.
#   blender -b --factory-startup -P tools/prepare-drones.py -- walker
# Result: public/guns/<name>.glb, in metres, facing the player, origin in the middle of the body, fans named blade.
import bpy, sys, os
import mathutils as mu
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name = sys.argv[sys.argv.index('--') + 1]
G = {'walker': dict(file='buster_drone', scale=.42, at=(.04, .6, .38), tex=1024, faces=26000), 'fighter': dict(file='sci_fi_fighter_drone_3d_model', scale=.17, at=(.03, 0, 0), tex=384, faces=20000)}[name]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f"{ROOT}/models-original/{G['file']}.glb")
S = bpy.context.scene; S.frame_set(int(S.frame_end)); bpy.context.view_layer.update()
meshes = lambda: [o for o in S.objects if o.type == 'MESH']
for o in meshes(): # the floor and sky it was shown on
    if any(k in o.name for k in ('Scheibe', 'Himmel')): bpy.data.objects.remove(o)
where = {o: o.matrix_world.copy() for o in meshes()}
M = mu.Matrix.Scale(G['scale'], 4) @ mu.Matrix.Translation(-mu.Vector(G['at']))
for o, m in where.items():
    o.animation_data_clear(); o.parent = None; o.data = o.data.copy(); o.shape_key_clear(); o.data.transform(M @ m); o.matrix_world = mu.Matrix.Identity(4)
    if (M @ m).determinant() < 0: o.data.flip_normals()
for o in [o for o in S.objects if o.type != 'MESH']: bpy.data.objects.remove(o)
fans = [o for o in meshes() if 'Blade' in o.name]; body = [o for o in meshes() if o not in fans]
def join(os_, n):
    bpy.ops.object.select_all(action='DESELECT')
    for o in os_: o.select_set(True)
    bpy.context.view_layer.objects.active = os_[0]
    if len(os_) > 1: bpy.ops.object.join()
    os_[0].name = os_[0].data.name = n; return os_[0]
hull = join(body, 'hull')
have = sum(len(p.vertices) - 2 for p in hull.data.polygons)
if have > G['faces']:
    d = hull.modifiers.new('d', 'DECIMATE'); d.ratio = G['faces'] / have; bpy.ops.object.modifier_apply(modifier='d')
for o in fans: # spin around the fan's own axle
    P = np.array([v.co for v in o.data.vertices]); c = (P.min(0) + P.max(0)) / 2; axle = mu.Vector(np.linalg.svd(P - P.mean(0), full_matrices=False)[2][2]); axle = axle if axle.z > 0 else -axle
    turn = mu.Vector((0, 0, 1)).rotation_difference(axle).to_matrix().to_4x4(); T = mu.Matrix.Translation(c) @ turn
    o.data.transform(T.inverted()); o.matrix_world = T; o.name = o.data.name = 'blade'
for m in bpy.data.materials:
    m.blend_method = 'OPAQUE'
    if not m.use_nodes or 'Principled BSDF' not in m.node_tree.nodes: continue
    p = m.node_tree.nodes['Principled BSDF'].inputs
    for l in list(p['Alpha'].links): m.node_tree.links.remove(l) # solid, so parts never vanish behind each other
    p['Alpha'].default_value = 1
    if m.name == 'Screen': # the lens glows, so you can see where it is looking
        for k in ('Base Color', 'Emission Color'):
            for l in list(p[k].links): m.node_tree.links.remove(l)
        p['Base Color'].default_value = (.05, .008, 0, 1); p['Emission Color'].default_value = (1, .1, .015, 1); p['Emission Strength'].default_value = 2.2
for i in bpy.data.images:
    if i.size[0] and max(i.size) > G['tex']: i.scale(G['tex'], G['tex'])
out = f'{ROOT}/public/guns/{name}.glb'
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='WEBP', export_image_quality=82, export_animations=False)
P = np.array([o.matrix_world @ v.co for o in meshes() for v in o.data.vertices])
print('INFO', name, sum(len(p.vertices) - 2 for o in meshes() for p in o.data.polygons), 'triangles', round(os.path.getsize(out) / 1e6, 2), 'MB', P.min(0).round(2), P.max(0).round(2), [m.name for m in hull.data.materials])
