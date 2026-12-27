// The rear camera, and finding people in it. Pictures are looked at on the phone and never sent anywhere.
import { PoseLandmarker } from '@mediapipe/tasks-vision';
import { Quaternion, Vector3 } from 'three';
import loader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import binary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import { colourBins, shapeOf, type Body, type Pt } from './aim';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
// Phone main cameras see roughly 66 degrees across the long side.
const FOCAL = 0.5 / Math.tan((66 / 2) * (Math.PI / 180));

export class Camera {
  zoom = 1;
  brightness = 0.6;
  detectorReady = false;
  detectMs = 0;
  private seen: { bodies: Body[]; at: number; look?: Quaternion | null }[] = [{ bodies: [], at: -1e9 }, { bodies: [], at: -1e9 }];
  private pose: PoseLandmarker | null = null;
  private crop = document.createElement('canvas');
  private swatch = document.createElement('canvas');
  private turn = 0;
  private running = false;

  /** Real AR has its own camera picture, so it stands in for the video. `focal` is a share of the picture's height. */
  ar: { feed: HTMLCanvasElement; look: Quaternion; focal: () => number; upsideDown: () => void } | null = null;
  /** Which way the phone points right now. */
  facing: () => Quaternion | null = () => null;

  constructor(public video: HTMLVideoElement) { this.swatch.width = this.swatch.height = 12; }

  get source(): HTMLVideoElement | HTMLCanvasElement { return this.ar?.feed ?? this.video; }
  get width() { return this.ar ? this.ar.feed.width : this.video.videoWidth; }
  get height() { return this.ar ? this.ar.feed.height : this.video.videoHeight; }
  get on() { return this.width > 0; }
  /** Focal length in camera pixels. */
  get focal() { return this.ar ? this.ar.focal() * this.height : Math.max(this.video.videoWidth, this.video.videoHeight) * FOCAL; }
  /** Screen pixels per camera pixel. The picture always fills the screen, whatever its shape. */
  get scale() {
    return Math.max(innerWidth / (this.width || innerWidth), innerHeight / (this.height || innerHeight)) * this.zoom;
  }
  get screenFocal() { return this.ar ? this.ar.focal() * innerHeight * this.zoom : this.on ? this.focal * this.scale : Math.max(innerWidth, innerHeight) * FOCAL * this.zoom; }

  async open() {
    if (this.video.videoWidth) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = stream;
    await this.video.play();
  }
  close() {
    this.running = false;
    (this.video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
  }

  async loadDetector() {
    if (this.pose) return;
    const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath: binary }, {
      baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numPoses: 4,
      minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45,
    });
    const pose = await make('GPU').catch(() => make('CPU'));
    // The first look is slow, so get it over with while the loading message is up.
    this.crop.width = this.crop.height = 256;
    this.crop.getContext('2d')!.fillRect(0, 0, 256, 256);
    pose.detect(this.crop);
    this.pose = pose;
    this.detectorReady = true;
  }

  /** Keeps looking for people, leaving the phone time to draw in between. */
  watch() {
    if (this.running) return;
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const t0 = performance.now();
      if (this.pose && this.on && !document.hidden) {
        try { this.detect(); } catch (e) { console.warn('detector', e); }
        this.detectMs = this.detectMs * 0.8 + (performance.now() - t0) * 0.2;
      }
      setTimeout(step, Math.max(25, (performance.now() - t0) * 0.6));
    };
    step();
  }
  rest() { this.running = false; }

  private detect() {
    const v = this.source, W = this.width, H = this.height, look = (this.ar?.look ?? this.facing())?.clone() ?? null;
    // Alternate between everything on screen and a close-up around the crosshair, which reaches further.
    // Someone near fills the close-up, and guessing at the parts outside it goes wrong, so skip it then.
    const near = Math.min(W, H, innerWidth / this.scale, innerHeight / this.scale) * 0.16;
    const close = this.seen[0].bodies.some((b) => shapeOf(b)!.size > near);
    if (close) this.seen[1] = { bodies: [], at: -1e9 };
    const slot = close ? 0 : this.turn % 2;
    this.turn++;
    const share = slot === 0 ? 1 : 0.45;
    const w = Math.min(W, (innerWidth / this.scale) * share), h = Math.min(H, (innerHeight / this.scale) * share);
    const side = slot === 0 ? { w, h } : { w: Math.min(W, Math.max(w, h)), h: Math.min(H, Math.max(w, h)) };
    const x = (W - side.w) / 2, y = (H - side.h) / 2;
    const k = 448 / Math.max(side.w, side.h);
    this.crop.width = Math.round(side.w * k); this.crop.height = Math.round(side.h * k);
    const g = this.crop.getContext('2d')!;
    g.drawImage(v, x, y, side.w, side.h, 0, 0, this.crop.width, this.crop.height);
    const found = this.pose!.detect(this.crop);
    const bodies = found.landmarks.map((lm): Body => {
      const pts: Pt[] = lm.map((p) => ({ x: x + p.x * side.w, y: y + p.y * side.h, v: p.visibility ?? 1 }));
      return { pts, look: this.lookOf(pts) };
    }).filter((b) => shapeOf(b));
    this.seen[slot] = { bodies, at: performance.now(), look };
    if (this.ar && slot === 0) this.rightWayUp(bodies.length > 0);
    if (this.turn % 12 === 0) {
      const d = this.patch(0, 0, W, H);
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      this.brightness = this.brightness * 0.7 + (sum / (d.length / 4) / 255) * 0.3;
    }
  }

  private standing = 0; private onHead = 0; private blank = 0;
  /** With nobody in sight, look at the picture upside down now and then. If people keep turning up that way, it was the wrong way round. */
  private rightWayUp(found: boolean) {
    if (found) { this.standing++; this.onHead = 0; return; }
    if (this.standing > 2 || ++this.blank % 5) return;
    const c = this.crop, g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, -1, 0, c.height); g.drawImage(this.source, 0, 0, c.width, c.height); g.setTransform(1, 0, 0, 1, 0, 0);
    const p = this.pose!.detect(c).landmarks[0], up = p && (p[11].visibility ?? 0) > 0.6 && (p[12].visibility ?? 0) > 0.6 && (p[11].y + p[12].y) / 2 < (p[23].y + p[24].y) / 2;
    if (up && ++this.onHead >= 3) { this.onHead = 0; this.ar!.upsideDown(); }
  }

  private patch(x: number, y: number, w: number, h: number): Uint8ClampedArray {
    const g = this.swatch.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(this.source, x, y, Math.max(1, w), Math.max(1, h), 0, 0, 12, 12);
    return g.getImageData(0, 0, 12, 12).data;
  }

  private lookOf(p: Pt[]): number[] | null {
    const W = this.width, H = this.height;
    // The middle of an area between body points, kept inside the picture.
    const box = (ids: number[], inset: number) => {
      const xs = ids.map((i) => p[i].x), ys = ids.map((i) => p[i].y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, half = ((Math.max(...xs) - Math.min(...xs)) / 2) * inset;
      const l = Math.max(0, cx - half), r = Math.min(W, cx + half);
      const top = Math.min(...ys), tall = Math.max(...ys) - top;
      const t = Math.max(0, top + tall * 0.12), b = Math.min(H, top + tall * 0.88);
      return r - l > 3 && b - t > 3 ? colourBins(this.patch(l, t, r - l, b - t)) : null;
    };
    const shirt = box([11, 12, 23, 24], 0.65);
    if (!shirt) return null;
    const legs = p[25].v > 0.5 && p[26].v > 0.5 ? box([23, 24, 25, 26], 0.8) : null;
    return [...shirt, ...(legs ?? shirt.map(() => 0))];
  }

  /** Bodies seen in the last moment; the close-up ones first because they are more exact. */
  bodies(maxAge = 350): Body[] {
    // A slow phone takes longer between looks. Without this, people blinked out in between and good shots hit nothing.
    const now = performance.now(); maxAge = Math.max(maxAge, Math.min(1000, this.detectMs * 4.5 + 120));
    return [this.seen[1], this.seen[0]].filter((s) => now - s.at < maxAge).flatMap((s) => this.moved(s.bodies, s.look));
  }
  /** Finding people takes a moment, and the phone keeps turning meanwhile. This puts them where they are in the picture now. */
  private moved(bodies: Body[], then?: Quaternion | null): Body[] {
    const now = this.facing(); if (!then || !now || !bodies.length || then.angleTo(now) < 0.002) return bodies;
    const turn = now.clone().invert().multiply(then), f = this.focal, W = this.width / 2, H = this.height / 2, v = new Vector3();
    return bodies.map((b) => ({ look: b.look, pts: b.pts.map((p) => { v.set(p.x - W, H - p.y, -f).applyQuaternion(turn); const z = Math.max(1, -v.z); return { x: W + (v.x / z) * f, y: H - (v.y / z) * f, v: v.z < 0 ? p.v : 0 }; }) }));
  }
  toCamera(sx: number, sy: number) {
    return { x: this.width / 2 + (sx - innerWidth / 2) / this.scale, y: this.height / 2 + (sy - innerHeight / 2) / this.scale };
  }
  toScreen(p: { x: number; y: number }) {
    return { x: innerWidth / 2 + (p.x - this.width / 2) * this.scale, y: innerHeight / 2 + (p.y - this.height / 2) * this.scale };
  }
}
