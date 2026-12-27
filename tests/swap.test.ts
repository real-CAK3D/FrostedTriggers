import { afterEach, describe, expect, it } from 'vitest';
import type { Crate } from '../src/loot';
import { act, cantTake, dropsOf, ground, join, newMatch, start, swapFor, tick, type BuyId } from '../src/rules';
import { Cutter, pack, PACKET, unpack, voiceBytes } from '../src/voice';

const game = () => { const m = newMatch(); join(m, 'a', 'A'); join(m, 'b', 'B'); m.loot = true; start(m, 0); m.crates = []; m.spots = { a: [0, 0, 0.35], b: [0.5, 0, 0.35] }; return m; };
const put = (m: ReturnType<typeof game>, items: BuyId[]) => { const c: Crate = { id: 99, at: [0, 1], drop: false, items, openAt: 1, by: '', landAt: 0, emptyAt: 0 }; m.crates.push(c); return c; };
afterEach(() => { ground.plan = []; });
describe('swapping', () => {
  it('leaves the gun in your hand, with the rounds it had', () => {
    const m = game(), a = m.players.a, c = put(m, ['gun:lmg']); a.guns.rifle = { mag: 7, reserve: 11 }; a.held = 'rifle'; a.rig = 3;
    const why = cantTake(a, 'gun:lmg', 5000), s = swapFor(a, 'gun:lmg', 5000); expect(why).toMatch(/too heavy/); expect(s).toBe('gun:rifle');
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'gun:lmg' }, 5000)[0].t).toBe('refused');
    expect(act(m, 'a', { t: 'take', crate: 99, item: 'gun:lmg', leave: s! }, 5000)[0]).toMatchObject({ t: 'took', left: 'gun:rifle' }); expect(a.held).toBe('lmg'); expect(a.guns.rifle).toBeUndefined(); expect(c.items).toEqual(['gun:rifle']); expect(c.emptyAt).toBe(0);
    act(m, 'b', { t: 'take', crate: 99, item: 'gun:rifle' }, 6000); expect(m.players.b.guns.rifle).toEqual({ mag: 7, reserve: 11 }); expect(c.emptyAt).toBe(6000);
  });
  it('trades a flashbang for a frag, and never offers what will not help', () => {
    const m = game(), a = m.players.a; a.throws.frag = 0; a.throws.flash = 2; put(m, ['throw:frag', 'gun:lmg']); expect(swapFor(a, 'throw:frag', 1)).toBe('throw:flash');
    act(m, 'a', { t: 'take', crate: 99, item: 'throw:frag', leave: 'throw:flash' }, 5000); expect([a.throws.frag, a.throws.flash]).toEqual([1, 1]); a.throws.frag = 2; a.throws.flash = 0; expect(swapFor(a, 'throw:frag', 1)).toBeNull(); expect(swapFor(a, 'bandage', 1)).toBeNull();
  });
  it('refuses to give up things you do not have', () => {
    const m = game(), a = m.players.a; a.throws.frag = 2; a.throws.flash = 0; const c = put(m, ['throw:frag']);
    for (const leave of ['throw:flash', 'gun:pistol', 'gun:rifle', 'gun:constructor', 'throw:frag', 'rig'] as BuyId[]) expect(act(m, 'a', { t: 'take', crate: 99, item: 'throw:frag', leave }, 5000)[0].t).toBe('refused'); expect(c.items).toEqual(['throw:frag']);
  });
});
describe('putting things down', () => {
  it('makes a pile a teammate can take from, and adds to one close by', () => {
    const m = game(), a = m.players.a; a.guns.smg = { mag: 3, reserve: 0 }; a.held = 'smg'; a.throws.frag = 1; expect(dropsOf(a)).toContain('gun:smg'); expect(dropsOf(a)).not.toContain('gun:pistol');
    expect(act(m, 'a', { t: 'drop', item: 'gun:smg', yaw: 0 }, 5000)[0].t).toBe('dropped'); act(m, 'a', { t: 'drop', item: 'throw:frag', yaw: 0 }, 5100); expect(m.crates).toHaveLength(1); const c = m.crates[0]; expect(c.pile).toBe(true); expect(c.at).toEqual([0, 0.8]); expect(c.items).toEqual(['gun:smg', 'throw:frag']); expect(a.held).toBe('pistol');
    act(m, 'b', { t: 'take', crate: c.id, item: 'gun:smg' }, 5200); expect(m.players.b.guns.smg).toEqual({ mag: 3, reserve: 0 });
    expect(act(m, 'a', { t: 'drop', item: 'gun:pistol' }, 6000)).toEqual([]);
  });
  it('gains no rounds by dropping and picking up', () => { const m = game(), a = m.players.a; a.guns.smg = { mag: 0, reserve: 2 }; act(m, 'a', { t: 'drop', item: 'gun:smg' }, 5000); act(m, 'a', { t: 'take', crate: m.crates[0].id, item: 'gun:smg' }, 6000); expect(a.guns.smg).toEqual({ mag: 0, reserve: 2 }); });
  it('does not stop new crates coming', () => { const m = game(); for (let i = 0; i < 9; i++) { const c = put(m, ['bandage']); c.id = 200 + i; c.pile = true; c.at = [i, 9]; } for (let t = 0; t < 60000; t += 500) tick(m, t); expect(m.crates.some((c) => !c.pile && !c.drop)).toBe(true); });
});
describe('radio speech', () => {
  it('sounds the same after packing', () => { const s = Float32Array.from({ length: 200 }, (_, i) => Math.sin(i / 5) * 0.6), r = unpack(pack(s)); for (let i = 0; i < 200; i++) expect(Math.abs(r[i] - s[i])).toBeLessThan(0.03); expect(unpack(pack(new Float32Array([0, 5, -5, NaN])))[1]).toBeCloseTo(1); });
  it('cuts 60 ms packets from any microphone speed', () => { for (const hz of [16000, 44100, 48000]) { const c = new Cutter(hz); let n = 0; for (let i = 0; i < hz; i += 1000) n += c.feed(new Float32Array(Math.min(1000, hz - i))).length; expect(n).toBe(Math.floor(8000 / PACKET)); expect(c.rest()!.length).toBe(8000 % PACKET); } });
  it('takes only small packets of bytes', () => { expect(voiceBytes('hello')).toBeNull(); expect(voiceBytes(new Uint8Array(5000))).toBeNull(); expect(voiceBytes(new Uint8Array(0))).toBeNull(); expect(voiceBytes(new Uint8Array([1, 2]).buffer)).toEqual(new Uint8Array([1, 2])); });
});
