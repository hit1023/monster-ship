/* Set dressing for decks that are not the ship: a cargo WAREHOUSE (tall, container stacks and pallet racks) and the GROUND outside (open night sky,
   rock and containers, floodlights).  The grid and the collision stay exactly as they are; this only decides what a wall cell looks like. */
import * as THREE from 'three';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a, b) => a + rnd() * (b - a);

function tex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function grain(x, ox, oy, w, h, n, a) {
  for (let i = 0; i < n; i++) { x.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`; const s = rr(1, 3.5); x.fillRect(ox + rnd() * w, oy + rnd() * h, s, s); }
}
function blot(x, px, py, r, color) { const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }

/* one side of a shipping container: corrugation, frame, stencil, rust.  Drawn pale, tinted per instance. */
function containerTex() {
  return tex(512, 384, (x, W, H) => {
    x.fillStyle = '#b4b4b4'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < W; i += 28) { x.fillStyle = 'rgba(0,0,0,.38)'; x.fillRect(i, 0, 9, H); x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(i + 12, 0, 6, H); }
    grain(x, 0, 0, W, H, 2600, 0.12);
    for (let i = 0; i < 16; i++) blot(x, rnd() * W, rr(H * 0.55, H), rr(14, 60), 'rgba(96,44,14,.55)');
    for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(80,36,12,.35)'; x.fillRect(rnd() * W, rnd() * H * 0.5, rr(2, 5), rr(20, 120)); }
    x.fillStyle = 'rgba(30,30,32,.95)'; x.fillRect(0, 0, W, 20); x.fillRect(0, H - 20, W, 20); x.fillRect(0, 0, 18, H); x.fillRect(W - 18, 0, 18, H);
    x.fillStyle = 'rgba(245,240,225,.85)'; x.font = '900 46px Impact, sans-serif'; x.fillText('MS-CARGO', 46, 92); x.font = '700 30px monospace'; x.fillText('HZD 07 / 4471', 48, 130);
    x.strokeStyle = 'rgba(245,240,225,.7)'; x.lineWidth = 5; x.strokeRect(W - 120, H - 110, 70, 62);
  });
}
function crateTex() {
  return tex(256, 256, (x, W, H) => {
    x.fillStyle = '#8a7250'; x.fillRect(0, 0, W, H); grain(x, 0, 0, W, H, 1500, 0.1);
    x.fillStyle = 'rgba(40,26,12,.75)'; for (let i = 0; i < H; i += 52) x.fillRect(0, i, W, 5);
    x.lineWidth = 20; x.strokeStyle = 'rgba(60,42,22,.95)'; x.strokeRect(10, 10, W - 20, H - 20); x.beginPath(); x.moveTo(20, 20); x.lineTo(W - 20, H - 20); x.stroke();
    x.fillStyle = 'rgba(20,14,8,.8)'; x.font = '900 34px Impact, sans-serif'; x.fillText('FRAGILE', 62, 70);
  });
}
/* floor atlases: four tiles side by side, one picked per cell by the deck builder */
function concreteAtlas() {
  return tex(2048, 512, (x) => {
    for (let i = 0; i < 4; i++) {
      const o = i * 512; x.fillStyle = ['#6e6c68', '#66645f', '#716e68', '#625f5a'][i]; x.fillRect(o, 0, 512, 512); grain(x, o, 0, 512, 512, 5000, 0.08);
      for (let k = 0; k < 7; k++) blot(x, o + rr(40, 470), rr(40, 470), rr(20, 90), 'rgba(18,14,10,.45)');
      x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(o, 0, 512, 4); x.fillRect(o, 0, 4, 512);
      if (i === 1) { x.fillStyle = 'rgba(226,180,30,.85)'; x.fillRect(o + 40, 0, 26, 512); grain(x, o + 40, 0, 26, 512, 250, 0.3); }
      if (i === 3) for (let k = 0; k < 9; k++) { x.save(); x.translate(o + 60 + k * 46, 430); x.rotate(0.7); x.fillStyle = k % 2 ? '#1c1a18' : '#c89a18'; x.fillRect(-14, -46, 28, 92); x.restore(); }
    }
  });
}
function dirtAtlas() {
  return tex(2048, 512, (x) => {
    for (let i = 0; i < 4; i++) {
      const o = i * 512; x.fillStyle = ['#6a4f3b', '#634935', '#70553f', '#5d4533'][i]; x.fillRect(o, 0, 512, 512);
      for (let k = 0; k < 26; k++) blot(x, o + rr(60, 450), rr(60, 450), rr(20, 60), rnd() < 0.5 ? 'rgba(30,18,10,.32)' : 'rgba(170,130,96,.18)');
      grain(x, o, 0, 512, 512, 7000, 0.12);
      for (let k = 0; k < 90; k++) { const px = o + rr(8, 500), py = rr(8, 500), r = rr(2, 9); x.fillStyle = 'rgba(20,12,8,.6)'; x.beginPath(); x.arc(px + 2, py + 2, r, 0, 7); x.fill(); x.fillStyle = rnd() < 0.5 ? '#8a6e56' : '#77604c'; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); }
      if (i === 2) for (const dx of [150, 330]) for (let y = 0; y < 512; y += 30) { x.fillStyle = 'rgba(24,14,8,.45)'; x.fillRect(o + dx, y, 46, 16); }   // tyre tracks
    }
  });
}
/* the night outside: stars, a ringed planet, a far ridge on the horizon */
function skyTex() {
  return tex(2048, 1024, (x, W, H) => {
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#04060e'); g.addColorStop(0.34, '#0c1330'); g.addColorStop(0.47, '#4a2b3a'); g.addColorStop(0.5, '#8a4a34'); g.addColorStop(0.53, '#24140f'); g.addColorStop(1, '#0a0605');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 2200; i++) { const y = rnd() * H * 0.46, a = rr(0.25, 1) * (1 - y / (H * 0.5)); x.fillStyle = `rgba(215,228,255,${a})`; const s = rnd() < 0.03 ? 3 : 1.4; x.fillRect(rnd() * W, y, s, s); }
    for (let i = 0; i < 26; i++) blot(x, rr(0, W), rr(H * 0.08, H * 0.36), rr(60, 190), rnd() < 0.5 ? 'rgba(90,60,150,.10)' : 'rgba(60,110,160,.08)');
    const planet = (px, py, r) => {
      blot(x, px, py, r * 1.9, 'rgba(255,170,110,.22)');
      const p = x.createLinearGradient(px - r, py - r, px + r, py + r); p.addColorStop(0, '#f0c49a'); p.addColorStop(0.45, '#a45a3c'); p.addColorStop(0.8, '#2a1418');
      x.fillStyle = p; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
      x.strokeStyle = 'rgba(230,200,170,.55)'; x.lineWidth = 7; x.beginPath(); x.ellipse(px, py, r * 1.75, r * 0.36, -0.32, 0, 7); x.stroke();
    };
    planet(1500, 330, 92); blot(x, 420, 250, 40, 'rgba(230,240,255,.9)');
    for (const [base, col, amp] of [[512, '#1c1016', 62], [526, '#120a0c', 40]]) {
      x.fillStyle = col; x.beginPath(); x.moveTo(0, H);
      for (let i = 0; i <= 64; i++) x.lineTo(i * 32, base - (i === 0 || i === 64 ? amp * 0.4 : rnd() * amp));
      x.lineTo(W, H); x.fill();
    }
  });
}

export function floorTexture(kind) { seed = 11; return kind === 'warehouse' ? concreteAtlas() : dirtAtlas(); }

const flameTex = () => tex(128, 128, (x) => { blot(x, 64, 84, 44, 'rgba(255,230,150,1)'); blot(x, 64, 60, 40, 'rgba(255,140,30,.85)'); blot(x, 64, 34, 28, 'rgba(230,60,10,.6)'); });
const smokeTex = () => tex(128, 128, (x) => { blot(x, 64, 64, 62, 'rgba(70,60,60,.75)'); blot(x, 46, 52, 34, 'rgba(40,34,36,.6)'); });
const skyRuin = ruin => new THREE.Color(0xffffff).lerp(new THREE.Color(0xff8a6a), ruin / 2);

/* ruin: 0 (tidy) to 2 (fallen), in small steps: fallen cargo, debris and fires grow with it, and past 1.1 the growth arrives.  Returns a tick for the fires. */
export function dressSet(kind, { scene, camera, MW, MH, CS, WH, G, fixtures, openCells, ruin = 0, epic = false, flesh = null, progress = 0 }) {
  seed = kind === 'warehouse' ? 91 : 173;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), col = new THREE.Color();
  const bags = new Map();   // geometry+material -> matrices, drawn as one instanced mesh each
  const bag = (name, geo, mat) => { if (!bags.has(name)) bags.set(name, { geo, mat, list: [], cols: [] }); return bags.get(name); };
  const put = (b, x, y, z, sx, sy, sz, ry = 0, color, rx = 0, rz = 0) => { b.list.push(new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz))); b.cols.push(color); };
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const std = o => new THREE.MeshStandardMaterial(o);

  const contM = std({ map: containerTex(), roughness: 0.62, metalness: 0.45 }); contM.bumpMap = contM.map; contM.bumpScale = 3;
  const cont = bag('cont', cube, contM), crate = bag('crate', cube, std({ map: crateTex(), roughness: 0.85 }));
  const steel = bag('steel', cube, std({ color: 0x2c2e34, roughness: 0.5, metalness: 0.8 }));
  const orange = bag('orange', cube, std({ color: 0xc8641c, roughness: 0.55, metalness: 0.5 }));
  const dark = bag('dark', cube, std({ color: 0x141318, roughness: 0.9 }));
  const drum = bag('drum', new THREE.CylinderGeometry(0.5, 0.5, 1, 14), std({ color: 0xffffff, roughness: 0.5, metalness: 0.55 }));
  const lamp = bag('lamp', cube, new THREE.MeshBasicMaterial({ toneMapped: false }));
  const COLORS = [0x9a3a2a, 0x2f5a80, 0x3f6a44, 0xb0862c, 0x74747c, 0x8a4a22], pick = a => a[(rnd() * a.length) | 0];
  const openAt = (x, z) => x >= 0 && z >= 0 && x < MW && z < MH && G(x, z) !== 1;
  const edge = (x, z) => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && openAt(x + dx, z + dz)) return true; return false; };
  const container = (cx, cz, y, h, yaw, turn = 0) => put(cont, cx + turn, y + h / 2, cz, CS - 0.04, h - 0.04, CS - 0.04, yaw, pick(COLORS));

  /* rock for the ground: a lumpy boulder, three shapes so neighbours differ */
  const rockM = tex(512, 512, (x, W, H) => {
    x.fillStyle = '#9a8476'; x.fillRect(0, 0, W, H); for (let k = 0; k < 90; k++) blot(x, rnd() * W, rnd() * H, rr(12, 70), rnd() < 0.55 ? 'rgba(40,24,18,.45)' : 'rgba(215,180,150,.3)');
    grain(x, 0, 0, W, H, 6000, 0.14); x.strokeStyle = 'rgba(30,18,12,.55)';
    for (let k = 0; k < 40; k++) { let px = rnd() * W, py = rnd() * H; x.lineWidth = rr(1, 3); x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 5; j++) { px += rr(-30, 30); py += rr(4, 34); x.lineTo(px, py); } x.stroke(); }
  }, true);
  const rocks = [0, 1, 2].map(i => {
    const g = new THREE.IcosahedronGeometry(1, 7), p = g.attributes.position, v = new THREE.Vector3(), k = rr(1.3, 2.4);
    for (let n = 0; n < p.count; n++) { v.fromBufferAttribute(p, n); const f = 1 + Math.sin(v.x * 3.1 * k + i) * Math.sin(v.y * 4.3 + i * 2) * 0.2 + Math.sin(v.z * 7.7 + v.x * 5.2) * 0.075 + Math.sin(v.x * 13 + v.y * 11 + i) * Math.sin(v.z * 12.3) * 0.045; p.setXYZ(n, v.x * f, v.y * f, v.z * f); }
    g.computeVertexNormals();
    return bag('rock' + i, g, std({ color: 0x8a7262, map: rockM, bumpMap: rockM, bumpScale: 5, roughness: 0.96, flatShading: true }));
  });

  for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
    if (G(x, z) !== 1 || !edge(x, z)) continue;
    const cx = (x + 0.5) * CS, cz = (z + 0.5) * CS, r = rnd(), yaw = ((rnd() * 4) | 0) * Math.PI / 2;
    const thin = (openAt(x, z - 1) && openAt(x, z + 1)) || (openAt(x - 1, z) && openAt(x + 1, z));   // a single row with floor both sides
    if (kind === 'warehouse') {
      if (thin ? r < 0.72 : r < 0.22) {
        const lost = 0.2 + ruin * 0.26;   // cartons gone, the whole rack emptier the worse it gets   // pallet rack: four posts, three shelves of cartons round a dark core
        put(dark, cx, 2.7, cz, 2.2, 5.4, 2.2);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(orange, cx + sx * (CS / 2 - 0.09), 2.8, cz + sz * (CS / 2 - 0.09), 0.14, 5.6, 0.14);
        for (const y of [0.12, 1.85, 3.6, 5.35]) {
          put(steel, cx, y, cz, CS - 0.1, 0.08, CS - 0.1);
          for (const s of [-1, 1]) { put(orange, cx, y - 0.03, cz + s * (CS / 2 - 0.07), CS, 0.13, 0.07); put(orange, cx + s * (CS / 2 - 0.07), y - 0.03, cz, 0.07, 0.13, CS); }
          if (y > 5) continue;
          for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const t of [-0.8, 0.45]) {
            if (rnd() < lost) continue; const w = rr(0.75, 1.15), h = rr(0.6, 1.4), d = 0.6, off = CS / 2 - 0.12 - d / 2;
            put(crate, cx + ux * off + (uz ? t + rr(-0.08, 0.2) : 0), y + 0.04 + h / 2, cz + uz * off + (ux ? t + rr(-0.08, 0.2) : 0), ux ? d : w, h, ux ? w : d, rr(-0.06 - ruin * 0.25, 0.06 + ruin * 0.25), pick([0xffffff, 0xc8b8a0, 0xa0a4b0]), 0, ruin ? rr(-0.12, 0.12) * ruin : 0);
          }
        }
      } else {   // containers stacked two high, sometimes a third pushed back
        container(cx, cz, 0, 2.75, yaw);
        if (rnd() < ruin * 0.22) put(cont, cx + rr(-0.5, 0.5), 3.9, cz + rr(-0.5, 0.5), CS * 0.85, 2.3, CS * 0.85, yaw + rr(-0.5, 0.5), pick(COLORS), rr(-0.3, 0.3), rr(-0.3, 0.3));   // the upper one has slipped
        else container(cx, cz, 2.75, 2.65, yaw);
        if (rnd() < 0.3) container(cx, cz, 5.4, 1.0, yaw); else for (let n = 0; n < 3; n++) if (rnd() < 0.6) put(crate, cx + rr(-1, 1), 5.4 + 0.42, cz + rr(-1, 1), 0.85, 0.85, 0.85, rr(0, 3), 0xffffff);
      }
    } else {
      const outer = x <= 1 || z <= 0 || x >= MW - 2 || z >= MH - 1;
      if (!outer && r < 0.34) { container(cx, cz, 0, 2.75, yaw); if (rnd() < 0.35) container(cx, cz, 2.75, 2.65, yaw); }
      else {
        const h = outer ? rr(2.6, 4.6) : rr(1.5, 2.9);
        put(rocks[(rnd() * 3) | 0], cx, h * 0.32, cz, rr(1.85, 2.1), h, rr(1.85, 2.1), rr(0, 6.3));
        put(rocks[(rnd() * 3) | 0], cx + rr(-0.6, 0.6), h * 0.9, cz + rr(-0.6, 0.6), rr(0.8, 1.3), rr(0.6, 1.2), rr(0.8, 1.3), rr(0, 6.3));
        put(dark, cx, 0.4, cz, CS - 1.7, 0.8, CS - 1.7);
      }
    }
  }

  /* small clutter against the walls: drums and loose crates, thin enough to walk past */
  for (const [x, z] of openCells) {
    for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (G(x + ux, z + uz) !== 1 || rnd() > (kind === 'warehouse' ? 0.11 : 0.15)) continue;
      const bx = (x + 0.5) * CS + ux * (CS / 2 - 0.3), bz = (z + 0.5) * CS + uz * (CS / 2 - 0.3), t = rr(-1, 1), px = bx + (uz ? t : 0), pz = bz + (ux ? t : 0);
      if (rnd() < 0.55) for (let n = 0; n < 2; n++) put(drum, px + (uz ? n * 0.55 : 0), 0.45, pz + (ux ? n * 0.55 : 0), 0.5, 0.9, 0.5, 0, pick([0x2f5a80, 0x9a3a2a, 0xb0862c, 0x5a5c60]));
      else { put(crate, px, 0.28, pz, 0.55, 0.56, 0.55, rr(-0.3, 0.3), 0xffffff); if (rnd() < 0.5) put(crate, px, 0.76, pz, 0.42, 0.4, 0.42, rr(-0.6, 0.6), 0xd8c8b0); }
    }
  }

  if (kind === 'warehouse') {
    /* roof: a dark deck, steel trusses, and the lamps that hang under them */
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(MW * CS, MH * CS), std({ color: 0x17181d, roughness: 0.9, metalness: 0.3 }));
    roof.rotation.x = Math.PI / 2; roof.position.set(MW * CS / 2, WH + 0.02, MH * CS / 2); scene.add(roof);
    for (let z = 1; z < MH; z += 2) {
      put(steel, MW * CS / 2, WH - 0.08, z * CS, MW * CS, 0.16, 0.18); put(steel, MW * CS / 2, WH - 0.62, z * CS, MW * CS, 0.1, 0.12);
      for (let x = 0; x < MW * 2; x++) put(steel, (x + 0.5) * CS / 2, WH - 0.35, z * CS, 0.07, 0.78, 0.07, 0, undefined, 0, x % 2 ? 0.8 : -0.8);
    }
    for (let x = 2; x < MW; x += 4) put(steel, x * CS, WH - 0.14, MH * CS / 2, 0.14, 0.14, MH * CS);
    const shade = bag('shade', new THREE.ConeGeometry(0.5, 0.42, 14, 1, true), std({ color: 0x2a2c30, roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide }));
    for (const f of fixtures) {
      if (rnd() < ruin * 0.22) f.type = 'dead';
      put(dark, f.x, WH - 0.45, f.z, 0.03, 0.9, 0.03); put(shade, f.x, WH - 1.05, f.z, 1, 1, 1);
      put(lamp, f.x, WH - 1.24, f.z, 0.34, 0.05, 0.34, 0, f.type === 'dead' ? 0x222222 : f.type === 'red' ? 0xff3a20 : 0xfff0c8);
    }
  } else {
    /* floodlight poles by the walls, a moon, and the sky */
    let n = 0;
    for (const [x, z] of openCells) {
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([ux, uz]) => G(x + ux, z + uz) === 1);
      if (!side || (x * 3 + z * 5) % 7) continue;
      const [ux, uz] = side, px = (x + 0.5) * CS + ux * (CS / 2 - 0.2), pz = (z + 0.5) * CS + uz * (CS / 2 - 0.2), ry = Math.atan2(-ux, -uz);
      put(steel, px, 2.3, pz, 0.14, 4.6, 0.14); put(steel, px - ux * 0.22, 4.6, pz - uz * 0.22, ux ? 0.55 : 0.8, 0.22, uz ? 0.55 : 0.8);
      put(lamp, px - ux * 0.46, 4.52, pz - uz * 0.46, 0.6, 0.14, 0.14, ry, ++n % 4 ? 0xfff2d0 : 0xff5030);
    }
    const sky = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 32), new THREE.MeshBasicMaterial({ map: skyTex(), color: skyRuin(ruin), side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
    sky.onBeforeRender = () => sky.matrixWorld.makeTranslation(camera.position.x, camera.position.y, camera.position.z); sky.matrixWorldAutoUpdate = false;
    const under = new THREE.Mesh(new THREE.PlaneGeometry(MW * CS + 60, MH * CS + 60), std({ color: 0x241710, roughness: 1 }));
    under.rotation.x = -Math.PI / 2; under.position.set(MW * CS / 2, -0.03, MH * CS / 2); scene.add(under);
    for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) if (G(x, z) === 3) under.position.y = -7.5;   // a deck with open space: the earth lies below the pit
    const moon = new THREE.DirectionalLight(0x9ab0ff, 1.5); moon.position.set(-18, 30, -10); scene.add(moon);
    const dusk = new THREE.DirectionalLight(new THREE.Color(0xff7a40).lerp(new THREE.Color(0xff4820), ruin / 2), 1.1 + ruin * 0.6); dusk.position.set(25, 8, 16); scene.add(dusk);
  }

  /* wreckage: flat scraps underfoot, and whole boxes and beams lying where they fell */
  if (ruin) {
    const chunk = bag('chunk', cube, std({ color: 0x3a3430, roughness: 0.9, metalness: 0.4 }));
    for (const [x, z] of openCells) {
      for (let n = 0; n < ruin * 3; n++) if (rnd() < 0.6) put(chunk, (x + rnd()) * CS, 0.03, (z + rnd()) * CS, rr(0.08, 0.5), rr(0.02, 0.06), rr(0.05, 0.3), rr(0, 6.3), pick([0xffffff, 0xb06030, 0x808890]));
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([ux, uz]) => G(x + ux, z + uz) === 1);
      if (!side || rnd() > ruin * 0.09) continue;
      const [ux, uz] = side, px = (x + 0.5) * CS + ux * (CS / 2 - 0.35), pz = (z + 0.5) * CS + uz * (CS / 2 - 0.35);
      if (rnd() < 0.5) put(steel, px - ux * 0.1, 1.1, pz - uz * 0.1, 0.16, 2.6, 0.16, 0, undefined, uz * 0.45, -ux * 0.45);   // a beam leaning on the wall
      else put(crate, px, 0.3, pz, 0.7, 0.65, 0.7, rr(0, 3), 0xb09878, rr(-0.5, 0.5), rr(-0.5, 0.5));
    }
  }
  if (flesh) {   // the growth climbs the cargo, above head height and along the floor
    const b = bag('flesh', flesh.geo, flesh.mat);
    for (const [x, z] of openCells) for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (G(x + ux, z + uz) !== 1 || rnd() > (ruin - 1.1) * 0.18) continue;
      const t = rr(-1.3, 1.3), sc = rr(0.3, 0.9);
      put(b, (x + 0.5) * CS + ux * CS / 2 + (uz ? t : 0), rnd() < 0.4 ? 0.1 : rr(1.6, 4.2), (z + 0.5) * CS + uz * CS / 2 + (ux ? t : 0), sc, sc * rr(0.5, 1.3), sc * 0.7, ux ? Math.PI / 2 : 0, undefined, rr(-0.4, 0.4));
    }
  }
  const fires = [];
  if (ruin || epic) {
    for (const [x, z] of openCells) {
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([ux, uz]) => G(x + ux, z + uz) === 1);
      if (!side || rnd() > 0.015 + ruin * 0.05) continue;
      const [ux, uz] = side, f = { x: (x + 0.5) * CS + ux * (CS / 2 - 0.45), z: (z + 0.5) * CS + uz * (CS / 2 - 0.45), ph: rnd() * 9, k: rr(0.7, 1.2) * (0.7 + ruin * 0.28) };
      if (fires.some(o => Math.hypot(o.x - f.x, o.z - f.z) < 6)) continue;
      fires.push(f);
    }
    const fm = new THREE.SpriteMaterial({ map: flameTex(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), sm = new THREE.SpriteMaterial({ map: smokeTex(), transparent: true, opacity: 0.32, depthWrite: false });
    for (const f of fires) {
      f.flames = [0, 1, 2].map(i => { const sp = new THREE.Sprite(fm); scene.add(sp); return sp; });
      f.smoke = [0, 1, 2].map(i => { const sp = new THREE.Sprite(sm); scene.add(sp); return sp; });
      put(dark, f.x, 0.05, f.z, 0.9, 0.1, 0.9, rr(0, 3));
    }
  }
  const lights = fires.length ? [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff6a20, 0, 12, 1.5); scene.add(l); return l; }) : [];

  for (const b of bags.values()) {
    if (!b.list.length) continue;
    const im = new THREE.InstancedMesh(b.geo, b.mat, b.list.length);
    b.list.forEach((m, i) => { im.setMatrixAt(i, m); if (b.cols[i] !== undefined) im.setColorAt(i, col.set(b.cols[i]).multiplyScalar(b === lamp ? 3 : 1)); });
    im.frustumCulled = false; scene.add(im);
  }

  /* THE LAST DOOR: a pillar of light far to the north, the way on.  From the first open deck it is a thread on the horizon; it widens and brightens all the way to the end. */
  let beacon = null;
  if (kind === 'ground') {
    const shaft = tex(64, 512, (x, W, H) => {
      const g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.32, 'rgba(90,150,200,1)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(0.68, 'rgba(90,150,200,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      const v = x.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(0,0,0,1)'); v.addColorStop(0.55, 'rgba(0,0,0,.15)'); v.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = v; x.fillRect(0, 0, W, H);   // dies away upward
    });
    const add = o => new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false, ...o });
    const wide = 1.2 + progress * progress * 9;
    beacon = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(wide, 46), add({ map: shaft, color: new THREE.Color(0xbfe4ff).multiplyScalar(0.8 + progress * 1.2) })); beam.position.y = 22;
    const glowT = tex(128, 128, (x) => blot(x, 64, 64, 63, 'rgba(190,225,255,.95)'));
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(wide * 4, wide * 2.4), add({ map: glowT, opacity: 0.35 + progress * 0.45 })); halo.position.y = 1;
    beacon.add(beam, halo); beacon.traverse(o => { o.frustumCulled = false; }); scene.add(beacon);
  }

  if (!fires.length && !beacon) return null;
  const near = [];
  return (dt, t, eye) => {
    if (beacon) { beacon.position.set(eye.x, eye.y - 1.6, eye.z - 58); beacon.children[0].scale.x = 1 + Math.sin(t * 1.7) * 0.06; }
    for (const f of fires) {
      f.d = (f.x - eye.x) ** 2 + (f.z - eye.z) ** 2;
      f.flames.forEach((sp, i) => { const w = Math.sin(t * (9 + i * 3) + f.ph + i * 2); sp.position.set(f.x + Math.sin(t * 5 + i * 2.1) * 0.12, (0.28 + i * 0.22) * f.k, f.z + Math.cos(t * 4 + i) * 0.12); sp.scale.set((0.85 - i * 0.18) * f.k, (0.9 - i * 0.12 + w * 0.14) * f.k, 1); });
      f.smoke.forEach((sp, i) => { const u = (t * 0.22 + i / 3 + f.ph) % 1; sp.position.set(f.x + u * 0.5, 0.9 * f.k + u * 3.2, f.z); sp.scale.setScalar((0.4 + u * 1.5) * f.k * Math.min(1, (1 - u) * 3)); });
    }
    near.length = 0; near.push(...fires); near.sort((a, b) => a.d - b.d);
    lights.forEach((l, i) => { const f = near[i]; if (!f) { l.intensity = 0; return; } l.position.set(f.x, 1.1, f.z); l.intensity = (9 + Math.sin(t * 13 + f.ph) * 2 + Math.sin(t * 7) * 1.5) * f.k; });
  };
}
