// The home page: a frosted window onto a snowy treeline, with a weapon behind the glass. Wipe it with a finger.
const still = matchMedia('(prefers-reduced-motion: reduce)');
interface Wipe { x: number; y: number; r: number; at: number } // at = Infinity: never freezes over again
const LASTS = 9000;

export class Frost {
  private scene = document.getElementById('scene') as HTMLCanvasElement;
  private glass = document.getElementById('glass') as HTMLCanvasElement;
  private crystals = document.createElement('canvas');
  private small = document.createElement('canvas');
  private mask = document.createElement('canvas');
  private dab = document.createElement('canvas');
  private wipes: Wipe[] = [];
  private size = '';
  private drawn = 0;
  private opened = 0;
  private w = 0;
  private h = 0;

  /** `pane` is the part of the page where the weapon hangs. */
  constructor(private pane: HTMLElement, private view: HTMLCanvasElement) {
    const d = this.dab, g = (d.width = d.height = 64, d.getContext('2d')!), soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    soft.addColorStop(0, '#000'); soft.addColorStop(0.62, 'rgba(0,0,0,.92)'); soft.addColorStop(1, 'transparent');
    g.fillStyle = soft; g.fillRect(0, 0, 64, 64);
    let from: { x: number; y: number } | null = null;
    const wipe = (e: PointerEvent) => {
      if (!from) return;
      const n = Math.max(1, Math.ceil(Math.hypot(e.clientX - from.x, e.clientY - from.y) / 14));
      for (let i = 1; i <= n; i++) this.wipes.push({ x: from.x + ((e.clientX - from.x) * i) / n, y: from.y + ((e.clientY - from.y) * i) / n, r: 34, at: performance.now() });
      from = { x: e.clientX, y: e.clientY };
    };
    pane.addEventListener('pointerdown', (e) => { pane.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY }; wipe(e); });
    pane.addEventListener('pointermove', wipe);
    for (const k of ['pointerup', 'pointercancel']) pane.addEventListener(k, () => { from = null; });
  }

  private build() {
    this.w = innerWidth; this.h = innerHeight;
    for (const c of [this.scene, this.glass, this.crystals]) { c.width = this.w; c.height = this.h; }
    this.mask.width = Math.ceil(this.w / 3); this.mask.height = Math.ceil(this.h / 3);
    this.small.width = Math.ceil(this.w / 20); this.small.height = Math.ceil(this.h / 20);
    this.paintScene(); this.paintCrystals();
  }
  /** Overcast sky, two rows of pines fading into the mist, snow in front. */
  private paintScene() {
    const { w, h } = this, g = this.scene.getContext('2d')!, r = this.pane.getBoundingClientRect(), ground = r.top + r.height * 0.86;
    const sky = g.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, '#a9c0cd'); sky.addColorStop(1, '#dfe9ee'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [tint, tall, gap, drop] of [['#a3b8c3', 0.62, 17, -6], ['#6d8896', 0.8, 27, 0], ['#36525f', 1.02, 43, 7]] as const) {
      g.fillStyle = tint;
      for (let x = -20; x < w + 20; x += gap * (0.6 + rnd() * 0.8)) {
        const top = r.height * tall * (0.62 + rnd() * 0.42), base = ground + drop, wide = top * 0.2;
        g.beginPath(); g.moveTo(x, base - top);
        for (let i = 1; i <= 9; i++) { const k = i / 9, y = base - top + top * k * 0.95; g.lineTo(x + wide * k * (0.85 + rnd() * 0.35), y); g.lineTo(x + wide * k * 0.5, y - top * 0.012); }
        g.lineTo(x, base);
        for (let i = 9; i >= 1; i--) { const k = i / 9, y = base - top + top * k * 0.95; g.lineTo(x - wide * k * 0.5, y - top * 0.012); g.lineTo(x - wide * k * (0.85 + rnd() * 0.35), y); }
        g.fill();
      }
    }
    const snow = g.createLinearGradient(0, ground, 0, h); snow.addColorStop(0, '#eff5f8'); snow.addColorStop(1, '#c3d3dc'); g.fillStyle = snow;
    g.beginPath(); g.moveTo(0, ground + 4); for (let x = 0; x <= w; x += 30) g.lineTo(x, ground + 5 + Math.sin(x / 90) * 5); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  }
  /** Ice ferns growing in from the edges of the glass. */
  private paintCrystals() {
    const { w, h } = this, g = this.crystals.getContext('2d')!; g.lineCap = 'round';
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // A curling spine with barbs that shorten towards the tip, and finer barbs on the big ones.
    const fern = (x: number, y: number, a: number, long: number, depth: number) => {
      const gap = depth === 2 ? 9 : depth === 1 ? 6 : 5, steps = Math.max(2, Math.round(long / gap)), bend = (rnd() - 0.5) * (depth === 2 ? 0.07 : 0.03);
      for (let i = 0; i < steps; i++) {
        const nx = x + Math.cos(a) * gap, ny = y + Math.sin(a) * gap, left = 1 - i / steps;
        g.globalAlpha = [0.3, 0.42, 0.8][depth] * (0.45 + left * 0.55); g.lineWidth = [0.6, 0.9, 1.8][depth] * (0.5 + left * 0.5);
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        if (depth) for (const s of [-1, 1]) fern(nx, ny, a + s * (depth === 2 ? 0.8 : 0.7), (depth === 2 ? long * 0.3 : long * 0.36) * Math.sin(Math.PI * (0.2 + 0.8 * left)) * (0.75 + rnd() * 0.4), depth - 1);
        x = nx; y = ny; a += bend;
      }
    };
    g.strokeStyle = '#fff';
    const round = 2 * (w + h), n = Math.round(round / 105);
    for (let i = 0; i < n; i++) {
      let d = ((i + rnd() * 0.8) / n) * round, x = 0, y = 0, a = 0;
      if (d < w) { x = d; a = Math.PI / 2; } else if ((d -= w) < h) { x = w; y = d; a = Math.PI; } else if ((d -= h) < w) { x = d; y = h; a = -Math.PI / 2; } else y = d - w;
      fern(x, y, a + (rnd() - 0.5) * 1.1, Math.min(w, h, 700) * (0.13 + rnd() * 0.25), 2);
    }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < (w * h) / 700; i++) { const s = rnd() * 1.5; g.fillRect(rnd() * w, rnd() * h, s, s); }
  }
  /** One slow wipe across the middle, so people can see what is behind. */
  private open(now: number) {
    const r = this.pane.getBoundingClientRect(), k = still.matches ? 1 : Math.min(1, (now - this.opened) / 1100), e = 1 - Math.pow(1 - k, 3), out: Wipe[] = [];
    for (let i = 0; i <= 60 * e; i++) { const t = i / 60; out.push({ x: r.left + r.width * (0.06 + t * 0.88), y: r.top + r.height * (0.5 + Math.sin(t * 9) * 0.035), r: r.height * 0.5, at: Infinity }); }
    return out;
  }
  /** Draw straight after the weapon, while its picture is still there to copy. */
  frame(now: number) {
    const size = `${innerWidth}x${innerHeight}x${this.pane.offsetTop}x${this.pane.offsetHeight}`; // fonts arriving can move the pane
    if (size !== this.size) { this.size = size; this.build(); if (!this.opened) this.opened = now + 350; }
    if (now - this.drawn < 32) return;
    this.drawn = now;
    const { w, h } = this, s = this.small.getContext('2d')!, m = this.mask.getContext('2d')!, g = this.glass.getContext('2d')!;
    // Shrinking and stretching blurs what is behind the ice, on every phone.
    s.drawImage(this.scene, 0, 0, this.small.width, this.small.height); s.drawImage(this.view, 0, 0, this.small.width, this.small.height);
    this.wipes = this.wipes.filter((p) => now - p.at < LASTS).slice(-500);
    m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, this.mask.width, this.mask.height); m.scale(1 / 3, 1 / 3);
    for (const p of [...this.open(now), ...this.wipes]) { m.globalAlpha = p.at === Infinity ? 1 : Math.min(1, (LASTS - (now - p.at)) / 4000); m.drawImage(this.dab, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
    m.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high'; g.drawImage(this.small, 0, 0, w, h);
    g.fillStyle = 'rgba(222,235,242,.62)'; g.fillRect(0, 0, w, h);
    g.drawImage(this.crystals, 0, 0);
    g.globalCompositeOperation = 'destination-out'; g.drawImage(this.mask, 0, 0, w, h);
  }
  /** Freeze over again next time the page is shown. */
  reset() { this.wipes = []; this.opened = performance.now() + 250; this.size = ''; }
}
