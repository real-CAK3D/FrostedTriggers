// What getting shot does to the glass: bullet holes with cracks, and blood that splatters, runs down and stays.
// Blood is kept as a map of how thick it is at each point, then lit like a wet surface. Only the parts that change are redrawn.
const FULL = 0.34; // most of the screen that blood may cover, so the game stays playable
const HOLES = 6;
const EDGE = 0.3; // thickness where blood starts to show
type Crack = { x: number; y: number; size: number; hole: boolean; seed: number }; // x and y as shares of the screen
interface Drip { x: number; y: number; r: number; v: number; left: number; hold: number }

/** Repeatable randomness, so holes look the same after the phone is turned. */
function dice(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const between = (a: number, b: number) => a + Math.random() * (b - a);

export class Wounds {
  amount: 'full' | 'light' | 'off' = 'full';
  private w = 0; private h = 0;
  private thick = new Float32Array(0);
  private cracks: Crack[] = [];
  private drips: Drip[] = [];
  private sites: { x: number; y: number }[] = []; // where it can run from, in map points
  private dirty: [number, number, number, number] | null = null;
  private nextDrip = 0;
  private last = 0;
  private cover = 0;
  constructor(private blood: HTMLCanvasElement, private glass: HTMLCanvasElement) { addEventListener('resize', () => this.resize()); this.resize(); }
  get marks() { return { holes: this.cracks.length, cover: this.cover, drips: this.drips.length }; }

  private resize() {
    const k = Math.min(1, 900 / Math.max(innerWidth, innerHeight)), w = Math.max(2, Math.round(innerWidth * k)), h = Math.max(2, Math.round(innerHeight * k)), old = this.thick, ow = this.w, oh = this.h;
    this.thick = new Float32Array(w * h); this.w = w; this.h = h;
    if (ow && this.cover) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.thick[y * w + x] = old[Math.floor((y / h) * oh) * ow + Math.floor((x / w) * ow)];
    this.drips = []; this.sites = this.sites.map((s) => ({ x: (s.x / ow) * w, y: (s.y / oh) * h }));
    this.blood.width = w; this.blood.height = h;
    const sharp = Math.min(2, devicePixelRatio || 1); this.glass.width = Math.round(innerWidth * sharp); this.glass.height = Math.round(innerHeight * sharp);
    this.dirty = [0, 0, w, h]; for (const c of this.cracks) this.shatter(c);
  }
  /** Back on your feet: clean glass. */
  clear() {
    this.thick.fill(0); this.cracks = []; this.drips = []; this.sites = []; this.cover = 0; this.dirty = null;
    this.blood.getContext('2d')!.clearRect(0, 0, this.w, this.h); this.glass.getContext('2d')!.clearRect(0, 0, this.glass.width, this.glass.height);
  }

  /** A bullet or a blast reached you. `flesh` is the damage that got past the armor. */
  hit(kind: 'bullet' | 'blast', flesh: number) {
    if (this.amount === 'off') return;
    // Anywhere but the very middle, so there is always something to aim through.
    const spot = () => { // up in the view, not behind the buttons
      const tall = innerHeight > innerWidth, a = Math.random() * 7, d = between(0.62, 1); return tall ? [0.5 + Math.cos(a) * d * 0.38, 0.41 + Math.sin(a) * d * 0.25] : [0.5 + Math.cos(a) * d * 0.29, 0.46 + Math.sin(a) * d * 0.34]; };
    const [x, y] = spot(), light = this.amount === 'light' ? 0.6 : 1;
    this.crack({ x, y, size: (kind === 'bullet' ? between(0.24, 0.36) : between(0.45, 0.6)) * light, hole: kind === 'bullet', seed: Math.random() * 1e9 });
    if (flesh <= 0) return;
    const size = Math.min(1, 0.45 + flesh / 70) * light;
    this.splat(x * this.w, y * this.h, size);
    if (kind === 'blast') for (let i = 0; i < 3; i++) { const [bx, by] = spot(); this.splat(bx * this.w, by * this.h, size * 0.55); }
  }

  // ---- Blood ----------------------------------------------------------------------------------
  private blob(x: number, y: number, r: number, much: number) {
    const { w, h, thick } = this, x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(w - 1, Math.ceil(x + r)), y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(h - 1, Math.ceil(y + r));
    if (x0 > x1 || y0 > y1) return;
    const clear = Math.min(w, h) * 0.17;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = ((i - x) ** 2 + (j - y) ** 2) / (r * r);
      if (d >= 1) continue;
      const mid = Math.hypot(i - w / 2, j - h / 2) / clear, k = j * w + i;
      thick[k] = Math.min(mid < 1 ? 0.2 + mid * 0.6 : 1.7, Math.max(thick[k], thick[k] * 0.72 + much * (1 - d) ** 2)); // stays thin around the crosshair
    }
    const q = this.dirty; this.dirty = q ? [Math.min(q[0], x0), Math.min(q[1], y0), Math.max(q[2], x1 + 1), Math.max(q[3], y1 + 1)] : [x0, y0, x1 + 1, y1 + 1];
  }
  private splat(x: number, y: number, size: number) {
    if (this.cover > FULL) size *= 0.35;
    const u = Math.min(this.w, this.h) * 0.185 * size, lean = Math.random() * 7;
    for (let i = 0; i < 22; i++) { const a = Math.random() * 7, d = Math.random() ** 0.8 * u * 1.15; this.blob(x + Math.cos(a) * d, y + Math.sin(a) * d, u * between(0.25, 0.7) * (1.25 - d / u / 2), between(0.45, 1)); }
    // Spikes thrown outwards, mostly one way, breaking up into drops.
    for (let i = 0; i < 20; i++) {
      const wild = i % 3 === 0, a = lean + (Math.random() - 0.5) * (wild ? 6.3 : 2.4), far = u * (wild ? between(1.2, 1.9) : 1.2 + 2 * Math.random() ** 2), curl = between(-0.12, 0.12); let r = u * between(0.07, 0.24);
      // A streak that is joined near the middle and torn into uneven drops further out.
      for (let d = u * 0.75; d < far; ) {
        const out = (d - u * 0.75) / (far - u * 0.75 + 1), at = a + curl * out, wobble = r * between(-0.3, 0.3);
        if (Math.random() > out * 0.75) this.blob(x + Math.cos(at) * d + wobble, y + Math.sin(at) * d + wobble, Math.max(1.6, r * between(0.6, 1.1)), between(0.6, 1));
        d += Math.max(1.5, r * between(0.3, 0.5 + out * 2.2)); r *= 0.965;
      }
      this.blob(x + Math.cos(a + curl) * far * 1.05, y + Math.sin(a + curl) * far * 1.05, Math.max(2, u * between(0.05, 0.15)), 1.1);
    }
    for (let i = 0; i < 26; i++) { const a = Math.random() * 7, d = u * between(1.1, 4.2); this.blob(x + Math.cos(a) * d, y + Math.sin(a) * d, between(1.4, 1.8 + u * 0.07), between(0.6, 1)); }
    this.sites.push({ x, y: y + u * 0.5 }); if (this.sites.length > 8) this.sites.shift();
    for (let i = 0; i < 4; i++) this.run(x + between(-0.8, 0.8) * u, y + between(0.2, 0.9) * u, size);
  }
  private run(x: number, y: number, size: number) {
    if (this.drips.length > 9) return;
    const u = Math.min(this.w, this.h);
    this.drips.push({ x, y, r: u * between(0.009, 0.021) * (0.6 + size * 0.5), v: between(20, 70), left: this.h * between(0.12, 0.5), hold: Math.random() * 0.5 });
  }
  /** A hand across the glass: it thins what is there and leaves smears. The holes stay. */
  wipe() {
    const { w, h, thick } = this;
    this.drips = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x; if (!thick[k]) continue;
      const line = y - (x - w / 2) * 0.22, streak = 0.5 + 0.5 * Math.sin(line * 0.21) * Math.sin(line * 0.067 + 1.3);
      thick[k] *= Math.abs(line / h - 0.46) < 0.34 ? 0.16 + 0.5 * streak * streak : 0.8;
    }
    this.dirty = [0, 0, w, h];
  }

  frame(now: number, bleeding: boolean) {
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (bleeding && now > this.nextDrip && this.sites.length && this.amount !== 'off') {
      this.nextDrip = now + between(900, 2400) * (this.amount === 'light' ? 2 : 1);
      const s = this.sites[Math.floor(Math.random() * this.sites.length)], u = Math.min(this.w, this.h) * 0.07;
      if (this.cover < FULL) this.run(s.x + between(-u, u), s.y + between(-u * 0.5, u * 0.5), 0.8);
    }
    for (const d of this.drips) {
      if ((d.hold -= dt) > 0) continue;
      if (Math.random() < dt * 0.8) d.hold = between(0.15, 0.9); // it sticks, gathers, then runs again
      const go = d.v * dt * (this.h / 800), steps = Math.max(1, Math.ceil(go / (d.r * 0.5)));
      for (let i = 0; i < steps; i++) { d.y += go / steps; d.x += (Math.random() - 0.5) * 0.35; this.blob(d.x, d.y, d.r * between(0.8, 1.05), 0.85); }
      d.left -= go; d.r *= 1 - dt * 0.035;
      if (d.left <= 0 || d.y > this.h) { this.blob(d.x, d.y, d.r * 1.55, 1.4); d.left = 0; } // the bead where it stops
    }
    if (this.drips.length) this.drips = this.drips.filter((d) => d.left > 0);
    if (this.dirty) this.light();
  }
  /** Turns thickness into something wet: thin is bright red, thick is nearly black, slopes catch the light. */
  private light() {
    const { w, h, thick } = this, [a, b, c, d] = this.dirty!, x0 = Math.max(0, a - 1), y0 = Math.max(0, b - 1), x1 = Math.min(w, c + 1), y1 = Math.min(h, d + 1), img = this.blood.getContext('2d')!.createImageData(x1 - x0, y1 - y0), out = img.data;
    this.dirty = null;
    for (let y = y0, i = 0; y < y1; y++) for (let x = x0; x < x1; x++, i += 4) {
      const k = y * w + x, t = thick[k];
      if (t < EDGE - 0.12) continue;
      const gx = (x + 1 < w ? thick[k + 1] : t) - (x ? thick[k - 1] : t), gy = (y + 1 < h ? thick[k + w] : t) - (y ? thick[k - w] : t);
      const alpha = Math.min(1, (t - EDGE + 0.12) / 0.16), deep = Math.min(1, Math.max(0, (t - EDGE) / 0.9)), slope = (gx + gy) * 1.5, shine = Math.min(120, Math.max(0, slope - 0.22) * 210) * (0.35 + 0.65 * deep), rim = t < EDGE + 0.14 ? 0.72 : 1;
      const lit = (1 - Math.max(-0.45, Math.min(0.35, -slope * 0.9))) * rim;
      out[i] = (158 - 82 * deep) * lit + shine; out[i + 1] = (10 - 6 * deep) * lit + shine * 0.82; out[i + 2] = (12 - 6 * deep) * lit + shine * 0.8;
      out[i + 3] = 255 * alpha * (0.86 + 0.12 * deep);
    }
    this.blood.getContext('2d')!.putImageData(img, x0, y0);
    let n = 0, all = 0; for (let k = 0; k < thick.length; k += 37) { all++; if (thick[k] > EDGE) n++; } this.cover = n / all;
  }

  // ---- Broken glass ---------------------------------------------------------------------------
  private crack(c: Crack) {
    if (this.cracks.length >= HOLES) { this.cracks.shift(); this.glass.getContext('2d')!.clearRect(0, 0, this.glass.width, this.glass.height); for (const o of this.cracks) this.shatter(o); }
    this.cracks.push(c); this.shatter(c);
  }
  private shatter(c: Crack) {
    const g = this.glass.getContext('2d')!, W = this.glass.width, H = this.glass.height, u = Math.min(W, H), R = u * c.size, r = dice(c.seed), pick = (a: number, b: number) => a + r() * (b - a), px = u / 390;
    g.save(); g.translate(c.x * W, c.y * H); g.lineJoin = 'round'; g.lineCap = 'round';
    const n = Math.round(pick(10, 15)), hole = c.hole ? u * pick(0.02, 0.026) : u * 0.006;
    // Long cracks, each a jagged line of points going outwards.
    const rays = Array.from({ length: n }, (_, i) => {
      const at = ((i + pick(-0.32, 0.32)) / n) * Math.PI * 2, long = R * (i % 3 === 0 ? pick(0.8, 1.15) : pick(0.35, 0.75)), pts: [number, number][] = []; let bend = at;
      for (let k = 0; k <= 9; k++) { const d = hole + ((long - hole) * k) / 9; bend += pick(-0.07, 0.07); pts.push([Math.cos(bend) * d, Math.sin(bend) * d]); }
      return pts;
    });
    const path = (p: [number, number][]) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    /** A crack is a bright edge with a dark one beside it. */
    const line = (p: [number, number][], wide: number, strong: number) => {
      g.save(); g.translate(0.9 * px, 1.1 * px); g.strokeStyle = `rgba(4,10,14,${0.55 * strong})`; g.lineWidth = wide * 1.25; path(p); g.stroke(); g.restore();
      g.strokeStyle = `rgba(238,248,252,${0.88 * strong})`; g.lineWidth = wide; path(p); g.stroke();
    };
    // Pieces between the cracks sit at slightly different angles, so some look paler and some darker.
    rays.forEach((p, i) => {
      const q = rays[(i + 1) % n], k = Math.floor(pick(3, 8)), pale = r() > 0.45;
      path([...p.slice(0, k + 1), ...q.slice(0, k).reverse()]); g.closePath(); g.fillStyle = pale ? `rgba(225,240,246,${pick(0.04, 0.17)})` : `rgba(6,14,20,${pick(0.04, 0.2)})`; g.fill();
    });
    for (const ring of [1, 2, 4, 6]) rays.forEach((p, i) => { // broken rings joining them up
      if (r() > (ring < 3 ? 0.82 : 0.45)) return;
      const q = rays[(i + 1) % n], a = p[ring], b = q[Math.max(1, ring + (r() > 0.6 ? 1 : 0))]; line([a, [(a[0] + b[0]) / 2 * pick(0.96, 1.1), (a[1] + b[1]) / 2 * pick(0.96, 1.1)], b], pick(0.5, 1) * px, 0.7);
    });
    for (const p of rays) {
      for (let k = 0; k < 9; k++) line([p[k], p[k + 1]], (1.7 - k * 0.15) * px, 1 - k * 0.065);
      if (r() > 0.4) { const k = Math.floor(pick(3, 7)), a = Math.atan2(p[k][1], p[k][0]) + (r() > 0.5 ? 1 : -1) * pick(0.35, 0.7), d = R * pick(0.1, 0.28); line([p[k], [p[k][0] + Math.cos(a) * d * 0.5, p[k][1] + Math.sin(a) * d * 0.5], [p[k][0] + Math.cos(a + pick(-0.2, 0.2)) * d, p[k][1] + Math.sin(a + pick(-0.2, 0.2)) * d]], 0.7 * px, 0.75); }
    }
    // Crushed white glass around the hole.
    const jag = (rad: number, rough: number) => Array.from({ length: 22 }, (_, i): [number, number] => { const a = (i / 22) * Math.PI * 2, d = rad * pick(1 - rough, 1 + rough); return [Math.cos(a) * d, Math.sin(a) * d]; });
    const frost = g.createRadialGradient(0, 0, hole * 0.6, 0, 0, hole * 3.1); frost.addColorStop(0, 'rgba(240,248,252,.95)'); frost.addColorStop(0.4, 'rgba(226,238,244,.62)'); frost.addColorStop(1, 'rgba(226,238,244,0)');
    path(jag(hole * 2.6, 0.28)); g.closePath(); g.fillStyle = frost; g.fill();
    for (let i = 0; i < 46; i++) { const a = r() * 7, d = hole * pick(1, 2.7), s = hole * pick(0.08, 0.3); path([[Math.cos(a) * d, Math.sin(a) * d], [Math.cos(a) * d + pick(-s, s), Math.sin(a) * d + pick(-s, s)], [Math.cos(a + 0.12) * d, Math.sin(a + 0.12) * d]]); g.closePath(); g.fillStyle = r() > 0.4 ? `rgba(255,255,255,${pick(0.3, 0.9)})` : `rgba(10,20,26,${pick(0.2, 0.5)})`; g.fill(); }
    if (c.hole) {
      const edge = jag(hole, 0.13); path(edge); g.closePath(); const deep = g.createRadialGradient(-hole * 0.25, -hole * 0.3, 0, 0, 0, hole); deep.addColorStop(0, '#000'); deep.addColorStop(0.75, '#05080a'); deep.addColorStop(1, '#1c272d'); g.fillStyle = deep; g.fill();
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 0.9 * px; path(edge.slice(2, 12)); g.stroke(); // light catches the lower lip
    }
    g.restore();
  }
}
