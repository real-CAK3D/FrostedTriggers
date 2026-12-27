// The kill cam and the spectator picture. Each phone keeps the last few seconds of what its player saw, in memory only.
import type { Camera } from './camera';

export interface Pic { from: string; kind: 'replay' | 'live'; n: number; of: number; jpg: ArrayBuffer }
const EVERY = 130, KEEP = 18, LONG = 300; // about 8 small pictures a second, the last 2.3 seconds
export const MAX_PIC = 60000; // bytes

/** Only real picture bytes get through: other phones are not trusted. */
export function picture(v: unknown): ArrayBuffer | null {
  const b = v instanceof ArrayBuffer ? v : ArrayBuffer.isView(v) ? (v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer) : null;
  if (!b || b.byteLength < 100 || b.byteLength > MAX_PIC) return null;
  const h = new Uint8Array(b, 0, 2);
  return h[0] === 0xff && h[1] === 0xd8 ? b : null;
}

export class Recorder {
  private box = document.createElement('canvas');
  private shots: { at: number; jpg: ArrayBuffer }[] = [];
  private last = 0;
  private busy = false;
  constructor(private camera: Camera, private over: HTMLCanvasElement) {}
  clear() { this.shots = []; }
  /** Call straight after drawing, so the weapon is still on the canvas. */
  grab(now: number, each?: (jpg: ArrayBuffer) => void) {
    const v = this.camera.source;
    if (this.busy || now - this.last < EVERY || !this.camera.on || document.hidden) return;
    this.last = now;
    const k = LONG / Math.max(innerWidth, innerHeight), w = Math.round(innerWidth * k), h = Math.round(innerHeight * k), g = this.box.getContext('2d')!;
    if (this.box.width !== w || this.box.height !== h) { this.box.width = w; this.box.height = h; }
    const a = this.camera.toCamera(0, 0), b = this.camera.toCamera(innerWidth, innerHeight);
    g.fillStyle = '#10222c'; g.fillRect(0, 0, w, h);
    g.drawImage(v, a.x, a.y, b.x - a.x, b.y - a.y, 0, 0, w, h);
    if (!this.camera.ar) g.drawImage(this.over, 0, 0, w, h); // real AR draws straight to the screen, so there is nothing to copy
    g.fillStyle = '#ff6a13'; g.fillRect(w / 2 - 7, h / 2 - 0.75, 14, 1.5); g.fillRect(w / 2 - 0.75, h / 2 - 7, 1.5, 14);
    this.busy = true;
    this.box.toBlob(async (blob) => {
      const jpg = blob && picture(await blob.arrayBuffer());
      this.busy = false;
      if (!jpg) return;
      this.shots.push({ at: now, jpg });
      if (this.shots.length > KEEP) this.shots.shift();
      each?.(jpg);
    }, 'image/jpeg', 0.55);
  }
  /** The last moments, oldest first. */
  recent() { const since = performance.now() - 2600; return this.shots.filter((s) => s.at > since).map((s) => s.jpg); }
}

export class Player {
  private clip: (ImageBitmap | undefined)[] = [];
  private from = '';
  private started = 0;
  private turn = 0;
  lastLive = 0;
  constructor(private canvas: HTMLCanvasElement) {}
  get showing() { return !!this.started; }
  get who() { return this.from; }
  stop() { this.clip.forEach((b) => b?.close()); this.clip = []; this.from = ''; this.started = 0; this.lastLive = 0; this.turn++; }
  async take(p: Pic) {
    const turn = this.turn;
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(new Blob([p.jpg], { type: 'image/jpeg' })); } catch { return; }
    if (turn !== this.turn || bmp.width > 1000 || bmp.height > 1000) { bmp.close(); return; }
    if (p.kind === 'live') { this.lastLive = performance.now(); this.draw(bmp); bmp.close(); return; }
    if (this.from !== p.from) { this.clip.forEach((b) => b?.close()); this.clip = []; this.from = p.from; this.started = 0; }
    this.clip[p.n]?.close(); this.clip[p.n] = bmp;
    if (!this.started && p.n === p.of - 1) this.started = performance.now();
  }
  private draw(b: ImageBitmap) {
    if (this.canvas.width !== b.width || this.canvas.height !== b.height) { this.canvas.width = b.width; this.canvas.height = b.height; }
    this.canvas.getContext('2d')!.drawImage(b, 0, 0);
  }
  /** Plays the replay at the speed it happened, slows down for the last shots, holds, then goes round again. */
  frame(now: number) {
    if (!this.started) return;
    const n = this.clip.length, slow = Math.min(6, n), time = (n - slow) * EVERY + slow * EVERY * 2.5, t = (now - this.started) % (time + 700), quick = (n - slow) * EVERY;
    const i = Math.min(n - 1, Math.floor(t < quick ? t / EVERY : n - slow + (t - quick) / (EVERY * 2.5)));
    const b = this.clip[i]; if (b) this.draw(b);
  }
}
