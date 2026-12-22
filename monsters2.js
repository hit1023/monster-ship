/* muse sheets, batches 3 to 5: the last nineteen. fps.js hands in its own helpers and gets the kinds back.
   Every model faces +Z. Wet, lopsided, rough; limbs are single tapered curves so that no joint shows. */
export function makeBeasts(E) {
  const { THREE, V3, mesh, sphere, lump, taper, thorn, warts, hash, hideM, oddM, fwd, lerp, sfx, hurt, spark, shake, shoot, slow, player, scene } = E;
  const { fangM, clawM, slimeM, throatM, pitM, eyeM, gumM } = E.mats;
  const P = Math.PI, ball = (p, r, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const s = sphere(r, m, 12, 9); s.position.set(x, y, z); s.scale.set(sx, sy, sz); p.add(s); return s; };
  const grp = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
  const drip = (p, x, y, z, len, r = 0.008, m = slimeM) => p.add(taper([V3(x, y, z), V3(x + 0.008, y - len * 0.55, z), V3(x, y - len, z)], r, r * 0.3, m, 8, 5, 0.5));
  const frame = () => { const g = new THREE.Group(), body = grp(g); return { g, body }; };
  const near = (o, c, range, dmg, fx = 0.3) => { if (c.dist < range && c.los) { hurt(dmg, o.pos.x, o.pos.z); shake(fx); } };
  const bite = (o, c, reach, dur, hitAt, dmg, cd, snd) => {   // the common wind-up and strike; returns true while it is under way
    if (o.st === 'atk') { o.t -= c.dt; if (o.t < dur * (1 - hitAt) && !o.struck) { o.struck = true; near(o, c, reach + 0.35, dmg); sfx.cry(snd || 'snap'); } if (o.t <= 0) { o.st = 'walk'; o.cd = cd; } return true; }
    if (c.los && c.dist < reach && o.cd <= 0) { o.st = 'atk'; o.t = dur; o.struck = false; return true; }
    return false;
  };
  const prog = (o, dur) => o.st === 'atk' ? 1 - o.t / dur : 0;
  const walk = (c, speed, stop = 1.3, weave = 0) => { if (c.dist > stop) { c.vx = (c.tx - c.tz * weave) * speed; c.vz = (c.tz + c.tx * weave) * speed; } };

  /* ---------------- derelict ---------------- */
  const lashM = hideM(0x231a0e, 0x52461e, { scale: 15, width: 0.05 }), lashSacM = oddM(0x7a8a20, { roughness: 0.05, transparent: true, opacity: 0.75, emissive: 0x2c3406 });
  function buildLasher() {
    const { g, body } = frame();
    lump(body, 0.27, 0.22, 0.5, lashM, 0, 0.42, -0.05, 0.22); lump(body, 0.2, 0.18, 0.22, lashM, 0, 0.46, 0.38, 0.2);
    const head = grp(body, 0, 0.4, 0.62); lump(head, 0.16, 0.11, 0.2, lashM, 0, 0, 0.02, 0.2);
    const jaw = grp(head, 0, -0.06, 0); lump(jaw, 0.12, 0.04, 0.17, gumM, 0, -0.02, 0.06, 0.2);
    for (let i = 0; i < 9; i++) { const x = (i - 4) * 0.026; thorn(head, V3(x, -0.04, 0.17 - x * x * 3), V3(0, -1, 0.2), 0.05 + hash(i) * 0.05, 0.009, fangM); thorn(jaw, V3(x * 0.85, 0, 0.16 - x * x * 3), V3(0, 1, 0.2), 0.04 + hash(i * 3) * 0.04, 0.008, fangM); }
    for (const [x, y] of [[-0.11, 0.05], [0.12, 0.03], [0.06, 0.09]]) ball(head, 0.026, pitM, x, y, 0.13);
    for (let i = 0; i < 16; i++) { const z = 0.5 - i * 0.068; thorn(body, V3((hash(i) - 0.5) * 0.14, 0.6 - Math.abs(i - 6) * 0.012, z), V3((hash(i * 5) - 0.5) * 1.4, 1, -0.5), 0.08 + hash(i * 3) * 0.12, 0.028, lashM); }
    warts(body, 44, 0, 0.42, -0.05, 0.27, 0.22, 0.5, 0.014, 0.045, lashM, 41, d => d.y > -0.2);
    const sacs = [ball(body, 0.1, lashSacM, 0.21, 0.42, -0.02, 0.8, 1, 1.3), ball(body, 0.07, lashSacM, -0.22, 0.38, 0.18)];
    const legs = [];
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const l = grp(body, s * 0.2, 0.38, 0.28 - i * 0.28); legs.push({ l, s, i }); const L = 1 + hash(i * 7 + s) * 0.3; l.add(taper([V3(0, 0, 0), V3(s * 0.22 * L, 0.12, 0), V3(s * 0.33 * L, -0.18, 0.06), V3(s * 0.34 * L, -0.38, 0.12)], 0.07, 0.008, lashM, 16, 6, 0.3)); thorn(l, V3(s * 0.34 * L, -0.37, 0.12), V3(s * 0.2, -0.3, 1), 0.08, 0.014, clawM); }
    // the spine runs on past the hips as a whip, in four linked pieces so that it can crack forward
    const whip = []; let p = grp(body, 0, 0.46, -0.5);
    for (let k = 0; k < 4; k++) { const w = k ? grp(p, 0, 0, -0.34) : p, r = 0.075 - k * 0.017; w.add(taper([V3(0, 0, 0), V3(0.015, 0.02, -0.18), V3(0, 0, -0.36)], r, r - 0.018, lashM, 10, 7, 0.35));
      for (let i = 0; i < 4; i++) thorn(w, V3(0, r * 0.7, -0.05 - i * 0.085), V3((i % 2 - 0.5), 1, -0.6), 0.05 - k * 0.006, 0.013, clawM); whip.push(w); p = w; }
    thorn(p, V3(0, 0, -0.34), V3(0, 0.3, -1), 0.16, 0.022, clawM);
    for (let i = 0; i < 6; i++) drip(body, (hash(i) - 0.5) * 0.4, 0.26, 0.4 - i * 0.16, 0.08 + hash(i * 3) * 0.14, 0.006);
    return { g, body, head, jaw, legs, whip, sacs };
  }

  const dripM = hideM(0x24140e, 0x4e3a1e, { scale: 10, width: 0.055 }), acidM = oddM(0x9a9a18, { roughness: 0.05, emissive: 0x565602, emissiveIntensity: 1 }), poolM = oddM(0x78800e, { roughness: 0.05, transparent: true, opacity: 0.66, emissive: 0x3a4002, depthWrite: false });
  function buildDripper() {
    const { g, body } = frame(), sac = grp(body, 0, 0, 0);
    lump(sac, 0.46, 0.34, 0.4, dripM, 0, -0.34, 0, 0.3); lump(sac, 0.3, 0.3, 0.28, dripM, 0.08, -0.62, 0.05, 0.3); lump(sac, 0.5, 0.14, 0.48, dripM, 0, -0.1, 0, 0.35);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, q = 0.5 + hash(i) * 0.3; body.add(taper([V3(Math.cos(a) * 0.3, -0.15, Math.sin(a) * 0.3), V3(Math.cos(a) * q * 0.8, -0.06, Math.sin(a) * q * 0.8), V3(Math.cos(a) * q, 0, Math.sin(a) * q)], 0.09, 0.008, dripM, 10, 6, 0.35)); }
    const sacs = [ball(sac, 0.15, lashSacM, 0.27, -0.4, 0.24), ball(sac, 0.11, lashSacM, -0.3, -0.52, 0.16), ball(sac, 0.09, lashSacM, -0.05, -0.33, -0.36)];
    warts(sac, 70, 0, -0.4, 0, 0.46, 0.36, 0.4, 0.014, 0.06, dripM, 57);
    for (let i = 0; i < 9; i++) drip(sac, (hash(i) - 0.5) * 0.6, -0.66 - hash(i * 3) * 0.14, (hash(i * 5) - 0.5) * 0.5, 0.14 + hash(i * 7) * 0.4, 0.012, i % 2 ? acidM : slimeM);
    const drop = ball(body, 0.055, acidM, 0.08, -1, 0.05, 1, 1.5, 1);
    return { g, body, sac, sacs, drop };
  }

  const wireM = oddM(0x141210, { roughness: 0.35, metalness: 0.7 }), childM = hideM(0x14100d, 0x342a22, { scale: 22, rough: 0.3 });
  function buildWire() {
    const { g, body } = frame(), hang = grp(body, 0, 0, 0);
    const trunk = grp(hang, 0, 0.82, 0); trunk.rotation.x = 0.55;
    lump(trunk, 0.14, 0.24, 0.12, childM, 0, 0.14, 0, 0.3); lump(trunk, 0.11, 0.13, 0.1, childM, 0.02, -0.1, 0.01, 0.25);
    for (let i = 0; i < 6; i++) trunk.add(taper([V3(-0.13, 0.3 - i * 0.065, 0), V3(0, 0.3 - i * 0.065, 0.14), V3(0.13, 0.29 - i * 0.065, 0)], 0.011, 0.011, childM, 10, 5, 0.4));
    const head = grp(trunk, 0.03, 0.46, 0.06); lump(head, 0.15, 0.16, 0.15, childM, 0, 0, 0, 0.22); ball(head, 0.06, throatM, 0.01, -0.05, 0.12, 0.8, 1.3, 0.5); ball(head, 0.022, eyeM, -0.06, 0.03, 0.135); ball(head, 0.012, eyeM, 0.07, 0.015, 0.13);
    for (let i = 0; i < 40; i++) { const a = i * 2.4, q = hash(i) * 0.15; head.add(taper([V3(Math.cos(a) * q * 0.7, 0.13 - q * 0.3, Math.sin(a) * q * 0.7), V3(Math.cos(a) * 0.19, 0.04, Math.sin(a) * 0.17), V3(Math.cos(a + 0.4) * 0.2, -0.16 - hash(i * 3) * 0.25, Math.sin(a) * 0.14 - 0.03)], 0.004, 0.0015, wireM, 8, 3, 0)); }
    const arms = [], legs = [];
    for (const s of [-1, 1]) { const a = grp(trunk, s * 0.13, 0.28, 0); arms.push({ a, s }); const L = s < 0 ? 1.18 : 0.94; a.add(taper([V3(0, 0, 0), V3(s * 0.12, -0.2 * L, 0.08), V3(s * 0.1, -0.44 * L, 0.2), V3(s * 0.13, -0.66 * L, 0.3)], 0.045, 0.012, childM, 18, 6, 0.3));
      for (let f = 0; f < 4; f++) a.add(taper([V3(s * 0.13, -0.66 * L, 0.3), V3(s * 0.13 + (f - 1.5) * 0.035, -0.74 * L, 0.36), V3(s * 0.13 + (f - 1.5) * 0.05, -0.85 * L - hash(f + s) * 0.05, 0.35)], 0.011, 0.001, clawM, 8, 4, 0));
      const l = grp(hang, s * 0.08, 0.72, 0); legs.push({ l, s }); l.add(taper([V3(0, 0, 0), V3(s * 0.07, -0.18, 0.14), V3(s * 0.08, -0.36, -0.03), V3(s * 0.11, -0.54, 0.02)], 0.06, 0.012, childM, 18, 6, 0.3)); }
    // cables from the ceiling, sunk into the skull, the back and the wrists
    for (let i = 0; i < 9; i++) { const x = (hash(i) - 0.5) * 0.34, z = (hash(i * 3) - 0.5) * 0.3 + 0.1, ex = x * 2.4, ez = z * 1.8, y = 1.0 + hash(i * 5) * 0.55;
      body.add(taper([V3(x, y, z), V3(lerp(x, ex, 0.3) + (hash(i * 7) - 0.5) * 0.25, lerp(y, 3.3, 0.45), lerp(z, ez, 0.3)), V3(ex, 3.3, ez)], 0.011, 0.014, wireM, 18, 5, 0)); ball(body, 0.026, gumM, x, y, z, 1, 0.8, 1); }
    for (let i = 0; i < 6; i++) drip(hang, (hash(i) - 0.5) * 0.3, 0.6 + hash(i * 3) * 0.3, 0.1 + hash(i * 5) * 0.2, 0.15 + hash(i) * 0.25, 0.005);
    return { g, body, hang, trunk, head, arms, legs };
  }

  /* ---------------- wasteland ---------------- */
  const tickShellM = hideM(0x2a1c10, 0x57462a, { scale: 20, rough: 0.4 }), tickBellyM = hideM(0x3c0d0c, 0x70352a, { scale: 7, rough: 0.14, width: 0.06 });
  function buildTick() {
    const { g, body } = frame(), belly = grp(body, 0, 0.55, -0.2);
    lump(belly, 0.46, 0.4, 0.52, tickBellyM, 0, 0, 0, 0.12); lump(body, 0.28, 0.14, 0.24, tickShellM, 0, 0.55, 0.28, 0.15);
    const head = grp(body, 0, 0.42, 0.52); lump(head, 0.13, 0.09, 0.13, tickShellM, 0, 0, 0, 0.2);
    const jaws = [-1, 1].map(s => { const j = grp(head, s * 0.05, -0.03, 0.08); j.add(taper([V3(0, 0, 0), V3(s * 0.04, -0.02, 0.1), V3(-s * 0.01, -0.07, 0.19)], 0.028, 0.002, fangM, 10, 6, 0)); for (let i = 1; i < 4; i++) thorn(j, V3(s * 0.02, -0.01 * i, 0.04 * i), V3(-s, -0.4, 0.3), 0.028, 0.007, fangM); return { j, s }; });
    ball(head, 0.02, pitM, -0.09, 0.04, 0.07); ball(head, 0.02, pitM, 0.09, 0.04, 0.07);
    const legs = [];
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const l = grp(body, s * 0.2, 0.42, 0.34 - i * 0.16); legs.push({ l, s, i }); const sp = (i - 1.5) * 0.2, L = 0.9 + hash(i * 3 + s) * 0.25;
      l.add(taper([V3(0, 0, 0), V3(s * 0.3 * L, 0.17, -sp * 0.4), V3(s * 0.48 * L, -0.16, -sp * 0.9), V3(s * 0.56 * L, -0.41, -sp * 1.1)], 0.045, 0.006, tickShellM, 18, 6, 0.45));
      for (let h = 0; h < 4; h++) thorn(l, V3(s * (0.36 + h * 0.05) * L, 0.07 - h * 0.11, -sp * (0.6 + h * 0.1)), V3(s, 0.5, hash(h) - 0.5), 0.05, 0.006, clawM); }
    warts(belly, 80, 0, 0, 0, 0.45, 0.39, 0.51, 0.012, 0.05, tickShellM, 71, d => hash(d.x * 40) > 0.4);
    warts(belly, 26, 0, 0, 0, 0.46, 0.4, 0.52, 0.02, 0.045, tickBellyM, 93);
    return { g, body, belly, head, jaws, legs };
  }

  const herdM = hideM(0x2e2614, 0x60532e, { scale: 12, width: 0.05 });
  function buildHerd() {
    const { g, body } = frame();
    lump(body, 0.2, 0.2, 0.36, herdM, 0, 0.5, -0.06, 0.2); lump(body, 0.22, 0.2, 0.18, herdM, 0, 0.55, 0.18, 0.22);
    const head = grp(body, 0, 0.46, 0.42);   // no face: a smooth wedge with a few sensing pits
    lump(head, 0.11, 0.12, 0.24, herdM, 0, -0.02, 0.06, 0.07); for (let i = 0; i < 12; i++) ball(head, 0.009 + hash(i) * 0.008, throatM, (hash(i * 3) - 0.5) * 0.17, 0.05 - hash(i * 5) * 0.12, 0.2 + hash(i * 7) * 0.08);
    for (let i = 0; i < 12; i++) thorn(body, V3((hash(i) - 0.5) * 0.16, 0.7 - Math.abs(i - 4) * 0.015, 0.3 - i * 0.065), V3(hash(i * 5) - 0.5, 1, -0.7), 0.07 + hash(i * 3) * 0.1, 0.028, herdM);
    warts(body, 40, 0, 0.52, -0.02, 0.21, 0.2, 0.36, 0.012, 0.04, herdM, 13, d => d.y > -0.3);
    const legs = [];
    for (const f of [1, -1]) for (const s of [-1, 1]) { const l = grp(body, s * 0.16, 0.46, f * 0.24 - 0.04); legs.push({ l, s, f }); l.add(taper([V3(0, 0, 0), V3(s * 0.1, -0.14, f * 0.08), V3(s * 0.11, -0.32, -f * 0.04), V3(s * 0.12, -0.45, f * 0.05)], 0.085, 0.02, herdM, 18, 7, 0.28));
      for (let t = -1; t <= 1; t++) thorn(l, V3(s * 0.12 + t * 0.03, -0.44, f * 0.05), V3(t * 0.3, -0.25, 1), 0.08, 0.012, clawM); }
    body.add(taper([V3(0, 0.52, -0.38), V3(0.05, 0.46, -0.52), V3(-0.03, 0.36, -0.6)], 0.06, 0.01, herdM, 10, 6, 0.4));
    for (let i = 0; i < 5; i++) drip(body, (hash(i) - 0.5) * 0.3, 0.34, 0.3 - i * 0.14, 0.06 + hash(i * 3) * 0.14, 0.005);
    return { g, body, head, legs };
  }

  const rockM = hideM(0x2a271c, 0x57523c, { scale: 7, rough: 0.72, width: 0.03, bump: 1.4 }), mossM = hideM(0x222808, 0x4a5214, { scale: 26, rough: 0.6 }), toothM = oddM(0x8a7a48, { roughness: 0.35, emissive: 0x1a1406 });
  function buildRock() {
    const { g, body } = frame(), top = grp(body, 0, 0.2, -0.36), bot = grp(body, 0, 0, 0);
    lump(top, 0.6, 0.34, 0.54, rockM, 0, 0.2, 0.36, 0.34); lump(top, 0.36, 0.22, 0.34, rockM, -0.18, 0.4, 0.3, 0.4);
    lump(bot, 0.58, 0.15, 0.52, rockM, 0, 0.08, 0, 0.3);
    const maw = ball(body, 0.36, throatM, 0, 0.22, 0.04, 1.25, 0.34, 1.15);
    for (let i = 0; i < 15; i++) { const a = (i - 7) / 7 * 1.25, x = Math.sin(a) * 0.5, z = Math.cos(a) * 0.46, h = 0.07 + hash(i) * 0.1; thorn(top, V3(x, 0.07, z + 0.36), V3(hash(i * 3) - 0.5, -1, 0.1), h, 0.028, toothM); thorn(bot, V3(x * 0.96, 0.19, z - 0.02), V3(hash(i * 5) - 0.5, 1, 0.1), h * 0.8, 0.026, toothM); }
    for (let i = 0; i < 11; i++) { const a = (i - 5) / 5 * 1.2; lump(top, 0.07, 0.045, 0.06, gumM, Math.sin(a) * 0.45, 0.09, Math.cos(a) * 0.4 + 0.36, 0.3); }
    warts(top, 70, 0, 0.2, 0.36, 0.59, 0.34, 0.53, 0.02, 0.075, rockM, 101, d => d.y > 0.05); warts(top, 40, 0, 0.24, 0.36, 0.58, 0.33, 0.52, 0.016, 0.045, mossM, 131, d => d.y > 0.4);
    for (const x of [-0.28, 0.05, 0.3]) drip(top, x, 0.06, 0.74, 0.1 + hash(x * 7) * 0.08, 0.006);
    return { g, body, top, maw };
  }

  const sandM = hideM(0x3a2c14, 0x6e5a2e, { scale: 24, rough: 0.55, width: 0.04, bump: 1.3 }), suckM = hideM(0x2a0c08, 0x6a3022, { scale: 14, rough: 0.16 });
  const mound = (p, r, m, seed, n = 22) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + seed, q = r * (0.5 + hash(i + seed) * 0.65); ball(p, 0.03 + hash(i * 3 + seed) * 0.06, m, Math.cos(a) * q, 0.02, Math.sin(a) * q, 1.3, 0.5, 1.3); } };
  function buildLeech() {
    const { g, body } = frame(), segs = [];
    for (let i = 0; i < 9; i++) { const k = i / 8, r = 0.17 * Math.sin(0.5 + k * 2.3) + 0.04, s = grp(body, 0, 0.1, 0.42 - i * 0.13); segs.push({ s, r, k }); lump(s, r, r * 0.8, 0.11, sandM, 0, 0, 0, 0.2); warts(s, 9, 0, 0, 0, r, r * 0.8, 0.09, 0.01, 0.03, sandM, i * 11 + 3, d => d.y > 0); }
    const head = grp(body, 0, 0.14, 0.52);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; ball(head, 0.05, suckM, Math.cos(a) * 0.11, Math.sin(a) * 0.1, 0); thorn(head, V3(Math.cos(a) * 0.085, Math.sin(a) * 0.078, 0.035), V3(-Math.cos(a), -Math.sin(a), 0.7), 0.045, 0.009, fangM); }
    ball(head, 0.085, throatM, 0, 0, -0.01, 1, 0.95, 0.5);
    const dirt = grp(body); mound(dirt, 0.4, sandM, 5, 30);
    return { g, body, segs, head, dirt };
  }

  const flyM = hideM(0x141008, 0x342a18, { scale: 30, rough: 0.34 }), flyEyeM = oddM(0x3a0806, { roughness: 0.06, metalness: 0.4, emissive: 0x220302 }), wingM = oddM(0x6a6048, { roughness: 0.2, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  function oneFly(p, i) {
    const f = grp(p), w = [];
    lump(f, 0.06, 0.055, 0.085, flyM, 0, 0, -0.04, 0.2); lump(f, 0.05, 0.05, 0.055, flyM, 0, 0.012, 0.045, 0.15);
    for (const s of [-1, 1]) { ball(f, s < 0 ? 0.034 : 0.027, flyEyeM, s * 0.028, 0.025, 0.095);
      const wg = grp(f, s * 0.03, 0.05, 0.02); w.push({ wg, s }); const m = mesh(new THREE.CircleGeometry(0.08, 9), wingM, false); m.rotation.x = -P / 2; m.scale.set(0.55, 1.35, 1); m.position.set(s * 0.05, 0, -0.07); m.rotation.z = -s * 0.5; wg.add(m);
      for (let k = 0; k < 3; k++) f.add(taper([V3(s * 0.035, -0.02, 0.04 - k * 0.045), V3(s * 0.1, -0.035, 0.07 - k * 0.07), V3(s * 0.11, -0.11, 0.08 - k * 0.09)], 0.008, 0.0015, flyM, 8, 4, 0.5)); }
    f.add(taper([V3(0, -0.015, 0.09), V3(0, -0.07, 0.11), V3(0.008, -0.1, 0.09)], 0.014, 0.008, gumM, 8, 5, 0.3));
    for (let k = 0; k < 8; k++) thorn(f, V3((hash(k + i) - 0.5) * 0.09, 0.045, -0.1 + k * 0.022), V3(hash(k * 3) - 0.5, 1, -0.6), 0.03, 0.003, clawM);
    return { f, w };
  }
  function buildSwarm() { const { g, body } = frame(), flies = []; for (let i = 0; i < 11; i++) { const q = oneFly(body, i); q.f.scale.setScalar(0.85 + hash(i * 9) * 0.6); flies.push(q); } return { g, body, flies }; }


  /* ---------------- hive ---------------- */
  const hiveM = hideM(0x26240c, 0x555020, { scale: 10, width: 0.055 }), eggM = oddM(0xa88a1c, { roughness: 0.04, transparent: true, opacity: 0.74, emissive: 0x3e2e02 }), yolkM = hideM(0x3a2408, 0x6a4a12, { scale: 20, rough: 0.2 });
  function oneEgg(p, x, y, z, r) { const e = grp(p, x, y, z); ball(e, r, eggM, 0, r * 0.7, 0, 1, 1.25, 1); ball(e, r * 0.55, yolkM, 0, r * 0.65, 0, 1, 1.2, 1); drip(e, 0, r * 0.3, r * 0.8, r * 0.5, 0.006); return e; }
  function buildEggMother() {
    const { g, body } = frame(), sac = grp(body, 0, 0.55, -0.2);
    lump(sac, 0.6, 0.5, 0.72, hiveM, 0, 0, 0, 0.18); lump(body, 0.34, 0.3, 0.3, hiveM, 0, 0.55, 0.52, 0.25);
    const head = grp(body, 0, 0.44, 0.76); lump(head, 0.17, 0.14, 0.15, hiveM, 0, 0, 0, 0.3); ball(head, 0.085, throatM, 0, -0.03, 0.12, 1.1, 0.8, 0.5);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; thorn(head, V3(Math.cos(a) * 0.09, -0.03 + Math.sin(a) * 0.07, 0.15), V3(-Math.cos(a), -Math.sin(a), 0.8), 0.05, 0.01, fangM); }
    for (const [x, y] of [[-0.11, 0.07], [0.1, 0.09], [0.14, 0.02]]) ball(head, 0.02, pitM, x, y, 0.1);
    warts(sac, 110, 0, 0, 0, 0.6, 0.5, 0.72, 0.016, 0.065, hiveM, 151, d => d.y > -0.35);
    for (let i = 0; i < 26; i++) thorn(sac, V3((hash(i) - 0.5) * 0.3, 0.47 - Math.abs(i - 12) * 0.008, 0.55 - i * 0.048), V3(hash(i * 5) - 0.5, 1, -0.5), 0.06 + hash(i * 3) * 0.1, 0.028, hiveM);
    const sacs = [ball(sac, 0.24, lashSacM, 0.46, -0.08, 0.06, 0.75, 1, 1.15), ball(sac, 0.19, lashSacM, -0.48, -0.12, -0.14, 0.75, 1, 1.1)];
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) body.add(taper([V3(s * 0.4, 0.34, 0.34 - i * 0.36), V3(s * 0.68, 0.3, 0.4 - i * 0.4), V3(s * 0.74, 0.02, 0.46 - i * 0.44)], 0.12, 0.035, hiveM, 14, 7, 0.4));
    for (let i = 0; i < 6; i++) ball(body, 0.05 + hash(i) * 0.035, eggM, -0.12 + hash(i * 3) * 0.24, 0.07, -0.92 - i * 0.07, 1, 1.2, 1);
    return { g, body, sac, head, sacs };
  }

  const hatchM = hideM(0x2c2a10, 0x5e5824, { scale: 22 });
  function buildHatch() {
    const { g, body } = frame();
    lump(body, 0.13, 0.11, 0.2, hatchM, 0, 0.17, -0.03, 0.22); const head = grp(body, 0, 0.16, 0.18); lump(head, 0.085, 0.075, 0.08, hatchM, 0, 0, 0, 0.2); ball(head, 0.038, throatM, 0, -0.015, 0.062, 1.1, 0.9, 0.5);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; thorn(head, V3(Math.cos(a) * 0.042, -0.015 + Math.sin(a) * 0.035, 0.078), V3(-Math.cos(a), -Math.sin(a), 0.9), 0.025, 0.005, fangM); }
    for (const s of [-1, 1]) ball(head, 0.011, pitM, s * 0.05, 0.035, 0.06);
    for (let i = 0; i < 14; i++) thorn(body, V3((hash(i) - 0.5) * 0.1, 0.27 - Math.abs(i - 6) * 0.004, 0.13 - i * 0.025), V3(hash(i * 5) - 0.5, 1, -0.6), 0.03 + hash(i * 3) * 0.04, 0.011, hatchM);
    const sacs = [ball(body, 0.05, lashSacM, 0.11, 0.17, 0), ball(body, 0.035, lashSacM, -0.11, 0.19, -0.08)];
    const legs = [];
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const l = grp(body, s * 0.09, 0.14, 0.1 - i * 0.11); legs.push({ l, s, i }); l.add(taper([V3(0, 0, 0), V3(s * 0.11, 0.05, 0.02), V3(s * 0.16, -0.13, 0.06 - i * 0.03)], 0.025, 0.003, hatchM, 10, 5, 0.4)); }
    body.add(taper([V3(0, 0.17, -0.2), V3(0.03, 0.13, -0.3), V3(-0.02, 0.09, -0.37)], 0.04, 0.004, hatchM, 10, 5, 0.3));
    return { g, body, head, legs, sacs };
  }

  const tumorM = hideM(0x3e1418, 0x7a3a3a, { scale: 11, width: 0.05 }), pusM = oddM(0xa89a3a, { roughness: 0.04, transparent: true, opacity: 0.78, emissive: 0x3a3004 });
  function buildTumor() {
    const { g, body } = frame(), mass = grp(body, 0, 0, 0.14);
    lump(mass, 0.5, 0.56, 0.3, tumorM, 0, 0, 0, 0.36); lump(mass, 0.3, 0.3, 0.24, tumorM, -0.26, 0.28, 0.08, 0.4); lump(mass, 0.26, 0.28, 0.22, tumorM, 0.24, -0.26, 0.1, 0.4);
    warts(mass, 70, 0, 0, 0.02, 0.48, 0.54, 0.28, 0.022, 0.1, tumorM, 171, d => d.z > 0);
    const sacs = [ball(mass, 0.12, pusM, -0.18, -0.12, 0.29), ball(mass, 0.09, pusM, 0.28, 0.2, 0.24), ball(mass, 0.065, pusM, 0.02, 0.37, 0.25)];
    ball(mass, 0.14, throatM, 0.05, -0.02, 0.27, 0.9, 1.3, 0.45); for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283; lump(mass, 0.045, 0.045, 0.04, gumM, 0.05 + Math.cos(a) * 0.13, -0.02 + Math.sin(a) * 0.18, 0.29, 0.35); }
    for (let i = 0; i < 22; i++) { const a = i * 2.4, q = 0.5 + hash(i) * 0.3; body.add(taper([V3(Math.cos(a) * 0.36, Math.sin(a) * 0.4, 0.14), V3(Math.cos(a) * q * 0.85, Math.sin(a) * q * 0.9, 0.05), V3(Math.cos(a + 0.25) * q * 1.15, Math.sin(a + 0.25) * q * 1.15, 0.005)], 0.035, 0.004, tumorM, 9, 5, 0.4)); }
    const arms = [];   // folded inside the split until something comes close
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + 0.4, arm = grp(body, 0.05 + Math.cos(a) * 0.06, -0.02 + Math.sin(a) * 0.1, 0.4); arms.push({ arm, a, i }); arm.add(taper([V3(0, 0, 0), V3(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.3), V3(Math.cos(a + 0.7) * 0.2, Math.sin(a + 0.7) * 0.2, 0.62), V3(Math.cos(a + 1.3) * 0.12, Math.sin(a + 1.3) * 0.12, 0.92)], 0.055, 0.005, gumM, 20, 6, 0.4)); }
    for (let i = 0; i < 5; i++) drip(mass, (hash(i) - 0.5) * 0.6, -0.44 - hash(i * 3) * 0.1, 0.12, 0.1 + hash(i * 7) * 0.3, 0.009, pusM);
    return { g, body, mass, sacs, arms };
  }

  const gutM = hideM(0x5a2a26, 0x9a645a, { scale: 9, rough: 0.14, width: 0.05 });
  function buildGut() {
    const { g, body } = frame(), segs = [];
    for (let i = 0; i < 17; i++) { const s = grp(body), r = 0.15 - i * 0.0062; segs.push(s); lump(s, r, r * 0.9, 0.12, gutM, 0, 0, 0, 0.12); ball(s, r * 0.92, gutM, 0, 0, 0.055, 1.08, 1.05, 0.4);
      if (i % 3 === 1) ball(s, r * 0.55, pusM, (i % 2 ? 1 : -1) * r * 0.65, r * 0.3, 0); warts(s, 4, 0, 0, 0, r, r * 0.9, 0.1, 0.008, 0.022, gutM, i * 7 + 5, d => d.y > 0); if (i % 4 === 2) drip(s, r * 0.6, -r * 0.4, 0, 0.09); }
    const head = grp(body); lump(head, 0.17, 0.16, 0.14, gutM, 0, 0, 0, 0.2); ball(head, 0.095, throatM, 0, 0, 0.11, 1, 1, 0.45);
    for (let i = 0; i < 13; i++) { const a = i / 13 * 6.283; lump(head, 0.04, 0.04, 0.045, gumM, Math.cos(a) * 0.11, Math.sin(a) * 0.1, 0.12, 0.35); thorn(head, V3(Math.cos(a) * 0.08, Math.sin(a) * 0.072, 0.15), V3(-Math.cos(a), -Math.sin(a), 0.9), 0.045, 0.008, fangM); }
    const hole = grp(body); mound(hole, 0.42, gutM, 9, 24);
    return { g, body, segs, head, hole };
  }

  const queenM = hideM(0x2a0a0a, 0x5a1e1a, { scale: 9, rough: 0.14, width: 0.055 }), bloodM = oddM(0x6a0608, { roughness: 0.03, transparent: true, opacity: 0.82, emissive: 0x3a0204 });
  function buildQueen() {
    const { g, body } = frame(), segs = [];
    for (let i = 0; i < 13; i++) { const k = i / 12, r = 0.54 * Math.sin(0.55 + k * 2.3) + 0.09, s = grp(body, 0, 0.1, 0.9 - i * 0.2); segs.push({ s, r, k }); lump(s, r, r * 0.85, 0.19, queenM, 0, r * 0.66, 0, 0.14);
      ball(s, r * 0.97, queenM, 0, r * 0.66, 0.09, 1.07, 0.9, 0.24); warts(s, 16, 0, r * 0.66, 0, r, r * 0.85, 0.17, 0.014, 0.055, queenM, i * 13 + 7, d => d.y > 0);
      for (let t = 0; t < 3; t++) thorn(s, V3((t - 1) * r * 0.42, r * (1.48 - Math.abs(t - 1) * 0.17), 0), V3((t - 1) * 0.7 + hash(i + t) - 0.5, 1, -0.4), 0.06 + hash(i * 3 + t) * 0.12, 0.032, queenM); }
    const sacs = [ball(segs[5].s, 0.3, bloodM, 0.46, 0.34, 0, 0.7, 0.95, 1.2), ball(segs[6].s, 0.23, bloodM, -0.5, 0.3, 0, 0.7, 0.95, 1.2)];
    const head = grp(body, 0, 0.42, 1.08); lump(head, 0.34, 0.33, 0.2, queenM, 0, 0, -0.06, 0.12);
    ball(head, 0.23, throatM, 0, 0, 0.1, 1, 0.97, 0.35);
    for (let ring = 0; ring < 3; ring++) { const n = 20 - ring * 5, rr = 0.24 - ring * 0.065; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + ring; if (!ring) lump(head, 0.07, 0.07, 0.06, gumM, Math.cos(a) * 0.29, Math.sin(a) * 0.28, 0.1, 0.3); thorn(head, V3(Math.cos(a) * rr, Math.sin(a) * rr * 0.97, 0.2 - ring * 0.035), V3(-Math.cos(a), -Math.sin(a), 0.75), 0.1 - ring * 0.02, 0.018, fangM); } }
    for (let i = 0; i < 12; i++) drip(head, (hash(i) - 0.5) * 0.5, -0.24 - hash(i * 3) * 0.08, 0.1, 0.1 + hash(i * 5) * 0.22, 0.01, i % 3 ? slimeM : bloodM);
    return { g, body, segs, sacs, head };
  }

  const shadeM = oddM(0x07070b, { roughness: 0.16, metalness: 0.4, emissive: 0x04040a }), veilM = oddM(0x14101e, { roughness: 0.12, transparent: true, opacity: 0.66, emissive: 0x070512, side: THREE.DoubleSide, depthWrite: false });
  function buildMirror() {
    const { g, body } = frame(), trunk = grp(body, 0, 0.95, 0);
    lump(trunk, 0.21, 0.3, 0.13, veilM, 0, 0.36, 0, 0.2); lump(trunk, 0.13, 0.2, 0.09, shadeM, 0, 0.1, 0, 0.3);
    for (let i = 0; i < 6; i++) trunk.add(taper([V3(-0.17, 0.52 - i * 0.07, -0.02), V3(0, 0.5 - i * 0.07, 0.13), V3(0.17, 0.51 - i * 0.07, -0.02)], 0.014, 0.014, shadeM, 12, 5, 0.3));
    const head = grp(trunk, 0, 0.8, 0.04); lump(head, 0.12, 0.165, 0.13, shadeM, 0, 0, 0, 0.09); ball(head, 0.07, throatM, 0, -0.02, 0.1, 0.85, 1.4, 0.4);
    const arms = [];
    for (const s of [-1, 1]) { const a = grp(trunk, s * 0.21, 0.55, 0); arms.push({ a, s }); const L = s > 0 ? 1.14 : 0.98; a.add(taper([V3(0, 0, 0), V3(s * 0.14, -0.32 * L, -0.02), V3(s * 0.17, -0.64 * L, 0.08), V3(s * 0.18, -0.93 * L, 0.14)], 0.075, 0.018, shadeM, 20, 7, 0.25));
      for (let f = 0; f < 4; f++) a.add(taper([V3(s * 0.18, -0.93 * L, 0.14), V3(s * 0.18 + (f - 1.5) * 0.045, -1.04 * L, 0.18), V3(s * 0.18 + (f - 1.5) * 0.065, -1.19 * L - hash(f + s) * 0.1, 0.17)], 0.014, 0.001, shadeM, 8, 4, 0)); }
    for (let i = 0; i < 26; i++) { const a = i * 2.4, q = 0.05 + hash(i) * 0.13; body.add(taper([V3(Math.cos(a) * q, 1.12, Math.sin(a) * q * 0.6), V3(Math.cos(a) * q * 1.2, 0.62, Math.sin(a) * q * 0.7), V3(Math.cos(a + 0.5) * q * 1.4, 0.04 + hash(i * 3) * 0.4, Math.sin(a) * q - 0.06)], 0.045, 0.003, i % 3 ? veilM : shadeM, 12, 5, 0.5)); }
    return { g, body, trunk, head, arms };
  }

  /* ---------------- deep ---------------- */
  const drownM = hideM(0x46504a, 0x7a8474, { scale: 8, rough: 0.12, width: 0.04 }), drownRagM = hideM(0x1c241e, 0x323c30, { scale: 24, rough: 0.3 }), waterM = oddM(0x2a3a30, { roughness: 0.02, transparent: true, opacity: 0.8, emissive: 0x0e1a12 });
  function buildDrowned() {   // no sheet for this one: a swollen body that hauls itself out on its arms
    const { g, body } = frame(), trunk = grp(body, 0, 0.3, 0); trunk.rotation.x = -0.35;
    lump(trunk, 0.3, 0.26, 0.4, drownM, 0, 0.08, 0.02, 0.2); lump(trunk, 0.34, 0.24, 0.28, drownM, 0.02, 0.02, -0.2, 0.22); lump(trunk, 0.2, 0.12, 0.34, drownRagM, 0, -0.08, -0.14, 0.4);
    const head = grp(trunk, 0, 0.28, 0.4); lump(head, 0.17, 0.19, 0.17, drownM, 0, 0, 0, 0.26); ball(head, 0.075, throatM, 0.01, -0.08, 0.13, 0.9, 1.25, 0.55); ball(head, 0.024, eyeM, -0.075, 0.04, 0.145); ball(head, 0.014, eyeM, 0.08, 0.025, 0.14);
    for (let i = 0; i < 9; i++) thorn(head, V3((i - 4) * 0.016, -0.035, 0.165), V3(0, -1, 0.1), 0.02 + hash(i) * 0.02, 0.006, fangM);
    for (let i = 0; i < 22; i++) { const a = -0.4 - hash(i) * 2.4; head.add(taper([V3(Math.cos(a) * 0.12, 0.15, Math.sin(a) * 0.08), V3(Math.cos(a) * 0.19, 0.0, Math.sin(a) * 0.12), V3(Math.cos(a) * 0.2, -0.24 - hash(i * 3) * 0.2, Math.sin(a) * 0.12)], 0.006, 0.001, drownRagM, 8, 4, 0)); }
    warts(trunk, 46, 0, 0.06, -0.02, 0.31, 0.26, 0.4, 0.016, 0.07, drownM, 191);
    const arms = [];
    for (const s of [-1, 1]) { const a = grp(trunk, s * 0.27, 0.14, 0.22); arms.push({ a, s }); const L = s < 0 ? 1.12 : 0.92; a.add(taper([V3(0, 0, 0), V3(s * 0.2, -0.04, 0.1 * L), V3(s * 0.18, -0.26, 0.28 * L), V3(s * 0.14, -0.36, 0.5 * L)], 0.11, 0.045, drownM, 20, 8, 0.25));
      for (let f = 0; f < 4; f++) a.add(taper([V3(s * 0.14, -0.36, 0.5 * L), V3(s * 0.14 + (f - 1.5) * 0.04, -0.36, 0.6 * L), V3(s * 0.14 + (f - 1.5) * 0.06, -0.39, 0.68 * L)], 0.022, 0.006, drownM, 8, 5, 0.3)); }
    for (const s of [-1, 1]) body.add(taper([V3(s * 0.16, 0.22, -0.36), V3(s * 0.22, 0.12, -0.66), V3(s * 0.2, 0.07, -0.98)], 0.14, 0.05, drownM, 14, 8, 0.25));
    for (let i = 0; i < 8; i++) drip(trunk, (hash(i) - 0.5) * 0.5, -0.1, (hash(i * 3) - 0.3) * 0.6, 0.08 + hash(i * 5) * 0.14, 0.008, waterM);
    const puddle = mesh(new THREE.CircleGeometry(0.75, 22), waterM, false); puddle.rotation.x = -P / 2; puddle.position.y = 0.012; puddle.scale.y = 1.2; body.add(puddle);
    return { g, body, trunk, head, arms };
  }

  const bellM = oddM(0x33402e, { roughness: 0.5, metalness: 0.75, emissive: 0x0a0e06, side: THREE.DoubleSide }), rustM = oddM(0x4a2a14, { roughness: 0.7, metalness: 0.5, emissive: 0x120804 }), bellHideM = hideM(0x2c2014, 0x5e4a30, { scale: 9, width: 0.05 });
  function buildBell() {
    const { g, body } = frame();
    lump(body, 0.52, 0.44, 0.62, bellHideM, 0, 0.74, -0.28, 0.2); lump(body, 0.44, 0.46, 0.34, bellHideM, 0, 0.94, 0.14, 0.22);
    warts(body, 70, 0, 0.76, -0.24, 0.52, 0.45, 0.62, 0.018, 0.07, bellHideM, 211, d => d.y > -0.2);
    const head = grp(body, 0, 1.22, 0.42), bell = grp(head);   // the bell is its head
    const prof = [[0.02, 0.5], [0.2, 0.48], [0.31, 0.36], [0.35, 0.1], [0.38, -0.14], [0.45, -0.34], [0.5, -0.42]].map(([x, y]) => new THREE.Vector2(x, y));
    bell.add(mesh(new THREE.LatheGeometry(prof, 30), bellM, false)); bell.rotation.x = -0.75;
    for (const [y, r] of [[-0.41, 0.49], [-0.24, 0.41], [0.3, 0.33]]) { const t = mesh(new THREE.TorusGeometry(r, 0.028, 7, 30), rustM, false); t.rotation.x = P / 2; t.position.y = y; bell.add(t); }
    warts(bell, 34, 0, 0.05, 0, 0.36, 0.4, 0.36, 0.012, 0.04, rustM, 223, d => Math.abs(d.y) < 0.8);
    const loop = mesh(new THREE.TorusGeometry(0.11, 0.035, 8, 18), rustM, false); loop.position.y = 0.56; bell.add(loop);
    for (let i = 0; i < 9; i++) { const a = i * 2.4; head.add(taper([V3(Math.cos(a) * 0.12, 0.1, -0.3), V3(Math.cos(a) * 0.36, 0.2 + Math.sin(a) * 0.2, -0.14), V3(Math.cos(a) * 0.34, 0.14 + Math.sin(a) * 0.3, 0.06)], 0.07, 0.012, bellHideM, 12, 6, 0.4)); }
    const tongue = grp(head, 0, -0.14, 0.14); tongue.add(taper([V3(0, 0.1, -0.1), V3(0.03, -0.14, 0.14), V3(-0.02, -0.42, 0.22), V3(0.05, -0.68, 0.14)], 0.13, 0.04, gumM, 20, 9, 0.22));
    const legs = [];
    for (const f of [1, -1]) for (const s of [-1, 1]) { const l = grp(body, s * 0.36, 0.66, f > 0 ? 0.12 : -0.56); legs.push({ l, s, f }); l.add(taper([V3(0, 0, 0), V3(s * 0.22, -0.14, f * 0.1), V3(s * 0.2, -0.42, f * 0.02), V3(s * 0.22, -0.62, f * 0.1)], f > 0 ? 0.2 : 0.17, 0.085, bellHideM, 16, 9, 0.25));
      for (let t = -1; t <= 1; t++) thorn(l, V3(s * 0.22 + t * 0.055, -0.62, f * 0.1 + 0.05), V3(t * 0.3, -0.2, 1), 0.12, 0.026, clawM); }
    body.add(taper([V3(0, 0.72, -0.84), V3(0.07, 0.52, -1.06), V3(-0.06, 0.24, -1.22), V3(0.03, 0.08, -1.42)], 0.17, 0.02, bellHideM, 18, 8, 0.35));
    for (let i = 0; i < 6; i++) drip(head, (hash(i) - 0.5) * 0.5, -0.42, 0.2 + hash(i * 3) * 0.16, 0.14 + hash(i * 5) * 0.2, 0.012);
    return { g, body, head, bell, tongue, legs };
  }

  const angM = hideM(0x1c220c, 0x414c1a, { scale: 12, width: 0.045 }), lureM = oddM(0xd8e070, { roughness: 0.08, emissive: 0xb0c030, emissiveIntensity: 2.2, transparent: true, opacity: 0.93 });
  function buildAngler() {
    const { g, body } = frame();
    lump(body, 0.5, 0.36, 0.56, angM, 0, 0.55, -0.12, 0.22); lump(body, 0.3, 0.22, 0.3, angM, 0, 0.44, -0.6, 0.3);
    const top = grp(body, 0, 0.5, 0.02), jaw = grp(body, 0, 0.42, 0.02);
    lump(top, 0.46, 0.2, 0.34, angM, 0, 0.13, 0.22, 0.2); lump(jaw, 0.48, 0.12, 0.36, angM, 0, -0.17, 0.24, 0.2);
    ball(body, 0.34, throatM, 0, 0.45, 0.22, 1.15, 0.6, 0.7);
    for (let i = 0; i < 15; i++) { const a = (i - 7) / 7 * 1.2, x = Math.sin(a) * 0.43, z = Math.cos(a) * 0.32 + 0.22; thorn(top, V3(x, 0.03, z), V3(hash(i) - 0.5, -1, 0.15), 0.08 + hash(i * 3) * 0.13, 0.018, fangM); thorn(jaw, V3(x * 1.03, -0.1, z + 0.02), V3(hash(i * 5) - 0.5, 1, 0.15), 0.07 + hash(i * 7) * 0.12, 0.017, fangM); }
    warts(body, 60, 0, 0.58, -0.12, 0.5, 0.36, 0.56, 0.016, 0.065, angM, 241, d => d.y > 0); warts(top, 20, 0, 0.15, 0.22, 0.45, 0.2, 0.33, 0.014, 0.04, angM, 251, d => d.y > 0.2);
    for (let i = 0; i < 20; i++) thorn(body, V3((hash(i) - 0.5) * 0.5, 0.86 - Math.abs(i - 7) * 0.012, 0.06 - i * 0.035), V3(hash(i * 5) - 0.5, 1, -0.6), 0.05 + hash(i * 3) * 0.1, 0.028, angM);
    for (const [x, y] of [[-0.25, 0.28], [0.27, 0.25]]) ball(top, 0.028, pitM, x, y, 0.4);
    const stalk = grp(body, 0, 0.86, -0.06); stalk.add(taper([V3(0, 0, 0), V3(0.02, 0.36, 0.14), V3(-0.02, 0.44, 0.48), V3(0, 0.22, 0.72)], 0.055, 0.016, angM, 22, 7, 0.3));
    const lure = grp(stalk, 0, 0.14, 0.73); ball(lure, 0.1, lureM, 0, 0, 0, 0.9, 1.2, 0.9); drip(lure, 0, -0.1, 0, 0.16, 0.007, lureM); drip(lure, 0.04, -0.08, 0.02, 0.09, 0.005, lureM);
    for (const s of [-1, 1]) for (const z of [0.1, -0.42]) body.add(taper([V3(s * 0.34, 0.4, z), V3(s * 0.62, 0.24, z + 0.08), V3(s * 0.62, 0.02, z + 0.18)], 0.12, 0.035, angM, 14, 7, 0.4));
    body.add(taper([V3(0, 0.44, -0.8), V3(0.06, 0.34, -1.02), V3(-0.05, 0.22, -1.2)], 0.14, 0.01, angM, 12, 6, 0.45));
    return { g, body, top, jaw, stalk, lure };
  }

  const throneM = hideM(0x2a0e12, 0x5e2a30, { scale: 7, width: 0.06 }), rootM = hideM(0x24140e, 0x52301e, { scale: 13 }), boneM = hideM(0x5a4a2a, 0x8a7448, { scale: 18, rough: 0.45 }), coreM = oddM(0xc0201a, { roughness: 0.06, transparent: true, opacity: 0.88, emissive: 0x8a0a04, emissiveIntensity: 1.8 });
  function buildThrone() {
    const { g, body } = frame();
    // the seat: roots and vertebrae grown up through the deck
    for (let i = 0; i < 26; i++) { const a = i * 2.4, q = 0.5 + hash(i) * 0.7, y = 0.5 + hash(i * 3) * 0.7; body.add(taper([V3(Math.cos(a) * 0.3, y, Math.sin(a) * 0.3 - 0.1), V3(Math.cos(a) * q * 0.8, y * 0.4, Math.sin(a) * q * 0.7), V3(Math.cos(a + 0.3) * q * 1.3, 0.02, Math.sin(a + 0.3) * q * 1.1)], 0.16, 0.015, rootM, 14, 7, 0.45)); }
    lump(body, 0.72, 0.5, 0.55, rootM, 0, 0.45, -0.12, 0.34); lump(body, 0.55, 0.85, 0.3, rootM, 0, 1.4, -0.5, 0.3);
    for (let i = 0; i < 13; i++) { const x = (i - 6) * 0.13, h = 1.15 - Math.abs(i - 6) * 0.11 + hash(i) * 0.4; body.add(taper([V3(x * 0.6, 1.4, -0.55), V3(x, 1.7 + h * 0.5, -0.6 - hash(i * 3) * 0.2), V3(x * 1.25, 1.85 + h, -0.42)], 0.085, 0.004, i % 3 ? rootM : boneM, 14, 6, 0.35)); }
    // the thing on it
    const torso = grp(body, 0, 0.9, -0.14); lump(torso, 0.34, 0.5, 0.25, throneM, 0, 0.5, 0, 0.2); lump(torso, 0.28, 0.2, 0.22, throneM, 0, 0.1, 0.02, 0.25);
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) torso.add(taper([V3(s * 0.33, 0.82 - i * 0.1, -0.02), V3(s * 0.26, 0.77 - i * 0.1, 0.22), V3(s * 0.07, 0.75 - i * 0.1, 0.25)], 0.026, 0.008, boneM, 10, 6, 0.3));
    const core = grp(torso, 0, 0.55, 0.23); ball(core, 0.13, coreM, 0, 0, 0, 1, 1.35, 0.7);
    const head = grp(torso, 0, 1.16, 0.08); lump(head, 0.17, 0.22, 0.17, throneM, 0, 0, 0, 0.2); ball(head, 0.05, coreM, 0.05, 0.03, 0.15, 1, 0.8, 0.6); ball(head, 0.07, throatM, -0.01, -0.11, 0.13, 1.1, 0.8, 0.5);
    for (let i = 0; i < 7; i++) thorn(head, V3((i - 3) * 0.028, -0.075, 0.17), V3(0, -1, 0.1), 0.04 + hash(i) * 0.05, 0.009, fangM);
    for (let i = 0; i < 9; i++) { const x = (i - 4) / 4; head.add(taper([V3(x * 0.13, 0.14, -0.02), V3(x * 0.34, 0.34 - x * x * 0.1, -0.04), V3(x * 0.42 + (hash(i) - 0.5) * 0.1, 0.62 - x * x * 0.3 + hash(i * 3) * 0.14, 0.04)], 0.045, 0.003, i % 2 ? boneM : rootM, 14, 6, 0.3)); }
    const arms = [];
    for (const s of [-1, 1]) { const a = grp(torso, s * 0.36, 0.8, 0); arms.push({ a, s }); const big = s < 0 ? 1.3 : 0.9; a.add(taper([V3(0, 0, 0), V3(s * 0.3, -0.24, 0.02), V3(s * 0.38, -0.56, 0.24), V3(s * 0.3, -0.66, 0.6)], 0.14 * big, 0.055 * big, throneM, 20, 8, 0.3));
      for (let f = 0; f < 4; f++) a.add(taper([V3(s * 0.3, -0.66, 0.6), V3(s * 0.3 + (f - 1.5) * 0.08 * big, -0.7, 0.76), V3(s * 0.3 + (f - 1.5) * 0.1 * big, -0.9 - hash(f + s) * 0.1, 0.8)], 0.035 * big, 0.004, boneM, 10, 5, 0.2));
      body.add(taper([V3(s * 0.2, 0.95, 0.05), V3(s * 0.42, 0.85, 0.5), V3(s * 0.46, 0.4, 0.7), V3(s * 0.52, 0.04, 0.82)], 0.19, 0.07, throneM, 16, 8, 0.3)); }
    warts(body, 60, 0, 0.55, -0.1, 0.75, 0.5, 0.56, 0.025, 0.09, throneM, 271); warts(torso, 36, 0, 0.45, -0.02, 0.33, 0.48, 0.24, 0.016, 0.055, throneM, 281, d => d.z < 0.5);
    const tents = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + 0.4, t = grp(body, Math.cos(a) * 0.75, 0.2, Math.sin(a) * 0.55); tents.push({ t, i }); t.add(taper([V3(0, 0, 0), V3(Math.cos(a) * 0.4, 0.3, Math.sin(a) * 0.4), V3(Math.cos(a + 0.5) * 0.6, 0.6, Math.sin(a + 0.5) * 0.6), V3(Math.cos(a + 0.9) * 0.55, 1.0, Math.sin(a + 0.9) * 0.55)], 0.11, 0.006, i % 2 ? throneM : rootM, 20, 7, 0.4)); }
    return { g, body, torso, head, core, arms, tents };
  }

  const firstM = hideM(0x2c2230, 0x6a5a36, { scale: 10, width: 0.055 });
  function buildFirst() {
    const { g, body } = frame();
    lump(body, 0.34, 0.32, 0.56, firstM, 0, 0.66, -0.12, 0.22); lump(body, 0.3, 0.3, 0.3, firstM, 0, 0.74, 0.28, 0.25);
    const head = grp(body, 0, 0.66, 0.62); lump(head, 0.25, 0.2, 0.24, firstM, 0, 0, 0.02, 0.2);
    const jaw = grp(head, 0, -0.1, 0.02); lump(jaw, 0.19, 0.07, 0.21, firstM, 0, -0.04, 0.08, 0.2);
    ball(head, 0.14, throatM, 0, -0.07, 0.17, 1.15, 0.55, 0.6);
    for (let i = 0; i < 11; i++) { const x = (i - 5) * 0.032; thorn(head, V3(x, -0.06, 0.24 - x * x * 3), V3(0, -1, 0.2), 0.06 + hash(i) * 0.07, 0.013, fangM); thorn(jaw, V3(x * 0.9, 0, 0.25 - x * x * 3), V3(0, 1, 0.2), 0.05 + hash(i * 3) * 0.06, 0.012, fangM); }
    for (const [x, y, r] of [[-0.15, 0.09, 0.034], [-0.07, 0.14, 0.02], [0.14, 0.1, 0.024], [0.2, 0.04, 0.016]]) ball(head, r, pitM, x, y, 0.17);
    for (let i = 0; i < 26; i++) thorn(body, V3((hash(i) - 0.5) * 0.3, 0.97 - Math.abs(i - 9) * 0.011, 0.44 - i * 0.045), V3((hash(i * 5) - 0.5) * 1.2, 1, -0.5), 0.09 + hash(i * 3) * 0.17, 0.04, firstM);
    warts(body, 80, 0, 0.68, -0.05, 0.36, 0.34, 0.56, 0.016, 0.065, firstM, 291, d => d.y > -0.4);
    const sacs = [ball(body, 0.15, lashSacM, 0.3, 0.58, -0.2, 0.75, 1, 1.2), ball(body, 0.1, lashSacM, -0.31, 0.66, 0.06, 0.75, 1, 1.2)];
    const legs = [];
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const l = grp(body, s * 0.24, 0.6, 0.3 - i * 0.34); legs.push({ l, s, i }); const L = (i === 0 ? 1.15 : 1) * (s < 0 ? 1.08 : 0.94);
      l.add(taper([V3(0, 0, 0), V3(s * 0.32 * L, 0.14, 0.02), V3(s * 0.44 * L, -0.26, 0.08 - i * 0.07), V3(s * 0.46 * L, -0.59, 0.17 - i * 0.12)], 0.12 * L, 0.016, firstM, 20, 8, 0.32));
      for (let t = -1; t <= 1; t += 2) thorn(l, V3(s * 0.46 * L + t * 0.025, -0.57, 0.17 - i * 0.12), V3(t * 0.3, -0.3, 1), 0.13, 0.022, clawM); }
    body.add(taper([V3(0, 0.66, -0.62), V3(0.06, 0.52, -0.86), V3(-0.07, 0.36, -1.02), V3(0.03, 0.3, -1.18)], 0.16, 0.014, firstM, 18, 8, 0.4));
    for (let i = 0; i < 7; i++) drip(head, (hash(i) - 0.5) * 0.3, -0.14, 0.14 + hash(i * 3) * 0.1, 0.09 + hash(i * 5) * 0.16, 0.008);
    return { g, body, head, jaw, legs, sacs };
  }
  const kinds = {
    lasher: { build: buildLasher, hp: 95, score: 240, col: 0x8a9a28, rad: 0.45, cry: 'creak',
      body: o => ({ c: V3(o.pos.x, 0.48, o.pos.z), r: 0.52 }), weak: o => ({ c: fwd(o, 0.66, 0.44), r: 0.17, dmg: 32 }),
      think(o, c) { if (o.st === 'lash') { o.t -= c.dt; if (o.t < 0.3 && !o.struck) { o.struck = true; near(o, c, 4.3, 12); sfx.cry('crack'); } if (o.t <= 0) { o.st = 'walk'; o.cd = 1.8; } }
        else if (c.los && c.dist < 3.9 && o.cd <= 0) { o.st = 'lash'; o.t = 0.95; o.struck = false; sfx.cry('creak'); }
        else if (!c.los || c.dist > 3.4) walk(c, 2.5, 0, Math.sin(o.ph * 2) * 0.35); else if (c.dist < 2.1) { c.vx = -c.tx * 1.7; c.vz = -c.tz * 1.7; } },
      pose(o, c) { const k = o.st === 'lash' ? 1 - o.t / 0.95 : 0, coil = k && k < 0.62 ? k / 0.62 : 0, crack = k >= 0.62 ? Math.sin((k - 0.62) / 0.38 * P) : 0; o.g.position.copy(o.pos);
        o.body.rotation.y = crack * 0.3; o.head.rotation.x = -coil * 0.2 + Math.sin(o.ph * 2) * 0.08; o.jaw.rotation.x = 0.2 + coil * 0.4 + crack * 0.4;
        o.whip.forEach((w, i) => { w.rotation.x = (i ? 0.1 : 0.25) + coil * 0.42 + crack * (i ? 0.86 : 0.7); w.rotation.y = Math.sin(o.ph * 2.4 - i * 0.9) * 0.28 * (1 - crack); });
        o.legs.forEach(l => { l.l.rotation.y = Math.sin(o.ph * 11 + l.i * 2.1 + (l.s > 0 ? P : 0)) * 0.3 * c.mv; });
        o.sacs.forEach((s, i) => s.scale.setScalar(1 + Math.sin(o.ph * 3 + i) * 0.09)); } },

    dripper: { build: buildDripper, hp: 80, score: 210, col: 0xa8a820, rad: 0, still: 'floor', cry: 'drip',
      body: o => ({ c: V3(o.pos.x, 2.82, o.pos.z), r: 0.5 }), weak: o => ({ c: fwd(o, 0.3, 2.62), r: 0.22, dmg: 34 }),
      think(o, c) { o.acid = (o.acid || 0) - c.dt;
        if (o.acid <= 0 && c.dist < 14) { o.acid = 3.4; if (!o.pool) { const m = mesh(new THREE.CircleGeometry(1, 26), poolM, false); m.rotation.x = -P / 2; m.position.set(0, 0.015, 0); o.g.add(m); o.pool = m; o.pr = 0.2; } sfx.cry('drip'); }
        if (o.pool) { o.pr = Math.min(1.35, o.pr + c.dt * 0.12); o.bite = (o.bite || 0) - c.dt; if (c.dist < o.pr && o.bite <= 0) { o.bite = 0.8; hurt(5, o.pos.x, o.pos.z); sfx.cry('sizzle'); } } },
      pose(o, c) { o.g.position.set(o.pos.x, 3.28, o.pos.z); const s = Math.sin(o.ph * 1.6); o.sac.scale.set(1 - s * 0.03, 1 + s * 0.07 + o.flash * 0.06, 1 - s * 0.03); o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 2.4 + i * 2)) * 0.14));
        const f = (o.ph * 0.62) % 1; o.drop.position.y = -0.82 - f * f * 2.4; o.drop.visible = f < 0.98;
        if (o.pool) { o.pool.position.y = -3.265; o.pool.scale.setScalar(o.pr * (1 + Math.sin(o.ph * 3) * 0.02)); } if (c.dt && o.pool && Math.random() < c.dt * 3) spark(V3(o.pos.x + (Math.random() - 0.5) * o.pr, 0.1, o.pos.z + (Math.random() - 0.5) * o.pr), 0.35, 0x8a9a18); } },

    wire: { build: buildWire, hp: 65, score: 220, col: 0x6a5a40, rad: 0.3, cry: 'giggle',
      body: o => ({ c: V3(o.pos.x, 0.98, o.pos.z), r: 0.4 }), weak: o => ({ c: fwd(o, 0.36, 1.16), r: 0.17, dmg: 33 }),
      think(o, c) { if (bite(o, c, 1.7, 0.6, 0.6, 10, 1.3, 'giggle')) return; o.jerk = ((o.jerk || 0) + c.dt) % 0.9;   // it only moves in fits
        if (o.jerk < 0.32) walk(c, 4.6, 1.3, (hash(Math.floor(o.ph / 0.9)) - 0.5) * 1.2); },
      pose(o, c) { const spasm = (o.jerk || 0) < 0.32 && c.mv ? 1 : 0.15, k = prog(o, 0.6), sw = k ? Math.sin(k * P) : 0, q = Math.sin(o.ph * 23) * spasm; o.g.position.copy(o.pos);
        o.hang.position.y = 0.12 + Math.sin(o.ph * 1.9) * 0.05 + q * 0.025; o.hang.rotation.z = Math.sin(o.ph * 1.3) * 0.12 + q * 0.05; o.trunk.rotation.x = 0.55 - sw * 0.3; o.head.rotation.z = 0.3 + q * 0.3; o.head.rotation.y = Math.sin(o.ph * 0.7) * 0.4;
        o.arms.forEach(a => { a.a.rotation.x = -0.5 - sw * 1.4 + Math.sin(o.ph * 17 + a.s * 2) * 0.2 * spasm; a.a.rotation.z = a.s * (0.12 + Math.abs(q) * 0.2); }); o.legs.forEach(l => { l.l.rotation.x = Math.sin(o.ph * 14 + l.s) * 0.35 * spasm; }); } },

    tick: { build: buildTick, hp: 90, score: 230, col: 0x9a2420, rad: 0.55, cry: 'suck',
      body: o => ({ c: V3(o.pos.x, 0.55, o.pos.z), r: 0.55 }), weak: o => ({ c: fwd(o, -0.3, 0.88), r: 0.26, dmg: 34 }),
      think(o, c) { if (o.st === 'swell') { o.t -= c.dt; if (o.t <= 0) E.hurtKind(o, 9999); } else if (c.los && c.dist < 2.0) { o.st = 'swell'; o.t = 1.1; sfx.cry('suck'); } else walk(c, 2.2, 1.4); },
      pose(o, c) { const k = o.st === 'swell' ? 1 - o.t / 1.1 : 0; o.g.position.copy(o.pos); o.belly.scale.setScalar(1 + Math.sin(o.ph * 2.2) * 0.03 + k * 0.6 + o.flash * 0.07); o.belly.position.y = 0.55 + k * 0.18; o.body.rotation.z = Math.sin(o.ph * 37) * k * 0.08;
        o.jaws.forEach(j => { j.j.rotation.y = j.s * (0.15 + Math.max(0, Math.sin(o.ph * 5)) * 0.3); }); o.legs.forEach(l => { l.l.rotation.y = Math.sin(o.ph * 12 + l.i * 1.6 + (l.s > 0 ? P : 0)) * 0.26 * c.mv; l.l.rotation.z = Math.sin(o.ph * 3 + l.i) * 0.03; }); },
      die(o) { const at = V3(o.pos.x, 0.7, o.pos.z), d = Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z); for (let k = 0; k < 24; k++) spark(at.clone().add(V3((Math.random() - 0.5) * 2.8, (Math.random() - 0.3) * 1.7, (Math.random() - 0.5) * 2.8)), 0.9 + Math.random(), k % 3 ? 0x9a1a14 : 0xa8b818);
        sfx.boom(0.9); shake(0.6); if (d < 2.9 && E.losClear(o.pos.x, o.pos.z, player.pos.x, player.pos.z)) hurt(Math.round(24 * (1 - d / 4)), o.pos.x, o.pos.z); E.blast(o, 2.8, 55); } },

    herd: { pack: 3, build: buildHerd, hp: 40, score: 130, col: 0x7a6a30, rad: 0.34, cry: 'howl',
      body: o => ({ c: V3(o.pos.x, 0.5, o.pos.z), r: 0.4 }), weak: o => ({ c: fwd(o, 0.52, 0.46), r: 0.15, dmg: 26 }),
      think(o, c) { if (bite(o, c, 1.35, 0.4, 0.5, 6, 0.9)) return; walk(c, c.dist > 5 ? 4.6 : 3.8, 1.0, c.dist < 8 ? Math.sin(o.ph * 2.2) * 0.7 * o.side : 0); },
      pose(o, c) { const g = o.ph * 14, k = prog(o, 0.4), l = k ? Math.sin(k * P) : 0; o.g.position.copy(o.pos); o.body.position.y = Math.abs(Math.sin(g)) * 0.07 * c.mv + l * 0.1; o.body.position.z = l * 0.2; o.body.rotation.x = Math.sin(g) * 0.09 * c.mv; o.head.rotation.x = Math.sin(o.ph * 2.6) * 0.14 - l * 0.35; o.legs.forEach(q => { q.l.rotation.x = Math.sin(g + (q.f > 0 ? 0 : 2.4) + (q.s > 0 ? 0.5 : 0)) * 0.75 * c.mv; }); } },

    rockmaw: { build: buildRock, hp: 150, score: 260, col: 0x8a7a48, rad: 0, still: 'floor', cry: 'crack',
      body: o => ({ c: V3(o.pos.x, 0.36, o.pos.z), r: 0.6 }), weak: o => ({ c: fwd(o, 0.34, 0.3), r: o.gape > 0.3 ? 0.24 : 0.02, dmg: 36 }),
      think(o, c) { if (bite(o, c, 2.1, 0.7, 0.55, 17, 1.5, 'crunch')) return; },
      pose(o, c) { const k = prog(o, 0.7), want = k ? (k < 0.55 ? 1 : Math.max(0, 1 - (k - 0.55) * 7)) : c.dt && player.pos && Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z) < 4 ? 0.4 : 0;
        o.gape = (o.gape || 0) + (want - (o.gape || 0)) * Math.min(1, c.dt * (want < (o.gape || 0) ? 22 : 7)); o.g.position.copy(o.pos); o.top.rotation.x = -o.gape * 0.95 - o.flash * 0.04; o.body.position.z = k > 0.5 ? Math.sin((k - 0.5) * 2 * P) * 0.35 : 0; o.maw.visible = o.gape > 0.05; } },

    sandleech: { build: buildLeech, hp: 75, score: 200, col: 0x8a7030, rad: 0.3, cry: 'slither',
      body: o => ({ c: fwd(o, 0.1, 0.14 + (o.up || 0) * 0.25), r: 0.34 }), weak: o => ({ c: fwd(o, 0.55, 0.14 + (o.up || 0) * 0.5), r: 0.15, dmg: 30 }),
      think(o, c) { if (o.st === 'suck') { o.t -= c.dt; slow(0.25); o.bt -= c.dt; if (o.bt <= 0) { o.bt = 0.6; near(o, c, 1.6, 4, 0.15); sfx.cry('sip'); } if (o.t <= 0 || c.dist > 1.7) { o.st = 'walk'; o.cd = 1.8; } }
        else if (c.los && c.dist < 1.25 && o.cd <= 0) { o.st = 'suck'; o.t = 2.0; o.bt = 0.3; sfx.cry('slither'); } else walk(c, 2.8, 0.85, Math.sin(o.ph * 3) * 0.4); },
      pose(o, c) { o.up = (o.up || 0) + ((o.st === 'suck' ? 1 : 0) - (o.up || 0)) * Math.min(1, c.dt * 8); o.g.position.copy(o.pos);
        o.segs.forEach(({ s, k }, i) => { const front = Math.max(0, 1 - k * 2.6); s.position.y = 0.06 + Math.max(0, Math.sin(o.ph * 6 - i * 0.9)) * 0.07 + o.up * front * 0.45; s.position.x = Math.sin(o.ph * 3.4 - i * 0.7) * 0.05; });
        o.head.position.y = 0.11 + o.up * 0.5 + Math.sin(o.ph * 6) * 0.03; o.head.position.x = Math.sin(o.ph * 3.4) * 0.05; o.head.rotation.x = -o.up * 0.3; o.head.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 8)) * 0.16); o.dirt.rotation.y += c.dt * (c.mv ? 3 : 0.3); } },

    swarm: { build: buildSwarm, hp: 60, score: 180, col: 0x6a5a20, rad: 0.3, cry: 'buzz',
      body: o => ({ c: V3(o.pos.x, o.h, o.pos.z), r: 0.55 }), weak: o => ({ c: V3(o.pos.x, o.h, o.pos.z), r: 0.22, dmg: 24 }),
      high: 1.55,
      think(o, c) { o.hum = (o.hum || 0) - c.dt; if (o.hum <= 0 && c.dist < 9) { o.hum = 0.7; sfx.cry('buzz', Math.max(0.2, 1 - c.dist / 9)); }
        if (o.st === 'ram') { o.t -= c.dt; c.vx = c.dx / c.dist * 6; c.vz = c.dz / c.dist * 6; if (c.dist < 0.9 || o.t <= 0) { if (c.dist < 1.2) { hurt(5, o.pos.x, o.pos.z); shake(0.15); } o.st = 'walk'; o.cd = 0.7 + Math.random() * 0.8; o.back = 0.45; } }
        else if (o.back > 0) { o.back -= c.dt; c.vx = -c.dx / c.dist * 3; c.vz = -c.dz / c.dist * 3; }
        else { walk(c, 3, 2.2, Math.sin(o.ph * 1.7) * 0.8 * o.side); if (c.los && c.dist < 5 && o.cd <= 0) { o.st = 'ram'; o.t = 0.9; } } },
      pose(o) { o.g.position.set(o.pos.x, o.h + Math.sin(o.ph * 2.6) * 0.16, o.pos.z); const tight = o.st === 'ram' ? 0.6 : 1, left = Math.max(2, Math.ceil(o.flies.length * o.hp / (o.full || (o.full = o.hp))));
        o.flies.forEach((q, i) => { q.f.visible = i < left; const a = o.ph * (2.2 + hash(i) * 2.6) * (i % 2 ? 1 : -1) + i * 2.4, r = (0.14 + hash(i * 3) * 0.36) * tight;
          q.f.position.set(Math.cos(a) * r, Math.sin(a * 1.7 + i) * 0.26 * tight, Math.sin(a) * r); q.f.rotation.y = -a + (i % 2 ? 0 : P); q.w.forEach(w => { w.wg.rotation.z = w.s * (0.2 + Math.sin(o.ph * 90 + i) * 0.7); }); }); } },

    eggmother: { build: buildEggMother, hp: 220, score: 340, col: 0xa89a28, rad: 0, still: 'floor', cry: 'moan',
      body: o => ({ c: V3(o.pos.x, 0.6, o.pos.z), r: 0.72 }), weak: o => ({ c: fwd(o, 0.86, 0.46), r: 0.22, dmg: 36 }),
      think(o, c) { o.laid = o.laid || 0; o.lay = (o.lay == null ? 2 : o.lay) - c.dt;
        if (!o.egg && o.laid < 4 && o.lay <= 0 && c.dist < 16) { o.egg = oneEgg(o.g, (o.laid - 1.5) * 0.28, 0.02, -1.1, 0.17); o.g.traverse(q => { if (q.isMesh && !q.geometry.attributes.aSeed) E.seed(q.geometry); }); o.egg.scale.setScalar(0.15); o.et = 2.4; o.laid++; sfx.cry('moan'); }
        if (o.egg) { o.et -= c.dt; o.egg.scale.setScalar(Math.min(1, 1.1 - o.et / 2.4)); o.egg.rotation.z = Math.sin(o.ph * 22) * Math.max(0, 1 - o.et) * 0.2;
          if (o.et <= 0) { const w = o.egg.getWorldPosition(V3()); o.g.remove(o.egg); o.egg = null; o.lay = 3.2; if (E.solidAt(w.x, w.z)) { w.x = o.pos.x; w.z = o.pos.z; } const h = E.spawn('hatch', w.x, w.z); if (h) h.awake = true; sfx.splat(0.5); spark(V3(w.x, 0.25, w.z), 0.8, 0xa8901c); } } },
      pose(o) { o.g.position.copy(o.pos); const s = Math.sin(o.ph * 1.8), push = o.egg ? Math.max(0, Math.sin(o.ph * 7)) * 0.05 : 0; o.sac.scale.set(1 + s * 0.025 + push, 1 + s * 0.04 - push + o.flash * 0.05, 1 + s * 0.02); o.head.rotation.x = Math.sin(o.ph * 1.3) * 0.15; o.head.rotation.y = Math.sin(o.ph * 0.8) * 0.3; o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 2.2 + i * 2)) * 0.12)); } },

    hatch: { pack: 3, build: buildHatch, hp: 14, score: 60, col: 0x8a8420, rad: 0.18, cry: 'baby',
      body: o => ({ c: V3(o.pos.x, 0.17, o.pos.z), r: 0.27 }), weak: o => ({ c: fwd(o, 0.22, 0.2), r: 0.1, dmg: 20 }),
      think(o, c) { if (bite(o, c, 0.8, 0.3, 0.6, 3, 0.8)) return; if (o.ph % 4 < c.dt && c.dist < 8) sfx.cry('baby', 0.4); walk(c, 3.3, 0.55, Math.sin(o.ph * 4 + o.side) * 0.6); },
      pose(o, c) { const k = prog(o, 0.3), l = k ? Math.sin(k * P) : 0; o.g.position.copy(o.pos); o.body.position.y = l * 0.35; o.body.position.z = l * 0.25; o.body.rotation.z = Math.sin(o.ph * 16) * 0.08 * c.mv; o.head.rotation.x = -l * 0.4 + Math.sin(o.ph * 5) * 0.12; o.legs.forEach(q => { q.l.rotation.y = Math.sin(o.ph * 22 + q.i * 2 + (q.s > 0 ? P : 0)) * 0.4 * c.mv; }); o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.sin(o.ph * 6 + i) * 0.15)); } },

    tumor: { build: buildTumor, hp: 130, score: 250, col: 0xa89a30, rad: 0, still: 'wall', cry: 'pulse',
      body: o => ({ c: fwd(o, 0.28, 1.35), r: 0.58 }), weak: o => ({ c: fwd(o, 0.44, 1.33), r: 0.2, dmg: 34 }),
      think(o, c) { o.thump = (o.thump || 0) - c.dt; if (o.thump <= 0 && c.dist < 7) { o.thump = 1.3; sfx.cry('pulse', Math.max(0.3, 1 - c.dist / 7)); } if (bite(o, c, 2.2, 0.8, 0.5, 11, 1.4, 'crack')) return; },
      pose(o, c) { const k = prog(o, 0.8), lash = k ? Math.sin(Math.min(1, k * 1.25) * P) : 0, open = o.pos && c.dt && Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z) < 4 ? 0.55 : 0.14; o.out = (o.out == null ? open : o.out) + (Math.max(open, lash * 1.7) - (o.out == null ? open : o.out)) * Math.min(1, c.dt * 12);
        o.g.position.set(o.pos.x, 1.35, o.pos.z); const b = Math.max(0, Math.sin(o.ph * 4.8)); o.mass.scale.set(1 + b * 0.035, 1 + b * 0.028, 1 + b * 0.07 + o.flash * 0.08); o.arms.forEach(a => { a.arm.scale.set(Math.min(1, o.out + 0.2), Math.min(1, o.out + 0.2), o.out); a.arm.rotation.x = Math.sin(o.ph * 4 + a.i) * 0.22; a.arm.rotation.y = Math.cos(o.ph * 3.2 + a.i * 2) * 0.24; }); o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 2.8 + i * 2)) * 0.2)); },
      die(o) { const at = fwd(o, 0.35, 1.35); for (let k = 0; k < 22; k++) spark(at.clone().add(V3((Math.random() - 0.5) * 1.8, (Math.random() - 0.6) * 1.6, (Math.random() - 0.5) * 1.8)), 0.8 + Math.random() * 0.6, 0xb0a030); sfx.splat(1.3); } },

    gutsnake: { build: buildGut, hp: 140, score: 280, col: 0xa85a50, rad: 0.34, cry: 'scrape',
      body: o => ({ c: o.under ? V3(o.pos.x, -9, o.pos.z) : fwd(o, -0.25, 0.3), r: o.under ? 0.01 : 0.55 }), weak: o => ({ c: fwd(o, 0.42, o.under ? -9 : 0.34 + (o.rear || 0) * 0.55), r: o.under ? 0.01 : 0.19, dmg: 34 }),
      think(o, c) { o.up = (o.up || 0) + c.dt;
        if (o.st === 'sink') { o.t -= c.dt; if (o.t <= 0) { o.st = 'under'; o.t = 1.6; o.under = true; } }
        else if (o.st === 'under') { o.t -= c.dt; walk(c, 4.2, 2.0, Math.sin(o.ph * 3) * 0.8); if (o.t <= 0) { o.st = 'rise'; o.t = 0.8; o.under = false; sfx.cry('scrape'); } }
        else if (o.st === 'rise') { o.t -= c.dt; if (o.t <= 0) { o.st = 'walk'; o.up = 0; o.cd = 0.3; } }
        else { if (bite(o, c, 1.7, 0.6, 0.55, 11, 1.3)) return; if (o.up > 5.5 || c.dist > 8) { o.st = 'sink'; o.t = 0.7; sfx.cry('slither'); } else walk(c, 2.4, 1.4, Math.sin(o.ph * 2.4) * 0.9); } },
      pose(o, c) { const sunk = o.st === 'sink' ? 1 - o.t / 0.7 : o.st === 'under' ? 1 : o.st === 'rise' ? o.t / 0.8 : 0, k = prog(o, 0.6), strike = k ? Math.sin(k * P) : 0; o.rear = k && k < 0.55 ? Math.sin(k / 0.55 * P) : 0; o.g.position.copy(o.pos);
        o.segs.forEach((s, i) => { const neck = Math.max(0, 1 - i / 6), dive = Math.min(1, Math.max(0, sunk * 1.8 - i * 0.045)); s.position.set(Math.sin(o.ph * 4.2 - i * 0.62) * 0.17 * Math.min(1, i / 3), 0.15 - i * 0.004 + neck * neck * (o.rear * 0.5 + 0.06) - dive * 0.7, 0.26 - i * 0.135 + strike * neck * 0.3); s.rotation.y = Math.cos(o.ph * 4.2 - i * 0.62) * 0.45; });
        o.head.position.set(Math.sin(o.ph * 4.2 + 0.62) * 0.05, 0.22 + o.rear * 0.55 + Math.sin(o.ph * 3) * 0.04 - Math.min(1, sunk * 1.8) * 0.8, 0.42 + strike * 0.5); o.head.rotation.x = o.rear * 0.3 - strike * 0.15; o.head.scale.setScalar(1 + strike * 0.3 + o.flash * 0.08);
        o.hole.visible = sunk > 0.03; o.hole.scale.setScalar(Math.min(1, sunk * 2)); o.hole.rotation.y += c.dt * 4; } },

    queen: { build: buildQueen, hp: 620, score: 900, col: 0x8a0a0c, rad: 0.8, cry: 'suck', top: 1,
      body: o => ({ c: fwd(o, -0.05, 0.55), r: 0.92 }), weak: o => ({ c: fwd(o, 1.2, 0.45 + (o.rear || 0) * 0.7), r: 0.3, dmg: 40 }),
      think(o, c) { o.full = o.full || o.hp;
        if (o.st === 'drain') { o.t -= c.dt; if (c.dist < 2.7) slow(0.2); o.bt -= c.dt; if (o.bt <= 0) { o.bt = 0.55; if (c.dist < 2.7 && c.los) { hurt(9, o.pos.x, o.pos.z); o.hp = Math.min(o.full, o.hp + 35); shake(0.25); sfx.cry('sip'); spark(fwd(o, 1.4, 0.8), 0.9, 0xc01014); } } if (o.t <= 0) { o.st = 'walk'; o.cd = 2.6; } }
        else if (c.los && c.dist < 2.5 && o.cd <= 0) { o.st = 'drain'; o.t = 2.1; o.bt = 0.6; sfx.cry('suck'); } else walk(c, 1.7 * (0.55 + Math.max(0, Math.sin(o.ph * 3.2))), 2.0); },
      pose(o, c) { o.rear = (o.rear || 0) + ((o.st === 'drain' ? 1 : 0) - (o.rear || 0)) * Math.min(1, c.dt * 5); o.g.position.copy(o.pos);
        o.segs.forEach(({ s, k }, i) => { const front = Math.max(0, 1 - k * 2.4); s.position.y = 0.02 + Math.max(0, Math.sin(o.ph * 3.2 - i * 0.62)) * 0.09 * (c.mv ? 1 : 0.25) + o.rear * front * front * 0.75; s.scale.x = 1 + Math.sin(o.ph * 3.2 - i * 0.62) * 0.05; });
        o.head.position.y = 0.42 + o.rear * 0.72; o.head.rotation.x = -o.rear * 0.2 + Math.sin(o.ph * 1.6) * 0.1; o.head.rotation.y = Math.sin(o.ph * 1.1) * 0.2; o.head.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 9)) * 0.09 * o.rear + o.flash * 0.04); o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 2 + i * 2.4)) * 0.14 + o.rear * 0.2)); } },

    mirror: { build: buildMirror, hp: 90, score: 260, col: 0x3a3060, rad: 0.34,
      body: o => ({ c: V3(o.pos.x, 1.3, o.pos.z), r: 0.4 }), weak: o => ({ c: fwd(o, 0.06, 1.76), r: 0.17, dmg: 36 }),
      think(o, c) {   // it does what you did, half a second ago; no voice, only the steps
        const now = o.ph, h = o.hist || (o.hist = []); h.push({ t: now, x: player.pos.x, z: player.pos.z }); while (h.length > 2 && h[1].t <= now - 0.5) h.shift();
        const a = h[0], b = h[1] || h[0], span = Math.max(1e-3, b.t - a.t), px = (b.x - a.x) / span, pz = (b.z - a.z) / span, sp = Math.min(6, Math.hypot(px, pz));
        o.step = (o.step || 0) - c.dt; if ((sp > 1 || c.dist < 9) && o.step <= 0 && c.dist < 12) { o.step = 0.5; sfx.step(0, 0); }
        if (bite(o, c, 1.6, 0.7, 0.6, 12, 1.5, 'snap')) return;
        walk(c, 1.35, 1.2);
        if (c.los && sp > 0.5) { const side = px * -c.tz + pz * c.tx; c.vx += -c.tz * side * 0.9; c.vz += c.tx * side * 0.9; } },   // the sideways part of your step, copied
      pose(o, c) { const d = Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z), k = prog(o, 0.7), grab = k ? Math.sin(k * P) : 0; o.reach = (o.reach || 0) + ((c.dt && d < 3.4 ? 1 : 0) - (o.reach || 0)) * Math.min(1, c.dt * 3);
        o.g.position.copy(o.pos); o.body.position.y = 0.04 + Math.sin(o.ph * 1.8) * 0.04; o.body.rotation.z = Math.sin(o.ph * 1.1) * 0.04; o.trunk.rotation.x = 0.14 + grab * 0.25; o.head.rotation.z = Math.sin(o.ph * 0.9) * 0.25;
        o.arms.forEach(a => { a.a.rotation.x = -o.reach * (1.15 + a.s * 0.12) - grab * 0.45 + Math.sin(o.ph * 2 + a.s) * 0.07; a.a.rotation.z = a.s * 0.05; }); } },

    drowned: { build: buildDrowned, hp: 110, score: 250, col: 0x5a7a60, rad: 0.5, cry: 'gurgle',
      body: o => ({ c: V3(o.pos.x, 0.42, o.pos.z), r: 0.52 }), weak: o => ({ c: fwd(o, 0.46, 0.62), r: 0.18, dmg: 34 }),
      think(o, c) { if (o.st === 'spew') { o.t -= c.dt; if (o.t <= 0) { const from = fwd(o, 0.62, 0.55); for (let k = 0; k < 3; k++) shoot(from.clone().add(V3(0, k * 0.07, 0)), 6.5 + k * 1.1, 5, 0x3a6a4a, waterM, 0.11 - k * 0.018); sfx.cry('vomit'); o.st = 'walk'; o.cd = 2.8; } }
        else { if (bite(o, c, 1.3, 0.6, 0.55, 10, 1.4, 'snap')) return; if (c.los && c.dist > 3 && c.dist < 10 && o.cd <= 0) { o.st = 'spew'; o.t = 0.9; sfx.cry('gurgle'); } else { const haul = Math.max(0, Math.sin(o.ph * 3.4)); walk(c, 2.6 * haul, 1.1); } } },
      pose(o, c) { const k = o.st === 'spew' ? 1 - o.t / 0.9 : 0, h = o.ph * 3.4, b = prog(o, 0.6), l = b ? Math.sin(b * P) : 0; o.g.position.copy(o.pos); o.trunk.rotation.x = -0.35 - k * 0.3 + l * 0.25 + Math.sin(h) * 0.07 * c.mv; o.trunk.scale.setScalar(1 + k * 0.12 + Math.sin(o.ph * 1.4) * 0.015 + o.flash * 0.06); o.head.rotation.x = -k * 0.4 + Math.sin(o.ph * 1.7) * 0.12; o.head.rotation.z = Math.sin(o.ph * 0.9) * 0.25;
        o.arms.forEach(a => { a.a.rotation.x = -l * 0.9 + Math.sin(h + (a.s > 0 ? P : 0)) * 0.4 * c.mv; }); } },

    bell: { build: buildBell, hp: 340, score: 420, col: 0x6a6a40, rad: 0.7, cry: 'bell', top: 2,
      body: o => ({ c: V3(o.pos.x, 0.85, o.pos.z), r: 0.82 }), weak: o => ({ c: fwd(o, 0.72, 0.82 + (o.ring || 0) * 0.3), r: 0.24, dmg: 40 }),
      think(o, c) { o.toll = (o.toll == null ? 2.5 : o.toll) - c.dt;
        if (o.st === 'ring') { o.t -= c.dt; if (o.t < 0.5 && !o.struck) { o.struck = true; sfx.cry('bell'); shake(0.35); E.wake(o, 22); } if (o.t <= 0) { o.st = 'walk'; o.toll = 9; } }
        else { if (bite(o, c, 2.0, 1.0, 0.65, 18, 1.8, 'crunch')) return; if (c.los && c.dist < 14 && o.toll <= 0) { o.st = 'ring'; o.t = 1.3; o.struck = false; } else walk(c, 1.5 * (0.5 + Math.max(0, Math.sin(o.ph * 3))), 1.6); } },
      pose(o, c) { const r = o.st === 'ring' ? 1 - o.t / 1.3 : 0, k = prog(o, 1.0), lift = k ? (k < 0.62 ? k / 0.62 : Math.max(0, 1 - (k - 0.62) * 8)) : 0, sw = r ? Math.sin(r * 24) * (1 - r) : 0; o.ring = r ? 1 : lift; o.g.position.copy(o.pos);
        o.head.rotation.x = -lift * 0.75 + (k > 0.66 ? Math.sin(Math.min(1, (k - 0.66) * 3) * P) * 0.45 : 0) - (r ? Math.sin(r * P) * 0.45 : 0); o.head.rotation.z = sw * 0.5 + Math.sin(o.ph * 1.5) * 0.05; o.tongue.rotation.x = Math.sin(o.ph * 2.6) * 0.15 - lift * 0.5; o.tongue.rotation.z = -sw * 0.9;
        o.body.scale.setScalar(1 + Math.sin(o.ph * 1.5) * 0.012 + o.flash * 0.03); o.legs.forEach(q => { q.l.rotation.x = Math.sin(o.ph * 3 + (q.f > 0 ? 0 : 2) + (q.s > 0 ? P : 0)) * 0.3 * c.mv; }); } },

    angler: { build: buildAngler, hp: 140, score: 280, col: 0xc0d040, rad: 0.6, cry: 'growl',
      body: o => ({ c: V3(o.pos.x, 0.55, o.pos.z), r: 0.65 }), weak: o => ({ c: fwd(o, 0.68, 1.55), r: 0.18, dmg: 36 }),
      think(o, c) { if (o.st === 'lunge') { o.t -= c.dt; if (o.t < 0.45) { c.vx = o.lx * 7; c.vz = o.lz * 7; if (!o.struck && c.dist < 1.5) { o.struck = true; hurt(16, o.pos.x, o.pos.z); sfx.cry('crunch'); shake(0.45); } } if (o.t <= 0) { o.st = 'walk'; o.cd = 2.2; } }
        else if (c.los && c.dist < 3.6 && o.cd <= 0) { o.st = 'lunge'; o.t = 0.95; o.struck = false; o.lx = c.dx / c.dist; o.lz = c.dz / c.dist; sfx.cry('growl'); }
        else if (c.dist < 2 || o.hp < (o.full || o.hp)) walk(c, 1.6, 1.4); },   // it waits in the dark with the light out in front until you come to it
      pose(o, c) { const k = o.st === 'lunge' ? 1 - o.t / 0.95 : 0, d = Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z), want = k ? (k < 0.82 ? 1 : 0) : c.dt && d < 4.5 ? 0.45 : 0.06; o.gape = (o.gape || 0) + (want - (o.gape || 0)) * Math.min(1, c.dt * (k >= 0.82 ? 24 : 6));
        o.g.position.copy(o.pos); o.top.rotation.x = -o.gape * 0.6; o.jaw.rotation.x = o.gape * 0.42; o.stalk.rotation.y = Math.sin(o.ph * 1.3) * 0.22; o.stalk.rotation.x = Math.sin(o.ph * 1.9) * 0.1 - o.gape * 0.15; o.lure.scale.setScalar(1 + Math.sin(o.ph * 4) * 0.14 + o.flash * 0.2); o.body.scale.setScalar(1 + Math.sin(o.ph * 1.2) * 0.015 + o.flash * 0.04); } },

    throne: { build: buildThrone, hp: 1100, score: 1800, col: 0xc0201a, rad: 0, still: 'floor', cry: 'laugh', top: 1,
      body: o => ({ c: V3(o.pos.x, 1.15, o.pos.z), r: 1.02 }), weak: o => ({ c: fwd(o, 0.5, 2.0), r: 0.34, dmg: 38 }),
      think(o, c) { o.full = o.full || o.hp; if (c.dist > 24) return; E.rally(o, 13, c.dt);   // everything near it mends and moves faster
        o.laugh = (o.laugh || 4) - c.dt; if (o.laugh <= 0) { o.laugh = 8 + Math.random() * 4; sfx.cry('laugh'); }
        if (o.st === 'volley') { o.t -= c.dt; if (o.t <= 0) { const from = fwd(o, 0.9, 2.1); for (const s of [-1, 0, 1]) shoot(from.clone().add(V3(Math.cos(o.yaw) * s * 0.55, -Math.abs(s) * 0.25, -Math.sin(o.yaw) * s * 0.55)), 8 - Math.abs(s), 11, 0xd02818, coreM, 0.17); sfx.spit(); o.st = 'walk'; o.cd = 3; } }
        else { if (bite(o, c, 2.7, 1.0, 0.6, 20, 1.6, 'crunch')) return; if (c.los && c.dist < 20 && o.cd <= 0) { o.st = 'volley'; o.t = 1.2; sfx.charge(); } } },
      pose(o, c) { o.g.position.copy(o.pos); const ch = o.st === 'volley' ? 1 - o.t / 1.2 : 0, k = prog(o, 1.0), lift = k ? (k < 0.55 ? k / 0.55 : Math.max(0, 1 - (k - 0.55) * 7)) : 0;
        o.torso.rotation.x = -ch * 0.14 + (k > 0.6 ? Math.sin(Math.min(1, (k - 0.6) / 0.4) * P) * 0.24 : 0) + Math.sin(o.ph * 0.9) * 0.02; o.head.rotation.y = Math.sin(o.ph * 0.5) * 0.25; o.head.rotation.z = Math.sin(o.ph * 0.8) * 0.08; o.core.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 3.4)) * 0.18 + ch * 0.6 + o.flash * 0.25);
        o.arms.forEach(a => { a.a.rotation.x = -lift * 1.5 - ch * 0.5 + Math.sin(o.ph * 1.2 + a.s) * 0.05; }); o.tents.forEach(({ t, i }) => { t.rotation.y = Math.sin(o.ph * 1.6 + i * 1.3) * 0.3; t.rotation.z = Math.sin(o.ph * 1.1 + i * 2) * 0.16; }); } },

    firstborn: { build: buildFirst, hp: 560, score: 1000, col: 0xa89a28, rad: 0.65, top: 1,
      body: o => ({ c: V3(o.pos.x, 0.68, o.pos.z), r: 0.72 }), weak: o => ({ c: fwd(o, 0.85, 0.62), r: 0.24, dmg: 40 }),
      think(o, c) { if (!o.hello && c.los && c.dist < 14) { o.hello = true; o.st = 'roar'; o.t = 1.1; sfx.roar(false, 1.5); shake(0.3); }
        if (o.st === 'roar') { o.t -= c.dt; if (o.t <= 0) { o.st = 'charge'; o.t = 1.5; o.struck = false; o.lx = c.dx / c.dist; o.lz = c.dz / c.dist; } }
        else if (o.st === 'charge') { o.t -= c.dt; c.vx = o.lx * 7.2; c.vz = o.lz * 7.2; if (!o.struck && c.dist < 1.6) { o.struck = true; hurt(20, o.pos.x, o.pos.z); sfx.cry('crunch'); shake(0.55); } if (o.t <= 0 || (o.struck && c.dist > 2.5)) { o.st = 'walk'; o.cd = 3.5; } }
        else { if (o.biting = bite(o, c, 1.7, 0.55, 0.55, 12, 1.0, 'snap')) return; if (c.los && c.dist > 4 && c.dist < 14 && o.cd <= 0) { o.st = 'roar'; o.t = 0.9; sfx.roar(false, 1.5); } else walk(c, 2.7, 1.3); } },
      pose(o, c) { const r = o.st === 'roar' ? Math.sin((1 - Math.max(0, o.t) / 1.1) * P) : 0, ch = o.st === 'charge' ? 1 : 0, k = prog(o, 0.55), l = k ? Math.sin(k * P) : 0, g = o.ph * (ch ? 19 : 9); o.g.position.copy(o.pos); o.body.rotation.x = -r * 0.2 + ch * 0.08; o.body.position.y = Math.abs(Math.sin(g)) * 0.05 * c.mv; o.body.position.z = l * 0.22;
        o.head.rotation.x = -r * 0.45 + ch * 0.15 + Math.sin(o.ph * 2) * 0.06; o.jaw.rotation.x = 0.16 + r * 0.6 + l * 0.55 + ch * 0.3; o.legs.forEach(q => { q.l.rotation.x = Math.sin(g + q.i * 2.1 + (q.s > 0 ? P : 0)) * 0.42 * c.mv; }); o.sacs.forEach((q, i) => q.scale.setScalar(1 + Math.max(0, Math.sin(o.ph * 3 + i * 2)) * 0.12 + r * 0.3 + o.flash * 0.1)); } },
  };
  return kinds;
}
