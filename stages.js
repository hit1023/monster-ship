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
  // the worm, the LEVIATHAN and the hull yard need open ground; every other deck is a route
  const road = boss === 1 || boss === 8 || base.id === 'hull' ? null : ROUTES[n] || deckFor(n, boss >= 0);
  const layout = base.layout.type === 'maze' ? { ...base.layout, seed: base.layout.seed + lap * 7919, braid: Math.max(0.5, base.layout.braid - lap * 0.05) } : base.layout;
  const m = base.size, mid = ((base.mid || 0) + lap) % 5;
  return { ...base, n, mid, boss: boss < 0 ? 0 : boss, bossless: boss < 0, twin: boss < 0 && n % 10 === 0, layout, size: m ? { w: m.w, h: m.h } : { w: N, h: N }, rects: m ? { hall: { ...m.hall }, react: { ...m.react }, spawn: { ...m.spawn } } : { hall: { ...HALL }, react: { ...react }, spawn: { ...SPAWN } },
    ...(road ? { layout: road.layout, size: { ...road.size }, rects: { hall: { ...road.rects.hall }, react: { ...road.rects.react }, spawn: { ...road.rects.spawn } } } : {}) };
}

/* ROUTE DECKS (stages 1-3 are drawn by hand, the later ones by deckFor): not a maze. One road that uses every floor cell: where the way is shut, a side road leads to a switch, and the switch opens the shut door
   and a new way back, so the player returns over fresh floor and goes on.  Extra marks in the rows: 'a' 'b' 'c' shut gates, 'A' 'B' 'C' the switch that opens them,
   'm' a creature waiting behind a gate, 'x' a cracked panel and 'h' the hidden floor behind it (the optional secret).  The start and the last door share one column. */
function route(w, h, rects, draw) {
  const m = Array.from({ length: h }, () => Array(w).fill('#'));
  const room = r => carve(m, r.x0, r.z0, r.x1, r.z1);
  const line = (...p) => { for (let i = 1; i < p.length; i++) { const [a, b] = p[i - 1], [c, d] = p[i]; carve(m, Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)); } line.last = p[p.length - 1][0]; };
  const mark = (c, ...cells) => { for (const [x, z] of cells) m[z][x] = c; };
  room(rects.hall); room(rects.react); room(rects.spawn);
  const oval = (x0, z0, x1, z1) => {   // a chamber with the corners cut off
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rx = (x1 - x0) / 2 + 0.5, rz = (z1 - z0) / 2 + 0.5;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1.15) m[z][x] = '.';
  };
  draw({ room, line, mark, oval, at: (x, z) => (m[z] && m[z][x]) || '#', box: (x0, z0, x1, z1) => carve(m, x0, z0, x1, z1) });
  mark('D', [(rects.spawn.x0 + rects.spawn.x1) >> 1, rects.react.z1 + 1]);
  return { layout: { type: 'ascii', route: true, braid: 0.9, rows: m.map(r => r.join('')) }, size: { w, h }, rects };
}
/* Every later deck is built from its stage number: a spine from the start to the guard, shut by one gate per section.  Each section is a loop off one side:
   out from the spine along the bottom, through the section to a switch near the top, and home over the top and down; the switch opens the shut gate on the way home,
   the gate on the spine and a den of creatures.  What lies between the way out and the switch is one of SHAPES, never the same one twice in a deck,
   and the spine widens into a hall here and there, so neither the plan nor the first view is the same from one stage to the next.
   SHAPES get: s (side), X(d) = column d cells off the spine, zt / zb (top and bottom row), mid (the way-home column), D (the last column before the hull)
   and dig tools; they return the column of the switch (on row zt). */
export const SHAPES = {
  /* a plain ring with a step in it and a chamber or two */
  ring({ X, zt, zb, mid, D, r, rint, line, room }) {
    const far = rint(mid + 5, D - 2), jz = rint(zt + 3, zb - 4), kink = rint(2, far - mid - 3);
    if (r() < 0.6) line([X(mid), zb], [X(mid + kink), zb], [X(mid + kink), zb - 2], [X(far), zb - 2], [X(far), zt]);
    else line([X(mid), zb], [X(far), zb], [X(far), jz], [X(far - 2), jz], [X(far - 2), zt]);
    const fx = Math.abs(line.last - X(0));
    room(fx, zt + 1, rint(2, 3), 2);
    if (r() < 0.55) room(far, zb - 3, 2, 2);
    return fx;
  },
  /* a broad horseshoe round the sealed reactor block */
  core({ X, zt, zb, mid, D, line, rect, solid }) {
    const E = Math.min(D, mid + 11);
    line([X(mid), zb], [X(mid + 1), zb]);
    rect(mid + 2, zt, E, zb);
    solid(mid + 1, zt + 3, E - 4, zb - 3);
    return mid + 3;
  },
  /* an observation dome: a wide oval under glass, nothing overhead but space */
  dome({ X, zt, zb, mid, D, line, oval, sky, solid }) {
    const E = Math.min(D, mid + 9), c = (mid + 2 + E) >> 1, m = (zt + zb) >> 1;
    line([X(mid), zb], [X(c), zb]);
    oval(mid + 2, zt, E, zb); sky(mid + 2, zt, E, zb);
    solid(c - 1, m, c - 1, m);
    return c + 1;
  },
  /* three cabins in a zigzag */
  cabins({ X, zt, zb, mid, D, line, rect }) {
    const m = (zt + zb) >> 1, E = Math.min(D, mid + 11);
    rect(mid + 2, zb - 2, mid + 5, zb); rect(E - 3, m - 1, E, m + 1); rect(mid + 2, zt, mid + 5, zt + 2);
    line([X(mid), zb], [X(mid + 2), zb]);
    line([X(mid + 5), zb - 1], [X(E - 2), zb - 1], [X(E - 2), m]);
    line([X(E - 2), m], [X(mid + 4), m], [X(mid + 4), zt + 2]);
    return mid + 3;
  },
  /* a broad gallery out along the hull, windows all the way */
  gallery({ X, zt, zb, mid, D, line, rect, solid }) {
    line([X(mid), zb], [X(mid + 1), zb]);
    rect(mid + 1, zb - 1, D, zb); rect(D - 1, zt, D, zb); rect(mid + 2, zt, D, zt + 1);
    for (let d = mid + 4; d < D - 2; d += 4) solid(d, zb - 1, d, zb - 1);
    return mid + 3;
  },
  /* a cross-shaped arena: arms to be ambushed from */
  cross({ X, zt, zb, mid, D, line, rect, solid }) {
    const E = Math.min(D, mid + 8), c = (mid + 2 + E) >> 1, m = (zt + zb) >> 1;
    line([X(mid), zb], [X(c), zb]);
    rect(c - 1, zt, c + 1, zb); rect(mid + 2, m - 2, E, m + 2);
    solid(c, m, c, m);
    return c;
  },
};
/* DECK KINDS.  Four plans besides the spine: rooms fought one after another, a hub with wings, one huge room, a ring round the reactor.
   All use the same marks as route(), so gates, switches and colours work the same.  layout.high = [x0, z0, x1, z1, height] for tall rooms (ship decks),
   layout.cores = solid blocks in a tall room that are lit up as landmarks. */
function frame(big) {
  const W = 35, cx = 17, rw = big ? 9 : 4, rh = big ? 7 : 4, hallZ = rh + 2, Y = hallZ + 7;
  const rects = (sz) => ({ react: { x0: cx - rw, z0: 1, x1: cx + rw, z1: rh }, hall: { x0: cx - 4, z0: hallZ, x1: cx + 4, z1: hallZ + 4 }, spawn: { x0: cx - 2, z0: sz, x1: cx + 2, z1: sz + 2 } });
  const high = [[cx - rw, 1, cx + rw, rh, big ? 9 : 6], [cx - 4, hallZ, cx + 4, hallZ + 4, 6]];
  return { W, cx, rh, hallZ, Y, rects, high };
}
function kit(n, d) {   // shared tools; X() mirrors the deck left-right on odd stages
  const flip = n % 2 === 1, X = x => flip ? 34 - x : x, span = (a, b) => [Math.min(X(a), X(b)), Math.max(X(a), X(b))];
  const box = (x0, z0, x1, z1) => { const [a, b] = span(x0, x1); d.box(a, z0, b, z1); };
  const oval = (x0, z0, x1, z1) => { const [a, b] = span(x0, x1); d.oval(a, z0, b, z1); };
  const line = (...p) => d.line(...p.map(([x, z]) => [X(x), z]));
  const mark = (c, ...cells) => d.mark(c, ...cells.map(([x, z]) => [X(x), z]));
  const solid = (x0, z0, x1, z1) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) mark('#', [x, z]); };
  return { X, span, box, oval, line, mark, solid };
}
/* cover inside a big room: pillars, bars or an X of blocks, one pattern per room */
function cover(k, kind, x0, z0, x1, z1) {
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
  if (kind % 3 === 0) for (let z = z0 + 2; z <= z1 - 2; z += 4) for (let x = x0 + 2; x <= x1 - 2; x += 4) k.solid(x, z, x, z);
  else if (kind % 3 === 1) { k.solid(x0 + 2, mz, mx - 2, mz); k.solid(mx + 2, mz, x1 - 2, mz); }
  else for (const [x, z] of [[mx - 3, mz - 2], [mx + 3, mz - 2], [mx - 3, mz + 2], [mx + 3, mz + 2]]) k.solid(x, z, x, z);
}
const DECKS = {
  /* three great rooms fought one after another, joined by short passages */
  halls(n, big) {
    const { W, cx, hallZ, Y, rects, high } = frame(big), R = rects(Y + 27), skies = new Set();
    let flip;
    const deck = route(W, Y + 32, R, d => {
      const k = kit(n, d); flip = k;
      k.box(20, Y, 32, Y + 10); k.box(2, Y + 5, 14, Y + 15); k.box(6, Y + 20, 28, Y + 30);
      k.line([cx, hallZ + 5], [cx, Y + 1], [20, Y + 1]);
      k.line([14, Y + 7], [20, Y + 7]); k.line([10, Y + 20], [10, Y + 15]);
      k.line([28, Y + 24], [30, Y + 24]); k.box(30, Y + 22, 33, Y + 26);
      cover(k, n, 20, Y, 32, Y + 10); cover(k, n + 1, 2, Y + 5, 14, Y + 15); cover(k, n + 2, 6, Y + 20, 28, Y + 26);
      k.box(33, Y + 4, 33, Y + 5); k.mark('m', [33, Y + 4], [33, Y + 5]);
      k.box(1, Y + 9, 1, Y + 10); k.mark('m', [1, Y + 9], [1, Y + 10]);
      k.mark('a', [10, Y + 18]); k.mark('b', [16, Y + 7]); k.mark('c', [cx, Y - 1]);
      k.mark('A', [32, Y + 23]); k.mark('B', [3, Y + 14]); k.mark('C', [31, Y + 1]);
    });
    const tall = (x0, z0, x1, z1, h) => { const [a, b] = flip.span(x0, x1); high.push([a, z0, b, z1, h]); };
    tall(20, Y, 32, Y + 10, 8); tall(2, Y + 5, 14, Y + 15, 10); tall(6, Y + 20, 28, Y + 30, 7);
    return Object.assign(deck, { extra: { high, sky: [...skies] } });
  },
  /* a great round hub with a landmark in the middle and two wings off it */
  hub(n, big) {
    const { W, cx, hallZ, Y, rects, high } = frame(big), R = rects(Y + 26), skies = [];
    const deck = route(W, Y + 32, R, d => {
      const k = kit(n, d);
      k.oval(cx - 10, Y + 2, cx + 10, Y + 22);
      k.line([cx, hallZ + 5], [cx, Y + 3]); k.box(cx - 1, Y + 21, cx + 1, Y + 26);
      k.line([cx - 9, Y + 12], [5, Y + 12]); k.line([cx + 9, Y + 12], [29, Y + 12]);
      k.box(1, Y + 2, 5, Y + 19); k.box(29, Y + 6, 33, Y + 18); k.oval(25, Y + 22, 33, Y + 30); k.line([31, Y + 18], [31, Y + 23]);
      for (let z = Y + 6; z <= Y + 16; z += 5) k.solid(3, z, 3, z);
      k.solid(cx - 1, Y + 11, cx + 1, Y + 13);
      for (const [x, z] of [[cx - 5, Y + 7], [cx + 5, Y + 7], [cx - 5, Y + 17], [cx + 5, Y + 17]]) k.solid(x, z, x, z);
      k.box(cx - 3, Y + 27, cx - 3, Y + 27);
      k.mark('a', [28, Y + 12]); k.mark('b', [cx, Y]);
      k.mark('A', [2, Y + 3]); k.mark('B', [29, Y + 26]);
      k.box(6, Y + 18, 7, Y + 18); k.mark('m', [6, Y + 18], [7, Y + 18]);
    });
    high.push([cx - 10, Y + 2, cx + 10, Y + 22, 11]);
    if (n % 2 === 0) for (let z = Y + 6; z <= Y + 18; z++) for (let x = cx - 6; x <= cx + 6; x++) skies.push(x + ',' + z);
    return Object.assign(deck, { extra: { high, sky: skies, cores: [[cx - 1, Y + 11, cx + 1, Y + 13]] } });
  },
  /* one huge room: cover everywhere, a tower in the middle and a walled vault that holds the second switch */
  arena(n, big) {
    const { W, cx, hallZ, Y, rects, high } = frame(big), R = rects(Y + 24);
    let kk;
    const deck = route(W, Y + 29, R, d => {
      const k = kk = kit(n, d);
      k.box(1, Y, 33, Y + 27);
      k.line([cx, hallZ + 5], [cx, Y]);
      for (const [x, z] of [[5, 6], [10, 3], [8, 14], [4, 21], [11, 19], [24, 3], [29, 6], [22, 20], [28, 22]]) k.solid(x, Y + z, x + 1, Y + z + 1);
      k.solid(cx - 2, Y + 11, cx + 2, Y + 14);
      k.solid(cx - 7, Y + 8, cx - 4, Y + 8); k.solid(cx + 4, Y + 17, cx + 7, Y + 17);
      k.solid(24, Y + 9, 31, Y + 17); k.box(25, Y + 10, 30, Y + 16); k.box(24, Y + 13, 24, Y + 13);
      k.mark('a', [24, Y + 13]); k.mark('b', [cx, Y - 1]);
      k.mark('A', [2, Y + 2]); k.mark('B', [29, Y + 13]);
      k.mark('m', [1, Y + 26], [2, Y + 26], [32, Y + 2], [33, Y + 2]);
    });
    high.push([1, Y, 33, Y + 27, 11]);
    return Object.assign(deck, { extra: { high, cores: [[cx - 2, Y + 11, cx + 2, Y + 14]] } });
  },
  /* a broad ring round the sealed reactor, with its chamber at the heart */
  ring(n, big) {
    const { W, cx, hallZ, Y, rects, high } = frame(big), R = rects(Y + 28);
    const deck = route(W, Y + 33, R, d => {
      const k = kit(n, d);
      k.box(2, Y, 32, Y + 24); k.solid(7, Y + 5, 27, Y + 19);
      k.box(11, Y + 8, 23, Y + 16);
      k.line([cx, hallZ + 5], [cx, Y]); k.box(cx - 2, Y + 25, cx + 2, Y + 28); k.line([cx, Y + 28], [cx, Y + 24]); k.line([cx, Y + 19], [cx, Y + 16]);
      for (let z = Y + 6; z <= Y + 18; z += 4) { k.solid(4, z, 4, z); k.solid(30, z + (n % 3), 30, z + (n % 3)); }
      for (let x = 9; x <= 25; x += 5) { k.solid(x, Y + 2, x, Y + 2); k.solid(x, Y + 22, x, Y + 22); }
      k.solid(cx - 1, Y + 11, cx + 1, Y + 13);
      k.box(1, Y + 11, 1, Y + 12); k.mark('m', [1, Y + 11], [1, Y + 12]);
      k.box(33, Y + 7, 33, Y + 8); k.mark('m', [33, Y + 7], [33, Y + 8]);
      k.mark('a', [cx, Y + 18]); k.mark('b', [cx, Y - 1]);
      k.mark('A', [3, Y + 1]); k.mark('B', [cx + 5, Y + 9]);
    });
    high.push([2, Y, 32, Y + 4, 5], [2, Y + 20, 32, Y + 24, 5], [2, Y + 5, 6, Y + 19, 5], [28, Y + 5, 32, Y + 19, 5], [11, Y + 8, 23, Y + 16, 11]);
    return Object.assign(deck, { extra: { high, cores: [[cx - 1, Y + 11, cx + 1, Y + 13]] } });
  },
};
export const DECK_ORDER = ['halls', 'hub', 'arena', 'ring', 'spine'];   // stages 4, 5, 6, 7, 8, then around again
export function deckFor(n, big) {
  const kind = DECK_ORDER[((n - 4) % DECK_ORDER.length + DECK_ORDER.length) % DECK_ORDER.length];
  if (kind === 'spine') { const d = spineDeck(n, big); Object.assign(d.layout, { kind, lifts: true }); return d; }
  const d = DECKS[kind](n, big), extra = d.extra; delete d.extra;
  Object.assign(d.layout, extra, { kind });
  return d;
}
function spineDeck(n, big) {
  let seed = (n * 92821 + 7) % 2147483647; const r = () => (seed = seed * 48271 % 2147483647) / 2147483647, rint = (a, b) => a + Math.floor(r() * (b - a + 1));
  const sections = n < 10 ? 2 : n < 22 ? 2 + (n % 3 === 1 ? 1 : 0) : 3;
  const W = 33 + 2 * rint(0, 2), cx = (W - 1) / 2, rw = big ? 9 : 4, rh = big ? 7 : 4;
  const hallZ = rh + 2, tops = []; let z = hallZ + 5;
  const sizes = Array.from({ length: sections }, () => rint(12, 14));
  for (let i = sections - 1; i >= 0; i--) { tops[i] = z; z += sizes[i]; }
  const sz = z + 1, H = sz + 4;
  const rects = { react: { x0: cx - rw, z0: 1, x1: cx + rw, z1: rh }, hall: { x0: cx - 4, z0: hallZ, x1: cx + 4, z1: hallZ + 4 }, spawn: { x0: cx - 2, z0: sz, x1: cx + 2, z1: sz + 2 } };
  const first = r() < 0.5 ? -1 : 1;
  // the shapes come off one shuffled ring, so a deck never repeats one and neighbouring stages start on different ones
  const names = Object.keys(SHAPES), turn = (n * 5) % names.length, order = names.map((_, i) => names[(i + turn) % names.length]);
  const skies = new Set();
  const deck = route(W, H, rects, ({ line, box, mark, oval, at }) => {
    const rings = [];
    line([cx, sz], [cx, hallZ + 5]);
    for (let i = 0; i < sections; i++) {
      const s = i % 2 ? -first : first, X = d => cx + s * d;               // d = distance from the spine, on this section's side
      const zt = tops[i] + 2, zb = tops[i] + sizes[i] - 1, key = 'abc'[i];   // top and bottom row of the section
      const mid = rint(5, 6), D = cx - 1;
      const span = (d0, d1) => [Math.min(X(d0), X(d1)), Math.max(X(d0), X(d1))];
      const rect = (d0, z0, d1, z1) => { const [a, b] = span(d0, d1); box(a, z0, b, z1); };
      const tools = { X, zt, zb, mid, D, r, rint, line, rect,
        oval: (d0, z0, d1, z1) => { const [a, b] = span(d0, d1); oval(a, z0, b, z1); },
        solid: (d0, z0, d1, z1) => { const [a, b] = span(d0, d1); for (let zz = z0; zz <= z1; zz++) for (let x = a; x <= b; x++) mark('#', [x, zz]); },
        sky: (d0, z0, d1, z1) => { const [a, b] = span(d0, d1); for (let zz = z0; zz <= z1; zz++) for (let x = a; x <= b; x++) skies.add(x + ',' + zz); },
        room: (d, zz, rx, rz) => { const a = X(d), x0 = Math.max(1, a - rx), x1 = Math.min(W - 2, a + rx); if (r() < 0.6) oval(x0, zz - rz, x1, zz + rz); else box(x0, zz - rz + 1, x1, zz + rz - 1); } };
      const fx = SHAPES[order[i % order.length]](tools);
      line([X(fx), zt], [X(mid), zt], [X(mid), zb], [cx, zb]);                             // home over the top, down, and back to the spine
      // the spine opens into a hall where this section joins it: the first view of a stage changes with it
      const lobby = (n + i * 2) % 4;
      if (lobby === 1) box(cx - 3, zb - 1, cx + 3, zb + 1);
      else if (lobby === 2) { box(cx - 3, zb - 1, cx + 3, zb + 1); box(cx - 2, zb - 2, cx + 2, zb + 2); }
      else if (lobby === 3) { box(cx - 3, zb - 1, cx + 3, zb + 1); for (let zz = zb - 1; zz <= zb + 1; zz++) for (let x = cx - 3; x <= cx + 3; x++) skies.add(x + ',' + zz); }
      mark(key, [cx, zb - 3], [X(mid), zb - 2]);                                          // the shut spine, and the shut way home
      mark(key.toUpperCase(), [X(fx), zt]);
      rings.push({ X, z0: zt + 1, z1: zb - 2, mid });
      if (i < 2 || r() < 0.7) { box(Math.min(X(-1), X(-3)), zb - 5, Math.max(X(-1), X(-3)), zb - 5); mark(key, [X(-1), zb - 5]); mark('m', [X(-2), zb - 5], [X(-3), zb - 5]); }
    }
    let hidden = 0;   // up to two cracked panels per deck, each with a small hidden room behind it (optional: found by looking, worth points)
    for (const g of rings) {
      if (hidden >= 2) break;
      const spots = [];
      for (let d = g.mid + 2; d <= cx - 3; d++) for (let zz = g.z0; zz <= g.z1; zz++) {
        const shut = [-1, 0, 1].every(j => [d + 1, d + 2, d + 3].every(e => at(g.X(e), zz + j) === '#'));
        if (at(g.X(d), zz) === '.' && shut) spots.push([d, zz]);
      }
      if (!spots.length) continue;
      const [d, zz] = spots[rint(0, spots.length - 1)];
      mark('x', [g.X(d + 1), zz]); mark('h', [g.X(d + 2), zz - 1], [g.X(d + 2), zz], [g.X(d + 2), zz + 1]); hidden++;
    }
    mark('#', [cx - 2, hallZ + 1], [cx + 2, hallZ + 1], [cx - 2, hallZ + 3], [cx + 2, hallZ + 3]);   // cover in the guard room
    if (big) mark('#', [cx - 5, 3], [cx + 5, 3], [cx - 5, 5], [cx + 5, 5]);
  });
  deck.layout.sky = [...skies];
  deck.layout.high = [[cx - rw, 1, cx + rw, rh, big ? 9 : 6], [cx - 4, hallZ, cx + 4, hallZ + 4, 6]];
  return deck;
}
const withLifts = d => { d.layout.lifts = true; return d; };
export const ROUTES = {
  /* 1: one big loop. West, under the start, up the east side to the switch; then straight back and north through the opened door. */
  1: route(25, 31, { react: { x0: 8, z0: 1, x1: 16, z1: 4 }, hall: { x0: 9, z0: 6, x1: 15, z1: 10 }, spawn: { x0: 10, z0: 20, x1: 14, z1: 22 } }, ({ line, box, mark, oval }) => {
    line([12, 20], [12, 11]);                                   // start -> crossroads (12,17) -> north to the guard
    line([12, 17], [8, 17], [8, 16], [5, 16], [5, 18], [3, 18], [3, 24], [4, 24], [4, 25], [6, 25], [6, 26], [18, 26], [18, 25], [20, 25], [20, 23], [21, 23], [21, 11]);   // the loop
    line([21, 17], [17, 17], [17, 18], [15, 18], [15, 17], [13, 17]);                                   // the short way back
    oval(1, 19, 7, 23); oval(8, 24, 16, 28); oval(17, 8, 23, 13);
    line([11, 13], [9, 13]); mark('a', [12, 15], [13, 17], [11, 13]); mark('A', [20, 8]); mark('m', [10, 13], [9, 13]);
    mark('#', [10, 7], [14, 7], [10, 9], [14, 9], [19, 10]);   // pillars to fight from behind
    mark('x', [8, 21]); mark('h', [9, 20], [9, 21], [9, 22], [10, 21]); mark('.', [6, 21], [7, 21]);
  }),
  /* 2: two wings. The door ahead is shut: go out to the east for its switch, come back through it; then the same to the west. */
  2: withLifts(route(29, 33, { react: { x0: 10, z0: 1, x1: 18, z1: 4 }, hall: { x0: 11, z0: 6, x1: 17, z1: 10 }, spawn: { x0: 12, z0: 27, x1: 16, z1: 29 } }, ({ line, box, mark, oval }) => {
    line([14, 27], [14, 11]);
    line([14, 24], [22, 24], [22, 23], [24, 23], [24, 21], [25, 21], [25, 19]); oval(22, 14, 27, 19); oval(16, 22, 19, 26);
    line([14, 17], [10, 17], [10, 18], [6, 18], [6, 17], [4, 17], [4, 14], [3, 14], [3, 11]); oval(1, 7, 6, 11); oval(8, 16, 12, 19);
    box(20, 21, 21, 22); mark('a', [14, 21], [20, 23]); mark('A', [26, 16]); mark('m', [20, 21], [21, 21]);
    box(12, 15, 13, 15); mark('b', [14, 14], [12, 16]); mark('B', [2, 8]); mark('m', [12, 15], [13, 15]);
    mark('#', [12, 7], [16, 7], [12, 9], [16, 9], [24, 16], [4, 9]);
  })),
  /* 3: a loop to the west that comes home from below, then a wing to the east, and the first great beast behind the door */
  3: route(33, 37, { react: { x0: 9, z0: 1, x1: 23, z1: 7 }, hall: { x0: 13, z0: 9, x1: 19, z1: 13 }, spawn: { x0: 14, z0: 24, x1: 18, z1: 26 } }, ({ line, box, mark, oval }) => {
    line([16, 24], [16, 14]);
    line([16, 22], [24, 22], [24, 23], [26, 23], [26, 25], [27, 25], [27, 30], [26, 30], [26, 31], [24, 31], [24, 32], [8, 32], [8, 31], [6, 31], [6, 30], [5, 30], [5, 16]);
    line([5, 22], [9, 22], [9, 23], [13, 23], [13, 22], [15, 22]); oval(2, 11, 8, 16); oval(23, 25, 29, 29); oval(12, 29, 20, 34);
    line([16, 18], [21, 18], [21, 19], [25, 19], [25, 18], [27, 18], [27, 15], [28, 15], [28, 12]); oval(25, 7, 31, 12);
    mark('a', [16, 20], [15, 22]); mark('A', [3, 13]);
    mark('b', [16, 15], [20, 17]); mark('B', [29, 9]); box(19, 16, 20, 16); mark('m', [19, 16], [20, 16]);
    mark('#', [14, 10], [18, 10], [14, 12], [18, 12], [12, 3], [20, 3], [12, 6], [20, 6], [6, 13]);   // the guard room, the beast's hold, the west chamber
  }),
};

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
