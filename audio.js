/* shared audio for fps.js / fps2d.js : layered synth effects, creature voices, generative BGM */
let AC = null, master = null, sendRev = null, musicBus = null, muted = localStorage.getItem('c3d.mute') === '1';
export function ac() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const comp = AC.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.2;
    master = AC.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(comp).connect(AC.destination);
    const conv = AC.createConvolver(), L = AC.sampleRate * 2.2, ir = AC.createBuffer(2, L, AC.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < L; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2); }
    conv.buffer = ir; sendRev = AC.createGain(); sendRev.gain.value = 0.5; const rg = AC.createGain(); rg.gain.value = 0.55; sendRev.connect(conv).connect(rg).connect(master);
    musicBus = AC.createGain(); musicBus.gain.value = 0.5; musicBus.connect(master);
  }
  if (AC.state === 'suspended') AC.resume(); return AC;
}
export function setMuted(m) { muted = m; localStorage.setItem('c3d.mute', m ? '1' : '0'); if (master) master.gain.value = m ? 0 : 0.9; }
export const isMuted = () => muted;
export function duck(on) { if (master) master.gain.value = on || muted ? 0 : 0.9; }   // silence the game under a movie

const curve = k => { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n / 2) - 1; c[i] = Math.tanh(x * k); } return c; };
let DIST = null;
function out(node, rev, bus) { const b = bus || master; node.connect(b); if (rev > 0) { const g = AC.createGain(); g.gain.value = rev; node.connect(g); g.connect(sendRev); } }

/* noise burst: filter sweeps f0 -> f1 over dur, exponential decay */
function nz(dur, f0, f1, gain, o = {}) {
  const c = ac(), n = Math.max(1, Math.floor(c.sampleRate * dur)), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = buf; const f = c.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q || 0.7; const t = c.currentTime + (o.at || 0);
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + (o.atk || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g); out(g, o.rev || 0); s.start(t); s.stop(t + dur + 0.05);
}
/* oscillator with pitch sweep f0 -> f1, optional vibrato/distortion */
function osc(f0, f1, dur, gain, type = 'sine', o = {}) {
  const c = ac(), t = c.currentTime + (o.at || 0), x = c.createOscillator(), g = c.createGain(); x.type = type;
  x.frequency.setValueAtTime(f0, t); x.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  if (o.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = o.vib; lg.gain.value = o.vibd || f0 * 0.05; l.connect(lg).connect(x.frequency); l.start(t); l.stop(t + dur + 0.05); }
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + (o.atk || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = x; if (o.dist) { const w = c.createWaveShaper(); w.curve = curve(o.dist); w.oversample = '2x'; x.connect(w); node = w; }
  if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; node.connect(f); node = f; }
  node.connect(g); out(g, o.rev || 0); x.start(t); x.stop(t + dur + 0.05);
}
/* vocal: sawtooth source through formant filters, with breath noise and growl (amplitude roughness) */
function vocal(f0, f1, dur, gain, formants, o = {}) {
  const c = ac(), t = c.currentTime + (o.at || 0), src = c.createOscillator(); src.type = o.type || 'sawtooth';
  src.frequency.setValueAtTime(f0, t); src.frequency.exponentialRampToValueAtTime(Math.max(25, f1), t + dur);
  const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = o.vib || 6; lg.gain.value = (o.vibd == null ? 0.03 : o.vibd) * f0; l.connect(lg).connect(src.frequency); l.start(t); l.stop(t + dur + 0.05);
  const sh = c.createWaveShaper(); sh.curve = curve(o.dist || 2.5); src.connect(sh);
  const mix = c.createGain(); mix.gain.value = 1;
  const rough = c.createGain(); rough.gain.value = 1;
  if (o.rough) { const r = c.createOscillator(), rg = c.createGain(); r.frequency.value = o.rough; rg.gain.value = 0.5; r.connect(rg).connect(rough.gain); rough.gain.value = 0.5; r.start(t); r.stop(t + dur + 0.05); }
  mix.connect(rough);
  formants.forEach(([fa, fb, q, a]) => { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 6; f.frequency.setValueAtTime(fa, t); f.frequency.linearRampToValueAtTime(fb, t + dur); const g = c.createGain(); g.gain.value = a; sh.connect(f); f.connect(g); g.connect(mix); });
  const env = c.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(gain, t + (o.atk || 0.03)); env.gain.setValueAtTime(gain, t + dur * (o.hold == null ? 0.5 : o.hold)); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  rough.connect(env); out(env, o.rev == null ? 0.5 : o.rev); src.start(t); src.stop(t + dur + 0.05);
  if (o.breath) nz(dur * 0.9, o.breath, o.breath * 0.5, gain * 0.5, { type: 'bandpass', q: 1.2, at: o.at || 0, rev: 0.3 });
}
const A = [[700, 900, 8, 1], [1200, 1100, 8, 0.7], [2600, 2400, 10, 0.3]], O = [[400, 330, 8, 1], [800, 700, 8, 0.6], [2500, 2200, 10, 0.2]], I = [[300, 400, 8, 0.8], [2300, 2600, 10, 0.8], [3000, 3200, 10, 0.3]];

export const sfx = {
  shot(v = 1) { try { nz(0.012, 9000, 4000, 0.5 * v, { type: 'highpass' }); nz(0.12, 5000, 700, 0.5 * v, { rev: 0.5 }); osc(260, 55, 0.12, 0.5 * v, 'triangle'); osc(90, 40, 0.18, 0.4 * v, 'sine'); } catch (e) {} },
  // the shotgun is the loudest thing in the hand: a hard crack, a chest punch that goes right down, and a long roar off the walls
  shotgun(v = 1) { try {
    nz(0.03, 11000, 5000, 1.3 * v, { type: 'highpass', atk: 0.001 }); nz(0.16, 2600, 500, 1.5 * v, { type: 'bandpass', q: 0.6, atk: 0.001 });
    osc(190, 38, 0.22, 1.5 * v, 'square', { dist: 4, lp: 900, atk: 0.001 }); osc(95, 24, 0.75, 1.6 * v, 'sine', { atk: 0.002 });
    nz(0.9, 3200, 90, 1.2 * v, { rev: 1.1 }); nz(0.5, 700, 60, 0.9 * v, { at: 0.04, rev: 0.6 }); osc(58, 26, 0.9, 0.7 * v, 'sine', { at: 0.05 });
  } catch (e) {} },
  plasma(v = 1) { try { osc(1800, 140, 0.3, 0.3 * v, 'sawtooth', { dist: 3, rev: 0.6 }); osc(900, 60, 0.35, 0.35 * v, 'square', { vib: 55, vibd: 120, lp: 3000 }); osc(70, 40, 0.3, 0.5 * v, 'sine'); nz(0.2, 7000, 800, 0.2 * v, { type: 'bandpass', q: 2 }); } catch (e) {} },
  boom(big = 1) { try { const b = typeof big === 'number' ? big : 1; nz(0.02, 8000, 2000, 0.8, { type: 'highpass' }); osc(90, 18, 1.5 * b, 1.0, 'sine', { rev: 0.5 }); osc(180, 30, 0.9 * b, 0.6, 'sawtooth', { dist: 2, lp: 700 }); nz(1.6 * b, 3000, 70, 1.0, { rev: 1.0 }); for (let i = 0; i < 9; i++) nz(0.12, 3000 - i * 200, 400, 0.22, { at: 0.12 + i * 0.09 + Math.random() * 0.06, type: 'bandpass', q: 1.5, rev: 0.4 }); } catch (e) {} },
  hit(head) { try { nz(0.05, head ? 5000 : 3000, 800, 0.25, { type: 'bandpass', q: 2 }); osc(head ? 1500 : 700, head ? 600 : 200, 0.08, head ? 0.18 : 0.2, 'triangle'); osc(120, 60, 0.08, 0.3, 'sine'); } catch (e) {} },
  // intermission: the counter rattling up, the row landing, and the big BOOM at the end
  tally(k = 0) { try { nz(0.028, 5200, 1100, 0.3, { type: 'bandpass', q: 1.2 }); osc(190 + k * 190, 80, 0.055, 0.3, 'square', { lp: 1900 }); } catch (e) {} },
  tallyEnd() { try { nz(0.14, 2600, 200, 0.55, { rev: 0.4 }); osc(130, 36, 0.24, 0.8, 'sine'); } catch (e) {} },
  slam(v = 1) { try { nz(0.02, 9000, 2500, 0.8 * v, { type: 'highpass' }); nz(1.5, 3000, 60, 0.9 * v, { rev: 0.9 }); osc(95, 20, 1.9, 1.0 * v, 'sine', { rev: 0.6 }); osc(190, 32, 1.0, 0.6 * v, 'sawtooth', { dist: 3, lp: 700, rev: 0.5 }); osc(48, 24, 2.4, 0.8 * v, 'sine', { at: 0.04 }); } catch (e) {} },
  boss() { try { nz(0.5, 1800, 120, 0.7, { rev: 0.8 }); osc(120, 32, 0.6, 0.7, 'sawtooth', { dist: 3, lp: 900 }); } catch (e) {} },
  // railgun: a whine that climbs while the trigger is held, a ping at full, then the whole deck shakes
  railCharge() { try { osc(90, 1500, 1.1, 0.16, 'sawtooth', { lp: 2600, vib: 22, vibd: 30, rev: 0.3 }); osc(45, 380, 1.1, 0.14, 'square', { lp: 900 }); nz(1.1, 400, 5000, 0.08, { type: 'bandpass', q: 4 }); } catch (e) {} },
  railReady() { try { osc(1900, 2500, 0.18, 0.2, 'sine', { rev: 0.5 }); } catch (e) {} },
  railFire(k = 1) { try { nz(0.08, 9000, 3000, 0.7 * k, { type: 'highpass' }); nz(1.2 * k + 0.3, 2400, 60, 0.75, { rev: 0.7 }); osc(1700, 60, 0.7, 0.3 * k, 'sawtooth', { dist: 4, lp: 4000, rev: 0.6 }); osc(110, 24, 1.0, 0.7 * k, 'sine'); } catch (e) {} },
  charge() { try { osc(120, 900, 0.5, 0.2, 'sawtooth', { dist: 2, lp: 1800, rev: 0.4 }); nz(0.5, 300, 3000, 0.15, { type: 'bandpass', q: 3 }); } catch (e) {} },
  hurt() { try { nz(0.2, 900, 120, 0.7, { rev: 0.2 }); osc(110, 40, 0.28, 0.6, 'sine'); vocal(180, 110, 0.3, 0.2, O, { type: 'sawtooth' }); } catch (e) {} },
  // a dog that is after you: two sharp barks, or a growl into one hard bark just before it pounces
  bark(v = 1, warn = false) { try {
    const F = [[750, 560, 5, 1], [1350, 1100, 6, 0.8], [2600, 2300, 8, 0.3]], j = 0.9 + Math.random() * 0.2, k = Math.max(0.15, v);
    const one = (at, f, g) => { vocal(f * j, f * 0.55 * j, 0.14, g * k, F, { rough: 38, dist: 5, atk: 0.006, hold: 0.45, breath: 2200, at, rev: 0.45 }); nz(0.07, 2600, 900, 0.3 * g * k, { type: 'bandpass', q: 1.4, at }); };
    if (warn) { vocal(110 * j, 90 * j, 0.36, 0.5 * k, O, { rough: 30, dist: 5, breath: 700 }); one(0.36, 520, 0.95); } else { one(0, 430, 0.75); one(0.21, 400, 0.7); }
  } catch (e) {} },
  squeak(v = 1) { try { vocal(430, 260, 0.34, 0.3 * v, I, { rough: 58, dist: 5, atk: 0.01, breath: 2600, rev: 0.4 }); } catch (e) {} },   // a harsh short shriek: the warning before an attack
  splat(v = 1) { try { nz(0.06, 2600, 500, 0.5 * v, { type: 'bandpass', q: 1.5 }); nz(0.5, 900, 90, 0.55 * v, { rev: 0.35 }); osc(140, 36, 0.3, 0.5 * v, 'sine'); for (let i = 0; i < 3; i++) nz(0.07, 1500 - i * 300, 250, 0.22 * v, { type: 'bandpass', q: 6, at: 0.07 + i * 0.07 + Math.random() * 0.03 }); vocal(150, 62, 0.4, 0.22 * v, O, { rough: 24, dist: 4, breath: 500 }); } catch (e) {} },   // something soft bursts
  bite(v = 1) { try { nz(0.1, 3500, 600, 0.35 * v, { type: 'bandpass', q: 2 }); osc(180, 70, 0.1, 0.3 * v, 'square', { lp: 800 }); } catch (e) {} },
  die() { try { osc(280, 30, 1.6, 0.5, 'sawtooth', { dist: 2.5, lp: 1200, rev: 0.7 }); nz(1.4, 1500, 100, 0.5, { rev: 0.7 }); } catch (e) {} },
  thud(v = 1) { try { osc(75, 22, 0.6, 0.9 * v, 'sine'); nz(0.4, 600, 60, 0.6 * v, { rev: 0.4 }); } catch (e) {} },
  spit(v = 1) { try { nz(0.35, 1200, 5000, 0.2 * v, { type: 'bandpass', q: 2, rev: 0.3 }); osc(700, 200, 0.28, 0.2 * v, 'triangle', { vib: 30, vibd: 80 }); } catch (e) {} },
  servo(v = 1) { try { osc(220, 980, 0.28, 0.14 * v, 'sawtooth', { lp: 2200, vib: 40, vibd: 60, rev: 0.4 }); osc(980, 310, 0.22, 0.1 * v, 'square', { at: 0.26, lp: 1600 }); nz(0.05, 3000, 900, 0.3 * v, { type: 'bandpass', q: 3, at: 0.48 }); } catch (e) {} },
  klaxon(v = 1) { try { for (let i = 0; i < 2; i++) { osc(210, 150, 0.55, 0.3 * v, 'sawtooth', { at: i * 0.62, lp: 1400, dist: 3, rev: 0.7 }); osc(317, 226, 0.55, 0.18 * v, 'square', { at: i * 0.62, lp: 1800, rev: 0.7 }); } osc(58, 40, 1.4, 0.5 * v, 'sine'); nz(1.2, 900, 200, 0.2 * v, { rev: 0.8 }); } catch (e) {} },
  minigun(v = 1) { try { nz(0.05, 5200, 900, 0.3 * v, { rev: 0.35 }); osc(170, 60, 0.05, 0.28 * v, 'square', { lp: 1100 }); } catch (e) {} },
  pump() { try { nz(0.08, 3000, 1200, 0.35, { type: 'bandpass', q: 3 }); osc(150, 90, 0.09, 0.3, 'square', { lp: 700 }); nz(0.09, 2400, 900, 0.35, { at: 0.12, type: 'bandpass', q: 3 }); osc(110, 70, 0.1, 0.3, 'square', { at: 0.12, lp: 700 }); } catch (e) {} },
  dry() { try { nz(0.04, 5000, 2000, 0.3, { type: 'bandpass', q: 4 }); osc(900, 500, 0.03, 0.12, 'square'); } catch (e) {} },
  swap() { try { nz(0.1, 3000, 900, 0.3, { type: 'bandpass', q: 2 }); osc(260, 160, 0.1, 0.25, 'square', { lp: 900 }); } catch (e) {} },
  reload(stage) { try { if (!stage) { nz(0.07, 3500, 1500, 0.3, { type: 'bandpass', q: 3 }); osc(200, 110, 0.12, 0.3, 'square', { lp: 800 }); } else { nz(0.07, 4500, 1500, 0.35, { type: 'bandpass', q: 3 }); osc(420, 260, 0.08, 0.2, 'square', { lp: 1800 }); nz(0.06, 3000, 900, 0.3, { at: 0.12, type: 'bandpass', q: 3 }); } } catch (e) {} },
  pickup() { try { osc(660, 1320, 0.14, 0.25, 'triangle', { rev: 0.4 }); osc(990, 1980, 0.16, 0.18, 'triangle', { at: 0.08, rev: 0.4 }); } catch (e) {} },
  door() { try { osc(60, 35, 1.2, 0.5, 'sawtooth', { lp: 400, rev: 0.5 }); nz(1.1, 800, 150, 0.4, { rev: 0.5 }); } catch (e) {} },
  /* creature voices: kind = hound | spore | brood | walker | runner | spitter | skitter; mode = idle | alert | attack | die ; v = volume */
  voice(kind, mode = 'alert', v = 1) {
    try {
      const j = 0.9 + Math.random() * 0.25;
      if (mode === 'hurt') {
        if (kind === 'hound') { vocal(650 * j, 280, 0.2, 0.7 * v, I, { rough: 45, dist: 4, atk: 0.005, hold: 0.2 }); return; }
        if (kind === 'runner') { vocal(1100 * j, 400, 0.18, 0.5 * v, I, { rough: 40, dist: 4, atk: 0.005 }); return; }
        if (kind === 'spitter' || kind === 'spore') { osc(1300 * j, 500, 0.22, 0.3 * v, 'sawtooth', { vib: 30, vibd: 120, rev: 0.4 }); nz(0.15, 3000, 800, 0.2 * v, { type: 'bandpass', q: 2 }); return; }
        if (kind === 'brood' || kind === 'skitter') { nz(0.1, 7000, 2500, 0.35 * v, { type: 'bandpass', q: 5 }); osc(2400 * j, 900, 0.12, 0.2 * v, 'sawtooth', { vib: 50, vibd: 250 }); return; }
        vocal(210 * j, 110, 0.32, 0.6 * v, O, { rough: 30, dist: 4, atk: 0.01, breath: 900 }); return;
      }
      if (kind === 'hound') {
        if (mode === 'die') { vocal(520 * j, 140, 0.7, 0.5 * v, [[900, 500, 6, 1], [1800, 900, 8, 0.5]], { rough: 40, dist: 4, breath: 2500 }); return; }
        if (mode === 'attack') { vocal(300 * j, 160, 0.22, 0.65 * v, A, { rough: 70, dist: 5, atk: 0.01, hold: 0.3, breath: 3000 }); nz(0.14, 3500, 800, 0.3 * v, { type: 'bandpass', q: 2 }); return; }
        if (mode === 'idle') { vocal(95 * j, 70, 0.9, 0.35 * v, O, { rough: 28, dist: 4, breath: 900 }); return; }
        vocal(340 * j, 190, 0.2, 0.7 * v, A, { rough: 60, dist: 5, atk: 0.008 }); vocal(300 * j, 150, 0.26, 0.7 * v, A, { rough: 60, dist: 5, atk: 0.008, at: 0.3 }); vocal(110, 70, 0.8, 0.4 * v, O, { rough: 30, dist: 4, at: 0.55, breath: 1200 }); return;
      }
      if (kind === 'runner') {
        if (mode === 'die') { vocal(260 * j, 70, 0.8, 0.55 * v, A, { rough: 36, dist: 5, breath: 800 }); sfx.splat(v * 0.6); return; }
        vocal(520 * j, 1100 * j, mode === 'attack' ? 0.3 : 0.5, 0.4 * v, I, { vib: 14, vibd: 0.06, rough: 35, dist: 4, breath: 4000 }); return;
      }
      if (kind === 'walker') {
        if (mode === 'die') { vocal(130 * j, 45, 1.2, 0.5 * v, O, { rough: 22, dist: 4, breath: 600 }); return; }
        vocal(mode === 'attack' ? 160 * j : 100 * j, mode === 'attack' ? 70 : 60, mode === 'idle' ? 1.1 : 0.8, 0.5 * v, O, { rough: 24, dist: 4, breath: 700 }); return;
      }
      if (kind === 'spitter' || kind === 'spore') {
        if (mode === 'die') { sfx.splat(v); vocal(190, 55, 1.0, 0.4 * v, O, { rough: 20, dist: 4, breath: 600, rev: 0.6 }); return; }
        osc(520 * j, 480 * j, 0.9, 0.18 * v, 'sine', { vib: 5, vibd: 25, rev: 0.8 }); osc(780 * j, 700 * j, 0.9, 0.12 * v, 'triangle', { vib: 7, vibd: 40, rev: 0.8, at: 0.05 }); if (mode !== 'idle') nz(0.5, 4000, 900, 0.12 * v, { type: 'bandpass', q: 3, rev: 0.5 }); return;
      }
      if (kind === 'brood' || kind === 'skitter') {
        if (mode === 'die') { sfx.splat(v); return; }
        for (let i = 0; i < (mode === 'idle' ? 3 : 6); i++) nz(0.04, 6000, 2500, 0.3 * v, { type: 'bandpass', q: 6, at: i * 0.05 + Math.random() * 0.02 }); if (mode === 'attack') osc(1800, 900, 0.15, 0.2 * v, 'sawtooth', { vib: 50, vibd: 200 }); return;
      }
      sfx.groan(mode === 'die', v);
    } catch (e) {}
  },
  /* one-off calls for the muse monsters */
  cry(kind, v = 1) {
    try {
      const j = 0.9 + Math.random() * 0.2, R = {
        creak: () => { for (let i = 0; i < 5; i++) osc(190 * j - i * 18, 120, 0.09, 0.16 * v, 'square', { at: i * 0.07, lp: 900, rev: 0.4 }); },
        crack: () => { nz(0.05, 9000, 3000, 0.6 * v, { type: 'highpass', rev: 0.4 }); osc(900, 90, 0.12, 0.3 * v, 'square', { lp: 2200 }); },
        crunch: () => { for (let i = 0; i < 3; i++) nz(0.1, 1400, 200, 0.5 * v, { at: i * 0.06, rev: 0.3 }); osc(90, 40, 0.3, 0.45 * v); },
        snap: () => { nz(0.06, 3200, 900, 0.35 * v, { type: 'bandpass', q: 2 }); osc(240, 80, 0.1, 0.25 * v, 'sawtooth'); },
        drip: () => { osc(1500 * j, 320, 0.09, 0.25 * v, 'sine', { rev: 0.7 }); osc(900 * j, 250, 0.12, 0.2 * v, 'sine', { at: 0.22, rev: 0.7 }); nz(0.2, 900, 200, 0.2 * v, { at: 0.02 }); },
        sizzle: () => { nz(0.35, 7000, 2500, 0.25 * v, { type: 'highpass' }); },
        giggle: () => { for (let i = 0; i < 6; i++) { vocal((720 - i * 45) * j, 480 - i * 30, 0.09, 0.28 * v, I, { rough: 70, dist: 3, at: i * 0.11 }); nz(0.03, 6000, 3000, 0.1 * v, { at: i * 0.11 + 0.05, type: 'highpass' }); } },
        suck: () => { nz(0.9, 250, 2600, 0.3 * v, { type: 'bandpass', q: 3 }); osc(70, 210, 0.9, 0.2 * v, 'sawtooth', { vib: 13, vibd: 40, lp: 700 }); },
        sip: () => { nz(0.22, 400, 2000, 0.25 * v, { type: 'bandpass', q: 5 }); },
        howl: () => { vocal(300 * j, 520, 0.45, 0.4 * v, O, { rough: 14, dist: 3, rev: 0.6 }); vocal(540 * j, 260, 0.6, 0.35 * v, O, { rough: 14, dist: 3, at: 0.4, rev: 0.6 }); },
        slither: () => { for (let i = 0; i < 4; i++) nz(0.16, 700, 180, 0.3 * v, { at: i * 0.13, type: 'bandpass', q: 1.5 }); },
        buzz: () => { osc(190 * j, 215 * j, 0.6, 0.12 * v, 'sawtooth', { vib: 34, vibd: 45, lp: 2400 }); osc(228 * j, 205 * j, 0.6, 0.1 * v, 'sawtooth', { vib: 27, vibd: 40, lp: 2400 }); },
        moan: () => { vocal(190 * j, 95, 1.1, 0.4 * v, O, { rough: 20, dist: 2, rev: 0.6 }); nz(0.5, 500, 150, 0.2 * v, { at: 0.5 }); },
        baby: () => { vocal(620 * j, 820, 0.22, 0.22 * v, A, { vib: 9, vibd: 0.08, rev: 0.5 }); vocal(800 * j, 430, 0.5, 0.22 * v, A, { vib: 11, vibd: 0.1, at: 0.24, rev: 0.5 }); },
        pulse: () => { osc(62, 42, 0.18, 0.4 * v); osc(55, 36, 0.22, 0.32 * v, 'sine', { at: 0.24 }); nz(0.12, 300, 90, 0.12 * v, { at: 0.24 }); },
        scrape: () => { nz(0.55, 1600, 300, 0.32 * v, { type: 'bandpass', q: 2.5 }); osc(120, 60, 0.5, 0.14 * v, 'sawtooth', { vib: 17, vibd: 30, lp: 800 }); },
        gurgle: () => { for (let i = 0; i < 7; i++) osc((170 + Math.random() * 240) * j, 80, 0.07, 0.22 * v, 'sine', { at: i * 0.075, rev: 0.3 }); nz(0.5, 500, 250, 0.16 * v, { type: 'bandpass', q: 3 }); },
        vomit: () => { vocal(230 * j, 90, 0.5, 0.4 * v, O, { rough: 45, dist: 3 }); nz(0.55, 2400, 300, 0.4 * v, { rev: 0.3 }); },
        bell: () => { for (const [f, g2] of [[146, 0.34], [203, 0.2], [293, 0.16], [437, 0.1], [611, 0.06]]) osc(f, f * 0.994, 2.6, g2 * v, 'sine', { rev: 0.9 }); nz(0.07, 3800, 900, 0.3 * v, { type: 'bandpass', q: 2 }); },
        growl: () => { vocal(88 * j, 66, 0.9, 0.45 * v, O, { rough: 26, dist: 4, rev: 0.5 }); },
        laugh: () => { for (let i = 0; i < 5; i++) vocal((132 - i * 9) * j, 96 - i * 7, 0.22, 0.42 * v, O, { rough: 24, dist: 3, at: i * 0.27, rev: 0.8 }); },
      };
      if (R[kind]) R[kind]();
    } catch (e) {}
  },
  /* ---- more effects (2026-12-20) */
  step(inf = 0, run = 0) { try { const v = run ? 1 : 0.7; nz(0.05, 700, 160, 0.18 * v, { type: 'lowpass', rev: 0.15 }); osc(70 + Math.random() * 20, 40, 0.07, 0.22 * v, 'sine'); if (inf > 0.3) nz(0.09, 900, 250, 0.1 * inf, { type: 'bandpass', q: 2 }); else nz(0.02, 3500, 1500, 0.08 * v, { type: 'highpass' }); } catch (e) {} },
  ricochet() { try { osc(3200 + Math.random() * 800, 1400, 0.1, 0.16, 'triangle', { rev: 0.5 }); nz(0.03, 9000, 4000, 0.18, { type: 'highpass' }); osc(5200, 2600, 0.06, 0.08, 'sine', { at: 0.03 }); } catch (e) {} },
  rifle(v = 1) { try { nz(0.012, 8000, 3000, 0.55 * v, { type: 'highpass' }); nz(0.22, 3200, 400, 0.45 * v, { rev: 0.7 }); osc(190, 60, 0.14, 0.5 * v, 'square', { lp: 1200 }); } catch (e) {} },
  flap(v = 1) { try { nz(0.18, 500, 120, 0.14 * v, { type: 'bandpass', q: 1.2, rev: 0.4 }); osc(70, 45, 0.16, 0.1 * v, 'sine'); } catch (e) {} },
  hiss(v = 1) { try { nz(0.45, 6500, 3500, 0.2 * v, { type: 'highpass', rev: 0.3 }); osc(340, 240, 0.4, 0.06 * v, 'sawtooth', { vib: 30, vibd: 40, lp: 1600 }); } catch (e) {} },
  growl(v = 1) { try { vocal(95, 70, 0.7, 0.3 * v, O, { rough: 34, dist: 2.5, breath: 500 }); } catch (e) {} },
  heartbeat(v = 1) { try { osc(62, 38, 0.18, 0.55 * v, 'sine'); osc(55, 34, 0.2, 0.4 * v, 'sine', { at: 0.17 }); nz(0.12, 300, 70, 0.1 * v, { type: 'lowpass' }); } catch (e) {} },
  drip(v = 1) { try { const f = 1400 + Math.random() * 900; osc(f, f * 0.45, 0.09, 0.1 * v, 'sine', { rev: 0.7 }); osc(f * 1.5, f * 0.7, 0.06, 0.04 * v, 'sine', { at: 0.01, rev: 0.7 }); } catch (e) {} },
  squelch(v = 1) { try { nz(0.22, 1300, 260, 0.2 * v, { type: 'bandpass', q: 5, rev: 0.3 }); osc(160, 70, 0.2, 0.16 * v, 'sawtooth', { vib: 22, vibd: 60, lp: 600 }); } catch (e) {} },
  creak(v = 1) { try { osc(180 + Math.random() * 80, 90, 0.9, 0.09 * v, 'sawtooth', { vib: 14, vibd: 40, lp: 700, rev: 0.6 }); nz(0.8, 900, 300, 0.05 * v, { type: 'bandpass', q: 8, rev: 0.6 }); } catch (e) {} },
  lift(d = 3) { try { osc(48, 96, d, 0.3, 'sawtooth', { lp: 420 }); osc(72, 144, d, 0.14, 'square', { lp: 600, vib: 11, vibd: 6 }); nz(d, 260, 900, 0.16, { type: 'bandpass', q: 0.7 }); for (let i = 0; i < d * 2; i++) osc(150, 70, 0.07, 0.22, 'square', { at: i * 0.5, lp: 900 }); } catch (e) {} },
  ding() { try { osc(1318, 1318, 0.7, 0.3, 'sine', { rev: 0.5 }); osc(1760, 1760, 0.9, 0.2, 'sine', { at: 0.16, rev: 0.5 }); } catch (e) {} },
  steam(v = 1) { try { nz(1.7, 8200, 2800, 0.24 * v, { type: 'highpass', rev: 0.25 }); nz(1.3, 2600, 900, 0.12 * v, { type: 'bandpass', q: 0.8 }); osc(120, 60, 0.18, 0.12 * v, 'square', { lp: 700 }); } catch (e) {} },
  vent(v = 1) { try { nz(1.1, 3200, 700, 0.1 * v, { type: 'bandpass', q: 1.4, rev: 0.5 }); osc(55, 50, 1.1, 0.05 * v, 'sine'); } catch (e) {} },
  spark(v = 1) { try { nz(0.12, 8000, 2500, 0.18 * v, { type: 'highpass', rev: 0.3 }); osc(2400, 600, 0.08, 0.06 * v, 'square', { lp: 3000 }); } catch (e) {} },
  whisper(v = 1) { try { nz(0.9, 4200, 2600, 0.06 * v, { type: 'bandpass', q: 6, rev: 0.9 }); nz(0.7, 3000, 1800, 0.05 * v, { type: 'bandpass', q: 7, at: 0.2, rev: 0.9 }); } catch (e) {} },
  kill() { try { nz(0.09, 2400, 400, 0.14, { type: 'bandpass', q: 2 }); osc(520, 260, 0.1, 0.07, 'triangle', { rev: 0.3 }); } catch (e) {} },
  medkit() { try { osc(523, 523, 0.12, 0.16, 'triangle', { rev: 0.5 }); osc(659, 659, 0.12, 0.16, 'triangle', { at: 0.1, rev: 0.5 }); osc(784, 784, 0.25, 0.18, 'triangle', { at: 0.2, rev: 0.6 }); } catch (e) {} },
  ammo() { try { nz(0.04, 4200, 1800, 0.25, { type: 'bandpass', q: 3 }); osc(300, 200, 0.05, 0.16, 'square', { lp: 1100 }); nz(0.05, 3600, 1500, 0.22, { type: 'bandpass', q: 3, at: 0.06 }); } catch (e) {} },
  click(v = 1) { try { nz(0.015, 6000, 3000, 0.2 * v, { type: 'bandpass', q: 3 }); osc(900, 600, 0.03, 0.08 * v, 'square', { lp: 2000 }); } catch (e) {} },
  sting(kind = 'start') { try {
    if (kind === 'start') { osc(110, 110, 1.6, 0.18, 'sawtooth', { lp: 500, rev: 0.8 }); osc(165, 165, 1.6, 0.12, 'sawtooth', { lp: 600, rev: 0.8, at: 0.05 }); nz(1.4, 400, 90, 0.12, { rev: 0.8 }); }
    else if (kind === 'win') { [0, 0.16, 0.32, 0.5].forEach((t, i) => osc([392, 494, 587, 784][i], [392, 494, 587, 784][i], 0.5, 0.2, 'triangle', { at: t, rev: 0.7 })); osc(98, 98, 1.2, 0.2, 'sine', { at: 0.5 }); }
    else { osc(196, 70, 1.8, 0.3, 'sawtooth', { dist: 2, lp: 700, rev: 0.9 }); osc(185, 66, 1.8, 0.2, 'sawtooth', { dist: 2, lp: 700, rev: 0.9, at: 0.03 }); nz(1.6, 900, 80, 0.2, { rev: 0.9 }); }
  } catch (e) {} },
  groan(dying, v = 1) { try { vocal(dying ? 170 : 120, dying ? 55 : 80, dying ? 1.0 : 0.6, 0.4 * v, O, { rough: 26, dist: 3, breath: 700 }); } catch (e) {} },
  roar(big, p = 1) { try {
    const voc = (a, b, d, g, f, o) => vocal(a * p, b * p, d, g, f, o);
    const L = big ? 3.2 : 2.0, k = big ? 1 : 0.75, W = [[420, 800, 6, 1], [900, 1100, 7, 0.7], [2400, 1900, 9, 0.25]], OO = [[800, 380, 6, 1], [1100, 700, 7, 0.6], [2400, 2200, 9, 0.2]];
    nz(0.03, 6000, 1500, 0.7, { type: 'highpass' });
    voc(70, 120, L * 0.28, 1.0 * k, W, { rough: 22, dist: 6, vib: 5, hold: 0.9, atk: 0.06, breath: 900, rev: 0.9 });                   // "WA" : rises with the mouth opening
    voc(120, 56, L * 0.75, 1.0 * k, OO, { rough: 16, dist: 7, vib: 4.5, hold: 0.5, atk: 0.05, at: L * 0.26, breath: 700, rev: 1.0 });   // "OOO" : long fall
    voc(60, 40, L, 0.8 * k, [[200, 160, 4, 1]], { rough: 10, dist: 4, vib: 3, hold: 0.6, rev: 0.8 });                                   // chest
    osc(44, 26, L, 0.9 * k, 'sine', { atk: 0.15, rev: 0.5 });                                                                            // earth-shaking sub
    osc(88, 40, L * 0.9, 0.35 * k, 'sawtooth', { dist: 3, lp: 260, atk: 0.1 });
    nz(L, 1800, 120, 0.7 * k, { rev: 1.0, atk: 0.1 });
    if (big) { for (let i = 0; i < 6; i++) nz(0.35, 900, 80, 0.5, { at: 0.4 + i * 0.4, atk: 0.02, rev: 0.7 }); voc(520, 130, 1.4, 0.22, [[900, 1500, 8, 1], [2300, 2000, 9, 0.4]], { rough: 50, dist: 4, at: 0.5, rev: 0.7 }); }
  } catch (e) {} },
};

/* --------------------------------------------------------------- music */
const THEMES = {
  derelict: { root: 40, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 92, riff: [0, 0, 1, 0, 0, 3, 0, 1, 0, 0, 5, 0, 1, 0, 3, 1], pad: [0, 5, 3, 1], lead: 0.2 },
  wasteland: { root: 38, scale: [0, 2, 3, 5, 7, 8, 10], bpm: 104, riff: [0, 0, 0, 2, 0, 0, 3, 0, 0, 0, 5, 0, 2, 0, 3, 0], pad: [0, 3, 5, 4], lead: 0.35 },
  hive: { root: 36, scale: [0, 1, 4, 5, 7, 8, 11], bpm: 84, riff: [0, 1, 0, 0, 1, 0, 4, 0, 0, 1, 0, 5, 0, 0, 1, 0], pad: [0, 1, 4, 5], lead: 0.15 },
  boss: { root: 38, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 128, riff: [0, 0, 0, 1, 0, 0, 3, 0, 0, 0, 1, 0, 5, 0, 3, 1], pad: [0, 1, 0, 5], lead: 0.4 },
};
Object.assign(THEMES, {
  /* more tracks.  wave = riff waveform, drums = std | four | heart | break | soft | none */
  cryo: { root: 45, scale: [0, 2, 4, 6, 7, 9, 11], bpm: 68, riff: [0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 2, 0, 0, 0, 5, 0], pad: [0, 4, 2, 5], lead: 0.55, wave: 'triangle', drums: 'soft' },
  machine: { root: 36, scale: [0, 3, 5, 7, 10], bpm: 118, riff: [0, 0, 2, 0, 0, 2, 0, 3, 0, 0, 2, 0, 4, 0, 2, 0], pad: [0, 2, 1, 3], lead: 0.2, wave: 'square', drums: 'four' },
  infested: { root: 33, scale: [0, 1, 3, 6, 7, 8, 10], bpm: 62, riff: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 3, 0, 0, 1, 0], pad: [0, 1, 5, 0], lead: 0.1, wave: 'sawtooth', drums: 'heart', lp: 0.6 },
  swamp: { root: 35, scale: [0, 2, 3, 5, 6, 8, 9, 11], bpm: 74, riff: [0, 0, 0, 3, 0, 0, 5, 0, 0, 0, 2, 0, 0, 4, 0, 0], pad: [0, 3, 1, 4], lead: 0.3, wave: 'triangle', drums: 'heart', lp: 0.8 },
  boss2: { root: 41, scale: [0, 1, 4, 5, 7, 8, 10], bpm: 140, riff: [0, 0, 1, 0, 0, 1, 0, 3, 0, 0, 1, 0, 4, 0, 3, 1], pad: [0, 1, 0, 4], lead: 0.45, wave: 'sawtooth', drums: 'four' },
  boss3: { root: 34, scale: [0, 2, 3, 5, 7, 8, 11], bpm: 124, riff: [0, 0, 3, 0, 2, 0, 3, 0, 0, 0, 5, 0, 4, 0, 2, 0], pad: [0, 5, 3, 4], lead: 0.4, wave: 'sawtooth', drums: 'break' },
  midfight: { root: 38, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 108, riff: [0, 0, 1, 0, 0, 3, 0, 0, 0, 1, 0, 0, 5, 0, 3, 0], pad: [0, 3, 1, 5], lead: 0.3, wave: 'sawtooth', drums: 'break' },
});
const mt = { on: false, theme: 'derelict', inten: 0.3, step: 0, next: 0, timer: 0, drone: null };
const mf = (root, sc, deg, oct = 0) => 440 * Math.pow(2, (root + sc[((deg % sc.length) + sc.length) % sc.length] + 12 * (oct + Math.floor(deg / sc.length)) - 69) / 12);
function mNote(f, t, dur, gain, type, lp, dest) { const c = AC, x = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); x.type = type; x.frequency.value = f; fl.type = 'lowpass'; fl.frequency.setValueAtTime(lp, t); fl.frequency.exponentialRampToValueAtTime(Math.max(80, lp * 0.3), t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); x.connect(fl).connect(g).connect(dest || musicBus); x.start(t); x.stop(t + dur + 0.05); }
function mDrum(kind, t, g) {
  const c = AC;
  if (kind === 'k') { const x = c.createOscillator(), e = c.createGain(); x.frequency.setValueAtTime(140, t); x.frequency.exponentialRampToValueAtTime(40, t + 0.16); e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); x.connect(e).connect(musicBus); x.start(t); x.stop(t + 0.3); }
  else { const n = Math.floor(c.sampleRate * (kind === 's' ? 0.18 : 0.05)), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(); s.buffer = b; f.type = kind === 's' ? 'bandpass' : 'highpass'; f.frequency.value = kind === 's' ? 1800 : 7000; e.gain.value = g; s.connect(f).connect(e).connect(musicBus); s.start(t); }
}
function tick() {
  if (!mt.on || !AC) return; const th = THEMES[mt.theme], sp = 60 / th.bpm / 4;
  while (mt.next < AC.currentTime + 0.25) {
    const s = mt.step, t = mt.next, i = mt.inten, rv = th.riff[s % 16], bar = Math.floor(s / 16) % th.pad.length;
    if (s % 16 === 0) { const pf = mf(th.root + 12, th.scale, th.pad[bar]); for (const m of [1, 1.5, 2.003]) mNote(pf * m, t, sp * 16, 0.05 + i * 0.03, 'sawtooth', 700 + i * 900, musicBus); }
    const rg = th.riff[s % 16];
    if (i > 0.15 || s % 4 === 0) { if (s % 2 === 0 || i > 0.5) mNote(mf(th.root, th.scale, rg + (th.pad[bar] > 0 ? 0 : 0)), t, sp * (th.drums === 'soft' ? 3.2 : 1.7), 0.16 + i * 0.12, th.wave || 'sawtooth', (500 + i * 1200) * (th.lp || 1)); }
    const dm = th.drums || 'std';
    if (dm === 'none') {}
    else if (dm === 'four') { if (s % 4 === 0) mDrum('k', t, 0.45 + i * 0.3); if (s % 8 === 4) mDrum('s', t, 0.25 + i * 0.15); if (s % 2 === 1 && i > 0.3) mDrum('h', t, 0.07); }
    else if (dm === 'heart') { if (s % 16 === 0 || s % 16 === 2) mDrum('k', t, 0.45 + i * 0.25); if (i > 0.6 && s % 8 === 6) mDrum('h', t, 0.06); }
    else if (dm === 'break') { if ([0, 6, 10].includes(s % 16)) mDrum('k', t, 0.5 + i * 0.3); if (s % 16 === 4 || s % 16 === 12) mDrum('s', t, 0.3 + i * 0.15); if (s % 2 === 0 && i > 0.4) mDrum('h', t, 0.07); }
    else if (dm === 'soft') { if (s % 16 === 0) mDrum('k', t, 0.22); if (i > 0.5 && s % 8 === 4) mDrum('h', t, 0.05); }
    else if (i > 0.35) { if (s % 8 === 0 || (i > 0.7 && s % 4 === 0)) mDrum('k', t, 0.5 + i * 0.3); if (s % 8 === 4) mDrum('s', t, 0.25 + i * 0.15); if (i > 0.55) mDrum('h', t, 0.08); }
    else if (s % 16 === 0) mDrum('k', t, 0.35);
    if (th.lead && i > 0.5 && s % 4 === 2 && Math.random() < th.lead * i * 1.6) mNote(mf(th.root + 12, th.scale, [4, 5, 6, 7, 9][(Math.random() * 5) | 0]), t, sp * 3, 0.06, 'triangle', 2500);
    mt.next += sp; mt.step++;
  }
}
export const music = {
  start(theme = 'derelict') { try { ac(); this.stop(); mt.theme = THEMES[theme] ? theme : 'derelict'; mt.on = true; mt.step = 0; mt.next = AC.currentTime + 0.1; mt.timer = setInterval(tick, 80); this.drone(true); } catch (e) {} },
  stop() { mt.on = false; clearInterval(mt.timer); this.drone(false); },
  setIntensity(v) { mt.inten += (Math.max(0, Math.min(1, v)) - mt.inten) * 0.5; if (mt.dg) mt.dg.gain.value = 0.05 + mt.inten * 0.05; },
  setTheme(th) { if (THEMES[th] && mt.theme !== th) { mt.theme = th; mt.step = 0; } },
  drone(on) {
    if (!AC) return; if (mt.d) { try { mt.d.forEach(o => o.stop()); } catch (e) {} mt.d = null; } if (!on) return;
    const th = THEMES[mt.theme], f = mf(th.root - 12, th.scale, 0), g = AC.createGain(), fl = AC.createBiquadFilter(); g.gain.value = 0.08; fl.type = 'lowpass'; fl.frequency.value = 220; mt.dg = g;
    const os = [f, f * 1.004, f * 1.5].map((q, i) => { const o = AC.createOscillator(); o.type = i === 2 ? 'sine' : 'sawtooth'; o.frequency.value = q; o.connect(fl); o.start(); return o; });
    const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = 0.11; lg.gain.value = 120; l.connect(lg).connect(fl.frequency); l.start(); os.push(l);
    fl.connect(g).connect(musicBus); mt.d = os;
  },
};

/* ---- stage-clear celebration (shared by the 3D and 2D pages): confetti, flash, rays, stamped rank, counting score, fanfare. */
export function clearFx(rank) {
  try {
    const end = document.getElementById('end'); if (!end) return;
    if (!document.getElementById('clearfx-css')) {
      const st = document.createElement('style'); st.id = 'clearfx-css'; st.textContent = `
        #end.win:before{content:"";position:absolute;left:50%;top:50%;width:260vmax;height:260vmax;margin:-130vmax 0 0 -130vmax;pointer-events:none;opacity:.22;
          background:repeating-conic-gradient(from 0deg,#ffcc66 0 6deg,transparent 6deg 24deg);animation:cfxSpin 30s linear infinite;-webkit-mask:radial-gradient(circle,#000 0,transparent 55%);mask:radial-gradient(circle,#000 0,transparent 55%)}
        #end.win .card{position:relative;animation:cfxPop .7s cubic-bezier(.2,1.6,.4,1) both;box-shadow:0 0 60px rgba(255,170,60,.35),0 0 0 1px rgba(255,200,120,.4)}
        #end.win #endTitle{font-size:34px;background:linear-gradient(90deg,#ff7a3a,#ffe08a,#ff7a3a);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
          animation:cfxTitle .9s ease-out both,cfxShine 2.2s linear .9s infinite;text-shadow:none;filter:drop-shadow(0 0 14px rgba(255,150,50,.6))}
        #end.win .rank{display:inline-block;animation:cfxStamp .4s cubic-bezier(.2,1.8,.4,1) 2s both;text-shadow:0 0 26px currentColor}
        .cfx-flash{position:fixed;inset:0;background:#fff;z-index:10000;pointer-events:none;animation:cfxFlash .9s ease-out forwards}
        @keyframes cfxSpin{to{transform:rotate(360deg)}}
        @keyframes cfxPop{0%{transform:scale(.4);opacity:0}100%{transform:scale(1);opacity:1}}
        @keyframes cfxTitle{0%{letter-spacing:.9em;opacity:0}100%{letter-spacing:.2em;opacity:1}}
        @keyframes cfxShine{to{background-position:-200% 0}}
        @keyframes cfxStamp{0%{transform:scale(3.2) rotate(-14deg);opacity:0}100%{transform:scale(1) rotate(0);opacity:1}}
        @keyframes cfxShake{0%,100%{transform:translate(0,0)}15%{transform:translate(-10px,6px)}30%{transform:translate(9px,-7px)}45%{transform:translate(-7px,-5px)}60%{transform:translate(6px,5px)}80%{transform:translate(-3px,2px)}}
        #end.win.slam .card{animation:cfxShake .5s ease-out}
        .cfx-flash.s{animation-duration:.5s;opacity:.6}
        @keyframes cfxFlash{0%{opacity:.85}100%{opacity:0}}`;
      document.head.appendChild(st);
    }
    end.classList.add('win');
    const fl = document.createElement('div'); fl.className = 'cfx-flash'; document.body.appendChild(fl); setTimeout(() => fl.remove(), 1000);
    // score counts up with rising ticks, then lands with a DOOM (flash, shake, boom)
    const b = end.querySelector('#endMsg b');
    if (b) { const to = +b.textContent || 0, t0 = performance.now(), S0 = 600, S1 = 2000; let lastTick = -1, done = false;
      const tick = (n) => { const k = Math.min(1, Math.max(0, (n - t0 - S0) / (S1 - S0))), e = k * (2 - k); b.textContent = String(Math.round(to * e));
        const step = Math.floor(k * 28); if (k > 0 && k < 1 && step !== lastTick) { lastTick = step; const A = ac(); if (A && !muted) { const o = A.createOscillator(), gn = A.createGain(), t = A.currentTime; o.type = 'square'; o.frequency.value = 500 + k * 1100; gn.gain.setValueAtTime(0.07, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.06); o.connect(gn); gn.connect(master || A.destination); o.start(t); o.stop(t + 0.07); } }
        if (k < 1) requestAnimationFrame(tick); else if (!done) { done = true; b.textContent = String(to); try { sfx.boom(1.6); sfx.thud(); } catch (e2) {} end.classList.add('slam'); const f2 = document.createElement('div'); f2.className = 'cfx-flash s'; document.body.appendChild(f2); setTimeout(() => { f2.remove(); end.classList.remove('slam'); }, 700); } };
      b.textContent = '0'; requestAnimationFrame(tick); }
    // confetti
    const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:9999;pointer-events:none'; document.body.appendChild(cv);
    const W = cv.width = innerWidth, H = cv.height = innerHeight, g = cv.getContext('2d'), P = [], COL = ['#ff5a3a', '#ffb23a', '#ffe08a', '#7fcf8a', '#5ac8ff', '#ff7ad9', '#ffffff'];
    const burst = (x, y, n, vx0, vy0, spread) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = Math.random() * spread; P.push({ x, y, vx: vx0 + Math.cos(a) * s, vy: vy0 + Math.sin(a) * s, w: 6 + Math.random() * 8, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .5, c: COL[(Math.random() * COL.length) | 0], life: 0 }); } };
    const rain = () => { for (let i = 0; i < 40; i++) P.push({ x: Math.random() * W, y: -20 - Math.random() * 120, vx: (Math.random() - .5) * 3, vy: 2 + Math.random() * 3, w: 6 + Math.random() * 7, h: 4 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: COL[(Math.random() * COL.length) | 0], life: 0 }); };
    burst(W * .1, H + 10, 110, 9, -26, 9); burst(W * .9, H + 10, 110, -9, -26, 9); burst(W * .5, H * .4, 90, 0, -4, 14);
    const timers = [setTimeout(() => { burst(W * .25, H + 10, 70, 6, -24, 8); burst(W * .75, H + 10, 70, -6, -24, 8); }, 700), setTimeout(rain, 1300), setTimeout(rain, 2100), setTimeout(rain, 2900)];
    let last = performance.now(); const loop = (n) => { const dt = Math.min(2, (n - last) / 16.7); last = n; g.clearRect(0, 0, W, H);
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.vy += .35 * dt; p.vx *= .995; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life += dt; if (p.y > H + 40) { P.splice(i, 1); continue; }
        g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, Math.cos(p.r * 2)); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore(); }
      if (end.classList.contains('show') && (P.length || n - t0c < 3500)) requestAnimationFrame(loop); else { cv.remove(); timers.forEach(clearTimeout); } };
    const t0c = performance.now(); requestAnimationFrame(loop);
    // fanfare on top of the sting
    const A = ac(); if (A && !muted) { [[0, 523], [0.12, 659], [0.24, 784], [0.36, 1047], [0.62, 784], [0.74, 1047], [0.9, 1319]].forEach(([t, f]) => { const o = A.createOscillator(), gn = A.createGain(); o.type = 'square'; o.frequency.value = f; const t1 = A.currentTime + 0.1 + t; gn.gain.setValueAtTime(0.0001, t1); gn.gain.exponentialRampToValueAtTime(0.09, t1 + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.35); o.connect(gn); gn.connect(master || A.destination); o.start(t1); o.stop(t1 + 0.4); }); }
    const off = () => { if (!end.classList.contains('show')) { end.classList.remove('win'); clearInterval(iv); } }; const iv = setInterval(off, 500);
  } catch (e) {}
}

/* ---- ending theme (end roll): an original piece, played live. D minor at first, opening into F major.
   Form: intro, A, A with strings, B (lift), C (quiet), B; then round again from A. */
const CH = { Dm: [50, 57, 62, 65], Bb: [46, 53, 58, 62], F: [53, 60, 65, 69], C: [48, 55, 60, 64], Gm: [43, 50, 55, 58], A: [45, 52, 57, 61] };
const TUNE_A = [[[0, 69, 1.5], [1.5, 74, .5], [2, 76, 2]], [[0, 77, 1.5], [1.5, 76, .5], [2, 74, 2]], [[0, 72, 1], [1, 69, 1], [2, 72, 2]], [[0, 76, 3], [3, 74, 1]],
  [[0, 69, 1.5], [1.5, 74, .5], [2, 77, 2]], [[0, 82, 1.5], [1.5, 81, .5], [2, 77, 2]], [[0, 79, 1], [1, 77, 1], [2, 74, 2]], [[0, 73, 4]]];
const TUNE_B = [[[0, 81, 2], [2, 79, 1], [3, 77, 1]], [[0, 79, 2.5], [2.5, 76, .5], [3, 72, 1]], [[0, 77, 2], [2, 76, 1], [3, 74, 1]], [[0, 74, 1.5], [1.5, 77, .5], [2, 82, 2]],
  [[0, 84, 2], [2, 81, 1], [3, 77, 1]], [[0, 79, 2], [2, 76, 2]], [[0, 77, 1], [1, 79, 1], [2, 81, 1], [3, 82, 1]], [[0, 84, 4]]];
const TUNE_C = [[[0, 74, 4]], [[2, 69, 2]], [[0, 70, 3], [3, 72, 1]], [[0, 69, 4]], [[0, 74, 2], [2, 79, 2]], [[0, 77, 4]], [[0, 76, 4]], [[0, 73, 4]]];
const PARTS = (() => {
  const sec = (chords, tune, o) => chords.split(' ').map((c, i) => Object.assign({ c, m: tune && tune[i] }, o));
  const A = 'Dm Bb F C Dm Bb Gm A', B = 'F C Dm Bb F C Bb C';
  return [...sec('Dm Bb F C', null, { pad: .6 }), ...sec(A, TUNE_A, { pad: .8, bass: 1 }), ...sec(A, TUNE_A, { pad: 1, bass: 1, str: 1 }),
    ...sec(B, TUNE_B, { pad: 1, bass: 1, str: 1, drum: 1 }), ...sec('Gm Dm Bb F Gm Dm A A', TUNE_C, { pad: .7 }), ...sec(B, TUNE_B, { pad: 1.1, bass: 1, str: 1, drum: 1 })];
})();
const hz = n => 440 * Math.pow(2, (n - 69) / 12);
let end = null;
function voice(bus, type, f, t, dur, gain, o = {}) {
  const x = AC.createOscillator(), g = AC.createGain(), a = o.a || .008; x.type = type; x.frequency.value = f; if (o.det) x.detune.value = o.det;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + a);
  if (o.hold) { g.gain.setValueAtTime(gain, t + Math.max(a, dur - .1)); g.gain.linearRampToValueAtTime(0.0001, t + dur + (o.rel || .6)); }
  else g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let n = x; if (o.lp) { const fl = AC.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = o.lp; x.connect(fl); n = fl; }
  n.connect(g); g.connect(bus.dry); g.connect(bus.wet); x.start(t); x.stop(t + dur + (o.rel || .6) + .05);
}
function endBar(bus, p, t, beat) {
  const n = CH[p.c], bar = beat * 4;
  for (const [i, m] of n.slice(1).entries()) for (const det of [-7, 7]) voice(bus, 'sawtooth', hz(m), t, bar, .016 * p.pad, { a: 1.1, hold: true, rel: 1.2, det, lp: 900 + i * 250 });
  const arp = [n[0] + 12, n[1] + 12, n[2] + 12, n[3] + 12, n[2] + 12, n[1] + 12, n[2] + 12, n[1] + 12];   // broken chord, soft keys
  arp.forEach((m, i) => { voice(bus, 'triangle', hz(m), t + i * beat / 2, 1.5, i % 4 ? .045 : .062); voice(bus, 'sine', hz(m + 12), t + i * beat / 2, .7, .012); });
  if (p.bass) { voice(bus, 'sine', hz(n[0] - 12), t, bar, .17, { a: .06, hold: true, rel: .3 }); voice(bus, 'triangle', hz(n[0]), t, bar, .035, { a: .2, hold: true, rel: .3, lp: 500 }); }
  for (const [b, m, len] of p.m || []) {
    const at = t + b * beat, d = len * beat;
    voice(bus, 'sine', hz(m), at, d + 1.2, .15); voice(bus, 'triangle', hz(m), at, d * .8 + .5, .055); voice(bus, 'sine', hz(m + 12), at, .8, .022);
    if (p.str) for (const det of [-9, 9]) voice(bus, 'sawtooth', hz(m - 12), at, d, .026, { a: .22, hold: true, rel: .35, det, lp: 2200 });
  }
  if (p.drum) for (const b of [0, 2, 3.5]) { const x = AC.createOscillator(), g = AC.createGain(), at = t + b * beat; x.frequency.setValueAtTime(95, at); x.frequency.exponentialRampToValueAtTime(42, at + .3); g.gain.setValueAtTime(b === 3.5 ? .14 : .32, at); g.gain.exponentialRampToValueAtTime(0.0001, at + .7); x.connect(g); g.connect(bus.dry); g.connect(bus.wet); x.start(at); x.stop(at + .75); }
}
export const ending = {
  start() {
    try {
      ac(); this.stop(); music.stop();
      const dry = AC.createGain(), wet = AC.createGain(); dry.gain.value = 0.9; wet.gain.value = 0.75; dry.connect(master); wet.connect(sendRev);
      const bus = { dry, wet }, beat = 60 / 66; let i = 0, next = AC.currentTime + 0.15;
      // a long look-ahead, so a throttled background tab does not leave holes
      const step = () => { while (next < AC.currentTime + 1.6) { endBar(bus, PARTS[i], next, beat); next += beat * 4; if (++i >= PARTS.length) i = 4; } };
      step(); end = { bus, timer: setInterval(step, 200) };
    } catch (e) {}
  },
  stop() {
    if (!end) return; clearInterval(end.timer); const { dry, wet } = end.bus; end = null;
    for (const g of [dry, wet]) { g.gain.setTargetAtTime(0, AC.currentTime, 0.15); setTimeout(() => g.disconnect(), 1500); }
  },
  pause(on) { if (AC) on ? AC.suspend() : AC.resume(); },
};
