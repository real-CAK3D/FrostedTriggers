# The pistol uses "specular/glossiness" materials. This makes the modern colour, roughness and metal pictures.
import sys; sys.path.append('C:/Users/CAK3D/AppData/Roaming/Python/Python313/site-packages')
import json, struct, io, os
import numpy as np
from PIL import Image
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
b = open(f'{R}/models-original/sig_sauer_p229_legion.glb', 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); data = b[28 + n:]
def img(t):
    v = j['bufferViews'][j['images'][j['textures'][t]['source']]['bufferView']]; o = v.get('byteOffset', 0); return Image.open(io.BytesIO(data[o:o + v['byteLength']]))
m = j['materials'][0]; sg = m['extensions']['KHR_materials_pbrSpecularGlossiness']; print(json.dumps(m)[:600])
size = (2048, 2048); d = np.asarray(img(sg['diffuseTexture']['index']).convert('RGB').resize(size), float) / 255; s = np.asarray(img(sg['specularGlossinessTexture']['index']).convert('RGBA').resize(size), float) / 255
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
D, P = lin(d), lin(s[..., :3]); metal = np.clip((P.max(-1) - .05) / .12, 0, 1)
base = D * (1 - metal[..., None]) + np.maximum(P, D) * metal[..., None]; gloss = s[..., 3] * sg.get('glossinessFactor', 1)
print('spec', P.mean(), 'gloss', gloss.mean(), 'metal', metal.mean())
os.makedirs(f'{R}/.shots/tex', exist_ok=True); Q = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8'))
Q(srgb(base)).save(f'{R}/.shots/tex/base.png'); Q(np.dstack([np.ones(size), 1 - gloss, metal])).save(f'{R}/.shots/tex/orm.png'); img(m['normalTexture']['index']).convert('RGB').resize(size).save(f'{R}/.shots/tex/normal.png')
