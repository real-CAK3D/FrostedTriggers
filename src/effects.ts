// Things that happen in the real place: explosions, fire, flying dirt, bullet holes and wrecked drones. They stay where they are while you walk around.
// Inside `site`: x = metres east, y = metres above the floor, z = metres south, counted the same way as Motion.pos.
import * as THREE from 'three';
import { wallBetween, type Vec, type Wall } from './field';
import { CEILING, HIGH } from './flight';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const canvas = (size: number, draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; g.translate(size / 2, size / 2); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const fade = (g: CanvasRenderingContext2D, r: number, stops: [number, string][]) => { const k = g.createRadialGradient(0, 0, 0, 0, 0, r); for (const [at, c] of stops) k.addColorStop(at, c); return k; };

const scorch = () => canvas(256, (g) => {
  g.fillStyle = fade(g, 100, [[0, 'rgba(8,6,5,.95)'], [0.35, 'rgba(16,12,10,.82)'], [0.7, 'rgba(26,21,17,.4)'], [1, 'rgba(30,25,20,0)']]); g.fillRect(-128, -128, 256, 256);
  for (let i = 0; i < 70; i++) { // streaks blown outwards
    const a = Math.random() * 7, r = rnd(60, 126); g.save(); g.rotate(a); g.fillStyle = `rgba(10,8,7,${rnd(0.12, 0.5)})`; g.beginPath(); g.moveTo(24, -rnd(2, 7)); g.lineTo(r, 0); g.lineTo(24, rnd(2, 7)); g.fill(); g.restore();
  }
  for (let i = 0; i < 160; i++) { const a = Math.random() * 7, d = rnd(20, 122), s = rnd(0.6, 2.6); g.fillStyle = `rgba(12,10,9,${rnd(0.3, 0.8)})`; g.fillRect(Math.cos(a) * d, Math.sin(a) * d, s, s); }
});
const hole = () => canvas(128, (g) => {
  const jag = (r: number, rough: number, fill: string | CanvasGradient) => { g.beginPath(); for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, d = r * rnd(1 - rough, 1 + rough); g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.closePath(); g.fillStyle = fill; g.fill(); };
  g.fillStyle = fade(g, 62, [[0, 'rgba(40,36,32,.55)'], [1, 'rgba(40,36,32,0)']]); g.fillRect(-64, -64, 128, 128);
  jag(34, 0.24, 'rgba(206,200,190,.92)'); jag(27, 0.22, 'rgba(150,143,133,.95)'); jag(15, 0.16, fade(g, 17, [[0, '#050505'], [0.8, '#12100f'], [1, '#2a2623']]));
  g.strokeStyle = 'rgba(30,27,24,.75)'; for (let i = 0; i < 7; i++) { const a = Math.random() * 7; g.lineWidth = rnd(0.7, 1.8); g.beginPath(); g.moveTo(Math.cos(a) * 22, Math.sin(a) * 22); g.lineTo(Math.cos(a + 0.15) * 40, Math.sin(a + 0.15) * 40); g.lineTo(Math.cos(a) * rnd(46, 62), Math.sin(a) * rnd(46, 62)); g.stroke(); }
});
const blob = () => canvas(64, (g) => { g.fillStyle = fade(g, 32, [[0, 'rgba(0,0,0,.75)'], [0.45, 'rgba(0,0,0,.42)'], [1, 'rgba(0,0,0,0)']]); g.fillRect(-32, -32, 64, 64); });

/** Frames of a Blender simulation on one sheet, standing upright and facing you. */
const VERT = 'uniform vec2 size; varying vec2 at; void main() { at = uv; vec4 c = modelViewMatrix * vec4(0., 0., 0., 1.); vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz, right = normalize(cross(up, -normalize(c.xyz))); gl_Position = projectionMatrix * vec4(c.xyz + right * position.x * size.x + up * (position.y + .47) * size.y, 1.); }';
const FRAG = 'uniform sampler2D map; uniform vec2 grid; uniform float frame, solid, flip, last; varying vec2 at; vec4 cell(float n) { n = mod(n, last); vec2 p = clamp(at, .004, .996); if (flip > .5) p.x = 1. - p.x; return texture2D(map, vec2((mod(n, grid.x) + p.x) / grid.x, 1. - (floor(n / grid.x) + 1. - p.y) / grid.y)); } void main() { vec4 a = cell(floor(frame)), b = cell(floor(frame) + 1.); float k = fract(frame), o = mix(a.a, b.a, k); vec3 c = mix(a.rgb * a.a, b.rgb * b.a, k) / max(o, .001); if (o < .004) discard; gl_FragColor = vec4(c, o * solid); }';
export interface Flip { m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; age: number; fps: number; life: number; loop: boolean; swell: number; size: number }

interface Bit { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; size: number; life: number; full: number }
interface Wreck { obj: THREE.Object3D; b: Bit; age: number; next: number; down: boolean; fire: Flip | null; shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }
const BITS = 150, SPARKS = 220, MARKS = 48;

export class Effects {
  site = new THREE.Group();
  walls: Wall[] = [];
  indoor = false;
  sees = false; // the phone measures real distances itself, so walls need no stand-ins to hide things
  few = false; // the battery saver: less of everything
  onThud: (at: THREE.Vector3, speed: number) => void = () => {};
  private sheets = new Map<string, THREE.Texture>();
  private flips: Flip[] = [];
  private bits: Bit[] = []; private sparks: Bit[] = []; private wrecks: Wreck[] = [];
  private stones: THREE.InstancedMesh; private glow: THREE.InstancedMesh;
  private marks: { m: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; until: number }[] = [];
  private light = new THREE.PointLight(0xffa552, 0, 30, 1.6); private lit = 0; private flicker = false;
  private plane = new THREE.PlaneGeometry(1, 1);
  private art: { scorch: THREE.Texture; hole: THREE.Texture; blob: THREE.Texture };
  private solid = new THREE.Group();

  constructor(private puff: (at: THREE.Vector3, size: number, life: number, grow: number, v: THREE.Vector3, color: number, solid: number, glow?: boolean) => void) {
    this.art = { scorch: scorch(), hole: hole(), blob: blob() };
    const pool = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.count = 0; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.site.add(o); return o; };
    this.stones = pool(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x4a4138, roughness: 0.95 }), BITS);
    this.glow = pool(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), SPARKS);
    this.glow.setColorAt(0, new THREE.Color(1, 1, 1));
    this.site.add(this.light, this.solid);
  }
  /** Fetches the explosion and the fire. Until they arrive, plain smoke and sparks stand in. */
  load() {
    for (const k of ['boom', 'fire']) if (!this.sheets.has(k)) new THREE.TextureLoader().load(`./fx/${k}.webp`, (t) => { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; this.sheets.set(k, t); this.flip(k as 'boom', new THREE.Vector3(0, -80, 0), 0.01, { loop: false, life: 0.1 }); }, undefined, () => {});
  }
  get ready() { return this.sheets.size === 2; }
  textures() { return [...this.sheets.values()]; }

  /** Walls you marked. They are drawn as nothing at all, but still hide whatever is behind them. */
  setWalls(walls: Wall[], indoor: boolean) {
    this.walls = walls; this.indoor = indoor;
    this.solid.children.forEach((o) => (o as THREE.Mesh).geometry.dispose()); this.solid.clear();
    const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    if (!this.sees) for (const [a, b, h] of walls) { const o = wallMesh(a, b, h ?? (indoor ? CEILING : HIGH), m); o.renderOrder = -10; this.solid.add(o); }
  }

  flip(kind: 'boom' | 'fire', at: THREE.Vector3, size: number, o: Partial<Flip> = {}): Flip | null {
    const map = this.sheets.get(kind); if (!map) return null;
    const grid = kind === 'boom' ? new THREE.Vector2(8, 8) : new THREE.Vector2(8, 3), m = new THREE.Mesh(this.plane, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { map: { value: map }, grid: { value: grid }, size: { value: new THREE.Vector2(size, size) }, frame: { value: 0 }, solid: { value: 1 }, flip: { value: Math.random() > 0.5 ? 1 : 0 }, last: { value: grid.x * grid.y } } }));
    m.frustumCulled = false; m.position.copy(at); this.site.add(m);
    const f: Flip = { m, age: 0, fps: 30, life: 2.1, loop: kind === 'fire', swell: 0, size, ...o }; this.flips.push(f); return f;
  }
  drop(f: Flip) { f.m.removeFromParent(); f.m.material.dispose(); this.flips = this.flips.filter((x) => x !== f); }

  /** Bits thrown out from a point. `way` leans them in one direction. */
  spray(at: THREE.Vector3, n: number, speed: number, size: [number, number], way?: THREE.Vector3) {
    for (let i = 0; i < (this.few ? n / 2 : n); i++) {
      if (this.bits.length >= BITS) this.bits.shift();
      const v = new THREE.Vector3(rnd(-1, 1), rnd(0.1, 1.3), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(0.25, 1)); if (way) v.addScaledVector(way, speed * 0.6);
      const life = rnd(2, 4.5); this.bits.push({ p: at.clone(), v, q: new THREE.Quaternion().random(), w: new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), size: rnd(...size), life, full: life });
    }
  }
  flare(at: THREE.Vector3, n: number, speed: number, way?: THREE.Vector3, long = 1) {
    for (let i = 0; i < (this.few ? n / 2 : n); i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-0.1, 1.2), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(0.3, 1)); if (way) v.addScaledVector(way, speed * 0.7);
      const life = rnd(0.35, 1.1) * long; this.sparks.push({ p: at.clone(), v, q: new THREE.Quaternion(), w: v, size: rnd(0.0018, 0.0055), life, full: life });
    }
  }
  shine(at: THREE.Vector3, power: number, flicker = false) { this.light.position.copy(at).y += 0.6; this.lit = Math.max(this.lit, power); this.flicker = flicker; }
  private mark(map: THREE.Texture, at: THREE.Vector3, facing: THREE.Vector3, size: number, seconds: number) {
    const m = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 7));
    m.position.copy(at).addScaledVector(facing, 0.012); m.scale.setScalar(size); m.renderOrder = -2; this.site.add(m);
    this.marks.push({ m, until: performance.now() + seconds * 1000 }); if (this.marks.length > MARKS) this.unmark(0);
  }
  private unmark(i: number) { const [d] = this.marks.splice(i, 1); d.m.removeFromParent(); d.m.material.dispose(); }

  blast(at: THREE.Vector3) {
    const floor = at.clone().setY(-0.35), ground = at.clone().setY(0.02), up = new THREE.Vector3(0, 1, 0), low = at.clone().setY(0.15);
    this.flip('boom', floor, 7.6, { swell: 0.12 }); this.flip('boom', floor.clone().add(new THREE.Vector3(rnd(-0.6, 0.6), 0, rnd(-0.6, 0.6))), 5.2, { fps: 25, life: 2.5, swell: 0.2 });
    // Dust rolls outwards along the floor.
    for (let i = 0; i < (this.few ? 10 : 20); i++) { const a = (i / 20) * Math.PI * 2 + rnd(-0.15, 0.15), s = rnd(5, 9.5); this.puff(low.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, rnd(0, 0.15), Math.sin(a) * 0.5)), 0.8, rnd(1, 1.9), 1.5, new THREE.Vector3(Math.cos(a) * s, 0.25, Math.sin(a) * s), 0x9a8b78, 0.42); }
    for (let i = 0; i < 9; i++) this.puff(low.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(0.4, 1.8), rnd(-1, 1))), 1.7, rnd(2.6, 5), 0.6, new THREE.Vector3(rnd(-0.7, 0.7), rnd(0.4, 1.1), rnd(-0.7, 0.7)), i % 2 ? 0x5b554e : 0x35312d, 0.34);
    this.spray(low, 60, 11, [0.012, 0.055], up); this.flare(low, 110, 17, undefined, 1.3); this.shine(low, 170); this.mark(this.art.scorch, ground, up, 3.6, 90);
  }
  /** A round meets a wall or the floor. */
  impact(at: THREE.Vector3, facing: THREE.Vector3, heavy: number, leaveHole = true) {
    if (leaveHole) this.mark(this.art.hole, at, facing, 0.09 + heavy * 0.06, 45);
    const out = at.clone().addScaledVector(facing, 0.04);
    for (let i = 0; i < 2 + heavy * 2; i++) this.puff(out, 0.1 + heavy * 0.08, rnd(0.5, 1), 0.5, facing.clone().multiplyScalar(rnd(0.6, 2)).add(new THREE.Vector3(rnd(-0.4, 0.4), rnd(0, 0.5), rnd(-0.4, 0.4))), 0xb4aa9b, 0.5);
    this.spray(out, 5 + heavy * 6, 3.4, [0.003, 0.012], facing); this.flare(out, 7 + heavy * 6, 5.5, facing, 0.5);
  }
  /** A shot-down drone tumbles, bounces and lies there smoking. `at` and `v` are in site terms. */
  wreck(obj: THREE.Object3D, at: THREE.Vector3, v: THREE.Vector3) {
    if (this.wrecks.length > 5) this.scrap(this.wrecks.shift()!);
    const shade = this.shadow(); obj.position.copy(at); this.site.add(obj, shade);
    const fire = this.flip('fire', at, 0.62, { life: 1e9 });
    this.wrecks.push({ fire, obj, b: { p: obj.position, v, q: obj.quaternion, w: new THREE.Vector3(rnd(-5, 5), rnd(-6, 6), rnd(-5, 5)), size: 0.3, life: 24, full: 24 }, age: 0, next: 0, down: false, shade });
    // The battery goes up: a fireball in the air and parts everywhere. It hurts nobody.
    this.flip('boom', at.clone().setY(at.y - 0.7), 2.7, { fps: 24, life: 2.4, swell: 0.12 }); this.flare(at, 90, 10, undefined, 1.2); this.spray(at, 34, 6.5, [0.008, 0.034]); this.shine(at, 70);
    for (let i = 0; i < 5; i++) this.puff(at, 0.3, rnd(0.7, 1.3), 0.7, new THREE.Vector3(rnd(-0.6, 0.6), rnd(0.1, 0.8), rnd(-0.6, 0.6)), 0x3a3734, 0.45);
  }
  private scrap(w: Wreck) { if (w.fire) this.drop(w.fire); w.obj.removeFromParent(); w.shade.removeFromParent(); w.shade.material.dispose(); }
  shadow() { const m = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({ map: this.art.blob, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = -1; return m; }

  /** Falls, bounces off the floor and any marked wall. Returns how hard it hit, if it did. */
  private move(b: Bit, dt: number, keep: number): number {
    const from: Vec = [b.p.x, -b.p.z]; let hit = 0;
    b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt);
    const wall = this.walls.length ? wallBetween(this.walls, from, [b.p.x, -b.p.z]) : undefined;
    if (wall && b.p.y < (wall[2] ?? HIGH)) {
      const dx = wall[1][0] - wall[0][0], dy = wall[1][1] - wall[0][1], l = Math.hypot(dx, dy) || 1, n = new THREE.Vector3(-dy / l, 0, -dx / l), into = b.v.dot(n);
      b.v.addScaledVector(n, -into * (1 + keep)); b.p.x = from[0]; b.p.z = -from[1]; hit = Math.abs(into);
    }
    if (b.p.y < b.size && b.v.y < 0) { hit = Math.max(hit, -b.v.y); b.p.y = b.size; b.v.y = -b.v.y * keep; b.v.x *= 0.62; b.v.z *= 0.62; b.w.multiplyScalar(0.55); if (b.v.y < 0.4) { b.v.set(b.v.x * 0.5, 0, b.v.z * 0.5); b.w.multiplyScalar(0.3); } }
    return hit;
  }
  frame(dt: number) {
    const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), way = new THREE.Vector3(), tint = new THREE.Color(), now = performance.now();
    const spin = (b: Bit) => { const s = b.w.length(); if (s > 0.01) b.q.premultiply(turn.setFromAxisAngle(way.copy(b.w).divideScalar(s), s * dt)); };
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    this.bits.forEach((b, i) => { this.move(b, dt, 0.34); spin(b); const s = b.size * Math.min(1, b.life * 2); this.stones.setMatrixAt(i, m.compose(b.p, b.q, size.set(s, s * 0.7, s * 1.2))); });
    this.stones.count = this.bits.length; this.stones.instanceMatrix.needsUpdate = true;
    this.sparks = this.sparks.filter((b) => (b.life -= dt) > 0);
    this.sparks.forEach((b, i) => {
      this.move(b, dt, 0.42); b.v.multiplyScalar(1 - 0.9 * dt);
      const fast = b.v.length(), k = b.life / b.full; b.q.setFromUnitVectors(up, way.copy(b.v).divideScalar(fast || 1));
      this.glow.setMatrixAt(i, m.compose(b.p, b.q, size.set(b.size, b.size, Math.max(b.size, fast * 0.018)))); this.glow.setColorAt(i, tint.setRGB(1.6 * Math.min(1, k * 2.2), 1.1 * k ** 0.9, 0.55 * k ** 2));
    });
    this.glow.count = this.sparks.length; this.glow.instanceMatrix.needsUpdate = true; this.glow.instanceColor!.needsUpdate = true;
    for (const f of [...this.flips]) {
      f.age += dt; const u = f.m.material.uniforms, n = f.age * f.fps;
      if (!f.loop && (f.age > f.life || n > 63)) { this.drop(f); continue; }
      u.frame.value = f.loop ? n : Math.min(62.99, n); if (!f.loop) { u.solid.value = Math.min(1, (Math.min(f.life, 63 / f.fps) - f.age) * 2.2); const s = f.size * (1 + f.swell * f.age); u.size.value.set(s, s); }
    }
    this.wrecks = this.wrecks.filter((w) => {
      w.age += dt; const hit = this.move(w.b, dt, 0.3); spin(w.b);
      if (hit > 1.2) { this.onThud(w.b.p, hit); this.flare(w.b.p, 10 + hit * 4, 3 + hit * 0.5); this.spray(w.b.p, 6, 2.5, [0.006, 0.02]); if (!w.down) this.puff(w.b.p, 0.5, 1.2, 0.9, new THREE.Vector3(0, 0.3, 0), 0x9a8b78, 0.45); w.down = true; }
      if ((w.next -= dt) < 0 && w.age < 17) { w.next = w.down ? 0.2 : 0.05; this.puff(w.b.p.clone().setY(w.b.p.y + (w.down ? 0.6 : 0)), w.down ? 0.42 : 0.4, w.down ? 2.4 : 0.9, 0.7, new THREE.Vector3(rnd(-0.1, 0.1), rnd(0.5, 0.9), rnd(-0.1, 0.1)), 0x211f1d, 0.5); if (Math.random() < 0.12) this.flare(w.b.p, 4, 2.2); }
      if (w.fire) { const s = Math.min(1, w.age * 4) * Math.max(0, Math.min(1, (13 - w.age) / 4)) * (w.down ? 1.9 : 1.2); const eye = this.site.worldToLocal(way.set(0, 0, 0)).sub(w.b.p).setY(0).setLength(0.5); w.fire.m.position.set(w.b.p.x + eye.x, w.b.p.y - (w.down ? 0.2 : 0.35), w.b.p.z + eye.z); w.fire.m.material.uniforms.size.value.set(s, s); if (w.age > 13) { this.drop(w.fire); w.fire = null; } }
      if (w.age > 22) { w.b.size = -9; w.obj.position.y = 0.3 - (w.age - 22) * 0.3; } // sinks away long after the fight has moved on
      w.shade.position.set(w.b.p.x, 0.016, w.b.p.z); w.shade.scale.setScalar(0.9 + w.b.p.y * 0.4); w.shade.material.opacity = (0.85 / (1 + w.b.p.y)) * Math.min(1, Math.max(0, 23 - w.age));
      if (w.age < 24) return true; this.scrap(w); return false;
    });
    this.lit *= Math.exp(-dt * (this.flicker ? 3 : 7)); this.light.intensity = this.lit < 0.05 ? 0 : this.lit * (this.flicker ? rnd(0.7, 1.1) : 1);
    for (let i = this.marks.length - 1; i >= 0; i--) { const left = (this.marks[i].until - now) / 4000; if (left <= 0) this.unmark(i); else this.marks[i].m.material.opacity = Math.min(1, left); }
  }
  clear() { for (const f of [...this.flips]) this.drop(f); this.bits = []; this.sparks = []; this.wrecks.forEach((w) => this.scrap(w)); this.wrecks = []; while (this.marks.length) this.unmark(0); this.lit = 0; }
  get counts() { return { flips: this.flips.length, bits: this.bits.length, sparks: this.sparks.length, marks: this.marks.length, wrecks: this.wrecks.length }; }
}
/** An upright sheet between two corners. */
export function wallMesh(a: Vec, b: Vec, high: number, m: THREE.Material) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), o = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.01, long), high), m);
  o.position.set((a[0] + b[0]) / 2, high / 2, -(a[1] + b[1]) / 2); o.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]); return o;
}
