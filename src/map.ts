// The game map: the real place, or the rooms you marked, drawn to suit the match's theme. Also the little map and the compass.
import { len, type Vec, type Wall } from './field';
import { LAND_REACH, type Land } from './land';
import type { PingKind } from './rules';
import type { Crate, Ring } from './loot';
import { FOOT, THINGS, type Placed } from './plan';

interface Look { name: string; blurb: string; ground: string; speck: [string, string]; green: string; tree: [string, string]; water: string; road: string; kerb: string; roof: string[]; wall: string; line: string; floor: [string, string]; ink: string; halo: string; places: string[]; air: { tint: string; size: number; fall: number; drift: number; n: number; glow: boolean }; wash: string }
export const THEMES: Record<string, Look> = {
  frost: { name: 'Whiteout', blurb: 'Snow and ice', ground: '#d4e0e6', speck: ['#ffffff', '#b4c6d0'], green: '#bcd0d3', tree: ['#3f5f5c', '#eef6f8'], water: '#8fb9cf', road: '#a7b4bc', kerb: '#eef4f7', roof: ['#f2f7f9', '#e2ebf0', '#d6e2e9'], wall: '#7b8d99', line: '#22343f', floor: ['#c4d2da', '#b9c8d1'], ink: '#13212a', halo: '#f4f9fb', places: ['Icebox', 'North Lodge', 'The Kennels', 'Old Depot', 'Frost House', 'Signal Hut', 'Cold Store', 'Rangers'], air: { tint: '#ffffff', size: 0.018, fall: 0.55, drift: 0.35, n: 420, glow: false }, wash: 'rgba(150,190,215,.13)' },
  dust: { name: 'Dust Bowl', blurb: 'Hot sand and tin roofs', ground: '#cfae7b', speck: ['#e6cc9d', '#ae8b58'], green: '#b0a063', tree: ['#6f7437', '#a5a556'], water: '#5e9c97', road: '#a48a63', kerb: '#ddc292', roof: ['#b5623c', '#c98a55', '#8f8574', '#a9987c'], wall: '#7a5636', line: '#3c2614', floor: ['#bd9a68', '#b18e5d'], ink: '#2b1a0d', halo: '#f3dfb8', places: ['Rust Yard', 'The Cantina', 'Dry Wells', 'Tin Town', 'Fuel Stop', 'Copper Row', 'Vulture Point', 'Sunset Motel'], air: { tint: '#e8c790', size: 0.011, fall: 0.06, drift: 1.6, n: 340, glow: false }, wash: 'rgba(230,150,50,.13)' },
  neon: { name: 'Night Shift', blurb: 'Dark streets and neon', ground: '#161a2c', speck: ['#20263f', '#10131f'], green: '#17302f', tree: ['#0e3b3a', '#1f7a6d'], water: '#123a63', road: '#262c45', kerb: '#4de8ff', roof: ['#232844', '#2b2f52', '#1e2a45'], wall: '#0c0f1a', line: '#ff3f8e', floor: ['#1d2238', '#191e33'], ink: '#e9f6ff', halo: '#0b0e1a', places: ['Club Zero', 'Sector 9', 'The Arcade', 'Noodle Bar', 'Power Hub', 'Skyline', 'Pink Hotel', 'Data Vault'], air: { tint: '#7fdcff', size: 0.007, fall: 5.5, drift: 0.1, n: 380, glow: true }, wash: 'rgba(60,40,190,.17)' },
  toxic: { name: 'Fallout', blurb: 'Ash and warning signs', ground: '#5b5f45', speck: ['#737759', '#464a35'], green: '#566b34', tree: ['#2c3318', '#7b8a35'], water: '#8fae2c', road: '#45463d', kerb: '#8b8b63', roof: ['#77756a', '#6a6256', '#8a7f5c'], wall: '#33332a', line: '#14150f', floor: ['#66684f', '#5d5f48'], ink: '#f5f2c9', halo: '#1d1f14', places: ['Reactor', 'Lab 4', 'The Pit', 'Checkpoint', 'Waste Yard', 'Bunker', 'Sirens', 'Dead End'], air: { tint: '#c9cba6', size: 0.013, fall: 0.22, drift: 0.5, n: 360, glow: false }, wash: 'rgba(150,170,30,.14)' },
};
export const themeOf = (id: string) => THEMES[id] ?? THEMES.frost;

export interface Seen { walls: Wall[]; land: Land | null; theme: string; reach: number; crates: Crate[]; ring: Ring | null; zone: number | null; now: number; you: Vec; yaw: number; pings: { at: Vec; kind: PingKind }[]; mates: { at: Vec; name: string }[]; foes: { at: Vec; age: number }[]; edge?: number; make?: { things: Placed[]; picked: number; wall: number; line: Wall | null } } // edge: how far the play area goes. make: a map being made
/** Same place, same numbers: shuffles that don't change from phone to phone. */
const fixed = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
type G = CanvasRenderingContext2D;
const trace = (g: G, p: Vec[], k: number, dx = 0, dy = 0) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0] * k + dx, -q[1] * k + dy) : g.moveTo(q[0] * k + dx, -q[1] * k + dy))); };

/** The still part of the map, `k` pixels to the metre, with the marked spot in the middle. Kept until something changes. */
const kept = new Map<string, { of: unknown[]; c: HTMLCanvasElement }>();
function paper(slot: string, s: Seen, k: number): HTMLCanvasElement {
  const of = [s.land, JSON.stringify(s.walls), s.theme, s.reach, k], had = kept.get(slot); if (had && had.of.every((v, i) => v === of[i])) return had.c;
  const t = themeOf(s.theme), size = Math.min(2048, Math.ceil(s.reach * 2 * k)), c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!, rnd = fixed(77), half = size / 2; g.fillStyle = t.ground; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) { g.fillStyle = t.speck[i % 2]; g.globalAlpha = 0.05 + rnd() * 0.13; const r = 2 + rnd() * (i % 9 ? 7 : 60); g.beginPath(); g.ellipse(rnd() * size, rnd() * size, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.translate(half, half); g.lineJoin = g.lineCap = 'round';
  const l = s.land;
  if (l) {
    g.fillStyle = t.green; for (const p of l.green) { trace(g, p, k); g.globalAlpha = 0.75; g.fill(); } g.globalAlpha = 1;
    for (const p of l.water) { trace(g, p, k); if (len([p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]]) < 0.5) { g.fillStyle = t.water; g.fill(); } g.strokeStyle = t.water; g.lineWidth = 2 * k; g.stroke(); }
    for (const wide of [1, 0]) for (const r of l.roads) { trace(g, r.p, k); g.strokeStyle = wide ? t.kerb : t.road; g.lineWidth = Math.max(1.5, r.w * k + (wide ? Math.min(3, k) : 0)); g.globalAlpha = wide ? 0.7 : 1; g.stroke(); } g.globalAlpha = 1;
    g.setLineDash([k * 1.2, k * 0.7]); for (const p of l.fences) { trace(g, p, k); g.strokeStyle = t.line; g.globalAlpha = 0.65; g.lineWidth = Math.max(1, k * 0.25); g.stroke(); } g.setLineDash([]); g.globalAlpha = 1;
    // Roofs are pushed up the page by their height, with walls below and a shadow beside, so the place looks solid.
    const homes = [...l.homes].sort((a, b) => Math.max(...b.p.map((q) => q[1])) - Math.max(...a.p.map((q) => q[1])));
    homes.forEach((b, i) => {
      const up = b.h * k * 0.34; g.fillStyle = 'rgba(0,0,0,.28)'; trace(g, b.p, k, up * 0.8, up * 0.35); g.fill();
      for (let j = 0; j < b.p.length - 1; j++) { const [a, z] = [b.p[j], b.p[j + 1]]; g.beginPath(); g.moveTo(a[0] * k, -a[1] * k); g.lineTo(z[0] * k, -z[1] * k); g.lineTo(z[0] * k, -z[1] * k - up); g.lineTo(a[0] * k, -a[1] * k - up); g.closePath(); g.fillStyle = t.wall; g.fill(); }
      trace(g, b.p, k, 0, -up); g.closePath(); g.fillStyle = t.roof[i % t.roof.length]; g.fill(); g.strokeStyle = t.line; g.lineWidth = Math.max(1, k * 0.14); g.stroke();
    });
    for (const q of l.trees) { const r = (1.6 + rnd()) * k, x = q[0] * k, y = -q[1] * k; g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.arc(x + r * 0.35, y + r * 0.3, r, 0, 7); g.fill(); g.fillStyle = t.tree[0]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = t.tree[1]; g.globalAlpha = 0.55; g.beginPath(); g.arc(x - r * 0.25, y - r * 0.3, r * 0.55, 0, 7); g.fill(); g.globalAlpha = 1; }
  }
  if (s.walls.length) {
    const all = s.walls.flatMap(([a, b]) => [a, b]), x = Math.min(...all.map((p) => p[0])), y = Math.min(...all.map((p) => p[1])), X = Math.max(...all.map((p) => p[0])), Y = Math.max(...all.map((p) => p[1]));
    g.save(); g.beginPath(); g.rect(x * k, -Y * k, (X - x) * k, (Y - y) * k); g.clip(); g.fillStyle = t.floor[0]; g.fill(); g.fillStyle = t.floor[1];
    for (let i = Math.floor(x * 2); i < X * 2; i++) for (let j = Math.floor(y * 2); j < Y * 2; j++) if ((i + j) % 2 === 0) g.fillRect((i / 2) * k, -(j / 2 + 0.5) * k, k / 2, k / 2);
    g.restore();
    for (const pass of [0, 1, 2]) for (const [a, b, low] of s.walls) { const up = (low ? 0.12 : 0.3) * k; trace(g, [a, b], k, pass ? 0 : up * 0.6, pass === 2 ? -up : pass ? 0 : up * 0.4); g.strokeStyle = pass === 2 ? t.roof[0] : pass ? t.wall : 'rgba(0,0,0,.3)'; g.lineWidth = Math.max(3, (low ? 0.12 : 0.18) * k); if (pass === 1) { for (let u = 0; u <= up; u += 1) { trace(g, [a, b], k, 0, -u); g.stroke(); } } else g.stroke(); }
  }
  kept.set(slot, { of, c }); return c;
}
/** Names for the biggest buildings nearby, the same on every phone. */
export function places(s: Seen): { name: string; at: Vec }[] {
  if (!s.land) return [];
  const area = (p: Vec[]) => Math.abs(p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2, names = themeOf(s.theme).places, out: { name: string; at: Vec }[] = [];
  for (const b of s.land.homes.map((h) => ({ a: area(h.p), at: [h.p.reduce((n, q) => n + q[0], 0) / h.p.length, h.p.reduce((n, q) => n + q[1], 0) / h.p.length] as Vec })).sort((x, y) => y.a - x.a)) { if (out.length >= names.length) break; if (len(b.at) < s.reach && out.every((o) => len([o.at[0] - b.at[0], o.at[1] - b.at[1]]) > s.reach * 0.3)) out.push({ name: names[out.length], at: b.at }); }
  return out;
}
const boxAt = (g: G, x: number, y: number, r: number, c: Crate, now: number) => {
  const open = c.openAt > 0; if (open) { g.fillStyle = `rgba(255,160,50,${0.35 + Math.sin(now / 180) * 0.2})`; g.beginPath(); g.arc(x, y, r * 2, 0, 7); g.fill(); }
  g.fillStyle = c.drop ? '#ff6a13' : open ? '#ffd9a0' : '#b98a4e'; g.strokeStyle = '#13212a'; g.lineWidth = Math.max(1, r * 0.22); g.beginPath(); g.rect(x - r, y - r * 0.75, r * 2, r * 1.5); g.fill(); g.stroke(); g.beginPath(); g.moveTo(x - r, y - r * 0.2); g.lineTo(x + r, y - r * 0.2); g.stroke();
};
const ringOn = (g: G, s: Seen, k: number, far: number, thick: number) => {
  const r = s.ring; if (!r) return;
  g.beginPath(); g.rect(-far, -far, far * 2, far * 2); g.arc(r.at[0] * k, -r.at[1] * k, r.r * k, 0, Math.PI * 2, true); g.fillStyle = 'rgba(255,60,30,.17)'; g.fill();
  g.beginPath(); g.arc(r.at[0] * k, -r.at[1] * k, r.r * k, 0, 7); g.strokeStyle = '#ff4b3a'; g.lineWidth = thick; g.stroke();
  g.beginPath(); g.arc(r.to.at[0] * k, -r.to.at[1] * k, r.to.r * k, 0, 7); g.strokeStyle = '#fff'; g.setLineDash([thick * 2.5, thick * 2]); g.lineWidth = thick * 0.8; g.stroke(); g.setLineDash([]);
};
/** Things on a map being made: a crate in the colour of what it holds, or a parachute. */
const plans = (g: G, s: Seen, k: number, r: number) => {
  const m = s.make; if (!m) return; const line = ([a, b, low]: Wall, tint: string) => { trace(g, [a, b], k); g.strokeStyle = '#13212a'; g.lineWidth = r * 0.9; g.stroke(); g.strokeStyle = tint; g.lineWidth = r * 0.5; g.setLineDash(low ? [r, r * 0.8] : []); g.stroke(); g.setLineDash([]); };
  if (m.line) line(m.line, '#ff6a13'); if (s.walls[m.wall]) line(s.walls[m.wall], '#ff6a13');
  m.things.forEach((t, i) => {
    g.save(); g.translate(t.at[0] * k, -t.at[1] * k); if (len(t.at) > (s.edge ?? 1e9)) g.globalAlpha = 0.4;
    if (i === m.picked) { g.beginPath(); g.arc(0, 0, r * 2, 0, 7); g.fillStyle = 'rgba(255,255,255,.45)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = r * 0.25; g.stroke(); }
    g.fillStyle = THINGS[t.kind].tint; g.strokeStyle = '#13212a'; g.lineWidth = r * 0.22;
    if (t.kind === 'drop') { g.beginPath(); g.arc(0, -r * 0.3, r * 1.2, Math.PI, 0); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-r * 1.1, -r * 0.3); g.lineTo(-r * 0.3, r * 0.6); g.moveTo(r * 1.1, -r * 0.3); g.lineTo(r * 0.3, r * 0.6); g.stroke(); g.beginPath(); g.rect(-r * 0.4, r * 0.5, r * 0.8, r * 0.7); g.fill(); g.stroke(); }
    else { g.beginPath(); g.rect(-r, -r * 0.75, r * 2, r * 1.5); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-r, -r * 0.2); g.lineTo(r, -r * 0.2); g.stroke(); }
    g.restore();
  });
};
export const PING: Record<PingKind, { tint: string; says: string; path: string }> = { go: { tint: '#4de8ff', says: 'Go here', path: 'M12 21 4 10h5V3h6v7h5Z' }, foe: { tint: '#ff4b3a', says: 'Enemy', path: 'M12 2 22 12 12 22 2 12Z' }, crate: { tint: '#ffc24d', says: 'Crate', path: 'M3 6h18v13H3Z' } };
const things = (g: G, s: Seen, k: number, r: number, turn: number, label: string | null) => {
  const spot = (at: Vec, f: () => void) => { g.save(); g.translate(at[0] * k, -at[1] * k); g.rotate(turn); f(); g.restore(); };
  if (s.zone !== null) { g.beginPath(); g.arc(0, 0, s.zone * k, 0, 7); g.fillStyle = 'rgba(255,255,255,.25)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = r * 0.3; g.stroke(); }
  for (const c of s.crates) if (!c.emptyAt) spot(c.at, () => { g.globalAlpha = c.landAt > s.now ? 0.55 + Math.sin(s.now / 120) * 0.3 : 1; boxAt(g, 0, 0, r, c, s.now); g.globalAlpha = 1; });
  for (const p of s.pings) spot(p.at, () => { const z = r / 8; g.scale(z, z); g.translate(-12, -12); const q = new Path2D(PING[p.kind].path); g.fillStyle = PING[p.kind].tint; g.strokeStyle = '#13212a'; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke(q); g.fill(q); });
  for (const f of s.foes) spot(f.at, () => { g.globalAlpha = Math.max(0, 1 - f.age / 3000); g.fillStyle = '#ff4b3a'; g.beginPath(); g.arc(0, 0, r * 0.9, 0, 7); g.fill(); g.strokeStyle = '#ff4b3a'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r * (1 + (f.age / 3000) * 3), 0, 7); g.stroke(); g.globalAlpha = 1; });
  for (const m of s.mates) spot(m.at, () => { g.fillStyle = '#5dff6a'; g.strokeStyle = '#13212a'; g.lineWidth = r * 0.3; g.beginPath(); g.arc(0, 0, r * 0.8, 0, 7); g.fill(); g.stroke(); if (label) { g.font = label; g.textAlign = 'center'; g.fillStyle = '#fff'; g.lineWidth = 4; g.strokeText(m.name, 0, -r * 1.7); g.fillText(m.name, 0, -r * 1.7); } });
};
const arrow = (g: G, r: number) => { g.beginPath(); g.moveTo(0, -r * 1.5); g.lineTo(r, r * 1.1); g.lineTo(0, r * 0.55); g.lineTo(-r, r * 1.1); g.closePath(); g.fillStyle = '#ff6a13'; g.strokeStyle = '#fff'; g.lineWidth = r * 0.28; g.stroke(); g.fill(); };
function fit(c: HTMLCanvasElement) { const d = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return d; }

/** The little map: you in the middle, facing up. */
export function mini(c: HTMLCanvasElement, s: Seen) {
  const d = fit(c), g = c.getContext('2d')!, R = c.width / 2, see = Math.min(40, Math.max(4.5, s.reach * 0.6)), k = R / see; if (!R) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.save(); g.beginPath(); g.arc(R, R, R, 0, 7); g.clip(); g.fillStyle = themeOf(s.theme).ground; g.fillRect(0, 0, R * 2, R * 2);
  g.translate(R, R); g.rotate(s.yaw); g.translate(-s.you[0] * k, s.you[1] * k);
  const reach = s.reach * 1.25, pk = Math.min(40, 1400 / (reach * 2)), p = paper('mini', { ...s, reach }, pk), side = (p.width / pk) * k; g.drawImage(p, -side / 2, -side / 2, side, side);
  ringOn(g, s, k, 400 * k, 2 * d); things(g, s, k, 5 * d, -s.yaw, null); g.restore();
  // Crates and the next circle that are too far to show sit on the rim.
  const rim = (at: Vec, tint: string) => { const v: Vec = [at[0] - s.you[0], at[1] - s.you[1]]; if (len(v) < see * 0.94) return; const a = Math.atan2(-v[0], v[1]) - s.yaw; g.fillStyle = tint; g.beginPath(); g.arc(R - Math.sin(a) * (R - 5 * d), R - Math.cos(a) * (R - 5 * d), 3.5 * d, 0, 7); g.fill(); };
  for (const x of s.crates) if (!x.emptyAt) rim(x.at, x.drop ? '#ff6a13' : x.openAt ? '#ffd9a0' : '#b98a4e'); for (const m of s.mates) rim(m.at, '#5dff6a'); for (const p of s.pings) rim(p.at, PING[p.kind].tint);
  g.save(); g.translate(R, R); arrow(g, 6 * d); g.restore(); g.beginPath(); g.arc(R, R, R - d, 0, 7); g.strokeStyle = 'rgba(237,244,247,.7)'; g.lineWidth = 2 * d; g.stroke();
}
/** Pixels to the metre on the whole map, before screen sharpness. */
const scaleOf = (c: HTMLCanvasElement, reach: number) => Math.min(c.clientWidth, c.clientHeight) / (reach * 2.3);
/** The place on the ground under a finger. */
export function under(c: HTMLCanvasElement, reach: number, x: number, y: number): { at: Vec; metre: number } { const b = c.getBoundingClientRect(), k = scaleOf(c, reach); return { at: [(x - b.left - b.width / 2) / k, -(y - b.top - b.height / 2) / k], metre: k }; }
/** The whole map, north up. */
export function full(c: HTMLCanvasElement, s: Seen) {
  const d = fit(c), g = c.getContext('2d')!, t = themeOf(s.theme), W = c.width, H = c.height, side = Math.min(W, H), reach = s.reach * 1.15, k = side / (reach * 2); if (!side) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = t.ground; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2);
  const wide = Math.max(W, H) / side, r = Math.min(LAND_REACH * 1.1, reach * wide), pk = Math.min(60, 2000 / (r * 2)), p = paper('full', { ...s, reach: r }, pk), px = (p.width / pk) * k; g.drawImage(p, -px / 2, -px / 2, px, px);
  const ft = reach > 60 ? 100 : reach > 20 ? 25 : reach > 8 ? 10 : 5, step = ft * FOOT; g.strokeStyle = t.ink; g.globalAlpha = 0.16; g.lineWidth = d; g.beginPath(); for (let v = -Math.ceil((r * 1.1) / step) * step; v <= r * 1.1; v += step) { g.moveTo(v * k, -H); g.lineTo(v * k, H); g.moveTo(-W, v * k); g.lineTo(W, v * k); } g.stroke(); g.globalAlpha = 1;
  ringOn(g, s, k, Math.max(W, H), 3 * d); g.textAlign = 'center'; g.lineJoin = 'round';
  g.font = `700 ${19 * d}px "Barlow Condensed", sans-serif`; const used: number[][] = []; for (const q of places(s)) { const w = g.measureText(q.name).width / 2 + 5 * d, x = q.at[0] * k, y = -q.at[1] * k; if (used.some((u) => Math.abs(u[0] - x) < u[2] + w && Math.abs(u[1] - y) < 24 * d)) continue; used.push([x, y, w]); g.strokeStyle = t.halo; g.lineWidth = 4 * d; g.strokeText(q.name, q.at[0] * k, -q.at[1] * k); g.fillStyle = t.ink; g.fillText(q.name, q.at[0] * k, -q.at[1] * k); }
  if (s.edge) { g.beginPath(); g.arc(0, 0, s.edge * k, 0, 7); g.strokeStyle = t.halo; g.lineWidth = 5 * d; g.stroke(); g.strokeStyle = t.ink; g.lineWidth = 2 * d; g.setLineDash([9 * d, 7 * d]); g.stroke(); g.setLineDash([]); }
  if (s.make) { g.strokeStyle = t.ink; g.fillStyle = t.halo; g.lineWidth = 2 * d; g.beginPath(); g.arc(0, 0, 5 * d, 0, 7); g.fill(); g.stroke(); } plans(g, s, k, 9 * d);
  things(g, s, k, 8 * d, 0, `600 ${16 * d}px "Barlow Condensed", sans-serif`);
  g.save(); g.translate(s.you[0] * k, -s.you[1] * k); g.rotate(-s.yaw); arrow(g, 10 * d); g.restore();
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = t.ink; g.strokeStyle = t.halo; g.lineWidth = 4 * d; g.textAlign = 'left'; g.font = `600 ${15 * d}px "Barlow Condensed", sans-serif`; const bar = `${ft} ft`, x = 14 * d, y = H - 14 * d; g.strokeText(bar, x, y - 8 * d); g.fillText(bar, x, y - 8 * d); g.strokeRect(x, y - 3 * d, step * k, 3 * d); g.fillRect(x, y - 3 * d, step * k, 3 * d);
}
/** A strip of directions across the top, with marks for what matters. `north` is false when nobody knows where north is. */
export function compass(c: HTMLCanvasElement, s: Seen, north: boolean) {
  const d = fit(c), g = c.getContext('2d')!, W = c.width, H = c.height, wide = (110 * Math.PI) / 180, x = (a: number) => { const o = Math.atan2(Math.sin(s.yaw - a), Math.cos(s.yaw - a)); return Math.abs(o) < wide / 2 ? W / 2 + (o / wide) * W : null; };
  g.clearRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#edf4f7';
  for (let i = 0; i < 24; i++) { const at = x((-i * Math.PI) / 12); if (at === null) continue; const big = i % 6 === 0; g.globalAlpha = 1 - Math.abs(at / W - 0.5) * 1.3; if (north && i % 3 === 0) { g.font = `${big ? 700 : 500} ${(big ? 17 : 13) * d}px "Barlow Condensed", sans-serif`; g.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i / 3], at, 15 * d); } else g.fillRect(at - d / 2, 5 * d, d, 9 * d); }
  const mark = (v: Vec, tint: string, r: number) => { const far = len([v[0] - s.you[0], v[1] - s.you[1]]), at = x(Math.atan2(-(v[0] - s.you[0]), v[1] - s.you[1])); if (at === null || far < 0.5) return; g.globalAlpha = 1; g.fillStyle = tint; g.beginPath(); g.moveTo(at, H - 9 * d); g.lineTo(at + r * d, H - 1 * d); g.lineTo(at - r * d, H - 1 * d); g.fill(); };
  for (const q of s.crates) if (!q.emptyAt) mark(q.at, q.drop ? '#ff6a13' : '#d9a562', 5); for (const m of s.mates) mark(m.at, '#5dff6a', 5); for (const f of s.foes) mark(f.at, '#ff4b3a', 7); for (const p of s.pings) mark(p.at, PING[p.kind].tint, 8);
  if (s.ring && len([s.you[0] - s.ring.to.at[0], s.you[1] - s.ring.to.at[1]]) > s.ring.to.r) mark(s.ring.to.at, '#ffffff', 7);
  g.globalAlpha = 1; g.fillStyle = '#ff6a13'; g.fillRect(W / 2 - d, 0, 2 * d, 5 * d);
}
