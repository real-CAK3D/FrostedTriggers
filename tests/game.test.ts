import { describe, expect, it } from 'vitest';
import { FAIR, REVIVE, RULES, WEAPONS, ZONE } from '../src/catalog';
import { act, blast, burden, cantBuy, carryLimit, footsteps, helperOf, heldBy, join, leave, levelOf, mayWatch, loadOf, newMatch, reloadTime, ranking, setMode, start, teamScores, zoneTarget, tick, useThrow, type Match, type Pellet } from '../src/rules';
import { colourBins, identify, metresAway, zoneAt, type Body } from '../src/aim';

function game(mode: 'solo' | 'teams' = 'solo'): Match {
  const m = newMatch();
  join(m, 'a', 'Ann'); join(m, 'b', 'Bo'); join(m, 'c', 'Cy');
  setMode(m, mode);
  start(m, 0);
  tick(m, 5000); // past spawn protection
  return m;
}
const at = (targetId: string, zone: Pellet['zone'] = 'chest', metres = 5): Pellet => ({ targetId, zone, metres });
const shoot = (m: Match, now: number, ...pellets: Pellet[]) => act(m, 'a', { t: 'fire', weapon: m.players.a.held, pellets }, now);

describe('shooting', () => {
  it('takes health, uses ammo and pays points', () => {
    const m = game();
    shoot(m, 5000, at('b'));
    expect(m.players.b.health).toBe(76);
    expect(m.players.a.guns.pistol!.mag).toBe(14);
    expect(m.players.a.score).toBe(25);
    expect(m.players.a.points).toBe(RULES.startPoints + 25);
  });
  it('a tag puts you out, then you come back', () => {
    const m = game();
    for (let i = 0; i < 3; i++) shoot(m, 5000 + i * 300, at('b', 'head'));
    expect(m.players.a.tags).toBe(1);
    expect(m.players.a.headshots).toBe(1);
    expect(m.players.b.outUntil).toBeGreaterThan(0);
    const score = m.players.a.score;
    shoot(m, 6500, at('b'));
    expect(m.players.a.score).toBe(score); // no points for shooting someone who is out
    expect(tick(m, 5600 + RULES.respawnMs)).toContainEqual({ t: 'back', id: 'b', left: 2 });
    expect(m.players.b.health).toBe(100);
  });
  it('ignores shots faster than the weapon can fire', () => {
    const m = game();
    for (let i = 0; i < 50; i++) shoot(m, 5000 + i, at('b', 'arm'));
    expect(m.players.a.shots).toBeLessThanOrEqual(3);
  });
  it('allows the full rate of fire', () => {
    const m = game();
    m.players.a.guns.smg = { mag: 30, reserve: 0 }; m.players.a.held = 'smg';
    for (let i = 0; i < 20; i++) shoot(m, 5000 + i * 75);
    expect(m.players.a.shots).toBe(20);
  });
  it('does not trust extra pellets', () => {
    const m = game();
    shoot(m, 5000, ...Array(20).fill(at('b')));
    expect(m.players.b.health).toBe(76);
  });
  it('protects teammates', () => {
    const m = game('teams'); // a and c share a team
    shoot(m, 5000, at('c'));
    expect(m.players.c.health).toBe(100);
  });
  it('is weaker far away', () => {
    const m = game();
    shoot(m, 5000, at('b', 'chest', 40));
    expect(m.players.b.health).toBeGreaterThan(80);
  });
});

describe('reload and shop', () => {
  it('moves spare rounds into the magazine after the reload time', () => {
    const m = game();
    shoot(m, 5000); act(m, 'a', { t: 'reload' }, 5200);
    shoot(m, 5300);
    expect(m.players.a.guns.pistol!.mag).toBe(14);
    tick(m, 5200 + WEAPONS.pistol.reloadMs);
    expect(m.players.a.guns.pistol).toEqual({ mag: 16, reserve: 43 });
  });
  it('sells armor that soaks damage, and refuses when broke', () => {
    const m = game();
    act(m, 'b', { t: 'buy', item: 'armor:light' }, 5000);
    expect(m.players.b).toMatchObject({ armor: 50, points: 0 });
    expect(act(m, 'b', { t: 'buy', item: 'gun:sniper' }, 5000)[0].t).toBe('refused');
    shoot(m, 5000, at('b'));
    expect(m.players.b.armor).toBe(32);
    expect(m.players.b.health).toBe(94);
  });
  it('sells weapons and power-ups', () => {
    const m = game();
    m.players.a.points = 2000; m.players.a.score = 1600;
    act(m, 'a', { t: 'buy', item: 'gun:sniper' }, 5000);
    act(m, 'a', { t: 'buy', item: 'power:damage' }, 5000);
    expect(m.players.a.held).toBe('sniper');
    expect(m.players.a.points).toBe(2000 - 450 - 200);
    shoot(m, 5000, at('b'));
    expect(m.players.b.health).toBe(0);
  });
  it('rejects nonsense items', () => {
    const m = game();
    expect(act(m, 'a', { t: 'buy', item: 'gun:nuke' as never }, 5000)[0].t).toBe('refused');
    expect(m.players.a.points).toBe(RULES.startPoints);
  });
});

describe('aim pays', () => {
  it('pays more for better places and for hits in a row', () => {
    const paid = (zone: Pellet['zone']) => { const m = game(); shoot(m, 5000, at('b', zone)); return m.players.a.score; };
    expect(['head', 'chest', 'gut', 'arm', 'leg', 'hand', 'foot'].map((z) => paid(z as Pellet['zone']))).toEqual([50, 25, 20, 15, 15, 10, 10]);
    const m = game();
    shoot(m, 5000, at('b', 'hand')); shoot(m, 5300, at('b', 'hand')); shoot(m, 5600, at('b', 'hand'));
    expect(m.players.a.score).toBe(10 + 11 + 12);
    shoot(m, 5900); shoot(m, 6200, at('b', 'hand'));
    expect(m.players.a.score).toBe(33 + 10);
    expect(m.players.a).toMatchObject({ bestStreak: 3, hits: 4, shots: 5, zones: { hand: 4 } });
  });
});

describe('bleeding', () => {
  it('drains a wounded player until they are out, and credits the shooter', () => {
    const m = game();
    shoot(m, 5000, at('b'));
    const seen = []; let t = 5000;
    while (!m.players.b.outUntil && t < 120000) seen.push(...tick(m, (t += 50)));
    expect(t).toBeGreaterThan(30000); expect(t).toBeLessThan(60000);
    expect(m.players.a.tags).toBe(1);
    expect(seen).toContainEqual(expect.objectContaining({ t: 'hit', to: 'b', from: 'a', out: true, cause: 'bleed', points: 100 }));
    expect(m.players.b.bleed).toBe(0);
  });
  it('a bandage stops it without giving health back', () => {
    const m = game();
    shoot(m, 5000, at('b', 'arm')); tick(m, 9000);
    const before = m.players.b.health, slow = reloadTime(m.players.b, 9000);
    expect(before).toBeLessThan(86);
    act(m, 'b', { t: 'dress' }, 9000);
    expect(act(m, 'b', { t: 'fire', weapon: 'pistol', pellets: [] }, 9500)).toEqual([]); // hands are busy
    expect(tick(m, 11200)).toContainEqual({ t: 'dressed', id: 'b' });
    const after = m.players.b.health; tick(m, 60000);
    expect(m.players.b.health).toBe(after); expect(after).toBeLessThan(before);
    expect(m.players.b).toMatchObject({ bandages: 1, hurtArm: false }); expect(reloadTime(m.players.b, 60000)).toBeLessThan(slow);
  });
  it('switching weapon stops the dressing', () => {
    const m = game(); shoot(m, 5000, at('b')); act(m, 'b', { t: 'dress' }, 5100); act(m, 'b', { t: 'hold', weapon: 'pistol' }, 5200); tick(m, 9000);
    expect(m.players.b.bleed).toBeGreaterThan(0); expect(m.players.b.bandages).toBe(2);
  });
});

describe('lives', () => {
  const kill = (m: Match, id: string, t: number) => { tick(m, t); m.players.a.guns.pistol!.mag = 15; m.players[id].health = 1; m.players[id].safeUntil = 0; shoot(m, t, at(id)); };
  it('three come-backs, and the fourth is the end', () => {
    const m = game();
    for (let i = 0; i < 4; i++) { expect(m.players.b.dead).toBe(false); kill(m, 'b', 10000 + i * 10000); }
    expect(m.players.b).toMatchObject({ dead: true, outs: 4 });
    tick(m, 60000);
    expect(m.players.b.outUntil).toBeGreaterThan(1e9);
    expect(m.phase).toBe('live'); // Cy is still in
    expect(cantBuy(m.players.b, 'bandage', 60000)).toBe('Out');
    for (let i = 0; i < 4; i++) kill(m, 'c', 70000 + i * 10000);
    const score = m.players.a.score;
    expect(tick(m, 100100)).toContainEqual({ t: 'over' });
    expect(m.players.a.score).toBe(score + RULES.survivorPoints);
  });
  it('a team ends when its last player does', () => {
    const m = game('teams'); // b is alone
    for (let i = 0; i < 4; i++) kill(m, 'b', 10000 + i * 10000);
    expect(tick(m, 40100)).toContainEqual({ t: 'over' });
  });
});

describe('levels and weight', () => {
  it('unlocks weapons by level and says when one is reached', () => {
    const m = game(), a = m.players.a; a.points = 5000;
    expect(cantBuy(a, 'gun:shotgun', 0)).toBe('Level 2');
    a.score = 90;
    expect(shoot(m, 5000, at('b'))).toContainEqual({ t: 'level', id: 'a', level: 2 });
    expect(cantBuy(a, 'gun:shotgun', 0)).toBeNull();
    expect(cantBuy(a, 'gun:lmg', 0)).toBe('Level 6');
  });
  it('refuses what is too heavy until you carry a bigger pack or sell something', () => {
    const m = game(), a = m.players.a; a.points = 5000; a.score = 850;
    expect(levelOf(a.score)).toBe(6);
    expect(cantBuy(a, 'gun:lmg', 0)).toMatch(/kg over/);
    act(m, 'a', { t: 'buy', item: 'rig' }, 5000); act(m, 'a', { t: 'buy', item: 'rig' }, 5000);
    act(m, 'a', { t: 'buy', item: 'gun:lmg' }, 5000);
    expect(a.held).toBe('lmg'); expect(loadOf(a)).toBeLessThanOrEqual(carryLimit(a)); expect(burden(a)).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) act(m, 'a', { t: 'buy', item: 'ammo:lmg' }, 5000);
    expect(loadOf(a)).toBeLessThanOrEqual(carryLimit(a) + 0.001);
    const points = a.points; act(m, 'a', { t: 'sell', weapon: 'lmg' }, 5000);
    expect(a).toMatchObject({ held: 'pistol', points: points + 300 }); expect(a.guns.lmg).toBeUndefined();
  });
  it('armor covers the body only, and heavy rounds get through more', () => {
    const left = (gun: 'pistol' | 'sniper', zone: Pellet['zone']) => { const m = game(); m.players.a.guns.sniper = { mag: 5, reserve: 0 }; m.players.a.held = gun; m.players.b.armor = 100; shoot(m, 5000, at('b', zone)); return 100 - m.players.b.armor; };
    expect(left('pistol', 'leg')).toBe(0); expect(left('pistol', 'chest')).toBe(18); expect(left('sniper', 'chest')).toBe(26);
  });
  it('never leaves anyone without rounds or money for good', () => {
    const m = game(), a = m.players.a; a.points = 0; a.guns.pistol = { mag: 0, reserve: 0 };
    tick(m, 6000); expect(tick(m, 16100)).toContainEqual({ t: 'found', id: 'a', rounds: 10 }); expect(a.guns.pistol!.reserve).toBe(10);
  });
  it('burns hurt but do not bleed', () => { const m = game(); blast(m, 'a', 'fire', [{ id: 'b', metres: 1 }], 5000); expect(m.players.b.health).toBe(87); expect(m.players.b.bleed).toBe(0); });
});

describe('bag and belt', () => {
  it('starts with one of each on the belt, and holds two in any mix', () => {
    const m = game(), a = m.players.a; a.points = 1000;
    expect(a.throws).toEqual({ frag: 1, flash: 1, smoke: 0, fire: 0 });
    expect(cantBuy(a, 'throw:frag', 0)).toBe('Belt full');
    a.throws.flash = 0; act(m, 'a', { t: 'buy', item: 'throw:frag' }, 5000);
    expect(a.throws.frag).toBe(2); expect(cantBuy(a, 'throw:flash', 0)).toBe('Belt full');
    expect(cantBuy(a, 'throw:fire', 0)).toBe('Not for sale');
  });
  it('makes a molotov from a bottle, a rag and lighter fluid', () => {
    const m = game(), a = m.players.a;
    expect(useThrow(m, 'a', 'fire', 5000)).toBe(false);
    act(m, 'a', { t: 'make' }, 5000); expect(a.throws.fire).toBe(0);
    expect(shoot(m, 6000, at('b'))).toEqual([]); // hands are full
    expect(tick(m, 8500)).toContainEqual({ t: 'made', id: 'a' });
    expect(a.throws.fire).toBe(1); expect(a.parts).toEqual({ bottle: 1, rag: 2, fluid: 1 });
    expect(useThrow(m, 'a', 'fire', 9000)).toBe(true);
    act(m, 'a', { t: 'make' }, 10000); tick(m, 14000);
    expect(act(m, 'a', { t: 'make' }, 15000)[0].t).toBe('refused'); // out of bottles
    a.points = 100; for (const k of ['bottle', 'fluid'] as const) act(m, 'a', { t: 'buy', item: `part:${k}` }, 15000);
    expect(a.points).toBe(30); expect(act(m, 'a', { t: 'make' }, 15000)).toEqual([]); expect(a.busyUntil).toBeGreaterThan(0);
  });
  it('wastes nothing when interrupted, and a wound comes first', () => {
    const m = game(), a = m.players.a;
    act(m, 'a', { t: 'make' }, 5000); act(m, 'a', { t: 'hold', weapon: 'pistol' }, 6000); tick(m, 9000);
    expect(a.parts.bottle).toBe(2); expect(a.throws.fire).toBe(0);
    act(m, 'b', { t: 'fire', weapon: 'pistol', pellets: [at('a')] }, 9000); act(m, 'a', { t: 'make' }, 9100); act(m, 'a', { t: 'dress' }, 9200);
    expect(tick(m, 11500)).toContainEqual({ t: 'dressed', id: 'a' }); expect(a.parts.bottle).toBe(2);
  });
});

it('ends on time and keeps scores when someone drops', () => {
  const m = game();
  leave(m, 'b');
  expect(m.players.b.online).toBe(false);
  expect(tick(m, m.endsAt)).toContainEqual({ t: 'over' });
});

describe('aiming', () => {
  const body = (): Body => {
    const pts = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
    const set = (i: number, x: number, y: number) => (pts[i] = { x, y, v: 1 });
    set(0, 100, 50); set(7, 108, 48); set(8, 92, 48);
    set(11, 130, 90); set(12, 70, 90); set(23, 118, 180); set(24, 82, 180);
    set(13, 150, 130); set(15, 160, 170); set(25, 118, 250); set(27, 118, 320); set(17, 162, 182); set(19, 164, 182); set(29, 116, 328); set(31, 126, 332);
    return { pts, look: null };
  };
  it('tells head, body, limbs and misses apart', () => {
    expect(zoneAt(body(), 100, 48)).toBe('head');
    expect(zoneAt(body(), 100, 130)).toBe('chest');
    expect(zoneAt(body(), 100, 165)).toBe('gut');
    expect(zoneAt(body(), 142, 112)).toBe('arm');
    expect(zoneAt(body(), 163, 180)).toBe('hand');
    expect(zoneAt(body(), 118, 285)).toBe('leg');
    expect(zoneAt(body(), 121, 330)).toBe('foot');
    expect(zoneAt(body(), 250, 130)).toBeNull();
  });
  it('estimates distance', () => { expect(metresAway(body(), 900)).toBeCloseTo(5, 0); });
  const px = (r: number, g: number, b: number) => colourBins(Array(50).fill([r, g, b, 255]).flat());
  const wear = (t: [number, number, number], l: [number, number, number]) => [...px(...t), ...px(...l)];
  const red = wear([200, 30, 30], [20, 20, 25]), blue = wear([30, 60, 200], [20, 20, 25]);
  it('knows players by outfit, even in dimmer light, and ignores strangers', () => {
    const others = [{ id: 'r', look: red }, { id: 'b', look: blue }];
    expect(identify(wear([130, 20, 20], [15, 15, 18]), others, true)).toBe('r');
    expect(identify(blue, others, true)).toBe('b');
    expect(identify(wear([40, 190, 50], [200, 190, 170]), others, true)).toBeNull();
    expect(identify(red, [{ id: 'x', look: red }, { id: 'y', look: red }], true)).toBeNull();
  });
});

describe('ducking', () => {
  const near = [{ id: 'b', metres: 3 }];
  it('takes most of the blast once you are down', () => {
    const hurtBy = (down: number) => { const m = game(); if (down >= 0) act(m, 'b', { t: 'duck', on: true }, 9000 - down); blast(m, 'a', 'frag', near, 9000); return 100 - m.players.b.health; };
    expect(hurtBy(-1)).toBe(58); expect(hurtBy(50)).toBe(58); expect(hurtBy(600)).toBe(23);
  });
  it('softens a flashbang but not a fire', () => {
    const m = game(); act(m, 'b', { t: 'duck', on: true }, 8000);
    const e = blast(m, 'a', 'flash', near, 9000).find((x) => x.t === 'flashed'); expect(e && 'power' in e && e.power).toBeCloseTo((1 - (3 / 9) * 0.7) / 2);
    blast(m, 'a', 'fire', near, 9000); expect(m.players.b.health).toBe(87);
  });
  it('stops you shooting and throwing, and lasts four seconds', () => {
    const m = game(), a = m.players.a; act(m, 'a', { t: 'duck', on: true }, 5000);
    expect(shoot(m, 5500, at('b'))).toEqual([]); expect(useThrow(m, 'a', 'frag', 5500)).toBe(false);
    tick(m, 9100); expect(a.downAt).toBe(0);
    act(m, 'a', { t: 'duck', on: true }, 9200); expect(a.downAt).toBe(0); // needs a rest
    act(m, 'a', { t: 'duck', on: true }, 10500); expect(a.downAt).toBe(10500);
  });
});
describe('realistic rules', () => {
  it('drops the old magazine, all but the round in the chamber', () => {
    const m = game(); m.real = true; shoot(m, 5000); act(m, 'a', { t: 'reload' }, 5200); tick(m, 9000);
    expect(m.players.a.guns.pistol).toEqual({ mag: 16, reserve: 30 });
  });
  it('refuses a swap that would leave you with less', () => {
    const m = game(); m.real = true; m.players.a.guns.pistol = { mag: 10, reserve: 4 };
    expect(act(m, 'a', { t: 'reload' }, 5200)[0].t).toBe('refused');
  });
  it('lets you hit your own side, for nothing', () => {
    const m = game(); m.players.a.team = m.players.b.team = 1;
    shoot(m, 5000, at('b')); expect(m.players.b.health).toBe(100);
    m.real = true; const score = m.players.a.score; shoot(m, 6000, at('b')); expect(m.players.b.health).toBeLessThan(100); expect(m.players.a.score).toBe(score);
  });
});

describe('reviving', () => {
  // Ann and Cy against Bo.
  const team = () => { const m = game('teams'); expect([m.players.a.team, m.players.b.team, m.players.c.team]).toEqual([1, 2, 1]); return m; };
  const drop = (m: Match, id: string, now: number) => { m.players[id].health = 1; return act(m, 'b', { t: 'fire', weapon: 'pistol', pellets: [at(id)] }, now); };
  const help = (m: Match, now: number, metres = 2) => act(m, 'a', { t: 'revive', on: true, near: [{ id: 'c', metres }] }, now);
  it('gets a teammate up without costing a life', () => {
    const m = team(), c = m.players.c;
    expect(drop(m, 'c', 6000)).toContainEqual({ t: 'down', id: 'c' });
    expect(c.outs).toBe(0); expect(m.players.b.tags).toBe(1);
    for (let t = 7000; t < 11000; t += 500) { help(m, t); tick(m, t); expect(helperOf(m, c)?.id).toBe('a'); }
    expect(tick(m, 11000)).toContainEqual({ t: 'revived', id: 'c', by: 'a' });
    expect(c).toMatchObject({ health: REVIVE.health, outs: 0, outUntil: 0, helpUntil: 0 }); expect(m.players.a.score).toBe(REVIVE.points);
  });
  it('costs a life when nobody comes, or when they give up', () => {
    const m = team(); drop(m, 'c', 6000); tick(m, 20900); expect(m.players.c.outs).toBe(0);
    tick(m, 21100); expect(m.players.c.outs).toBe(1); tick(m, 27200); expect(m.players.c.health).toBe(100);
    drop(m, 'c', 40000); act(m, 'c', { t: 'giveup' }, 41000); expect(m.players.c.outs).toBe(2);
  });
  it('needs you close, and stops if you walk off or shoot stops you', () => {
    const m = team(); drop(m, 'c', 6000);
    expect(help(m, 7000, 9)[0].t).toBe('refused');
    help(m, 7000); expect(shoot(m, 7200, at('b'))).toEqual([]); tick(m, 8000); tick(m, 8600); expect(m.players.a.busyUntil).toBe(0);
    help(m, 9000); drop(m, 'a', 9500); tick(m, 9600); // nobody left standing
    expect([m.players.a.outs, m.players.c.outs]).toEqual([1, 1]);
  });
  it('is only for teams', () => { const m = game(); drop(m, 'c', 6000); expect(m.players.c).toMatchObject({ helpUntil: 0, outs: 1 }); });
  it('does not pay for picking up someone you shot yourself', () => {
    const m = team(); m.real = true; m.players.c.health = 1; shoot(m, 6000, at('c')); expect(m.players.c.helpUntil).toBeGreaterThan(0);
    for (let t = 7000; t <= 11000; t += 500) { help(m, t); tick(m, t); } expect(m.players.c.outUntil).toBe(0); expect(m.players.a.score).toBe(0);
  });
});
describe('hold the zone', () => {
  const zoned = (mode: 'solo' | 'teams' = 'solo') => { const m = game(mode); m.goal = 'zone'; m.zone.at = 5000; return m; };
  const run = (m: Match, from: number, to: number) => { const e = []; for (let t = from + 100; t <= to; t += 100) e.push(...tick(m, t)); return e; };
  it('is taken by standing in it alone, then runs up time', () => {
    const m = zoned(); m.players.a.inZone = true;
    expect(run(m, 5000, 5000 + ZONE.takeMs + 200)).toContainEqual({ t: 'zone', side: 'a' });
    const before = m.players.a.score; run(m, 9200, 14200); expect(heldBy(m, 'a')).toBeGreaterThanOrEqual(4); expect(m.players.a.score).toBeGreaterThan(before);
    m.players.b.inZone = true; const was = m.zone.held.a; run(m, 14200, 17200); expect(m.zone.held.a).toBe(was); expect(m.zone.fought).toBe(true);
    m.players.a.inZone = false; run(m, 17200, 21500); expect(m.zone.holder).toBe('b');
  });
  it('ends when a side has held it long enough, whatever the points say', () => {
    const m = zoned('teams'); m.players.b.inZone = true; m.players.a.score = 9999;
    const e = run(m, 5000, 5000 + ZONE.takeMs + zoneTarget(m) * 1000 + 500);
    expect(e).toContainEqual({ t: 'over' }); expect(teamScores(m)).toEqual([0, zoneTarget(m)]);
  });
  it('ranks by time held, and nobody comes back inside it', () => {
    const m = zoned(); m.zone.held = { b: 9000 }; m.players.a.score = 500; expect(ranking(m)[0].id).toBe('b');
    m.players.b.health = 1; m.players.b.inZone = true; shoot(m, 5100, at('b')); run(m, 5100, 13000); expect(m.players.b.outUntil).toBeGreaterThan(0);
    m.players.b.inZone = false; run(m, 13000, 13200); expect(m.players.b.outUntil).toBe(0);
  });
});

describe('fair play and watching', () => {
  const down = () => { const m = game('teams'); m.players.c.health = 1; act(m, 'b', { t: 'fire', weapon: 'pistol', pellets: [at('c')] }, 6000); return m; };
  it('warns, then takes the life of someone who walks off while down', () => {
    const m = down();
    expect(footsteps(m, 'c', 100, 6500)).toEqual([]); expect(footsteps(m, 'c', 110, 8000)).toEqual([]); // stopping takes a moment
    expect(footsteps(m, 'c', 110 + FAIR.warnAt, 9000)[0]).toMatchObject({ t: 'foul', warning: true }); expect(footsteps(m, 'c', 114, 9100)).toEqual([]);
    expect(footsteps(m, 'c', 110 + FAIR.metres, 9500)[0]).toMatchObject({ t: 'foul', warning: false }); expect(m.players.c).toMatchObject({ outs: 1, helpUntil: 0 });
  });
  it('fines someone who keeps shooting while out, once', () => {
    const m = down(), c = m.players.c, had = c.points, pull = (t: number) => act(m, 'c', { t: 'pull' }, t);
    expect(pull(6500)).toEqual([]); expect(pull(8000)[0]).toMatchObject({ warning: true }); pull(8200); expect(pull(8400)[0]).toMatchObject({ warning: false }); expect(pull(8600)).toEqual([]);
    expect(c.points).toBe(had - FAIR.fine); expect(m.players.b.health).toBe(100);
  });
  it('lets only eliminated players watch, and only their own team', () => {
    const m = game('teams'), { a, b, c } = m.players; expect(mayWatch(m, c, a)).toBe(false);
    c.dead = true; c.outUntil = 1e15; expect(mayWatch(m, c, a)).toBe(true); expect(mayWatch(m, c, b)).toBe(false);
    act(m, 'c', { t: 'watch', id: 'b' }, 7000); expect(c.watching).toBe(''); act(m, 'c', { t: 'watch', id: 'a' }, 7000); expect(c.watching).toBe('a');
    a.online = false; tick(m, 7100); expect(c.watching).toBe(''); m.film = false; a.online = true; expect(mayWatch(m, c, a)).toBe(false);
  });
});

it('a wall stops a blast, and says so', () => {
  const m = game(); expect(blast(m, 'a', 'frag', [{ id: 'b', metres: 1, covered: 'wall' }], 5000)).toEqual([{ t: 'covered', id: 'b', from: 'a', kind: 'frag' }]); expect(m.players.b.health).toBe(100);
  expect(blast(m, 'a', 'fire', [{ id: 'b', metres: 1, covered: 'wall' }], 5000)).toEqual([]); expect(m.players.b.health).toBe(100);
});
