// The map maker: tap to place, drag to move, draw walls with a finger. Works on the host's phone only.
import { len, type Vec, type Wall } from './field';
import { danger, type Land } from './land';
import { reachOf } from './loot';
import { THEMES, under } from './map';
import { FOOT, MOST, readLayout, SIZE, THINGS, tidy, turned, type Layout, type Placed, type Thing } from './plan';
import { ground, type Match } from './rules';
import { LOW } from './flight';
import { read, write } from './settings';

type Tool = Thing | 'wall' | 'low';
interface Needs { match: () => Match | null; direct: (f: (m: Match) => void) => void; canvas: HTMLCanvasElement; panel: HTMLElement; land: () => Land | null; you: () => Vec; canLoad: () => boolean; redraw: () => void; toast: (t: string) => void; buzz: (ms: number) => void; put: (el: HTMLElement, html: string) => void; esc: (t: string) => string }

export const ft = (metres: number) => Math.round(metres / FOOT);
export function createMaker(n: Needs) {
  let on = false, tool: Tool = 'mix', picked = -1, wall = -1, line: Wall | null = null, saves = false, name = '', loaded = '', from: number | null = null; // from: the way the host aimed when this map was measured
  let was: { things: Placed[]; walls: Wall[] }[] = [];
  let hold: { id: number; x: number; y: number; start: Vec; moving: number; moved: boolean; shift: Vec } | null = null;
  const maps = (): Layout[] => { const l = read<{ maps: unknown[] }>('tag-maps').maps; return (Array.isArray(l) ? l : []).map(readLayout).filter((x): x is Layout => !!x); };
  const walls = () => n.match()?.walls ?? [];
  const setWalls = (w: Wall[]) => n.direct((m) => { m.walls = w; m.corner = null; m.useWalls = w.length > 0; });
  const keep = () => { was.push({ things: ground.plan.map((t) => ({ ...t })), walls: [...walls()] }); if (was.length > 40) was.shift(); };
  const clear = () => { picked = wall = -1; line = null; };
  /** How much ground the drawing shows: the play area, or more when walls go past it. It holds still while a finger is down. */
  let shown = 0;
  const reach = () => { const m = n.match(); if (!m) return 10; if (!hold || !shown) shown = Math.max(m.area, m.walls.length ? reachOf(m.walls, m.area) : 0); return shown; };
  const warn = (p: Vec) => { const m = n.match(), l = n.land(), d = l && !m?.indoor ? danger(l, p) : null; if (d) n.toast(d === 'road' ? 'That is on a road. Move it somewhere safe' : d === 'water' ? 'That is in water. Move it to dry ground' : 'That is inside a building'); return !!d; };
  function add(at: Vec, kind: Thing): boolean {
    const m = n.match(); if (!m) return false;
    if (ground.plan.length >= MOST.things) { n.toast(`A map holds up to ${MOST.things} crates`); return false; }
    if (len(at) > m.area) { n.toast('That is outside the play area. Make it bigger first'); return false; }
    keep(); ground.plan.push({ at: [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100], kind }); n.direct((x) => { x.loot = true; x.sized = true; }); n.buzz(20); warn(at); return true;
  }
  function undo() { const w = was.pop(); if (!w) { n.toast('Nothing to undo'); return; } ground.plan = w.things; setWalls(w.walls); clear(); draw(); }
  function turn(a: number) { const t = turned({ things: ground.plan, walls: walls() }, a); ground.plan = t.things; setWalls(t.walls); }

  function panel(): string {
    const m = n.match()!, b = (a: string, label: string, kind = 'quiet', off = false) => `<button class="${kind}" data-act="${a}" ${off ? 'disabled' : ''}>${label}</button>`;
    if (saves) return `<h2>Saved maps</h2><form id="mapsave"><input id="mapname" maxlength="24" aria-label="Map name" placeholder="Name this map" value="${n.esc(name)}" autocomplete="off"><button>Save</button></form>
      ${maps().length ? `<ul class="list">${maps().map((l, i) => `<li><span>${n.esc(l.name)}<small>${l.things.length} crates and drops, ${l.walls.length ? `${l.walls.length} wall${l.walls.length > 1 ? "s" : ""}, ` : ''}${ft(l.r)} ft</small></span><button data-act="mapload:${i}">Load</button>${b(`mapdrop:${i}`, 'Delete')}</li>`).join('')}</ul>` : '<p>Nothing saved yet. Maps stay on this phone.</p>'}
      <p>When you load a map, stand on the same spot and aim at the same thing as when you made it. If it still looks turned, fix it here.</p><div class="row">${b('mapturn:1', 'Turn left')}${b('mapturn:-1', 'Turn right')}${b('maps', 'Back', '')}</div>`;
    const it = ground.plan[picked], w = walls()[wall], out = ground.plan.filter((t) => len(t.at) > m.area).length;
    const says = it ? `${THINGS[it.kind].name}, ${ft(len(it.at))} ft from the spot. Drag to move it, or pick what it should be.` : w ? `Wall, ${ft(len([w[1][0] - w[0][0], w[1][1] - w[0][1]]))} ft long.` : tool === 'wall' || tool === 'low' ? `Drag to draw ${tool === 'low' ? 'low cover, like a sofa or a car' : 'a wall'}. Only draw what is really there.` : `Tap to place. ${ground.plan.length ? `${ground.plan.length} on the map${out ? `, ${out} outside the play area won’t be used` : ''}.` : 'With nothing placed, crates land at random.'}`;
    return `<p id="mapsays">${says}</p>
      <div class="chips" role="group" aria-label="What to place">${(Object.keys(THINGS) as Thing[]).map((k) => `<button data-act="kind:${k}" aria-pressed="${it ? it.kind === k : tool === k}"><i style="background:${THINGS[k].tint}"></i>${THINGS[k].name}</button>`).join('')}<button data-act="kind:wall" aria-pressed="${!it && tool === 'wall'}"><i class="line"></i>Wall</button><button data-act="kind:low" aria-pressed="${!it && tool === 'low'}"><i class="line low"></i>Low cover</button></div>
      <label class="size"><span>Play area <b id="mapsize">${ft(m.area)} ft</b> out from the spot</span><input id="maparea" type="range" min="${SIZE.min}" max="${SIZE.max}" step="${SIZE.step}" value="${ft(m.area)}"></label>
      <div class="row">${it || w ? `${b('mapcut', 'Remove', '')}${b('mappick', 'Done')}` : `${b('unmake', 'Undo', 'quiet', !was.length)}${b('maps', 'Save or load')}`}</div>
      <details ${details ? 'open' : ''}><summary>Look and place</summary><div class="pick" role="group" aria-label="Look of the map">${Object.entries(THEMES).map(([id, t]) => `<button data-act="theme:${id}" aria-pressed="${id === m.theme}">${t.name}</button>`).join('')}</div><div class="pick" role="group"><button data-act="indoor:1" aria-pressed="${m.indoor}">Indoors</button><button data-act="indoor:0" aria-pressed="${!m.indoor}">Outdoors</button></div>
      ${m.indoor ? `<p>Draw your rooms here, or walk round and mark them with the camera.</p>${b('setup:walls', 'Mark the walls with the camera')}` : n.canLoad() ? `${b('place3d', n.land() ? 'Load the streets again' : 'Load the real streets and houses')}<p>Sends your location, rounded to about 10 m, to OpenStreetMap.</p>` : '<p>Turn on location and mark your spot in the lobby to load the real streets and houses.</p>'}
      ${b('setup:items', 'Place crates with the camera')}</details>${n.land() && !m.indoor ? '<p class="credit">Map data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></p>' : ''}`;
  }
  let details = false;
  function draw() { if (!on || !n.match()) return; const typing = document.activeElement?.id === 'mapname'; if (!typing) n.put(n.panel, panel()); n.redraw(); }
  n.panel.addEventListener('toggle', (e) => { details = (e.target as HTMLDetailsElement).open; n.redraw(); }, true);

  // The slider redraws the map as it moves, and the buttons only when it stops, so it isn't replaced under your thumb.
  n.panel.addEventListener('input', (e) => { const el = e.target as HTMLInputElement; if (el.id === 'mapname') name = el.value; if (el.id !== 'maparea') return; const r = Number(el.value) * FOOT; n.direct((m) => { m.area = r; m.sized = true; }); document.getElementById('mapsize')!.textContent = `${el.value} ft`; n.redraw(); });
  n.panel.addEventListener('change', (e) => { if ((e.target as HTMLElement).id === 'maparea') draw(); });
  n.panel.addEventListener('submit', (e) => {
    e.preventDefault(); const m = n.match(), called = name.trim(); if (!m) return; if (!called) { n.toast('Give the map a name first'); return; }
    const all = maps(), same = all.findIndex((l) => l.name === called), l: Layout = { name: called, r: m.area, theme: m.theme, indoor: m.indoor, facing: from ?? m.facing, things: ground.plan, walls: m.walls };
    if (same < 0 && all.length >= MOST.maps) { n.toast(`You can keep ${MOST.maps} maps. Delete one first`); return; }
    if (same < 0) all.push(l); else all[same] = l; write('tag-maps', { maps: all });
    n.toast(maps().some((x) => x.name === called && x.things.length === l.things.length) ? `Saved ${called}` : 'This browser would not save it. Private browsing can’t keep maps'); (document.activeElement as HTMLElement)?.blur(); draw();
  });

  const c = n.canvas;
  c.addEventListener('pointerdown', (e) => {
    if (!on || hold) return; c.setPointerCapture(e.pointerId); reach();
    const p = under(c, reach(), e.clientX, e.clientY), near = 24 / p.metre; let best = -1, far = near;
    ground.plan.forEach((t, i) => { const d = len([t.at[0] - p.at[0], t.at[1] - p.at[1]]); if (d < far) { far = d; best = i; } });
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, start: p.at, moving: best, moved: false, shift: best >= 0 ? [ground.plan[best].at[0] - p.at[0], ground.plan[best].at[1] - p.at[1]] : [0, 0] };
  });
  c.addEventListener('pointermove', (e) => {
    if (!hold || hold.id !== e.pointerId) return; if (!hold.moved && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 8) return;
    const p = under(c, reach(), e.clientX, e.clientY);
    if (hold.moving >= 0) { if (!hold.moved) { keep(); picked = hold.moving; wall = -1; } const at: Vec = [p.at[0] + hold.shift[0], p.at[1] + hold.shift[1]], r = n.match()!.area, k = Math.min(1, r / (len(at) || 1)); ground.plan[hold.moving].at = [Math.round(at[0] * k * 100) / 100, Math.round(at[1] * k * 100) / 100]; }
    else if (tool === 'wall' || tool === 'low') { const [a, b] = tidy(hold.start, p.at, walls(), 18 / p.metre); line = tool === 'low' ? [a, b, LOW] : [a, b]; }
    hold.moved = true; n.redraw();
  });
  const lift = (e: PointerEvent) => {
    if (!hold || hold.id !== e.pointerId) return; const h = hold, stopped = e.type === 'pointercancel'; hold = null;
    const drawn = line; line = null;
    if (h.moved) {
      if (h.moving >= 0) warn(ground.plan[h.moving].at);
      else if (drawn && !stopped) { if (len([drawn[1][0] - drawn[0][0], drawn[1][1] - drawn[0][1]]) < 0.4) n.toast('Drag further to draw a wall'); else if (walls().length >= MOST.walls) n.toast(`A map holds up to ${MOST.walls} walls`); else { keep(); const cm = (p: Vec): Vec => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]; setWalls([...walls(), drawn[2] ? [cm(drawn[0]), cm(drawn[1]), drawn[2]] : [cm(drawn[0]), cm(drawn[1])]]); n.buzz(20); } }
    } else if (!stopped) {
      if (h.moving >= 0) { picked = picked === h.moving ? -1 : h.moving; wall = -1; }
      else if (tool === 'wall' || tool === 'low') { const near = under(c, reach(), e.clientX, e.clientY).metre; picked = -1; wall = walls().findIndex(([a, b]) => { const d: Vec = [b[0] - a[0], b[1] - a[1]], k = Math.max(0, Math.min(1, ((h.start[0] - a[0]) * d[0] + (h.start[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return len([h.start[0] - a[0] - d[0] * k, h.start[1] - a[1] - d[1] * k]) < 20 / near; }); }
      else if (picked >= 0 || wall >= 0) clear(); // a tap beside it lets go, rather than adding another
      else add(h.start, tool);
    }
    draw();
  };
  c.addEventListener('pointerup', lift); c.addEventListener('pointercancel', lift);

  return {
    get on() { return on; }, get kind(): Thing { return tool === 'wall' || tool === 'low' ? 'mix' : tool; }, get loaded() { return loaded; }, reach, draw, add, undo,
    seen: () => ({ things: ground.plan, picked, wall, line }),
    open(yes: boolean) {
      on = yes; saves = false; hold = null; clear(); const m = n.match(); if (!yes || !m) return;
      if (!m.sized && !ground.plan.length) n.direct((x) => { x.area = SIZE.start * FOOT; x.sized = true; });
      draw();
    },
    /** A new match starts with an empty map. */
    reset() { on = false; saves = false; loaded = name = ''; from = null; was = []; clear(); hold = null; ground.plan = []; ground.blocks = []; ground.ok = undefined; },
    /** The host marked the spot. A loaded map turns to match the way they aim now; a map made here just remembers it. */
    marked(facing: number | null, fresh: boolean) { if (facing === null) return; if (from !== null && !fresh && Math.abs(Math.sin((facing - from) / 2)) > 1e-4) { turn(facing - from); was = []; } from = facing; loaded = ''; },
    click(a: string, arg: string, b: HTMLElement) {
      if (on && document.activeElement?.id === 'mapname') (document.activeElement as HTMLElement).blur(); // otherwise the panel waits for you to finish typing
      const m = n.match(); if (!m) return;
      if (a === 'kind') { const it = on ? ground.plan[picked] : undefined; if (it && Object.hasOwn(THINGS, arg)) { keep(); it.kind = arg as Thing; } else { clear(); tool = arg as Tool; } draw(); }
      if (a === 'unmake') undo();
      if (a === 'mapcut') { keep(); if (picked >= 0) ground.plan.splice(picked, 1); else if (wall >= 0) setWalls(walls().filter((_, i) => i !== wall)); clear(); draw(); }
      if (a === 'mappick') { clear(); draw(); }
      if (a === 'maps') { saves = !saves; clear(); draw(); }
      if (a === 'mapturn') { keep(); turn((Number(arg) * Math.PI) / 36); draw(); }
      if (a === 'mapload') {
        const l = maps()[Number(arg)]; if (!l) return; keep(); name = l.name; saves = false;
        const by = m.facing !== null && l.facing !== null ? m.facing - l.facing : 0, t = turned(l, by); ground.plan = t.things;
        n.direct((x) => { x.area = l.r; x.sized = true; x.loot = true; x.indoor = l.indoor; if (THEMES[l.theme]) x.theme = l.theme; }); setWalls(t.walls);
        from = m.facing ?? l.facing; loaded = m.facing === null ? l.name : ''; n.toast(`Loaded ${l.name}`); draw();
      }
      if (a === 'mapdrop') { if (b.dataset.sure) { const all = maps(); all.splice(Number(arg), 1); write('tag-maps', { maps: all }); draw(); } else { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; } }
    },
  };
}
