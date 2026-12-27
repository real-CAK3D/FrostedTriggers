// The start of a match: you fall out of the sky, through the clouds, onto the spot where you are really standing,
// and the picture turns into the phone's own camera. Drawn on a canvas of its own, so it also works on top of real AR.
import * as THREE from 'three';
import { len, type Vec } from './field';
import type { Land } from './land';
import { inside } from './loot';
import { themeOf } from './map';

/** Seconds before the start. Everything in the film and in its sound hangs on these. */
export const DROP = { long: 10, cloudTop: 7.4, cloudEnd: 5.9, chute: 4.1, land: 1.5, clear: 0.75 };
/** Height above the ground, by seconds left. */
const FALL: [number, number][] = [[10, 1180], [7.4, 760], [5.9, 430], [4.1, 118], [2.6, 34], [1.5, 0]];
const CLOUDS = { low: 470, high: 730 };
interface Sky { top: string; low: string; sun: string; lit: string; shade: string; from: [number, number, number]; haze: number; night?: boolean }
const SKIES: Record<string, Sky> = {
  frost: { top: '#1f5c9c', low: '#9cc3dd', sun: '#fff0dc', lit: '#f7fafc', shade: '#56789a', from: [-0.55, 0.42, -0.7], haze: 0.00012 },
  dust: { top: '#3f7da8', low: '#dcb27e', sun: '#ffcf8c', lit: '#fbe9cd', shade: '#94694d', from: [0.62, 0.36, -0.7], haze: 0.0002 },
  neon: { top: '#060a1c', low: '#2b2450', sun: '#9fb6ff', lit: '#7d8fc9', shade: '#241c44', from: [-0.5, 0.6, -0.6], haze: 0.0003, night: true },
  toxic: { top: '#4a5a40', low: '#a5a560', sun: '#f0e08c', lit: '#cfcd96', shade: '#4b5132', from: [0.5, 0.4, -0.75], haze: 0.00028 },
};
const fixed = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A smooth curve through the points that never overshoots, so you never go back up. */
export function heightAt(left: number): number {
  const p = FALL, n = p.length; if (left >= p[0][0]) return p[0][1]; if (left <= p[n - 1][0]) return 0;
  const slope = (i: number) => (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]), at = (i: number) => (i === 0 ? slope(0) : i === n - 1 ? 0 : (2 * slope(i - 1) * slope(i)) / (slope(i - 1) + slope(i)));
  const i = p.findIndex((_, j) => left <= p[j][0] && left > p[j + 1][0]), h = p[i + 1][0] - p[i][0], t = (left - p[i][0]) / h, u = t * t, v = u * t;
  return Math.max(0, (2 * v - 3 * u + 1) * p[i][1] + (v - 2 * u + t) * h * at(i) + (3 * u - 2 * v) * p[i + 1][1] + (v - u) * h * at(i + 1));
}

/** Streets, houses and trees for where the map knows nothing. The same on every phone. `clear` metres in the middle stay as they are. */
export function madeUp(clear: number): Land {
  const r = fixed(4242), out: Land = { homes: [], roads: [], green: [], water: [], fences: [], trees: [] }, FAR = 1500, free = (p: Vec, by = 0) => len(p) > clear + by;
  const line = (across: boolean, at: number, w: number) => { const p: Vec[] = [], bend = r() * 6; for (let s = -FAR; s <= FAR; s += 60) { const q = at + Math.sin(s / 420 + bend) * 26; p.push(across ? [s, q] : [q, s]); } // a road stops at the edge of the real map
    for (let i = 0, run: Vec[] = []; i <= p.length; i++) { if (i < p.length && free(p[i], 8)) run.push(p[i]); else { if (run.length > 1) out.roads.push({ p: run, w }); run = []; } } };
  const rows = [-1220, -900, -640, -390, -165, 62, 300, 560, 830, 1180]; rows.forEach((at, i) => { line(true, at, i % 3 === 1 ? 10 : 6); line(false, at + 24, i % 4 === 2 ? 10 : 6); });
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < rows.length - 1; j++) {
    const x = rows[i] + 24, y = rows[j], w = rows[i + 1] - rows[i], h = rows[j + 1] - rows[j], mid: Vec = [x + w / 2, y + h / 2], town = r() < 1.05 - len(mid) / 1300;
    if (!town) { const m = 34, field: Vec[] = [[x + m, y + m], [x + w - m, y + m + r() * 20], [x + w - m - r() * 20, y + h - m], [x + m, y + h - m]]; if (free(mid, Math.max(w, h) * 0.7)) (r() < 0.16 ? out.water : out.green).push([...field, field[0]]); for (let k = 0; k < 16; k++) { const q: Vec = [x + r() * w, y + h - m + r() * 12]; if (free(q)) out.trees.push(q); } continue; }
    for (let a = x + 44; a < x + w - 34; a += 27 + r() * 8) for (let b = y + 44; b < y + h - 34; b += 31 + r() * 9) {
      if (!free([a, b], 14)) continue; if (r() < 0.2) { out.trees.push([a, b]); continue; }
      const big = r() < 0.09, dx = big ? 11 : 5 + r() * 2.5, dy = big ? 9 : 3.8 + r() * 1.4, t = (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.14, c = Math.cos(t), s = Math.sin(t);
      const p = ([[-dx, -dy], [dx, -dy], [dx, dy], [-dx, dy]] as Vec[]).map(([u, v]): Vec => [a + u * c - v * s, b + u * s + v * c]); out.homes.push({ p: [...p, p[0]], h: big ? 9 + r() * 16 : 3 + r() * 3.2 });
      if (r() < 0.75) out.trees.push([a + 11 + r() * 5, b + 9 + r() * 6]);
    }
  }
  return out;
}
/** The ground from above, `k` pixels to the metre. */
function paint(lands: Land[], theme: string, reach: number, size: number, grain: number, mid: Vec = [0, 0]): HTMLCanvasElement {
  const t = themeOf(theme), c = document.createElement('canvas'), g = c.getContext('2d')!, k = size / reach / 2, r = fixed(91); c.width = c.height = size;
  g.fillStyle = t.ground; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 2400; i++) { g.fillStyle = t.speck[i % 2]; g.globalAlpha = 0.06 + r() * 0.12; const q = (i % 8 ? 1 + r() * 5 : 12 + r() * 46) * grain; g.beginPath(); g.ellipse(r() * size, r() * size, q, q * (0.35 + r() * 0.65), r() * 3, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.translate(size / 2 - mid[0] * k, size / 2 + mid[1] * k); g.lineCap = g.lineJoin = 'round';
  const trace = (p: Vec[]) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0] * k, -q[1] * k) : g.moveTo(q[0] * k, -q[1] * k))); };
  for (const l of lands) {
    l.green.forEach((p, i) => { trace(p); g.fillStyle = i % 3 ? t.green : t.speck[1]; g.globalAlpha = 0.5 + (i % 4) * 0.13; g.fill(); if (p.length === 5) { g.save(); g.clip(); g.strokeStyle = t.speck[0]; g.globalAlpha = 0.16; g.lineWidth = Math.max(1, 2.5 * k); const [a, b] = [p[0], p[2]]; for (let s = a[0]; s < b[0]; s += 9) { g.beginPath(); g.moveTo(s * k, -a[1] * k); g.lineTo((s + (i % 2 ? 30 : 0)) * k, -b[1] * k); g.stroke(); } g.restore(); } }); g.globalAlpha = 1;
    for (const p of l.water) { trace(p); if (len([p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]]) < 0.5) { g.fillStyle = t.water; g.fill(); } g.strokeStyle = t.water; g.lineWidth = Math.max(1, 2 * k); g.stroke(); }
    for (const wide of [1, 0]) for (const q of l.roads) { trace(q.p); g.strokeStyle = wide ? t.kerb : t.road; g.lineWidth = Math.max(1, (q.w + wide * 1.4) * k); g.globalAlpha = wide ? 0.6 : 1; g.stroke(); } g.globalAlpha = 1;
    if (k > 2) for (const q of l.roads) if (q.w >= 6) { trace(q.p); g.strokeStyle = t.kerb; g.globalAlpha = 0.7; g.setLineDash([3 * k, 4 * k]); g.lineWidth = 0.18 * k; g.stroke(); g.setLineDash([]); } g.globalAlpha = 1;
    for (const p of l.fences) { trace(p); g.strokeStyle = t.line; g.globalAlpha = 0.5; g.lineWidth = Math.max(0.7, 0.3 * k); g.stroke(); } g.globalAlpha = 1;
  }
  return c;
}
/** Walls with rows of windows, and roofs: sloping on small houses, flat on big ones. */
function town(homes: Land['homes'], theme: string, night: boolean) {
  const t = themeOf(theme), pos: number[] = [], uv: number[] = [], tint: number[] = [], top: number[] = [], topTint: number[] = [], c = new THREE.Color();
  const tri = (to: number[], ts: number[], ...p: number[][]) => { for (const q of p) { to.push(...q); ts.push(c.r, c.g, c.b); } };
  homes.forEach((home, n) => {
    let p = home.p.slice(); if (len([p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]]) < 0.3) p = p.slice(0, -1); if (p.length < 3) return;
    if (p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) < 0) p.reverse();
    const h = home.h, at = (q: Vec, y: number) => [q[0], y, -q[1]]; c.set(night ? t.wall : t.roof[(n + 1) % t.roof.length]).multiplyScalar(night ? 1.7 : 0.86 + (n % 5) * 0.05);
    p.forEach((a, i) => { const b = p[(i + 1) % p.length], w = Math.max(1, Math.round(len([a[0] - b[0], a[1] - b[1]]) / 3.2)), v = Math.max(1, Math.round(h / 3)), o = ((n * 7 + i) % 8); tri(pos, tint, at(a, 0), at(b, 0), at(b, h), at(a, 0), at(b, h), at(a, h)); uv.push(o, 0, o + w, 0, o + w, v, o, 0, o + w, v, o, v); });
    c.set(t.roof[n % t.roof.length]);
    if (p.length === 4 && h < 8) {
      const q = len([p[0][0] - p[1][0], p[0][1] - p[1][1]]) >= len([p[1][0] - p[2][0], p[1][1] - p[2][1]]) ? p : [p[1], p[2], p[3], p[0]], mid = (a: Vec, b: Vec): Vec => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], rise = h + len([q[1][0] - q[2][0], q[1][1] - q[2][1]]) * 0.32;
      const l = mid(q[3], q[0]), r = mid(q[1], q[2]), pull = (a: Vec, b: Vec): Vec => [a[0] + (b[0] - a[0]) * 0.14, a[1] + (b[1] - a[1]) * 0.14], L = at(pull(l, r), rise), R = at(pull(r, l), rise), [A, B, C, D] = q.map((v) => at(v, h));
      tri(top, topTint, A, B, R, A, R, L, C, D, L, C, L, R, B, C, R, D, A, L);
    } else for (const f of THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(...q)), [])) tri(top, topTint, ...f.map((i) => at(p[i], h)));
  });
  const build = (p: number[], col: number[], u?: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); if (u) g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.computeVertexNormals(); return g; };
  const sheet = (lit: boolean) => { const s = document.createElement('canvas'), g = s.getContext('2d')!, r = fixed(5); s.width = s.height = 256; g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 64; i++) { const x = (i % 8) * 32 + 9, y = Math.floor(i / 8) * 32 + 8, on = r() < 0.4; g.fillStyle = lit ? (on ? ['#ffcf7a', '#ff5fa2', '#5fe6ff', '#ffe2ad'][Math.floor(r() * 4)] : '#000') : '#5d6b76'; g.fillRect(x + 2, y + 2, 10, 14); } const m = new THREE.CanvasTexture(s); m.wrapS = m.wrapT = THREE.RepeatWrapping; m.repeat.set(1 / 8, 1 / 8); m.colorSpace = THREE.SRGBColorSpace; m.anisotropy = 4; return m; };
  const walls = new THREE.Mesh(build(pos, tint, uv), new THREE.MeshStandardMaterial({ vertexColors: true, map: sheet(false), roughness: 0.9, side: THREE.DoubleSide, ...(night ? { emissive: 0xffffff, emissiveMap: sheet(true), emissiveIntensity: 1.5 } : {}) }));
  const roofs = new THREE.Mesh(build(top, topTint), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }));
  for (const m of [walls, roofs]) m.castShadow = m.receiveShadow = true; return [walls, roofs];
}
/** Soft lumps that tile, for the clouds. */
function lumps() {
  const N = 48, r = fixed(17), data = new Uint8Array(N * N * N), layers = [4, 8, 16].map((f) => ({ f, v: Float32Array.from({ length: f * f * f }, r) })), ease = (x: number) => x * x * (3 - 2 * x);
  for (const { f, v } of layers) { const w = [0.55, 0.29, 0.16][Math.log2(f) - 2], step = f / N; for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const X = x * step, Y = y * step, Z = z * step, a = X | 0, b = Y | 0, c = Z | 0, u = ease(X - a), n = ease(Y - b), m = ease(Z - c), a1 = (a + 1) % f, b1 = ((b + 1) % f) * f, c1 = ((c + 1) % f) * f * f, b0 = b * f, c0 = c * f * f;
    const q = (o: number) => v[a + o] + (v[a1 + o] - v[a + o]) * u, lo = q(b0 + c0) + (q(b1 + c0) - q(b0 + c0)) * n, hi = q(b0 + c1) + (q(b1 + c1) - q(b0 + c1)) * n; data[i] += (lo + (hi - lo) * m) * w * 255; } }
  const t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
const AIR = `precision highp float; precision highp sampler3D;
uniform sampler2D ground, depth; uniform sampler3D lumps; uniform mat4 back; uniform vec3 eye, sun, sunTint, top, low, lit, shade; uniform vec2 deep, slab, spot; uniform float haze, night, time, wet;
in vec2 at; out vec4 col;
vec3 sky(vec3 d) { float h = max(0., d.y), s = max(0., dot(d, sun)); vec3 c = mix(low, top, pow(h, .5)); c += sunTint * (pow(s, 6.) * .16 + pow(s, 90.) * .5 + smoothstep(.9994, .9997, s) * 6.) * (1. - night * .8);
  if (night > .5) { vec3 q = floor(d * 190.); float r = fract(sin(dot(q, vec3(12.98, 78.23, 37.71))) * 43758.5); c += smoothstep(.9965, 1., r) * h * 1.3; } return c; }
float cloud(vec3 p, float fine) { float h = (p.y - slab.x) / (slab.y - slab.x); if (h < 0. || h > 1.) return 0.;
  vec3 q = p + vec3(time * 5., 0., time * 2.); float n = texture(lumps, q * .00074).r * .7 + texture(lumps, q * .0031 + .37).r * .3, around = exp(-dot(p.xz - spot, p.xz - spot) / 90000.);
  float edge = smoothstep(0., .16, h) * (1. - smoothstep(.45, 1., h)), d = n - .5 + around * .2 - (1. - edge) * .3; if (fine > 0. && d > -.09) d -= (1. - texture(lumps, q * .0125).r) * .1 * fine - .045; return clamp(d * 5.5, 0., 1.); }
void main() {
  vec4 far = back * vec4(at * 2. - 1., 1., 1.); vec3 d = normalize(far.xyz / far.w - eye); float z = texture(depth, at).r, n = deep.x, f = deep.y;
  vec4 hit = back * vec4(at * 2. - 1., z * 2. - 1., 1.); float reach = z < .99999 ? distance(hit.xyz / hit.w, eye) : 60000.; vec3 behind = sky(d);
  vec3 c = z < .99999 ? mix(texture(ground, at).rgb, mix(low, behind, .4), 1. - exp(-reach * haze)) : behind;
  float a = (slab.x - eye.y) / d.y, b = (slab.y - eye.y) / d.y, t0 = max(0., min(a, b)), t1 = min(max(a, b), min(reach, 12000.)); if (abs(d.y) < .0005) { t0 = 0.; t1 = eye.y > slab.x && eye.y < slab.y ? 9000. : -1.; }
  if (t1 > t0) {
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)) + time * 7.)), t = t0, clear = 1., s = max(8., t0 * .03); vec3 glow = vec3(0.); float ahead = dot(d, sun), rim = .55 + 1.1 * pow(max(0., ahead), 5.); t += s * grain;
    for (int i = 0; i < 54; i++) { if (t > t1 || clear < .02) break; vec3 p = eye + d * t; float m = cloud(p, 1. - smoothstep(900., 2600., t));
      if (m > 0.) { float dark = cloud(p + sun * 34., 0.) * 34. + cloud(p + sun * 95., 0.) * 60., sunny = exp(-dark * .021), up = clamp((p.y - slab.x) / (slab.y - slab.x), 0., 1.); vec3 e = mix(shade * (.62 + .5 * up), lit, sunny * (.3 + .7 * up)) + sunTint * sunny * rim * .16; if (night > .5) e += vec3(.42, .1, .34) * (1. - up) * .35;
        e = mix(e, mix(low, behind, .5), 1. - exp(-t * haze * .75)); float keep = exp(-m * s * .038 * (1. - smoothstep(4200., 7600., t))); glow += clear * (1. - keep) * e; clear *= keep; }
      s = clamp(t * .034, 8., 84.); t += s; }
    c = c * clear + glow; }
  c = mix(c, mix(shade, lit, .75), wet); c = c * (1. - .16 * dot(at - .5, at - .5) * 4.); c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14) * 1.12; c = clamp(c, 0., 1.); col = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)), 1.); }`;

export interface Arrival { theme: string; land: Land | null; to: Vec; tall: number; heading: number; light: boolean }
/** Where the phone really points, and how wide it sees, so the end of the fall lines up with the camera. */
export interface Now { look: THREE.Quaternion; fov: number; heading: number }
export class DropIn {
  canvas = document.createElement('canvas');
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(70, 1, 1, 14000); private screen = new THREE.Scene(); private flat = new THREE.Camera();
  private shot: THREE.WebGLRenderTarget; private air: THREE.ShaderMaterial; private flakes: THREE.InstancedMesh; private roof = 0; private slow = 0; shown = 0; private last = 0; private ratio: number; private size = '';
  ready = false; private began = performance.now();
  constructor(private a: Arrival) {
    this.r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }); this.r.toneMapping = THREE.NoToneMapping; this.r.outputColorSpace = THREE.LinearSRGBColorSpace; // the last step does both itself
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.ratio = Math.min(devicePixelRatio, a.light ? 0.8 : 1.15);
    const t = themeOf(a.theme), s = SKIES[a.theme] ?? SKIES.frost, sun = new THREE.Vector3(...s.from).normalize(), night = !!s.night, know = a.land && a.land.homes.length + a.land.roads.length > 0 ? a.land : null, made = madeUp(know ? 112 : 16), both = know ? [made, know] : [made];
    const lamp = new THREE.DirectionalLight(s.sun, night ? 1.8 : a.theme === 'frost' ? 3.1 : 2.5); lamp.position.set(a.to[0], 0, -a.to[1]).addScaledVector(sun, 420); lamp.target.position.set(a.to[0], 0, -a.to[1]); lamp.castShadow = true; lamp.shadow.mapSize.setScalar(a.light ? 1024 : 2048); lamp.shadow.bias = -0.0006; lamp.shadow.normalBias = 0.4;
    Object.assign(lamp.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 900 }); this.scene.add(lamp, lamp.target, new THREE.HemisphereLight(night ? '#5a5fb0' : s.low, t.ground, night ? 2.4 : a.theme === 'frost' ? 1.1 : 0.85));
    const ground = (reach: number, px: number, y: number, melt: boolean) => { const map = new THREE.CanvasTexture(paint(both, a.theme, reach, px, reach > 500 ? 1 : 3, reach < 50 ? a.to : [0, 0])); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, reach * 2), new THREE.MeshStandardMaterial({ map, roughness: 1, ...(melt ? { alphaMap: ring(), transparent: true } : {}) })); m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = melt; m.renderOrder = melt ? 2 : 1; return m; };
    const ring = () => { const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 128; const q = g.createRadialGradient(64, 64, 40, 64, 64, 63); q.addColorStop(0, '#fff'); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); };
    const base = new THREE.Mesh(new THREE.CircleGeometry(13000, 48), new THREE.MeshStandardMaterial({ color: t.ground, roughness: 1 })); base.rotation.x = -Math.PI / 2; base.position.y = -6;
    this.scene.add(base, ground(1500, a.light ? 1024 : 2048, -0.6, false), ground(170, a.light ? 1024 : 2048, 0, true));
    // Up close: a patch of finer ground, stones and tufts, so the landing has something to land on.
    const near = ground(16, 1024, 0.02, true); near.position.x = a.to[0]; near.position.z = -a.to[1]; near.renderOrder = 3; (near.material as THREE.MeshStandardMaterial).polygonOffset = true; (near.material as THREE.MeshStandardMaterial).polygonOffsetFactor = -2; this.scene.add(near);
    const bits = (geo: THREE.BufferGeometry, tint: string, count: number, make: (r: () => number) => [number, number, number]) => { const o = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: tint, roughness: 1, flatShading: true }), count), q = new THREE.Quaternion(), e = new THREE.Euler(), rnd = fixed(count); for (let i = 0; i < count; i++) { const d = 1.3 + rnd() ** 1.7 * 42, u = rnd() * 6.283, s = make(rnd); o.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(a.to[0] + Math.cos(u) * d, s[1] * 0.25, -a.to[1] + Math.sin(u) * d), q.setFromEuler(e.set((rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 0.5)), new THREE.Vector3(...s))); } o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.scene.add(o); };
    bits(new THREE.DodecahedronGeometry(1), t.speck[1], 220, (r) => { const s = 0.04 + r() ** 3 * 0.3; return [s, s * 0.6, s * 0.85]; }); bits(new THREE.ConeGeometry(0.4, 2, 4), t.tree[0], 420, (r) => [0.05 + r() * 0.06, 0.07 + r() * 0.15, 0.05]);
    const homes = both.flatMap((l) => l.homes); this.scene.add(...town(homes, a.theme, night)); this.roof = know?.homes.find((h) => inside(a.to, h.p))?.h ?? 0; // indoors: the picture changes over at the roof
    const trees = both.flatMap((l) => l.trees).filter((q) => len([q[0] - a.to[0], q[1] - a.to[1]]) > 3), cone = new THREE.ConeGeometry(1, 1, 7), low = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: t.tree[0], roughness: 1 }), trees.length), cap = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: t.tree[1], roughness: 1 }), trees.length), m = new THREE.Matrix4(), r = fixed(8);
    trees.forEach((q, i) => { const h = 4.5 + r() * 5, w = h * 0.3; low.setMatrixAt(i, m.makeScale(w, h, w).setPosition(q[0], h / 2, -q[1])); cap.setMatrixAt(i, m.makeScale(w * 0.72, h * 0.62, w * 0.72).setPosition(q[0], h * 0.76, -q[1])); }); for (const x of [low, cap]) { x.castShadow = x.receiveShadow = true; x.frustumCulled = false; this.scene.add(x); }
    // Bits of ice rushing past. They are stretched along the fall.
    this.flakes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 1, 0.012), new THREE.MeshBasicMaterial({ color: s.lit, transparent: true, opacity: 0.5, depthWrite: false }), 90); this.flakes.frustumCulled = false; this.scene.add(this.flakes);
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); this.shot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture });
    const col = (h: string) => ({ value: new THREE.Color(h) });
    this.air = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: 'out vec2 at; void main() { at = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: AIR, uniforms: { ground: { value: this.shot.texture }, depth: { value: depthTexture }, lumps: { value: lumps() }, back: { value: new THREE.Matrix4() }, eye: { value: this.cam.position }, sun: { value: sun }, sunTint: col(s.sun), top: col(s.top), low: col(s.low), lit: col(s.lit), shade: col(s.shade), deep: { value: new THREE.Vector2() }, slab: { value: new THREE.Vector2(CLOUDS.low, CLOUDS.high) }, spot: { value: new THREE.Vector2(a.to[0] + Math.sin(a.heading) * 330, -a.to[1] + Math.cos(a.heading) * 330) }, haze: { value: s.haze }, night: { value: night ? 1 : 0 }, time: { value: 0 }, wet: { value: 0 } } });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.air); quad.frustumCulled = false; this.screen.add(quad);
    this.cam.position.set(a.to[0], 900, -a.to[1]); this.cam.updateMatrixWorld(); this.canvas.style.opacity = '0'; this.r.debug.checkShaderErrors = !!import.meta.env.DEV && location.hash === '#shaders'; // asking makes the page wait
    void Promise.all([this.r.compileAsync(this.scene, this.cam), this.r.compileAsync(this.screen, this.flat)]).catch(() => {}).then(() => { this.ready = true; this.last = 0; });
    this.r.shadowMap.autoUpdate = false; this.r.shadowMap.needsUpdate = true;
  }
  /** How much of the film covers the camera, 0 to 1. */
  cover(left: number) { if (!this.roof) return smooth(DROP.clear, DROP.land + 0.15, left); let at = DROP.land; while (heightAt(at) < this.roof + 4) at += 0.05; return smooth(at - 0.1, at + 0.75, left); }
  frame(left: number, now: Now) {
    if (!this.ready && performance.now() - this.began < 2500) return; // the title waits on a dark screen meanwhile
    const w = innerWidth, h = innerHeight, ms = performance.now(), dt = this.last ? ms - this.last : 16; this.last = ms;
    if (dt > 30 && dt < 400) { if (++this.slow > 12 && this.ratio > 0.45) { this.ratio *= 0.78; this.slow = 0; } } else this.slow = Math.max(0, this.slow - 0.5); // a slow phone gets a softer picture instead of a jerky one
    const size = `${w} ${h} ${this.ratio}`; if (size !== this.size) { this.size = size; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.shot.setSize(this.canvas.width, this.canvas.height); }
    const a = this.a, y = heightAt(left), t = DROP.long - left, end = smooth(DROP.land - 0.1, DROP.chute - 0.7, left), calm = smooth(DROP.land, DROP.chute - 0.5, left), jolt = left < DROP.chute ? Math.exp(-(DROP.chute - left) * 2.6) * Math.sin((DROP.chute - left) * 15) : 0, thud = left < DROP.land ? Math.exp(-(DROP.land - left) * 7) * Math.sin(Math.min(Math.PI, (DROP.land - left) * 9)) : 0;
    const off = 560 * (y / 1180) ** 0.8, c = this.cam; c.position.set(a.to[0] + Math.sin(a.heading) * off + Math.sin(t * 0.9) * 5 * calm, y + a.tall - thud * 0.32, -a.to[1] + Math.cos(a.heading) * off);
    // Nose down in free fall, level again under the parachute, and at the end exactly where the phone points.
    const pitch = -0.1 - 0.98 * smooth(9, 6.8, left) + 0.3 * smooth(5.4, 3.9, left) + 0.42 * smooth(3.7, 2, left) + jolt * 0.22, wild = smooth(DROP.chute, DROP.chute + 1.5, left), roll = Math.sin(t * 0.8) * 0.13 * calm + Math.sin(t * 31) * 0.005 * wild + jolt * 0.1;
    const fall = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch + Math.sin(t * 27) * 0.005 * wild, now.heading, roll, 'YXZ')); c.quaternion.copy(now.look).slerp(fall, end);
    c.fov = now.fov + (Math.max(66, Math.min(88, 74 * Math.max(1, Math.min(1.2, h / w)))) + jolt * 6 - now.fov) * end; c.aspect = w / h; c.near = Math.max(0.25, y * 0.03); c.updateProjectionMatrix(); c.updateMatrixWorld();
    const speed = (heightAt(left - 0.05) - heightAt(left + 0.05)) / -0.1, m = new THREE.Matrix4(), long = Math.abs(speed) * 0.012; this.flakes.visible = left > DROP.chute - 1; const r = fixed(3);
    for (let i = 0; i < 90; i++) { const x = (r() - 0.5) * 9, z = (r() - 0.5) * 9, u = ((r() * 14 + t * (9 + r() * 5)) % 14) - 7; this.flakes.setMatrixAt(i, m.makeScale(1, 0.05 + long * 0.22, 1).setPosition(c.position.x + x, c.position.y + u, c.position.z + z)); } this.flakes.instanceMatrix.needsUpdate = true;
    const u = this.air.uniforms; u.back.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse); u.deep.value.set(c.near, c.far); u.time.value = t; u.wet.value = 0.1 * smooth(CLOUDS.low, CLOUDS.low + 60, y) * (1 - smooth(CLOUDS.high - 70, CLOUDS.high, y));
    this.r.setRenderTarget(this.shot); this.r.clear(); this.r.render(this.scene, c); this.r.setRenderTarget(null); this.r.render(this.screen, this.flat); this.shown = Math.min(1, this.shown + dt / 450); this.canvas.style.opacity = String(Math.min(this.shown, this.cover(left)));
  }
  close() {
    this.canvas.remove(); for (const s of [this.scene, this.screen]) s.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material) { const q = m.material as THREE.MeshStandardMaterial; q.map?.dispose(); q.alphaMap?.dispose(); q.emissiveMap?.dispose(); q.dispose(); } });
    (this.air.uniforms.lumps.value as THREE.Texture).dispose(); this.shot.depthTexture?.dispose(); this.shot.dispose(); this.r.dispose(); this.r.forceContextLoss();
  }
}
