// The weapons are real modelled files, prepared by tools/prepare-guns.py: metres, pointing along -Z, origin at
// the trigger, with moving parts named slide, mag, handle and cover. Artists are credited in credits.ts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type ModId, type WeaponId } from './catalog';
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
export type DroneKind = 'walker' | 'fighter';
// Real modelled files, prepared by tools/prepare-drones.py. Where the eye is, for headshots.
const EYES: Record<DroneKind, V3> = { walker: [0.013, -0.07, 0.24], fighter: [0.01, 0, 0.16] };
const hulls = new Map<DroneKind, Promise<THREE.Object3D>>();
export function loadDrone(kind: DroneKind): Promise<THREE.Object3D> {
  let p = hulls.get(kind);
  if (!p) {
    p = loader.loadAsync(`./guns/${kind}.glb?v=2`).then(({ scene }) => { scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m) m.envMapIntensity = 1.3; }); return scene; });
    p.catch(() => hulls.delete(kind));
    hulls.set(kind, p);
  }
  return p;
}
/** Starts as a plain ball with a glowing eye if the model is still on its way. */
export function buildDrone(kind: DroneKind): THREE.Group {
  const g = new THREE.Group(), eye = new THREE.Object3D(), plain = new THREE.Group();
  eye.name = 'eye'; eye.position.set(...EYES[kind]); eye.userData.size = kind === 'walker' ? 0.1 : 0.08;
  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 20), M.black), lens = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), new THREE.MeshStandardMaterial({ color: 0x200400, emissive: 0xff3b12, emissiveIntensity: 3 }));
  lens.position.z = 0.18; plain.add(hull, lens); g.add(eye, plain);
  loadDrone(kind).then((s) => { g.remove(plain); g.add(s.clone()); }, () => {});
  return g;
}
export const caseMaterial = M.brass;

// Grenades are real modelled files too, prepared by tools/prepare-grenades.py. Drawn larger than life, so they can be seen in time.
const SIZE: Record<Kind, number> = { frag: 2.4, flash: 2.1, smoke: 2.1, fire: 1.7 };
const thrown = new Map<Kind, Promise<THREE.Object3D>>();
export function loadThrown(kind: Kind): Promise<THREE.Object3D> {
  let p = thrown.get(kind);
  if (!p && kind === 'smoke') thrown.set(kind, (p = Promise.resolve(smokeCan())));
  if (!p) {
    p = loader.loadAsync(`./guns/${kind}.glb?v=2`).then(({ scene }) => { scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m) m.envMapIntensity = 1.4; }); return scene; });
    p.catch(() => thrown.delete(kind));
    thrown.set(kind, p);
  }
  return p;
}
const tube = (r: number, l: number, m: THREE.Material, top = r, sides = 40) => new THREE.Mesh(new THREE.CylinderGeometry(top, r, l, sides), m);
const block = (x: number, y: number, z: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m);
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };
/** A smoke canister: painted can with a band and holes in the top, a fuze, a lever and a pin. Built here, in metres. */
function smokeCan(): THREE.Object3D {
  const g = new THREE.Group(), paint = mat(0x6f7d74, 0.25, 0.62, 0.5), band = mat(0xe8edf0, 0.1, 0.6, 0.3);
  g.add(tube(0.029, 0.112, paint), at(tube(0.0294, 0.014, band), 0, 0.02, 0), at(tube(0.0294, 0.005, band), 0, 0.002, 0));
  for (const y of [-0.056, 0.056]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0285, 0.0017, 10, 40), M.steel); rim.rotation.x = Math.PI / 2; g.add(at(rim, 0, y, 0)); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(at(tube(0.0032, 0.001, M.black, 0.0032, 14), Math.cos(a) * 0.019, 0.0566, Math.sin(a) * 0.019)); }
  g.add(at(tube(0.011, 0.02, M.steel, 0.009), 0, 0.066, 0), at(block(0.014, 0.012, 0.018, M.steel), 0, 0.08, 0));
  const lever = block(0.012, 0.085, 0.002, M.bright); lever.rotation.x = -0.12; g.add(at(lever, 0, 0.044, 0.033), at(block(0.012, 0.002, 0.03, M.bright), 0, 0.087, 0.014));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0011, 8, 32), M.bright); ring.rotation.y = 0.5; g.add(at(ring, -0.02, 0.074, 0.004)); return g;
}

// ---- Attachments. Built here in metres, pointing along -Z like the guns, with the origin where they meet the gun.
const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0, envMapIntensity: 0.35, depthWrite: false, side: THREE.DoubleSide });
const LONG = 0.135; // of the silencer
export function buildMod(x: ModId): THREE.Group {
  const g = new THREE.Group(); g.name = `mod:${x}`;
  if (x === 'dot') {
    // A rounded hood around the glass, on a clamp with two bolts, with buttons and a small lamp housing behind.
    const round = (w: number, h: number, r: number, path: THREE.Path) => { const x = w / 2, y = h / 2; path.moveTo(-x + r, -y); path.lineTo(x - r, -y); path.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false); path.lineTo(x, y - r); path.absarc(x - r, y - r, r, 0, Math.PI / 2, false); path.lineTo(-x + r, y); path.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); path.lineTo(-x, -y + r); path.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return path; };
    const rim = round(0.0315, 0.0285, 0.008, new THREE.Shape()) as THREE.Shape; rim.holes.push(round(0.0262, 0.0232, 0.006, new THREE.Path()));
    const hood = new THREE.Mesh(new THREE.ExtrudeGeometry(rim, { depth: 0.02, bevelEnabled: true, bevelSize: 0.0007, bevelThickness: 0.0009, bevelSegments: 3, curveSegments: 12 }), M.black);
    const base = new THREE.Mesh(new THREE.ExtrudeGeometry(round(0.026, 0.05, 0.004, new THREE.Shape()) as THREE.Shape, { depth: 0.005, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.001, bevelSegments: 3 }), M.black); base.rotation.x = -Math.PI / 2;
    g.add(at(hood, 0, 0.0195, -0.019), at(base, 0, 0.001, 0), at(block(0.0255, 0.0226, 0.0006, glass), 0, 0.0195, -0.014), at(block(0.012, 0.004, 0.012, M.black), 0, 0.0085, 0.014), at(tube(0.0016, 0.0008, M.steel, 0.0016, 16), -0.004, 0.0108, 0.014), at(tube(0.0016, 0.0008, M.steel, 0.0016, 16), 0.004, 0.0108, 0.014));
    for (const z of [-0.012, 0.014]) { const bolt = tube(0.0028, 0.003, M.steel, 0.0028, 6); bolt.rotation.z = Math.PI / 2; g.add(at(bolt, 0.0148, 0.0035, z)); }
    const knob = tube(0.005, 0.005, M.steel, 0.005, 20); knob.rotation.z = Math.PI / 2; g.add(at(knob, 0.0185, 0.0195, -0.009));
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.0008, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff2414, toneMapped: false })); spot.name = 'reticle'; spot.visible = false; spot.renderOrder = 5; const halo = new THREE.Mesh(new THREE.CircleGeometry(0.0018, 24), new THREE.MeshBasicMaterial({ color: 0xff2414, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false })); spot.add(halo); g.add(at(spot, 0, 0.0195, -0.0125));
  } else if (x === 'quiet') {
    const lay = (o: THREE.Mesh, z: number) => { o.rotation.x = Math.PI / 2; g.add(at(o, 0, 0, z)); };
    lay(tube(0.0165, LONG - 0.012, M.black), -LONG / 2 - 0.004); lay(tube(0.0135, 0.012, M.steel), -0.004); lay(tube(0.0148, 0.003, M.steel), -LONG); lay(tube(0.005, 0.0012, mat(0x050505, 0, 1), 0.005, 24), -LONG - 0.0018);
    for (let i = 0; i < 5; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.0009, 8, 40), M.steel); g.add(at(ring, 0, 0, -0.03 - i * 0.008)); }
  } else if (x === 'grip') {
    const hold = tube(0.0135, 0.07, M.black, 0.0165, 28); hold.rotation.x = -0.14; g.add(at(block(0.024, 0.01, 0.05, M.black), 0, -0.004, 0), at(hold, 0, -0.042, 0.004), at(tube(0.0155, 0.005, M.steel, 0.0135, 28), 0, -0.078, 0.009));
    for (let i = 0; i < 5; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0158 - i * 0.0004, 0.0012, 8, 28), M.black); rib.rotation.x = Math.PI / 2 - 0.14; g.add(at(rib, 0, -0.022 - i * 0.01, 0.0015 + i * 0.0014)); }
  } else if (x === 'laser') {
    g.add(at(block(0.022, 0.018, 0.048, M.black), 0, -0.01, 0), at(block(0.014, 0.004, 0.03, M.steel), 0, -0.0205, 0.002)); const nose = tube(0.0062, 0.006, M.steel, 0.0062, 24); nose.rotation.x = Math.PI / 2; g.add(at(nose, 0, -0.01, -0.026));
    const eye = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 20), new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false })); eye.rotation.y = Math.PI; eye.name = 'eye'; g.add(at(eye, 0, -0.01, -0.0295));
  }
  return g;
}
/** What is fitted to a gun: the parts, the new line of sight, the new end of the barrel, the laser's eye. */
export interface Kit { key: string; group: THREE.Group; sight: number | null; muzzle: THREE.Vector3; eye: THREE.Object3D | null; dot: THREE.Object3D | null; quiet: boolean; big: number }
const SEAT: Record<WeaponId, { dot: number; under: number }> = { pistol: { dot: 0.022, under: -0.06 }, smg: { dot: -0.08, under: -0.2 }, rifle: { dot: -0.09, under: -0.235 }, shotgun: { dot: -0.07, under: -0.36 }, sniper: { dot: 0, under: -0.3 }, lmg: { dot: -0.1, under: -0.33 } };
const seats = new Map<string, number>();
/** How high the gun's top (or low its underside) is at a point along it, felt out with a ray. */
function edgeAt(g: Gun, z: number, top: boolean): number {
  const key = `${g.id}${z}${top}`, had = seats.get(key); if (had !== undefined) return had;
  g.root.updateWorldMatrix(true, true); const body = g.root.children[0], hits: number[] = [];
  for (const dz of [-0.018, 0, 0.018]) { const from = g.root.localToWorld(new THREE.Vector3(0, top ? 0.6 : -0.6, z + dz)), way = new THREE.Vector3(0, top ? -1 : 1, 0).transformDirection(g.root.matrixWorld), h = new THREE.Raycaster(from, way, 0, 2).intersectObject(body, true).find((x) => (x.object as THREE.Mesh).isMesh); if (h) hits.push(g.root.worldToLocal(h.point).y); }
  const y = hits.length ? (top ? Math.max(...hits) : Math.min(...hits)) : top ? g.fit.sight - 0.02 : 0; seats.set(key, y); return y;
}
export function buildKit(g: Gun, on: readonly ModId[]): Kit {
  const group = new THREE.Group(), seat = SEAT[g.id], k: Kit = { key: on.join(), group, sight: null, muzzle: g.muzzle.clone(), eye: null, dot: null, quiet: on.includes('quiet'), big: on.includes('big') ? 1.32 : 1 }; group.name = 'kit';
  for (const x of on) {
    if (x === 'big') continue; const o = buildMod(x); group.add(o);
    if (x === 'dot') { // sits high enough to see over the iron sights, on a block if it has to
      const top = edgeAt(g, seat.dot, true), base = Math.max(top, g.fit.sight - 0.0135); if (base - top > 0.001) group.add(at(block(0.018, base - top + 0.004, 0.044, M.black), 0, (base + top) / 2 - 0.002, seat.dot));
      o.position.set(0, base, seat.dot); k.sight = base + 0.0195; k.dot = o.getObjectByName('reticle')!;
    } else if (x === 'quiet') { o.position.copy(g.muzzle); if (g.id === 'pistol') o.scale.setScalar(0.88); k.muzzle.z -= LONG * o.scale.x; }
    else { o.position.set(0, edgeAt(g, seat.under, false), seat.under); if (x === 'laser') k.eye = o.getObjectByName('eye')!; }
  }
  return k;
}
/** Starts as a plain shape if the model is still on its way. */
export function buildThrown(kind: Kind): THREE.Group {
  const g = new THREE.Group(), plain = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, kind === 'frag' ? 0.02 : 0.08, 8, 20), kind === 'flash' ? M.steel : M.olive);
  g.add(plain); g.scale.setScalar(SIZE[kind]);
  loadThrown(kind).then((s) => { g.remove(plain); g.add(s.clone()); }, () => {});
  return g;
}
