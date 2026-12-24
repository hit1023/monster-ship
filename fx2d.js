/* Flashy 2D effects behind and over the title, clear and death screens: embers, spark bursts, blood drips, shock rings.
   Two canvases (behind the card, in front of it); the loop only runs while one of those screens is showing. */
const make = z => { const c = document.createElement('canvas'); c.style.cssText = `position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:${z};display:none`; document.body.appendChild(c); return c; };
const back = make(7), front = make(9), bg = back.getContext('2d'), fg = front.getContext('2d');
const glow = col => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, '#fff'); r.addColorStop(.18, col); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return c; };
const EMBER = [glow('#ffb030'), glow('#ff5a18'), glow('#ff2008')];
let embers = [], sparks = [], drops = [], rings = [], W = 0, H = 0, running = false, last = 0;
const rnd = (a, b) => a + Math.random() * (b - a);
const screen = () => document.body.classList.contains('fxon') ? document.querySelector('#start.show, #end.show') : null;
const ember = y => ({ x: rnd(0, W), y: y ?? H + 10, vx: rnd(-14, 14), vy: -rnd(30, 130), s: rnd(4, 15), t: rnd(0, 9), c: EMBER[Math.random() * 3 | 0] });

function size() { W = innerWidth; H = innerHeight; for (const c of [back, front]) { c.width = W; c.height = H; } }
addEventListener('resize', size); size();

export function burst(x, y, n = 70, power = 1) {
  for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), v = rnd(120, 760) * power; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: rnd(.4, 1.1), age: 0, s: rnd(1.5, 4) }); }
  rings.push({ x, y, age: 0, power }); wake();
}

function frame(now) {
  const el = screen();
  if (!el) { running = false; back.style.display = front.style.display = 'none'; embers = []; sparks = []; drops = []; rings = []; return; }
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  const dead = el.id === 'end' && el.classList.contains('dead');
  while (embers.length < Math.min(170, W / 7)) embers.push(ember(embers.length < 60 ? rnd(0, H) : undefined));
  bg.clearRect(0, 0, W, H); fg.clearRect(0, 0, W, H);
  bg.globalCompositeOperation = 'lighter';
  for (const [i, p] of embers.entries()) {
    p.t += dt; p.x += (p.vx + Math.sin(p.t * 2.3) * 22) * dt; p.y += p.vy * dt;
    if (p.y < -20) embers[i] = ember();
    bg.globalAlpha = (dead ? .35 : .55) + .4 * Math.sin(p.t * 9); bg.drawImage(p.c, p.x - p.s, p.y - p.s, p.s * 2, p.s * 2);
  }
  if (dead) {   // blood running down the screen
    if (drops.length < 46 && Math.random() < .55) drops.push({ x: rnd(0, W), y: 0, v: rnd(25, 190), w: rnd(3, 13), len: rnd(40, H * .7) });
    bg.globalCompositeOperation = 'source-over'; bg.globalAlpha = .9; bg.fillStyle = '#6b0503';
    bg.fillRect(0, 0, W, 9);
    for (const d of drops) { d.y = Math.min(d.len, d.y + d.v * dt); d.v *= 1 - dt * .12; bg.fillRect(d.x - d.w / 2, 0, d.w, d.y); bg.beginPath(); bg.arc(d.x, d.y, d.w * .78, 0, 7); bg.fill(); }
  }
  fg.globalCompositeOperation = 'lighter'; fg.lineCap = 'round';
  sparks = sparks.filter(p => (p.age += dt) < p.life);
  for (const p of sparks) {
    p.vy += 900 * dt; p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 1.2; const ox = p.x, oy = p.y; p.x += p.vx * dt; p.y += p.vy * dt;
    fg.globalAlpha = 1 - p.age / p.life; fg.strokeStyle = p.age < p.life * .35 ? '#ffe9a0' : '#ff6a18'; fg.lineWidth = p.s;
    fg.beginPath(); fg.moveTo(ox - p.vx * .022, oy - p.vy * .022); fg.lineTo(p.x, p.y); fg.stroke();
  }
  rings = rings.filter(r => (r.age += dt) < .55);
  for (const r of rings) { const k = r.age / .55; fg.globalAlpha = (1 - k) * .4; fg.strokeStyle = '#ffb060'; fg.lineWidth = 10 * (1 - k) + 1; fg.beginPath(); fg.arc(r.x, r.y, 30 + 320 * r.power * (1 - (1 - k) ** 3), 0, 7); fg.stroke(); }
  requestAnimationFrame(frame);
}
export function wake() {
  if (running || !screen()) return;
  running = true; back.style.display = front.style.display = ''; size(); last = performance.now(); requestAnimationFrame(frame);
}
new MutationObserver(wake).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
wake();
