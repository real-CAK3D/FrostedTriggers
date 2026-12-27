// Choices kept on this phone.
export const DRONES = { easy: { hit: 0.12, wait: 1.5 }, normal: { hit: 0.25, wait: 1 }, hard: { hit: 0.45, wait: 0.6 } };
const START = {
  volume: 80, music: 45, buzz: true, tall: 67, // height in inches
  sight: 'white' as 'white' | 'green' | 'cyan' | 'orange', sightSize: 'normal' as 'small' | 'normal' | 'large',
  hand: 'right' as 'right' | 'left', buttons: 'normal' as 'normal' | 'large', duck: 'hold' as 'hold' | 'tap',
  soft: false, ar: true, battery: false, film: true, blood: 'full' as 'full' | 'light' | 'off',
  drones: 'normal' as keyof typeof DRONES, rules: 'standard' as 'standard' | 'realistic', game: 'tags' as 'tags' | 'zone' | 'last', theme: 'frost' as 'frost' | 'dust' | 'neon' | 'toxic', weather: true, radio: true, drop: true,
};
export type Settings = typeof START;
const CHOICES: { [K in keyof Settings]?: readonly string[] } = {
  sight: ['white', 'green', 'cyan', 'orange'], sightSize: ['small', 'normal', 'large'], hand: ['right', 'left'], buttons: ['normal', 'large'],
  blood: ['full', 'light', 'off'], duck: ['hold', 'tap'], drones: ['easy', 'normal', 'hard'], rules: ['standard', 'realistic'], game: ['tags', 'zone', 'last'], theme: ['frost', 'dust', 'neon', 'toxic'],
};
export function read<T>(key: string): Partial<T> { try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; } }
export function write(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private browsing: lasts until the page closes */ } }

export const settings: Settings = { ...START };
for (const [k, v] of Object.entries(read<Settings>('tag-settings'))) set(k, String(v), false);

/** Ignores anything that isn't a real option. */
export function set(key: string, value: string, keep = true) {
  if (!(key in START)) return;
  const k = key as keyof Settings, was = START[k], s = settings as Record<string, unknown>;
  if (typeof was === 'number') { const n = Number(value); if (Number.isFinite(n)) s[k] = Math.max(0, Math.min(100, Math.round(n))); }
  else if (typeof was === 'boolean') s[k] = value === 'true';
  else if (CHOICES[k]?.includes(value)) s[k] = value;
  if (keep) write('tag-settings', settings);
}

/** Your totals over every match. */
export interface RecordBook { matches: number; wins: number; practice: number; tags: number; outs: number; shots: number; hits: number; headshots: number; longest: number; streak: number; best: number; points: number }
const NONE: RecordBook = { matches: 0, wins: 0, practice: 0, tags: 0, outs: 0, shots: 0, hits: 0, headshots: 0, longest: 0, streak: 0, best: 0, points: 0 };
export function record(): RecordBook {
  const saved = read<RecordBook>('tag-record'), out = { ...NONE };
  for (const k of Object.keys(NONE) as (keyof RecordBook)[]) if (typeof saved[k] === 'number' && Number.isFinite(saved[k])) out[k] = saved[k]!;
  return out;
}
export function addToRecord(p: { tags: number; outs: number; shots: number; hits: number; headshots: number; longest: number; bestStreak: number; score: number }, practice: boolean, won: boolean) {
  if (!p.shots && !p.outs && !p.tags) return; // nothing happened
  const r = record();
  if (practice) r.practice++; else { r.matches++; if (won) r.wins++; }
  r.points += p.score; r.tags += p.tags; r.outs += p.outs; r.shots += p.shots; r.hits += p.hits; r.headshots += p.headshots;
  r.longest = Math.max(r.longest, p.longest); r.streak = Math.max(r.streak, p.bestStreak); r.best = Math.max(r.best, p.score);
  write('tag-record', r);
}
export const clearRecord = () => write('tag-record', NONE);
