/* END ROLL.  Shown after the last door of the final stage (FINAL_STAGE in stages.js) opens; "#credits" in the URL plays it for a look.
   The text is data: add a line to CREDITS (or a name to MONSTERS) and it appears. Skip with a click / Esc / Enter, speed and pause have buttons. */
export const MONSTERS = ['CREATURE-01', 'DUNE WORM', 'MANY-ARM', 'WIDOW', 'CHOIR', 'WARDEN', 'HELLCAT', 'SPACE DRAGON', 'LEVIATHAN', 'GRAVE BARON', 'THE FOG', 'HELL FAIRY', 'BRUTE', 'GORGER', 'PALE THING', 'SKIN-WALKER', 'BUTTERFLY', 'HOUND', 'BROOD', 'SPORE', 'SKITTER', 'FACEHUGGER', 'SHELLBACK', 'SLOUGH', 'ORBIT EYE', 'CRYSTAL CRAB', 'GELATIN CUBE'];
export const CREDITS = [
  { role: 'GAME DESIGN', name: 'hit1023' },
  { role: 'PROGRAMMING', name: 'hit1023' },
  { role: 'CREATURE DESIGN', name: 'hit1023', small: 'with generated reference sheets' },
  { role: 'SOUND', name: 'synthesised live in the browser' },
  { role: 'MADE WITH', name: 'Three.js' },
  { role: 'SPECIAL THANKS', name: 'everyone who got to the last door' },
];
const CSS = `
#cr{position:fixed;inset:0;z-index:99999;background:#000;color:#e8e4da;overflow:hidden;font-family:"Hiragino Mincho ProN","Yu Mincho",Georgia,serif;user-select:none;animation:crIn 1.2s ease}
@keyframes crIn{from{opacity:0}to{opacity:1}}
#cr .bg{position:absolute;inset:0;background:#000}
#cr .pic{position:absolute;inset:0;background:url(/sprites/ending.webp) 62% 50%/cover no-repeat;transform-origin:65% 62%;animation:crPan 90s ease-out forwards;opacity:0;transition:opacity 2.4s}
#cr .pic.on{opacity:1}
@keyframes crPan{from{transform:scale(1.14)}to{transform:scale(1)}}
#cr .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,.82) 0,rgba(0,0,0,.62) 34%,rgba(0,0,0,0) 56%)}
#cr .vg{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 100% 95% at 55% 50%,transparent 62%,rgba(0,0,0,.66))}
#cr .sc{position:absolute;inset:0;pointer-events:none;opacity:.08;background:repeating-linear-gradient(0deg,transparent 0 3px,rgba(0,0,0,.6) 3px 4px)}
#cr .trk{position:absolute;left:0;width:48%;top:0;padding:0 20px;box-sizing:border-box;will-change:transform;text-align:center;text-shadow:0 1px 3px #000,0 0 14px rgba(0,0,0,.9)}
#cr .trk .ttl{font-size:clamp(34px,5.6vw,76px);text-shadow:none;filter:drop-shadow(0 2px 8px #000)}
#cr .ttl{font:700 clamp(38px,9vw,84px)/1.1 Georgia,serif;letter-spacing:.14em;margin:0;background:linear-gradient(#f3ead2,#b59f74);-webkit-background-clip:text;background-clip:text;color:transparent}
#cr .tsub{letter-spacing:.5em;color:#9aa39e;margin:16px 0 0;font-size:14px}
#cr .rule{width:64px;height:1px;background:#c0271f;margin:46px auto 0}
#cr .role{font:11px ui-monospace,Menlo,monospace;letter-spacing:.34em;color:#8b938e;margin:36px 0 8px}
#cr .nm{font-size:clamp(19px,3.6vw,27px);font-weight:700;letter-spacing:.12em;margin:0;line-height:1.5}
#cr .nm.s{font-size:clamp(15px,2.8vw,20px);font-weight:500;margin-top:6px}
#cr .nt{color:#9aa39e;font-size:13.5px;line-height:2;letter-spacing:.08em;margin:40px 0 0}
#cr .end{font:600 clamp(28px,6.5vw,48px) Georgia,serif;letter-spacing:.3em;margin:70px 0 0}
#cr .ctl{position:absolute;right:14px;bottom:14px;display:flex;gap:8px;z-index:3}
#cr button{appearance:none;border:1px solid #262c2f;background:rgba(10,12,13,.82);color:#e8e4da;padding:8px 14px;font:700 12.5px ui-monospace,Menlo,monospace;letter-spacing:.06em;border-radius:3px;cursor:pointer;min-height:36px}
#cr button:hover{border-color:#4a5458}
#cr button.pri{background:#c0271f;border-color:#c0271f;color:#fff}
#cr .fin{position:absolute;left:0;right:0;bottom:44px;display:none;gap:10px;justify-content:center;z-index:3;flex-wrap:wrap;padding:0 16px}
#cr .fin.on{display:flex}
@media (max-aspect-ratio:1/1){#cr .trk{width:100%}#cr .shade{background:rgba(0,0,0,.52)}#cr .pic{background-position:66% 50%}}`;
export function runCredits(run = {}) {
  try { document.exitPointerLock && document.exitPointerLock(); } catch (e) {}
  if (!document.getElementById('crCss')) { const s = document.createElement('style'); s.id = 'crCss'; s.textContent = CSS; document.head.appendChild(s); }
  const root = document.createElement('div'); root.id = 'cr';
  const E = (c, t, tag = 'p') => `<${tag} class="${c}">${String(t).replace(/</g, '&lt;').replace(/\n/g, '<br>')}</${tag}>`;
  const rows = [E('ttl', 'MONSTER SHIP'), E('tsub', 'モンスター・シップ'), '<div class="rule"></div>'];
  if (run.stage) rows.push(E('role', 'FINAL SECTOR CLEARED'), E('nm s', `STAGE ${run.stage}` + (run.rank ? `   RANK ${run.rank}` : '')), run.score ? E('nm s', `SCORE ${run.score}   TIME ${run.time}s`) : '');
  rows.push(E('role', 'SPECIMENS RECORDED'), ...MONSTERS.map(m => E('nm s', m)));
  for (const c of CREDITS) rows.push(E('role', c.role), E('nm', c.name), c.small ? E('nm s', c.small) : '');
  rows.push('<div class="rule"></div>', E('nt', '艦内の調査は、これで終わりではない。\n新たな区画は、まだ開かれていない。'), E('end', 'THE END'), E('nt', 'THANK YOU FOR PLAYING'), '<div style="height:60px"></div>');
  root.innerHTML = `<div class="bg"></div><div class="pic"></div><div class="shade"></div><div class="trk">${rows.join('')}</div><div class="vg"></div><div class="sc"></div>
    <div class="ctl"><button data-a="p">PAUSE</button><button data-a="s">SPEED x1</button><button data-a="k">SKIP</button></div>
    <div class="fin"><button class="pri" data-a="r">WATCH AGAIN</button><button data-a="n">NEW GAME (STAGE 1)</button><button data-a="t">TITLE</button></div>`;
  document.body.appendChild(root);
  const art = new Image(); art.onload = () => root.querySelector('.pic').classList.add('on'); art.src = '/sprites/ending.webp';
  const trk = root.querySelector('.trk'), fin = root.querySelector('.fin'), ctl = root.querySelector('.ctl');
  let y = innerHeight * 0.92, speed = 1, paused = false, last = null, raf = 0, done = false;
  const endY = () => -(trk.scrollHeight - innerHeight * 0.42);
  const finish = () => { done = true; y = endY(); trk.style.transform = `translateY(${y}px)`; ctl.style.display = 'none'; fin.classList.add('on'); };
  const step = ts => {
    if (done) return; if (last === null) last = ts; const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    if (!paused) y -= 52 * speed * dt; trk.style.transform = `translateY(${y}px)`;
    if (y <= endY()) return finish(); raf = requestAnimationFrame(step);
  };
  const again = () => { done = false; fin.classList.remove('on'); ctl.style.display = 'flex'; y = innerHeight * 0.92; last = null; cancelAnimationFrame(raf); raf = requestAnimationFrame(step); };
  const key = e => { if (!done && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); finish(); } };
  document.addEventListener('keydown', key, true);
  root.addEventListener('click', e => {
    const a = e.target.dataset && e.target.dataset.a; if (!a) return;
    if (a === 'p') { paused = !paused; e.target.textContent = paused ? 'RESUME' : 'PAUSE'; }
    else if (a === 's') { speed = speed >= 4 ? 1 : speed * 2; e.target.textContent = 'SPEED x' + speed; }
    else if (a === 'k') finish();
    else if (a === 'r') again();
    else if (a === 'n') { try { localStorage.setItem('c3d.stage', '1'); localStorage.removeItem('c3d.carry'); } catch (x) {} location.href = '/fps.html'; }
    else if (a === 't') { try { localStorage.setItem('c3d.stage', '1'); localStorage.removeItem('c3d.carry'); } catch (x) {} location.href = '/'; }
  });
  raf = requestAnimationFrame(step);
  return root;
}
