// Everything drawn over the camera picture: the weapon in your hands, flashes, empty cases and practice drones.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WEAPONS, type WeaponId } from './catalog';
import type { Camera } from './camera';
import { buildDrone, buildGun, caseMaterial, type Gun } from './guns3d';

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

export interface DroneView { obj: THREE.Group; pos: THREE.Vector3 }

export class View {
  aiming = false;
  kick = 0; // how far recoil has pushed the crosshair up, in radians
  kickX = 0;
  look = new THREE.Quaternion(); // which way the phone points
  drones = new Map<string, DroneView>();
  showGun = false;
  onHome = false; // the home screen shows a weapon from the side

  private r: THREE.WebGLRenderer;
  private world = new THREE.Scene();
  private worldCam = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
  private hands = new THREE.Scene();
  private handsCam = new THREE.PerspectiveCamera(48, 1, 0.01, 10);
  private guns = new Map<WeaponId, Gun>();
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
    const pm = new THREE.PMREMGenerator(this.r);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.world.environment = this.hands.environment = env;
    this.keyLight.position.set(-0.6, 1.4, 0.8);
    this.world.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1));
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.holder.add(this.flash, this.flashLight);
    this.hands.add(this.holder, this.keyLight);
    this.gun('pistol');
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize() {
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.setSize(innerWidth, innerHeight, false);
    this.handsCam.aspect = this.worldCam.aspect = innerWidth / innerHeight;
    // Keep the weapon a sensible size on tall phones, open foldables and tablets alike.
    this.handsCam.fov = innerHeight > innerWidth ? 58 : 44;
    this.handsCam.updateProjectionMatrix();
  }

  setHome(on: boolean) {
    this.onHome = on;
    this.hold(on ? 'rifle' : 'pistol');
    this.raise = 0;
  }
  private gun(id: WeaponId): Gun {
    let g = this.guns.get(id);
    if (!g) { g = buildGun[id](); g.root.visible = false; this.guns.set(id, g); this.holder.add(g.root); }
    return g;
  }
  hold(id: WeaponId) {
    if (id === this.held && this.gun(id).root.visible) return;
    this.guns.forEach((g) => (g.root.visible = false));
    this.held = id;
    this.gun(id).root.visible = true;
    this.raise = 1;
    this.reload.ms = 0;
  }
  startReload(ms: number) { this.reload = { from: performance.now(), ms }; }
  stopReload() { this.reload.ms = 0; }

  fire() {
    const g = this.gun(this.held), w = WEAPONS[this.held];
    this.shotAge = 0;
    this.back = Math.min(1.6, this.back + 0.5 + w.recoil * 9);
    this.up = Math.min(2, this.up + 0.4 + w.recoil * 12);
    this.kick += w.recoil * (this.aiming ? 0.6 : 1);
    this.kickX += (Math.random() - 0.5) * w.recoil * 0.7;
    this.flash.position.copy(g.muzzle);
    this.flash.material.rotation = Math.random() * 6;
    this.flash.scale.setScalar(0.1 + w.recoil * 2.4 + Math.random() * 0.05);
    this.flashLight.position.copy(g.muzzle).setY(g.muzzle.y + 0.05);
    this.ejectCase(g, g.slideDelay * 1000);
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

  /** Where a shot goes, in radians right and up from the middle of the picture. */
  shotOffsets(id: WeaponId): { x: number; y: number }[] {
    const w = WEAPONS[id], s = this.aiming ? w.adsSpread : w.spread;
    return Array.from({ length: w.pellets }, () => {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s;
      return { x: this.kickX + Math.cos(a) * r, y: this.kick + Math.sin(a) * r };
    });
  }
  /** Which drone, if any, a shot at this angle meets. */
  droneAt(o: { x: number; y: number }): { id: string; zone: 'head' | 'torso'; metres: number; point: THREE.Vector3 } | null {
    const dir = new THREE.Vector3(Math.tan(o.x), Math.tan(o.y), -1).normalize().applyQuaternion(this.look);
    let best: ReturnType<View['droneAt']> = null;
    for (const [id, d] of this.drones) {
      if (!d.obj.visible) continue;
      const along = d.pos.dot(dir);
      if (along < 0 || (best && along > best.metres)) continue;
      const point = dir.clone().multiplyScalar(along);
      if (point.distanceTo(d.pos) > 0.46) continue;
      const eye = d.obj.getObjectByName('eye')!.getWorldPosition(new THREE.Vector3());
      const closest = dir.clone().multiplyScalar(eye.dot(dir)).distanceTo(eye);
      best = { id, zone: closest < 0.14 ? 'head' : 'torso', metres: along, point };
    }
    return best;
  }
  addDrone(id: string): DroneView {
    const d = { obj: buildDrone(), pos: new THREE.Vector3() };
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
  /** Drone position on screen, or null when it is behind you. */
  screenOf(p: THREE.Vector3): { x: number; y: number; ahead: boolean } {
    const local = p.clone().applyQuaternion(this.look.clone().invert());
    const f = this.cam.screenFocal, z = Math.max(0.01, Math.abs(local.z));
    return { x: innerWidth / 2 + (local.x / z) * f, y: innerHeight / 2 - (local.y / z) * f, ahead: local.z < 0 };
  }

  get scoped() { return this.gun(this.held).scope && this.aim > 0.85; }

  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const g = this.gun(this.held), w = WEAPONS[this.held];

    // Aiming, recoil and settling back.
    const reloading = this.reload.ms > 0 && now - this.reload.from < this.reload.ms;
    this.aim += ((this.aiming && !reloading ? 1 : 0) - this.aim) * ease(14, dt);
    this.cam.zoom = 1 + (w.zoom - 1) * this.aim;
    this.back *= 1 - ease(13, dt); this.up *= 1 - ease(9, dt);
    this.kick *= 1 - ease(6, dt); this.kickX *= 1 - ease(6, dt);
    this.raise *= 1 - ease(9, dt);

    // The weapon trails slightly behind as you turn, which gives it weight.
    const turned = this.lastLook.clone().invert().multiply(this.look);
    this.lastLook.copy(this.look);
    this.lag.x += (THREE.MathUtils.clamp(turned.y * 3, -0.12, 0.12) - this.lag.x) * ease(8, dt);
    this.lag.y += (THREE.MathUtils.clamp(turned.x * 3, -0.12, 0.12) - this.lag.y) * ease(8, dt);

    // Narrow screens need the weapon closer to the middle or it falls off the edge.
    const side = THREE.MathUtils.clamp(this.handsCam.aspect * 0.75, 0.42, 1);
    const a = this.aim, t = now / 1000, breath = (1 - a * 0.85) * 0.0022;
    this.holder.position.set(
      THREE.MathUtils.lerp(g.hip.x * side, 0, a) + Math.sin(t * 0.9) * breath + this.lag.x * 0.12,
      THREE.MathUtils.lerp(g.hip.y, -g.sight, a) + Math.sin(t * 1.7) * breath - this.lag.y * 0.12 - this.raise * 0.22,
      THREE.MathUtils.lerp(g.hip.z, g.adsZ, a) + this.back * 0.035,
    );
    this.holder.rotation.set(this.up * 0.055 * (1 - a * 0.7) - this.raise * 0.7 - this.lag.y * 0.5, (0.07 + (1 - side) * 0.08) * (1 - a) + this.lag.x * 0.6, -this.lag.x * 0.5);
    if (this.onHome) {
      const tall = this.handsCam.aspect < 1, z = tall ? Math.max(1.55, 0.62 / this.handsCam.aspect + 0.25) : 1.25, h = Math.tan(THREE.MathUtils.degToRad(this.handsCam.fov / 2)) * z;
      this.holder.position.set(tall ? -0.02 : -h * this.handsCam.aspect * 0.5, h * (tall ? 0.27 : -0.35), -z);
      this.holder.rotation.set(0.08, 1.35 + Math.sin(t * 0.5) * 0.3, 0);
    }
    g.slide.position.x = 0;
    g.mag.position.set(0, 0, 0);
    g.mag.visible = this.held !== 'shotgun';

    // Slide, pump or bolt: straight back and forward again.
    this.shotAge += dt;
    const c = (this.shotAge - g.slideDelay) / (g.slideDelay ? 0.4 : 0.07);
    if (c > 0 && c < 1) g.slide.position.x = -g.slideTravel * Math.sin(c * Math.PI);

    if (reloading) {
      const k = (now - this.reload.from) / this.reload.ms, tilt = Math.sin(Math.min(1, k * 1.15) * Math.PI);
      this.holder.rotation.z += tilt * 0.45; this.holder.rotation.x += tilt * 0.28; this.holder.position.y += tilt * 0.02;
      if (this.held === 'shotgun') {
        const s = (k * 5) % 1; g.mag.visible = k < 0.85; g.mag.position.set(s * 4, -7 * (1 - s), 0);
      } else if (k < 0.55) { g.mag.position.y = -45 * Math.pow(Math.max(0, (k - 0.1) / 0.3), 2); g.mag.visible = k < 0.4; if (k > 0.4) { g.mag.visible = true; g.mag.position.y = -22 * (1 - (k - 0.4) / 0.15); } }
      if (k > 0.78 && k < 0.92) g.slide.position.x = -g.slideTravel * Math.sin(((k - 0.78) / 0.14) * Math.PI);
    }

    const lit = this.shotAge < 0.045;
    this.flash.visible = lit; this.flashLight.intensity = lit ? 2.5 : 0;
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
    for (const d of this.drones.values()) {
      d.obj.position.copy(d.pos); d.obj.lookAt(0, 0, 0);
      d.obj.children.forEach((o) => { if (o.name === 'blade') o.rotation.y += 38 * dt; });
    }

    this.worldCam.quaternion.copy(this.look);
    this.worldCam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / this.cam.screenFocal));
    this.worldCam.updateProjectionMatrix();
    this.r.clear();
    this.r.render(this.world, this.worldCam);
    if (this.showGun && !this.scoped) { this.r.clearDepth(); this.r.render(this.hands, this.handsCam); }
  }
}

/** Follows how the phone is held and turned. On a computer, the mouse does the job. */
export class Motion {
  live = false;
  private target = new THREE.Quaternion();
  constructor(private view: View) {
    const e = new THREE.Euler(), flat = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), turn = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), rad = Math.PI / 180;
    addEventListener('deviceorientation', (o) => {
      if (o.alpha === null || o.beta === null || o.gamma === null) return;
      this.live = true;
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
    const D = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    try { await D?.requestPermission?.(); } catch { /* the mouse or a still view is fine */ }
  }
  frame() { this.view.look.slerp(this.target, 0.55); }
  get heading() { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.target); return Math.atan2(-d.x, -d.z); }
}
