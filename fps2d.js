/* CREATURE-01 // 2D  --  DOOM-style raycaster using sprites baked from the 3D models */
import { stageDef, customMap, customDef, FINAL_STAGE } from './stages.js';
import { runCredits } from './credits.js';
import { track } from './telemetry.js';
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

/* ================================================================= maze (identical to the 3D version) */
const CS = 3.5, WH = 3.3, EYE = 1.65;
let MW = 23, MH = 23, CX = 11, SZ = 20, HLZ = 11;   // the map need not be square: set per stage; buffers are allocated at the maximum size
const MAXC = 64 * 64;
const grid = new Uint8Array(MAXC);
const HALL = { x0: 8, z0: 9, x1: 14, z1: 13 }, REACT = { x0: 7, z0: 1, x1: 15, z1: 5 }, SPAWN = { x0: 9, z0: 19, x1: 13, z1: 21 };
const DOOR = { cx: 11, cz: 6 };
const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const G = (x, z) => (x < 0 || z < 0 || x >= MW || z >= MH) ? 1 : grid[z * MW + x];
const cc = (cx, cz) => ({ x: (cx + 0.5) * CS, z: (cz + 0.5) * CS });
const solidAt = (x, z) => G(Math.floor(x / CS), Math.floor(z / CS)) !== 0;
let finalWin = false, STAGE = 1, SM = 1, BRAID = 0.9, carry = null, carryIn = 0, endWin = false;
const BOSSES = [{ k: 'boss', name: 'CREATURE-01', sp: 1, hp: 1 }, { k: 'worm', name: 'DUNE WORM', sp: 1.15, hp: 1.7 }, { k: 'many', name: 'MANY-ARM', sp: 1.35, hp: 2.0 }];
const CUSTOM = customMap();   // a map from the editor (#custom in the address)
let SD = CUSTOM ? customDef(CUSTOM) : stageDef(1);
const bossDef = () => BOSSES[SD.boss] || BOSSES[SD.boss % 3];   // bosses beyond the baked ones fall back until their sprites exist
const FOG = { r: 10, g: 8, b: 14 };
const setStage = n => {
  if (CUSTOM) n = Math.max(1, CUSTOM.level | 0 || 1); STAGE = n; SM = 1 + 0.18 * (n - 1); SD = CUSTOM ? customDef(CUSTOM) : stageDef(n); BRAID = SD.layout.braid || 0.9;
  { const sm = typeof document !== 'undefined' && document.getElementById('startMsg'); if (sm && sm.textContent.indexOf('Failed') < 0) sm.textContent = SD.bossless ? 'The ship is overrun. Find the last door. A BRUTE guards it and the door stays shut until it falls. Medkits sit in dead ends. Head shots hurt more.' : 'The ship is overrun. Find the BRUTE in the central hall, unlock the reactor, and kill ' + bossDef().name + '. Medkits sit in dead ends. Head shots hurt more.'; }
  Object.assign(HALL, SD.rects.hall); Object.assign(REACT, SD.rects.react); Object.assign(SPAWN, SD.rects.spawn); DOOR.cz = REACT.z1 + 1; DOOR.cx = SD.layout.rows && SD.layout.rows[DOOR.cz].indexOf('D') >= 0 ? SD.layout.rows[DOOR.cz].indexOf('D') : (REACT.x0 + REACT.x1) >> 1; MW = SD.size.w; MH = SD.size.h; CX = (SPAWN.x0 + SPAWN.x1) >> 1; SZ = (SPAWN.z0 + SPAWN.z1) >> 1; HLZ = (HALL.z0 + HALL.z1) >> 1; DOOR.cx = CX;
  const T = SD.theme; FOG.r = Math.min(80, ((T.bg >> 16) & 255) * 2.5); FOG.g = Math.min(80, ((T.bg >> 8) & 255) * 2.5); FOG.b = Math.min(80, (T.bg & 255) * 2.5);
  if (typeof retintWorld === 'function') retintWorld();
};
let mseed = 1337; const mr = () => { mseed = (mseed * 16807) % 2147483647; return (mseed - 1) / 2147483646; };
const deadEnds = [], spawnCells = [], openCells = [];
const flow = new Int16Array(MAXC), startFlow = new Int16Array(MAXC);
function bfs(cx, cz, out) {
  out.fill(9999); const q = [cx + cz * MW]; out[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % MW, z = (c / MW) | 0, d = out[c] + 1;
    for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (G(a, b) !== 0) continue; const k = b * MW + a; if (out[k] > d) { out[k] = d; q.push(k); } }
  }
}
const secrets = [], secretAt = new Set();   // hidden panels: cracked wall that gives way to a shot or a blast
function placeSecrets() {
  const b0 = startFlow, near = (r, x, z, m) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m, cand = [];
  const reach = () => { const seen = new Uint8Array(MW * MH), q = [CX + SZ * MW]; seen[q[0]] = 1; let n = 0; while (q.length) { const k = q.pop(); n++; const x = k % MW, z = (k / MW) | 0; for (const [dx, dz] of dirs4) { const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= MW || nz >= MH) continue; const kk = nz * MW + nx; if (!seen[kk] && grid[kk] === 0) { seen[kk] = 1; q.push(kk); } } } return n; };
  for (let z = 2; z < MH - 2; z++) for (let x = 2; x < MW - 2; x++) {
    if (grid[z * MW + x] !== 0 || b0[z * MW + x] < 8 || b0[z * MW + x] > 60) continue;
    if (near(HALL, x, z, 2) || near(SPAWN, x, z, 3) || near(REACT, x, z, 3)) continue;
    const no = dirs4.filter(([dx, dz]) => G(x + dx, z + dz) === 0).length; if (no >= 1 && no <= 3) cand.push([x, z, no]);
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(mr() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  cand.sort((p, q) => p[2] - q[2] + (mr() - 0.5) * 1.5);
  for (const [x, z] of cand) {
    if (secrets.length >= 2) break; if (secrets.some(q => Math.hypot(q.px - x, q.pz - z) < 8) || grid[z * MW + x] !== 0) continue; const base = reach();
    for (const [dx, dz] of dirs4) {
      const wx = x + dx, wz = z + dz; if (G(wx, wz) !== 0 || near(HALL, wx, wz, 1) || near(SPAWN, wx, wz, 2) || near(REACT, wx, wz, 2)) continue;
      const conv = []; for (const [ex, ez] of dirs4) { const cx = x + ex, cz = z + ez; if ((ex === dx && ez === dz) || G(cx, cz) !== 0) continue; conv.push(cx + cz * MW); }
      grid[z * MW + x] = 2; grid[wz * MW + wx] = 2; for (const k of conv) grid[k] = 1;
      const ok = reach() === base - 2 - conv.length; grid[z * MW + x] = 0;
      if (ok) { secretAt.add(wz * MW + wx); secrets.push({ cx: wx, cz: wz, px: x, pz: z, hp: 5, open: false }); break; }
      grid[wz * MW + wx] = 0; for (const k of conv) grid[k] = 0;
    }
  }
}
function openSecret(sc) {
  if (sc.open) return; sc.open = true; grid[sc.cz * MW + sc.cx] = 0; secretAt.delete(sc.cz * MW + sc.cx); const c = cc(sc.cx, sc.cz);
  for (let i = 0; i < 26; i++) parts.push({ x: c.x + rnd(-1, 1), z: c.z + rnd(-1, 1), y: rnd(0.2, 2.6), vx: rnd(-2, 2), vz: rnd(-2, 2), vy: rnd(0, 3), life: rnd(0.6, 1.3), tex: FX_.spark, mpp: 0.06 });
  sfx.boom(); flashA = Math.max(flashA, 0.25); flashRGB = '255,170,60'; addScore(500); toast('SECRET FOUND', 2200);
}
function secretShot(x, z) { const k = Math.floor(z / CS) * MW + Math.floor(x / CS); if (!secretAt.has(k)) return; const sc = secrets.find(q => q.cz * MW + q.cx === k); if (sc && !sc.open && --sc.hp <= 0) openSecret(sc); }
function secretBlast(x, z) { for (const sc of secrets) { const c = cc(sc.cx, sc.cz); if (!sc.open && Math.hypot(c.x - x, c.z - z) < 6) openSecret(sc); } }
function buildMaze() {
  grid.fill(1); mseed = SD.layout.seed || 1337; deadEnds.length = spawnCells.length = openCells.length = 0; secrets.length = 0; secretAt.clear();
  if (SD.layout.type === 'ascii') { SD.layout.rows.forEach((r, z) => { for (let x = 0; x < MW; x++) grid[z * MW + x] = r[x] === '#' || r[x] === '~' ? 1 : r[x] === 'D' ? 2 : 0; }); } else {
  const nnx = (MW - 1) / 2, nnz = (MH - 1) / 2, vis = new Uint8Array(nnx * nnz), open = (x, z) => { grid[z * MW + x] = 0; };
  const sx0 = nnx >> 1, stack = [[sx0, nnz - 1]]; vis[(nnz - 1) * nnx + sx0] = 1; open(2 * sx0 + 1, MH - 2);
  while (stack.length) {
    const [x, z] = stack[stack.length - 1], nb = [];
    for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (a >= 0 && b >= 0 && a < nnx && b < nnz && !vis[b * nnx + a]) nb.push([a, b, dx, dz]); }
    if (!nb.length) { stack.pop(); continue; }
    const [a, b, dx, dz] = nb[Math.floor(mr() * nb.length)];
    vis[b * nnx + a] = 1; open(2 * a + 1, 2 * b + 1); open(2 * x + 1 + dx, 2 * z + 1 + dz); stack.push([a, b]);
  }
  for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
    if (grid[z * MW + x] === 1 && ((x % 2 === 0) !== (z % 2 === 0))) {
      const a = x % 2 === 0 ? [x - 1, z, x + 1, z] : [x, z - 1, x, z + 1];
      if (G(a[0], a[1]) === 0 && G(a[2], a[3]) === 0 && mr() < BRAID) open(x, z);
    }
  }
  const carve = r => { for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) open(x, z); };
  carve(HALL); carve(SPAWN); carve(REACT);
  { const hm = HLZ, rm = (REACT.z0 + REACT.z1) >> 1; for (const [x, z] of [[CX - 2, hm - 1], [CX + 2, hm - 1], [CX - 2, hm + 1], [CX + 2, hm + 1], [CX - 2, rm - 1], [CX + 2, rm - 1], [CX - 2, rm + 1], [CX + 2, rm + 1]]) grid[z * MW + x] = 1; }
  for (let x = REACT.x0 - 1; x <= REACT.x1 + 1; x++) grid[(REACT.z1 + 1) * MW + x] = 1;
  for (let z = 0; z <= REACT.z1 + 1; z++) { grid[z * MW + REACT.x0 - 1] = 1; grid[z * MW + REACT.x1 + 1] = 1; }
  grid[DOOR.cz * MW + DOOR.cx] = 2; for (let z = DOOR.cz + 1; z < HALL.z0; z++) open(DOOR.cx, z);
  /* no dead ends: knock a wall through wherever a corridor would stop (the door stub is the only exception) */
  for (let pass = 0; pass < 3; pass++) for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
    if (grid[z * MW + x] !== 0) continue; let n = 0, door = false; for (const [dx, dz] of dirs4) { const v = G(x + dx, z + dz); if (v === 0) n++; if (v === 2) door = true; }
    if (n !== 1 || door || (x >= REACT.x0 - 1 && x <= REACT.x1 + 1 && z <= REACT.z1 + 1)) continue;
    const opts = dirs4.filter(([dx, dz]) => { const wx = x + dx, wz = z + dz, bx = x + 2 * dx, bz = z + 2 * dz; return G(wx, wz) === 1 && wx > 0 && wz > 0 && wx < MW - 1 && wz < MH - 1 && bx > 0 && bz > 0 && bx < MW - 1 && bz < MH - 1 && G(bx, bz) === 0 && !(bx >= REACT.x0 - 1 && bx <= REACT.x1 + 1 && bz <= REACT.z1 + 1); });
    if (opts.length) { const [dx, dz] = opts[Math.floor(mr() * opts.length)]; grid[(z + dz) * MW + x + dx] = 0; }
  }
  }
  const seen = new Uint8Array(MW * MH), q = [[CX, SZ]]; seen[SZ * MW + CX] = 1;
  while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of dirs4) { const a = x + dx, b = z + dz; if (a < 0 || b < 0 || a >= MW || b >= MH) continue; if (grid[b * MW + a] === 1 || seen[b * MW + a]) continue; seen[b * MW + a] = 1; q.push([a, b]); } }
  for (let i = 0; i < MW * MH; i++) if (grid[i] === 0 && !seen[i]) grid[i] = 1;
  bfs(CX, SZ, startFlow); placeSecrets();
  const inR = (r, x, z) => x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1;
  for (let z = 1; z < MH - 1; z++) for (let x = 1; x < MW - 1; x++) {
    if (grid[z * MW + x] !== 0) continue; openCells.push([x, z]);
    let n = 0; for (const [dx, dz] of dirs4) if (G(x + dx, z + dz) === 0) n++;
    if (n === 1 && !inR(REACT, x, z) && !inR(SPAWN, x, z)) deadEnds.push([x, z]);
    if (startFlow[z * MW + x] >= 9 && startFlow[z * MW + x] < 9999 && !inR(REACT, x, z) && !inR(SPAWN, x, z) && !inR(HALL, x, z)) spawnCells.push([x, z]);
  }
  if (deadEnds.length < 10) { const extra = openCells.filter(([x, z]) => { if (inR(REACT, x, z) || inR(SPAWN, x, z) || inR(HALL, x, z)) return false; let n = 0; for (const [dx, dz] of dirs4) if (G(x + dx, z + dz) === 0) n++; return n <= 2 && !deadEnds.some(d => d[0] === x && d[1] === z); }); while (deadEnds.length < 10 && extra.length) deadEnds.push(extra.splice((mr() * extra.length) | 0, 1)[0]); }
  placeHatches();
}
/* sliding bulkhead hatches: walkable cells with a door plane at the centre; the raycaster draws the plane, leaves slide apart on approach */
const hatchAx = new Uint8Array(MAXC), hatchK = new Float32Array(MAXC), hatches = [];
function placeHatches() {
  hatchAx.fill(0); hatchK.fill(0); hatches.length = 0; const inR = (r, x, z, m) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
  for (let z = 2; z < MH - 2; z++) for (let x = 2; x < MW - 2; x++) {
    if (grid[z * MW + x] !== 0 || ((x * 7 + z * 13 + STAGE) % 6) !== 0) continue;
    if (inR(HALL, x, z, 1) || inR(SPAWN, x, z, 1) || inR(REACT, x, z, 2) || (x === DOOR.cx && z <= DOOR.cz + 4)) continue;
    const ax = G(x - 1, z) === 0 && G(x + 1, z) === 0 && G(x, z - 1) === 1 && G(x, z + 1) === 1, az = G(x, z - 1) === 0 && G(x, z + 1) === 0 && G(x - 1, z) === 1 && G(x + 1, z) === 1;
    if (!ax && !az) continue;
    let near = false; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (hatchAx[(z + dz) * MW + x + dx]) near = true; if (near) continue;
    hatchAx[z * MW + x] = ax ? 1 : 2; hatches.push({ i: z * MW + x, x: (x + 0.5) * CS, z: (z + 0.5) * CS, was: false });
  }
}
function updateHatches(dt) {
  for (const h of hatches) {
    let want = Math.hypot(h.x - P.x, h.z - P.z) < 7.5 || (gStage === 'mid' && brute.state !== 'dead' && Math.hypot(h.x - brute.x, h.z - brute.z) < 8); if (!want) for (const e of liz) if (!e.dead && Math.hypot(h.x - e.x, h.z - e.z) < 7) { want = true; break; }
    if (!want) for (const e of sks) if (!e.dead && Math.hypot(h.x - e.x, h.z - e.z) < 7) { want = true; break; }
    hatchK[h.i] += ((want ? 1 : 0) - hatchK[h.i]) * (1 - Math.exp(-dt * 9));
    if (want !== h.was) { h.was = want; if (Math.hypot(h.x - P.x, h.z - P.z) < 9) sfx.door(); }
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
    if (G(cx, cz) !== 0) return t;
  }
}
function losClear(x0, z0, x1, z1) { const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); return len < 0.01 || cellRay(x0, z0, dx / len, dz / len, len) === Infinity; }
function resolve(p, rad) {
  let hit = false; const cx = Math.floor(p.x / CS), cz = Math.floor(p.z / CS);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const ax = cx + dx, az = cz + dz; if (G(ax, az) === 0) continue;
    const minx = ax * CS, maxx = minx + CS, minz = az * CS, maxz = minz + CS;
    const nx = clamp(p.x, minx, maxx), nz = clamp(p.z, minz, maxz), ex = p.x - nx, ez = p.z - nz, d2 = ex * ex + ez * ez;
    if (d2 < rad * rad) {
      hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), k = rad - d; p.x += ex / d * k; p.z += ez / d * k; }
      else { const l = p.x - minx, r = maxx - p.x, t = p.z - minz, b = maxz - p.z, m = Math.min(l, r, t, b); if (m === l) p.x = minx - rad; else if (m === r) p.x = maxx + rad; else if (m === t) p.z = minz - rad; else p.z = maxz + rad; }
    }
  }
  return hit;
}
function steer(pos, out) {
  const px = P.x, pz = P.z;
  if (losClear(pos.x, pos.z, px, pz)) { const l = Math.hypot(px - pos.x, pz - pos.z) || 1; out.x = (px - pos.x) / l; out.z = (pz - pos.z) / l; return true; }
  const cx = Math.floor(pos.x / CS), cz = Math.floor(pos.z / CS); let best = flow[cz * MW + cx], bx = -1, bz = -1;
  for (const [dx, dz] of dirs4) { const a = cx + dx, b = cz + dz; if (G(a, b) !== 0) continue; const d = flow[b * MW + a]; if (d < best) { best = d; bx = a; bz = b; } }
  if (bx < 0) { const l = Math.hypot(px - pos.x, pz - pos.z) || 1; out.x = (px - pos.x) / l; out.z = (pz - pos.z) / l; return false; }
  const tx = (bx + 0.5) * CS - pos.x, tz = (bz + 0.5) * CS - pos.z, l = Math.hypot(tx, tz) || 1; out.x = tx / l; out.z = tz / l; return true;
}
function pickFarCell(minD, maxD, hidden = true) {
  for (let i = 0; i < 40; i++) {
    const [x, z] = openCells[(Math.random() * openCells.length) | 0], d = flow[z * MW + x];
    if (d < minD || d > maxD) continue;
    const c = cc(x, z); if (hidden && losClear(c.x, c.z, P.x, P.z)) continue;
    if (x >= REACT.x0 - 1 && x <= REACT.x1 + 1 && z <= REACT.z1 + 1) continue; return c;
  }
  return null;
}

/* ================================================================= textures (procedural, 64x64) */
const TS = 64; let sr = 7; const srnd = () => { sr = (sr * 16807) % 2147483647; return (sr - 1) / 2147483646; };
function mkTex(fn) { const c = document.createElement('canvas'); c.width = c.height = TS; const x = c.getContext('2d'); fn(x); return x.getImageData(0, 0, TS, TS).data; }
const dot = (x, px, py, w, h, col) => { x.fillStyle = col; x.fillRect(px, py, w, h); };
function noiseOver(x, n, a) { for (let i = 0; i < n; i++) dot(x, srnd() * TS | 0, srnd() * TS | 0, 1, 1, srnd() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`); }
function rivets(x, px, py, w, h) { for (const [a, b] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) { dot(x, px + a, py + b, 2, 2, '#707a8a'); dot(x, px + a, py + b + 1, 2, 1, '#1a1d24'); } }
const TEX = [
  mkTex(x => { dot(x, 0, 0, 64, 64, '#363c48'); for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) { dot(x, c * 32 + 1, r * 32 + 1, 30, 30, r ? '#3d4452' : '#434b5a'); dot(x, c * 32, r * 32, 32, 1, '#1b1e26'); dot(x, c * 32, r * 32, 1, 32, '#1b1e26'); dot(x, c * 32 + 1, r * 32 + 1, 30, 1, '#5a6478'); rivets(x, c * 32, r * 32, 32, 32); } dot(x, 8, 14, 16, 3, '#6a3a20'); dot(x, 40, 46, 14, 2, '#1f6a58'); noiseOver(x, 260, 0.06); }),
  mkTex(x => { dot(x, 0, 0, 64, 64, '#2c323c'); for (const y of [6, 40]) { dot(x, 0, y, 64, 8, '#4a5260'); dot(x, 0, y, 64, 2, '#7a8496'); dot(x, 0, y + 6, 64, 2, '#1a1d24'); for (let i = 0; i < 4; i++) dot(x, i * 16 + 6, y, 3, 8, '#222730'); } for (let i = 0; i < 9; i++) dot(x, 8 + i * 6, 20, 3, 16, '#15171d'); dot(x, 0, 0, 64, 1, '#161820'); dot(x, 0, 63, 64, 1, '#161820'); noiseOver(x, 240, 0.06); }),
  mkTex(x => { dot(x, 0, 0, 64, 64, '#2f343d'); dot(x, 1, 1, 62, 40, '#3a404c'); dot(x, 0, 0, 64, 1, '#1b1e26'); rivets(x, 0, 0, 64, 42); for (let i = -2; i < 12; i++) { x.fillStyle = i % 2 ? '#15161a' : '#d4a21a'; x.beginPath(); x.moveTo(i * 8, 64); x.lineTo(i * 8 + 8, 64); x.lineTo(i * 8 + 24, 44); x.lineTo(i * 8 + 16, 44); x.fill(); } dot(x, 0, 42, 64, 2, '#101114'); noiseOver(x, 260, 0.07); }),
  mkTex(x => { dot(x, 0, 0, 64, 64, '#3a2f3a'); dot(x, 0, 0, 64, 1, '#1b1e26'); for (let k = 0; k < 9; k++) { x.strokeStyle = k % 3 ? '#6a1626' : '#c23a50'; x.lineWidth = 1.5 + srnd() * 3; x.beginPath(); let px = srnd() * 64, py = 64; x.moveTo(px, py); for (let j = 0; j < 4; j++) { px += (srnd() - 0.5) * 30; py -= 14 + srnd() * 8; x.quadraticCurveTo(px + (srnd() - 0.5) * 20, py + 8, px, py); } x.stroke(); } for (let i = 0; i < 7; i++) dot(x, srnd() * 60, srnd() * 60, 3, 3, '#ff5a6a'); noiseOver(x, 260, 0.07); }),
  mkTex(x => { dot(x, 0, 0, 64, 64, '#444a56'); dot(x, 3, 3, 58, 58, '#2a2e38'); dot(x, 3, 3, 58, 2, '#6a7488'); dot(x, 29, 3, 6, 58, '#a01a14'); dot(x, 30, 3, 4, 58, '#ff3a2a'); for (let i = 0; i < 6; i++) { dot(x, 8, 10 + i * 9, 18, 3, '#d4a21a'); dot(x, 38, 10 + i * 9, 18, 3, '#d4a21a'); } rivets(x, 0, 0, 64, 64); noiseOver(x, 200, 0.06); }),
  mkTex(x => { dot(x, 0, 0, 64, 64, '#4a2a40'); for (let i = 0; i < 14; i++) { const g = x.createRadialGradient(srnd() * 64, srnd() * 64, 1, srnd() * 64, srnd() * 64, 16); g.addColorStop(0, 'rgba(170,70,120,.55)'); g.addColorStop(1, 'rgba(70,20,50,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); } for (let k = 0; k < 8; k++) { x.strokeStyle = k % 2 ? '#e06aa0' : '#8a2a5a'; x.lineWidth = 1 + srnd() * 2; x.beginPath(); let px = srnd() * 64, py = srnd() * 64; x.moveTo(px, py); for (let j = 0; j < 4; j++) { px += (srnd() - 0.5) * 30; py += (srnd() - 0.5) * 30; x.lineTo(px, py); } x.stroke(); } for (let i = 0; i < 8; i++) dot(x, srnd() * 62, srnd() * 62, 3, 3, '#ffa0d0'); noiseOver(x, 200, 0.08); }),
];
const TEXD = mkTex(x => { dot(x, 0, 0, 64, 64, '#34353c'); dot(x, 1, 10, 62, 52, '#3f4048'); dot(x, 0, 10, 64, 1, '#15161a'); dot(x, 31, 10, 2, 54, '#15161a'); for (const y of [22, 38, 54]) dot(x, 2, y, 60, 3, '#25262c'); for (let i = 0; i < 6; i++) { x.fillStyle = i % 2 ? '#15161a' : '#d4a21a'; x.fillRect(26 + 0, 12 + i * 9, 12, 5); } rivets(x, 0, 10, 64, 54); dot(x, 0, 0, 64, 10, '#1d1e23'); dot(x, 24, 3, 16, 4, '#ffffff'); noiseOver(x, 120, 0.1); });
const FLOOR = mkTex(x => { dot(x, 0, 0, 64, 64, '#1d2027'); for (let i = 0; i < 4; i++) { dot(x, i * 16, 0, 1, 64, '#2e323d'); dot(x, 0, i * 16, 64, 1, '#2e323d'); } for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) dot(x, i * 16 + 4, j * 16 + 4, 8, 8, '#16181e'); dot(x, 0, 0, 64, 2, '#101216'); noiseOver(x, 320, 0.06); });
const CEIL = mkTex(x => { dot(x, 0, 0, 64, 64, '#171a21'); dot(x, 1, 1, 62, 62, '#1d212a'); dot(x, 0, 31, 64, 2, '#0e1015'); dot(x, 31, 0, 2, 64, '#0e1015'); dot(x, 12, 26, 40, 3, '#8aa0c0'); dot(x, 12, 29, 40, 1, '#3a4658'); rivets(x, 0, 0, 64, 64); noiseOver(x, 240, 0.05); });
TEX.push(mkTex(x => { dot(x, 0, 0, 64, 64, '#2e323c'); dot(x, 2, 2, 60, 60, '#363b47'); noiseOver(x, 120, 0.1); x.strokeStyle = '#ffa030'; x.lineWidth = 2; for (let k = 0; k < 3; k++) { let px = 32 + (srnd() - 0.5) * 12, py = 0; x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 8; j++) { px += (srnd() - 0.5) * 14; py += 8; x.lineTo(px, py); } x.stroke(); } }));
const TEXB = TEX.map(t => t.slice()), FLOORB = FLOOR.slice(), CEILB = CEIL.slice();
function retintWorld() {
  const T = SD.theme, tint = (dst, src, hex) => { const m = [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]; for (let i = 0; i < src.length; i += 4) { dst[i] = src[i] * m[0]; dst[i + 1] = src[i + 1] * m[1]; dst[i + 2] = src[i + 2] * m[2]; } };
  for (const i of [0, 1, 2, 3]) tint(TEX[i], TEXB[i], T.wall); tint(FLOOR, FLOORB, T.floor); tint(CEIL, CEILB, T.ceil); retintSkin();
}
const SKINA = {};
function retintSkin() {
  const K = SD.theme.skin; for (const n of ['walker', 'runner', 'spitter', 'skitter']) {
    const a = A[n]; if (!a) continue; if (!SKINA[n]) SKINA[n] = a.data.slice(); const src = SKINA[n], dst = a.data;
    if (!K) { dst.set(src); continue; }
    const th = (K.h - 0.8) * TAU, c = Math.cos(th), sn = Math.sin(th), k1 = (1 - c) / 3, k2 = Math.sqrt(1 / 3) * sn, m = [c + k1, k1 - k2, k1 + k2, k1 + k2, c + k1, k1 - k2, k1 - k2, k1 + k2, c + k1];
    for (let i = 0; i < src.length; i++) { const v = src[i], al = v >>> 24; if (!al) { dst[i] = v; continue; } const r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255;
      const nr = Math.max(0, Math.min(255, r * m[0] + g * m[1] + b * m[2])), ng = Math.max(0, Math.min(255, r * m[3] + g * m[4] + b * m[5])), nb = Math.max(0, Math.min(255, r * m[6] + g * m[7] + b * m[8]));
      dst[i] = (al << 24 | nb << 16 | ng << 8 | nr) >>> 0; }
  }
}
const wallTexOf = (cx, cz) => {
  if (G(cx, cz) === 2) return secretAt.has(cz * MW + cx) ? 6 : 4;
  if (cx >= REACT.x0 - 1 && cx <= REACT.x1 + 1 && cz <= REACT.z1 + 1) return 5;
  const h = ((cx * 73856093) ^ (cz * 19349663)) >>> 0, k = h % 100, inH = cx >= HALL.x0 - 1 && cx <= HALL.x1 + 1 && cz >= HALL.z0 - 1 && cz <= HALL.z1 + 1;
  if (inH) return k < 40 ? 3 : k < 70 ? 2 : 0;
  return k < 34 ? 0 : k < 58 ? 1 : k < 76 ? 2 : k < 92 ? 3 : 0;
};

/* ================================================================= render target */
let W = 480; const H = 270;
const cv = $('view'); const ctx = cv.getContext('2d');
let img, buf, zbuf;
const PLB = () => 0.8 * (W / H) / (16 / 9);
function resize() { const a = clamp(innerWidth / Math.max(1, innerHeight), 1.25, 2.4); W = Math.round(H * a / 2) * 2; cv.width = W; cv.height = H; ctx.imageSmoothingEnabled = false; img = ctx.createImageData(W, H); buf = new Uint32Array(img.data.buffer); zbuf = new Float32Array(W); PL = PLB(); }

let FOGR = 10, FOGG = 8, FOGB = 14;
let amb = 1;
const lumAt = d => clamp((1.12 - d * 0.125) * amb, 0.05, 1);
let FX = 0, FZ = -1, RX = 1, RZ = 0, PL = 0.8, flick = 1;
let pitchN = 0, kickN = 0, PIT = 0, HZ = H / 2;   /* vertical look: the horizon is sheared up/down by PIT pixels (classic raycaster free-look) */

function renderWorld() {
  FOGR = FOG.r; FOGG = FOG.g; FOGB = FOG.b;
  const pcx = P.x / CS, pcz = P.z / CS, dx0 = FX - RX * PL, dz0 = FZ - RZ * PL, dx1 = FX + RX * PL, dz1 = FZ + RZ * PL;
  kickN *= 0.9; PIT = (pitchN + kickN) * H * 0.34; HZ = H / 2 + PIT;
  const fillRow = (y, rd, T) => {
    const lum = lumAt(rd) * flick, fxs = rd * (dx1 - dx0) / W, fzs = rd * (dz1 - dz0) / W; let fx = pcx + rd * dx0, fz = pcz + rd * dz0; const o = y * W;
    for (let x = 0; x < W; x++, fx += fxs, fz += fzs) {
      const t = ((((fz * TS) & 63) << 6) | ((fx * TS) & 63)) << 2;
      buf[o + x] = 0xff000000 | (Math.min(255, T[t + 2] * lum + FOGB * (1 - lum)) << 16) | (Math.min(255, T[t + 1] * lum + FOGG * (1 - lum)) << 8) | Math.min(255, T[t] * lum + FOGR * (1 - lum));
    }
  };
  for (let y = Math.max(0, Math.floor(HZ) + 1); y < H; y++) fillRow(y, (H / 2) / (y - HZ), FLOOR);
  for (let y = 0; y < Math.min(H, Math.floor(HZ) + 1); y++) { const d = HZ - y; if (d > 0.5) fillRow(y, (H / 2) / d, CEIL); }
  for (let x = 0; x < W; x++) {
    const cam = 2 * x / W - 1, rdx = FX + RX * PL * cam, rdz = FZ + RZ * PL * cam;
    let mx = Math.floor(pcx), mz = Math.floor(pcz);
    const ddx = rdx === 0 ? 1e30 : Math.abs(1 / rdx), ddz = rdz === 0 ? 1e30 : Math.abs(1 / rdz);
    let sx, sz, sdx, sdz;
    if (rdx < 0) { sx = -1; sdx = (pcx - mx) * ddx; } else { sx = 1; sdx = (mx + 1 - pcx) * ddx; }
    if (rdz < 0) { sz = -1; sdz = (pcz - mz) * ddz; } else { sz = 1; sdz = (mz + 1 - pcz) * ddz; }
    let side = 0, dT = 0, dU = 0, dK = 0;
    for (let n = 0; n < 48; n++) {
      if (sdx < sdz) { sdx += ddx; mx += sx; side = 0; } else { sdz += ddz; mz += sz; side = 1; }
      const gv = G(mx, mz); if (gv !== 0) break;
      const ha = hatchAx[mz * MW + mx];
      if (ha && !dT) {
        const k = hatchK[mz * MW + mx];
        if (ha === 1 && rdx !== 0) { const t = (mx + 0.5 - pcx) / rdx, u = pcz + t * rdz - mz; if (t > 0.02 && u >= 0 && u < 1 && (Math.abs(u - 0.5) * 2 >= k || Math.abs(u - 0.5) > 0.44)) { dT = t; dU = u; dK = k; } }
        else if (ha === 2 && rdz !== 0) { const t = (mz + 0.5 - pcz) / rdz, u = pcx + t * rdx - mx; if (t > 0.02 && u >= 0 && u < 1 && (Math.abs(u - 0.5) * 2 >= k || Math.abs(u - 0.5) > 0.44)) { dT = t; dU = u; dK = k; } }
        if (dT) break;
      }
    }
    if (dT) {
      const perpD = dT; zbuf[x] = perpD; const lh = H / perpD, y0 = HZ - lh / 2, lum = lumAt(perpD) * 0.9 * flick, step = TS / lh;
      const uu = dU < 0.5 ? dU + 0.5 * dK : dU - 0.5 * dK; let tx = ((uu * TS) | 0) & 63;
      let ty = y0 < 0 ? -y0 * step : 0; const ys = Math.max(0, y0 | 0), ye = Math.min(H, Math.ceil(y0 + lh));
      for (let y = ys; y < ye; y++, ty += step) {
        const tyi = (ty | 0) & 63, t = (tyi << 6 | tx) << 2; let r = TEXD[t], g = TEXD[t + 1], b = TEXD[t + 2];
        if (tyi >= 3 && tyi < 7 && tx >= 24 && tx < 40) { if (dK > 0.15) { r = 60; g = 255; b = 120; } else { r = 255; g = 42; b = 26; } }
        buf[y * W + x] = 0xff000000 | (Math.min(255, b * lum + FOGB * (1 - lum)) << 16) | (Math.min(255, g * lum + FOGG * (1 - lum)) << 8) | Math.min(255, r * lum + FOGR * (1 - lum));
      }
      continue;
    }
    const perp = Math.max(0.02, side === 0 ? sdx - ddx : sdz - ddz); zbuf[x] = perp;
    let wx = side === 0 ? pcz + perp * rdz : pcx + perp * rdx; wx -= Math.floor(wx);
    let tx = (wx * TS) | 0; if ((side === 0 && rdx > 0) || (side === 1 && rdz < 0)) tx = TS - 1 - tx;
    const tex = TEX[wallTexOf(mx, mz)], lh = H / perp, y0 = HZ - lh / 2, lum = lumAt(perp) * (side ? 0.72 : 1) * flick, step = TS / lh;
    let ty = y0 < 0 ? -y0 * step : 0; const ys = Math.max(0, y0 | 0), ye = Math.min(H, Math.ceil(y0 + lh));
    for (let y = ys; y < ye; y++, ty += step) {
      const t = (((ty | 0) & 63) << 6 | tx) << 2;
      buf[y * W + x] = 0xff000000 | (Math.min(255, tex[t + 2] * lum + FOGB * (1 - lum)) << 16) | (Math.min(255, tex[t + 1] * lum + FOGG * (1 - lum)) << 8) | Math.min(255, tex[t] * lum + FOGR * (1 - lum));
    }
  }
}

/* ================================================================= sprites */
const A = {};
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
async function loadAtlas(name) {
  const [meta, im] = await Promise.all([fetch(`sprites/${name}.json`).then(r => r.json()), loadImg(`sprites/${name}.webp`)]);
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), row = {}; (meta.rows || []).forEach((n, i) => row[n] = i);
  return { data: new Uint32Array(d.data.buffer), w: c.width, h: c.height, meta, row, img: im };
}
function mkSprite(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); fn(x, w, h); const d = x.getImageData(0, 0, w, h); return { data: new Uint32Array(d.data.buffer), w, h }; }
function blob(rgb, size, core) { return mkSprite(size, size, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 1, w / 2, w / 2, w / 2); g.addColorStop(0, core || '#fff'); g.addColorStop(0.35, `rgba(${rgb},1)`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, w, w); }); }
const BARREL_TX = mkSprite(26, 44, x => { x.scale(26 / 30, 44 / 42); dot(x, 3, 3, 24, 37, '#5a1610'); dot(x, 4, 4, 22, 35, '#9a2a1c'); dot(x, 6, 4, 4, 35, '#c44a34'); dot(x, 22, 4, 5, 35, '#6e1a12'); dot(x, 3, 10, 24, 4, '#d8b020'); dot(x, 3, 26, 24, 4, '#d8b020'); dot(x, 3, 10, 24, 1, '#f4dc60'); dot(x, 3, 26, 24, 1, '#f4dc60'); dot(x, 12, 16, 6, 8, '#2a0a06'); dot(x, 13, 17, 4, 2, '#ffd23a'); dot(x, 13, 20, 4, 3, '#ffd23a'); dot(x, 3, 1, 24, 3, '#3a0e0a'); dot(x, 3, 38, 24, 3, '#3a0e0a'); });
const lab = (x, t, c) => { x.fillStyle = c; x.fillRect(0, 31, 32, 9); x.fillStyle = '#000'; x.font = 'bold 8px monospace'; x.textAlign = 'center'; x.fillText(t, 16, 38.5); };
const PICK = {
  medkit: mkSprite(32, 32, x => { dot(x, 3, 8, 26, 20, '#d8d8dc'); dot(x, 3, 8, 26, 2, '#fff'); dot(x, 3, 26, 26, 2, '#8a8a92'); dot(x, 13, 11, 6, 14, '#d01a14'); dot(x, 9, 15, 14, 6, '#d01a14'); dot(x, 12, 5, 8, 4, '#8a8a92'); }),
  bullets: mkSprite(32, 40, x => { dot(x, 4, 12, 24, 16, '#3a4a30'); dot(x, 4, 12, 24, 3, '#5a7048'); for (let i = 0; i < 5; i++) { dot(x, 6 + i * 4, 6, 3, 8, '#d4a21a'); dot(x, 6 + i * 4, 6, 3, 2, '#fff0a0'); } dot(x, 8, 18, 16, 4, '#d4a21a');  lab(x, 'RIFLE', '#ffb030'); }),
  shells: mkSprite(32, 40, x => { dot(x, 4, 14, 24, 14, '#4a3a2a'); for (let i = 0; i < 4; i++) { dot(x, 6 + i * 6, 6, 5, 12, '#c02418'); dot(x, 6 + i * 6, 14, 5, 4, '#d4a21a'); dot(x, 6 + i * 6, 6, 5, 2, '#ff6a50'); }  lab(x, 'SHOTGUN', '#ff4a3a'); }),
  cells: mkSprite(32, 40, x => { dot(x, 6, 8, 20, 20, '#2a3a52'); dot(x, 8, 12, 16, 12, '#40c8ff'); dot(x, 8, 12, 16, 3, '#b0f0ff'); dot(x, 12, 4, 8, 4, '#707a8a');  lab(x, 'ARC', '#40c8ff'); }),
  rockets: mkSprite(32, 40, x => { dot(x, 4, 14, 24, 14, '#3a3a40'); dot(x, 4, 14, 24, 2, '#7a7a86'); dot(x, 8, 8, 16, 7, '#d4561a'); dot(x, 12, 4, 8, 4, '#ff9a30'); dot(x, 10, 26, 12, 3, '#d4a21a'); lab(x, 'ROCKET', '#ff7a20'); }),
  nails: mkSprite(32, 40, x => { dot(x, 4, 14, 24, 14, '#4a4a52'); dot(x, 4, 14, 24, 2, '#9a9aa6'); for (let i = 0; i < 6; i++) dot(x, 6 + i * 4, 6, 2, 9, '#d8d8e0'); lab(x, 'NAIL', '#d8d8e0'); }),
  rocket: mkSprite(40, 24, x => { dot(x, 2, 8, 34, 8, '#2a2c34'); dot(x, 2, 8, 34, 1, '#8a90a0'); dot(x, 30, 9, 8, 6, '#d4561a'); dot(x, 36, 10, 3, 4, '#ff9a30'); dot(x, 14, 16, 5, 6, '#16161a'); dot(x, 10, 6, 14, 2, '#d4a21a'); }),
  nail: mkSprite(40, 24, x => { dot(x, 4, 9, 28, 9, '#2a2c34'); dot(x, 4, 9, 28, 1, '#8a90a0'); dot(x, 30, 10, 8, 2, '#8a90a0'); dot(x, 30, 13, 8, 2, '#8a90a0'); dot(x, 10, 4, 14, 5, '#6a6a74'); dot(x, 12, 16, 5, 6, '#16161a'); dot(x, 22, 9, 4, 3, '#d4561a'); }),
  twin: mkSprite(40, 24, x => { for (const o of [0, 5]) { dot(x, 2, 6 + o, 36, 4, '#2a2c34'); dot(x, 2, 6 + o, 36, 1, '#8a90a0'); } dot(x, 22, 14, 16, 7, '#6a3a20'); dot(x, 12, 12, 8, 5, '#c02418'); }),
  shotgun: mkSprite(40, 24, x => { dot(x, 2, 8, 36, 5, '#2a2c34'); dot(x, 2, 8, 36, 1, '#8a90a0'); dot(x, 24, 12, 14, 6, '#6a3a20'); dot(x, 14, 11, 8, 4, '#c02418'); dot(x, 30, 6, 8, 4, '#4a4c54'); }),
  plasma: mkSprite(40, 24, x => { dot(x, 4, 8, 30, 8, '#2a2c34'); dot(x, 4, 8, 30, 1, '#8a90a0'); dot(x, 2, 10, 8, 4, '#40c8ff'); dot(x, 14, 4, 12, 4, '#e08030'); dot(x, 26, 14, 8, 6, '#4a4c54'); for (let i = 0; i < 4; i++) dot(x, 10 + i * 5, 7, 2, 10, '#40c8ff'); }),
};
const FX_ = {
  acid: blob('120,255,60', 24, '#f0ffb0'), orb: blob('255,120,40', 28, '#fff0c0'), nova: blob('255,40,60', 28, '#ffd0d0'), bolt: blob('64,190,255', 32, '#ffffff'),
  blood: mkSprite(6, 6, x => { dot(x, 1, 0, 4, 6, '#b01418'); dot(x, 0, 1, 6, 4, '#b01418'); dot(x, 2, 2, 2, 2, '#ff5a50'); }),
  spark: mkSprite(6, 6, x => { dot(x, 1, 0, 4, 6, '#ffd070'); dot(x, 0, 1, 6, 4, '#ffd070'); dot(x, 2, 2, 2, 2, '#fff'); }),
  gib: mkSprite(8, 8, x => { dot(x, 1, 1, 6, 6, '#6a1020'); dot(x, 2, 2, 3, 3, '#c03040'); }),
  fire: mkSprite(8, 8, x => { dot(x, 1, 0, 6, 8, '#ff7a1a'); dot(x, 0, 1, 8, 6, '#ff7a1a'); dot(x, 2, 2, 4, 4, '#ffd23a'); dot(x, 3, 3, 2, 2, '#fff6c0'); }),
  cyan: mkSprite(8, 8, x => { dot(x, 1, 0, 6, 8, '#60d8ff'); dot(x, 0, 1, 8, 6, '#60d8ff'); dot(x, 3, 3, 2, 2, '#fff'); }),
};
function project(S) {
  const dx = (S.x - P.x) / CS, dz = (S.z - P.z) / CS, depth = dx * FX + dz * FZ; if (depth < 0.12) return null;
  const lat = dx * RX + dz * RZ, s = H / (depth * WH), dw = S.sw * S.mpp * s, dh = S.sh * S.mpp * s, cx = W / 2 * (1 + lat / (depth * PL));
  const yb = HZ + H / (2 * depth) - S.y * s, x0 = cx - dw / 2; if (x0 > W || x0 + dw < 0) return null;
  return { depth, s, dw, dh, cx, x0, y0: yb - dh, yb };
}
function sample(S, pr, sxp, syp) {
  let tx = Math.floor((sxp + 0.5 - pr.x0) / pr.dw * S.sw), ty = Math.floor((syp + 0.5 - pr.y0) / pr.dh * S.sh);
  if (tx < 0 || ty < 0 || tx >= S.sw || ty >= S.sh) return 0;
  if (S.flipX) tx = S.sw - 1 - tx; if (S.flipY) ty = S.sh - 1 - ty;
  return S.tex.data[(S.sy + ty) * S.tex.w + S.sx + tx];
}
function drawSprite(S, pr) {
  const lum = Math.max(lumAt(pr.depth) * flick, 0.3) * (S.fb ? 1.6 : 1), tex = S.tex, tw = tex.w, fl = S.flash || 0;
  const xa = Math.max(0, Math.floor(pr.x0)), xb = Math.min(W - 1, Math.ceil(pr.x0 + pr.dw)), ya = Math.max(0, Math.floor(pr.y0)), yb = Math.min(H - 1, Math.ceil(pr.y0 + pr.dh));
  for (let x = xa; x <= xb; x++) {
    if (pr.depth >= zbuf[x]) continue;
    let tx = Math.floor((x + 0.5 - pr.x0) / pr.dw * S.sw); if (tx < 0 || tx >= S.sw) continue; if (S.flipX) tx = S.sw - 1 - tx;
    for (let y = ya; y <= yb; y++) {
      let ty = Math.floor((y + 0.5 - pr.y0) / pr.dh * S.sh); if (ty < 0 || ty >= S.sh) continue; if (S.flipY) ty = S.sh - 1 - ty;
      const p = tex.data[(S.sy + ty) * tw + S.sx + tx], a = p >>> 24; if (a < 24) continue;
      let r = (p & 255) * lum, g = ((p >> 8) & 255) * lum, b = ((p >> 16) & 255) * lum;
      if (fl) { r += 200 * fl; g += 110 * fl; b += 90 * fl; }
      if (a < 250) { const d = buf[y * W + x], k = a / 255; r = r * k + (d & 255) * (1 - k); g = g * k + ((d >> 8) & 255) * (1 - k); b = b * k + ((d >> 16) & 255) * (1 - k); }
      buf[y * W + x] = 0xff000000 | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r);
    }
  }
}
const fr = (kind, row, col) => { const a = A[kind], m = a.meta; return { tex: a, sx: col * m.cw, sy: a.row[row] * m.ch, sw: m.cw, sh: m.ch, mpp: 1 / m.ppu, y: -m.m, flipX: false, flipY: false }; };
const simple = (tex, x, z, y, mpp, fb) => ({ tex, sx: 0, sy: 0, sw: tex.w, sh: tex.h, mpp, x, z, y, fb, flipX: false, flipY: false });
const dirIdx = (e, yaw) => { const b = Math.atan2(P.x - e.x, P.z - e.z); return (((Math.round((b - yaw) / (Math.PI / 4)) % 8) + 8) % 8); };

/* ================================================================= game state */
const HK = { walker: { hp: 110, speed: 2.5, dmg: 16, see: 14, reach: 2.0, pts: 100, r: 0.6 }, runner: { hp: 60, speed: 6.4, dmg: 14, see: 24, reach: 2.0, pts: 150, r: 0.45 }, spitter: { hp: 60, speed: 1.9, dmg: 0, see: 19, reach: 0, pts: 200, r: 0.4 } };
const DIFFS = { easy: { dmg: 0.6, cap: 0.7, drop: 0.6, mult: 0.7 }, normal: { dmg: 1, cap: 1, drop: 0.42, mult: 1 }, hard: { dmg: 1.5, cap: 1.3, drop: 0.3, mult: 1.5 } };
let diffKey = localStorage.getItem('c3d.diff') || 'normal'; if (!DIFFS[diffKey]) diffKey = 'normal';
const P = { x: 0, z: 0, yaw: 0, hp: 100, bob: 0, kick: 0, cd: 0 };
let state = 'menu', gStage = 'mid', score = 0, combo = 0, comboT = 0, kills = 0, shotsF = 0, shotsH = 0, playTime = 0, spawnT = 5, t = 0, slow = 1;
let cineT = 0, flashA = 0, flashRGB = '255,255,255', dmgA = 0, hadLock = false, door = { open: false, t: 0 }, explored = new Uint8Array(MAXC);
const CINE = 4.8;
const BINTRO2 = { boss: { sub: '// REACTOR HIVE', f1: '255,255,255', f2: '255,90,40' }, worm: { sub: '// THE SAND BENEATH', f1: '255,200,110', f2: '255,150,60' }, many: { sub: '// TOO MANY HANDS', f1: '255,60,70', f2: '150,20,40' } };
let liz = [], sks = [], pickups = [], projs = [], parts = [], barrels = [];
const brute = { x: 0, z: 0, yaw: 0, hp: 420, max: 420, state: 'sleep', t: 0, cd: 2, wp: 0, deadT: 0, flash: 0, charge: null, hitDone: false, r: 1.5 };
const boss = { x: 0, z: 0, yaw: 0, hp: 800, max: 800, state: 'dormant', t: 0, wp: 0, deadT: 0, flash: 0, r: 1.5, p2: false, strafe: 1, strafeT: 2, shootT: 2.5, burst: 0, burstT: 0, chargeT: 8, charge: null, novaT: 9, nova: 0, stagger: 0, recoil: 0, hitDone: false, blast: 0 };
const WEAPONS = {
  rifle: { id: 'rifle', name: 'PULSE RIFLE', slot: 1, rate: 0.09, ammo: 'bullets' },
  shotgun: { id: 'shotgun', name: 'SCATTER GUN', slot: 2, rate: 0.85, ammo: 'shells' },
  twin: { id: 'twin', name: 'TWIN SCATTER', slot: 4, rate: 1.15, ammo: 'shells' },
  rocket: { id: 'rocket', name: 'ROCKET LAUNCHER', slot: 5, rate: 1.0, ammo: 'rockets' },
  nail: { id: 'nail', name: 'NAIL GUN', slot: 6, rate: 0.06, ammo: 'nails' },
  plasma: { id: 'plasma', name: 'ARC CASTER', slot: 3, rate: 0.24, ammo: 'cells' },
};
const ORDER = ['rifle', 'shotgun', 'plasma', 'twin', 'rocket', 'nail'], AMMO_MAX = { bullets: 240, shells: 40, cells: 150, rockets: 24, nails: 300 }, AMMO_LABEL = { bullets: 'BULLETS', shells: 'SHELLS', cells: 'CELLS', rockets: 'ROCKETS', nails: 'NAILS' }, MAG = 30;
const wst = { cur: 'rifle', pend: null, owned: { rifle: true, shotgun: false, plasma: false, twin: false, rocket: false, nail: false }, mag: MAG, ammo: { bullets: 90, shells: 0, cells: 0, rockets: 0, nails: 0 }, reloadT: 0, swT: 0, fireT: 0 };
const keys = {}; let mouseDown = false;
const lockPtr = () => { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) {} };

/* ---- audio (shared synth in audio.js) */
import { sfx as S, ac, music, setMuted, isMuted, clearFx } from './audio.js';
const sfx = {
  shot: () => S.shot(), shotgun: () => S.shotgun(), plasma: () => S.plasma(), boom: () => S.boom(), hit: h => S.hit(h), groan: d => S.groan(d), roar: () => S.roar(true),
  pick: () => S.pickup(), hurt: () => S.hurt(), dry: () => S.dry(), reload: () => { S.reload(0); setTimeout(() => S.reload(1), 700); }, swap: () => S.swap(),
  spit: () => S.spit(), orb: () => S.plasma(0.5), swipe: () => S.bite(), squeak: () => S.squeak(), voice: (k, m, v) => S.voice(k, m, v),
};
const VK2 = { walker: 'brood', runner: 'hound', spitter: 'spore' };
const vdist = (x, z) => Math.max(0, 1 - Math.hypot(x - P.x, z - P.z) / 22);

/* ---- ui helpers */
function show(id, on) { $(id).classList.toggle('show', on); }
function toast(msg, ms = 1500) { const e = $('toast'); e.textContent = msg; e.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => e.classList.remove('on'), ms); }
function hitmarker(head) { const hm = $('hm'); hm.className = 'on' + (head ? ' head' : ''); clearTimeout(hitmarker._t); hitmarker._t = setTimeout(() => { hm.className = ''; }, 90); }
function addScore(n) { combo = comboT > 0 ? combo + 1 : 1; comboT = 4; score += Math.round(n * (1 + Math.min(combo - 1, 5) * 0.2)); }
const best = () => +(localStorage.getItem('c3d.best2d.' + diffKey) || 0);
function setDiff(k) { diffKey = k; localStorage.setItem('c3d.diff', k); document.querySelectorAll('#diff button').forEach(b => b.classList.toggle('on', b.dataset.d === k)); $('bestTxt').textContent = best() ? 'BEST ' + best() : ''; }
function hurt(n, sx, sz) {
  if (cineT > 0 || state !== 'play' || P.hp <= 0) return;
  if (sx !== undefined) { const el = $('hd'), dx = sx - P.x, dz = sz - P.z; if (el) { el.style.transform = `rotate(${Math.atan2(dx * RX + dz * RZ, dx * FX + dz * FZ)}rad)`; el.style.transition = 'none'; el.style.opacity = 1; void el.offsetWidth; el.style.transition = 'opacity 1.1s ease-out'; el.style.opacity = 0; } }
  P.hp -= n * DIFFS[diffKey].dmg; dmgA = 1; sfx.hurt(); combo = 0;
  if (P.hp <= 0) { P.hp = 0; endGame(false); }
}

/* ================================================================= entities */
function spawnLiz(kind, x, z) {
  const k = HK[kind]; const e = { t: 'liz', kind, x, z, hp: Math.round(k.hp * SM), max: Math.round(k.hp * SM), yaw: rnd(0, TAU), state: 'patrol', wp: rnd(0, 4), atk: 0, atkCd: 0.5, spitT: rnd(1.5, 2.5), dead: false, dyT: 0, flash: 0, moving: false, flip: Math.random() < 0.5, r: k.r, hitDone: false, lose: 0, patT: rnd(1, 3), dx: 0, dz: 0 };
  liz.push(e); return e;
}
function spawnSk(x, z, ceil) { const e = { t: 'sk', x, z, hp: 30, yaw: rnd(0, TAU), mode: ceil ? 'ceil' : 'floor', yy: ceil ? WH : 0, vy: 0, wp: 0, bite: 0, biteCd: 0, dead: false, dyT: 0, flash: 0, r: 0.5, hitDone: false, flipDead: Math.random() < 0.5, dx: 0, dz: 0 }; sks.push(e); return e; }
function alert(e) { if (e.state !== 'chase') { e.state = 'chase'; e.lose = 0; sfx.voice(VK2[e.kind] || 'walker', 'alert', Math.max(0.35, vdist(e.x, e.z))); } for (const o of liz) if (!o.dead && o.state !== 'chase' && Math.hypot(o.x - e.x, o.z - e.z) < 9) { o.state = 'chase'; o.lose = 0; } }
function dropLoot(e) {
  if (Math.random() > DIFFS[diffKey].drop) return; const need = k => 1 - wst.ammo[k] / AMMO_MAX[k];
  const r = Math.random() * (need('bullets') + (wst.owned.shotgun ? need('shells') : 0.1) + (wst.owned.plasma ? need('cells') : 0.05)); let type = 'bullets'; let acc = need('bullets');
  if (r > acc) { acc += (wst.owned.shotgun ? need('shells') : 0.1); type = r > acc ? 'cells' : 'shells'; } if (type === 'cells' && !wst.owned.plasma) type = 'bullets'; if (type === 'shells' && !wst.owned.shotgun) type = 'bullets';
  if (Math.random() < 0.22) { if (wst.owned.nail && need('nails') > 0.15) type = 'nails'; else if (wst.owned.rocket && need('rockets') > 0.2) type = 'rockets'; }
  pickups.push({ type, x: e.x, z: e.z, t: 0 });
}
function bloodAt(x, z, y, n, kind = 'blood') { for (let i = 0; i < n; i++) parts.push({ x, z, y, vx: rnd(-2, 2), vz: rnd(-2, 2), vy: rnd(1, 3.5), life: rnd(0.5, 0.9), tex: FX_[kind], mpp: 0.05 }); }
function killLiz(e) { e.dead = true; e.dyT = 0; kills++; addScore(HK[e.kind].pts); sfx.voice(VK2[e.kind] || 'walker', 'die', Math.max(0.3, vdist(e.x, e.z))); dropLoot(e); bloodAt(e.x, e.z, 1.2, 6); const d = liz.filter(x => x.dead); while (d.length > 14) liz.splice(liz.indexOf(d.shift()), 1); }
function killSk(e, silent) { e.dead = true; e.dyT = 0; if (!silent) { kills++; addScore(50); sfx.squeak(); } bloodAt(e.x, e.z, 0.5, 4); }
function killBrute() { brute.state = 'dead'; brute.deadT = 0; kills++; addScore(1500); sfx.roar(); flashA = 0.5; flashRGB = '255,255,255'; bloodAt(brute.x, brute.z, 1.5, 14); }
function damage(e, n, crit, hx, hz, hy) {
  shotsH++; hitmarker(crit); sfx.hit(crit);
  if (e === brute) { if (brute.state === 'dead') return; if (brute.state === 'sleep') wakeBrute(); brute.hp -= n; brute.flash = 1; bloodAt(hx, hz, hy, 2); if (brute.hp <= 0) killBrute(); return; }
  if (e === boss) { if (boss.state !== 'fight' || wormHidden()) return; boss.hp -= n; boss.flash = 1; bloodAt(hx, hz, hy, 2); bossHpCheck(); return; }
  if (e.t === 'barrel') { if (!e.alive) return; e.hp -= n; if (e.hp <= 0) boomBarrel(e); else parts.push({ x: hx, z: hz, y: hy, vx: 0, vz: 0, vy: 1, life: 0.15, tex: FX_.spark, mpp: 0.05 }); return; }
  if (e.dead) return; e.hp -= n; e.flash = 1; bloodAt(hx, hz, hy, 2);
  if (e.t === 'liz') { alert(e); if (e.hp > 0 && (e.painT || 0) < performance.now()) { e.painT = performance.now() + 380; sfx.voice(VK2[e.kind] || 'walker', 'hurt', Math.max(0.5, vdist(e.x, e.z))); } }
  if (e.hp <= 0) e.t === 'liz' ? killLiz(e) : killSk(e);
}

/* ---- lizards */
const tmpd = { x: 0, z: 0 };
function moveEnt(e, dx, dz, sp, dt) { e.x += dx * sp * dt; e.z += dz * sp * dt; resolve(e, e.r); for (const o of liz) if (o !== e && !o.dead) { const ex = e.x - o.x, ez = e.z - o.z, d = Math.hypot(ex, ez); if (d < 0.9 && d > 1e-4) { e.x += ex / d * (0.9 - d) * 0.5; e.z += ez / d * (0.9 - d) * 0.5; } } }
function updateLiz(e, dt) {
  e.flash = Math.max(0, e.flash - dt * 6);
  if (e.dead) { e.dyT += dt; return; }
  const k = HK[e.kind], dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz); e.moving = false;
  const los = losClear(e.x, e.z, P.x, P.z);
  if (e.state === 'patrol') {
    if (d < k.see && los && (d < 6 || Math.abs(((Math.atan2(dx, dz) - e.yaw + 3 * Math.PI) % TAU) - Math.PI) < 1.6)) alert(e);
    e.patT -= dt; if (e.patT <= 0) { e.patT = rnd(2, 4); e.yaw += rnd(-1.6, 1.6); }
    return;
  }
  if (!los) { e.lose += dt; if (e.lose > 12 && d > 25) { e.state = 'patrol'; return; } } else e.lose = 0;
  if (e.atk > 0) {
    e.atk += dt / (e.kind === 'runner' ? 0.42 : 0.65); e.yaw = Math.atan2(dx, dz);
    if (e.atk >= 0.5 && !e.hitDone) { e.hitDone = true; if (e.kind !== 'spitter') sfx.voice(VK2[e.kind] || 'walker', 'attack', vdist(e.x, e.z)); if (e.kind === 'spitter') { projs.push({ x: e.x, z: e.z, y: 1.4, vx: dx / d * 9, vz: dz / d * 9, kind: 'acid', dmg: 12, life: 3 }); sfx.spit(); } else if (d < k.reach + 0.8) { hurt(k.dmg); sfx.swipe(); } }
    if (e.atk >= 1) { e.atk = 0; e.atkCd = e.kind === 'spitter' ? 1.8 : e.kind === 'runner' ? 0.5 : 0.9; }
    return;
  }
  e.atkCd -= dt; e.spitT -= dt;
  if (e.kind === 'spitter') {
    if (los && d < 12 && d > 4) { e.yaw = Math.atan2(dx, dz); if (e.atkCd <= 0) { e.atk = 0.001; e.hitDone = false; } return; }
    if (los && d <= 4) { moveEnt(e, -dx / d, -dz / d, k.speed, dt); e.moving = true; e.yaw = Math.atan2(dx, dz); return; }
  } else if (d < k.reach && los) { if (e.atkCd <= 0) { e.atk = 0.001; e.hitDone = false; } e.yaw = Math.atan2(dx, dz); return; }
  steer(e, tmpd); e.yaw = Math.atan2(tmpd.x, tmpd.z); moveEnt(e, tmpd.x, tmpd.z, k.speed * (e.kind === 'runner' && los && d < 8 ? 1.6 : 1) * (state === 'play' ? 1 : 0), dt); e.moving = true; e.wp += dt * (2.5 + k.speed * 1.1);
}
function sprLiz(e) {
  const k = e.kind;
  if (e.dead) { const c = Math.min(4, Math.floor(e.dyT / 0.2)), S = fr(k, 'death', c); S.flipX = e.flip; S.x = e.x; S.z = e.z; S.flash = e.flash; return S; }
  const ci = dirIdx(e, e.yaw); let row;
  if (e.atk > 0) row = e.atk < 0.5 ? 'atk0' : 'atk1'; else if (e.moving) row = 'walk' + (Math.floor(e.wp) & 3); else row = 'idle';
  const S = fr(k, row, ci); S.x = e.x; S.z = e.z; S.flash = e.flash; return S;
}

/* ---- skitters */
function updateSk(e, dt) {
  e.flash = Math.max(0, e.flash - dt * 6); if (e.dead) { e.dyT += dt; return; }
  const dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz); e.biteCd -= dt;
  if (e.mode === 'ceil') {
    steer(e, tmpd); e.yaw = Math.atan2(tmpd.x, tmpd.z); e.x += tmpd.x * 4.2 * dt; e.z += tmpd.z * 4.2 * dt; resolve(e, 0.4); e.wp += dt * 14;
    if (d < 4.8 && losClear(e.x, e.z, P.x, P.z)) { e.mode = 'drop'; e.vy = 0; sfx.squeak(); }
  } else if (e.mode === 'drop') {
    e.vy += 16 * dt; e.yy -= e.vy * dt; e.yaw = Math.atan2(dx, dz);
    if (e.yy <= 0) { e.yy = 0; e.mode = 'floor'; }
  } else {
    if (e.bite > 0) { e.bite += dt / 0.3; if (e.bite >= 0.5 && !e.hitDone) { e.hitDone = true; if (d < 1.7) hurt(8); } if (e.bite >= 1) { e.bite = 0; e.biteCd = 0.8; } return; }
    if (d < 1.2 && e.biteCd <= 0) { e.bite = 0.001; e.hitDone = false; return; }
    steer(e, tmpd); e.yaw = Math.atan2(tmpd.x, tmpd.z); e.x += tmpd.x * 5.2 * dt; e.z += tmpd.z * 5.2 * dt; resolve(e, 0.4); e.wp += dt * 16;
  }
}
function sprSk(e) {
  let S;
  if (e.dead) { S = fr('skitter', 'death', e.flipDead ? 1 : 0); S.flipX = false; }
  else { const ci = dirIdx(e, e.yaw); S = e.bite > 0 ? fr('skitter', 'bite', ci) : fr('skitter', 'walk' + (Math.floor(e.wp) & 3), ci); }
  S.x = e.x; S.z = e.z; S.flash = e.flash; const m = S.mpp;
  if (!e.dead && (e.mode === 'ceil' || (e.mode === 'drop' && e.yy > WH * 0.5))) { S.flipY = true; S.y = e.yy - S.sh * m + A.skitter.meta.m * m; } else S.y = e.yy - A.skitter.meta.m * m;
  return S;
}

/* ---- brute */
function wakeBrute() { if (brute.state !== 'sleep') return; brute.state = 'roar'; brute.t = 1.1; sfx.roar(); toast('BRUTE', 1400); $('bossName').textContent = 'BRUTE'; }
function bruteHeal() { return brute.hp < brute.max * 0.5 ? 1.3 : 1; }
function updateBrute(dt) {
  const b = brute; b.flash = Math.max(0, b.flash - dt * 6);
  const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz), los = losClear(b.x, b.z, P.x, P.z);
  if (b.state === 'dead') { b.deadT += dt; return; }
  if (b.state === 'sleep') { const c = Math.floor(P.x / CS), z = Math.floor(P.z / CS); if ((c >= HALL.x0 && c <= HALL.x1 && z >= HALL.z0 && z <= HALL.z1) || (d < 9 && los)) wakeBrute(); return; }
  b.cd -= dt;
  if (b.state === 'roar') { b.yaw = Math.atan2(dx, dz); b.t -= dt; if (b.t <= 0) b.state = 'approach'; return; }
  if (b.state === 'approach') {
    steer(b, tmpd); b.yaw = Math.atan2(tmpd.x, tmpd.z); const sp = d > 2.7 ? 3.4 * bruteHeal() : 0; b.x += tmpd.x * sp * dt; b.z += tmpd.z * sp * dt; resolve(b, b.r); b.wp += dt * 4.2;
    if (b.cd <= 0 && d < 3.4) { b.state = 'windup'; b.t = 0.55; b.chargeIt = false; }
    else if (b.cd <= 0 && d > 8 && los && Math.random() < 0.01 * 60 * dt) { b.state = 'windup'; b.t = 0.7; b.chargeIt = true; }
  } else if (b.state === 'windup') {
    b.yaw = Math.atan2(dx, dz); b.t -= dt;
    if (b.t <= 0) { if (b.chargeIt) { b.state = 'charge'; b.t = 1.0; b.charge = { x: dx / d, z: dz / d }; b.hitDone = false; sfx.roar(); } else { b.state = 'swipe'; b.t = 0.22; b.hitDone = false; sfx.swipe(); } }
  } else if (b.state === 'swipe') {
    b.t -= dt; if (!b.hitDone && b.t < 0.11) { b.hitDone = true; if (d < 4.0) hurt(28); }
    if (b.t <= 0) { b.state = 'approach'; b.cd = 1.7; }
  } else if (b.state === 'charge') {
    b.t -= dt; b.x += b.charge.x * 11 * dt; b.z += b.charge.z * 11 * dt; b.wp += dt * 9; const wall = resolve(b, b.r);
    if (!b.hitDone && d < 2.2) { b.hitDone = true; hurt(32); }
    if (d < 2.0) { b.x -= b.charge.x * 11 * dt; b.z -= b.charge.z * 11 * dt; b.t = Math.min(b.t, 0.05); }
    if (wall || b.t <= 0) { b.state = 'stun'; b.t = wall ? 1.4 : 0.6; if (wall) { flashA = 0.25; sfx.boom(); } }
  } else if (b.state === 'stun') { b.t -= dt; if (b.t <= 0) { b.state = 'approach'; b.cd = 1.8; } }
}
function sprBrute() {
  const b = brute; let S;
  if (b.state === 'dead') S = fr('brute', 'misc', Math.min(4, Math.floor(b.deadT / 0.38)));
  else if (b.state === 'roar') S = fr('brute', 'misc', 5);
  else if (b.state === 'stun') S = fr('brute', 'misc', 6);
  else { const ci = dirIdx(b, b.yaw); const row = b.state === 'windup' ? 'windup' : b.state === 'swipe' ? 'swipe' : b.state === 'charge' ? 'charge' + (Math.floor(b.wp) & 1) : b.state === 'sleep' ? 'walk0' : 'walk' + (Math.floor(b.wp) & 3); S = fr('brute', row, ci); }
  S.x = b.x; S.z = b.z; S.flash = b.flash; return S;
}

/* ---- boss */
function startMain() {
  gStage = 'main'; grid[DOOR.cz * MW + DOOR.cx] = 2; door.open = false; toast('DOOR SEALED // NO ESCAPE', 2200); const c = cc(DOOR.cx, 2); boss.x = c.x; boss.z = c.z; boss.yaw = Math.PI; boss.state = 'cine'; cineT = CINE; $('bossName').textContent = bossDef().name; $('bossBar').classList.remove('enr'); { const d = bossDef(); boss.hp = boss.max = Math.round(800 * SM * d.hp); boss.kind = d.k; }
  document.body.classList.add('cine'); $('cineBars').classList.add('on'); $('bcName').textContent = bossDef().name; $('bcSub').textContent = BINTRO2[bossDef().k].sub; boss.c1 = boss.c2 = false; $('bossCard').classList.add('on'); sfx.roar();
}
function bossHpCheck() {
  if (!boss.p2 && boss.hp <= boss.max * 0.5) {
    boss.p2 = true; boss.stagger = 1.3; boss.chargeT = 6; boss.novaT = 6; sfx.roar(); flashA = 0.6; flashRGB = '255,40,20'; toast('ENRAGED', 1800); $('bossBar').classList.add('enr');
  }
  if (boss.hp <= 0 && boss.state !== 'dead') { boss.state = 'dead'; boss.deadT = 0; boss.hp = 0; kills++; sfx.roar(); flashA = 0.9; flashRGB = '255,255,255'; for (const s of sks) if (!s.dead) killSk(s, true); }
}
function bossShoot(dx, dz, d, kind, dmg, sp) { projs.push({ x: boss.x + dx / d * 1.6, z: boss.z + dz / d * 1.6, y: 2.0, vx: dx / d * sp, vz: dz / d * sp, kind, dmg, life: 4 }); }
function updateBoss(dt) {
  const b = boss; b.flash = Math.max(0, b.flash - dt * 6); b.recoil = Math.max(0, b.recoil - dt * 4);
  if (b.state === 'dormant') return;
  if (b.state === 'cine') { b.yaw = Math.PI; return; }
  const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz) || 1;
  if (b.state === 'dead') {
    b.deadT += dt; if (Math.random() < dt * 5) { flashA = Math.max(flashA, 0.35); flashRGB = Math.random() < 0.5 ? '255,200,120' : '255,255,255'; sfx.boom(); bloodAt(b.x + rnd(-1.5, 1.5), b.z + rnd(-1.5, 1.5), rnd(0.5, 3.5), 4, 'spark'); }
    if (b.deadT > 3.4 && state === 'play') { if (!door.open) { door.open = true; grid[DOOR.cz * MW + DOOR.cx] = 0; toast('THE LAST DOOR IS OPEN', 2400); sfx.boom(); $('obj').textContent = 'THE LAST DOOR IS OPEN // GO BACK SOUTH'; } else if (P.z / CS > DOOR.cz + 1) endGame(true); } return;
  }
  if (b.kind === 'worm') { updateWorm2(dt, dx, dz, d); return; }
  b.yaw = Math.atan2(dx, dz);
  if (b.stagger > 0) { b.stagger -= dt; b.roarOn = true; return; } b.roarOn = false;
  if (b.nova > 0) { b.nova -= dt; b.roarOn = true; if (b.nova <= 0) { const gap = (Math.random() * 18) | 0; for (let i = 0; i < 18; i++) { if ((i - gap + 18) % 18 < 3) continue; const a = i / 18 * TAU; projs.push({ x: b.x, z: b.z, y: 1.8, vx: Math.sin(a) * 10, vz: Math.cos(a) * 10, kind: 'nova', dmg: 16, life: 3.5 }); } sfx.boom(); flashA = 0.3; flashRGB = '255,40,40'; b.novaT = rnd(8, 11); } return; }
  if (b.charge) {
    b.t -= dt; b.x += b.charge.x * 10 * dt; b.z += b.charge.z * 10 * dt; b.wp += dt * 8; const wall = resolve(b, b.r);
    if (!b.hitDone && d < 2.6) { b.hitDone = true; hurt(30); }
    if (wall || b.t <= 0) { b.charge = null; b.stagger = wall ? 1.0 : 0.3; if (wall) { sfx.boom(); flashA = 0.25; } } return;
  }
  b.strafeT -= dt; if (b.strafeT <= 0) { b.strafe = -b.strafe; b.strafeT = rnd(1.5, 3); }
  const sp = (b.p2 ? 3.8 : 3.0) * bossDef().sp; let mx = 0, mz = 0; b.moving = false;
  if (b.burst <= 0) {
    if (d > 13) { mx = dx / d; mz = dz / d; } else if (d < 7) { mx = -dx / d; mz = -dz / d; } else { mx = -dz / d * b.strafe; mz = dx / d * b.strafe; }
    b.x += mx * sp * dt; b.z += mz * sp * dt; b.moving = true; b.wp += dt * 4.5; resolve(b, b.r);
    const c = Math.floor(b.x / CS), z = Math.floor(b.z / CS); if (c < REACT.x0 || c > REACT.x1 || z > REACT.z1) { b.x = clamp(b.x, (REACT.x0 + 0.6) * CS, (REACT.x1 + 0.4) * CS); b.z = clamp(b.z, 1.6 * CS, (REACT.z1 + 0.4) * CS); }
  }
  b.shootT -= dt; if (b.shootT <= 0 && b.burst <= 0) { b.burst = 3; b.burstT = 0; b.shootT = b.p2 ? 2.0 : 2.8; }
  if (b.burst > 0) { b.burstT -= dt; if (b.burstT <= 0) { b.burst--; b.burstT = 0.22; bossShoot(dx, dz, d, 'orb', 14, 14); b.recoil = 1; sfx.orb(); } }
  b.chargeT -= dt; if (b.chargeT <= 0 && b.burst <= 0 && d > 5) { b.chargeT = b.p2 ? 7 : 10; b.charge = { x: dx / d, z: dz / d }; b.t = 1.1; b.hitDone = false; sfx.roar(); }
  if (b.p2) { b.novaT -= dt; if (b.novaT <= 0 && b.burst <= 0) { b.nova = 1.2; toast('NOVA', 1000); sfx.roar(); } }
}
const wormHidden = () => boss.kind === 'worm' && (boss.wst === 'burrow' || boss.wst === 'warn');
let wormHintT = 0;
function updateWorm2(dt, dx, dz, d) {
  const b = boss, sp = b.p2 ? 1.35 : 1; b.yaw = Math.atan2(dx, dz); if (!b.wst) { b.wst = 'exposed'; b.wt = 0; b.emerge = 1; b.spitT = 1.5; b.biteCd = 1.2; }
  b.wt += dt; b.moving = false; wormHintT -= dt;
  if (b.wst === 'exposed') {
    b.emerge = Math.min(1, b.emerge + dt * 2); b.wp += dt * 3; b.moving = true;
    b.spitT -= dt; if (b.spitT <= 0) { bossShoot(dx, dz, d, 'acid', 14, 11); b.recoil = 1; sfx.orb(); b.spitT = b.p2 ? 1.1 : 1.7; }
    b.biteCd -= dt; if (d < 6.5 && b.biteCd <= 0) { b.biteCd = 1.5; hurt(24); b.recoil = 1; sfx.swipe(); }
    if (b.wt > (b.p2 ? 3.4 : 4.6)) { b.wst = 'dive'; b.wt = 0; sfx.roar(); }
  } else if (b.wst === 'dive') {
    b.emerge = Math.max(0, b.emerge - dt * 1.7 * sp); if (b.emerge <= 0) { b.wst = 'burrow'; b.wt = 0; sfx.boom(); }
  } else if (b.wst === 'burrow') {
    b.emerge = 0; const v = 7.5 * sp; b.x += dx / d * v * dt; b.z += dz / d * v * dt;
    if (Math.random() < dt * 14) bloodAt(b.x, b.z, 0.2, 2, 'spark');
    if (b.wt > 2.2 / sp) { b.wst = 'warn'; b.wt = 0; b.rx = P.x; b.rz = P.z; b.x = b.rx; b.z = b.rz; sfx.roar(); }
    b.x = clamp(b.x, (REACT.x0 + 0.6) * CS, (REACT.x1 + 0.4) * CS); b.z = clamp(b.z, 1.6 * CS, (REACT.z1 + 0.4) * CS);
  } else if (b.wst === 'warn') {
    b.rx = clamp(b.rx, (REACT.x0 + 0.6) * CS, (REACT.x1 + 0.4) * CS); b.rz = clamp(b.rz, 1.6 * CS, (REACT.z1 + 0.4) * CS); b.x = b.rx; b.z = b.rz;
    if (wormHintT <= 0) { wormHintT = 9; toast('RED RING = IMPACT ZONE // GET OUT', 2200); }
    if (b.wt > 0.95 / sp) {
      b.wst = 'exposed'; b.wt = 0; b.emerge = 0.15; b.spitT = 1.2; b.biteCd = 1.2; sfx.boom(); flashA = Math.max(flashA, 0.3); flashRGB = '200,150,90'; bloodAt(b.x, b.z, 0.4, 14, 'spark');
      const dd = Math.hypot(P.x - b.x, P.z - b.z); if (dd < 3.4) hurt(36); else if (b.p2 && dd < 7.5) hurt(16);
    }
  }
}
function sprBoss() {
  const b = boss; let S;
  if (b.kind === 'worm' || b.kind === 'many') {
    const k = b.kind;
    if (b.state === 'dead') S = fr(k, 'death', Math.min(3, Math.floor(b.deadT / 0.7)));
    else if (b.stagger > 0 || b.nova > 0 || b.charge || b.recoil > 0.3) S = fr(k, 'bite', 0);
    else S = fr(k, 'walk' + (b.moving ? Math.floor(b.wp) & 3 : 0), 0);
  } else if (b.state === 'dead') S = fr('boss', 'misc', 1 + Math.min(4, Math.floor(b.deadT / 0.5)));
  else if (b.stagger > 0 || b.nova > 0) S = fr('boss', 'misc', 0);
  else { const ci = dirIdx(b, b.yaw); S = fr('boss', b.charge ? 'charge' : b.recoil > 0.3 ? 'shoot' : b.moving ? 'walk' + (Math.floor(b.wp) & 3) : 'idle', ci); }
  if (b.kind === 'worm' || b.kind === 'many') { let k = b.kind === 'worm' ? 0.5 : 0.75; if (b.kind === 'worm') k *= Math.max(0.06, b.emerge === undefined ? 1 : b.emerge); S.mpp *= k; S.y *= k; }
  S.x = b.x; S.z = b.z; S.flash = b.flash; return S;
}

/* ================================================================= weapons */
function applyHud() {
  const W_ = WEAPONS[wst.pend || wst.cur], res = wst.ammo[W_.ammo];
  $('wName').textContent = W_.name; $('wMag').textContent = W_.id === 'rifle' ? wst.mag : res; $('wRes').textContent = W_.id === 'rifle' ? '/ ' + wst.ammo.bullets : AMMO_LABEL[W_.ammo];
  $('wAmmo').classList.toggle('low', (W_.id === 'rifle' ? wst.mag : res) <= 5);
  $('wList').innerHTML = ORDER.map((o, i) => `<span class="${wst.owned[o] ? (o === (wst.pend || wst.cur) ? 'on' : '') : 'lock'}">${i + 1}</span>`).join('');
}
function switchTo(id) { if (!wst.owned[id]) { toast(WEAPONS[id].name + ' NOT FOUND', 1100); return; } if (id === wst.cur && !wst.pend) return; if (id === wst.pend) return; wst.pend = id; wst.reloadT = 0; sfx.swap(); }
function cycle(d) { const i = ORDER.indexOf(wst.pend || wst.cur); for (let k = 1; k <= ORDER.length; k++) { const n = ORDER[(i + d * k + 40) % ORDER.length]; if (wst.owned[n]) { switchTo(n); return; } } }
function startReload() { if (wst.cur !== 'rifle' || wst.reloadT > 0 || wst.pend || wst.mag >= MAG || wst.ammo.bullets <= 0) return; wst.reloadT = 1.5; sfx.reload(); }
function candidates() {
  const L = [];
  for (const e of liz) if (!e.dead) L.push({ e, S: sprLiz(e) });
  for (const e of sks) if (!e.dead) L.push({ e, S: sprSk(e) });
  for (const b of barrels) if (b.alive) L.push({ e: b, S: simple(BARREL_TX, b.x, b.z, 0, 1 / 25, 0.15) });
  if (gStage === 'mid' && brute.state !== 'dead') L.push({ e: brute, S: sprBrute() });
  if (boss.state === 'fight' && !wormHidden()) L.push({ e: boss, S: sprBoss() });
  for (const c of L) c.pr = project(c.S); return L.filter(c => c.pr).sort((a, b) => a.pr.depth - b.pr.depth);
}
function pointHit(cands, px, py) {
  for (const c of cands) {
    const pr = c.pr; if (px < pr.x0 - 2 || px > pr.x0 + pr.dw + 2 || py < pr.y0 - 2 || py > pr.y0 + pr.dh + 2) continue;
    const xi = clamp(px | 0, 0, W - 1); if (pr.depth > zbuf[xi]) continue;
    let ok = false; for (const [ox, oy] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2]]) if ((sample(c.S, pr, px + ox, py + oy) >>> 24) > 110) { ok = true; break; }
    if (ok) return c;
  } return null;
}
function autoAim(cands, px, py) {   /* DOOM-style vertical auto-aim: if the crosshair column crosses an enemy sprite, hit the opaque pixel nearest to the crosshair height */
  for (const c of cands) {
    const pr = c.pr; if (px < pr.x0 || px > pr.x0 + pr.dw) continue;
    const xi = clamp(px | 0, 0, W - 1); if (pr.depth > zbuf[xi]) continue;
    let best = null, bd = 1e9; for (let y = Math.max(0, pr.y0 | 0); y < Math.min(H, pr.y0 + pr.dh); y += 3) { if ((sample(c.S, pr, px, y) >>> 24) > 110) { const d = Math.abs(y - py); if (d < bd) { bd = d; best = y; } } }
    if (best !== null) return { c, y: best };
  } return null;
}
function hitscan(cands, offX, offY, dmg, critMul) {
  const px = W / 2 + offX; let py = H / 2 + offY, c = pointHit(cands, px, py); if (!c) { const a = autoAim(cands, px, py); if (a) { c = a.c; py = a.y; } } const xi = clamp(px | 0, 0, W - 1), cam = 2 * xi / W - 1;
  const rdx = FX + RX * PL * cam, rdz = FZ + RZ * PL * cam;
  if (c) {
    const dm = c.pr.depth * CS, hx = P.x + rdx * dm, hz = P.z + rdz * dm, fy = (py - c.pr.y0) / c.pr.dh, crit = !c.S.flipY && fy < (c.e === brute || c.e === boss ? 0.3 : c.e.t === 'sk' ? -1 : 0.2);
    damage(c.e, dmg * (crit ? critMul : 1), crit, hx, hz, EYE - (py - HZ) / c.pr.s); return;
  }
  const dm = zbuf[xi] * CS; if (dm < 60) secretShot(P.x + rdx * dm * 1.03, P.z + rdz * dm * 1.03); if (dm < 60) parts.push({ x: P.x + rdx * dm * 0.98, z: P.z + rdz * dm * 0.98, y: EYE - (py - HZ) / (H / (zbuf[xi] * WH)), vx: 0, vz: 0, vy: 0, life: 0.12, tex: FX_.spark, mpp: 0.05 });
}
let loadT = 0, loadTot = 1;   /* shotgun reload show: the gun dips and tilts while shells go in */
function startLoad(tot, n) { loadT = loadTot = tot; for (let i = 0; i < n; i++) setTimeout(() => { if (wst.cur === 'shotgun' || wst.cur === 'twin') sfx.reload(0); }, (0.25 + i * 0.22) * tot * 1000); setTimeout(() => { if (wst.cur === 'shotgun' || wst.cur === 'twin') { sfx.reload(1); } }, (0.25 + n * 0.22) * tot * 1000); }
function tryFire() {
  if (wst.reloadT > 0 || wst.pend || wst.swT > 0.05 || P.hp <= 0 || P.cd > 0) return;
  const id = wst.cur;
  if (id === 'rifle') {
    if (wst.mag <= 0) { sfx.dry(); P.cd = 0.3; if (wst.ammo.bullets > 0) startReload(); return; }
    wst.mag--; shotsF++; sfx.shot(); P.cd = 0.09; P.kick = 1; wst.fireT = 0.06; hitscan(candidates(), rnd(-2, 2), rnd(-2, 2), 14, 2.4); if (wst.mag === 0 && wst.ammo.bullets > 0) setTimeout(startReload, 220);
  } else if (id === 'shotgun') {
    if (wst.ammo.shells <= 0) { sfx.dry(); P.cd = 0.3; return; }
    wst.ammo.shells--; shotsF++; sfx.shotgun(); P.cd = 0.85; P.kick = 3.4; kickN += 0.3; startLoad(1.0, 1); flashA = Math.max(flashA, 0.18); flashRGB = '255,200,120'; wst.fireT = 0.1; const cs = candidates(); for (let i = 0; i < 9; i++) hitscan(cs, rnd(-34, 34), rnd(-16, 16), 12, 2.4);
  } else if (id === 'twin') {
    if (wst.ammo.shells < 2) { sfx.dry(); P.cd = 0.3; return; }
    wst.ammo.shells -= 2; shotsF++; sfx.shotgun(); setTimeout(() => sfx.shotgun(), 70); P.cd = 1.15; P.kick = 5.5; kickN += 0.55; startLoad(1.25, 2); wst.fireT = 0.14; flashA = Math.max(flashA, 0.25); flashRGB = '255,200,120'; const cs = candidates(); for (let i = 0; i < 18; i++) hitscan(cs, rnd(-44, 44), rnd(-20, 20), 12, 2.4);
  } else if (id === 'rocket') {
    if (wst.ammo.rockets < 1) { sfx.dry(); P.cd = 0.3; return; }
    wst.ammo.rockets--; shotsF++; sfx.shotgun(1.5); sfx.plasma(0.6); P.cd = 1.0; P.kick = 5; kickN += 0.4; wst.fireT = 0.16; flashA = Math.max(flashA, 0.3); flashRGB = '255,190,110';
    projs.push({ x: P.x + FX * 0.5, z: P.z + FZ * 0.5, y: 1.4, vx: FX * 30, vz: FZ * 30, kind: 'rocket', life: 3, mine: true });
  } else if (id === 'nail') {
    if (wst.ammo.nails < 1) { sfx.dry(); P.cd = 0.3; return; }
    wst.ammo.nails--; shotsF++; sfx.shot(0.55); P.cd = 0.06; P.kick = 0.8; wst.fireT = 0.05; hitscan(candidates(), rnd(-7, 7), rnd(-5, 5), 8, 2.0);
  } else {
    if (wst.ammo.cells < 2) { sfx.dry(); P.cd = 0.3; return; }
    wst.ammo.cells -= 2; shotsF++; sfx.plasma(); P.cd = 0.24; P.kick = 1; wst.fireT = 0.08; projs.push({ x: P.x + FX * 0.8 * CS * 0.2, z: P.z + FZ * 0.8 * CS * 0.2, y: 1.4, vx: FX * 36, vz: FZ * 36, kind: 'plasma', life: 2.2, mine: true });
  }
}
function boomBarrel(b) {
  if (!b.alive) return; b.alive = false; sfx.boom(1.4); flashA = Math.max(flashA, 0.75); flashRGB = '255,190,100'; slow = 0.55; setTimeout(() => { slow = 1; }, 160);
  for (let i = 0; i < 9; i++) bloodAt(b.x, b.z, 0.2 + i * 0.25, 10, 'fire');
  for (let i = 0; i < 40; i++) parts.push({ x: b.x, z: b.z, y: 0.5, vx: rnd(-7, 7), vz: rnd(-7, 7), vy: rnd(2, 9), life: rnd(0.5, 1.1), tex: FX_.spark, mpp: 0.04 });
  for (let i = 0; i < 14; i++) parts.push({ x: b.x, z: b.z, y: 0.8, vx: rnd(-3, 3), vz: rnd(-3, 3), vy: rnd(1, 5), life: rnd(0.7, 1.3), tex: FX_.fire, mpp: 0.16 });
  splash(b.x, b.z, 4.5, 130, true);
  const d = Math.hypot(P.x - b.x, P.z - b.z); if (d < 4.5 && state === 'play') hurt(Math.round(40 * (1 - d / 4.5) + 8));
  for (const o of barrels) if (o.alive && Math.hypot(o.x - b.x, o.z - b.z) < 4.5) setTimeout(() => boomBarrel(o), 140 + Math.random() * 160);
}
function splash(x, z, R, dmg, fire) {
  if (R > 2.7) secretBlast(x, z);
  if (!fire) { sfx.boom(); flashA = Math.max(flashA, 0.18); flashRGB = '120,200,255'; bloodAt(x, z, 1.2, 10, 'cyan'); }
  for (const b of barrels) if (b.alive && !fire && Math.hypot(b.x - x, b.z - z) < R + 0.4) setTimeout(() => boomBarrel(b), 90);
  const hit = (e, r) => { const d = Math.hypot(e.x - x, e.z - z); if (d < R + r) damage(e, dmg * Math.max(0.25, 1 - d / (R + r)), false, e.x, e.z, 1.2); };
  for (const e of liz) if (!e.dead) hit(e, 0.5); for (const e of sks) if (!e.dead && e.yy < 2.5) hit(e, 0.5);
  if (gStage === 'mid' && brute.state !== 'dead') hit(brute, 1.4); if (boss.state === 'fight') hit(boss, 1.6);
}
function updateWeapons(dt) {
  loadT = Math.max(0, loadT - dt); P.cd = Math.max(0, P.cd - dt); P.kick = Math.max(0, P.kick - dt * 6); wst.fireT = Math.max(0, wst.fireT - dt);
  if (wst.pend) { wst.swT = Math.min(1, wst.swT + dt / 0.16); if (wst.swT >= 1) { wst.cur = wst.pend; wst.pend = null; applyHud(); } } else if (wst.swT > 0) wst.swT = Math.max(0, wst.swT - dt / 0.2);
  if (wst.reloadT > 0) { wst.reloadT -= dt; if (wst.reloadT <= 0) { const take = Math.min(MAG - wst.mag, wst.ammo.bullets); wst.mag += take; wst.ammo.bullets -= take; } }
  if (mouseDown && state === 'play' && cineT <= 0) tryFire();
}
function drawWeapon() {
  const a = A.weapons, fw = a.meta.cw, fh = a.meta.ch, ri = Math.min(2, ORDER.indexOf(wst.cur)), fire = wst.fireT > 0 ? 1 : 0, sc = H / fh;
  const ease = x => x * x * (3 - 2 * x), sw = ease(wst.swT), rp = wst.reloadT > 0 ? Math.sin((1 - wst.reloadT / 1.5) * Math.PI) : 0;
  const bx = Math.sin(P.bob * 0.5) * 5 * (moveAmt > 0.1 ? 1 : 0), by = Math.abs(Math.sin(P.bob)) * 4 * (moveAmt > 0.1 ? 1 : 0);
  const ld = loadT > 0 ? Math.sin(Math.min(1, (1 - loadT / loadTot) / 0.85) * Math.PI) : 0, dx = (W - fw * sc) / 2 + bx + ld * 18, dy = H - fh * sc + by + P.kick * 8 + sw * 150 + rp * 40 + ld * (wst.cur === 'twin' ? 90 : 55);
  if (ORDER.indexOf(wst.cur) >= 3) { ctx.imageSmoothingEnabled = false; { const hh = H * 0.5, ww = hh * 100 / 75; ctx.drawImage(vmCanvas(wst.cur, fire), 0, 0, 100, 75, (W - ww) / 2 + W * 0.12 + bx, dy + fh * sc - hh + 6, ww, hh); } return; }
  ctx.drawImage(ri === 1 ? shotAtlas(a.img) : a.img, fire * fw, ri * fh, fw, fh, dx, dy, fw * sc, fh * sc);
}
let _shotAtlas = null;   // the scatter gun is tinted brown once so it cannot be mistaken for the grey rifle
function shotAtlas(img) { if (!_shotAtlas) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.filter = 'sepia(0.9) saturate(2.6) hue-rotate(-10deg) brightness(1.08)'; x.drawImage(img, 0, 0); _shotAtlas = c; } return _shotAtlas; }
/* first-person pixel sprites for the weapons that are not in the baked atlas (100x75 art, scaled up) */
const vmCache = {};
function vmCanvas(id, fire) {
  const key = id + fire; if (vmCache[key]) return vmCache[key];
  const c = document.createElement('canvas'); c.width = 100; c.height = 75; const x = c.getContext('2d'), R_ = (px, py, w, h, col) => { x.fillStyle = col; x.fillRect(px, py, w, h); };
  const glove = (gx, gy) => { R_(gx - 7, gy, 15, 12, '#1a1a1f'); R_(gx - 6, gy + 1, 13, 3, '#34343c'); for (let i = 0; i < 4; i++) R_(gx - 6 + i * 4, gy - 2, 3, 4, '#26262c'); R_(gx - 9, gy + 10, 19, 20, '#22242c'); };
  const flash = (fx, fy, r) => { if (!fire) return; R_(fx - r, fy - r / 2, r * 2, r, '#ff8a20'); R_(fx - r / 2, fy - r, r, r * 2, '#ffd23a'); R_(fx - r / 4, fy - r / 2, r / 2, r, '#fff6c0'); };
  if (id === 'twin') {
    for (const o of [-1, 1]) { const bx = 50 + o * 12; R_(bx - 6, 22, 12, 53, '#25272e'); R_(bx - 6, 22, 3, 53, '#7a8090'); R_(bx + 3, 22, 3, 53, '#14151a'); R_(bx - 7, 18, 14, 6, '#3a3c44'); R_(bx - 4, 18, 8, 3, '#0a0a0c'); R_(bx - 6, 44, 12, 3, '#d2641a'); flash(bx, 12, 9); }
    R_(40, 56, 20, 8, '#4a2a18'); glove(50, 58);
  } else if (id === 'rocket') {
    R_(24, 26, 52, 49, '#4a5a2c'); R_(24, 26, 9, 49, '#7a8a4c'); R_(68, 26, 8, 49, '#222e14'); R_(22, 22, 56, 7, '#2c3a1c'); R_(22, 40, 56, 5, '#dcb41c'); R_(22, 58, 56, 4, '#2c3a1c');
    R_(33, 8, 34, 15, '#b8bcc8'); R_(33, 8, 7, 15, '#e8ecf4'); R_(38, 2, 24, 8, '#8a8e9a'); R_(44, 0, 12, 4, '#dcb41c'); R_(46, 34, 8, 8, '#16161a'); R_(12, 40, 10, 24, '#2c3a1c'); R_(78, 40, 10, 24, '#2c3a1c'); flash(50, 2, 13); glove(50, 56);
  } else {
    R_(28, 38, 44, 37, '#dcb41c'); R_(28, 38, 7, 37, '#f4d44c'); R_(65, 38, 7, 37, '#8a6a10'); R_(26, 34, 48, 6, '#24262e');
    R_(30, 14, 40, 22, '#b8bcc8'); R_(30, 14, 6, 22, '#e8ecf4'); R_(30, 12, 40, 4, '#24262e'); R_(32, 28, 36, 3, '#d8a030'); for (let i = 0; i < 5; i++) R_(34 + i * 7, 18, 3, 8, '#24262e');
    R_(40, 36, 20, 4, '#24262e'); for (const o of [-10, 0, 10]) { R_(50 + o - 3, 24, 6, 12, '#8a8e9a'); R_(50 + o - 1, 22, 3, 3, '#0a0a0c'); if (fire) R_(50 + o - 2, 15, 4, 8, '#ffe08a'); }
    glove(50, 58);
  }
  return vmCache[key] = c;
}

/* ================================================================= game flow */
let moveAmt = 0;
function begin() {
  track('start', { mode: '2d', stage: STAGE, diff: diffKey });
  buildMaze(); setDiff(diffKey); const s = cc(CX, SZ); P.x = s.x; P.z = s.z; P.yaw = SD.layout.face || 0; P.hp = 100; P.cd = 0; P.kick = 0; PL = PLB();
  const f = cc(CX, SZ); bfs(CX, SZ, flow); explored.fill(0);
  Object.assign(wst, { cur: 'rifle', pend: null, owned: { rifle: true, shotgun: false, plasma: false, twin: false, rocket: false, nail: false }, mag: MAG, ammo: { bullets: 90, shells: 0, cells: 0, rockets: 0, nails: 0 }, reloadT: 0, swT: 0, fireT: 0 });
  liz = []; sks = []; pickups = []; projs = []; parts = []; barrels = [];
  score = combo = 0; comboT = 0; kills = shotsF = shotsH = 0; playTime = 0; spawnT = 6; t = 0; cineT = 0; flashA = 0; dmgA = 0; slow = 1; gStage = 'mid'; door = { open: false, t: 0 };
  const hc = cc((HALL.x0 + HALL.x1) >> 1, HLZ); Object.assign(brute, { x: hc.x, z: hc.z, yaw: 0, hp: Math.round(420 * SM), max: Math.round(420 * SM), state: 'sleep', t: 0, cd: 2, wp: 0, deadT: 0, flash: 0, charge: null });
  Object.assign(boss, { wst: null, emerge: 1, kind: 'boss', x: 0, z: 0, hp: Math.round(800 * SM), max: Math.round(800 * SM), state: 'dormant', t: 0, deadT: 0, flash: 0, p2: false, strafeT: 2, shootT: 2.5, burst: 0, chargeT: 8, charge: null, novaT: 9, nova: 0, stagger: 0, recoil: 0, roarOn: false });
  document.body.classList.remove('cine'); $('cineBars').classList.remove('on'); $('bossCard').classList.remove('on'); $('flash').style.opacity = 0;
  $('bossName').textContent = 'BRUTE'; $('bossBar').classList.remove('enr'); $('boss').style.display = 'none';
  const cells = spawnCells.slice().sort(() => Math.random() - 0.5);
  const bl = !!SD.bossless, nL = bl ? Math.min(24, Math.round((6 + STAGE * 2) * 1.5)) : Math.min(12, 6 + STAGE * 2), nS = bl ? Math.min(8, 4 + STAGE) : Math.min(4, 2 + STAGE);
  for (let i = 0; i < nL && i < cells.length; i++) { const c = cc(cells[i][0], cells[i][1]), r = Math.random(); spawnLiz(r < 0.5 ? 'walker' : r < 0.8 ? 'runner' : 'spitter', c.x, c.z); }
  for (let i = nL; i < nL + nS && i < cells.length; i++) { const c = cc(cells[i][0], cells[i][1]); spawnSk(c.x, c.z, Math.random() < 0.6); }
  const de = deadEnds.slice().sort((a, b) => startFlow[b[1] * MW + b[0]] - startFlow[a[1] * MW + a[0]]);
  const take = (i, type) => { if (de[i]) { const c = cc(de[i][0], de[i][1]); pickups.push({ type, x: c.x, z: c.z, t: Math.random() * 6 }); } };
  { const bc = spawnCells.slice().sort(() => Math.random() - 0.5); for (const [cx, cz] of bc) { if (barrels.length >= 9) break; const c = cc(cx, cz), bx = c.x + rnd(-0.9, 0.9), bz = c.z + rnd(-0.9, 0.9); if (G(Math.floor(bx / CS), Math.floor(bz / CS)) !== 0 || barrels.some(o => Math.hypot(o.x - bx, o.z - bz) < 7)) continue; barrels.push({ t: 'barrel', x: bx, z: bz, hp: 30, alive: true, flash: 0 }); } }
  for (const sc of secrets) { const c = cc(sc.px, sc.pz); pickups.push({ type: 'medkit', x: c.x - 0.6, z: c.z, t: 0 }, { type: 'rockets', x: c.x + 0.6, z: c.z, t: 1 }, { type: 'shells', x: c.x, z: c.z + 0.6, t: 2 }); }
  take(1, 'shotgun'); take(3, 'plasma'); take(5, 'twin'); take(4, 'nail'); take(2, 'rocket'); for (let i = 0; i < de.length; i++) if (i < 1 || i > 5) take(i, i % 3 === 0 ? 'bullets' : i % 3 === 1 ? 'medkit' : (i % 2 ? 'nails' : 'rockets'));
  for (let i = 0; i < 5; i++) { const [cx, cz] = openCells[(Math.random() * openCells.length) | 0], c = cc(cx, cz); pickups.push({ type: ['bullets', 'shells', 'cells', 'nails', 'rockets'][i % 5], x: c.x, z: c.z, t: 0 }); }
  carryIn = 0; if (carry) { score = carryIn = carry.score; Object.assign(wst.owned, carry.owned); Object.assign(wst.ammo, carry.ammo); wst.mag = carry.mag; }
  {   // guns come one at a time by stage number (same table as the 3D game); a missed gun comes back on later stages, ammo for locked guns becomes bullets
    const UNLOCK = { shotgun: 1, plasma: 3, nail: 4, twin: 5, rocket: 7 }, AMMO_GUN = { shells: ['shotgun', 'twin'], cells: ['plasma'], nails: ['nail'], rockets: ['rocket'] }, open = g => STAGE >= UNLOCK[g];
    for (let i = pickups.length - 1; i >= 0; i--) { const p = pickups[i]; if (UNLOCK[p.type]) { if (!open(p.type) || wst.owned[p.type]) pickups.splice(i, 1); } else if (AMMO_GUN[p.type] && !AMMO_GUN[p.type].some(open)) p.type = 'bullets'; }
  }
  applyHud(); show('start', false); show('end', false); state = 'play'; lockPtr(); music.start('derelict');
  $('obj').textContent = 'FIND THE BRUTE IN THE CENTRAL HALL';
}
function endGame(win) {
  state = 'over'; mouseDown = false; music.stop(); try { document.exitPointerLock(); } catch (e) {}
  track('end', { mode: '2d', stage: STAGE, diff: diffKey, win: !!win, t: Math.round(playTime * 10) / 10, kills, acc: shotsF ? Math.min(100, Math.round(shotsH / shotsF * 100)) : 0, score: Math.round(score), x: Math.round(P.x * 10) / 10, z: Math.round(P.z * 10) / 10 });
  document.body.classList.remove('cine'); $('cineBars').classList.remove('on'); $('bossCard').classList.remove('on');
  const acc = shotsF ? Math.min(100, Math.round(shotsH / shotsF * 100)) : 0, D = DIFFS[diffKey], timeB = win ? Math.max(0, Math.round((600 - playTime) * 10)) : 0, bossB = win ? 5000 : 0, accB = Math.round(acc * 10);
  const stageTotal = Math.round((score - carryIn + timeB + bossB + accB) * D.mult), total = Math.round((score + timeB + bossB + accB) * D.mult), prev = best(), isBest = total > prev; if (isBest && !CUSTOM) localStorage.setItem('c3d.best2d.' + diffKey, total);
  const rank = !win ? 'F' : stageTotal >= 14000 ? 'S' : stageTotal >= 10000 ? 'A' : stageTotal >= 7000 ? 'B' : 'C';
  endWin = win; if (win) carry = { score: Math.round(score + timeB + bossB + accB), owned: { ...wst.owned }, ammo: { ...wst.ammo }, mag: wst.mag }; finalWin = !!win && !CUSTOM && STAGE >= FINAL_STAGE; $('bRestart').textContent = finalWin ? 'END ROLL' : win ? 'NEXT STAGE' : 'RETRY';
  $('endTitle').textContent = win ? 'STAGE ' + STAGE + ' CLEAR' : 'YOU DIED';
  $('endMsg').innerHTML = `<span class="rank">${rank}</span><br>SCORE <b>${total}</b>${isBest ? ' &nbsp; NEW BEST' : ' &nbsp; BEST ' + prev}<br><span class="sub">${diffKey.toUpperCase()} &nbsp;/&nbsp; TIME ${playTime.toFixed(1)}s &nbsp;/&nbsp; KILLS ${kills} &nbsp;/&nbsp; ACCURACY ${acc}%</span>`;
  show('end', true); if (win) clearFx(rank); window.__result = { win, total, rank, kills, acc, playTime };
}

/* ================================================================= update */
function update(dt) {
  t += dt; flick = (Math.sin(t * 3.1) > 0.97 || Math.sin(t * 11.3 + 2) > 0.985) ? 0.55 : 1;
  if (state !== 'play') return;
  if (cineT > 0) {
    cineT -= dt; const k = 1 - cineT / CINE, bi = BINTRO2[bossDef().k];
    if (boss.kind === 'worm') { const rs = Math.max(0, Math.min(1, (k - 0.15) / 0.5)); boss.emerge = Math.max(0.06, rs * rs * (3 - 2 * rs)); }
    if (k > 0.15 && !boss.c1) { boss.c1 = true; flashA = 0.9; flashRGB = bi.f1; sfx.boom(); if (boss.kind !== 'boss') sfx.roar(); }
    if (k > 0.66 && !boss.c2) { boss.c2 = true; flashA = 0.4; flashRGB = bi.f2; sfx.boom(); }
    const dx0 = 0, dx = boss.x - P.x, dz = boss.z - P.z, ty = Math.atan2(-dx, -dz); let dy = ((ty - P.yaw + Math.PI * 3) % TAU) - Math.PI; P.yaw += dy * Math.min(1, dt * 3); PL = PLB() * (1 - 0.35 * Math.sin(k * Math.PI * 0.5));
    $('bossFill').style.width = Math.min(100, k * 140) + '%'; $('boss').style.display = '';
    if (cineT < 0.9) $('bossCard').classList.remove('on');
    if (cineT <= 0) { cineT = 0; boss.state = 'fight'; boss.shootT = 1.5; document.body.classList.remove('cine'); $('cineBars').classList.remove('on'); PL = PLB(); $('obj').textContent = 'DESTROY ' + bossDef().name; toast(bossDef().name, 1200); }
  } else {
    playTime += dt;
    let fwd = 0, str = 0; if (keys.KeyW || keys.ArrowUp) fwd++; if (keys.KeyS || keys.ArrowDown) fwd--; if (keys.KeyD) str++; if (keys.KeyA) str--;
    if (document.pointerLockElement !== cv && mseen && Math.abs(mxN) > 0.12) P.yaw -= Math.sign(mxN) * (Math.abs(mxN) - 0.12) * 5.5 * dt;   /* fallback when the pointer lock is refused: steer by cursor position */
    if (document.pointerLockElement !== cv && mseen) pitchN += (clamp(-myN * 2.4, -1, 1) - pitchN) * Math.min(1, dt * 4);
    if (cineT > 0) pitchN *= 0.9;
    if (keys.ArrowLeft || keys.KeyQ) P.yaw += 2.4 * dt; if (keys.ArrowRight || keys.KeyE) P.yaw -= 2.4 * dt;
    const sp = (keys.ShiftLeft || keys.ShiftRight || dashW) ? 10.2 : 6.6, l = Math.hypot(fwd, str) || 1; moveAmt = Math.hypot(fwd, str) > 0 ? 1 : 0;
    P.x += (FX * fwd + RX * str) / l * sp * dt * (moveAmt); P.z += (FZ * fwd + RZ * str) / l * sp * dt * (moveAmt); resolve(P, 0.45); for (const b of barrels) if (b.alive) { const ex = P.x - b.x, ez = P.z - b.z, d = Math.hypot(ex, ez); if (d < 0.8 && d > 1e-3) { P.x = b.x + ex / d * 0.8; P.z = b.z + ez / d * 0.8; } } P.bob += dt * sp * 1.7 * moveAmt;
  }
  const pc = Math.floor(P.x / CS), pz = Math.floor(P.z / CS);
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const a = pc + dx, b = pz + dz; if (a >= 0 && b >= 0 && a < MW && b < MH) explored[b * MW + a] = 1; }
  comboT = Math.max(0, comboT - dt); updateWeapons(dt);
  if ((musicT -= dt) <= 0) { musicT = 0.4; let near = 0; for (const e of liz) if (!e.dead && e.state === 'chase' && Math.hypot(e.x - P.x, e.z - P.z) < 18) near++; music.setTheme(gStage === 'main' ? 'boss' : 'derelict'); music.setIntensity(Math.min(1, 0.2 + near * 0.18 + (gStage === 'main' ? 0.4 : 0))); }
  if (!updateWeapons.fl || (updateWeapons.fl -= dt) <= 0) { updateWeapons.fl = 0.3; bfs(pc, pz, flow); }
  updateHatches(dt); for (const e of liz) updateLiz(e, dt); for (const e of sks) updateSk(e, dt);
  if (gStage === 'mid') { updateBrute(dt); if (brute.state === 'dead' && brute.deadT > 1.2 && !door.open) { door.open = true; grid[DOOR.cz * MW + DOOR.cx] = 0; addScore(2000); toast(SD.bossless ? 'THE LAST DOOR IS OPEN' : 'REACTOR UNLOCKED', 2200); sfx.boom(); $('obj').textContent = SD.bossless ? 'GO THROUGH THE LAST DOOR' : 'ENTER THE REACTOR'; } if (door.open && pz <= REACT.z1 && cineT <= 0) { if (SD.bossless) { endGame(true); return; } startMain(); } }
  updateBoss(dt);
  if (gStage === 'mid') { $('boss').style.display = brute.state === 'sleep' || brute.state === 'dead' && brute.deadT > 2 ? 'none' : ''; $('bossFill').style.width = Math.max(0, brute.hp / brute.max * 100) + '%'; }
  else if (cineT <= 0) $('bossFill').style.width = Math.max(0, boss.hp / boss.max * 100) + '%';
  for (const p of pickups) { p.t += dt; if (Math.hypot(p.x - P.x, p.z - P.z) < 1.1 && !p.got) collect(p); } pickups = pickups.filter(p => !p.got);
  /* projectiles */
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i]; p.life -= dt; const sx = p.vx * dt, sz = p.vz * dt, len = Math.hypot(sx, sz) || 1e-6; let dead = p.life <= 0;
    if (!dead && cellRay(p.x, p.z, sx / len, sz / len, len + 0.1) <= len + 0.1) dead = true;
    p.x += sx; p.z += sz;
    if (p.mine) {
      if (!dead) { for (const b of barrels) if (b.alive && Math.hypot(b.x - p.x, b.z - p.z) < 0.6) dead = true; for (const e of liz) if (!e.dead && Math.hypot(e.x - p.x, e.z - p.z) < 0.9) dead = true; for (const e of sks) if (!e.dead && e.yy < 2 && Math.hypot(e.x - p.x, e.z - p.z) < 0.8) dead = true; if (gStage === 'mid' && brute.state !== 'dead' && Math.hypot(brute.x - p.x, brute.z - p.z) < 1.9) dead = true; if (boss.state === 'fight' && Math.hypot(boss.x - p.x, boss.z - p.z) < 2.2) dead = true; }
      if (dead && p.kind === 'rocket') {
        sfx.boom(1.4); flashA = Math.max(flashA, 0.75); flashRGB = '255,190,100'; kickN += 0.5;
        for (let k = 0; k < 7; k++) bloodAt(p.x, p.z, 0.2 + k * 0.3, 10, 'fire');
        for (let k = 0; k < 36; k++) parts.push({ x: p.x, z: p.z, y: 0.6, vx: rnd(-8, 8), vz: rnd(-8, 8), vy: rnd(2, 9), life: rnd(0.5, 1.1), tex: FX_.spark, mpp: 0.04 });
        for (let k = 0; k < 12; k++) parts.push({ x: p.x, z: p.z, y: 0.8, vx: rnd(-3, 3), vz: rnd(-3, 3), vy: rnd(1, 5), life: rnd(0.7, 1.3), tex: FX_.fire, mpp: 0.16 });
        splash(p.x, p.z, 5.5, 190, true);
        const dd = Math.hypot(P.x - p.x, P.z - p.z); if (dd < 5.2 && state === 'play') hurt(Math.round(66 * (1 - dd / 5.2) + 6));
        projs.splice(i, 1);
      } else if (dead) { splash(p.x, p.z, 2.6, 55); shotsH += 0; projs.splice(i, 1); }
    } else {
      if (!dead && Math.hypot(P.x - p.x, P.z - p.z) < 0.75) { hurt(p.dmg, P.x - p.vx, P.z - p.vz); dead = true; bloodAt(P.x, P.z, 1.2, 3); }
      if (dead) projs.splice(i, 1);
    }
  }
  for (let i = parts.length - 1; i >= 0; i--) { const q = parts[i]; q.life -= dt; q.vy -= 9 * dt; q.x += q.vx * dt; q.z += q.vz * dt; q.y = Math.max(0, q.y + q.vy * dt); if (q.life <= 0) parts.splice(i, 1); }
  /* reinforcements */
  dmgA = Math.max(0, dmgA - dt * 2.5); flashA = Math.max(0, flashA - dt * 1.6);
  if (brute.state === 'dead' && gStage === 'mid') slow = 1; slow = boss.state === 'dead' && boss.deadT < 0.7 ? 0.4 : 1;
}
function collect(p) {
  const W_ = wst;
  if (p.type === 'medkit') { if (P.hp >= 100) return; P.hp = Math.min(100, P.hp + 35); toast('+35 HEALTH', 900); }
  else if (p.type === 'shotgun') { W_.owned.shotgun = true; W_.ammo.shells = Math.min(AMMO_MAX.shells, W_.ammo.shells + 12); toast('SCATTER GUN', 1400); switchTo('shotgun'); }
  else if (p.type === 'twin') { W_.owned.twin = true; W_.ammo.shells = Math.min(AMMO_MAX.shells, W_.ammo.shells + 10); toast('TWIN SCATTER', 1400); switchTo('twin'); }
  else if (p.type === 'rocket') { W_.owned.rocket = true; W_.ammo.rockets = Math.min(AMMO_MAX.rockets, W_.ammo.rockets + 6); toast('ROCKET LAUNCHER // BLAST HURTS YOU TOO', 1800); switchTo('rocket'); }
  else if (p.type === 'nail') { W_.owned.nail = true; W_.ammo.nails = Math.min(AMMO_MAX.nails, W_.ammo.nails + 80); toast('NAIL GUN', 1400); switchTo('nail'); }
  else if (p.type === 'plasma') { W_.owned.plasma = true; W_.ammo.cells = Math.min(AMMO_MAX.cells, W_.ammo.cells + 40); toast('ARC CASTER', 1400); switchTo('plasma'); }
  else { const n = { bullets: 30, shells: 8, cells: 30, rockets: 4, nails: 40 }[p.type], room = AMMO_MAX[p.type] - W_.ammo[p.type]; if (room <= 0) return; W_.ammo[p.type] += Math.min(room, n); toast('+' + Math.min(room, n) + ' ' + AMMO_LABEL[p.type], 900); }
  p.got = true; sfx.pick(); applyHud();
}

/* ================================================================= render frame */
function render() {
  FX = -Math.sin(P.yaw); FZ = -Math.cos(P.yaw); RX = Math.cos(P.yaw); RZ = -Math.sin(P.yaw);
  amb = P.z / CS < REACT.z1 + 1.6 && P.x / CS > REACT.x0 - 1 ? 1.5 : 1;
  renderWorld();
  const L = [];
  const add = S => { const pr = project(S); if (pr) L.push({ S, pr }); };
  for (const e of liz) add(sprLiz(e)); for (const e of sks) add(sprSk(e));
  if (gStage === 'mid') add(sprBrute()); else if (boss.state !== 'dormant' && !wormHidden()) add(sprBoss());
  for (const b of barrels) if (b.alive) add(simple(BARREL_TX, b.x, b.z, 0, 1 / 25, 0.15));
  for (const p of pickups) { const tx = PICK[p.type], big = p.type === 'shotgun' || p.type === 'plasma' || p.type === 'twin' || p.type === 'rocket' || p.type === 'nail'; const S = simple(tx, p.x, p.z, 0.15 + Math.sin(p.t * 3) * 0.06 + (big ? 0.25 : 0), 1 / 36, 0.35); add(S); }
  for (const p of projs) { const S = simple(p.kind === 'rocket' ? FX_.fire : p.kind === 'acid' ? FX_.acid : p.kind === 'orb' ? FX_.orb : p.kind === 'nova' ? FX_.nova : FX_.bolt, p.x, p.z, p.y - 0.4, p.kind === 'rocket' ? 1 / 16 : p.kind === 'plasma' ? 1 / 36 : 1 / 42, 1); add(S); }
  for (const q of parts) add(simple(q.tex, q.x, q.z, q.y, q.mpp, 1));
  L.sort((a, b) => b.pr.depth - a.pr.depth); for (const l of L) drawSprite(l.S, l.pr);
  ctx.putImageData(img, 0, 0);
  if (gStage === 'main' && boss.kind === 'worm' && boss.wst === 'warn') {
    const pr = project({ x: boss.rx, z: boss.rz, sw: 1, sh: 1, mpp: 6.8 / 1, y: 0 });
    if (pr) { const k = boss.wt / 0.95, rx = pr.dw / 2 * (1.3 - k * 0.3), dm = pr.depth * CS, ry = rx * Math.min(0.45, 1.5 / Math.max(1, dm));
      ctx.save(); ctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(k * 14)); ctx.strokeStyle = '#ff3a1a'; ctx.fillStyle = 'rgba(255,40,20,0.22)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(pr.cx, pr.yb, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore(); }
  }
  if ((state === 'play' || state === 'over') && cineT <= 0) drawWeapon();
  /* hud */
  $('hpFill').style.width = P.hp + '%'; $('me').classList.toggle('low', P.hp < 30); $('dmg').style.opacity = dmgA * 0.8;
  const fl = $('flash'); fl.style.background = `rgb(${flashRGB})`; fl.style.opacity = flashA;
  const D = DIFFS[diffKey]; $('statTxt').innerHTML = `STAGE ${STAGE} &nbsp; SCORE ${score}${combo > 1 && comboT > 0 ? ' &nbsp; x' + (1 + Math.min(combo - 1, 5) * 0.2).toFixed(1) : ''}<br>KILLS ${kills} &nbsp; ${diffKey.toUpperCase()}`;
  const k = $('wMag'); if (wst.reloadT > 0 || hudSig() !== render.sig) { render.sig = hudSig(); applyHud(); }
  drawMap();
}
const hudSig = () => wst.cur + wst.mag + wst.ammo.bullets + wst.ammo.shells + wst.ammo.cells + wst.ammo.rockets + wst.ammo.nails + (wst.pend || '') + Object.values(wst.owned).join();
function drawMap() {
  const m = $('map'), x = m.getContext('2d'), S = 7; if (m.width !== MW * S || m.height !== MH * S) { m.width = MW * S; m.height = MH * S; } x.clearRect(0, 0, m.width, m.height); x.fillStyle = 'rgba(11,9,12,.7)'; x.fillRect(0, 0, m.width, m.height);
  for (let z = 0; z < MH; z++) for (let c = 0; c < MW; c++) { if (!explored[z * MW + c]) continue; const v = grid[z * MW + c]; x.fillStyle = v === 1 ? '#3a3040' : v === 2 && !secretAt.has(z * MW + c) ? '#ff3a2a' : '#17131a'; x.fillRect(c * S, z * S, S, S); }
  const px = P.x / CS * S, pz = P.z / CS * S; x.fillStyle = '#ff3a2a'; x.beginPath(); x.moveTo(px + FX * 6, pz + FZ * 6); x.lineTo(px - FX * 3 + RX * 3.5, pz - FZ * 3 + RZ * 3.5); x.lineTo(px - FX * 3 - RX * 3.5, pz - FZ * 3 - RZ * 3.5); x.fill();
}

/* ================================================================= input */
let dashW = false, lastW = -9;   /* double-tap W to dash */
addEventListener('keydown', e => { if (e.code === 'KeyW' && !e.repeat) { const n = performance.now(); if (n - lastW < 320) dashW = true; lastW = n; } keys[e.code] = true; if (e.code === 'KeyM') { setMuted(!isMuted()); toast(isMuted() ? 'SOUND OFF' : 'SOUND ON', 900); } if (state !== 'play') return; if (e.code === 'Digit1') switchTo('rifle'); else if (e.code === 'Digit2') switchTo('shotgun'); else if (e.code === 'Digit3') switchTo('plasma'); else if (e.code === 'Digit4') switchTo('twin'); else if (e.code === 'Digit5') switchTo('rocket'); else if (e.code === 'Digit6') switchTo('nail'); else if (e.code === 'KeyR') startReload(); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', e => { if (e.code === 'KeyW') dashW = false; keys[e.code] = false; });
addEventListener('mousedown', e => { if (e.button === 0 && state === 'play') { mouseDown = true; if (document.pointerLockElement !== cv) { lockPtr(); } } });
addEventListener('mouseup', () => { mouseDown = false; });
let musicT = 0, mxN = 0, myN = 0, mseen = false;
addEventListener('mousemove', e => { mxN = e.clientX / innerWidth - 0.5; myN = e.clientY / innerHeight - 0.5; mseen = true; if (state === 'play' && cineT <= 0 && document.pointerLockElement === cv) { P.yaw -= (e.movementX || 0) * 0.0024; pitchN = clamp(pitchN - (e.movementY || 0) * 0.0032, -1, 1); } });
addEventListener('click', () => { if (state === 'play' && document.pointerLockElement !== cv) lockPtr(); });
addEventListener('wheel', e => { if (state === 'play') cycle(e.deltaY > 0 ? 1 : -1); }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === cv) hadLock = true; else if (hadLock && state === 'play') { state = 'pause'; mouseDown = false; $('startTitle').textContent = 'PAUSED'; $('bStart').textContent = 'RESUME'; show('start', true); } });
document.querySelectorAll('#diff button').forEach(b => b.onclick = () => setDiff(b.dataset.d)); setDiff(diffKey);
$('bStart').onclick = () => { ac(); if (state === 'pause') { show('start', false); state = 'play'; lockPtr(); } else { setStage(1); carry = null; begin(); } };
$('bRestart').onclick = () => { if (finalWin) { runCredits({ stage: STAGE }); return; } if (endWin) setStage(STAGE + 1); state = 'over'; hadLock = false; begin(); };

/* ================================================================= boot */
addEventListener('resize', resize); resize();
let last = performance.now();
function frame(ts) { requestAnimationFrame(frame); const dt = Math.min(0.05, (ts - last) / 1000); last = ts; update(dt * slow); render(); }
Promise.all(['walker', 'runner', 'spitter', 'skitter', 'brute', 'boss', 'worm', 'many', 'weapons'].map(async n => { A[n] = await loadAtlas(n); })).then(() => {
  setStage(1); retintSkin(); buildMaze(); bfs(CX, SZ, flow); const s = cc(CX, SZ); P.x = s.x; P.z = s.z; $('bStart').disabled = false; $('bStart').textContent = 'START'; window.__ready = true; requestAnimationFrame(frame);
}).catch(e => { $('startMsg').textContent = 'Failed to load sprites: ' + e; });
/* surface hidden errors on screen so a missing monster can be diagnosed */
window.addEventListener('error', e => { try { toast('ERROR: ' + String(e.message).slice(0, 90), 8000); } catch (_) {} });

window.__g = { secrets, projs: () => projs, hatches, hatchAx, hatchK, get pitchN() { return pitchN; }, set pitchN(v) { pitchN = v; }, P, brute, boss, wst, get barrels() { return barrels; }, setStage, boomBarrel, get liz() { return liz; }, get sks() { return sks; }, get pickups() { return pickups; }, get projs() { return projs; }, begin, update, render, endGame, startMain, hurt, damage, tryFire, switchTo, killBrute, grid, flow, losClear, cc, HALL, REACT, DOOR, CS, get state() { return state; }, set state(v) { state = v; }, get gStage() { return gStage; }, get cineT() { return cineT; }, set cineT(v) { cineT = v; }, get score() { return score; }, keys, A, spawnLiz, spawnSk, project, candidates, sprLiz, setPL: v => { PL = v; } };
