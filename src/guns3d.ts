// The weapons are real modelled files, prepared by tools/prepare-guns.py: metres, pointing along -Z, origin at
// the trigger, with moving parts named slide, mag, handle and cover. Artists are credited in credits.ts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WeaponId } from './catalog';
import type { Kind } from './field';

type V3 = [number, number, number];
interface Fit {
  muzzle: V3;
  port: V3; // where the empty case comes out
  travel: number; // how far the slide, bolt or pump moves back
  delay: number; // seconds; pump and bolt guns cycle after the shot
  sight: number; // height of the line of sight
  sightX?: number;
  dot?: number; // red dot this far forward
  hip: V3;
  ads: number; // how far forward it is held when aiming
  drop: V3; // which way the magazine leaves
}
const FIT: Record<WeaponId, Fit> = {
  pistol: { muzzle: [0, 0.028, -0.095], port: [0.013, 0.038, -0.02], travel: 0.034, delay: 0, sight: 0.0445, hip: [0.07, -0.085, -0.27], ads: -0.34, drop: [0, -0.3, 0.09] },
  smg: { muzzle: [0, 0.072, -0.335], port: [0.018, 0.078, -0.05], travel: 0.05, delay: 0, sight: 0.107, hip: [0.075, -0.15, -0.23], ads: -0.17, drop: [0, -0.34, -0.03] },
  rifle: { muzzle: [0, 0.039, -0.365], port: [0.02, 0.04, -0.075], travel: 0.06, delay: 0, sight: 0.113, dot: -0.09, hip: [0.075, -0.145, -0.25], ads: -0.2, drop: [0, -0.34, -0.03] },
  shotgun: { muzzle: [0, 0.038, -0.625], port: [0.02, 0.035, -0.12], travel: 0.09, delay: 0.26, sight: 0.0635, hip: [0.08, -0.115, -0.24], ads: -0.2, drop: [0, 0, 0] },
  sniper: { muzzle: [0, 0.045, -0.87], port: [0.02, 0.045, -0.1], travel: 0.075, delay: 0.45, sight: 0.105, hip: [0.085, -0.155, -0.26], ads: -0.2, drop: [0, -0.3, 0] },
  lmg: { muzzle: [0, 0.055, -0.63], port: [0.035, 0.03, -0.08], travel: 0.05, delay: 0, sight: 0.105, hip: [0.085, -0.155, -0.25], ads: -0.2, drop: [-0.1, -0.34, 0] },
};
export interface Gun {
  id: WeaponId;
  root: THREE.Group;
  slide: THREE.Object3D | null; mag: THREE.Object3D | null; handle: THREE.Object3D | null; cover: THREE.Object3D | null;
  fit: Fit;
  muzzle: THREE.Vector3;
  port: THREE.Vector3;
  scope: boolean;
}

const loader = new GLTFLoader();
const COVER_HINGE = new THREE.Vector3(0, 0.07, 0.12);
export async function loadGun(id: WeaponId, sharp: number): Promise<Gun> {
  const { scene } = await loader.loadAsync(`./guns/${id}.glb?v=2`);
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m) return;
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = sharp;
    m.envMapIntensity = 1.25;
    m.side = THREE.FrontSide;
  });
  const fit = FIT[id], root = new THREE.Group(), part = (n: string) => scene.getObjectByName(n) ?? null;
  root.add(scene);
  let cover = part('cover');
  if (cover) { // swing it from its hinge
    const hinge = new THREE.Group();
    hinge.position.copy(COVER_HINGE); cover.position.sub(COVER_HINGE);
    scene.add(hinge); hinge.add(cover); cover = hinge;
  }
  if (fit.dot !== undefined) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.00045, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff2414, toneMapped: false })), ring = new THREE.Mesh(new THREE.RingGeometry(0.0062, 0.0067, 48), new THREE.MeshBasicMaterial({ color: 0xff2414, transparent: true, opacity: 0.75, toneMapped: false }));
    for (const m of [dot, ring]) { m.position.set(fit.sightX ?? 0, fit.sight, fit.dot); m.name = 'reticle'; m.visible = false; m.renderOrder = 5; root.add(m); }
  }
  return { id, root, slide: part('slide'), mag: part('mag'), handle: part('handle'), cover, fit, muzzle: new THREE.Vector3(...fit.muzzle), port: new THREE.Vector3(...fit.port), scope: id === 'sniper' };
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
  olive: mat(0x4a5140, 0.05, 0.85, 1),
  brass: mat(0xc8963c, 1, 0.3, 0.1),
};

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

const glassy = new THREE.MeshPhysicalMaterial({ color: 0x2f5a2a, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.72, clearcoat: 1 }), rag = new THREE.MeshStandardMaterial({ color: 0xb9ab8c, roughness: 1 }), paint = new THREE.MeshStandardMaterial({ color: 0x74808a, roughness: 0.45, metalness: 0.6 });
const turned = (pts: [number, number][], m: THREE.Material) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 32), m);
export function buildThrown(kind: Kind): THREE.Group {
  if (kind === 'frag') return buildFrag();
  const g = new THREE.Group();
  if (kind === 'fire') {
    g.add(turned([[0, -0.11], [0.034, -0.11], [0.037, -0.1], [0.037, 0.02], [0.03, 0.05], [0.015, 0.075], [0.0135, 0.125], [0.016, 0.128], [0.016, 0.136], [0.012, 0.136]], glassy));
    const cloth = turned([[0, 0.12], [0.011, 0.12], [0.014, 0.145], [0.02, 0.165], [0.012, 0.19], [0, 0.185]], rag); g.add(cloth);
    g.scale.setScalar(1.7);
  } else {
    g.add(turned([[0, -0.066], [0.022, -0.066], [0.024, -0.062], [0.024, -0.052], [0.02, -0.049], [0.02, 0.049], [0.024, 0.052], [0.024, 0.062], [0.022, 0.066], [0.011, 0.066], [0.011, 0.084], [0, 0.084]], paint));
    for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.002, 14), M.black); const a = ((i + (row % 2) / 2) / 6) * Math.PI * 2; h.position.set(Math.cos(a) * 0.0198, -0.034 + row * 0.022, Math.sin(a) * 0.0198); h.rotation.set(0, -a, Math.PI / 2, 'YXZ'); g.add(h); }
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.1, 0.003), M.steel); lever.position.set(0, 0.035, 0.027); lever.rotation.x = -0.05;
    const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0017, 8, 26), M.bright); pinRing.position.set(-0.024, 0.077, 0); g.add(lever, pinRing);
    g.scale.setScalar(2.1);
  }
  return g;
}
function buildFrag(): THREE.Group {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.034, 28, 20), M.olive);
  body.scale.y = 1.15;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.022, 18), M.steel); top.position.y = 0.045;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.062, 0.004), M.steel); lever.position.set(0, 0.028, 0.036); lever.rotation.x = -0.28;
  const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0018, 8, 24), M.bright); pinRing.position.set(-0.024, 0.05, 0);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.0335, 0.002, 8, 40), M.brass); band.rotation.x = Math.PI / 2; band.position.y = 0.014;
  g.add(body, top, lever, pinRing, band);
  g.scale.setScalar(2.4); // larger than life, so it can be seen in time
  return g;
}
