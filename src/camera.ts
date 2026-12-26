// The rear camera, and finding people in it. Pictures are looked at on the phone and never sent anywhere.
import { PoseLandmarker } from '@mediapipe/tasks-vision';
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
  private seen: { bodies: Body[]; at: number }[] = [{ bodies: [], at: -1e9 }, { bodies: [], at: -1e9 }];
  private pose: PoseLandmarker | null = null;
  private crop = document.createElement('canvas');
  private swatch = document.createElement('canvas');
  private turn = 0;
  private running = false;

  constructor(public video: HTMLVideoElement) { this.swatch.width = this.swatch.height = 12; }

  get on() { return this.video.videoWidth > 0; }
  /** Focal length in camera pixels. */
  get focal() { return Math.max(this.video.videoWidth, this.video.videoHeight) * FOCAL; }
  /** Screen pixels per camera pixel. The picture always fills the screen, whatever its shape. */
  get scale() {
    const v = this.video;
    return Math.max(innerWidth / (v.videoWidth || innerWidth), innerHeight / (v.videoHeight || innerHeight)) * this.zoom;
  }
  get screenFocal() { return this.on ? this.focal * this.scale : Math.max(innerWidth, innerHeight) * FOCAL * this.zoom; }

  async open() {
    if (this.on) return;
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
    const v = this.video, W = v.videoWidth, H = v.videoHeight;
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
    this.seen[slot] = { bodies, at: performance.now() };
    if (this.turn % 12 === 0) {
      const d = this.patch(0, 0, W, H);
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      this.brightness = this.brightness * 0.7 + (sum / (d.length / 4) / 255) * 0.3;
    }
  }

  private patch(x: number, y: number, w: number, h: number): Uint8ClampedArray {
    const g = this.swatch.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(this.video, x, y, Math.max(1, w), Math.max(1, h), 0, 0, 12, 12);
    return g.getImageData(0, 0, 12, 12).data;
  }

  private lookOf(p: Pt[]): number[] | null {
    const W = this.video.videoWidth, H = this.video.videoHeight;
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
    const now = performance.now();
    return [this.seen[1], this.seen[0]].filter((s) => now - s.at < maxAge).flatMap((s) => s.bodies);
  }
  toCamera(sx: number, sy: number) {
    return { x: this.video.videoWidth / 2 + (sx - innerWidth / 2) / this.scale, y: this.video.videoHeight / 2 + (sy - innerHeight / 2) / this.scale };
  }
  toScreen(p: { x: number; y: number }) {
    return { x: innerWidth / 2 + (p.x - this.video.videoWidth / 2) * this.scale, y: innerHeight / 2 + (p.y - this.video.videoHeight / 2) * this.scale };
  }
}
