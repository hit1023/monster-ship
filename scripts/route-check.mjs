// Route decks must be walked completely: play each one on paper (nearest switch in turn, then the last door) and list floor the player never has to pass.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const tmp = mkdtempSync(join(tmpdir(), 'ms-')), p = join(tmp, 'stages.mjs');
writeFileSync(p, readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'stages.js')));
const { ROUTES, stageDef } = await import(pathToFileURL(p).href);
const decks = Array.from({ length: 50 }, (_, i) => [i + 1, stageDef(i + 1)]).filter(([, d]) => d.layout.route).map(([n, d]) => [n, ROUTES[n] || d]);
let bad = 0;
for (const [n, R] of decks) {
  const { rows } = R.layout, { w, h } = R.size, { hall, react, spawn } = R.rects, open = new Set(), walked = new Set();
  const at = (x, z) => (rows[z] && rows[z][x]) || '#';
  const solid = c => c === '#' || c === 'x' || c === 'D' && !open.has('D') || 'abc'.includes(c) && !open.has(c);
  const find = (from, goal) => {   // shortest walk from a cell to the first cell that matches
    const prev = new Map([[from.join(), null]]), q = [from];
    for (let i = 0; i < q.length; i++) {
      const [x, z] = q[i];
      if (goal(x, z)) { const path = []; for (let c = q[i]; c; c = prev.get(c.join())) path.push(c); return path; }
      for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) if (!solid(at(a, b)) && !prev.has([a, b].join())) { prev.set([a, b].join(), q[i]); q.push([a, b]); }
    }
    return null;
  };
  const fail = m => { console.error(`FAIL route ${n}: ${m}`); bad++; };
  let pos = [(spawn.x0 + spawn.x1) >> 1, (spawn.z0 + spawn.z1) >> 1], steps = 0;
  const go = goal => { const path = find(pos, goal); if (!path) return false; for (const c of path) walked.add(c.join()); steps += path.length - 1; pos = path[0]; return true; };
  const inR = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  const switches = [...new Set(rows.join('').match(/[ABC]/g) || [])].sort();
  for (const s of switches) {
    if (find(pos, (x, z) => inR(hall, x, z))) fail(`the guard can be reached before switch ${s}`);
    for (const later of switches.slice(switches.indexOf(s) + 1)) if (find(pos, (x, z) => at(x, z) === later)) fail(`switch ${later} can be reached before ${s}`);
    if (!go((x, z) => at(x, z) === s)) { fail(`switch ${s} cannot be reached`); continue; }
    open.add(s.toLowerCase());
  }
  if (!go((x, z) => inR(hall, x, z) && x === (hall.x0 + hall.x1) >> 1 && z === (hall.z0 + hall.z1) >> 1)) fail('guard room cannot be reached');
  open.add('D');
  if (!go((x, z) => inR(react, x, z))) fail('last room cannot be reached');
  // nothing may be cut off: with every gate open, each den can be walked to
  for (const c of ['a', 'b', 'c', 'D']) open.add(c);
  rows.forEach((r, z) => [...r].forEach((c, x) => { if (c === 'm' && !find([(spawn.x0 + spawn.x1) >> 1, (spawn.z0 + spawn.z1) >> 1], (i, j) => i === x && j === z)) fail(`den ${x},${z} is walled off`); }));
  const missed = [], floor = (x, z) => !'#xh'.includes(at(x, z));
  const roomy = (x, z) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].some(([i, j]) => floor(x + i, z + j) && floor(x + i + 1, z + j) && floor(x + i, z + j + 1) && floor(x + i + 1, z + j + 1));
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if ([[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]].some(([i, j]) => at(i, j) === 'm')) continue;   // the mouth of a den
    if (!'.abcABC'.includes(at(x, z)) || [hall, react, spawn].some(r => inR(r, x, z)) || walked.has([x, z].join())) continue;
    let beside = false; for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (walked.has([x + dx, z + dz].join())) beside = true;
    if (!(beside && roomy(x, z))) missed.push([x, z].join());   // a corridor cell must be walked; a room cell is seen from the walk through it
  }
  if (missed.length && !['halls', 'hub', 'arena', 'ring'].includes(R.layout.kind)) fail(`${missed.length} floor cells never passed: ${missed.slice(0, 12).join(' ')}`);
  console.log(`route ${n}: ${w}x${h}, ${switches.length} switch(es), walk ${steps} cells, missed ${missed.length}`);
  if (process.argv.includes('-v')) console.log(rows.map((r, z) => [...r].map((c, x) => c === '.' ? (walked.has([x, z].join()) ? '.' : ',') : c === '#' ? ' ' : c).join('')).join('\n'));
}
console.log(bad ? `${bad} problem(s)` : 'route decks: every floor is on the way'); process.exit(bad ? 1 : 0);
