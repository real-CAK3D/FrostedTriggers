// How things you throw fly, bounce, roll and stop. Plain maths. The host works a throw out once and sends it, so every phone sees the same bounces.
// Everything is measured from where the thrower stands: metres east, metres north, metres above the floor.
import { num, side, THROW, THROWN, type Kind, type Vec, type Wall } from './field';

const G = 9.8, SIZE = 0.05;
export const HIGH = 2.5, LOW = 1, CEILING = 2.6; // how tall a marked wall, low cover and a room are, in metres
/** Marked walls as seen from the thrower, and the ceiling's height, or 0 under open sky. */
export interface Room { walls: Wall[]; ceiling: number }
/** One stretch between bounces: time, place, speed, and whether it is rolling. */
export type Leg = [t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, roll: 0 | 1];
export interface Bounce { t: number; on: 'floor' | 'wall' | 'ceiling'; speed: number }
export interface Flight { legs: Leg[]; hits: Bounce[]; boom: number } // boom: seconds until it goes off
/** What each one is made of: how much speed it keeps bouncing back, sliding along, and how fast rolling stops it. */
const FEEL: Record<Kind, { back: number; along: number; drag: number }> = {
  frag: { back: 0.34, along: 0.5, drag: 3.6 }, flash: { back: 0.44, along: 0.58, drag: 3 }, smoke: { back: 0.4, along: 0.55, drag: 3 }, fire: { back: 0, along: 0, drag: 9 },
};
const ease = (n: number) => Math.round(n * 1000) / 1000; // millimetres are plenty, and it keeps the message small

/** Seconds until something moving from `p` at `v` crosses this wall, or null. */
function meets([a, b]: Wall, p: Vec, v: Vec, within: number): number | null {
  const q: Vec = [p[0] + v[0] * within, p[1] + v[1] * within], s = side(a, b, p), e = side(a, b, q);
  if (s * e >= 0 || side(p, q, a) * side(p, q, b) > 0) return null;
  return (s / (s - e)) * within;
}
/** Where it is `t` seconds after the throw. */
export function whereAt(f: Flight, t: number, drag = 3.6): { x: number; y: number; z: number; speed: number } {
  let l = f.legs[0]; for (const n of f.legs) if (n[0] <= t) l = n;
  const s = Math.max(0, t - l[0]), [, x, y, z, vx, vy, vz, roll] = l;
  if (!roll) return { x: x + vx * s, y: y + vy * s, z: Math.max(0, z + vz * s - (G / 2) * s * s), speed: Math.hypot(vx, vy, vz - G * s) };
  const v = Math.hypot(vx, vy); if (!v) return { x, y, z, speed: 0 };
  const go = Math.min(s, v / drag), far = v * go - (drag / 2) * go * go;
  return { x: x + (vx / v) * far, y: y + (vy / v) * far, z, speed: v - drag * go };
}
export const place = (f: Flight, kind: Kind, t: number) => whereAt(f, t, FEEL[kind].drag);

export function fly(kind: Kind, yaw: number, launch: number, room: Room = { walls: [], ceiling: 0 }): Flight {
  const up = Math.max(-1.2, Math.min(0.8, num(launch))), way = num(yaw), feel = FEEL[kind], legs: Leg[] = [], hits: Bounce[] = [];
  let t = 0, p: Vec = [0, 0], z = room.ceiling ? Math.min(THROW.height, room.ceiling - 0.2) : THROW.height, v: Vec = [-Math.sin(way) * Math.cos(up) * THROW.speed, Math.cos(way) * Math.cos(up) * THROW.speed], vz = Math.sin(up) * THROW.speed, roll = false, floor = -1, boom = 0;
  const leg = () => legs.push([t, p[0], p[1], z, v[0], v[1], vz, roll ? 1 : 0].map(ease) as Leg);
  leg();
  for (let i = 0; i < 60; i++) {
    const flat = Math.hypot(v[0], v[1]);
    // How long this stretch lasts if nothing is in the way.
    let next = roll ? flat / feel.drag : (vz + Math.sqrt(vz * vz + 2 * G * Math.max(0, z - SIZE))) / G, on: Bounce['on'] = 'floor', wall: Wall | null = null;
    if (roll && next < 0.02) break;
    if (!roll && room.ceiling && z + (vz * vz) / (2 * G) > room.ceiling && vz > 0) { next = (vz - Math.sqrt(Math.max(0, vz * vz - 2 * G * (room.ceiling - z)))) / G; on = 'ceiling'; }
    for (const w of room.walls) {
      let hit: number | null;
      if (roll) { // slowing down, so turn the distance into a time
        const far = flat * next - (feel.drag / 2) * next * next, share = meets(w, p, [v[0] / flat, v[1] / flat], far);
        hit = share === null ? null : (flat - Math.sqrt(Math.max(0, flat * flat - 2 * feel.drag * share))) / feel.drag;
      } else hit = meets(w, p, v, next);
      if (hit === null || hit >= next) continue;
      const at = roll ? 0 : z + vz * hit - (G / 2) * hit * hit;
      if (!room.ceiling && at > (w[2] ?? HIGH)) continue; // sails over the top
      if (room.ceiling && at > (w[2] ?? room.ceiling)) continue;
      next = hit; on = 'wall'; wall = w;
    }
    // Move there.
    const slow = roll ? Math.max(0, 1 - (feel.drag * next) / flat) : 1, far = roll ? flat * next - (feel.drag / 2) * next * next : flat * next;
    if (flat) p = [p[0] + (v[0] / flat) * far, p[1] + (v[1] / flat) * far];
    if (!roll) { z += vz * next - (G / 2) * next * next; vz -= G * next; }
    v = [v[0] * slow, v[1] * slow]; t += next;
    if (roll && !wall) { v = [0, 0]; leg(); break; }
    if (wall) {
      const d: Vec = [wall[1][0] - wall[0][0], wall[1][1] - wall[0][1]], long = Math.hypot(d[0], d[1]) || 1; let n: Vec = [-d[1] / long, d[0] / long], into = v[0] * n[0] + v[1] * n[1];
      if (into > 0) { n = [-n[0], -n[1]]; into = -into; } // n points back to the side it came from
      hits.push({ t: ease(t), on, speed: ease(-into) });
      p = [p[0] + n[0] * SIZE, p[1] + n[1] * SIZE];
      const slide: Vec = [v[0] - n[0] * into, v[1] - n[1] * into], keep = feel.back + 0.1;
      v = [slide[0] * 0.8 - n[0] * into * keep, slide[1] * 0.8 - n[1] * into * keep]; vz *= 0.8;
      if (kind === 'fire') { t += Math.sqrt((2 * Math.max(0, z)) / G) * 0.4; p = [p[0] + n[0] * 0.5, p[1] + n[1] * 0.5]; } // the bottle breaks and the fuel runs down
    } else hits.push({ t: ease(t), on, speed: ease(Math.abs(vz)) });
    if (on === 'floor' && floor < 0) floor = t;
    if (kind === 'fire') { z = 0; v = [0, 0]; vz = 0; roll = true; leg(); boom = t; break; }
    if (on === 'ceiling') { z = room.ceiling - 0.01; vz = -Math.abs(vz) * (feel.back + 0.1); v = [v[0] * 0.85, v[1] * 0.85]; }
    if (on === 'floor') { z = SIZE; vz = Math.abs(vz) * feel.back; v = [v[0] * feel.along, v[1] * feel.along]; if (vz < 0.8) { vz = 0; roll = true; } }
    leg();
  }
  return { legs, hits, boom: ease(kind === 'fire' ? boom : Math.max(0, floor) + THROWN[kind].fuseMs / 1000) };
}
/** Where it is when it goes off. */
export const lands = (kind: Kind, f: Flight): Vec => { const q = place(f, kind, f.boom); return [q.x, q.y]; };
/** The flattest throw that ends about this far away. */
export function launchFor(metres: number, kind: Kind = 'frag') {
  let best = -1.2;
  for (let a = -1.2; a <= 0.75; a += 0.02) { best = a; if (Math.hypot(...lands(kind, fly(kind, 0, a))) >= metres) break; }
  return best;
}
