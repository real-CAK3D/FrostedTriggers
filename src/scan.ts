// What the phone has learned about the real room: a coarse 3D map built from its distance readings. Plain maths, no browser code.
// x = metres east, y = metres north, z = metres above the floor, counted the same way as Motion.pos.
import { len, type Vec, type Wall } from './field';

export type Spot = [x: number, y: number, z: number];
const CELL = 0.12, FULL = 12, SOLID = 4, REACH = 5;
const at = (v: number) => Math.round(v / CELL);
const key = (x: number, y: number, z: number) => (((x + 512) & 1023) << 20) | (((y + 512) & 1023) << 10) | ((z + 512) & 1023);
const back = (k: number): Spot => [(((k >>> 20) & 1023) - 512) * CELL, (((k >>> 10) & 1023) - 512) * CELL, ((k & 1023) - 512) * CELL];

export class RoomScan {
  private cells = new Map<number, number>();
  get size() { return this.cells.size; }
  clear() { this.cells.clear(); }
  /** Distance readings taken from `eye`. Whatever a reading passes through must be empty, so people who move on are forgotten. */
  add(eye: Spot, points: Spot[]) {
    for (const p of points) {
      const d: Spot = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], far = Math.hypot(...d);
      if (far < 0.3) continue;
      for (let s = 0.3; s < Math.min(far, REACH) - 0.35; s += CELL * 0.9) {
        const k = key(at(eye[0] + (d[0] / far) * s), at(eye[1] + (d[1] / far) * s), at(eye[2] + (d[2] / far) * s)), n = this.cells.get(k);
        if (n !== undefined) { if (n <= 1) this.cells.delete(k); else this.cells.set(k, n - 1); }
      }
      if (far > REACH) continue;
      const k = key(at(p[0]), at(p[1]), at(p[2]));
      this.cells.set(k, Math.min(FULL, (this.cells.get(k) ?? 0) + 2));
    }
    if (this.cells.size > 60000) for (const [k, n] of this.cells) if (n < SOLID) this.cells.delete(k);
  }
  /** Is there something solid on the straight line between two points? Their own surroundings don't count. */
  blocked(a: Spot, b: Spot): boolean {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], far = Math.hypot(...d); let last = -1;
    for (let s = 0.4; s < far - 0.4; s += CELL / 2) {
      const z = a[2] + (d[2] / far) * s; if (z < 0.15) continue; // the floor
      const k = key(at(a[0] + (d[0] / far) * s), at(a[1] + (d[1] / far) * s), at(z));
      if (k === last) continue; last = k;
      if ((this.cells.get(k) ?? 0) >= SOLID) return true;
    }
    return false;
  }
  /** Room to put something down here: nothing solid from ankle to waist. */
  clearAt(p: Vec, wide = 0.3): boolean {
    for (let x = at(p[0] - wide); x <= at(p[0] + wide); x++) for (let y = at(p[1] - wide); y <= at(p[1] + wide); y++) for (let z = 2; z < 9; z++) if ((this.cells.get(key(x, y, z)) ?? 0) >= SOLID) return false;
    return true;
  }
  /** Straight walls standing in the map. */
  walls(): Wall[] {
    // Columns that are solid at many heights are walls; furniture is lower.
    const tall = new Map<number, Set<number>>();
    for (const [k, n] of this.cells) { const z = k & 1023; if (n < SOLID || z < 515 || z > 531) continue; const c = k - z; let s = tall.get(c); if (!s) tall.set(c, (s = new Set())); s.add(z); }
    const solid = [...tall].filter(([c, s]) => { // depth is noisy, so count the heights of close neighbours too
      const all = new Set(s); for (const d of [1 << 20, -(1 << 20), 1 << 10, -(1 << 10)]) tall.get(c + d)?.forEach((z) => all.add(z)); return all.size >= 8;
    }).map(([c]): Vec => { const [x, y] = back(c | 512); return [x, y]; });
    return linesIn(solid);
  }
}

const STEP = Math.PI / 90, WIDE = 0.15;
/** Finds straight runs in a cloud of dots, strongest first, squares them up and joins their corners. */
export function linesIn(dots: Vec[]): Wall[] {
  let left = dots; const found: { a: Vec; b: Vec; angle: number; n: number }[] = [];
  for (let round = 0; round < 14 && left.length >= 6; round++) {
    let best = { n: 0, angle: 0, r: 0 };
    for (let i = 0; i < 90; i++) {
      const c = Math.cos(i * STEP), s = Math.sin(i * STEP), votes = new Map<number, number>();
      for (const p of left) { const r = Math.round((p[0] * c + p[1] * s) / WIDE); votes.set(r, (votes.get(r) ?? 0) + 1); }
      for (const [r, n] of votes) if (n > best.n) best = { n, angle: i * STEP, r: r * WIDE };
    }
    if (best.n < 6) break;
    const c = Math.cos(best.angle), s = Math.sin(best.angle), near = left.filter((p) => Math.abs(p[0] * c + p[1] * s - best.r) < WIDE * 1.4);
    // The longest stretch without a big gap: doorways split a wall.
    const run = near.map((p) => ({ p, t: -p[0] * s + p[1] * c })).sort((a, b) => a.t - b.t);
    let from = 0, top = [0, 0]; for (let i = 1; i <= run.length; i++) if (i === run.length || run[i].t - run[i - 1].t > 0.55) { if (run[i - 1].t - run[from].t > run[top[1]].t - run[top[0]].t) top = [from, i - 1]; from = i; }
    const part = run.slice(top[0], top[1] + 1), gone = new Set(part.map((q) => q.p)), long = part[part.length - 1].t - part[0].t;
    if (long < 0.7 || part.length < 5) { const all = new Set(near); left = left.filter((p) => !all.has(p)); continue; }
    left = left.filter((p) => !gone.has(p) && !(Math.abs(p[0] * c + p[1] * s - best.r) < WIDE * 2.2 && -p[0] * s + p[1] * c > part[0].t - 0.1 && -p[0] * s + p[1] * c < part[part.length - 1].t + 0.1));
    // Best straight fit through the stretch.
    const m: Vec = [part.reduce((n, q) => n + q.p[0], 0) / part.length, part.reduce((n, q) => n + q.p[1], 0) / part.length];
    let xx = 0, xy = 0, yy = 0; for (const { p } of part) { const x = p[0] - m[0], y = p[1] - m[1]; xx += x * x; xy += x * y; yy += y * y; }
    const way = Math.atan2(2 * xy, xx - yy) / 2;
    found.push({ a: [m[0] - (Math.cos(way) * long) / 2, m[1] - (Math.sin(way) * long) / 2], b: [m[0] + (Math.cos(way) * long) / 2, m[1] + (Math.sin(way) * long) / 2], angle: way, n: long });
  }
  if (!found.length) return [];
  // Most rooms are square: turn walls that are nearly square to the longest one so they are.
  const main = found.reduce((a, b) => (b.n > a.n ? b : a)).angle;
  for (const w of found) {
    const off = w.angle - main, turn = Math.round(off / (Math.PI / 2)) * (Math.PI / 2) - off; if (Math.abs(turn) > 0.16) continue;
    const m: Vec = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], way = w.angle + turn, h = len([w.b[0] - w.a[0], w.b[1] - w.a[1]]) / 2;
    w.a = [m[0] - Math.cos(way) * h, m[1] - Math.sin(way) * h]; w.b = [m[0] + Math.cos(way) * h, m[1] + Math.sin(way) * h]; w.angle = way;
  }
  // Ends that nearly meet are a corner.
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const p = found[i], q = found[j], u: Vec = [p.b[0] - p.a[0], p.b[1] - p.a[1]], v: Vec = [q.b[0] - q.a[0], q.b[1] - q.a[1]], det = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(det) < 0.35 * len(u) * len(v)) continue;
    const k = ((q.a[0] - p.a[0]) * v[1] - (q.a[1] - p.a[1]) * v[0]) / det, x: Vec = [p.a[0] + u[0] * k, p.a[1] + u[1] * k];
    for (const e of ['a', 'b'] as const) for (const f of ['a', 'b'] as const) if (len([p[e][0] - x[0], p[e][1] - x[1]]) < 0.7 && len([q[f][0] - x[0], q[f][1] - x[1]]) < 0.7) { p[e] = [...x]; q[f] = [...x]; }
  }
  const cm = (p: Vec): Vec => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
  return found.map((w): Wall => [cm(w.a), cm(w.b)]);
}
