import { credits } from './credits';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';
import QRCode from 'qrcode';
import * as THREE from 'three';
import { bagParts, picOf, takePictures } from './bag';
import { Player as Projector, Recorder, type Pic } from './film';
import { Frost } from './frost';
import { PAGES, REAL, type PageId } from './pages';
import { addToRecord, clearRecord, DRONES, set, settings } from './settings';
import { fitsOn, MOD_ORDER, MODS, type ModId, tuned, ARMOR, BANDAGE, DUCK, FAIR, LEVELS, REVIVE, MAKE_MS, PACKS, PART_ORDER, PARTS, POWERS, POWER_ORDER, RULES, WEAPONS, WEAPON_ORDER, type WeaponId, type Zone, ZONE, ZONE_ORDER, ZONES } from './catalog';
import { act, areEnemies, burden, cantBuy, carryLimit, heldBy, helperOf, join, levelOf, loadOf, mayWatch, needsSpot, onBelt, powered, priceOf, ranking, setMode, sideOf as teamOf, start, teamScores, zoneTarget, type BuyId, type GameEvent, type PingKind, type Pellet, type Player, weightOf } from './rules';
import { graze, identify, LOOK_SIZE, metresAway, mismatch, shapeOf, zoneAt, type Body } from './aim';
import { RoomScan, type Spot } from './scan';
import { endTune, playing, playTune, quiet as hushMusic } from './music';
import type { Tune } from './tunes';
import { compass, full, mini, PING, THEMES, themeOf, type Seen } from './map';
import { AREAS, LOOT, placeCrate, reachOf, type Crate } from './loot';
import { createMaker, ft } from './maker';
import { DROP, DropIn, heightAt, type Now } from './dropin';
import { danger, fetchLand, shapesFrom, type Land } from './land';
import * as board from './board';
import { Radio } from './radio';
import { cantTake, dropsOf, swapFor, ground, hasLoot, livesOf, playReach } from './rules';
import { along, BELT, from as shifted, len, wallBetween, THROW, THROWN, type Kind, type Vec, type Wall } from './field';
import { CEILING, fly, LOW } from './flight';
import { plan, setupBody, setupHead, itemsLive, wallsLive, type Here, type Step } from './setup';
import { Camera } from './camera';
import { hostSession, joinSession, type Handlers, type Session } from './net';
import { Motion, View } from './view';
import { Wounds } from './wounds';
import * as sound from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const buzz = (p: number | number[]) => { if (settings.buzz) try { navigator.vibrate?.(p); } catch { /* not on iPhone */ } };

const camera = new Camera($<HTMLVideoElement>('video'));
const view = new View($<HTMLCanvasElement>('view'), camera);
const motion = new Motion(view);
const marks = $<HTMLCanvasElement>('marks');
const wounds = new Wounds($<HTMLCanvasElement>('blood'), $<HTMLCanvasElement>('holes'));
/** Fades the glass clean. */
function heal() { document.body.classList.add('healed'); setTimeout(() => { wounds.clear(); document.body.classList.remove('healed'); }, 520); }
const frost = new Frost($('pane'), $<HTMLCanvasElement>('view'));

let session: Session | null = null;
let practice = false;
let screenName: 'home' | 'setup' | 'lobby' | 'play' | 'results' = 'home';
let shopOpen = false;
let held: WeaponId = 'pistol';
let mag = 0; // shown straight away, then corrected by the host
let magHoldUntil = 0;
let nextShot = 0;
let trigger = false;
let reloading = false;
let scan: { id: string; samples: number[][]; next: number } | null = null;
let qr = '';
let wake: WakeLockSentinel | null = null;

const me = (): Player | undefined => session?.match.players[session.me];
const nameOf = (id: string) => (id === session?.me ? 'You' : session?.match.players[id]?.name ?? 'Someone');

function show(s: typeof screenName) {
  screenName = s;
  document.body.dataset.screen = s;
  view.showGun = s === 'play' || s === 'home';
  if (view.onHome !== (s === 'home')) { view.setHome(s === 'home'); if (s === 'home') frost.reset(); }
  if (s !== 'play') { sound.hushHum(); pings.length = 0; $('pings').innerHTML = ''; $('haze').style.opacity = '0'; view.clearKits(); look(0); openMap(false); view.setAir(null); document.body.style.setProperty('--wash', 'transparent'); view.clearCrates(); view.runRing(null, zoneSpot, 0); trigger = false; view.aiming = false; openShop(false); openBag(false); putBack(); duck(false); document.body.classList.remove('faint', 'real'); letGo(false); film.stop(); recorder.clear(); document.body.classList.remove('watching', 'replaying'); reviving(false); view.postIds().forEach((id) => view.dropPost(id)); view.setWalls([], zoneSpot); view.preview(null, null, undefined, false); testAt = 0; view.clearGrenades(); view.clearDrones(); $('scope').hidden = true; $('hurt').classList.remove('bleeding'); view.lowered = false; }
}
let toastTimer = 0;
function toast(t: string) {
  $('toast').textContent = t; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => $('toast').classList.remove('on'), 3200);
}
const busy = (t: string | null) => { $('busy').hidden = !t; $('busy').textContent = t ?? ''; };

// ---- Getting in and out of a match -----------------------------------------------------------
const nameBox = $<HTMLInputElement>('name'), codeBox = $<HTMLInputElement>('code');
nameBox.value = localStorage.getItem('tag-name') ?? '';
codeBox.value = (new URLSearchParams(location.search).get('join') ?? '').slice(0, 5).toUpperCase();

const handlers: Handlers = {
  pic: (p) => showPic(p),
  voice: (from, b) => { if (!settings.radio) return; const s = session!, a = s.match.spots[s.me], q = s.match.players[from] && s.match.spots[from]; radio.hear(from, b, a && q ? len([a[0] - q[0], a[1] - q[1]]) / 60 : 0.3); },
  events: (e) => e.forEach(onEvent),
  changed: refresh,
  lost: (why) => { leaveMatch(); toast(why); },
};

async function ready(needPeople: boolean): Promise<boolean> {
  sound.unlockAudio();
  const real = settings.ar ? view.real.begin(needPeople) : null, asked = motion.ask(); // both must start inside the tap
  busy('Starting the camera');
  if (await real) realCamera(); else try { await camera.open(); } catch {
    if (needPeople) { busy(null); toast('The camera is needed to play. Allow it in your browser settings, then try again.'); return false; }
    toast('No camera, so the background stays dark.');
  }
  await asked;
  if (needPeople) {
    busy('Loading player detection. The first time takes a little longer.');
    try { await camera.loadDetector(); } catch (e) { console.error(e); busy(null); toast('Player detection did not load. Check your internet connection.'); return false; }
    camera.watch();
  }
  return true;
}

/** Real AR is running: its tracking and its picture replace the motion sensors and the video. */
function realCamera() {
  const r = view.real; motion.untracked(); motion.compass = false; scan3d.clear(); standing = 0;
  camera.ar = { feed: r.feed, look: r.feedLook, focal: () => r.projection.elements[5] / 2 || 1, upsideDown: () => { r.flip = !r.flip; } };
}
view.real.onEnd = () => {
  camera.ar = null; motion.untracked(); view.resize(); applySettings();
  if (screenName === 'home') return;
  toast('Full AR stopped, so the simpler tracking takes over. Leave and come back in to turn it on again.');
  camera.open().catch(() => {});
};
async function enter(open: () => Promise<Session>, people: boolean) {
  localStorage.setItem('tag-name', nameBox.value.trim());
  if (!(await ready(people))) return;
  busy('Connecting');
  try { session = await open(); } catch (e) { busy(null); camera.rest(); toast((e as Error).message); return; }
  view.fx.load(); busy('Loading weapons');
  try { await view.load('pistol'); } catch { session.close(); session = null; busy(null); toast('The weapons did not load. Check your internet connection.'); return; }
  void (async () => { for (const w of WEAPON_ORDER) await view.load(w).catch(() => {}); await takePictures((w) => view.load(w)).catch(() => {}); refresh(); })();
  busy(null);
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  if (/Android/.test(navigator.userAgent) && !view.real.on) document.documentElement.requestFullscreen?.().catch(() => {});
  qr = session.host && session.code ? await QRCode.toDataURL(`${location.origin}${location.pathname}?join=${session.code}`, { margin: 2, width: 264, color: { dark: '#15160f', light: '#f3efe4' } }) : '';
  motion.useCompass = !practice;
  if (practice) { view.north = 0; motion.compass = false; startPractice(); }
  refresh();
}
const playerName = () => nameBox.value.trim() || 'Player';
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && session) try { wake = await navigator.wakeLock?.request('screen'); } catch { /* fine */ }
  if (document.hidden) trigger = false;
  hushMusic(document.hidden || !settings.music);
});

function leaveMatch() {
  if (session?.match.phase === 'live') saveRecord(false);
  session?.close(); session = null; practice = false; scan = null;
  document.body.classList.remove('scanning'); $('scan').hidden = true;
  step = null; testAt = 0; scan3d.clear(); radio.close(); maker.reset(); land = null; foes.length = 0; view.real.end(); motion.forget(); view.clearDrones(); view.clearGrenades(); view.fx.clear(); camera.close(); void wake?.release(); wake = null;
  if (document.fullscreenElement) void document.exitFullscreen();
  held = 'pistol';
  show('home');
}

let recorded = true;
/** Adds this match to your totals, once. */
// ---- The world leaderboard ------------------------------------------------------------------------
let boardGoal: board.Goal = 'tags', placed = ''; // placed: what the last post got you
const boardPage = (rows: board.Row[] | null, note = '') => `<div class="pick" role="group">${([['tags', 'Most points'], ['zone', 'Hold the zone'], ['last', 'Last one standing']] as const).map(([id, name]) => `<button data-act="board:${id}" aria-pressed="${id === boardGoal}">${name}</button>`).join('')}</div>
  ${rows?.length ? `<table><thead><tr><th>Player</th><th>Score</th><th>Tags</th><th>Headshots</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${i + 1}. ${esc(r.name)}</td><td>${r.score}</td><td>${r.tags}</td><td>${r.headshots}</td></tr>`).join('')}</tbody></table>` : `<p style="margin-top:16px">${note || (rows ? 'Nobody is on this board yet. Finish a match and post your score.' : 'Loading')}</p>`}
  <p class="note">Best match from each phone. Scores are only sent when you tap Post.</p>${board.posted() ? '<button class="plain" data-act="boardforget">Remove my scores from the board</button>' : ''}`;
async function openBoard(goal: board.Goal) {
  boardGoal = goal; openPage('board'); put($('pagebody'), boardPage(null));
  let html = ''; try { html = boardPage(await board.top(goal)); } catch { html = boardPage(null, 'The board did not answer. Check your internet connection.'); }
  if (boardGoal === goal && !$('page').hidden && $('pagetitle').textContent === 'Leaderboard') put($('pagebody'), html);
}
async function postScore() {
  const p = me(), s = session; if (!p || !s || placed) return;
  placed = 'Posting'; results(s);
  try { const r = await board.post(s.match.goal, { name: p.name, score: Math.min(20000, p.score), tags: p.tags, headshots: p.headshots, streak: p.bestStreak, longest: Math.min(200, p.longest) }); placed = `You are number ${r.place} in the world${r.best > p.score ? `, with your best of ${r.best}` : ''}`; } catch { placed = ''; toast('The board did not answer. Try again'); }
  if (session === s && screenName === 'results') results(s);
}
function saveRecord(finished: boolean) {
  const p = me(), s = session; if (recorded || !p || !s) return;
  recorded = true;
  const [a, b] = teamScores(s.match), won = finished && (s.match.mode === 'teams' ? (p.team === 1 ? a > b : b > a) : ranking(s.match)[0]?.id === p.id);
  addToRecord(p, practice, won);
}

// ---- Settings, how to play, your record --------------------------------------------------------
let page: PageId | null = null;
/** What should be playing now. In a match it stays under the sound of the game. */
let hearing: Tune | null = null;
function score() {
  if (hearing) { playTune(hearing, 1); return; }
  if (screenName === 'play') playTune('match', 0.45); else if (screenName === 'home' && !page) playTune('title', 0.85); else playTune('lobby', 0.65);
}
document.addEventListener('pointerdown', () => sound.unlockAudio(), { once: true }); // browsers stay silent until the first tap
function openPage(id: PageId | null) {
  hearing = null;
  page = id; $('page').hidden = !id;
  if (id) { trigger = false; put($('pagebody'), PAGES[id].html()); $('pagetitle').textContent = PAGES[id].title; $('page').scrollTop = 0; }
}
/** About where a phone is held, from the player's height. */
const eyeLevel = () => settings.tall * 0.0254 * 0.87;
function applySettings() {
  const b = document.body;
  sound.setVolume(settings.volume / 100); sound.setMusic(settings.music / 100); hushMusic(document.hidden || !settings.music);
  wounds.amount = settings.blood; document.body.dataset.blood = settings.blood; if (settings.blood === 'off') wounds.clear();
  view.steady = settings.soft;
  if (!view.real.on) view.tall = eyeLevel();
  if (view.battery !== settings.battery) { view.battery = settings.battery; view.resize(); }
  b.classList.toggle('lefty', settings.hand === 'left'); b.classList.toggle('bigbuttons', settings.buttons === 'large'); b.classList.toggle('soft', settings.soft);
  b.dataset.sight = settings.sight; b.dataset.sightsize = settings.sightSize;
}
$('page').addEventListener('input', (e) => { const el = e.target as HTMLInputElement; if (el.id === 'volume' || el.id === 'music') { set(el.id, el.value); applySettings(); } });
$('page').addEventListener('change', (e) => { if ((e.target as HTMLElement).id === 'volume') { sound.unlockAudio(); sound.gunshot('pistol'); } });

/** The weapon behind the glass. */
function showcase(step: number) {
  const id = WEAPON_ORDER[(WEAPON_ORDER.indexOf(view.shown) + step + WEAPON_ORDER.length) % WEAPON_ORDER.length], w = WEAPONS[id];
  view.shown = id; if (view.onHome) view.hold(id);
  const card = `<strong>${w.name}</strong><span>${w.kind}</span><span>${w.level > 1 ? `Unlocks at level ${w.level}` : 'Yours from the start'}</span>`;
  put($('gunname'), card);
  if (step) { $('gunname').dataset.html = ''; put($('gunname'), card.replace(w.kind, 'Loading')); view.load(id).then(() => { if (view.shown === id) put($('gunname'), card); }, () => { if (view.shown === id) toast('That weapon did not load. Check your internet connection.'); }); }
}
/** Browsers that can install the game say so here. */
let installer: (Event & { prompt(): Promise<void> }) | null = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e as typeof installer; $('install').hidden = false; });
addEventListener('appinstalled', () => { installer = null; $('install').hidden = true; });

// ---- Practice: drones play by the same rules as people ---------------------------------------
interface Drone { home: Vec; up: number; far: number; phase: number; speed: number; shootAt: number; hidden: number; moved: number; room: number; gone: boolean; backAt: number; puffAt: number }
const drones = new Map<string, Drone>();
function startPractice() {
  drones.clear(); view.clearDrones();
  const base = motion.heading, lead = wantsFilm() ? DROP.long * 1000 : 3200;
  // Practice puts the marked spot just ahead of you, so you can play without walking.
  zoneSpot = along(motion.yaw, 1).map((v, i) => v + motion.pos[i]) as Vec; view.clearCrates();
  maker.reset(); ground.ok = view.real.on ? roomy : undefined;
  session!.direct((m, now) => {
    m.minutes = 5; m.real = settings.rules === 'realistic'; m.still = true; m.goal = settings.game; m.radius = 4; m.loot = true; m.theme = settings.theme; m.area = view.real.on ? 3.4 : 7; m.sized = false; m.walls = []; m.useWalls = false;
    m.players[session!.me].team = 1;
    for (let i = 0; i < 4; i++) {
      const id = `drone${i}`;
      join(m, id, `Drone ${i + 1}`);
      m.players[id].team = 2;
      drones.set(id, { home: along(base + (i - 1.5) * 0.55, view.real.on ? 2.6 + i * 0.5 : 4 + i * 2).map((v, k) => v + motion.pos[k]) as Vec, up: 1.45 + i * 0.25, far: view.real.on ? 3.4 + i * 0.4 : 4.6 + i * 2, hidden: 0, moved: now, room: 99, gone: false, backAt: 0, puffAt: 0, phase: i * 2, speed: 0.12 + i * 0.05, shootAt: now + lead + 6000 + i * 1500 });
      view.addDrone(id, i % 2 ? 'fighter' : 'walker');
    }
    return start(m, now, lead);
  });
  session!.field!.unmark();
  for (const id of [session!.me, ...drones.keys()]) session!.field!.mark(id, zoneSpot);
}
function runDrones() {
  const s = session!, now = s.now(), t = now / 1000;
  for (const [id, d] of drones) {
    const p = s.match.players[id], v = view.drones.get(id);
    if (!v) continue;
    const dt = Math.min(0.1, (now - d.moved) / 1000), wave = t * d.speed * 2 + d.phase; d.moved = now;
    const behind = (view.behindReal(v.pos) ?? false) || view.smoked([v.pos.x, -v.pos.z]); d.hidden = behind ? d.hidden + dt : 0;
    if (s.match.goal === 'zone') d.home = along(d.phase * 1.6 + Math.sin(wave) * 0.55, 5.2 + d.phase * 0.3 + 2.8 * Math.sin(t * 0.35 + d.phase)).map((n, k) => n + zoneSpot[k]) as Vec; // in and out of the zone
    else { // hangs around in the real place: comes after you when you walk off, backs away when you crowd it
      const away: Vec = [d.home[0] - motion.pos[0], d.home[1] - motion.pos[1]], far = len(away) || 0.1, go = far > d.far + 0.6 || (d.hidden > 1.5 && far > 1.9) ? -1.3 : far < 1.7 ? 1 : 0;
      d.home = [d.home[0] + (away[0] / far) * go * dt, d.home[1] + (away[1] / far) * go * dt];
    }
    const sway = view.real.on ? 0.55 : 0.9;
    // Comes back by flying in from above, not by popping up.
    const out = !!p?.outUntil; if (d.gone && !out) d.backAt = now; d.gone = out;
    const down = d.backAt ? Math.max(0, 1 - (now - d.backAt) / 1600) : 0;
    v.pos.copy(view.place(d.home[0] - motion.pos[0] + Math.sin(wave) * sway, d.home[1] - motion.pos[1] + Math.cos(wave * 0.7) * sway * 0.6, d.up - view.tall + Math.sin(wave * 1.5) * 0.18 + down * down * 5));
    // Keeps this side of real walls. Something right in front of you still hides it, so people and furniture work as cover.
    const room = view.roomTo(v.pos), far = v.pos.length(); if (room !== null && room > 1.6) d.room += (room - 0.45 - d.room) * Math.min(1, dt * (room - 0.45 < d.room ? 14 : 0.8));
    if (d.room < far) v.pos.multiplyScalar(Math.max(1.2, d.room) / far);
    v.obj.visible = !out;
    const sick = p ? Math.max(0, 1 - p.health / 70) : 0;
    if (out || s.match.phase !== 'live' || waiting()) sound.hushHum(id); else { sound.hum(id, v.pos.length(), sideOf([v.pos.x, -v.pos.z]), sick); if (sick > 0.1 && now > d.puffAt) { d.puffAt = now + 260 - sick * 170; view.smoulder(id, sick); } }
    s.field?.report(id, { t: 'where', run: 0, walked: 0, fine: true, home: null, pos: [v.pos.x + motion.pos[0], -v.pos.z + motion.pos[1]], acc: 1, sees: [] }, now);
    s.field?.sight(s.me, id, Math.atan2(-v.pos.x, -v.pos.z), Math.hypot(v.pos.x, v.pos.z), now);
    if (s.match.phase !== 'live' || !p || p.outUntil || now < d.shootAt) continue;
    d.shootAt = now + (4000 + Math.random() * 3500) * DRONES[settings.drones].wait;
    if (shopOpen || page || me()?.outUntil) continue;
    const hidden = behind || (view.real.hasDepth && scan3d.blocked([...motion.pos, view.tall], [motion.pos[0] + v.pos.x, motion.pos[1] - v.pos.z, v.pos.y + view.tall])), hit = !hidden && Math.random() < DRONES[settings.drones].hit; // real furniture is real cover
    view.beam(v.pos, hit);
    s.direct((m, n) => {
      m.players[id].guns.pistol!.mag = 5; // drones never run dry
      return droneShot(m, id, hit, n);
    });
  }
}
const SCATTER: Zone[] = ['arm', 'leg', 'gut', 'hand', 'foot', 'chest'];
const droneShot = (m: Session['match'], id: string, hit: boolean, n: number): GameEvent[] =>
  act(m, id, { t: 'fire', weapon: 'pistol', pellets: hit ? [{ targetId: session!.me, zone: SCATTER[Math.floor(Math.random() * SCATTER.length)], metres: 14 }] : [] }, n);

// ---- The zone, and getting teammates up ----------------------------------------------------------
let zoneSpot: Vec = [0, 0]; // by this phone's own count
/** Marks the shared spot. Everyone aims at the same thing while they do it, so all phones agree on directions too. */
function placeZone(fresh = false) {
  const s = session; if (!s) return;
  const m = s.match, lobbyNow = m.phase === 'lobby', first = s.host && lobbyNow && (fresh || m.facing === null);
  if (lobbyNow) motion.aim(first ? motion.yaw : m.facing ?? motion.yaw);
  zoneSpot = [...motion.pos] as Vec; sentWhere = 0; tellWhere(performance.now());
  s.send({ t: 'place', ...(first ? { yaw: motion.yaw, fresh } : {}) }); if (s.host && lobbyNow) maker.marked(m.facing, fresh); buzz(40); sound.chime(true); toast(lobbyNow ? 'Lined up' : 'Spot marked');
}
/** The marked room, measured from where you stand. */
function roomHere() {
  const s = session, m = s?.match, on = !!m && !practice && !!me()?.placed;
  return { walls: on && m!.walls.length ? shifted(m!.walls, [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]]) : [], ceiling: m?.indoor && !practice ? CEILING : 0 };
}

// ---- Setting up the room ------------------------------------------------------------------------
let step: Step | null = null, lowCover = false, testAt = 0;
function openSetup(to: Step | null) { step = to; guess = null; view.showArc(null); if (!to) { view.fx.clear(); view.clearGrenades(); } if (session) { refresh(); $('setupbody').scrollTop = 0; } }
/** The spot on the floor under the crosshair, from the shared spot. Null when aiming too high to tell. */
function pointedAt(): Vec | null {
  if (motion.pitch > -0.11) return null;
  const far = view.tall / Math.tan(-motion.pitch), to = along(motion.yaw, far);
  return far > 12 ? null : [motion.pos[0] - zoneSpot[0] + to[0], motion.pos[1] - zoneSpot[1] + to[1]];
}
/** Every frame: walls standing in the camera picture, the pin you are pointing with, the test throw. */
function aimSetup(s: Session) {
  const m = s.match, placed = !!me()?.placed, marking = step === 'walls' && placed && !scan && !guess, at = marking ? pointedAt() : null, real = (p: Vec): Vec => [p[0] + zoneSpot[0], p[1] + zoneSpot[1]];
  if (step === 'items' && placed) { const at = pointedAt(); view.preview(at && real(at), null, undefined, m.indoor); }
  view.setWalls(!placed ? [] : guess ?? m.walls, zoneSpot, m.indoor, true);
  if (step !== 'items') view.preview(at && real(at), marking && m.corner ? real(m.corner) : null, lowCover ? LOW : undefined, m.indoor);
  view.showArc(step === 'test' && placed && !testAt && !scan ? fly('frag', motion.yaw, launchNow(), roomHere()) : null);
}
function drawSetup(s: Session) {
  if (!step) return;
  const m = s.match, placed = !!me()?.placed;
  if (!s.host) step = 'spot';
  put($('setuphead'), setupHead(m, step, s.host, ground.plan.length > 0));
  const h: Here = { host: s.host, me: s.me, placed, at: (step === 'walls' || step === 'items') && placed ? pointedAt() : null, you: [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]], yaw: motion.yaw, low: lowCover, tall: settings.tall, ar: view.real.on, sees: view.real.hasDepth, guess, things: ground.plan, kind: maker.kind, loaded: maker.loaded, esc };
  put($('setupbody'), setupBody(m, step, h));
  const live = document.getElementById('setuplive');
  if (live && step === 'items') { put(live, itemsLive(m, h)); $('setupbody').querySelector<HTMLButtonElement>('[data-act="put:aim"]')!.disabled = !h.at; }
  else if (live) { put(live, wallsLive(m, h)); const add = $('setupbody').querySelector<HTMLButtonElement>('[data-act="wall:corner"]'); if (add) add.disabled = !h.at; }
  $('reticle').hidden = !lined(s) && (!!guess || step === 'people' || (step === 'spot' && placed));
}
/** Is this phone being lined up with another right now? */
const lined = (s: Session) => s.match.phase === 'lobby' && !!s.match.lining && (s.host || s.match.lining.id === s.me);
// ---- Learning the real room -----------------------------------------------------------------------
const scan3d = new RoomScan();
let learnt = 0, reckoned = 0, guess: Wall[] | null = null; // walls the phone found, waiting for a yes
function learn(now: number) {
  const r = view.real; if (!r.hasDepth || !r.tracked || now - learnt < 140) return;
  learnt = now;
  const pts: Spot[] = [], nudge = Math.random() * 0.05; for (let y = 0; y < 18; y++) for (let x = 0; x < 11; x++) { const p = r.pointAt(0.04 + x * 0.09 + nudge * 0.3, 0.04 + y * 0.052 + nudge * 0.3); if (p) { const q = view.toSite(p); pts.push([q.x, -q.z, q.y]); } }
  scan3d.add([...motion.pos, view.tall], pts);
  if (guess && now - reckoned > 900) { reckoned = now; guess = wallsSeen(); }
  const s = session;
  if (s && practice && s.match.phase === 'live' && now - reckoned > 4000) { reckoned = now; const w = wallsSeen(); s.match.walls = w; s.match.useWalls = w.length > 0; for (const c of s.match.crates) if (!c.openAt && !c.landAt && !roomy(c.at)) { const to = placeCrate({ walls: w, r: reachOf(w, s.match.area), taken: s.match.crates.map((x) => x.at), ok: roomy }); if (to) c.at = to; } } // practice grenades bounce off the real walls by themselves
}
/** Practice: is this a clear bit of floor that the phone can see a way to? */
const roomy = (p: Vec) => { const at: Vec = [p[0] + zoneSpot[0], p[1] + zoneSpot[1]]; return scan3d.clearAt(at) && !scan3d.blocked([...motion.pos, view.tall], [...at, 0.35]); };
const wallsSeen = () => shifted(scan3d.walls(), zoneSpot);
function findWalls(what: string) {
  if (what === 'use' && guess?.length) { session?.send({ t: 'wall', do: 'set', walls: guess }); toast(`${guess.length} walls added`); buzz(40); }
  guess = what === 'start' ? wallsSeen() : null; refresh();
}

function testThrow() {
  if (testAt) return;
  const path = fly('frag', motion.yaw, launchNow(), roomHere()), mark = (testAt = performance.now());
  view.addGrenade(-1, 'frag', [0, 0], path, motion.pos); sound.pinSound(); buzz(30);
  setTimeout(() => { if (testAt !== mark) return; testAt = 0; if (screenName !== 'setup') return; const at = view.grenades.get(-1)?.where, d = view.explode(-1); if (d !== null) { sound.explosion(d, at ? sideOf(at) : 0); buzz(200); } }, path.boom * 1000);
}
const TINT = { free: 0xf2f8fa, 1: 0xff6a13, 2: 0x7fb4d8 };
/** Your own side is orange when everyone is for themselves; in teams, the team's colour. */
const tintOf = (side: string, p: Player, teams: boolean) => (!side ? TINT.free : teams ? TINT[side as '1' | '2'] : side === teamOf(p) ? TINT[1] : TINT[2]);
function drawGoal(s: Session, p: Player) {
  const m = s.match, z = m.zone, on = m.goal === 'zone', box = $('goal');
  box.hidden = !on; box.classList.remove('bad'); $('herezone').hidden = !needsSpot(m) || p.placed || m.still; put($('herezone'), `I am standing on the ${on ? 'zone’s spot' : 'host’s spot'}`);
  view.setWalls(m.useWalls && p.placed ? m.walls : [], zoneSpot, m.indoor);
  if (p.placed) drawRing(s);
  if (!on || !p.placed) { view.dropPost('zone'); if (on) { put(box.children[0] as HTMLElement, 'Go back to the zone'); put(box.children[1] as HTMLElement, 'Your phone lost its place'); } return; }
  const mine = teamOf(p), teams = m.mode === 'teams', dx = zoneSpot[0] - motion.pos[0], dy = zoneSpot[1] - motion.pos[1], far = Math.hypot(dx, dy), side = z.holder;
  view.setPost('zone', zoneSpot, m.radius, z.fought ? 0xff4b3a : tintOf(side, p, teams), p.inZone);
  const state = z.fought ? 'Enemies in the zone' : z.taking === mine ? 'Taking the zone' : z.taking ? 'They are taking the zone' : side === mine ? (p.inZone ? 'Holding the zone' : 'Your zone. Stand in it to score') : side ? (teams ? 'They hold the zone' : `${esc(m.players[side]?.name ?? 'Drones')} holds the zone`) : 'Take the zone';
  put(box.children[0] as HTMLElement, state);
  const turn = Math.round(((motion.yaw - Math.atan2(-dx, dy)) * 180) / Math.PI);
  put(box.children[1] as HTMLElement, p.inZone ? 'You are inside' : `<svg viewBox="0 0 24 24" style="transform:rotate(${turn}deg)"><path d="M12 2 20 21 12 16 4 21Z"/></svg>${Math.max(1, Math.round(far - m.radius))} m`);
  (box.children[2] as HTMLElement).style.transform = `scaleX(${z.taking ? Math.min(1, z.progress) : 0})`;
}
// ---- Crates, map and compass ----------------------------------------------------------------------
let land: Land | null = null, mapOpen = false, looting = 0; // looting: the open crate you are looking into
const foes: { at: Vec; seen: number }[] = [];
function seenNow(s: Session): Seen {
  const m = s.match, walls = m.useWalls ? m.walls : [], now = performance.now(), p = me();
  const spot = (q: Player) => m.spots[q.id], here = (q: Player): Vec => [spot(q)[0], spot(q)[1]], others = Object.values(m.players).filter((q) => q.id !== s.me && spot(q) && !q.dead);
  return {
    walls, land: m.indoor ? null : land, theme: m.theme, reach: maker.on ? maker.reach() : Math.max(playReach(m), m.ring?.from.r ?? 0), ...(m.sized && !m.ring ? { edge: m.area } : {}), ...(maker.on ? { make: maker.seen() } : {}), crates: hasLoot(m) ? m.crates : [], ring: m.ring, zone: m.goal === 'zone' ? m.radius : null, now: s.now(),
    you: [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]], yaw: motion.yaw,
    mates: p && m.mode === 'teams' ? others.filter((q) => q.team === p.team).map((q) => ({ at: here(q), name: q.name })) : [],
    pings: pings.map((q) => ({ at: q.at, kind: q.kind })),
    foes: [...foes.filter((f) => now - f.seen < 3000).map((f) => ({ at: f.at, age: now - f.seen })), ...(p && powered(p, 'radar', s.now()) ? others.filter((q) => areEnemies(p, q) && !q.outUntil).map((q) => ({ at: here(q), age: 0 })) : [])],
  };
}
const maker = createMaker({
  match: () => session?.match ?? null, direct: (f) => session?.direct(f), canvas: $<HTMLCanvasElement>('bigmap'), panel: $('makepanel'), land: () => land, you: () => [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]],
  canLoad: () => !!motion.gps && !!me()?.placed, redraw: () => { if (session && mapOpen) full($<HTMLCanvasElement>('bigmap'), seenNow(session)); }, toast, buzz, put, esc,
});
/** Opens the map for changing it. Host only, before the match. */
function makeMap() { const s = session; if (!s?.host || s.match.phase !== 'lobby') return; openSetup(null); $('map').classList.add('making'); openMap(true); maker.open(true); }
function openMap(on: boolean) { if (!on && maker.on) { maker.open(false); if (session) refresh(); } $('map').classList.toggle('making', on && $('map').classList.contains('making')); mapOpen = on; $('map').hidden = !on; if (on) { openShop(false); openBag(false); look(0); } if (on && session) drawMap(session); }
function drawMap(s: Session) {
  if (maker.on) { maker.draw(); return; }
  const m = s.match, v = seenNow(s); full($<HTMLCanvasElement>('bigmap'), v);
  put($('mapfoot'), `${s.host && m.phase === 'lobby' ? `<div class="pick" role="group" aria-label="Look of the map">${Object.entries(THEMES).map(([id, t]) => `<button data-act="theme:${id}" aria-pressed="${id === m.theme}">${t.name}</button>`).join('')}</div>` : ''}<p>${v.land ? 'Map data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>' : m.walls.length ? 'Your rooms, from the walls you marked' : 'Mark your walls or load the place to see more here'}</p>`);
}
let asking = false;
async function loadPlace() {
  const s = session, g = motion.gps; if (!s || !g || asking) return;
  asking = true; toast('Asking OpenStreetMap what is around here');
  const lat = g.home[0] + zoneSpot[1] / 111320, lon = g.home[1] + zoneSpot[0] / (111320 * Math.cos((g.home[0] * Math.PI) / 180));
  try {
    const l = await fetchLand(lat, lon); if (session !== s) return;
    s.direct(() => [{ t: 'land', land: l }]); toast(l.homes.length || l.roads.length ? `Found ${l.homes.length} buildings and ${l.roads.length} roads` : 'Nothing is mapped here yet, so the map stays plain');
  } catch { toast('OpenStreetMap did not answer. Try again in a minute'); } finally { asking = false; refresh(); }
}
/** The crate within reach, nearest first. Rough phones also have to point at it. */
function crateNear(s: Session, p: Player): Crate | null {
  const m = s.match, me = m.spots[s.me], fine = me && me[2] < 1, reach = fine ? LOOT.reach : m.still ? 60 : LOOT.rough;
  let best: Crate | null = null, far = reach;
  if (p.outUntil || !hasLoot(m)) return null;
  for (const c of m.crates) {
    if (c.emptyAt || c.landAt > s.now()) continue;
    const v: Vec = [c.at[0] + zoneSpot[0] - motion.pos[0], c.at[1] + zoneSpot[1] - motion.pos[1]], d = len(v), off = Math.abs(Math.atan2(Math.sin(Math.atan2(-v[0], v[1]) - motion.yaw), Math.cos(Math.atan2(-v[0], v[1]) - motion.yaw)));
    if (d < far && (fine || off < 0.3)) { far = d; best = c; }
  }
  return best;
}
function look(id: number) { if (looting === id) return; looting = id; if (id) { openBag(false); openShop(false); trigger = false; } $('loot').hidden = !id; document.body.classList.toggle('looting', !!id); }
const itemName = (it: BuyId): [string, string] => {
  const [kind, id] = it.split(':'), w = WEAPONS[id as WeaponId];
  return kind === 'gun' ? [w.name, me()?.guns[w.id] ? `${w.crate} rounds from it` : w.kind] : kind === 'ammo' ? [`${w.crate} rounds`, w.name] : kind === 'armor' ? [ARMOR[id as 'light'].name, `${ARMOR[id as 'light'].amount} armor`] : kind === 'throw' ? [THROWN[id as Kind].short, 'For your belt'] : kind === 'part' ? [PARTS[id as 'rag'].name, 'For a molotov'] : kind === 'mod' ? [MODS[id as ModId].name, MODS[id as ModId].blurb] : kind === 'power' ? [POWERS[id as 'radar'].name, POWERS[id as 'radar'].blurb] : [BANDAGE.name, 'Stops bleeding'];
};
function drawLoot(s: Session, p: Player) {
  const m = s.match, near = crateNear(s, p), b = $('cratebtn');
  if (looting && near?.id !== looting) { // the nearest one changed, or you walked off
    const c = m.crates.find((x) => x.id === looting); if (!c || c.emptyAt || !near || p.outUntil) look(0);
  }
  b.hidden = !near || !!looting; if (near) { b.textContent = near.pile ? 'See what’s here' : near.openAt ? 'Look inside' : near.drop ? 'Open the supply crate' : 'Open the crate'; b.dataset.act = `crate:${near.id}`; }
  const c = looting ? m.crates.find((x) => x.id === looting) : null; if (!c?.openAt) return;
  const left = carryLimit(p) - loadOf(p);
  put($('loot'), `<header><b>${c.pile ? 'On the ground' : c.drop ? 'Supply crate' : c.by && m.players[c.by]?.dead && m.goal === 'last' && c.items.length ? `${esc(m.players[c.by].name)}’s gear` : 'Crate'}</b><span>${left < 0.05 ? 'You can carry nothing more' : `Room for ${left.toFixed(1)} kg`}</span><button data-act="crateclose">Close</button></header><div>${c.items.map((it) => { const [name, info] = itemName(it), rounds = c.left?.[it], why = cantTake(p, it, s.now(), rounds), swap = why ? swapFor(p, it, s.now(), rounds) : null, says = rounds && !why ? `${rounds.mag + rounds.reserve} rounds` : info; return `<button class="gear${swap ? ' trade' : ''}" data-act="take:${it}${swap ? `|${swap}` : ''}" ${why && !swap ? 'disabled' : ''}>${picOf(it)}<b>${name}</b><small>${swap ? `Swap for your ${itemName(swap)[0]}` : why ?? says}</small></button>`; }).join('')}</div>`);
}
function drawRing(s: Session) {
  const g = s.match.ring, box = $('goal'); if (!g) return;
  const you: Vec = [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]], out = len([you[0] - g.at[0], you[1] - g.at[1]]) - g.r, to: Vec = [g.to.at[0] - you[0], g.to.at[1] - you[1]], safe = len(to) <= g.to.r, now = s.now(), wait = Math.ceil((now < g.moveAt ? g.moveAt : g.endAt) / 1000 - now / 1000);
  box.hidden = false; const hurts = out > 0.15 && !me()?.outUntil; box.classList.toggle('bad', hurts);
  const turn = Math.round(((motion.yaw - Math.atan2(-to[0], to[1])) * 180) / Math.PI);
  put(box.children[0] as HTMLElement, hurts ? 'Get inside the circle' : now < g.moveAt ? `Circle closes in ${wait} s` : now < g.endAt ? `Closing, ${wait} s` : 'Final circle');
  put(box.children[1] as HTMLElement, safe ? 'You are in the next one' : `<svg viewBox="0 0 24 24" style="transform:rotate(${turn}deg)"><path d="M12 2 20 21 12 16 4 21Z"/></svg>${Math.max(1, Math.round(len(to) - g.to.r))} m`);
  (box.children[2] as HTMLElement).style.transform = 'scaleX(0)'; $('hurt').classList.toggle('bleeding', hurts || (me()?.bleed ?? 0) > 0);
}
let strayed = 0;
/** Tells you when you walk out of a play area the host sized. Rough phones get more slack. */
function stray(s: Session) {
  const m = s.match, at = m.spots[s.me], now = performance.now(); if (!m.sized || m.ring || m.still || !at || me()?.dead || now - strayed < 5000) return;
  if (len([at[0], at[1]]) > m.area + (at[2] < 1 ? 0.6 : 4)) { strayed = now; notice('You left the play area. Turn back', 2600); sound.dangerBeep(); buzz([60, 40, 60]); }
}
function drawNav(s: Session, p: Player) {
  const on = p.placed || s.match.still; $('minimap').hidden = $('compass').hidden = !on; if (!on) return;
  const v = seenNow(s); mini($<HTMLCanvasElement>('minicanvas'), v); compass($<HTMLCanvasElement>('compass'), v, !s.match.still && !s.match.indoor); if (mapOpen) drawMap(s);
}

// ---- Who is that? Clothes, and where each lined-up phone says it is ----------------------------
const middle = (b: Body) => { const t = shapeOf(b)!.torso; return { x: (t[0].x + t[2].x) / 2, y: (t[0].y + t[2].y) / 2 }; };
/** Which way somebody in the picture is. */
const bearing = (b: Body) => motion.yaw - Math.atan2(middle(b).x - camera.width / 2, camera.focal);
/** How far away they are. Phones that measure distance do it better than guessing from size. */
function farTo(b: Body) {
  const guess = metresAway(b, camera.focal), at = middle(b), d = view.real.depthAt(at.x / (camera.width || 1), at.y / (camera.height || 1));
  return d !== null && d > guess * 0.5 && d < guess * 1.8 ? d : guess;
}
function who(b: Body, others: Player[]) {
  const s = session!, mine = me()?.placed ? s.match.spots[s.me] : undefined, seen = along(bearing(b), farTo(b));
  const here: Vec = [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]];
  return identify(b.look, others.map((p) => { const at = mine && s.match.spots[p.id]; return { id: p.id, look: p.look, off: at ? mismatch(seen, [at[0] - here[0], at[1] - here[1]], at[2] + mine[2]) : undefined }; }), others.length > 1);
}
/** Lined-up phones with real AR tell each other apart by position alone. */
const exact = (s: Session) => Object.values(s.match.players).every((p) => (s.match.spots[p.id]?.[2] ?? 9) < 1);

/** People this camera can see now, for finding a teammate on the ground. */
function inView() {
  const s = session!, others = Object.values(s.match.players).filter((p) => p.id !== s.me && p.online), out: { id: string; metres: number }[] = [];
  if (!practice) for (const b of camera.bodies(600)) { const id = who(b, others); if (id) out.push({ id, metres: farTo(b) }); }
  return out;
}
let holdingRevive = false, toldRevive = 0;
function reviving(on: boolean) {
  if (on === holdingRevive) return;
  holdingRevive = on; toldRevive = 0;
  if (on) { trigger = false; view.aiming = false; openBag(false); } else session?.send({ t: 'revive', on: false });
}
const reviveButton = $<HTMLButtonElement>('revive');
reviveButton.addEventListener('pointerdown', (e) => { reviveButton.setPointerCapture(e.pointerId); reviving(true); });
for (const k of ['pointerup', 'pointercancel']) reviveButton.addEventListener(k, () => reviving(false));
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'e') reviving(false); });
function drawRevive(s: Session, p: Player) {
  const fallen = Object.values(s.match.players).filter((q) => q.id !== p.id && q.helpUntil && q.team === p.team), up = !p.outUntil && fallen.length > 0, now = performance.now();
  for (const id of view.postIds()) if (id !== 'zone' && !fallen.some((q) => q.id === id)) view.dropPost(id);
  reviveButton.hidden = !up; document.body.classList.toggle('canhelp', up);
  if (!up) { if (holdingRevive) reviving(false); return; }
  const working = p.busyUntil > 0 && p.busy === 'revive', q = working ? s.match.players[p.helping] : fallen[0], left = Math.max(0, Math.ceil((q.helpUntil - s.now()) / 1000));
  put(reviveButton.children[0] as HTMLElement, working ? `Getting ${esc(q.name)} up` : `Hold to revive ${esc(q.name)}<small>${left} s left</small>`);
  (reviveButton.children[1] as HTMLElement).style.transform = `scaleX(${working ? Math.min(1, 1 - (p.busyUntil - s.now()) / REVIVE.ms) : 0})`;
  // Keeps telling the host who is close, so walking away stops it.
  if (holdingRevive && now - toldRevive > 400) { if (!toldRevive && !working) sound.dressSound(); toldRevive = now; s.send({ t: 'revive', on: true, near: inView() }); }
}

// ---- Kill cam and watching ---------------------------------------------------------------------
const recorder = new Recorder(camera, $<HTMLCanvasElement>('view')), film = new Projector($('film').querySelector('canvas')!);
const sharing = (s: Session) => settings.film && s.match.film && !practice && s.match.phase === 'live';
function record(now: number) {
  const s = session, p = me();
  if (!s || !p || !sharing(s) || p.dead) return;
  const watched = Object.values(s.match.players).some((q) => q.watching === s.me);
  recorder.grab(now, watched ? (jpg) => s.show('', 'live', 0, 1, jpg) : undefined);
}
/** This phone knocked somebody out: send them how it looked from here. */
function sendReplay(to: string) {
  const s = session; if (!s || !sharing(s)) return;
  setTimeout(() => { if (session !== s) return; const all = recorder.recent(); all.forEach((jpg, n) => s.show(to, 'replay', n, all.length, jpg)); }, 350); // a beat more, to show the hit
}
let watchFrom = 0, fellSeen = 0;
function showPic(p: Pic) {
  const m = me(); if (!m || !m.outUntil || (p.kind === 'live' && p.from !== m.watching)) return;
  void film.take(p);
}
const watchable = (s: Session, p: Player) => Object.values(s.match.players).filter((q) => mayWatch(s.match, p, q));
function watch(step: number) {
  const s = session, p = me(); if (!s || !p?.dead) return;
  const all = watchable(s, p); if (!all.length) return;
  const i = all.findIndex((q) => q.id === p.watching), q = all[(Math.max(0, i) + (i < 0 ? 0 : step) + all.length) % all.length];
  film.stop(); watchFrom = performance.now(); s.send({ t: 'watch', id: q.id });
}
function drawFilm(s: Session, p: Player) {
  const now = performance.now(), box = $('film'), bar = $('watch'), eyes = $('eyes');
  if (!p.outUntil) { if (film.showing || film.lastLive) film.stop(); watchFrom = 0; }
  // Out of lives: the replay first, then other players.
  const spectating = p.dead && s.match.film && !practice && now - fellSeen > 6500 && watchable(s, p).length > 0;
  if (spectating && !p.watching && now - watchFrom > 1200) watch(0);
  const q = spectating ? s.match.players[p.watching] : undefined, fresh = !!q && now - film.lastLive < 2500;
  document.body.classList.toggle('watching', spectating); document.body.classList.toggle('replaying', !spectating && film.showing);
  box.hidden = spectating ? !fresh : !film.showing;
  bar.hidden = !spectating;
  if (!spectating && film.showing) put(box.children[1] as HTMLElement, `Through ${esc(s.match.players[film.who]?.name ?? 'their')}’s camera`);
  if (spectating) put(bar.children[1] as HTMLElement, q ? `<b>${esc(q.name)}</b>${q.helpUntil ? 'Down' : q.outUntil ? 'Out for a moment' : `${Math.ceil(q.health)} health, ${WEAPONS[q.held].name}`}${fresh || now - watchFrom < 3500 ? '' : '<br>No picture. They may not be sharing their camera'}` : 'Finding a player');
  const n = Object.values(s.match.players).filter((x) => x.watching === s.me).length;
  eyes.hidden = !n || !sharing(s); if (n) put(eyes, `${n} watching you`);
}

// ---- The start: a fall from the sky, or just the count --------------------------------------
const waiting = () => { const s = session; return !!s && s.match.phase === 'live' && s.now() < s.match.goAt; };
const wantsFilm = () => settings.drop && !matchMedia('(prefers-reduced-motion: reduce)').matches;
let drop: { film: DropIn | null; hush: () => void; count: number; gun: boolean; turned: number; warm: boolean } | null = null, frames = 0;
const AIMS = { tags: 'Most points wins', zone: 'Hold the zone', last: 'Last one standing' };
function endFilm() { if (!drop) return; $('drop').classList.remove('dark'); drop.hush(); drop.film?.close(); drop.film = null; }
function endDrop() { endFilm(); drop = null; $('drop').hidden = true; document.body.classList.remove('dropping'); }
/** In practice it starts straight away. In a match the others are still falling, so you wait for the count. */
function skipDrop(s: Session) {
  if (practice) { s.direct((m, now) => { const early = Math.max(0, m.goAt - now); m.goAt = now; m.endsAt -= early; for (const d of drones.values()) d.shootAt -= early; }); return; }
  endFilm(); $('dropsay').style.opacity = $('dropfeet').style.opacity = '0'; $('drop').querySelector('button')!.hidden = true;
}
/** Where the phone points, measured from true north like the map. */
function phoneNow(): Now {
  const look = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), view.north).multiply(view.look), d = new THREE.Vector3(0, 0, -1).applyQuaternion(look);
  if (drop && Math.hypot(d.x, d.z) > 0.35) drop.turned = Math.atan2(-d.x, -d.z); // pointing at the floor gives no direction, so keep the last one
  return { look, heading: drop?.turned ?? 0, fov: THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / camera.screenFocal)) };
}
function runDrop() {
  const s = session; if (!waiting()) { if (drop) { const live = s?.match.phase === 'live'; view.showGun = screenName === 'play' || screenName === 'home'; endDrop(); if (live) { sound.countSound(true); buzz(120); notice(practice ? 'Tap anywhere to shoot' : 'Go'); } } return; }
  const m = s!.match, left = (m.goAt - s!.now()) / 1000;
  if (!drop) {
    drop = { film: null, hush: () => {}, count: 0, gun: false, turned: motion.yaw, warm: false }; const mine = drop; void view.warm().then(() => { mine.warm = true; }); const here = me()?.placed || m.still ? ([motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]] as Vec) : ([0, 0] as Vec);
    document.body.classList.add('dropping'); $('drop').hidden = false; for (const id of ['dropsay', 'dropfeet']) $(id).style.opacity = '1';
    if (wantsFilm() && left > 6) try { const f = new DropIn({ theme: m.theme, land, to: len(here) < 100 ? here : [0, 0], tall: view.tall, heading: phoneNow().heading, light: settings.battery }); drop.film = f; $('drop').prepend(f.canvas); drop.hush = sound.dropSound((m.goAt - s!.now()) / 1000, DROP); } catch (e) { console.warn('drop', e); } // no room for a second picture: just count
    $('drop').classList.toggle('dark', !!drop.film); put($('dropsay'), `<strong>${themeOf(m.theme).name}</strong><span>${practice ? 'Practice. ' : m.mode === 'teams' ? 'Teams. ' : ''}${AIMS[m.goal]}.${drop.film ? " Stand still until you land." : ""}</span>`); $('dropfeet').textContent = ''; const b = $('drop').querySelector('button')!; b.hidden = !drop.film; return;
  }
  const f = drop.film; if (f) { f.frame(left, phoneNow()); if (f.shown >= 1) $('drop').classList.remove('dark'); $('dropfeet').textContent = left > DROP.land ? `${(Math.round((heightAt(left) * 3.281) / 10) * 10).toLocaleString('en-US')} ft` : ''; if (left < DROP.cloudEnd) $('dropsay').style.opacity = '0'; if (left < DROP.land) $('drop').querySelector('button')!.hidden = true; if (left < DROP.clear) endFilm(); }
  const n = Math.ceil(left), out = left < 1.1; view.showGun = out; if (out && !drop.gun) { drop.gun = true; view.hold(held); }
  if (n <= 3 && n !== drop.count) { drop.count = n; const c = $('dropcount'); c.textContent = String(n); c.classList.remove('beat'); void c.offsetWidth; c.classList.add('beat'); sound.countSound(false); buzz(25); } else if (n > 3) $('dropcount').textContent = '';
}

// ---- Shooting --------------------------------------------------------------------------------
let lastAim: { x: number; y: number }[] = [];
/** The numbers of the gun in your hands, with what is fitted to it. */
const gunNow = () => tuned(held, me()?.guns[held]?.on);
function tryFire() {
  const p = me(), s = session, now = performance.now();
  if (waiting()) { trigger = false; return; }
  if (!p || !s || s.match.phase !== 'live' || p.outUntil || shopOpen || page || isLow() || holdingRevive || now < nextShot) return;
  const w = gunNow();
  if (!w.auto) trigger = false;
  if (reloading || p.busyUntil) return;
  if (mag <= 0) { trigger = false; sound.dryFire(); if ((p.guns[held]?.reserve ?? 0) > 0) reload(); else notice('Out of ammo. Buy more in the shop.', 1500); return; }
  nextShot = now + 60000 / w.rpm;
  mag--; magHoldUntil = now + 500;
  const shots = view.shotOffsets(held);
  lastAim = [];
  const found = shots.map(findTarget), pellets = found.filter((x): x is Pellet => !!x), heavy = Math.min(1, w.damage / 90);
  s.send({ t: 'fire', weapon: held, pellets, yaw: motion.yaw, pitch: motion.pitch });
  shots.forEach((o, i) => {
    const hit = found[i], metres = hit?.metres ?? (i < 6 ? view.strike(o, heavy) : 45);
    if (i < 4) view.ownTracer(o, metres);
    if (hit && !practice && i < 3 && settings.blood !== 'off') view.mist(o, hit.metres);
  });
  view.fire(); sound.gunshot(held, false, 0, 0, p.guns[held]?.on?.includes('quiet')); sound.shellDrop(held, held === 'sniper' ? 0.57 : held === 'shotgun' ? 0.38 : 0); buzz(Math.min(60, 12 + w.damage * w.pellets * 0.35));
  drawAmmo();
}

/** Why shots found nobody, for the results page. */
const missed = { nobody: 0, wide: 0, stranger: 0 };
function findTarget(o: { x: number; y: number }): Pellet | null {
  const f = camera.screenFocal, sx = innerWidth / 2 + Math.tan(o.x) * f, sy = innerHeight / 2 - Math.tan(o.y) * f;
  lastAim.push({ x: sx, y: sy });
  if (practice) {
    const d = view.droneAt(o);
    if (d) { view.hitSparks(d.point); view.knock(d.id, d.point.clone().normalize(), Math.min(5, 1 + WEAPONS[held].damage / 22)); }
    return d && { targetId: d.id, zone: d.zone, metres: d.metres };
  }
  const others = Object.values(session!.match.players).filter((p) => p.id !== session!.me && p.online);
  const at = camera.toCamera(sx, sy), seen = camera.bodies(); let stranger = false;
  for (const test of [zoneAt, graze]) for (const b of seen) {
    const zone = test(b, at.x, at.y);
    if (!zone) continue;
    const id = who(b, others);
    if (id) return { targetId: id, zone, metres: farTo(b) };
    stranger = true;
  }
  missed[stranger ? 'stranger' : seen.length ? 'wide' : 'nobody']++;
  return null;
}

function reload() {
  const p = me();
  if (!p || reloading || p.busyUntil || p.outUntil || mag >= gunNow().mag || !(p.guns[held]?.reserve)) return;
  session!.send({ t: 'reload' });
}
// ---- Ducking: getting low takes the edge off a blast ---------------------------------------------
let wantLow = false, wentLow = 0;
const isLow = () => wantLow || (me()?.downAt ?? 0) > 0;
function duck(on: boolean) {
  const p = me(), now = performance.now();
  if (on === wantLow) return;
  if (on) {
    if (!p || !session || p.outUntil || shopOpen || session.match.phase !== 'live') return;
    if (session.now() - p.upAt < DUCK.restMs) { notice('Catch your breath first', 900); return; }
    trigger = false; view.aiming = false; letGo(false); wentLow = now;
  }
  wantLow = on; view.low = on && !crouched; /* really crouching already lowers the picture */ document.body.classList.toggle('ducked', on); $('duck').setAttribute('aria-pressed', String(on));
  session?.send({ t: 'duck', on }); sound.duckSound(on); if (on) buzz(20);
}
const duckButton = $<HTMLButtonElement>('duck');
duckButton.addEventListener('pointerdown', (e) => { if (settings.duck === 'tap') duck(!wantLow); else { duckButton.setPointerCapture(e.pointerId); duck(true); } });
for (const k of ['pointerup', 'pointercancel']) duckButton.addEventListener(k, () => { if (settings.duck === 'hold') duck(false); });
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'c' && settings.duck === 'hold') duck(false); });

/** Real AR knows how high the phone is, so getting down for real counts as ducking. */
let standing = 0, crouched = false;
function crouch() {
  if (!view.real.on || !view.real.floorFound) { crouched = false; return; }
  standing = Math.max(standing * 0.99995, Math.min(2.1, view.tall));
  const low = view.tall < standing * (crouched ? 0.8 : 0.7); if (low === crouched) return;
  crouched = low; duck(low);
}

// ---- Team radio ---------------------------------------------------------------------------------
const radio = new Radio(() => { const r = $('radio'); r.setAttribute('aria-pressed', String(radio.state === 'talking')); r.textContent = radio.state === 'talking' ? 'Talking' : radio.state === 'waiting' ? 'Wait' : 'Radio'; onAir(); }, toast);
function onAir() { const all = radio.heard.map((id) => session?.match.players[id]?.name).filter((n): n is string => !!n); $('onair').hidden = !all.length; put($('onair'), all.map(esc).join(', ')); }
const canTalk = () => { const p = me(); return !!p && !p.dead && settings.radio && !practice && session!.match.mode === 'teams' && session!.match.phase === 'live'; };
function talk(on: boolean) { if (!on) { radio.release(); return; } if (!canTalk()) return; sound.unlockAudio(); const s = session!; void radio.press((b) => { if (session === s) s.speak(b); }).then(() => { if (radio.state === 'talking') buzz(25); }); }
$('radio').addEventListener('pointerdown', (e) => { $('radio').setPointerCapture(e.pointerId); talk(true); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) $('radio').addEventListener(t, () => talk(false));
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 't') talk(false); });
document.addEventListener('visibilitychange', () => { if (document.hidden) radio.close(); });
// Settings: hear yourself the way your team would.
let said: Uint8Array[] = [];
$('page').addEventListener('pointerdown', (e) => {
  const b = e.target as HTMLElement; if (b.id !== 'radiotest' || radio.state !== 'off') return; b.setPointerCapture(e.pointerId); sound.unlockAudio(); said = []; b.textContent = 'Speak now';
  const done = () => { b.textContent = 'Hold to talk'; radio.release(); }; b.addEventListener('pointerup', done, { once: true }); b.addEventListener('pointercancel', done, { once: true });
  void radio.press((x) => { if (x) { if (said.length < 160) said.push(x); return; } const all = said; said = []; let i = 0; const next = () => { if (i < all.length) { radio.hear('test', all[i++], 0.35); setTimeout(next, 55); } else radio.hear('test', null, 0); }; setTimeout(next, 350); });
});

// ---- Bag, ammo pouch and belt. The match carries on while you look inside. ----------------------
let bagOpen = false;
function openBag(on: boolean) {
  if (on && (!me() || me()!.outUntil || shopOpen || cooking)) return;
  if (on !== bagOpen) sound.bagSound(on);
  bagOpen = on; $('bag').hidden = !on; document.body.classList.toggle('bagopen', on);
  if (on) { trigger = false; view.aiming = false; drawBag(); }
}
function drawBag() {
  const p = me(); if (!p) return;
  const b = bagParts(p, inHand), making = p.busyUntil > 0 && p.busy === 'make';
  put($('bagammo'), b.ammo); put($('bagbelt'), b.belt); put($('bagroll'), b.roll); put($('bagmake'), b.make); $('kit').hidden = !b.kit; put($('bagkit'), b.kit);
  const drops = hasLoot(session!.match) ? dropsOf(p) : []; $('bagdrop').hidden = !drops.length; put($('bagdrop').children[1] as HTMLElement, drops.map((it) => `<button data-act="drop:${it}">${itemName(it)[0]}</button>`).join(''));
  put($('bagstate'), `Health ${Math.ceil(p.health)}${p.bleed ? ', bleeding' : ''}`); $('bagstate').classList.toggle('bad', p.bleed > 0);
  $('making').style.transform = `scaleX(${making ? Math.min(1, 1 - (p.busyUntil - session!.now()) / MAKE_MS) : 0})`;
}
function dress() {
  const p = me();
  if (!p || p.outUntil || !p.bleed || p.bandages < 1 || (p.busyUntil && p.busy === 'dress')) return;
  trigger = false; view.aiming = false; session!.send({ t: 'dress' }); sound.stopHandling(); sound.dressSound(); buzz(30); openBag(false);
}
function make() {
  const p = me(); if (!p || p.outUntil || p.busyUntil) return;
  session!.send({ t: 'make' }); sound.stopHandling(); sound.makeSound(); buzz(30);
}
function loadFrom(id: WeaponId) {
  const p = me(); if (!p?.guns[id] || p.outUntil) return;
  if (id !== held) hold(id);
  if (p.guns[id]!.mag >= tuned(id, p.guns[id]!.on).mag) notice('That one is fully loaded'); else session!.send({ t: 'reload' });
  openBag(false);
}
/** Takes something off the belt or out of the bag, ready to throw. Tapping it again puts it back. */
let inHand: Kind | null = null;
function grab(k: Kind) {
  const p = me(); if (!p || p.outUntil || p.throws[k] < 1 || cooking) return;
  if (inHand === k) { putBack(); sound.switchSound(); drawBag(); return; }
  inHand = k; view.inHand(k); sound.grabSound(k === 'fire'); buzz(20); openBag(false); notice('Hold the throw button to aim, let go to throw', 2200); refresh();
}
function putBack() { inHand = null; view.inHand(null); }
function hold(id: WeaponId) {
  if (!me()?.guns[id] || id === held) return;
  session!.send({ t: 'hold', weapon: id });
  setHeld(id);
}
function setHeld(id: WeaponId) {
  held = id; view.hold(id); view.aiming = false; magHoldUntil = 0; nextShot = performance.now() + 200 + WEAPONS[id].kg * 45; // heavy guns take longer to bring up
  mag = me()?.guns[id]?.mag ?? 0;
  sound.switchSound();
}

const field = $('field');
field.addEventListener('pointerdown', (e) => { if (e.button === 2) { view.aiming = true; return; } sound.unlockAudio(); if (bagOpen) { openBag(false); return; } trigger = true; if (me()?.outUntil && !me()?.dead && !practice) { trigger = false; session?.send({ t: 'pull' }); return; } tryFire(); });
const release = (e: PointerEvent) => { if (e.button === 2) view.aiming = false; else trigger = false; };
addEventListener('pointerup', release); addEventListener('pointercancel', release);
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && page) { openPage(null); return; }
  if (screenName !== 'play' || e.repeat || page || waiting()) return;
  const k = e.key.toLowerCase();
  if (k === 'x') ping();
  if (k === 'g') { if (inHand) cook(); else openBag(true); } else if (k === 'f') grabNext(); else if (k === 't') talk(true); else if (k === 'i') openBag(!bagOpen);
  const go = { w: 0, a: Math.PI / 2, s: Math.PI, d: -Math.PI / 2 }[k]; if (go !== undefined && !motion.live) motion.step(1, go);
  if (k === 'r') reload(); else if (k === 'h') dress(); else if (k === 'e') reviving(!reviveButton.hidden); else if (k === 'c') duck(settings.duck === 'hold' || !wantLow); else if (k === 'b') openShop(!shopOpen); else if (k === 'q') swap(); else if (k === 'escape') { openShop(false); openBag(false); }
  else if (/^[1-6]$/.test(k)) hold(WEAPON_ORDER[+k - 1]);
});
// ---- Grenades: hold the button to see the arc, tilt the phone to move it, let go to throw --------
const fragButton = $<HTMLButtonElement>('frag');
let cooking = false;
/** Keyboard shortcut: the next thing you could throw. */
function grabNext() { const p = me(), all = ([...BELT, 'fire'] as const).filter((k) => (p?.throws[k] ?? 0) > 0); if (all.length) { const next = all[(all.indexOf(inHand as 'frag') + 1) % all.length]; if (next !== inHand) grab(next); } }
const launchNow = () => Math.min(0.75, motion.pitch + THROW.lift);
function cook() { const p = me(); if (!p || p.outUntil || !inHand || p.throws[inHand] < 1 || shopOpen || bagOpen || isLow()) return; cooking = true; trigger = false; view.aiming = false; fragButton.classList.add('held'); sound.pinSound(); buzz(25); }
function letGo(really: boolean) {
  if (!cooking) return;
  cooking = false; fragButton.classList.remove('held'); view.showArc(null);
  if (really && session && inHand) { session.send({ t: 'throw', kind: inHand, yaw: motion.yaw, launch: launchNow() }); buzz(40); putBack(); refresh(); }
}
fragButton.addEventListener('pointerdown', (e) => { fragButton.setPointerCapture(e.pointerId); cook(); });
fragButton.addEventListener('pointerup', (e) => { const r = fragButton.getBoundingClientRect(); letGo(e.clientX > r.left - 70 && e.clientX < r.right + 70 && e.clientY > r.top - 70 && e.clientY < r.bottom + 70); });
fragButton.addEventListener('pointercancel', () => letGo(false));
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'g') letGo(true); });

/** Which ear something is on: -1 left, 1 right. */
const sideOf = (at: Vec) => view.place(at[0], at[1], 0).normalize().applyQuaternion(view.look.clone().invert()).x;
/** Somebody else fired: show it coming from where they are. */
function incoming(e: Extract<GameEvent, { t: 'shot' }>) {
  const s = session!;
  if (e.yaw === undefined || e.pitch === undefined) return;
  const hitMe = !!e.hit?.includes(s.me);
  let at: Vec | undefined = e.rel?.[s.me];
  if (!at && hitMe) at = [Math.sin(e.yaw) * 10, -Math.cos(e.yaw) * 10]; // from opposite the way they faced
  if (!at) return;
  const far = Math.max(1.5, len(at)), from = view.place(at[0], at[1], -0.15);
  if (len(at) < 1.5) from.setLength(1.5);
  const way = view.place(-Math.sin(e.yaw) * Math.cos(e.pitch), Math.cos(e.yaw) * Math.cos(e.pitch), Math.sin(e.pitch));
  const to = hitMe ? new THREE.Vector3(0.08, -0.25, -0.1).applyQuaternion(view.look) : from.clone().addScaledVector(way, far + 25);
  view.muzzleFlash(from); view.tracer(from, to, true);
  if (!hitMe) view.stray(from, way);
  // How close did it pass?
  const past = from.clone().addScaledVector(way, Math.max(0, -from.dot(way)));
  if (!hitMe && from.dot(way) < 0 && past.length() < 2.5) view.rattled = Math.min(1.2, view.rattled + 0.45); // close misses rattle you
  if (hitMe || (from.dot(way) < 0 && past.length() < 2.5)) sound.whizz(THREE.MathUtils.clamp(past.applyQuaternion(view.look.clone().invert()).x, -1, 1));
}

/** Tells the host where this phone is and who it can see. */
let sentWhere = 0;
function tellWhere(now: number) {
  if (now - sentWhere < 250 || !session) return;
  sentWhere = now;
  const s = session, others = Object.values(s.match.players).filter((p) => p.id !== s.me && p.online), sees = [];
  if (lined(s)) { // whoever is nearest the middle of the screen is the one being pointed at
    const mid = (b: Body) => Math.abs(middle(b).x - camera.width / 2), b = camera.bodies(300).sort((p, q) => mid(p) - mid(q))[0];
    if (b) sees.push({ id: s.host ? s.match.lining!.id : 'p1', yaw: bearing(b), metres: farTo(b) });
  }
  if (!practice && s.match.phase === 'live') for (const b of camera.bodies(300)) {
    const id = who(b, others);
    if (id) sees.push({ id, yaw: bearing(b), metres: farTo(b) });
  }
  s.send({ t: 'where', run: motion.run, walked: motion.walked, home: motion.gps?.home ?? null, pos: motion.pos, acc: motion.gps?.acc ?? 999, fine: motion.ar, sees });
}

/** Flashbang: a white screen that fades. Much weaker if you were facing away. */
let flashAt: Vec | null = null;
function blinded(power: number) {
  const away = flashAt ? Math.abs(Math.atan2(Math.sin(Math.atan2(-flashAt[0], flashAt[1]) - motion.yaw), Math.cos(Math.atan2(-flashAt[0], flashAt[1]) - motion.yaw))) : 0;
  const felt = power * (away > 1.6 ? 0.3 : away > 0.9 ? 0.65 : 1);
  trigger = false; view.aiming = false; letGo(false);
  $('white').animate([{ opacity: Math.min(1, felt * 1.5) }, { opacity: Math.min(1, felt * 1.3), offset: 0.35 }, { opacity: 0 }], { duration: 900 + felt * 3600, easing: 'ease-in' });
  sound.flashSound(3, felt); sound.deafen(felt * 0.8); buzz([120, 40, 200]);
}

/** Warns about the nearest grenade and points at it. */
let beepAt = 0;
function warn(near: ReturnType<View['runGrenades']>, now: number) {
  const box = $('danger'), show = !!near && near.metres < THROWN[near.kind].radius + 4 && !me()?.outUntil;
  box.hidden = !show;
  if (!show || !near) return;
  const inside = near.metres < THROWN[near.kind].radius, a = Math.atan2(-near.x, near.y) - motion.yaw;
  box.classList.toggle('safe', !inside);
  (box.children[0] as HTMLElement).style.transform = `rotate(${-a}rad) translateY(-64px)`;
  put(box.children[1] as HTMLElement, `${near.kind === 'frag' ? 'Grenade' : near.kind === 'flash' ? 'Flashbang' : near.burning ? 'Fire' : 'Molotov'} ${near.metres.toFixed(0)} m<br>${!inside ? 'Stay back' : near.kind === 'flash' ? 'Look away or duck' : near.kind === 'fire' ? 'Get away' : 'Run or duck'}`);
  if (inside && now > beepAt) { beepAt = now + 90 + near.metres * 55; sound.dangerBeep(); buzz(35); }
}

// ---- Pointing things out ---------------------------------------------------------------------
const pings: { from: string; kind: PingKind; at: Vec; until: number; el: HTMLElement }[] = [];
const canPing = () => { const p = me(), m = session?.match; return !!p && !!m && !p.dead && m.phase === 'live' && (practice || m.mode === 'teams'); };
let pingAt = 0;
/** One tap works out what you mean: the enemy under the crosshair, a crate, or the place you are aiming at. */
function ping() {
  const s = session, p = me(), now = performance.now(); if (!s || !p || !canPing() || now - pingAt < 700) return;
  pingAt = now; let kind: PingKind = 'go', off: Vec | null = null;
  if (practice) { const d = view.droneAt({ x: 0, y: 0 }); if (d) { const v = view.drones.get(d.id)!; if (!view.smoked([v.pos.x, -v.pos.z])) { kind = 'foe'; off = [v.pos.x, -v.pos.z]; } } }
  else { const mid = camera.toCamera(innerWidth / 2, innerHeight / 2), others = Object.values(s.match.players).filter((q) => q.id !== s.me && q.online); for (const b of camera.bodies()) { if (!zoneAt(b, mid.x, mid.y)) continue; const id = who(b, others); if (id && areEnemies(p, s.match.players[id])) { kind = 'foe'; off = along(bearing(b), farTo(b)); break; } } }
  if (!off && hasLoot(s.match)) { let best = 0.14; for (const c of s.match.crates) { if (c.emptyAt) continue; const v: Vec = [c.at[0] + zoneSpot[0] - motion.pos[0], c.at[1] + zoneSpot[1] - motion.pos[1]], far = len(v), a = Math.atan2(-v[0], v[1]) - motion.yaw, side = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); if (far < 60 && side < best && Math.abs(Math.atan2(0.2 - view.tall, far) - motion.pitch) < 0.3) { best = side; kind = 'crate'; off = v; } } }
  if (!off) {
    const far = Math.min(25, motion.pitch < -0.02 ? view.tall / Math.tan(-motion.pitch) : 15), way = along(motion.yaw, 1), walls = s.match.useWalls ? shifted(s.match.walls, [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]]) : [];
    let d = far; while (d > 0.6 && wallBetween(walls, [0, 0], [way[0] * d, way[1] * d])) d -= 0.25;
    off = [way[0] * d, way[1] * d];
  }
  sentWhere = 0; tellWhere(now); s.send({ t: 'ping', kind, off }); buzz(20);
}
function heardPing(e: Extract<GameEvent, { t: 'ping' }>) {
  const s = session!, v = e.rel[s.me]; if (!v) return;
  const old = pings.findIndex((q) => q.from === e.from && q.kind === e.kind); if (old >= 0) pings.splice(old, 1)[0].el.remove();
  const el = document.createElement('i'); el.innerHTML = `<svg viewBox="0 0 24 24"><path d="${PING[e.kind].path}" fill="${PING[e.kind].tint}"/></svg><span></span><small></small>`; $('pings').append(el);
  el.children[1].textContent = e.from === s.me ? PING[e.kind].says : `${nameOf(e.from)}: ${PING[e.kind].says.toLowerCase()}`;
  pings.push({ from: e.from, kind: e.kind, at: [v[0] + motion.pos[0] - zoneSpot[0], v[1] + motion.pos[1] - zoneSpot[1]], until: performance.now() + (e.kind === 'foe' ? 5000 : 12000), el }); sound.pingSound(e.kind); if (e.from !== s.me) buzz(e.kind === 'foe' ? [40, 40, 40] : 30);
}
/** Keeps the markers over the real places, or at the edge of the screen when they are out of view. */
function drawPings(now: number) {
  for (let i = pings.length - 1; i >= 0; i--) {
    const q = pings[i]; if (now > q.until || (q.kind === 'crate' && !session!.match.crates.some((c) => !c.emptyAt && len([c.at[0] - q.at[0], c.at[1] - q.at[1]]) < 4))) { q.el.remove(); pings.splice(i, 1); continue; }
    const v: Vec = [q.at[0] + zoneSpot[0] - motion.pos[0], q.at[1] + zoneSpot[1] - motion.pos[1]], far = len(v), p = view.screenOf(view.place(v[0], v[1], (q.kind === 'foe' ? 1.5 : 0.35) - view.tall)), w = innerWidth, h = innerHeight, rim = w > h ? 232 : 52; // clear of the buttons
    const x = p.ahead ? Math.min(w - rim, Math.max(rim, p.x)) : p.x > w / 2 ? w - rim : rim, y = p.ahead ? Math.min(h * 0.62, Math.max(h * 0.24, p.y)) : h * 0.42;
    q.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-34px)`; q.el.style.opacity = String(Math.min(1, (q.until - now) / 600)); const says = `${Math.max(1, Math.round(far))} m`; if (q.el.children[2].textContent !== says) q.el.children[2].textContent = says;
  }
}

const owned = () => WEAPON_ORDER.filter((w) => me()?.guns[w]);
const swap = () => { const o = owned(); hold(o[(o.indexOf(held) + 1) % o.length]); };

// ---- What happened ---------------------------------------------------------------------------
let noticeTimer = 0;
function notice(t: string, ms = 1800) { $('notice').textContent = t; clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => ($('notice').textContent = ''), ms); }
function feed(t: string) {
  const d = document.createElement('div'); d.textContent = t; $('feed').prepend(d);
  while ($('feed').children.length > 4) $('feed').lastChild!.remove();
  setTimeout(() => d.remove(), 5000);
}
function hitMark(e: Extract<GameEvent, { t: 'hit' }>) {
  if (session?.match.real) return; // nobody tells you in real life
  const kind = e.out ? 'out' : e.zone === 'head' ? 'head' : e.armor ? 'armor' : 'hit';
  const at = lastAim.length === 1 ? lastAim[0] : { x: innerWidth / 2, y: innerHeight / 2 };
  const dx = at.x - innerWidth / 2, dy = at.y - innerHeight / 2;
  const m = $('marker'); m.className = kind;
  m.animate([{ opacity: 1, transform: `translate(${dx}px,${dy}px) scale(${e.out ? 1.8 : 1.35})` }, { opacity: 1, transform: `translate(${dx}px,${dy}px) scale(1)`, offset: 0.35 }, { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(1)` }], { duration: e.out ? 520 : 260 });
  const n = document.createElement('b'); n.className = kind; n.innerHTML = `${e.weapon in THROWN ? THROWN[e.weapon as Kind].short : ZONES[e.zone].name} +${Number(e.points)}${e.streak > 2 ? `<small>${Number(e.streak)} hits in a row</small>` : ''}`; $('numbers').append(n);
  const x = dx + 26 + Math.random() * 26, y = dy - 26 - Math.random() * 16;
  n.animate([{ transform: `translate(${x}px,${y}px)`, opacity: 1 }, { transform: `translate(${x + 8}px,${y - 46}px)`, opacity: 0 }], { duration: 850, easing: 'ease-out' }).onfinish = () => n.remove();
  if (!view.drones.has(e.to)) sound.hitSound(kind);
}
function onEvent(e: GameEvent) {
  const mine = session?.me ?? 'p1';
  if (e.t === 'hit') {
    if (e.from === mine && e.to !== mine) {
      if (e.weapon in THROWN) lastAim = [];
      const struck = view.drones.get(e.to), off: Vec | null = struck ? [struck.pos.x, -struck.pos.z] : null;
      if (struck && off && !e.cause && !(e.weapon in THROWN)) sound.metalHit(struck.pos.length(), sideOf(off), e.zone === 'head');
      if (struck && off && e.out) sound.droneBoom(struck.pos.length(), sideOf(off));
      if (e.cause) { if (!struck) sound.hitSound('out'); } else hitMark(e);
      if (e.out && !e.cause) sendReplay(e.to);
      if (e.out) { notice(`${nameOf(e.to)} ${e.cause ? (drones.has(e.to) ? 'crashed' : 'bled out') : 'is out'}${e.zone === 'head' ? ', headshot' : ''}${e.cause ? ` +${e.points}` : ''}`); buzz([30, 40, 60]); if (view.drones.has(e.to)) view.crash(e.to); }
    }
    if (e.to === mine) {
      sound.hurtSound(); buzz(e.out ? [200, 60, 300] : 90); view.rattled = Math.min(1.2, view.rattled + 0.5);
      if (e.ducked && !e.out) notice(`Ducking saved you. ${e.damage} damage instead of ${Math.round(e.damage / DUCK.blast)}`, 2200);
      if (!e.cause && e.weapon !== 'fire') wounds.hit(e.weapon in THROWN ? 'blast' : 'bullet', e.armor ? e.damage * 0.4 : e.damage);
      $('hurt').animate([{ opacity: Math.min(1, 0.4 + e.damage / 60) }, { opacity: 0 }], { duration: 650 });
      if (e.out) { fellSeen = performance.now(); film.stop(); sound.stopHandling(); trigger = false; view.aiming = false; letGo(false); }
    }
    if (e.cause === 'ring') feed(`${nameOf(e.to)} stayed outside the circle`);
    else if (e.cause) feed(`${nameOf(e.to)} ${drones.has(e.to) ? 'crashed' : 'bled out'}`);
    else if (e.out) feed(e.from === e.to ? `${nameOf(e.to)} got caught in ${e.to === mine ? 'your' : 'their'} own ${e.weapon === 'fire' ? 'fire' : 'grenade'}` : `${nameOf(e.from)} tagged ${e.to === mine ? 'you' : nameOf(e.to)}${e.weapon === 'frag' ? ' with a grenade' : e.weapon === 'fire' ? ' with fire' : ''}`);
  } else if (e.t === 'shot') { if (e.from !== mine) { const at = e.rel?.[mine]; sound.gunshot(e.weapon, true, at ? len(at) : 25, at ? sideOf(at) : 0, e.quiet); incoming(e); if (at && !e.quiet) { foes.push({ at: [at[0] + motion.pos[0] - zoneSpot[0], at[1] + motion.pos[1] - zoneSpot[1]], seen: performance.now() }); if (foes.length > 20) foes.shift(); } } }
  else if (e.t === 'grenade') { const at: Vec | undefined = e.from === mine ? [0, 0] : e.rel[mine]; if (at) view.addGrenade(e.n, e.kind, at, e.path, motion.pos); if (e.from !== mine) sound.pinSound(0.25); }
  else if (e.t === 'flashed') { if (e.to === mine) blinded(e.power); else { if (e.from === mine) feed(`You blinded ${nameOf(e.to)}`); const d = drones.get(e.to); if (d && practice) d.shootAt = Math.max(d.shootAt, session!.now() + 5000 * e.power); } }
  else if (e.t === 'boom') { flashAt = view.grenades.get(e.n)?.where ?? null; const d = view.explode(e.n), side = flashAt ? sideOf(flashAt) : 0; if (e.kind === 'flash') sound.flashSound(d ?? 40, 0, side); else if (e.kind === 'fire') sound.fireSound(d ?? 40, side); else if (e.kind === 'smoke') { sound.smokeSound(d ?? 40, side); return; } else { sound.explosion(d ?? 40, side); if (d !== null && d < 12 && !me()?.outUntil) { const power = (1 - d / 12) * (isLow() ? 0.5 : 1); sound.deafen(power); view.rattled = Math.min(1.2, view.rattled + power); if (isLow()) view.shake *= 0.5; } } if (d !== null && d < 15) buzz(Math.round(400 / (1 + d / 4))); }
  else if (e.t === 'ping') heardPing(e);
  else if (e.t === 'fitted') { if (e.id === mine) { sound.switchSound(); buzz(20); notice(`${MODS[e.mod].name} ${e.on ? 'fitted' : 'taken off'}`); if (bagOpen) drawBag(); } }
  else if (e.t === 'bought' && e.id === mine) { sound.chime(true); buzz(20); }
  else if (e.t === 'aligned') {
    if (e.id === mine) { motion.aim(motion.yaw + e.turn); zoneSpot = [...e.spot] as Vec; scan3d.clear(); sentWhere = 0; }
    if (session!.match.phase === 'lobby' && (e.id === mine || session!.host)) { buzz([30, 40, 30]); sound.chime(true); toast(e.id === mine ? 'Lined up' : `${nameOf(e.id)} is lined up`); }
  } else if (e.t === 'shielded' && e.from === mine) notice(`${nameOf(e.to)} is still protected`, 900);
  else if (e.t === 'refused' && e.id === mine) { sound.chime(false); toast(e.why); }
  else if (e.t === 'back' && e.id === mine) { heal(); notice(`Back in. ${e.left > 1 ? `${e.left} lives left` : e.left ? '1 life left' : 'This is your last life'}`, 2600); }
  else if (e.t === 'level' && e.id === mine) { const g = WEAPON_ORDER.find((w) => WEAPONS[w].level === e.level); sound.chime(true); buzz([20, 40, 20]); notice(`Level ${e.level}. ${g ? `${WEAPONS[g].name} unlocked` : 'You can carry more'}`, 2600); }
  else if (e.t === 'down') {
    if (e.id !== mine && session?.match.players[e.id]?.team === me()?.team) { sound.dangerBeep(); buzz([60, 60, 60]); notice(`${nameOf(e.id)} is down. Get to them`, 2600); const at = e.rel?.[mine]; if (at) view.setPost(e.id, [at[0] + motion.pos[0], at[1] + motion.pos[1]], 0.9, 0x5dff6a); }
  }
  else if (e.t === 'revived') { if (e.id === mine) { heal(); sound.chime(true); buzz([30, 40, 60]); notice(`${nameOf(e.by)} got you up. ${REVIVE.health} health`, 2600); } else if (e.by === mine) { sound.chime(true); buzz(40); notice(`${nameOf(e.id)} is up`); } reviving(false); feed(`${nameOf(e.by)} revived ${e.id === mine ? 'you' : nameOf(e.id)}`); }
  else if (e.t === 'foul') {
    if (e.id === mine) { sound.dangerBeep(); buzz([80, 60, 80]); notice(e.why === 'walk' ? (e.warning ? 'You are down. Stay where you are' : 'You walked away while down. That cost you a life') : e.warning ? 'You are out. No shooting until you are back' : `Shooting while out. ${FAIR.fine} points taken`, 3200); }
    if (!e.warning) { feed(`${nameOf(e.id)} broke the rules: ${e.why === 'walk' ? 'walked away while down' : 'kept shooting while out'}`); if (e.id !== mine) notice(`${nameOf(e.id)} ${e.why === 'walk' ? 'walked away while down' : 'kept shooting while out'}`, 2600); }
  }
  else if (e.t === 'covered') {
    if (e.id === mine) { notice(`The wall stopped that ${THROWN[e.kind].short.toLowerCase()}`, 2400); buzz(40); }
    else if (e.from === mine) feed(`${nameOf(e.id)} was behind a wall`);
  }
  else if (e.t === 'zone') { const ours = me() && e.side === teamOf(me()!); sound.chime(!!ours); buzz(ours ? 40 : [40, 40, 40]); notice(ours ? 'The zone is yours. Stay in it' : 'You lost the zone', 2200); }
  else if (e.t === 'dressed' && e.id === mine) { wounds.wipe(); sound.chime(true); notice('Bleeding stopped'); }
  else if (e.t === 'made' && e.id === mine) { sound.chime(true); buzz(30); notice('Molotov ready. It is in your bag'); }
  else if (e.t === 'found' && e.id === mine) { sound.switchSound(); notice(`You found ${e.rounds} loose rounds`); }
  else if (e.t === 'land') { land = e.land; ground.blocks = land ? land.homes.map((h) => h.p) : []; if (session?.host && !practice) ground.ok = land ? (p) => !!session?.match.indoor || !land || !danger(land, p) : undefined; if (mapOpen && session) drawMap(session); }
  else if (e.t === 'opened') { const at: Vec = [e.at[0] + zoneSpot[0] - motion.pos[0], e.at[1] + zoneSpot[1] - motion.pos[1]]; sound.crateSound(len(at)); if (e.id === mine) { look(e.crate); buzz([15, 40, 30]); } else feed(`${nameOf(e.id)} opened a crate`); }
  else if (e.t === 'took') { const [name] = itemName(e.item); if (e.id === mine) { sound.chime(true); buzz(20); notice(e.left ? `Took ${name}, left ${itemName(e.left)[0]}` : `Took ${name}`); } else feed(`${nameOf(e.id)} took ${name}`); }
  else if (e.t === 'dropped') { const [name] = itemName(e.item); if (e.id === mine) { sound.bagSound(false); buzz(20); toast(`Put down ${name}`); if (inHand && !me()?.throws[inHand]) putBack(); } else if (session!.match.mode === 'teams' && nameOf(e.id) && session!.match.players[e.id]?.team === me()?.team) feed(`${nameOf(e.id)} put down ${name}`); }
  else if (e.t === 'drop') { sound.planeSound(); notice('Supplies are coming down. Check your map', 3200); buzz([30, 60, 30]); }
  else if (e.t === 'ring') { sound.dangerBeep(); notice(e.what === 'soon' ? 'The circle closes in 10 seconds' : 'The circle is closing', 2600); }
  else if (e.t === 'start') { missed.nobody = missed.wide = missed.stranger = 0; placed = ''; look(0); foes.length = 0; film.stop(); recorder.clear(); wounds.clear(); view.fx.clear(); recorded = false; view.rattled = 0; mag = WEAPONS.pistol.mag; held = 'pistol'; view.hold('pistol'); magHoldUntil = 0; $('feed').textContent = ''; }
  else if (e.t === 'over') { saveRecord(true); if (settings.music) endTune(didWin(session!)); else sound.chime(true); buzz(400); }
}

// ---- Drawing the screens ---------------------------------------------------------------------
function put(el: HTMLElement, html: string) { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } }

function refresh() {
  const s = session;
  if (!s) return;
  if (s.match.phase !== 'lobby') step = null;
  motion.indoors = s.match.indoor && !practice;
  if (lined(s) && step !== (s.host ? 'people' : 'spot')) { step = s.host ? 'people' : 'spot'; guess = null; if (mapOpen) openMap(false); }
  const want = s.match.phase === 'live' ? 'play' : s.match.phase === 'over' ? 'results' : step ? 'setup' : 'lobby';
  if (want !== screenName) { if (want === 'play') stopScan(); show(want); }
  if (want === 'lobby') lobby(s); else if (want === 'setup') drawSetup(s); else if (want === 'results') results(s); else hud(s);
}

function lobby(s: Session) {
  const m = s.match, all = Object.values(m.players), teams = m.mode === 'teams';
  const needScan = all.length > 2 && all.some((p) => !p.look) && !exact(s);
  const zone = m.goal === 'zone', last = m.goal === 'last', spot = needsSpot(m), unmarked = spot && all.some((p) => !p.placed), my = me();
  const uneven = teams && (!all.some((p) => p.team === 1) || !all.some((p) => p.team === 2));
  const why = all.length < 2 ? 'Waiting for another player' : uneven ? 'Each team needs a player' : needScan ? 'Scan every outfit first' : unmarked ? 'Everyone lines up their phone first' : '';
  const option = (label: string, a: string, on: boolean) => `<button class="quiet" data-act="${a}" aria-pressed="${on}">${label}</button>`;
  put($('lobby'), `
    <h2>${s.host ? 'Your match' : 'Match lobby'}</h2>
    ${s.host ? `<div class="code"><img alt="Scan to join" src="${qr}"><div>Others scan this, or type<strong>${s.code}</strong></div></div>` : ''}
    <h3>Players</h3><ul class="list">${all.map((p) => `<li><span class="${teams ? `t${p.team}` : ''}">${esc(p.name)}${p.id === s.me ? ' (you)' : ''}<small>${p.look ? 'Outfit scanned' : 'Outfit not scanned'}${spot ? (p.placed ? ', lined up' : ', not lined up') : ''}</small></span>${p.id === s.me ? (teams ? `<button class="quiet" data-act="team">Switch team</button>` : '') : `<button data-act="scan:${p.id}">${p.look ? 'Rescan' : 'Scan'}</button>`}</li>`).join('')}</ul>
    <p class="note">Scanning teaches the game who is who by clothing. With three or more players, wear clearly different colours.</p>
    <h3>The room</h3>${m.walls.length ? plan(m.walls) : ''}<p>${s.host ? (m.walls.length ? `${m.walls.length} wall${m.walls.length > 1 ? "s" : ""} marked. Grenades bounce off them, and they stop blasts.` : zone ? 'Mark where the zone is. You can also mark the walls, so grenades bounce off them.' : 'Mark your walls and grenades bounce off them and blasts stop at them. Takes a minute or two.') : spot || m.players.p1?.placed ? (my?.placed ? 'Your phone is lined up with the host’s.' : 'Line up with the host, so you both see the same crates and walls. You point your phones at each other for a second or two.') : 'The host can mark the walls here.'}</p>${s.host ? `<button class="${m.walls.length ? 'quiet' : ''}" style="margin-top:10px" data-act="setup:${my?.placed ? (m.walls.length ? 'people' : 'walls') : 'spot'}">${m.walls.length ? 'Change the room' : 'Set up the room'}</button>${m.walls.length ? '<button class="quiet" style="margin:10px 0 0 10px" data-act="wall:clear">Play without walls</button>' : ''}` : m.players.p1?.placed ? `<button class="${my?.placed ? 'quiet' : 'big'}" style="margin-top:10px" data-act="setup:spot">${my?.placed ? 'Line up again' : 'Line up my phone'}</button>` : ''}
    <h3>Map</h3><p>${THEMES[m.theme]?.name ?? 'Whiteout'}. ${THEMES[m.theme]?.blurb ?? ''}${land ? `, over the real streets and houses around you` : ''}.${hasLoot(m) ? s.host && ground.plan.length ? ` Your map has ${ground.plan.length} crates and drops, up to ${ft(m.area)} ft from the spot. Players who are lined up can see them too.` : ' Crates with weapons, ammo and gear are scattered around.' : ''}</p>${s.host ? `<button style="margin-top:10px" data-act="make">${ground.plan.length ? 'Change my map' : 'Make a map'}</button>` : ''}
    ${s.host ? `<div class="row" style="margin-top:10px">${Object.entries(THEMES).map(([id, t]) => option(t.name, `theme:${id}`, m.theme === id)).join('')}</div>${m.walls.length ? '' : `<div class="row" style="margin-top:10px">${AREAS.map((a) => option(a.name, `area:${a.r}`, m.area === a.r)).join('')}</div>`}${last ? '' : `<div class="row" style="margin-top:10px">${option('Crates', 'loot:1', m.loot)}${option('No crates', 'loot:0', !m.loot)}</div>`}${m.indoor ? '' : motion.gps && my?.placed ? `<button class="quiet" style="margin-top:10px" data-act="place3d">${land ? 'Load the place again' : 'Load the real streets and houses'}</button><p class="note" style="margin-top:8px">Sends your location, rounded to about 10 m, to OpenStreetMap.</p>` : '<p class="note" style="margin-top:8px">Outdoors, turn on location and line up your phone, and you can load the real streets and houses.</p>'}` : ''}
    <button class="quiet" style="margin-top:10px" data-act="map">See the map</button>
    <h3>Rules</h3><p>${last ? 'One life and no shop. Everything comes from crates, and a circle closes in. ' : ''}${zone ? `First to hold the zone for ${zoneTarget(m)} seconds wins. ` : ''}${teams ? 'At zero health you go down, and a teammate can get you up. ' : ''}${last ? '' : `You can come back ${livesOf(m)} times. After that you are out for good. `}Wounds bleed until you bandage them, and lost health stays lost. Better aim pays more points.</p>${m.real || s.host ? `<p class="note" style="margin-top:8px">${m.real ? `This match is realistic. ${REAL.replace('Realistic: n', 'N')}` : REAL}.</p>` : ''}
    <h3>Location</h3>${motion.gps ? `<p>On, accurate to about ${Math.round(motion.gps.acc)} m.</p>` : `<button class="quiet" data-act="gps">Turn on location</button><p class="note" style="margin-top:8px">Grenades and incoming fire use it to know where everyone is. It is shared only with players in this match. Best outdoors.</p>`}
    <h3>Kill cam and watching</h3><p>${m.film ? 'On. If you knock someone out they see the last two seconds through your camera, and eliminated players can watch. Nothing is saved. You can stop sharing yours in Settings.' : 'Off. No camera pictures leave anyone’s phone.'}</p>${s.host ? `<div class="row" style="margin-top:10px">${option('On', 'film:1', m.film)}${option('Off', 'film:0', !m.film)}</div>` : ''}
    ${s.host ? `<h3>Match</h3><div class="row" style="margin-bottom:10px">${option('Most points', 'goal:tags', !zone && !last)}${option('Hold the zone', 'goal:zone', zone)}${option('Last one standing', 'goal:last', last)}</div>${zone ? `<div class="row" style="margin-bottom:10px">${ZONE.sizes.map((n) => option(`${n * 2} m wide`, `radius:${n}`, m.radius === n)).join('')}</div>` : ''}<div class="row">${option('Everyone for themselves', 'mode:solo', !teams)}${option('Teams', 'mode:teams', teams)}</div><div class="row" style="margin-top:10px">${RULES.matchMinutes.map((n) => option(`${n} min`, `mins:${n}`, m.minutes === n)).join('')}</div><div class="row" style="margin-top:10px">${option('Standard rules', 'real:0', !m.real)}${option('Realistic rules', 'real:1', m.real)}</div>` : ''}
    <div class="actions">${s.host ? `<button class="big" data-act="start" ${why ? 'disabled' : ''}>${why || 'Start match'}</button>` : '<p>The host starts the match.</p>'}<button class="quiet" data-act="page:settings">Settings</button><button class="quiet" data-act="leave">Leave</button></div>`);
}

function didWin(s: Session) {
  const my = me(), [a, b] = teamScores(s.match); if (!my) return false;
  if (practice) return !my.dead; return s.match.mode === 'teams' ? (my.team === 1 ? a > b : b > a) : ranking(s.match)[0]?.id === s.me;
}
function results(s: Session) {
  const list = ranking(s.match), teams = s.match.mode === 'teams', [a, b] = teamScores(s.match), my = me();
  const title = practice ? (my?.dead ? 'Out of lives' : list.every((p) => p.id === s.me || p.dead) ? (s.match.goal === 'last' ? 'Last one standing' : 'All drones destroyed') : s.match.goal === 'zone' && a >= zoneTarget(s.match) ? 'You held the zone' : 'Practice over') : teams ? (a === b ? 'Tie game' : `${a > b ? 'Orange' : 'Blue'} team wins`) : list[0]?.id === s.me ? 'You win' : `${esc(list[0]?.name ?? '')} wins`;
  put($('results'), `<h2>${title}</h2>${teams ? `<p class="lead"><span class="t1">Orange ${a}</span>, <span class="t2">Blue ${b}</span>${s.match.goal === 'zone' ? ' seconds held' : s.match.goal === 'last' ? ' left standing' : ''}</p>` : ''}
    <table><thead><tr><th>Player</th>${s.match.goal === 'zone' ? '<th>In zone</th>' : ''}<th>Score</th><th>Tags</th><th>Outs</th><th>Accuracy</th></tr></thead><tbody>${list.filter((p) => !drones.has(p.id) || !practice).map((p) => `<tr class="${p.id === s.me ? 'me' : ''}"><td>${esc(p.name)}</td>${s.match.goal === 'zone' ? `<td>${Math.floor(p.zoneMs / 1000)} s</td>` : ''}<td>${p.score}</td><td>${p.tags}</td><td>${p.outs}</td><td>${p.shots ? Math.round((p.hits / p.shots) * 100) : 0}%</td></tr>`).join('')}</tbody></table>
    ${my ? `<h3>Your shooting</h3><ul class="stats">${[['Level', levelOf(my.score)], ['Hits', `${my.hits} of ${my.shots}`], ['Most in a row', my.bestStreak], ['Longest hit', my.longest ? `${my.longest.toFixed(0)} m` : '0 m'], ['Headshot tags', my.headshots]].map(([k, v]) => `<li>${k}<b>${v}</b></li>`).join('')}</ul>
    <h3>Where your hits landed</h3><ul class="stats">${ZONE_ORDER.map((z) => `<li>${ZONES[z].name}<b>${my.zones[z]}</b></li>`).join('')}</ul>` : ''}
    ${practice || !(missed.nobody + missed.wide + missed.stranger) ? '' : `<h3>Shots that missed</h3><ul class="stats">${[['Went past someone', missed.wide], ['Nobody on camera', missed.nobody], ['Not sure who it was', missed.stranger]].map(([k, v]) => `<li>${k}<b>${v}</b></li>`).join('')}</ul>`}
    <div class="actions">${practice || !my || my.score <= 0 ? '' : placed ? `<p>${placed}</p>` : `<button data-act="post">Post my score to the world board</button><p class="note" style="margin:0">Shows your player name and this match’s numbers to everyone.</p>`}${practice || s.host ? `<button class="big" data-act="again">Play again</button>` : '<p>The host can start another match.</p>'}<button class="quiet" data-act="leave">Leave</button></div>`);
}

function drawAmmo() {
  const p = me(); if (!p) return;
  $('mag').textContent = String(mag); $('reserve').textContent = `/ ${p.guns[held]?.reserve ?? 0}`;
  $('reload').classList.toggle('low', mag <= gunNow().mag * 0.25);
}
function bar(sel: string, v: number, max: number) {
  const el = document.querySelector<HTMLElement>(sel)!;
  (el.children[0] as HTMLElement).style.transform = `scaleX(${v / max})`; el.children[1].textContent = String(v);
  return el;
}
function hud(s: Session) {
  const p = me(); if (!p) return;
  if (p.held !== held && (performance.now() > nextShot || !p.guns[held])) setHeld(p.held);
  const busyNow = p.reloadUntil > s.now();
  if (busyNow && !reloading) { view.startReload(p.reloadUntil - s.now()); sound.reloadSound(p.held, p.reloadUntil - s.now()); }
  if (!busyNow && reloading) { view.stopReload(); magHoldUntil = 0; }
  reloading = busyNow;
  if (performance.now() > magHoldUntil && p.held === held) mag = p.guns[held]!.mag;
  drawAmmo(); view.setKit(held, p.guns[held]?.on ?? []);
  $('reload').classList.toggle('busy', reloading);
  $('reload').lastElementChild!.textContent = reloading ? 'Reloading' : 'Reload';
  const bleeding = p.bleed > 0 && !p.outUntil, low = bar('.bar.health', Math.ceil(p.health), RULES.health).classList;
  low.toggle('low', p.health <= 30 || bleeding);
  $('hurt').classList.toggle('bleeding', bleeding);
  if (p.outUntil && bagOpen) openBag(false);
  if (inHand && !cooking && (p.outUntil || p.throws[inHand] < 1)) putBack();
  const doing = p.busyUntil && p.busy !== 'revive' ? (p.busy === 'make' ? 'Making a molotov' : 'Dressing the wound') : '';
  $('bagbtn').textContent = doing || (bleeding ? 'Bleeding. Open bag' : 'Bag'); $('bagbtn').classList.toggle('bad', bleeding);
  view.lowered = p.busyUntil > 0 || bagOpen || isLow();
  if (bagOpen) drawBag();
  bar('.bar.armor', p.armor, RULES.maxArmor).hidden = p.armor <= 0;
  $('points').textContent = String(p.points);
  fragButton.hidden = !inHand; if (inHand) $('frags').textContent = `Throw ${THROWN[inHand].short.toLowerCase()}`;
  $('swap').textContent = WEAPONS[held].name; $('swap').hidden = owned().length < 2;
  if (s.match.mode === 'teams') { const [a, b] = teamScores(s.match); put($('scoreline'), `<span class="t1">Orange ${a}</span><br><span class="t2">Blue ${b}</span>`); }
  else if (s.match.goal === 'zone') put($('scoreline'), `Held ${heldBy(s.match, teamOf(p))}/${zoneTarget(s.match)} s<br>Score ${p.score}`);
  else put($('scoreline'), `Score ${p.score}<br>Tags ${p.tags}`);
  const level = levelOf(p.score), next = LEVELS[level];
  put($('standing'), `Level ${level}${next ? ` <small>${next - p.score} to go</small>` : ''}<br>${s.match.goal === 'last' ? `${Object.values(s.match.players).filter((q) => !q.dead).length} left` : p.outs >= RULES.lives ? 'Last life' : `Lives ${RULES.lives - p.outs}`}`);
  $('shopbtn').hidden = s.match.goal === 'last'; $('pingbtn').hidden = !canPing(); $('radio').hidden = !canTalk(); if (radio.state !== 'off' && !canTalk()) talk(false);
  if (shopOpen) drawShop();
}

function openShop(on: boolean) { if (on) openBag(false); shopOpen = on; $('shop').hidden = !on; $('hud').hidden = on; if (on) { trigger = false; view.aiming = false; drawShop(); } }
function drawShop() {
  const p = me(), s = session; if (!p || !s) return;
  const item = (id: BuyId, name: string, info: string) => { const why = cantBuy(p, id, s.now()); return `<div class="item"><div><strong>${name}</strong><small>${info}</small></div><button data-act="buy:${id}" ${why ? 'disabled' : ''}>${why && !why.startsWith('Need') ? why : priceOf(id, p)}</button></div>`; };
  const kg = (n: number) => `${n < 1 ? n.toFixed(2).replace(/0$/, '') : n.toFixed(1)} kg`, load = loadOf(p), limit = carryLimit(p), level = levelOf(p.score), rig = PACKS[p.rig];
  const top = $('shop').scrollTop;
  put($('shop'), `<header><b>${p.points} points</b><button data-act="shop">Back to the match</button></header>
    <div class="load ${load / limit > 0.7 ? 'heavy' : ''}"><span>Carrying ${load.toFixed(1)} of ${limit.toFixed(1)} kg</span><span>Level ${level}${LEVELS[level] ? `, next at ${LEVELS[level]} score` : ''}</span><i style="transform:scaleX(${Math.min(1, load / limit)})"></i></div>
    <p class="note">Close to the limit, you reload slower and your aim shakes.</p>
    <h3>Ammo</h3><div class="goods">${owned().map((w) => item(`ammo:${w}`, `${WEAPONS[w].name}, ${WEAPONS[w].crate} rounds`, `${kg(weightOf(`ammo:${w}`, p))}. You have ${p.guns[w]!.mag + p.guns[w]!.reserve} rounds.`)).join('')}</div>
    <h3>Gear</h3><div class="goods">${item('bandage', BANDAGE.name, `Stops bleeding. Does not restore health. ${kg(BANDAGE.kg)}. You have ${p.bandages} of ${BANDAGE.max}.`)}${item('rig', (rig ?? PACKS[PACKS.length - 1]).name, rig ? `Carry ${rig.kg} kg more` : 'You have the biggest pack')}${item('armor:light', ARMOR.light.name, `${ARMOR.light.amount} armor for chest and gut, ${kg(3)}`)}${item('armor:heavy', ARMOR.heavy.name, `${ARMOR.heavy.amount} armor for chest and gut, ${kg(6)}`)}</div>
    <h3>Weapons</h3><div class="goods">${WEAPON_ORDER.filter((w) => w !== 'pistol').map((w) => { const g = WEAPONS[w], info = `${g.kind}. Damage ${g.damage}${g.pellets > 1 ? ` x ${g.pellets}` : ''}, best within ${g.range} m.`; return p.guns[w] ? `<div class="item"><div><strong>${g.name}</strong><small>${info} ${kg(g.kg)} empty.</small></div><button class="quiet" data-act="sell:${w}">Sell for ${Math.floor(g.price / 2)}</button></div>` : item(`gun:${w}`, g.name, `${info} ${kg(weightOf(`gun:${w}`, p))} with ${g.mag + g.reserve} rounds. ${level < g.level ? `Costs ${g.price}.` : ''}`); }).join('')}</div>
    <h3>Attachments</h3><p class="note">Goes on the gun in your hands if it fits, or into your bag.</p><div class="goods">${MOD_ORDER.filter((x) => owned().some((w) => fitsOn(x, w))).map((x) => item(`mod:${x}`, MODS[x].name, `${MODS[x].blurb}. ${kg(MODS[x].kg)}. Fits your ${owned().filter((w) => fitsOn(x, w)).map((w) => WEAPONS[w].name).join(', ')}.`)).join('')}</div>
    <h3>Belt</h3><div class="goods">${BELT.map((k) => item(`throw:${k}`, THROWN[k].name, `${THROWN[k].blurb}${k === 'smoke' ? '' : ` Reaches ${THROWN[k].radius} m, you included.`} ${kg(THROWN[k].kg)}. Your belt has ${onBelt(p)} of ${THROW.belt}.`)).join('')}</div>
    <h3>Molotov supplies</h3><p class="note">${THROWN.fire.blurb} Make one in your bag from one of each.</p><div class="goods">${PART_ORDER.map((k) => item(`part:${k}`, PARTS[k].name, `${kg(PARTS[k].kg)}. You have ${p.parts[k]} of ${PARTS[k].max}.`)).join('')}</div>
    <h3>Power-ups</h3><div class="goods">${POWER_ORDER.filter((id) => !(practice && id === 'radar')).map((id) => item(`power:${id}`, POWERS[id].name, `${POWERS[id].blurb} for ${POWERS[id].ms / 1000} seconds`)).join('')}</div>
    <div class="actions"><button class="quiet" data-act="page:settings">Settings</button><button class="quiet" data-act="leave">Leave the match</button></div>`);
  $('shop').scrollTop = top;
}

// ---- Outfit scan -----------------------------------------------------------------------------
function stopScan() { scan = null; $('scan').hidden = true; document.body.classList.remove('scanning'); }
function runScan(now: number) {
  if (!scan || now < scan.next) return;
  scan.next = now + 150;
  const c = camera.toCamera(innerWidth / 2, innerHeight / 2);
  const near = camera.bodies().filter((b) => b.look).map((b) => ({ b, s: shapeOf(b)! })).sort((a, b) => Math.hypot(a.s.head.x - c.x, a.s.head.y - c.y) / a.s.size - Math.hypot(b.s.head.x - c.x, b.s.head.y - c.y) / b.s.size)[0];
  const who = session!.match.players[scan.id];
  if (!who) { stopScan(); return; }
  if (near) scan.samples.push(near.b.look!);
  $('scan').querySelector('p')!.textContent = near ? `Hold still on ${who.name}` : `Point at ${who.name} from a few steps back, head to knees`;
  $('scan').querySelector<HTMLElement>('.meter i')!.style.width = `${(scan.samples.length / 10) * 100}%`;
  if (scan.samples.length < 10) return;
  const look = Array.from({ length: LOOK_SIZE }, (_, i) => scan!.samples.reduce((n, v) => n + v[i], 0) / scan!.samples.length);
  session!.send({ t: 'scan', id: scan.id, look });
  toast(`${who.name} is scanned`); buzz(40); stopScan();
}

// ---- Buttons ---------------------------------------------------------------------------------
$('joinform').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = codeBox.value.trim().toUpperCase();
  if (code.length !== 5) { toast('Match codes have five letters.'); return; }
  void enter(() => joinSession(code, playerName(), handlers), true);
});
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!b) return;
  const [a, ...rest] = b.dataset.act!.split(':'), arg = rest.join(':'), s = session;
  if (a === 'host') { practice = false; void enter(() => hostSession(playerName(), handlers, true), true); }
  if (a === 'practice') { openPage(null); practice = true; void enter(() => hostSession(playerName(), handlers, false), false); }
  if (a === 'credits') { const c = $('credits'); if (!c.innerHTML) c.innerHTML = credits(); c.hidden = !c.hidden; }
  if (a === 'page') openPage(arg as PageId);
  if (a === 'pageclose') openPage(null);
  if (a === 'gun') showcase(Number(arg));
  if (a === 'hear') { sound.unlockAudio(); hearing = hearing === arg ? null : (arg as Tune); score(); document.querySelectorAll<HTMLElement>('[data-act^="hear:"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.act === `hear:${hearing}`))); }
  if (a === 'set') { const [k, v] = arg.split(':'); set(k, v); applySettings(); put($('pagebody'), PAGES.settings.html()); document.querySelector<HTMLElement>(`[data-act="set:${k}:${v}"]`)?.focus({ preventScroll: true }); buzz(15); }
  if (a === 'forget') { if (b.dataset.sure) { clearRecord(); put($('pagebody'), PAGES.record.html()); toast('Record cleared'); } else { b.dataset.sure = '1'; b.textContent = 'Tap again to clear it for good'; } }
  if (a === 'board') void openBoard((arg || 'tags') as board.Goal);
  if (a === 'boardforget') void board.forget().then(() => { toast('Your scores are off the board'); return openBoard(boardGoal); }, () => toast('The board did not answer. Try again'));
  if (a === 'install') void installer?.prompt();
  if (!s) return;
  if (a === 'leave') leaveMatch();
  if (a === 'mode') s.direct((m) => setMode(m, arg as 'solo' | 'teams'));
  if (a === 'real') s.direct((m) => { m.real = arg === '1'; });
  if (a === 'goal') s.direct((m) => { m.goal = arg === 'zone' || arg === 'last' ? arg : 'tags'; });
  if (a === 'radius') s.direct((m) => { m.radius = Number(arg); });
  if (a === 'place') placeZone();
  if (a === 'fresh') placeZone(true);
  if (a === 'face') { const [id, on] = arg.split(':'); sentWhere = 0; tellWhere(performance.now()); s.send({ t: 'face', id, on: on === 'on' }); }
  if (a === 'setup' && lined(s)) s.send({ t: 'face', id: s.match.lining!.id, on: false });
  if (a === 'setup' && mapOpen) openMap(false);
  if (a === 'setup') openSetup((arg || null) as Step | null);
  if (a === 'indoor') { s.direct((m) => { m.indoor = arg === '1'; }); maker.draw(); }
  if (a === 'low') { lowCover = arg === '1'; drawSetup(s); }
  if (a === 'tall') { set('tall', String(Math.max(40, Math.min(82, settings.tall + Number(arg))))); applySettings(); drawSetup(s); }
  if (a === 'testthrow') testThrow();
  if (a === 'wall') { sentWhere = 0; tellWhere(performance.now()); buzz(40); const at = arg === 'corner' ? pointedAt() : null; if (arg !== 'corner' || at) s.send({ t: 'wall', do: arg as 'corner', ...(at ? { at, low: lowCover } : {}) }); }
  if (a === 'auto') findWalls(arg);
  if (a === 'map') openMap(!mapOpen);
  if (a === 'make') makeMap();
  if (s.host && s.match.phase === 'lobby') maker.click(a, arg, b);
  if (a === 'put' && s.host && s.match.phase === 'lobby') { const at = arg === 'aim' ? pointedAt() : ([motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]] as Vec); if (at) maker.add(at, maker.kind); drawSetup(s); }
  if (a === 'theme') { s.direct((m) => { m.theme = THEMES[arg] ? arg : 'frost'; }); if (mapOpen) drawMap(s); }
  if (a === 'loot') s.direct((m) => { m.loot = arg === '1'; });
  if (a === 'area') s.direct((m) => { m.area = Number(arg); m.sized = true; });
  if (a === 'place3d') void loadPlace();
  if (a === 'crate') { const c = s.match.crates.find((x) => x.id === Number(arg)); sentWhere = 0; tellWhere(performance.now()); if (c?.openAt) look(c.id); else s.send({ t: 'open', crate: Number(arg) }); }
  if (a === 'take' && looting) { const [item, leave] = arg.split('|') as BuyId[]; s.send({ t: 'take', crate: looting, item, ...(leave ? { leave } : {}) }); }
  if (a === 'drop') { sentWhere = 0; tellWhere(performance.now()); s.send({ t: 'drop', item: arg as BuyId, yaw: motion.yaw, ...(practice ? { at: [motion.pos[0] - zoneSpot[0], motion.pos[1] - zoneSpot[1]] as Vec } : {}) }); drawBag(); }
  if (a === 'crateclose') look(0);
  if (a === 'watch') watch(Number(arg));
  if (a === 'film') s.direct((m) => { m.film = arg === '1'; });
  if (a === 'post') void postScore();
  if (a === 'giveup') s.send({ t: 'giveup' });
  if (a === 'mins') s.direct((m) => { m.minutes = Number(arg); });
  if (a === 'team') s.send({ t: 'team', team: me()?.team === 1 ? 2 : 1 });
  if (a === 'gps') motion.locate((ok) => { toast(ok ? 'Location is on' : 'Location is blocked. Grenades will only work on players your camera can see.'); refresh(); });
  if (a === 'start') s.direct((m, now) => start(m, now, DROP.long * 1000));
  if (a === 'skipdrop') skipDrop(s);
  if (a === 'again') { if (practice) startPractice(); else s.direct((m) => { m.phase = 'lobby'; s.field?.unmark(); for (const p of Object.values(m.players)) p.placed = p.inZone = false; for (const p of Object.values(m.players)) if (!p.online) delete m.players[p.id]; }); }
  if (a === 'scan') { scan = { id: arg, samples: [], next: 0 }; document.body.classList.add('scanning'); $('scan').hidden = false; }
  if (a === 'scanstop') stopScan();
  if (a === 'shop') openShop(!shopOpen);
  if (a === 'buy') s.send({ t: 'buy', item: arg as BuyId });
  if (a === 'sell') s.send({ t: 'sell', weapon: arg as WeaponId });
  if (a === 'bag') openBag(!bagOpen);
  if (a === 'ping') ping();
  if (a === 'fit' || a === 'unfit') s.send({ t: a, mod: arg as ModId });
  if (a === 'dress') dress();
  if (a === 'make') make();
  if (a === 'grab') grab(arg as Kind);
  if (a === 'load') loadFrom(arg as WeaponId);
  if (a === 'reload') reload();
  if (a === 'swap') swap();
  if (a === 'aim') view.aiming = !view.aiming;
});

// ---- Every frame -----------------------------------------------------------------------------
let slow = 0;
function frame() {
  const now = performance.now(), s = session, r = view.real;
  if (r.on) { r.frame(eyeLevel()); motion.tracked(r.pos, r.look); view.tall = r.tall; view.fx.sees = r.hasDepth; }
  motion.frame();
  if (s && practice && drones.size) runDrones();
  if (s) { tellWhere(now); const near = view.runGrenades(motion.pos); if (screenName === 'play') warn(near, now); view.runPosts(motion.pos);
    const m = s.match, live = screenName === 'play' && (me()?.placed || m.still); view.runCrates(live && hasLoot(m) ? m.crates : m.phase === 'lobby' && me()?.placed && (s.host ? screenName === 'setup' && (step === 'items' || step === 'people') : screenName === 'setup' || screenName === 'lobby') ? (s.host ? ground.plan : m.plan).map((t, i): Crate => ({ id: (t.kind === 'drop' ? 2000 : 1000) + i, at: t.at, drop: t.kind === 'drop', items: [], openAt: 0, by: '', landAt: 0, emptyAt: 0 })) : [], zoneSpot, s.now()); view.runRing(live ? m.ring : null, zoneSpot, now); }
  if (r.on) learn(now);
  if (cooking && inHand) view.showArc(fly(inHand, motion.yaw, launchNow(), roomHere()), inHand);
  if (screenName === 'setup' && s) aimSetup(s);
  runDrop(); if (trigger) tryFire();
  if (view.onHome) view.pane = $('pane').getBoundingClientRect();
  if (!drop?.film || r.on || drop.film.cover((s!.match.goAt - s!.now()) / 1000) < 1 || (drop.warm && ++frames % 12 === 0)) view.frame(); // nothing of it shows during the fall
  if (screenName === 'play') { record(now); film.frame(now); const p = me(); wounds.frame(now, !!p && p.bleed > 0 && !p.outUntil); }
  if (view.onHome) frost.frame(now);
  const c = view.crouch; camera.video.style.transform = camera.zoom > 1.001 || c > 0.01 ? `translateY(${-c * 7}%) scale(${camera.zoom * (1 + c * 0.16)})` : '';
  if (scan) runScan(now);
  if (screenName === 'play' && s) { drawPings(now); $('haze').style.opacity = String(view.haze() * (me() && powered(me()!, 'radar', s.now()) ? 0.25 : 0.93)); }
  if (now - slow > 80) { slow = now; score(); if (screenName === 'play' && s) everySoOften(s); else { drawMarks(!!scan || (!!s && lined(s))); if (screenName === 'setup' && s) drawSetup(s); if (mapOpen && s) { if (maker.on) full($<HTMLCanvasElement>('bigmap'), seenNow(s)); else if (screenName === 'lobby') drawMap(s); } } }
}
let beatAt = 0, winded = 0;
let was: { pos: [number, number]; at: number } = { pos: [0, 0], at: 0 }, speed = 0;
/** Walking, wounds and weight all spoil your aim. */
function steadiness(p: Player, now: number) {
  if (now - was.at > 400) { const v = Math.hypot(motion.pos[0] - was.pos[0], motion.pos[1] - was.pos[1]) / ((now - was.at) / 1000); speed += (Math.min(6, v) - speed) * 0.6; was = { pos: [...motion.pos], at: now }; }
  winded = Math.max(0, Math.min(1, winded + (speed > 2 ? 0.02 : -0.012))); // running leaves you out of breath for a while
  view.unsteady = 1 + winded * 0.6 + Math.min(1, speed / 3) * (p.hurtLeg ? 1.4 : 0.7) + (p.hurtArm ? 0.5 : 0) + burden(p) * 0.4;
}
function everySoOften(s: Session) {
  const p = me(); if (!p) return;
  document.body.classList.toggle('real', s.match.real);
  // The referee stands you up after a while; so does a new life.
  if (wantLow && performance.now() - wentLow > 700 && !p.downAt) duck(false);
  const stay = p.downAt ? 1 - (s.now() - p.downAt) / DUCK.maxMs : 1; duckButton.style.setProperty('--left', String(Math.max(0, Math.min(1, stay))));
  duckButton.disabled = !wantLow && (p.outUntil > 0 || s.now() - p.upAt < DUCK.restMs && p.upAt > 0);
  const faint = !p.outUntil && p.health <= 30; document.body.classList.toggle('faint', faint);
  if (faint && performance.now() > beatAt) { beatAt = performance.now() + 560 + p.health * 14; sound.heartbeat(); }
  $('tense').style.opacity = String(Math.min(0.75, view.rattled * 0.6));
  crouch(); steadiness(p, performance.now()); hud(s); drawGoal(s, p); drawLoot(s, p); drawNav(s, p); stray(s); view.setAir(settings.weather ? s.match.theme : null); document.body.style.setProperty('--wash', settings.weather ? themeOf(s.match.theme).wash : 'transparent'); drawRevive(s, p); drawFilm(s, p);
  const left = Math.max(0, Math.ceil((s.match.endsAt - s.now()) / 1000));
  $('clock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const out = p.outUntil > 0; $('out').hidden = !out;
  if (p.dead) put($('out'), `Out of lives<strong>Done</strong><span>${s.match.mode === 'teams' ? 'Your team can still win.' : 'The others play on.'}</span><button class="quiet" data-act="leave">Leave the match</button>`);
  else if (p.helpUntil) { const by = helperOf(s.match, p); put($('out'), `You are down<strong>${Math.max(0, Math.ceil((p.helpUntil - s.now()) / 1000))}</strong><span>${by ? `${esc(by.name)} is getting you up` : 'Stay where you are. A teammate can still reach you.'}</span>${by ? '' : '<button class="quiet" data-act="giveup">Give up and lose a life</button>'}`); }
  else if (out && s.match.goal === 'zone' && !s.match.still && p.inZone) put($('out'), 'You are out<span>Walk out of the zone to come back.</span>');
  else if (out) put($('out'), `You are out<strong>${Math.max(1, Math.ceil((p.outUntil - s.now()) / 1000))}</strong>`);
  put($('powers'), [p.safeUntil > s.now() ? 'Protected' : '', ...POWER_ORDER.filter((id) => powered(p, id, s.now())).map((id) => `${POWERS[id].name} ${Math.ceil((p.powers[id]! - s.now()) / 1000)}`)].filter(Boolean).join('<br>'));
  $('scope').hidden = !view.scoped;
  $('aimbtn').setAttribute('aria-pressed', String(view.aiming));
  const c = $('cross');
  c.style.setProperty('--gap', `${Math.max(4, Math.min(90, camera.screenFocal * (view.spreadOf(held) + Math.abs(view.kick))))}px`);
  c.style.display = view.scoped ? 'none' : ''; c.classList.toggle('ads', view.aiming);
  const mid = camera.toCamera(innerWidth / 2, innerHeight / 2);
  const clear = (at: Vec) => powered(p, 'radar', s.now()) || !view.smoked(at), aimedAt = practice ? view.droneAt({ x: 0, y: 0 }) : null; // smoke hides them, but rounds still go through
  c.classList.toggle('on', practice ? !!aimedAt && clear([aimedAt.point.x, -aimedAt.point.z]) : camera.bodies().some((b) => zoneAt(b, mid.x, mid.y) && clear(along(bearing(b), farTo(b)))));
  drawMarks(!practice && powered(p, 'radar', s.now()));
  // Point to the nearest drone when none is in view.
  let near: { x: number; y: number; ahead: boolean } | null = null, best = 1e9;
  if (practice) for (const [id, d] of view.drones) {
    if (s.match.players[id]?.outUntil || !areEnemies(p, s.match.players[id])) continue;
    const q = view.screenOf(d.pos), off = q.ahead ? Math.hypot(q.x - innerWidth / 2, q.y - innerHeight / 2) : 1e6 + Math.abs(q.x);
    if (off < best) { best = off; near = q; }
  }
  const seen = !near || (near.ahead && near.x > 0 && near.x < innerWidth && near.y > 0 && near.y < innerHeight);
  $('arrow').hidden = seen;
  if (!seen && near) {
    const right = near.x > innerWidth / 2; // left and right stay true even behind you
    $('arrow').style.cssText = `top:38%;${right ? 'right:34px' : 'left:34px;transform:scaleX(-1)'}`;
  }
}
function drawMarks(on: boolean) {
  const g = marks.getContext('2d')!;
  if (marks.width !== innerWidth || marks.height !== innerHeight) { marks.width = innerWidth; marks.height = innerHeight; }
  g.clearRect(0, 0, marks.width, marks.height);
  if (!on) return;
  g.strokeStyle = '#ff6a13'; g.lineCap = g.lineJoin = 'round'; g.globalAlpha = 0.75;
  for (const b of camera.bodies(600)) {
    const sh = shapeOf(b)!, k = camera.scale, h = camera.toScreen(sh.head);
    g.lineWidth = 3; g.beginPath(); g.arc(h.x, h.y, sh.head.r * k, 0, 7); g.stroke();
    g.beginPath(); sh.torso.forEach((q, i) => { const p = camera.toScreen(q); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }); g.closePath(); g.stroke();
    g.lineWidth = Math.max(3, sh.size * k * 0.12);
    for (const [i, j] of [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]]) if (b.pts[i].v > 0.5 && b.pts[j].v > 0.5) { const p = camera.toScreen(b.pts[i]), q = camera.toScreen(b.pts[j]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); }
  }
}

view.onBounce = (at, speed, on, kind) => { const from = view.fx.site.localToWorld(at.clone()); sound.clink(from.length(), from.normalize().applyQuaternion(view.look.clone().invert()).x, on, speed, kind === 'fire'); };
view.fx.onThud = (at, speed) => { const from = view.fx.site.localToWorld(at.clone()); sound.crash(from.length(), from.normalize().applyQuaternion(view.look.clone().invert()).x, speed); };
applySettings();
showcase(0);
show('home');
view.run(frame);
if (import.meta.env.DEV) Object.assign(window, { tag: { get drop() { return drop; }, waiting, playing, ping, pings, camera, view, motion, THREE, get session() { return session; }, me, zoneAt, drones, sound, wounds, scan3d, missed, ground, maker, radio, who, farTo, seenNow, shapesFrom, fetchLand, get spot() { return zoneSpot; } } });
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('./sw.js');
