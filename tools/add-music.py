"""Gets the downloaded tracks ready for the game: python tools/add-music.py
Reads music-original/ (not in git), finds where each one repeats, brings them to the same loudness and writes public/music/.
All three are CC0 from OpenGameArt: Determined Pursuit by Emma_MA, Electric City by Tsorthan Grove."""
import os, re, subprocess
import numpy as np

HERE, SR, PAD = os.path.dirname(os.path.abspath(__file__)), 44100, 0.1  # PAD matches LEAD_IN in src/tunes.ts
IN, OUT = os.path.join(HERE, '..', 'music-original'), os.path.join(HERE, '..', 'public', 'music')
LOUD = -17.0
def read(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(IN, f), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout, np.float32).reshape(-1, 2).astype(float)
def loudness(x):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-af', 'ebur128', '-f', 'null', '-'], input=x.astype(np.float32).tobytes(), capture_output=True).stderr.decode(); return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r)[-1])
def ringing(x, start, long):
    """The piece starts at `start`; whatever still rings after `long` seconds carries on over the beginning."""
    a, n = int(start * SR), int(long * SR); y = x[a:a + n].copy(); y[:max(0, len(x) - a - n)] += x[a + n:]; return y
def exact(x, long):
    """The file is the loop plus a sliver the MP3 maker added. Picks the cut where the end meets the start best."""
    n = round(long * SR); room = len(x) - n; d = min(range(8, room - 8), key=lambda i: np.abs(x[i + n - 8:i + n] - x[i - 8:i]).sum() + np.abs(x[i + n:i + n + 8] - x[i:i + 8]).sum()); return x[d:d + n]
def save(name, x):
    x = x * 10 ** ((LOUD - loudness(x)) / 20); top = np.abs(x).max(); p = int(PAD * SR); assert top < 1.05, top; x = np.clip(x, -0.99, 0.99)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '128k', os.path.join(OUT, name + '.mp3')], input=np.vstack([x[-p:], x, x[:p]]).astype(np.float32).tobytes(), check=True)
    print(f'{name:7} {len(x) / SR:.6f} s  peak {top:.2f}  seam step {np.abs(x[0] - x[-1]).max():.4f} (usual {np.percentile(np.abs(np.diff(x, axis=0)), 99):.4f})')
if __name__ == '__main__':
    save('title', ringing(read('determined_pursuit_preview.mp3'), 1.5, 108.0))
    save('lobby', exact(read('electric_city_-_part_1_loop.mp3'), 76.8))
    save('match', exact(read('electric_city_-_part_2_loop.mp3'), 115.2))
