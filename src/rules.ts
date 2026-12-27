// The referee. Only the host's phone runs this; everyone else sends requests and draws the result.
// No browser code in here, so it can be tested on its own.
import {
  fitsOn, MODS, type ModId, SPARE_MODS, tuned, ARMOR, ARMOR_KG, ArmorId, damageAt, DUCK, LEVELS, BANDAGE, MAKE_MS, PACKS, PART_ORDER, type PartId, PARTS, PowerId, POWERS, FAIR, REVIVE, RULES, WeaponId, WEAPONS, Zone, ZONE, ZONE_ORDER, ZONES,
} from './catalog';
import { BELT, KINDS, THROW, THROWN, type Kind, type Cover, type Vec, type Wall, type Where, wallBetween } from './field';
import type { Flight } from './flight';
import type { Land } from './land';
import { contents, type Placed } from './plan';
import { fill, LOOT, newRing, placeCrate, reachOf, runRing, STAGES, type Crate, type Ring, type Rounds } from './loot';

export type Ammo = Rounds;
export interface Player {
  id: string;
  name: string;
  team: 0 | 1 | 2; // 0 = no team
  look: number[] | null; // outfit colours, used to tell players apart
  online: boolean;
  health: number;
  armor: number;
  points: number; // to spend
  score: number; // never goes down
  tags: number;
  outs: number;
  shots: number;
  hits: number;
  headshots: number;
  guns: Partial<Record<WeaponId, Ammo>>;
  held: WeaponId;
  nextShotAt: number;
  reloadUntil: number; // 0 = not reloading
  outUntil: number; // 0 = in play
  safeUntil: number;
  powers: Partial<Record<PowerId, number>>;
  mods: ModId[]; // attachments in the bag, not on a gun
  throws: Record<Kind, number>;
  nextThrowAt: number;
  dead: boolean; // out of lives
  bleed: number; // health lost each second
  bledAt: number;
  bledBy: string; // who gets the tag if it finishes them
  hurtArm: boolean; // slower reloads, shakier aim
  hurtLeg: boolean; // shakier aim on the move
  bandages: number;
  parts: Record<PartId, number>; // for making molotovs
  watching: string; // out of lives, and looking through this player's camera
  downWalk: number; // footstep metres when they went down, -1 = not noted yet
  warned: boolean;
  pulls: number; // trigger pulls while out
  fellAt: number;
  placed: boolean; // has marked where the zone is
  inZone: boolean;
  zoneMs: number;
  helpUntil: number; // down, and a teammate can still reach them until then. 0 = not down
  fair: boolean; // an enemy put them down
  helping: string; // who they are getting up
  helpAt: number; // when they were last seen close enough
  busy: 'dress' | 'make' | 'revive'; // what their hands are doing until busyUntil
  busyUntil: number; // 0 = nothing
  downAt: number; // when they ducked, 0 = standing
  upAt: number; // when they last stood up
  rig: number; // how many carry upgrades
  streak: number; // hits in a row
  bestStreak: number;
  longest: number; // metres
  zones: Record<Zone, number>; // where their shots landed
  ringAt: number; // when the circle last hurt them, 0 = inside it
  dryAt: number; // when they ran out of rounds and money
}

/** A side is a team number, or a player's own id when everyone is for themselves. */
export interface Zoned { holder: string; taking: string; progress: number; fought: boolean; at: number; held: Record<string, number> } // held: milliseconds for each side
export const sideOf = (p: Player) => String(p.team || p.id);
export const zoneTarget = (m: Match) => m.minutes * ZONE.secondsPerMinute; // seconds needed to win
/** Everyone marks one shared spot when the match needs to know where people are. */
export const needsSpot = (m: Match) => m.goal !== 'tags' || m.useWalls || m.loot;
/** Last one standing gives you one life. Teammates can still get you up. */
export const livesOf = (m: Match) => (m.goal === 'last' ? 0 : RULES.lives);
export const hasLoot = (m: Match) => m.loot || m.goal === 'last';
const freshZone = (now: number): Zoned => ({ holder: '', taking: '', progress: 0, fought: false, at: now, held: {} });

export interface Match {
  phase: 'lobby' | 'live' | 'over';
  mode: 'solo' | 'teams';
  real: boolean; // realistic rules
  film: boolean; // kill cam and watching others
  goal: 'tags' | 'zone' | 'last';
  loot: boolean; // crates to open
  plan: Placed[]; // before the match: the crates the host has put down, for everybody to see
  lining: { id: string; host: boolean; guest: boolean; done: number } | null; // the player being lined up, and who can see whom
  crates: Crate[];
  nextCrate: number; nextDrop: number; crateNo: number;
  sized: boolean; // the host chose how far the play area goes, whatever the walls say
  area: number; // metres from the marked spot, when there are no walls
  ring: Ring | null;
  theme: string; // how the map and the air look
  useWalls: boolean; // there are marked walls, which stop blasts
  indoor: boolean; // a ceiling, and no GPS
  facing: number | null; // the direction the host faced when marking the spot. Everyone else faces the same thing
  walls: Wall[];
  spots: Record<string, [x: number, y: number, rough: number]>; // where lined-up phones are, from the shared spot
  corner: Vec | null; // the wall being marked goes on from here
  radius: number; // of the zone, in metres
  still: boolean; // practice: nobody is asked to walk anywhere
  zone: Zoned;
  minutes: number;
  goAt: number; // nobody can do anything before this: the countdown and the fall from the sky
  endsAt: number;
  now: number; // host's clock, so phones can count down without matching clocks
  players: Record<string, Player>;
}

export interface Pellet { targetId: string; zone: Zone; metres: number }
export type Action =
  | { t: 'scan'; id: string; look: number[] } // another player's outfit, seen by this phone
  | { t: 'team'; team: 1 | 2 }
  | { t: 'fire'; weapon: WeaponId; pellets: Pellet[]; yaw?: number; pitch?: number }
  | { t: 'throw'; kind: Kind; yaw: number; launch: number } // both of these need positions, so the host's Field handles them
  | Where
  | { t: 'reload' }
  | { t: 'dress' }
  | { t: 'make' }
  | { t: 'revive'; on: boolean; near?: { id: string; metres: number }[] }
  | { t: 'giveup' }
  | { t: 'pull' } // pulled the trigger while out
  | { t: 'watch'; id: string }
  | { t: 'place'; yaw?: number; fresh?: boolean } // standing at the marked spot, which is the middle of the zone if there is one; the host's Field handles it
  | { t: 'wall'; do: 'corner' | 'stop' | 'undo' | 'clear' | 'set'; at?: Vec; low?: boolean; walls?: Wall[] } // host only, also handled there
  | { t: 'open'; crate: number }
  | { t: 'take'; crate: number; item: BuyId; leave?: BuyId } // leave: what you put down in its place
  | { t: 'drop'; item: BuyId; yaw?: number; at?: Vec } // at: practice only, where nobody is lined up
  | { t: 'fit'; mod: ModId } // onto the gun in your hands
  | { t: 'unfit'; mod: ModId } // off it, into the bag
  | { t: 'ping'; kind: PingKind; off: Vec } // off: metres from whoever points it out. The host's Field works out where that is for everybody
  | { t: 'face'; id: string; on: boolean } // line this player up with the host, by pointing the phones at each other
  | { t: 'duck'; on: boolean }
  | { t: 'sell'; weapon: WeaponId }
  | { t: 'hold'; weapon: WeaponId }
  | { t: 'buy'; item: BuyId };
export type BuyId = `gun:${WeaponId}` | `ammo:${WeaponId}` | `armor:${ArmorId}` | `power:${PowerId}` | 'bandage' | 'rig' | `mod:${ModId}` | `throw:${Kind}` | `part:${PartId}`;

export type PingKind = 'go' | 'foe' | 'crate';
export type GameEvent =
  | { t: 'ping'; from: string; kind: PingKind; rel: Record<string, Vec> }
  | { t: 'fitted'; id: string; mod: ModId; on: boolean }
  | { t: 'hit'; from: string; to: string; damage: number; zone: Zone; armor: boolean; out: boolean; weapon: WeaponId | Kind; points: number; streak: number; cause?: 'bleed' | 'ring'; ducked?: boolean }
  | { t: 'level'; id: string; level: number }
  | { t: 'dressed'; id: string }
  | { t: 'down'; id: string; rel?: Record<string, Vec> }
  | { t: 'revived'; id: string; by: string }
  | { t: 'zone'; side: string }
  | { t: 'covered'; id: string; from: string; kind: Kind }
  | { t: 'foul'; id: string; why: 'walk' | 'shoot'; warning: boolean }
  | { t: 'made'; id: string }
  | { t: 'found'; id: string; rounds: number }
  // yaw and pitch: which way it went. rel: where the shooter is, seen from each player.
  | { t: 'shot'; from: string; weapon: WeaponId; quiet?: boolean; yaw?: number; pitch?: number; hit?: string[]; rel?: Record<string, Vec> }
  | { t: 'grenade'; n: number; kind: Kind; from: string; path: Flight; rel: Record<string, Vec> }
  | { t: 'boom'; n: number; kind: Kind }
  | { t: 'flashed'; from: string; to: string; power: number }
  | { t: 'back'; id: string; left: number }
  | { t: 'bought'; id: string; item: BuyId }
  | { t: 'refused'; id: string; why: string }
  | { t: 'aligned'; id: string; turn: number; spot: Vec } // how that phone has to change to agree with the host's
  | { t: 'shielded'; from: string; to: string } // a good shot at someone who only just came in
  | { t: 'opened'; id: string; crate: number; at: Vec }
  | { t: 'took'; id: string; crate: number; item: BuyId; left?: BuyId }
  | { t: 'dropped'; id: string; crate: number; item: BuyId }
  | { t: 'drop'; crate: number; at: Vec }
  | { t: 'ring'; stage: number; what: 'soon' | 'moving' }
  | { t: 'land'; land: Land | null }
  | { t: 'start' }
  | { t: 'over' };

export const newMatch = (): Match => ({ phase: 'lobby', mode: 'solo', real: false, film: true, goal: 'tags', loot: false, plan: [], lining: null, crates: [], nextCrate: 0, nextDrop: 0, crateNo: 0, area: 14, sized: false, ring: null, theme: 'frost', useWalls: false, walls: [], spots: {}, corner: null, indoor: false, facing: null, radius: 8, still: false, zone: freshZone(0), minutes: 5, goAt: 0, endsAt: 0, now: 0, players: {} });

const starterGuns = (): Player['guns'] => ({ pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve } });

function freshStats() {
  return {
    health: RULES.health, armor: 0, points: RULES.startPoints, score: 0, tags: 0, outs: 0, shots: 0, hits: 0,
    headshots: 0, mods: [] as ModId[], guns: starterGuns(), held: 'pistol' as WeaponId, nextShotAt: 0, reloadUntil: 0, outUntil: 0,
    safeUntil: 0, dead: false, bleed: 0, bledAt: 0, bledBy: '', hurtArm: false, hurtLeg: false, bandages: RULES.startBandages, parts: Object.fromEntries(PART_ORDER.map((k) => [k, PARTS[k].start])) as Record<PartId, number>, busy: 'dress' as Player['busy'], busyUntil: 0, downAt: 0, upAt: 0, helpUntil: 0, fair: false, helping: '', helpAt: 0, zoneMs: 0, watching: '', downWalk: -1, warned: false, pulls: 0, fellAt: 0, rig: 0,
    ringAt: 0, streak: 0, bestStreak: 0, longest: 0, zones: Object.fromEntries(ZONE_ORDER.map((z) => [z, 0])) as Record<Zone, number>, dryAt: 0, powers: {}, throws: Object.fromEntries(KINDS.map((k) => [k, THROWN[k].start])) as Record<Kind, number>, nextThrowAt: 0,
  };
}

const cleanName = (n: unknown) => String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Player';
const cleanLook = (l: unknown): number[] | null =>
  Array.isArray(l) && l.length > 0 && l.length <= 64 && l.every((v) => typeof v === 'number' && Number.isFinite(v)) ? l : null;

export function join(m: Match, id: string, name: string): boolean {
  const old = m.players[id];
  if (old) { old.online = true; old.name = cleanName(name); return true; }
  if (Object.keys(m.players).length >= RULES.maxPlayers) return false;
  const all = Object.values(m.players);
  const team = m.mode === 'teams' ? (all.filter((p) => p.team === 1).length <= all.filter((p) => p.team === 2).length ? 1 : 2) : 0;
  m.players[id] = { id, name: cleanName(name), team, look: null, online: true, placed: false, inZone: false, ...freshStats() };
  return true;
}

export function leave(m: Match, id: string) {
  const p = m.players[id];
  if (!p) return;
  if (m.phase === 'lobby') delete m.players[id];
  else p.online = false; // keep the score in case they reconnect
}

export function setMode(m: Match, mode: Match['mode']) {
  if (m.phase === 'live') return;
  m.mode = mode;
  Object.values(m.players).forEach((p, i) => { p.team = mode === 'teams' ? ((i % 2) + 1) as 1 | 2 : 0; });
}

/** `lead` is how long everyone counts down first. The match's own clocks start after it. */
export function start(m: Match, at: number, lead = 0): GameEvent[] {
  const now = at + lead;
  m.phase = 'live'; m.lining = null; m.plan = [];
  m.now = at; m.goAt = now;
  m.endsAt = now + m.minutes * 60000;
  m.zone = freshZone(now);
  const r = playReach(m);
  m.crates = []; m.crateNo = 0; m.nextCrate = now + LOOT.aroundMs; m.nextDrop = now + LOOT.dropMs * 0.6;
  m.ring = m.goal === 'last' ? newRing(r, now, m.minutes * 60000) : null;
  for (const id of Object.keys(m.players)) {
    if (!m.players[id].online) { delete m.players[id]; continue; }
    Object.assign(m.players[id], freshStats(), { safeUntil: now + RULES.spawnShieldMs });
  }
  const mine = ground.plan.filter((t) => t.kind !== 'drop' && Math.hypot(...t.at) <= r);
  if (hasLoot(m) && mine.length) for (const t of mine) addCrate(m, now, false, t);
  else if (hasLoot(m)) for (let n = Object.keys(m.players).length + (r > 10 ? 4 : 1); n > 0; n--) addCrate(m, now, false);
  return [{ t: 'start' }];
}
/** Main can say where a crate may stand: practice checks the real room, and matches keep them out of buildings. */
export const ground: { ok?: (p: Vec) => boolean; blocks: Vec[][]; plan: Placed[] } = { blocks: [], plan: [] }; // plan: the map the host made. Only the host's phone has it
export const playReach = (m: Match) => (m.sized ? m.area : reachOf(m.useWalls ? m.walls : [], m.area));
/** A free place on the host's map. Null when they are all in use or outside the circle, undefined when the map has none of this sort. */
function planned(m: Match, drop: boolean): Placed | null | undefined {
  const all = ground.plan.filter((t) => (t.kind === 'drop') === drop); if (!all.length) return undefined;
  const far = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]), free = all.filter((t) => far(t.at, [0, 0]) <= playReach(m) && (!m.ring || far(t.at, m.ring.at) <= m.ring.r) && m.crates.every((c) => far(c.at, t.at) > 0.4));
  return free[Math.floor(Math.random() * free.length)] ?? null;
}
export function addCrate(m: Match, now: number, drop: boolean, set?: Placed): Crate | null {
  const walls = m.useWalls ? m.walls : [], full = playReach(m), g = m.ring, mine = set ?? planned(m, drop);
  const at = mine !== undefined ? mine && ([...mine.at] as Vec) : placeCrate({ walls, r: g ? Math.min(full, g.to.r) : full, at: g && g.stage > 0 ? g.to.at : undefined, taken: m.crates.map((c) => c.at), blocks: m.indoor ? [] : ground.blocks, ok: ground.ok });
  if (!at) return null;
  const c: Crate = { id: ++m.crateNo, at, drop, items: mine ? contents(mine.kind) : fill(drop), openAt: 0, by: '', landAt: drop ? now + LOOT.fallMs : 0, emptyAt: 0 };
  m.crates.push(c); return c;
}
function runLoot(m: Match, now: number, out: GameEvent[]) {
  m.crates = m.crates.filter((c) => !c.emptyAt || now - c.emptyAt < LOOT.clearMs);
  const full = m.crates.filter((c) => !c.emptyAt && !c.pile).length, want = Math.max(Object.values(m.players).filter((p) => !p.dead).length + 2, ground.plan.filter((t) => t.kind !== 'drop').length);
  if (now >= m.nextCrate) { m.nextCrate = now + LOOT.aroundMs; if (full < want) addCrate(m, now, false); }
  if (now >= m.nextDrop) { m.nextDrop = now + LOOT.dropMs; const c = full < 14 && addCrate(m, now, true); if (c) out.push({ t: 'drop', crate: c.id, at: c.at }); }
}
/** Rough tracking gets the benefit of the doubt. */
export const outsideRing = (m: Match, id: string) => { const s = m.spots[id], g = m.ring; return !!s && !!g && Math.hypot(s[0] - g.at[0], s[1] - g.at[1]) > g.r + (s[2] < 1 ? 0.15 : 2.5); };
function runCircle(m: Match, now: number, out: GameEvent[]) {
  const was = m.ring!, moving = now >= was.moveAt;
  if (moving && m.now < was.moveAt) out.push({ t: 'ring', stage: was.stage, what: 'moving' });
  if (now >= was.moveAt - 10000 && m.now < was.moveAt - 10000) out.push({ t: 'ring', stage: was.stage, what: 'soon' });
  m.ring = runRing(was, now, m.minutes * 60000, playReach(m) * 1.12 + 0.4);
  for (const p of Object.values(m.players)) {
    if (p.outUntil || p.dead || !p.online || p.safeUntil > now || !outsideRing(m, p.id)) { p.ringAt = 0; continue; }
    if (p.ringAt) p.health -= (STAGES[m.ring.stage].hurt * Math.min(500, now - p.ringAt)) / 1000;
    p.ringAt = now;
    if (p.health <= 0) out.push(...knockOut(m, p, now, false), { t: 'hit', from: p.id, to: p.id, damage: 0, zone: 'chest', armor: false, out: true, weapon: 'pistol', points: 0, streak: 0, cause: 'ring' });
  }
}

export const powered = (p: Player, id: PowerId, now: number) => (p.powers[id] ?? 0) > now;
export const levelOf = (score: number) => LEVELS.filter((n) => score >= n).length;
/** Everything they carry, in kilograms. */
export function loadOf(p: Player): number {
  let kg = p.armor * ARMOR_KG + p.bandages * BANDAGE.kg;
  for (const id of Object.keys(p.guns) as WeaponId[]) kg += WEAPONS[id].kg + (p.guns[id]!.mag + p.guns[id]!.reserve) * WEAPONS[id].roundKg;
  for (const k of KINDS) kg += p.throws[k] * THROWN[k].kg;
  for (const m of [...p.mods, ...Object.values(p.guns).flatMap((g) => g.on ?? [])]) kg += MODS[m].kg;
  for (const k of PART_ORDER) kg += p.parts[k] * PARTS[k].kg;
  return kg;
}
export const carryLimit = (p: Player) => RULES.carryKg + (levelOf(p.score) - 1) * RULES.levelKg + PACKS.slice(0, p.rig).reduce((n, k) => n + k.kg, 0);
/** 0 until the load passes 70% of the limit, then up to 1. */
export const burden = (p: Player) => Math.max(0, Math.min(1, (loadOf(p) / carryLimit(p) - 0.7) / 0.3));
export const reloadTime = (p: Player, now: number) => tuned(p.held, p.guns[p.held]?.on).reloadMs * (powered(p, 'rapid', now) ? 0.5 : 1) * (p.hurtArm ? 1.3 : 1) * (1 + burden(p) * 0.2);
/** Pays a player, and says so when it lifts them a level. */
function pay(p: Player, points: number, events: GameEvent[]) {
  const was = levelOf(p.score);
  p.points += points; p.score += points;
  const level = levelOf(p.score);
  if (level > was) events.push({ t: 'level', id: p.id, level });
}
export const areEnemies = (a: Player, b: Player) => a.id !== b.id && (a.team === 0 || a.team !== b.team);

/** Leaving a round in the chamber while swapping magazines gives one extra. Realistic rules drop what was left in the old one. */
function reloaded(p: Player, real: boolean) {
  const gun = p.guns[p.held]!, w = tuned(p.held, gun.on), chamber = w.chamber && gun.mag > 0 ? 1 : 0, kept = real && p.held !== 'shotgun' ? chamber : gun.mag;
  const take = Math.min(w.mag + chamber - kept, gun.reserve);
  return { mag: kept + take, reserve: gun.reserve - take };
}
function finishReload(p: Player, real: boolean) {
  Object.assign(p.guns[p.held]!, reloaded(p, real));
  p.reloadUntil = 0;
}
/** Ducking only helps once you are properly down. */
const isDown = (p: Player, now: number) => p.downAt > 0 && now - p.downAt >= DUCK.settleMs;
/** With realistic rules your own side can be hit too. */
const canHit = (m: Match, a: Player, b: Player) => areEnemies(a, b) || (m.real && a.id !== b.id);

/** Moves the clock: reloads finish, players come back, the match ends. */
export function tick(m: Match, now: number): GameEvent[] {
  const out: GameEvent[] = [];
  if (m.phase === 'live' && now < m.goAt) { m.now = now; return out; }
  if (m.phase === 'live' && m.ring) runCircle(m, now, out);
  m.now = now;
  if (m.phase !== 'live') return out;
  if (hasLoot(m)) runLoot(m, now, out);
  for (const p of Object.values(m.players)) {
    if (p.dead) continue;
    if (p.bleed && !p.outUntil) {
      p.health -= (p.bleed * Math.max(0, now - p.bledAt)) / 1000;
      p.bledAt = now;
      if (p.health <= 0) {
        const by = m.players[p.bledBy], events: GameEvent[] = [], earned = by && areEnemies(by, p) ? RULES.tagPoints : 0;
        out.push(...knockOut(m, p, now, earned > 0));
        if (earned) { by.tags++; pay(by, earned, events); }
        out.push({ t: 'hit', from: by?.id ?? p.id, to: p.id, damage: 0, zone: 'chest', armor: false, out: true, weapon: 'pistol', points: earned, streak: 0, cause: 'bleed' }, ...events);
        continue;
      }
    }
    if (p.helpUntil && !helperOf(m, p) && (now >= p.helpUntil || !mates(m, p).length)) loseLife(m, p, now);
    if (p.busyUntil && p.busy === 'revive' && (now - p.helpAt > REVIVE.staleMs || !m.players[p.helping]?.helpUntil)) p.busyUntil = 0;
    if (p.busyUntil && now >= p.busyUntil) {
      p.busyUntil = 0;
      if (p.busy === 'dress') { p.bleed = 0; p.hurtArm = p.hurtLeg = false; p.bandages--; out.push({ t: 'dressed', id: p.id }); }
      else if (p.busy === 'revive') {
        const q = m.players[p.helping];
        q.helpUntil = 0; q.outUntil = 0; q.health = REVIVE.health; q.safeUntil = now + 1500;
        out.push({ t: 'revived', id: q.id, by: p.id });
        if (q.fair) pay(p, REVIVE.points, out);
      } else { for (const k of PART_ORDER) p.parts[k]--; p.throws.fire++; out.push({ t: 'made', id: p.id }); }
    }
    if (p.downAt && now - p.downAt >= DUCK.maxMs) { p.downAt = 0; p.upAt = now; }
    if (p.reloadUntil && now >= p.reloadUntil) finishReload(p, m.real);
    // In a zone match you walk out before you come back, so nobody appears on top of it.
    if (p.outUntil && now >= p.outUntil && !(m.goal === 'zone' && !m.still && p.inZone)) {
      p.outUntil = 0;
      p.health = RULES.health;
      p.safeUntil = now + RULES.spawnShieldMs;
      // Nobody comes back without a way to shoot.
      p.guns.pistol!.mag = WEAPONS.pistol.mag; p.guns.pistol!.reserve = Math.max(p.guns.pistol!.reserve, WEAPONS.pistol.mag * 2);
      p.bandages = Math.max(p.bandages, 1);
      out.push({ t: 'back', id: p.id, left: livesOf(m) - p.outs });
    }
    // No rounds and no money would leave them stuck, so a few loose rounds turn up.
    const dry = !p.outUntil && (m.goal === 'last' || p.points < WEAPONS.pistol.ammoPrice) && Object.values(p.guns).every((g) => g.mag + g.reserve <= 0);
    if (!dry) p.dryAt = 0;
    else if (!p.dryAt) p.dryAt = now;
    else if (now - p.dryAt >= RULES.scrapMs) { p.guns.pistol!.reserve += RULES.scrapRounds; p.dryAt = 0; out.push({ t: 'found', id: p.id, rounds: RULES.scrapRounds }); }
  }
  for (const p of Object.values(m.players)) if (p.watching && !mayWatch(m, p, m.players[p.watching])) p.watching = '';
  if (m.goal === 'zone') runZone(m, now, out);
  const all = Object.values(m.players), alive = all.filter((p) => !p.dead), sides = new Set(alive.map((p) => p.team || p.id));
  const settled = sides.size <= 1 && all.some((p) => p.dead);
  if (settled) for (const p of alive) { pay(p, RULES.survivorPoints, out); if (m.goal === 'zone') m.zone.held[sideOf(p)] = zoneTarget(m) * 1000; }
  const taken = m.goal === 'zone' && Object.values(m.zone.held).some((ms) => ms >= zoneTarget(m) * 1000);
  if (settled || taken || now >= m.endsAt) { m.phase = 'over'; out.push({ t: 'over' }); }
  return out;
}

function runZone(m: Match, now: number, out: GameEvent[]) {
  const z = m.zone, ms = Math.min(500, Math.max(0, now - z.at)), inside = Object.values(m.players).filter((p) => p.inZone && p.online && !p.outUntil), sides = [...new Set(inside.map(sideOf))];
  z.at = now;
  z.fought = sides.length > 1;
  if (sides.length !== 1) { z.progress = z.fought ? z.progress : Math.max(0, z.progress - ms / ZONE.takeMs); if (!z.progress) z.taking = ''; return; }
  const [side] = sides;
  if (z.holder !== side) {
    if (z.taking !== side) { z.taking = side; z.progress = 0; }
    z.progress += ms / ZONE.takeMs;
    if (z.progress < 1) return;
    z.holder = side; z.taking = ''; z.progress = 0;
    out.push({ t: 'zone', side });
    for (const p of inside) pay(p, ZONE.takePoints, out);
    return;
  }
  z.taking = ''; z.progress = 0;
  z.held[side] = (z.held[side] ?? 0) + ms;
  for (const p of inside) {
    const before = Math.floor(p.zoneMs / 1000);
    p.zoneMs += ms;
    const seconds = Math.floor(p.zoneMs / 1000) - before;
    if (seconds) pay(p, seconds * ZONE.perSecond, out);
  }
}

/** Teammates still on their feet. */
const mates = (m: Match, p: Player) => (m.mode === 'teams' ? Object.values(m.players).filter((q) => q.id !== p.id && q.team === p.team && q.online && !q.outUntil) : []);
/** Only players out of lives watch, and in team matches only their own side, so nobody can call out where the enemy is. */
export const mayWatch = (m: Match, p: Player, q?: Player) => !!q && m.film && m.phase === 'live' && p.dead && q.id !== p.id && q.online && !q.dead && (m.mode !== 'teams' || q.team === p.team);
/** Called with each phone's footsteps: walking off while down is against the rules. */
export function footsteps(m: Match, id: string, walked: number, now: number): GameEvent[] {
  const p = m.players[id];
  if (m.phase !== 'live' || !p?.helpUntil || now - p.fellAt < FAIR.graceMs) return []; // time to stop running
  if (p.downWalk < 0) p.downWalk = walked;
  const metres = walked - p.downWalk;
  if (metres >= FAIR.metres) { loseLife(m, p, now); return [{ t: 'foul', id, why: 'walk', warning: false }]; }
  if (metres >= FAIR.warnAt && !p.warned) { p.warned = true; return [{ t: 'foul', id, why: 'walk', warning: true }]; }
  return [];
}

/** Whoever is getting this player up right now. */
export const helperOf = (m: Match, p: Player) => Object.values(m.players).find((q) => q.busyUntil > 0 && q.busy === 'revive' && q.helping === p.id);

/** Out of health. With a teammate around you go down and can be helped; otherwise it costs a life. */
function knockOut(m: Match, p: Player, now: number, fair: boolean): GameEvent[] {
  p.health = 0; p.bleed = 0; p.hurtArm = p.hurtLeg = false; p.busyUntil = 0; p.downAt = 0; p.reloadUntil = 0; p.powers = {}; p.streak = 0; p.downWalk = -1; p.warned = false; p.pulls = 0; p.fellAt = now;
  if (!mates(m, p).length) { loseLife(m, p, now); return []; }
  p.fair = fair;
  p.helpUntil = now + REVIVE.waitMs;
  p.outUntil = 1e15; // out of the fight until helped up or the wait ends
  return [{ t: 'down', id: p.id }];
}
function loseLife(m: Match, p: Player, now: number) {
  p.helpUntil = 0;
  p.outs++;
  p.dead = p.outs > livesOf(m);
  p.outUntil = p.dead ? 1e15 : now + RULES.respawnMs;
  // Out for good in last one standing: whatever they carried stays where they fell.
  const at = m.spots[p.id]; if (!p.dead || m.goal !== 'last' || !at) return;
  const items: BuyId[] = (Object.keys(p.guns) as WeaponId[]).filter((g) => g !== 'pistol').flatMap((g): BuyId[] => [`gun:${g}`, `ammo:${g}`]);
  items.push('ammo:pistol'); if (p.bandages) items.push('bandage'); for (const k of BELT) if (p.throws[k]) items.push(`throw:${k}`); for (const x of new Set([...p.mods, ...Object.values(p.guns).flatMap((g) => g.on ?? [])])) items.push(`mod:${x}`);
  m.crates.push({ id: ++m.crateNo, at: [at[0], at[1]], drop: false, items: items.slice(0, 9), openAt: now, by: p.id, landAt: 0, emptyAt: 0 });
}

export function act(m: Match, id: string, a: Action, now: number): GameEvent[] {
  const p = m.players[id];
  if (!p || !a) return [];
  const refuse = (why: string): GameEvent[] => [{ t: 'refused', id, why }];

  if (a.t === 'scan') { if (m.phase !== 'live' && m.players[a.id]) m.players[a.id].look = cleanLook(a.look); return []; }
  if (a.t === 'team') { if (m.phase === 'lobby' && m.mode === 'teams' && (a.team === 1 || a.team === 2)) p.team = a.team; return []; }
  if (m.phase !== 'live' || now < m.goAt) return [];
  if (a.t === 'watch') { if (a.id === '' || mayWatch(m, p, m.players[a.id])) p.watching = a.id; return []; }
  if (p.dead) return [];
  if (a.t === 'buy' && m.goal === 'last') return refuse('Everything comes from crates in this match');
  if (a.t === 'buy') return buy(p, a.item, now, refuse);
  if (a.t === 'sell') {
    if (a.weapon === 'pistol' || !p.guns[a.weapon]) return [];
    for (const x of p.guns[a.weapon]!.on ?? []) stow(p, x);
    delete p.guns[a.weapon];
    p.points += Math.floor(WEAPONS[a.weapon].price / 2);
    if (p.held === a.weapon) { p.held = 'pistol'; p.reloadUntil = 0; }
    return [];
  }
  if (a.t === 'giveup') { if (p.helpUntil) loseLife(m, p, now); return []; }
  if (a.t === 'pull') {
    if (!p.outUntil || p.dead || now - p.fellAt < FAIR.graceMs || p.pulls >= FAIR.pulls) return []; // called out once per time out
    p.pulls++;
    if (p.pulls === 1) return [{ t: 'foul', id: p.id, why: 'shoot', warning: true }];
    if (p.pulls < FAIR.pulls) return [];
    p.points = Math.max(0, p.points - FAIR.fine);
    return [{ t: 'foul', id: p.id, why: 'shoot', warning: false }];
  }
  if (p.outUntil) return [];
  const busy = p.busyUntil ? p.busy : null;
  if (a.t === 'dress') { // more urgent than anything else
    if (p.bleed && p.bandages > 0 && busy !== 'dress') { p.busy = 'dress'; p.busyUntil = now + BANDAGE.ms; p.reloadUntil = 0; }
    return [];
  }
  if (a.t === 'revive') {
    if (!a.on) { if (busy === 'revive') p.busyUntil = 0; return []; }
    const close = (Array.isArray(a.near) ? a.near : []).filter((n) => { const q = m.players[n?.id]; return !!q && q.helpUntil > 0 && !areEnemies(p, q) && n.metres <= REVIVE.reach && (busy !== 'revive' || q.id === p.helping); }).sort((x, y) => x.metres - y.metres)[0];
    if (!close) return busy === 'revive' ? [] : refuse(`Get within ${REVIVE.reach} m and point your camera at them`);
    p.helpAt = now;
    if (busy) return [];
    if (helperOf(m, m.players[close.id])) return refuse('Somebody is already helping them');
    p.helping = close.id; p.busy = 'revive'; p.busyUntil = now + REVIVE.ms; p.reloadUntil = 0; p.downAt = 0;
    return [];
  }
  if (a.t === 'duck') {
    if (!a.on) { if (p.downAt) { p.downAt = 0; p.upAt = now; } }
    else if (!p.downAt && now - p.upAt >= DUCK.restMs) p.downAt = now;
    return [];
  }
  if (a.t === 'open' || a.t === 'take') {
    const c = m.crates.find((x) => x.id === a.crate), s = m.spots[id]; if (!c || now < c.landAt) return [];
    if (!m.still && (!s || Math.hypot(c.at[0] - s[0], c.at[1] - s[1]) > (s[2] < 1 ? LOOT.reach : LOOT.rough) + 0.5)) return refuse('Get closer to the crate');
    if (a.t === 'open') { if (c.openAt) return []; c.openAt = now; c.by = id; pay(p, 5, []); return [{ t: 'opened', id, crate: c.id, at: c.at }]; }
    const n = c.items.indexOf(a.item); if (n < 0) return refuse('Somebody else got it');
    if (!c.openAt || now - c.openAt < LOOT.liftMs) return [];
    const rounds = c.left?.[a.item], why = cantTake(p, a.item, now, rounds), left = why && a.leave && a.leave !== a.item && canDrop(p, a.leave) ? a.leave : undefined;
    if (why && (!left || cantTake(without(p, left), a.item, now, rounds))) return refuse(why);
    c.items.splice(n, 1); if (c.left) delete c.left[a.item];
    if (left) into(c, left, putDown(p, left));
    if (!c.items.length) c.emptyAt = now;
    give(p, a.item, now, rounds);
    return [{ t: 'took', id, crate: c.id, item: a.item, ...(left ? { left } : {}) }];
  }
  if (a.t === 'drop') {
    const s = m.spots[id], from = s ? ([s[0], s[1]] as Vec) : m.still && Array.isArray(a.at) && a.at.length === 2 && a.at.every((n) => Number.isFinite(n) && Math.abs(n) < 200) ? a.at : null;
    if (!hasLoot(m) || !canDrop(p, a.item)) return []; if (!from) return refuse('Line up your phone first');
    let c = m.crates.find((x) => !x.emptyAt && x.openAt > 0 && Math.hypot(x.at[0] - from[0], x.at[1] - from[1]) < LOOT.reach);
    if (!c) {
      if (m.crates.length >= 40) return refuse('Too much is lying around already');
      const ahead: Vec = Number.isFinite(a.yaw) ? [from[0] - Math.sin(a.yaw!) * 0.8, from[1] + Math.cos(a.yaw!) * 0.8] : from, at = m.useWalls && wallBetween(m.walls, from, ahead) ? from : ahead;
      c = { id: ++m.crateNo, at: [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100], drop: false, items: [], openAt: now - LOOT.liftMs, by: id, landAt: 0, emptyAt: 0, pile: true }; m.crates.push(c);
    }
    into(c, a.item, putDown(p, a.item)); return [{ t: 'dropped', id, crate: c.id, item: a.item }];
  }
  if (a.t === 'fit') {
    if (!Array.isArray(p.mods) || !p.mods.includes(a.mod) || p.reloadUntil) return [];
    if (!fitsOn(a.mod, p.held)) return refuse(`${MODS[a.mod].name} does not fit the ${WEAPONS[p.held].name}`);
    p.mods.splice(p.mods.indexOf(a.mod), 1); fit(p, p.held, a.mod); return [{ t: 'fitted', id, mod: a.mod, on: true }];
  }
  if (a.t === 'unfit') {
    const g = p.guns[p.held]!; if (!g.on?.includes(a.mod) || p.reloadUntil) return [];
    if (p.mods.length >= SPARE_MODS) return refuse('No room in your bag for it');
    unfit(p, p.held, a.mod); p.mods.push(a.mod); return [{ t: 'fitted', id, mod: a.mod, on: false }];
  }
  if (a.t === 'make') {
    if (busy) return [];
    if (!canMake(p)) return refuse(p.throws.fire >= THROW.made ? 'You have enough molotovs' : 'You need a bottle, a rag and lighter fluid');
    p.busy = 'make'; p.busyUntil = now + MAKE_MS; p.reloadUntil = 0;
    return [];
  }

  if (a.t === 'hold') {
    if (p.guns[a.weapon]) { p.held = a.weapon; p.reloadUntil = 0; p.busyUntil = 0; p.nextShotAt = Math.max(p.nextShotAt, now + 250); }
    return [];
  }
  const w = WEAPONS[p.held];
  const gun = p.guns[p.held]!;
  if (a.t === 'reload') {
    if (!p.reloadUntil && !p.busyUntil && gun.mag < w.mag && gun.reserve > 0) {
      if (reloaded(p, m.real).mag <= gun.mag) return refuse('A fresh magazine would hold less');
      p.reloadUntil = now + reloadTime(p, now);
    }
    return [];
  }
  if (a.t === 'fire') return fire(m, p, a, now);
  return [];
}

function fire(m: Match, p: Player, a: Extract<Action, { t: 'fire' }>, now: number): GameEvent[] {
  const gun = p.guns[p.held]!, w = tuned(p.held, gun.on);
  const gap = 60000 / w.rpm;
  // Messages bunch up on the network, so allow a small burst but keep the average rate honest.
  if (a.weapon !== p.held || p.reloadUntil || p.busyUntil || p.downAt || gun.mag <= 0 || now < p.nextShotAt - Math.max(120, gap * 1.5)) return [];
  p.nextShotAt = Math.max(p.nextShotAt, now) + gap;
  gun.mag--;
  p.shots++;
  p.safeUntil = 0; // shooting ends your own spawn protection
  const events: GameEvent[] = [{ t: 'shot', from: p.id, weapon: p.held, ...(gun.on?.includes('quiet') ? { quiet: true } : {}) }];

  const pellets = Array.isArray(a.pellets) ? a.pellets.slice(0, w.pellets) : [];
  const byTarget = new Map<string, { raw: number; zone: Zone; metres: number }>();
  const fresh = pellets.map((x) => m.players[x.targetId]).find((q) => q?.online && !q.outUntil && q.safeUntil > now && canHit(m, p, q)); if (fresh) events.push({ t: 'shielded', from: p.id, to: fresh.id });
  for (const pel of pellets) {
    const target = m.players[pel.targetId];
    if (!target || !target.online || target.outUntil || target.safeUntil > now || !canHit(m, p, target)) continue;
    if (!ZONE_ORDER.includes(pel.zone)) continue;
    const metres = Number.isFinite(pel.metres) ? Math.max(0, pel.metres) : 100;
    const sum = byTarget.get(target.id) ?? { raw: 0, zone: pel.zone, metres };
    sum.raw += damageAt(w, pel.zone, metres) * (m.real ? RULES.realDamage : 1);
    if (ZONES[pel.zone].points > ZONES[sum.zone].points) sum.zone = pel.zone; // a spread of pellets counts as its best one
    byTarget.set(target.id, sum);
  }
  if (!byTarget.size) { p.streak = 0; return events; }
  p.hits++;
  p.bestStreak = Math.max(p.bestStreak, ++p.streak);

  for (const [targetId, { raw, zone, metres }] of byTarget) {
    p.zones[zone]++;
    if (metres < 100) p.longest = Math.max(p.longest, metres);
    events.push(...hurt(m, p, m.players[targetId], raw, zone, p.held, now));
  }
  return events;
}

export const canMake = (p: Player) => p.throws.fire < THROW.made && PART_ORDER.every((k) => p.parts[k] > 0);
export const onBelt = (p: Player) => BELT.reduce((n, k) => n + p.throws[k], 0);
/** Takes an attachment off. Rounds a smaller magazine can't hold go back in the pouch. */
function unfit(p: Player, w: WeaponId, x: ModId) {
  const g = p.guns[w]!; g.on = g.on!.filter((y) => y !== x);
  const most = tuned(w, g.on).mag + (WEAPONS[w].chamber ? 1 : 0); if (g.mag > most) { g.reserve += g.mag - most; g.mag = most; }
}
/** Puts one on. Whatever was in that place goes in the bag; the one coming out of it always leaves room. */
function fit(p: Player, w: WeaponId, x: ModId) {
  const g = p.guns[w]!, old = g.on?.find((y) => MODS[y].place === MODS[x].place);
  if (old) { unfit(p, w, old); stow(p, old); } g.on = [...(g.on ?? []), x];
}
const stow = (p: Player, x: ModId) => { if (p.mods.length < SPARE_MODS && !p.mods.includes(x)) p.mods.push(x); };
/** Could it go straight on the gun in your hands? */
const readyFor = (p: Player, x: ModId) => fitsOn(x, p.held) && !p.reloadUntil && !p.guns[p.held]!.on?.some((y) => MODS[y].place === MODS[x].place);

/** Takes one grenade from the player if they may throw right now. */
export function useThrow(m: Match, id: string, kind: Kind, now: number): boolean {
  const p = m.players[id];
  if (!p || !THROWN[kind] || m.phase !== 'live' || now < m.goAt || p.outUntil || p.downAt || p.throws[kind] < 1 || now < p.nextThrowAt) return false;
  p.throws[kind]--;
  p.nextThrowAt = now + 900;
  p.reloadUntil = 0;
  p.busyUntil = 0;
  p.safeUntil = 0;
  return true;
}

/** A grenade goes off, or a fire burns. It reaches enemies and whoever threw it. */
export function blast(m: Match, from: string, kind: Kind, near: { id: string; metres: number; covered?: Cover }[], now: number): GameEvent[] {
  const p = m.players[from], k = THROWN[kind];
  if (!p || m.phase !== 'live' || kind === 'smoke') return []; // smoke hurts nobody
  const events: GameEvent[] = [];
  for (const { id, metres, covered } of near) {
    const target = m.players[id];
    if (!target || !target.online || target.outUntil || target.safeUntil > now || metres >= k.radius) continue;
    if (id !== from && !canHit(m, p, target)) continue;
    if (covered === 'wall' || (covered === 'low' && isDown(target, now))) { if (kind !== 'fire') events.push({ t: 'covered', id, from, kind }); continue; }
    const ducked = kind !== 'fire' && isDown(target, now); // getting low is no help against flames
    if (kind === 'flash') { events.push({ t: 'flashed', from, to: id, power: (1 - (metres / k.radius) * 0.7) * (ducked ? DUCK.flash : 1) }); if (areEnemies(p, target)) pay(p, 10, events); }
    else events.push(...hurt(m, p, target, kind === 'fire' ? k.damage : k.damage * (1 - metres / k.radius) * (ducked ? DUCK.blast : 1), 'chest', kind, now, ducked));
  }
  return events;
}

function hurt(m: Match, p: Player, target: Player, raw: number, zone: Zone, weapon: WeaponId | Kind, now: number, ducked = false): GameEvent[] {
  const self = !areEnemies(p, target), // no reward for hurting yourself or your own side
    gun = weapon in WEAPONS ? WEAPONS[weapon as WeaponId] : null, z = ZONES[zone];
  const damage = Math.round(raw * (powered(p, 'damage', now) ? 1.5 : 1) * (powered(target, 'shield', now) ? 0.5 : 1));
  // A vest covers the chest and gut, nothing else.
  const covered = zone === 'chest' || zone === 'gut', soaked = covered ? Math.min(target.armor, Math.round(damage * (gun?.soak ?? 0.6))) : 0;
  target.armor -= soaked;
  const dealt = Math.min(target.health, damage - soaked);
  target.health -= dealt;
  const isOut = target.health <= 0;
  // Good aim pays: by where it lands, and more for every hit in a row.
  let earned = self ? 0 : gun ? Math.round(z.points * (1 + Math.min(RULES.streakMax, Math.max(0, p.streak - 1)) * RULES.streakStep)) : weapon === 'fire' ? 5 : 20;
  const fell: GameEvent[] = [];
  if (isOut) {
    fell.push(...knockOut(m, target, now, !self));
    if (!self) { p.tags++; earned += RULES.tagPoints; }
    if (zone === 'head') { p.headshots++; earned += RULES.headshotBonus; }
  } else if (dealt > 0 && weapon !== 'fire') { // burns don't bleed
    if (!target.bleed) target.bledAt = now;
    target.bleed = Math.min(RULES.maxBleed, target.bleed + z.bleed * Math.max(0.4, Math.min(1.2, dealt / 25)));
    target.bledBy = p.id;
    if (zone === 'arm' || zone === 'hand') target.hurtArm = true;
    if (zone === 'leg' || zone === 'foot') target.hurtLeg = true;
  }
  const events: GameEvent[] = [{ t: 'hit', from: p.id, to: target.id, damage: dealt + soaked, zone, armor: soaked > 0, out: isOut, weapon, points: earned, streak: gun ? p.streak : 0, ...(ducked && { ducked }) }, ...fell];
  pay(p, earned, events);
  return events;
}

export function priceOf(item: BuyId, p?: Player): number {
  if (item === 'rig') return PACKS[p?.rig ?? 0]?.price ?? Infinity;
  const [kind, id] = item.split(':');
  if (kind === 'gun') return WEAPONS[id as WeaponId]?.price ?? Infinity;
  if (kind === 'ammo') return WEAPONS[id as WeaponId]?.ammoPrice ?? Infinity;
  if (kind === 'armor') return ARMOR[id as ArmorId]?.price ?? Infinity;
  if (kind === 'power') return POWERS[id as PowerId]?.price ?? Infinity;
  if (kind === 'throw') return (id !== 'fire' && THROWN[id as Kind]?.price) || Infinity; // molotovs are made, not sold
  if (kind === 'part') return PARTS[id as PartId]?.price ?? Infinity;
  if (kind === 'mod') return MODS[id as ModId]?.price ?? Infinity;
  return item === 'bandage' ? BANDAGE.price : Infinity;
}

/** What buying this adds to the load, in kilograms. */
export function weightOf(item: BuyId, p: Player): number {
  const [kind, id] = item.split(':'), w = WEAPONS[id as WeaponId];
  if (kind === 'gun') return w.kg + (w.mag + w.reserve) * w.roundKg;
  if (kind === 'ammo') return w.crate * w.roundKg;
  if (kind === 'armor') return (ARMOR[id as ArmorId].amount - p.armor) * ARMOR_KG;
  if (kind === 'throw') return THROWN[id as Kind].kg;
  if (kind === 'part') return PARTS[id as PartId].kg;
  if (kind === 'mod') return MODS[id as ModId].kg;
  return item === 'bandage' ? BANDAGE.kg : 0;
}

/** Why this player can't buy the item right now, or null when they can. */
export function cantBuy(p: Player, item: BuyId, now: number): string | null {
  if (p.dead) return 'Out';
  if (item === 'rig' && p.rig >= PACKS.length) return 'Owned';
  const price = priceOf(item, p);
  if (!Number.isFinite(price)) return 'Not for sale';
  const [kind, id] = item.split(':');
  if (kind === 'gun' && p.guns[id as WeaponId]) return 'Owned';
  if (kind === 'gun' && levelOf(p.score) < WEAPONS[id as WeaponId].level) return `Level ${WEAPONS[id as WeaponId].level}`;
  if (kind === 'ammo' && !p.guns[id as WeaponId]) return 'Buy the weapon first';
  if (kind === 'armor' && p.armor >= ARMOR[id as ArmorId].amount) return 'Already wearing it';
  if (kind === 'power' && powered(p, id as PowerId, now)) return 'Active';
  if (item === 'bandage' && p.bandages >= BANDAGE.max) return 'Full';
  if (kind === 'throw' && onBelt(p) >= THROW.belt) return 'Belt full';
  if (kind === 'mod') { const no = noMod(p, id as ModId); if (no) return no; }
  if (kind === 'part' && p.parts[id as PartId] >= PARTS[id as PartId].max) return 'Full';
  const over = loadOf(p) + weightOf(item, p) - carryLimit(p);
  if (over > 0.001 && weightOf(item, p) > 0) return `${Math.max(0.1, over).toFixed(1)} kg over`;
  if (p.points < price) return `Need ${price - p.points} more`;
  return null;
}

const noMod = (p: Player, x: ModId) => (p.mods.includes(x) ? 'In your bag already' : p.mods.length >= SPARE_MODS && !readyFor(p, x) ? 'No room in your bag' : null);
/** Why this player can't pick this up, or null. Found things need no level and no points, but they still weigh something. */
const LEAVES = [...BELT, 'fire'] as const;
export const canDrop = (p: Player, item: BuyId) => { const [kind, id] = String(item).split(':'); return kind === 'gun' ? id !== 'pistol' && Object.hasOwn(p.guns, id) && !!p.guns[id as WeaponId] : kind === 'throw' ? LEAVES.includes(id as 'frag') && p.throws[id as Kind] > 0 : kind === 'mod' ? p.mods.includes(id as ModId) : item === 'bandage' && p.bandages > 0; };
/** Everything this player could put down for somebody else. The pistol stays with you. */
export const dropsOf = (p: Player): BuyId[] => [...(Object.keys(p.guns) as WeaponId[]).map((g): BuyId => `gun:${g}`), ...LEAVES.map((k): BuyId => `throw:${k}`), ...p.mods.map((x): BuyId => `mod:${x}`), 'bandage' as const].filter((i) => canDrop(p, i));
function putDown(p: Player, item: BuyId): Rounds | undefined {
  const [kind, id] = item.split(':');
  if (kind === 'throw') { p.throws[id as Kind]--; return; } if (kind === 'mod') { p.mods = p.mods.filter((x) => x !== id); return; } if (kind !== 'gun') { p.bandages--; return; }
  const g = p.guns[id as WeaponId]!; delete p.guns[id as WeaponId]; if (p.held === id) { p.held = 'pistol'; p.reloadUntil = 0; } return { mag: g.mag, reserve: g.reserve, ...(g.on?.length ? { on: g.on } : {}) };
}
/** Guns keep the rounds they were left with. Two of the same gun in one place become one with all the rounds. */
function into(c: Crate, item: BuyId, rounds?: Rounds) {
  if (!rounds) { c.items.push(item); return; }
  const w = WEAPONS[item.split(':')[1] as WeaponId], had = c.items.includes(item) ? c.left?.[item] ?? { mag: w.mag, reserve: w.reserve } : null;
  if (!had) c.items.push(item); else for (const x of rounds.on ?? []) c.items.push(`mod:${x}`); // its attachments lie beside it
  c.left = { ...c.left, [item]: had ? { ...had, reserve: had.reserve + rounds.mag + rounds.reserve } : rounds };
}
const without = (p: Player, item: BuyId): Player => { const q = { ...p, guns: { ...p.guns }, throws: { ...p.throws } }; putDown(q, item); return q; };
/** What you would put down to make room for this. Null when nothing you carry would help, or there is room already. */
export function swapFor(p: Player, item: BuyId, now: number, rounds?: Rounds): BuyId | null {
  const [kind, id] = item.split(':'); if (!cantTake(p, item, now, rounds)) return null;
  const guns = (Object.keys(p.guns) as WeaponId[]).sort((a, b) => Number(b === p.held) - Number(a === p.held) || WEAPONS[b].kg - WEAPONS[a].kg).map((g): BuyId => `gun:${g}`);
  const could: BuyId[] = kind === 'gun' && !p.guns[id as WeaponId] ? guns : kind === 'throw' && id !== 'fire' ? BELT.filter((k) => k !== id).map((k): BuyId => `throw:${k}`) : [];
  return could.find((x) => canDrop(p, x) && !cantTake(without(p, x), item, now, rounds)) ?? null;
}
export function cantTake(p: Player, item: BuyId, now: number, rounds?: Rounds): string | null {
  const [kind, id] = item.split(':'), have = kind === 'gun' && p.guns[id as WeaponId], w = WEAPONS[id as WeaponId];
  if (kind === 'ammo' && !p.guns[id as WeaponId]) return `You need the ${w.name}`;
  if (kind === 'armor' && p.armor >= ARMOR[id as ArmorId].amount) return 'Already wearing better';
  if (kind === 'power' && powered(p, id as PowerId, now)) return 'Already active';
  if (item === 'bandage' && p.bandages >= BANDAGE.max) return 'Bandages full';
  if (kind === 'throw' && (id === 'fire' ? p.throws.fire >= THROW.made : onBelt(p) >= THROW.belt)) return id === 'fire' ? 'Molotovs full' : 'Belt full';
  if (kind === 'part' && p.parts[id as PartId] >= PARTS[id as PartId].max) return 'Full';
  if (kind === 'mod') { const no = noMod(p, id as ModId); if (no) return no; }
  const kg = kind === 'gun' && rounds ? (have ? 0 : w.kg + (rounds.on ?? []).reduce((n, x) => n + MODS[x].kg, 0)) + (rounds.mag + rounds.reserve) * w.roundKg : have ? w.crate * w.roundKg : weightOf(item, p), over = loadOf(p) + kg - carryLimit(p);
  return over > 0.001 && kg > 0 ? `${Math.max(0.1, over).toFixed(1)} kg too heavy` : null;
}

function buy(p: Player, item: BuyId, now: number, refuse: (why: string) => GameEvent[]): GameEvent[] {
  if (typeof item !== 'string') return [];
  const why = cantBuy(p, item, now);
  if (why) return refuse(why);
  p.points -= priceOf(item, p);
  give(p, item, now);
  return [{ t: 'bought', id: p.id, item }];
}
function give(p: Player, item: BuyId, now: number, rounds?: Rounds) {
  const [kind, id] = item.split(':');
  if (kind === 'gun' && p.guns[id as WeaponId]) { p.guns[id as WeaponId]!.reserve += rounds ? rounds.mag + rounds.reserve : WEAPONS[id as WeaponId].crate; for (const x of rounds?.on ?? []) stow(p, x); } // already have one: its rounds and what was on it
  else if (kind === 'mod') { if (readyFor(p, id as ModId)) fit(p, p.held, id as ModId); else p.mods.push(id as ModId); }
  else if (kind === 'gun') {
    const w = WEAPONS[id as WeaponId];
    p.guns[w.id] = rounds ? { ...rounds } : { mag: w.mag, reserve: w.reserve };
    p.held = w.id;
    p.reloadUntil = 0;
    p.busyUntil = 0;
  } else if (kind === 'ammo') {
    const w = WEAPONS[id as WeaponId];
    p.guns[w.id]!.reserve += w.crate;
  } else if (kind === 'armor') p.armor = Math.min(RULES.maxArmor, Math.max(p.armor, ARMOR[id as ArmorId].amount));
  else if (kind === 'power') p.powers[id as PowerId] = now + POWERS[id as PowerId].ms;
  else if (kind === 'throw') p.throws[id as Kind]++;
  else if (kind === 'part') p.parts[id as PartId]++;
  else if (item === 'rig') p.rig++;
  else p.bandages++;
}

export const heldBy = (m: Match, side: string) => Math.floor((m.zone.held[side] ?? 0) / 1000);
/** Longest alive first, in last one standing. */
const stood = (p: Player) => (p.dead ? p.fellAt : Infinity);
export const ranking = (m: Match) => Object.values(m.players).sort((a, b) => (m.goal === 'last' && stood(a) !== stood(b) ? stood(b) - stood(a) : 0) || (m.goal === 'zone' && m.mode === 'solo' ? heldBy(m, sideOf(b)) - heldBy(m, sideOf(a)) : 0) || b.score - a.score || a.outs - b.outs);
/** Points for each team, or seconds held in a zone match. */
export function teamScores(m: Match): [number, number] {
  if (m.goal === 'zone') return [heldBy(m, '1'), heldBy(m, '2')];
  if (m.goal === 'last') { const left = (t: number) => Object.values(m.players).filter((p) => p.team === t && !p.dead).length; return [left(1), left(2)]; }
  const sum = (t: number) => Object.values(m.players).filter((p) => p.team === t).reduce((n, p) => n + p.score, 0);
  return [sum(1), sum(2)];
}
