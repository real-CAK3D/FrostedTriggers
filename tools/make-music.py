"""Writes the two short pieces for the end of a match: python tools/make-music.py [track ...]
Every note is composed here and every sound is made with plain sums, so nothing is borrowed from anyone.
Each piece is built on a loop: anything that rings past the end carries on at the start, so it repeats without a seam."""
import os, subprocess, sys, tempfile, wave
from multiprocessing import Pool
import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR, HERE = 44100, os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'music')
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

ALL = [win, lose]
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
