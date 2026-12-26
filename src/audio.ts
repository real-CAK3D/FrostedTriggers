// All sounds are made on the spot, so there is nothing to download.
import type { WeaponId } from './catalog';

let ctx: AudioContext | null = null;
let out: AudioNode;
let noise: AudioBuffer;

/** Must be called from a tap: phones keep sound off until then. */
export function unlockAudio() {
  if (ctx) { void ctx.resume(); return; }
  ctx = new AudioContext();
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -14; squash.ratio.value = 6; squash.attack.value = 0.001; squash.release.value = 0.12;
  squash.connect(ctx.destination);
  out = squash;
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function hiss(at: number, len: number, vol: number, type: BiquadFilterType, from: number, to = from, q = 0.7) {
  const c = ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noise;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + len);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len);
  s.connect(f).connect(g).connect(out);
  s.start(at, Math.random()); s.stop(at + len + 0.02);
}
function tone(at: number, len: number, vol: number, from: number, to = from, type: OscillatorType = 'sine') {
  const c = ctx!, o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + len);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + len + 0.02);
}

// crack = sharp front edge, body = low punch, tail = echo length
const SHOTS: Record<WeaponId, { vol: number; crack: number; body: number; tail: number }> = {
  pistol: { vol: 0.75, crack: 5200, body: 170, tail: 0.28 },
  smg: { vol: 0.55, crack: 6000, body: 190, tail: 0.18 },
  rifle: { vol: 0.8, crack: 7200, body: 140, tail: 0.38 },
  shotgun: { vol: 1, crack: 3200, body: 90, tail: 0.6 },
  sniper: { vol: 1, crack: 8200, body: 80, tail: 1.1 },
  lmg: { vol: 0.85, crack: 5600, body: 110, tail: 0.4 },
};
export function gunshot(id: WeaponId, far = false) {
  if (!ctx) return;
  const s = SHOTS[id], t = ctx.currentTime, v = s.vol * (far ? 0.22 : 1);
  if (!far) hiss(t, 0.035, v, 'highpass', s.crack * 0.4);
  hiss(t, 0.11, v * 0.9, 'lowpass', far ? 1200 : s.crack, 300);
  tone(t, 0.13, v, s.body * 1.8, s.body * 0.4);
  hiss(t + 0.02, s.tail, v * 0.3, 'lowpass', 1500, 180);
  if (id === 'shotgun' && !far) { click(0.32, 900); click(0.48, 1300); }
  if (id === 'sniper' && !far) { click(0.45, 1500); click(0.62, 1000); click(0.85, 1300); }
}
function click(delay: number, pitch: number, vol = 0.35) {
  const t = ctx!.currentTime + delay;
  hiss(t, 0.035, vol, 'bandpass', pitch * 2, pitch, 3);
  tone(t, 0.025, vol * 0.4, pitch, pitch * 0.6, 'square');
}
export function reloadSound(ms: number) {
  if (!ctx) return;
  const s = ms / 1000;
  click(s * 0.12, 1100); click(s * 0.55, 800, 0.45); click(s * 0.8, 1500); click(s * 0.88, 1000, 0.45);
}
export const dryFire = () => { if (ctx) click(0, 2200, 0.25); };
export const switchSound = () => { if (ctx) { click(0, 700, 0.25); click(0.09, 1200, 0.2); } };
export function hitSound(kind: 'hit' | 'head' | 'out' | 'armor') {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'armor') { tone(t, 0.09, 0.3, 1700, 900, 'triangle'); return; }
  tone(t, 0.05, 0.4, kind === 'hit' ? 1500 : 2300, 1000, 'triangle');
  if (kind === 'head') tone(t + 0.04, 0.16, 0.3, 3100, 2900);
  if (kind === 'out') { tone(t + 0.06, 0.12, 0.35, 1100, 1080, 'triangle'); tone(t + 0.15, 0.22, 0.35, 1650, 1640, 'triangle'); }
}
export function hurtSound() {
  if (!ctx) return;
  tone(ctx.currentTime, 0.16, 0.7, 150, 45);
  hiss(ctx.currentTime, 0.09, 0.4, 'lowpass', 900, 200);
}
export function chime(good: boolean) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (good) { tone(t, 0.09, 0.2, 660, 660, 'triangle'); tone(t + 0.08, 0.16, 0.2, 990, 990, 'triangle'); }
  else tone(t, 0.16, 0.18, 200, 150, 'square');
}

export function explosion(metres: number) {
  if (!ctx) return;
  const t = ctx.currentTime + Math.min(0.1, metres / 340), v = Math.min(1, 9 / (metres + 6));
  hiss(t, 0.06, v, 'highpass', 1800); hiss(t, 0.7, v, 'lowpass', 2600, 90); hiss(t + 0.05, 2, v * 0.45, 'lowpass', 700, 60);
  tone(t, 0.6, v, 95, 24); tone(t, 0.25, v * 0.6, 180, 40, 'triangle');
}
/** A round going past. `side` is -1 for left to 1 for right. */
export function whizz(side: number) {
  if (!ctx) return;
  const keep = out, pan = ctx.createStereoPanner();
  pan.pan.value = side; pan.connect(keep); out = pan;
  hiss(ctx.currentTime, 0.02, 0.6, 'highpass', 5000); hiss(ctx.currentTime, 0.2, 0.45, 'bandpass', 3800, 900, 4);
  out = keep;
}
export const pinSound = () => { if (ctx) { click(0, 2600, 0.3); click(0.12, 1700, 0.2); } };
export const dangerBeep = () => { if (ctx) tone(ctx.currentTime, 0.07, 0.3, 1900, 1900, 'square'); };
export function flashSound(metres: number, power: number) {
  if (!ctx) return;
  const t = ctx.currentTime, v = Math.min(1, 9 / (metres + 6));
  hiss(t, 0.05, v, 'highpass', 2500); hiss(t, 0.4, v * 0.8, 'lowpass', 5000, 200); tone(t, 0.2, v, 160, 40);
  if (power > 0.25) { tone(t + 0.05, 1.5 + power * 3, 0.16 * power, 3950, 3900); tone(t + 0.05, 1 + power * 2.4, 0.08 * power, 5870, 5850); }
}
export function fireSound(metres: number) {
  if (!ctx) return;
  const t = ctx.currentTime, v = Math.min(1, 6 / (metres + 4));
  for (let i = 0; i < 6; i++) hiss(t + Math.random() * 0.12, 0.06, v * 0.4, 'bandpass', 4200 + Math.random() * 4000, 3000, 8); // glass
  hiss(t + 0.05, 1.1, v * 0.9, 'lowpass', 300, 1400);
  hiss(t + 0.6, 6.2, v * 0.3, 'lowpass', 900, 500);
  for (let i = 0; i < 40; i++) hiss(t + 0.6 + Math.random() * 6, 0.02, v * 0.3 * Math.random(), 'bandpass', 1800 + Math.random() * 2500, 1500, 3);
}
