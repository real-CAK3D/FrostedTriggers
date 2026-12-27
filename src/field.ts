// Where everybody is, and grenades in flight. Plain maths, no browser code.
// Directions: x = metres east, y = metres north. Yaw is counter-clockwise from north, in radians.
// The host runs this. Positions mix GPS, counted steps and what the cameras see.
import { fly, lands } from './flight';
import type { GameEvent } from './rules';

export type Vec = [number, number];
export interface Where {
  t: 'where';
  run: number; // changes when the page is reloaded, because steps start again from nothing
  home: Vec | null; // latitude and longitude of this phone's first GPS fix
  pos: Vec; // metres moved since then (GPS and steps combined)
  walked: number; // metres by footsteps alone since the page opened
  acc: number; // GPS accuracy in metres
  fine?: boolean; // real AR tracking: right to within centimetres
  sees: { id: string; yaw: number; metres: number }[]; // players on camera right now
}
export type Kind = 'frag' | 'flash' | 'smoke' | 'fire';
export const BELT = ['frag', 'flash', 'smoke'] as const; // what hangs on the belt
export const THROW = { speed: 14, height: 1.5, lift: 0.35, belt: 2, made: 3 }; // belt: frags and flashbangs together. made: molotovs
export const THROWN: Record<Kind, { name: string; short: string; blurb: string; price: number; kg: number; start: number; fuseMs: number; radius: number; damage: number; burnMs: number }> = {
  frag: { name: 'Frag grenade', short: 'Frag', blurb: 'Goes off about 2 seconds after it lands. Deadly up close.', price: 90, kg: 0.4, start: 1, fuseMs: 2200, radius: 6, damage: 115, burnMs: 0 },
  flash: { name: 'Flashbang', short: 'Flash', blurb: 'Blinds and deafens. Looking away helps.', price: 60, kg: 0.25, start: 1, fuseMs: 900, radius: 9, damage: 0, burnMs: 0 },
  smoke: { name: 'Smoke grenade', short: 'Smoke', blurb: 'A thick cloud for 15 seconds. Nobody can see through it, but bullets go through.', price: 50, kg: 0.35, start: 0, fuseMs: 900, radius: 3.6, damage: 0, burnMs: 15000 },
  fire: { name: 'Molotov', short: 'Molotov', blurb: 'Bursts where it lands and burns for 7 seconds.', price: 0, kg: 0.75, start: 0, fuseMs: 0, radius: 3.2, damage: 13, burnMs: 7000 },
};
export const KINDS = Object.keys(THROWN) as Kind[];
const BURN_EVERY = 500; // fire does its damage this often
export const SMOKE = { growMs: 2200, fadeMs: 3500, thick: 1.2 }; // thick: metres of smoke you can't see through
/** How big a cloud is, as a share of its full size, this long after it burst. */
export const smokeSize = (ms: number) => (ms < 0 ? 0 : Math.min(1, 0.25 + (0.75 * ms) / SMOKE.growMs) * Math.min(1, Math.max(0, THROWN.smoke.burnMs - ms) / SMOKE.fadeMs));
/** How many metres of the line from a to b are inside a round cloud. */
export function through(a: Vec, b: Vec, at: Vec, r: number): number {
  const d: Vec = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]); if (l < 0.01 || r <= 0) return 0;
  const k = ((at[0] - a[0]) * d[0] + (at[1] - a[1]) * d[1]) / l, off = Math.hypot(a[0] + (d[0] / l) * k - at[0], a[1] + (d[1] / l) * k - at[1]); if (off >= r) return 0;
  const h = Math.sqrt(r * r - off * off); return Math.max(0, Math.min(l, k + h) - Math.max(0, k - h));
}

export const along = (yaw: number, d: number): Vec => [-Math.sin(yaw) * d, Math.cos(yaw) * d];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
export const len = (a: Vec) => Math.hypot(a[0], a[1]);
export const num = (v: unknown, limit = 1e7) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit ? v : 0);
const vec = (v: unknown): Vec => (Array.isArray(v) ? [num(v[0]), num(v[1])] : [0, 0]);

/** A marked wall: its two ends, in metres from the spot where everybody marked their phone. Low cover, like a sofa or a car, also has a height. */
export type Wall = [a: Vec, b: Vec, height?: number];
export const side = (a: Vec, b: Vec, p: Vec) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
/** The first wall that a straight line between two points would have to go through. */
export const wallBetween = (walls: Wall[], p: Vec, q: Vec) => walls.find(([a, b]) => side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) <= 0);
const LOST = 4; // metres. Further off than this, the phone really is on the other side

interface Sight { v: Vec; at: number; a: Vec; b: Vec }
/** Moves walls so they are measured from somewhere else. */
export const from = (walls: Wall[], at: Vec): Wall[] => walls.map(([a, b, h]) => (h ? [sub(a, at), sub(b, at), h] : [sub(a, at), sub(b, at)]));
export type Cover = 'wall' | 'low' | false;
interface Live { id: number; kind: Kind; from: string; boomAt: number; endAt: number; burst: boolean; land: Vec; start: Record<string, { rel: Vec; pos: Vec }> }

export class Field {
  private people = new Map<string, { home: Vec | null; pos: Vec; acc: number }>();
  private sights = new Map<string, Sight>();
  private live: Live[] = [];
  private runs = new Map<string, number>();
  private walks = new Map<string, { last: number; total: number }>();
  private marks = new Map<string, Vec>(); // where each phone was, by its own count, when it stood in the zone
  private bodies = new Map<string, { at: Vec; raw: Vec }>(); // like marks, but nobody walks through a marked wall
  walls: Wall[] = [];
  ceiling = 0; // metres, or 0 outdoors
  private count = 0;
  private exact = new Set<string>();

  private who(id: string) {
    let p = this.people.get(id);
    if (!p) this.people.set(id, (p = { home: null, pos: [0, 0], acc: 999 }));
    return p;
  }
  report(id: string, w: Where, now: number) {
    const p = this.who(id), run = num(w.run);
    const at = num(w.walked), k = this.walks.get(id), same = this.runs.get(id) === run;
    this.walks.set(id, { last: at, total: (k?.total ?? 0) + (k && same ? Math.max(0, at - k.last) : 0) });
    if (this.runs.get(id) !== run) { if (this.runs.has(id)) this.marks.delete(id); this.runs.set(id, run); }
    p.home = Array.isArray(w.home) ? vec(w.home) : null;
    p.pos = vec(w.pos);
    p.acc = num(w.acc) || 999;
    if (w.fine === true) this.exact.add(id); else this.exact.delete(id);
    this.follow(id);
    if (Array.isArray(w.sees)) for (const s of w.sees.slice(0, 8)) this.sight(id, s.id, num(s.yaw), num(s.metres, 200), now);
  }
  /** `a` sees `b` this far away in this direction. Beats GPS. */
  sight(a: string, b: string, yaw: number, metres: number, now: number) {
    if (metres <= 0 || a === b || typeof b !== 'string') return;
    const [x, y, v]: [string, string, Vec] = a < b ? [a, b, along(yaw, metres)] : [b, a, along(yaw + Math.PI, metres)];
    this.sights.set(`${x}|${y}`, { v, at: now, a: this.who(x).pos, b: this.who(y).pos });
  }
  /** Where `b` is, seen from `a`. Null when there is no way to tell. */
  between(a: string, b: string, now: number): Vec | null {
    if (a === b) return [0, 0];
    const [x, y] = a < b ? [a, b] : [b, a], p = this.who(x), q = this.who(y), s = this.sights.get(`${x}|${y}`);
    let gps: Vec | null = null;
    if (p.home && q.home && p.acc <= 30 && q.acc <= 30) {
      const north = (q.home[0] - p.home[0]) * 111320, east = (q.home[1] - p.home[1]) * 111320 * Math.cos((p.home[0] * Math.PI) / 180);
      gps = add([east, north], sub(q.pos, p.pos));
      if (len(gps) > 500) return null;
    }
    // Phones lined up at the same spot can count from there, which is closer than two GPS fixes and works indoors.
    const i = this.bodies.get(x), j = this.bodies.get(y), lined = i && j ? sub(j.at, i.at) : null;
    let v = lined ?? gps;
    if (lined && this.exact.has(x) && this.exact.has(y)) return a < b ? lined : [-lined[0], -lined[1]]; // nothing beats two phones that both know where they are
    if (s && now - s.at < 20000) {
      const seen = add(s.v, sub(sub(q.pos, s.b), sub(p.pos, s.a)));
      // The camera is more exact, unless it is so far from the GPS that it probably mistook somebody.
      if (!v || lined || len(sub(seen, v)) < p.acc + q.acc + 12) v = seen;
    }
    return v && (a < b ? v : [-v[0], -v[1]]);
  }
  /** For each player: where `from` is, seen from them. */
  seenBy(from: string, ids: string[], now: number): Record<string, Vec> {
    const out: Record<string, Vec> = {};
    for (const id of ids) { const v = this.between(id, from, now); if (v) out[id] = v; }
    return out;
  }
  toss(kind: Kind, by: string, yaw: number, launch: number, ids: string[], now: number): GameEvent {
    const start: Live['start'] = {}, stood = this.bodies.get(by)?.at, path = fly(kind, yaw, launch, { walls: stood ? from(this.walls, stood) : [], ceiling: this.ceiling });
    for (const id of ids) { const rel = this.between(by, id, now); if (rel) start[id] = { rel, pos: this.who(id).pos }; }
    const boomAt = now + path.boom * 1000;
    const g: Live = { id: ++this.count, kind, from: by, land: lands(kind, path), boomAt, endAt: boomAt + THROWN[kind].burnMs, burst: false, start };
    this.live.push(g);
    return { t: 'grenade', n: g.id, kind, from: by, path, rel: this.seenBy(by, ids, now) };
  }
  /** Grenades going off now, and fires doing damage, with how far each player is from the middle. */
  due(now: number): { n: number; kind: Kind; from: string; first: boolean; near: { id: string; metres: number; covered: Cover }[] }[] {
    const ready = this.live.filter((g) => now >= g.boomAt), out = ready.map((g) => {
      const first = !g.burst;
      g.burst = true;
      g.boomAt += BURN_EVERY;
      return {
        n: g.id, kind: g.kind, from: g.from, first,
        near: Object.entries(g.start).map(([id, s]) => { const to = sub(g.land, add(s.rel, sub(this.who(id).pos, s.pos))); return { id, metres: len(to), covered: this.covered(id, to) }; }),
      };
    });
    this.live = this.live.filter((g) => !g.burst || g.boomAt <= g.endAt);
    return out;
  }
  /** Metres walked in the match so far, by footsteps. */
  walked(id: string) { return this.walks.get(id)?.total ?? 0; }
  /** Where this phone is, from the marked spot. Null if it never marked it. */
  here(id: string): Vec | null { const at = this.marks.get(id); return at ? sub(this.who(id).pos, at) : null; }
  /** Where this phone is from the marked spot, and how many metres that could be off. */
  spot(id: string): [number, number, number] | null { const b = this.bodies.get(id); return b ? [Math.round(b.at[0] * 100) / 100, Math.round(b.at[1] * 100) / 100, this.exact.has(id) ? 0.35 : 2.5] : null; }
  /** GPS wanders a few metres, which would put someone hugging a wall on the wrong side of it. People can't walk through walls, so a step that would is slid along it instead. */
  private follow(id: string) {
    const raw = this.here(id), b = this.bodies.get(id);
    if (!raw) { this.bodies.delete(id); return; }
    if (!b || !this.walls.length || len(sub(raw, b.at)) > LOST) { this.bodies.set(id, { at: raw, raw }); return; }
    const step = add(sub(raw, b.raw), sub(raw, b.at).map((v) => v * 0.05) as Vec), hit = wallBetween(this.walls, b.at, add(b.at, step));
    b.raw = raw;
    if (!hit) { b.at = add(b.at, step); return; }
    const d = sub(hit[1], hit[0]), k = (step[0] * d[0] + step[1] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1), slid = add(b.at, [d[0] * k, d[1] * k]);
    if (!wallBetween(this.walls, b.at, slid)) b.at = slid;
  }
  /** Is there a marked wall between this player and a point this far from them? Low cover only helps if you duck. */
  private covered(id: string, to: Vec): Cover {
    const b = this.bodies.get(id); if (!b) return false;
    const there = add(b.at, to);
    return wallBetween(this.walls.filter((w) => !w[2]), b.at, there) ? 'wall' : wallBetween(this.walls.filter((w) => w[2]), b.at, there) ? 'low' : false;
  }
  /** This player says they are standing in the middle of the zone. Each phone measures from there, so GPS being off by the same amount everywhere stops mattering. */
  mark(id: string, at?: Vec) { this.marks.set(id, at ?? this.who(id).pos); this.bodies.delete(id); this.follow(id); }
  marked(id: string) { return this.marks.has(id); }
  /** The shared spot, and this phone itself, both by the phone's own count. */
  markOf(id: string): Vec | null { return this.marks.get(id) ?? null; }
  posOf(id: string): Vec { return this.who(id).pos; }
  unmark() { this.marks.clear(); this.bodies.clear(); }
  /** Metres from the middle of the zone, or null if this phone never marked it. */
  fromZone(id: string): number | null { const at = this.marks.get(id); return at ? len(sub(this.who(id).pos, at)) : null; }
  clear() { this.live = []; }
}
