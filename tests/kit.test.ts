import { afterEach, describe, expect, it } from 'vitest';
import { MOD_ORDER, MODS, SPARE_MODS, tuned, WEAPONS } from '../src/catalog';
import { Field, smokeSize, through, THROWN } from '../src/field';
import { contents } from '../src/plan';
import type { Crate } from '../src/loot';
import { act, blast, ground, join, loadOf, newMatch, start, swapFor, type BuyId } from '../src/rules';

const game = () => { const m = newMatch(); join(m, 'a', 'A'); join(m, 'b', 'B'); m.loot = true; start(m, 0); m.crates = []; m.spots = { a: [0, 0, 0.35], b: [0.5, 0, 0.35] }; for (const p of Object.values(m.players)) p.safeUntil = 0; return m; };
const put = (m: ReturnType<typeof game>, items: BuyId[]) => { const c: Crate = { id: 99, at: [0, 1], drop: false, items, openAt: 1, by: '', landAt: 0, emptyAt: 0 }; m.crates.push(c); return c; };
afterEach(() => { ground.plan = []; });
describe('attachments', () => {
  it('change the numbers without touching the plain gun', () => {
    const plain = { ...WEAPONS.rifle }, t = tuned('rifle', ['quiet', 'grip', 'big']); expect(WEAPONS.rifle).toEqual(plain); expect(t.damage).toBeLessThan(plain.damage); expect(t.recoil).toBeLessThan(plain.recoil); expect(t.mag).toBe(Math.ceil(plain.mag * 1.5)); expect(tuned('rifle')).toBe(WEAPONS.rifle); expect(tuned('rifle', [])).toBe(WEAPONS.rifle);
  });
  it('go on the gun in your hands, trade places, and come off', () => {
    const m = game(), a = m.players.a, was = loadOf(a); a.points = 1000; a.rig = 3; act(m, 'a', { t: 'buy', item: 'mod:laser' }, 1); expect(a.guns.pistol!.on).toEqual(['laser']); expect(a.mods).toEqual([]); expect(loadOf(a)).toBeCloseTo(was + MODS.laser.kg);
    a.guns.smg = { mag: 10, reserve: 0, on: ['grip'] }; a.held = 'smg'; act(m, 'a', { t: 'buy', item: 'mod:laser' }, 2); expect(a.guns.smg.on).toEqual(['grip']); expect(a.mods).toEqual(['laser']);
    act(m, 'a', { t: 'fit', mod: 'laser' }, 3); expect(a.guns.smg.on).toEqual(['laser']); expect(a.mods).toEqual(['grip']); act(m, 'a', { t: 'unfit', mod: 'laser' }, 4); expect(a.guns.smg.on).toEqual([]); expect(a.mods).toEqual(['grip', 'laser']);
    expect(act(m, 'a', { t: 'fit', mod: 'big' }, 5)).toEqual([]); a.held = 'pistol'; expect(act(m, 'a', { t: 'fit', mod: 'grip' }, 6)[0].t).toBe('refused'); expect(a.mods).toHaveLength(2);
  });
  it('a bigger magazine loads more, and gives the extra back when it comes off', () => {
    const m = game(), a = m.players.a; a.guns.rifle = { mag: 0, reserve: 200, on: ['big'] }; a.held = 'rifle'; act(m, 'a', { t: 'reload' }, 10); expect(a.reloadUntil).toBeGreaterThan(10); a.reloadUntil = 0; const g = a.guns.rifle; g.mag = 45; g.reserve = 0; act(m, 'a', { t: 'unfit', mod: 'big' }, 9000); expect(g.mag + g.reserve).toBe(45); expect(g.mag).toBeLessThanOrEqual(WEAPONS.rifle.mag + 1);
  });
  it('stay on a gun that is put down, and are never lost or doubled', () => {
    const m = game(), a = m.players.a, b = m.players.b; b.rig = 3; a.guns.smg = { mag: 5, reserve: 9, on: ['quiet', 'dot'] }; a.held = 'smg'; act(m, 'a', { t: 'drop', item: 'gun:smg', yaw: 0 }, 5000); expect(a.guns.smg).toBeUndefined(); const c = m.crates[0]; act(m, 'b', { t: 'take', crate: c.id, item: 'gun:smg' }, 5100); expect(b.guns.smg).toEqual({ mag: 5, reserve: 9, on: ['quiet', 'dot'] });
    act(m, 'b', { t: 'sell', weapon: 'smg' }, 5200); expect(b.mods.sort()).toEqual(['dot', 'quiet']);
  });
  it('the bag has room for only so many, and bad names do nothing', () => {
    const m = game(), a = m.players.a; a.points = 5000; a.rig = 3; a.guns.pistol!.on = ['dot', 'quiet', 'laser', 'big']; a.mods = MOD_ORDER.slice(0, SPARE_MODS); expect(act(m, 'a', { t: 'buy', item: `mod:${MOD_ORDER[4]}` }, 1)[0].t).toBe('refused');
    for (const mod of ['constructor', '__proto__', 'x']) { expect(act(m, 'a', { t: 'fit', mod: mod as 'dot' }, 2)).toEqual([]); expect(() => act(m, 'a', { t: 'buy', item: `mod:${mod}` as BuyId }, 3)).not.toThrow(); } expect(a.mods).toHaveLength(SPARE_MODS); expect(a.points).toBe(5000);
  });
  it('a silencer keeps the shot quiet, and the map maker can hide three different ones', () => {
    const m = game(), a = m.players.a; a.guns.pistol!.on = ['quiet']; expect(act(m, 'a', { t: 'fire', weapon: 'pistol', pellets: [], yaw: 0, pitch: 0 }, 9000)[0]).toMatchObject({ t: 'shot', quiet: true }); a.guns.pistol!.on = []; expect(act(m, 'a', { t: 'fire', weapon: 'pistol', pellets: [], yaw: 0, pitch: 0 }, 12000)[0]).not.toHaveProperty('quiet');
    expect(new Set(contents('mods', Math.random)).size).toBe(3);
  });
});
describe('smoke', () => {
  it('blocks a line that goes through enough of it', () => {
    expect(through([0, 0], [10, 0], [5, 0], 2)).toBeCloseTo(4); expect(through([0, 0], [10, 0], [5, 3], 2)).toBe(0); expect(through([5, 0], [10, 0], [5, 0], 2)).toBeCloseTo(2); expect(through([0, 0], [4, 0], [5, 0], 2)).toBeCloseTo(1); expect(through([6, 0], [10, 0], [2, 0], 2)).toBe(0);
    expect(smokeSize(-1)).toBe(0); expect(smokeSize(5000)).toBe(1); expect(smokeSize(THROWN.smoke.burnMs)).toBe(0);
  });
  it('hurts nobody, shares the belt, and swaps for a frag', () => {
    const m = game(), a = m.players.a; expect(blast(m, 'a', 'smoke', [{ id: 'b', metres: 0, covered: 0 as never }], 9000)).toEqual([]); expect(m.players.b.health).toBe(100);
    a.throws = { frag: 2, flash: 0, smoke: 0, fire: 0 }; put(m, ['throw:smoke']); expect(swapFor(a, 'throw:smoke', 1)).toBe('throw:frag'); act(m, 'a', { t: 'take', crate: 99, item: 'throw:smoke', leave: 'throw:frag' }, 5000); expect(a.throws).toMatchObject({ frag: 1, smoke: 1 });
    const f = new Field(); expect(f.seenBy('a', ['a'], 0)).toEqual({ a: [0, 0] });
  });
});
