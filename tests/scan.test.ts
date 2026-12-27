import { describe, expect, it } from 'vitest';
import { linesIn, RoomScan, type Spot } from '../src/scan';
import { len, type Vec } from '../src/field';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), noise = (n: number) => (rnd() + rnd() - 1) * n;
/** Looks all around a 4 by 5 metre room from the middle, with noisy readings. */
function look(s: RoomScan, rough = 0.06) {
  const eye: Spot = [0, 0, 1.4];
  for (let round = 0; round < 40; round++) {
    const pts: Spot[] = [];
    for (let i = 0; i < 240; i++) {
      const a = rnd() * Math.PI * 2, up = (rnd() - 0.45) * 1.1, dx = Math.cos(a), dy = Math.sin(a);
      let far = Math.min(dx > 0 ? 2 / dx : -2 / dx, dy > 0 ? 2.5 / dy : -2.5 / dy); if (up < 0) far = Math.min(far, 1.4 / -up);
      far += noise(rough); pts.push([dx * far, dy * far, Math.max(0, 1.4 + up * far)]);
    }
    s.add(eye, pts);
  }
}
describe('learning the room', () => {
  it('finds the four walls of a room, square and joined up', () => {
    const s = new RoomScan(); look(s); const w = s.walls();
    expect(w).toHaveLength(4);
    const lengths = w.map(([a, b]) => len([b[0] - a[0], b[1] - a[1]])).sort();
    expect(lengths[0]).toBeGreaterThan(3.7); expect(lengths[0]).toBeLessThan(4.3); expect(lengths[3]).toBeGreaterThan(4.7); expect(lengths[3]).toBeLessThan(5.3);
    const ends = w.flatMap(([a, b]) => [a, b]); for (const p of ends) expect(ends.filter((q) => len([p[0] - q[0], p[1] - q[1]]) < 0.02).length).toBe(2);
  });
  it('knows what is behind a wall', () => {
    const s = new RoomScan(); look(s);
    expect(s.blocked([0, 0, 1.4], [3.5, 0, 1.2])).toBe(true); expect(s.blocked([0, 0, 1.4], [1.2, 1, 1.2])).toBe(false);
    expect(s.clearAt([0.5, 0.5])).toBe(true); expect(s.clearAt([2, 0])).toBe(false);
  });
  it('forgets somebody who walked away', () => {
    const s = new RoomScan(); const body: Spot[] = []; for (let z = 0.2; z < 1.8; z += 0.1) for (let x = -0.2; x < 0.25; x += 0.1) body.push([x, 1.5, z]);
    for (let i = 0; i < 5; i++) s.add([0, 0, 1.4], body);
    expect(s.blocked([0, 0, 1.4], [0, 2.6, 1.2])).toBe(true);
    for (let i = 0; i < 20; i++) s.add([0, 0, 1.4], body.map(([x, , z]): Spot => [x * 3, 4.5, 1.4 + (z - 1.4) * 3]));
    expect(s.blocked([0, 0, 1.4], [0, 2.6, 1.2])).toBe(false);
  });
  it('sees nothing in scattered dots', () => { const d: Vec[] = Array.from({ length: 14 }, () => [rnd() * 8, rnd() * 8]); expect(linesIn(d)).toEqual([]); });
});
