// Runtime smoke test: loads the real pages in headless Chromium, plays every stage briefly, forces each boss and mid-boss state, and fails on any page error.
// Usage: BASE=http://localhost:5510 node scripts/smoke.mjs   (needs `playwright` installed)
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://localhost:5510';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
let bad = 0;
async function run(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 600 } }), page = await ctx.newPage(), errs = [];
  await ctx.route('**/*.mp4', r => r.abort());   // entrance movies only slow the run down here; the game skips one that fails to load
  page.on('pageerror', e => errs.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  try { await fn(page); } catch (e) { errs.push('script: ' + e.message); }
  const uniq = [...new Set(errs)];
  if (uniq.length) { bad++; console.error('FAIL ' + name + '\n  ' + uniq.slice(0, 5).join('\n  ')); } else console.log('ok   ' + name);
  await ctx.close();
}
for (const stage of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 21, 24, 33, 36, 50]) {   // 5 machine deck, 15 WAR MACHINE, 36 WARDEN, 18 CHOIR, 21 HELLCAT, 24 worm on a later lap, 50 deep run
  await run('3D stage ' + stage, async (page) => {
    await page.addInitScript((n) => { localStorage.setItem('c3d.stage', String(n)); localStorage.setItem('c3d.player', JSON.stringify({ name: 'ci', token: 'ci' })); }, stage);   // the title asks for a name
    await page.goto(BASE + '/fps.html'); await page.waitForFunction(() => window.__fps, null, { timeout: 30000 });
    await page.click('#bStart'); await sleep(900); await page.keyboard.press('Space'); await sleep(300);   // skips the machine deck movie
    await page.evaluate(() => { const F = window.__fps; F.player.hp = 99999; F.brute.asleep = false; });
    for (const st of ['approach', 'windup', 'swipe', 'roar', 'charge', 'stun', 'recover']) { await page.evaluate((s) => { const B = window.__fps.brute; B.state = s; B.t = 0; B.dur = 0.6; B.blend = 1; }, st); await sleep(350); }
    await page.evaluate(() => { const F = window.__fps; F.brute.dead = true; F.brute.deathT = 0; }); await sleep(1500);
    await page.evaluate(() => { const F = window.__fps; F.startMain(); F.cineT = 0; }); await sleep(2500);
    await page.evaluate(() => { const F = window.__fps; F.boss.hp = F.boss.max * 0.4; }); await sleep(2500);   // enraged phase
  });
}
await run('2D all stages', async (page) => {
  await page.goto(BASE + '/fps2d.html'); await page.waitForFunction(() => window.__g, null, { timeout: 30000 });
  await page.click('#bStart'); await sleep(800);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 50]) { await page.evaluate((k) => { window.__g.setStage(k); window.__g.begin(); }, n); await sleep(900); }
});
await browser.close();
console.log(bad ? `${bad} scenario(s) failed` : 'smoke test passed'); process.exit(bad ? 1 : 0);
