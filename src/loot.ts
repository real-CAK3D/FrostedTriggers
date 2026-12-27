// Crates to open, and the circle that closes in. Plain rules, no browser code.
// Everybody sees what is in an open crate, and whatever you leave behind is there for the next player.
import { MOD_ORDER, WEAPONS, type ModId, type WeaponId } from './catalog';
import { len, side, wallBetween, type Vec, type Wall } from './field';
import type { BuyId } from './rules';

export interface Crate { id: number; at: Vec; drop: boolean; items: BuyId[]; openAt: number; by: string; landAt: number; emptyAt: number; pile?: boolean; left?: Partial<Record<BuyId, Rounds>> } // pile: put down by a player, no box. left: rounds in guns somebody left.
export interface Rounds { mag: number; reserve: number; on?: ModId[] } // on: what is fitted to it
// openAt, emptyAt: 0 = not yet. drop: came by parachute
export interface Ring { at: Vec; r: number; from: { at: Vec; r: number }; to: { at: Vec; r: number }; moveAt: number; endAt: number; stage: number }

export const LOOT = {
  reach: 1.9, rough: 5, // metres you can open or take from, with exact and with rough tracking
  aroundMs: 45000, dropMs: 70000, fallMs: 9000, liftMs: 700, clearMs: 6000,
};
/** Sizes of play area, by how far out it goes from the marked spot. */
export const AREAS = [{ r: 4, name: 'A few rooms' }, { r: 14, name: 'A yard' }, { r: 35, name: 'A park' }];
/** Each stage waits, then closes to a share of the starting size. Hurt is health lost each second outside. */
export const STAGES = [{ to: 0.68, hurt: 2 }, { to: 0.42, hurt: 3 }, { to: 0.22, hurt: 5 }, { to: 0.08, hurt: 8 }];

const pick = <T>(all: [T, number][], rnd: () => number): T => { let n = rnd() * all.reduce((s, [, w]) => s + w, 0); for (const [v, w] of all) if ((n -= w) <= 0) return v; return all[0][0]; };
const GUNS: [WeaponId, number][] = [['smg', 5], ['shotgun', 5], ['rifle', 3], ['sniper', 1]], BEST: [WeaponId, number][] = [['rifle', 4], ['sniper', 3], ['lmg', 3]];
export function fill(drop: boolean, rnd = Math.random): BuyId[] {
  const gun = pick(drop ? BEST : GUNS, rnd), out: BuyId[] = [];
  if (drop || rnd() < 0.45) out.push(`gun:${gun}`, `ammo:${gun}`); else out.push('ammo:pistol');
  if (drop) out.push('armor:heavy', pick<BuyId>([['power:damage', 1], ['power:shield', 1], ['power:radar', 1]], rnd));
  const extra: [BuyId, number][] = [['bandage', 5], ['armor:light', 3], ['throw:frag', 3], ['throw:flash', 3], ['throw:smoke', 3], [`mod:${MOD_ORDER[Math.floor(rnd() * MOD_ORDER.length)]}`, 5], ['ammo:pistol', 2], ['part:fluid', 1], ['part:bottle', 1], ['power:rapid', 1]];
  for (let n = drop ? 1 : 2; n > 0;) { const x = pick(extra, rnd); if (!out.includes(x)) { out.push(x); n--; } }
  return out;
}

export const inside = (p: Vec, shape: Vec[]) => { let on = false; for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) { const a = shape[i], b = shape[j]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on; } return on; };
export const near = ([a, b]: Wall, p: Vec) => { const d: Vec = [b[0] - a[0], b[1] - a[1]], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return len([p[0] - a[0] - d[0] * k, p[1] - a[1] - d[1] * k]); };
const STEP = 0.4;
/** Everywhere you can walk to from the marked spot without going through a wall. */
export function floorOf(walls: Wall[], r: number): Vec[] {
  const n = Math.min(40, Math.ceil(r / STEP)), step = r / n, seen = new Set(['0,0']), queue: Vec[] = [[0, 0]], out: Vec[] = [];
  while (queue.length) {
    const c = queue.shift()!, p: Vec = [c[0] * step, c[1] * step]; out.push(p);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q: Vec = [c[0] + x, c[1] + y], k = q.join(), to: Vec = [q[0] * step, q[1] * step];
      if (seen.has(k) || len(to) > r || wallBetween(walls, p, to) || walls.some((w) => side(w[0], w[1], to) === 0 && near(w, to) < 0.01)) continue;
      seen.add(k); queue.push(q);
    }
  }
  return out;
}
/** A place for a crate: on the floor, off the walls, not in a building, and away from the other crates. Null when there is no room. */
export function placeCrate(o: { walls: Wall[]; r: number; at?: Vec; taken: Vec[]; blocks?: Vec[][]; ok?: (p: Vec) => boolean }, rnd = Math.random): Vec | null {
  const mid = o.at ?? [0, 0], all = floorOf(o.walls, o.at ? len(o.at) + o.r : o.r).filter((p) => len([p[0] - mid[0], p[1] - mid[1]]) <= o.r && len(p) > Math.min(1, o.r * 0.3) && o.walls.every((w) => near(w, p) > 0.45) && !o.blocks?.some((b) => inside(p, b) || b.some((q, i) => near([q, b[(i + 1) % b.length]], p) < 0.45))); // on the wall line is neither in nor out
  let best: Vec | null = null, score = 0.8;
  for (let i = 0; i < 24 && all.length; i++) { const p = all[Math.floor(rnd() * all.length)], far = Math.min(o.r, ...o.taken.map((t) => len([t[0] - p[0], t[1] - p[1]]))) * (0.6 + rnd() * 0.4); if (far > score && (!o.ok || o.ok(p))) { best = p; score = far; } }
  return best && [Math.round(best[0] * 100) / 100, Math.round(best[1] * 100) / 100];
}
/** How far the play area reaches: to the furthest wall if there are any. */
export const reachOf = (walls: Wall[], area: number) => (walls.length ? Math.max(2, ...walls.flatMap(([a, b]) => [len(a), len(b)])) : area);

export const newRing = (r: number, now: number, total: number, rnd = Math.random): Ring => { const at: Vec = [0, 0], from = { at, r: r * 1.12 + 0.4 }; return stageOf({ at, r: from.r, from, to: from, moveAt: 0, endAt: 0, stage: -1 }, now, total, from.r, rnd); };
function stageOf(g: Ring, now: number, total: number, full: number, rnd: () => number): Ring {
  const stage = g.stage + 1, s = STAGES[stage]; if (!s) return g;
  const r = Math.max(1, full * s.to), way = rnd() * Math.PI * 2, off = rnd() * (g.r - r) * 0.8, part = total / STAGES.length;
  return { at: g.at, r: g.r, from: { at: g.at, r: g.r }, to: { at: [g.at[0] + Math.cos(way) * off, g.at[1] + Math.sin(way) * off], r }, moveAt: now + part * 0.5, endAt: now + part * 0.92, stage };
}
/** Moves the circle. Total is how long the whole match lasts, in milliseconds. */
export function runRing(g: Ring, now: number, total: number, full: number, rnd = Math.random): Ring {
  const k = Math.max(0, Math.min(1, (now - g.moveAt) / (g.endAt - g.moveAt))), mix = (a: number, b: number) => a + (b - a) * k;
  const next = { ...g, at: [mix(g.from.at[0], g.to.at[0]), mix(g.from.at[1], g.to.at[1])] as Vec, r: mix(g.from.r, g.to.r) };
  return k >= 1 && STAGES[g.stage + 1] ? stageOf(next, now, total, full, rnd) : next;
}
export const roundsIn = (id: WeaponId) => WEAPONS[id].crate;
