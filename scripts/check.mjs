// Static checks that need no browser: syntax of every module, stage table sanity, files referenced by the pages exist.
import { readFileSync, existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0; const fail = (m) => { console.error('FAIL ' + m); bad++; };

// 1. syntax (package.json says commonjs, so check ESM copies as .mjs)
const tmp = mkdtempSync(join(tmpdir(), 'ms-'));
for (const f of ['fps.js', 'fps2d.js', 'stages.js', 'audio.js', 'main.js', 'telemetry.js', 'credits.js', 'players.js', 'fx2d.js', 'robots.js', 'scenery.js', 'clip.js']) {
  const p = join(tmp, f.replace('.js', '.mjs')); writeFileSync(p, readFileSync(join(root, f)));
  const r = spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' });
  r.status === 0 ? console.log('ok   syntax ' + f) : fail('syntax ' + f + '\n' + r.stderr);
}

// 2. stage table
const { STAGES, stageDef, bossFor } = await import(pathToFileURL(join(tmp, 'stages.mjs')).href);
for (const s of STAGES) {
  if (s.mid !== undefined && !(s.mid >= 0 && s.mid <= 5)) fail(`${s.id}: mid ${s.mid} is not a known mid-boss`);
  if (!s.theme || s.theme.bg === undefined) fail(`${s.id}: missing theme`);
  if (s.layout.type === 'ascii') { const w = new Set(s.layout.rows.map(r => r.length)); if (w.size !== 1) fail(`${s.id}: ascii rows differ in length`); }
}
// the first 60 stages: bosses only on multiples of 3 (not 1), every boss id 0-5 shows up, a worm always gets the open yard
const seen = new Set();
for (let n = 1; n <= 60; n++) {
  const d = stageDef(n), isB = (n > 1 && n % 3 === 0) || n === 50;   // the last stage always has its own boss
  if (!d) { fail('stageDef(' + n + ') returned nothing'); continue; }
  if (d.bossless === isB) fail(`stage ${n}: bossless=${d.bossless} but boss expected=${isB}`);
  if (!(d.boss >= 0 && d.boss <= 10)) fail(`stage ${n}: boss ${d.boss} is not a known boss`);
  if (!(d.mid >= 0 && d.mid <= 5)) fail(`stage ${n}: mid ${d.mid} is not a known mid-boss`);
  if (isB) seen.add(d.boss);
  if (isB && d.boss === 1 && d.id !== 'hull') fail(`stage ${n}: worm outside the yard`);
}
if (seen.size !== 11) fail('not every boss appears in stages 1-60 (got ' + [...seen].join() + ')');
console.log('ok   stages (' + STAGES.length + ' maps, 60 stages checked)');

// 3. files the pages load
for (const page of ['fps.html', 'fps2d.html', 'index.html', 'viewer.html', 'admin/index.html', 'admin/login.html']) {
  const html = readFileSync(join(root, page), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="\.?\/?([\w./-]+\.(?:js|css|webp|json))"/g)) if (!existsSync(join(root, m[1]))) fail(`${page} references missing ${m[1]}`);
}
for (const k of ['walker', 'runner', 'spitter', 'skitter', 'brute', 'boss', 'worm', 'many', 'weapons']) for (const e of ['json', 'webp']) if (!existsSync(join(root, `sprites/${k}.${e}`))) fail(`missing sprites/${k}.${e}`);
if (!process.env.CHECK_NO_THREE && !existsSync(join(root, 'node_modules/three/build/three.module.js'))) fail('three is not installed (run npm ci)');
// 4. every module the site imports must be in the deploy list, or production serves a 404 and the game never starts
const deployed = readFileSync(join(root, 'scripts/autodeploy.sh'), 'utf8').match(/^FILES="([^"]*)"/m)[1].split(/\s+/);
for (const f of deployed.filter(f => /\.(js|html)$/.test(f))) for (const m of readFileSync(join(root, f), 'utf8').matchAll(/(?:from\s*|import\s*\(\s*|import\s+|src=)['"]\.?\/?([\w-]+\.js)['"]/g)) if (!deployed.includes(m[1])) fail(`${f} loads ${m[1]} but autodeploy.sh FILES does not ship it`);
console.log(bad ? `${bad} problem(s)` : 'all static checks passed'); process.exit(bad ? 1 : 0);
