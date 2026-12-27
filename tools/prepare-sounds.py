# Cuts the parts the game needs out of the recordings in sounds-original/ and packs them into one small file.
#   python tools/prepare-sounds.py      (needs ffmpeg and numpy)
# All recordings are CC0. They are listed in the README.
import subprocess, os, glob
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SR = 44100
LIB = f'{ROOT}/sounds-original/library/Prepared SFX Library'; FS = f'{ROOT}/sounds-original/freesound'
cache = {}
def load(f):
    if f not in cache:
        path = f'{FS}/{f}.mp3' if '/' not in f else f'{LIB}/{f}.wav'
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True)
        cache[f] = np.frombuffer(r.stdout, 'f4').astype(float)
    return cache[f]
def highpass(x, hz):
    F = np.fft.rfft(x, len(x) * 2); f = np.fft.rfftfreq(len(x) * 2, 1 / SR); return np.fft.irfft(F * (f**4 / (f**4 + hz**4)))[:len(x)]
def shot(f, near, length): # start exactly on the bang
    x = load(f); a = int((near - .06) * SR); w = np.abs(x[a:a + int(.16 * SR)]); s = a + int(np.argmax(w > w.max() * .25)) - int(.002 * SR)
    return finish(x[s:s + int(length * SR)].copy(), .0015, length * .55, 35, 1)
def part(f, a, b, level=.8, tail=.08, head=.004): return finish(load(f)[int(a * SR):int(b * SR)].copy(), head, tail, 130, level)
def finish(x, head, tail, hz, level):
    x = highpass(x, hz); h, t = int(head * SR), int(tail * SR)
    x[:h] *= np.linspace(0, 1, h); x[-t:] *= np.linspace(1, 0, t) ** 1.6
    return x / np.abs(x).max() * level
near = {'pistol': ('Walther PPQ/X_39P', [1.41, 6.44, 10.66], .9), 'smg': ('Carl Gustav M45/G_31P', [.31, 3.5, 6.72], .65), 'rifle': ('AR-15/D_32P', [.7, 5.64], .95), 'shotgun': ('Nova/O_21P', [.43, 3.46], 1.3), 'sniper': ('Tikka/W_29P', [.57, 5.66], 1.8), 'lmg': ('AK-47/C_28P', [.61, 3.25, 6.02], .9)}
far = {'pistol': ('Walther PPQ/X_31P', [1.08, 5.24], 1.1), 'smg': ('Carl Gustav M45/G_20P', [.34, 2.25], .9), 'rifle': ('AR-15/D_24P', [.55, 3.91], 1.2), 'shotgun': ('Nova/O_17P', [.69, 3.71], 1.4), 'sniper': ('Tikka/W_24P', [.75, 5.38], 1.8), 'lmg': ('AK-47/C_31P', [.34, 4.4], 1.2)}
S = {}
for g, (f, at, n) in near.items(): S[g] = [shot(f, a, n) for a in at]
for g, (f, at, n) in far.items(): S[g + 'Far'] = [shot(f, a, n) for a in at]
S |= {
  'pistolOut': [part('pistol', 43.7, 44.2)], 'pistolIn': [part('pistol', 45.12, 45.95)], 'pistolRack': [part('pistol', 47.3, 48)],
  'dry': [part('pistol', 158.16, 158.5, .6), part('pistol', 147.84, 148.15, .6)],
  'smgOut': [part('ak', .05, .5)], 'smgIn': [part('ak', .85, 1.3)],
  'rifleOut': [part('m16', .14, .72)], 'rifleIn': [part('m16', 2.12, 2.8)], 'riflePull': [part('m16', 4.06, 4.5)], 'rifleGo': [part('m16', 4.8, 5.35)],
  'coverOpen': [part('m16', 3.08, 3.45)], 'coverShut': [part('m16', 3.62, 3.85)],
  'pump': [part('pump', 1.42, 2.25), part('pump', 3.26, 3.95), part('pump', 4.08, 4.86)],
  'shellIn': [part('bolt', 9, 9.65, .7), part('bolt', 12.8, 13.45, .7), part('bolt', 15.55, 16, .7)],
  'boltOpen': [part('bolt', 3.02, 3.75)], 'boltShut': [part('bolt', 20, 20.75)],
  'brass': [part('brass-tile', a, b, .5) for a, b in ((4.64, 5.25), (8.28, 8.9), (11.15, 11.9), (16.8, 17.35), (20.94, 21.7))] + [part('brass-concrete', a, b, .5) for a, b in ((2.3, 2.85), (9.9, 10.65))],
  'hull': [part('shell-12ga', 1.57, 2.02, .5), part('shell-12ga', 2.05, 2.95, .5)],
  'crack': [part('flyby', 1.36, 1.8), part('flyby', 3.02, 3.45), part('flyby', 5.14, 5.44)],
  'pin': [part('pin', 7.05, 7.95, .7)],
  'blast': [finish(load('blast')[:int(3.4 * SR)].copy(), .001, 2, 30, 1)],
  'bottle': [part('bottle', .3, 1.7, .9, .4)], 'whoosh': [finish(load('gasoline')[int(1.45 * SR):int(4.4 * SR)].copy(), .03, 2.2, 60, .8)],
  'burning': [part('crackle', 12.05, 19.4, .8, .8, .3)],
}
# One spike near the start: the game finds it, so it doesn't matter how much silence a phone's MP3 decoder adds.
out = [np.zeros(int(.1 * SR))]; out[0][-1] = 1; out.append(np.zeros(int(.5 * SR))); pos = sum(map(len, out)); spike = len(out[0]) - 1; table = {}
for name, clips in S.items():
    table[name] = []
    for c in clips: table[name].append([round((pos - spike) / SR, 4), round(len(c) / SR, 3), round(int(np.argmax(np.abs(c))) / SR, 3)]); gap = np.zeros(int(.06 * SR)); out += [c, gap]; pos += len(c) + len(gap)
x = np.concatenate(out).astype('f4') * .95
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', f'{ROOT}/public/sounds.mp3'], input=x.tobytes(), check=True)
with open(f'{ROOT}/src/clips.ts', 'w', newline='\n') as f:
    f.write('// Made by tools/prepare-sounds.py: where each recording sits in sounds.mp3, as [start, length, loudest moment] in seconds.\nexport const CLIPS = {\n' + ''.join(f'  {k}: {v},\n' for k, v in table.items()) + '} satisfies Record<string, [number, number, number][]>;\n')
print(len(S), 'sounds', sum(map(len, S.values())), 'clips', round(len(x) / SR, 1), 's', round(os.path.getsize(f'{ROOT}/public/sounds.mp3') / 1e6, 2), 'MB')
