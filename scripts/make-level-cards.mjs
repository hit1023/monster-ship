// Draws the 1200x630 "LEVEL N CLEAR" link cards shown on X: sprites/share/lv/<n>.jpg and .html (one per level, static).
// Run from the repo root with playwright installed:  node scripts/make-level-cards.mjs
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync, readFileSync } from 'fs';
const root = process.cwd(), out = root + '/sprites/share/lv', uri = f => 'data:image/webp;base64,' + readFileSync(root + '/sprites/ui/' + f).toString('base64');
mkdirSync(out, { recursive: true });
const eyes = pts => pts.map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join('');
const L = [[29.7, 38.4], [37.2, 42.7], [29.5, 44.7], [41, 46.3]], R = [[48.6, 43.7], [44.9, 47.1], [51.7, 45.6], [53.2, 48.9], [56.9, 44.3], [58.5, 48.3]];
const sparks = Array.from({ length: 150 }, (_, i) => { const r = k => { const v = Math.sin(i * 91.7 + k * 13.1) * 43758.5; return v - Math.floor(v); }, s = 2 + r(3) * 7;
  return `<b style="left:${r(1) * 1200}px;top:${630 - r(2) * r(2) * 640}px;width:${s}px;height:${s}px;opacity:${.35 + r(4) * .65}"></b>`; }).join('');
const html = n => `<style>
  body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;font-family:Impact,sans-serif;text-align:center;
    background:radial-gradient(70% 75% at 50% 108%,#ff7a14 0,#b01a00 30%,#3a0503 58%,#0a0406 100%)}
  .g{position:absolute;top:28px;width:410px;filter:drop-shadow(0 0 30px rgba(255,50,10,.75))}
  .g img{display:block;width:100%;filter:brightness(1.5) contrast(1.1) saturate(1.25);-webkit-mask-image:linear-gradient(90deg,transparent,#000 16%),linear-gradient(#000 80%,transparent);-webkit-mask-composite:source-in}
  .g.r img{-webkit-mask-image:linear-gradient(270deg,transparent,#000 16%),linear-gradient(#000 80%,transparent)}
  .g.l{left:-24px} .g.r{right:-24px}
  i{position:absolute;width:24px;height:24px;margin:-12px;border-radius:50%;background:radial-gradient(#fff 0 14%,#ffb020 30%,rgba(255,40,0,.8) 52%,transparent 72%);box-shadow:0 0 18px 5px rgba(255,70,0,.8)}
  b{position:absolute;border-radius:50%;background:#ffb040;box-shadow:0 0 10px 3px #ff4a10}
  .t{position:absolute;left:0;right:0;line-height:1;-webkit-background-clip:text;background-clip:text;color:transparent}
  .name{top:34px;font-size:46px;letter-spacing:.42em;color:#f2d9d0;text-shadow:0 4px 0 #000}
  .lv{top:104px;font-size:${n > 9 ? 164 : 180}px;letter-spacing:.03em;background-image:linear-gradient(#fff6c8 8%,#ffc21a 45%,#ff6a00 92%);filter:drop-shadow(0 8px 0 #3a0a00) drop-shadow(0 0 34px rgba(255,140,0,.9))}
  .cl{top:292px;font-size:208px;letter-spacing:.06em;background-image:linear-gradient(#ffd07a 6%,#ff4410 40%,#c20800 68%,#4a0000 96%);filter:drop-shadow(0 10px 0 #1c0000) drop-shadow(0 0 30px rgba(255,40,0,.85))}
  .tag{position:absolute;left:0;right:0;bottom:34px;font-size:34px;letter-spacing:.24em;color:#fff;text-shadow:0 3px 0 #000,0 0 14px #000}
</style>${sparks}
<div class="g l"><img src="${uri('gargL.webp')}">${eyes(L)}</div><div class="g r"><img src="${uri('gargR.webp')}">${eyes(R)}</div>
<div class="t name" style="color:#f2d9d0">MONSTER SHIP</div><div class="t lv">LEVEL ${n}</div><div class="t cl">CLEAR</div>
<div class="tag">CAN YOU SURVIVE?</div>`;
const page = n => `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MONSTER SHIP">
<meta property="og:title" content="MONSTER SHIP - LEVEL ${n} CLEAR">
<meta property="og:description" content="ブラウザですぐ遊べる無料のFPS。あなたは最後の扉まで生きてたどり着けるか。">
<meta property="og:url" content="https://creature.s-quad.com/sprites/share/lv/${n}.html">
<meta property="og:image" content="https://creature.s-quad.com/sprites/share/lv/${n}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="MONSTER SHIP - LEVEL ${n} CLEAR">
<meta name="twitter:image" content="https://creature.s-quad.com/sprites/share/lv/${n}.jpg">
<title>MONSTER SHIP - LEVEL ${n} CLEAR</title>
<script>location.replace('/');</script>
</head>
<body style="background:#090806;color:#d9c9a3"><a href="/" style="color:#e4e98a">MONSTER SHIP</a></body>
</html>
`;
const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1200, height: 630 } });
for (let n = 1; n <= 50; n++) {
  await pg.setContent(html(n)); await pg.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 82 }); writeFileSync(`${out}/${n}.html`, page(n));
}
await br.close(); console.log('50 level cards written');
