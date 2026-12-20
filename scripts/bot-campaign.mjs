import { chromium } from 'playwright';
// usage: node campaign.mjs diff runs maxStage [cfgJSON]  -- plays stage 1,2,3... with carry-over like a real run, until death or maxStage
const diff = process.argv[2] || 'normal', runs = +process.argv[3] || 6, maxStage = +process.argv[4] || 12, cfg = process.argv[5] ? JSON.parse(process.argv[5]) : {};
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 240, height: 150 } });
const results = [];
for (let r = 0; r < runs; r++) {
  const page = await ctx.newPage(); let stage = 1; const log = [];
  await page.addInitScript((d) => { if (!sessionStorage.getItem('cmp')) { sessionStorage.setItem('cmp', '1'); localStorage.setItem('c3d.stage', '1'); localStorage.setItem('c3d.diff', d); localStorage.removeItem('c3d.carry'); } }, diff);
  await page.goto('http://localhost:5510/fps.html#bot');
  while (stage <= maxStage) {
    await page.waitForFunction(() => window.__bot, null, { timeout: 30000 });
    const res = await page.evaluate(async (cfg) => { Object.assign(window.__bot.cfg, cfg); window.__botResult = null; const F = window.__fps, B = window.__bot; F.begin(); let n = 0; while (F.state === 'play' && n < 30 * 420) { for (let k = 0; k < 30; k++) { B.step(); n++; } await new Promise(r => setTimeout(r, 0)); } for (let k = 0; k < 150 && F.state === 'play'; k++) B.step(); return window.__botResult || { win: false, t: 420, hp: Math.round(F.player.hp), timeout: true, stage: F.STAGE }; }, cfg);
    log.push(res); if (!res.win) break;
    stage++; if (stage > maxStage) break;
    await Promise.all([page.waitForNavigation(), page.evaluate(() => document.getElementById('bRestart').click())]);
  }
  const reached = log.length ? (log[log.length - 1].win ? log.length + 1 : log.length) : 1;
  results.push({ reached, last: log[log.length - 1], hps: log.map(x => x.hp) }); await page.close();
  console.log(`run ${r + 1}: reached stage ${reached}  clears=${log.filter(x => x.win).length}  hpLeftPerStage=[${log.map(x => x.hp).join(',')}] ${log[log.length - 1].win ? '' : (log[log.length - 1].timeout ? 'TIMEOUT' : 'died')}`);
}
const reached = results.map(x => x.reached).sort((a, c) => a - c);
console.log(`== ${diff}: median stage reached ${reached[reached.length >> 1]}, best ${reached[reached.length - 1]}, worst ${reached[0]}`);
await b.close();
