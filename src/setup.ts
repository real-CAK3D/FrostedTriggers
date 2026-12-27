// The room setup page: a full camera view with one step at a time. Only the wording and buttons live here.
import { len, type Vec, type Wall } from './field';
import type { Match } from './rules';
import { FOOT, THINGS, type Placed, type Thing } from './plan';

export type Step = 'spot' | 'walls' | 'items' | 'people' | 'test';
export const STEPS: [Step, string][] = [['spot', 'Spot'], ['walls', 'Walls'], ['items', 'Crates'], ['people', 'Players'], ['test', 'Test']];
export interface Here { host: boolean; me: string; placed: boolean; at: Vec | null; you: Vec; yaw: number; low: boolean; tall: number; ar: boolean; sees: boolean; guess: Wall[] | null; things: Placed[]; kind: Thing; loaded: string; esc: (s: string) => string }

/** A small plan of the marked walls, north up, with the shared spot as a dot and you as an arrow. */
export function plan(walls: Wall[], you?: { at: Vec; yaw: number }, extra: Vec[] = [], dots: { at: Vec; tint: string }[] = []) {
  const all = [[0, 0] as Vec, ...walls.flatMap(([a, b]) => [a, b]), ...extra, ...(you ? [you.at] : [])], xs = all.map((p) => p[0]), ys = all.map((p) => -p[1]), pad = 1, x = Math.min(...xs) - pad, y = Math.min(...ys) - pad, w = Math.max(...xs) + pad - x, h = Math.max(...ys) + pad - y, n = (v: number) => Number(v).toFixed(2), big = Math.max(w, h);
  return `<svg class="plan" role="img" aria-label="Plan of the marked walls" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}">${walls.map(([a, b, low]) => `<path class="${low ? 'low' : ''}" d="M${n(a[0])} ${n(-a[1])}L${n(b[0])} ${n(-b[1])}"/>`).join('')}<circle cx="0" cy="0" r="${n(big / 40)}"/>${dots.map((q) => `<rect x="${n(q.at[0] - big / 28)}" y="${n(-q.at[1] - big / 28)}" width="${n(big / 14)}" height="${n(big / 14)}" fill="${q.tint}"/>`).join('')}${you ? `<g transform="translate(${n(you.at[0])} ${n(-you.at[1])}) rotate(${Math.round((-you.yaw * 180) / Math.PI)}) scale(${n(big / 22)})"><polygon points="0,-1 .7,.8 0,.4 -.7,.8"/></g>` : ''}</svg>`;
}
const feet = (inches: number) => `${Math.floor(inches / 12)} ft ${inches % 12} in`;
const act = (a: string, label: string, kind = '', off = false) => `<button class="${kind}" data-act="${a}" ${off ? 'disabled' : ''}>${label}</button>`;
const two = (options: [string, string, boolean][]) => `<div class="pick" role="group">${options.map(([a, label, on]) => `<button data-act="${a}" aria-pressed="${on}">${label}</button>`).join('')}</div>`;
const height = (h: Here) => h.ar ? '' : `<div class="set"><div><strong>Your height</strong><small>${feet(h.tall)}. Used to measure distances on the floor</small></div><div class="pick"><button data-act="tall:-1" aria-label="Shorter">−</button><button data-act="tall:1" aria-label="Taller">+</button></div></div>`;

/** Two phones looking at each other. The same page on both, from each side. */
function lining(m: Match, h: Here) {
  const l = m.lining!, them = h.esc(m.players[h.host ? l.id : 'p1']?.name ?? 'the other player'), mine = h.host ? l.host : l.guest, theirs = h.host ? l.guest : l.host;
  return `<h2>Point your phone at ${them}</h2><p>${mine && theirs ? 'You see each other. Hold still.' : mine ? `You see ${them}. Waiting for their phone to see you.` : `Stand 6 to 15 ft apart, facing each other, so your camera sees ${them} from head to hips.`}</p><div class="meter" role="progressbar" aria-label="Lining up" aria-valuenow="${Math.round(l.done * 100)}"><i style="width:${Math.round(l.done * 100)}%"></i></div>${act(`face:${l.id}:off`, 'Cancel', 'quiet')}`;
}
const steps: Record<Step, (m: Match, h: Here) => string> = {
  spot: (m, h) => !h.host ? (h.placed
    ? `<h2>Your phone is lined up</h2><p>${m.plan.length || m.walls.length ? `Look around. You should see the host’s ${m.plan.length ? 'crates' : 'walls'} where they put them. If not, line up again.` : 'You and the host now agree on where everything is.'}</p>${act('setup:', 'Back to the lobby', 'big')}${act(`face:${h.me}:on`, 'Line up again', 'quiet')}`
    : m.players.p1?.placed
      ? `<h2>Line up your phone</h2><p>You and the host point your phones at each other for a second or two. After that you both see the same crates and walls.</p>${act(`face:${h.me}:on`, 'Line up with the host', 'big')}<details><summary>Do it by hand instead</summary><p>Stand on the host’s spot, put the crosshair on the exact thing they aimed at, then tap.</p>${height(h)}${act('place', 'I am on the spot', 'quiet')}</details>`
      : `<h2>Waiting for the host</h2><p>The host picks the spot first. Then you stand in the same place.</p>${height(h)}`)
    : h.placed
      ? `<h2>Spot marked</h2><p>Leave a shoe or a cone here, and remember what you aimed at. Everyone else needs both.</p>${act('setup:walls', 'Mark the walls', 'big')}${act('fresh', m.walls.length ? 'Move the spot and clear the walls' : 'Pick another spot', 'quiet')}`
      : `<h2>${h.loaded || (m.facing !== null && m.walls.length) ? 'Go back to your spot' : 'Pick a spot'}</h2><p>${h.loaded ? `Stand where you stood when you made ${h.esc(h.loaded)}, aim at the same thing and tap. The map turns to fit.` : m.facing !== null && m.walls.length ? 'Stand where you stood before, aim at the same thing and tap. Your walls are still here.' : `Stand ${m.goal === 'zone' ? 'in the middle of the zone' : 'somewhere everyone can get to'}. Put the crosshair on something that won’t move, like a door handle${h.ar ? '. Further away is better' : ''}, then tap.`}</p>${two([['indoor:1', 'Indoors', m.indoor], ['indoor:0', 'Outdoors', !m.indoor]])}${height(h)}${act('place', 'Mark my spot', 'big')}`,
  walls: (m, h) => {
    if (!h.placed) return `<h2>Mark your spot first</h2><p>Walls are measured from it.</p>${act('setup:spot', 'Go to the spot', 'big')}`;
    if (h.guess) return `<div class="beside" id="setuplive"></div><div class="row">${act('auto:use', h.guess.length ? `Use ${h.guess.length === 1 ? 'this wall' : `these ${h.guess.length} walls`}` : 'No walls yet', 'big', !h.guess.length)}${act('auto:stop', 'Cancel')}</div>`;
    return `<div class="beside" id="setuplive"></div>${h.sees && !m.corner ? act('auto:start', 'Find the walls for me', m.walls.length ? 'quiet' : '') : ''}
    ${two([['low:0', 'Wall', !h.low], ['low:1', 'Low cover', h.low]])}
    <div class="row">${act('wall:corner', m.corner ? 'Add corner' : 'Start here', 'big')}${m.corner ? act('wall:stop', 'New wall') : m.walls.length ? act('setup:items', 'Done with walls') : ''}</div>
    ${m.walls.length || m.corner ? `<div class="row slim">${act('wall:undo', 'Undo', 'quiet')}${act('wall:clear', 'Clear all', 'quiet')}</div>` : ''}`;
  },
  items: (m, h) => !h.placed ? steps.walls(m, h) : `<div class="beside" id="setuplive"></div>
    <div class="chips" role="group" aria-label="What to place">${(Object.keys(THINGS) as Thing[]).map((k) => `<button data-act="kind:${k}" aria-pressed="${k === h.kind}"><i style="background:${THINGS[k].tint}"></i>${THINGS[k].name}</button>`).join('')}</div>
    <div class="row">${act('put:aim', 'Put it there', 'big')}${act('put:here', 'Put it where I am')}</div>
    <div class="row slim">${act('unmake', 'Undo', 'quiet')}${act('make', 'See map', 'quiet')}${act('setup:people', 'Next', 'quiet')}</div>`,
  people: (m, h) => {
    const all = Object.values(m.players), scan = all.length > 2;
    return `<h2>Line up the players</h2><p>Tap Line up next to a name, then point your phones at each other. It takes a second or two.${scan ? ' Then scan each outfit, so the game can tell people apart.' : ''}</p>
    <ul class="list">${all.map((p) => `<li><span>${h.esc(p.name)}${p.id === h.me ? ' (you)' : ''}<small class="${p.placed ? 'good' : ''}">${p.placed ? 'Lined up' : 'Not lined up yet'}${p.id === h.me ? '' : p.look ? ', outfit scanned' : ', outfit not scanned'}</small></span>${p.id === h.me ? '' : act(`face:${p.id}:on`, p.placed ? 'Line up again' : 'Line up', p.placed ? 'quiet' : '')}${p.id === h.me || !scan ? '' : act(`scan:${p.id}`, p.look ? 'Rescan' : 'Scan', 'quiet')}</li>`).join('')}</ul>${act('setup:test', 'Test the room', 'big')}`;
  },
  test: (m, h) => !h.placed ? steps.walls(m, h) : `<h2>Throw a test grenade</h2><p>${m.walls.length ? 'Aim it at a wall. It should bounce off where your real wall is. Nobody gets hurt.' : 'You have no walls marked, so it only bounces off the floor. Nobody gets hurt.'}</p><div class="row">${act('testthrow', 'Throw it', 'big')}${act('setup:', 'Finish')}</div>${m.walls.length ? `<p class="note">Walls in the wrong place? Stand on your spot, aim at the same thing as before and line up again.</p>${act('place', 'Line up again', 'quiet')}` : ''}`,
};
export const setupHead = (m: Match, step: Step, host: boolean, crates: boolean) => `${host ? `<nav>${STEPS.map(([id, name]) => `<button data-act="setup:${id}" aria-current="${id === step ? 'step' : 'false'}" class="${id === 'spot' ? (m.players.p1?.placed ? 'done' : '') : id === 'walls' ? (m.walls.length ? 'done' : '') : id === 'items' ? (crates ? 'done' : '') : id === 'people' ? (Object.values(m.players).length > 1 && Object.values(m.players).every((p) => p.placed) ? 'done' : '') : ''}">${name}</button>`).join('')}</nav>` : '<b>Line up</b>'}<button data-act="setup:" class="close">Close</button>`;
export const setupBody = (m: Match, step: Step, h: Here) => (m.lining && (h.host || m.lining.id === h.me) ? lining(m, h) : steps[step](m, h));
/** The same for the crates step. */
export const itemsLive = (m: Match, h: Here) => `<div><h2>Place crates</h2><p>${!h.at ? 'Aim at the floor, up to 40 ft away.' : `${Math.round(len([h.at[0] - h.you[0], h.at[1] - h.you[1]]) / FOOT)} ft away.`} ${h.things.length ? `${h.things.length} on the map.` : ''}</p></div>${plan(m.walls, { at: h.you, yaw: h.yaw }, h.things.map((t) => t.at), h.things.map((t) => ({ at: t.at, tint: THINGS[t.kind].tint })))}`;
/** The part of the walls step that changes as you point. Kept apart so the buttons stay put under your thumb. */
export function wallsLive(m: Match, h: Here) {
  if (h.guess) return `<div><h2>Finding walls</h2><p>Walk slowly round the room and point at each wall, floor to ceiling.</p></div>${plan(h.guess, { at: h.you, yaw: h.yaw })}`;
  const far = h.at ? len([h.at[0] - h.you[0], h.at[1] - h.you[1]]) : 0, long = h.at && m.corner ? len([h.at[0] - m.corner[0], h.at[1] - m.corner[1]]) : 0;
  return `<div><h2>${m.corner ? 'Next corner' : 'First corner'}</h2><p>${!h.at ? 'Aim lower, where the wall meets the floor.' : m.corner ? `${long.toFixed(1)} m long.` : `Aim where ${h.low ? 'the sofa, table or car' : 'the wall'} meets the floor. ${far.toFixed(1)} m away.`}</p></div>${plan(m.walls, { at: h.you, yaw: h.yaw }, m.corner ? [m.corner] : [])}`;
}
