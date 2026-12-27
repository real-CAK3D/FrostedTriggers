import { describe, expect, it } from 'vitest';
import { act, blast, join, newMatch, start, tick, useThrow } from '../src/rules';
import { Field, len, THROW, type Where } from '../src/field';
import { fly, HIGH, lands, launchFor, place } from '../src/flight';

const at = (home: Where['home'], pos: [number, number] = [0, 0], acc = 5): Where => ({ t: 'where', run: 1, walked: 0, home, pos, acc, sees: [] });
const N16 = 16.1 / 111320;

it('throws land at a believable distance', () => {
  const f = fly('frag', 0, THROW.lift), first = place(f, 'frag', f.hits[0].t);
  expect(first.y).toBeCloseTo(16.1, 0); // where it first touches the ground
  expect(lands('frag', f)[1]).toBeGreaterThan(17); expect(lands('frag', f)[1]).toBeLessThan(21); // then it skips and rolls
  for (const d of [5, 9, 15]) expect(len(lands('frag', fly('frag', 0, launchFor(d))))).toBeCloseTo(d, 0);
});
it('works out positions from GPS, and says so when it cannot', () => {
  const f = new Field();
  expect(f.between('a', 'b', 0)).toBeNull();
  f.report('a', at([42, -71]), 0); f.report('b', at([42 + N16, -71]), 0);
  expect(f.between('a', 'b', 0)![1]).toBeCloseTo(16.1, 1);
  expect(f.between('b', 'a', 0)![1]).toBeCloseTo(-16.1, 1);
  f.report('b', at([42 + N16, -71], [0, 0], 80), 0);
  expect(f.between('a', 'b', 0)).toBeNull();
});
it('trusts the camera over GPS, then follows steps', () => {
  const f = new Field();
  f.report('a', at([42, -71]), 0); f.report('b', at([42 + N16, -71]), 0);
  f.sight('b', 'a', Math.PI, 9, 0); // b sees a 9 m to the south
  expect(f.between('a', 'b', 10)![1]).toBeCloseTo(9, 5);
  f.report('b', at([42 + N16, -71], [3, 0]), 100);
  expect(f.between('a', 'b', 200)![0]).toBeCloseTo(3, 5);
});
it('hurts whoever stays and spares whoever runs', () => {
  const m = newMatch(); for (const id of ['a', 'b', 'c']) join(m, id, id);
  start(m, 0); tick(m, 5000);
  const f = new Field();
  f.report('a', at([42, -71]), 5000); f.report('b', at([42 + N16, -71]), 5000); f.report('c', at([42 + N16, -71]), 5000);
  expect(useThrow(m, 'a', 'frag', 5000)).toBe(true);
  expect(useThrow(m, 'a', 'frag', 9000)).toBe(false); // only had one
  f.toss('frag', 'a', 0, launchFor(16.1), ['a', 'b', 'c'], 5000);
  expect(f.due(6500)).toEqual([]);
  f.report('c', at([42 + N16, -71], [8, 0]), 7000);
  const [g] = f.due(9000);
  blast(m, 'a', 'frag', g.near, 9000);
  expect(m.players.b.health).toBe(0);
  expect(m.players.c.health).toBe(100);
  expect(m.players.a).toMatchObject({ health: 100, tags: 1 });
});
it('can catch the thrower, for no points', () => {
  const m = newMatch(); join(m, 'a', 'a'); join(m, 'b', 'b'); start(m, 0); tick(m, 5000);
  blast(m, 'a', 'frag', [{ id: 'a', metres: 1 }], 5000);
  expect(m.players.a.health).toBeLessThan(20);
  expect(m.players.a.score).toBe(0);
});
it('survives nonsense from the network', () => {
  const f = new Field();
  f.report('a', { t: 'where', run: 1, walked: 0, home: ['x', NaN], pos: null, acc: 'no', sees: [{ id: 5, yaw: NaN, metres: 1e99 }] } as never, 0);
  const g = f.toss('frag', 'a', NaN, Infinity, ['a'], 0);
  expect(g.t === 'grenade' && g.path.legs.flat().every(Number.isFinite)).toBe(true);
  expect(len([3, 4])).toBe(5);
});
it('sells grenades up to the limit', () => {
  const m = newMatch(); join(m, 'a', 'a'); start(m, 0); m.players.a.points = 5000;
  for (let i = 0; i < 9; i++) act(m, 'a', { t: 'buy', item: 'throw:frag' }, 10);
  expect(m.players.a.throws.frag + m.players.a.throws.flash).toBe(THROW.belt);
});
it('drops a sighting that GPS says is impossible', () => {
  const f = new Field();
  f.report('a', at([42, -71]), 0); f.report('b', at([42 + N16 * 4, -71]), 0);
  f.sight('a', 'b', 0, 2, 0);
  expect(f.between('a', 'b', 10)![1]).toBeCloseTo(64.4, 0);
});
it('fire keeps burning whoever stands in it, then goes out', () => {
  const m = newMatch(); join(m, 'a', 'a'); join(m, 'b', 'b'); start(m, 0); tick(m, 5000);
  const f = new Field();
  f.report('a', at([42, -71]), 5000); f.report('b', at([42 + N16, -71]), 5000);
  f.toss('fire', 'a', 0, THROW.lift, ['a', 'b'], 5000);
  const burn = (now: number) => f.due(now).map((g) => { blast(m, 'a', g.kind, g.near, now); return g.first; });
  expect(burn(6300)).toEqual([true]);
  expect(burn(6800)).toEqual([false]);
  expect(m.players.b.health).toBe(74);
  f.report('b', at([42 + N16, -71], [5, 0]), 6900);
  burn(7300);
  expect(m.players.b.health).toBe(74);
  for (let t = 7800; t < 15000; t += 500) burn(t);
  expect(burn(16000)).toEqual([]);
});
it('a flashbang blinds enemies nearby without hurting them', () => {
  const m = newMatch(); join(m, 'a', 'a'); join(m, 'b', 'b'); start(m, 0); tick(m, 5000);
  const e = blast(m, 'a', 'flash', [{ id: 'b', metres: 2 }, { id: 'a', metres: 20 }], 5000);
  expect(e).toHaveLength(1);
  expect(e[0]).toMatchObject({ t: 'flashed', to: 'b' });
  expect(m.players.b.health).toBe(100);
});

it('measures the zone from where each phone stood, and forgets after a reload', () => {
  const f = new Field(), where = (id: string, run: number, pos: [number, number]) => f.report(id, { t: 'where', run, walked: 0, home: null, pos, acc: 999, sees: [] }, 0);
  where('a', 1, [40, 7]); expect(f.fromZone('a')).toBeNull(); f.mark('a'); where('a', 1, [43, 11]); expect(f.fromZone('a')).toBeCloseTo(5);
  where('a', 2, [0, 0]); expect(f.marked('a')).toBe(false);
});

describe('walls', () => {
  // A wall 10 m long, 5 m north of the shared spot. Bo stands just south of it and Ann is far to the south.
  const setup = () => {
    const f = new Field(), at = (id: string, pos: [number, number], t = 0) => f.report(id, { t: 'where', run: 1, walked: 0, home: [42, -71], pos, acc: 4, sees: [] }, t);
    for (const id of ['a', 'b']) { at(id, [0, 0]); f.mark(id); }
    f.walls = [[[-5, 5], [5, 5]]];
    at('a', [0, -10]); return { f, at };
  };
  // Thrown from whichever side of the wall it should end on, since it can't go through.
  const throwAt = (f: Field, y: number) => { const north = y > 5; f.report('a', { t: 'where', run: 1, walked: 0, home: [42, -71], pos: [0, north ? y + 10 : y - 10], acc: 4, sees: [] }, 0); f.toss('frag', 'a', north ? Math.PI : 0, launchFor(10), ['a', 'b'], 0); return f.due(9000)[0].near.find((n) => n.id === 'b')!; };
  it('shields someone on the far side, and nobody on the near side', () => {
    let { f, at } = setup(); at('b', [2, 4]); at('b', [1, 4]); expect(throwAt(f, 8).covered).toBe('wall');
    ({ f, at } = setup()); at('b', [0, 3.9]); expect(throwAt(f, 1).covered).toBe(false);
  });
  it('does not cover you past the end of the wall', () => { const { f, at } = setup(); f.walls = [[[3, 5], [9, 5]]]; at('b', [0, 3.9]); const n = throwAt(f, 8); expect(n.covered).toBe(false); expect(n.metres).toBeLessThan(6); });
  it('keeps you on your side when GPS drifts through, until it is clearly wrong', () => {
    const { f, at } = setup(); for (let y = 0; y <= 4.5; y += 0.5) at('b', [0, y]);
    at('b', [0, 6]); at('b', [1, 7]); expect(throwAt(f, 9).covered).toBe('wall');
    at('b', [1, 9]); at('b', [1, 9.5]); expect(throwAt(f, 9).covered).toBe(false);
  });
  it('lets you walk around the end', () => { const { f, at } = setup(); for (const p of [[0, 4], [3, 4], [6, 4], [6, 6], [3, 6], [0, 6.5]] as [number, number][]) at('b', p); expect(throwAt(f, 9).covered).toBe(false); expect(throwAt(f, 2).covered).toBe('wall'); });
});

describe('bouncing', () => {
  const wall: [[number, number], [number, number]] = [[-5, 6], [5, 6]], room = (walls: never[] | unknown[], ceiling = 0) => ({ walls: walls as never, ceiling });
  const through = (f: ReturnType<typeof fly>, y: number) => Array.from({ length: 200 }, (_, i) => place(f, 'frag', i * 0.03)).some((p) => p.y > y);
  it('comes back off a wall', () => {
    const f = fly('frag', 0, 0.1, room([wall]));
    expect(f.hits[0].on).toBe('wall'); expect(through(f, 6)).toBe(false); expect(lands('frag', f)[1]).toBeLessThan(5.5);
  });
  it('mirrors the angle it came in at', () => {
    const f = fly('frag', -0.6, 0.1, room([wall])), [before, after] = f.legs; // thrown to the north-east
    expect(before[4]).toBeGreaterThan(0); expect(after[4]).toBeGreaterThan(0); expect(before[5]).toBeGreaterThan(0); expect(after[5]).toBeLessThan(0);
  });
  it('goes over a wall when lobbed high enough, and over low cover easily', () => {
    expect(place(fly('frag', 0, 0.75, room([wall])), 'frag', 3).y).toBeGreaterThan(6);
    expect(fly('frag', 0, 0.1, room([[...wall, 1]])).hits[0].on).toBe('floor');
  });
  it('stays inside a closed room, whatever the throw', () => {
    const box = [[[-3, -2], [3, -2]], [[3, -2], [3, 4]], [[3, 4], [-3, 4]], [[-3, 4], [-3, -2]]];
    for (let i = 0; i < 400; i++) {
      const f = fly(i % 2 ? 'frag' : 'flash', i * 0.71, -1.2 + (i % 21) * 0.1, room(box, 2.6));
      for (let t = 0; t < 6; t += 0.05) { const p = place(f, i % 2 ? 'frag' : 'flash', t); expect(Math.abs(p.x)).toBeLessThan(3.01); expect(p.y).toBeLessThan(4.01); expect(p.y).toBeGreaterThan(-2.01); expect(p.z).toBeGreaterThan(-0.01); expect(p.z).toBeLessThan(2.61); }
    }
  });
  it('loses speed at every bounce and stops', () => {
    const f = fly('frag', 0.3, 0.4), end = f.legs.at(-1)!; expect(f.hits.length).toBeGreaterThan(2); expect(end[4] || end[5] || end[6]).toBe(0);
    for (let i = 1; i < f.hits.length; i++) expect(f.hits[i].speed).toBeLessThan(f.hits[i - 1].speed);
  });
  it('breaks a bottle on the wall and burns on the side it was thrown from', () => { const f = fly('fire', 0, 0.1, room([wall])); expect(f.hits).toHaveLength(1); const [, y] = lands('fire', f); expect(y).toBeLessThan(5.6); expect(y).toBeGreaterThan(5); });
  it('low cover only helps if you duck', () => {
    const m = newMatch(); join(m, 'a', 'a'); join(m, 'b', 'b'); start(m, 0); tick(m, 5000);
    blast(m, 'a', 'frag', [{ id: 'b', metres: 3, covered: 'low' }], 5000); expect(m.players.b.health).toBeLessThan(100);
    const was = m.players.b.health; act(m, 'b', { t: 'duck', on: true }, 5100); blast(m, 'a', 'frag', [{ id: 'b', metres: 3, covered: 'low' }], 5600); expect(m.players.b.health).toBe(was);
  });
  it('uses the shared spot instead of GPS once both phones are lined up', () => {
    const f = new Field(); for (const id of ['a', 'b']) { f.report(id, { ...at(null, [7, 7], 999) }, 0); f.mark(id); }
    f.report('b', at(null, [9, 7], 999), 1); expect(f.between('a', 'b', 1)![0]).toBeCloseTo(2);
  });
  it('is tall enough to stop a flat throw', () => expect(HIGH).toBeGreaterThan(THROW.height));
});
