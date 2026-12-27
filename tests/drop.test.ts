import { describe, expect, it } from 'vitest';
import { DROP, heightAt, madeUp } from '../src/dropin';
import { act, join, newMatch, start, tick, useThrow } from '../src/rules';

describe('the start of a match', () => {
  const game = () => { const m = newMatch(); join(m, 'a', 'Ann'); join(m, 'b', 'Bo'); m.loot = true; start(m, 1000, 10000); return m; };
  it('lets nobody act before the count is over', () => {
    const m = game(), shot = () => act(m, 'a', { t: 'fire', weapon: 'pistol', pellets: [{ targetId: 'b', zone: 'chest', metres: 5 }] }, 10999);
    expect(shot()).toEqual([]); expect(m.players.b.health).toBe(100); m.players.a.throws.frag = 1; expect(useThrow(m, 'a', 'frag', 10999)).toBe(false);
    expect(act(m, 'a', { t: 'fire', weapon: 'pistol', pellets: [] }, 11000).some((e) => e.t === 'shot')).toBe(true); expect(useThrow(m, 'a', 'frag', 11000)).toBe(true);
  });
  it('gives the full match time after the count', () => { const m = game(); expect(m.endsAt - m.goAt).toBe(m.minutes * 60000); expect(m.players.a.safeUntil).toBeGreaterThan(m.goAt); });
  it('scores no zone time and moves no circle while falling', () => {
    for (const goal of ['zone', 'last'] as const) { const m = newMatch(); join(m, 'a', 'Ann'); join(m, 'b', 'Bo'); m.goal = goal; m.players.a.inZone = true; start(m, 0, 10000); m.players.a.inZone = true; const ring = JSON.stringify(m.ring); for (let t = 0; t < 10000; t += 50) expect(tick(m, t)).toEqual([]); expect(m.zone.progress).toBe(0); expect(JSON.stringify(m.ring)).toBe(ring); }
  });
  it('starts at once without a lead', () => { const m = newMatch(); join(m, 'a', 'Ann'); start(m, 500); expect(m.goAt).toBe(500); });
});
describe('the fall', () => {
  it('only ever goes down, smoothly, and lands on time', () => {
    let was = heightAt(DROP.long), speed = 0; for (let l = DROP.long - 0.02; l > 0; l -= 0.02) { const h = heightAt(l), v = (was - h) / 0.02; expect(h).toBeLessThanOrEqual(was + 1e-9); if (l < DROP.long - 0.05) expect(Math.abs(v - speed)).toBeLessThan(12); was = h; speed = v; }
    expect(heightAt(DROP.land)).toBe(0); expect(heightAt(DROP.cloudEnd)).toBeLessThan(470);
  });
  it('makes up the same land every time and keeps the middle clear', () => {
    const a = madeUp(112); expect(JSON.stringify(madeUp(112))).toBe(JSON.stringify(a)); expect(a.homes.length).toBeGreaterThan(200);
    for (const h of a.homes) for (const p of h.p) expect(Math.hypot(...p)).toBeGreaterThan(112); for (const r of a.roads) for (const p of r.p) expect(Math.hypot(...p)).toBeGreaterThan(112);
  });
});
