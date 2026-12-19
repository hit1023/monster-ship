import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------ utils */
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);
const { clamp, lerp } = THREE.MathUtils;
let _seed = 11;
const rnd = () => { _seed = (_seed * 16807) % 2147483647; return (_seed - 1) / 2147483646; };
const timeU = { value: 0 };

function noise3(x, y, z) {
  return Math.sin(x * 3.1 + Math.sin(y * 2.3 + z * 1.7) * 1.3) *
         Math.sin(y * 3.7 + Math.sin(z * 2.9 + x * 1.1) * 1.1) *
         Math.cos(z * 2.7 + x * 1.9 + Math.sin(y * 1.3) * 0.9);
}

/* --------------------------------------------------------------- renderer */
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.78;
stage.appendChild(renderer.domElement);

const BG = 0x0b090c;
const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 9, 24);

const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.1, 80);
const HOME_CAM = V3(0.8, 1.8, 7.2);
const HOME_TGT = V3(-0.25, 1.3, 0.0);
camera.position.copy(HOME_CAM);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME_TGT);
controls.enableDamping = true;
controls.minDistance = 2.5;
controls.maxDistance = 16;
controls.maxPolarAngle = Math.PI * 0.52;
controls.update();

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

/* ----------------------------------------------------------------- lights */
scene.add(new THREE.HemisphereLight(0x8a94c0, 0x2a1024, 0.4));
const key = new THREE.DirectionalLight(0xfff1e6, 1.9);
key.position.set(-3.5, 6, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -3, near: 1, far: 20 });
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
scene.add(key);
const rimR = new THREE.DirectionalLight(0xff3050, 1.6); rimR.position.set(4, 3, -5); scene.add(rimR);
const rimB = new THREE.DirectionalLight(0x6a4cff, 1.2); rimB.position.set(-5, 2.5, -3); scene.add(rimB);
const underGlow = new THREE.PointLight(0xff2a1a, 0.7, 5, 1.6); underGlow.position.set(0, 0.25, 0.4); scene.add(underGlow);

/* -------------------------------------------------- bone-web flesh shader */
function makeSkin(opt = {}) {
  const o = Object.assign({ flesh: 0x2e1634, bone: 0xd9cdd1, scale: 6, bias: 0.12, width: 0.07,
                            glow: 1.0, rough: 0.58, glowColor: 0xff2a16 }, opt);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: o.rough, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.uniforms.uFlesh = { value: new THREE.Color(o.flesh) };
    sh.uniforms.uBone = { value: new THREE.Color(o.bone) };
    sh.uniforms.uGlowC = { value: new THREE.Color(o.glowColor) };
    sh.uniforms.uP = { value: new THREE.Vector4(o.scale, o.bias, o.width, o.glow) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSeed;\nvarying vec3 vOP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position + aSeed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; uniform float uTime; uniform vec3 uFlesh; uniform vec3 uBone; uniform vec3 uGlowC; uniform vec4 uP;
        vec3 h33(vec3 p){ p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453); }
        vec3 vor(vec3 x){
          vec3 n=floor(x), f=fract(x); float d1=8., d2=8., id=0.;
          for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
            vec3 g=vec3(float(i),float(j),float(k)); vec3 o=h33(n+g); vec3 r=g+o-f; float d=dot(r,r);
            if(d<d1){ d2=d1; d1=d; id=o.x; } else if(d<d2){ d2=d; }
          }
          return vec3(sqrt(d1),sqrt(d2),id);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 vv = vor(vOP*uP.x);
        float vEdge = vv.y - vv.x;
        float vWeb = 1.0 - smoothstep(uP.z, uP.z+0.08, vEdge);
        float vSolid = step(vv.z, uP.y);
        float vBm = max(vWeb, vSolid);
        float vH = fract(vv.z*91.7);
        vec3 vFl = uFlesh*(0.65+0.9*vH);
        vFl *= mix(0.4, 1.25, smoothstep(0.0, 0.6, vv.x));
        vec3 vBc = uBone*(0.8+0.2*fract(vv.z*37.1));
        vBc *= 1.0 - 0.28*smoothstep(0.0, uP.z, vEdge)*(1.0-vSolid);
        diffuseColor.rgb = mix(vFl, vBc, vBm);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float vGl = step(0.80, vH) * (1.0 - vBm) * (1.0 - smoothstep(0.0, 0.45, vv.x));
        vGl *= 0.65 + 0.35*sin(uTime*1.7 + vv.z*40.0);
        totalEmissiveRadiance += uGlowC * vGl * uP.w;`);
  };
  mat.customProgramCacheKey = () => 'bonewebskin';
  return mat;
}
const fleshMat = makeSkin({ flesh: 0x2a1230, bone: 0xb9a9ae, scale: 7, bias: 0.05, width: 0.06, glow: 1.6 });
const legMat   = makeSkin({ flesh: 0x3a1a3c, bone: 0xbdaeb2, scale: 6, bias: 0.22, width: 0.08, glow: 1.4 });
const boneMat  = makeSkin({ flesh: 0x42203f, bone: 0xc4b6ba, scale: 6, bias: 0.38, width: 0.09,  glow: 1.2 });
const tentMat  = makeSkin({ flesh: 0x52183f, bone: 0xa8828c, scale: 9, bias: 0.05, width: 0.05, glow: 2.0 });

const metal = new THREE.MeshStandardMaterial({ color: 0x19171c, metalness: 0.85, roughness: 0.36 });
const metal2 = new THREE.MeshStandardMaterial({ color: 0x2b282f, metalness: 0.8, roughness: 0.5 });
const cloth = new THREE.MeshStandardMaterial({ color: 0x1c1b1d, roughness: 0.88, metalness: 0.05 });
const toothMat = new THREE.MeshStandardMaterial({ color: 0xe9e0cf, roughness: 0.38 });
const clawMat = new THREE.MeshStandardMaterial({ color: 0x8a1d28, roughness: 0.32, metalness: 0.1, emissive: 0x2a0508 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x12071a, roughness: 0.85 });
const mouthMat = new THREE.MeshStandardMaterial({ color: 0x240509, roughness: 0.6, emissive: 0x7a0a10, emissiveIntensity: 0.9 });

const glowMats = [];
function glow(intensity = 3.4, color = 0xff1408) {
  const m = new THREE.MeshStandardMaterial({ color: 0x1a0000, emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  glowMats.push({ m, base: intensity, ph: rnd() * 6.28 });
  return m;
}
const glowA = glow(2.4), glowB = glow(2.2), glowC = glow(3.0);

/* --------------------------------------------------------- geometry helpers */
function seedGeo(g, x = rnd() * 60, y = rnd() * 60, z = rnd() * 60) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = x; a[i * 3 + 1] = y; a[i * 3 + 2] = z; }
  g.setAttribute('aSeed', new THREE.BufferAttribute(a, 3));
  return g;
}
function mesh(g, mat, shadow = true) {
  const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; return m;
}
function blob(rx, ry, rz, mat, { amp = 0.07, freq = 2.4, ws = 40, hs = 28 } = {}) {
  const g = new THREE.SphereGeometry(1, ws, hs); const p = g.attributes.position; const v = V3();
  const sd = rnd() * 20;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * freq + sd, v.y * freq, v.z * freq);
    v.multiplyScalar(1 + n * amp);
    p.setXYZ(i, v.x * rx, v.y * ry, v.z * rz);
  }
  g.computeVertexNormals(); seedGeo(g);
  return mesh(g, mat);
}
function taperTube(pts, r0, r1, mat, { seg = 32, rad = 10, pow = 1 } = {}) {
  const c = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(c, seg, 1, rad, false);
  const p = g.attributes.position; const ctr = V3(), v = V3();
  for (let i = 0; i <= seg; i++) {
    c.getPointAt(i / seg, ctr);
    const r = lerp(r0, r1, Math.pow(i / seg, pow));
    for (let j = 0; j <= rad; j++) {
      const idx = i * (rad + 1) + j;
      v.fromBufferAttribute(p, idx).sub(ctr).multiplyScalar(r).add(ctr);
      p.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals(); seedGeo(g);
  return mesh(g, mat);
}
function claw(base, dir, len, r, curlDir = V3(0, -1, 0), mat = clawMat) {
  const d = dir.clone().normalize();
  const p0 = base.clone();
  const p1 = base.clone().addScaledVector(d, len * 0.5).addScaledVector(curlDir, len * 0.08);
  const p2 = base.clone().addScaledVector(d, len * 0.85).addScaledVector(curlDir, len * 0.3);
  const p3 = base.clone().addScaledVector(d, len * 0.95).addScaledVector(curlDir, len * 0.62);
  return taperTube([p0, p1, p2, p3], r, r * 0.07, mat, { seg: 10, rad: 6 });
}
function cone(r, h, mat, seg = 8) { const g = new THREE.ConeGeometry(r, h, seg); g.translate(0, h / 2, 0); return mesh(g, mat); }
function sphere(r, mat, ws = 16, hs = 12) { return mesh(new THREE.SphereGeometry(r, ws, hs), mat); }
function box(x, y, z, mat) { return mesh(new THREE.BoxGeometry(x, y, z), mat); }

/* tapered limb between two moving points */
const _q = new THREE.Quaternion();
class Limb {
  constructor(r0, r1, mat, seg = 14) {
    this.g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(r1, r0, 1, seg, 1);
    geo.translate(0, 0.5, 0); seedGeo(geo);
    this.m = mesh(geo, mat); this.g.add(this.m); this.len = 1; this.onSet = null;
  }
  set(a, b) {
    const d = V3().subVectors(b, a); const len = d.length() || 1e-4;
    this.g.position.copy(a); _q.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
    this.g.quaternion.copy(_q); this.m.scale.y = len; this.len = len;
    if (this.onSet) this.onSet(len);
  }
}
const _d = V3(), _pv = V3();
function ik2(a, t, l1, l2, pole, elbowOut, endOut) {
  _d.subVectors(t, a); let dist = _d.length();
  dist = clamp(dist, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.999); _d.normalize();
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const ang = Math.acos(clamp(cosA, -1, 1));
  _pv.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  elbowOut.copy(a).addScaledVector(_d, Math.cos(ang) * l1).addScaledVector(_pv, Math.sin(ang) * l1);
  endOut.copy(a).addScaledVector(_d, dist);
}

/* ------------------------------------------------------------- tentacles */
const tentacles = [];
class Tentacle {
  constructor({ n = 16, len = 1, r0 = 0.06, r1 = 0.01, mat = tentMat, curl = 0.1, curlEnd = 0.1,
                dir = V3(0, 1, 0), roll = 0, wave = 0.1, speed = 1.5, phase = 0, orbs = [], pos = V3(), side = 1 }) {
    this.root = new THREE.Group();
    this.root.position.copy(pos);
    this.root.quaternion.setFromUnitVectors(UP, dir.clone().normalize());
    this.root.rotateY(roll);
    this.segs = []; this.n = n; this.wave = wave; this.speed = speed; this.phase = phase; this.side = side;
    const L = len / n; let parent = this.root;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const rA = lerp(r0, r1, Math.pow(t0, 0.8)), rB = lerp(r0, r1, Math.pow(t1, 0.8));
      const g = new THREE.Group(); g.position.y = i === 0 ? 0 : L; parent.add(g);
      const geo = new THREE.CylinderGeometry(rB, rA, L * 1.02, 12, 1);
      geo.translate(0, L / 2, 0); seedGeo(geo, 0, i * L * 1.0 + 3.1, 0);
      g.add(mesh(geo, mat));
      const jg = new THREE.SphereGeometry(rA, 12, 8); seedGeo(jg, 0, i * L + 3.1, 0);
      g.add(mesh(jg, mat));
      if (orbs.includes(i)) {
        const sock = sphere(rA * 1.55, darkMat, 14, 10); sock.position.set(rA * 0.55, L * 0.5, 0); sock.scale.set(0.8, 1, 1);
        const eye = sphere(rA * 1.1, glowC, 14, 10); eye.position.set(rA * 1.0, L * 0.5, 0); eye.castShadow = false;
        g.add(sock, eye);
      }
      const t = (i + 0.5) / n;
      this.segs.push({ g, base: lerp(curl, curlEnd, t) });
      parent = g;
    }
    const tip = cone(r1 * 1.4, L * 2.2, mat); tip.position.y = L; parent.add(tip);
    tentacles.push(this);
  }
  update(t) {
    for (let i = 0; i < this.n; i++) {
      const s = this.segs[i], k = i / this.n;
      s.g.rotation.x = s.base + Math.sin(t * this.speed - i * 0.45 + this.phase) * this.wave * (0.35 + k);
      s.g.rotation.z = Math.cos(t * this.speed * 0.8 - i * 0.37 + this.phase) * this.wave * 0.7 * k * this.side;
    }
  }
}

/* ---------------------------------------------------------------- creature */
const root = new THREE.Group();
root.rotation.y = -Math.PI / 2 + 0.42;
scene.add(root);

const hips = new THREE.Group(); root.add(hips);
const torso = new THREE.Group(); torso.rotation.order = 'YXZ'; hips.add(torso);
const head = new THREE.Group(); head.rotation.order = 'YXZ'; torso.add(head);
const aim = new THREE.Group(); aim.rotation.order = 'YXZ'; torso.add(aim);
const TILT = 0.55;

/* pelvis ----------------------------------------------------------------- */
const pelvis = blob(0.42, 0.3, 0.34, legMat, { amp: 0.09 }); pelvis.position.set(0, -0.02, -0.04); hips.add(pelvis);
const belt = mesh(new THREE.TorusGeometry(0.4, 0.05, 10, 40), cloth);
belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.9, 1); belt.position.set(0, 0.16, 0); hips.add(belt);
const buckle = box(0.12, 0.09, 0.04, metal2); buckle.position.set(0, 0.16, 0.37); hips.add(buckle);
const hipAnchors = [V3(0.34, -0.05, 0), V3(-0.34, -0.05, 0)].map(p => { const o = new THREE.Object3D(); o.position.copy(p); hips.add(o); return o; });

/* torso ------------------------------------------------------------------ */
const chest = blob(0.46, 0.62, 0.38, fleshMat, { amp: 0.08, freq: 1.8 }); chest.position.set(0, 0.5, 0); torso.add(chest);
const spineBone = taperTube([V3(0, 0.05, -0.3), V3(0, 0.5, -0.4), V3(0, 1.0, -0.3), V3(0, 1.25, -0.12)], 0.06, 0.04, boneMat);
torso.add(spineBone);
for (let i = 0; i < 6; i++) {
  const sp = cone(0.035 - i * 0.003, 0.18 - i * 0.01, boneMat);
  sp.position.set(0, 0.12 + i * 0.16, -0.4 + Math.sin(i * 0.55) * -0.02); sp.rotation.x = -1.2; torso.add(sp);
}
// harness
const strapA = taperTube([V3(0.33, 1.02, 0.2), V3(0.13, 0.72, 0.36), V3(-0.1, 0.42, 0.4), V3(-0.33, 0.12, 0.31)], 0.05, 0.05, cloth, { seg: 24, rad: 8 });
const strapB = taperTube([V3(-0.34, 1.0, 0.2), V3(-0.14, 0.75, 0.35), V3(0.08, 0.45, 0.4), V3(0.3, 0.14, 0.32)], 0.04, 0.04, cloth, { seg: 24, rad: 8 });
torso.add(strapA, strapB);
const bk = box(0.09, 0.07, 0.05, metal2); bk.position.set(0.0, 0.58, 0.4); bk.rotation.z = 0.6; torso.add(bk);
// ammo pouches
const pouches = new THREE.Group(); pouches.position.set(-0.1, 0.2, 0.37); pouches.rotation.x = -0.35; torso.add(pouches);
for (let i = 0; i < 4; i++) {
  const p = box(0.085, 0.17, 0.07, metal2); p.position.x = i * 0.1 - 0.15; pouches.add(p);
  const st = box(0.09, 0.03, 0.075, glow(1.6, 0xff2018)); st.position.set(i * 0.1 - 0.15, 0.03, 0.002); st.castShadow = false; pouches.add(st);
}
const pouchBase = box(0.46, 0.05, 0.09, cloth); pouchBase.position.set(-0.0, -0.11, -0.005); pouches.add(pouchBase);

/* shoulders --------------------------------------------------------------- */
const SH = [V3(0.5, 0.97, 0.02), V3(-0.5, 0.97, 0.02)];
SH.forEach((p, i) => {
  const s = i === 0 ? 1 : -1;
  const pad = blob(0.22, 0.17, 0.21, boneMat, { amp: 0.14, freq: 2.8 }); pad.position.copy(p); pad.position.y += 0.04; pad.rotation.z = -s * 0.3; torso.add(pad);
  eyeSpot(torso, V3(p.x + s * 0.12, p.y + 0.16, p.z + 0.08), 0.05, V3(s * 0.6, 0.8, 0.3));
  eyeSpot(torso, V3(p.x + s * 0.17, p.y + 0.07, p.z - 0.08), 0.035, V3(s, 0.3, -0.2));
});

function eyeSpot(parent, pos, r, look, mat = glowA) {
  const g = new THREE.Group(); g.position.copy(pos);
  g.quaternion.setFromUnitVectors(V3(0, 0, 1), look.clone().normalize());
  const sock = sphere(r * 1.65, darkMat, 16, 12); sock.scale.z = 0.55;
  const eye = sphere(r, mat, 16, 12); eye.position.z = r * 0.3; eye.castShadow = false;
  g.add(sock, eye); parent.add(g); return g;
}
// extra eye pods on chest / flank
eyeSpot(torso, V3(0.3, 0.72, 0.28), 0.05, V3(0.6, 0.3, 1));
eyeSpot(torso, V3(0.4, 0.3, 0.2), 0.04, V3(1, 0.1, 0.5));
eyeSpot(torso, V3(-0.36, 0.55, 0.26), 0.045, V3(-0.6, 0.2, 1));
eyeSpot(torso, V3(0.34, 0.4, -0.3), 0.06, V3(0.7, 0.2, -0.7));
eyeSpot(torso, V3(-0.3, 0.8, -0.3), 0.05, V3(-0.6, 0.3, -0.8));

/* neck + head -------------------------------------------------------------- */
const neck = taperTube([V3(0, 0.95, 0.0), V3(0, 1.15, 0.1), V3(0, 1.3, 0.22)], 0.17, 0.12, legMat); torso.add(neck);
head.position.set(0, 1.34, 0.26);

const skull = blob(0.31, 0.29, 0.35, boneMat, { amp: 0.1, freq: 2.2 }); skull.position.set(0, 0.06, 0.0); head.add(skull);
const brow = blob(0.26, 0.1, 0.18, boneMat, { amp: 0.1 }); brow.position.set(0, 0.2, 0.16); head.add(brow);
const maxilla = blob(0.23, 0.12, 0.3, boneMat, { amp: 0.06 }); maxilla.position.set(0, -0.1, 0.22); head.add(maxilla);
const palate = blob(0.17, 0.05, 0.24, mouthMat, { amp: 0.02 }); palate.position.set(0, -0.19, 0.2); head.add(palate);

// upper teeth (U shaped arc)
function teethRow(parent, y, up, count, rx, rz, z0, sizeBase, sd) {
  for (let i = 0; i < count; i++) {
    const a = (i / (count - 1)) * Math.PI;           // 0..pi around the front
    const x = Math.cos(a) * rx, z = z0 + Math.sin(a) * rz;
    const mid = 1 - Math.abs(i / (count - 1) - 0.5) * 2;
    const h = sizeBase * (0.55 + 0.7 * ((Math.sin(i * 12.9898 + sd) * 43758.5) % 1 + 1) % 1) * (0.7 + 0.5 * mid);
    const t = cone(0.017 + 0.012 * mid, h, toothMat, 7);
    t.position.set(x, y, z); if (!up) t.rotation.x = 0; else t.rotation.x = Math.PI;
    t.rotation.z = Math.cos(a) * 0.25 * (up ? -1 : 1);
    parent.add(t);
  }
}
teethRow(head, -0.19, true, 15, 0.2, 0.3, 0.05, 0.17, 1.3);

// lower jaw (hinged)
const jaw = new THREE.Group(); jaw.position.set(0, -0.16, 0.02); head.add(jaw);
const jawBone = blob(0.19, 0.075, 0.3, boneMat, { amp: 0.08 }); jawBone.position.set(0, -0.06, 0.26); jaw.add(jawBone);
const tongue = blob(0.12, 0.04, 0.2, mouthMat, { amp: 0.03 }); tongue.position.set(0, -0.0, 0.22); jaw.add(tongue);
teethRow(jaw, -0.02, false, 13, 0.16, 0.26, 0.04, 0.14, 4.1);
const jawFang = [-1, 1].map(s => { const f = cone(0.025, 0.2, toothMat, 7); f.position.set(s * 0.12, -0.0, 0.46); f.rotation.z = s * 0.1; jaw.add(f); return f; });

// eyes
function addEye(s, pos, r) {
  const g = eyeSpot(head, V3(pos[0] * s, pos[1], pos[2]), r, V3(s * 0.8, 0.25, 0.55), r > 0.06 ? glowC : glowA);
  return g;
}
addEye(1, [0.22, 0.14, 0.2], 0.075); addEye(-1, [0.22, 0.14, 0.2], 0.075);
addEye(1, [0.28, 0.02, 0.1], 0.04); addEye(-1, [0.28, 0.02, 0.1], 0.04);
addEye(1, [0.15, 0.26, 0.05], 0.045); addEye(-1, [0.15, 0.26, 0.05], 0.045);
addEye(1, [0.2, 0.2, -0.08], 0.032); addEye(-1, [0.2, 0.2, -0.08], 0.032);
addEye(1, [0.09, 0.3, 0.2], 0.03); addEye(-1, [0.09, 0.3, 0.2], 0.03);
for (const s of [1, -1]) {   // empty hollows
  const h1 = sphere(0.045, darkMat); h1.position.set(s * 0.22, 0.2, 0.0); h1.scale.set(0.6, 1, 1.1); head.add(h1);
  const h2 = sphere(0.035, darkMat); h2.position.set(s * 0.14, 0.08, 0.3); h2.scale.set(0.7, 1, 1); head.add(h2);
}

/* head horns / tendrils ---------------------------------------------------- */
const hornCfg = [
  { pos: [0.12, 0.26, -0.08], dir: [0.45, 0.8, -0.4], len: 1.05, r0: 0.055, roll: 0.0, curl: -0.04, curlEnd: -0.2 },
  { pos: [0.2, 0.16, -0.16], dir: [0.95, 0.35, -0.3], len: 0.8, r0: 0.045, roll: 0.0, curl: -0.1, curlEnd: -0.28 },
  { pos: [0.06, 0.28, 0.08], dir: [0.1, 1, 0.3], len: 0.7, r0: 0.04, roll: 0.0, curl: -0.1, curlEnd: -0.3 },
];
for (const s of [1, -1]) {
  hornCfg.forEach((c, i) => {
    const t = new Tentacle({ n: 14, len: c.len, r0: c.r0, r1: 0.006, curl: c.curl, curlEnd: c.curlEnd, wave: 0.1, speed: 1.4 + i * 0.3,
      phase: i + s, dir: V3(c.dir[0] * s, c.dir[1], c.dir[2]), roll: s > 0 ? c.roll : -c.roll, pos: V3(c.pos[0] * s, c.pos[1], c.pos[2]), side: s });
    head.add(t.root);
  });
}

/* back tendrils (large) ----------------------------------------------------- */
const T1 = new Tentacle({ n: 24, len: 2.3, r0: 0.12, r1: 0.014, curl: -0.03, curlEnd: -0.24, wave: 0.08, speed: 1.1, dir: V3(0.45, 0.9, -0.55), roll: 0, pos: V3(0.25, 1.0, -0.3), orbs: [7, 11, 15], phase: 0.5 });
const T2 = new Tentacle({ n: 20, len: 1.7, r0: 0.09, r1: 0.012, curl: -0.04, curlEnd: -0.26, wave: 0.1, speed: 1.3, dir: V3(-0.35, 0.9, -0.55), roll: 0, pos: V3(-0.2, 0.95, -0.32), orbs: [8, 12], phase: 2.1, side: -1 });
const T3 = new Tentacle({ n: 16, len: 1.2, r0: 0.06, r1: 0.01, curl: -0.08, curlEnd: -0.3, wave: 0.12, speed: 1.7, dir: V3(1, 0.45, -0.25), roll: 0, pos: V3(0.42, 0.88, -0.1), orbs: [9], phase: 4 });
const T4 = new Tentacle({ n: 16, len: 1.2, r0: 0.06, r1: 0.01, curl: -0.08, curlEnd: -0.3, wave: 0.12, speed: 1.5, dir: V3(-1, 0.45, -0.25), roll: 0, pos: V3(-0.42, 0.88, -0.1), phase: 5, side: -1 });
torso.add(T1.root, T2.root, T3.root, T4.root);

const TAIL = new Tentacle({ n: 28, len: 2.7, r0: 0.15, r1: 0.014, curl: -0.04, curlEnd: -0.2, wave: 0.07, speed: 0.9, dir: V3(0.25, -0.1, -1), roll: 0, pos: V3(0.0, 0.12, -0.3), orbs: [11, 15, 19], phase: 1.4 });
const TAIL2 = new Tentacle({ n: 18, len: 1.6, r0: 0.08, r1: 0.012, curl: -0.05, curlEnd: -0.25, wave: 0.1, speed: 1.2, dir: V3(-0.6, 0.1, -0.9), roll: 0, pos: V3(-0.2, 0.15, -0.28), phase: 3, side: -1 });
hips.add(TAIL.root, TAIL2.root);

/* ---------------------------------------------------------------------- hands */
function makeHand(scale = 1.5) {
  const h = new THREE.Group();
  const palm = blob(0.065, 0.032, 0.075, boneMat, { amp: 0.05 }); palm.position.z = 0.02; h.add(palm);
  const knuck = blob(0.07, 0.02, 0.025, boneMat, { amp: 0.05 }); knuck.position.set(0, 0.012, 0.085); h.add(knuck);
  for (let f = 0; f < 4; f++) {
    const x = (f - 1.5) * 0.034, len = 0.16 + (f === 1 || f === 2 ? 0.04 : 0);
    const pts = [V3(x, 0, 0.08), V3(x, 0.004, 0.08 + len * 0.45), V3(x, -0.04, 0.08 + len * 0.85), V3(x * 1.1, -0.1, 0.08 + len * 0.98)];
    h.add(taperTube(pts, 0.016, 0.008, boneMat, { seg: 12, rad: 6 }));
    h.add(claw(pts[3], V3(0, -0.5, 0.5), 0.1, 0.01, V3(0, 0, 1)));
  }
  const th = [V3(-0.05, 0, 0.0), V3(-0.1, -0.01, 0.07), V3(-0.12, -0.05, 0.13)];
  h.add(taperTube(th, 0.018, 0.009, boneMat, { seg: 8, rad: 6 }));
  h.add(claw(th[2], V3(0.2, -0.5, 0.6), 0.09, 0.01, V3(0, 0, 1)));
  h.scale.setScalar(scale);
  return h;
}

/* --------------------------------------------------------------------- gun */
const gun = new THREE.Group(); aim.add(gun);
const gunRoot = new THREE.Group(); gun.add(gunRoot);
const recv = box(0.16, 0.21, 0.82, metal); recv.position.set(0, 0, 0.05); gunRoot.add(recv);
const recv2 = box(0.18, 0.1, 0.5, metal2); recv2.position.set(0, 0.04, 0.22); gunRoot.add(recv2);
const rail = box(0.05, 0.03, 0.95, metal2); rail.position.set(0, 0.125, 0.12); gunRoot.add(rail);
for (let i = 0; i < 7; i++) { const r = box(0.07, 0.02, 0.03, metal2); r.position.set(0, 0.14, -0.3 + i * 0.14); gunRoot.add(r); }
const stock = box(0.13, 0.17, 0.38, metal); stock.position.set(0, -0.015, -0.6); gunRoot.add(stock);
const butt = box(0.15, 0.21, 0.05, metal2); butt.position.set(0, -0.015, -0.8); gunRoot.add(butt);
const gripM = box(0.075, 0.24, 0.085, metal2); gripM.position.set(0, -0.22, -0.14); gripM.rotation.x = 0.28; gunRoot.add(gripM);
const mag = box(0.09, 0.28, 0.15, metal); mag.position.set(0, -0.22, 0.2); mag.rotation.x = -0.1; gunRoot.add(mag);
const fore = box(0.1, 0.1, 0.4, metal2); fore.position.set(0, -0.12, 0.5); gunRoot.add(fore);
// barrel shroud
const shroudG = new THREE.CylinderGeometry(0.165, 0.165, 0.72, 20); shroudG.rotateX(Math.PI / 2);
const shroud = mesh(shroudG, metal); shroud.position.z = 0.82; gunRoot.add(shroud);
const rearCone = mesh((() => { const g = new THREE.CylinderGeometry(0.165, 0.11, 0.2, 20); g.rotateX(Math.PI / 2); return g; })(), metal2); rearCone.position.z = 0.4; gunRoot.add(rearCone);
const bands = [0.55, 1.1].map(z => { const b = mesh(new THREE.TorusGeometry(0.168, 0.02, 8, 24), metal2); b.position.z = z; gunRoot.add(b); return b; });
// glowing slits
const slitMat = glow(2.2, 0xff1408);
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2;
  const s = box(0.034, 0.024, 0.3, slitMat); s.castShadow = false;
  s.position.set(Math.cos(a) * 0.162, Math.sin(a) * 0.162, 0.84); s.rotation.z = a - Math.PI / 2; gunRoot.add(s);
}
const core = mesh((() => { const g = new THREE.CylinderGeometry(0.15, 0.15, 0.34, 16); g.rotateX(Math.PI / 2); return g; })(), glow(2.6, 0xff1a10)); core.position.z = 0.84; core.castShadow = false; gunRoot.add(core);
// muzzle
const muzzleCap = mesh((() => { const g = new THREE.CylinderGeometry(0.2, 0.19, 0.16, 24); g.rotateX(Math.PI / 2); return g; })(), metal2); muzzleCap.position.z = 1.24; gunRoot.add(muzzleCap);
const muzzleRing = mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 28), metal); muzzleRing.position.z = 1.33; gunRoot.add(muzzleRing);
const muzzleDiscMat = glow(3.6, 0xff2412);
const muzzleDisc = mesh(new THREE.CircleGeometry(0.15, 28), muzzleDiscMat); muzzleDisc.position.z = 1.325; muzzleDisc.castShadow = false; gunRoot.add(muzzleDisc);
const muzzleAnchor = new THREE.Object3D(); muzzleAnchor.position.z = 1.42; gunRoot.add(muzzleAnchor);
// spikes on barrel
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2 + 0.2, z = 0.6 + (i % 4) * 0.2;
  const sp = cone(0.028, 0.16 + (i % 3) * 0.05, metal); sp.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, z);
  sp.quaternion.setFromUnitVectors(UP, V3(Math.cos(a), Math.sin(a), 0.7).normalize()); gunRoot.add(sp);
}
// scope
const scopeG = new THREE.CylinderGeometry(0.052, 0.052, 0.42, 16); scopeG.rotateX(Math.PI / 2);
const scope = mesh(scopeG, metal); scope.position.set(0, 0.235, 0.3); gunRoot.add(scope);
const scopeBell = mesh((() => { const g = new THREE.CylinderGeometry(0.07, 0.052, 0.1, 16); g.rotateX(Math.PI / 2); return g; })(), metal2); scopeBell.position.set(0, 0.235, 0.54); gunRoot.add(scopeBell);
const lens = mesh(new THREE.CircleGeometry(0.058, 20), glow(4.2, 0xff2a1a)); lens.position.set(0, 0.235, 0.596); lens.castShadow = false; gunRoot.add(lens);
for (const z of [0.15, 0.45]) { const m = box(0.06, 0.07, 0.04, metal2); m.position.set(0, 0.17, z); gunRoot.add(m); }
// bone growth over the gun
const growth = [
  [[0, 0.13, -0.45], [0.07, 0.19, -0.05], [0.1, 0.16, 0.35], [0.06, 0.18, 0.7], [0.12, 0.1, 1.0]],
  [[-0.09, 0.05, -0.5], [-0.12, 0.13, -0.1], [-0.1, 0.19, 0.3], [-0.14, 0.12, 0.62], [-0.2, 0.04, 0.9]],
  [[0.1, -0.05, -0.3], [0.16, 0.05, 0.1], [0.2, 0.1, 0.5], [0.17, 0.02, 0.85]],
];
growth.forEach((g, i) => gunRoot.add(taperTube(g.map(p => V3(...p)), 0.03 - i * 0.004, 0.008, boneMat, { seg: 30, rad: 8 })));
for (let i = 0; i < 5; i++) {
  const b = blob(0.045, 0.03, 0.06, boneMat, { amp: 0.15 }); b.position.set((i % 2 ? -1 : 1) * 0.1, 0.1 + (i % 3) * 0.03, -0.1 + i * 0.22); gunRoot.add(b);
}
const gunLight = new THREE.PointLight(0xff2210, 0.9, 5, 1.8); gunLight.position.set(0, 0, 1.55); gunRoot.add(gunLight);

const gripAnchorNear = new THREE.Object3D(); gripAnchorNear.position.set(0.1, -0.2, -0.13); gripAnchorNear.rotation.y = -Math.PI / 2; gunRoot.add(gripAnchorNear);
const gripAnchorFar = new THREE.Object3D(); gripAnchorFar.position.set(-0.1, -0.13, 0.5); gripAnchorFar.rotation.y = Math.PI / 2; gunRoot.add(gripAnchorFar);
gripAnchorNear.add(makeHand(1.5)); gripAnchorFar.add(makeHand(1.5));

/* ------------------------------------------------------------------- arms */
const ARM_L1 = 0.72, ARM_L2 = 0.72;
const arms = [0, 1].map(i => {
  const s = i === 0 ? 1 : -1;
  const up = new Limb(0.1, 0.075, boneMat), fo = new Limb(0.07, 0.045, boneMat);
  const elbow = blob(0.085, 0.085, 0.085, boneMat, { amp: 0.15 });
  torso.add(up.g, fo.g, elbow);
  const sp = cone(0.03, 0.16, boneMat); elbow.add(sp); sp.position.set(s * 0.05, -0.02, -0.06); sp.rotation.z = -s * 1.2; sp.rotation.x = -0.5;
  const eyeE = eyeSpot(elbow, V3(0, 0.0, 0.07), 0.028, V3(0, 0.2, 1));
  return { s, up, fo, elbow, el: V3(), end: V3(), pole: V3(s * 1, -0.7, -0.35), anchor: i === 0 ? gripAnchorNear : gripAnchorFar, shoulder: SH[i] };
});

/* ------------------------------------------------------------------- legs */
const THIGH = 0.78, SHIN = 0.78;
function makeFoot() {
  const f = new THREE.Group();
  const heel = blob(0.1, 0.075, 0.14, boneMat, { amp: 0.1 }); heel.position.set(0, 0.11, -0.04); f.add(heel);
  const ankle = blob(0.08, 0.1, 0.08, boneMat, { amp: 0.1 }); ankle.position.set(0, 0.2, -0.04); f.add(ankle);
  [-0.55, -0.18, 0.2, 0.55].forEach((a, i) => {
    const sx = Math.sin(a), cz = Math.cos(a);
    const L = i === 1 || i === 2 ? 1 : 0.85;
    const pts = [V3(sx * 0.02, 0.12, 0.04), V3(sx * 0.16 * L, 0.085, cz * 0.18 * L + 0.04), V3(sx * 0.3 * L, 0.05, cz * 0.34 * L + 0.04), V3(sx * 0.4 * L, 0.04, cz * 0.46 * L + 0.04)];
    f.add(taperTube(pts, 0.04, 0.02, boneMat, { seg: 14, rad: 7 }));
    f.add(claw(pts[3], V3(sx, -0.1, cz), 0.19, 0.024, V3(0, -1, 0)));
  });
  const back = [V3(0, 0.12, -0.08), V3(0, 0.07, -0.2), V3(0, 0.03, -0.3)];
  f.add(taperTube(back, 0.035, 0.018, boneMat, { seg: 8, rad: 6 }));
  f.add(claw(back[2], V3(0, -0.1, -1), 0.14, 0.02, V3(0, -1, 0)));
  return f;
}
const legs = [0, 1].map(i => {
  const s = i === 0 ? 1 : -1;
  const th = new Limb(0.15, 0.1, legMat, 16), sh = new Limb(0.095, 0.05, legMat, 14);
  const knee = blob(0.12, 0.11, 0.12, boneMat, { amp: 0.14 });
  const foot = makeFoot();
  root.add(th.g, sh.g, knee, foot);
  // thigh strap + pouch
  const ring = mesh(new THREE.TorusGeometry(0.13, 0.03, 8, 24), cloth); ring.rotation.x = Math.PI / 2; th.g.add(ring);
  const pouch = box(0.1, 0.14, 0.06, metal2); pouch.position.set(0.13, 0, 0); th.g.add(pouch);
  th.onSet = (len) => { ring.position.y = len * 0.38; pouch.position.y = len * 0.38; };
  // knee spike & eye
  const sp = cone(0.035, 0.2, boneMat); sp.position.set(0, 0.0, 0.1); sp.rotation.x = Math.PI / 2 + 0.2; knee.add(sp);
  eyeSpot(knee, V3(s * 0.08, 0.0, 0.1), 0.035, V3(s * 0.4, 0, 1));
  eyeSpot(th.g, V3(s * 0.1, 0.34, 0.05), 0.04, V3(s, 0.1, 0.2));
  return { s, th, sh, knee, foot, el: V3(), end: V3(), hip: V3(), pole: V3(s * 0.25, 0.15, 1), base: V3(s * 0.62, 0, i === 0 ? 0.32 : -0.12) };
});

/* ------------------------------------------------------------------ ground */
const groundMat = new THREE.ShaderMaterial({
  uniforms: { uScroll: { value: 0 }, uDir: { value: new THREE.Vector2(0, 1) } },
  vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `varying vec3 vW; uniform float uScroll; uniform vec2 uDir;
    void main(){
      vec2 q = vW.xz + uDir*uScroll;
      vec2 g = abs(fract(q-0.5)-0.5)/fwidth(q);
      float line = 1.0 - min(min(g.x,g.y),1.0);
      float r = length(vW.xz);
      vec3 bg = vec3(0.0110,0.0090,0.0120);
      vec3 col = vec3(0.028,0.022,0.032);
      col += vec3(0.55,0.13,0.16)*line*0.22*exp(-r*0.22);
      col += vec3(0.35,0.05,0.07)*exp(-r*0.7)*0.28;
      col = mix(col, bg, smoothstep(6.0, 13.0, r));
      gl_FragColor = vec4(col,1.0);
    }`
});
groundMat.extensions = { derivatives: true };
const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 64), groundMat);
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.ShadowMaterial({ opacity: 0.6 }));
shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = 0.003; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);

/* ----------------------------------------------------------- effects / fire */
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,240,220,1)'); g.addColorStop(0.2, 'rgba(255,120,70,.85)'); g.addColorStop(0.55, 'rgba(255,30,20,.28)'); g.addColorStop(1, 'rgba(255,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}
const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
flash.visible = false; scene.add(flash);
const flashLight = new THREE.PointLight(0xff3a1a, 0, 9, 1.6); scene.add(flashLight);
const projectiles = [];
const projGeo = new THREE.SphereGeometry(0.07, 12, 10); projGeo.scale(1, 1, 4.5);
const projMat = new THREE.MeshBasicMaterial({ toneMapped: false }); projMat.color.setRGB(7, 0.5, 0.3);
const rings = [];
let recoil = 0, flashT = 0, shake = 0;
const _mp = V3(), _md = V3(), _mq = new THREE.Quaternion();
function fire() {
  muzzleAnchor.getWorldPosition(_mp);
  muzzleAnchor.getWorldQuaternion(_mq);
  _md.set(0, 0, 1).applyQuaternion(_mq);
  const p = new THREE.Mesh(projGeo, projMat); p.position.copy(_mp); p.quaternion.copy(_mq);
  scene.add(p); projectiles.push({ m: p, v: _md.clone().multiplyScalar(30), life: 1.6 });
  const rg = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.13, 32), new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
  rg.position.copy(_mp); rg.quaternion.copy(_mq); scene.add(rg); rings.push({ m: rg, t: 0 });
  recoil = 1; flashT = 1; shake = 1;
}

/* ------------------------------------------------------------- interaction */
const ptr = new THREE.Vector2(); let lastMove = -99, walkOn = false, autoOn = false, autoT = 0;
const ray = new THREE.Raycaster(), plane = new THREE.Plane(), tgt = V3();
let down = null;
renderer.domElement.addEventListener('pointermove', e => {
  ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); lastMove = performance.now() / 1000;
});
renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e => {
  if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) fire(); down = null;
});
const $ = id => document.getElementById(id);
$('bWalk').onclick = () => { walkOn = !walkOn; $('bWalk').classList.toggle('on', walkOn); };
$('bFire').onclick = () => fire();
$('bAuto').onclick = () => { autoOn = !autoOn; $('bAuto').classList.toggle('on', autoOn); };
$('bReset').onclick = () => { camera.position.copy(HOME_CAM); controls.target.copy(HOME_TGT); controls.update(); };
addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); fire(); } if (e.key === 'w') $('bWalk').click(); });

/* ------------------------------------------------------------------ post */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.75, 0.55, 0.7);
composer.addPass(bloom);
composer.addPass(new OutputPass());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

/* -------------------------------------------------------------- animation */
const clock = new THREE.Clock();
let walkBlend = 0, walkPhase = 0, scroll = 0;
let headYaw = 0, headPitch = 0, gunYaw = 0, gunPitch = 0, torsoYaw = 0;
const tmp = V3(), tmp2 = V3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
const hipPos = V3(), footTarget = V3(), ankle = V3();

function localDir(from, world) { // direction from `from` (world pos) to `world` in root-local axes
  tmp.copy(world); root.worldToLocal(tmp);
  tmp2.copy(from); root.worldToLocal(tmp2);
  return tmp.sub(tmp2);
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  timeU.value = t;
  controls.update();

  // ---- target
  if (performance.now() / 1000 - lastMove < 4) {
    ray.setFromCamera(ptr, camera);
    const n = camera.getWorldDirection(tmp).negate();
    root.getWorldPosition(tmp2); tmp2.y += 1.4;
    plane.setFromNormalAndCoplanarPoint(n, tmp2);
    if (!ray.ray.intersectPlane(plane, tgt)) tgt.copy(tmp2);
  } else {
    tgt.set(Math.sin(t * 0.37) * 2.2, 1.5 + Math.sin(t * 0.53) * 0.4, 4 + Math.sin(t * 0.21));
    root.localToWorld(tgt);
  }

  // ---- walk blend
  walkBlend = lerp(walkBlend, walkOn ? 1 : 0, 1 - Math.exp(-dt * 4));
  const W = 5.0;
  walkPhase += dt * W * walkBlend;
  const A = 0.42;
  scroll += A * W * walkBlend * dt * 1.0;
  const fwd = V3(0, 0, 1).applyQuaternion(root.quaternion);
  groundMat.uniforms.uDir.value.set(fwd.x, fwd.z); groundMat.uniforms.uScroll.value = scroll;

  // ---- body pose
  const bob = Math.sin(t * 1.7) * 0.012 + Math.abs(Math.sin(walkPhase)) * 0.06 * walkBlend;
  hips.position.set(0, 1.04 + bob - 0.02 * walkBlend, 0);
  hips.rotation.y = Math.sin(walkPhase) * 0.1 * walkBlend;
  hips.rotation.z = Math.cos(walkPhase) * 0.04 * walkBlend;

  // head / gun aiming (computed relative to root axes)
  head.getWorldPosition(tmp); const hp = tmp.clone();
  const dh = localDir(hp, tgt);
  const yawT = Math.atan2(dh.x, dh.z), pitchT = Math.atan2(dh.y, Math.hypot(dh.x, dh.z));
  headYaw = lerp(headYaw, clamp(yawT, -1.0, 1.0), 1 - Math.exp(-dt * 5));
  headPitch = lerp(headPitch, clamp(pitchT, -0.5, 0.6), 1 - Math.exp(-dt * 5));
  gunYaw = lerp(gunYaw, clamp(yawT * 0.8, -0.5, 0.5), 1 - Math.exp(-dt * 4));
  gunPitch = lerp(gunPitch, clamp(pitchT * 0.8, -0.35, 0.45), 1 - Math.exp(-dt * 4));
  torsoYaw = lerp(torsoYaw, clamp(yawT * 0.2, -0.3, 0.3), 1 - Math.exp(-dt * 2));

  const breathe = Math.sin(t * 1.9);
  torso.rotation.set(TILT + 0.03 * breathe + 0.05 * walkBlend * Math.abs(Math.sin(walkPhase)) - recoil * 0.05, torsoYaw - Math.sin(walkPhase) * 0.12 * walkBlend, 0);
  torso.rotation.order = 'YXZ';
  chest.scale.set(1 + 0.015 * breathe, 1 + 0.01 * breathe, 1 + 0.02 * breathe);

  torso.updateMatrixWorld(true);
  // head and gun are given in root-space (yaw, pitch); convert to torso-local
  const invTorso = tmpQ.copy(torso.quaternion).invert();
  eul.set(-headPitch, headYaw, 0, 'YXZ');
  head.quaternion.copy(invTorso).multiply(tmpQ2.setFromEuler(eul));
  eul.set(-gunPitch, gunYaw, 0, 'YXZ');
  aim.quaternion.copy(invTorso).multiply(tmpQ2.setFromEuler(eul));
  aim.position.set(0.1, 0.78, 0.56);

  // recoil / flash
  recoil = Math.max(0, recoil - dt * 4.5);
  gunRoot.position.z = -0.16 * recoil * recoil;
  flashT = Math.max(0, flashT - dt * 9);
  shake = Math.max(0, shake - dt * 5);
  root.position.set((Math.random() - 0.5) * 0.02 * shake, 0, (Math.random() - 0.5) * 0.02 * shake);
  if (flashT > 0) {
    muzzleAnchor.getWorldPosition(flash.position); flash.visible = true;
    const s = (0.9 + Math.random() * 0.4) * (0.4 + flashT) * 1.6; flash.scale.set(s, s, 1); flashLight.position.copy(flash.position);
    flashLight.intensity = 18 * flashT;
  } else { flash.visible = false; flashLight.intensity = 0; }
  gunLight.intensity = 0.8 + 0.25 * Math.sin(t * 6) + recoil * 3;

  if (autoOn) { autoT -= dt; if (autoT <= 0) { fire(); autoT = 0.55 + Math.random() * 0.5; } }

  // ---- arms (IK in torso-local)
  scene.updateMatrixWorld(true);
  for (const a of arms) {
    a.anchor.getWorldPosition(tmp); torso.worldToLocal(tmp);
    ik2(a.shoulder, tmp, ARM_L1, ARM_L2, a.pole, a.el, a.end);
    a.up.set(a.shoulder, a.el); a.fo.set(a.el, tmp);
    a.elbow.position.copy(a.el);
  }

  // ---- legs (IK in root-local)
  legs.forEach((l, i) => {
    hipAnchors[i].getWorldPosition(tmp); root.worldToLocal(tmp); hipPos.copy(tmp);
    const ph = walkPhase + (i === 0 ? 0 : Math.PI);
    const dz = Math.cos(ph) * A * walkBlend, lift = Math.max(0, -Math.sin(ph)) * 0.26 * walkBlend;
    footTarget.set(l.base.x, lift, l.base.z + dz);
    l.foot.position.copy(footTarget);
    ankle.set(footTarget.x, footTarget.y + 0.24, footTarget.z - 0.02);
    ik2(hipPos, ankle, THIGH, SHIN, l.pole, l.el, l.end);
    l.th.set(hipPos, l.el); l.sh.set(l.el, ankle);
    l.knee.position.copy(l.el);
  });

  // ---- tentacles
  const ts = 1 + walkBlend * 0.6;
  for (const tt of tentacles) tt.update(t * ts);

  // ---- glow flicker
  for (const g of glowMats) {
    g.m.emissiveIntensity = g.base * (0.86 + 0.14 * Math.sin(t * 2.6 + g.ph) + (Math.random() < 0.01 ? -0.3 : 0));
  }
  muzzleDiscMat.emissiveIntensity = 3.6 * (0.8 + 0.2 * Math.sin(t * 9)) + flashT * 6;
  mouthMat.emissiveIntensity = 0.9 + 0.3 * Math.sin(t * 2.2);

  // ---- jaw
  const chew = 0.22 + 0.12 * Math.sin(t * 2.3) + 0.06 * Math.sin(t * 5.1) + flashT * 0.15;
  jaw.rotation.x = chew;

  // ---- projectiles / rings
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i]; p.life -= dt; p.m.position.addScaledVector(p.v, dt);
    if (p.life <= 0) { scene.remove(p.m); projectiles.splice(i, 1); }
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.t += dt * 3.2; const s = 1 + r.t * 5; r.m.scale.set(s, s, 1); r.m.material.opacity = Math.max(0, 1 - r.t);
    if (r.t >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); rings.splice(i, 1); }
  }

  composer.render();
  requestAnimationFrame(animate);
}
animate();
window.__creature = { scene, camera, controls, fire, root, torso, head, aim, bloom };
