// The real place, from OpenStreetMap, as plain shapes in metres from the marked spot. No browser code except the one request.
import type { Vec } from './field';
import { inside, near } from './loot';

export interface Land { homes: { p: Vec[]; h: number }[]; roads: { p: Vec[]; w: number }[]; green: Vec[][]; water: Vec[][]; fences: Vec[][]; trees: Vec[] }
type Tags = Record<string, string>;
interface Way { type: string; tags?: Tags; geometry?: { lat: number; lon: number }[]; lat?: number; lon?: number; members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] }
export const LAND_REACH = 110; // metres around the spot
const LIMIT = 400;

const ROAD: Record<string, number> = { motorway: 12, trunk: 11, primary: 9, secondary: 8, tertiary: 7, residential: 6, unclassified: 6, living_street: 5, service: 3.5, pedestrian: 3, track: 2.5, footway: 1.5, path: 1.2, cycleway: 1.8, steps: 1.5 };
/** Turns OpenStreetMap's answer into shapes around the spot. */
export function shapesFrom(elements: Way[], lat: number, lon: number): Land {
  const k = 111320 * Math.cos((lat * Math.PI) / 180), at = (g: { lat: number; lon: number }): Vec => [Math.round((g.lon - lon) * k * 10) / 10, Math.round((g.lat - lat) * 111320 * 10) / 10];
  const out: Land = { homes: [], roads: [], green: [], water: [], fences: [], trees: [] }, round = (g?: Way['geometry']) => (g ?? []).map(at).slice(0, 120);
  for (const e of elements) {
    const t = e.tags ?? {};
    if (e.type === 'node') { if (t.natural === 'tree' && e.lat !== undefined && e.lon !== undefined && out.trees.length < LIMIT) out.trees.push(at({ lat: e.lat, lon: e.lon })); continue; }
    const rings = e.type === 'relation' ? (e.members ?? []).filter((m) => m.role === 'outer').map((m) => round(m.geometry)) : [round(e.geometry)];
    for (const p of rings) {
      if (p.length < 2) continue;
      if (t.building && p.length > 3) { if (out.homes.length < LIMIT) out.homes.push({ p, h: Math.min(60, parseFloat(t.height) || (parseFloat(t['building:levels']) || 2) * 3) }); }
      else if (t.highway) { if (ROAD[t.highway] && out.roads.length < LIMIT) out.roads.push({ p, w: ROAD[t.highway] }); }
      else if (t.natural === 'water' || t.waterway || t.leisure === 'swimming_pool') { if (p.length > 3) out.water.push(p); }
      else if (t.barrier) { if (out.fences.length < LIMIT) out.fences.push(p); }
      else if (p.length > 3 && (t.leisure || t.landuse || t.natural)) out.green.push(p);
    }
  }
  return out;
}
/** Why this is a bad place for a crate, going by the map. Roads count when cars use them. */
export function danger(l: Land, p: Vec): 'building' | 'road' | 'water' | null {
  if (l.homes.some((h) => inside(p, h.p))) return 'building';
  if (l.roads.some((r) => r.w >= 3.5 && r.p.some((q, i) => i > 0 && near([r.p[i - 1], q], p) < r.w / 2 + 1))) return 'road';
  return l.water.some((w) => inside(p, w)) ? 'water' : null;
}
/** Asks OpenStreetMap what is around here. Only the host's phone does this, once, after a tap. The place is rounded to about 10 m. */
export async function fetchLand(lat: number, lon: number): Promise<Land> {
  const dy = LAND_REACH / 111320, dx = dy / Math.cos((lat * Math.PI) / 180), la = Math.round(lat * 1e4) / 1e4, lo = Math.round(lon * 1e4) / 1e4, box = [la - dy, lo - dx, la + dy, lo + dx].map((n) => n.toFixed(5)).join();
  const q = `[out:json][timeout:20][bbox:${box}];(way[building];relation[building];way[highway];way[barrier~"^(fence|wall|hedge|retaining_wall)$"];way[leisure~"^(park|garden|pitch|playground|swimming_pool)$"];way[landuse~"^(grass|forest|meadow|recreation_ground)$"];way[natural~"^(water|wood|scrub|grassland)$"];node[natural=tree];);out geom qt 1500;`;
  let last: unknown;
  for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const r = await fetch(host, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(22000) });
      if (!r.ok) throw new Error(String(r.status));
      return shapesFrom((await r.json()).elements ?? [], lat, lon);
    } catch (e) { last = e; }
  }
  throw last;
}
