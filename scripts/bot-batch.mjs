import { chromium } from 'playwright';
// usage: node batch.mjs "1,2,3" "easy,normal" runs [cfgJSON]
const stages = (process.argv[2] || '1').split(',').map(Number), diffs = (process.argv[3] || 'normal').split(','), runs = +process.argv[4] || 6, cfg = process.argv[5] ? JSON.parse(process.argv[5]) : {};
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 240, height: 150 } });
for (const diff of diffs) for (const stage of stages) {
  const out = [];
  for (let i = 0; i < runs; i++) {
    const page = await ctx.newPage();
    await page.addInitScript(([s, d]) => { localStorage.setItem('c3d.stage', String(s)); localStorage.setItem('c3d.diff', d); localStorage.removeItem('c3d.carry'); }, [stage, diff]);
    await page.goto('http://localhost:5510/fps.html#bot'); await page.waitForFunction(() => window.__bot, null, { timeout: 30000 });
    const r = await page.evaluate(async (cfg) => { Object.assign(window.__bot.cfg, cfg); const F = window.__fps, B = window.__bot; F.begin(); let n = 0; const max = 30 * 420; while (F.state === 'play' && n < max) { for (let k = 0; k < 30; k++) { B.step(); n++; } await new Promise(r => setTimeout(r, 0)); }
      for (let k = 0; k < 120 && F.state === 'play'; k++) B.step(); const extra = { bruteHp: Math.round(F.brute.hp), bruteDead: F.brute.dead, door: F.doorState.open, inf: F.infected.filter(e => !e.dead).length, g: F.gStage }; const rr = window.__botResult || null; if (rr) Object.assign(rr, extra); return rr || { win: false, t: 420, hp: Math.round(F.player.hp), timeout: true, dmg: Math.round(B.S.dmg), pos: [F.player.pos.x | 0, F.player.pos.z | 0], goal: B.S.goal, stg: F.gStage, bruteDead: F.brute.dead, door: F.doorState.open, bossDead: F.boss.dead }; }, cfg);
    out.push(r); if (process.env.V) console.log(JSON.stringify(r)); await page.close();
  }
  const w = out.filter(r => r.win), wr = Math.round(w.length / out.length * 100), avg = (a, f) => a.length ? Math.round(a.reduce((s, r) => s + f(r), 0) / a.length * 10) / 10 : '-';
  console.log(`stage ${String(stage).padStart(2)} ${diff.padEnd(6)} win ${String(wr).padStart(3)}%  time(win) ${avg(w, r => r.t)}s  hpLeft(win) ${avg(w, r => r.hp)}  dmg ${avg(out, r => r.dmg)} kills ${avg(out, r => r.kills || 0)}  timeouts ${out.filter(r => r.timeout).length}`);
}
await b.close();
