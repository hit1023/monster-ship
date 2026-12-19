/* Stage definitions shared by the 3D (fps.js) and 2D (fps2d.js) versions.
   A stage is data: layout (generated maze or a hand-authored ASCII map), the three key rooms, a visual theme and the boss.
   Stages past the last entry loop with a new seed and rising difficulty. */

const N = 23;
const SMALL_REACT = { x0: 7, z0: 1, x1: 15, z1: 5 };
const WIDE_REACT = { x0: 3, z0: 1, x1: 19, z1: 7 };
const HALL = { x0: 8, z0: 9, x1: 14, z1: 13 };
const SPAWN = { x0: 9, z0: 19, x1: 13, z1: 21 };

/* ---- ASCII map helpers: '#' wall, '.' floor, 'D' reactor door ---- */
function canvas() { return Array.from({ length: N }, () => Array(N).fill('#')); }
function carve(m, x0, z0, x1, z1) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) m[z][x] = '.'; }
function wall(m, x0, z0, x1, z1) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) m[z][x] = '#'; }
function finish(m, react) {
  carve(m, react.x0, react.z0, react.x1, react.z1);
  const dz = react.z1 + 1; m[dz][11] = 'D';
  carve(m, SPAWN.x0, SPAWN.z0, SPAWN.x1, SPAWN.z1);
  return m.map(r => r.join(''));
}

/* CROSSROADS: a plaza hall ringed by corridors, side rooms that open onto the ring */
function crossroads() {
  const m = canvas();
  carve(m, 11, 7, 11, 8); carve(m, 1, 8, 21, 8);
  carve(m, 1, 9, 1, 18); carve(m, 21, 9, 21, 18);
  carve(m, 8, 9, 14, 13);
  carve(m, 2, 10, 6, 12); carve(m, 16, 10, 20, 12); carve(m, 7, 11, 7, 11); carve(m, 15, 11, 15, 11);
  carve(m, 1, 14, 21, 14); carve(m, 1, 18, 21, 18);
  carve(m, 1, 15, 5, 17); carve(m, 9, 15, 13, 17); carve(m, 17, 15, 21, 17);
  return finish(m, SMALL_REACT);
}

/* OUTER HULL: one big open yard with pillar blocks, cover instead of corridors */
function yard() {
  const m = canvas();
  carve(m, 1, 9, 21, 18);
  for (const [x, z] of [[3, 10], [18, 10], [3, 16], [18, 16], [6, 13], [15, 13], [10, 11], [12, 16], [9, 16]]) wall(m, x, z, x + 1, z + 1);
  carve(m, 3, 9, 3, 9);
  return finish(m, WIDE_REACT);
}

/* LEVEL 1 is wider than it is deep (35 x 19): the reactor at the top, the hall in the middle, the start at the bottom, all centred on column 17 */
const WIDE_MAP = { w: 35, h: 19, hall: { x0: 14, z0: 8, x1: 20, z1: 12 }, react: { x0: 13, z0: 1, x1: 21, z1: 4 }, spawn: { x0: 15, z0: 14, x1: 19, z1: 16 } };

/* STAGE 7 is tall (27 x 31): the start at the bottom, a long climb to the hall, the reactor at the top */
const TALL_MAP = { w: 27, h: 31, hall: { x0: 10, z0: 12, x1: 16, z1: 16 }, react: { x0: 9, z0: 1, x1: 17, z1: 5 }, spawn: { x0: 11, z0: 25, x1: 15, z1: 27 } };

/* boss: 0 CREATURE-01, 1 DUNE WORM, 2 MANY-ARM, 3 WIDOW, 4 CHOIR, 5 WARDEN (more are appended as they are built) */
export const STAGES = [
  { id: 'derelict', title: 'DERELICT', sub: 'The ship is overrun.', boss: 0,
    layout: { type: 'maze', seed: 1337, braid: 0.9 }, react: 'small', size: WIDE_MAP,
    theme: { bg: 0x040206, dens: 0.052, hemi: [0x2b3558, 0x180b16, 0.55], wall: 0xffffff, floor: 0xffffff, ceil: 0xffffff, exposure: 0.78 } },
  { id: 'sands', mid: 1, title: 'SAND DECK', sub: 'Dust blows through a breached hold.', boss: 1,
    layout: { type: 'maze', seed: 9256, braid: 0.8 }, react: 'wide',
    theme: { bg: 0x120a03, dens: 0.046, hemi: [0x9a7040, 0x2a1608, 0.65], wall: 0xffd2a0, floor: 0xffdcb0, ceil: 0xd8a878, exposure: 0.9 }, skin: { h: 0.10, s: 0.9, glow: 0xff9a20 } },
  { id: 'hive', mid: 3, title: 'THE HIVE', sub: 'The walls are alive here.', boss: 2,
    layout: { type: 'maze', seed: 17175, braid: 0.7 }, react: 'wide',
    theme: { bg: 0x12030a, dens: 0.05, hemi: [0x803040, 0x240610, 0.6], wall: 0xe89aa8, floor: 0xd88090, ceil: 0xc87080, exposure: 0.9 }, skin: { h: 0.02, s: 1.2, glow: 0xc8ff30 } },
  { id: 'cryo', mid: 2, title: 'CRYO DECK', sub: 'Frost on every panel. Nothing here sleeps.', boss: 3,
    layout: { type: 'ascii', rows: crossroads() }, react: 'small',
    theme: { bg: 0x030a12, dens: 0.04, hemi: [0x3a6aa0, 0x081420, 0.65], wall: 0xa8d0ff, floor: 0x90b8e8, ceil: 0x7aa0d0, exposure: 0.92 }, skin: { h: 0.55, s: 0.8, glow: 0x30d8ff } },
  { id: 'biolab', title: 'BIO LAB', sub: 'Something grew in the tanks.', boss: 4,
    layout: { type: 'maze', seed: 33007, braid: 0.65 }, react: 'wide',
    theme: { bg: 0x030e06, dens: 0.048, hemi: [0x3a8a50, 0x082010, 0.6], wall: 0xa8ecb8, floor: 0x90d8a0, ceil: 0x78b888, exposure: 0.92 }, skin: { h: 0.25, s: 1.0, glow: 0xf0e020 } },
  { id: 'hull', mid: 3, title: 'OUTER HULL', sub: 'Open yard. Nowhere to hide.', boss: 2,
    layout: { type: 'ascii', rows: yard() }, react: 'wide',
    theme: { bg: 0x120703, dens: 0.034, hemi: [0xa05a30, 0x200c04, 0.7], wall: 0xeeb088, floor: 0xe0a070, ceil: 0xb88060, exposure: 0.95 }, skin: { h: 0.07, s: 0.7, glow: 0xffe8c0 } },
  { id: 'deck', title: 'CONTROL DECK', sub: 'It was a soldier once. It still knows how to use a rifle.', boss: 5,
    layout: { type: 'maze', seed: 4242, braid: 0.6 }, react: 'small', size: TALL_MAP,
    theme: { bg: 0x04070c, dens: 0.045, hemi: [0x4a6a90, 0x0c121c, 0.6], wall: 0xc4ccdc, floor: 0xaab4c8, ceil: 0x8c98ae, exposure: 0.85 }, skin: { h: 0.78, s: 0.9, glow: 0xff3a30 } },
];

export function stageDef(n) {
  const base = STAGES[(n - 1) % STAGES.length], lap = Math.floor((n - 1) / STAGES.length);
  const react = base.react === 'wide' ? WIDE_REACT : SMALL_REACT;
  const layout = base.layout.type === 'maze' ? { ...base.layout, seed: base.layout.seed + lap * 7919, braid: Math.max(0.5, base.layout.braid - lap * 0.05) } : base.layout;
  const m = base.size;
  return { ...base, n, layout, size: m ? { w: m.w, h: m.h } : { w: N, h: N }, rects: m ? { hall: { ...m.hall }, react: { ...m.react }, spawn: { ...m.spawn } } : { hall: { ...HALL }, react: { ...react }, spawn: { ...SPAWN } } };
}
