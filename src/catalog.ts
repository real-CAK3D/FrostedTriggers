// Every number that decides how the game feels lives here.

export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'lmg';
export type Zone = 'head' | 'torso' | 'limb';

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
  maxReserve: number;
  reloadMs: number;
  spread: number; // radians, from the hip
  adsSpread: number; // radians, aiming
  recoil: number; // radians of kick per shot
  range: number; // metres before damage starts to drop
  zoom: number; // camera zoom when aiming
  ammoPrice: number; // price of one more magazine
}

export const WEAPONS: Record<WeaponId, Weapon> = {
  pistol: { id: 'pistol', name: 'M9 Sidearm', kind: '9mm pistol', price: 0, damage: 24, pellets: 1, rpm: 380, auto: false, mag: 15, reserve: 60, maxReserve: 120, reloadMs: 1500, spread: 0.018, adsSpread: 0.005, recoil: 0.022, range: 12, zoom: 1.3, ammoPrice: 40 },
  smg: { id: 'smg', name: 'V9 Compact', kind: '9mm submachine gun', price: 400, damage: 17, pellets: 1, rpm: 800, auto: true, mag: 30, reserve: 90, maxReserve: 210, reloadMs: 1900, spread: 0.03, adsSpread: 0.012, recoil: 0.011, range: 10, zoom: 1.4, ammoPrice: 60 },
  rifle: { id: 'rifle', name: 'C4 Carbine', kind: '5.56 assault rifle', price: 800, damage: 27, pellets: 1, rpm: 700, auto: true, mag: 30, reserve: 90, maxReserve: 210, reloadMs: 2200, spread: 0.026, adsSpread: 0.006, recoil: 0.016, range: 25, zoom: 1.8, ammoPrice: 80 },
  shotgun: { id: 'shotgun', name: 'P12 Pump', kind: '12 gauge shotgun', price: 600, damage: 13, pellets: 8, rpm: 70, auto: false, mag: 6, reserve: 24, maxReserve: 48, reloadMs: 2800, spread: 0.055, adsSpread: 0.04, recoil: 0.06, range: 6, zoom: 1.2, ammoPrice: 60 },
  sniper: { id: 'sniper', name: 'L96 Longbow', kind: '.308 bolt-action rifle', price: 1200, damage: 85, pellets: 1, rpm: 45, auto: false, mag: 5, reserve: 20, maxReserve: 40, reloadMs: 3000, spread: 0.07, adsSpread: 0.0008, recoil: 0.075, range: 60, zoom: 4, ammoPrice: 90 },
  lmg: { id: 'lmg', name: 'M60 Bulldog', kind: '7.62 machine gun', price: 1500, damage: 30, pellets: 1, rpm: 550, auto: true, mag: 100, reserve: 100, maxReserve: 300, reloadMs: 4600, spread: 0.042, adsSpread: 0.015, recoil: 0.02, range: 30, zoom: 1.5, ammoPrice: 160 },
};
export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'rifle', 'shotgun', 'sniper', 'lmg'];

export const ZONE_MULTIPLIER: Record<Zone, number> = { head: 2, torso: 1, limb: 0.7 };

export type PowerId = 'rapid' | 'damage' | 'shield' | 'radar';
export const POWERS: Record<PowerId, { name: string; blurb: string; price: number; ms: number }> = {
  rapid: { name: 'Quick hands', blurb: 'Reload twice as fast', price: 200, ms: 45000 },
  damage: { name: 'Overcharge', blurb: '50% more damage', price: 350, ms: 20000 },
  shield: { name: 'Deflector', blurb: 'Take half damage', price: 350, ms: 20000 },
  radar: { name: 'Thermal', blurb: 'Outlines people your camera sees', price: 250, ms: 30000 },
};
export const POWER_ORDER = Object.keys(POWERS) as PowerId[];

export const ARMOR = {
  light: { name: 'Light vest', amount: 50, price: 150 },
  heavy: { name: 'Plate carrier', amount: 100, price: 280 },
};
export type ArmorId = keyof typeof ARMOR;
export const MEDKIT = { name: 'Med kit', amount: 50, price: 120 };

export const RULES = {
  health: 100,
  maxArmor: 100,
  armorAbsorb: 0.65, // share of each hit that armor soaks up
  startPoints: 200,
  respawnMs: 6000,
  spawnShieldMs: 2500,
  // Points: what you score is also what you spend.
  pointsPerDamage: 1,
  tagPoints: 100,
  headshotBonus: 50,
  matchMinutes: [3, 5, 10],
  maxPlayers: 8,
};

/** Falls off past the weapon's range, never below 35%. */
export function damageAt(w: Weapon, zone: Zone, metres: number): number {
  const over = Math.max(0, metres - w.range) / w.range;
  return w.damage * ZONE_MULTIPLIER[zone] * Math.max(0.35, 1 - over * 0.6);
}
