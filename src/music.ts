// Plays the soundtrack. One piece at a time, fading from one to the next. Written by tools/make-music.py.
import { musicLine } from './audio';
import { LEAD_IN, TUNES, type Tune } from './tunes';

let wanted: Tune | null = null, on: { t: Tune; s: AudioBufferSourceNode; g: GainNode } | null = null, sting = 0, loud = 1, off = false;
const kept = new Map<Tune, Promise<AudioBuffer>>();
function fetchTune(t: Tune, ctx: AudioContext) {
  let p = kept.get(t);
  if (!p) {
    p = fetch(`./music/${t}.mp3?v=1`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b));
    p.catch(() => setTimeout(() => kept.delete(t), 15000)); // no connection: try again in a while
    for (const old of kept.keys()) if (kept.size > 2 && old !== on?.t) { kept.delete(old); break; } // they take a lot of memory
  } else kept.delete(t);
  kept.set(t, p); return p;
}
function fadeOut(seconds: number) {
  const a = musicLine(), was = on; on = null; if (!a || !was) return;
  const t = a.ctx.currentTime; was.g.gain.setTargetAtTime(0, t, seconds / 4); was.s.stop(t + seconds * 1.5);
}
/** Asks for a piece. Safe to call all the time: it only acts when something changes. */
export function playTune(t: Tune | null, level = 1) {
  const a = musicLine(); if (!a || off) return;
  if (level !== loud) { loud = level; on?.g.gain.setTargetAtTime(level, a.ctx.currentTime, 0.4); }
  if (performance.now() < sting && t && TUNES[t].loop) return; // let the win or lose music finish
  if (t === wanted && (on || !t)) return;
  wanted = t; if (!t) { fadeOut(1.2); return; }
  void fetchTune(t, a.ctx).then((b) => {
    if (wanted !== t || on?.t === t || off) return;
    fadeOut(TUNES[t].loop ? 1.6 : 0.4);
    const s = a.ctx.createBufferSource(), g = a.ctx.createGain(), now = a.ctx.currentTime; s.buffer = b;
    if (TUNES[t].loop) { s.loop = true; s.loopStart = LEAD_IN * 0.9; s.loopEnd = LEAD_IN * 0.9 + TUNES[t].long; }
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(loud, now + (TUNES[t].loop ? 0.8 : 0.05)); s.connect(g).connect(a.into); s.start(now, TUNES[t].loop ? LEAD_IN * 0.9 : 0);
    on = { t, s, g }; if (!TUNES[t].loop) { sting = performance.now() + TUNES[t].long * 1000 - 700; s.onended = () => { if (on?.s === s) on = null; }; }
  }, () => { if (wanted === t) wanted = null; });
}
/** The short piece when a match ends. */
export function endTune(won: boolean) { sting = 0; playTune(won ? 'win' : 'lose'); if (musicLine() && !off) sting = performance.now() + 4000; }
/** The phone was put away, or the music is turned off. */
export function quiet(q: boolean) { off = q; if (q) { fadeOut(0.2); wanted = null; sting = 0; } }
export const playing = () => on?.t ?? null;
