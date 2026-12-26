// The referee. Only the host's phone runs this; everyone else sends requests and draws the result.
// No browser code in here, so it can be tested on its own.
import {
  ARMOR, ArmorId, damageAt, MEDKIT, PowerId, POWERS, RULES, WeaponId, WEAPONS, Zone,
} from './catalog';
import { KINDS, THROW, THROWN, type Kind, type Vec, type Where } from './field';

export interface Ammo { mag: number; reserve: number }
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
  throws: Record<Kind, number>;
  nextThrowAt: number;
}

export interface Match {
  phase: 'lobby' | 'live' | 'over';
  mode: 'solo' | 'teams';
  minutes: number;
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
  | { t: 'hold'; weapon: WeaponId }
  | { t: 'buy'; item: BuyId };
export type BuyId = `gun:${WeaponId}` | `ammo:${WeaponId}` | `armor:${ArmorId}` | `power:${PowerId}` | 'medkit' | `throw:${Kind}`;

export type GameEvent =
  | { t: 'hit'; from: string; to: string; damage: number; zone: Zone; armor: boolean; out: boolean; weapon: WeaponId | Kind }
  // yaw and pitch: which way it went. rel: where the shooter is, seen from each player.
  | { t: 'shot'; from: string; weapon: WeaponId; yaw?: number; pitch?: number; hit?: string[]; rel?: Record<string, Vec> }
  | { t: 'grenade'; n: number; kind: Kind; from: string; yaw: number; launch: number; rel: Record<string, Vec> }
  | { t: 'boom'; n: number; kind: Kind }
  | { t: 'flashed'; from: string; to: string; power: number }
  | { t: 'back'; id: string }
  | { t: 'bought'; id: string; item: BuyId }
  | { t: 'refused'; id: string; why: string }
  | { t: 'start' }
  | { t: 'over' };

export const newMatch = (): Match => ({ phase: 'lobby', mode: 'solo', minutes: 5, endsAt: 0, now: 0, players: {} });

const starterGuns = (): Player['guns'] => ({ pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve } });

function freshStats() {
  return {
    health: RULES.health, armor: 0, points: RULES.startPoints, score: 0, tags: 0, outs: 0, shots: 0, hits: 0,
    headshots: 0, guns: starterGuns(), held: 'pistol' as WeaponId, nextShotAt: 0, reloadUntil: 0, outUntil: 0,
    safeUntil: 0, powers: {}, throws: Object.fromEntries(KINDS.map((k) => [k, THROWN[k].start])) as Record<Kind, number>, nextThrowAt: 0,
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
  m.players[id] = { id, name: cleanName(name), team, look: null, online: true, ...freshStats() };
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

export function start(m: Match, now: number): GameEvent[] {
  m.phase = 'live';
  m.now = now;
  m.endsAt = now + m.minutes * 60000;
  for (const id of Object.keys(m.players)) {
    if (!m.players[id].online) { delete m.players[id]; continue; }
    Object.assign(m.players[id], freshStats(), { safeUntil: now + RULES.spawnShieldMs });
  }
  return [{ t: 'start' }];
}

export const powered = (p: Player, id: PowerId, now: number) => (p.powers[id] ?? 0) > now;
export const reloadTime = (p: Player, now: number) => WEAPONS[p.held].reloadMs * (powered(p, 'rapid', now) ? 0.5 : 1);
export const areEnemies = (a: Player, b: Player) => a.id !== b.id && (a.team === 0 || a.team !== b.team);

function finishReload(p: Player) {
  const gun = p.guns[p.held]!;
  const take = Math.min(WEAPONS[p.held].mag - gun.mag, gun.reserve);
  gun.mag += take;
  gun.reserve -= take;
  p.reloadUntil = 0;
}

/** Moves the clock: reloads finish, players come back, the match ends. */
export function tick(m: Match, now: number): GameEvent[] {
  m.now = now;
  const out: GameEvent[] = [];
  if (m.phase !== 'live') return out;
  for (const p of Object.values(m.players)) {
    if (p.reloadUntil && now >= p.reloadUntil) finishReload(p);
    if (p.outUntil && now >= p.outUntil) {
      p.outUntil = 0;
      p.health = RULES.health;
      p.safeUntil = now + RULES.spawnShieldMs;
      // Nobody comes back without a way to shoot.
      const pistol = p.guns.pistol!;
      pistol.mag = WEAPONS.pistol.mag;
      for (const k of KINDS) p.throws[k] = Math.max(p.throws[k], THROWN[k].start);
      pistol.reserve = Math.max(pistol.reserve, WEAPONS.pistol.mag * 2);
      out.push({ t: 'back', id: p.id });
    }
  }
  if (now >= m.endsAt) { m.phase = 'over'; out.push({ t: 'over' }); }
  return out;
}

export function act(m: Match, id: string, a: Action, now: number): GameEvent[] {
  const p = m.players[id];
  if (!p || !a) return [];
  const refuse = (why: string): GameEvent[] => [{ t: 'refused', id, why }];

  if (a.t === 'scan') { if (m.phase !== 'live' && m.players[a.id]) m.players[a.id].look = cleanLook(a.look); return []; }
  if (a.t === 'team') { if (m.phase === 'lobby' && m.mode === 'teams' && (a.team === 1 || a.team === 2)) p.team = a.team; return []; }
  if (m.phase !== 'live') return [];
  if (a.t === 'buy') return buy(p, a.item, now, refuse);
  if (p.outUntil) return [];

  if (a.t === 'hold') {
    if (p.guns[a.weapon]) { p.held = a.weapon; p.reloadUntil = 0; p.nextShotAt = Math.max(p.nextShotAt, now + 250); }
    return [];
  }
  const w = WEAPONS[p.held];
  const gun = p.guns[p.held]!;
  if (a.t === 'reload') {
    if (!p.reloadUntil && gun.mag < w.mag && gun.reserve > 0) p.reloadUntil = now + reloadTime(p, now);
    return [];
  }
  if (a.t === 'fire') return fire(m, p, a, now);
  return [];
}

function fire(m: Match, p: Player, a: Extract<Action, { t: 'fire' }>, now: number): GameEvent[] {
  const w = WEAPONS[p.held];
  const gun = p.guns[p.held]!;
  const gap = 60000 / w.rpm;
  // Messages bunch up on the network, so allow a small burst but keep the average rate honest.
  if (a.weapon !== p.held || p.reloadUntil || gun.mag <= 0 || now < p.nextShotAt - Math.max(120, gap * 1.5)) return [];
  p.nextShotAt = Math.max(p.nextShotAt, now) + gap;
  gun.mag--;
  p.shots++;
  p.safeUntil = 0; // shooting ends your own spawn protection
  const events: GameEvent[] = [{ t: 'shot', from: p.id, weapon: p.held }];

  const pellets = Array.isArray(a.pellets) ? a.pellets.slice(0, w.pellets) : [];
  const byTarget = new Map<string, { raw: number; zone: Zone }>();
  for (const pel of pellets) {
    const target = m.players[pel.targetId];
    if (!target || !target.online || target.outUntil || target.safeUntil > now || !areEnemies(p, target)) continue;
    if (!['head', 'torso', 'limb'].includes(pel.zone)) continue;
    const metres = Number.isFinite(pel.metres) ? Math.max(0, pel.metres) : 100;
    const sum = byTarget.get(target.id) ?? { raw: 0, zone: pel.zone };
    sum.raw += damageAt(w, pel.zone, metres);
    if (pel.zone === 'head' || (pel.zone === 'torso' && sum.zone === 'limb')) sum.zone = pel.zone;
    byTarget.set(target.id, sum);
  }
  if (byTarget.size) p.hits++;

  for (const [targetId, { raw, zone }] of byTarget) events.push(hurt(p, m.players[targetId], raw, zone, p.held, now));
  return events;
}

/** Takes one grenade from the player if they may throw right now. */
export function useThrow(m: Match, id: string, kind: Kind, now: number): boolean {
  const p = m.players[id];
  if (!p || !THROWN[kind] || m.phase !== 'live' || p.outUntil || p.throws[kind] < 1 || now < p.nextThrowAt) return false;
  p.throws[kind]--;
  p.nextThrowAt = now + 900;
  p.reloadUntil = 0;
  p.safeUntil = 0;
  return true;
}

/** A grenade goes off, or a fire burns. It reaches enemies and whoever threw it. */
export function blast(m: Match, from: string, kind: Kind, near: { id: string; metres: number }[], now: number): GameEvent[] {
  const p = m.players[from], k = THROWN[kind];
  if (!p || m.phase !== 'live') return [];
  const events: GameEvent[] = [];
  for (const { id, metres } of near) {
    const target = m.players[id];
    if (!target || !target.online || target.outUntil || target.safeUntil > now || metres >= k.radius) continue;
    if (id !== from && !areEnemies(p, target)) continue;
    if (kind === 'flash') events.push({ t: 'flashed', from, to: id, power: 1 - (metres / k.radius) * 0.7 });
    else events.push(hurt(p, target, kind === 'fire' ? k.damage : k.damage * (1 - metres / k.radius), 'torso', kind, now));
  }
  return events;
}

function hurt(p: Player, target: Player, raw: number, zone: Zone, weapon: WeaponId | Kind, now: number): GameEvent {
  const self = p.id === target.id;
  let damage = raw * (powered(p, 'damage', now) ? 1.5 : 1) * (powered(target, 'shield', now) ? 0.5 : 1);
  damage = Math.round(damage);
  const soaked = Math.min(target.armor, Math.round(damage * RULES.armorAbsorb));
  target.armor -= soaked;
  const dealt = Math.min(target.health, damage - soaked);
  target.health -= dealt;
  const isOut = target.health <= 0;
  let earned = self ? 0 : (dealt + soaked) * RULES.pointsPerDamage;
  if (isOut) {
    target.outs++;
    target.outUntil = now + RULES.respawnMs;
    target.reloadUntil = 0;
    target.powers = {};
    if (!self) { p.tags++; earned += RULES.tagPoints; }
    if (zone === 'head') { p.headshots++; earned += RULES.headshotBonus; }
  }
  p.points += earned;
  p.score += earned;
  return { t: 'hit', from: p.id, to: target.id, damage: dealt + soaked, zone, armor: soaked > 0, out: isOut, weapon };
}

export function priceOf(item: BuyId): number {
  const [kind, id] = item.split(':');
  if (kind === 'gun') return WEAPONS[id as WeaponId]?.price ?? Infinity;
  if (kind === 'ammo') return WEAPONS[id as WeaponId]?.ammoPrice ?? Infinity;
  if (kind === 'armor') return ARMOR[id as ArmorId]?.price ?? Infinity;
  if (kind === 'power') return POWERS[id as PowerId]?.price ?? Infinity;
  if (kind === 'throw') return THROWN[id as Kind]?.price ?? Infinity;
  return item === 'medkit' ? MEDKIT.price : Infinity;
}

/** Why this player can't buy the item right now, or null when they can. */
export function cantBuy(p: Player, item: BuyId, now: number): string | null {
  const price = priceOf(item);
  if (!Number.isFinite(price)) return 'Not for sale';
  const [kind, id] = item.split(':');
  if (kind === 'gun' && p.guns[id as WeaponId]) return 'Owned';
  if (kind === 'ammo') {
    const gun = p.guns[id as WeaponId];
    if (!gun) return 'Buy the weapon first';
    if (gun.reserve >= WEAPONS[id as WeaponId].maxReserve) return 'Ammo full';
  }
  if (kind === 'armor' && p.armor >= ARMOR[id as ArmorId].amount) return 'Already wearing it';
  if (kind === 'power' && powered(p, id as PowerId, now)) return 'Active';
  if (item === 'medkit' && (p.health >= RULES.health || p.outUntil)) return p.outUntil ? 'You are out' : 'Health full';
  if (kind === 'throw' && p.throws[id as Kind] >= THROW.max) return 'Pockets full';
  if (p.points < price) return `Need ${price - p.points} more`;
  return null;
}

function buy(p: Player, item: BuyId, now: number, refuse: (why: string) => GameEvent[]): GameEvent[] {
  if (typeof item !== 'string') return [];
  const why = cantBuy(p, item, now);
  if (why) return refuse(why);
  p.points -= priceOf(item);
  const [kind, id] = item.split(':');
  if (kind === 'gun') {
    const w = WEAPONS[id as WeaponId];
    p.guns[w.id] = { mag: w.mag, reserve: w.reserve };
    p.held = w.id;
    p.reloadUntil = 0;
  } else if (kind === 'ammo') {
    const w = WEAPONS[id as WeaponId];
    const gun = p.guns[w.id]!;
    gun.reserve = Math.min(w.maxReserve, gun.reserve + w.mag);
  } else if (kind === 'armor') p.armor = Math.min(RULES.maxArmor, Math.max(p.armor, ARMOR[id as ArmorId].amount));
  else if (kind === 'power') p.powers[id as PowerId] = now + POWERS[id as PowerId].ms;
  else if (kind === 'throw') p.throws[id as Kind]++;
  else p.health = Math.min(RULES.health, p.health + MEDKIT.amount);
  return [{ t: 'bought', id: p.id, item }];
}

export const ranking = (m: Match) => Object.values(m.players).sort((a, b) => b.score - a.score || a.outs - b.outs);
export function teamScores(m: Match): [number, number] {
  const sum = (t: number) => Object.values(m.players).filter((p) => p.team === t).reduce((n, p) => n + p.score, 0);
  return [sum(1), sum(2)];
}
