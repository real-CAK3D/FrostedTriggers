import { afterEach, describe, expect, it } from 'vitest';
import type { Wall } from '../src/field';
import { danger, type Land } from '../src/land';
import { contents, FOOT, MOST, readLayout, THINGS, tidy, turned, type Thing } from '../src/plan';
import { addCrate, ground, join, newMatch, playReach, start, tick } from '../src/rules';

const game = (goal: 'tags' | 'last' = 'tags') => { const m = newMatch(); join(m, 'a', 'A'); join(m, 'b', 'B'); m.goal = goal; m.loot = true; m.sized = true; m.area = 40 * FOOT; return m; };
afterEach(() => { ground.plan = []; ground.blocks = []; ground.ok = undefined; });
describe('a made map', () => {
  it('puts crates exactly where they were placed, with what was chosen', () => {
    const m = game(); ground.plan = [{ at: [3, 4], kind: 'medic' }, { at: [-5, 2], kind: 'guns' }, { at: [0, 6], kind: 'drop' }, { at: [40, 0], kind: 'ammo' }]; start(m, 0);
    expect(m.crates.map((c) => c.at)).toEqual([[3, 4], [-5, 2]]); expect(m.crates[0].items).toEqual(['bandage', 'bandage', 'bandage']); expect(m.crates[1].items.filter((i) => i.startsWith('gun:'))).toHaveLength(2);
    const drops: unknown[] = []; for (let t = 0; t < 200000; t += 500) for (const e of tick(m, t)) if (e.t === 'drop') drops.push(e.at); expect(drops.length).toBeGreaterThan(0); expect(drops.every((d) => String(d) === '0,6')).toBe(true);
  });
  it('refills emptied places and never doubles up', () => {
    const m = game(); ground.plan = [{ at: [3, 4], kind: 'ammo' }, { at: [-3, 4], kind: 'ammo' }]; start(m, 0); expect(addCrate(m, 1, false)).toBeNull(); m.crates = [m.crates[0]];
    expect(addCrate(m, 2, false)?.at).toEqual([-3, 4]); expect(ground.plan[1].at).toEqual([-3, 4]);
  });
  it('leaves out places the circle has passed', () => { const m = game('last'); ground.plan = [{ at: [10, 0], kind: 'mix' }]; start(m, 0); m.crates = []; m.ring!.r = 3; m.ring!.at = [0, 0]; expect(addCrate(m, 1, false)).toBeNull(); });
  it('uses the chosen size even with walls', () => { const m = game(); m.walls = [[[-30, 0], [30, 0]]]; m.useWalls = true; expect(playReach(m)).toBeCloseTo(12.19); m.sized = false; expect(playReach(m)).toBe(30); });
  it('fills every kind', () => { for (const k of Object.keys(THINGS) as Thing[]) for (let i = 0; i < 20; i++) expect(contents(k).length).toBeGreaterThan(1); });
});
describe('saved maps', () => {
  const l = { name: 'Yard', r: 12, theme: 'dust', indoor: false, facing: 0.4, things: [{ at: [0, 5], kind: 'mix' }], walls: [[[0, 0], [0, 4]], [[1, 0], [1, 4], 0.9]] };
  it('come back the same and turn', () => {
    const r = readLayout(JSON.parse(JSON.stringify(l)))!; expect(r).toEqual(l); const t = turned(r, Math.PI / 2); expect(t.things[0].at[0]).toBeCloseTo(-5); expect(t.things[0].at[1]).toBeCloseTo(0); expect(t.walls[1][2]).toBe(0.9);
    const back = turned(t, -Math.PI / 2); expect(back.things[0].at[1]).toBeCloseTo(5);
  });
  it('drop damaged parts', () => {
    expect(readLayout(null)).toBeNull(); expect(readLayout({ name: 5 })).toBeNull();
    const r = readLayout({ ...l, r: 1e9, things: [...l.things, { at: ['x', 1], kind: 'mix' }, { at: [1, 1], kind: 'constructor' }, ...Array(50).fill({ at: [1, 2], kind: 'ammo' })], walls: [null, [[0, 0]]] })!; expect(r.things).toHaveLength(MOST.things); expect(r.walls).toEqual([]); expect(r.r).toBeCloseTo(45.72);
  });
});
it('squares up walls and closes corners', () => {
  const [a, b] = tidy([0, 0], [4, 0.3], [], 0.4); expect(a).toEqual([0, 0]); expect(b[1]).toBeCloseTo(0); const w: Wall[] = [[a, b]];
  const [c, d] = tidy([4.1, 0.2], [4.2, 3], w, 0.4); expect(c).toEqual(b); expect(d[0]).toBeCloseTo(4); expect(tidy([0, 0], [3, 2], [], 0.4)[1]).toEqual([3, 2]);
});
it('knows roads, buildings and water', () => {
  const l: Land = { homes: [{ p: [[5, 5], [10, 5], [10, 10], [5, 10], [5, 5]], h: 6 }], roads: [{ p: [[-20, -10], [20, -10]], w: 6 }, { p: [[-20, 0], [20, 0]], w: 1.5 }], green: [], water: [[[-9, 3], [-5, 3], [-5, 9], [-9, 9]]], fences: [], trees: [] };
  expect([[7, 7], [0, -8], [0, 0], [-7, 5], [0, 4]].map((p) => danger(l, p as [number, number]))).toEqual(['building', 'road', null, 'water', null]);
});
