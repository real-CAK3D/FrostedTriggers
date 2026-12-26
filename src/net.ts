// One phone hosts and is the referee. The others connect straight to it (WebRTC).
// PeerJS's free public service only introduces the phones to each other.
import Peer, { type DataConnection } from 'peerjs';
import { Field } from './field';
import { act, blast, join, leave, newMatch, tick, type Action, type GameEvent, type Match, type Player, useThrow } from './rules';

type ToHost = { t: 'hello'; key: string; name: string } | { t: 'act'; a: Action } | { t: 'ping' };
type ToPlayer = { t: 'welcome'; id: string } | { t: 'full' } | { t: 'bye' } | { t: 'state'; m: Match; e: GameEvent[] };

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
  /** Host only: change the match directly, then tell everyone. */
  direct(change: (m: Match, now: number) => GameEvent[] | void): void;
  /** Host only: act for a practice drone, and say where it is. */
  as?(id: string, a: Action): void;
  field?: Field;
  close(): void;
}
export interface Handlers { events(e: GameEvent[]): void; changed(): void; lost(why: string): void }

export function hostSession(name: string, h: Handlers, online: boolean): Promise<Session> {
  const m = newMatch();
  const now = () => performance.now();
  join(m, 'p1', name);
  const links = new Map<string, DataConnection>(); // player id -> connection
  const ids = new Map<string, string>(); // private key -> player id
  let count = 1, queue: GameEvent[] = [], lastSent = 0, peer: Peer | null = null;

  const share = () => {
    lastSent = now();
    m.now = lastSent;
    // Outfits don't change mid-match, so leave them out to keep messages small.
    const slim = m.phase !== 'live' ? m : { ...m, players: Object.fromEntries(Object.entries(m.players).map(([k, p]) => [k, { ...p, look: null }])) };
    const msg: ToPlayer = { t: 'state', m: slim, e: queue };
    queue = [];
    for (const c of links.values()) if (c.open) c.send(msg);
  };
  const apply = (e: GameEvent[]) => { queue.push(...e); if (e.length) h.events(e); share(); h.changed(); };

  const heard = new Map<string, number>(); // when each phone last spoke, so locked phones drop out
  const field = new Field();
  const handle = (id: string, a: Action) => {
    if (a.t === 'where') { field.report(id, a, now()); return; } // frequent, so don't answer each one
    const ids = Object.keys(m.players);
    if (a.t === 'throw') { if (useThrow(m, id, a.kind, now())) apply([field.toss(a.kind, id, a.yaw, a.launch, ids, now())]); return; }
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
    const e = tick(m, now());
    if (e.length) apply(e);
    else if (links.size && now() - lastSent > (m.phase === 'live' ? 200 : 1000)) share();
  }, 50);

  const session: Session = {
    me: 'p1', code: '', host: true, match: m, now,
    send: (a) => handle('p1', a), as: handle, field,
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
        const looks = { ...m, now: now() };
        c.send({ t: 'state', m: looks, e: [] } satisfies ToPlayer);
        apply([]);
      } else if (msg?.t === 'act' && id && msg.a) handle(id, msg.a);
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
