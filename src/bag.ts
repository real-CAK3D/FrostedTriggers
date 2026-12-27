// What the bag, ammo pouch and belt look like. The pictures are taken from the real models once, when a match loads.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { fitsOn, MOD_ORDER, MODS, type ModId, tuned, BANDAGE, PART_ORDER, PARTS, type PartId, type WeaponId, WEAPON_ORDER, WEAPONS } from './catalog';
import { BELT, KINDS, THROW, THROWN, type Kind } from './field';
import { buildMod, loadThrown, type Gun } from './guns3d';
import { canMake, type Player } from './rules';

type Pic = Kind | PartId | WeaponId | 'bandage' | `gun:${WeaponId}` | `mod:${ModId}`;
const pics: Partial<Record<Pic, string>> = {};

function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** A roll of gauze with its loose end hanging. */
function bandage() {
  const weave = drawn(256, 256, (g) => {
    g.fillStyle = '#e9e2d0'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 4) { g.fillStyle = `rgba(120,104,74,${0.1 + Math.random() * 0.16})`; g.fillRect(i, 0, 1.4, 256); g.fillRect(0, i, 256, 1.4); }
  });
  const end = drawn(256, 256, (g) => {
    g.fillStyle = '#ddd4bf'; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(104,88,60,.6)'; g.lineWidth = 2.2; g.beginPath();
    for (let a = 0; a < 90; a += 0.1) { const r = 12 + a * 1.27; g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); } g.stroke();
    g.fillStyle = '#6d5f45'; g.beginPath(); g.arc(128, 128, 11, 0, 7); g.fill();
  });
  const m = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 1, bumpMap: map, bumpScale: 0.6 });
  const g = new THREE.Group(), roll = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 64), [m(weave), m(end), m(end)]);
  const strip = new THREE.PlaneGeometry(0.069, 0.075, 1, 24), p = strip.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = (0.0375 - p.getY(i)) / 0.075; p.setXYZ(i, p.getX(i), -k * 0.062, 0.0305 + Math.sin(k * 4) * 0.007 + k * 0.012); }
  strip.computeVertexNormals();
  const loose = new THREE.Mesh(strip, m(weave)); (loose.material as THREE.Material).side = THREE.DoubleSide;
  roll.rotation.z = Math.PI / 2; g.add(roll, loose); return g;
}
/** A flat metal can with a squeeze spout. */
function fluid() {
  const label = drawn(512, 640, (g) => {
    const metal = g.createLinearGradient(0, 0, 512, 0); metal.addColorStop(0, '#a8281a'); metal.addColorStop(0.5, '#d8452c'); metal.addColorStop(1, '#a8281a'); g.fillStyle = metal; g.fillRect(0, 0, 512, 640);
    g.fillStyle = '#f2e6c8'; g.fillRect(0, 210, 512, 210); g.fillStyle = '#1f1a16'; g.textAlign = 'center'; g.font = '700 104px "Barlow Condensed", sans-serif'; g.fillText('LIGHTER', 256, 306); g.fillText('FLUID', 256, 396);
    g.fillStyle = '#ffc23c'; g.beginPath(); g.moveTo(256, 60); g.bezierCurveTo(330, 120, 310, 190, 256, 190); g.bezierCurveTo(196, 190, 200, 130, 256, 60); g.fill();
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(230,225,215,${Math.random() * 0.35})`; const x = Math.random() * 512, y = Math.random() * 640; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 26 - 13, y + Math.random() * 26 - 13); g.stroke(); }
  });
  const outline = new THREE.Shape(), w = 0.031, d = 0.014, r = 0.0125;
  outline.moveTo(-w + r, -d); outline.lineTo(w - r, -d); outline.absarc(w - r, -d + r, r, -Math.PI / 2, 0, false); outline.lineTo(w, d - r); outline.absarc(w - r, d - r, r, 0, Math.PI / 2, false); outline.lineTo(-w + r, d); outline.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false); outline.lineTo(-w, -d + r); outline.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 1, roughness: 0.32 }), body = new THREE.ExtrudeGeometry(outline, { depth: 0.09, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 3, curveSegments: 16 });
  body.rotateX(-Math.PI / 2);
  const p = body.attributes.position, uv = body.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w) / (2 * w), p.getY(i) / 0.09);
  const g = new THREE.Group(); g.add(new THREE.Mesh(body, new THREE.MeshStandardMaterial({ map: label, metalness: 0.35, roughness: 0.38 })));
  for (const y of [0, 0.09]) { const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.003, bevelSize: 0.0016, bevelThickness: 0.001, curveSegments: 16 }), steel); rim.rotation.x = -Math.PI / 2; rim.position.y = y - 0.001; g.add(rim); }
  const spout = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.094], [0.009, 0.094], [0.009, 0.1], [0.0065, 0.102], [0.0055, 0.112], [0.003, 0.119], [0, 0.119]].map(([x, y]) => new THREE.Vector2(x, y)), 28), new THREE.MeshStandardMaterial({ color: 0xc8301c, roughness: 0.4 })); g.add(spout);
  return g;
}

/** Photographs everything that goes in the bag. Safe to call again: it only takes what is missing. */
export async function takePictures(gun: (id: WeaponId) => Promise<Gun>) {
  const todo: [Pic, () => Promise<THREE.Object3D | null>, number][] = [
    ...MOD_ORDER.map((x): [Pic, () => Promise<THREE.Object3D | null>, number] => [`mod:${x}`, async () => { if (x !== 'big') return buildMod(x); const o = (await gun('rifle')).mag?.clone() ?? null; if (o) o.scale.y = 1.32; return o; }, x === 'laser' ? 2.5 : x === 'quiet' || x === 'big' ? 1.1 : 0.7]),
    ...KINDS.map((k): [Pic, () => Promise<THREE.Object3D>, number] => [k, async () => (await loadThrown(k)).clone(), 0.7]),
    ['bottle', async () => (await loadThrown('fire')).getObjectByName('bottle')?.clone() ?? null, 0.5],
    ['rag', async () => (await loadThrown('fire')).getObjectByName('rag')?.clone() ?? null, 1.2],
    ['bandage', async () => bandage(), 0.55], ['fluid', async () => fluid(), 0.45],
    ...WEAPON_ORDER.map((w): [Pic, () => Promise<THREE.Object3D | null>, number] => [w, async () => (await gun(w)).mag?.clone() ?? null, 1.1]),
    ...WEAPON_ORDER.map((w): [Pic, () => Promise<THREE.Object3D | null>, number] => [`gun:${w}`, async () => { const o = (await gun(w)).root.clone(true); o.traverse((x) => { if (x.name === 'reticle') x.visible = false; }); o.scale.setScalar(1); o.rotation.set(0, 0, 0); return o; }, 1.35]),
  ];
  const want = todo.filter(([k]) => !pics[k]);
  if (!want.length) return;
  await document.fonts.load('700 104px "Barlow Condensed"').catch(() => {});
  const got = await Promise.all(want.map(async ([k, make, turn]) => { try { return { k, turn, o: await make() }; } catch { return { k, turn, o: null }; } }));
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), pm = new THREE.PMREMGenerator(r), room = new RoomEnvironment(), env = pm.fromScene(room, 0.03);
  r.setSize(192, 192, false); r.debug.checkShaderErrors = false; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.25;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10), box = new THREE.Box3(), mid = new THREE.Vector3(), size = new THREE.Vector3();
  for (const { k, turn, o } of got) {
    if (!o) continue;
    const scene = new THREE.Scene(), g = new THREE.Group(), lamp = new THREE.DirectionalLight(0xfff2e0, 2.2);
    scene.environment = env.texture; lamp.position.set(-1, 1.6, 1.4); scene.add(lamp, g);
    o.visible = true; o.position.set(0, 0, 0); g.add(o); g.rotation.set(0.28, turn, 0, 'XYZ'); g.updateMatrixWorld(true);
    box.setFromObject(g, true).getCenter(mid); box.getSize(size);
    const half = Math.max(size.x, size.y) * 0.53;
    cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.updateProjectionMatrix(); cam.position.set(mid.x, mid.y, mid.z + 2);
    await r.compileAsync(scene, cam).catch(() => {}); await new Promise((f) => setTimeout(f, 30)); // the game is already running: one picture at a time, and never wait on the graphics chip
    r.render(scene, cam); pics[k] = r.domElement.toDataURL('image/webp', 0.9);
  }
  env.dispose(); pm.dispose(); room.dispose(); r.dispose(); r.forceContextLoss();
}

const SHAPES: Record<string, string> = {
  armor: '<path d="M7 3 9 6h6l2-3 3 2-1 6 1 9-4 1H8l-4-1 1-9-1-6Z"/><path d="M8 11h8M8 15h8" class="cut"/>',
  power: '<path d="M13 2 5 13h5l-1 9 9-12h-6Z"/>',
};
export const pictureOf = (item: string) => { const [kind, id] = item.split(':'); return pics[(kind === 'gun' || kind === 'mod' ? item : kind === 'ammo' || kind === 'throw' || kind === 'part' ? id : kind) as Pic]; };
/** A picture for anything that can be in a crate. */
export function picOf(item: string): string {
  const [kind] = item.split(':'), src = pictureOf(item);
  return src ? `<img src="${src}" alt="">` : `<svg viewBox="0 0 24 24" aria-hidden="true">${SHAPES[kind] ?? SHAPES.power}</svg>`;
}
const thing = (pic: Pic, name: string, info: string, act: string | null, on = false, count = 0) => {
  const inside = `${pics[pic] ? `<img src="${pics[pic]}" alt="">` : ''}${count > 1 ? `<i>${count}</i>` : ''}<b>${name}</b><small>${info}</small>`;
  return act === null ? `<div class="gear none">${inside}</div>` : `<button class="gear${on ? ' on' : ''}" data-act="${act}">${inside}</button>`;
};
const empty = (name: string) => `<div class="gear gone"><b>${name}</b><small>None left</small></div>`;

/** The changing parts of the open bag. `ready` is what you already have in your hand. */
export function bagParts(p: Player, ready: Kind | null) {
  const grab = (k: Kind, n = 1) => thing(k, THROWN[k].short, ready === k ? 'In hand. Tap to put back' : 'Tap to grab', `grab:${k}`, ready === k, n);
  const belt = BELT.flatMap((k) => Array.from({ length: p.throws[k] }, () => k));
  const onlyOne = belt.length === 2 && belt[0] === belt[1];
  const loops = belt.map((k, i) => (onlyOne && i ? thing(k, THROWN[k].short, 'Tap to grab', `grab:${k}`) : grab(k)));
  while (loops.length < THROW.belt) loops.push('<div class="gear gone"><b>Empty loop</b><small>Shop sells more</small></div>');
  const can = canMake(p);
  return {
    ammo: WEAPON_ORDER.filter((w) => p.guns[w]).map((w) => { const g = p.guns[w]!; return g.reserve > 0 ? thing(w, WEAPONS[w].name, `${g.reserve} spare${g.mag < tuned(w, g.on).mag ? '. Tap to reload' : ''}`, `load:${w}`, p.held === w) : empty(WEAPONS[w].name); }).join(''),
    belt: loops.join(''),
    kit: (p.guns[p.held]?.on ?? []).map((x) => thing(`mod:${x}`, MODS[x].name, 'Fitted. Tap to take off', `unfit:${x}`, true)).join('') + p.mods.map((x) => (fitsOn(x, p.held) ? thing(`mod:${x}`, MODS[x].name, 'Tap to fit', `fit:${x}`) : thing(`mod:${x}`, MODS[x].name, 'Does not fit this gun', null))).join(''),
    roll: (p.bandages ? thing('bandage', BANDAGE.name, p.bleed ? 'Tap to stop bleeding' : 'For when you bleed', p.bleed ? 'dress' : null, p.bleed > 0, p.bandages) : empty(BANDAGE.name))
      + PART_ORDER.map((k) => (p.parts[k] ? thing(k, PARTS[k].name, 'For a molotov', null, false, p.parts[k]) : empty(PARTS[k].name))).join('')
      + (p.throws.fire ? grab('fire', p.throws.fire) : ''),
    make: `<button data-act="make" ${can && !p.busyUntil ? '' : 'disabled'}>${p.busyUntil && p.busy === 'make' ? 'Making a molotov' : p.throws.fire >= THROW.made ? 'Molotovs full' : can ? 'Make a molotov' : `Needs ${PART_ORDER.filter((k) => !p.parts[k]).map((k) => PARTS[k].name.toLowerCase()).join(' and ')}`}</button>`,
  };
}
