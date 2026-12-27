"""Writes the game's music: python tools/make-music.py [track ...]
Every note is composed here and every sound is made with plain sums, so nothing is borrowed from anyone.
Each piece is built on a loop: anything that rings past the end carries on at the start, so it repeats without a seam."""
import os, subprocess, sys, tempfile, wave
from multiprocessing import Pool
import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR, HERE = 44100, os.path.dirname(os.path.abspath(__file__))
OUT, LIST = os.path.join(HERE, '..', 'public', 'music'), os.path.join(HERE, '..', 'src', 'tunes.ts')
PAD = 0.1  # seconds of the loop repeated at each end, because phones add silence to the front of an MP3
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda sec: np.arange(int(sec * SR)) / SR
def filt(x, kind, f, order=2): return sosfilt(butter(order, np.array(f) / (SR / 2), kind, output='sos'), x)
def env(n, a, r):
    e = np.ones(n); a, r = max(1, min(n // 2, int(a * SR))), max(1, min(n // 2, int(r * SR)))
    e[:a] = np.sin(np.linspace(0, np.pi / 2, a)) ** 2; e[-r:] *= np.cos(np.linspace(0, np.pi / 2, r)) ** 2; return e

# ---- Instruments
TABLES = {}
def saw(f, sec, phase=0.0, bend=None):
    top = max(1, min(60, int(9000 / f)))
    if top not in TABLES:
        p = np.arange(4097) / 4096 * 2 * np.pi; TABLES[top] = sum(np.sin(k * p) / k for k in range(1, top + 1)) * 0.6
    t = T(sec); ph = (f * t if bend is None else np.cumsum(f * bend) / SR) + phase
    i = (ph % 1) * 4096; j = i.astype(int); w = TABLES[top]; return w[j] + (w[j + 1] - w[j]) * (i - j)
def pad(m, sec, rng, bright=1400, wide=0.006, a=0.6, r=0.9):
    out = []
    for side in (0, 1): out.append(filt(sum(saw(hz(m) * (1 + d + (side - 0.5) * 0.0016), sec + r, rng.random()) for d in (-wide, 0, wide)) / 3, 'low', bright) * env(int((sec + r) * SR), a, r))
    return np.array(out)
def pluck(m, sec, bright=1.0, ring=1.0):
    t, f, o = T(sec), hz(m), 0
    for k in range(1, max(2, min(16, int(9000 / f)))): o = o + np.sin(2 * np.pi * f * k * t + k) / k ** (1.7 - 0.5 * bright) * np.exp(-t * (2.2 + k * 2.1) / ring)
    return o * env(len(t), 0.002, 0.03) * 0.6
def bell(m, sec, depth=2.0, ratio=3.01):
    t, f = T(sec), hz(m); return np.sin(2 * np.pi * f * t + depth * np.exp(-t * 5) * np.sin(2 * np.pi * f * ratio * t)) * np.exp(-t * 2.6) * env(len(t), 0.002, 0.05) * 0.6
def keys(m, sec):  # a soft electric piano
    t, f = T(sec), hz(m); trem = 1 + 0.12 * np.sin(2 * np.pi * 4.6 * t)
    return (np.sin(2 * np.pi * f * t + 0.9 * np.exp(-t * 3.5) * np.sin(2 * np.pi * f * t)) + 0.16 * np.sin(2 * np.pi * f * 14 * t) * np.exp(-t * 22)) * np.exp(-t * 1.3) * trem * env(len(t), 0.004, 0.12) * 0.5
def string(m, sec, rng, soft=0.5):  # a plucked string
    f, n = hz(m), int(sec * SR); d = SR / f - 0.5; k, a = int(d), d - int(d); x = np.zeros(n); x[:k] = filt(rng.uniform(-1, 1, k), 'low', 2500 + 5000 * soft)
    den = np.zeros(k + 3); den[0] = 1; g = 0.996; den[k] = -g * 0.5 * (1 - a); den[k + 1] = -g * 0.5; den[k + 2] = -g * 0.5 * a
    return lfilter([1], den, x) * env(n, 0.001, 0.05)
def lead(m, sec, bright=2600, vib=0.005):
    t = T(sec + 0.15); b = 1 + vib * np.sin(2 * np.pi * 5.3 * t) * np.minimum(1, t * 2.5)
    return filt(saw(hz(m), sec + 0.15, 0, b) + saw(hz(m) * 1.004, sec + 0.15, 0.3, b), 'low', bright) * env(len(t), 0.02, 0.14) * 0.5
def bass(m, sec, bright=500, grit=0.0):
    x = filt(saw(hz(m), sec), 'low', bright) + 0.7 * np.sin(2 * np.pi * hz(m) * T(sec)); x = x * env(len(x), 0.004, 0.03)
    return np.tanh(x * (1 + grit * 5)) / (1 + grit) if grit else x * 0.7
def stab(m, sec, rng):  # short bowed strings
    x = sum(saw(hz(m) * d, sec, rng.random()) for d in (0.996, 1, 1.004)) / 3; return filt(x, 'low', 2400) * env(len(x), 0.012, sec * 0.6)
def kick(deep=48, sec=0.42, snap=1.0): t = T(sec); f = deep + 120 * np.exp(-t * 34); return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 8) + 0.2 * snap * np.exp(-t * 300)) * env(len(t), 0.001, 0.05)
def snare(rng, sec=0.24, tone=190): t = T(sec); return (filt(rng.normal(0, 0.5, len(t)), 'band', [900, 8500]) * np.exp(-t * 17) + 0.5 * np.sin(2 * np.pi * tone * t) * np.exp(-t * 26)) * env(len(t), 0.001, 0.03)
def hat(rng, sec=0.05): t = T(sec + 0.02); return filt(rng.normal(0, 0.4, len(t)), 'high', 7500) * np.exp(-t / sec * 4)
def drum(f, sec, rng, skin=0.3): t = T(sec); return (np.sin(2 * np.pi * np.cumsum(f * (1 + 0.6 * np.exp(-t * 28))) / SR) * np.exp(-t * 6.5) + skin * filt(rng.normal(0, 0.5, len(t)), 'band', [250, 2600]) * np.exp(-t * 34)) * env(len(t), 0.001, 0.05)
def metal(rng, sec=0.7, base=310): t = T(sec); return sum(np.sin(2 * np.pi * base * r * t + rng.random() * 6) * np.exp(-t * (5 + i * 2.2)) / (1 + i * 0.4) for i, r in enumerate((1, 1.483, 1.932, 2.546, 2.63, 3.9))) * 0.32
def rise(rng, sec): t = T(sec); x = rng.normal(0, 0.4, len(t)); k = (t / sec) ** 2; return (filt(x, 'band', [400, 1800]) * (1 - k) + filt(x, 'high', 3000) * k) * k * env(len(t), 0.05, 0.02)

# ---- The desk
class Song:
    def __init__(s, bpm, bars, seed=1, loop=True):
        s.beat = 60 / bpm; s.n = int(round(bars * 4 * s.beat * SR)); s.rng = np.random.default_rng(seed); s.loop, s.bars = loop, bars; s.dry, s.wet = np.zeros((2, s.n)), np.zeros((2, s.n))
    def add(s, beat, x, vol=1.0, pan=0.0, wet=0.2, to=None):
        x = np.atleast_2d(x); x = np.vstack([x, x]) if len(x) == 1 else x; at = int(round(beat * s.beat * SR)) % s.n; g = np.array([[np.cos((pan + 1) * np.pi / 4)], [np.sin((pan + 1) * np.pi / 4)]]) * 1.414 * vol; x = x * g
        while x.shape[1]:
            k = min(s.n - at, x.shape[1])
            (s.dry if to is None else to)[:, at:at + k] += x[:, :k]
            if to is None and wet: s.wet[:, at:at + k] += x[:, :k] * wet
            x = x[:, k:]; at = 0
            if not s.loop: break
    def layer(s): return np.zeros((2, s.n))
    def pump(s, x, depth=0.6): t = np.arange(s.n) / SR / s.beat % 1; return x * (1 - depth * np.exp(-t * 5))
    def echo(s, x, beats, fade=0.42, n=4): d = int(beats * s.beat * SR); return sum((np.roll(x, d * i, 1) if i % 2 == 0 else np.roll(x[::-1], d * i, 1)) * fade ** i for i in range(1, n + 1))
    def mix(s, room=2.2, dark=4500, level=0.115):
        t = T(min(room * 1.6, s.n / SR)); ir = np.array([filt(s.rng.normal(0, 1, len(t)), 'low', dark) * np.exp(-t * 6.9 / room) * np.minimum(1, t / 0.012) for _ in (0, 1)]); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
        n = s.n if s.loop else s.n * 2; w = np.fft.irfft(np.fft.rfft(s.wet, n) * np.fft.rfft(ir, n), n)[:, :s.n]; x = s.dry + w * 0.9
        F = np.fft.rfft(x); f = np.fft.rfftfreq(s.n, 1 / SR); F *= 1 / (1 + (45 / np.maximum(f, 1e-3)) ** 4) * np.clip((np.maximum(f, 1) / 420) ** 0.45, 0.36, 2.0);  # phone speakers have no deep bass, so lean the balance upwards
        x = np.fft.irfft(F, s.n)
        x *= level / np.sqrt((x ** 2).mean()); x = np.tanh(x * 1.15) / 1.15
        if not s.loop: x *= env(s.n, 0.002, 0.8)
        return x * min(1, 0.89 / np.abs(x).max())
def tune(s, notes, play, vol, pan=0.0, wet=0.3, to=None, start=0):
    for b, m, d in notes: s.add(start + b, play(m, d * s.beat), vol, pan, wet, to)

# ---- The pieces
def title():
    """Slow and cold: glass bells over a wide string pad, with big drums that arrive later."""
    s = Song(84, 16, 3); r = s.rng; chords = [[38, 53, 57, 60, 64], [34, 53, 58, 62, 65], [41, 53, 57, 60, 67], [36, 52, 55, 60, 67], [43, 53, 58, 62, 69], [34, 53, 57, 62, 65], [38, 53, 57, 62, 65], [33, 52, 57, 61, 64]]
    for i, c in enumerate(chords):
        b = i * 8; s.add(b, pad(c[0], 8 * s.beat, r, 420, a=0.25), 0.34, 0, 0.1); s.add(b, bass(c[0] - 0, 7.6 * s.beat, 160), 0.2, 0, 0)
        for j, m in enumerate(c[1:]): s.add(b, pad(m, 8 * s.beat, r, 1100 + i * 90), 0.13, (j - 1.5) * 0.35, 0.5)
        notes = [c[1] + 12, c[3] + 12, c[2] + 12, c[4] + 12, c[3] + 12, c[2] + 24, c[4] + 12, c[3] + 12]
        for k in range(16): s.add(b + k / 2, bell(notes[(k + (k // 8) * 2) % 8], 1.6), 0.085 * (1 if k % 4 == 0 else 0.62), np.sin(k * 1.7) * 0.6, 0.75)
    bells = [(32, 74, 3), (35, 72, 1), (36, 69, 4), (40, 70, 3), (43, 72, 1), (44, 65, 4), (48, 69, 2), (50, 74, 2), (52, 77, 3), (55, 76, 1), (56, 76, 4), (60, 73, 4)]
    l = s.layer(); tune(s, bells, lambda m, d: lead(m, d, 1900), 0.15, 0, 0, l); s.dry += l; s.wet += l * 0.6 + s.echo(l, 1.5) * 0.7
    tune(s, [(0, 81, 2), (3, 77, 1), (4, 76, 2), (8, 77, 2), (11, 74, 1), (12, 72, 2), (16, 72, 2), (19, 76, 1), (20, 77, 2), (24, 76, 2), (28, 79, 3)], lambda m, d: bell(m, 3, 1.4, 2.0), 0.13, 0.2, 0.9)
    for bar in range(4, 16):
        for b, v in ([(0, 1), (1.5, 0.5), (2.5, 0.7)] if bar % 2 == 0 else [(0, 0.9), (2, 0.55), (3, 0.6), (3.5, 0.8)]): s.add(bar * 4 + b, drum(58, 1.3, r), 0.5 * v * (0.6 + 0.4 * min(1, (bar - 3) / 5)), 0, 0.5)
        if bar >= 8:
            for k in range(8): s.add(bar * 4 + k / 2, snare(r, 0.1), (0.045 if k % 2 else 0.085) * (1 + (bar == 15) * k / 8), 0.25, 0.4)
    s.add(56, rise(r, 8 * s.beat), 0.2, 0, 0.4); s.add(0, metal(r, 2.6, 180), 0.2, -0.3, 1); return s.mix(3.4, 5200, 0.105)
def waiting():
    """Easy electric piano for the lobby and the scores."""
    s = Song(80, 16, 5); r = s.rng; chords = [[41, 57, 60, 64, 67], [40, 55, 59, 62, 66], [38, 53, 57, 60, 64], [45, 55, 60, 64, 71], [41, 57, 60, 64, 69], [43, 53, 59, 62, 64], [36, 55, 59, 64, 67], [45, 55, 60, 61, 64]]
    for i, c in enumerate(chords):
        b = i * 8
        for at in (0, 2.5, 4, 6.5):
            for j, m in enumerate(c[1:]): s.add(b + at + j * 0.02, keys(m, (2.4 if at % 4 == 0 else 1.4) * s.beat), 0.17 if at % 4 == 0 else 0.11, (j - 1.5) * 0.25, 0.35)
        for at, d, up in ((0, 1.6, 0), (2.5, 1, 0), (3.5, 0.5, 7), (4, 1.6, 0), (6.5, 0.8, 12), (7.5, 0.5, 7)): s.add(b + at, bass(c[0] + up, d * s.beat, 260), 0.3, 0, 0.02)
        for m in c[2:4]: s.add(b, pad(m + 12, 8 * s.beat, r, 800, a=1.2), 0.035, 0, 0.6)
    hook = [(0.5, 76, 1), (1.5, 79, 0.5), (2, 81, 2), (5, 79, 0.5), (5.5, 76, 0.5), (6, 74, 2), (8.5, 74, 1), (9.5, 71, 0.5), (10, 74, 3), (16.5, 72, 1), (17.5, 76, 0.5), (18, 77, 2), (21, 76, 0.5), (21.5, 72, 0.5), (22, 71, 2), (24.5, 72, 1), (25.5, 71, 0.5), (26, 67, 3)]
    l = s.layer(); tune(s, hook, lambda m, d: pluck(m, 1.4, 0.5, 1.6), 0.17, 0.15, 0, l); tune(s, [(b, m + (0 if i % 5 else 0), d) for i, (b, m, d) in enumerate(hook) if b not in (17.5,)], lambda m, d: bell(m, 1.6, 0.8, 2.0), 0.09, -0.2, 0, l, 32)
    s.dry += l; s.wet += l * 0.5 + s.echo(l, 0.75, 0.4, 3) * 0.5; swing = 0.09
    for b in range(64):
        if b % 4 == 0 or b % 8 == 6: s.add(b + (0.5 if b % 8 == 6 else 0), kick(46, 0.32, 0.4), 0.42, 0, 0.03)
        if b % 4 == 2: s.add(b, snare(r, 0.16, 330), 0.17, 0.1, 0.3)
        for h in (0, 0.5): s.add(b + h + (swing if h else 0), hat(r, 0.035), 0.07 if h else 0.045, 0.35, 0.1)
    return s.mix(1.8, 4200, 0.1)
def frost():
    """Fast and icy, for the snow map."""
    s = Song(112, 16, 7); r = s.rng; roots = [40, 36, 43, 38, 40, 36, 45, 47]; kinds = [[0, 3, 7, 10], [0, 4, 7, 11], [0, 4, 7, 9], [0, 4, 7, 14], [0, 3, 7, 14], [0, 4, 7, 11], [0, 3, 7, 10], [0, 4, 7, 10]]; arps, pads = s.layer(), s.layer()
    for i, (q, k) in enumerate(zip(roots, kinds)):
        b = i * 8
        for n in range(32): m = q + 24 + k[(n * 3) % 4] + (12 if n % 8 in (3, 6) else 0); s.add(b + n / 4, pluck(m, 0.5, 0.9 if n % 4 == 0 else 0.4), 0.13 if n % 4 == 0 else 0.085, 0.55 * (-1) ** n, 0, arps)
        for n in range(16): s.add(b + n / 2, bass(q - (0 if n % 8 < 6 else -12), 0.42 * s.beat, 420 + 260 * (n % 4 == 0)), 0.34, 0, 0)
        for j, x in enumerate(k): s.add(b, pad(q + 12 + x + (12 if x < 7 else 0), 8 * s.beat, r, 1500, a=0.3), 0.09, (j - 1.5) * 0.4, 0, pads)
    s.dry += arps + s.pump(pads, 0.5); s.wet += arps * 0.35 + s.echo(arps, 0.75, 0.35, 3) * 0.4 + s.pump(pads, 0.5) * 0.5
    hook = [(0, 83, 1.5), (1.5, 81, 0.5), (2, 79, 1), (3, 76, 3), (8, 79, 1.5), (9.5, 78, 0.5), (10, 76, 1), (11, 72, 3), (16, 74, 1.5), (17.5, 76, 0.5), (18, 79, 1), (19, 83, 3), (24, 81, 1.5), (25.5, 79, 0.5), (26, 78, 1), (27, 74, 3)]
    tune(s, hook, lambda m, d: bell(m, max(1.2, d * s.beat + 0.6), 2.2), 0.15, 0, 0.6, None, 0); tune(s, [(0, 76, 3), (3, 79, 1), (4, 83, 4), (8, 84, 3), (11, 83, 1), (12, 79, 4), (16, 81, 3), (19, 84, 1), (20, 88, 4), (24, 87, 3), (27, 83, 1), (28, 81, 2), (30, 78, 2)], lambda m, d: lead(m, d, 2300), 0.1, 0, 0.5, None, 32)
    for b in range(64):
        s.add(b, kick(50), 0.5, 0, 0.02) if b % 2 == 0 or b % 16 == 15 else None
        if b % 4 == 3: s.add(b - 0.5, kick(50), 0.38, 0, 0.02)
        if b % 2: s.add(b, snare(r), 0.3, 0, 0.18)
        for h in range(4): s.add(b + h / 4, hat(r, 0.09 if h == 2 else 0.03), (0.055, 0.03, 0.075, 0.03)[h], -0.3, 0.05)
    for k in range(6): s.add(62.5 + k / 4, snare(r, 0.14, 230), 0.1 + k * 0.03, 0, 0.2)
    s.add(0, metal(r, 1.6, 420), 0.14, 0.4, 0.8); return s.mix(1.9, 6500, 0.12)
def dust():
    """Plucked strings and hand drums, for the desert map."""
    s = Song(100, 16, 11); r = s.rng; l = s.layer(); D = 50
    a = [(0, 0, 1), (1, 0, 0.5), (1.5, 1, 0.5), (2, 4, 1), (3, 1, 0.5), (3.5, 0, 0.5), (4, 5, 1), (5, 4, 0.5), (5.5, 1, 0.5), (6, 0, 1.5), (7.5, -2, 0.5)]
    c = [(0, 7, 1), (1, 7, 0.5), (1.5, 8, 0.5), (2, 10, 1), (3, 8, 0.5), (3.5, 7, 0.5), (4, 8, 0.5), (4.5, 7, 0.5), (5, 5, 0.5), (5.5, 4, 0.5), (6, 1, 1), (7, 4, 1)]
    e = [(0, 12, 1.5), (1.5, 13, 0.5), (2, 12, 1), (3, 10, 1), (4, 8, 0.5), (4.5, 10, 0.5), (5, 8, 0.5), (5.5, 7, 0.5), (6, 4, 0.5), (6.5, 5, 0.5), (7, 4, 0.5), (7.5, 1, 0.5)]
    for i, part in enumerate([a, a, c, a, e, c, e, a]):
        for b, m, d in part:
            s.add(i * 8 + b, string(D + 12 + m, 1.5, r, 0.7), 0.34, 0.2, 0, l)
            if i > 3: s.add(i * 8 + b + 0.01, string(D + m, 1.5, r, 0.4), 0.2, -0.3, 0, l)
    s.dry += l; s.wet += l * 0.35 + s.echo(l, 1.5, 0.35, 2) * 0.3
    for i, (m, up) in enumerate([(38, 7), (38, 7), (39, 7), (38, 7), (43, 7), (39, 7), (36, 7), (38, 7)]):
        for x, v in ((m, 0.2), (m + up, 0.1), (m + 12, 0.08), (m + 24, 0.05)): s.add(i * 8, pad(x, 8 * s.beat, r, 520 + 60 * i, a=0.5), v, (x % 3 - 1) * 0.4, 0.4)
        for b, d in ((0, 1.4), (1.5, 0.4), (2.5, 1), (4, 1.4), (5.5, 0.4), (6.5, 1.2)): s.add(i * 8 + b, bass(m, d * s.beat, 300), 0.3, 0, 0)
    for bar in range(16):
        for b, f, v in ((0, 72, 1), (0.75, 150, 0.35), (1, 150, 0.6), (1.5, 72, 0.7), (2, 150, 0.4), (2.5, 72, 0.9), (3, 150, 0.75), (3.5, 190, 0.45), (3.75, 190, 0.35)): s.add(bar * 4 + b, drum(f, 0.7 if f < 100 else 0.32, r, 0.5), 0.46 * v, -0.15 if f < 100 else 0.25, 0.22)
        for k in range(16): s.add(bar * 4 + k / 4, hat(r, 0.05), 0.045 if k % 4 == 2 else 0.022, 0.5, 0.15)
        if bar % 4 == 3:
            for k in range(6): s.add(bar * 4 + 2.5 + k / 4, drum(110 + k * 14, 0.4, r, 0.4), 0.24 + k * 0.03, 0.4 - k * 0.15, 0.3)
    return s.mix(1.5, 3800, 0.115)
def neon():
    """Night drive synths, for the city map."""
    s = Song(118, 16, 13); r = s.rng; roots = [42, 38, 45, 40, 42, 38, 35, 37]; minor = [1, 0, 0, 0, 1, 0, 1, 0]; low, pads, arps, l = s.layer(), s.layer(), s.layer(), s.layer()
    for i, (q, m) in enumerate(zip(roots, minor)):
        b, third = i * 8, 3 if m else 4
        for n in range(32): s.add(b + n / 4, bass(q - 12 + (12 if n % 4 in (2, 3) else 0), 0.21 * s.beat, 700, 0.12), 0.3, 0, 0, low)
        for j, x in enumerate((12, 12 + third, 19, 24, 26)): s.add(b, pad(q + x, 7.7 * s.beat, r, 2100, 0.008, 0.08, 0.3), 0.105, (j - 2) * 0.35, 0, pads)
        for n in range(16): s.add(b + n / 2 + 0.25, pluck(q + 24 + (0, 7, 12, 12 + third, 19, 12 + third, 12, 7)[n % 8], 0.5, 1), 0.12, 0.6 * (-1) ** n, 0, arps)
    song = [(0, 73, 1.5), (1.5, 76, 0.5), (2, 78, 2), (4, 76, 1), (5, 73, 1), (6, 71, 2), (8, 69, 1.5), (9.5, 71, 0.5), (10, 73, 3), (13, 69, 1), (14, 66, 2), (16, 69, 1.5), (17.5, 73, 0.5), (18, 76, 2), (20, 78, 1), (21, 76, 1), (22, 73, 2), (24, 71, 3), (27, 68, 1), (28, 71, 4)]
    up = [(0, 78, 3), (3, 81, 1), (4, 80, 1), (5, 78, 1), (6, 76, 2), (8, 78, 3), (11, 74, 1), (12, 73, 2), (14, 74, 2), (16, 78, 1.5), (17.5, 76, 0.5), (18, 74, 2), (20, 71, 2), (22, 74, 2), (24, 77, 3), (27, 73, 1), (28, 80, 4)]
    tune(s, song, lambda m, d: lead(m, d, 3000), 0.15, 0, 0, l); tune(s, up, lambda m, d: lead(m, d, 3400), 0.15, 0, 0, l, 32)
    s.dry += s.pump(low, 0.45) + s.pump(pads, 0.6) + arps + l; s.wet += s.pump(pads, 0.6) * 0.4 + arps * 0.3 + s.echo(arps, 0.75, 0.4, 3) * 0.35 + l * 0.35 + s.echo(l, 1.5, 0.35, 3) * 0.45
    for b in range(64):
        s.add(b, kick(52, 0.34), 0.52, 0, 0)
        if b % 2: s.add(b, snare(r, 0.3, 175), 0.34, 0, 0.55)
        for h in range(4): s.add(b + h / 4, hat(r, 0.11 if h == 2 else 0.03), 0.075 if h == 2 else 0.03, 0.25, 0.05)
    for k, f in enumerate((210, 210, 160, 160, 120, 120)): s.add(62.5 + k / 4, drum(f, 0.5, r), 0.32, 0.5 - k * 0.2, 0.4)
    return s.mix(2.0, 6000, 0.12)
def toxic():
    """Slow, heavy and wrong, for the wasteland map."""
    s = Song(92, 16, 17); r = s.rng
    riff = [(0, 36, 0.75), (0.75, 36, 0.25), (1.5, 39, 0.5), (2, 36, 1), (3, 42, 0.5), (3.5, 41, 0.5), (4, 36, 0.75), (4.75, 36, 0.25), (5.5, 34, 0.5), (6, 36, 1), (7, 43, 0.5), (7.5, 42, 0.5)]; low = [(b, m - 4 if m == 36 else m - 1, d) for b, m, d in riff]
    for i in range(8): tune(s, low if i in (3, 6) else riff, lambda m, d: bass(m, d * s.beat * 0.92, 900, 1.0), 0.25, 0, 0.06, None, i * 8)
    for i, c in enumerate([(48, 51, 55, 66), (48, 51, 54, 63), (44, 51, 56, 63), (43, 50, 54, 61)] * 2):
        for j, m in enumerate(c): s.add(i * 8, pad(m, 8 * s.beat, r, 900 + 500 * (i % 4 == 3), 0.014, 1.4), 0.085, (j - 1.5) * 0.5, 0.6)
    l = s.layer(); tune(s, [(2, 75, 1), (3, 74, 1), (4, 72, 3), (10, 78, 1), (11, 75, 1), (12, 74, 3), (18, 80, 1), (19, 78, 1), (20, 75, 3), (26, 74, 1), (27, 73, 1), (28, 67, 3)], lambda m, d: bell(m, 2.2, 3.2, 1.41), 0.13, 0.2, 0, l, 0)
    tune(s, [(0, 63, 4), (4, 66, 3), (7, 65, 1), (8, 63, 4), (12, 60, 4), (16, 68, 4), (20, 66, 3), (23, 63, 1), (24, 62, 4), (28, 61, 4)], lambda m, d: lead(m, d, 1500, 0.009), 0.13, -0.1, 0, l, 32); s.dry += l; s.wet += l * 0.6 + s.echo(l, 1.5, 0.45, 4) * 0.5
    for bar in range(16):
        for b, v in ((0, 1), (1.75, 0.6), (2.5, 0.85)): s.add(bar * 4 + b, np.tanh(kick(42, 0.55) * 2) * 0.7, 0.55 * v, 0, 0.05)
        s.add(bar * 4 + 2 - 0, snare(r, 0.34, 150), 0.42, 0, 0.35); s.add(bar * 4 + 2, metal(r, 0.5, 240), 0.2, 0.3, 0.5)
        for b in ((0.5, 1.5, 3.25, 3.75) if bar % 2 else (1, 3.5)): s.add(bar * 4 + b, metal(r, 0.22, 520 + 90 * (bar % 3)), 0.12, -0.5, 0.4)
        for k in range(8): s.add(bar * 4 + k / 2, hat(r, 0.04), 0.05 if k % 2 else 0.03, 0.45, 0.1)
    s.add(56, rise(r, 8 * s.beat), 0.16, 0, 0.4); return s.mix(2.6, 3600, 0.12)
def final():
    """The last minute: quick strings that keep climbing."""
    s = Song(140, 16, 19); r = s.rng; roots = [38, 38, 34, 36, 38, 41, 43, 45]; shape = [[0, 3, 7], [0, 3, 8], [0, 4, 7], [0, 4, 7], [0, 3, 7], [0, 4, 7], [0, 3, 7], [0, 4, 7]]
    for i, (q, k) in enumerate(zip(roots, shape)):
        b = i * 8; seq = [k[0] + 12, k[0], k[1], k[0], k[2], k[0], k[1], k[0]]
        for n in range(32): s.add(b + n / 4, stab(q + 24 + seq[n % 8], 0.3, r), (0.24 if n % 4 == 0 else 0.15) * (0.8 + i * 0.04), -0.35 if n % 2 else 0.1, 0.25)
        for n in range(16): s.add(b + n / 2, stab(q + (12 if n % 2 else 0), 0.34, r), 0.28, 0.2, 0.15); s.add(b + n / 2, bass(q, 0.4 * s.beat, 380), 0.24, 0, 0)
        for j, x in enumerate(k): s.add(b, pad(q + 24 + x, 8 * s.beat, r, 1300 + i * 200, a=1.0), 0.07, (j - 1) * 0.6, 0.5)
    tune(s, [(0, 74, 3), (3, 77, 1), (4, 76, 2), (6, 74, 2), (8, 74, 3), (11, 79, 1), (12, 77, 4), (16, 77, 3), (19, 81, 1), (20, 79, 4), (24, 82, 2), (26, 81, 2), (28, 81, 2), (30, 85, 2)], lambda m, d: lead(m, d, 2600), 0.14, 0, 0.5, None, 32)
    for bar in range(16):
        for b, v in ((0, 1), (0.75, 0.5), (1.5, 0.7), (2, 0.9), (3, 0.75), (3.5, 0.6)): s.add(bar * 4 + b, drum(62, 0.8, r, 0.35), 0.46 * v, 0, 0.3)
        for b in (1, 3): s.add(bar * 4 + b, snare(r, 0.2, 200), 0.24, 0.1, 0.3)
        for k in range(8): s.add(bar * 4 + k / 2, hat(r, 0.03), 0.055, -0.4, 0.05)
    for k in range(16): s.add(60 + k / 4, snare(r, 0.12, 210), 0.05 + k * 0.013, 0, 0.25)
    s.add(48, rise(r, 16 * s.beat), 0.2, 0, 0.3); s.add(0, metal(r, 1.6, 200), 0.18, 0, 0.7); return s.mix(1.7, 5200, 0.125)
def win():
    s = Song(100, 3, 23, False); r = s.rng
    for b, m, d in ((0, 74, 0.5), (0.5, 74, 0.25), (0.75, 74, 0.25), (1, 78, 0.75), (1.75, 76, 0.25), (2, 81, 4)):
        for x, v in ((0, 0.2), (-5 if m != 76 else -3, 0.12), (-12, 0.12)): s.add(b, lead(m + x, d * s.beat, 3000, 0.003), v, x / 14, 0.45)
    for m in (38, 50, 57, 62, 66): s.add(2, pad(m, 4 * s.beat, r, 2200, a=0.05), 0.13, (m % 3 - 1) * 0.4, 0.4)
    for b, v in ((0, 0.7), (1, 0.7), (1.5, 0.4), (1.75, 0.5), (2, 1)): s.add(b, drum(60, 1.2, r), 0.5 * v, 0, 0.4)
    for k in range(10): s.add(2 + k / 4, bell((86, 90, 93, 98, 102)[k % 5], 1.6), 0.07, np.sin(k * 2) * 0.6, 0.6)
    return s.mix(2.4, 6000, 0.13)
def lose():
    s = Song(76, 3, 29, False); r = s.rng
    for b, m, d in ((0, 69, 1), (1, 67, 1), (2, 65, 1), (3, 64, 1), (4, 62, 4)):
        for x, v in ((0, 0.2), (-12, 0.12)): s.add(b, lead(m + x, d * s.beat, 1400), v, x / 20, 0.5)
    for b, c in ((0, (38, 53, 57)), (2, (34, 53, 58)), (4, (38, 50, 53, 57))):
        for m in c: s.add(b, pad(m, (2 if b < 4 else 5) * s.beat, r, 800, a=0.15), 0.14, (m % 3 - 1) * 0.4, 0.5)
    for b in (0, 2, 4): s.add(b, drum(52, 1.6, r), 0.5, 0, 0.6)
    return s.mix(3.0, 3500, 0.115)

ALL = [title, waiting, frost, dust, neon, toxic, final, win, lose]
def make(f):
    x = f(); once = f.__name__ in ('win', 'lose'); long = x.shape[1] / SR; p = int(PAD * SR); y = x if once else np.hstack([x[:, -p:], x, x[:, :p]])
    with tempfile.TemporaryDirectory() as d:
        w = os.path.join(d, 'a.wav')
        with wave.open(w, 'wb') as h: h.setnchannels(2); h.setsampwidth(2); h.setframerate(SR); h.writeframes((y.T * 32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', w, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '112k', os.path.join(OUT, f.__name__ + '.mp3')], check=True)
    S = np.abs(np.fft.rfft(x.mean(0))) ** 2; q = np.fft.rfftfreq(x.shape[1], 1 / SR); band = lambda a, b: S[(q >= a) & (q < b)].sum() / S.sum() * 100
    step = np.abs(x[:, 0] - x[:, -1]).max(); usual = np.percentile(np.abs(np.diff(x)), 99.5)
    return f.__name__, long, once, f'peak {np.abs(x).max():.2f} rms {20 * np.log10(np.sqrt((x ** 2).mean())):.1f} dB, under 120 Hz {band(0, 120):.0f}%, 120-600 {band(120, 600):.0f}%, 600-3k {band(600, 3000):.0f}%, over 3k {band(3000, 22050):.1f}%, seam step {step:.3f} (usual {usual:.3f})'
if __name__ == '__main__':
    want = [f for f in ALL if len(sys.argv) < 2 or f.__name__ in sys.argv[1:]]
    with Pool(min(6, len(want))) as pool: done = pool.map(make, want, chunksize=1)
    for n, long, _, says in done: print(f'{n:8} {long:5.1f} s  {says}')
    if len(want) == len(ALL):
        with open(LIST, 'w', encoding='utf8', newline='\n') as h: h.write('// Written by tools/make-music.py: how long each piece lasts in seconds, and whether it repeats.\nexport const TUNES = {\n' + ''.join(f"  {n}: {{ long: {long:.6f}, loop: {'false' if once else 'true'} }},\n" for n, long, once, _ in done) + f'}} as const;\nexport type Tune = keyof typeof TUNES;\nexport const LEAD_IN = {PAD}; // seconds of the loop repeated at each end of the file\n')
