import { describe, expect, it } from 'vitest';
import { graze, identify, zoneAt, type Body } from '../src/aim';
import { along, len, type Vec } from '../src/field';
import { Lineup } from '../src/lineup';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const turnBy = (v: Vec, a: number): Vec => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The host is right about everything. The guest's directions are out by `wrong`, and it counts from somewhere of its own. */
function look(l: Lineup, o: { host: Vec; guest: Vec; wrong: number; origin: Vec; now: number; noise?: number }) {
  const d: Vec = [o.guest[0] - o.host[0], o.guest[1] - o.host[1]], far = len(d), yaw = Math.atan2(-d[0], d[1]), n = o.noise ?? 0;
  l.saw('p1', 'p2', yaw + rnd() * 0.03 * n, far * (1 + rnd() * 0.15 * n), o.now - 90);
  l.saw('p2', 'p1', yaw + Math.PI - o.wrong + rnd() * 0.03 * n, far * (1 + rnd() * 0.15 * n), o.now);
  const pos: Vec = [o.guest[0] + o.origin[0], o.guest[1] + o.origin[1]];
  l.pair('p1', 'p2', o.host, pos, o.now); return pos;
}

describe('lining up by looking at each other', () => {
  it('finds how far the guest is turned, and where the shared spot is', () => {
    for (const wrong of [0, 0.5, -2.4, 3.1]) {
      const l = new Lineup(), origin: Vec = [12, -5]; let now = 1000;
      for (let i = 0; i < 6; i++) look(l, { host: [1, 2], guest: [3, 5], wrong, origin, now: (now += 250), noise: 1 });
      const f = l.fit('p2')!; expect(f).not.toBeNull();
      expect(Math.abs(wrap(f.turn - wrong))).toBeLessThan(0.05); expect(len([f.spot[0] - 12, f.spot[1] + 5])).toBeLessThan(0.6);
      // A crate the host put down is in the same place for the guest once it has turned.
      const crate: Vec = [4, 1], seen: Vec = [crate[0] + f.spot[0] - (3 + 12), crate[1] + f.spot[1] - (5 - 5)]; expect(len([seen[0] - 1, seen[1] + 4])).toBeLessThan(0.6);
    }
  });
  it('waits until both see each other, and long enough', () => {
    const l = new Lineup(); for (let i = 0; i < 10; i++) { l.saw('p1', 'p2', 0, 3, i * 250); l.pair('p1', 'p2', [0, 0], [0, 0], i * 250); } expect(l.fit('p2')).toBeNull();
    const k = new Lineup(); for (let i = 1; i < 4; i++) look(k, { host: [0, 0], guest: [0, 3], wrong: 1, origin: [0, 0], now: i * 250 }); expect(k.fit('p2')).toBeNull();
  });
  it('does not believe two people who disagree about the distance', () => {
    const l = new Lineup(); for (let i = 1; i < 9; i++) { l.saw('p1', 'p2', 0, 2, i * 250); l.saw('p2', 'p1', 1, 9, i * 250); l.pair('p1', 'p2', [0, 0], [0, 0], i * 250); } expect(l.fit('p2')).toBeNull();
  });
  it('fixes a badly lined-up phone during a match, but only after two looks agree', () => {
    const l = new Lineup(), spot: Vec = [0, 0]; let now = 0, fixed: number | null = null, spells = 0;
    for (let spell = 0; spell < 3 && fixed === null; spell++) { spells++; now += 4000; for (let i = 0; i < 7; i++) { look(l, { host: [spell, 0], guest: [spell * 0.5, 4], wrong: 0.6, origin: [0, 0], now: (now += 250), noise: 1 }); const f = l.drift('p2', spot, now); if (f) { fixed = f.turn; break; } } }
    expect(spells).toBe(2); expect(Math.abs(fixed! - 0.6)).toBeLessThan(0.08);
  });
  it('leaves a phone alone when it is lined up well, however rough the distances', () => {
    const l = new Lineup(); let now = 0; for (let i = 0; i < 400; i++) { if (i % 20 === 0) now += 3000; look(l, { host: [0, 0], guest: [Math.sin(i / 30) * 3, 5], wrong: 0.03, origin: [0, 0], now: (now += 250), noise: 1.6 }); expect(l.drift('p2', [0, 0], now)).toBeNull(); }
  });
  it('is not fooled when both players watch the same passer-by', () => {
    const l = new Lineup(); let now = 0, moved = 0; const A: Vec = [0, 0], B: Vec = [4, 0];
    for (let i = 0; i < 120; i++) { now += 250; const x: Vec = [-6 + i * 0.12, 4], s = (p: Vec) => { const d: Vec = [x[0] - p[0], x[1] - p[1]]; return [Math.atan2(-d[0], d[1]), len(d)] as const; }, a = s(A), b = s(B); l.saw('p1', 'p2', ...a, now); l.saw('p2', 'p1', ...b, now); l.pair('p1', 'p2', A, B, now); if (l.drift('p2', [0, 0], now)) moved++; }
    expect(moved).toBe(0);
  });
});

describe('fairer hits', () => {
  const body = (): Body => { const pts = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 })), set = (i: number, x: number, y: number) => (pts[i] = { x, y, v: 1 }); set(0, 100, 50); set(7, 108, 48); set(8, 92, 48); set(11, 130, 90); set(12, 70, 90); set(23, 118, 180); set(24, 82, 180); return { pts, look: null }; };
  it('counts a shot that only just missed, and not one that missed', () => {
    expect(zoneAt(body(), 141, 130)).toBeNull(); expect(graze(body(), 141, 130)).toBe('arm');
    expect(graze(body(), 175, 130)).toBeNull(); expect(graze(body(), 100, 5)).toBeNull();
  });
  const red = [0.9, 0.1, ...Array(20).fill(0)], blue = [0, 0, 0, 0, 0, 0.9, 0.1, ...Array(15).fill(0)];
  it('one against one: a badly lined-up phone or odd light does not lose the hit', () => {
    expect(identify(red, [{ id: 'z', look: null, off: 6 }], false)).toBe('z');
    expect(identify(red, [{ id: 'z', look: red, off: 9 }], false)).toBe('z');
    expect(identify(blue, [{ id: 'z', look: red, off: 0.5 }], false)).toBe('z');
    expect(identify(blue, [{ id: 'z', look: red, off: 9 }], false)).toBeNull(); // wrong clothes and wrong place
  });
  it('with more players, somebody in the wrong place is still not a hit', () => { expect(identify(red, [{ id: 'y', look: red, off: 6 }, { id: 'z', look: blue, off: 6 }], true)).toBeNull(); });
  void along;
});
