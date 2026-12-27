// Turns "a body in the camera picture" into "which part did that shot land on, how far, and who is it".
// Plain maths, no browser code.
import type { Zone } from './catalog';

export interface Pt { x: number; y: number; v: number } // picture pixels, v = how sure the detector is
export interface Body { pts: Pt[]; look: number[] | null }

// MediaPipe body point numbers.
const NOSE = 0, L_EAR = 7, R_EAR = 8, L_SH = 11, R_SH = 12, L_HIP = 23, R_HIP = 24;
const LIMBS: [number, number, Zone][] = [[11, 13, 'arm'], [13, 15, 'arm'], [12, 14, 'arm'], [14, 16, 'arm'], [23, 25, 'leg'], [25, 27, 'leg'], [24, 26, 'leg'], [26, 28, 'leg']];
const ENDS: [number[], Zone][] = [[[15, 17, 19], 'hand'], [[16, 18, 20], 'hand'], [[27, 29, 31], 'foot'], [[28, 30, 32], 'foot']];
const CHEST = 0.55; // the chest is this much of the way from shoulders to hips
const SEEN = 0.5;

const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function toSegment(p: { x: number; y: number }, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export interface Shape { head: { x: number; y: number; r: number }; torso: { x: number; y: number }[]; size: number; torsoLen: number }

export function shapeOf(b: Body): Shape | null {
  const p = b.pts;
  if (p.length < 29 || p[L_SH].v < SEEN || p[R_SH].v < SEEN) return null;
  const sh = mid(p[L_SH], p[R_SH]), hip = mid(p[L_HIP], p[R_HIP]);
  const shoulders = dist(p[L_SH], p[R_SH]);
  const torsoLen = dist(sh, hip);
  // Sideways the shoulders overlap, so lean on torso length as well.
  const size = Math.max(shoulders, torsoLen * 0.62);
  if (size < 6) return null;
  const face = p[L_EAR].v > SEEN && p[R_EAR].v > SEEN ? mid(p[L_EAR], p[R_EAR]) : p[NOSE];
  const pad = size * 0.14;
  const cx = (sh.x + hip.x) / 2;
  const widen = (q: Pt, half: number) => ({ x: q.x + (q.x >= cx ? 1 : -1) * Math.max(pad, half - Math.abs(q.x - cx)), y: q.y });
  return {
    head: { x: face.x, y: face.y, r: size * 0.36 },
    torso: [widen(p[L_SH], size * 0.4), widen(p[R_SH], size * 0.4), widen(p[R_HIP], size * 0.34), widen(p[L_HIP], size * 0.34)],
    size, torsoLen,
  };
}

function inside(p: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  // Order around the centre first: turned bodies can swap left and right.
  const c = { x: poly.reduce((n, q) => n + q.x, 0) / poly.length, y: poly.reduce((n, q) => n + q.y, 0) / poly.length };
  const ring = [...poly].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
}

export function zoneAt(b: Body, x: number, y: number): Zone | null {
  const s = shapeOf(b);
  if (!s) return null;
  const p = { x, y };
  if (dist(p, s.head) <= s.head.r) return 'head';
  if (inside(p, s.torso)) {
    const top = mid(b.pts[L_SH], b.pts[R_SH]), low = mid(b.pts[L_HIP], b.pts[R_HIP]), dx = low.x - top.x, dy = low.y - top.y;
    return ((x - top.x) * dx + (y - top.y) * dy) / (dx * dx + dy * dy || 1) < CHEST ? 'chest' : 'gut';
  }
  for (const [ids, zone] of ENDS) {
    const seen = ids.map((i) => b.pts[i]).filter((q) => q && q.v > SEEN);
    if (!seen.length) continue;
    const c = { x: seen.reduce((n, q) => n + q.x, 0) / seen.length, y: seen.reduce((n, q) => n + q.y, 0) / seen.length };
    if (dist(p, c) < s.size * 0.2) return zone;
  }
  for (const [i, j, zone] of LIMBS) {
    if (b.pts[i].v > SEEN && b.pts[j].v > SEEN && toSegment(p, b.pts[i], b.pts[j]) < s.size * 0.17) return zone;
  }
  return null;
}

/** A shot that only just missed. The camera sees people a moment late, so the edge of a body gets the benefit of the doubt. */
export function graze(b: Body, x: number, y: number, slack = 0.3): Zone | null {
  const s = shapeOf(b); if (!s) return null;
  const p = { x, y }, near = s.size * slack; if (dist(p, s.head) < s.head.r + near * 0.5) return 'head';
  const at = (q: { x: number; y: number }): Pt => ({ ...q, v: 1 }), t = s.torso;
  if (t.some((q, i) => toSegment(p, at(q), at(t[(i + 1) % t.length])) < near)) { const top = mid(b.pts[L_SH], b.pts[R_SH]).y, low = mid(b.pts[L_HIP], b.pts[R_HIP]).y; return y > low ? 'leg' : (y - top) / (low - top || 1) < CHEST ? 'arm' : 'gut'; }
  for (const [i, j, zone] of LIMBS) if (b.pts[i].v > SEEN && b.pts[j].v > SEEN && toSegment(p, b.pts[i], b.pts[j]) < s.size * 0.17 + near) return zone;
  return null;
}

/** Rough distance from how big the torso looks. An adult torso is about half a metre long. */
export function metresAway(b: Body, focalPx: number): number {
  const s = shapeOf(b);
  if (!s) return 100;
  return (0.5 * focalPx) / Math.max(s.torsoLen, s.size * 0.9, 1);
}

// ---- Telling players apart by what they wear -------------------------------------------------
// Shirt and trousers each become a small colour histogram: 8 hues plus black, grey, white.
const BINS = 11;
export const LOOK_SIZE = BINS * 2;

export function colourBins(rgba: ArrayLike<number>): number[] {
  const h = new Array(BINS).fill(0);
  let n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    n++;
    if (max < 45) { h[8]++; continue; }
    if (d / max < 0.2) { h[max > 170 ? 10 : 9]++; continue; }
    let hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue = (hue / 6) * 8;
    // Share between neighbours so a small lighting change can't flip the whole result.
    const lo = Math.floor(hue), f = hue - lo;
    h[lo % 8] += 1 - f;
    h[(lo + 1) % 8] += f;
  }
  return h.map((v) => Math.round((v / Math.max(1, n)) * 1000) / 1000);
}

/** 0 = nothing alike, 1 = same outfit. The shirt counts most; trousers are often hidden. */
export function similarity(a: number[], b: number[]): number {
  const part = (from: number) => {
    let s = 0, any = 0;
    for (let i = from; i < from + BINS; i++) { s += Math.sqrt((a[i] ?? 0) * (b[i] ?? 0)); any += b[i] ?? 0; }
    return any > 0.1 ? s : null;
  };
  const top = part(0) ?? 0;
  let legsA = 0;
  for (let i = BINS; i < BINS * 2; i++) legsA += a[i] ?? 0;
  const legs = legsA > 0.1 ? part(BINS) : null;
  return legs === null ? top : top * 0.65 + legs * 0.35;
}

export interface Candidate { id: string; look: number[] | null; off?: number } // off: how badly their known position disagrees with this body, 1 = about as much as tracking usually is off
/** How far a body in the picture is from where a player should be. Both in metres east and north; `rough` is how far off the tracking can be. */
export function mismatch(seen: [number, number], known: [number, number], rough: number): number {
  const far = Math.hypot(seen[0], seen[1]) || 0.1, ux = seen[0] / far, uy = seen[1] / far, dx = known[0] - seen[0], dy = known[1] - seen[1];
  // Direction is exact in a camera, distance is a guess.
  return Math.hypot((dx * -uy + dy * ux) / (rough + far * 0.05), (dx * ux + dy * uy) / (rough + far * 0.25));
}
/**
 * Who is this body? Null means "a bystander, or can't tell", and the shot counts as a miss.
 * `strict` is false for a two-player match, where the only other player is the likely answer.
 */
export function identify(look: number[] | null, others: Candidate[], strict: boolean): string | null {
  if (!others.length) return null;
  // One against one: whoever the camera sees is the other player, unless both the clothes and the place are plainly wrong.
  // Neither is enough alone. Light changes colours, and a phone that was lined up badly puts people metres off.
  if (!strict && others.length === 1) { const [o] = others, worn = look && o.look ? similarity(o.look, look) : null; return worn !== null && worn < (o.off === undefined ? 0.3 : 0.45) && (o.off ?? 9) > 2.5 ? null : o.id; }
  if (others.some((o) => o.off !== undefined)) {
    // Clothes and position together: either can settle it when the other is unsure.
    const all = others.map((o) => { const worn = look && o.look ? similarity(o.look, look) : null, near = o.off === undefined ? 0.45 : Math.exp(-(o.off ** 2) / 2); return { id: o.id, s: worn === null ? near : near * 0.55 + worn * 0.45, near }; }).sort((a, b) => b.s - a.s);
    if (all[0].s < 0.5 || all[0].near < 0.08) return null; // right clothes in the wrong place is somebody else
    return all.length > 1 && all[0].s - all[1].s < 0.08 ? null : all[0].id;
  }
  if (!look) return null;
  const scored = others.filter((o) => o.look).map((o) => ({ id: o.id, s: similarity(o.look!, look) })).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  if (scored[0].s < (strict ? 0.6 : 0.45)) return null;
  if (scored.length > 1 && scored[0].s - scored[1].s < 0.06) return null;
  return scored[0].id;
}
