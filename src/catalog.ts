// Every number that decides how the game feels lives here.

export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'lmg';
export type Zone = 'head' | 'chest' | 'gut' | 'arm' | 'leg' | 'hand' | 'foot';
/** mult: damage. points: for landing the shot. bleed: health lost each second afterwards. */
export const ZONES: Record<Zone, { name: string; mult: number; points: number; bleed: number }> = {
  head: { name: 'Head', mult: 2, points: 50, bleed: 3 },
  chest: { name: 'Chest', mult: 1, points: 25, bleed: 2 },
  gut: { name: 'Gut', mult: 0.9, points: 20, bleed: 2 },
  arm: { name: 'Arm', mult: 0.6, points: 15, bleed: 1 },
  leg: { name: 'Leg', mult: 0.65, points: 15, bleed: 1.3 },
  hand: { name: 'Hand', mult: 0.4, points: 10, bleed: 0.5 },
  foot: { name: 'Foot', mult: 0.4, points: 10, bleed: 0.5 },
};
export const ZONE_ORDER = Object.keys(ZONES) as Zone[];

export interface Weapon {
  id: WeaponId;
  name: string;
  kind: string;
  price: number; // points; 0 = everybody starts with it
  damage: number; // per pellet, to the torso, inside effective range
  pellets: number;
  rpm: number;
  auto: boolean;
  mag: number;
  reserve: number; // spare rounds you get with it
  crate: number; // rounds in one purchase
  level: number; // unlocked at this level
  kg: number; // empty
  roundKg: number;
  soak: number; // share of a body shot that armor stops; heavier rounds punch through
  reloadMs: number;
  spread: number; // radians, from the hip
  adsSpread: number; // radians, aiming
  recoil: number; // radians of kick per shot
  range: number; // metres before damage starts to drop
  zoom: number; // camera zoom when aiming
  ammoPrice: number; // price of one crate
  chamber?: boolean; // holds one more round than the magazine
}

export const WEAPONS: Record<WeaponId, Weapon> = {
  pistol: { id: 'pistol', name: 'M9 Sidearm', kind: '9mm pistol', price: 0, damage: 24, pellets: 1, rpm: 380, auto: false, mag: 15, reserve: 45, crate: 30, level: 1, kg: 0.9, roundKg: 0.012, soak: 0.75, reloadMs: 1500, spread: 0.018, adsSpread: 0.005, recoil: 0.022, range: 12, zoom: 1.3, ammoPrice: 30, chamber: true },
  smg: { id: 'smg', name: 'V9 Compact', kind: '9mm submachine gun', price: 250, damage: 17, pellets: 1, rpm: 800, auto: true, mag: 30, reserve: 60, crate: 60, level: 3, kg: 2.9, roundKg: 0.012, soak: 0.7, reloadMs: 1900, spread: 0.03, adsSpread: 0.012, recoil: 0.011, range: 10, zoom: 1.4, ammoPrice: 45, chamber: true },
  rifle: { id: 'rifle', name: 'C4 Carbine', kind: '5.56 assault rifle', price: 350, damage: 27, pellets: 1, rpm: 700, auto: true, mag: 30, reserve: 60, crate: 60, level: 4, kg: 2.9, roundKg: 0.012, soak: 0.5, reloadMs: 2200, spread: 0.026, adsSpread: 0.006, recoil: 0.016, range: 25, zoom: 1.8, ammoPrice: 60, chamber: true },
  shotgun: { id: 'shotgun', name: 'P12 Pump', kind: '12 gauge shotgun', price: 200, damage: 13, pellets: 8, rpm: 70, auto: false, mag: 6, reserve: 12, crate: 12, level: 2, kg: 3.2, roundKg: 0.05, soak: 0.8, reloadMs: 2800, spread: 0.055, adsSpread: 0.04, recoil: 0.06, range: 6, zoom: 1.2, ammoPrice: 35 },
  sniper: { id: 'sniper', name: 'L96 Longbow', kind: '.308 bolt-action rifle', price: 450, damage: 85, pellets: 1, rpm: 45, auto: false, mag: 5, reserve: 10, crate: 10, level: 5, kg: 6.5, roundKg: 0.025, soak: 0.3, reloadMs: 3000, spread: 0.07, adsSpread: 0.0008, recoil: 0.075, range: 60, zoom: 4, ammoPrice: 50, chamber: true },
  lmg: { id: 'lmg', name: 'M60 Bulldog', kind: '7.62 machine gun', price: 600, damage: 30, pellets: 1, rpm: 550, auto: true, mag: 100, reserve: 0, crate: 50, level: 6, kg: 8.5, roundKg: 0.03, soak: 0.4, reloadMs: 4600, spread: 0.042, adsSpread: 0.015, recoil: 0.02, range: 30, zoom: 1.5, ammoPrice: 55 },
};
export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'rifle', 'shotgun', 'sniper', 'lmg'];

/** Things that fit on a gun. One in each place: a gun can't have a grip and a laser together. */
export const MODS = {
  dot: { name: 'Red dot', blurb: 'Steadier aim', place: 'sight', price: 70, kg: 0.1, fits: ['pistol', 'smg', 'shotgun', 'lmg'] },
  quiet: { name: 'Silencer', blurb: 'Quiet, no flash, a bit weaker', place: 'barrel', price: 110, kg: 0.35, fits: ['pistol', 'smg', 'rifle', 'sniper'] },
  grip: { name: 'Foregrip', blurb: 'Kicks less', place: 'under', price: 60, kg: 0.15, fits: ['smg', 'rifle', 'shotgun', 'lmg'] },
  laser: { name: 'Laser', blurb: 'Tighter shots from the hip', place: 'under', price: 80, kg: 0.12, fits: ['pistol', 'smg', 'rifle', 'shotgun'] },
  big: { name: 'Big magazine', blurb: 'Half as many rounds again', place: 'mag', price: 90, kg: 0.2, fits: ['pistol', 'smg', 'rifle', 'sniper'] },
} as const;
export type ModId = keyof typeof MODS;
export const MOD_ORDER = Object.keys(MODS) as ModId[];
export const SPARE_MODS = 4; // how many you can carry that are not on a gun
export const fitsOn = (m: ModId, w: WeaponId) => (MODS[m].fits as readonly string[]).includes(w);
const tunedUp = new Map<string, Weapon>();
/** A gun's numbers with what is fitted to it. */
export function tuned(id: WeaponId, on?: readonly ModId[]): Weapon {
  const w = WEAPONS[id]; if (!on?.length) return w;
  const key = `${id} ${[...on].sort().join()}`, had = tunedUp.get(key); if (had) return had;
  const t = { ...w }, has = (m: ModId) => on.includes(m);
  if (has('dot')) { t.adsSpread *= 0.55; t.zoom += 0.25; }
  if (has('quiet')) { t.damage *= 0.9; t.recoil *= 0.9; }
  if (has('grip')) { t.recoil *= 0.6; t.spread *= 0.88; }
  if (has('laser')) t.spread *= 0.6;
  if (has('big')) { t.mag = Math.ceil(w.mag * 1.5); t.reloadMs *= 1.1; }
  tunedUp.set(key, t); return t;
}

export type PowerId = 'rapid' | 'damage' | 'shield' | 'radar';
export const POWERS: Record<PowerId, { name: string; blurb: string; price: number; ms: number }> = {
  rapid: { name: 'Quick hands', blurb: 'Reload twice as fast', price: 120, ms: 45000 },
  damage: { name: 'Overcharge', blurb: '50% more damage', price: 200, ms: 20000 },
  shield: { name: 'Deflector', blurb: 'Take half damage', price: 200, ms: 20000 },
  radar: { name: 'Thermal', blurb: 'Outlines people your camera sees', price: 150, ms: 30000 },
};
export const POWER_ORDER = Object.keys(POWERS) as PowerId[];

export const ARMOR = {
  light: { name: 'Light vest', amount: 50, price: 100 },
  heavy: { name: 'Plate carrier', amount: 100, price: 180 },
};
export type ArmorId = keyof typeof ARMOR;
export const ARMOR_KG = 0.06; // per point of armor
/** Stops bleeding. Lost health only comes back with a new life. */
export const BANDAGE = { name: 'Bandage', price: 40, max: 3, kg: 0.1, ms: 2200 };
/** What a molotov is made from. One of each makes one. */
export const PARTS = {
  bottle: { name: 'Glass bottle', price: 40, start: 2, max: 3, kg: 0.5 },
  rag: { name: 'Rag', price: 10, start: 3, max: 5, kg: 0.05 },
  fluid: { name: 'Lighter fluid', price: 30, start: 2, max: 4, kg: 0.2 },
};
export type PartId = keyof typeof PARTS;
export const PART_ORDER = Object.keys(PARTS) as PartId[];
export const MAKE_MS = 3500;
/** Each pack lets you carry more. */
export const PACKS = [{ name: 'Belt rig', price: 100, kg: 3 }, { name: 'Field pack', price: 175, kg: 3 }, { name: 'Assault pack', price: 250, kg: 3 }];
/** Score needed for each level, starting with level 1. */
export const LEVELS = [0, 100, 250, 420, 620, 850, 1200, 1600];

export const RULES = {
  health: 100,
  maxArmor: 100,
  lives: 3, // times you come back; the next one is the end
  carryKg: 9,
  levelKg: 0.5, // extra carried for each level gained
  startPoints: 100,
  startBandages: 2,
  maxBleed: 5,
  respawnMs: 6000,
  spawnShieldMs: 2500,
  // Points: what you score is also what you spend.
  tagPoints: 100,
  headshotBonus: 50,
  survivorPoints: 150,
  streakStep: 0.1, // each hit in a row pays this much more
  streakMax: 5,
  scrapRounds: 10, // for anyone with no rounds and no money
  scrapMs: 7000,
  realDamage: 1.5, // with realistic rules
  matchMinutes: [3, 5, 10],
  maxPlayers: 8,
};

/** Getting low when something is about to go off. `blast` and `flash` are the share you still feel. */
export const DUCK = { settleMs: 200, maxMs: 4000, restMs: 1200, blast: 0.4, flash: 0.5 };

/** In team matches, zero health means going down first. A teammate this close can get you up without losing a life. */
export const REVIVE = { waitMs: 15000, ms: 4000, reach: 4, health: 40, points: 75, staleMs: 1500 };
/** Fair play while you are down. Metres are counted from footsteps, so GPS drifting can't get anyone in trouble. */
export const FAIR = { warnAt: 3, metres: 7, graceMs: 1500, pulls: 3, fine: 30 };
/** Hold the zone: stand in it alone to take it, then stay to run up time. */
export const ZONE = { takeMs: 4000, sizes: [5, 8, 12], perSecond: 3, takePoints: 40, slack: 1, secondsPerMinute: 20 };

/** Falls off past the weapon's range, never below 35%. */
export function damageAt(w: Weapon, zone: Zone, metres: number): number {
  const over = Math.max(0, metres - w.range) / w.range;
  return w.damage * ZONES[zone].mult * Math.max(0.35, 1 - over * 0.6);
}
