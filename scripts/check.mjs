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
for (const f of ['fps.js', 'fps2d.js', 'stages.js', 'audio.js', 'main.js', 'telemetry.js']) {
  const p = join(tmp, f.replace('.js', '.mjs')); writeFileSync(p, readFileSync(join(root, f)));
  const r = spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' });
  r.status === 0 ? console.log('ok   syntax ' + f) : fail('syntax ' + f + '\n' + r.stderr);
}

// 2. stage table
const { STAGES, stageDef } = await import(pathToFileURL(join(tmp, 'stages.mjs')).href);
if (STAGES.length !== 12) fail('expected 12 stages, got ' + STAGES.length);
if (STAGES.map((s, i) => s.bossless ? 0 : i + 1).filter(Boolean).join() !== '3,6,9,12') fail('boss stages must be 3,6,9,12');
for (const s of STAGES) {
  if (!(s.boss >= 0 && s.boss <= 5)) fail(`${s.id}: boss ${s.boss} is not a known boss`);
  if (s.mid !== undefined && !(s.mid >= 0 && s.mid <= 3)) fail(`${s.id}: mid ${s.mid} is not a known mid-boss`);
  if (!s.theme || s.theme.bg === undefined) fail(`${s.id}: missing theme`);
  if (s.layout.type === 'ascii') { const w = new Set(s.layout.rows.map(r => r.length)); if (w.size !== 1) fail(`${s.id}: ascii rows differ in length`); }
}
for (const n of [12, 13, 20]) if (!stageDef(n)) fail('stageDef(' + n + ') returned nothing');
console.log('ok   stages (' + STAGES.length + ')');

// 3. files the pages load
for (const page of ['fps.html', 'fps2d.html', 'index.html']) {
  const html = readFileSync(join(root, page), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="\.?\/?([\w./-]+\.(?:js|css|webp|json))"/g)) if (!existsSync(join(root, m[1]))) fail(`${page} references missing ${m[1]}`);
}
for (const k of ['walker', 'runner', 'spitter', 'skitter', 'brute', 'boss', 'worm', 'many', 'weapons']) for (const e of ['json', 'webp']) if (!existsSync(join(root, `sprites/${k}.${e}`))) fail(`missing sprites/${k}.${e}`);
if (!process.env.CHECK_NO_THREE && !existsSync(join(root, 'node_modules/three/build/three.module.js'))) fail('three is not installed (run npm ci)');
console.log(bad ? `${bad} problem(s)` : 'all static checks passed'); process.exit(bad ? 1 : 0);
