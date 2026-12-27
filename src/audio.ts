// Guns, reloads, shells, blasts and fire are real recordings, cut and packed by tools/prepare-sounds.py.
// Hit markers and shop chimes are made on the spot. So is everything else until the recordings have arrived.
import type { WeaponId } from './catalog';
import { CLIPS } from './clips';

let ctx: AudioContext | null = null;
let out: AudioNode;
let noise: AudioBuffer;
let ears: BiquadFilterNode, level: GainNode, tunes: GainNode, volume = 0.8, music = 0.45, dip: GainNode;
/** 0 to 1. */
export function setMusic(v: number) { music = v; if (ctx) tunes.gain.value = v * 1.3; }
/** Where the soundtrack goes in: past the squeezing that gunshots get, but before ringing ears. */
export const musicLine = () => (ctx && music > 0 ? { ctx, into: tunes } : null);
/** The music ducks under a bang, so shots stay the loudest thing. */
function makeRoom(depth: number, seconds: number) { const g = dip.gain, t = ctx!.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(depth, t, 0.008); g.setTargetAtTime(1, t + seconds, 0.35); }
/** 0 to 1. */
export function setVolume(v: number) { volume = v; if (ctx) level.gain.value = v * 1.25; }

/** Must be called from a tap: phones keep sound off until then. */
export function unlockAudio() {
  if (ctx) { void ctx.resume(); fetchClips(); return; }
  ctx = new AudioContext();
  fetchClips();
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -9; squash.knee.value = 6; squash.ratio.value = 10; squash.attack.value = 0.003; squash.release.value = 0.09; // lets the crack through, then holds the body up
  ears = ctx.createBiquadFilter(); ears.type = 'lowpass'; ears.frequency.value = 20000; level = ctx.createGain();
  squash.connect(ears).connect(level).connect(ctx.destination); tunes = ctx.createGain(); dip = ctx.createGain(); tunes.connect(dip).connect(ears); setVolume(volume); setMusic(music);
  out = squash;
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

let pack: AudioBuffer | null = null, zero = 0, fetching = false;
async function fetchClips() {
  if (pack || fetching) return;
  fetching = true;
  try {
    const r = await fetch('./sounds.mp3?v=3');
    if (!r.ok) throw new Error(String(r.status));
    const b = await ctx!.decodeAudioData(await r.arrayBuffer()), d = b.getChannelData(0), end = b.sampleRate * 0.4;
    // Phones add different amounts of silence at the front, so times are counted from the spike placed there.
    for (let i = 0, top = 0; i < end; i++) if (Math.abs(d[i]) > top) { top = Math.abs(d[i]); zero = i / b.sampleRate; }
    pack = b;
  } catch { /* the made-up sounds stay in use; the next tap tries again */ }
  fetching = false;
}
/** For the team radio, which makes its own sounds. */
export const radioLine = () => (ctx ? { ctx, out, noise } : null);
/** Turns the game down while you talk, so teammates hear you and not your phone. A click marks both ends. */
export function talkOver(on: boolean) { if (!ctx) return; const t = ctx.currentTime; hiss(t, 0.05, 0.3, 'bandpass', 2200, 1500, 0.8); level.gain.setTargetAtTime(volume * 1.25 * (on ? 0.25 : 1), t + 0.05, 0.03); }
export const soundsReady = () => !!pack;

interface Play { vol?: number; at?: number; onPeak?: boolean; pan?: number; rate?: number; muffle?: number; handling?: boolean }
const last: Partial<Record<keyof typeof CLIPS, number>> = {};
let hands: AudioBufferSourceNode[] = [];
/** Plays one of the takes, never the same one twice running. False if the recordings aren't here yet. */
function play(name: keyof typeof CLIPS, o: Play = {}): boolean {
  if (!ctx || !pack) return false;
  const takes: readonly (readonly [number, number, number])[] = CLIPS[name];
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === last[name]) i = (i + 1) % takes.length;
  last[name] = i;
  const [from, len, peak] = takes[i], rate = o.rate ?? 0.97 + Math.random() * 0.06, s = ctx.createBufferSource(), g = ctx.createGain();
  let when = ctx.currentTime + (o.at ?? 0) - (o.onPeak ? peak / rate : 0), skip = 0;
  if (when < ctx.currentTime) { skip = (ctx.currentTime - when) * rate; when = ctx.currentTime; }
  if (skip >= len) return true;
  s.buffer = pack; s.playbackRate.value = rate; g.gain.value = o.vol ?? 1;
  let end: AudioNode = s.connect(g);
  if (o.muffle) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.muffle; end = end.connect(f); }
  if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); end = end.connect(p); }
  end.connect(out);
  s.start(when, zero + from + skip, len - skip);
  if (o.handling) { hands.push(s); s.onended = () => { hands = hands.filter((x) => x !== s); }; }
  return true;
}
/** Putting the weapon away cuts its reload short. */
export function stopHandling() { for (const s of hands) try { s.stop(); } catch { /* already over */ } hands = []; }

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
const LOUD: Record<WeaponId, number> = { pistol: 0.8, smg: 0.62, rifle: 0.85, shotgun: 1, sniper: 1, lmg: 0.85 };
/** `metres` and `side` (-1 left to 1 right) say where somebody else's shot came from. */
export function gunshot(id: WeaponId, far = false, metres = 25, side = 0, quiet = false) {
  if (!ctx) return;
  if (quiet) { // a cough and the click of the action
    const t = ctx.currentTime, v = LOUD[id] * (far ? Math.min(0.3, 1.6 / (metres + 3)) : 0.42); if (v < 0.04) return;
    play(id, { vol: v * 0.6, muffle: 900, rate: 1.15, pan: side * 0.85 }); hiss(t, 0.07, v, 'bandpass', 1500, 500, 0.7); hiss(t + 0.03, 0.03, v * 0.5, 'highpass', 3500); if (!far && id === 'sniper') { play('boltOpen', { at: 0.42, vol: 0.6, rate: 1.25, handling: true }); play('boltShut', { at: 0.86, vol: 0.6, onPeak: true, handling: true }); }
    return;
  }
  if (!far) makeRoom(0.35, 0.25);
  if (pack) {
    if (far) { play(`${id}Far`, { vol: LOUD[id] * Math.min(0.62, 7 / (metres + 7)), at: Math.min(0.5, metres / 340), pan: side * 0.85, muffle: Math.max(2200, 15000 - metres * 160) }); return; }
    play(id, { vol: LOUD[id] * 1.7 });
    if (id === 'shotgun') play('pump', { at: 0.27, vol: 0.55, handling: true });
    if (id === 'sniper') { play('boltOpen', { at: 0.42, vol: 0.6, rate: 1.25, handling: true }); play('boltShut', { at: 0.86, vol: 0.6, onPeak: true, handling: true }); }
    return;
  }
  const s = SHOTS[id], t = ctx.currentTime, v = s.vol * (far ? 0.22 : 1);
  if (!far) hiss(t, 0.035, v, 'highpass', s.crack * 0.4);
  hiss(t, 0.11, v * 0.9, 'lowpass', far ? 1200 : s.crack, 300);
  tone(t, 0.13, v, s.body * 1.8, s.body * 0.4);
  hiss(t + 0.02, s.tail, v * 0.3, 'lowpass', 1500, 180);
}
let shellAt = 0;
/** The empty case landing by your feet, `delay` seconds after the shot. */
export function shellDrop(id: WeaponId, delay: number) {
  if (!ctx || ctx.currentTime < shellAt) return;
  shellAt = ctx.currentTime + 0.1; // a machine gun's brass blurs together anyway
  play(id === 'shotgun' ? 'hull' : 'brass', { at: delay + 0.55 + Math.random() * 0.2, vol: 0.16 + Math.random() * 0.12, pan: 0.3 + Math.random() * 0.4, rate: (id === 'sniper' || id === 'lmg' ? 0.86 : 1) + Math.random() * 0.12 });
}
function click(delay: number, pitch: number, vol = 0.35) {
  const t = ctx!.currentTime + delay;
  hiss(t, 0.035, vol, 'bandpass', pitch * 2, pitch, 3);
  tone(t, 0.025, vol * 0.4, pitch, pitch * 0.6, 'square');
}
// When each part of the reload happens, as a share of the whole. Matches the movements in view.ts.
type Step = [clip: keyof typeof CLIPS, at: number, vol: number];
const RELOAD: Record<WeaponId, Step[]> = {
  pistol: [['pistolOut', 0.14, 0.7], ['pistolIn', 0.58, 0.8], ['pistolRack', 0.84, 0.75]],
  smg: [['smgOut', 0.15, 0.75], ['smgIn', 0.58, 0.85], ['riflePull', 0.77, 0.6], ['rifleGo', 0.88, 0.7]],
  rifle: [['rifleOut', 0.15, 0.7], ['rifleIn', 0.58, 0.85], ['riflePull', 0.77, 0.7], ['rifleGo', 0.88, 0.8]],
  shotgun: [['shellIn', 0.19, 0.8], ['shellIn', 0.39, 0.8], ['shellIn', 0.59, 0.8], ['shellIn', 0.78, 0.8], ['pump', 0.92, 0.75]],
  sniper: [['rifleOut', 0.15, 0.65], ['rifleIn', 0.58, 0.8], ['boltOpen', 0.76, 0.75], ['boltShut', 0.88, 0.75]],
  lmg: [['coverOpen', 0.13, 0.8], ['smgOut', 0.29, 0.8], ['rifleIn', 0.72, 0.9], ['coverShut', 0.84, 0.9], ['riflePull', 0.91, 0.8], ['rifleGo', 0.97, 0.9]],
};
export function reloadSound(id: WeaponId, ms: number) {
  if (!ctx) return;
  const s = ms / 1000;
  stopHandling();
  if (pack) { for (const [clip, at, vol] of RELOAD[id]) play(clip, { at: at * s, vol, onPeak: true, handling: true }); return; }
  click(s * 0.12, 1100); click(s * 0.55, 800, 0.45); click(s * 0.8, 1500); click(s * 0.88, 1000, 0.45);
}
export const dryFire = () => { if (ctx && !play('dry', { vol: 0.5 })) click(0, 2200, 0.25); };
export const switchSound = () => { stopHandling(); if (ctx) { click(0, 700, 0.25); click(0.09, 1200, 0.2); } };
/** A round landing on a person: a dull slap, a crack for the head, a knock on armor. Never a chime. */
export function hitSound(kind: 'hit' | 'head' | 'out' | 'armor') {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'armor') { play('ting', { vol: 0.3, rate: 0.62, muffle: 2600 }); hiss(t, 0.06, 0.5, 'lowpass', 1600, 300); return; }
  hiss(t, 0.05, 0.7, 'lowpass', kind === 'head' ? 4200 : 2200, 350); tone(t, 0.09, 0.55, 210, 70);
  if (kind === 'head') hiss(t, 0.018, 0.8, 'highpass', 2600);
  if (kind === 'out') { tone(t + 0.05, 0.2, 0.7, 130, 42); hiss(t + 0.05, 0.16, 0.5, 'lowpass', 900, 180); }
}
let tingAt = 0;
/** A round on a drone's shell. Some skip off and whine away. */
export function metalHit(metres: number, side: number, lens = false) {
  if (!ctx || ctx.currentTime < tingAt) return; tingAt = ctx.currentTime + 0.035;
  const v = Math.min(0.95, 7 / (metres + 4)), at = 0.02 + Math.min(0.2, metres / 340), pan = side * 0.8;
  if (!play('ting', { vol: v, at, pan, rate: 0.88 + Math.random() * 0.3 })) { clink(metres, side, 'wall', 7); return; }
  if (lens) for (let i = 0; i < 5; i++) hiss(ctx.currentTime + at + i * 0.03, 0.05, v * 0.35, 'bandpass', 5200 + Math.random() * 3000, 3600, 6); // the glass goes
  else if (Math.random() < 0.35) play('glance', { vol: v * 0.32, at: at + 0.015, pan: pan + (Math.random() - 0.5) * 0.8, rate: 0.85 + Math.random() * 0.35 });
}
/** A drone blowing apart in the air. */
export function droneBoom(metres: number, side: number) {
  if (!ctx) return; makeRoom(0.25, 0.8);
  if (!play('droneBoom', { ...away(metres, side), vol: Math.min(1.1, 11 / (metres + 6)) })) explosion(metres, side);
}
interface Hum { all: GainNode; pan: StereoPannerNode; tone: OscillatorNode[]; air: BiquadFilterNode; stop: () => void }
const hums = new Map<string, Hum>();
/** Rotors you can hear coming, louder up close. `sick` is 0 to 1: a damaged drone labours and stutters. */
export function hum(id: string, metres: number, side: number, sick: number) {
  if (!ctx) return; let h = hums.get(id); const c = ctx, t = c.currentTime;
  if (!h) {
    const all = c.createGain(), pan = c.createStereoPanner(), air = c.createBiquadFilter(), mix = c.createGain(), wind = c.createBufferSource(), windy = c.createGain(), soft = c.createBiquadFilter(), k = 0.9 + Math.random() * 0.25;
    all.gain.value = 0; soft.type = 'lowpass'; soft.frequency.value = 2600; mix.gain.value = 0.16; air.type = 'bandpass'; air.Q.value = 0.9; air.frequency.value = 1500; windy.gain.value = 0.3;
    const tones = [148, 151.5, 297, 446].map((f) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * k; o.detune.value = Math.random() * 12; o.connect(mix); o.start(); return o; });
    wind.buffer = noise; wind.loop = true; wind.connect(air).connect(windy).connect(all); wind.start(t, Math.random()); mix.connect(soft).connect(all); all.connect(pan).connect(out);
    h = { all, pan, tone: tones, air, stop: () => { all.gain.setTargetAtTime(0, c.currentTime, 0.03); for (const o of [...tones, wind]) o.stop(c.currentTime + 0.25); setTimeout(() => pan.disconnect(), 500); } }; hums.set(id, h);
  }
  h.all.gain.setTargetAtTime(Math.min(0.34, 0.62 / (metres + 0.8)) * (sick > 0.3 && Math.random() < sick * 0.2 ? 0.35 : 1), t, 0.07); h.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, side)), t, 0.06);
  for (const o of h.tone) o.detune.setTargetAtTime(Math.sin(t * 2.3 + h.tone.length) * 35 - sick * 260 + (Math.random() - 0.5) * 420 * sick, t, 0.08);
}
export function hushHum(id?: string) { for (const [k, h] of [...hums]) if (!id || k === id) { h.stop(); hums.delete(k); } }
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

// Sound takes time to arrive, and distance takes the edge off it.
const away = (metres: number, side: number): Play => ({ at: Math.min(0.5, metres / 340), pan: side * 0.8, muffle: Math.max(1200, 16000 - metres * 380) });
export function explosion(metres: number, side = 0) {
  if (!ctx) return; makeRoom(0.2, 1.2);
  const t = ctx.currentTime + Math.min(0.5, metres / 340), v = Math.min(1, 9 / (metres + 6));
  if (play('blast', { ...away(metres, side), vol: Math.min(1.3, v * 1.5), rate: 0.94 + Math.random() * 0.08 })) return;
  hiss(t, 0.06, v, 'highpass', 1800); hiss(t, 0.7, v, 'lowpass', 2600, 90); hiss(t + 0.05, 2, v * 0.45, 'lowpass', 700, 60);
  tone(t, 0.6, v, 95, 24); tone(t, 0.25, v * 0.6, 180, 40, 'triangle');
}
/** A blast up close leaves everything dull and ringing for a few seconds. `power` is 0 to 1. */
export function deafen(power: number) {
  if (!ctx || power < 0.15) return;
  const t = ctx.currentTime + 0.12, f = ears.frequency;
  f.cancelScheduledValues(t); f.setValueAtTime(Math.max(350, 3000 - power * 2700), t); f.setValueAtTime(Math.max(350, 3000 - power * 2700), t + 0.6 + power); f.exponentialRampToValueAtTime(20000, t + 1.5 + power * 4.5);
  const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 4100; g.gain.setValueAtTime(0.07 * power, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 1.5 + power * 4); o.connect(g).connect(level); o.start(t); o.stop(t + 1.6 + power * 4);
}
/** Your own pulse, when you are badly hurt. */
export const heartbeat = () => { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.13, 0.5, 62, 38); tone(t + 0.2, 0.15, 0.36, 54, 34); };
export const duckSound = (down: boolean) => { if (!ctx) return; hiss(ctx.currentTime, down ? 0.26 : 0.2, 0.26, 'lowpass', down ? 1400 : 500, down ? 300 : 1100); };
/** A round going past. `side` is -1 for left to 1 for right. */
export function whizz(side: number) {
  if (!ctx || play('crack', { vol: 0.65, pan: side, rate: 1 + Math.random() * 0.25 })) return;
  const keep = out, pan = ctx.createStereoPanner();
  pan.pan.value = side; pan.connect(keep); out = pan;
  hiss(ctx.currentTime, 0.02, 0.6, 'highpass', 5000); hiss(ctx.currentTime, 0.2, 0.45, 'bandpass', 3800, 900, 4);
  out = keep;
}
/** Hinges creak, the lid knocks. Quieter from further away. */
export const crateSound = (metres: number) => { if (!ctx) return; const t = ctx.currentTime, v = Math.min(1, 2.2 / (1 + metres * 0.35)); for (let i = 0; i < 5; i++) tone(t + i * 0.07, 0.09, 0.05 * v, 210 + i * 38, 260 + i * 44, 'sawtooth'); hiss(t + 0.02, 0.4, 0.12 * v, 'bandpass', 700, 1500, 4); tone(t + 0.46, 0.14, 0.5 * v, 130, 62); hiss(t + 0.46, 0.12, 0.35 * v, 'lowpass', 1500, 300); };
/** A plane going over. */
export const planeSound = () => { if (!ctx) return; const t = ctx.currentTime; hiss(t, 5, 0.22, 'lowpass', 180, 520, 1); hiss(t + 2.5, 5, 0.2, 'lowpass', 480, 120, 1); };
export const pinSound = (vol = 0.7) => { if (ctx && !play('pin', { vol })) { click(0, 2600, 0.3); click(0.12, 1700, 0.2); } };
/** Steel hitting a floor or a wall. `speed` is in metres a second. */
export function clink(metres: number, side: number, on: string, speed: number, glass = false) {
  if (!ctx || glass || speed < 0.4) return;
  const keep = out, pan = ctx.createStereoPanner(), t = ctx.currentTime + Math.min(0.2, metres / 340), v = Math.min(1, speed / 7) * Math.min(1, 4 / (metres + 2)), k = 0.92 + Math.random() * 0.16;
  pan.pan.value = side * 0.8; pan.connect(keep); out = pan;
  for (const [f, l, a] of [[2140, 0.1, 0.22], [3480, 0.07, 0.16], [5270, 0.045, 0.1]]) tone(t, l, v * a, f * k, f * k * 0.985);
  hiss(t, 0.03, v * 0.5, 'bandpass', 2600, 1500, 1.5); tone(t, on === 'floor' ? 0.06 : 0.1, v * 0.5, on === 'floor' ? 190 : 130, 70);
  out = keep;
}
/** A drone hitting the ground. */
export function crash(metres: number, side: number, speed: number) {
  if (!ctx) return; const t = ctx.currentTime, v = Math.min(1, speed / 6) * Math.min(1, 7 / (metres + 4));
  if (play('droneFall', { vol: v, pan: side * 0.8, rate: 0.9 + Math.random() * 0.2 })) return;
  tone(t, 0.16, v * 0.7, 120, 45); hiss(t, 0.12, v * 0.6, 'lowpass', 2400, 400); for (let i = 0; i < 4; i++) clink(metres, side, 'floor', speed * (0.9 - i * 0.2));
}
/** Tearing open a dressing and winding it on. */
export const dressSound = () => { if (!ctx) return; const t = ctx.currentTime; hiss(t, 0.22, 0.3, 'bandpass', 2600, 5200, 1.2); for (let i = 0; i < 4; i++) hiss(t + 0.5 + i * 0.38, 0.2, 0.13, 'bandpass', 900, 1900, 0.9); };
/** Straps and heavy cloth. */
export const bagSound = (open: boolean) => { if (!ctx) return; const t = ctx.currentTime; if (open) { hiss(t, 0.16, 0.3, 'bandpass', 3800, 6200, 1.5); hiss(t + 0.1, 0.34, 0.24, 'lowpass', 1300, 380); } else hiss(t, 0.24, 0.2, 'lowpass', 500, 1300); };
/** Glass, a splash, then cloth pushed into the neck. */
export const makeSound = () => { if (!ctx) return; const t = ctx.currentTime; for (const [d, f] of [[0, 3100], [0.09, 3900]]) tone(t + d, 0.16, 0.09, f, f * 0.98); for (let i = 0; i < 9; i++) hiss(t + 0.5 + i * 0.15, 0.13, 0.1, 'bandpass', 700 + i * 90 + Math.random() * 200, 1100 + i * 90, 5); for (let i = 0; i < 4; i++) hiss(t + 2.1 + i * 0.32, 0.2, 0.14, 'bandpass', 1500, 2600, 1); };
export const grabSound = (glass: boolean) => { if (!ctx) return; if (glass) tone(ctx.currentTime, 0.14, 0.1, 3300, 3200); else play('pin', { vol: 0.35 }); hiss(ctx.currentTime, 0.12, 0.2, 'bandpass', 1800, 3000, 1); };
/** The fall at the start of a match, from `left` seconds before it: wind, the hush inside the clouds, the parachute and the landing. Returns a way to cut it short. */
export function dropSound(left: number, at: { cloudTop: number; cloudEnd: number; chute: number; land: number }): () => void {
  if (!ctx) return () => {};
  const c = ctx, now = c.currentTime, when = (l: number) => now + Math.max(0.01, left - l), keep = out, all = c.createGain(), wind = c.createBufferSource(), low = c.createBiquadFilter(), air = c.createGain(), sway = c.createOscillator(), deep = c.createGain(); all.connect(keep);
  wind.buffer = noise; wind.loop = true; low.type = 'lowpass'; low.Q.value = 0.8; sway.frequency.value = 0.7; deep.gain.value = 160; sway.connect(deep).connect(low.frequency); wind.connect(low).connect(air).connect(all);
  low.frequency.setValueAtTime(700, now); air.gain.setValueAtTime(0.0001, now); air.gain.exponentialRampToValueAtTime(0.34, now + 0.7);
  if (left > at.cloudEnd) { low.frequency.linearRampToValueAtTime(1300, when(at.cloudTop)); low.frequency.linearRampToValueAtTime(420, when(at.cloudTop) + 0.35); low.frequency.setValueAtTime(420, when(at.cloudEnd)); }
  low.frequency.linearRampToValueAtTime(2300, when(at.chute + 0.1)); air.gain.linearRampToValueAtTime(0.62, when(at.chute + 0.05)); low.frequency.setTargetAtTime(480, when(at.chute), 0.16); air.gain.setTargetAtTime(0.13, when(at.chute), 0.2); air.gain.setTargetAtTime(0.0001, when(at.land + 0.2), 0.16);
  wind.start(now, Math.random()); sway.start(now); wind.stop(when(0)); sway.stop(when(0));
  out = all; if (left > at.chute) { const t = when(at.chute); hiss(t - 0.16, 0.2, 0.5, 'bandpass', 900, 3200); tone(t, 0.42, 0.85, 95, 34); hiss(t, 0.5, 0.8, 'lowpass', 1500, 160); for (let i = 1; i < 6; i++) hiss(t + 0.22 + i * 0.27, 0.13, 0.16 / i, 'bandpass', 700, 420); }
  if (left > at.land) { const t = when(at.land); tone(t, 0.22, 0.7, 82, 36); hiss(t, 0.17, 0.5, 'lowpass', 900, 130); hiss(t + 0.05, 0.3, 0.2, 'highpass', 2600, 4200); } out = keep;
  return () => { all.gain.setTargetAtTime(0, c.currentTime, 0.06); wind.stop(c.currentTime + 0.4); sway.stop(c.currentTime + 0.4); };
}
/** Three, two, one, then go. */
export const countSound = (go: boolean) => { if (!ctx) return; const t = ctx.currentTime; tone(t, go ? 0.5 : 0.13, 0.32, go ? 1318 : 659, undefined, 'triangle'); if (go) tone(t, 0.5, 0.2, 1976, undefined, 'triangle'); };
export const dangerBeep = () => { if (ctx) tone(ctx.currentTime, 0.07, 0.3, 1900, 1900, 'square'); };
/** `power` over 0.25 leaves your ears ringing. */
export function flashSound(metres: number, power: number, side = 0) {
  if (!ctx) return;
  const t = ctx.currentTime, v = Math.min(1, 9 / (metres + 6));
  if (!play('blast', { ...away(metres, side), vol: v * 1.2, rate: 1.55 })) { hiss(t, 0.05, v, 'highpass', 2500); hiss(t, 0.4, v * 0.8, 'lowpass', 5000, 200); tone(t, 0.2, v, 160, 40); }
  if (power > 0.25) { tone(t + 0.05, 1.5 + power * 3, 0.16 * power, 3950, 3900); tone(t + 0.05, 1 + power * 2.4, 0.08 * power, 5870, 5850); }
}
/** A pop, then the canister hissing itself empty. */
export function smokeSound(metres: number, side = 0) {
  if (!ctx) return; const keep = out, pan = ctx.createStereoPanner(), t = ctx.currentTime + Math.min(0.2, metres / 340), v = Math.min(1, 4 / (metres + 3)); pan.pan.value = side * 0.8; pan.connect(keep); out = pan;
  tone(t, 0.12, v * 0.6, 260, 70); hiss(t, 0.1, v * 0.7, 'lowpass', 3000, 500); hiss(t + 0.05, 1.8, v * 0.4, 'bandpass', 5200, 3800, 0.8); for (let i = 0; i < 6; i++) hiss(t + 0.8 + i * 1.7, 2.6, v * (0.2 - i * 0.022), 'bandpass', 3900 - i * 220, 3300 - i * 260, 0.9); out = keep;
}
/** Somebody on your team points something out. */
export function pingSound(kind: 'go' | 'foe' | 'crate') { if (!ctx) return; const t = ctx.currentTime; if (kind === 'foe') for (const d of [0, 0.1]) tone(t + d, 0.09, 0.22, 1480, 1400, 'triangle'); else { tone(t, 0.1, 0.2, kind === 'go' ? 880 : 1046, undefined, 'triangle'); tone(t + 0.09, 0.2, 0.2, kind === 'go' ? 1318 : 1568, undefined, 'triangle'); } }
export function fireSound(metres: number, side = 0) {
  if (!ctx) return;
  const t = ctx.currentTime, v = Math.min(1, 6 / (metres + 4)), from = away(metres, side), at = from.at!;
  if (play('bottle', { ...from, vol: v })) { play('whoosh', { ...from, at: at + 0.12, vol: v * 0.9 }); play('burning', { ...from, at: at + 0.4, vol: v * 0.8, rate: 1.08 }); return; }
  for (let i = 0; i < 6; i++) hiss(t + Math.random() * 0.12, 0.06, v * 0.4, 'bandpass', 4200 + Math.random() * 4000, 3000, 8); // glass
  hiss(t + 0.05, 1.1, v * 0.9, 'lowpass', 300, 1400);
  hiss(t + 0.6, 6.2, v * 0.3, 'lowpass', 900, 500);
}
