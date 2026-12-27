// One phone hosts and is the referee. The others connect straight to it (WebRTC).
// PeerJS's free public service only introduces the phones to each other.
import Peer, { type DataConnection } from 'peerjs';
import { ZONE } from './catalog';
import type { Land } from './land';
import { MAX_PIC, picture, type Pic } from './film';
import { voiceBytes } from './voice';
import { Field, type Vec } from './field';
import { CEILING, LOW } from './flight';
import { Lineup } from './lineup';
import { ground, act, blast, footsteps, join, leave, needsSpot, newMatch, tick, type Action, type GameEvent, type Match, type Player, useThrow } from './rules';

type ToHost = { t: 'hello'; key: string; name: string } | { t: 'act'; a: Action } | { t: 'ping' } | { t: 'pic'; to: string; kind: Pic['kind']; n: number; of: number; jpg: ArrayBuffer } | { t: 'voice'; b: Uint8Array | null };
type ToPlayer = { t: 'welcome'; id: string } | { t: 'full' } | { t: 'bye' } | ({ t: 'pic' } & Pic) | { t: 'voice'; from: string; b: Uint8Array | null } | { t: 'state'; m: Match; e: GameEvent[] };

const PREFIX = 'cak3dtag-v1-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O: easy to misread
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % LETTERS.length]).join('');
/** Lets a player who loses connection come back as themselves. */
const myKey = () => {
  let k = sessionStorage.getItem('tag-key');
  if (!k) sessionStorage.setItem('tag-key', (k = crypto.randomUUID()));
  return k;
};

export interface Session {
  me: string;
  code: string;
  host: boolean;
  match: Match;
  now(): number;
  send(a: Action): void;
  /** Sends a small camera picture. `to` is the player just knocked out, or empty for whoever is watching this one. */
  show(to: string, kind: Pic['kind'], n: number, of: number, jpg: ArrayBuffer): void;
  /** One packet of radio speech for your team. Null when you let go of the button. */
  speak(b: Uint8Array | null): void;
  /** Host only: change the match directly, then tell everyone. */
  direct(change: (m: Match, now: number) => GameEvent[] | void): void;
  /** Host only: act for a practice drone, and say where it is. */
  as?(id: string, a: Action): void;
  field?: Field;
  close(): void;
}
export interface Handlers { events(e: GameEvent[]): void; changed(): void; lost(why: string): void; pic(p: Pic): void; voice(from: string, b: Uint8Array | null): void }

export function hostSession(name: string, h: Handlers, online: boolean): Promise<Session> {
  const m = newMatch();
  const now = () => performance.now();
  join(m, 'p1', name);
  const links = new Map<string, DataConnection>(); // player id -> connection
  const ids = new Map<string, string>(); // private key -> player id
  let count = 1, queue: GameEvent[] = [], lastSent = 0, peer: Peer | null = null;

  const share = () => {
    lastSent = now();
    m.now = lastSent; m.plan = m.phase === 'lobby' ? ground.plan : [];
    // Outfits don't change mid-match, so leave them out to keep messages small.
    const slim = m.phase !== 'live' ? m : { ...m, players: Object.fromEntries(Object.entries(m.players).map(([k, p]) => [k, { ...p, look: null }])) };
    const e = queue, secret = e.some((x) => x.t === 'ping'); queue = [];
    // What a team points out is only sent to that team.
    for (const [id, c] of links) if (c.open) c.send({ t: 'state', m: slim, e: secret ? e.filter((x) => x.t !== 'ping' || x.rel[id]) : e } satisfies ToPlayer);
  };
  // Pictures only go to the player that phone just knocked out, or to someone out of lives who is watching it.
  const owed = new Map<string, number>(); // "shooter|victim" -> until when
  const passOn = (from: string, to: unknown, kind: unknown, n: unknown, of: unknown, raw: unknown) => {
    const jpg = picture(raw);
    if (!jpg || !m.film || m.phase !== 'live' || !Number.isInteger(n) || !Number.isInteger(of) || (n as number) < 0 || (n as number) >= (of as number) || (of as number) > 40) return;
    const pic: Pic = { from, kind: kind === 'live' ? 'live' : 'replay', n: n as number, of: of as number, jpg };
    const targets = pic.kind === 'live' ? Object.values(m.players).filter((p) => p.watching === from).map((p) => p.id) : typeof to === 'string' && (owed.get(`${from}|${to}`) ?? 0) > now() ? [to] : [];
    for (const id of targets) {
      if (id === 'p1') { h.pic(pic); continue; }
      const c = links.get(id);
      if (!c?.open || (pic.kind === 'live' && (c.dataChannel?.bufferedAmount ?? 0) > MAX_PIC)) continue; // a slow connection skips pictures rather than falling behind
      c.send({ t: 'pic', ...pic } satisfies ToPlayer);
    }
  };
  // Radio speech goes to living and fallen teammates in a live match, straight through, and is never kept.
  const spoke = new Map<string, { at: number; n: number }>();
  const passVoice = (from: string, raw: unknown) => {
    const p = m.players[from], b = raw === null ? null : voiceBytes(raw); if (!p || p.dead || m.mode !== 'teams' || m.phase !== 'live' || (raw !== null && !b)) return;
    const s = spoke.get(from) ?? { at: now(), n: 0 }; if (now() - s.at > 1000) { s.at = now(); s.n = 0; } spoke.set(from, s); if (++s.n > 40) return;
    for (const q of Object.values(m.players)) if (q.id !== from && q.team === p.team && q.online) { if (q.id === 'p1') h.voice(from, b); else { const c = links.get(q.id); if (c?.open) c.send({ t: 'voice', from, b } satisfies ToPlayer); } }
  };
  let land: Land | null = null; // too big to send with every update, so it goes once to each phone
  const apply = (e: GameEvent[]) => { for (const x of e) if (x.t === 'land') land = x.land;
    for (const x of e) if (x.t === 'hit' && x.out && x.from !== x.to) owed.set(`${x.from}|${x.to}`, now() + 6000);
    for (const x of e) if (x.t === 'down') x.rel = field.seenBy(x.id, Object.keys(m.players), now()); queue.push(...e); if (e.length) h.events(e); share(); h.changed(); };

  const heard = new Map<string, number>(); // when each phone last spoke, so locked phones drop out
  const field = new Field();
  const pinged = new Map<string, number>();
  // Phones that see each other can work out how to agree on directions and places.
  const lineup = new Lineup();
  const align = (id: string, fit: { turn: number; spot: Vec }) => { field.mark(id, fit.spot); m.players[id].placed = true; lineup.forget(id); apply([{ t: 'aligned', id, turn: fit.turn, spot: fit.spot }]); };
  const compare = (id: string, a: Extract<Action, { t: 'where' }>) => {
    if (Array.isArray(a.sees)) for (const s of a.sees.slice(0, 8)) if (s && m.players[s.id] && Number.isFinite(s.yaw) && Number.isFinite(s.metres)) lineup.saw(id, s.id, s.yaw, s.metres, now());
    const hostAt = field.here('p1'), up = m.lining; if (!hostAt) return;
    if (m.phase === 'lobby' && up) {
      if (id !== up.id) return;
      const host = lineup.sees('p1', id, now()), guest = lineup.sees(id, 'p1', now()), done = lineup.pair('p1', id, hostAt, field.posOf(id), now()), fit = lineup.fit(id);
      if (fit) { m.lining = null; align(id, fit); return; }
      if (host !== up.host || guest !== up.guest || done !== up.done) { m.lining = { id, host, guest, done }; apply([]); }
    } else if (m.phase === 'live' && id !== 'p1' && now() > m.goAt && Object.values(m.players).filter((p) => p.online).length === 2) { // with two players there is no doubt who is who
      lineup.pair('p1', id, hostAt, field.posOf(id), now()); const fit = lineup.drift(id, field.markOf(id), now()); if (fit) align(id, fit);
    }
  };
  const handle = (id: string, a: Action) => {
    if (a.t === 'where') { field.report(id, a, now()); compare(id, a); return; } // frequent, so don't answer each one
    const ids = Object.keys(m.players);
    if (a.t === 'throw') { if (useThrow(m, id, a.kind, now())) apply([field.toss(a.kind, id, a.yaw, a.launch, ids, now())]); return; }
    if (a.t === 'ping') { // for your own team only, and not too many
      const off = a.off, p = m.players[id], ok = Array.isArray(a.off) && a.off.length === 2 && a.off.every((n) => Number.isFinite(n) && Math.abs(n) < 200);
      if (!p || p.dead || !ok || !['go', 'foe', 'crate'].includes(a.kind) || m.phase !== 'live' || now() < m.goAt || (m.mode !== 'teams' && !m.still) || now() - (pinged.get(id) ?? -1e9) < 600) return;
      pinged.set(id, now()); const seen = field.seenBy(id, m.still ? [id] : ids.filter((q) => m.players[q].team === p.team), now());
      apply([{ t: 'ping', from: id, kind: a.kind, rel: Object.fromEntries(Object.entries(seen).map(([q, v]) => [q, [Math.round((v[0] + off[0]) * 100) / 100, Math.round((v[1] + off[1]) * 100) / 100] as Vec])) }]); return;
    }
    if (a.t === 'face') { // either the player or the host can start it
      const p = m.players[a.id]; if (m.phase !== 'lobby' || a.id === 'p1' || (id !== a.id && id !== 'p1')) return;
      if (!a.on) { if (m.lining?.id === a.id) { m.lining = null; apply([]); } return; }
      if (!p?.online) return;
      const no = !field.marked('p1') ? 'The host picks a spot first' : m.lining && m.lining.id !== a.id ? `Wait for ${m.players[m.lining.id]?.name ?? 'the other player'} to finish` : '';
      if (no) { apply([{ t: 'refused', id, why: no }]); return; }
      lineup.forget(a.id); m.lining = { id: a.id, host: false, guest: false, done: 0 }; apply([]); return;
    }
    if (a.t === 'place') {
      // Before the match the host can move the zone, and then everyone marks it again. During it, only a phone that lost its place may.
      if (m.phase === 'lobby') { if (id === 'p1' && a.fresh) { field.unmark(); m.walls = []; m.corner = null; m.useWalls = false; m.facing = null; for (const p of Object.values(m.players)) p.placed = false; if (land) apply([{ t: 'land', land: null }]); } } else if (m.phase !== 'live' || field.marked(id)) return;
      if (m.lining && (id === 'p1' || id === m.lining.id)) m.lining = null;
      if (id === 'p1' && m.phase === 'lobby' && typeof a.yaw === 'number' && Number.isFinite(a.yaw)) m.facing ??= a.yaw;
      field.mark(id); m.players[id].placed = true; apply([]); return;
    }
    if (a.t === 'wall') {
      if (id !== 'p1' || m.phase !== 'lobby') return;
      // Usually the spot on the floor the host is pointing at; otherwise where they stand.
      const near = (p: Vec) => [...m.walls.flatMap(([q, w]) => [q, w]), ...(m.corner ? [m.corner] : [])].find((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.35);
      const raw = Array.isArray(a.at) && a.at.every((n) => Number.isFinite(n) && Math.abs(n) < 200) ? ([a.at[0], a.at[1]] as Vec) : field.here(id);
      const met = raw && near(raw), at = met || raw; // meets corners that are already there, so rooms close up
      if (a.do === 'set' && Array.isArray(a.walls)) { // walls the host's phone found by itself
        const ok = (p: unknown): p is Vec => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) < 200);
        m.walls = a.walls.filter((w) => Array.isArray(w) && ok(w[0]) && ok(w[1])).slice(0, 40).map((w) => (w[2] ? [w[0], w[1], LOW] : [w[0], w[1]])); m.corner = null;
      }
      if (a.do === 'clear') { m.walls = []; m.corner = null; }
      else if (a.do === 'undo') { // back one tap, so marking can go on from the corner before
        if (!m.corner) m.walls.pop(); else m.corner = m.walls.at(-1)?.[1] === m.corner ? m.walls.pop()![0] : null;
      }
      else if (a.do === 'stop') m.corner = null;
      else if (a.do === 'corner' && at) {
        const far = !m.corner || Math.hypot(at[0] - m.corner[0], at[1] - m.corner[1]) >= 0.4;
        if (!far) { apply([{ t: 'refused', id, why: 'Point at the other end of the wall first' }]); return; }
        if (m.corner && m.walls.length < 40) m.walls.push(a.low ? [m.corner, at, LOW] : [m.corner, at]);
        m.corner = m.corner && met ? null : at; // reached a corner that was already there: that wall is finished
      }
      m.useWalls = m.walls.length > 0;
      apply([]); return;
    }
    if (a.t === 'revive' && a.on) {
      const seen = Array.isArray(a.near) ? a.near.filter((n) => typeof n?.id === 'string' && Number.isFinite(n.metres) && n.metres > 0) : [];
      a = { ...a, near: [...seen, ...ids.flatMap((q) => { const v = q !== id && field.between(id, q, now()); return v ? [{ id: q, metres: Math.hypot(...v) }] : []; })] };
    }
    const e = act(m, id, a, now());
    if (a.t === 'fire' && typeof a.yaw === 'number' && typeof a.pitch === 'number') {
      const hit = e.flatMap((x) => (x.t === 'hit' ? [x.to] : []));
      // A hit also tells us exactly where the target was.
      for (const p of a.pellets) if (hit.includes(p.targetId)) field.sight(id, p.targetId, a.yaw, p.metres, now());
      for (const x of e) if (x.t === 'shot') Object.assign(x, { yaw: a.yaw, pitch: a.pitch, hit, rel: field.seenBy(id, ids, now()) });
    }
    if (e.some((x) => x.t === 'start' || x.t === 'over')) field.clear();
    apply(e);
  };
  const timer = setInterval(() => {
    for (const g of field.due(now())) {
      const e = blast(m, g.from, g.kind, g.near, now());
      if (g.first) e.unshift({ t: 'boom', n: g.n, kind: g.kind });
      if (e.length) apply(e);
    }
    for (const [id, at] of heard) if (now() - at > 8000) { heard.delete(id); leave(m, id); apply([]); }
    field.walls = m.phase === 'live' && m.useWalls ? m.walls : [];
    field.ceiling = m.indoor ? CEILING : 0;
    if (needsSpot(m)) for (const p of Object.values(m.players)) {
      const metres = field.fromZone(p.id);
      p.placed = metres !== null;
      p.inZone = m.goal === 'zone' && metres !== null && metres <= m.radius + (p.inZone ? ZONE.slack : 0); // a little slack, so the edge doesn't flicker
    }
    if (m.lining && !m.players[m.lining.id]?.online) { m.lining = null; apply([]); }
    m.spots = {}; for (const p of Object.values(m.players)) { const at = p.online && field.spot(p.id); if (at) m.spots[p.id] = at; }
    const e = tick(m, now());
    for (const p of Object.values(m.players)) if (p.helpUntil) e.push(...footsteps(m, p.id, field.walked(p.id), now()));
    if (e.length) apply(e);
    else if (links.size && now() - lastSent > (m.phase === 'live' ? 200 : 1000)) share();
  }, 50);

  const session: Session = {
    me: 'p1', code: '', host: true, match: m, now,
    send: (a) => handle('p1', a), as: handle, field,
    show: (to, kind, n, of, jpg) => passOn('p1', to, kind, n, of, jpg),
    speak: (b) => passVoice('p1', b),
    direct: (f) => apply(f(m, now()) ?? []),
    close() {
      clearInterval(timer);
      for (const c of links.values()) if (c.open) c.send({ t: 'bye' } satisfies ToPlayer);
      setTimeout(() => peer?.destroy(), 400); // give the goodbye time to leave
    },
  };
  if (!online) return Promise.resolve(session);

  const welcome = (c: DataConnection) => {
    let id = '';
    c.on('data', (raw) => {
      const msg = raw as ToHost;
      if (id && links.get(id) === c) {
        if (!heard.has(id) && m.players[id]) m.players[id].online = true;
        if (m.players[id]) heard.set(id, now());
      }
      if (msg?.t === 'hello' && !id && typeof msg.key === 'string') {
        const known = ids.get(msg.key);
        const next = known ?? `p${++count}`;
        if (!join(m, next, msg.name)) { c.send({ t: 'full' } satisfies ToPlayer); return; }
        id = next;
        ids.set(msg.key, id);
        links.get(id)?.close();
        links.set(id, c);
        heard.set(id, now());
        c.send({ t: 'welcome', id } satisfies ToPlayer);
        const looks = { ...m, now: now(), plan: m.phase === 'lobby' ? ground.plan : [] };
        c.send({ t: 'state', m: looks, e: land ? [{ t: 'land', land }] : [] } satisfies ToPlayer);
        apply([]);
      } else if (msg?.t === 'act' && id && msg.a) handle(id, msg.a);
      else if (msg?.t === 'pic' && id) passOn(id, msg.to, msg.kind, msg.n, msg.of, msg.jpg);
      else if (msg?.t === 'voice' && id) passVoice(id, msg.b ?? null);
    });
    c.on('close', () => { if (id && links.get(id) === c) { links.delete(id); heard.delete(id); leave(m, id); apply([]); } });
  };

  return new Promise((ok, fail) => {
    const attempt = (tries: number) => {
      const code = newCode();
      const p = new Peer(PREFIX + code);
      p.on('open', () => { peer = p; session.code = code; ok(session); });
      p.on('connection', welcome);
      p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 2000); });
      p.on('error', (e) => {
        if (peer) return; // already playing: phones stay connected without the introduction service
        p.destroy();
        if (e.type === 'unavailable-id' && tries) attempt(tries - 1);
        else { clearInterval(timer); fail(new Error('Could not start a match. Check your internet connection.')); }
      });
    };
    attempt(3);
  });
}

export function joinSession(code: string, name: string, h: Handlers): Promise<Session> {
  return new Promise((ok, fail) => {
    const peer = new Peer();
    let link: DataConnection | null = null, offset = 0, closed = false, joined = false, tries = 0, heardAt = 0;
    const session: Session = {
      me: '', code, host: false, match: newMatch(),
      now: () => performance.now() + offset,
      send: (a) => { if (link?.open) link.send({ t: 'act', a } satisfies ToHost); },
      show(to, kind, n, of, jpg) {
        if (!link?.open || (kind === 'live' && (link.dataChannel?.bufferedAmount ?? 0) > MAX_PIC)) return;
        link.send({ t: 'pic', to, kind, n, of, jpg } satisfies ToHost);
      },
      speak(b) { if (link?.open && (link.dataChannel?.bufferedAmount ?? 0) < 60000) link.send({ t: 'voice', b } satisfies ToHost); },
      direct: () => {},
      close() { closed = true; clearTimeout(limit); clearInterval(pulse); peer.destroy(); },
    };
    const giveUp = (why: string) => {
      if (closed) return;
      session.close();
      if (joined) h.lost(why); else fail(new Error(why));
    };
    const limit = setTimeout(() => { if (!joined) giveUp('Could not reach that match. Try putting both phones on the same Wi-Fi.'); }, 15000);

    const retry = () => {
      if (closed) return;
      if (++tries > 5) { giveUp('Lost the connection to the host.'); return; }
      heardAt = performance.now();
      if (peer.disconnected && !peer.destroyed) peer.reconnect();
      connect();
    };
    const pulse = setInterval(() => {
      if (!joined || closed) return;
      if (link?.open) link.send({ t: 'ping' } satisfies ToHost);
      if (performance.now() - heardAt > 6000) retry();
    }, 2000);
    const connect = () => {
      const c = peer.connect(PREFIX + code, { reliable: true });
      link = c;
      c.on('open', () => c.send({ t: 'hello', key: myKey(), name } satisfies ToHost));
      c.on('data', (raw) => {
        const msg = raw as ToPlayer;
        if (link !== c) return;
        heardAt = performance.now();
        if (msg.t === 'bye') giveUp('The host ended the match.');
        if (msg.t === 'full') giveUp('That match is full.');
        if (msg.t === 'welcome') session.me = msg.id;
        if (msg.t === 'pic') { const jpg = picture(msg.jpg); if (jpg) h.pic({ from: String(msg.from), kind: msg.kind, n: Number(msg.n), of: Math.min(40, Number(msg.of)), jpg }); }
        if (msg.t === 'voice') { const b = msg.b ? voiceBytes(msg.b) : null; if (b || !msg.b) h.voice(String(msg.from), b); }
        if (msg.t === 'state' && session.me) {
          tries = 0;
          const old = session.match.players;
          for (const p of Object.values(msg.m.players) as Player[]) p.look ??= old[p.id]?.look ?? null;
          session.match = msg.m;
          offset = msg.m.now - performance.now();
          if (!joined) { joined = true; ok(session); }
          if (msg.e.length) h.events(msg.e);
          h.changed();
        }
      });
      c.on('close', () => {
        if (closed || link !== c) return;
        setTimeout(() => { if (link === c) retry(); }, 1200);
      });
    };
    peer.on('open', () => { if (!link) connect(); });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') { if (!joined || ++tries > 5) giveUp(joined ? 'The host left the match.' : 'No match with that code.'); else setTimeout(() => !closed && connect(), 1500); }
      else if (!joined) giveUp('Could not connect. Check your internet connection.');
    });
  });
}
