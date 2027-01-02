import * as THREE from 'three';
import { track } from './telemetry.js';
import { installClipper, startClip, clipBlob, stopClip } from './clip.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { stageDef, customMap, customDef, FINAL_STAGE, HUES } from './stages.js';
import { runCredits } from './credits.js';
import { makeBeasts } from './monsters2.js';
import { scrapBuild, scrapPose, tankBuild, titanBuild } from './robots.js';
import { dressSet, floorTexture } from './scenery.js';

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
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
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

const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 80);
const BASE_FOV = 72;
camera.rotation.order = 'YXZ';
scene.add(camera);
let projSpeed = 14;

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

/* ----------------------------------------------------------------- lights */
const hemi = new THREE.HemisphereLight(0x8a94c0, 0x2a1024, 0.4); scene.add(hemi);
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
const SKIN = { h: null, s: 1, glow: null };   // per-stage enemy palette, filled once the stage is known (before the first render compiles the shaders)
function tintC(hex, bone) { const c = new THREE.Color(hex); if (SKIN.h === null) return c; const o = {}; c.getHSL(o); c.setHSL(SKIN.h + (bone ? 0.02 : 0), Math.min(1, o.s * SKIN.s * (bone ? 0.6 : 1)) , o.l); return c; }
function makeSkin(opt = {}) {
  const o = Object.assign({ flesh: 0x2e1634, bone: 0xd9cdd1, scale: 6, bias: 0.12, width: 0.07,
                            glow: 1.0, rough: 0.58, glowColor: 0xff2a16, bump: 0 }, opt);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: o.rough, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.uniforms.uFlesh = { value: o.raw ? new THREE.Color(o.flesh) : tintC(o.flesh) };
    sh.uniforms.uBone = { value: o.raw ? new THREE.Color(o.bone) : tintC(o.bone, true) };
    sh.uniforms.uGlowC = { value: new THREE.Color(SKIN.glow !== null && o.glowColor === 0xff2a16 ? SKIN.glow : o.glowColor) };
    sh.uniforms.uBump = { value: o.bump };
    sh.uniforms.uP = { value: new THREE.Vector4(o.scale, o.bias, o.width, o.glow) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSeed;\nvarying vec3 vOP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position + aSeed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; uniform float uBump; uniform float uTime; uniform vec3 uFlesh; uniform vec3 uBone; uniform vec3 uGlowC; uniform vec4 uP;
        vec3 h33(vec3 p){ p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453); }
        vec3 pertN(vec3 sp, vec3 sn, vec2 dH, float fd){
          vec3 sx=normalize(dFdx(sp)), sy=normalize(dFdy(sp)); vec3 r1=cross(sy,sn), r2=cross(sn,sx);
          float det=dot(sx,r1)*fd; vec3 g=sign(det)*(dH.x*r1+dH.y*r2); return normalize(abs(det)*sn-g);
        }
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
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uBump > 0.0) {
          vec3 q1 = vor(vOP*uP.x*3.2), q2 = vor(vOP*uP.x*11.0);
          float sc = smoothstep(0.0, 0.55, q1.x) ;
          float bh = (1.0 - sc) * 1.0 + 0.55*(1.0 - smoothstep(0.0, 0.35, q2.x)) + 0.5*vBm;
          vec2 dH = vec2(dFdx(bh), dFdy(bh)) * uBump;
          normal = pertN(-vViewPosition, normal, dH, faceDirection);
        }`)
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
  scene.add(p); projectiles.push({ m: p, v: _md.clone().multiplyScalar(projSpeed), life: 1.6 });
  const rg = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.13, 32), new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
  rg.position.copy(_mp); rg.quaternion.copy(_mq); scene.add(rg); rings.push({ m: rg, t: 0 });
  recoil = 1; flashT = 1; shake = 1;
}

/* =========================================================================
   FPS GAME (everything below is new; the creature model above is shared)
   ========================================================================= */
const $ = id => document.getElementById(id);
const ARENA_R = 15;
const canvas = renderer.domElement;
tentacles.forEach(t => { t.wave0 = t.wave; });

const pillars = [];
/* =========================================================================
   DERELICT SHIP: maze, collision, line of sight, flow field, geometry, dressing
   ========================================================================= */
const CS = 3.5; let WH = 3.3;
/* try-outs that are never saved: fps.html#set=warehouse / ground / final, or #try=25 for any stage */
const HASH = location.search + location.hash, TRYSET = (/[?&#]set=(warehouse|ground|final)\b/.exec(HASH) || [])[1] || null;
const TRYN = TRYSET === 'warehouse' ? 4 : TRYSET === 'ground' ? 7 : TRYSET === 'final' ? FINAL_STAGE : +(/[?&#]try=(\d+)/.exec(HASH) || [])[1] || 0;
const CUSTOM = customMap() || (TRYN ? { trial: true, level: TRYN } : null);   // a map from the editor (address ends in #custom): played with its own level, never saved as progress
const STAGE = CUSTOM ? Math.max(1, CUSTOM.level | 0 || 1) : Math.max(1, (+localStorage.getItem('c3d.stage') || 1) | 0);
const BASE = TRYN || !CUSTOM ? stageDef(STAGE) : customDef(CUSTOM);
/* the setting changes with every third deck, between boss fights: ship, warehouse, open ground, and round again; the last fight is under the sky.  Maps from the editor stay aboard. */
const setFor = n => n >= FINAL_STAGE ? 'ground' : [null, 'warehouse', 'ground'][Math.floor((n - 1) / 3) % 3];
const SD = { ...BASE, set: BASE.custom ? null : setFor(STAGE) };
const RUIN = Math.min(2, Math.max(0, Math.floor((STAGE - 1) / 3) - 1) * 2 / 14);   // warehouse and ground: 0 tidy (stages 4-6), a step worse with every third stage, 2 = fallen (from stage 49)
const RUINB = Math.round(RUIN);
if (SD.set) WH = STAGE >= FINAL_STAGE ? 11 : 6.4;   // both are far taller than a ship's corridor
/* INFESTATION: the ship is clean at first and is taken over by the creatures as the stages go on.  0 up to stage 4, full at stage 36 and after.
   The whole scene is rebuilt on every stage (the page reloads), so this one number decides the wall/floor textures, the tints, the fog and the growths. */
const ROBO = !!SD.robot;   // a machine deck: only robots, and none of the rot
const INF = ROBO ? 0 : Math.max(0, Math.min(1, (STAGE - 4) / 44)), INFQ = INF * INF * (3 - 2 * INF);
/* Two ways the ship is taken: BLOOD (odd stages) and deep green MOSS (even stages).  Nothing white or silver is left once it has set in. */
const INFBLOOD = STAGE % 2 === 1 || SD.id === 'hold';        // the last hold is lit red-brown so the dragon keeps its own colours
const IP = INFBLOOD
  ? { wash: '120,24,36', wash2: '70,12,24', mult: '230,84,100', vein: ['70,10,25', '170,36,52'], blob: '96,18,34', blobHi: '214,120,128', wall: 0xd08090, floor: 0xc07080, ceil: 0xa86070, fog: 0x240508, hemi: 0xb03048, ground: 0x4a0a14,
      flesh: 0x4a1220, bone: 0xd8a0a4, glow: 0xff3050, slime: 0x5a1a24, slimeE: 0x3a0810, goo: 0x2a0710, gooE: 0x2a0408, lamp: 0xff3a24, lampL: 0xff2a1a }
  : { wash: '26,60,24', wash2: '10,34,12', mult: '120,190,84', vein: ['14,40,14', '60,110,36'], blob: '38,84,30', blobHi: '120,176,80', wall: 0x7a9a68, floor: 0x6a8a58, ceil: 0x587a48, fog: 0x061406, hemi: 0x58a040, ground: 0x143a0c,
      flesh: 0x1c3a14, bone: 0x9ab070, glow: 0x9aff40, slime: 0x2a4a1a, slimeE: 0x0c2406, goo: 0x0e2408, gooE: 0x0a1c04, lamp: 0x9aff30, lampL: 0x7aff20 };
if (SD.theme.skin) { const K = SD.theme.skin; SKIN.h = K.h; SKIN.s = K.s; SKIN.glow = K.glow; for (const g of [glowA, glowB, glowC]) g.emissive.setHex(K.glow); }   // everything stage-specific comes from stages.js
const TWIN = !!SD.twin;                                       // two mid-bosses guard the door: the usual one and THE FOG
const MW = SD.size.w, MH = SD.size.h;                          // the map need not be square
const grid = new Uint8Array(MW * MH);                         // 0 open, 1 wall, 2 locked door
const HALL = SD.rects.hall, REACT = SD.rects.react, SPAWN = SD.rects.spawn;
const CX = (SPAWN.x0 + SPAWN.x1) >> 1, SZ = (SPAWN.z0 + SPAWN.z1) >> 1, HZ = (HALL.z0 + HALL.z1) >> 1;   // centre column of the key rooms, start row, hall centre row
const HX = (HALL.x0 + HALL.x1) >> 1;   // the guard's column
const RX = SD.layout.rows && SD.layout.rows[REACT.z1 + 1].indexOf('D') >= 0 ? SD.layout.rows[REACT.z1 + 1].indexOf('D') : (REACT.x0 + REACT.x1) >> 1;   // the last door and the last room
const DOOR = { cx: RX, cz: REACT.z1 + 1 };
const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const G = (x, z) => (x < 0 || z < 0 || x >= MW || z >= MH) ? 1 : grid[z * MW + x];
const cellCenter = (cx, cz) => V3((cx + 0.5) * CS, 0, (cz + 0.5) * CS);
const solidAt = (x, z) => G(Math.floor(x / CS), Math.floor(z / CS)) !== 0;
const inRectW = (p, r) => { const cx = Math.floor(p.x / CS), cz = Math.floor(p.z / CS); return cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1; };
const MK = SD.mid || 0, MIDNAME = ['BRUTE', 'GORGER', 'PALE THING', 'SKIN-WALKER', 'BUTTERFLY', 'MB-07 WALKER'][MK];   // which mid-boss this stage has
const SM = 1 + 0.18 * (STAGE - 1), BRAID = SD.layout.braid || 0.9;   // stage 1 is almost open; later stages grow more mazelike and tougher
let mseed = 1337; const mr = () => { mseed = (mseed * 16807) % 2147483647; return (mseed - 1) / 2147483646; };
const deadEnds = [], spawnCells = [], openCells = [];
const secrets = [], secretAt = new Set();   // hidden panels: a cracked wall slab that slides away when shot or blown up

/* ROUTE DECKS: shut gates, the switches that open them, creatures waiting behind a gate, and an authored cracked panel. */
const ROUTE = !!SD.layout.route, gates = [], switches = [], dens = [];
const SKY = new Set(SD.set ? [] : SD.layout.sky || []);   // cells with a glass roof
let CH = null;   // ceiling height of every cell: tall rooms come from layout.high (the warehouse and open decks are tall everywhere)
const ceilAt = (x, z) => (CH && CH[Math.floor(z / CS) * MW + Math.floor(x / CS)]) || WH;
function buildHeights() {
  CH = new Float32Array(MW * MH).fill(WH);
  if (SD.set) return;
  for (const [x0, z0, x1, z1, h] of SD.layout.high || []) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const v = grid[z * MW + x]; if (v === 0 || v === 3 || gates.some(g => g.cx === x && g.cz === z)) CH[z * MW + x] = h; }   // gates, doors and panels stay low, under a lintel
}
function loadAscii() {   // a hand-authored map from stages.js
  const rows = SD.layout.rows;
  for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
    const c = rows[z][x]; grid[z * MW + x] = c === '#' ? 1 : c === 'D' ? 2 : c === '~' ? 3 : 0;   // 3 = open space: not walkable, but seen and shot across
    if (!ROUTE) continue;
    if (c === 'a' || c === 'b' || c === 'c') gates.push({ cx: x, cz: z, key: c, mesh: null, lamp: null, t: 0 });
    else if (c === 'A' || c === 'B' || c === 'C') switches.push({ cx: x, cz: z, key: c.toLowerCase(), type: (SD.layout.goals || {})[c.toLowerCase()] || 'switch', done: false, lamp: null, items: [], t: 0, wave: null, spawnT: 0 });
    else if (c === 'm') dens.push([x, z]);
    else if (c === 'x') { const [dx, dz] = dirs4.find(([i, j]) => rows[z + j] && rows[z + j][x + i] === 'h') || [1, 0]; secretAt.add(z * MW + x); secrets.push({ cx: x, cz: z, px: x + dx, pz: z + dz, dx, dz, hp: 5, open: false, t: 0, mesh: null }); }
  }
}
/* after the spots are picked with everything open: shut the gates and the cracked panel */
function shutRoute() {
  if (!ROUTE) return;
  switches.sort((a, b) => a.key.localeCompare(b.key));
  for (const g of gates) grid[g.cz * MW + g.cx] = 2;
  for (const sc of secrets) grid[sc.cz * MW + sc.cx] = 2;
  const taken = new Set([...dens, ...gates.map(g => [g.cx, g.cz]), ...switches.map(w => [w.cx, w.cz]), ...secrets.map(q => [q.px, q.pz])].map(([x, z]) => z * MW + x));
  for (const arr of [spawnCells, openCells, deadEnds]) for (let i = arr.length - 1; i >= 0; i--) { const k = arr[i][1] * MW + arr[i][0]; if (taken.has(k) || grid[k] !== 0) arr.splice(i, 1); }
}
const nextSwitch = () => switches.find(w => !w.done);
function buildRoute() {
  if (!ROUTE) return;
  buildZones();
  const slabM = new THREE.MeshStandardMaterial({ color: 0x34343c, metalness: 0.85, roughness: 0.4 }), hazM = new THREE.MeshStandardMaterial({ color: 0xa88410, roughness: 0.6 }), bodyM = new THREE.MeshStandardMaterial({ color: 0x2b282f, metalness: 0.8, roughness: 0.45 });
  for (const g of gates) {
    const m = new THREE.Group(); m.position.copy(cellCenter(g.cx, g.cz));
    const beside = (i, j) => gates.some(q => q.key === g.key && q.cx === g.cx + i && q.cz === g.cz + j);
    if (!beside(1, 0) && !beside(-1, 0) && (beside(0, 1) || beside(0, -1) || (G(g.cx - 1, g.cz) !== 1 && G(g.cx + 1, g.cz) !== 1))) m.rotation.y = Math.PI / 2;   // the passage runs east-west
    // a barred gate: you see where you are going to be long before you can go there
    g.col = (keyCol[g.key] || { c: 0xff1408 }).c; g.lamp = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: g.col, emissiveIntensity: 3 });
    for (let x = -CS / 2 + 0.22; x < CS / 2; x += 0.44) { const bar = box(0.09, WH, 0.09, slabM); bar.position.set(x, WH / 2, 0); m.add(bar); }
    for (const y of [0.12, 1.15, WH - 0.12]) { const rail = box(CS - 0.02, 0.2, 0.2, y < 0.5 ? hazM : slabM); rail.position.y = y; m.add(rail); if (y > 0.5 && y < 2) { const band = box(CS - 0.04, 0.1, 0.24, g.lamp); band.position.y = y + 0.24; band.castShadow = false; m.add(band); const band2 = band.clone(); band2.position.y = y - 0.24; m.add(band2); } }
    for (const s of [-1, 1]) { const l = box(0.7, 0.07, 0.24, g.lamp); l.position.set(s * 0.8, 1.15, 0); l.castShadow = false; m.add(l); }
    scene.add(m); g.mesh = m;
  }
  for (const w of switches) buildGoal(w, bodyM);
  buildLift();
}
/* ---- LOCKS: what opens a door differs from door to door.  switch: walk to the post.  purge: the room locks down, kill everything that comes out.
   hold: stand in the ring while the uplink runs.  cells: gather three power cells.  relays: shoot out three boxes on the walls. */
const HOLD_TIME = 12;
function goalSpots(w, onWall) {   // three places, far apart, in the stretch this lock belongs to
  const zone = [...new Set(switches.map(q => q.key))].indexOf(w.key);
  const busy = new Set([...gates, ...switches].map(o => o.cz * MW + o.cx));
  const inR = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  let all = [];
  for (const test of [v => v === zone, v => v >= 0 && v <= zone]) {
    all = [];
    for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
      const k = z * MW + x; if (grid[k] !== 0 || busy.has(k) || !test(secZone[k]) || [SPAWN, HALL, REACT].some(r => inR(r, x, z))) continue;
      const side = dirs4.find(([i, j]) => G(x + i, z + j) === 1); if (onWall && !side) continue;
      all.push({ cx: x, cz: z, side });
    }
    if (all.length >= 12) break;
  }
  const out = [], far = p => Math.min(Math.hypot(p.cx - w.cx, p.cz - w.cz), ...out.map(q => Math.hypot(p.cx - q.cx, p.cz - q.cz)));
  while (out.length < 3 && all.length) { let best = all[0], d = -1; for (const p of all) { const v = far(p); if (v > d) { d = v; best = p; } } out.push(best); all.splice(all.indexOf(best), 1); }
  return out;
}
function buildGoal(w, bodyM) {
  const c = cellCenter(w.cx, w.cz);
  w.col = (keyCol[w.key] || { c: 0xffb020 }).c; w.lamp = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: w.col, emissiveIntensity: 3 });
  w.glow = new THREE.PointLight(w.col, 22, 15, 1.4); w.glow.position.set(c.x, WH - 0.7, c.z); scene.add(w.glow);   // a landmark: the warm room is the one to reach
  if (w.type === 'cells' || w.type === 'relays') {
    for (const p of goalSpots(w, w.type === 'relays')) {
      const at = cellCenter(p.cx, p.cz), g = new THREE.Group(), lamp = w.lamp.clone(), it = { g, lamp, done: false, hp: 6 };
      if (w.type === 'cells') {
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), lamp); core.position.y = 1.1; g.add(core); it.core = core;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6, 8, 1, true), new THREE.MeshBasicMaterial({ color: w.col, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); beam.position.y = 3; g.add(beam); it.beam = beam;
        g.position.copy(at);
      } else {
        const [dx, dz] = p.side; g.position.set(at.x + dx * (CS / 2 - 0.14), 0, at.z + dz * (CS / 2 - 0.14)); g.rotation.y = Math.atan2(-dx, -dz);
        const back = box(1.1, 1.3, 0.22, bodyM); back.position.y = 1.55; g.add(back);
        const eye = box(0.6, 0.7, 0.14, lamp); eye.position.set(0, 1.55, 0.16); eye.castShadow = false; g.add(eye);
      }
      it.x = g.position.x; it.z = g.position.z; scene.add(g); w.items.push(it);
    }
    if (w.items.length) return;
    w.type = 'switch';   // nowhere to put them: fall back to a plain switch
  }
  const [dx, dz] = w.type === 'switch' ? dirs4.find(([i, j]) => G(w.cx + i, w.cz + j) === 1) || [0, -1] : [0, 0];
  const m = new THREE.Group(); m.position.set(c.x + dx * (CS / 2 - 0.35), 0, c.z + dz * (CS / 2 - 0.35)); m.rotation.y = dx || dz ? Math.atan2(-dx, -dz) : 0;
  const post = box(0.8, 1.15, 0.45, bodyM); post.position.y = 0.58; m.add(post);
  const pad = box(0.55, 0.3, 0.08, w.lamp); pad.position.set(0, 1.28, 0.1); pad.castShadow = false; m.add(pad);
  const sign = box(0.9, 0.12, 0.06, w.lamp); sign.position.set(0, 2.4, -0.05); sign.castShadow = false; m.add(sign);
  if (w.type === 'ambush' || w.type === 'blackout') { const knob = mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.16, 18), w.lamp, false); knob.position.set(0, 1.22, 0); m.add(knob); buildFight(w, bodyM); }
  if (w.type === 'hold') for (const r of [3.3, 2.9]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 6, 48), w.lamp); ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; m.add(ring); }
  addProp(m.position.x, m.position.z, 0.35); scene.add(m);
}
const waveAlive = w => (w.wave || []).filter(e => !e.dead && (infected.includes(e) || oddities.includes(e)));
function goalWave(w, n) {   // creatures come out around the lock, never on top of the player
  const c = cellCenter(w.cx, w.cz), spots = [];
  for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    const x = w.cx + dx, z = w.cz + dz; if (Math.max(Math.abs(dx), Math.abs(dz)) < 2 || G(x, z) !== 0) continue;
    const p = cellCenter(x, z); if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) > 6 && losClear(p.x, p.z, c.x, c.z)) spots.push(p);
  }
  const out = [];
  for (let i = 0; i < n && spots.length; i++) {
    const p = spots.splice(Math.floor(Math.random() * spots.length), 1)[0];
    const e = ROBO ? spawnOdd('scrap', p) : spawnInfected(i % 3 === 1 ? 'runner' : 'walker', p);
    if (e) { if (!ROBO) alertInfected(e); out.push(e); }
  }
  return out;
}
/* ---- SET-PIECE FIGHTS.  Never hopeless: you choose the moment, the drums stand where the trouble comes from, and there is ammo by the button. */
function fightSpots(w, n) {   // floor cells around the button, spread as far apart as they go; against a wall where there is one, else a gate that stands by itself
  const c = cellCenter(w.cx, w.cz), busy = new Set([...gates, ...switches].map(o => o.cz * MW + o.cx));
  let all = [];
  for (const [reach, near, sight] of [[7, 3, true], [8, 2, true], [9, 2, false]]) {
    all = [];
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const x = w.cx + dx, z = w.cz + dz; if (x < 1 || z < 1 || x >= MW - 1 || z >= MH - 1 || Math.max(Math.abs(dx), Math.abs(dz)) < near || grid[z * MW + x] !== 0 || busy.has(z * MW + x)) continue;
      if (secZone.length && secZone[z * MW + x] !== secZone[w.cz * MW + w.cx]) continue;
      const wall = dirs4.find(([i, j]) => G(x + i, z + j) === 1), side = wall || (Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)]);
      const p = cellCenter(x, z); if (!sight || losClear(p.x, p.z, c.x, c.z)) all.push({ cx: x, cz: z, side, p, wall: !!wall });
    }
    if (all.length >= 14) break;
  }
  const out = [], far = q => Math.min(Math.hypot(q.cx - w.cx, q.cz - w.cz), ...out.map(o => Math.hypot(q.cx - o.cx, q.cz - o.cz)));
  while (out.length < n && all.length) { let best = all[0], d = -1; for (const q of all) { const v = far(q) + (q.wall ? 0.6 : 0); if (v > d) { d = v; best = q; } } if (far(best) < 1.4) break; out.push(best); all.splice(all.indexOf(best), 1); }
  return out;
}
function buildFight(w, bodyM) {
  w.doors = fightSpots(w, 6); if (w.doors.length < 3) { w.type = 'purge'; return; }
  const holeM = new THREE.MeshBasicMaterial({ color: 0x1a0200, toneMapped: false }), leafM = new THREE.MeshStandardMaterial({ color: 0x3a3c46, metalness: 0.85, roughness: 0.4 });
  w.doors.forEach((o, i) => {
    const [dx, dz] = o.side, g = new THREE.Group(); g.position.set(o.p.x + dx * (CS / 2 - 0.1), 0, o.p.z + dz * (CS / 2 - 0.1)); g.rotation.y = Math.atan2(-dx, -dz);
    if (w.type === 'ambush') {
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6), holeM); hole.position.set(0, 1.3, 0.02); g.add(hole);
      o.leaf = new THREE.Group(); o.leaf.position.z = 0.08; g.add(o.leaf);
      const panel = box(2.2, 2.6, 0.08, leafM); panel.position.y = 1.3; o.leaf.add(panel);
      for (let k = 0; k < 5; k++) { const rib = box(2.24, 0.09, 0.12, k % 2 ? bodyM : w.lamp); rib.position.set(0, 0.3 + k * 0.5, 0); rib.castShadow = false; o.leaf.add(rib); }
      for (const s of [-1, 1]) { const post = box(0.16, 2.8, 0.2, bodyM); post.position.set(s * 1.2, 1.4, 0.08); g.add(post); }
      const lamp = box(0.7, 0.14, 0.12, w.lamp); lamp.position.set(0, 2.82, 0.1); lamp.castShadow = false; g.add(lamp);
      scene.add(g);
    }
    if (i % 2 === 0 || w.type === 'blackout') { const t = { x: -dz, z: dx }, x = o.p.x + dx * 1.0 + t.x * 1.45, z = o.p.z + dz * 1.0 + t.z * 1.45; const bx = G(Math.floor(x / CS), Math.floor(z / CS)) === 0 ? x : o.p.x + dx * 1.0, bz = bx === x ? z : o.p.z + dz * 1.0; if (!barrels.some(q => Math.hypot(q.x - bx, q.z - bz) < 2)) makeBarrel(bx, bz); }
  });
}
function clearEyes(w) { for (const q of w.eyes || []) { scene.remove(q.s); q.s.material.dispose(); } w.eyes = []; }
function fightSpawn(w, p, i) {
  const e = ROBO ? spawnOdd('scrap', p) : spawnInfected(i % 4 === 3 ? 'runner' : 'walker', p);
  if (!e) return; if (!ROBO) alertInfected(e); w.wave.push(e);
  if (w.type === 'blackout') { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, color: 0xff3418, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false })); s.scale.setScalar(0.55); scene.add(s); w.eyes.push({ s, e }); }
}
function startFight(w) {
  w.on = true; w.wave = []; w.round = 0; w.spawnT = 0.9; w.eyes = w.eyes || [];
  const c = cellCenter(w.cx, w.cz);
  for (const [type, ox] of [['pack', -1.2], ['shells', 1.2]]) { const x = c.x + ox; if (G(Math.floor(x / CS), w.cz) === 0) makeLoot(type, x, c.z, true); }
  sfx.klaxon(1); sfx.door(); camShake = Math.max(camShake, 0.5);
  toast(w.type === 'ambush' ? 'EVERY GATE IS OPENING  //  LET THEM GATHER, THEN SHOOT THE DRUMS' : 'THEY ARE ALL AROUND YOU  //  FIRE AND DRUMS LIGHT THE ROOM', 3400);
}
function runFight(w, dt, d) {
  if (!w.on) { if (d < 2.1) startFight(w); return; }
  w.spawnT -= dt; const alive = waveAlive(w);
  const rounds = w.type === 'ambush' ? 3 : 1;
  if (w.round < rounds && (w.spawnT <= 0 || (w.round > 0 && alive.length <= 2 && w.spawnT < 5))) {
    if (w.type === 'ambush') w.doors.slice(0, LATE ? 4 : 6).forEach((o, i) => { const [dx, dz] = o.side; fightSpawn(w, V3(o.p.x + dx * 0.7, 0, o.p.z + dz * 0.7), i + w.round); sfx.thud(0.4); });
    else { const free = [...w.doors, ...fightSpots(w, 14)].filter(o => Math.hypot(o.p.x - player.pos.x, o.p.z - player.pos.z) > 6); for (let i = 0; i < Math.min(LATE ? 8 : 12, free.length); i++) fightSpawn(w, V3(free[i].p.x, 0, free[i].p.z), i); }
    w.round++; w.spawnT = 8;
  } else if (w.round >= rounds && !alive.length) { clearEyes(w); pressSwitch(w); }
}
/* the lights of a blackout deck: out as you come near, back when it is clear.  Muzzle flash, blasts and burning drums light it for a moment. */
let baseExp = null, dim = 1;
function tickFight(dt) {
  const w = nextSwitch();
  if (w && w.type === 'ambush' && w.on) for (const o of w.doors) o.leaf.position.y = Math.min(2.55, o.leaf.position.y + dt * 3);
  if (w && w.eyes) for (const q of w.eyes) { q.s.visible = !q.e.dead; q.s.position.set(q.e.pos.x, (q.e.sc || 1) * 1.6, q.e.pos.z); }
  const c = w && w.type === 'blackout' && cellCenter(w.cx, w.cz), dark = c && state === 'play' && (w.on || Math.hypot(c.x - player.pos.x, c.z - player.pos.z) < 17);
  if (baseExp === null) { if (!dark) return; baseExp = renderer.toneMappingExposure; }
  dim += ((dark ? 0.13 : 1) - dim) * Math.min(1, dt * 5);
  const flash = dark ? Math.max(0.55 * Math.max(0, vmFlashT), 0.8 * Math.max(0, burstT), fires.length ? 0.6 : 0) : 0;
  renderer.toneMappingExposure = baseExp * Math.min(1, dim + flash);
  if (!dark && dim > 0.995) { renderer.toneMappingExposure = baseExp; baseExp = null; dim = 1; }
}
function runGoal(w, dt) {
  const c = cellCenter(w.cx, w.cz), d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
  if (w.type === 'switch') { if (d < 2.1) pressSwitch(w); return; }
  if (w.type === 'ambush' || w.type === 'blackout') { runFight(w, dt, d); return; }
  if (w.type === 'purge') {
    if (!w.wave) { if (d < 4 || (d < 14 && losClear(player.pos.x, player.pos.z, c.x, c.z))) { w.wave = goalWave(w, Math.min(10, 4 + Math.floor(STAGE / 6))); toast('LOCKDOWN // CLEAR THE ROOM', 2400); sfx.door(); sfx.thud(); } }
    else if (!waveAlive(w).length) pressSwitch(w);
    return;
  }
  if (w.type === 'hold') {
    if (d < 3.4) {
      if (!w.t) { toast('UPLINK STARTED // HOLD YOUR GROUND', 2200); sfx.swap(); }
      w.t += dt; w.spawnT -= dt;
      if (w.spawnT <= 0) { w.spawnT = 4; w.wave = waveAlive(w); if (w.wave.length < 4) w.wave.push(...goalWave(w, 2)); }
      if (w.t >= HOLD_TIME) pressSwitch(w);
    }
    return;
  }
  for (const it of w.items) {
    if (it.done) continue;
    if (w.type === 'cells') {
      it.core.rotation.y += dt * 2;
      if (Math.hypot(it.x - player.pos.x, it.z - player.pos.z) < 1.8) { it.done = true; it.g.visible = false; sfx.swap(); addScore(100); }
    }
  }
  if (w.items.every(it => it.done)) pressSwitch(w);
}
function relayDamage(it, dmg) {
  it.hp -= dmg; if (it.hp > 0) return;
  it.done = true; it.lamp.emissive.setHex(0x222222); sfx.thud(); camShake = Math.max(camShake, 0.3); addScore(100);
}
function relayShot(hit) {
  const w = nextSwitch(); if (!w || w.type !== 'relays' || hit.y > 3.4) return;
  for (const it of w.items) if (!it.done && Math.hypot(it.x - hit.x, it.z - hit.z) < 1.2) { spark(hit, 0.35, w.col); sfx.hit(false); relayDamage(it, 1); }
}
function relayBlast(pos) { const w = nextSwitch(); if (w && w.type === 'relays') for (const it of w.items) if (!it.done && Math.hypot(it.x - pos.x, it.z - pos.z) < 5) relayDamage(it, 6); }
function goalPoint(w) {   // where the map marker sends the player
  const near = a => a.sort((p, q) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z) - Math.hypot(q.x - player.pos.x, q.z - player.pos.z))[0];
  if (w.items.length) return near(w.items.filter(it => !it.done)) || null;
  if ((w.type === 'purge' || w.on) && w.wave) { const e = near(waveAlive(w).map(q => q.pos)); if (e) return e; }
  return cellCenter(w.cx, w.cz);
}
function goalText(w) {
  const got = w.items.filter(it => it.done).length;
  if (w.type === 'purge') return w.wave ? 'LOCKDOWN // ' + waveAlive(w).length + ' LEFT' : 'THE WAY IS SHUT // FIND THE LOCKDOWN ROOM';
  if (w.type === 'ambush') return w.on ? 'AMBUSH // WAVE ' + Math.max(1, w.round) + ' / 3 // ' + waveAlive(w).length + ' LEFT' : 'THE WAY IS SHUT // FIND THE RED BUTTON';
  if (w.type === 'blackout') return w.on ? 'BLACKOUT // ' + waveAlive(w).length + ' LEFT' : 'THE WAY IS SHUT // FIND THE BREAKER';
  if (w.type === 'hold') return w.t ? 'UPLINK ' + Math.min(100, Math.floor(w.t / HOLD_TIME * 100)) + '% // STAY IN THE RING' : 'THE WAY IS SHUT // HOLD THE UPLINK RING';
  if (w.type === 'cells') return 'THE WAY IS SHUT // POWER CELLS ' + got + ' / ' + w.items.length;
  if (w.type === 'relays') return 'THE WAY IS SHUT // SHOOT THE RELAYS ' + got + ' / ' + w.items.length;
  return 'THE WAY IS SHUT // FIND THE SWITCH';
}
/* the landmark of a tall room: its middle block burns from floor to ceiling, so it is seen over everything and tells where you are */
function buildCores() {
  if (SD.set) return;
  const col = (SD.skin && SD.skin.glow) || 0x40c8ff, lamp = new THREE.MeshBasicMaterial({ color: col, toneMapped: false }), rib = new THREE.MeshStandardMaterial({ color: 0x2c2e36, metalness: 0.85, roughness: 0.4 });
  lamp.color.multiplyScalar(1.5);
  for (const [x0, z0, x1, z1] of SD.layout.cores || []) {
    const w = (x1 - x0 + 1) * CS, d = (z1 - z0 + 1) * CS, x = x0 * CS + w / 2, z = z0 * CS + d / 2, h = ceilAt(x0 * CS - 1, z0 * CS - 1);
    for (let y = 1.4; y < h - 0.5; y += 2.2) { const band = box(w + 0.16, 0.14, d + 0.16, lamp); band.position.set(x, y, z); band.castShadow = false; scene.add(band); }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const post = box(0.42, h, 0.42, rib); post.position.set(x + sx * w / 2, h / 2, z + sz * d / 2); scene.add(post); }
    for (const s of [-1, 1]) { const l = new THREE.PointLight(col, 60, 30, 1.3); l.position.set(x, Math.min(h - 1, 6), z + s * (d / 2 + 1.5)); scene.add(l); }
  }
}
/* ---- DECK COLOURS: every section of a route deck has its own colour.  The switch you need and the door it opens wear it, so do the lamps,
   the light strips along the floor and the air itself.  Sections are found by opening the gates one after another from the start. */
const DECK_COLOURS = [{ name: 'RED', c: 0xff3020 }, { name: 'BLUE', c: 0x2080ff }, { name: 'YELLOW', c: 0xffb400 }];
/* ---- THE LIFT: a car at the end of one deck and its twin at the start of the next, with rock between.  The shutter shuts behind you,
   you are carried from one car to the other while nothing can be seen, and the far shutter opens on a deck you have not been on. */
const LIFT = (ROUTE && SD.layout.lift) || null;
function liftLink(x, z) {   // for path-finding: the other car's row, or null
  if (!LIFT || x !== LIFT.x) return null;
  if (z === LIFT.low || z === LIFT.low + 1) return z - LIFT.dz;
  return z === LIFT.high || z === LIFT.high + 1 ? z + LIFT.dz : null;
}
const ride = { state: 'idle', t: 0, open: 0, run: 0, dip: 0, moved: false, floor: 0, door: null, exit: null, back: null, panels: {}, shaft: null, shut: 0, out: 0 };
function liftCanvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function buildLift() {
  if (!LIFT) return;
  /* the shaft as seen through the cage: girders, lamps and guide rails.  Sliding this picture down is what says "up" */
  ride.shaft = liftCanvas(256, 256, (g, w, h) => {
    g.fillStyle = '#121318'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2d35'; for (const x of [26, 214]) g.fillRect(x, 0, 16, h);
    g.fillStyle = '#4a4d58'; g.fillRect(0, 18, w, 22); g.fillStyle = '#c99a10'; for (let x = -20; x < w; x += 36) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 18, 40); g.lineTo(x + 36, 56); g.lineTo(x + 18, 56); g.fill(); }
    g.fillStyle = '#ffd27a'; g.fillRect(70, 142, 116, 26); g.fillStyle = '#fff3d0'; g.fillRect(78, 148, 100, 14);
  });
  ride.shaft.wrapS = ride.shaft.wrapT = THREE.RepeatWrapping;
  const shaftM = new THREE.MeshBasicMaterial({ map: ride.shaft, toneMapped: false });
  const signM = new THREE.MeshBasicMaterial({ map: liftCanvas(256, 96, g => {
    g.fillStyle = '#08090c'; g.fillRect(0, 0, 256, 96); g.fillStyle = '#ffd27a';
    g.beginPath(); g.moveTo(48, 20); g.lineTo(78, 72); g.lineTo(18, 72); g.fill();
    g.font = "900 50px Impact, 'Arial Black', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LIFT', 160, 50);
  }), toneMapped: false });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8d98, metalness: 0.75, roughness: 0.35 }), frame = new THREE.MeshStandardMaterial({ color: 0x23242a, metalness: 0.8, roughness: 0.5 }), haz = new THREE.MeshStandardMaterial({ color: 0xc99a10, roughness: 0.55 });
  const cx = (LIFT.x + 0.5) * CS;
  const panel = (x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(CS, WH), shaftM); m.position.set(x, WH / 2, z); m.rotation.y = ry; scene.add(m); return m; };
  const gate = z => {   // two cage leaves that part to the sides
    const leaves = [-1, 1].map(s => {
      const leaf = new THREE.Group(); leaf.position.set(cx + s * CS / 4, 0, z); scene.add(leaf);
      for (let x = -CS / 4 + 0.12; x < CS / 4; x += 0.3) { const bar = box(0.07, WH - 0.5, 0.06, steel); bar.position.set(x, (WH - 0.5) / 2, 0); leaf.add(bar); }
      for (const y of [0.1, 1.15, WH - 0.55]) { const rail = box(CS / 2, 0.14, 0.1, y === 1.15 ? haz : frame); rail.position.y = y; leaf.add(rail); }
      return { leaf, s };
    });
    return open => { for (const l of leaves) l.leaf.position.x = cx + l.s * (CS / 4 + open * (CS / 2 - 0.1)); };
  };
  const doorway = (z, face) => {   // what tells you, from down the corridor, that this is a lift
    for (const s of [-1, 1]) { const post = box(0.3, WH, 0.3, haz); post.position.set(cx + s * (CS / 2 + 0.15), WH / 2, z); scene.add(post); }
    const top = box(CS + 0.9, 0.45, 0.34, frame); top.position.set(cx, WH - 0.22, z); scene.add(top);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.79), signM); sign.position.set(cx, WH - 0.5, z + face * 0.2); sign.rotation.y = face > 0 ? 0 : Math.PI; scene.add(sign);
    const light = new THREE.PointLight(0xffd27a, 14, 10, 1.4); light.position.set(cx, WH - 0.6, z + face * 1.2); scene.add(light);
  };
  for (const [name, top] of [['low', LIFT.low], ['high', LIFT.high]]) {
    for (const s of [-1, 1]) for (const k of [0, 1]) panel(cx + s * (CS / 2 - 0.04), (top + k + 0.5) * CS, -s * Math.PI / 2);
    ride.panels[name] = panel(cx, top * CS + 0.04, 0);
    const light = new THREE.PointLight(0xffd8a0, 4, 11, 1.4); light.position.set(cx, WH - 0.4, (top + 1) * CS); scene.add(light);
  }
  doorway((LIFT.low + 2) * CS + 0.16, 1); doorway(LIFT.high * CS - 0.16, -1);
  ride.door = gate((LIFT.low + 2) * CS - 0.08); ride.back = gate((LIFT.high + 2) * CS - 0.08); ride.exit = gate(LIFT.high * CS + 0.2);
  gate(LIFT.low * CS + 0.2);   // the far side of the lower car, the same as the one you leave by upstairs
  ride.shut = (LIFT.low + 2) * MW + LIFT.x; ride.out = (LIFT.high - 1) * MW + LIFT.x;
  resetLift();
}
function resetLift() {
  if (!LIFT) return;
  grid[ride.shut] = 2; grid[ride.out] = 2;
  ride.state = 'idle'; ride.t = 0; ride.open = 0; ride.run = 0; ride.dip = 0; ride.moved = false; ride.floor = 0;
  ride.door(0); ride.back(0); ride.exit(0); ride.panels.high.visible = true; ride.shaft.offset.y = 0;
}
function updateLift(dt) {
  if (!LIFT || state !== 'play') return;
  const p = player.pos, off = Math.abs(p.x - (LIFT.x + 0.5) * CS);
  if (ride.state === 'idle') {   // the doors part as you come up to them
    const near = off < 6 && p.z < (LIFT.low + 2) * CS + 9 && p.z > LIFT.low * CS;
    if (near && ride.open === 0) { sfx.door(); toast('LIFT // STEP IN', 2200); }
    ride.open = clamp(ride.open + (near ? dt : -dt) / 0.9, 0, 1); ride.door(ride.open); grid[ride.shut] = ride.open > 0.85 ? 0 : 2;
    if (ride.open >= 1 && off < CS / 2 && p.z > LIFT.low * CS && p.z < (LIFT.low + 1) * CS + 1.4) { ride.state = 'closing'; ride.t = 0; grid[ride.shut] = 2; sfx.door(); }
  } else if (ride.state === 'closing') {
    ride.t += dt; ride.door(Math.max(0, 1 - ride.t / 0.8));
    if (ride.t >= 0.8) { ride.state = 'moving'; ride.t = 0; sfx.thud(); toast('GOING UP', 2800); }
  } else if (ride.state === 'moving') {
    ride.t += dt;
    const speed = Math.min(1, ride.t / 0.7, (3.6 - ride.t) / 0.7);
    ride.run += dt * Math.max(0, speed) * 1.9; ride.shaft.offset.y = ride.run % 1;
    ride.dip = ride.t < 0.5 ? -0.22 * Math.sin(Math.PI * ride.t / 0.5) : ride.t > 3.3 ? 0.14 * Math.sin(Math.PI * Math.min(1, (ride.t - 3.3) / 0.5)) : Math.sin(ride.t * 31) * 0.012;
    camShake = Math.max(camShake, 0.1);
    if (Math.floor(ride.run) > ride.floor) { ride.floor = Math.floor(ride.run); sfx.thud(0.35); }
    if (!ride.moved && ride.t > 1.6) { ride.moved = true; p.z -= LIFT.dz * CS; safeAt = null; trail.length = 0; }   // both cars are alike, so the swap cannot be seen
    if (ride.t > 3.8) { ride.state = 'opening'; ride.t = 0; ride.dip = 0; ride.panels.high.visible = false; sfx.door(); toast('UPPER DECK', 2600); }
  } else if (ride.state === 'opening') {
    ride.t += dt; ride.exit(Math.min(1, ride.t / 0.9));
    if (ride.t >= 0.9) { ride.state = 'done'; grid[ride.out] = 0; }
  }
}
const secZone = new Int8Array(MW * MH).fill(-1), zoneCols = [], keyCol = {};
const DECK_HUE = SD.layout.style ? { name: HUES[SD.layout.style.hue][0], c: HUES[SD.layout.style.hue][1] } : null;   // a forward deck keeps one colour from end to end
const colourOf = i => DECK_HUE || DECK_COLOURS[(i + STAGE - 1) % DECK_COLOURS.length];
function buildZones() {
  const keys = [...new Set(gates.map(g => g.key))].filter(k => switches.some(w => w.key === k)).sort();
  keys.forEach((k, i) => { keyCol[k] = colourOf(i); zoneCols[i] = keyCol[k]; });
  const open = new Set();
  for (let i = 0; i <= keys.length; i++) {
    const q = [[CX, SZ]], seen = new Uint8Array(MW * MH); seen[SZ * MW + CX] = 1;
    while (q.length) {
      const [x, z] = q.pop(); if (secZone[z * MW + x] < 0) secZone[z * MW + x] = i;
      { const o = liftLink(x, z); if (o !== null && !seen[o * MW + x]) { seen[o * MW + x] = 1; q.push([x, o]); } }
      for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (a < 0 || b < 0 || a >= MW || b >= MH || seen[b * MW + a]) continue; const gate = gates.find(g => g.cx === a && g.cz === b); if (grid[b * MW + a] !== 0 && !(gate && open.has(gate.key))) continue; seen[b * MW + a] = 1; q.push([a, b]); }
    }
    if (i < keys.length) open.add(keys[i]);
  }
  if (LIFT) {   // above the lift it is another deck, in another colour
    const [name, c] = HUES[(SD.layout.style.hue + 4) % HUES.length], up = { name, c };
    for (let k = 0; k < MW * MH; k++) if (secZone[k] >= 0 && ((k / MW) | 0) < LIFT.high + 2) { zoneCols[secZone[k] % 4 + 4] = up; secZone[k] = secZone[k] % 4 + 4; }
    for (const g of gates) if (g.cz < LIFT.high) keyCol[g.key] = up;
  }
  // light strips at the foot of every wall, one batch per colour
  const geo = new THREE.BoxGeometry(CS * 0.96, 0.07, 0.04), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), one = V3(1, 1, 1);
  zoneCols.forEach((col, i) => {
    const at = [];
    for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) if (secZone[z * MW + x] === i) for (const [dx, dz] of dirs4) if (G(x + dx, z + dz) === 1) at.push([x, z, dx, dz]);
    const mat = new THREE.MeshBasicMaterial({ color: col.c, toneMapped: false }); mat.color.multiplyScalar(1.6);
    const im = new THREE.InstancedMesh(geo, mat, at.length);
    at.forEach(([x, z, dx, dz], n) => { Q.setFromAxisAngle(V3(0, 1, 0), dx ? Math.PI / 2 : 0); M.compose(V3((x + 0.5 + dx * 0.49) * CS, 0.14, (z + 0.5 + dz * 0.49) * CS), Q, one); im.setMatrixAt(n, M); });
    im.frustumCulled = false; scene.add(im);
  });
}
const _fogBase = new THREE.Color(), _fogWant = new THREE.Color(); let fogKept = false;
function tintDeck(dt) {   // the air takes the colour of the section you are standing in
  if (!zoneCols.length || !scene.fog) return;
  if (!fogKept) { fogKept = true; _fogBase.copy(scene.fog.color); }
  const col = zoneCols[secZone[Math.floor(player.pos.z / CS) * MW + Math.floor(player.pos.x / CS)]];
  _fogWant.copy(_fogBase); if (col) _fogWant.lerp(new THREE.Color(col.c).multiplyScalar(0.16), 0.75);
  scene.fog.color.lerp(_fogWant, 1 - Math.exp(-dt * 2.5)); scene.background.copy(scene.fog.color);
}

function pressSwitch(w) {
  w.done = true; w.lamp.emissive.setHex(0x30ff70); w.glow.color.setHex(0x30ff70); sfx.swap(); sfx.thud(); camShake = Math.max(camShake, 0.45); addScore(300);
  for (const g of gates) if (g.key === w.key) { grid[g.cz * MW + g.cx] = 0; g.t = 0.001; g.lamp.emissive.setHex(0x30ff70); }
  toast(keyCol[w.key] ? 'THE ' + keyCol[w.key].name + ' DOOR IS OPEN' : 'A SEALED DOOR IS OPEN', 2800);
}
function updateRoute(dt) {
  if (!ROUTE) return;
  tintDeck(dt);
  updateLift(dt);
  tickFight(dt);
  for (const g of gates) if (g.t > 0 && g.mesh.visible) { g.t += dt; g.mesh.position.y = Math.min(WH, g.t * 2.2); if (g.t > 1.6) g.mesh.visible = false; }
  if (beacon) beacon.rotation.y += dt * 1.2;
  for (const t of turners) t.g.rotation.y += dt * t.v;
  if (state === 'play' && nextSwitch()) runGoal(nextSwitch(), dt);
}
function resetRoute() {
  if (!ROUTE) return;
  resetLift();
  for (const g of gates) { grid[g.cz * MW + g.cx] = 2; g.t = 0; g.mesh.visible = true; g.mesh.position.y = 0; g.lamp.emissive.setHex(g.col); }
  for (const w of switches) {
    w.on = false; w.round = 0; clearEyes(w); for (const o of w.doors || []) if (o.leaf) o.leaf.position.y = 0;
    w.done = false; w.t = 0; w.wave = null; w.spawnT = 0; w.lamp.emissive.setHex(w.col); w.glow.color.setHex(w.col);
    for (const it of w.items) { it.done = false; it.hp = 6; it.g.visible = true; it.lamp.emissive.setHex(w.col); }
  }
}
function placeSecrets() {
  if (ROUTE) return;   // authored in the map
  secrets.length = 0; secretAt.clear(); const b0 = new Int16Array(MW * MH); bfs(CX, SZ, b0);
  const near = (r, x, z, m) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m, cand = [];
  const reach = () => { const seen = new Uint8Array(MW * MH), q = [CX + SZ * MW]; seen[q[0]] = 1; let n = 0; while (q.length) { const k = q.pop(); n++; const x = k % MW, z = (k / MW) | 0; for (const [dx, dz] of dirs4) { const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= MW || nz >= MH) continue; const kk = nz * MW + nx; if (!seen[kk] && grid[kk] === 0) { seen[kk] = 1; q.push(kk); } } } return n; };
  let open0 = 0;
  for (let z = 2; z < MH - 2; z++) for (let x = 2; x < MW - 2; x++) {
    if (grid[z * MW + x] !== 0 || b0[z * MW + x] < 8 || b0[z * MW + x] > 60) continue;
    if (near(HALL, x, z, 2) || near(SPAWN, x, z, 3) || near(REACT, x, z, 3)) continue;
    const opens = dirs4.filter(([dx, dz]) => G(x + dx, z + dz) === 0); if (opens.length < 1 || opens.length > 3) continue;
    for (const [dx, dz] of opens) { const d = { x: x - dx, z: z - dz }; /* door cell is the neighbour opposite to direction */ }
    cand.push([x, z, opens.length]);
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(mr() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  cand.sort((p, q) => p[2] - q[2] + (mr() - 0.5) * 1.5);
  for (const [x, z] of cand) {
    if (secrets.length >= 2) break; if (secrets.some(q => Math.hypot(q.px - x, q.pz - z) < 8)) continue; if (grid[z * MW + x] !== 0) continue; open0 = reach();
    for (const [dx, dz] of dirs4) {
      const wx = x + dx, wz = z + dz; if (G(wx, wz) !== 0 || near(HALL, wx, wz, 1) || near(SPAWN, wx, wz, 2) || near(REACT, wx, wz, 2)) continue;
      const conv = []; for (const [ex, ez] of dirs4) { const cx = x + ex, cz = z + ez; if ((ex === dx && ez === dz) || G(cx, cz) !== 0) continue; conv.push(cx + cz * MW); }
      grid[z * MW + x] = 2; grid[wz * MW + wx] = 2; for (const k of conv) grid[k] = 1;
      const ok = reach() === open0 - 2 - conv.length; 
      if (ok) { grid[z * MW + x] = 0; secretAt.add(wz * MW + wx); secrets.push({ cx: wx, cz: wz, px: x, pz: z, dx: -dx, dz: -dz, hp: 5, open: false, t: 0, mesh: null }); break; }
      grid[z * MW + x] = 0; grid[wz * MW + wx] = 0; for (const k of conv) grid[k] = 0;
    }
  }
  const bad = (c) => grid[c[1] * MW + c[0]] !== 0 || secrets.some(q => q.px === c[0] && q.pz === c[1]);
  for (const arr of [spawnCells, openCells, deadEnds]) for (let i = arr.length - 1; i >= 0; i--) if (bad(arr[i])) arr.splice(i, 1);
}
function buildMaze() {
  grid.fill(1); mseed = SD.layout.seed || 1337;
  if (SD.layout.type === 'ascii') { loadAscii(); } else {
  const nnx = (MW - 1) / 2, nnz = (MH - 1) / 2, vis = new Uint8Array(nnx * nnz), open = (x, z) => { grid[z * MW + x] = 0; };
  const sx0 = nnx >> 1, stack = [[sx0, nnz - 1]]; vis[(nnz - 1) * nnx + sx0] = 1; open(2 * sx0 + 1, MH - 2);
  while (stack.length) {
    const [x, z] = stack[stack.length - 1], nb = [];
    for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (a >= 0 && b >= 0 && a < nnx && b < nnz && !vis[b * nnx + a]) nb.push([a, b, dx, dz]); }
    if (!nb.length) { stack.pop(); continue; }
    const [a, b, dx, dz] = nb[Math.floor(mr() * nb.length)];
    vis[b * nnx + a] = 1; open(2 * a + 1, 2 * b + 1); open(2 * x + 1 + dx, 2 * z + 1 + dz); stack.push([a, b]);
  }
  for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {            // braid: add loops
    if (grid[z * MW + x] === 1 && ((x % 2 === 0) !== (z % 2 === 0))) {
      const a = x % 2 === 0 ? [x - 1, z, x + 1, z] : [x, z - 1, x, z + 1];
      if (G(a[0], a[1]) === 0 && G(a[2], a[3]) === 0 && mr() < BRAID) open(x, z);
    }
  }
  const carve = r => { for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) open(x, z); };
  carve(HALL); carve(SPAWN); carve(REACT);
  { const hm = HZ, rm = (REACT.z0 + REACT.z1) >> 1; for (const [x, z] of [[CX - 2, hm - 1], [CX + 2, hm - 1], [CX - 2, hm + 1], [CX + 2, hm + 1], ...(SD.bossless ? [[CX - 2, rm - 1], [CX + 2, rm - 1], [CX - 2, rm + 1], [CX + 2, rm + 1]] : [])]) if (!(REACT.x0 < CX - 4 && z < HALL.z0)) grid[z * MW + x] = 1; }   // pillars
  for (let x = REACT.x0 - 1; x <= REACT.x1 + 1; x++) grid[(REACT.z1 + 1) * MW + x] = 1;                              // seal the reactor
  for (let z = 0; z <= REACT.z1 + 1; z++) { grid[z * MW + REACT.x0 - 1] = 1; grid[z * MW + REACT.x1 + 1] = 1; }
  grid[DOOR.cz * MW + DOOR.cx] = 2; for (let z = DOOR.cz + 1; z < HALL.z0; z++) open(DOOR.cx, z);   // always link the door to the central hall
  /* no dead ends: knock a wall through wherever a corridor would stop (the door stub is the only exception) */
  for (let pass = 0; pass < 3; pass++) for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
    if (grid[z * MW + x] !== 0) continue; let n = 0, door = false; for (const [dx, dz] of dirs4) { const v = G(x + dx, z + dz); if (v === 0) n++; if (v === 2) door = true; }
    if (n !== 1 || door || (x >= REACT.x0 - 1 && x <= REACT.x1 + 1 && z <= REACT.z1 + 1)) continue;
    const opts = dirs4.filter(([dx, dz]) => { const wx = x + dx, wz = z + dz, bx = x + 2 * dx, bz = z + 2 * dz; return G(wx, wz) === 1 && wx > 0 && wz > 0 && wx < MW - 1 && wz < MH - 1 && bx > 0 && bz > 0 && bx < MW - 1 && bz < MH - 1 && G(bx, bz) === 0 && !(bx >= REACT.x0 - 1 && bx <= REACT.x1 + 1 && bz <= REACT.z1 + 1); });
    if (opts.length) { const [dx, dz] = opts[Math.floor(mr() * opts.length)]; grid[(z + dz) * MW + x + dx] = 0; }
  }
  const seen = new Uint8Array(MW * MH), q = [[CX, SZ]]; seen[SZ * MW + CX] = 1;       // drop unreachable pockets
  while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (a < 0 || b < 0 || a >= MW || b >= MH) continue; if (grid[b * MW + a] === 1 || seen[b * MW + a]) continue; seen[b * MW + a] = 1; q.push([a, b]); } }
  for (let i = 0; i < MW * MH; i++) if (grid[i] === 0 && !seen[i]) grid[i] = 1;
  }
  // spots
  const bf = new Int16Array(MW * MH); bfs(CX, SZ, bf);
  const inR = (r, x, z) => x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1;
  for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
    if (grid[z * MW + x] !== 0) continue; openCells.push([x, z]);
    let n = 0; for (const [dx, dz] of dirs4) if (G(x + dx, z + dz) === 0) n++;
    if (n === 1 && !inR(REACT, x, z) && !inR(SPAWN, x, z)) deadEnds.push([x, z]);
    if (bf[z * MW + x] >= 9 && bf[z * MW + x] < 9999 && !inR(REACT, x, z) && !inR(SPAWN, x, z)) spawnCells.push([x, z]);
  }
  if (deadEnds.length < 10) { const extra = openCells.filter(([x, z]) => { if (inR(REACT, x, z) || inR(SPAWN, x, z) || inR(HALL, x, z)) return false; let n = 0; for (const [dx, dz] of dirs4) if (G(x + dx, z + dz) === 0) n++; return n <= 2 && !deadEnds.some(d => d[0] === x && d[1] === z); }); while (deadEnds.length < 10 && extra.length) deadEnds.push(extra.splice((mr() * extra.length) | 0, 1)[0]); }   // open mazes have few dead ends: add item spots
  shutRoute();
}
const flow = new Int16Array(MW * MH);
function bfs(cx, cz, out) {
  out.fill(9999); const q = [cx + cz * MW]; out[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % MW, z = (c / MW) | 0, d = out[c] + 1;
    for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (G(a, b) !== 0) continue; const k = b * MW + a; if (out[k] > d) { out[k] = d; q.push(k); } }
    const o = liftLink(x, z); if (o !== null && grid[o * MW + x] === 0 && out[o * MW + x] > d) { out[o * MW + x] = d; q.push(o * MW + x); }
  }
}
function cellRay(ox, oz, dx, dz, maxT) {
  let cx = Math.floor(ox / CS), cz = Math.floor(oz / CS);
  if (G(cx, cz) !== 0) return 0;
  const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, adx = Math.abs(dx), adz = Math.abs(dz);
  const tdx = adx > 1e-9 ? CS / adx : Infinity, tdz = adz > 1e-9 ? CS / adz : Infinity;
  let tx = adx > 1e-9 ? ((dx > 0 ? (cx + 1) * CS - ox : ox - cx * CS) / adx) : Infinity;
  let tz = adz > 1e-9 ? ((dz > 0 ? (cz + 1) * CS - oz : oz - cz * CS) / adz) : Infinity;
  for (;;) {
    let t; if (tx < tz) { t = tx; tx += tdx; cx += sx; } else { t = tz; tz += tdz; cz += sz; }
    if (t >= maxT) return Infinity;
    const v = G(cx, cz); if (v !== 0 && v !== 3) return t;
  }
}
function losClear(x0, z0, x1, z1) { const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); return len < 0.01 || cellRay(x0, z0, dx / len, dz / len, len) === Infinity; }
function rayWorld(o, d, maxT = 70) {
  let tp = Infinity; if (d.y > 1e-6) tp = (ceilAt(o.x, o.z) - o.y) / d.y; else if (d.y < -1e-6) tp = -o.y / d.y;
  const len = Math.hypot(d.x, d.z); let tw = Infinity;
  if (len > 1e-6) tw = cellRay(o.x, o.z, d.x / len, d.z / len, maxT * len) / len;
  return Math.min(tw, tp);
}
function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z, b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - cc;
  if (disc < 0) return Infinity; const s = Math.sqrt(disc), t = -b - s; return t > 0 ? t : (-b + s > 0 ? 1e-3 : Infinity);
}
const props = new Map(), barrels = [];
let drumKit = null;
function makeBarrel(x, z) {
  if (!drumKit) drumKit = { body: new THREE.MeshStandardMaterial({ color: 0x8a2418, roughness: 0.5, metalness: 0.5 }), band: new THREE.MeshStandardMaterial({ color: 0xd8b020, emissive: 0x6a4a00, emissiveIntensity: 0.8, roughness: 0.5 }), geo: new THREE.CylinderGeometry(0.34, 0.34, 1.0, 14), ring: new THREE.CylinderGeometry(0.352, 0.352, 0.1, 14) };
  const g = new THREE.Group(); g.position.set(x, 0, z); const b = mesh(drumKit.geo, drumKit.body); b.position.y = 0.5; g.add(b);
  for (const y of [0.25, 0.75]) { const bd = mesh(drumKit.ring, drumKit.band, false); bd.position.y = y; g.add(bd); }
  scene.add(g); addProp(x, z, 0.4); barrels.push({ x, z, g, alive: true, hp: 10 });
}
function addProp(x, z, r) { const k = Math.floor(z / CS) * MW + Math.floor(x / CS); if (!props.has(k)) props.set(k, []); props.get(k).push({ x, z, r }); }
function resolve(pos, rad) {                                  // push a circle out of walls and props; true if it was pushed
  let hit = false; const cx = Math.floor(pos.x / CS), cz = Math.floor(pos.z / CS);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const ax = cx + dx, az = cz + dz;
    if (G(ax, az) !== 0) {
      const minx = ax * CS, maxx = minx + CS, minz = az * CS, maxz = minz + CS;
      const nx = clamp(pos.x, minx, maxx), nz = clamp(pos.z, minz, maxz), ex = pos.x - nx, ez = pos.z - nz, d2 = ex * ex + ez * ez;
      if (d2 < rad * rad) {
        hit = true;
        if (d2 > 1e-8) { const d = Math.sqrt(d2), p = rad - d; pos.x += ex / d * p; pos.z += ez / d * p; }
        else { const l = pos.x - minx, r = maxx - pos.x, t = pos.z - minz, b = maxz - pos.z, m = Math.min(l, r, t, b); if (m === l) pos.x = minx - rad; else if (m === r) pos.x = maxx + rad; else if (m === t) pos.z = minz - rad; else pos.z = maxz + rad; }
      }
    }
    const ps = props.get(az * MW + ax);
    if (ps) for (const p of ps) { const ex = pos.x - p.x, ez = pos.z - p.z, d = Math.hypot(ex, ez), m = rad + p.r; if (d < m && d > 1e-6) { pos.x = p.x + ex / d * m; pos.z = p.z + ez / d * m; hit = true; } }
  }
  return hit;
}
/* Whatever moved the player this frame (walking, a swipe, a charge, a body pushing back), walk that path again in short steps:
   knockback that lands deep inside a wall would otherwise be pushed out of the far side, and off the map. */
let safeAt = null;
function keepInside() {
  const p = player.pos;
  if (safeAt) {
    const dx = p.x - safeAt.x, dz = p.z - safeAt.z, d = Math.hypot(dx, dz);
    if (d > 0.3 && d < 8) {   // further than that in one frame is a deliberate move to a new place
      const n = Math.ceil(d / 0.3); p.x = safeAt.x; p.z = safeAt.z;
      for (let i = 0; i < n; i++) { p.x += dx / n; p.z += dz / n; resolve(p, 0.4); }
    } else resolve(p, 0.4);
    if (solidAt(p.x, p.z)) { p.x = safeAt.x; p.z = safeAt.z; }
  }
  if (!solidAt(p.x, p.z)) safeAt = { x: p.x, z: p.z };
}
function steerDir(pos, out) {                                  // direction toward the player through the maze
  const px = player.pos.x, pz = player.pos.z;
  if (losClear(pos.x, pos.z, px, pz)) { out.set(px - pos.x, 0, pz - pos.z).normalize(); return true; }
  const cx = Math.floor(pos.x / CS), cz = Math.floor(pos.z / CS); let best = flow[cz * MW + cx] === undefined ? 9999 : flow[cz * MW + cx], bx = -1, bz = -1;
  for (const [dx, dz] of dirs4) { const a = cx + dx, b = cz + dz; if (G(a, b) !== 0) continue; const d = flow[b * MW + a]; if (d < best) { best = d; bx = a; bz = b; } }
  if (bx < 0) { out.set(px - pos.x, 0, pz - pos.z).normalize(); return false; }
  out.set((bx + 0.5) * CS - pos.x, 0, (bz + 0.5) * CS - pos.z).normalize(); return true;
}
function pickFarCell(minD, maxD, needHidden = true) {
  for (let i = 0; i < 40; i++) {
    const [x, z] = openCells[(Math.random() * openCells.length) | 0], d = flow[z * MW + x];
    if (d < minD || d > maxD) continue;
    const c = cellCenter(x, z); if (needHidden && losClear(c.x, c.z, player.pos.x, player.pos.z)) continue;
    if (inRectW(c, REACT) && gStage === 'mid') continue; return c;
  }
  return null;
}

/* ------------------------------------------------------------- textures */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
function speckle(x, ox, oy, s, n, a) { for (let i = 0; i < n; i++) { x.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`; x.fillRect(ox + Math.random() * s, oy + Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2); } }
function stains(x, ox, S, n) { for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${90 + Math.random() * 40},${40 + Math.random() * 20},10,${0.08 + Math.random() * 0.12})`; x.beginPath(); x.ellipse(ox + Math.random() * S, Math.random() * S, 20 + Math.random() * 60, 10 + Math.random() * 40, 0, 0, 6.3); x.fill(); } }
function veins(x, ox, S, n, bottomUp, pal) {
  for (let k = 0; k < n; k++) {
    x.strokeStyle = pal ? (k % 3 ? `rgba(${pal[0]},.8)` : `rgba(${pal[1]},.55)`) : k % 3 ? 'rgba(70,10,25,.8)' : 'rgba(170,36,52,.55)'; x.lineWidth = 3 + Math.random() * 7; x.beginPath();
    let px = ox + Math.random() * S, py = bottomUp ? S : Math.random() * S; x.moveTo(px, py);
    for (let j = 0; j < 5; j++) { px += (Math.random() - 0.5) * 120; py += (bottomUp ? -1 : (Math.random() - 0.5) * 2) * (70 + Math.random() * 60); x.quadraticCurveTo(px + (Math.random() - 0.5) * 60, py + 40, px, py); }
    x.stroke();
  }
}
function infest(x, ox, S, floor) {   // flesh creeping over a clean panel: a red wash, veins, wet swellings
  if (INF <= 0) return;
  x.save(); x.beginPath(); x.rect(ox, 0, S, S); x.clip();
  x.globalCompositeOperation = 'multiply'; x.fillStyle = `rgba(${IP.mult},${1.0 * INFQ})`; x.fillRect(ox, 0, S, S); x.globalCompositeOperation = 'source-over';   // kills the silver
  const g = x.createRadialGradient(ox + S * 0.5, S * 0.5, 20, ox + S * 0.5, S * 0.5, S * 0.8); g.addColorStop(0, `rgba(${IP.wash},${0.2 * INFQ})`); g.addColorStop(1, `rgba(${IP.wash2},${0.62 * INFQ})`); x.fillStyle = g; x.fillRect(ox, 0, S, S);
  veins(x, ox, S, Math.round(1 + 11 * INFQ), !floor, IP.vein);
  for (let i = 0; i < 2 + INFQ * 14; i++) {
    const bx = ox + Math.random() * S, by = floor ? Math.random() * S : S - Math.random() * S * (0.15 + 0.5 * INFQ), r = 10 + Math.random() * 38;
    x.fillStyle = `rgba(${IP.blob},${0.35 + 0.3 * INFQ})`; x.beginPath(); x.ellipse(bx, by, r, r * 0.8, Math.random() * 3, 0, 6.3); x.fill();
    if (!INFBLOOD) for (let m = 0; m < 14; m++) { x.fillStyle = `rgba(${IP.blobHi},.16)`; x.beginPath(); x.arc(bx + (Math.random() - 0.5) * r * 1.6, by + (Math.random() - 0.5) * r * 1.3, 1.5 + Math.random() * 3, 0, 6.3); x.fill(); }   // moss: fuzzy specks
    x.fillStyle = `rgba(${IP.blobHi},.22)`; x.beginPath(); x.ellipse(bx - r * 0.25, by - r * 0.3, r * 0.35, r * 0.22, 0, 0, 6.3); x.fill();
  }
  x.restore();
}
function wallTile(x, ox, kind) {
  const S = 512, g = x.createLinearGradient(ox, 0, ox, S); g.addColorStop(0, '#343a46'); g.addColorStop(1, '#22262e'); x.fillStyle = g; x.fillRect(ox, 0, S, S);
  const cols = 2, rows = 3, pw = S / cols, ph = S / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const px = ox + c * pw, py = r * ph, tone = 42 + Math.random() * 18;
    x.fillStyle = `rgb(${tone},${tone + 6},${tone + 16})`; x.fillRect(px + 5, py + 5, pw - 10, ph - 10);
    x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 2; x.beginPath(); x.moveTo(px + 5, py + ph - 5); x.lineTo(px + 5, py + 5); x.lineTo(px + pw - 5, py + 5); x.stroke();
    x.strokeStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.moveTo(px + pw - 5, py + 5); x.lineTo(px + pw - 5, py + ph - 5); x.lineTo(px + 5, py + ph - 5); x.stroke();
    x.fillStyle = 'rgba(0,0,0,.6)'; for (const [rx, ry] of [[14, 14], [pw - 14, 14], [14, ph - 14], [pw - 14, ph - 14]]) { x.beginPath(); x.arc(px + rx, py + ry, 3, 0, 6.3); x.fill(); }
  }
  speckle(x, ox, 0, S, 2200, 0.06);
  for (let i = 0; i < 14; i++) { const gx = ox + Math.random() * S, gw = 8 + Math.random() * 40, gg = x.createLinearGradient(0, 0, 0, S * (0.3 + Math.random() * 0.7)); gg.addColorStop(0, 'rgba(0,0,0,.45)'); gg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gg; x.fillRect(gx, 0, gw, S); }
  if (kind === 1) {
    x.save(); x.beginPath(); x.rect(ox, S - 70, S, 46); x.clip(); x.fillStyle = '#9c7a18'; x.fillRect(ox, S - 70, S, 46); x.fillStyle = '#111';
    for (let i = -2; i < 20; i++) { x.beginPath(); x.moveTo(ox + i * 40, S - 24); x.lineTo(ox + i * 40 + 22, S - 24); x.lineTo(ox + i * 40 + 52, S - 70); x.lineTo(ox + i * 40 + 30, S - 70); x.fill(); }
    x.restore(); x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(ox, S - 70, S, 46);
  }
  if (kind === 2) { veins(x, ox, S, 8, true); x.fillStyle = 'rgba(90,15,30,.35)'; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(ox + Math.random() * S, S - Math.random() * 120, 20 + Math.random() * 40, 0, 6.3); x.fill(); } }
  if (kind === 3) {
    x.fillStyle = '#0c0d10'; x.fillRect(ox + 150, 150, 212, 200);
    for (let i = 0; i < 9; i++) { x.fillStyle = '#2b2e35'; x.fillRect(ox + 150, 158 + i * 22, 212, 8); }
    x.strokeStyle = 'rgba(255,255,255,.2)'; x.lineWidth = 4; x.strokeRect(ox + 146, 146, 220, 208);
  }
  stains(x, ox, S, 6); if (kind !== 2) infest(x, ox, S, false);
}
function floorTile(x, ox, kind) {
  const S = 512; x.fillStyle = '#1c1f26'; x.fillRect(ox, 0, S, S);
  if (kind === 0) { x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 2; for (let i = 0; i <= S; i += 32) { x.beginPath(); x.moveTo(ox + i, 0); x.lineTo(ox + i, S); x.stroke(); x.beginPath(); x.moveTo(ox, i); x.lineTo(ox + S, i); x.stroke(); } x.fillStyle = 'rgba(0,0,0,.55)'; for (let i = 0; i < S; i += 32) for (let j = 0; j < S; j += 32) x.fillRect(ox + i + 6, j + 6, 20, 20); }
  if (kind === 1) { x.fillStyle = '#2b2f38'; for (let i = 0; i < S; i += 32) for (let j = 0; j < S; j += 32) { x.save(); x.translate(ox + i + 16, j + 16); x.rotate(((i + j) / 32) % 2 ? 0.8 : -0.8); x.fillRect(-10, -3, 20, 6); x.restore(); } }
  if (kind === 2) { x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 3; x.strokeRect(ox + 8, 8, S - 16, S - 16); x.strokeRect(ox + 40, 40, S - 80, S - 80); stains(x, ox, S, 8); }
  if (kind === 3) { const g = x.createRadialGradient(ox + 256, 256, 20, ox + 256, 256, 330); g.addColorStop(0, 'rgba(110,20,40,.85)'); g.addColorStop(1, 'rgba(20,6,14,.9)'); x.fillStyle = g; x.fillRect(ox, 0, S, S); veins(x, ox, S, 9, false); }
  speckle(x, ox, 0, S, 2500, 0.07);
  for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(70,6,14,.35)'; x.beginPath(); x.ellipse(ox + Math.random() * S, Math.random() * S, 20 + Math.random() * 50, 15 + Math.random() * 30, Math.random() * 3, 0, 6.3); x.fill(); }
  if (kind !== 3) infest(x, ox, S, true);
}
function ceilTile(x, ox, kind) {
  const S = 512; x.fillStyle = '#16181e'; x.fillRect(ox, 0, S, S);
  x.strokeStyle = 'rgba(255,255,255,.1)'; x.lineWidth = 3; for (let i = 0; i <= S; i += 128) { x.beginPath(); x.moveTo(ox + i, 0); x.lineTo(ox + i, S); x.stroke(); x.beginPath(); x.moveTo(ox, i); x.lineTo(ox + S, i); x.stroke(); }
  speckle(x, ox, 0, S, 1800, 0.06); stains(x, ox, S, 5); if (kind === 1) veins(x, ox, S, 6, false); infest(x, ox, S, true);
}
const wallAtlas = canvasTex(2048, 512, (x) => { for (let i = 0; i < 4; i++) wallTile(x, i * 512, i); });
const floorAtlas = canvasTex(2048, 512, (x) => { for (let i = 0; i < 4; i++) floorTile(x, i * 512, i); });
const ceilAtlas = canvasTex(1024, 512, (x) => { for (let i = 0; i < 2; i++) ceilTile(x, i * 512, i); });
const wallMatS = new THREE.MeshStandardMaterial({ map: wallAtlas, bumpMap: wallAtlas, bumpScale: 2.2, roughness: 0.74, metalness: 0.42 });
const floorMatS = new THREE.MeshStandardMaterial({ map: floorAtlas, bumpMap: floorAtlas, bumpScale: 2.0, roughness: 0.6, metalness: 0.5 });
const ceilMatS = new THREE.MeshStandardMaterial({ map: ceilAtlas, bumpMap: ceilAtlas, bumpScale: 1.5, roughness: 0.8, metalness: 0.3 });
{   // stage theme from stages.js: surface tints (fog and lights are applied in initWorld)
  const T = SD.theme; renderer.toneMappingExposure = T.exposure; wallMatS.color.setHex(T.wall).lerp(new THREE.Color(IP.wall), INFQ * 0.8); floorMatS.color.setHex(T.floor).lerp(new THREE.Color(IP.floor), INFQ * 0.8);
  if (SD.layout.style) { const c = new THREE.Color(HUES[SD.layout.style.hue][1]).lerp(new THREE.Color(0xffffff), 0.45); wallMatS.color.copy(c); floorMatS.color.copy(c).lerp(new THREE.Color(0xffffff), 0.3); }   // the deck's one colour on its surfaces too ceilMatS.color.setHex(T.ceil).lerp(new THREE.Color(IP.ceil), INFQ * 0.8);
}

function zoneOf(cx, cz) {
  const nearR = (r, m) => cx >= r.x0 - m && cx <= r.x1 + m && cz >= r.z0 - m && cz <= r.z1 + m;
  return nearR(REACT, 1) ? 2 : nearR(HALL, 1) ? 1 : 0;
}
const INFW = [], INFC = [], INFF = [];
/* THE FORWARD HATCH: on a boss deck the way on is ahead, not back. One cell of the north wall is an airlock that stays shut until the boss is dead. */
let EXIT = null, exitT = 0, exitZ = 0; const exitHatch = { g: null, leaves: [], lamp: null, mats: [], t: 0 };
function placeExit() {
  if (SD.bossless) return;
  const want = SD.boss === 8 ? REACT.x0 + 1 : RX, cz = REACT.z0 - 1; if (cz < 0) return;   // the LEVIATHAN owns the middle of that wall
  for (const dx of [0, -1, 1, -2, 2, -3, 3]) { const x = want + dx; if (x >= REACT.x0 && x <= REACT.x1 && G(x, cz) === 1 && G(x, cz + 1) === 0) { EXIT = { cx: x, cz }; grid[cz * MW + x] = 2; return; } }
}
function buildExit() {
  if (!EXIT) return;
  const g = exitHatch.g = new THREE.Group(), cx = (EXIT.cx + 0.5) * CS, face = (EXIT.cz + 1) * CS; scene.add(g);
  const frameM = new THREE.MeshStandardMaterial({ color: 0x2b282f, metalness: 0.8, roughness: 0.45 }), leafM = new THREE.MeshStandardMaterial({ color: 0x44444c, metalness: 0.85, roughness: 0.38 }), hazM = new THREE.MeshStandardMaterial({ color: 0xb89010, roughness: 0.55 });
  const lamp = exitHatch.lamp = new THREE.MeshStandardMaterial({ color: 0x1a0000, emissive: 0xff1408, emissiveIntensity: 2.6 });
  for (const s of [-1, 1]) { const post = box(0.3, WH, 0.4, frameM); post.position.set(cx + s * (CS / 2 - 0.15), WH / 2, face + 0.02); g.add(post); const l = box(0.08, WH - 0.7, 0.05, lamp); l.position.set(cx + s * (CS / 2 - 0.15), WH / 2, face + 0.24); l.castShadow = false; g.add(l); }
  const top = box(CS, 0.34, 0.42, frameM); top.position.set(cx, WH - 0.17, face + 0.03); g.add(top);
  const sign = box(1.2, 0.12, 0.04, lamp); sign.position.set(cx, WH - 0.17, face + 0.26); g.add(sign);
  exitHatch.leaves = [-1, 1].map(s => {
    const leaf = new THREE.Group(); leaf.position.set(cx + s * (CS - 0.6) / 4, 0, face - 0.12); g.add(leaf);
    const slab = box((CS - 0.6) / 2, WH - 0.34, 0.16, leafM); slab.position.y = (WH - 0.34) / 2; leaf.add(slab);
    for (let i = 0; i < 4; i++) { const st = box(0.16, 0.42, 0.02, hazM); st.position.set(-s * 0.5 + (i - 1.5) * 0.22 * s, 0.45, 0.09); st.rotation.z = s * 0.7; leaf.add(st); }
    const rib = box((CS - 0.6) / 2 - 0.2, 0.14, 0.05, frameM); rib.position.set(0, 1.7, 0.1); leaf.add(rib);
    return { leaf, x: leaf.position.x, s };
  });
  /* what lies beyond: a lit airlock */
  const glowM = new THREE.MeshBasicMaterial({ color: 0xcfe8ff, toneMapped: false }), far = EXIT.cz * CS + 0.06;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.3), glowM); panel.position.set(cx, 1.25, far); g.add(panel);
  for (let i = 0; i < 4; i++) { const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.08), glowM); strip.rotation.x = -Math.PI / 2; strip.position.set(cx, 0.015, face - 0.55 - i * 0.75); g.add(strip); }
  const light = new THREE.PointLight(0xbfdcff, 0, 11, 1.4); light.position.set(cx, 2.3, face - 1.4); g.add(light); exitHatch.light = light;
}
function openExit() {
  if (!EXIT) return;
  grid[EXIT.cz * MW + EXIT.cx] = 0; exitHatch.lamp.emissive.setHex(0x30ff70); sfx.thud(); sfx.swap(); camShake = Math.max(camShake, 0.5); toast('THE FORWARD HATCH IS OPEN', 2800);
}
function resetExit() {
  exitT = 0; $('fade').style.opacity = 0; if (!EXIT) return;
  grid[EXIT.cz * MW + EXIT.cx] = 2; exitHatch.t = 0; exitHatch.lamp.emissive.setHex(0xff1408); exitHatch.light.intensity = 0; for (const l of exitHatch.leaves) l.leaf.position.x = l.x;
}
/* walking through: the deck lets go of you and you carry on forward into the next one */
function leaveDeck() { if (exitT > 0) return; exitT = 0.001; exitZ = player.pos.z; sfx.thud(); toast(STAGE < FINAL_STAGE ? 'ADVANCING  //  DECK ' + (STAGE + 1) : 'OUT', 2400); }
function updateExit(dt) {
  if (EXIT && lastDoor && exitHatch.t < 1) { exitHatch.t = Math.min(1, exitHatch.t + dt / 1.1); const e = exitHatch.t * exitHatch.t * (3 - 2 * exitHatch.t); for (const l of exitHatch.leaves) l.leaf.position.x = l.x + l.s * e * (CS - 0.6) / 2; exitHatch.light.intensity = 9 * e; }
  if (exitT <= 0 || state !== 'play') return;
  exitT += dt; const ahead = EXIT && lastDoor ? (EXIT.cx + 0.5) * CS : player.pos.x, ease = 1 - Math.exp(-dt * 6);
  exitZ = Math.max(exitZ - dt * 2.4, EXIT && lastDoor ? EXIT.cz * CS + 0.9 : exitZ - dt * 2.4);
  player.pos.x += (ahead - player.pos.x) * ease; player.pos.z = exitZ; player.yaw = lerpAngle(player.yaw, 0, ease); player.pitch += (0 - player.pitch) * ease;
  $('fade').style.opacity = clamp((exitT - 0.5) / 1.1, 0, 1);
  if (exitT > 1.7) endGame(true);
}
function buildShip() {
  placeExit();
  const mk = () => ({ p: [], n: [], u: [] });
  const W = mk(), F = mk(), C = mk(), S = mk(), P = mk(), B = mk(), PIT = 7;   // S = cells under glass, P and B = the sides and bottom of open space
  const rails = [];
  const for_levels = (lo, hi, draw) => { for (let y = lo; y < hi - 0.01; y += WH) draw(y, Math.min(hi, y + WH), Math.min(1, (hi - y) / WH)); };
  const quad = (o, a, b, c, d, n, uvs) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { const v = [a, b, c, d][i]; o.p.push(v[0], v[1], v[2]); o.n.push(n[0], n[1], n[2]); o.u.push(uvs[i][0], uvs[i][1]); }
  };
  for (let cz = 0; cz < MH; cz++) for (let cx = 0; cx < MW; cx++) {
    const v = G(cx, cz), x0 = cx * CS, x1 = x0 + CS, z0 = cz * CS, z1 = z0 + CS, zone = zoneOf(cx, cz);
    {
      if (SD.set && v === 1) continue;   // scenery.js stands containers, racks or rock in this cell instead
      const face = (nx, nz, a, b, c, d, lo, hi, into = W) => for_levels(lo, hi, (y0, y1, t) => {
        a = [a[0], y0, a[2]]; b = [b[0], y0, b[2]]; c = [c[0], y1, c[2]]; d = [d[0], y1, d[2]];
        const r = mr(); let k = zone > 0 ? (r < 0.4 ? 2 : r < 0.6 ? 0 : r < 0.8 ? 1 : 3) : (r < 0.5 ? 0 : r < 0.68 ? 1 : r < 0.82 ? 2 : 3), o = k / 4;
        if (INF > 0) { if (zone === 0 && mr() < INFQ * 0.62) { k = 2; o = 0.5; } if ((zone !== 2 || SD.bossless) && INFW.length < 520 && Math.random() < INFQ * 0.22) INFW.push({ x: (a[0] + c[0]) / 2 + nx * 0.04, z: (a[2] + c[2]) / 2 + nz * 0.04, nx, nz }); }
        quad(into, a, b, c, d, [nx, 0, nz], [[o, 0], [o + 0.25, 0], [o + 0.25, t], [o, t]]);
      });
      // a solid cell is walled up to each neighbour's ceiling; an open one closes the gap above its own ceiling where a neighbour is taller
      for (const [dx, dz, a, b] of [[0, 1, [x0, 0, z1], [x1, 0, z1]], [0, -1, [x1, 0, z0], [x0, 0, z0]], [1, 0, [x1, 0, z1], [x1, 0, z0]], [-1, 0, [x0, 0, z0], [x0, 0, z1]]]) {
        const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= MW || nz >= MH || G(nx, nz) === 1) continue;
        const lo = v === 1 ? 0 : CH[cz * MW + cx], hi = CH[nz * MW + nx];
        if (v !== 3 && G(nx, nz) === 3) { face(dx, dz, a, b, b, a, -PIT, 0, P); if (v !== 1) rails.push([(x0 + x1) / 2 + dx * (CS / 2 - 0.06), (z0 + z1) / 2 + dz * (CS / 2 - 0.06), dx !== 0]); }
        if (hi > lo && !(SD.set && v !== 1)) face(dx, dz, a, b, b, a, lo, hi);
      }
    }
    if (v !== 1) {
      const r = mr(); let fk = zone > 0 ? (r < 0.45 ? 3 : r < 0.7 ? 0 : 2) : (r < 0.4 ? 0 : r < 0.7 ? 1 : r < 0.92 ? 2 : 3); if (INF > 0 && zone === 0 && mr() < INFQ * 0.55) fk = 3; const fo = fk / 4;
      if (INF > 0) { if (INFF.length < 260 && Math.random() < INFQ * 0.16) INFF.push({ x: x0 + CS * (0.2 + Math.random() * 0.6), z: z0 + CS * (0.2 + Math.random() * 0.6) }); if (INFC.length < 320 && Math.random() < INFQ * 0.2) INFC.push({ x: x0 + CS * (0.15 + Math.random() * 0.7), z: z0 + CS * (0.15 + Math.random() * 0.7) }); }
      if (v === 3) quad(B, [x0, -PIT, z1], [x1, -PIT, z1], [x1, -PIT, z0], [x0, -PIT, z0], [0, 1, 0], [[0, 1], [1, 1], [1, 0], [0, 0]]);
      else quad(F, [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], [[fo, 1], [fo + 0.25, 1], [fo + 0.25, 0], [fo, 0]]);
      const ck = (zone > 0 && mr() < 0.5) || (INF > 0 && mr() < INFQ * 0.75) ? 1 : 0, co = ck / 2;
      quad(SKY.has(cx + ',' + cz) ? S : C, [x0, CH[cz * MW + cx], z0], [x1, CH[cz * MW + cx], z0], [x1, CH[cz * MW + cx], z1], [x0, CH[cz * MW + cx], z1], [0, -1, 0], [[co, 0], [co + 0.5, 0], [co + 0.5, 1], [co, 1]]);
    }
  }
  const mkMesh = (o, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
    const m = new THREE.Mesh(g, mat); m.receiveShadow = false; scene.add(m); return m;
  };
  mkMesh(F, floorMatS); if (!SD.set) { mkMesh(W, wallMatS); mkMesh(C, ceilMatS); }
  buildExit(); if (!SD.set) buildWindows();
  if (B.p.length) buildDrop(P, B, rails, mkMesh);
  if (SD.layout.forward) { buildBeacon(); buildLandmarks(); }
  if (S.p.length && winMats.length) { mkMesh(S, winMats[0]); roofFrames(); }
}
/* open space under the walkways: its walls, a faint glow far below, and a lit rail along every ledge */
function buildDrop(P, B, rails, mkMesh) {
  const col = new THREE.Color((SD.skin && SD.skin.glow) || 0x2090ff);
  mkMesh(P, wallMatS);
  const deep = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.07) }); mkMesh(B, deep);
  const lip = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.4), toneMapped: false }), bar = new THREE.MeshStandardMaterial({ color: 0x3a3c44, metalness: 0.85, roughness: 0.4 });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), one = V3(1, 1, 1), up = V3(0, 1, 0);
  for (const [geo, mat, y] of [[new THREE.BoxGeometry(CS, 0.08, 0.1), lip, 0.04], [new THREE.BoxGeometry(CS, 0.07, 0.07), bar, 0.95], [new THREE.BoxGeometry(0.08, 0.95, 0.08), bar, 0.48]]) {
    const im = new THREE.InstancedMesh(geo, mat, rails.length);
    rails.forEach(([x, z, turn], i) => { Q.setFromAxisAngle(up, turn ? Math.PI / 2 : 0); M.compose(V3(x, y, z), Q, one); im.setMatrixAt(i, M); });
    im.frustumCulled = false; scene.add(im);
  }
}
/* THE GREAT STRUCTURE of a forward deck: one kind per stage, big enough to be what you remember it by.  All of it stands off the floor
   (overhead, or on posts at the very edges), so it never gets in the way. */
const turners = [];
function buildLandmarks() {
  const { piece, hue, pitch, girth } = SD.layout.style, col = new THREE.Color(HUES[hue][1]);
  const lit = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.5), toneMapped: false });
  const iron = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color(0x50525a), 0.72), metalness: 0.75, roughness: 0.42 });
  const glass = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  let here = scene;   // the structure being built, standing at one place across the way
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, into = here) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); into.add(m); return m; };
  const slab = (mat, x, y, z, w, h, d, ry = 0, rz = 0, into = here) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, 0, ry, rz, into);
  let n = 0;
  for (const [cx, cz, cells, turned] of SD.layout.marks || []) {
    const half = cells * CS / 2, roof = ceilAt((cx + 0.5) * CS, (cz + 0.5) * CS), top = Math.min(roof - 0.5, 6.4), side = n++ % 2 ? 1 : -1, mid = 0, z = 0;
    here = new THREE.Group(); here.position.set((cx + 0.5) * CS, 0, (cz + 0.5) * CS); here.rotation.y = turned ? Math.PI / 2 : 0; scene.add(here);
    if (piece === 'arches') {
      for (const s of [-1, 1]) { slab(iron, mid + s * (half - 0.2), top / 2, z, 0.4 * girth, top, 0.6 * girth); slab(lit, mid + s * (half - 0.45), top / 2, z, 0.08, top - 0.6, 0.12); }
      add(new THREE.TorusGeometry(1, 0.05 * girth, 6, 40, Math.PI), iron, mid, 3.2, z).scale.set(half, top - 3.2, half);
      add(new THREE.TorusGeometry(1, 0.014, 4, 40, Math.PI), lit, mid, 3.0, z + 0.05).scale.set(half - 0.3, top - 3.2, half);
    } else if (piece === 'rings') {
      const r = Math.min(half + 0.4, 7), squash = (top - 0.2) / r;   // tight enough to read as a tunnel of rings
      add(new THREE.TorusGeometry(r, 0.55 * girth, 10, 56), iron, mid, 0.2, z).scale.y = squash;
      add(new THREE.TorusGeometry(r - 0.62 * girth, 0.11, 6, 56), lit, mid, 0.2, z).scale.y = squash;
    } else if (piece === 'spires') {
      for (const s of [-1, 1]) {
        const x = mid + s * (half - 0.2), h = Math.min(roof, 14);
        add(new THREE.CylinderGeometry(0.06, 0.6 * girth, h, 5), iron, x, h / 2, z);
        for (let y = 2.6; y < h - 1; y += 1.7) add(new THREE.TorusGeometry(0.6 * girth * (1 - y / h) + 0.12, 0.05, 4, 16), lit, x, y, z, Math.PI / 2);
      }
    } else if (piece === 'cargo') {
      for (let k = -1; k <= 1; k++) {
        const x = mid + k * Math.min(half * 0.6, 4.5) + side * 0.8, w = 3 * girth, y = top - 1.3 - ((k + n) % 2 ? 0 : 0.8);
        slab(iron, x, y, z + k * 1.2, w, 2, 2.1, k * 0.25); for (const e of [-1.03, 1.03]) slab(lit, x, y + e, z + k * 1.2, w + 0.04, 0.1, 2.14, k * 0.25);
        for (const s of [-1, 1]) slab(iron, x + s * w * 0.4, (y + roof) / 2, z + k * 1.2, 0.06, roof - y, 0.06);
      }
    } else if (piece === 'beams') {
      for (const s of [-1, 1]) {
        const x = mid + s * (half - 0.3);
        add(new THREE.CylinderGeometry(0.09 * girth, 0.09 * girth, roof, 8), lit, x, roof / 2, z); add(new THREE.CylinderGeometry(0.55 * girth, 0.55 * girth, roof, 12, 1, true), glass, x, roof / 2, z);
        add(new THREE.CylinderGeometry(0.6 * girth, 0.8 * girth, 0.5, 12), iron, x, 0.25, z); slab(iron, x, top, z, 1.6, 0.35, 1.6);
      }
      slab(lit, mid, top, z, half * 2 - 0.6, 0.07, 0.07);
    } else if (piece === 'pipes') {
      const len = pitch * CS;
      for (const [off, y, r] of [[-0.85, top - 0.2, 0.55], [-0.5, top + 0.1, 0.3], [0.62, top - 0.7, 0.75]]) {
        const x = mid + off * half * side;
        add(new THREE.CylinderGeometry(r * girth, r * girth, len, 14, 1, true), iron, x, y, z, Math.PI / 2);
        add(new THREE.TorusGeometry(r * girth + 0.07, 0.07, 5, 20), lit, x, y, z);
      }
      slab(iron, mid, top + 0.35, z, half * 2, 0.22, 0.3);
    } else if (piece === 'wheels') {
      const r = Math.min(half * 0.75, 4.2) * girth, g = new THREE.Group(); g.position.set(mid + side * half * 0.35, top + 0.2, z); g.rotation.x = 0.35; here.add(g);
      add(new THREE.TorusGeometry(r, 0.22, 8, 40), iron, 0, 0, 0, Math.PI / 2, 0, 0, g); add(new THREE.TorusGeometry(r * 0.82, 0.06, 5, 40), lit, 0, -0.05, 0, Math.PI / 2, 0, 0, g);
      for (let k = 0; k < 6; k++) slab(iron, 0, 0, 0, r * 2, 0.12, 0.34, k * Math.PI / 6, 0, g);
      add(new THREE.SphereGeometry(0.5, 12, 8), lit, 0, 0, 0, 0, 0, 0, g); turners.push({ g, v: side * 0.5 });
    } else if (piece === 'crystals') {
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
        const h = (4 + ((n * 7 + k * 5 + s + 9) % 7) * 0.9) * girth, lean = s * (0.15 + k * 0.14);
        const m = add(new THREE.ConeGeometry(0.4 * girth + h * 0.07, h, 5), k % 2 ? lit : iron, mid + s * (half - 0.35 - k * 0.12), h / 2 - 0.2, z + (k - 1.5) * 0.7, 0, k, lean);
        if (k === 1) add(new THREE.ConeGeometry(0.75 * girth + h * 0.09, h * 1.15, 5), glass, m.position.x, h * 0.55, m.position.z, 0, k, lean);
      }
    } else {   // gantries: an overhead bridge with a lit underside and trusses
      const y = Math.min(top, 5.2);
      for (const s of [-1, 1]) slab(iron, mid + s * (half - 0.25), y / 2, z, 0.45, y, 0.45);
      slab(iron, mid, y, z, half * 2, 0.24, 1.7 * girth); slab(iron, mid, y + 0.9, z, half * 2, 0.1, 0.1);
      for (let x = mid - half + 0.8, k = 0; x < mid + half; x += 1.2, k++) slab(iron, x, y + 0.45, z, 0.07, 1.25, 0.07, 0, k % 2 ? 0.8 : -0.8);
      for (const s of [-1, 1]) slab(lit, mid, y - 0.13, z + s * 0.6 * girth, half * 2 - 0.5, 0.05, 0.14);
    }
  }
}
/* the goal, seen from far off: two columns of light beside the last door and a mark turning over it.  Fog does not hide it. */
let beacon = null;
function buildBeacon() {
  const c = cellCenter(DOOR.cx, DOOR.cz), h = ceilAt(c.x, c.z + CS), z = c.z + CS / 2 + 0.3;
  const lit = new THREE.MeshBasicMaterial({ color: 0xffe08a, toneMapped: false, fog: false }), halo = new THREE.MeshBasicMaterial({ color: 0xffc850, transparent: true, opacity: 0.18, fog: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const s of [-1, 1]) for (const [rad, mat] of [[0.14, lit], [0.55, halo]]) { const col = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 10, 1, true), mat); col.position.set(c.x + s * (CS / 2 + 0.35), h / 2, z); scene.add(col); }
  beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), lit); beacon.position.set(c.x, Math.min(h - 1.2, 5.6), z); scene.add(beacon);
  const glow = new THREE.PointLight(0xffd070, 40, 26, 1.3); glow.position.set(c.x, 4, z + 1.5); scene.add(glow);
}
/* the ribs that hold the glass up */
function roofFrames() {
  const cells = [...SKY].map(k => k.split(',').map(Number)).filter(([x, z]) => G(x, z) === 0), m = new THREE.MeshStandardMaterial({ color: 0x2c2e36, metalness: 0.85, roughness: 0.45 });
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(CS, 0.12, 0.14), m, cells.length * 2), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), one = V3(1, 1, 1), up = V3(0, 1, 0);
  cells.forEach(([x, z], i) => {
    Q.setFromAxisAngle(up, 0); M.compose(V3((x + 0.5) * CS, CH[z * MW + x] - 0.05, z * CS), Q, one); im.setMatrixAt(i * 2, M);
    Q.setFromAxisAngle(up, Math.PI / 2); M.compose(V3(x * CS, CH[z * MW + x] - 0.05, (z + 0.5) * CS), Q, one); im.setMatrixAt(i * 2 + 1, M);
  });
  im.frustumCulled = false; scene.add(im);
}

/* WINDOWS ON THE HULL (route decks): outer walls look out into space, and what is out there is fixed to the ship, so it tells where you are facing:
   the planet lies to the east, the sun to the west, a nebula ahead to the north, the drive glow astern to the south. */
const winFaces = new Set(), winMats = [];
function buildWindows() {
  if (!ROUTE) return;
  const faces = [];
  for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
    if (G(x, z) !== 0 || inRectW(cellCenter(x, z), REACT) || (x + z) % 2) continue;
    for (const [dx, dz] of dirs4) {
      let k = 1; while (G(x + dx * k, z + dz * k) === 1 && x + dx * k >= 0 && z + dz * k >= 0 && x + dx * k < MW && z + dz * k < MH) k++;
      if (k > 1 && (x + dx * k < 0 || z + dz * k < 0 || x + dx * k >= MW || z + dz * k >= MH)) { faces.push([x, z, dx, dz]); winFaces.add(x + ',' + z + ',' + dx + ',' + dz); }
    }
  }
  const look = [[[0.42, 0.16, 0.09], [0.86, 0.5, 0.26]], [[0.45, 0.33, 0.17], [0.93, 0.78, 0.48]], [[0.16, 0.14, 0.36], [0.55, 0.62, 0.86]]][(STAGE - 1) % 3];
  const mat = new THREE.ShaderMaterial({
    toneMapped: false, fog: false, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uLow: { value: new THREE.Vector3(...look[0]) }, uHigh: { value: new THREE.Vector3(...look[1]) } },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform float uT; uniform vec3 uLow, uHigh; varying vec3 vW;
      float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.13; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vW - cameraPosition);
        vec3 col = vec3(0.004, 0.006, 0.016);
        vec3 g = floor(d * 190.0); float st = h(g); col += vec3(step(0.9965, st)) * (0.35 + 0.65 * h(g + 7.0));
        vec3 sun = normalize(vec3(-1.0, 0.1, 0.15));
        float s = max(dot(d, sun), 0.0); col += vec3(1.0, 0.86, 0.6) * (smoothstep(0.9975, 0.999, s) + pow(s, 60.0) * 0.55);
        float neb = max(dot(d, vec3(0.0, 0.1, -0.995)), 0.0); col += vec3(0.32, 0.1, 0.42) * pow(neb, 3.0) * smoothstep(0.35, 0.8, fbm(d * 5.0)) * 1.5;
        float aft = max(dot(d, vec3(0.0, -0.1, 0.995)), 0.0); col += vec3(0.1, 0.45, 0.9) * pow(aft, 14.0) * (0.55 + 0.1 * sin(uT * 7.0));
        { vec3 M = normalize(vec3(0.3, 0.82, -0.48)); float md = dot(d, M); float mr = 0.34, mq = md * md - (1.0 - mr * mr);       // a moon hanging over the bow
          col += uHigh * pow(max(md, 0.0), 9.0) * 0.12;
          if (md > 0.0 && mq > 0.0) { vec3 mn = normalize(d * (md - sqrt(mq)) - M); float rock = fbm(mn * 6.0), pit = smoothstep(0.55, 0.75, fbm(mn * 14.0)); float lit = max(dot(mn, normalize(vec3(-1.0, 0.25, 0.3))), 0.0);
            col = mix(uLow, uHigh, rock) * (0.5 + 0.7 * rock - 0.25 * pit) * (0.08 + 1.1 * lit) * smoothstep(0.0, 0.012, mq); } }
        vec3 P = normalize(vec3(1.0, -0.78, 0.0)); float R = 0.8;
        float b = dot(d, P), q = b * b - (1.0 - R * R);
        float limb = sqrt(max(0.0, 1.0 - b * b)) - R;                       // how far the sight line passes outside the planet
        if (b > 0.0 && q > 0.0) {
          vec3 n = normalize(d * (b - sqrt(q)) - P);
          float a = uT * 0.004; vec3 m = vec3(n.x, n.y * cos(a) - n.z * sin(a), n.y * sin(a) + n.z * cos(a));
          float land = fbm(m * 5.0), fine = fbm(m * 23.0), ridge = 1.0 - abs(fbm(m * 9.0 + 4.0) * 2.0 - 1.0);
          vec3 c = mix(uLow, uHigh, smoothstep(0.34, 0.66, land)) * (0.7 + 0.6 * fine) - 0.12 * smoothstep(0.86, 0.98, ridge);
          c = mix(c, vec3(0.9, 0.9, 0.93), smoothstep(0.58, 0.8, fbm(m * 7.0 + vec3(uT * 0.006, 0.0, 0.0))) * 0.55);
          float light = 0.2 + 0.95 * max(dot(n, normalize(vec3(-0.75, 0.55, 0.2))), 0.0);
          col = c * light; col += uHigh * pow(1.0 - max(dot(n, -d), 0.0), 3.0) * 0.8;
        } else if (b > 0.0) col += (uHigh * 0.6 + vec3(0.15, 0.25, 0.45)) * exp(-max(limb, 0.0) * 34.0);
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  winMats.push(mat);
  const frameM = new THREE.MeshStandardMaterial({ color: 0x3a3740, metalness: 0.75, roughness: 0.45 }), W2 = 2.7, H2 = 1.55, Y = 1.72;
  const pane = new THREE.PlaneGeometry(W2, H2), hor = new THREE.BoxGeometry(W2 + 0.3, 0.16, 0.14), ver = new THREE.BoxGeometry(0.16, H2 + 0.1, 0.14), bar = new THREE.BoxGeometry(0.06, H2, 0.06);
  for (const [x, z, dx, dz] of faces) {
    const c = cellCenter(x, z), g = new THREE.Group(); g.position.set(c.x + dx * (CS / 2 - 0.02), Y, c.z + dz * (CS / 2 - 0.02)); g.rotation.y = Math.atan2(-dx, -dz);
    const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); g.add(o); };
    add(pane, mat, 0, 0, 0.01); add(hor, frameM, 0, H2 / 2 + 0.06, 0.05); add(hor, frameM, 0, -H2 / 2 - 0.06, 0.05);
    add(ver, frameM, -W2 / 2 - 0.07, 0, 0.05); add(ver, frameM, W2 / 2 + 0.07, 0, 0.05); add(bar, frameM, 0, 0, 0.04);
    scene.add(g);
  }
}

/* ----------------------------------------------------- lights, dressing */
const fixtures = [];
let fixMesh = null; const lightPool = [];
const hatches = [], pickups = [], dust = {}, doorState = { mesh: null, t: 0, open: false };
let lastDoor = false;   // the big boss is down and the reactor door has opened again: leave through it to clear the stage
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _S = V3(), _P = V3(), _E = new THREE.Euler();
function instanced(geo, mat, list) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach((mx, i) => m.setMatrixAt(i, mx)); m.count = list.length; m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; scene.add(m); return m;
}
function wallSides(cx, cz) {
  const out = [], x0 = cx * CS, z0 = cz * CS;
  if (G(cx + 1, cz) === 1) out.push({ n: V3(-1, 0, 0), p: V3(x0 + CS, 0, z0 + mr() * CS), ax: 'z' });
  if (G(cx - 1, cz) === 1) out.push({ n: V3(1, 0, 0), p: V3(x0, 0, z0 + mr() * CS), ax: 'z' });
  if (G(cx, cz + 1) === 1) out.push({ n: V3(0, 0, -1), p: V3(x0 + mr() * CS, 0, z0 + CS), ax: 'x' });
  if (G(cx, cz - 1) === 1) out.push({ n: V3(0, 0, 1), p: V3(x0 + mr() * CS, 0, z0), ax: 'x' });
  return winFaces.size ? out.filter(s => !winFaces.has(cx + ',' + cz + ',' + -Math.round(s.n.x) + ',' + -Math.round(s.n.z))) : out;
}
function bloodTex() {
  return canvasTex(256, 256, (x) => {
    const g = x.createRadialGradient(128, 128, 4, 128, 128, 120); g.addColorStop(0, 'rgba(90,6,12,.95)'); g.addColorStop(0.6, 'rgba(60,4,10,.7)'); g.addColorStop(1, 'rgba(40,0,6,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(70,5,10,.8)'; x.beginPath(); x.arc(128 + (Math.random() - 0.5) * 230, 128 + (Math.random() - 0.5) * 230, 1 + Math.random() * 7, 0, 6.3); x.fill(); }
  });
}
/* DECEASED CREW (reference sheet VT-02): a suited crewman who sat down against the wall and never got up. Scenery, not an enemy — and there are more of them the deeper you go. */
function makeCrew(seed) {
  let s = seed * 9973 + 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + r() * (b - a);
  const suitTex = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#c8c2b4'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { x.fillStyle = ['rgba(138,133,120,.35)', 'rgba(90,74,54,.3)', 'rgba(58,53,45,.18)', 'rgba(150,130,100,.3)'][i % 4]; x.beginPath(); x.ellipse(r() * w, r() * h, 2 + r() * 14, 1 + r() * 8, r() * 3, 0, 7); x.fill(); }
    x.strokeStyle = 'rgba(70,64,52,.45)'; for (let i = 0; i < 60; i++) { const px = r() * w, py = r() * h; x.lineWidth = 1 + r(); x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + rr(-20, 20), py + rr(-6, 6), px + rr(-30, 30), py + rr(-8, 8)); x.stroke(); }
    for (let i = 0; i < 9; i++) { const px = r() * w, py = r() * h; x.fillStyle = 'rgba(84,8,8,.85)'; x.beginPath(); x.ellipse(px, py, 4 + r() * 14, 3 + r() * 10, r() * 3, 0, 7); x.fill(); for (let k = 0; k < 14; k++) { x.beginPath(); x.arc(px + rr(-26, 26), py + rr(-22, 22), r() * 3, 0, 7); x.fill(); } x.fillRect(px + rr(-4, 4), py, 2, 10 + r() * 30); }
  });
  const suit = new THREE.MeshStandardMaterial({ map: suitTex, color: 0x5c5850, roughness: 0.85 }), grime = new THREE.MeshStandardMaterial({ color: 0x3c3a34, roughness: 0.75 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x3a352d, roughness: 0.75 }), visor = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.12, metalness: 0.7 }), ringM = new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.45, metalness: 0.7 });
  const gash = new THREE.MeshStandardMaterial({ color: 0x3a0404, roughness: 0.14, emissive: 0x160000 });
  const g = new THREE.Group();
  const add = (m, x, y, z, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  const lumpy = (rx, ry, rz, mat) => blob(rx, ry, rz, mat, { amp: 0.09, freq: 4.5, ws: 20, hs: 14 });
  const limb = (a, b, r0, r1, mat) => { const d = b.clone().sub(a), L = d.length(), geo = new THREE.CylinderGeometry(r1, r0, L, 12, 8), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(p.getY(i) * 46) * 0.05 + Math.sin(p.getX(i) * 60 + p.getZ(i) * 40) * 0.025; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } geo.computeVertexNormals(); const m = mesh(seedGeo(geo), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); g.add(m); const j = lumpy(r0, r0, r0, mat); j.position.copy(a); g.add(j); return m; };
  const lean = rr(0.08, 0.22) * (r() < 0.5 ? -1 : 1);
  /* torso, pack, chest box */
  add(lumpy(0.21, 0.15, 0.18, suit), 0, 0.15, 0.3);
  add(lumpy(0.235, 0.28, 0.165, suit), lean * 0.1, 0.45, 0.27, -0.08, 0, lean * 0.3);
  add(lumpy(0.27, 0.13, 0.17, suit), lean * 0.2, 0.63, 0.26, 0, 0, lean * 0.4);
  add(box(0.36, 0.46, 0.17, grime), lean * 0.12, 0.52, 0.09, -0.05, 0, lean * 0.3);
  add(box(0.2, 0.15, 0.07, ringM), lean * 0.12, 0.52, 0.45, -0.1, 0, lean * 0.3);
  for (let i = 0; i < 5; i++) add(box(0.028, 0.028, 0.02, i % 2 ? visor : grime), -0.06 + i * 0.03 + lean * 0.12, 0.53 + (i % 2) * 0.035, 0.49);
  for (const sd of [1, -1]) g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(sd * 0.09, 0.5, 0.46), V3(sd * 0.22, 0.36, 0.46), V3(sd * 0.26, 0.3, 0.3), V3(sd * 0.17, 0.4, 0.12)]), 18, 0.025, 7), ringM, false));
  add(mesh(new THREE.TorusGeometry(0.125, 0.032, 10, 24), ringM), lean * 0.3, 0.73, 0.29, Math.PI / 2 + 0.2, 0, lean);
  /* helmet: slumped forward and to one side */
  const head = new THREE.Group(); head.position.set(lean * 0.55, 0.86, 0.32); head.rotation.set(0.42, -lean, -lean * 1.5); g.add(head);
  const shell = sphere(0.165, suit, 28, 20); head.add(shell);
  const vis = mesh(new THREE.SphereGeometry(0.169, 28, 16, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.3, Math.PI * 0.42), visor, false); head.add(vis);
  for (const sd of [1, -1]) { const ear = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 14), ringM); ear.rotation.z = Math.PI / 2; ear.position.x = sd * 0.163; head.add(ear); }
  for (let i = 0; i < 16; i++) { const a = rr(-0.7, 0.7), b = rr(-0.3, 0.5), d = sphere(rr(0.004, 0.016), gash, 6, 5); d.position.set(Math.sin(a) * Math.cos(b) * 0.168, Math.sin(b) * 0.168, Math.cos(a) * Math.cos(b) * 0.168); d.scale.z = 0.3; d.lookAt(d.position.clone().multiplyScalar(2)); head.add(d); }
  /* arms fallen slack, gloves open on the floor */
  for (const sd of [1, -1]) {
    const sh = V3(sd * 0.27 + lean * 0.2, 0.62, 0.26), el = V3(sd * rr(0.34, 0.4), 0.3, rr(0.3, 0.4)), wr = V3(sd * rr(0.27, 0.38), 0.075, rr(0.56, 0.68));
    limb(sh, el, 0.092, 0.075, suit); limb(el, wr, 0.08, 0.052, suit);
    add(mesh(new THREE.TorusGeometry(0.052, 0.016, 8, 16), ringM, false), wr.x, wr.y, wr.z, 0.35);
    add(lumpy(0.052, 0.033, 0.065, grime), wr.x, 0.05, wr.z + 0.07);
    for (let k = 0; k < 4; k++) g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(wr.x + (k - 1.5) * 0.027, 0.06, wr.z + 0.11), V3(wr.x + (k - 1.5) * 0.032, 0.055, wr.z + 0.16), V3(wr.x + (k - 1.5) * 0.034, 0.02, wr.z + 0.185)]), 6, 0.0135, 6), grime, false));
  }
  /* legs stretched out and apart, one knee a little raised */
  [1, -1].forEach(sd => {
    const up = sd > 0 ? rr(0, 0.1) : 0, hip = V3(sd * 0.11, 0.14, 0.36), kn = V3(sd * rr(0.2, 0.27), 0.12 + up, 0.82), an = V3(sd * rr(0.3, 0.4), 0.11, rr(1.18, 1.3));
    limb(hip, kn, 0.125, 0.092, suit); limb(kn, an, 0.094, 0.07, suit);
    add(mesh(new THREE.TorusGeometry(0.076, 0.022, 8, 16), grime, false), an.x, an.y, an.z);
    add(lumpy(0.085, 0.1, 0.085, boot), an.x, 0.12, an.z + 0.06);
    add(box(0.15, 0.2, 0.1, boot), an.x, 0.14, an.z + 0.11, -0.25, sd * 0.3, sd * -0.15);
  });
  /* torn open at the belly and one thigh */
  for (const [x, y, z, w, ry, rz] of [[rr(-0.09, 0.09), 0.34, 0.45, 0.085, 0, rr(-0.8, 0.8)], [-0.175, 0.23, 0.62, 0.06, -0.4, 1.3]]) {
    add(blob(w, w * 0.3, 0.03, gash, { amp: 0.4, freq: 5, ws: 14, hs: 8 }), x, y, z, -0.2, ry, rz);
    for (let i = 0; i < 6; i++) add(cone(0.014, 0.05, suit, 4), x + (i - 2.5) * w * 0.36, y + (i % 2 ? 0.02 : -0.02), z + 0.012, i % 2 ? 1.1 : 2.1, ry, rz);
  }
  /* what ran out of him: a pool under the seat, spatter and a smear down the wall */
  const pool = canvasTex(256, 256, (x) => {
    const blot = (px, py, rx, ry, a) => { x.fillStyle = `rgba(72,4,6,${a})`; x.beginPath(); for (let k = 0; k <= 16; k++) { const t = k / 16 * 6.283, q = 0.72 + r() * 0.45; x.lineTo(px + Math.cos(t) * rx * q, py + Math.sin(t) * ry * q); } x.fill(); };
    blot(128, 110, 74, 66, 0.95); blot(110, 150, 40, 56, 0.9); blot(160, 134, 34, 30, 0.9); for (let i = 0; i < 40; i++) blot(rr(20, 236), rr(30, 236), rr(2, 8), rr(2, 7), 0.8);
  });
  const smear = canvasTex(256, 256, (x) => {
    x.fillStyle = 'rgba(96,6,8,.92)'; for (let i = 0; i < 90; i++) { const a = r() * 6.283, d = r() * r() * 110; x.beginPath(); x.arc(128 + Math.cos(a) * d, 80 + Math.sin(a) * d * 0.7, 1 + r() * (d < 30 ? 16 : 5), 0, 7); x.fill(); }
    for (let i = 0; i < 9; i++) x.fillRect(rr(80, 176), rr(60, 110), rr(2, 6), rr(40, 130));
    const gr = x.createLinearGradient(0, 80, 0, 250); gr.addColorStop(0, 'rgba(96,6,8,.85)'); gr.addColorStop(1, 'rgba(70,4,6,.55)'); x.fillStyle = gr; x.beginPath(); x.moveTo(104, 80); x.lineTo(152, 80); x.lineTo(144, 250); x.lineTo(114, 250); x.fill();
  });
  const decal = (tex, w, h, rough) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: rough, emissive: 0x0c0000, polygonOffset: true, polygonOffsetFactor: -3 })); return m; };
  add(decal(pool, 1.35, 1.35, 0.08), rr(-0.08, 0.08), 0.012, 0.55, -Math.PI / 2, 0, rr(-0.4, 0.4));
  add(decal(smear, 1.25, 1.5, 0.3), lean * 0.4, 0.78, 0.012);
  return g;
}
/* CREW WHO FELL ON THEIR FACE: out on the open floor, lying the way they went down.  Four ways — crawling on with one arm out, thrown flat,
   curled round the wound with the helmet rolled away, and cut down with the back torn open.  Flat, so they can be walked over. */
let proneKit = null;
function proneMats() {
  if (proneKit) return proneKit;
  let s = 4211; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + r() * (b - a);
  const suitTex = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#c8c2b4'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { x.fillStyle = ['rgba(138,133,120,.35)', 'rgba(90,74,54,.3)', 'rgba(58,53,45,.18)', 'rgba(150,130,100,.3)'][i % 4]; x.beginPath(); x.ellipse(r() * w, r() * h, 2 + r() * 14, 1 + r() * 8, r() * 3, 0, 7); x.fill(); }
    for (let i = 0; i < 12; i++) { const px = r() * w, py = r() * h; x.fillStyle = 'rgba(84,8,8,.85)'; x.beginPath(); x.ellipse(px, py, 4 + r() * 14, 3 + r() * 10, r() * 3, 0, 7); x.fill(); for (let k = 0; k < 14; k++) { x.beginPath(); x.arc(px + rr(-26, 26), py + rr(-22, 22), r() * 3, 0, 7); x.fill(); } }
  });
  const pool = canvasTex(256, 256, (x) => {
    const blot = (px, py, rx, ry, a) => { x.fillStyle = `rgba(72,4,6,${a})`; x.beginPath(); for (let k = 0; k <= 16; k++) { const t = k / 16 * 6.283, q = 0.72 + r() * 0.45; x.lineTo(px + Math.cos(t) * rx * q, py + Math.sin(t) * ry * q); } x.fill(); };
    blot(128, 128, 76, 70, 0.95); blot(104, 160, 40, 50, 0.9); blot(164, 104, 34, 30, 0.9); for (let i = 0; i < 46; i++) blot(rr(20, 236), rr(20, 236), rr(2, 8), rr(2, 7), 0.8);
  });
  const trail = canvasTex(128, 512, (x) => {   // dragged along: streaks that thin out behind
    for (let i = 0; i < 46; i++) { const px = 64 + rr(-30, 30), y0 = rr(0, 300), L = rr(60, 260); x.strokeStyle = `rgba(84,5,7,${rr(0.25, 0.8)})`; x.lineWidth = rr(1, 9); x.beginPath(); x.moveTo(px, y0); x.quadraticCurveTo(px + rr(-18, 18), y0 + L / 2, px + rr(-12, 12), y0 + L); x.stroke(); }
    const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = g; x.fillRect(0, 0, 128, 512);
  });
  const flat = (map, rough) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: rough, emissive: 0x0c0000, polygonOffset: true, polygonOffsetFactor: -3 });
  return (proneKit = {
    suits: [0x5c5850, 0x4c5662, 0x6a5238].map(c => new THREE.MeshStandardMaterial({ map: suitTex, color: c, roughness: 0.85 })),
    grime: new THREE.MeshStandardMaterial({ color: 0x3c3a34, roughness: 0.75 }), boot: new THREE.MeshStandardMaterial({ color: 0x3a352d, roughness: 0.75 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.12, metalness: 0.7 }), ringM: new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.45, metalness: 0.7 }),
    gash: new THREE.MeshStandardMaterial({ color: 0x3a0404, roughness: 0.14, emissive: 0x160000 }), hair: new THREE.MeshStandardMaterial({ color: 0x1c130c, roughness: 0.9 }),
    pool: flat(pool, 0.08), trail: flat(trail, 0.2),
  });
}
function makeProne(seed, pose) {
  let s = seed * 7717 + 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + r() * (b - a);
  const M = proneMats(), suit = M.suits[(r() * 3) | 0], g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const add = (m, x, y, z, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); body.add(m); return m; };
  const lumpy = (rx, ry, rz, mat) => blob(rx, ry, rz, mat, { amp: 0.09, freq: 4.5, ws: 18, hs: 12 });
  const limb = (a, b, r0, r1, mat) => { const d = b.clone().sub(a), L = d.length(), m = mesh(seedGeo(new THREE.CylinderGeometry(r1, r0, L, 10, 3)), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); body.add(m); add(lumpy(r0, r0 * 0.9, r0, mat), a.x, a.y, a.z); };
  const P = (x, y, z) => V3(x, y, z), side = r() < 0.5 ? -1 : 1;
  /* back up: hips, waist, shoulders, pack */
  add(lumpy(0.2, 0.13, 0.17, suit), 0, 0.14, 0);
  add(lumpy(0.23, 0.14, 0.26, suit), 0, 0.15, 0.27);
  add(lumpy(0.28, 0.14, 0.16, suit), 0, 0.15, 0.46);
  if (pose !== 3) { add(box(0.34, 0.15, 0.42, M.grime), 0.02 * side, 0.33, 0.3, rr(-0.06, 0.06), rr(-0.12, 0.12), rr(-0.12, 0.12)); add(box(0.2, 0.04, 0.16, M.ringM), 0.02 * side, 0.42, 0.34); }
  add(mesh(new THREE.TorusGeometry(0.11, 0.03, 8, 20), M.ringM), 0, 0.15, 0.62, 0.15);
  /* the head: helmet on its side, or bare with the helmet rolled off */
  const turn = side * rr(0.5, 1.1);
  if (pose === 2) {
    add(lumpy(0.11, 0.1, 0.12, M.hair), side * 0.03, 0.11, 0.75, 0.1, turn);
    const h = new THREE.Group(); h.position.set(side * rr(0.55, 0.75), 0.16, rr(0.75, 1.05)); h.rotation.set(rr(-0.4, 0.4), rr(0, 6.3), side * 1.7); body.add(h);
    h.add(sphere(0.165, suit, 24, 16), mesh(new THREE.SphereGeometry(0.169, 24, 14, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.3, Math.PI * 0.42), M.visor, false));
  } else {
    const h = new THREE.Group(); h.position.set(side * 0.03, 0.165, 0.79); h.rotation.set(1.25, turn, 0); body.add(h);
    h.add(sphere(0.165, suit, 24, 16), mesh(new THREE.SphereGeometry(0.169, 24, 14, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.3, Math.PI * 0.42), M.visor, false));
    for (const sd of [1, -1]) { const ear = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 12), M.ringM); ear.rotation.z = Math.PI / 2; ear.position.x = sd * 0.163; h.add(ear); }
  }
  /* arms: shoulder, elbow, wrist for each, by pose */
  const arms = [
    [[0.42, 0.09, 0.78], [0.2, 0.06, 1.14]], [[0.4, 0.09, 0.14], [0.36, 0.06, -0.2]],   // 0 one reaching on, one left behind
    [[0.56, 0.08, 0.5], [0.66, 0.06, 0.86]], [[0.58, 0.08, 0.36], [0.8, 0.06, 0.08]],     // 1 flung wide
    [[0.4, 0.09, 0.2], [0.08, 0.06, 0.24]], [[0.34, 0.09, 0.58], [0.04, 0.06, 0.5]],      // 2 folded under
    [[0.5, 0.09, 0.7], [0.28, 0.06, 0.94]], [[0.46, 0.09, 0.62], [0.5, 0.06, 0.98]],      // 3 both up by the head
  ];
  [1, -1].forEach((sd, i) => {
    const [e, w] = arms[pose * 2 + i], sh = P(sd * 0.27, 0.16, 0.47), el = P(sd * e[0] + rr(-0.04, 0.04), e[1], e[2] + rr(-0.05, 0.05)), wr = P(sd * w[0] + rr(-0.04, 0.04), w[1], w[2] + rr(-0.05, 0.05));
    limb(sh, el, 0.09, 0.072, suit); limb(el, wr, 0.075, 0.05, suit);
    add(lumpy(0.055, 0.03, 0.075, M.grime), wr.x + (wr.x - el.x) * 0.14, 0.045, wr.z + (wr.z - el.z) * 0.14, 0, Math.atan2(wr.x - el.x, wr.z - el.z));
  });
  /* legs: hip, knee, ankle */
  const legs = [
    [[0.3, 0.1, -0.42], [0.24, 0.09, -0.9]], [[0.13, 0.1, -0.48], [0.16, 0.09, -0.98]],
    [[0.34, 0.1, -0.44], [0.55, 0.09, -0.86]], [[0.3, 0.1, -0.46], [0.46, 0.09, -0.92]],
    [[0.52, 0.11, -0.14], [0.3, 0.09, -0.58]], [[0.1, 0.1, -0.45], [0.18, 0.09, -0.92]],
    [[0.16, 0.1, -0.46], [0.12, 0.09, -0.96]], [[0.36, 0.11, -0.34], [0.2, 0.09, -0.8]],
  ];
  [1, -1].forEach((sd, i) => {
    const [k, a] = legs[pose * 2 + i], hip = P(sd * 0.11, 0.14, -0.04), kn = P(sd * k[0] + rr(-0.04, 0.04), k[1], k[2] + rr(-0.05, 0.05)), an = P(sd * a[0] + rr(-0.05, 0.05), a[1], a[2] + rr(-0.05, 0.05));
    limb(hip, kn, 0.122, 0.09, suit); limb(kn, an, 0.092, 0.068, suit);
    add(lumpy(0.078, 0.07, 0.13, M.boot), an.x, 0.075, an.z - 0.09, 0, sd * rr(0, 0.5));
  });
  /* what killed them */
  if (pose === 3 || pose === 1) for (let i = 0; i < 3; i++) add(blob(0.022, 0.012, 0.17, M.gash, { amp: 0.4, freq: 5, ws: 10, hs: 6 }), -0.1 + i * 0.095, 0.29 - Math.abs(i - 1) * 0.02, 0.27 + i * 0.03, 0, 0.5);
  const lay = (mat, w, h, x, y, z, rz = 0) => add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat), x, y, z, -Math.PI / 2, 0, rz);
  lay(M.pool, rr(1.2, 1.7), rr(1.2, 1.7), side * rr(0, 0.2), 0.012 + rr(0, 0.003), rr(0.15, 0.45), rr(0, 6.3));
  if (pose === 0 || pose === 3) lay(M.trail, 0.75, rr(2.2, 3.2), rr(-0.08, 0.08), 0.016, -1.4, Math.PI);
  body.scale.x = side;
  g.userData.prone = pose;
  return g;
}
function buildProne() {
  const want = Math.min(12, 2 + Math.floor(STAGE / 5)), placed = []; let s = STAGE * 6151 + 29; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const inR = (x, z, q, m) => x >= q.x0 - m && x <= q.x1 + m && z >= q.z0 - m && z <= q.z1 + m;
  const cells = openCells.filter(([x, z]) => !inR(x, z, SPAWN, 0));
  for (let tries = 0; tries < 300 && placed.length < want && cells.length; tries++) {
    const [cx, cz] = cells[(r() * cells.length) | 0], x = (cx + 0.5 + (r() - 0.5) * 0.3) * CS, z = (cz + 0.5 + (r() - 0.5) * 0.3) * CS;
    if (placed.some(q => Math.hypot(q.x - x, q.z - z) < 11) || barrels.some(o => Math.hypot(o.x - x, o.z - z) < 2) || hatches.some(h => Math.hypot(h.g.position.x - x, h.g.position.z - z) < 3) || (dust.crew || []).some(q => Math.hypot(q.x - x, q.z - z) < 3)) continue;
    // lie along the way that has room, so nothing sticks into a wall
    const alongX = G(cx - 1, cz) === 0 && G(cx + 1, cz) === 0, alongZ = G(cx, cz - 1) === 0 && G(cx, cz + 1) === 0;
    const base = alongX && alongZ ? r() * Math.PI * 2 : (alongX ? Math.PI / 2 : 0) + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.4;
    const g = makeProne(STAGE * 53 + placed.length, (placed.length + STAGE) % 4); g.position.set(x, 0, z); g.rotation.y = base; scene.add(g);
    placed.push({ x, z });
  }
  dust.prone = placed;
}
function buildCrew() {
  const want = Math.min(16, 1 + Math.floor((STAGE - 1) / 7) + Math.round(HELL * 9)), placed = []; let s = STAGE * 7919 + 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const inR = (x, z, q, m) => x >= q.x0 - m && x <= q.x1 + m && z >= q.z0 - m && z <= q.z1 + m;
  const cells = openCells.filter(([x, z]) => !inR(x, z, SPAWN, 1) && !inR(x, z, REACT, 1) && !inR(x, z, HALL, 1) && wallSides(x, z).length);
  for (let tries = 0; tries < 200 && placed.length < want && cells.length; tries++) {
    const [cx, cz] = cells[(r() * cells.length) | 0], sides = wallSides(cx, cz), w = sides[(r() * sides.length) | 0];
    const x = w.ax === 'z' ? w.p.x : (cx + 0.5) * CS, z = w.ax === 'z' ? (cz + 0.5) * CS : w.p.z;
    if (placed.some(q => Math.hypot(q.x - x, q.z - z) < 14 - HELL * 8) || barrels.some(o => Math.hypot(o.x - x, o.z - z) < 2.2) || hatches.some(h => Math.hypot(h.g.position.x - x, h.g.position.z - z) < 4)) continue;
    const g = makeCrew(STAGE * 31 + placed.length); g.position.set(x, 0, z); g.rotation.y = Math.atan2(w.n.x, w.n.z); scene.add(g);
    addProp(x + w.n.x * 0.3, z + w.n.z * 0.3, 0.3); placed.push({ x, z, nx: w.n.x, nz: w.n.z });
  }
  dust.crew = placed;
}
/* HELL: past stage 18 the infested ship turns into a charnel pit, one layer at a time, full at stage 45:
   blood and drag trails -> bone heaps and things hanging from the ceiling -> burning wreckage and embers -> the deck splitting open over something red. Scenery only. */
const HELL = ROBO ? 0 : Math.max(0, Math.min(1, (STAGE - 18) / 27));
const hellfx = { fires: [], heaps: [], lights: [], embers: null, crackM: null, cells: 0 };
function mergePN(list) {
  const pos = [], nor = [];
  for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return m;
}
function buildHell() {
  if (HELL <= 0) return;
  let s = STAGE * 6151 + 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + r() * (b - a);
  const inR = (x, z, q, m) => x >= q.x0 - m && x <= q.x1 + m && z >= q.z0 - m && z <= q.z1 + m;
  const cells = openCells.filter(([x, z]) => !inR(x, z, SPAWN, 0) && !(!SD.bossless && inR(x, z, REACT, 0))); if (!cells.length) return;
  const cell = () => cells[(r() * cells.length) | 0]; hellfx.cells = cells.length;
  const wallSpot = () => { for (let i = 0; i < 20; i++) { const [cx, cz] = cell(), sides = wallSides(cx, cz); if (!sides.length) continue; const w = sides[(r() * sides.length) | 0]; return { x: w.ax === 'z' ? w.p.x : (cx + rr(0.1, 0.9)) * CS, z: w.ax === 'z' ? (cz + rr(0.1, 0.9)) * CS : w.p.z, n: w.n }; } return null; };
  const floorSpot = () => { const [cx, cz] = cell(); return { x: (cx + rr(0.1, 0.9)) * CS, z: (cz + rr(0.1, 0.9)) * CS }; };
  const o = new THREE.Object3D(), per = k => Math.round(cells.length * HELL * k);   // bigger decks get proportionally more
  const many = (geo, mat, n, place) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); let k = 0; for (let i = 0; i < n; i++) { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); if (place(o, i) === false) continue; o.updateMatrix(); m.setMatrixAt(k++, o.matrix); } m.count = k; m.frustumCulled = false; scene.add(m); return m; };
  const flat = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const decalM = (map, extra = {}) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.12, polygonOffset: true, polygonOffsetFactor: -2, emissive: 0x160102, ...extra });
  const blot = (x, px, py, rx, ry, a) => { x.fillStyle = `rgba(${60 + r() * 30 | 0},3,6,${a})`; x.beginPath(); for (let k = 0; k <= 18; k++) { const t = k / 18 * 6.283, q = 0.65 + r() * 0.55; x.lineTo(px + Math.cos(t) * rx * q, py + Math.sin(t) * ry * q); } x.fill(); };
  /* blood */
  const poolT = canvasTex(256, 256, (x) => { blot(x, 128, 128, 72, 66, 0.92); for (let i = 0; i < 9; i++) blot(x, 128 + rr(-70, 70), 128 + rr(-70, 70), rr(10, 32), rr(10, 30), 0.85); for (let i = 0; i < 60; i++) blot(x, rr(14, 242), rr(14, 242), rr(2, 6), rr(2, 6), 0.8); });
  const dragT = canvasTex(128, 512, (x) => { for (let i = 0; i < 46; i++) blot(x, 64 + Math.sin(i * 0.33) * 14 + rr(-6, 6), 20 + i * 10.2, rr(8, 26) * (1 - i / 80), rr(12, 24), 0.55); for (const u of [-1, 1]) { x.strokeStyle = 'rgba(70,3,6,.8)'; x.lineWidth = 5; x.beginPath(); x.moveTo(64 + u * 20, 40); for (let k = 1; k < 9; k++) x.lineTo(64 + u * (20 + rr(-5, 5)) + Math.sin(k) * 9, 40 + k * 52); x.stroke(); } });
  const splashT = canvasTex(256, 256, (x) => { for (let i = 0; i < 120; i++) { const a = r() * 6.283, d = r() * r() * 115; blot(x, 128 + Math.cos(a) * d, 90 + Math.sin(a) * d * 0.65, 1 + r() * (d < 34 ? 18 : 5), 1 + r() * (d < 34 ? 16 : 5), 0.9); } for (let i = 0; i < 12; i++) { x.fillStyle = 'rgba(70,3,6,.85)'; x.fillRect(rr(66, 190), rr(70, 110), rr(2, 6), rr(40, 140)); } });
  many(flat(), decalM(poolT), 10 + per(0.6), (m) => { const p = floorSpot(); m.position.set(p.x, 0.014, p.z); m.rotation.y = r() * 6.3; const k = rr(0.6, 1.4 + HELL * 1.4); m.scale.set(k, 1, k); });
  many(flat(), decalM(dragT), 4 + per(0.2), (m) => { const p = floorSpot(); m.position.set(p.x, 0.018, p.z); m.rotation.y = r() * 6.3; m.scale.set(rr(0.6, 1), 1, rr(1.8, 3.2)); });
  many(new THREE.PlaneGeometry(1, 1), decalM(splashT), 8 + per(0.55), (m) => { const w = SD.set !== 'ground' && wallSpot(); if (!w) return false; m.position.set(w.x + w.n.x * 0.02, rr(0.7, 2.2), w.z + w.n.z * 0.02); m.rotation.y = Math.atan2(w.n.x, w.n.z); const k = rr(0.9, 1.6 + HELL); m.scale.set(k, k, 1); });
  /* bone heaps, and what hangs from the ceiling */
  if (HELL > 0.2) {
    const boneM2 = new THREE.MeshStandardMaterial({ color: 0x8c7e60, roughness: 0.75 }), holeM = new THREE.MeshStandardMaterial({ color: 0x0a0504, roughness: 0.9 });
    const knob = x => new THREE.SphereGeometry(0.036, 6, 5).translate(x, 0, 0);
    const femur = mergePN([new THREE.CylinderGeometry(0.019, 0.019, 0.42, 6).rotateZ(Math.PI / 2), knob(-0.21), knob(0.21).translate(0, 0.022, 0), knob(0.21).translate(0, -0.022, 0)]);
    const skull = mergePN([new THREE.SphereGeometry(0.11, 12, 10).scale(1, 0.92, 1.08), new THREE.BoxGeometry(0.1, 0.07, 0.08).translate(0, -0.085, 0.055)]);
    const holes = mergePN([new THREE.SphereGeometry(0.03, 8, 6).translate(-0.04, -0.008, 0.1), new THREE.SphereGeometry(0.03, 8, 6).translate(0.04, -0.008, 0.1)]);
    const ribs = mergePN([0, 1, 2, 3, 4].map(i => new THREE.TorusGeometry(0.19 - Math.abs(i - 2) * 0.018, 0.013, 5, 14, Math.PI * 1.35).rotateZ(-0.55).translate(0, 0, i * 0.085)));
    const heaps = []; for (let i = 0; i < 6 + per(0.2); i++) { const w = wallSpot(); if (w) heaps.push({ x: w.x + w.n.x * 0.4, z: w.z + w.n.z * 0.4, nx: w.n.x, nz: w.n.z }); } hellfx.heaps = heaps;
    const near = (m, sp, up) => { const h = heaps[(r() * heaps.length) | 0]; if (!h) return false; const a = r() * 6.3, d = r() * r() * sp; m.position.set(h.x + Math.cos(a) * d, 0.04 + Math.max(0, 1 - d / sp) * r() * up, h.z + Math.sin(a) * d); };
    many(femur, boneM2, heaps.length * 18, m => { if (near(m, 0.8, 0.2) === false) return false; m.rotation.set(rr(-0.3, 0.3), r() * 6.3, rr(-0.35, 0.35)); m.scale.setScalar(rr(0.7, 1.2)); });
    const sk = []; many(skull, boneM2, heaps.length * 3, m => { if (near(m, 0.55, 0.22) === false) return false; m.position.y += 0.07; m.rotation.set(rr(-0.4, 0.3), r() * 6.3, rr(-0.5, 0.5)); m.updateMatrix(); sk.push(m.matrix.clone()); });
    const hm = many(holes, holeM, sk.length, m => { m.visible = true; }); sk.forEach((mx, i) => hm.setMatrixAt(i, mx)); hm.count = sk.length;
    many(ribs, boneM2, heaps.length, m => { if (near(m, 0.5, 0.06) === false) return false; m.position.y = 0.1; m.rotation.set(rr(-0.2, 0.2), r() * 6.3, rr(-0.25, 0.25)); });
    const gutM = new THREE.MeshStandardMaterial({ color: 0x561018, roughness: 0.16, emissive: 0x120103 }), meatM = new THREE.MeshStandardMaterial({ color: 0x3a070c, roughness: 0.2, emissive: 0x0c0002 });
    const hang = [0, 1, 2].map(v => { const parts = []; for (let j = 0; j < 3 + v; j++) { const ox = (r() - 0.5) * 0.5, oz = (r() - 0.5) * 0.5, L = rr(0.35, 1.15), pts = [V3(ox, 0, oz), V3(ox + rr(-0.1, 0.1), -L * 0.6, oz + rr(-0.1, 0.1)), V3(ox + rr(0.05, 0.2), -L, oz), V3(ox + rr(0.2, 0.36), -L * rr(0.3, 0.75), oz + rr(-0.1, 0.1))]; parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, rr(0.018, 0.04), 6)); parts.push(new THREE.SphereGeometry(rr(0.04, 0.09), 8, 6).scale(1, 1.5, 1).translate(ox, -L * 0.5, oz)); } return mergePN(parts); });
    for (let v = 0; v < 3; v++) many(hang[v], v === 1 ? meatM : gutM, per(0.08), m => { const w = !SD.set && wallSpot(); if (!w) return false; m.position.set(w.x + w.n.x * rr(0.3, 1.1), ceilAt(w.x + w.n.x * 0.5, w.z + w.n.z * 0.5) - 0.02, w.z + w.n.z * rr(0.3, 1.1)); m.rotation.y = r() * 6.3; });
  }
  /* fire */
  if (HELL > 0.4) {
    const char = new THREE.MeshStandardMaterial({ color: 0x0e0b0a, roughness: 0.7, metalness: 0.4, emissive: 0x2a0800, emissiveIntensity: 0.5 });
    const flameT = canvasTex(128, 256, (x) => { const g = x.createRadialGradient(64, 200, 4, 64, 170, 110); g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(0.3, 'rgba(255,140,20,.85)'); g.addColorStop(0.7, 'rgba(180,24,0,.4)'); g.addColorStop(1, 'rgba(90,0,0,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(64, 6); x.bezierCurveTo(88, 90, 128, 150, 108, 214); x.bezierCurveTo(94, 250, 34, 250, 20, 214); x.bezierCurveTo(0, 150, 44, 100, 64, 6); x.fill(); });
    const flameM = new THREE.SpriteMaterial({ map: flameT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (let i = 0; i < 200 && hellfx.fires.length < 3 + per(0.06); i++) {
      const w = wallSpot(); if (!w) continue; const x = w.x + w.n.x * 0.45, z = w.z + w.n.z * 0.45; if (hellfx.fires.some(f => Math.hypot(f.x - x, f.z - z) < 6)) continue;
      for (let k = 0; k < 7; k++) { const d = box(rr(0.15, 0.6), rr(0.06, 0.2), rr(0.1, 0.4), char); d.position.set(x + rr(-0.4, 0.4), rr(0.04, 0.24), z + rr(-0.4, 0.4)); d.rotation.set(rr(-0.5, 0.5), r() * 6.3, rr(-0.6, 0.6)); scene.add(d); }
      const tongues = []; for (let k = 0; k < 6; k++) { const sp = new THREE.Sprite(flameM), h = rr(0.6, 1.5) * (k < 2 ? 1.4 : 1); sp.center.set(0.5, 0.08); sp.position.set(x + rr(-0.3, 0.3), 0.08, z + rr(-0.3, 0.3)); scene.add(sp); tongues.push({ sp, h, w: h * rr(0.35, 0.55), ph: r() * 6.3 }); }
      addProp(x, z, 0.4); hellfx.fires.push({ x, z, nx: w.n.x, nz: w.n.z, tongues });
    }
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xff6a18, 0, 9, 1.6); scene.add(l); hellfx.lights.push(l); }
    const N = hellfx.fires.length * 40, pos = new Float32Array(N * 3), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    hellfx.embers = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff8a28, size: 0.035, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); hellfx.embers.frustumCulled = false; scene.add(hellfx.embers);
  }
  /* the deck splits */
  if (HELL > 0.55) {
    const crackT = canvasTex(256, 256, (x) => { const walk = (px, py, a, w, n) => { for (let i = 0; i < n; i++) { const nx = px + Math.cos(a) * 14, ny = py + Math.sin(a) * 14; for (const [col, k] of [['rgba(160,20,0,.35)', 4.5], ['rgba(255,90,10,.9)', 1.6], ['rgba(255,220,140,1)', 0.6]]) { x.strokeStyle = col; x.lineWidth = w * k; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); } if (r() < 0.22 && w > 1.2) walk(nx, ny, a + (r() < 0.5 ? 1 : -1) * rr(0.6, 1.2), w * 0.6, n >> 1); px = nx; py = ny; a += rr(-0.55, 0.55); w *= 0.93; } }; for (let i = 0; i < 3; i++) walk(128, 128, i * 2.1 + r(), 4, 8); });
    hellfx.crackM = new THREE.MeshBasicMaterial({ map: crackT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 });
    many(flat(), hellfx.crackM, Math.round((HELL - 0.45) * cells.length * 0.55), m => { const p = floorSpot(); m.position.set(p.x, 0.022, p.z); m.rotation.y = r() * 6.3; const k = rr(1.6, 3.4); m.scale.set(k, 1, k); });
  }
  /* the air itself turns the colour of an open furnace */
  const sky = new THREE.Color(0x2a0602); scene.fog.color.lerp(sky, HELL * 0.55); scene.background.copy(scene.fog.color); hemi.groundColor.lerp(new THREE.Color(0x6a1400), HELL * 0.6); hemi.intensity *= 1 + HELL * 0.6;
}
function updateHell(dt, t) {
  if (hellfx.crackM) hellfx.crackM.opacity = 0.7 + 0.3 * Math.sin(t * 1.3);
  if (!hellfx.fires.length) return;
  for (const f of hellfx.fires) for (const q of f.tongues) { const k = 0.75 + 0.25 * Math.sin(t * 11 + q.ph) + 0.18 * Math.sin(t * 23 + q.ph * 3); q.sp.scale.set(q.w * (1.1 - k * 0.2), q.h * k, 1); }
  const near = hellfx.fires.map(f => [(f.x - player.pos.x) ** 2 + (f.z - player.pos.z) ** 2, f]).sort((a, b) => a[0] - b[0]);
  hellfx.lights.forEach((l, i) => { const f = near[i] && near[i][0] < 400 ? near[i][1] : null; if (!f) { l.intensity = 0; return; } l.position.set(f.x, 0.9, f.z); l.intensity = 9 + 3 * Math.sin(t * 13 + i * 2) + 2 * Math.sin(t * 29 + i); });
  const a = hellfx.embers.geometry.attributes.position.array;
  for (let i = 0; i < a.length; i += 3) { const n = i / 3, f = hellfx.fires[(n / 40) | 0], u = (t * (0.25 + (n % 7) * 0.05) + n * 0.137) % 1; a[i] = f.x + Math.sin(n * 7.1 + u * 5) * (0.1 + u * 0.5); a[i + 1] = 0.2 + u * (WH - 0.3); a[i + 2] = f.z + Math.cos(n * 3.3 + u * 4) * (0.1 + u * 0.5); }
  hellfx.embers.geometry.attributes.position.needsUpdate = true;
}
function buildDressing() {
  const rr = () => mr();
  /* fixtures */
  const list = [], colors = [];
  for (const [cx, cz] of openCells) {
    if (SKY.has(cx + ',' + cz)) continue;
    const zone = zoneOf(cx, cz), key = (cx * 7 + cz * 13) % 3;
    if (!(zone > 0 ? key !== 1 : (cx + cz * 3) % 2 === 0)) continue;
    let r = rr(); if (INF > 0 && r < 0.5 && rr() < INFQ * 0.97) r = 0.6; const type = zone === 2 ? (r < 0.6 ? 'red' : r < 0.75 ? 'white' : 'dead') : (r < 0.5 ? 'white' : r < 0.72 ? 'dead' : 'red');
    const f = { x: (cx + 0.5) * CS, z: (cz + 0.5) * CS, zc: zoneCols[secZone[cz * MW + cx]], type, flick: type === 'white' && rr() < 0.4, ph: rr() * 20, idx: fixtures.length };
    fixtures.push(f);
  }
  const fg = new THREE.BoxGeometry(1.3, 0.07, 0.28);
  fixMesh = new THREE.InstancedMesh(fg, new THREE.MeshBasicMaterial({ toneMapped: false }), fixtures.length);
  fixtures.forEach((f, i) => { _M.compose(_P.set(f.x, ceilAt(f.x, f.z) - 0.04, f.z), _Q.setFromEuler(_E.set(0, f.idx % 2 ? Math.PI / 2 : 0, 0)), _S.set(1, 1, 1)); fixMesh.setMatrixAt(i, _M); fixMesh.setColorAt(i, new THREE.Color(0.02, 0.02, 0.02)); });
  fixMesh.instanceMatrix.needsUpdate = true; fixMesh.frustumCulled = false; scene.add(fixMesh); fixMesh.visible = !SD.set;
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffffff, 0, 14, 1.6); scene.add(l); lightPool.push(l); }

  /* pipes along the ceiling */
  const pm = [], pg = new THREE.CylinderGeometry(1, 1, 1, 8);
  for (const [cx, cz] of openCells) for (const s of wallSides(cx, cz)) {
    if (SD.set || rr() < 0.9) continue; const r = 0.05 + rr() * 0.07, y = WH - 0.25 - rr() * 0.35, off = 0.22 + rr() * 0.12;
    const pos = V3(s.p.x + s.n.x * off, y, s.p.z + s.n.z * off); const along = s.ax === 'z' ? V3(0, 0, 1) : V3(1, 0, 0);
    if (s.ax === 'z') pos.z = (cz + 0.5) * CS; else pos.x = (cx + 0.5) * CS;
    pm.push(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromUnitVectors(UP, along), V3(r, CS, r)));
    steam.leaks.push({ x: pos.x, y, z: pos.z, nx: s.n.x, nz: s.n.z });
  }
  instanced(pg, metal2, pm);

  /* alien growth on the walls (same bone-web flesh as the monsters) */
  const lumpGeo = blob(1, 0.55, 1, fleshMat, { amp: 0.28, freq: 2.2, ws: 20, hs: 14 }).geometry, lm = [];
  for (const [cx, cz] of openCells) {
    const zone = zoneOf(cx, cz), count = zone === 2 && SD.bossless ? 4 : 0;   // a big-boss arena stays bare: nothing to mistake the boss for
    for (let k = 0; k < count; k++) {
      const sides = wallSides(cx, cz); if (!sides.length) continue; const s = sides[(rr() * sides.length) | 0];
      const y = rr() < 0.25 ? 0.15 : 0.3 + rr() * (WH - 0.8), sc = 0.25 + rr() * (zone > 0 ? 0.9 : 0.55);
      const pos = V3(s.p.x + s.n.x * 0.08, y, s.p.z + s.n.z * 0.08); if (s.ax === 'z') pos.z = (cz + rr()) * CS; else pos.x = (cx + rr()) * CS;
      const q = new THREE.Quaternion().setFromUnitVectors(UP, s.n); q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, rr() * 6.28));
      lm.push(new THREE.Matrix4().compose(pos, q, V3(sc, sc * (0.6 + rr() * 0.8), sc)));
    }
  }
  const lumps = instanced(lumpGeo, fleshMat, lm); lumps.castShadow = false;

  /* hanging tendrils */
  const tgeos = [0, 1, 2].map(i => taperTube([V3(0, 0, 0), V3(0.08 * (i - 1), -0.5, 0.05), V3(-0.12 * (i - 1), -1.0 - i * 0.3, -0.06), V3(0.05, -1.5 - i * 0.5, 0.08)], 0.09, 0.012, tentMat, { seg: 18, rad: 8 }).geometry);
  const tm = [[], [], []];
  for (const [cx, cz] of openCells) { const zone = zoneOf(cx, cz); if (rr() < (zone === 2 && SD.bossless ? 0.25 : 0)) tm[(rr() * 3) | 0].push(new THREE.Matrix4().compose(V3((cx + 0.2 + rr() * 0.6) * CS, CH[cz * MW + cx], (cz + 0.2 + rr() * 0.6) * CS), new THREE.Quaternion().setFromAxisAngle(UP, rr() * 6.28), V3(1, 0.8 + rr() * 0.6, 1).multiplyScalar(0.8 + rr() * 0.6))); }
  tgeos.forEach((g, i) => instanced(g, tentMat, tm[i]));

  /* glowing veins crawling on walls */
  const veinMat = glow(1.3, 0xff2a22);
  for (let i = 0; i < 0; i++) {
    const [cx, cz] = openCells[(rr() * openCells.length) | 0], sides = wallSides(cx, cz); if (!sides.length) continue; const s = sides[(rr() * sides.length) | 0];
    const pts = []; let y = 0.2 + rr() * 2.4, along = rr() * CS; const base = s.ax === 'z' ? V3(0, 0, 1) : V3(1, 0, 0);
    for (let j = 0; j < 6; j++) { along += (rr() - 0.3) * 0.7; y += (rr() - 0.4) * 0.6; const p = V3(s.p.x, clamp(y, 0.1, WH - 0.1), s.p.z).addScaledVector(s.n, 0.06); if (s.ax === 'z') p.z = clamp(cz * CS + along, cz * CS + 0.1, (cz + 1) * CS - 0.1); else p.x = clamp(cx * CS + along, cx * CS + 0.1, (cx + 1) * CS - 0.1); pts.push(p); }
    const v = taperTube(pts, 0.035, 0.012, veinMat, { seg: 20, rad: 5 }); v.castShadow = false; scene.add(v);
  }

  /* egg pods + crates + blood */
  const eggGeo = blob(0.32, 0.5, 0.32, fleshMat, { amp: 0.1, ws: 20, hs: 14 }).geometry, em = [];
  for (const [cx, cz] of openCells) { const zone = zoneOf(cx, cz); if (zone !== 2 || !SD.bossless || rr() > 0.12) continue; const sides = wallSides(cx, cz); if (!sides.length) continue; const s = sides[(rr() * sides.length) | 0]; const p = V3(s.p.x + s.n.x * 0.35, 0.35, s.p.z + s.n.z * 0.35); if (s.ax === 'z') p.z = (cz + 0.2 + rr() * 0.6) * CS; else p.x = (cx + 0.2 + rr() * 0.6) * CS; em.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, rr() * 6), V3(1, 1, 1).multiplyScalar(0.7 + rr() * 0.7))); }
  instanced(eggGeo, fleshMat, em);
  /* explosive barrels: shoot one and it blows up everything around it (and you, if you stand too close) */
  for (const [cx, cz] of openCells) {
    if (barrels.length >= 16 || rr() > 0.07 || zoneOf(cx, cz) === 2 || (cx >= SPAWN.x0 - 2 && cx <= SPAWN.x1 + 2 && cz >= SPAWN.z0 - 2 && cz <= SPAWN.z1 + 2)) continue;
    const sides = wallSides(cx, cz); if (!sides.length) continue; const s = sides[(rr() * sides.length) | 0];
    const p = V3(s.p.x + s.n.x * 0.55, 0, s.p.z + s.n.z * 0.55); if (s.ax === 'z') p.z = (cz + 0.25 + rr() * 0.5) * CS; else p.x = (cx + 0.25 + rr() * 0.5) * CS;
    if (G(Math.floor(p.x / CS), Math.floor(p.z / CS)) !== 0 || barrels.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 7)) continue;
    makeBarrel(p.x, p.z);
  }
  const bt = bloodTex(), bm = new THREE.MeshStandardMaterial({ map: bt, transparent: true, depthWrite: false, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -2 }), bg = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < 0; i++) { const [cx, cz] = openCells[(rr() * openCells.length) | 0]; const d = new THREE.Mesh(bg, bm); d.rotation.x = -Math.PI / 2; d.rotation.z = rr() * 6; const sc = 0.8 + rr() * 2.2; d.scale.set(sc, sc, 1); d.position.set((cx + rr()) * CS, 0.012, (cz + rr()) * CS); scene.add(d); }

  /* the reactor: a huge pulsing hive core */
  const core = blob(2.6, 3.0, 1.6, fleshMat, { amp: 0.14, freq: 1.4, ws: 48, hs: 32 }); core.position.set((RX + 0.5) * CS, 1.7, 1.55 * CS);
  const hive = SD.bossless || SD.boss === 0; if (hive) scene.add(core);   // the hive is CREATURE-01's nest; other big bosses get an empty floor
  const coreLight = new THREE.PointLight(0xff2418, 14, 16, 1.5); coreLight.position.set((RX + 0.5) * CS, 1.8, 1.55 * CS + 2); scene.add(coreLight); dust.coreLight = coreLight; if (!hive) scene.remove(coreLight);
  for (let i = 0; i < (hive ? 8 : 0); i++) { const a = (i / 8) * 6.28; const t = taperTube([V3(Math.cos(a) * 1.2, 3.2, Math.sin(a) * 0.8), V3(Math.cos(a) * 2.4, 2.2, Math.sin(a) * 1.4), V3(Math.cos(a) * 3.2, 0.6, Math.sin(a) * 1.8)], 0.13, 0.05, tentMat, { seg: 20, rad: 8 }); t.position.copy(core.position).setY(0); scene.add(t); }

  /* the sealed reactor door */
  { const g = new THREE.Group(); g.position.copy(cellCenter(DOOR.cx, DOOR.cz)); g.position.y = 0;
    const slab = box(CS - 0.02, WH, 0.55, metal); slab.position.y = WH / 2; g.add(slab);
    for (const s of [-1, 1]) { const bar = box(0.18, WH - 0.4, 0.62, metal2); bar.position.set(s * (CS / 2 - 0.35), WH / 2, 0); g.add(bar); }
    const lockMat = glow(3.2, 0xff1408); for (let i = 0; i < 3; i++) { const l = box(0.9, 0.09, 0.62, lockMat); l.position.set(0, 0.9 + i * 0.7, 0); l.castShadow = false; g.add(l); }
    const hz = box(CS - 0.1, 0.3, 0.6, new THREE.MeshStandardMaterial({ color: 0xa88410, roughness: 0.6 })); hz.position.y = 0.3; g.add(hz);
    scene.add(g); doorState.mesh = g; }

  /* sliding bulkhead hatches across straight corridor cells; they open as the player (or a hostile) approaches */
  { const inR = (x, z, r, m) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m, taken = new Set();
    const frameM = new THREE.MeshStandardMaterial({ color: 0x2b282f, metalness: 0.8, roughness: 0.5 }), leafM = new THREE.MeshStandardMaterial({ color: 0x3a3a40, metalness: 0.85, roughness: 0.42 }), hazM = new THREE.MeshStandardMaterial({ color: 0xa88410, roughness: 0.6 });
    for (let z = 2; z < MH - 2; z++) for (let x = 2; x < MW - 2; x++) {
      if (SD.set || grid[z * MW + x] !== 0 || ((x * 7 + z * 13 + STAGE) % 6) !== 0 || [...switches, ...gates].some(o => Math.abs(o.cx - x) + Math.abs(o.cz - z) < 2)) continue;
      if (inR(x, z, HALL, 1) || inR(x, z, SPAWN, 1) || inR(x, z, REACT, 2) || (x === DOOR.cx && z <= DOOR.cz + 4)) continue;
      const alongX = G(x - 1, z) === 0 && G(x + 1, z) === 0 && G(x, z - 1) === 1 && G(x, z + 1) === 1, alongZ = G(x, z - 1) === 0 && G(x, z + 1) === 0 && G(x - 1, z) === 1 && G(x + 1, z) === 1;
      if (!alongX && !alongZ) continue;
      let near = false; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (taken.has((z + dz) * MW + x + dx)) near = true; if (near) continue;
      taken.add(z * MW + x);
      const g = new THREE.Group(), c = cellCenter(x, z); g.position.copy(c); g.rotation.y = alongX ? Math.PI / 2 : 0;   // door plane spans the corridor width
      const lintel = box(CS, 0.55, 0.7, frameM); lintel.position.y = WH - 0.27; g.add(lintel); const sill = box(CS, 0.14, 0.7, hazM); sill.position.y = 0.07; g.add(sill);
      for (const sd of [-1, 1]) { const jam = box(0.3, WH, 0.7, frameM); jam.position.set(sd * (CS / 2 - 0.15), WH / 2, 0); g.add(jam); }
      const leaves = []; for (const sd of [-1, 1]) { const lf = new THREE.Group(); const pl = box(CS / 2 - 0.12, WH - 0.7, 0.3, leafM); pl.position.set(sd * (CS / 4 - 0.02), (WH - 0.7) / 2 + 0.14, 0); lf.add(pl);
        for (let k = 0; k < 3; k++) { const rib = box(CS / 2 - 0.3, 0.07, 0.36, frameM); rib.position.set(sd * (CS / 4 - 0.02), 0.6 + k * 0.8, 0); lf.add(rib); }
        const stripe = box(0.2, WH - 0.9, 0.34, hazM); stripe.position.set(sd * 0.1, (WH - 0.7) / 2 + 0.14, 0); lf.add(stripe); g.add(lf); leaves.push(lf); }
      const lampM = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff2a1a, emissiveIntensity: 2.6 }), lamp = box(0.22, 0.12, 0.74, lampM); lamp.position.set(0, WH - 0.6, 0); lamp.castShadow = false; g.add(lamp);
      scene.add(g); hatches.push({ g, leaves, lampM, x: c.x, z: c.z, k: 0, was: false, tone: 0 });
    }
  }

  /* medkits at dead ends */
  const kitMat = new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.5 }), crossMat = glow(2.4, 0x33ff88); glowMats.pop();
  crossMat.emissive.set(0x22ff77);
  const spots = deadEnds.slice().sort(() => rr() - 0.5).slice(0, 7);
  for (const [cx, cz] of spots) {
    const g = new THREE.Group(), b = box(0.42, 0.3, 0.3, kitMat); g.add(b); const c1 = box(0.26, 0.06, 0.32, crossMat), c2 = box(0.06, 0.26, 0.32, crossMat); c1.castShadow = c2.castShadow = false; g.add(c1, c2);
    const c = cellCenter(cx, cz); g.position.set(c.x, 0.7, c.z); scene.add(g); pickups.push({ g, x: c.x, z: c.z, alive: true });
  }

  /* drifting dust */
  const n = 380, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 22; pos[i * 3 + 1] = Math.random() * WH; pos[i * 3 + 2] = (Math.random() - 0.5) * 22; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dust.pts = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xaab4c8, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false })); dust.pts.frustumCulled = false; scene.add(dust.pts); dust.pos = pos;
}

/* ---- steam: now and then a joint on one of the ceiling pipes blows, with a hiss; the one picked is near and preferably in view */
const steam = { leaks: [], puffs: [], cur: null, t: 0, left: 0, wait: 4, acc: 0, n: 0 };
function steamTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  for (let i = 0; i < 9; i++) { const px = 32 + Math.sin(i * 2.4) * 11, py = 32 + Math.cos(i * 3.7) * 11, g = x.createRadialGradient(px, py, 0, px, py, 19); g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }
  return new THREE.CanvasTexture(c);
}
function steamBurst(leak) {
  if (!steam.puffs.length) { const map = steamTex(); for (let i = 0; i < 200; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xaeb9c2, transparent: true, depthWrite: false, opacity: 0 })); sp.visible = false; scene.add(sp); steam.puffs.push({ sp, age: 9, life: 1, v: new THREE.Vector3() }); } }
  steam.cur = leak; steam.left = 3 + Math.random() * 2; steam.acc = 0;
  const d = Math.hypot(leak.x - player.pos.x, leak.z - player.pos.z); sfx.steam(Math.max(0.15, 1 - d / 18));
}
function updateSteam(dt) {
  steam.wait -= dt;
  if (steam.wait <= 0) {
    steam.wait = 6 + Math.random() * 6;
    const fx = -Math.sin(camera.rotation.y), fz = -Math.cos(camera.rotation.y), near = [], ahead = [];
    for (const l of steam.leaks) { const dx = l.x - camera.position.x, dz = l.z - camera.position.z, d = Math.hypot(dx, dz); if (d < 2 || d > 10) continue; near.push(l); if ((dx * fx + dz * fz) / d > 0.75) ahead.push(l); }
    const from = ahead.length && Math.random() < 0.8 ? ahead : near; if (from.length) steamBurst(from[Math.random() * from.length | 0]);
  }
  if (steam.left > 0) {
    steam.left -= dt; const l = steam.cur;
    for (steam.acc += dt * 62; steam.acc >= 1; steam.acc--) {
      const p = steam.puffs[steam.n++ % steam.puffs.length], sp = 3.4 + Math.random() * 3.6;
      p.age = 0; p.life = 2 + Math.random() * 1.3; p.h = 1 + Math.random() * 1.3; p.sp.material.color.set(0xb4bfc8).multiplyScalar(0.55 + Math.random() * 0.55); p.sp.visible = true; p.sp.position.set(l.x + l.nx * 0.08, l.y - 0.05, l.z + l.nz * 0.08);
      p.v.set(l.nx * sp * 0.75 + (Math.random() - 0.5) * 1.3, -sp * 0.55, l.nz * sp * 0.75 + (Math.random() - 0.5) * 1.3);
    }
  }
  let haze = 0;   // how thick it is right at the eyes
  for (const p of steam.puffs) {
    if (!p.sp.visible) continue; p.age += dt; const k = p.age / p.life; if (k >= 1) { p.sp.visible = false; continue; }
    // shoots out of the joint, slows, then hangs in a cloud around head height
    const drag = 1 - Math.min(0.5, dt * 1.9); p.v.x *= drag; p.v.z *= drag; p.v.y = lerp(p.v.y, (p.h - p.sp.position.y) * 1.8, Math.min(1, dt * 3));
    p.sp.position.addScaledVector(p.v, dt);
    const size = 0.15 + Math.min(1, k * 2.2) * 1.5 + k * 0.6; p.sp.scale.set(size, size, 1);
    const q = p.sp.position, c = camera.position, d = Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z), o = 0.52 * Math.min(1, k * 12) * Math.min(1, (1 - k) * 1.8);
    p.sp.material.opacity = o * clamp((d - 0.25) / 0.9, 0, 1); p.sp.material.rotation += dt * 0.5;   // a puff on the lens would pop, so it hands over to the veil
    if (d < size * 0.7) haze += o * (1 - d / (size * 0.7));
  }
  if (!steam.veil && haze > 0) { const v = steam.veil = document.createElement('div'); v.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 46%,rgba(196,208,216,.96),rgba(168,180,190,.86) 55%,rgba(120,132,142,.6))'; renderer.domElement.after(v); }
  if (steam.veil) { steam.haze = lerp(steam.haze || 0, state === 'play' ? clamp(haze * 0.16, 0, 0.82) : 0, 1 - Math.exp(-dt * 5)); steam.veil.style.opacity = steam.haze < 0.01 ? 0 : steam.haze.toFixed(3); }
}

/* ----------------------------------------------------------- per frame */
const trail = [];   // where the player has walked, in world metres (null = a break in the line)
const _best = [];
function updateWorld(dt, t) {
  if (setTick) setTick(dt, t, camera.position);
  // fixtures: colour + flicker, and drive a small pool of real lights from the nearest ones
  let ci = 0; const cam = camera.position;
  for (const f of fixtures) {
    let k = 0;
    if (f.type === 'white') { k = f.flick ? (Math.sin(t * 31 + f.ph) > -0.1 && Math.sin(t * 7.3 + f.ph * 2) > -0.7 ? 1 : 0.05) : 1; }
    else if (f.type === 'red') k = 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.2 + f.ph));
    if (f.zc && f.type !== 'dead') k = f.flick ? k : 1;
    f.k = k; if (f.zc && f.type !== 'dead') { fixMesh.setColorAt(f.idx, _col.set(f.zc.c).multiplyScalar(3.2 * k + 0.1)); continue; } fixMesh.setColorAt(f.idx, _col.set(f.type === 'white' ? (INF > 0 ? IP.lamp : 0xcfe2ff) : f.type === 'red' ? (INF > 0 ? IP.lamp : 0xff2418) : 0x0a0a0a).multiplyScalar(f.type === 'dead' ? 1 : 3.2 * k + 0.1));
  }
  fixMesh.instanceColor.needsUpdate = true;
  _best.length = 0;
  for (const f of fixtures) { if (f.type === 'dead' || f.k < 0.02) continue; const d = (f.x - cam.x) ** 2 + (f.z - cam.z) ** 2; if (d > 400) continue; let i = _best.length; _best.push(f); f._d = d; while (i > 0 && _best[i - 1]._d > d) { _best[i] = _best[i - 1]; i--; } _best[i] = f; if (_best.length > lightPool.length) _best.pop(); }
  lightPool.forEach((l, i) => { const f = _best[i]; if (!f) { l.intensity = 0; return; } l.position.set(f.x, Math.min(5.5, ceilAt(f.x, f.z) - 0.5), f.z); l.color.set(f.zc ? f.zc.c : INF > 0 ? IP.lampL : f.type === 'white' ? 0xbcd2ff : 0xff2a1a); l.intensity = (f.zc ? 22 : f.type === 'white' ? 20 : 15) * f.k; });
  if (dust.coreLight) dust.coreLight.intensity = 12 + 5 * Math.sin(t * 1.6) + (gStage === 'mid' ? 0 : 3);
  // door
  if (doorState.open && doorState.mesh.visible) { doorState.t += dt; doorState.mesh.position.y = Math.min(WH, doorState.t * 2.2); if (doorState.t > 1.6) doorState.mesh.visible = false; }
  // sliding hatches
  for (const h of hatches) {
    let want = Math.hypot(h.x - player.pos.x, h.z - player.pos.z) < 7.5; if (!want) for (const e of infected) if (!e.dead && Math.hypot(h.x - e.pos.x, h.z - e.pos.z) < 7) { want = true; break; }
    if (!want && gStage === 'mid' && !brute.dead && Math.hypot(h.x - brute.pos.x, h.z - brute.pos.z) < 8) want = true;
    h.k = lerp(h.k, want ? 1 : 0, 1 - Math.exp(-dt * 9)); const o = h.k * (CS / 2 - 0.1);
    h.leaves[0].position.x = -o; h.leaves[1].position.x = o;
    if (want !== h.was) { h.was = want; if (Math.hypot(h.x - player.pos.x, h.z - player.pos.z) < 9) sfx.door(); h.lampM.emissive.setHex(want ? 0x33ff88 : 0xff2a1a); }
  }
  // pickups
  for (const p of pickups) if (p.alive && !p.fly) { p.g.rotation.y += dt * 1.6; p.g.position.y = 0.7 + Math.sin(t * 2 + p.x) * 0.08; }
  updateHell(dt, t);
  updateSteam(dt);
  for (const m of winMats) m.uniforms.uT.value = t;
  // dust
  const a = dust.pos; for (let i = 0; i < a.length; i += 3) { a[i] += Math.sin(t * 0.4 + i) * dt * 0.05; a[i + 1] += dt * 0.03; if (a[i + 1] > WH) a[i + 1] = 0; }
  dust.pts.position.set(Math.round(cam.x / 22) * 22, 0, Math.round(cam.z / 22) * 22);
  flow.__t = (flow.__t || 0) - dt; if (flow.__t <= 0) { flow.__t = 0.2; bfs(Math.floor(player.pos.x / CS), Math.floor(player.pos.z / CS), flow); }
  const last = trail[trail.length - 1], step = last ? Math.hypot(player.pos.x - last[0], player.pos.z - last[1]) : 9;
  if (step > 0.6) { if (last && step > 6) trail.push(null); trail.push([player.pos.x, player.pos.z]); }
}
const _col = new THREE.Color();

/* ---------------------------------------------------------------- hud map: no walls, no dots - only the line you have walked, and which way you face */
const mapC = document.getElementById('map'), mapX = mapC.getContext('2d');
/* Where to go, once the way out is open (nothing before that: finding it is the game). */
function mapGoal() {
  if (gStage === 'mid') return doorState.open ? cellCenter(RX, REACT.z1) : null;
  if (gStage === 'main' && boss.dead) return EXIT ? cellCenter(EXIT.cx, EXIT.cz) : doorState.open ? cellCenter(DOOR.cx, DOOR.cz) : null;
  { const w = ROUTE && nextSwitch(); if (w) return goalPoint(w); }
  return null;
}
function drawGoal(k) {
  const g = mapGoal(); if (!g) return;
  const x = g.x * k, y = g.z * k, beat = (performance.now() % 900) / 900;
  mapX.save(); mapX.shadowColor = '#000'; mapX.shadowBlur = 3; mapX.strokeStyle = '#ffd24a'; mapX.fillStyle = '#ffd24a';
  { const w = nextSwitch(); if (w && w.col && Math.hypot((w.cx + 0.5) * CS - g.x, (w.cz + 0.5) * CS - g.z) < 1) mapX.strokeStyle = mapX.fillStyle = '#' + w.col.toString(16).padStart(6, '0'); }
  mapX.lineWidth = 2; mapX.globalAlpha = 1 - beat; mapX.beginPath(); mapX.arc(x, y, 4 + beat * 12, 0, 6.2832); mapX.stroke(); mapX.globalAlpha = 1;
  mapX.beginPath(); mapX.moveTo(x, y - 5); mapX.lineTo(x + 5, y); mapX.lineTo(x, y + 5); mapX.lineTo(x - 5, y); mapX.closePath(); mapX.fill();
  mapX.font = "900 11px Impact, 'Arial Black', sans-serif"; mapX.textAlign = 'center'; mapX.fillText('GO!', x, y < 22 ? y + 18 : y - 9);
  mapX.restore();
}
function drawMap() {
  const S = Math.min(6, 240 / MH, 240 / MW), W2 = MW * S, H2 = MH * S, k = S / CS; if (mapC.width !== W2 || mapC.height !== H2) { mapC.width = W2; mapC.height = H2; } mapX.clearRect(0, 0, W2, H2);
  mapX.lineJoin = mapX.lineCap = 'round'; mapX.strokeStyle = '#8fe8ff'; mapX.shadowColor = '#2ab8ff'; mapX.shadowBlur = 6; mapX.lineWidth = 1.6; mapX.globalAlpha = 0.85;
  mapX.beginPath(); let pen = false;
  for (const p of trail) { if (!p) { pen = false; continue; } if (pen) mapX.lineTo(p[0] * k, p[1] * k); else mapX.moveTo(p[0] * k, p[1] * k); pen = true; }
  if (pen) mapX.lineTo(player.pos.x * k, player.pos.z * k);
  mapX.stroke(); mapX.globalAlpha = 1;
  mapX.save(); mapX.translate(player.pos.x * k, player.pos.z * k); mapX.rotate(-player.yaw); mapX.fillStyle = '#fff'; mapX.beginPath(); mapX.moveTo(0, -5); mapX.lineTo(3.5, 4); mapX.lineTo(-3.5, 4); mapX.closePath(); mapX.fill(); mapX.restore();
  drawGoal(k);
}

/* ---------------------------------------------------------------- ambience */
let ambOn = false, bgmOn = false;
function startAmbience() {
  if (!bgmOn) { bgmOn = true; music.start(bgmTheme()); }   // the end screen stops the music: a retry has to start it again
  if (ambOn) return; ambOn = true;
  const ev = () => { try { const r = Math.random(); if (r < 0.14) sfx.thud(0.25); else if (r < 0.26) sfx.door(); else if (r < 0.36) sfx.squeak(0.4); else if (r < 0.48) sfx.vent(0.8); else if (r < 0.58) sfx.creak(0.8); else if (r < 0.68) sfx.spark(0.7); else if (r < 0.78) sfx.whisper(0.9); else if (INF > 0.25 && r < 0.92) { sfx.drip(1); setTimeout(() => sfx.drip(0.7), 380); } else if (INF > 0.25) sfx.squelch(0.7); else sfx.drip(0.7); } catch (e) {} setTimeout(ev, 6000 + Math.random() * 10000); };
  setTimeout(ev, 5000);
}


/* ---- INFESTATION growths: swellings on the walls, hanging drips and wet patches on the floor.  Instanced, so a hundred of them cost almost nothing. */
const infMats = [];
function buildInfestation() {
  if (INF <= 0) return;
  const skin = makeSkin({ flesh: IP.flesh, bone: IP.bone, scale: 9, bias: 0.16, width: 0.07, glow: INFBLOOD ? 1.1 : 0.7, glowColor: IP.glow, bump: 1.0, rough: INFBLOOD ? 0.4 : 0.85 });
  const slime = new THREE.MeshStandardMaterial({ color: IP.slime, roughness: INFBLOOD ? 0.18 : 0.5, metalness: 0.1, emissive: IP.slimeE, emissiveIntensity: 0.7 });
  const goo = new THREE.MeshStandardMaterial({ color: IP.goo, roughness: 0.12, metalness: 0.2, emissive: IP.gooE, emissiveIntensity: 0.6, transparent: true, opacity: 0.92 });
  infMats.push(slime, goo);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler();
  if (INFW.length) {                                                                                     // swellings: three or four blobs per spot, flat against the wall
    const geo = new THREE.IcosahedronGeometry(1, 2); { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(p.getX(i) * 5) * Math.cos(p.getY(i) * 4 + p.getZ(i) * 3)) * 0.18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } geo.computeVertexNormals(); }
    seedGeo(geo); const im = new THREE.InstancedMesh(geo, skin, INFW.length * 4); let n = 0;
    for (const w of INFW) for (let j = 0; j < 4; j++) {
      const r = 0.1 + Math.random() * 0.24, tx = -w.nz, tz = w.nx, off = (Math.random() - 0.5) * 1.7, y = 0.25 + Math.random() * (WH - 0.5);
      P.set(w.x + tx * off + w.nx * r * 0.35, y, w.z + tz * off + w.nz * r * 0.35); S.set(r, r * (0.8 + Math.random() * 0.8), r * 0.6); E.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); Q.setFromEuler(E);
      M.compose(P, Q, S); im.setMatrixAt(n++, M);
    }
    im.count = n; im.instanceMatrix.needsUpdate = true; scene.add(im);
  }
  if (INFC.length && !SD.set) {                                                                          // drips hang from the ceiling
    const geo = new THREE.ConeGeometry(1, 1, 7); geo.translate(0, -0.5, 0); const im = new THREE.InstancedMesh(geo, slime, INFC.length * 2); let n = 0;
    for (const c of INFC) for (let j = 0; j < 2; j++) { const r = 0.04 + Math.random() * 0.1, len = 0.3 + Math.random() * (0.5 + INFQ * 1.4); P.set(c.x + (Math.random() - 0.5) * 0.5, ceilAt(c.x, c.z) + 0.02, c.z + (Math.random() - 0.5) * 0.5); S.set(r, len, r); Q.identity(); M.compose(P, Q, S); im.setMatrixAt(n++, M); }
    im.count = n; im.instanceMatrix.needsUpdate = true; scene.add(im);
  }
  if (INFF.length) {                                                                                     // wet patches on the floor
    const geo = new THREE.CircleGeometry(1, 20); geo.rotateX(-Math.PI / 2); const im = new THREE.InstancedMesh(geo, goo, INFF.length); let n = 0;
    for (const f of INFF) { const r = 0.3 + Math.random() * 0.7; P.set(f.x, 0.012, f.z); S.set(r, 1, r * (0.6 + Math.random() * 0.6)); Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28); M.compose(P, Q, S); im.setMatrixAt(n++, M); }
    im.count = n; im.instanceMatrix.needsUpdate = true; scene.add(im);
  }
}
function infPulse(t) { if (INF <= 0) return; const k = 0.5 + 0.5 * Math.sin(t * 1.5); for (const m of infMats) m.emissiveIntensity = 0.5 + k * 0.7 * INFQ; }

let setTick = null;
/* the look of a warehouse or ground deck: its own floor, air and light, then the stacks and the sky */
function buildSet() {
  const inside = SD.set === 'warehouse', map = floorTexture(SD.set);
  floorMatS.map = floorMatS.bumpMap = map; floorMatS.color.set(0xffffff); floorMatS.metalness = inside ? 0.12 : 0; floorMatS.roughness = inside ? 0.62 : 0.95; floorMatS.needsUpdate = true;
  const bg = new THREE.Color(inside ? [0x0d0d11, 0x100c0c, 0x160a08][RUINB] : [0x241418, 0x2c1610, 0x3a0e08][RUINB]); scene.fog = new THREE.FogExp2(bg, inside ? 0.034 : 0.026); scene.background = bg;
  hemi.color.set(inside ? 0xb8c0d8 : 0x93a4e0); hemi.groundColor.set(inside ? 0x4a3420 : 0x5a3222); hemi.intensity = inside ? 1.7 : WH > 8 ? 2.8 : 1.6;
  const fleshy = RUIN > 1.1 ? { geo: blob(1, 0.55, 1, fleshMat, { amp: 0.28, freq: 2.2, ws: 20, hs: 14 }).geometry, mat: fleshMat } : null;
  setTick = dressSet(SD.set, { scene, camera, MW, MH, CS, WH, G, fixtures, openCells, ruin: RUIN, epic: STAGE >= FINAL_STAGE, flesh: fleshy, progress: Math.min(1, STAGE / FINAL_STAGE) });
}
function initWorld() {
  scene.remove(ground); scene.remove(shadowCatcher);
  key.castShadow = false; key.intensity = 0; rimR.intensity = 0; rimB.intensity = 0; underGlow.intensity = 0; underGlow.visible = false;
  { const T = SD.theme, bg = new THREE.Color(T.bg).lerp(new THREE.Color(IP.fog), INFQ * 0.8); scene.fog = new THREE.FogExp2(bg, T.dens * (1 + INFQ * 0.25)); scene.background = bg; scene.environmentIntensity = 0.05; hemi.color.set(T.hemi[0]).lerp(new THREE.Color(IP.hemi), INFQ * 0.75); hemi.groundColor.set(T.hemi[1]).lerp(new THREE.Color(IP.ground), INFQ * 0.75); hemi.intensity = T.hemi[2] * (1 + INFQ * 0.9);
    if (ROUTE && !SD.set) { hemi.intensity *= 2.8; scene.fog.density *= 0.55; scene.environmentIntensity = 0.16; } }   // big rooms have to be seen across
  buildMaze(); buildHeights(); placeSecrets(); buildShip(); buildInfestation(); buildSecretSlabs(); buildRoute(); buildCores(); buildDressing(); buildCrew(); buildProne(); buildHell(); if (SD.set) buildSet();
  const fl = new THREE.SpotLight(new THREE.Color(0xdfe8ff).lerp(new THREE.Color(INFBLOOD ? 0xffc8b8 : 0xe8f4b8), INFQ * 0.7), 48, 36, 0.5, 0.85, 1.3); fl.position.set(0.12, -0.02, 1.3); fl.target.position.set(0, 0, -6); camera.add(fl); camera.add(fl.target);
  const bf = new THREE.PointLight(0xaab8ff, 7, 11, 1.6); bf.position.set(0, 2.6, 1.4); root.add(bf);
  const bf2 = new THREE.PointLight(0xc8b4ff, 6, 10, 1.6); bf2.position.set(0, 2.4, 0.8); bRoot.add(bf2);
  bloom.strength = 0.42; bloom.threshold = 1.0; bloom.radius = 0.5;
}

/* =========================================================================
   INFECTED CREW: human-shaped grunts (WALKER / RUNNER / SPITTER)
   ========================================================================= */
const infected = [];
const skinH = makeSkin({ flesh: 0x6a5058, bone: 0xc8b8b4, scale: 11, bias: 0.16, width: 0.07, glow: 0.9, rough: 0.62 });
const skinR = makeSkin({ flesh: 0x7a3a3c, bone: 0xd8c6bc, scale: 9, bias: 0.3, width: 0.08, glow: 1.4, rough: 0.55 });
const suitMats = {
  walker: new THREE.MeshStandardMaterial({ color: 0x2f3946, roughness: 0.82, metalness: 0.1 }),
  runner: new THREE.MeshStandardMaterial({ color: 0x3a1c1c, roughness: 0.85, metalness: 0.05 }),
  spitter: new THREE.MeshStandardMaterial({ color: 0x9a5a10, roughness: 0.7, metalness: 0.1 }),
};
const stripeM = new THREE.MeshStandardMaterial({ color: 0xcfcfc4, roughness: 0.6 });
const eyeM = { walker: new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff3a22, emissiveIntensity: 1.7 }), runner: new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffa010, emissiveIntensity: 1.9 }), spitter: new THREE.MeshStandardMaterial({ color: 0, emissive: 0x40ff70, emissiveIntensity: 1.7 }) };
const acidM = new THREE.MeshStandardMaterial({ color: 0x0a2a10, emissive: 0x38ff60, emissiveIntensity: 2.4, roughness: 0.3 });
const HK = {
  walker: { hp: 110, speed: 2.5, dmg: 16, sc: 1.0, see: 14, reach: 2.0, rad: 0.6 },    // BROOD
  runner: { hp: 60, speed: 4.6, dmg: 12, sc: 1.0, see: 24, reach: 2.0, rad: 0.42 },    // HOUND
  spitter: { hp: 60, speed: 1.9, dmg: 0, sc: 1.0, see: 19, reach: 0, rad: 0.4 },       // SPORE
};
/* ---- lizard-folk: merged static parts per body segment, cached per kind ---- */
const hTmp = new THREE.Object3D();
function mergeGeos(gs) {
  const g = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv', 'aSeed']) {
    const sz = gs[0].attributes[n].itemSize; let tot = 0; for (const x of gs) tot += x.attributes[n].count;
    const arr = new Float32Array(tot * sz); let o = 0; for (const x of gs) { arr.set(x.attributes[n].array, o); o += x.attributes[n].array.length; }
    g.setAttribute(n, new THREE.BufferAttribute(arr, sz));
  }
  return g;
}
class Acc {
  constructor() { this.m = new Map(); }
  add(geo, mat, p, r, s) {
    hTmp.position.set(...(p || [0, 0, 0])); hTmp.rotation.set(...(r || [0, 0, 0])); hTmp.scale.set(...(s || [1, 1, 1])); hTmp.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(hTmp.matrix); if (!g.attributes.aSeed) seedGeo(g);
    let a = this.m.get(mat); if (!a) { a = []; this.m.set(mat, a); } a.push(g); return this;
  }
  build() { const o = []; for (const [mat, gs] of this.m) o.push([mergeGeos(gs), mat]); return o; }
}
const gTube = (pts, r0, r1, o) => taperTube(pts.map(p => V3(...p)), r0, r1, darkMat, o || { seg: 10, rad: 7 }).geometry;
const gBlob = (rx, ry, rz, o) => blob(rx, ry, rz, darkMat, o || { amp: 0.09, ws: 14, hs: 10 }).geometry;
const gCone = (r, h, seg = 5) => { const g = new THREE.ConeGeometry(r, h, seg); g.translate(0, h / 2, 0); return g; };
const gSph = (r, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const scaleSkin = (flesh, bone, glowC, sc = 20) => makeSkin({ flesh, bone, scale: sc, bias: 0.0, width: 0.03, glow: 0.1, rough: 0.55, glowColor: glowC });
const paleSkin = (flesh, bone) => makeSkin({ flesh, bone, scale: 24, bias: 0.0, width: 0.03, glow: 0.05, rough: 0.5, glowColor: 0xff3040 });
const bellySkin = (flesh, bone) => makeSkin({ flesh, bone, scale: 15, bias: 0, width: 0.04, glow: 0, rough: 0.6 });
const LZ = {
  walker: { skin: scaleSkin(0x5a4058, 0xa88aa6, 0xff4a5a), belly: bellySkin(0xb29cb0, 0xd0bccc), pale: paleSkin(0x9a8098, 0xdcc8d8) },
  runner: { skin: scaleSkin(0x6e3a4e, 0xb4788c, 0xff4a40, 22), belly: bellySkin(0xc09aa6, 0xd8b4bc), pale: paleSkin(0xa8788a, 0xe0b8c4) },
  spitter: { skin: scaleSkin(0x3e4468, 0x8a90bc, 0x60a0ff), belly: bellySkin(0xa4a6c8, 0xc4c6e0), pale: paleSkin(0x7c80a8, 0xc8cce4) },
};
const hornM = makeSkin({ flesh: 0x4a2c40, bone: 0xd0a4bc, scale: 7, bias: 0.55, width: 0.1, glow: 0, rough: 0.45 });
const clawM = new THREE.MeshStandardMaterial({ color: 0x2a1a28, roughness: 0.35, metalness: 0.2 });
const leatherM = new THREE.MeshStandardMaterial({ color: 0x6a4630, roughness: 0.8 });
const metalM = new THREE.MeshStandardMaterial({ color: 0x8a867f, roughness: 0.5, metalness: 0.5 });
const bladeM = new THREE.MeshStandardMaterial({ color: 0x6a645e, roughness: 0.6, metalness: 0.25 });
const clothTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#4a3a50'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 520; i++) { x.fillStyle = `rgba(${30 + Math.random() * 60 | 0},${16 + Math.random() * 34 | 0},${40 + Math.random() * 60 | 0},${0.25 + Math.random() * 0.3})`; x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 2 + Math.random() * 8, Math.random() * 3, 0, 6.3); x.fill(); }
  x.strokeStyle = 'rgba(10,4,14,0.35)'; for (let i = 0; i < 40; i++) { x.beginPath(); const sx = Math.random() * 256; x.moveTo(sx, 0); x.lineTo(sx + (Math.random() - 0.5) * 30, 256); x.stroke(); }
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 24; i++) { x.beginPath(); const cx = Math.random() * 256, cy = 20 + Math.random() * 230, rr = 5 + Math.random() * 14; for (let k = 0; k < 9; k++) { const a = k / 9 * 6.283, q = rr * (0.55 + Math.random() * 0.9); x[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const clothM = new THREE.MeshStandardMaterial({ map: clothTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 });
/* ragged cloth: an arc of a tapered, flared tube around the body (a = 0 is the front), with a torn jagged hem */
function gCloth(o) {
  const n = o.n || 12, R = 6, pos = [], uv = [], idx = [], zig = o.zig || 0.06;
  const hem = []; for (let i = 0; i <= n; i++) hem.push((i % 2 ? 1 : 0.25) * (0.5 + Math.random() * 0.8) * zig);
  const top = []; for (let i = 0; i <= n; i++) top.push(o.both ? (i % 2 ? 0.1 : 1) * Math.random() * zig : 0);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= R; j++) {
    const v = j / R, a = o.a0 + (o.a1 - o.a0) * i / n, rr = (o.r0 + (o.r1 - o.r0) * v) * (1 + 0.06 * Math.sin(i * 1.7 + j));
    let y = o.y0 + (o.y1 - o.y0) * v; y -= hem[i] * v * v; y += top[i] * (1 - v) * (1 - v);
    pos.push(Math.sin(a) * rr * (o.sx || 1), y, Math.cos(a) * rr * (o.sz || 1)); uv.push(i / n * 1.4, v);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) { const k = i * (R + 1) + j, m = (i + 1) * (R + 1) + j; idx.push(k, m, k + 1, m, m + 1, k + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const gBelt = (rx, rz, tube) => { const g = new THREE.TorusGeometry(1, tube, 6, 28); return g; };
function gKnife() {
  const sh = new THREE.Shape(), P = [[0, 0.026], [0.14, 0.034], [0.3, 0.014], [0.34, -0.012], [0.29, -0.03], [0.25, -0.022], [0.23, -0.044], [0.18, -0.032], [0.16, -0.055], [0.1, -0.04], [0.08, -0.058], [0.03, -0.042], [0, -0.03]];
  P.forEach(([x, y], i) => i ? sh.lineTo(x, y) : sh.moveTo(x, y)); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false }); g.translate(0, 0, -0.006); g.rotateY(-Math.PI / 2); return g;
}
const knifeGeo = gKnife(), knifeHandleGeo = (() => { const g = new THREE.CylinderGeometry(0.019, 0.017, 0.17, 8); g.rotateX(Math.PI / 2); return g; })();
function makeKnife() {
  const k = new THREE.Group(), bl = new THREE.Mesh(knifeGeo, bladeM); bl.position.z = 0.1; k.add(bl);
  const hd = new THREE.Mesh(knifeHandleGeo, leatherM); hd.position.z = 0.0; k.add(hd);
  const gd = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.075, 0.016), metalM); gd.position.z = 0.092; k.add(gd);
  const pm = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), metalM); pm.position.z = -0.09; k.add(pm);
  for (const z of [-0.04, 0.0, 0.04]) { const rg = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 5, 10), darkMat); rg.position.z = z; k.add(rg); }
  return k;
}
function buildKit(kind) {
  const { skin: sk, belly: bl, pale: pk } = LZ[kind];
  const w = kind === 'walker' ? 1.12 : kind === 'runner' ? 0.82 : 0.96, run = kind === 'runner', wk = kind === 'walker', sp = kind === 'spitter';
  const K = { torso: new Acc(), head: new Acc(), jaw: new Acc(), t1: new Acc(), t2: new Acc(), au: [new Acc(), new Acc()], ae: [new Acc(), new Acc()], wr: [new Acc(), new Acc()], fg: [new Acc(), new Acc()], ft: [new Acc(), new Acc()], lu: [new Acc(), new Acc()], lk: [new Acc(), new Acc()], la: [new Acc(), new Acc()], lt: [new Acc(), new Acc()] };
  const T = K.torso;
  T.add(gBlob(0.17 * w, 0.27, 0.13, { amp: 0.08, ws: 18, hs: 14 }), sk, [0, 0.33, 0]);
  T.add(gBlob(0.15 * w, 0.15, 0.125, { amp: 0.07, ws: 16, hs: 12 }), sk, [0, 0.03, -0.01]);
  T.add(gBlob(0.105 * w, 0.27, 0.06, { amp: 0.04, ws: 14, hs: 12 }), bl, [0, 0.3, 0.09]);
  for (const s of [-1, 1]) T.add(gBlob(0.08, 0.075, 0.08, { amp: 0.07, ws: 12, hs: 9 }), sk, [s * 0.2 * w, 0.54, 0]);
  T.add(gBlob(0.07, 0.1, 0.085, { amp: 0.06, ws: 12, hs: 9 }), sk, [0, 0.63, -0.02]);
  if (wk) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) T.add(gCone(0.02, 0.1 - i * 0.02, 5), hornM, [s * (0.2 + i * 0.03), 0.6 - i * 0.04, -0.02], [-0.2, 0, -s * (0.9 + i * 0.1)]);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) T.add(gTube([[s * 0.04, 0.55 - i * 0.07, 0.115], [s * 0.1, 0.55 - i * 0.07, 0.11], [s * 0.16 * w, 0.54 - i * 0.07, 0.05]], 0.007, 0.007, { seg: 6, rad: 5 }), bl, [0, 0, 0]);
  // clothing: ragged cloak over the shoulders, collar, tattered loincloth, belts, chest strap
  T.add(gCloth({ a0: 0.55 * Math.PI, a1: 1.45 * Math.PI, n: 14, r0: 0.2, r1: 0.27, y0: 0.65, y1: 0.1, sx: 0.95 * w, sz: 0.88, zig: 0.12 }), clothM);
  T.add(gCloth({ a0: 0.25 * Math.PI, a1: 1.75 * Math.PI, n: 16, r0: 0.085, r1: 0.17, y0: 0.76, y1: 0.58, sx: 1, sz: 1.05, zig: 0.05, both: true }), clothM);
  T.add(gCloth({ a0: -0.4 * Math.PI, a1: 0.4 * Math.PI, n: 8, r0: 0.15, r1: 0.19, y0: 0.1, y1: -0.2, sx: w, sz: 1, zig: 0.07 }), clothM);
  T.add(gCloth({ a0: 0.62 * Math.PI, a1: 1.38 * Math.PI, n: 8, r0: 0.16, r1: 0.2, y0: 0.1, y1: -0.22, sx: w, sz: 1, zig: 0.08 }), clothM);
  T.add(gBelt(), leatherM, [0, 0.105, 0], [Math.PI / 2, 0, 0], [0.139 * w, 0.114, 0.13 * 0.14]);
  T.add(gBelt(), leatherM, [0, 0.035, 0], [Math.PI / 2, 0, 0], [0.153 * w, 0.126, 0.14 * 0.14]);
  T.add(new THREE.BoxGeometry(0.05, 0.045, 0.014), metalM, [0, 0.07, 0.132]);
  T.add(gTube([[0.15 * w, 0.6, 0.06], [0.03, 0.36, 0.14], [-0.14 * w, 0.1, 0.125]], 0.017, 0.017, { seg: 12, rad: 6 }), leatherM);
  T.add(new THREE.BoxGeometry(0.032, 0.036, 0.012), metalM, [0.04, 0.4, 0.14], [0, 0, -0.5]);
  T.add(new THREE.BoxGeometry(0.05, 0.1, 0.03), leatherM, [-0.14 * w, 0.04, 0.1], [0, 0.3, 0]);
  // head
  const H = K.head;
  H.add(gTube([[0, -0.15, -0.07], [0, -0.06, -0.01], [0, 0.04, 0.03]], 0.062, 0.046, { seg: 8, rad: 8 }), sk);
  H.add(gBlob(0.078, 0.07, 0.09, { amp: 0.05, ws: 16, hs: 12 }), pk, [0, 0.075, -0.01]);
  H.add(gBlob(0.056, 0.045, 0.125, { amp: 0.04, ws: 16, hs: 12 }), pk, [0, 0.052, 0.1]);
  H.add(gBlob(0.052, 0.025, 0.1, { amp: 0.03, ws: 12, hs: 8 }), bl, [0, 0.02, 0.1]);
  for (const s of [-1, 1]) {
    H.add(gBlob(0.034, 0.014, 0.055, { amp: 0.05, ws: 10, hs: 8 }), hornM, [s * 0.058, 0.125, 0.045], [0, 0, -s * 0.25]);
    H.add(gBlob(0.007, 0.032, 0.006, { amp: 0, ws: 6, hs: 6 }), darkMat, [s * 0.062, 0.1, 0.078]);
    H.add(gSph(0.007, 6, 5), darkMat, [s * 0.02, 0.064, 0.222]);
    H.add(gCone(0.014, 0.05, 4), hornM, [s * 0.075, 0.04, -0.03], [0, 0, -s * 1.4]);
  }
  if (sp) for (const s of [-1, 1]) { H.add(gBlob(0.11, 0.1, 0.01, { amp: 0.03, ws: 14, hs: 8 }), sk, [s * 0.1, 0.09, -0.05], [0, s * 0.95, 0]); for (let i = 0; i < 4; i++) H.add(gTube([[s * 0.07, 0.08, -0.03], [s * 0.12, 0.08 + (i - 1.5) * 0.03, -0.09], [s * 0.19, 0.08 + (i - 1.5) * 0.06, -0.16]], 0.006, 0.003, { seg: 6, rad: 5 }), hornM); }
  else for (const s of [-1, 1]) H.add(gTube([[s * 0.04, 0.12, -0.04], [s * 0.07, 0.17, -0.12], [s * 0.08, 0.2, -0.26 - (wk ? 0.08 : 0)]], 0.02, 0.003, { seg: 10, rad: 6 }), hornM);
  for (let i = 0; i < 5; i++) H.add(gCone(0.012, 0.055 - i * 0.006, 4), hornM, [0, 0.15 - i * 0.004, -0.02 - i * 0.04], [-1.1 - i * 0.1, 0, 0]);
  H.add(gBlob(0.045, 0.02, 0.1, { amp: 0.02, ws: 10, hs: 8 }), mouthMat, [0, 0.012, 0.1]);
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) { const z = 0.03 + i * 0.022; H.add(gCone(0.008, 0.03 + (i % 3 === 1 ? 0.015 : 0), 4), toothMat, [s * (0.043 - i * 0.0012), 0.012, z], [Math.PI, 0, 0]); }
  for (const s of [-1, 1]) H.add(gCone(0.009, 0.04, 4), toothMat, [s * 0.016, 0.014, 0.215], [Math.PI, 0, 0]);
  // jaw
  const J = K.jaw;
  J.add(gBlob(0.046, 0.02, 0.12, { amp: 0.03, ws: 12, hs: 8 }), sk, [0, -0.02, 0.09]);
  J.add(gBlob(0.04, 0.014, 0.09, { amp: 0.02, ws: 10, hs: 8 }), bl, [0, -0.034, 0.08]);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) J.add(gCone(0.008, 0.028, 4), toothMat, [s * (0.036 - i * 0.001), 0.0, 0.04 + i * 0.022]);
  for (const s of [-1, 1]) J.add(gCone(0.01, 0.055, 4), toothMat, [s * 0.026, 0.0, 0.205]);
  J.add(gTube([[0, -0.004, 0.02], [0, 0.0, 0.12], [0, 0.004, 0.21]], 0.012, 0.004, { seg: 8, rad: 5 }), mouthMat);
  // arms: shoulder -> elbow -> wrist -> knuckles -> fingertips, each a separate joint with overlapping muscle/joint blobs
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, Au = K.au[i], Ae = K.ae[i], Wr = K.wr[i], Fg = K.fg[i], Ft = K.ft[i], fl = run ? 1.35 : 1, mu = wk ? 1.2 : 1;
    Au.add(gBlob(0.066 * mu, 0.068 * mu, 0.062 * mu, { amp: 0.07, ws: 12, hs: 9 }), sk, [0, -0.01, 0]);
    Au.add(gBlob(0.048 * mu, 0.115, 0.05 * mu, { amp: 0.06, ws: 12, hs: 10 }), sk, [0, -0.11, 0.006]);
    Au.add(gTube([[0, 0, 0], [s * 0.01, -0.15, 0.012], [0, -0.3, 0]], 0.044, 0.03, { seg: 9, rad: 8 }), sk);
    Au.add(gBlob(0.04, 0.036, 0.04, { amp: 0.05, ws: 10, hs: 8 }), sk, [0, -0.3, -0.004]);
    Au.add(gCone(0.014, 0.06, 4), hornM, [0, -0.3, -0.03], [-2.3, 0, 0]);
    Ae.add(gBlob(0.037, 0.034, 0.037, { amp: 0.04, ws: 10, hs: 8 }), sk, [0, 0, -0.004]);
    Ae.add(gBlob(0.04, 0.095, 0.042, { amp: 0.06, ws: 12, hs: 10 }), sk, [0, -0.085, 0.004]);
    Ae.add(gTube([[0, 0, 0], [0, -0.15, 0.008], [0, -0.3, 0]], 0.034, 0.019, { seg: 9, rad: 8 }), sk);
    Ae.add(gTube([[-s * 0.012, -0.05, -0.022], [-s * 0.012, -0.17, -0.022], [-s * 0.004, -0.29, -0.015]], 0.008, 0.006, { seg: 7, rad: 5 }), hornM);
    Ae.add(gBlob(0.024, 0.024, 0.024, { amp: 0.04, ws: 8, hs: 6 }), sk, [0, -0.3, 0]);
    for (const y of [-0.235, -0.268]) Ae.add(new THREE.TorusGeometry(1, 0.3, 6, 14), leatherM, [0, y, 0], [Math.PI / 2, 0, 0], [0.027, 0.027, 0.027]);
    Wr.add(gBlob(0.03, 0.04, 0.019, { amp: 0.05, ws: 10, hs: 8 }), sk, [0, -0.04, 0.004]);
    Wr.add(gBlob(0.026, 0.03, 0.012, { amp: 0.03, ws: 8, hs: 6 }), bl, [0, -0.04, 0.012]);
    Wr.add(gTube([[-s * 0.02, -0.025, 0.004], [-s * 0.04, -0.06, 0.03], [-s * 0.046, -0.085, 0.055]], 0.01, 0.005, { seg: 6, rad: 5 }), sk);
    Wr.add(gCone(0.006, 0.04, 4), clawM, [-s * 0.046, -0.085, 0.055], [Math.PI - 0.7, 0, 0]);
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 0.022, len = (j === 1 ? 1.15 : 1) * fl;
      Fg.add(gBlob(0.011, 0.011, 0.011, { amp: 0.03, ws: 6, hs: 5 }), sk, [x, 0, 0]);
      Fg.add(gTube([[x, 0, 0], [x, -0.03 * len, 0.004], [x, -0.058 * len, 0.008]], 0.0095, 0.0075, { seg: 5, rad: 5 }), sk);
      Ft.add(gBlob(0.0085, 0.0085, 0.0085, { amp: 0.03, ws: 6, hs: 5 }), sk, [x, 0, 0]);
      Ft.add(gTube([[x, 0, 0], [x, -0.028 * len, 0.01], [x, -0.05 * len, 0.022]], 0.0075, 0.0035, { seg: 5, rad: 5 }), sk);
      Ft.add(gCone(0.0065, 0.05 * fl, 4), clawM, [x, -0.05 * len, 0.022], [Math.PI - 0.55, 0, 0]);
    }
  }
  // legs: digitigrade, hip -> knee -> ankle -> toes, with muscle masses and joint blobs at every pivot
  for (let i = 0; i < 2; i++) {
    const Lu = K.lu[i], Lk = K.lk[i], La = K.la[i], Lt = K.lt[i], mu = wk ? 1.12 : 1;
    Lu.add(gBlob(0.075 * mu, 0.07, 0.075 * mu, { amp: 0.06, ws: 10, hs: 8 }), sk, [0, 0, 0]);
    Lu.add(gTube([[0, 0, 0], [0, -0.22, 0.06], [0, -0.46, 0]], 0.08 * mu, 0.05, { seg: 9, rad: 8 }), sk);
    Lu.add(gBlob(0.08 * mu, 0.16, 0.085 * mu, { amp: 0.07, ws: 12, hs: 10 }), sk, [0, -0.13, 0.03]);
    Lk.add(gBlob(0.05, 0.05, 0.05, { amp: 0.05, ws: 10, hs: 8 }), sk, [0, 0, 0]);
    Lk.add(gCone(0.013, 0.045, 4), hornM, [0, 0.005, 0.045], [Math.PI / 2 - 0.2, 0, 0]);
    Lk.add(gTube([[0, 0, 0], [0, -0.17, -0.07], [0, -0.33, 0]], 0.05, 0.028, { seg: 9, rad: 8 }), sk);
    Lk.add(gBlob(0.04, 0.1, 0.042, { amp: 0.06, ws: 10, hs: 8 }), sk, [0, -0.1, -0.04]);
    Lk.add(gBlob(0.03, 0.03, 0.03, { amp: 0.04, ws: 8, hs: 6 }), sk, [0, -0.33, 0]);
    Lk.add(gCone(0.012, 0.07, 4), hornM, [0, -0.31, -0.03], [-Math.PI / 2 - 0.45, 0, 0]);
    La.add(gTube([[0, 0, 0], [0, -0.07, 0.025], [0, -0.14, 0.005]], 0.027, 0.022, { seg: 7, rad: 7 }), sk);
    La.add(gBlob(0.034, 0.02, 0.07, { amp: 0.04, ws: 10, hs: 8 }), sk, [0, -0.148, 0.04]);
    La.add(gBlob(0.02, 0.012, 0.05, { amp: 0.03, ws: 8, hs: 6 }), bl, [0, -0.158, 0.05]);
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 0.026, len = j === 1 ? 1.15 : 1;
      Lt.add(gBlob(0.012, 0.011, 0.012, { amp: 0.03, ws: 6, hs: 5 }), sk, [x, 0, 0]);
      Lt.add(gTube([[x, 0, 0], [x, -0.004, 0.04 * len], [x, -0.012, 0.075 * len]], 0.0115, 0.0065, { seg: 5, rad: 5 }), sk);
      Lt.add(gCone(0.0075, 0.05 * len, 4), clawM, [x, -0.012, 0.075 * len], [Math.PI / 2 + 0.3, 0, 0]);
    }
  }
  // tail
  K.t1.add(gTube([[0, 0, 0], [0, 0.015, -0.15], [0, 0.0, -0.3]], 0.082 * w, 0.05, { seg: 10, rad: 8 }), sk);
  K.t2.add(gTube([[0, 0, 0], [0, 0.0, -0.2], [0, 0.03, -0.44]], 0.05, 0.005, { seg: 12, rad: 7 }), sk);
  for (let i = 0; i < 4; i++) K.t1.add(gCone(0.02, 0.07 - i * 0.01, 4), hornM, [0, 0.06 - i * 0.008, -0.04 - i * 0.07], [-1.2, 0, 0]);
  for (let i = 0; i < 3; i++) K.t2.add(gCone(0.014, 0.05 - i * 0.012, 4), hornM, [0, 0.035, -0.04 - i * 0.1], [-1.2, 0, 0]);
  const out = {}; for (const k of Object.keys(K)) out[k] = Array.isArray(K[k]) ? K[k].map(a => a.build()) : K[k].build();
  return out;
}
const hKits = {};
function getKit(kind) { const key = kind + ((Math.random() * 2) | 0); return hKits[key] || (hKits[key] = buildKit(kind)); }
const eyeGeo = new THREE.SphereGeometry(0.026, 8, 6);
function makeHuman(kind) {
  if (BEASTS[kind]) return makeBeast(kind);
  const kit = getKit(kind), att = (grp, parts) => { for (const [g, m] of parts) { const me = new THREE.Mesh(g, m); me.castShadow = false; me.receiveShadow = false; grp.add(me); } return grp; };
  const g = new THREE.Group(), body = new THREE.Group(); body.position.y = 0.95; g.add(body);
  const lean = kind === 'runner' ? 0.42 : kind === 'walker' ? 0.26 : 0.16;
  att(body, kit.torso);
  const head = new THREE.Group(); head.position.set(0, 0.74, 0.02); body.add(head); att(head, kit.head);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.02, 0.04); head.add(jaw); att(jaw, kit.jaw);
  const eyes = []; for (const s of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, eyeM[kind]); e.position.set(s * 0.062, 0.1, 0.046); head.add(e); eyes.push(e); }
  const arms = [];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, up = new THREE.Group(); up.position.set(s * 0.25, 0.56, 0); body.add(up); att(up, kit.au[i]);
    const el = new THREE.Group(); el.position.y = -0.3; up.add(el); att(el, kit.ae[i]);
    const wr = new THREE.Group(); wr.position.y = -0.3; el.add(wr); att(wr, kit.wr[i]);
    const fg = new THREE.Group(); fg.position.set(0, -0.075, 0.008); wr.add(fg); att(fg, kit.fg[i]);
    const ft = new THREE.Group(); ft.position.set(0, -0.058, 0.008); fg.add(ft); att(ft, kit.ft[i]);
    arms.push({ up, el, wr, fg, ft, s });
    if (i === 1 && kind !== 'spitter') { const kf = makeKnife(); kf.position.set(0, -0.1, 0.04); kf.rotation.x = -0.5; wr.add(kf); }
  }
  const legs = [];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, up = new THREE.Group(); up.position.set(s * 0.1, 0, 0); body.add(up); att(up, kit.lu[i]);
    const kn = new THREE.Group(); kn.position.y = -0.46; up.add(kn); att(kn, kit.lk[i]);
    const an = new THREE.Group(); an.position.y = -0.33; kn.add(an); att(an, kit.la[i]);
    const to = new THREE.Group(); to.position.set(0, -0.145, 0.085); an.add(to); att(to, kit.lt[i]);
    legs.push({ up, kn, an, to, s });
  }
  const t1 = new THREE.Group(); t1.position.set(0, 0.02, -0.11); body.add(t1); att(t1, kit.t1);
  const t2 = new THREE.Group(); t2.position.z = -0.3; t1.add(t2); att(t2, kit.t2);
  let sac = null; if (kind === 'spitter') { sac = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 9), acidM); sac.position.set(0, 0.64, 0.1); body.add(sac); }
  g.scale.setScalar(HK[kind].sc);
  return { g, body, head, jaw, arms, legs, eyes, lean, tail: [t1, t2], sac };
}
let _hid = 0;
const GRUNT_SM = Math.min(3, 1 + 0.08 * (STAGE - 1));   // the small fry toughen much more slowly than the bosses (SM), and stop at 3x
function spawnInfected(kind, c) {
  const k = HK[kind], h = makeHuman(kind);
  const hp = Math.round(k.hp * GRUNT_SM * (kind === 'walker' ? Math.min(1, 0.4 + 0.6 * (STAGE - 1) / 19) : 1));   // the big spider is soft on the first decks, full strength from stage 20
  const e = { kind, hp, max: hp, speed: k.speed, dmg: k.dmg, see: k.see, reach: k.reach, sc: k.sc, ...h, pos: V3(c.x, 0, c.z), yaw: Math.random() * 6.28, state: 'patrol', ph: Math.random() * 6, atk: 0, atkCd: 0.5, spitT: 1.5 + Math.random(), dead: false, dyT: 0, flash: 0, mv: 0, tc: null, pc: null, senseT: Math.random() * 0.2, lose: 0, id: _hid++, thud: false };
  e.g.position.copy(e.pos); scene.add(e.g); infected.push(e); return e;
}
let _mt = 0;
const BGM_POOL = ['derelict', 'machine', 'cryo', 'wasteland', 'midfight'];
function bgmTheme() { if (INF > 0.55) return STAGE % 2 ? 'infested' : 'swamp'; return BGM_POOL[(STAGE - 1) % BGM_POOL.length]; }
function musicTick() { const n = performance.now(); if (n - _mt < 400) return; _mt = n; let near = 0; for (const e of infected) if (!e.dead && e.state === 'chase' && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 18) near++; for (const list of [oddities, shellbacks, sloughs, huggers, skitters]) for (const e of list) if (e.awake !== false && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 14) near++; music.setTheme(gStage === 'main' ? ([null, 'boss', 'boss2', 'boss3'][SD.boss % 3 + 1] || 'boss') : bgmTheme()); music.setIntensity(Math.min(1, 0.2 + near * 0.18 + (gStage === 'main' ? 0.4 : 0))); }
function aliveInfected() { let n = 0; for (const e of infected) if (!e.dead) n++; return n; }
function alertInfected(e) { if (e.state !== 'chase') { e.state = 'chase'; e.lose = 0; sfx.voice(VK[e.kind] || 'walker', 'alert', Math.max(0.35, vdist3(e.pos))); } for (const o of infected) if (!o.dead && o.state !== 'chase' && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 9) { o.state = 'chase'; o.lose = 0; } }
function killInfected(e) {
  e.dead = true; e.dyT = 0; kills++; addScore(e.kind === 'runner' ? 150 : e.kind === 'spitter' ? 200 : 100); sfx.voice(VK[e.kind] || 'walker', 'die', Math.max(0.3, vdist3(e.pos))); dropLoot(e);
  if (player.boost > 0) { gib(e.pos, e.sc || 1); scene.remove(e.g); infected.splice(infected.indexOf(e), 1); return; }
  const c = V3(e.pos.x, 1.2, e.pos.z); bloodBurst(e.pos, 1.0 * e.sc); for (let i = 0; i < 2; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 0.5, Math.random() * 0.5, (Math.random() - 0.5) * 0.5)), 0.7, 0xff2a1a);
  const dead = infected.filter(x => x.dead); while (dead.length > 12) { const o = dead.shift(); scene.remove(o.g); infected.splice(infected.indexOf(o), 1); }
}
function infectedSpheres(e) {
  const c = e.pos, fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
  if (e.mk2 && e.kind === 'runner') return [{ c: V3(c.x + fx * 1.0, 0.98 + (e.lh || 0), c.z + fz * 1.0), r: 0.28, dmg: 48, head: true }, { c: V3(c.x + fx * 0.25, 0.95 + (e.lh || 0), c.z + fz * 0.25), r: 0.5, dmg: 20, head: false }, { c: V3(c.x - fx * 0.45, 0.85 + (e.lh || 0), c.z - fz * 0.45), r: 0.42, dmg: 11, head: false }];
  if (e.mk2 && e.kind === 'walker') return [{ c: V3(c.x + fx * 0.48, 0.62 + (e.lh || 0), c.z + fz * 0.48), r: 0.32, dmg: 48, head: true }, { c: V3(c.x, 0.6 + (e.lh || 0), c.z), r: 0.62, dmg: 20, head: false }, { c: V3(c.x - fx * 0.72, 0.74 + (e.lh || 0), c.z - fz * 0.72), r: 0.5, dmg: 14, head: false }];
  if (e.kind === 'runner') return [{ c: V3(c.x + fx * 0.75, 0.86, c.z + fz * 0.75), r: 0.26, dmg: 48, head: true }, { c: V3(c.x + fx * 0.15, 0.66, c.z + fz * 0.15), r: 0.46, dmg: 20, head: false }, { c: V3(c.x - fx * 0.4, 0.58, c.z - fz * 0.4), r: 0.38, dmg: 11, head: false }];
  if (e.kind === 'spitter') { const d = e.dead ? 0 : 1; return [{ c: V3(c.x, 1.75 - (1 - d) * 1.3, c.z), r: 0.26, dmg: 48, head: true }, { c: V3(c.x, 1.82 - (1 - d) * 1.3, c.z), r: 0.62, dmg: 20, head: false }]; }
  return [{ c: V3(c.x + fx * 0.85, 1.05, c.z + fz * 0.85), r: 0.4, dmg: 48, head: true }, { c: V3(c.x, 0.85, c.z), r: 0.8, dmg: 20, head: false }, { c: V3(c.x - fx * 0.4, 0.75, c.z - fz * 0.4), r: 0.6, dmg: 11, head: false }];
}
function spitAcid(e) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), acidM); m.position.set(e.pos.x, 1.4, e.pos.z);
  const dir = V3(player.pos.x - e.pos.x, 1.15 - 1.4, player.pos.z - e.pos.z).normalize(); dir.x += (Math.random() - 0.5) * 0.05; dir.z += (Math.random() - 0.5) * 0.05; dir.normalize();
  scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(11), life: 2.4, dmg: 11, col: 0x40ff70, acid: true }); sfx.spit();
}
const _sd = V3();
/* hide (and skip animating) lizards that cannot be seen: far away, behind the player, or around a corner */
function cullHuman(e) {
  const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z, d2 = dx * dx + dz * dz;
  const front = -(Math.sin(player.yaw) * dx + Math.cos(player.yaw) * dz) > -2.5;
  const vis = d2 < 28 * 28 && (d2 < 25 || (front && (e.dead ? losClear(player.pos.x, player.pos.z, e.pos.x, e.pos.z) : e._los)));
  e.g.visible = vis; return vis;
}
/* Flinch: a shot that lands makes the thing cry out, jerk back and stop for an instant, dropping whatever it was winding up.
   The wait before the next one keeps automatic fire from freezing it in place. Works from lost hp, so every weapon counts. */
function flinching(o, dt, g, voice, { tilt = 0.28, dur = 0.3, cd = 0.9, min = 5, sum = false } = {}) {
  const lost = (o.flHp === undefined ? o.hp : o.flHp) - o.hp; o.flHp = o.hp; o.flCd = (o.flCd || 0) - dt;
  if (lost > 0) o.flAcc = (sum ? o.flAcc || 0 : 0) + lost;
  if (lost > 0 && o.flAcc >= min && o.flCd <= 0 && o.hp > 0) {
    o.stun = o.flDur = dur; o.flCd = cd; o.flAcc = 0;
    if (g) { o.flQ = g.quaternion.clone(); o.flP = g.position.clone(); }
    if (voice === 'metal') { sfx.ricochet(); spark(V3(o.pos.x, 0.9, o.pos.z), 0.7, 0xffc060); } else sfx.voice(voice, 'hurt', Math.max(0.55, vdist3(o.pos)) * (sum ? 1.4 : 1));
  }
  if (!(o.stun > 0)) return false;
  o.stun -= dt;
  if (g) {
    const p = clamp(1 - o.stun / o.flDur, 0, 1), k = p < 0.2 ? p / 0.2 : (1 - p) / 0.8;
    g.quaternion.copy(o.flQ); g.rotateX(-tilt * k); g.position.set(o.flP.x - Math.sin(o.yaw) * 0.16 * k, o.flP.y, o.flP.z - Math.cos(o.yaw) * 0.16 * k);
  }
  return true;
}
function updateInfected(dt0, t) {
  const dt = dt0 * AGILE;
  for (const e of infected) {
    if (e.dead) { e.lh = 0; e.dyT += dt; if (!e.thud && e.dyT > 0.95) { e.thud = true; sfx.thud(0.3); } if (cullHuman(e)) poseHuman(e, t, dt); continue; }
    e.flash = Math.max(0, e.flash - dt * 6); e.atkCd -= dt; e.senseT -= dt;
    if (!(e.leap > 0) && !(e.mk2 && e.pw > 0) && flinching(e, dt, e.g, VK[e.kind] || 'walker')) { e.atk = 0; e.pw = 0; e.atkCd = Math.max(e.atkCd, 0.35); continue; }   // (a hound already in the air keeps flying)
    const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z, dist = Math.hypot(dx, dz) || 1e-3, alive = player.hp > 0;
    let los = false;
    if (e.senseT <= 0) { e.senseT = 0.15; e._los = dist < e.see + 6 && losClear(e.pos.x, e.pos.z, player.pos.x, player.pos.z); }
    los = !!e._los;
    if (e.state === 'patrol') {
      if (alive && los && dist < e.see) {                        // spotted: in front of it, or very close
        const f = Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz;
        if (f / dist > 0.1 || dist < 5.5) alertInfected(e);
      }
      // wander cell to cell
      const cx = Math.floor(e.pos.x / CS), cz = Math.floor(e.pos.z / CS);
      if (!e.tc || Math.hypot(e.tc.x - e.pos.x, e.tc.z - e.pos.z) < 0.5) {
        const opts = dirs4.map(([a, b]) => [cx + a, cz + b]).filter(([a, b]) => G(a, b) === 0), fwd = opts.filter(([a, b]) => !(e.pc && e.pc[0] === a && e.pc[1] === b));
        const pick = (fwd.length ? fwd : opts)[(Math.random() * (fwd.length ? fwd.length : opts.length)) | 0];
        if (pick) { e.pc = [cx, cz]; e.tc = cellCenter(pick[0], pick[1]); }
      }
      if (e.tc) { const tx = e.tc.x - e.pos.x, tz = e.tc.z - e.pos.z, tl = Math.hypot(tx, tz) || 1; const sp = e.speed * 0.4; e.pos.x += tx / tl * sp * dt; e.pos.z += tz / tl * sp * dt; e.yaw = lerpAngle(e.yaw, Math.atan2(tx, tz), 1 - Math.exp(-dt * 4)); e.mv = lerp(e.mv, 0.45, 1 - Math.exp(-dt * 5)); }
    } else {
      let mvTarget = 0, face = Math.atan2(dx, dz);
      if (!los) e.lose += dt * (dist > 22 ? 3 : 1); else e.lose = 0;
      if (e.lose > 14) { e.state = 'patrol'; e.tc = null; }
      const sd = steerDir(e.pos, _sd); if (!los || e.kind !== 'spitter' || dist > 15 || dist < 5) { /* keep sd */ }
      if (e.mk2 && alive) ({ mv: mvTarget, face } = mk2Think(e, dt, dx, dz, dist, los, face));
      else if (e.kind === 'spitter') {
        if (alive && los && dist < 12.5 && dist > 5.5) {
          mvTarget = 0; e.spitT -= dt; e.atk = Math.max(e.atk, 0); if (e.spitT < 0.7) e.atk = 1 - Math.max(0, e.spitT) / 0.7;
          if (e.spitT <= 0) { spitAcid(e); e.spitT = 2.1 + Math.random() * 0.8; e.atk = 0; }
        } else if (alive && los && dist <= 5.5) { const bx = -dx / dist, bz = -dz / dist; if (!solidAt(e.pos.x + bx * 0.8, e.pos.z + bz * 0.8)) { e.pos.x += bx * e.speed * 1.3 * dt; e.pos.z += bz * e.speed * 1.3 * dt; } mvTarget = 0.7; e.atk = 0; }
        else if (alive) { e.pos.x += _sd.x * e.speed * dt; e.pos.z += _sd.z * e.speed * dt; face = Math.atan2(_sd.x, _sd.z); mvTarget = 1; e.atk = 0; }
      } else if (alive && e.kind === 'runner') {   // HOUND: crouches and growls, then pounces at where you stood; sidestep it
        if (e.leap > 0) {
          e.leap -= dt; e.pos.x += e.lvx * dt; e.pos.z += e.lvz * dt; const pr = 1 - Math.max(0, e.leap) / 0.42; e.lh = Math.sin(pr * Math.PI) * 0.85; e.atk = 0.5 + pr * 0.45; mvTarget = 1; face = Math.atan2(e.lvx, e.lvz);
          if (!e.lhit && dist < 1.15 && e.lh < 1.0 && player.pos.y < 1.9) { e.lhit = true; hurtPlayer(e.dmg); camShake = Math.max(camShake, 0.45); sfx.bite(); }
          if (e.leap <= 0) { e.leap = 0; e.lh = 0; e.atk = 0; e.atkCd = 2.6 + Math.random(); e.rest = 0.9; }
        } else if (e.pw > 0) {
          e.pw -= dt; mvTarget = 0; e.atk = 0.5 * (1 - Math.max(0, e.pw) / 0.55); face = Math.atan2(dx, dz);
          if (e.pw <= 0) { e.pw = 0; const sp = clamp((dist + 0.5) / 0.42, 7, 13); e.lvx = dx / dist * sp; e.lvz = dz / dist * sp; e.leap = 0.42; e.lhit = false; sfx.voice(VK[e.kind] || 'walker', 'attack', vdist3(e.pos)); }
        } else if (e.rest > 0) { e.rest -= dt; mvTarget = 0; }   // winded after a pounce: the opening to shoot it
        else if (dist < 6.0 && los && e.atkCd <= 0) { e.pw = 0.65; e.atk = 0.01; sfx.bark(vdist3(e.pos), true); face = Math.atan2(dx, dz); }
        else if (los && dist < 4.5 && e.atkCd > 0) {   // between pounces it backs off and barks instead of glueing itself to your legs
          const bx = -dx / dist, bz = -dz / dist; if (dist < 3.8 && !solidAt(e.pos.x + bx * 0.8, e.pos.z + bz * 0.8)) { e.pos.x += bx * e.speed * 0.6 * dt; e.pos.z += bz * e.speed * 0.6 * dt; mvTarget = 0.6; }
        }
        else { e.pos.x += _sd.x * e.speed * dt; e.pos.z += _sd.z * e.speed * dt; face = los ? face : Math.atan2(_sd.x, _sd.z); mvTarget = 1; }
        e.barkT = (e.barkT === undefined ? 0.1 : e.barkT) - dt; if (e.barkT <= 0 && e.pw <= 0 && !e.leap) { sfx.bark(vdist3(e.pos)); e.barkT = 1.3 + Math.random() * 1.4; }
      } else if (alive) {
        if (e.atk > 0) { e.atk += dt / (e.kind === 'runner' ? 0.28 : 0.45); if (e.atk >= 1) { e.atk = 0; e.atkCd = e.kind === 'runner' ? 0.5 : 0.9; if (dist < e.reach + 0.45) { hurtPlayer(e.dmg); camShake = Math.max(camShake, 0.35); } } }
        else if (dist < e.reach && los && e.atkCd <= 0) { e.atk = 0.01; sfx.bite(); sfx.voice(VK[e.kind] || 'walker', 'attack', vdist3(e.pos)); }
        else if (dist > e.reach * 0.8) { const lg = e.kind === 'runner' && los && dist < 8 ? 1.6 : 1; e.pos.x += _sd.x * e.speed * lg * dt; e.pos.z += _sd.z * e.speed * lg * dt; face = los ? face : Math.atan2(_sd.x, _sd.z); mvTarget = 1; }
        if (e.atk > 0) face = Math.atan2(dx, dz);
      }
      e.mv = lerp(e.mv, mvTarget, 1 - Math.exp(-dt * 6));
      e.yaw = lerpAngle(e.yaw, face, 1 - Math.exp(-dt * (e.kind === 'runner' ? 9 : 6)));
    }
    for (const o of infected) if (o !== e && !o.dead) { const ox = e.pos.x - o.pos.x, oz = e.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 0.75 && od > 1e-3) { e.pos.x += ox / od * (0.75 - od) * 0.5; e.pos.z += oz / od * (0.75 - od) * 0.5; } }
    resolve(e.pos, HK[e.kind].rad || 0.34);
    if (cullHuman(e)) poseHuman(e, t, dt);
  }
}
function poseHuman(e, t, dt) {
  if (e.beast) return poseBeast(e, t, dt);
  const dp = e.dead ? lizDeath(e.dyT) : { roar: 0, fall: 0, tip: 0 }; if (e.dead) e.mv = 0;   // dead: no leg swing, just sag to the knees and topple
  e.g.position.set(e.pos.x, dp.tip * 0.1, e.pos.z); e.g.rotation.set(dp.tip * 1.35, e.yaw, 0, 'YXZ');
  const spd = e.kind === 'runner' ? 13 : e.kind === 'walker' ? 5.2 : 4.4;
  e.ph += dt * spd * e.mv;
  const sw = Math.sin(e.ph), sw2 = Math.sin(e.ph + Math.PI), amp = (e.kind === 'runner' ? 0.9 : 0.55) * e.mv;
  const rk = dp.roar, atk = e.atk > 0 ? Math.sin(Math.min(1, e.atk) * Math.PI) : 0, atkWind = e.atk > 0 ? Math.min(1, e.atk * 2) : 0;
  e.body.position.y = 0.95 + Math.abs(sw) * 0.035 * e.mv - (1 - e.mv) * 0.03 - dp.fall * 0.5;
  e.body.rotation.x = e.lean * (0.5 + 0.5 * e.mv) - rk * 0.45 + atk * 0.35 + Math.sin(t * 1.3 + e.id) * 0.02;
  e.body.rotation.y = sw * 0.12 * e.mv;
  { const stand = 1 - e.mv;
    [sw, sw2].forEach((v, i) => {
      const L = e.legs[i], swing = Math.max(0, -Math.sin(e.ph + i * Math.PI - 0.9));
      L.up.rotation.x = -v * amp - 0.14 * stand; L.up.rotation.z = L.s * 0.03;
      L.kn.rotation.x = swing * 1.05 * e.mv + 0.04 + 0.3 * stand;
      L.an.rotation.x = -(L.up.rotation.x + L.kn.rotation.x) * 0.85 + 0.12 - swing * 0.25 * e.mv;     // keep the foot flat on the ground, toe-down while swinging
      L.to.rotation.x = 0.05 + swing * 0.55 * e.mv;
      if (dp.roar > 0 || dp.fall > 0) { L.up.rotation.x -= dp.fall * 1.25; L.kn.rotation.x += dp.fall * 2.1; L.an.rotation.x += dp.fall * 0.3; }   // knees buckle as it goes down
    });
    e.body.rotation.z = sw * 0.04 * e.mv; }
  e.aggr = lerp(e.aggr || 0, (!e.dead && e.state === 'chase') ? 1 : 0, 1 - Math.exp(-dt * 4));
  const ag = e.aggr, mvv = e.mv, kind = e.kind;
  e.arms.forEach((A, i) => {
    const fz = e.ph + (i ? 0 : Math.PI), sa = Math.sin(fz), sl = Math.sin(fz + 1.1), sf = Math.sin(fz - 0.8), idl = t * 1.3 + e.id + i * 1.9;
    // idle: hanging bent arms, breathing, drooping wrists, twitching claws
    let ux = -0.3 + Math.sin(idl) * 0.06, ex = -1.0 + Math.sin(idl + 0.6) * 0.09, wx = 0.6 + Math.sin(idl * 1.7) * 0.12, curl = 0.3 + Math.sin(idl * 2.3) * 0.15, uz = A.s * 0.16, uy = 0;
    // locomotion: elbow flexes as the arm swings forward, wrist trails the forearm
    let lux, lex, lwx, lcl, luz = A.s * 0.12;
    if (kind === 'runner') { lux = -0.15 + sa * 1.05; lex = -1.55 + sl * 0.45; lwx = 0.25 + sf * 0.3; lcl = 0.85; luz = A.s * 0.05; }
    else if (kind === 'walker') { lux = -0.45 + sa * 0.5; lex = -1.0 - (0.5 + 0.5 * sl) * 0.55; lwx = 0.5 + sf * 0.35; lcl = 0.4 + 0.2 * sa; }
    else { lux = -0.4 + sa * 0.3; lex = -1.1 - (0.5 + 0.5 * sl) * 0.3; lwx = 0.5 + sf * 0.25; lcl = 0.35; luz = A.s * 0.22; }
    ux = lerp(ux, lux, mvv); ex = lerp(ex, lex, mvv); wx = lerp(wx, lwx, mvv); curl = lerp(curl, lcl, mvv); uz = lerp(uz, luz, mvv);
    if (kind === 'walker') { const k = ag * mvv; ux = lerp(ux, -1.05 + sa * 0.3, k); ex = lerp(ex, -0.65 - (0.5 + 0.5 * sl) * 0.45, k); curl = lerp(curl, 0.55 + 0.4 * Math.sin(fz * 2), k); wx = lerp(wx, 0.1, k); uz = lerp(uz, A.s * 0.1, k); uy = A.s * -0.1 * k; }
    if (atkWind > 0) { if (i === 1) { ux = lerp(ux, -2.5, atkWind * (1 - atk * 0.5)); ex = lerp(ex, -0.45, atkWind); curl = lerp(curl, -0.15, atkWind); wx = lerp(wx, 0, atkWind); } else { ux = lerp(ux, -0.9, atkWind); ex = lerp(ex, -1.3, atkWind); } }
    if (atk > 0.1 && i === 1) { ux = lerp(ux, -0.3, atk * 0.8); curl = lerp(curl, 1.15, atk); }
    if (kind === 'spitter' && e.atk > 0) { ux = lerp(ux, -1.7, e.atk); ex = lerp(ex, -0.5, e.atk); curl = lerp(curl, 0.9, e.atk); }
    if (rk > 0) { const fl = Math.sin(t * 22 + i * 2) * 0.08 * rk; ux = lerp(ux, 0.5 + fl, rk); uz = lerp(uz, A.s * 0.95, rk); ex = lerp(ex, -0.55, rk); curl = lerp(curl, 0.95, rk); wx = lerp(wx, 0.5, rk); }   // hit: arms thrown out and back, never raised
    const lm = dp.fall; if (lm > 0) { ux = lerp(ux, 0.25, lm); ex = lerp(ex, -0.4, lm); wx = lerp(wx, 0.3, lm); curl = lerp(curl, 0.1, lm); }
    A.up.rotation.set(ux, uy, uz); A.el.rotation.x = ex; A.wr.rotation.x = wx; A.fg.rotation.x = -curl; A.ft.rotation.x = -curl * 1.15;
  });
  if (e.tail) { const sy = Math.sin(t * 2 + e.id) * 0.16 + Math.sin(e.ph) * 0.32 * e.mv; e.tail[0].rotation.set(-e.body.rotation.x * 0.85 - 0.05 + dp.fall * 0.3, sy, 0); e.tail[1].rotation.set(0.04, sy * 1.3, 0); }
  if (e.sac) e.sac.scale.setScalar(0.8 + (e.atk > 0 ? e.atk : 0) * 1.2 + Math.sin(t * 3 + e.id) * 0.05);
  e.head.rotation.x = -rk * 0.7 + (e.kind === 'runner' ? 0.1 : 0) + Math.sin(t * 2 + e.id) * 0.03 + dp.fall * 0.2;
  e.head.rotation.z = Math.sin(t * 0.9 + e.id * 2) * 0.12 + (e.kind === 'walker' ? 0.18 : 0);
  e.jaw.rotation.x = 0.15 + rk * 0.9 + e.atk * 0.4 + (e.mv > 0.5 ? Math.abs(Math.sin(t * 8 + e.id)) * 0.12 : 0);
  const em = eyeM[e.kind]; // shared materials: flash via scale instead
  const vis = e.dead ? 1 - dp.fall : 1; e.eyes.forEach(x => x.scale.setScalar(vis * (1 + e.flash * 0.6) * (1 + rk * 0.8)));
}

/* ------------------------------------------------------------------ audio (shared synth in audio.js) */
import { sfx, ac, music, setMuted, isMuted, duck } from './audio.js';
import * as net from './players.js';
import * as fx2d from './fx2d.js';
const VK = { walker: 'brood', runner: 'hound', spitter: 'spore' };
const vdist3 = (p) => Math.max(0, 1 - Math.hypot(p.x - player.pos.x, p.z - player.pos.z) / 22);
const dsm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
/* death = roar (0-0.45) then topple (0.4-0.85): returns {roar, fall} */
const lizDeath = (t) => ({ roar: 0, fall: dsm(0.05, 0.5, t), tip: dsm(0.35, 0.9, t) });   // quiet collapse, no roar
const deathPhase = (d) => ({ roar: dsm(0, 0.1, d) * (1 - dsm(0.38, 0.5, d)), fall: Math.min(1, Math.pow(dsm(0.4, 0.86, d), 1.8)) });

/* ------------------------------------------------------- effects (sparks) */
const sparkTex = glowTex();
const sparks = [], tracers = [];
function spark(pos, size = 0.4, color = 0xffb070) {
  const m = new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, color });
  const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size); scene.add(s); sparks.push({ s, t: 0, size });
}
const tracerGeo = new THREE.BoxGeometry(0.012, 0.012, 1);
const tracerMat = new THREE.MeshBasicMaterial({ toneMapped: false }); tracerMat.color.setRGB(3.5, 2.2, 1.4);
function tracer(a, b) {
  const m = new THREE.Mesh(tracerGeo, tracerMat); const len = a.distanceTo(b);
  m.position.copy(a).add(b).multiplyScalar(0.5); m.scale.z = len; m.lookAt(b); scene.add(m); tracers.push({ m, t: 0 });
}

/* ----------------------------------------------------- first-person gun */
const vm = new THREE.Group(); vm.position.set(0.27, -0.25, -0.52); camera.add(vm);
const gunM = new THREE.MeshStandardMaterial({ color: 0x575c68, metalness: 0.85, roughness: 0.3 });
const gunD = new THREE.MeshStandardMaterial({ color: 0x24262d, metalness: 0.75, roughness: 0.45 });
const gunOr = new THREE.MeshStandardMaterial({ color: 0xd2641a, metalness: 0.35, roughness: 0.5 });
const gunGrip = new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.92, metalness: 0.05 });
const sleeveM = new THREE.MeshStandardMaterial({ color: 0x1b212b, roughness: 0.85, metalness: 0.05 });
const gloveM = new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.75, metalness: 0.1 });
const em = (c, i) => new THREE.MeshStandardMaterial({ color: 0x050505, emissive: c, emissiveIntensity: i, roughness: 0.4 });
const vmHeat = em(0xff2a10, 1.2), cellGlow = em(0xff8a20, 2.6), ammoGlow = em(0xffb030, 1.8), dispGlow = em(0x40ff80, 2.2);
let gunRifle0; const vmBolt = new THREE.Group();
{
  const gun = new THREE.Group(); vm.add(gun); gunRifle0 = gun;
  const add = (m, x, y, z, p) => { m.castShadow = false; m.position.set(x, y, z); gun.add(m); return m; };
  const bx = (w, h, d, mat, x, y, z) => add(box(w, h, d, mat), x, y, z);
  const cz = (r0, r1, len, mat, x, y, z, seg = 14) => { const g = new THREE.CylinderGeometry(r1, r0, len, seg); g.rotateX(Math.PI / 2); return add(mesh(g, mat), x, y, z); };
  // receiver
  bx(0.078, 0.075, 0.34, gunM, 0, 0, -0.02); bx(0.07, 0.05, 0.42, gunD, 0, 0.062, -0.04);
  for (const sd of [-1, 1]) { bx(0.004, 0.05, 0.17, gunOr, sd * 0.041, 0.005, 0.02); bx(0.004, 0.012, 0.3, gunD, sd * 0.04, -0.03, -0.05); for (let i = 0; i < 3; i++) cz(0.006, 0.006, 0.006, gunM, sd * 0.043, 0.03, -0.08 + i * 0.06, 8).rotation.z = Math.PI / 2; }
  // top rail with teeth
  bx(0.026, 0.008, 0.4, gunD, 0, 0.092, -0.05); for (let i = 0; i < 14; i++) bx(0.034, 0.011, 0.013, gunD, 0, 0.098, -0.24 + i * 0.03);
  // holo sight
  bx(0.044, 0.014, 0.09, gunD, 0, 0.108, 0.07); for (const sd of [-1, 1]) bx(0.006, 0.05, 0.01, gunD, sd * 0.019, 0.138, 0.04); bx(0.044, 0.008, 0.07, gunM, 0, 0.165, 0.05);
  { const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.034), new THREE.MeshBasicMaterial({ color: 0x66ffcc, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); add(lens, 0, 0.138, 0.04);
    const ret = new THREE.Mesh(new THREE.RingGeometry(0.0035, 0.0055, 20), new THREE.MeshBasicMaterial({ color: 0xff3020, side: THREE.DoubleSide, toneMapped: false })); add(ret, 0, 0.139, 0.041);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 8), new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false })); add(dot, 0, 0.139, 0.0415); }
  // handguard, vents, glowing slits
  cz(0.042, 0.042, 0.3, gunD, 0, 0.0, -0.37, 8);
  for (const z of [-0.26, -0.37, -0.48]) cz(0.047, 0.047, 0.014, gunM, 0, 0, z, 8);
  for (const sd of [-1, 1]) { for (let i = 0; i < 4; i++) bx(0.003, 0.022, 0.036, vmHeat, sd * 0.043, 0.0, -0.31 - i * 0.055); bx(0.004, 0.01, 0.28, gunOr, sd * 0.032, -0.03, -0.37); }
  for (let i = 0; i < 3; i++) { const sp = cone(0.012, 0.05 + i * 0.012, boneMat, 5); sp.castShadow = false; add(sp, 0, 0.048, -0.3 - i * 0.07); sp.rotation.x = -0.6; }
  // barrel, gas block, fins, muzzle brake with teeth ring
  cz(0.014, 0.014, 0.6, gunM, 0, 0, -0.6); bx(0.03, 0.03, 0.045, gunM, 0, 0.034, -0.5); cz(0.006, 0.006, 0.3, gunD, 0, 0.04, -0.34, 8);
  for (let i = 0; i < 6; i++) cz(0.03, 0.03, 0.004, gunM, 0, 0, -0.6 - i * 0.022, 12);
  cz(0.026, 0.026, 0.07, gunD, 0, 0, -0.78, 12); for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) bx(0.004, 0.026, 0.012, vmHeat, sd * 0.026, 0, -0.76 - i * 0.02);
  for (let i = 0; i < 8; i++) { const a2 = (i / 8) * Math.PI * 2, t = cone(0.006, 0.04, boneMat, 4); t.castShadow = false; t.rotation.x = -Math.PI / 2; add(t, Math.cos(a2) * 0.03, Math.sin(a2) * 0.03, -0.815); }
  // magazine, grip, trigger group, stock
  { const mag = new THREE.Group(); mag.position.set(0, -0.12, -0.06); mag.rotation.x = 0.1; gun.add(mag);
    const m1 = box(0.052, 0.16, 0.075, gunD); m1.castShadow = false; mag.add(m1);
    for (const sd of [-1, 1]) { const w = box(0.003, 0.09, 0.035, ammoGlow); w.castShadow = false; w.position.set(sd * 0.027, 0.01, 0); mag.add(w); }
    const base = box(0.058, 0.012, 0.082, gunOr); base.castShadow = false; base.position.y = -0.085; mag.add(base); }
  { const gr = new THREE.Group(); gr.position.set(0, -0.12, 0.11); gr.rotation.x = 0.3; gun.add(gr);
    const g1 = box(0.046, 0.13, 0.056, gunGrip); g1.castShadow = false; gr.add(g1);
    for (let i = 0; i < 6; i++) { const rb = box(0.05, 0.005, 0.06, gunD); rb.castShadow = false; rb.position.y = -0.05 + i * 0.02; gr.add(rb); } }
  bx(0.008, 0.008, 0.1, gunD, 0, -0.072, 0.03); bx(0.008, 0.04, 0.008, gunD, 0, -0.054, -0.02); { const tg = bx(0.008, 0.032, 0.01, gunOr, 0, -0.05, 0.035); tg.rotation.x = 0.35; }
  bx(0.052, 0.07, 0.17, gunD, 0, -0.012, 0.27); bx(0.054, 0.02, 0.13, gunGrip, 0, 0.04, 0.27); bx(0.055, 0.1, 0.012, gunOr, 0, -0.012, 0.36);
  // energy cell and ammo display
  cz(0.024, 0.024, 0.13, gunD, 0.064, 0.0, -0.1, 12); cz(0.015, 0.015, 0.11, cellGlow, 0.064, 0.0, -0.1, 10); cz(0.028, 0.028, 0.012, gunOr, 0.064, 0.0, -0.17, 12); cz(0.028, 0.028, 0.012, gunOr, 0.064, 0.0, -0.03, 12);
  for (let i = 0; i < 6; i++) bx(0.003, 0.012, 0.016, dispGlow, -0.042, 0.062, -0.0 - i * 0.022);
  // charging handle (moves back when firing)
  vmBolt.position.set(0.046, 0.055, -0.07); gun.add(vmBolt); { const h1 = box(0.01, 0.012, 0.055, gunM); h1.castShadow = false; vmBolt.add(h1); const k = mesh(new THREE.SphereGeometry(0.011, 8, 6), gunOr); k.castShadow = false; k.position.set(0.008, 0, 0.03); vmBolt.add(k); }
  // bio-mechanical tendons wrapping the weapon
  for (const sd of [-1, 1]) { const t = taperTube([V3(sd * 0.046, 0.03, 0.22), V3(sd * 0.062, 0.0, 0.02), V3(sd * 0.054, -0.012, -0.2), V3(sd * 0.05, 0.0, -0.42)], 0.011, 0.005, tentMat, { seg: 24, rad: 6 }); t.castShadow = false; gun.add(t); }
}
const vmFill = new THREE.PointLight(0xb8c4ff, 0.35, 2.4, 1.5); vmFill.position.set(0.0, 0.28, 0.22); vm.add(vmFill);
const vmMuzzle = new THREE.Object3D(); vmMuzzle.position.set(0, 0.0, -0.84); vm.add(vmMuzzle);
const vmFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
vmFlash.position.set(0, 0.0, -0.88); vmFlash.scale.setScalar(0.4); vmFlash.visible = false; vm.add(vmFlash);
const vmLight = new THREE.PointLight(0xff6a3a, 0, 6, 1.8); vmLight.position.set(0, 0.05, -0.95); vm.add(vmLight);
let vmKick = 0, vmFlashT = 0, kickP = 0, kickR = 0;
const vmShell = new THREE.Group(); vmShell.visible = false; let loadT = 0, loadTot = 1, loadN = 1;   /* shotgun reload show: tilt, shells slide into the breech */   /* view recoil: kickP pitches the camera up and decays back; kickR rolls it */
function recoilKick(p, r) { kickP += p; kickR += (Math.random() < 0.5 ? -1 : 1) * r; camera.fov = Math.min(camera.fov + p * 40, BASE_FOV + 9); camera.updateProjectionMatrix(); const k = p * 3.2; player.pos.x += Math.sin(player.yaw) * k; player.pos.z += Math.cos(player.yaw) * k; resolve(player.pos, 0.4); }

/* ------------------------------------------------------------------ state */
const boss = { dormant: true, hp: Math.round(800 * SM), max: Math.round(800 * SM), dead: false, deathT: 0, pos: V3(0, 0, -11), yaw: 0, attackT: 3, burstLeft: 0, charging: false, moving: false, hit: 0, deadTime: 0 };
const player = { pos: V3(0, 0, 11), yaw: 0, pitch: 0, hp: 100, armor: 0, boost: 0, cd: 0, bob: 0 };
const keys = new Set();
let movie = null;   // the in-game movie on screen, if any: the game holds still under it
let state = 'menu', locked = false, softLock = false, beginT = 0, mouseDown = false, started = false;
const DIFFS = { easy: { dmg: 0.6, cap: 0.7, drop: 0.8, mult: 0.7 }, normal: { dmg: 1, cap: 1, drop: 0.65, mult: 1 }, hard: { dmg: 1.5, cap: 1.3, drop: 0.45, mult: 1.5 } };
let diffKey = localStorage.getItem('c3d.diff') || 'normal'; if (!DIFFS[diffKey]) diffKey = 'normal';
let carryIn = 0, endWin = false, finalWin = false; let score = 0, combo = 0, comboT = 0, bossBonus = 0;
let cineT = 0, flashA = 0, flashRGB = '255,255,255'; const CINE = 4.8, cin = { r1: false, r2: false };
function addScore(n) { combo = comboT > 0 ? combo + 1 : 1; comboT = 4; score += Math.round(n * (1 + Math.min(combo - 1, 5) * 0.2)); }
const best = () => +(localStorage.getItem('c3d.best.' + diffKey) || 0);
let dmgA = 0, kills = 0, shotsF = 0, shotsH = 0, t0 = 0, overT = 0, spawnT = 5, playTime = 0;
const skitters = [];

/* ----------------------------------------------------------------- skitter */
const skTemplate = (() => {
  const g = new THREE.Group();
  const body = blob(0.3, 0.22, 0.42, fleshMat, { amp: 0.1, ws: 24, hs: 16 }); body.position.y = 0.45; g.add(body);
  const skull = blob(0.2, 0.17, 0.23, boneMat, { amp: 0.1, ws: 24, hs: 16 }); skull.position.set(0, 0.52, 0.38); g.add(skull);
  const eye = sphere(0.075, glowC, 12, 8); eye.position.set(0.0, 0.6, 0.5); eye.castShadow = false; g.add(eye);
  for (const s of [-1, 1]) { const e2 = sphere(0.035, glowA, 10, 8); e2.position.set(s * 0.12, 0.58, 0.46); e2.castShadow = false; g.add(e2); }
  const jaw = new THREE.Group(); jaw.name = 'jaw'; jaw.position.set(0, 0.45, 0.42); g.add(jaw);
  const jb = blob(0.12, 0.04, 0.16, boneMat, { amp: 0.05, ws: 16, hs: 10 }); jb.position.set(0, -0.03, 0.12); jaw.add(jb);
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI; const tt = cone(0.012, 0.07, toothMat, 5);
    tt.position.set(Math.cos(a) * 0.1, 0.0, 0.1 + Math.sin(a) * 0.12); jaw.add(tt);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI; const tt = cone(0.012, 0.07, toothMat, 5);
    tt.position.set(Math.cos(a) * 0.1, 0.1, 0.5 + Math.sin(a) * 0.1 - 0.4); tt.rotation.x = Math.PI; tt.position.y = 0.42; tt.position.z = 0.48 + Math.sin(a) * 0.1; g.add(tt);
  }
  for (let i = 0; i < 5; i++) {                              // back spikes
    const sp = cone(0.03, 0.2 - i * 0.02, boneMat, 6); sp.position.set(0, 0.62, 0.15 - i * 0.14); sp.rotation.x = -0.5; g.add(sp);
  }
  const eyeB = sphere(0.05, glowB, 10, 8); eyeB.position.set(0.18, 0.55, -0.15); eyeB.castShadow = false; g.add(eyeB);
  for (let i = 0; i < 6; i++) {                              // six legs
    const side = i < 3 ? 1 : -1, k = i % 3;
    const hip = new THREE.Group(); hip.name = 'hip' + i; hip.position.set(side * 0.2, 0.42, 0.22 - k * 0.22);
    hip.rotation.y = side * (0.5 + (k - 1) * 0.5) * -1 + (side > 0 ? 0 : 0);
    const upper = new THREE.Group(); upper.name = 'up' + i; hip.add(upper);
    const ul = new Limb(0.035, 0.028, boneMat, 8); ul.set(V3(0, 0, 0), V3(side * 0.4, 0.22, 0)); upper.add(ul.g);
    const knee = sphere(0.04, boneMat, 8, 6); knee.position.set(side * 0.4, 0.22, 0); upper.add(knee);
    const ll = new Limb(0.028, 0.012, boneMat, 8); ll.set(V3(side * 0.4, 0.22, 0), V3(side * 0.62, -0.42, 0)); upper.add(ll.g);
    upper.userData.side = side;
    g.add(hip);
  }
  return g;
})();

/* =========================================================================
   NEW ENEMIES (replace the humanoid lizards):
   walker  -> BROOD  : a heavy six-legged spider
   runner  -> HOUND  : fast quadruped with a bone-plated spine
   spitter -> SPORE  : a floating bell with hanging tentacles, spits acid
   ========================================================================= */
const BEASTS = { walker: 1, runner: 1, spitter: 1 };
const cylLeg = (rUp, rLow, L, mat) => { const g = new THREE.CylinderGeometry(rUp, rLow, L, 8, 1); g.translate(0, -L / 2, 0); seedGeo(g); return mesh(g, mat, false); };
const cylTail = (r0, r1, L, mat) => { const g = new THREE.CylinderGeometry(r1, r0, L, 8, 1); g.rotateX(-Math.PI / 2); g.translate(0, 0, -L / 2); seedGeo(g); return mesh(g, mat, false); };
function buildHound() {
  const g = new THREE.Group(), bd = new THREE.Group(); bd.position.y = 0.68; g.add(bd);
  const add = (m, x, y, z, p = bd) => { m.position.set(x, y, z); p.add(m); return m; };
  add(blob(0.27, 0.25, 0.5, fleshMat, { amp: 0.1, ws: 28, hs: 18 }), 0, 0, 0);
  add(blob(0.31, 0.3, 0.3, fleshMat, { amp: 0.1, ws: 24, hs: 16 }), 0, 0.03, 0.36);
  add(blob(0.25, 0.25, 0.3, legMat, { amp: 0.1, ws: 24, hs: 16 }), 0, 0.0, -0.38);
  for (let i = 0; i < 8; i++) { const sp = cone(0.035 - i * 0.002, 0.2 - i * 0.012, boneMat, 6); sp.rotation.x = -0.35; add(sp, 0, 0.25 - Math.abs(i - 3) * 0.012, 0.5 - i * 0.14); }
  const neck = taperTube([V3(0, 0.05, 0.45), V3(0, 0.14, 0.62), V3(0, 0.12, 0.8)], 0.16, 0.11, fleshMat, { seg: 10, rad: 10 }); bd.add(neck);
  const hd = new THREE.Group(); hd.position.set(0, 0.1, 0.78); bd.add(hd);
  add(blob(0.15, 0.14, 0.27, boneMat, { amp: 0.09, ws: 24, hs: 16 }), 0, 0.02, 0.16, hd);
  add(blob(0.09, 0.08, 0.2, boneMat, { amp: 0.06, ws: 18, hs: 12 }), 0, -0.02, 0.4, hd);
  const jw = new THREE.Group(); jw.position.set(0, -0.06, 0.12); hd.add(jw);
  add(blob(0.075, 0.03, 0.22, boneMat, { amp: 0.05, ws: 14, hs: 10 }), 0, -0.02, 0.2, jw);
  for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, z = 0.12 + (i >> 1) * 0.1; const a = cone(0.009, 0.06, toothMat, 5); a.position.set(s * 0.055, 0.0, z); jw.add(a); const b = cone(0.009, 0.06, toothMat, 5); b.rotation.x = Math.PI; b.position.set(s * 0.06, 0.04, z + 0.02); jw.add(b); }
  for (const s of [-1, 1]) { const ey = sphere(0.035, glowC, 10, 8); ey.castShadow = false; add(ey, s * 0.1, 0.07, 0.3, hd); const hn = cone(0.035, 0.28, boneMat, 6); hn.rotation.x = -1.1; hn.rotation.z = s * 0.25; add(hn, s * 0.09, 0.1, 0.02, hd); }
  const t1 = new THREE.Group(); t1.position.set(0, 0.05, -0.62); bd.add(t1); t1.add(cylTail(0.07, 0.04, 0.5, legMat));
  const t2 = new THREE.Group(); t2.position.z = -0.5; t1.add(t2); t2.add(cylTail(0.04, 0.012, 0.6, legMat));
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const up = new THREE.Group(); up.position.set(sx * 0.22, -0.02, sz * 0.4); bd.add(up);
    const front = sz > 0; up.add(cylLeg(front ? 0.07 : 0.085, 0.045, 0.4, legMat));
    const kn = new THREE.Group(); kn.position.y = -0.4; up.add(kn); kn.add(cylLeg(0.045, 0.028, 0.42, legMat)); kn.add(sphere(0.05, legMat, 8, 6));
    const ft = new THREE.Group(); ft.position.y = -0.42; kn.add(ft); for (let k = -1; k <= 1; k++) { const c = claw(V3(k * 0.02, 0, 0.0), V3(0, -0.2, 1), 0.1, 0.012, V3(0, -1, 0), clawMat); ft.add(c); }
    legs.push({ up, kn, ft, front, sx });
  }
  return { g, bd, hd, jw, legs, tail: [t1, t2], eyes: [], beast: 'hound' };
}
function buildSpore() {
  const g = new THREE.Group(), co = new THREE.Group(); co.position.y = 1.75; g.add(co);
  const bell = blob(0.55, 0.42, 0.55, fleshMat, { amp: 0.14, freq: 2.0, ws: 32, hs: 22 }); bell.position.y = 0.12; co.add(bell);
  const cap = blob(0.4, 0.2, 0.4, boneMat, { amp: 0.1, ws: 20, hs: 12 }); cap.position.y = 0.38; co.add(cap);
  for (let i = 0; i < 10; i++) { const a = i / 10 * (Math.PI * 2), sp = cone(0.04, 0.3, boneMat, 6); sp.position.set(Math.cos(a) * 0.5, 0.05, Math.sin(a) * 0.5); sp.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); co.add(sp); }
  const sock = sphere(0.15, darkMat, 16, 12); sock.position.set(0, -0.02, 0.46); sock.scale.set(1, 1, 0.6); co.add(sock);
  const eye = sphere(0.1, glowC, 14, 10); eye.position.set(0, -0.02, 0.52); eye.castShadow = false; co.add(eye);
  const mouth = blob(0.2, 0.12, 0.2, darkMat, { amp: 0.05, ws: 16, hs: 10 }); mouth.position.set(0, -0.36, 0.0); co.add(mouth);
  const sac = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 9), acidM); sac.position.set(0, -0.36, 0.05); co.add(sac);
  const tents = [];
  const mk = (len, r0, r1, n) => { const root = new THREE.Group(), segs = []; let par = root; const L = len / n; for (let i = 0; i < n; i++) { const sg = new THREE.Group(); sg.position.y = i ? -L : 0; par.add(sg); const rA = lerp(r0, r1, i / n), rB = lerp(r0, r1, (i + 1) / n); const geo = new THREE.CylinderGeometry(rA, rB, L * 1.06, 8, 1); geo.translate(0, -L / 2, 0); seedGeo(geo, 0, i * L + 2.1, 0); sg.add(mesh(geo, tentMat, false)); if (i) sg.add(sphere(rA, tentMat, 8, 6)); segs.push(sg); par = sg; } return { root, segs }; };
  for (let i = 0; i < 8; i++) { const a = i / 8 * (Math.PI * 2) + 0.2, r = 0.3, T = mk(1.25 + (i % 3) * 0.2, 0.055, 0.012, 6); T.root.position.set(Math.cos(a) * r, -0.2, Math.sin(a) * r); T.ph = i * 0.9; T.a = a; co.add(T.root); tents.push(T); }
  for (const s of [-1, 1]) { const T = mk(1.0, 0.07, 0.02, 5); T.root.position.set(s * 0.32, -0.1, 0.3); T.ph = s * 2; T.a = s * 1.0; T.thick = 1; co.add(T.root); tents.push(T); }
  return { g, co, bell, eye, sac, tents, jw: null, legs: [], eyes: [], beast: 'spore' };
}
function buildBrood() {
  const g = skTemplate.clone(true); g.scale.setScalar(1.6);
  const w = new THREE.Group(); w.add(g);
  return { g: w, sp: g, hips: [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('hip' + i)), ups: [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('up' + i)), jaw: g.getObjectByName('jaw'), legs: [], eyes: [], beast: 'brood' };
}
/* ---- MK-II, from the reference sheets: the late decks field WIDOW MK-II and HELL HOUND MK-II instead of the old spider and hound ---- */
const LATE = STAGE >= 25 && !ROBO;
const HORDE = STAGE < 8 ? 1 : STAGE % 6 === 0 ? 1.8 : STAGE % 6 === 3 ? 1.3 : 1;   // a crowd every few decks, not on every one
const AGILE = 1 + 0.15 * Math.max(0, Math.min(1, (STAGE - 15) / 10));   // everything small on the later decks moves and strikes faster
function hideTex(base, dots) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { x.fillStyle = dots[i % dots.length]; x.beginPath(); x.ellipse(hash(i) * 256, hash(i + 9000) * 256, 1 + hash(i + 7) * 5, 1 + hash(i + 3) * 3, hash(i + 5) * 3, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
let mk2Mats = null;
function mk2Mat() {
  if (mk2Mats) return mk2Mats;
  const wet = (color, map, rough, extra = {}) => new THREE.MeshPhysicalMaterial({ color, map, bumpMap: map, bumpScale: 2.2, roughness: rough, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.25, ...extra });
  const speck = ['rgba(0,0,0,.45)', 'rgba(255,255,255,.16)', 'rgba(60,0,0,.35)'], grain = hideTex('#b8b0b0', speck);
  return mk2Mats = {
    hide: wet(0x3a2a2c, grain, 0.45), blood: wet(0x66202a, grain, 0.35), muscle: wet(0x8c222c, grain, 0.3), bone: wet(0xc8bfa8, grain, 0.4), flank: wet(0x8f8070, grain, 0.45), flap: wet(0x501820, grain, 0.4, { side: THREE.DoubleSide }),
    chitin: wet(0x24262b, grain, 0.35), joint: wet(0x3a2a22, grain, 0.5), blade: wet(0x8a8d8a, grain, 0.25, { metalness: 0.3 }),
    ember: new THREE.MeshStandardMaterial({ color: 0x300800, emissive: 0xff3b0a, emissiveIntensity: 2.4, emissiveMap: hideTex('#ff9050', ['rgba(60,0,0,.8)', 'rgba(255,230,150,.7)']) }),
    vein: new THREE.MeshStandardMaterial({ color: 0x200000, emissive: 0xd92323, emissiveIntensity: 2.4 }),
    amber: new THREE.MeshStandardMaterial({ color: 0x3a1c00, emissive: 0xe07010, emissiveIntensity: 0.85, roughness: 0.15 }),
    red: new THREE.MeshStandardMaterial({ color: 0x200000, emissive: 0xff1818, emissiveIntensity: 2.2, roughness: 0.15 }), slit: new THREE.MeshBasicMaterial({ color: 0x0a0202 }),
  };
}
const mk2Bake = (acc, grp) => { for (const [g, m] of acc.build()) { const me = new THREE.Mesh(g, m); me.castShadow = false; grp.add(me); } return grp; };
const named = (name, parent, x, y, z) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); return g; };
const tb = (pts, r0, r1, seg = 10, rad = 7) => gTube(pts, r0, r1, { seg, rad });
const spikeAt = (a, m, at, dir, h, r) => { const g = gCone(r, h, 5); const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), V3(...dir).normalize()); g.applyQuaternion(q); a.add(g, m, at); };

function makeHound2Template() {
  const M = mk2Mat(), g = new THREE.Group(), bd = named('bd', g, 0, 0.98, 0), a = new Acc();
  a.add(gBlob(0.35, 0.4, 0.36, { amp: 0.14, ws: 24, hs: 18 }), M.hide, [0, 0.1, 0.38]); a.add(gBlob(0.26, 0.29, 0.29, { amp: 0.12, ws: 20, hs: 14 }), M.hide, [0, 0.02, -0.43]); a.add(gBlob(0.19, 0.15, 0.4, { amp: 0.18, ws: 18, hs: 12 }), M.blood, [0, 0.22, -0.04]); a.add(gBlob(0.14, 0.09, 0.34, { amp: 0.2, ws: 16, hs: 10 }), M.muscle, [0, -0.2, -0.08]);
  for (const s of [-1, 1]) a.add(gBlob(0.14, 0.24, 0.19, { amp: 0.14, ws: 16, hs: 12 }), M.blood, [s * 0.24, 0.12, 0.4]);
  a.add(gBlob(0.12, 0.12, 0.3, { amp: 0.2, ws: 16, hs: 12 }), M.ember, [0, -0.01, -0.06]);                     // the core, seen between the ribs
  a.add(tb([[0, 0.3, 0.4], [0, 0.33, 0.05], [0, 0.25, -0.25], [0, 0.18, -0.5]], 0.07, 0.05, 16), M.hide);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { const z = 0.2 - i * 0.078 + (s > 0 ? 0 : 0.02), w = 0.25 - Math.abs(i - 2) * 0.012; a.add(tb([[s * 0.03, 0.29, z], [s * w, 0.14, z - 0.02], [s * w * 0.92, -0.08, z + 0.01], [s * 0.07, -0.21, z + 0.05]], 0.024, 0.012, 12, 6), M.flank); }
  for (const s of [-1, 1]) { a.add(tb([[s * 0.1, -0.2, 0.34], [s * 0.07, -0.19, -0.05], [s * 0.11, -0.12, -0.36]], 0.05, 0.035), M.muscle); a.add(tb([[s * 0.2, 0.2, 0.42], [s * 0.26, 0.0, 0.3], [s * 0.2, -0.14, 0.44]], 0.07, 0.03), M.muscle); }
  for (let i = 0; i < 16; i++) { const z = 0.52 - i * 0.068, h = 0.09 + hash(i + 2) * 0.2 - (i > 10 ? 0.04 : 0); spikeAt(a, M.bone, [(hash(i) - 0.5) * 0.08, 0.34 - Math.max(0, i - 6) * 0.016, z], [(hash(i + 4) - 0.5) * 0.5, 1, -0.55], h, 0.022 + hash(i + 8) * 0.012); }
  a.add(tb([[0.2, 0.22, 0.44], [0.33, 0.48, 0.3], [0.3, 0.66, 0.02]], 0.055, 0.004), M.bone); a.add(tb([[-0.2, 0.2, 0.4], [-0.3, 0.42, 0.34], [-0.34, 0.5, 0.16]], 0.04, 0.003), M.bone);   // never a mirrored pair
  for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1, h = 0.12 + hash(i + 30) * 0.2, fl = new THREE.PlaneGeometry(0.05 + hash(i) * 0.05, h); fl.translate(0, -h / 2, 0); a.add(fl, M.flap, [s * (0.14 + hash(i + 1) * 0.08), -0.1 - hash(i + 2) * 0.1, 0.42 - i * 0.072], [0, s * 1.3, (hash(i + 3) - 0.5) * 0.4]); }
  a.add(tb([[0, 0.14, 0.55], [0, 0.12, 0.7], [0, 0.0, 0.84]], 0.17, 0.11, 12, 10), M.blood);
  mk2Bake(a, bd);
  const hd = named('hd', bd, 0, 0.0, 0.88), h = new Acc(); hd.scale.setScalar(1.32);
  h.add(gBlob(0.15, 0.13, 0.19), M.hide, [0, 0.02, 0.05]); h.add(gBlob(0.085, 0.065, 0.22), M.blood, [0, -0.005, 0.27]);
  for (let i = 0; i < 6; i++) { const x = 0.125 + (i % 2) * 0.018, y = 0.09 - (i >> 1) * 0.045, z = 0.14 + (i % 2) * 0.05 + (i >> 1) * 0.02, r = 0.024 + hash(i + 60) * 0.01; h.add(gSph(r), M.amber, [x, y, z]); h.add(gSph(r * 0.45, 6, 5), M.slit, [x + r * 0.72, y, z + r * 0.45], null, [0.5, 1.4, 0.6]); }   // the cluster: left side only
  h.add(gSph(0.02), M.amber, [-0.125, 0.06, 0.16]);
  for (const s of [-1, 1]) { h.add(tb([[s * 0.09, 0.09, 0.02], [s * 0.19, 0.2, -0.12], [s * 0.18, s > 0 ? 0.34 : 0.27, -0.2]], 0.045, 0.003), M.bone);
    for (let i = 0; i < 7; i++) spikeAt(h, M.bone, [s * (0.07 - i * 0.004), -0.045, 0.16 + i * 0.047], [s * 0.15, -1, 0.1], i === 6 ? 0.13 : 0.05 + hash(i + 70) * 0.045, 0.011); }
  mk2Bake(h, hd);
  const jw = named('jw', hd, 0, -0.07, 0.06), j = new Acc();
  j.add(gBlob(0.07, 0.04, 0.09), M.muscle, [0, -0.02, 0.04]);
  for (const s of [-1, 1]) { j.add(tb([[s * 0.06, -0.02, 0.05], [s * 0.12, -0.09, 0.24], [s * 0.075, -0.1, 0.45]], 0.035, 0.012), M.blood);   // the lower jaw is split to the throat
    for (let i = 0; i < 6; i++) { const k = i / 5; spikeAt(j, M.bone, [s * (0.075 + Math.sin(k * 2.6) * 0.04), -0.05 - k * 0.03, 0.14 + k * 0.3], [-s * 0.25, 1, 0], i === 5 ? 0.11 : 0.04 + hash(i + 80) * 0.035, 0.01); } }
  for (let i = 0; i < 5; i++) j.add(tb([[(i - 2) * 0.03, -0.02, 0.2 + hash(i) * 0.12], [(i - 2) * 0.035, -0.1 - hash(i + 1) * 0.12, 0.22 + hash(i) * 0.12]], 0.004, 0.002, 4, 4), M.muscle);
  mk2Bake(j, jw);
  const t1 = named('t1', bd, 0, 0.12, -0.62); { const t = new Acc(); t.add(tb([[0, 0, 0], [0, -0.05, -0.25], [0, -0.06, -0.52]], 0.07, 0.04), M.hide); for (let i = 0; i < 5; i++) spikeAt(t, M.bone, [0, 0.03 - i * 0.012, -0.07 - i * 0.1], [0, 1, -0.6], 0.08 - i * 0.008, 0.018); mk2Bake(t, t1); }
  const t2 = named('t2', t1, 0, -0.06, -0.52); { const t = new Acc(); t.add(tb([[0, 0, 0], [0, 0.0, -0.3], [0, 0.07, -0.62]], 0.04, 0.008), M.blood); for (let i = 0; i < 6; i++) spikeAt(t, M.bone, [0, 0.02 + i * 0.008, -0.06 - i * 0.1], [hash(i) - 0.5, 1, -0.6], 0.055, 0.012); mk2Bake(t, t2); }
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], i) => {
    const front = sz > 0, up = named('up' + i, bd, sx * (front ? 0.24 : 0.19), -0.02, sz * 0.4), u = new Acc();
    u.add(gBlob(0.14, 0.27, front ? 0.16 : 0.22), M.hide, [sx * 0.01, -0.12, 0]); u.add(tb([[0, 0, 0], [sx * 0.02, -0.25, front ? 0.02 : 0.05], [0, -0.5, 0]], 0.11, 0.065), M.blood); u.add(tb([[sx * 0.06, -0.05, 0.05], [sx * 0.07, -0.28, 0.06], [sx * 0.02, -0.46, 0.02]], 0.028, 0.014), M.muscle); mk2Bake(u, up);
    const kn = named('kn' + i, up, 0, -0.5, 0), k = new Acc();
    k.add(gSph(0.058), M.hide); spikeAt(k, M.bone, [0, 0, -0.03], [sx * 0.2, 0.3, -1], 0.14, 0.025); k.add(tb([[0, 0, 0], [0, -0.22, -0.03], [0, -0.45, 0]], 0.075, 0.045), M.hide); k.add(tb([[sx * 0.035, -0.03, 0.02], [sx * 0.035, -0.4, 0.02]], 0.016, 0.01), M.muscle);
    if (front && sx < 0) { k.add(tb([[-0.02, -0.08, 0.05], [-0.04, -0.34, 0.16], [-0.05, -0.47, 0.42], [-0.05, -0.44, 0.78]], 0.075, 0.003, 20, 7), M.bone); for (let n = 0; n < 4; n++) spikeAt(k, M.bone, [-0.045, -0.36 - n * 0.028, 0.2 + n * 0.11], [0, -1, -0.5], 0.06, 0.014); }   // the scythe: right foreleg only
    mk2Bake(k, kn);
    const ft = named('ft' + i, kn, 0, -0.45, 0), f = new Acc(); f.add(gBlob(0.085, 0.045, 0.11), M.blood, [0, 0.01, 0.03]); for (let n = -1; n <= 1; n++) f.add(tb([[n * 0.03, 0.01, 0.07], [n * 0.05, 0.0, 0.14], [n * 0.06, -0.035, 0.19]], 0.018, 0.002, 6, 5), M.bone); mk2Bake(f, ft);
  });
  return g;
}
function makeWidow2Template() {
  const M = mk2Mat(), g = new THREE.Group(), body = named('wbody', g, 0, 0, 0), a = new Acc();
  a.add(gBlob(0.29, 0.21, 0.33), M.chitin, [0, 0.54, 0.14]); a.add(gBlob(0.33, 0.12, 0.28), M.chitin, [0, 0.66, 0.06]); a.add(gBlob(0.16, 0.14, 0.18), M.joint, [0, 0.55, -0.16]);
  const AX = 0.4, AY = 0.32, AZ = 0.5, AC = [0, 0.66, -0.64]; a.add(gBlob(AX, AY, AZ, { amp: 0.05, ws: 24, hs: 18 }), M.chitin, AC);
  const on = (u, v, k = 1.04) => [AC[0] + Math.sin(u) * AX * k, AC[1] + Math.cos(u) * Math.cos(v) * AY * k, AC[2] + Math.sin(v) * AZ * k];   // a point on the abdomen
  a.add(tb([on(0, -1.3), on(0, -0.6), on(0, 0), on(0, 0.6), on(0, 1.15)], 0.02, 0.014, 20, 5), M.vein);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const v = -0.85 + i * 0.5; a.add(tb([on(0, v), on(s * 0.35, v - 0.22), on(s * 0.62, v - 0.3), on(s * 0.95, v - 0.55)], 0.016, 0.003, 12, 4), M.vein); a.add(tb([on(s * 0.35, v - 0.22), on(s * 0.46, v - 0.5), on(s * 0.72, v - 0.62)], 0.009, 0.002, 8, 4), M.vein); }
  for (let i = 0; i < 26; i++) { const u = (hash(i + 100) - 0.5) * 2.4, v = (hash(i + 130) - 0.5) * 2.5, q = on(u, v, 0.98); spikeAt(a, M.chitin, q, [q[0] - AC[0], q[1] - AC[1] + 0.1, q[2] - AC[2] - 0.15], 0.05 + hash(i) * 0.06, 0.018); }
  for (let i = 0; i < 10; i++) { const s = i % 2 ? 1 : -1; spikeAt(a, M.chitin, [s * (0.12 + hash(i + 5) * 0.12), 0.72, 0.28 - (i >> 1) * 0.1], [s * 0.4, 1, -0.3], 0.07 + hash(i) * 0.06, 0.022); }
  for (let i = 0; i < 4; i++) spikeAt(a, M.joint, [(i - 1.5) * 0.07, 0.6 - (i % 2) * 0.05, -1.09], [(i - 1.5) * 0.3, -0.2, -1], 0.12, 0.035);
  for (const [x, y, z, r] of [[-0.06, 0.6, 0.45, 0.042], [0.06, 0.6, 0.45, 0.042], [-0.14, 0.62, 0.41, 0.028], [0.14, 0.62, 0.41, 0.028], [-0.05, 0.68, 0.42, 0.022], [0.05, 0.68, 0.42, 0.022], [-0.19, 0.57, 0.36, 0.02], [0.19, 0.57, 0.36, 0.02]]) { a.add(gSph(r), M.red, [x, y, z]); a.add(gSph(r * 0.38, 6, 5), M.slit, [x, y, z + r * 0.85]); a.add(tb([[x - r, y + r * 0.7, z], [x, y + r * 1.2, z + r * 0.4], [x + r, y + r * 0.7, z]], 0.01, 0.008, 6, 4), M.chitin); }
  for (const s of [-1, 1]) a.add(tb([[s * 0.17, 0.48, 0.4], [s * 0.24, 0.38, 0.62], [s * 0.18, 0.18, 0.68]], 0.045, 0.014), M.joint);
  for (const [s, z] of [[1, 0.24], [1, 0.04], [-1, 0.14]]) a.add(tb([[s * 0.14, 0.38, z], [s * 0.27, 0.24, z + 0.08], [s * 0.16, 0.12, z + 0.16]], 0.03, 0.006), M.joint);   // vestigial limbs: two left, one right
  mk2Bake(a, body);
  const jaw = named('jaw', body, 0, 0.47, 0.4), j = new Acc();
  for (const s of [-1, 1]) { j.add(gBlob(0.065, 0.08, 0.075), M.chitin, [s * 0.075, 0, 0.04]); j.add(tb([[s * 0.085, -0.02, 0.08], [s * 0.11, -0.16, 0.17], [s * 0.05, -0.29, 0.1]], 0.042, 0.003, 12, 7), M.blade); }
  mk2Bake(j, jaw);
  let n = 0;
  for (const sd of [-1, 1]) [[0.36, 0.95], [0.18, 0.34], [0.0, -0.22], [-0.16, -0.78]].forEach(([z, ang], li) => {
    const hip = named('hip' + n, body, sd * 0.2, 0.52, z), up = named('up' + n, hip, 0, 0, 0), l = new Acc(), blade = sd < 0 && li === 0; hip.userData.yaw = -sd * ang; up.userData.side = -sd; up.userData.front = li === 0;
    const P = (x, y) => [sd * x, y, 0];
    l.add(gSph(0.075), M.joint); l.add(tb([P(0, 0), P(0.2, 0.22), P(0.46, 0.33)], 0.065, 0.048), M.chitin); l.add(gSph(0.062), M.joint, P(0.47, 0.33));
    for (let k = 0; k < 4; k++) spikeAt(l, M.chitin, P(0.14 + k * 0.09, 0.2 + k * 0.045), [sd * -0.3, 1, (k % 2 ? 0.4 : -0.4)], 0.08, 0.016);
    if (blade) { l.add(tb([P(0.47, 0.33), P(0.82, 0.3), P(1.04, 0.0), P(1.02, -0.5)], 0.085, 0.003, 22, 7), M.blade); for (let k = 0; k < 8; k++) { const q = k / 7; spikeAt(l, M.blade, P(0.62 + Math.sin(q * 2.2) * 0.33, 0.3 - q * q * 0.6), [-sd, -0.55, 0], 0.075, 0.016); } }
    else { l.add(tb([P(0.47, 0.33), P(0.7, 0.14), P(0.8, -0.06)], 0.048, 0.034), M.chitin); l.add(gSph(0.04), M.joint, P(0.8, -0.06)); l.add(tb([P(0.8, -0.06), P(0.9, -0.3), P(0.92, -0.52)], 0.032, 0.003), M.chitin); for (let k = 0; k < 3; k++) spikeAt(l, M.chitin, P(0.55 + k * 0.1, 0.27 - k * 0.09), [sd * 0.7, 0.8, 0], 0.06, 0.012); }
    mk2Bake(l, up); n++;
  });
  return g;
}
const mk2T = {};
function buildHound2() {
  const g = (mk2T.hound || (mk2T.hound = makeHound2Template())).clone(true), o = k => g.getObjectByName(k);
  return { g, bd: o('bd'), hd: o('hd'), jw: o('jw'), legs: [0, 1, 2, 3].map(i => ({ up: o('up' + i), kn: o('kn' + i), ft: o('ft' + i), front: i < 2, sx: i % 2 ? 1 : -1 })), tail: [o('t1'), o('t2')], eyes: [], beast: 'hound', bh: 0.98, mk2: true };
}
function buildWidow2() {
  const inner = (mk2T.widow || (mk2T.widow = makeWidow2Template())).clone(true), o = k => inner.getObjectByName(k);
  const sp = new THREE.Group(); inner.scale.setScalar(1.12 / 1.6); sp.add(inner); sp.scale.setScalar(1.6); const g = new THREE.Group(); g.add(sp);
  return { g, sp, hips: [0, 1, 2, 3, 4, 5, 6, 7].map(i => o('hip' + i)), ups: [0, 1, 2, 3, 4, 5, 6, 7].map(i => o('up' + i)), jaw: o('jaw'), jawY: true, legs: [], eyes: [], beast: 'brood', mk2: true };
}
/* how the MK-II move: the hound stalks, baits and lunges with its blade; the widow scuttles in bursts, spits web and drops on you */
function mk2Think(e, dt, dx, dz, dist, los, face) {
  const ux = dx / dist, uz = dz / dist, hound = e.kind === 'runner';
  const go = (x, z, sp) => { const nx = e.pos.x + x * sp * dt, nz = e.pos.z + z * sp * dt; if (!solidAt(nx, nz)) { e.pos.x = nx; e.pos.z = nz; return true; } return false; };
  e.cool = (e.cool === undefined ? 0.8 : e.cool) - dt; e.webCd = (e.webCd === undefined ? 0 : e.webCd) - dt; e.tk = (e.tk || 0) - dt; e.side = e.side || (Math.random() < 0.5 ? -1 : 1);
  const hurt = n => { hurtPlayer(n, e.pos.x, e.pos.z); camShake = Math.max(camShake, 0.5); sfx.bite(); };
  if (e.leap > 0) {
    e.leap -= dt; go(e.lvx, e.lvz, 1); const pr = 1 - Math.max(0, e.leap) / e.lt; e.lh = Math.sin(pr * Math.PI) * e.peak; e.rear = 1 - pr * 0.4; e.atk = 0.3 + pr * 0.6;
    if (hound && !e.lhit && dist < 1.8 && player.pos.y < 1.9) { e.lhit = true; hurt(e.dmg + 8); }
    if (e.leap <= 0) { e.leap = 0; e.lh = 0; e.atk = 0; e.rest = hound ? 0.7 : 0.55; if (!hound) { sfx.thud(0.6); camShake = Math.max(camShake, 0.4); if (dist < 2.2) hurt(e.dmg + 4); } }
    return { mv: 1, face: Math.atan2(e.lvx, e.lvz) };
  }
  if (e.pw > 0) {   // the tell: it rears back before the lunge, the jump or the web
    e.pw -= dt; e.rear = 1 - Math.max(0, e.pw) / e.wt;
    if (e.pw <= 0) { e.pw = 0;
      if (e.move === 'web') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xd8d8ff, wireframe: true })); m.position.set(e.pos.x, 0.8, e.pos.z); const dir = V3(dx, 1.3 - 0.8, dz).normalize(); scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(12), life: 2.2, dmg: 6, col: 0xd8d8ff, web: true }); sfx.spit(); e.webCd = 4 + Math.random() * 2; e.rest = 0.25; e.rear = 0; }
      else { e.lt = hound ? 0.42 : 0.72; e.peak = hound ? 0.7 : 2.1; const sp = clamp((dist + (hound ? 0.7 : -0.6)) / e.lt, 4, 15); e.lvx = ux * sp; e.lvz = uz * sp; e.leap = e.lt; e.lhit = false; e.cool = (hound ? 1.8 : 3.2) + Math.random(); sfx.voice(VK[e.kind] || 'walker', 'attack', vdist3(e.pos)); } }
    return { mv: 0, face: Math.atan2(dx, dz) };
  }
  e.rear = Math.max(0, (e.rear || 0) - dt * 4);
  if (e.atk > 0) { e.atk += dt / (hound ? 0.34 : 0.5); e.rear = Math.sin(Math.min(1, e.atk) * Math.PI); if (e.atk >= 1) { e.atk = 0; e.atkCd = 0.8; if (dist < e.reach + 0.7) hurt(e.dmg); if (hound) e.back = 0.35; else if (Math.random() < 0.45) e.back = 0.45; } return { mv: 0.2, face: Math.atan2(dx, dz) }; }
  if (e.rest > 0) { e.rest -= dt; return { mv: 0, face }; }
  if (e.back > 0) { e.back -= dt; go(-ux, -uz, 7.5); return { mv: 1, face: Math.atan2(dx, dz) }; }
  if (e.dash > 0) { e.dash -= dt; go(ux, uz, 11); if (e.dash <= 0) e.back = 0.3; return { mv: 1, face: Math.atan2(dx, dz) }; }
  if (!los) { go(_sd.x, _sd.z, e.speed * 1.2); return { mv: 1, face: Math.atan2(_sd.x, _sd.z) }; }
  if (dist < e.reach + 0.3 && e.atkCd <= 0) { e.atk = 0.01; sfx.voice(VK[e.kind] || 'walker', 'attack', vdist3(e.pos)); return { mv: 0, face: Math.atan2(dx, dz) }; }
  const wind = (move, t) => { e.move = move; e.pw = t; e.wt = t; return { mv: 0, face: Math.atan2(dx, dz) }; };
  if (hound) {
    if (dist < 6.5 && dist > 2.4 && e.cool <= 0) { sfx.bark(vdist3(e.pos), true); return wind('lunge', 0.55); }
    if (dist > 10) { go(_sd.x, _sd.z, e.speed * 1.5); return { mv: 1, face: Math.atan2(_sd.x, _sd.z) }; }
    if (e.tk <= 0) { e.tk = 0.6 + Math.random() * 0.7; e.side = -e.side; if (Math.random() < 0.35 && dist > 4) { e.dash = 0.24; sfx.bark(vdist3(e.pos)); } }
    const x = ux * 0.4 - uz * e.side * 0.9, z = uz * 0.4 + ux * e.side * 0.9;
    if (!go(x, z, e.speed * 0.7)) { e.side = -e.side; go(_sd.x, _sd.z, e.speed * 0.7); }
    return { mv: 0.55, face: Math.atan2(dx, dz) };
  }
  if (dist >= 5.5 && dist < 14 && e.webCd <= 0) return wind('web', 0.55);
  if (dist > 3 && dist < 7.5 && e.cool <= 0) return wind('jump', 0.6);
  if (e.tk <= 0) { e.still = !e.still; e.tk = e.still ? 0.22 + Math.random() * 0.35 : 0.4 + Math.random() * 0.4; if (!e.still) e.side = Math.random() < 0.5 ? -1 : 1; }
  if (e.still) return { mv: 0, face: Math.atan2(dx, dz) };
  const k = dist > 9 ? 0.2 : 0.75, x = _sd.x - _sd.z * e.side * k, z = _sd.z + _sd.x * e.side * k, l = Math.hypot(x, z) || 1;
  if (!go(x / l, z / l, e.speed * 2)) { e.side = -e.side; go(_sd.x, _sd.z, e.speed * 2); }
  return { mv: 1, face: Math.atan2(dx, dz) };
}
function makeBeast(kind) { return kind === 'spitter' ? buildSpore() : kind === 'runner' ? (LATE ? buildHound2() : buildHound()) : LATE ? buildWidow2() : buildBrood(); }
function poseBeast(e, t, dt) {
  const dp = e.dead ? lizDeath(e.dyT) : { fall: 0, tip: 0 }; if (e.dead) e.mv = 0;
  const spd = e.beast === 'hound' ? 11 : 7; e.ph += dt * spd * e.mv; const mv = e.mv, atk = e.atk > 0 ? Math.sin(Math.min(1, e.atk) * Math.PI) : 0, br = Math.sin(t * 1.6 + e.id);
  const g = e.g, fl = 1 + e.flash * 0.1;
  if (e.beast === 'hound') {
    g.position.set(e.pos.x, (e.lh || 0) * (1 - dp.fall), e.pos.z); g.rotation.set(0, e.yaw, 0, 'YXZ'); g.scale.set(fl * (1 + dp.tip * 0.18), fl * (1 - dp.tip * 0.5), fl * (1 + dp.tip * 0.12));
    e.bd.position.y = (e.bh || 0.68) + Math.abs(Math.sin(e.ph * 2)) * 0.05 * mv - dp.fall * (e.bh || 0.68) * 0.7 + br * 0.008 - (e.rear || 0) * 0.14;
    e.bd.rotation.x = -Math.sin(e.ph * 2) * 0.04 * mv + atk * 0.25; e.bd.rotation.y = Math.sin(e.ph) * 0.07 * mv;
    e.legs.forEach((L, i) => {
      const off = (i === 0 || i === 3) ? 0 : Math.PI, p = e.ph + off, sw = Math.sin(p), lift = Math.max(0, Math.cos(p));
      const stand = L.front ? 0.12 : -0.4, amp = 0.75 * mv;
      L.up.rotation.x = stand - sw * amp + dp.fall * 0.5 - atk * (L.front ? 0.4 : 0) - (e.mk2 && L.front && L.sx < 0 ? (e.rear || 0) * 1.25 : 0); L.up.rotation.z = L.sx * (0.1 + dp.fall * 1.25);
      L.kn.rotation.x = (L.front ? 0.35 : 0.95) + lift * 1.05 * mv + dp.fall * 0.9; L.ft.rotation.x = -(L.up.rotation.x + L.kn.rotation.x) * 0.7;
    });
    e.hd.rotation.x = 0.1 - atk * 0.5 + br * 0.03 + dp.fall * 0.6 - Math.sin(e.ph * 2) * 0.05 * mv; e.hd.rotation.y = Math.sin(t * 0.9 + e.id) * 0.1 * (1 - mv);
    e.jw.rotation.x = 0.12 + atk * 0.9 + dp.fall * 0.5 + (mv > 0.5 ? Math.abs(Math.sin(e.ph * 2)) * 0.1 : 0);
    e.tail[0].rotation.set(0.12 + Math.sin(e.ph * 2) * 0.1 * mv, Math.sin(t * 2 + e.id) * 0.25 + Math.sin(e.ph) * 0.3 * mv, 0); e.tail[1].rotation.set(0.1, Math.sin(t * 2.3 + e.id) * 0.4, 0);
  } else if (e.beast === 'spore') {
    const hover = 0.14 * Math.sin(t * 1.5 + e.id) * (1 - dp.fall); g.position.set(e.pos.x, hover - dp.fall * 1.35, e.pos.z); g.rotation.set(0, e.yaw, 0, 'YXZ');
    const pul = Math.sin(t * 2.4 + e.id); e.co.scale.set((1 + pul * 0.05 + e.atk * 0.25) * fl, (1 - pul * 0.07 - dp.fall * 0.55) * fl, (1 + pul * 0.05 + e.atk * 0.25) * fl);
    e.co.rotation.x = mv * 0.18 + atk * -0.2; e.eye.scale.setScalar(1 + e.atk * 0.7 - dp.fall); e.sac.scale.setScalar(0.8 + e.atk * 1.2);
    e.tents.forEach(T => T.segs.forEach((sg, i, a) => { const k = i / a.length; const w = (0.4 + k) * (T.thick ? 0.5 : 1) * (1 - dp.fall * 0.7); sg.rotation.x = Math.sin(t * 1.9 - i * 0.7 + T.ph) * 0.22 * w + (T.thick ? -0.5 : 0) * (i < 2 ? 1 : 0.3) + mv * 0.25 + dp.fall * 0.5; sg.rotation.z = Math.cos(t * 1.5 - i * 0.6 + T.ph) * 0.2 * w + dp.fall * (T.a > 0 ? 0.5 : -0.5); }));
  } else {
    g.position.set(e.pos.x, (e.lh || 0) * (1 - dp.fall), e.pos.z); g.rotation.set(0, e.yaw, 0, 'YXZ'); e.sp.rotation.set(-atk * 0.22 - (e.rear || 0) * 0.3 + dp.fall * 0.12, 0, 0); if (e.mk2) mk2Mat().vein.emissiveIntensity = 2.2 + Math.sin(t * 3) * 0.9; e.sp.position.y = -dp.fall * 0.42; e.sp.scale.set(1.6 * fl * (1 + dp.tip * 0.2), 1.6 * fl * (1 - dp.tip * 0.55), 1.6 * fl * (1 + dp.tip * 0.15));
    for (let i = 0; i < e.hips.length; i++) { const sd = e.ups[i].userData.side, p = e.ph + (i % 2 ? Math.PI : 0) + i * 0.7; e.hips[i].rotation.y = (e.hips[i].userData.yaw ?? (sd > 0 ? -1 : 1) * ((i % 3) - 1) * 0.5) + Math.sin(p) * 0.4 * mv + dp.fall * (sd > 0 ? 0.3 : -0.3) * ((i % 3) - 1); e.ups[i].rotation.z = -sd * (Math.max(0, Math.cos(p)) * 0.45 * mv - dp.fall * 0.55) + sd * Math.sin(t * 1.3 + i) * 0.03 - (e.ups[i].userData.front ? sd * (e.rear || 0) * 0.75 : 0); }
    e.jaw.rotation.x = (e.jawY ? -0.1 : 0.25) + atk * 0.8 + dp.fall * 0.5 + (br > 0.5 ? 0.04 : 0);
  }
}

function spawnSkitter(c) {
  c = c || pickFarCell(12, 45); if (!c) return null;
  const g = skTemplate.clone(true);
  const s = { g, pos: V3(c.x, 0, c.z), hp: 36, ph: Math.random() * 6.28, speed: 4.2 + Math.random() * 1.4,
              biteCd: 0.4, yaw: 0, lunge: 0, flash: 0, scaleIn: 0, mode: 'floor', h: 0, cl: 0, vy: 0, cdMode: 0,
              hips: [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('hip' + i)), ups: [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('up' + i)), jaw: g.getObjectByName('jaw'), dying: 0 };
  if (SD.set !== 'ground' && Math.random() < 0.6) { s.mode = 'ceil'; s.h = ceilAt(s.pos.x, s.pos.z); s.cl = 1; s.cdMode = 1.5; }
  g.position.copy(s.pos); g.position.y = s.h; g.scale.setScalar(0.01); scene.add(g); skitters.push(s);
  return s;
}
/* a dead small thing leaves a wet stain that soaks away, instead of just blinking out */
const goreMarks = [], stainGeo = new THREE.CircleGeometry(1, 18);
function gore(pos, r, col = 0x2a0406, glow = 0x120102) {
  while (goreMarks.length >= 110) { const q = goreMarks.shift(); scene.remove(q.m); q.m.material.dispose(); }   // the floor keeps the fight, but not without end
  const m = new THREE.Mesh(stainGeo, new THREE.MeshStandardMaterial({ color: col, emissive: glow, roughness: 0.15, transparent: true, opacity: 0.9, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 6.28; m.position.set(pos.x, 0.02 + Math.random() * 0.01, pos.z); m.scale.set(r * 0.4, r * 0.3, 1); scene.add(m); goreMarks.push({ m, r, t: 0 });
}
/* What a hit throws out: drops fly from the wound, fall, and stay on the floor where they land. Kills leave a pool and pieces. */
const BLOOD = { red: [0x4a0306, 0x0e0001, 0x2a0406, 0x120102], green: [0x3f5a0c, 0x0a1001, 0x1c2806, 0x0a1002], pale: [0x5a6462, 0x0c0e0e, 0x2c3230, 0x0c0e0e] };
const dropGeo = new THREE.IcosahedronGeometry(1, 0), bloodM = {}, flying = [], chunks = [];
function bloodMat(k) { return bloodM[k] || (bloodM[k] = new THREE.MeshStandardMaterial({ color: BLOOD[k][0], emissive: BLOOD[k][1], roughness: 0.3 })); }
function bloodDrop(p, v, size, k, stay) {
  const m = new THREE.Mesh(dropGeo, bloodMat(k)); m.position.copy(p); m.scale.set(size, size * (stay ? 0.7 : 1), size * (stay ? 1.4 : 1.8)); scene.add(m);
  flying.push({ m, v, k, size, stay });
  while (flying.length > 160) scene.remove(flying.shift().m);
}
function bloodHit(p, dir, power = 1, k = 'red') {
  const n = Math.min(20, 7 + Math.round(power * 7));
  for (let i = 0; i < n; i++) {
    const back = i % 3 === 0 ? -1.4 : 2.2;   // most of it carries on through, some comes back at you
    const v = V3(dir.x * back + (Math.random() - 0.5) * 3, Math.random() * 2.6 + 0.4, dir.z * back + (Math.random() - 0.5) * 3);
    bloodDrop(p, v, 0.009 + Math.random() * 0.014 * Math.min(1.6, power), k, false);
  }
}
/* Killed with DOUBLE DAMAGE on, a small enemy does not fall: it comes apart. */
function gib(pos, size = 1, k = 'red') {
  const c = V3(pos.x, 0.8 * size + 0.2, pos.z);
  gore(pos, 1.3 * size + 0.3, BLOOD[k][2], BLOOD[k][3]);
  for (let i = 0; i < 26; i++) bloodDrop(c, V3((Math.random() - 0.5) * 9, 0.5 + Math.random() * 6, (Math.random() - 0.5) * 9), 0.015 + Math.random() * 0.03, k, false);
  for (let i = 0; i < 14; i++) bloodDrop(c, V3((Math.random() - 0.5) * 7, 1.5 + Math.random() * 5, (Math.random() - 0.5) * 7), (0.06 + Math.random() * 0.09) * (0.6 + size * 0.4), k, true);
  for (let i = 0; i < 6; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8)), 1.1, 0xff3a18);
  sfx.splat(1.4); sfx.thud(0.6); camShake = Math.max(camShake, 0.18);
}
function bloodBurst(pos, h, k = 'red') {
  gore(pos, 0.85, BLOOD[k][2], BLOOD[k][3]);
  const c = V3(pos.x, h, pos.z);
  for (let i = 0; i < 16; i++) bloodDrop(c, V3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5), 0.012 + Math.random() * 0.018, k, false);
  for (let i = 0; i < 5; i++) bloodDrop(c, V3((Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4), 0.03 + Math.random() * 0.035, k, true);
}
function updateBlood(dt) {
  for (let i = flying.length - 1; i >= 0; i--) {
    const q = flying[i], p = q.m.position;
    q.v.y -= 12 * dt; const nx = p.x + q.v.x * dt, nz = p.z + q.v.z * dt;
    if (solidAt(nx, nz)) { q.v.x = 0; q.v.z = 0; } else { p.x = nx; p.z = nz; }
    p.y += q.v.y * dt;
    if (!q.stay) q.m.lookAt(p.x + q.v.x, p.y + q.v.y, p.z + q.v.z);
    if (p.y > 0.03) continue;
    flying.splice(i, 1);
    if (q.stay) { p.y = q.size * 0.5; q.m.rotation.set(0, Math.random() * 6.28, 0); chunks.push(q.m); while (chunks.length > 80) scene.remove(chunks.shift()); }
    else { scene.remove(q.m); if (Math.random() < 0.4) gore(p, 0.06 + q.size * 4, BLOOD[q.k][2], BLOOD[q.k][3]); }
  }
}
function clearBlood() { for (const q of flying) scene.remove(q.m); for (const m of chunks) scene.remove(m); flying.length = chunks.length = 0; }
function updateStains(dt) {
  for (let i = goreMarks.length - 1; i >= 0; i--) { const q = goreMarks[i]; q.t += dt; const k = Math.min(1, q.t * 2.5); q.m.scale.set(q.r * (0.4 + 0.6 * k), q.r * (0.3 + 0.45 * k), 1); if (q.t > 60) q.m.material.opacity = 0.9 * Math.max(0, 1 - (q.t - 60) / 5); if (q.t > 65) { scene.remove(q.m); q.m.material.dispose(); goreMarks.splice(i, 1); } }
}
function killSkitter(s, silent) {
  const c = V3(s.pos.x, 0.5, s.pos.z);
  for (let i = 0; i < 3; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 0.5, Math.random() * 0.4, (Math.random() - 0.5) * 0.5)), 0.7, 0xff3a24);
  scene.remove(s.g); skitters.splice(skitters.indexOf(s), 1);
  if (!silent) { kills++; addScore(50); if (player.boost > 0) gib(s.pos, 0.6); else { sfx.splat(0.7); bloodBurst(s.pos, 0.5); } }
}
function updateSkitters(dt, t) {
  for (const s of skitters) {
    s.scaleIn = Math.min(1, s.scaleIn + dt * 3); s.g.scale.setScalar(Math.max(0.01, s.scaleIn) * (1 + s.flash * 0.15));
    s.flash = Math.max(0, s.flash - dt * 6);
    if (flinching(s, dt, s.g, 'skitter')) continue;
    const dx = player.pos.x - s.pos.x, dz = player.pos.z - s.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    const alive = player.hp > 0;
    let want = Math.atan2(dx, dz);
    if (alive && dist < 28) {
      s.cdMode -= dt;
      if (SD.set !== 'ground' && s.mode === 'floor' && dist > 9 && s.cdMode <= 0) s.mode = 'climb';
      else if (s.mode === 'ceil' && dist < 4.4 && s.cdMode <= 0) { s.mode = 'drop'; s.vy = 1.5; sfx.squeak(); }
      steerDir(s.pos, _sd); const dirx = _sd.x, dirz = _sd.z, lat = Math.sin(t * 3.2 + s.ph) * 0.3;
      let vx = dirx + -dirz * lat, vz = dirz + dirx * lat; const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
      let spd = s.speed * (1 + s.lunge * 1.2);
      if (s.mode === 'climb') { const top = ceilAt(s.pos.x, s.pos.z); s.h = Math.min(top, s.h + dt * WH / 1.1); spd *= 0.55; if (s.h >= top) { s.h = top; s.mode = 'ceil'; s.cdMode = 0.5; } }
      else if (s.mode === 'ceil') spd *= 1.25;
      else if (s.mode === 'drop') { s.vy -= 17 * dt; s.h += s.vy * dt; spd = dist > 1.2 ? 7.5 : 0; if (s.h <= 0) { s.h = 0; s.mode = 'floor'; s.cdMode = 7; s.lunge = 1; sfx.thud(0.25); camShake = Math.max(camShake, 0.15); if (dist < 1.9) hurtPlayer(12); } }
      const sp = (s.mode === 'floor' && dist <= 1.05) ? 0 : spd;
      s.pos.x += vx * sp * dt; s.pos.z += vz * sp * dt; want = Math.atan2(vx, vz);
      for (const o of skitters) if (o !== s) {                       // separation
        const ox = s.pos.x - o.pos.x, oz = s.pos.z - o.pos.z, od = Math.hypot(ox, oz);
        if (od < 0.8 && od > 1e-3) { s.pos.x += ox / od * (0.8 - od) * 0.5; s.pos.z += oz / od * (0.8 - od) * 0.5; }
      }
      resolve(s.pos, 0.4);
      const bd = Math.hypot(boss.pos.x - s.pos.x, boss.pos.z - s.pos.z);
      if (bd < 1.6) { s.pos.x += (s.pos.x - boss.pos.x) / bd * 0.1; s.pos.z += (s.pos.z - boss.pos.z) / bd * 0.1; }
      s.biteCd -= dt; s.lunge = Math.max(0, s.lunge - dt * 3);
      if (s.mode === 'floor' && dist < 1.5 && s.biteCd <= 0 && losClear(s.pos.x, s.pos.z, player.pos.x, player.pos.z)) {
        s.biteCd = 0.85; s.lunge = 1; sfx.bite();
        if (dist < 1.4) hurtPlayer(9);
      }
    }
    let da = want - s.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); s.yaw += da * (1 - Math.exp(-dt * 10));
    if (s.mode === 'ceil') s.h = ceilAt(s.pos.x, s.pos.z); s.cl = Math.min(1, Math.max(0, s.h / WH)); s.g.position.set(s.pos.x, s.h + (s.mode === 'floor' ? Math.abs(Math.sin(t * 14 + s.ph)) * 0.04 + s.lunge * 0.15 : 0), s.pos.z); s.g.rotation.set(0, s.yaw, Math.PI * s.cl, 'YXZ');
    const ph = t * 16 + s.ph;
    for (let i = 0; i < 6; i++) {
      const sd = s.ups[i].userData.side, p = ph + (i % 2 ? Math.PI : 0) + i * 0.7;
      s.hips[i].rotation.y = (sd > 0 ? -1 : 1) * ((i % 3) - 1) * 0.5 + Math.sin(p) * 0.4;
      s.ups[i].rotation.z = -sd * Math.max(0, Math.cos(p)) * 0.45;
    }
    s.jaw.rotation.x = 0.25 + Math.sin(t * 9 + s.ph) * 0.15 + s.lunge * 0.5;
  }
}


/* ----------------------------------------------------------------- facehugger
   A flat, eight-legged thing with a long tail.  It scuttles at you, crouches (the telegraph), then leaps at face height.
   If the leap lands it clamps over the face: the screen goes dark, it squeezes for damage, and any shot tears it off (it has 20 hp, so one clean hit kills it).
   If you can not shoot it off in about 7 seconds it lets go on its own. */
const HUG_FROM = 7;                     // the first stage that has them; the count grows with the stage number
const huggers = []; let hugOn = null, hugCover = 0;
const hugSkin = new THREE.MeshStandardMaterial({ color: 0xd2bba6, roughness: 0.55, emissive: 0x3a2c26, emissiveIntensity: 0.5 });   // pale beige-pink, wet leather
const hugTip = new THREE.MeshStandardMaterial({ color: 0xe6d2c0, roughness: 0.4, emissive: 0x4a3a30, emissiveIntensity: 0.5 });
const hugTemplate = (() => {
  const g = new THREE.Group();
  const body = blob(0.2, 0.16, 0.32, hugSkin, { amp: 0.06, freq: 5, ws: 30, hs: 20 }); body.position.y = 0.33; g.add(body);          // domed back with lengthwise wrinkles
  const belly = blob(0.15, 0.07, 0.26, hugSkin, { amp: 0.05, freq: 4, ws: 22, hs: 14 }); belly.position.set(0, 0.22, 0.02); g.add(belly);
  const mouth = taperTube([V3(0, 0.24, 0.26), V3(0, 0.2, 0.38), V3(0, 0.09, 0.44), V3(0, 0.0, 0.43)], 0.045, 0.034, hugTip, { seg: 12, rad: 10 }); g.add(mouth);   // the tube hanging under the head
  const lip = sphere(0.04, darkMat, 10, 8); lip.position.set(0, 0.0, 0.43); g.add(lip);
  for (let i = 0; i < 8; i++) {                           // long finger-legs, four a side: up to a high knee, down to a hooked claw
    const side = i < 4 ? 1 : -1, k = i % 4;
    const hip = new THREE.Group(); hip.name = 'hg' + i; hip.position.set(side * 0.13, 0.3, 0.2 - k * 0.13); hip.rotation.y = -side * (0.9 - k * 0.6);   // front legs reach forward, rear legs back
    const a = new Limb(0.05, 0.04, hugSkin, 8); a.set(V3(0, 0, 0), V3(side * 0.22, 0.16, 0)); hip.add(a.g);
    const kn = sphere(0.055, hugTip, 10, 8); kn.position.set(side * 0.22, 0.16, 0); hip.add(kn);
    const b = new Limb(0.04, 0.016, hugSkin, 8); b.set(V3(side * 0.22, 0.16, 0), V3(side * 0.5, -0.3, 0)); hip.add(b.g);
    const claw = cone(0.02, 0.13, hugTip, 6); claw.position.set(side * 0.5, -0.31, 0); claw.rotation.z = side * 0.35; claw.rotation.x = Math.PI; hip.add(claw);
    g.add(hip);
  }
  const tail = taperTube([V3(0, 0.3, -0.26), V3(0, 0.36, -0.6), V3(0, 0.46, -0.95), V3(0, 0.4, -1.3)], 0.05, 0.01, hugSkin, { seg: 16, rad: 8 }); g.add(tail);
  return g;
})();
function spawnHugger(c) {
  const g = hugTemplate.clone(true); g.scale.setScalar(0.8);
  const s = { g, pos: V3(c.x, 0, c.z), hp: 20, st: 'run', t: 0, cd: 1 + Math.random(), yaw: Math.random() * 6.28, h: 0, vx: 0, vz: 0, vy: 0, flash: 0, tick: 0, ph: Math.random() * 6.28,
              hips: [0, 1, 2, 3, 4, 5, 6, 7].map(i => g.getObjectByName('hg' + i)) };
  g.position.copy(s.pos); scene.add(g); huggers.push(s); return s;
}
function killHugger(s, silent) {
  const c = V3(s.pos.x, s.h + 0.2, s.pos.z);
  for (let i = 0; i < 3; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 0.4, Math.random() * 0.3, (Math.random() - 0.5) * 0.4)), 0.6, 0xe8c8a0);
  if (hugOn === s) hugOn = null;
  scene.remove(s.g); huggers.splice(huggers.indexOf(s), 1);
  if (!silent) { kills++; addScore(80); if (player.boost > 0) gib(s.pos, 0.6, 'green'); else { sfx.splat(0.8); gore(s.pos, 0.55); } }
}
function updateHuggers(dt, t) {
  const play = player.hp > 0 && state === 'play';
  if (hugOn) {
    const s = hugOn; s.t += dt; s.tick -= dt; camShake = Math.max(camShake, 0.3);
    if (s.tick <= 0) { s.tick = 1; hurtPlayer(4); }
    if (s.t > 7 || !play) { hugOn = null; s.st = 'rest'; s.cd = 3; s.pos.set(player.pos.x, 0, player.pos.z); s.h = 0; s.g.visible = true; if (play) hurtPlayer(10); }
  }
  hugCover += ((hugOn ? 1 : 0) - hugCover) * Math.min(1, dt * (hugOn ? 9 : 2.2));
  const hv = $('hug'); if (hv) hv.style.opacity = hugCover < 0.01 ? 0 : Math.min(0.97, hugCover).toFixed(2);
  const G = 15;
  for (const s of huggers) {
    s.flash = Math.max(0, s.flash - dt * 6);
    if (s === hugOn) { s.g.visible = false; continue; }
    if (flinching(s, dt, s.g, 'skitter')) continue;
    const dx = player.pos.x - s.pos.x, dz = player.pos.z - s.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    let want = Math.atan2(dx, dz), run = 0, crouch = 0;
    if (play && dist < 26 && !hugOn) {
      if (s.st === 'run') {
        steerDir(s.pos, _sd); const lat = Math.sin(t * 5 + s.ph) * 0.35; let vx = _sd.x - _sd.z * lat, vz = _sd.z + _sd.x * lat; const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
        s.pos.x += vx * 5.4 * dt; s.pos.z += vz * 5.4 * dt; resolve(s.pos, 0.3); want = Math.atan2(vx, vz); run = 1;
        for (const o of huggers) if (o !== s) { const ox = s.pos.x - o.pos.x, oz = s.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 0.7 && od > 1e-3) { s.pos.x += ox / od * (0.7 - od) * 0.5; s.pos.z += oz / od * (0.7 - od) * 0.5; } }
        s.cd -= dt;
        if (s.cd <= 0 && dist < 4.6 && dist > 1.4 && losClear(s.pos.x, s.pos.z, player.pos.x, player.pos.z)) { s.st = 'wind'; s.t = 0.55; sfx.squeak(0.8); }
      } else if (s.st === 'wind') {
        crouch = 1; s.t -= dt;
        if (s.t <= 0) {                                   // aim at the face as it is now; strafing away is the dodge
          const hs = 9.5, T = Math.max(0.2, dist / hs); s.vx = dx / dist * hs; s.vz = dz / dist * hs; s.vy = (1.55 - 0.14 + 0.5 * G * T * T) / T; s.st = 'leap'; s.h = 0.14; sfx.bite();
        }
      } else if (s.st === 'leap') {
        s.pos.x += s.vx * dt; s.pos.z += s.vz * dt; s.h += s.vy * dt; s.vy -= G * dt; want = Math.atan2(s.vx, s.vz);
        const pd = Math.hypot(player.pos.x - s.pos.x, player.pos.z - s.pos.z);
        if (pd < 0.8 && s.h > 0.9 && s.h < 2.2) { hugOn = s; s.t = 0; s.tick = 0.5; s.g.visible = false; sfx.thud(0.3); hurtPlayer(6); dmgA = 1; continue; }
        if (resolve(s.pos, 0.3) || s.h <= 0) { s.h = 0; s.st = 'rest'; s.cd = 1.6; }
      } else if (s.st === 'rest') {
        s.cd -= dt; crouch = 0.5; if (s.cd <= 0) { s.st = 'run'; s.cd = 1.2 + Math.random() * 0.8; }
      }
    }
    let da = want - s.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); s.yaw += da * (1 - Math.exp(-dt * 12));
    const air = s.st === 'leap';
    s.g.position.set(s.pos.x, s.h, s.pos.z); s.g.rotation.set(air ? -0.55 : 0, s.yaw, 0, 'YXZ'); s.g.scale.set(0.8 * (1 + s.flash * 0.15), 0.8 * (1 - crouch * 0.35), 0.8 * (1 + s.flash * 0.15));
    const ph = t * 22 + s.ph;
    for (let i = 0; i < 8; i++) { const sd = i < 4 ? 1 : -1, p = ph + (i % 2 ? Math.PI : 0) + i * 0.8; s.hips[i].rotation.y = -sd * (0.9 - (i % 4) * 0.6) + (air ? sd * -0.5 : Math.sin(p) * 0.35 * run); s.hips[i].rotation.z = air ? sd * 0.5 : crouch * sd * -0.25; }
  }
}


/* ----------------------------------------------------------------- slough
   A venom-spitting insectoid (reference sheet VT-01): a lumpy, spiked, ten-segment body, six asymmetric legs (the front pair is the biggest), a long snout with a ring of teeth, and two swollen venom sacs.
   It keeps its distance: it walks in until it has a clear line, rears the snout (the telegraph, sacs swell), spits a heavy glob of venom, then backs off while it refills. */
const SLOUGH_FROM = 5;                  // first stage that has them
const sloughs = [];
/* ---------- ORBIT EYE, CRYSTAL CRAB, GELATIN CUBE : the three odd ones ---------- */
const oddities = [], ODD_FROM = { cube: 4, fairy: 6, eye: 8, maw: 9, stalker: 11, nurse: 12, crab: 13, turret: 14, blister: 16, crawler: 14, splitter: 17, bird: 18, rotten: 20, stitch: 24, drowned: 29, bell: 32, angler: 33, firstborn: 36, throne: 40, tumor: 17, hatch: 26, eggmother: 27, gutsnake: 28, mirror: 31, queen: 34, lasher: 15, dripper: 16, swarm: 18, tick: 19, herd: 21, rockmaw: 22, sandleech: 23, wire: 25, scrap: 6 };
const oddM = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.05, ...o });
const scleraTex = canvasTex(512, 256, (x, w, h) => {
  x.fillStyle = '#d8d2c4'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {   // veins crawling in from all sides toward the iris
    let px = Math.random() * w, py = Math.random() < 0.5 ? Math.random() * 60 : h - Math.random() * 60; x.strokeStyle = `rgba(107,31,31,${0.35 + Math.random() * 0.5})`; x.lineWidth = 1 + Math.random() * 3; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 9; k++) { px += (128 - px) * 0.08 + (Math.random() - 0.5) * 26; py += (128 - py) * 0.08 + (Math.random() - 0.5) * 22; x.lineTo(px, py); x.lineWidth *= 0.86; } x.stroke();
  }
  const g = x.createRadialGradient(128, 128, 6, 128, 128, 52); g.addColorStop(0, '#c8842a'); g.addColorStop(0.55, '#7a4a1f'); g.addColorStop(0.9, '#3a1c0c'); g.addColorStop(1, 'rgba(70,20,10,0)');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 52, 0, 6.29); x.fill();
  for (let i = 0; i < 90; i++) { const a = Math.random() * 6.29; x.strokeStyle = 'rgba(20,8,4,.5)'; x.lineWidth = 1; x.beginPath(); x.moveTo(128 + Math.cos(a) * 14, 128 + Math.sin(a) * 14); x.lineTo(128 + Math.cos(a) * (30 + Math.random() * 16), 128 + Math.sin(a) * (30 + Math.random() * 16)); x.stroke(); }
  x.fillStyle = '#050202'; x.beginPath(); [[128, 90], [136, 108], [133, 124], [139, 146], [129, 168], [121, 144], [124, 128], [118, 106]].forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.fill();   // the uneven slit
});
const eyeBallM = new THREE.MeshStandardMaterial({ map: scleraTex, color: 0xa89c90, emissiveMap: scleraTex, emissive: 0x262020, roughness: 0.14 });
const eyeTubeM = oddM(0x4a2e2a, { roughness: 0.3, emissive: 0x160a08 }), eyeHoleM = oddM(0x1a0606, { roughness: 0.15 }), oddSlimeM = oddM(0xa8a03a, { roughness: 0.08, transparent: true, opacity: 0.6, emissive: 0x3a3808 });
const tube = (pts, r, mat, seg = 14) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 7), mat, false);
function buildEye() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  body.add(sphere(0.3, eyeBallM, 28, 20));
  const ten = [];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * 6.283 + (i % 3) * 0.23, piv = new THREE.Group(), len = 0.34 + ((i * 37) % 10) / 24, ox = Math.sin(a) * 0.17, oz = Math.cos(a) * 0.15 - 0.06;
    piv.position.set(ox, -0.22, oz);
    const end = V3(ox * 0.9 + Math.sin(i * 2.3) * 0.1, -len, oz * 0.7 + Math.cos(i * 1.7) * 0.1);
    piv.add(tube([V3(0, 0, 0), V3(ox * 0.8, -len * 0.3, oz * 0.6), V3(end.x * 0.7, -len * 0.75, end.z * 0.9), end], 0.028 + (i % 2) * 0.012, eyeTubeM));
    const lip = mesh(new THREE.TorusGeometry(0.036, 0.016, 7, 12), eyeTubeM, false); lip.position.copy(end); lip.rotation.x = Math.PI / 2; piv.add(lip);
    const hole = sphere(0.026, eyeHoleM, 8, 6); hole.position.copy(end); hole.position.y += 0.008; piv.add(hole);
    if (i % 3 === 0) { const d = tube([end, V3(end.x, end.y - 0.14, end.z), V3(end.x + 0.01, end.y - 0.27, end.z)], 0.006, oddSlimeM, 6); piv.add(d); }
    body.add(piv); ten.push(piv);
  }
  const moons = [];
  [[0.56, 0.2, 0.085, 1.1], [0.62, -0.08, 0.06, -0.8], [0.45, 0.38, 0.05, 1.7], [0.7, 0.05, 0.072, 0.55], [0.5, -0.24, 0.045, -1.35]].forEach(([R, y, r, sp], i) => {
    const orb = new THREE.Group(); orb.rotation.y = i * 1.45; const m = sphere(r, eyeBallM, 14, 10); m.position.set(R, y, 0); orb.add(m);
    orb.add(tube([V3(0.16, y * 0.3, 0), V3(R * 0.55, y * 0.5 - 0.09, 0.08), V3(R - r * 0.7, y, 0)], 0.009, eyeTubeM, 10));
    body.add(orb); moons.push({ orb, m, sp });
  });
  return { g, body, ten, moons };
}
const crabShellM = oddM(0x33252e, { roughness: 0.32, flatShading: true, emissive: 0x0c0810 }), crabLimbM = oddM(0x1b1614, { roughness: 0.35, emissive: 0x0a0806 });
const crystalM = oddM(0x6a5a96, { roughness: 0.1, metalness: 0.35, transparent: true, opacity: 0.86, flatShading: true, emissive: 0x2a1860, emissiveIntensity: 0.5 }), crabEyeM = oddM(0x100000, { emissive: 0xff2a20, emissiveIntensity: 1.6 });
const seg = (a, b, r0, r1, mat) => { const d = b.clone().sub(a), L = d.length(), m = mesh(new THREE.CylinderGeometry(r1, r0, L, 7), mat, false); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); return m; };
function crystal(parent, p, h, tx, tz) { const c = mesh(new THREE.ConeGeometry(h * 0.28, h, 6 + (h * 100 | 0) % 3), crystalM, false); c.geometry.translate(0, h * 0.42, 0); c.position.copy(p); c.rotation.set(tx, p.x * 9, tz); parent.add(c); }
function buildCrab() {
  const g = new THREE.Group(), body = new THREE.Group(); body.position.y = 0.4; g.add(body);
  const geo = new THREE.IcosahedronGeometry(1, 2), pa = geo.attributes.position, v = V3();
  for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); v.multiplyScalar(1 + 0.11 * Math.sin(v.x * 7 + v.z * 3) * Math.sin(v.z * 8 - v.y * 2)); pa.setXYZ(i, v.x * 0.52, v.y * 0.2, v.z * 0.38); }
  geo.computeVertexNormals(); body.add(mesh(geo, crabShellM));
  for (let i = 0; i < 26; i++) { const a = i * 2.4, rr = Math.sqrt((i + 0.6) / 26), x = Math.cos(a) * rr * 0.45, z = Math.sin(a) * rr * 0.3 - 0.02; crystal(body, V3(x, 0.19 * Math.sqrt(Math.max(0.05, 1 - (x / 0.52) ** 2 - (z / 0.38) ** 2)), z), 0.1 + ((i * 53) % 17) / 90, z * 1.6, -x * 1.3); }
  const legs = [];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const hip = new THREE.Group(); hip.position.set(s * 0.38, -0.04, 0.16 - i * 0.14);
    const k = V3(s * (0.3 + (i % 2) * 0.04), 0.16, 0.05 - i * 0.04), f = V3(s * 0.52, -0.08, 0.1 - i * 0.09), t = V3(s * 0.58, -0.36, 0.11 - i * 0.11);
    hip.add(seg(V3(0, 0, 0), k, 0.06, 0.045, crabShellM), seg(k, f, 0.05, 0.032, crabLimbM), seg(f, t, 0.032, 0.006, crabLimbM));
    for (const [p, r] of [[k, 0.052], [f, 0.038]]) { const j = sphere(r, crabShellM, 8, 6); j.position.copy(p); hip.add(j); }
    if (i % 2 === 0) crystal(hip, k, 0.09, 0, -s * 0.5);
    body.add(hip); legs.push({ hip, s, i });
  }
  const claws = [];
  for (const [s, k] of [[1, 1.35], [-1, 0.8]]) {   // one big claw, one small
    const arm = new THREE.Group(); arm.position.set(s * 0.36, -0.02, 0.27);
    const el = V3(s * 0.2 * k, 0.04, 0.14 * k), wr = V3(s * 0.12 * k, 0.02, 0.36 * k);
    arm.add(seg(V3(0, 0, 0), el, 0.07 * k, 0.06 * k, crabShellM), seg(el, wr, 0.06 * k, 0.07 * k, crabShellM));
    const palm = sphere(0.12 * k, crabShellM, 10, 8); palm.scale.set(0.9, 0.7, 1.25); palm.position.copy(wr); arm.add(palm);
    const jaws = [];
    for (const u of [1, -1]) { const jaw = new THREE.Group(); jaw.position.set(wr.x, wr.y + u * 0.035 * k, wr.z + 0.1 * k); const c = cone(0.055 * k, 0.26 * k, crabLimbM, 6); c.rotation.x = Math.PI / 2; jaw.add(c); for (let n = 0; n < 4; n++) { const t = cone(0.012 * k, 0.04 * k, crystalM, 4); t.position.set(0, -u * 0.028 * k, (0.05 + n * 0.045) * k); t.rotation.x = u > 0 ? Math.PI : 0; jaw.add(t); } arm.add(jaw); jaws.push({ jaw, u }); }
    crystal(arm, V3(wr.x, wr.y + 0.07 * k, wr.z - 0.02), 0.15 * k, -0.3, -s * 0.3);
    body.add(arm); claws.push({ arm, jaws });
  }
  for (const s of [-1, 1]) { const top = V3(s * 0.16, 0.24, 0.42); body.add(seg(V3(s * 0.11, 0.08, 0.32), top, 0.03, 0.022, crabLimbM)); const e = sphere(0.048, crabEyeM, 10, 8); e.position.copy(top); body.add(e); }
  return { g, body, legs, claws };
}
const jellyM = oddM(0x5a6a28, { roughness: 0.05, transparent: true, opacity: 0.5, emissive: 0x1c2208, emissiveIntensity: 0.8, depthWrite: false }), coreM = oddM(0x4a1f1f, { roughness: 0.3, emissive: 0x2a0806, flatShading: true });
const oddBoneM = oddM(0xcabf9c, { roughness: 0.6, emissive: 0x2a2614 }), bubbleM = oddM(0xc8d68a, { roughness: 0.05, transparent: true, opacity: 0.45, emissive: 0x5a6a20, emissiveIntensity: 0.3 });
function buildCube() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const geo = new THREE.BoxGeometry(0.8, 0.72, 0.8, 9, 9, 9), pa = geo.attributes.position, v = V3();
  for (let i = 0; i < pa.count; i++) {
    v.fromBufferAttribute(pa, i); const len = v.length() || 1; v.lerp(v.clone().multiplyScalar(0.5 / len), 0.3);   // soft corners, but still a cube
    const low = Math.max(0, -v.y / 0.36); v.x *= 1 + 0.2 * low * low; v.z *= 1 + 0.2 * low * low;                    // the base sags and spreads
    v.x += 0.028 * Math.sin(v.y * 13 + v.z * 7); v.y += 0.026 * Math.sin(v.x * 11 - v.z * 9); v.z += 0.028 * Math.sin(v.x * 9 + v.y * 12);
    pa.setXYZ(i, v.x, v.y + 0.38, v.z);
  }
  geo.computeVertexNormals();
  const core = mesh(new THREE.IcosahedronGeometry(0.15, 1), coreM, false); core.position.set(0.07, 0.34, 0.06); core.scale.set(1.1, 0.85, 1); body.add(core);
  for (let i = 0; i < 8; i++) { const a = i * 2.4; body.add(tube([core.position.clone(), V3(Math.cos(a) * 0.17, 0.3 + Math.sin(i * 1.9) * 0.16, Math.sin(a) * 0.17), V3(Math.cos(a + 0.6) * 0.3, 0.34 + Math.sin(i * 3.1) * 0.26, Math.sin(a + 0.6) * 0.3)], 0.008, coreM, 8)); }
  for (const [x, y, z, rx, rz, L] of [[-0.17, 0.46, 0.12, 0.4, 1.1, 0.3], [0.2, 0.2, -0.1, 1.2, 0.3, 0.24], [-0.08, 0.17, 0.18, -0.2, -1.3, 0.2], [0.1, 0.55, -0.18, 0.9, -0.7, 0.18]]) {
    const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.set(rx, 0, rz); b.add(mesh(new THREE.CylinderGeometry(0.018, 0.022, L, 6), oddBoneM, false)); for (const u of [-1, 1]) for (const w of [-1, 1]) { const k = sphere(0.027, oddBoneM, 6, 5); k.position.set(w * 0.018, u * L / 2, 0); b.add(k); } body.add(b);
  }
  for (let i = 0; i < 22; i++) { const b = sphere(0.008 + ((i * 29) % 7) / 420, bubbleM, 6, 5); b.position.set(Math.sin(i * 4.1) * 0.3, 0.1 + ((i * 17) % 23) / 40, Math.cos(i * 2.7) * 0.3); body.add(b); }
  const jelly = mesh(geo, jellyM, false); jelly.renderOrder = 2; body.add(jelly);
  const pool = mesh(new THREE.CircleGeometry(0.62, 18), jellyM, false); const pp = pool.geometry.attributes.position; for (let i = 1; i < pp.count; i++) { const k = 1 + 0.25 * Math.sin(i * 2.3); pp.setXY(i, pp.getX(i) * k, pp.getY(i) * k); } pool.rotation.x = -Math.PI / 2; pool.position.y = 0.02; g.add(pool);
  for (const [x, z] of [[0.38, 0.38], [-0.4, 0.34], [0.36, -0.4]]) g.add(tube([V3(x, 0.34, z), V3(x * 1.1, 0.14, z * 1.1), V3(x * 1.2, 0.02, z * 1.2)], 0.022, jellyM, 8));
  return { g, body, core };
}
/* HELL FAIRY (reference sheet HF-01): a starved, skinned thing on torn membrane wings. It never lands: it shrieks, drops on your face with its jaws open and gets away again. Nothing about it is round. */
const fairySkinM = makeSkin({ flesh: 0x5c1626, bone: 0x8c4a50, scale: 17, bias: 0.07, width: 0.035, glow: 0, rough: 0.27, bump: 0.8, raw: true }); fairySkinM.emissive = new THREE.Color(0x0c0204);
const fairyDarkM = makeSkin({ flesh: 0x26060f, bone: 0x4a1a24, scale: 22, bias: 0.1, width: 0.04, glow: 0, rough: 0.24, bump: 0.6, raw: true });
const fairyEyeM = oddM(0x8a8070, { roughness: 0.05, emissive: 0x141008 }), fairyPitM = oddM(0x080102, { roughness: 0.1 }), fairyMawM = oddM(0x3c0308, { roughness: 0.15, emissive: 0x1c0002 });
const fairyFangM = oddM(0x8c7648, { roughness: 0.28, emissive: 0x0a0702 }), fairyClawM = oddM(0x1c0e08, { roughness: 0.2 });
const fairyWingTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#6a2830'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) { x.fillStyle = ['rgba(30,4,12,.45)', 'rgba(150,60,66,.35)', 'rgba(90,10,26,.4)'][i % 3]; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1 + Math.random() * 7, Math.random() * 3, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(28,2,10,.85)'; for (let i = 0; i < 26; i++) { let px = Math.random() * w, py = Math.random() * h; x.lineWidth = 2.6; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 8; k++) { px += (Math.random() - 0.5) * 36; py += (Math.random() - 0.3) * 30; x.lineTo(px, py); } x.stroke(); }
  x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 34; i++) { const px = Math.random() * w, py = Math.random() * h, R = 3 + Math.random() * 13; x.beginPath(); for (let k = 0; k <= 8; k++) { const a = k / 8 * 6.283, q = R * (0.3 + Math.random()); x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q * 1.6); } x.fill(); }
});
const fairyWingM = new THREE.MeshStandardMaterial({ map: fairyWingTex, emissiveMap: fairyWingTex, emissive: 0x281014, roughness: 0.3, side: THREE.DoubleSide, alphaTest: 0.35, transparent: true, opacity: 0.86 });
function buildFairy() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const R = () => Math.random(), lump = (parent, rx, ry, rz, m, x, y, z, amp = 0.25) => { const s = blob(rx, ry, rz, m, { amp, freq: 3.6, ws: 18, hs: 14 }); s.position.set(x, y, z); s.castShadow = false; parent.add(s); return s; };
  const limb = (parent, pts, r0, r1, m = fairySkinM) => { const t = taperTube(pts, r0, r1, m, { seg: 14, rad: 7 }); t.castShadow = false; parent.add(t); return t; };
  const spine = (parent, p, d, len, r, m = fairyDarkM) => { const c = cone(r, len, m, 4); c.position.copy(p); c.quaternion.setFromUnitVectors(UP, d.normalize()); parent.add(c); };
  /* a hunched back, a ribcage showing through, a waist with nothing in it */
  limb(body, [V3(0, -0.2, -0.04), V3(0, -0.1, -0.09), V3(0, 0.05, -0.085), V3(0, 0.14, -0.01), V3(0, 0.155, 0.08)], 0.038, 0.028);
  lump(body, 0.082, 0.088, 0.075, fairySkinM, 0.006, 0.05, -0.02); lump(body, 0.055, 0.045, 0.05, fairyDarkM, -0.004, -0.175, -0.035); lump(body, 0.03, 0.08, 0.026, fairySkinM, 0, -0.08, -0.04);
  for (let i = 0; i < 5; i++) for (const s of [1, -1]) limb(body, [V3(s * 0.01, 0.11 - i * 0.033, -0.095), V3(s * (0.09 - i * 0.006), 0.09 - i * 0.036, -0.02), V3(s * 0.035, 0.05 - i * 0.036, 0.062)], 0.009, 0.004, fairyDarkM);
  for (let i = 0; i < 9; i++) { const y = 0.14 - i * 0.038, z = i < 2 ? -0.05 - i * 0.04 : -0.115 + Math.max(0, i - 5) * 0.012; spine(body, V3((R() - 0.5) * 0.012, y, z), V3((R() - 0.5) * 0.3, 0.45, -1), 0.035 + R() * 0.035, 0.009); }
  /* head thrust forward and low: a swollen lopsided cranium, eyes sunk under a heavy brow, a long split jaw hanging open */
  const head = new THREE.Group(); head.position.set(0, 0.165, 0.12); head.rotation.z = 0.2; body.add(head);
  lump(head, 0.066, 0.064, 0.085, fairySkinM, 0, 0.012, 0.01, 0.2); lump(head, 0.05, 0.052, 0.058, fairySkinM, -0.038, 0.056, -0.028, 0.34); lump(head, 0.028, 0.026, 0.03, fairyDarkM, 0.042, 0.066, -0.01, 0.4);
  lump(head, 0.036, 0.015, 0.03, fairySkinM, 0.03, 0.038, 0.076, 0.3); lump(head, 0.033, 0.013, 0.028, fairySkinM, -0.03, 0.046, 0.072, 0.3);
  lump(head, 0.02, 0.016, 0.012, fairyPitM, 0.032, 0.018, 0.081, 0.1); const eye = sphere(0.0125, fairyEyeM, 10, 8); eye.position.set(0.032, 0.017, 0.087); head.add(eye); const pu = sphere(0.0045, fairyPitM, 6, 5); pu.position.set(0.034, 0.015, 0.099); head.add(pu);
  lump(head, 0.017, 0.012, 0.01, fairyPitM, -0.031, 0.022, 0.079, 0.3);
  lump(head, 0.036, 0.024, 0.062, fairySkinM, 0.002, -0.008, 0.092, 0.22);                       // upper muzzle
  lump(head, 0.04, 0.03, 0.045, fairyMawM, 0, -0.046, 0.075, 0.15);                              // gullet
  const jaw = new THREE.Group(); jaw.position.set(0, -0.036, 0.022); jaw.rotation.x = 0.55; jaw.rotation.z = -0.12; head.add(jaw);
  limb(jaw, [V3(0.046, 0.008, 0), V3(0.03, -0.014, 0.075), V3(0.004, -0.018, 0.132)], 0.015, 0.008); limb(jaw, [V3(-0.046, 0.008, 0), V3(-0.033, -0.018, 0.07), V3(-0.004, -0.018, 0.126)], 0.015, 0.008);
  lump(jaw, 0.026, 0.008, 0.055, fairyMawM, 0, -0.014, 0.062, 0.2);
  for (const [parent, up] of [[head, true], [jaw, false]]) for (let i = 0; i < 13; i++) {
    const a = (i / 12 - 0.5) * 2, x = a * 0.033 + (R() - 0.5) * 0.008, z = (up ? 0.148 : 0.125) - Math.abs(a) * Math.abs(a) * 0.075, y = up ? -0.022 : -0.01, L = 0.011 + R() * R() * 0.042;
    spine(parent, V3(x, y, z), V3((R() - 0.5) * 0.5 + a * 0.2, up ? -1 : 1, (R() - 0.3) * 0.5), L, 0.0038, fairyFangM);
  }
  for (const [x, y, z, L, dx] of [[0.05, 0.06, -0.03, 0.09, 0.8], [-0.055, 0.085, -0.04, 0.055, -0.6], [-0.02, 0.1, -0.02, 0.035, -0.2], [0.066, 0.008, -0.02, 0.06, 1.4]]) spine(head, V3(x, y, z), V3(dx, 0.7, -0.8), L, 0.01);
  for (const [x, len] of [[0.014, 0.11], [-0.022, 0.075], [0.028, 0.05]]) limb(head, [V3(x, -0.045, 0.11), V3(x * 1.1, -0.045 - len * 0.6, 0.108), V3(x, -0.045 - len, 0.114)], 0.0022, 0.0012, oddSlimeM);
  /* arms far too long, fingers like hooks; the two do not match */
  const hand = (parent, wr, s, n, k) => { for (let i = 0; i < n; i++) { const f = i - (n - 1) / 2, mid = wr.clone().add(V3(s * f * 0.026, -0.035 * k, 0.038 + (i % 2) * 0.008)), tip = mid.clone().add(V3(s * f * 0.012, -0.05 * k, 0.012)); limb(parent, [wr, mid, tip], 0.0085, 0.0035); parent.add(claw(tip, V3(s * f * 0.1, -0.7, 0.6), 0.07 * k, 0.0062, V3(0, 0, -1), fairyClawM)); } };
  const arms = [[1, 1.12, 4], [-1, 0.94, 3]].map(([s, k, n]) => {
    const a = new THREE.Group(); a.position.set(s * 0.062, 0.1, -0.015); body.add(a);
    const el = V3(s * 0.14 * k, -0.04, -0.075), wr = V3(s * 0.125 * k, -0.2 * k, 0.1);
    limb(a, [V3(0, 0, 0), el.clone().multiplyScalar(0.5).add(V3(s * 0.014, 0.014, 0)), el], 0.03, 0.013); limb(a, [el, el.clone().lerp(wr, 0.45).add(V3(0, -0.02, 0)), wr], 0.019, 0.008);
    lump(a, 0.019, 0.019, 0.019, fairyDarkM, el.x, el.y, el.z, 0.45); spine(a, el, V3(s * 0.4, 0.3, -1), 0.045, 0.008);
    hand(a, wr, s, n, k); return { a, s };
  });
  /* thin legs folded the wrong way, talons dangling */
  const legs = [1, -1].map(s => {
    const l = new THREE.Group(); l.position.set(s * 0.038, -0.18, -0.035); body.add(l);
    const kn = V3(s * 0.082, -0.05, 0.085), hk = V3(s * 0.07, -0.17, -0.055), ft = V3(s * 0.082, -0.27, 0.0);
    limb(l, [V3(0, 0, 0), kn], 0.03, 0.012); limb(l, [kn, hk], 0.016, 0.008); limb(l, [hk, ft], 0.009, 0.006);
    lump(l, 0.015, 0.015, 0.015, fairyDarkM, kn.x, kn.y, kn.z, 0.45);
    for (let i = 0; i < 3; i++) { const tip = ft.clone().add(V3(s * (i - 1) * 0.028, -0.035, 0.035)); limb(l, [ft, tip], 0.007, 0.003); l.add(claw(tip, V3(0, -0.8, 0.5), 0.045, 0.0048, V3(0, 0, -1), fairyClawM)); }
    return l;
  });
  /* wings: an arm bone and three fingers, the membrane slung between them, ragged and holed */
  const wings = [];
  const wing = (s, k, sc, root) => {
    const piv = new THREE.Group(); piv.position.copy(root); body.add(piv);
    const P = (x, y, z = 0) => V3(s * x * sc, y * sc, z * sc);
    const o0 = P(0, 0), wr = k ? P(0.2, 0.01, -0.06) : P(0.24, 0.24, -0.07), tips = k ? [P(0.42, -0.05, -0.1), P(0.34, -0.2, -0.09), P(0.18, -0.27, -0.06)] : [P(0.64, 0.33, -0.15), P(0.56, 0.08, -0.12), P(0.36, -0.08, -0.09)], back = P(0.015, -0.11, -0.02);
    limb(piv, [o0, o0.clone().lerp(wr, 0.55).add(P(0, 0.035)), wr], 0.017 * sc, 0.01);
    for (const t of tips) { limb(piv, [wr, wr.clone().lerp(t, 0.5).add(P(0.01, 0.03)), t], 0.0085, 0.0022); piv.add(claw(t, t.clone().sub(wr).normalize(), 0.035, 0.0045, V3(0, -1, 0), fairyClawM)); }
    piv.add(claw(wr, P(0.3, 1, 0.3).normalize(), 0.06, 0.008, V3(0, 0, 1), fairyClawM));
    const pos = [], uv = [], idx = [], N = 8, M = 7;
    [[[wr, tips[0]], [wr, tips[1]]], [[wr, tips[1]], [wr, tips[2]]], [[wr, tips[2]], [o0, back]], [[o0, wr], [o0, o0]]].forEach((st, si) => {
      const base = pos.length / 3;
      for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
        const u = i / N, v = j / M, a = st[0][0].clone().lerp(st[0][1], v), b = st[1][0].clone().lerp(st[1][1], v), p = a.lerp(b, u), bulge = Math.sin(u * Math.PI);
        if (si < 3) p.lerp(wr, bulge * v * v * (0.22 + (j === M ? (i % 2 ? 0.26 : R() * 0.1) : 0)));
        p.z += Math.sin(i * 2.3 + j * 1.9 + si) * 0.009 - bulge * 0.02;
        pos.push(p.x, p.y, p.z); uv.push((si + u) / 4, v);
      }
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = base + j * (N + 1) + i; idx.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const mem = mesh(geo, fairyWingM, false); mem.renderOrder = 2; piv.add(mem); wings.push({ piv, s, k });
  };
  for (const s of [1, -1]) { wing(s, 0, s > 0 ? 1 : 0.84, V3(s * 0.035, 0.09, -0.085)); wing(s, 1, s > 0 ? 0.92 : 1, V3(s * 0.03, 0.0, -0.09)); }
  return { g, body, head, jaw, arms, legs, wings };
}
/* ---------- muse sheets, batch 1 : MAW, NURSE, CARRION BIRD, BONE STALKER, BLISTER, FLESH TURRET ----------
   Wet, lopsided and rough; limbs are single tapered curves so that no joint shows. */
const hideM = (flesh, bone, o = {}) => { const m = makeSkin({ flesh, bone, scale: 12, bias: 0.06, width: 0.04, glow: 0, rough: 0.34, bump: 0.95, raw: true, ...o }); m.emissive = new THREE.Color(flesh).multiplyScalar(0.12); return m; };
const mawFleshM = hideM(0x3e2018, 0x6e4636, { scale: 16 }), mawGumM = hideM(0x5a0e14, 0x8a2a30, { scale: 10, rough: 0.14 }), throatM = oddM(0x0a0102, { roughness: 0.2 });
const nurseSkinM = hideM(0x3c342a, 0x5a5040, { scale: 18, rough: 0.42 }), nurseRagM = hideM(0x36302a, 0x625844, { scale: 24, rough: 0.5, width: 0.022 }); nurseRagM.side = THREE.DoubleSide;
const needleM = oddM(0xb8bcc0, { roughness: 0.2, metalness: 0.9, emissive: 0x141618 }), syringeM = oddM(0x9aa89a, { roughness: 0.05, transparent: true, opacity: 0.55, emissive: 0x2a3a14 });
const birdMeatM = hideM(0x5c080c, 0x9a2c22, { scale: 14, rough: 0.22 }), birdBoneM = hideM(0x8a7250, 0xc2ac84, { scale: 20, rough: 0.45 });
const birdWingM = fairyWingM.clone(); birdWingM.color.setRGB(0.55, 0.42, 0.4); birdWingM.emissive.set(0x14080a); birdWingM.opacity = 0.93;
const stalkHideM = hideM(0x34200f, 0x6a4a2a, { scale: 15 }), ribM = hideM(0x9a8050, 0xcdb684, { scale: 22, rough: 0.4 });
const blistHideM = hideM(0x3a2c14, 0x6a5626, { scale: 8, width: 0.055 }), pusM = oddM(0xb0a83c, { roughness: 0.05, transparent: true, opacity: 0.72, emissive: 0x3c3606, emissiveIntensity: 0.9 });
const turHideM = hideM(0x2a170e, 0x5c3a24, { scale: 11, width: 0.055 }), sacM = oddM(0x8c9c24, { roughness: 0.05, transparent: true, opacity: 0.8, emissive: 0x344006 });
const turSpitM = new THREE.MeshBasicMaterial({ toneMapped: false }); turSpitM.color.setRGB(1.6, 2.4, 0.25);
const hash = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
function taper(pts, r0, r1, mat, sg = 18, rs = 8, knot = 0.12) {   // a smooth limb that thins toward its end
  const curve = new THREE.CatmullRomCurve3(pts), geo = new THREE.TubeGeometry(curve, sg, 1, rs, false), pa = geo.attributes.position, c = V3(), v = V3();
  for (let i = 0; i <= sg; i++) { curve.getPointAt(i / sg, c); const r = lerp(r0, r1, i / sg) * (1 + knot * Math.sin(i * 1.7) * Math.sin(i * 0.63 + 1)); for (let j = 0; j <= rs; j++) { const n = i * (rs + 1) + j; v.fromBufferAttribute(pa, n).sub(c).multiplyScalar(r).add(c); pa.setXYZ(n, v.x, v.y, v.z); } }
  geo.computeVertexNormals(); const m = mesh(geo, mat, false); return m;
}
function lump(p, rx, ry, rz, m, x, y, z, amp = 0.2) { const s = blob(rx, ry, rz, m, { amp, freq: 3.4, ws: 22, hs: 16 }); s.position.set(x, y, z); s.castShadow = false; p.add(s); return s; }
function thorn(p, at, dir, h, r, m) { const c = mesh(new THREE.ConeGeometry(r, h, 5), m, false); c.geometry.translate(0, h / 2, 0); c.position.copy(at); c.quaternion.setFromUnitVectors(UP, dir.clone().normalize()); p.add(c); return c; }
function warts(p, n, cx, cy, cz, rx, ry, rz, r0, r1, m, seed = 1, keep) {   // boils scattered over an ellipsoid
  const out = [];
  for (let i = 0; i < n; i++) { const y = hash(i + seed) * 2 - 1, a = i * 2.4 + seed, q = Math.sqrt(1 - y * y), d = V3(Math.cos(a) * q, y, Math.sin(a) * q); if (keep && !keep(d)) continue;
    const r = lerp(r0, r1, hash(i * 3 + seed) ** 2), s = sphere(r, m, 9, 7); s.position.set(cx + d.x * rx, cy + d.y * ry, cz + d.z * rz); s.scale.set(1, 0.85, 1); p.add(s); out.push(s); }
  return out;
}

/* MAW : a mouth grown through the hull plating. It cannot move; it waits, then lunges a short way out. */
function buildMaw() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const root = new THREE.Group(); g.add(root);
  for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283, q = 0.62 + hash(i) * 0.28; root.add(taper([V3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.1), V3(Math.cos(a) * q * 0.75, Math.sin(a) * q * 0.75, 0.07), V3(Math.cos(a + 0.2) * q, Math.sin(a + 0.2) * q, 0.0)], 0.1, 0.012, mawFleshM, 10, 6, 0.25)); }
  const throat = sphere(0.27, throatM, 18, 12); throat.scale.set(1, 1, 0.45); throat.position.z = 0.09; body.add(throat);
  const jaws = [];
  for (const u of [1, -1]) {   // upper and lower half of the ring
    const j = new THREE.Group(); body.add(j); jaws.push({ j, u });
    for (let i = 0; i < 7; i++) { const a = (i + 0.5) / 7 * Math.PI, x = Math.cos(a) * 0.37, y = Math.sin(a) * 0.37 * u; lump(j, 0.14, 0.13, 0.16 + hash(i + u) * 0.07, mawFleshM, x, y, 0.16, 0.24); lump(j, 0.075, 0.07, 0.08, mawGumM, x * 0.76, y * 0.76, 0.27 + hash(i * 5) * 0.04, 0.2);
      thorn(j, V3(x * 0.74, y * 0.74, 0.29), V3(-x, -y * 1.1, 0.34 + hash(i) * 0.3), 0.15 + hash(i * 7 + u) * 0.13, 0.026, fairyFangM);
      thorn(j, V3(x * 0.6, y * 0.6, 0.17), V3(-x, -y, 0.2), 0.08 + hash(i * 9) * 0.07, 0.016, fairyFangM); }
  }
  warts(root, 40, 0, 0, 0.06, 0.55, 0.55, 0.16, 0.016, 0.05, mawFleshM, 3, d => d.z > -0.1 && Math.hypot(d.x, d.y) > 0.75);
  for (let i = 0; i < 34; i++) { const a = i * 2.4, q = 0.46 + hash(i) * 0.14, at = V3(Math.cos(a) * q, Math.sin(a) * q, 0.12); root.add(taper([at, V3(at.x * 1.18, at.y * 1.18 - 0.03, 0.2), V3(at.x * 1.26, at.y * 1.26 - 0.1, 0.19)], 0.006, 0.001, fairyClawM, 5, 4, 0)); }
  const tongue = new THREE.Group(); body.add(tongue); tongue.add(taper([V3(0, -0.12, 0.08), V3(0.03, -0.17, 0.26), V3(-0.02, -0.25, 0.42), V3(0.05, -0.36, 0.47)], 0.085, 0.022, mawGumM, 16, 9, 0.18));
  for (const x of [-0.12, 0.15]) body.add(taper([V3(x, -0.3, 0.3), V3(x * 1.05, -0.45, 0.31), V3(x, -0.62 - hash(x * 9) * 0.1, 0.27)], 0.008, 0.002, oddSlimeM, 8, 5, 0.3));
  return { g, body, jaws, tongue };
}
/* NURSE : a stooped, faceless figure hung with its own skin, a syringe grown into each arm. */
function buildNurse() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const legs = [];
  for (const s of [-1, 1]) { const hip = new THREE.Group(); hip.position.set(s * 0.11, 0.86, 0); hip.add(taper([V3(0, 0, 0), V3(s * 0.04, -0.3, 0.07), V3(s * 0.02, -0.55, -0.02), V3(s * 0.05, -0.8, 0.0), V3(s * 0.05, -0.86, 0.14)], 0.085, 0.022, nurseSkinM, 22, 8, 0.2)); body.add(hip); legs.push({ hip, s }); }
  const trunk = new THREE.Group(); trunk.position.y = 0.86; body.add(trunk);
  trunk.add(taper([V3(0, -0.02, 0), V3(0.02, 0.24, -0.06), V3(0, 0.48, 0.0), V3(-0.02, 0.6, 0.14)], 0.13, 0.075, nurseSkinM, 18, 10, 0.3));
  lump(trunk, 0.19, 0.15, 0.13, nurseSkinM, 0, 0.45, -0.01, 0.22);
  for (let i = 0; i < 9; i++) thorn(trunk, V3(0, 0.08 + i * 0.056, -0.1 - Math.sin(i / 8 * 3.14) * 0.06), V3(0, 0.3, -1), 0.05, 0.022, nurseSkinM);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) trunk.add(taper([V3(s * 0.02, 0.5 - i * 0.075, -0.1), V3(s * 0.17, 0.46 - i * 0.08, 0.02), V3(s * 0.04, 0.4 - i * 0.08, 0.12)], 0.017, 0.008, nurseRagM, 10, 5, 0));
  const skirt = (y, r0, r1, h, seed, parent) => { const geo = new THREE.CylinderGeometry(r0, r1, h, 26, 5, true), pa = geo.attributes.position, v = V3();   // ragged, torn drapes
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); const a = Math.atan2(v.z, v.x), low = 0.5 - v.y / h, fold = 1 + 0.2 * Math.sin(a * 7 + seed) * low + 0.1 * Math.sin(a * 13 + v.y * 20); v.x *= fold; v.z *= fold * 0.72; if (v.y < -h / 2 + 0.001) v.y -= hash(Math.round(a * 9) + seed) * 0.34; else if (hash(i + seed) < 0.12) v.y -= 0.05; pa.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals(); const m = mesh(geo, nurseRagM, false); m.position.y = y; parent.add(m); return m; };
  skirt(0.72, 0.15, 0.25, 0.5, 2, body); skirt(0.24, 0.17, 0.23, 0.36, 9, trunk);
  const head = new THREE.Group(); head.position.set(-0.02, 0.66, 0.2); trunk.add(head);
  lump(head, 0.095, 0.13, 0.11, nurseSkinM, 0, 0.01, 0, 0.3); lump(head, 0.06, 0.09, 0.05, nurseSkinM, 0.02, -0.06, 0.07, 0.35);   // the face has slid down
  for (const [x, y, r] of [[-0.035, 0.015, 0.02], [0.042, -0.012, 0.012]]) { const h = sphere(r, fairyPitM, 8, 6); h.position.set(x, y, 0.098); head.add(h); }
  for (let i = 0; i < 16; i++) { const a = i * 2.4, x = Math.cos(a) * 0.08, z = Math.sin(a) * 0.07 - 0.03; head.add(taper([V3(x, 0.1, z), V3(x * 1.5, 0.0, z * 1.4), V3(x * 1.6, -0.14 - hash(i) * 0.16, z * 1.5)], 0.008, 0.002, nurseRagM, 8, 4, 0)); }
  const arms = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Group(); a.position.set(s * 0.18, 0.5, 0.02); trunk.add(a); arms.push({ a, s });
    a.add(taper([V3(0, 0, 0), V3(s * 0.08, -0.24, -0.02), V3(s * 0.07, -0.46, 0.08), V3(s * 0.06, -0.6, 0.24)], 0.06, 0.028, nurseSkinM, 18, 8, 0.25));
    const sy = new THREE.Group(); sy.position.set(s * 0.06, -0.6, 0.24); sy.rotation.x = 2.05; a.add(sy);
    const barrel = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), syringeM, false); barrel.position.y = 0.1; sy.add(barrel);
    for (const y of [-0.015, 0.215]) { const c = mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.028, 10), needleM, false); c.position.y = y; sy.add(c); }
    const nd = mesh(new THREE.CylinderGeometry(0.001, 0.011, 0.46, 6), needleM, false); nd.position.y = 0.46; sy.add(nd);
    for (let i = 0; i < 3; i++) sy.add(taper([V3(Math.cos(i * 2.1) * 0.05, -0.06, Math.sin(i * 2.1) * 0.05), V3(Math.cos(i * 2.1 + 1) * 0.045, 0.06, Math.sin(i * 2.1 + 1) * 0.045), V3(Math.cos(i * 2.1 + 2) * 0.04, 0.16, Math.sin(i * 2.1 + 2) * 0.04)], 0.014, 0.004, nurseSkinM, 10, 5, 0));
  }
  return { g, body, trunk, head, arms, legs };
}
/* CARRION BIRD : skinned, big, hooked bone beak, torn wings on bare finger bones. */
function buildBird() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  lump(body, 0.2, 0.22, 0.34, birdMeatM, 0, 0, 0, 0.24);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) body.add(taper([V3(s * 0.05, 0.19, 0.18 - i * 0.09), V3(s * 0.25, 0.02, 0.17 - i * 0.095), V3(s * 0.08, -0.2, 0.15 - i * 0.09)], 0.022, 0.008, birdBoneM, 10, 5, 0));
  for (let i = 0; i < 8; i++) thorn(body, V3(0, 0.2 - i * 0.008, 0.24 - i * 0.075), V3(0, 1, -0.5), 0.07, 0.024, birdBoneM);
  const neck = new THREE.Group(); neck.position.set(0, 0.08, 0.3); body.add(neck);
  neck.add(taper([V3(0, 0, 0), V3(0, 0.17, 0.12), V3(0, 0.19, 0.27), V3(0, 0.13, 0.36)], 0.085, 0.05, birdMeatM, 16, 8, 0.35));
  const head = new THREE.Group(); head.position.set(0, 0.14, 0.39); neck.add(head);
  lump(head, 0.07, 0.075, 0.11, birdBoneM, 0, 0, 0, 0.18);
  head.add(taper([V3(0, 0.02, 0.07), V3(0, 0.015, 0.2), V3(0, -0.02, 0.29), V3(0, -0.11, 0.3)], 0.045, 0.004, birdBoneM, 14, 7, 0));
  const jaw = new THREE.Group(); jaw.position.set(0, -0.04, 0.03); head.add(jaw); jaw.add(taper([V3(0, 0, 0), V3(0, -0.03, 0.12), V3(0, -0.035, 0.23)], 0.028, 0.004, birdBoneM, 10, 6, 0));
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) thorn(jaw, V3(s * 0.018, 0.008, 0.06 + i * 0.038), V3(s * 0.2, 1, 0.1), 0.032, 0.007, fairyFangM);
  for (const s of [-1, 1]) { const e = sphere(0.022, crabEyeM, 8, 6); e.position.set(s * 0.058, 0.02, 0.045); head.add(e); }
  const wings = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(s * 0.14, 0.1, 0.06); body.add(piv); wings.push({ piv, s });
    const el = V3(s * 0.45, 0.22, 0.02), wr = V3(s * 0.78, 0.17, 0.1), tips = [V3(s * 1.3, 0.02, -0.02), V3(s * 1.1, -0.1, -0.34), V3(s * 0.76, -0.16, -0.5), V3(s * 0.4, -0.14, -0.5)];
    piv.add(taper([V3(0, 0, 0), el, wr], 0.07, 0.03, birdMeatM, 16, 8, 0.3));
    for (const t of tips) piv.add(taper([wr, V3((wr.x + t.x) / 2, (wr.y + t.y) / 2 + 0.08, (wr.z + t.z) / 2), t], 0.025, 0.004, birdBoneM, 10, 5, 0));
    thorn(piv, wr, V3(s * 0.3, 0.4, 1), 0.16, 0.028, fairyClawM);
    const P = [wr, tips[0], tips[1], tips[2], tips[3], V3(s * 0.05, -0.1, -0.3), V3(0, 0, -0.02), el], pos = [], uv = [], tri = (a, b, c) => { for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); uv.push(Math.abs(v.x) / 1.3, 0.5 + v.z / 0.7); } };
    const hub = V3(s * 0.45, 0.07, -0.14);
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], scal = i >= 1 && i <= 4, mid = a.clone().lerp(b, 0.5); if (scal) mid.lerp(hub, 0.24); tri(hub, a, mid); tri(hub, mid, b); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const mem = mesh(geo, birdWingM, false); mem.renderOrder = 2; piv.add(mem);
  }
  const legs = [];
  for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.set(s * 0.1, -0.16, -0.08); body.add(l); legs.push(l); l.add(taper([V3(0, 0, 0), V3(s * 0.04, -0.16, 0.06), V3(s * 0.05, -0.33, 0.0)], 0.05, 0.018, birdMeatM, 10, 6, 0.3));
    for (const [x, z] of [[0, 0.13], [-0.08, 0.08], [0.08, 0.08], [0, -0.09]]) l.add(taper([V3(s * 0.05, -0.33, 0), V3(s * 0.05 + x * 0.6, -0.36, z * 0.6), V3(s * 0.05 + x, -0.44, z)], 0.018, 0.002, fairyClawM, 7, 5, 0)); }
  body.add(taper([V3(0, -0.02, -0.28), V3(0.02, -0.08, -0.5), V3(-0.04, -0.18, -0.7), V3(0.02, -0.3, -0.82)], 0.07, 0.006, birdMeatM, 16, 7, 0.4));
  return { g, body, neck, head, jaw, wings, legs };
}
/* BONE STALKER : a lean four-legged runner whose ribs have opened outward. */
function buildStalker() {
  const g = new THREE.Group(), body = new THREE.Group(); body.position.y = 0.6; g.add(body);
  body.add(taper([V3(0, 0.02, -0.46), V3(0, 0.14, -0.2), V3(0, 0.12, 0.12), V3(0, 0.1, 0.36), V3(0, 0.16, 0.52)], 0.09, 0.075, stalkHideM, 26, 9, 0.35));
  lump(body, 0.13, 0.12, 0.2, stalkHideM, 0, -0.02, 0.14, 0.35); lump(body, 0.12, 0.11, 0.13, stalkHideM, 0, 0.0, -0.36, 0.3); lump(body, 0.075, 0.07, 0.14, mawGumM, 0.01, -0.09, -0.04, 0.4);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { const z = 0.3 - i * 0.085, k = 1 - Math.abs(i - 2.5) * 0.09, o = 0.85 + hash(i + s) * 0.3; body.add(taper([V3(s * 0.04, 0.14, z), V3(s * 0.25 * k * o, 0.24 * k, z - 0.02), V3(s * 0.32 * k * o, 0.02, z - 0.05), V3(s * 0.22 * k * o, -0.18 * k, z - 0.02)], 0.022, 0.006, ribM, 16, 6, 0)); }
  for (let i = 0; i < 11; i++) thorn(body, V3(0, 0.2 - Math.abs(i - 4) * 0.008, 0.42 - i * 0.082), V3(0, 1, -0.6), 0.1 + hash(i) * 0.07, 0.028, ribM);
  const head = new THREE.Group(); head.position.set(0, 0.14, 0.62); body.add(head);
  lump(head, 0.11, 0.09, 0.13, ribM, 0, 0.02, 0, 0.16); head.add(taper([V3(0, 0.03, 0.08), V3(0, 0.0, 0.22), V3(0, -0.04, 0.33)], 0.065, 0.025, ribM, 12, 8, 0));
  for (const s of [-1, 1]) { const pit = sphere(0.032, fairyPitM, 9, 7); pit.position.set(s * 0.07, 0.045, 0.085); head.add(pit); const e = sphere(0.011, crabEyeM, 6, 5); e.position.set(s * 0.075, 0.045, 0.11); head.add(e); thorn(head, V3(s * 0.07, 0.08, -0.03), V3(s * 0.5, 0.6, -1), 0.19, 0.03, ribM); }
  const jaw = new THREE.Group(); jaw.position.set(0, -0.05, 0.02); head.add(jaw); jaw.add(taper([V3(0, 0, 0), V3(0, -0.035, 0.14), V3(0, -0.035, 0.3)], 0.045, 0.012, stalkHideM, 10, 7, 0.1));
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const z = 0.1 + i * 0.038, w = 0.048 - i * 0.005; thorn(head, V3(s * w, -0.035, z), V3(s * 0.15, -1, 0.1), 0.05 + (i === 4 ? 0.03 : 0), 0.009, fairyFangM); thorn(jaw, V3(s * w * 0.8, -0.012, z), V3(s * 0.1, 1, 0), 0.04, 0.008, fairyFangM); }
  const legs = [];
  for (const [s, front] of [[-1, 1], [1, 1], [-1, 0], [1, 0]]) {
    const l = new THREE.Group(); l.position.set(s * 0.13, front ? 0.04 : 0.0, front ? 0.27 : -0.37); body.add(l); legs.push({ l, s, front });
    l.add(taper(front ? [V3(0, 0, 0), V3(s * 0.14, -0.14, -0.05), V3(s * 0.15, -0.36, 0.04), V3(s * 0.15, -0.6, 0.1), V3(s * 0.15, -0.62, 0.2)] : [V3(0, 0, 0), V3(s * 0.15, -0.12, 0.14), V3(s * 0.16, -0.34, -0.14), V3(s * 0.16, -0.56, -0.04), V3(s * 0.16, -0.6, 0.08)], 0.075, 0.018, stalkHideM, 24, 7, 0.28));
    for (const x of [-0.05, 0, 0.05]) l.add(taper([V3(s * (front ? 0.15 : 0.16), front ? -0.6 : -0.58, front ? 0.14 : 0.03), V3(s * 0.155 + x, front ? -0.6 : -0.58, front ? 0.26 : 0.15), V3(s * 0.155 + x * 1.3, front ? -0.67 : -0.65, front ? 0.29 : 0.18)], 0.018, 0.002, fairyClawM, 7, 5, 0));
  }
  body.add(taper([V3(0, 0.02, -0.45), V3(0.02, 0.08, -0.68), V3(-0.05, 0.05, -0.88), V3(0.04, -0.06, -1.02)], 0.055, 0.005, stalkHideM, 20, 6, 0.4));
  return { g, body, head, jaw, legs };
}
/* BLISTER : a slow heap of boils. It bursts when it dies and takes whoever is near with it. */
function buildBlister() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  lump(body, 0.55, 0.45, 0.6, blistHideM, 0, 0.45, 0, 0.2); lump(body, 0.42, 0.38, 0.4, blistHideM, 0.08, 0.72, -0.16, 0.26); lump(body, 0.36, 0.26, 0.34, blistHideM, -0.12, 0.38, 0.38, 0.22);
  const head = new THREE.Group(); head.position.set(-0.08, 0.42, 0.66); body.add(head);
  lump(head, 0.24, 0.17, 0.17, blistHideM, 0, 0.03, 0, 0.18); const mouth = sphere(0.14, throatM, 12, 8); mouth.scale.set(1.25, 0.34, 0.6); mouth.position.set(0, -0.06, 0.12); head.add(mouth);
  for (let i = 0; i < 9; i++) thorn(head, V3((i - 4) * 0.032, -0.025, 0.2 - Math.abs(i - 4) * 0.012), V3(0, -1, 0.1), 0.035 + hash(i) * 0.03, 0.009, fairyFangM);
  for (const [x, r] of [[-0.11, 0.022], [0.13, 0.014]]) { const e = sphere(r, fairyPitM, 8, 6); e.position.set(x, 0.09, 0.14); head.add(e); }
  const boils = [...warts(body, 34, 0.02, 0.68, -0.08, 0.5, 0.43, 0.5, 0.045, 0.17, pusM, 5, d => d.y > -0.25), ...warts(body, 40, 0, 0.45, 0, 0.56, 0.46, 0.62, 0.02, 0.07, blistHideM, 11, d => d.y > -0.5)];
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + 0.3; body.add(taper([V3(Math.cos(a) * 0.35, 0.3, Math.sin(a) * 0.38), V3(Math.cos(a) * 0.6, 0.12, Math.sin(a) * 0.62), V3(Math.cos(a) * 0.74, 0.02, Math.sin(a) * 0.76)], 0.15, 0.04, blistHideM, 10, 8, 0.3)); }
  for (const x of [-0.14, 0.06]) head.add(taper([V3(x, -0.08, 0.18), V3(x, -0.2, 0.19), V3(x * 1.1, -0.36, 0.17)], 0.01, 0.003, oddSlimeM, 8, 5, 0.3));
  return { g, body, head, boils };
}
/* FLESH TURRET : rooted to the deck, a gun barrel grown out of a mound of muscle, lobbing acid. */
function buildTurret() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, q = 0.62 + hash(i) * 0.22; body.add(taper([V3(Math.cos(a) * 0.16, 0.5, Math.sin(a) * 0.16), V3(Math.cos(a + 0.2) * 0.36, 0.2, Math.sin(a + 0.2) * 0.36), V3(Math.cos(a) * q, 0.02, Math.sin(a) * q)], 0.13, 0.015, turHideM, 14, 7, 0.3)); }
  lump(body, 0.36, 0.34, 0.34, turHideM, 0, 0.34, 0, 0.24); lump(body, 0.25, 0.3, 0.25, turHideM, -0.04, 0.68, -0.04, 0.3);
  const sacs = [[0.28, 0.42, 0.18, 0.14], [-0.3, 0.55, -0.08, 0.11], [0.1, 0.7, -0.25, 0.09]].map(([x, y, z, r]) => { const s = sphere(r, sacM, 16, 12); s.position.set(x, y, z); body.add(s); const c = sphere(r * 0.4, blistHideM, 8, 6); c.position.set(x * 0.95, y - r * 0.2, z * 0.95); body.add(c); return s; });
  warts(body, 44, 0, 0.45, 0, 0.34, 0.42, 0.33, 0.015, 0.055, turHideM, 17, d => d.y > -0.4);
  for (let i = 0; i < 9; i++) thorn(body, V3((hash(i) - 0.5) * 0.3, 0.7 + hash(i * 3) * 0.18, -0.12 - hash(i * 5) * 0.14), V3(hash(i * 7) - 0.5, 1, -0.8), 0.16, 0.035, ribM);
  const gun = new THREE.Group(); gun.position.set(0, 0.86, 0); body.add(gun);
  lump(gun, 0.17, 0.16, 0.2, turHideM, 0, 0, 0, 0.3);
  gun.add(taper([V3(0, 0, 0.08), V3(0.015, 0.03, 0.3), V3(0, 0.035, 0.52), V3(0, 0.045, 0.7)], 0.13, 0.085, turHideM, 20, 10, 0.3));
  for (const [z, r] of [[0.34, 0.118], [0.52, 0.104]]) { const ring = mesh(new THREE.TorusGeometry(r, 0.02, 7, 18), needleM, false); ring.material = fairyClawM; ring.position.set(0, 0.033, z); gun.add(ring); }
  const lip = mesh(new THREE.TorusGeometry(0.082, 0.034, 7, 11), turHideM, false); lip.position.set(0, 0.045, 0.71); gun.add(lip);
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; thorn(gun, V3(Math.cos(a) * 0.085, 0.045 + Math.sin(a) * 0.085, 0.71), V3(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 1), 0.05 + hash(i * 3) * 0.08, 0.026, turHideM); }
  gun.add(taper([V3(0.01, -0.03, 0.73), V3(0.015, -0.16, 0.75), V3(0.01, -0.3, 0.74)], 0.012, 0.003, oddSlimeM, 8, 5, 0.3));
  const bore = sphere(0.066, throatM, 12, 8); bore.position.set(0, 0.045, 0.71); bore.scale.z = 0.5; gun.add(bore);
  for (const s of [-1, 1]) gun.add(taper([V3(s * 0.24, -0.4, 0.05), V3(s * 0.2, -0.14, 0.14), V3(s * 0.09, 0.0, 0.3)], 0.05, 0.02, turHideM, 12, 6, 0.3));
  return { g, body, gun, sacs };
}
const fwd = (o, d, y) => V3(o.pos.x + Math.sin(o.yaw) * d, y, o.pos.z + Math.cos(o.yaw) * d);
/* per kind: body = hit sphere, weak = weak point, think = movement and attack (sets ctx.vx / vz), pose = animation */
const BATCH1 = {
  maw: { build: buildMaw, hp: 70, score: 170, col: 0xb03040, still: 'wall', rad: 0,
    body: o => ({ c: fwd(o, 0.25, 1.25), r: 0.55 }), weak: o => ({ c: fwd(o, 0.3, 1.25), r: 0.22, dmg: 34 }),
    think(o, c) { if (o.st === 'bite') { o.t -= c.dt; if (o.t < 0.25 && !o.struck) { o.struck = true; if (c.dist < 2.3 && c.los) { hurtPlayer(12, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.3); } sfx.bite(); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.3; } } else if (c.los && c.dist < 2.2 && o.cd <= 0) { o.st = 'bite'; o.t = 0.55; o.struck = false; sfx.squeak(0.3); } },
    pose(o, c) { const k = o.st === 'bite' ? 1 - o.t / 0.55 : 0, open = k ? (k < 0.55 ? k / 0.55 : Math.max(0, 1 - (k - 0.55) * 5)) : 0.22 + Math.sin(o.ph * 1.7) * 0.1, out = k > 0.45 ? Math.sin((k - 0.45) / 0.55 * Math.PI) * 0.55 : 0;
      o.g.position.set(o.pos.x, 1.25, o.pos.z); o.body.position.z = out; o.body.scale.setScalar(1 + Math.sin(o.ph * 1.7) * 0.03 + o.flash * 0.06); for (const j of o.jaws) { j.j.rotation.x = -j.u * open * 0.55; j.j.position.y = j.u * open * 0.1; } o.tongue.rotation.x = Math.sin(o.ph * 3.1) * 0.12; o.tongue.rotation.y = Math.sin(o.ph * 2.3) * 0.2; o.tongue.position.z = open * 0.1; } },
  nurse: { build: buildNurse, hp: 85, score: 200, col: 0xc8b890, rad: 0.36,
    body: o => ({ c: V3(o.pos.x, 1.05, o.pos.z), r: 0.42 }), weak: o => ({ c: fwd(o, 0.26, 1.52), r: 0.17, dmg: 34 }),
    think(o, c) { if (o.st === 'stab') { o.t -= c.dt; if (o.t < 0.2 && !o.struck) { o.struck = true; if (c.dist < 2.0) { hurtPlayer(13, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.3); } sfx.bite(); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.4; } }
      else if (c.dist < 1.7 && o.cd <= 0) { o.st = 'stab'; o.t = 0.75; o.struck = false; sfx.squeak(0.4); } else if (c.dist > 1.3) { const lurch = 0.55 + Math.max(0, Math.sin(o.ph * 5.2)); c.vx = c.tx * 1.9 * lurch; c.vz = c.tz * 1.9 * lurch; } },
    pose(o, c) { const k = o.st === 'stab' ? 1 - o.t / 0.75 : 0, lift = k ? (k < 0.7 ? k / 0.7 : Math.max(0, 1 - (k - 0.7) * 6)) : 0, hit = k > 0.7 ? Math.sin(Math.min(1, (k - 0.7) / 0.3) * Math.PI) : 0, s = Math.sin(o.ph * 5.2);
      o.g.position.copy(o.pos); o.body.position.y = Math.abs(s) * 0.03 * c.mv; o.body.rotation.z = s * 0.045 * c.mv; o.trunk.rotation.x = 0.22 - lift * 0.3 + hit * 0.35; o.head.rotation.z = 0.35 + Math.sin(o.ph * 0.9) * 0.2 + (Math.sin(o.ph * 13) > 0.96 ? 0.3 : 0); o.head.rotation.x = Math.sin(o.ph * 1.4) * 0.12;
      for (const a of o.arms) a.a.rotation.x = -lift * 1.7 - hit * 1.2 + Math.sin(o.ph * 2.6 + a.s) * 0.08; for (const l of o.legs) l.hip.rotation.x = Math.sin(o.ph * 5.2 + (l.s > 0 ? 0 : Math.PI)) * 0.42 * c.mv; } },
  bird: { build: buildBird, hp: 55, score: 210, col: 0xc02a20, rad: 0.45, high: 2.35,
    body: o => ({ c: V3(o.pos.x, o.h, o.pos.z), r: 0.45 }), weak: o => ({ c: fwd(o, 0.68, o.h + 0.2), r: 0.17, dmg: 30 }),
    think(o, c) { const dt = c.dt; if (o.st === 'dive') { c.vx = c.dx / c.dist * 7.5; c.vz = c.dz / c.dist * 7.5; o.h += (1.5 - o.h) * Math.min(1, dt * 4.5); o.t -= dt; if (c.dist < 1.1 || o.t <= 0) { if (c.dist < 1.4) { hurtPlayer(12, o.pos.x, o.pos.z); sfx.bite(); camShake = Math.max(camShake, 0.35); } o.st = 'away'; o.t = 1.3; o.side = -o.side; } }
      else if (o.st === 'away') { c.vx = (-c.dx / c.dist - c.dz / c.dist * o.side) * 2.8; c.vz = (-c.dz / c.dist + c.dx / c.dist * o.side) * 2.8; o.h += (2.45 - o.h) * Math.min(1, dt * 3); o.t -= dt; if (o.t <= 0) { o.st = 'walk'; o.cd = 1.6 + Math.random() * 1.6; } }
      else { const w = !c.los || c.dist > 7 ? 1 : c.dist < 4 ? -0.7 : 0; c.vx = c.tx * w * 3 - c.tz * o.side * 2; c.vz = c.tz * w * 3 + c.tx * o.side * 2; o.h += (2.3 + Math.sin(o.ph * 2.2) * 0.18 - o.h) * Math.min(1, dt * 4); if (c.los && o.cd <= 0 && c.dist < 10) { o.st = 'dive'; o.t = 1.6; sfx.squeak(0.8); } } },
    pose(o) { const dv = o.st === 'dive' ? 1 : 0, f = Math.sin(o.ph * (dv ? 5 : 9)); o.g.position.set(o.pos.x, o.h - f * 0.05, o.pos.z); o.body.rotation.x = dv * 0.45; o.body.rotation.z = Math.sin(o.ph * 1.3) * 0.12; for (const w of o.wings) { w.piv.rotation.z = w.s * (dv ? 0.55 + f * 0.1 : f * 0.6 + 0.08); w.piv.rotation.y = w.s * (dv ? 0.5 : 0.05); } o.neck.rotation.x = -dv * 0.25 + Math.sin(o.ph * 2) * 0.07; o.head.rotation.y = Math.sin(o.ph * 3.1) * 0.25 * (1 - dv); o.jaw.rotation.x = 0.2 + dv * 0.55; for (const l of o.legs) l.rotation.x = dv * -0.9 + 0.3; } },
  stalker: { build: buildStalker, hp: 70, score: 190, col: 0xc8a870, rad: 0.45,
    body: o => ({ c: V3(o.pos.x, 0.66, o.pos.z), r: 0.5 }), weak: o => ({ c: fwd(o, 0.74, 0.74), r: 0.17, dmg: 32 }),
    think(o, c) { if (o.st === 'leap') { o.t -= c.dt; c.vx = o.lx * 6.5; c.vz = o.lz * 6.5; if (!o.struck && c.dist < 1.25) { o.struck = true; hurtPlayer(11, o.pos.x, o.pos.z); sfx.bite(); camShake = Math.max(camShake, 0.3); } if (o.t <= 0) { o.st = 'rest'; o.t = 0.7; } }
      else if (o.st === 'rest') { o.t -= c.dt; c.vx = -c.dx / c.dist * 1.4; c.vz = -c.dz / c.dist * 1.4; if (o.t <= 0) { o.st = 'walk'; o.cd = 0.8 + Math.random(); } }
      else if (c.los && c.dist < 3.2 && o.cd <= 0) { o.st = 'leap'; o.t = 0.45; o.struck = false; o.lx = c.dx / c.dist; o.lz = c.dz / c.dist; sfx.squeak(0.45); } else if (c.dist > 1.3) { const sp = c.dist > 6 ? 4.3 : 3.2, z = c.los && c.dist < 9 ? Math.sin(o.ph * 3) * 0.6 * o.side : 0; c.vx = (c.tx - c.tz * z) * sp; c.vz = (c.tz + c.tx * z) * sp; } },
    pose(o, c) { const lp = o.st === 'leap' ? Math.sin((1 - o.t / 0.45) * Math.PI) : 0, g = o.ph * 13; o.g.position.copy(o.pos); o.body.position.y = 0.6 + lp * 0.3 + Math.abs(Math.sin(g)) * 0.05 * c.mv; o.body.rotation.x = -lp * 0.25 + Math.sin(g) * 0.05 * c.mv; o.head.rotation.x = Math.sin(o.ph * 2.4) * 0.1 - lp * 0.2; o.jaw.rotation.x = 0.15 + lp * 0.6 + Math.max(0, Math.sin(o.ph * 3)) * 0.12; for (const l of o.legs) l.l.rotation.x = lp ? (l.front ? -0.9 : 0.9) * lp : Math.sin(g + (l.front ? 0 : 2.2) + (l.s > 0 ? 0.6 : 0)) * 0.55 * c.mv; } },
  blister: { build: buildBlister, hp: 160, score: 260, col: 0xc0b838, rad: 0.7,
    body: o => ({ c: V3(o.pos.x, 0.6, o.pos.z), r: 0.72 }), weak: o => ({ c: V3(o.pos.x, 1.02, o.pos.z), r: 0.3, dmg: 30 }),
    think(o, c) { if (o.st === 'swipe') { o.t -= c.dt; if (o.t <= 0) { if (c.dist < 1.9) { hurtPlayer(10, o.pos.x, o.pos.z); sfx.splat(0.4); camShake = Math.max(camShake, 0.3); } o.st = 'walk'; o.cd = 1.6; } } else if (c.dist < 1.6 && o.cd <= 0) { o.st = 'swipe'; o.t = 0.6; } else if (c.dist > 1.35) { const sp = 1.15 * (0.5 + Math.max(0, Math.sin(o.ph * 3))); c.vx = c.tx * sp; c.vz = c.tz * sp; } },
    pose(o, c) { const s = Math.sin(o.ph * 3), k = o.st === 'swipe' ? 1 - o.t / 0.6 : 0; o.g.position.copy(o.pos); o.body.scale.set(1 - s * 0.025 * c.mv, 1 + s * 0.04 * c.mv + Math.sin(o.ph * 1.6) * 0.015, 1 + s * 0.03 * c.mv); o.head.position.z = 0.66 + Math.sin(k * Math.PI) * 0.3; o.head.rotation.x = -k * 0.3; o.boils.forEach((b, i) => { const q = 1 + Math.max(0, Math.sin(o.ph * 2.6 + i * 1.7)) * 0.14 + o.flash * 0.12; b.scale.set(q, q * 0.85, q); }); },
    die(o) { const at = V3(o.pos.x, 0.6, o.pos.z), d = Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z); for (let k = 0; k < 26; k++) spark(at.clone().add(V3((Math.random() - 0.5) * 2.6, (Math.random() - 0.3) * 1.6, (Math.random() - 0.5) * 2.6)), 0.9 + Math.random(), k % 3 ? 0xb8b830 : 0x788a18);
      sfx.boom(0.9); camShake = Math.max(camShake, 0.6); gore(o.pos, 1.4); if (d < 2.8 && losClear(o.pos.x, o.pos.z, player.pos.x, player.pos.z)) hurtPlayer(Math.round(22 * (1 - d / 4)), o.pos.x, o.pos.z); for (const q of [...oddities]) if (Math.hypot(q.pos.x - o.pos.x, q.pos.z - o.pos.z) < 2.8) hurtOdd(q, 60); } },
  turret: { build: buildTurret, hp: 110, score: 230, col: 0xa0c020, still: 'floor', rad: 0,
    body: o => ({ c: V3(o.pos.x, 0.62, o.pos.z), r: 0.56 }), weak: o => ({ c: fwd(o, 0.6, 0.9), r: 0.18, dmg: 32 }),
    think(o, c) { if (o.st === 'charge') { o.t -= c.dt; if (o.t <= 0) { const from = fwd(o, 0.82, 0.92), m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), turSpitM); m.position.copy(from); scene.add(m); projectiles.push({ m, v: V3(player.pos.x - from.x, 1.15 - from.y, player.pos.z - from.z).normalize().multiplyScalar(9), life: 3, dmg: 11, col: 0x9ad020 }); sfx.spit(); o.st = 'walk'; o.cd = 2.4 + Math.random() * 1.2; o.kick = 1; } } else if (c.los && c.dist < 15 && o.cd <= 0) { o.st = 'charge'; o.t = 0.9; sfx.charge(); } },
    pose(o, c) { const ch = o.st === 'charge' ? 1 - o.t / 0.9 : 0; o.kick = Math.max(0, (o.kick || 0) - c.dt * 4); o.g.position.copy(o.pos); o.gun.position.z = -o.kick * 0.12; o.gun.rotation.x = -0.02 + ch * 0.05; o.body.scale.setScalar(1 + Math.sin(o.ph * 1.5) * 0.015 + o.flash * 0.05); o.sacs.forEach((s, i) => s.scale.setScalar(1 + ch * 0.5 + Math.max(0, Math.sin(o.ph * 3 + i * 2)) * 0.12)); } },
};
/* ---------- muse sheets, batch 2 : CRAWLER, SPLITTER, ROTTEN CREW, STITCH ---------- */
const crawlHideM = hideM(0x231e10, 0x4e4a22, { scale: 13, width: 0.05 }), splitHideM = hideM(0x2e1a18, 0x62562c, { scale: 12, width: 0.05 }), splitSeamM = hideM(0x5a1a16, 0x9a5a34, { scale: 16, rough: 0.14 });
const suitM = hideM(0x45402f, 0x6e6854, { scale: 9, rough: 0.6, width: 0.03, bump: 0.7 }), suitDarkM = hideM(0x2a2620, 0x48423a, { scale: 9, rough: 0.55 });
const visorM = new THREE.MeshStandardMaterial({ color: 0x0c1210, roughness: 0.04, metalness: 0.7, emissive: 0x040806 }), parasiteM = hideM(0x4a1620, 0x8a3c42, { scale: 16, rough: 0.16 });
const patchA = hideM(0x33202e, 0x624256, { scale: 14 }), patchB = hideM(0x4a4a14, 0x827a2e, { scale: 10 }), patchC = hideM(0x553a3a, 0x8c6a68, { scale: 18 }), threadM = oddM(0x6a1418, { roughness: 0.3, emissive: 0x4a080a });
const milkEyeM = oddM(0xb8b4a0, { roughness: 0.08, emissive: 0x2c2a20 });
/* CRAWLER : flat, wet, dragging itself on two long forearms. Spits, then snaps at the ankles. */
function buildCrawler() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  lump(body, 0.34, 0.2, 0.46, crawlHideM, 0, 0.22, -0.08, 0.22); lump(body, 0.28, 0.13, 0.26, crawlHideM, 0.02, 0.14, 0.3, 0.2);
  const head = new THREE.Group(); head.position.set(0, 0.16, 0.48); body.add(head);
  lump(head, 0.22, 0.11, 0.17, crawlHideM, 0, 0.02, 0, 0.18);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.03, 0.02); head.add(jaw); lump(jaw, 0.17, 0.045, 0.14, mawGumM, 0, -0.03, 0.04, 0.15);
  const maw = sphere(0.14, throatM, 12, 8); maw.scale.set(1.2, 0.24, 0.6); maw.position.set(0, -0.035, 0.11); head.add(maw);
  for (let i = 0; i < 13; i++) { const x = (i - 6) * 0.024, z = 0.19 - (x * x) * 2.2; thorn(head, V3(x, -0.015, z), V3(0, -1, 0.15), 0.025 + hash(i) * 0.028, 0.007, fairyFangM); thorn(jaw, V3(x, -0.04, z - 0.012), V3(0, 1, 0.1), 0.02 + hash(i * 3) * 0.02, 0.006, fairyFangM); }
  for (const [x, y, r] of [[-0.13, 0.07, 0.032], [-0.07, 0.1, 0.022], [-0.16, 0.035, 0.018], [-0.05, 0.065, 0.014], [0.14, 0.07, 0.016]]) { const e = sphere(r, fairyPitM, 9, 7); e.position.set(x, y, 0.13); head.add(e); const d = sphere(r * 0.3, crabEyeM, 6, 5); d.position.set(x, y, 0.13 + r * 0.9); head.add(d); }
  for (let i = 0; i < 24; i++) { const u = hash(i) * 2 - 1, w = hash(i * 7) * 2 - 1; thorn(body, V3(u * 0.22, 0.22 + 0.17 * Math.sqrt(Math.max(0.1, 1 - u * u * 0.5 - w * w * 0.5)), -0.08 + w * 0.34), V3(u * 0.6, 1, -0.5), 0.035 + hash(i * 3) * 0.06, 0.022, crawlHideM); }
  warts(body, 46, 0, 0.22, -0.08, 0.33, 0.2, 0.45, 0.012, 0.045, crawlHideM, 23, d => d.y > 0);
  const arms = [];
  for (const [s, L] of [[-1, 1.2], [1, 0.95]]) { const a = new THREE.Group(); a.position.set(s * 0.22, 0.2, 0.26); body.add(a); arms.push({ a, s });
    a.add(taper([V3(0, 0, 0), V3(s * 0.22 * L, 0.1, 0.02), V3(s * 0.3 * L, -0.1, 0.16 * L), V3(s * 0.27 * L, -0.17, 0.36 * L)], 0.085, 0.028, crawlHideM, 20, 7, 0.3));
    for (const x of [-0.07, -0.02, 0.04, 0.09]) a.add(taper([V3(s * 0.27 * L, -0.17, 0.36 * L), V3(s * 0.27 * L + x, -0.14, 0.46 * L), V3(s * 0.27 * L + x * 1.5, -0.2, 0.53 * L)], 0.022, 0.002, fairyClawM, 9, 5, 0)); }
  for (const s of [-1, 1]) body.add(taper([V3(s * 0.24, 0.16, -0.28), V3(s * 0.46, 0.14, -0.3), V3(s * 0.48, 0.03, -0.46)], 0.07, 0.012, crawlHideM, 12, 6, 0.3));
  body.add(taper([V3(0, 0.18, -0.44), V3(0.05, 0.1, -0.68), V3(-0.08, 0.05, -0.9), V3(0.03, 0.02, -1.08)], 0.11, 0.008, crawlHideM, 22, 7, 0.35));
  for (const x of [-0.1, 0.12]) head.add(taper([V3(x, -0.05, 0.16), V3(x * 1.1, -0.11, 0.18), V3(x * 1.2, -0.16, 0.19)], 0.008, 0.003, oddSlimeM, 7, 5, 0.3));
  return { g, body, head, jaw, arms };
}
/* SPLITTER : two halves healed together along a wet seam. Kill it and they walk off separately. */
function buildSplitter(small, side) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const halves = [], legs = [], sides = small ? [side || 1] : [-1, 1];
  for (const s of sides) {
    const h = new THREE.Group(); body.add(h); halves.push({ h, s }); const big = s < 0 ? 1.08 : 0.92, x0 = s * 0.14;
    lump(h, 0.17 * big, 0.25 * big, 0.46, splitHideM, x0, 0.34, -0.04, 0.16); lump(h, 0.12 * big, 0.17 * big, 0.17, splitHideM, x0 * 0.9, 0.27, 0.4, 0.14);
    for (let i = 0; i < 11; i++) { const z = 0.4 - i * 0.085; h.add(taper([V3(s * 0.04, 0.58 - Math.abs(i - 4) * 0.022, z), V3(s * 0.26 * big, 0.46 - Math.abs(i - 4) * 0.012, z - 0.02), V3(s * 0.31 * big, 0.24, z - 0.04)], 0.026, 0.008, splitHideM, 9, 6, 0.3)); }
    for (let i = 0; i < 12; i++) thorn(h, V3(s * (0.2 + hash(i + s) * 0.09) * big, 0.36 + hash(i * 5) * 0.16, 0.34 - i * 0.07), V3(s, 0.8, -0.3), 0.03 + hash(i * 3) * (s < 0 ? 0.09 : 0.04), 0.02, splitHideM);
    for (let i = 0; i < 16; i++) { const b = sphere(0.022 + hash(i * 11 + s) * 0.018, splitSeamM, 7, 5); b.position.set(s * 0.02, 0.5 + 0.09 * Math.cos((i - 5) * 0.2) - (i > 12 ? (i - 12) * 0.07 : 0), 0.47 - i * 0.062); h.add(b); }
    const e = sphere(s < 0 ? 0.052 : 0.03, fairyPitM, 10, 8); e.position.set(s * 0.13, 0.33, 0.55); h.add(e); const d = sphere(s < 0 ? 0.014 : 0.009, crabEyeM, 6, 5); d.position.set(s * 0.13, 0.335, 0.55 + (s < 0 ? 0.048 : 0.028)); h.add(d);
    for (let i = 0; i < 4; i++) thorn(h, V3(s * (0.03 + i * 0.026), 0.2, 0.55 - i * 0.014), V3(-s * 0.2, -1, 0.4), 0.06, 0.012, fairyFangM);
    for (let i = 0; i < 3; i++) { const l = new THREE.Group(), z = 0.24 - i * 0.27; l.position.set(s * 0.24, 0.3, z); h.add(l); legs.push({ l, s, i }); l.add(taper([V3(0, 0, 0), V3(s * 0.2, 0.05, 0.02), V3(s * 0.27, -0.16, 0.06 - i * 0.05), V3(s * 0.25, -0.3, 0.1 - i * 0.09)], 0.06 * big, 0.006, splitHideM, 16, 6, 0.35)); }
  }
  const sac = lump(body, small ? 0.09 : 0.15, 0.11, 0.24, sacM, small ? sides[0] * 0.14 : 0, 0.17, -0.06, 0.2);
  return { g, body, halves, legs, sac };
}
/* ROTTEN CREW : a suit that still walks because something inside it does. */
function buildRotten() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const legs = [];
  for (const s of [-1, 1]) { const hip = new THREE.Group(); hip.position.set(s * 0.15, 0.82, 0); body.add(hip); legs.push({ hip, s });
    hip.add(taper([V3(0, 0, 0), V3(s * 0.04, -0.3, 0.05), V3(s * 0.05, -0.55, 0.0), V3(s * 0.05, -0.74, 0.02)], 0.13, 0.1, suitM, 18, 10, 0.2));
    lump(hip, 0.11, 0.09, 0.17, suitDarkM, s * 0.05, -0.75, 0.05, 0.12); const cuff = mesh(new THREE.TorusGeometry(0.11, 0.025, 7, 14), suitDarkM, false); cuff.rotation.x = Math.PI / 2; cuff.position.set(s * 0.05, -0.64, 0.01); hip.add(cuff); }
  const trunk = new THREE.Group(); trunk.position.y = 0.82; body.add(trunk);
  lump(trunk, 0.25, 0.32, 0.19, suitM, 0, 0.28, 0, 0.14); lump(trunk, 0.23, 0.12, 0.17, suitM, 0, 0.02, 0, 0.14); lump(trunk, 0.21, 0.27, 0.13, suitDarkM, 0.02, 0.36, -0.22, 0.1);
  const belt = mesh(new THREE.TorusGeometry(0.2, 0.035, 7, 20), suitDarkM, false); belt.rotation.x = Math.PI / 2; belt.scale.z = 0.75; belt.position.y = 0.08; trunk.add(belt);
  lump(trunk, 0.1, 0.13, 0.06, parasiteM, 0.09, 0.22, 0.16, 0.45); lump(trunk, 0.06, 0.07, 0.04, parasiteM, -0.13, 0.04, 0.14, 0.45);
  for (let i = 0; i < 6; i++) thorn(trunk, V3(0.09 + Math.cos(i) * 0.08, 0.22 + Math.sin(i) * 0.11, 0.17), V3(Math.cos(i), Math.sin(i), 1), 0.06, 0.02, suitM);
  const head = new THREE.Group(); head.position.set(0, 0.68, 0.04); trunk.add(head);
  lump(head, 0.19, 0.19, 0.19, suitM, 0, 0, 0, 0.04); const visor = sphere(0.15, visorM, 18, 14); visor.scale.set(1, 0.86, 0.72); visor.position.set(0, 0, 0.1); head.add(visor);
  const ring = mesh(new THREE.TorusGeometry(0.135, 0.03, 8, 20), suitDarkM, false); ring.rotation.x = Math.PI / 2; ring.position.y = -0.17; head.add(ring);
  head.add(taper([V3(0.07, -0.05, 0.2), V3(0.12, -0.16, 0.24), V3(0.08, -0.3, 0.22), V3(0.13, -0.44, 0.2)], 0.032, 0.006, parasiteM, 14, 6, 0.4));
  const arms = [];
  for (const s of [-1, 1]) { const a = new THREE.Group(); a.position.set(s * 0.29, 0.46, 0); trunk.add(a); arms.push({ a, s });
    a.add(taper([V3(0, 0, 0), V3(s * 0.11, -0.22, 0.0), V3(s * 0.09, -0.46, 0.06), V3(s * 0.08, -0.58, 0.1)], 0.11, 0.07, suitM, 16, 9, 0.2)); lump(a, 0.07, 0.085, 0.07, suitDarkM, s * 0.08, -0.63, 0.11, 0.2); }
  const tents = [];
  for (let i = 0; i < 7; i++) { const t = new THREE.Group(), a = i * 2.4, x = Math.cos(a) * 0.15, y = 0.36 + Math.sin(a) * 0.19; t.position.set(x, y, -0.3); trunk.add(t);
    const L = 0.5 + hash(i) * 0.5, dir = x < 0 ? -1 : 1; t.add(taper([V3(0, 0, 0), V3(dir * L * 0.4, L * 0.25, -0.12), V3(dir * L * 0.65, -L * 0.15, 0.06), V3(dir * L * 0.55, -L * 0.62, 0.22), V3(dir * L * 0.7, -L * 0.85, 0.3)], 0.055, 0.006, parasiteM, 26, 7, 0.28)); tents.push(t); }
  trunk.add(taper([V3(0.1, 0.55, -0.16), V3(0.24, 0.72, 0.0), V3(0.17, 0.66, 0.18), V3(0.1, 0.68, 0.2)], 0.045, 0.012, parasiteM, 18, 7, 0.3));
  body.add(taper([V3(-0.04, 0.82, -0.18), V3(-0.12, 0.42, -0.34), V3(-0.02, 0.1, -0.42), V3(0.18, 0.03, -0.55)], 0.06, 0.008, parasiteM, 20, 7, 0.3));
  return { g, body, trunk, head, arms, legs, tents };
}
/* STITCH : several bodies sewn into one. Slow to turn, fast when it charges. */
function buildStitch() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  lump(body, 0.42, 0.36, 0.36, patchA, -0.03, 0.56, 0.14, 0.14); lump(body, 0.38, 0.34, 0.4, patchB, 0.08, 0.52, -0.2, 0.16); lump(body, 0.3, 0.27, 0.3, patchC, -0.07, 0.44, -0.46, 0.18);
  const seamRing = (cx, cy, z, rx, ry, seed) => { for (let i = 0; i < 26; i++) { const a = i / 25 * Math.PI * 1.25 - Math.PI * 0.12, jz = (hash(i + seed) - 0.5) * 0.05, p = V3(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, z + jz), n = V3(Math.cos(a), Math.sin(a), 0);
    body.add(taper([p.clone().add(V3(0, 0, -0.06)), p.clone().addScaledVector(n, 0.035), p.clone().add(V3(0, 0, 0.06))], 0.017, 0.017, threadM, 6, 5, 0)); if (i) { const q = sphere(0.014, threadM, 6, 5); q.position.copy(p); body.add(q); } } };
  seamRing(0.02, 0.54, -0.06, 0.4, 0.36, 3); seamRing(0, 0.48, -0.37, 0.32, 0.29, 9);
  const head = new THREE.Group(); head.position.set(0, 0.56, 0.54); body.add(head);
  lump(head, 0.25, 0.22, 0.21, patchC, 0, 0.02, 0, 0.14); lump(head, 0.14, 0.14, 0.12, patchA, -0.11, 0.1, 0.05, 0.2);
  const eye = sphere(0.075, milkEyeM, 14, 10); eye.position.set(0.09, 0.07, 0.17); head.add(eye); const lid = mesh(new THREE.TorusGeometry(0.075, 0.025, 7, 16), patchA, false); lid.position.set(0.09, 0.07, 0.19); head.add(lid);
  const pit = sphere(0.03, fairyPitM, 8, 6); pit.position.set(-0.11, 0.08, 0.19); head.add(pit);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.08, 0.02); head.add(jaw); lump(jaw, 0.18, 0.07, 0.17, patchB, 0.01, -0.06, 0.05, 0.16);
  const mouth = sphere(0.15, throatM, 12, 8); mouth.scale.set(1.15, 0.36, 0.55); mouth.position.set(0, -0.11, 0.13); head.add(mouth);
  for (let i = 0; i < 11; i++) { const x = (i - 5) * 0.03; thorn(head, V3(x, -0.07, 0.2 - x * x * 2), V3(0, -1, 0.2), 0.03 + hash(i) * 0.04, 0.01, fairyFangM); if (i % 2) thorn(jaw, V3(x, -0.04, 0.19 - x * x * 2), V3(0, 1, 0.1), 0.035, 0.01, fairyFangM); }
  for (let i = 0; i < 7; i++) head.add(taper([V3(-0.02 + hash(i) * 0.03 - 0.015, 0.24 - i * 0.045, 0.1 + i * 0.022), V3(0.02, 0.23 - i * 0.045, 0.16 + i * 0.016), V3(0.06, 0.22 - i * 0.045, 0.1 + i * 0.022)], 0.008, 0.008, threadM, 6, 4, 0));
  const legs = [];
  for (const [s, z, r, m] of [[-1, 0.28, 0.16, patchB], [1, 0.3, 0.11, patchC], [-1, -0.38, 0.1, patchC], [1, -0.34, 0.14, patchA]]) { const l = new THREE.Group(); l.position.set(s * 0.3, 0.42, z); body.add(l); legs.push({ l, s, z });
    l.add(taper([V3(0, 0, 0), V3(s * 0.2, -0.08, 0.02), V3(s * 0.22, -0.28, 0.06), V3(s * 0.2, -0.37, 0.14)], r, r * 0.45, m, 14, 8, 0.25));
    for (const x of [-0.06, 0, 0.06]) thorn(l, V3(s * 0.2 + x, -0.38, 0.17), V3(x * 3, -0.25, 1), 0.11, 0.022, fairyClawM); }
  body.add(taper([V3(-0.06, 0.42, -0.64), V3(-0.02, 0.28, -0.86), V3(0.08, 0.14, -1.0)], 0.13, 0.015, patchB, 14, 8, 0.3));
  warts(body, 34, 0.02, 0.54, -0.16, 0.38, 0.34, 0.46, 0.012, 0.038, patchA, 31, d => d.y > 0.1);
  for (const x of [-0.16, 0.1, 0.22]) body.add(taper([V3(x, 0.24, 0.2 - Math.abs(x)), V3(x, 0.12, 0.2 - Math.abs(x)), V3(x * 1.1, 0.02, 0.2 - Math.abs(x))], 0.009, 0.003, oddSlimeM, 8, 5, 0.3));
  return { g, body, head, jaw, legs };
}
Object.assign(BATCH1, {
  crawler: { build: buildCrawler, hp: 65, score: 180, col: 0x9a9a30, rad: 0.42,
    body: o => ({ c: V3(o.pos.x, 0.26, o.pos.z), r: 0.48 }), weak: o => ({ c: fwd(o, 0.55, 0.2), r: 0.17, dmg: 32 }),
    think(o, c) { if (o.st === 'snap') { o.t -= c.dt; if (o.t < 0.2 && !o.struck) { o.struck = true; if (c.dist < 1.6) { hurtPlayer(9, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.25); } sfx.bite(); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.2; } }
      else if (o.st === 'charge') { o.t -= c.dt; if (o.t <= 0) { const from = fwd(o, 0.68, 0.22), m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 9, 7), turSpitM); m.position.copy(from); scene.add(m); projectiles.push({ m, v: V3(player.pos.x - from.x, 0.9 - from.y, player.pos.z - from.z).normalize().multiplyScalar(8), life: 2.5, dmg: 7, col: 0x9ad020 }); sfx.spit(); o.st = 'walk'; o.cd = 2.2; } }
      else if (c.dist < 1.3 && o.cd <= 0) { o.st = 'snap'; o.t = 0.5; o.struck = false; } else if (c.los && c.dist > 4 && c.dist < 10 && o.cd <= 0) { o.st = 'charge'; o.t = 0.6; sfx.squeak(0.4); }
      else if (c.dist > 1.1) { const sp = 3.4 * Math.max(0.15, Math.sin(o.ph * 6)); c.vx = c.tx * sp; c.vz = c.tz * sp; } },
    pose(o, c) { const s = Math.sin(o.ph * 6), k = o.st === 'snap' ? Math.sin((1 - o.t / 0.5) * Math.PI) : 0, sp = o.st === 'charge' ? 1 - o.t / 0.6 : 0; o.g.position.copy(o.pos); o.body.position.z = k * 0.22; o.body.rotation.y = s * 0.09 * c.mv; o.head.rotation.x = -sp * 0.35 - k * 0.3; o.jaw.rotation.x = 0.12 + sp * 0.5 + k * 0.6 + Math.max(0, Math.sin(o.ph * 2)) * 0.1; for (const a of o.arms) { a.a.rotation.y = Math.sin(o.ph * 6 + (a.s > 0 ? Math.PI : 0)) * 0.35 * c.mv; a.a.rotation.x = -Math.max(0, Math.sin(o.ph * 6 + (a.s > 0 ? Math.PI : 0))) * 0.2 * c.mv; } } },
  splitter: { build: buildSplitter, hp: 90, score: 200, col: 0x9a7a30, rad: 0.45,
    body: o => ({ c: V3(o.pos.x, 0.36 * o.sc, o.pos.z), r: 0.5 * o.sc }), weak: o => ({ c: fwd(o, 0.52 * o.sc, 0.3 * o.sc), r: 0.17 * o.sc, dmg: 32 }),
    think(o, c) { if (o.st === 'snap') { o.t -= c.dt; if (o.t <= 0) { if (c.dist < 1.6) { hurtPlayer(o.small ? 6 : 11, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.3); } sfx.bite(); o.st = 'walk'; o.cd = 1.3; } } else if (c.dist < 1.35 && o.cd <= 0) { o.st = 'snap'; o.t = 0.4; } else if (c.dist > 1.1) { const sp = o.small ? 3.8 : 2.4; c.vx = c.tx * sp; c.vz = c.tz * sp; } },
    pose(o, c) { const w = o.ph * (o.small ? 15 : 10), k = o.st === 'snap' ? Math.sin((1 - o.t / 0.4) * Math.PI) : 0, hurt = 1 - Math.max(0, o.hp) / 90; o.g.position.copy(o.pos); o.body.position.z = k * 0.2; o.body.position.y = Math.abs(Math.sin(w)) * 0.025 * c.mv; for (const h of o.halves) { const open = o.small ? 0 : 0.012 + Math.max(0, Math.sin(o.ph * 1.7)) * 0.02 + hurt * 0.07 + k * 0.05; h.h.position.x = h.s * open; h.h.rotation.z = -h.s * open * 1.6; } for (const l of o.legs) { l.l.rotation.y = Math.sin(w + l.i * 2 + (l.s > 0 ? Math.PI : 0)) * 0.35 * c.mv; l.l.rotation.z = Math.max(0, Math.cos(w + l.i * 2 + (l.s > 0 ? Math.PI : 0))) * 0.18 * l.s * c.mv; } o.sac.scale.setScalar(1 + Math.sin(o.ph * 3) * 0.08); },
    die(o) { if (o.small) return; for (const s of [-1, 1]) { const x = o.pos.x + Math.cos(o.yaw) * s * 0.5, z = o.pos.z - Math.sin(o.yaw) * s * 0.5, p = spawnOdd('splitter', solidAt(x, z) ? o.pos : { x, z }, true, s); p.awake = true; } } },
  rotten: { build: buildRotten, hp: 120, score: 230, col: 0x8a2030, rad: 0.4,
    body: o => ({ c: V3(o.pos.x, 1.05, o.pos.z), r: 0.48 }), weak: o => ({ c: fwd(o, 0.14, 1.52), r: 0.21, dmg: 34 }),
    think(o, c) { if (o.st === 'lash') { o.t -= c.dt; if (o.t < 0.25 && !o.struck) { o.struck = true; if (c.dist < 3 && c.los) { hurtPlayer(11, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.3); } sfx.splat(0.5); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.8; } } else if (c.los && c.dist < 2.8 && o.cd <= 0) { o.st = 'lash'; o.t = 0.85; o.struck = false; sfx.squeak(0.25); } else if (c.dist > 1.8) { const sp = 1.5 * (0.5 + Math.max(0, Math.sin(o.ph * 3.4))); c.vx = c.tx * sp; c.vz = c.tz * sp; } },
    pose(o, c) { const s = Math.sin(o.ph * 3.4), k = o.st === 'lash' ? 1 - o.t / 0.85 : 0, back = k ? Math.min(1, k / 0.6) : 0, hit = k > 0.6 ? Math.sin(Math.min(1, (k - 0.6) / 0.4) * Math.PI) : 0; o.g.position.copy(o.pos); o.body.rotation.z = s * 0.06 * c.mv; o.trunk.rotation.x = 0.16 - back * 0.14 + hit * 0.3; o.head.rotation.z = 0.2 + Math.sin(o.ph * 0.7) * 0.14; o.head.rotation.x = 0.1 + (Math.sin(o.ph * 11) > 0.97 ? 0.25 : 0); for (const a of o.arms) a.a.rotation.x = Math.sin(o.ph * 3.4 + (a.s > 0 ? Math.PI : 0)) * 0.2 * c.mv - back * 0.4 - hit * 0.8; for (const l of o.legs) l.hip.rotation.x = Math.sin(o.ph * 3.4 + (l.s > 0 ? 0 : Math.PI)) * 0.34 * c.mv; o.tents.forEach((t, i) => { t.rotation.x = Math.sin(o.ph * 2.3 + i * 1.7) * 0.18 - back * 0.3 + hit * 0.2; t.rotation.y = Math.cos(o.ph * 1.8 + i) * 0.16 + (t.position.x < 0 ? 1 : -1) * hit * 1.5; t.scale.setScalar(1 + hit * 0.7); }); } },
  stitch: { build: buildStitch, hp: 210, score: 320, col: 0x8a7a20, rad: 0.65,
    body: o => ({ c: V3(o.pos.x, 0.54, o.pos.z), r: 0.68 }), weak: o => ({ c: fwd(o, 0.73, 0.63), r: 0.2, dmg: 30 }),
    think(o, c) { if (o.st === 'wind') { o.t -= c.dt; if (o.t <= 0) { o.st = 'charge'; o.t = 1.1; o.struck = false; o.lx = c.dx / c.dist; o.lz = c.dz / c.dist; } } else if (o.st === 'charge') { o.t -= c.dt; c.vx = o.lx * 5.5; c.vz = o.lz * 5.5; if (!o.struck && c.dist < 1.5) { o.struck = true; hurtPlayer(16, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.55); sfx.boom(0.4); } if (o.t <= 0) { o.st = 'walk'; o.cd = 2.6; } }
      else if (c.los && c.dist < 8 && c.dist > 2 && o.cd <= 0) { o.st = 'wind'; o.t = 0.8; sfx.roar(false, 1.5); } else if (c.dist < 1.6 && o.cd <= 0) { hurtPlayer(10, o.pos.x, o.pos.z); sfx.bite(); o.cd = 1.4; } else if (c.dist > 1.4) { c.vx = c.tx * 1.5; c.vz = c.tz * 1.5; } },
    pose(o, c) { const ch = o.st === 'charge' ? 1 : 0, wd = o.st === 'wind' ? 1 - o.t / 0.8 : 0, w = o.ph * (ch ? 13 : 5); o.g.position.copy(o.pos); o.body.position.y = Math.abs(Math.sin(w)) * 0.04 * c.mv; o.body.position.z = -wd * 0.18; o.body.rotation.x = wd * 0.14 + Math.sin(w) * 0.04 * ch; o.head.rotation.x = wd * 0.3 + Math.sin(o.ph * 1.3) * 0.06; o.head.rotation.z = Math.sin(o.ph * 0.8) * 0.12; o.jaw.rotation.x = 0.1 + ch * 0.5 + wd * 0.35; for (const l of o.legs) l.l.rotation.x = Math.sin(w + (l.s > 0 ? 2 : 0) + (l.z > 0 ? 0 : 1.6)) * (ch ? 0.6 : 0.35) * c.mv; } },
});
const MUSE = makeBeasts({ THREE, V3, mesh, sphere, lump, taper, thorn, warts, hash, hideM, oddM, fwd, lerp, scene, get player() { return player; }, get sfx() { return sfx; },
  mats: { fangM: fairyFangM, clawM: fairyClawM, slimeM: oddSlimeM, throatM, pitM: fairyPitM, eyeM: milkEyeM, gumM: mawGumM },
  hurt: (n, x, z) => hurtPlayer(n, x, z), spark: (p, l, c) => spark(p, l, c), shake: v => { camShake = Math.max(camShake, v); }, slow: t => { webT = Math.max(webT, t); },
  shoot: (from, speed, dmg, col, mat, r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat); m.position.copy(from); scene.add(m); projectiles.push({ m, v: V3(player.pos.x - from.x, 1.15 - from.y, player.pos.z - from.z).normalize().multiplyScalar(speed), life: 3, dmg, col }); },
  losClear: (a, b, c, d) => losClear(a, b, c, d), seed: g => seedGeo(g),
  wake: (o, r) => { for (const q of oddities) if (q !== o && Math.hypot(q.pos.x - o.pos.x, q.pos.z - o.pos.z) < r) q.awake = true; for (const e of infected) if (!e.dead && Math.hypot(e.pos.x - o.pos.x, e.pos.z - o.pos.z) < r) alertInfected(e); toast('THE BELL WAKES THEM', 1400); },
  rally: (o, r, dt) => { for (const q of oddities) if (q !== o && q.kind !== 'throne' && Math.hypot(q.pos.x - o.pos.x, q.pos.z - o.pos.z) < r) { q.rally = 0.3; if (q.full) q.hp = Math.min(q.full, q.hp + dt * 4); } }, solidAt: (x, z) => solidAt(x, z), hurtKind: (o, n) => hurtOdd(o, n),
  blast: (o, r, n) => { for (const q of [...oddities]) if (q !== o && Math.hypot(q.pos.x - o.pos.x, q.pos.z - o.pos.z) < r) hurtOdd(q, n); },
  spawn: (kind, x, z) => spawnOdd(kind, { x, z }), get list() { return oddities; } });
const fwdY = (o, d, y) => V3(o.pos.x + Math.sin(o.yaw) * d, y, o.pos.z + Math.cos(o.yaw) * d);
const SCRAP = { build: scrapBuild, hp: 60, score: 170, rad: 0.38, col: 0xffa040, robot: true,
  body: o => ({ c: V3(o.pos.x, 0.82, o.pos.z), r: 0.42 }), weak: o => ({ c: fwdY(o, 0.36, 1.24), r: 0.19, dmg: 34 }),
  think(o, c) {
    if (o.st === 'wind') { o.t -= c.dt; if (o.t <= 0) { o.st = 'lunge'; o.t = 0.3; o.struck = false; o.lx = c.dx / c.dist; o.lz = c.dz / c.dist; sfx.bite(); } }
    else if (o.st === 'lunge') { o.t -= c.dt; c.vx = o.lx * 7; c.vz = o.lz * 7; if (!o.struck && c.dist < 1.25) { o.struck = true; hurtPlayer(12, o.pos.x, o.pos.z); sfx.ricochet(); camShake = Math.max(camShake, 0.3); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.1 + Math.random() * 0.6; } }
    else if (c.los && c.dist < 3.2 && o.cd <= 0) { o.st = 'wind'; o.t = 0.38; sfx.servo(Math.max(0.3, 1 - c.dist / 14)); }
    else if (c.dist > 1.2) { const sp = 2.4, z = c.los && c.dist < 8 ? Math.sin(o.ph * 1.8) * 0.45 * o.side : 0; c.vx = (c.tx - c.tz * z) * sp; c.vz = (c.tz + c.tx * z) * sp; }
  },
  pose: scrapPose,
  die(o) {   // it sags and lies where it fell, throwing sparks
    for (let k = 0; k < 9; k++) spark(V3(o.pos.x + (Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 1.1, o.pos.z + (Math.random() - 0.5) * 0.9), 0.6 + Math.random() * 0.7, k % 3 ? 0xffa040 : 0xfff0c0);
    sfx.boom(0.45); camShake = Math.max(camShake, 0.25); scene.add(o.g); wrecks.push({ o, t: 0, side: Math.random() < 0.5 ? -1 : 1 });
  } };
const wrecks = [];
function clearWrecks() { for (const w of wrecks.splice(0)) scene.remove(w.o.g); }
function updateWrecks(dt) {
  for (let i = wrecks.length - 1; i >= 0; i--) {
    const w = wrecks[i], o = w.o; w.t += dt; const k = Math.min(1, w.t / 0.55), q = k * k;
    o.g.rotation.set(0, o.yaw, 0); o.g.rotateZ(w.side * q * 1.45); o.g.position.set(o.pos.x, q * 0.16, o.pos.z);
    o.head.rotation.x = q * 0.7; o.armL.rotation.x = -q * 1.1; o.armR.rotation.x = q * 0.8;
    if (w.t < 2.4 && Math.random() < dt * 5) spark(V3(o.pos.x + (Math.random() - 0.5) * 0.5, 0.3, o.pos.z + (Math.random() - 0.5) * 0.5), 0.3, 0xffc060);
    if (w.t > 12) { scene.remove(o.g); wrecks.splice(i, 1); }
  }
}
const ODD = { scrap: SCRAP, ...MUSE, ...BATCH1, fairy: { build: buildFairy, hp: 30, score: 160 }, eye: { build: buildEye, hp: 40, score: 180 }, crab: { build: buildCrab, hp: 95, score: 220 }, cube: { build: buildCube, hp: 70, score: 150 } };
/* Every boil, thorn and drip used to be its own draw call. Weld the still parts of each joint that share a material;
   parts the model hands back by name (they are animated on their own) are left alone. */
function bake(model) {
  const keep = new Set(), seen = new Set();
  const note = v => { if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v); if (v.isObject3D) keep.add(v); else if (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach(note); };
  note(model);
  const groups = []; model.g.traverse(o => { if (o.children.length) groups.push(o); });
  for (const grp of groups) {
    const by = new Map();
    for (const c of grp.children) if (c.isMesh && !c.isInstancedMesh && !keep.has(c) && !c.children.length && c.geometry.index) { const k = c.material.uuid + (c.castShadow ? 's' : ''); if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
    for (const list of by.values()) {
      if (list.length < 2) continue;
      const parts = list.map(m => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); });
      const names = ['position', 'normal', 'uv', 'aSeed'].filter(n => parts.every(p => p.attributes[n])), geo = new THREE.BufferGeometry(), index = []; let base = 0;
      for (const n of names) { const size = parts[0].attributes[n].itemSize, a = new Float32Array(parts.reduce((t, p) => t + p.attributes[n].count * size, 0)); let at = 0; for (const p of parts) { a.set(p.attributes[n].array, at); at += p.attributes[n].count * size; } geo.setAttribute(n, new THREE.BufferAttribute(a, size)); }
      for (const p of parts) { const ix = p.index.array; for (let i = 0; i < ix.length; i++) index.push(ix[i] + base); base += p.attributes.position.count; p.dispose(); }
      geo.setIndex(index); const welded = mesh(geo, list[0].material, list[0].castShadow);
      for (const m of list) { grp.remove(m); m.geometry.dispose(); } grp.add(welded);
    }
  }
}
function spawnOdd(kind, c, small, side) {
  const d = ODD[kind], m = d.build(small, side), sc = small ? 0.62 : 1; m.g.scale.setScalar(sc);
  const o = { ...m, kind, small: !!small, sc, hp: Math.round((small ? 25 : d.hp) * (1 + 0.06 * Math.max(0, STAGE - (ODD_FROM[kind] || STAGE)))), pos: V3(c.x, 0, c.z), yaw: Math.random() * 6.28, flash: 0, ph: Math.random() * 6.28, st: 'walk', t: 0, cd: 1.2 + Math.random() * 1.5, side: Math.random() < 0.5 ? -1 : 1, awake: false, h: 1.75 };
  if (d.high) o.h = d.high;
  if (d.still === 'wall') { const w = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([x, z]) => solidAt(c.x + x * CS, c.z + z * CS)); if (!w) return null; o.pos.set(c.x + w[0] * (CS / 2 - 0.03), 0, c.z + w[1] * (CS / 2 - 0.03)); o.yaw = Math.atan2(-w[0], -w[1]); }
  o.full = o.hp; o.g.position.copy(o.pos); o.g.rotation.y = o.yaw; if (kind === 'fairy') o.g.position.y = o.h; o.g.traverse(q => { if (q.isMesh && !q.geometry.attributes.aSeed) seedGeo(q.geometry); }); bake(m); if (d.pose) d.pose(o, { dt: 0, mv: 0 }); scene.add(o.g); oddities.push(o); return o;
}
function oddBody(o) { const D = ODD[o.kind]; if (D.body) return D.body(o); return o.kind === 'fairy' ? { c: V3(o.pos.x, o.h, o.pos.z), r: 0.34 } : o.kind === 'eye' ? { c: V3(o.pos.x, 1.45, o.pos.z), r: 0.4 } : o.kind === 'crab' ? { c: V3(o.pos.x, 0.45, o.pos.z), r: 0.6 } : { c: V3(o.pos.x, 0.38 * o.sc, o.pos.z), r: 0.5 * o.sc }; }
function oddRay(o, org, dir) {   // the pupil, the eye stalks and the dark core are the weak points
  const b = oddBody(o), tb = raySphere(org, dir, b.c, b.r), fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const front = (fx * (org.x - o.pos.x) + fz * (org.z - o.pos.z)) / (Math.hypot(org.x - o.pos.x, org.z - o.pos.z) || 1);
  const w = ODD[o.kind].weak ? ODD[o.kind].weak(o) : o.kind === 'fairy' ? { c: V3(o.pos.x + fx * 0.07, o.h + 0.29, o.pos.z + fz * 0.07), r: 0.17, dmg: 30 } : o.kind === 'eye' ? { c: V3(o.pos.x + fx * 0.27, 1.45, o.pos.z + fz * 0.27), r: 0.15, dmg: 38 } : o.kind === 'crab' ? { c: V3(o.pos.x + fx * 0.44, 0.64, o.pos.z + fz * 0.44), r: 0.2, dmg: 32 } : { c: V3(o.pos.x, 0.34 * o.sc, o.pos.z), r: 0.19 * o.sc, dmg: 36 };
  const th = raySphere(org, dir, w.c, w.r);
  if (th < 60 && th <= tb + 0.65) return { t: Math.min(th, tb), dmg: w.dmg, head: true, armor: false };
  const armor = o.kind === 'crab' && front > 0.3;   // crystals turn a frontal hit
  return { t: tb, dmg: o.kind === 'crab' ? (armor ? 7 : 15) : 16, head: false, armor };
}
function hurtOdd(o, n) { o.hp -= n; o.flash = 1; o.awake = true; if (o.hp <= 0) killOdd(o, false); }
function killOdd(o, silent) {
  const i = oddities.indexOf(o); if (i < 0) return; oddities.splice(i, 1); scene.remove(o.g); if (silent) return;
  const b = oddBody(o), col = ODD[o.kind].col || (o.kind === 'fairy' ? 0xff5a6a : o.kind === 'eye' ? 0xd8c8a0 : o.kind === 'crab' ? 0xb090ff : 0xb8c94a);
  for (let k = 0; k < 8; k++) spark(b.c.clone().add(V3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8)), 0.7, col);
  kills++; addScore(ODD[o.kind].score); if (ODD[o.kind].robot) sfx.ricochet(); else { sfx.splat(o.kind === 'cube' && o.small ? 0.7 : 1); if (o.kind === 'crab') sfx.ricochet(); gore(o.pos, o.small ? 0.5 : 0.9); if (player.boost > 0) gib(o.pos, o.small ? 0.6 : 1.1); } if (ODD[o.kind].die) ODD[o.kind].die(o);
  if (o.kind === 'cube' && !o.small && !(player.boost > 0)) for (const s of [-1, 1]) {   // cut a big one down and it goes on as two
    const x = o.pos.x + Math.cos(o.yaw) * s * 0.55, z = o.pos.z - Math.sin(o.yaw) * s * 0.55; spawnOdd('cube', solidAt(x, z) ? o.pos : { x, z }, true).awake = true;
  }
}
function spitGaze(o) {
  const from = V3(o.pos.x + Math.sin(o.yaw) * 0.34, 1.45, o.pos.z + Math.cos(o.yaw) * 0.34), m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), gazeM); m.position.copy(from);
  const dir = V3(player.pos.x - from.x, 1.2 - from.y, player.pos.z - from.z).normalize(); scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(8.5), life: 3.2, dmg: 9, col: 0xc86030 }); sfx.spit();
}
const gazeM = new THREE.MeshBasicMaterial({ toneMapped: false }); gazeM.color.setRGB(3.2, 0.9, 0.2);
function updateOddities(dt0, t) {
  meetCrawlers();
  updateWrecks(dt0);
  const dt = dt0 * AGILE;
  const play = player.hp > 0 && state === 'play';
  for (const o of oddities) {
    o.flash = Math.max(0, o.flash - dt * 6); o.cd -= dt; o.ph += dt;
    if (flinching(o, dt, ODD[o.kind].still ? null : o.g, ODD[o.kind].robot ? 'metal' : o.kind === 'fairy' ? 'runner' : o.kind === 'crab' ? 'brood' : 'walker')) continue;
    const D = ODD[o.kind], lx = o.pos.x + (D.still === 'wall' ? Math.sin(o.yaw) * 0.45 : 0), lz = o.pos.z + (D.still === 'wall' ? Math.cos(o.yaw) * 0.45 : 0);
    const dx = player.pos.x - o.pos.x, dz = player.pos.z - o.pos.z, dist = Math.hypot(dx, dz) || 1e-3, los = play && dist < 26 && losClear(lx, lz, player.pos.x, player.pos.z);
    if (los && dist < 19) o.awake = true;
    if (ODD_MOVIE[o.kind] && !o.shown && los && dist < 12 && !movie && performance.now() - movieAt > 25000) { o.shown = true; playMovie(ODD_MOVIE[o.kind]); }
    if (o.awake && !o.cried && D.cry && los && dist < 15) { o.cried = true; sfx.cry(D.cry, Math.max(0.35, 1 - dist / 18)); }
    let mv = 0, vx = 0, vz = 0, want = o.yaw;
    if (o.awake && play) {
      want = Math.atan2(dx, dz); steerDir(o.pos, _sd); const tx = los ? dx / dist : _sd.x, tz = los ? dz / dist : _sd.z;
      if (D.think) {
        const c = { dt, dx, dz, dist, los, tx, tz, vx: 0, vz: 0 }; D.think(o, c); vx = c.vx; vz = c.vz; if (D.still === 'wall') want = o.yaw;
      } else if (o.kind === 'fairy') {   // flits round at arm's length, then stoops at the face
        if (o.st === 'dive') {
          vx = dx / dist * 8; vz = dz / dist * 8; o.h += (1.45 - o.h) * Math.min(1, dt * 7); o.t -= dt;
          if (dist < 0.95 || o.t <= 0) { if (dist < 1.2) { hurtPlayer(7, o.pos.x, o.pos.z); sfx.bite(); camShake = Math.max(camShake, 0.25); } o.st = 'away'; o.t = 0.8; o.side = -o.side; }
        } else if (o.st === 'away') {
          vx = (-dx / dist - dz / dist * o.side) * 3.2; vz = (-dz / dist + dx / dist * o.side) * 3.2; o.h += (2.15 - o.h) * Math.min(1, dt * 4); o.t -= dt; if (o.t <= 0) { o.st = 'walk'; o.cd = 1 + Math.random() * 1.8; }
        } else {
          const w = !los || dist > 6 ? 1 : dist < 3 ? -0.8 : 0, sw = Math.sin(o.ph * 2.3) * 1.8 * o.side; vx = tx * w * 3.6 - tz * sw; vz = tz * w * 3.6 + tx * sw;
          o.h += (1.8 + Math.sin(o.ph * 3.7) * 0.35 - o.h) * Math.min(1, dt * 5);
          if (los && o.cd <= 0 && dist < 8) { o.st = 'dive'; o.t = 1.1; sfx.squeak(0.5); }
        }
      } else if (o.kind === 'eye') {
        if (o.st === 'charge') { o.t -= dt; if (o.t <= 0) { spitGaze(o); o.st = 'walk'; o.cd = 2.6 + Math.random() * 1.2; } }
        else {
          if (!los || dist > 9) { vx = tx * 2.2; vz = tz * 2.2; } else if (dist < 4.5) { vx = -dx / dist * 1.6; vz = -dz / dist * 1.6; } else { vx = -dz / dist * o.side * 1.2; vz = dx / dist * o.side * 1.2; }
          if (los && o.cd <= 0 && dist < 15) { o.st = 'charge'; o.t = 0.8; sfx.squeak(0.35); }
        }
      } else if (o.kind === 'crab') {
        if (o.st === 'pinch') { o.t -= dt; if (o.t <= 0) { if (dist < 1.9) { hurtPlayer(12, o.pos.x, o.pos.z); camShake = Math.max(camShake, 0.3); } sfx.bite(); o.st = 'walk'; o.cd = 1.5; } }
        else if (dist < 1.5 && o.cd <= 0) { o.st = 'pinch'; o.t = 0.5; sfx.ricochet(); }
        else if (dist > 1.35) { const sw = los && dist > 3 && dist < 9 ? Math.sin(o.ph * 1.7) * 0.9 : 0; vx = (tx - tz * sw) * 2.9; vz = (tz + tx * sw) * 2.9; }   // it scuttles in sideways
      } else {
        const hop = Math.max(0, Math.sin(o.ph * (o.small ? 7 : 4.6))), sp = (o.small ? 3.4 : 2.3) * hop;
        if (dist > 0.85) { vx = tx * sp; vz = tz * sp; }
        if (dist < 1.1 && o.cd <= 0) { hurtPlayer(o.small ? 5 : 10, o.pos.x, o.pos.z); o.cd = 1.3; sfx.splat(0.35); }
      }
      if (o.rally > 0) { o.rally -= dt; vx *= 1.35; vz *= 1.35; }
      if (vx || vz) { o.pos.x += vx * dt; o.pos.z += vz * dt; mv = 1; resolve(o.pos, D.rad ? D.rad : o.kind === 'crab' ? 0.55 : o.kind === 'fairy' ? 0.35 : 0.42 * o.sc); }
      if (!D.still) for (const p of oddities) if (p !== o && !ODD[p.kind].still) { const ox = o.pos.x - p.pos.x, oz = o.pos.z - p.pos.z, od = Math.hypot(ox, oz); if (od < 0.9 && od > 1e-3) { o.pos.x += ox / od * (0.9 - od) * 0.4; o.pos.z += oz / od * (0.9 - od) * 0.4; } }
    }
    o.yaw = lerpAngle(o.yaw, want, 1 - Math.exp(-dt * 5));
    const pop = o.sc * (1 + o.flash * 0.07);
    if (D.pose) { o.g.rotation.y = o.yaw; D.pose(o, { dt, mv }); }
    else if (o.kind === 'fairy') {
      const dv = o.st === 'dive' ? 1 : 0, beat = Math.sin(o.ph * (dv ? 46 : 32));
      o.g.position.set(o.pos.x, o.h + beat * 0.025, o.pos.z); o.g.rotation.y = o.yaw; o.g.scale.setScalar(pop * 1.3);
      o.body.rotation.x = 0.3 + dv * 0.5; o.body.rotation.z = Math.sin(o.ph * 3.1) * 0.12; o.head.rotation.x = -0.25 - dv * 0.35 + Math.sin(o.ph * 17) * 0.06; o.head.rotation.y = Math.sin(o.ph * 11) * Math.sin(o.ph * 3.3) * 0.3; o.jaw.rotation.x = 0.45 + dv * 0.45 + Math.max(0, Math.sin(o.ph * 23)) * 0.22;
      for (const w of o.wings) { const f = Math.sin(o.ph * (dv ? 46 : 32) - w.k * 0.9); w.piv.rotation.y = w.s * (0.25 + f * 0.6); w.piv.rotation.z = w.s * f * 0.3; }
      for (const a of o.arms) a.a.rotation.x = -dv * 1.5 + Math.sin(o.ph * 5 + a.s) * 0.18;
      o.legs.forEach((l, i) => { l.rotation.x = dv * -0.5 + Math.sin(o.ph * 4 + i * 2) * 0.15; });
    } else if (o.kind === 'eye') {
      const ch = o.st === 'charge' ? 1 - o.t / 0.8 : 0;
      o.g.position.set(o.pos.x, 1.45 + Math.sin(o.ph * 1.9) * 0.09, o.pos.z); o.g.rotation.y = o.yaw; o.g.scale.setScalar(pop * (1 + ch * 0.18));
      o.ten.forEach((p, i) => { p.rotation.x = Math.sin(o.ph * 2.1 + i * 1.3) * 0.17 - mv * 0.3; p.rotation.z = Math.cos(o.ph * 1.6 + i * 2.1) * 0.15; });
      o.moons.forEach((q, i) => { q.orb.rotation.y += dt * q.sp * (1 + ch * 3); q.orb.rotation.z = Math.sin(o.ph * 0.9 + i) * 0.14; q.m.rotation.y = -q.orb.rotation.y; });
    } else if (o.kind === 'crab') {
      const wind = o.st === 'pinch' ? 1 - o.t / 0.5 : 0;
      o.g.position.copy(o.pos); o.g.rotation.y = o.yaw; o.g.scale.setScalar(pop * 1.15);
      o.body.position.y = 0.4 + Math.abs(Math.sin(o.ph * 11)) * 0.03 * mv; o.body.rotation.x = -wind * 0.28;
      for (const l of o.legs) { const s = Math.sin(o.ph * 13 + l.i * 1.6 + (l.s > 0 ? 0 : 3.14)); l.hip.rotation.z = s * 0.14 * mv * l.s; l.hip.rotation.y = s * 0.1 * mv; }
      o.claws.forEach((c, i) => { c.arm.rotation.x = -wind * 0.6 + Math.sin(o.ph * 2 + i * 2) * 0.06; for (const j of c.jaws) j.jaw.rotation.x = -j.u * (0.12 + wind * 0.55 + Math.max(0, Math.sin(o.ph * 1.4 + i)) * 0.1); });
    } else {
      const s = Math.sin(o.ph * (o.small ? 7 : 4.6)), sq = 1 + (mv ? s * 0.13 : Math.sin(o.ph * 2.2) * 0.045);
      o.g.position.set(o.pos.x, 0, o.pos.z); o.g.rotation.y = o.yaw; o.g.scale.setScalar(pop * 1.1);
      o.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); o.body.position.y = mv ? Math.max(0, s) * 0.1 : 0; o.body.rotation.z = Math.sin(o.ph * 3.1) * 0.035;
      o.core.rotation.x += dt * 0.7; o.core.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 5)) * 0.14);
    }
  }
}

const slSkin = new THREE.MeshStandardMaterial({ color: 0x35361f, roughness: 0.32, emissive: 0x0e1208, emissiveIntensity: 0.6 });
const slSkin2 = new THREE.MeshStandardMaterial({ color: 0x3d2b33, roughness: 0.4, emissive: 0x140c10, emissiveIntensity: 0.6 });
const slSac = new THREE.MeshStandardMaterial({ color: 0x9aae3c, roughness: 0.15, transparent: true, opacity: 0.82, emissive: 0x7a9a10, emissiveIntensity: 1.1 });
const slFlap = new THREE.MeshStandardMaterial({ color: 0x7a4a58, roughness: 0.5, emissive: 0x2a1218, emissiveIntensity: 0.6 });
const sloughTemplate = (() => {
  const g = new THREE.Group(), body = new THREE.Group(); body.position.y = 0.34; g.add(body);
  for (let i = 0; i < 10; i++) {                              // thorax 3 + abdomen 7, tapering
    const z = 0.42 - i * 0.12, k = i < 3 ? 1 : 1 - (i - 3) * 0.075, sg = blob(0.2 * k, 0.17 * k, 0.1, i % 2 ? slSkin : slSkin2, { amp: 0.09, freq: 6, ws: 20, hs: 14 });
    sg.position.set((i % 3 - 1) * 0.008, 0.02 * Math.sin(i), z); body.add(sg);
  }
  for (let i = 0; i < 26; i++) {                              // random spikes and warts, no mirroring
    const z = 0.45 - Math.random() * 1.1, a = -0.2 + Math.random() * 2.6 - 0.65, r = 0.15 + Math.random() * 0.06;
    const sp = Math.random() < 0.4 ? cone(0.025 + Math.random() * 0.02, 0.08 + Math.random() * 0.12, boneMat, 5) : sphere(0.025 + Math.random() * 0.03, slSac, 8, 6);
    sp.position.set(Math.cos(a) * r * 1.1, 0.05 + Math.sin(a) * r, z); sp.rotation.z = a - Math.PI / 2; body.add(sp);
  }
  const sacs = [];
  for (const [x, y, z, r] of [[-0.2, -0.02, 0.05, 0.17], [0.19, -0.04, -0.18, 0.12]]) { const sc = sphere(r, slSac, 14, 10); sc.position.set(x, y, z); sc.castShadow = false; body.add(sc); sacs.push(sc); }
  const snout = new THREE.Group(); snout.name = 'snout'; snout.position.set(0, 0.0, 0.5); body.add(snout);
  snout.add(taperTube([V3(0, 0, 0), V3(0, -0.03, 0.22), V3(0, -0.12, 0.46), V3(0, -0.2, 0.6)], 0.12, 0.07, slSkin2, { seg: 12, rad: 10 }));
  const mouth = sphere(0.07, darkMat, 10, 8); mouth.position.set(0, -0.2, 0.62); snout.add(mouth);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, t = cone(0.012, 0.06, toothMat, 5); t.position.set(Math.cos(a) * 0.07, -0.2 + Math.sin(a) * 0.07, 0.6); t.rotation.x = Math.PI / 2; snout.add(t); }
  for (let i = 0; i < 3; i++) { const fl = blob(0.2 - i * 0.04, 0.025, 0.22, slFlap, { amp: 0.06, freq: 4, ws: 14, hs: 8 }); fl.position.set((i - 1) * 0.04, -0.02 - i * 0.02, -0.72 - i * 0.12); fl.rotation.y = (i - 1) * 0.25; body.add(fl); }   // frilled tail
  const legSet = [[0.3, 1.25, 0.12], [0.05, 0.95, 0.09], [-0.24, 0.8, 0.07]];     // z, length, thickness: the front pair is the biggest
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? 1 : -1, [lz, L, th] = legSet[i % 3], jit = (Math.random() - 0.5) * 0.15;
    const hip = new THREE.Group(); hip.name = 'sl' + i; hip.position.set(side * 0.15, 0.28, lz); hip.rotation.y = -side * (0.7 - (i % 3) * 0.7) + jit;
    const a = new Limb(th * 0.6, th * 0.45, slSkin, 8); a.set(V3(0, 0, 0), V3(side * 0.26 * L, 0.1, 0)); hip.add(a.g);
    const kn = sphere(th * 0.55, slSkin2, 8, 6); kn.position.set(side * 0.26 * L, 0.1, 0); hip.add(kn);
    const b = new Limb(th * 0.45, th * 0.2, slSkin, 8); b.set(V3(side * 0.26 * L, 0.1, 0), V3(side * 0.44 * L, -0.28, 0)); hip.add(b.g);
    for (const o of [-0.02, 0.025]) { const c = cone(0.016 * L, 0.11 * L, clawMat, 5); c.position.set(side * 0.44 * L, -0.29, o); c.rotation.z = side * 0.5; c.rotation.x = Math.PI; hip.add(c); }
    body.add(hip);
  }
  return g;
})();
function spawnSlough(c) {
  const g = sloughTemplate.clone(true); g.scale.setScalar(1.5);
  const s = { g, pos: V3(c.x, 0, c.z), hp: 55, st: 'walk', t: 0, cd: 1 + Math.random() * 2, yaw: Math.random() * 6.28, flash: 0, ph: Math.random() * 6.28, aim: 0, dead: 0,
              snout: g.getObjectByName('snout'), hips: [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('sl' + i)) };
  g.position.copy(s.pos); scene.add(g); sloughs.push(s); return s;
}
function killSlough(s, silent) {
  const c = V3(s.pos.x, 0.5, s.pos.z);
  for (let i = 0; i < 5; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 0.8, Math.random() * 0.6, (Math.random() - 0.5) * 0.8)), 0.8, 0xb8d83a);
  if (!silent && Math.hypot(s.pos.x - player.pos.x, s.pos.z - player.pos.z) < 2.6) hurtPlayer(7, s.pos.x, s.pos.z);   // the sacs burst
  scene.remove(s.g); sloughs.splice(sloughs.indexOf(s), 1);
  if (!silent) { kills++; addScore(150); if (player.boost > 0) gib(s.pos, 1.1, 'green'); else { sfx.splat(1); gore(s.pos, 1.0); } }
}
function spitVenom(s) {
  const o = V3(0, 0.1, 0.55).applyAxisAngle(UP, s.yaw); o.x += s.pos.x; o.z += s.pos.z; o.y = 0.9;
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), acidM); m.position.copy(o);
  const dir = V3(player.pos.x - o.x, 1.2 - o.y, player.pos.z - o.z).normalize(); dir.x += (Math.random() - 0.5) * 0.05; dir.y += (Math.random() - 0.5) * 0.03; dir.normalize();
  scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(10), life: 2.8, dmg: 11, col: 0xb8d83a, acid: true }); sfx.spit();
}
function updateSloughs(dt, t) {
  const play = player.hp > 0 && state === 'play';
  for (const s of sloughs) {
    s.flash = Math.max(0, s.flash - dt * 6);
    if (flinching(s, dt, s.g, 'spore', { tilt: 0.2 })) continue;
    const dx = player.pos.x - s.pos.x, dz = player.pos.z - s.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    let want = Math.atan2(dx, dz), mv = 0;
    if (play && dist < 30) {
      const los = losClear(s.pos.x, s.pos.z, player.pos.x, player.pos.z);
      s.cd -= dt;
      if (s.st === 'walk') {
        let dir = 0;                                                  // +1 toward, -1 away
        if (dist > 11 || !los) dir = 1; else if (dist < 5.5) dir = -1;
        if (dir) {
          steerDir(s.pos, _sd); const vx = dir > 0 ? _sd.x : -dx / dist, vz = dir > 0 ? _sd.z : -dz / dist;
          s.pos.x += vx * 3.2 * dt; s.pos.z += vz * 3.2 * dt; resolve(s.pos, 0.55); mv = 1; if (dir > 0) want = Math.atan2(vx, vz);
        }
        for (const o of sloughs) if (o !== s) { const ox = s.pos.x - o.pos.x, oz = s.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 1.1 && od > 1e-3) { s.pos.x += ox / od * (1.1 - od) * 0.5; s.pos.z += oz / od * (1.1 - od) * 0.5; } }
        if (s.cd <= 0 && los && dist < 13 && dist > 3) { s.st = 'aim'; s.t = 0.8; sfx.squeak(0.5); }
      } else if (s.st === 'aim') {                                    // rear up, sacs swell: the telegraph
        s.t -= dt; s.aim = Math.min(1, s.aim + dt * 4);
        if (s.t <= 0) { spitVenom(s); s.st = 'walk'; s.cd = 2.4 + Math.random() * 1.2; }
      }
    }
    if (s.st === 'walk') s.aim = Math.max(0, s.aim - dt * 3);
    let da = want - s.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); s.yaw += da * (1 - Math.exp(-dt * 8));
    const fl = 1.5 * (1 + s.flash * 0.1);
    s.g.position.set(s.pos.x, 0, s.pos.z); s.g.rotation.set(0, s.yaw, 0, 'YXZ'); s.g.scale.setScalar(fl);
    s.snout.rotation.x = -0.55 * s.aim + Math.sin(t * 2 + s.ph) * 0.04; s.g.rotation.x = -0.12 * s.aim;
    const ph = t * 9 + s.ph;
    for (let i = 0; i < 6; i++) { const sd = i < 3 ? 1 : -1, p = ph + (i % 2 ? Math.PI : 0) + (i % 3) * 0.9; s.hips[i].rotation.y = -sd * (0.7 - (i % 3) * 0.7) + Math.sin(p) * 0.28 * mv; s.hips[i].rotation.z = Math.max(0, Math.cos(p)) * sd * -0.22 * mv; }
  }
}


/* ----------------------------------------------------------------- HELLCAT (boss)
   Reference sheet HELLCAT: a lean black cat with amber eyes, big fangs, a ridge of random spines and a bushy spiked tail, built here at about 3 times the size.  Not cute.
   Hit-and-run: it circles, crouches (the telegraph: a red ring marks where it will land), pounces for a bite, lies open for a moment, then goes again.
   Under half health it pounces faster and flicks a fan of tail spines. */
const hcFur = new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.68, emissive: 0x08080c, emissiveIntensity: 0.7 });
const hcFur2 = new THREE.MeshStandardMaterial({ color: 0x33323d, roughness: 0.7, emissive: 0x0c0c12, emissiveIntensity: 0.7 });
const hcPink = new THREE.MeshStandardMaterial({ color: 0xb98a8a, roughness: 0.5, emissive: 0x2a1818, emissiveIntensity: 0.6 });
const hcEye = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.25, emissive: 0xd9962a, emissiveIntensity: 2.2 });
const hcSpine = new THREE.MeshStandardMaterial({ color: 0x2a2a33, roughness: 0.5 });
function buildHellcat() {
  const g = new THREE.Group(), bd = new THREE.Group(); bd.position.y = 0.36; g.add(bd);
  const add = (m, x, y, z, p = bd) => { m.position.set(x, y, z); p.add(m); return m; };
  add(blob(0.15, 0.16, 0.24, hcFur, { amp: 0.06, freq: 7, ws: 24, hs: 16 }), 0, 0.02, 0.2);        // deep chest
  add(blob(0.1, 0.1, 0.2, hcFur, { amp: 0.05, freq: 7, ws: 20, hs: 14 }), 0, 0.0, -0.05);          // narrow waist
  add(blob(0.13, 0.13, 0.17, hcFur, { amp: 0.06, freq: 7, ws: 20, hs: 14 }), 0, 0.02, -0.26);       // haunch
  add(blob(0.11, 0.1, 0.12, hcFur2, { amp: 0.04, freq: 6, ws: 16, hs: 10 }), 0, -0.04, 0.34);       // chest ruff
  const hd = new THREE.Group(); hd.position.set(0, 0.1, 0.46); bd.add(hd);
  add(blob(0.12, 0.11, 0.13, hcFur, { amp: 0.04, freq: 6, ws: 22, hs: 14 }), 0, 0, 0.06, hd);
  add(blob(0.06, 0.05, 0.06, hcFur2, { amp: 0.02, ws: 12, hs: 8 }), 0, -0.03, 0.17, hd);             // muzzle
  add(sphere(0.022, hcPink, 8, 6), 0, 0.0, 0.225, hd);                                              // nose
  for (const sd of [-1, 1]) {
    const ear = cone(0.055, 0.17, hcFur, 6); ear.rotation.z = -sd * 0.22; ear.rotation.x = -0.12; add(ear, sd * 0.07, 0.09, 0.0, hd);
    const inn = cone(0.032, 0.11, hcPink, 6); inn.rotation.z = -sd * 0.22; inn.rotation.x = -0.12; add(inn, sd * 0.07, 0.095, 0.02, hd);
    const horn = cone(0.016, 0.07, hcSpine, 5); horn.rotation.z = -sd * 0.9; add(horn, sd * 0.115, 0.03, 0.02, hd);                   // cheek horns
    const ey = sphere(0.03, hcEye, 10, 8); ey.castShadow = false; ey.scale.set(1, 1.15, 0.6); add(ey, sd * 0.062, 0.03, 0.14, hd);
    const fang = cone(0.011, 0.07, toothMat, 5); fang.rotation.x = Math.PI; add(fang, sd * 0.032, -0.06, 0.19, hd);
    const f2 = cone(0.007, 0.035, toothMat, 5); add(f2, sd * 0.02, -0.075, 0.2, hd);
  }
  const jaw = new THREE.Group(); jaw.position.set(0, -0.05, 0.1); hd.add(jaw); add(blob(0.04, 0.02, 0.07, hcPink, { amp: 0.01, ws: 10, hs: 6 }), 0, -0.01, 0.07, jaw);
  for (let i = 0; i < 22; i++) {                                                                     // spines, random on the back, no mirroring
    const z = 0.4 - Math.random() * 0.85, sp = cone(0.014 + Math.random() * 0.012, 0.07 + Math.random() * 0.1, hcSpine, 5);
    sp.position.set((Math.random() - 0.5) * 0.14, 0.12 + (z > 0.15 ? 0.04 : 0), z); sp.rotation.x = -0.4 - Math.random() * 0.3; sp.rotation.z = (Math.random() - 0.5) * 0.5; bd.add(sp);
  }
  const t1 = new THREE.Group(); t1.position.set(0, 0.06, -0.4); bd.add(t1);
  t1.add(taperTube([V3(0, 0, 0), V3(0, 0.08, -0.14), V3(0, 0.22, -0.26)], 0.055, 0.05, hcFur, { seg: 10, rad: 8 }));
  const t2 = new THREE.Group(); t2.position.set(0, 0.22, -0.26); t1.add(t2);
  t2.add(taperTube([V3(0, 0, 0), V3(0, 0.1, -0.1), V3(0, 0.24, -0.1)], 0.05, 0.03, hcFur, { seg: 10, rad: 8 }));
  for (let i = 0; i < 6; i++) { const sp = cone(0.014, 0.08, hcSpine, 5); sp.position.set((Math.random() - 0.5) * 0.05, 0.1 + i * 0.03, -0.1 + (Math.random() - 0.5) * 0.04); sp.rotation.set(-0.7 - Math.random() * 0.4, 0, (Math.random() - 0.5) * 0.8); t2.add(sp); }
  const legs = [];
  for (const [sx, sz, front] of [[-1, 1, true], [1, 1, true], [-1, -1, false], [1, -1, false]]) {
    const up = new THREE.Group(); up.position.set(sx * 0.1, -0.04, sz * (front ? 0.3 : -0.26) * (front ? 1 : -1)); bd.add(up);
    up.add(cylLeg(front ? 0.04 : 0.06, 0.032, front ? 0.22 : 0.2, hcFur));
    const kn = new THREE.Group(); kn.position.y = front ? -0.22 : -0.2; up.add(kn); kn.add(cylLeg(0.03, 0.022, 0.2, hcFur));
    const ft = new THREE.Group(); ft.position.y = -0.2; kn.add(ft);
    const paw = blob(0.045, 0.028, 0.06, hcFur2, { amp: 0.01, ws: 10, hs: 6 }); paw.position.set(0, -0.01, 0.03); ft.add(paw);
    for (let k = -1; k <= 1; k++) { const c = cone(0.008, 0.045, clawMat, 5); c.position.set(k * 0.02, -0.02, 0.085); c.rotation.x = Math.PI * 0.5 + 0.5; ft.add(c); }
    legs.push({ up, kn, ft, front, sx });
  }
  return { g, bd, hd, jaw, legs, tail: [t1, t2] };
}

function animHellcat(m, t, mv, crouch, air, open) {
  const ph = t * 16 + m.ph0, bob = Math.abs(Math.sin(ph)) * 0.03 * mv;
  m.bd.position.y = 0.36 - crouch * 0.12 + bob; m.bd.rotation.x = crouch * 0.12 - (air ? 0.15 : 0);
  m.legs.forEach((L, i) => {
    const off = (i === 0 || i === 3) ? 0 : Math.PI, p = ph + off, sw = Math.sin(p), lift = Math.max(0, Math.cos(p));
    if (air) { L.up.rotation.x = L.front ? -0.9 : 0.9; L.kn.rotation.x = L.front ? 0.3 : 0.9; L.ft.rotation.x = 0; }
    else { L.up.rotation.x = (L.front ? 0.1 : -0.35) - sw * 0.8 * mv + crouch * (L.front ? 0.5 : 0.7); L.kn.rotation.x = (L.front ? 0.2 : 0.8) + lift * 0.9 * mv + crouch * 0.4; L.ft.rotation.x = -(L.up.rotation.x + L.kn.rotation.x) * 0.6; }
  });
  m.hd.rotation.x = 0.08 + crouch * 0.1 - (air ? 0.3 : 0); m.jaw.rotation.x = 0.1 + open * 0.7 + (crouch ? Math.sin(t * 40) * 0.05 : 0);
  m.tail[0].rotation.set(0.1, Math.sin(t * (crouch ? 14 : 3) + m.ph0) * (crouch ? 0.5 : 0.3), 0); m.tail[1].rotation.set(0.1, Math.sin(t * 3.4 + m.ph0) * 0.4, 0);
}
const HC_S = 3.1;
const hc = Object.assign(buildHellcat(), { st: 'prowl', t: 0, cd: 2, side: 1, sideT: 2, h: 0, vx: 0, vz: 0, vy: 0, bit: false, mv: 0, ph0: 0, sink: 0, pounces: 0, flash: 0, spineN: 0 });
hc.g.scale.setScalar(HC_S); hc.g.visible = false; scene.add(hc.g);
hc.warn = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.1, 40), new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
hc.warn.rotation.x = -Math.PI / 2; hc.warn.visible = false; scene.add(hc.warn);
const hcSpikeM = new THREE.MeshStandardMaterial({ color: 0x2a1018, emissive: 0xff4a20, emissiveIntensity: 2.0, roughness: 0.4 });
function hellcatInit() {
  hc.g.visible = true; hc.st = 'prowl'; hc.t = 0; hc.cd = 2.2; hc.h = 0; hc.sink = 0; hc.pounces = 0; hc.warn.visible = false;
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 2); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = Math.PI;
}
function hellcatSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out;
  out.push({ c: hc.hd.getWorldPosition(V3()), r: 0.62, dmg: 34, head: true });
  out.push({ c: hc.bd.localToWorld(V3(0, 0.02, 0.2)), r: 0.95, dmg: 12, head: false });
  out.push({ c: hc.bd.localToWorld(V3(0, 0.02, -0.26)), r: 0.85, dmg: 9, head: false });
  return out;
}
function updateHellcat(dt) {
  const b = boss; if (b.dormant) return;
  hc.flash = Math.max(0, hc.flash - dt * 6);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 3.6); hc.sink = b.deathT; hc.warn.visible = false; b.moving = false; hc.st = 'dead';
    if (b.deathT < 0.95) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.12 + Math.random() * 0.1; spark(V3(b.pos.x + (Math.random() - 0.5) * 2.4, 0.4 + Math.random() * 1.6, b.pos.z + (Math.random() - 0.5) * 2.4), 1.0 + Math.random(), 0xff3a24); sfx.boom(0.6); } }
    if (!b.thud && b.deathT > 0.6) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; bigBlast(V3(b.pos.x, 1.0, b.pos.z)); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(1.4); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1e-3, enr = b.hp < b.max * 0.5, G = 18;
  if (enr && !b.p2 && cineT <= 0) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,120,30'; toast('HELLCAT // IT STOPS PLAYING', 2200); }
  if (cineT > 0) { hc.sink = 0; b.moving = false; b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 3)); return; }
  hc.sink = 0; if (player.hp <= 0) { b.moving = false; return; }
  const los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z); hc.mv = 0;
  if (hc.st !== 'pounce') b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * (hc.st === 'crouch' ? 10 : 6)));
  if (hc.st === 'prowl') {
    hc.sideT -= dt; if (hc.sideT <= 0) { hc.side = -hc.side; hc.sideT = 1.4 + Math.random() * 1.6; }
    const want = enr ? 5.5 : 7, rad = (dist - want) * 0.6, tx = -dz / dist * hc.side, tz = dx / dist * hc.side;
    let vx = tx * 0.9 + dx / dist * rad, vz = tz * 0.9 + dz / dist * rad; const vl = Math.hypot(vx, vz) || 1, sp = enr ? 8.5 : 6.5;
    if (!los) { steerDir(b.pos, _sd); vx = _sd.x; vz = _sd.z; }
    b.pos.x += vx / vl * sp * dt; b.pos.z += vz / vl * sp * dt; resolve(b.pos, 1.1); hc.mv = 1; b.moving = true;
    hc.cd -= dt;
    if (hc.cd <= 0 && los && dist > 3 && dist < 15) { hc.st = 'crouch'; hc.t = enr ? 0.55 : 0.8; sfx.charge(); }
  } else if (hc.st === 'crouch') {
    b.moving = false; hc.t -= dt; ringHint();
    hc.warn.visible = true; hc.warn.position.set(player.pos.x, 0.1, player.pos.z); const k = 1 - Math.max(0, hc.t) / (enr ? 0.55 : 0.8); hc.warn.scale.setScalar(1.6 - 0.5 * k); hc.warn.material.opacity = 0.2 + 0.5 * k;
    if (hc.t <= 0) { const hs = enr ? 19 : 15, T = Math.max(0.3, dist / hs); hc.vx = dx / dist * hs; hc.vz = dz / dist * hs; hc.vy = 0.5 * G * T; hc.st = 'pounce'; hc.h = 0.05; hc.bit = false; hc.warn.visible = false; sfx.roar(false); }
  } else if (hc.st === 'pounce') {
    b.moving = true; b.pos.x += hc.vx * dt; b.pos.z += hc.vz * dt; hc.h += hc.vy * dt; hc.vy -= G * dt; b.yaw = lerpAngle(b.yaw, Math.atan2(hc.vx, hc.vz), 1 - Math.exp(-dt * 20));
    if (!hc.bit && Math.hypot(player.pos.x - b.pos.x, player.pos.z - b.pos.z) < 2.3 && hc.h < 2.2) { hc.bit = true; sfx.bite(); camShake = 0.6; hurtPlayer(enr ? 24 : 18, b.pos.x, b.pos.z); }
    if (resolve(b.pos, 1.1) || hc.h <= 0) { hc.h = 0; hc.st = 'recover'; hc.t = enr ? 0.7 : 1.1; camShake = Math.max(camShake, 0.4); sfx.thud(0.5); hc.pounces++; }
  } else if (hc.st === 'recover') {
    b.moving = false; hc.t -= dt;                       // lying open: the window to hit its head
    if (hc.t <= 0) { if (enr && Math.random() < 0.55 && los) { hc.st = 'spines'; hc.t = 0.55; hc.spineN = 0; sfx.charge(); } else { hc.st = 'prowl'; hc.cd = (enr ? 0.8 : 1.5) + Math.random() * 0.8; } }
  } else if (hc.st === 'spines') {
    b.moving = false; hc.t -= dt;
    if (hc.t <= 0 && !hc.spineN) {
      hc.spineN = 1; const o = hc.bd.localToWorld(V3(0, 0.3, -0.5)), a0 = Math.atan2(player.pos.x - o.x, player.pos.z - o.z);
      for (let i = -3; i <= 3; i++) { const a = a0 + i * 0.16, m = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.5, 6), hcSpikeM); m.position.set(o.x, 1.2, o.z); m.rotation.x = Math.PI / 2; m.rotation.y = a; scene.add(m); projectiles.push({ m, v: V3(Math.sin(a) * 12, 0, Math.cos(a) * 12), life: 2.6, dmg: 8, col: 0xff5a20 }); }
      sfx.spit(1.0);
    }
    if (hc.t <= -0.5) { hc.st = 'prowl'; hc.cd = 0.8 + Math.random() * 0.6; }
  }
}
function poseHellcat(dt, t) {
  hc.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss, air = hc.st === 'pounce', crouch = hc.st === 'crouch' ? 1 : hc.st === 'spines' ? 0.4 : 0, open = (hc.st === 'recover' || hc.st === 'pounce' ? 1 : 0.2);
  hc.mv += ((hc.st === 'prowl' ? 1 : 0) - hc.mv) * Math.min(1, dt * 10);
  hc.g.position.set(b.pos.x, hc.h - hc.sink * 0.6, b.pos.z); hc.g.rotation.set(air ? -0.35 : 0, b.yaw, hc.sink * 1.5, 'YXZ'); hc.g.scale.setScalar(HC_S * (1 + hc.flash * 0.04));
  animHellcat(hc, t, hc.mv, crouch, air, open);
}


/* ----------------------------------------------------------------- SHELLBACK
   Reference sheet VT-02: an upright snapping-turtle with a rifle.  A grunt, but armoured: the shell on its back shrugs off almost everything,
   the chest takes reduced damage, only the head is soft.  It stands off at range and fires short bursts after a visible raise of the rifle. */
const SHELLBACK_FROM = 10;
const shellbacks = [];
const sbSkin = makeSkin({ flesh: 0x2e3320, bone: 0x6b6b3a, scale: 16, bias: 0.12, width: 0.07, glow: 0.0, rough: 0.5, bump: 1.1 });
const sbShell = makeSkin({ flesh: 0x23261a, bone: 0x55552a, scale: 8, bias: 0.15, width: 0.08, glow: 0.0, rough: 0.55, bump: 1.2 });
const sbWood = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.7, emissive: 0x120c06, emissiveIntensity: 0.5 });
const sbIron = new THREE.MeshStandardMaterial({ color: 0x33281e, roughness: 0.45, metalness: 0.5 });
const sbSlime = new THREE.MeshStandardMaterial({ color: 0x6b6b3a, roughness: 0.2, emissive: 0x23280a, emissiveIntensity: 0.8 });
const sbBullet = new THREE.MeshBasicMaterial({ color: 0xffc860, toneMapped: false });
const sbTemplate = (() => {
  const g = new THREE.Group(), body = new THREE.Group(); body.name = 'body'; g.add(body);
  const at = (o, x, y, z, p = body) => { o.position.set(x, y, z); p.add(o); return o; };
  at(blob(0.14, 0.17, 0.13, sbSkin, { amp: 0.06, freq: 5, ws: 22, hs: 16 }), 0, 0.31, 0.0);                       // torso
  at(blob(0.12, 0.09, 0.11, sbSkin, { amp: 0.05, freq: 5, ws: 18, hs: 12 }), 0, 0.17, 0.0);                      // pelvis
  const shell = at(blob(0.19, 0.2, 0.25, sbShell, { amp: 0.07, freq: 3.5, ws: 30, hs: 20 }), 0, 0.34, -0.13); shell.rotation.x = -0.35;   // the dome on its back
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, sp = cone(0.014 + Math.random() * 0.01, 0.04 + Math.random() * 0.05, sbSkin, 5); at(sp, Math.sin(a) * 0.17, 0.34 + Math.cos(a) * 0.19 - 0.02, -0.17 - Math.abs(Math.cos(a)) * 0.07); sp.rotation.x = -1.3; sp.rotation.z = -Math.sin(a) * 1.0; }
  for (let i = 0; i < 6; i++) { const ridge = taperTube([V3(Math.sin(i * 0.9) * 0.1, 0.5, -0.2), V3(Math.sin(i * 0.9) * 0.15, 0.4, -0.3), V3(Math.sin(i * 0.9) * 0.14, 0.28, -0.35)], 0.012, 0.008, sbSkin, { seg: 8, rad: 5 }); body.add(ridge); }
  at(cone(0.03, 0.14, sbSkin, 6), 0, 0.12, -0.12).rotation.x = -2.0;                                              // stub tail
  const head = new THREE.Group(); head.position.set(0, 0.5, 0.08); body.add(head); head.name = 'head';
  head.add(blob(0.075, 0.065, 0.1, sbSkin, { amp: 0.05, freq: 5, ws: 18, hs: 14 }));
  at(blob(0.05, 0.03, 0.06, sbSkin, { amp: 0.02, ws: 10, hs: 8 }), 0, 0.02, 0.1, head);
  const hook = cone(0.03, 0.06, sbIron, 6); hook.rotation.x = Math.PI * 0.7; at(hook, 0, 0.01, 0.15, head);        // the beak hooks down
  const jaw = new THREE.Group(); jaw.position.set(0, -0.025, 0.03); head.add(jaw); jaw.name = 'jaw';
  at(blob(0.055, 0.025, 0.085, sbSkin, { amp: 0.02, ws: 10, hs: 8 }), 0, -0.015, 0.06, jaw);
  for (let k = 0; k < 6; k++) { const t = cone(0.008, 0.035, toothMat, 5); at(t, (k % 3 - 1) * 0.03, 0.0, 0.03 + (k > 2 ? 0.07 : 0), jaw); }
  for (const sd of [-1, 1]) at(new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshStandardMaterial({ color: 0x0a0804, emissive: 0x6a5a10, emissiveIntensity: 0.9 })), sd * 0.05, 0.03, 0.06, head);
  for (let k = 0; k < 4; k++) at(new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 5), sbSlime), (k - 1.5) * 0.02, -0.06, 0.1, head).scale.y = 2.2;   // slime hangs from the jaw
  for (const sd of [-1, 1]) {
    const hip = new THREE.Group(); hip.name = 'hip' + (sd > 0 ? 1 : 0); hip.position.set(sd * 0.09, 0.2, 0.0); body.add(hip);
    hip.add(taperTube([V3(0, 0, 0), V3(sd * 0.01, -0.07, 0.02), V3(0, -0.14, 0.01)], 0.06, 0.05, sbSkin, { seg: 10, rad: 9 }));
    const kn = new THREE.Group(); kn.name = 'kn' + (sd > 0 ? 1 : 0); kn.position.set(0, -0.14, 0.01); hip.add(kn); kn.add(blob(0.055, 0.05, 0.055, sbSkin, { amp: 0.05, ws: 12, hs: 8 }));
    kn.add(taperTube([V3(0, 0, 0), V3(0, -0.07, -0.01), V3(0, -0.13, 0.0)], 0.05, 0.04, sbSkin, { seg: 8, rad: 8 }));
    const ft = new THREE.Group(); ft.position.set(0, -0.13, 0); kn.add(ft); at(blob(0.055, 0.025, 0.08, sbSkin, { amp: 0.04, ws: 12, hs: 8 }), 0, -0.01, 0.04, ft);
    for (let k = -1; k <= 1; k++) { const c = cone(0.011, 0.05, sbIron, 5); c.rotation.x = Math.PI / 2 + 0.2; at(c, k * 0.03, -0.015, 0.1, ft); }
  }
  const rifle = new THREE.Group(); rifle.name = 'rifle'; rifle.position.set(0.02, 0.33, 0.14); body.add(rifle);                 // an old rifle: bone, iron, wrapped cloth
  const bx = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); rifle.add(o); return o; };
  bx(0.03, 0.04, 0.2, sbWood, 0, 0, -0.02); bx(0.025, 0.03, 0.12, sbWood, 0, -0.01, -0.17); bx(0.02, 0.02, 0.26, sbIron, 0, 0.01, 0.2); bx(0.026, 0.07, 0.035, sbIron, 0, -0.05, 0.03).rotation.x = 0.25;
  { const cl = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8), sbWood); cl.rotation.x = Math.PI / 2; cl.position.set(0, 0.0, 0.08); rifle.add(cl); }
  const muz = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0, toneMapped: false })); muz.position.set(0, 0.01, 0.35); muz.name = 'muz'; rifle.add(muz);
  for (const sd of [-1, 1]) {                                                                                      // arms hold the rifle: right on the grip, left under the stock
    const sh = new THREE.Group(); sh.position.set(sd * 0.15, 0.4, 0.04); body.add(sh); sh.add(blob(0.05, 0.05, 0.05, sbSkin, { amp: 0.04, ws: 10, hs: 8 }));
    const tgt = sd > 0 ? V3(0.02, 0.28, 0.13) : V3(-0.0, 0.3, 0.2), loc = tgt.clone().sub(sh.position);
    sh.add(taperTube([V3(0, 0, 0), V3(sd * 0.05, -0.05, 0.05).lerp(loc, 0.4), loc], 0.045, 0.035, sbSkin, { seg: 10, rad: 8 }));
    for (let k = -1; k <= 1; k++) { const c = cone(0.008, 0.035, sbIron, 5); c.position.copy(loc).add(V3(k * 0.016, 0.0, 0.03)); c.rotation.x = Math.PI / 2; sh.add(c); }
  }
  g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
  return g;
})();
function spawnShellback(c) {
  const g = sbTemplate.clone(true); g.scale.setScalar(2.9);
  const s = { g, pos: V3(c.x, 0, c.z), hp: 170, st: 'walk', t: 0, cd: 1.5 + Math.random() * 2, yaw: Math.random() * 6.28, flash: 0, ph: Math.random() * 6.28, aim: 0, burst: 0, bt: 0,
              body: g.getObjectByName('body'), head: g.getObjectByName('head'), jaw: g.getObjectByName('jaw'), rifle: g.getObjectByName('rifle'), muz: g.getObjectByName('muz'), mv: 0, side: Math.random() < 0.5 ? 1 : -1, sideT: 1 };
  s.hips = [0, 1].map(i => g.getObjectByName('hip' + i)); s.knees = [0, 1].map(i => g.getObjectByName('kn' + i));
  g.position.copy(s.pos); scene.add(g); shellbacks.push(s); return s;
}
function killShellback(s, silent) {
  const c = V3(s.pos.x, 1.0, s.pos.z);
  for (let i = 0; i < 6; i++) spark(c.clone().add(V3((Math.random() - 0.5) * 1.0, Math.random() * 0.9, (Math.random() - 0.5) * 1.0)), 0.8, 0xb8c050);
  scene.remove(s.g); shellbacks.splice(shellbacks.indexOf(s), 1);
  if (!silent) { kills++; addScore(220); if (player.boost > 0) gib(s.pos, 1.2); else sfx.thud(); }
}
function shellbackShoot(s) {
  const o = s.rifle.localToWorld(V3(0, 0.01, 0.36)); const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), sbBullet); m.position.copy(o);
  const dir = V3(player.pos.x - o.x, 1.2 - o.y, player.pos.z - o.z).normalize(); dir.x += (Math.random() - 0.5) * 0.07; dir.y += (Math.random() - 0.5) * 0.05; dir.z += (Math.random() - 0.5) * 0.07; dir.normalize();
  scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(19), life: 2.2, dmg: 7, col: 0xffc860 }); sfx.rifle(0.7); s.muz.material.opacity = 1;
}
function updateShellbacks(dt, t) {
  const play = player.hp > 0 && state === 'play';
  for (const s of shellbacks) {
    s.flash = Math.max(0, s.flash - dt * 6); s.muz.material.opacity = Math.max(0, s.muz.material.opacity - dt * 14);
    if (flinching(s, dt, s.g, 'walker', { tilt: 0.16 })) continue;
    const dx = player.pos.x - s.pos.x, dz = player.pos.z - s.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    let want = Math.atan2(dx, dz), mv = 0;
    if (play && dist < 32) {
      const los = losClear(s.pos.x, s.pos.z, player.pos.x, player.pos.z); s.cd -= dt;
      if (s.st === 'walk') {
        s.sideT -= dt; if (s.sideT <= 0) { s.side = -s.side; s.sideT = 1.5 + Math.random() * 2; }
        let vx = 0, vz = 0;
        if (dist > 12 || !los) { steerDir(s.pos, _sd); vx = _sd.x; vz = _sd.z; }
        else if (dist < 6) { vx = -dx / dist; vz = -dz / dist; }
        else { vx = -dz / dist * s.side * 0.6; vz = dx / dist * s.side * 0.6; }                                  // a slow sidestep while it waits
        if (vx || vz) { s.pos.x += vx * 2.1 * dt; s.pos.z += vz * 2.1 * dt; resolve(s.pos, 0.6); mv = 1; if (dist > 12 || !los) want = Math.atan2(vx, vz); }
        for (const o of shellbacks) if (o !== s) { const ox = s.pos.x - o.pos.x, oz = s.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 1.3 && od > 1e-3) { s.pos.x += ox / od * (1.3 - od) * 0.5; s.pos.z += oz / od * (1.3 - od) * 0.5; } }
        if (s.cd <= 0 && los && dist < 15 && dist > 3) { s.st = 'aim'; s.t = 0.55; sfx.squeak(0.4); }
      } else if (s.st === 'aim') {
        s.t -= dt; s.aim = Math.min(1, s.aim + dt * 6);
        if (s.t <= 0) { s.st = 'burst'; s.burst = 3; s.bt = 0; }
      } else if (s.st === 'burst') {
        s.bt -= dt; if (s.bt <= 0 && s.burst > 0) { shellbackShoot(s); s.burst--; s.bt = 0.16; }
        if (s.burst <= 0 && s.bt <= -0.25) { s.st = 'walk'; s.cd = 2.0 + Math.random() * 1.2; }
      }
    }
    if (s.st === 'walk') s.aim = Math.max(0, s.aim - dt * 4);
    let da = want - s.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); s.yaw += da * (1 - Math.exp(-dt * (s.st === 'walk' ? 5 : 9)));
    s.mv += (mv - s.mv) * Math.min(1, dt * 8);
    s.g.position.set(s.pos.x, 0, s.pos.z); s.g.rotation.set(0, s.yaw, 0, 'YXZ'); s.g.scale.setScalar(2.9 * (1 + s.flash * 0.05));
    const ph = t * 5 + s.ph, sw = Math.sin(ph);
    s.body.position.y = Math.abs(sw) * 0.012 * s.mv; s.body.rotation.x = 0.1 + s.aim * 0.05; s.body.rotation.z = sw * 0.04 * s.mv;
    s.hips.forEach((h, i) => { const f = i ? -sw : sw; h.rotation.x = f * 0.5 * s.mv; s.knees[i].rotation.x = Math.max(0, -f) * 0.7 * s.mv; });
    s.head.rotation.x = 0.1 - s.aim * 0.15; s.jaw.rotation.x = 0.12 + (s.st === 'burst' ? 0.5 : 0) + Math.sin(t * 2 + s.ph) * 0.03;
    s.rifle.rotation.x = -0.35 * (1 - s.aim) + (s.st === 'burst' ? -0.06 * Math.max(0, s.bt) * 10 : 0); s.rifle.position.y = 0.33 + 0.02 * (1 - s.aim);
  }
}

/* ------------------------------------------------------------------ damage */
let hdT = 0;
let ringHintT = 0; function ringHint() { const n = performance.now(); if (n - ringHintT > 9000) { ringHintT = n; toast('RED RING = IMPACT ZONE  //  GET OUT', 1500); } }
function hitDir(sx, sz) {   /* red wedge on the screen edge pointing at whatever hurt you */
  const el = $('hd'); if (!el || sx === undefined) return; const dx = sx - player.pos.x, dz = sz - player.pos.z, fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  el.style.transform = `rotate(${Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz)}rad)`; el.style.transition = 'none'; el.style.opacity = 1; void el.offsetWidth; el.style.transition = 'opacity 1.1s ease-out'; el.style.opacity = 0;
}
function hurtPlayer(n, sx, sz) {
  if (player.hp <= 0 || state !== 'play' || cineT > 0 || exitT > 0) return; hitDir(sx, sz); hurtFace(sx, sz);
  let d = Math.max(1, Math.round(n * DIFFS[diffKey].dmg));
  if (player.armor > 0) { const soak = Math.min(player.armor, Math.round(d * 0.6)); player.armor -= soak; d -= soak; if (player.armor <= 0) toast('ARMOR BROKEN', 1200); }   // armor takes 60% of every blow until it is gone
  player.hp = Math.max(0, player.hp - d); dmgA = 1; sfx.hurt();
  if (player.hp <= 0) { overT = 1.3; }
}
function damageBoss(n, head) {
  if (boss.dead) return;
  boss.hp = Math.max(0, boss.hp - n); boss.hit = 1;
  if (boss.hp <= 0) {
    boss.dead = true; boss.deathT = 0; boss.thud = false; sfx.roar(true, BOSS_VOICE[BK] || 1); camShake = 0.6; bossDrop(boss.pos, true);
    for (const s of [...skitters]) killSkitter(s, true);
  }
}
function hitmarker(head) {
  const hm = $('hm'); hm.className = 'on' + (head ? ' head' : ''); clearTimeout(hitmarker._t); hitmarker._t = setTimeout(() => { hm.className = ''; }, 90);
}

/* ---------------------------------------------------------- player shooting */
const _o = V3(), _dd = V3(), _mpos = V3();
function bossSpheres() {
  if (isWorm) return wormSpheres(); if (isMany) return manySpheres(); if (isWidow) return widowSpheres(); if (isChoir) return choirSpheres(); if (isWarden) return wardenSpheres(); if (isHellcat) return hellcatSpheres(); if (isDragon) return dragonSpheres(); if (isLevi) return lvSpheres(); if (isBaron) return baronSpheres(); if (isTitan) return titanSpheres();
  const out = [];
  const add = (obj, loc, r, dmg, hd = false) => { const c = V3(); if (loc) { c.copy(loc); obj.localToWorld(c); } else obj.getWorldPosition(c); out.push({ c, r, dmg, head: hd }); };
  add(head, V3(0, 0.05, 0.1), 0.5, 30, true); add(chest, null, 0.78, 12); add(pelvis, null, 0.58, 10);
  legs.forEach(l => add(l.knee, null, 0.32, 7)); arms.forEach(a => add(a.elbow, null, 0.26, 8)); add(gunRoot, V3(0, 0, 0.6), 0.4, 6);
  return out;
}
function shootPlayer() { shotsF++; sfx.shot(); vmKick = 1; vmFlashT = 1; vmFlash.scale.setScalar(0.4); traceShot(0.008, 0.7); }
function traceShot(spread, scale, o2, d2) {
  if (o2) { _o.copy(o2); _dd.copy(d2); } else {
  camera.getWorldPosition(_o); camera.getWorldDirection(_dd);
  _dd.x += (Math.random() - 0.5) * spread; _dd.y += (Math.random() - 0.5) * spread; _dd.z += (Math.random() - 0.5) * spread; _dd.normalize(); }
  scale *= power();
  if (hugOn) { const h0 = hugOn; h0.hp -= 30 * scale; h0.flash = 1; shotsH++; hitmarker(true); sfx.hit(true); if (h0.hp <= 0) killHugger(h0, false); return; }   // blind: every shot lands on the thing on your face
  let best = { t: 60, kind: null };
  { const t = rayWorld(_o, _dd, 60); if (t < best.t) best = { t, kind: 'wall' }; }
  for (const e of infected) if (!e.dead && state === 'play') { if (e.state === 'patrol' && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 20) alertInfected(e); }
  for (const e of infected) if (!e.dead) for (const sp of infectedSpheres(e)) { const t = raySphere(_o, _dd, sp.c, sp.r); if (t < best.t) best = { t, kind: 'inf', e, dmg: sp.dmg, head: sp.head }; }
  if (!boss.dead && !boss.dormant) for (const s of bossSpheres()) { const t = raySphere(_o, _dd, s.c, s.r); if (t < best.t) best = { t, kind: 'boss', dmg: s.dmg, head: s.head, arm: s.arm }; }
  if (gStage === 'mid' && !brute.dead) for (const s of bruteSpheres()) { const t = raySphere(_o, _dd, s.c, s.r); if (t < best.t) best = { t, kind: 'brute', dmg: s.dmg, head: s.head }; }
  if (gStage === 'mid') for (const s of fogSpheres()) { const t = raySphere(_o, _dd, s.c, s.r); if (t < best.t) best = { t, kind: 'fog', dmg: s.dmg, head: s.head }; }
  for (const sk of skitters) {
    const kk = Math.cos(Math.PI * (sk.cl || 0)), by = sk.g.position.y, hc = V3(0, 0.52 * kk, 0.38).applyAxisAngle(UP, sk.yaw); hc.x += sk.pos.x; hc.z += sk.pos.z; hc.y += by; const bc = V3(sk.pos.x, by + 0.45 * kk, sk.pos.z);
    const th = raySphere(_o, _dd, hc, 0.26), tb = raySphere(_o, _dd, bc, 0.48);
    if (th < best.t) best = { t: th, kind: 'skit', sk, dmg: 36, head: true };
    else if (tb < best.t) best = { t: tb, kind: 'skit', sk, dmg: 14, head: false };
  }
  for (const sl of sloughs) {
    const sn = V3(0, 0.45, 0.75 * 1.5).applyAxisAngle(UP, sl.yaw); sn.x += sl.pos.x; sn.z += sl.pos.z; sn.y = 0.62 - 0.35 * sl.aim * -1;
    const th = raySphere(_o, _dd, sn, 0.3), tb = raySphere(_o, _dd, V3(sl.pos.x, 0.6, sl.pos.z), 0.8);
    if (th < best.t) best = { t: th, kind: 'slough', sl, dmg: 34, head: true }; else if (tb < best.t) best = { t: tb, kind: 'slough', sl, dmg: 15, head: false };
  }
  for (const sb of shellbacks) {
    const hd = V3(0, 0.5 * 2.9, 0.1 * 2.9).applyAxisAngle(UP, sb.yaw); hd.x += sb.pos.x; hd.z += sb.pos.z;
    const th = raySphere(_o, _dd, hd, 0.3), tb = raySphere(_o, _dd, V3(sb.pos.x, 0.95, sb.pos.z), 0.62);
    if (th < best.t) best = { t: th, kind: 'sback', sb, dmg: 32, head: true };
    else if (tb < best.t) { const fx = Math.sin(sb.yaw), fz = Math.cos(sb.yaw), ox = _o.x - sb.pos.x, oz = _o.z - sb.pos.z, front = (fx * ox + fz * oz) / (Math.hypot(ox, oz) || 1) > 0.25; best = { t: tb, kind: 'sback', sb, dmg: front ? 11 : 3.5, head: false, armor: !front }; }
  }
  for (const hg of huggers) { const t = raySphere(_o, _dd, V3(hg.pos.x, hg.h + 0.2, hg.pos.z), 0.34); if (t < best.t) best = { t, kind: 'hug', hg, dmg: 30, head: true }; }
  for (const od of oddities) { const h = oddRay(od, _o, _dd); if (h.t < best.t) best = { t: h.t, kind: 'odd', od, dmg: h.dmg, head: h.head, armor: h.armor }; }
  for (const b of barrels) if (b.alive) { const t = raySphere(_o, _dd, V3(b.x, 0.5, b.z), 0.5); if (t < best.t) best = { t, kind: 'barrel', b, dmg: 12 }; }
  if (best.dmg) best.dmg *= scale;
  const hit = _o.clone().addScaledVector(_dd, best.t); if (best.kind === 'wall') secretShot(hit, _dd);
  vmMuzzle.getWorldPosition(_mpos); tracer(_mpos, hit);
  const steel = (best.od && ODD[best.od.kind].robot) || (best.kind === 'brute' && MK === 5);
  if (steel) { spark(hit, best.head ? 0.6 : 0.4, 0xffc860); if (Math.random() < 0.3) sfx.ricochet(); }
  else if (best.kind && best.kind !== 'wall' && best.kind !== 'barrel' && !best.armor && !(best.od && ODD[best.od.kind].still)) bloodHit(hit, _dd, (best.dmg || 10) / 18, best.kind === 'slough' || best.kind === 'hug' ? 'green' : best.kind === 'fog' ? 'pale' : 'red');
  if (best.kind === 'boss') {
    if (isMany && best.arm >= 0) manyArmHit(best.arm, best.dmg); damageBoss(best.dmg, best.head); shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, best.head ? 0.7 : 0.45, 0xff4a30);
  } else if (best.kind === 'fog') {
    damageFog(best.dmg); shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, best.head ? 0.7 : 0.45, 0xc8d2cf);
  } else if (best.kind === 'brute') {
    damageBrute(best.dmg, best.head); shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, best.head ? 0.7 : 0.45, 0xff4a30);
  } else if (best.kind === 'inf') {
    const e = best.e; e.hp -= best.dmg; e.flash = 1; shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, best.head ? 0.7 : 0.45, 0xff2a1a);
    alertInfected(e); if (e.hp <= 0) killInfected(e);
  } else if (best.kind === 'skit') {
    best.sk.hp -= best.dmg; best.sk.flash = 1; shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, 0.5, 0xff4a30);
    if (best.sk.hp <= 0) killSkitter(best.sk, false);
  } else if (best.kind === 'sback') {
    best.sb.hp -= best.dmg; best.sb.flash = 1; shotsH++; hitmarker(best.head); sfx.hit(best.head); if (best.armor) sfx.ricochet(); spark(hit, best.armor ? 0.7 : 0.5, best.armor ? 0xffe090 : 0xb8c050); if (best.sb.hp <= 0) killShellback(best.sb, false);
  } else if (best.kind === 'odd') {
    shotsH++; hitmarker(best.head); sfx.hit(best.head); if (best.armor) sfx.ricochet(); spark(hit, best.head ? 0.7 : 0.45, best.od.kind === 'crab' ? 0xc0a8ff : best.od.kind === 'cube' ? 0xb8c94a : 0xc85040); hurtOdd(best.od, best.dmg);
  } else if (best.kind === 'slough') {
    best.sl.hp -= best.dmg; best.sl.flash = 1; shotsH++; hitmarker(best.head); sfx.hit(best.head); spark(hit, 0.5, 0xb8d83a); if (best.sl.hp <= 0) killSlough(best.sl, false);
  } else if (best.kind === 'hug') {
    best.hg.hp -= best.dmg; best.hg.flash = 1; shotsH++; hitmarker(true); sfx.hit(true); spark(hit, 0.5, 0xc8ff30); if (best.hg.hp <= 0) killHugger(best.hg, false);
  } else if (best.kind === 'barrel') { spark(hit, 0.5, 0xffb040); best.b.hp -= best.dmg; if (best.b.hp <= 0) explodeBarrel(best.b); shotsH++; hitmarker(false); }
  else if (best.kind === 'wall') spark(hit, 0.3, 0xffd0a0);
  return best;
}

/* =========================================================================
   WEAPONS: PULSE RIFLE / SCATTER GUN / ARC CASTER, ammo, reload, pickups
   ========================================================================= */
const cellBlue = em(0x40c8ff, 2.2), coilBlue = em(0x40c8ff, 1.6), shellRed = new THREE.MeshStandardMaterial({ color: 0xb02418, roughness: 0.5 }), brassM = new THREE.MeshStandardMaterial({ color: 0xc89a3c, metalness: 0.8, roughness: 0.35 });
const oliveM = new THREE.MeshStandardMaterial({ color: 0x4a5a2c, metalness: 0.4, roughness: 0.55 }), oliveD = new THREE.MeshStandardMaterial({ color: 0x2c3a1c, metalness: 0.5, roughness: 0.6 }), yellowM = new THREE.MeshStandardMaterial({ color: 0xdcb41c, metalness: 0.3, roughness: 0.5 }), steelM = new THREE.MeshStandardMaterial({ color: 0xb8bcc8, metalness: 0.9, roughness: 0.25 });
function gunKit() {
  const gun = new THREE.Group(); gun.visible = false; vm.add(gun);
  const add = (m, x, y, z) => { m.castShadow = false; m.position.set(x, y, z); gun.add(m); return m; };
  const bx = (w, h, d, mat, x, y, z) => add(box(w, h, d, mat), x, y, z);
  const cz = (r0, r1, len, mat, x, y, z, seg = 14) => { const g = new THREE.CylinderGeometry(r1, r0, len, seg); g.rotateX(Math.PI / 2); return add(mesh(g, mat), x, y, z); };
  const ball = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = mesh(new THREE.SphereGeometry(r, 12, 9), mat); m.scale.set(sx, sy, sz); return add(m, x, y, z); };
  const limb = (r0, r1, mat, a, b) => { const l = new Limb(r0, r1, mat, 10); l.set(a, b); l.m.castShadow = false; gun.add(l.g); return l; };
  const torus = (R, r, mat, x, y, z) => add(mesh(new THREE.TorusGeometry(R, r, 8, 22), mat), x, y, z);
  return { gun, add, bx, cz, ball, limb, torus };
}
/* hands: bare forearm-to-fingertip skin under fingerless leather gloves, and a creased jacket sleeve */
function handCanvas(base, draw) { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); let n = 5; const R = () => (n = (n * 16807) % 2147483647) / 2147483647; x.fillStyle = base; x.fillRect(0, 0, 256, 256); draw(x, R); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
const gloveSpeck = (x, R, n, cols, r) => { for (let i = 0; i < n; i++) { x.fillStyle = cols[(R() * cols.length) | 0]; x.beginPath(); x.arc(R() * 256, R() * 256, 0.6 + R() * r, 0, 7); x.fill(); } };
const handSkinM = new THREE.MeshStandardMaterial({ map: handCanvas('#b98066', (x, R) => { gloveSpeck(x, R, 1500, ['rgba(150,80,62,.22)', 'rgba(215,160,130,.22)', 'rgba(120,70,60,.14)'], 4); x.strokeStyle = 'rgba(110,60,48,.3)'; for (let i = 0; i < 70; i++) { const a = R() * 256, b = R() * 256; x.lineWidth = 0.7; x.beginPath(); x.moveTo(a, b); x.lineTo(a + 3 + R() * 14, b + (R() - 0.5) * 5); x.stroke(); } }), color: 0xc0ada4, roughness: 0.66, metalness: 0 });
const gloveTex = handCanvas('#342a22', (x, R) => { gloveSpeck(x, R, 2600, ['rgba(16,11,8,.45)', 'rgba(96,78,62,.25)'], 1.3); x.strokeStyle = 'rgba(200,180,150,.55)'; x.lineWidth = 1.6; x.setLineDash([6, 5]); for (const y of [30, 226]) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y); x.stroke(); } });
const gloveLeatherM = new THREE.MeshStandardMaterial({ map: gloveTex, bumpMap: gloveTex, bumpScale: 0.6, roughness: 0.55, metalness: 0.08 });
const sleeveTex = handCanvas('#4c5238', (x, R) => { gloveSpeck(x, R, 3000, ['rgba(30,34,22,.5)', 'rgba(120,128,92,.3)'], 1.8); x.strokeStyle = 'rgba(25,28,18,.5)'; for (let i = 0; i < 24; i++) { x.lineWidth = 1 + R() * 3; const y = R() * 256, a = R() * 256; x.beginPath(); x.moveTo(a, y); x.quadraticCurveTo(a + 30, y + (R() - 0.5) * 30, a + 60 + R() * 60, y + (R() - 0.5) * 16); x.stroke(); } });
const sleeveClothM = new THREE.MeshStandardMaterial({ map: sleeveTex, bumpMap: sleeveTex, bumpScale: 1.2, color: 0x8c8c8c, roughness: 0.92, metalness: 0 });
/* a tapered, smoothly shaded length between two points; folds > 0 wrinkles it like cloth */
function handPart(k, a, b, r0, r1, mat, folds = 0) {
  const d = b.clone().sub(a), len = d.length(), g = new THREE.CylinderGeometry(r1, r0, len, 22, folds ? 24 : 6, true), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = y / len + 0.5, t = Math.atan2(z, x); const m = folds ? 1 + folds * (Math.sin(u * 34 + Math.sin(t * 2) * 2.2) * 0.6 + Math.sin(u * 17 - t * 3) * 0.4) : 1 + 0.07 * Math.sin(u * Math.PI); p.setXYZ(i, x * m, y, z * m); }
  g.computeVertexNormals(); const o = mesh(g, mat); o.castShadow = false; o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize()); k.gun.add(o); return o;
}
function handPad(k, x, y, z, r, sx, sy, sz, mat, ry = 0) { const o = mesh(new THREE.SphereGeometry(r, 22, 16), mat); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = false; k.gun.add(o); return o; }
/* a finger: one smooth curve through the joints, gloved to the middle knuckle, bare beyond it, with a nail */
function handFinger(k, pts, r) {
  const curve3 = new THREE.CatmullRomCurve3(pts.map(p => V3(...p))), N = 12, at = i => curve3.getPoint(i / N), rad = u => r * (1.04 - u * 0.3 + 0.04 * Math.max(0, Math.cos((u * (pts.length - 1) % 1) * Math.PI * 2)) );
  const cut = Math.round(N * 0.5), span = (i0, i1) => { const o = []; for (let i = i0; i <= i1; i++) o.push(at(i)); return o; };
  for (const [i0, i1, m, e] of [[0, cut, gloveLeatherM, 1.12], [cut, N, handSkinM, 1]]) { const t = taperTube(span(i0, i1), rad(i0 / N) * e, rad(i1 / N) * e, m, { seg: 20, rad: 16 }); t.castShadow = false; k.gun.add(t); handPad(k, ...at(i0).toArray(), rad(i0 / N) * e, 1, 1, 1, m); }
  handPart(k, at(cut - 0.35), at(cut + 0.25), rad(0.5) * 1.22, rad(0.5) * 1.2, gloveLeatherM);   // the rolled hem of the cut-off glove
  const tip = at(N), dir = curve3.getTangent(1); handPad(k, ...tip.toArray(), rad(1), 1, 1, 1, handSkinM);
  const nail = handPad(k, ...tip.clone().addScaledVector(dir, -r * 0.55).add(V3(0, r * 0.62, 0)).toArray(), r * 0.55, 1, 0.32, 1.5, handNailM); nail.quaternion.setFromUnitVectors(V3(0, 0, 1), dir.clone().setY(0).normalize());
}
const handNailM = new THREE.MeshStandardMaterial({ color: 0xa87c70, roughness: 0.3, metalness: 0 });
function handArm(k, wrist, elbow) {   // wrist, a short stretch of bare forearm, the cuff, then the sleeve
  const at = u => wrist.clone().lerp(elbow, u);
  handPart(k, wrist, at(0.2), 0.025, 0.033, handSkinM); handPart(k, at(0.01), at(0.085), 0.03, 0.034, gloveLeatherM); handPart(k, at(0.035), at(0.055), 0.0345, 0.0355, gunGrip);
  handPart(k, at(0.17), at(0.23), 0.049, 0.05, sleeveClothM, 0.04); handPart(k, at(0.21), elbow, 0.046, 0.072, sleeveClothM, 0.085);
}
function addHands(k, S, G) {
  const before = k.gun.children.length, [x, y, z] = S, [u, v, w] = G;
  // support hand: palm cupped under the fore-end, fingers curling up the far side, thumb along the near side
  handArm(k, V3(x - 0.04, y - 0.045, z + 0.045), V3(x - 0.2, y - 0.3, z + 0.52));
  handPad(k, x - 0.012, y - 0.016, z, 0.035, 1.05, 0.68, 1.65, gloveLeatherM, 0.12); handPad(k, x - 0.03, y - 0.024, z + 0.028, 0.025, 1, 0.82, 1.35, gloveLeatherM);
  for (let i = 0; i < 4; i++) { const fz = z - 0.042 + i * 0.027, s = i === 3 ? 0.88 : 1; handFinger(k, [[x - 0.01, y - 0.024, fz], [x + 0.03, y - 0.014, fz - 0.006], [x + 0.047, y + 0.02, fz - 0.008], [x + 0.036, y + 0.046 * s, fz - 0.007]], 0.0118 * s); }
  handFinger(k, [[x - 0.032, y - 0.012, z + 0.022], [x - 0.047, y + 0.018, z - 0.004], [x - 0.044, y + 0.036, z - 0.036]], 0.0142);
  // trigger hand: round the grip from behind, three fingers across the front, forefinger on the trigger
  handArm(k, V3(u + 0.036, v - 0.036, w + 0.046), V3(u + 0.24, v - 0.28, w + 0.45));
  handPad(k, u + 0.02, v - 0.006, w + 0.014, 0.033, 0.82, 1.35, 1.12, gloveLeatherM, -0.25); handPad(k, u - 0.012, v + 0.012, w + 0.028, 0.02, 1.1, 1.2, 1, gloveLeatherM);
  for (let i = 0; i < 3; i++) { const fy = v + 0.002 - i * 0.023, s = i === 2 ? 0.87 : 1; handFinger(k, [[u + 0.032, fy + 0.002, w + 0.008], [u + 0.028, fy, w - 0.028], [u + 0.002, fy - 0.003, w - 0.046], [u - 0.028, fy - 0.004, w - 0.034]], 0.0112 * s); }
  handFinger(k, [[u + 0.03, v + 0.028, w + 0.004], [u + 0.018, v + 0.046, w - 0.038], [u + 0.002, v + 0.043, w - 0.078]], 0.0104);
  handFinger(k, [[u - 0.006, v + 0.024, w + 0.034], [u - 0.033, v + 0.034, w + 0.006], [u - 0.035, v + 0.031, w - 0.032]], 0.013);
  for (const o of k.gun.children.slice(before)) o.userData.hand = true;
}
/* small hardware shared by the gun models */
function hexHead(k, x, y, z, r = 0.007) { const sd = Math.sign(x) || 1; k.cz(r, r, 0.006, steelM, x, y, z, 6).rotation.set(0, sd * Math.PI / 2, 0); k.bx(0.008, r * 1.5, 0.0022, gunD, x + sd * 0.0012, y, z).rotation.x = (z * 97 + y * 53) % 3; }
function railTeeth(k, y, z0, z1, mat, w = 0.03) { k.bx(w * 0.7, 0.008, Math.abs(z1 - z0), mat, 0, y, (z0 + z1) / 2); for (let z = Math.min(z0, z1) + 0.01; z < Math.max(z0, z1); z += 0.026) k.bx(w, 0.009, 0.012, mat, 0, y + 0.006, z); }
function hose(k, pts, r, mat) { const t = taperTube(pts.map(p => V3(...p)), r, r, mat, { seg: 20, rad: 7 }); t.castShadow = false; k.gun.add(t); }
{ for (const sd of [-1, 1]) { const g2 = new THREE.Group(); g2.position.x = sd * 0.035; const sh = mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.075, 10), shellRed, false); sh.rotation.x = Math.PI / 2; sh.castShadow = false; g2.add(sh); const br = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 10), brassM, false); br.rotation.x = Math.PI / 2; br.position.z = 0.045; br.castShadow = false; g2.add(br); vmShell.add(g2); } vm.add(vmShell); }
const gunRifle = gunRifle0; let gunShotgun, gunPlasma, vmPump, gunTwin, nailSpin, nailRev = 0;
{ // rifle: pins, screws, ejection port, front sight, sling ring, cable to the energy cell
  const add = (m, x, y, z) => { m.castShadow = false; m.position.set(x, y, z); gunRifle.add(m); return m; };
  const k = { gun: gunRifle, bx: (w, h, d, mat, x, y, z) => add(box(w, h, d, mat), x, y, z), cz: (r0, r1, len, mat, x, y, z, seg = 14) => { const g = new THREE.CylinderGeometry(r1, r0, len, seg); g.rotateX(Math.PI / 2); return add(mesh(g, mat), x, y, z); } };
  addHands(k, [0.0, -0.058, -0.37], [0.0, -0.11, 0.115]);
  for (const sd of [-1, 1]) { for (const [y, z] of [[0.022, -0.17], [-0.022, -0.17], [-0.022, 0.12], [0.062, 0.14], [0.062, -0.22]]) hexHead(k, sd * (y > 0.04 ? 0.037 : 0.041), y, z); for (let i = 0; i < 5; i++) k.bx(0.003, 0.03, 0.007, gunM, sd * 0.038, 0.062, -0.12 - i * 0.015).rotation.x = 0.5; }
  k.bx(0.006, 0.028, 0.075, gunD, 0.0415, 0.03, -0.01); k.bx(0.004, 0.012, 0.06, brassM, 0.043, 0.03, -0.01);
  k.bx(0.008, 0.045, 0.012, gunM, 0, 0.05, -0.73); for (const sd of [-1, 1]) k.bx(0.004, 0.03, 0.016, gunD, sd * 0.012, 0.055, -0.73);
  k.bx(0.022, 0.02, 0.02, gunM, 0.046, -0.02, 0.2); hose(k, [[0.064, 0.0, -0.035], [0.07, -0.035, 0.02], [0.045, -0.05, 0.08], [0.035, -0.04, 0.14]], 0.006, gunGrip);
  hose(k, [[-0.03, 0.05, 0.16], [-0.056, 0.03, 0.02], [-0.04, 0.02, -0.2]], 0.004, gunOr);
}
let classic;
{ // SCATTER GUN: an old pump-action: blued steel, a walnut stock and fore-end, a brass bead. No lights, no growths
  const k = gunKit(), { bx, cz, torus } = k; gunShotgun = k.gun;
  const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); let n = 11; const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
    x.fillStyle = '#7a4522'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { x.strokeStyle = R() > 0.4 ? 'rgba(45,20,8,.55)' : 'rgba(190,125,70,.35)'; x.lineWidth = 0.8 + R() * 2.6; const y = R() * 256, f = 0.02 + R() * 0.03, p = R() * 6; x.beginPath(); for (let u = 0; u <= 256; u += 8) x[u ? 'lineTo' : 'moveTo'](u, y + Math.sin(u * f + p) * 5); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; })();
  const wood = new THREE.MeshStandardMaterial({ map: grain, color: 0xffffff, roughness: 0.42, metalness: 0.05 });
  const blued = new THREE.MeshStandardMaterial({ color: 0x343a48, metalness: 0.9, roughness: 0.26 }), bright = new THREE.MeshStandardMaterial({ color: 0x8d929c, metalness: 0.95, roughness: 0.22 });
  blued.userData.gunSkin = bright.userData.gunSkin = true;
  // receiver with a rounded top, ejection port, pins
  bx(0.066, 0.078, 0.27, blued, 0, -0.004, 0.0); cz(0.033, 0.033, 0.27, blued, 0, 0.035, 0.0, 18);
  bx(0.004, 0.034, 0.1, gunD, 0.0342, 0.022, -0.035); bx(0.006, 0.022, 0.07, bright, 0.0336, 0.022, -0.03);
  for (const sd of [-1, 1]) for (const [y, z] of [[-0.022, -0.1], [-0.022, 0.085]]) hexHead(k, sd * 0.035, y, z, 0.008);
  // barrel, magazine tube, their band, muzzle and bead
  cz(0.024, 0.024, 0.86, blued, 0, 0.028, -0.56, 20); cz(0.028, 0.028, 0.035, blued, 0, 0.028, -0.975, 20); cz(0.015, 0.015, 0.006, gunD, 0, 0.028, -0.993, 16);
  cz(0.019, 0.019, 0.7, blued, 0, -0.024, -0.48, 18); cz(0.023, 0.023, 0.045, bright, 0, -0.024, -0.845, 18);
  bx(0.02, 0.07, 0.022, blued, 0, 0.002, -0.78); k.ball(0.008, brassM, 0, 0.059, -0.955); bx(0.006, 0.01, 0.006, blued, 0, 0.052, -0.955);
  // the ribbed walnut fore-end you rack
  vmPump = new THREE.Group(); vmPump.position.set(0, -0.02, -0.34); k.gun.add(vmPump);
  { const part = (r, len, mat, z) => { const m = mesh(new THREE.CylinderGeometry(r, r, len, 20), mat); m.rotation.x = Math.PI / 2; m.position.z = z; m.castShadow = false; vmPump.add(m); };
    part(0.037, 0.23, wood, 0); for (let i = 0; i < 8; i++) part(0.0395, 0.01, wood, -0.084 + i * 0.024); part(0.034, 0.016, blued, -0.124); part(0.034, 0.016, blued, 0.122);
    for (const sd of [-1, 1]) { const rod = box(0.006, 0.012, 0.16, blued); rod.position.set(sd * 0.026, 0.012, 0.19); rod.castShadow = false; vmPump.add(rod); } }
  // one-piece walnut stock with a wrist, comb and butt plate
  { const sh = new THREE.Shape(); sh.moveTo(0.13, 0.034); sh.quadraticCurveTo(0.2, 0.02, 0.25, 0.022); sh.lineTo(0.47, 0.012); sh.lineTo(0.475, -0.125); sh.quadraticCurveTo(0.32, -0.085, 0.235, -0.07); sh.quadraticCurveTo(0.17, -0.062, 0.13, -0.044); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.034, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.009, bevelSegments: 3 }); g.rotateY(-Math.PI / 2); g.translate(0.017, 0, 0);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 2.6);
    classic = { wood, blued, bright, stock: g };
    k.add(mesh(g, wood), 0, 0, 0);
    bx(0.056, 0.15, 0.016, gunD, 0, -0.056, 0.488); bx(0.054, 0.142, 0.006, bright, 0, -0.056, 0.478); }
  // trigger, guard
  { const guard = torus(0.034, 0.005, blued, 0, -0.052, 0.062); guard.rotation.y = Math.PI / 2; guard.scale.set(1.35, 0.8, 1); const tg = bx(0.007, 0.028, 0.008, bright, 0, -0.052, 0.056); tg.rotation.x = 0.35; }
  // spare shells in a leather sleeve on the side
  bx(0.008, 0.05, 0.14, gunGrip, -0.04, -0.008, 0.02);
  for (let i = 0; i < 4; i++) { const z = -0.03 + i * 0.033; cz(0.012, 0.012, 0.052, shellRed, -0.05, 0.004, z, 10).rotation.set(0, 0, 0); cz(0.0128, 0.0128, 0.014, brassM, -0.05, -0.028, z, 10).rotation.set(0, 0, 0); }
  addHands(k, [0.0, -0.062, -0.34], [0.0, -0.105, 0.115]);
}
{ // TWIN SCATTER: an old side-by-side double barrel. One gun, two barrels, two hammers, two triggers
  const k = gunKit(), { bx, cz, torus } = k; gunTwin = k.gun; const { wood, blued, bright, stock } = classic;
  bx(0.1, 0.07, 0.24, bright, 0, -0.006, 0.015); cz(0.035, 0.035, 0.1, bright, -0.02, 0.022, 0.01, 18); cz(0.035, 0.035, 0.1, bright, 0.02, 0.022, 0.01, 18);
  for (const sd of [-1, 1]) {
    cz(0.027, 0.027, 0.86, blued, sd * 0.029, 0.026, -0.55, 22); cz(0.03, 0.03, 0.03, blued, sd * 0.029, 0.026, -0.975, 22); cz(0.019, 0.019, 0.008, gunD, sd * 0.029, 0.026, -0.993, 18);
    hexHead(k, sd * 0.052, -0.012, -0.05, 0.009); hexHead(k, sd * 0.052, -0.012, 0.09, 0.009);
    const ham = bx(0.012, 0.045, 0.016, blued, sd * 0.03, 0.062, 0.11); ham.rotation.x = 0.6; bx(0.014, 0.01, 0.03, blued, sd * 0.03, 0.082, 0.132);
    bx(0.006, 0.024, 0.007, blued, sd * 0.009, -0.056, 0.044 + (sd > 0 ? 0.03 : 0)).rotation.x = 0.35;
  }
  bx(0.012, 0.012, 0.82, blued, 0, 0.05, -0.54); k.ball(0.009, brassM, 0, 0.064, -0.95); bx(0.018, 0.012, 0.03, blued, 0, 0.05, 0.075);
  { const fore = mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.3, 24), wood); fore.rotation.x = Math.PI / 2; fore.scale.z = 0.62; fore.position.set(0, -0.014, -0.34); fore.castShadow = false; k.gun.add(fore); }
  for (let i = 0; i < 2; i++) bx(0.1, 0.05, 0.012, blued, 0, -0.008, -0.195 - i * 0.29);
  { const st = mesh(stock, wood); st.scale.x = 1.5; st.castShadow = false; k.gun.add(st); bx(0.082, 0.15, 0.016, gunD, 0, -0.056, 0.488); }
  { const guard = torus(0.036, 0.005, blued, 0, -0.052, 0.062); guard.rotation.y = Math.PI / 2; guard.scale.set(1.45, 0.8, 1); }
  addHands(k, [0.0, -0.066, -0.34], [0.0, -0.105, 0.115]);
}
{ // ARC CASTER
  const k = gunKit(), { bx, cz, torus } = k; gunPlasma = k.gun;
  bx(0.1, 0.11, 0.34, gunD, 0, 0, 0.0); bx(0.085, 0.04, 0.3, gunM, 0, 0.075, -0.02); bx(0.1, 0.012, 0.2, gunOr, 0, 0.1, 0.0);
  for (const sd of [-1, 1]) { cz(0.012, 0.012, 0.52, gunM, sd * 0.034, 0.0, -0.42, 10); cz(0.027, 0.027, 0.17, gunOr, sd * 0.078, 0.0, 0.0, 12); for (let i = 0; i < 3; i++) cz(0.029, 0.029, 0.008, coilBlue, sd * 0.078, 0.0, -0.05 + i * 0.05, 12); bx(0.004, 0.06, 0.2, gunM, sd * 0.052, 0.0, 0.0); }
  cz(0.034, 0.034, 0.24, coilBlue, 0, 0.0, -0.24, 14);
  for (let i = 0; i < 7; i++) torus(0.046, 0.007, gunM, 0, 0, -0.14 - i * 0.065);
  for (let i = 0; i < 4; i++) bx(0.09, 0.006, 0.02, gunD, 0, 0.098, -0.1 + i * 0.04);
  { const emit = cone(0.04, 0.1, gunD, 12); emit.rotation.x = -Math.PI / 2; k.add(emit, 0, 0, -0.72); } k.ball(0.022, cellBlue, 0, 0, -0.7);
  bx(0.05, 0.13, 0.06, gunGrip, 0, -0.12, 0.1).rotation.x = 0.28; bx(0.06, 0.08, 0.15, gunD, 0, -0.01, 0.24); bx(0.062, 0.1, 0.012, gunOr, 0, -0.01, 0.325);
  for (let i = 0; i < 5; i++) bx(0.003, 0.012, 0.016, dispGlow, -0.052, 0.04, 0.0 - i * 0.022);
  for (const sd of [-1, 1]) { const t = taperTube([V3(sd * 0.06, 0.04, 0.2), V3(sd * 0.075, 0.0, 0.0), V3(sd * 0.055, -0.02, -0.25)], 0.012, 0.006, tentMat, { seg: 22, rad: 6 }); t.castShadow = false; k.gun.add(t); }
  addHands(k, [0.0, -0.07, -0.2], [0.0, -0.12, 0.1]);
  for (const sd of [-1, 1]) { for (let i = 0; i < 6; i++) bx(0.012, 0.075, 0.006, gunM, sd * 0.052, 0.0, 0.06 + i * 0.018); for (const [y, z] of [[0.04, -0.14], [-0.04, -0.14], [-0.04, 0.16], [0.04, 0.16]]) hexHead(k, sd * 0.051, y, z);
    hose(k, [[sd * 0.078, 0.02, 0.08], [sd * 0.09, 0.08, -0.06], [sd * 0.05, 0.06, -0.2], [sd * 0.03, 0.03, -0.34]], 0.007, gunGrip); cz(0.008, 0.008, 0.012, coilBlue, sd * 0.03, 0.03, -0.34, 8);
    for (let i = 0; i < 4; i++) bx(0.006, 0.012, 0.03, gunD, sd * 0.034, 0.014, -0.36 - i * 0.075); }
  railTeeth(k, 0.108, -0.1, 0.14, gunD, 0.036);
}
let gunRocket, gunNail;
{ // ROCKET LAUNCHER: a huge olive shoulder tube with a fat warhead sticking out of the front
  const k = gunKit(), { bx, cz } = k; gunRocket = k.gun;
  cz(0.125, 0.125, 1.05, oliveM, 0, 0.0, -0.32, 20); cz(0.135, 0.135, 0.1, oliveD, 0, 0, -0.84, 20); cz(0.135, 0.135, 0.1, oliveD, 0, 0, -0.38, 20); cz(0.135, 0.135, 0.06, yellowM, 0, 0, -0.62, 20); cz(0.135, 0.135, 0.1, oliveD, 0, 0, 0.12, 20);
  { const c2 = cone(0.17, 0.26, oliveD, 20); c2.rotation.x = Math.PI / 2; k.add(c2, 0, 0, 0.35); }
  { const wh = cone(0.1, 0.3, steelM, 16); wh.rotation.x = -Math.PI / 2; k.add(wh, 0, 0, -0.9); } cz(0.1, 0.1, 0.07, yellowM, 0, 0, -0.9, 16);
  for (let i = 0; i < 4; i++) { const f = bx(0.01, 0.1, 0.14, oliveD, 0, 0, 0.2); f.rotation.z = i * Math.PI / 2; f.position.set(Math.cos(i * Math.PI / 2) * 0.17, Math.sin(i * Math.PI / 2) * 0.17, 0.28); }
  bx(0.05, 0.08, 0.4, oliveD, 0, 0.16, -0.3); bx(0.008, 0.05, 0.008, yellowM, 0, 0.215, -0.5); bx(0.07, 0.03, 0.14, yellowM, 0, 0.14, -0.1);
  bx(0.07, 0.13, 0.08, gunGrip, 0, -0.19, -0.1).rotation.x = 0.3; bx(0.06, 0.13, 0.07, gunGrip, 0, -0.19, -0.55).rotation.x = -0.15;
  addHands(k, [0.0, -0.22, -0.55], [0.0, -0.27, -0.1]);
  for (const z of [-0.84, -0.38, 0.12]) for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; k.ball(0.008, steelM, Math.cos(a) * 0.137, Math.sin(a) * 0.137, z); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.2, st = bx(0.02, 0.006, 0.07, gunD, Math.cos(a) * 0.127, Math.sin(a) * 0.127, -0.62); st.rotation.z = a + Math.PI / 2; st.rotation.y = 0.35; }
  { const scope = cz(0.035, 0.035, 0.2, gunD, -0.1, 0.15, -0.2, 14); cz(0.042, 0.042, 0.03, gunM, -0.1, 0.15, -0.31, 14); cz(0.028, 0.028, 0.012, cellBlue, -0.1, 0.15, -0.093, 14); bx(0.03, 0.05, 0.03, gunM, -0.085, 0.11, -0.2); }
  bx(0.06, 0.09, 0.18, oliveD, -0.14, -0.02, -0.02); for (let i = 0; i < 3; i++) bx(0.008, 0.012, 0.018, i ? dispGlow : vmHeat, -0.172, 0.0, -0.06 + i * 0.035);
  hose(k, [[-0.14, 0.02, 0.06], [-0.17, 0.09, -0.15], [-0.13, 0.08, -0.45], [-0.11, 0.06, -0.6]], 0.011, gunGrip); railTeeth(k, 0.2, -0.46, -0.14, oliveD, 0.04);
  gunRocket.scale.setScalar(0.88); gunRocket.position.set(-0.07, -0.01, 0.08);
}
{ // NAIL GUN: a heavy rotary driver. Six barrels in a spinning cage, a motor block, a belt of nails off a side drum
  const k = gunKit(), { bx, cz, torus } = k; gunNail = k.gun;
  nailSpin = new THREE.Group(); nailSpin.position.set(0, -0.005, -0.42); k.gun.add(nailSpin);
  const spin = (m, x, y, z) => { m.castShadow = false; m.position.set(x, y, z); nailSpin.add(m); return m; };
  const rod = (r, len, mat, x, y, z, seg = 10) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); return spin(mesh(g, mat), x, y, z); };
  rod(0.02, 0.44, gunD, 0, 0, -0.09, 12);
  for (let i = 0; i < 6; i++) { const t = i / 6 * Math.PI * 2, x = Math.cos(t) * 0.052, y = Math.sin(t) * 0.052; rod(0.0165, 0.4, steelM, x, y, -0.11); rod(0.021, 0.04, gunD, x, y, -0.3); rod(0.008, 0.008, vmHeat, x, y, -0.322, 8); }
  for (const [z, r, m, h] of [[0.07, 0.082, gunM, 0.04], [-0.12, 0.078, yellowM, 0.026], [-0.27, 0.078, gunM, 0.03]]) { rod(r, h, m, 0, 0, z, 24); for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6 * Math.PI * 2; rod(0.008, h + 0.008, steelM, Math.cos(t) * (r - 0.012), Math.sin(t) * (r - 0.012), z, 8); } }
  // motor block, cooling fins, top handle
  cz(0.082, 0.082, 0.3, gunD, 0, -0.005, -0.15, 20); for (let i = 0; i < 6; i++) cz(0.092, 0.092, 0.012, gunM, 0, -0.005, -0.09 - i * 0.03, 20);
  cz(0.098, 0.098, 0.05, yellowM, 0, -0.005, -0.285, 24); cz(0.07, 0.07, 0.08, gunM, 0, -0.005, 0.03, 18); bx(0.1, 0.09, 0.12, yellowM, 0, -0.01, 0.07);
  for (let i = 0; i < 5; i++) bx(0.102, 0.008, 0.012, gunD, 0, 0.038, 0.03 + i * 0.022);
  for (const z of [-0.24, -0.02]) bx(0.016, 0.075, 0.02, gunM, 0, 0.115, z); cz(0.015, 0.015, 0.25, gunGrip, 0, 0.152, -0.13, 10);
  // side drum and the belt that feeds it
  { const drum = cz(0.082, 0.082, 0.1, oliveD, -0.14, -0.06, -0.08, 22); drum.rotation.set(0, Math.PI / 2, 0); const lid = cz(0.064, 0.064, 0.012, yellowM, -0.196, -0.06, -0.08, 22); lid.rotation.set(0, Math.PI / 2, 0); const cap = cz(0.018, 0.018, 0.016, steelM, -0.207, -0.06, -0.08, 8); cap.rotation.set(0, Math.PI / 2, 0); }
  for (let i = 0; i < 8; i++) { const u = i / 7, n = cz(0.006, 0.006, 0.066, brassM, -0.145 + u * 0.085, 0.022 + Math.sin(u * Math.PI) * 0.045, -0.08, 6); bx(0.014, 0.008, 0.03, gunM, n.position.x, n.position.y - 0.004, -0.08).rotation.z = 0.7 - u * 1.4; }
  for (const sd of [-1, 1]) { hose(k, [[sd * 0.05, -0.06, 0.08], [sd * 0.11, -0.1, -0.06], [sd * 0.07, -0.07, -0.24]], 0.011, gunGrip); hexHead(k, sd * 0.052, 0.012, 0.11, 0.009); hexHead(k, sd * 0.052, -0.035, 0.11, 0.009); }
  { const g = cz(0.028, 0.028, 0.022, steelM, 0.098, 0.035, 0.01, 16); g.rotation.set(0, Math.PI / 2, 0); bx(0.003, 0.022, 0.004, vmHeat, 0.111, 0.043, 0.01).rotation.x = 0.7; }
  bx(0.06, 0.15, 0.07, gunGrip, 0, -0.14, 0.06).rotation.x = 0.25; bx(0.05, 0.05, 0.14, gunD, 0, -0.085, -0.16);
  addHands(k, [0.0, -0.12, -0.19], [0.0, -0.18, 0.06]);
  gunNail.position.set(-0.04, -0.01, 0.02);
}
let gunRail, gunGren, gunPistol, railT = 0;
{ // RAILGUN: long twin rails, glowing channel, coil rings
  const k = gunKit(), { bx, cz, torus } = k; gunRail = k.gun;
  bx(0.15, 0.17, 0.55, gunD, 0, 0, 0.05); bx(0.16, 0.05, 0.45, steelM, 0, 0.11, 0.0);
  for (const sd of [-1, 1]) { bx(0.05, 0.07, 1.15, steelM, sd * 0.06, 0.03, -0.62); cz(0.065, 0.065, 0.4, gunM, sd * 0.13, 0.0, 0.06, 14); cz(0.07, 0.07, 0.04, coilBlue, sd * 0.13, 0.0, -0.1, 14); }
  bx(0.07, 0.03, 1.1, cellBlue, 0, 0.035, -0.6);
  for (let i = 0; i < 7; i++) torus(0.095, 0.016, coilBlue, 0, 0.03, -0.28 - i * 0.14);
  cz(0.09, 0.09, 0.08, gunD, 0, 0.03, -1.2, 16); bx(0.014, 0.03, 0.2, gunOr, 0, 0.1, 0.0);
  bx(0.05, 0.13, 0.06, gunGrip, 0, -0.12, 0.14).rotation.x = 0.28; bx(0.06, 0.09, 0.2, gunD, 0, -0.01, 0.3); bx(0.062, 0.1, 0.012, gunOr, 0, -0.01, 0.4);
  addHands(k, [0.0, -0.13, -0.4], [0.0, -0.17, 0.14]);
  for (const sd of [-1, 1]) { for (const [y, z] of [[0.06, -0.19], [-0.06, -0.19], [-0.06, 0.29], [0.06, 0.29]]) hexHead(k, sd * 0.076, y, z, 0.01); for (let i = 0; i < 12; i++) bx(0.006, 0.05, 0.022, gunD, sd * 0.086, 0.03, -0.22 - i * 0.078);
    hose(k, [[sd * 0.13, 0.0, 0.27], [sd * 0.15, -0.08, 0.05], [sd * 0.08, -0.08, -0.3], [sd * 0.05, -0.02, -0.55]], 0.012, gunGrip); }
  for (let i = 0; i < 5; i++) bx(0.004, 0.014, 0.02, i < 4 ? cellBlue : gunD, -0.078, 0.05, 0.02 + i * 0.028); railTeeth(k, 0.14, -0.1, 0.2, gunD);
  gunRail.position.set(-0.07, -0.02, 0.05);
}
{ // GRENADE LAUNCHER: short fat barrel, revolving drum, wooden stock
  const k = gunKit(), { bx, cz } = k; gunGren = k.gun;
  bx(0.08, 0.1, 0.34, oliveD, 0, 0, 0.1); cz(0.052, 0.052, 0.52, gunM, 0, 0.012, -0.34, 18); cz(0.062, 0.062, 0.05, gunD, 0, 0.012, -0.6, 18); cz(0.062, 0.062, 0.05, gunD, 0, 0.012, -0.14, 18);
  cz(0.085, 0.085, 0.2, steelM, 0, 0.0, -0.02, 20); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; cz(0.016, 0.016, 0.205, gunD, Math.cos(a) * 0.058, Math.sin(a) * 0.058, -0.02, 8); }
  bx(0.012, 0.04, 0.1, gunOr, 0, 0.075, -0.45); bx(0.008, 0.05, 0.008, gunOr, 0, 0.1, -0.1);
  bx(0.05, 0.12, 0.06, gunGrip, 0, -0.11, 0.1).rotation.x = 0.28; bx(0.06, 0.1, 0.22, gunGrip, 0, -0.02, 0.32); bx(0.062, 0.11, 0.012, gunOr, 0, -0.02, 0.43);
  bx(0.05, 0.08, 0.28, oliveM, 0, -0.07, -0.33);
  addHands(k, [0.0, -0.1, -0.33], [0.0, -0.115, 0.1]);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.52; cz(0.019, 0.019, 0.01, brassM, Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0.084, 10); }
  for (const sd of [-1, 1]) { for (const [y, z] of [[0.028, 0.07], [-0.028, 0.07], [-0.02, 0.22]]) hexHead(k, sd * 0.042, y, z); for (let i = 0; i < 5; i++) bx(0.006, 0.006, 0.05, gunD, sd * 0.052, 0.012, -0.22 - i * 0.07); }
  railTeeth(k, 0.052, -0.02, 0.2, gunD); { const leaf = bx(0.05, 0.008, 0.008, gunM, 0, 0.125, -0.1); bx(0.006, 0.05, 0.006, gunM, -0.022, 0.1, -0.1); bx(0.006, 0.05, 0.006, gunM, 0.022, 0.1, -0.1); }
  bx(0.008, 0.008, 0.09, gunD, 0, -0.1, 0.02); bx(0.008, 0.03, 0.01, gunOr, 0, -0.075, 0.035);
}
{ // PISTOL: the last thing you have. Weak, but it never runs dry
  const k = gunKit(), { bx, cz } = k; gunPistol = k.gun;
  bx(0.074, 0.07, 0.38, gunD, 0, 0.022, -0.13); bx(0.03, 0.014, 0.36, gunM, 0, 0.064, -0.13); bx(0.066, 0.04, 0.3, gunGrip, 0, -0.032, -0.1); bx(0.078, 0.012, 0.11, gunOr, 0, 0.02, -0.02);
  cz(0.022, 0.022, 0.05, gunM, 0, 0.022, -0.34, 12); bx(0.008, 0.018, 0.012, gunOr, 0, 0.072, -0.27); bx(0.03, 0.016, 0.014, gunD, 0, 0.072, 0.03);
  bx(0.064, 0.17, 0.085, gunGrip, 0, -0.11, 0.04).rotation.x = 0.26; bx(0.012, 0.012, 0.09, gunD, 0, -0.075, -0.06);
  addHands(k, [-0.01, -0.15, 0.03], [0.0, -0.12, 0.055]);
  for (const sd of [-1, 1]) { for (let i = 0; i < 6; i++) bx(0.004, 0.05, 0.006, gunM, sd * 0.038, 0.025, 0.0 + i * 0.011).rotation.x = 0.35; hexHead(k, sd * 0.037, -0.03, -0.2, 0.006); hexHead(k, sd * 0.037, -0.03, 0.01, 0.006); for (let i = 0; i < 6; i++) bx(0.004, 0.006, 0.07, gunD, sd * 0.034, -0.15 + i * 0.02, 0.028 + i * 0.0053); }
  bx(0.004, 0.026, 0.07, steelM, 0.038, 0.035, -0.14); bx(0.012, 0.024, 0.016, gunD, 0, 0.068, 0.07); cz(0.012, 0.012, 0.004, gunGrip, 0, 0.022, -0.367, 12); cz(0.009, 0.009, 0.09, gunM, 0, -0.012, -0.29, 10);
  bx(0.006, 0.05, 0.008, gunM, 0, -0.092, -0.1); bx(0.006, 0.028, 0.008, gunOr, 0, -0.06, -0.055); bx(0.07, 0.014, 0.1, gunD, 0, -0.2, 0.063).rotation.x = 0.26;
  gunPistol.position.set(-0.07, 0.075, -0.1); gunPistol.scale.setScalar(1.35);
}
{ // every face of a gun part gets a dark seam, a bright worn edge and scratches, so flat boxes read as machined parts
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); let n = 7; const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#d2d2d2'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const g = 170 + Math.floor(R() * 80); x.fillStyle = `rgb(${g},${g},${g})`; x.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3); }
  for (let i = 0; i < 46; i++) { x.strokeStyle = R() > 0.45 ? 'rgba(255,255,255,.75)' : 'rgba(60,60,60,.6)'; x.lineWidth = 0.6 + R(); const a = R() * 256, b = R() * 256; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (R() - 0.5) * 50, b + (R() - 0.5) * 12); x.stroke(); }
  x.strokeStyle = '#ffffff'; x.lineWidth = 9; x.strokeRect(3, 3, 250, 250); x.strokeStyle = '#5a5a5a'; x.lineWidth = 5; x.strokeRect(17, 17, 222, 222);
  x.fillStyle = '#6a6a6a'; for (const [a, b] of [[34, 34], [222, 34], [34, 222], [222, 222]]) { x.beginPath(); x.arc(a, b, 7, 0, 7); x.fill(); }
  const wear = new THREE.CanvasTexture(c); wear.colorSpace = THREE.SRGBColorSpace; wear.anisotropy = 4;
  const metals = new Set([gunM, gunD, steelM, oliveM, oliveD, yellowM]), worn = new Map();
  vm.traverse(o => { if (!o.isMesh || !(metals.has(o.material) || o.material.userData.gunSkin)) return; let m = worn.get(o.material); if (!m) { m = o.material.clone(); m.map = wear; m.color.multiplyScalar(1.35); worn.set(o.material, m); } o.material = m; });
}
const WEAPONS = {
  rifle: { id: 'rifle', name: 'PULSE RIFLE', slot: 1, rate: 0.09, ammo: 'bullets', muz: -0.84 },
  shotgun: { id: 'shotgun', name: 'SCATTER GUN', slot: 2, rate: 0.85, ammo: 'shells', muz: -0.99 },
  twin: { id: 'twin', name: 'TWIN SCATTER', slot: 4, rate: 1.15, ammo: 'shells', muz: -0.99 },
  plasma: { id: 'plasma', name: 'ARC CASTER', slot: 3, rate: 0.24, ammo: 'cells', muz: -0.76 },
  rocket: { id: 'rocket', name: 'ROCKET LAUNCHER', slot: 5, rate: 1.0, ammo: 'rockets', muz: -1.12 },
  nail: { id: 'nail', name: 'NAIL GUN', slot: 6, rate: 0.06, ammo: 'nails', muz: -0.74 },
  rail: { id: 'rail', name: 'RAILGUN', slot: 7, rate: 2.8, ammo: 'cells', muz: -1.25 },
  grenade: { id: 'grenade', name: 'GRENADE LAUNCHER', slot: 8, rate: 1.1, ammo: 'grenades', muz: -0.66 },
  pistol: { id: 'pistol', name: 'PISTOL', slot: 9, rate: 0.28, ammo: null, muz: -0.52 },
};
const ORDER = ['rifle', 'shotgun', 'plasma', 'twin', 'rocket', 'nail', 'rail', 'grenade', 'pistol'], AMMO_MAX = { bullets: 999, shells: 250, cells: 800, rockets: 160, nails: 999, grenades: 140 }, AMMO_LABEL = { bullets: 'BULLETS', shells: 'SHELLS', cells: 'CELLS', rockets: 'ROCKETS', nails: 'NAILS', grenades: 'GRENADES' }, MAG = 30;
const wst = { cur: 'rifle', last: 'rifle', pend: null, owned: { rifle: true, shotgun: false, plasma: false, twin: false, rocket: false, nail: false, rail: false, grenade: false, pistol: true }, mag: MAG, ammo: { bullets: 200, shells: 0, cells: 0, rockets: 0, nails: 0, grenades: 0 }, reloadT: 0, swT: 0, pumpT: 0 };
let wOffY = 0, wRotX = 0, wRotZ = 0, hudKey = '';
function applyModel() {
  const W = WEAPONS[wst.cur]; gunRifle.visible = wst.cur === 'rifle'; gunShotgun.visible = wst.cur === 'shotgun'; gunPlasma.visible = wst.cur === 'plasma'; gunTwin.visible = wst.cur === 'twin'; gunRocket.visible = wst.cur === 'rocket'; gunNail.visible = wst.cur === 'nail'; gunRail.visible = wst.cur === 'rail'; gunGren.visible = wst.cur === 'grenade'; gunPistol.visible = wst.cur === 'pistol';
  vmMuzzle.position.z = W.muz; vmFlash.position.z = W.muz - 0.04; vmLight.position.z = W.muz - 0.11;
}
function switchTo(id) {
  if (!wst.owned[id]) { toast(WEAPONS[id].name + ' NOT FOUND', 1200); return; }
  if (id === wst.cur && !wst.pend) return; if (id === wst.pend) return;
  wst.pend = id; wst.reloadT = 0; sfx.swap();
}
function cycleWeapon(d) { const i = ORDER.indexOf(wst.pend || wst.cur); for (let k = 1; k <= ORDER.length; k++) { const n = ORDER[(i + d * k + ORDER.length * k) % ORDER.length]; if (wst.owned[n]) { switchTo(n); return; } } }
function startReload() {
  if (wst.cur !== 'rifle' || wst.reloadT > 0 || wst.pend || wst.mag >= MAG || wst.ammo.bullets <= 0) return;
  wst.reloadT = 1.5; sfx.reload(0);
}
function giveAmmo(type, n) { const room = AMMO_MAX[type] - wst.ammo[type]; const g = Math.min(room, n); wst.ammo[type] += g; return g; }
function dry() { sfx.dry(); player.cd = 0.3; if (wst.cur === 'rifle' && wst.ammo.bullets > 0) startReload(); else if (wst.cur !== 'pistol' && !(wst.cur === 'rifle' && wst.mag > 0)) { toast('OUT OF AMMO  //  PISTOL', 1400); switchTo('pistol'); } }
function tryFire() {
  if (wst.reloadT > 0 || wst.pend || wst.swT > 0.05 || player.hp <= 0 || railT > 0) return;
  const id = wst.cur;
  if (id === 'rifle') { if (wst.mag <= 0) { dry(); return; } wst.mag--; shootPlayer(); player.cd = WEAPONS.rifle.rate; if (wst.mag === 0 && wst.ammo.bullets > 0) setTimeout(startReload, 220); }
  else if (id === 'shotgun') { if (wst.ammo.shells <= 0) { dry(); return; } wst.ammo.shells--; fireShotgun(); player.cd = WEAPONS.shotgun.rate; }
  else if (id === 'twin') { if (wst.ammo.shells < 2) { dry(); return; } wst.ammo.shells -= 2; fireTwin(); player.cd = WEAPONS.twin.rate; }
  else if (id === 'rocket') { if (wst.ammo.rockets < 1) { dry(); return; } wst.ammo.rockets--; fireRocket(); player.cd = WEAPONS.rocket.rate; }
  else if (id === 'rail') { if (railT > 0) return; if (wst.ammo.cells < 10) { dry(); return; } railT = 0.001; sfx.railCharge(); }
  else if (id === 'grenade') { if (wst.ammo.grenades < 1) { dry(); return; } wst.ammo.grenades--; fireGrenade(); player.cd = WEAPONS.grenade.rate; }
  else if (id === 'pistol') { firePistol(); player.cd = WEAPONS.pistol.rate; }
  else if (id === 'nail') { if (wst.ammo.nails < 1) { dry(); return; } wst.ammo.nails--; fireNail(); player.cd = WEAPONS.nail.rate; }
  else { if (wst.ammo.cells < 2) { dry(); return; } wst.ammo.cells -= 2; firePlasma(); player.cd = WEAPONS.plasma.rate; }
}
/* the scatter guns buck: the gun is slammed back and up, overshoots on the way down, throws its spent shells when pumped and leaves smoke */
const slam = { t: 9, a: 0, side: 1, shells: 0 }, shotBits = [];
const casingGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.05, 8), casingM = new THREE.MeshStandardMaterial({ color: 0xc8301c, emissive: 0x4a0c06, roughness: 0.4, metalness: 0.3 });
const puffTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(225,225,232,.8)'); g.addColorStop(1, 'rgba(200,200,210,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
function slamShot(power, shells) {
  Object.assign(slam, { t: 0, a: power, side: Math.random() < 0.5 ? -1 : 1, shells });
  for (let i = 0; i < 5; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0.3, depthWrite: false })); m.position.set(0.25 + (Math.random() - 0.5) * 0.05, -0.17, -1.45 - Math.random() * 0.1); m.scale.setScalar(0.07); camera.add(m); shotBits.push({ m, t: 0, life: 0.7 + Math.random() * 0.4, v: V3().set((Math.random() - 0.5) * 0.25, 0.1 + Math.random() * 0.2, -0.3 * Math.random()), puff: true }); }
}
function updateShotFx(dt) {
  const was = slam.t; slam.t += dt;
  if (was < 0.4 && slam.t >= 0.4) for (let i = 0; i < slam.shells; i++) { const m = new THREE.Mesh(casingGeo, casingM); m.position.set(0.3, -0.17, -0.6 - i * 0.05); m.rotation.z = 1.2; camera.add(m); shotBits.push({ m, t: 0, life: 0.8, v: V3().set(0.55 + i * 0.15 + Math.random() * 0.2, 0.9 + Math.random() * 0.3, 0.1), puff: false }); }
  for (let i = shotBits.length - 1; i >= 0; i--) {
    const b = shotBits[i]; b.t += dt; b.m.position.addScaledVector(b.v, dt);
    if (b.puff) { b.m.scale.setScalar(0.07 + b.t * 0.3); b.m.material.opacity = 0.3 * Math.max(0, 1 - b.t / b.life); } else { b.v.y -= 4.2 * dt; b.m.rotation.x += dt * 17; b.m.rotation.z += dt * 9; }
    if (b.t >= b.life) { camera.remove(b.m); if (b.puff) b.m.material.dispose(); shotBits.splice(i, 1); }
  }
  const u = slam.t - 0.05; return slam.t > 1 ? 0 : slam.a * (u < 0 ? slam.t / 0.05 : Math.exp(-u * 5.5) * Math.cos(u * 8.5));
}
function startLoad(tot, n) { loadT = loadTot = tot; loadN = n; for (let i = 0; i < n; i++) setTimeout(() => { if (wst.cur === 'shotgun' || wst.cur === 'twin' || wst.cur === 'grenade') sfx.reload(0); }, (0.25 + i * 0.22) * tot * 1000); setTimeout(() => { if (wst.cur === 'shotgun' || wst.cur === 'twin' || wst.cur === 'grenade') sfx.reload(1); }, (0.25 + n * 0.22) * tot * 1000); }
function fireShotgun() {
  shotsF++; sfx.shotgun(); vmKick = 3.4; vmFlashT = 1; vmFlash.scale.setScalar(0.95); wst.pumpT = 0.6; camShake = Math.max(camShake, 0.75); recoilKick(0.15, 0.04); slamShot(1, 1); startLoad(1.0, 1);
  for (let i = 0; i < 9; i++) traceShot(0.12, 0.62);
  setTimeout(() => sfx.pump(), 330);
}
function fireTwin() {
  shotsF++; sfx.shotgun(1.2); setTimeout(() => sfx.shotgun(1.2), 70); vmKick = 5.0; vmFlashT = 1; vmFlash.scale.setScalar(1.4); wst.pumpT = 0.6; camShake = Math.max(camShake, 1.1); recoilKick(0.26, 0.06); slamShot(1.35, 2); startLoad(1.25, 2);
  for (let i = 0; i < 18; i++) traceShot(0.14, 0.62);
  setTimeout(() => sfx.pump(), 520);
}
/* plasma bolts */
const bolts = [], boltGeo = new THREE.SphereGeometry(0.1, 12, 10), boltMat = new THREE.MeshBasicMaterial({ toneMapped: false }); boltMat.color.setRGB(3, 6, 8);
const boltHalo = new THREE.MeshBasicMaterial({ color: 0x3ab8ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
const burstLight = new THREE.PointLight(0x58c8ff, 0, 14, 1.4); scene.add(burstLight); let burstT = 0, burstBig = 1;
function fireNail() { nailRev = 34; shotsF++; sfx.shot(0.55); vmKick = 0.7; vmFlashT = 0.6; vmFlash.scale.setScalar(0.3); camShake = Math.max(camShake, 0.06); traceShot(0.035, 0.5); }
/* RAILGUN: hold to charge, release to let go. The beam fills the passage, goes through everything and stops only at the wall. */
const RAIL_FULL = 1.05, RAIL_MIN = 0.25, railFx = [];
const addMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const railOrb = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), addMat(0xaee8ff, 0.95)), railHalo = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), addMat(0x2a8cff, 0.35));
railOrb.visible = railHalo.visible = false; scene.add(railOrb, railHalo);
function railChargeTick(dt, t) {
  if (railT > 0 && (wst.cur !== 'rail' || wst.pend || player.hp <= 0)) railT = 0;
  const on = railT > 0; railOrb.visible = railHalo.visible = on; $('charge').style.display = on ? 'block' : 'none';
  if (!on) return;
  const before = railT; railT += dt; const k = Math.min(1, (railT - 0.001) / RAIL_FULL);
  if (before < RAIL_FULL && railT >= RAIL_FULL) { sfx.railReady(); toast('FULL CHARGE  //  RELEASE', 900); }
  wRotZ += Math.sin(t * 70) * 0.018 * k; wOffY += 0.015 * k + Math.sin(t * 90) * 0.004 * k; camShake = Math.max(camShake, 0.14 * k);
  vmMuzzle.getWorldPosition(_mpos); railOrb.position.copy(_mpos); railHalo.position.copy(_mpos); railOrb.scale.setScalar(0.012 + 0.05 * k + Math.random() * 0.008); railHalo.scale.setScalar(0.03 + 0.12 * k + Math.random() * 0.025);
  if (Math.random() < 0.25 + k * 0.5) spark(_mpos.clone().add(V3((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3)), 0.06 + 0.12 * k, 0x9ee0ff);
  $('chargeFill').style.width = (k * 100) + '%'; $('charge').classList.toggle('full', k >= 1);
  if (!mouseDown || railT > 2.6) {   // let go (or it cannot hold any longer)
    const held = Math.min(railT, RAIL_FULL); railT = 0; railOrb.visible = railHalo.visible = false; $('charge').style.display = 'none';
    if (held >= RAIL_MIN && wst.ammo.cells >= 10) { wst.ammo.cells -= 10; fireRail(held / RAIL_FULL); player.cd = 0.9; }
  }
}
const streakC = document.createElement('canvas'); streakC.width = 128; streakC.height = 256;
{ const g = streakC.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256); for (let i = 0; i < 150; i++) { const x = Math.random() * 128, y = Math.random() * 256, h = 20 + Math.random() * 90, v = 90 + Math.random() * 165 | 0; g.fillStyle = `rgb(${v * 0.5 | 0},${v * 0.85 | 0},${v})`; g.fillRect(x, y, 1 + Math.random() * 2, h); g.fillRect(x, y - 256, 1.5, h); } }
function beamGeo(len, R) {   // thin at the muzzle so it does not blind the shooter, full width a few metres out
  const pts = []; for (let i = 0; i <= 14; i++) { const d = len * (i / 14) ** 1.6, u = Math.min(1, d / 4.5); pts.push(new THREE.Vector2(0.03 + (R - 0.03) * u * u * (3 - 2 * u), d)); }
  return new THREE.LatheGeometry(pts, 20);
}
function fireRail(k = 1) {
  shotsF++; sfx.railFire(k); vmKick = 4 + 4 * k; vmFlashT = 0.6; vmFlash.scale.setScalar(0.35 + 0.3 * k); camShake = Math.max(camShake, 0.7 + 1.1 * k); recoilKick(0.14 + 0.18 * k, 0.03); flashA = 0.08 + 0.14 * k; flashRGB = '150,220,255';
  const o = camera.getWorldPosition(new THREE.Vector3()), d = camera.getWorldDirection(new THREE.Vector3());
  const len = Math.min(60, rayWorld(o, d, 60)), end = o.clone().addScaledVector(d, len), R = 0.35 + 1.35 * k * k, dmg = (70 + 260 * k * k) * power();
  const hits = (c, r) => { const v = c.clone().sub(o), u = clamp(v.dot(d), 0, len); return v.addScaledVector(d, -u).length() < R + r && losClear(o.x, o.z, c.x, c.z); };
  const any = list => list.some(s => hits(s.c, s.r));
  let n = 0; const mark = c => { n++; spark(c, 0.9, 0xbfeaff); };
  for (const e of infected) if (!e.dead && any(infectedSpheres(e))) { mark(V3(e.pos.x, 1, e.pos.z)); e.hp -= dmg; e.flash = 1; if (e.hp <= 0) killInfected(e); else alertInfected(e); }
  for (const q of [...skitters]) if (hits(V3(q.pos.x, q.g.position.y + 0.45, q.pos.z), 0.5)) { mark(V3(q.pos.x, 0.5, q.pos.z)); q.hp -= dmg; if (q.hp <= 0) killSkitter(q, false); }
  for (const q of [...shellbacks]) if (hits(V3(q.pos.x, 0.95, q.pos.z), 0.65)) { mark(V3(q.pos.x, 1, q.pos.z)); q.hp -= dmg * 0.7; q.flash = 1; if (q.hp <= 0) killShellback(q, false); }
  for (const q of [...sloughs]) if (hits(V3(q.pos.x, 0.6, q.pos.z), 0.8)) { mark(V3(q.pos.x, 0.6, q.pos.z)); q.hp -= dmg; q.flash = 1; if (q.hp <= 0) killSlough(q, false); }
  for (const q of [...huggers]) if (q === hugOn || hits(V3(q.pos.x, q.h + 0.2, q.pos.z), 0.3)) { mark(V3(q.pos.x, q.h + 0.2, q.pos.z)); q.hp -= dmg; q.flash = 1; if (q.hp <= 0) killHugger(q, false); }
  for (const q of [...oddities]) { const b = oddBody(q); if (hits(b.c, b.r)) { mark(b.c); hurtOdd(q, dmg); } }
  for (const q of barrels) if (q.alive && hits(V3(q.x, 0.7, q.z), 0.5)) explodeBarrel(q);
  if (gStage === 'mid' && !brute.dead && any(bruteSpheres())) { mark(V3(brute.pos.x, 1.2, brute.pos.z)); damageBrute(dmg, false); }
  if (gStage === 'mid' && any(fogSpheres())) { mark(V3(fog.pos.x, 1, fog.pos.z)); damageFog(dmg); }
  if (gStage === 'main' && !boss.dormant && !boss.dead && cineT <= 0 && any(bossSpheres())) { mark(V3(boss.pos.x, 1.3 + (isDragon ? dg.alt || 0 : 0), boss.pos.z)); damageBoss(dmg, false); }
  if (n) { shotsH++; hitmarker(true); sfx.hit(true); }
  secretShot(end, d); if (k >= 0.9) secretShot(end, d);
  /* the light: a white core inside two blue sheaths, rings racing down it, a blast where it meets the wall */
  const a = o.clone().addScaledVector(d, 0.9).add(V3(0, -0.2, 0)), run = end.clone().sub(a), L = Math.max(0.5, run.length()), dir = run.normalize(), q = new THREE.Quaternion().setFromUnitVectors(UP, dir);   // down the middle of the passage, not off to the side with the gun
  const sheath = (rad, col, op, rep, speed) => {
    const mat = addMat(col, op); if (rep) { mat.map = new THREE.CanvasTexture(streakC); mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.repeat.set(rep, Math.max(1, L / 7)); }
    const m = new THREE.Mesh(beamGeo(L, rad), mat); m.position.copy(a); m.quaternion.copy(q); scene.add(m); railFx.push({ m, t: 0, life: 0.8, op, kind: 'beam', speed });
  };
  sheath(R * 0.16, 0xe8faff, 0.9, 0, 0); sheath(R * 0.45, 0x9ad8ff, 1, 3, 3.2); sheath(R * 0.75, 0x4a9cff, 1, 4, 2.3); sheath(R * 1.05, 0x3a6cff, 0.95, 5, 1.6);
  for (let h = 0; h < 3; h++) {   // lightning winding round the beam
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(q), up = new THREE.Vector3(0, 0, 1).applyQuaternion(q), pts = [];
    for (let s2 = 2.2; s2 < L; s2 += 0.45) { const an = s2 * 1.5 + h * 2.094, rr = R * 0.9 * clamp((s2 - 1.5) / 5, 0.1, 1) * (0.85 + Math.random() * 0.3); pts.push(a.clone().addScaledVector(dir, s2).addScaledVector(side, Math.cos(an) * rr).addScaledVector(up, Math.sin(an) * rr)); }
    if (pts.length > 2) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), pts.length * 2, 0.012 + 0.018 * k, 5), addMat(0xbfe8ff, 0.9)); scene.add(m); railFx.push({ m, t: 0, life: 0.6, op: 0.9, kind: 'arc' }); }
  }
  for (let s2 = 2.6; s2 < L; s2 += 2.1) { const m = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.018 + 0.022 * k, 6, 36), addMat(0x6ac0ff, 0.85)); m.position.copy(a).addScaledVector(dir, s2); m.lookAt(end); scene.add(m); railFx.push({ m, t: -s2 * 0.004, life: 0.6, op: 0.85, kind: 'ring' }); }
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.55, 40), addMat(i ? 0x3aa8ff : 0xbfe8ff, 0.7)); m.position.copy(end).addScaledVector(dir, -0.12 - i * 0.05); m.lookAt(a); scene.add(m); railFx.push({ m, t: -i * 0.09, life: 0.55, op: 0.7, kind: 'shock', grow: 2 + R * 2.4 }); }
  for (let i = 0; i < 14; i++) spark(end.clone().add(V3((Math.random() - 0.5) * R * 2, (Math.random() - 0.5) * R * 2, (Math.random() - 0.5) * R * 2)).addScaledVector(dir, -0.3), 0.5 + Math.random() * 1.4 * k, i % 3 ? 0x9ee0ff : 0xffffff);
  burstLight.color.setHex(0x9ee0ff); burstLight.position.copy(end).addScaledVector(dir, -0.8); burstT = 1;
}
function updateRailFx(dt) {
  for (let i = railFx.length - 1; i >= 0; i--) {
    const f = railFx[i]; f.t += dt; const u = Math.max(0, f.t / f.life); f.m.visible = f.t >= 0; f.m.material.opacity = f.op * Math.max(0, 1 - u * u);
    if (f.kind === 'beam') { const w = 1 - u * 0.55 + Math.sin(f.t * 90) * 0.05; f.m.scale.set(w, 1, w); if (f.m.material.map) { f.m.material.map.offset.y -= dt * f.speed; f.m.material.map.offset.x += dt * 0.25; } } else if (f.kind === 'ring') f.m.scale.setScalar(1 + u * 0.7); else if (f.kind === 'shock') f.m.scale.setScalar(1 + u * f.grow);
    if (u >= 1) { scene.remove(f.m); f.m.geometry.dispose(); f.m.material.map?.dispose(); f.m.material.dispose(); railFx.splice(i, 1); }
  }
}
function fireGrenade() {
  shotsF++; sfx.shotgun(0.8); sfx.pump(); vmKick = 3.2; vmFlashT = 0.7; vmFlash.scale.setScalar(0.6); camShake = Math.max(camShake, 0.45); recoilKick(0.12, 0.02); startLoad(1.3, 1);
  camera.getWorldDirection(_dd); vmMuzzle.getWorldPosition(_mpos);
  const g = new THREE.Group(); g.add(mesh(new THREE.SphereGeometry(0.1, 12, 10), oliveM, false)); const bd = mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.03, 12), yellowM, false); g.add(bd);
  g.position.copy(_mpos).addScaledVector(_dd, 0.35); scene.add(g);
  bolts.push({ g, v: _dd.clone().multiplyScalar(18).add(V3(0, 3.4, 0)), life: 2.3, kind: 'grenade' });
}
function grenadeBlast(pos) {
  bigBlast(pos); spark(pos, 4, 0xffb040); splashAt(pos, 4.4, 175);
  const d = Math.hypot(player.pos.x - pos.x, 1.2 - pos.y, player.pos.z - pos.z); if (d < 4.2 && state === 'play') hurtPlayer(Math.round(50 * (1 - d / 4.2) + 5));
  shotsH++;
}
function bodyHit(p, dir, step) {
  const test = (c, r) => raySphere(p, dir, c, r + 0.1) <= step;
  for (const e of infected) if (!e.dead && infectedSpheres(e).some(s => test(s.c, s.r))) return true;
  for (const s of skitters) if (test(V3(s.pos.x, s.g.position.y + 0.45 * Math.cos(Math.PI * (s.cl || 0)), s.pos.z), 0.5)) return true;
  for (const q of shellbacks) if (test(V3(q.pos.x, 0.95, q.pos.z), 0.65)) return true;
  for (const q of sloughs) if (test(V3(q.pos.x, 0.6, q.pos.z), 0.8)) return true;
  for (const q of oddities) { const b = oddBody(q); if (test(b.c, b.r)) return true; }
  for (const h of huggers) if (test(V3(h.pos.x, h.h + 0.2, h.pos.z), 0.3)) return true;
  if (gStage === 'mid' && !brute.dead && bruteSpheres().some(s => test(s.c, s.r))) return true;
  if (gStage === 'mid' && fogSpheres().some(s => test(s.c, s.r))) return true;
  if (!boss.dormant && !boss.dead && bossSpheres().some(s => test(s.c, s.r))) return true;
  return false;
}
function stepGrenade(b, dt) {   // returns true once it has gone off
  const p = b.g.position; b.v.y -= 16 * dt; const sp = b.v.length() * dt, dir = b.v.clone().normalize();
  if (sp > 0 && b.life < 2.2 && bodyHit(p, dir, sp)) { grenadeBlast(p.clone()); return true; }
  const hx = Math.abs(b.v.x) * dt + 0.18, hz = Math.abs(b.v.z) * dt + 0.18;
  if (Math.abs(b.v.x) > 1e-3 && rayWorld(p, V3(Math.sign(b.v.x), 0, 0), hx) <= hx) { b.v.x *= -0.45; sfx.hit(false); }
  if (Math.abs(b.v.z) > 1e-3 && rayWorld(p, V3(0, 0, Math.sign(b.v.z)), hz) <= hz) { b.v.z *= -0.45; sfx.hit(false); }
  if (p.y < 0.12 && b.v.y < 0) { p.y = 0.12; b.v.y *= -0.35; b.v.x *= 0.65; b.v.z *= 0.65; if (Math.abs(b.v.y) < 1) b.v.y = 0; }
  if (p.y > ceilAt(p.x, p.z) - 0.1 && b.v.y > 0) b.v.y *= -0.4;
  p.addScaledVector(b.v, dt); b.g.rotation.x += dt * 9; b.g.rotation.z += dt * 5;
  if (b.life <= 0) { grenadeBlast(p.clone()); return true; }
  return false;
}
function firePistol() { shotsF++; sfx.shot(1.25); vmKick = 1.7; vmFlashT = 0.8; vmFlash.scale.setScalar(0.28); recoilKick(0.018, 0.006); traceShot(0.006, 1.0); }
function fireRocket() {
  shotsF++; sfx.shotgun(1.5); sfx.plasma(0.6); vmKick = 4.2; vmFlashT = 1; vmFlash.scale.setScalar(1.2); camShake = Math.max(camShake, 0.9); recoilKick(0.16, 0.03);
  camera.getWorldDirection(_dd); vmMuzzle.getWorldPosition(_mpos);
  const g = new THREE.Group(), body = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 10), gunM, false); body.rotation.x = Math.PI / 2; g.add(body);
  const tip = cone(0.06, 0.16, gunOr, 10); tip.rotation.x = -Math.PI / 2; tip.position.z = -0.25; g.add(tip);
  for (let i = 0; i < 3; i++) { const f = box(0.015, 0.14, 0.12, gunD); f.rotation.z = i * 2.094; f.position.z = 0.2; g.add(f); }
  const fl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); fl.scale.set(1, 1, 2.6); fl.position.z = 0.4; g.add(fl);
  g.position.copy(_mpos).addScaledVector(_dd, 0.4); g.lookAt(_mpos.clone().addScaledVector(_dd, 5)); scene.add(g);
  bolts.push({ g, v: _dd.clone().multiplyScalar(30), life: 3, kind: 'rocket' });
}
function rocketBlast(pos) {
  bigBlast(pos); spark(pos, 5, 0xffb040); spark(pos, 3, 0xffffff); splashAt(pos, 5.5, 190);
  const d = Math.hypot(player.pos.x - pos.x, 1.2 - pos.y, player.pos.z - pos.z); if (d < 5.2 && state === 'play') hurtPlayer(Math.round(66 * (1 - d / 5.2) + 6));
  shotsH++;
}
function firePlasma() {
  shotsF++; sfx.plasma(); vmKick = 1; vmFlashT = 0.8; vmFlash.scale.setScalar(0.55); camShake = Math.max(camShake, 0.12);
  camera.getWorldDirection(_dd); vmMuzzle.getWorldPosition(_mpos);
  const g = new THREE.Group(); g.add(new THREE.Mesh(boltGeo, boltMat)); const h = new THREE.Mesh(boltGeo, boltHalo); h.scale.setScalar(2.2); g.add(h); g.position.copy(_mpos); scene.add(g);
  bolts.push({ g, v: _dd.clone().multiplyScalar(40), life: 2.2 });
}
function splashAt(pos, R, dmg, bossK = 1) {
  dmg *= power();
  for (const b of barrels) if (b.alive && Math.hypot(b.x - pos.x, b.z - pos.z) < R + 0.4 && pos.y < 2.5) { const bb = b; setTimeout(() => explodeBarrel(bb), 90); }
  const fall = (d, r) => Math.max(0.25, 1 - d / (R + r));
  for (const e of infected) if (!e.dead) { const d = Math.hypot(e.pos.x - pos.x, (e.sc * 1.1) - pos.y, e.pos.z - pos.z); if (d < R + 0.5) { e.hp -= dmg * fall(d, 0.5); e.flash = 1; alertInfected(e); if (e.hp <= 0) killInfected(e); } }
  for (const s of [...skitters]) { const d = Math.hypot(s.pos.x - pos.x, s.g.position.y + 0.45 * Math.cos(Math.PI * (s.cl || 0)) - pos.y, s.pos.z - pos.z); if (d < R + 0.5) { s.hp -= dmg * fall(d, 0.5); s.flash = 1; if (s.hp <= 0) killSkitter(s, false); } }
  for (const q of [...shellbacks]) { const d = Math.hypot(q.pos.x - pos.x, 0.95 - pos.y, q.pos.z - pos.z); if (d < R + 0.8) { q.hp -= dmg * fall(d, 0.8) * 0.5; q.flash = 1; if (q.hp <= 0) killShellback(q, false); } }
  for (const q of [...oddities]) { const b = oddBody(q), d = b.c.distanceTo(pos); if (d < R + b.r) hurtOdd(q, dmg * fall(d, b.r) * (q.kind === 'crab' ? 0.7 : 1)); }
  for (const q of [...sloughs]) { const d = Math.hypot(q.pos.x - pos.x, 0.6 - pos.y, q.pos.z - pos.z); if (d < R + 0.9) { q.hp -= dmg * fall(d, 0.9); q.flash = 1; if (q.hp <= 0) killSlough(q, false); } }
  for (const h of [...huggers]) { const d = Math.hypot(h.pos.x - pos.x, h.h + 0.2 - pos.y, h.pos.z - pos.z); if (d < R + 0.4) { h.hp -= dmg * fall(d, 0.4); h.flash = 1; if (h.hp <= 0) killHugger(h, false); } }
  if (gStage === 'mid' && !brute.dead) { const d = Math.hypot(brute.pos.x - pos.x, 1.0 - pos.y, brute.pos.z - pos.z); if (d < R + 1.4) damageBrute(dmg * bossK * fall(d, 1.4), false); }
  if (gStage === 'mid' && fog.active && !fog.dead) { const d = Math.hypot(fog.pos.x - pos.x, 0.9 - pos.y, fog.pos.z - pos.z); if (d < R + 1.2) damageFog(dmg * bossK * fall(d, 1.2)); }
  if (gStage === 'main' && !boss.dormant && !boss.dead) { const d = Math.hypot(boss.pos.x - pos.x, 1.3 + (isDragon ? dg.alt || 0 : 0) - pos.y, boss.pos.z - pos.z); if (d < R + 1.4) damageBoss(dmg * bossK * fall(d, 1.4), false); }
}
function removeProp(x, z) { const k = Math.floor(z / CS) * MW + Math.floor(x / CS), a = props.get(k); if (a) { const i = a.findIndex(q => q.x === x && q.z === z); if (i >= 0) a.splice(i, 1); } }
function bigBlast(pos) {
  secretBlast(pos);
  const cols = [0xff8a30, 0xffc040, 0xff5a1a, 0xffe090, 0x8a2a10];
  for (let i = 0; i < 34; i++) {
    const a = Math.random() * 6.283, up = Math.random(), sp = 2 + Math.random() * 7; spark(V3(pos.x, pos.y + 0.2, pos.z), 1.2 + Math.random() * 2.6, cols[(Math.random() * cols.length) | 0]);
    const q = sparks[sparks.length - 1]; q.v = V3(Math.cos(a) * sp, 1 + up * 6, Math.sin(a) * sp); q.rate = 0.9 + Math.random() * 0.9; q.g = -1.5; q.grow = 1.4;
  }
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.283, sp = 6 + Math.random() * 12; spark(V3(pos.x, pos.y, pos.z), 0.25 + Math.random() * 0.25, 0xffe8a0);
    const q = sparks[sparks.length - 1]; q.v = V3(Math.cos(a) * sp, 3 + Math.random() * 9, Math.sin(a) * sp); q.rate = 1.1; q.g = 18; q.grow = 0.1;
  }
  for (let k = 0; k < 3; k++) {
    const g = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.55, 40), new THREE.MeshBasicMaterial({ color: k ? 0xffa040 : 0xffffff, transparent: true, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.position.set(pos.x, 0.08 + k * 0.05, pos.z); g.rotation.x = -Math.PI / 2; g.scale.setScalar(0.5 + k * 0.6); scene.add(g); rings.push({ m: g, t: -k * 0.12 });
  }
  burstLight.color.setHex(0xff7a30); burstLight.distance = 22; burstLight.position.copy(pos); burstLight.position.y = 1.5; burstT = 1; burstBig = 1.8;
  camShake = Math.max(camShake, 1.3); flashA = Math.max(flashA, 0.55); flashRGB = '255,200,120'; sfx.boom(1.4);
}
/* a drum is the biggest weapon on the deck: one shot, a blast that clears a room, and a pool of fire that keeps the way shut for a few seconds */
const BARREL_R = 7.5, BARREL_DMG = 700, fires = [];
function explodeBarrel(b) {
  if (!b.alive) return; b.alive = false; b.g.visible = false; removeProp(b.x, b.z);
  const pos = V3(b.x, 0.7, b.z); spark(pos, 9, 0xff8a30); spark(pos, 5, 0xffffff); spark(V3(b.x, 1.6, b.z), 6, 0xff4a1a); bigBlast(pos); bigBlast(V3(b.x, 1.8, b.z));
  const rg = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.34, 40), new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
  rg.position.copy(pos); rg.quaternion.copy(camera.quaternion); scene.add(rg); rings.push({ m: rg, t: 0 });
  sfx.boom(1.8); sfx.slam(1.1); camShake = Math.max(camShake, 1.4); burstLight.position.copy(pos); burstT = 1;
  splashAt(pos, BARREL_R, BARREL_DMG, 0.45);
  fires.push({ x: b.x, z: b.z, t: 5, tick: 0.4 });
  const d = Math.hypot(player.pos.x - b.x, player.pos.z - b.z); if (d < 5 && state === 'play' && losClear(b.x, b.z, player.pos.x, player.pos.z)) { flashA = 0.5; flashRGB = '255,140,40'; hurtPlayer(Math.round(38 * (1 - d / 5) + 8)); }
  for (const o of barrels) if (o.alive && Math.hypot(o.x - b.x, o.z - b.z) < 5.5) setTimeout(() => explodeBarrel(o), 140 + Math.random() * 160);
}
function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i]; f.t -= dt; f.tick -= dt;
    if (Math.random() < dt * 26 * Math.min(1, f.t / 2)) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 2.3; spark(V3(f.x + Math.cos(a) * r, 0.25, f.z + Math.sin(a) * r), 0.7 + Math.random() * 0.9, Math.random() < 0.5 ? 0xff6a1a : 0xffb040); const q = sparks[sparks.length - 1]; q.v = V3(0, 1.2 + Math.random() * 1.6, 0); q.rate = 1.8; q.g = -1; q.grow = 0.8; }
    if (f.tick <= 0) { f.tick = 0.4; splashAt(V3(f.x, 0.6, f.z), 2.2, 45, 0.2); if (Math.hypot(player.pos.x - f.x, player.pos.z - f.z) < 1.8 && state === 'play') hurtPlayer(4); }
    if (f.t <= 0) fires.splice(i, 1);
  }
}
function plasmaBurst(pos) {
  spark(pos, 2.6, 0x58c8ff); spark(pos, 1.5, 0xffffff); sfx.boom(); camShake = Math.max(camShake, 0.35); burstLight.position.copy(pos); burstT = 1;
  const rg = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 32), new THREE.MeshBasicMaterial({ color: 0x58c8ff, transparent: true, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
  rg.position.copy(pos); rg.quaternion.copy(camera.quaternion); scene.add(rg); rings.push({ m: rg, t: 0 });
  splashAt(pos, 2.6, 55); shotsH++;
}
function updateBolts(dt) {
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i], p = b.g.position; b.life -= dt;
    if (b.kind === 'grenade') { if (stepGrenade(b, dt)) { scene.remove(b.g); bolts.splice(i, 1); } continue; }
    const step = b.v.length() * dt; if (step <= 0) continue; const dir = b.v.clone().normalize();
    let hitT = rayWorld(p, dir, step + 0.15), hit = hitT <= step + 0.15;
    if (!hit) {
      const test = (c, r) => { const t = raySphere(p, dir, c, r + 0.1); return t <= step; };
      for (const e of infected) if (!e.dead && infectedSpheres(e).some(s => test(s.c, s.r))) { hit = true; break; }
      if (!hit) for (const s of skitters) if (test(V3(s.pos.x, s.g.position.y + 0.45 * Math.cos(Math.PI * (s.cl || 0)), s.pos.z), 0.5)) { hit = true; break; }
      if (!hit) for (const q of shellbacks) if (test(V3(q.pos.x, 0.95, q.pos.z), 0.65)) { hit = true; break; }
      if (!hit) for (const q of oddities) { const b = oddBody(q); if (test(b.c, b.r)) { hit = true; break; } }
      if (!hit) for (const q of sloughs) if (test(V3(q.pos.x, 0.6, q.pos.z), 0.8)) { hit = true; break; }
      if (!hit) for (const h of huggers) if (test(V3(h.pos.x, h.h + 0.2, h.pos.z), 0.3)) { hit = true; break; }
      if (!hit) for (const b of barrels) if (b.alive && test(V3(b.x, 0.5, b.z), 0.5)) { hit = true; break; }
      if (!hit && gStage === 'mid' && !brute.dead && bruteSpheres().some(s => test(s.c, s.r))) hit = true;
      if (!hit && gStage === 'mid' && fogSpheres().some(s => test(s.c, s.r))) hit = true;
      if (!hit && !boss.dormant && !boss.dead && bossSpheres().some(s => test(s.c, s.r))) hit = true;
    }
    if (hit) { if (hitT < step) p.addScaledVector(dir, Math.max(0, hitT - 0.1)); if (b.kind === 'rocket') rocketBlast(p.clone()); else plasmaBurst(p.clone()); scene.remove(b.g); bolts.splice(i, 1); continue; }
    p.addScaledVector(b.v, dt); if (b.kind === 'rocket') { b.g.children[5].scale.set(1, 1, 2.2 + Math.random() * 1.2); if (Math.random() < 0.8) { spark(p.clone(), 0.5 + Math.random() * 0.5, Math.random() < 0.5 ? 0xff9a30 : 0x6a6a70); } } else b.g.children[1].scale.setScalar(2.1 + Math.sin(performance.now() * 0.03) * 0.3);
    if (b.life <= 0 || p.y < 0 || p.y > ceilAt(p.x, p.z)) { if (b.kind === 'rocket') rocketBlast(p.clone()); else plasmaBurst(p.clone()); scene.remove(b.g); bolts.splice(i, 1); }
  }
  burstT = Math.max(0, burstT - dt * (burstBig > 1 ? 1.6 : 5)); burstLight.intensity = burstT * 40 * burstBig; if (burstT <= 0) { burstBig = 1; burstLight.color.setHex(0x58c8ff); burstLight.distance = 14; }
}
function updateWeapons(dt, t) {
  if (wst.pend) { wst.swT = Math.min(1, wst.swT + dt / 0.16); if (wst.swT >= 1) { wst.last = wst.cur; wst.cur = wst.pend; wst.pend = null; applyModel(); } }
  else if (wst.swT > 0) wst.swT = Math.max(0, wst.swT - dt / 0.2);
  let rp = 0;
  if (wst.reloadT > 0) { wst.reloadT -= dt; rp = 1 - Math.max(0, wst.reloadT) / 1.5; if (wst.reloadT <= 0) { const take = Math.min(MAG - wst.mag, wst.ammo.bullets); wst.mag += take; wst.ammo.bullets -= take; sfx.reload(1); } }
  if (wst.pumpT > 0) wst.pumpT = Math.max(0, wst.pumpT - dt);
  if (nailSpin) { nailSpin.rotation.z += nailRev * dt; nailRev *= Math.exp(-dt * 2.2); }
  const ease = x => x * x * (3 - 2 * x), sw = ease(wst.swT);
  wOffY = -0.36 * sw - (rp > 0 ? Math.sin(rp * Math.PI) * 0.14 : 0); wRotX = -0.5 * sw - (rp > 0 ? Math.sin(rp * Math.PI) * 0.25 : 0); wRotZ = rp > 0 ? Math.sin(rp * Math.PI) * 0.5 : 0;
  railChargeTick(dt, t); updateRailFx(dt); updateFires(dt);
  if (loadT > 0) {
    loadT = Math.max(0, loadT - dt); const lp = 1 - loadT / loadTot, tw = wst.cur === 'twin', bell = Math.sin(Math.min(1, lp / 0.85) * Math.PI);
    wOffY -= bell * (tw ? 0.12 : 0.07); wRotX += bell * (tw ? 0.4 : 0.1); wRotZ += bell * (tw ? 0.15 : 0.55);
    const ins = clamp((lp - 0.12) / 0.4, 0, 1); vmShell.visible = (wst.cur === 'shotgun' || wst.cur === 'twin') && lp > 0.1 && lp < 0.62;
    vmShell.position.set(0, -0.26 + ins * 0.2, -0.0 + 0.1); vmShell.rotation.set(0, 0, (1 - ins) * 0.9); vmShell.children[0].visible = true; vmShell.children[1].visible = loadN > 1 && tw;
    vmShell.children[0].position.x = tw ? -0.05 : 0; vmShell.children[1].position.x = 0.05;
  } else vmShell.visible = false;
  if (vmPump) vmPump.position.z = -0.34 + (wst.pumpT > 0 ? Math.sin((1 - wst.pumpT / 0.6) * Math.PI) * 0.11 : 0);
  coilBlue.emissiveIntensity = 1.4 + Math.sin(t * 7) * 0.3 + Math.min(vmKick, 1.5) * 1.6 + (railT > 0 ? Math.min(1, railT / RAIL_FULL) * 3 : 0); cellBlue.emissiveIntensity = 2.2 + Math.min(vmKick, 1.5) * 2;
  updateBolts(dt);
  const W = WEAPONS[wst.pend || wst.cur], res = W.ammo ? wst.ammo[W.ammo] : 99, mag = W.id === 'rifle' ? String(wst.mag) : W.ammo ? String(res) : '∞', sub = W.id === 'rifle' ? '/ ' + wst.ammo.bullets : W.ammo ? AMMO_LABEL[W.ammo] : 'NEVER RUNS DRY';
  const k = W.id + mag + sub + (wst.reloadT > 0) + ORDER.map(o => wst.owned[o] ? 1 : 0).join('') + (wst.pend || wst.cur);
  if (k !== hudKey) {
    hudKey = k; $('wName').textContent = W.name + (wst.reloadT > 0 ? '  RELOADING' : '');
    $('wMag').textContent = mag; $('wRes').textContent = sub; $('wAmmo').classList.toggle('low', (W.id === 'rifle' ? wst.mag <= 6 : res <= 2));
    $('wList').innerHTML = ORDER.map(o => `<span class="${wst.owned[o] ? '' : 'lock'} ${(wst.pend || wst.cur) === o ? 'on' : ''}">${WEAPONS[o].slot}</span>`).join('');
  }
}
/* ---------------- the status bar, with the trooper's face in the middle. faces.webp holds six portraits side by side:
   clean, scarred, bleeding, drenched, glowing eyes (damage booster), dead. The face gets worse as health drops and jolts away from a hit */
const face = { key: '', hp: 100, hurtT: 0, side: 0, fireT: 0, ammo: '' };
const FACE_W = 232, FACE_H = 328, EYES = [[68, 161, 171], [69, 162, 171], [71, 165, 171], [73, 161, 174]];   // left x, right x, y of each portrait's eyes
const faceSheet = new Image(); faceSheet.onload = () => { face.key = ''; }; faceSheet.src = 'faces.webp?v=2';
function hurtFace(sx, sz) { const s = (sx - player.pos.x) * Math.cos(player.yaw) - (sz - player.pos.z) * Math.sin(player.yaw); face.side = s > 1 ? 1 : s < -1 ? -1 : 0; face.hurtT = 0.4; }   // (damage with no source gives NaN: no jolt to a side)
function drawFace(frame, dx, dy, glow, red) {
  const c = $('sbFace').getContext('2d');
  c.clearRect(0, 0, FACE_W, FACE_H); if (!faceSheet.complete || !faceSheet.naturalWidth) return;
  c.drawImage(faceSheet, frame * FACE_W, 0, FACE_W, FACE_H, dx, dy, FACE_W, FACE_H);
  c.save();
  if (red > 0) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = `rgba(255,20,10,${red})`; c.fillRect(0, 0, FACE_W, FACE_H); }
  if (glow > 0 && frame < 5) {                                   // the eyes burn through whatever is on the face
    const eyes = EYES[frame] || [73, 162, 174];
    c.globalCompositeOperation = 'lighter';
    for (const ex of [eyes[0], eyes[1]]) {
      const x = ex + dx, y = eyes[2] + dy, g = c.createRadialGradient(x, y, 1, x, y, 38);
      g.addColorStop(0, `rgba(255,240,170,${glow})`); g.addColorStop(0.2, `rgba(255,70,20,${glow * 0.9})`); g.addColorStop(0.55, `rgba(255,20,70,${glow * 0.35})`); g.addColorStop(1, 'rgba(255,0,60,0)');
      c.fillStyle = g; c.fillRect(x - 30, y - 30, 60, 60);
    }
  }
  c.restore();
}
function statusBar(dt) {
  const hp = Math.max(0, Math.ceil(player.hp)), armor = Math.ceil(player.armor || 0), W = WEAPONS[wst.pend || wst.cur];
  const ammo = W.id === 'rifle' ? String(wst.mag) : W.ammo ? String(wst.ammo[W.ammo]) : '∞', boost = Math.ceil(player.boost || 0), stamp = W.id + ':' + ammo;
  if (face.ammo.split(':')[0] === W.id && +ammo < +face.ammo.split(':')[1]) face.fireT = 0.15;
  face.hp = hp; face.ammo = stamp; face.hurtT -= dt; face.fireT -= dt;
  const hurt = face.hurtT > 0 && hp > 0;
  const frame = hp <= 0 ? 5 : boost > 0 && hp >= 80 ? 4 : hp >= 80 ? 0 : hp >= 60 ? 1 : hp >= 30 ? 2 : 3;
  const dx = hurt ? Math.round(-face.side * 9 * face.hurtT / 0.4) : 0, dy = hurt ? 5 : face.fireT > 0 ? 2 : 0;
  const glow = boost > 0 && hp > 0 ? Math.round((frame === 4 ? 0.25 : 0.85) * (0.8 + 0.2 * Math.sin(performance.now() / 110)) * 20) / 20 : 0;
  const red = hurt ? Math.round(face.hurtT * 10) / 10 : 0;
  const key = [frame, dx, dy, glow, red].join();
  if (key !== face.key) { face.key = key; drawFace(frame, dx, dy, glow, red); }
  const set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
  set('sbAmmo', ammo); set('sbHp', hp + '%'); set('sbArmor', armor + '%'); set('sbWName', wst.reloadT > 0 ? 'RELOAD' : 'ARMS'); set('sbBoost', boost > 0 ? 'x2  ' + Math.floor(boost / 60) + ':' + String(boost % 60).padStart(2, '0') : '');
  $('sbHpBox').classList.toggle('low', hp < 30); $('sbAmmoBox').classList.toggle('low', W.id === 'rifle' ? wst.mag <= 6 : W.ammo ? wst.ammo[W.ammo] <= 2 : false);
  const arms = ORDER.slice().sort((a, b) => WEAPONS[a].slot - WEAPONS[b].slot).map(o => `<i class="${wst.owned[o] ? 'own' : ''} ${(wst.pend || wst.cur) === o ? 'on' : ''}">${WEAPONS[o].slot}</i>`).join('');
  if ($('sbArms')._h !== arms) $('sbArms').innerHTML = $('sbArms')._h = arms;
  const stock = [['BULL', 'bullets'], ['SHEL', 'shells'], ['CELL', 'cells'], ['NAIL', 'nails'], ['RCKT', 'rockets'], ['GREN', 'grenades']].map(([n, k]) => `${n} <em>${String(wst.ammo[k]).padStart(3)}</em> / <u>${String(AMMO_MAX[k]).padStart(3)}</u>`).join('\n');
  if ($('sbStock')._h !== stock) $('sbStock').innerHTML = $('sbStock')._h = stock;
  const z = Math.min(1, innerWidth / 860).toFixed(3), bar = $('sbar'); if (bar._z !== z) { bar._z = z; bar.style.transform = `translateX(-50%) scale(${z})`; }
}
function resetWeapons() {
  Object.assign(wst, { cur: 'rifle', last: 'rifle', pend: null, owned: { rifle: true, shotgun: false, plasma: false, twin: false, rocket: false, nail: false, rail: false, grenade: false, pistol: true }, mag: MAG, reloadT: 0, swT: 0, pumpT: 0 }); wst.ammo = { bullets: 200, shells: 0, cells: 0, rockets: 0, nails: 0, grenades: 0 }; railT = 0; for (const f of railFx) f.t = f.life; updateRailFx(0);
  for (const b of bolts) scene.remove(b.g); bolts.length = 0; applyModel(); hudKey = '';
}
/* ---------------- pickups: ammo, weapons */
const armorM = new THREE.MeshStandardMaterial({ color: 0x4a6a62, metalness: 0.6, roughness: 0.35, emissive: 0x0c3a30 });
const BOOST_TIME = 180, boostM = new THREE.MeshStandardMaterial({ color: 0xff3a6a, emissive: 0xff1a50, emissiveIntensity: 1.8 }), power = () => player.boost > 0 ? 2 : 1;
const medM = new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.5 }), medX = new THREE.MeshStandardMaterial({ color: 0x22ff77, emissive: 0x22ff77, emissiveIntensity: 1.6 });
/* a fallen boss spills supplies: they burst out of the body and land around it */
const bossDrops = [];
function bossDrop(src, big) { bossDrops.push({ x: src.x, z: src.z, big, t: big ? 2.2 : 1.3 }); }
function spillDrop(d) {
  const items = ['med', 'armor'];
  const newGun = d.big && ['shotgun', 'plasma', 'nail', 'twin', 'grenade', 'rocket', 'rail'].filter(g => gunOpen(g) && !wst.owned[g]).pop(); if (newGun) items.push('w' + newGun);
  const ammo = ['bullets']; if (wst.owned.shotgun || wst.owned.twin) ammo.push('shells'); if (wst.owned.plasma || wst.owned.rail) ammo.push('cells'); if (wst.owned.rocket) ammo.push('rockets'); if (wst.owned.nail) ammo.push('nails'); if (wst.owned.grenade) ammo.push('grenades');
  if (d.big) items.push('med', ...ammo); else items.push(...ammo.slice(0, 3));
  if (!d.big && !SD.bossless) items.push('boost');   // the mid-boss hands over a booster for the big fight
  const off = Math.random() * 6.28;
  items.forEach((type, i) => {
    const a = off + i / items.length * 6.283;
    let x = d.x, z = d.z; for (let r = 2.4; r > 0.3; r -= 0.4) { const tx = d.x + Math.sin(a) * r, tz = d.z + Math.cos(a) * r; if (losClear(d.x, d.z, tx, tz)) { x = tx; z = tz; break; } }
    const p = makeLoot(type, x, z, true); p.g.position.set(d.x, 1.1, d.z); p.fly = { t: -i * 0.08, x0: d.x, z0: d.z };
  });
  toast(d.big ? 'BOSS DOWN  //  SUPPLIES DROPPED' : 'SUPPLIES DROPPED', 2400); sfx.pickup(); flashA = 0.25; flashRGB = '80,240,190'; hudKey = '';
}
function updateDrops(dt) {
  for (let i = bossDrops.length - 1; i >= 0; i--) { const d = bossDrops[i]; d.t -= dt; if (d.t <= 0) { bossDrops.splice(i, 1); spillDrop(d); } }
  for (const p of pickups) { const f = p.fly; if (!f) continue; f.t += dt; const k = Math.max(0, Math.min(1, f.t / 0.7)); p.g.position.set(f.x0 + (p.x - f.x0) * k, 0.7 + (1 - k) * 0.4 * (1 - k) + Math.sin(k * Math.PI) * 1.3, f.z0 + (p.z - f.z0) * k); if (k >= 1) { p.fly = null; sfx.ammo(); } }
}
function makeLoot(type, x, z, drop) {
  const g = new THREE.Group(), add = (m, px = 0, py = 0, pz = 0) => { m.castShadow = false; m.position.set(px, py, pz); g.add(m); return m; };
  let n = 0, col = 0xffb030;
  if (type === 'armor') {   // a chest plate off a dead marine
    add(box(0.34, 0.36, 0.1, armorM)); add(box(0.24, 0.1, 0.13, gunD), 0, -0.22, 0); for (const sx of [-1, 1]) { add(box(0.15, 0.12, 0.16, armorM), sx * 0.24, 0.16, 0).rotation.z = -sx * 0.35; } add(box(0.08, 0.14, 0.02, cellBlue), 0, 0.02, 0.06); n = 50; col = 0x50f0c0; g.scale.setScalar(1.25);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.4, 14, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); beam.position.y = 0.8; g.add(beam);
  }
  else if (type === 'pack') {   // AMMO PACK: a marine's rucksack, something for every gun you carry
    add(box(0.46, 0.42, 0.26, oliveM)); add(box(0.4, 0.14, 0.3, oliveD), 0, 0.2, 0); add(box(0.3, 0.16, 0.06, oliveD), 0, -0.08, 0.15);
    for (const sx of [-1, 1]) { add(box(0.05, 0.44, 0.28, gunD), sx * 0.14, 0, 0); for (let i = 0; i < 3; i++) add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.13, 8), brassM, false), sx * (0.27), -0.08 + i * 0.09, 0); }
    col = 0xffd060; g.scale.setScalar(1.25);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.4, 14, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.17, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); beam.position.y = 0.8; g.add(beam);
    if (!makeLoot.packTex) { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x2 = c.getContext('2d'); x2.fillStyle = '#ffd060'; x2.fillRect(0, 0, 256, 64); x2.fillStyle = '#000'; x2.font = 'bold 36px monospace'; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillText('AMMO PACK', 128, 34); makeLoot.packTex = new THREE.CanvasTexture(c); makeLoot.packTex.colorSpace = THREE.SRGBColorSpace; }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLoot.packTex, toneMapped: false, depthWrite: false })); sp.scale.set(0.9, 0.225, 1); sp.position.y = 0.55; g.add(sp);
  }
  else if (type === 'med') { add(box(0.42, 0.3, 0.3, medM)); add(box(0.26, 0.06, 0.32, medX)); add(box(0.06, 0.26, 0.32, medX)); col = 0x33ff88; }
  else if (type === 'boost') {   // damage booster: a burning core in a steel cage
    add(mesh(new THREE.OctahedronGeometry(0.17), boostM, false)); for (const a of [0, Math.PI / 2]) add(mesh(new THREE.TorusGeometry(0.24, 0.02, 8, 24), gunM, false)).rotation.y = a; col = 0xff3a6a; g.scale.setScalar(1.25);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.4, 14, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); beam.position.y = 0.8; g.add(beam);
    if (!makeLoot.boostTex) { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x2 = c.getContext('2d'); x2.fillStyle = '#ff3a6a'; x2.fillRect(0, 0, 256, 64); x2.fillStyle = '#000'; x2.font = 'bold 36px monospace'; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillText('DOUBLE DMG', 128, 34); makeLoot.boostTex = new THREE.CanvasTexture(c); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLoot.boostTex, toneMapped: false, depthWrite: false })); sp.scale.set(0.9, 0.225, 1); sp.position.y = 0.5; g.add(sp);
  }
  else if (type === 'bullets') { add(box(0.34, 0.16, 0.2, gunOr)); for (let i = 0; i < 4; i++) add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.14, 8), brassM, false), -0.12 + i * 0.08, 0.14, 0); n = 60; col = 0xffb030; }
  else if (type === 'shells') { for (const s of [-1, 1]) { add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10), shellRed, false), s * 0.07, 0.04, 0); add(mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 10), brassM, false), s * 0.07, -0.08, 0); } n = 12; col = 0xff4030; }
  else if (type === 'cells') { add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 12), cellBlue, false)); add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), gunD, false), 0, 0.14, 0); add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), gunD, false), 0, -0.14, 0); n = 35; col = 0x40c8ff; }
  else if (type === 'wshotgun') { add(box(0.07, 0.07, 0.5, gunD)); add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.6, 8), gunM, false), 0, 0.05, -0.05).rotation.x = Math.PI / 2; add(box(0.09, 0.09, 0.14, gunOr), 0, -0.02, 0.2); n = 8; col = 0xff7a30; }
  else if (type === 'wtwin') { for (const sd of [-1, 1]) { add(box(0.07, 0.07, 0.5, gunD), sd * 0.06, 0, 0); add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.6, 8), gunM, false), sd * 0.06, 0.05, -0.05).rotation.x = Math.PI / 2; } add(box(0.2, 0.09, 0.14, gunOr), 0, -0.02, 0.2); n = 10; col = 0xff3030; }
  else if (type === 'rockets') { add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 10), gunM, false)).rotation.z = Math.PI / 2; const tp = add(cone(0.06, 0.14, gunOr, 10), 0.27, 0, 0); tp.rotation.z = -Math.PI / 2; n = 6; col = 0xff7a20; }
  else if (type === 'nails') { add(box(0.3, 0.1, 0.16, gunM)); for (let i = 0; i < 5; i++) add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6), brassM, false), -0.1 + i * 0.05, 0.1, 0).rotation.x = Math.PI / 2; n = 80; col = 0xd8d8e0; }
  else if (type === 'grenades') { for (const sx of [-1, 0, 1]) add(mesh(new THREE.SphereGeometry(0.07, 10, 8), oliveM, false), sx * 0.13, 0.0, 0); add(box(0.4, 0.04, 0.12, gunD), 0, -0.08, 0); n = 6; col = 0x9ac040; }
  else if (type === 'wrail') { add(box(0.08, 0.08, 0.9, gunD)); add(box(0.03, 0.03, 1.0, cellBlue), 0, 0.05, -0.05); add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10), coilBlue, false), 0, 0, 0.2).rotation.x = Math.PI / 2; n = 40; col = 0x9ee0ff; }
  else if (type === 'wgrenade') { add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 12), gunM, false)).rotation.x = Math.PI / 2; add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 12), steelM, false), 0, 0, 0.12).rotation.x = Math.PI / 2; add(box(0.06, 0.1, 0.2, oliveD), 0, -0.04, 0.3); n = 8; col = 0x9ac040; }
  else if (type === 'wrocket') { add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 12), gunD, false)).rotation.x = Math.PI / 2; add(cone(0.05, 0.14, gunOr, 10), 0, 0, -0.4).rotation.x = -Math.PI / 2; add(box(0.05, 0.1, 0.06, gunGrip), 0, -0.1, 0.0); n = 4; col = 0xff7a20; }
  else if (type === 'wnail') { add(box(0.09, 0.1, 0.4, gunD)); add(box(0.07, 0.1, 0.2, gunM), 0, 0.1, 0.0); add(box(0.05, 0.12, 0.06, gunGrip), 0, -0.1, 0.1); n = 40; col = 0xd8d8e0; }
  else if (type === 'wplasma') { add(box(0.1, 0.1, 0.42, gunD)); add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10), cellBlue, false), 0, 0.0, -0.18).rotation.x = Math.PI / 2; add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), gunOr, false), 0.08, 0, 0.0).rotation.x = Math.PI / 2; n = 30; col = 0x40c8ff; }
  if (type === 'wshotgun' || type === 'wplasma' || type === 'wtwin' || type === 'wrocket' || type === 'wnail' || type === 'wrail' || type === 'wgrenade') { g.scale.setScalar(1.3); const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2.6, 16, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); beam.position.y = 0.6; g.add(beam); }
  if (type === 'bullets' || type === 'shells' || type === 'cells' || type === 'rockets' || type === 'nails' || type === 'grenades') {   // make the ammo type readable from afar: coloured beam + weapon label
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 12, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); beam.position.y = 0.9; g.add(beam);
    const key = 'lbl' + type; if (!makeLoot[key]) { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x2 = c.getContext('2d'), nm = { bullets: 'RIFLE', shells: 'SHOTGUN', cells: 'ARC', rockets: 'ROCKET', nails: 'NAIL', grenades: 'GRENADE' }[type]; x2.fillStyle = '#' + col.toString(16).padStart(6, '0'); x2.fillRect(0, 0, 256, 64); x2.fillStyle = '#000'; x2.font = 'bold 42px monospace'; x2.textAlign = 'center'; x2.fillText(nm, 128, 46); makeLoot[key] = new THREE.CanvasTexture(c); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLoot[key], toneMapped: false, depthWrite: false })); sp.scale.set(0.9, 0.225, 1); sp.position.y = 0.55; g.add(sp);
  }
  if (STAGE >= 20 && AMMO_MAX[type]) n = Math.round(n * 1.5);   // the late decks eat ammunition
  g.position.set(x, 0.7, z); scene.add(g);
  const p = { g, x, z, alive: true, kind: type, n, drop: !!drop }; pickups.push(p); return p;
}
function buildSecretSlabs() {
  const seam = SD.theme.hemi[0], hex = '#' + ((seam >> 1) & 0x7f7f7f | 0x808080).toString(16).padStart(6, '0');
  const crack = canvasTex(256, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3a3f4b'); g.addColorStop(1, '#262a33'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    speckle(x, 0, 0, 256, 900, 0.07); x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 3; x.strokeRect(6, 6, w - 12, h - 12);
    x.strokeStyle = 'rgba(255,170,60,.95)'; x.shadowColor = '#ffa030'; x.shadowBlur = 14; x.lineWidth = 3;
    for (let k = 0; k < 3; k++) { let px = 128 + (Math.random() - 0.5) * 40, py = 20; x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 8; j++) { px += (Math.random() - 0.5) * 46; py += 28; x.lineTo(px, py); } x.stroke(); }
  });
  const side = new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.8, metalness: 0.3 }), face = new THREE.MeshStandardMaterial({ map: crack, emissiveMap: crack, emissive: new THREE.Color(0x663310), emissiveIntensity: 0.7, roughness: 0.7, metalness: 0.35 });
  for (const sc of secrets) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(CS - 0.02, WH, CS - 0.02), [face, face, side, side, face, face]);
    const c = cellCenter(sc.cx, sc.cz); m.position.set(c.x, WH / 2, c.z); scene.add(m); sc.mesh = m; sc.wx = c.x; sc.wz = c.z;
  }
}
function openSecret(sc) {
  if (sc.open) return; sc.open = true; sc.t = 0; grid[sc.cz * MW + sc.cx] = 0; secretAt.delete(sc.cz * MW + sc.cx);
  wormDirt(sc.wx, sc.wz, 28, false); sfx.door(); setTimeout(() => sfx.thud(), 120); camShake = Math.max(camShake, 0.5); addScore(500); toast('SECRET FOUND', 2200);
}
function secretShot(hit, dir) {   // a bullet that ends on a secret panel chips it
  relayShot(hit);
  const x = hit.x + dir.x * 0.1, z = hit.z + dir.z * 0.1, k = Math.floor(z / CS) * MW + Math.floor(x / CS);
  if (!secretAt.has(k)) return; const sc = secrets.find(q => q.cz * MW + q.cx === k); if (sc && !sc.open) { sc.hp -= 1; spark(hit, 0.3, 0xffa030); sfx.hit(false); if (sc.hp <= 0) openSecret(sc); }
}
function secretBlast(pos) { relayBlast(pos); for (const sc of secrets) if (!sc.open && Math.hypot(sc.wx - pos.x, sc.wz - pos.z) < 6) openSecret(sc); }
function updateSecrets(dt) {
  for (const sc of secrets) {
    if (!sc.open || !sc.mesh || !sc.mesh.visible) continue; sc.t += dt; const k = Math.min(1, sc.t / 1.1), e = 1 - Math.pow(1 - k, 3);
    sc.mesh.position.y = WH / 2 - WH * 1.02 * e; if (k >= 1) sc.mesh.visible = false;
  }
  if (state === 'play') for (const sc of secrets) if (!sc.open && !sc.hinted && Math.hypot(sc.wx - player.pos.x, sc.wz - player.pos.z) < 3.2) { sc.hinted = true; toast('CRACKED PANEL // SHOOT OR BLAST IT', 2600); }
}
let lootPlaced = false;
// Weapons come one at a time: the stage number decides which guns can be found (stage 1 is the pulse rifle alone).
// A gun the player missed is placed again on every later stage, and ammo for guns not yet unlocked is swapped for bullets.
const UNLOCK = { shotgun: 1, plasma: 3, nail: 4, twin: 5, grenade: 6, rocket: 7, rail: 12 }, AMMO_GUN = { shells: ['shotgun', 'twin'], cells: ['plasma', 'rail'], nails: ['nail'], rockets: ['rocket'], grenades: ['grenade'] };
const gunOpen = id => STAGE >= UNLOCK[id], ammoOk = t => !AMMO_GUN[t] || AMMO_GUN[t].some(gunOpen);
function gLoot(type, x, z) { if (/^w/.test(type)) { const g = type.slice(1); if (!gunOpen(g) || wst.owned[g]) return; } else if (!ammoOk(type)) type = 'bullets'; makeLoot(type, x, z); }
function placeLoot() {
  if (lootPlaced) return; lootPlaced = true;
  secrets.forEach((sc, i) => { const a = cellCenter(sc.px, sc.pz); gLoot('med', a.x - sc.dz * 0.7, a.z + sc.dx * 0.7); gLoot(i ? 'cells' : 'rockets', a.x + sc.dz * 0.7, a.z - sc.dx * 0.7); gLoot(i ? 'nails' : 'shells', a.x, a.z); });
  const bf2 = new Int16Array(MW * MH); bfs(CX, SZ, bf2); const used = new Set(), ends = deadEnds.slice().sort((a, b) => bf2[a[1] * MW + a[0]] - bf2[b[1] * MW + b[0]]);
  const take = (cond, prefer) => { let best = null, bd = 1e9; for (const c of ends) { const k = c[1] * MW + c[0]; if (used.has(k)) continue; const d = bf2[k]; if (!cond(d)) continue; const sc = Math.abs(d - prefer); if (sc < bd) { bd = sc; best = c; } } if (best) used.add(best[1] * MW + best[0]); return best; };
  const putGun = (type, cond, prefer) => put(type, take(cond, prefer) || take(d => d >= 8, prefer));   // fall back to any far dead end so a gun is never lost
  const put = (type, c) => { if (!c) return; const w = cellCenter(c[0], c[1]); gLoot(type, w.x, w.z); };
  putGun('wshotgun', d => d >= 10 && d <= 24, 14); putGun('wplasma', d => d >= 18, 26); putGun('wtwin', d => d >= 14, 20); putGun('wnail', d => d >= 12, 18); putGun('wrocket', d => d >= 16, 24); putGun('wgrenade', d => d >= 14, 22); putGun('wrail', d => d >= 20, 30);   // every gun lies at the end of a dead end, never at the start
  const packs = (STAGE >= 20 ? 3 : STAGE >= 2 ? 1 : 0) + (HORDE > 1 ? 1 : 0);
  for (let i = 0; i < packs; i++) put('pack', take(d => d >= 6, 8 + i * 10));
  for (let i = 0; i < packs; i++) { const [cx, cz] = openCells[(mr() * openCells.length) | 0], w = cellCenter(cx, cz); if (!inRectW(w, REACT) && !inRectW(w, SPAWN)) gLoot('pack', w.x + 0.9, w.z); }
  put('boost', take(d => d >= 10 && d <= 30, 18) || take(d => d >= 6, 12));   // one damage booster per deck
  if (STAGE >= 2) put('armor', take(d => d >= 14, 22) || take(d => d >= 6, 16));   // body armor: one suit hidden in a far dead end
  if (!SD.bossless && STAGE >= 2) { const w = cellCenter(HX, HZ); gLoot('armor', w.x, w.z); }   // and one in the hall before a big boss
  if (!SD.bossless) { const w = cellCenter(HX, HZ + 1); gLoot('boost', w.x, w.z); }
  for (const c of ends) { const k = c[1] * MW + c[0]; if (used.has(k)) continue; used.add(k); const r = mr(), d = bf2[k]; put(r < 0.32 ? 'bullets' : r < 0.58 ? 'shells' : r < 0.74 ? 'nails' : r < 0.86 ? (d >= 10 ? (mr() < 0.5 ? 'rockets' : 'grenades') : 'nails') : (d >= 12 ? 'cells' : 'bullets'), c); }
  for (let i = 0; i < 9; i++) { const [cx, cz] = openCells[(mr() * openCells.length) | 0], w = cellCenter(cx, cz), k = cz * MW + cx, r = mr(); if (inRectW(w, REACT) || inRectW(w, SPAWN)) continue; gLoot(r < 0.4 ? 'bullets' : r < 0.65 ? 'shells' : r < 0.8 ? 'nails' : r < 0.9 ? 'rockets' : 'cells', w.x, w.z); }
  for (const [cx, cz, type] of [[HALL.x0, HALL.z0, 'bullets'], [HALL.x1, HALL.z0, 'shells'], [HALL.x0, HALL.z1, 'cells'], [HALL.x1, HALL.z1, 'med'], [REACT.x0, REACT.z0, 'cells'], [REACT.x1, REACT.z0, 'bullets'], [REACT.x0, REACT.z1, 'shells'], [REACT.x1, REACT.z1, 'med']]) { const w = cellCenter(cx, cz); if (type === 'med') { const g = new THREE.Group(), b = box(0.42, 0.3, 0.3, new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.5 })); g.add(b); const cm = em(0x22ff77, 2.4); for (const [a, bb, c2] of [[0.26, 0.06, 0.32], [0.06, 0.26, 0.32]]) { const m = box(a, bb, c2, cm); m.castShadow = false; g.add(m); } g.position.set(w.x, 0.7, w.z); scene.add(g); pickups.push({ g, x: w.x, z: w.z, alive: true, kind: 'med', n: 40 }); } else gLoot(type, w.x, w.z); }
}
function dropLoot(e) {
  if (Math.random() > DIFFS[diffKey].drop + (STAGE >= 20 ? 0.15 : 0)) return;
  if (STAGE >= 8 && Math.random() < (e.mk2 ? 0.3 : 0.07)) { makeLoot('pack', e.pos.x, e.pos.z, true); return; }
  const need = (t) => 1 - wst.ammo[t] / AMMO_MAX[t];
  const opts = [['bullets', need('bullets')]]; if (wst.owned.shotgun || wst.owned.twin) opts.push(['shells', need('shells')]); if (wst.owned.plasma || wst.owned.rail) opts.push(['cells', need('cells')]); if (wst.owned.grenade) opts.push(['grenades', need('grenades') * 0.6]); if (wst.owned.nail) opts.push(['nails', need('nails')]); if (wst.owned.rocket) opts.push(['rockets', need('rockets') * 0.6]);
  let tot = 0; for (const o of opts) tot += o[1] + 0.05; let r = Math.random() * tot, type = 'bullets'; for (const o of opts) { r -= o[1] + 0.05; if (r <= 0) { type = o[0]; break; } }
  makeLoot(type, e.pos.x, e.pos.z, true);
}
function collectPickups() {
  for (const p of pickups) {
    if (!p.alive || p.fly || Math.hypot(p.x - player.pos.x, p.z - player.pos.z) > 1.2) continue;
    const kind = p.kind || 'med';
    if (kind === 'boost') { player.boost = BOOST_TIME; toast('DOUBLE DAMAGE  //  3 MINUTES', 2400); flashA = 0.35; flashRGB = '255,58,106'; sfx.plasma(1.2); }
    else if (kind === 'armor') { if (player.armor >= 100) continue; player.armor = Math.min(100, player.armor + p.n); toast('ARMOR +' + p.n); }
    else if (kind === 'med') { if (player.hp >= 100) continue; player.hp = Math.min(100, player.hp + 40); toast('MEDKIT +40'); }
    else if (kind === 'pack') {
      const o = wst.owned, more = STAGE >= 20 ? 1.5 : 1; let got = 0;
      for (const [t, n, has] of [['bullets', 180, true], ['shells', 36, o.shotgun || o.twin], ['cells', 80, o.plasma || o.rail], ['rockets', 10, o.rocket], ['nails', 180, o.nail], ['grenades', 12, o.grenade]]) if (has) got += giveAmmo(t, Math.round(n * more));
      if (!got) continue; toast('AMMO PACK', 1600); if (wst.mag === 0) startReload();
    }
    else if (kind === 'wshotgun') { wst.owned.shotgun = true; giveAmmo('shells', 20); toast('SCATTER GUN  //  PRESS 2'); setTimeout(() => switchTo('shotgun'), 200); }
    else if (kind === 'wtwin') { wst.owned.twin = true; giveAmmo('shells', 24); toast('TWIN SCATTER  //  PRESS 4'); setTimeout(() => switchTo('twin'), 200); }
    else if (kind === 'wrocket') { wst.owned.rocket = true; giveAmmo('rockets', 10); toast('ROCKET LAUNCHER  //  PRESS 5  //  BLAST RADIUS HURTS YOU'); setTimeout(() => switchTo('rocket'), 200); }
    else if (kind === 'wnail') { wst.owned.nail = true; giveAmmo('nails', 150); toast('NAIL GUN  //  PRESS 6'); setTimeout(() => switchTo('nail'), 200); }
    else if (kind === 'wrail') { wst.owned.rail = true; giveAmmo('cells', 60); toast('RAILGUN  //  PRESS 7  //  HOLD TO CHARGE, RELEASE TO FIRE', 3200); setTimeout(() => switchTo('rail'), 200); }
    else if (kind === 'wgrenade') { wst.owned.grenade = true; giveAmmo('grenades', 12); toast('GRENADE LAUNCHER  //  PRESS 8  //  BLAST RADIUS HURTS YOU'); setTimeout(() => switchTo('grenade'), 200); }
    else if (kind === 'wplasma') { wst.owned.plasma = true; giveAmmo('cells', 50); toast('ARC CASTER  //  PRESS 3'); setTimeout(() => switchTo('plasma'), 200); }
    else { const t = kind; const g = giveAmmo(t, p.n); if (g <= 0) continue; toast('+' + g + ' ' + AMMO_LABEL[t], 1200); if (t === 'bullets' && wst.mag === 0) startReload(); }
    if (kind !== 'boost') { flashA = Math.max(flashA, 0.16); flashRGB = '255,214,90'; }
    p.alive = false; p.g.visible = false; if (kind === 'med') sfx.medkit(); else if (kind === 'armor') sfx.pickup(); else if (kind[0] === 'w') sfx.pickup(); else sfx.ammo(); hudKey = '';
  }
}
addEventListener('keydown', e => {
  if (state !== 'play') return;
  if (e.code === 'Digit1') switchTo('rifle'); else if (e.code === 'Digit2') switchTo('shotgun'); else if (e.code === 'Digit3') switchTo('plasma'); else if (e.code === 'Digit4') switchTo('twin'); else if (e.code === 'Digit5') switchTo('rocket'); else if (e.code === 'Digit6') switchTo('nail'); else if (e.code === 'Digit7') switchTo('rail'); else if (e.code === 'Digit8') switchTo('grenade'); else if (e.code === 'Digit9') switchTo('pistol');
  else if (e.code === 'KeyR') startReload(); else if (e.code === 'KeyQ') switchTo(wst.last);
});
let wheelSeen = 0, wheelStep = 0;
addEventListener('wheel', e => {   // one weapon per notch: a trackpad or a smooth wheel sends a whole burst of these for one flick
  const now = performance.now(), fresh = now - wheelSeen > 120 || (now - wheelStep > 250 && Math.abs(e.deltaY) >= 50); wheelSeen = now;
  if (state === 'play' && e.deltaY && fresh) { wheelStep = now; cycleWeapon(e.deltaY > 0 ? 1 : -1); }
}, { passive: true });

/* --------------------------------------------------------------- boss AI */
function lerpAngle(a, b, k) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * k; }
function shootBoss() {
  fire();
  const pr = projectiles[projectiles.length - 1]; if (!pr) return;
  const tgtP = V3(player.pos.x, 1.15, player.pos.z), from = pr.m.position.clone();
  const dir = tgtP.sub(from).normalize(); dir.x += (Math.random() - 0.5) * 0.05; dir.y += (Math.random() - 0.5) * 0.04; dir.z += (Math.random() - 0.5) * 0.05; dir.normalize();
  pr.v.copy(dir).multiplyScalar(projSpeed); pr.m.quaternion.setFromUnitVectors(V3(0, 0, 1), dir); sfx.boss();
}
const novaRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 48), new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending }));
novaRing.rotation.x = -Math.PI / 2; novaRing.visible = false; scene.add(novaRing);
const novaGeo = new THREE.SphereGeometry(0.17, 10, 8), novaMat = new THREE.MeshBasicMaterial({ toneMapped: false }); novaMat.color.setRGB(6, 2.2, 0.6);
function fireNova() {
  const off = Math.random() * 6.28, n0 = 18; sfx.boss(); sfx.boom(); camShake = Math.max(camShake, 0.6); flashA = 0.35; flashRGB = '255,120,40';
  for (let i = 0; i < n0; i++) { if (i % 6 === 0) continue; const a = off + i / n0 * 6.28318, m = new THREE.Mesh(novaGeo, novaMat); m.position.set(boss.pos.x + Math.sin(a) * 1.4, 1.0, boss.pos.z + Math.cos(a) * 1.4); scene.add(m); projectiles.push({ m, v: V3(Math.sin(a) * 8.5, 0, Math.cos(a) * 8.5), life: 3.4, dmg: 12, col: 0xff7a20 }); }
}
function summonCeiling(n) {
  if (ROBO) { callScrap(n, player.pos, 4, 7); return; }
  for (let k = 0; k < n; k++) for (let tr = 0; tr < 8; tr++) {
    const a = Math.random() * 6.28, d = 4 + Math.random() * 3, x = player.pos.x + Math.sin(a) * d, z = player.pos.z + Math.cos(a) * d; if (solidAt(x, z)) continue;
    const sk = spawnSkitter({ x, z }); if (sk) { sk.mode = 'ceil'; sk.h = ceilAt(sk.pos.x, sk.pos.z); sk.cl = 1; sk.cdMode = 0.6; sk.scaleIn = 0.6; } break;
  }
}
function callScrap(n, at, near, far) {   // wakes fresh maintenance units on open floor round a point, never more than six at once
  for (let k = 0; k < n; k++) for (let tr = 0; tr < 10; tr++) {
    if (oddities.filter(o => o.kind === 'scrap' && o.awake).length >= 6) return;
    const a = Math.random() * 6.28, d = near + Math.random() * (far - near), x = at.x + Math.sin(a) * d, z = at.z + Math.cos(a) * d; if (solidAt(x, z) || !losClear(at.x, at.z, x, z)) continue;
    const o = spawnOdd('scrap', { x, z }); o.awake = true; spark(V3(x, 0.8, z), 1.4, 0xffc060); break;
  }
}
function updateBoss(dt) {
  const b = boss; if (!b.dormant && !b.dead && cineT <= 0 && !b.charging && flinching(b, dt, null, 'boss', { dur: 0.22, cd: 3.5, min: b.max * 0.04, sum: true })) return;
  if (isTitan) { updateTitan(dt); return; } if (isBaron) { updateBaron(dt); return; } if (isLevi) { updateLevi(dt); return; } if (isDragon) { updateDragon(dt); return; } if (isWorm) { updateWorm(dt); return; } if (isMany) { updateMany(dt); return; } if (isWidow) { updateWidow(dt); return; } if (isChoir) { updateChoir(dt); return; } if (isWarden) { updateWarden(dt); return; } if (isHellcat) { updateHellcat(dt); return; }
  if (b.dormant) return;
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); b.moving = false; b.roarOv = 0; novaRing.visible = false;
    if (b.deathT < 0.9) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.11 + Math.random() * 0.1; const p = V3(b.pos.x + (Math.random() - 0.5) * 3, 0.4 + Math.random() * 2.6, b.pos.z + (Math.random() - 0.5) * 3); spark(p, 1.2 + Math.random() * 1.4, Math.random() < 0.5 ? 0xff8a30 : 0xffd060); if (Math.random() < 0.4) { sfx.boom(); camShake = Math.max(camShake, 0.5); } } }
    if (!b.thud && b.deathT > 0.62) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(); } }
    return;
  }
  b.hit = Math.max(0, b.hit - dt * 6);
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz);
  const enr = b.hp < b.max * 0.5;
  if (enr && !b.p2 && cineT <= 0) { b.p2 = true; b.stagger = 2.2; b.novaT = 5; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,40,20'; toast('CREATURE-01 // ENRAGED', 2200); }
  const stg = b.stagger > 0; if (stg) b.stagger -= dt;
  const rt = cineT > 0 ? ((cineT > 0.7 && cineT < 3.3) ? 1 : 0) : ((stg || b.nova > 0) ? 1 : 0);
  b.roarOv = lerp(b.roarOv || 0, rt, 1 - Math.exp(-dt * 7));
  b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 2.4));
  if (cineT > 0) { b.moving = false; return; }
  const bLos = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  b.moving = (dist > (enr ? 5 : 8.5) || !bLos) && player.hp > 0 && !stg && !(b.nova > 0);
  if (b.moving) { const sp = (enr ? 2.9 : 2.2) * walkBlend; steerDir(b.pos, _sd); b.pos.x += _sd.x * sp * dt; b.pos.z += _sd.z * sp * dt; }
  resolve(b.pos, 1.0);
  if (player.hp <= 0) { novaRing.visible = false; return; }
  if (stg) { b.attackT = Math.max(b.attackT, 1.0); return; }
  if (b.nova > 0) {
    b.nova -= dt; const k = 1 - Math.max(0, b.nova) / 1.2; novaRing.visible = true; novaRing.position.set(b.pos.x, 0.06, b.pos.z); novaRing.scale.setScalar(1 + k * 5.5); novaRing.material.opacity = 0.15 + k * 0.6;
    b.attackT = Math.max(b.attackT, 0.8); camShake = Math.max(camShake, 0.15 * k);
    if (b.nova <= 0) { novaRing.visible = false; fireNova(); b.novaT = 8 + Math.random() * 3; }
    return;
  }
  if (b.p2) { b.novaT -= dt; if (b.novaT <= 0 && bLos && dist < 24) { b.nova = 1.2; sfx.roar(true); } }
  if (!bLos && b.attackT < 0.6) b.attackT = 0.6;
  b.attackT -= dt;
  if (b.attackT < 0.45 && b.attackT > 0 && !b.charging && b.burstLeft <= 0) { b.charging = true; sfx.charge(); }
  if (b.attackT <= 0) {
    b.charging = false;
    if (b.burstLeft <= 0) b.burstLeft = enr ? 3 : 1;
    shootBoss(); b.burstLeft--;
    b.attackT = b.burstLeft > 0 ? 0.26 : (enr ? 1.5 : 2.3) + Math.random() * 0.8;
  }
}
function updateProjectilesGame(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i], pos = p.m.position; let kill = false;
    p.life -= dt; pos.addScaledVector(p.v, dt);
    if (pos.y < 0 || pos.y > ceilAt(pos.x, pos.z) || solidAt(pos.x, pos.z)) kill = true;
    if (!kill && player.hp > 0 && Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z) < 0.55 && pos.y < 1.9 && pos.y > 0) { hurtPlayer(p.dmg || 14, player.pos.x - p.v.x, player.pos.z - p.v.z); if (p.web) { webT = 2.8; toast('STUCK IN WEB', 900); } kill = true; }
    if (kill && p.splash) { spark(pos, 2.4, 0xff8030); sfx.boom(0.7); camShake = Math.max(camShake, 0.45); if (player.hp > 0 && Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z) < 2.6 && losClear(pos.x - p.v.x * 0.03, pos.z - p.v.z * 0.03, player.pos.x, player.pos.z)) hurtPlayer(p.splash, pos.x, pos.z); }
    if (kill) { spark(pos, 0.6, p.col || 0xff3a24); scene.remove(p.m); projectiles.splice(i, 1); }
    else if (p.life <= 0) { scene.remove(p.m); projectiles.splice(i, 1); }
  }
}

/* ----------------------------------------------------------------- flow */
function show(id, on) { $(id).classList.toggle('show', on); }
function resetGame() {
  boss.hp = boss.max; boss.dead = false; boss.deathT = 0; boss.deadTime = 0; boss.thud = false; { const rc = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(rc.x, 0, rc.z + 2); } boss.yaw = 0; boss.attackT = 3; boss.burstLeft = 0; boss.charging = false; boss.hit = 0; boss.p2 = false; boss.nova = 0; boss.stagger = 0; boss.roarOv = 0; boss.fin = false; cineT = 0; flashA = 0; novaRing.visible = false;
  { const sc = cellCenter(CX, SZ); player.pos.set(sc.x, 0, sc.z); safeAt = null; } player.yaw = SD.layout.face || 0; player.pitch = 0; player.hp = 100; player.armor = 0; player.boost = 0;
  for (const p of projectiles) scene.remove(p.m); projectiles.length = 0;
  for (const s of [...skitters]) killSkitter(s, true);
  for (const s of [...huggers]) killHugger(s, true); hugOn = null; hugCover = 0;
  for (const s of [...sloughs]) killSlough(s, true);
  for (const o of [...oddities]) killOdd(o, true); clearWrecks();
  for (const s of [...shellbacks]) killShellback(s, true);
  spawnT = 5; score = 0; combo = 0; comboT = 0; bossBonus = 0; kills = 0; shotsF = 0; shotsH = 0; playTime = 0; overT = 0; dmgA = 0;
  tentacles.forEach(t => { t.wave = t.wave0; });
  resetBrute(); resetFog(); dragonClear(); dg.g.visible = false; gb.g.visible = false; gb.warn.visible = false; if (tn.m) tn.m.g.visible = false; if (lv.g) { lv.g.visible = false; lv.ring.visible = false; } resetWorld();
  carryIn = 0; const cy = (STAGE > 1 && !CUSTOM) ? JSON.parse(localStorage.getItem('c3d.carry') || 'null') : null;
  if (cy) { score = carryIn = cy.score; Object.assign(wst.owned, cy.owned); Object.assign(wst.ammo, cy.ammo); wst.mag = cy.mag; player.armor = cy.armor || 0; for (const [t, min, has] of STAGE >= 20 ? [['bullets', 500, true], ['shells', 90, wst.owned.shotgun || wst.owned.twin], ['cells', 180, wst.owned.plasma || wst.owned.rail], ['nails', 300, wst.owned.nail], ['rockets', 20, wst.owned.rocket], ['grenades', 18, wst.owned.grenade]] : [['bullets', 200, true], ['shells', 30, wst.owned.shotgun || wst.owned.twin], ['cells', 60, wst.owned.plasma || wst.owned.rail]]) if (has) wst.ammo[t] = Math.max(wst.ammo[t] || 0, min); applyModel(); hudKey = ''; }
}
function begin() {
  tallyRun++; ac(); startAmbience(); beginT = performance.now(); sfx.sting('start'); if (state !== 'play' && (!started || state === 'over')) sfx.slam(0.8);
  const fresh = !started || state === 'over';
  if (fresh) { resetGame(); started = true; }
  state = 'play'; $('start').classList.remove('next'); show('start', false); show('end', false); track('start', { mode: '3d', stage: STAGE, diff: diffKey });
  grabMouse(); if (fresh && ROBO) playMovie('scrap');
}
/* In-game entrance movies. Each plays once per browser tab, so dying and retrying goes straight back to the fight.
   Click, SPACE or ENTER skips. Anything that stops the video (no codec, a missing file, a stall) just ends it. */
const MOVIE_SRC = name => 'sprites/movies/' + name + '.mp4', movieCache = {}, movieQueue = [];
const BOSS_MOVIE = { creature: 'creature', worm: 'dune_worm', many: 'many_arm', widow: 'widow', baron: 'grave_baron', titan: 'titan', choir: 'choir', warden: 'warden', hellcat: 'hellcat', dragon: 'dragon', levi: 'leviathan' };   // by BK
const MID_MOVIE = { 0: 'brute', 4: 'butterfly', 5: 'walker' };   // by MK
const ODD_MOVIE = { fairy: 'fairy', cube: 'gelatin_cube', maw: 'maw', nurse: 'nurse', bird: 'carrion_bird', blister: 'blister', eye: 'orbit_eye', crab: 'crystal_crab' };   // by oddity kind, on first sight
const CRAWL_MOVIES = ['skitter', 'facehugger', 'shellback', 'slough'];   // the monsters with lists of their own, same rule
let movieAt = -1e9;   // when the last one ended: ordinary monsters leave a breather between their entrances
function meetCrawlers() {
  [skitters, huggers, shellbacks, sloughs].forEach((list, i) => {
    const name = CRAWL_MOVIES[i];
    if (movie || performance.now() - movieAt < 25000 || movieSeen(name)) return;
    if (list.some(s => Math.hypot(player.pos.x - s.pos.x, player.pos.z - s.pos.z) < 12 && losClear(s.pos.x, s.pos.z, player.pos.x, player.pos.z))) playMovie(name);
  });
}
function movieSeen(name) { try { return !!sessionStorage.getItem('c3d.mv.' + name); } catch (e) { return false; } }
function loadMovie(name) { if (!movieCache[name]) { const v = document.createElement('video'); v.preload = 'auto'; v.playsInline = true; v.src = MOVIE_SRC(name); movieCache[name] = v; } return movieCache[name]; }
function playMovie(name) {
  if (!name || BOT || movieSeen(name)) return;
  if (movie) { if (movie.name !== name && !movieQueue.includes(name)) movieQueue.push(name); return; }   // two can wake at once
  try { sessionStorage.setItem('c3d.mv.' + name, '1'); } catch (e) {}
  const v = loadMovie(name), box = $('movie'), born = performance.now(); box.querySelectorAll('video').forEach(o => o.remove()); box.prepend(v); box.className = 'on'; mouseDown = false; duck(true);
  const end = () => {
    if (!movie || movie.v !== v) return; clearTimeout(movie.timer); movie = null; movieAt = performance.now(); v.pause(); v.onended = v.onerror = null; duck(false); mouseDown = false;
    if (movieQueue.length) { playMovie(movieQueue.shift()); if (movie) return; }
    box.className = 'on out'; setTimeout(() => { if (!movie) { box.className = ''; v.remove(); } }, 320);
  };
  movie = { name, v, born, end, timer: setTimeout(end, 14000) };
  v.onended = v.onerror = end; v.muted = isMuted(); v.currentTime = 0;
  v.play().catch(() => { v.muted = true; return v.play(); }).catch(end);
}
function skipMovie(e) {
  if (!movie || (e.type === 'keydown' && e.code !== 'Space' && e.code !== 'Enter')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (performance.now() - movie.born > 700) movie.end();   // a shot already on its way must not skip it
}
addEventListener('mousedown', skipMovie, true); addEventListener('keydown', skipMovie, true);

/* The right-drag fallback is only for browsers that can never lock the mouse. Once it has locked, a refusal is temporary
   (Chrome refuses right after ESC): stay paused and let the next click try again. */
let everLocked = false;
function lockFailed() { if (!everLocked) softLock = true; }
function grabMouse() { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(lockFailed); } catch (e) { lockFailed(); } }
/* The intermission: each figure rattles up and lands with a thud, the score ends in a BOOM, then the rank is stamped.
   A click anywhere but a button jumps to the end of the count. */
let tallyRun = 0, tallySkip = false;
const fmtTime = v => Math.floor(v / 60) + ':' + String(Math.floor(v % 60)).padStart(2, '0');
function boomFx(el, v) {
  sfx.slam(v); el.classList.remove('slam'); void el.offsetWidth; el.classList.add('slam'); setTimeout(() => el.classList.remove('slam'), 600);
  const f = document.createElement('div'); f.className = 'tl-flash'; document.body.appendChild(f); setTimeout(() => f.remove(), 700);
}
function countUp(b, to, ms, fmt, run, quiet) {
  return new Promise(done => {
    const t0 = performance.now(); let at = 0;
    const step = () => {
      if (run !== tallyRun) return;
      const now = performance.now(), k = tallySkip ? 1 : Math.min(1, (now - t0) / ms); b.textContent = fmt(Math.round(to * k));
      if (k >= 1) return done();
      if (!quiet && to > 0 && now - at >= 48) { at = now; sfx.tally(k); }
      setTimeout(step, 24);
    };
    step();
  });
}
function sparksAt(el, n, power) { const r = el.getBoundingClientRect(); fx2d.burst(r.left + r.width / 2, r.top + r.height / 2, n, power); }
async function tally(rows, newBest) {
  const run = ++tallyRun, end = $('end'), wait = ms => new Promise(r => setTimeout(r, tallySkip ? 0 : ms)); tallySkip = false;
  await wait(550);
  for (const [i, r] of rows.entries()) {
    const el = $('tl' + i), last = i === rows.length - 1; el.classList.add('on');
    await countUp(el.lastElementChild, r[1], last ? 1300 : 650, r[2], run);
    if (run !== tallyRun) return;
    el.classList.add('thud'); if (last) { boomFx(end, 1); sparksAt(el.lastElementChild, 90, 1); } else if (!tallySkip) sfx.tallyEnd();
    await wait(last ? 750 : 260);
    if (run !== tallyRun) return;
  }
  const rk = end.querySelector('.rank'); if (rk) { rk.classList.add('on'); boomFx(end, 0.75); sparksAt(rk, endWin ? 160 : 60, 1.4); if (endWin) for (let i = 1; i <= 4; i++) setTimeout(() => { if (run === tallyRun) { fx2d.burst(innerWidth * (0.12 + Math.random() * 0.76), innerHeight * (0.12 + Math.random() * 0.45), 70, 0.8); sfx.tallyEnd(); } }, i * 330); }
  const nb = $('tlBest'); if (nb) nb.textContent = newBest;
}
$('end').addEventListener('pointerdown', e => { if (!e.target.closest('button, input, a')) tallySkip = true; });
function endGame(win) {
  state = 'over'; mouseDown = false; music.stop(); bgmOn = false; try { document.exitPointerLock(); } catch (e) {}
  const acc = shotsF ? Math.min(100, Math.round(shotsH / shotsF * 100)) : 0;
  track('end', { mode: '3d', stage: STAGE, diff: diffKey, win: !!win, t: Math.round(playTime * 10) / 10, kills, acc, score: Math.round(score), x: Math.round(player.pos.x * 10) / 10, z: Math.round(player.pos.z * 10) / 10 });
  $('endTitle').innerHTML = win ? `<small>LEVEL ${STAGE}</small>CLEAR` : `YOU DIED<em>LEVEL ${STAGE}</em>`; $('end').classList.toggle('dead', !win);
  const D = DIFFS[diffKey], found = secrets.filter(q => q.open).length, secretB = win ? found * 3000 + (secrets.length && found === secrets.length ? 2000 : 0) : 0, timeB = win ? Math.max(0, Math.round((240 + switches.length * 60 - playTime) * 25)) : 0, bossB = win ? 5000 : 0, accB = Math.round(acc * 10);
  const stageTotal = Math.round((score - carryIn + timeB + bossB + accB + secretB) * D.mult), total = Math.round((score + timeB + bossB + accB + secretB) * D.mult), prev = best(), isBest = total > prev; if (isBest && !CUSTOM) localStorage.setItem('c3d.best.' + diffKey, total);
  const rank = !win ? 'F' : stageTotal >= 14000 ? 'S' : stageTotal >= 10000 ? 'A' : stageTotal >= 7000 ? 'B' : 'C';
  endWin = win; if (win && !CUSTOM) localStorage.setItem('c3d.carry', JSON.stringify({ score: Math.round(score + timeB + bossB + accB + secretB), owned: wst.owned, ammo: wst.ammo, mag: wst.mag, armor: player.armor }));
  finalWin = !!win && !CUSTOM && STAGE >= FINAL_STAGE; $('bRestart').textContent = finalWin ? 'END ROLL' : win ? 'NEXT LEVEL' : 'RETRY';
  const rows = [['KILLS', kills, String], ['ACCURACY', acc, v => v + '%'], ...(secrets.length ? [['SECRETS', found, v => v + '/' + secrets.length]] : []), ['TIME', Math.round(playTime), fmtTime], ['SCORE', total, String]];
  $('endMsg').innerHTML = `<div class="tl-deck">${SD.title}</div>` + rows.map((r, i) => `<div class="tl${r[0] === 'SCORE' ? ' score' : ''}" id="tl${i}"><span>${r[0]}</span><b>${r[2](0)}</b></div>`).join('') +
    `${win ? `<b class="rank">${rank}</b>` : ''}<div class="tl-best" id="tlBest"></div><div class="sub">${diffKey.toUpperCase()} &nbsp;/&nbsp; KILLS ${score} + CLEAR ${bossB} + SPEED ${timeB} + AIM ${accB} + SECRET ${secretB} &nbsp; x${D.mult}</div>`;
  shareInfo = CUSTOM ? null : { win: !!win, rank, total, stage: STAGE, time: playTime.toFixed(1), diff: diffKey.toUpperCase(), kills, acc, deck: SD.title, gate: SD.bossless ? MIDNAME : BNAME, best: isBest }; $('bShare').textContent = win ? 'SHARE ON X' : 'SHARE THIS DEATH ON X'; $('bShare').style.display = shareInfo ? 'block' : 'none'; $('bCard').style.display = shareInfo && win && STAGE <= 50 ? 'block' : 'none'; $('endWho').style.display = shareInfo ? '' : 'none'; $('handle').value = localStorage.getItem('c3d.handle') || ''; showName();
  window.__botResult = { win: !!win, t: +playTime.toFixed(1), hp: Math.round(Math.max(0, player.hp)), dmg: Math.round(botS.dmg), kills, acc, stage: STAGE, diff: diffKey, rank };
  if (!CUSTOM && !BOT) {   // auto save and ranking
    if (win && STAGE < FINAL_STAGE) localStorage.setItem('c3d.stage', STAGE + 1);
    net.pushSave(); net.pushScore(total, STAGE, diffKey);
  }
  if (win) sfx.sting('win'); else sfx.sting('lose');
  show('end', true); if (win) { flashA = 1; flashRGB = '255,225,150'; camShake = 0.6; }
  tally(rows, isBest ? 'NEW BEST' : 'BEST ' + prev);
}
let shareInfo = null;
const SHARE_CARDS = ['blister', 'bone_stalker', 'butterfly', 'carrion_bird', 'crystal_crab', 'facehugger', 'flesh_turret', 'gelatin_cube', 'grave_baron', 'hell_fairy', 'hellcat', 'leviathan', 'maw', 'nurse', 'orbit_eye', 'shellback', 'slough', 'space_dragon', 'the_fog', 'crawler', 'splitter', 'rotten_crew', 'stitch', 'lasher', 'dripper', 'wire_child', 'tick', 'herd_thing', 'rock_maw', 'sand_leech', 'fly_swarm', 'egg_mother', 'hatchling', 'tumor', 'gut_snake', 'leech_queen', 'mirror', 'bell_head', 'angler', 'throne', 'firstborn'];   // one card per specimen: sprites/share/m/<name>.html + .jpg
$('bShare').onclick = () => {
  if (!shareInfo) return; const s = shareInfo; const hn = (net.player() ? net.player().name : $('handle').value.trim()).slice(0, 16); localStorage.setItem('c3d.handle', hn);
  const wlen = t => [...t].reduce((a, c) => a + (c.charCodeAt(0) > 0x2fff ? 2 : 1), 0);   // X counts wide characters double; the link counts 23
  const head = hn ? 'by ' + hn + '\n' : '', tags = '#MONSTERSHIP #threejs #indiegame';
  const lines = s.win ? [
    `MONSTER SHIP  LEVEL ${s.stage} CLEAR  // ${s.deck}`,
    `最後の扉を守る ${s.gate} を倒して脱出!`,
    `RANK ${s.rank} / SCORE ${s.total}${s.best ? ' (BEST)' : ''} / ${s.diff}`,
    `TIME ${s.time}s / KILLS ${s.kills} / ACC ${s.acc}%`,
    s.rank === 'S' ? '完璧な脱出。ここまで来られるか?' : '生きて出られるか。ブラウザで遊べる無料FPS。'
  ] : [
    `MONSTER SHIP  LEVEL ${s.stage} // ${s.deck}`,
    `${s.gate} の待つ最後の扉にたどり着けず、力尽きた…`,
    `TIME ${s.time}s / KILLS ${s.kills} / ACC ${s.acc}% / ${s.diff}`,
    'あなたは最後の扉まで行ける? ブラウザで遊べる無料FPS。'
  ];
  let text; for (let drop = 0; ; drop++) {   // drop the optional lines (last first) until it fits in 280
    const keep = lines.slice(0, lines.length - drop), t = head + keep.join('\n') + '\n' + (drop < 2 ? tags : '#MONSTERSHIP');
    if (wlen(t) + 24 <= 278 || keep.length <= 2) { text = t; break; }
  }
  const card = SHARE_CARDS[Math.random() * SHARE_CARDS.length | 0], url = `https://creature.s-quad.com/sprites/share/${s.win && s.stage <= 50 ? 'lv/' + s.stage : 'm/' + card}.html`;   // a different monster on the link card each time (only those with muse's painted art)
  const full = text + '\n' + url;
  try { navigator.clipboard.writeText(full).catch(() => {}); } catch (e) {}   // the composer sometimes opens empty (app window / login redirect), so the text is also on the clipboard
  toast('POST TEXT COPIED  //  PASTE IT IF THE X WINDOW OPENS EMPTY', 4200); { const b = $('bShare'), t0 = b.textContent; b.textContent = 'COPIED - PASTE IF EMPTY'; setTimeout(() => { b.textContent = t0; }, 4200); }
  window.open('https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url), '_blank');
};
/* a picture of this very clear (level card + rank, score, name) to attach to a post */
$('bCard').onclick = async () => {
  const s = shareInfo; if (!s) return;
  const img = new Image(); img.src = `sprites/share/lv/${s.stage}.jpg`; try { await img.decode(); } catch (e) { toast('COULD NOT LOAD THE CARD'); return; }
  const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  g.fillStyle = '#0a0304'; g.fillRect(0, 514, 1200, 116); g.fillStyle = '#ff3a1a'; g.fillRect(0, 512, 1200, 4);
  const name = net.player() ? net.player().name : $('handle').value.trim();
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#ffd24a'; g.font = '50px Impact, sans-serif';
  g.fillText(`RANK ${s.rank}    SCORE ${s.total.toLocaleString('en-US')}    TIME ${fmtTime(Math.round(+s.time))}`, 600, 574);
  g.fillStyle = '#f2e6e2'; g.font = '28px Impact, sans-serif'; g.fillText(`${name ? name + '  //  ' : ''}${s.diff}  //  creature.s-quad.com`, 600, 613);
  const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `monstership-level${s.stage}.png`; a.click(); window.__card = a.href;
};
async function showBest(loud) {
  const el = $('bestTxt'), to = +best() || 0, run = ++tallyRun; tallySkip = false;
  el.innerHTML = to ? 'BEST <b>0</b>' : ''; if (!to) { if (loud) sfx.tallyEnd(); return; }
  await countUp(el.lastElementChild, to, 800, String, run, !loud); if (loud && run === tallyRun) boomFx($('start'), 0.8);
}
function setDiff(k) { diffKey = k; localStorage.setItem('c3d.diff', k); document.querySelectorAll('#diff button').forEach(b => b.classList.toggle('on', b.dataset.d === k)); showBest(false); }
document.querySelectorAll('#diff button').forEach(b => b.onclick = () => { ac(); setDiff(b.dataset.d); showBest(true); }); setDiff(diffKey);
$('bRestart').onclick = () => { if (finalWin) { runCredits({ stage: STAGE, rank: shareInfo && shareInfo.rank, score: shareInfo && shareInfo.total, time: shareInfo && shareInfo.time }); return; } if (endWin) { if (!CUSTOM) localStorage.setItem('c3d.stage', STAGE + 1); try { sessionStorage.setItem('c3d.next', '1'); } catch (e) {} location.reload(); } else { state = 'over'; begin(); } };
/* The title menu. A user name is needed before a game starts. NEW GAME begins at level 1; LOAD GAME picks up this
   browser's save (or the further one kept on the server under the name). */
async function haveName() {
  if (CUSTOM || BOT || net.player()) return true;
  if (!$('pname').value.trim()) { $('pmsg').textContent = 'ゲームを始めるには USER NAME を入れてください'; $('pname').focus(); sfx.tallyEnd(); return false; }
  const err = await doRegister();
  return !!net.player() || err === 'サーバーにつながりません';   // a server that is down must not lock the game
}
async function play() { if (await haveName()) begin(); }
const savedDiff = diffKey;
$('bStart').onclick = play;
if (STAGE > 1 && !CUSTOM) {
  const dv = $('diff'), np = document.createElement('p');
  np.style.cssText = 'color:#8a8f9c;font-size:12px;letter-spacing:.2em;margin:6px 0'; np.textContent = 'DIFFICULTY // ' + diffKey.toUpperCase();
  if (dv) { dv.style.display = 'none'; dv.parentNode.insertBefore(np, dv); }
  $('startTitle').textContent = 'STAGE ' + STAGE + ' // ' + SD.title; $('startMsg').textContent = 'Deeper in the derelict. The layout has changed and the enemies are tougher. Your weapons and ammo carry over.';
  $('bStart').textContent = 'LOAD GAME'; $('bLoad').style.display = 'none'; $('bNew').style.display = '';
  $('bStart').onclick = () => { if (diffKey !== savedDiff) setDiff(savedDiff); play(); };
  let armed = false;
  $('bNew').onclick = async () => {
    if (!(await haveName())) return;
    if (!armed) {   // the first press only opens the choice: starting over throws the save away
      armed = true; if (dv) dv.style.display = ''; np.textContent = 'NEW GAME はレベル' + STAGE + 'の進行を消します。難易度を選んで、もう一度押してください';
      $('bNew').textContent = 'ERASE AND START'; return;
    }
    localStorage.removeItem('c3d.stage'); localStorage.removeItem('c3d.carry'); await net.pushSave();
    try { sessionStorage.setItem('c3d.next', '1'); } catch (e) {}
    location.reload();
  };
}
/* Arriving from NEXT LEVEL: the next deck is built by a reload, and the browser gives the mouse only to a click or key,
   so that one press is all that is asked for (anywhere on the screen). */
if ($('start').classList.contains('next')) {
  try { sessionStorage.removeItem('c3d.next'); } catch (e) {}
  const waiting = () => $('start').classList.contains('next');
  $('startTitle').textContent = 'LEVEL ' + STAGE; $('startMsg').textContent = SD.title + '  //  CLICK OR PRESS ENTER'; $('bStart').textContent = 'START';
  $('start').addEventListener('click', () => { if (waiting()) begin(); });
  addEventListener('keydown', e => { if (waiting() && !e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); begin(); } });
}
/* the user name on the title screen */
function showName() {
  const p = net.player(); $('who').classList.toggle('in', !!p); $('endWho').classList.toggle('in', !!p); if (p) { $('pmsg').textContent = 'PLAYER  ' + p.name; $('endName').textContent = 'PLAYER  ' + p.name; }
  else $('endNameMsg').textContent = '名前を登録するとランキングに載ります';
}
async function doRegister() {
  const name = $('pname').value.trim(); if (!name || $('bName').disabled) return 'busy';
  $('bName').disabled = true; $('pmsg').textContent = '...';
  const err = await net.register(name); $('bName').disabled = false;
  if (err) { $('pmsg').textContent = err; sfx.tallyEnd(); } else { showName(); sfx.slam(0.6); }
  return err;
}
$('bName').onclick = () => { ac(); doRegister(); };
async function endRegister() {   // the same registration, offered right after a clear (the run just finished goes on the board)
  const name = $('handle').value.trim(); if (!name || $('bName2').disabled) return;
  $('bName2').disabled = true; $('endNameMsg').textContent = '...';
  const err = await net.register(name); $('bName2').disabled = false;
  if (err) { $('endNameMsg').textContent = err; sfx.tallyEnd(); return; }
  if (shareInfo) net.pushScore(shareInfo.total, shareInfo.stage, diffKey);
  showName(); sfx.slam(0.6);
}
$('bName2').onclick = endRegister;
$('handle').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) endRegister(); });
$('pname').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) doRegister(); });
showName();
if (!CUSTOM && !/(^|[?&#])bot\b/.test(location.search + location.hash)) net.restoreSave().then(more => { if (more && state !== 'play' && !started) location.reload(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; if (locked) { everLocked = true; softLock = false; } });
document.addEventListener('pointerlockerror', lockFailed);
canvas.addEventListener('mousedown', () => { if (state === 'play' && !locked) grabMouse(); });   // a click on the game always takes the mouse back
let dashW = false, lastW = -9;   /* double-tap W to dash */
addEventListener('keydown', e => { if (e.code === 'KeyW' && !e.repeat) { const n = performance.now(); if (n - lastW < 320) dashW = true; lastW = n; } keys.add(e.code); if (e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', e => { if (e.code === 'KeyW') dashW = false; keys.delete(e.code); });
addEventListener('mousedown', e => { if (e.button === 0 && state === 'play') mouseDown = true; });
addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (state !== 'play' || cineT > 0) return;
  if (locked || (softLock && (e.buttons & 2))) {
    player.yaw -= e.movementX * 0.0022; player.pitch = clamp(player.pitch - e.movementY * 0.0022, -1.45, 1.45);
  }
});

/* ------------------------------------------------------------------ post */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.5, 1.0);
composer.addPass(bloom); composer.addPass(new OutputPass());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

/* =========================================================================
   MID-BOSS: BRUTE  (long clawed arms, ring-of-fangs maw, eyes in the back)
   ========================================================================= */
let gStage = 'mid', camShake = 0;
const brMat = makeSkin({ flesh: 0x7d6a88, bone: 0xd6ccd8, scale: 3.2, bias: 0.0, width: 0.04, glow: 0.0, rough: 0.5 });
brMat.emissive = new THREE.Color(0x4a3058); brMat.emissiveIntensity = 0.85; // self-lit: BRUTE must read even in a pitch-dark corridor / up close
const brDark = makeSkin({ flesh: 0x3a2c46, bone: 0x8f7f9a, scale: 4, bias: 0.0, width: 0.05, glow: 0.0, rough: 0.55 });
const mawMat = makeSkin({ flesh: 0x7b2c3d, bone: 0xe8a9b0, scale: 5, bias: 0.0, width: 0.06, glow: 0.0, rough: 0.4 });
const brMouth = new THREE.MeshStandardMaterial({ color: 0x180005, emissive: 0x8a0a14, emissiveIntensity: 1.2, roughness: 0.6 });
const brEyes = [glow(2.6, 0xff1a0a), glow(2.1, 0xff2a10)];
brEyes.forEach(e => glowMats.splice(glowMats.findIndex(g => g.m === e), 1));   // animated separately

const bRoot = new THREE.Group(); scene.add(bRoot);
// beacon so BRUTE is never lost in the dark: red glow light + fog-proof halo sprite
const bruteGlow = new THREE.PointLight(0xff3018, 9, 17, 1.4); bruteGlow.position.set(0, 2.4, 0); bRoot.add(bruteGlow);
const bruteHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,90,50,0.95)'); g.addColorStop(0.35, 'rgba(255,40,20,0.35)'); g.addColorStop(1, 'rgba(255,20,10,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, transparent: true }));
bruteHalo.scale.set(3.2, 3.2, 1); bruteHalo.position.set(0, 2.6, 0); bruteHalo.renderOrder = 5; bRoot.add(bruteHalo);
const bHips = new THREE.Group(); bRoot.add(bHips);
const bTorso = new THREE.Group(); bTorso.rotation.order = 'YXZ'; bHips.add(bTorso);
const BTILT = 0.85;
const bPelvis = blob(0.45, 0.34, 0.4, brDark, { amp: 0.1 }); bPelvis.position.set(0, 0, -0.05); bHips.add(bPelvis);
const bBody = blob(0.58, 0.64, 0.52, brMat, { amp: 0.13, freq: 1.5 }); bBody.position.set(0, 0.55, 0); bTorso.add(bBody);
const bHump = blob(0.46, 0.42, 0.42, brMat, { amp: 0.14 }); bHump.position.set(0, 0.95, -0.3); bTorso.add(bHump);

// the maw: a plate of pink flesh with concentric rings of fangs
const mawG = new THREE.Group(); mawG.position.set(0, 0.82, 0.52); mawG.rotation.x = 0.3; mawG.scale.setScalar(1.35); bTorso.add(mawG);
mawG.add(blob(0.54, 0.54, 0.13, mawMat, { amp: 0.06 }));
{
  const hole = mesh(new THREE.CircleGeometry(0.35, 36), new THREE.MeshBasicMaterial({ color: 0x050002 })); hole.position.z = 0.14; hole.castShadow = false; mawG.add(hole);
  const deep = mesh(new THREE.CircleGeometry(0.17, 24), brMouth); deep.position.z = 0.145; deep.castShadow = false; mawG.add(deep);
  [[0.32, 22, 0.21], [0.23, 15, 0.18], [0.14, 9, 0.14]].forEach(([r, n, len], ri) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ri * 0.4, t = cone(0.024, len * (0.8 + rnd() * 0.4), toothMat, 6);
      t.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.14);
      t.quaternion.setFromUnitVectors(UP, V3(-Math.cos(a) * 0.75, -Math.sin(a) * 0.75, 0.65).normalize()); mawG.add(t);
    }
  });
  for (let i = 0; i < 7; i++) {                          // pink flaps around the rim
    const a = (i / 7) * Math.PI * 2 + 0.3;
    mawG.add(claw(V3(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.04), V3(Math.cos(a), Math.sin(a), 0.35), 0.4 + (i % 3) * 0.12, 0.04, V3(0, 0, -1), mawMat));
  }
}
// back: eye pits, hollows and horns
function backPoint(c, rr) { const n = V3(rnd() - 0.5, 0.35 + rnd() * 0.65, -0.1 - rnd() * 0.7).normalize(); return { p: V3(c.x + n.x * rr.x, c.y + n.y * rr.y, c.z + n.z * rr.z), n }; }
for (let i = 0; i < 11; i++) {
  const { p, n } = backPoint(V3(0, 0.75, -0.1), V3(0.58, 0.62, 0.5));
  if (i < 6) eyeSpot(bTorso, p, 0.045 + rnd() * 0.03, n, brEyes[i % 2]);
  else { const h = sphere(0.07 + rnd() * 0.05, darkMat, 12, 8); h.scale.z = 0.4; h.position.copy(p); h.quaternion.setFromUnitVectors(V3(0, 0, 1), n); bTorso.add(h); }
}
for (let i = 0; i < 8; i++) {
  const { p, n } = backPoint(V3(0, 0.8, -0.2), V3(0.5, 0.55, 0.5));
  const sp = claw(p, V3(n.x * 0.6, 1, n.z * 0.5 - 0.5), 0.55 + rnd() * 0.45, 0.07, V3(0, 0, -1), brDark); bTorso.add(sp);
}

// arms: long, lumpy, with huge hands
function makeBigHand() {
  const h = new THREE.Group();
  const palm = blob(0.2, 0.09, 0.24, brMat, { amp: 0.08 }); palm.position.z = 0.12; h.add(palm);
  for (let f = 0; f < 4; f++) {
    const x = (f - 1.5) * 0.1, pts = [V3(x, 0, 0.26), V3(x, 0.01, 0.5), V3(x, -0.07, 0.7)];
    h.add(taperTube(pts, 0.05, 0.032, brMat, { seg: 10, rad: 7 }));
    h.add(claw(pts[2], V3(0, -0.35, 0.9), 0.5, 0.04, V3(0, -1, 0), clawMat));
  }
  const th = [V3(-0.2, 0, 0.1), V3(-0.3, -0.02, 0.28)];
  h.add(taperTube(th, 0.05, 0.03, brMat, { seg: 6, rad: 6 })); h.add(claw(th[1], V3(-0.4, -0.3, 0.8), 0.4, 0.035, V3(0, -1, 0), clawMat));
  return h;
}

// ankle: the foot rolls heel-strike -> flat -> toe-off -> swing, and the shin ends at the ankle wherever the foot has rolled to
function anklePitch(ph, mv) {
  const sn = Math.sin(ph), cs = Math.cos(ph), lift = Math.max(0, -sn);
  const p = lift > 0 ? -cs * 0.5 * Math.min(1, lift * 5) : Math.max(0, -cs) * 0.45;   // swing: toe drops, then lifts before it lands; late stance: heel rises
  return p * mv;
}
const _wz = V3(), _wx = V3(), _wy = V3(), _wm = new THREE.Matrix4(), _wUp = V3(0, 1, 0);
// wrist: the hand follows the forearm but lags it, so a swinging arm snaps the hand and a hanging arm lets it droop
function wristAim(hand, el, end, pitchFwd, store, dt) {
  _wz.subVectors(end, el).normalize().multiplyScalar(0.55).add(V3(0, -Math.sin(pitchFwd), Math.cos(pitchFwd)).multiplyScalar(0.45)).normalize();
  store.lerp(_wz, 1 - Math.exp(-dt * 14)).normalize();
  _wx.crossVectors(_wUp, store); if (_wx.lengthSq() < 1e-4) _wx.set(1, 0, 0); _wx.normalize(); _wy.crossVectors(store, _wx);
  hand.quaternion.setFromRotationMatrix(_wm.makeBasis(_wx, _wy, store));
}
const BARM = 1.05;
const bArms = [1, -1].map(s => {
  const up = new Limb(0.17, 0.12, brMat, 14), fo = new Limb(0.13, 0.1, brMat, 14);
  const elbow = blob(0.16, 0.16, 0.16, brMat, { amp: 0.14 }); const hand = makeBigHand();
  const lump = blob(0.15, 0.22, 0.13, brMat, { amp: 0.12 }); fo.g.add(lump); fo.onSet = (len) => { lump.position.y = len * 0.45; lump.position.x = 0.08; };
  const sp = cone(0.04, 0.22, brDark); sp.position.set(s * 0.05, 0.05, -0.1); sp.rotation.z = -s * 1.0; sp.rotation.x = -0.6; elbow.add(sp);
  const shoulder = blob(0.27, 0.25, 0.27, brMat, { amp: 0.14 }); shoulder.position.set(s * 0.6, 1.0, 0.12); bTorso.add(shoulder);
  const anchor = new THREE.Object3D(); anchor.position.set(s * 0.6, 1.0, 0.12); bTorso.add(anchor);
  bRoot.add(up.g, fo.g, elbow, hand);
  return { s, up, fo, elbow, hand, el: V3(), end: V3(), anchor, pole: V3(s, 0.9, -0.3), base: V3(s * 1.0, 0.12, 1.1) };
});
const bLegs = [1, -1].map(s => {
  const th = new Limb(0.18, 0.11, brDark, 14), sh = new Limb(0.11, 0.06, brDark, 12);
  const knee = blob(0.15, 0.14, 0.15, brMat, { amp: 0.14 }), foot = makeFoot(); foot.scale.setScalar(1.15);
  const anchor = new THREE.Object3D(); anchor.position.set(s * 0.38, -0.05, 0); bHips.add(anchor);
  bRoot.add(th.g, sh.g, knee, foot);
  return { s, th, sh, knee, foot, el: V3(), end: V3(), anchor, pole: V3(s * 0.3, 0.2, 1), base: V3(s * 0.58, 0, 0.2) };
});

/* ----------------------------------------------------------------- state */
const brute = { asleep: true, hp: Math.round(420 * SM * [1, 1.6, 0.9, 1.2, 1.1, 1.45][MK]), max: Math.round(420 * SM * [1, 1.6, 0.9, 1.2, 1.1, 1.45][MK]), dead: false, deathT: 0, deadTime: 0, pos: V3(0, 0, -11), yaw: 0, state: 'approach', t: 0, dur: 1, armIdx: 0,
                swipeCd: 2.5, chargeCd: 7, dodgeCd: 1, leapCd: 2.5, spitCd: 2, air: 0, chargeDir: V3(), hitDone: false, blend: 0, phase: 0, tilt: BTILT, hip: 0.98, hit: 0, stunT: 0, lungeV: 0 };
/* The mid-boss sleeps far from the start, in open floor and out of sight of it (never in front of the player at the start). */
let _bossHome = null;
function bossHome() {
  if (_bossHome) return _bossHome;
  if (ROUTE) return (_bossHome = cellCenter(HX, HZ));
  const f = new Int16Array(MW * MH); bfs(CX, SZ, f); const open8 = (x, z) => { let n = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (G(x + dx, z + dz) === 0) n++; return n; };
  let mx = 0; for (const [x, z] of openCells) { const d = f[z * MW + x]; if (d < 9999 && d > mx) mx = d; }
  const fd = new Int16Array(MW * MH); bfs(DOOR.cx, DOOR.cz + 1, fd);   // the guard stands between the start and the last door
  let best = null, bs = -1;
  for (const [x, z] of openCells) {
    const d = f[z * MW + x], w = cellCenter(x, z); if (d >= 9999 || fd[z * MW + x] < 4 || fd[z * MW + x] > 14 || d < Math.max(8, mx * 0.4) || inRectW(w, REACT) || inRectW(w, SPAWN)) continue;
    if (losClear(w.x, w.z, cellCenter(CX, SZ).x, cellCenter(CX, SZ).z)) continue;
    const s = d + open8(x, z) * 3 - fd[z * MW + x]; if (s > bs) { bs = s; best = w; }
  }
  return (_bossHome = best || cellCenter(HX, HZ));
}
function resetBrute() {
  Object.assign(brute, { air: 0, dodgeCd: 1, leapCd: 2.5, spitCd: 2, raged: false, lx: undefined, pvx: 0, pvz: 0, hp: brute.max, dead: false, deathT: 0, deadTime: 0, thud: false, state: 'approach', t: 0, swipeCd: 2.5, chargeCd: 7, blend: 0, hit: 0, hitDone: false });
  { const hc = bossHome(); brute.pos.set(hc.x, 0, hc.z); } brute.asleep = true; brute.yaw = Math.PI; bRoot.visible = true; gStage = 'mid'; boss.dormant = true; root.visible = false; worm.g.visible = false; worm.warn.visible = false; ma.g.visible = false; ma.warn.visible = false;
  $('bossName').textContent = MIDNAME;
}
function setBruteState(s, dur) { brute.state = s; brute.t = 0; brute.dur = dur; brute.hitDone = false; }
function damageBrute(n, head) {
  const B = brute; if (B.dead) return;
  if (B.asleep) wakeBrute();
  if (B.state === 'stun') n *= 1.5;
  B.hp = Math.max(0, B.hp - n); B.hit = 1;
  if (B.hp <= 0) { B.dead = true; B.deathT = 0; B.thud = false; if (MK === 5) sfx.boom(1.3); else sfx.roar(false, MID_VOICE[MK] || 1); camShake = 0.7; bossDrop(B.pos, false); for (const s of [...skitters]) killSkitter(s, true); }
}
function bruteSpheres() {
  if (MK) return midSpheres();
  const out = [];
  const add = (obj, loc, r, dmg, hd = false) => { const c = V3(); if (loc) { c.copy(loc); obj.localToWorld(c); } else obj.getWorldPosition(c); out.push({ c, r, dmg, head: hd }); };
  add(mawG, V3(0, 0, 0.1), 0.55, 26, true); add(bBody, null, 0.8, 10); add(bHump, null, 0.55, 9); add(bPelvis, null, 0.5, 8);
  bArms.forEach(a => { add(a.elbow, null, 0.3, 6); add(a.hand, V3(0, 0, 0.25), 0.4, 6); }); bLegs.forEach(l => add(l.knee, null, 0.3, 6));
  return out;
}
/* =========================================================================
   MID-BOSS VARIANTS  --  the BRUTE AI (approach / swipe / charge / stun) drives all of them; only the body and a few numbers change.
   1 GORGER: a huge slow man whose belly hangs open on organs and small hands.  Heavy slam, bursts into acid when it dies.
   2 PALE THING: tall, white, eyeless.  It only hunts what it hears: every shot you fire sends it at you at speed.
   3 SKIN-WALKER: looks almost like a person until the face splits.  Fast, charges often.
   ========================================================================= */
const mid = { g: new THREE.Group(), P: {}, arms: [], legs: [], jaws: [] };
const tank = MK === 5 ? tankBuild() : null;
if (tank) {
  bHips.visible = false; bRoot.add(tank.g); mid.spheres = () => tank.spheres(); bruteHalo.material.color.setHex(0xff6a30);
  bArms.forEach(a => { a.up.g.visible = a.fo.g.visible = a.elbow.visible = a.hand.visible = false; }); bLegs.forEach(l => { l.th.g.visible = l.sh.g.visible = l.knee.visible = l.foot.visible = false; });
}
else if (MK) {
  bHips.visible = false; bRoot.add(mid.g);
  const M = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
  const emis = (c, i) => new THREE.MeshStandardMaterial({ color: 0x100004, emissive: c, emissiveIntensity: i, roughness: 0.5 });
  const limb = (parent, len, r0, r1, mat, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); p.add(taperTube([V3(0, 0, 0), V3(0, -len * 0.5, 0.05), V3(0, -len, 0)], r0, r1, mat, { seg: 10, rad: 9 })); const e = new THREE.Group(); e.position.y = -len; p.add(e); return { p, e }; };
  const mark = (name, o) => { mid.P[name] = o; return o; };
  const mFoot = (mat, bmat, toe, cl) => {   // a CREATURE-01 style foot: heel, arch, long clawed toes in a separate group so the pose can curl them
    const ft = new THREE.Group(), to = new THREE.Group(); to.position.set(0, -0.015, 0.2); ft.add(to); ft.userData.to = to;
    const hl = blob(0.075, 0.055, 0.12, mat, { amp: 0.1, ws: 12, hs: 9 }); hl.position.set(0, 0, -0.05); ft.add(hl);
    ft.add(taperTube([V3(0, 0.02, -0.02), V3(0, 0, 0.1), V3(0, -0.015, 0.2)], 0.05, 0.035, mat, { seg: 8, rad: 7 }));
    [-0.5, 0, 0.5].forEach((a, i) => { const L = i === 1 ? 1 : 0.8, sx = Math.sin(a), cz = Math.cos(a), pts = [V3(0, 0, 0), V3(sx * toe * L * 0.5, -0.01, cz * toe * L * 0.5), V3(sx * toe * L, -0.02, cz * toe * L)]; to.add(taperTube(pts, 0.032, 0.016, bmat, { seg: 8, rad: 6 })); to.add(claw(pts[2], V3(sx, -0.15, cz), cl, 0.02, V3(0, -1, 0))); });
    { const bk = [V3(0, 0, -0.1), V3(0, -0.02, -0.22)]; ft.add(claw(bk[1], V3(0, -0.1, -1), cl * 0.7, 0.02, V3(0, -1, 0))); }
    return ft;
  };
  const midFingers = (hd, n, len, r, mat, gap, cl) => {   // long jointed fingers; each is a group pointing +y (the pose flips them down and curls them)
    hd.userData.fg = [];
    for (let f = 0; f < n; f++) { const fg = new THREE.Group(); fg.position.set((f - (n - 1) / 2) * gap, 0, 0); hd.add(fg); const e = V3(0, len, -len * 0.2); fg.add(taperTube([V3(0, 0, 0), V3(0, len * 0.4, -len * 0.02), V3(0, len * 0.75, -len * 0.09), e], r, r * 0.45, mat, { seg: 10, rad: 5 })); fg.add(claw(e, V3(0, 0.6, -0.5), cl, r * 0.6, V3(0, -0.3, 0.6))); hd.userData.fg.push(fg); }
  };
  if (MK === 1) {            /* ---------------- GORGER */
    const fat = paleSkin(0x5a4038, 0x9a8478), dark = makeSkin({ flesh: 0x2c1214, bone: 0x8a6a60, scale: 5, bias: 0.1, width: 0.06, glow: 1.0, glowColor: 0xff3a28, bump: 1.0 });
    const raw = emis(0x9a1230, 1.5), gut = emis(0xc4304c, 1.2), pit = emis(0xff7a30, 2.0), wound = emis(0x3a0008, 1.8);
    bruteGlow.color.setHex(0xff4a30); mid.hands = [];
    for (const s of [-1, 1]) { const l = limb(mid.g, 0.62, 0.55, 0.44, fat, s * 0.8, 1.2, 0); l.e.add(M(new THREE.SphereGeometry(0.47, 12, 9), dark, 0, 0, 0.05)); const ft = new THREE.Group(); const sh = limb(l.e, 0.6, 0.42, 0.3, fat, 0, 0, 0); sh.e.add(ft); { const to = new THREE.Group(); to.position.z = 0.22; ft.add(to); ft.userData.to = to; for (let k = -1; k <= 1; k++) { const c = cone(0.04, 0.22, toothMat, 5); c.position.set(k * 0.08, 0, 0.1); c.rotation.x = Math.PI / 2; to.add(c); } } ft.add(M(new THREE.SphereGeometry(0.4, 10, 8), dark, 0, 0, 0.2, 1.2, 0.45, 1.5)); mid.legs.push({ p: l.p, e: l.e, sh, ft }); }
    const body = new THREE.Group(); body.position.y = 1.1; mid.g.add(body); mid.body = body;
    body.add(M(new THREE.SphereGeometry(1, 30, 22), fat, 0, 0.55, 0.2, 1.45, 1.2, 1.25));            // the belly
    body.add(M(new THREE.SphereGeometry(1, 22, 16), fat, 0, -0.35, 0.55, 1.1, 0.7, 0.95));            // sagging fold over the hips
    body.add(M(new THREE.SphereGeometry(1, 22, 16), dark, 0, 1.55, -0.25, 1.1, 0.8, 0.9));            // huge diseased hump
    for (let k = 0; k < 16; k++) { const a = Math.random() * 6.28, b = (Math.random() - 0.2) * 1.8; body.add(M(new THREE.SphereGeometry(0.07 + Math.random() * 0.08, 6, 5), raw, Math.sin(a) * 1.35, 0.4 + b * 0.6, Math.cos(a) * 1.1 + 0.2, 1, 1, 0.5)); }   // sores
    body.add(M(new THREE.SphereGeometry(1, 14, 10), wound, 0, 0.5, 1.22, 0.2, 1.05, 0.18));         // the split
    for (const s of [-1, 1]) { body.add(M(new THREE.SphereGeometry(1, 10, 8), gut, s * 0.3, 0.5, 1.2, 0.12, 0.95, 0.14)); }  // raw lips
    for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { const rb = cone(0.035, 0.42, toothMat, 5); rb.position.set(s * 0.26, -0.3 + k * 0.28, 1.22); rb.rotation.z = -s * Math.PI / 2 + s * 0.15; body.add(rb); }   // ribs bite across it like teeth
    for (let k = 0; k < 4; k++) { const xs = (k - 1.5) * 0.14; body.add(taperTube([V3(xs, 0.3, 1.2), V3(xs * 2 + 0.05, -0.1, 1.55), V3(xs * 1.5, -0.55, 1.5), V3(xs, -0.9 - k * 0.1, 1.3)], 0.07, 0.05, k % 2 ? gut : raw, { seg: 12, rad: 6 })); }   // guts hang out
    for (let k = 0; k < 6; k++) {
      const hd = new THREE.Group(); hd.position.set((k % 2 ? 0.1 : -0.1), 0.0 + k * 0.17, 1.2); body.add(hd); mid.hands.push(hd);
      hd.add(taperTube([V3(0, 0, 0), V3((k % 2 ? 1 : -1) * 0.12, 0.03, 0.4), V3((k % 2 ? 1 : -1) * 0.2, 0.08, 0.75)], 0.06, 0.04, fat, { seg: 8, rad: 6 }));
      hd.add(M(new THREE.SphereGeometry(0.085, 8, 6), fat, (k % 2 ? 1 : -1) * 0.2, 0.08, 0.78, 1, 0.5, 1));
      for (let f = 0; f < 4; f++) { const c = cone(0.013, 0.16, toothMat, 4); c.position.set((k % 2 ? 1 : -1) * 0.2 + (f - 1.5) * 0.035, 0.1, 0.88); c.rotation.x = Math.PI / 2 + 0.3; hd.add(c); }
    }
    const head = new THREE.Group(); head.position.set(0, 1.7, 0.85); body.add(head); mark('head', head);
    head.add(blob(0.34, 0.36, 0.32, fat, { amp: 0.06, ws: 16, hs: 12 }));
    const jaw = new THREE.Group(); jaw.position.set(0, -0.12, 0.12); head.add(jaw); jaw.add(M(new THREE.SphereGeometry(1, 12, 8), fat, 0, -0.2, 0.05, 0.26, 0.2, 0.24));
    for (let k = 0; k < 7; k++) { const t = cone(0.018, 0.14, toothMat, 4); t.position.set((k - 3) * 0.06, -0.12, 0.16); jaw.add(t); const t2 = cone(0.018, 0.12, toothMat, 4); t2.position.set((k - 3) * 0.06, 0.02, 0.17); t2.rotation.x = Math.PI; head.add(t2).position.y += 0; }
    head.add(M(new THREE.SphereGeometry(1, 12, 8), mouthMat, 0, -0.14, 0.26, 0.2, 0.08, 0.06)); mid.jaw = jaw;
    for (const s of [-1, 1]) head.add(M(new THREE.SphereGeometry(0.05, 6, 5), pit, s * 0.14, 0.08, 0.28));
    { const up = limb(body, 1.0, 0.5, 0.42, fat, -1.45, 1.45, 0); up.p.add(M(new THREE.SphereGeometry(0.55, 12, 9), dark, 0, 0.05, 0)); const hd = new THREE.Group(); const fo = limb(up.e, 1.0, 0.42, 0.34, fat, 0, 0, 0); fo.e.add(hd); up.e.add(M(new THREE.SphereGeometry(0.42, 10, 8), dark, 0, 0, 0)); hd.add(M(new THREE.SphereGeometry(0.58, 12, 9), dark, 0, -0.1, 0.05)); for (let k = 0; k < 5; k++) { const sp = cone(0.07, 0.3, toothMat, 5); sp.position.set((k - 2) * 0.17, -0.15, 0.5); sp.rotation.x = Math.PI / 2; hd.add(sp); } mid.arms.push({ p: up.p, e: up.e, fore: fo, hd }); mark('hand-1', fo.e); }   // swollen club of a fist
    { const up = limb(body, 1.3, 0.2, 0.15, fat, 1.45, 1.5, 0); up.p.add(M(new THREE.SphereGeometry(0.26, 10, 8), dark, 0, 0, 0)); const hd = new THREE.Group(); const fo = limb(up.e, 1.3, 0.14, 0.09, fat, 0, 0, 0); fo.e.add(hd); up.e.add(M(new THREE.SphereGeometry(0.17, 8, 6), dark, 0, 0, 0)); for (let f = 0; f < 5; f++) { const c = cone(0.025, 0.55, toothMat, 4); c.position.set((f - 2) * 0.07, -0.2, 0.04); c.rotation.x = Math.PI; hd.add(c); (hd.userData.fg = hd.userData.fg || []).push(c); } mid.arms.push({ p: up.p, e: up.e, fore: fo, hd }); mark('hand1', fo.e); }   // long thin arm with long fingers
    mark('belly', body);
    mid.spheres = (W) => [{ c: W(head), r: 0.5, dmg: 24, head: true }, { c: mid.body.localToWorld(V3(0, 0.5, 1.1)), r: 0.6, dmg: 20, head: true }, { c: mid.body.localToWorld(V3(0, 0.45, 0.2)), r: 1.35, dmg: 10, head: false }, { c: mid.body.localToWorld(V3(0, 1.5, -0.2)), r: 0.9, dmg: 8, head: false }, { c: W(mid.P.hand1), r: 0.4, dmg: 6, head: false }, { c: W(mid.P['hand-1']), r: 0.55, dmg: 6, head: false }];
  } else if (MK === 2) {     /* ---------------- PALE THING: blind, starved, white.  It lives by hearing: stitched-over eye sockets, huge membrane ears */
    const pale = makeSkin({ flesh: 0x807c84, bone: 0xc8c4cc, scale: 16, bias: 0.0, width: 0.035, glow: 0.05, rough: 0.55, glowColor: 0xff3040, bump: 0.6 });
    const bone = makeSkin({ flesh: 0xb4b0b8, bone: 0xe6e2e8, scale: 7, bias: 0.4, width: 0.08, glow: 0.0, rough: 0.45 });
    const memb = new THREE.MeshStandardMaterial({ color: 0xa89aa8, roughness: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.76, emissive: 0x2a1c34, emissiveIntensity: 0.6 });
    const hole = emis(0x30000a, 1.2);
    bruteGlow.color.setHex(0x9aa0ff); bruteHalo.material.color.setHex(0xaab0ff);
    for (const s of [-1, 1]) {
      const l = limb(mid.g, 0.8, 0.15, 0.1, pale, s * 0.22, 1.6, 0);
      l.p.add(blob(0.15, 0.15, 0.15, pale, { amp: 0.05, ws: 10, hs: 8 }));
      l.e.add(blob(0.1, 0.12, 0.11, bone, { amp: 0.12, ws: 12, hs: 9 }));
      { const sp = cone(0.03, 0.2, bone, 6); sp.position.set(0, 0, 0.08); sp.rotation.x = Math.PI / 2 + 0.3; l.e.add(sp); }
      const sh = limb(l.e, 0.8, 0.1, 0.06, pale, 0, 0, 0);
      const ft = mFoot(pale, bone, 0.34, 0.2); sh.e.add(ft);
      mid.legs.push({ p: l.p, e: l.e, sh, ft });
    }
    const body = new THREE.Group(); body.position.y = 1.55; mid.g.add(body); mid.body = body;
    body.add(blob(0.2, 0.15, 0.16, pale, { amp: 0.06, ws: 14, hs: 10 }));                                                    // pelvis
    body.add(taperTube([V3(0, 0.05, 0), V3(0, 0.35, 0.06), V3(0, 0.62, 0.1)], 0.12, 0.15, pale, { seg: 10, rad: 10 }));       // pinched waist
    { const ch = blob(0.25, 0.4, 0.19, pale, { amp: 0.05, ws: 18, hs: 14 }); ch.position.set(0, 0.92, 0.1); body.add(ch); }  // sunken chest
    for (let r = 0; r < 8; r++) {                                                                                             // ribs stand proud of the skin
      const pts = []; for (let k = 0; k <= 8; k++) { const t = (-130 + k * 32.5) * Math.PI / 180; pts.push(V3(Math.sin(t) * 0.29, 0.62 + r * 0.095 - 0.07 * Math.cos(t), 0.1 + Math.cos(t) * 0.24)); }
      body.add(taperTube(pts, 0.018, 0.013, bone, { seg: 20, rad: 5 }));
    }
    for (let i = 0; i < 10; i++) { const sp = cone(0.026 - i * 0.0012, 0.14 - i * 0.006, bone, 6); sp.position.set(0, 0.15 + i * 0.12, -0.1 - (i > 6 ? 0.01 * (i - 6) : 0)); sp.rotation.x = -1.25; body.add(sp); }   // spine knobs
    for (const s of [-1, 1]) { const bl = blob(0.12, 0.17, 0.04, bone, { amp: 0.08, ws: 10, hs: 8 }); bl.position.set(s * 0.17, 1.05, -0.12); bl.rotation.z = s * 0.3; body.add(bl); }   // shoulder blades
    body.add(taperTube([V3(0, 1.2, 0.1), V3(0, 1.4, 0.2), V3(0, 1.55, 0.3)], 0.1, 0.07, pale, { seg: 10, rad: 8 }));         // neck, too long
    const head = new THREE.Group(); head.position.set(0, 1.62, 0.32); body.add(head); mark('head', head);
    { const sk = blob(0.15, 0.27, 0.19, pale, { amp: 0.02, ws: 18, hs: 14 }); sk.position.set(0, 0.12, -0.02); head.add(sk); }
    for (const s of [-1, 1]) {
      head.add(M(new THREE.SphereGeometry(1, 10, 8), pale, s * 0.075, 0.12, 0.165, 0.06, 0.04, 0.03));                      // grown-over eyelid
      head.add(M(new THREE.BoxGeometry(0.1, 0.006, 0.012), darkMat, s * 0.075, 0.115, 0.19));                              // the seam
      for (let k = 0; k < 5; k++) head.add(M(new THREE.BoxGeometry(0.004, 0.034, 0.008), darkMat, s * 0.075 + (k - 2) * 0.02, 0.115, 0.192));   // stitches
    }
    { const mx = blob(0.1, 0.06, 0.14, pale, { amp: 0.03, ws: 12, hs: 9 }); mx.position.set(0, -0.13, 0.08); head.add(mx); }
    { const pl = blob(0.08, 0.025, 0.12, mouthMat, { amp: 0.02, ws: 10, hs: 8 }); pl.position.set(0, -0.19, 0.09); head.add(pl); }
    teethRow(head, -0.19, true, 11, 0.085, 0.12, 0.03, 0.12, 2.1);
    const jaw = new THREE.Group(); jaw.position.set(0, -0.16, 0.0); head.add(jaw); mid.jaw = jaw;
    { const jb = blob(0.085, 0.04, 0.14, bone, { amp: 0.05, ws: 10, hs: 8 }); jb.position.set(0, -0.06, 0.1); jaw.add(jb); }
    teethRow(jaw, -0.02, false, 11, 0.075, 0.12, 0.03, 0.11, 5.3);
    jaw.add(taperTube([V3(0, -0.03, 0.06), V3(0, -0.07, 0.26), V3(0, -0.2, 0.36), V3(0, -0.36, 0.38)], 0.025, 0.01, emis(0x8a2a3a, 0.8), { seg: 10, rad: 6 }));   // a long tongue lolls out
    mid.ears = [];
    for (const s of [-1, 1]) {                                                                                                // the ears: huge ribbed membrane fans
      const ear = new THREE.Group(); ear.position.set(s * 0.13, 0.1, -0.03); head.add(ear);
      const fan = new THREE.Group(); fan.rotation.y = Math.PI / 2; ear.add(fan);
      fan.add(M(new THREE.CircleGeometry(0.62, 18, 0.1, 1.55), memb, 0, 0, 0));
      for (let k = 0; k < 5; k++) { const a = 0.1 + k * 0.39, L = 0.62 - (k % 2) * 0.06; fan.add(taperTube([V3(0, 0, 0), V3(Math.cos(a) * L * 0.5, Math.sin(a) * L * 0.5, 0.01), V3(Math.cos(a) * L, Math.sin(a) * L, 0.03)], 0.022, 0.006, bone, { seg: 8, rad: 6 })); }
      ear.add(M(new THREE.SphereGeometry(0.05, 8, 6), hole, s * 0.02, 0, 0, 0.5, 1, 1));
      mid.ears.push({ ear, s });
    }
    for (const s of [-1, 1]) {
      const up = limb(body, 1.1, 0.1, 0.07, pale, s * 0.3, 1.1, 0);
      up.p.add(blob(0.1, 0.09, 0.1, bone, { amp: 0.12, ws: 12, hs: 9 }));
      up.e.add(blob(0.085, 0.085, 0.09, bone, { amp: 0.12, ws: 12, hs: 9 }));
      { const sp = cone(0.025, 0.2, bone, 6); sp.position.set(0, 0, -0.06); sp.rotation.x = -Math.PI / 2 - 0.3; up.e.add(sp); }
      const hd = new THREE.Group(); const fo = limb(up.e, 1.1, 0.065, 0.04, pale, 0, 0, 0); fo.e.add(hd);
      hd.add(blob(0.05, 0.03, 0.06, bone, { amp: 0.08, ws: 10, hs: 8 }));
      midFingers(hd, 4, 0.52, 0.014, bone, 0.026, 0.13);
      mid.arms.push({ p: up.p, e: up.e, fore: fo, hd }); mark('hand' + s, fo.e);
    }
    mid.spheres = (W) => [{ c: W(head), r: 0.36, dmg: 30, head: true }, { c: mid.body.localToWorld(V3(0, 0.8, 0.12)), r: 0.45, dmg: 11, head: false }, { c: mid.body.localToWorld(V3(0, 0.2, 0)), r: 0.4, dmg: 9, head: false }, { c: W(mid.P.hand1), r: 0.3, dmg: 6, head: false }, { c: W(mid.P['hand-1']), r: 0.3, dmg: 6, head: false }, { c: W(mid.legs[0].p).setY(1.0), r: 0.3, dmg: 5, head: false }];
  } else if (MK === 4) {     /* ---------------- BUTTERFLY: a crawling moth-thing, wet and ragged.  Hovers low, wings torn, proboscis and whip antennae, six hooked legs.  Reference sheet CREEPING BUTTERFLY. */
    const skinB = makeSkin({ flesh: 0x2a1c14, bone: 0x6a6a30, scale: 10, bias: 0.12, width: 0.06, glow: 0.05, rough: 0.42, bump: 0.9 });
    const legB = makeSkin({ flesh: 0x3b2a1f, bone: 0x8a8a3b, scale: 12, bias: 0.1, width: 0.07, glow: 0.0, rough: 0.45, bump: 0.6 });
    const slime = new THREE.MeshStandardMaterial({ color: 0x8a8a3b, roughness: 0.22, emissive: 0x2c3208, emissiveIntensity: 0.8 });
    const eyeB = new THREE.MeshStandardMaterial({ color: 0x15100a, roughness: 0.1, emissive: 0x6a4a10, emissiveIntensity: 0.9 });
    const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, side: THREE.DoubleSide, emissive: 0x1c1c0a, emissiveIntensity: 0.6 });
    bruteGlow.color.setHex(0xb8b54a); bruteHalo.material.color.setHex(0xb8b54a);
    bArms.forEach(a => { a.up.g.visible = a.fo.g.visible = a.elbow.visible = a.hand.visible = false; }); bLegs.forEach(l => { l.th.g.visible = l.sh.g.visible = l.knee.visible = l.foot.visible = false; });   // the BRUTE's own limbs are not used here
    const body = new THREE.Group(); body.position.y = 1.35; body.scale.setScalar(3.0); mid.g.add(body); mid.body = body;
    const at = (o, x, y, z, p = body) => { o.position.set(x, y, z); p.add(o); return o; };
    at(blob(0.13, 0.12, 0.17, skinB, { amp: 0.07, freq: 5, ws: 22, hs: 16 }), 0, 0.01, 0.02);                 // thorax
    for (let i = 0; i < 9; i++) {                                                                            // abdomen: ringed segments, drooping
      const r = 0.105 - i * 0.007, z = -0.13 - i * 0.068; at(blob(r, r * 0.95, 0.055, skinB, { amp: 0.05, freq: 6, ws: 14, hs: 10 }), 0, -0.01 - i * 0.012, z);
      const sp = cone(0.014, 0.05 + (i % 3) * 0.02, legB, 5); at(sp, (Math.random() - 0.5) * 0.04, r * 0.85 - i * 0.012, z); sp.rotation.x = -0.5; sp.rotation.z = (Math.random() - 0.5) * 0.6;
    }
    for (let i = 0; i < 16; i++) { const sp = cone(0.012 + Math.random() * 0.01, 0.05 + Math.random() * 0.06, legB, 5); at(sp, (Math.random() - 0.5) * 0.18, 0.1, 0.12 - Math.random() * 0.2); sp.rotation.x = -0.4 - Math.random() * 0.4; sp.rotation.z = (Math.random() - 0.5) * 0.8; }   // thorax spines, uneven
    const head = new THREE.Group(); head.position.set(0, -0.015, 0.22); body.add(head); mark('head', head);
    head.add(blob(0.09, 0.085, 0.095, skinB, { amp: 0.06, freq: 5, ws: 18, hs: 14 }));
    for (const sd of [-1, 1]) {
      at(new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), eyeB), sd * 0.068, 0.025, 0.045, head);
      const fg = cone(0.012, 0.075, toothMat, 5); fg.rotation.x = Math.PI; at(fg, sd * 0.03, -0.05, 0.09, head);
      const mdb = cone(0.014, 0.06, legB, 5); mdb.rotation.z = sd * 1.2; mdb.rotation.x = 0.9; at(mdb, sd * 0.06, -0.06, 0.07, head);
    }
    mid.prob = new THREE.Group(); mid.prob.position.set(0, -0.04, 0.085); head.add(mid.prob);                // proboscis: a wet tube that curls
    mid.prob.add(taperTube([V3(0, 0, 0), V3(0, -0.08, 0.05), V3(0, -0.15, 0.02), V3(0, -0.17, -0.05), V3(0, -0.11, -0.09), V3(0, -0.06, -0.06)], 0.024, 0.008, slime, { seg: 20, rad: 7 }));
    mid.ant = [];
    for (const sd of [-1, 1]) {                                                                              // whip antennae hang forward and down, each ends in a pale bulb
      const a = new THREE.Group(); a.position.set(sd * 0.04, 0.07, 0.07); head.add(a);
      a.add(taperTube([V3(0, 0, 0), V3(sd * 0.07, 0.06, 0.1), V3(sd * 0.14, 0.03, 0.2), V3(sd * 0.18, -0.08, 0.27), V3(sd * 0.17, -0.18, 0.3)], 0.014, 0.007, legB, { seg: 16, rad: 6 }));
      a.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), slime), sd * 0.17, -0.2, 0.3, a)); mid.ant.push({ a, sd });
    }
    const wingGeo = (len, a0, a1, kind) => {                                                                  // a torn fan in the XZ plane: x runs out, z runs fore(+)/aft(-)
      const rings = 4, N = 22, pos = [], col = [], idx = [], c = new THREE.Color();
      const ring = (j, i) => { const t = i / N, a = a0 + (a1 - a0) * t, f = j / rings;
        let R = kind === 0 ? len * (1 - 0.32 * Math.pow(t, 1.4)) : len * (0.62 + 0.55 * t * t);
        R *= 0.93 + ((i * 7919) % 13) / 13 * 0.1 + (t > 0.45 && i % 2 ? -0.14 : 0);                          // ragged, frayed trailing edge
        if (i % 8 === 3) R *= 0.72;                                                                        // a notch where it is torn away
        const r = R * f; return [Math.cos(a) * r, -0.07 * r * f * (kind ? 1.4 : 0.6) + Math.sin(i * 1.7 + j) * 0.0015, -Math.sin(a) * r]; };
      for (let j = 0; j <= rings; j++) for (let i = 0; i <= N; i++) { const p = ring(j, i); pos.push(...p);
        const n = (Math.sin(i * 2.3 + j * 3.1) + Math.sin(i * 0.9 - j * 1.7)) * 0.25 + 0.5, f = j / rings;
        if (n * f > 0.42 || (j === rings && i % 5 === 1)) c.setHex(0x8a8a3b).lerp(new THREE.Color(0xb8b54a), Math.random() * 0.4); else c.setHex(0x3b2a1f).lerp(new THREE.Color(0x1a1410), 0.6 - f * 0.4);
        col.push(c.r, c.g, c.b); }
      for (let j = 0; j < rings; j++) for (let i = 0; i < N; i++) { if (j === rings - 1 && (i % 11 === 6)) continue;   // holes
        const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    };
    mid.wings = [];
    for (const sd of [-1, 1]) for (const kind of [0, 1]) {
      const w = new THREE.Group(); w.position.set(sd * 0.06, 0.1, kind ? -0.07 : 0.07); body.add(w);
      const m = new THREE.Mesh(wingGeo(kind ? 0.62 : 0.6, kind ? 0.7 : -0.55, kind ? 1.75 : 0.95, kind), wingMat); m.scale.x = sd; w.add(m);
      for (let v = 0; v < 6; v++) { const a = (kind ? 0.7 : -0.55) + (v / 5) * (kind ? 1.05 : 1.5), L = (kind ? 0.55 : 0.54) * (0.9 - Math.abs(v - 2.5) * 0.03); w.add(taperTube([V3(0, 0, 0), V3(sd * Math.cos(a) * L * 0.5, 0.01, -Math.sin(a) * L * 0.5), V3(sd * Math.cos(a) * L, -0.02, -Math.sin(a) * L)], 0.012, 0.004, legB, { seg: 8, rad: 5 })); }
      mid.wings.push({ g: w, s: sd, kind });
    }
    mid.legs6 = [];
    for (let i = 0; i < 6; i++) {                                                                            // six hooked legs: front pair reaches, rear pair trails
      const sd = i % 2 ? 1 : -1, row = (i / 2) | 0, p = new THREE.Group(); p.position.set(sd * 0.07, -0.07, 0.1 - row * 0.09); body.add(p);
      p.add(taperTube([V3(0, 0, 0), V3(sd * 0.04, -0.04, 0.02), V3(sd * 0.08, -0.07, 0.03)], 0.022, 0.016, legB, { seg: 8, rad: 7 }));
      const e = new THREE.Group(); e.position.set(sd * 0.08, -0.07, 0.03); p.add(e);
      e.add(taperTube([V3(0, 0, 0), V3(sd * 0.02, -0.1, 0.03), V3(sd * 0.02, -0.2, 0.06)], 0.016, 0.01, legB, { seg: 10, rad: 6 }));
      e.add(claw(V3(sd * 0.02, -0.2, 0.06), V3(0, -0.4, 0.8), 0.07, 0.01, V3(0, -0.2, 0.9)));
      e.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), slime), sd * 0.02, -0.19, 0.06, e)); mid.legs6.push({ p, e, sd, row });
    }
    mid.spheres = (W) => [{ c: W(head), r: 0.42, dmg: 30, head: true }, { c: body.localToWorld(V3(0, 0.01, 0.02)), r: 0.6, dmg: 11, head: false }, { c: body.localToWorld(V3(0, -0.04, -0.4)), r: 0.65, dmg: 8, head: false }];
  } else {                   /* ---------------- SKIN-WALKER: a person-shaped coat of stolen skin on something raw.  The face splits like a flower. */
    const skin = makeSkin({ flesh: 0x8e7062, bone: 0xb09a8c, scale: 26, bias: 0.0, width: 0.02, glow: 0, rough: 0.7, bump: 0.35 });
    const dead = makeSkin({ flesh: 0x6e5a4c, bone: 0x8e7c6c, scale: 18, bias: 0.0, width: 0.03, glow: 0, rough: 0.8 });
    const muscle = makeSkin({ flesh: 0x5c0c18, bone: 0xc07078, scale: 8, bias: 0.04, width: 0.05, glow: 1.6, glowColor: 0xff3a48, bump: 1.0 });
    const hairM = new THREE.MeshStandardMaterial({ color: 0x07050a, roughness: 0.4 }), inner = emis(0xc01830, 1.8), eyeW = new THREE.MeshStandardMaterial({ color: 0xd8d0c8, roughness: 0.3, emissive: 0x201818 });
    bruteGlow.color.setHex(0xff4a40);
    for (const s of [-1, 1]) {
      const l = limb(mid.g, 0.75, 0.15, 0.11, skin, s * 0.2, 1.5, 0);
      l.p.add(blob(0.14, 0.14, 0.14, muscle, { amp: 0.06, ws: 10, hs: 8 }));
      l.e.add(blob(0.1, 0.1, 0.1, boneMat, { amp: 0.12, ws: 12, hs: 9 }));
      const sh = limb(l.e, 0.75, 0.1, 0.06, muscle, 0, 0, 0);                                                             // the lower leg is flayed
      const ft = mFoot(muscle, boneMat, 0.26, 0.16); sh.e.add(ft);
      mid.legs.push({ p: l.p, e: l.e, sh, ft });
    }
    const body = new THREE.Group(); body.position.y = 1.5; mid.g.add(body); mid.body = body;
    body.add(blob(0.2, 0.16, 0.15, skin, { amp: 0.05, ws: 14, hs: 10 }));
    body.add(taperTube([V3(0, 0.05, 0), V3(0, 0.4, 0.03), V3(0, 0.7, 0.06)], 0.15, 0.2, skin, { seg: 10, rad: 10 }));
    { const ch = blob(0.28, 0.34, 0.2, skin, { amp: 0.04, ws: 18, hs: 14 }); ch.position.set(0, 0.88, 0.07); body.add(ch); }
    { const wd = blob(0.09, 0.5, 0.06, muscle, { amp: 0.05, ws: 10, hs: 10 }); wd.position.set(0, 0.7, 0.2); body.add(wd); }  // the front is split open: raw muscle
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) { const rb = cone(0.018, 0.3, toothMat, 5); rb.position.set(s * 0.09, 0.5 + k * 0.1, 0.24); rb.rotation.z = -s * (Math.PI / 2 - 0.2); body.add(rb); }   // ribs bite across the cut
    for (const s of [-1, 1]) { const fl = blob(0.12, 0.4, 0.035, dead, { amp: 0.06, ws: 10, hs: 10 }); fl.position.set(s * 0.21, 0.7, 0.2); fl.rotation.z = s * 0.22; fl.rotation.y = s * 0.55; body.add(fl); }   // skin peeled back
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.28; const fl = blob(0.085, 0.24, 0.025, dead, { amp: 0.1, ws: 8, hs: 8 }); fl.position.set(Math.sin(a) * 0.23, -0.12, Math.cos(a) * 0.17); fl.rotation.y = a; fl.rotation.x = 0.12; body.add(fl); }   // loose skin hangs off the waist
    body.add(taperTube([V3(0, 1.1, 0.05), V3(0, 1.25, 0.08), V3(0, 1.36, 0.1)], 0.075, 0.06, skin, { seg: 8, rad: 8 }));
    const head = new THREE.Group(); head.position.set(0, 1.38, 0.1); body.add(head); mark('head', head);
    { const sk = blob(0.15, 0.2, 0.15, skin, { amp: 0.015, ws: 18, hs: 14 }); sk.position.set(0, 0.06, -0.05); head.add(sk); }
    { const ic = blob(0.11, 0.17, 0.1, muscle, { amp: 0.03, ws: 12, hs: 10 }); ic.position.set(0, 0.04, 0.02); head.add(ic); }            // what is under the face
    { const mo = blob(0.07, 0.12, 0.04, mouthMat, { amp: 0.02, ws: 10, hs: 8 }); mo.position.set(0, 0.0, 0.1); head.add(mo); }
    for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; const t = cone(0.013, 0.1, toothMat, 5); t.position.set(Math.cos(a) * 0.065, Math.sin(a) * 0.115, 0.11); t.rotation.z = a + Math.PI / 2; t.rotation.x = 0.25; head.add(t); }
    eyeSpot(head, V3(-0.045, 0.1, 0.1), 0.022, V3(0, 0, 1)); eyeSpot(head, V3(0.045, 0.1, 0.1), 0.022, V3(0, 0, 1)); eyeSpot(head, V3(0, 0.15, 0.09), 0.026, V3(0, 0, 1));
    mid.mouth = M(new THREE.SphereGeometry(1, 10, 8), inner, 0, 0, 0.115); head.add(mid.mouth);
    for (const s of [-1, 1]) {                                                                                                // the two halves of the face: they swing open like doors
      const j = new THREE.Group(); j.position.set(s * 0.15, 0.04, 0.03); head.add(j);
      j.add(M(new THREE.SphereGeometry(1, 14, 10), skin, -s * 0.12, 0, 0.1, 0.13, 0.19, 0.07));
      j.add(M(new THREE.SphereGeometry(0.044, 10, 8), eyeW, -s * 0.085, 0.07, 0.158));
      j.add(M(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshStandardMaterial({ color: 0x050303 }), -s * 0.085, 0.07, 0.196));
      j.add(M(new THREE.BoxGeometry(0.09, 0.008, 0.01), darkMat, -s * 0.07, -0.09, 0.168));
      for (let k = 0; k < 5; k++) { const t = cone(0.012, 0.09, toothMat, 5); t.position.set(-s * 0.24, -0.1 + k * 0.05, 0.1); t.rotation.z = s * Math.PI / 2; j.add(t); }
      mid.jaws.push({ j, s });
    }
    for (let k = 0; k < 14; k++) { const a = 0.9 + k / 14 * 4.5; if (Math.cos(a) > 0.75) continue; const x = Math.sin(a) * 0.14, z = Math.cos(a) * 0.12 - 0.05; head.add(taperTube([V3(x * 0.8, 0.22, z * 0.8), V3(x, 0.05, z), V3(x * 1.1, -0.2, z * 1.1 + 0.02), V3(x * 1.05, -0.48 - (k % 3) * 0.08, z * 1.1 + 0.04)], 0.012, 0.004, hairM, { seg: 10, rad: 4 })); }   // long black hair
    for (const s of [-1, 1]) {
      const up = limb(body, 0.95, 0.12, 0.09, skin, s * 0.4, 1.02, 0);
      up.p.add(blob(0.12, 0.1, 0.11, muscle, { amp: 0.1, ws: 12, hs: 9 }));
      up.p.add((() => { const f = blob(0.06, 0.3, 0.012, dead, { amp: 0.08, ws: 8, hs: 8 }); f.position.set(s * 0.07, -0.36, 0); f.rotation.z = s * 0.12; return f; })());   // empty sleeve of skin
      up.e.add(blob(0.09, 0.09, 0.09, boneMat, { amp: 0.12, ws: 12, hs: 9 }));
      { const sp = cone(0.025, 0.2, boneMat, 6); sp.position.set(0, 0, -0.06); sp.rotation.x = -Math.PI / 2 - 0.3; up.e.add(sp); }
      const hd = new THREE.Group(); const fo = limb(up.e, 0.95, 0.085, 0.05, muscle, 0, 0, 0); fo.e.add(hd);
      hd.add(blob(0.055, 0.03, 0.07, muscle, { amp: 0.06, ws: 10, hs: 8 }));
      midFingers(hd, 4, 0.32, 0.016, boneMat, 0.03, 0.13);
      mid.arms.push({ p: up.p, e: up.e, fore: fo, hd }); mark('hand' + s, fo.e);
    }
    mid.spheres = (W) => [{ c: W(head), r: 0.32, dmg: 28, head: true }, { c: mid.body.localToWorld(V3(0, 0.8, 0)), r: 0.5, dmg: 10, head: false }, { c: mid.body.localToWorld(V3(0, 0.15, 0)), r: 0.42, dmg: 8, head: false }, { c: W(mid.P.hand1), r: 0.3, dmg: 6, head: false }, { c: W(mid.P['hand-1']), r: 0.3, dmg: 6, head: false }, { c: W(mid.legs[0].p).setY(0.8), r: 0.3, dmg: 5, head: false }];
  }
  mid.g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
}
function midSpheres() { const W = o => o.getWorldPosition(V3()); return mid.spheres(W); }
function poseGorger(B, st, de, mv, dt, t) {   // shared two-joint rig for all three mid-boss variants (name kept)
  const p = B.phase, sw = Math.sin(p), windup = st === 'windup', swipe = st === 'swipe', roar = st === 'roar', stun = st === 'stun', charge = st === 'charge';
  const k = swipe ? Math.min(1, B.t / 0.22) : 0, ez = (x) => x * x * (3 - 2 * x), body = mid.body, head = mid.P.head;
  const G = MK === 1, P = MK === 2, W = MK === 3, hunt = P && B.noiseT > 0;     // PALE sprints hunched when it hears you
  const base = G ? 1.1 : P ? 1.55 : 1.5, bob = G ? 0.2 : P ? 0.05 : 0.07, roll = G ? 0.12 : P ? 0.07 : 0.05, twist = G ? 0.16 : P ? 0.06 : 0.1;
  body.position.y = base - Math.abs(Math.cos(p)) * bob * mv - (windup ? 0.1 : 0) - (swipe ? 0.25 * ez(k) : 0) - (stun ? 0.3 : 0) - (hunt ? 0.3 : 0) - de * 0.6;
  body.rotation.z = sw * roll * mv + (windup ? 0.08 : 0) + (P ? Math.sin(t * 0.9) * 0.08 : 0);
  body.rotation.y = sw * twist * mv + (windup ? -0.2 : 0) + (swipe ? 0.35 * ez(k) - 0.2 : 0);
  body.rotation.x = (G ? 0.12 : P ? 0.28 : 0.1) + Math.sin(t * 1.4) * 0.025 + (hunt ? 0.55 : 0) + (charge ? 0.45 : 0) + (windup ? -0.4 : 0) + (swipe ? -0.4 + 1.0 * ez(k) : 0) + (roar ? -0.35 : 0) + (stun ? 0.65 : 0);
  const stepAmp = (G ? 0.55 : P ? 0.5 : 0.6) * (hunt || charge ? 1.5 : 1);
  mid.legs.forEach((l, i) => { const ph = i ? -1 : 1, f = sw * ph; l.p.rotation.x = -f * stepAmp * mv + (swipe ? 0.25 : 0) + (windup ? 0.15 : 0); l.e.rotation.x = (0.15 + Math.max(0, f) * (P ? 1.25 : 0.95)) * mv + (swipe ? 0.5 : 0) + (windup ? 0.3 : 0); l.sh.p.rotation.x = Math.max(0, -f) * 0.3 * mv - 0.1; l.p.rotation.z = ph * (0.06 + (windup || swipe ? 0.12 : 0));
    const swing = Math.max(0, f), tot = body.rotation.x + l.p.rotation.x + l.e.rotation.x + l.sh.p.rotation.x;
    l.ft.rotation.x = -tot * 0.92 + swing * 0.55 + Math.max(0, -f) * 0.25 * mv;     // ankle: flat when planted, toe drops in the swing, rolls up onto the toes at push-off
    l.ft.userData.to.rotation.x = swing * 0.5 - Math.max(0, -f) * 0.3 * mv; });
  mid.arms.forEach((a, i) => {
    const s = i ? 1 : -1; let u = -0.15 + sw * s * (P ? 0.55 : 0.4) * mv, fo = (G ? -0.55 : P ? -0.2 : -0.45) - Math.max(0, sw * s) * 0.5 * mv, z = s * (P ? 0.08 : 0.14);
    if (P) { u += Math.sin(t * 1.3 + i * 2) * 0.1; fo += Math.sin(t * 1.7 + i) * 0.12; }      // long arms hang and sway
    if (hunt || charge) { u = 0.7 + sw * s * 0.5; fo = -0.35; z = s * 0.1; }
    if (windup) { u = -2.7 + Math.sin(t * 20) * 0.04; fo = -0.7; z = s * (P ? 0.7 : 0.25); }
    else if (swipe) { u = -2.7 + 2.9 * ez(k); fo = -0.7 + 0.6 * ez(k); z = s * (P ? 0.5 - 0.4 * ez(k) : 0.1); }
    else if (roar) { u = -0.8 + Math.sin(t * 26) * 0.22; fo = -2.0; z = s * 0.45; }
    else if (stun) { u = 0.3; fo = -0.1; }
    a.p.rotation.x = u; a.p.rotation.z = z; a.fore.p.rotation.x = fo;
    let wr = 0.25 + Math.sin(p + i * Math.PI + 1.3) * 0.35 * mv + Math.sin(t * 1.9 + i * 2.1) * 0.08 - fo * 0.25;      // wrist trails the swing
    if (windup) wr = -0.8; else if (swipe) wr = -0.8 + 1.9 * ez(Math.max(0, Math.min(1, k * 1.4 - 0.15))); else if (roar) wr = 0.9 + Math.sin(t * 26) * 0.2; else if (stun) wr = 0.7;
    if (a.hd.userData.fg) { const cu = 0.35 + Math.sin(t * 2.6 + i) * 0.12 + Math.max(0, wr) * 0.3 + (windup ? 0.5 : 0); a.hd.userData.fg.forEach((c, f) => { c.rotation.x = Math.PI - cu * (0.7 + f * 0.12) + Math.sin(t * 3.1 + f * 1.3) * 0.08; }); }   // long fingers curl and drift
    a.hd.rotation.x = wr; a.hd.rotation.z = s * (windup ? 0.3 : 0.08) + Math.sin(t * 2.3 + i) * 0.05;
  });
  head.rotation.x = -0.1 + Math.sin(t * 1.2) * 0.05 + (roar ? -0.55 : 0) + (windup ? -0.25 : 0) + (swipe ? 0.5 * ez(k) : 0) - sw * 0.03 * mv; head.rotation.y = Math.sin(t * 0.8) * (P ? 0.3 : 0.12) + sw * -0.1 * mv; head.rotation.z = sw * 0.08 * mv + (P ? Math.sin(t * 0.6) * 0.25 : 0);
  const open = roar || windup || swipe ? 1 : stun ? 0.5 : 0;
  if (G) { mid.jaw.rotation.x = 0.25 + open * 0.75 + Math.sin(t * 5) * 0.05; mid.P.belly.scale.setScalar(1 + Math.sin(t * 2.2) * 0.025 + (windup ? 0.06 : 0) + (roar ? Math.abs(Math.sin(t * 26)) * 0.04 : 0)); mid.hands.forEach((h, i) => { h.rotation.y = Math.sin(t * 3 + i * 1.7) * 0.45; h.rotation.x = Math.sin(t * 2.3 + i) * 0.3 - (swipe ? 0.5 : 0); }); }
  if (P) { mid.jaw.rotation.x = 0.12 + open * 0.75 + (hunt ? 0.5 : 0) + Math.sin(t * 2) * 0.03; mid.ears.forEach((e, i) => { e.ear.rotation.z = -e.s * (0.4 + (hunt ? 0.5 : 0) + (roar ? 0.3 : 0) + Math.sin(t * 3 + i * 2) * 0.06); e.ear.rotation.y = Math.sin(t * 0.9 + i * 1.7) * 0.18 + (hunt ? -e.s * 0.3 : 0); }); }   // the ears flare and turn toward sound
  if (W) { mid.jaws.forEach(j => { j.j.rotation.y = j.s * (0.03 + open * 1.45); }); mid.mouth.scale.set(0.01 + open * 0.05, 0.01 + open * 0.11, 0.02); }   // the face halves swing open
  bruteGlow.intensity = bruteGlow.intensity * 0.3 + B.hit * 5;
}
function poseButterfly(B, st, de, mv, dt, t) {
  const p = B.phase, windup = st === 'windup', swipe = st === 'swipe', roar = st === 'roar', stun = st === 'stun', charge = st === 'charge';
  const k = swipe ? Math.min(1, B.t / 0.22) : 0, ez = x => x * x * (3 - 2 * x), body = mid.body, head = mid.P.head;
  body.position.y = 1.35 + Math.sin(t * 2.3) * 0.1 - (stun ? 0.85 : 0) - (swipe ? 0.3 * ez(k) : 0) - (windup ? -0.15 : 0) - de * 1.2;
  body.rotation.x = 0.12 + Math.sin(t * 1.5) * 0.03 + (charge ? 0.5 : 0) + (windup ? -0.55 : 0) + (swipe ? -0.55 + 1.1 * ez(k) : 0) + (roar ? -0.4 : 0) + (stun ? 0.3 : 0);
  body.rotation.z = Math.sin(t * 1.7) * 0.05 + Math.sin(p) * 0.05 * mv + de * 0.9;
  const freq = stun ? 2.2 : charge ? 20 : roar ? 17 : windup ? 5 : 8.5, amp = stun ? 0.25 : windup ? 0.3 : 0.7, lift = stun ? -0.35 : windup ? 1.25 : 0.5;
  mid.wings.forEach((w, i) => {
    const ang = (lift + Math.sin(t * freq + (w.kind ? 0.7 : 0) + (w.kind ? 0 : 0)) * amp) * (1 - de) - 0.9 * de;
    w.g.rotation.z = w.s * ang; w.g.rotation.y = w.s * ((charge ? 0.55 : 0.12) + (stun ? 0.2 : 0) + de * 0.8 + (w.kind ? 0.1 : 0)); w.g.rotation.x = (w.kind ? 0.05 : -0.05) + Math.sin(t * freq * 0.5) * 0.04;
  });
  mid.legs6.forEach((l, i) => {
    const front = l.row === 0, sway = Math.sin(t * 3 + i) * 0.12;
    let px = 0.25 + sway - (charge ? 0.4 : 0), ex = 0.5 + sway * 0.5, pz = l.sd * 0.15;
    if (front && windup) { px = -1.3; ex = 0.3; } else if (front && swipe) { px = -1.3 + 2.0 * ez(k); ex = 0.3 - 0.4 * ez(k); } else if (front && roar) { px = -0.6 + Math.sin(t * 20) * 0.1; } else if (stun) { px = 0.6; ex = 1.0; }
    l.p.rotation.x = px; l.p.rotation.z = pz; l.e.rotation.x = ex;
  });
  mid.prob.rotation.x = 0.15 + (roar || windup || swipe ? 0.7 : 0) + Math.sin(t * 2.4) * 0.08;
  mid.ant.forEach((a, i) => { a.a.rotation.z = a.sd * Math.sin(t * 1.6 + i * 2) * 0.12; a.a.rotation.x = Math.sin(t * 1.3 + i) * 0.1 + (windup || roar ? -0.4 : 0); });
  head.rotation.x = -0.05 + Math.sin(t * 1.2) * 0.05 + (roar ? -0.4 : 0) + (swipe ? 0.35 * ez(k) : 0); head.rotation.y = Math.sin(t * 0.8) * 0.12;
  bruteGlow.intensity = bruteGlow.intensity * 0.3 + B.hit * 5;
}
function poseMid(B, st, de, mv, dt, t) {
  if (MK === 4) { poseButterfly(B, st, de, mv, dt, t); return; }
  poseGorger(B, st, de, mv, dt, t); return;
  const p = B.phase, windup = st === 'windup', swipe = st === 'swipe', charge = st === 'charge', stun = st === 'stun', roar = st === 'roar';
  const sw = Math.sin(p), lean = MK === 2 ? 0.25 : MK === 3 ? 0.12 : 0.05;
  const body = mid.body, base = MK === 1 ? 1.1 : MK === 2 ? 1.55 : 1.5;
  body.position.y = base - de * 0.5 + Math.abs(sw) * (MK === 1 ? 0.12 : 0.05) * mv;
  body.rotation.x = lean + (charge ? 0.5 : 0) + (stun ? 0.55 : 0) + (windup ? -0.25 : 0) + (swipe ? 0.3 : 0) + (roar ? -0.4 : 0) + Math.sin(t * 1.3) * 0.03 + (MK === 2 ? Math.sin(t * 0.7) * 0.08 : 0);
  body.rotation.z = (MK === 2 ? Math.sin(t * 0.9) * 0.1 : 0) + sw * 0.05 * mv;
  mid.legs.forEach((l, i) => { l.p.rotation.x = sw * (i ? -1 : 1) * 0.6 * mv; l.e.rotation.x = Math.max(0, -sw * (i ? -1 : 1)) * 0.5 * mv; });
  mid.arms.forEach((a, i) => {
    const s = i ? 1 : -1; let rx = sw * s * 0.3 * mv - 0.1, rz = s * 0.12;
    if (windup) { rx = -2.3; rz = s * 0.2; } else if (swipe) { rx = Math.min(0.2, -2.3 + B.t / 0.22 * 2.5); } else if (roar) { rx = -2.0 + Math.sin(t * 30) * 0.1; rz = s * 0.5; } else if (charge) { rx = -0.9 + sw * s * 0.4; } else if (stun) { rx = 0.2; }
    if (MK === 2 && !windup && !swipe) { rx += Math.sin(t * 1.1 + i) * 0.08; }
    a.p.rotation.x = rx; a.p.rotation.z = rz; a.e.rotation.x = (windup || roar) ? -0.5 : 0.15;
  });
  const open = roar || windup || swipe ? 1 : stun ? 0.6 : 0;
  if (MK === 1) { mid.jaw.rotation.x = 0.25 + open * 0.7 + Math.sin(t * 5) * 0.05; mid.P.belly.scale.setScalar(1 + Math.sin(t * 2.2) * 0.025 + (windup ? 0.06 : 0)); mid.hands.forEach((h, i) => { h.rotation.y = Math.sin(t * 3 + i * 1.7) * 0.45; h.rotation.x = Math.sin(t * 2.3 + i) * 0.3 - (swipe ? 0.5 : 0); }); }
  if (MK === 2) mid.jaw.scale.y = 0.2 + open * 0.5;
  if (MK === 3) { mid.jaws.forEach(j => { j.j.rotation.z = -j.s * (0.15 + open * 1.0); j.j.rotation.x = open * 0.2; }); mid.mouth.scale.set(0.12 + open * 0.1, 0.02 + open * 0.18, 0.06); }
  mid.g.rotation.z = 0;
  bruteGlow.intensity = bruteGlow.intensity * 0.3 + B.hit * 5;
}

/* =========================================================================
   SPACE DRAGON: the last boss (stage 50), from the reference sheet SD-01.
   A low, wet, four-legged dragon with torn uneven wings, a cluster of eyes on its left side, a swollen see-through belly and a barbed whip tail.
   It breathes acid, lunges to bite and sweeps with its tail; below half health it also lobs globs that stay on the floor and burn.
   Local frame: +z forward, +x the dragon's left.
   ========================================================================= */
const dg = { g: new THREE.Group(), st: 'stalk', t: 0, cd: 2.5, ph: 0, side: 1, sideT: 2, spin: 0, dir: V3(0, 0, 1), hitDone: false, emitT: 0, pools: [], last: '', walk: 0, spd: 0, legs: [], tail: [], wings: [], drips: [], jawO: 0 };
const dgRingM = new THREE.MeshBasicMaterial({ color: 0xc8ff40, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
const slimeMat = new THREE.MeshStandardMaterial({ color: 0x8a9a3a, emissive: 0x3a4408, emissiveIntensity: 1.1, roughness: 0.12, transparent: true, opacity: 0.82 });
{
  const hide = makeSkin({ flesh: 0x3a2e24, bone: 0x6d6a38, scale: 5.5, bias: 0.1, width: 0.06, glow: 0.5, glowColor: 0x8a9a20, rough: 0.34, bump: 0.55, raw: true });
  hide.emissive = new THREE.Color(0x14100a); hide.emissiveIntensity = 1;
  const scaleM = makeSkin({ flesh: 0x2b1e16, bone: 0x7a6a48, scale: 7, bias: 0.3, width: 0.08, glow: 0, rough: 0.36, bump: 0.4, raw: true });
  scaleM.emissive = new THREE.Color(0x120c08);
  const wound = makeSkin({ flesh: 0x4a2f26, bone: 0x8a4a50, scale: 8, bias: 0.05, width: 0.05, glow: 0.3, glowColor: 0xa02030, rough: 0.22, raw: true });
  wound.emissive = new THREE.Color(0x1a080a);
  const horn = new THREE.MeshStandardMaterial({ color: 0x5a4a30, roughness: 0.38, emissive: 0x100c06 });
  const fang = new THREE.MeshStandardMaterial({ color: 0xd8c490, roughness: 0.3, emissive: 0x2a220e });
  const sac = new THREE.MeshStandardMaterial({ color: 0x9a9a34, emissive: 0x565a0c, emissiveIntensity: 0.9, roughness: 0.14, transparent: true, opacity: 0.62, depthWrite: false });
  const eyeM = glow(2.6, 0xffb428), maw = new THREE.MeshStandardMaterial({ color: 0x1a0606, emissive: 0x4a1008, roughness: 0.4 });
  const g = dg.g;
  const spikes = (parent, x, y, z, h, rx, rz = 0) => { const c = cone(h * 0.19, h, horn, 5); c.position.set(x, y, z); c.rotation.set(rx, 0, rz); parent.add(c); return c; };
  const drip = (parent, x, y, z, len) => { const d = new THREE.Group(); d.position.set(x, y, z); const s = taperTube([V3(0, 0, 0), V3(0.012, -len * 0.55, 0), V3(0, -len, 0.008)], 0.016, 0.005, slimeMat, { seg: 6, rad: 5 }); const b = sphere(0.028, slimeMat, 8, 6); b.position.y = -len; d.add(s, b); parent.add(d); dg.drips.push({ g: d, ph: Math.random() * 6 }); };

  /* body */
  const body = new THREE.Group(); g.add(body); dg.body = body;
  const chest = blob(0.78, 0.68, 0.92, hide, { amp: 0.11, freq: 2.2 }); chest.position.set(0, 1.18, 0.45); body.add(chest);
  const belly = blob(0.66, 0.55, 0.95, hide, { amp: 0.1 }); belly.position.set(0, 1.02, -0.45); body.add(belly);
  const hips = blob(0.6, 0.55, 0.68, hide, { amp: 0.1 }); hips.position.set(0, 1.02, -1.3); body.add(hips);
  dg.chest = chest; dg.belly = belly; dg.hips = hips;
  dg.sacs = [[0.64, 1.02, 0.0, 0.36], [-0.6, 0.94, -0.2, 0.3], [0.2, 0.55, -0.55, 0.26]].map(([x, y, z, r]) => { const gr = new THREE.Group(); gr.position.set(x, y, z); const s = blob(r, r * 0.9, r * 1.15, sac, { amp: 0.06 }); s.castShadow = false; const core = blob(r * 0.45, r * 0.4, r * 0.5, wound, { amp: 0.3, freq: 3.5 }); gr.add(core, s); body.add(gr); return gr; });
  for (let i = 0; i < 26; i++) { const a = i * 2.4, z = 1.1 - i * 0.1, w = blob(0.09 + (i % 3) * 0.035, 0.07, 0.1, i % 4 ? scaleM : wound, { amp: 0.2, ws: 14, hs: 10 }); w.position.set(Math.cos(a) * 0.6, 1.12 + Math.abs(Math.sin(a)) * 0.45, z); body.add(w); }
  for (let i = 0; i < 17; i++) { const z = 1.05 - i * 0.16, y = 1.75 - Math.max(0, -z) * 0.13 - (z > 0.7 ? (z - 0.7) * 0.4 : 0); spikes(body, (i % 3 - 1) * 0.06, y, z, 0.24 + ((i * 7) % 5) * 0.055, -0.55, (i % 2 ? 0.2 : -0.15)); if (i % 3 === 0) { spikes(body, 0.3, y - 0.18, z, 0.16, -0.4, -0.6); spikes(body, -0.33, y - 0.22, z, 0.13, -0.4, 0.6); } }
  for (const [x, y, z, l] of [[0.5, 0.7, 0.5, 0.5], [-0.45, 0.65, 0.2, 0.36], [0.15, 0.5, -0.1, 0.42], [-0.3, 0.55, -0.9, 0.3], [0.55, 0.62, -1.2, 0.34], [0, 0.6, 0.8, 0.45]]) drip(body, x, y, z, l);

  /* neck and head */
  dg.neck1 = new Limb(0.42, 0.29, hide, 16); dg.neck2 = new Limb(0.29, 0.24, hide, 16); g.add(dg.neck1.g, dg.neck2.g);
  dg.neckK = blob(0.3, 0.3, 0.3, hide, { amp: 0.12 }); g.add(dg.neckK);
  for (let i = 0; i < 3; i++) spikes(dg.neckK, (i - 1) * 0.08, 0.24, -i * 0.05, 0.28 - i * 0.04, -0.6 - i * 0.2);
  const head = new THREE.Group(); head.rotation.order = 'YXZ'; g.add(head); dg.head = head;
  const skull = blob(0.36, 0.3, 0.42, hide, { amp: 0.13, freq: 2.8 }); head.add(skull);
  const snout = blob(0.22, 0.16, 0.44, scaleM, { amp: 0.11 }); snout.position.set(0, -0.02, 0.52); head.add(snout);
  const brow = blob(0.34, 0.09, 0.2, scaleM, { amp: 0.2 }); brow.position.set(0.03, 0.2, 0.2); head.add(brow);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.14, 0.08); head.add(jaw); dg.jaw = jaw;
  const jb = blob(0.2, 0.08, 0.48, hide, { amp: 0.1 }); jb.position.set(0, -0.08, 0.4); jaw.add(jb);
  const tongue = blob(0.11, 0.035, 0.34, maw, { amp: 0.06 }); tongue.position.set(0, -0.02, 0.4); jaw.add(tongue);
  const gullet = sphere(0.17, maw, 12, 10); gullet.position.set(0, -0.08, 0.2); head.add(gullet);
  for (let k = 0; k < 8; k++) for (const s of [-1, 1]) { const z = 0.3 + k * 0.078, x = s * (0.185 - k * 0.011), big = (s > 0 && k === 6) || (s < 0 && k === 4) ? 2.3 : 1;
    const up = cone(0.022 * big, (0.11 + (k * 5 % 3) * 0.028) * big, fang, 5); up.position.set(x, -0.1, z); up.rotation.set(Math.PI - 0.08, 0, s * 0.12); head.add(up);
    const dn = cone(0.019, 0.09 + (k * 3 % 4) * 0.022, fang, 5); dn.position.set(x * 0.9, -0.05, z - 0.02); dn.rotation.z = -s * 0.1; jaw.add(dn); }
  head.add(taperTube([V3(0.2, 0.2, -0.1), V3(0.34, 0.5, -0.35), V3(0.42, 0.72, -0.7), V3(0.36, 0.82, -1.02)], 0.1, 0.01, horn, { seg: 20, rad: 8 }));
  head.add(taperTube([V3(-0.2, 0.2, -0.1), V3(-0.38, 0.42, -0.3), V3(-0.54, 0.5, -0.6)], 0.085, 0.008, horn, { seg: 16, rad: 8 }));
  head.add(taperTube([V3(0, 0.12, 0.72), V3(0, 0.3, 0.74), V3(0, 0.42, 0.62)], 0.05, 0.006, horn, { seg: 10, rad: 6 }));
  for (const [x, y, z, r] of [[0.27, 0.12, 0.2, 0.085], [0.32, -0.01, 0.08, 0.055], [0.22, 0.16, 0.36, 0.05], [0.33, 0.09, -0.04, 0.04], [0.18, 0.09, 0.5, 0.036], [-0.29, 0.12, 0.18, 0.07]]) eyeSpot(head, V3(x, y, z), r, V3(Math.sign(x), 0.25, 0.75), eyeM);
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28; spikes(head, Math.cos(a) * 0.3, Math.sin(a) * 0.24, -0.22, 0.22 + (i % 3) * 0.07, -1.7 + Math.sin(a) * 0.5, -Math.cos(a) * 0.8); }
  drip(head, 0.12, -0.18, 0.7, 0.6); drip(head, -0.1, -0.2, 0.55, 0.42); drip(head, 0.05, -0.22, 0.34, 0.3);

  /* legs: two-bone IK, four clawed toes */
  dg.legs = [[1, 0.6, 0], [-1, 0.6, 1], [1, -1.25, 1], [-1, -1.25, 0]].map(([s, z, gait]) => {
    const front = z > 0, th = new Limb(front ? 0.27 : 0.33, 0.15, hide, 14), sh = new Limb(0.16, 0.1, scaleM, 12), knee = blob(0.19, 0.18, 0.19, scaleM, { amp: 0.2 }), foot = new THREE.Group();
    const pad = blob(0.17, 0.09, 0.2, scaleM, { amp: 0.16 }); pad.position.y = 0.08; foot.add(pad);
    for (let k = 0; k < 4; k++) { const a = (k - 1.5) * 0.42 + s * 0.05, L = 0.34 - Math.abs(k - 1.3) * 0.05, pts = [V3(Math.sin(a) * 0.08, 0.1, Math.cos(a) * 0.1), V3(Math.sin(a) * L * 0.75, 0.12, Math.cos(a) * L * 0.75), V3(Math.sin(a) * L, 0.05, Math.cos(a) * L)];
      foot.add(taperTube(pts, 0.065, 0.04, hide, { seg: 8, rad: 7 })); foot.add(claw(pts[2], V3(Math.sin(a), -0.15, Math.cos(a)), 0.22, 0.032, V3(0, -1, 0), horn)); }
    spikes(knee, s * 0.1, 0.08, -0.06, 0.2, -0.8, -s * 0.8);
    g.add(th.g, sh.g, knee, foot);
    return { s, z, gait, th, sh, knee, foot, el: V3(), end: V3(), a: V3(s * (front ? 0.55 : 0.46), front ? 1.12 : 1.0, z), pole: V3(s * 1.0, 0.75, front ? -0.5 : 0.55), base: V3(s * (front ? 1.12 : 1.05), 0.02, z + (front ? 0.45 : 0.05)) };
  });

  /* tail: a chain of segments, barbed, whipping */
  for (let i = 0; i < 13; i++) { const r = 0.34 * Math.pow(0.84, i), seg = new Limb(r, r * 0.84, i % 3 ? hide : scaleM, 10), kn = blob(r * 1.05, r * 0.95, r * 1.05, hide, { amp: 0.14, ws: 16, hs: 12 }); spikes(kn, 0, r * 0.75, 0, 0.12 + r * 0.6, -0.7); if (i % 2 === 0 && i > 3) { spikes(kn, r * 0.7, 0, 0, 0.14, -0.5, -1.4); spikes(kn, -r * 0.7, 0, 0, 0.11, -0.5, 1.4); } g.add(seg.g, kn); dg.tail.push({ seg, kn, p: V3() }); }
  const barb = new THREE.Group(); g.add(barb); dg.barb = barb;
  for (const [x, a] of [[0, 0], [0.06, 0.55], [-0.06, -0.55]]) barb.add(claw(V3(x, 0, 0), V3(Math.sin(a), 0, -Math.cos(a)), a ? 0.34 : 0.5, 0.045, V3(0, 1, 0), horn));

  /* wings: three finger bones on the leading edge, a veined, holed, ragged membrane between them. The right one is smaller and more torn. */
  const memTex = (seed, holes) => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    x.fillStyle = '#4c3a2a'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) { x.fillStyle = ['rgba(90,97,48,.34)', 'rgba(20,18,16,.4)', 'rgba(110,60,50,.3)', 'rgba(150,140,70,.2)'][i % 4]; x.beginPath(); x.ellipse(r() * 512, r() * 512, 6 + r() * 34, 4 + r() * 22, r() * 3, 0, 7); x.fill(); }
    x.strokeStyle = 'rgba(30,10,12,.75)';
    for (let i = 0; i < 22; i++) { let px = r() * 512, py = r() * 80; x.lineWidth = 4; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 9; k++) { px += (r() - 0.5) * 70; py += 30 + r() * 30; x.lineTo(px, py); x.lineWidth = 2; } x.stroke(); }
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000';
    for (let i = 0; i < holes; i++) { const px = 60 + r() * 392, py = 170 + r() * 300, R = 7 + r() * 24; x.beginPath(); for (let k = 0; k <= 9; k++) { const a = k / 9 * 6.283, q = R * (0.4 + r()); x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q * 1.5); } x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  dg.wings = [1, -1].map(s => {
    const k = s > 0 ? 1 : 0.88, w = new THREE.Group(); w.position.set(s * 0.5, 1.6, -0.05); g.add(w);
    const P = (x, y, z) => V3(s * x * k, y * k, z);
    const sh = P(0, 0, 0), el = P(0.85, 1.05, -0.45), wr_ = P(1.65, 1.3, 0.25), tips = [P(2.55, 0.45, -0.75), P(2.15, -0.45, -1.65), P(1.25, -0.6, -2.0)], back = P(0.05, -0.4, -1.15);
    w.add(taperTube([sh, P(0.4, 0.65, -0.3), el], 0.17, 0.1, hide), taperTube([el, P(1.3, 1.3, -0.1), wr_], 0.11, 0.075, scaleM));
    for (const tip of tips) { const mid = wr_.clone().lerp(tip, 0.45).add(V3(s * 0.14, 0.24, 0)); w.add(taperTube([wr_, mid, tip], 0.07, 0.016, scaleM)); w.add(claw(tip, V3(s * 0.4, -1, -0.3), 0.22, 0.022, V3(0, 0, -1), horn)); }
    w.add(claw(wr_, V3(s * 0.3, 0.5, 1), 0.42, 0.055, V3(0, -1, 0), horn));
    /* membrane: a fan of strips. Each strip runs between two bone lines, and its free edge is cut ragged and sags */
    const lines = [[el, sh], [wr_, tips[0]], [wr_, tips[1]], [wr_, tips[2]], [el, back]];
    const pos = [], uv = [], idx = [];
    const strips = [[[wr_, tips[0]], [wr_, tips[1]]], [[wr_, tips[1]], [wr_, tips[2]]], [[wr_, tips[2]], [el, back]], [[el, back], [sh, back]], [[wr_, tips[2]], [el, el]]];
    strips.forEach((st, si) => {
      const N = 9, M = 7, base = pos.length / 3;
      for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
        const u = i / N, v = j / M, a = st[0][0].clone().lerp(st[0][1], v), b = st[1][0].clone().lerp(st[1][1], v), p = a.lerp(b, u), bulge = Math.sin(u * Math.PI);
        if (si < 3) p.lerp(wr_, bulge * v * v * (0.2 + (j === M && i % 2 ? 0.16 : 0)));
        p.y -= bulge * 0.12 * v; p.x += Math.sin(i * 2.1 + j * 1.7 + si) * 0.025; p.z += Math.cos(i * 1.3 + j * 2.6) * 0.03;
        pos.push(p.x, p.y, p.z); uv.push((si + u) / 5, 1 - v);
      }
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = base + j * (N + 1) + i; idx.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const tex = memTex(s > 0 ? 911 : 4711, s > 0 ? 9 : 22);
    const mem = mesh(geo, new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.32, side: THREE.DoubleSide, alphaTest: 0.5 })); w.add(mem);
    for (const [p, l] of [[tips[0], 0.45], [tips[1], 0.6], [tips[2], 0.4], [wr_, 0.35]]) drip(w, p.x, p.y - 0.03, p.z, l);
    return { w, s, el, wr: wr_, lines };
  });
  dg.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), dgRingM); dg.ring.rotation.x = -Math.PI / 2; dg.ring.visible = false; scene.add(dg.ring);
  g.visible = false; scene.add(g);
}
const dgGlobGeo = new THREE.SphereGeometry(0.14, 8, 6), dgGlobM = new THREE.MeshBasicMaterial({ color: 0xc8e040, toneMapped: false, transparent: true, opacity: 0.85 });
const dgPoolGeo = new THREE.CircleGeometry(1, 24), dgBall = new THREE.SphereGeometry(0.34, 12, 10);
function dragonClear() { for (const p of dg.pools) scene.remove(p.m); dg.pools.length = 0; dg.ring.visible = false; }
function dragonInit() {
  dragonClear(); dg.g.visible = true; Object.assign(dg, { st: 'stalk', t: 0, cd: 1.6, side: 1, sideT: 2, spin: 0, spd: 0, jawO: 0, last: '', alt: 0, air: 0, combo: 1, flew: false, volley: 0, shotT: 0 });
  const c = cellCenter(RX, 4); boss.pos.set(c.x, 0, c.z + 2); boss.yaw = 0; boss.p2 = false; boss.fin = false; boss.boomT = 0;
}
function dragonSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const W = (o, x = 0, y = 0, z = 0) => o.localToWorld(V3(x, y, z));
  out.push({ c: W(dg.head, 0, 0, 0.15), r: 0.52, dmg: 30, head: true }); out.push({ c: W(dg.neckK), r: 0.42, dmg: 15, head: false });
  for (const s of dg.sacs) out.push({ c: W(s), r: 0.4, dmg: 22, head: false });
  out.push({ c: W(dg.chest), r: 0.82, dmg: 13, head: false }); out.push({ c: W(dg.belly), r: 0.68, dmg: 12, head: false }); out.push({ c: W(dg.hips), r: 0.64, dmg: 10, head: false });
  for (const l of dg.legs) out.push({ c: W(l.knee), r: 0.3, dmg: 7, head: false });
  for (const w of dg.wings) { out.push({ c: w.w.localToWorld(w.el.clone()), r: 0.42, dmg: 7, head: false }); out.push({ c: w.w.localToWorld(w.wr.clone()), r: 0.4, dmg: 7, head: false }); }
  for (let i = 1; i < 10; i += 3) out.push({ c: W(dg.tail[i].kn), r: 0.34, dmg: 6, head: false });
  return out;
}
function dgMouth(out) { return dg.head.localToWorld(out.set(0, -0.14, 0.75)); }
function dgSpit(dir, sp, dmg, life, scale = 1) {
  const m = new THREE.Mesh(dgGlobGeo, dgGlobM); dgMouth(m.position); m.scale.setScalar(scale); scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(sp), life, dmg, col: 0xb8d830 });
}
function dgLob(tx, tz) {
  const m = new THREE.Mesh(dgBall, slimeMat); dgMouth(m.position); scene.add(m);
  dg.pools.push({ m, from: m.position.clone(), to: V3(tx, 0.03, tz), k: 0, t: 0, fly: true, hurtT: 0 });
}
function dgPools(dt) {
  for (let i = dg.pools.length - 1; i >= 0; i--) {
    const p = dg.pools[i];
    if (p.fly) { p.k = Math.min(1, p.k + dt / 0.9); p.m.position.lerpVectors(p.from, p.to, p.k); p.m.position.y += Math.sin(p.k * Math.PI) * 0.9;
      if (p.k >= 1) { p.fly = false; scene.remove(p.m); p.m = new THREE.Mesh(dgPoolGeo, slimeMat); p.m.rotation.x = -Math.PI / 2; p.m.position.copy(p.to); scene.add(p.m); spark(V3(p.to.x, 0.2, p.to.z), 1.4, 0xb8d830); sfx.spit && sfx.spit(0.5); } continue; }
    p.t += dt; p.hurtT -= dt; const R = 1.5 * Math.min(1, p.t * 4) * Math.min(1, (7 - p.t) / 1.5); p.m.scale.setScalar(Math.max(0.01, R));
    if (p.hurtT <= 0 && Math.hypot(player.pos.x - p.to.x, player.pos.z - p.to.z) < R) { p.hurtT = 0.6; hurtPlayer(6, p.to.x, p.to.z); }
    if (p.t > 7) { scene.remove(p.m); dg.pools.splice(i, 1); }
  }
}
function updateDragon(dt) {
  const b = boss; if (b.dormant) return; const D = dg;
  b.hit = Math.max(0, b.hit - dt * 6); D.t += dt; dgPools(dt);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); b.moving = false; D.spd = 0; D.ring.visible = false;
    if (b.deathT < 0.85) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.22; spark(V3(b.pos.x + (Math.random() - 0.5) * 2.4, 0.4 + Math.random() * 1.6, b.pos.z + (Math.random() - 0.5) * 2.4), 0.7 + Math.random() * 0.8, Math.random() < 0.6 ? 0xb8d830 : 0xffd080); } }
    D.alt = Math.max(0, D.alt - dt * 5);
    if (!b.thud && b.deathT > 0.55) { b.thud = true; sfx.thud(); camShake = 1; }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 0.6; flashRGB = '220,240,150'; sfx.boom(1.2); dragonClear(); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1e-3, want = Math.atan2(dx, dz);
  if (cineT > 0 || player.hp <= 0) { b.yaw = lerpAngle(b.yaw, want, 1 - Math.exp(-dt * 3)); b.moving = false; D.spd = 0; D.ring.visible = false; return; }
  if (!b.p2 && b.hp < b.max * 0.5) { b.p2 = true; toast('THE DRAGON BLEEDS ACID', 1800); sfx.roar(true); camShake = 0.9; }
  const set = (st) => { D.st = st; D.t = 0; D.hitDone = false; };
  const move = (vx, vz, sp) => { const l = Math.hypot(vx, vz) || 1; b.pos.x += vx / l * sp * dt; b.pos.z += vz / l * sp * dt; D.spd = sp; };
  const turn = (to, k) => { b.yaw = lerpAngle(b.yaw, to, 1 - Math.exp(-dt * k)); };
  D.ring.visible = false; D.spd = 0;
  if (D.st === 'fly' || D.st === 'divewind') D.alt = lerp(D.alt, 4.4 + Math.sin(D.t * 2.4) * 0.35, 1 - Math.exp(-dt * 2.6));
  if (D.st === 'stalk') {
    turn(want, 3.2); D.cd -= dt; D.sideT -= dt; if (D.sideT <= 0) { D.side = -D.side; D.sideT = 1.6 + Math.random() * 2; }
    const w = dist > 11 ? 1 : dist < 6.5 ? -0.7 : 0, ax = dx / dist, az = dz / dist;
    move(ax * w - az * D.side * 0.55, az * w + ax * D.side * 0.55, b.p2 ? 3.8 : 3.0);
    if (D.cd <= 0 && D.combo >= (b.p2 ? 1 : 2)) {
      set('takeoff'); sfx.roar(true);
      if (!D.flew) { D.flew = true; toast('IT TAKES TO THE AIR // LOOK UP', 2000); }
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28, x = player.pos.x + Math.cos(a) * 3, z = player.pos.z + Math.sin(a) * 3; if (!solidAt(x, z)) { makeLoot('pack', x, z, true); break; } }   // ammo for the long fight
    } else if (D.cd <= 0) {
      D.combo++;
      let pick = dist < 5.5 ? 'tail' : b.p2 && D.last !== 'lob' && Math.random() < 0.4 ? 'lob' : dist > 13 || D.last === 'breath' ? 'lunge' : 'breath';
      D.last = pick; set(pick === 'tail' ? 'tailwind' : pick === 'lunge' ? 'crouch' : pick === 'breath' ? 'inhale' : 'lobwind'); if (pick !== 'breath') sfx.roar(false); else sfx.charge();
    }
  } else if (D.st === 'takeoff') {   // a crouch, then it beats itself off the floor
    turn(want, 4); if (D.t > 0.7) { set('fly'); D.shotT = 0.9; D.volley = 0; sfx.roar(true); camShake = Math.max(camShake, 0.7); }
  } else if (D.st === 'fly') {       // circles overhead and rains acid; you have to aim up
    turn(want, 6); const ax = dx / dist, az = dz / dist, w = clamp((dist - 8.5) / 3, -1, 1), ox = b.pos.x, oz = b.pos.z;
    move(ax * w - az * D.side, az * w + ax * D.side, b.p2 ? 8.5 : 6.5); resolve(b.pos, 1.5);
    if (Math.hypot(b.pos.x - ox, b.pos.z - oz) < (b.p2 ? 8.5 : 6.5) * dt * 0.4) D.side = -D.side;   // turned back by the wall
    D.shotT -= dt;
    if (D.shotT <= 0) {
      D.shotT = b.p2 ? 0.85 : 1.25; D.volley++; sfx.spit && sfx.spit(0.9);
      if (D.volley % 3 === 0) { for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, r = i ? 2 + Math.random() * 2 : 0; dgLob(player.pos.x + Math.cos(a) * r, player.pos.z + Math.sin(a) * r); } }
      else { const o = dgMouth(V3()), n = b.p2 ? 3 : 2; for (let i = -n; i <= n; i++) { const v = V3(player.pos.x - o.x, 0, player.pos.z - o.z), h = v.length() || 1, a = Math.atan2(v.x, v.z) + i * 0.13;
        dgSpit(V3(Math.sin(a) * h, 1.1 - o.y, Math.cos(a) * h).normalize(), 13, 8, 3, 1.4); } }
    }
    if (D.t > (b.p2 ? 7.5 : 6)) { set('divewind'); sfx.roar(true); }
  } else if (D.st === 'divewind') {  // hangs, marks the spot, then drops on it
    turn(want, 8); D.dir.set(player.pos.x, 0, player.pos.z);
    D.ring.visible = true; D.ring.position.set(D.dir.x, 0.05, D.dir.z); D.ring.scale.setScalar(3.4); dgRingM.opacity = 0.4 + 0.4 * Math.sin(D.t * 26);
    if (D.t > (b.p2 ? 0.6 : 0.85)) { set('dive'); D.from = b.pos.clone(); D.top = D.alt; sfx.charge(); }
  } else if (D.st === 'dive') {
    const k = Math.min(1, D.t / 0.6); b.pos.lerpVectors(D.from, D.dir, k); D.alt = D.top * (1 - k * k); D.spd = 6;
    D.ring.visible = true; D.ring.position.set(D.dir.x, 0.05, D.dir.z); D.ring.scale.setScalar(3.4); dgRingM.opacity = 0.8;
    if (k >= 1) {
      D.alt = 0; D.combo = 0; set('recover'); camShake = 1.3; sfx.thud(); sfx.boom(1); spark(V3(b.pos.x, 0.3, b.pos.z), 3, 0xb8d830);
      const hx = player.pos.x - b.pos.x, hz = player.pos.z - b.pos.z, h = Math.hypot(hx, hz) || 1e-3;
      if (h < 3.6) { hurtPlayer(34, b.pos.x, b.pos.z); player.pos.x += hx / h * 2.5; player.pos.z += hz / h * 2.5; resolve(player.pos, 0.35); }
    }
  } else if (D.st === 'inhale') {
    turn(want, 4); if (D.t > (b.p2 ? 0.7 : 0.95)) { set('breath'); D.emitT = 0; sfx.roar(true); }
  } else if (D.st === 'breath') {
    turn(want, 1.15); D.emitT -= dt; camShake = Math.max(camShake, 0.2);
    if (D.emitT <= 0) { D.emitT = 0.085; const sweep = Math.sin(D.t * 4.2) * 0.3, o = dgMouth(V3()), tg = V3(player.pos.x - o.x, 1.15 - o.y, player.pos.z - o.z).normalize(), a = b.yaw + sweep + (Math.random() - 0.5) * 0.12, flat = Math.hypot(tg.x, tg.z);
      dgSpit(V3(Math.sin(a) * flat, tg.y + (Math.random() - 0.5) * 0.08, Math.cos(a) * flat), 15, 7, 1.3, 0.8 + Math.random() * 0.8); if (Math.random() < 0.3) sfx.spit && sfx.spit(0.3); }
    if (D.t > 1.5) { set('stalk'); D.cd = b.p2 ? 1.1 : 1.9; }
  } else if (D.st === 'crouch') {
    turn(want, 6); D.dir.set(dx / dist, 0, dz / dist);
    D.ring.visible = true; D.ring.position.set(player.pos.x, 0.05, player.pos.z); D.ring.scale.setScalar(2.2 - D.t); dgRingM.opacity = 0.4 + 0.4 * Math.sin(D.t * 26);
    if (D.t > 0.75) { set('lunge'); sfx.charge(); }
  } else if (D.st === 'lunge') {
    move(D.dir.x, D.dir.z, 12.5);
    if (!D.hitDone && dist < 2.9) { D.hitDone = true; hurtPlayer(34, b.pos.x, b.pos.z); player.pos.x += D.dir.x * 2; player.pos.z += D.dir.z * 2; resolve(player.pos, 0.35); camShake = 1; sfx.boss(); }
    if (D.t > 0.85 || solidAt(b.pos.x + D.dir.x * 2.4, b.pos.z + D.dir.z * 2.4)) { set('recover'); camShake = Math.max(camShake, 0.6); sfx.thud(); }
  } else if (D.st === 'recover') {
    turn(want, 1.2); if (D.t > (b.p2 ? 0.7 : 1.15)) { set('stalk'); D.cd = b.p2 ? 0.9 : 1.6; }
  } else if (D.st === 'tailwind') {
    turn(want + 0.6, 5); D.ring.visible = true; D.ring.position.set(b.pos.x, 0.05, b.pos.z); D.ring.scale.setScalar(5.4); dgRingM.opacity = 0.25 + 0.3 * D.t;
    if (D.t > 0.8) { set('tail'); sfx.boom(0.6); }
  } else if (D.st === 'tail') {
    b.yaw += dt * 11.5; camShake = Math.max(camShake, 0.3);
    if (!D.hitDone && D.t > 0.18 && dist < 5.4) { D.hitDone = true; hurtPlayer(28, b.pos.x, b.pos.z); player.pos.x += dx / dist * 3; player.pos.z += dz / dist * 3; resolve(player.pos, 0.35); camShake = 1; }
    if (D.t > 0.55) { set('recover'); }
  } else if (D.st === 'lobwind') {
    turn(want, 5); if (D.t > 0.7) { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28 + Math.random(), r = i ? 2.4 + Math.random() * 2 : 0; dgLob(player.pos.x + Math.cos(a) * r, player.pos.z + Math.sin(a) * r); } set('recover'); sfx.spit && sfx.spit(1); }
  }
  resolve(b.pos, 1.5); b.moving = D.spd > 0.2;
  if (dist < 2.2 && D.st !== 'lunge' && D.alt < 1.2) { player.pos.x = b.pos.x + dx / dist * 2.2; player.pos.z = b.pos.z + dz / dist * 2.2; resolve(player.pos, 0.35); }
}
const _da = V3(), _db = V3(), _dc = V3(), _dt = V3();
function poseDragon(dt, t) {
  dg.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss, D = dg, ease = 1 - Math.exp(-dt * 8), dead = b.dead ? Math.min(1, b.deathT * 1.5) : 0;
  D.air = lerp(D.air || 0, clamp((D.alt || 0) / 2, 0, 1) * (1 - dead), ease); D.g.position.set(b.pos.x, D.alt || 0, b.pos.z); D.g.rotation.set(0, b.yaw, 0, 'YXZ'); D.g.updateMatrixWorld(true);
  D.walk += dt * (D.spd * 1.5); const mv = Math.min(1, D.spd / 3);
  const st = b.dead || cineT > 0 ? '' : D.st, low = st === 'crouch' || st === 'lobwind' || st === 'takeoff' ? 1 : 0;
  D.low = lerp(D.low || 0, low, ease); D.rear = lerp(D.rear || 0, st === 'inhale' || st === 'lobwind' ? 1 : 0, ease);
  D.fwd = lerp(D.fwd || 0, st === 'breath' || st === 'lunge' ? 1 : 0, ease);
  const by = Math.sin(t * 1.7) * 0.025 + Math.abs(Math.sin(D.walk)) * 0.07 * mv - D.low * 0.24 - dead * 0.55;
  D.body.position.y = by; D.body.rotation.z = Math.sin(D.walk) * 0.035 * mv + dead * 0.12;
  const roar = cineT > 0 || D.roarT > 0 ? 1 : 0;
  /* neck and head */
  _da.set(0, 1.42 + by, 1.1);
  _dc.set(Math.sin(t * 0.9) * 0.16 * (1 - D.fwd), 1.7 + by + D.rear * 0.55 + roar * 0.45 - D.fwd * 0.3 - dead * 1.05, 2.45 - D.rear * 0.55 + D.fwd * 0.35);
  _db.copy(_da).lerp(_dc, 0.5); _db.y += 0.36 - D.fwd * 0.24 - dead * 0.2;
  D.neck1.set(_da, _db); D.neck2.set(_db, _dc); D.neckK.position.copy(_db);
  D.head.position.copy(_dc); D.head.rotation.set(0.14 + D.air * 0.35 - D.rear * 0.45 - roar * 0.5 + D.fwd * 0.12 + dead * 0.5, Math.sin(t * 0.7) * 0.12 * (1 - D.fwd), Math.sin(t * 1.3) * 0.04 + dead * 0.6);
  const open = dead ? 0.35 : st === 'breath' ? 0.75 : st === 'lunge' ? 0.85 : roar ? 0.7 + Math.sin(t * 30) * 0.05 : st === 'inhale' ? 0.3 : 0.16 + Math.sin(t * 2.3) * 0.05;
  D.jawO = lerp(D.jawO, open, ease); D.jaw.rotation.x = D.jawO;
  /* legs */
  for (const l of D.legs) {
    const lp = D.walk + l.gait * Math.PI;
    _dt.copy(l.base); _dt.z += Math.cos(lp) * 0.45 * mv; _dt.y += Math.max(0, -Math.sin(lp)) * 0.3 * mv; _dt.y += D.air * 0.45; _dt.z -= D.air * 0.5; _dt.x *= 1 - D.air * 0.25;
    l.foot.position.copy(_dt); l.foot.rotation.y = l.s * (l.z > 0 ? 0.25 : 0.45);
    _da.copy(l.a); _da.y += by; _dt.y += 0.14;
    ik2(_da, _dt, 0.78, 0.76, l.pole, l.el, l.end);
    l.th.set(_da, l.el); l.sh.set(l.el, _dt); l.knee.position.copy(l.el);
  }
  /* tail */
  let px = 0, py = 1.05 + by, pz = -1.75;
  const whip = st === 'tail' ? 1 : st === 'tailwind' ? -0.6 : 0; D.whip = lerp(D.whip || 0, whip, ease);
  D.tail.forEach((q, i) => {
    const k = i / 12, sway = Math.sin(t * 1.8 - i * 0.55 + D.walk * 0.5) * (0.05 + k * 0.17) * (1 - dead) + D.whip * k * 0.3;
    _da.set(px, py, pz);
    px += sway * 0.9; py = Math.max(0.1 + 0.3 * (1 - k), py - 0.13 * (1 - k * 0.8) * (k < 0.7 ? 1 : -0.5)); pz -= 0.34 - k * 0.1;
    _db.set(px, py, pz); q.seg.set(_da, _db); q.kn.position.copy(_db);
  });
  D.barb.position.set(px, py, pz); D.barb.rotation.y = Math.sin(t * 1.8 - 7) * 0.5;
  /* wings: slow restless beat, flared when rearing or roaring, limp when dead */
  const flare = st === 'inhale' || st === 'lobwind' || roar ? 1 : st === 'lunge' ? 0.6 : 0; D.flare = lerp(D.flare || 0, flare, 1 - Math.exp(-dt * 4));
  for (const w of D.wings) { const beat = Math.sin(t * 1.3 + (w.s > 0 ? 0 : 0.9)) * 0.05; w.w.position.y = 1.6 + by; w.w.scale.setScalar(1 + D.air * 0.5); w.w.rotation.set(dead * 0.25 * -1, w.s * (-0.12 + D.flare * 0.14 + D.air * 0.1), w.s * (lerp(-0.2 + beat + D.flare * 0.16 - D.low * 0.12, Math.sin(t * 7.5) * 0.6, D.air) - dead * 0.6)); }
  D.sacs.forEach((s, i) => s.scale.setScalar(1 + Math.sin(t * 2.1 + i * 2) * 0.07 + b.hit * 0.08 + D.rear * 0.12));
  for (const d of D.drips) d.g.scale.y = 0.75 + 0.3 * Math.abs(Math.sin(t * 0.8 + d.ph));
  D.g.updateMatrixWorld(true);
}

/* =========================================================================
   THE FOG: a second mid-boss that stands guard beside the usual one (every 10th bossless stage and the last stage), from the reference sheet FG-01.
   A wet lump with a torn mouth and uneven hooked tentacle legs, wrapped in drifting fog. It creeps in and bites, spits fog, and now and then
   melts into its cloud (hard to hurt) and pours around behind you.
   ========================================================================= */
const fog = { g: new THREE.Group(), pos: V3(), yaw: 0, hp: 1, max: 1, active: false, dead: true, deathT: 0, st: 'sleep', t: 0, cd: 3, puffs: [], legs: [], hit: 0, thin: 0, spd: 0 };
if (TWIN) {
  const core = makeSkin({ flesh: 0x3a2a2a, bone: 0x6a706a, scale: 7, bias: 0.12, width: 0.07, glow: 0.35, glowColor: 0x8a9a8f, rough: 0.3, bump: 0.6, raw: true });
  core.emissive = new THREE.Color(0x1c2020);
  const wart = makeSkin({ flesh: 0x23282a, bone: 0x7a7a60, scale: 9, bias: 0.25, width: 0.09, glow: 0, rough: 0.28, raw: true });
  const inner = new THREE.MeshStandardMaterial({ color: 0x0c0505, roughness: 0.3, emissive: 0x280a0a });
  const lip = makeSkin({ flesh: 0x5a3a38, bone: 0x9a8a80, scale: 8, bias: 0.05, width: 0.06, glow: 0, rough: 0.22, raw: true }); lip.emissive = new THREE.Color(0x1a1010);
  const g = fog.g, body = new THREE.Group(); g.add(body); fog.body = body;
  const mass = blob(0.62, 0.55, 1.2, core, { amp: 0.16, freq: 2.6 }); mass.position.set(0, 0.95, -0.1); body.add(mass); fog.mass = mass;
  const fore = blob(0.56, 0.52, 0.62, core, { amp: 0.12 }); fore.position.set(0, 0.86, 0.72); body.add(fore); fog.fore = fore;
  const rear = blob(0.42, 0.34, 0.8, core, { amp: 0.2, freq: 3 }); rear.position.set(0.04, 0.82, -1.2); body.add(rear);
  for (let i = 0; i < 46; i++) { const a = (i * 2.39) % 3.14, z = 0.9 - (i / 46) * 2.1, w = blob(0.05 + (i % 4) * 0.028, 0.045 + (i % 3) * 0.02, 0.06, i % 5 ? wart : lip, { amp: 0.2, ws: 12, hs: 8 }); w.position.set(Math.cos(a) * 0.52, 0.98 + Math.sin(a) * 0.5, z); body.add(w); }
  const mouth = new THREE.Group(); mouth.position.set(0, 0.7, 1.27); body.add(mouth); fog.mouth = mouth;
  const hole = sphere(0.3, inner, 18, 14); hole.scale.set(0.9, 1.15, 0.55); mouth.add(hole);
  for (let i = 0; i < 17; i++) { const a = i / 17 * 6.28, x = Math.cos(a) * 0.29, y = Math.sin(a) * 0.36, k = blob(0.085 + (i % 3) * 0.025, 0.07, 0.1, lip, { amp: 0.22, ws: 12, hs: 8 }); k.position.set(x, y, 0.07 + (i % 2) * 0.04); mouth.add(k); if (i % 2) mouth.add(taperTube([V3(x * 0.8, y * 0.8, 0.14), V3(x * 0.55, y * 0.55 - 0.06, 0.2), V3(x * 0.4, y * 0.3 - 0.1, 0.16)], 0.018, 0.004, toothMat, { seg: 6, rad: 5 })); }
  for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.11; mouth.add(taperTube([V3(x, -0.3, 0.1), V3(x + 0.02, -0.52, 0.13), V3(x, -0.66 - (i % 3) * 0.08, 0.08)], 0.012, 0.003, slimeMat, { seg: 8, rad: 4 })); }
  /* legs: uneven tentacle limbs ending in black hooks */
  const hook = new THREE.MeshStandardMaterial({ color: 0x0e0c0e, roughness: 0.2, metalness: 0.2 });
  fog.legs = [[1, 0.75, 1.0, 0], [-1, 0.6, 0.85, 1], [1, 0.05, 0.9, 1], [-1, -0.15, 1.05, 0], [1, -0.75, 0.78, 0], [-1, -0.9, 0.7, 1], [1, 1.05, 0.55, 1]].map(([s, z, len, gait], i) => {
    const th = new Limb(0.15, 0.085, core, 10), sh = new Limb(0.085, 0.04, lip, 10), knee = blob(0.095, 0.09, 0.095, wart, { amp: 0.25, ws: 12, hs: 8 }), tip = claw(V3(0, 0, 0), V3(s * 0.4, -0.3, 1), 0.34, 0.05, V3(0, -1, 0), hook);
    g.add(th.g, sh.g, knee, tip);
    return { s, z, len, gait, th, sh, knee, tip, el: V3(), end: V3(), a: V3(s * 0.42, 0.72, z), pole: V3(s, 1.1, 0.1), base: V3(s * (0.55 + len * 0.6), 0.05, z * 1.15) };
  });
  /* the fog itself: soft drifting sprites, thick around the flanks, streaming away behind into nothing */
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  for (let i = 0; i < 90; i++) { const a = Math.random() * 6.28, r = Math.random() * 40, px = 64 + Math.cos(a) * r, py = 64 + Math.sin(a) * r, R = 8 + Math.random() * 18, gr = x.createRadialGradient(px, py, 0, px, py, R); gr.addColorStop(0, 'rgba(255,255,255,.13)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); }
  const tex = new THREE.CanvasTexture(c), cols = [0x6b7574, 0xa9b4b1, 0x8a9492, 0xd6ddda];
  for (let i = 0; i < 70; i++) {
    const m = new THREE.SpriteMaterial({ map: tex, color: cols[i % 4], transparent: true, depthWrite: false, opacity: 0.3, rotation: Math.random() * 6.28 }), s = new THREE.Sprite(m);
    const tail = i >= 42, k = Math.random(), side = i % 2 ? 1 : -1;
    const home = tail ? V3((Math.random() - 0.5) * 0.8 * (1 - k * 0.5), 0.75 + (Math.random() - 0.5) * 0.6 * (1 - k), -1.0 - k * 1.9) : V3(side * (0.45 + Math.random() * 0.45), 0.35 + Math.random() * 1.05, 0.7 - Math.random() * 1.9);
    s.userData = { home, ph: Math.random() * 6.28, sz: tail ? 0.6 + k * 0.7 : 0.55 + Math.random() * 0.65, a: tail ? 0.42 * (1 - k * 0.7) : 0.2 + Math.random() * 0.14, spin: (Math.random() - 0.5) * 0.5 };
    g.add(s); fog.puffs.push(s);
  }
  const lamp = new THREE.PointLight(0xb8c4c0, 1.1, 5, 1.6); lamp.position.set(0, 1.5, 0.6); g.add(lamp);
  g.visible = false; scene.add(g);
}
const fogGlobM = new THREE.MeshBasicMaterial({ color: 0xc8d2cf, transparent: true, opacity: 0.7, toneMapped: false }), fogGlobGeo = new THREE.SphereGeometry(0.2, 10, 8);
const fogDone = () => !fog.active || (fog.dead && fog.deathT >= 1);
function resetFog() {
  fog.active = TWIN; fog.dead = !TWIN; fog.deathT = 0; fog.hit = 0; fog.thin = 0; fog.st = 'sleep'; fog.t = 0; fog.cd = 3; fog.g.visible = TWIN;
  if (!TWIN) return;
  fog.max = fog.hp = Math.round(brute.max * 0.7);
  const free = [[-2, 0], [2, 0], [0, -1], [0, 0]].find(([ox, oz]) => G(HX + ox, HZ + oz) === 0) || [0, 0], c = cellCenter(HX + free[0], HZ + free[1]); fog.pos.set(c.x, 0, c.z); fog.yaw = 0;
}
function damageFog(n) {
  if (fog.dead || !fog.active) return;
  if (fog.st === 'sleep') { fog.st = 'creep'; fog.t = 0; toast('THE FOG', 1400); bellow(0.55, false); playMovie('fog'); }
  if (fog.st === 'melt') n *= 0.25;
  fog.hp = Math.max(0, fog.hp - n); fog.hit = 1;
  if (fog.hp <= 0) { fog.dead = true; fog.deathT = 0; bossDrop(fog.pos, false); sfx.die(); camShake = 0.5; addScore(1500); }
}
function fogSpheres() {
  const out = []; if (!fog.active || fog.dead) return out; const W = (o, x = 0, y = 0, z = 0) => o.localToWorld(V3(x, y, z));
  out.push({ c: W(fog.mouth, 0, 0, 0.05), r: 0.4, dmg: 26, head: true }); out.push({ c: W(fog.fore), r: 0.6, dmg: 12, head: false }); out.push({ c: W(fog.mass), r: 0.72, dmg: 10, head: false }); out.push({ c: W(fog.body, 0, 0.85, -1.05), r: 0.45, dmg: 8, head: false });
  return out;
}
function updateFog(dt) {
  if (!fog.active) return; const F = fog; F.t += dt; F.hit = Math.max(0, F.hit - dt * 5);
  if (F.dead) { F.deathT = Math.min(1, F.deathT + dt / 2.6); F.spd = 0; return; }
  if (gStage !== 'mid') return;
  if (F.st !== 'sleep' && flinching(F, dt, null, 'spore', { dur: 0.22, cd: 3, min: F.max * 0.05, sum: true })) return;
  const dx = player.pos.x - F.pos.x, dz = player.pos.z - F.pos.z, dist = Math.hypot(dx, dz) || 1e-3, alive = player.hp > 0, los = losClear(F.pos.x, F.pos.z, player.pos.x, player.pos.z);
  F.spd = 0;
  if (F.st === 'sleep') { if (alive && dist < 13 && los) damageFog(0); return; }
  let vx = dx / dist, vz = dz / dist; if (!los) { steerDir(F.pos, _sd); vx = _sd.x; vz = _sd.z; }
  F.cd -= dt;
  let want = Math.atan2(vx, vz), sp = 0;
  if (F.st === 'creep') {
    sp = dist > 2.6 && alive ? 2.7 : 0;
    if (alive && dist < 3.1 && F.cd <= 0) { F.st = 'bite'; F.t = 0; F.hitDone = false; }
    else if (alive && F.cd <= 0 && los) { F.st = Math.random() < 0.5 ? 'spit' : 'melt'; F.t = 0; F.hitDone = false; F.side = Math.random() < 0.5 ? 1 : -1; if (F.st === 'melt') sfx.charge(); }
  } else if (F.st === 'bite') {
    if (!F.hitDone && F.t > 0.45) { F.hitDone = true; sfx.boss(); if (alive && dist < 3.4) { hurtPlayer(18, F.pos.x, F.pos.z); camShake = 0.7; } }
    if (F.t > 0.85) { F.st = 'creep'; F.t = 0; F.cd = 1.3; }
  } else if (F.st === 'spit') {
    if (!F.hitDone && F.t > 0.6 && alive) { F.hitDone = true; const o = F.mouth.getWorldPosition(V3());
      for (let i = -2; i <= 2; i++) { const a = Math.atan2(player.pos.x - o.x, player.pos.z - o.z) + i * 0.14, d = Math.hypot(player.pos.x - o.x, player.pos.z - o.z) || 1, m = new THREE.Mesh(fogGlobGeo, fogGlobM); m.position.copy(o); scene.add(m); projectiles.push({ m, v: V3(Math.sin(a), (1.2 - o.y) / d, Math.cos(a)).multiplyScalar(10), life: 2.2, dmg: 9, col: 0xa9b4b1 }); }
      sfx.spit && sfx.spit(0.9); }
    if (F.t > 1.1) { F.st = 'creep'; F.t = 0; F.cd = 2.6; }
  } else if (F.st === 'melt') {
    const k = Math.min(1, F.t / 0.5);
    sp = 6.5 * k; const bx = player.pos.x + Math.sin(player.yaw) * 3 - F.pos.x, bz = player.pos.z + Math.cos(player.yaw) * 3 - F.pos.z, bd = Math.hypot(bx, bz) || 1;
    if (los) { vx = bx / bd - dz / dist * F.side * 0.6; vz = bz / bd + dx / dist * F.side * 0.6; }
    if (F.t > 2.2 || (F.t > 0.8 && bd < 1.4)) { F.st = 'creep'; F.t = 0; F.cd = 0.9; }
  }
  if (sp > 0) { const l = Math.hypot(vx, vz) || 1; F.pos.x += vx / l * sp * dt; F.pos.z += vz / l * sp * dt; F.spd = sp; resolve(F.pos, 0.8); }
  F.yaw = lerpAngle(F.yaw, F.st === 'melt' ? want : Math.atan2(dx, dz), 1 - Math.exp(-dt * 3.5));
  if (alive && dist < 1.5 && F.st !== 'melt') { player.pos.x = F.pos.x + dx / dist * 1.5; player.pos.z = F.pos.z + dz / dist * 1.5; resolve(player.pos, 0.35); }
}
function poseFog(dt, t) {
  if (!fog.active) return; const F = fog; F.g.visible = gStage === 'mid'; if (!F.g.visible) return;
  const dead = F.dead ? F.deathT : 0, melt = !F.dead && F.st === 'melt' ? 1 : 0; F.thin = lerp(F.thin, melt, 1 - Math.exp(-dt * 6));
  F.g.position.set(F.pos.x, 0, F.pos.z); F.g.rotation.y = F.yaw;
  const bite = !F.dead && F.st === 'bite' ? Math.sin(Math.min(1, F.t / 0.85) * Math.PI) : 0, open = !F.dead && F.st === 'spit' ? Math.sin(Math.min(1, F.t / 1.1) * Math.PI) : bite;
  F.walk = (F.walk || 0) + dt * (1.2 + F.spd * 1.9);
  F.body.position.set(0, Math.sin(F.walk * 1.3) * 0.05 - F.thin * 0.3 - dead * 0.6, bite * 0.45);
  F.body.scale.set(1 + Math.sin(t * 2.2) * 0.03 + dead * 0.5 - F.thin * 0.35, 1 + Math.sin(t * 2.7 + 1) * 0.04 - dead * 0.7 - F.thin * 0.55, 1 + F.hit * 0.05 - F.thin * 0.2);
  F.mouth.scale.setScalar(1 + open * 0.45 + Math.sin(t * 3.1) * 0.04);
  const mv = Math.min(1, F.spd / 2);
  for (const l of F.legs) {
    const lp = F.walk * 1.6 + l.gait * Math.PI + l.z;
    _dt.copy(l.base); _dt.z += Math.cos(lp) * 0.34 * mv; _dt.y += Math.max(0, -Math.sin(lp)) * 0.3 * mv + Math.max(0, Math.sin(t * 1.4 + l.z * 3)) * 0.06; _dt.multiplyScalar(1 - F.thin * 0.3);
    _da.copy(l.a); _da.y += F.body.position.y;
    ik2(_da, _dt, l.len * 0.62, l.len * 0.66, l.pole, l.el, l.end);
    l.th.set(_da, l.el); l.sh.set(l.el, l.end); l.knee.position.copy(l.el); l.tip.position.copy(l.end);
    const v = !(F.thin > 0.6 || dead > 0.75); l.th.g.visible = l.sh.g.visible = l.knee.visible = l.tip.visible = v;
  }
  for (const s of F.puffs) {
    const u = s.userData, sw = Math.sin(t * 0.9 + u.ph), h = u.home, spread = 1 + F.thin * 0.5 + dead * 1.6;
    s.position.set(h.x * spread + sw * 0.1, h.y + Math.cos(t * 1.2 + u.ph) * 0.09 - dead * 0.3, h.z * (1 + F.thin * 0.3 + dead * 0.6) + Math.cos(t * 0.7 + u.ph) * 0.1);
    s.scale.setScalar(u.sz * (1 + F.thin * 0.7 + dead * 0.8 + sw * 0.08)); s.material.rotation += dt * u.spin;
    s.material.opacity = Math.min(0.75, u.a * (1 + F.thin * 1.4)) * (1 - dead);
  }
  F.g.updateMatrixWorld(true);
}

/* =========================================================================
   LEVIATHAN  --  stage 30. Something far too big for the ship puts its head and neck through the hull. The rest of it stays outside.
   The mouth is a vertical slit that parts left and right. Weak points: the big eye, the inside of the open mouth, the membranes of the neck, the throat.
   ========================================================================= */
const LV_N = 14;
const lv = { g: null, st: 'sway', t: 0, cd: 2.5, open: 0.15, out: 0, pos: V3(), yaw: 0, pitch: 0, from: V3(), to: V3(), anchor: V3(), head: null, jaws: [], segs: [], drips: [], lids: [], side: 1, emitT: 0, hitDone: false, p2: false, roarT: 0, last: '' };
const lvRingM = new THREE.MeshBasicMaterial({ color: 0xc8d840, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
function lvBuild() {
  const g = lv.g = new THREE.Group(); scene.add(g);
  const hide = makeSkin({ flesh: 0x2b1a20, bone: 0x3c3a20, scale: 4.6, bias: 0.07, width: 0.008, glow: 0, rough: 0.3, bump: 0.9, raw: true }); hide.emissive = new THREE.Color(0x0c0809);
  const dark = makeSkin({ flesh: 0x141012, bone: 0x2c2624, scale: 6, bias: 0.14, width: 0.008, glow: 0, rough: 0.34, bump: 0.8, raw: true }); dark.emissive = new THREE.Color(0x080607);
  const moss = makeSkin({ flesh: 0x3a3818, bone: 0x5a5e2e, scale: 9, bias: 0.22, width: 0.02, glow: 0, rough: 0.24, bump: 0.5, raw: true }); moss.emissive = new THREE.Color(0x121204);
  const lip = makeSkin({ flesh: 0x4a1c26, bone: 0x5a3038, scale: 8, bias: 0.08, width: 0.01, glow: 0, rough: 0.2, bump: 0.5, raw: true }); lip.emissive = new THREE.Color(0x1a060a);
  const gum = new THREE.MeshStandardMaterial({ color: 0x1c0508, roughness: 0.25, emissive: 0x2c0610 });
  const tooth = new THREE.MeshStandardMaterial({ color: 0xc8ba7c, roughness: 0.3, emissive: 0x201a08 });
  const horn = new THREE.MeshStandardMaterial({ color: 0x4a4428, roughness: 0.35, emissive: 0x0e0c04 });
  const eyeM = new THREE.MeshStandardMaterial({ color: 0xd8c880, roughness: 0.12, emissive: 0x6a5a10, emissiveIntensity: 0.9 }), pupilM = new THREE.MeshStandardMaterial({ color: 0x050302, roughness: 0.1 });
  const rr = (a, b) => a + Math.random() * (b - a);
  const spike = (parent, x, y, z, h, rx, rz, m = horn) => { const c = cone(h * 0.24, h, m, 6); c.position.set(x, y, z); c.rotation.set(rx, 0, rz); parent.add(c); return c; };
  const wart = (parent, x, y, z, r, m) => { const w = blob(r, r * 0.8, r, m, { amp: 0.25, ws: 10, hs: 8 }); w.position.set(x, y, z); w.castShadow = false; parent.add(w); };
  const drip = (parent, x, y, z, len) => { const d = new THREE.Group(); d.position.set(x, y, z); const s = taperTube([V3(0, 0, 0), V3(rr(-0.03, 0.03), -len * 0.55, 0), V3(0, -len, 0.02)], 0.022, 0.007, slimeMat, { seg: 6, rad: 5 }); const b = sphere(0.045, slimeMat, 8, 6); b.position.y = -len; d.add(s, b); parent.add(d); lv.drips.push({ d, ph: Math.random() * 7 }); };

  /* head: +z is the tip of the muzzle */
  const head = lv.head = new THREE.Group(); head.rotation.order = 'YXZ'; g.add(head);
  const skull = blob(1.02, 0.86, 1.15, hide, { amp: 0.12, freq: 2.6, ws: 56, hs: 40 }); skull.position.set(0, 0.04, -0.3); head.add(skull);
  const crown = blob(0.62, 0.36, 1.05, dark, { amp: 0.18, freq: 3.2 }); crown.position.set(0.03, 0.6, -0.2); head.add(crown);
  const throat = blob(0.66, 0.46, 0.9, moss, { amp: 0.14 }); throat.position.set(0, -0.58, -0.15); head.add(throat); lv.throat = throat;
  const gullet = blob(0.34, 0.66, 0.5, gum, { amp: 0.14, freq: 3.4 }); gullet.position.set(0, -0.08, 0.66); head.add(gullet); lv.gullet = gullet;
  lv.jaws = [1, -1].map(s => {   // the two halves of the face; they swing apart
    const j = new THREE.Group(); j.position.set(s * 0.12, -0.06, 0.3); head.add(j);
    const cheek = blob(0.44, 0.66, 1.02, hide, { amp: 0.11, freq: 2.9 }); cheek.position.set(s * 0.33, 0.02, 0.5); j.add(cheek);
    const nose = blob(0.26, 0.4, 0.56, dark, { amp: 0.16, freq: 3.4 }); nose.position.set(s * 0.22, -0.12, 1.2); j.add(nose);
    const lipPts = [V3(s * 0.1, 0.62, 0.55), V3(s * 0.17, 0.34, 1.2), V3(s * 0.08, -0.04, 1.62), V3(s * 0.11, -0.5, 1.3), V3(s * 0.06, -0.7, 0.55)], curve = new THREE.CatmullRomCurve3(lipPts);
    j.add(taperTube(lipPts, 0.11, 0.09, lip, { seg: 26, rad: 8 }));
    for (let i = 0; i < 24; i++) { const u = (i + 0.5) / 24, p = curve.getPoint(u), L = rr(0.14, 0.3) * (i % 7 === 3 ? 1.7 : 1), t = cone(L * 0.13, L, tooth, 5); t.position.set(p.x - s * 0.07, p.y, p.z - 0.04); t.rotation.set(rr(-0.25, 0.25), 0, s * (Math.PI / 2) + rr(-0.35, 0.35)); j.add(t); if (i % 2) { const t2 = cone(L * 0.07, L * 0.6, tooth, 5); t2.position.set(p.x - s * 0.02, p.y, p.z - 0.3); t2.rotation.set(-0.5, 0, s * 1.5); j.add(t2); } }
    for (let i = 0; i < 26; i++) { const a = rr(-1.2, 1.3), z = rr(-0.3, 1.0), r = rr(0.035, 0.1); wart(j, s * (0.33 + Math.cos(a) * 0.43), Math.sin(a) * 0.64, 0.5 + z * 0.8, r, i % 3 ? dark : moss); }
    for (let i = 0; i < 4; i++) spike(j, s * (0.45 - i * 0.04), 0.58 - i * 0.05, 0.2 + i * 0.34, 0.2 + rr(0, 0.16), -0.5, -s * 0.5);
    drip(j, s * 0.1, -0.64, 1.1, rr(0.35, 0.7)); drip(j, s * 0.16, -0.66, 0.7, rr(0.25, 0.5));
    return { j, s };
  });
  /* eyes: one great one, one squinting, two small — nothing matches */
  lv.lids = [[0.86, 0.34, 0.28, 0.25, 1], [-0.9, 0.26, 0.36, 0.17, 0.55], [0.72, 0.66, -0.2, 0.09, 1], [-0.66, 0.6, 0.2, 0.07, 0.6]].map(([x, y, z, r, o]) => {
    const e = new THREE.Group(); e.position.set(x, y, z); e.lookAt(x * 3, y * 1.4, z + 2.2); head.add(e);
    const socket = mesh(new THREE.TorusGeometry(r * 1.08, r * 0.42, 10, 20), dark); e.add(socket);
    const ball = sphere(r, eyeM, 18, 14); e.add(ball); const pu = sphere(r * 0.42, pupilM, 12, 10); pu.scale.set(0.45, 1.5, 0.5); pu.position.z = r * 0.86; e.add(pu);
    const lid = mesh(new THREE.SphereGeometry(r * 1.08, 18, 10, 0, 6.283, 0, Math.PI * 0.5), hide); e.add(lid); return { lid, o };
  });
  for (let i = 0; i < 90; i++) { const a = rr(0, 6.283), v = rr(-0.5, 1), z = rr(-1.2, 0.3), c = Math.sqrt(1 - v * v * 0.6); wart(head, Math.cos(a) * 1.0 * c, v * 0.85, z - 0.1, rr(0.035, 0.11), i % 4 === 0 ? moss : i % 4 === 1 ? dark : hide); }
  for (let i = 0; i < 15; i++) { const z = 0.5 - i * 0.13, x = (i % 3 - 1) * 0.16 + rr(-0.07, 0.07); spike(head, x, 0.92 - Math.max(0, z) * 0.35, z, rr(0.2, 0.46), -0.55, -x * 1.2); if (i % 3 === 0) { spike(head, 0.66, 0.66, z - 0.1, rr(0.18, 0.3), -0.4, -0.8); spike(head, -0.7, 0.55, z, rr(0.14, 0.34), -0.4, 0.9); } }
  for (const s of [1, -1]) {   // ragged gill fins
    const sh = new THREE.Shape(); sh.moveTo(0, 0.3); sh.lineTo(0.62, 0.22); sh.lineTo(0.44, 0.02); sh.lineTo(0.8, -0.16); sh.lineTo(0.42, -0.24); sh.lineTo(0.6, -0.52); sh.lineTo(0, -0.34);
    const fin = mesh(new THREE.ShapeGeometry(sh), new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.3, emissive: 0x120c06, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })); fin.scale.set(s * (s > 0 ? 1 : 0.8), 1, 1); fin.position.set(s * 0.9, -0.1, -0.5); fin.rotation.y = s * 0.7; head.add(fin);
    for (const [ex, ey] of [[0.62, 0.22], [0.8, -0.16], [0.6, -0.52]]) fin.add(taperTube([V3(0, 0, 0), V3(ex * 0.5, ey * 0.4 + 0.05, 0.01), V3(ex, ey, 0)], 0.05, 0.008, horn, { seg: 8, rad: 6 }));
  }
  drip(head, 0.2, -0.95, 0.2, 0.3); drip(head, -0.3, -0.92, -0.1, 0.4);

  /* neck: ringed segments with slack membrane between them */
  lv.segs = [];
  for (let i = 0; i < LV_N; i++) {
    const u = i / (LV_N - 1), r = 0.92 - u * 0.14 + (i % 3 === 1 ? 0.06 : 0), s = new THREE.Group(); g.add(s);
    s.add(blob(r, r * 0.96, 0.56, hide, { amp: 0.12, freq: 2.8, ws: 32, hs: 22 }));
    const collar = mesh(new THREE.TorusGeometry(r * 0.93, 0.1, 10, 36), i % 2 ? dark : moss); collar.position.z = 0.22 + rr(-0.05, 0.05); collar.rotation.z = rr(-0.2, 0.2); s.add(collar);
    const memb = mesh(new THREE.TorusGeometry(r * 0.78, 0.13, 8, 30), lip); memb.position.z = -0.3; s.add(memb);
    spike(s, rr(-0.12, 0.12), r * 0.96, 0, rr(0.2, 0.52), -0.6, rr(-0.25, 0.25)); if (i % 2) spike(s, r * rr(0.4, 0.7), r * 0.72, rr(-0.2, 0.2), rr(0.14, 0.3), -0.5, -0.7); else spike(s, -r * rr(0.4, 0.7), r * 0.74, 0, rr(0.14, 0.28), -0.5, 0.7);
    for (let k = 0; k < 14; k++) { const a = rr(0, 6.283); wart(s, Math.cos(a) * r, Math.sin(a) * r * 0.96, rr(-0.3, 0.3), rr(0.04, 0.12), k % 3 ? dark : moss); }
    if (i % 3 === 2) drip(s, rr(-0.3, 0.3), -r * 0.95, 0, rr(0.25, 0.55));
    lv.segs.push({ s, r });
  }

  /* the hole it came through: torn plating peeled into the room, black outside */
  const br = lv.breach = new THREE.Group(); g.add(br);
  const voidM = new THREE.Mesh(new THREE.CircleGeometry(1.75, 28), new THREE.MeshBasicMaterial({ color: 0x010102 })); voidM.position.z = 0.04; br.add(voidM);
  for (let i = 0; i < 17; i++) { const a = i / 17 * 6.283 + rr(-0.15, 0.15), L = rr(0.5, 1.25), plate = cone(rr(0.2, 0.36), L, metal2, 3); plate.scale.z = 0.22; plate.position.set(Math.cos(a) * 1.55, Math.sin(a) * 1.55, 0.2 + rr(0, 0.2)); plate.lookAt(plate.position.x * 1.5, plate.position.y * 1.5, 1.6); plate.rotateX(Math.PI / 2); br.add(plate); }
  const rim = mesh(new THREE.TorusGeometry(1.72, 0.16, 8, 30), metal); rim.position.z = 0.1; br.add(rim);
  const sick = new THREE.PointLight(0x8a9a30, 1.6, 9, 1.4); sick.position.set(0, -0.6, 1.4); br.add(sick);
  lv.fill = new THREE.PointLight(0xd8c8a0, 2.2, 9, 1.3); g.add(lv.fill);
  lv.ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48), lvRingM); lv.ring.rotation.x = -Math.PI / 2; lv.ring.visible = false; scene.add(lv.ring);
}
function lvRoom() { return { x0: REACT.x0 * CS + 1.4, x1: (REACT.x1 + 1) * CS - 1.4, z0: REACT.z0 * CS, z1: (REACT.z1 + 1) * CS - 1.2 }; }
function lvInit() {
  if (!lv.g) lvBuild();
  dragonClear(); const R = lvRoom(), cx = (REACT.x0 + REACT.x1 + 1) / 2 * CS;
  lv.g.visible = true; lv.anchor.set(cx, 1.5, R.z0 + 0.1); lv.pos.set(cx, 1.4, R.z0 + 0.4); Object.assign(lv, { st: 'sway', t: 0, cd: 2.4, open: 0.15, out: 0, yaw: 0, pitch: 0, side: 1, p2: false, last: '' });
  lv.breach.position.copy(lv.anchor); boss.pos.set(cx, 0, R.z0 + 3); boss.yaw = 0; boss.p2 = false; boss.fin = false; boss.boomT = 0;
}
const lvW = (x, y, z) => lv.head.localToWorld(V3(x, y, z));
function lvSpheres() {
  const out = []; if (boss.dormant || boss.dead || !lv.g) return out; const op = lv.open > 0.45;
  out.push({ c: lvW(0.92, 0.36, 0.36), r: 0.34, dmg: 40, head: true });                                   // the great eye
  out.push({ c: lvW(0, -0.1, op ? 1.25 : 1.6), r: op ? 0.6 : 0.4, dmg: op ? 45 : 10, head: op });         // down the throat, only while it gapes
  out.push({ c: lvW(0, -0.7, -0.1), r: 0.55, dmg: 22, head: false });
  out.push({ c: lvW(0, 0.05, -0.3), r: 1.02, dmg: 8, head: false }); out.push({ c: lvW(0, 0, 0.75), r: 0.72, dmg: 8, head: false });
  for (let i = 1; i < LV_N; i += 2) { const q = lv.segs[i]; if (q.s.visible) out.push({ c: q.s.position.clone(), r: q.r * 0.98, dmg: 14, head: false }); }
  return out;
}
function lvSpit(n, spread) {
  const from = lvW(0, -0.1, 1.5), tg = V3(player.pos.x, 1.1, player.pos.z).sub(from).normalize();
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(dgGlobGeo, dgGlobM); m.position.copy(from); m.scale.setScalar(1 + Math.random()); scene.add(m); const v = tg.clone(); v.x += (Math.random() - 0.5) * spread; v.y += (Math.random() - 0.5) * spread * 0.4; v.z += (Math.random() - 0.5) * spread; projectiles.push({ m, v: v.normalize().multiplyScalar(13), life: 2.2, dmg: 6, col: 0xb8d830 }); }
  sfx.spit && sfx.spit(0.8);
}
function updateLevi(dt) {
  const b = boss; if (b.dormant || !lv.g) return; const L = lv, R = lvRoom(), A = L.anchor, P = player.pos;
  b.hit = Math.max(0, b.hit - dt * 6); L.t += dt; L.roarT = Math.max(0, L.roarT - dt); dgPools(dt); L.ring.visible = false;
  L.out = Math.min(1, L.out + dt / 2.6);
  const reach = Math.min(R.z1 - R.z0 - 3.5, L.p2 ? 17 : 13);
  const go = (x, y, z, k) => { const e = 1 - Math.exp(-dt * k); L.pos.x += (x - L.pos.x) * e; L.pos.y += (y - L.pos.y) * e; L.pos.z += (z - L.pos.z) * e; };
  const face = (x, y, z, k) => { const dx = x - L.pos.x, dz = z - L.pos.z, e = 1 - Math.exp(-dt * k); L.yaw = lerpAngle(L.yaw, Math.atan2(dx, dz), e); L.pitch += (clamp(Math.atan2(L.pos.y - y, Math.hypot(dx, dz) || 1), -0.4, 0.5) - L.pitch) * e; };
  const inRoom = v => { v.x = clamp(v.x, R.x0 + 0.4, R.x1 - 0.4); v.z = clamp(v.z, R.z0 + 1.5, R.z1 - 0.6); const d = v.clone().sub(A); d.y = 0; if (d.length() > reach) { d.setLength(reach); v.x = A.x + d.x; v.z = A.z + d.z; } return v; };
  const set = st => { L.st = st; L.t = 0; L.hitDone = false; L.from.copy(L.pos); };
  let open = 0.14 + Math.sin(L.t * 2.2) * 0.05;
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 5); b.moving = false;
    const thrash = 1 - clamp(b.deathT / 0.6, 0, 1);
    go(L.pos.x + Math.sin(b.deathT * 40) * 3 * thrash, 0.85 + thrash * (0.7 + Math.sin(b.deathT * 33) * 0.6), L.pos.z, 3); L.yaw += Math.sin(b.deathT * 27) * dt * 2.4 * thrash; L.pitch += (0.12 - L.pitch) * Math.min(1, dt * 2); open = 0.3 + thrash * 0.7;
    if (b.deathT < 0.75) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.2; spark(V3(L.pos.x + (Math.random() - 0.5) * 2.4, 0.4 + Math.random() * 1.8, L.pos.z + (Math.random() - 0.5) * 2.4), 0.8 + Math.random(), 0xb8d830); } }
    if (!b.thud && b.deathT > 0.62) { b.thud = true; sfx.thud(); camShake = 1.2; }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 0.6; flashRGB = '220,240,150'; sfx.boom(1.2); dragonClear(); } }
  } else if (cineT > 0 || player.hp <= 0 || L.out < 1) {
    const e = L.out * L.out * (3 - 2 * L.out); go(A.x, 1.5 + Math.sin(L.out * 9) * 0.2, A.z + 0.4 + e * 6, 3); face(P.x, 1.6, P.z, 3); open = L.out > 0.55 || L.roarT > 0 ? 1 : 0.1; if (L.out < 1) camShake = Math.max(camShake, 0.35);
  } else {
    if (!L.p2 && b.hp < b.max * 0.5) { L.p2 = true; toast('IT PULLS MORE OF ITSELF THROUGH THE HULL', 2400); sfx.roar(true, 0.5); camShake = 1.2; L.roarT = 1.4; }
    const pd = Math.hypot(P.x - A.x, P.z - A.z);
    if (L.st === 'sway') {
      const d = clamp(pd - 4.5, 4, reach - 3); go(A.x + Math.sin(L.t * 0.8) * 3.2 + clamp(P.x - A.x, -5, 5) * 0.4, 1.55 + Math.sin(L.t * 1.7) * 0.3, A.z + d + Math.sin(L.t * 0.55), 1.8); face(P.x, 1.4, P.z, 3); L.cd -= dt;
      if (L.roarT > 0) open = 1;
      if (L.cd <= 0) { let pick = pd > reach + 1 ? 'spit' : L.last === 'bite' ? (Math.random() < 0.55 ? 'sweep' : 'spit') : L.last === 'sweep' && L.p2 ? 'lob' : 'bite'; L.last = pick; set(pick === 'bite' ? 'windup' : pick === 'sweep' ? 'sweepwind' : pick); if (pick === 'bite') sfx.roar(false, 0.55); else sfx.charge(); L.emitT = 0.5; L.shots = 0; }
    } else if (L.st === 'windup') {   // rears back; the mark on the floor follows the player, then locks
      const lead = L.p2 ? 0.75 : 1.0; if (L.t < lead * 0.65) inRoom(L.to.set(P.x, 1.15, P.z));
      go(A.x + (L.to.x - A.x) * 0.3, 2.15, A.z + 3.4, 4); face(L.to.x, 1.0, L.to.z, 5); open = Math.min(1, L.t / 0.6);
      L.ring.visible = true; L.ring.position.set(L.to.x, 0.06, L.to.z); L.ring.scale.setScalar(2.3 - L.t * 0.5); lvRingM.opacity = 0.35 + 0.4 * Math.abs(Math.sin(L.t * 14));
      if (L.t > lead) { set('strike'); sfx.bark && sfx.roar(true, 0.6); }
    } else if (L.st === 'strike') {
      const k = Math.min(1, L.t / 0.3), h = V3(L.to.x - L.from.x, 0, L.to.z - L.from.z).normalize();
      L.pos.lerpVectors(L.from, V3(L.to.x - h.x * 1.2, 0.95, L.to.z - h.z * 1.2), k * k); open = 1;
      if (!L.hitDone && k > 0.6 && Math.hypot(P.x - L.to.x, P.z - L.to.z) < 2.0) { L.hitDone = true; hurtPlayer(30, L.pos.x, L.pos.z); P.x += h.x * 2.2; P.z += h.z * 2.2; resolve(P, 0.35); camShake = 1; }
      if (k >= 1) { set('stuck'); camShake = Math.max(camShake, 0.8); sfx.thud(); spark(V3(L.to.x, 0.2, L.to.z), 1.6, 0x9a9a50); }
    } else if (L.st === 'stuck') {   // jammed in the deck plating: this is the chance
      open = 0.85 + Math.sin(L.t * 7) * 0.1; L.pos.y = 0.95 + Math.sin(L.t * 30) * 0.02 * Math.max(0, 1 - L.t);
      if (L.t > (L.p2 ? 1.1 : 1.7)) { set('sway'); L.cd = L.p2 ? 1.1 : 2.0; }
    } else if (L.st === 'spit') {
      go(A.x + Math.sin(L.t * 2) * 1.5, 1.9, A.z + 5.5, 2.5); face(P.x, 1.1, P.z, 5); open = 0.75; L.emitT -= dt;
      if (L.emitT <= 0 && L.shots < (L.p2 ? 5 : 3)) { L.emitT = 0.32; L.shots++; lvSpit(L.p2 ? 5 : 4, 0.16); }
      if (L.t > (L.p2 ? 2.5 : 1.9)) { set('sway'); L.cd = L.p2 ? 1.0 : 1.8; }
    } else if (L.st === 'lob') {
      go(A.x, 2.1, A.z + 4.5, 3); face(P.x, 1.1, P.z, 4); open = 1;
      if (L.t > 0.8) { const from = lvW(0, -0.1, 1.5); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + Math.random(), r = i ? 2.4 + Math.random() * 2.4 : 0, n = dg.pools.length; dgLob(clamp(P.x + Math.cos(a) * r, R.x0, R.x1), clamp(P.z + Math.sin(a) * r, R.z0 + 1, R.z1)); dg.pools[n].from.copy(from); dg.pools[n].m.position.copy(from); } sfx.spit && sfx.spit(1); set('sway'); L.cd = 1.6; }
    } else if (L.st === 'sweepwind') {   // lays its head along the floor on one side
      if (L.t < 0.1) { L.side = P.x > A.x ? 1 : -1; L.sweepD = clamp(pd, 4.5, reach); }
      go(A.x + L.side * 6, 1.0, A.z + Math.max(3.5, L.sweepD - 2.5), 4); face(P.x, 0.9, P.z, 4); open = 0.45;
      L.ring.visible = true; L.ring.position.set(clamp(P.x, R.x0, R.x1), 0.06, clamp(A.z + L.sweepD, R.z0, R.z1)); L.ring.scale.setScalar(1.6); lvRingM.opacity = 0.3 + 0.3 * Math.abs(Math.sin(L.t * 12));
      if (L.t > (L.p2 ? 0.75 : 1.0)) { set('sweep'); sfx.roar(false, 0.5); }
    } else if (L.st === 'sweep') {
      const k = Math.min(1, L.t / 0.8), v = inRoom(V3(A.x + L.side * (6 - 12 * k), 0.95, A.z + L.sweepD - 0.8)); L.pos.set(v.x, 0.95, v.z); L.yaw = lerpAngle(L.yaw, -L.side * 0.9, 1 - Math.exp(-dt * 7)); L.pitch *= 0.9; open = 0.6; camShake = Math.max(camShake, 0.25);
      if (!L.hitDone && Math.hypot(P.x - L.pos.x, P.z - L.pos.z) < 2.2) { L.hitDone = true; hurtPlayer(22, L.pos.x, L.pos.z); P.x -= L.side * 2.6; resolve(P, 0.35); camShake = 1; }
      if (k >= 1) { set('sway'); L.cd = L.p2 ? 1.0 : 1.9; }
    }
    b.moving = true;
    const near = [[L.pos.x + Math.sin(L.yaw) * 0.5, L.pos.z + Math.cos(L.yaw) * 0.5, 1.7], ...L.segs.filter((q, i) => i > 2 && i % 2 === 0).map(q => [q.s.position.x, q.s.position.z, q.r + 0.25])];
    if (L.st !== 'strike' && L.st !== 'sweep') for (const [x, z, r] of near) { const dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz); if (d < r && d > 0.01) { P.x = x + dx / d * r; P.z = z + dz / d * r; resolve(P, 0.35); } }
  }
  L.open += (open - L.open) * Math.min(1, dt * 9);
  b.pos.set(clamp(L.pos.x, R.x0, R.x1), 0, clamp(L.pos.z, R.z0 + 2, R.z1)); b.yaw = L.yaw;
}
function poseLevi(dt, t) {
  if (!lv.g) return; lv.g.visible = !boss.dormant; if (boss.dormant) return;
  const L = lv, h = L.head; h.position.copy(L.pos); h.rotation.set(L.pitch, L.yaw, boss.dead ? Math.min(1, boss.deathT * 1.6) * 0.45 : Math.sin(t * 0.9) * 0.06);
  const fwd = V3(Math.sin(L.yaw) * Math.cos(L.pitch), -Math.sin(L.pitch), Math.cos(L.yaw) * Math.cos(L.pitch));
  const a = L.anchor.clone().add(V3(0, 0, -1.4)), end = L.pos.clone().addScaledVector(fwd, -1.25), len = a.distanceTo(end);
  const curve = new THREE.CubicBezierCurve3(a, L.anchor.clone().add(V3(0, Math.sin(t * 1.3) * 0.3, len * 0.35)), end.clone().addScaledVector(fwd, -len * 0.3).add(V3(Math.sin(t * 1.1) * 0.35, 0.3, 0)), end);
  L.segs.forEach((q, i) => { const u = (i + 0.3) / LV_N, p = curve.getPointAt(u), tg = curve.getTangentAt(u), peri = 1 + Math.sin(t * 3 - i * 0.8) * 0.045; p.y = Math.max(q.r * 0.8, p.y + Math.sin(t * 2 - i * 0.6) * 0.07); q.s.position.copy(p); q.s.lookAt(p.clone().add(tg)); q.s.scale.set(peri, peri, clamp(len / (LV_N * 0.72), 0.75, 1.5)); q.s.visible = p.z > L.anchor.z - 0.3; });
  for (const j of L.jaws) { j.j.rotation.y = j.s * L.open * 0.5; j.j.position.x = j.s * (0.12 + L.open * 0.16); }
  L.gullet.scale.set(0.6 + L.open, 1, 1); L.throat.scale.setScalar(1 + Math.sin(t * 2.6) * 0.045);
  L.lids.forEach((l, i) => { const blink = Math.sin(t * 0.7 + i * 2.3) > 0.975 ? 1 : 0; l.lid.rotation.x = boss.dead ? 1.5 : -0.55 + (1 - l.o) * 1.1 + blink * 1.8 + (boss.hit > 0.3 ? 0.7 : 0); });
  for (const d of L.drips) d.d.scale.y = 0.75 + Math.abs(Math.sin(t * 1.4 + d.ph)) * 0.55;
  L.fill.position.copy(L.pos).addScaledVector(fwd, 2.6).add(V3(0.8, 1.1, 0));
}

/* =========================================================================
   GRAVE BARON (reference sheet GB-01): stage 45 boss. A 3.2 m heavy-infantry brute: ram horns curled to its jaw, fused armour plates, a grossly swollen right arm, and a second mouth torn open across its chest.
   It walks you down, slams with the big arm, hurls bile, charges horns-first, and opens the chest mouth to spew — which is when to shoot it. The bare spine on its back is the other soft spot.
   ========================================================================= */
const gb = { g: new THREE.Group(), st: 'walk', t: 0, cd: 2, open: 0, walk: 0, spd: 0, thrown: 0, hitDone: false, dir: V3(0, 0, 1), arms: [], legs: [], drool: [] };
{
  const wet = makeSkin({ flesh: 0x161a48, bone: 0x283266, scale: 5, bias: 0.04, width: 0.035, glow: 0, rough: 0.3, bump: 0.9, raw: true }); wet.emissive = new THREE.Color(0x05071a);
  const hard = makeSkin({ flesh: 0x10121f, bone: 0x2b3457, scale: 9, bias: 0.34, width: 0.07, glow: 0, rough: 0.36, bump: 1.1, raw: true }); hard.emissive = new THREE.Color(0x04050e);
  const black = new THREE.MeshStandardMaterial({ color: 0x07080d, roughness: 0.25, metalness: 0.2 }), maw = new THREE.MeshStandardMaterial({ color: 0x3a060a, emissive: 0x3a0308, roughness: 0.18 });
  const horn = new THREE.MeshStandardMaterial({ color: 0x343a4c, roughness: 0.5, metalness: 0.2 }), fang = new THREE.MeshStandardMaterial({ color: 0x6c7690, roughness: 0.3 }), slime = new THREE.MeshStandardMaterial({ color: 0x6474b8, roughness: 0.05, transparent: true, opacity: 0.55, emissive: 0x0c1234 });
  const g = gb.g, wartGeo = seedGeo(new THREE.SphereGeometry(1, 8, 6));
  const warts = (parent, c, rx, ry, rz, n, sz, mat = wet) => { for (let i = 0; i < n; i++) { const a = i * 2.399, v = 1 - 2 * (i + 0.5) / n, q = Math.sqrt(1 - v * v), r = sz * (0.4 + ((i * 37) % 10) / 9), m = mesh(wartGeo, mat, false); m.position.set(c.x + Math.cos(a) * q * rx, c.y + v * ry, c.z + Math.sin(a) * q * rz); m.scale.set(r, r * 0.8, r); parent.add(m); } };
  const lump = (parent, rx, ry, rz, mat, x, y, z, amp = 0.14, freq = 3) => { const m = blob(rx, ry, rz, mat, { amp, freq, ws: 30, hs: 22 }); m.position.set(x, y, z); parent.add(m); return m; };
  const tube = (parent, pts, r0, r1, mat, seg = 16) => { const m = taperTube(pts, r0, r1, mat, { seg, rad: 8 }); parent.add(m); return m; };
  const spike = (parent, p, dir, len, r, mat = hard) => { const c = cone(r, len, mat, 5); seedGeo(c.geometry); c.position.copy(p); c.quaternion.setFromUnitVectors(UP, dir.clone().normalize()); parent.add(c); };
  const drip = (parent, p, len) => { const d = new THREE.Group(); d.position.copy(p); tube(d, [V3(0, 0, 0), V3(0.004, -len * 0.55, 0), V3(0, -len, 0.004)], 0.009, 0.004, slime, 6); const b = mesh(wartGeo, slime, false); b.scale.setScalar(0.016); b.position.y = -len; d.add(b); parent.add(d); gb.drool.push(d); };
  /* armour plate: a shallow dome, ribbed along its rim and studded */
  const plate = (parent, x, y, z, rx, ry, rz, tilt, roll, spikes = 4) => {
    const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.set(tilt, 0, roll); parent.add(p);
    for (let k = 0; k < 3; k++) { const s = 1 - k * 0.14, geo = new THREE.SphereGeometry(1, 26, 10, 0, 6.29, 0, Math.PI * (0.5 - k * 0.05)), a = geo.attributes.position, v = V3(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); v.multiplyScalar(1 + 0.07 * Math.sin(v.x * 11 + k) * Math.sin(v.z * 9)); a.setXYZ(i, v.x * rx * s, v.y * ry * s, v.z * rz * s); } geo.computeVertexNormals(); const m = mesh(seedGeo(geo), hard); m.position.y = k * ry * 0.34; m.rotation.y = k * 0.7; p.add(m);
      const rim = mesh(seedGeo(new THREE.TorusGeometry(1, 0.06, 6, 26)), hard, false); rim.rotation.x = Math.PI / 2; rim.scale.set(rx * s, rz * s, ry * 0.5); rim.position.y = m.position.y + Math.cos(Math.PI * (0.5 - k * 0.05)) * ry * s; p.add(rim); }
    for (let i = 0; i < spikes; i++) { const a = (i / spikes) * 4.2 - 2.1, d = V3(Math.sin(a) * 0.6, 1, -Math.cos(a) * 0.35 - 0.3); spike(p, V3(Math.sin(a) * rx * 0.6, ry * 0.85, -Math.cos(a) * rz * 0.45), d, 0.14 + (i % 3) * 0.05, 0.04); }
  };
  const hips = new THREE.Group(); g.add(hips); gb.hips = hips;
  lump(hips, 0.38, 0.27, 0.3, wet, 0, 0, 0); warts(hips, V3(0, 0, 0), 0.37, 0.25, 0.29, 30, 0.035);
  const torso = new THREE.Group(); hips.add(torso); gb.torso = torso;
  tube(torso, [V3(0, -0.02, 0), V3(0, 0.22, -0.02), V3(0, 0.46, -0.02)], 0.29, 0.38, wet);
  lump(torso, 0.6, 0.47, 0.41, wet, 0, 0.72, 0); lump(torso, 0.56, 0.36, 0.36, wet, 0.02, 0.98, -0.14, 0.18);   // chest and the hump of the back
  for (const s of [1, -1]) { lump(torso, 0.3, 0.2, 0.16, wet, s * 0.25, 0.94, 0.3, 0.2, 4); lump(torso, 0.22, 0.34, 0.24, wet, s * (s > 0 ? 0.36 : 0.4), 0.56, 0.06, 0.2); }
  for (let i = 0; i < 7; i++) for (const s of [1, -1]) tube(torso, [V3(s * 0.06, 0.2 + i * 0.12, 0.3 + Math.min(i, 3) * 0.035), V3(s * 0.28, 0.24 + i * 0.125, 0.36), V3(s * (0.44 + Math.min(i, 4) * 0.03), 0.34 + i * 0.13, 0.14)], 0.028, 0.008, i % 2 ? hard : wet, 10);   // muscle cords pulled toward the mouth
  warts(torso, V3(0, 0.74, -0.02), 0.6, 0.46, 0.42, 130, 0.028); warts(torso, V3(0.02, 1.0, -0.16), 0.55, 0.36, 0.38, 60, 0.04);
  for (let i = 0; i < 9; i++) { const y = 0.3 + i * 0.12, z = -(0.34 + Math.sin(i / 8 * Math.PI) * 0.19); const v = lump(torso, 0.07, 0.05, 0.06, hard, 0, y, z, 0.3, 5); spike(torso, v.position.clone().add(V3(0, 0.02, -0.04)), V3(0, 0.55, -1), 0.13 + Math.sin(i / 8 * Math.PI) * 0.09, 0.038, fang); }
  gb.spine = new THREE.Object3D(); gb.spine.position.set(0, 0.8, -0.56); torso.add(gb.spine);
  plate(torso, -0.68, 1.12, -0.02, 0.4, 0.25, 0.38, -0.1, 0.5, 6); plate(torso, 0.62, 1.08, -0.04, 0.33, 0.2, 0.32, -0.1, -0.55, 4);
  /* the second mouth */
  const m2 = new THREE.Group(); m2.position.set(0, 0.62, 0.42); torso.add(m2); gb.m2 = m2;
  gb.gullet = lump(m2, 0.24, 0.17, 0.08, maw, 0, 0, -0.03, 0.12); gb.throat = lump(m2, 0.12, 0.1, 0.04, black, 0, 0, 0.035, 0.2);
  gb.lips = [1, -1].map(u => {
    const l = new THREE.Group(); m2.add(l);
    const at = f => V3(f * 0.27, u * (0.11 * (1 - f * f) - 0.01), 0.08 - f * f * 0.07);
    tube(l, [-1, -0.6, -0.2, 0.25, 0.65, 1].map(f => at(f).add(V3(0, u * 0.028, -0.008))), 0.046, 0.04, wet, 20); warts(l, V3(0, u * 0.13, 0.04), 0.24, 0.04, 0.06, 22, 0.022);
    for (let i = 0; i < 12; i++) { const f = (i / 11) * 1.8 - 0.9, p = at(f); spike(l, p.clone().add(V3(0, 0, 0.012)), V3(-f * 0.4, -u, -0.15 + ((i * 7) % 5) * 0.06), 0.05 + ((i * 29) % 7) * 0.011, 0.017, fang); if (u > 0 && i % 3 === 1) drip(l, p.clone().add(V3(0, -0.04, 0.02)), 0.1 + (i % 4) * 0.04); }
    return { l, u };
  });
  /* head: sunk between the shoulders, eyeless pits, jaw hanging, horns curling down to it */
  const head = new THREE.Group(); head.position.set(0, 1.18, 0.34); torso.add(head); gb.head = head;
  lump(head, 0.2, 0.23, 0.22, hard, 0, 0.02, 0, 0.1); lump(head, 0.17, 0.07, 0.11, wet, 0, 0.06, 0.15, 0.2);
  for (const s of [1, -1]) { lump(head, 0.052, 0.038, 0.03, black, s * 0.072, -0.005, 0.195, 0.15); lump(head, 0.075, 0.09, 0.08, wet, s * 0.11, -0.09, 0.11, 0.2); }
  lump(head, 0.1, 0.07, 0.11, wet, 0, -0.075, 0.16); lump(head, 0.09, 0.055, 0.07, maw, 0, -0.15, 0.14);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.14, 0.04); head.add(jaw); gb.jaw = jaw;
  lump(jaw, 0.13, 0.055, 0.15, wet, 0, -0.06, 0.1, 0.15);
  for (let i = 0; i < 9; i++) { const f = (i / 8) * 2 - 1; spike(jaw, V3(f * 0.09, -0.025, 0.23 - f * f * 0.08), V3(f * 0.2, 1, 0), 0.045 + (i % 3) * 0.02, 0.014, fang); spike(head, V3(f * 0.085, -0.105, 0.255 - f * f * 0.08), V3(f * 0.2, -1, 0), 0.04 + ((i + 1) % 3) * 0.018, 0.013, fang); }
  drip(jaw, V3(0.03, -0.09, 0.2), 0.3); drip(jaw, V3(-0.05, -0.09, 0.17), 0.18);
  for (const s of [1, -1]) {
    const c = new THREE.CatmullRomCurve3([V3(s * 0.12, 0.14, 0.02), V3(s * 0.42, 0.33, 0.03), V3(s * 0.68, 0.19, 0.12), V3(s * 0.69, -0.11, 0.27), V3(s * 0.49, -0.27, 0.45), V3(s * 0.25, -0.2, 0.53)]);
    tube(head, c.getPoints(18), 0.16, 0.014, horn, 44);
    for (let i = 1; i < 11; i++) { const u = i / 13, ring = mesh(seedGeo(new THREE.TorusGeometry((0.16 - 0.146 * u) * 1.05, 0.016, 6, 16)), black, false); ring.position.copy(c.getPointAt(u)); ring.quaternion.setFromUnitVectors(V3(0, 0, 1), c.getTangentAt(u)); head.add(ring); }
  }
  for (let i = 0; i < 6; i++) spike(head, V3((i % 2 ? 1 : -1) * 0.03, 0.24 - i * 0.015, 0.1 - i * 0.06), V3(0, 1, -0.3), 0.09 + (i % 3) * 0.03, 0.028);
  /* arms: the right one half as big again as the left, ending in four black hooks */
  gb.arms = [[-1, 1.42, V3(-0.66, 1.0, 0.02)], [1, 0.95, V3(0.6, 1.0, 0.02)]].map(([s, k, at]) => {
    const up = new Limb(0.19 * k, 0.13 * k, wet, 18), fo = new Limb(0.115 * k, 0.1 * k, wet, 18), elbow = lump(g, 0.13 * k, 0.13 * k, 0.13 * k, wet, 0, 0, 0, 0.25, 4);
    warts(elbow, V3(0, 0, 0), 0.13 * k, 0.13 * k, 0.13 * k, 18, 0.03 * k);
    const onLimb = (limb, r, n) => { const geo = new THREE.Group(); limb.g.add(geo); for (let i = 0; i < n; i++) { const a = i * 2.4, f = 0.08 + 0.84 * ((i * 0.618) % 1), rr = r * (1 - f * 0.25) * (0.9 + 0.3 * Math.sin(f * 3.14)), m = mesh(wartGeo, i % 4 ? wet : hard, false); m.position.set(Math.cos(a) * rr, f, Math.sin(a) * rr); const sz = 0.028 + (i % 5) * 0.012 * k; m.scale.set(sz, sz, sz); geo.add(m); } return geo; };
    const gu = onLimb(up, 0.18 * k, 26), gf = onLimb(fo, 0.125 * k, 26); up.onSet = L => { up.g.children.forEach(c => { if (c === gu) c.children.forEach(m => { if (m.userData.f === undefined) m.userData.f = m.position.y; m.position.y = m.userData.f * L; }); }); }; fo.onSet = L => { gf.children.forEach(m => { if (m.userData.f === undefined) m.userData.f = m.position.y; m.position.y = m.userData.f * L; }); };
    const hand = new THREE.Group(); lump(hand, 0.13 * k, 0.085 * k, 0.15 * k, wet, 0, 0, 0.1 * k, 0.2); plate(hand, 0, 0.04 * k, 0.04 * k, 0.11 * k, 0.07 * k, 0.13 * k, 0, 0, 3);
    for (let f = 0; f < 4; f++) { const x = (f - 1.5) * 0.072 * k, pts = [V3(x, 0, 0.17 * k), V3(x * 1.15, -0.02 * k, 0.29 * k), V3(x * 1.2, -0.09 * k, 0.37 * k)]; tube(hand, pts, 0.042 * k, 0.028 * k, hard, 8); hand.add(claw(pts[2], V3(0, -0.75, 0.66), 0.19 * k, 0.03 * k, V3(0, -0.6, -0.8), black)); }
    g.add(up.g, fo.g, elbow, hand);
    const anchor = new THREE.Object3D(); anchor.position.copy(at); torso.add(anchor);
    return { s, k, up, fo, elbow, hand, anchor, el: V3(), end: V3(), wd: V3(0, 0, 1), pole: V3(s * 0.9, -0.4, -0.7), tgt: V3(s * 0.9, 0.9, 0.3) };
  });
  gb.legs = [-1, 1].map(s => {
    const th = new Limb(0.24, 0.17, wet, 16), sh = new Limb(0.16, 0.19, hard, 16), knee = lump(g, 0.18, 0.16, 0.18, wet, 0, 0, 0, 0.25, 4);
    plate(knee, 0, 0, 0.08, 0.14, 0.09, 0.16, Math.PI / 2 - 0.2, 0, 3);
    const foot = new THREE.Group(); lump(foot, 0.21, 0.14, 0.25, hard, 0, 0.13, 0.05, 0.22);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.11; tube(foot, [V3(x * 0.7, 0.13, 0.16), V3(x, 0.09, 0.3), V3(x * 1.1, 0.055, 0.36)], 0.06, 0.038, wet, 8); foot.add(claw(V3(x * 1.1, 0.055, 0.36), V3(0, -0.3, 1), 0.15, 0.036, V3(0, -1, 0), black)); }
    warts(foot, V3(0, 0.15, 0.02), 0.2, 0.12, 0.23, 22, 0.035, hard);
    g.add(th.g, sh.g, knee, foot);
    const anchor = new THREE.Object3D(); anchor.position.set(s * 0.3, -0.06, -0.02); hips.add(anchor);
    return { s, th, sh, knee, foot, anchor, el: V3(), end: V3(), pole: V3(s * 0.35, 0.1, 1) };
  });
  /* rags of hide hanging between the legs */
  for (let i = 0; i < 9; i++) { const x = (i - 4) * 0.075, len = 0.75 - Math.abs(i - 4) * 0.08 + ((i * 17) % 5) * 0.05; tube(hips, [V3(x, -0.08, 0.27 - Math.abs(x) * 0.25), V3(x * 1.1, -0.08 - len * 0.5, 0.31), V3(x * 0.9, -0.08 - len, 0.27)], 0.045, 0.004, i % 2 ? hard : wet, 10); if (i % 3 === 0) drip(hips, V3(x * 0.9, -0.08 - len, 0.27), 0.14); }
  gb.orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), new THREE.MeshBasicMaterial({ color: 0x6a80ff, toneMapped: false })); gb.orb.visible = false; g.add(gb.orb);
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  g.visible = false; scene.add(g);
  gb.warn = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40), new THREE.MeshBasicMaterial({ color: 0x7080ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); gb.warn.rotation.x = -Math.PI / 2; gb.warn.visible = false; scene.add(gb.warn);
}
function baronInit() {
  gb.g.visible = true; gb.st = 'walk'; gb.t = 0; gb.cd = 1.8; gb.open = 0; gb.spd = 0; gb.ring = 0; gb.orb.visible = gb.warn.visible = false;
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 1); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = 0;
}
function baronSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const W = (o, x = 0, y = 0, z = 0) => o.localToWorld(V3(x, y, z));
  if (gb.open > 0.45) out.push({ c: W(gb.m2, 0, 0, 0.12), r: 0.3, dmg: 40, head: true });
  out.push({ c: W(gb.spine), r: 0.27, dmg: 24, head: true });
  out.push({ c: W(gb.head), r: 0.3, dmg: 20, head: false }); out.push({ c: W(gb.torso, 0, 0.72, 0), r: 0.56, dmg: 9, head: false }); out.push({ c: W(gb.hips), r: 0.4, dmg: 9, head: false });
  for (const l of gb.legs) { out.push({ c: W(l.knee), r: 0.23, dmg: 13, head: false }); out.push({ c: W(l.foot, 0, 0.15, 0), r: 0.24, dmg: 7, head: false }); }
  for (const a of gb.arms) out.push({ c: W(a.elbow), r: 0.2 * a.k, dmg: 7, head: false });
  return out;
}
const bileGeo = new THREE.SphereGeometry(0.19, 10, 8), bileM = new THREE.MeshBasicMaterial({ color: 0x8090ff, toneMapped: false });
function baronSpit(from, yawOff, speed, dmg, scale) {
  const m = new THREE.Mesh(bileGeo, bileM); m.position.copy(from); m.scale.setScalar(scale);
  const d = V3(player.pos.x - from.x, 1.15 - from.y, player.pos.z - from.z).normalize().applyAxisAngle(UP, yawOff); scene.add(m); projectiles.push({ m, v: d.multiplyScalar(speed), life: 3, dmg, col: 0x8090ff });
}
function baronShock(x, z, r) { gb.ring = 0.001; gb.ringR = r; gb.warn.position.set(x, 0.08, z); camShake = 1; sfx.thud(); sfx.boom(0.7); spark(V3(x, 0.25, z), 1.8, 0x8090ff); }
function updateBaron(dt) {
  const b = boss, B = gb; if (b.dormant) return;
  b.hit = Math.max(0, b.hit - dt * 6);
  if (B.ring > 0) { B.ring += dt * 2.2; B.warn.visible = B.ring < 1; B.warn.scale.setScalar(0.5 + B.ring * B.ringR); B.warn.material.opacity = Math.max(0, 1 - B.ring) * 0.8; }
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); b.moving = false; B.spd = 0; B.open = Math.min(1, B.open + dt); B.orb.visible = false;
    if (b.deathT < 0.9) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.13 + Math.random() * 0.12; spark(V3(b.pos.x + (Math.random() - 0.5) * 1.4, 0.4 + Math.random() * 2.2, b.pos.z + (Math.random() - 0.5) * 1.4), 0.8 + Math.random() * 0.8, Math.random() < 0.6 ? 0x6070e0 : 0xb02030); if (Math.random() < 0.35) sfx.splat(1); } }
    if (!b.thud && b.deathT > 0.72) { b.thud = true; sfx.thud(); camShake = 1; gore(b.pos, 2.2); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 0.7; flashRGB = '200,210,255'; sfx.boom(1.3); bigBlast(V3(b.pos.x, 0.8, b.pos.z)); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1e-3, los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  if (cineT > 0) { b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 3)); b.moving = false; B.open = Math.max(0, Math.sin(Math.min(1, (2.6 - cineT) / 2) * Math.PI)); return; }
  if (player.hp <= 0) { b.moving = false; B.spd = lerp(B.spd, 0, 0.1); return; }
  if (!b.p2 && b.hp < b.max * 0.5) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.5; flashRGB = '90,100,220'; toast('GRAVE BARON // BOTH MOUTHS SCREAM', 2200); }
  const p2 = b.p2, go = (st) => { B.st = st; B.t = 0; B.hitDone = false; B.thrown = 0; };
  let want = Math.atan2(dx, dz), turn = 2.6, sp = 0, open = p2 ? 0.2 : 0.06;
  B.t += dt; B.cd -= dt;
  if (B.st === 'walk') {
    if (!los) { steerDir(b.pos, _sd); want = Math.atan2(_sd.x, _sd.z); }
    if (dist > 2.6 || !los) sp = p2 ? 3.2 : 2.2;
    if (los && dist < 3.6 && B.cd <= 0) go('maul');
    else if (los && B.cd <= 0) { const r = Math.random(); if (dist > 7 && r < 0.3) { go('roar'); sfx.roar(false); } else if (r < 0.65) go('hurl'); else { go('spew'); sfx.charge(); toast('THE CHEST OPENS // SHOOT IT', 1500); } }
  } else if (B.st === 'maul') {
    turn = B.t < 0.6 ? 5 : 0;
    if (B.t > 0.95 && !B.hitDone) { B.hitDone = true; const x = b.pos.x + Math.sin(b.yaw) * 1.7, z = b.pos.z + Math.cos(b.yaw) * 1.7; baronShock(x, z, 3.6); if (Math.hypot(player.pos.x - x, player.pos.z - z) < 2.7) hurtPlayer(p2 ? 32 : 26, b.pos.x, b.pos.z); }
    if (B.t > 1.7) { go('walk'); B.cd = p2 ? 0.6 : 1.2; }
  } else if (B.st === 'hurl') {
    turn = 4; B.orb.visible = B.t < 0.9; B.orb.position.copy(B.arms[0].end).add(V3(0, 0.12, 0.3)); B.orb.scale.setScalar(0.3 + Math.min(1, B.t / 0.9));
    if (B.t > 0.9 && !B.thrown) { B.thrown = 1; const from = g2w(B.orb); for (const a of p2 ? [-0.2, 0, 0.2] : [0]) baronSpit(from, a, p2 ? 15 : 13, 15, 1.5); sfx.spit(); sfx.boom(0.4); }
    if (B.t > 1.5) { go('walk'); B.cd = (p2 ? 0.8 : 1.5) + Math.random() * 0.6; }
  } else if (B.st === 'spew') {
    turn = 3; open = 1;
    const every = 0.32, n = p2 ? 4 : 2;
    while (B.thrown < n && B.t > 1.0 + B.thrown * every) { const from = g2w(B.m2); for (let i = -2; i <= 2; i++) baronSpit(from, i * 0.16 + (B.thrown % 2) * 0.08, 9.5, 8, 0.85); B.thrown++; sfx.spit(0.7); }
    if (B.t > 1.0 + n * every + 1.0) { go('walk'); B.cd = (p2 ? 0.9 : 1.6) + Math.random() * 0.6; }
  } else if (B.st === 'roar') {
    turn = 5; open = 0.8; camShake = Math.max(camShake, 0.2);
    if (B.t > 0.9) { go('charge'); B.dir.set(dx / dist, 0, dz / dist); }
  } else if (B.st === 'charge') {
    turn = 0; B.spd = 8.2; b.pos.x += B.dir.x * 8.2 * dt; b.pos.z += B.dir.z * 8.2 * dt; b.yaw = Math.atan2(B.dir.x, B.dir.z);
    if (!B.hitDone && dist < 1.8) { B.hitDone = true; hurtPlayer(30, b.pos.x, b.pos.z); player.pos.x += B.dir.x * 2; player.pos.z += B.dir.z * 2; resolve(player.pos, 0.35); camShake = 1; }
    if (B.t > 0.25 && solidAt(b.pos.x + B.dir.x * 1.3, b.pos.z + B.dir.z * 1.3)) { go('stun'); baronShock(b.pos.x + B.dir.x, b.pos.z + B.dir.z, 3); toast('IT IS STUNNED // HIT THE SPINE', 1500); }
    else if (B.t > 1.8) { go('walk'); B.cd = 1; }
  } else if (B.st === 'stun') { turn = 0; open = 0.7; if (B.t > 2.4) { go('walk'); B.cd = 0.8; } }
  b.moving = sp > 0 || B.st === 'charge';
  if (turn > 0) b.yaw = lerpAngle(b.yaw, want, 1 - Math.exp(-dt * turn));
  if (B.st !== 'charge') { B.spd = lerp(B.spd, sp, 1 - Math.exp(-dt * 6)); b.pos.x += Math.sin(b.yaw) * sp * dt; b.pos.z += Math.cos(b.yaw) * sp * dt; }
  B.open = lerp(B.open, open, 1 - Math.exp(-dt * 5));
  resolve(b.pos, 0.85);
}
function g2w(o) { return o.getWorldPosition(V3()); }
function poseBaron(dt, t) {
  const b = boss, B = gb; B.g.visible = !b.dormant; if (b.dormant) return;
  const k = b.dead ? b.deathT : 0, kneel = Math.min(1, k / 0.4), fall = Math.max(0, Math.min(1, (k - 0.45) / 0.28)), mv = b.dead ? 0 : Math.min(1, B.spd / 2.6), e = 1 - Math.exp(-dt * 9);
  const st = b.dead ? 'dead' : B.st, T = B.t, run = st === 'charge';
  B.g.position.set(b.pos.x, 0, b.pos.z); B.g.rotation.set(0, b.yaw, 0);
  B.walk += dt * (1.2 + B.spd * (run ? 1.5 : 2.0)); const ph = B.walk;
  const slam = st === 'maul' ? (T < 0.8 ? 0 : Math.min(1, (T - 0.8) / 0.15)) : 0, wind = st === 'maul' && T < 0.8 ? Math.min(1, T / 0.6) : 0;
  const stun = st === 'stun' ? 1 : 0;
  const hipY = 1.36 - kneel * 0.72 - slam * 0.22 - stun * 0.3 - (run ? 0.14 : 0);
  B.hipY = lerp(B.hipY === undefined ? hipY : B.hipY, hipY, e);
  B.hips.position.set(Math.sin(ph) * 0.07 * mv, B.hipY + Math.abs(Math.sin(ph)) * 0.08 * mv - fall * 0.25, fall * 0.5);
  const lean = 0.3 + (run ? 0.42 : 0) - wind * 0.45 + slam * 0.42 + stun * 0.5 + (st === 'spew' || st === 'roar' ? -0.2 : 0) + kneel * 0.25 + fall * 0.95 + Math.sin(t * 1.7) * 0.02;
  B.lean = lerp(B.lean === undefined ? lean : B.lean, lean, e);
  B.torso.rotation.set(B.lean, Math.sin(ph) * 0.09 * mv - wind * 0.35 + slam * 0.2, stun * Math.sin(t * 3) * 0.08);
  B.head.rotation.set(-B.lean * 0.5 + (run ? 0.35 : 0) + stun * 0.4 + Math.sin(t * 1.1) * 0.04, stun * Math.sin(t * 2.4) * 0.4, Math.sin(t * 0.7) * 0.05);
  B.jaw.rotation.x = 0.16 + B.open * 0.45 + Math.sin(t * 2.6) * 0.05;
  for (const l of B.lips) { l.l.position.y = l.u * B.open * 0.13; l.l.rotation.x = -l.u * B.open * 0.2; }
  B.gullet.scale.y = 0.3 + B.open * 0.9; B.throat.scale.y = 0.2 + B.open * 1.1 + Math.sin(t * 9) * 0.08 * B.open;
  for (let i = 0; i < B.drool.length; i++) B.drool[i].scale.y = 0.8 + Math.sin(t * 1.3 + i * 1.7) * 0.25;
  B.g.updateMatrixWorld(true);
  for (const a of B.arms) {
    const big = a.s < 0, sw = Math.sin(ph + (big ? 0 : Math.PI)) * mv; let x = a.s * (big ? 1.08 : 0.9), y = big ? 0.82 : 1.0, z = 0.25 + sw * 0.45;
    if (big && st === 'maul') { if (T < 0.8) { x = -0.8; y = lerp(0.8, 3.0, wind); z = lerp(0.3, 0.1, wind); } else { x = -0.45; y = lerp(3.0, 0.28, slam); z = lerp(0.1, 1.55, slam); } }
    if (big && st === 'hurl') { if (T < 0.9) { x = -1.05; y = 2.15; z = -0.35; } else { x = -0.6; y = 1.55; z = 1.5; } }
    if (st === 'spew' || st === 'roar') { x = a.s * 1.25; y = 1.25; z = 0.45; }
    if (run) { x = a.s * 0.95; y = 1.1; z = -0.3 + sw * 0.4; }
    if (stun) { y = 0.45; z = 0.6; }
    if (b.dead) { x = a.s * (0.85 + fall * 0.4); y = lerp(y, 0.2, kneel); z = 0.45 + fall * 1.0; }
    a.tgt.lerp(_bt.set(x, y, z), 1 - Math.exp(-dt * (st === 'maul' && slam ? 26 : 8)));
    _bs.setFromMatrixPosition(a.anchor.matrixWorld); B.g.worldToLocal(_bs);
    ik2(_bs, a.tgt, big ? 0.82 : 0.66, big ? 0.86 : 0.68, a.pole, a.el, a.end);
    a.up.set(_bs, a.el); a.fo.set(a.el, a.end); a.elbow.position.copy(a.el); a.hand.position.copy(a.end);
    wristAim(a.hand, a.el, a.end, 0.15, a.wd, dt);
  }
  for (const l of B.legs) {
    const lp = ph + (l.s > 0 ? 0 : Math.PI), stz = l.s > 0 ? 0.1 : -0.08, lz = Math.cos(lp) * (run ? 0.75 : 0.5) * mv + stz * (1 - mv), lift = Math.max(0, -Math.sin(lp)) * (run ? 0.4 : 0.24) * mv;
    l.foot.position.set(l.s * 0.5, lift, lz); l.foot.rotation.set(0, l.s * 0.16, 0);
    _bh.setFromMatrixPosition(l.anchor.matrixWorld); B.g.worldToLocal(_bh); _bt.copy(l.foot.position).add(_wq.set(0, 0.2, -0.04));
    ik2(_bh, _bt, 0.66, 0.66, l.pole, l.el, l.end);
    l.th.set(_bh, l.el); l.sh.set(l.el, _bt); l.knee.position.copy(l.el);
  }
}

/* =========================================================================
   WAR MACHINE  --  the boss of the machine decks.  Shells from the cannon arm (the mouth gapes while it charges: shoot into it),
   a claw swipe, a stamp that shakes the floor, and a call that brings the maintenance units running.
   ========================================================================= */
function titanInit() {
  tn.m.g.visible = true; Object.assign(tn, { st: 'walk', t: 0, cd: 1.6, spd: 0, kick: 9, shots: 0, done: false });
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 1); boss.p2 = false; boss.fin = false; boss.boomT = 0;
}
function titanSpheres() { if (boss.dormant || boss.dead) return []; return tn.m.spheres(); }
const shellGeo = new THREE.SphereGeometry(0.2, 12, 9), shellM = new THREE.MeshBasicMaterial({ color: 0xff6028, toneMapped: false });
function titanShell(yawOff) {
  const from = tn.m.muzzle(), m = new THREE.Mesh(shellGeo, shellM); from.y = Math.min(from.y, WH - 0.6); m.position.copy(from);   // the raised cannon can reach past the ceiling, which would swallow the shell
  const v = V3(player.pos.x - from.x, 1.0 - from.y, player.pos.z - from.z).normalize().applyAxisAngle(UP, yawOff);
  scene.add(m); projectiles.push({ m, v: v.multiplyScalar(14), life: 3, dmg: 24, col: 0xff7030, splash: 11 });
  spark(from, 2.0, 0xffb060); sfx.boom(0.9); camShake = Math.max(camShake, 0.5); tn.kick = 0;
}
function updateTitan(dt) {
  const b = boss; if (b.dormant) return;
  b.hit = Math.max(0, b.hit - dt * 6); tn.kick += dt;
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.4); b.moving = false; tn.spd = 0;
    if (b.deathT < 0.9) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.11 + Math.random() * 0.12; spark(V3(b.pos.x + (Math.random() - 0.5) * 1.8, 0.4 + Math.random() * 2.5, b.pos.z + (Math.random() - 0.5) * 1.8), 0.9 + Math.random(), Math.random() < 0.6 ? 0xffa040 : 0xd02818); if (Math.random() < 0.35) sfx.boom(0.4); } }
    if (!b.thud && b.deathT > 0.72) { b.thud = true; sfx.thud(); camShake = 1; gore(b.pos, 2.2); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 0.7; flashRGB = '255,190,120'; sfx.boom(1.4); bigBlast(V3(b.pos.x, 0.9, b.pos.z)); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1e-3, los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  let want = Math.atan2(dx, dz), turn = 2.4, sp = 0;
  if (cineT > 0) { b.yaw = lerpAngle(b.yaw, want, 1 - Math.exp(-dt * 3)); b.moving = false; tn.st = cineT > 1 && cineT < 2.6 ? 'call' : 'walk'; tn.t = Math.max(0, cineT - 1); return; }
  if (player.hp <= 0) { b.moving = false; tn.spd = 0; return; }
  const go = st => { tn.st = st; tn.t = 0; tn.done = false; tn.shots = 0; };
  if (!b.p2 && b.hp < b.max * 0.5) { b.p2 = true; sfx.klaxon(); sfx.roar(true, 0.55); camShake = 1; flashA = 0.5; flashRGB = '220,60,30'; toast('WAR MACHINE // ALL SYSTEMS OVERDRIVEN', 2200); go('call'); callScrap(3, b.pos, 2.5, 6); tn.done = true; }
  const p2 = b.p2; tn.t += dt; tn.cd -= dt;
  if (tn.st === 'walk') {
    if (!los) { steerDir(b.pos, _sd); want = Math.atan2(_sd.x, _sd.z); }
    if (dist > 2.8 || !los) sp = p2 ? 2.7 : 1.8;
    if (los && dist < 3.8 && tn.cd <= 0) { if (Math.random() < 0.65) { go('swipe'); sfx.servo(); } else { go('slam'); sfx.roar(false, 0.55); } }
    else if (los && tn.cd <= 0) { if (Math.random() < 0.8) { go('aim'); sfx.charge(); toast('ITS MOUTH OPENS // SHOOT IT', 1300); } else { go('call'); sfx.klaxon(); } }
  } else if (tn.st === 'aim') {
    turn = 4; if (tn.t > (p2 ? 0.9 : 1.2)) go('fire');
  } else if (tn.st === 'fire') {
    turn = p2 ? 2.4 : 1.6;
    const n = p2 ? 3 : 1;
    while (tn.shots < n && tn.t >= tn.shots * 0.42) { titanShell(n > 1 ? (tn.shots - 1) * 0.08 : 0); tn.shots++; }
    if (tn.t > (n - 1) * 0.42 + 0.7) { go('walk'); tn.cd = (p2 ? 0.8 : 1.5) + Math.random() * 0.6; }
  } else if (tn.st === 'swipe') {
    turn = tn.t < 0.55 ? 5 : 0;
    if (tn.t > 0.55 && tn.t < 0.8 && dist > 2.2) sp = 3.5;   // steps into the blow
    if (tn.t > 0.76 && !tn.done) { tn.done = true; sfx.boss(); let da = Math.atan2(dx, dz) - b.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); if (dist < 3.6 && Math.abs(da) < 1.1) { hurtPlayer(p2 ? 34 : 28, b.pos.x, b.pos.z); player.pos.x += dx / dist * 1.3; player.pos.z += dz / dist * 1.3; resolve(player.pos, 0.35); camShake = 0.8; } }
    if (tn.t > 1.3) { go('walk'); tn.cd = p2 ? 0.6 : 1.2; }
  } else if (tn.st === 'slam') {
    turn = tn.t < 0.6 ? 4 : 0;
    if (tn.t > 0.92 && !tn.done) { tn.done = true; sfx.thud(); sfx.boom(0.9); camShake = 1; for (let i = 0; i < 16; i++) spark(V3(b.pos.x + Math.sin(i * 0.3927) * 3, 0.2, b.pos.z + Math.cos(i * 0.3927) * 3), 1.2, 0xff8040); if (dist < 4.4 && los) hurtPlayer(p2 ? 26 : 20, b.pos.x, b.pos.z); }
    if (tn.t > 1.8) { go('walk'); tn.cd = p2 ? 0.8 : 1.4; }
  } else if (tn.st === 'call') {
    turn = 2; if (tn.t > 0.7 && !tn.done) { tn.done = true; callScrap(p2 ? 3 : 2, b.pos, 2.5, 6); }
    if (tn.t > 1.6) { go('walk'); tn.cd = 1.2; }
  }
  b.moving = sp > 0;
  if (turn > 0) b.yaw = lerpAngle(b.yaw, want, 1 - Math.exp(-dt * turn));
  tn.spd = lerp(tn.spd, sp, 1 - Math.exp(-dt * 6)); b.pos.x += Math.sin(b.yaw) * sp * dt; b.pos.z += Math.cos(b.yaw) * sp * dt;
  resolve(b.pos, 1.0);
}
function poseTitan(dt, t) {
  const b = boss, m = tn.m; m.g.visible = !b.dormant; if (b.dormant) return;
  m.g.position.set(b.pos.x, 0, b.pos.z); m.g.rotation.set(0, b.yaw, 0);
  const before = Math.sin(tn.walk); tn.walk += dt * tn.spd * 2.0; if (tn.spd > 0.6 && before * Math.sin(tn.walk) < 0) { sfx.thud(0.5); camShake = Math.max(camShake, 0.16); }
  m.pose({ st: tn.st, t: tn.t, walk: tn.walk, mv: b.dead ? 0 : Math.min(1, tn.spd / 1.8), dead: b.dead ? b.deathT : 0, kick: tn.kick }, dt, t);
}

function startMain() {
  gStage = 'main'; lastDoor = false;
  if (isWarden) toast('WARDEN IS HUNTING YOU // USE THE WHOLE DECK', 2600);   // a gunfight with another marine: the door stays open and the maze is the battlefield
  else { grid[DOOR.cz * MW + DOOR.cx] = 2; doorState.open = false; doorState.t = 0; doorState.mesh.visible = true; doorState.mesh.position.y = 0; toast('DOOR SEALED // NO ESCAPE', 2200); }   // seal the arena so nobody can snipe from the corridor
  boss.dormant = false; root.visible = !(isWorm || isMany || isWidow || isChoir || isWarden || isHellcat || isDragon || isLevi || isBaron || isTitan); if (isTitan) titanInit(); if (isBaron) baronInit(); if (isDragon) dragonInit(); if (isWorm) wormInit(); if (isMany) manyInit(); if (isWidow) widowInit(); if (isChoir) choirInit(); if (isWarden) wardenInit(); if (isHellcat) hellcatInit(); { const rc = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(rc.x, 0, rc.z + 2); } boss.yaw = isDragon ? 0 : Math.PI; if (isLevi) lvInit(); popT = 5; boss.attackT = 3.5; boss.hp = boss.max; cineT = 0.001; cin.r1 = cin.r2 = false; boss.p2 = false; boss.nova = 0; boss.stagger = 0; boss.roarOv = 0; boss.boomT = 0; boss.fin = false; mouseDown = false;
  playMovie(BOSS_MOVIE[BK]);
  walkBlend = 0; camShake = 1; sfx.boss(); $('bossName').textContent = BNAME; $('bcName').textContent = BINTRO.name; $('bcSub').textContent = BINTRO.sub;
}


/* =========================================================================
   DUNE WORM  --  final boss of even-numbered stages.  Tunnels under the reactor floor, telegraphs, erupts, then spits acid while exposed.
   ========================================================================= */
const BINTRO = { titan: { name: 'WAR MACHINE', sub: '// IT WAS BUILT OUT OF THE CREW', f1: '255,80,50', f2: '160,30,20' }, baron: { name: 'GRAVE BARON', sub: '// THE SECOND MOUTH', f1: '150,170,255', f2: '60,70,170' }, levi: { name: 'LEVIATHAN', sub: '// ONLY ITS HEAD FITS INSIDE', f1: '190,200,110', f2: '90,100,30' }, creature: { name: 'CREATURE-01', sub: '// REACTOR HIVE', f1: '255,255,255', f2: '255,90,40' }, worm: { name: 'DUNE WORM', sub: '// THE SAND BENEATH', f1: '255,200,110', f2: '255,150,60' }, many: { name: 'MANY-ARM', sub: '// TOO MANY HANDS', f1: '255,60,70', f2: '150,20,40' }, widow: { name: 'WIDOW', sub: '// SHE SINGS TO THE WEB', f1: '225,225,255', f2: '120,60,170' }, choir: { name: 'CHOIR', sub: '// MANY MOUTHS, ONE SONG', f1: '255,255,255', f2: '200,60,80' }, warden: { name: 'WARDEN', sub: '// IT KNOWS HOW TO USE A RIFLE', f1: '255,255,255', f2: '255,70,50' }, hellcat: { name: 'HELLCAT', sub: '// IT WAS ONLY A KITTEN', f1: '255,255,255', f2: '255,150,40' }, dragon: { name: 'SPACE DRAGON', sub: '// THE LAST THING ABOARD', f1: '230,255,160', f2: '150,190,40' } }[['creature', 'worm', 'many', 'widow', 'choir', 'warden', 'hellcat', 'dragon', 'levi', 'baron', 'titan'][SD.boss]];
const BIDX = SD.boss;
const BNAME = { creature: 'CREATURE-01', worm: 'DUNE WORM', many: 'MANY-ARM', widow: 'WIDOW', choir: 'CHOIR', warden: 'WARDEN', hellcat: 'HELLCAT', dragon: 'SPACE DRAGON', levi: 'LEVIATHAN', baron: 'GRAVE BARON', titan: 'WAR MACHINE' }[['creature', 'worm', 'many', 'widow', 'choir', 'warden', 'hellcat', 'dragon', 'levi', 'baron', 'titan'][SD.boss]];
const BK = ['creature', 'worm', 'many', 'widow', 'choir', 'warden', 'hellcat', 'dragon', 'levi', 'baron', 'titan'][SD.boss], isBaron = BK === 'baron', isTitan = BK === 'titan', isLevi = BK === 'levi', isDragon = BK === 'dragon', isWarden = BK === 'warden', isWorm = BK === 'worm', isMany = BK === 'many', isWidow = BK === 'widow', isChoir = BK === 'choir', isHellcat = BK === 'hellcat';
boss.max = boss.hp = Math.round(800 * SM * (isWorm ? 1.7 : isMany ? 2.0 : isWidow ? 2.2 : isChoir ? 2.0 : isWarden ? 0.85 : isHellcat ? 1.8 : isDragon ? 2.4 : isLevi ? 1.6 : isBaron ? 1.6 : isTitan ? 1.7 : 1));   // the stage 2/3 bosses are huge and were dying too fast
const tn = { m: isTitan ? titanBuild() : null, st: 'walk', t: 0, cd: 2, walk: 0, spd: 0, kick: 9, shots: 0, done: false };
if (tn.m) { scene.add(tn.m.g); tn.m.g.visible = false; const L = new THREE.PointLight(0xff4020, 3, 9, 1.6); L.position.set(0, 2.2, 1.9); tn.m.g.add(L); }
const WN = 18, WSC = 0.55;   // WSC: the worm was too big and reached too far for the closed arena, so its whole body is scaled down
const worm = { g: new THREE.Group(), segs: [], st: 'burrow', t: 0, emerge: 0, lean: 0, hx: 0, hz: 0, tx: 0, tz: 0, spitT: 0, biteCd: 0, cycle: 0, mx: 0, mz: 0, phase: 0 };
scene.add(worm.g); worm.g.visible = false;
{
  const skin = makeSkin({ flesh: 0x3b2218, bone: 0xcdb89d, scale: 5, bias: 0.08, width: 0.07, glow: 1.5, glowColor: 0xff7a2a, bump: 1.0 }), skin2 = makeSkin({ flesh: 0x24120f, bone: 0x9a8068, scale: 6, bias: 0.2, width: 0.08, glow: 1.2, glowColor: 0xff5a20, bump: 1.0 }), pale = makeSkin({ flesh: 0x5a4032, bone: 0xdccbb2, scale: 4, bias: 0.05, width: 0.06, glow: 1.2, glowColor: 0xff8a40, bump: 1.0 });
  const bone = toothMat, gum = mouthMat, pit = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff5a20, emissiveIntensity: 2.4 });
  for (let i = 0; i < WN; i++) {
    const u = i / (WN - 1), r = i === 0 ? 0.0 : 1.15 - u * 0.5, g = new THREE.Group(); g.userData.r = r;
    if (i > 0) {
      const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), i % 2 ? skin : pale); body.scale.set(r, r * 0.92, r * 1.25); g.add(body);
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + i * 0.4, pl = new THREE.Mesh(new THREE.ConeGeometry(r * 0.22, r * 0.9, 5), skin2); pl.position.set(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, 0); pl.rotation.z = a - Math.PI / 2; g.add(pl); }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, r * 0.09, 8, 24), skin2); ring.scale.set(1, 0.92, 1); ring.rotation.x = Math.PI / 2; ring.position.z = 0.0; g.add(ring);
    } else {   // head: radial jaws
      const hd = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), skin); hd.scale.set(1.25, 1.25, 1.35); g.add(hd);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.7, 0.9, 20), gum); inner.rotation.x = Math.PI / 2; inner.position.z = 1.15; g.add(inner);
      worm.jaws = [];
      for (let k = 0; k < 4; k++) {
        const jp = new THREE.Group(); jp.rotation.z = k * Math.PI / 2; const pivot = new THREE.Group(); pivot.position.set(0, 1.0, 1.25); jp.add(pivot);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 1.7), skin2); plate.position.set(0, 0.1, 0.8); pivot.add(plate);
        for (let t = 0; t < 5; t++) { const th = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55 - Math.abs(t - 2) * 0.07, 6), bone); th.position.set(-0.4 + t * 0.2, -0.18, 1.1 + (t % 2) * 0.2); th.rotation.x = Math.PI; pivot.add(th); }
        g.add(jp); worm.jaws.push(pivot);
      }
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, tt = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 5), bone); tt.position.set(Math.cos(a) * 0.55, Math.sin(a) * 0.55, 1.35); tt.rotation.x = Math.PI / 2; g.add(tt); }
      for (const [x, y] of [[-0.7, 0.8], [0.7, 0.8], [0, 1.15], [-1.0, 0.2], [1.0, 0.2]]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), pit); e.position.set(x, y, 0.5); g.add(e); }
    }
    worm.g.add(g); worm.segs.push(g);
  }
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1.7, 28), new THREE.MeshBasicMaterial({ color: 0x050302 })); hole.rotation.x = -Math.PI / 2; hole.position.y = 0.02; worm.hole = hole; hole.scale.setScalar(WSC); worm.g.add(hole);
  const mound = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.35, 8, 28), skin2); mound.rotation.x = Math.PI / 2; mound.position.y = 0.1; worm.mound = mound; mound.scale.setScalar(WSC); worm.g.add(mound);
  const wr = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.0, 40), new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.0, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })); wr.rotation.x = -Math.PI / 2; wr.position.y = 0.05; wr.visible = false; scene.add(wr); worm.warn = wr;
}
worm.g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
const WRM = { x0: REACT.x0 * CS + 2.2, x1: (REACT.x1 + 1) * CS - 2.2, z0: 1 * CS + 2.2, z1: (REACT.z1 + 1) * CS - 2.2 };
function wormPath(hx, hz) {   // positions of all segments given the current emerge height and lean towards (tx,tz)
  const H = 2.2 * worm.emerge, dx = worm.tx - hx, dz = worm.tz - hz, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl, L = worm.lean * 3.8;
  for (let i = 0; i < WN; i++) {
    const u = 1 - i / (WN - 1), y = Math.max(0, u * H), lat = u * u * L + Math.sin(worm.phase * 2 + i * 0.5) * 0.35 * u * worm.emerge, sd = Math.cos(worm.phase * 1.7 + i * 0.4) * 0.3 * u * worm.emerge;
    const g = worm.segs[i], x = hx + ux * lat - uz * sd, z = hz + uz * lat + ux * sd; g.position.set(x, y, z);
  }
  for (let i = 0; i < WN; i++) {
    const g = worm.segs[i], a = worm.segs[Math.max(0, i - 1)].position, b = worm.segs[Math.min(WN - 1, i + 1)].position;
    const tg = V3().subVectors(i === 0 ? a : a, b); if (i === 0) tg.subVectors(worm.segs[0].position, worm.segs[1].position); else tg.subVectors(a, b);
    if (tg.lengthSq() < 1e-6) tg.set(0, 1, 0); tg.normalize(); g.quaternion.setFromUnitVectors(V3(0, 0, 1), tg); g.visible = worm.emerge > 0.02 && g.position.y > -0.01 && (i === 0 || g.userData.r > 0);
    g.scale.setScalar(WSC * (1 + (boss.hit || 0) * 0.04));
  }
  worm.hole.position.set(hx, 0.02, hz); worm.mound.position.set(hx, 0.1, hz); worm.hole.visible = worm.mound.visible = worm.emerge > 0.02 || worm.st === 'warn';
}
function wormSpheres() {
  const out = []; if (boss.dormant || boss.dead || worm.emerge < 0.35) return out;
  const h = worm.segs[0].position; out.push({ c: h.clone().add(V3(0, 0.1, 0)), r: 1.35 * WSC, dmg: 36, head: true });
  for (let i = 1; i < WN; i += 2) { const p = worm.segs[i].position; if (p.y > 0.6) out.push({ c: p.clone(), r: worm.segs[i].userData.r * WSC * 1.05, dmg: 9, head: false }); }
  return out;
}
function wormDirt(x, z, n, big) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = 2 + Math.random() * (big ? 8 : 3); spark(V3(x, 0.3, z), (big ? 0.7 : 0.4) + Math.random() * 0.8, Math.random() < 0.5 ? 0x8a6a4a : 0x4a3a2c);
    const q = sparks[sparks.length - 1]; q.v = V3(Math.cos(a) * sp, 2 + Math.random() * (big ? 9 : 3), Math.sin(a) * sp); q.rate = 0.9; q.g = 16; q.grow = 0.3;
  }
}
function wormSpit() {
  const h = worm.segs[0].position; for (let k = -1; k <= 1; k++) {
    if (k && !boss.p2) continue;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), acidM); m.position.copy(h); m.position.y = Math.max(1.5, h.y);
    const dir = V3(player.pos.x - h.x, 1.1 - m.position.y, player.pos.z - h.z).normalize(); const a = k * 0.22, c = Math.cos(a), s2 = Math.sin(a), dx = dir.x * c - dir.z * s2, dz = dir.x * s2 + dir.z * c; dir.x = dx; dir.z = dz; dir.normalize();
    scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(13), life: 2.6, dmg: 14, col: 0x40ff70, acid: true });
  }
  sfx.spit(1.4);
}
function wormInit() {
  worm.g.visible = true; worm.st = 'exposed'; worm.t = 99; worm.emerge = 1; worm.lean = 0.2; worm.cycle = 0; worm.spitT = 2; worm.biteCd = 1.5;
  const c = cellCenter(RX, 3); worm.hx = c.x; worm.hz = c.z + 1.5; worm.tx = player.pos.x; worm.tz = player.pos.z; boss.pos.set(worm.hx, 0, worm.hz); boss.p2 = false; boss.fin = false; boss.boomT = 0;
}
function updateWorm(dt) {
  const b = boss; if (b.dormant) return;
  worm.phase += dt; b.hit = Math.max(0, (b.hit || 0) - dt * 6);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); worm.emerge = Math.max(0.0, 1 - Math.pow(b.deathT, 1.6) * 1.0); worm.lean = 0.2 + b.deathT * 1.8; worm.warn.visible = false;
    if (b.deathT < 0.95) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.1 + Math.random() * 0.1; const sg = worm.segs[(Math.random() * WN) | 0].position; spark(V3(sg.x, sg.y + 0.3, sg.z), 1.5 + Math.random() * 1.5, Math.random() < 0.5 ? 0xff8a30 : 0xffd060); if (Math.random() < 0.4) { sfx.boom(0.7); camShake = Math.max(camShake, 0.5); } } }
    if (!b.thud && b.deathT > 0.7) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; bigBlast(V3(worm.hx, 1.2, worm.hz)); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(1.4); } }
    return;
  }
  if (b.hp < b.max * 0.5 && !b.p2 && cineT <= 0) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,40,20'; toast('DUNE WORM // ENRAGED', 2200); }
  worm.tx = player.pos.x; worm.tz = player.pos.z;
  if (cineT > 0) { const rs = Math.max(0, Math.min(1, (cineT - 0.7) / 2.4)); worm.emerge = rs * rs * (3 - 2 * rs); worm.lean = 0.2 + 0.1 * Math.sin(worm.phase); return; }
  const sp = b.p2 ? 1.35 : 1, dxp = player.pos.x - worm.hx, dzp = player.pos.z - worm.hz, dist = Math.hypot(dxp, dzp);
  worm.t += dt;
  if (worm.st === 'exposed') {
    worm.emerge = Math.min(1, worm.emerge + dt * 2); worm.lean = lerp(worm.lean, dist < 8 ? 0.95 : 0.4, 1 - Math.exp(-dt * 3));
    if (dist > 3.0) { const dl2 = dist || 1; worm.hx += dxp / dl2 * 2.6 * sp * dt; worm.hz += dzp / dl2 * 2.6 * sp * dt; worm.hx = clamp(worm.hx, WRM.x0, WRM.x1); worm.hz = clamp(worm.hz, WRM.z0, WRM.z1); }
    worm.spitT -= dt; if (worm.spitT <= 0 && player.hp > 0) { wormSpit(); worm.spitT = (b.p2 ? 0.85 : 1.25); }
    worm.biteCd -= dt; if (dist < 4.1 && worm.biteCd <= 0 && player.hp > 0) { worm.biteCd = 1.2; hurtPlayer(28); camShake = Math.max(camShake, 0.7); sfx.bite(1.4); worm.lean = 1.0; }
    if (worm.t > (b.p2 ? 2.6 : 3.6)) { worm.st = 'dive'; worm.t = 0; sfx.roar(false); }
  } else if (worm.st === 'dive') {
    worm.emerge = Math.max(0, worm.emerge - dt * 1.7 * sp); worm.lean = lerp(worm.lean, 0.1, 1 - Math.exp(-dt * 3)); if (worm.emerge <= 0) { worm.st = 'burrow'; worm.t = 0; worm.mx = worm.hx; worm.mz = worm.hz; sfx.thud(0.6); wormDirt(worm.hx, worm.hz, 16, true); }
  } else if (worm.st === 'burrow') {
    worm.emerge = 0; const dl = Math.hypot(dxp, dzp) || 1, v = 7.5 * sp; worm.hx += dxp / dl * v * dt; worm.hz += dzp / dl * v * dt; worm.hx = clamp(worm.hx, WRM.x0, WRM.x1); worm.hz = clamp(worm.hz, WRM.z0, WRM.z1);
    if (Math.random() < dt * 14) wormDirt(worm.hx, worm.hz, 2, false); camShake = Math.max(camShake, 0.12 + 0.12 * (1 - Math.min(1, dist / 18)));
    if (worm.t > 2.2 / sp) { worm.st = 'warn'; worm.t = 0; worm.tx = player.pos.x; worm.tz = player.pos.z; worm.hx = worm.tx; worm.hz = worm.tz; worm.hx = clamp(worm.hx, WRM.x0, WRM.x1); worm.hz = clamp(worm.hz, WRM.z0, WRM.z1); sfx.roar(false); }
  } else if (worm.st === 'warn') {
    ringHint(); worm.warn.visible = true; worm.warn.position.set(worm.hx, 0.05, worm.hz); const k = worm.t / (0.95 / sp); worm.warn.scale.setScalar((1.3 - k * 0.3) * 0.75); worm.warn.material.opacity = 0.25 + 0.5 * Math.abs(Math.sin(k * 14)); camShake = Math.max(camShake, 0.25 + k * 0.3);
    if (Math.random() < dt * 20) wormDirt(worm.hx, worm.hz, 2, false);
    if (worm.t > 0.95 / sp) { worm.st = 'exposed'; worm.t = 0; worm.warn.visible = false; worm.emerge = 0.15; worm.lean = 0.3; worm.spitT = 1.2; worm.biteCd = 1.2; wormDirt(worm.hx, worm.hz, 40, true); sfx.boom(1.2); camShake = 1.2; flashA = Math.max(flashA, 0.3); flashRGB = '200,160,110';
      if (dist < 2.3 && player.hp > 0) hurtPlayer(36);
      if (b.p2 && dist < 4.4 && dist >= 2.3 && player.hp > 0) hurtPlayer(16); }
  }
  b.pos.set(worm.hx, 0, worm.hz);
}
function poseWorm(dt, t) {
  worm.g.visible = !boss.dormant; if (boss.dormant) return;
  wormPath(worm.hx, worm.hz);
  const open = worm.st === 'exposed' ? 0.6 + 0.25 * Math.sin(worm.phase * 5) : worm.st === 'warn' ? 0.2 : 0.3, hit = boss.hit || 0;
  if (worm.jaws) worm.jaws.forEach(j => { j.rotation.x = -(open + hit * 0.3) * 0.9; });
}

/* =========================================================================
   MANY-ARM  --  a bloated torso with a dozen too-long human arms and a mouth split down the chest.
   Every arm can be shot off; fewer arms means fewer thrown hands and a weaker slam.
   ========================================================================= */
const ma = { g: new THREE.Group(), arms: [], st: 'walk', t: 0, cd: 2.5, raise: 0, strike: 0, phase: 0, sink: 0, thrown: false, struck: false, mouth: 0, ph: 0 };
scene.add(ma.g); ma.g.visible = false;
{
  const skin = makeSkin({ flesh: 0x5a2630, bone: 0xd2c4bd, scale: 7, bias: 0.06, width: 0.06, glow: 1.7, glowColor: 0xff3020, bump: 1.0 }), skin2 = makeSkin({ flesh: 0x3a1a2c, bone: 0xbdaeb2, scale: 6, bias: 0.22, width: 0.08, glow: 1.4, glowColor: 0xff2a16, bump: 1.0 }), sick = makeSkin({ flesh: 0x42203f, bone: 0xc4b6ba, scale: 6, bias: 0.38, width: 0.09, glow: 1.2, glowColor: 0xff2a16, bump: 1.0 });
  const gum = mouthMat, bone = toothMat, eye = new THREE.MeshStandardMaterial({ color: 0xffeeb0, emissive: 0xffd060, emissiveIntensity: 1.6 });
  const M = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
  const body = new THREE.Group(); ma.body = body; ma.g.add(body);
  body.add(M(new THREE.SphereGeometry(1, 28, 20), skin, 0, 1.55, 0, 1.55, 1.5, 1.3));
  body.add(M(new THREE.SphereGeometry(1, 24, 16), sick, 0, 0.85, 0.15, 1.25, 0.85, 1.15));      // sagging belly
  for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; body.add(M(new THREE.SphereGeometry(0.28, 10, 8), skin2, Math.cos(a) * 1.1, 1.0 + (k % 3) * 0.55, Math.sin(a) * 0.9, 1, 0.8, 1)); }   // lumps / tumours
  for (let k = 0; k < 4; k++) { const t = new THREE.Mesh(new THREE.TorusGeometry(1.1 + k * 0.04, 0.035, 6, 28), skin2); t.rotation.x = Math.PI / 2; t.position.y = 0.9 + k * 0.45; t.scale.set(1.2, 1.05, 1); body.add(t); } // stitched ribs
  // split mouth down the chest
  const mouth = new THREE.Group(); mouth.position.set(0, 1.55, 1.1); body.add(mouth); ma.mouth3 = mouth;
  const slit = M(new THREE.SphereGeometry(1, 16, 12), gum, 0, 0, 0, 0.26, 0.95, 0.18); mouth.add(slit); ma.slit = slit;
  for (let k = 0; k < 10; k++) { const y = -0.8 + k * 0.17; for (const sd of [-1, 1]) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2 + (k % 3) * 0.04, 5), bone); t.position.set(sd * 0.2, y, 0.1); t.rotation.z = sd * -Math.PI / 2; mouth.add(t); } }
  const tongue = M(new THREE.CapsuleGeometry(0.07, 0.7, 4, 8), new THREE.MeshStandardMaterial({ color: 0xb03a48, roughness: 0.4 }), 0, -0.3, 0.12); tongue.rotation.x = Math.PI / 2.4; mouth.add(tongue); ma.tongue = tongue;
  // small, sagging head with a vertical jaw and many eyes
  const head = new THREE.Group(); head.position.set(0, 2.85, 0.35); body.add(head); ma.head = head;
  head.add(M(new THREE.SphereGeometry(0.5, 20, 14), skin, 0, 0, 0, 0.9, 1.15, 0.95)); head.add(M(new THREE.SphereGeometry(0.3, 12, 10), sick, 0, -0.5, 0.15, 0.8, 1.6, 0.7));
  for (const [x, y] of [[-0.2, 0.15], [0.2, 0.12], [0, 0.32], [-0.3, -0.1], [0.3, -0.12], [0, -0.05]]) head.add(M(new THREE.SphereGeometry(0.055, 8, 6), eye, x, y, 0.42));
  head.add(M(new THREE.SphereGeometry(1, 10, 8), gum, 0, -0.45, 0.4, 0.09, 0.45, 0.06));
  // stunted legs
  for (const sd of [-1, 1]) { const lg = M(new THREE.CylinderGeometry(0.42, 0.55, 1.0, 12), skin2, sd * 0.7, 0.45, 0.1); body.add(lg); }
  // 12 arms
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2, sh = new THREE.Group(); sh.position.set(Math.sin(a) * 1.15, 1.35 + (i % 3) * 0.42, Math.cos(a) * 0.95); sh.rotation.order = 'YXZ'; sh.rotation.y = a; body.add(sh);
    const L1 = 1.55 + (i % 4) * 0.08, L2 = 1.7 + (i % 3) * 0.1, up = M(new THREE.CylinderGeometry(0.17, 0.27, L1, 10), skin, 0, 0, L1 / 2); up.rotation.x = Math.PI / 2; sh.add(up);
    sh.add(M(new THREE.SphereGeometry(0.3, 10, 8), skin2, 0, 0, 0));
    const el = new THREE.Group(); el.position.z = L1; el.rotation.order = 'YXZ'; sh.add(el); el.add(M(new THREE.SphereGeometry(0.24, 10, 8), sick, 0, 0, 0));
    for (let k = 0; k < 3; k++) { const sp = M(new THREE.ConeGeometry(0.07, 0.42 + k * 0.08, 6), bone, 0, 0, 0); sp.position.set(0, 0.2, -0.05 - k * 0.07); sp.rotation.x = -0.5 - k * 0.2; el.add(sp); }
    for (let k = 0; k < 5; k++) { const rs = M(new THREE.ConeGeometry(0.035, 0.2, 5), bone, 0, 0.0, 0); rs.position.set(0, 0.14 - k * 0.0, 0.2 + k * 0.28); el.add(rs); }
    for (let k = 0; k < 4; k++) { const rs = M(new THREE.ConeGeometry(0.04, 0.22, 5), bone, 0, 0, 0); rs.position.set(0, 0.2, 0.2 + k * 0.32); sh.add(rs); }
    const plate = M(new THREE.SphereGeometry(0.34, 10, 8), sick, 0, 0.08, 0.05, 1.1, 0.8, 1.2); sh.add(plate);
    const fo = M(new THREE.CylinderGeometry(0.09, 0.17, L2, 10), skin, 0, 0, L2 / 2); fo.rotation.x = Math.PI / 2; el.add(fo);
    const hand = new THREE.Group(); hand.position.z = L2; el.add(hand); hand.add(M(new THREE.SphereGeometry(0.2, 10, 8), skin, 0, 0, 0.04, 1.2, 0.6, 1.3));
    if (i % 3 === 0) hand.add(M(new THREE.SphereGeometry(0.05, 8, 6), eye, 0, -0.07, 0.06));  // eye in the palm
    const nf = 5 + (i % 3); for (let k = 0; k < nf; k++) { const fa = (k / (nf - 1) - 0.5) * 1.9, fg = new THREE.Group(); fg.position.set(Math.sin(fa) * 0.17, 0, 0.12); fg.rotation.y = fa * 0.5; fg.rotation.x = 0.2 + (k % 2) * 0.35; hand.add(fg);
      const f1 = M(new THREE.CylinderGeometry(0.025, 0.04, 0.42, 5), skin2, 0, 0, 0.21); f1.rotation.x = Math.PI / 2; fg.add(f1); fg.add(M(new THREE.SphereGeometry(0.05, 6, 5), sick, 0, 0, 0.02)); const f2g = new THREE.Group(); f2g.position.z = 0.42; f2g.rotation.x = 0.7; fg.add(f2g); const f2 = M(new THREE.CylinderGeometry(0.018, 0.026, 0.36, 5), skin2, 0, 0, 0.18); f2.rotation.x = Math.PI / 2; f2g.add(f2); f2g.add(M(new THREE.ConeGeometry(0.028, 0.22, 4), clawMat, 0, 0, 0.45)).rotation.x = Math.PI / 2; }
    ma.arms.push({ sh, el, hand, a, hp: 1, dead: false, base: 0.25 + (i % 3) * 0.12, ph: i * 1.3, thr: 0 });
  }
  const wr = new THREE.Mesh(new THREE.RingGeometry(5.0, 6.0, 48), new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })); wr.rotation.x = -Math.PI / 2; wr.position.y = 0.05; wr.visible = false; scene.add(wr); ma.warn = wr;
}
ma.g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
const fleshM = new THREE.MeshStandardMaterial({ color: 0xc7a596, roughness: 0.6, emissive: 0x401010, emissiveIntensity: 0.5 });
function manyInit() {
  ma.g.visible = true; ma.st = 'walk'; ma.t = 0; ma.cd = 2.2; ma.raise = 0; ma.strike = 0; ma.sink = 0; ma.mouth = 0; ma.arms.forEach(a => { a.hp = Math.round(48 * SM); a.dead = false; a.thr = 0; });
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 2); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = Math.PI;
}
function manyAlive() { return ma.arms.filter(a => !a.dead).length; }
function manyArmHit(i, n) {
  const a = ma.arms[i]; if (!a || a.dead) return; a.hp -= n;
  if (a.hp <= 0) { a.dead = true; const p = a.hand.getWorldPosition(V3()); for (let k = 0; k < 5; k++) spark(p, 0.5 + Math.random() * 0.6, k % 2 ? 0xa01820 : 0xc89080); sfx.voice('brood', 'die', 0.9); camShake = Math.max(camShake, 0.3); toast('ARMS ' + manyAlive() + ' / 12', 900); }
}
function manySpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const g = ma.body, W = (x, y, z) => g.localToWorld(V3(x, y, z));
  out.push({ c: W(0, 1.55, 0), r: 1.2, dmg: 8, head: false }); out.push({ c: W(0, 0.9, 0.2), r: 0.95, dmg: 7, head: false });
  out.push({ c: W(0, 1.55, 1.15), r: 0.5, dmg: 30, head: true }); out.push({ c: W(0, 2.85, 0.35), r: 0.55, dmg: 26, head: true });
  ma.arms.forEach((a, i) => { if (a.dead) return; out.push({ c: a.el.getWorldPosition(V3()), r: 0.3, dmg: 5, head: false, arm: i }); out.push({ c: a.hand.getWorldPosition(V3()), r: 0.3, dmg: 6, head: false, arm: i }); });
  return out;
}
function manyThrow() {
  const al = ma.arms.filter(a => !a.dead), n = Math.min(al.length, 1 + Math.ceil(al.length / 3) + (boss.p2 ? 1 : 0));
  for (let k = 0; k < n; k++) {
    const a = al[(Math.random() * al.length) | 0], pos = a.hand.getWorldPosition(V3()), m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), fleshM); m.position.copy(pos);
    const dir = V3(player.pos.x - pos.x + (Math.random() - 0.5) * 1.4, 1.1 - pos.y, player.pos.z - pos.z + (Math.random() - 0.5) * 1.4).normalize(); scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(12), life: 2.6, dmg: 13, col: 0xc84030 }); a.thr = 0.4;
  }
  sfx.spit(0.8);
}
function updateMany(dt) {
  const b = boss; if (b.dormant) return;
  ma.phase += dt; b.hit = Math.max(0, (b.hit || 0) - dt * 6); ma.strike = Math.max(0, ma.strike - dt); ma.arms.forEach(a => { a.thr = Math.max(0, a.thr - dt); });
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); ma.sink = b.deathT; ma.warn.visible = false; ma.raise = lerp(ma.raise, 0, 1 - Math.exp(-dt * 3));
    if (b.deathT < 0.95) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.1 + Math.random() * 0.1; const p = V3(b.pos.x + (Math.random() - 0.5) * 2.5, 0.4 + Math.random() * 2.4, b.pos.z + (Math.random() - 0.5) * 2.5); spark(p, 1.2 + Math.random() * 1.4, Math.random() < 0.5 ? 0xa01820 : 0xff8a30); if (Math.random() < 0.4) { sfx.boom(0.7); camShake = Math.max(camShake, 0.5); } } }
    if (!b.thud && b.deathT > 0.7) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; bigBlast(V3(b.pos.x, 1.2, b.pos.z)); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(1.4); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz), enr = b.hp < b.max * 0.5;
  if (enr && !b.p2 && cineT <= 0) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,40,20'; toast('MANY-ARM // ENRAGED', 2200); }
  b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 2.2));
  if (cineT > 0) { ma.raise = (cineT > 0.7 && cineT < 3.3) ? 1 : 0; return; }
  if (player.hp <= 0) return;
  const los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z), alive = manyAlive(), k = alive / 12;
  ma.raise = lerp(ma.raise, (ma.st === 'slam' && ma.t < 1.0) || (ma.st === 'throw' && ma.t < 0.7) ? 1 : 0, 1 - Math.exp(-dt * 6)); ma.mouth = lerp(ma.mouth, (ma.st === 'bite' || enr) ? 1 : 0.2, 1 - Math.exp(-dt * 5));
  if (ma.st === 'walk') {
    if ((dist > 4.2 || !los) && !ma.walkStop) { const sp = enr ? 4.4 : 3.1; steerDir(b.pos, _sd); b.pos.x += _sd.x * sp * dt; b.pos.z += _sd.z * sp * dt; b.moving = true; } else b.moving = false;
    resolve(b.pos, 0.9); ma.cd -= dt;
    if (ma.cd <= 0 && los) { const r = Math.random(); ma.st = (enr && dist < 4.5 && r < 0.45) ? 'bite' : dist < 7.5 && r < 0.75 ? 'slam' : 'throw'; ma.t = 0; ma.struck = false; ma.thrown = false; if (ma.st === 'slam') { sfx.charge(); } if (ma.st === 'bite') sfx.roar(false); }
  } else if (ma.st === 'slam') {
    ringHint(); ma.t += dt; ma.warn.visible = ma.t < 1.0; ma.warn.position.set(b.pos.x, 0.05, b.pos.z); ma.warn.material.opacity = 0.2 + 0.5 * Math.abs(Math.sin(ma.t * 12)); ma.warn.scale.setScalar(1.15 - ma.t * 0.15);
    if (ma.t >= 1.0 && !ma.struck) { ma.struck = true; ma.strike = 0.3; ma.warn.visible = false; camShake = 1.1; sfx.boom(1.0); wormDirt(b.pos.x, b.pos.z, 30, true); const pd = Math.hypot(player.pos.x - b.pos.x, player.pos.z - b.pos.z); if (pd < 6.0 && player.hp > 0) hurtPlayer(Math.round(10 + 22 * k)); flashA = Math.max(flashA, 0.25); flashRGB = '200,150,110'; }
    if (ma.t > 1.9) { ma.st = 'walk'; ma.cd = (enr ? 0.8 : 1.3) + Math.random() * 0.6; }
  } else if (ma.st === 'throw') {
    ma.t += dt; if (ma.t >= 0.75 && !ma.thrown) { ma.thrown = true; manyThrow(); if (enr) setTimeout(() => { if (!boss.dead && state === 'play') manyThrow(); }, 450); }
    if (ma.t > 1.5) { ma.st = 'walk'; ma.cd = (enr ? 0.7 : 1.1) + Math.random() * 0.6; }
  } else if (ma.st === 'bite') {
    ma.t += dt; if (ma.t >= 0.55 && !ma.struck) { ma.struck = true; camShake = 0.9; sfx.bite(1.5); const pd = Math.hypot(player.pos.x - b.pos.x, player.pos.z - b.pos.z); if (pd < 6.0 && player.hp > 0) { hurtPlayer(34); } }
    if (ma.t > 1.2) { ma.st = 'walk'; ma.cd = 1.0; }
  }
}
function poseMany(dt, t) {
  ma.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss; ma.g.position.set(b.pos.x, -ma.sink * 2.4, b.pos.z); ma.g.rotation.y = b.yaw; const p = ma.phase, wb = b.moving ? Math.sin(p * 4) * 0.05 : 0;
  ma.body.position.y = Math.abs(wb) + Math.sin(p * 1.5) * 0.03; ma.body.rotation.z = wb; ma.body.scale.set(1 + Math.sin(p * 2.1) * 0.012, 1 + Math.sin(p * 1.7) * 0.015, 1);
  ma.head.rotation.z = Math.sin(p * 0.9) * 0.18; ma.head.rotation.x = 0.2 + Math.sin(p * 1.3) * 0.06;
  ma.slit.scale.x = 0.2 + ma.mouth * 0.38; ma.tongue.position.z = 0.12 + ma.mouth * 0.25 + Math.sin(p * 6) * 0.03;
  ma.arms.forEach((a, i) => {
    let pitch, bend, spread = 0;
    if (a.dead || b.dead) { pitch = 1.5 + Math.sin(p * 1.4 + i) * 0.05; bend = 0.55; }
    else if (ma.strike > 0) { pitch = 1.75; bend = 0.15; }
    else { const sw = Math.sin(p * 1.7 + a.ph); pitch = lerp(a.base + 0.2 * sw, -1.35 + 0.1 * sw, ma.raise); bend = lerp(1.15 + 0.35 * Math.sin(p * 2.3 + a.ph), 0.25, ma.raise); spread = Math.sin(p * 1.1 + a.ph) * 0.12; }
    if (a.thr > 0) { pitch = -0.2; bend = 0.05; }
    a.sh.rotation.x = pitch; a.sh.rotation.y = a.a + spread; a.el.rotation.x = bend; a.hand.rotation.z = Math.sin(p * 3 + i) * 0.4;
  });
}

/* =========================================================================
   WIDOW  --  a spider the size of a room with a woman's face.  She hums a lullaby, spits web that slows you, stabs the floor where you stand,
   and (enraged) pounces.  Legs are long, so the arena is hers.
   ========================================================================= */
const wd = { g: new THREE.Group(), legs: [], st: 'walk', t: 0, cd: 2.5, phase: 0, sink: 0, stabT: 0, mouthO: 0, struck: false, shot: false, tx: 0, tz: 0, crouch: 0, leapV: V3(), leapHit: false };
scene.add(wd.g); wd.g.visible = false;
let webT = 0;   // seconds left of being webbed (movement slowed)
{
  const skin = makeSkin({ flesh: 0x14090f, bone: 0x7a6a74, scale: 8, bias: 0.12, width: 0.05, glow: 0.9, glowColor: 0xff2a40, bump: 1.0 });
  const legM = makeSkin({ flesh: 0x1c0d14, bone: 0x9a8a92, scale: 5, bias: 0.3, width: 0.07, glow: 0.4, glowColor: 0xff2a40, bump: 1.0 });
  const pale = paleSkin(0x4a373b, 0x8e8084), hairM = new THREE.MeshStandardMaterial({ color: 0x07050a, roughness: 0.4 });
  const eyeM = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff2030, emissiveIntensity: 2.6 }), redM = new THREE.MeshStandardMaterial({ color: 0x300004, emissive: 0xff1020, emissiveIntensity: 2.2 });
  const M = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
  const body = new THREE.Group(); wd.body = body; wd.g.add(body);
  wd.abd = M(new THREE.SphereGeometry(1, 28, 20), skin, 0, 1.9, -1.9, 1.5, 1.35, 2.0); body.add(wd.abd);
  body.add(M(new THREE.SphereGeometry(0.3, 12, 8), redM, 0, 3.12, -1.5, 1.0, 0.35, 1.7));            // the red mark on her back
  for (let k = 0; k < 6; k++) body.add(M(new THREE.SphereGeometry(0.22, 8, 6), skin, (k % 2 ? 1 : -1) * 1.1, 1.5 + (k >> 1) * 0.45, -1.2 - (k >> 1) * 0.6, 1, 0.8, 1));
  body.add(M(new THREE.SphereGeometry(1, 24, 16), skin, 0, 1.7, -0.1, 1.0, 0.8, 1.1));               // thorax
  const head = new THREE.Group(); head.position.set(0, 1.95, 1.05); body.add(head); wd.head = head;
  const face = blob(0.42, 0.56, 0.42, pale, { amp: 0.03, ws: 24, hs: 18 }); head.add(face);
  for (const s of [-1, 1]) { head.add(M(new THREE.SphereGeometry(0.075, 10, 8), eyeM, s * 0.17, 0.1, 0.37)); head.add(M(new THREE.SphereGeometry(0.035, 8, 6), eyeM, s * 0.08, 0.3, 0.33)); head.add(M(new THREE.SphereGeometry(0.035, 8, 6), eyeM, s * 0.23, 0.24, 0.29)); }
  wd.slit = M(new THREE.SphereGeometry(1, 12, 8), mouthMat, 0, -0.23, 0.39, 0.15, 0.05, 0.05); head.add(wd.slit);
  for (const s of [-1, 1]) { const f = cone(0.045, 0.4, toothMat, 6); f.position.set(s * 0.11, -0.2, 0.4); f.rotation.x = Math.PI; head.add(f); }
  head.add(taperTube([V3(0, -0.2, -0.5), V3(0, -0.1, -0.2), V3(0, 0, 0.1)], 0.3, 0.22, pale, { seg: 8, rad: 10 }));
  for (let i = 0; i < 9; i++) { const x = (i - 4) * 0.075; head.add(taperTube([V3(x, 0.52, 0.1), V3(x * 1.8, 0.4, -0.4), V3(x * 2.4, -0.4, -0.7), V3(x * 2.8, -1.5 - (i % 3) * 0.3, -0.6)], 0.03, 0.012, hairM, { seg: 14, rad: 5 })); }
  const limb = (len, r0, r1) => taperTube([V3(0, 0, 0), V3(0, 0, len * 0.5), V3(0, 0, len)], r0, r1, legM, { seg: 10, rad: 8 });
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    const sh = new THREE.Group(); sh.position.set(s * 0.6, 1.75, 0.6 - k * 0.55); sh.rotation.order = 'YXZ'; body.add(sh);
    sh.add(M(new THREE.SphereGeometry(0.22, 8, 6), legM, 0, 0, 0)); sh.add(limb(2.1, 0.17, 0.11));
    const el = new THREE.Group(); el.position.z = 2.1; sh.add(el); el.add(M(new THREE.SphereGeometry(0.2, 8, 6), legM, 0, 0, 0)); el.add(limb(2.0, 0.11, 0.06)); const tp = new THREE.Group(); tp.position.z = 2.0; el.add(tp); tp.add(M(new THREE.SphereGeometry(0.1, 8, 6), legM, 0, 0, 0)); tp.add(limb(1.3, 0.06, 0.02));
    wd.legs.push({ sh, el, tp, s, k, az: s * (Math.PI / 2 + (k - 1.5) * 0.5), ph: (k % 2 + (s > 0 ? 0 : 1)) * Math.PI });
  }
  const wr = new THREE.Mesh(new THREE.CircleGeometry(2.3, 40), new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })); wr.rotation.x = -Math.PI / 2; wr.position.y = 0.05; wr.visible = false; scene.add(wr); wd.warn = wr;
}
wd.g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
const webM = new THREE.MeshStandardMaterial({ color: 0xd8d8ee, emissive: 0xb8b8ff, emissiveIntensity: 1.8, roughness: 0.4 });
function widowInit() {
  wd.g.visible = true; wd.st = 'walk'; wd.t = 0; wd.cd = 2.4; wd.sink = 1; wd.stabT = 0; wd.mouthO = 0; wd.crouch = 0; wd.warn.visible = false; webT = 0;
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 2); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = Math.PI;
}
function widowSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const W = o => o.getWorldPosition(V3());
  out.push({ c: W(wd.head), r: 0.55, dmg: 34, head: true }); out.push({ c: W(wd.abd), r: 1.5, dmg: 7, head: false }); out.push({ c: wd.body.localToWorld(V3(0, 1.7, -0.1)), r: 1.0, dmg: 9, head: false });
  wd.legs.forEach(l => out.push({ c: W(l.el), r: 0.38, dmg: 4, head: false }));
  return out;
}
function widowWeb() {
  const h = wd.head.getWorldPosition(V3()), n = boss.p2 ? 5 : 3;
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), webM); m.position.copy(h);
    const dir = V3(player.pos.x - h.x, 1.0 - h.y, player.pos.z - h.z).normalize(), a = (k - (n - 1) / 2) * 0.2, c = Math.cos(a), s2 = Math.sin(a), dx = dir.x * c - dir.z * s2, dz = dir.x * s2 + dir.z * c; dir.x = dx; dir.z = dz; dir.normalize();
    scene.add(m); projectiles.push({ m, v: dir.multiplyScalar(11), life: 2.8, dmg: 6, col: 0xd8d8ff, web: true });
  }
  sfx.spit(0.9); toast('WEBBED PROJECTILES // DON\'T GET STUCK', 1400);
}
function updateWidow(dt) {
  const b = boss; if (b.dormant) return;
  wd.phase += dt; b.hit = Math.max(0, (b.hit || 0) - dt * 6); wd.stabT = Math.max(0, wd.stabT - dt);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.2); wd.sink = b.deathT; wd.warn.visible = false; b.moving = false;
    if (b.deathT < 0.95) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.1 + Math.random() * 0.1; const p = V3(b.pos.x + (Math.random() - 0.5) * 3, 0.4 + Math.random() * 2.6, b.pos.z + (Math.random() - 0.5) * 3); spark(p, 1.2 + Math.random() * 1.4, Math.random() < 0.5 ? 0xe0e0ff : 0xff3a4a); if (Math.random() < 0.4) sfx.boom(0.6); } }
    if (!b.thud && b.deathT > 0.7) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; bigBlast(V3(b.pos.x, 1.2, b.pos.z)); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(1.4); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz), enr = b.hp < b.max * 0.5;
  if (enr && !b.p2 && cineT <= 0) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,40,20'; toast('WIDOW // ENRAGED', 2200); }
  if (wd.st !== 'leap') b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 2.4));
  if (cineT > 0) { wd.sink = Math.max(0, 1 - cineT / 2.4); wd.mouthO = 0.3; b.moving = false; return; }
  wd.sink = 0; if (player.hp <= 0) { b.moving = false; return; }
  const los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  wd.mouthO = lerp(wd.mouthO, (wd.st === 'web' || enr) ? 1 : 0.25, 1 - Math.exp(-dt * 5));
  if (wd.st === 'walk') {
    if (dist > 5.5 || !los) { const sp = enr ? 4.3 : 3.0; steerDir(b.pos, _sd); b.pos.x += _sd.x * sp * dt; b.pos.z += _sd.z * sp * dt; b.moving = true; } else b.moving = false;
    resolve(b.pos, 1.3); wd.cd -= dt;
    if (wd.cd <= 0 && los) {
      const r = Math.random(); wd.t = 0; wd.struck = false; wd.shot = false; wd.leapHit = false;
      if (enr && dist > 6 && r < 0.3) { wd.st = 'leap'; sfx.charge(); }
      else if (dist < 7 && r < 0.55) { wd.st = 'stab'; wd.tx = player.pos.x; wd.tz = player.pos.z; sfx.charge(); }
      else wd.st = 'web';
    }
  } else if (wd.st === 'stab') {
    ringHint(); b.moving = false; wd.t += dt; wd.warn.visible = wd.t < 1.0; wd.warn.position.set(wd.tx, 0.05, wd.tz); wd.warn.material.opacity = 0.2 + 0.5 * Math.abs(Math.sin(wd.t * 12));
    if (wd.t >= 1.0 && !wd.struck) { wd.struck = true; wd.stabT = 0.4; wd.warn.visible = false; camShake = 1; sfx.boom(0.9); wormDirt(wd.tx, wd.tz, 26, true); if (Math.hypot(player.pos.x - wd.tx, player.pos.z - wd.tz) < 2.3 && player.hp > 0) hurtPlayer(32, wd.tx, wd.tz); }
    if (wd.t > 1.8) { wd.st = 'walk'; wd.cd = (enr ? 0.8 : 1.4) + Math.random() * 0.6; }
  } else if (wd.st === 'web') {
    b.moving = false; wd.t += dt; if (wd.t >= 0.6 && !wd.shot) { wd.shot = true; widowWeb(); if (enr) setTimeout(() => { if (!boss.dead && state === 'play') widowWeb(); }, 500); }
    if (wd.t > 1.5) { wd.st = 'walk'; wd.cd = (enr ? 0.8 : 1.3) + Math.random() * 0.6; }
  } else if (wd.st === 'leap') {
    wd.t += dt; b.moving = false;
    if (wd.t < 0.8) { wd.crouch = Math.min(1, wd.t / 0.5); b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 6)); wd.leapV.set(dx, 0, dz).normalize().multiplyScalar(15); }
    else if (wd.t < 1.4) { wd.crouch = 0; b.pos.x += wd.leapV.x * dt; b.pos.z += wd.leapV.z * dt; if (resolve(b.pos, 1.3)) wd.t = 1.4; b.moving = true; if (!wd.leapHit && dist < 2.4 && player.hp > 0) { wd.leapHit = true; hurtPlayer(30, b.pos.x, b.pos.z); camShake = 1; } }
    else { wd.crouch = 0; wd.st = 'walk'; wd.cd = 1.4; camShake = Math.max(camShake, 0.5); sfx.thud(); }
  }
}
function poseWidow(dt, t) {
  wd.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss, p = wd.phase, mv = b.moving ? 1 : 0; wd.g.position.set(b.pos.x, -wd.sink * 3.2, b.pos.z); wd.g.rotation.y = b.yaw;
  wd.body.position.y = -wd.crouch * 0.7 + Math.sin(p * 1.4) * 0.04; wd.abd.scale.set(1.5 + Math.sin(p * 1.9) * 0.02, 1.35 + Math.sin(p * 1.5) * 0.03, 2.0); wd.abd.rotation.x = Math.sin(p * 0.8) * 0.05;
  wd.head.rotation.z = Math.sin(p * 0.9) * 0.22; wd.head.rotation.x = 0.1 + Math.sin(p * 1.3) * 0.07; wd.slit.scale.y = 0.05 + wd.mouthO * 0.12; wd.slit.scale.x = 0.15 + wd.mouthO * 0.05;
  wd.legs.forEach(l => {
    let pitch = -0.8, bend = 2.0 + Math.sin(p * 1.2 + l.ph) * 0.05, az = l.az;
    const lift = mv * Math.max(0, Math.sin(p * 4.5 + l.ph)); pitch -= lift * 0.38; bend -= lift * 0.55;
    if (wd.crouch > 0) { pitch += 0.35 * wd.crouch; bend += 0.3 * wd.crouch; }
    if (b.dead) { pitch = -1.25 + b.deathT * 0.3; bend = 2.55; }
    else if (l.k === 0 && wd.st === 'stab') { if (wd.stabT > 0) { pitch = 0.1; bend = 0.35; } else { pitch = -1.8; bend = 0.8; } }
    l.sh.rotation.y = az; l.sh.rotation.x = pitch; l.el.rotation.x = bend; l.tp.rotation.x = Math.max(-0.3, Math.min(1.5, 1.45 - (pitch + bend))) + (b.dead ? 0.2 : 0) + Math.max(0, Math.sin(p * 4.5 + l.ph)) * mv * 0.5;   // the foot tip stays pointed at the floor, curls as the leg lifts
  });
}

/* =========================================================================
   CHOIR  --  a pillar of fused heads that are all mouth.  It sings orbs in a spiral and, after a long breath in, screams: the shockwave
   is stopped by anything solid between you and it, so you fight it from cover.
   ========================================================================= */
const ch = { g: new THREE.Group(), heads: [], col: null, crown: null, st: 'drift', t: 0, cd: 2.5, phase: 0, sink: 0, mouthO: 0, fired: 0, spin: 0, shot: false, hit: 0 };
scene.add(ch.g); ch.g.visible = false;
{
  const skin = makeSkin({ flesh: 0x1a0c10, bone: 0x8a7a80, scale: 7, bias: 0.15, width: 0.05, glow: 0.8, glowColor: 0xff3050, bump: 1.0 });
  const pale = paleSkin(0x5a4246, 0x9a8c90);
  const M = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
  ch.col = new THREE.Group(); ch.col.scale.set(0.85, 0.42, 0.85); ch.g.add(ch.col);   // the ceiling is only 3.3 high, so the pillar is squat
  ch.col.add(taperTube([V3(0, 0, 0), V3(0.3, 2.5, 0.2), V3(-0.2, 5, -0.1), V3(0, 7.2, 0)], 1.25, 0.6, skin, { seg: 20, rad: 14 }));
  ch.col.add(M(new THREE.SphereGeometry(1.7, 20, 14), skin, 0, 0.5, 0, 1, 0.7, 1));
  const N = 15;
  for (let i = 0; i < N; i++) {
    const y = 0.9 + i * 0.42, a = i * 0.95, r = 1.0 - i * 0.025, sc = 0.62 - i * 0.012;
    const h = new THREE.Group(); h.position.set(Math.sin(a) * r, y, Math.cos(a) * r); h.rotation.y = a; ch.col.add(h);
    h.add(blob(0.42 * sc / 0.5, 0.52 * sc / 0.5, 0.4 * sc / 0.5, pale, { amp: 0.03, ws: 18, hs: 14 }));
    const mo = M(new THREE.SphereGeometry(1, 14, 10), mouthMat, 0, -0.12 * sc, 0.36 * sc * 1.2, 0.2 * sc / 0.5, 0.12 * sc / 0.5, 0.1); h.add(mo);
    for (let k = 0; k < 6; k++) { const t = cone(0.03, 0.14, toothMat, 5); const tt = k / 5 - 0.5; t.position.set(tt * 0.34 * sc / 0.5, -0.04 * sc - (k % 2 ? 0.2 : 0), 0.42 * sc / 0.5 * 0.9); t.rotation.x = (k % 2 ? 1 : -1) * Math.PI / 2 * 0.0 + (k % 2 ? 0 : Math.PI); h.add(t); }
    for (const s of [-1, 1]) h.add(M(new THREE.SphereGeometry(0.03, 6, 5), mouthMat, s * 0.14 * sc / 0.5, 0.16 * sc / 0.5, 0.36 * sc / 0.5));
    ch.heads.push({ g: h, mo, sc, ph: i * 0.7, base: new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r), a });
  }
  const cr = new THREE.Group(); cr.position.set(0, 7.5, 0); ch.col.add(cr); ch.crown = cr;
  cr.add(blob(0.95, 0.85, 0.95, pale, { amp: 0.04, ws: 24, hs: 18 }));
  ch.cmouth = M(new THREE.SphereGeometry(1, 16, 12), mouthMat, 0, 0.0, 0.55, 0.5, 0.4, 0.4); cr.add(ch.cmouth);
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, t = cone(0.07, 0.4, toothMat, 6); t.position.set(Math.sin(a) * 0.46, Math.cos(a) * 0.38, 0.6); t.rotation.x = Math.PI / 2; t.lookAt(cr.position.x + t.position.x * 0, cr.position.y, cr.position.z + 3); cr.add(t); }
  for (const s of [-1, 1]) cr.add(M(new THREE.SphereGeometry(0.06, 8, 6), mouthMat, s * 0.42, 0.42, 0.7));
  const wr = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.6, 48), new THREE.MeshBasicMaterial({ color: 0xffd0d0, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })); wr.rotation.x = -Math.PI / 2; wr.position.y = 0.1; wr.visible = false; scene.add(wr); ch.warn = wr;
}
ch.g.traverse(o => { if (o.isMesh && !o.geometry.attributes.aSeed) seedGeo(o.geometry); });
const orbM = new THREE.MeshStandardMaterial({ color: 0xffe0e0, emissive: 0xff3050, emissiveIntensity: 2.2, roughness: 0.4 });
function choirInit() {
  ch.g.visible = true; ch.st = 'drift'; ch.t = 0; ch.cd = 2.6; ch.sink = 1; ch.mouthO = 0; ch.warn.visible = false;
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 2); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = Math.PI;
}
function choirSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const W = o => o.getWorldPosition(V3());
  out.push({ c: W(ch.crown), r: 0.75, dmg: 30, head: true });
  ch.heads.forEach((h, i) => out.push({ c: W(h.g), r: 0.34, dmg: i > 9 ? 22 : 14, head: true }));
  out.push({ c: ch.col.localToWorld(V3(0, 1.0, 0)), r: 1.3, dmg: 6, head: false }); out.push({ c: ch.col.localToWorld(V3(0, 4.0, 0)), r: 0.9, dmg: 6, head: false });
  return out;
}
function choirOrb(a, sp, y) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), orbM), h = ch.crown.getWorldPosition(V3()); m.position.set(h.x, y, h.z); scene.add(m);
  projectiles.push({ m, v: V3(Math.sin(a) * sp, 0, Math.cos(a) * sp), life: 3.6, dmg: 9, col: 0xff4060 });
}
function updateChoir(dt) {
  const b = boss; if (b.dormant) return;
  ch.phase += dt; ch.hit = Math.max(0, ch.hit - dt * 6);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 4.4); ch.sink = b.deathT; ch.warn.visible = false; b.moving = false;
    if (b.deathT < 0.95) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.1 + Math.random() * 0.1; const p = V3(b.pos.x + (Math.random() - 0.5) * 2.5, 0.5 + Math.random() * 6, b.pos.z + (Math.random() - 0.5) * 2.5); spark(p, 1.0 + Math.random() * 1.3, Math.random() < 0.5 ? 0xffe0e0 : 0xff3a4a); if (Math.random() < 0.4) sfx.boom(0.6); } }
    if (!b.thud && b.deathT > 0.7) { b.thud = true; sfx.thud(); camShake = 1; flashA = 0.9; flashRGB = '255,255,255'; bigBlast(V3(b.pos.x, 1.2, b.pos.z)); }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 1; flashRGB = '255,240,220'; sfx.boom(1.4); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz), enr = b.hp < b.max * 0.5;
  if (enr && !b.p2 && cineT <= 0) { b.p2 = true; sfx.roar(true); camShake = 1; flashA = 0.6; flashRGB = '255,40,60'; toast('CHOIR // ALL VOICES AT ONCE', 2200); }
  b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 1.4));
  if (cineT > 0) { ch.sink = Math.max(0, 1 - cineT / 2.4); ch.mouthO = 0.4; b.moving = false; return; }
  ch.sink = 0; if (player.hp <= 0) { b.moving = false; return; }
  const los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  ch.mouthO = lerp(ch.mouthO, (ch.st === 'scream' || ch.st === 'sing') ? 1 : 0.3, 1 - Math.exp(-dt * 5));
  if (ch.st === 'drift') {
    if (dist > 8 || !los) { const sp = enr ? 2.6 : 1.8; steerDir(b.pos, _sd); b.pos.x += _sd.x * sp * dt; b.pos.z += _sd.z * sp * dt; b.moving = true; } else b.moving = false;
    resolve(b.pos, 1.5); ch.cd -= dt;
    if (ch.cd <= 0 && los) { ch.t = 0; ch.fired = 0; ch.shot = false; if (dist > 5 && Math.random() < (enr ? 0.5 : 0.35)) { ch.st = 'scream'; sfx.charge(); toast('IT BREATHES IN // TAKE COVER', 1600); } else ch.st = 'sing'; }
  } else if (ch.st === 'sing') {
    b.moving = false; ch.t += dt; ch.spin += dt * 2.2;
    const every = enr ? 0.14 : 0.2;
    while (ch.t > 0.4 + ch.fired * every && ch.fired < (enr ? 16 : 10)) { const a = ch.fired * 0.8 + ch.spin; choirOrb(a, 8.5, 1.3); if (enr) choirOrb(a + Math.PI, 8.5, 1.3); ch.fired++; sfx.spit(0.6); }
    if (ch.t > 0.4 + (enr ? 16 : 10) * every + 0.5) { ch.st = 'drift'; ch.cd = (enr ? 0.9 : 1.6) + Math.random() * 0.8; }
  } else if (ch.st === 'scream') {
    b.moving = false; ch.t += dt; ringHint();
    ch.warn.visible = ch.t < 1.7; const k = Math.min(1, ch.t / 1.7); ch.warn.position.set(b.pos.x, 0.1, b.pos.z); ch.warn.scale.setScalar(1 + (1 - k) * 14); ch.warn.material.opacity = 0.15 + 0.5 * k;
    camShake = Math.max(camShake, 0.15 + k * 0.35);
    if (ch.t >= 1.7 && !ch.shot) {
      ch.shot = true; ch.warn.visible = false; camShake = 1; flashA = 0.5; flashRGB = '255,255,255'; sfx.roar(true); sfx.boom(1.0);
      if (los && dist < 26 && player.hp > 0) { hurtPlayer(enr ? 30 : 24, b.pos.x, b.pos.z); toast('SCREAM', 700); } else toast('COVER HELD', 900);
    }
    if (ch.t > 2.5) { ch.st = 'drift'; ch.cd = (enr ? 1.0 : 1.8) + Math.random() * 0.8; }
  }
}
function poseChoir(dt, t) {
  ch.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss, p = ch.phase; ch.g.position.set(b.pos.x, -ch.sink * 4.5, b.pos.z); ch.g.rotation.y = b.yaw;
  ch.col.rotation.y = Math.sin(p * 0.5) * 0.25; ch.col.rotation.z = Math.sin(p * 0.7) * 0.03; ch.col.position.y = Math.sin(p * 1.3) * 0.08;
  ch.heads.forEach(h => { const o = ch.mouthO; h.mo.scale.y = 0.12 * h.sc / 0.5 * (0.6 + o * 2.6 + Math.sin(p * 4 + h.ph) * 0.4 * o); h.mo.scale.x = 0.2 * h.sc / 0.5 * (1 + o * 0.4); h.g.rotation.x = Math.sin(p * 1.1 + h.ph) * 0.12 - o * 0.15; });
  ch.cmouth.scale.set(0.5 + ch.mouthO * 0.15, 0.4 + ch.mouthO * 0.75, 0.4); ch.crown.rotation.z = Math.sin(p * 0.8) * 0.08;
}

/* =========================================================================
   WARDEN: stage 15 boss.  Human-sized, armed like the player (rifle, shotgun, plasma), and clever:
   it strafes, dodges when hit, picks its weapon by range, and once, when its health falls to half, it runs and hides to heal (only while out of sight).
   Once it has recovered it comes back for you.
   ========================================================================= */
const wr = { g: new THREE.Group(), st: 'fight', t: 0, cd: 1.2, ph: 0, side: 1, sideT: 1, wpn: 'rifle', burst: 0, burstT: 0, retreats: 0, dodge: 0, dodgeDir: 1, spd: 0, aim: 0, kick: 0, sink: 0, fleeT: 0, tgt: null, field: new Int16Array(MW * MH), legs: [], arms: [], tails: [], guns: {}, hit: 0, healT: 0, shotT: 0 };
{
  const skin = makeSkin({ flesh: 0x6a4a68, bone: 0xe8dce6, scale: 5.5, bias: 0.04, width: 0.045, glow: 0.5, glowColor: 0xff2030, rough: 0.5 });
  skin.emissive = new THREE.Color(0x3a2440); skin.emissiveIntensity = 0.8;                                   // self-lit, like BRUTE
  const dk = makeSkin({ flesh: 0x2c1a30, bone: 0x8a6a7a, scale: 5, bias: 0.05, width: 0.05, glow: 0.4, rough: 0.55 });
  const red = makeSkin({ flesh: 0x8a0f22, bone: 0xe07a88, scale: 8, bias: 0.05, width: 0.05, glow: 1.4, glowColor: 0xff3040 });
  const maw = new THREE.MeshStandardMaterial({ color: 0x180005, emissive: 0x8a0a14, emissiveIntensity: 1.2, roughness: 0.6 });
  const g = wr.g; wr.mats = { skin, dk, red, maw };
  const hips = new THREE.Group(); g.add(hips); wr.hips = hips;
  const pelvis = blob(0.26, 0.2, 0.22, dk, { amp: 0.09 }); pelvis.position.set(0, -0.02, -0.02); hips.add(pelvis); wr.pelvis = pelvis;
  const torso = new THREE.Group(); torso.rotation.order = 'YXZ'; hips.add(torso); wr.torso = torso;
  const chest = blob(0.3, 0.4, 0.22, skin, { amp: 0.08, freq: 1.8 }); chest.position.set(0, 0.48, 0); torso.add(chest); wr.chest = chest;
  const waist = taperTube([V3(0, 0.0, 0), V3(0, 0.12, 0.0), V3(0, 0.3, 0.0)], 0.15, 0.2, dk); torso.add(waist);
  const hollow = blob(0.2, 0.3, 0.1, dk, { amp: 0.05 }); hollow.position.set(0, 0.5, 0.17); torso.add(hollow);                 // torn open chest
  for (let i = 0; i < 6; i++) { const y = 0.3 + i * 0.09, w = 0.27 - i * 0.012; torso.add(taperTube([V3(-w, y, 0.02), V3(-w * 0.8, y + 0.02, 0.17), V3(0, y + 0.035, 0.24), V3(w * 0.8, y + 0.02, 0.17), V3(w, y, 0.02)], 0.017, 0.017, boneMat, { seg: 22, rad: 6 })); }   // ribs standing out of the flesh
  const sp = taperTube([V3(0, 0.05, -0.22), V3(0, 0.45, -0.28), V3(0, 0.85, -0.22), V3(0, 1.0, -0.1)], 0.04, 0.03, boneMat); torso.add(sp);
  for (let i = 0; i < 7; i++) { const c = cone(0.03 - i * 0.002, 0.16, boneMat); c.position.set(0, 0.12 + i * 0.12, -0.28 + Math.sin(i * 0.5) * -0.02); c.rotation.x = -1.2; torso.add(c); }
  for (let i = 0; i < 16; i++) { const a2 = (i * 2.39) % 6.28, y = 0.12 + (i % 8) * 0.095; eyeSpot(torso, V3(Math.sin(a2) * 0.28, y, Math.cos(a2) * 0.19), 0.017 + (i % 3) * 0.007, V3(Math.sin(a2), 0.1, Math.cos(a2)), i % 2 ? glowA : glowB); }   // red eye-orbs all over the body
  const SH = [V3(0.36, 0.9, 0.0), V3(-0.36, 0.9, 0.0)]; wr.shoulders = SH;
  SH.forEach((p, i) => { const s2 = i ? -1 : 1; const pad = blob(0.16, 0.13, 0.15, skin, { amp: 0.14, freq: 2.6 }); pad.position.copy(p); torso.add(pad);
    for (let k = 0; k < 3; k++) torso.add(claw(V3(p.x + s2 * 0.06, p.y + 0.06, p.z - 0.02 - k * 0.05), V3(s2 * (0.5 + k * 0.2), 0.9, -0.3 - k * 0.3), 0.3 + k * 0.1, 0.03, V3(0, 0, -1), boneMat)); });
  const head = new THREE.Group(); head.rotation.order = 'YXZ'; head.position.set(0, 1.0, 0.03); torso.add(head); wr.head = head;
  torso.add(taperTube([V3(0, 0.84, 0), V3(0, 0.96, 0.03), V3(0, 1.04, 0.05)], 0.09, 0.07, skin));                                       // neck
  const skull = blob(0.17, 0.2, 0.22, skin, { amp: 0.09 }); skull.position.set(0, 0.12, 0); head.add(skull); wr.skull = skull;
  const snout = blob(0.12, 0.09, 0.17, skin, { amp: 0.07 }); snout.position.set(0, 0.04, 0.2); head.add(snout);
  const jaw = new THREE.Group(); jaw.position.set(0, 0.0, 0.08); head.add(jaw); wr.jaw = jaw;
  const jb = blob(0.11, 0.05, 0.17, dk, { amp: 0.05 }); jb.position.set(0, -0.04, 0.12); jaw.add(jb);
  const gape = blob(0.1, 0.05, 0.15, maw, { amp: 0.02 }); gape.position.set(0, 0.0, 0.14); jaw.add(gape);
  for (let k = -3; k <= 3; k++) { const L = 0.13 - Math.abs(k) * 0.013, t1 = cone(0.017, L, toothMat, 5); t1.position.set(k * 0.036, 0.0, 0.1 + 0.09 * (1 - Math.abs(k) / 4)); t1.rotation.x = 0; jaw.add(t1); const t2 = cone(0.016, L * 0.9, toothMat, 5); t2.position.set(k * 0.036, 0.02, 0.2 + 0.07 * (1 - Math.abs(k) / 4)); t2.rotation.x = Math.PI; head.add(t2); }
  for (const s2 of [-1, 1]) { head.add(taperTube([V3(s2 * 0.1, 0.22, -0.02), V3(s2 * 0.2, 0.38, -0.1), V3(s2 * 0.34, 0.48, -0.3), V3(s2 * 0.36, 0.42, -0.56)], 0.05, 0.008, boneMat, { seg: 20, rad: 7 })); }   // swept horns
  for (let k = 0; k < 5; k++) head.add(claw(V3(0, 0.3 - k * 0.012, -0.05 - k * 0.07), V3(0, 1, -0.7 - k * 0.2), 0.32 - k * 0.03, 0.028, V3(0, 0, -1), boneMat));
  for (let k = 0; k < 9; k++) { const a2 = k / 9 * 6.28; eyeSpot(head, V3(Math.sin(a2) * 0.15, 0.14 + Math.cos(a2) * 0.14, 0.06 + Math.cos(a2) * 0.1), 0.02 + (k % 3) * 0.007, V3(Math.sin(a2), Math.cos(a2) * 0.4, 0.7 + Math.cos(a2) * 0.3), glowC); }
  eyeSpot(head, V3(0, 0.21, 0.19), 0.03, V3(0, 0.3, 1), glowC);
  // arms and legs: two-bone IK, built from the same parts as CREATURE-01
  wr.arms = [1, -1].map(s2 => {
    const up = new Limb(0.075, 0.055, skin, 12), fo = new Limb(0.055, 0.042, skin, 12), elbow = blob(0.07, 0.07, 0.07, dk, { amp: 0.12 });
    const hand = new THREE.Group(); const palm = blob(0.05, 0.03, 0.07, skin, { amp: 0.08 }); palm.position.z = 0.05; hand.add(palm);
    for (let f = 0; f < 4; f++) { const x = (f - 1.5) * 0.026, pts = [V3(x, 0, 0.08), V3(x, -0.005, 0.17), V3(x, -0.04, 0.24)]; hand.add(taperTube(pts, 0.014, 0.01, skin, { seg: 8, rad: 6 })); hand.add(claw(pts[2], V3(0, -0.4, 0.9), 0.1, 0.011, V3(0, -1, 0), clawMat)); }
    g.add(up.g, fo.g, elbow, hand);
    const anchor = new THREE.Object3D(); anchor.position.set(s2 * 0.36, 0.9, 0.0); torso.add(anchor);
    return { s: s2, up, fo, elbow, hand, el: V3(), end: V3(), anchor, wd: V3(0, 0, 1), pole: V3(s2 * 0.35, -1, -0.5) };
  });
  wr.legs = [1, -1].map(s2 => {
    const th = new Limb(0.13, 0.085, skin, 14), sh = new Limb(0.085, 0.045, skin, 12), knee = blob(0.09, 0.085, 0.09, dk, { amp: 0.14 }), foot = makeFoot(); foot.scale.setScalar(0.85); foot.rotation.order = 'YXZ';
    g.add(th.g, sh.g, knee, foot);
    const anchor = new THREE.Object3D(); anchor.position.set(s2 * 0.2, -0.04, 0); hips.add(anchor);
    return { s: s2, th, sh, knee, foot, el: V3(), end: V3(), anchor, pole: V3(s2 * 0.2, 0.15, 1), base: V3(s2 * 0.22, 0, 0.08) };
  });
  // crimson tentacle blades, animated by the same Tentacle class as CREATURE-01
  wr.tents = [
    new Tentacle({ n: 24, len: 2.4, r0: 0.08, r1: 0.012, mat: red, curl: -0.03, curlEnd: -0.22, wave: 0.08, speed: 1.1, dir: V3(0.45, -0.1, -1), pos: V3(0.12, 0.55, -0.2), orbs: [10, 16] }),
    new Tentacle({ n: 24, len: 2.4, r0: 0.08, r1: 0.012, mat: red, curl: -0.03, curlEnd: -0.22, wave: 0.08, speed: 1.3, dir: V3(-0.45, -0.1, -1), pos: V3(-0.12, 0.55, -0.2), phase: 2, side: -1, orbs: [11, 17] }),
    new Tentacle({ n: 20, len: 1.8, r0: 0.06, r1: 0.01, mat: red, curl: -0.05, curlEnd: -0.25, wave: 0.1, speed: 1.5, dir: V3(0.9, 0.3, -0.7), pos: V3(0.3, 0.8, -0.2), phase: 4 }),
    new Tentacle({ n: 20, len: 1.8, r0: 0.06, r1: 0.01, mat: red, curl: -0.05, curlEnd: -0.25, wave: 0.1, speed: 1.4, dir: V3(-0.9, 0.3, -0.7), pos: V3(-0.3, 0.8, -0.2), phase: 5, side: -1 }),
  ];
  wr.tents.forEach(t => { t.wave0 = t.wave; torso.add(t.root); });
  // the weapons, one shown at a time (the hands grip it with IK)
  const gun = new THREE.Group(); gun.position.set(-0.19, 0.84, 0.1); torso.add(gun); wr.gun = gun;
  const B = (x, y, z, m, px, py, pz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); o.position.set(px, py, pz); o.castShadow = true; return o; };
  const Cy = (r, l, m, px, py, pz) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), m); o.rotation.x = Math.PI / 2; o.position.set(px, py, pz); return o; };
  const gm = new THREE.MeshStandardMaterial({ color: 0x4a4e5a, roughness: 0.45, metalness: 0.25, emissive: 0x2a2a38, emissiveIntensity: 0.9 }), gm2 = new THREE.MeshStandardMaterial({ color: 0x8a8e9c, roughness: 0.4, metalness: 0.25, emissive: 0x3a3a48, emissiveIntensity: 0.9 });
  const rifle = new THREE.Group(); rifle.add(B(0.07, 0.11, 0.62, gm, 0, 0, 0.12), B(0.05, 0.08, 0.2, gm2, 0, -0.01, -0.28), Cy(0.014, 0.34, gm2, 0, 0.02, 0.6), B(0.045, 0.14, 0.07, gm2, 0, -0.12, 0.14), B(0.035, 0.05, 0.2, gm2, 0, 0.09, 0.12), B(0.05, 0.1, 0.07, gm, 0, -0.1, 0.34));
  const shot = new THREE.Group(); shot.add(B(0.08, 0.1, 0.5, gm, 0, 0, 0.1), Cy(0.024, 0.46, gm2, 0, 0.03, 0.48), Cy(0.02, 0.4, gm2, 0, -0.015, 0.48), B(0.055, 0.08, 0.24, gm2, 0, -0.02, -0.26), B(0.05, 0.12, 0.07, gm, 0, -0.1, 0.14));
  const plas = new THREE.Group(); plas.add(B(0.09, 0.12, 0.56, gm2, 0, 0, 0.12), Cy(0.055, 0.3, new THREE.MeshStandardMaterial({ color: 0x100004, emissive: 0x40e0ff, emissiveIntensity: 2.6 }), 0, 0, 0.52), B(0.055, 0.1, 0.2, gm, 0, -0.01, -0.26), B(0.05, 0.12, 0.07, gm, 0, -0.1, 0.14));
  wr.guns = { rifle, shotgun: shot, plasma: plas }; for (const k in wr.guns) { gun.add(wr.guns[k]); wr.guns[k].visible = k === 'rifle'; }
  g.visible = false; scene.add(g);
  wr.warn = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 20), new THREE.MeshBasicMaterial({ color: 0x60ff90, transparent: true, opacity: 0.0, side: THREE.DoubleSide })); wr.warn.rotation.x = -Math.PI / 2; wr.warn.position.y = 0.05; scene.add(wr.warn);
}
const wTracerGeo = new THREE.BoxGeometry(0.03, 0.03, 0.7), wTracerM = new THREE.MeshBasicMaterial({ color: 0xffe9a0, toneMapped: false }), wPlasmaGeo = new THREE.SphereGeometry(0.17, 10, 8), wPlasmaM = new THREE.MeshBasicMaterial({ color: 0x70f0ff, toneMapped: false });
function wardenInit() {
  wr.g.visible = true; wr.g.rotation.set(0, 0, 0); wr.st = 'fight'; wr.t = 0; wr.cd = 1.6; wr.retreats = 0; wr.sink = 0; wr.burst = 0; wr.hit = 0; wr.tgt = null; wr.wpn = 'rifle'; wr.warn.material.opacity = 0;
  const c = cellCenter(RX, REACT.z1 > 5 ? 4 : 3); boss.pos.set(c.x, 0, c.z + 2); boss.p2 = false; boss.fin = false; boss.boomT = 0; boss.yaw = Math.PI;
}
function wardenSpheres() {
  const out = []; if (boss.dormant || boss.dead) return out; const W = (o, y = 0, z = 0) => o.localToWorld(V3(0, y, z));
  out.push({ c: W(wr.skull), r: 0.4, dmg: 30, head: true }); out.push({ c: W(wr.chest), r: 0.56, dmg: 14, head: false }); out.push({ c: W(wr.pelvis), r: 0.3, dmg: 10, head: false });
  for (const l of wr.legs) { out.push({ c: W(l.knee), r: 0.2, dmg: 8, head: false }); out.push({ c: W(l.foot, 0.4), r: 0.22, dmg: 7, head: false }); }
  for (const a of wr.arms) out.push({ c: W(a.hand, 0, 0.1), r: 0.16, dmg: 7, head: false });
  return out;
}
function wardenFire(kind) {
  const b = boss, o = V3(b.pos.x, 1.28, b.pos.z), tg = V3(player.pos.x, 1.2, player.pos.z), d = tg.clone().sub(o), dist = d.length(); d.normalize();
  const spawn = (dir, sp, dmg, geo, mat, col, life) => { const m = new THREE.Mesh(geo, mat); m.position.copy(o).addScaledVector(dir, 0.7); m.lookAt(m.position.clone().add(dir)); scene.add(m); projectiles.push({ m, v: dir.clone().multiplyScalar(sp), life, dmg, col }); };
  const jit = (v, a) => { v.x += (Math.random() - 0.5) * a; v.y += (Math.random() - 0.5) * a * 0.6; v.z += (Math.random() - 0.5) * a; return v.normalize(); };
  wr.kick = 1; if (kind === 'rifle') { spawn(jit(d.clone(), 0.09 + dist * 0.004), 30, 5, wTracerGeo, wTracerM, 0xffe080, 1.6); sfx.shot && sfx.shot(); }
  else if (kind === 'shotgun') { for (let i = 0; i < 7; i++) spawn(jit(d.clone(), 0.24), 26, 4, wTracerGeo, wTracerM, 0xffc060, 0.55); sfx.boom && sfx.boom(0.5); }
  else { spawn(jit(d.clone(), 0.05), 13, 12, wPlasmaGeo, wPlasmaM, 0x60e8ff, 2.4); sfx.spit && sfx.spit(0.8); }
}
function wardenStep(dt, dirx, dirz, sp) { const b = boss, l = Math.hypot(dirx, dirz) || 1; b.pos.x += dirx / l * sp * dt; b.pos.z += dirz / l * sp * dt; resolve(b.pos, 0.45); wr.spd = lerp(wr.spd, sp, 1 - Math.exp(-dt * 8)); }
function wardenPickHideout() {
  const cands = []; for (const [x, z] of openCells) { const f = flow[z * MW + x]; if (f < 12 || f >= 9999) continue; const w = cellCenter(x, z); if (inRectW(w, REACT) || losClear(w.x, w.z, player.pos.x, player.pos.z)) continue; cands.push([x, z, f]); }
  cands.sort((a, c) => c[2] - a[2]); const pick = cands.slice(0, 6)[(Math.random() * Math.min(6, cands.length)) | 0] || openCells[(Math.random() * openCells.length) | 0];
  wr.tgt = pick; bfs(pick[0], pick[1], wr.field);
}
function updateWarden(dt) {
  const b = boss; if (b.dormant) return; const W0 = wr;
  W0.ph += dt; b.hit = Math.max(0, b.hit - dt * 6); W0.kick = Math.max(0, W0.kick - dt * 6);
  if (b.dead) {
    b.deathT = Math.min(1, b.deathT + dt / 3.2); W0.sink = b.deathT; b.moving = false; W0.spd = 0; W0.warn.material.opacity = 0;
    if (b.deathT < 0.9) { b.boomT -= dt; if (b.boomT <= 0) { b.boomT = 0.12 + Math.random() * 0.1; spark(V3(b.pos.x + (Math.random() - 0.5), 0.4 + Math.random() * 1.4, b.pos.z + (Math.random() - 0.5)), 0.6 + Math.random() * 0.6, Math.random() < 0.5 ? 0xff3a2a : 0xffd0d0); } }
    if (!b.thud && b.deathT > 0.55) { b.thud = true; sfx.thud(); camShake = 0.8; }
    if (b.deathT >= 1) { b.deadTime += dt; if (!b.fin) { b.fin = true; flashA = 0.8; flashRGB = '255,235,220'; sfx.boom(1.2); bigBlast(V3(b.pos.x, 0.8, b.pos.z)); } }
    return;
  }
  const dx = player.pos.x - b.pos.x, dz = player.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1e-3, los = losClear(b.pos.x, b.pos.z, player.pos.x, player.pos.z);
  if (cineT > 0) { b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 3)); b.moving = false; W0.spd = 0; return; }
  if (player.hp <= 0) { b.moving = false; W0.spd = lerp(W0.spd, 0, 0.1); return; }
  W0.cd -= dt; W0.sideT -= dt; W0.dodge = Math.max(0, W0.dodge - dt); W0.t += dt;
  if (W0.st === 'fight') {
    if (b.hp < b.max * 0.5 && W0.retreats < 1) { W0.st = 'flee'; W0.retreats++; W0.fleeT = 0; wardenPickHideout(); W0.warn.material.opacity = 0; toast('WARDEN FALLS BACK', 1600); sfx.roar && sfx.roar(false); return; }
    const lookYaw = Math.atan2(dx, dz); b.yaw = lerpAngle(b.yaw, lookYaw, 1 - Math.exp(-dt * 9));
    if (b.hit > 0.6 && W0.dodge <= 0 && Math.random() < 0.012) { W0.dodge = 0.22; W0.dodgeDir = Math.random() < 0.5 ? 1 : -1; }   // it jinks when you land hits
    const pr = dist < 6 ? 'shotgun' : dist < 15 ? 'rifle' : 'plasma';
    if (W0.burst <= 0 && W0.cd <= 0 && los) { W0.wpn = Math.random() < 0.8 ? pr : ['rifle', 'plasma', 'shotgun'][(Math.random() * 3) | 0]; for (const k in W0.guns) W0.guns[k].visible = k === W0.wpn; W0.burst = W0.wpn === 'rifle' ? 3 : 1; W0.burstT = 0.5; }
    if (W0.burst > 0) { W0.burstT -= dt; if (W0.burstT <= 0) { wardenFire(W0.wpn); W0.burst--; W0.burstT = 0.15; if (W0.burst <= 0) W0.cd = (W0.wpn === 'rifle' ? 1.7 : W0.wpn === 'shotgun' ? 2.0 : 2.3) + Math.random() * 0.8; } }
    let sp = 0;
    if (W0.dodge > 0) { const ax = -dz / dist * W0.dodgeDir, az = dx / dist * W0.dodgeDir; wardenStep(dt, ax, az, 6); sp = 6; }
    else if (!los) { steerDir(b.pos, _sd); wardenStep(dt, _sd.x, _sd.z, 4.6); sp = 4.6; }
    else {
      if (W0.sideT <= 0) { W0.side = -W0.side; W0.sideT = 0.9 + Math.random() * 1.6; }
      const want = dist < 6 ? -1 : dist > 13 ? 1 : 0, ax = dx / dist, az = dz / dist, mv = W0.burst > 0 ? 0.35 : 1;
      wardenStep(dt, ax * want * 2.6 + (-az) * W0.side * 1.9 * mv, az * want * 2.6 + ax * W0.side * 1.9 * mv, 2.9); sp = 2.9;
    }
    b.moving = sp > 0;
  } else {                                                                                  // flee: run for cover, heal, come back
    W0.fleeT += dt; const rate = 0.01; b.moving = true;
    const seen = los && dist < 18;
    if (!los) b.hp = Math.min(b.max, b.hp + b.max * rate * dt);
    const tx = (W0.tgt ? (W0.tgt[0] + 0.5) * CS : b.pos.x), tz = (W0.tgt ? (W0.tgt[1] + 0.5) * CS : b.pos.z), atT = Math.hypot(tx - b.pos.x, tz - b.pos.z) < 1.2;
    if (!atT) {
      const cx = Math.floor(b.pos.x / CS), cz = Math.floor(b.pos.z / CS); let best = W0.field[cz * MW + cx], bx = -1, bz = -1;
      for (const [ex, ez] of dirs4) { const a = cx + ex, c2 = cz + ez; if (G(a, c2) !== 0) continue; const d2 = W0.field[c2 * MW + a]; if (d2 < best) { best = d2; bx = a; bz = c2; } }
      if (bx >= 0) { const wx = (bx + 0.5) * CS - b.pos.x, wz = (bz + 0.5) * CS - b.pos.z; wardenStep(dt, wx, wz, 5.2); b.yaw = lerpAngle(b.yaw, Math.atan2(wx, wz), 1 - Math.exp(-dt * 8)); } else wardenStep(dt, tx - b.pos.x, tz - b.pos.z, 5.2);
    } else { b.moving = false; W0.spd = lerp(W0.spd, 0, 1 - Math.exp(-dt * 6)); b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 3)); }
    W0.warn.position.set(b.pos.x, 0.05, b.pos.z); W0.warn.material.opacity = (!los ? 0.25 + 0.25 * Math.sin(W0.ph * 6) : 0); W0.warn.scale.setScalar(1.2 + Math.sin(W0.ph * 3) * 0.2);
    if (seen && dist < 14) { W0.shotT -= dt; if (W0.shotT <= 0) { W0.shotT = 2.4; wardenFire('rifle'); } if (atT || W0.fleeT > 4 && dist < 9) { wardenPickHideout(); W0.fleeT = 0; } }   // found while healing: shoot back and move on
    if (b.hp >= b.max * 0.58 || W0.fleeT > 11) { W0.st = 'fight'; W0.cd = 0.6; W0.warn.material.opacity = 0; toast('WARDEN RETURNS', 1600); sfx.roar && sfx.roar(true); }
  }
}
const _wp = V3(), _wq = V3();
function poseWarden(dt, t) {
  wr.g.visible = !boss.dormant; if (boss.dormant) return;
  const b = boss, k = wr, mv = Math.min(1, k.spd / 4.5), fl = k.st === 'flee', ease = (1 - Math.exp(-dt * 8));
  k.g.position.set(b.pos.x, -k.sink * 0.5, b.pos.z); k.g.rotation.set(-k.sink * 1.45, b.yaw, 0, 'YXZ');
  k.walk = (k.walk || 0) + dt * (2.0 + k.spd * 0.95); const ph = k.walk;
  const hipY = 1.08 - (k.dodge > 0 ? 0.2 : 0) - (fl ? 0.06 : 0);
  k.hipY = lerp(k.hipY === undefined ? hipY : k.hipY, hipY, ease);
  k.hips.position.set(0, k.hipY + Math.abs(Math.sin(ph)) * 0.06 * mv - 0.1 * (1 - 0.55 * mv), 0);
  const st = 1 - 0.55 * mv;                                                                                 // firing stance: blade-on to the target, weight forward, cheek on the stock
  k.hips.rotation.set(0, -0.5 * st - Math.sin(ph) * 0.05 * mv, 0);
  k.torso.rotation.set(0.16 * st + (fl ? 0.12 : 0) + (k.dodge > 0 ? 0.25 : 0) - k.kick * 0.07 + Math.sin(t * 1.5) * 0.012, -0.12 * st + Math.sin(ph) * 0.06 * mv, 0);
  k.head.rotation.set(0.1 + Math.sin(t * 1.1) * 0.01, 0.62 * st, 0.3 * st); k.head.position.set(-0.07 * st, 1.0, 0.03);
  k.jaw.rotation.x = (fl ? 0.1 : 0.22) + Math.sin(t * 3) * 0.04 + k.kick * 0.25;
  k.g.updateMatrixWorld(true);
  k.gun.rotation.set(-k.kick * 0.1, 0.5 * st, 0); k.gun.position.set(-0.19, 0.84, 0.1 - k.kick * 0.05);   // always shouldered, even while running
  k.g.updateMatrixWorld(true);
  const grip = [[0.0, -0.075, 0.46], [0.0, -0.14, 0.14]];                                  // support hand on the fore-end, firing hand on the grip
  k.arms.forEach((a, i) => {
    _bs.setFromMatrixPosition(a.anchor.matrixWorld); k.g.worldToLocal(_bs);
    const tgt = i === 0 ? grip[0] : grip[1]; _wp.set(tgt[0], tgt[1], tgt[2]); k.gun.localToWorld(_wp); k.g.worldToLocal(_wp);
    ik2(_bs, _wp, 0.4, 0.42, a.pole, a.el, a.end);
    a.up.set(_bs, a.el); a.fo.set(a.el, a.end); a.elbow.position.copy(a.el); a.hand.position.copy(a.end);
    wristAim(a.hand, a.el, a.end, 0.1, a.wd, dt);
  });
  k.legs.forEach((l, i) => {
    const lp = ph + (i === 0 ? Math.PI : 0);
    _bh.setFromMatrixPosition(l.anchor.matrixWorld); k.g.worldToLocal(_bh);
    const stz = (l.s > 0 ? 0.34 : -0.3) * (1 - mv), dz = Math.cos(lp) * 0.42 * mv + stz, lift = Math.max(0, -Math.sin(lp)) * 0.26 * mv + (k.dodge > 0 ? 0.12 : 0);
    const ap = anklePitch(lp, mv); l.foot.rotation.set(ap, -0.45 * st, 0); l.foot.position.set(l.base.x * (1 + 0.4 * (1 - mv)), lift + Math.max(0, ap) * 0.36, l.base.z * mv + dz);
    _bt.set(0, 0.26, -0.02).applyEuler(l.foot.rotation).add(l.foot.position);
    ik2(_bh, _bt, 0.52, 0.52, l.pole, l.el, l.end);
    l.th.set(_bh, l.el); l.sh.set(l.el, _bt); l.knee.position.copy(l.el);
  });
  const ts = 1 + mv * 0.6; for (const tt of k.tents) { tt.wave = tt.wave0 * (1 - Math.min(1, k.sink) * 0.85); tt.update(t * ts); }
}

/* -------------------------------------------------------------------- AI */
/* How each mid-boss fights (index = MK).  weave: how far it swings off the straight line.  dodge: sidesteps out of your sights.
   leap: jumps to where you are going.  spit: acid fan from range (how many gobs).  circle: after a swipe it slips round your flank instead of standing there. */
const MID_WAYS = [
  { weave: 0.75, dodge: 2.4, leap: true,  spit: 0, circle: true },    // BRUTE
  { weave: 0.25, dodge: 0,   leap: false, spit: 5, circle: false },   // GORGER: too heavy to move, so it covers the floor in acid
  { weave: 0.9,  dodge: 1.8, leap: true,  spit: 0, circle: true },    // PALE THING (only while it can hear you)
  { weave: 1.05, dodge: 1.3, leap: true,  spit: 0, circle: true },    // SKIN-WALKER
  { weave: 0.9,  dodge: 1.6, leap: false, spit: 3, circle: true },    // BUTTERFLY
  { weave: 0,    dodge: 0,   leap: false, spit: 0, circle: false },   // MB-07 WALKER: it stands off and hoses you with both cannons
];
function midSpit(B, n, lead) {
  const tx = player.pos.x + (B.pvx || 0) * lead, tz = player.pos.z + (B.pvz || 0) * lead, base = Math.atan2(tx - B.pos.x, tz - B.pos.z);
  for (let i = 0; i < n; i++) {
    const a = base + (i - (n - 1) / 2) * 0.17, m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), acidM); m.position.set(B.pos.x + Math.sin(a) * 1.1, 1.5, B.pos.z + Math.cos(a) * 1.1);
    const d = Math.max(3, Math.hypot(tx - B.pos.x, tz - B.pos.z));
    scene.add(m); projectiles.push({ m, v: V3(Math.sin(a), -0.35 / d, Math.cos(a)).normalize().multiplyScalar(12), life: 2.6, dmg: 12, col: 0x40ff70, acid: true });
  }
  sfx.spit();
}
const gunTracerGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.5, 6).rotateX(Math.PI / 2), gunTracerM = new THREE.MeshBasicMaterial({ color: 0xffc050, toneMapped: false });
function walkerShot(from, yaw) {   // both guns converge on you, late by however far the body still has to turn
  const lag = yaw - Math.atan2(player.pos.x - brute.pos.x, player.pos.z - brute.pos.z);
  const d = Math.max(2, Math.hypot(player.pos.x - from.x, player.pos.z - from.z)), a = Math.atan2(player.pos.x - from.x, player.pos.z - from.z) + Math.atan2(Math.sin(lag), Math.cos(lag)) + (Math.random() - 0.5) * 0.09;
  const v = V3(Math.sin(a), (1.1 - from.y) / d + (Math.random() - 0.5) * 0.04, Math.cos(a)).normalize(), m = new THREE.Mesh(gunTracerGeo, gunTracerM);
  m.position.copy(from); m.lookAt(from.clone().add(v)); scene.add(m); projectiles.push({ m, v: v.multiplyScalar(21), life: 1.8, dmg: 4, col: 0xffa040 });
  spark(from, 0.35, 0xffd080); sfx.minigun(0.9); camShake = Math.max(camShake, 0.08);
}
function midLeapTo(B) {   // where it can land: ahead of the player if that is open floor, else short of them
  for (const [lead, short] of [[0.55, 1.2], [0.2, 1.6], [0, 2.2]]) {
    const tx = player.pos.x + (B.pvx || 0) * lead, tz = player.pos.z + (B.pvz || 0) * lead, d = Math.hypot(tx - B.pos.x, tz - B.pos.z) || 1;
    const x = tx - (tx - B.pos.x) / d * short, z = tz - (tz - B.pos.z) / d * short;
    if (!solidAt(x, z) && losClear(B.pos.x, B.pos.z, x, z)) return { x, z };
  }
  return null;
}
function updateBrute(dt) {
  const B = brute;
  B.hit = Math.max(0, B.hit - dt * 6);
  if (B.dead) { B.deathT = Math.min(1, B.deathT + dt / 3.4); B.blend = 0; if (MK === 5 && B.deathT < 0.9 && dt > 0) { B.boomT = (B.boomT || 0) - dt; if (B.boomT <= 0) { B.boomT = 0.12 + Math.random() * 0.14; spark(V3(B.pos.x + (Math.random() - 0.5) * 2.2, 0.4 + Math.random() * 1.8, B.pos.z + (Math.random() - 0.5) * 2.2), 0.8 + Math.random(), Math.random() < 0.6 ? 0xffa040 : 0xffe8b0); if (Math.random() < 0.4) sfx.boom(0.35); } } if (!B.thud && B.deathT > 0.62) { B.thud = true; sfx.thud(); camShake = 1; if (MK === 1) { spark(V3(B.pos.x, 1.0, B.pos.z), 2.4, 0x7aff40); toast('THE BELLY BURSTS', 1200); if (Math.hypot(player.pos.x - B.pos.x, player.pos.z - B.pos.z) < 3.8) hurtPlayer(14); } } if (B.deathT >= 1) B.deadTime += dt; return; }
  if (gStage !== 'mid') return;
  if (!B.asleep && flinching(B, dt, null, MK === 5 ? 'metal' : 'boss', { dur: 0.24, cd: 3, min: B.max * 0.05, sum: true })) return;
  if (B.asleep) { if ((Math.hypot(player.pos.x - B.pos.x, player.pos.z - B.pos.z) < 13 && losClear(player.pos.x, player.pos.z, B.pos.x, B.pos.z) && player.hp > 0) || B.hp < B.max) wakeBrute(); else { B.blend = 0; return; } }
  const dx = player.pos.x - B.pos.x, dz = player.pos.z - B.pos.z, dist = Math.hypot(dx, dz) || 1e-3, alive = player.hp > 0;
  let want = Math.atan2(dx, dz); const bLos = losClear(B.pos.x, B.pos.z, player.pos.x, player.pos.z);
  if (!bLos) { steerDir(B.pos, _sd); want = Math.atan2(_sd.x, _sd.z); }
  B.t += dt; B.swipeCd -= dt; B.chargeCd -= dt;
  let move = 0, turn = 3.0;
  const W = MID_WAYS[MK], angry = B.hp < B.max * 0.5, ease = STAGE < 3 ? 1.5 : 1, quick = angry ? 0.65 : 1;   // the first decks give more breathing room
  if (dt > 0) { const k = 1 - Math.exp(-dt * 6); B.pvx = lerp(B.pvx || 0, B.lx === undefined ? 0 : clamp((player.pos.x - B.lx) / dt, -9, 9), k); B.pvz = lerp(B.pvz || 0, B.lz === undefined ? 0 : clamp((player.pos.z - B.lz) / dt, -9, 9), k); B.lx = player.pos.x; B.lz = player.pos.z; }
  B.dodgeCd -= dt; B.leapCd -= dt; B.spitCd -= dt;
  if (angry && !B.raged && alive) { B.raged = true; toast(MIDNAME + ' IS ENRAGED', 1400); midCry(true); camShake = 0.8; summonCeiling(3); }
  const fired = shotsF !== B.ds; B.ds = shotsF;
  if (MK === 2) { if (shotsF !== B.ls) { B.ls = shotsF; B.noiseT = 2.4; } B.noiseT = Math.max(0, (B.noiseT || 0) - dt); if (!(B.noiseT > 0)) want = B.yaw + Math.sin(B.t * 0.7) * 0.5; }   // PALE THING is blind: it only follows noise
  if (MK === 1 || MK === 2 || MK === 5) B.chargeCd = 99;
  const st = B.state;
  if (st === 'approach') {
    if (alive && dist > 2.8) move = MK === 1 ? 2.0 : MK === 2 ? (B.noiseT > 0 ? 7.0 : 1.1) : MK === 3 ? 4.3 : MK === 4 ? 4.0 : MK === 5 ? 2.3 : 3.4;
    if (angry) move *= 1.25;
    const hears = MK !== 2 || B.noiseT > 0;
    if (bLos && hears && dist > 3.5) { want += Math.sin(B.t * (angry ? 4.6 : 3.2) + B.phase * 0.2) * W.weave; turn = 6; }
    const aimed = fired && bLos && dist > 3 && (-Math.sin(player.yaw) * -dx - Math.cos(player.yaw) * -dz) / dist > 0.97;   // you are shooting straight at it
    if (alive && B.swipeCd <= 0 && dist < 3.4) { B.armIdx = (B.armIdx + 1) % 2; setBruteState('windup', angry ? 0.4 : 0.55); }
    else if (alive && W.dodge && aimed && B.dodgeCd <= 0) {
      let side = Math.random() < 0.5 ? 1 : -1; const ox = -dz / dist, oz = dx / dist; if (solidAt(B.pos.x + ox * side * 2.4, B.pos.z + oz * side * 2.4)) side = -side;
      B.chargeDir.set(ox * side, 0, oz * side); setBruteState('dodge', 0.3); B.dodgeCd = W.dodge * ease * quick;
    } else if (alive && hears && W.leap && B.leapCd <= 0 && dist > 4.5 && dist < 13 && bLos && midLeapTo(B)) { setBruteState('crouch', 0.42); midCry(false); }
    else if (alive && W.spit && B.spitCd <= 0 && dist > 4.5 && bLos) { setBruteState('spit', 0.6); }
    else if (alive && MK === 5 && B.spitCd <= 0 && dist > 3.6 && bLos) { setBruteState('spinup', angry ? 0.65 : 0.95); sfx.charge(); toast('CANNONS SPINNING UP // FIND COVER', 900); }
    else if (alive && B.chargeCd <= 0 && dist > 6 && bLos) { setBruteState('roar', angry ? 0.5 : 0.75); midCry(false); }
  } else if (st === 'windup') {
    turn = 6; if (B.t >= B.dur) setBruteState('swipe', 0.22);
  } else if (st === 'swipe') {
    turn = 0;
    if (!B.hitDone && B.t > 0.1) {
      B.hitDone = true; sfx.boss();
      let da = Math.atan2(dx, dz) - B.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (MK === 5) { sfx.thud(); camShake = Math.max(camShake, 0.7); spark(V3(B.pos.x + Math.sin(B.yaw) * 2.0, 0.2, B.pos.z + Math.cos(B.yaw) * 2.0), 1.8, 0xffb060); }
      if (alive && dist < (MK === 1 ? 4.6 : 3.9) && Math.abs(da) < 1.0) { hurtPlayer(MK === 1 ? 32 : MK === 2 ? 18 : MK === 4 ? 20 : MK === 5 ? 24 : 22); player.pos.x += Math.sin(B.yaw) * 1.4; player.pos.z += Math.cos(B.yaw) * 1.4; camShake = 0.8; }
    }
    if (B.t >= B.dur) {
      B.swipeCd = angry ? 1.1 : 1.8;
      if (W.circle) { const side = Math.random() < 0.5 ? 1 : -1; B.side = solidAt(B.pos.x - dz / dist * side * 2.5, B.pos.z + dx / dist * side * 2.5) ? -side : side; setBruteState('circle', 0.9); }
      else setBruteState('recover', 0.5);
    }
  } else if (st === 'circle') {   // slips round your flank, still facing you, so backing away is not enough
    turn = 9; move = 0; const ox = -dz / dist * B.side, oz = dx / dist * B.side, back = dist < 4 ? -0.6 : 0.3, sp = angry ? 7 : 5.5;
    B.pos.x += (ox + dx / dist * back) * sp * dt; B.pos.z += (oz + dz / dist * back) * sp * dt;
    if (B.t >= B.dur) setBruteState('approach', 1);
  } else if (st === 'dodge') {
    turn = 7; B.pos.x += B.chargeDir.x * 9.5 * dt; B.pos.z += B.chargeDir.z * 9.5 * dt;
    if (B.t >= B.dur) setBruteState('approach', 1);
  } else if (st === 'spit') {
    turn = 8; if (!B.hitDone && B.t > 0.45) { B.hitDone = true; midSpit(B, W.spit + (angry ? 2 : 0), 0.45); }
    if (B.t >= B.dur) { B.spitCd = (MK === 1 ? 3.2 : 4.2) * ease * quick; setBruteState('approach', 1); }
  } else if (st === 'spinup') {
    turn = 5; if (B.t >= B.dur) { setBruteState('fire', angry ? 2.2 : 1.7); B.shot = 0; }
  } else if (st === 'fire') {   // it can only swing so fast: keep strafing and the stream trails behind you
    turn = 1.5 * (angry ? 1.35 : 1);
    while (B.shot * 0.085 < B.t && B.shot * 0.085 < B.dur) { const i = B.shot++ % 2; if (tank) walkerShot(tank.muzzle(i), B.yaw); }
    if (B.t >= B.dur) { B.spitCd = 3.4 * ease * quick; setBruteState('recover', 0.6); }
  } else if (st === 'crouch') {
    turn = 9; if (B.t >= B.dur) {
      const to = midLeapTo(B);
      if (to) { B.from = { x: B.pos.x, z: B.pos.z }; B.to = to; setBruteState('leap', 0.55); sfx.boss(); } else { B.leapCd = 2; setBruteState('approach', 1); }
    }
  } else if (st === 'leap') {
    turn = 4; const k = Math.min(1, B.t / B.dur); B.pos.x = lerp(B.from.x, B.to.x, k); B.pos.z = lerp(B.from.z, B.to.z, k); B.air = Math.sin(k * Math.PI) * 1.1;
    if (k >= 1) {
      B.air = 0; sfx.thud(); camShake = 1; spark(V3(B.pos.x, 0.3, B.pos.z), 2.2, 0xffb070);
      const d = Math.hypot(player.pos.x - B.pos.x, player.pos.z - B.pos.z) || 1;
      if (alive && d < 3.2) { hurtPlayer(20); player.pos.x += (player.pos.x - B.pos.x) / d * 1.4; player.pos.z += (player.pos.z - B.pos.z) / d * 1.4; }
      B.leapCd = 5.5 * ease * quick; B.swipeCd = Math.min(B.swipeCd, 0.35); setBruteState('recover', 0.3);
    }
  } else if (st === 'recover') { turn = 2; if (B.t >= B.dur) setBruteState('approach', 1); }
  else if (st === 'roar') {
    turn = 5; camShake = Math.max(camShake, 0.25);
    if (B.t >= B.dur && MK === 5) { B.spitCd = 0.3; setBruteState('approach', 1); }   // the walker wakes and goes straight to its guns
    else if (B.t >= B.dur) { setBruteState('charge', 1.9); B.chargeDir.set(dx + (B.pvx || 0) * 0.4, 0, dz + (B.pvz || 0) * 0.4).normalize(); }   // aims where you are heading
  } else if (st === 'charge') {
    turn = 0.9; move = 9.2;
    B.chargeDir.lerp(V3(dx / dist, 0, dz / dist), 1 - Math.exp(-dt * 1.2)).normalize();
    if (!B.hitDone && alive && dist < 1.7) { B.hitDone = true; hurtPlayer(28); player.pos.x += B.chargeDir.x * 2.2; player.pos.z += B.chargeDir.z * 2.2; camShake = 1; }
    if (B.t > 0.3 && B.state === 'charge' && solidAt(B.pos.x + B.chargeDir.x * 1.6, B.pos.z + B.chargeDir.z * 1.6)) {   // crashed into a wall
      setBruteState('stun', 2.6); camShake = 1; B.chargeCd = 9; sfx.die();
      spark(V3(B.pos.x + B.chargeDir.x * 1.2, 1.2, B.pos.z + B.chargeDir.z * 1.2), 1.4, 0xffd0a0);
    }
    if (B.state === 'charge' && B.t >= B.dur) { setBruteState('recover', 0.9); B.chargeCd = 8; }
  } else if (st === 'stun') {
    turn = 0; if (B.t >= B.dur) setBruteState('approach', 1);
  }
  if (turn > 0) B.yaw = lerpAngle(B.yaw, want, 1 - Math.exp(-dt * turn));
  if (st === 'charge') { B.pos.x += B.chargeDir.x * move * dt; B.pos.z += B.chargeDir.z * move * dt; B.yaw = Math.atan2(B.chargeDir.x, B.chargeDir.z); }
  else if (move > 0) { B.pos.x += Math.sin(B.yaw) * move * dt; B.pos.z += Math.cos(B.yaw) * move * dt; }
  resolve(B.pos, 1.0);
  B.blend = lerp(B.blend, move > 0 || st === 'circle' || st === 'dodge' ? (st === 'charge' ? 1 : 0.8) : 0, 1 - Math.exp(-dt * 6));
}

/* ------------------------------------------------------------------ pose */
const _bs = V3(), _bt = V3(), _bh = V3();
function poseBrute(dt, t) {
  const B = brute, dp = deathPhase(B.deathT), de = dp.fall, rk = dp.roar, st = B.dead && rk > 0.05 ? 'roar' : B.state === 'spit' ? 'roar' : B.state === 'leap' ? 'charge' : B.state === 'crouch' ? 'stun' : B.state, mv = B.blend;
  bRoot.position.set(B.pos.x + (Math.random() - 0.5) * 0.05 * rk, de * 0.35 + (B.dead ? 0 : B.air || 0), B.pos.z + (Math.random() - 0.5) * 0.05 * rk); bRoot.rotation.set(0, B.yaw, de * 1.45, 'YXZ');
  bRoot.visible = gStage === 'mid' || B.dead;
  if (!bRoot.visible) return;
  { const dd = Math.hypot(B.pos.x - player.pos.x, B.pos.z - player.pos.z); bruteHalo.material.opacity = Math.max(0, Math.min(1, (dd - 6) / 8)) * (B.dead ? 0.3 : 1); bruteGlow.intensity = (B.dead ? 3 : 2.5 + 6.5 * Math.min(1, dd / 12)); }
  B.phase += dt * (st === 'charge' ? 12 : 4.8) * mv;
  if (tank) { bRoot.position.y = 0; bRoot.rotation.set(0, B.yaw, 0); tank.pose(B, B.dead ? 'dead' : B.state, de, mv, dt, t, Math.hypot(B.pos.x - player.pos.x, B.pos.z - player.pos.z)); return; }
  if (MK) { poseMid(B, st, de, mv, dt, t); return; }
  let hip = 0.98, tilt = BTILT;
  if (st === 'charge') { hip = 0.82; tilt = 1.05; } else if (st === 'stun') { hip = 0.7; tilt = 1.3; }
  else if (st === 'roar') { hip = 1.1; tilt = 0.2; } else if (st === 'windup' || st === 'swipe') { hip = 1.05; tilt = 0.55; }
  tilt += de * 0.35; hip = lerp(hip, 0.42, de);
  const k = 1 - Math.exp(-dt * 8); B.tilt = lerp(B.tilt, tilt, k); B.hip = lerp(B.hip, hip, k);
  bHips.position.set(0, B.hip + Math.abs(Math.sin(B.phase)) * 0.07 * mv, 0);
  bTorso.rotation.set(B.tilt + Math.sin(t * 1.7) * 0.02, Math.sin(B.phase) * 0.12 * mv, 0);
  bRoot.updateMatrixWorld(true);
  const ease = x => x * x * (3 - 2 * x);
  bArms.forEach((a, i) => {
    const s = a.s, ph = B.phase + (i === 0 ? 0 : Math.PI);
    let tx = a.base.x, ty = a.base.y + Math.max(0, -Math.sin(ph)) * 0.4 * mv, tz = a.base.z + Math.cos(ph) * 0.5 * mv, pitch = 0;
    if (st === 'charge') { tx = a.base.x * 1.1; tz = -0.1 + Math.cos(ph) * 0.3; ty = 0.5 + Math.max(0, -Math.sin(ph)) * 0.5; }
    else if (st === 'roar') { tx = a.base.x * 1.5; ty = 2.3; tz = 0.4; pitch = -0.6; }
    else if (st === 'stun') { tx = a.base.x * 0.9; ty = 0.12; tz = 0.7; }
    else if ((st === 'windup' || st === 'swipe') && i === B.armIdx) {
      if (st === 'windup') { const e = ease(Math.min(1, B.t / B.dur)); tx = s * 1.05; ty = lerp(0.12, 2.4, e); tz = lerp(1.1, 0.0, e); pitch = -0.9 * e; }
      else { const e = ease(Math.min(1, B.t / B.dur)); tx = lerp(s * 1.05, -s * 0.9, e); ty = lerp(2.4, 0.3, e); tz = lerp(0.0, 1.9, e); pitch = lerp(-0.9, 0.3, e); }
    }
    if (de > 0) { tx = a.base.x * (1 + 0.5 * de); ty = lerp(ty, 0.1, de); tz = lerp(tz, 0.6, de); }
    _bs.setFromMatrixPosition(a.anchor.matrixWorld); bRoot.worldToLocal(_bs);
    _bt.set(tx, ty, tz);
    ik2(_bs, _bt, BARM, BARM, a.pole, a.el, a.end);
    a.up.set(_bs, a.el); a.fo.set(a.el, a.end); a.elbow.position.copy(a.el);
    a.hand.position.copy(a.end); if (!a.wd) a.wd = V3(0, 0, 1); wristAim(a.hand, a.el, a.end, pitch, a.wd, dt);
  });
  bLegs.forEach((l, i) => {
    const ph = B.phase + (i === 0 ? Math.PI : 0);
    _bh.setFromMatrixPosition(l.anchor.matrixWorld); bRoot.worldToLocal(_bh);
    const dz = Math.cos(ph) * 0.4 * mv, lift = Math.max(0, -Math.sin(ph)) * 0.25 * mv;
    const ap = anklePitch(ph, mv); l.foot.rotation.set(ap, 0, 0); l.foot.position.set(l.base.x, lift + Math.max(0, ap) * 0.36, l.base.z + dz);
    _bt.set(0, 0.26, -0.02).applyEuler(l.foot.rotation).add(l.foot.position);
    ik2(_bh, _bt, 0.62, 0.62, l.pole, l.el, l.end);
    l.th.set(_bh, l.el); l.sh.set(l.el, _bt); l.knee.position.copy(l.el);
  });
  const gm = (1 - de * 0.9) * 0.7, boost = B.hit * 2 + (st === 'stun' ? 0.8 : 0) + (st === 'roar' ? 1 : 0);
  brEyes.forEach((e, i) => { e.emissiveIntensity = ((i ? 2.1 : 2.6) * (0.85 + 0.15 * Math.sin(t * 2.4 + i)) + boost) * gm; });
  brMouth.emissiveIntensity = (1.2 + 0.4 * Math.sin(t * 3) + boost * 0.8) * gm;
}

const BAKE = (location.search + location.hash).includes('bake');
/* ------------------------------------------------------------- main loop */
const clock = new THREE.Clock();
let walkBlend = 0, walkPhase = 0;
let headYaw = 0, headPitch = 0, gunYaw = 0, gunPitch = 0, torsoYaw = 0;
const tmp = V3(), tmp2 = V3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
const hipPos = V3(), footTarget = V3(), ankle = V3(), tgt = V3();
function localDir(from, world) { tmp.copy(world); root.worldToLocal(tmp); tmp2.copy(from); root.worldToLocal(tmp2); return tmp.sub(tmp2); }

let _stepN = 0;
/* ---- autopilot for balance testing (?bot): finds the guard, kills it, opens the last door, beats the big boss and leaves.  Not used in normal play. */
const BOT = /(^|[?&#])bot\b/.test(location.search + location.hash), BOT_DT = 1 / 30; let _botT = 0;
const botCfg = { turn: 7, err: 0.035, react: 0.25, skill: 1 };   // turn rate (rad/s), aim noise (rad), reaction delay (s)
const botS = { field: new Int16Array(MW * MH), fieldT: 0, goal: null, strafe: 1, strafeT: 0, seen: new Map(), lastPos: V3(0, 0, 0), stuckT: 0, unstick: 0, dmg: 0, lastHp: 100 };
function botTargets() {
  const out = [], P = player.pos;
  const add = (pos, y, r, e, boss) => { const d = Math.hypot(pos.x - P.x, pos.z - P.z); if (d < 34 && losClear(P.x, P.z, pos.x, pos.z)) out.push({ pos, y, d, e, boss }); };
  for (const e of infected) if (!e.dead && e.hp > 0 && (e.state === 'chase' || e.state === 'attack' || Math.hypot(e.pos.x - P.x, e.pos.z - P.z) < 7)) add(e.pos, 1.5 * (e.sc || 1), 0.5, e);   // only fight what is coming for you
  for (const s of skitters) if (s.hp > 0 && !s.dying) add(s.pos, (s.g ? s.g.position.y : 0) + 0.5, 0.4, s);
  for (const s of huggers) if (s.hp > 0 && !s.dead) add(s.pos, (s.h || 0.8), 0.4, s);
  for (const s of sloughs) if (s.hp > 0 && !s.dead) add(s.pos, 1.1, 0.5, s);
  for (const o of oddities) add(o.pos, oddBody(o).c.y, 0.5, o);
  for (const s of shellbacks) if (s.hp > 0 && !s.dead) add(s.pos, 1.3, 0.5, s);
  if (gStage === 'mid' && !brute.dead && !brute.asleep) add(brute.pos, 1.7, 1, brute, true);
  if (gStage === 'mid' && fog.active && !fog.dead) add(fog.pos, 0.9, 1, fog, true);
  if (gStage === 'main' && !boss.dead && !boss.dormant && cineT <= 0) { const p = isWorm ? V3(worm.hx, 0, worm.hz) : boss.pos; add(p, isWorm || isMany ? 1.0 : isDragon || isLevi ? 1.3 : 2.4, 2, boss, true); }
  out.sort((a, b) => a.d - b.d); return out;
}
function botGoal() {
  if (hugOn) return null;
  const P = player.pos;
  if (player.hp < 55) { let best = null, bd = 1e9; for (const p of pickups) if (p.alive && (p.kind || 'med') === 'med') { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < bd) { bd = d; best = p; } } if (best && bd < 45) return { x: best.x, z: best.z }; }
  const near = (f, lim) => { let best = null, bd = lim; for (const p of pickups) if (p.alive && f(p.kind || 'med')) { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < bd) { bd = d; best = p; } } return best && { x: best.x, z: best.z }; };
  if (wst.mag + wst.ammo.bullets < 40) { const a = near(k => k !== 'med' && !k.startsWith('w'), 40); if (a) return a; }
  { const a = near(k => k.startsWith('w') && !wst.owned[k.slice(1)], 22); if (a) return a; }
  if (gStage === 'mid') {
    if (!brute.dead) return { x: brute.pos.x, z: brute.pos.z };
    if (fog.active && !fog.dead) return { x: fog.pos.x, z: fog.pos.z };
    if (!doorState.open) return null;
    return cellCenter(RX, REACT.z0 + 1);                      // walk through the opened door into the reactor / bossless exit
  }
  if (boss.dead) return EXIT ? cellCenter(EXIT.cx, EXIT.cz) : cellCenter(RX, REACT.z1 + 3);   // on through the forward hatch
  return { x: boss.pos.x, z: boss.pos.z };
}
function botThink(dt) {
  const P = player.pos, S = botS;
  if (player.hp < S.lastHp) S.dmg += S.lastHp - player.hp; S.lastHp = player.hp;
  const tg = botTargets(), t0 = tg[0];
  // aim
  let aimOK = false;
  if (t0) {
    const dx = t0.pos.x - P.x, dz = t0.pos.z - P.z, dy = t0.y - 1.7, dist = Math.hypot(dx, dz) || 1e-3;
    const seen = S.seen.get(t0.e) ?? 0; S.seen.set(t0.e, seen + dt);
    if (seen >= botCfg.react) {
      const wantYaw = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * botCfg.err * 2, wantPitch = Math.atan2(dy, dist) + (Math.random() - 0.5) * botCfg.err * 2;
      const ey = ((wantYaw - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI, ep = wantPitch - player.pitch, mx = botCfg.turn * dt;
      player.yaw += Math.max(-mx, Math.min(mx, ey)); player.pitch += Math.max(-mx, Math.min(mx, ep));
      const dd = Math.max(dist, 2.5); aimOK = Math.abs(ey) * dd < (t0.boss ? 1.2 : 0.5) && Math.abs(ep) * dd < (t0.boss ? 1.5 : 0.6);
    }
  } else { S.seen.clear(); player.pitch *= 0.9; }
  // weapons: the strongest owned weapon that has ammo for the situation
  const pick = t0 && (t0.boss || t0.d < 9) ? (wst.owned.plasma && wst.ammo.cells >= 2 ? 'plasma' : wst.owned.shotgun && wst.ammo.shells >= 1 && t0.d < 14 ? 'shotgun' : 'rifle') : 'rifle';
  if (pick !== wst.cur && wst.swT <= 0 && !wst.pend) { const ok = pick === 'rifle' ? (wst.mag > 0 || wst.ammo.bullets > 0) : true; if (ok) switchTo(pick); }
  if (wst.cur === 'rifle' && wst.mag <= 0 && wst.ammo.bullets > 0 && wst.reloadT <= 0 && !wst.pend) { if (typeof startReload === 'function') startReload(); }
  mouseDown = !!(t0 && aimOK && t0.d < (wst.cur === 'shotgun' ? 13 : 24));
  // movement
  keys.clear();
  let dir = null;
  if (t0 && t0.boss) {                       // boss fight: keep distance and strafe
    const ax = P.x - t0.pos.x, az = P.z - t0.pos.z, ad = Math.hypot(ax, az) || 1; S.strafeT -= dt; if (S.strafeT <= 0) { S.strafe = Math.random() < 0.5 ? 1 : -1; S.strafeT = 0.8 + Math.random() * 1.2; }
    const want = t0.boss ? (isWidow || isHellcat ? 10 : 9) : 9;
    const k = ad < want - 1.5 ? 1 : ad > want + 3 ? -1 : 0;
    dir = { x: ax / ad * k + (-az / ad) * S.strafe * 0.8, z: az / ad * k + (ax / ad) * S.strafe * 0.8 };
  } else {
    S.fieldT -= dt; const g = botGoal();
    if (g) { if (!S.goal || S.fieldT <= 0 || Math.hypot(S.goal.x - g.x, S.goal.z - g.z) > 3) { S.goal = g; S.fieldT = 0.6; bfs(Math.floor(g.x / CS), Math.floor(g.z / CS), S.field); } }
    const cx = Math.floor(P.x / CS), cz = Math.floor(P.z / CS); let best = S.field[cz * MW + cx], bx = -1, bz = -1;
    if (g && best > 0) for (const [dx, dz] of dirs4) { const a = cx + dx, b = cz + dz; if (G(a, b) !== 0) continue; const d = S.field[b * MW + a]; if (d < best) { best = d; bx = a; bz = b; } }
    if (bx >= 0) { const c = cellCenter(bx, bz); dir = { x: c.x - P.x, z: c.z - P.z }; }
    else if (g && Math.hypot(g.x - P.x, g.z - P.z) > 0.5) dir = { x: g.x - P.x, z: g.z - P.z };   // same cell as the goal: walk straight to it
    if (dir) { keys.add('ShiftLeft'); }
    if (!t0 && dir) { const L = Math.hypot(dir.x, dir.z) || 1; const aw = Math.atan2(-dir.x, -dir.z), ey = ((aw - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; const mx = botCfg.turn * dt; player.yaw += Math.max(-mx, Math.min(mx, ey)); keys.add('ShiftLeft'); }
  }
  // stuck handling
  S.stuckT += dt; if (S.stuckT > 1.5) { S.stuckT = 0; if (Math.hypot(P.x - S.lastPos.x, P.z - S.lastPos.z) < 0.6 && dir) S.unstick = 0.7; S.lastPos.set(P.x, P.y, P.z); }
  if (S.unstick > 0) { S.unstick -= dt; dir = { x: Math.random() - 0.5, z: Math.random() - 0.5 }; }
  if (dir) { const L = Math.hypot(dir.x, dir.z); if (L > 1e-3) { const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw), f = (dir.x * fx + dir.z * fz) / L, r = (dir.x * rx + dir.z * rz) / L; if (f > 0.3) keys.add('KeyW'); else if (f < -0.3) keys.add('KeyS'); if (r > 0.3) keys.add('KeyD'); else if (r < -0.3) keys.add('KeyA'); } }
}
function updatePlayer(dt) {
  if (player.hp <= 0) { player.pitch = lerp(player.pitch, -0.5, dt * 2); return; }
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  let mx = 0, mz = 0;
  if (keys.has('KeyW')) mz += 1; if (keys.has('KeyS')) mz -= 1; if (keys.has('KeyD')) mx += 1; if (keys.has('KeyA')) mx -= 1;
  const len = Math.hypot(mx, mz);
  if (len > 0) {
    webT = Math.max(0, webT - dt); const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') || dashW ? 10.2 : 6.6) * (webT > 0 ? 0.45 : 1);
    player.pos.x += (fx * mz + rx * mx) / len * sp * dt; player.pos.z += (fz * mz + rz * mx) / len * sp * dt; player.bob += dt * sp * 1.5;
    if (Math.floor(player.bob / 3.1) !== _stepN) { _stepN = Math.floor(player.bob / 3.1); sfx.step(INF, sp > 8 ? 1 : 0); }
  }
  resolve(player.pos, 0.4); collectPickups();
  if (!boss.dead && !boss.dormant && (!isWorm || worm.emerge > 0.5)) { const bx = player.pos.x - boss.pos.x, bz = player.pos.z - boss.pos.z, bd = Math.hypot(bx, bz) || 1e-3; if (bd < 1.5) { player.pos.x = boss.pos.x + bx / bd * 1.5; player.pos.z = boss.pos.z + bz / bd * 1.5; } }
  if (gStage === 'mid' && !brute.dead) { const bx = player.pos.x - brute.pos.x, bz = player.pos.z - brute.pos.z, bd = Math.hypot(bx, bz) || 1e-3; if (bd < 1.6) { player.pos.x = brute.pos.x + bx / bd * 1.6; player.pos.z = brute.pos.z + bz / bd * 1.6; } }
  player.cd -= dt;
  if (mouseDown && player.cd <= 0) tryFire();
}

function poseBoss(dt, t) {
  poseFog(dt, t); poseBrute(dt, t);   // the mid-boss exists on every stage; posing it here (before the worm/many early return) fixed an invisible BRUTE on stages 2+
  if (isTitan) { root.visible = false; poseTitan(dt, t); return; } if (isBaron) { root.visible = false; poseBaron(dt, t); return; } if (isLevi) { root.visible = false; poseLevi(dt, t); return; } if (isDragon) { root.visible = false; poseDragon(dt, t); return; } if (isWorm) { root.visible = false; poseWorm(dt, t); return; } if (isMany) { root.visible = false; poseMany(dt, t); return; } if (isWidow) { root.visible = false; poseWidow(dt, t); return; } if (isChoir) { root.visible = false; poseChoir(dt, t); return; } if (isWarden) { root.visible = false; poseWarden(dt, t); return; } if (isHellcat) { root.visible = false; poseHellcat(dt, t); return; }
  const enr = boss.hp < boss.max * 0.5 && !boss.dead;
  walkBlend = lerp(walkBlend, boss.moving ? 1 : 0, 1 - Math.exp(-dt * 4));
  const W = enr ? 6.2 : 5.0, A = 0.42;
  walkPhase += dt * W * walkBlend;
  groundMat.uniforms.uScroll.value = 0;
  root.visible = !boss.dormant;
  const dp = deathPhase(boss.deathT), de = dp.fall * 0.35, roarK = Math.max(dp.roar, boss.roarOv || 0);
  root.position.set(boss.pos.x + (Math.random() - 0.5) * 0.02 * shake + (Math.random() - 0.5) * 0.05 * roarK, dp.fall * 0.3, boss.pos.z + (Math.random() - 0.5) * 0.02 * shake + (Math.random() - 0.5) * 0.05 * roarK);
  root.rotation.set(-dp.fall * 1.5, boss.yaw, 0, 'YXZ');
  hips.position.set(0, lerp(1.04 + Math.sin(t * 1.7) * 0.012 + Math.abs(Math.sin(walkPhase)) * 0.06 * walkBlend - 0.02 * walkBlend, 0.42, de), 0);
  hips.rotation.y = Math.sin(walkPhase) * 0.1 * walkBlend; hips.rotation.z = Math.cos(walkPhase) * 0.04 * walkBlend;

  tgt.set(player.pos.x, 1.5, player.pos.z);
  head.getWorldPosition(tmp); const hp0 = tmp.clone();
  const dh = localDir(hp0, tgt);
  const yawT = Math.atan2(dh.x, dh.z), pitchT = Math.atan2(dh.y, Math.hypot(dh.x, dh.z));
  const k5 = 1 - Math.exp(-dt * 5), k4 = 1 - Math.exp(-dt * 4);
  headYaw = lerp(headYaw, clamp(yawT, -1.0, 1.0), k5); headPitch = lerp(headPitch, clamp(pitchT, -0.5, 0.6) + de * 0.5 + roarK * 0.75, k5);
  gunYaw = lerp(gunYaw, clamp(yawT * 0.85, -0.5, 0.5), k4); gunPitch = lerp(gunPitch, clamp(pitchT * 0.9, -0.35, 0.45) - de * 0.6, k4);
  torsoYaw = lerp(torsoYaw, clamp(yawT * 0.2, -0.3, 0.3), 1 - Math.exp(-dt * 2));

  const breathe = Math.sin(t * 1.9);
  recoil = Math.max(0, recoil - dt * 4.5); flashT = Math.max(0, flashT - dt * 9); shake = Math.max(0, shake - dt * 5);
  torso.rotation.set(TILT + 0.03 * breathe + 0.05 * walkBlend * Math.abs(Math.sin(walkPhase)) - recoil * 0.05 + de * 0.55 - roarK * 0.55, torsoYaw - Math.sin(walkPhase) * 0.12 * walkBlend, 0);
  torso.rotation.order = 'YXZ';
  chest.scale.set(1 + 0.015 * breathe, 1 + 0.01 * breathe, 1 + 0.02 * breathe);
  torso.updateMatrixWorld(true);
  const invT = tmpQ.copy(torso.quaternion).invert();
  eul.set(-headPitch, headYaw, 0, 'YXZ'); head.quaternion.copy(invT).multiply(tmpQ2.setFromEuler(eul));
  eul.set(-gunPitch, gunYaw, 0, 'YXZ'); aim.quaternion.copy(invT).multiply(tmpQ2.setFromEuler(eul));
  aim.position.set(0.1, 0.78, 0.56);

  gunRoot.position.z = -0.16 * recoil * recoil;
  if (flashT > 0) {
    muzzleAnchor.getWorldPosition(flash.position); flash.visible = true;
    const s = (0.9 + Math.random() * 0.4) * (0.4 + flashT) * 1.6; flash.scale.set(s, s, 1); flashLight.position.copy(flash.position); flashLight.intensity = 18 * flashT;
  } else { flash.visible = false; flashLight.intensity = 0; }
  const charge = boss.charging ? 1 : 0;
  gunLight.intensity = 0.8 + 0.25 * Math.sin(t * 6) + recoil * 3 + charge * 4;

  scene.updateMatrixWorld(true);
  for (const a of arms) {
    a.anchor.getWorldPosition(tmp); torso.worldToLocal(tmp);
    ik2(a.shoulder, tmp, ARM_L1, ARM_L2, a.pole, a.el, a.end);
    a.up.set(a.shoulder, a.el); a.fo.set(a.el, tmp); a.elbow.position.copy(a.el);
  }
  legs.forEach((l, i) => {
    hipAnchors[i].getWorldPosition(tmp); root.worldToLocal(tmp); hipPos.copy(tmp);
    const ph = walkPhase + (i === 0 ? 0 : Math.PI);
    const dz = Math.cos(ph) * A * walkBlend, lift = Math.max(0, -Math.sin(ph)) * 0.26 * walkBlend;
    footTarget.set(l.base.x, lift, l.base.z + dz); l.foot.position.copy(footTarget);
    ankle.set(footTarget.x, footTarget.y + 0.24, footTarget.z - 0.02);
    ik2(hipPos, ankle, THIGH, SHIN, l.pole, l.el, l.end);
    l.th.set(hipPos, l.el); l.sh.set(l.el, ankle); l.knee.position.copy(l.el);
  });

  const ts = (1 + walkBlend * 0.6 + (enr ? 0.5 : 0));
  for (const tt of tentacles) { tt.wave = tt.wave0 * (1 - de * 0.85); tt.update(t * ts); }
  const gm = (1 - dp.fall * 0.9) * 0.7, boost = boss.hit * 2.2 + (enr ? 0.7 : 0) + charge * 1.2 + roarK * 3.2;
  for (const g of glowMats) g.m.emissiveIntensity = (g.base * (0.86 + 0.14 * Math.sin(t * 2.6 + g.ph) + (Math.random() < 0.01 ? -0.3 : 0)) + boost) * gm;
  muzzleDiscMat.emissiveIntensity = (3.6 * (0.8 + 0.2 * Math.sin(t * 9)) + flashT * 6 + charge * 6) * gm;
  mouthMat.emissiveIntensity = (0.9 + 0.3 * Math.sin(t * 2.2) + boss.hit * 1.5) * gm;
  jaw.rotation.x = 0.22 + 0.12 * Math.sin(t * 2.3) + 0.06 * Math.sin(t * 5.1) + flashT * 0.15 + de * 0.55 + charge * 0.25;

  key.position.set(boss.pos.x - 3.5, 6, boss.pos.z + 5); key.target.position.set(boss.pos.x, 0, boss.pos.z);
  underGlow.position.set(boss.pos.x, 0.25, boss.pos.z + 0.4);
}
function animate() { requestAnimationFrame(animate); step(); }
let _botFrame = 0;
function step() {
  if (BAKE) return;
  const raw = BOT ? BOT_DT : Math.min(clock.getDelta(), 0.05), t = BOT ? (_botT += BOT_DT) : clock.elapsedTime, now = performance.now();
  timeU.value = t;
  const playing = !movie && state === 'play' && (BOT || locked || softLock || now - beginT < 700);
  if (state === 'play' && !playing && !movie) {            // paused (pointer lock released)
    $('startTitle').textContent = 'PAUSED'; $('startMsg').textContent = 'Click to resume.'; $('bStart').textContent = 'RESUME'; $('bNew').style.display = $('bLoad').style.display = 'none'; show('start', true); mouseDown = false; railT = 0;
  }
  if (playing && $('start').classList.contains('show')) show('start', false);   // the mouse arrived late (first frames are slow): drop the PAUSED screen
  const sim = playing || state === 'over';
  const slow = boss.dead && boss.deathT < 0.5 ? 0.4 : 1, dt = sim ? raw * slow : 0;
  if (playing) playTime += dt;
  if (cineT > 0 && state === 'play') {
    if (playing) cineT += raw;
    if (cineT > 0.7 && !cin.r1) { cin.r1 = true; camShake = 1; flashA = 0.9; flashRGB = BINTRO.f1;
      if (isWorm) { sfx.boom(1.3); sfx.roar(true); wormDirt(worm.hx, worm.hz, 46, true); } else if (isMany) { sfx.roar(false, BOSS_VOICE.many); sfx.voice('brood', 'die', 1.0); sfx.thud(); } else sfx.roar(true, BOSS_VOICE[BK] || 1); }
    if (cineT > 3.2 && !cin.r2) { cin.r2 = true; sfx.boss(); flashA = 0.4; flashRGB = BINTRO.f2; camShake = 0.9;
      if (isWorm) { wormDirt(worm.hx, worm.hz, 30, true); sfx.boom(1.0); } else if (isMany) { ma.strike = 0.3; sfx.boom(1.1); wormDirt(boss.pos.x, boss.pos.z, 34, true); } }
    if (cineT > 0.7 && cineT < 3.3) camShake = Math.max(camShake, 0.28);
    if (cineT > CINE) { cineT = 0; boss.attackT = 1.8; }
  }

  /* ---- game update */
  if (playing) {
    if (cineT <= 0) { if (BOT) botThink(dt); updatePlayer(dt); }
    else { player.yaw = lerpAngle(player.yaw, Math.atan2(-(boss.pos.x - player.pos.x), -(boss.pos.z - player.pos.z)), 1 - Math.exp(-dt * 3)); player.pitch = lerp(player.pitch, isWorm ? (cineT < 1.6 ? -0.32 : 0.32) : isMany ? 0.26 : 0.12, 1 - Math.exp(-dt * 3)); }
    updateSecrets(dt); updateRoute(dt); if (cineT <= 0) popT -= dt; if (!boss.dead && popT <= 0) popManager();
  }
  if (sim) { if (player.boost > 0 && cineT <= 0) { player.boost -= dt; if (player.boost <= 0) { player.boost = 0; toast('DOUBLE DAMAGE ENDED', 1400); } } updateDrops(dt); updateStains(dt); updateBlood(dt); roarTick(dt); updateBoss(dt); updateBrute(dt); updateFog(dt); updateInfected(dt, t); updateSkitters(dt, t); updateHuggers(dt, t); updateSloughs(dt, t); updateOddities(dt, t); updateShellbacks(dt, t); updateProjectilesGame(dt); }
  if (playing && exitT <= 0) keepInside();
  if (state === 'play' && player.hp <= 0) { overT -= raw; if (overT <= 0) endGame(false); }
  if (state === 'play' && boss.dead && boss.deadTime > 1.0) {
    if (!lastDoor && EXIT) { lastDoor = true; openExit(); }
    else if (!lastDoor) { lastDoor = true; grid[DOOR.cz * MW + DOOR.cx] = 0; doorState.open = true; doorState.t = 0; doorState.mesh.visible = true; sfx.thud(); camShake = 0.6; toast('THE LAST DOOR IS OPEN', 2600); }
    else if (EXIT) { if (Math.floor(player.pos.x / CS) === EXIT.cx && player.pos.z < (EXIT.cz + 1) * CS - 0.2) leaveDeck(); }
    else if (player.pos.z > (DOOR.cz + 1) * CS) endGame(true);   // a deck with no room for a hatch (custom maps): go back the way you came
  }
  if (state === 'play' && gStage === 'mid' && brute.dead && brute.deadTime > 1.2 && fogDone() && !doorState.open) { doorState.open = true; doorState.t = 0; grid[DOOR.cz * MW + DOOR.cx] = 0; addScore(2000); sfx.thud(); camShake = 0.5; toast(SD.bossless ? 'THE LAST DOOR IS OPEN' : 'REACTOR DOOR UNLOCKED'); }
  if (state === 'play' && gStage === 'mid' && doorState.open && inRectW(player.pos, REACT)) { if (SD.bossless) leaveDeck(); else startMain(); }
  updateExit(dt);

  /* ---- camera */
  const moving = (keys.has('KeyW') || keys.has('KeyA') || keys.has('KeyS') || keys.has('KeyD')) && playing;
  camera.position.set(player.pos.x, (player.hp > 0 ? 1.7 : 0.7) + (moving ? Math.sin(player.bob) * 0.035 : 0) + ride.dip, player.pos.z);
  camShake = Math.max(0, camShake - raw * 2.2); camera.position.x += (Math.random() - 0.5) * camShake * 0.12; camera.position.y += (Math.random() - 0.5) * camShake * 0.12;
  kickP *= Math.exp(-raw * 6.5); kickR *= Math.exp(-raw * 7); camera.rotation.set(Math.min(1.5, player.pitch + kickP), player.yaw, player.hp > 0 ? kickR : 0.5);
  { const tf = cineT > 0 ? 60 - 12 * Math.min(1, cineT / 4.2) : BASE_FOV; camera.fov = lerp(camera.fov, tf, 1 - Math.exp(-raw * 3)); if (Math.abs(camera.fov - tf) > 0.02) camera.updateProjectionMatrix(); }
  vm.visible = cineT <= 0; document.body.classList.toggle('cine', cineT > 0); $('cineBars').classList.toggle('on', cineT > 0); $('bossCard').classList.toggle('on', cineT > 1.4 && cineT < 4.3);
  flashA = Math.max(0, flashA - raw * 1.6); $('flash').style.background = 'rgb(' + flashRGB + ')'; $('flash').style.opacity = flashA.toFixed(3);
  vmKick = Math.max(0, vmKick - raw * 8); vmFlashT = Math.max(0, vmFlashT - raw * 18);
  updateWeapons(dt, t);
  vm.position.set(0.27 + (moving ? Math.sin(player.bob * 0.5) * 0.008 : 0), -0.215 + (moving ? Math.abs(Math.sin(player.bob)) * 0.012 : 0), -0.52 + vmKick * 0.06);   // (held a little high: the status bar covers the bottom)
  vm.rotation.x = vmKick * 0.07;
  vm.position.y += wOffY; vm.rotation.x += wRotX; vm.rotation.z = wRotZ;
  { const e = updateShotFx(dt); vm.position.z += 0.17 * e; vm.position.y += 0.075 * e; vm.rotation.x += 0.48 * e; vm.rotation.z += 0.13 * e * slam.side; }
  vmBolt.position.z = -0.07 + Math.min(1, vmKick * 1.6) * 0.05; vmHeat.emissiveIntensity = 0.5 + vmKick * 3.5 + Math.sin(t * 3) * 0.15;
  vmFlash.visible = vmFlashT > 0; vmFlash.material.rotation = Math.random() * 6; vmLight.intensity = vmFlashT * 6;

  /* ---- boss pose (shared creature rig) */
  const enr = boss.hp < boss.max * 0.5 && !boss.dead;
  poseBoss(dt, t);

  /* ---- transient effects */
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]; s.t += raw * (s.rate || 6); if (s.v) { s.s.position.addScaledVector(s.v, raw); s.v.y -= (s.g || 0) * raw; s.v.multiplyScalar(1 - raw * 1.2); } s.s.scale.setScalar(s.size * (1 + s.t * (s.grow == null ? 0.8 : s.grow))); s.s.material.opacity = Math.max(0, 1 - s.t);
    if (s.t >= 1) { scene.remove(s.s); s.s.material.dispose(); sparks.splice(i, 1); }
  }
  for (let i = tracers.length - 1; i >= 0; i--) { const r = tracers[i]; r.t += raw; if (r.t > 0.05) { scene.remove(r.m); tracers.splice(i, 1); } }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.t += raw * 3.2; if (r.t < 0) { r.m.visible = false; continue; } r.m.visible = true; const s = 1 + r.t * 5; r.m.scale.set(s, s, 1); r.m.material.opacity = Math.max(0, 1 - r.t);
    if (r.t >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); rings.splice(i, 1); }
  }

  /* ---- HUD */
  statusBar(raw);
  dmgA = Math.max(0, dmgA - raw * 1.6);
  $('dmg').style.opacity = Math.min(1, dmgA + (player.hp < 30 && player.hp > 0 ? 0.25 + 0.1 * Math.sin(t * 6) : 0));
  const cur = gStage === 'mid' ? brute : boss;
  $('bossFill').style.width = (gStage === 'main' && cineT > 0 ? Math.min(1, Math.max(0, (cineT - 1.4) / 2.2)) * 100 : cur.hp / cur.max * 100).toFixed(1) + '%';
  $('bossBar').classList.toggle('enr', gStage === 'mid' ? (brute.hp < brute.max * 0.4 || brute.state === 'stun') : enr);
  $('hpFill').style.width = player.hp + '%'; $('arFill').style.width = (player.armor || 0) + '%'; $('armorRow').style.display = player.armor > 0 ? '' : 'none'; const bs = Math.ceil(player.boost || 0); $('boostRow').style.display = bs > 0 ? '' : 'none'; if (bs > 0) $('boostRow').textContent = 'DOUBLE DAMAGE  ' + Math.floor(bs / 60) + ':' + String(bs % 60).padStart(2, '0'); $('me').classList.toggle('low', player.hp < 30);
  comboT = Math.max(0, comboT - dt); if (comboT <= 0) combo = 0;
  infPulse(t); musicTick(); $('statTxt').textContent = `LEVEL ${STAGE}  /  SCORE ${score}${combo > 1 ? '  x' + (1 + Math.min(combo - 1, 5) * 0.2).toFixed(1) : ''}  /  HOSTILES ${aliveInfected() + skitters.length + huggers.length + sloughs.length + shellbacks.length + oddities.length}  /  KILLS ${kills}`;
  $('boss').style.opacity = (gStage === 'mid' ? !brute.asleep : !boss.dormant) ? 1 : 0;

  updateWorld(dt, t); drawMap(); updateObjective();
  if (!BOT || (_botFrame++ % 45) === 0) composer.render();
}
glueInit();
initWorld();
animate();

/* ------------------------------------------------------------- game glue */
let popT = 14;
function toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms); }
/* every monster with a throat bellows: when it first sees you, and again and again while the fight lasts. The pitch is its size. */
const BOSS_VOICE = { creature: 1, worm: 0.65, many: 0.9, widow: 1.7, choir: 1.3, warden: 1.2, hellcat: 1.4, dragon: 0.78, levi: 0.5, baron: 0.45, titan: 0.55 }, MID_VOICE = [0.95, 0.7, 1.45, 1.15, 1.9, 0.6];
function midCry(big) { if (MK !== 5) { bellow(MID_VOICE[MK] || 1, big); return; } if (big) sfx.klaxon(); else sfx.servo(); camShake = Math.max(camShake, big ? 0.7 : 0.35); }
let roarT = 6;
function bellow(p, big) { sfx.roar(big, p); camShake = Math.max(camShake, big ? 0.9 : 0.6); roarT = 9 + Math.random() * 6; }
function roarTick(dt) {
  dg.roarT = Math.max(0, (dg.roarT || 0) - dt);
  if (cineT > 0 || player.hp <= 0) return;
  const bossUp = gStage === 'main' && !boss.dormant && !boss.dead, midUp = gStage === 'mid' && !brute.dead && !brute.asleep, fogUp = gStage === 'mid' && fog.active && !fog.dead && fog.st !== 'sleep';
  if (!bossUp && !midUp && !fogUp) return;
  roarT -= dt; if (roarT > 0) return;
  if (bossUp) { bellow(BOSS_VOICE[BK] || 1, true); if (isDragon) dg.roarT = 1.8; if (isLevi) lv.roarT = 1.6; } else if (midUp) midCry(false); else bellow(0.55, false);
}
function wakeBrute() { const B = brute; if (!B.asleep) return; B.asleep = false; setBruteState('roar', 1.0); midCry(true); toast('SOMETHING WOKE UP'); playMovie(MID_MOVIE[MK]); }
function popManager() {
  return;   // finite enemy count: nothing respawns
  const main = gStage === 'main', cap = Math.round((main ? 14 : 11) * DIFFS[diffKey].cap), skCap = Math.round((main ? 7 : 4) * DIFFS[diffKey].cap); popT = main ? 9 : 13;
  if (aliveInfected() < cap) { const c = pickFarCell(12, 45); if (c) { const r = Math.random(); spawnInfected(r < 0.5 ? 'walker' : r < 0.8 ? 'runner' : 'spitter', c); } }
  if (skitters.length < skCap && Math.random() < 0.6) { const c = pickFarCell(12, 45); if (c) spawnSkitter(c); }
}
/* kind: [last stage with all of them, first stage with none] */
const RETIRE = { infected: [7, 13], skitter: [9, 15], cube: [12, 20], slough: [14, 24], hugger: [18, 28], fairy: [20, 30], eye: [26, 36] };
const stillAround = kind => { const r = RETIRE[kind]; return r ? Math.max(0, Math.min(1, (r[1] - STAGE) / (r[1] - r[0]))) : 1; };
const SUCCESSORS = [['angler', 3], ['drowned', 4], ['mirror', 3], ['gutsnake', 3], ['eggmother', 3], ['hatch', 9], ['tumor', 4], ['wire', 4], ['sandleech', 4], ['rockmaw', 4], ['herd', 9], ['tick', 4], ['swarm', 4], ['dripper', 4], ['lasher', 5], ['stitch', 3], ['rotten', 5], ['splitter', 4], ['crawler', 5], ['bird', 4], ['blister', 4], ['nurse', 6], ['stalker', 6], ['turret', 4], ['crab', 5], ['shellback', 7], ['maw', 5], ['eye', 4], ['fairy', 5], ['hugger', 8], ['slough', 6]];   // newest first
function resetWorld() {
  steam.left = 0; steam.haze = 0; steam.wait = 4; for (const p of steam.puffs) p.sp.visible = false; if (steam.veil) steam.veil.style.opacity = 0;
  resetExit(); resetRoute(); grid[DOOR.cz * MW + DOOR.cx] = 2; doorState.open = false; lastDoor = false; doorState.t = 0; doorState.mesh.visible = true; doorState.mesh.position.y = 0;
  if (LIFT && location.hash === '#lift') {   // try-out: start just before the lift, with the lock that leads to it already undone
    for (const w of switches) if (w.key === 'a') { w.done = true; w.lamp.emissive.setHex(0x30ff70); w.glow.color.setHex(0x30ff70); }
    for (const g of gates) if (g.key === 'a') { grid[g.cz * MW + g.cx] = 0; g.mesh.visible = false; }
    player.pos.set((LIFT.x + 0.5) * CS, 0, (LIFT.low + 6) * CS); safeAt = null; player.yaw = 0;
  }
  for (const b of barrels) if (!b.alive) { b.alive = true; b.hp = 10; b.g.visible = true; addProp(b.x, b.z, 0.4); }
  fires.length = 0;
  bossDrops.length = 0; for (const q of goreMarks.splice(0)) { scene.remove(q.m); q.m.material.dispose(); } clearBlood();
  placeLoot(); for (let i = pickups.length - 1; i >= 0; i--) { pickups[i].fly = null; if (pickups[i].drop) { scene.remove(pickups[i].g); pickups.splice(i, 1); } else { pickups[i].alive = true; pickups[i].g.visible = true; } }
  resetWeapons();
  trail.length = 0;
  for (const e of infected) scene.remove(e.g); infected.length = 0;
  bfs(Math.floor(player.pos.x / CS), Math.floor(player.pos.z / CS), flow);
  const cells = spawnCells.slice().sort(() => Math.random() - 0.5);
  const kinds = ['walker', 'walker', 'runner', 'spitter', 'walker', 'runner', 'walker', 'spitter', 'runner', 'walker', 'walker', 'runner'];
  const bl = !!SD.bossless, cnt = {};   // how many of each small monster this stage would have with all of them around
  cnt.infected = bl ? Math.min(24, Math.round((6 + STAGE * 2) * 1.5)) : Math.min(12, 6 + STAGE * 2);   // stages without a boss are about the crowd
  cnt.skitter = bl ? Math.min(8, 4 + STAGE) : Math.min(4, 2 + STAGE);
  cnt.hugger = STAGE >= HUG_FROM ? Math.min(8, 2 + Math.floor((STAGE - HUG_FROM) / 2)) : 0;
  cnt.slough = STAGE >= SLOUGH_FROM ? Math.min(6, 1 + Math.floor((STAGE - SLOUGH_FROM) / 2)) : 0;
  cnt.shellback = STAGE >= SHELLBACK_FROM ? Math.min(4, 1 + Math.floor((STAGE - SHELLBACK_FROM) / 3)) : 0;
  for (const kind in ODD_FROM) { const from = ODD_FROM[kind], per = ODD[kind].think ? 10 : 6, top = kind === 'fairy' ? 5 : kind === 'maw' || !ODD[kind].think ? 3 : 2; cnt[kind] = STAGE >= from ? Math.min(top, (kind === 'fairy' ? 2 : 1) + Math.floor((STAGE - from) / per)) : 0; const D = ODD[kind]; if (D.top) cnt[kind] = Math.min(D.top, cnt[kind]); if (D.pack) cnt[kind] *= D.pack; }   // pack animals come in threes, the giants alone
  // the early ones thin out and disappear; newer ones take their places
  let gone = 0;
  for (const kind in RETIRE) { const n = Math.round(cnt[kind] * stillAround(kind)); gone += cnt[kind] - n; cnt[kind] = n; }
  let room = Math.round(gone * 0.75);   // the newcomers hit harder, so not quite one for one
  for (let added = 1; room > 0 && added;) { added = 0; for (const [kind, max] of SUCCESSORS) if (room > 0 && cnt[kind] > 0 && cnt[kind] < max && stillAround(kind) === 1) { cnt[kind]++; room--; added++; } }
  // there are far more kinds than a maze has room for: each stage fields its own mix, always including its two newest arrivals
  const budget = Math.round(Math.min(36, 12 + STAGE * 0.6)), shuffle = k => hash(STAGE * 37 + Object.keys(ODD_FROM).indexOf(k) * 11);
  const giants = ['queen', 'firstborn', 'throne'].filter(k => cnt[k] > 0).sort((a, b) => shuffle(a) - shuffle(b));
  for (const k of giants.slice(STAGE >= 45 ? 2 : 1)) cnt[k] = 0;   // one giant a stage, two near the very end
  const live = Object.keys(ODD_FROM).filter(k => cnt[k] > 0), newest = live.slice().sort((a, b) => ODD_FROM[b] - ODD_FROM[a]).slice(0, 2);
  let room2 = budget;
  for (const k of [...newest, ...live.filter(k => !newest.includes(k)).sort((a, b) => shuffle(a) - shuffle(b))]) { cnt[k] = Math.min(cnt[k], room2); room2 -= cnt[k]; }
  if (LATE) { cnt.infected = 4; cnt.skitter = Math.min(cnt.skitter, 2); }   // the old pair has retired by now; a few MK-II elites take the field
  if (HORDE > 1) for (const k in cnt) if (!['queen', 'firstborn', 'throne'].includes(k)) cnt[k] = Math.round(cnt[k] * HORDE);
  if (ROBO) { for (const k in cnt) cnt[k] = 0; cnt.scrap = Math.min(16, 8 + Math.floor(STAGE / 3)); }
  let nx = 0;
  const place = (n, fn) => { for (let i = 0; i < n; i++) for (let tries = 0; tries < 12; tries++) { const c = cells[nx++]; if (!c) return; if (fn(cellCenter(c[0], c[1]), i) !== null) break; } };
  place(cnt.infected, (c, i) => { spawnInfected(kinds[i % kinds.length], c); });
  place(cnt.skitter, c => { spawnSkitter(c); });
  place(cnt.hugger, c => { spawnHugger(c); });
  place(cnt.slough, c => { spawnSlough(c); });
  place(cnt.shellback, c => { spawnShellback(c); });
  for (const kind in ODD_FROM) place(cnt[kind], c => spawnOdd(kind, c));   // spawnOdd says null where a MAW has no wall
  dens.forEach(([x, z], i) => { if (ROBO) spawnOdd('scrap', cellCenter(x, z)); else spawnInfected(i % 2 ? 'walker' : 'runner', cellCenter(x, z)); });   // waiting behind the gates
  popT = 14;
}
function updateObjective() {
  let t;
  if (gStage === 'main') t = boss.dead ? (EXIT ? 'THE FORWARD HATCH IS OPEN // MOVE ON' : 'THE LAST DOOR IS OPEN // GO BACK SOUTH') : 'DESTROY ' + BNAME + ' // IT BLOCKS THE LAST DOOR';
  else if (doorState.open) t = SD.bossless ? 'THE LAST DOOR IS OPEN // GO NORTH' : 'REACTOR DOOR UNLOCKED // GO NORTH';
  else if (brute.dead && !fogDone()) t = 'KILL THE FOG // IT STILL GUARDS THE DOOR';
  else if (brute.dead) t = 'THE PATH IS CLEAR';
  else if (ROUTE && brute.asleep && nextSwitch()) t = goalText(nextSwitch());
  else if (TWIN) t = (brute.asleep ? 'REACH THE LAST DOOR // ' : 'KILL BOTH // ') + MIDNAME + ' AND THE FOG GUARD IT';
  else if (brute.asleep) t = 'REACH THE LAST DOOR // ' + MIDNAME + ' GUARDS IT';
  else t = 'KILL THE ' + MIDNAME + ' // IT GUARDS THE DOOR';
  const o = $('obj'); if (o.textContent !== t) o.textContent = t;
}
function glueInit() {}
/* surface hidden errors on screen so a missing monster can be diagnosed */
window.addEventListener('error', e => { try { toast('ERROR: ' + String(e.message).slice(0, 90), 8000); } catch (_) {} });
renderer.debug.onShaderError = (gl, prog, vs, fs) => { try { toast('SHADER ERROR (see console)', 10000); } catch (_) {} };

window.__fps = { ride, LIFT, tn, tank, callScrap, wrecks, relayShot, secZone, zoneCols, steam, steamBurst, gates, switches, hellfx, dust, lv, exit: () => ({ EXIT, exitT }), oddities, spawnOdd, wd, ch, mid, brute, dg, fog, damageFog,  secrets, openSecret, bRoot, get gStage() { return gStage; }, hatches, ma, worm, updateWorm, get cineT() { return cineT; }, set cineT(v) { cineT = v; }, get barrels() { return barrels; }, explodeBarrel, renderer, losClear, solidAt, summonCeiling, fireNova, get score() { return score; }, addScore, DIFFS, setDiff, endGame, wst, WEAPONS, switchTo, tryFire, giveAll() { wst.owned.shotgun = wst.owned.plasma = true; wst.ammo.shells = 20; wst.ammo.cells = 60; hudKey = ''; }, bolts, makeLoot, pickups, damageBrute, brute, infected, spawnInfected, killInfected, grid, flow, doorState, pickups, wakeBrute, startMain, resetWorld, get gStage() { return gStage; }, boss, player, skitters, huggers, spawnHugger, INF, sloughs, spawnSlough, shellbacks, spawnShellback, hc, get hugOn() { return hugOn; }, shootPlayer, spawnSkitter, begin, damageBoss, hurtPlayer, get state() { return state; }, camera, scene, CS, MW, MH, cellCenter, HALL, REACT };

/* =========================================================================
   SPRITE BAKE  (open fps.html?bake)  -- renders the 3D creatures into 8-direction sprite atlases for the 2D version
   ========================================================================= */
if (BAKE) {
  const SRV = 'http://localhost:5511', DIRS = 8;
  const CFG = {
    walker: { cw: 192, ch: 160, ppu: 62, m: 0.06 }, runner: { cw: 192, ch: 128, ppu: 62, m: 0.06 }, spitter: { cw: 160, ch: 192, ppu: 62, m: 0.06 },
    skitter: { cw: 96, ch: 72, ppu: 100, m: 0.05 }, brute: { cw: 224, ch: 224, ppu: 50, m: 0.1 }, boss: { cw: 224, ch: 240, ppu: 50, m: 0.1 },
  };
  window.__CFG = CFG;
  const bakeBg = new THREE.Color(0, 0, 0); scene.fog = null;
  const bc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60); bc.position.set(0, 0, 14);
  const bl = [new THREE.DirectionalLight(0xfff2e6, 3.8), new THREE.HemisphereLight(0xc8d0ff, 0x4a3848, 2.0), new THREE.DirectionalLight(0xa890ff, 1.2)];
  bl[0].position.set(-4, 5, 8); bl[2].position.set(5, 2, -6); for (const l of bl) scene.add(l);
  const hideAll = () => { for (const c of scene.children) if (!bl.includes(c)) c.visible = false; };
  const c2 = document.createElement('canvas'), x2 = c2.getContext('2d', { willReadFrequently: true });
  function grab(cw, ch) { c2.width = cw; c2.height = ch; x2.clearRect(0, 0, cw, ch); x2.drawImage(renderer.domElement, 0, 0, cw, ch); return x2.getImageData(0, 0, cw, ch); }
  function shoot(kind, cam) {
    const { cw, ch, ppu, m } = CFG[kind];
    if (renderer.domElement.width !== cw || renderer.domElement.height !== ch) renderer.setSize(cw, ch, false);
    if (!cam) { bc.left = -cw / ppu / 2; bc.right = cw / ppu / 2; bc.top = ch / ppu - m; bc.bottom = -m; bc.updateProjectionMatrix(); }
    scene.background = bakeBg.set(0x000000); renderer.render(scene, cam || bc); const A = grab(cw, ch).data.slice();
    scene.background = bakeBg.set(0xffffff); renderer.render(scene, cam || bc); const B = grab(cw, ch);
    const o = B.data; let any = 0;
    for (let i = 0; i < o.length; i += 4) {
      const al = 1 - ((o[i] - A[i]) + (o[i + 1] - A[i + 1]) + (o[i + 2] - A[i + 2])) / 765;
      if (al < 0.03) { o[i] = o[i + 1] = o[i + 2] = o[i + 3] = 0; continue; }
      const k = Math.min(1, al); o[i] = Math.min(255, A[i] / k); o[i + 1] = Math.min(255, A[i + 1] / k); o[i + 2] = Math.min(255, A[i + 2] / k); o[i + 3] = Math.round(k * 255); any++;
    }
    return { img: B, any };
  }
  async function send(name, canvas, meta) {
    const blob = await new Promise(r => canvas.toBlob(r, 'image/webp', 0.92));
    await fetch(SRV + '/' + name + '.webp', { method: 'POST', body: blob });
    await fetch(SRV + '/' + name + '.json', { method: 'POST', body: JSON.stringify(meta) });
    return blob.size;
  }
  /* rows: array of {name, cols:[setup(c) ...] } ; setup(theta) poses the creature for a view angle (theta = entity yaw) */
  async function bakeKind(kind, rows) {
    const { cw, ch } = CFG[kind], atlas = document.createElement('canvas'); atlas.width = cw * DIRS; atlas.height = ch * rows.length;
    const ax = atlas.getContext('2d'); const meta = { ...CFG[kind], dirs: DIRS, rows: rows.map(r => r.name), cols: rows.map(r => r.n || DIRS) };
    let empty = 0;
    for (let ri = 0; ri < rows.length; ri++) {
      const R = rows[ri], n = R.n || DIRS;
      for (let ci = 0; ci < n; ci++) {
        R.pose(R.n ? ci : ci, R.n ? 0 : -ci * Math.PI * 2 / DIRS);
        const { img, any } = shoot(kind); if (!any) empty++;
        ax.putImageData(img, ci * cw, ri * ch);
      }
      if (ri % 2 === 1) await new Promise(r => setTimeout(r, 0));
    }
    const size = await send(kind, atlas, meta); return { kind, size, empty, w: atlas.width, h: atlas.height };
  }
  const T0 = 2.0;
  /* ---- lizards */
  function lizRows(kind) {
    hideAll(); const e = spawnInfected(kind, { x: 0, z: 0 }); e.g.visible = true; e.speed = 0; e.pos.set(0, 0, 0);
    const P = (th, o) => { e.yaw = th; e.mv = o.mv || 0; e.ph = o.ph || 0; e.atk = o.atk || 0; e.dead = !!o.dyT; e.dyT = o.dyT || 0; e.aggr = o.aggr || 0; e.state = o.aggr ? 'chase' : 'patrol'; e.flash = 0; poseHuman(e, T0, 0.0001); };
    const ph4 = [0, Math.PI / 2, Math.PI, Math.PI * 1.5], atk = kind === 'spitter' ? [0.45, 0.92] : [0.28, 0.6], deaths = [0.06, 0.22, 0.4, 0.62, 0.95];
    const rows = [];
    ph4.forEach((ph, i) => rows.push({ name: 'walk' + i, pose: (c, th) => P(th, { mv: 1, ph, aggr: 1 }) }));
    rows.push({ name: 'idle', pose: (c, th) => P(th, { aggr: 0 }) });
    atk.forEach((a, i) => rows.push({ name: 'atk' + i, pose: (c, th) => P(th, { atk: a, aggr: 1 }) }));
    rows.push({ name: 'death', n: deaths.length, pose: (c) => P(-Math.PI / 2, { dyT: deaths[c] }) });
    return { rows, e };
  }
  /* ---- skitter */
  function skRows() {
    hideAll(); const g = skTemplate.clone(true); scene.add(g); g.visible = true; g.scale.setScalar(1);
    const hips = [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('hip' + i)), ups = [0, 1, 2, 3, 4, 5].map(i => g.getObjectByName('up' + i)), jaw = g.getObjectByName('jaw');
    const P = (th, o) => { g.position.set(0, 0.08 + (o.hop || 0), 0); g.rotation.set(o.roll || 0, th, o.flip ? Math.PI : 0, 'YXZ'); const ph = o.ph; for (let i = 0; i < 6; i++) { const sd = ups[i].userData.side, p = ph + (i % 2 ? Math.PI : 0) + i * 0.7; hips[i].rotation.y = (sd > 0 ? -1 : 1) * ((i % 3) - 1) * 0.5 + Math.sin(p) * 0.4; ups[i].rotation.z = -sd * Math.max(0, Math.cos(p)) * 0.45; } jaw.rotation.x = o.jaw || 0.3; };
    const rows = [0, 1.6, 3.1, 4.7].map((ph, i) => ({ name: 'walk' + i, pose: (c, th) => P(th, { ph, hop: i % 2 ? 0.03 : 0 }) }));
    rows.push({ name: 'bite', pose: (c, th) => P(th, { ph: 1, hop: 0.15, jaw: 0.9 }) });
    rows.push({ name: 'death', n: 2, pose: (c) => P(-Math.PI / 2, { ph: 2, roll: c ? 0 : 0, flip: c === 1, jaw: 0.9 }) });
    return { rows };
  }
  /* ---- brute */
  function bruteRows() {
    hideAll(); bRoot.visible = true; gStage = 'mid'; const B = brute; B.pos.set(0, 0, 0); B.dead = false; B.deathT = 0; B.hit = 0; B.asleep = false; B.armIdx = 0;
    const P = (th, o) => { B.yaw = th; B.dead = !!o.dt; B.deathT = o.dt || 0; B.state = o.st || 'approach'; B.blend = o.mv || 0; B.t = o.t || 0; B.dur = o.dur || 1; const sp = (o.st === 'charge' ? 12 : 4.8) * (o.mv || 0); B.phase = (o.ph || 0) - 1 * sp; for (let k = 0; k < 2; k++) poseBrute(1, T0); };
    const rows = [0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((ph, i) => ({ name: 'walk' + i, pose: (c, th) => P(th, { mv: 0.8, ph }) }));
    rows.push({ name: 'windup', pose: (c, th) => P(th, { st: 'windup', t: 0.55, dur: 0.55 }) });
    rows.push({ name: 'swipe', pose: (c, th) => P(th, { st: 'swipe', t: 0.13, dur: 0.22 }) });
    rows.push({ name: 'charge0', pose: (c, th) => P(th, { st: 'charge', mv: 1, ph: 0 }) });
    rows.push({ name: 'charge1', pose: (c, th) => P(th, { st: 'charge', mv: 1, ph: Math.PI }) });
    const misc = [() => P(-Math.PI / 2, { dt: 0.12 }), () => P(-Math.PI / 2, { dt: 0.36 }), () => P(-Math.PI / 2, { dt: 0.62 }), () => P(-Math.PI / 2, { dt: 0.85 }), () => P(-Math.PI / 2, { dt: 1 }), () => P(0, { st: 'roar' }), () => P(0, { st: 'stun' })];
    rows.push({ name: 'misc', n: misc.length, pose: (c) => misc[c]() });
    return { rows };
  }
  /* ---- boss */
  function wormRows() {
    hideAll(); boss.dormant = false; boss.dead = false; boss.deathT = 0; boss.hit = 0; boss.hp = boss.max; worm.g.visible = true; worm.hx = 0; worm.hz = 0; worm.tx = 0; worm.tz = 10; player.pos.set(0, 0, 10);
    const P = (em, lean, ph, st, dt) => { boss.dead = !!dt; boss.deathT = dt || 0; worm.emerge = em; worm.lean = lean; worm.phase = ph; worm.st = st || 'exposed'; poseWorm(0.0001, 0); };
    const rows = [0, 1, 2, 3].map(i => ({ name: 'walk' + i, pose: () => P(1, 0.35 + 0.1 * Math.sin(i * 1.6), i * 0.9) }));
    rows.push({ name: 'bite', pose: () => P(1, 1.25, 1.2) });
    const d = [0.5, 0.2, 0.0]; rows.push({ name: 'death', n: 4, pose: (c) => P(Math.max(0.05, 1 - c * 0.3), 0.2 + c * 0.6, 2, 'exposed', 0) });
    return { rows };
  }
  function manyRows() {
    hideAll(); boss.dormant = false; boss.dead = false; boss.deathT = 0; boss.hit = 0; boss.hp = boss.max; boss.pos.set(0, 0, 0); boss.yaw = 0; boss.moving = false; ma.g.visible = true; ma.sink = 0; ma.arms.forEach(a => { a.dead = false; a.thr = 0; }); player.pos.set(0, 0, 10);
    const P = (ph, raise, strike, dt, mouth) => { boss.dead = !!dt; boss.deathT = dt || 0; ma.sink = dt || 0; ma.phase = ph; ma.raise = raise; ma.strike = strike; ma.mouth = mouth || 0.2; poseMany(0.0001, 0); };
    const rows = [0, 1.3, 2.6, 3.9].map((ph, i) => ({ name: 'walk' + i, pose: () => P(ph, 0, 0, 0, 0.2) }));
    rows.push({ name: 'bite', pose: () => P(1, 1, 0, 0, 1) });
    rows.push({ name: 'death', n: 4, pose: (c) => P(1, 0, 0, 0.2 + c * 0.25, 1) });
    return { rows };
  }
  function bossRows() {
    hideAll(); gStage = 'main'; brute.dead = false; root.visible = true; boss.dormant = false; boss.pos.set(0, 0, 0); boss.hp = boss.max; boss.dead = false; boss.hit = 0; boss.deathT = 0; boss.roarOv = 0; boss.charging = false;
    const P = (th, o) => {
      boss.yaw = th; boss.dead = !!o.dt; boss.deathT = o.dt || 0; boss.roarOv = o.roar || 0; boss.charging = !!o.charge; boss.moving = !!o.mv; recoil = o.recoil || 0; flashT = o.flash || 0; shake = 0;
      player.pos.set(Math.sin(th) * 10, 0, Math.cos(th) * 10); headYaw = gunYaw = torsoYaw = 0; headPitch = gunPitch = 0;
      walkBlend = o.mv ? 1 : 0; walkPhase = o.ph || 0; for (let k = 0; k < 2; k++) { walkPhase = o.ph || 0; poseBoss(0.0001, T0); }
    };
    const rows = [0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((ph, i) => ({ name: 'walk' + i, pose: (c, th) => P(th, { mv: 1, ph }) }));
    rows.push({ name: 'idle', pose: (c, th) => P(th, {}) });
    rows.push({ name: 'shoot', pose: (c, th) => P(th, { recoil: 1, flash: 1 }) });
    rows.push({ name: 'charge', pose: (c, th) => P(th, { charge: true }) });
    const misc = [() => P(0, { roar: 1 }), () => P(-Math.PI / 2, { dt: 0.12 }), () => P(-Math.PI / 2, { dt: 0.36 }), () => P(-Math.PI / 2, { dt: 0.62 }), () => P(-Math.PI / 2, { dt: 0.85 }), () => P(-Math.PI / 2, { dt: 1 })];
    rows.push({ name: 'misc', n: misc.length, pose: (c) => misc[c]() });
    return { rows };
  }
  const kitFor = { walker: () => lizRows('walker'), runner: () => lizRows('runner'), spitter: () => lizRows('spitter'), skitter: skRows, brute: bruteRows, boss: bossRows, worm: wormRows, many: manyRows };
  window.__bakeProbe = (kind) => {   // bounding box of the first pose, in world units
    const { rows } = kitFor[kind](); rows[0].pose(0, 0); const b = new THREE.Box3(); for (const c of scene.children) if (c.visible && !c.isLight) b.expandByObject(c);
    return { min: b.min.toArray().map(v => +v.toFixed(2)), max: b.max.toArray().map(v => +v.toFixed(2)) };
  };
  window.__bakeOne = async (kind) => { const { rows } = kitFor[kind](); return await bakeKind(kind, rows); };
  window.__bakePreview = (kind, ri, ci, full) => { const { rows } = kitFor[kind](); const R = rows[ri]; R.pose(ci, R.n ? 0 : -ci * Math.PI * 2 / DIRS); const { img } = shoot(kind); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); const u = c.toDataURL('image/png'); return full ? u : u.length; };
  CFG.weapons = { cw: 400, ch: 300, ppu: 1, m: 0 };
  window.__bakeWeapons = async () => {
    hideAll(); camera.visible = true; vm.visible = true; camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.aspect = 4 / 3; camera.fov = 72; camera.updateProjectionMatrix();
    vm.position.set(0.27, -0.25, -0.52); vm.rotation.set(0, 0, 0); vmLight.intensity = 0;
    const ids = ['rifle', 'shotgun', 'plasma'], rows = [];
    for (const id of ids) for (const fire of [0, 1]) rows.push({ id, fire });
    const { cw, ch } = CFG.weapons, atlas = document.createElement('canvas'); atlas.width = cw * 2; atlas.height = ch * 3; const ax = atlas.getContext('2d');
    ids.forEach((id, ri) => [0, 1].forEach(fire => {
      gunRifle.visible = id === 'rifle'; gunShotgun.visible = id === 'shotgun'; gunPlasma.visible = id === 'plasma'; vmFlash.visible = !!fire; vmFlash.scale.setScalar(0.5);
      const { img } = shoot('weapons', camera); ax.putImageData(img, fire * cw, ri * ch);
    }));
    return await send('weapons', atlas, { cw, ch, rows: ids });
  };

  /* ---- model viewer (open fps.html#bakeview): rotate the real 3D models */
  if (location.hash.includes('view')) {
    document.querySelectorAll('body > *').forEach(n => { if (n !== renderer.domElement.parentElement && n.tagName !== 'SCRIPT') n.style.display = 'none'; }); document.querySelectorAll('#stage > *').forEach(n => { if (n !== renderer.domElement) n.style.display = 'none'; });
    renderer.domElement.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block'; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const ui = document.createElement('div'); ui.style.cssText = 'position:fixed;left:0;right:0;top:0;padding:14px;z-index:9;font:12px -apple-system,sans-serif;color:#e8dccd;display:flex;gap:8px;flex-wrap:wrap;align-items:center;background:linear-gradient(#14110fdd,transparent)';
    document.body.appendChild(ui);
    const names = { boss: 'CREATURE-01', worm: 'DUNE WORM', many: 'MANY-ARM', brute: 'BRUTE', runner: 'HOUND', spitter: 'SPORE', walker: 'BROOD', skitter: 'SKITTER' }, info = document.createElement('div'); info.style.cssText = 'position:fixed;left:14px;bottom:14px;color:#8d8072;font:12px sans-serif;z-index:9';
    info.textContent = 'drag: rotate / wheel: zoom'; document.body.appendChild(info);
    const vc = new THREE.PerspectiveCamera(38, 1, 0.1, 100); let cur = 'boss', mode = 'walk', ang = 0.6, pitch = 0.18, dist = 10, auto = true, cy = 1.5, kit = null, tt = 0, bounds = 4;
    const mkb = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'background:#1d1916;color:#e8dccd;border:1px solid #332c26;border-radius:999px;padding:6px 14px;cursor:pointer'; b.onclick = fn; ui.appendChild(b); return b; };
    function select(k) { cur = k; kit = kitFor[k](); const b = new THREE.Box3(); kit.rows[0].pose(0, 0); for (const c of scene.children) if (c.visible && !c.isLight) b.expandByObject(c); const sz = b.getSize(new THREE.Vector3()); bounds = Math.max(sz.y, sz.x, sz.z); cy = (b.min.y + b.max.y) / 2; dist = bounds * 2.1; scene.background = new THREE.Color(0x14110f); tt = 0; }
    Object.keys(names).forEach(k => mkb(names[k], () => select(k)));
    ui.appendChild(document.createTextNode(' | ')); ['walk', 'attack', 'death'].forEach(m => mkb(m.toUpperCase(), () => { mode = m; tt = 0; }));
    mkb('AUTO ROTATE', () => { auto = !auto; });
    let drag = false, lx = 0, ly = 0; addEventListener('pointerdown', e => { if (e.target === renderer.domElement) { drag = true; lx = e.clientX; ly = e.clientY; auto = false; } }); addEventListener('pointerup', () => { drag = false; });
    addEventListener('pointermove', e => { if (!drag) return; ang -= (e.clientX - lx) * 0.01; pitch = Math.max(-0.3, Math.min(1.1, pitch + (e.clientY - ly) * 0.006)); lx = e.clientX; ly = e.clientY; });
    addEventListener('wheel', e => { dist = Math.max(bounds, Math.min(bounds * 5, dist * (1 + e.deltaY * 0.001))); }, { passive: true });
    select('boss'); let last = performance.now();
    (function loop() {
      requestAnimationFrame(loop); const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; tt += dt; if (auto) ang += dt * 0.5;
      const rows = kit.rows, walk = rows.filter(r => r.name.startsWith('walk')), atk = rows.filter(r => r.name.startsWith('atk') || r.name === 'swipe' || r.name === 'windup' || r.name === 'bite' || r.name === 'shoot'), dth = rows.find(r => r.name === 'death' || r.name === 'misc');
      const th = 0;
      if (mode === 'walk' && walk.length) walk[Math.floor(tt * 6) % walk.length].pose(0, th);
      else if (mode === 'attack' && atk.length) atk[Math.floor(tt * 2.5) % atk.length].pose(0, th);
      else if (dth) { const n = dth.n || 8, c = Math.min(n - 1, Math.floor((tt % 5) * 2.4)); dth.pose(Math.min(c, (dth.n || 1) - 1), -Math.PI / 2); }
      else rows[0].pose(0, th);
      renderer.setSize(innerWidth, innerHeight, false); vc.aspect = innerWidth / innerHeight; vc.updateProjectionMatrix();
      const dd = dist * Math.max(1, 1.1 / vc.aspect); vc.position.set(Math.sin(ang) * Math.cos(pitch) * dd, cy + Math.sin(pitch) * dd, Math.cos(ang) * Math.cos(pitch) * dd); vc.lookAt(0, cy, 0);
      scene.background = new THREE.Color(0x14110f); renderer.render(scene, vc);
    })();
  }
  window.__bakeReady = true;
}

if (MK) { const sm = $('startMsg'); if (sm) sm.textContent = sm.textContent.replace(/BRUTE/g, MIDNAME); }
if (SD.bossless) { const sm = $('startMsg'); if (sm && STAGE === 1) sm.textContent = 'The ship is overrun. Find the last door. A ' + MIDNAME + ' guards it and the door stays shut until it falls. Medkits sit in dead ends. Head shots hurt more.'; else if (sm) sm.textContent = 'A new deck, a bigger crowd. Find the last door. A ' + MIDNAME + ' guards it. Your weapons and ammo carry over.'; }

if (ROBO) { const sm = $('startMsg'); if (sm) sm.textContent = 'MACHINE DECK. The maintenance units have turned. ' + (SD.bossless ? 'A four-legged gun walker guards the last door: break line of sight when its cannons spin.' : 'A walker guards the door, and something far bigger waits behind it.'); }

window.__bot = { step, think: botThink, goal: botGoal, S: botS, cfg: botCfg, get on() { return BOT; } };

if (/credits/.test(location.hash) && !CUSTOM) runCredits({});
if (!BOT) for (const n of [ROBO && 'scrap', MID_MOVIE[MK], BOSS_MOVIE[BK], TWIN && 'fog', ...(ROBO ? [] : CRAWL_MOVIES), ...(ROBO ? [] : Object.entries(ODD_MOVIE).filter(([k]) => STAGE >= ODD_FROM[k]).map(([, n]) => n))]) if (n && !movieSeen(n)) loadMovie(n);
setTimeout(() => document.body.classList.add('fxon'), 500);   // the flashy screens start moving once everything is built

installClipper(() => ({ state, win: endWin, kills, hp: player.hp, barrels: barrels.filter(b => !b.alive).length, big: [brute.dead, boss.dead, fog.dead && fog.active] }));
if (window.__fps) window.__fps.clip = { startClip, clipBlob, stopClip, installClipper };
