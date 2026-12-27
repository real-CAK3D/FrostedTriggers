// Everything drawn over the camera picture: the weapon in your hands, flashes, empty cases and practice drones.
import * as THREE from 'three';
import { WEAPONS, type WeaponId, type Zone } from './catalog';
import type { Camera } from './camera';
import { arc, heightAt, THROW, THROWN, type Kind } from './field';
import { buildDrone, type DroneKind, buildThrown, caseMaterial, loadGun, loadThrown, type Gun } from './guns3d';

const ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(64, 64);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 62);
  glow.addColorStop(0, 'rgba(255,255,240,1)'); glow.addColorStop(0.18, 'rgba(255,225,140,.95)'); glow.addColorStop(0.45, 'rgba(255,140,40,.35)'); glow.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = glow;
  for (let i = 0; i < 7; i++) { g.rotate((Math.PI * 2) / 7); g.beginPath(); g.moveTo(-9, 0); g.lineTo(0, -34 - Math.random() * 28); g.lineTo(9, 0); g.fill(); }
  g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
  return new THREE.CanvasTexture(c);
}

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 7, d = Math.random() * 30, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 14 + Math.random() * 18, k = g.createRadialGradient(x, y, 0, x, y, r);
    k.addColorStop(0, 'rgba(255,255,255,.24)'); k.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = k; g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}
let flames: THREE.Texture[] | null = null;
/** Three flame shapes: white-yellow at the foot, deep orange at the tip. Drawn small to large, softened by shadow blur so it also works on iPhones. */
function flameMaps() {
  return (flames ??= [3, 11, 23].map((seed) => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, rnd = (i: number) => Math.abs((Math.sin(seed * 12.9 + i * 78.2) * 43758.5) % 1);
    c.width = 128; c.height = 256;
    const layer = (w: number, h: number, colour: string, soft: number) => {
      for (let i = 0; i < 3; i++) {
        const cx = 64 + (i - 1) * w * 0.8, ww = w * (0.8 + rnd(i) * 0.4), hh = h * (i === 1 ? 1 : 0.6 + rnd(i + 5) * 0.25), bend = (rnd(i + 9) - 0.5) * 34;
        // Only the shadow lands on the picture: a soft-edged flame.
        g.shadowColor = colour; g.shadowBlur = soft * 2; g.shadowOffsetX = 1000;
        g.beginPath(); g.moveTo(cx - 1000, 244);
        g.bezierCurveTo(cx - 1000 - ww * 1.5, 236, cx - 1000 - ww * 1.1, 244 - hh * 0.45, cx - 1000 + bend, 244 - hh);
        g.bezierCurveTo(cx - 1000 + ww * 0.7 + bend * 0.5, 244 - hh * 0.5, cx - 1000 + ww * 1.6, 236, cx - 1000, 244);
        g.fill();
      }
    };
    layer(24, 212, 'rgba(214,52,6,.85)', 7); layer(17, 158, 'rgba(255,122,16,1)', 6); layer(11, 104, 'rgba(255,205,80,1)', 5); layer(6, 56, 'rgba(255,248,215,1)', 4);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }));
}
function dangerRing(color: number, radius: number) {
  const g = new THREE.Group(), mat = (opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  const edge = new THREE.Mesh(new THREE.RingGeometry(0.973, 1, 72), mat(0.8)), fill = new THREE.Mesh(new THREE.CircleGeometry(1, 72), mat(0.16)), core = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.07, 32), mat(0.9));
  fill.name = 'fill';
  for (const m of [edge, fill, core]) { m.rotation.x = -Math.PI / 2; g.add(m); }
  g.name = 'ring';
  g.scale.set(radius, 1, radius);
  return g;
}
interface Grenade { kind: Kind; burning: number; spawn: number; flames: { s: THREE.Sprite; x: number; y: number; tall: number; beat: number; from: number }[]; at: [number, number]; me: [number, number]; launch: number; dir: [number, number]; t0: number; a: ReturnType<typeof arc>; body: THREE.Object3D; ring: THREE.Group; where: [number, number] }

/** An imaginary studio: the camera picture all around, with soft lamps so edges catch the light. */
class Room {
  scene = new THREE.Scene();
  private c = document.createElement('canvas');
  private t: THREE.CanvasTexture;
  private wall: THREE.MeshBasicMaterial;
  constructor() {
    this.c.width = 128; this.c.height = 64;
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace;
    this.wall = new THREE.MeshBasicMaterial({ map: this.t, side: THREE.BackSide });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), this.wall));
    const lamp = (x: number, y: number, z: number, w: number, h: number, power: number, tint: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); this.scene.add(m);
    };
    lamp(-3, 7, 1, 7, 2.4, 13, 0xfff4e6); lamp(8, 4, 2, 1.6, 6, 9, 0xe8f0ff); lamp(-9, 1.5, 3, 1.4, 7, 7, 0xffffff); lamp(1, 3, 9, 5, 1.2, 6, 0xffffff);
  }
  update(video: HTMLVideoElement) {
    const g = this.c.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 0, 64);
    sky.addColorStop(0, '#8d9196'); sky.addColorStop(0.5, '#5b5c5c'); sky.addColorStop(1, '#262421');
    g.fillStyle = sky; g.fillRect(0, 0, 128, 64);
    if (video.videoWidth) {
      g.globalAlpha = 0.8;
      // Mirrored copies side by side, so there is no seam.
      for (const x of [0, 64]) { g.save(); g.translate(x + 32, 0); g.drawImage(video, 0, 4, 32, 56); g.scale(-1, 1); g.drawImage(video, 0, 4, 32, 56); g.restore(); }
      g.globalAlpha = 1;
    }
    this.t.needsUpdate = true;
  }
}

export interface DroneView { obj: THREE.Group; pos: THREE.Vector3 }

export class View {
  aiming = false;
  kick = 0; // how far recoil has pushed the crosshair up, in radians
  kickX = 0;
  look = new THREE.Quaternion(); // which way the phone points
  drones = new Map<string, DroneView>();
  showGun = false;
  onHome = false; // the home screen shows a weapon from the side

  north = 0; // turns compass directions into this view's own directions
  shake = 0;
  steady = false; // the comfort setting: shake less
  low = false; // ducking
  private lowAt = 0;
  get crouch() { return this.lowAt; }
  rattled = 0; // from rounds passing close, fades by itself
  battery = false;
  pane: DOMRect | null = null; // where the weapon hangs on the home page
  private span = new Map<WeaponId, { mid: THREE.Vector3; long: number; tall: number }>();
  /** Things with a compass position. */
  private ground = new THREE.Group();
  grenades = new Map<number, Grenade>();
  private streaks: { m: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; time: number }[] = [];
  private puffs: { s: THREE.Sprite; v: THREE.Vector3; life: number; full: number; grow: number; solid: number }[] = [];
  private aimArc = new THREE.Group();
  private smoke = smokeTexture();
  private r: THREE.WebGLRenderer;
  private world = new THREE.Scene();
  private worldCam = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
  private hands = new THREE.Scene();
  private handsCam = new THREE.PerspectiveCamera(48, 1, 0.01, 10);
  private guns = new Map<WeaponId, Gun>();
  private loading = new Map<WeaponId, Promise<Gun>>();
  private room = new Room();
  private pm: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private relitAt = -1e9;
  private held: WeaponId = 'pistol';
  private holder = new THREE.Group();
  private flash: THREE.Sprite;
  private flashLight = new THREE.PointLight(0xffb060, 0, 3);
  private cases: { m: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  private sparks: { m: THREE.Points; v: Float32Array; life: number }[] = [];
  private beams: { m: THREE.Mesh; life: number }[] = [];
  private back = 0; private up = 0; private shotAge = 9; private aim = 0; private raise = 1;
  private reload = { from: 0, ms: 0 };
  private lag = new THREE.Vector2();
  private lastLook = new THREE.Quaternion();
  private last = performance.now();
  private keyLight = new THREE.DirectionalLight(0xffffff, 1.6);

  constructor(canvas: HTMLCanvasElement, private cam: Camera) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.r.autoClear = false;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.pm = new THREE.PMREMGenerator(this.r);
    this.relight();
    this.keyLight.position.set(-0.6, 1.4, 0.8);
    this.world.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1));
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.holder.add(this.flash, this.flashLight);
    this.hands.add(this.holder, this.hand, this.keyLight);
    this.buildArc();
    this.world.add(this.ground, this.aimArc);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    this.r.setPixelRatio(this.battery ? 1 : Math.min(devicePixelRatio, 2));
    this.r.setSize(innerWidth, innerHeight, false);
    this.handsCam.aspect = this.worldCam.aspect = innerWidth / innerHeight;
    // Keep the weapon a sensible size on tall phones, open foldables and tablets alike.
    this.handsCam.fov = innerHeight > innerWidth ? 58 : 44;
    this.handsCam.updateProjectionMatrix();
  }

  shown: WeaponId = 'rifle'; // the one behind the glass
  setHome(on: boolean) {
    this.onHome = on;
    this.hold(on ? this.shown : 'pistol');
    this.raise = 0;
  }
  /** Fetches a weapon ahead of time, so switching to it is instant. */
  load(id: WeaponId): Promise<Gun> {
    let p = this.loading.get(id);
    if (!p) {
      p = loadGun(id, Math.min(8, this.r.capabilities.getMaxAnisotropy())).then((g) => {
        g.root.visible = id === this.held;
        this.holder.add(g.root);
        this.guns.set(id, g);
        return g;
      });
      p.catch(() => this.loading.delete(id)); // try again next time it is needed
      this.loading.set(id, p);
    }
    return p;
  }
  hold(id: WeaponId) {
    if (id === this.held && this.guns.get(id)?.root.visible) return;
    this.held = id;
    this.guns.forEach((g) => (g.root.visible = g.id === id));
    this.load(id).catch(() => {});
    this.raise = 1;
    this.reload.ms = 0;
  }
  startReload(ms: number) { this.reload = { from: performance.now(), ms }; }
  stopReload() { this.reload.ms = 0; }

  /** Metal looks real when it reflects the place you are in, so the camera picture is wrapped around the weapon. */
  private relight() {
    this.relitAt = performance.now();
    this.room.update(this.cam.video);
    const next = this.pm.fromScene(this.room.scene, 0.015, 0.1, 50);
    this.world.environment = this.hands.environment = next.texture;
    this.env?.dispose();
    this.env = next;
  }

  fire() {
    const g = this.guns.get(this.held), w = WEAPONS[this.held];
    this.shotAge = 0;
    if (!g) return;
    this.back = Math.min(1.6, this.back + 0.5 + w.recoil * 9);
    this.up = Math.min(2, this.up + 0.4 + w.recoil * 12);
    this.kick += w.recoil * (this.aiming ? 0.6 : 1);
    this.kickX += (Math.random() - 0.5) * w.recoil * 0.7;
    this.flash.position.copy(g.muzzle);
    this.flash.material.rotation = Math.random() * 6;
    this.flash.scale.setScalar(0.09 + w.recoil * 2.6 + Math.random() * 0.06);
    this.flashLight.position.copy(g.muzzle); this.flashLight.position.y += 0.05;
    this.ejectCase(g, g.fit.delay * 1000 + (g.fit.delay ? 120 : 0));
    // A little smoke curls off the barrel.
    const at = g.muzzle.clone().applyMatrix4(this.holder.matrixWorld);
    for (let i = 0; i < (g.id === 'shotgun' || g.id === 'sniper' ? 4 : 1); i++) this.puff(at, this.smoke, 0.03 + w.recoil * 0.6, 0.5 + Math.random() * 0.5, 0.16, false, new THREE.Vector3((Math.random() - 0.5) * 0.1, 0.06 + Math.random() * 0.08, -0.25 - Math.random() * 0.3), 0xb9b6ae, this.hands, 0.3);
  }
  private ejectCase(g: Gun, delay: number) {
    setTimeout(() => {
      const big = this.held === 'shotgun' ? 1.8 : this.held === 'pistol' || this.held === 'smg' ? 0.8 : 1.2;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0045 * big, 0.0045 * big, 0.022 * big, 10), caseMaterial);
      m.position.copy(g.port).applyMatrix4(this.holder.matrixWorld);
      this.hands.add(m);
      this.cases.push({ m, v: new THREE.Vector3(0.7 + Math.random() * 0.5, 0.9 + Math.random() * 0.4, 0.15), spin: new THREE.Vector3(Math.random() * 20, 9, Math.random() * 25), life: 0.9 });
    }, delay);
  }

  private hand = new THREE.Group();
  private handAt = 0;
  /** Holds a grenade or molotov up in the other hand. */
  inHand(kind: Kind | null) {
    this.hand.clear(); this.handAt = performance.now();
    this.wanted = kind;
    if (!kind) return;
    const hand = this.hand;
    loadThrown(kind).then((o) => { const c = o.clone(); c.name = kind; if (this.wanted === kind && !hand.children.length) hand.add(c); }, () => {});
  }
  private wanted: Kind | null = null;
  /** 1 = steady. Moving, wounds and a heavy load all raise it. */
  unsteady = 1;
  lowered = false; // both hands busy with a dressing
  spreadOf(id: WeaponId) { const w = WEAPONS[id]; const u = this.unsteady + this.rattled * 0.9; return (this.aiming ? w.adsSpread : w.spread) * u + (u - 1) * 0.006; }
  /** Where a shot goes, in radians right and up from the middle of the picture. */
  shotOffsets(id: WeaponId): { x: number; y: number }[] {
    const w = WEAPONS[id], s = this.spreadOf(id);
    return Array.from({ length: w.pellets }, () => {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s;
      return { x: this.kickX + Math.cos(a) * r, y: this.kick + Math.sin(a) * r };
    });
  }
  /** Which drone, if any, a shot at this angle meets. */
  droneAt(o: { x: number; y: number }): { id: string; zone: Zone; metres: number; point: THREE.Vector3 } | null {
    const dir = new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).normalize().applyQuaternion(this.look);
    let best: ReturnType<View['droneAt']> = null;
    for (const [id, d] of this.drones) {
      if (!d.obj.visible) continue;
      const along = d.pos.dot(dir);
      if (along < 0 || (best && along > best.metres)) continue;
      const point = dir.clone().multiplyScalar(along);
      if (point.distanceTo(d.pos) > 0.46) continue;
      const lens = d.obj.getObjectByName('eye')!, eye = lens.getWorldPosition(new THREE.Vector3());
      const closest = dir.clone().multiplyScalar(eye.dot(dir)).distanceTo(eye);
      best = { id, zone: closest < lens.userData.size ? 'head' : point.distanceTo(d.pos) > 0.31 ? 'arm' : point.y < d.pos.y - 0.04 ? 'gut' : 'chest', metres: along, point };
    }
    return best;
  }
  addDrone(id: string, kind: DroneKind): DroneView {
    const d = { obj: buildDrone(kind), pos: new THREE.Vector3() };
    this.world.add(d.obj);
    this.drones.set(id, d);
    return d;
  }
  clearDrones() { this.drones.forEach((d) => this.world.remove(d.obj)); this.drones.clear(); }
  burst(at: THREE.Vector3, big: boolean) {
    const n = big ? 90 : 16, p = new Float32Array(n * 3), v = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) { p[i] = at.getComponent(i % 3); v[i] = (Math.random() - 0.5) * (big ? 7 : 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ color: big ? 0xff9a3c : 0xffd98a, size: big ? 0.07 : 0.035, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.world.add(m);
    this.sparks.push({ m, v, life: big ? 0.8 : 0.35 });
  }
  /** A drone shooting back. */
  beam(from: THREE.Vector3, hit: boolean) {
    const to = new THREE.Vector3(hit ? 0.05 : (Math.random() < 0.5 ? -1 : 1) * 0.7, hit ? -0.2 : 0.3, -0.3).applyQuaternion(this.look);
    const len = from.distanceTo(to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 8), new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, blending: THREE.AdditiveBlending }));
    m.position.copy(from).lerp(to, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    this.world.add(m);
    this.beams.push({ m, life: 0.14 });
  }
  // ---- Gunfire you can see --------------------------------------------------------------------
  /** A glowing round travelling between two points. */
  tracer(from: THREE.Vector3, to: THREE.Vector3, hostile: boolean) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(hostile ? 0.022 : 0.012, 0.004, 1, 8), new THREE.MeshBasicMaterial({ color: hostile ? 0xff5426 : 0xffd890, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    this.world.add(m);
    this.streaks.push({ m, from, to, t: 0, time: Math.max(0.07, from.distanceTo(to) / 110) });
  }
  ownTracer(o: { x: number; y: number }, metres: number) {
    const to = new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).normalize().multiplyScalar(metres).applyQuaternion(this.look);
    this.tracer(new THREE.Vector3(0.1, -0.13, -0.9).applyQuaternion(this.look), to, false);
  }
  /** Turns metres east and north, plus height above your phone, into this view. */
  place(x: number, y: number, up: number) { return new THREE.Vector3(x, up, -y).applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.north); }
  muzzleFlash(at: THREE.Vector3) { this.puff(at, this.flash.material.map!, 0.7, 0.09, 0, true); }

  private puff(at: THREE.Vector3, map: THREE.Texture, size: number, life: number, grow: number, glow: boolean, v = new THREE.Vector3(), color = 0xffffff, scene: THREE.Scene = this.world, solid = 0.9) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, rotation: Math.random() * 6, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.position.copy(at); s.scale.setScalar(size);
    scene.add(s);
    this.puffs.push({ s, v, life, full: life, grow, solid });
  }

  // ---- Grenades -------------------------------------------------------------------------------
  private buildArc() {
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff6a13 }), 26);
    dots.name = 'dots'; dots.frustumCulled = false;
    this.aimArc.add(dots, dangerRing(0xff6a13, 1));
    this.aimArc.visible = false;
  }
  /** Shows where a throw would land while the grenade button is held. */
  showArc(launch: number | null, yaw = 0, kind: Kind = 'frag') {
    this.aimArc.visible = launch !== null;
    if (launch === null) return;
    const a = arc(launch), dots = this.aimArc.getObjectByName('dots') as THREE.InstancedMesh, m = new THREE.Matrix4();
    this.aimArc.rotation.y = yaw;
    for (let i = 0; i < dots.count; i++) { const t = (0.1 + ((i + 1) / dots.count) * 0.9) * a.time, s = 0.35 + i * 0.06; dots.setMatrixAt(i, m.makeScale(s, s, s).setPosition(0, heightAt(launch, t) - THROW.height, -a.out * t)); }
    dots.instanceMatrix.needsUpdate = true;
    const ring = this.aimArc.getObjectByName('ring')!, r = THROWN[kind].radius;
    ring.position.set(0, -THROW.height, -a.metres); ring.scale.set(r, 1, r);
  }
  /** `at`: where the thrower stood, in metres east and north of where you were then. */
  addGrenade(n: number, kind: Kind, at: [number, number], yaw: number, launch: number, me: [number, number]) {
    const a = arc(launch), body = buildThrown(kind), ring = dangerRing(kind === 'flash' ? 0xfff2c0 : 0xff2a14, THROWN[kind].radius);
    if (kind === 'fire') { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flash.material.map, blending: THREE.AdditiveBlending, depthWrite: false })); f.scale.setScalar(0.3); f.position.y = 0.2; body.add(f); }
    ring.visible = false;
    this.ground.add(body, ring);
    this.grenades.set(n, { kind, burning: 0, spawn: 0, flames: [], at, me: [...me], launch, dir: [-Math.sin(yaw), Math.cos(yaw)], t0: performance.now(), a, body, ring, where: [0, 0] });
  }
  /** Moves grenades as they fly and as you walk. Returns the closest landing point. */
  runGrenades(me: [number, number]): { x: number; y: number; metres: number; kind: Kind; burning: boolean } | null {
    let near: ReturnType<View['runGrenades']> = null;
    for (const [n, g] of this.grenades) {
      const t = (performance.now() - g.t0) / 1000;
      if (g.burning ? performance.now() - g.burning > THROWN.fire.burnMs : t > 8) { this.dropGrenade(n); continue; }
      const f = Math.min(t, g.a.time), ox = g.at[0] + g.me[0] - me[0], oy = g.at[1] + g.me[1] - me[1];
      const roll = g.kind === 'fire' ? 0 : Math.min(0.4, Math.max(0, t - g.a.time) * 0.6), d = g.a.out * f;
      g.body.position.set(ox + g.dir[0] * (d + roll), Math.max(0.05, heightAt(g.launch, f)) - THROW.height, -(oy + g.dir[1] * (d + roll)));
      if (t < g.a.time) { g.body.rotation.x += 0.22; g.body.rotation.z += 0.13; }
      const x = ox + g.dir[0] * g.a.metres, y = oy + g.dir[1] * g.a.metres, metres = Math.hypot(x, y);
      g.where = [x, y];
      g.ring.visible = true; g.ring.position.set(x, -THROW.height + 0.02, -y);
      if (g.burning) this.burn(g, x, y);
      const pulse = 0.35 + 0.35 * Math.abs(Math.sin(t * (t > g.a.time ? 11 : 5)));
      g.ring.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = pulse * (c.name === 'fill' ? 0.4 : 1)));
      if (!near || metres < near.metres) near = { x, y, metres, kind: g.kind, burning: !!g.burning };
    }
    return near;
  }
  private dropGrenade(n: number) { const g = this.grenades.get(n); if (g) { for (const f of g.flames) { f.s.removeFromParent(); f.s.material.dispose(); } this.ground.remove(g.body, g.ring); this.grenades.delete(n); } }
  /** Returns how far away it went off, or null if this phone wasn't following it. */
  explode(n: number): number | null {
    const g = this.grenades.get(n);
    if (!g) return null;
    const metres = Math.hypot(...g.where), at = this.place(g.where[0], g.where[1], -THROW.height + 0.5);
    if (g.kind === 'fire') { g.burning = performance.now(); g.body.visible = false; this.burst(at, true); return metres; }
    this.dropGrenade(n);
    const fire = this.flash.material.map!, out = (s: number) => new THREE.Vector3((Math.random() - 0.5) * s, Math.random() * s * 0.6, (Math.random() - 0.5) * s);
    if (g.kind === 'flash') {
      this.puff(at, fire, 14, 0.22, 30, true); this.puff(at, this.smoke, 6, 0.3, 20, true);
      for (let i = 0; i < 7; i++) this.puff(at.clone().add(out(0.8)), this.smoke, 0.9, 1.4 + Math.random(), 1, false, out(1.6), 0xd8d6d0);
      this.burst(at, true);
      this.shake = Math.max(this.shake, Math.min(0.5, 3 / (metres + 3)));
      return metres;
    }
    this.puff(at, fire, 9, 0.16, 20, true);
    for (let i = 0; i < 9; i++) this.puff(at.clone().add(out(1.2)), this.smoke, 1.6, 0.35 + Math.random() * 0.25, 7, true, out(7), 0xff8a30);
    for (let i = 0; i < 16; i++) this.puff(at.clone().add(out(1.8)), this.smoke, 1.8, 1.8 + Math.random() * 1.8, 1.6, false, out(3.2), i % 3 ? 0x55504a : 0x2b2825);
    this.burst(at, true); this.burst(at, true);
    this.shake = Math.max(this.shake, Math.min(1, 7 / (metres + 3)));
    return metres;
  }
  /** A patch of flickering flames standing on the ground, with sparks and dark smoke above. */
  private burn(g: Grenade, x: number, y: number) {
    const now = performance.now(), r = THROWN.fire.radius, size = Math.min(1, (now - g.burning) / 450) * Math.min(1, Math.max(0, THROWN.fire.burnMs - now + g.burning) / 900);
    if (!g.flames.length) for (let i = 0; i < 44; i++) {
      const a = i * 2.39996, d = Math.sqrt((i + 0.5) / 44) * r * 0.94; // evenly spread
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameMaps()[i % 3], transparent: true, depthWrite: false, blending: i % 3 ? THREE.NormalBlending : THREE.AdditiveBlending }));
      s.center.set(0.5, 0.04);
      this.world.add(s);
      g.flames.push({ s, x: Math.cos(a) * d, y: Math.sin(a) * d, tall: (0.75 + Math.random() * 0.75) * (1.25 - (d / r) * 0.6), beat: 6 + Math.random() * 6, from: Math.random() * 9 });
    }
    for (const f of g.flames) {
      const t = (now / 1000) * f.beat + f.from, h = f.tall * size * (0.82 + 0.2 * Math.sin(t) + 0.14 * Math.sin(t * 2.7));
      f.s.position.copy(this.place(x + f.x, y + f.y, -THROW.height));
      f.s.scale.set(Math.max(0.01, (0.62 + 0.09 * Math.sin(t * 1.6)) * size), Math.max(0.01, h), 1);
      f.s.material.opacity = 0.92 * size;
      f.s.material.rotation = 0.1 * Math.sin(t * 0.7);
    }
    if (now < g.spawn) return;
    g.spawn = now + 90;
    const spot = () => (Math.random() - 0.5) * r * 1.2;
    this.puff(this.place(x + spot(), y + spot(), -0.7), this.smoke, 0.9, 1.7, 0.9, false, new THREE.Vector3(0, 1.5, 0), 0x1c1a18, this.world, 0.4);
    this.puff(this.place(x + spot(), y + spot(), -1), this.smoke, 0.05, 0.9, 0, true, new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.4, 0), 0xffb040);
  }
  clearGrenades() { for (const n of [...this.grenades.keys()]) this.dropGrenade(n); this.showArc(null); }

  /** Drone position on screen, or null when it is behind you. */
  private posts = new Map<string, { at: [number, number]; obj: THREE.Group; paint: THREE.MeshBasicMaterial[] }>();
  /** Stands a glowing marker on the ground: the zone, or a teammate who is down. `at` uses the same count as Motion.pos. */
  setPost(id: string, at: [number, number], radius: number, tint: number, inside = false) {
    let p = this.posts.get(id);
    if (!p) {
      const obj = new THREE.Group(), paint: THREE.MeshBasicMaterial[] = [];
      const part = (g: THREE.BufferGeometry, opacity: number, fade: boolean) => {
        if (fade) { // bright at the ground, gone at the top
          const y = g.attributes.position, c = new Float32Array(y.count * 4); g.computeBoundingBox(); const { min, max } = g.boundingBox!;
          for (let i = 0; i < y.count; i++) c.set([1, 1, 1, 1 - (y.getY(i) - min.y) / (max.y - min.y)], i * 4);
          g.setAttribute('color', new THREE.BufferAttribute(c, 4));
        }
        const m = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, vertexColors: fade }), o = new THREE.Mesh(g, m); o.renderOrder = -1; paint.push(m); obj.add(o); return o;
      };
      part(new THREE.RingGeometry(radius - 0.12, radius + 0.06, 72), 0.95, false).rotation.x = -Math.PI / 2;
      part(new THREE.CylinderGeometry(radius, radius, radius > 2 ? 1.5 : 0.5, 72, 1, true).translate(0, radius > 2 ? 0.75 : 0.25, 0), 0.34, true);
      part(new THREE.CylinderGeometry(radius > 2 ? 0.1 : 0.05, radius > 2 ? 0.1 : 0.05, 14, 16, 1, true).translate(0, 7, 0), 0.6, true);
      this.ground.add(obj); this.posts.set(id, (p = { at, obj, paint }));
    }
    p.at = at; for (const m of p.paint) m.color.set(tint);
    p.obj.children[1].visible = p.obj.children[2].visible = !inside; // from inside, the glow would hide the people you are looking for
  }
  dropPost(id: string) { const p = this.posts.get(id); if (!p) return; this.ground.remove(p.obj); p.obj.children.forEach((o) => (o as THREE.Mesh).geometry.dispose()); p.paint.forEach((m) => m.dispose()); this.posts.delete(id); }
  postIds() { return [...this.posts.keys()]; }
  private walls: THREE.Group | null = null;
  private wallsKey = '';
  /** Shows where the marked walls are: a strip on the ground and a short post at each end. `spot` uses the same count as Motion.pos. */
  setWalls(walls: [[number, number], [number, number]][], spot: [number, number]) {
    const key = JSON.stringify([walls, spot]);
    if (key === this.wallsKey) return;
    this.wallsKey = key;
    if (this.walls) { this.ground.remove(this.walls); this.walls.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.walls = null; }
    if (!walls.length) return;
    const g = (this.walls = new THREE.Group()), paint = new THREE.MeshBasicMaterial({ color: 0xc5d5de, transparent: true, opacity: 0.8, depthWrite: false });
    for (const [a, b] of walls) {
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]), strip = new THREE.Mesh(new THREE.BoxGeometry(long, 0.02, 0.1), paint);
      strip.position.set((a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2); strip.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]); g.add(strip);
      for (const p of [a, b]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 12), paint); post.position.set(p[0], 0.3, -p[1]); g.add(post); }
    }
    g.userData.spot = spot; this.ground.add(g);
  }
  runPosts(me: [number, number]) {
    if (this.walls) { const at = this.walls.userData.spot; this.walls.position.set(at[0] - me[0], -THROW.height + 0.03, -(at[1] - me[1])); }
    for (const p of this.posts.values()) p.obj.position.set(p.at[0] - me[0], -THROW.height + 0.03, -(p.at[1] - me[1])); }
  screenOf(p: THREE.Vector3): { x: number; y: number; ahead: boolean } {
    const local = p.clone().applyQuaternion(this.look.clone().invert());
    const f = this.cam.screenFocal, z = Math.max(0.01, Math.abs(local.z));
    return { x: innerWidth / 2 + (local.x / z) * f, y: innerHeight / 2 - (local.y / z) * f, ahead: local.z < 0 };
  }

  get scoped() { return this.held === 'sniper' && this.aim > 0.85; }

  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const g = this.guns.get(this.held), w = WEAPONS[this.held];

    // Aiming, recoil and settling back.
    const heft = WEAPONS[this.held].kg; // heavy guns come up slower
    const reloading = this.reload.ms > 0 && now - this.reload.from < this.reload.ms;
    this.aim += ((this.aiming && !reloading ? 1 : 0) - this.aim) * ease(16 / (1 + heft * 0.09), dt);
    this.cam.zoom = 1 + (w.zoom - 1) * this.aim;
    this.back *= 1 - ease(13, dt); this.up *= 1 - ease(9, dt);
    this.kick *= 1 - ease(6, dt); this.kickX *= 1 - ease(6, dt);
    if (this.lowered) this.raise = Math.min(1, this.raise + dt * 5); else this.raise *= 1 - ease(10 / (1 + heft * 0.09), dt);

    // The weapon trails slightly behind as you turn, which gives it weight.
    const turned = this.lastLook.clone().invert().multiply(this.look);
    this.lastLook.copy(this.look);
    this.lag.x += (THREE.MathUtils.clamp(turned.y * 3, -0.12, 0.12) - this.lag.x) * ease(8, dt);
    this.lag.y += (THREE.MathUtils.clamp(turned.x * 3, -0.12, 0.12) - this.lag.y) * ease(8, dt);

    // Narrow screens need the weapon closer to the middle or it falls off the edge.
    const side = THREE.MathUtils.clamp(this.handsCam.aspect * 0.75, 0.42, 1);
    const a = this.aim, t = now / 1000, breath = (1 - a * 0.85) * 0.0022 * (this.unsteady + this.rattled) ** 2;
    if (this.hand.children.length) {
      const up = 1 - Math.pow(1 - Math.min(1, (now - this.handAt) / 260), 3);
      this.hand.position.set(-Math.min(0.135, this.handsCam.aspect * 0.105) + this.lag.x * 0.1, -0.075 - (1 - up) * 0.2 + Math.sin(t * 1.5) * 0.0016 - this.lag.y * 0.1, -0.42);
      this.hand.scale.setScalar(this.hand.children[0].name === 'fire' ? 0.62 : 0.8); // a whole bottle would hide the target
      this.hand.rotation.set(0.12, 0.5 + Math.sin(t * 0.8) * 0.03, 0.14 + this.lag.x * 0.4);
    }
    if (g) {
    this.holder.position.set(
      THREE.MathUtils.lerp(g.fit.hip[0] * side, -(g.fit.sightX ?? 0), a) + Math.sin(t * 0.9) * breath + this.lag.x * 0.12,
      THREE.MathUtils.lerp(g.fit.hip[1], -g.fit.sight, a) + Math.sin(t * 1.7) * breath - this.lag.y * 0.12 - this.raise * 0.22,
      THREE.MathUtils.lerp(g.fit.hip[2], g.fit.ads, a) + this.back * 0.035,
    );
    this.holder.rotation.set(this.up * 0.055 * (1 - a * 0.7) - this.raise * 0.7 - this.lag.y * 0.5, (0.07 + (1 - side) * 0.08) * (1 - a) + this.lag.x * 0.6, -this.lag.x * 0.5);
    if (this.onHome) {
      let span = this.span.get(g.id);
      if (!span) {
        this.holder.position.set(0, 0, 0); this.holder.rotation.set(0, 0, 0); this.holder.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g.root), size = box.getSize(new THREE.Vector3());
        this.span.set(g.id, (span = { mid: box.getCenter(new THREE.Vector3()), long: size.z, tall: size.y }));
      }
      const r = this.pane ?? new DOMRect(0, 0, innerWidth, innerHeight), half = Math.tan(THREE.MathUtils.degToRad(this.handsCam.fov / 2));
      const z = Math.max(span.long / (r.width * 0.86), span.tall / (r.height * 0.72)) * innerHeight / 2 / half + span.long * 0.12, unit = (half * z * 2) / innerHeight;
      this.holder.rotation.set(0.05, Math.PI / 2 - 0.12 + Math.sin(t * 0.5) * 0.26, 0);
      this.holder.position.set((r.left + r.width / 2 - innerWidth / 2) * unit, (innerHeight / 2 - r.top - r.height / 2) * unit, -z).sub(span.mid.clone().applyEuler(this.holder.rotation));
    }
    const { slide, mag, handle, cover } = g, f = g.fit;
    slide?.position.set(0, 0, 0); handle?.position.set(0, 0, 0); mag?.position.set(0, 0, 0);
    if (cover) cover.rotation.x = 0;
    if (mag) mag.visible = g.id !== 'shotgun'; // loose shells only show while loading

    // Slide, pump or bolt: straight back and forward again.
    this.shotAge += dt;
    const c = (this.shotAge - f.delay) / (f.delay ? 0.42 : 0.075);
    if (c > 0 && c < 1 && slide) slide.position.z = f.travel * Math.sin(c * Math.PI);
    if (f.delay && c > 0 && c < 1) { this.holder.rotation.z += Math.sin(c * Math.PI) * 0.06; this.holder.position.y -= Math.sin(c * Math.PI) * 0.008; }

    if (reloading) {
      const k = (now - this.reload.from) / this.reload.ms, tilt = Math.min(1, Math.sin(Math.min(1, k * 1.08) * Math.PI) * 1.6);
      this.holder.rotation.z += tilt * 0.42; this.holder.rotation.x += tilt * 0.2; this.holder.rotation.y += tilt * 0.22;
      this.holder.position.y += tilt * 0.05; this.holder.position.x -= tilt * this.handsCam.aspect * 0.02;
      if (cover) { this.holder.position.z -= tilt * 0.16; this.holder.position.y -= tilt * 0.09; }
      const swing = (from: number, to: number) => Math.sin(THREE.MathUtils.clamp((k - from) / (to - from), 0, 1) * Math.PI);
      if (g.id === 'shotgun' && mag) {
        const n = (k * 5) % 1, push = Math.max(0, (n - 0.45) / 0.55);
        mag.visible = k < 0.82; mag.position.set(0, -0.05 * (1 - Math.min(1, n / 0.45)) + 0.022 * push, -0.07 * push);
      } else if (mag) {
        const late = cover ? 0.14 : 0, out = Math.pow(THREE.MathUtils.clamp((k - 0.1 - late) / 0.2, 0, 1), 2), back = THREE.MathUtils.smoothstep(k, 0.42 + late, 0.6 + late), away = k < 0.42 + late ? out : 1 - back;
        mag.position.set(f.drop[0] * away, f.drop[1] * away, f.drop[2] * away);
      }
      if (cover) cover.rotation.x = 0.95 * THREE.MathUtils.smoothstep(k, 0.1, 0.2) * (1 - THREE.MathUtils.smoothstep(k, 0.78, 0.86));
      const rack = swing(cover ? 0.87 : 0.72, cover ? 0.98 : 0.9) * f.travel;
      if (handle) handle.position.z = rack;
      if (slide) slide.position.z = Math.max(slide.position.z, rack);
    }
    g.root.children.forEach((o) => { if (o.name === 'reticle') o.visible = a > 0.6; });

    const lit = this.shotAge < 0.045;
    this.flash.visible = lit; this.flashLight.intensity = lit ? 2.5 : 0;
    }
    // Match the weapon's lighting to the room the camera sees.
    this.r.toneMappingExposure += (0.45 + this.cam.brightness * 1.25 - this.r.toneMappingExposure) * ease(2, dt);

    this.cases = this.cases.filter((s) => {
      s.v.y -= 6 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt; s.m.rotation.z += s.spin.z * dt;
      if ((s.life -= dt) > 0) return true;
      this.hands.remove(s.m); s.m.geometry.dispose(); return false;
    });
    this.sparks = this.sparks.filter((s) => {
      const p = s.m.geometry.attributes.position.array as Float32Array;
      for (let i = 0; i < p.length; i++) { if (i % 3 === 1) s.v[i] -= 6 * dt; p[i] += s.v[i] * dt; }
      s.m.geometry.attributes.position.needsUpdate = true;
      (s.m.material as THREE.PointsMaterial).opacity = Math.min(1, s.life * 3);
      if ((s.life -= dt) > 0) return true;
      this.world.remove(s.m); s.m.geometry.dispose(); return false;
    });
    this.beams = this.beams.filter((b) => {
      (b.m.material as THREE.MeshBasicMaterial).opacity = b.life / 0.14;
      if ((b.life -= dt) > 0) return true;
      this.world.remove(b.m); b.m.geometry.dispose(); return false;
    });
    this.streaks = this.streaks.filter((s) => {
      s.t += dt;
      const total = s.from.distanceTo(s.to), head = Math.min(1, s.t / s.time), tail = Math.max(0, head - Math.min(0.45, 5 / total));
      s.m.position.copy(s.from).lerp(s.to, (head + tail) / 2); s.m.scale.y = Math.max(0.01, (head - tail) * total);
      if (s.t < s.time) return true;
      this.world.remove(s.m); s.m.geometry.dispose(); return false;
    });
    this.puffs = this.puffs.filter((p) => {
      p.v.multiplyScalar(1 - ease(2.5, dt)); p.s.position.addScaledVector(p.v, dt); p.s.scale.addScalar(p.grow * dt);
      p.s.material.opacity = Math.min(1, (p.life / p.full) * 1.3) * p.solid;
      if ((p.life -= dt) > 0) return true;
      p.s.removeFromParent(); p.s.material.dispose(); return false;
    });
    this.ground.rotation.y = -this.north;
    this.shake *= 1 - ease(4, dt); this.rattled *= 1 - ease(0.9, dt);
    this.lowAt += ((this.low ? 1 : 0) - this.lowAt) * ease(this.low ? 13 : 8, dt);
    this.worldCam.position.y = -0.75 * this.lowAt; // everything rises as you drop
    for (const d of this.drones.values()) {
      d.obj.position.copy(d.pos); d.obj.lookAt(0, 0, 0);
      d.obj.traverse((o) => { if (o.name.startsWith('blade')) o.rotateY(38 * dt); });
    }

    this.worldCam.quaternion.copy(this.look);
    if (this.shake > 0.01) {
      const s = this.shake * (this.steady ? 0.012 : 0.05), j = () => (Math.random() - 0.5) * s;
      this.worldCam.quaternion.multiply(new THREE.Quaternion(j(), j(), j(), 1).normalize());
      this.holder.position.x += j(); this.holder.position.y += j();
    }
    this.worldCam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / this.cam.screenFocal));
    this.worldCam.updateProjectionMatrix();
    this.r.clear();
    this.r.render(this.world, this.worldCam);
    if (this.cam.on && now - this.relitAt > (this.battery ? 9000 : 2500)) this.relight();
    if (this.showGun && !this.scoped) { this.r.clearDepth(); this.r.render(this.hands, this.handsCam); }
  }
}

/** Follows how the phone is held and turned. On a computer, the mouse does the job. */
export class Motion {
  live = false;
  private target = new THREE.Quaternion();
  compass = false; // true once we know which way north is
  useCompass = true; // practice doesn't need it
  readonly run = Math.floor(Math.random() * 1e6); // tells the host when the page was reloaded
  pos: [number, number] = [0, 0]; // metres moved, from steps and GPS together
  gps: { home: [number, number]; acc: number } | null = null;
  private watching = false;

  private north(offset: number) {
    // Compasses jitter, so ease towards each reading.
    const d = Math.atan2(Math.sin(offset - this.view.north), Math.cos(offset - this.view.north));
    this.view.north += this.compass ? d * 0.04 : d;
    this.compass = true;
  }
  /** Direction faced, measured from north. */
  get yaw() { return this.heading + this.view.north; }
  get pitch() { return Math.asin(THREE.MathUtils.clamp(new THREE.Vector3(0, 0, -1).applyQuaternion(this.target).y, -1, 1)); }
  walked = 0; // metres by footsteps alone
  step(metres: number, turn = 0) { this.walked += metres; const y = this.yaw + turn; this.pos = [this.pos[0] - Math.sin(y) * metres, this.pos[1] + Math.cos(y) * metres]; }

  /** Asks for location. The answer goes only to the match host. */
  locate(done: (ok: boolean) => void) {
    if (this.watching) return;
    if (!navigator.geolocation) { done(false); return; }
    this.watching = true;
    navigator.geolocation.watchPosition((p) => {
      const { latitude: la, longitude: lo, accuracy: acc } = p.coords;
      // Keep counting from where the steps had got to, so places already marked stay put.
      if (!this.gps) { this.gps = { home: [la - this.pos[1] / 111320, lo - this.pos[0] / (111320 * Math.cos((la * Math.PI) / 180))], acc }; done(true); return; }
      this.gps.acc = acc;
      if (acc > 30) return;
      const n = (la - this.gps.home[0]) * 111320, e = (lo - this.gps.home[1]) * 111320 * Math.cos((la * Math.PI) / 180), k = 0.2 * Math.min(1, 8 / acc);
      this.pos = [this.pos[0] + (e - this.pos[0]) * k, this.pos[1] + (n - this.pos[1]) * k];
    }, (e) => { if (e.code === 1) { this.watching = false; done(false); } }, { enableHighAccuracy: true, maximumAge: 500 });
  }

  constructor(private view: View) {
    // Steps: each footfall is a bump in the motion sensor. Quick ones are running.
    let calm = 9.8, lastStep = 0, high = false;
    addEventListener('devicemotion', (m) => {
      const a = m.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      const f = Math.hypot(a.x, a.y, a.z);
      calm += (f - calm) * 0.03;
      const bump = f - calm, now = performance.now();
      if (!high && bump > 1.7 && now - lastStep > 260) { const gap = now - lastStep; if (gap < 1200) this.step(gap < 400 ? 1.1 : 0.7); lastStep = now; high = true; }
      if (bump < 0.4) high = false;
    });
    const abs = new THREE.Quaternion(), dir = new THREE.Vector3();
    addEventListener('deviceorientationabsolute' as 'deviceorientation', (o) => {
      if (!this.useCompass || !this.live || o.alpha === null || o.beta === null || o.gamma === null) return;
      abs.setFromEuler(e.set(o.beta * rad, o.alpha * rad, -o.gamma * rad, 'YXZ')).multiply(flat).multiply(turn.setFromAxisAngle(z, -(screen.orientation?.angle ?? 0) * rad));
      dir.set(0, 0, -1).applyQuaternion(abs);
      if (Math.abs(dir.y) < 0.85) this.north(Math.atan2(-dir.x, -dir.z) - this.heading);
    });
    const e = new THREE.Euler(), flat = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), turn = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), rad = Math.PI / 180;
    addEventListener('deviceorientation', (o) => {
      if (o.alpha === null || o.beta === null || o.gamma === null) return;
      this.live = true;
      const iphone = (o as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      if (this.useCompass && iphone !== undefined && iphone >= 0 && !(screen.orientation?.angle)) {
        // iPhones give the direction of the phone's top edge, which only means something while it is tilted.
        dir.set(0, 1, 0).applyQuaternion(this.target);
        if (Math.abs(dir.y) < 0.85) this.north(-iphone * rad - Math.atan2(-dir.x, -dir.z));
      }
      e.set(o.beta * rad, o.alpha * rad, -o.gamma * rad, 'YXZ');
      this.target.setFromEuler(e).multiply(flat).multiply(turn.setFromAxisAngle(z, -(screen.orientation?.angle ?? 0) * rad));
    });
    addEventListener('pointermove', (p) => {
      if (this.live || p.pointerType !== 'mouse') return;
      this.target.setFromEuler(e.set((0.5 - p.clientY / innerHeight) * 1.6, (0.5 - p.clientX / innerWidth) * 4, 0, 'YXZ'));
    });
  }
  /** iPhones ask first, and only from a tap. */
  async ask() {
    type Asks = { requestPermission?: () => Promise<string> } | undefined;
    const both = [globalThis.DeviceOrientationEvent as unknown as Asks, globalThis.DeviceMotionEvent as unknown as Asks].map((D) => D?.requestPermission?.());
    try { await Promise.all(both); } catch { /* the mouse or a still view is fine */ }
  }
  frame() { this.view.look.slerp(this.target, 0.55); }
  get heading() { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.target); return Math.atan2(-d.x, -d.z); }
}
