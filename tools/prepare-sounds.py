# Cuts the parts the game needs out of the recordings in sounds-original/ and packs them into one small file.
#   python tools/prepare-sounds.py      (needs ffmpeg and numpy)
# All recordings are CC0. Metal hits, skipping rounds and the push under each bang are made here and laid over them. They are listed in the README.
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
# A raw gunshot is one tiny spike and almost no body, which a phone speaker turns into a tick. These bring the body up to where an ear at the range would hear it.
rng = np.random.default_rng(7)
def lowpass(x, hz): return x - highpass(x, hz)
def swell(x, ms): # smoothed loudness
    n = max(1, int(ms / 1000 * SR)); return np.sqrt(np.convolve(x * x, np.ones(n) / n, 'same')) + 1e-5
def squeeze(x, amount, ms=6): e = swell(x, ms); y = x / np.maximum(e, e.max() * .004) ** amount; return y / np.abs(y).max()
def thump(n, top, low, decay): # the push of air, driven hard so small speakers carry its overtones
    t = np.arange(n) / SR; f = low + (top - low) * np.exp(-t * 28); return np.tanh(2.6 * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay)) * np.exp(-t / decay)
def punch(x, air, top, low, decay, echo, grip=.5, body=.34, bright=1900): # x: the bang; air: how much push; echo: how long it rolls away
    n = len(x); t = np.arange(n) / SR; roll = lowpass(rng.normal(size=n), bright); roll = highpass(roll / np.abs(roll).max(), 90) * np.clip((t - .012) / .03, 0, 1) * np.exp(-t / echo)
    y = squeeze(x, grip) * np.exp(-t / (echo * 1.3)) + air * thump(n, top, low, decay) + body * roll; y = np.tanh(2.3 * y / np.abs(y).max()); k = int(.12 * SR); y[-k:] *= np.linspace(1, 0, k) ** 1.5
    return y / np.abs(y).max() * .98
# Bullets on metal: a hard knock, then the shell ringing at the uneven pitches a struck plate has, with a real casing ting on top.
def ring(n, base, decay, bright):
    t = np.arange(n) / SR; y = np.zeros(n)
    for k, r in enumerate((1, 1.47, 2.09, 2.56, 3.39, 4.08, 5.21, 6.63, 7.9)):
        f = base * r * rng.uniform(.985, 1.015); a = bright ** k * rng.uniform(.6, 1.1)
        for off in (0, rng.uniform(2, 9)): y += a * .5 * np.sin(2 * np.pi * (f + off) * t + rng.uniform(0, 6)) * np.exp(-t / (decay / (1 + k * .45)))
    return y / np.abs(y).max()
def slow(x, k): return np.interp(np.arange(0, len(x) - 1, k), np.arange(len(x)), x)
def ting(base, decay, take):
    n = int(.62 * SR); t = np.arange(n) / SR; y = .75 * ring(n, base, decay, .8); hit = highpass(rng.normal(size=n), 900) * np.exp(-t / .0045); y += 1.1 * hit / np.abs(hit).max() + .5 * thump(n, 420, 190, .02)
    c = slow(part(*take, 1), .8)[:n]; y[:len(c)] += .45 * c; y = np.tanh(1.8 * y / np.abs(y).max()); y[-2000:] *= np.linspace(1, 0, 2000); return y / np.abs(y).max() * .95
def glance(top, end, length): # a round skipping off and spinning away
    n = int(length * SR); t = np.arange(n) / SR; f = end + (top - end) * np.exp(-t * 5) + 70 * np.sin(2 * np.pi * 31 * t); y = np.sin(2 * np.pi * np.cumsum(f) / SR + 1.4 * np.sin(2 * np.pi * np.cumsum(f * 1.51) / SR)); y *= np.clip(t / .012, 0, 1) * np.exp(-t / (length * .3)); air = highpass(rng.normal(size=n), 2500); y += .25 * air / np.abs(air).max() * np.exp(-t / .09); y[-2000:] *= np.linspace(1, 0, 2000); return y / np.abs(y).max() * .8
def scatter(n, count, spread, size): # broken parts coming down
    y = np.zeros(n)
    for _ in range(count):
        a = int((.16 + rng.exponential(spread)) * SR); c = ting(rng.uniform(500, 1500), rng.uniform(.04, .14), ('brass-concrete', 2.3, 2.85)) * rng.uniform(.25, 1); c = slow(c, rng.uniform(.75, 1.5))
        if a + len(c) < n: y[a:a + len(c)] += c * size
    return y
def boom(k, length, bits):
    x = slow(load('blast'), k); n = int(length * SR); x = np.pad(x[:n], (0, max(0, n - len(x)))); y = punch(x, .9, 170, 38, .22, length * .3) + scatter(n, bits, .35, .22) if bits else punch(x, 1.1, 130, 30, .34, length * .3)
    y = np.tanh(1.3 * y); y[-9000:] *= np.linspace(1, 0, 9000); return y / np.abs(y).max() * .98
def wreck(base): n = int(.95 * SR); y = ring(n, base, .16, .85) + 1.1 * thump(n, 210, 60, .07) + scatter(n, 6, .16, .5); y = np.tanh(1.7 * y / np.abs(y).max() * 1.2); y[-3000:] *= np.linspace(1, 0, 3000); return y / np.abs(y).max() * .95
BODY = {'pistol': (.8, 260, 85, .05, .13), 'smg': (.6, 280, 95, .04, .1), 'rifle': (.85, 230, 70, .06, .17), 'shotgun': (1.1, 190, 52, .1, .24), 'sniper': (1.1, 200, 48, .11, .34), 'lmg': (.95, 210, 60, .07, .18)}
near = {'pistol': ('Walther PPQ/X_39P', [1.41, 6.44, 10.66], .9), 'smg': ('Carl Gustav M45/G_31P', [.31, 3.5, 6.72], .65), 'rifle': ('AR-15/D_32P', [.7, 5.64], .95), 'shotgun': ('Nova/O_21P', [.43, 3.46], 1.3), 'sniper': ('Tikka/W_29P', [.57, 5.66], 1.8), 'lmg': ('AK-47/C_28P', [.61, 3.25, 6.02], .9)}
far = {'pistol': ('Walther PPQ/X_31P', [1.08, 5.24], 1.1), 'smg': ('Carl Gustav M45/G_20P', [.34, 2.25], .9), 'rifle': ('AR-15/D_24P', [.55, 3.91], 1.2), 'shotgun': ('Nova/O_17P', [.69, 3.71], 1.4), 'sniper': ('Tikka/W_24P', [.75, 5.38], 1.8), 'lmg': ('AK-47/C_31P', [.34, 4.4], 1.2)}
S = {}
for g, (f, at, n) in near.items(): S[g] = [punch(shot(f, a, n), *BODY[g], .74, .7, 3800) for a in at]
for g, (f, at, n) in far.items(): S[g + 'Far'] = [punch(shot(f, a, n), .35, *BODY[g][1:4], BODY[g][4] * 1.7) for a in at]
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
  'blast': [boom(1, 3.4, 0)], 'droneBoom': [boom(1.22, 2.3, 16), boom(1.38, 2.1, 13)], 'droneFall': [wreck(330), wreck(410)],
  'ting': [ting(b, d, ('brass-concrete', *q)) for b, d, q in ((880, .16, (2.3, 2.85)), (1130, .12, (9.9, 10.65)), (1390, .19, (2.3, 2.85)), (720, .1, (9.9, 10.65)), (1610, .14, (2.3, 2.85)), (990, .22, (9.9, 10.65)))],
  'glance': [glance(4300, 1500, .6), glance(3500, 1150, .75), glance(5000, 2100, .5)],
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
