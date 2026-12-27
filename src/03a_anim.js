// ============================================================================
// SANCTUM OF ASH - 03a_anim.js
// Core Procedural Animation Engine
//   - Second-order dynamics spring-damper (t3ssel8r pole-clamped integrator)
//   - 3D weapon-tip smear ribbon ring-buffer (12 tracks x 10 samples)
//   - Hero pose evaluator: asymmetric distance-driven gait, tucked dodge roll,
//     parabolic airborne skills, all 18 class skill choreographies,
//     upper/lower body blending, directional hit recoil, secondary cloak
//   - Town NPC evaluator: Blacksmith Garrick, Apothecary Lyra, Elder Aldric
// ZERO per-frame allocations in every hot path.
//
// RENDERER INTEGRATION CONTRACT (03_renderer.js):
//   Hero root:  translate(x, y + rootYOff, z), rotate(rootPitch, angle + rootYawOff, rootRoll),
//               scale(stretchXZ, squashY, stretchXZ) * baseScale  (pivot at feet)
//   Pelvis:     mulTRS(pelvisX, pelvisY, pelvisZ, pelvisRx, pelvisRy, pelvisRz)  (pelvisY ~0.88 standing)
//   Legs:       hipRx/Ry/Rz at +/-hipX, kneeRx at -0.43
//   Spine:      mulTRS(0, 0.06, 0, spineRx, spineRy, spineRz)  -> head at 0.505 (0.465 mage)
//   Arms:       shoulder mulTRS(+/-shX, shY, 0, ShRx, ShRy, ShRz) -> elbow mulTRS(0, -0.30, 0, ElbRx, 0, ElbRz)
//   Weapon:     ABSOLUTE local transform: mulTRS(wepOffX, wepOffY, wepOffZ, wepRx, wepRy, wepRz)
//               (when pose.bowInLeftHand is true the bow mesh lives on the LEFT forearm wrist,
//                right hand is the free string/draw hand; same wep* transform applies)
//   Shield:     ABSOLUTE local rotation: shieldRx, shieldRy, shieldRz (base 0.65, 0.46, -0.06)
//   Cloak:      cape pitch = pose.cloakRx, cape side roll = pose.cloakRz
//   Flags:      pose.isSwingTrailActive / pose.trailColorHint drive pushWeaponTrailSample();
//               pose.trailColorHint is a shared read-only [r,g,b] palette array.
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const PI = Math.PI;
  const TAU = PI * 2;

  // --------------------------------------------------------------------------
  // Scalar math helpers (all primitive, allocation-free)
  // --------------------------------------------------------------------------
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function fin(v, fb) { return (typeof v === 'number' && isFinite(v)) ? v : fb; }
  function sat(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sstep(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function seg(p, a, b) { return sat((p - a) / (b - a)); }
  function wrapPi(a) {
    a = (a + PI) % TAU;
    if (a < 0) a += TAU;
    return a - PI;
  }

  // --------------------------------------------------------------------------
  // 1) STABLE SECOND-ORDER DYNAMICS SPRING
  //    k1 = z / (PI * f), k2 = 1 / ((2*PI*f)^2), k3 = (r * z) / (2*PI*f)
  //    Pole-clamped k2Stable guarantees stability at ANY framerate.
  // --------------------------------------------------------------------------
  function createSpring(f, z, r, x0) {
    f = fin(f, 2); if (f < 0.01) f = 0.01;
    z = fin(z, 0.8); if (z < 0.001) z = 0.001;
    r = fin(r, 1); if (r <= 0) r = 1;
    const w = TAU * f;
    const k1 = z / (PI * f);
    const k2 = 1 / (w * w);
    const k3 = (r * z) / w;
    return { f: f, z: z, r: r, k1: k1, k2: k2, k3: k3, x: fin(x0, 0), y: 0 };
  }

  function stepSpring(s, dt, x) {
    dt = fin(dt, 0.016);
    if (dt < 0.0001) dt = 0.0001; else if (dt > 0.05) dt = 0.05;
    if (!isFinite(x)) x = s.x;
    // Effective damping: kd = k1/2 + k3 = k1*(1 + r)/2, so frequency is exactly
    // f Hz, response r=1 with z=1 is critically damped, r<1 bounces, r>1 is sluggish.
    const kd = 0.5 * s.k1 + s.k3;
    const kc = kd > s.k1 ? kd : s.k1;
    // pole-clamped k2Stable: never explodes at any framerate / low damping
    let k2s = s.k2;
    const a = dt * dt * 0.5 + dt * kc * 0.5;
    if (a > k2s) k2s = a;
    const b = dt * kc;
    if (b > k2s) k2s = b;
    // semi-implicit Euler on: k2*x'' = (target - x) - kd*x'
    s.y += ((x - s.x) - s.y * kd) * dt / k2s;
    s.x += s.y * dt;
    if (!isFinite(s.x)) { s.x = fin(x, 0); s.y = 0; }
    if (!isFinite(s.y)) s.y = 0;
    return s.x;
  }

  // Shortest-arc angular spring (target unwrapped to nearest equivalent angle)
  function stepSpringAngle(s, dt, targetAngle) {
    if (!isFinite(targetAngle)) targetAngle = s.x;
    let delta = targetAngle - s.x;
    delta -= Math.round(delta / TAU) * TAU;
    const unwrapped = s.x + delta;
    stepSpring(s, dt, unwrapped);
    // keep stored angle within +/-PI of target (identical orientation, bounded magnitude)
    let rel = s.x - targetAngle;
    rel -= Math.round(rel / TAU) * TAU;
    s.x = targetAngle + rel;
    return s.x;
  }

  // --------------------------------------------------------------------------
  // 2) 3D WEAPON TIP SMEAR RIBBON RING-BUFFER
  //    Up to 12 tracks, 10 pre-allocated samples each. Samples age & fade over
  //    0.16s. getActiveTrails() returns reused views ordered oldest -> newest.
  // --------------------------------------------------------------------------
  const TRAIL_MAX_TRACKS = 12;
  const TRAIL_MAX_SAMPLES = 10;
  const TRAIL_LIFE = 0.16;
  const TRAIL_MIN_MOVE = 0.022;

  const trailTracks = [];
  const trailViews = [];
  const activeTrails = [];
  const trailOwnerMap = new WeakMap();
  let trailFrameSeq = 0;
  let trailSerial = 0;

  for (let t = 0; t < TRAIL_MAX_TRACKS; t++) {
    const samples = [];
    for (let i = 0; i < TRAIL_MAX_SAMPLES; i++) {
      samples.push({ bx: 0, by: 0, bz: 0, tx: 0, ty: 0, tz: 0, age: 0, maxAge: TRAIL_LIFE });
    }
    trailTracks.push({
      owner: null, hasOwner: false, active: false, wasActive: false, fading: false,
      samples: samples, start: 0, len: 0,
      color: [1, 1, 1],
      lastTx: 0, lastTy: 0, lastTz: 0, lastBx: 0, lastBy: 0, lastBz: 0,
      lastAgedFrame: -1, stamp: 0
    });
    trailViews.push({ samples: new Array(TRAIL_MAX_SAMPLES), count: 0, color: [1, 1, 1] });
  }

  function releaseTrack(tr) {
    if (tr.hasOwner) {
      if (tr.owner && (typeof tr.owner === 'object' || typeof tr.owner === 'function')) {
        const idx = trailOwnerMap.get(tr.owner);
        const selfIdx = trailTracks.indexOf(tr);
        if (idx === selfIdx) trailOwnerMap.delete(tr.owner);
      }
    }
    tr.owner = null; tr.hasOwner = false; tr.active = false; tr.wasActive = false; tr.fading = false;
    tr.start = 0; tr.len = 0; tr.lastAgedFrame = -1;
  }

  function claimTrack(i, entity) {
    const tr = trailTracks[i];
    releaseTrack(tr);
    tr.owner = entity; tr.hasOwner = true;
    tr.stamp = ++trailSerial;
    tr.lastAgedFrame = trailFrameSeq;
    if (entity && (typeof entity === 'object' || typeof entity === 'function')) trailOwnerMap.set(entity, i);
  }

  function findOrClaimTrack(entity) {
    const isObj = !!entity && (typeof entity === 'object' || typeof entity === 'function');
    if (isObj) {
      const idx = trailOwnerMap.get(entity);
      if (idx !== undefined) {
        const tr = trailTracks[idx];
        if (tr.hasOwner && tr.owner === entity) return tr;
      }
    }
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      if (tr.hasOwner && tr.owner === entity) return tr;
    }
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      if (!tr.hasOwner) { claimTrack(i, entity); return tr; }
    }
    // all tracks owned: recycle the least-recently-pushed inactive track
    let best = -1, bestStamp = Infinity;
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      if (!tr.hasOwner || tr.len === 0) { if (tr.stamp < bestStamp) { bestStamp = tr.stamp; best = i; } }
    }
    if (best >= 0) { claimTrack(best, entity); return trailTracks[best]; }
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      if (!tr.active && tr.stamp < bestStamp) { bestStamp = tr.stamp; best = i; }
    }
    if (best < 0) best = 0;
    claimTrack(best, entity);
    return trailTracks[best];
  }

  function ageTrack(tr, dt) {
    const len = tr.len;
    if (len > 0) {
      let drop = 0;
      for (let i = 0; i < len; i++) {
        const s = tr.samples[(tr.start + i) % TRAIL_MAX_SAMPLES];
        s.age += dt;
        if (s.age >= s.maxAge) drop = i + 1;
      }
      if (drop > 0) {
        tr.start = (tr.start + drop) % TRAIL_MAX_SAMPLES;
        tr.len = len - drop;
      }
    }
    if (tr.len === 0 && !tr.active && tr.fading) tr.fading = false;
    if (tr.len === 0 && !tr.active && tr.hasOwner) releaseTrack(tr);
  }

  function beginFrame(dt, timeVal) {
    frameDt = clamp(fin(dt, 1 / 60), 0.001, 0.05);
    frameTime = fin(timeVal, 0);
    trailFrameSeq++;
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      ageTrack(tr, frameDt);
      tr.lastAgedFrame = trailFrameSeq;
    }
  }

  function pushWeaponTrailSample(entity, bx, by, bz, tx, ty, tz, colorRGB, active) {
    if (entity === null || entity === undefined) return;
    bx = fin(bx, 0); by = fin(by, 0); bz = fin(bz, 0);
    tx = fin(tx, 0); ty = fin(ty, 0); tz = fin(tz, 0);
    const tr = findOrClaimTrack(entity);
    if (!tr) return;
    if (tr.lastAgedFrame !== trailFrameSeq) {
      ageTrack(tr, frameDt);
      tr.lastAgedFrame = trailFrameSeq;
    }
    tr.stamp = ++trailSerial;
    if (colorRGB && colorRGB.length >= 3) {
      tr.color[0] = fin(colorRGB[0], 1);
      tr.color[1] = fin(colorRGB[1], 1);
      tr.color[2] = fin(colorRGB[2], 1);
    }
    if (active) {
      if (!tr.wasActive && tr.len > 0) {
        // re-engaged before old tail faded: keep samples but refresh lifetimes
        for (let i = 0; i < tr.len; i++) {
          const s = tr.samples[(tr.start + i) % TRAIL_MAX_SAMPLES];
          if (s.maxAge < TRAIL_LIFE) s.maxAge = TRAIL_LIFE;
        }
      }
      tr.wasActive = true;
      tr.active = true;
      tr.fading = false;
      // teleport guard: reset ribbon if the weapon jumped across the world
      if (tr.len > 0) {
        const jx = tx - tr.lastTx, jy = ty - tr.lastTy, jz = tz - tr.lastTz;
        if (jx * jx + jy * jy + jz * jz > 12.25) tr.len = 0;
      }
      let add = true;
      if (tr.len > 0) {
        const dx = tx - tr.lastTx, dy = ty - tr.lastTy, dz = tz - tr.lastTz;
        const ex = bx - tr.lastBx, ey = by - tr.lastBy, ez = bz - tr.lastBz;
        const tipMove2 = dx * dx + dy * dy + dz * dz;
        const baseMove2 = ex * ex + ey * ey + ez * ez;
        // micro-jitter filter: follow with newest sample instead of spamming the buffer
        if (tipMove2 < TRAIL_MIN_MOVE * TRAIL_MIN_MOVE && baseMove2 < 0.0012) {
          add = false;
          const ns = tr.samples[(tr.start + tr.len - 1) % TRAIL_MAX_SAMPLES];
          ns.tx = tx; ns.ty = ty; ns.tz = tz;
          ns.bx = bx; ns.by = by; ns.bz = bz;
        }
      }
      if (add) {
        let idx;
        if (tr.len < TRAIL_MAX_SAMPLES) {
          idx = (tr.start + tr.len) % TRAIL_MAX_SAMPLES;
          tr.len++;
        } else {
          idx = tr.start;
          tr.start = (tr.start + 1) % TRAIL_MAX_SAMPLES;
        }
        const s = tr.samples[idx];
        s.bx = bx; s.by = by; s.bz = bz;
        s.tx = tx; s.ty = ty; s.tz = tz;
        s.age = 0; s.maxAge = TRAIL_LIFE;
      }
      tr.lastTx = tx; tr.lastTy = ty; tr.lastTz = tz;
      tr.lastBx = bx; tr.lastBy = by; tr.lastBz = bz;
    } else {
      if (tr.active) {
        // release: existing samples finish fading within TRAIL_LIFE (0.16s)
        for (let i = 0; i < tr.len; i++) {
          const s = tr.samples[(tr.start + i) % TRAIL_MAX_SAMPLES];
          const cap = s.age + TRAIL_LIFE;
          if (s.maxAge > cap) s.maxAge = cap;
        }
        tr.fading = true;
      }
      tr.active = false;
      tr.wasActive = false;
      if (tr.len === 0) releaseTrack(tr);
    }
  }

  function getActiveTrails() {
    activeTrails.length = 0;
    for (let i = 0; i < TRAIL_MAX_TRACKS; i++) {
      const tr = trailTracks[i];
      const view = trailViews[i];
      if (tr.len < 2) { view.count = 0; continue; }
      const len = tr.len;
      for (let k = 0; k < len; k++) view.samples[k] = tr.samples[(tr.start + k) % TRAIL_MAX_SAMPLES];
      view.count = len;
      view.color[0] = tr.color[0]; view.color[1] = tr.color[1]; view.color[2] = tr.color[2];
      activeTrails.push(view);
    }
    return activeTrails;
  }

  // --------------------------------------------------------------------------
  // 3) PER-ENTITY RIG (WeakMap of pre-allocated springs & motion trackers)
  // --------------------------------------------------------------------------
  let frameDt = 1 / 60;
  let frameTime = 0;
  const rigMap = new WeakMap();

  function createRig() {
    return {
      // --- control / blend springs ---
      speedBlend: createSpring(6, 0.9, 0.9, 0),
      leanPitch: createSpring(6, 0.88, 0.85, 0),
      bankRoll: createSpring(6.5, 0.85, 0.82, 0),
      dodgeBlend: createSpring(5.5, 0.9, 0.9, 0),
      airborneBlend: createSpring(10, 0.88, 0.85, 0),
      whirlBlend: createSpring(8, 0.9, 0.9, 0),
      hitstopFreeze: createSpring(14, 1.0, 0.95, 0),
      recoilX: createSpring(9, 0.55, 0.50, 0),
      recoilZ: createSpring(9, 0.55, 0.50, 0),
      // --- pelvis / legs ---
      pelvisY: createSpring(10.5, 0.82, 0.76, 0.88),
      pelvisX: createSpring(10, 0.85, 0.80, 0),
      pelvisZ: createSpring(10, 0.85, 0.80, 0),
      pelvisRx: createSpring(10, 0.84, 0.78, 0.02),
      pelvisRy: createSpring(10.5, 0.82, 0.76, 0),
      pelvisRz: createSpring(10, 0.84, 0.78, 0),
      lHipRx: createSpring(12.5, 0.86, 0.80, -0.06),
      lHipRy: createSpring(11, 0.85, 0.80, -0.04),
      lHipRz: createSpring(11, 0.85, 0.80, 0.05),
      lKneeRx: createSpring(12.5, 0.86, 0.80, 0.10),
      rHipRx: createSpring(12.5, 0.86, 0.80, 0.04),
      rHipRy: createSpring(11, 0.85, 0.80, 0.06),
      rHipRz: createSpring(11, 0.85, 0.80, -0.05),
      rKneeRx: createSpring(12.5, 0.86, 0.80, 0.08),
      // --- spine ---
      spinePitch: createSpring(11, 0.84, 0.76, 0.035),
      spineYaw: createSpring(11.5, 0.80, 0.72, 0),
      spineRoll: createSpring(11, 0.84, 0.76, 0),
      // --- head ---
      headPitch: createSpring(9, 0.85, 0.80, 0),
      headYaw: createSpring(9, 0.85, 0.80, 0),
      headRoll: createSpring(9, 0.85, 0.80, 0),
      // --- arms ---
      rShRx: createSpring(12, 0.80, 0.72, -0.30),
      rShRy: createSpring(12, 0.80, 0.72, 0.06),
      rShRz: createSpring(12, 0.80, 0.72, -0.22),
      rElbRx: createSpring(12, 0.82, 0.74, -0.70),
      rElbRz: createSpring(11, 0.85, 0.80, 0),
      lShRx: createSpring(12, 0.80, 0.72, -0.30),
      lShRy: createSpring(12, 0.80, 0.72, -0.06),
      lShRz: createSpring(12, 0.80, 0.72, 0.16),
      lElbRx: createSpring(12, 0.82, 0.74, -0.60),
      lElbRz: createSpring(11, 0.85, 0.80, 0),
      // --- weapon / shield ---
      wepRx: createSpring(12, 0.80, 0.72, 1.78),
      wepRy: createSpring(12, 0.80, 0.72, 0.04),
      wepRz: createSpring(12, 0.80, 0.72, 0.14),
      wepOffX: createSpring(11, 0.85, 0.80, 0),
      wepOffY: createSpring(11, 0.85, 0.80, -0.264),
      wepOffZ: createSpring(11, 0.85, 0.80, 0.018),
      shieldRx: createSpring(11, 0.82, 0.76, 1.22),
      shieldRy: createSpring(11, 0.82, 0.76, 0.48),
      shieldRz: createSpring(11, 0.82, 0.76, -0.04),
      // --- secondary cloth ---
      cloakRx: createSpring(4.0, 0.45, 0.55, 0.10),
      cloakRz: createSpring(3.4, 0.42, 0.50, 0),
      // --- motion telemetry / accumulators ---
      hasPrevVel: false, prevVx: 0, prevVz: 0,
      accFwd: 0, accRight: 0,
      prevYaw: 0, yawRate: 0,
      stridePhase: 0, phaseBias: 0, extLive: false, hasLastRunCycle: false, lastRunCycle: 0,
      whirlSpin: 0, dodgeAngle: 0, vaultAngle: 0, lastAirP: 0, airKind: 3,
      landPulse: 0, wasDodge: false, wasAir: false,
      hitFwd: 0, hitRight: 0,
      prevHitImpulse: 0, prevFlinch: 0, prevHitFlash: 0
    };
  }

  function ensureRig(entity) {
    if (!entity || (typeof entity !== 'object' && typeof entity !== 'function')) return null;
    let rig = rigMap.get(entity);
    if (!rig) { rig = createRig(); rigMap.set(entity, rig); }
    return rig;
  }

  function resetRig(entity) {
    if (!entity || typeof entity !== 'object') return null;
    const rig = createRig();
    rigMap.set(entity, rig);
    return rig;
  }

  // --------------------------------------------------------------------------
  // Shared pose outputs, scratch targets & action descriptor (reused, zero-alloc)
  // --------------------------------------------------------------------------
  const heroPose = {
    rootPitch: 0, rootYawOff: 0, rootRoll: 0, rootYOff: 0, squashY: 1, stretchXZ: 1,
    pelvisX: 0, pelvisY: 0.88, pelvisZ: 0, pelvisRx: 0, pelvisRy: 0, pelvisRz: 0,
    lHipRx: 0, lHipRy: 0, lHipRz: 0, lKneeRx: 0,
    rHipRx: 0, rHipRy: 0, rHipRz: 0, rKneeRx: 0,
    spineRx: 0, spineRy: 0, spineRz: 0,
    headRx: 0, headRy: 0, headRz: 0,
    rShRx: 0, rShRy: 0, rShRz: 0, rElbRx: 0, rElbRz: 0,
    lShRx: 0, lShRy: 0, lShRz: 0, lElbRx: 0, lElbRz: 0,
    wepRx: 1.78, wepRy: 0.04, wepRz: 0.14, wepOffX: 0, wepOffY: -0.264, wepOffZ: 0.018,
    bowInLeftHand: false,
    shieldRx: 1.22, shieldRy: 0.48, shieldRz: -0.04,
    cloakRx: 0.1, cloakRz: 0,
    isSwingTrailActive: false, trailColorHint: null
  };

  const POSE_NUM_KEYS = [
    'rootPitch', 'rootYawOff', 'rootRoll', 'rootYOff', 'squashY', 'stretchXZ',
    'pelvisX', 'pelvisY', 'pelvisZ', 'pelvisRx', 'pelvisRy', 'pelvisRz',
    'lHipRx', 'lHipRy', 'lHipRz', 'lKneeRx', 'rHipRx', 'rHipRy', 'rHipRz', 'rKneeRx',
    'spineRx', 'spineRy', 'spineRz', 'headRx', 'headRy', 'headRz',
    'rShRx', 'rShRy', 'rShRz', 'rElbRx', 'rElbRz', 'lShRx', 'lShRy', 'lShRz', 'lElbRx', 'lElbRz',
    'wepRx', 'wepRy', 'wepRz', 'wepOffX', 'wepOffY', 'wepOffZ',
    'shieldRx', 'shieldRy', 'shieldRz', 'cloakRx', 'cloakRz'
  ];

  function sanitizeHeroPose(pose) {
    for (let i = 0; i < POSE_NUM_KEYS.length; i++) {
      const k = POSE_NUM_KEYS[i];
      const v = pose[k];
      if (typeof v !== 'number' || !isFinite(v)) pose[k] = 0;
    }
    if (pose.squashY === 0) pose.squashY = 0.72;
    if (pose.stretchXZ === 0) pose.stretchXZ = 1;
    pose.bowInLeftHand = !!pose.bowInLeftHand;
    pose.isSwingTrailActive = !!pose.isSwingTrailActive;
  }

  // Target scratch (all numeric channels written every frame before use)
  const T = {
    rootPitchAdd: 0, rootRollAdd: 0, rootYOff: 0, rootYawAdd: 0, squashAdd: 0, stretchAdd: 0,
    pelvisX: 0, pelvisY: 0.88, pelvisZ: 0, pelvisRx: 0.02, pelvisRy: 0, pelvisRz: 0,
    lHipRx: -0.06, lHipRy: -0.04, lHipRz: 0.05, lKneeRx: 0.10,
    rHipRx: 0.04, rHipRy: 0.06, rHipRz: -0.05, rKneeRx: 0.08,
    spineRx: 0.035, spineRy: 0, spineRz: 0,
    headRx: 0, headRy: 0, headRz: 0,
    rShRx: -0.26, rShRy: 0.06, rShRz: -0.22, rElbRx: -0.66, rElbRz: 0,
    lShRx: -0.24, lShRy: -0.06, lShRz: 0.18, lElbRx: -0.60, lElbRz: 0,
    wepRx: 1.78, wepRy: 0.04, wepRz: 0.14, wepOffX: 0, wepOffY: -0.264, wepOffZ: 0.018,
    shieldRx: 1.22, shieldRy: 0.48, shieldRz: -0.04,
    cloakRx: 0, cloakRz: 0,
    swingTrail: 0, trailColor: null, bowLeft: false, legLock: 0
  };

  // Action descriptor (reused)
  const ACT = { kind: 0, id: '', p: 0, combo: 0, air: false };
  const EMPTY_OBJ = {};
  const NPC_KEYS = ['pelvisY', 'pelvisRz', 'spineRx', 'spineRy', 'spineRz', 'headRx', 'headRy', 'headRz', 'rShRx', 'rShRy', 'rShRz', 'rElbRx', 'lShRx', 'lShRy', 'lShRz', 'lElbRx', 'wepRx', 'wepRy', 'wepRz', 'hammerStrikeFlash'];

  // 18 class skill ids
  const SKILL_IDS = {
    w_cleave: 1, w_whirlwind: 1, w_leap: 1, w_warcry: 1, w_seismic: 1, w_avatar: 1,
    a_shot: 1, a_volley: 1, a_vault: 1, a_rail: 1, a_trap: 1, a_rain: 1,
    m_bolt: 1, m_lightning: 1, m_blink: 1, m_frostnova: 1, m_meteor: 1, m_tempest: 1
  };

  // Trail colors (pre-allocated, treated as read-only by renderer)
  const COL_STEEL = [1.0, 0.88, 0.62];
  const COL_GOLD = [1.0, 0.74, 0.36];
  const COL_EMBER = [1.0, 0.50, 0.16];
  const COL_FIRE = [1.0, 0.40, 0.10];
  const COL_AVATAR = [1.0, 0.44, 0.10];
  const COL_FROST = [0.48, 0.88, 1.0];
  const COL_LIGHTNING = [0.72, 0.90, 1.0];
  const COL_ARCANE = [0.58, 0.84, 1.0];
  const COL_BLINK = [0.64, 0.58, 1.0];

  // Target blend helpers ------------------------------------------------------
  // bl: 3-key blend  base -> windup (w) -> strike (s) scaled by recovery (rec)
  function bl(key, wv, sv, w, s, rec) {
    const b = T[key];
    T[key] = b + (1 - rec) * (w * (wv - b) + s * (sv - wv));
  }
  // mixTo: lerp current target toward val by k
  function mixTo(key, val, k) {
    if (k > 0.0005) {
      const b = T[key];
      T[key] = b + (val - b) * k;
    }
  }

  // --------------------------------------------------------------------------
  // Action resolution
  // --------------------------------------------------------------------------
  function resolveAction(hero, rig, dt, anim, animState, cid) {
    const comboRaw = (anim && isFinite(anim.comboStep)) ? anim.comboStep : (isFinite(hero.attackCombo) ? hero.attackCombo : 0);
    ACT.combo = ((Math.floor(comboRaw) % 3) + 3) % 3;
    ACT.air = false; ACT.id = ''; ACT.p = 0;

    let id = hero.activeSkillId || hero.activeSkill || hero.castSkillId || (anim && anim.skillId) || '';
    if (typeof id !== 'string') id = '';
    if (id && !SKILL_IDS[id]) id = '';

    // dead
    if (animState === 'dead' || (hero.hp !== undefined && hero.hp <= 0 && hero.isPreview !== true)) {
      ACT.kind = 6; ACT.id = 'dead'; ACT.p = 0; return;
    }

    // acrobatic dodge roll
    const dodgeT = fin(hero.dodgeTimer, 0);
    const dodgeProg = fin(hero.dodgeRollProgress, 0);
    if (dodgeT > 0 || (animState === 'dodge' && dodgeProg > 0.001)) {
      const dur = fin(hero.dodgeDuration, 0.24);
      let p;
      if (dodgeT > 0 && dur > 0) p = 1 - dodgeT / dur;
      else p = dodgeProg;
      ACT.kind = 2; ACT.id = 'dodge'; ACT.p = clamp(fin(p, 0), 0, 1);
      return;
    }

    // airborne parabolic skills
    const airT = fin(hero.airborneTimer, 0);
    if (airT > 0 || animState === 'leap' || animState === 'vault') {
      let sid = id;
      if (/vault/i.test(sid) || animState === 'vault') sid = 'a_vault';
      else if (/leap/i.test(sid) || animState === 'leap') sid = 'w_leap';
      else if (!sid) sid = (cid === 'archer') ? 'a_vault' : 'w_leap';
      const isVault = sid === 'a_vault';
      ACT.kind = isVault ? 4 : 3;
      ACT.id = sid;
      let dur = fin(hero.airborneDuration, 0);
      if (dur <= 0) dur = fin(hero.skillAnimDuration, 0);
      if (dur <= 0) dur = fin(hero.airDuration, 0);
      if (dur <= 0) dur = fin(hero.jumpDuration, 0);
      if (dur <= 0) dur = fin(hero.attackDuration, 0);
      if (dur <= 0) dur = isVault ? 0.56 : 0.72;
      let p = fin(hero.airborneProgress, -1);
      if (p < 0) p = fin(hero.skillAnimProgress, -1);
      if (p < 0) p = (airT > 0) ? (1 - airT / dur) : 0;
      ACT.p = clamp(p, 0, 1);
      ACT.air = true;
      return;
    }

    // sustained whirlwind spin
    const wwT = Math.max(fin(hero.whirlwindTime, 0), fin(hero.whirlwindTimer, 0));
    const wwSt = fin(hero.skillAnimTimer, 0), wwSd = fin(hero.skillAnimDuration, 0);
    if (wwT > 0 || animState === 'whirlwind' || (id === 'w_whirlwind' && wwSt > 0 && wwSd > 0)) {
      ACT.kind = 5; ACT.id = 'w_whirlwind';
      ACT.p = (id === 'w_whirlwind' && wwSt > 0 && wwSd > 0) ? clamp(1 - wwSt / wwSd, 0, 1) : 0.5;
      return;
    }

    // explicit skill id with timers / progress
    if (id) {
      let p = fin(hero.skillAnimProgress, -1);
      if (p < 0) p = fin(hero.skillProgress, -1);
      let st = fin(hero.skillAnimTimer, 0), sd = fin(hero.skillAnimDuration, 0);
      if (st <= 0) st = fin(hero.skillTimer, 0);
      if (sd <= 0) sd = fin(hero.skillDuration, 0);
      if (p < 0 && st > 0 && sd > 0) p = 1 - st / sd;
      if (p < 0) {
        const at = fin(hero.attackTimer, 0), ad = fin(hero.attackDuration, 0.28);
        if (at > 0 && ad > 0) p = 1 - at / ad;
      }
      if (p < 0) p = (anim && fin(anim.swingProgress, 0) > 0) ? anim.swingProgress : 0;
      p = clamp(fin(p, 0), 0, 1);
      if (p > 0.0005 || st > 0 || fin(hero.attackTimer, 0) > 0) {
        if (id === 'w_leap') { ACT.kind = 3; ACT.id = id; ACT.p = p; ACT.air = true; return; }
        if (id === 'a_vault') { ACT.kind = 4; ACT.id = id; ACT.p = p; ACT.air = true; return; }
        ACT.kind = 1; ACT.id = id; ACT.p = p;
        return;
      }
    }

    // legacy fallback: attackTimer / anim state without an explicit skill id
    const atkTimer = Math.max(fin(hero.attackTimer, 0), fin(anim && anim.timer, 0));
    if (atkTimer > 0 || animState === 'attack' || animState === 'cast') {
      const ad = fin(hero.attackDuration, 0.28) || 0.28;
      let p;
      if (atkTimer > 0) p = 1 - atkTimer / ad;
      else if (anim && fin(anim.swingProgress, 0) > 0) p = anim.swingProgress;
      else p = fin(hero.attackPhase, 0);
      p = clamp(fin(p, 0), 0, 1);
      if (p > 0.0005 && p < 0.9995) {
        ACT.kind = 1;
        ACT.id = (cid === 'archer') ? 'a_shot' : (cid === 'mage') ? 'm_bolt' : 'w_cleave';
        ACT.p = p;
        return;
      }
    }

    ACT.kind = 0; ACT.id = ''; ACT.p = 0;
  }

  // --------------------------------------------------------------------------
  // Directional hit recoil trigger
  // hitDirX / hitDirZ = world-space push direction of the blow (attacker -> hero)
  // hitImpulse = scalar magnitude. Rising edges of hitImpulse / hitFlinch /
  // anim.hitFlash (re)trigger the recoil impulse; it decays on its own so the
  // hero recovers even if combat forgets to zero the fields.
  // --------------------------------------------------------------------------
  function updateHitRecoil(hero, rig, dt, sinA, cosA, anim) {
    const imp = Math.max(0, fin(hero.hitImpulse, 0));
    const flinch = Math.max(0, fin(hero.hitFlinch, 0));
    const flash = Math.max(0, fin(hero.hitFlash, fin(anim && anim.hitFlash, 0)));
    const risingImp = imp > rig.prevHitImpulse + 0.02;
    const risingFlinch = flinch > rig.prevFlinch + 0.08;
    const risingFlash = flash > rig.prevHitFlash + 0.03;
    if (risingImp || risingFlinch || risingFlash) {
      const mag = imp > 0.01 ? Math.min(2.4, imp) : Math.min(1.5, 0.55 + Math.max(flinch, flash * 5) * 0.85);
      if (mag > 0.05) {
        let hx = fin(hero.hitDirX, 0), hz = fin(hero.hitDirZ, 0);
        const len = Math.hypot(hx, hz);
        let pf, pr;
        if (len > 1e-4) {
          hx /= len; hz /= len;
          pf = hx * sinA + hz * cosA;      // push forward (+) / backward (-)
          pr = -hx * cosA + hz * sinA;     // push to hero's right (+) / left (-)
        } else {
          pf = -1; pr = 0;                 // default: blow from the front knocks backward
        }
        rig.hitFwd = clamp(pf * mag, -2.4, 2.4);
        rig.hitRight = clamp(pr * mag, -2.4, 2.4);
      }
    }
    rig.prevHitImpulse = imp;
    rig.prevFlinch = flinch;
    rig.prevHitFlash = flash;
  }

  // --------------------------------------------------------------------------
  // Base stance + asymmetric distance-driven gait
  // All targets are ABSOLUTE joint angles. Sign conventions:
  //   spineRx +fwd lean | spineRy +turn left | spineRz +tilt right
  //   shoulder rx -raises arm forward/up | elbow rx -flexes
  //   rShRz -abducts right arm out | lShRz +abducts left arm out
  //   rShRy +sweeps raised right arm inward (left) | - outward (right)
  //   hip rx -swings thigh forward | knee rx +bends
  //   wepRx/Ry/Rz, wepOffX/Y/Z are ABSOLUTE local weapon transforms
  //   shieldRx/Ry/Rz are ABSOLUTE local shield attachment rotations
  //   cloakRx = cape pitch amplitude, cloakRz = cape side roll
  // --------------------------------------------------------------------------
  function buildBaseTargets(hero, rig, dt, timeVal, cid, sp, phase, isRanged, hasShield) {
    const isWarrior = cid === 'warrior', isArcher = cid === 'archer', isMage = cid === 'mage';

    T.rootPitchAdd = 0; T.rootRollAdd = 0; T.rootYOff = 0; T.rootYawAdd = 0;
    T.squashAdd = 0; T.stretchAdd = 0;
    T.pelvisX = 0; T.pelvisY = 0.88; T.pelvisZ = 0; T.pelvisRx = 0.02; T.pelvisRy = 0; T.pelvisRz = 0;
    T.lHipRx = -0.06; T.lHipRy = -0.04; T.lHipRz = 0.05; T.lKneeRx = 0.10;
    T.rHipRx = 0.04; T.rHipRy = 0.06; T.rHipRz = -0.05; T.rKneeRx = 0.08;
    T.spineRx = 0.035; T.spineRy = 0; T.spineRz = 0;
    T.headRx = 0; T.headRy = 0; T.headRz = 0;
    T.rShRx = -0.26; T.rShRy = 0.06; T.rShRz = -0.22; T.rElbRx = -0.66; T.rElbRz = 0;
    T.lShRx = -0.24; T.lShRy = -0.06; T.lShRz = 0.18; T.lElbRx = -0.60; T.lElbRz = 0;
    T.wepRx = 1.78; T.wepRy = 0.04; T.wepRz = 0.14; T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018;
    T.shieldRx = 1.22; T.shieldRy = 0.48; T.shieldRz = -0.04;
    T.cloakRx = 0; T.cloakRz = 0;
    T.swingTrail = 0; T.trailColor = null; T.bowLeft = false; T.legLock = 0;

    const breathPhase = timeVal * 1.9 + (isWarrior ? 0.0 : isMage ? 1.7 : 3.2);
    const breath = Math.sin(breathPhase);
    const sway = Math.sin(timeVal * 0.78 + (isMage ? 1.1 : 0.3)) * 0.011;

    // ---- class idle / combat-ready stances ----
    if (isWarrior) {
      T.pelvisY = 0.878; T.pelvisRy = -0.05; T.pelvisRx = 0.03;
      T.lHipRx = -0.16; T.lHipRy = -0.10; T.lHipRz = 0.11; T.lKneeRx = 0.20;
      T.rHipRx = 0.13; T.rHipRy = 0.14; T.rHipRz = -0.11; T.rKneeRx = 0.13;
      T.spineRx = 0.055; T.spineRy = -0.10; T.spineRz = 0.015;
      T.headRy = 0.09; T.headRx = -0.015;
      T.rShRx = -0.32; T.rShRy = 0.04; T.rShRz = -0.27; T.rElbRx = -0.78; T.rElbRz = -0.05;
      T.wepRx = 1.78; T.wepRy = 0.04; T.wepRz = 0.14;
      T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018;
      T.lShRx = -0.48; T.lShRy = 0.06; T.lShRz = 0.24; T.lElbRx = -0.82;
      T.shieldRx = 1.22; T.shieldRy = 0.48; T.shieldRz = -0.04;
    } else if (isArcher) {
      if (isRanged) {
        T.pelvisY = 0.868; T.pelvisRy = -0.17; T.pelvisRx = 0.02;
        T.lHipRx = -0.19; T.lHipRy = -0.18; T.lHipRz = 0.07; T.lKneeRx = 0.22;
        T.rHipRx = 0.16; T.rHipRy = 0.24; T.rHipRz = -0.13; T.rKneeRx = 0.18;
        T.spineRx = 0.045; T.spineRy = -0.42; T.spineRz = 0.025;
        T.headRy = 0.38; T.headRx = -0.01; T.headRz = 0.02;
        T.lShRx = -0.66; T.lShRy = 0.36; T.lShRz = 0.22; T.lElbRx = -0.34;
        T.rShRx = -0.18; T.rShRy = 0.12; T.rShRz = -0.14; T.rElbRx = -0.72;
        T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018; T.wepRx = 1.06; T.wepRy = 0; T.wepRz = 0;
        T.bowLeft = true;
      } else {
        T.pelvisY = 0.874; T.pelvisRy = -0.08; T.pelvisRx = 0.03;
        T.lHipRx = -0.14; T.lHipRy = -0.08; T.lHipRz = 0.09; T.lKneeRx = 0.18;
        T.rHipRx = 0.10; T.rHipRy = 0.10; T.rHipRz = -0.09; T.rKneeRx = 0.14;
        T.spineRx = 0.05; T.spineRy = -0.14; T.spineRz = 0.015;
        T.headRy = 0.12; T.headRx = -0.01;
        T.rShRx = -0.30; T.rShRy = 0.06; T.rShRz = -0.25; T.rElbRx = -0.74;
        T.lShRx = -0.30; T.lShRy = -0.12; T.lShRz = 0.20; T.lElbRx = -0.66;
        T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018; T.wepRx = 1.72; T.wepRy = 0.04; T.wepRz = 0.12;
      }
    } else if (isMage) {
      T.pelvisY = 0.872; T.pelvisRy = -0.03; T.pelvisRx = 0.02;
      T.lHipRx = -0.10; T.lHipRy = -0.10; T.lHipRz = 0.07; T.lKneeRx = 0.14;
      T.rHipRx = 0.07; T.rHipRy = 0.12; T.rHipRz = -0.07; T.rKneeRx = 0.12;
      T.spineRx = 0.035; T.spineRy = -0.07; T.spineRz = -0.02;
      T.headRy = 0.07; T.headRx = -0.005; T.headRz = -0.015;
      T.rShRx = -0.44; T.rShRy = 0.12; T.rShRz = -0.26; T.rElbRx = -0.86; T.rElbRz = -0.04;
      T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018; T.wepRx = 1.42; T.wepRy = 0; T.wepRz = 0.14;
      T.lShRx = -0.18; T.lShRy = -0.06; T.lShRz = 0.19; T.lElbRx = -0.64; T.lElbRz = 0.04;
    }

    // ---- idle breathing & subtle weight shift ----
    T.pelvisY += breath * 0.007;
    T.pelvisX += sway * 0.9;
    T.pelvisRz += -sway * 1.1;
    T.spineRx += breath * 0.012;
    T.spineRz += sway * 1.6;
    T.spineRy += Math.sin(timeVal * 0.62 + 1.4) * 0.018;
    T.headRx += breath * 0.010;
    T.headRy += Math.sin(timeVal * 0.50 + 0.6) * 0.045;
    T.rShRx += breath * 0.022; T.lShRx += breath * 0.020;
    T.rElbRx -= breath * 0.018;

    // ---- asymmetric distance-driven gait ----
    if (sp > 0.001) {
      const sL = Math.sin(phase), cL = Math.cos(phase);
      const sR = -sL;
      // heel-strike loading pulses (^8 lobes slightly after full forward reach)
      let impL = Math.cos(phase - (PI * 0.5 + 0.16)); if (impL < 0) impL = 0; impL *= impL; impL *= impL; impL *= impL;
      let impR = Math.cos(phase - (PI * 1.5 + 0.16)); if (impR < 0) impR = 0; impR *= impR; impR *= impR; impR *= impR;
      // swing-through knee lift bell (0 during stance, peaks while passing)
      const kL = Math.max(0, Math.cos(phase + 0.30));
      const kR = Math.max(0, -Math.cos(phase + 0.30));
      const kneeAmp = 1.00 * sp;
      const hipAmp = (isWarrior ? 0.72 : isArcher ? 0.66 : 0.62) * sp;
      const hipBias = 0.12 * sp;

      T.lHipRx = -sL * hipAmp - hipBias;
      T.rHipRx = -sR * hipAmp - hipBias;
      T.lKneeRx = sp * (0.14 + 0.24 * Math.max(0, sL)) + kneeAmp * Math.pow(kL, 1.35) + 0.22 * sp * impL;
      T.rKneeRx = sp * (0.14 + 0.24 * Math.max(0, sR)) + kneeAmp * Math.pow(kR, 1.35) + 0.22 * sp * impR;
      // subtle foot/hip yaw & stance width
      T.lHipRy = -0.06 * sp; T.rHipRy = 0.06 * sp;
      T.lHipRz = 0.04 + 0.02 * sp; T.rHipRz = -0.04 - 0.02 * sp;

      // pelvis: double-frequency bounce (flight high / mid-stance low) + impact dips
      const bob = -0.052 * sp * Math.cos(2 * phase - 0.5);
      T.pelvisY = 0.878 - 0.035 * sp + bob - 0.032 * sp * (impL + impR);
      T.pelvisX += -0.032 * sp * cL;                 // weight over stance leg
      T.pelvisZ += 0.02 * sp;
      T.pelvisRx += 0.05 * sp;
      T.pelvisRy += -sL * 0.15 * sp;                 // hip twist with forward leg
      T.pelvisRz += -0.075 * sp * cL;                // swing-side hip drop

      // counter-rotating ribcage + forward sprint lean + bounce follow-through
      T.spineRy += sL * 0.30 * sp + Math.sin(phase * 2 + 0.4) * 0.02 * sp;
      T.spineRz += 0.085 * sp * cL;
      T.spineRx += (0.11 + 0.07 * sp) * sp + 0.022 * sp * Math.sin(2 * phase + 0.8);

      // head stabilization (keeps gaze level & forward)
      T.headRy += -sL * 0.13 * sp;
      T.headRx += -0.07 * sp;
      T.headRz += -0.05 * sp * cL;

      // overlapping arm / elbow / wrist lag (contralateral to legs)
      const armR = isWarrior ? 0.55 : isArcher ? 0.72 : 0.34;
      const armL = isWarrior ? 0.32 : isArcher ? 0.24 : 0.72;
      const lagS = Math.sin(phase - 0.55);
      const lagW = Math.sin(phase - 0.95);
      T.rShRx -= sL * armR * 0.62 * sp;
      T.lShRx += sL * armL * 0.62 * sp;
      T.rElbRx -= (Math.max(0, sL) * 0.55 * armR + Math.max(0, lagS) * 0.22) * sp;
      T.lElbRx -= (Math.max(0, -sL) * 0.55 * armL + Math.max(0, -lagS) * 0.22) * sp;
      T.rShRz -= 0.06 * sp; T.lShRz += 0.06 * sp;
      T.rShRy += lagS * 0.05 * sp * armR;
      T.lShRy -= lagS * 0.05 * sp * armL;
      T.wepRx += 0.05 * sp * lagW;
      T.wepRz += 0.05 * sp * Math.sin(phase - 1.15) * (isWarrior ? 1.0 : 0.35);
      T.shieldRx += 0.04 * sp * Math.sin(2 * phase + 0.6);
      T.headRz += lagS * 0.015 * sp;
    }

    // ---- secondary cloak physics targets ----
    const turnTerm = clamp(-rig.yawRate * 0.11, -0.45, 0.45);
    T.cloakRx += 0.10 + sp * (0.58 + 0.05 * Math.sin(phase * 2)) +
      clamp(rig.accFwd * 0.006, -0.22, 0.26) +
      Math.sin(timeVal * 2.3 + breathPhase * 0.3) * (0.035 + 0.06 * sp) +
      rig.airborneBlend.x * 0.35;
    T.cloakRz += clamp(-rig.bankRoll.x * 0.9 + turnTerm, -0.5, 0.5) +
      Math.sin(timeVal * 1.6 + 0.4) * (0.035 + 0.045 * sp);
  }

  // --------------------------------------------------------------------------
  // Action poses
  // --------------------------------------------------------------------------
  function applyDodgePose(rig, dt, cid, isRanged) {
    // tucked acrobatic forward somersault: ease-in-out 0 -> 2*PI
    const active = ACT.kind === 2;
    if (active) rig.dodgeAngle = sstep(ACT.p) * TAU;
    const ang = rig.dodgeAngle;
    // blend tuck targets in/out through dodgeBlend so landing extends smoothly
    const kIn = clamp(rig.dodgeBlend.x, 0, 1);
    if (active) {
      T.rootPitchAdd += ang;
      T.rootYOff += 0.50 * (1 - Math.cos(ang)); // keeps tucked ball centered above ground
    }
    mixTo('pelvisY', 0.52, kIn); mixTo('pelvisZ', 0.02, kIn); mixTo('pelvisX', 0, kIn);
    mixTo('pelvisRx', 0.28, kIn); mixTo('pelvisRy', 0, kIn); mixTo('pelvisRz', 0, kIn);
    mixTo('lHipRx', -1.38, kIn); mixTo('lHipRy', -0.06, kIn); mixTo('lHipRz', 0.10, kIn); mixTo('lKneeRx', 1.86, kIn);
    mixTo('rHipRx', -1.28, kIn); mixTo('rHipRy', 0.06, kIn); mixTo('rHipRz', -0.10, kIn); mixTo('rKneeRx', 1.82, kIn);
    mixTo('spineRx', 0.85, kIn); mixTo('spineRy', 0, kIn); mixTo('spineRz', 0.04, kIn);
    mixTo('headRx', 0.55, kIn); mixTo('headRy', 0, kIn); mixTo('headRz', 0.05, kIn);
    mixTo('rShRx', -0.88, kIn); mixTo('rShRy', 0.22, kIn); mixTo('rShRz', 0.55, kIn); mixTo('rElbRx', -1.65, kIn); mixTo('rElbRz', 0.10, kIn);
    mixTo('lShRx', -0.98, kIn); mixTo('lShRy', -0.25, kIn); mixTo('lShRz', -0.35, kIn); mixTo('lElbRx', -1.75, kIn); mixTo('lElbRz', -0.10, kIn);
    mixTo('wepRx', 2.85, kIn); mixTo('wepRy', 0.08, kIn); mixTo('wepRz', (cid === 'archer' && isRanged) ? -0.16 : 0.22, kIn); mixTo('wepOffX', 0, kIn); mixTo('wepOffY', -0.264, kIn); mixTo('wepOffZ', 0.018, kIn);
    mixTo('shieldRx', 1.45, kIn); mixTo('shieldRy', 0.40, kIn); mixTo('shieldRz', -0.06, kIn);
    T.cloakRx += (0.55 + 0.18 * Math.sin(ang * 2)) * kIn;
    T.cloakRz += 0.15 * Math.sin(ang) * kIn;
    T.swingTrail = 0; T.trailColor = null;
    T.bowLeft = (cid === 'archer' && isRanged);
  }

  function applyDeadPose() {
    T.pelvisY = 0.46; T.pelvisZ = -0.06; T.pelvisX = 0; T.pelvisRx = 0.10; T.pelvisRy = 0.05; T.pelvisRz = 0.06;
    T.lHipRx = -0.95; T.lKneeRx = 1.55; T.lHipRz = 0.16; T.lHipRy = -0.10;
    T.rHipRx = -0.10; T.rKneeRx = 1.85; T.rHipRz = -0.14; T.rHipRy = 0.12;
    T.spineRx = 0.52; T.spineRy = -0.10; T.spineRz = 0.10;
    T.headRx = 0.42; T.headRy = 0.12; T.headRz = 0.10;
    T.rShRx = 0.10; T.rShRy = 0.0; T.rShRz = -0.35; T.rElbRx = -0.25; T.rElbRz = 0;
    T.lShRx = 0.20; T.lShRy = 0.0; T.lShRz = 0.40; T.lElbRx = -0.30; T.lElbRz = 0;
    T.wepRx = 1.68; T.wepRy = 0.0; T.wepRz = 0.25; T.wepOffX = 0; T.wepOffY = -0.264; T.wepOffZ = 0.018;
    T.shieldRx = 0.70; T.shieldRy = 0.40; T.shieldRz = -0.10;
    T.cloakRx = 0.10; T.cloakRz = 0.05;
    T.squashAdd = 0.06; T.stretchAdd = 0; T.trailColor = null; T.swingTrail = 0;
  }

  // w_leap: launch crouch -> heroic two-handed overhead raise -> explosive slam
  function applyLeapPose(rig, dt, timeVal, hero, cid) {
    const active = ACT.kind === 3;
    if (active) rig.lastAirP = ACT.p;
    const p = active ? ACT.p : rig.lastAirP;
    const gate = clamp(rig.airborneBlend.x * 1.25, 0, 1); // smooth cut if the leap is interrupted
    const crouch = sstep(seg(p, 0.0, 0.10)) * (1 - sstep(seg(p, 0.12, 0.30))) * gate;
    const raise = sstep(seg(p, 0.14, 0.36)) * (1 - sstep(seg(p, 0.70, 0.84))) * gate;
    const slam = sstep(seg(p, 0.74, 0.88));
    const rec = sstep(seg(p, 0.89, 1.0));
    const slamK = slam * (1 - rec) * gate;

    if (crouch > 0.001) {
      mixTo('pelvisY', 0.66, crouch); mixTo('pelvisZ', -0.02, crouch); mixTo('pelvisRx', 0.16, crouch);
      mixTo('lHipRx', -0.72, crouch); mixTo('lKneeRx', 1.05, crouch); mixTo('lHipRz', 0.12, crouch);
      mixTo('rHipRx', -0.72, crouch); mixTo('rKneeRx', 1.05, crouch); mixTo('rHipRz', -0.12, crouch);
      mixTo('spineRx', 0.38, crouch); mixTo('spineRy', 0, crouch); mixTo('spineRz', 0, crouch); mixTo('headRx', 0.12, crouch);
      mixTo('rShRx', 0.40, crouch); mixTo('rShRy', -0.10, crouch); mixTo('rShRz', -0.30, crouch); mixTo('rElbRx', -0.55, crouch);
      mixTo('wepRx', 1.40, crouch); mixTo('wepOffX', 0, crouch); mixTo('wepOffY', -0.264, crouch); mixTo('wepOffZ', 0.018, crouch);
      mixTo('lShRx', 0.35, crouch); mixTo('lShRy', 0.05, crouch); mixTo('lShRz', 0.35, crouch); mixTo('lElbRx', -0.60, crouch);
      mixTo('shieldRx', 0.55, crouch);
      T.squashAdd += 0.06 * crouch;
    }
    if (raise > 0.001) {
      mixTo('pelvisY', 0.88, raise); mixTo('pelvisZ', 0.0, raise); mixTo('pelvisRx', -0.10, raise);
      mixTo('lHipRx', -0.58, raise); mixTo('lKneeRx', 0.98, raise); mixTo('lHipRz', 0.10, raise);
      mixTo('rHipRx', -0.34, raise); mixTo('rKneeRx', 0.82, raise); mixTo('rHipRz', -0.10, raise);
      mixTo('spineRx', -0.30, raise); mixTo('spineRy', 0.06, raise); mixTo('spineRz', 0.0, raise);
      mixTo('headRx', 0.22, raise); mixTo('headRy', 0, raise); mixTo('headRz', 0, raise);
      mixTo('rShRx', -2.60, raise); mixTo('rShRy', 0.12, raise); mixTo('rShRz', -0.14, raise); mixTo('rElbRx', -0.62, raise); mixTo('rElbRz', 0, raise);
      mixTo('wepRx', 2.62, raise); mixTo('wepRy', 0.10, raise); mixTo('wepRz', 0.10, raise);
      mixTo('lShRx', -2.52, raise); mixTo('lShRy', -0.28, raise); mixTo('lShRz', -0.10, raise); mixTo('lElbRx', -0.72, raise); mixTo('lElbRz', 0, raise);
      mixTo('shieldRx', 1.25, raise); mixTo('shieldRy', 0.25, raise); mixTo('shieldRz', -0.06, raise);
      T.stretchAdd += 0.05 * raise;
      T.rootPitchAdd += -0.10 * raise;
      T.cloakRx += 0.45 * raise;
    }
    if (slamK > 0.001) {
      mixTo('pelvisY', 0.60, slamK); mixTo('pelvisZ', 0.10, slamK); mixTo('pelvisRx', 0.18, slamK);
      mixTo('lHipRx', -0.95, slamK); mixTo('lKneeRx', 1.30, slamK); mixTo('lHipRz', 0.16, slamK);
      mixTo('rHipRx', -0.50, slamK); mixTo('rKneeRx', 1.12, slamK); mixTo('rHipRz', -0.16, slamK);
      mixTo('spineRx', 0.62, slamK); mixTo('spineRy', 0, slamK); mixTo('spineRz', 0, slamK); mixTo('headRx', 0.24, slamK);
      mixTo('rShRx', -0.55, slamK); mixTo('rShRy', 0.12, slamK); mixTo('rShRz', -0.04, slamK); mixTo('rElbRx', -0.20, slamK); mixTo('rElbRz', 0, slamK);
      mixTo('wepRx', 2.92, slamK); mixTo('wepRy', 0.0, slamK); mixTo('wepRz', 0.06, slamK);
      mixTo('lShRx', -0.72, slamK); mixTo('lShRy', -0.10, slamK); mixTo('lShRz', -0.05, slamK); mixTo('lElbRx', -0.28, slamK); mixTo('lElbRz', 0, slamK);
      mixTo('shieldRx', 1.00, slamK); mixTo('shieldRy', 0.42, slamK); mixTo('shieldRz', -0.06, slamK);
      T.squashAdd += 0.10 * slamK;
      T.rootPitchAdd += 0.08 * slamK;
      T.cloakRx += 0.25 * slamK;
    }
    // parabolic air lift (only when combat isn't already moving hero.y)
    if (fin(hero.y, 0) < 0.05) {
      const H = clamp(fin(hero.airbornePeak, fin(hero.leapHeight, 1.55)), 0.5, 3.2);
      const q = seg(p, 0.10, 0.88);
      T.rootYOff += 4 * H * q * (1 - q) * gate;
    }
    if (active && p > 0.70 && p < 0.94) { T.swingTrail = 1; T.trailColor = COL_EMBER; }
  }

  // a_vault: agile spring tuck-flip + aerial lunge with bow drawn downward
  function applyVaultPose(rig, dt, timeVal, hero, cid) {
    const active = ACT.kind === 4;
    if (active) rig.lastAirP = ACT.p;
    const p = active ? ACT.p : rig.lastAirP;
    const gate = clamp(rig.airborneBlend.x * 1.25, 0, 1); // smooth cut if interrupted
    const launch = sstep(seg(p, 0.0, 0.08)) * (1 - sstep(seg(p, 0.10, 0.28))) * gate;
    const tuck = sstep(seg(p, 0.10, 0.26)) * (1 - sstep(seg(p, 0.76, 0.88))) * gate;
    const lunge = sstep(seg(p, 0.76, 0.88)) * (1 - sstep(seg(p, 0.90, 1.0))) * gate;
    const flipA = sstep(seg(p, 0.16, 0.80)) * TAU;
    if (active) {
      // accumulate flip smoothly; once completed it sits at 2*PI (== identity)
      rig.vaultAngle = flipA;
      T.rootPitchAdd += flipA + 0.44 * (1 - Math.cos(flipA));
    }
    if (launch > 0.001) {
      mixTo('pelvisY', 0.68, launch); mixTo('pelvisZ', -0.02, launch); mixTo('pelvisRx', 0.16, launch);
      mixTo('lHipRx', -0.72, launch); mixTo('lKneeRx', 1.05, launch); mixTo('lHipRz', 0.12, launch);
      mixTo('rHipRx', -0.72, launch); mixTo('rKneeRx', 1.05, launch); mixTo('rHipRz', -0.12, launch);
      mixTo('spineRx', 0.40, launch); mixTo('headRx', 0.14, launch);
      mixTo('lShRx', -0.45, launch); mixTo('lShRz', 0.32, launch); mixTo('lElbRx', -0.75, launch);
      mixTo('rShRx', 0.25, launch); mixTo('rShRz', -0.30, launch); mixTo('rElbRx', -0.60, launch);
      T.squashAdd += 0.06 * launch;
    }
    if (tuck > 0.001) {
      mixTo('pelvisY', 0.60, tuck); mixTo('pelvisZ', 0.02, tuck); mixTo('pelvisRx', 0.24, tuck); mixTo('pelvisRy', 0, tuck); mixTo('pelvisRz', 0, tuck);
      mixTo('lHipRx', -1.28, tuck); mixTo('lKneeRx', 1.72, tuck); mixTo('lHipRz', 0.10, tuck);
      mixTo('rHipRx', -1.16, tuck); mixTo('rKneeRx', 1.62, tuck); mixTo('rHipRz', -0.10, tuck);
      mixTo('spineRx', 0.66, tuck); mixTo('spineRy', 0, tuck); mixTo('spineRz', 0.03, tuck);
      mixTo('headRx', 0.42, tuck); mixTo('headRy', 0, tuck); mixTo('headRz', 0, tuck);
      // bow arm drawn downward across the body; off hand trails/grabs string
      mixTo('lShRx', -1.05, tuck); mixTo('lShRy', -0.15, tuck); mixTo('lShRz', 0.30, tuck); mixTo('lElbRx', -1.25, tuck); mixTo('lElbRz', 0, tuck);
      mixTo('rShRx', -0.95, tuck); mixTo('rShRy', 0.45, tuck); mixTo('rShRz', 0.42, tuck); mixTo('rElbRx', -1.55, tuck); mixTo('rElbRz', 0, tuck);
      mixTo('wepRx', 2.38, tuck); mixTo('wepRy', 0.0, tuck); mixTo('wepRz', -0.12, tuck);
      mixTo('wepOffX', 0, tuck); mixTo('wepOffY', -0.264, tuck); mixTo('wepOffZ', 0.018, tuck);
      T.cloakRx += 0.50 * tuck;
    }
    if (lunge > 0.001) {
      mixTo('pelvisY', 0.62, lunge); mixTo('pelvisZ', 0.10, lunge); mixTo('pelvisRx', 0.14, lunge); mixTo('pelvisRy', -0.10, lunge); mixTo('pelvisRz', 0, lunge);
      mixTo('lHipRx', -0.98, lunge); mixTo('lKneeRx', 1.24, lunge); mixTo('lHipRz', 0.12, lunge);
      mixTo('rHipRx', 0.46, lunge); mixTo('rKneeRx', 0.42, lunge); mixTo('rHipRz', -0.12, lunge);
      mixTo('spineRx', 0.36, lunge); mixTo('spineRy', -0.38, lunge); mixTo('spineRz', 0, lunge);
      mixTo('headRy', 0.34, lunge); mixTo('headRx', 0.02, lunge); mixTo('headRz', 0, lunge);
      mixTo('lShRx', -0.72, lunge); mixTo('lShRy', 0.40, lunge); mixTo('lShRz', 0.24, lunge); mixTo('lElbRx', -0.45, lunge); mixTo('lElbRz', 0, lunge);
      mixTo('rShRx', 0.35, lunge); mixTo('rShRy', -0.15, lunge); mixTo('rShRz', -0.35, lunge); mixTo('rElbRx', -0.55, lunge); mixTo('rElbRz', 0, lunge);
      mixTo('wepRx', 1.25, lunge); mixTo('wepRy', 0.0, lunge); mixTo('wepRz', -0.08, lunge);
      T.squashAdd += 0.08 * lunge;
      T.cloakRx += 0.25 * lunge;
    }
    if (fin(hero.y, 0) < 0.05) {
      const H = clamp(fin(hero.airbornePeak, 1.15), 0.5, 2.6);
      const q = seg(p, 0.08, 0.86);
      T.rootYOff += 4 * H * q * (1 - q) * gate;
    }
    T.bowLeft = true;
    T.swingTrail = 0; T.trailColor = null;
  }

  // w_whirlwind: low braced cyclone, sword & right arm extended horizontally
  function applyWhirlwindPose(rig, dt, timeVal, spinning) {
    if (spinning) {
      rig.whirlSpin += dt * 19.0;
      if (rig.whirlSpin > 1e5) rig.whirlSpin %= TAU;
    }
    const kIn = clamp(rig.whirlBlend.x, 0, 1); // smooth cyclone entry / exit
    const wob = Math.sin(timeVal * 11.0);
    mixTo('pelvisY', 0.66 + 0.018 * Math.sin(rig.whirlSpin * 2.0), kIn);
    mixTo('pelvisZ', 0.02, kIn); mixTo('pelvisX', 0, kIn); mixTo('pelvisRx', 0.10, kIn); mixTo('pelvisRy', 0, kIn); mixTo('pelvisRz', 0.05 * wob, kIn);
    mixTo('lHipRx', -0.64, kIn); mixTo('lHipRy', -0.15, kIn); mixTo('lHipRz', 0.30, kIn); mixTo('lKneeRx', 0.98, kIn);
    mixTo('rHipRx', -0.22, kIn); mixTo('rHipRy', 0.18, kIn); mixTo('rHipRz', -0.30, kIn); mixTo('rKneeRx', 0.84, kIn);
    mixTo('spineRx', 0.26, kIn); mixTo('spineRy', -0.34 + 0.08 * wob, kIn); mixTo('spineRz', 0.06 + 0.03 * wob, kIn);
    mixTo('headRx', -0.10, kIn); mixTo('headRy', 0.28 - 0.06 * wob, kIn); mixTo('headRz', -0.04, kIn);
    mixTo('rShRx', -0.16, kIn); mixTo('rShRy', 0.42, kIn); mixTo('rShRz', -1.40, kIn); mixTo('rElbRx', -0.14, kIn); mixTo('rElbRz', -0.05, kIn);
    mixTo('wepRx', 0.22, kIn); mixTo('wepRy', 0.08, kIn); mixTo('wepRz', 2.95, kIn);
    mixTo('wepOffX', 0, kIn); mixTo('wepOffY', -0.264, kIn); mixTo('wepOffZ', 0.018, kIn);
    mixTo('lShRx', -0.95, kIn); mixTo('lShRy', -0.36, kIn); mixTo('lShRz', -0.44, kIn); mixTo('lElbRx', -1.96, kIn); mixTo('lElbRz', -0.10, kIn);
    mixTo('shieldRx', 1.65, kIn); mixTo('shieldRy', 0.30, kIn); mixTo('shieldRz', -0.08, kIn);
    T.cloakRx += (0.95 + 0.26 * Math.sin(rig.whirlSpin + 0.6)) * kIn;
    T.cloakRz += 0.45 * Math.sin(rig.whirlSpin + 1.0) * kIn;
    T.squashAdd += 0.02 * kIn;
    if (kIn > 0.3) { T.swingTrail = 1; T.trailColor = COL_GOLD; }
  }

  // --------------------------------------------------------------------------
  // All 18 class skill choreographies (each distinct, 3-phase: anticipation ->
  // snap strike -> overshoot/recovery; springs add inertia & follow-through)
  // --------------------------------------------------------------------------
  function applySkill(id, p, combo, rig, dt, timeVal, cid, hero) {
    switch (id) {
      // ==================== WARRIOR ====================
      case 'w_cleave': {
        const rec = combo === 2 ? sstep(seg(p, 0.64, 1.0)) : sstep(seg(p, 0.56, 1.0));
        if (combo === 2) {
          // Combo 2: leaping two-handed overhead execution slam
          const w = sstep(seg(p, 0.03, 0.24));
          const s = sstep(seg(p, 0.42, 0.60));
          bl('spineRx', -0.34, 0.72, w, s, rec); bl('spineRy', -0.06, 0.0, w, s, rec); bl('spineRz', 0.02, 0.0, w, s, rec);
          bl('headRx', 0.20, 0.28, w, s, rec); bl('headRy', 0.04, 0.0, w, s, rec); bl('headRz', 0, 0, w, s, rec);
          bl('pelvisY', 0.90, 0.62, w, s, rec); bl('pelvisZ', -0.03, 0.10, w, s, rec); bl('pelvisRx', -0.10, 0.16, w, s, rec); bl('pelvisRy', -0.04, 0.0, w, s, rec);
          bl('rShRx', -2.60, -0.60, w, s, rec); bl('rShRy', 0.10, 0.10, w, s, rec); bl('rShRz', -0.16, -0.05, w, s, rec); bl('rElbRx', -0.62, -0.20, w, s, rec); bl('rElbRz', 0, 0, w, s, rec);
          bl('lShRx', -2.52, -0.72, w, s, rec); bl('lShRy', -0.26, -0.10, w, s, rec); bl('lShRz', -0.08, -0.05, w, s, rec); bl('lElbRx', -0.70, -0.26, w, s, rec); bl('lElbRz', 0, 0, w, s, rec);
          bl('wepRx', 2.62, 2.85, w, s, rec); bl('wepRy', 0.10, 0.0, w, s, rec); bl('wepRz', 0.08, 0.06, w, s, rec);
          bl('lHipRx', -0.22, -0.92, w, s, rec); bl('lKneeRx', 0.34, 1.26, w, s, rec); bl('lHipRz', 0.10, 0.16, w, s, rec);
          bl('rHipRx', -0.18, -0.50, w, s, rec); bl('rKneeRx', 0.30, 1.12, w, s, rec); bl('rHipRz', -0.10, -0.16, w, s, rec);
          bl('shieldRx', 1.20, 1.00, w, s, rec); bl('shieldRy', 0.44, 0.30, w, s, rec);
          const act = 1 - rec;
          T.rootPitchAdd += -0.10 * w * (1 - s) * act + 0.08 * s * act;
          T.stretchAdd += 0.06 * w * (1 - s) * act;
          T.squashAdd += 0.10 * s * act;
          T.rootYOff += 0.24 * Math.sin(PI * seg(p, 0.24, 0.60));
          T.cloakRx += 0.35 * w * (1 - s) * act + 0.40 * s * act;
          if (p > 0.42 && p < 0.72) { T.swingTrail = 1; T.trailColor = COL_EMBER; }
        } else if (combo === 1) {
          // Combo 1: reverse backhand cleave sweeping left -> right
          const w = sstep(seg(p, 0.02, 0.22));
          const s = sstep(seg(p, 0.24, 0.46));
          bl('spineRy', 0.62, -0.62, w, s, rec); bl('spineRx', 0.10, 0.28, w, s, rec); bl('spineRz', -0.12, 0.16, w, s, rec);
          bl('headRy', -0.42, 0.44, w, s, rec); bl('headRx', 0.04, 0.08, w, s, rec);
          bl('pelvisRy', 0.18, -0.20, w, s, rec); bl('pelvisY', 0.82, 0.76, w, s, rec); bl('pelvisZ', -0.02, 0.08, w, s, rec);
          bl('rShRx', -1.12, -1.02, w, s, rec); bl('rShRy', 1.02, -1.05, w, s, rec); bl('rShRz', 0.30, -0.62, w, s, rec);
          bl('rElbRx', -1.52, -0.24, w, s, rec); bl('rElbRz', 0.10, -0.10, w, s, rec);
          bl('wepRx', 2.95, 2.83, w, s, rec); bl('wepRy', 0.25, -0.30, w, s, rec); bl('wepRz', 0.12, 0.22, w, s, rec);
          bl('lShRx', -0.38, -0.52, w, s, rec); bl('lShRy', -0.10, 0.05, w, s, rec); bl('lShRz', 0.52, 0.26, w, s, rec); bl('lElbRx', -0.82, -0.95, w, s, rec);
          bl('lHipRx', -0.46, -0.40, w, s, rec); bl('lKneeRx', 0.62, 0.72, w, s, rec); bl('lHipRz', 0.12, 0.10, w, s, rec);
          bl('rHipRx', 0.20, -0.30, w, s, rec); bl('rKneeRx', 0.34, 0.55, w, s, rec); bl('rHipRz', -0.12, -0.14, w, s, rec);
          bl('shieldRx', 1.15, 1.38, w, s, rec); bl('shieldRy', 0.46, 0.56, w, s, rec);
          T.cloakRx += 0.25 * w + 0.32 * (1 - rec) * s;
          T.cloakRz += 0.22 * s * (1 - rec);
          T.stretchAdd += 0.02 * s * (1 - rec);
          if (p > 0.24 && p < 0.64) { T.swingTrail = 1; T.trailColor = COL_GOLD; }
        } else {
          // Combo 0: forehand diagonal slash with forward right-hip lunge
          const w = sstep(seg(p, 0.02, 0.22));
          const s = sstep(seg(p, 0.24, 0.46));
          bl('spineRy', -0.58, 0.56, w, s, rec); bl('spineRx', -0.12, 0.34, w, s, rec); bl('spineRz', 0.10, -0.16, w, s, rec);
          bl('headRy', 0.42, -0.38, w, s, rec); bl('headRx', 0.05, 0.10, w, s, rec);
          bl('pelvisRy', -0.16, 0.20, w, s, rec); bl('pelvisY', 0.83, 0.74, w, s, rec); bl('pelvisZ', -0.04, 0.12, w, s, rec);
          bl('rShRx', -1.62, -0.56, w, s, rec); bl('rShRy', -0.82, 1.00, w, s, rec); bl('rShRz', -0.86, -0.10, w, s, rec);
          bl('rElbRx', -1.30, -0.18, w, s, rec); bl('rElbRz', -0.15, 0.10, w, s, rec);
          bl('wepRx', 2.72, 2.65, w, s, rec); bl('wepRy', -0.25, 0.25, w, s, rec); bl('wepRz', 0.18, 0.16, w, s, rec);
          bl('lShRx', -0.80, -0.14, w, s, rec); bl('lShRy', -0.24, 0.10, w, s, rec); bl('lShRz', 0.26, 0.42, w, s, rec); bl('lElbRx', -1.10, -0.58, w, s, rec);
          bl('lHipRx', -0.28, -0.72, w, s, rec); bl('lKneeRx', 0.42, 0.86, w, s, rec); bl('lHipRz', 0.10, 0.08, w, s, rec);
          bl('rHipRx', 0.14, 0.36, w, s, rec); bl('rKneeRx', 0.30, 0.26, w, s, rec); bl('rHipRz', -0.12, -0.10, w, s, rec);
          bl('shieldRx', 1.55, 0.72, w, s, rec); bl('shieldRy', 0.44, 0.34, w, s, rec);
          T.cloakRx += 0.22 * w + 0.32 * (1 - rec) * s;
          T.cloakRz += -0.20 * s * (1 - rec);
          if (p > 0.25 && p < 0.64) { T.swingTrail = 1; T.trailColor = COL_STEEL; }
        }
        break;
      }

      case 'w_warcry': {
        const w = sstep(seg(p, 0.02, 0.20));
        const s = sstep(seg(p, 0.20, 0.38));
        const rec = sstep(seg(p, 0.80, 1.0));
        const hold = s * (1 - rec);
        const tremor = Math.sin(timeVal * 43.0) * 0.018 * hold;
        bl('pelvisY', 0.78, 0.90, w, s, rec); bl('pelvisZ', -0.02, 0.03, w, s, rec); bl('pelvisRx', 0.12, -0.06, w, s, rec); bl('pelvisRy', 0, 0, w, s, rec);
        bl('spineRx', 0.30, -0.36, w, s, rec); bl('spineRy', 0.0, 0.0, w, s, rec); bl('spineRz', 0.0, 0.0, w, s, rec);
        bl('headRx', 0.18, -0.48, w, s, rec); bl('headRy', 0.0, 0.0, w, s, rec); bl('headRz', 0.0, 0.0, w, s, rec);
        bl('lHipRx', -0.32, -0.18, w, s, rec); bl('lKneeRx', 0.55, 0.28, w, s, rec); bl('lHipRz', 0.14, 0.24, w, s, rec); bl('lHipRy', -0.08, -0.10, w, s, rec);
        bl('rHipRx', -0.32, -0.18, w, s, rec); bl('rKneeRx', 0.55, 0.28, w, s, rec); bl('rHipRz', -0.14, -0.24, w, s, rec); bl('rHipRy', 0.08, 0.10, w, s, rec);
        bl('rShRx', -0.65, 0.18, w, s, rec); bl('rShRy', 0.38, -0.20, w, s, rec); bl('rShRz', 0.28, -1.36, w, s, rec);
        bl('rElbRx', -1.90, -0.52, w, s, rec); bl('rElbRz', 0.0, -0.16, w, s, rec);
        bl('lShRx', -0.65, 0.18, w, s, rec); bl('lShRy', -0.38, 0.20, w, s, rec); bl('lShRz', -0.24, 1.36, w, s, rec);
        bl('lElbRx', -1.85, -0.52, w, s, rec); bl('lElbRz', 0.0, 0.16, w, s, rec);
        bl('wepRx', 2.90, 1.55, w, s, rec); bl('wepRy', 0.15, 0.10, w, s, rec); bl('wepRz', 0.25, 0.28, w, s, rec);
        bl('shieldRx', 1.65, 0.42, w, s, rec); bl('shieldRy', 0.52, 0.35, w, s, rec); bl('shieldRz', 0.0, -0.18, w, s, rec);
        T.pelvisY += tremor * 0.5; T.spineRx += tremor; T.rShRx += tremor * 1.5; T.lShRx -= tremor * 1.5;
        T.stretchAdd += 0.05 * hold;
        T.squashAdd += 0.06 * w * (1 - s) * (1 - rec);
        T.cloakRx += 0.40 * s * (1 - rec) + 0.05 * hold * Math.sin(timeVal * 37.0);
        T.cloakRz += 0.10 * hold * Math.sin(timeVal * 21.0);
        break;
      }

      case 'w_seismic': {
        const w = sstep(seg(p, 0.02, 0.28));
        const s = sstep(seg(p, 0.30, 0.50));
        const rec = sstep(seg(p, 0.72, 1.0));
        const hold = s * (1 - rec);
        const vib = Math.sin(timeVal * 56.0) * 0.014 * hold * sstep(seg(p, 0.50, 0.58));
        bl('spineRx', -0.42, 0.82, w, s, rec); bl('spineRy', 0.0, 0.0, w, s, rec); bl('spineRz', 0.0, 0.0, w, s, rec);
        bl('headRx', 0.10, 0.30, w, s, rec); bl('headRy', 0.0, 0.0, w, s, rec); bl('headRz', 0.0, 0.0, w, s, rec);
        bl('pelvisY', 0.92, 0.58, w, s, rec); bl('pelvisZ', -0.05, 0.12, w, s, rec); bl('pelvisRx', -0.12, 0.14, w, s, rec); bl('pelvisRy', 0, 0, w, s, rec);
        bl('rShRx', -2.85, -0.42, w, s, rec); bl('rShRy', 0.10, 0.0, w, s, rec); bl('rShRz', -0.15, 0.05, w, s, rec); bl('rElbRx', -0.70, -0.15, w, s, rec); bl('rElbRz', 0, 0, w, s, rec);
        bl('lShRx', -2.75, -0.50, w, s, rec); bl('lShRy', -0.20, 0.0, w, s, rec); bl('lShRz', -0.10, -0.05, w, s, rec); bl('lElbRx', -0.75, -0.18, w, s, rec); bl('lElbRz', 0, 0, w, s, rec);
        bl('wepRx', 2.88, 2.82, w, s, rec); bl('wepRy', 0.12, 0.0, w, s, rec); bl('wepRz', 0.06, 0.06, w, s, rec);
        bl('lHipRx', -0.10, -1.00, w, s, rec); bl('lKneeRx', 0.14, 1.30, w, s, rec); bl('lHipRz', 0.10, 0.20, w, s, rec);
        bl('rHipRx', -0.10, -0.52, w, s, rec); bl('rKneeRx', 0.14, 1.15, w, s, rec); bl('rHipRz', -0.10, -0.20, w, s, rec);
        bl('shieldRx', 1.40, 0.72, w, s, rec); bl('shieldRy', 0.40, 0.30, w, s, rec);
        const act = 1 - rec;
        T.rootPitchAdd += -0.07 * w * (1 - s) * act + 0.08 * s * act;
        T.stretchAdd += 0.07 * w * (1 - s) * act;
        T.squashAdd += 0.10 * s * act;
        T.spineRx += vib; T.rShRx += vib; T.lShRx += vib; T.headRx += vib * 0.6;
        T.cloakRx += 0.30 * w * (1 - s) * act + 0.42 * hold;
        if (p > 0.30 && p < 0.58) { T.swingTrail = 1; T.trailColor = COL_EMBER; }
        break;
      }

      case 'w_avatar': {
        const w = sstep(seg(p, 0.02, 0.30));
        const s = sstep(seg(p, 0.32, 0.52));
        const rec = sstep(seg(p, 0.86, 1.0));
        const hold = s * (1 - rec);
        const trem = Math.sin(timeVal * 39.0) * 0.016 * hold;
        bl('pelvisY', 0.52, 0.93, w, s, rec); bl('pelvisZ', 0.0, 0.02, w, s, rec); bl('pelvisRx', 0.16, -0.05, w, s, rec); bl('pelvisRy', 0, 0, w, s, rec); bl('pelvisRz', 0, 0, w, s, rec);
        bl('spineRx', 0.48, -0.30, w, s, rec); bl('spineRy', 0.0, 0.0, w, s, rec); bl('spineRz', 0.0, 0.0, w, s, rec);
        bl('headRx', 0.45, -0.38, w, s, rec); bl('headRy', 0.0, 0.0, w, s, rec); bl('headRz', 0.0, 0.0, w, s, rec);
        bl('lHipRx', -1.05, -0.05, w, s, rec); bl('lKneeRx', 1.15, 0.06, w, s, rec); bl('lHipRz', 0.10, 0.12, w, s, rec); bl('lHipRy', -0.10, -0.05, w, s, rec);
        bl('rHipRx', 0.15, 0.08, w, s, rec); bl('rKneeRx', 1.65, 0.06, w, s, rec); bl('rHipRz', -0.10, -0.12, w, s, rec); bl('rHipRy', 0.10, 0.05, w, s, rec);
        bl('rShRx', -0.62, -2.95, w, s, rec); bl('rShRy', 0.45, 0.10, w, s, rec); bl('rShRz', 0.30, -0.18, w, s, rec); bl('rElbRx', -1.95, -0.10, w, s, rec); bl('rElbRz', 0, 0, w, s, rec);
        bl('wepRx', 2.85, 3.05, w, s, rec); bl('wepRy', 0.10, 0.0, w, s, rec); bl('wepRz', 0.15, 0.06, w, s, rec);
        bl('lShRx', -0.70, 0.10, w, s, rec); bl('lShRy', -0.30, 0.15, w, s, rec); bl('lShRz', -0.15, 0.95, w, s, rec); bl('lElbRx', -1.80, -0.38, w, s, rec); bl('lElbRz', 0.0, 0.15, w, s, rec);
        bl('shieldRx', 1.55, 0.36, w, s, rec); bl('shieldRy', 0.46, 0.35, w, s, rec);
        T.stretchAdd += 0.06 * hold;
        T.squashAdd += 0.08 * w * (1 - s) * (1 - rec);
        T.rootYOff += 0.06 * hold;
        T.spineRx += trem; T.rShRx += trem * 0.8; T.headRx += trem;
        T.cloakRx += 0.20 * w * (1 - s) + 0.65 * s * (1 - rec);
        T.cloakRz += 0.10 * Math.sin(timeVal * 9.0) * hold;
        if (p > 0.36 && p < 0.56) { T.swingTrail = 1; T.trailColor = COL_AVATAR; }
        break;
      }

      // ==================== ARCHER ====================
      case 'a_shot': {
        const longDraw = combo === 2;
        const wEnd = longDraw ? 0.32 : 0.26;
        const sStart = longDraw ? 0.34 : 0.28;
        const sEnd = longDraw ? 0.46 : 0.40;
        const rec = sstep(seg(p, 0.56, 1.0));
        const w = sstep(seg(p, 0.02, wEnd));
        const s = sstep(seg(p, sStart, sEnd));
        const hold = w * (1 - s) * (1 - rec);
        const full = s * (1 - rec);
        const trem = Math.sin(timeVal * 46.0) * 0.012 * hold * (longDraw ? 1.0 : 0.45);
        const coilYaw = combo === 1 ? -0.66 : longDraw ? -0.72 : -0.60;
        const relYaw = combo === 1 ? -0.36 : longDraw ? -0.32 : -0.42;
        const fwdLean = (longDraw ? 0.10 : combo === 1 ? 0.04 : 0.0) + 0.06;
        bl('spineRy', coilYaw, relYaw, w, s, rec);
        bl('spineRx', -0.06, fwdLean, w, s, rec);
        bl('spineRz', combo === 1 ? 0.06 : 0.02, combo === 1 ? -0.05 : 0.0, w, s, rec);
        bl('pelvisRy', -0.22, -0.16, w, s, rec);
        bl('pelvisY', longDraw ? 0.80 : 0.82, longDraw ? 0.80 : 0.83, w, s, rec);
        bl('pelvisZ', longDraw ? 0.05 : 0.0, longDraw ? -0.005 : 0.0, w, s, rec);
        bl('headRy', -coilYaw * 0.86, -relYaw * 0.80, w, s, rec);
        bl('headRx', 0.02, 0.03, w, s, rec);
        bl('headRz', -0.07, -0.05, w, s, rec);
        // bow arm (left): extended aim, slight recoil on release
        bl('lShRx', -1.42, -1.33, w, s, rec); bl('lShRy', longDraw ? 0.50 : 0.42, longDraw ? 0.46 : 0.40, w, s, rec);
        bl('lShRz', 0.12, 0.14, w, s, rec); bl('lElbRx', longDraw ? -0.04 : -0.10, longDraw ? -0.10 : -0.18, w, s, rec); bl('lElbRz', 0, 0, w, s, rec);
        // draw hand (right): pull to cheek -> snap open & follow-through
        bl('rShRx', -1.28, -0.88, w, s, rec); bl('rShRy', longDraw ? 0.34 : 0.22, longDraw ? -0.62 : -0.46, w, s, rec);
        bl('rShRz', longDraw ? 0.70 : 0.62, 0.06, w, s, rec); bl('rElbRx', longDraw ? -2.35 : -2.15, longDraw ? -0.26 : -0.44, w, s, rec); bl('rElbRz', 0.10, 0.0, w, s, rec);
        bl('wepRx', 1.55, 1.55, w, s, rec); bl('wepRy', 0.0, 0.0, w, s, rec); bl('wepRz', 0.0, 0.0, w, s, rec);
        bl('wepOffX', 0, 0, w, s, rec); bl('wepOffY', -0.264, -0.264, w, s, rec); bl('wepOffZ', 0.018, 0.018, w, s, rec);
        bl('lHipRx', -0.34, -0.22, w, s, rec); bl('lKneeRx', 0.40, 0.30, w, s, rec); bl('lHipRz', 0.10, 0.08, w, s, rec);
        bl('rHipRx', longDraw ? 0.30 : 0.22, 0.18, w, s, rec); bl('rKneeRx', 0.30, 0.22, w, s, rec); bl('rHipRz', -0.14, -0.14, w, s, rec);
        T.rShRx += trem; T.rShRy += trem * 0.9; T.rElbRx -= trem * 1.4; T.lShRx += trem * 0.5;
        T.cloakRx += 0.10 * hold + 0.16 * full;
        T.cloakRz += 0.10 * full;
        T.legLock = 0.92;
        T.bowLeft = true;
        break;
      }

      case 'a_volley': {
        const w = sstep(seg(p, 0.02, 0.24));
        const s = sstep(seg(p, 0.26, 0.46));
        const rec = sstep(seg(p, 0.66, 1.0));
        const sweep = Math.sin(PI * seg(p, 0.24, 0.62));
        bl('spineRy', -0.82, 0.12, w, s, rec); bl('spineRx', 0.02, 0.12, w, s, rec); bl('spineRz', 0.10, -0.10, w, s, rec);
        bl('headRy', 0.66, -0.10, w, s, rec); bl('headRx', 0.0, 0.02, w, s, rec); bl('headRz', -0.05, 0.03, w, s, rec);
        bl('pelvisRy', -0.26, 0.06, w, s, rec); bl('pelvisY', 0.82, 0.84, w, s, rec); bl('pelvisZ', -0.02, 0.04, w, s, rec);
        bl('lShRx', -1.36, -1.30, w, s, rec); bl('lShRy', 0.28, 0.92, w, s, rec); bl('lShRz', 0.24, 0.36, w, s, rec); bl('lElbRx', -0.08, -0.14, w, s, rec);
        bl('rShRx', -1.34, -0.94, w, s, rec); bl('rShRy', 0.30, -0.52, w, s, rec); bl('rShRz', 0.68, 0.08, w, s, rec); bl('rElbRx', -2.26, -0.52, w, s, rec); bl('rElbRz', 0.10, 0.0, w, s, rec);
        bl('wepRx', 1.48, 1.48, w, s, rec); bl('wepRy', 0.0, 0.0, w, s, rec); bl('wepRz', -0.18, -0.32, w, s, rec);
        bl('wepOffX', 0, 0, w, s, rec); bl('wepOffY', -0.264, -0.264, w, s, rec); bl('wepOffZ', 0.018, 0.018, w, s, rec);
        bl('lHipRx', -0.34, -0.28, w, s, rec); bl('lKneeRx', 0.42, 0.36, w, s, rec); bl('lHipRz', 0.12, 0.10, w, s, rec);
        bl('rHipRx', 0.24, 0.22, w, s, rec); bl('rKneeRx', 0.30, 0.26, w, s, rec); bl('rHipRz', -0.14, -0.14, w, s, rec);
        T.spineRz += -0.06 * sweep * (1 - rec); T.headRz += 0.04 * sweep * (1 - rec);
        T.lShRy += 0.30 * sweep * (1 - rec);
        T.cloakRx += 0.12 * w * (1 - s) + 0.28 * sweep;
        T.cloakRz += -0.22 * sweep * (1 - rec);
        T.legLock = 0.72;
        T.bowLeft = true;
        break;
      }

      case 'a_rail': {
        const w = sstep(seg(p, 0.02, 0.26));
        const s = sstep(seg(p, 0.44, 0.57));
        const rec = sstep(seg(p, 0.68, 1.0));
        const hold = w * (1 - s) * (1 - rec);
        const full = s * (1 - rec);
        const trem = Math.sin(timeVal * 52.0) * 0.012 * hold * sstep(seg(p, 0.14, 0.34));
        bl('pelvisY', 0.66, 0.70, w, s, rec); bl('pelvisZ', -0.02, -0.06, w, s, rec); bl('pelvisRx', 0.12, 0.04, w, s, rec); bl('pelvisRy', -0.20, -0.16, w, s, rec);
        bl('spineRy', -0.72, -0.40, w, s, rec); bl('spineRx', 0.14, -0.22, w, s, rec); bl('spineRz', 0.05, -0.04, w, s, rec);
        bl('headRy', 0.60, 0.44, w, s, rec); bl('headRx', 0.0, -0.10, w, s, rec); bl('headRz', -0.06, 0.0, w, s, rec);
        bl('lShRx', -1.46, -1.58, w, s, rec); bl('lShRy', 0.56, 0.42, w, s, rec); bl('lShRz', 0.10, 0.14, w, s, rec); bl('lElbRx', -0.05, -0.32, w, s, rec);
        bl('rShRx', -1.36, -0.62, w, s, rec); bl('rShRy', 0.32, -0.62, w, s, rec); bl('rShRz', 0.66, 0.02, w, s, rec); bl('rElbRx', -2.30, -0.30, w, s, rec); bl('rElbRz', 0.10, 0.0, w, s, rec);
        bl('wepRx', 1.53, 1.92, w, s, rec); bl('wepRy', 0.0, 0.0, w, s, rec); bl('wepRz', 0.0, 0.0, w, s, rec);
        bl('wepOffX', 0, 0, w, s, rec); bl('wepOffY', -0.264, -0.264, w, s, rec); bl('wepOffZ', 0.018, 0.018, w, s, rec);
        bl('lHipRx', -0.86, -0.80, w, s, rec); bl('lKneeRx', 1.10, 1.04, w, s, rec); bl('lHipRz', 0.20, 0.18, w, s, rec);
        bl('rHipRx', 0.14, 0.20, w, s, rec); bl('rKneeRx', 0.95, 0.88, w, s, rec); bl('rHipRz', -0.20, -0.18, w, s, rec); bl('rHipRy', 0.22, 0.20, w, s, rec);
        T.rShRx += trem; T.rShRy += trem; T.rElbRx -= trem * 1.5; T.spineRx += trem * 0.6; T.lShRx += trem * 0.4;
        T.cloakRx += 0.10 * hold + 0.18 * full;
        T.squashAdd += 0.05 * hold;
        T.legLock = 0.22;
        T.bowLeft = true;
        break;
      }

      case 'a_trap': {
        const w = sstep(seg(p, 0.02, 0.26));
        const s = sstep(seg(p, 0.30, 0.48));
        const rec = sstep(seg(p, 0.64, 1.0));
        bl('pelvisY', 0.58, 0.64, w, s, rec); bl('pelvisZ', -0.02, 0.08, w, s, rec); bl('pelvisRx', 0.20, 0.22, w, s, rec); bl('pelvisRy', 0.14, -0.14, w, s, rec);
        bl('spineRx', 0.44, 0.56, w, s, rec); bl('spineRy', 0.30, -0.34, w, s, rec); bl('spineRz', -0.05, 0.08, w, s, rec);
        bl('headRy', -0.26, 0.28, w, s, rec); bl('headRx', -0.12, -0.05, w, s, rec);
        bl('lHipRx', -0.95, -0.88, w, s, rec); bl('lKneeRx', 1.35, 1.28, w, s, rec); bl('lHipRz', 0.16, 0.16, w, s, rec);
        bl('rHipRx', -0.55, -0.48, w, s, rec); bl('rKneeRx', 1.20, 1.12, w, s, rec); bl('rHipRz', -0.16, -0.16, w, s, rec);
        bl('lShRx', -0.36, -0.10, w, s, rec); bl('lShRy', 0.10, 0.15, w, s, rec); bl('lShRz', 0.55, 0.62, w, s, rec); bl('lElbRx', -0.55, -0.35, w, s, rec);
        bl('wepRx', 0.98, 0.55, w, s, rec); bl('wepRz', -0.18, -0.14, w, s, rec);
        bl('wepOffX', 0, 0, w, s, rec); bl('wepOffY', -0.264, -0.264, w, s, rec); bl('wepOffZ', 0.018, 0.018, w, s, rec);
        bl('rShRx', 0.55, -0.86, w, s, rec); bl('rShRy', -0.10, 0.30, w, s, rec); bl('rShRz', -0.30, -0.06, w, s, rec); bl('rElbRx', -0.45, -0.15, w, s, rec); bl('rElbRz', 0.0, 0.20, w, s, rec);
        T.squashAdd += 0.10 * w * (1 - s) * (1 - rec) + 0.06 * s * (1 - rec);
        T.cloakRx += 0.15 * w * (1 - s) + 0.20 * s * (1 - rec);
        const flick = Math.sin(PI * seg(p, 0.46, 0.64));
        T.rShRx += -0.25 * flick; T.rElbRx += -0.20 * flick;
        T.bowLeft = true;
        break;
      }

      case 'a_rain': {
        const w = sstep(seg(p, 0.02, 0.30));
        const s = sstep(seg(p, 0.34, 0.54));
        const rec = sstep(seg(p, 0.78, 1.0));
        const hold = w * (1 - s) * (1 - rec);
        bl('pelvisY', 0.86, 0.905, w, s, rec); bl('pelvisZ', -0.04, 0.0, w, s, rec); bl('pelvisRx', -0.08, -0.12, w, s, rec); bl('pelvisRy', -0.18, -0.14, w, s, rec);
        bl('spineRx', -0.30, -0.42, w, s, rec); bl('spineRy', -0.50, -0.38, w, s, rec); bl('spineRz', 0.04, -0.02, w, s, rec);
        bl('headRx', -0.42, -0.54, w, s, rec); bl('headRy', 0.42, 0.34, w, s, rec);
        bl('lShRx', -2.25, -2.46, w, s, rec); bl('lShRy', 0.28, 0.24, w, s, rec); bl('lShRz', 0.22, 0.26, w, s, rec); bl('lElbRx', -0.20, -0.06, w, s, rec);
        bl('wepRx', 1.72, 1.80, w, s, rec); bl('wepRy', 0.0, 0.0, w, s, rec); bl('wepRz', 0.0, 0.0, w, s, rec);
        bl('wepOffX', 0, 0, w, s, rec); bl('wepOffY', -0.264, -0.264, w, s, rec); bl('wepOffZ', 0.018, 0.018, w, s, rec);
        bl('rShRx', -1.76, -1.46, w, s, rec); bl('rShRy', 0.28, -0.36, w, s, rec); bl('rShRz', 0.58, 0.16, w, s, rec); bl('rElbRx', -2.05, -0.66, w, s, rec);
        bl('lHipRx', -0.30, -0.08, w, s, rec); bl('lKneeRx', 0.42, 0.10, w, s, rec); bl('lHipRz', 0.12, 0.10, w, s, rec);
        bl('rHipRx', 0.22, 0.14, w, s, rec); bl('rKneeRx', 0.34, 0.10, w, s, rec); bl('rHipRz', -0.12, -0.10, w, s, rec);
        T.cloakRx += 0.25 * hold + 0.35 * s * (1 - rec);
        T.stretchAdd += 0.04 * s * (1 - rec);
        T.legLock = 0.50;
        T.bowLeft = true;
        break;
      }

      // ==================== MAGE ====================
      case 'm_bolt': {
        const w = sstep(seg(p, 0.02, 0.28));
        const s = sstep(seg(p, 0.30, 0.46));
        const rec = sstep(seg(p, 0.58, 1.0));
        if (combo === 1) {
          // left-hand sweeping palm thrust + staff swept wide
          bl('spineRy', -0.34, 0.40, w, s, rec); bl('spineRx', 0.02, 0.12, w, s, rec); bl('spineRz', 0.06, -0.08, w, s, rec);
          bl('headRy', 0.26, -0.28, w, s, rec); bl('headRx', 0.0, 0.02, w, s, rec);
          bl('pelvisRy', -0.12, 0.16, w, s, rec); bl('pelvisY', 0.85, 0.84, w, s, rec); bl('pelvisZ', -0.02, 0.05, w, s, rec);
          bl('rShRx', -0.82, -0.55, w, s, rec); bl('rShRy', 0.25, -0.55, w, s, rec); bl('rShRz', 0.15, -0.72, w, s, rec); bl('rElbRx', -1.05, -0.85, w, s, rec); bl('rElbRz', 0.0, -0.10, w, s, rec);
          bl('wepRx', 2.05, 2.15, w, s, rec); bl('wepRy', -0.14, 0.12, w, s, rec); bl('wepRz', 0.18, 0.26, w, s, rec);
          bl('lShRx', -0.50, -1.34, w, s, rec); bl('lShRy', 0.35, -0.25, w, s, rec); bl('lShRz', 0.70, 0.04, w, s, rec); bl('lElbRx', -1.35, -0.16, w, s, rec); bl('lElbRz', 0.0, -0.28, w, s, rec);
          bl('lHipRx', -0.16, -0.30, w, s, rec); bl('lKneeRx', 0.22, 0.38, w, s, rec); bl('lHipRz', 0.10, 0.08, w, s, rec);
          bl('rHipRx', 0.10, 0.16, w, s, rec); bl('rKneeRx', 0.16, 0.20, w, s, rec); bl('rHipRz', -0.10, -0.10, w, s, rec);
          bl('wepOffZ', 0.018, 0.018, w, s, rec);
          T.cloakRx += 0.10 * w + 0.22 * s * (1 - rec);
          T.cloakRz += -0.16 * s * (1 - rec);
        } else if (combo === 2) {
          // deep two-handed arcane weave (biggest flourish)
          bl('spineRy', 0.46, -0.52, w, s, rec); bl('spineRx', -0.06, 0.20, w, s, rec); bl('spineRz', -0.08, 0.08, w, s, rec);
          bl('headRy', -0.36, 0.34, w, s, rec); bl('headRx', 0.0, 0.04, w, s, rec);
          bl('pelvisRy', 0.18, -0.20, w, s, rec); bl('pelvisY', 0.82, 0.82, w, s, rec); bl('pelvisZ', -0.03, 0.09, w, s, rec);
          bl('rShRx', -1.55, -1.62, w, s, rec); bl('rShRy', -0.62, 0.24, w, s, rec); bl('rShRz', -0.45, -0.10, w, s, rec); bl('rElbRx', -1.55, -0.08, w, s, rec); bl('rElbRz', -0.15, 0.0, w, s, rec);
          bl('wepRx', 3.25, 2.85, w, s, rec); bl('wepRy', 0.12, -0.10, w, s, rec); bl('wepRz', 0.14, 0.16, w, s, rec);
          bl('lShRx', -0.75, -0.95, w, s, rec); bl('lShRy', 0.55, -0.45, w, s, rec); bl('lShRz', 0.75, 0.12, w, s, rec); bl('lElbRx', -0.65, -0.35, w, s, rec); bl('lElbRz', 0.0, 0.35, w, s, rec);
          bl('lHipRx', -0.22, -0.42, w, s, rec); bl('lKneeRx', 0.30, 0.52, w, s, rec); bl('lHipRz', 0.10, 0.08, w, s, rec);
          bl('rHipRx', 0.12, 0.26, w, s, rec); bl('rKneeRx', 0.20, 0.24, w, s, rec); bl('rHipRz', -0.10, -0.10, w, s, rec);
          bl('wepOffZ', 0.018, 0.018, w, s, rec);
          T.cloakRx += 0.12 * w + 0.30 * s * (1 - rec);
          T.cloakRz += 0.18 * s * (1 - rec);
        } else {
          // right staff thrust + left palm sweep
          bl('spineRy', 0.34, -0.42, w, s, rec); bl('spineRx', -0.04, 0.16, w, s, rec); bl('spineRz', -0.06, 0.06, w, s, rec);
          bl('headRy', -0.28, 0.30, w, s, rec); bl('headRx', 0.0, 0.03, w, s, rec);
          bl('pelvisRy', 0.12, -0.16, w, s, rec); bl('pelvisY', 0.85, 0.84, w, s, rec); bl('pelvisZ', -0.02, 0.07, w, s, rec);
          bl('rShRx', -0.95, -1.42, w, s, rec); bl('rShRy', -0.55, 0.30, w, s, rec); bl('rShRz', -0.52, -0.06, w, s, rec); bl('rElbRx', -1.75, -0.14, w, s, rec); bl('rElbRz', -0.15, 0.0, w, s, rec);
          bl('wepRx', 2.85, 2.68, w, s, rec); bl('wepRy', 0.12, -0.08, w, s, rec); bl('wepRz', 0.12, 0.16, w, s, rec);
          bl('lShRx', -0.60, -1.18, w, s, rec); bl('lShRy', 0.45, -0.42, w, s, rec); bl('lShRz', 0.62, 0.08, w, s, rec); bl('lElbRx', -0.72, -0.42, w, s, rec); bl('lElbRz', 0.0, 0.30, w, s, rec);
          bl('lHipRx', -0.18, -0.34, w, s, rec); bl('lKneeRx', 0.24, 0.42, w, s, rec); bl('lHipRz', 0.10, 0.08, w, s, rec);
          bl('rHipRx', 0.12, 0.20, w, s, rec); bl('rKneeRx', 0.18, 0.22, w, s, rec); bl('rHipRz', -0.10, -0.10, w, s, rec);
          bl('wepOffZ', 0.018, 0.018, w, s, rec);
          T.cloakRx += 0.10 * w + 0.25 * s * (1 - rec);
          T.cloakRz += 0.15 * s * (1 - rec);
        }
        T.legLock = combo === 2 ? 0.86 : 0.92;
        if (p > 0.30 && p < 0.52) { T.swingTrail = 1; T.trailColor = COL_ARCANE; }
        break;
      }

      case 'm_lightning': {
        const w = sstep(seg(p, 0.02, 0.24));
        const s = sstep(seg(p, 0.28, 0.44));
        const rec = sstep(seg(p, 0.68, 1.0));
        const hold = w * (1 - s) * (1 - rec);
        const full = s * (1 - rec);
        const jit = Math.sin(timeVal * 64.0) * 0.032 * full * (0.5 + 0.5 * Math.sin(timeVal * 17.0));
        bl('pelvisY', 0.90, 0.86, w, s, rec); bl('pelvisZ', -0.02, 0.03, w, s, rec); bl('pelvisRx', -0.04, 0.04, w, s, rec);
        bl('spineRx', -0.22, 0.16, w, s, rec); bl('spineRy', 0.10, 0.26, w, s, rec); bl('spineRz', -0.04, -0.06, w, s, rec);
        bl('headRx', -0.36, -0.18, w, s, rec); bl('headRy', -0.05, 0.12, w, s, rec);
        bl('rShRx', -2.75, -2.62, w, s, rec); bl('rShRy', 0.08, 0.05, w, s, rec); bl('rShRz', -0.20, -0.26, w, s, rec); bl('rElbRx', -0.25, -0.18, w, s, rec);
        bl('wepRx', 3.05, 3.15, w, s, rec); bl('wepRy', 0.08, 0.06, w, s, rec); bl('wepRz', 0.12, 0.10, w, s, rec);
        bl('lShRx', -0.75, -1.44, w, s, rec); bl('lShRy', -0.30, -0.10, w, s, rec); bl('lShRz', 0.10, -0.02, w, s, rec); bl('lElbRx', -1.85, -0.08, w, s, rec); bl('lElbRz', 0.0, -0.20, w, s, rec);
        bl('lHipRx', -0.14, -0.20, w, s, rec); bl('lKneeRx', 0.20, 0.30, w, s, rec); bl('lHipRz', 0.14, 0.14, w, s, rec);
        bl('rHipRx', -0.10, 0.12, w, s, rec); bl('rKneeRx', 0.18, 0.24, w, s, rec); bl('rHipRz', -0.14, -0.14, w, s, rec);
        T.lShRx += jit; T.lElbRx -= jit * 1.2; T.spineRx += jit * 0.5; T.rShRx += jit * 0.4; T.headRx += jit * 0.3;
        T.stretchAdd += 0.05 * hold + 0.03 * full;
        T.cloakRx += 0.30 * hold + 0.42 * full;
        T.cloakRz += 0.16 * Math.sin(timeVal * 29.0) * (hold + full);
        T.legLock = 0.42;
        if (p > 0.26 && p < 0.56) { T.swingTrail = 1; T.trailColor = COL_LIGHTNING; }
        break;
      }

      case 'm_blink': {
        const w = sstep(seg(p, 0.02, 0.28));
        const s = sstep(seg(p, 0.32, 0.50));
        const rec = sstep(seg(p, 0.74, 1.0));
        const hold = s * (1 - rec);
        bl('pelvisY', 0.68, 0.92, w, s, rec); bl('pelvisZ', -0.02, 0.04, w, s, rec); bl('pelvisRx', 0.10, -0.04, w, s, rec);
        bl('spineRx', 0.32, -0.18, w, s, rec); bl('spineRy', -0.18, 0.32, w, s, rec); bl('spineRz', 0.05, -0.08, w, s, rec);
        bl('headRx', 0.25, -0.16, w, s, rec); bl('headRy', 0.10, -0.22, w, s, rec);
        bl('rShRx', -0.72, -1.25, w, s, rec); bl('rShRy', 0.35, -0.85, w, s, rec); bl('rShRz', 0.25, -0.72, w, s, rec); bl('rElbRx', -1.85, -0.45, w, s, rec);
        bl('wepRx', 2.75, 2.35, w, s, rec); bl('wepRy', 0.14, 0.12, w, s, rec); bl('wepRz', 0.18, 0.24, w, s, rec);
        bl('lShRx', -0.80, -0.85, w, s, rec); bl('lShRy', -0.25, 0.60, w, s, rec); bl('lShRz', -0.10, 1.15, w, s, rec); bl('lElbRx', -1.75, -0.42, w, s, rec); bl('lElbRz', 0.0, 0.20, w, s, rec);
        bl('lHipRx', -0.62, -0.16, w, s, rec); bl('lKneeRx', 0.95, 0.24, w, s, rec); bl('lHipRz', 0.12, 0.10, w, s, rec); bl('lHipRy', -0.06, -0.12, w, s, rec);
        bl('rHipRx', -0.46, 0.22, w, s, rec); bl('rKneeRx', 0.88, 0.30, w, s, rec); bl('rHipRz', -0.12, -0.20, w, s, rec); bl('rHipRy', 0.06, 0.20, w, s, rec);
        T.squashAdd += 0.08 * w * (1 - s) * (1 - rec);
        T.stretchAdd += 0.04 * hold;
        T.rootYOff += 0.12 * Math.sin(PI * seg(p, 0.32, 0.62));
        T.cloakRx += -0.10 * w * (1 - s) + 0.45 * hold;
        T.cloakRz += 0.28 * hold;
        if (p > 0.34 && p < 0.66) { T.swingTrail = 1; T.trailColor = COL_BLINK; }
        break;
      }

      case 'm_frostnova': {
        const w = sstep(seg(p, 0.02, 0.26));
        const s = sstep(seg(p, 0.28, 0.46));
        const rec = sstep(seg(p, 0.68, 1.0));
        const hold = s * (1 - rec);
        const trem = Math.sin(timeVal * 50.0) * 0.015 * hold;
        bl('pelvisY', 0.68, 0.94, w, s, rec); bl('pelvisZ', -0.02, 0.02, w, s, rec); bl('pelvisRx', 0.14, -0.05, w, s, rec); bl('pelvisRy', 0, 0, w, s, rec); bl('pelvisRz', 0, 0, w, s, rec);
        bl('spineRx', 0.36, -0.30, w, s, rec); bl('spineRy', 0.0, 0.0, w, s, rec); bl('spineRz', 0.0, 0.0, w, s, rec);
        bl('headRx', 0.22, -0.34, w, s, rec); bl('headRy', 0.0, 0.0, w, s, rec); bl('headRz', 0, 0, w, s, rec);
        bl('rShRx', -0.80, -0.25, w, s, rec); bl('rShRy', 0.42, 0.15, w, s, rec); bl('rShRz', 0.35, -1.45, w, s, rec); bl('rElbRx', -1.95, -0.12, w, s, rec); bl('rElbRz', 0.0, -0.10, w, s, rec);
        bl('wepRx', 2.95, 1.45, w, s, rec); bl('wepRy', 0.16, 0.0, w, s, rec); bl('wepRz', 0.20, 0.30, w, s, rec);
        bl('lShRx', -0.85, -0.25, w, s, rec); bl('lShRy', -0.42, -0.15, w, s, rec); bl('lShRz', -0.30, 1.45, w, s, rec); bl('lElbRx', -1.90, -0.12, w, s, rec); bl('lElbRz', 0.0, 0.10, w, s, rec);
        bl('lHipRx', -0.60, -0.06, w, s, rec); bl('lKneeRx', 0.95, 0.08, w, s, rec); bl('lHipRz', 0.14, 0.22, w, s, rec);
        bl('rHipRx', -0.60, -0.06, w, s, rec); bl('rKneeRx', 0.95, 0.08, w, s, rec); bl('rHipRz', -0.14, -0.22, w, s, rec);
        T.spineRx += trem; T.headRx += trem * 0.6; T.rShRx += trem; T.lShRx -= trem;
        T.squashAdd += 0.08 * w * (1 - s) * (1 - rec);
        T.stretchAdd += 0.06 * hold;
        T.rootYOff += 0.05 * Math.sin(PI * seg(p, 0.28, 0.68));
        T.cloakRx += -0.10 * w * (1 - s) + 0.72 * s * (1 - rec);
        T.cloakRz += 0.20 * Math.sin(timeVal * 11.0) * hold;
        if (p > 0.30 && p < 0.60) { T.swingTrail = 1; T.trailColor = COL_FROST; }
        break;
      }

      case 'm_meteor': {
        const w = sstep(seg(p, 0.02, 0.28));
        const s = sstep(seg(p, 0.48, 0.64));
        const rec = sstep(seg(p, 0.80, 1.0));
        const holdW = w * (1 - s) * (1 - rec);
        const holdS = s * (1 - rec);
        const skyTrem = Math.sin(timeVal * 47.0) * 0.018 * holdW * sstep(seg(p, 0.22, 0.36));
        const impVib = Math.sin(timeVal * 58.0) * 0.014 * holdS * sstep(seg(p, 0.62, 0.70));
        bl('pelvisY', 0.92, 0.66, w, s, rec); bl('pelvisZ', -0.05, 0.10, w, s, rec); bl('pelvisRx', -0.10, 0.10, w, s, rec);
        bl('spineRx', -0.42, 0.66, w, s, rec); bl('spineRy', 0.04, -0.06, w, s, rec); bl('spineRz', 0.0, 0.0, w, s, rec);
        bl('headRx', -0.50, 0.20, w, s, rec); bl('headRy', 0.0, 0.0, w, s, rec);
        bl('rShRx', -2.80, -0.58, w, s, rec); bl('rShRy', 0.15, 0.10, w, s, rec); bl('rShRz', -0.15, 0.02, w, s, rec); bl('rElbRx', -0.50, -0.18, w, s, rec);
        bl('lShRx', -2.70, -0.35, w, s, rec); bl('lShRy', -0.20, 0.20, w, s, rec); bl('lShRz', 0.05, 0.62, w, s, rec); bl('lElbRx', -0.55, -0.90, w, s, rec);
        bl('wepRx', 3.30, 1.96, w, s, rec); bl('wepRy', 0.05, 0.0, w, s, rec); bl('wepRz', 0.08, 0.06, w, s, rec);
        bl('lHipRx', -0.18, -0.88, w, s, rec); bl('lKneeRx', 0.20, 1.15, w, s, rec); bl('lHipRz', 0.12, 0.18, w, s, rec);
        bl('rHipRx', 0.18, -0.45, w, s, rec); bl('rKneeRx', 0.16, 1.05, w, s, rec); bl('rHipRz', -0.12, -0.18, w, s, rec);
        T.spineRx += skyTrem + impVib; T.rShRx += skyTrem * 0.8 + impVib; T.lShRx += skyTrem + impVib; T.headRx += skyTrem * 0.4 + impVib * 0.6;
        T.rootPitchAdd += -0.06 * holdW + 0.07 * holdS;
        T.stretchAdd += 0.08 * holdW;
        T.squashAdd += 0.10 * holdS;
        T.cloakRx += 0.25 * holdW + 0.45 * holdS;
        if (p > 0.46 && p < 0.74) { T.swingTrail = 1; T.trailColor = COL_FIRE; }
        break;
      }

      case 'm_tempest': {
        const w = sstep(seg(p, 0.0, 0.18)) * (1 - sstep(seg(p, 0.84, 1.0)));
        const th = timeVal * 9.0;
        const s1 = Math.sin(th), c1 = Math.cos(th), s2 = Math.sin(th + 0.8), c2 = Math.cos(th + 0.6);
        mixTo('pelvisY', 0.90 + 0.02 * s1, w); mixTo('pelvisZ', 0.0, w); mixTo('pelvisRx', -0.04, w); mixTo('pelvisRy', 0.10 * s1, w); mixTo('pelvisRz', 0.0, w);
        mixTo('spineRx', -0.08, w); mixTo('spineRy', 0.14 * s1, w); mixTo('spineRz', 0.04 * c1, w);
        mixTo('headRx', -0.16, w); mixTo('headRy', 0.22 * s2, w); mixTo('headRz', 0.05 * c1, w);
        mixTo('lHipRx', -0.24 + 0.06 * c2, w); mixTo('lKneeRx', 0.48 + 0.08 * s2, w); mixTo('lHipRz', 0.11, w); mixTo('lHipRy', -0.10, w);
        mixTo('rHipRx', -0.12 - 0.06 * c2, w); mixTo('rKneeRx', 0.38 - 0.08 * s2, w); mixTo('rHipRz', -0.11, w); mixTo('rHipRy', 0.10, w);
        mixTo('rShRx', -1.85 + 0.20 * s1, w); mixTo('rShRy', 0.55 * s2, w); mixTo('rShRz', -0.55 + 0.32 * c1, w); mixTo('rElbRx', -0.62 + 0.22 * c2, w); mixTo('rElbRz', 0.10 * s1, w);
        mixTo('wepRx', 2.75 + 0.22 * c2, w); mixTo('wepRy', 0.22 * s2, w); mixTo('wepRz', 0.20 + 0.16 * s1, w);
        mixTo('lShRx', -1.22 + 0.22 * c1, w); mixTo('lShRy', -0.45 * s2, w); mixTo('lShRz', 0.55 + 0.30 * s2, w); mixTo('lElbRx', -0.55 + 0.20 * s1, w); mixTo('lElbRz', 0.15 * c1, w);
        T.rootYOff += 0.14 * w + 0.02 * Math.sin(timeVal * 3.2) * w;
        T.cloakRx += 0.55 * w + 0.16 * Math.sin(th) * w;
        T.cloakRz += 0.36 * Math.sin(th + 1.2) * w;
        T.squashAdd = 0; T.stretchAdd = 0.02 * w;
        if (w > 0.05) { T.swingTrail = 1; T.trailColor = COL_ARCANE; }
        break;
      }

      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // Title preview pose (natural breathing, weight shift, contrapposto)
  // --------------------------------------------------------------------------
  function evalTitlePreview(pose, timeVal, cid, isWarrior, isArcher, isMage, titleOpts) {
    const breathPhase = timeVal * 2.0 + (isWarrior ? 0.0 : isMage ? 1.7 : 3.2);
    const breath = Math.sin(breathPhase);
    const sway = Math.sin(timeVal * 0.72 + (isMage ? 1.1 : 0.2)) * 0.018;
    const slowShift = Math.sin(timeVal * 0.36 + (isMage ? 0.4 : isArcher ? 1.3 : 2.1));
    const shift2 = Math.sin(timeVal * 0.56 + (isMage ? 2.4 : isArcher ? 0.9 : 3.6));
    const cpHipShift = isMage ? -0.044 : isWarrior ? 0.034 : 0.030;
    const cpPelvisRoll = isMage ? 0.072 : isWarrior ? -0.052 : -0.048;
    const cpSpineRoll = -cpPelvisRoll * 1.16;
    const cpSpineYaw = isMage ? -0.10 : isWarrior ? 0.08 : -0.09;

    pose.rootPitch = 0; pose.rootYawOff = 0; pose.rootRoll = 0; pose.rootYOff = 0;
    pose.squashY = 1 + breath * 0.004; pose.stretchXZ = 1 - breath * 0.002;
    pose.pelvisX = sway * 0.4 + cpHipShift + slowShift * 0.010 + shift2 * 0.012;
    pose.pelvisY = 0.88 + breath * 0.006 - 0.012;
    pose.pelvisZ = 0;
    pose.pelvisRx = 0;
    pose.pelvisRy = (isMage ? 0.08 : -0.05) + slowShift * 0.030 + shift2 * 0.012;
    pose.pelvisRz = sway * 0.55 + cpPelvisRoll + slowShift * 0.026 + shift2 * 0.024;

    // relaxed contrapposto legs (weight-bearing straight leg vs softer knee)
    pose.lHipRx = isMage ? -0.04 : isWarrior ? -0.15 : -0.16;
    pose.rHipRx = isMage ? -0.18 : isWarrior ? 0.03 : 0.04;
    pose.lKneeRx = isMage ? 0.04 : isWarrior ? 0.18 : 0.20;
    pose.rKneeRx = isMage ? 0.24 : isWarrior ? 0.04 : 0.05;
    pose.lHipRz = -0.048 - cpPelvisRoll * 0.85;
    pose.rHipRz = 0.048 - cpPelvisRoll * 0.85;
    pose.lHipRy = isMage ? -0.06 : -0.16;
    pose.rHipRy = isMage ? 0.22 : 0.12;

    pose.spineRx = breath * 0.010 + slowShift * 0.008;
    pose.spineRy = cpSpineYaw + slowShift * 0.03;
    pose.spineRz = cpSpineRoll - slowShift * 0.022;

    pose.headRx = -breath * 0.012 + slowShift * 0.010;
    pose.headRy = (isWarrior ? -0.16 : isArcher ? 0.20 : 0.09 + Math.sin(timeVal * 0.55) * 0.06) - slowShift * 0.04;
    pose.headRz = isMage ? -0.045 : isWarrior ? 0.032 : 0.038;

    pose.rElbRz = 0; pose.lElbRz = 0;
    if (isMage) {
      // right hand grips hero_twisted_staff mid-shaft: butt (-0.92) plants cleanly on dirt, orb glows clear above shoulder
      pose.rShRx = -0.26 + breath * 0.020; pose.rShRy = -0.10; pose.rShRz = -0.26 - slowShift * 0.015; pose.rElbRx = -0.68 - breath * 0.025;
      pose.lShRx = -0.36 + breath * 0.015; pose.lShRy = -0.18; pose.lShRz = 0.18; pose.lElbRx = -0.78 + breath * 0.020;
      pose.wepRx = 1.04; pose.wepRy = 0.06; pose.wepRz = 0.34; pose.wepOffX = 0; pose.wepOffY = -0.264; pose.wepOffZ = 0.02;
      pose.shieldRx = 0.65; pose.shieldRy = 0.46; pose.shieldRz = -0.06;
    } else if (isWarrior) {
      // D2R Campfire Warrior: right arm hangs at low-ready, blade points down-forward-outward (+wepRz clears right leg/hip!)
      pose.rShRx = -0.10 + breath * 0.020; pose.rShRy = -0.12; pose.rShRz = -0.28 - slowShift * 0.015; pose.rElbRx = -0.22 - breath * 0.022;
      pose.lShRx = -0.24 + breath * 0.020; pose.lShRy = 0.14; pose.lShRz = 0.26; pose.lElbRx = -0.58 + breath * 0.025;
      pose.wepRx = 2.55; pose.wepRy = -0.12; pose.wepRz = 0.30; pose.wepOffX = 0; pose.wepOffY = -0.264; pose.wepOffZ = 0.018;
      pose.shieldRx = 0.84; pose.shieldRy = 0.58; pose.shieldRz = -0.04;
    } else {
      // archer holds hero_recurve_bow in left hand (+X), right hand poised near hip/quiver
      pose.rShRx = -0.16 + breath * 0.020; pose.rShRy = 0.06; pose.rShRz = -0.18; pose.rElbRx = -0.44 - breath * 0.025;
      pose.lShRx = -0.24 + breath * 0.015; pose.lShRy = 0.12; pose.lShRz = 0.22 + slowShift * 0.015; pose.lElbRx = -0.42 + breath * 0.020;
      pose.wepRx = 0.76; pose.wepRy = -0.14; pose.wepRz = -0.16; pose.wepOffX = 0; pose.wepOffY = -0.264; pose.wepOffZ = 0.018;
      pose.shieldRx = 0.65; pose.shieldRy = 0.46; pose.shieldRz = -0.06;
    }

    // gentle campfire cloak rustle
    pose.cloakRx = 0.075 + Math.sin(timeVal * 2.1 + breathPhase * 0.5) * 0.022 + Math.sin(timeVal * 7.3 + 0.6) * 0.008 + (isArcher ? 0.015 : 0);
    pose.cloakRz = Math.sin(timeVal * 1.4 + 0.8) * 0.035 + Math.cos(timeVal * 5.2) * 0.010;

    pose.bowInLeftHand = isArcher;
    pose.isSwingTrailActive = false;
    pose.trailColorHint = null;
    sanitizeHeroPose(pose);
  }

  // --------------------------------------------------------------------------
  // 4) HERO POSE EVALUATOR
  // --------------------------------------------------------------------------
  function evalHeroPose(hero, dt, timeVal, isPreview, titleOpts) {
    const pose = heroPose;
    if (!hero || typeof hero !== 'object') {
      evalTitlePreview(pose, fin(timeVal, 0), 'warrior', true, false, false, titleOpts);
      return pose;
    }
    const rawDt = fin(dt, frameDt);
    dt = rawDt < 0.0001 ? 0.0001 : rawDt > 0.05 ? 0.05 : rawDt;
    timeVal = fin(timeVal, frameTime);

    const classRaw = hero.classId || hero.class || 'warrior';
    const classDef = (SOA.CLASSES && SOA.CLASSES[classRaw]) || (SOA.CLASSES && SOA.CLASSES.warrior) || null;
    const cid = classDef ? classDef.id : (classRaw === 'mage' || classRaw === 'archer') ? classRaw : 'warrior';
    const isWarrior = cid === 'warrior', isArcher = cid === 'archer', isMage = cid === 'mage';

    if (isPreview) {
      evalTitlePreview(pose, timeVal, cid, isWarrior, isArcher, isMage, titleOpts);
      return pose;
    }

    const rig = ensureRig(hero);
    const eq = hero.equipped || hero.equipment || EMPTY_OBJ;
    const wepItem = eq.weapon || null;
    const offItem = eq.offhand || null;
    const wSubtype = (wepItem && wepItem.subtype) || (classDef && classDef.preferredWeapons && classDef.preferredWeapons[0]) || 'sword';
    const isRanged = wSubtype === 'bow' || wSubtype === 'crossbow';
    const isStaff = wSubtype === 'staff' || wSubtype === 'wand';
    const offSub = (offItem && offItem.subtype) || (classDef && classDef.preferredOffhand) || null;
    const hasShield = offSub === 'shield' || offSub === 'tower_shield';

    const anim = hero.anim || null;
    const animState = (anim && anim.state) || hero.animState || 'idle';
    const angle = fin(hero.angle, fin(hero.ry, fin(hero.facing, 0)));
    const sinA = Math.sin(angle), cosA = Math.cos(angle);

    // ---- velocity / acceleration telemetry (teleport-safe) ----
    const vx = fin(hero.vx, 0), vz = fin(hero.vz, 0);
    const rawSpeed = Math.hypot(vx, vz);
    const speed = rawSpeed > 10.5 ? 10.5 : rawSpeed;
    let speedNormT;
    if (typeof hero.moveSpeedNorm === 'number' && isFinite(hero.moveSpeedNorm)) speedNormT = clamp(hero.moveSpeedNorm, 0, 1);
    else speedNormT = clamp(speed / 6.4, 0, 1);
    if (speed < 0.06 && speedNormT < 0.1) speedNormT = 0;

    let accFwdRaw = 0, accRightRaw = 0;
    if (rig.hasPrevVel) {
      const adx = (vx - rig.prevVx) / dt, adz = (vz - rig.prevVz) / dt;
      if (isFinite(adx) && isFinite(adz) && Math.hypot(adx, adz) < 160) {
        accFwdRaw = clamp(adx * sinA + adz * cosA, -110, 110);
        accRightRaw = clamp(-adx * cosA + adz * sinA, -110, 110);
      }
    }
    rig.prevVx = vx; rig.prevVz = vz; rig.hasPrevVel = true;
    const accK = 1 - Math.exp(-9 * dt);
    rig.accFwd += (accFwdRaw - rig.accFwd) * accK;
    rig.accRight += (accRightRaw - rig.accRight) * accK;

    // ---- yaw rate / turn banking ----
    let yawRateRaw;
    if (typeof hero.turnRate === 'number' && isFinite(hero.turnRate)) yawRateRaw = hero.turnRate;
    else if (typeof hero.yawRate === 'number' && isFinite(hero.yawRate)) yawRateRaw = hero.yawRate;
    else {
      const inst = wrapPi(angle - rig.prevYaw) / dt;
      yawRateRaw = Math.abs(inst) > 18 ? 0 : inst;
    }
    rig.prevYaw = angle;
    rig.yawRate += (clamp(yawRateRaw, -12, 12) - rig.yawRate) * (1 - Math.exp(-10 * dt));

    // ---- distance-driven stride phase ----
    // hero.strideDist (radians, ~2.15 rad/unit) -> live hero.anim.runCycle ->
    // velocity-integrated phase (rig.stridePhase). A decaying phase bias keeps
    // the hand-off between integrated and externally-driven phase pop-free.
    let phase = 0;
    if (typeof hero.strideDist === 'number' && isFinite(hero.strideDist)) {
      phase = hero.strideDist;
      rig.stridePhase = phase;
      rig.extLive = false;
      rig.phaseBias = 0;
      if (anim && typeof anim.runCycle === 'number') { rig.lastRunCycle = anim.runCycle; rig.hasLastRunCycle = true; }
    } else {
      const hasExt = !!(anim && typeof anim.runCycle === 'number' && isFinite(anim.runCycle));
      const extChanged = hasExt && (!rig.hasLastRunCycle || anim.runCycle !== rig.lastRunCycle);
      if (hasExt) { rig.lastRunCycle = anim.runCycle; rig.hasLastRunCycle = true; }
      if (hasExt && (extChanged || (rig.extLive && speed < 0.05))) {
        if (!rig.extLive) {
          // first live external frame: absorb any difference so there is no pop
          rig.phaseBias = wrapPi(rig.stridePhase - anim.runCycle);
          rig.extLive = true;
        }
        // when stopped, hold the external phase exactly
        if (speed < 0.05 && !extChanged) rig.phaseBias = 0;
        else {
          rig.phaseBias *= Math.exp(-10 * dt);
          if (Math.abs(rig.phaseBias) < 0.0005) rig.phaseBias = 0;
        }
        phase = anim.runCycle + rig.phaseBias;
        rig.stridePhase = phase;
      } else {
        // external runCycle absent or stale: integrate phase from velocity ourselves
        rig.extLive = false;
        rig.phaseBias = 0;
        rig.stridePhase += speed * 2.15 * dt;
        if (rig.stridePhase > 1e5) rig.stridePhase %= TAU;
        phase = rig.stridePhase;
      }
    }

    // ---- action resolution ----
    resolveAction(hero, rig, dt, anim, animState, cid);
    const mode = ACT.kind;
    const dodging = mode === 2;
    const spinning = mode === 5;
    const airborne = mode === 3 || mode === 4;

    // landing squash pulses after dodge / airborne actions
    if ((rig.wasDodge && !dodging) || (rig.wasAir && !airborne)) rig.landPulse = 1;
    rig.wasDodge = dodging;
    rig.wasAir = airborne;
    rig.landPulse *= Math.exp(-8.5 * dt);
    if (rig.landPulse < 0.001) rig.landPulse = 0;

    // ---- control springs ----
    stepSpring(rig.speedBlend, dt, mode === 6 ? 0 : speedNormT);
    const sp = clamp(rig.speedBlend.x, 0, 1);
    stepSpring(rig.leanPitch, dt, mode === 6 ? 0 : sp * 0.19 + clamp(rig.accFwd * 0.0045, -0.12, 0.14));
    stepSpring(rig.bankRoll, dt, (mode === 6 || spinning) ? 0 : clamp(-rig.yawRate * (0.25 + 0.75 * sp) * 0.085 - rig.accRight * 0.0035, -0.34, 0.34));
    stepSpring(rig.dodgeBlend, dt, dodging ? 1 : 0);
    stepSpring(rig.airborneBlend, dt, airborne ? 1 : 0);
    stepSpring(rig.whirlBlend, dt, spinning ? 1 : 0);
    stepSpring(rig.hitstopFreeze, dt, (fin(hero.hitstopTimer, 0) > 0 || fin(hero.hitstop, 0) > 0) ? 1 : 0);

    // ---- directional hit recoil ----
    updateHitRecoil(hero, rig, dt, sinA, cosA, anim);
    stepSpring(rig.recoilX, dt, rig.hitFwd);
    stepSpring(rig.recoilZ, dt, rig.hitRight);
    const recDecay = Math.exp(-7.5 * dt);
    rig.hitFwd *= recDecay; rig.hitRight *= recDecay;

    // ---- base stance + gait targets ----
    buildBaseTargets(hero, rig, dt, timeVal, cid, sp, phase, isRanged, hasShield);
    if (rig.landPulse > 0.0) {
      T.pelvisY -= 0.05 * rig.landPulse;
      T.squashAdd += 0.06 * rig.landPulse;
    }

    // save locomotion lower body for upper/lower blending
    const bPelvisX = T.pelvisX, bPelvisY = T.pelvisY, bPelvisZ = T.pelvisZ, bPelvisRx = T.pelvisRx, bPelvisRy = T.pelvisRy, bPelvisRz = T.pelvisRz;
    const bLHipRx = T.lHipRx, bLHipRy = T.lHipRy, bLHipRz = T.lHipRz, bLKneeRx = T.lKneeRx;
    const bRHipRx = T.rHipRx, bRHipRy = T.rHipRy, bRHipRz = T.rHipRz, bRKneeRx = T.rKneeRx;

    // ---- action overlay ----
    if (mode === 6) {
      applyDeadPose();
    } else if (mode === 2) {
      applyDodgePose(rig, dt, cid, isRanged);
    } else if (mode === 3) {
      rig.airKind = 3;
      applyLeapPose(rig, dt, timeVal, hero, cid);
    } else if (mode === 4) {
      rig.airKind = 4;
      applyVaultPose(rig, dt, timeVal, hero, cid);
    } else if (mode === 5) {
      applyWhirlwindPose(rig, dt, timeVal, true);
    } else if (mode === 1) {
      applySkill(ACT.id, ACT.p, ACT.combo, rig, dt, timeVal, cid, hero);
      // upper/lower body blending: preserve running stride under upper-body skills
      if (T.legLock > 0.001 && sp > 0.02) {
        const k = clamp(sp * 1.4, 0, 1) * T.legLock;
        T.lHipRx = lerp(T.lHipRx, bLHipRx, k); T.lHipRy = lerp(T.lHipRy, bLHipRy, k); T.lHipRz = lerp(T.lHipRz, bLHipRz, k); T.lKneeRx = lerp(T.lKneeRx, bLKneeRx, k);
        T.rHipRx = lerp(T.rHipRx, bRHipRx, k); T.rHipRy = lerp(T.rHipRy, bRHipRy, k); T.rHipRz = lerp(T.rHipRz, bRHipRz, k); T.rKneeRx = lerp(T.rKneeRx, bRKneeRx, k);
        T.pelvisX = lerp(T.pelvisX, bPelvisX, k); T.pelvisY = lerp(T.pelvisY, bPelvisY, k); T.pelvisZ = lerp(T.pelvisZ, bPelvisZ, k);
        T.pelvisRx = lerp(T.pelvisRx, bPelvisRx, k); T.pelvisRy = lerp(T.pelvisRy, bPelvisRy, k); T.pelvisRz = lerp(T.pelvisRz, bPelvisRz, k);
      }
    } else if (rig.dodgeBlend.x > 0.002) {
      // post-dodge landing: tuck targets ease back into the stance/stride
      applyDodgePose(rig, dt, cid, isRanged);
    } else if (rig.airborneBlend.x > 0.002) {
      if (rig.airKind === 4) applyVaultPose(rig, dt, timeVal, hero, cid);
      else applyLeapPose(rig, dt, timeVal, hero, cid);
    } else if (rig.whirlBlend.x > 0.002) {
      applyWhirlwindPose(rig, dt, timeVal, false);
    }

    // ---- wind-down of continuous rotation accumulators when action ends ----
    if (!spinning && rig.whirlSpin > 0.0001) {
      const nearest = Math.round(rig.whirlSpin / TAU) * TAU;
      rig.whirlSpin += (nearest - rig.whirlSpin) * (1 - Math.exp(-13 * dt));
      if (Math.abs(nearest - rig.whirlSpin) < 0.002) rig.whirlSpin = nearest;
      if (Math.abs(rig.whirlSpin) < 0.002) rig.whirlSpin = 0;
    }
    if (!dodging && rig.dodgeAngle > 0.0001) {
      const nearest = Math.round(rig.dodgeAngle / TAU) * TAU;
      rig.dodgeAngle += (nearest - rig.dodgeAngle) * (1 - Math.exp(-14 * dt));
      if (Math.abs(nearest - rig.dodgeAngle) < 0.002) rig.dodgeAngle = 0;
      T.rootPitchAdd += rig.dodgeAngle;
      T.rootYOff += 0.50 * (1 - Math.cos(rig.dodgeAngle));
    }
    if (mode !== 4 && rig.vaultAngle > 0.0001) {
      const nearest = Math.round(rig.vaultAngle / TAU) * TAU;
      rig.vaultAngle += (nearest - rig.vaultAngle) * (1 - Math.exp(-14 * dt));
      if (Math.abs(nearest - rig.vaultAngle) < 0.002) rig.vaultAngle = 0;
      T.rootPitchAdd += rig.vaultAngle + 0.44 * (1 - Math.cos(rig.vaultAngle));
    }

    // ---- directional hit recoil applied on top of any action ----
    if (mode !== 6) {
      const rx = clamp(rig.recoilX.x, -2.2, 2.2);
      const rz = clamp(rig.recoilZ.x, -2.2, 2.2);
      T.spineRx += rx * 0.58;          // torso whips along the push direction (fwd/back)
      T.spineRz += rz * 0.50;          // and sideways (right+)
      T.headRx += rx * 0.38; T.headRz += rz * 0.34;
      T.pelvisZ += rx * 0.040; T.pelvisX -= rz * 0.040;
      T.spineRy += rz * 0.08;
      T.rShRz -= rz * 0.10; T.lShRz -= rz * 0.10;
    }

    // ---- step all pose springs & compose the flat pose ----
    const sdt = dt * (1 - 0.45 * clamp(rig.hitstopFreeze.x, 0, 1));
    stepSpring(rig.pelvisX, sdt, T.pelvisX);
    stepSpring(rig.pelvisY, sdt, T.pelvisY);
    stepSpring(rig.pelvisZ, sdt, T.pelvisZ);
    stepSpring(rig.pelvisRx, sdt, T.pelvisRx);
    stepSpring(rig.pelvisRy, sdt, T.pelvisRy);
    stepSpring(rig.pelvisRz, sdt, T.pelvisRz);
    stepSpring(rig.lHipRx, sdt, T.lHipRx); stepSpring(rig.lHipRy, sdt, T.lHipRy); stepSpring(rig.lHipRz, sdt, T.lHipRz); stepSpring(rig.lKneeRx, sdt, T.lKneeRx);
    stepSpring(rig.rHipRx, sdt, T.rHipRx); stepSpring(rig.rHipRy, sdt, T.rHipRy); stepSpring(rig.rHipRz, sdt, T.rHipRz); stepSpring(rig.rKneeRx, sdt, T.rKneeRx);
    stepSpring(rig.spinePitch, sdt, T.spineRx);
    stepSpring(rig.spineYaw, sdt, T.spineRy);
    stepSpring(rig.spineRoll, sdt, T.spineRz);
    stepSpring(rig.headPitch, sdt, T.headRx);
    stepSpring(rig.headYaw, sdt, T.headRy);
    stepSpring(rig.headRoll, sdt, T.headRz);
    stepSpring(rig.rShRx, sdt, T.rShRx); stepSpring(rig.rShRy, sdt, T.rShRy); stepSpring(rig.rShRz, sdt, T.rShRz);
    stepSpring(rig.rElbRx, sdt, T.rElbRx); stepSpring(rig.rElbRz, sdt, T.rElbRz);
    stepSpring(rig.lShRx, sdt, T.lShRx); stepSpring(rig.lShRy, sdt, T.lShRy); stepSpring(rig.lShRz, sdt, T.lShRz);
    stepSpring(rig.lElbRx, sdt, T.lElbRx); stepSpring(rig.lElbRz, sdt, T.lElbRz);
    stepSpring(rig.wepRx, sdt, T.wepRx); stepSpring(rig.wepRy, sdt, T.wepRy); stepSpring(rig.wepRz, sdt, T.wepRz);
    stepSpring(rig.wepOffX, sdt, T.wepOffX); stepSpring(rig.wepOffY, sdt, T.wepOffY); stepSpring(rig.wepOffZ, sdt, T.wepOffZ);
    stepSpring(rig.shieldRx, sdt, T.shieldRx); stepSpring(rig.shieldRy, sdt, T.shieldRy); stepSpring(rig.shieldRz, sdt, T.shieldRz);
    stepSpring(rig.cloakRx, sdt, T.cloakRx);
    stepSpring(rig.cloakRz, sdt, T.cloakRz);

    pose.rootPitch = fin(rig.leanPitch.x + T.rootPitchAdd, 0);
    pose.rootYawOff = fin((((rig.whirlSpin % TAU) + TAU) % TAU) + T.rootYawAdd, 0);
    pose.rootRoll = fin(rig.bankRoll.x + T.rootRollAdd, 0);
    pose.rootYOff = clamp(fin(T.rootYOff, 0), -0.2, 3.8);

    const pelvisYVal = clamp(fin(rig.pelvisY.x, 0.88), 0.30, 1.15);
    const comp = 0.88 - pelvisYVal;
    const sq = clamp(comp * 0.45 + T.squashAdd, -0.06, 0.28);
    const st = clamp(T.stretchAdd, -0.06, 0.14);
    pose.squashY = clamp(1 - sq + st * 0.45, 0.72, 1.12);
    pose.stretchXZ = clamp(1 + sq * 0.55 - st * 0.25, 0.84, 1.24);

    pose.pelvisX = clamp(fin(rig.pelvisX.x, 0), -0.35, 0.35);
    pose.pelvisY = pelvisYVal;
    pose.pelvisZ = clamp(fin(rig.pelvisZ.x, 0), -0.35, 0.35);
    pose.pelvisRx = clamp(fin(rig.pelvisRx.x, 0), -0.65, 0.75);
    pose.pelvisRy = clamp(fin(rig.pelvisRy.x, 0), -0.85, 0.85);
    pose.pelvisRz = clamp(fin(rig.pelvisRz.x, 0), -0.65, 0.65);

    pose.lHipRx = clamp(fin(rig.lHipRx.x, 0), -2.05, 1.15);
    pose.lHipRy = clamp(fin(rig.lHipRy.x, 0), -0.75, 0.75);
    pose.lHipRz = clamp(fin(rig.lHipRz.x, 0), -0.60, 0.60);
    pose.lKneeRx = clamp(fin(rig.lKneeRx.x, 0), -0.05, 2.25);
    pose.rHipRx = clamp(fin(rig.rHipRx.x, 0), -2.05, 1.15);
    pose.rHipRy = clamp(fin(rig.rHipRy.x, 0), -0.75, 0.75);
    pose.rHipRz = clamp(fin(rig.rHipRz.x, 0), -0.60, 0.60);
    pose.rKneeRx = clamp(fin(rig.rKneeRx.x, 0), -0.05, 2.25);

    pose.spineRx = clamp(fin(rig.spinePitch.x, 0), -1.20, 1.25);
    pose.spineRy = clamp(fin(rig.spineYaw.x, 0), -1.25, 1.25);
    pose.spineRz = clamp(fin(rig.spineRoll.x, 0), -0.85, 0.85);

    pose.headRx = clamp(fin(rig.headPitch.x, 0), -0.95, 0.95);
    pose.headRy = clamp(fin(rig.headYaw.x, 0), -0.95, 0.95);
    pose.headRz = clamp(fin(rig.headRoll.x, 0), -0.85, 0.85);

    pose.rShRx = clamp(fin(rig.rShRx.x, 0), -3.25, 1.05);
    pose.rShRy = clamp(fin(rig.rShRy.x, 0), -1.65, 1.65);
    pose.rShRz = clamp(fin(rig.rShRz.x, 0), -1.75, 1.75);
    pose.rElbRx = clamp(fin(rig.rElbRx.x, 0), -2.75, 0.20);
    pose.rElbRz = clamp(fin(rig.rElbRz.x, 0), -0.75, 0.75);
    pose.lShRx = clamp(fin(rig.lShRx.x, 0), -3.25, 1.05);
    pose.lShRy = clamp(fin(rig.lShRy.x, 0), -1.65, 1.65);
    pose.lShRz = clamp(fin(rig.lShRz.x, 0), -1.75, 1.75);
    pose.lElbRx = clamp(fin(rig.lElbRx.x, 0), -2.75, 0.20);
    pose.lElbRz = clamp(fin(rig.lElbRz.x, 0), -0.75, 0.75);

    pose.wepRx = clamp(fin(rig.wepRx.x, 1.78), -1.20, 4.10);
    pose.wepRy = clamp(fin(rig.wepRy.x, 0), -1.65, 1.65);
    pose.wepRz = clamp(fin(rig.wepRz.x, 0), -3.60, 3.60);
    pose.wepOffX = clamp(fin(rig.wepOffX.x, 0), -0.16, 0.16);
    pose.wepOffY = clamp(fin(rig.wepOffY.x, -0.264), -0.40, -0.16);
    pose.wepOffZ = clamp(fin(rig.wepOffZ.x, 0.018), -0.12, 0.24);
    pose.shieldRx = clamp(fin(rig.shieldRx.x, 1.22), -0.20, 1.85);
    pose.shieldRy = clamp(fin(rig.shieldRy.x, 0.48), -0.35, 1.05);
    pose.shieldRz = clamp(fin(rig.shieldRz.x, -0.04), -0.65, 0.55);
    pose.cloakRx = clamp(fin(rig.cloakRx.x, 0.1), -0.30, 2.30);
    pose.cloakRz = clamp(fin(rig.cloakRz.x, 0), -1.15, 1.15);

    pose.bowInLeftHand = isArcher && T.bowLeft;
    pose.isSwingTrailActive = T.swingTrail > 0;
    pose.trailColorHint = (T.swingTrail > 0 && T.trailColor) ? T.trailColor : null;

    sanitizeHeroPose(pose);
    return pose;
  }

  // --------------------------------------------------------------------------
  // 5) TOWN NPC EVALUATOR (Blacksmith Garrick / Apothecary Lyra / Elder Aldric)
  // --------------------------------------------------------------------------
  const npcPose = {
    pelvisY: 0.88, pelvisRz: 0, spineRx: 0, spineRy: 0, spineRz: 0,
    headRx: 0, headRy: 0, headRz: 0,
    rShRx: 0, rShRy: 0, rShRz: 0, rElbRx: 0,
    lShRx: 0, lShRy: 0, lShRz: 0, lElbRx: 0,
    wepRx: 1.15, wepRy: 0, wepRz: 0,
    hammerStrikeFlash: 0
  };
  const npcRigMap = new WeakMap();

  function createNpcRig() {
    return {
      pelvisY: createSpring(5, 0.9, 0.85, 0.88),
      pelvisRz: createSpring(4.5, 0.9, 0.85, 0),
      spineRx: createSpring(4.5, 0.85, 0.8, 0.12),
      spineRy: createSpring(4.2, 0.85, 0.8, 0),
      spineRz: createSpring(4.2, 0.85, 0.8, 0),
      headRx: createSpring(4.5, 0.88, 0.82, 0),
      headRy: createSpring(4.5, 0.88, 0.82, 0),
      headRz: createSpring(4.2, 0.88, 0.82, 0),
      rShRx: createSpring(10.5, 0.78, 0.72, -0.4),
      rShRy: createSpring(10.5, 0.80, 0.75, 0.08),
      rShRz: createSpring(10.5, 0.80, 0.75, -0.12),
      rElbRx: createSpring(10.5, 0.80, 0.75, -0.6),
      lShRx: createSpring(6.5, 0.80, 0.75, -0.3),
      lShRy: createSpring(6.5, 0.80, 0.75, 0),
      lShRz: createSpring(6.5, 0.80, 0.75, 0.18),
      lElbRx: createSpring(6.5, 0.80, 0.75, -0.55),
      wepRx: createSpring(10.5, 0.80, 0.75, 1.15),
      wepRy: createSpring(10.5, 0.80, 0.75, 0),
      wepRz: createSpring(10.5, 0.80, 0.75, 0),
      attention: createSpring(3.2, 0.85, 0.9, 0),
      hammerPhase: 0.35,
      roleType: -1
    };
  }

  function evalNPCPose(npc, player, dt, timeVal) {
    const pose = npcPose;
    if (!npc || typeof npc !== 'object') {
      pose.hammerStrikeFlash = 0;
      return pose;
    }
    const rawDt = fin(dt, frameDt);
    dt = rawDt < 0.0001 ? 0.0001 : rawDt > 0.05 ? 0.05 : rawDt;
    timeVal = fin(timeVal, 0);
    let rig = npcRigMap.get(npc);
    if (!rig) { rig = createNpcRig(); npcRigMap.set(npc, rig); }
    if (rig.roleType < 0) {
      // classify once per NPC (avoids per-frame string work)
      const role = String(npc.role || npc.type || npc.id || npc.name || 'elder').toLowerCase();
      if (role.indexOf('smith') >= 0 || role.indexOf('garrick') >= 0) rig.roleType = 0;
      else if (role.indexOf('apoth') >= 0 || role.indexOf('heal') >= 0 || role.indexOf('lyra') >= 0) rig.roleType = 1;
      else rig.roleType = 2;
    }
    const isSmith = rig.roleType === 0;
    const isApoth = rig.roleType === 1;

    // player relative direction in NPC local space (+ = player on NPC's left)
    let rel = 0, dist = 999;
    if (player && isFinite(player.x) && isFinite(player.z)) {
      const dx = player.x - fin(npc.x, 0), dz = player.z - fin(npc.z, 0);
      dist = Math.hypot(dx, dz);
      const angTo = Math.atan2(dx, dz);
      const npcAng = fin(npc.angle, fin(npc.ry, fin(npc.rotY, 0)));
      rel = wrapPi(angTo - npcAng);
    }
    let near = 0;
    if (dist < 40) {
      if (isSmith) near = 1 - sstep(seg(dist, 4.2, 5.6));       // full attention inside 4.2u
      else if (isApoth) near = 1 - sstep(seg(dist, 3.4, 5.5));
      else near = 1 - sstep(seg(dist, 3.8, 6.0));
    }
    stepSpring(rig.attention, dt, near);
    const att = clamp(rig.attention.x, 0, 1);

    if (isSmith) {
      // ---- Blacksmith Garrick: heavy lift -> crisp snap strike -> elastic recoil -> pause ----
      // attention smoothly pauses the cadence (phase freezes where it was)
      rig.hammerPhase += dt * (1 - 0.96 * att) / 1.42;
      if (rig.hammerPhase >= 1) rig.hammerPhase -= Math.floor(rig.hammerPhase);
      const ph = rig.hammerPhase;
      let armRx, elbRx, wepX, spineX, pelvisDip, headX, twist;
      if (ph < 0.58) {
        const t = sstep(ph / 0.58);
        armRx = lerp(-0.55, -2.20, t); elbRx = lerp(-0.75, -0.95, t); wepX = lerp(1.20, 1.35, t);
        spineX = lerp(0.30, 0.10, t); pelvisDip = lerp(0.0, 0.018, t);
        headX = lerp(0.24, 0.16, t); twist = lerp(0.0, 0.12, t);
      } else if (ph < 0.68) {
        const t = (ph - 0.58) / 0.10;
        const e = t * t; // accelerating downstroke onto anvil face
        armRx = lerp(-2.20, -0.12, e); elbRx = lerp(-0.95, -0.20, e); wepX = lerp(1.35, 1.72, e);
        spineX = lerp(0.10, 0.42, e); pelvisDip = lerp(0.018, -0.034, e);
        headX = lerp(0.16, 0.30, e); twist = lerp(0.12, -0.06, e);
      } else if (ph < 0.82) {
        const t = (ph - 0.68) / 0.14;
        const rebound = Math.exp(-t * 4.5) * Math.sin(t * PI * 2.0);
        armRx = lerp(-0.12, -0.68, sstep(t)) - rebound * 0.16;
        elbRx = lerp(-0.20, -0.66, sstep(t)) - rebound * 0.10;
        wepX = lerp(1.72, 1.24, sstep(t)) + rebound * 0.12;
        spineX = lerp(0.42, 0.28, sstep(t)) + rebound * 0.035;
        pelvisDip = lerp(-0.034, -0.006, sstep(t));
        headX = lerp(0.30, 0.23, sstep(t)); twist = lerp(-0.06, 0.0, sstep(t));
      } else {
        const t = sstep((ph - 0.82) / 0.18);
        armRx = lerp(-0.68, -0.55, t); elbRx = lerp(-0.66, -0.75, t); wepX = lerp(1.24, 1.20, t);
        spineX = lerp(0.28, 0.30, t); pelvisDip = lerp(-0.006, 0.0, t);
        headX = lerp(0.23, 0.24, t); twist = 0.0;
      }
      // hammerStrikeFlash spikes to ~1.0 at the exact impact instant (ph ~ 0.675)
      const dph = ph - 0.675;
      const flash = Math.exp(-(dph * dph) / (2 * 0.022 * 0.022)) * (1 - att);
      pose.hammerStrikeFlash = clamp(fin(flash, 0), 0, 1);

      const lookYaw = clamp(rel, -1.15, 1.15);
      const targetSpineY = lerp(twist, lookYaw * 0.55, att);
      const targetHeadY = lerp(Math.sin(timeVal * 2.3) * 0.04, clamp(lookYaw * 0.55, -0.80, 0.80), att);
      const targetHeadX = lerp(headX, 0.02 - clamp((dist - 2.0) * 0.02, -0.06, 0.08), att);
      const targetSpineX = lerp(spineX, 0.08, att);

      stepSpring(rig.pelvisY, dt, 0.88 + pelvisDip + Math.sin(timeVal * 1.6) * 0.004);
      stepSpring(rig.pelvisRz, dt, 0.02 + att * 0.03);
      stepSpring(rig.spineRx, dt, targetSpineX);
      stepSpring(rig.spineRy, dt, targetSpineY);
      stepSpring(rig.spineRz, dt, (1 - att) * 0.03 * Math.sin(timeVal * 1.2));
      stepSpring(rig.headRx, dt, targetHeadX);
      stepSpring(rig.headRy, dt, targetHeadY);
      stepSpring(rig.headRz, dt, att * 0.07 + Math.sin(timeVal * 1.1) * 0.015);
      stepSpring(rig.rShRx, dt, lerp(armRx, -0.34, att));
      stepSpring(rig.rShRy, dt, lerp(0.12, 0.10, att));
      stepSpring(rig.rShRz, dt, lerp(-0.14, -0.16, att));
      stepSpring(rig.rElbRx, dt, lerp(elbRx, -0.58, att));
      stepSpring(rig.wepRx, dt, lerp(wepX, 1.15, att));
      stepSpring(rig.wepRy, dt, 0);
      stepSpring(rig.wepRz, dt, lerp(0.04, 0.10, att));
      stepSpring(rig.lShRx, dt, lerp(-0.86 + Math.sin(timeVal * 1.5) * 0.02, -0.30 + Math.sin(timeVal * 1.8) * 0.04, att));
      stepSpring(rig.lShRy, dt, lerp(-0.18, 0.10, att));
      stepSpring(rig.lShRz, dt, lerp(0.26, 0.22, att));
      stepSpring(rig.lElbRx, dt, lerp(-1.06, -0.66 + Math.sin(timeVal * 1.8 + 0.5) * 0.05, att));
    } else if (isApoth) {
      // ---- Apothecary Lyra: upright alchemy flask swirl + warm look-at tracking ----
      const t = timeVal * 2.3;
      const sw = Math.sin(t), cw = Math.cos(t);
      const sw2 = Math.sin(t * 0.8 + 0.5), cw2 = Math.cos(t * 0.8 + 0.5);
      const lookYaw = clamp(rel, -1.10, 1.10);
      const baseSpineY = -0.06 + 0.05 * Math.sin(t * 0.45);
      stepSpring(rig.pelvisY, dt, 0.88 + Math.sin(timeVal * 2.0) * 0.006);
      stepSpring(rig.pelvisRz, dt, 0.025 * Math.sin(t * 0.4) + 0.015 * sw2);
      stepSpring(rig.spineRx, dt, lerp(0.16 + 0.03 * Math.sin(t * 0.6), 0.05, att));
      stepSpring(rig.spineRy, dt, lerp(baseSpineY, baseSpineY * 0.3 + clamp(lookYaw * 0.32, -0.42, 0.42), att));
      stepSpring(rig.spineRz, dt, 0.04 * Math.sin(t * 0.5));
      stepSpring(rig.headRx, dt, lerp(0.18 + 0.04 * Math.sin(t * 0.7), 0.02 - clamp((dist - 2.2) * 0.025, -0.04, 0.10), att));
      stepSpring(rig.headRy, dt, lerp(0.06 * Math.sin(t * 0.4), clamp(lookYaw * 0.62, -0.85, 0.85), att));
      stepSpring(rig.headRz, dt, att * 0.08 + Math.sin(timeVal * 1.2 + 0.3) * 0.02);
      const elbSw = Math.sin(t + 0.6);
      stepSpring(rig.rShRx, dt, -0.68 + 0.08 * sw);
      stepSpring(rig.rShRy, dt, 0.22 + 0.12 * cw);
      stepSpring(rig.rShRz, dt, -0.12 + 0.06 * Math.sin(t * 0.5));
      stepSpring(rig.rElbRx, dt, -1.02 + 0.10 * elbSw);
      stepSpring(rig.wepRx, dt, 1.68 - 0.08 * sw - 0.10 * elbSw);
      stepSpring(rig.wepRy, dt, 0);
      stepSpring(rig.wepRz, dt, 0.14 * sw);
      stepSpring(rig.lShRx, dt, -0.62 + 0.09 * cw2);
      stepSpring(rig.lShRy, dt, -0.20 + 0.12 * sw2);
      stepSpring(rig.lShRz, dt, 0.22 + 0.05 * Math.sin(t * 0.6));
      stepSpring(rig.lElbRx, dt, -1.20 + 0.15 * Math.cos(t + 0.9));
      pose.hammerStrikeFlash = 0;
    } else {
      // ---- Elder Aldric: upright planted staff posture, slow breath, welcoming gesture/nod ----
      const t = timeVal * 1.1;
      const br = Math.sin(t);
      const lookYaw = clamp(rel, -0.95, 0.95);
      const nod = att * (0.5 + 0.5 * Math.sin(timeVal * 2.2));
      const gesture = att * (0.85 + 0.15 * Math.sin(timeVal * 2.1));
      stepSpring(rig.pelvisY, dt, 0.88 + 0.005 * br);
      stepSpring(rig.pelvisRz, dt, 0.028 + 0.012 * Math.sin(timeVal * 0.5));
      stepSpring(rig.spineRx, dt, 0.14 + 0.022 * br - 0.06 * att);
      stepSpring(rig.spineRy, dt, -0.04 + clamp(lookYaw * 0.30, -0.36, 0.36) * att);
      stepSpring(rig.spineRz, dt, 0.03 * Math.sin(timeVal * 0.5));
      stepSpring(rig.headRx, dt, 0.06 + 0.02 * Math.sin(t + 0.4) + 0.15 * nod);
      stepSpring(rig.headRy, dt, clamp(lookYaw * 0.72, -0.85, 0.85) * att + 0.04 * Math.sin(timeVal * 0.45));
      stepSpring(rig.headRz, dt, att * 0.06 * Math.sin(timeVal * 1.1) + 0.02);
      stepSpring(rig.rShRx, dt, -0.36 + 0.03 * br);
      stepSpring(rig.rShRy, dt, 0.06);
      stepSpring(rig.rShRz, dt, -0.16);
      stepSpring(rig.rElbRx, dt, -0.64 - 0.02 * br);
      stepSpring(rig.wepRx, dt, 1.06 - 0.01 * br);
      stepSpring(rig.wepRy, dt, 0);
      stepSpring(rig.wepRz, dt, 0.14);
      stepSpring(rig.lShRx, dt, lerp(0.10 + 0.03 * br, -0.95 + 0.10 * Math.sin(timeVal * 2.1), gesture));
      stepSpring(rig.lShRy, dt, lerp(-0.12, -0.22, gesture));
      stepSpring(rig.lShRz, dt, lerp(0.22, 0.34, gesture));
      stepSpring(rig.lElbRx, dt, lerp(-0.75, -1.16 + 0.14 * Math.sin(timeVal * 2.1 + 0.8), gesture));
      pose.hammerStrikeFlash = 0;
    }

    pose.pelvisY = clamp(fin(rig.pelvisY.x, 0.88), 0.55, 1.05);
    pose.pelvisRz = clamp(fin(rig.pelvisRz.x, 0), -0.35, 0.35);
    pose.spineRx = clamp(fin(rig.spineRx.x, 0), -0.45, 0.70);
    pose.spineRy = clamp(fin(rig.spineRy.x, 0), -0.95, 0.95);
    pose.spineRz = clamp(fin(rig.spineRz.x, 0), -0.35, 0.35);
    pose.headRx = clamp(fin(rig.headRx.x, 0), -0.55, 0.65);
    pose.headRy = clamp(fin(rig.headRy.x, 0), -1.05, 1.05);
    pose.headRz = clamp(fin(rig.headRz.x, 0), -0.40, 0.40);
    pose.rShRx = clamp(fin(rig.rShRx.x, -0.3), -3.0, 0.75);
    pose.rShRy = clamp(fin(rig.rShRy.x, 0), -0.9, 0.9);
    pose.rShRz = clamp(fin(rig.rShRz.x, -0.14), -1.2, 0.6);
    pose.rElbRx = clamp(fin(rig.rElbRx.x, -0.6), -2.4, 0.15);
    pose.lShRx = clamp(fin(rig.lShRx.x, -0.3), -2.4, 0.75);
    pose.lShRy = clamp(fin(rig.lShRy.x, 0), -0.9, 0.9);
    pose.lShRz = clamp(fin(rig.lShRz.x, 0.15), -0.6, 1.2);
    pose.lElbRx = clamp(fin(rig.lElbRx.x, -0.5), -2.4, 0.15);
    pose.wepRx = clamp(fin(rig.wepRx.x, 1.15), -1.0, 3.6);
    pose.wepRy = clamp(fin(rig.wepRy.x, 0), -1.65, 1.65);
    pose.wepRz = clamp(fin(rig.wepRz.x, 0), -1.65, 1.65);

    if (!isSmith) pose.hammerStrikeFlash = 0;
    for (let i = 0; i < NPC_KEYS.length; i++) {
      const k = NPC_KEYS[i];
      const v = pose[k];
      if (typeof v !== 'number' || !isFinite(v)) pose[k] = 0;
    }
    return pose;
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------
  SOA.Anim = {
    // springs
    createSpring: createSpring,
    stepSpring: stepSpring,
    stepSpringAngle: stepSpringAngle,
    // per-entity rig
    ensureRig: ensureRig,
    resetRig: resetRig,
    // frame + weapon trails
    beginFrame: beginFrame,
    pushWeaponTrailSample: pushWeaponTrailSample,
    getActiveTrails: getActiveTrails,
    // evaluators
    evalHeroPose: evalHeroPose,
    evalNPCPose: evalNPCPose,
    // constants (read-only)
    TRAIL_MAX_TRACKS: TRAIL_MAX_TRACKS,
    TRAIL_MAX_SAMPLES: TRAIL_MAX_SAMPLES,
    TRAIL_LIFE: TRAIL_LIFE
  };

})(typeof window !== 'undefined' ? window : globalThis);
