"""Puts rendered frames onto one sheet each. Glow without smoke behind it is kept by giving it its own cover.
blender -b -P tools/pack-effects.py -- <work folder> <output folder>"""
import bpy, glob, os, sys
import numpy as np
work, out = sys.argv[sys.argv.index('--') + 1:]
os.makedirs(out, exist_ok=True)
CELL = 256
def small(a):  # 384 to 256, by area
    n = a.shape[0]; b = np.repeat(np.repeat(a, 2, 0), 2, 1); k = n * 2 // CELL
    return b.reshape(CELL, k, CELL, k, 4).mean((1, 3))
for what, across, down in (('boom', 8, 8), ('fire', 8, 3)):
    files = sorted(glob.glob(os.path.join(work, what + '-*.exr')))[:across * down + (8 if what == 'fire' else 0)]
    if not files: continue
    frames = []
    for f in files:
        im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'
        a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); a = small(a.reshape(im.size[1], im.size[0], 4)); bpy.data.images.remove(im)
        a[..., :3] = 1 - np.exp(-a[..., :3] * (1.15 if what == 'boom' else 0.8))  # soft shoulder, so the hot core keeps its colour
        edge = np.minimum(1, np.minimum.reduce([np.arange(CELL)[None, :] + np.zeros((CELL, 1)), CELL - 1 - np.arange(CELL)[None, :] + np.zeros((CELL, 1)), CELL - 1 - np.arange(CELL)[:, None] + np.zeros((1, CELL))]) / 26)
        foot = np.clip((np.arange(CELL)[:, None] - 6) / (30 if what == 'boom' else 44), 0, 1) ** 1.4  # row 0 is the floor: fade in, or it ends in a hard line
        frames.append(a * (edge * foot)[..., None])
    if what == 'fire':  # the end blends into the start, so it can loop
        n = across * down; tail = frames[n:]
        for i, t in enumerate(tail): k = (i + 1) / (len(tail) + 1); frames[i] = frames[i] * k + t * (1 - k)
        frames = frames[:n]
    sheet = np.zeros((down * CELL, across * CELL, 4), np.float32)
    for i, a in enumerate(frames):
        x, y = i % across, down - 1 - i // across; sheet[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = a
    rgb = np.clip(sheet[..., :3], 0, 1); srgb = np.where(rgb < .0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - .055)
    cover = np.clip(np.maximum(sheet[..., 3], srgb.max(-1)), 0, 1)
    done = np.dstack([np.where(cover[..., None] > .004, np.clip(srgb / np.maximum(cover, .004)[..., None], 0, 1), 0), cover]).astype(np.float32)
    im = bpy.data.images.new(what, across * CELL, down * CELL, alpha=True); im.alpha_mode = 'STRAIGHT'; im.pixels.foreach_set(done.ravel())
    im.file_format = 'WEBP'; im.filepath_raw = os.path.abspath(os.path.join(out, what + '.webp')); im.save(quality=66); print('SAVED', what, len(files))
