// Everything drawn over the camera picture: the weapon in your hands, flashes, empty cases and practice drones.
import * as THREE from 'three';
import { type ModId, tuned, WEAPONS, type WeaponId, type Zone } from './catalog';
import type { Camera } from './camera';
import { Effects, wallMesh, type Flip } from './effects';
import { from as shifted, SMOKE, smokeSize, through, THROWN, type Kind, type Vec, type Wall } from './field';
import { CEILING, HIGH, place, whereAt, type Flight } from './flight';
import { pictureOf } from './bag';
import { buildCrate, dropCrate, type Box } from './crate3d';
import { themeOf } from './map';
import type { Crate, Ring } from './loot';
import { Reality } from './real';
import { buildDrone, type DroneKind, buildKit, buildThrown, caseMaterial, type Kit, loadGun, loadThrown, type Gun } from './guns3d';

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
function dangerRing(color: number, radius: number) {
  const g = new THREE.Group(), mat = (opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  const edge = new THREE.Mesh(new THREE.RingGeometry(0.973, 1, 72), mat(0.8)), fill = new THREE.Mesh(new THREE.CircleGeometry(1, 72), mat(0.16)), core = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.07, 32), mat(0.9));
  fill.name = 'fill';
  for (const m of [edge, fill, core]) { m.rotation.x = -Math.PI / 2; g.add(m); }
  g.name = 'ring';
  g.scale.set(radius, 1, radius);
  return g;
}
interface Grenade { cloud?: { s: THREE.Sprite; at: THREE.Vector3; size: number; spin: number }[]; kind: Kind; burning: number; spawn: number; flames: { f: Flip; tall: number }[]; from: Vec; path: Flight; t0: number; last: number; bounced: number; tumble: THREE.Vector3; body: THREE.Object3D; ring: THREE.Group; shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; spot: Vec; where: [number, number] }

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
  update(video: CanvasImageSource, on: boolean) {
    const g = this.c.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 0, 64);
    sky.addColorStop(0, '#8d9196'); sky.addColorStop(0.5, '#5b5c5c'); sky.addColorStop(1, '#262421');
    g.fillStyle = sky; g.fillRect(0, 0, 128, 64);
    if (on) {
      g.globalAlpha = 0.8;
      // Mirrored copies side by side, so there is no seam.
      for (const x of [0, 64]) { g.save(); g.translate(x + 32, 0); g.drawImage(video, 0, 4, 32, 56); g.scale(-1, 1); g.drawImage(video, 0, 4, 32, 56); g.restore(); }
      g.globalAlpha = 1;
    }
    this.t.needsUpdate = true;
  }
}

export interface DroneView { obj: THREE.Group; pos: THREE.Vector3; push: THREE.Vector3; pushing: THREE.Vector3; tilt: THREE.Vector3; size: number; shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }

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
  tall = 1.5; // how high this phone is held, in metres above the floor
  fx = new Effects((at, size, life, grow, v, color, solid, glow = false) => this.puff(at, this.smoke, size, life, grow, glow, v, color, this.fx.site, solid));
  onBounce: (at: THREE.Vector3, speed: number, on: string, kind: Kind) => void = () => {};
  private r: THREE.WebGLRenderer;
  real: Reality;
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
  private beams: { m: THREE.Mesh; life: number }[] = [];
  private back = 0; private up = 0; private shotAge = 9; private aim = 0; private raise = 1;
  private reload = { from: 0, ms: 0 };
  private lag = new THREE.Vector2();
  private lastLook = new THREE.Quaternion();
  private last = performance.now();
  private keyLight = new THREE.DirectionalLight(0xffffff, 1.6);

  constructor(canvas: HTMLCanvasElement, private cam: Camera) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.r.autoClear = false; this.r.debug.checkShaderErrors = import.meta.env.DEV; // asking makes the phone stop and wait
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.pm = new THREE.PMREMGenerator(this.r);
    this.real = new Reality(this.r); this.world.add(this.real.scope, this.real.hide);
    this.relight();
    this.keyLight.position.set(-0.6, 1.4, 0.8);
    this.world.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1));
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.holder.add(this.flash, this.flashLight);
    this.hands.add(this.holder, this.hand, this.keyLight);
    this.buildArc();
    this.ground.add(this.fx.site, this.aimArc); this.world.add(this.ground);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Calls back for every picture. In real AR the phone's tracking sets the pace. */
  run(each: () => void) { this.r.setAnimationLoop(each); }
  resize() {
    this.real.sharp = this.battery ? 0.6 : 1;
    if (!this.r.xr.isPresenting) { this.r.setPixelRatio(this.battery ? 1 : Math.min(devicePixelRatio, 2)); this.r.setSize(innerWidth, innerHeight, false); }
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
    this.room.update(this.cam.source, this.cam.on);
    const next = this.pm.fromScene(this.room.scene, 0.015, 0.1, 50);
    this.world.environment = this.hands.environment = next.texture;
    this.env?.dispose();
    this.env = next;
  }

  // ---- Attachments
  private kits = new Map<WeaponId, Kit>();
  private fitted: readonly ModId[] = [];
  private tops = new Map<WeaponId, number>();
  /** Puts these attachments on the gun in your hands. Cheap to call again with the same ones. */
  setKit(id: WeaponId, on: readonly ModId[]) {
    if (id !== this.held) return; this.fitted = on;
    const g = this.guns.get(id), had = this.kits.get(id); if (!g || (had?.key ?? '') === on.join()) return;
    had?.group.removeFromParent(); this.kits.delete(id); if (!on.length) return;
    const k = buildKit(g, on); g.root.add(k.group); this.kits.set(id, k);
  }
  clearKits() { for (const k of this.kits.values()) k.group.removeFromParent(); this.kits.clear(); this.fitted = []; }
  /** How far to move a magazine that is stretched by `k`, so it still meets the gun. */
  private magShift(g: Gun, k: number): number {
    if (k === 1 || !g.mag) return 0; let top = this.tops.get(g.id);
    if (top === undefined) { const was = g.mag.position.clone(), size = g.mag.scale.clone(); g.mag.position.set(0, 0, 0); g.mag.scale.set(1, 1, 1); g.root.updateWorldMatrix(true, true); const back = g.root.matrixWorld.clone().invert(), b = new THREE.Box3(); g.mag.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox!.clone().applyMatrix4(back.clone().multiply(m.matrixWorld))); } }); g.mag.position.copy(was); g.mag.scale.copy(size); this.tops.set(g.id, (top = b.max.y)); }
    return top * (1 - k);
  }
  private ray: THREE.Group | null = null;
  /** The laser: a thin line from the gun to where it points, and a dot there. */
  private runLaser(k: Kit | undefined, show: boolean) {
    const on = !!k?.eye && show; if (this.ray) this.ray.visible = on; if (!on) return;
    this.ray ??= (() => { const g = new THREE.Group(), red = (opacity: number) => ({ color: 0xff2a18, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); const line = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.0009, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial(red(0.55))); line.name = 'line'; const dot = new THREE.Sprite(new THREE.SpriteMaterial({ ...red(1), map: this.smoke })); dot.name = 'dot'; g.add(line, dot); this.hands.add(g); return g; })();
    this.holder.updateMatrixWorld(true); const from = k!.eye!.getWorldPosition(new THREE.Vector3()), to = new THREE.Vector3(Math.tan(this.kickX), Math.tan(this.kick), -1).multiplyScalar(9), line = this.ray.getObjectByName('line')!, dot = this.ray.getObjectByName('dot')!;
    line.position.copy(from); line.lookAt(to); line.scale.z = from.distanceTo(to); dot.position.copy(to); dot.scale.setScalar(0.24 + Math.random() * 0.02);
  }

  fire() {
    const g = this.guns.get(this.held), w = tuned(this.held, this.fitted), kit = this.kits.get(this.held), muzzle = kit?.muzzle ?? g?.muzzle ?? new THREE.Vector3();
    this.shotAge = 0;
    if (!g) return;
    this.back = Math.min(1.6, this.back + 0.5 + w.recoil * 9);
    this.up = Math.min(2, this.up + 0.4 + w.recoil * 12);
    this.kick += w.recoil * (this.aiming ? 0.6 : 1);
    this.kickX += (Math.random() - 0.5) * w.recoil * 0.7;
    this.flash.position.copy(muzzle);
    this.flash.material.rotation = Math.random() * 6;
    this.flash.scale.setScalar(0.09 + w.recoil * 2.6 + Math.random() * 0.06);
    this.flashLight.position.copy(muzzle); this.flashLight.position.y += 0.05;
    this.ejectCase(g, g.fit.delay * 1000 + (g.fit.delay ? 120 : 0));
    // A little smoke curls off the barrel.
    const at = muzzle.clone().applyMatrix4(this.holder.matrixWorld);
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
  spreadOf(id: WeaponId) { const w = tuned(id, id === this.held ? this.fitted : undefined); const u = this.unsteady + this.rattled * 0.9; return (this.aiming ? w.adsSpread : w.spread) * u + (u - 1) * 0.006; }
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
      const along = d.obj.position.dot(dir);
      if (along < 0 || (best && along > best.metres)) continue;
      const point = dir.clone().multiplyScalar(along), r = 0.46 * d.size;
      if (point.distanceTo(d.obj.position) > r || this.behindReal(point)) continue;
      const lens = d.obj.getObjectByName('eye')!, eye = lens.getWorldPosition(new THREE.Vector3());
      const closest = dir.clone().multiplyScalar(eye.dot(dir)).distanceTo(eye);
      best = { id, zone: closest < lens.userData.size * d.size ? 'head' : point.distanceTo(d.obj.position) > 0.31 * d.size ? 'arm' : point.y < d.obj.position.y - 0.04 ? 'gut' : 'chest', metres: along, point };
    }
    return best;
  }
  /** Real AR: how far out something in this direction can be before a real wall or piece of furniture would swallow it. Null when we can't tell. */
  roomTo(p: THREE.Vector3): number | null {
    if (!this.real.hasDepth) return null; const q = this.real.spotOf(p); if (!q) return null;
    const seen = [[0, 0], [-0.05, 0], [0.05, 0], [0, -0.04], [0, 0.04]].map(([x, y]) => this.real.depthAt(q.x + x, q.y + y)).filter((d): d is number => d !== null).sort((a, b) => a - b);
    return seen.length < 3 ? null : (seen[seen.length >> 1] / q.ahead) * p.length();
  }
  /** A damaged drone leaks smoke and spits sparks. */
  smoulder(id: string, sick: number) {
    const d = this.drones.get(id); if (!d?.obj.visible) return; const at = this.toSite(d.obj.position);
    this.puff(at, this.smoke, 0.1 + sick * 0.12, 0.8 + sick * 0.8, 0.5, false, new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.3, (Math.random() - 0.5) * 0.3), 0x2a2725, this.fx.site, 0.3 + sick * 0.3);
    if (Math.random() < sick * 0.35) this.fx.flare(at, 7, 3, undefined, 0.7);
  }
  /** Real AR: is this point behind something real? Null when it isn't in the picture. */
  behindReal(p: THREE.Vector3): boolean | null {
    if (!this.real.hasDepth) return null;
    const q = this.real.spotOf(p), d = q && this.real.depthAt(q.x, q.y); return q && d != null ? d * 1.18 + 0.3 < q.ahead : null;
  }
  addDrone(id: string, kind: DroneKind, size = 1): DroneView {
    const d: DroneView = { size, obj: buildDrone(kind), pos: new THREE.Vector3(), push: new THREE.Vector3(), pushing: new THREE.Vector3(), tilt: new THREE.Vector3(), shade: this.fx.shadow() };
    d.obj.scale.setScalar(size); this.world.add(d.obj, d.shade);
    this.drones.set(id, d);
    return d;
  }
  dropDrone(id: string) { const d = this.drones.get(id); if (!d) return; this.world.remove(d.obj, d.shade); d.shade.material.dispose(); this.drones.delete(id); }
  clearDrones() { this.drones.forEach((d) => { this.world.remove(d.obj, d.shade); d.shade.material.dispose(); }); this.drones.clear(); }
  /** From this view's own directions to the real place, and back. */
  toSite(p: THREE.Vector3) { return this.fx.site.worldToLocal(p.clone()); }
  turnToSite(d: THREE.Vector3) { return d.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.north); }
  /** Knocks a drone back; it swings and steadies itself. */
  knock(id: string, way: THREE.Vector3, power: number) { const d = this.drones.get(id); if (!d) return; d.pushing.addScaledVector(way, power); d.tilt.add(new THREE.Vector3((Math.random() - 0.5) * power, 0, (Math.random() - 0.5) * power)); }
  hitSparks(at: THREE.Vector3) { const p = this.toSite(at); this.fx.flare(p, 16, 5, undefined, 0.6); this.fx.spray(p, 4, 2.5, [0.004, 0.014]); }
  /** A drone is shot down: a copy falls while the real one waits to come back. */
  crash(id: string) {
    const d = this.drones.get(id); if (!d) return;
    const copy = d.obj.clone(true); copy.visible = true; this.site(); const away = this.turnToSite(d.obj.position.clone().setY(0).normalize());
    copy.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.north));
    this.fx.wreck(copy, this.toSite(d.obj.position), away.multiplyScalar(1.6 + Math.random() * 1.6).setY(1.2).add(this.turnToSite(d.pushing).clampLength(0, 9))); d.push.set(0, 0, 0); d.pushing.set(0, 0, 0);
  }
  /** A fine red mist where a round meets somebody. */
  mist(o: { x: number; y: number }, metres: number) {
    const way = new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).normalize().applyQuaternion(this.look), at = this.toSite(way.clone().multiplyScalar(metres)), back = this.turnToSite(way).negate();
    for (let i = 0; i < 6; i++) this.puff(at, this.smoke, 0.1 + Math.random() * 0.1, 0.35 + Math.random() * 0.35, 0.5, false, back.clone().multiplyScalar(Math.random() * 1.6).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 0.8, (Math.random() - 0.5) * 1.2)), 0x8c0d0d, this.fx.site, 0.6);
  }
  /** Follows a round to the first marked wall, or the floor. Null when it flies off into the distance. */
  private meets(from: THREE.Vector3, way: THREE.Vector3, max: number): { metres: number; at: THREE.Vector3; facing: THREE.Vector3 } | null {
    const p = this.toSite(from), d = this.turnToSite(way), { walls, indoor } = this.fx; let far = max, facing: THREE.Vector3 | null = null;
    if (d.y < -0.02 && p.y / -d.y < far) { far = p.y / -d.y; facing = new THREE.Vector3(0, 1, 0); }
    if (indoor && walls.length && d.y > 0.02 && (CEILING - p.y) / d.y < far) { far = (CEILING - p.y) / d.y; facing = new THREE.Vector3(0, -1, 0); }
    for (const [a, b, h] of walls) {
      const ex = b[0] - a[0], ez = -(b[1] - a[1]), det = d.x * ez - d.z * ex; if (Math.abs(det) < 1e-6) continue;
      const ax = a[0] - p.x, az = -a[1] - p.z, t = (ax * ez - az * ex) / det, u = (ax * d.z - az * d.x) / det;
      if (t <= 0.05 || t >= far || u < 0 || u > 1 || p.y + d.y * t > (h ?? (indoor ? CEILING : HIGH)) || p.y + d.y * t < 0) continue;
      far = t; facing = new THREE.Vector3(-ez, 0, ex).normalize(); if (facing.dot(d) > 0) facing.negate();
    }
    // Without marked walls, a far-off floor is probably behind something real.
    return facing && (walls.length || far < 9) ? { metres: far, at: p.addScaledVector(d, far), facing } : null;
  }
  /** One of your rounds that missed. Returns how far it got. */
  strike(o: { x: number; y: number }, heavy: number) {
    this.site(); const hit = this.meets(new THREE.Vector3(0, this.worldCam.position.y, 0), new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).normalize().applyQuaternion(this.look), 45);
    const real = this.surface(o);
    if (real && real.metres < (hit?.metres ?? 99) + 0.5) { this.fx.impact(real.at, real.facing, heavy); return real.metres; }
    if (hit) this.fx.impact(hit.at, hit.facing, heavy);
    return hit?.metres ?? 45;
  }
  /** Real AR: the real thing at this angle, and which way its surface faces. */
  private surface(o: { x: number; y: number }) {
    const q = this.real.spotOf(new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).applyQuaternion(this.look)); if (!q) return null;
    const p = this.real.pointAt(q.x, q.y), right = this.real.pointAt(q.x + 0.04, q.y), up = this.real.pointAt(q.x, q.y - 0.03); if (!p || p.length() > 9) return null;
    let facing = p.clone().negate().normalize();
    if (right && up && right.distanceTo(p) < 0.6 && up.distanceTo(p) < 0.6) { const n = right.sub(p).cross(up.sub(p)).normalize(); if (n.dot(facing) > 0.15) facing = n; }
    facing = this.turnToSite(facing); if (facing.y > 0.75) facing.set(0, 1, 0); else if (Math.abs(facing.y) < 0.35) facing.setY(0).normalize();
    return { metres: p.length(), at: this.toSite(p), facing };
  }
  /** Somebody else's round that missed. */
  stray(from: THREE.Vector3, way: THREE.Vector3) { this.site(); const hit = this.meets(from, way, 40); if (hit) this.fx.impact(hit.at, hit.facing, 0.5); }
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
  /** Gets everything ready to draw without stopping the page. */
  warm() { return Promise.all([this.r.compileAsync(this.world, this.worldCam), this.r.compileAsync(this.hands, this.handsCam)]).then(() => {}, () => {}); }
  /** Turns metres east and north, plus height above your phone, into this view. */
  place(x: number, y: number, up: number) { return new THREE.Vector3(x, up, -y).applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.north); }
  muzzleFlash(at: THREE.Vector3) { this.puff(at, this.flash.material.map!, 0.7, 0.09, 0, true); }

  private puff(at: THREE.Vector3, map: THREE.Texture, size: number, life: number, grow: number, glow: boolean, v = new THREE.Vector3(), color = 0xffffff, scene: THREE.Object3D = this.world, solid = 0.9) {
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
  /** Shows where a throw would go, bounces and all, while the grenade button is held. */
  showArc(path: Flight | null, kind: Kind = 'frag') {
    this.aimArc.visible = !!path;
    if (!path) return;
    const dots = this.aimArc.getObjectByName('dots') as THREE.InstancedMesh, m = new THREE.Matrix4(), end = Math.min(path.boom, path.legs.at(-1)![0]);
    for (let i = 0; i < dots.count; i++) { const p = place(path, kind, (0.05 + ((i + 1) / dots.count) * 0.95) * end), s = 0.42 + i * 0.022; dots.setMatrixAt(i, m.makeScale(s, s, s).setPosition(p.x, p.z - this.tall, -p.y)); }
    dots.instanceMatrix.needsUpdate = true;
    const ring = this.aimArc.getObjectByName('ring')!, r = THROWN[kind].radius, q = place(path, kind, path.boom);
    ring.position.set(q.x, 0.02 - this.tall, -q.y); ring.scale.set(r, 1, r);
  }
  /** `at`: where the thrower stood, in metres east and north of where you were then. */
  addGrenade(n: number, kind: Kind, at: [number, number], path: Flight, me: [number, number]) {
    this.dropGrenade(n);
    const body = buildThrown(kind), ring = dangerRing(kind === 'flash' ? 0xfff2c0 : kind === 'smoke' ? 0xc5d5de : 0xff2a14, THROWN[kind].radius), shade = this.fx.shadow();
    if (kind === 'fire') { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flash.material.map, blending: THREE.AdditiveBlending, depthWrite: false })); f.scale.setScalar(0.3); f.position.y = 0.2; body.add(f); }
    this.fx.site.add(body, ring, shade);
    const from: Vec = [at[0] + me[0], at[1] + me[1]], end = place(path, kind, path.boom);
    ring.position.set(from[0] + end.x, 0.02, -(from[1] + end.y));
    this.grenades.set(n, { kind, burning: 0, spawn: 0, flames: [], from, path, t0: performance.now(), last: 0, bounced: 0, tumble: new THREE.Vector3(9, 3, 5), body, ring, shade, spot: [from[0] + end.x, from[1] + end.y], where: [0, 0] });
  }
  /** Moves grenades as they fly and as you walk. Returns the closest landing point. */
  runGrenades(me: [number, number]): { x: number; y: number; metres: number; kind: Kind; burning: boolean } | null {
    let near: ReturnType<View['runGrenades']> = null;
    for (const [n, g] of this.grenades) {
      const t = (performance.now() - g.t0) / 1000, dt = Math.min(0.1, t - g.last); g.last = t;
      if (g.burning ? performance.now() - g.burning > THROWN[g.kind].burnMs : t > g.path.boom + 3) { this.dropGrenade(n); continue; }
      const p = place(g.path, g.kind, Math.min(t, g.path.boom)), was = g.body.position.clone();
      g.body.position.set(g.from[0] + p.x, Math.max(0.05, p.z), -(g.from[1] + p.y));
      while (g.path.hits[g.bounced] && g.path.hits[g.bounced].t <= t) {
        const h = g.path.hits[g.bounced++], q = whereAt(g.path, h.t), at = new THREE.Vector3(g.from[0] + q.x, Math.max(0.05, q.z), -(g.from[1] + q.y));
        this.onBounce(at, h.speed, h.on, g.kind); g.tumble.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 24);
        if (h.speed > 2.5) { this.fx.flare(at, 5, 2.5, undefined, 0.4); this.fx.spray(at, 4, 1.6, [0.003, 0.01]); this.puff(at, this.smoke, 0.14, 0.7, 0.6, false, new THREE.Vector3(0, 0.3, 0), 0xa89a87, this.fx.site, 0.4); }
      }
      // It tumbles in the air and turns over as it rolls.
      const go = g.body.position.clone().sub(was), rolling = p.z < 0.07 && go.y > -0.01, turn = rolling ? new THREE.Vector3(go.z, 0, -go.x).multiplyScalar(1 / 0.04) : g.tumble.clone().multiplyScalar(dt), angle = turn.length();
      if (angle > 1e-4 && t > 0.02) g.body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(turn.divideScalar(angle), Math.min(1.5, angle)));
      g.shade.position.set(g.body.position.x, 0.015, g.body.position.z); g.shade.scale.setScalar(0.16 + p.z * 0.22); g.shade.material.opacity = 0.8 / (1 + p.z * 1.3);
      const x = g.spot[0] - me[0], y = g.spot[1] - me[1], metres = Math.hypot(x, y);
      g.where = [x, y];
      if (g.kind === 'smoke') { if (g.burning) { g.ring.visible = false; this.billow(g, dt); } else g.ring.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = c.name === 'fill' ? 0.1 : 0.4)); continue; } // nothing to run from
      if (g.burning) this.burn(g);
      const pulse = 0.35 + 0.35 * Math.abs(Math.sin(t * (t > g.path.boom - 2 ? 11 : 5)));
      g.ring.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = pulse * (g.burning ? 0.4 : 1) * (c.name === 'fill' ? 0.4 : 1)));
      if (!near || metres < near.metres) near = { x, y, metres, kind: g.kind, burning: !!g.burning };
    }
    return near;
  }
  private dropGrenade(n: number) { const g = this.grenades.get(n); if (g) { for (const p of g.cloud ?? []) { p.s.removeFromParent(); p.s.material.dispose(); } for (const f of g.flames) this.fx.drop(f.f); g.body.removeFromParent(); g.ring.removeFromParent(); g.shade.removeFromParent(); g.shade.material.dispose(); this.grenades.delete(n); } }
  /** Returns how far away it went off, or null if this phone wasn't following it. */
  explode(n: number): number | null {
    const g = this.grenades.get(n);
    if (!g) return null;
    this.site();
    const metres = Math.hypot(...g.where), at = new THREE.Vector3(g.spot[0], 0.5, -g.spot[1]), fire = this.flash.material.map!, stage = this.fx.site;
    const pushAll = (power: number) => { for (const [id, d] of this.drones) { const off = d.obj.position.clone().sub(this.fx.site.localToWorld(at.clone())), far = off.length(); if (far < 9) this.knock(id, off.normalize().setY(0.5), (power * (9 - far)) / 9); } };
    if (g.kind === 'smoke') { g.burning = performance.now(); for (let i = 0; i < 10; i++) this.puff(at.clone().setY(0.15), this.smoke, 0.4, 0.9, 2.4, false, new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 1.6, (Math.random() - 0.5) * 3), 0xdfe4e6, stage, 0.6); return metres; }
    if (g.kind === 'fire') { g.burning = performance.now(); g.body.visible = g.shade.visible = false; this.fx.flare(at, 40, 6); this.fx.shine(at, 40, true); this.fx.flip('boom', at.clone().setY(0), 3.4, { fps: 36, life: 1.7 }); return metres; }
    this.dropGrenade(n);
    if (g.kind === 'flash') {
      const out = (k: number) => new THREE.Vector3((Math.random() - 0.5) * k, Math.random() * k * 0.6, (Math.random() - 0.5) * k);
      this.puff(at, fire, 14, 0.22, 30, true, undefined, 0xffffff, stage); this.puff(at, this.smoke, 6, 0.3, 20, true, undefined, 0xffffff, stage);
      for (let i = 0; i < 9; i++) this.puff(at.clone().add(out(0.8)), this.smoke, 0.9, 1.4 + Math.random() * 1.6, 1, false, out(1.8), 0xd8d6d0, stage, 0.6);
      this.fx.flare(at, 90, 11); this.fx.shine(at, 260); pushAll(3);
      this.shake = Math.max(this.shake, Math.min(0.5, 3 / (metres + 3)));
      return metres;
    }
    this.puff(at, fire, 8, 0.13, 26, true, undefined, 0xffffff, stage);
    this.fx.blast(at); pushAll(9);
    this.shake = Math.max(this.shake, Math.min(1, 7 / (metres + 3)));
    return metres;
  }
  /** Thick smoke pouring out, filling a dome, churning, then thinning away. */
  private billow(g: Grenade, dt: number) {
    const ms = performance.now() - g.burning, r = THROWN.smoke.radius, k = smokeSize(ms), n = this.battery ? 16 : 34, [x, y] = g.spot;
    g.cloud ??= Array.from({ length: n }, (_, i) => { const a = i * 2.39996, d = Math.sqrt((i + 0.5) / n) * r * 0.82, up = 0.35 + Math.random() * 2.1 * (1 - (d / r) ** 2 * 0.6), shade = 0.4 + up * 0.17 + Math.random() * 0.16, s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: new THREE.Color(shade, shade * 1.015, shade * 1.03), transparent: true, opacity: 0, depthWrite: false, rotation: Math.random() * 6 })); this.fx.site.add(s); return { s, at: new THREE.Vector3(Math.cos(a) * d, up, Math.sin(a) * d), size: 2.3 + Math.random() * 1.3, spin: (Math.random() - 0.5) * 0.35 }; });
    const fade = Math.min(1, Math.max(0, THROWN.smoke.burnMs - ms) / SMOKE.fadeMs), spread = Math.min(1, 0.25 + (0.75 * ms) / SMOKE.growMs), t = ms / 1000;
    g.cloud.forEach((p, i) => {
      p.s.position.set(x + p.at.x * spread + Math.sin(t * 0.5 + i) * 0.25, p.at.y * (0.4 + spread * 0.6) + (1 - fade) * 0.8 + Math.sin(t * 0.7 + i * 2) * 0.1, -y + p.at.z * spread + Math.cos(t * 0.45 + i) * 0.25);
      p.s.scale.setScalar(p.size * (0.3 + spread * 0.7) * (1 + (1 - fade) * 0.4)); p.s.material.rotation += p.spin * dt;
      const near = Math.hypot(p.s.position.x - this.me[0], p.s.position.z + this.me[1]); // the haze takes over right in front of your eyes, and saves drawing huge pictures
      p.s.material.opacity = Math.min(1, ms / 250) * fade * 0.85 * THREE.MathUtils.smoothstep(near, 0.5, 1.8); p.s.visible = p.s.material.opacity > 0.01 && k > 0;
    });
  }
  /** How thick the smoke is where you stand, 0 to 1. */
  haze(): number { let h = 0; for (const g of this.grenades.values()) if (g.kind === 'smoke' && g.burning) { const ms = performance.now() - g.burning; h = Math.max(h, THREE.MathUtils.clamp((THROWN.smoke.radius * Math.min(1, 0.25 + (0.75 * ms) / SMOKE.growMs) - Math.hypot(...g.where)) / 1.3, 0, 1) * Math.min(1, Math.max(0, THROWN.smoke.burnMs - ms) / SMOKE.fadeMs)); } return h; }
  /** Is there too much smoke to see something this many metres east and north of you? */
  smoked(to: Vec): boolean { let n = 0; for (const g of this.grenades.values()) if (g.kind === 'smoke' && g.burning) n += through([0, 0], to, g.where, THROWN.smoke.radius * smokeSize(performance.now() - g.burning)); return n > SMOKE.thick; }
  /** A patch of real-looking fire on the ground, with embers and dark smoke above. */
  private burn(g: Grenade) {
    const now = performance.now(), r = THROWN.fire.radius, size = Math.min(1, (now - g.burning) / 450) * Math.min(1, Math.max(0, THROWN.fire.burnMs - now + g.burning) / 900), [x, y] = g.spot, n = this.battery ? 7 : 12;
    if (!g.flames.length) for (let i = 0; i < n; i++) {
      const a = i * 2.39996, d = Math.sqrt((i + 0.3) / n) * r * 0.86, tall = (1.9 + Math.random() * 0.9) * (1.25 - (d / r) * 0.55), f = this.fx.flip('fire', new THREE.Vector3(x + Math.cos(a) * d, -0.12, -(y + Math.sin(a) * d)), tall, { age: Math.random() * 2, fps: 22 + Math.random() * 7 });
      if (f) g.flames.push({ f, tall });
    }
    for (const { f, tall } of g.flames) { const s = Math.max(0.01, tall * size); f.m.material.uniforms.size.value.set(s * 1.15, s); f.m.material.uniforms.solid.value = size; }
    if (now < g.spawn) return;
    g.spawn = now + 90; if (size > 0.3) this.fx.shine(new THREE.Vector3(x, 0.3, -y), 22 * size, true);
    const spot = () => (Math.random() - 0.5) * r * 1.2, at = (up: number) => new THREE.Vector3(x + spot(), up, -(y + spot()));
    this.puff(at(1), this.smoke, 0.9, 1.9, 0.9, false, new THREE.Vector3(0, 1.5, 0), 0x1c1a18, this.fx.site, 0.32);
    this.puff(at(0.5), this.smoke, 0.05, 0.9, 0, true, new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.4, 0), 0xffb040, this.fx.site);
    if (!g.flames.length) for (let i = 0; i < 3; i++) this.puff(at(0.3), this.smoke, 0.8, 0.6, 0.4, true, new THREE.Vector3(0, 2, 0), 0xff7a20, this.fx.site);
  }
  clearGrenades() { for (const n of [...this.grenades.keys()]) this.dropGrenade(n); this.showArc(null); }

  /** Drone position on screen, or null when it is behind you. */
  private posts = new Map<string, { at: [number, number]; obj: THREE.Group; paint: THREE.MeshBasicMaterial[] }>();
  /** Stands a glowing marker on the ground: the zone, or a teammate who is down. `at` uses the same count as Motion.pos. */
  private crates = new Map<number, Box>(); private hoop: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  /** Puts the match's crates in the world: closed, open, or still coming down. */
  runCrates(all: Crate[], spot: Vec, now: number) {
    for (const [id, b] of this.crates) if (!all.some((c) => c.id === id)) { this.fx.spray(b.obj.position.clone().setY(0.2), 10, 1.6, [0.01, 0.03]); dropCrate(b); this.crates.delete(id); }
    for (const c of all) {
      let b = this.crates.get(c.id);
      if (!b) { b = buildCrate(c.drop); b.obj.rotation.y = c.id * 2.4; this.fx.site.add(b.obj); this.crates.set(c.id, b); if (c.pile) { b.goods.position.y = 0.01; b.glow.position.y = 0; for (const o of b.obj.children) o.visible = o === b.goods || o === b.glow; } }
      for (const it of c.items) if (!b.goods.children.some((o) => o.name === it)) this.addGood(b, it, c.left?.[it]?.on);
      const left = Math.max(0, c.landAt - now) / 1000, up = left * 1.6;
      b.obj.position.set(spot[0] + c.at[0], up, -(spot[1] + c.at[1]));
      if (left > 0) { b.obj.rotation.z = Math.sin(now / 700) * 0.07; b.obj.position.x += Math.sin(now / 1100) * up * 0.05; } else b.obj.rotation.z = 0;
      const shade = b.obj.getObjectByName('shade')!; shade.position.y = 0.004 - up; shade.scale.setScalar(1 + up * 0.12);
      if (b.chute) { if (left > 0) b.chute.visible = true; else if (b.chute.visible) { b.chute.scale.y = Math.max(0, b.chute.scale.y - 0.02); b.chute.position.x += 0.012; if (b.chute.scale.y <= 0.05) b.chute.visible = false; else if (b.chute.scale.y > 0.97) this.fx.spray(b.obj.position.clone().setY(0.05), 14, 2, [0.008, 0.025]); } }
      b.open += ((c.openAt ? 1 : 0) - b.open) * 0.12; b.lid.rotation.x = -b.open * 1.95; b.goods.visible = b.open > 0.05;
      b.glow.material.opacity = b.open * (c.emptyAt ? 0 : 0.3 + Math.sin(now / 260) * 0.07) * THREE.MathUtils.clamp((Math.hypot(b.obj.position.x - this.me[0], b.obj.position.z + this.me[1]) - 0.8) / 2, 0.12, 1);
      for (const g of b.goods.children) g.visible = c.items.includes(g.name as 'gun:smg');
    }
  }
  /** Shows one thing in a crate or on the ground: guns as they are, small things as a standing picture. */
  private addGood(b: Box, it: string, on?: readonly ModId[]) {
    const [k, w] = it.split(':'), g = k === 'gun' ? this.guns.get(w as WeaponId) : undefined, n = b.goods.children.length;
    if (g) {
      const o = g.root.clone(true); o.getObjectByName('kit')?.removeFromParent(); if (on?.length) o.add(buildKit(g, on).group); o.visible = true; o.position.set(0, 0.02, (n % 3) * 0.09 - 0.05); o.rotation.set(0, Math.PI / 2, Math.PI / 2 - 0.35); o.traverse((x) => { if (x.name === 'reticle') x.visible = false; });
      const f = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); o.scale.multiplyScalar(Math.min(1, 0.74 / Math.max(f.x, 0.01))); o.name = it; b.goods.add(o); return;
    }
    const src = pictureOf(it); if (!src) return;
    const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.TextureLoader().load(src, (t) => { t.colorSpace = THREE.SRGBColorSpace; }), transparent: true, depthWrite: false })); o.scale.setScalar(0.17); o.center.set(0.5, 0.05); o.position.set(((n * 0.37) % 0.66) - 0.3, 0, ((n * 0.23) % 0.3) - 0.12); o.name = it; b.goods.add(o);
  }
  clearCrates() { for (const b of this.crates.values()) dropCrate(b); this.crates.clear(); }
  /** The wall of the closing circle. */
  runRing(r: Ring | null, spot: Vec, now: number) {
    if (!r) { if (this.hoop) this.hoop.visible = false; return; }
    this.hoop ??= (() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, r: { value: 1 } }, vertexShader: 'varying vec2 at; varying vec3 w; void main() { at = uv; vec4 q = modelViewMatrix * vec4(position, 1.); w = q.xyz; gl_Position = projectionMatrix * q; }', fragmentShader: 'uniform float t, r; varying vec2 at; varying vec3 w; void main() { vec2 p = vec2(at.x * r * 6.2832, at.y * 3.2); float bars = smoothstep(.86, 1., sin((p.x + p.y) * 5. + t * 1.4)), foot = smoothstep(.16, 0., p.y), a = (.1 + bars * .34 + foot * .7) * (1. - at.y); a *= smoothstep(.15, .9, length(w)); gl_FragColor = vec4(mix(vec3(1., .2, .1), vec3(1., .62, .4), foot + bars * .4), a); }' })); m.frustumCulled = false; this.fx.site.add(m); return m; })();
    this.hoop.visible = true; this.hoop.position.set(spot[0] + r.at[0], 0, -(spot[1] + r.at[1])); this.hoop.scale.set(r.r, 3.2, r.r); this.hoop.material.uniforms.t.value = (now / 1000) % 1000; this.hoop.material.uniforms.r.value = r.r;
  }
  private air: { m: THREE.InstancedMesh; p: Float32Array; id: string } | null = null;
  /** Snow, sand, rain or ash around you, whatever the match's theme calls for. */
  setAir(id: string | null) {
    if ((this.air?.id ?? null) === id) return;
    if (this.air) { this.air.m.removeFromParent(); this.air.m.geometry.dispose(); (this.air.m.material as THREE.Material).dispose(); this.air.m.dispose(); this.air = null; } if (!id) return;
    const a = themeOf(id).air, n = this.battery ? a.n >> 1 : a.n, rain = a.fall > 3, g = rain ? new THREE.PlaneGeometry(a.size, a.size * 26) : new THREE.CircleGeometry(a.size / 2, 8), m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: a.tint, transparent: true, opacity: a.glow ? 0.5 : 0.75, depthWrite: false, side: THREE.DoubleSide, blending: a.glow ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false }), n);
    m.frustumCulled = false; this.fx.site.add(m); const p = new Float32Array(n * 4); for (let i = 0; i < n; i++) p.set([Math.random() * 8, Math.random() * 3.4, Math.random() * 8, Math.random() * 6.28], i * 4); this.air = { m, p, id };
  }
  private runAir(dt: number, now: number) {
    const a = this.air; if (!a) return; const t = themeOf(a.id).air, o = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.north + Math.atan2(-new THREE.Vector3(0, 0, -1).applyQuaternion(this.look).x, -new THREE.Vector3(0, 0, -1).applyQuaternion(this.look).z)), v = new THREE.Vector3(), one = new THREE.Vector3(), cx = this.me[0], cz = -this.me[1], wrap = (x: number) => ((x % 8) + 8) % 8;
    for (let i = 0; i < a.p.length; i += 4) {
      a.p[i] += (t.drift + Math.sin(now / 900 + a.p[i + 3]) * 0.15) * dt; a.p[i + 1] -= t.fall * (0.7 + (a.p[i + 3] / 6.28) * 0.6) * dt; if (a.p[i + 1] < 0) a.p[i + 1] += 3.4;
      const x = wrap(a.p[i] - cx) - 4, z = wrap(a.p[i + 2] - cz) - 4; one.setScalar(Math.hypot(x, z) < 0.45 ? 0 : 1); a.m.setMatrixAt(i / 4, o.compose(v.set(cx + x, a.p[i + 1], cz + z), q, one));
    }
    a.m.instanceMatrix.needsUpdate = true;
  }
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
        const m = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, depthTest: false, side: THREE.DoubleSide, vertexColors: fade }), o = new THREE.Mesh(g, m); o.renderOrder = -1; paint.push(m); obj.add(o); return o;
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
  private walls = new THREE.Group();
  private wallsKey = '';
  private paint: { sheet: THREE.MeshBasicMaterial; edge: THREE.LineBasicMaterial; low: THREE.MeshBasicMaterial } | null = null;
  /** Tells the effects where the marked walls are. During a match they are invisible but solid; while setting up they are shown. `spot` uses the same count as Motion.pos. */
  setWalls(walls: Wall[], spot: Vec, indoor = false, shown = false) {
    const key = JSON.stringify([walls, spot, indoor, shown]);
    if (key === this.wallsKey) return;
    this.wallsKey = key;
    const here = shifted(walls, [-spot[0], -spot[1]]);
    this.fx.setWalls(here, indoor);
    this.walls.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.walls.clear(); this.fx.site.add(this.walls);
    if (shown) for (const [a, b, h] of here) this.walls.add(this.sheet(a, b, h, indoor));
  }
  private sheet(a: Vec, b: Vec, h: number | undefined, indoor: boolean) {
    if (!this.paint) {
      const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 128; g.fillStyle = 'rgba(197,213,222,.2)'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(237,244,247,.65)'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; const see = { map, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 };
      this.paint = { sheet: new THREE.MeshBasicMaterial(see), low: new THREE.MeshBasicMaterial({ ...see, color: 0xff9a5a }), edge: new THREE.LineBasicMaterial({ color: 0xedf4f7 }) };
    }
    const high = h ?? (indoor ? CEILING : HIGH), o = wallMesh(a, b, high, h ? this.paint.low : this.paint.sheet), uv = o.geometry.attributes.uv, long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long * 2, uv.getY(i) * high * 2); // half-metre squares, so size is easy to judge
    o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), this.paint.edge)); return o;
  }
  private ghost: THREE.Mesh | null = null;
  private pin: THREE.Group | null = null;
  /** While marking: a pin where you are pointing, and the wall you would get. Both ends in Motion.pos terms. */
  preview(at: Vec | null, corner: Vec | null, low: number | undefined, indoor: boolean) {
    if (this.ghost) { this.ghost.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.ghost.removeFromParent(); this.ghost = null; }
    if (!this.pin) { this.pin = dangerRing(0xff6a13, 0.16); const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 10).translate(0, 0.25, 0), new THREE.MeshBasicMaterial({ color: 0xff6a13 })); this.pin.add(stem); this.fx.site.add(this.pin); }
    this.pin.visible = !!at; if (!at) return;
    this.pin.position.set(at[0], 0.02, -at[1]);
    if (corner && Math.hypot(at[0] - corner[0], at[1] - corner[1]) > 0.1) this.fx.site.add((this.ghost = this.sheet(corner, at, low, indoor)));
  }
  private me: Vec = [0, 0];
  /** Lines the real place up with this phone. */
  private site() { this.ground.rotation.y = -this.north; this.fx.site.position.set(-this.me[0], -this.tall, this.me[1]); this.ground.updateMatrixWorld(true); }
  runPosts(me: [number, number]) {
    this.me = [me[0], me[1]]; this.site();
    for (const p of this.posts.values()) p.obj.position.set(p.at[0] - me[0], 0.03 - this.tall, -(p.at[1] - me[1])); }
  screenOf(p: THREE.Vector3): { x: number; y: number; ahead: boolean } {
    const local = p.clone().applyQuaternion(this.look.clone().invert());
    const f = this.cam.screenFocal, z = Math.max(0.01, Math.abs(local.z));
    return { x: innerWidth / 2 + (local.x / z) * f, y: innerHeight / 2 - (local.y / z) * f, ahead: local.z < 0 };
  }

  get scoped() { return this.held === 'sniper' && this.aim > 0.85; }

  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now; const ar = this.real.on; this.runAir(dt, now);
    const g = this.guns.get(this.held), w = tuned(this.held, this.fitted), kit = this.kits.get(this.held);

    // Aiming, recoil and settling back.
    const heft = WEAPONS[this.held].kg; // heavy guns come up slower
    const reloading = this.reload.ms > 0 && now - this.reload.from < this.reload.ms;
    this.aim += ((this.aiming && !reloading ? 1 : 0) - this.aim) * ease(16 / (1 + heft * 0.09), dt);
    this.cam.zoom = 1 + (w.zoom - 1) * this.aim * (ar && !this.real.camera ? 0 : 1);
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
      THREE.MathUtils.lerp(g.fit.hip[0] * side, kit?.dot ? 0 : -(g.fit.sightX ?? 0), a) + Math.sin(t * 0.9) * breath + this.lag.x * 0.12,
      THREE.MathUtils.lerp(g.fit.hip[1], -(kit?.sight ?? g.fit.sight), a) + Math.sin(t * 1.7) * breath - this.lag.y * 0.12 - this.raise * 0.22,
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
    const { slide, mag, handle, cover } = g, f = g.fit, long = kit?.big ?? 1, low = this.magShift(g, long); if (mag) mag.scale.y = long;
    slide?.position.set(0, 0, 0); handle?.position.set(0, 0, 0); mag?.position.set(0, low, 0);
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
        mag.position.set(f.drop[0] * away, f.drop[1] * away + low, f.drop[2] * away);
      }
      if (cover) cover.rotation.x = 0.95 * THREE.MathUtils.smoothstep(k, 0.1, 0.2) * (1 - THREE.MathUtils.smoothstep(k, 0.78, 0.86));
      const rack = swing(cover ? 0.87 : 0.72, cover ? 0.98 : 0.9) * f.travel;
      if (handle) handle.position.z = rack;
      if (slide) slide.position.z = Math.max(slide.position.z, rack);
    }
    g.root.children.forEach((o) => { if (o.name === 'reticle') o.visible = a > 0.6; }); if (kit?.dot) kit.dot.visible = a > 0.5;
    this.runLaser(kit, this.showGun && !this.onHome && !reloading && !this.lowered && this.raise < 0.25 && !this.scoped);

    const lit = this.shotAge < 0.045;
    this.flash.visible = lit && !kit?.quiet; this.flashLight.intensity = this.flash.visible ? 2.5 : 0;
    }
    // Match the weapon's lighting to the room the camera sees.
    this.r.toneMappingExposure += (0.45 + this.cam.brightness * 1.25 - this.r.toneMappingExposure) * ease(2, dt);

    this.cases = this.cases.filter((s) => {
      s.v.y -= 6 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt; s.m.rotation.z += s.spin.z * dt;
      if ((s.life -= dt) > 0) return true;
      this.hands.remove(s.m); s.m.geometry.dispose(); return false;
    });
    this.fx.few = this.battery; this.fx.frame(dt);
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
      // Knocked back by hits and blasts, then pulled home as if on a spring.
      d.pushing.addScaledVector(d.push, -26 * dt).multiplyScalar(1 - Math.min(1, 3.4 * dt)); d.push.addScaledVector(d.pushing, dt); d.tilt.multiplyScalar(1 - Math.min(1, 2.6 * dt));
      d.obj.position.copy(d.pos).add(d.push); d.obj.position.y = Math.max(0.35 - this.tall, d.obj.position.y); d.obj.lookAt(0, 0, 0); d.obj.rotateX(d.tilt.x * 0.4 * Math.sin(now / 70)); d.obj.rotateZ(d.tilt.z * 0.4 * Math.cos(now / 80));
      const up = d.obj.position.y + this.tall; d.shade.visible = d.obj.visible; d.shade.position.set(d.obj.position.x, 0.02 - this.tall, d.obj.position.z); d.shade.scale.setScalar((0.8 + up * 0.3) * d.size); d.shade.material.opacity = 0.65 / (1 + up * 0.7);
      d.obj.traverse((o) => { if (o.name.startsWith('blade')) o.rotateY(38 * dt); });
    }

    this.worldCam.quaternion.copy(this.look);
    if (this.shake > 0.01) {
      const s = this.shake * (this.steady ? 0.012 : 0.05), j = () => (Math.random() - 0.5) * s;
      this.worldCam.quaternion.multiply(new THREE.Quaternion(j(), j(), j(), 1).normalize());
      this.holder.position.x += j(); this.holder.position.y += j();
    }
    this.worldCam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / this.cam.screenFocal));
    if (ar) this.real.aim(this.worldCam, this.cam.zoom); else this.worldCam.updateProjectionMatrix();
    this.r.clear();
    this.r.render(this.world, this.worldCam);
    if (this.cam.on && now - this.relitAt > (this.battery ? 9000 : 2500)) this.relight();
    if (this.showGun && !this.scoped) { this.r.clearDepth(); this.r.render(this.hands, this.handsCam); }
  }
}

/** Follows how the phone is held and turned. On a computer, the mouse does the job. */
export class Motion {
  live = false;
  ar = false; // real tracking is in charge: no counting steps
  private arAt: THREE.Vector3 | null = null; private strideAt: Vec = [0, 0];
  private target = new THREE.Quaternion();
  compass = false; // true once we know which way north is
  useCompass = true; // practice doesn't need it
  readonly run = Math.floor(Math.random() * 1e6); // tells the host when the page was reloaded
  pos: [number, number] = [0, 0]; // metres moved, from steps and GPS together
  gps: { home: [number, number]; acc: number } | null = null;
  private watching = false;

  indoors = false; // GPS wanders by metres inside, so only steps count there
  private bias = 0; private raw: number | null = null; private fixed = false;
  /** The phone is pointing in this direction right now. Corrects the compass from here on, so every phone agrees. */
  aim(yaw: number) { this.view.north = yaw - this.heading; this.bias = this.raw === null ? 0 : this.view.north - this.raw; this.fixed = this.compass = true; }
  forget() { this.fixed = false; this.bias = 0; }
  private north(offset: number) {
    if (this.raw === null && this.fixed) this.bias = this.view.north - offset;
    this.raw = offset; offset += this.bias;
    // Compasses jitter, so ease towards each reading.
    const d = Math.atan2(Math.sin(offset - this.view.north), Math.cos(offset - this.view.north));
    this.view.north += this.compass ? d * (this.fixed ? (this.ar ? 0 : 0.003) : this.ar ? 0.01 : 0.04) : d; // once lined up, the compass only stops slow drift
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
      if (acc > 30 || this.indoors) return;
      if (this.ar) { // the tracking is far better than GPS, so GPS only corrects where on Earth it all started
        const k = 0.1 * Math.min(1, 8 / acc); this.gps.home = [this.gps.home[0] + (la - this.pos[1] / 111320 - this.gps.home[0]) * k, this.gps.home[1] + (lo - this.pos[0] / (111320 * Math.cos((la * Math.PI) / 180)) - this.gps.home[1]) * k]; return;
      }
      const n = (la - this.gps.home[0]) * 111320, e = (lo - this.gps.home[1]) * 111320 * Math.cos((la * Math.PI) / 180), k = 0.2 * Math.min(1, 8 / acc);
      this.pos = [this.pos[0] + (e - this.pos[0]) * k, this.pos[1] + (n - this.pos[1]) * k];
    }, (e) => { if (e.code === 1) { this.watching = false; done(false); } }, { enableHighAccuracy: true, maximumAge: 500 });
  }

  /** Real AR says exactly where the phone is. `at` is in its own directions, which `north` turns into shared ones. */
  tracked(at: THREE.Vector3, look: THREE.Quaternion) {
    this.target.copy(look); this.live = true;
    if (this.arAt) {
      const dx = at.x - this.arAt.x, dy = -(at.z - this.arAt.z), n = this.view.north, c = Math.cos(n), s = Math.sin(n);
      this.pos = [this.pos[0] + dx * c - dy * s, this.pos[1] + dx * s + dy * c];
      const far = Math.hypot(this.pos[0] - this.strideAt[0], this.pos[1] - this.strideAt[1]); if (far > 0.35) { this.walked += Math.min(far, 2); this.strideAt = [...this.pos]; }
    } else this.strideAt = [...this.pos];
    this.arAt = (this.arAt ?? new THREE.Vector3()).copy(at); this.ar = true;
  }
  untracked() { this.ar = false; this.arAt = null; this.live = false; }

  constructor(private view: View) {
    // Steps: each footfall is a bump in the motion sensor. Quick ones are running.
    let calm = 9.8, lastStep = 0, high = false;
    addEventListener('devicemotion', (m) => {
      if (this.ar) return;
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
      if (this.ar) return;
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
  frame() { if (this.ar) this.view.look.copy(this.target); else this.view.look.slerp(this.target, 0.55); }
  get facing() { return this.target; }
  get heading() { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.target); return Math.atan2(-d.x, -d.z); }
}
