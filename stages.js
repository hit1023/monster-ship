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

/* more non-square maps; the numbers are width x height, always odd, and the centre column of hall / reactor / start is the same */
const MAP_A = { w: 31, h: 21, hall: { x0: 12, z0: 9, x1: 18, z1: 13 }, react: { x0: 11, z0: 1, x1: 19, z1: 5 }, spawn: { x0: 13, z0: 16, x1: 17, z1: 18 } };
const MAP_B = { w: 29, h: 25, hall: { x0: 11, z0: 11, x1: 17, z1: 15 }, react: { x0: 6, z0: 1, x1: 22, z1: 7 }, spawn: { x0: 12, z0: 19, x1: 16, z1: 21 } };
const MAP_C = { w: 21, h: 29, hall: { x0: 7, z0: 12, x1: 13, z1: 16 }, react: { x0: 6, z0: 1, x1: 14, z1: 5 }, spawn: { x0: 8, z0: 23, x1: 12, z1: 25 } };
const MAP_D = { w: 39, h: 23, hall: { x0: 16, z0: 9, x1: 22, z1: 13 }, react: { x0: 15, z0: 1, x1: 23, z1: 4 }, spawn: { x0: 17, z0: 17, x1: 21, z1: 19 } };
const MAP_E = { w: 25, h: 33, hall: { x0: 9, z0: 14, x1: 15, z1: 18 }, react: { x0: 8, z0: 1, x1: 16, z1: 5 }, spawn: { x0: 10, z0: 27, x1: 14, z1: 29 } };
const MAP_F = { w: 41, h: 25, hall: { x0: 17, z0: 10, x1: 23, z1: 14 }, react: { x0: 15, z0: 1, x1: 25, z1: 6 }, spawn: { x0: 18, z0: 19, x1: 22, z1: 21 } };

/* boss ids: 0 CREATURE-01, 1 DUNE WORM, 2 MANY-ARM, 3 WIDOW, 4 CHOIR, 5 WARDEN, 6 HELLCAT, 7 SPACE DRAGON (the last stage only).
   mid ids: 0 BRUTE, 1 GORGER, 2 PALE THING, 3 SKIN-WALKER, 4 BUTTERFLY.
   The 12 entries below are the maps and themes of one lap; they repeat forever with a new seed (stage 13 is lap 2 of entry 1, and so on up to stage 50 and beyond).
   Bosses are not stored here: a real boss waits at every stage that is a multiple of 3 (3, 6, 9, ...), picked from BOSS_ORDER, and every other stage ends when its mid-boss dies (bossless)
   and is about a bigger crowd of small enemies instead.  The mid-boss of a map shifts by one each lap so a repeated map does not repeat its monster. */
const BOSS_ORDER = [2, 1, 3, 0, 5, 4, 6];   // MANY-ARM, DUNE WORM, WIDOW, CREATURE-01, WARDEN, CHOIR, HELLCAT, then around again (a lap of the order is 21 stages)
/* The last stage of the game: clearing it plays the end roll (credits.js). Raise this number when you add stages. */
export const FINAL_STAGE = 50;
export const LEVI_STAGE = 30;   // LEVIATHAN (8): its own stage, in the open hull yard
export const BARON_STAGE = 45;   // GRAVE BARON (9): the gate near the end
export const bossFor = n => n === FINAL_STAGE ? 7 : n === LEVI_STAGE ? 8 : n === BARON_STAGE ? 9 : (n > 1 && n % 3 === 0) ? BOSS_ORDER[(n / 3 - 1) % BOSS_ORDER.length] : -1;
export const STAGES = [
  { id: 'derelict', title: 'DERELICT', sub: 'The ship is overrun.',
    layout: { type: 'maze', seed: 1337, braid: 0.9 }, react: 'small', size: WIDE_MAP,
    theme: { bg: 0x040206, dens: 0.052, hemi: [0x2b3558, 0x180b16, 0.55], wall: 0xffffff, floor: 0xffffff, ceil: 0xffffff, exposure: 0.78 } },
  { id: 'sands', mid: 1, title: 'SAND DECK', sub: 'Dust blows through a breached hold.',
    layout: { type: 'maze', seed: 9256, braid: 0.8 }, react: 'wide', size: MAP_A,
    theme: { bg: 0x120a03, dens: 0.046, hemi: [0x9a7040, 0x2a1608, 0.65], wall: 0xffd2a0, floor: 0xffdcb0, ceil: 0xd8a878, exposure: 0.9 }, skin: { h: 0.10, s: 0.9, glow: 0xff9a20 } },
  { id: 'hive', mid: 3, title: 'THE HIVE', sub: 'The walls are alive here.',
    layout: { type: 'maze', seed: 17175, braid: 0.7 }, react: 'wide', size: MAP_B,
    theme: { bg: 0x12030a, dens: 0.05, hemi: [0x803040, 0x240610, 0.6], wall: 0xe89aa8, floor: 0xd88090, ceil: 0xc87080, exposure: 0.9 }, skin: { h: 0.02, s: 1.2, glow: 0xc8ff30 } },
  { id: 'cryo', mid: 2, title: 'CRYO DECK', sub: 'Frost on every panel. Nothing here sleeps.',
    layout: { type: 'ascii', rows: crossroads() }, react: 'small',
    theme: { bg: 0x030a12, dens: 0.04, hemi: [0x3a6aa0, 0x081420, 0.65], wall: 0xa8d0ff, floor: 0x90b8e8, ceil: 0x7aa0d0, exposure: 0.92 }, skin: { h: 0.55, s: 0.8, glow: 0x30d8ff } },
  { id: 'biolab', mid: 4, title: 'BIO LAB', sub: 'Something grew in the tanks.',
    layout: { type: 'maze', seed: 33007, braid: 0.65 }, react: 'wide', size: MAP_C,
    theme: { bg: 0x030e06, dens: 0.048, hemi: [0x3a8a50, 0x082010, 0.6], wall: 0xa8ecb8, floor: 0x90d8a0, ceil: 0x78b888, exposure: 0.92 }, skin: { h: 0.25, s: 1.0, glow: 0xf0e020 } },
  { id: 'hull', mid: 3, title: 'OUTER HULL', sub: 'Open yard. Nowhere to hide. Something moves under the plating.',
    layout: { type: 'ascii', rows: yard() }, react: 'wide',
    theme: { bg: 0x120703, dens: 0.034, hemi: [0xa05a30, 0x200c04, 0.7], wall: 0xeeb088, floor: 0xe0a070, ceil: 0xb88060, exposure: 0.95 }, skin: { h: 0.07, s: 0.7, glow: 0xffe8c0 } },
  { id: 'cargo', mid: 1, title: 'CARGO BAY', sub: 'Crates stacked to the ceiling. Something has been feeding.',
    layout: { type: 'maze', seed: 5151, braid: 0.75 }, react: 'small', size: MAP_D,
    theme: { bg: 0x0a0804, dens: 0.045, hemi: [0x8a7a50, 0x1c1608, 0.6], wall: 0xe0d0a0, floor: 0xc8b888, ceil: 0xa89868, exposure: 0.88 }, skin: { h: 0.14, s: 0.8, glow: 0xffc040 } },
  { id: 'engine', mid: 2, title: 'ENGINE ROOM', sub: 'The pumps are still running. Listen.',
    layout: { type: 'maze', seed: 6262, braid: 0.6 }, react: 'small', size: MAP_E,
    theme: { bg: 0x030a0a, dens: 0.05, hemi: [0x307a80, 0x08181a, 0.6], wall: 0x98d8d8, floor: 0x80c0c4, ceil: 0x68a0a8, exposure: 0.9 }, skin: { h: 0.5, s: 0.7, glow: 0xff7a30 } },
  { id: 'nest', mid: 0, title: 'THE NEST', sub: 'She sings to the web.',
    layout: { type: 'maze', seed: 7373, braid: 0.65 }, react: 'small', size: MAP_A,
    theme: { bg: 0x08030e, dens: 0.05, hemi: [0x6a3a9a, 0x140820, 0.6], wall: 0xc8a8f0, floor: 0xa888d8, ceil: 0x8868b8, exposure: 0.9 }, skin: { h: 0.78, s: 1.0, glow: 0xff60e0 } },
  { id: 'sewer', mid: 3, title: 'WASTE TUNNELS', sub: 'It wears whatever it caught last.',
    layout: { type: 'maze', seed: 8484, braid: 0.55 }, react: 'small', size: MAP_C,
    theme: { bg: 0x050a03, dens: 0.052, hemi: [0x5a8a30, 0x101a06, 0.6], wall: 0xc4e098, floor: 0xa8c878, ceil: 0x88a860, exposure: 0.88 }, skin: { h: 0.2, s: 1.1, glow: 0xc0ff30 } },
  { id: 'deck', mid: 0, title: 'CONTROL DECK', sub: 'The bridge is silent. Something still walks it.',
    layout: { type: 'maze', seed: 4242, braid: 0.6 }, react: 'small', size: TALL_MAP,
    theme: { bg: 0x04070c, dens: 0.045, hemi: [0x4a6a90, 0x0c121c, 0.6], wall: 0xc4ccdc, floor: 0xaab4c8, ceil: 0x8c98ae, exposure: 0.85 }, skin: { h: 0.78, s: 0.9, glow: 0xff3a30 } },
  { id: 'core', mid: 0, title: 'REACTOR CORE', sub: 'The source of it all.',
    layout: { type: 'maze', seed: 1999, braid: 0.5 }, react: 'small', size: MAP_F,
    theme: { bg: 0x060205, dens: 0.05, hemi: [0x5a2a48, 0x180810, 0.6], wall: 0xf0c8d8, floor: 0xd8a8bc, ceil: 0xa87890, exposure: 0.82 }, skin: { h: 0.93, s: 1.1, glow: 0xff3a60 } },
];

/* THE LAST STAGE: a maze-free run of three rooms. The hall where two mid-bosses wait, then one huge bare hold for the last boss. */
const NEST_MAP = { w: 29, h: 33, hall: { x0: 8, z0: 18, x1: 20, z1: 24 }, react: { x0: 3, z0: 1, x1: 25, z1: 13 }, spawn: { x0: 12, z0: 28, x1: 16, z1: 30 } };
function dragonHold() {
  const m = Array.from({ length: NEST_MAP.h }, () => Array(NEST_MAP.w).fill('#')), r = (o) => carve(m, o.x0, o.z0, o.x1, o.z1);
  r(NEST_MAP.react); r(NEST_MAP.hall); r(NEST_MAP.spawn);
  carve(m, 14, 15, 14, 17); carve(m, 14, 25, 14, 27);
  carve(m, 3, 21, 7, 21); carve(m, 21, 21, 25, 21); carve(m, 3, 21, 3, 29); carve(m, 25, 21, 25, 29); carve(m, 3, 29, 11, 29); carve(m, 17, 29, 25, 29);
  m[14][14] = 'D';
  return m.map(v => v.join(''));
}
const LAST_STAGE = { id: 'hold', mid: 0, title: "THE DRAGON'S HOLD", sub: 'Nothing else is left alive down here.',
  theme: { bg: 0x080403, dens: 0.028, hemi: [0x807068, 0x160a08, 0.6], wall: 0xc0a898, floor: 0xb09888, ceil: 0x887468, exposure: 0.78 }, skin: { h: 0.04, s: 0.8, glow: 0xff5030 } };

/* MACHINE DECKS: every fifth stage is run by the machines alone (the three special last-boss stages excepted). */
export const robotStage = n => n % 5 === 0 && n !== LEVI_STAGE && n !== BARON_STAGE && n !== FINAL_STAGE;
const MACHINE_THEME = { bg: 0x0a0705, dens: 0.04, hemi: [0x8a7a68, 0x1a120a, 0.65], wall: 0xb8b0a4, floor: 0xa89c90, ceil: 0x8a8078, exposure: 0.9 };
function machineDeck(d) {   // same ground plan, but nothing on it bleeds: the walker guards the door, or the war machine where a great boss would be
  return { ...d, robot: true, mid: 5, twin: false, boss: d.bossless ? 0 : 10, theme: MACHINE_THEME, title: 'MACHINE DECK', sub: 'Maintenance units. Nothing here bleeds.' };
}
function baseStageDef(n) { const d = deckDef(n); return robotStage(n) ? machineDeck(d) : d; }
function deckDef(n) {
  if (n === FINAL_STAGE) return { ...LAST_STAGE, n, boss: 7, bossless: false, twin: true, layout: { type: 'ascii', rows: dragonHold(), braid: 0.9 }, size: { w: NEST_MAP.w, h: NEST_MAP.h }, rects: { hall: { ...NEST_MAP.hall }, react: { ...NEST_MAP.react }, spawn: { ...NEST_MAP.spawn } } };
  const boss = bossFor(n);
  let idx = (n - 1) % STAGES.length;
  if (boss === 1 || boss === 8) idx = STAGES.findIndex(s => s.id === 'hull');   // the worm needs the open yard whatever lap it comes on
  const base = STAGES[idx], lap = Math.floor((n - 1) / STAGES.length);
  const react = base.react === 'wide' ? WIDE_REACT : SMALL_REACT;
  // the worm and the LEVIATHAN need open ground; every other deck runs one way
  const road = boss === 1 || boss === 8 ? null : forwardDeck(n);
  const layout = base.layout.type === 'maze' ? { ...base.layout, seed: base.layout.seed + lap * 7919, braid: Math.max(0.5, base.layout.braid - lap * 0.05) } : base.layout;
  const m = base.size, mid = ((base.mid || 0) + lap) % 5;
  return { ...base, n, mid, boss: boss < 0 ? 0 : boss, bossless: boss < 0, twin: boss < 0 && n % 10 === 0, layout, size: m ? { w: m.w, h: m.h } : { w: N, h: N }, rects: m ? { hall: { ...m.hall }, react: { ...m.react }, spawn: { ...m.spawn } } : { hall: { ...HALL }, react: { ...react }, spawn: { ...SPAWN } },
    ...(road ? { layout: road.layout, size: { ...road.size }, rects: { hall: { ...road.rects.hall }, react: { ...road.rects.react }, spawn: { ...road.rects.spawn } } } : {}) };
}

/* FORWARD DECKS: every deck runs one way, from the start at the bottom to the last door at the top.  No turning back and no side errands: what opens a door
   lies on the way.  The doors are barred gates, so what comes next can be seen through them, and the last door carries a beacon.
   A deck is not one of a few fixed maps: it strings together two to four SEGMENTS, each drawn with its own size, side and dressing, so the combinations do not run out.
   '~' is open space: it cannot be walked but can be seen (and shot) across. */
export const GOAL_KINDS = ['switch', 'relays', 'purge', 'cells', 'hold'];
const FW = 29, FX = 14, TOP = 19;   // width, centre column, first row of the first segment below the guard's hall
/* each draws rows z0..z1 and returns nothing; z1 is the side the player comes in from.  The two rows at either end are left to the joint. */
/* what tells one stage from the next at a glance: ONE colour for the whole deck and ONE kind of great structure standing over the way.
   The two cycle out of step with each other, so neighbouring stages never share either. */
export const HUES = [['RED', 0xff3020], ['CYAN', 0x20e0e0], ['AMBER', 0xffb400], ['VIOLET', 0xb050ff], ['GREEN', 0x30e070], ['BLUE', 0x2080ff], ['MAGENTA', 0xff3090], ['WHITE', 0xe8ecff]];
export const PIECES = ['arches', 'rings', 'spires', 'cargo', 'beams', 'pipes', 'wheels', 'crystals', 'gantries'];
export const SEGMENTS = {
  avenue({ z0, z1, rint, span, pair }) {   // a broad way with things standing either side of the line of sight
    const half = rint(5, 11), cut = rint(0, 3);
    for (let z = z0; z <= z1; z++) { const d = Math.min(z - z0, z1 - z); span(z, Math.min(half, 2 + d * (cut + 1))); }
    for (let z = z0 + 3; z < z1 - 3; z += rint(4, 6)) pair(rint(2, Math.max(2, half - 3)), z, rint(1, 2), rint(1, 2));
  },
  colonnade({ z0, z1, rint, span, set }) {   // rows of posts running away into the distance
    const half = rint(6, 10), step = rint(3, 4), gap = rint(3, 4);
    for (let z = z0 + 1; z < z1; z++) span(z, half);
    for (let z = z0 + 3; z < z1 - 2; z += step) for (let d = 2; d < half; d += gap) { set(FX - d, z, '#'); set(FX + d, z, '#'); }
  },
  platforms({ z0, z1, r, rint, span, space, box }) {   // diamonds, decks or crosses hung on a narrow span
    space(); const style = rint(0, 2), len = rint(6, 9);
    for (let q = z0; q <= z1; q++) span(q, 1);   // the spine the platforms hang on
    for (let z = z0 + 1; z < z1 - 1; z += len + rint(1, 3)) {
      const end = Math.min(z1 - 2, z + len), c = (z + end) / 2, half = rint(4, 10);
      for (let q = z; q <= end; q++) { const t = 1 - Math.abs(q - c) / ((end - z) / 2 + 1); span(q, style === 0 ? Math.round(1 + half * t) : style === 1 ? half : Math.abs(q - c) < 1.6 ? half : 2); }
      if (end - z >= 6 && r() < 0.6) box(FX - 1, z + 3, FX + 1, end - 3, '~');
    }
  },
  well({ z0, z1, rint, span, space }) {   // pass a great well on either side, both lead on
    space(); const outer = rint(8, 12), hole = rint(3, outer - 4), sharp = rint(3, 8) / 10, len = z1 - z0 - 2, c = len / 2;
    const bulge = i => Math.min(1, Math.max(0, Math.min(i, len - i)) / Math.max(1, c * sharp)), edge = i => Math.round(2 + (outer - 2) * bulge(i));
    for (let i = 0; i <= len; i++) {
      span(z0 + 1 + i, edge(i));
      const h = Math.min(Math.round((hole + 1) * bulge(i)) - 1, edge(i - 1) - 2, edge(i + 1) - 2);   // the way round stays joined row to row
      if (h >= 0 && i > 1 && i < len - 1) span(z0 + 1 + i, h, '~');
    }
  },
  lanes({ z0, z1, rint, span, space, box }) {   // two walkways side by side, joined here and there
    space(); const off = rint(4, 8), w = rint(1, 2);
    for (const z of [z0 + 1, z1 - 3]) box(FX - off - w, z, FX + off + w, z + 2);
    for (const s of [-1, 1]) box(FX + s * off - w, z0 + 1, FX + s * off + w, z1 - 1);
    for (let z = z0 + rint(6, 8); z < z1 - 6; z += rint(5, 8)) box(FX - off, z, FX + off, z + rint(0, 1));
  },
  echelon({ z0, z1, r, rint, side, box, space }) {   // rooms stepping left and right, always onward
    space(); const off = rint(4, 8), count = Math.max(1, Math.round((z1 - z0) / rint(7, 9))), gap = (z1 - z0) / count, rw = rint(3, 5), round = r() < 0.5;
    const pts = [[FX, z1]];
    for (let i = 0; i < count; i++) pts.push([FX + side * (i % 2 ? -off : off), Math.round(z1 - gap * (i + 0.5))]);
    pts.push([FX, z0]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], steps = Math.max(Math.abs(bx - ax), Math.abs(bz - az), 1);
      for (let k = 0; k <= steps; k++) { const x = Math.round(ax + (bx - ax) * k / steps), z = Math.round(az + (bz - az) * k / steps); box(x - 1, Math.max(z0, z - 1), x + 1, Math.min(z1, z + 1)); }
    }
    for (let i = 1; i <= count; i++) {
      const [x, z] = pts[i], rh = Math.min(3, Math.floor(gap / 2));
      for (let dz = -rh; dz <= rh; dz++) if (z + dz > z0 && z + dz < z1) { const cut = round && Math.abs(dz) === rh ? 2 : 0; box(x - rw + cut, z + dz, x + rw - cut, z + dz); }
      box(x, z, x, z, '#');
    }
  },
  sweep({ z0, z1, rint, side, box, space }) {   // one wide road swinging out and back
    space(); const off = rint(4, 8), w = rint(2, 4), bends = z1 - z0 > 16 ? rint(1, 2) : 1;
    let last = FX;
    for (let z = z1; z >= z0; z--) {
      const t = Math.min(1, Math.max(0, (z1 - 2 - z) / (z1 - z0 - 4))), x = FX + side * Math.round(off * Math.sin(Math.PI * t * bends)), half = w + (Math.abs(t * bends % 1 - 0.5) < 0.12 ? 2 : 0);
      box(Math.min(x, last) - half, z, Math.max(x, last) + half, z); last = x;   // reaching back to the row below keeps the road whole
    }
  },
  serpent({ z0, z1, rint, side, box, space }) {   // a snake of a road: long bends across open space, every step of it new ground
    space(); const off = rint(6, 10), pitch = rint(5, 7), w = rint(1, 2);
    let x = FX, z = z1, s = side;
    const go = (nx, nz) => { box(Math.min(x, nx) - w, Math.max(z0, Math.min(z, nz) - 1), Math.max(x, nx) + w, Math.min(z1, Math.max(z, nz) + 1)); x = nx; z = nz; };
    go(x, z1 - 3);
    while (z - pitch > z0 + 2) { go(FX + s * off, z); go(x, z - pitch); s = -s; }
    go(FX, z); go(x, z0);
  },
  flare({ z0, z1, r, rint, span, pair }) {   // opens wider the further you go, or closes in toward the next door
    const wide = rint(8, 12), open = r() < 0.65, steps = rint(3, 5);
    for (let z = z0; z <= z1; z++) { const t = (z1 - z) / (z1 - z0), u = Math.floor((open ? t : 1 - t) * steps) / steps; span(z, Math.round(2 + (wide - 2) * u)); }
    for (let z = z1 - 5; z > z0 + 3; z -= rint(4, 6)) pair(rint(2, 4), z, 1, rint(1, 3));
  },
  chambers({ z0, z1, r, rint, span, pair }) {   // one room after another through wide arches
    const len = rint(6, 8);
    for (let z = z1; z >= z0; z--) { const i = (z1 - z) % (len + 2), k = Math.floor((z1 - z) / (len + 2)); span(z, i < len ? 7 + ((k * 3) % 5) : rint(2, 3)); if (i === 2 && z - 3 > z0) pair(3 + (k % 3), z - 2, r() < 0.5 ? 1 : 2, 2); }
  },
};
export function forwardDeck(n) {
  let seed = (n * 7919 + 13) % 2147483647; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rint = (a, b) => a + Math.floor(r() * (b - a + 1));
  for (let i = 0; i < 4; i++) r();   // neighbouring seeds start alike: warm up
  /* which segments: the first follows the stage number, so two stages in a row never open alike; no segment twice in a deck */
  const names = Object.keys(SEGMENTS), count = n === 1 ? 2 : rint(2, 3) + (n > 20 && r() < 0.4 ? 1 : 0), picks = [names[(n * 3) % names.length]];
  while (picks.length < count) { const p = names[rint(0, names.length - 1)]; if (!picks.includes(p)) picks.push(p); }
  const lens = picks.map(() => count > 3 ? rint(11, 14) : count > 2 ? rint(12, 17) : rint(16, 22));
  const body = lens.reduce((a, b) => a + b, 0), BOT = TOP + body - 1, FH = BOT + 6;
  const m = Array.from({ length: FH }, () => Array(FW).fill('#'));
  const set = (x, z, c) => { if (x > 0 && z > 0 && x < FW - 1 && z < FH - 1) m[z][x] = c; };
  const box = (x0, z0, x1, z1, c = '.') => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) set(x, z, c); };
  const span = (z, half, c = '.', mid = FX) => box(mid - half, z, mid + half, z, c);
  /* the player comes in at the bottom, so the segments are laid from the bottom up; joints are the necks between them */
  const joints = [];
  let z1 = BOT;
  picks.forEach((name, i) => {
    const z0 = z1 - lens[i] + 1;
    const pair = (dx, z, w, len) => { if (z + len >= z1 - 1 || z <= z0 + 1) return; box(FX - dx - w + 1, z, FX - dx, z + len - 1, '#'); box(FX + dx, z, FX + dx + w - 1, z + len - 1, '#'); };
    SEGMENTS[name]({ z0, z1, r, rint, set, box, span, pair, side: r() < 0.5 ? -1 : 1, space: () => box(2, z0, FW - 3, z1, '~') });
    const half = rint(1, 2);
    for (const z of [z0, z0 + 1, z1 - 1, z1]) { if (m[z][FX - half - 1] === '.') span(z, 12, '~'); span(z, half); }
    if (i < picks.length - 1) joints.push(z0);
    z1 = z0 - 1;
  });
  // the start, the guard's hall, the last door and the last room
  box(FX - 2, BOT + 1, FX + 2, FH - 3);
  box(FX - 4, 12, FX + 4, 18);
  box(FX - 8, 1, FX + 8, 10);
  set(FX, 11, 'D');

  { /* slivers cut off by the shaping are not floor */
    const seen = new Set(), q = [[FX, FH - 4]]; seen.add((FH - 4) * FW + FX);
    while (q.length) { const [x, z] = q.pop(); for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) if ((m[b][a] === '.' || m[b][a] === 'D') && !seen.has(b * FW + a)) { seen.add(b * FW + a); q.push([a, b]); } }
    for (let z = 1; z < FH - 1; z++) for (let x = 1; x < FW - 1; x++) if (m[z][x] === '.' && !seen.has(z * FW + x)) m[z][x] = [m[z][x - 1], m[z][x + 1], m[z - 1][x], m[z + 1][x]].includes('~') ? '~' : '#';
  }
  /* gates bar the joints (and on longer decks the way into the guard's hall); the first gate is the one nearest the start */
  const floor = z => [...Array(FW).keys()].filter(x => m[z][x] === '.');
  const rows = (n === 1 ? joints.slice(0, 1) : [...joints, TOP + 1]).slice(0, 3);
  rows.forEach((z, k) => { for (const x of floor(z)) m[z][x] = 'abc'[k]; });
  const goals = {};
  rows.forEach((z, k) => {
    const from = k ? rows[k - 1] : FH - 4, type = goals['abc'[k]] = n === 1 ? 'switch' : GOAL_KINDS[(n + k * 2) % GOAL_KINDS.length];
    // the lock's mark: on the way, in the middle of its stretch (by the gate itself for a plain switch)
    const at = type === 'switch' ? z + 4 : (z + Math.min(from, BOT)) >> 1;
    for (let d = 0; d < 20; d++) {
      const row = at + (d % 2 ? (d + 1) >> 1 : -(d >> 1)); if (row <= z || row >= from) continue;
      const xs = floor(row); if (!xs.length) continue;
      const want = FX + (type === 'switch' ? 2 : 0), x = xs.reduce((p, q) => Math.abs(q - want) < Math.abs(p - want) ? q : p);
      set(x, row, 'ABC'[k]); break;
    }
    for (let d = 3; d < 9; d++) { const xs = floor(z - d); if (xs.length > 4) { for (const x of [xs[0], xs[xs.length - 1]]) if (m[z - d][x] === '.') m[z - d][x] = 'm'; break; } }   // something waits beyond
  });
  const sky = [];
  for (let z = 1; z < FH - 1; z++) for (let x = 1; x < FW - 1; x++) if (m[z][x] === '~') sky.push(x + ',' + z);
  const tall = rint(7, 11);
  const high = [[1, TOP, FW - 2, FH - 2, tall], [FX - 4, 12, FX + 4, 18, Math.max(tall, 9)], [FX - 8, 1, FX + 8, 10, 9]];
  const style = { hue: (n * 3) % HUES.length, piece: PIECES[(n * 2) % PIECES.length], pitch: rint(4, 7), girth: rint(8, 14) / 10 };
  return { layout: { style, type: 'ascii', route: true, forward: true, braid: 0.9, kind: picks.join(' > '), face: 0, goals, high, sky, cores: [], rows: m.map(v => v.join('')) }, size: { w: FW, h: FH },
    rects: { react: { x0: FX - 8, z0: 1, x1: FX + 8, z1: 10 }, hall: { x0: FX - 4, z0: 12, x1: FX + 4, z1: 18 }, spawn: { x0: FX - 2, z0: FH - 5, x1: FX + 2, z1: FH - 3 } } };
}

/* MAPS MADE IN THE EDITOR (/admin/editor.html).
   A map is data like any other stage: ascii rows, the three key rooms, and a look / mid-boss / boss that may be "auto" (theme -1, mid -1, boss -2: whatever the stage number would have had).
   Two ways in: "PUBLISH" in the editor stores it on the server for one stage number (fetched below, so it replaces that stage for everyone),
   and "TEST PLAY" puts it in localStorage "c3d.custom" and opens the game with #custom (played alone, never counted). */
const okMap = c => {
  try { return c && Array.isArray(c.rows) && c.rows.length === c.h && c.rows.every(r => typeof r === 'string' && r.length === c.w) && c.hall && c.react && c.spawn; } catch (e) { return false; }
};
export function customMap() {
  try {
    if (typeof location === 'undefined' || !/custom/.test(location.hash)) return null;
    const c = JSON.parse(localStorage.getItem('c3d.custom'));
    return okMap(c) ? c : null;
  } catch (e) { return null; }
}
export function customDef(c, n = Math.max(1, c.level | 0 || 1)) {
  const auto = baseStageDef(n), base = c.theme >= 0 ? STAGES[Math.min(STAGES.length - 1, c.theme | 0)] : auto;
  const boss = c.boss === -2 || c.boss === undefined ? (auto.bossless ? -1 : auto.boss) : (c.boss >= 0 && c.boss <= 10 ? c.boss : -1);
  return { ...base, n, id: 'custom', twin: false, title: String(c.name || 'CUSTOM MAP').toUpperCase().slice(0, 24), sub: 'A custom map.', mid: c.mid >= 0 ? Math.min(5, c.mid | 0) : auto.mid, boss: boss < 0 ? 0 : boss, bossless: boss < 0,
    layout: { type: 'ascii', rows: c.rows, braid: 0.9 }, size: { w: c.w, h: c.h }, rects: { hall: { ...c.hall }, react: { ...c.react }, spawn: { ...c.spawn } }, custom: true };
}
const OFFICIAL = new Map();   // stage number -> published map
if (typeof location !== 'undefined' && typeof fetch === 'function' && !/custom/.test(location.hash)) {
  try {   // one short request before the game starts; if it is slow or fails the built-in stages are used
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 1500);
    const r = await fetch('/api/maps', { signal: ac.signal, cache: 'no-store' }); clearTimeout(t);
    if (r.ok) for (const m of await r.json()) if (m && okMap(m.map)) OFFICIAL.set(m.stage | 0, m.map);
  } catch (e) {}
}
export function stageDef(n) {
  const m = OFFICIAL.get(n | 0);
  return m ? customDef(m, n) : baseStageDef(n);
}
