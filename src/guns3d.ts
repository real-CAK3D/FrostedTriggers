// The weapon models. Drawn from the side in centimetres: x = forward, y = up, z = right.
// The origin sits just above the trigger.
import * as THREE from 'three';
import type { WeaponId } from './catalog';

export interface Gun {
  root: THREE.Group;
  mag: THREE.Object3D;
  slide: THREE.Object3D; // the part that jumps back with each shot
  slideTravel: number;
  slideDelay: number; // seconds; pump and bolt guns cycle after the shot
  muzzle: THREE.Vector3;
  port: THREE.Vector3; // where the empty case comes out
  sight: number; // height of the line of sight
  hip: THREE.Vector3;
  adsZ: number;
  scope: boolean;
}

function grain(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!, d = g.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = 214 + Math.random() * 41; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  g.strokeStyle = 'rgba(150,150,150,.3)';
  for (let i = 0; i < 26; i++) { const x = Math.random() * 128, y = Math.random() * 128; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 30 - 15, y + Math.random() * 8 - 4); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.4, 0.4);
  return t;
}
const rough = grain();
const mat = (color: number, metalness: number, roughness: number, bump = 0.4) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, roughnessMap: rough, bumpMap: rough, bumpScale: bump * 0.25 });
const M = {
  steel: mat(0x3b3e43, 0.95, 0.42, 0.15),
  black: mat(0x1d1f22, 0.8, 0.55, 0.2),
  bright: mat(0xaeb2b6, 1, 0.28, 0.1),
  poly: mat(0x191a1c, 0.05, 0.85, 1.2),
  tan: mat(0x8c7657, 0.05, 0.85, 1),
  olive: mat(0x4a5140, 0.05, 0.85, 1),
  wood: mat(0x5b3520, 0.02, 0.6, 0.8),
  brass: mat(0xc8963c, 1, 0.3, 0.1),
  rubber: mat(0x0e0e0f, 0, 1, 1.5),
  dark: new THREE.MeshBasicMaterial({ color: 0x020202 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x35506a, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.22 }),
  dot: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
  glow: new THREE.MeshBasicMaterial({ color: 0x9dff7a }),
};

type P = [number, number];
/** A flat side outline given thickness, with softened edges. */
function plate(pts: P[], thick: number, m: THREE.Material, bevel = 0.18, holes: P[][] = []): THREE.Mesh {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -(thick - bevel * 2) / 2);
  return new THREE.Mesh(g, m);
}
const block = (x0: number, x1: number, y0: number, y1: number, thick: number, m: THREE.Material, bevel = 0.1) =>
  plate([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], thick, m, bevel);
/** A round bar along the barrel direction. */
function rod(x0: number, x1: number, y: number, r: number, m: THREE.Material, r2 = r, z = 0): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r2, r, x1 - x0, 28);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, z);
  return new THREE.Mesh(g, m);
}
function pin(x: number, y: number, r: number, thick: number, m: THREE.Material) {
  const g = new THREE.CylinderGeometry(r, r, thick, 14);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, 0);
  return new THREE.Mesh(g, m);
}
function tube(x0: number, x1: number, y: number, r: number, m: THREE.Material) {
  const g = new THREE.CylinderGeometry(r, r, x1 - x0, 32, 1, true);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, 0);
  const mm = m.clone();
  mm.side = THREE.DoubleSide;
  return new THREE.Mesh(g, mm);
}
const rail = (x0: number, x1: number, y: number, w = 2) => {
  const g = new THREE.Group();
  g.add(block(x0, x1, y, y + 0.35, w * 0.8, M.black, 0.05));
  for (let x = x0; x < x1 - 0.4; x += 1) g.add(block(x, x + 0.55, y + 0.3, y + 0.75, w, M.black, 0.06));
  return g;
};
const guard = (x0: number, x1: number, y: number, deep: number, thick: number, m: THREE.Material) =>
  plate([[x0, y], [x1, y], [x1 + 0.2, y - deep * 0.6], [x1 - 0.8, y - deep], [x0 + 0.6, y - deep], [x0, y - deep * 0.7]], thick, m, 0.12,
    [[[x0 + 0.45, y - 0.3], [x0 + 0.45, y - deep * 0.65], [x0 + 0.9, y - deep + 0.45], [x1 - 1, y - deep + 0.45], [x1 - 0.3, y - deep * 0.55], [x1 - 0.4, y - 0.3]]]);
const trigger = (x: number, y: number) => plate([[x, y], [x + 0.6, y], [x + 0.35, y - 0.9], [x + 0.75, y - 2], [x + 0.35, y - 2.1], [x - 0.05, y - 1]], 0.7, M.black, 0.1);
/** Pistol grip with finger grooves and side texture. */
function grip(x: number, y: number, len: number, lean: number, m: THREE.Material, thick = 2.7) {
  const g = new THREE.Group();
  const at = (t: number): number => x - lean * t;
  g.add(plate([[x, y], [at(0.25) + 0.25, y - len * 0.25], [at(0.35) - 0.05, y - len * 0.35], [at(0.6) + 0.2, y - len * 0.6], [at(1), y - len], [at(1) - 4.4, y - len + 0.4], [at(0.5) - 4.5, y - len * 0.5], [x - 4.6, y - 0.6], [x - 4.2, y]], thick, m, 0.5));
  for (let i = 0; i < 7; i++) for (const z of [-1, 1]) {
    const t = 0.22 + i * 0.1, b = block(at(t) - 3.7, at(t) - 0.9, y - len * t - 0.18, y - len * t + 0.18, 0.14, M.rubber, 0.03);
    b.position.z = (z * thick) / 2;
    g.add(b);
  }
  return g;
}
/** A curved box magazine; `bow` is how far the bottom swings forward. */
function box(x0: number, x1: number, y: number, len: number, bow: number, thick: number, m: THREE.Material) {
  const front: P[] = [], back: P[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; front.push([x1 + bow * t * t, y - len * t]); back.unshift([x0 + bow * t * t, y - len * t]); }
  const g = new THREE.Group();
  g.add(plate([...front, ...back], thick, m, 0.18));
  for (const f of [0.35, 0.65]) g.add(plate([...front.map(([px, py]): P => [px - (x1 - x0) * f + 0.15, py]), ...back.map(([px, py]): P => [px + (x1 - x0) * (1 - f) - 0.15, py])], thick + 0.2, m, 0.08));
  g.add(block(x0 + bow - 0.3, x1 + bow + 0.3, y - len - 0.6, y - len + 0.1, thick + 0.3, M.poly));
  g.add(rod(x0 + 0.4, x1 - 0.3, y + 0.25, 0.42, M.brass, 0.3));
  return g;
}
const bore = (x: number, y: number, r: number) => rod(x, x + 0.06, y, r, M.dark);
function redDot(x: number, y: number) {
  const g = new THREE.Group();
  g.add(block(x - 2, x + 2, y, y + 0.9, 2.4, M.black));
  const r = 1.55, c = y + 0.8 + r;
  g.add(tube(x - 2.2, x + 2.2, c, r, M.black));
  for (const e of [x - 2.2, x + 2.2]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.14, 10, 32), M.black); t.rotation.y = Math.PI / 2; t.position.set(e, c, 0); g.add(t); }
  const lens = new THREE.Mesh(new THREE.CircleGeometry(r, 32), M.glass); lens.rotation.y = -Math.PI / 2; lens.position.set(x + 1.6, c, 0); g.add(lens);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), M.dot); dot.position.set(x + 1.5, c, 0); g.add(dot);
  const knob = pin(x, c, 0.6, 0.8, M.black); knob.position.z = r + 0.3; g.add(knob);
  return { g, height: c };
}

type Extra = Partial<Pick<Gun, 'slideDelay' | 'scope' | 'adsZ'>> & { hip?: P; z?: number };
function finish(parts: THREE.Object3D[], mag: THREE.Object3D, slide: THREE.Object3D, slideTravel: number, muzzle: P, port: P, sight: number, o: Extra = {}): Gun {
  const model = new THREE.Group();
  model.add(...parts, mag, slide);
  model.rotation.y = Math.PI / 2; // forward becomes away from the player
  model.scale.setScalar(0.01);
  const root = new THREE.Group();
  root.add(model);
  const to = ([x, y]: P, z = 0) => new THREE.Vector3(z / 100, y / 100, -x / 100);
  return {
    root, mag, slide, slideTravel, slideDelay: o.slideDelay ?? 0, muzzle: to(muzzle), port: to(port, 1.4), sight: sight / 100,
    hip: new THREE.Vector3(o.hip?.[0] ?? 0.085, o.hip?.[1] ?? -0.1, o.z ?? -0.26), adsZ: o.adsZ ?? -0.22, scope: o.scope ?? false,
  };
}
const group = (...o: THREE.Object3D[]) => { const g = new THREE.Group(); g.add(...o); return g; };

function pistol(): Gun {
  const slide = group(plate([[-7, 0.2], [13, 0.2], [13, 2.2], [12.4, 2.9], [-6.6, 2.9], [-7, 2.5]], 2.6, M.steel, 0.28));
  for (let i = 0; i < 7; i++) slide.add(block(-6.3 + i * 0.6, -6.05 + i * 0.6, 0.6, 2.6, 2.7, M.black, 0.04));
  slide.add(block(2, 6.2, 1.5, 2.95, 1.7, M.black, 0.05).translateZ(0.5));
  slide.add(block(-6.2, -5.2, 2.8, 3.6, 0.7, M.black, 0.06).translateZ(-0.7), block(-6.2, -5.2, 2.8, 3.6, 0.7, M.black, 0.06).translateZ(0.7), block(11.4, 12.2, 2.8, 3.6, 0.4, M.black, 0.06));
  for (const z of [-0.7, 0.7]) { const d = pin(0, 0, 0.13, 0.1, M.glow); d.rotation.y = Math.PI / 2; d.position.set(-6.25, 3.3, z); slide.add(d); }
  const frame = plate([[-6.8, 0.3], [12.2, 0.3], [12.2, -1.1], [6, -1.4], [-1, -1.2], [-6.4, -0.8]], 2.4, M.poly, 0.2);
  const mag = group(block(-5.4, -1.9, -10.4, -1, 1.7, M.steel), block(-6, -1.3, -11, -10.2, 2.5, M.poly));
  mag.children.forEach((c) => { c.rotation.z = -0.24; c.position.set(-0.1, -0.6, 0); });
  const hammer = plate([[-7.4, 0.4], [-6.6, 0.4], [-6.7, 2], [-7.8, 2.2]], 0.7, M.black, 0.1);
  return finish([frame, grip(-0.9, -0.8, 9.4, 2.3, M.poly, 2.8), guard(-1.2, 5.4, -0.9, 3.2, 1, M.poly), trigger(1.4, -1.2), rod(12.6, 13.3, 1.7, 0.75, M.bright), bore(13.3, 1.7, 0.45), hammer, pin(0.5, -0.4, 0.3, 2.6, M.steel), block(5, 11.5, -1.6, -1.2, 1.8, M.poly)],
    mag, slide, 3.4, [13.6, 1.7], [4, 2.8], 3.6, { hip: [0.075, -0.085], z: -0.27, adsZ: -0.27 });
}

function smg(): Gun {
  const dot = redDot(1, 4.2);
  const slide = group(rod(9, 11, 3.6, 0.35, M.steel, 0.35, -1.7), pin(10.4, 3.6, 0.45, 1.6, M.black).translateZ(-2.3));
  const parts = [
    plate([[-9, 0], [9, 0], [9, 3.8], [8, 4.2], [-8.4, 4.2], [-9, 3.6]], 3.4, M.black, 0.5),
    block(-7, 7, 0.9, 1.4, 3.55, M.steel), plate([[-5.8, -2], [5, -2], [6, 0.3], [-7.6, 0.3]], 2.9, M.poly, 0.3),
    plate([[9, 0.2], [20, 0.6], [20, 3.4], [9, 4]], 3.8, M.poly, 0.8), rod(9, 21, 4, 0.8, M.steel), rod(20, 25, 2, 0.7, M.steel), rod(24.2, 26, 2, 1, M.black), bore(26, 2, 0.45),
    grip(-1.4, -1.8, 8.6, 2.6, M.poly), guard(-1.2, 4.6, -1.9, 3, 1, M.poly), trigger(1.3, -2),
    rod(-24, -9, 3, 0.45, M.steel, 0.45, 1.3), rod(-24, -9, 3, 0.45, M.steel, 0.45, -1.3), plate([[-25.5, -5], [-24, -5], [-23.6, 4], [-25.5, 4]], 3.4, M.rubber, 0.4),
    rail(-6, 7, 4.1), dot.g, pin(-3.5, -0.8, 0.45, 3.2, M.steel),
  ];
  for (let i = 0; i < 6; i++) parts.push(block(10.5 + i * 1.5, 11.1 + i * 1.5, 0.9, 2.9, 4, M.rubber, 0.08));
  const front = new THREE.Mesh(new THREE.TorusGeometry(1, 0.18, 10, 24), M.black); front.rotation.y = Math.PI / 2; front.position.set(19, 5.2, 0); parts.push(front);
  return finish(parts, box(5.4, 8.4, -0.2, 17, 3.4, 2, M.steel), slide, 3, [26.4, 2], [3, 3], dot.height, { hip: [0.09, -0.125], z: -0.24, adsZ: -0.2 });
}

function rifle(): Gun {
  const dot = redDot(1, 5.6);
  const slide = group(block(0.5, 6.5, 2.3, 3.7, 0.5, M.bright).translateZ(1.45));
  const parts: THREE.Object3D[] = [
    plate([[-9, 1], [10, 1], [10.6, 4.8], [-9, 4.8]], 3, M.black, 0.35),
    plate([[-9, 1.2], [9.8, 1.2], [9.8, -2.6], [4.6, -2.6], [3.6, -1.4], [-4, -1.4], [-9, 0]], 2.8, M.black, 0.25),
    rail(-8.5, 10, 4.7), rail(11.2, 33, 4.7), tube(10.6, 33.6, 2.8, 2.15, M.poly), tube(10.6, 33.6, 2.8, 1.5, M.black),
    rod(11, 43, 2.8, 0.72, M.steel), rod(42.5, 47, 2.8, 1, M.black), bore(47, 2.8, 0.45),
    grip(-3, -1.2, 9.6, 3.2, M.poly), guard(-2.6, 4.4, -1.5, 3, 1, M.black), trigger(0, -1.6),
    rod(-20, -9, 2.4, 1.4, M.black), plate([[-26, -6], [-24.4, -6.2], [-13.4, 0.4], [-13.4, 4.2], [-25.8, 4.4]], 3.2, M.poly, 0.5), block(-26.8, -25.6, -5.8, 4.2, 3.4, M.rubber, 0.3),
    dot.g, pin(-7.6, 0.8, 0.45, 3.2, M.steel), pin(8.6, 0.6, 0.45, 3.2, M.steel), pin(-1.4, 0, 0.3, 3, M.steel),
    block(5.5, 7, -0.6, 0.4, 3.2, M.steel), block(-9.6, -7.4, 4, 4.5, 4.6, M.steel), rod(6.8, 8.6, 2.1, 0.7, M.black, 0.6, 1.7),
    block(18, 21.5, -5.6, 0.7, 2.4, M.poly, 0.5),
  ];
  for (let i = 0; i < 7; i++) for (const z of [-1, 1]) parts.push(block(12.5 + i * 3, 14.5 + i * 3, 2.3, 3.3, 0.2, M.dark, 0.04).translateZ(z * 2.12));
  for (let i = 0; i < 4; i++) parts.push(block(43.4 + i * 0.8, 43.8 + i * 0.8, 3.4, 3.85, 1.2, M.dark, 0.03));
  return finish(parts, box(5, 9.2, -2.2, 16, 3, 2.1, M.tan), slide, 4, [47.4, 2.8], [3.5, 3], dot.height, { hip: [0.095, -0.14], z: -0.24, adsZ: -0.2 });
}

function shotgun(): Gun {
  const pump = group(rod(18, 33, 0.4, 2, M.wood));
  for (let i = 0; i < 9; i++) pump.add(rod(19.2 + i * 1.5, 19.7 + i * 1.5, 0.4, 2.12, M.wood));
  const parts = [
    plate([[-8, -1.6], [10, -1.6], [10, 4], [-5, 4], [-8, 2]], 3.4, M.black, 0.5), rod(9, 53, 2.8, 1.15, M.steel), bore(53, 2.8, 0.92), rod(9, 47, 0.4, 1.15, M.steel), rod(46.5, 48, 0.4, 1.25, M.black),
    block(45, 46.4, -0.6, 3.6, 1.4, M.black), plate([[-8, 2], [-8, -1.4], [-13, -3.6], [-34, -8.4], [-34, 1.2], [-14, 1.4]], 3.4, M.wood, 0.9), block(-35.4, -34, -8.4, 1.2, 3.5, M.rubber, 0.4),
    guard(-3, 4.4, -1.4, 3, 1, M.black), trigger(0, -1.5), block(0, 6.6, 1.4, 3.2, 3.5, M.bright, 0.1), rail(-4, 9, 3.9, 1.6),
    block(-3.4, -2.6, 4.4, 6, 1.8, M.black), block(51, 51.8, 3.8, 5.8, 0.3, M.black, 0.05), pin(51.2, 5.9, 0.22, 0.5, M.brass), pin(-5, -0.4, 0.4, 3.6, M.steel),
  ];
  const shell = group(rod(1.5, 6.5, -2.6, 1, mat(0x9b1c1c, 0, 0.6)), rod(0.3, 1.6, -2.6, 1.05, M.brass));
  shell.visible = false; // shells only show while loading
  return finish(parts, shell, pump, 8, [53.4, 2.8], [4, 2.6], 6.3, { hip: [0.095, -0.13], z: -0.26, adsZ: -0.24, slideDelay: 0.28 });
}

function sniper(): Gun {
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 14), M.black); knob.position.set(-6.6, 0, 4.2);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 4.2, 12), M.bright); arm.rotation.x = Math.PI / 2 + 0.6; arm.position.set(-6.6, 1.3, 2.5);
  const bolt = group(rod(-10, 3, 2.5, 0.85, M.bright), arm, knob);
  const y = 7.4;
  const parts: THREE.Object3D[] = [
    rod(-7, 14, 2.5, 1.5, M.steel), rod(14, 62, 2.5, 1.15, M.steel, 0.85), rod(61.5, 67.5, 2.5, 1.35, M.black), bore(67.5, 2.5, 0.45),
    plate([[-9, 2], [30, 2], [30, -0.2], [14, -1.8], [4, -2.2], [-3, -1.8], [-7, -2.6], [-9.6, -11], [-13.8, -10.6], [-13, -4], [-15, -2.6], [-34, -7.6], [-34, 2.4], [-14, 3], [-12, 1.4]], 4, M.olive, 0.8, [[[-16, -0.6], [-29, -3.6], [-29, -0.4]]]),
    block(-35.4, -34, -7.6, 2.4, 3.8, M.rubber, 0.4), guard(-3.4, 3.4, -2, 3, 1, M.black), trigger(-1, -2),
    rail(-6, 13, 3.8), rod(-9, 14, y, 1.35, M.black), rod(13.6, 17, y, 1.35, M.black, 2.4), rod(17, 24, y, 2.4, M.black), rod(-13, -8.6, y, 1.9, M.black), pin(2.4, y, 1, 4.4, M.black),
    rod(-13.1, -13, y, 1.6, M.glass), block(1.4, 3.4, y + 1.1, y + 2.6, 2, M.black, 0.3), block(-5.4, -3.6, 4.4, y + 1.5, 3.2, M.black), block(9, 10.8, 4.4, y + 1.5, 3.2, M.black),
  ];
  for (const z of [-1, 1]) { const leg = rod(24, 44, -0.8, 0.5, M.black, 0.5, z * 1.3); parts.push(leg); }
  for (let i = 0; i < 3; i++) parts.push(block(62.6 + i * 1.5, 63.3 + i * 1.5, 2, 3, 2.9, M.dark, 0.04));
  return finish(parts, box(4.6, 10.6, -1.8, 6, 0.3, 2.4, M.black), bolt, 7, [67.8, 2.5], [2, 3], y, { hip: [0.1, -0.15], z: -0.27, adsZ: -0.2, scope: true, slideDelay: 0.45 });
}

function lmg(): Gun {
  const slide = group(block(-2, 5, 1.6, 2.4, 0.8, M.steel).translateZ(2.4));
  const parts: THREE.Object3D[] = [
    plate([[-12, -1], [13, -1], [13, 3.6], [-12, 3.6]], 4.6, M.black, 0.4), plate([[-9, 3.4], [11, 3.4], [10, 5.4], [-6, 5.6], [-9, 4.6]], 4.2, M.steel, 0.4),
    rod(13, 52, 2.6, 1.1, M.steel), rod(51, 57, 2.6, 1.5, M.black, 1.2), bore(57, 2.6, 0.5), rod(13, 40, -0.4, 0.95, M.black), tube(13, 34, 1.4, 2.7, M.poly),
    grip(-4.4, -0.9, 9.4, 2.6, M.poly), guard(-4, 3, -1, 3, 1.1, M.black), trigger(-1.4, -1.1),
    plate([[-12, 3], [-12, -1], [-20, -3], [-34, -6.4], [-34, 3.4]], 3.8, M.poly, 0.8), block(-35.4, -34, -6.4, 3.4, 3.9, M.rubber, 0.4),
    block(-7.6, -6.4, 5.4, 8, 2.4, M.black), block(49, 50, 3.6, 8, 0.4, M.black, 0.06), block(17, 29, 4.6, 5.2, 1.4, M.black), rail(-4, 9, 5.4),
  ];
  parts.push(tube(17, 30, 7.4, 0.8, M.poly));
  for (let i = 0; i < 6; i++) for (const z of [-1, 1]) parts.push(block(14.5 + i * 3.2, 16.6 + i * 3.2, 1, 2.2, 0.3, M.dark, 0.05).translateZ(z * 2.62));
  for (const z of [-1, 1]) parts.push(rod(26, 46, -2.4, 0.5, M.steel, 0.5, z * 1.6));
  const can = group(block(-1, 11, -13, -2.4, 7, M.olive, 0.4), block(0, 10, -12, -3.6, 7.3, M.olive, 0.2));
  can.children.forEach((c) => (c.position.z = -1.6));
  for (let i = 0; i < 8; i++) { const r = rod(1, 7.6, -1.6 + i * 0.75, 0.42, M.brass, 0.25, -4.2 + Math.max(0, i - 4) * 0.55); can.add(r); }
  return finish(parts, can, slide, 4, [57.4, 2.6], [3, 2], 7.9, { hip: [0.11, -0.155], z: -0.26, adsZ: -0.22 });
}

export const buildGun: Record<WeaponId, () => Gun> = { pistol, smg, rifle, shotgun, sniper, lmg };

/** The practice target: a small hovering drone. */
export function buildDrone(): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.26, 32, 20), M.black); hull.scale.set(1, 0.62, 1);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshStandardMaterial({ color: 0x200400, emissive: 0xff3b12, emissiveIntensity: 3 })); eye.position.z = 0.21; eye.name = 'eye';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 10, 48), M.steel); ring.rotation.x = Math.PI / 2;
  g.add(hull, eye, ring);
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.36, 10), M.steel); arm.rotation.set(0, Math.atan2(-z, x), Math.PI / 2, 'YXZ'); arm.position.set(x * 0.28, 0.04, z * 0.28);
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 32), M.black); shroud.rotation.x = Math.PI / 2; shroud.position.set(x * 0.42, 0.08, z * 0.42);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.006, 0.03), M.steel); blade.position.copy(shroud.position); blade.name = 'blade';
    g.add(arm, shroud, blade);
  }
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 12), M.steel); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, -0.15, 0.2);
  g.add(barrel);
  return g;
}
export const caseMaterial = M.brass;
