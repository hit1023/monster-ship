// Route decks must be playable: walk each one on paper (each lock's mark in turn, then the last door).
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const tmp = mkdtempSync(join(tmpdir(), 'ms-')), p = join(tmp, 'stages.mjs');
writeFileSync(p, readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'stages.js')));
const { stageDef } = await import(pathToFileURL(p).href);
const decks = Array.from({ length: +(process.env.STAGES || 2000) }, (_, i) => [i + 1, stageDef(i + 1)]).filter(([, d]) => d.layout.route);
let bad = 0;
for (const [n, R] of decks) {
  const { rows } = R.layout, { w, h } = R.size, { hall, react, spawn } = R.rects, open = new Set(), walked = new Set();
  const at = (x, z) => (rows[z] && rows[z][x]) || '#';
  const solid = c => c === '#' || c === '~' || c === 'x' || c === 'D' && !open.has('D') || 'abc'.includes(c) && !open.has(c);
  const find = (from, goal) => {   // shortest walk from a cell to the first cell that matches
    const prev = new Map([[from.join(), null]]), q = [from];
    for (let i = 0; i < q.length; i++) {
      const [x, z] = q[i];
      if (goal(x, z)) { const path = []; for (let c = q[i]; c; c = prev.get(c.join())) path.push(c); return path; }
      const next = [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]], L = R.layout.lift;   // a lift joins its two cars
      if (L && Math.abs(x - L.x) <= 1) { if (z === L.low || z === L.low + 1) next.push([x, z - L.dz]); }
      for (const [a, b] of next) if (!solid(at(a, b)) && !prev.has([a, b].join())) { prev.set([a, b].join(), q[i]); q.push([a, b]); }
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
  if (process.argv.includes('-v') || n <= 50) console.log(`route ${n}: ${w}x${h}, ${switches.length} switch(es), ${R.layout.kind}, walk ${steps} cells`);
  if (process.argv.includes('-v')) console.log(rows.map((r, z) => [...r].map((c, x) => c === '.' ? '.' : c === '#' ? ' ' : c).join('')).join('\n'));
}
{ /* all the stages of the game must be different places */
  const seen = { map: new Map(), route: new Map(), 'end rooms': new Map() };
  const same = (kind, key, n) => { if (seen[kind].has(key)) { console.error(`FAIL stage ${n}: same ${kind} as stage ${seen[kind].get(key)}`); bad++; } else seen[kind].set(key, n); };
  for (let n = 1; n <= 50; n++) {
    const d = stageDef(n), rows = d.layout.rows; if (!rows) continue;
    same('map', rows.join(), n);
    if (!d.layout.forward) continue;
    same('route', d.layout.kind.split(' ')[0], n);
    const c = rows[11].indexOf('D'); same('end rooms', rows.slice(1, 19).map(r => r.slice(c - 8, c + 9)).join(), n);
  }
}
console.log(`${decks.length} decks walked, ${new Set(decks.map(([, d]) => d.layout.rows.join())).size} different maps`);
console.log(bad ? `${bad} problem(s)` : 'route decks: every gate, den and last room can be reached in order'); process.exit(bad ? 1 : 0);
