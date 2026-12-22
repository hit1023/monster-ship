/* END ROLL.  Shown after the last door of the final stage (FINAL_STAGE in stages.js) opens; "#credits" in the URL plays it for a look.
   The text is data: add a line to CREDITS (or a name to MONSTERS) and it appears. Skip with a click / Esc / Enter, speed and pause have buttons. */
export const MONSTERS = ['CREATURE-01', 'DUNE WORM', 'MANY-ARM', 'WIDOW', 'CHOIR', 'WARDEN', 'HELLCAT', 'SPACE DRAGON', 'LEVIATHAN', 'GRAVE BARON', 'THE FOG', 'HELL FAIRY', 'BRUTE', 'GORGER', 'PALE THING', 'SKIN-WALKER', 'BUTTERFLY', 'HOUND', 'BROOD', 'SPORE', 'SKITTER', 'FACEHUGGER', 'SHELLBACK', 'SLOUGH', 'ORBIT EYE', 'CRYSTAL CRAB', 'GELATIN CUBE', 'MAW', 'NURSE', 'CARRION BIRD', 'BONE STALKER', 'BLISTER', 'FLESH TURRET', 'CRAWLER', 'SPLITTER', 'ROTTEN CREW', 'STITCH', 'LASHER', 'DRIPPER', 'WIRE-CHILD', 'TICK', 'HERD-THING', 'ROCK MAW', 'SAND LEECH', 'FLY SWARM', 'EGG-MOTHER', 'HATCHLING', 'TUMOR', 'GUT SNAKE', 'LEECH QUEEN', 'MIRROR', 'DROWNED', 'BELL-HEAD', 'ANGLER', 'THRONE', 'FIRSTBORN'];
export const CREDITS = [
  { role: 'CREATOR', name: 'Hit' },
  { role: '3D GRAPHICS', name: 'Claude' },
  { role: 'MONSTER DESIGN', name: 'muse' },
  { role: 'SOUND', name: 'synthesised live in the browser' },
  { role: 'MADE WITH', name: 'Three.js' },
  { role: 'SPECIAL THANKS', name: 'everyone who got to the last door' },
];
/* field notes: one line per specimen, rolled with its name */
const NOTES = {
  'CREATURE-01': 'The first of them. It never stopped growing in the reactor.',
  'DUNE WORM': 'Swims under the deck plating. The floor moves before it does.',
  'MANY-ARM': 'Too many hands, and every one of them wants to hold you.',
  'WIDOW': 'Webs the corridors and waits for you to stop running.',
  'CHOIR': 'A column of mouths. When they sing together, take cover.',
  'WARDEN': 'It learned your weapons. It learned when to run.',
  'HELLCAT': 'Armed to the teeth, and faster than it looks.',
  'SPACE DRAGON': 'Lord of the last hold. Nothing else is left alive down there.',
  'LEVIATHAN': 'Only its head fits inside the ship.',
  'GRAVE BARON': 'A second mouth opens across its chest.',
  'THE FOG': 'A wet core wrapped in smoke. It has no eyes.',
  'HELL FAIRY': 'Small wings, long teeth. It comes for the face.',
  'BRUTE': 'The first gatekeeper. It charges, and the walls hold. Mostly.',
  'GORGER': 'You can see what it has eaten.',
  'PALE THING': 'Blind. Every shot tells it where you are.',
  'SKIN-WALKER': 'It wears whatever it caught last.',
  'BUTTERFLY': 'Beautiful from far away. Do not go closer.',
  'HOUND': 'Skinned and starving. You will hear it before you see it.',
  'BROOD': 'Kill the mother and the children scatter.',
  'SPORE': 'It drifts, it whistles, it spits.',
  'SKITTER': 'Look up.',
  'FACEHUGGER': 'Out of the egg and onto you.',
  'SHELLBACK': 'Shoot the belly, not the shell.',
  'SLOUGH': 'It keeps its distance while the venom refills.',
  'ORBIT EYE': 'It saw you three corridors ago.',
  'CRYSTAL CRAB': 'The front is armour. Walk around it.',
  'GELATIN CUBE': 'Cut it in two, and there are two.',
  'MAW': 'A mouth that grew through the hull. It has all the time in the world.',
  'NURSE': 'It still does its rounds. Do not accept the injection.',
  'CARRION BIRD': 'No skin, no feathers, no patience.',
  'BONE STALKER': 'You hear the bones before you see them.',
  'BLISTER': 'Shoot it from far away. Much farther.',
  'FLESH TURRET': 'Meat grew around a gun and learned to aim.',
  'CRAWLER': 'It keeps low. Watch your ankles.',
  'SPLITTER': 'Killing it is how you get two.',
  'ROTTEN CREW': 'The suit is still on duty. The crew member is not.',
  'STITCH': 'Whoever sewed it was not trying to help.',
  'LASHER': 'Its spine does not end where yours would.',
  'DRIPPER': 'Look up before you walk under it.',
  'WIRE-CHILD': 'Something is pulling the strings. Badly.',
  'TICK': 'Full is not the same as finished.',
  'HERD-THING': 'There is never just one.',
  'ROCK MAW': 'That rock was not there a minute ago.',
  'SAND LEECH': 'It goes for the ankles, and stays.',
  'FLY SWARM': 'You will hear it for the rest of the deck.',
  'EGG-MOTHER': 'Kill the mother first. She will not wait.',
  'HATCHLING': 'It cries like something you know.',
  'TUMOR': 'The wall has been getting worse.',
  'GUT SNAKE': 'It was under the floor the whole time.',
  'LEECH QUEEN': 'She only gets healthier. Stay away from the mouth.',
  'MIRROR': 'It moves like you, half a second late.',
  'DROWNED': 'Nobody drained the lower decks.',
  'BELL-HEAD': 'When it rings, everything answers.',
  'ANGLER': 'Do not go toward the light.',
  'THRONE': 'It does not need to stand up.',
  'FIRSTBORN': 'The first one. It remembers the roar.',
};
const ARSENAL = ['PULSE RIFLE', 'SCATTER GUN', 'TWIN SCATTER', 'ARC CASTER', 'ROCKET LAUNCHER', 'NAIL GUN', 'RAILGUN', 'GRENADE LAUNCHER', 'AXE'];
const DECKS = ['DERELICT', 'SAND DECK', 'THE HIVE', 'CRYO DECK', 'BIO LAB', 'OUTER HULL', 'CARGO BAY', 'ENGINE ROOM', 'THE NEST', 'WASTE TUNNELS', 'CONTROL DECK', 'REACTOR CORE', "THE DRAGON'S HOLD"];
import * as snd from './audio.js';   // namespace import: an older cached audio.js must not stop the game from loading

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
#cr .shot{display:block;width:min(80%,340px,54vh);aspect-ratio:1;object-fit:cover;margin:58px auto 0;border:1px solid #5a5042;border-radius:6px;box-shadow:0 8px 28px rgba(0,0,0,.7);background:#111}
#cr .nm.mon{margin-top:16px;font-weight:700;letter-spacing:.18em}
#cr .note{color:#b9b4a6;font:italic 14.5px/1.7 Georgia,serif;letter-spacing:.03em;margin:6px auto 0;max-width:34em}
#cr .nt{color:#9aa39e;font-size:13.5px;line-height:2;letter-spacing:.08em;margin:40px 0 0}
#cr .end{font:600 clamp(28px,6.5vw,48px) Georgia,serif;letter-spacing:.3em;margin:70px 0 0}
#cr .ctl{position:absolute;right:14px;bottom:14px;display:flex;gap:8px;z-index:3}
#cr button{appearance:none;border:1px solid #262c2f;background:rgba(10,12,13,.82);color:#e8e4da;padding:8px 14px;font:700 12.5px ui-monospace,Menlo,monospace;letter-spacing:.06em;border-radius:3px;cursor:pointer;min-height:36px}
#cr button:hover{border-color:#4a5458}
#cr button.pri{background:#c0271f;border-color:#c0271f;color:#fff}
#cr .gate{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:12px;padding-bottom:22vh;background:rgba(0,0,0,.35);cursor:pointer}
#cr .gate button{font-size:15px;padding:14px 34px;letter-spacing:.2em}
#cr .gate span{font:12px ui-monospace,Menlo,monospace;letter-spacing:.2em;color:#b9b4a6}
#cr .fin{position:absolute;left:0;right:0;bottom:44px;display:none;gap:10px;justify-content:center;z-index:3;flex-wrap:wrap;padding:0 16px}
#cr .fin.on{display:flex}
@media (max-aspect-ratio:1/1){#cr .trk{width:100%}#cr .shade{background:rgba(0,0,0,.52)}#cr .pic{background-position:66% 50%}}`;
export function runCredits(run = {}) {
  try { document.exitPointerLock && document.exitPointerLock(); } catch (e) {}
  if (!document.getElementById('crCss')) { const s = document.createElement('style'); s.id = 'crCss'; s.textContent = CSS; document.head.appendChild(s); }
  const root = document.createElement('div'); root.id = 'cr';
  const E = (c, t, tag = 'p') => `<${tag} class="${c}">${String(t).replace(/</g, '&lt;').replace(/\n/g, '<br>')}</${tag}>`;
  const pic = m => `<img class="shot" alt="" src="/sprites/zukan/${m.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.webp">`;
  const rows = [E('ttl', 'MONSTER SHIP'), E('tsub', 'モンスター・シップ'), '<div class="rule"></div>'];
  if (run.stage) rows.push(E('role', 'FINAL SECTOR CLEARED'), E('nm s', `STAGE ${run.stage}` + (run.rank ? `   RANK ${run.rank}` : '')), run.score ? E('nm s', `SCORE ${run.score}   TIME ${run.time}s`) : '');
  for (const c of CREDITS) rows.push(E('role', c.role), E('nm', c.name));
  rows.push('<div class="rule"></div>', E('nt', 'The ship was found drifting, lights still on.\nNo answer from the crew.\nWhat follows is everything that was aboard.'));
  rows.push('<div class="rule"></div>', E('role', 'SPECIMENS RECORDED'), ...MONSTERS.map(m => pic(m) + E('nm s mon', m) + E('note', NOTES[m] || '')));
  rows.push('<div class="rule"></div>', E('role', 'ARSENAL'), ...ARSENAL.map(w => E('nm s', w)));
  rows.push('<div class="rule"></div>', E('role', 'DECKS CROSSED'), ...DECKS.map(d => E('nm s', d)));
  rows.push('<div class="rule"></div>', E('role', 'IN MEMORY OF'), pic('the crew'), E('nm s mon', 'THE CREW'), E('note', 'who sat down against the walls and did not get up'));
  rows.push('<div class="rule"></div>', E('nt', '艦内の調査は、これで終わりではない。\n新たな区画は、まだ開かれていない。'), E('end', 'THE END'), E('nt', 'THANK YOU FOR PLAYING'), '<div style="height:60px"></div>');
  root.innerHTML = `<div class="bg"></div><div class="pic"></div><div class="shade"></div><div class="trk">${rows.join('')}</div><div class="vg"></div><div class="sc"></div>
    <div class="ctl"><button data-a="m">SOUND ${snd.isMuted() ? 'OFF' : 'ON'}</button><button data-a="p">PAUSE</button><button data-a="s">SPEED x1</button><button data-a="k">SKIP</button></div>
    <div class="fin"><button class="pri" data-a="r">WATCH AGAIN</button><button data-a="n">NEW GAME (STAGE 1)</button><button data-a="t">TITLE</button></div>`;
  document.body.appendChild(root);
  const art = new Image(); art.onload = () => root.querySelector('.pic').classList.add('on'); art.src = '/sprites/ending.webp';
  const trk = root.querySelector('.trk'), fin = root.querySelector('.fin'), ctl = root.querySelector('.ctl');
  let gate = null, y = innerHeight * 0.92, speed = 1, paused = false, last = null, raf = 0, done = false;
  const endY = () => -(trk.scrollHeight - innerHeight * 0.42);
  const finish = () => { done = true; y = endY(); trk.style.transform = `translateY(${y}px)`; ctl.style.display = 'none'; fin.classList.add('on'); };
  const step = ts => {
    if (done) return; if (last === null) last = ts; const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    if (!paused && !gate) y -= 64 * speed * dt; trk.style.transform = `translateY(${y}px)`;
    if (y <= endY()) return finish(); raf = requestAnimationFrame(step);
  };
  const again = () => { snd.ending && snd.ending.start(); done = false; fin.classList.remove('on'); ctl.style.display = 'flex'; y = innerHeight * 0.92; last = null; cancelAnimationFrame(raf); raf = requestAnimationFrame(step); };
  const key = e => { if (gate) { e.preventDefault(); return open(); } if (!done && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); finish(); } };
  document.addEventListener('keydown', key, true);
  root.addEventListener('click', e => {
    if (gate) return open();
    const a = e.target.dataset && e.target.dataset.a; if (!a) return;
    if (a === 'm') { const m = !snd.isMuted(); snd.setMuted(m); e.target.textContent = 'SOUND ' + (m ? 'OFF' : 'ON'); }
    else if (a === 'p') { paused = !paused; snd.ending && snd.ending.pause(paused); e.target.textContent = paused ? 'RESUME' : 'PAUSE'; }
    else if (a === 's') { speed = speed >= 4 ? 1 : speed * 2; e.target.textContent = 'SPEED x' + speed; }
    else if (a === 'k') finish();
    else if (a === 'r') again();
    else if (a === 'n') { try { localStorage.setItem('c3d.stage', '1'); localStorage.removeItem('c3d.carry'); } catch (x) {} location.href = '/fps.html'; }
    else if (a === 't') { try { localStorage.setItem('c3d.stage', '1'); localStorage.removeItem('c3d.carry'); } catch (x) {} location.href = '/'; }
  });
  raf = requestAnimationFrame(step);
  // sound: browsers only allow it after a click or key, so opening #credits directly waits behind a PLAY button
  const play = () => snd.ending && snd.ending.start();
  const open = () => { if (!gate) return; gate.remove(); gate = null; last = null; play(); };
  let A = null; try { A = snd.ac(); } catch (e) {}
  if (A && snd.ending) {
    const check = () => {
      if (A.state === 'running') return play();
      gate = document.createElement('div'); gate.className = 'gate'; gate.innerHTML = '<button class="pri">PLAY</button><span>SOUND ' + (snd.isMuted() ? 'OFF' : 'ON') + '</span>'; root.appendChild(gate);
    };
    Promise.race([A.resume(), new Promise(r => setTimeout(r, 350))]).then(check, check);
  }
  return root;
}
