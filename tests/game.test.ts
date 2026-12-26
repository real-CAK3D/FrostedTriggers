import { describe, expect, it } from 'vitest';
import { RULES, WEAPONS } from '../src/catalog';
import { act, join, leave, newMatch, setMode, start, tick, type Match, type Pellet } from '../src/rules';
import { colourBins, identify, metresAway, zoneAt, type Body } from '../src/aim';

function game(mode: 'solo' | 'teams' = 'solo'): Match {
  const m = newMatch();
  join(m, 'a', 'Ann'); join(m, 'b', 'Bo'); join(m, 'c', 'Cy');
  setMode(m, mode);
  start(m, 0);
  tick(m, 5000); // past spawn protection
  return m;
}
const at = (targetId: string, zone: Pellet['zone'] = 'torso', metres = 5): Pellet => ({ targetId, zone, metres });
const shoot = (m: Match, now: number, ...pellets: Pellet[]) => act(m, 'a', { t: 'fire', weapon: m.players.a.held, pellets }, now);

describe('shooting', () => {
  it('takes health, uses ammo and pays points', () => {
    const m = game();
    shoot(m, 5000, at('b'));
    expect(m.players.b.health).toBe(76);
    expect(m.players.a.guns.pistol!.mag).toBe(14);
    expect(m.players.a.score).toBe(24);
    expect(m.players.a.points).toBe(RULES.startPoints + 24);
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
    expect(tick(m, 5600 + RULES.respawnMs)).toContainEqual({ t: 'back', id: 'b' });
    expect(m.players.b.health).toBe(100);
  });
  it('ignores shots faster than the weapon can fire', () => {
    const m = game();
    for (let i = 0; i < 50; i++) shoot(m, 5000 + i, at('b', 'limb'));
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
    shoot(m, 5000, at('b', 'torso', 40));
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
    expect(m.players.a.guns.pistol).toEqual({ mag: 15, reserve: 59 });
  });
  it('sells armor that soaks damage, and refuses when broke', () => {
    const m = game();
    act(m, 'b', { t: 'buy', item: 'armor:light' }, 5000);
    expect(m.players.b).toMatchObject({ armor: 50, points: 50 });
    expect(act(m, 'b', { t: 'buy', item: 'gun:sniper' }, 5000)[0].t).toBe('refused');
    shoot(m, 5000, at('b'));
    expect(m.players.b.armor).toBe(34);
    expect(m.players.b.health).toBe(92);
  });
  it('sells weapons and power-ups', () => {
    const m = game();
    m.players.a.points = 2000;
    act(m, 'a', { t: 'buy', item: 'gun:sniper' }, 5000);
    act(m, 'a', { t: 'buy', item: 'power:damage' }, 5000);
    expect(m.players.a.held).toBe('sniper');
    expect(m.players.a.points).toBe(2000 - 1200 - 350);
    shoot(m, 5000, at('b'));
    expect(m.players.b.health).toBe(0);
  });
  it('rejects nonsense items', () => {
    const m = game();
    expect(act(m, 'a', { t: 'buy', item: 'gun:nuke' as never }, 5000)[0].t).toBe('refused');
    expect(m.players.a.points).toBe(200);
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
    set(13, 150, 130); set(15, 160, 170); set(25, 118, 250); set(27, 118, 320);
    return { pts, look: null };
  };
  it('tells head, body, limbs and misses apart', () => {
    expect(zoneAt(body(), 100, 48)).toBe('head');
    expect(zoneAt(body(), 100, 130)).toBe('torso');
    expect(zoneAt(body(), 118, 290)).toBe('limb');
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
