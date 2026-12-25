/* The machines: SCRAP ROBOT (small fry), MID-BOSS ROBOT (four-legged gun walker) and BOSS ROBOT (the war machine), built from their reference sheets.
   Every model faces +Z and stands on y = 0, so all the leg solving is done in the model's own space.  fps.js runs their minds; this file builds and poses them. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const P = Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, ease = x => x * x * (3 - 2 * x);
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

/* ---------------- surfaces, painted once ---------------- */
function paint(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function blotch(x, S, n, rgb, r0, r1, a) {
  for (let i = 0; i < n; i++) {
    const cx = rnd() * S, cy = rnd() * S, r = r0 + rnd() * (r1 - r0);
    for (let k = 0; k < 14; k++) { x.fillStyle = `rgba(${rgb},${a * (0.35 + rnd() * 0.65)})`; x.beginPath(); x.arc(cx + (rnd() - 0.5) * r * 2.2, cy + (rnd() - 0.5) * r * 2.2, r * (0.15 + rnd() * 0.6), 0, P * 2); x.fill(); }
  }
}
function wornMetal(base, { rust = 1, stripes = false, label = '', panels = true } = {}) {
  return paint(256, (x, S) => {
    x.fillStyle = base; x.fillRect(0, 0, S, S);
    blotch(x, S, 40, '0,0,0', 6, 26, 0.3); blotch(x, S, 22, '255,240,220', 4, 16, 0.05);
    if (stripes) { x.save(); x.fillStyle = '#b8901f'; x.fillRect(0, S * 0.34, S, S * 0.32); x.beginPath(); x.rect(0, S * 0.34, S, S * 0.32); x.clip(); x.fillStyle = '#17150f'; for (let i = -S; i < S * 2; i += 46) { x.beginPath(); x.moveTo(i, S * 0.66); x.lineTo(i + 24, S * 0.66); x.lineTo(i + 66, S * 0.34); x.lineTo(i + 42, S * 0.34); x.fill(); } x.restore(); }
    blotch(x, S, Math.round(26 * rust), '112,58,26', 3, 17, 0.55); blotch(x, S, Math.round(14 * rust), '60,26,12', 2, 12, 0.7);
    for (let i = 0; i < 130; i++) { const a = rnd() * S, b = rnd() * S; x.strokeStyle = `rgba(200,196,188,${0.05 + rnd() * 0.3})`; x.lineWidth = rnd() < 0.9 ? 0.7 : 1.6; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (rnd() - 0.5) * 26, b + (rnd() - 0.5) * 8); x.stroke(); }
    if (panels) {
      x.strokeStyle = 'rgba(0,0,0,0.75)'; x.lineWidth = 3; x.strokeRect(10, 10, S - 20, S - 20); x.beginPath(); x.moveTo(10, S * 0.74); x.lineTo(S - 10, S * 0.74); x.stroke();
      for (let i = 0; i < 8; i++) for (const [a, b] of [[22 + i * 30, 22], [22 + i * 30, S - 22]]) { x.fillStyle = 'rgba(0,0,0,0.7)'; x.beginPath(); x.arc(a + 1, b + 1, 4.5, 0, P * 2); x.fill(); x.fillStyle = 'rgba(168,160,148,0.75)'; x.beginPath(); x.arc(a, b, 3, 0, P * 2); x.fill(); }
    }
    if (label) { x.fillStyle = 'rgba(214,206,190,0.82)'; x.font = 'bold 76px Impact, "Arial Narrow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, S / 2, S * 0.48); blotch(x, S, 10, '40,30,22', 2, 7, 0.6); }
  });
}
function meat() {
  return paint(256, (x, S) => {
    x.fillStyle = '#4a0d10'; x.fillRect(0, 0, S, S); blotch(x, S, 40, '20,0,4', 8, 24, 0.5);
    for (let i = 0; i < 110; i++) { let a = rnd() * S, b = rnd() * S; x.strokeStyle = rnd() < 0.3 ? 'rgba(178,88,74,0.65)' : rnd() < 0.5 ? 'rgba(128,24,28,0.8)' : 'rgba(22,0,6,0.8)'; x.lineWidth = 1 + rnd() * 4; x.beginPath(); x.moveTo(a, b); for (let k = 0; k < 5; k++) { a += (rnd() - 0.5) * 16; b += 10 + rnd() * 14; x.lineTo(a, b); } x.stroke(); }
  });
}
function rag() {
  const t = paint(256, (x, S) => {
    x.clearRect(0, 0, S, S);
    x.fillStyle = '#4c0e0e'; x.beginPath(); x.moveTo(44, 0); x.lineTo(212, 0);
    for (let i = 0; i <= 10; i++) x.lineTo(212 - i * 17, S * (i % 2 ? 0.98 - rnd() * 0.1 : 0.68 + rnd() * 0.16));
    x.fill();
    x.globalCompositeOperation = 'source-atop'; blotch(x, S, 34, '12,2,2', 6, 22, 0.6); blotch(x, S, 16, '120,48,32', 3, 12, 0.5);
    for (let i = 0; i < 60; i++) { x.strokeStyle = 'rgba(0,0,0,0.45)'; x.lineWidth = 1 + rnd() * 2; const a = rnd() * S; x.beginPath(); x.moveTo(a, 0); x.lineTo(a + (rnd() - 0.5) * 20, S); x.stroke(); }
    x.strokeStyle = 'rgba(176,120,92,0.5)'; x.lineWidth = 5; x.beginPath(); x.moveTo(128, 44); x.lineTo(156, 84); x.lineTo(128, 124); x.lineTo(100, 84); x.closePath(); x.moveTo(128, 124); x.lineTo(128, 172); x.stroke();
    x.globalCompositeOperation = 'destination-out'; blotch(x, S, 12, '0,0,0', 3, 9, 1);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

let M = null;   // materials are made on first use: the canvas textures are only painted on decks that need them
function mats() {
  if (M) return M;
  const metal = (map, o = {}) => new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.4, roughness: 0.55, metalness: 0.55, ...o });
  const flat = (color, o) => new THREE.MeshStandardMaterial({ color, ...o });
  const flesh = meat();
  M = {
    armor: metal(wornMetal('#5c5e60')), dark: metal(wornMetal('#34363a', { rust: 0.6, panels: false })), stripe: metal(wornMetal('#4a4c4e', { stripes: true, panels: false })), num: metal(wornMetal('#4a4c4e', { label: '07', panels: false })),
    red: metal(wornMetal('#572320')), redNum: metal(wornMetal('#572320', { label: '07', panels: false })), rust: metal(wornMetal('#4e3226', { rust: 1.8, panels: false }), { roughness: 0.72 }),
    hide: metal(wornMetal('#4c4240', { rust: 1.1, panels: false }), { roughness: 0.42, bumpScale: 2 }),
    steel: flat(0x6e7074, { roughness: 0.34, metalness: 0.9 }), chrome: flat(0xb8bcc2, { roughness: 0.18, metalness: 1 }), cable: flat(0x17181a, { roughness: 0.5, metalness: 0.35 }), brass: flat(0x8a6a2a, { roughness: 0.35, metalness: 0.9 }),
    hole: flat(0x030303, { roughness: 1 }),
    eye: flat(0x1a0000, { emissive: 0xff0302, emissiveIntensity: 1.15, roughness: 0.2 }),
    flesh: new THREE.MeshStandardMaterial({ map: flesh, bumpMap: flesh, bumpScale: 4, roughness: 0.38, metalness: 0.05, emissive: 0x140203 }),
    wet: new THREE.MeshStandardMaterial({ color: 0xc06058, map: flesh, bumpMap: flesh, bumpScale: 3, roughness: 0.3, metalness: 0.08, emissive: 0x100102 }),
    tooth: flat(0xb8a488, { roughness: 0.35 }), claw: flat(0x4a382a, { roughness: 0.3, metalness: 0.3 }),
    saw: metal(wornMetal('#62646a', { rust: 0.8, panels: false }), { roughness: 0.38, metalness: 0.8 }),
    rag: new THREE.MeshStandardMaterial({ map: rag(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.75 }),
  };
  return M;
}

/* ---------------- parts ---------------- */
function add(p, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; p.add(m); return m; }
function grp(p, x = 0, y = 0, z = 0, name) { const g = new THREE.Group(); g.position.set(x, y, z); if (name) g.name = name; if (p) p.add(g); return g; }
const bx = (p, w, h, d, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => add(p, new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.18), m, x, y, z, rx, ry, rz);
const cy = (p, r0, r1, h, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 14) => add(p, new THREE.CylinderGeometry(r0, r1, h, seg), m, x, y, z, rx, ry, rz);
const ball = (p, r, m, x = 0, y = 0, z = 0) => add(p, new THREE.SphereGeometry(r, 14, 10), m, x, y, z);
const tube = (p, pts, r, m, seg = 16) => add(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 7, false), m);
const rod = (p, a, b, r, m, seg = 10) => { const d = b.clone().sub(a), o = cy(p, r, r, d.length(), m, 0, 0, 0, 0, 0, 0, seg); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return o; };
/* a round joint on a sideways axle: drum, rim, hub and bolts */
function joint(p, r, w, x = 0, y = 0, z = 0) {
  const M = mats(), g = grp(p, x, y, z);
  cy(g, r, r, w, M.dark, 0, 0, 0, 0, 0, P / 2, 18);
  for (const s of [-1, 1]) {
    add(g, new THREE.TorusGeometry(r * 0.72, r * 0.13, 7, 18), M.rust, s * w * 0.52, 0, 0, 0, P / 2, 0);
    cy(g, r * 0.34, r * 0.34, w * 0.14, M.steel, s * w * 0.54, 0, 0, 0, 0, P / 2);
    for (let i = 0; i < 6; i++) cy(g, r * 0.08, r * 0.08, w * 0.12, M.steel, s * w * 0.52, Math.cos(i * P / 3) * r * 0.53, Math.sin(i * P / 3) * r * 0.53, 0, 0, P / 2, 6);
  }
  return g;
}
/* a ram: fat barrel, thin bright rod, collars */
function piston(p, a, b, r) {
  const M = mats(), m = a.clone().lerp(b, 0.56);
  rod(p, a, m, r, M.dark); rod(p, a.clone().lerp(b, 0.4), b, r * 0.55, M.chrome);
  for (const q of [a, m, b]) ball(p, r * 1.15, M.steel, q.x, q.y, q.z);
}
/* a shell of armour or muscle: a ball pushed about.  `crag` ones are the armour bases, broken into broad dents */
function lump(p, rx, ry, rz, m, x, y, z, amp = 0.14, crag = false) {
  if (crag) amp *= 0.42;
  let g = new THREE.IcosahedronGeometry(1, Math.max(rx, ry) > 0.3 ? 5 : 3); g.deleteAttribute('normal'); g = mergeVertices(g);
  const a = g.attributes.position, v = V(), k = rnd() * 9;
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i);
    const n = Math.sin(v.x * 4.1 + k) * Math.sin(v.y * 5.3 + k * 2) * Math.sin(v.z * 4.7 + k * 3) + (crag ? 0.3 : 0.45) * Math.sin(v.x * 11 + k) * Math.sin(v.y * 9 - k) * Math.sin(v.z * 12 + k);
    v.multiplyScalar(1 + n * amp); a.setXYZ(i, v.x * rx, v.y * ry, v.z * rz);
  }
  g.computeVertexNormals(); return add(p, g, m, x, y, z);
}
/* one armour plate: a broken-edged slab with a bevelled rim, curved to sit on a body.  It lies in XY and faces +Z. */
function plate(p, s, m, x, y, z) {
  const sh = new THREE.Shape(), n = 5 + (rnd() * 3 | 0), tall = 0.85 + rnd() * 0.7;
  for (let i = 0; i < n; i++) { const a = i / n * P * 2 + rnd() * 0.5, r = s * (0.75 + rnd() * 0.45); i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r * tall) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r * tall); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: s * 0.12, bevelEnabled: true, bevelSize: s * 0.14, bevelThickness: s * 0.14, bevelSegments: 1, steps: 1 });
  const a = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < a.count; i++) { const px = a.getX(i), py = a.getY(i); a.setZ(i, a.getZ(i) - (px * px + py * py) / s * 0.3); uv.setXY(i, uv.getX(i) * 2.2 + 0.5, uv.getY(i) * 2.2 + 0.5); }
  g.computeVertexNormals(); return add(p, g, m, x, y, z);
}
/* plates laid like shingles over the outside of an ellipsoid */
function crust(p, cx, cy0, cz, rx, ry, rz, n, size, keep = d => true) {
  const M = mats(), up = V(0, 0, 1), placed = [];
  for (let i = 0, made = 0; made < n && i < n * 30; i++) {
    const d = V(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); if (d.lengthSq() > 1 || d.lengthSq() < 0.1) continue; d.normalize(); if (!keep(d)) continue;
    const at = V(d.x * rx, d.y * ry, d.z * rz); if (placed.some(q => q.distanceTo(at) < size * 1.15)) continue; placed.push(at);
    const s = size * (0.85 + rnd() * 0.45), o = plate(p, s, made % 5 === 0 ? M.rust : made % 3 === 0 ? M.armor : M.hide, cx + at.x * 1.02, cy0 + at.y * 1.02, cz + at.z * 1.02);
    o.quaternion.setFromUnitVectors(up, V(d.x / rx, d.y / ry, d.z / rz).normalize()); o.rotateX(-0.16); o.rotateZ((rnd() - 0.5) * 0.8); made++;
  }
}
/* weld the parts of every group that never move on their own (anything with a name is left out), so that a robot costs a handful of draw calls */
function weld(root) {
  const groups = []; root.traverse(o => { if (o.children.length) groups.push(o); });
  for (const g of groups) {
    const by = new Map();
    for (const c of g.children) if (c.isMesh && !c.name && !c.children.length && !c.isInstancedMesh) { if (!by.has(c.material)) by.set(c.material, []); by.get(c.material).push(c); }
    for (const [mat, list] of by) {
      if (list.length < 2) continue;
      const parts = list.map(m => { m.updateMatrix(); const q = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); return q.applyMatrix4(m.matrix); });
      const geo = mergeGeometries(parts); if (!geo) continue;
      for (const m of list) g.remove(m); for (const q of parts) q.dispose();
      add(g, geo, mat);
    }
  }
}
/* two bones from a to t: returns the knee, pushed toward `pole`, and moves t back within reach */
function solve(a, t, l1, l2, pole) {
  const d = t.clone().sub(a), len = clamp(d.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.01); d.normalize(); t.copy(a).addScaledVector(d, len);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), n = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return a.clone().addScaledVector(d, x).addScaledVector(n, h);
}
const _y = V(), _z = V(), _x = V(), _m = new THREE.Matrix4();
/* a bone is modelled hanging down -Y; hang it from a toward b with its front toward `front` */
function aim(o, a, b, front) {
  _y.copy(a).sub(b).normalize(); _z.copy(front).addScaledVector(_y, -front.dot(_y)).normalize(); _x.copy(_y).cross(_z);
  o.position.copy(a); o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const byName = (g, names) => Object.fromEntries(names.map(n => [n, g.getObjectByName(n)]));

/* =========================================================================
   SCRAP ROBOT : a maintenance unit gone wrong.  1.2 m, hunched, a saw on the left arm, a gripper on the right.
   ========================================================================= */
const S_THIGH = 0.3, S_SHIN = 0.32;
let scrapProto = null;
function scrapModel() {
  const M = mats(), root = new THREE.Group(), body = grp(root, 0, 0.6, 0, 'body'), torso = grp(body, 0, 0, 0, 'torso');
  torso.rotation.x = 0.32;
  // hips
  bx(body, 0.24, 0.12, 0.17, M.armor, 0, -0.02, 0); bx(body, 0.1, 0.14, 0.04, M.rust, 0, -0.07, 0.1);
  for (const s of [-1, 1]) joint(body, 0.07, 0.07, s * 0.15, -0.02, 0);
  cy(torso, 0.07, 0.085, 0.14, M.dark, 0, 0.09, 0); for (let i = 0; i < 3; i++) add(torso, new THREE.TorusGeometry(0.085, 0.014, 6, 16), M.cable, 0, 0.04 + i * 0.045, 0, P / 2);
  // chest and pack
  bx(torso, 0.36, 0.28, 0.25, M.armor, 0, 0.27, 0.01); bx(torso, 0.2, 0.2, 0.02, M.num, 0.075, 0.33, 0.14, -0.06);
  bx(torso, 0.19, 0.13, 0.05, M.dark, -0.03, 0.2, 0.14); for (let i = 0; i < 5; i++) bx(torso, 0.15, 0.011, 0.012, M.steel, -0.03, 0.16 + i * 0.022, 0.17);
  bx(torso, 0.3, 0.32, 0.14, M.dark, 0, 0.3, -0.18); bx(torso, 0.16, 0.2, 0.03, M.rust, 0, 0.31, -0.26); ball(torso, 0.016, M.eye, 0.04, 0.34, -0.278);
  for (const s of [-1, 1]) { cy(torso, 0.035, 0.035, 0.22, M.steel, s * 0.11, 0.32, -0.27); bx(torso, 0.09, 0.09, 0.24, M.stripe, s * 0.19, 0.42, -0.02, 0, 0, s * -0.35);
    tube(torso, [V(s * 0.1, 0.46, -0.16), V(s * 0.26, 0.5, -0.12), V(s * 0.27, 0.34, 0), V(s * 0.16, 0.14, -0.02)], 0.017, M.cable);
    tube(torso, [V(s * 0.06, 0.17, -0.22), V(s * 0.16, 0.02, -0.19), V(s * 0.09, -0.04, -0.08)], 0.013, M.cable); }
  // head: a dome, three lenses
  const head = grp(torso, 0, 0.52, 0.11, 'head'); head.rotation.x = -0.26;
  add(head, new THREE.SphereGeometry(0.14, 22, 14, 0, P * 2, 0, P * 0.58), M.armor, 0, 0.02, 0); cy(head, 0.138, 0.11, 0.07, M.dark, 0, -0.025, 0, 0, 0, 0, 22);
  add(head, new THREE.TorusGeometry(0.14, 0.012, 6, 26), M.rust, 0, -0.008, 0, P / 2);
  bx(head, 0.19, 0.11, 0.06, M.dark, 0, 0.005, 0.11);
  for (const [x, y, r] of [[-0.055, 0.025, 0.036], [0.055, 0.03, 0.028], [0.004, -0.038, 0.027]]) { cy(head, r * 1.35, r * 1.5, 0.05, M.steel, x, y, 0.14, P / 2); add(head, new THREE.SphereGeometry(r, 14, 10), M.eye, x, y, 0.158); add(head, new THREE.TorusGeometry(r * 1.15, r * 0.2, 6, 18), M.dark, x, y, 0.168); }
  for (const s of [-1, 1]) joint(head, 0.04, 0.03, s * 0.14, -0.01, 0);
  // legs: thigh forward, shin back, then a long foot down to three toes
  for (const s of [-1, 1]) {
    const n = s > 0 ? 'L' : 'R', th = grp(root, 0, 0, 0, 'thigh' + n), sh = grp(root, 0, 0, 0, 'shin' + n), ft = grp(root, 0, 0, 0, 'foot' + n);
    bx(th, 0.09, 0.24, 0.11, M.armor, 0, -0.14, 0); joint(th, 0.055, 0.08, 0, -S_THIGH, 0); piston(th, V(s * 0.04, -0.03, -0.075), V(s * 0.04, -0.25, -0.05), 0.022);
    bx(sh, 0.075, 0.2, 0.08, M.dark, 0, -0.13, 0.012); bx(sh, 0.09, 0.14, 0.035, M.armor, 0, -0.12, 0.062); piston(sh, V(0, -0.02, -0.07), V(0, -0.28, -0.05), 0.024); joint(sh, 0.045, 0.085, 0, -S_SHIN, 0);
    bx(ft, 0.07, 0.17, 0.07, M.rust, 0, -0.07, 0.045, -0.55); joint(ft, 0.033, 0.07, 0, -0.13, 0.08);
    for (const a of [-0.55, 0, 0.55]) { bx(ft, 0.04, 0.035, 0.11, M.armor, Math.sin(a) * 0.075, -0.155, 0.08 + Math.cos(a) * 0.075, 0, a, 0); add(ft, new THREE.ConeGeometry(0.017, 0.07, 6), M.steel, Math.sin(a) * 0.14, -0.165, 0.08 + Math.cos(a) * 0.14, P * 0.62, a, 0); }
    add(ft, new THREE.ConeGeometry(0.02, 0.09, 6), M.steel, 0, -0.16, -0.02, -P * 0.62);
  }
  // left arm: the saw
  { const sh = grp(torso, 0.27, 0.38, 0, 'armL'); joint(sh, 0.085, 0.09, 0, 0, 0); bx(sh, 0.11, 0.12, 0.16, M.stripe, 0.035, 0.06, 0, 0, 0, -0.3);
    bx(sh, 0.085, 0.2, 0.09, M.dark, 0.03, -0.14, 0); piston(sh, V(0.03, -0.04, -0.07), V(0.04, -0.22, -0.06), 0.02);
    const el = grp(sh, 0.04, -0.27, 0, 'elbowL'); joint(el, 0.06, 0.1, 0, 0, 0);
    bx(el, 0.11, 0.2, 0.13, M.armor, 0.01, -0.11, 0.03, -0.25); tube(el, [V(0, 0, -0.07), V(0.03, -0.12, -0.09), V(0.02, -0.24, 0.02)], 0.016, M.cable);
    bx(el, 0.075, 0.18, 0.24, M.rust, 0.06, -0.21, 0.07, -0.25); bx(el, 0.02, 0.1, 0.16, M.stripe, 0.103, -0.19, 0.06, -0.25);
    const saw = grp(el, 0.075, -0.33, 0.12, 'saw');
    cy(saw, 0.19, 0.19, 0.022, M.saw, 0, 0, 0, 0, 0, P / 2, 36);
    for (let i = 0; i < 22; i++) { const a = i / 22 * P * 2; add(saw, new THREE.ConeGeometry(0.022, 0.065, 3), M.steel, 0, Math.cos(a) * 0.205, Math.sin(a) * 0.205, a + 0.35, 0, 0); }
    cy(saw, 0.07, 0.07, 0.05, M.dark, 0, 0, 0, 0, 0, P / 2, 16); cy(saw, 0.028, 0.028, 0.08, M.steel, 0, 0, 0, 0, 0, P / 2, 8);
    for (let i = 0; i < 5; i++) ball(saw, 0.012, M.steel, 0.016, Math.cos(i * 1.256) * 0.11, Math.sin(i * 1.256) * 0.11); }
  // right arm: the gripper
  { const sh = grp(torso, -0.27, 0.38, 0, 'armR'); joint(sh, 0.085, 0.09, 0, 0, 0); bx(sh, 0.11, 0.1, 0.15, M.armor, -0.035, 0.055, 0, 0, 0, 0.3);
    bx(sh, 0.075, 0.2, 0.08, M.dark, -0.04, -0.14, 0); piston(sh, V(-0.04, -0.04, -0.065), V(-0.05, -0.23, -0.05), 0.019);
    const el = grp(sh, -0.05, -0.27, 0, 'elbowR'); joint(el, 0.055, 0.09, 0, 0, 0);
    bx(el, 0.1, 0.22, 0.11, M.stripe, -0.005, -0.13, 0.015, -0.15); piston(el, V(0, -0.02, -0.07), V(0, -0.24, -0.02), 0.017);
    const wr = grp(el, 0, -0.29, 0.04, 'wristR'); joint(wr, 0.035, 0.07, 0, 0, 0); bx(wr, 0.09, 0.07, 0.055, M.dark, 0, -0.05, 0);
    for (const [x, z, fx] of [[-0.035, 0.02, -0.02], [0.035, 0.02, 0.02], [0, -0.035, 0]]) { const k = z < 0 ? -1 : 1; rod(wr, V(x, -0.07, z), V(x + fx, -0.15, z + 0.035 * k), 0.016, M.steel); ball(wr, 0.021, M.dark, x + fx, -0.15, z + 0.035 * k); rod(wr, V(x + fx, -0.15, z + 0.035 * k), V(x + fx * 0.6, -0.235, z + 0.012 * k), 0.012, M.steel); add(wr, new THREE.ConeGeometry(0.012, 0.045, 5), M.rust, x + fx * 0.5, -0.255, z, P, 0, 0); } }
  weld(root); return root;
}
export function scrapBuild() {
  if (!scrapProto) scrapProto = scrapModel();
  const m = scrapProto.clone(true), g = new THREE.Group(); m.scale.setScalar(1.15); g.add(m);
  return { g, ...byName(g, ['body', 'torso', 'head', 'saw', 'armL', 'elbowL', 'armR', 'elbowR', 'wristR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) };
}
const FWD = V(0, 0, 1), UPV = V(0, 1, 0);
export function scrapPose(o, c) {
  const mv = c.mv || 0, wind = o.st === 'wind' ? 1 - clamp(o.t / 0.38, 0, 1) : 0, lunge = o.st === 'lunge' ? 1 : 0, gait = o.ph * 9;
  o.g.position.copy(o.pos);
  const bob = Math.abs(Math.sin(gait)) * 0.035 * mv + Math.sin(o.ph * 2.1) * 0.008;
  o.body.position.set(0, 0.6 + bob - wind * 0.1 + lunge * 0.05, lunge * 0.12);
  o.torso.rotation.set(0.32 + wind * 0.15 + lunge * 0.3, Math.sin(gait) * 0.09 * mv - wind * 0.4 + lunge * 0.35, Math.sin(gait) * 0.04 * mv);
  o.head.rotation.set(-0.26 - wind * 0.1 - lunge * 0.3, Math.sin(o.ph * 0.9) * 0.22 * (1 - mv), Math.sin(o.ph * 17) > 0.97 ? 0.18 : 0);
  o.saw.rotation.x = (o.ph * (wind || lunge ? 38 : 8)) % (P * 2);
  o.armL.rotation.set(-wind * 2.0 - lunge * 1.1 - Math.sin(gait) * 0.25 * mv + 0.05, 0, 0.12 + wind * 0.35);
  o.elbowL.rotation.x = -0.35 - wind * 0.6 + lunge * 0.3;
  o.armR.rotation.set(Math.sin(gait) * 0.35 * mv + 0.08 - lunge * 0.9, 0, -0.1);
  o.elbowR.rotation.x = -0.45 - Math.max(0, Math.sin(o.ph * 3)) * 0.2;
  o.wristR.rotation.y = Math.sin(o.ph * 2.3) * 0.8;
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    const ph = gait + (s > 0 ? 0 : P), hip = V(s * 0.15, o.body.position.y - 0.02, o.body.position.z);
    const lift = Math.max(0, Math.cos(ph)) * 0.11 * mv, ankle = V(s * 0.19, 0.17 + lift, -0.07 + Math.sin(ph) * 0.17 * mv + lunge * (s > 0 ? 0.2 : -0.14));
    const knee = solve(hip, ankle, S_THIGH, S_SHIN, V(s * 0.25, 0, 1));
    aim(o['thigh' + n], hip, knee, FWD); aim(o['shin' + n], knee, ankle, FWD);
    o['foot' + n].position.copy(ankle); o['foot' + n].rotation.set(lift * 1.6, s * 0.14, 0);
  }
}

/* =========================================================================
   MID-BOSS ROBOT (MB-07) : a four-legged gun walker with two rotary cannons.  About 2.4 m tall and 3 m long.
   ========================================================================= */
const T_THIGH = 0.78, T_SHIN = 0.98;
export function tankBuild() {
  const M = mats(), g = new THREE.Group(), body = grp(g, 0, 1.2, 0);
  // hull: a faceted side profile pushed out sideways, then plates, hatches and a belly drum
  { const s = new THREE.Shape(); [[-1.25, -0.2], [-1.3, 0.22], [-0.85, 0.55], [0.3, 0.6], [1.0, 0.3], [1.28, 0.05], [1.15, -0.34], [0.55, -0.45], [-0.8, -0.42]].forEach(([z, y], i) => i ? s.lineTo(-z, y) : s.moveTo(-z, y));
    const h = new THREE.ExtrudeGeometry(s, { depth: 0.86, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.11, bevelSegments: 1 }); h.translate(0, 0, -0.43);
    const uv = h.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.8 + 0.5, uv.getY(i) * 0.8 + 0.5);
    add(body, h, M.red, 0, 0, 0, 0, P / 2, 0); }
  bx(body, 0.7, 0.1, 0.9, M.redNum, 0, 0.66, -0.12); bx(body, 0.46, 0.14, 0.5, M.armor, 0, 0.72, -0.62); bx(body, 0.3, 0.07, 0.34, M.dark, 0, 0.74, 0.05);
  for (let i = 0; i < 4; i++) bx(body, 0.34, 0.025, 0.035, M.steel, 0, 0.73, 0.38 + i * 0.07, 0.16);
  bx(body, 0.6, 0.1, 0.62, M.redNum, 0, 0.53, 0.7, 0.34);
  for (const s of [-1, 1]) {
    bx(body, 0.16, 0.52, 1.35, M.red, s * 0.62, 0.06, -0.15, 0, 0, s * 0.14); bx(body, 0.05, 0.3, 0.55, M.redNum, s * 0.72, 0.12, -0.4, 0, 0, s * 0.14);
    for (let i = 0; i < 5; i++) bx(body, 0.05, 0.035, 0.34, M.dark, s * 0.73, -0.02 + i * 0.07, 0.25, 0, 0, s * 0.14);
    bx(body, 0.1, 0.1, 0.7, M.stripe, s * 0.55, -0.36, 0.35);
    tube(body, [V(s * 0.5, 0.45, 0.6), V(s * 0.74, 0.2, 0.82), V(s * 0.6, -0.25, 0.9), V(s * 0.3, -0.3, 1.1)], 0.045, M.cable);
    tube(body, [V(s * 0.45, 0.2, -1.1), V(s * 0.75, -0.2, -0.95), V(s * 0.55, -0.4, -0.5)], 0.035, M.cable);
    // exhaust stacks
    const x = s * 0.33; cy(body, 0.14, 0.17, 0.2, M.dark, x, 0.66, -0.95); cy(body, 0.12, 0.12, 0.56, M.rust, x, 1.0, -0.95, 0, 0, 0, 16);
    for (let i = 0; i < 24; i++) { const a = (i % 8) / 8 * P * 2 + (i / 8 | 0) * 0.4; ball(body, 0.022, M.hole, x + Math.cos(a) * 0.115, 0.86 + (i / 8 | 0) * 0.13, -0.95 + Math.sin(a) * 0.115); }
    add(body, new THREE.TorusGeometry(0.12, 0.025, 7, 18), M.steel, x, 1.29, -0.95, P / 2); cy(body, 0.085, 0.085, 0.04, M.hole, x, 1.28, -0.95);
  }
  cy(body, 0.3, 0.3, 0.8, M.dark, 0, -0.45, -0.2, 0, 0, P / 2, 18); for (let i = -3; i <= 3; i++) add(body, new THREE.TorusGeometry(0.31, 0.022, 6, 22), M.rust, i * 0.11, -0.45, -0.2, 0, P / 2);
  // the face: a hexagonal housing with seven lenses
  const face = grp(body, 0, -0.05, 1.3);
  cy(face, 0.42, 0.48, 0.3, M.red, 0, 0, -0.06, P / 2, 0, 0, 6); cy(face, 0.33, 0.36, 0.1, M.dark, 0, 0, 0.11, P / 2, 0, 0, 6);
  const eyes = [];
  [[0, 0, 0.11], ...[0, 1, 2, 3, 4, 5].map(i => [Math.cos(i * P / 3) * 0.21, Math.sin(i * P / 3) * 0.21, 0.058])].forEach(([x, y, r]) => { cy(face, r * 1.3, r * 1.45, 0.08, M.steel, x, y, 0.17, P / 2); const e = add(face, new THREE.SphereGeometry(r, 16, 12), M.eye, x, y, 0.2); e.scale.z = 0.6; eyes.push(e); add(face, new THREE.TorusGeometry(r * 1.1, r * 0.17, 6, 20), M.dark, x, y, 0.22); });
  bx(body, 0.55, 0.11, 0.08, M.stripe, 0, -0.45, 1.2, -0.3);
  // two rotary cannons on their own mounts
  const guns = [];
  for (const s of [-1, 1]) {
    cy(body, 0.16, 0.2, 0.26, M.dark, s * 0.72, 0.52, -0.05, 0, 0, s * -0.75);
    const mt = grp(body, s * 0.95, 0.72, -0.05), pit = grp(mt);
    joint(pit, 0.19, 0.12, s * -0.13, 0, -0.05);
    bx(pit, 0.36, 0.4, 0.66, M.red, 0, 0, -0.02); bx(pit, 0.38, 0.1, 0.4, M.stripe, 0, -0.17, -0.1); bx(pit, 0.26, 0.09, 0.46, M.armor, 0, 0.24, -0.06);
    cy(pit, 0.17, 0.19, 0.3, M.dark, 0, 0, 0.42, P / 2);
    const spin = grp(pit, 0, 0, 0.56);
    for (let i = 0; i < 6; i++) { const a = i * P / 3, x = Math.cos(a) * 0.095, y = Math.sin(a) * 0.095; cy(spin, 0.036, 0.036, 0.95, M.dark, x, y, 0.45, P / 2, 0, 0, 10); cy(spin, 0.048, 0.048, 0.08, M.steel, x, y, 0.91, P / 2, 0, 0, 10); cy(spin, 0.024, 0.024, 0.01, M.hole, x, y, 0.955, P / 2, 0, 0, 10); }
    for (const z of [0.05, 0.5, 0.82]) cy(spin, 0.15, 0.15, 0.07, M.rust, 0, 0, z, P / 2, 0, 0, 18);
    cy(spin, 0.03, 0.03, 0.9, M.steel, 0, 0, 0.45, P / 2);
    // the belt: brass rounds looping from the hull into the breech
    const c = new THREE.CatmullRomCurve3([V(s * 0.55, -0.3, -0.3), V(s * 0.95, -0.2, -0.05), V(s * 1.12, 0.3, 0.05), V(s * 1.05, 0.62, -0.02)]);
    for (let i = 0; i <= 17; i++) { const q = c.getPoint(i / 17); cy(body, 0.028, 0.028, 0.19, M.brass, q.x, q.y, q.z, P / 2, 0, 0, 8); bx(body, 0.045, 0.045, 0.06, M.dark, q.x, q.y, q.z); }
    guns.push({ mt, pit, spin, s });
  }
  // four legs
  const legs = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const hip = V(sx * 0.66, -0.18, sz * 0.66); joint(body, 0.22, 0.2, hip.x, hip.y, hip.z);
    const th = grp(g), sh = grp(g), ft = grp(g);
    bx(th, 0.24, 0.56, 0.3, M.red, 0, -0.34, 0.02); bx(th, 0.05, 0.4, 0.2, M.stripe, sx * 0.14, -0.34, 0.02); joint(th, 0.19, 0.3, 0, -T_THIGH, 0);
    piston(th, V(0.07, -0.08, -0.2), V(0.07, -0.66, -0.17), 0.055); piston(th, V(-0.07, -0.08, -0.2), V(-0.07, -0.66, -0.17), 0.055);
    bx(sh, 0.2, 0.66, 0.22, M.dark, 0, -0.45, 0); bx(sh, 0.27, 0.5, 0.11, M.red, 0, -0.45, 0.14); bx(sh, 0.2, 0.1, 0.13, M.armor, 0, -0.75, 0.13);
    piston(sh, V(0, -0.14, -0.2), V(0, -0.86, -0.1), 0.05); tube(sh, [V(0.1, 0, -0.1), V(0.17, -0.4, -0.16), V(0.08, -0.85, -0.06)], 0.025, M.cable);
    joint(sh, 0.11, 0.24, 0, -T_SHIN, 0);
    for (const a of [-0.75, 0, 0.75, P]) { const x = Math.sin(a), z = Math.cos(a); rod(ft, V(x * 0.05, 0, z * 0.05), V(x * 0.27, -0.06, z * 0.27), 0.055, M.armor); ball(ft, 0.065, M.dark, x * 0.27, -0.06, z * 0.27); add(ft, new THREE.ConeGeometry(0.052, 0.22, 7), M.steel, x * 0.34, -0.11, z * 0.34, P * 0.8, a, 0, 'YXZ').rotation.order = 'YXZ'; }
    legs.push({ hip, th, sh, ft, sx, sz, pair: (sx > 0) === (sz > 0) ? 0 : P });
  }
  weld(g);
  const W = (o, x = 0, y = 0, z = 0) => o.localToWorld(V(x, y, z));
  const tank = {
    g, body, guns, face, spinV: 0, fire: 0,
    spheres: () => [
      { c: W(face, 0, 0, 0.12), r: 0.36, dmg: 24, head: true },
      { c: W(body, 0, 0.1, 0.35), r: 0.78, dmg: 11, head: false }, { c: W(body, 0, 0.15, -0.75), r: 0.68, dmg: 11, head: false },
      ...guns.map(q => ({ c: W(q.pit, 0, 0, 0.1), r: 0.34, dmg: 8, head: false })),
      ...legs.map(l => ({ c: W(l.sh, 0, -0.1, 0), r: 0.27, dmg: 7, head: false })),
    ],
    muzzle: i => W(guns[i].spin, 0, 0, 1.0),
    /* B is the mid-boss record that fps.js drives, st its state, de how far through dying (0..1) */
    pose(B, st, de, mv, dt, t, dist) {
      const gait = B.phase * 1.1, firing = st === 'fire', warm = st === 'spinup' ? clamp(B.t / B.dur, 0, 1) : firing ? 1 : 0;
      tank.spinV = lerp(tank.spinV, warm * 34, 1 - Math.exp(-dt * 6));
      const wind = st === 'windup' ? ease(clamp(B.t / B.dur, 0, 1)) : 0, stomp = st === 'swipe' ? ease(clamp(B.t / 0.14, 0, 1)) : 0, stun = st === 'stun' ? 1 : 0, rear = st === 'roar' ? 1 : 0;
      const y = 1.2 + Math.abs(Math.sin(gait)) * 0.05 * mv + Math.sin(t * 1.8) * 0.022 - stun * 0.22 - de * 0.66 + (firing ? Math.sin(t * 55) * 0.008 : 0);
      body.position.set(Math.sin(gait) * 0.04 * mv, y, firing ? -0.04 : 0);
      body.rotation.set((st === 'charge' ? 0.1 : 0) - rear * 0.16 - wind * 0.14 + stomp * 0.12 + stun * 0.12 + de * 0.2, Math.sin(gait) * 0.04 * mv, Math.sin(gait) * 0.025 * mv + de * 0.24);
      const pitch = clamp(Math.atan2(y + 0.72 - 1.15, Math.max(2, dist - 1.4)), -0.1, 0.5);
      guns.forEach((q, i) => { q.spin.rotation.z += (i ? -1 : 1) * tank.spinV * dt; q.pit.rotation.x = lerp(q.pit.rotation.x, de > 0 ? 0.55 * de : firing || st === 'spinup' ? pitch : stun ? 0.3 : Math.sin(t * 0.9 + i * 2) * 0.05, 1 - Math.exp(-dt * 7)); q.pit.position.z = firing ? -Math.abs(Math.sin(t * 34 + i * 1.6)) * 0.035 : 0; });
      body.updateMatrix();
      for (const l of legs) {
        const hip = l.hip.clone().applyMatrix4(body.matrix), ph = gait + l.pair, lead = l.sz > 0 && l.sx < 0;
        const foot = V(l.sx * (1.22 + de * 0.28), 0.14 + Math.max(0, Math.cos(ph)) * 0.3 * mv, l.sz * (1.08 + de * 0.2) + Math.sin(ph) * 0.36 * mv);
        if (lead) { foot.y += wind * 1.05 * (1 - stomp); foot.z += wind * 0.35 + stomp * 0.75; }
        const knee = solve(hip, foot, T_THIGH, T_SHIN, V(l.sx * 0.75, 1, l.sz * 0.3));
        aim(l.th, hip, knee, FWD); aim(l.sh, knee, foot, FWD);
        l.ft.position.copy(foot); l.ft.rotation.set(0, l.sx * l.sz * 0.5, 0);
      }
      M.eye.emissiveIntensity = 1.15;
      tank.face.scale.setScalar(1 + B.hit * 0.05 + (st === 'spinup' ? Math.sin(t * 30) * 0.03 : 0));
    },
  };
  tank.pose({ phase: 0, t: 0, dur: 1, hit: 0 }, 'approach', 0, 0, 0.016, 0, 10);
  return tank;
}

/* =========================================================================
   BOSS ROBOT : the war machine.  Modelled 4 m tall as on the sheet, then shrunk to fit under the deck plating.
   Cannon = its right arm (-X), claw = its left (+X).  Do not mirror.
   ========================================================================= */
export const TITAN_SCALE = 0.8;
const A_THIGH = 0.95, A_SHIN = 0.9;
export function titanBuild() {
  const M = mats(), g = new THREE.Group(), rig = grp(g), hips = grp(rig, 0, 1.75, 0), torso = grp(hips, 0, 0.1, 0);
  rig.scale.setScalar(TITAN_SCALE);
  const spike = (p, x, y, z, dx, dy, dz, h = 0.22, r = 0.045, m = M.rust) => { const c = add(p, new THREE.ConeGeometry(r, h, 5), m, x, y, z); c.quaternion.setFromUnitVectors(V(0, 1, 0), V(dx, dy, dz).normalize()); return c; };
  const sinew = (p, a, b, sag, r, m = M.wet) => tube(p, [a, a.clone().lerp(b, 0.3).add(sag), a.clone().lerp(b, 0.72).add(sag.clone().multiplyScalar(0.7)), b], r, m, 12);
  /* a bundle of muscle strands twisted round the line a..b */
  const muscle = (p, a, b, r, n = 7) => { const d = b.clone().sub(a), u = d.clone().cross(V(0, 0, 1)).normalize(), v = d.clone().cross(u).normalize(); for (let i = 0; i < n; i++) { const an = i / n * P * 2, q = w => a.clone().lerp(b, w).addScaledVector(u, Math.cos(an + w * 2.2) * r * (0.55 + Math.sin(w * P) * 0.5)).addScaledVector(v, Math.sin(an + w * 2.2) * r * (0.55 + Math.sin(w * P) * 0.5)); tube(p, [q(0), q(0.33), q(0.66), q(1)], r * 0.4, i % 3 ? M.flesh : M.wet, 12); } };
  /* pelvis */
  lump(hips, 0.42, 0.3, 0.34, M.flesh, 0, 0, 0, 0.12); lump(hips, 0.3, 0.2, 0.14, M.hide, 0, -0.1, 0.3, 0.3, true);
  for (const s of [-1, 1]) { lump(hips, 0.24, 0.26, 0.3, M.hide, s * 0.4, 0.02, 0, 0.28, true); spike(hips, s * 0.6, 0.12, 0, s, 0.5, 0); }
  /* gut: ribbed flesh with loose loops of cable */
  muscle(torso, V(0, -0.1, 0.02), V(0, 0.75, 0.06), 0.27, 11);
  for (let i = 0; i < 6; i++) add(torso, new THREE.TorusGeometry(0.3 + Math.sin(i * 0.8) * 0.04, 0.042, 7, 22), i % 2 ? M.wet : M.flesh, 0, 0.02 + i * 0.12, 0.04, P / 2 + 0.06);
  const guts = grp(torso, 0, 0.45, 0);
  for (const s of [-1, 1]) {
    tube(guts, [V(s * 0.2, 0.2, 0.28), V(s * 0.4, -0.25, 0.42), V(s * 0.22, -0.65, 0.3), V(s * 0.3, -0.35, 0.05)], 0.05, M.wet, 24);
    tube(guts, [V(s * 0.3, 0.35, -0.2), V(s * 0.55, -0.1, -0.35), V(s * 0.4, -0.5, -0.15), V(s * 0.2, -0.45, 0.1)], 0.038, M.cable, 24);
    tube(guts, [V(s * 0.1, 0.1, 0.34), V(s * 0.16, -0.45, 0.45), V(s * 0.04, -0.6, 0.28)], 0.03, M.flesh, 20);
  }
  /* chest: two slabs either side of a slit that runs down from the mouth */
  lump(torso, 0.6, 0.55, 0.42, M.flesh, 0, 1.05, -0.06, 0.1);
  for (const s of [-1, 1]) {
    lump(torso, 0.36, 0.52, 0.28, M.hide, s * 0.42, 1.12, 0.16, 0.2, true); lump(torso, 0.22, 0.2, 0.18, M.hide, s * 0.38, 0.62, 0.22, 0.3, true);
    for (let i = 0; i < 9; i++) { const y = 0.62 + i * 0.09, w = 0.05 + Math.sin(i / 8 * P) * 0.07; sinew(torso, V(s * w, y, 0.4), V(s * (w + 0.2), y + 0.1, 0.34), V(0, -0.03, 0.05), 0.024, i % 2 ? M.wet : M.flesh); add(torso, new THREE.ConeGeometry(0.016, 0.085, 5), M.tooth, s * w * 0.85, y, 0.43, 0, 0, s * P * 0.5); }
    tube(torso, [V(s * 0.03, 1.55, 0.4), V(s * 0.11, 1.15, 0.44), V(s * 0.08, 0.75, 0.42), V(s * 0.01, 0.55, 0.36)], 0.045, M.wet, 20);
  }
  for (const s of [-1, 1]) crust(torso, s * 0.45, 1.13, 0.17, 0.36, 0.51, 0.27, 9, 0.14, d => d.z > 0.1 && d.x * s > -0.45);
  bx(torso, 0.07, 0.95, 0.05, M.hole, 0, 1.04, 0.37);
  /* back: a humped carapace in overlapping plates with a ridge of spikes */
  lump(torso, 0.72, 0.62, 0.52, M.hide, 0, 1.32, -0.4, 0.2, true); lump(torso, 0.5, 0.45, 0.42, M.hide, 0, 0.82, -0.42, 0.24, true); lump(torso, 0.46, 0.3, 0.46, M.armor, 0, 1.82, -0.28, 0.22, true);
  for (let i = 0; i < 7; i++) spike(torso, (rnd() - 0.5) * 0.14, 2.06 - i * 0.2, -0.55 - Math.sin(i / 6 * P) * 0.35, 0, 0.6, -1, 0.26 - i * 0.012, 0.06);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) tube(torso, [V(s * 0.2, 1.7, -0.6), V(s * (0.45 + i * 0.08), 1.25 - i * 0.1, -0.85 - i * 0.04), V(s * (0.3 + i * 0.05), 0.55 - i * 0.07, -0.6), V(s * 0.2, 0.15, -0.3)], 0.03, M.cable, 20);
  crust(torso, 0, 1.32, -0.4, 0.73, 0.63, 0.53, 30, 0.2, d => d.z < 0.25); crust(torso, 0, 0.8, -0.42, 0.51, 0.46, 0.43, 10, 0.15, d => d.z < 0);
  /* shoulders: the great plates that make the outline */
  const banners = [];
  for (const s of [-1, 1]) {
    lump(torso, 0.5, 0.36, 0.52, M.hide, s * 0.86, 1.72, -0.06, 0.24, true); lump(torso, 0.4, 0.22, 0.42, M.rust, s * 0.98, 1.95, -0.1, 0.3, true); lump(torso, 0.26, 0.3, 0.34, M.armor, s * 1.18, 1.5, 0.02, 0.3, true);
    crust(torso, s * 0.9, 1.76, -0.06, 0.52, 0.37, 0.54, 16, 0.18, d => d.y > -0.3);
    for (let i = 0; i < 9; i++) { const a = rnd() * P - P / 2; spike(torso, s * (0.9 + rnd() * 0.45), 1.98 + rnd() * 0.14, Math.sin(a) * 0.35 - 0.1, s * 0.6, 1, Math.sin(a), 0.14 + rnd() * 0.16, 0.035); }
    for (let i = 0; i < 4; i++) sinew(torso, V(s * 0.5, 1.6 - i * 0.12, 0.2), V(s * 0.95, 1.45 - i * 0.05, 0.24 - i * 0.05), V(0, -0.12, 0.08), 0.03);
    for (let i = 0; i < 6; i++) { const q = V(s * (0.7 + i * 0.1), 1.5, 0.3 - Math.abs(i - 2) * 0.05); tube(torso, [q, q.clone().add(V(0.02, -0.25 - rnd() * 0.3, 0.05)), q.clone().add(V(-0.03, -0.55 - rnd() * 0.5, 0.02))], 0.012, i % 2 ? M.cable : M.flesh, 10); }
    // banners: ragged strips that sway from the shoulders
    for (const [dx, z, w, h] of [[0.6, 0.55, 0.36, 1.7], [1.16, 0.2, 0.26, 1.25]]) { const geo = new THREE.PlaneGeometry(w, h, 3, 10); geo.translate(0, -h / 2, 0); const b = add(torso, geo, M.rag, s * dx, 1.62, z); b.name = 'rag'; b.castShadow = false; banners.push({ b, base: geo.attributes.position.array.slice(), h, ph: rnd() * 6 }); cy(torso, 0.02, 0.02, w * 0.8, M.dark, s * dx, 1.62, z - 0.01, 0, 0, P / 2); tube(torso, [V(s * dx - w * 0.3, 1.62, z), V(s * dx, 1.8, z - 0.22), V(s * dx + w * 0.3, 1.62, z)], 0.016, M.cable, 10); }
  }
  /* head: sunk between the shoulders, a plated brow full of uneven eyes over a mouth that opens sideways */
  const head = grp(torso, 0, 1.88, 0.26);
  lump(head, 0.36, 0.3, 0.3, M.flesh, 0, -0.02, 0, 0.1); lump(head, 0.42, 0.24, 0.34, M.hide, 0, 0.16, -0.03, 0.18, true);
  for (const s of [-1, 1]) lump(head, 0.17, 0.2, 0.16, M.hide, s * 0.24, 0.02, 0.16, 0.22, true);
  for (let i = 0; i < 11; i++) spike(head, (rnd() - 0.5) * 0.7, 0.32 + rnd() * 0.06, (rnd() - 0.5) * 0.3, (rnd() - 0.5), 1, -0.3, 0.1, 0.025);
  for (const [x, y, z, r] of [[-0.25, 0.07, 0.3, 0.048], [-0.15, 0.13, 0.33, 0.032], [-0.12, 0.02, 0.33, 0.038], [-0.3, -0.03, 0.27, 0.026], [-0.2, -0.05, 0.31, 0.02], [0.13, 0.08, 0.34, 0.052], [0.24, 0.12, 0.3, 0.028], [0.27, 0.0, 0.29, 0.038], [0.17, -0.03, 0.32, 0.022], [0.08, 0.17, 0.31, 0.018]]) { ball(head, r, M.eye, x, y, z); add(head, new THREE.TorusGeometry(r * 1.15, r * 0.34, 6, 14), M.flesh, x, y, z - r * 0.1); }
  crust(head, 0, 0.16, -0.03, 0.43, 0.25, 0.35, 14, 0.1, d => d.y > 0.25);
  const gullet = add(head, new THREE.SphereGeometry(1, 14, 10), M.eye.clone(), 0, -0.14, 0.24); gullet.scale.set(0.05, 0.22, 0.06); gullet.name = 'gullet';
  const lips = [];
  for (const s of [-1, 1]) {
    const lip = grp(head, s * 0.02, -0.12, 0.28);
    tube(lip, [V(0, 0.24, 0.02), V(s * 0.11, 0.08, 0.07), V(s * 0.1, -0.14, 0.07), V(0, -0.27, 0.02)], 0.052, M.flesh, 20);
    for (let i = 0; i < 9; i++) { const y = 0.18 - i * 0.047, w = 0.028 + Math.sin(i / 8 * P) * 0.055; add(lip, new THREE.ConeGeometry(0.018, 0.085 + (i % 2) * 0.03, 5), M.tooth, s * w, y, 0.1, 0.25, 0, s * P * 0.5); }
    lips.push({ lip, s });
  }
  for (let i = 0; i < 8; i++) sinew(head, V((i - 3.5) * 0.09, -0.24, 0.16), V((i - 3.5) * 0.14, -0.55, 0.12), V(0, 0, 0.09), 0.022, i % 2 ? M.wet : M.flesh);
  /* right arm: the cannon */
  const armR = grp(torso, -1.04, 1.45, 0.02);
  lump(armR, 0.26, 0.26, 0.28, M.flesh, 0, 0, 0, 0.12); muscle(armR, V(0, 0, 0), V(-0.12, -0.6, 0.02), 0.17); lump(armR, 0.22, 0.3, 0.24, M.hide, -0.2, -0.26, 0, 0.28, true); crust(armR, -0.2, -0.26, 0, 0.23, 0.31, 0.25, 8, 0.11, d => d.x < 0.3);
  const gun = grp(armR, -0.14, -0.68, 0.02); gun.scale.setScalar(1.16);
  { lump(gun, 0.25, 0.25, 0.25, M.flesh, 0, 0, -0.05, 0.15);
    cy(gun, 0.3, 0.3, 0.66, M.rust, 0, 0, 0.06, P / 2, 0, 0, 18); bx(gun, 0.5, 0.2, 0.6, M.hide, 0, 0.24, 0.02, 0, 0, 0.06); bx(gun, 0.14, 0.34, 0.5, M.armor, -0.29, -0.02, 0.02); bx(gun, 0.3, 0.12, 0.34, M.dark, 0.02, -0.3, 0.2);
    cy(gun, 0.25, 0.27, 0.62, M.dark, 0, 0, 0.68, P / 2, 0, 0, 18);
    for (const z of [-0.24, 0.12, 0.38, 0.62, 0.92]) add(gun, new THREE.TorusGeometry(z > 0.5 ? 0.27 : 0.31, 0.04, 8, 26), M.hide, 0, 0, z);
    for (let i = 0; i < 6; i++) { const a = i * P / 3 + 0.3; cy(gun, 0.045, 0.045, 0.85, M.steel, Math.cos(a) * 0.29, Math.sin(a) * 0.29, 0.55, P / 2, 0, 0, 8); }
    cy(gun, 0.31, 0.29, 0.22, M.rust, 0, 0, 1.08, P / 2, 0, 0, 20); add(gun, new THREE.TorusGeometry(0.235, 0.075, 10, 26), M.dark, 0, 0, 1.2); cy(gun, 0.17, 0.17, 0.06, M.hole, 0, 0, 1.185, P / 2, 0, 0, 20);
    for (let i = 0; i < 8; i++) ball(gun, 0.026, M.steel, Math.cos(i * P / 4) * 0.27, Math.sin(i * P / 4) * 0.27, 1.2);
    for (const s of [-1, 1]) tube(gun, [V(s * 0.2, -0.2, -0.2), V(s * 0.4, -0.42, 0.15), V(s * 0.18, -0.3, 0.55)], 0.045, s > 0 ? M.wet : M.cable, 16); }
  const charge = add(gun, new THREE.SphereGeometry(0.15, 14, 10), M.eye.clone(), 0, 0, 1.2); charge.name = 'charge'; charge.visible = false;
  /* left arm: long, lean, ending in hooks */
  const armL = grp(torso, 1.04, 1.45, 0.02);
  lump(armL, 0.25, 0.25, 0.27, M.flesh, 0, 0, 0, 0.12); muscle(armL, V(0, 0, 0), V(0.14, -0.72, 0.02), 0.15); lump(armL, 0.2, 0.3, 0.22, M.hide, 0.2, -0.24, -0.02, 0.28, true); crust(armL, 0.2, -0.24, -0.02, 0.21, 0.31, 0.23, 8, 0.11, d => d.x > -0.3);
  const fore = grp(armL, 0.14, -0.72, 0.02);
  lump(fore, 0.13, 0.13, 0.13, M.hide, 0, 0, 0, 0.3, true); spike(fore, 0.08, -0.02, -0.1, 0.4, 0.5, -1, 0.3, 0.05);
  muscle(fore, V(0, 0, 0), V(0.02, -0.78, 0.1), 0.12); lump(fore, 0.12, 0.3, 0.1, M.hide, 0.1, -0.34, 0.02, 0.3, true);
  for (let i = 0; i < 3; i++) tube(fore, [V(-0.08, -0.05, -0.05 + i * 0.05), V(-0.18, -0.4, 0.02 + i * 0.06), V(-0.02, -0.72, 0.1 + i * 0.03)], 0.02, M.cable, 16);
  const hand = grp(fore, 0.02, -0.8, 0.1); lump(hand, 0.14, 0.13, 0.09, M.flesh, 0, -0.06, 0, 0.2);
  const fingers = [];
  for (const [x, len, spread] of [[-0.12, 0.3, -0.3], [-0.04, 0.4, -0.08], [0.05, 0.38, 0.1], [0.13, 0.28, 0.32]]) {
    const f = grp(hand, x, -0.12, 0.02); f.rotation.z = spread;
    tube(f, [V(0, 0, 0), V(0, -len * 0.5, 0.06), V(0, -len, 0.04)], 0.032, M.flesh, 10); ball(f, 0.038, M.hide, 0, -len * 0.5, 0.06);
    tube(f, [V(0, -len, 0.04), V(0, -len - 0.11, 0.02), V(0, -len - 0.18, -0.05)], 0.02, M.dark, 8); spike(f, 0, -len - 0.2, -0.075, 0, -0.6, -1, 0.12, 0.018, M.dark);
    fingers.push(f);
  }
  /* legs: thigh forward, shin back, long foot down to talons */
  const legs = [];
  for (const s of [-1, 1]) {
    const th = grp(rig), sh = grp(rig), ft = grp(rig);
    muscle(th, V(0, 0, 0), V(0, -A_THIGH, 0), 0.19, 9); lump(th, 0.31, 0.44, 0.3, M.hide, s * 0.06, -0.42, 0.08, 0.24, true); lump(th, 0.19, 0.19, 0.19, M.rust, 0, -A_THIGH, 0.04, 0.3, true); spike(th, 0, -A_THIGH + 0.1, 0.22, 0, 0.4, 1, 0.22, 0.05); crust(th, s * 0.07, -0.42, 0.08, 0.3, 0.43, 0.29, 9, 0.13, d => d.x * s > -0.3 || d.z > 0.3);
    muscle(sh, V(0, 0, 0), V(0, -A_SHIN, 0), 0.13, 8); lump(sh, 0.25, 0.4, 0.27, M.hide, s * 0.03, -0.4, 0.04, 0.24, true); piston(sh, V(s * 0.16, -0.08, -0.14), V(s * 0.1, -0.78, -0.08), 0.05); joint(sh, 0.13, 0.26, 0, -A_SHIN, 0); crust(sh, s * 0.03, -0.4, 0.04, 0.24, 0.39, 0.26, 8, 0.12, d => d.z > -0.2);
    for (let i = 0; i < 3; i++) tube(sh, [V((i - 1) * 0.09, -0.02, -0.14), V((i - 1) * 0.17, -0.45, -0.3), V((i - 1) * 0.07, -A_SHIN + 0.05, -0.1)], 0.035, i === 1 ? M.wet : M.cable, 18);
    muscle(ft, V(0, 0, 0), V(0, -0.33, 0.22), 0.11, 6); lump(ft, 0.22, 0.13, 0.26, M.hide, 0, -0.36, 0.24, 0.3, true);
    for (const a of [-0.6, 0, 0.6]) { const dx = Math.sin(a), dz = Math.cos(a); tube(ft, [V(0, -0.36, 0.25), V(dx * 0.22, -0.37, 0.25 + dz * 0.24), V(dx * 0.36, -0.43, 0.25 + dz * 0.38)], 0.065, M.rust, 10); spike(ft, dx * 0.42, -0.46, 0.25 + dz * 0.45, dx, -0.55, dz, 0.26, 0.062, M.claw); }
    spike(ft, 0, -0.42, -0.14, 0, -0.7, -1, 0.26, 0.06, M.claw);
    legs.push({ th, sh, ft, s });
  }
  weld(g);
  const W = (o, x = 0, y = 0, z = 0) => o.localToWorld(V(x, y, z));
  const titan = {
    g, open: 0, walk: 0,
    mouth: () => W(head, 0, -0.14, 0.36),
    muzzle: () => W(gun, 0, 0, 1.3),
    spheres: () => [
      ...(titan.open > 0.45 ? [{ c: W(head, 0, -0.14, 0.34), r: 0.27, dmg: 40, head: true }] : []),
      { c: W(head, 0, 0.08, 0.2), r: 0.34, dmg: 24, head: true },
      { c: W(torso, 0, 1.1, 0), r: 0.62, dmg: 10, head: false }, { c: W(torso, 0, 0.45, 0), r: 0.32, dmg: 14, head: false }, { c: W(hips), r: 0.34, dmg: 9, head: false },
      { c: W(torso, -0.95, 1.72, 0), r: 0.38, dmg: 6, head: false }, { c: W(torso, 0.95, 1.72, 0), r: 0.38, dmg: 6, head: false },
      { c: W(gun, 0, 0, 0.45), r: 0.3, dmg: 7, head: false }, { c: W(fore, 0, -0.45, 0), r: 0.2, dmg: 8, head: false },
      ...legs.flatMap(l => [{ c: W(l.sh), r: 0.22, dmg: 9, head: false }, { c: W(l.ft, 0, -0.25, 0.2), r: 0.22, dmg: 7, head: false }]),
    ],
    /* s: { st, t, walk, mv, dead (0..1), dist } */
    pose(s, dt, t) {
      const e = 1 - Math.exp(-dt * 8), st = s.st, T = s.t, mv = s.mv, ph = s.walk, dead = s.dead;
      const kneel = clamp(dead / 0.4, 0, 1), fall = clamp((dead - 0.45) / 0.3, 0, 1);
      const aimK = st === 'aim' ? ease(clamp(T / 0.7, 0, 1)) : st === 'fire' ? 1 : 0;
      const wind = st === 'swipe' && T < 0.65 ? ease(clamp(T / 0.6, 0, 1)) : 0, cut = st === 'swipe' && T >= 0.65 ? ease(clamp((T - 0.65) / 0.16, 0, 1)) : 0;
      const up = st === 'slam' && T < 0.8 ? ease(clamp(T / 0.7, 0, 1)) : 0, down = st === 'slam' && T >= 0.8 ? ease(clamp((T - 0.8) / 0.14, 0, 1)) : 0;
      const call = st === 'call' ? clamp(T / 0.3, 0, 1) : 0;
      hips.position.y = lerp(hips.position.y, 1.75 - down * 0.38 - kneel * 0.75 - fall * 0.3, st === 'slam' ? 1 - Math.exp(-dt * 22) : e) + Math.abs(Math.sin(ph)) * 0.045 * mv;
      hips.position.x = Math.sin(ph) * 0.07 * mv; hips.position.z = fall * 0.4;
      hips.rotation.z = Math.sin(ph) * 0.05 * mv + fall * 0.12;
      const lean = 0.14 + down * 0.45 - up * 0.3 - call * 0.3 + cut * 0.2 + kneel * 0.3 + fall * 0.95 + Math.sin(t * 1.6) * 0.018;
      torso.rotation.x = lerp(torso.rotation.x, lean, e); torso.rotation.y = lerp(torso.rotation.y, Math.sin(ph) * 0.1 * mv + wind * -0.3 + cut * 0.55 - aimK * 0.12, e);
      titan.open = lerp(titan.open, dead > 0 ? 1 : call || (st === 'aim' || st === 'fire') ? 1 : st === 'swipe' || st === 'slam' ? 0.5 : 0.08 + Math.sin(t * 2.3) * 0.05, e);
      for (const l of lips) { l.lip.position.x = l.s * (0.02 + titan.open * 0.12); l.lip.rotation.y = l.s * titan.open * 0.5; }
      gullet.scale.x = 0.03 + titan.open * 0.09; gullet.material.emissiveIntensity = 0.8 + titan.open * 3;
      head.rotation.set(-torso.rotation.x * 0.55 - call * 0.35 + Math.sin(t * 0.9) * 0.03, -torso.rotation.y * 0.6 + Math.sin(t * 0.7) * 0.08 * (1 - aimK), kneel * 0.2);
      // cannon: hangs a little back at rest, swings up to level when it aims
      const sw = Math.sin(ph) * mv;
      armR.rotation.x = lerp(armR.rotation.x, dead > 0 ? -0.1 : -aimK * 0.95 + sw * 0.22 - up * 2.1 + down * 0.0 - 0.02, e);
      armR.rotation.z = lerp(armR.rotation.z, -0.04 - call * 0.45 - fall * 0.5, e);
      gun.rotation.x = lerp(gun.rotation.x, 0.3 * (1 - aimK) - aimK * 0.5 - torso.rotation.x * aimK * 0.8, e);
      gun.position.y = -0.68 + (st === 'fire' ? Math.max(0, 1 - s.kick * 4) * 0.12 : 0);
      charge.visible = aimK > 0.2 && st === 'aim'; charge.scale.setScalar(0.3 + clamp(T / 1.1, 0, 1) * 1.2 + Math.sin(t * 40) * 0.08); charge.material.emissiveIntensity = 2 + T * 3;
      armL.rotation.x = lerp(armL.rotation.x, dead > 0 ? -0.2 : -sw * 0.35 - wind * 2.2 - cut * 1.0 - up * 2.4 - down * 0.5, st === 'swipe' || st === 'slam' ? 1 - Math.exp(-dt * 18) : e);
      armL.rotation.z = lerp(armL.rotation.z, 0.06 + wind * 0.9 - cut * 0.55 + call * 0.55 + fall * 0.5, st === 'swipe' ? 1 - Math.exp(-dt * 18) : e);
      armL.rotation.y = lerp(armL.rotation.y, -cut * 0.5, e);
      fore.rotation.x = lerp(fore.rotation.x, -0.25 - wind * 0.9 + cut * 0.15 - call * 0.6 + Math.sin(t * 1.9) * 0.04, e);
      fingers.forEach((f, i) => { f.rotation.x = -0.15 - wind * 0.4 + cut * 0.6 + Math.sin(t * 3 + i) * 0.1 * (1 - mv) + dead * 0.7; });
      guts.rotation.z = Math.sin(ph) * 0.11 * mv + Math.sin(t * 2.1) * 0.025; guts.rotation.x = Math.cos(ph * 2) * 0.05 * mv - torso.rotation.x * 0.5;
      // banners: swing more the lower down they are
      for (const r of banners) {
        const a = r.b.geometry.attributes.position, b = r.base;
        for (let i = 0; i < a.count; i++) { const y = b[i * 3 + 1], k = -y / r.h; a.setZ(i, b[i * 3 + 2] + (Math.sin(t * 2.2 + r.ph + y * 3.4) * 0.06 - mv * 0.28) * k - torso.rotation.x * y * 0.85); a.setX(i, b[i * 3] + Math.sin(t * 1.3 + r.ph * 2 + y * 2.1) * 0.035 * k + Math.sin(ph) * 0.06 * mv * k); }
        a.needsUpdate = true;
      }
      for (const l of legs) {
        const lp = ph + (l.s > 0 ? 0 : P), hip = V(l.s * 0.46 + hips.position.x, hips.position.y - 0.02, hips.position.z);
        const lift = Math.max(0, Math.cos(lp)) * 0.3 * mv, ankle = V(l.s * (0.66 + fall * 0.2), 0.47 + lift - kneel * 0.02, -0.28 + Math.sin(lp) * 0.48 * mv - kneel * 0.45);
        const knee = solve(hip, ankle, A_THIGH, A_SHIN, V(l.s * 0.3, 0, 1));
        aim(l.th, hip, knee, FWD); aim(l.sh, knee, ankle, FWD);
        l.ft.position.copy(ankle); l.ft.rotation.set(lift * 0.9 + kneel * 0.5, l.s * 0.16, 0);
      }
    },
  };
  titan.pose({ st: 'walk', t: 0, walk: 0, mv: 0, dead: 0, kick: 9 }, 1, 0);
  return titan;
}
