// Real AR, for Android phones with Google Play Services for AR. The phone tracks where it is in the room to within
// centimetres, so things stay put while you walk around them. iPhones don't offer this to web pages; they keep the simpler mode.
import * as THREE from 'three';

type CameraView = XRView & { camera?: { width: number; height: number } };
interface Depth { width: number; height: number; data: ArrayBuffer; rawValueToMeters: number; normDepthBufferFromNormView: XRRigidTransform; getDepthInMeters(x: number, y: number): number }
type DepthFrame = XRFrame & { getDepthInformation?(v: XRView): Depth | null };
const LONG = 960, FEED_MS = 110; // the copy of the camera picture that person detection looks at
const FILL = 'varying vec2 at; void main() { at = position.xy * .5 + .5; gl_Position = vec4(position.xy, .99999, 1.); }';

export class Reality {
  on = false;
  supported = false;
  camera = false; // this phone lets us look at the camera picture
  pos = new THREE.Vector3(); look = new THREE.Quaternion();
  projection = new THREE.Matrix4();
  tracked = false;
  floor = -1.4; private floorVotes: number[] = []; private floorSure = false;
  /** The latest copy of the camera picture, and which way the phone pointed when it was taken. */
  feed = document.createElement('canvas'); feedLook = new THREE.Quaternion(); feedAt = 0;
  flip = false; // some phones hand the picture over upside down; the person detector finds out
  sharp = 1; // share of full resolution to draw at
  onEnd: () => void = () => {};
  private session: XRSession | null = null;
  private hits: XRHitTestSource | null = null;
  private depth: Depth | null = null; private depthFormat = '';
  private reading = false;
  private small: THREE.WebGLRenderTarget | null = null;
  private quad = new THREE.PlaneGeometry(2, 2);
  private copyScene = new THREE.Scene(); private flat = new THREE.Camera();
  private see = { map: { value: null as THREE.Texture | null }, zoom: { value: 1 }, flip: { value: 0 } };
  private near = { map: { value: null as THREE.DataTexture | null }, warp: { value: new THREE.Matrix4() }, zoom: { value: 1 }, a: { value: 0 }, b: { value: 0 } };
  /** Added to the world: the magnified picture while aiming, and real things hiding virtual ones. */
  scope: THREE.Mesh; hide: THREE.Mesh;

  constructor(private r: THREE.WebGLRenderer) {
    const xr = navigator.xr;
    this.ready = xr ? xr.isSessionSupported('immersive-ar').then((ok) => (this.supported = ok), () => false) : Promise.resolve(false);
    const plain = { depthTest: false, depthWrite: false, toneMapped: false };
    // Row 0 of a texture is the bottom, and row 0 of a canvas is the top, so the copy is drawn upside down on purpose.
    this.copyScene.add(new THREE.Mesh(this.quad, new THREE.ShaderMaterial({ ...plain, uniforms: this.see, vertexShader: FILL, fragmentShader: 'uniform sampler2D map; uniform float flip; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(map, vec2(at.x, flip > .5 ? at.y : 1. - at.y)).rgb, 1.); }' })));
    this.copyScene.children[0].frustumCulled = false;
    this.scope = new THREE.Mesh(this.quad, new THREE.ShaderMaterial({ ...plain, uniforms: this.see, vertexShader: FILL, fragmentShader: 'uniform sampler2D map; uniform float zoom, flip; varying vec2 at; void main() { vec2 p = (at - .5) / zoom + .5; if (flip > .5) p.y = 1. - p.y; gl_FragColor = vec4(texture2D(map, p).rgb, 1.); }' }));
    // Writes only distances. Plenty of slack, because the phone's guess is rough: with less, drones blinked out in open air and wrecks vanished into the floor.
    this.hide = new THREE.Mesh(this.quad, new THREE.ShaderMaterial({ colorWrite: false, depthTest: true, depthFunc: THREE.AlwaysDepth, uniforms: this.near, vertexShader: FILL, fragmentShader: 'uniform sampler2D map; uniform mat4 warp; uniform float zoom, a, b; varying vec2 at; void main() { vec2 v = (at - .5) / zoom + .5; vec2 p = (warp * vec4(v.x, 1. - v.y, 0., 1.)).xy; float d = texture2D(map, p).r * 1.18 + .3; gl_FragColor = vec4(0.); gl_FragDepth = clamp((-a * d + b) / d * .5 + .5, 0., 1.); }' }));
    for (const m of [this.scope, this.hide]) { m.frustumCulled = false; m.visible = false; }
    this.scope.renderOrder = -200; this.hide.renderOrder = -100;
  }
  ready: Promise<boolean>;

  /** Must be called straight from a tap. False when the phone can't, or the player said no. */
  async begin(needCamera: boolean): Promise<boolean> {
    if (!this.supported || this.on) return this.on;
    const ask = navigator.xr!.requestSession('immersive-ar', {
      requiredFeatures: ['local', 'dom-overlay'], optionalFeatures: ['camera-access', 'depth-sensing', 'hit-test'],
      domOverlay: { root: document.body }, depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    } as unknown as XRSessionInit);
    let s: XRSession;
    try { s = await ask; } catch { return false; }
    const has = (f: string) => { const all = (s as XRSession & { enabledFeatures?: string[] }).enabledFeatures; return !all || all.includes(f); };
    this.camera = has('camera-access') && 'XRWebGLBinding' in globalThis;
    if (needCamera && !this.camera) { await s.end().catch(() => {}); return false; }
    s.addEventListener('end', () => this.over(s));
    this.session = s; this.floorSure = false; this.floorVotes = []; this.floor = -1.4; this.feedAt = 0; this.depth = null; this.feed.width = 0;
    try {
      this.r.xr.setReferenceSpaceType('local'); this.r.xr.setFramebufferScaleFactor(this.sharp);
      await this.r.xr.setSession(s);
      if (has('hit-test') && s.requestHitTestSource) {
        const viewer = await s.requestReferenceSpace('viewer');
        this.hits = (await s.requestHitTestSource({ space: viewer, offsetRay: new XRRay({ x: 0, y: 0, z: 0 }, { x: 0, y: -0.6, z: -1, w: 0 }) })) ?? null;
      }
    } catch (e) { console.warn('AR', e); if (this.session !== s) return false; if (!this.r.xr.isPresenting) { await s.end().catch(() => {}); return false; } }
    if (has('depth-sensing')) this.depthFormat = (s as XRSession & { depthDataFormat?: string }).depthDataFormat ?? 'luminance-alpha';
    this.on = this.session === s;
    document.body.classList.toggle('ar', this.on);
    return this.on;
  }
  end() { const s = this.session; if (s) void s.end().catch(() => {}); }
  private over(s: XRSession) {
    if (this.session !== s) return;
    const was = this.on;
    this.session = null; this.hits = null; this.depth = null; this.on = this.tracked = this.reading = false; this.feed.width = 0;
    this.scope.visible = this.hide.visible = false; document.body.classList.remove('ar');
    if (was) this.onEnd();
  }
  /** Metres from the phone down to the floor. */
  get tall() { return Math.max(0.3, this.pos.y - this.floor); }
  get hasDepth() { return !!this.depth; }
  get floorFound() { return this.floorSure; }

  /** Start of every picture: where the phone is now. */
  frame(tallGuess: number) {
    if (!this.on) return;
    const f = this.r.xr.getFrame() as DepthFrame | null, space = this.r.xr.getReferenceSpace();
    if (!f || !space) return;
    const pose = f.getViewerPose(space), v = pose?.views[0] as CameraView | undefined;
    this.tracked = !!pose && !!v && !pose.emulatedPosition;
    if (!pose || !v) return;
    const { position: p, orientation: q } = pose.transform;
    this.pos.set(p.x, p.y, p.z); this.look.set(q.x, q.y, q.z, q.w); this.projection.fromArray(v.projectionMatrix);
    if (!this.floorSure) this.floor = this.pos.y - tallGuess;
    if (this.hits) for (const h of f.getHitTestResults(this.hits)) {
      const t = h.getPose(space)?.transform; if (!t) continue;
      const o = t.orientation, up = 1 - 2 * (o.x * o.x + o.z * o.z), below = this.pos.y - t.position.y;
      if (up > 0.94 && below > 0.5 && below < 2.3) { this.vote(t.position.y); break; }
    }
    try { this.depth = f.getDepthInformation?.(v) ?? null; } catch { this.depth = null; }
    this.hide.visible = !!this.depth;
    if (this.depth) this.loadDepth(this.depth);
    if (this.camera && v.camera) {
      this.see.map.value = (this.r.xr as unknown as { getCameraTexture(c: unknown): THREE.Texture | undefined }).getCameraTexture(v.camera) ?? null;
      this.copy(v.camera.width / v.camera.height);
    }
  }
  /** Tables are flat too, so the lowest flat thing that keeps turning up is the floor. */
  private vote(y: number) {
    if (this.floorSure && Math.abs(y - this.floor) < 0.12) { this.floor += (y - this.floor) * 0.05; this.floorVotes = []; return; }
    if (this.floorSure && y > this.floor) return;
    this.floorVotes.push(y); if (this.floorVotes.length < 12) return;
    const s = [...this.floorVotes].sort((a, b) => a - b), mid = s[6]; this.floorVotes = [];
    if (s[9] - s[2] < 0.12) { this.floor = mid; this.floorSure = true; }
  }

  private copy(shape: number) {
    const now = performance.now(), map = this.see.map.value;
    if (!map || this.reading || now - this.feedAt < FEED_MS) return;
    const w = Math.round(shape > 1 ? LONG : LONG * shape), h = Math.round(shape > 1 ? LONG / shape : LONG), r = this.r, was = r.getRenderTarget();
    if (!this.small || this.small.width !== w || this.small.height !== h) { this.small?.dispose(); this.small = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }); }
    this.see.flip.value = this.flip ? 1 : 0;
    r.setRenderTarget(this.small); r.render(this.copyScene, this.flat); r.setRenderTarget(was);
    this.reading = true; this.feedAt = now;
    const look = this.look.clone(), data = new Uint8ClampedArray(w * h * 4), s = this.session;
    r.readRenderTargetPixelsAsync(this.small, 0, 0, w, h, data).then(() => {
      if (this.session !== s) return;
      if (this.feed.width !== w || this.feed.height !== h) { this.feed.width = w; this.feed.height = h; }
      this.feed.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0); this.feedLook.copy(look);
    }).catch((e) => console.warn('camera copy', e)).finally(() => { if (this.session === s) this.reading = false; });
  }

  private loadDepth(d: Depth) {
    const n = d.width * d.height; let t = this.near.map.value;
    if (!t || t.image.width !== d.width || t.image.height !== d.height) { t?.dispose(); t = this.near.map.value = new THREE.DataTexture(new Uint16Array(n), d.width, d.height, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; }
    const out = t.image.data as Uint16Array, raw = this.depthFormat === 'float32' ? new Float32Array(d.data) : new Uint16Array(d.data), k = d.rawValueToMeters;
    for (let i = 0; i < n; i++) out[i] = THREE.DataUtils.toHalfFloat(raw[i] ? Math.min(90, raw[i] * k) : 90);
    t.needsUpdate = true; this.near.warp.value.fromArray(d.normDepthBufferFromNormView.matrix);
  }
  /** How far away the real thing at this point of the picture is, straight ahead in metres. x and y from the top left, 0 to 1. */
  depthAt(x: number, y: number): number | null {
    if (!this.depth || x < 0 || x > 1 || y < 0 || y > 1) return null;
    try { const m = this.depth.getDepthInMeters(x, y); return m > 0.1 && m < 20 ? m : null; } catch { return null; }
  }
  /** The real point there, measured from the phone in the view's own directions. */
  pointAt(x: number, y: number): THREE.Vector3 | null {
    const m = this.depthAt(x, y); if (m === null) return null;
    const p = this.projection.elements;
    return new THREE.Vector3(((x * 2 - 1 + p[8]) / p[0]) * m, ((1 - y * 2 + p[9]) / p[5]) * m, -m).applyQuaternion(this.look);
  }
  /** Where something this way shows up in the picture, before any zoom. Null behind you. */
  spotOf(at: THREE.Vector3): { x: number; y: number; ahead: number } | null {
    const v = at.clone().applyQuaternion(this.look.clone().invert()), p = this.projection.elements; if (v.z > -0.05) return null;
    return { x: ((v.x * p[0]) / -v.z - p[8] + 1) / 2, y: (1 - ((v.y * p[5]) / -v.z - p[9])) / 2, ahead: -v.z };
  }
  /** Just before drawing. */
  aim(camera: THREE.PerspectiveCamera, zoom: number) {
    const e = camera.projectionMatrix.copy(this.projection).elements;
    e[0] *= zoom; e[5] *= zoom; e[10] = -(camera.far + camera.near) / (camera.far - camera.near); e[14] = (-2 * camera.far * camera.near) / (camera.far - camera.near);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.see.zoom.value = this.near.zoom.value = zoom; this.near.a.value = e[10]; this.near.b.value = e[14];
    this.scope.visible = zoom > 1.001 && !!this.see.map.value;
  }
}
