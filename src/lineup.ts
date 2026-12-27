// Lining two phones up by having them look at each other. Each camera knows exactly which way it sees the other
// person, so the difference between the two directions is how far one phone's idea of north is off. Plain maths.
import { along, len, type Vec } from './field';

export interface Fit { turn: number; spot: Vec } // turn: add to the guest's directions. spot: where the shared spot is, by the guest's own count
interface Look { yaw: number; metres: number; at: number }
interface Sample { turn: number; spot: Vec; far: number; at: number; a: Vec; b: Vec } // a, b: what each phone sees, a from the shared spot and b by the guest's own count

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const middle = (n: number[]) => { const s = [...n].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const FRESH = 450, WINDOW = 1800, NEED = 5;
const off = (a: Fit, b: Fit) => ({ turn: Math.abs(wrap(a.turn - b.turn)), move: len([a.spot[0] - b.spot[0], a.spot[1] - b.spot[1]]) });

export class Lineup {
  private looks = new Map<string, Look>(); // "who sees|who is seen"
  private samples = new Map<string, Sample[]>(); // by guest
  private maybe = new Map<string, { fit: Fit; at: number }>();

  saw(from: string, to: string, yaw: number, metres: number, now: number) { if (metres > 0.4 && metres < 40) this.looks.set(`${from}|${to}`, { yaw, metres, at: now }); }
  sees(from: string, to: string, now: number) { const l = this.looks.get(`${from}|${to}`); return !!l && now - l.at < FRESH; }
  /** Call when a guest reports. `hostAt` is the host from the shared spot, `pos` is the guest by its own count. */
  pair(host: string, guest: string, hostAt: Vec, pos: Vec, now: number): number {
    const a = this.looks.get(`${host}|${guest}`), b = this.looks.get(`${guest}|${host}`), all = (this.samples.get(guest) ?? []).filter((s) => now - s.at < WINDOW);
    // Two people who see each other agree on how far apart they are. If not, one of them is looking at somebody else.
    if (a && b && now - a.at < FRESH && now - b.at < FRESH && Math.max(a.metres, b.metres) < Math.min(a.metres, b.metres) * 1.7 + 0.5) {
      const far = (a.metres + b.metres) / 2, to = along(a.yaw, far);
      all.push({ turn: wrap(a.yaw + Math.PI - b.yaw), spot: [pos[0] - hostAt[0] - to[0], pos[1] - hostAt[1] - to[1]], far, at: now, a: [hostAt[0] + along(a.yaw, a.metres)[0], hostAt[1] + along(a.yaw, a.metres)[1]], b: [pos[0] + along(b.yaw, b.metres)[0], pos[1] + along(b.yaw, b.metres)[1]] });
    }
    this.samples.set(guest, all); return Math.min(1, all.length / NEED);
  }
  /** The answer, once enough looks agree. */
  fit(guest: string): (Fit & { far: number }) | null {
    const all = this.samples.get(guest) ?? []; if (all.length < NEED) return null;
    const first = all[0].turn, turn = wrap(first + middle(all.map((s) => wrap(s.turn - first)))), spot: Vec = [middle(all.map((s) => s.spot[0])), middle(all.map((s) => s.spot[1]))], far = middle(all.map((s) => s.far));
    const good = all.filter((s) => { const d = off(s, { turn, spot }); return d.turn < 0.09 && d.move < 0.5 + far * 0.12; });
    return good.length >= NEED && good.length >= all.length * 0.7 ? { turn, spot, far } : null;
  }
  /** During a match: only when it is clearly out, and only when two separate looks a few seconds apart say the same. */
  drift(guest: string, spot: Vec | null, now: number): Fit | null {
    const f = this.fit(guest); if (!f) return null;
    if (spot) { const d = off(f, { turn: 0, spot }); if (d.turn < 0.12 && d.move < 1.5 + f.far * 0.35) { this.maybe.delete(guest); return null; }
      // If both sightings land in one place, the phones agree already and are both watching the same passer-by.
      const all = this.samples.get(guest)!; if (middle(all.map((s) => len([s.a[0] - s.b[0] + spot[0], s.a[1] - s.b[1] + spot[1]]))) < 0.3 + f.far * 0.4) { this.maybe.delete(guest); return null; } }
    const m = this.maybe.get(guest); if (!m || now - m.at > 30000) { this.maybe.set(guest, { fit: f, at: now }); return null; }
    const d = off(f, m.fit); if (d.turn > 0.14 || d.move > 1.5 + f.far * 0.2) { this.maybe.set(guest, { fit: f, at: now }); return null; }
    if (now - m.at < 2500) return null;
    return f;
  }
  forget(guest: string) { this.samples.delete(guest); this.maybe.delete(guest); for (const k of this.looks.keys()) if (k.split('|').includes(guest)) this.looks.delete(k); }
}
