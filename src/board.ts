// The world leaderboard. Nothing is sent unless you tap Post. Your points and totals stay on this phone.
import { read, write } from './settings';

const URL_ = 'https://rmshsswlodfvdffnlqdy.supabase.co/functions/v1/frosted-scores';
export type Goal = 'tags' | 'zone' | 'last';
export interface Row { name: string; score: number; tags: number; headshots: number; streak: number; longest: number }
/** A random number that stands for this phone, so it keeps one place on the board. It says nothing about you. */
function key(): string { const k = read<{ key: string }>('tag-board').key; if (k) return k; const fresh = crypto.randomUUID(); write('tag-board', { key: fresh }); return fresh; }
export const posted = () => !!read<{ key: string }>('tag-board').key;
async function ask<T>(method: string, body?: object, query = ''): Promise<T> {
  const r = await fetch(URL_ + query, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(String(r.status)); return r.json();
}
export async function top(goal: Goal): Promise<Row[]> {
  const rows = await ask<unknown>('GET', undefined, `?goal=${goal}`), n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);
  return (Array.isArray(rows) ? rows : []).map((r) => ({ name: String(r.name).slice(0, 14), score: n(r.score), tags: n(r.tags), headshots: n(r.headshots), streak: n(r.streak), longest: n(r.longest) }));
}
export const post = (goal: Goal, row: Row) => ask<{ place: number; best: number }>('POST', { key: key(), goal, ...row });
export async function forget() { await ask('DELETE', { key: key() }); write('tag-board', {}); }
