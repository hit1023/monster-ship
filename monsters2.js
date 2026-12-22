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

    herd: { build: buildHerd, hp: 40, score: 130, col: 0x7a6a30, rad: 0.34, cry: 'howl',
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
  };
  return kinds;
}
