// Maps you make: where crates, supply drops and walls go, and how far the play area reaches. Plain rules, no browser code.
import type { Vec, Wall } from './field';
import { MOD_ORDER } from './catalog';
import { fill } from './loot';
import type { BuyId } from './rules';

export const FOOT = 0.3048;
export const SIZE = { min: 10, max: 150, step: 5, start: 40 }; // feet from the marked spot to the edge
export const MOST = { things: 24, walls: 40, maps: 12 };
export const THINGS = {
  mix: { name: 'Surprise', tint: '#c99a5b' }, guns: { name: 'Guns', tint: '#e2574c' }, ammo: { name: 'Ammo', tint: '#e6c229' }, medic: { name: 'Bandages', tint: '#ffffff' },
  armor: { name: 'Armor', tint: '#7fb4d8' }, boom: { name: 'Throwables', tint: '#7da453' }, mods: { name: 'Attachments', tint: '#b79be0' }, drop: { name: 'Supply drop', tint: '#ff6a13' },
} as const;
export type Thing = keyof typeof THINGS;
export interface Placed { at: Vec; kind: Thing }
/** `facing` is the way the host aimed when marking the spot, so the map can be turned to fit next time. */
export interface Layout { name: string; r: number; theme: string; indoor: boolean; facing: number | null; things: Placed[]; walls: Wall[] }

/** What a crate of this kind holds. */
export function contents(kind: Thing, rnd = Math.random): BuyId[] {
  const any = <T>(all: T[]) => all[Math.floor(rnd() * all.length)];
  if (kind === 'guns') { const a = any(['smg', 'shotgun'] as const), b = any(['rifle', 'rifle', 'sniper', 'lmg'] as const); return [`gun:${a}`, `ammo:${a}`, `gun:${b}`, `ammo:${b}`]; }
  if (kind === 'ammo') return ['ammo:pistol', 'ammo:smg', 'ammo:shotgun', 'ammo:rifle', any<BuyId>(['ammo:sniper', 'ammo:lmg'])];
  if (kind === 'medic') return ['bandage', 'bandage', 'bandage'];
  if (kind === 'armor') return ['armor:light', 'armor:heavy'];
  if (kind === 'boom') return ['throw:frag', 'throw:flash', 'throw:smoke', 'part:bottle', 'part:rag', 'part:fluid'];
  if (kind === 'mods') { const all = [...MOD_ORDER]; return Array.from({ length: 3 }, (): BuyId => `mod:${all.splice(Math.floor(rnd() * all.length), 1)[0]}`); }
  return fill(kind === 'drop', rnd);
}
const spin = (p: Vec, a: number): Vec => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)].map((n) => Math.round(n * 1000) / 1000) as Vec;
/** Turns everything around the marked spot, counter-clockwise. */
export const turned = <T extends { things: Placed[]; walls: Wall[] }>(l: T, a: number): T => ({ ...l, things: l.things.map((t) => ({ ...t, at: spin(t.at, a) })), walls: l.walls.map(([p, q, h]): Wall => (h ? [spin(p, a), spin(q, a), h] : [spin(p, a), spin(q, a)])) });
const spot = (p: unknown): p is Vec => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 200);
/** Saved maps can be old or damaged, so only sensible parts come through. */
export function readLayout(x: unknown): Layout | null {
  const l = x as Layout; if (!l || typeof l !== 'object' || typeof l.name !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    name: l.name.slice(0, 24), r: Math.max(SIZE.min * FOOT, Math.min(SIZE.max * FOOT, num(l.r) ?? SIZE.start * FOOT)), theme: String(l.theme), indoor: l.indoor === true, facing: num(l.facing),
    things: (Array.isArray(l.things) ? l.things : []).filter((t) => t && spot(t.at) && Object.hasOwn(THINGS, t.kind)).slice(0, MOST.things).map((t) => ({ at: t.at, kind: t.kind })),
    walls: (Array.isArray(l.walls) ? l.walls : []).filter((w) => Array.isArray(w) && spot(w[0]) && spot(w[1])).slice(0, MOST.walls).map((w): Wall => (num(w[2]) ? [w[0], w[1], w[2]!] : [w[0], w[1]])),
  };
}
/** Tidies a wall drawn with a finger: ends meet corners that are close, and nearly square lines become square to `along`. */
export function tidy(a: Vec, b: Vec, walls: Wall[], close: number): [Vec, Vec] {
  const ends = walls.flatMap(([p, q]) => [p, q]), far = (p: Vec, q: Vec) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const meet = (p: Vec) => ends.filter((q) => far(p, q) < close).sort((x, y) => far(x, p) - far(y, p))[0];
  const from = meet(a) ?? a, to = meet(b); if (to && far(to, from) > 0.01) return [from, to];
  const base = walls.length ? Math.atan2(walls[0][1][1] - walls[0][0][1], walls[0][1][0] - walls[0][0][0]) : 0, way = Math.atan2(b[1] - from[1], b[0] - from[0]), quarter = Math.PI / 2, square = base + Math.round((way - base) / quarter) * quarter;
  if (Math.abs(way - square) > 0.2) return [from, b];
  const long = far(from, b) * Math.cos(way - square); return [from, [from[0] + Math.cos(square) * long, from[1] + Math.sin(square) * long]];
}
