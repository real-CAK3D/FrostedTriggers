"""Simulates and renders the explosion and the fire as frames for the game.
blender -b -P tools/render-effects.py -- <boom|fire> <work folder> [resolution] [samples]
Then: blender -b -P tools/pack-effects.py -- <work folder> public/fx"""
import bpy, math, os, random, sys
what, work, *more = sys.argv[sys.argv.index('--') + 1:]
RES = int(more[0]) if more else 112
SAMPLES = int(more[1]) if len(more) > 1 else 24
boom = what == 'boom'
FRAMES = 64 if boom else 110
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.frame_start, s.frame_end = 1, FRAMES
s.render.fps = 30
random.seed(4)

# The box the gas lives in. Explosion: 4 wide and 4 tall. Fire: 1.6 wide and 2.4 tall.
size = (4, 4, 4) if boom else (1.6, 1.6, 2.6)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, size[2] / 2 - 0.05)); box = bpy.context.object
box.scale = size; bpy.ops.object.transform_apply(location=False, scale=True)
box.modifiers.new('Fluid', 'FLUID').fluid_type = 'DOMAIN'
d = box.modifiers['Fluid'].domain_settings
d.domain_type = 'GAS'; d.resolution_max = RES; d.use_adaptive_domain = False
d.cache_directory = os.path.join(work, 'cache-' + what); d.cache_type = 'ALL'; d.cache_frame_start, d.cache_frame_end = 1, FRAMES
d.vorticity = 0.35 if boom else 0.12
d.alpha, d.beta = (0.6, 1.6) if boom else (0.3, 2.2)
d.burning_rate = 0.55 if boom else 0.95
d.flame_smoke = 1.4 if boom else 0.25; d.flame_vorticity = 0.7 if boom else 0.5
d.flame_max_temp = 3.2 if boom else 2.4; d.flame_ignition = 1.3
d.use_dissolve_smoke = True; d.dissolve_speed = 95 if boom else 18
d.use_collision_border_bottom = True

def flow(at, r, push, fuel, off):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=at); o = bpy.context.object
    o.modifiers.new('Fluid', 'FLUID').fluid_type = 'FLOW'
    f = o.modifiers['Fluid'].flow_settings
    f.flow_type = 'BOTH' if boom else 'FIRE'; f.flow_behavior = 'INFLOW'; f.fuel_amount = fuel; f.density = 1; f.temperature = 2
    f.surface_distance = 0.6
    f.use_initial_velocity = True; f.velocity_normal = push[0]; f.velocity_coord = push[1]
    t = bpy.data.textures.new('n', 'CLOUDS'); t.noise_scale = 0.35 if boom else 0.22; t.contrast = 1.8
    f.use_texture = True; f.noise_texture = t; f.texture_map_type = 'AUTO'; f.texture_size = 1
    if off:
        f.use_inflow = True; f.keyframe_insert('use_inflow', frame=off); f.use_inflow = False; f.keyframe_insert('use_inflow', frame=off + 1)
    else:
        for k in range(0, FRAMES + 1, 5): f.texture_offset = k * 0.09; f.keyframe_insert('texture_offset', frame=k)
    o.hide_render = True
if boom:
    flow((0, 0, 0.34), 0.42, (6, (0, 0, 3.2)), 2.8, 5)
    for i in range(7):
        a = i / 7 * math.tau + random.random() * 0.6
        flow((math.cos(a) * 0.42, math.sin(a) * 0.42, 0.3 + random.random() * 0.3), 0.13 + random.random() * 0.09, (2, (math.cos(a) * 9, math.sin(a) * 9, 3 + random.random() * 7)), 2.2, 4 + i % 3)
else:
    for i in range(5):
        a = i / 5 * math.tau; flow((math.cos(a) * 0.3, math.sin(a) * 0.26, 0.05), 0.15 + random.random() * 0.06, (0.2, (0, 0, 0.7)), 1.1, 0)

# Gas that glows by heat, over soot that catches the light.
m = bpy.data.materials.new('gas'); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; n.clear()
out = n.new('ShaderNodeOutputMaterial'); v = n.new('ShaderNodeVolumePrincipled'); l.new(v.outputs[0], out.inputs['Volume'])
v.inputs['Color'].default_value = (0.20, 0.17, 0.15, 1) if boom else (0.05, 0.045, 0.04, 1); v.inputs['Anisotropy'].default_value = 0.25
dens = n.new('ShaderNodeAttribute'); dens.attribute_name = 'density'; dm = n.new('ShaderNodeMath'); dm.operation = 'MULTIPLY'; dm.inputs[1].default_value = 24 if boom else 1.2
l.new(dens.outputs['Fac'], dm.inputs[0]); l.new(dm.outputs[0], v.inputs['Density']); v.inputs['Density Attribute'].default_value = ''
fl = n.new('ShaderNodeAttribute'); fl.attribute_name = 'flame'
ramp = n.new('ShaderNodeValToRGB'); e = ramp.color_ramp.elements
e[0].position = 0.02; e[0].color = (0, 0, 0, 1); e[1].position = 1; e[1].color = (1, 0.82, 0.48, 1)
for p, c in ((0.16, (0.45, 0.03, 0.002, 1)), (0.4, (1, 0.17, 0.012, 1)), (0.7, (1, 0.45, 0.09, 1))): x = e.new(p); x.color = c
l.new(fl.outputs['Fac'], ramp.inputs[0]); l.new(ramp.outputs[0], v.inputs['Emission Color'])
em = n.new('ShaderNodeMath'); em.operation = 'MULTIPLY'; em.inputs[1].default_value = 22 if boom else 34; l.new(fl.outputs['Fac'], em.inputs[0]); l.new(em.outputs[0], v.inputs['Emission Strength'])
box.data.materials.clear(); box.data.materials.append(m)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 3.7 if boom else 2.4
cam.location = (0, -12, 1.75 if boom else 1.15); cam.rotation_euler = (math.radians(90), 0, 0)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.4; sun.rotation_euler = (math.radians(38), math.radians(24), 0); s.collection.objects.link(sun)
w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.62, 0.7, 0.8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.7

s.render.engine = 'CYCLES'; c = s.cycles; c.samples = SAMPLES; c.use_denoising = True; c.volume_bounces = 1; c.max_bounces = 3
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
    try: prefs.compute_device_type = kind; prefs.get_devices()
    except Exception: continue
    if any(x.type == kind for x in prefs.devices):
        for x in prefs.devices: x.use = x.type == kind
        c.device = 'GPU'; print('DEVICE', kind); break
else: print('DEVICE CPU')
s.render.resolution_x = s.render.resolution_y = 384; s.render.film_transparent = True
s.view_settings.view_transform = 'Standard'
s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_mode = 'RGBA'; s.render.image_settings.color_depth = '16'
bpy.context.view_layer.objects.active = box
bpy.ops.fluid.bake_all(); print('BAKED', flush=True)
s.render.filepath = os.path.join(work, what + '-'); s.frame_step = 1 if boom else 2
if not boom: s.frame_start = 46
only = os.environ.get('ONLY')
if only:
    for f in map(int, only.split(',')): s.frame_set(f); s.render.filepath = os.path.join(work, f'{what}-{f:04d}.exr'); bpy.ops.render.render(write_still=True)
else: bpy.ops.render.render(animation=True)
