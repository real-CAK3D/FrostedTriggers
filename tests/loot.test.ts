import { describe, expect, it } from 'vitest';
import { act, cantTake, hasLoot, join, newMatch, outsideRing, ranking, start, tick, type Match } from '../src/rules';
import { fill, floorOf, LOOT, newRing, placeCrate, runRing } from '../src/loot';
import { shapesFrom } from '../src/land';
import { len, wallBetween, type Vec, type Wall } from '../src/field';

const game = (goal: Match['goal'] = 'tags') => { const m = newMatch(); join(m, 'a', 'Ann'); join(m, 'b', 'Bo'); m.goal = goal; m.loot = true; m.spots = { a: [0, 0, 0.35], b: [0, 0, 0.35] }; start(m, 0); return m; };
const put = (m: Match, items: Match['crates'][0]['items'], at: Vec = [1, 0]) => { m.crates = [{ id: 99, at, drop: false, items, openAt: 0, by: '', landAt: 0, emptyAt: 0 }]; };
describe('crates', () => {
  it('leaves what you cannot carry for the next player', () => {
    const m = game(); put(m, ['gun:lmg', 'bandage']); m.players.a.bandages = 0;
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'bandage' }, 10)).toEqual([]); // still shut
    expect(act(m, 'a', { t: 'open', crate: 99 }, 100)[0].t).toBe('opened');
    expect(act(m, 'a', { t: 'open', crate: 99 }, 120)).toEqual([]);
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'gun:lmg' }, 1000)[0]).toMatchObject({ t: 'refused' }); // too heavy
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'bandage' }, 1000)[0].t).toBe('took');
    m.players.b.rig = 3;
    expect(act(m, 'b', { t: 'take', crate: 99, item: 'gun:lmg' }, 1100)[0].t).toBe('took'); expect(m.players.b.held).toBe('lmg');
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'gun:lmg' }, 1200)[0]).toMatchObject({ t: 'refused', why: 'Somebody else got it' });
    tick(m, 1100 + LOOT.clearMs + 100); expect(m.crates.some((c) => c.id === 99)).toBe(false);
  });
  it('needs you to be there', () => { const m = game(); put(m, ['bandage'], [6, 0]); expect(act(m, 'a', { t: 'open', crate: 99 }, 100)[0]).toMatchObject({ t: 'refused' }); });
  it('gives rounds when you already have the gun, and no level is needed', () => {
    const m = game(); put(m, ['gun:smg']); expect(cantTake(m.players.a, 'gun:smg', 0)).toBeNull(); act(m, 'a', { t: 'open', crate: 99 }, 100); act(m, 'a', { t: 'take', crate: 99, item: 'gun:smg' }, 1000);
    put(m, ['gun:smg']); const had = m.players.a.guns.smg!.reserve; act(m, 'a', { t: 'open', crate: 99 }, 2000); act(m, 'a', { t: 'take', crate: 99, item: 'gun:smg' }, 3000); expect(m.players.a.guns.smg!.reserve).toBe(had + 30);
  });
  it('stays in rooms you can walk to', () => {
    const w: Wall[] = [[[-3, -3], [3, -3]], [[3, -3], [3, 3]], [[3, 3], [-3, 3]], [[-3, 3], [-3, -3]], [[0.8, -3], [0.8, 0.5]], [[0.8, 1.6], [0.8, 3]]]; // two rooms joined by a doorway
    const f = floorOf(w, 8); expect(f.every((p) => Math.abs(p[0]) < 3 && Math.abs(p[1]) < 3)).toBe(true); expect(f.some((p) => p[0] > 1.5)).toBe(true);
    for (let i = 0; i < 40; i++) { const p = placeCrate({ walls: w, r: 8, taken: [] })!; expect(Math.max(Math.abs(p[0]), Math.abs(p[1]))).toBeLessThan(2.6); }
    expect(floorOf([...w, [[0.8, 0.5], [0.8, 1.6]]], 8).some((p) => p[0] > 1)).toBe(false);
  });
  it('keeps out of buildings', () => { for (let i = 0; i < 30; i++) expect(placeCrate({ walls: [], r: 10, taken: [], blocks: [[[-10, 0], [10, 0], [10, 10], [-10, 10]]] })![1]).toBeLessThanOrEqual(0); });
  it('always holds something useful', () => { for (let i = 0; i < 50; i++) { expect(fill(false).length).toBeGreaterThanOrEqual(3); expect(fill(true)).toContain('armor:heavy'); } });
  it('drops supplies during the match', () => { const m = game(); let n = 0; for (let t = 0; t < 200000; t += 500) n += tick(m, t).filter((e) => e.t === 'drop').length; expect(n).toBeGreaterThanOrEqual(2); });
});
describe('last one standing', () => {
  it('shrinks inside itself', () => {
    let g = newRing(14, 0, 300000); const full = g.r; for (let t = 0; t <= 300000; t += 1000) { const was = g; g = runRing(g, t, 300000, full); expect(g.r).toBeLessThanOrEqual(was.r + 1e-9); expect(len([g.to.at[0] - g.from.at[0], g.to.at[1] - g.from.at[1]]) + g.to.r).toBeLessThanOrEqual(g.from.r + 1e-6); }
    expect(g.r).toBeLessThan(2); expect(g.stage).toBe(3);
  });
  it('hurts outside, spares rough tracking, and ends with one player', () => {
    const m = game('last'), out = m.ring!.r + 1; m.spots = { a: [0, 0, 0.35], b: [out, 0, 2.5] }; expect(outsideRing(m, 'b')).toBe(false); m.spots.b[2] = 0.35; expect(outsideRing(m, 'b')).toBe(true);
    let last: string[] = []; for (let t = 0; t < 90000 && m.phase === 'live'; t += 100) last = tick(m, t).map((e) => e.t);
    expect(m.players.b.dead).toBe(true); expect(m.players.b.outs).toBe(1); expect(last).toContain('over'); expect(ranking(m)[0].id).toBe('a');
  });
  it('sells nothing, but always has crates', () => { const m = game('last'); m.loot = false; expect(hasLoot(m)).toBe(true); expect(act(m, 'a', { t: 'buy', item: 'bandage' }, 5)[0]).toMatchObject({ t: 'refused' }); });
});
it('reads OpenStreetMap', () => {
  const g = (y: number, x: number) => ({ lat: 40 + y / 111320, lon: -70 + x / (111320 * Math.cos((40 * Math.PI) / 180)) });
  const l = shapesFrom([{ type: 'way', tags: { building: 'yes', 'building:levels': '3' }, geometry: [g(5, 5), g(5, 10), g(10, 10), g(5, 5)] }, { type: 'way', tags: { highway: 'residential' }, geometry: [g(0, -9), g(0, 9)] }, { type: 'node', tags: { natural: 'tree' }, ...g(1, 2) }], 40, -70);
  expect(l.homes[0]).toEqual({ p: [[5, 5], [10, 5], [10, 10], [5, 5]], h: 9 }); expect(l.roads[0].w).toBe(6); expect(l.trees).toEqual([[2, 1]]); expect(wallBetween([], [0, 0], [1, 1])).toBeUndefined();
});
