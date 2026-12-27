// Crates and their parachutes, built here: planks with iron corners on the ground, painted steel from the air.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const CRATE = { w: 0.86, h: 0.42, d: 0.48 };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, colour = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); if (colour) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function planks(rows: number, bump: boolean) {
  return paint(1024, 512, (g) => {
    const high = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const tone = rnd(-14, 14); g.fillStyle = bump ? '#9a9a9a' : `rgb(${132 + tone},${98 + tone},${62 + tone * 0.8})`; g.fillRect(0, r * high, 1024, high);
      for (let i = 0; i < 130; i++) { const y = r * high + rnd(4, high - 4), dark = Math.random() < 0.6; g.strokeStyle = bump ? `rgba(${dark ? 40 : 210},${dark ? 40 : 210},${dark ? 40 : 210},.16)` : dark ? `rgba(58,36,16,${rnd(0.06, 0.3)})` : `rgba(214,176,124,${rnd(0.05, 0.2)})`; g.lineWidth = rnd(0.6, 2.4); const x = rnd(-200, 900), l = rnd(120, 700); g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + l * 0.3, y + rnd(-5, 5), x + l * 0.7, y + rnd(-5, 5), x + l, y + rnd(-3, 3)); g.stroke(); }
      for (let i = 0; i < 2; i++) { const x = rnd(60, 960), y = r * high + rnd(18, high - 18); for (let k = 7; k > 0; k--) { g.strokeStyle = bump ? `rgba(60,60,60,.3)` : `rgba(52,30,12,${0.16 + (7 - k) * 0.05})`; g.lineWidth = 1.6; g.beginPath(); g.ellipse(x, y, k * 3.2, k * 1.7, 0, 0, 7); g.stroke(); } }
      g.fillStyle = bump ? '#050505' : 'rgba(18,10,4,.92)'; g.fillRect(0, r * high - 3, 1024, 6);
      for (const x of [26, 998]) for (const y of [0.28, 0.72]) { g.fillStyle = bump ? '#eee' : '#4a4744'; g.beginPath(); g.arc(x, (r + y) * high, 6, 0, 7); g.fill(); }
    }
  }, !bump);
}
function steel(text: string) {
  return paint(1024, 512, (g) => {
    g.fillStyle = '#4d5438'; g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '30,34,20' : '120,126,94'},${rnd(0.02, 0.09)})`; g.beginPath(); g.ellipse(rnd(0, 1024), rnd(0, 512), rnd(10, 120), rnd(6, 50), rnd(0, 3), 0, 7); g.fill(); }
    if (text) { g.fillStyle = 'rgba(232,226,196,.86)'; g.font = '700 118px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(text, 512, 300); g.font = '600 46px "Barlow Condensed", sans-serif'; g.fillText('HANDLE WITH CARE   48 KG', 512, 366); g.fillStyle = 'rgba(255,106,19,.9)'; g.fillRect(0, 432, 1024, 34); }
    for (let i = 0; i < 150; i++) { const edge = Math.random() < 0.6, x = rnd(0, 1024), y = edge ? (Math.random() < 0.5 ? rnd(0, 26) : rnd(486, 512)) : rnd(0, 512), l = rnd(4, edge ? 60 : 26); g.strokeStyle = `rgba(${Math.random() < 0.6 ? '188,190,184' : '122,72,40'},${rnd(0.15, 0.6)})`; g.lineWidth = rnd(0.6, 3); g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + rnd(-7, 7)); g.stroke(); }
  });
}
type Look = { side: THREE.Material; lid: THREE.Material; trim: THREE.Material; inside: THREE.Material };
const looks = new Map<boolean, Look>();
function look(drop: boolean): Look {
  let l = looks.get(drop); if (l) return l;
  const iron = new THREE.MeshStandardMaterial({ color: drop ? 0x33382a : 0x4b4a48, metalness: 0.85, roughness: 0.5 });
  if (drop) l = { side: new THREE.MeshStandardMaterial({ map: steel('SUPPLY'), metalness: 0.45, roughness: 0.55 }), lid: new THREE.MeshStandardMaterial({ map: steel(''), metalness: 0.45, roughness: 0.55 }), trim: iron, inside: new THREE.MeshStandardMaterial({ color: 0x20231a, roughness: 0.95, side: THREE.DoubleSide }) };
  else { const wood = new THREE.MeshStandardMaterial({ map: planks(3, false), bumpMap: planks(3, true), bumpScale: 2.2, roughness: 0.85 }), top = new THREE.MeshStandardMaterial({ map: planks(4, false), bumpMap: planks(4, true), bumpScale: 2.2, roughness: 0.85 }); l = { side: wood, lid: top, trim: iron, inside: new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 1, side: THREE.DoubleSide }) }; }
  looks.set(drop, l); return l;
}
export interface Box { obj: THREE.Group; lid: THREE.Group; glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; goods: THREE.Group; chute: THREE.Group | null; open: number; smoke: number }
export function buildCrate(drop: boolean): Box {
  const { w, h, d } = CRATE, m = look(drop), obj = new THREE.Group(), body = h * 0.74, t = 0.028, add = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = obj) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); to.add(o); return o; };
  const long = new RoundedBoxGeometry(w, body, t, 2, 0.006), short = new RoundedBoxGeometry(d, body, t, 2, 0.006);
  add(long, m.side, 0, body / 2, d / 2); add(long, m.side, 0, body / 2, -d / 2); for (const s of [-1, 1]) add(short, m.side, (s * w) / 2, body / 2, 0).rotation.y = Math.PI / 2;
  add(new THREE.PlaneGeometry(w, d), m.inside, 0, 0.02, 0).rotation.x = -Math.PI / 2;
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(new RoundedBoxGeometry(0.06, body + 0.01, 0.06, 2, 0.008), m.trim, x * (w / 2 - 0.006), body / 2, z * (d / 2 - 0.006));
  for (const y of drop ? [0.02, body - 0.02] : [0.03]) for (const z of [-1, 1]) add(new RoundedBoxGeometry(w, 0.035, 0.012, 2, 0.004), m.trim, 0, y, z * (d / 2 + t / 2));
  for (const s of [-1, 1]) { const grip = add(new THREE.TorusGeometry(0.055, 0.009, 10, 24, Math.PI), m.trim, s * (w / 2 + 0.03), body * 0.6, 0); grip.rotation.set(Math.PI, Math.PI / 2, 0); }
  const lid = new THREE.Group(); lid.position.set(0, body, -d / 2); obj.add(lid);
  add(new RoundedBoxGeometry(w + 0.03, h * 0.2, d + 0.04, 3, 0.012), m.lid, 0, h * 0.1, d / 2, lid);
  for (const x of [-0.3, 0.3]) { add(new RoundedBoxGeometry(0.05, h * 0.2 + 0.012, d + 0.052, 2, 0.006), m.trim, x * w, h * 0.1, d / 2, lid); add(new RoundedBoxGeometry(0.045, 0.085, 0.02, 2, 0.005), m.trim, x * w, 0, d + 0.028, lid); }
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.3, 1.5, 32, 1, true).translate(0, 0.75, 0), new THREE.MeshBasicMaterial({ color: 0xffb25e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, vertexColors: true, toneMapped: false }));
  const p = glow.geometry.attributes.position, c = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) c.set([1, 1, 1, 1 - p.getY(i) / 1.5], i * 4); glow.geometry.setAttribute('color', new THREE.BufferAttribute(c, 4));
  glow.position.y = body * 0.7; glow.scale.z = d / w; obj.add(glow);
  const goods = new THREE.Group(); goods.position.y = body * 0.72; obj.add(goods);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.7, d * 2.1), new THREE.MeshBasicMaterial({ map: shadow(), transparent: true, opacity: 0.6, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = 0.004; shade.name = 'shade'; obj.add(shade);
  let chute: THREE.Group | null = null;
  if (drop) {
    chute = new THREE.Group(); const cloth = new THREE.SphereGeometry(1.5, 40, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), q = cloth.attributes.position, tint = new Float32Array(q.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i); const a = Math.atan2(v.z, v.x), puff = 1 + Math.abs(Math.sin(a * 5)) * 0.05 * (1.5 - v.y); q.setXYZ(i, v.x * puff, v.y * 0.8, v.z * puff); const on = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 10 + 0.001) % 2; tint.set(on ? [0.93, 0.95, 0.96] : [1, 0.32, 0.06], i * 3); }
    cloth.setAttribute('color', new THREE.BufferAttribute(tint, 3)); cloth.computeVertexNormals();
    const top = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })); top.position.y = 1.7; chute.add(top);
    const pts: number[] = []; for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; pts.push(Math.cos(a) * 1.44, 2.02, Math.sin(a) * 1.44, Math.sign(Math.cos(a)) * w * 0.45, h, Math.sign(Math.sin(a)) * d * 0.45); }
    chute.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: 0xdcd8c8 }))); obj.add(chute);
  }
  return { obj, lid, glow, goods, chute, open: 0, smoke: 0 };
}
let soft: THREE.Texture | null = null;
const shadow = () => (soft ??= paint(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 8, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(0.55, 'rgba(0,0,0,.5)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }));
export function dropCrate(b: Box) { b.obj.removeFromParent(); b.obj.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && !b.goods.getObjectById(o.id)) m.geometry.dispose(); }); b.glow.material.dispose(); }
