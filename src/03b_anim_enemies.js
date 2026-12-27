// ============================================================================
// 03b_anim_enemies.js — Sanctum of Ash
// Procedural, zero-per-frame-allocation animation module:
//   - All 17 signature boss moves + 3 phase transitions + stagger + multi-stage
//     boss death choreography (Azrael / Malakor / Morvath)
//   - All regular enemy archetypes (distinct locomotion, 3-stage attacks,
//     directional hit recoil, multi-stage ragdoll-style death collapse)
//   - Ambient town prop motion (grazing cows & rolling wind-wave foliage)
//
// Public API:
//   SOA.AnimEnemies = {
//     evalAzraelPose(e, dt, timeVal),
//     evalMalakorPose(e, dt, timeVal),
//     evalMorvathPose(e, dt, timeVal),
//     evalEnemyPose(e, dt, timeVal),
//     evalPropMotion(prop, timeVal)
//   }
//
// Rig / input contract (all fields optional & defensively clamped):
//   Bosses:
//     e.bossMove            current signature move id (string)
//     e.bossMovePhase       NORMALIZED progress through the whole active move,
//                           0..1 (global move phase, not per-subphase)
//     e.bossMoveSubphase    'windup' | 'strike' | 'channel' | 'recovery' |
//                           'airborne' | 'dash' | 'phase_transition'
//     e.bossComboHit        0..3 current strike index on multi-hit moves
//     e.bossSwingDir        -1 | +1 mirrored swing direction
//     e.airborneHeight      current airborne/levitation height (world units)
//     e.staggerTimer > 0    poise-broken kneel active (seconds remaining)
//     e.staggerProgress     0..1 elapsed stagger progress (optional; derived
//                           from staggerTimer / staggerDuration otherwise)
//     e.phaseTransTimer > 0 remaining phase-transition timer (seconds);
//                           e.phaseTransDuration optional, else derived from
//                           e.bossPhaseTransition or default duration
//     e.vx / e.vz           world velocity (units/sec)
//     e.strideDist          distance travelled along current locomotion cycle
//     e.hitDirX / e.hitDirZ world-space knockback direction (attacker->victim)
//     e.hitImpulse          hit impulse magnitude 0..1 (hitFlinch fallback)
//     e.dying / e.deathProgress (0..1)
//   When rich telemetry is missing, every evaluator falls back gracefully to
//   existing game fields (bossMoveStage / bossMoveTimer / bossMoveData /
//   bossPhaseTransition, windupTimer / attackTimer / attackDuration /
//   anim.runCycle / walkPhase / moveSpeedNorm, etc.).
//
// Sign conventions (match existing Sanctum of Ash renderer helpers):
//   Pitch (rootPitch, pelvisRx, spineRx, headRx, *ShRx): + = flex forward/down
//   Roll  (rootRoll, pelvisRz, spineRz, headRz, *ShRz): signed lateral roll
//   Yaw   (pelvisRy, spineRy, headRy): + = turn left
//   Shoulders: -rx raises arm forward/up; right arm abducts outward with -rz,
//              left arm abducts outward with +rz; elbows bend with -rx
//   Weapon (wepRx): + points blade forward/down, - raises blade back/overhead
//   Legs: -HipRx swings thigh forward; +KneeRx flexes knee
//
// Zero-GC guarantee: every evaluator stores springs/targets/base/pose in a
// per-entity WeakMap rig created once on first evaluation; no objects, arrays
// or closures are allocated on the hot path.
// ============================================================================
(function (global) {
  'use strict';

  const SOA = global.SOA || (global.SOA = {});

  const PI = Math.PI;
  const TAU = Math.PI * 2;

  // --------------------------------------------------------------------------
  // Math helpers (allocation-free)
  // --------------------------------------------------------------------------
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return t * t * (3 - 2 * t);
  }
  function easeOutCubic(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); const u = 1 - t; return 1 - u * u * u; }
  function easeInQuad(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t; }
  function easeOutQuad(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return 1 - (1 - t) * (1 - t); }
  function isNum(v) { return typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity; }
  function finiteNum(v, fb) { return (typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity) ? v : fb; }

  // --------------------------------------------------------------------------
  // Spring solver adapter
  // Uses SOA.Anim.createSpring / SOA.Anim.stepSpring when present (and valid),
  // otherwise a stable semi-implicit Euler damped-spring fallback.
  // --------------------------------------------------------------------------
  // Late-bound so modules loaded after this file (or swapped in tests) still
  // get picked up. Once resolved the function reference is cached (no per-step
  // property lookups beyond the cheap null guard).
  let ANIM_CREATE = null;
  let ANIM_STEP = null;
  function refreshAnimAdapter() {
    const A = SOA.Anim;
    if (!A || typeof A !== 'object') return;
    if (!ANIM_CREATE && typeof A.createSpring === 'function') ANIM_CREATE = A.createSpring;
    if (!ANIM_STEP && typeof A.stepSpring === 'function') ANIM_STEP = A.stepSpring;
  }

  function createSpringSafe(value) {
    const v = isNum(value) ? value : 0;
    refreshAnimAdapter();
    if (ANIM_CREATE) {
      try {
        const s = ANIM_CREATE(v);
        if (s && typeof s === 'object') {
          if (typeof s.x !== 'number' || !isNum(s.x)) {
            if (isNum(s.value)) s.x = s.value;
            else if (isNum(s.pos)) s.x = s.pos;
            else s.x = v;
          }
          if (typeof s.v !== 'number' || !isNum(s.v)) {
            if (isNum(s.vel)) s.v = s.vel;
            else if (isNum(s.velocity)) s.v = s.velocity;
            else s.v = 0;
          }
          return s;
        }
      } catch (err) { /* fall through to built-in solver */ }
    }
    return { x: v, v: 0 };
  }

  function fallbackStepSpring(s, target, dt, k, c) {
    let x = isNum(s.x) ? s.x : target;
    let v = isNum(s.v) ? s.v : 0;
    let rem = dt;
    while (rem > 1e-6) {
      const h = rem > 0.02 ? 0.02 : rem;
      const a = (target - x) * k - v * c;
      v += a * h;
      x += v * h;
      rem -= h;
    }
    if (!isNum(x)) { x = target; v = 0; }
    if (!isNum(v)) v = 0;
    s.x = x;
    s.v = v;
    return x;
  }

  function stepSpringSafe(s, target, dt, k, c) {
    if (!(dt > 0)) {
      const cur = isNum(s.x) ? s.x : target;
      s.x = cur;
      return cur;
    }
    if (dt > 0.05) dt = 0.05;
    if (!ANIM_STEP) refreshAnimAdapter();
    if (ANIM_STEP) {
      try {
        // Annotate spring with coefficients for external solvers that read them.
        try { s.k = k; s.c = c; s.target = target; } catch (errAnnotate) { /* frozen object */ }
        const before = isNum(s.x) ? s.x : target;
        const r = ANIM_STEP(s, target, dt, k, c);
        if (isNum(r)) {
          if (s.x !== r) s.x = r;
          if (!isNum(s.v)) s.v = (r - before) / dt;
          if (isNum(s.value) && s.value !== r) s.value = r;
          return r;
        }
        if (r && typeof r === 'object') {
          const rx = isNum(r.x) ? r.x : (isNum(r.value) ? r.value : NaN);
          if (rx === rx) {
            s.x = rx;
            if (isNum(r.v)) s.v = r.v;
            else if (isNum(r.vel)) s.v = r.vel;
            return rx;
          }
        }
        if (isNum(s.x)) {
          if (s.x === before && Math.abs(target - before) > 1e-7) {
            // External stepSpring was a no-op / invalid — use built-in solver.
            return fallbackStepSpring(s, target, dt, k, c);
          }
          if (isNum(s.value) && s.value !== s.x) s.value = s.x;
          return s.x;
        }
      } catch (errStep) { /* fall through to built-in solver */ }
    }
    return fallbackStepSpring(s, target, dt, k, c);
  }

  // --------------------------------------------------------------------------
  // Rig layout & spring tuning
  // [stiffness k, damping c] with unit mass; zeta = c / (2 * sqrt(k))
  // --------------------------------------------------------------------------
  const DEFAULT_SPRING = [100, 15];
  const SPRING_PARAMS = {
    rootYOff: [130, 19],
    rootPitch: [95, 17],
    rootRoll: [85, 15],
    pelvisY: [140, 20],
    pelvisRx: [150, 21],
    pelvisRy: [125, 19],
    pelvisRz: [125, 19],
    lHipRx: [150, 21],
    lKneeRx: [165, 22],
    rHipRx: [150, 21],
    rKneeRx: [165, 22],
    spineRx: [100, 15],
    spineRy: [92, 15],
    spineRz: [92, 14],
    headRx: [128, 17],
    headRy: [122, 17],
    headRz: [120, 16.5],
    rShRx: [88, 13.2],
    rShRy: [95, 14],
    rShRz: [88, 13.2],
    rElbRx: [138, 16],
    lShRx: [88, 13.2],
    lShRy: [95, 14],
    lShRz: [88, 13.2],
    lElbRx: [138, 16],
    wepRx: [60, 9],
    wepRy: [62, 9.5],
    wepRz: [60, 9],
    wingFlare: [34, 7],
    wingPitch: [36, 7.4],
    wingSweep: [30, 6.6],
    censerSwing: [52, 7.2],
    hoverY: [42, 10.5],
    haloSpeed: [24, 9.5],
    capeSway: [46, 8.2],
    wingFlap: [90, 7.5]
  };

  const HUMANOID_FIELDS = [
    'rootYOff', 'rootPitch', 'rootRoll',
    'pelvisY', 'pelvisRx', 'pelvisRy', 'pelvisRz',
    'lHipRx', 'lKneeRx', 'rHipRx', 'rKneeRx',
    'spineRx', 'spineRy', 'spineRz',
    'headRx', 'headRy', 'headRz',
    'rShRx', 'rShRy', 'rShRz', 'rElbRx',
    'lShRx', 'lShRy', 'lShRz', 'lElbRx',
    'wepRx', 'wepRy', 'wepRz'
  ];

  const AZRAEL_FIELDS = HUMANOID_FIELDS.concat(['wingFlare', 'wingPitch', 'wingSweep']);
  const MALAKOR_FIELDS = HUMANOID_FIELDS.concat(['censerSwing', 'hoverY', 'haloSpeed', 'capeSway']);
  const MORVATH_FIELDS = HUMANOID_FIELDS.concat(['hoverY']);
  const ENEMY_FIELDS = HUMANOID_FIELDS.concat(['wingFlap', 'hoverY']);

  const AZRAEL_EXTRA = ['trailActive', 'deathBuckle'];
  const MALAKOR_EXTRA = ['trailActive'];
  const MORVATH_EXTRA = ['trailActive'];
  const ENEMY_EXTRA = [
    'trailActive',
    'deathPelvisDrop', 'deathTorsoPitch', 'deathTorsoRoll', 'deathTorsoYaw',
    'deathKneeBend', 'deathArmSplay', 'deathHeadSnap', 'deathRootPitch'
  ];

  function createRig(fields, extraKeys, kScale, cScale) {
    const n = fields.length;
    const rig = {
      fields: fields,
      n: n,
      springs: new Array(n),
      targets: {},
      base: {},
      pose: {},
      idx: {},
      k: new Float64Array(n),
      c: new Float64Array(n),
      seeded: false,
      lastHit: 0,
      seed: 0,
      deathSeed: 0.37,
      arch: '',
      kind: ''
    };
    const ks = isNum(kScale) ? kScale : 1;
    const cs = isNum(cScale) ? cScale : 1;
    for (let i = 0; i < n; i++) {
      const name = fields[i];
      const pr = SPRING_PARAMS[name] || DEFAULT_SPRING;
      rig.springs[i] = createSpringSafe(0);
      rig.targets[name] = 0;
      rig.base[name] = 0;
      rig.pose[name] = 0;
      rig.idx[name] = i;
      rig.k[i] = pr[0] * ks;
      rig.c[i] = pr[1] * cs;
    }
    if (extraKeys) {
      for (let i = 0; i < extraKeys.length; i++) rig.pose[extraKeys[i]] = 0;
    }
    rig.pose.trailActive = false;
    return rig;
  }

  // Copies current target pose into rig.base (before mode overrides).
  function snapshotBase(rig) {
    const tg = rig.targets;
    const bs = rig.base;
    const fields = rig.fields;
    for (let i = 0; i < rig.n; i++) {
      const nm = fields[i];
      bs[nm] = tg[nm];
    }
  }

  // Blends every numeric target channel from its base pose toward its current
  // value by mix (1 = full move pose, 0 = base pose).
  function blendTargetsToBase(rig, mix) {
    const tg = rig.targets;
    const bs = rig.base;
    const fields = rig.fields;
    for (let i = 0; i < rig.n; i++) {
      const nm = fields[i];
      tg[nm] = bs[nm] + (tg[nm] - bs[nm]) * mix;
    }
  }

  // Advances every spring toward its target and writes values into rig.pose.
  function driveRig(rig, dt) {
    const h = (dt > 0) ? (dt > 0.05 ? 0.05 : dt) : 0;
    const springs = rig.springs;
    const targets = rig.targets;
    const pose = rig.pose;
    const fields = rig.fields;
    const ks = rig.k;
    const cs = rig.c;
    const n = rig.n;
    if (!rig.seeded) {
      for (let i = 0; i < n; i++) {
        const nm = fields[i];
        const tgt = finiteNum(targets[nm], 0);
        const sp = springs[i];
        sp.x = tgt;
        sp.v = 0;
        pose[nm] = tgt;
      }
      rig.seeded = true;
      return;
    }
    for (let i = 0; i < n; i++) {
      const nm = fields[i];
      const tgt = finiteNum(targets[nm], 0);
      const val = stepSpringSafe(springs[i], tgt, h, ks[i], cs[i]);
      pose[nm] = isNum(val) ? val : tgt;
    }
  }

  // Injects under-damped velocity kicks into torso/head/arm springs when a new
  // hit lands (hitDirX/Z is world-space knockback direction attacker->victim).
  function injectHitImpulse(rig, e, facing, gain) {
    let h = finiteNum(e.hitImpulse, NaN);
    if (h !== h) {
      h = clamp(finiteNum(e.hitFlinch, 0) * 0.8 + finiteNum(e.hitFlash, 0) * 0.45, 0, 1.2);
    }
    if (!(h > rig.lastHit + 0.03)) {
      rig.lastHit *= 0.92;
      if (rig.lastHit < 0.002) rig.lastHit = 0;
      return;
    }
    const delta = Math.min(0.85, h - rig.lastHit);
    rig.lastHit = h;
    let hx = finiteNum(e.hitDirX, NaN);
    let hz = finiteNum(e.hitDirZ, NaN);
    let hf = 1;
    let hr = 0;
    if (hx === hx && hz === hz) {
      const hl = Math.sqrt(hx * hx + hz * hz);
      if (hl > 1e-4) {
        hx /= hl; hz /= hl;
        const s = Math.sin(facing);
        const c = Math.cos(facing);
        hf = hx * s + hz * c;
        hr = hx * c - hz * s;
      }
    }
    const g = (isNum(gain) ? gain : 1) * delta;
    const sArr = rig.springs;
    const ix = rig.idx;
    if (ix.spineRx !== undefined) sArr[ix.spineRx].v += hf * 4.5 * g;
    if (ix.spineRz !== undefined) sArr[ix.spineRz].v -= hr * 5.2 * g;
    if (ix.headRx !== undefined) sArr[ix.headRx].v += hf * 6.0 * g;
    if (ix.headRz !== undefined) sArr[ix.headRz].v -= hr * 6.5 * g;
    if (ix.rootPitch !== undefined) sArr[ix.rootPitch].v += hf * 1.2 * g;
    if (ix.rootRoll !== undefined) sArr[ix.rootRoll].v -= hr * 1.6 * g;
    if (ix.rShRx !== undefined) sArr[ix.rShRx].v -= 2.2 * g;
    if (ix.lShRx !== undefined) sArr[ix.lShRx].v -= 2.2 * g;
    if (ix.rShRz !== undefined) sArr[ix.rShRz].v -= hr * 3.0 * g;
    if (ix.lShRz !== undefined) sArr[ix.lShRz].v -= hr * 3.0 * g;
    if (ix.wepRx !== undefined) sArr[ix.wepRx].v += hf * 2.6 * g;
    if (ix.pelvisRy !== undefined) sArr[ix.pelvisRy].v -= hr * 1.8 * g;
    if (ix.spineRy !== undefined) sArr[ix.spineRy].v -= hr * 2.2 * g;
  }

  // --------------------------------------------------------------------------
  // Shared state readers
  // --------------------------------------------------------------------------
  function readFacing(e) {
    let a = finiteNum(e.ry, NaN);
    if (a !== a) a = finiteNum(e.angle, 0);
    return a;
  }

  function readMoveAmount(e) {
    let vx = finiteNum(e.vx, 0);
    let vz = finiteNum(e.vz, 0);
    const spd = Math.sqrt(vx * vx + vz * vz);
    let mv = finiteNum(e.moveSpeedNorm, NaN);
    const ref = Math.max(1, finiteNum(e.speed, 3.5));
    if (mv !== mv) {
      mv = clamp(spd / ref, 0, 1.2);
    }
    if (e.moving && mv < 0.35) mv = clamp(0.65 + (spd / ref) * 0.35, 0, 1.1);
    mv = clamp(mv, 0, 1.25);
    if (!e.moving && spd < 0.05 && finiteNum(e.moveSpeedNorm, 0) <= 0.001) mv = 0;
    return mv;
  }

  function readStride(e, timeVal, moving) {
    const sd = finiteNum(e.strideDist, NaN);
    if (sd === sd) return sd * 3.4;
    const sp = finiteNum(e.stridePhase, NaN);
    if (sp === sp) return sp;
    let s = 0;
    if (e.anim && isNum(e.anim.runCycle) && e.anim.runCycle !== 0) s = e.anim.runCycle;
    else if (isNum(e.walkPhase)) s = e.walkPhase;
    if (s === 0 && moving) s = finiteNum(timeVal, 0) * 5.2;
    return s;
  }

  function readStaggerProgress(e) {
    let sp = finiteNum(e.staggerProgress, NaN);
    if (sp === sp) return clamp(sp, 0, 1);
    const st = Math.max(0, finiteNum(e.staggerTimer, 0));
    const dur = Math.max(0.1, finiteNum(e.staggerDuration, 2.2));
    return clamp(1 - st / dur, 0, 1);
  }

  function readDeathProgress(e) {
    if (!e.dying) return 0;
    let d = finiteNum(e.deathProgress, NaN);
    if (d === d) return clamp(d, 0, 1);
    const dtm = finiteNum(e.deathTimer, NaN);
    if (dtm === dtm) return clamp(1 - dtm / 0.65, 0, 1);
    return 0.02;
  }

  function isPhaseTransitionActive(e) {
    const pt = e.bossPhaseTransition;
    if (pt && typeof pt === 'object') {
      if (isNum(pt.duration) && isNum(pt.timer) && pt.timer > pt.duration + 1e-4) {
        // lingering finished object: ignore
      } else {
        return true;
      }
    }
    return (finiteNum(e.phaseTransTimer, 0) > 0) ||
      (e.bossMove === 'phase_transition') ||
      (e.bossMoveSubphase === 'phase_transition');
  }

  function readPhaseTransition(e, key) {
    let dur = key === 'morvath' ? 2.25 : (key === 'azrael' ? 1.95 : 1.65);
    if (key === 'azrael' && finiteNum(e.bossPhase, 1) >= 3) dur = 1.75;
    const pt = e.bossPhaseTransition;
    if (pt && isNum(pt.duration) && isNum(pt.timer)) {
      return clamp(pt.timer / Math.max(0.05, pt.duration), 0, 1);
    }
    const ph = finiteNum(e.bossMovePhase, NaN);
    if (ph === ph && (e.bossMove === 'phase_transition' || e.bossMoveSubphase === 'phase_transition')) {
      return clamp(ph, 0, 1);
    }
    const tRem = finiteNum(e.phaseTransTimer, NaN);
    if (tRem === tRem && tRem > 0) {
      const d = Math.max(0.1, finiteNum(e.phaseTransDuration, dur));
      return clamp(1 - tRem / d, 0, 1);
    }
    const pr = finiteNum(e.phaseTransProgress, NaN);
    if (pr === pr) return clamp(pr, 0, 1);
    return 0.5;
  }

  // Explosive attack strike curve for regular enemies (0..1 attack phase):
  // 0..0.32 snaps out to 1.18 overshoot, 0.32..0.58 settles to 0.92,
  // 0.58..1.0 eases back to neutral.
  function attackStrikeCurve(p) {
    if (p <= 0) return 0;
    if (p < 0.32) return easeOutCubic(p / 0.32) * 1.18;
    if (p < 0.58) return lerp(1.18, 0.92, smoothstep(0.32, 0.58, p));
    return lerp(0.92, 0, smoothstep(0.58, 1, p));
  }

  // --------------------------------------------------------------------------
  // Multi-stage regular enemy death collapse fields (Stage 1 / 2 / 3)
  // --------------------------------------------------------------------------
  function computeDeathFields(pose, e, seed, timeVal) {
    const d = readDeathProgress(e);
    if (!(d > 0)) {
      pose.deathPelvisDrop = 0;
      pose.deathTorsoPitch = 0;
      pose.deathTorsoRoll = 0;
      pose.deathTorsoYaw = 0;
      pose.deathKneeBend = 0;
      pose.deathArmSplay = 0;
      pose.deathHeadSnap = 0;
      pose.deathRootPitch = 0;
      return;
    }
    const ds = clamp(finiteNum(e.deathSeed, seed), 0, 0.9999);
    const bucket = Math.floor(ds * 4);
    const jit = ds * 4 - bucket;
    let dirRoll = 0;
    let dirPitch = 0;
    let dirYaw = 0;
    if (bucket === 0) {
      // sideways-left collapse
      dirRoll = -0.95 - jit * 0.25;
      dirPitch = 0.30 + jit * 0.15;
      dirYaw = -0.25 - jit * 0.15;
    } else if (bucket === 1) {
      // sideways-right collapse
      dirRoll = 0.95 + jit * 0.25;
      dirPitch = 0.25 + jit * 0.20;
      dirYaw = 0.25 + jit * 0.15;
    } else if (bucket === 2) {
      // face-down collapse
      dirRoll = -0.22 + jit * 0.44;
      dirPitch = 1.0 + jit * 0.18;
      dirYaw = 0.15 - jit * 0.30;
    } else {
      // backward collapse
      dirRoll = -0.18 + jit * 0.36;
      dirPitch = -0.85 - jit * 0.18;
      dirYaw = -0.15 + jit * 0.30;
    }
    const rollSign = dirRoll >= 0 ? 1 : -1;
    // Stage 1 (0.00..0.24): impact recoil — head snaps back, torso jerks away,
    // knees begin buckling.
    const recoil = smoothstep(0, 0.14, d) * (1 - smoothstep(0.22, 0.44, d));
    const kneel1 = smoothstep(0.04, 0.24, d) * 0.14;
    // Stage 2 (0.24..0.68): crumple drop — knees buckle deeply, pelvis drops,
    // torso pitches/rolls/yaws asymmetrically by deathSeed.
    const kneeBuck = smoothstep(0.14, 0.40, d);
    const crumple = smoothstep(0.20, 0.68, d);
    // Stage 3 (0.68..1.00): ground impact bounce + elastic settle flat.
    const bt = clamp((d - 0.68) / 0.32, 0, 1);
    const bounce = bt > 0 ? Math.sin(bt * PI * 2) * Math.exp(-bt * 2.6) * (1 - bt) * 1.5 : 0;
    const settle = smoothstep(0.68, 1.0, d);
    const wob = bounce * 0.08;
    pose.deathPelvisDrop = Math.max(0, 0.08 * recoil + 0.07 * kneel1 + 0.80 * crumple + 0.06 * settle - 0.045 * bounce);
    pose.deathTorsoPitch = -0.26 * recoil + dirPitch * crumple + 0.05 * bounce + 0.02 * Math.sin(timeVal * 5.2) * (1 - settle) * crumple;
    pose.deathTorsoRoll = dirRoll * crumple + rollSign * (0.10 * recoil + wob);
    pose.deathTorsoYaw = dirYaw * crumple + 0.14 * recoil * (bucket < 2 ? -1 : 1);
    pose.deathKneeBend = kneeBuck * (1.18 - 0.66 * settle) + 0.08 * recoil;
    pose.deathArmSplay = smoothstep(0.30, 0.86, d) * 0.95 + 0.12 * bounce + 0.12 * recoil;
    pose.deathHeadSnap = -0.58 * recoil + 0.16 * crumple * (1 - settle) + 0.08 * bounce + dirRoll * 0.16 * settle;
    pose.deathRootPitch = -0.14 * recoil + dirPitch * 0.55 * crumple + 0.03 * bounce;
  }

  // --------------------------------------------------------------------------
  // Per-entity rig registries
  // --------------------------------------------------------------------------
  const azraelRigs = new WeakMap();
  const malakorRigs = new WeakMap();
  const morvathRigs = new WeakMap();
  const enemyRigs = new WeakMap();
  const propRigs = new WeakMap();

  function seedFromEntity(e) {
    const x = finiteNum(e.x, 0);
    const z = finiteNum(e.z, 0);
    const r = finiteNum(e.ry, finiteNum(e.angle, 0));
    let s = (x * 1.37 + z * 2.11 + r * 0.73) % TAU;
    if (s < 0) s += TAU;
    return s;
  }

  function getAzraelRig(e) {
    let rig = azraelRigs.get(e);
    if (!rig) {
      rig = createRig(AZRAEL_FIELDS, AZRAEL_EXTRA, 1, 1);
      rig.seed = seedFromEntity(e);
      azraelRigs.set(e, rig);
    }
    return rig;
  }

  function getMalakorRig(e) {
    let rig = malakorRigs.get(e);
    if (!rig) {
      rig = createRig(MALAKOR_FIELDS, MALAKOR_EXTRA, 1, 1);
      rig.seed = seedFromEntity(e);
      malakorRigs.set(e, rig);
    }
    return rig;
  }

  function getMorvathRig(e) {
    let rig = morvathRigs.get(e);
    if (!rig) {
      rig = createRig(MORVATH_FIELDS, MORVATH_EXTRA, 1, 1);
      rig.seed = seedFromEntity(e);
      morvathRigs.set(e, rig);
    }
    return rig;
  }

  // --------------------------------------------------------------------------
  // Boss move telemetry resolver (shared scratch, zero allocation)
  // --------------------------------------------------------------------------
  const MS = {
    move: '', phase: 0, sub: '', hit: 0, dir: 1, local: 0, explicit: false
  };
  const EMPTY_ENTITY = {};

  function setLocalFromWindow(phase, wStart, wEnd, sEnd, cEnd) {
    // generic 4-window mapping: windup / strike / channel / recovery
    if (wStart === wEnd) return 0;
    if (phase < wEnd) return clamp((phase - wStart) / (wEnd - wStart), 0, 1);
    if (phase < sEnd) return clamp((phase - wEnd) / (sEnd - wEnd), 0, 1);
    if (cEnd !== undefined) {
      if (phase < cEnd) return clamp((phase - sEnd) / (cEnd - sEnd), 0, 1);
      return clamp((phase - cEnd) / Math.max(1e-4, 1 - cEnd), 0, 1);
    }
    return clamp((phase - sEnd) / Math.max(1e-4, 1 - sEnd), 0, 1);
  }

  const COMBO_W_START = [0, 0.2246, 0.36, 0.5754];
  const COMBO_W_END = [0.1692, 0.3108, 0.4892, 0.76];
  const COMBO_S_END = [0.2246, 0.36, 0.5754, 1.0];

  function resolveAzraelMove(e) {
    const move = typeof e.bossMove === 'string' ? e.bossMove : '';
    const explicit = isNum(e.bossMovePhase);
    let phase = clamp(finiteNum(e.bossMovePhase, 0), 0, 1);
    let sub = typeof e.bossMoveSubphase === 'string' ? e.bossMoveSubphase : '';
    let hit = clamp(Math.floor(finiteNum(e.bossComboHit, 0)), 0, 3);
    const dir = finiteNum(e.bossSwingDir, 1) < 0 ? -1 : 1;
    let local = 0;
    const md = (e.bossMoveData && typeof e.bossMoveData === 'object') ? e.bossMoveData : null;
    const stage = finiteNum(e.bossMoveStage, 0) | 0;
    const t = Math.max(0, finiteNum(e.bossMoveTimer, 0));

    if (move === 'cinder_4hit_combo') {
      if (!explicit) {
        const step = md ? clamp(Math.floor(finiteNum(md.step, 0)), 0, 3) : 0;
        hit = step;
        if (md) {
          const st = Math.max(0, finiteNum(md.st, 0));
          const windDur = step === 0 ? 0.55 : (step === 1 ? 0.28 : (step === 2 ? 0.42 : 0.60));
          const strDur = step === 0 ? 0.18 : (step === 1 ? 0.16 : (step === 2 ? 0.28 : 0.78));
          const isWind = md.windup !== false;
          if (isWind) {
            sub = 'windup';
            local = clamp(st / windDur, 0, 1);
          } else {
            sub = (step === 3 && st > 0.34) ? 'recovery' : (step === 2 ? 'channel' : 'strike');
            local = clamp(st / strDur, 0, 1);
          }
        } else {
          sub = 'windup';
          local = 0.35;
        }
        if (sub === 'windup') phase = COMBO_W_START[hit] + local * (COMBO_W_END[hit] - COMBO_W_START[hit]);
        else phase = COMBO_W_END[hit] + local * (COMBO_S_END[hit] - COMBO_W_END[hit]);
        phase = clamp(phase, 0, 1);
      } else {
        const hitGiven = isNum(e.bossComboHit);
        if (!hitGiven) {
          hit = phase < 0.2246 ? 0 : (phase < 0.36 ? 1 : (phase < 0.5754 ? 2 : 3));
        }
        if (!sub) {
          if (phase < COMBO_W_END[hit]) sub = 'windup';
          else if (hit === 3 && phase >= 0.93) sub = 'recovery';
          else sub = hit === 2 ? 'channel' : 'strike';
        }
        const ws = COMBO_W_START[hit];
        const we = COMBO_W_END[hit];
        const se = COMBO_S_END[hit];
        if (sub === 'windup') {
          local = phase >= ws - 0.03 ? clamp((phase - ws) / Math.max(1e-4, we - ws), 0, 1) : clamp(phase, 0, 1);
        } else if (sub === 'recovery') {
          local = clamp((phase - 0.93) / 0.07, 0, 1);
        } else {
          local = phase >= we - 0.03 ? clamp((phase - we) / Math.max(1e-4, se - we), 0, 1) : clamp(phase, 0, 1);
        }
      }
    } else if (move === 'magma_faultlines') {
      if (!explicit) {
        if (stage === 0) {
          sub = 'windup';
          local = clamp(t / 0.5, 0, 1);
          phase = local * 0.30;
        } else if (t < 0.33) {
          sub = 'strike';
          local = clamp(t / 0.33, 0, 1);
          phase = 0.30 + local * 0.18;
        } else if (t < 1.40) {
          sub = 'channel';
          local = clamp((t - 0.33) / 1.07, 0, 1);
          phase = 0.48 + local * 0.40;
        } else {
          sub = 'recovery';
          local = clamp((t - 1.40) / 0.35, 0, 1);
          phase = 0.88 + local * 0.12;
        }
      } else {
        if (!sub) sub = phase < 0.30 ? 'windup' : (phase < 0.48 ? 'strike' : (phase < 0.88 ? 'channel' : 'recovery'));
        if (sub === 'windup') local = phase / 0.30;
        else if (sub === 'strike') local = (phase - 0.30) / 0.18;
        else if (sub === 'channel') local = (phase - 0.48) / 0.40;
        else local = (phase - 0.88) / 0.12;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'abyssal_meteors') {
      if (!explicit) {
        if (md && isNum(md.count) && md.count > 0) {
          const nextAt = finiteNum(md.nextAt, 0);
          if (md.count >= 7 && t >= nextAt) {
            sub = 'recovery';
            local = clamp((t - nextAt) / 0.72, 0, 1);
            phase = 0.9 + local * 0.1;
          } else {
            const frac = clamp(1 - (nextAt - t) / 0.32, 0, 1);
            const prog = clamp((md.count + frac) / 7, 0, 1);
            if (t < 0.6 && md.count <= 1) {
              sub = 'windup';
              local = clamp(t / 0.6, 0, 1);
              phase = local * 0.16;
            } else {
              sub = 'channel';
              local = clamp(prog, 0, 1);
              phase = 0.16 + prog * 0.74;
            }
          }
        } else if (t < 0.6) {
          sub = 'windup';
          local = clamp(t / 0.6, 0, 1);
          phase = local * 0.16;
        } else if (t < 3.9) {
          sub = 'channel';
          local = clamp((t - 0.6) / 2.4, 0, 1);
          phase = 0.16 + local * 0.74;
        } else {
          sub = 'recovery';
          local = clamp((t - 3.9) / 0.5, 0, 1);
          phase = 0.9 + local * 0.1;
        }
      } else {
        if (!sub) sub = phase < 0.16 ? 'windup' : (phase < 0.9 ? 'channel' : 'recovery');
        if (sub === 'windup') { local = phase / 0.16; phase = 0.16 * clamp(local, 0, 1); }
        else if (sub === 'channel') { local = (phase - 0.16) / 0.74; }
        else { local = (phase - 0.9) / 0.1; }
        local = clamp(local, 0, 1);
      }
    } else if (move === 'radahn_comet_dive') {
      if (!explicit) {
        if (stage === 0) {
          sub = 'windup';
          local = clamp(t / 0.42, 0, 1);
          phase = local * 0.12;
        } else if (stage === 1) {
          if (t < 1.15) {
            sub = 'airborne';
            local = clamp(t / 1.15, 0, 1);
            phase = 0.12 + local * 0.38;
          } else {
            sub = 'dash';
            local = clamp((t - 1.15) / 0.65, 0, 1);
            phase = 0.50 + local * 0.22;
          }
        } else if (t < 0.32) {
          sub = 'strike';
          local = clamp(t / 0.32, 0, 1);
          phase = 0.72 + local * 0.12;
        } else {
          sub = 'recovery';
          local = clamp((t - 0.32) / 0.83, 0, 1);
          phase = 0.84 + local * 0.16;
        }
      } else {
        if (!sub) sub = phase < 0.12 ? 'windup' : (phase < 0.50 ? 'airborne' : (phase < 0.72 ? 'dash' : (phase < 0.84 ? 'strike' : 'recovery')));
        if (sub === 'windup') local = phase / 0.12;
        else if (sub === 'airborne') local = (phase - 0.12) / 0.38;
        else if (sub === 'dash') local = (phase - 0.50) / 0.22;
        else if (sub === 'strike') local = (phase - 0.72) / 0.12;
        else local = (phase - 0.84) / 0.16;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'cinder_breath_sweep') {
      if (!explicit) {
        if (stage === 2) {
          const split = 2.2 * 0.86;
          if (t < split) {
            sub = 'channel';
            local = clamp(t / split, 0, 1);
            phase = 0.22 + local * 0.68;
          } else {
            sub = 'recovery';
            local = clamp((t - split) / (2.2 - split), 0, 1);
            phase = 0.9 + local * 0.1;
          }
        } else {
          sub = 'windup';
          local = clamp(t / 0.65, 0, 1);
          phase = local * 0.22;
        }
      } else {
        if (!sub) sub = phase < 0.22 ? 'windup' : (phase < 0.9 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.22;
        else if (sub === 'channel') local = (phase - 0.22) / 0.68;
        else local = (phase - 0.9) / 0.1;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'infernal_charge') {
      const subMd = md && typeof md.sub === 'string' ? md.sub : '';
      if (md && subMd && (!explicit || !sub)) {
        const chargeIdx = clamp(finiteNum(md.chargeIdx, 0) | 0, 0, 1);
        const subT = Math.max(0, finiteNum(md.subT, 0));
        if (subMd === 'telegraph') {
          sub = 'windup';
          local = clamp(subT / 0.42, 0, 1);
          phase = (chargeIdx === 0 ? 0 : 0.44) + local * 0.12;
        } else if (subMd === 'charge') {
          sub = 'dash';
          local = clamp(subT / 0.38, 0, 1);
          phase = (chargeIdx === 0 ? 0.12 : 0.56) + local * 0.32;
        } else {
          sub = 'recovery';
          local = clamp(subT / 0.48, 0, 1);
          phase = 0.88 + local * 0.12;
        }
      } else if (!explicit) {
        // generic timer fallback
        const cyc = t % 1.0;
        if (t > 1.9) { sub = 'recovery'; local = clamp((t - 1.9) / 0.48, 0, 1); phase = 0.88 + local * 0.12; }
        else if (cyc < 0.42) { sub = 'windup'; local = clamp(cyc / 0.42, 0, 1); phase = (t < 0.9 ? 0 : 0.44) + local * 0.12; }
        else if (cyc < 0.82) { sub = 'dash'; local = clamp((cyc - 0.42) / 0.40, 0, 1); phase = (t < 0.9 ? 0.12 : 0.56) + local * 0.32; }
        else { sub = 'windup'; local = 0; phase = 0.44; }
      } else {
        if (!sub) sub = phase < 0.12 ? 'windup' : (phase < 0.44 ? 'dash' : (phase < 0.56 ? 'windup' : (phase < 0.88 ? 'dash' : 'recovery')));
        if (sub === 'windup') {
          if (phase < 0.44) { local = phase < 0.35 ? clamp(phase / 0.12, 0, 1) : clamp((phase - 0.44) / 0.12, 0, 1); }
          else local = clamp((phase - 0.44) / 0.12, 0, 1);
        } else if (sub === 'dash' || sub === 'strike' || sub === 'airborne') {
          if (phase < 0.50) local = clamp((phase - 0.12) / 0.32, 0, 1);
          else local = clamp((phase - 0.56) / 0.32, 0, 1);
        } else {
          local = clamp((phase - 0.88) / 0.12, 0, 1);
        }
        local = clamp(local, 0, 1);
      }
    } else if (move === 'cataclysm_beams') {
      if (!explicit) {
        if (stage <= 1) {
          sub = 'windup';
          local = clamp(t / 0.75, 0, 1);
          phase = local * 0.18;
        } else if (stage === 2) {
          const split = 3.0 * 0.9;
          if (t < split) {
            sub = 'channel';
            local = clamp(t / split, 0, 1);
            phase = 0.18 + local * 0.72;
          } else {
            sub = 'recovery';
            local = clamp((t - split) / (3.0 - split), 0, 1);
            phase = 0.9 + local * 0.1;
          }
        } else {
          sub = 'recovery';
          local = clamp(t / 0.55, 0, 1);
          phase = 0.9 + local * 0.1;
        }
      } else {
        if (!sub) sub = phase < 0.18 ? 'windup' : (phase < 0.9 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.18;
        else if (sub === 'channel') local = (phase - 0.18) / 0.72;
        else local = (phase - 0.9) / 0.1;
        local = clamp(local, 0, 1);
      }
    } else {
      if (!sub) sub = phase < 0.25 ? 'windup' : (phase < 0.55 ? 'strike' : (phase < 0.85 ? 'channel' : 'recovery'));
      local = clamp(phase, 0, 1);
    }

    MS.move = move;
    MS.phase = clamp(phase, 0, 1);
    MS.sub = sub;
    MS.hit = hit;
    MS.dir = dir;
    MS.local = clamp(local, 0, 1);
    MS.explicit = explicit;
    return move;
  }

  // --------------------------------------------------------------------------
  // AZRAEL, LORD OF ASH — base locomotion & stance
  // --------------------------------------------------------------------------
  function setAzraelBase(rig, e, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const br = Math.sin(time * 1.55 + seed);
    const br2 = Math.sin(time * 2.35 + seed * 1.7);
    const hipAmp = 0.50 * mv;

    tg.rootYOff = 0.015 * br + Math.abs(sw) * 0.03 * mv;
    tg.rootPitch = 0.04 + 0.10 * mv - 0.02 * br;
    tg.rootRoll = -sw * 0.04 * mv;
    tg.pelvisY = -0.02 + 0.012 * br - Math.abs(sw) * 0.035 * mv;
    tg.pelvisRx = 0.08 + 0.05 * mv;
    tg.pelvisRy = sw * 0.12 * mv;
    tg.pelvisRz = cw * 0.035 * mv;
    tg.lHipRx = 0.05 - sw * hipAmp;
    tg.lKneeRx = 0.22 + Math.max(0, cw) * 0.80 * mv + Math.max(0, -sw) * 0.10 * mv;
    tg.rHipRx = 0.05 + sw * hipAmp;
    tg.rKneeRx = 0.22 + Math.max(0, -cw) * 0.80 * mv + Math.max(0, sw) * 0.10 * mv;
    tg.spineRx = 0.18 + 0.055 * br - 0.04 * mv;
    tg.spineRy = -sw * 0.18 * mv;
    tg.spineRz = sw * 0.03 * mv + Math.sin(time * 0.9 + seed) * 0.02;
    tg.headRx = -0.12 - 0.05 * br + 0.10 * mv;
    tg.headRy = Math.sin(time * 0.8 + seed * 2) * 0.10 - sw * 0.06 * mv;
    tg.headRz = Math.sin(time * 0.7 + seed) * 0.03;
    tg.rShRx = -0.46 + 0.04 * br + sw * 0.18 * mv;
    tg.rShRy = 0.12;
    tg.rShRz = -0.26;
    tg.rElbRx = -0.62 + 0.05 * br;
    tg.lShRx = -0.42 - sw * 0.28 * mv + 0.04 * br;
    tg.lShRy = -0.10;
    tg.lShRz = 0.30;
    tg.lElbRx = -0.88 + 0.05 * br;
    tg.wepRx = 1.84 + 0.04 * br;
    tg.wepRy = 0.06;
    tg.wepRz = 0.16;
    tg.wingFlare = 0.15 + 0.05 * br + 0.06 * mv;
    tg.wingPitch = -0.15 + 0.04 * br2;
    tg.wingSweep = 0.08 * Math.sin(time * 0.6 + seed) + 0.05 * mv;
  }

  // --------------------------------------------------------------------------
  // AZRAEL — poise stagger: heavy knee-buckling collapse + pained sway
  // --------------------------------------------------------------------------
  function applyAzraelStagger(rig, e, time, seed, st) {
    const tg = rig.targets;
    const bs = rig.base;
    // Enter quickly (0..0.16), hold kneeling, smoothly stand up at end (0.82..1)
    const k = smoothstep(0, 0.16, st) * (1 - smoothstep(0.80, 1.0, st));
    const sway = Math.sin(time * 2.6 + seed) * 0.045;
    const shudder = Math.sin(time * 9.2 + seed * 3) * 0.007;
    const kk = clamp(k, 0, 1);
    if (kk <= 0.0001) return;

    tg.rootYOff = lerp(bs.rootYOff, -0.34 - 0.015 * Math.sin(time * 2.6), kk);
    tg.rootPitch = lerp(bs.rootPitch, 0.16 + sway * 0.2, kk);
    tg.rootRoll = lerp(bs.rootRoll, sway * 0.7, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.36, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.10, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, 0.06, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.05, kk);
    tg.lHipRx = lerp(bs.lHipRx, -1.05, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.58, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.28, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.92, kk);
    tg.spineRx = lerp(bs.spineRx, 0.46 + 0.03 * Math.sin(time * 3.1), kk);
    tg.spineRy = lerp(bs.spineRy, -0.06, kk);
    tg.spineRz = lerp(bs.spineRz, sway + shudder, kk);
    tg.headRx = lerp(bs.headRx, 0.44 + 0.04 * Math.sin(time * 3.1), kk);
    tg.headRy = lerp(bs.headRy, -0.08, kk);
    tg.headRz = lerp(bs.headRz, sway * 1.2, kk);
    // Greatsword tip drops to rest on the stone, arms hang heavy
    tg.rShRx = lerp(bs.rShRx, -0.18 + sway * 0.4, kk);
    tg.rShRy = lerp(bs.rShRy, 0.05, kk);
    tg.rShRz = lerp(bs.rShRz, -0.14, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.24, kk);
    tg.lShRx = lerp(bs.lShRx, -0.62 + sway * 0.3, kk);
    tg.lShRy = lerp(bs.lShRy, -0.05, kk);
    tg.lShRz = lerp(bs.lShRz, 0.28, kk);
    tg.lElbRx = lerp(bs.lElbRx, -1.05, kk);
    tg.wepRx = lerp(bs.wepRx, 2.72 + sway * 0.2, kk);
    tg.wepRy = lerp(bs.wepRy, 0.06, kk);
    tg.wepRz = lerp(bs.wepRz, 0.14, kk);
    tg.wingFlare = lerp(bs.wingFlare, -0.12, kk);
    tg.wingPitch = lerp(bs.wingPitch, 0.42 + sway * 0.4, kk);
    tg.wingSweep = lerp(bs.wingSweep, -0.08, kk);
  }

  // --------------------------------------------------------------------------
  // AZRAEL — multi-stage boss death: reel, knees-first collapse, wings fold,
  // greatsword slips forward into the ash.
  // --------------------------------------------------------------------------
  function applyAzraelDeath(rig, e, time, seed, d) {
    const tg = rig.targets;
    const bs = rig.base;
    const recoil = smoothstep(0, 0.14, d) * (1 - smoothstep(0.18, 0.42, d));
    const kneelD = smoothstep(0.14, 0.58, d);
    const slumpD = smoothstep(0.52, 1.0, d);
    const kk = clamp(kneelD, 0, 1);
    const wob = Math.sin(time * 2.2 + seed) * 0.012 * (1 - slumpD);

    tg.rootYOff = lerp(bs.rootYOff, -0.68 - 0.06 * slumpD, kk) - 0.05 * recoil;
    tg.rootPitch = lerp(bs.rootPitch, 0.24 + 0.12 * slumpD, kk) - 0.16 * recoil;
    tg.rootRoll = lerp(bs.rootRoll, 0.10 * slumpD + wob * 0.5, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.42 - 0.08 * slumpD, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.16, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, -0.05 * slumpD, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.08 * slumpD, kk);
    tg.lHipRx = lerp(bs.lHipRx, -1.15, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.62 - 0.14 * slumpD, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.34 + 0.12 * slumpD, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.95 - 0.10 * slumpD, kk);
    tg.spineRx = lerp(bs.spineRx, 0.58 + 0.14 * slumpD, kk) - 0.20 * recoil;
    tg.spineRy = lerp(bs.spineRy, 0.08 * slumpD, kk);
    tg.spineRz = lerp(bs.spineRz, 0.10 * slumpD + wob, kk);
    tg.headRx = lerp(bs.headRx, 0.52 + 0.14 * slumpD, kk) - 0.32 * recoil;
    tg.headRy = lerp(bs.headRy, -0.05 * slumpD, kk);
    tg.headRz = lerp(bs.headRz, 0.08 * slumpD, kk);
    // Greatsword slips forward out of the failing grip
    tg.rShRx = lerp(bs.rShRx, -0.28 - 0.10 * slumpD, kk) - 0.12 * recoil;
    tg.rShRy = lerp(bs.rShRy, -0.05, kk);
    tg.rShRz = lerp(bs.rShRz, -0.14, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.28 - 0.06 * slumpD, kk);
    tg.lShRx = lerp(bs.lShRx, -0.55 - 0.12 * slumpD, kk);
    tg.lShRy = lerp(bs.lShRy, -0.08, kk);
    tg.lShRz = lerp(bs.lShRz, 0.22 + 0.22 * slumpD, kk);
    tg.lElbRx = lerp(bs.lElbRx, -0.85 + 0.15 * slumpD, kk);
    tg.wepRx = lerp(bs.wepRx, 2.84 + 0.16 * slumpD, kk) - 0.18 * recoil;
    tg.wepRy = lerp(bs.wepRy, 0.06, kk);
    tg.wepRz = lerp(bs.wepRz, 0.14, kk);
    // Wings fold heavily, then droop flat
    tg.wingFlare = lerp(bs.wingFlare, 0.10 - 0.40 * slumpD, kk);
    tg.wingPitch = lerp(bs.wingPitch, 0.55 + 0.15 * slumpD, kk);
    tg.wingSweep = lerp(bs.wingSweep, -0.12 - 0.08 * slumpD, kk);
  }

  // --------------------------------------------------------------------------
  // AZRAEL — phase transition: kneel gather -> towering roar, wings thrown wide
  // --------------------------------------------------------------------------
  function applyAzraelPhaseTransition(rig, e, time, seed, pt) {
    const tg = rig.targets;
    const bs = rig.base;
    const k = smoothstep(0, 0.16, pt) * (1 - smoothstep(0.34, 0.48, pt));
    const r = smoothstep(0.36, 0.54, pt) * (1 - smoothstep(0.84, 1.0, pt));
    const shake = Math.sin(time * 38) * 0.012 * r;
    const roarBreath = Math.sin(time * 6.5) * 0.03 * r;

    if (k > 0.0001) {
      const kk = clamp(k, 0, 1);
      tg.rootYOff = lerp(bs.rootYOff, -0.36, kk);
      tg.rootPitch = lerp(bs.rootPitch, 0.18, kk);
      tg.rootRoll = lerp(bs.rootRoll, 0, kk);
      tg.pelvisY = lerp(bs.pelvisY, -0.33, kk);
      tg.pelvisRx = lerp(bs.pelvisRx, 0.12, kk);
      tg.lHipRx = lerp(bs.lHipRx, -1.00, kk);
      tg.lKneeRx = lerp(bs.lKneeRx, 1.52, kk);
      tg.rHipRx = lerp(bs.rHipRx, 0.26, kk);
      tg.rKneeRx = lerp(bs.rKneeRx, 1.88, kk);
      tg.spineRx = lerp(bs.spineRx, 0.48, kk);
      tg.spineRy = lerp(bs.spineRy, 0.0, kk);
      tg.spineRz = lerp(bs.spineRz, 0.0, kk);
      tg.headRx = lerp(bs.headRx, 0.40, kk);
      tg.headRy = lerp(bs.headRy, 0.0, kk);
      tg.headRz = lerp(bs.headRz, 0.0, kk);
      tg.rShRx = lerp(bs.rShRx, -0.28, kk);
      tg.rShRz = lerp(bs.rShRz, -0.16, kk);
      tg.rElbRx = lerp(bs.rElbRx, -0.40, kk);
      tg.lShRx = lerp(bs.lShRx, -0.55, kk);
      tg.lShRz = lerp(bs.lShRz, 0.20, kk);
      tg.lElbRx = lerp(bs.lElbRx, -1.00, kk);
      tg.wepRx = lerp(bs.wepRx, 2.82, kk);
      tg.wepRz = lerp(bs.wepRz, 0.14, kk);
      tg.wingFlare = lerp(bs.wingFlare, -0.10, kk);
      tg.wingPitch = lerp(bs.wingPitch, 0.38, kk);
      tg.wingSweep = lerp(bs.wingSweep, -0.10, kk);
    }
    if (r > 0.0001) {
      const rr = clamp(r, 0, 1);
      tg.rootYOff = lerp(tg.rootYOff, 0.10 + roarBreath, rr);
      tg.rootPitch = lerp(tg.rootPitch, -0.14, rr);
      tg.rootRoll = lerp(tg.rootRoll, shake, rr);
      tg.pelvisY = lerp(tg.pelvisY, 0.04, rr);
      tg.pelvisRx = lerp(tg.pelvisRx, -0.08, rr);
      tg.pelvisRy = lerp(tg.pelvisRy, 0, rr);
      tg.pelvisRz = lerp(tg.pelvisRz, 0, rr);
      tg.lHipRx = lerp(tg.lHipRx, -0.22, rr);
      tg.lKneeRx = lerp(tg.lKneeRx, 0.36, rr);
      tg.rHipRx = lerp(tg.rHipRx, 0.22, rr);
      tg.rKneeRx = lerp(tg.rKneeRx, 0.36, rr);
      tg.spineRx = lerp(tg.spineRx, -0.30 - roarBreath, rr);
      tg.spineRy = lerp(tg.spineRy, 0.0, rr);
      tg.spineRz = lerp(tg.spineRz, shake, rr);
      tg.headRx = lerp(tg.headRx, -0.46 - roarBreath * 1.4, rr);
      tg.headRy = lerp(tg.headRy, 0.0, rr);
      tg.headRz = lerp(tg.headRz, shake * 1.6, rr);
      tg.rShRx = lerp(tg.rShRx, -0.62, rr);
      tg.rShRy = lerp(tg.rShRy, 0.10, rr);
      tg.rShRz = lerp(tg.rShRz, -1.12, rr);
      tg.rElbRx = lerp(tg.rElbRx, -0.42, rr);
      tg.lShRx = lerp(tg.lShRx, -0.58, rr);
      tg.lShRy = lerp(tg.lShRy, -0.10, rr);
      tg.lShRz = lerp(tg.lShRz, 1.18, rr);
      tg.lElbRx = lerp(tg.lElbRx, -0.48, rr);
      tg.wepRx = lerp(tg.wepRx, 1.86, rr);
      tg.wepRy = lerp(tg.wepRy, 0.08, rr);
      tg.wepRz = lerp(tg.wepRz, 0.22, rr);
      tg.wingFlare = lerp(tg.wingFlare, 1.22 + 0.06 * Math.sin(time * 5.2), rr);
      tg.wingPitch = lerp(tg.wingPitch, -0.66 + 0.04 * Math.sin(time * 4.4), rr);
      tg.wingSweep = lerp(tg.wingSweep, 0.14 + shake * 2.0, rr);
    }
  }

  // --------------------------------------------------------------------------
  // Public: evalAzraelPose(e, dt, timeVal)
  // --------------------------------------------------------------------------
  function evalAzraelPose(e, dt, timeVal) {
    if (!e || typeof e !== 'object') e = EMPTY_ENTITY;
    const rig = getAzraelRig(e);
    const pose = rig.pose;
    const time = finiteNum(timeVal, 0);
    const seed = rig.seed;
    const facing = readFacing(e);
    const vx = finiteNum(e.vx, 0);
    const vz = finiteNum(e.vz, 0);
    const spd = Math.sqrt(vx * vx + vz * vz);
    const speedRef = Math.max(1, finiteNum(e.speed, 3.2));
    let mv = clamp(spd / speedRef, 0, 1.25);
    if (e.moving && mv < 0.4) mv = 0.55;
    const stride = readStride(e, time, mv > 0.05);
    const sw = Math.sin(stride);
    const cw = Math.cos(stride);
    const air = Math.max(0, finiteNum(e.airborneHeight, 0));
    const staggerTimer = finiteNum(e.staggerTimer, 0);
    const dying = !!e.dying;
    const deathP = readDeathProgress(e);
    const ptActive = isPhaseTransitionActive(e);

    setAzraelBase(rig, e, time, seed, stride, sw, cw, mv, air);
    snapshotBase(rig);
    injectHitImpulse(rig, e, facing, 1.0);

    let trail = false;
    if (dying) {
      applyAzraelDeath(rig, e, time, seed, deathP);
    } else if (staggerTimer > 0) {
      applyAzraelStagger(rig, e, time, seed, readStaggerProgress(e));
    } else if (ptActive) {
      applyAzraelPhaseTransition(rig, e, time, seed, readPhaseTransition(e, 'azrael'));
    } else if (e.bossMove) {
      const move = resolveAzraelMove(e);
      if (move) trail = applyAzraelMove(rig, e, move, time, seed, stride, sw, cw, mv, air);
    }

    driveRig(rig, dt);
    pose.trailActive = !!trail;
    pose.deathBuckle = dying ? smoothstep(0.06, 0.86, deathP) : 0;
    return pose;
  }

  // --------------------------------------------------------------------------
  // AZRAEL — all 7 signature moves (17-move boss set part 1)
  // --------------------------------------------------------------------------
  function applyAzraelMove(rig, e, move, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const bs = rig.base;
    const phase = MS.phase;
    const sub = MS.sub;
    const hit = MS.hit;
    const sdir = MS.dir;
    const lp = MS.local;
    let trail = false;

    // 1. CINDER 4-HIT COMBO ------------------------------------------------
    if (move === 'cinder_4hit_combo') {
      const a = easeOutCubic(clamp(lp / 0.58, 0, 1));
      if (hit === 0 || hit === 1) {
        const hd = hit === 1 ? -sdir : sdir;
        if (sub === 'windup') {
          // Dramatic delayed anticipation hold: full torso coil & stepped legs
          const c = Math.sin(lp * PI * 0.5) + Math.sin(time * 45 + seed) * 0.006 * lp;
          tg.rootYOff = -0.05 * c;
          tg.rootPitch = -0.05 * c;
          tg.rootRoll = -0.045 * hd * c;
          tg.pelvisY = -0.035 * c;
          tg.pelvisRx = 0.04 - 0.06 * c;
          tg.pelvisRy = 0.06 - 0.38 * hd * c;
          tg.pelvisRz = -0.045 * hd * c;
          tg.lHipRx = 0.05 - 0.18 * c + (hd > 0 ? 0.22 : -0.06) * c;
          tg.lKneeRx = 0.26 + 0.36 * c;
          tg.rHipRx = 0.05 - 0.10 * c - (hd > 0 ? -0.12 : 0.18) * c;
          tg.rKneeRx = 0.26 + 0.42 * c;
          tg.spineRx = 0.18 - 0.16 * c;
          tg.spineRy = 0.04 - 0.66 * hd * c;
          tg.spineRz = 0.03 - 0.12 * hd * c;
          tg.headRx = -0.10 - 0.06 * c;
          tg.headRy = 0.04 + 0.38 * hd * c;
          tg.headRz = 0.03 - 0.06 * hd * c;
          tg.rShRx = -0.46 - 0.72 * c;
          tg.rShRy = 0.12 + 0.34 * hd * c;
          tg.rShRz = -0.26 - 0.42 * hd * c;
          tg.rElbRx = -0.62 - 0.10 * c;
          tg.lShRx = -0.42 - 0.42 * c;
          tg.lShRy = -0.10 + 0.12 * hd * c;
          tg.lShRz = 0.30 + 0.22 * c;
          tg.lElbRx = -0.88 - 0.22 * c;
          tg.wepRx = 1.84 - 0.32 * c + (hit === 1 ? 0.22 * c : 0);
          tg.wepRy = 0.06 - 0.24 * hd * c;
          tg.wepRz = 0.16 + 0.14 * hd * c;
          tg.wingFlare = 0.15 + 0.26 * c;
          tg.wingPitch = -0.15 - 0.22 * c;
          tg.wingSweep = 0.08 + 0.20 * hd * c;
        } else {
          // Explosive forehand / reverse backhand cleave with follow-through
          const cwep = hit === 1 ? 1.74 : 1.52;
          tg.rootYOff = lerp(-0.05, -0.11, a);
          tg.rootPitch = lerp(-0.05, 0.17, a);
          tg.rootRoll = lerp(-0.045, 0.07, a) * hd;
          tg.pelvisY = lerp(-0.035, -0.07, a);
          tg.pelvisRx = lerp(-0.02, 0.10, a);
          tg.pelvisRy = 0.06 + lerp(-0.38, 0.34, a) * hd;
          tg.pelvisRz = lerp(-0.045, 0.06, a) * hd;
          tg.lHipRx = hd > 0 ? lerp(0.09, -0.45, a) : lerp(-0.18, -0.15, a);
          tg.lKneeRx = lerp(0.62, 0.62, a);
          tg.rHipRx = hd > 0 ? lerp(0.07, 0.34, a) : lerp(-0.23, -0.10, a);
          tg.rKneeRx = lerp(0.68, 0.50, a);
          tg.spineRx = lerp(0.02, 0.36, a);
          tg.spineRy = 0.04 + lerp(-0.66, 0.56, a) * hd;
          tg.spineRz = 0.03 + lerp(-0.12, 0.14, a) * hd;
          tg.headRx = lerp(-0.16, 0.14, a);
          tg.headRy = 0.04 + lerp(0.38, -0.24, a) * hd;
          tg.headRz = 0.03 + lerp(-0.06, 0.08, a) * hd;
          tg.rShRx = lerp(-1.18, -0.56, a);
          tg.rShRy = 0.12 + lerp(0.34, -0.58, a) * hd;
          tg.rShRz = -0.26 + lerp(-0.42, 0.72, a) * hd;
          tg.rElbRx = lerp(-0.72, -0.34, a);
          tg.lShRx = lerp(-0.84, -0.20, a);
          tg.lShRy = -0.10 + lerp(0.12, 0.25, a) * hd;
          tg.lShRz = lerp(0.52, 0.62, a);
          tg.lElbRx = lerp(-1.10, -0.55, a);
          tg.wepRx = lerp(cwep, 2.50, a);
          tg.wepRy = 0.06 + lerp(-0.24, 0.38, a) * hd;
          tg.wepRz = 0.16 + lerp(0.14, 0.26, a) * hd;
          tg.wingFlare = lerp(0.41, 0.62, a);
          tg.wingPitch = lerp(-0.37, -0.42, a);
          tg.wingSweep = lerp(0.20, -0.28, a) * hd;
          if (sub === 'recovery') {
            blendTargetsToBase(rig, 1 - 0.76 * smoothstep(0, 1, lp));
            trail = false;
          } else {
            trail = sub === 'strike' && lp < 0.90;
          }
        }
      } else if (hit === 2) {
        // Hit 3: Heavy two-handed overhead execution
        if (sub === 'windup') {
          const c = Math.sin(lp * PI * 0.5) + Math.sin(time * 42 + seed) * 0.006 * lp;
          tg.rootYOff = -0.10 * c;
          tg.rootPitch = -0.18 * c;
          tg.rootRoll = 0;
          tg.pelvisY = -0.08 * c;
          tg.pelvisRx = -0.08 * c;
          tg.pelvisRy = -0.10 * c;
          tg.pelvisRz = 0;
          tg.lHipRx = 0.05 - 0.34 * c;
          tg.lKneeRx = 0.26 + 0.55 * c;
          tg.rHipRx = 0.05 + 0.16 * c;
          tg.rKneeRx = 0.26 + 0.42 * c;
          tg.spineRx = 0.18 - 0.52 * c;
          tg.spineRy = 0.04 - 0.28 * c;
          tg.spineRz = 0.03;
          tg.headRx = -0.10 + 0.22 * c;
          tg.headRy = 0.04 + 0.12 * c;
          tg.headRz = 0.03;
          tg.rShRx = -0.46 - 1.59 * c;
          tg.rShRy = 0.12 + 0.25 * c;
          tg.rShRz = -0.26 - 0.12 * c;
          tg.rElbRx = -0.62 - 0.06 * c;
          tg.lShRx = -0.42 - 1.45 * c;
          tg.lShRy = -0.10 - 0.20 * c;
          tg.lShRz = 0.30 - 0.22 * c;
          tg.lElbRx = -0.88 - 0.40 * c;
          tg.wepRx = 1.84 + 0.41 * c;
          tg.wepRy = 0.06 + 0.10 * c;
          tg.wepRz = 0.16 - 0.04 * c;
          tg.wingFlare = 0.15 + 0.42 * c;
          tg.wingPitch = -0.15 - 0.32 * c;
          tg.wingSweep = 0.08;
        } else {
          tg.rootYOff = lerp(-0.10, -0.20, a);
          tg.rootPitch = lerp(-0.18, 0.28, a);
          tg.rootRoll = 0;
          tg.pelvisY = lerp(-0.08, -0.14, a);
          tg.pelvisRx = lerp(-0.08, 0.16, a);
          tg.pelvisRy = lerp(-0.10, 0.10, a);
          tg.pelvisRz = 0;
          tg.lHipRx = lerp(-0.29, -0.52, a);
          tg.lKneeRx = lerp(0.81, 0.88, a);
          tg.rHipRx = lerp(0.21, 0.38, a);
          tg.rKneeRx = lerp(0.68, 0.80, a);
          tg.spineRx = lerp(-0.34, 0.62, a);
          tg.spineRy = lerp(-0.24, 0.16, a);
          tg.spineRz = 0.03;
          tg.headRx = lerp(0.12, 0.30, a);
          tg.headRy = lerp(0.16, 0.0, a);
          tg.headRz = 0.03;
          tg.rShRx = lerp(-2.05, -0.24, a);
          tg.rShRy = lerp(0.37, 0.12, a);
          tg.rShRz = lerp(-0.38, -0.18, a);
          tg.rElbRx = lerp(-0.68, -0.16, a);
          tg.lShRx = lerp(-1.87, -0.20, a);
          tg.lShRy = lerp(-0.30, 0.18, a);
          tg.lShRz = lerp(0.08, 0.16, a);
          tg.lElbRx = lerp(-1.28, -0.22, a);
          tg.wepRx = lerp(2.25, 2.26, a);
          tg.wepRy = lerp(0.16, 0.06, a);
          tg.wepRz = lerp(0.12, 0.12, a);
          tg.wingFlare = lerp(0.57, 0.50, a);
          tg.wingPitch = lerp(-0.47, -0.20, a);
          tg.wingSweep = lerp(0.08, -0.15, a);
          if (sub === 'recovery') {
            blendTargetsToBase(rig, 1 - 0.78 * smoothstep(0, 1, lp));
            trail = false;
          } else {
            trail = (sub === 'strike' || sub === 'channel') && lp < 0.92;
          }
        }
      } else {
        // Hit 4: Spinning finisher
        const hd = sdir;
        if (sub === 'windup') {
          const c = Math.sin(lp * PI * 0.5) + Math.sin(time * 44 + seed) * 0.007 * lp;
          tg.rootYOff = -0.16 * c;
          tg.rootPitch = 0.05 * c;
          tg.rootRoll = -0.10 * hd * c;
          tg.pelvisY = -0.12 * c;
          tg.pelvisRx = 0.05 * c;
          tg.pelvisRy = 0.06 - 0.55 * hd * c;
          tg.pelvisRz = -0.08 * hd * c;
          tg.lHipRx = 0.05 - 0.42 * c;
          tg.lKneeRx = 0.26 + 0.72 * c;
          tg.rHipRx = 0.05 + 0.25 * c;
          tg.rKneeRx = 0.26 + 0.75 * c;
          tg.spineRx = 0.20 + 0.10 * c;
          tg.spineRy = 0.04 - 1.05 * hd * c;
          tg.spineRz = 0.03 - 0.16 * hd * c;
          tg.headRx = -0.10 + 0.04 * c;
          tg.headRy = 0.04 + 0.65 * hd * c;
          tg.headRz = 0.03;
          tg.rShRx = -0.46 - 0.46 * c;
          tg.rShRy = 0.12 + 0.44 * hd * c;
          tg.rShRz = -0.26 - 0.72 * hd * c;
          tg.rElbRx = -0.62 - 0.16 * c;
          tg.lShRx = -0.42 + 0.20 * c;
          tg.lShRy = -0.10 - 0.30 * hd * c;
          tg.lShRz = 0.30 + 0.55 * c;
          tg.lElbRx = -0.88 + 0.25 * c;
          tg.wepRx = 1.84 - 0.30 * c;
          tg.wepRy = 0.06 + 0.34 * hd * c;
          tg.wepRz = 0.16 + 0.22 * hd * c;
          tg.wingFlare = 0.15 + 0.55 * c;
          tg.wingPitch = -0.15 - 0.30 * c;
          tg.wingSweep = 0.08 + 0.35 * hd * c;
        } else {
          tg.rootYOff = lerp(-0.16, -0.06, a);
          tg.rootPitch = lerp(0.05, 0.12, a);
          tg.rootRoll = lerp(-0.10, 0.12, a) * hd;
          tg.pelvisY = lerp(-0.12, -0.06, a);
          tg.pelvisRx = lerp(0.05, 0.08, a);
          tg.pelvisRy = 0.06 + lerp(-0.55, 0.75, a) * hd;
          tg.pelvisRz = lerp(-0.08, 0.10, a) * hd;
          tg.lHipRx = lerp(-0.37, -0.26, a);
          tg.lKneeRx = lerp(0.98, 0.48, a);
          tg.rHipRx = lerp(0.30, -0.05, a);
          tg.rKneeRx = lerp(1.01, 0.42, a);
          tg.spineRx = lerp(0.30, 0.30, a);
          tg.spineRy = 0.04 + lerp(-1.05, 0.95, a) * hd;
          tg.spineRz = 0.03 + lerp(-0.16, 0.20, a) * hd;
          tg.headRx = lerp(-0.06, 0.06, a);
          tg.headRy = 0.04 + lerp(0.65, -0.45, a) * hd;
          tg.headRz = 0.03 + 0.05 * hd * a;
          tg.rShRx = lerp(-0.92, -0.72, a);
          tg.rShRy = 0.12 + lerp(0.44, -0.36, a) * hd;
          tg.rShRz = -0.26 + lerp(-0.72, 1.02, a) * hd;
          tg.rElbRx = lerp(-0.78, -0.26, a);
          tg.lShRx = lerp(-0.22, -0.35, a);
          tg.lShRy = -0.10 + lerp(-0.30, 0.35, a) * hd;
          tg.lShRz = lerp(0.85, 0.62, a);
          tg.lElbRx = lerp(-0.63, -0.60, a);
          tg.wepRx = lerp(1.54, 2.54, a);
          tg.wepRy = 0.06 + lerp(0.34, -0.42, a) * hd;
          tg.wepRz = 0.16 + lerp(0.22, 0.28, a) * hd;
          tg.wingFlare = lerp(0.70, 0.78, a);
          tg.wingPitch = lerp(-0.45, -0.36, a);
          tg.wingSweep = lerp(0.35, -0.45, a) * hd;
          if (sub === 'recovery') {
            blendTargetsToBase(rig, 1 - 0.78 * smoothstep(0, 1, lp));
            trail = false;
          } else {
            trail = sub === 'strike' && lp < 0.92;
          }
        }
      }
      return trail;
    }

    // 2. MAGMA FAULTLINES --------------------------------------------------
    if (move === 'magma_faultlines') {
      if (sub === 'windup') {
        const u = easeOutQuad(lp);
        tg.rootYOff = lerp(bs.rootYOff, 0.04, u);
        tg.rootPitch = lerp(bs.rootPitch, -0.12, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, 0.03, u);
        tg.pelvisRx = lerp(bs.pelvisRx, -0.06, u);
        tg.pelvisRy = lerp(bs.pelvisRy, -0.08, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.10, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 0.14, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.10, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 0.26, u);
        tg.spineRx = lerp(bs.spineRx, -0.24, u);
        tg.spineRy = lerp(bs.spineRy, -0.06, u);
        tg.spineRz = lerp(bs.spineRz, 0.03, u);
        tg.headRx = lerp(bs.headRx, -0.35, u);
        tg.headRy = lerp(bs.headRy, 0.04, u);
        tg.headRz = lerp(bs.headRz, 0.03, u);
        tg.rShRx = lerp(bs.rShRx, -2.15, u);
        tg.rShRy = lerp(bs.rShRy, 0.32, u);
        tg.rShRz = lerp(bs.rShRz, -0.32, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.62, u);
        tg.lShRx = lerp(bs.lShRx, -2.12, u);
        tg.lShRy = lerp(bs.lShRy, -0.28, u);
        tg.lShRz = lerp(bs.lShRz, 0.02, u);
        tg.lElbRx = lerp(bs.lElbRx, -1.23, u);
        tg.wepRx = lerp(bs.wepRx, 2.22, u);
        tg.wepRy = lerp(bs.wepRy, 0.12, u);
        tg.wepRz = lerp(bs.wepRz, 0.12, u);
        tg.wingFlare = lerp(bs.wingFlare, 0.53, u);
        tg.wingPitch = lerp(bs.wingPitch, -0.43, u);
        tg.wingSweep = lerp(bs.wingSweep, 0.0, u);
        return false;
      }
      // plunge the greatsword straight into the stone floor
      const a = sub === 'strike' ? easeOutCubic(lp) : 1;
      tg.rootYOff = lerp(0.04, -0.26, a);
      tg.rootPitch = lerp(-0.12, 0.34, a);
      tg.rootRoll = 0;
      tg.pelvisY = lerp(0.03, -0.20, a);
      tg.pelvisRx = lerp(-0.06, 0.18, a);
      tg.pelvisRy = lerp(-0.08, 0.06, a);
      tg.pelvisRz = 0;
      tg.lHipRx = lerp(-0.10, -0.62, a);
      tg.lKneeRx = lerp(0.14, 1.02, a);
      tg.rHipRx = lerp(0.10, 0.42, a);
      tg.rKneeRx = lerp(0.26, 0.96, a);
      tg.spineRx = lerp(-0.24, 0.74, a);
      tg.spineRy = lerp(-0.06, 0.08, a);
      tg.spineRz = 0.03;
      tg.headRx = lerp(-0.35, 0.34, a);
      tg.headRy = 0.04;
      tg.headRz = 0.03;
      tg.rShRx = lerp(-2.15, -0.32, a);
      tg.rShRy = lerp(0.32, 0.38, a);
      tg.rShRz = lerp(-0.32, 0.18, a);
      tg.rElbRx = lerp(-0.62, -0.12, a);
      tg.lShRx = lerp(-2.12, -0.32, a);
      tg.lShRy = lerp(-0.28, 0.32, a);
      tg.lShRz = lerp(0.02, -0.12, a);
      tg.lElbRx = lerp(-1.23, -0.16, a);
      tg.wepRx = lerp(2.22, 2.84, a);
      tg.wepRy = lerp(0.12, 0.06, a);
      tg.wepRz = lerp(0.12, 0.10, a);
      tg.wingFlare = lerp(0.53, 0.68, a);
      tg.wingPitch = lerp(-0.43, -0.50, a);
      tg.wingSweep = lerp(0.0, -0.12, a);
      if (sub === 'channel') {
        // blade locked in stone, volcanic tension vibrating through limbs
        tg.rootYOff += Math.sin(time * 26 + seed) * 0.006;
        tg.spineRz += Math.sin(time * 31 + seed * 2) * 0.012;
        tg.headRz += Math.sin(time * 27 + seed) * 0.010;
        tg.spineRx -= 0.06 * lp;
        tg.headRx -= 0.14 * lp + 0.02 * Math.sin(time * 5.1);
        tg.wingFlare += 0.16 * lp + 0.03 * Math.sin(time * 4.2);
        tg.wingPitch -= 0.12 * lp;
        trail = false;
      } else if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
        trail = false;
      } else {
        trail = lp > 0.02 && lp < 0.94;
      }
      return trail;
    }

    // 3. ABYSSAL METEORS ---------------------------------------------------
    if (move === 'abyssal_meteors') {
      const met = sub === 'recovery' ? 1 : lp;
      const pulse = Math.sin(time * 2.6 + seed);
      const tremble = Math.sin(time * 9.5 + seed) * 0.008;
      // greatsword planted/angled at side, left clawed hand raised skyward
      tg.rootYOff = 0.05 + 0.025 * Math.sin(time * 1.8 + seed) + tremble;
      tg.rootPitch = -0.10;
      tg.rootRoll = 0.02 * Math.sin(time * 0.9 + seed);
      tg.pelvisY = 0.03;
      tg.pelvisRx = -0.04;
      tg.pelvisRy = -0.06;
      tg.pelvisRz = 0.02;
      tg.lHipRx = -0.18;
      tg.lKneeRx = 0.34;
      tg.rHipRx = 0.16;
      tg.rKneeRx = 0.38;
      tg.spineRx = -0.24 - 0.03 * pulse;
      tg.spineRy = -0.10 + 0.04 * Math.sin(time * 0.8 + seed);
      tg.spineRz = 0.02 + tremble;
      tg.headRx = -0.46 - 0.03 * pulse;
      tg.headRy = 0.05;
      tg.headRz = 0.02;
      tg.rShRx = -0.22;
      tg.rShRy = 0.16;
      tg.rShRz = -0.24;
      tg.rElbRx = -0.30;
      tg.wepRx = 2.76;
      tg.wepRy = 0.10;
      tg.wepRz = 0.18;
      tg.lShRx = -2.55 + 0.05 * Math.sin(time * 7.2 + seed) * (0.5 + 0.5 * met);
      tg.lShRy = -0.12 + 0.05 * Math.sin(time * 5.1);
      tg.lShRz = 0.30 + 0.05 * Math.sin(time * 1.4 + seed);
      tg.lElbRx = -0.26 + 0.08 * Math.sin(time * 9.0 + seed);
      tg.wingFlare = 0.94 + 0.10 * met + 0.05 * pulse;
      tg.wingPitch = -0.58 - 0.04 * met;
      tg.wingSweep = 0.08 + 0.10 * Math.sin(time * 1.7 + seed);
      if (sub === 'windup') {
        blendTargetsToBase(rig, easeOutQuad(lp));
      } else if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.88 * smoothstep(0, 1, lp));
      }
      return false;
    }

    // 4. RADAHN COMET DIVE -------------------------------------------------
    if (move === 'radahn_comet_dive') {
      if (sub === 'windup') {
        // powerful crouched wing-flap launch coil
        const u = easeOutQuad(lp);
        tg.rootYOff = lerp(bs.rootYOff, -0.28, u);
        tg.rootPitch = lerp(bs.rootPitch, 0.14, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, -0.22, u);
        tg.pelvisRx = lerp(bs.pelvisRx, 0.12, u);
        tg.pelvisRy = lerp(bs.pelvisRy, 0, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.66, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 1.02, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.42, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 0.98, u);
        tg.spineRx = lerp(bs.spineRx, 0.42, u);
        tg.spineRy = lerp(bs.spineRy, 0, u);
        tg.spineRz = lerp(bs.spineRz, 0, u);
        tg.headRx = lerp(bs.headRx, -0.24, u);
        tg.headRy = lerp(bs.headRy, 0, u);
        tg.headRz = lerp(bs.headRz, 0, u);
        tg.rShRx = lerp(bs.rShRx, -0.18, u);
        tg.rShRy = lerp(bs.rShRy, 0.22, u);
        tg.rShRz = lerp(bs.rShRz, -0.30, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.58, u);
        tg.lShRx = lerp(bs.lShRx, -0.10, u);
        tg.lShRy = lerp(bs.lShRy, -0.15, u);
        tg.lShRz = lerp(bs.lShRz, 0.35, u);
        tg.lElbRx = lerp(bs.lElbRx, -0.70, u);
        tg.wepRx = lerp(bs.wepRx, 2.42, u);
        tg.wepRy = lerp(bs.wepRy, 0.12, u);
        tg.wepRz = lerp(bs.wepRz, 0.16, u);
        tg.wingFlare = lerp(bs.wingFlare, 0.72, u);
        tg.wingPitch = lerp(bs.wingPitch, -0.55, u);
        tg.wingSweep = lerp(bs.wingSweep, 0.18, u);
        return false;
      }
      if (sub === 'airborne' || sub === 'dash') {
        // soaring meteor dive: wings swept back, greatsword pointed downward
        const isDash = sub === 'dash' || sub === 'strike';
        const dive = isDash ? easeOutQuad(lp) : 0;
        const flap = isDash ? 0 : Math.sin(time * 16 + seed) * (lp < 0.35 ? 0.20 : 0.06);
        tg.rootYOff = 0.08;
        tg.rootPitch = 0.20 + 0.34 * dive;
        tg.rootRoll = Math.sin(time * 2.1 + seed) * 0.035 + 0.02 * Math.sin(time * 6.0) * dive;
        tg.pelvisY = 0.04;
        tg.pelvisRx = 0.10 + 0.10 * dive;
        tg.pelvisRy = 0.04;
        tg.pelvisRz = 0.03;
        tg.lHipRx = 0.55 + 0.10 * dive;
        tg.lKneeRx = 0.95 - 0.45 * dive;
        tg.rHipRx = 0.32 + 0.10 * dive;
        tg.rKneeRx = 0.76 - 0.36 * dive;
        tg.spineRx = 0.28 + 0.20 * dive + 0.03 * Math.sin(time * 7 + seed);
        tg.spineRy = 0.05;
        tg.spineRz = 0.04;
        tg.headRx = 0.16 + 0.16 * dive;
        tg.headRy = 0.04;
        tg.headRz = 0.03;
        tg.rShRx = -1.05 - 0.15 * dive;
        tg.rShRy = 0.10;
        tg.rShRz = -0.18;
        tg.rElbRx = -0.42 + 0.12 * dive;
        tg.lShRx = -1.26 - 0.12 * dive;
        tg.lShRy = -0.10;
        tg.lShRz = 0.20;
        tg.lElbRx = -0.60 + 0.12 * dive;
        tg.wepRx = 3.02 + 0.04 * dive;
        tg.wepRy = 0.05;
        tg.wepRz = 0.14;
        tg.wingFlare = -0.34 - 0.22 * dive + flap;
        tg.wingPitch = 0.42 + 0.22 * dive - flap * 0.6;
        tg.wingSweep = -0.28 - 0.12 * dive;
        return isDash && lp > 0.1 && lp < 0.94;
      }
      // strike / recovery: crushing hero-landing crouch + shockwave
      tg.rootYOff = -0.30;
      tg.rootPitch = 0.30;
      tg.rootRoll = 0.02;
      tg.pelvisY = -0.24;
      tg.pelvisRx = 0.18;
      tg.pelvisRy = 0.05;
      tg.pelvisRz = 0.02;
      tg.lHipRx = -0.70;
      tg.lKneeRx = 1.15;
      tg.rHipRx = 0.45;
      tg.rKneeRx = 1.10;
      tg.spineRx = 0.58;
      tg.spineRy = 0.08;
      tg.spineRz = 0.03;
      tg.headRx = 0.26;
      tg.headRy = 0.04;
      tg.headRz = 0.03;
      tg.rShRx = -0.42;
      tg.rShRy = 0.12;
      tg.rShRz = -0.14;
      tg.rElbRx = -0.22;
      tg.lShRx = -0.15;
      tg.lShRy = -0.10;
      tg.lShRz = 0.72;
      tg.lElbRx = -0.55;
      tg.wepRx = 2.66;
      tg.wepRy = 0.06;
      tg.wepRz = 0.14;
      tg.wingFlare = 0.86;
      tg.wingPitch = -0.42;
      tg.wingSweep = -0.18;
      if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
        return false;
      }
      return lp < 0.5;
    }

    // 5. CINDER BREATH SWEEP -----------------------------------------------
    if (move === 'cinder_breath_sweep') {
      if (sub === 'windup') {
        const u = easeOutQuad(lp);
        tg.rootYOff = lerp(bs.rootYOff, 0.07, u);
        tg.rootPitch = lerp(bs.rootPitch, -0.14, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, 0.05, u);
        tg.pelvisRx = lerp(bs.pelvisRx, -0.08, u);
        tg.pelvisRy = lerp(bs.pelvisRy, 0, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.20, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 0.56, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.27, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 0.54, u);
        tg.spineRx = lerp(bs.spineRx, -0.20, u);
        tg.spineRy = lerp(bs.spineRy, 0.03, u);
        tg.spineRz = lerp(bs.spineRz, 0, u);
        tg.headRx = lerp(bs.headRx, -0.30, u);
        tg.headRy = lerp(bs.headRy, 0, u);
        tg.headRz = lerp(bs.headRz, 0, u);
        tg.rShRx = lerp(bs.rShRx, -0.76, u);
        tg.rShRy = lerp(bs.rShRy, 0.12, u);
        tg.rShRz = lerp(bs.rShRz, -0.92, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.52, u);
        tg.lShRx = lerp(bs.lShRx, -0.62, u);
        tg.lShRy = lerp(bs.lShRy, -0.10, u);
        tg.lShRz = lerp(bs.lShRz, 1.05, u);
        tg.lElbRx = lerp(bs.lElbRx, -0.60, u);
        tg.wepRx = lerp(bs.wepRx, 2.12, u);
        tg.wepRy = lerp(bs.wepRy, 0.08, u);
        tg.wepRz = lerp(bs.wepRz, 0.18, u);
        tg.wingFlare = lerp(bs.wingFlare, 1.00, u);
        tg.wingPitch = lerp(bs.wingPitch, -0.57, u);
        tg.wingSweep = lerp(bs.wingSweep, 0.14, u);
        return false;
      }
      const c = sub === 'recovery' ? 1 : lp;
      const sweep = Math.sin(c * TAU);
      const roar = Math.sin(c * PI * 4) * 0.5 + 0.5;
      tg.rootYOff = 0.07 + 0.02 * Math.sin(time * 2.4 + seed);
      tg.rootPitch = -0.14 + 0.03 * Math.sin(time * 1.9 + seed);
      tg.rootRoll = 0.06 * sweep;
      tg.pelvisY = 0.05;
      tg.pelvisRx = -0.08;
      tg.pelvisRy = 0.16 * sweep;
      tg.pelvisRz = 0.04 * sweep;
      tg.lHipRx = -0.20;
      tg.lKneeRx = 0.56;
      tg.rHipRx = 0.27;
      tg.rKneeRx = 0.54;
      tg.spineRx = -0.20 + 0.05 * Math.sin(time * 7.0) + 0.03 * roar;
      tg.spineRy = 0.30 * sweep + 0.03;
      tg.spineRz = 0.10 * sweep;
      tg.headRx = -0.30 - 0.12 * roar + 0.04 * Math.sin(time * 11);
      tg.headRy = 0.36 * sweep;
      tg.headRz = 0.09 * sweep;
      tg.rShRx = -0.76 + 0.06 * Math.sin(time * 5.2 + seed);
      tg.rShRy = 0.12;
      tg.rShRz = -0.92 - 0.12 * sweep;
      tg.rElbRx = -0.52 + 0.06 * Math.sin(time * 4.7);
      tg.lShRx = -0.62 + 0.05 * Math.sin(time * 5.2 + seed + 0.8);
      tg.lShRy = -0.10;
      tg.lShRz = 1.05 - 0.10 * sweep;
      tg.lElbRx = -0.60 + 0.06 * Math.sin(time * 4.7 + 1);
      tg.wepRx = 2.12 + 0.06 * Math.sin(time * 4.4);
      tg.wepRy = 0.08;
      tg.wepRz = 0.18 + 0.10 * sweep;
      tg.wingFlare = 1.00 + 0.07 * Math.sin(time * 5.1) + 0.04 * roar;
      tg.wingPitch = -0.57 + 0.05 * Math.sin(time * 4.2 + 1);
      tg.wingSweep = 0.14 + 0.18 * sweep;
      if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.88 * smoothstep(0, 1, lp));
      }
      return false;
    }

    // 6. INFERNAL CHARGE ---------------------------------------------------
    if (move === 'infernal_charge') {
      if (sub === 'windup') {
        const u = easeOutQuad(lp);
        tg.rootYOff = lerp(bs.rootYOff, -0.20, u);
        tg.rootPitch = lerp(bs.rootPitch, 0.26, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, -0.14, u);
        tg.pelvisRx = lerp(bs.pelvisRx, 0.16, u);
        tg.pelvisRy = lerp(bs.pelvisRy, 0, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.52, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 1.04, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.44, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 0.88, u);
        tg.spineRx = lerp(bs.spineRx, 0.52, u);
        tg.spineRy = lerp(bs.spineRy, 0, u);
        tg.spineRz = lerp(bs.spineRz, 0, u);
        tg.headRx = lerp(bs.headRx, -0.48, u);
        tg.headRy = lerp(bs.headRy, 0, u);
        tg.headRz = lerp(bs.headRz, 0, u);
        tg.rShRx = lerp(bs.rShRx, -0.10, u);
        tg.rShRy = lerp(bs.rShRy, 0.30, u);
        tg.rShRz = lerp(bs.rShRz, -0.36, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.24, u);
        tg.lShRx = lerp(bs.lShRx, -1.10, u);
        tg.lShRy = lerp(bs.lShRy, -0.10, u);
        tg.lShRz = lerp(bs.lShRz, 0.52, u);
        tg.lElbRx = lerp(bs.lElbRx, -0.64, u);
        tg.wepRx = lerp(bs.wepRx, 2.46, u);
        tg.wepRy = lerp(bs.wepRy, 0.16, u);
        tg.wepRz = lerp(bs.wepRz, 0.20, u);
        tg.wingFlare = lerp(bs.wingFlare, -0.30, u);
        tg.wingPitch = lerp(bs.wingPitch, 0.40, u);
        tg.wingSweep = lerp(bs.wingSweep, -0.24, u);
        return false;
      }
      // full sprint charge: low predatory lean, wings tucked streamlined,
      // greatsword dragged low then snapping upward
      const lpu = sub === 'recovery' ? 1 : lp;
      const sprint = time * 24 + seed;
      const ss = Math.sin(sprint);
      const sc = Math.cos(sprint);
      const lift = smoothstep(0.22, 0.85, lpu);
      tg.rootYOff = -0.16 + Math.abs(ss) * 0.06;
      tg.rootPitch = 0.34;
      tg.rootRoll = ss * 0.045;
      tg.pelvisY = -0.12;
      tg.pelvisRx = 0.12;
      tg.pelvisRy = ss * 0.16;
      tg.pelvisRz = sc * 0.04;
      tg.lHipRx = -ss * 0.85 - 0.15;
      tg.lKneeRx = 0.42 + Math.max(0, sc) * 1.10;
      tg.rHipRx = ss * 0.85 - 0.15;
      tg.rKneeRx = 0.42 + Math.max(0, -sc) * 1.10;
      tg.spineRx = 0.48 + 0.03 * Math.sin(time * 13);
      tg.spineRy = -ss * 0.18;
      tg.spineRz = 0.04;
      tg.headRx = -0.42 + 0.03 * Math.sin(time * 11);
      tg.headRy = 0.04;
      tg.headRz = 0.03;
      tg.rShRx = lerp(0.02, -0.78, lift);
      tg.rShRy = 0.26;
      tg.rShRz = -0.34;
      tg.rElbRx = lerp(-0.14, -0.44, lift);
      tg.lShRx = -0.95 + 0.20 * lift;
      tg.lShRy = -0.10;
      tg.lShRz = 0.48;
      tg.lElbRx = -0.55;
      tg.wepRx = lerp(2.34, 2.32, lift);
      tg.wepRy = 0.16;
      tg.wepRz = 0.20;
      tg.wingFlare = -0.42;
      tg.wingPitch = 0.48;
      tg.wingSweep = -0.30 + 0.18 * lift;
      if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.85 * smoothstep(0, 1, lp));
        return false;
      }
      return lp > 0.15;
    }

    // 7. CATACLYSM BEAMS ---------------------------------------------------
    if (move === 'cataclysm_beams') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const sweep = Math.sin(c * TAU);
      tg.rootYOff = 0.15 + 0.035 * Math.sin(time * 2.7 + seed);
      tg.rootPitch = -0.06;
      tg.rootRoll = 0.04 * sweep + 0.015 * Math.sin(time * 1.6);
      tg.pelvisY = 0.05 + 0.015 * Math.sin(time * 2.7 + seed + 0.8);
      tg.pelvisRx = -0.04;
      tg.pelvisRy = 0.12 * sweep;
      tg.pelvisRz = 0.03 * sweep;
      tg.lHipRx = -0.22 + 0.04 * Math.sin(time * 2.2);
      tg.lKneeRx = 0.54 + 0.05 * Math.sin(time * 2.2 + 0.7);
      tg.rHipRx = 0.18 + 0.04 * Math.sin(time * 2.2 + 0.5);
      tg.rKneeRx = 0.50 + 0.05 * Math.sin(time * 2.2 + 1.2);
      tg.spineRx = -0.17 + 0.04 * Math.sin(time * 5.2 + seed);
      tg.spineRy = 0.40 * sweep;
      tg.spineRz = 0.06 * Math.sin(time * 1.3 + seed) + 0.04 * sweep;
      tg.headRx = -0.32 + 0.03 * Math.sin(time * 3.4);
      tg.headRy = -0.26 * sweep;
      tg.headRz = 0.05 * sweep;
      tg.rShRx = -1.02 + 0.05 * Math.sin(time * 3.1 + seed);
      tg.rShRy = 0.12;
      tg.rShRz = -1.20 + 0.04 * Math.sin(time * 2.5 + 1);
      tg.rElbRx = -0.22 + 0.04 * Math.sin(time * 5.0);
      tg.lShRx = -0.92 + 0.05 * Math.sin(time * 3.1 + seed + 0.6);
      tg.lShRy = -0.10;
      tg.lShRz = 1.35 + 0.04 * Math.sin(time * 2.5);
      tg.lElbRx = -0.20 + 0.04 * Math.sin(time * 5.0 + 1);
      tg.wepRx = 1.98 + 0.04 * Math.sin(time * 4.6);
      tg.wepRy = 0.08;
      tg.wepRz = 0.22;
      tg.wingFlare = 1.17 + 0.06 * Math.sin(time * 5.4 + seed);
      tg.wingPitch = -0.67 + 0.05 * Math.sin(time * 4.6);
      tg.wingSweep = 0.10 + 0.08 * Math.sin(time * 3.4 + seed);
      if (sub === 'windup') {
        blendTargetsToBase(rig, easeOutQuad(lp));
      } else if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
      }
      return false;
    }

    return false;
  }

  // --------------------------------------------------------------------------
  // MALAKOR — move telemetry resolver
  // --------------------------------------------------------------------------
  function resolveMalakorMove(e) {
    const move = typeof e.bossMove === 'string' ? e.bossMove : '';
    const explicit = isNum(e.bossMovePhase);
    let phase = clamp(finiteNum(e.bossMovePhase, 0), 0, 1);
    let sub = typeof e.bossMoveSubphase === 'string' ? e.bossMoveSubphase : '';
    let hit = 0;
    const dir = finiteNum(e.bossSwingDir, 1) < 0 ? -1 : 1;
    let local = 0;
    const md = (e.bossMoveData && typeof e.bossMoveData === 'object') ? e.bossMoveData : null;
    const stage = finiteNum(e.bossMoveStage, 0) | 0;
    const t = Math.max(0, finiteNum(e.bossMoveTimer, 0));

    if (move === 'eclipse_lances') {
      if (!explicit) {
        if (t < 0.35) {
          sub = 'windup'; local = clamp(t / 0.35, 0, 1); phase = local * 0.12;
        } else if (t < 2.70) {
          sub = 'channel'; local = clamp((t - 0.35) / 2.35, 0, 1); phase = 0.12 + local * 0.76;
        } else {
          sub = 'recovery'; local = clamp((t - 2.70) / 0.55, 0, 1); phase = 0.88 + local * 0.12;
        }
      } else {
        if (!sub) sub = phase < 0.12 ? 'windup' : (phase < 0.88 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.12;
        else if (sub === 'channel') local = (phase - 0.12) / 0.76;
        else local = (phase - 0.88) / 0.12;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'phantom_blink_cleave') {
      if (!explicit) {
        if (stage === 0) {
          sub = 'windup'; local = 0; phase = 0.02;
        } else if (stage === 1) {
          sub = 'windup'; local = clamp(t / 0.55, 0, 1); phase = local * 0.62;
        } else if (t < 0.16) {
          sub = 'strike'; local = clamp(t / 0.16, 0, 1); phase = 0.62 + local * 0.20;
        } else {
          sub = 'recovery'; local = clamp((t - 0.16) / 0.32, 0, 1); phase = 0.82 + local * 0.18;
        }
      } else {
        if (!sub) sub = phase < 0.62 ? 'windup' : (phase < 0.82 ? 'strike' : 'recovery');
        if (sub === 'windup') local = phase / 0.62;
        else if (sub === 'strike') local = (phase - 0.62) / 0.20;
        else local = (phase - 0.82) / 0.18;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'sacred_orbitals') {
      if (!explicit) {
        if (t < 0.35) {
          sub = 'windup'; local = clamp(t / 0.35, 0, 1); phase = local * 0.10;
        } else if (t < 2.45) {
          sub = 'channel'; local = clamp((t - 0.35) / 2.10, 0, 1); phase = 0.10 + local * 0.78;
        } else {
          sub = 'recovery'; local = clamp((t - 2.45) / 0.35, 0, 1); phase = 0.88 + local * 0.12;
        }
      } else {
        if (!sub) sub = phase < 0.10 ? 'windup' : (phase < 0.88 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.10;
        else if (sub === 'channel') local = (phase - 0.10) / 0.78;
        else local = (phase - 0.88) / 0.12;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'waterfowl_flurry') {
      const mdSub = md && typeof md.sub === 'string' ? md.sub : '';
      let dashIdx = 0;
      if (md && mdSub) {
        dashIdx = clamp(Math.floor(finiteNum(md.dashIdx, 0)), 0, 2);
        const subT = Math.max(0, finiteNum(md.subT, 0));
        const teleDur = dashIdx === 0 ? 0.42 : (dashIdx === 1 ? 0.30 : 0.34);
        if (mdSub === 'telegraph') {
          sub = 'windup';
          local = clamp(subT / teleDur, 0, 1);
          phase = dashIdx * 0.28 + local * 0.14;
        } else if (mdSub === 'dash') {
          sub = 'dash';
          local = clamp(subT / 0.23, 0, 1);
          phase = dashIdx * 0.28 + 0.14 + local * 0.14;
        } else {
          sub = 'recovery';
          local = clamp(subT / 0.70, 0, 1);
          phase = 0.84 + local * 0.16;
        }
      } else if (!explicit) {
        sub = 'windup'; local = 0; dashIdx = 0;
      } else {
        if (phase >= 0.84) {
          sub = 'recovery'; local = (phase - 0.84) / 0.16; dashIdx = 2;
        } else {
          dashIdx = clamp(Math.floor(phase / 0.28), 0, 2);
          const inCycle = phase - dashIdx * 0.28;
          if (sub === 'windup' || sub === 'strike' || sub === 'dash' || !sub) {
            if (inCycle < 0.14) {
              sub = 'windup';
              local = inCycle / 0.14;
            } else {
              sub = sub === 'strike' ? 'strike' : 'dash';
              local = (inCycle - 0.14) / 0.14;
            }
          } else if (sub === 'recovery') {
            local = 1;
          } else {
            local = inCycle / 0.28;
          }
        }
        local = clamp(local, 0, 1);
      }
      hit = dashIdx;
    } else if (move === 'eclipse_beam') {
      if (!explicit) {
        if (stage === 0) {
          sub = 'windup'; local = 0; phase = 0;
        } else if (stage === 1) {
          sub = 'windup'; local = clamp(t / 0.70, 0, 1); phase = local * 0.18;
        } else if (stage === 2) {
          const split = 2.4 * 0.86;
          if (t < split) {
            sub = 'channel'; local = clamp(t / split, 0, 1); phase = 0.18 + local * 0.72;
          } else {
            sub = 'recovery'; local = clamp((t - split) / (2.4 - split), 0, 1); phase = 0.90 + local * 0.10;
          }
        } else {
          sub = 'recovery'; local = clamp(t / 0.60, 0, 1); phase = 0.90 + local * 0.10;
        }
      } else {
        if (!sub) sub = phase < 0.18 ? 'windup' : (phase < 0.90 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.18;
        else if (sub === 'channel') local = (phase - 0.18) / 0.72;
        else local = (phase - 0.90) / 0.10;
        local = clamp(local, 0, 1);
      }
    } else {
      if (!sub) sub = phase < 0.25 ? 'windup' : (phase < 0.55 ? 'strike' : (phase < 0.85 ? 'channel' : 'recovery'));
      local = clamp(phase, 0, 1);
    }

    MS.move = move;
    MS.phase = clamp(phase, 0, 1);
    MS.sub = sub;
    MS.hit = hit;
    MS.dir = dir;
    MS.local = clamp(local, 0, 1);
    MS.explicit = explicit;
    return move;
  }

  // --------------------------------------------------------------------------
  // MALAKOR, HERETIC OF THE ECLIPSE — base levitating ecclesiastic stance
  // --------------------------------------------------------------------------
  function setMalakorBase(rig, e, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const br = Math.sin(time * 1.35 + seed);
    const hov = Math.max(0, air);

    tg.rootYOff = 0.015 * br;
    tg.rootPitch = 0.02 + 0.03 * br + 0.02 * mv;
    tg.rootRoll = Math.sin(time * 0.7 + seed) * 0.012 - sw * 0.02 * mv;
    tg.pelvisY = 0.02 * br;
    tg.pelvisRx = 0.02;
    tg.pelvisRy = sw * 0.06 * mv;
    tg.pelvisRz = 0.02 * Math.sin(time * 0.6 + seed);
    tg.lHipRx = 0.02 - sw * 0.24 * mv;
    tg.lKneeRx = 0.10 + Math.max(0, cw) * 0.34 * mv;
    tg.rHipRx = 0.02 + sw * 0.24 * mv;
    tg.rKneeRx = 0.10 + Math.max(0, -cw) * 0.34 * mv;
    tg.spineRx = 0.07 + 0.03 * br - 0.02 * mv;
    tg.spineRy = -sw * 0.10 * mv + 0.03 * Math.sin(time * 0.55 + seed);
    tg.spineRz = 0.035 * Math.sin(time * 0.75 + seed * 2);
    tg.headRx = -0.05 - 0.03 * br;
    tg.headRy = 0.06 * Math.sin(time * 0.8 + seed) - sw * 0.03 * mv;
    tg.headRz = 0.025 * Math.sin(time * 0.65 + seed);
    // Right arm: tall Eclipse Crozier held upright (totalPitch ≈ +0.12)
    tg.rShRx = -0.42 + 0.03 * br;
    tg.rShRy = 0.08;
    tg.rShRz = -0.18;
    tg.rElbRx = -0.56 + 0.04 * br;
    tg.wepRx = 1.10 - 0.05 * br;
    tg.wepRy = 0.05;
    tg.wepRz = 0.10;
    // Left arm: ceremonial censer cradled forward, gently swaying
    // (censerSwing is a pure gravity pendulum sway offset around 0; renderer cancels forearm pitch)
    tg.lShRx = -0.72 + 0.10 * Math.sin(time * 1.2 + seed) + 0.04 * br;
    tg.lShRy = -0.05;
    tg.lShRz = 0.28 + 0.05 * Math.sin(time * 0.9 + seed);
    tg.lElbRx = -0.78 + 0.08 * Math.sin(time * 1.2 + seed - 0.4);
    tg.censerSwing = 0.24 * Math.sin(time * 1.35 + seed) + 0.12 * Math.sin(time * 2.2 + seed * 2) + sw * 0.18 * mv;
    tg.hoverY = hov + 0.04 + 0.03 * Math.sin(time * 1.25 + seed);
    tg.haloSpeed = 1.0 + 0.18 * Math.sin(time * 0.9 + seed);
    tg.capeSway = 0.16 * Math.sin(time * 1.1 + seed) + 0.10 * Math.sin(time * 1.7 + seed * 2) + 0.16 * mv;
  }

  // --------------------------------------------------------------------------
  // MALAKOR — stagger: heavy ecclesiastical collapse onto knees, crozier dips,
  // halo slows to a dying glow.
  // --------------------------------------------------------------------------
  function applyMalakorStagger(rig, e, time, seed, st) {
    const tg = rig.targets;
    const bs = rig.base;
    const k = smoothstep(0, 0.16, st) * (1 - smoothstep(0.80, 1.0, st));
    if (k <= 0.0001) return;
    const kk = clamp(k, 0, 1);
    const sway = Math.sin(time * 2.2 + seed) * 0.04;

    tg.rootYOff = lerp(bs.rootYOff, -0.28, kk);
    tg.rootPitch = lerp(bs.rootPitch, 0.15, kk);
    tg.rootRoll = lerp(bs.rootRoll, sway * 0.6, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.30, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.08, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, 0.05, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.04, kk);
    tg.lHipRx = lerp(bs.lHipRx, -0.95, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.45, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.24, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.75, kk);
    tg.spineRx = lerp(bs.spineRx, 0.34 + 0.03 * Math.sin(time * 2.9), kk);
    tg.spineRy = lerp(bs.spineRy, -0.05, kk);
    tg.spineRz = lerp(bs.spineRz, sway, kk);
    tg.headRx = lerp(bs.headRx, 0.32 + 0.03 * Math.sin(time * 3.1), kk);
    tg.headRy = lerp(bs.headRy, -0.06, kk);
    tg.headRz = lerp(bs.headRz, sway, kk);
    tg.rShRx = lerp(bs.rShRx, -0.25 + sway * 0.4, kk);
    tg.rShRy = lerp(bs.rShRy, 0.05, kk);
    tg.rShRz = lerp(bs.rShRz, -0.15, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.28, kk);
    tg.wepRx = lerp(bs.wepRx, 1.45 + sway * 0.4, kk);
    tg.wepRy = lerp(bs.wepRy, 0.05, kk);
    tg.wepRz = lerp(bs.wepRz, 0.14, kk);
    tg.lShRx = lerp(bs.lShRx, -0.90 + sway * 0.3, kk);
    tg.lShRy = lerp(bs.lShRy, 0.15, kk);
    tg.lShRz = lerp(bs.lShRz, 0.18, kk);
    tg.lElbRx = lerp(bs.lElbRx, -1.25, kk);
    tg.censerSwing = lerp(bs.censerSwing, 0.10 * Math.sin(time * 3.4 + seed) * (1 - 0.5 * kk), kk);
    tg.hoverY = lerp(bs.hoverY, 0, kk);
    tg.haloSpeed = Math.max(0.05, lerp(bs.haloSpeed, 0.10 + 0.06 * Math.sin(time * 2.2 + seed), kk));
    tg.capeSway = lerp(bs.capeSway, 0.05 * Math.sin(time * 1.6 + seed), kk);
  }

  // --------------------------------------------------------------------------
  // MALAKOR — multi-stage boss death: crumple to knees, crozier slips, halo dies
  // --------------------------------------------------------------------------
  function applyMalakorDeath(rig, e, time, seed, d) {
    const tg = rig.targets;
    const bs = rig.base;
    const recoil = smoothstep(0, 0.14, d) * (1 - smoothstep(0.18, 0.42, d));
    const kneelD = smoothstep(0.14, 0.58, d);
    const slumpD = smoothstep(0.52, 1.0, d);
    const kk = clamp(kneelD, 0, 1);
    const wob = Math.sin(time * 2.0 + seed) * 0.012 * (1 - slumpD);

    tg.rootYOff = lerp(bs.rootYOff, -0.56 - 0.06 * slumpD, kk) - 0.05 * recoil;
    tg.rootPitch = lerp(bs.rootPitch, 0.20 + 0.12 * slumpD, kk) - 0.14 * recoil;
    tg.rootRoll = lerp(bs.rootRoll, 0.08 * slumpD + wob * 0.5, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.44 - 0.08 * slumpD, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.12, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, -0.05 * slumpD, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.06 * slumpD, kk);
    tg.lHipRx = lerp(bs.lHipRx, -1.10, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.58 - 0.12 * slumpD, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.30 + 0.10 * slumpD, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.90 - 0.10 * slumpD, kk);
    tg.spineRx = lerp(bs.spineRx, 0.52 + 0.16 * slumpD, kk) - 0.18 * recoil;
    tg.spineRy = lerp(bs.spineRy, 0.07 * slumpD, kk);
    tg.spineRz = lerp(bs.spineRz, 0.09 * slumpD + wob, kk);
    tg.headRx = lerp(bs.headRx, 0.46 + 0.14 * slumpD, kk) - 0.26 * recoil;
    tg.headRy = lerp(bs.headRy, -0.05 * slumpD, kk);
    tg.headRz = lerp(bs.headRz, 0.08 * slumpD, kk);
    // Crozier dips forward, slipping from failing fingers
    tg.rShRx = lerp(bs.rShRx, -0.22 - 0.10 * slumpD, kk) - 0.10 * recoil;
    tg.rShRy = lerp(bs.rShRy, 0.06, kk);
    tg.rShRz = lerp(bs.rShRz, -0.12, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.22 - 0.05 * slumpD, kk);
    tg.wepRx = lerp(bs.wepRx, 1.60 + 0.45 * slumpD, kk) - 0.15 * recoil;
    tg.wepRy = lerp(bs.wepRy, 0.08, kk);
    tg.wepRz = lerp(bs.wepRz, 0.18 + 0.04 * slumpD, kk);
    tg.lShRx = lerp(bs.lShRx, -0.55 - 0.22 * slumpD, kk);
    tg.lShRy = lerp(bs.lShRy, 0.12, kk);
    tg.lShRz = lerp(bs.lShRz, 0.16 + 0.16 * slumpD, kk);
    tg.lElbRx = lerp(bs.lElbRx, -1.00 + 0.20 * slumpD, kk);
    tg.censerSwing = lerp(bs.censerSwing, 0.35 * Math.sin(time * (6.5 - 4.5 * slumpD) + seed) * (1 - 0.82 * slumpD), kk);
    tg.hoverY = lerp(bs.hoverY, 0, kk);
    tg.haloSpeed = Math.max(0.05, 1.05 * (1 - 0.92 * kk) + 0.18 * Math.sin(time * 6.0 * (1 - 0.6 * slumpD) + seed) * (1 - 0.8 * slumpD));
    tg.capeSway = lerp(bs.capeSway, 0.04 * Math.sin(time * 1.4 + seed) * (1 - slumpD), kk);
  }

  // --------------------------------------------------------------------------
  // MALAKOR — phase transition: kneel gather -> eclipse ascension, halo blazing,
  // arms thrown wide, censer & cape whirling.
  // --------------------------------------------------------------------------
  function applyMalakorPhaseTransition(rig, e, time, seed, pt) {
    const tg = rig.targets;
    const bs = rig.base;
    const k = smoothstep(0, 0.18, pt) * (1 - smoothstep(0.36, 0.52, pt));
    const r = smoothstep(0.34, 0.56, pt) * (1 - smoothstep(0.84, 1.0, pt));
    const air = Math.max(0, finiteNum(e.airborneHeight, 0));
    const arc = air > 0.001 ? air : Math.sin(clamp((pt - 0.08) / 0.84, 0, 1) * PI) * 1.6;
    const shake = Math.sin(time * 36 + seed) * 0.012 * r;

    if (k > 0.0001) {
      const kk = clamp(k, 0, 1);
      tg.rootYOff = lerp(bs.rootYOff, -0.30, kk);
      tg.rootPitch = lerp(bs.rootPitch, 0.16, kk);
      tg.rootRoll = lerp(bs.rootRoll, 0, kk);
      tg.pelvisY = lerp(bs.pelvisY, -0.28, kk);
      tg.pelvisRx = lerp(bs.pelvisRx, 0.10, kk);
      tg.pelvisRy = lerp(bs.pelvisRy, 0, kk);
      tg.pelvisRz = lerp(bs.pelvisRz, 0, kk);
      tg.lHipRx = lerp(bs.lHipRx, -0.95, kk);
      tg.lKneeRx = lerp(bs.lKneeRx, 1.45, kk);
      tg.rHipRx = lerp(bs.rHipRx, 0.24, kk);
      tg.rKneeRx = lerp(bs.rKneeRx, 1.75, kk);
      tg.spineRx = lerp(bs.spineRx, 0.40, kk);
      tg.spineRy = lerp(bs.spineRy, 0, kk);
      tg.spineRz = lerp(bs.spineRz, 0, kk);
      tg.headRx = lerp(bs.headRx, 0.34, kk);
      tg.headRy = lerp(bs.headRy, 0, kk);
      tg.headRz = lerp(bs.headRz, 0, kk);
      tg.rShRx = lerp(bs.rShRx, -0.25, kk);
      tg.rShRz = lerp(bs.rShRz, -0.15, kk);
      tg.rElbRx = lerp(bs.rElbRx, -0.30, kk);
      tg.wepRx = lerp(bs.wepRx, 1.40, kk);
      tg.wepRz = lerp(bs.wepRz, 0.14, kk);
      tg.lShRx = lerp(bs.lShRx, -0.85, kk);
      tg.lShRz = lerp(bs.lShRz, 0.18, kk);
      tg.lElbRx = lerp(bs.lElbRx, -1.20, kk);
      tg.censerSwing = lerp(bs.censerSwing, 0.10 * Math.sin(time * 3.0), kk);
      tg.hoverY = lerp(bs.hoverY, 0, kk);
      tg.haloSpeed = lerp(bs.haloSpeed, 0.6, kk);
      tg.capeSway = lerp(bs.capeSway, 0.05 * Math.sin(time * 1.5), kk);
    }
    if (r > 0.0001) {
      const rr = clamp(r, 0, 1);
      const bloomPulse = Math.sin(clamp((pt - 0.34) / 0.5, 0, 1) * PI);
      tg.rootYOff = lerp(tg.rootYOff, 0.12 + 0.04 * Math.sin(time * 3.0 + seed), rr);
      tg.rootPitch = lerp(tg.rootPitch, -0.10, rr);
      tg.rootRoll = lerp(tg.rootRoll, shake, rr);
      tg.pelvisY = lerp(tg.pelvisY, 0.04, rr);
      tg.pelvisRx = lerp(tg.pelvisRx, -0.04, rr);
      tg.pelvisRy = lerp(tg.pelvisRy, 0, rr);
      tg.pelvisRz = lerp(tg.pelvisRz, 0, rr);
      tg.lHipRx = lerp(tg.lHipRx, -0.12, rr);
      tg.lKneeRx = lerp(tg.lKneeRx, 0.24, rr);
      tg.rHipRx = lerp(tg.rHipRx, 0.10, rr);
      tg.rKneeRx = lerp(tg.rKneeRx, 0.22, rr);
      tg.spineRx = lerp(tg.spineRx, -0.24, rr);
      tg.spineRy = lerp(tg.spineRy, 0, rr);
      tg.spineRz = lerp(tg.spineRz, shake, rr);
      tg.headRx = lerp(tg.headRx, -0.40, rr);
      tg.headRy = lerp(tg.headRy, 0, rr);
      tg.headRz = lerp(tg.headRz, shake * 1.5, rr);
      tg.rShRx = lerp(tg.rShRx, -1.20, rr);
      tg.rShRy = lerp(tg.rShRy, 0.15, rr);
      tg.rShRz = lerp(tg.rShRz, -1.15, rr);
      tg.rElbRx = lerp(tg.rElbRx, -0.28, rr);
      tg.wepRx = lerp(tg.wepRx, 1.58, rr);
      tg.wepRy = lerp(tg.wepRy, 0.08, rr);
      tg.wepRz = lerp(tg.wepRz, 0.16, rr);
      tg.lShRx = lerp(tg.lShRx, -1.10, rr);
      tg.lShRy = lerp(tg.lShRy, -0.15, rr);
      tg.lShRz = lerp(tg.lShRz, 1.25, rr);
      tg.lElbRx = lerp(tg.lElbRx, -0.24, rr);
      tg.censerSwing = lerp(tg.censerSwing, 0.75 * Math.sin(time * 7.5 + seed) * (0.4 + 0.6 * bloomPulse) + 0.20 * Math.sin(time * 2.0), rr);
      tg.hoverY = lerp(tg.hoverY, arc + 0.10 + 0.05 * Math.sin(time * 2.1 + seed), rr);
      tg.haloSpeed = lerp(tg.haloSpeed, 3.4 + 2.0 * rr + 0.6 * Math.sin(time * 9.0), rr);
      tg.capeSway = lerp(tg.capeSway, 0.45 * Math.sin(time * 3.2 + seed) * rr + 0.15 * Math.sin(time * 1.5), rr);
    }
  }

  // --------------------------------------------------------------------------
  // MALAKOR — all 5 signature moves (17-move boss set part 2)
  // --------------------------------------------------------------------------
  function applyMalakorMove(rig, e, move, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const bs = rig.base;
    const sub = MS.sub;
    const hit = MS.hit;
    const sdir = MS.dir;
    const lp = MS.local;
    const hov = Math.max(0, air);
    let trail = false;

    // 1. ECLIPSE LANCES ----------------------------------------------------
    if (move === 'eclipse_lances') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const pulse = Math.sin(time * 3.4 + seed);
      tg.rootYOff = 0.06 + 0.03 * Math.sin(time * 1.8 + seed);
      tg.rootPitch = -0.05;
      tg.rootRoll = 0.02 * Math.sin(time * 1.2 + seed);
      tg.pelvisY = 0.04;
      tg.pelvisRx = -0.03;
      tg.pelvisRy = 0.04 * Math.sin(time * 0.9 + seed);
      tg.pelvisRz = 0.02;
      tg.lHipRx = -0.10;
      tg.lKneeRx = 0.22;
      tg.rHipRx = 0.10;
      tg.rKneeRx = 0.26;
      tg.spineRx = -0.19 - 0.03 * pulse;
      tg.spineRy = 0.08 * Math.sin(time * 0.9 + seed) + 0.04;
      tg.spineRz = 0.03 + 0.03 * Math.sin(time * 1.3 + seed);
      tg.headRx = -0.36 - 0.03 * pulse;
      tg.headRy = 0.08 * Math.sin(time * 0.8 + seed);
      tg.headRz = 0.04 * Math.sin(time * 1.1 + seed);
      // Crozier raised high aloft (totalPitch ≈ +0.05 upright)
      tg.rShRx = -2.15 + 0.05 * Math.sin(time * 3.1 + seed);
      tg.rShRy = 0.12;
      tg.rShRz = -0.12;
      tg.rElbRx = -0.35 + 0.04 * Math.sin(time * 2.7);
      tg.wepRx = 2.55 - 0.05 * Math.sin(time * 3.1 + seed);
      tg.wepRy = 0.05;
      tg.wepRz = 0.08;
      // Left hand blessing / directing sky-lances downward
      tg.lShRx = -1.98 + 0.16 * Math.sin(time * 2.8 + seed) - 0.20 * c;
      tg.lShRy = -0.10 + 0.14 * Math.sin(time * 2.1);
      tg.lShRz = 0.44 + 0.10 * Math.sin(time * 1.9) + 0.10 * c;
      tg.lElbRx = -0.44 + 0.12 * Math.sin(time * 3.4);
      tg.censerSwing = 0.55 * Math.sin(time * 3.4 + seed) + 0.25 * Math.sin(time * 1.8);
      tg.hoverY = hov + 0.22 + 0.05 * Math.sin(time * 1.8 + seed);
      tg.haloSpeed = Math.max(1.2, 2.6 + 1.2 * c + 0.4 * Math.sin(time * 6.0));
      tg.capeSway = 0.28 * Math.sin(time * 1.9 + seed) + 0.20 * Math.sin(time * 3.1);
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.88 * smoothstep(0, 1, lp));
      return false;
    }

    // 2. PHANTOM BLINK CLEAVE ----------------------------------------------
    if (move === 'phantom_blink_cleave') {
      const hd = sdir;
      const a = easeOutCubic(clamp(lp / 0.68, 0, 1));
      if (sub === 'windup') {
        const c = easeOutQuad(lp) + Math.sin(time * 40 + seed) * 0.006 * lp;
        // Low crouched iaijutsu coil, crozier drawn far back in tense hold
        tg.rootYOff = -0.18 * c;
        tg.rootPitch = 0.20 * c;
        tg.rootRoll = -0.06 * c * hd;
        tg.pelvisY = -0.12 * c;
        tg.pelvisRx = 0.10 * c;
        tg.pelvisRy = -0.45 * c * hd;
        tg.pelvisRz = -0.05 * c * hd;
        tg.lHipRx = 0.02 - 0.60 * c;
        tg.lKneeRx = 0.10 + 0.88 * c;
        tg.rHipRx = 0.02 + 0.48 * c;
        tg.rKneeRx = 0.10 + 0.84 * c;
        tg.spineRx = 0.07 + 0.39 * c;
        tg.spineRy = 0.03 - 0.72 * c * hd;
        tg.spineRz = 0.03 - 0.14 * c * hd;
        tg.headRx = -0.05 - 0.10 * c;
        tg.headRy = 0.06 + 0.48 * c * hd;
        tg.headRz = 0.025 * c;
        tg.rShRx = -0.42 + 0.30 * c;
        tg.rShRy = 0.08 + 0.42 * c * hd;
        tg.rShRz = -0.18 - 0.65 * c * hd;
        tg.rElbRx = -0.56 - 0.44 * c;
        tg.wepRx = 1.10 + 0.25 * c;
        tg.wepRy = 0.05 + 0.32 * c * hd;
        tg.wepRz = 0.10 + 0.10 * c * hd;
        tg.lShRx = -0.72 - 0.25 * c;
        tg.lShRy = -0.05;
        tg.lShRz = 0.28 + 0.12 * c;
        tg.lElbRx = -0.78 - 0.16 * c;
        tg.censerSwing = 0.30 * Math.sin(time * 2.2) * c;
        tg.hoverY = hov + 0.02 + 0.03 * Math.sin(time * 1.4 + seed);
        tg.haloSpeed = 1.4 + 1.6 * c;
        tg.capeSway = 0.12 * Math.sin(time * 1.5 + seed);
        return false;
      }
      // blistering diagonal crozier cleave
      tg.rootYOff = lerp(-0.18, -0.22, a);
      tg.rootPitch = lerp(0.20, 0.28, a);
      tg.rootRoll = lerp(-0.06, 0.10, a) * hd;
      tg.pelvisY = lerp(-0.12, -0.15, a);
      tg.pelvisRx = lerp(0.10, 0.14, a);
      tg.pelvisRy = lerp(-0.45, 0.38, a) * hd;
      tg.pelvisRz = lerp(-0.05, 0.06, a) * hd;
      tg.lHipRx = lerp(-0.58, -0.62, a);
      tg.lKneeRx = lerp(0.98, 0.96, a);
      tg.rHipRx = lerp(0.50, 0.42, a);
      tg.rKneeRx = lerp(0.94, 0.88, a);
      tg.spineRx = lerp(0.46, 0.46, a);
      tg.spineRy = 0.03 + lerp(-0.72, 0.62, a) * hd;
      tg.spineRz = 0.03 + lerp(-0.14, 0.16, a) * hd;
      tg.headRx = lerp(-0.15, 0.16, a);
      tg.headRy = 0.06 + lerp(0.48, -0.32, a) * hd;
      tg.headRz = 0.025 + 0.08 * a * hd;
      tg.rShRx = lerp(-0.12, -1.05, a);
      tg.rShRy = 0.08 + lerp(0.42, -0.55, a) * hd;
      tg.rShRz = -0.18 + lerp(-0.65, 0.95, a) * hd;
      tg.rElbRx = lerp(-1.00, -0.22, a);
      tg.wepRx = lerp(1.35, 2.72, a);
      tg.wepRy = 0.05 + lerp(0.32, -0.38, a) * hd;
      tg.wepRz = 0.10 + lerp(0.10, 0.28, a) * hd;
      tg.lShRx = lerp(-0.97, -0.38, a);
      tg.lShRy = -0.05 + 0.10 * a * hd;
      tg.lShRz = lerp(0.40, 0.62, a);
      tg.lElbRx = lerp(-0.94, -0.55, a);
      tg.censerSwing = lerp(0.30, 0.80, a) * Math.sin(time * 6.5 + seed);
      tg.hoverY = hov + 0.02 + 0.03 * Math.sin(time * 1.4 + seed);
      tg.haloSpeed = 3.2 + 0.5 * Math.sin(time * 7.0);
      tg.capeSway = 0.30 * Math.sin(time * 3.6 + seed) * a + 0.12 * Math.sin(time * 1.5 + seed);
      if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
        return false;
      }
      return (sub === 'strike' || sub === 'dash') && lp < 0.90;
    }

    // 3. SACRED ORBITALS ---------------------------------------------------
    if (move === 'sacred_orbitals') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const orb = time * 4.6 + c * TAU * 0.8;
      const os = Math.sin(orb);
      const oc = Math.cos(orb);
      // Rhythmic sweeping liturgical staff orbit + censer flourish
      tg.rootYOff = 0.05 + 0.03 * Math.sin(orb * 2);
      tg.rootPitch = -0.02 + 0.03 * Math.sin(orb * 2 + 0.6);
      tg.rootRoll = 0.05 * Math.sin(orb * 0.5);
      tg.pelvisY = 0.04;
      tg.pelvisRx = -0.02;
      tg.pelvisRy = 0.16 * Math.sin(orb * 0.5);
      tg.pelvisRz = 0.04 * os;
      tg.lHipRx = 0.02 + 0.10 * Math.sin(orb * 0.5);
      tg.lKneeRx = 0.30 + 0.08 * os;
      tg.rHipRx = 0.02 - 0.08 * Math.sin(orb * 0.5 + 1.2);
      tg.rKneeRx = 0.28 + 0.08 * oc;
      tg.spineRx = 0.02 + 0.06 * Math.sin(orb * 2 + 0.4);
      tg.spineRy = 0.26 * Math.sin(orb * 0.5 + 0.3);
      tg.spineRz = 0.10 * os;
      tg.headRx = -0.10 + 0.03 * Math.sin(orb * 2);
      tg.headRy = -0.12 * Math.sin(orb * 0.5);
      tg.headRz = 0.05 * os;
      tg.rShRx = -1.15 + 0.32 * os;
      tg.rShRy = 0.45 * oc;
      tg.rShRz = -0.68 + 0.42 * Math.cos(orb + 0.5);
      tg.rElbRx = -0.42 + 0.20 * Math.sin(orb - 0.7);
      tg.wepRx = 1.92 + 0.25 * oc;
      tg.wepRy = 0.28 * os;
      tg.wepRz = 0.16 + 0.12 * Math.sin(orb * 2);
      tg.lShRx = -0.95 + 0.32 * Math.sin(orb + PI);
      tg.lShRy = -0.18 * Math.cos(orb);
      tg.lShRz = 0.78 + 0.38 * Math.cos(orb + PI + 0.4);
      tg.lElbRx = -0.62 + 0.28 * oc;
      tg.censerSwing = 0.65 * Math.sin(orb * 2 + 0.4) + 0.25 * Math.sin(orb * 3);
      tg.hoverY = hov + 0.10 + 0.04 * Math.sin(orb * 0.5);
      tg.haloSpeed = 1.9 + 0.7 * os;
      tg.capeSway = 0.32 * Math.sin(orb * 0.5 + 0.8) + 0.14 * os;
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.88 * smoothstep(0, 1, lp));
      return false;
    }

    // 4. WATERFOWL FLURRY --------------------------------------------------
    if (move === 'waterfowl_flurry') {
      const dashIdx = sub === 'recovery' ? 2 : hit;
      const hd = ((dashIdx % 2 === 0) ? 1 : -1) * sdir;
      const isWind = sub === 'windup';
      const isRec = sub === 'recovery';
      const p = isWind ? easeOutQuad(lp) : (isRec ? 1 : lp);
      if (isWind) {
        // poised levitating teleport-telegraph, crozier drawn across body
        tg.rootYOff = 0.10 + 0.05 * Math.sin(time * 2.2 + seed) + 0.04 * p;
        tg.rootPitch = 0.10 * p;
        tg.rootRoll = -0.10 * p * hd;
        tg.pelvisY = 0.06;
        tg.pelvisRx = 0.02;
        tg.pelvisRy = -0.35 * p * hd;
        tg.pelvisRz = -0.05 * p * hd;
        tg.lHipRx = -0.16 * p;
        tg.lKneeRx = 0.10 + 0.36 * p;
        tg.rHipRx = 0.14 * p;
        tg.rKneeRx = 0.10 + 0.30 * p;
        tg.spineRx = 0.16 + 0.08 * p;
        tg.spineRy = 0.03 - 0.62 * p * hd;
        tg.spineRz = 0.03 - 0.14 * p * hd;
        tg.headRx = -0.10;
        tg.headRy = 0.06 + 0.42 * p * hd;
        tg.headRz = 0.03;
        tg.rShRx = -0.42 - 0.32 * p;
        tg.rShRy = 0.08 + 0.35 * p * hd;
        tg.rShRz = -0.18 - 0.52 * p * hd;
        tg.rElbRx = -0.56 - 0.29 * p;
        tg.wepRx = 1.10 + 0.72 * p;
        tg.wepRy = 0.05 + 0.25 * p * hd;
        tg.wepRz = 0.10 + 0.12 * p * hd;
        tg.lShRx = -0.72 - 0.55 * p;
        tg.lShRy = -0.05 - 0.15 * p;
        tg.lShRz = 0.28 + 0.38 * p;
        tg.lElbRx = -0.78 - 0.15 * p;
        tg.censerSwing = 0.40 * Math.sin(time * 7.0 + seed) * p + 0.22 * Math.sin(time * 1.8 + seed);
        tg.hoverY = hov + 0.10 + 0.05 * Math.sin(time * 2.2 + seed);
        tg.haloSpeed = 1.6 + 0.9 * p + 0.4 * Math.sin(time * 5.0);
        tg.capeSway = 0.30 * Math.sin(time * 3.5 + seed) * p + 0.16 * Math.sin(time * 1.4 + seed);
        return false;
      }
      // whirling sweeping crozier arcs
      const swp = Math.sin(p * PI);
      tg.rootYOff = 0.12 + 0.05 * swp;
      tg.rootPitch = 0.14;
      tg.rootRoll = hd * (0.08 + 0.06 * swp);
      tg.pelvisY = 0.05;
      tg.pelvisRx = 0.04;
      tg.pelvisRy = hd * (-0.35 + p * 1.40);
      tg.pelvisRz = hd * 0.05;
      tg.lHipRx = 0.20 * p - 0.10;
      tg.lKneeRx = 0.45 + 0.25 * p;
      tg.rHipRx = 0.12 * p;
      tg.rKneeRx = 0.38 + 0.18 * p;
      tg.spineRx = 0.20 + 0.04 * Math.sin(p * PI * 2);
      tg.spineRy = 0.03 + hd * (-0.62 + p * 2.40);
      tg.spineRz = 0.03 + hd * 0.14 * swp;
      tg.headRx = -0.12;
      tg.headRy = 0.06 + hd * (0.42 - p * 1.30);
      tg.headRz = 0.03;
      tg.rShRx = -1.05 + 0.30 * Math.sin(p * PI * 2);
      tg.rShRy = 0.08 + hd * (0.35 - p * 1.90);
      tg.rShRz = -0.18 + hd * (-0.52 + p * 1.80);
      tg.rElbRx = -0.28 - 0.15 * Math.cos(p * PI * 2);
      tg.wepRx = 2.45 - 0.30 * p;
      tg.wepRy = 0.05 + hd * (0.25 - p * 0.85);
      tg.wepRz = 0.10 + hd * (0.12 + p * 0.28);
      tg.lShRx = -0.95 + 0.20 * Math.sin(p * PI * 2 + 1);
      tg.lShRy = -0.05 - 0.20 * hd * swp;
      tg.lShRz = 0.60 + 0.30 * Math.cos(p * PI * 2);
      tg.lElbRx = -0.55 - 0.15 * swp;
      tg.censerSwing = 0.75 * Math.sin(p * PI * 3 + seed) * swp + 0.20 * Math.sin(time * 2.4);
      tg.hoverY = hov + 0.12 + 0.05 * swp;
      tg.haloSpeed = 3.0 + 1.2 * swp;
      tg.capeSway = 0.45 * Math.sin(p * PI * 2 + hd) * swp + 0.18 * Math.sin(time * 1.7 + seed);
      if (isRec) {
        blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
        return false;
      }
      return p > 0.02 && p < 0.95;
    }

    // 5. ECLIPSE BEAM ------------------------------------------------------
    if (move === 'eclipse_beam') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const sweep = Math.sin(c * TAU);
      // Ethereal levitation, both arms outstretched wide channeling solar beam
      tg.rootYOff = 0.10 + 0.03 * Math.sin(time * 1.6 + seed);
      tg.rootPitch = -0.08;
      tg.rootRoll = 0.05 * sweep + 0.02 * Math.sin(time * 1.1);
      tg.pelvisY = 0.05;
      tg.pelvisRx = -0.04;
      tg.pelvisRy = 0.18 * sweep;
      tg.pelvisRz = 0.03 * sweep;
      tg.lHipRx = -0.20 + 0.03 * Math.sin(time * 2.0);
      tg.lKneeRx = 0.46 + 0.04 * Math.sin(time * 2.0 + 0.6);
      tg.rHipRx = 0.16 + 0.03 * Math.sin(time * 2.0 + 0.4);
      tg.rKneeRx = 0.42 + 0.04 * Math.sin(time * 2.0 + 1.0);
      tg.spineRx = -0.18 + 0.04 * Math.sin(time * 5.2 + seed);
      tg.spineRy = 0.30 * sweep;
      tg.spineRz = 0.08 * sweep + 0.04 * Math.sin(time * 1.5 + seed);
      tg.headRx = -0.26 + 0.03 * Math.sin(time * 3.2);
      tg.headRy = -0.12 * sweep;
      tg.headRz = 0.05 * sweep;
      tg.rShRx = -1.15 + 0.06 * Math.sin(time * 4.2 + seed);
      tg.rShRy = 0.20 + 0.32 * sweep;
      tg.rShRz = -1.12 + 0.22 * sweep;
      tg.rElbRx = -0.22 + 0.05 * Math.sin(time * 3.3);
      tg.wepRx = 1.82 + 0.20 * sweep;
      tg.wepRy = 0.12 + 0.24 * sweep;
      tg.wepRz = 0.16 + 0.18 * sweep;
      tg.lShRx = -1.12 + 0.06 * Math.sin(time * 4.2 + seed + 0.8);
      tg.lShRy = -0.18 - 0.25 * sweep;
      tg.lShRz = 1.22 + 0.16 * sweep;
      tg.lElbRx = -0.20 + 0.06 * Math.sin(time * 3.7);
      tg.censerSwing = 0.70 * Math.sin(time * 5.0 + seed) + 0.25 * Math.sin(time * 2.6);
      tg.hoverY = hov + 0.28 + 0.07 * Math.sin(time * 1.6 + seed);
      tg.haloSpeed = 3.6 + 1.3 * Math.sin(time * 5.5);
      tg.capeSway = 0.42 * Math.sin(time * 2.3 + seed) + 0.16 * Math.sin(time * 3.7) + 0.10 * sweep;
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
      return false;
    }

    return false;
  }

  // --------------------------------------------------------------------------
  // Public: evalMalakorPose(e, dt, timeVal)
  // --------------------------------------------------------------------------
  function evalMalakorPose(e, dt, timeVal) {
    if (!e || typeof e !== 'object') e = EMPTY_ENTITY;
    const rig = getMalakorRig(e);
    const pose = rig.pose;
    const time = finiteNum(timeVal, 0);
    const seed = rig.seed;
    const facing = readFacing(e);
    const vx = finiteNum(e.vx, 0);
    const vz = finiteNum(e.vz, 0);
    const spd = Math.sqrt(vx * vx + vz * vz);
    const speedRef = Math.max(1, finiteNum(e.speed, 3.2));
    let mv = clamp(spd / speedRef, 0, 1.25);
    if (e.moving && mv < 0.4) mv = 0.55;
    const stride = readStride(e, time, mv > 0.05);
    const sw = Math.sin(stride);
    const cw = Math.cos(stride);
    const air = Math.max(0, finiteNum(e.airborneHeight, 0));
    const staggerTimer = finiteNum(e.staggerTimer, 0);
    const dying = !!e.dying;
    const deathP = readDeathProgress(e);
    const ptActive = isPhaseTransitionActive(e);

    setMalakorBase(rig, e, time, seed, stride, sw, cw, mv, air);
    snapshotBase(rig);
    injectHitImpulse(rig, e, facing, 1.0);

    let trail = false;
    if (dying) {
      applyMalakorDeath(rig, e, time, seed, deathP);
    } else if (staggerTimer > 0) {
      applyMalakorStagger(rig, e, time, seed, readStaggerProgress(e));
    } else if (ptActive) {
      applyMalakorPhaseTransition(rig, e, time, seed, readPhaseTransition(e, 'malakor'));
    } else if (e.bossMove) {
      const move = resolveMalakorMove(e);
      if (move) trail = applyMalakorMove(rig, e, move, time, seed, stride, sw, cw, mv, air);
    }

    driveRig(rig, dt);
    if (pose.hoverY < 0) pose.hoverY = 0;
    pose.trailActive = !!trail;
    return pose;
  }

  // --------------------------------------------------------------------------
  // MORVATH — move telemetry resolver
  // --------------------------------------------------------------------------
  function resolveMorvathMove(e) {
    const move = typeof e.bossMove === 'string' ? e.bossMove : '';
    const explicit = isNum(e.bossMovePhase);
    let phase = clamp(finiteNum(e.bossMovePhase, 0), 0, 1);
    let sub = typeof e.bossMoveSubphase === 'string' ? e.bossMoveSubphase : '';
    let hit = 0;
    const dir = finiteNum(e.bossSwingDir, 1) < 0 ? -1 : 1;
    let local = 0;
    const md = (e.bossMoveData && typeof e.bossMoveData === 'object') ? e.bossMoveData : null;
    const stage = finiteNum(e.bossMoveStage, 0) | 0;
    const t = Math.max(0, finiteNum(e.bossMoveTimer, 0));

    if (move === 'rot_leap_fissures') {
      if (!explicit) {
        if (stage === 0) {
          sub = 'windup'; local = clamp(t / 0.28, 0, 1); phase = local * 0.12;
        } else if (stage === 1) {
          sub = 'airborne'; local = clamp(t / 1.12, 0, 1); phase = 0.12 + local * 0.72;
        } else if (t < 0.22) {
          sub = 'strike'; local = clamp(t / 0.22, 0, 1); phase = 0.84 + local * 0.08;
        } else {
          sub = 'recovery'; local = clamp((t - 0.22) / 0.38, 0, 1); phase = 0.92 + local * 0.08;
        }
      } else {
        if (!sub) sub = phase < 0.12 ? 'windup' : (phase < 0.84 ? 'airborne' : (phase < 0.92 ? 'strike' : 'recovery'));
        if (sub === 'windup') local = phase / 0.12;
        else if (sub === 'airborne' || sub === 'dash') local = (phase - 0.12) / 0.72;
        else if (sub === 'strike') local = (phase - 0.84) / 0.08;
        else local = (phase - 0.92) / 0.08;
        if (sub === 'airborne' || sub === 'dash') sub = 'airborne';
        local = clamp(local, 0, 1);
      }
    } else if (move === 'plague_swarm') {
      if (!explicit) {
        if (t < 0.25) {
          sub = 'windup'; local = clamp(t / 0.25, 0, 1); phase = local * 0.16;
        } else if (t < 1.40) {
          sub = 'channel'; local = clamp((t - 0.25) / 1.15, 0, 1); phase = 0.16 + local * 0.74;
        } else {
          sub = 'recovery'; local = clamp((t - 1.40) / 0.40, 0, 1); phase = 0.90 + local * 0.10;
        }
      } else {
        if (!sub) sub = phase < 0.16 ? 'windup' : (phase < 0.90 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.16;
        else if (sub === 'channel') local = (phase - 0.16) / 0.74;
        else local = (phase - 0.90) / 0.10;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'crypt_siphon') {
      if (!explicit) {
        if (stage <= 1) {
          if (t < 0.30 && stage === 0) {
            sub = 'windup'; local = clamp(t / 0.30, 0, 1); phase = local * 0.14;
          } else if (t < 0.30) {
            sub = 'windup'; local = clamp(t / 0.30, 0, 1); phase = local * 0.14;
          } else {
            sub = 'channel'; local = clamp((t - 0.30) / 0.60, 0, 1); phase = 0.14 + local * 0.25;
          }
        } else if (t < 1.05) {
          sub = 'channel'; local = clamp(t / 1.05, 0, 1); phase = 0.39 + local * 0.51;
        } else {
          sub = 'recovery'; local = clamp((t - 1.05) / 0.40, 0, 1); phase = 0.90 + local * 0.10;
        }
      } else {
        if (!sub) sub = phase < 0.14 ? 'windup' : (phase < 0.90 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.14;
        else if (sub === 'channel') local = (phase - 0.14) / 0.76;
        else local = (phase - 0.90) / 0.10;
        local = clamp(local, 0, 1);
      }
    } else if (move === 'boomerang_scythes') {
      const comboStep = md ? clamp(Math.floor(finiteNum(md.comboStep, 0)), 0, 3) : 0;
      const comboWindup = md ? md.comboWindup !== false : true;
      const comboT = md ? Math.max(0, finiteNum(md.comboT, 0)) : 0;
      if (!explicit && md && md.comboStep !== undefined) {
        if (comboStep >= 3) {
          sub = 'recovery'; local = clamp(comboT / 0.30, 0, 1); phase = 0.88 + local * 0.12; hit = 2;
        } else if (comboWindup) {
          const winds = comboStep === 1 ? 0.38 : (comboStep === 2 ? 0.62 : 0.55);
          if (comboStep === 0 && comboT < 0.20) {
            sub = 'windup'; local = clamp(comboT / 0.20, 0, 1); phase = local * 0.18; hit = -1;
          } else if (comboStep === 0) {
            sub = 'windup'; local = clamp((comboT - 0.20) / 0.35, 0, 1); phase = 0.18 + local * 0.16; hit = 0;
          } else {
            sub = 'windup'; local = clamp(comboT / winds, 0, 1); phase = (comboStep === 1 ? 0.42 : 0.62) + local * 0.18; hit = comboStep;
          }
        } else {
          sub = 'strike'; local = clamp(comboT / 0.28, 0, 1); phase = (comboStep === 0 ? 0.34 : (comboStep === 1 ? 0.54 : 0.80)) + local * 0.08; hit = comboStep;
        }
      } else if (!explicit) {
        sub = 'windup'; local = 0; phase = 0; hit = -1;
      } else {
        hit = 0;
        if (phase < 0.18) {
          sub = 'windup'; local = phase / 0.18; hit = -1;
        } else if (phase < 0.42) {
          hit = 0;
          if (phase < 0.34) { sub = 'windup'; local = (phase - 0.18) / 0.16; }
          else { sub = 'strike'; local = (phase - 0.34) / 0.08; }
        } else if (phase < 0.62) {
          hit = 1;
          if (phase < 0.54) { sub = 'windup'; local = (phase - 0.42) / 0.12; }
          else { sub = 'strike'; local = (phase - 0.54) / 0.08; }
        } else if (phase < 0.88) {
          hit = 2;
          if (phase < 0.80) { sub = 'windup'; local = (phase - 0.62) / 0.18; }
          else { sub = 'strike'; local = (phase - 0.80) / 0.08; }
        } else {
          hit = 2; sub = 'recovery'; local = (phase - 0.88) / 0.12;
        }
        local = clamp(local, 0, 1);
      }
    } else if (move === 'pestilence_vortex') {
      if (!explicit) {
        if (t < 0.30) {
          sub = 'windup'; local = clamp(t / 0.30, 0, 1); phase = local * 0.10;
        } else if (t < 3.40) {
          sub = 'channel'; local = clamp((t - 0.30) / 3.10, 0, 1); phase = 0.10 + local * 0.80;
        } else {
          sub = 'recovery'; local = clamp((t - 3.40) / 0.42, 0, 1); phase = 0.90 + local * 0.10;
        }
      } else {
        if (!sub) sub = phase < 0.10 ? 'windup' : (phase < 0.90 ? 'channel' : 'recovery');
        if (sub === 'windup') local = phase / 0.10;
        else if (sub === 'channel') local = (phase - 0.10) / 0.80;
        else local = (phase - 0.90) / 0.10;
        local = clamp(local, 0, 1);
      }
    } else {
      if (!sub) sub = phase < 0.25 ? 'windup' : (phase < 0.55 ? 'strike' : (phase < 0.85 ? 'channel' : 'recovery'));
      local = clamp(phase, 0, 1);
    }

    MS.move = move;
    MS.phase = clamp(phase, 0, 1);
    MS.sub = sub;
    MS.hit = hit;
    MS.dir = dir;
    MS.local = clamp(local, 0, 1);
    MS.explicit = explicit;
    return move;
  }

  // --------------------------------------------------------------------------
  // MORVATH, SOVEREIGN OF ROT — heavy armored base stance
  // --------------------------------------------------------------------------
  function setMorvathBase(rig, e, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const br = Math.sin(time * 1.3 + seed);
    const br2 = Math.sin(time * 2.05 + seed * 2);

    tg.rootYOff = 0.018 * br + Math.abs(sw) * 0.035 * mv - 0.015;
    tg.rootPitch = 0.06 + 0.07 * mv - 0.015 * br;
    tg.rootRoll = -sw * 0.06 * mv + 0.018 * Math.sin(time * 0.6 + seed);
    tg.pelvisY = -0.03 - 0.02 * br - Math.abs(sw) * 0.04 * mv;
    tg.pelvisRx = 0.06 + 0.05 * mv;
    tg.pelvisRy = sw * 0.15 * mv;
    tg.pelvisRz = cw * 0.055 * mv + 0.02 * Math.sin(time * 0.7 + seed);
    tg.lHipRx = 0.03 - sw * 0.46 * mv;
    tg.lKneeRx = 0.22 + Math.max(0, cw) * 0.78 * mv + Math.max(0, -sw) * 0.12 * mv;
    tg.rHipRx = 0.03 + sw * 0.46 * mv;
    tg.rKneeRx = 0.22 + Math.max(0, -cw) * 0.78 * mv + Math.max(0, sw) * 0.12 * mv;
    tg.spineRx = 0.20 + 0.05 * br + 0.03 * br2 - 0.02 * mv;
    tg.spineRy = -sw * 0.20 * mv;
    tg.spineRz = sw * 0.055 * mv + 0.025 * Math.sin(time * 0.8 + seed);
    tg.headRx = -0.06 - 0.04 * br + 0.08 * mv;
    tg.headRy = 0.08 * Math.sin(time * 0.7 + seed * 2) - sw * 0.05 * mv;
    tg.headRz = 0.025 * Math.sin(time * 0.9 + seed);
    // Warhammer carried in heavy forward-up guard (totalPitch ≈ +0.98)
    tg.rShRx = -0.42 + 0.03 * br + sw * 0.10 * mv;
    tg.rShRy = 0.16;
    tg.rShRz = -0.30;
    tg.rElbRx = -0.56 + 0.04 * br;
    tg.wepRx = 1.96 - 0.05 * br;
    tg.wepRy = 0.10;
    tg.wepRz = 0.14;
    // Left gauntlet swaying opposite the stride
    tg.lShRx = -0.32 - sw * 0.30 * mv + 0.05 * br;
    tg.lShRy = -0.12;
    tg.lShRz = 0.32 + 0.04 * br2;
    tg.lElbRx = -0.62 + 0.05 * br;
    tg.hoverY = Math.max(0, air);
  }

  // --------------------------------------------------------------------------
  // MORVATH — heavy kneeling stagger, hammer head resting on stone
  // --------------------------------------------------------------------------
  function applyMorvathStagger(rig, e, time, seed, st) {
    const tg = rig.targets;
    const bs = rig.base;
    const k = smoothstep(0, 0.16, st) * (1 - smoothstep(0.80, 1.0, st));
    if (k <= 0.0001) return;
    const kk = clamp(k, 0, 1);
    const sway = Math.sin(time * 2.3 + seed) * 0.04;

    tg.rootYOff = lerp(bs.rootYOff, -0.30, kk);
    tg.rootPitch = lerp(bs.rootPitch, 0.16, kk);
    tg.rootRoll = lerp(bs.rootRoll, sway * 0.7, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.34, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.10, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, 0.05, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.04, kk);
    tg.lHipRx = lerp(bs.lHipRx, -1.00, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.52, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.26, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.85, kk);
    tg.spineRx = lerp(bs.spineRx, 0.44 + 0.03 * Math.sin(time * 2.8), kk);
    tg.spineRy = lerp(bs.spineRy, -0.05, kk);
    tg.spineRz = lerp(bs.spineRz, sway, kk);
    tg.headRx = lerp(bs.headRx, 0.36 + 0.03 * Math.sin(time * 3.0), kk);
    tg.headRy = lerp(bs.headRy, -0.06, kk);
    tg.headRz = lerp(bs.headRz, sway, kk);
    tg.rShRx = lerp(bs.rShRx, -0.22 + sway * 0.3, kk);
    tg.rShRy = lerp(bs.rShRy, 0.16, kk);
    tg.rShRz = lerp(bs.rShRz, -0.18, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.32, kk);
    tg.wepRx = lerp(bs.wepRx, 2.42 + sway * 0.3, kk);
    tg.wepRy = lerp(bs.wepRy, 0.10, kk);
    tg.wepRz = lerp(bs.wepRz, 0.10, kk);
    tg.lShRx = lerp(bs.lShRx, -0.58 + sway * 0.3, kk);
    tg.lShRy = lerp(bs.lShRy, -0.08, kk);
    tg.lShRz = lerp(bs.lShRz, 0.26, kk);
    tg.lElbRx = lerp(bs.lElbRx, -0.95, kk);
    tg.hoverY = lerp(bs.hoverY, 0, kk);
  }

  // --------------------------------------------------------------------------
  // MORVATH — multi-stage death: reel, knees slam down, heavy crumple
  // --------------------------------------------------------------------------
  function applyMorvathDeath(rig, e, time, seed, d) {
    const tg = rig.targets;
    const bs = rig.base;
    const recoil = smoothstep(0, 0.14, d) * (1 - smoothstep(0.18, 0.42, d));
    const kneelD = smoothstep(0.14, 0.58, d);
    const slumpD = smoothstep(0.52, 1.0, d);
    const kk = clamp(kneelD, 0, 1);
    const wob = Math.sin(time * 2.1 + seed) * 0.012 * (1 - slumpD);

    tg.rootYOff = lerp(bs.rootYOff, -0.62 - 0.06 * slumpD, kk) - 0.05 * recoil;
    tg.rootPitch = lerp(bs.rootPitch, 0.26 + 0.12 * slumpD, kk) - 0.16 * recoil;
    tg.rootRoll = lerp(bs.rootRoll, 0.12 * slumpD + wob * 0.5, kk);
    tg.pelvisY = lerp(bs.pelvisY, -0.44 - 0.08 * slumpD, kk);
    tg.pelvisRx = lerp(bs.pelvisRx, 0.16, kk);
    tg.pelvisRy = lerp(bs.pelvisRy, -0.05 * slumpD, kk);
    tg.pelvisRz = lerp(bs.pelvisRz, 0.08 * slumpD, kk);
    tg.lHipRx = lerp(bs.lHipRx, -1.18, kk);
    tg.lKneeRx = lerp(bs.lKneeRx, 1.66 - 0.12 * slumpD, kk);
    tg.rHipRx = lerp(bs.rHipRx, 0.34 + 0.12 * slumpD, kk);
    tg.rKneeRx = lerp(bs.rKneeRx, 1.96 - 0.10 * slumpD, kk);
    tg.spineRx = lerp(bs.spineRx, 0.62 + 0.14 * slumpD, kk) - 0.20 * recoil;
    tg.spineRy = lerp(bs.spineRy, 0.08 * slumpD, kk);
    tg.spineRz = lerp(bs.spineRz, 0.10 * slumpD + wob, kk);
    tg.headRx = lerp(bs.headRx, 0.50 + 0.16 * slumpD, kk) - 0.30 * recoil;
    tg.headRy = lerp(bs.headRy, -0.06 * slumpD, kk);
    tg.headRz = lerp(bs.headRz, 0.09 * slumpD, kk);
    tg.rShRx = lerp(bs.rShRx, -0.25 - 0.10 * slumpD, kk) - 0.10 * recoil;
    tg.rShRy = lerp(bs.rShRy, 0.14, kk);
    tg.rShRz = lerp(bs.rShRz, -0.14 - 0.06 * slumpD, kk);
    tg.rElbRx = lerp(bs.rElbRx, -0.25, kk);
    tg.wepRx = lerp(bs.wepRx, 2.55 + 0.15 * slumpD, kk) - 0.16 * recoil;
    tg.wepRy = lerp(bs.wepRy, 0.10, kk);
    tg.wepRz = lerp(bs.wepRz, 0.12, kk);
    tg.lShRx = lerp(bs.lShRx, -0.48 - 0.15 * slumpD, kk);
    tg.lShRy = lerp(bs.lShRy, -0.16, kk);
    tg.lShRz = lerp(bs.lShRz, 0.30 + 0.30 * slumpD, kk);
    tg.lElbRx = lerp(bs.lElbRx, -0.72 + 0.10 * slumpD, kk);
    tg.hoverY = lerp(bs.hoverY, 0, kk);
  }

  // --------------------------------------------------------------------------
  // MORVATH — phase transition: Malenia-style levitating rise, arms crossed
  // over chest -> explosive bloom throw-open.
  // --------------------------------------------------------------------------
  function applyMorvathPhaseTransition(rig, e, time, seed, pt) {
    const tg = rig.targets;
    const bs = rig.base;
    const air = Math.max(0, finiteNum(e.airborneHeight, 0));
    const arc = air > 0.001 ? air : (pt < 0.52 ? smoothstep(0, 0.48, pt) * 1.25 : 1.25 * (1 - smoothstep(0.56, 1.0, pt)));
    const k = smoothstep(0, 0.16, pt) * (1 - smoothstep(0.36, 0.50, pt));
    const b = smoothstep(0.40, 0.58, pt) * (1 - smoothstep(0.86, 1.0, pt));
    const shake = Math.sin(time * 38 + seed) * 0.012 * b;
    tg.hoverY = arc;

    if (k > 0.0001) {
      const kk = clamp(k, 0, 1);
      tg.rootYOff = lerp(bs.rootYOff, 0.04, kk);
      tg.rootPitch = lerp(bs.rootPitch, -0.04, kk);
      tg.rootRoll = lerp(bs.rootRoll, 0, kk);
      tg.pelvisY = lerp(bs.pelvisY, 0.04, kk);
      tg.pelvisRx = lerp(bs.pelvisRx, -0.04, kk);
      tg.pelvisRy = lerp(bs.pelvisRy, 0, kk);
      tg.pelvisRz = lerp(bs.pelvisRz, 0, kk);
      tg.lHipRx = lerp(bs.lHipRx, -0.18, kk);
      tg.lKneeRx = lerp(bs.lKneeRx, 0.42, kk);
      tg.rHipRx = lerp(bs.rHipRx, 0.12, kk);
      tg.rKneeRx = lerp(bs.rKneeRx, 0.36, kk);
      tg.spineRx = lerp(bs.spineRx, 0.12, kk);
      tg.spineRy = lerp(bs.spineRy, 0, kk);
      tg.spineRz = lerp(bs.spineRz, 0, kk);
      tg.headRx = lerp(bs.headRx, 0.20, kk);
      tg.headRy = lerp(bs.headRy, 0, kk);
      tg.headRz = lerp(bs.headRz, 0, kk);
      // Arms crossed tightly over chest, hammer held upright clear of torso
      tg.rShRx = lerp(bs.rShRx, -0.85, kk);
      tg.rShRy = lerp(bs.rShRy, -0.32, kk);
      tg.rShRz = lerp(bs.rShRz, 0.16, kk);
      tg.rElbRx = lerp(bs.rElbRx, -1.05, kk);
      tg.wepRx = lerp(bs.wepRx, 2.12, kk);
      tg.wepRy = lerp(bs.wepRy, -0.10, kk);
      tg.wepRz = lerp(bs.wepRz, 0.18, kk);
      tg.lShRx = lerp(bs.lShRx, -1.02, kk);
      tg.lShRy = lerp(bs.lShRy, 0.42, kk);
      tg.lShRz = lerp(bs.lShRz, -0.26, kk);
      tg.lElbRx = lerp(bs.lElbRx, -1.48, kk);
    }
    if (b > 0.0001) {
      const bb = clamp(b, 0, 1);
      // Explosive bloom throw-open
      tg.rootYOff = lerp(tg.rootYOff, 0.10 + 0.03 * Math.sin(time * 3.2 + seed), bb);
      tg.rootPitch = lerp(tg.rootPitch, -0.10, bb);
      tg.rootRoll = lerp(tg.rootRoll, shake, bb);
      tg.pelvisY = lerp(tg.pelvisY, 0.05, bb);
      tg.pelvisRx = lerp(tg.pelvisRx, -0.06, bb);
      tg.pelvisRy = lerp(tg.pelvisRy, 0, bb);
      tg.pelvisRz = lerp(tg.pelvisRz, 0, bb);
      tg.lHipRx = lerp(tg.lHipRx, -0.34, bb);
      tg.lKneeRx = lerp(tg.lKneeRx, 0.24, bb);
      tg.rHipRx = lerp(tg.rHipRx, 0.26, bb);
      tg.rKneeRx = lerp(tg.rKneeRx, 0.30, bb);
      tg.spineRx = lerp(tg.spineRx, -0.34 - 0.03 * Math.sin(time * 5.0), bb);
      tg.spineRy = lerp(tg.spineRy, 0, bb);
      tg.spineRz = lerp(tg.spineRz, shake, bb);
      tg.headRx = lerp(tg.headRx, -0.46, bb);
      tg.headRy = lerp(tg.headRy, 0, bb);
      tg.headRz = lerp(tg.headRz, shake * 1.5, bb);
      tg.rShRx = lerp(tg.rShRx, -1.05, bb);
      tg.rShRy = lerp(tg.rShRy, 0.20, bb);
      tg.rShRz = lerp(tg.rShRz, -1.25 + 0.05 * Math.sin(time * 4.0), bb);
      tg.rElbRx = lerp(tg.rElbRx, -0.25, bb);
      tg.wepRx = lerp(tg.wepRx, 2.15, bb);
      tg.wepRy = lerp(tg.wepRy, 0.12, bb);
      tg.wepRz = lerp(tg.wepRz, 0.22, bb);
      tg.lShRx = lerp(tg.lShRx, -0.95, bb);
      tg.lShRy = lerp(tg.lShRy, -0.20, bb);
      tg.lShRz = lerp(tg.lShRz, 1.35 + 0.05 * Math.sin(time * 4.0 + 0.7), bb);
      tg.lElbRx = lerp(tg.lElbRx, -0.22, bb);
    }
  }

  // --------------------------------------------------------------------------
  // MORVATH — all 5 signature moves (17-move boss set part 3)
  // --------------------------------------------------------------------------
  function applyMorvathMove(rig, e, move, time, seed, stride, sw, cw, mv, air) {
    const tg = rig.targets;
    const bs = rig.base;
    const sub = MS.sub;
    const hit = MS.hit;
    const sdir = MS.dir;
    const lp = MS.local;
    let trail = false;

    // 1. ROT LEAP FISSURES ------------------------------------------------
    if (move === 'rot_leap_fissures') {
      if (sub === 'windup') {
        // deep spring crouch
        const u = easeOutQuad(lp);
        tg.rootYOff = lerp(bs.rootYOff, -0.28, u);
        tg.rootPitch = lerp(bs.rootPitch, 0.20, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, -0.22, u);
        tg.pelvisRx = lerp(bs.pelvisRx, 0.12, u);
        tg.pelvisRy = lerp(bs.pelvisRy, 0.05, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.62, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 1.14, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.48, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 1.10, u);
        tg.spineRx = lerp(bs.spineRx, 0.46, u);
        tg.spineRy = lerp(bs.spineRy, 0.04, u);
        tg.spineRz = lerp(bs.spineRz, 0, u);
        tg.headRx = lerp(bs.headRx, -0.28, u);
        tg.headRy = lerp(bs.headRy, 0.04, u);
        tg.headRz = lerp(bs.headRz, 0, u);
        tg.rShRx = lerp(bs.rShRx, -0.46, u);
        tg.rShRy = lerp(bs.rShRy, 0.20, u);
        tg.rShRz = lerp(bs.rShRz, -0.34, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.62, u);
        tg.lShRx = lerp(bs.lShRx, -0.77, u);
        tg.lShRy = lerp(bs.lShRy, -0.10, u);
        tg.lShRz = lerp(bs.lShRz, 0.62, u);
        tg.lElbRx = lerp(bs.lElbRx, -0.72, u);
        tg.wepRx = lerp(bs.wepRx, 2.08, u);
        tg.wepRy = lerp(bs.wepRy, 0.12, u);
        tg.wepRz = lerp(bs.wepRz, 0.16, u);
        tg.hoverY = 0;
        return false;
      }
      if (sub === 'airborne') {
        // soaring parabolic leap, warhammer raised two-handed overhead
        const desc = clamp((lp - 0.55) / 0.45, 0, 1);
        const airBob = Math.sin(time * 5.0 + seed);
        tg.rootYOff = 0.02;
        tg.rootPitch = -0.10 + 0.30 * desc + 0.02 * airBob;
        tg.rootRoll = 0.04 * Math.sin(time * 4.0 + seed);
        tg.pelvisY = 0.02;
        tg.pelvisRx = -0.06 + 0.14 * desc;
        tg.pelvisRy = 0.06;
        tg.pelvisRz = 0.02;
        tg.lHipRx = -0.30 + 0.45 * lp;
        tg.lKneeRx = 0.72 - 0.25 * lp;
        tg.rHipRx = 0.20 + 0.30 * lp;
        tg.rKneeRx = 0.64 - 0.20 * lp;
        tg.spineRx = -0.22 + 0.15 * desc + 0.03 * airBob;
        tg.spineRy = 0.06;
        tg.spineRz = 0.03;
        tg.headRx = -0.12 - 0.16 * (1 - desc);
        tg.headRy = 0.04;
        tg.headRz = 0.03;
        tg.rShRx = -2.15 + 0.18 * Math.sin(lp * PI * 2) * (1 - desc);
        tg.rShRy = 0.22;
        tg.rShRz = -0.28;
        tg.rElbRx = -0.55;
        tg.wepRx = 2.20;
        tg.wepRy = 0.12;
        tg.wepRz = 0.10;
        tg.lShRx = -2.10 + 0.18 * Math.sin(lp * PI * 2 + 0.5) * (1 - desc);
        tg.lShRy = -0.25;
        tg.lShRz = 0.36;
        tg.lElbRx = -0.72;
        tg.hoverY = Math.max(0, air);
        return false;
      }
      // ground-shattering slam + landing squash
      const a = sub === 'strike' ? easeOutCubic(lp) : 1;
      tg.rootYOff = lerp(0.02, -0.34, a);
      tg.rootPitch = lerp(0.20, 0.36, a);
      tg.rootRoll = 0.02;
      tg.pelvisY = lerp(0.02, -0.26, a);
      tg.pelvisRx = lerp(0.08, 0.20, a);
      tg.pelvisRy = lerp(0.06, 0.08, a);
      tg.pelvisRz = 0.02;
      tg.lHipRx = lerp(0.15, -0.68, a);
      tg.lKneeRx = lerp(0.47, 1.15, a);
      tg.rHipRx = lerp(0.50, 0.50, a);
      tg.rKneeRx = lerp(0.44, 1.08, a);
      tg.spineRx = lerp(-0.07, 0.78, a);
      tg.spineRy = lerp(0.06, 0.10, a);
      tg.spineRz = 0.03;
      tg.headRx = lerp(-0.12, 0.30, a);
      tg.headRy = 0.04;
      tg.headRz = 0.03;
      tg.rShRx = lerp(-2.15, -0.30, a);
      tg.rShRy = lerp(0.22, 0.28, a);
      tg.rShRz = lerp(-0.28, 0.12, a);
      tg.rElbRx = lerp(-0.55, -0.18, a);
      tg.wepRx = lerp(2.20, 2.28, a);
      tg.wepRy = lerp(0.12, 0.10, a);
      tg.wepRz = lerp(0.10, 0.08, a);
      tg.lShRx = lerp(-1.92, -0.45, a);
      tg.lShRy = lerp(-0.25, 0.24, a);
      tg.lShRz = lerp(0.36, -0.12, a);
      tg.lElbRx = lerp(-0.72, -0.25, a);
      tg.hoverY = 0;
      if (sub === 'recovery') {
        blendTargetsToBase(rig, 1 - 0.82 * smoothstep(0, 1, lp));
        return false;
      }
      return lp < 0.55;
    }

    // 2. PLAGUE SWARM ------------------------------------------------------
    if (move === 'plague_swarm') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const sway = Math.sin(time * 2.6 + seed + c * 4.0);
      const arc = Math.sin(c * PI * 2.0 - 0.6);
      tg.rootYOff = -0.08 + 0.02 * Math.sin(time * 2.2 + seed);
      tg.rootPitch = 0.16;
      tg.rootRoll = 0.04 * sway;
      tg.pelvisY = -0.06;
      tg.pelvisRx = 0.10;
      tg.pelvisRy = 0.12 * sway;
      tg.pelvisRz = 0.03 * sway;
      tg.lHipRx = -0.22;
      tg.lKneeRx = 0.42;
      tg.rHipRx = 0.18;
      tg.rKneeRx = 0.40;
      tg.spineRx = 0.40 + 0.05 * Math.sin(time * 2.4 + seed);
      tg.spineRy = 0.36 * sway + 0.12 * arc;
      tg.spineRz = 0.08 * sway;
      tg.headRx = 0.10 + 0.05 * Math.sin(time * 3.1 + seed);
      tg.headRy = -0.26 * sway - 0.08 * arc;
      tg.headRz = 0.04 * sway;
      // Right hand plants hammer upright like a plague staff (totalPitch ≈ +0.32)
      tg.rShRx = -0.40;
      tg.rShRy = 0.15;
      tg.rShRz = -0.26;
      tg.rElbRx = -0.58;
      tg.wepRx = 1.30;
      tg.wepRy = 0.10;
      tg.wepRz = 0.10;
      // Left arm hunched sweeping beckon, fingertips curling
      tg.lShRx = -1.25 + 0.35 * Math.sin(time * 5.2 + seed) - 0.22 * arc;
      tg.lShRy = -0.15 + 0.55 * arc;
      tg.lShRz = 0.58 + 0.28 * Math.cos(time * 3.6 + seed);
      tg.lElbRx = -0.85 + 0.45 * Math.sin(time * 4.4 + seed) + 0.18 * Math.sin(time * 8.0);
      tg.hoverY = 0;
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
      return false;
    }

    // 3. CRYPT SIPHON ------------------------------------------------------
    if (move === 'crypt_siphon') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const inw = smoothstep(0, 0.85, c);
      const pulse = 0.06 * Math.sin(time * 5.5 + seed);
      // Kneeling life-drain stance, arms wide drawing energy inward to chest
      tg.rootYOff = -0.26;
      tg.rootPitch = 0.14;
      tg.rootRoll = 0.02 * Math.sin(time * 1.2 + seed);
      tg.pelvisY = -0.22;
      tg.pelvisRx = 0.10;
      tg.pelvisRy = 0.04;
      tg.pelvisRz = 0.04;
      tg.lHipRx = -0.92;
      tg.lKneeRx = 1.48;
      tg.rHipRx = 0.24;
      tg.rKneeRx = 1.72;
      tg.spineRx = 0.30 + 0.04 * Math.sin(time * 2.8 + seed);
      tg.spineRy = 0.04 * Math.sin(time * 0.9 + seed);
      tg.spineRz = 0.03;
      tg.headRx = 0.20 + 0.05 * Math.sin(time * 3.6 + seed);
      tg.headRy = 0.04 * Math.sin(time * 1.1);
      tg.headRz = 0.025;
      tg.rShRx = lerp(-1.10, -0.76, inw) + pulse;
      tg.rShRy = lerp(0.45, -0.22, inw);
      tg.rShRz = lerp(-0.85, -0.22, inw);
      tg.rElbRx = lerp(-0.35, -1.05, inw);
      tg.wepRx = lerp(2.10, 2.25, inw);
      tg.wepRy = 0.10;
      tg.wepRz = 0.16;
      tg.lShRx = lerp(-1.05, -0.70, inw) + pulse;
      tg.lShRy = lerp(-0.55, 0.25, inw);
      tg.lShRz = lerp(0.95, 0.18, inw);
      tg.lElbRx = lerp(-0.30, -1.18, inw);
      tg.hoverY = 0;
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
      return false;
    }

    // 4. BOOMERANG SCYTHES -------------------------------------------------
    if (move === 'boomerang_scythes') {
      // Twin-arm outward throw before the 3-hit combo (hit = -1)
      if (hit < 0) {
        const u = easeOutCubic(lp);
        tg.rootYOff = lerp(bs.rootYOff, -0.04, u);
        tg.rootPitch = lerp(bs.rootPitch, -0.05, u);
        tg.rootRoll = lerp(bs.rootRoll, 0, u);
        tg.pelvisY = lerp(bs.pelvisY, -0.02, u);
        tg.pelvisRx = lerp(bs.pelvisRx, -0.04, u);
        tg.pelvisRy = lerp(bs.pelvisRy, 0, u);
        tg.pelvisRz = lerp(bs.pelvisRz, 0, u);
        tg.lHipRx = lerp(bs.lHipRx, -0.16, u);
        tg.lKneeRx = lerp(bs.lKneeRx, 0.30, u);
        tg.rHipRx = lerp(bs.rHipRx, 0.14, u);
        tg.rKneeRx = lerp(bs.rKneeRx, 0.30, u);
        tg.spineRx = lerp(bs.spineRx, 0.02, u);
        tg.spineRy = lerp(bs.spineRy, 0, u);
        tg.spineRz = lerp(bs.spineRz, 0, u);
        tg.headRx = lerp(bs.headRx, -0.16, u);
        tg.headRy = lerp(bs.headRy, 0, u);
        tg.headRz = lerp(bs.headRz, 0, u);
        tg.rShRx = lerp(bs.rShRx, -1.02, u);
        tg.rShRy = lerp(bs.rShRy, 0.18, u);
        tg.rShRz = lerp(bs.rShRz, -1.12, u);
        tg.rElbRx = lerp(bs.rElbRx, -0.26, u);
        tg.wepRx = lerp(bs.wepRx, 2.08, u);
        tg.wepRy = lerp(bs.wepRy, 0.12, u);
        tg.wepRz = lerp(bs.wepRz, 0.20, u);
        tg.lShRx = lerp(bs.lShRx, -0.95, u);
        tg.lShRy = lerp(bs.lShRy, -0.15, u);
        tg.lShRz = lerp(bs.lShRz, 1.22, u);
        tg.lElbRx = lerp(bs.lElbRx, -0.22, u);
        tg.hoverY = 0;
        return lp < 0.86;
      }
      const isRec = sub === 'recovery';
      const strikee = isRec ? 2 : hit;
      const hd = strikee === 1 ? -sdir : sdir;
      const a = easeOutCubic(clamp(lp / 0.66, 0, 1));
      if (strikee === 0 || strikee === 1) {
        if (!isRec && sub === 'windup') {
          const c = easeOutQuad(lp);
          tg.rootYOff = -0.06 * c;
          tg.rootPitch = 0.02 * c;
          tg.rootRoll = -0.05 * c * hd;
          tg.pelvisY = -0.04 * c;
          tg.pelvisRx = 0.02 * c;
          tg.pelvisRy = 0.04 - 0.42 * c * hd;
          tg.pelvisRz = -0.05 * c * hd;
          tg.lHipRx = 0.03 - 0.28 * c + (hd > 0 ? 0.22 : -0.05) * c;
          tg.lKneeRx = 0.24 + 0.42 * c;
          tg.rHipRx = 0.03 + 0.10 * c;
          tg.rKneeRx = 0.24 + 0.42 * c;
          tg.spineRx = 0.20 - 0.08 * c;
          tg.spineRy = 0.04 - 0.70 * c * hd;
          tg.spineRz = 0.03 - 0.14 * c * hd;
          tg.headRx = -0.06 - 0.04 * c;
          tg.headRy = 0.04 + 0.42 * c * hd;
          tg.headRz = 0.03;
          tg.rShRx = -0.42 - 0.68 * c;
          tg.rShRy = 0.16 + 0.30 * c * hd;
          tg.rShRz = -0.30 - 0.34 * c * hd;
          tg.rElbRx = -0.56 - 0.32 * c;
          tg.lShRx = -0.32 - 0.70 * c;
          tg.lShRy = -0.12 + 0.25 * c * hd;
          tg.lShRz = 0.32 + 0.12 * c;
          tg.lElbRx = -0.62 - 0.25 * c;
          tg.wepRx = 1.96 - 0.16 * c;
          tg.wepRy = 0.10 - 0.24 * c * hd;
          tg.wepRz = 0.14 + 0.08 * c * hd;
          tg.hoverY = 0;
          return false;
        }
        tg.rootYOff = lerp(-0.06, -0.12, a);
        tg.rootPitch = lerp(0.02, 0.18, a);
        tg.rootRoll = lerp(-0.05, 0.07, a) * hd;
        tg.pelvisY = lerp(-0.04, -0.08, a);
        tg.pelvisRx = lerp(0.02, 0.10, a);
        tg.pelvisRy = 0.04 + lerp(-0.42, 0.38, a) * hd;
        tg.pelvisRz = lerp(-0.05, 0.06, a) * hd;
        tg.lHipRx = hd > 0 ? lerp(-0.03, -0.50, a) : lerp(-0.30, -0.15, a);
        tg.lKneeRx = lerp(0.66, 0.68, a);
        tg.rHipRx = hd > 0 ? lerp(0.13, 0.38, a) : lerp(0.13, 0.06, a);
        tg.rKneeRx = lerp(0.66, 0.62, a);
        tg.spineRx = lerp(0.12, 0.38, a);
        tg.spineRy = 0.04 + lerp(-0.70, 0.60, a) * hd;
        tg.spineRz = 0.03 + lerp(-0.14, 0.15, a) * hd;
        tg.headRx = lerp(-0.10, 0.15, a);
        tg.headRy = 0.04 + lerp(0.42, -0.26, a) * hd;
        tg.headRz = 0.03 + lerp(0, 0.07, a) * hd;
        tg.rShRx = lerp(-1.10, -0.48, a);
        tg.rShRy = 0.16 + lerp(0.30, -0.48, a) * hd;
        tg.rShRz = -0.30 + lerp(-0.34, 0.85, a) * hd;
        tg.rElbRx = lerp(-0.88, -0.30, a);
        tg.lShRx = lerp(-1.02, -0.20, a);
        tg.lShRy = -0.12 + lerp(0.25, 0.20, a) * hd;
        tg.lShRz = lerp(0.44, 0.66, a);
        tg.lElbRx = lerp(-0.87, -0.55, a);
        tg.wepRx = lerp(1.80, 2.48, a);
        tg.wepRy = 0.10 + lerp(-0.24, 0.36, a) * hd;
        tg.wepRz = 0.14 + lerp(0.08, 0.14, a) * hd;
        tg.hoverY = 0;
        if (isRec) {
          blendTargetsToBase(rig, 1 - 0.84 * smoothstep(0, 1, lp));
          return false;
        }
        return lp < 0.88;
      }
      // hit 2: heavy overhead hammer shatter
      if (!isRec && sub === 'windup') {
        const c = easeOutQuad(lp);
        tg.rootYOff = 0.04 * c;
        tg.rootPitch = -0.14 * c;
        tg.rootRoll = 0;
        tg.pelvisY = 0.03 * c;
        tg.pelvisRx = -0.06 * c;
        tg.pelvisRy = -0.08 * c;
        tg.pelvisRz = 0;
        tg.lHipRx = -0.16 * c;
        tg.lKneeRx = 0.24 + 0.10 * c;
        tg.rHipRx = 0.14 * c;
        tg.rKneeRx = 0.24 + 0.08 * c;
        tg.spineRx = 0.20 - 0.42 * c;
        tg.spineRy = 0.04 - 0.12 * c;
        tg.spineRz = 0.03;
        tg.headRx = -0.06 + 0.14 * c;
        tg.headRy = 0.04 + 0.02 * c;
        tg.headRz = 0.03;
        tg.rShRx = -0.42 - 1.53 * c;
        tg.rShRy = 0.16 + 0.08 * c;
        tg.rShRz = -0.30 + 0.08 * c;
        tg.rElbRx = -0.56 - 0.06 * c;
        tg.lShRx = -0.32 - 1.53 * c;
        tg.lShRy = -0.12 - 0.10 * c;
        tg.lShRz = 0.32 - 0.04 * c;
        tg.lElbRx = -0.62 - 0.26 * c;
        tg.wepRx = 1.96 + 0.16 * c;
        tg.wepRy = 0.10 + 0.02 * c;
        tg.wepRz = 0.14 - 0.04 * c;
        tg.hoverY = 0;
        return false;
      }
      tg.rootYOff = lerp(0.04, -0.30, a);
      tg.rootPitch = lerp(-0.14, 0.34, a);
      tg.rootRoll = lerp(0, 0.02, a);
      tg.pelvisY = lerp(0.03, -0.22, a);
      tg.pelvisRx = lerp(-0.06, 0.18, a);
      tg.pelvisRy = lerp(-0.08, 0.08, a);
      tg.pelvisRz = 0;
      tg.lHipRx = lerp(-0.16, -0.62, a);
      tg.lKneeRx = lerp(0.34, 1.08, a);
      tg.rHipRx = lerp(0.14, 0.46, a);
      tg.rKneeRx = lerp(0.32, 1.02, a);
      tg.spineRx = lerp(-0.22, 0.72, a);
      tg.spineRy = lerp(-0.08, 0.10, a);
      tg.spineRz = 0.03;
      tg.headRx = lerp(0.08, 0.28, a);
      tg.headRy = lerp(0.06, 0.04, a);
      tg.headRz = 0.03;
      tg.rShRx = lerp(-1.95, -0.32, a);
      tg.rShRy = lerp(0.24, 0.28, a);
      tg.rShRz = lerp(-0.22, 0.12, a);
      tg.rElbRx = lerp(-0.62, -0.18, a);
      tg.lShRx = lerp(-1.85, -0.42, a);
      tg.lShRy = lerp(-0.22, 0.24, a);
      tg.lShRz = lerp(0.28, -0.10, a);
      tg.lElbRx = lerp(-0.88, -0.25, a);
      tg.wepRx = lerp(2.12, 2.34, a);
      tg.wepRy = lerp(0.12, 0.10, a);
      tg.wepRz = lerp(0.10, 0.08, a);
      tg.hoverY = 0;
      if (isRec) {
        blendTargetsToBase(rig, 1 - 0.84 * smoothstep(0, 1, lp));
        return false;
      }
      return lp < 0.88;
    }

    // 5. PESTILENCE VORTEX -------------------------------------------------
    if (move === 'pestilence_vortex') {
      const c = sub === 'windup' ? 0 : (sub === 'recovery' ? 1 : lp);
      const wPhase = time * 3.1 + seed + c * 6.0;
      const sway = Math.sin(wPhase);
      const sway2 = Math.cos(wPhase);
      tg.rootYOff = 0.07 + 0.03 * Math.sin(time * 6.2 + seed);
      tg.rootPitch = -0.04 + 0.04 * sway2;
      tg.rootRoll = 0.06 * sway;
      tg.pelvisY = 0.05;
      tg.pelvisRx = -0.02;
      tg.pelvisRy = 0.20 * sway;
      tg.pelvisRz = 0.05 * sway2;
      tg.lHipRx = -0.20;
      tg.lKneeRx = 0.36;
      tg.rHipRx = 0.18;
      tg.rKneeRx = 0.34;
      tg.spineRx = -0.10 + 0.05 * Math.sin(time * 6.2 + seed);
      tg.spineRy = 0.34 * sway;
      tg.spineRz = 0.12 * sway2;
      tg.headRx = -0.22 + 0.05 * Math.sin(time * 3.4 + seed);
      tg.headRy = -0.20 * sway;
      tg.headRz = 0.10 * sway2;
      // Arms wide, torso swaying, channeling swirling rot storm
      tg.rShRx = -1.10 + 0.14 * Math.sin(time * 3.8 + seed);
      tg.rShRy = 0.20 + 0.22 * sway2;
      tg.rShRz = -1.20 + 0.16 * Math.cos(time * 3.8 + seed);
      tg.rElbRx = -0.30 + 0.14 * Math.sin(time * 4.6 + 1);
      tg.wepRx = 2.15 + 0.22 * Math.sin(time * 3.8 + 0.7 + seed);
      tg.wepRy = 0.12 + 0.18 * sway;
      tg.wepRz = 0.20 + 0.12 * Math.cos(time * 3.8 + seed);
      tg.lShRx = -1.05 - 0.14 * Math.sin(time * 3.8 + 0.6 + seed);
      tg.lShRy = -0.20 - 0.22 * sway2;
      tg.lShRz = 1.30 + 0.16 * Math.sin(time * 3.8 + 0.7 + seed);
      tg.lElbRx = -0.28 - 0.16 * Math.sin(time * 4.6);
      tg.hoverY = 0;
      if (sub === 'windup') blendTargetsToBase(rig, easeOutQuad(lp));
      else if (sub === 'recovery') blendTargetsToBase(rig, 1 - 0.86 * smoothstep(0, 1, lp));
      return false;
    }

    return false;
  }

  // --------------------------------------------------------------------------
  // Public: evalMorvathPose(e, dt, timeVal)
  // --------------------------------------------------------------------------
  function evalMorvathPose(e, dt, timeVal) {
    if (!e || typeof e !== 'object') e = EMPTY_ENTITY;
    const rig = getMorvathRig(e);
    const pose = rig.pose;
    const time = finiteNum(timeVal, 0);
    const seed = rig.seed;
    const facing = readFacing(e);
    const vx = finiteNum(e.vx, 0);
    const vz = finiteNum(e.vz, 0);
    const spd = Math.sqrt(vx * vx + vz * vz);
    const speedRef = Math.max(1, finiteNum(e.speed, 3.0));
    let mv = clamp(spd / speedRef, 0, 1.25);
    if (e.moving && mv < 0.4) mv = 0.55;
    const stride = readStride(e, time, mv > 0.05);
    const sw = Math.sin(stride);
    const cw = Math.cos(stride);
    const air = Math.max(0, finiteNum(e.airborneHeight, 0));
    const staggerTimer = finiteNum(e.staggerTimer, 0);
    const dying = !!e.dying;
    const deathP = readDeathProgress(e);
    const ptActive = isPhaseTransitionActive(e);

    setMorvathBase(rig, e, time, seed, stride, sw, cw, mv, air);
    snapshotBase(rig);
    injectHitImpulse(rig, e, facing, 1.0);

    let trail = false;
    if (dying) {
      applyMorvathDeath(rig, e, time, seed, deathP);
    } else if (staggerTimer > 0) {
      applyMorvathStagger(rig, e, time, seed, readStaggerProgress(e));
    } else if (ptActive) {
      applyMorvathPhaseTransition(rig, e, time, seed, readPhaseTransition(e, 'morvath'));
    } else if (e.bossMove) {
      const move = resolveMorvathMove(e);
      if (move) trail = applyMorvathMove(rig, e, move, time, seed, stride, sw, cw, mv, air);
    }

    driveRig(rig, dt);
    if (pose.hoverY < 0) pose.hoverY = 0;
    pose.trailActive = !!trail;
    return pose;
  }

  // ==========================================================================
  // REGULAR ENEMIES — all archetypes
  // ==========================================================================
  const ENEMY_ARCH_SCALE = {
    skeleton: [1.08, 0.92],
    cultist: [0.92, 1.0],
    ghoul: [0.95, 1.04],
    knight: [0.95, 1.08],
    demon: [0.82, 1.05],
    imp: [1.38, 0.85],
    hound: [1.22, 0.95],
    spider: [1.30, 0.95],
    golem: [0.55, 0.95],
    wraith: [0.75, 0.9]
  };

  function resolveEnemyArch(e) {
    let raw = e.meshType;
    if (typeof raw !== 'string' || raw.length === 0) raw = e.typeId;
    if (typeof raw !== 'string' || raw.length === 0) raw = e.type;
    if (typeof raw !== 'string' || raw.length === 0) raw = e.kind;
    if (typeof raw !== 'string' || raw.length === 0) raw = e.archetype;
    if (typeof raw !== 'string' || raw.length === 0) raw = 'skeleton';
    const s = raw.toLowerCase();
    if (s.indexOf('hound') !== -1 || s.indexOf('wolf') !== -1) return 'hound';
    if (s.indexOf('spider') !== -1) return 'spider';
    if (s.indexOf('golem') !== -1 || s.indexOf('juggernaut') !== -1) return 'golem';
    if (s.indexOf('wraith') !== -1 || s.indexOf('ghost') !== -1) return 'wraith';
    if (s.indexOf('imp') !== -1) return 'imp';
    if (s.indexOf('skeleton') !== -1 || s.indexOf('bone') !== -1) return 'skeleton';
    if (s.indexOf('cult') !== -1 || s.indexOf('mage') !== -1 || s.indexOf('warlock') !== -1 || s.indexOf('acolyte') !== -1) return 'cultist';
    if (s.indexOf('ghoul') !== -1 || s.indexOf('zombie') !== -1 || s.indexOf('fallen') !== -1) return 'ghoul';
    if (s.indexOf('demon') !== -1 || s.indexOf('brute') !== -1) return 'demon';
    if (s.indexOf('knight') !== -1) return 'knight';
    return 'knight';
  }

  function resolveIsArcher(e) {
    let raw = e.meshType;
    if (typeof raw === 'string' && raw.toLowerCase().indexOf('archer') !== -1) return true;
    raw = e.typeId;
    if (typeof raw === 'string' && raw.toLowerCase().indexOf('archer') !== -1) return true;
    raw = e.type;
    if (typeof raw === 'string' && raw.toLowerCase().indexOf('archer') !== -1) return true;
    raw = e.kind;
    if (typeof raw === 'string' && raw.toLowerCase().indexOf('archer') !== -1) return true;
    raw = e.archetype;
    if (typeof raw === 'string' && raw.toLowerCase().indexOf('archer') !== -1) return true;
    if (e.weapon === 'bow') return true;
    return false;
  }

  function getEnemyRig(e) {
    let rig = enemyRigs.get(e);
    if (!rig) {
      const arch = resolveEnemyArch(e);
      const sc = ENEMY_ARCH_SCALE[arch] || ENEMY_ARCH_SCALE.knight;
      rig = createRig(ENEMY_FIELDS, ENEMY_EXTRA, sc[0], sc[1]);
      rig.arch = arch;
      rig.isArcher = resolveIsArcher(e);
      rig.seed = seedFromEntity(e);
      let ds = (rig.seed * 0.61803398875) % 1;
      if (ds < 0) ds += 1;
      rig.deathSeed = ds;
      enemyRigs.set(e, rig);
    }
    return rig;
  }

  // --------------------------------------------------------------------------
  // Enemy base locomotion / stance per archetype
  // --------------------------------------------------------------------------
  function setEnemyBase(rig, arch, e, time, seed, facing, stride, sw, cw, mv, vx, vz) {
    const tg = rig.targets;
    const br = Math.sin(time * 2.0 + seed);
    const sn = Math.sin(facing);
    const cs = Math.cos(facing);

    if (arch === 'skeleton') {
      const b = Math.sin(time * 3.2 + seed);
      tg.rootYOff = Math.abs(sw) * 0.035 * mv + b * 0.008;
      tg.rootPitch = 0.04 + 0.05 * mv;
      tg.rootRoll = -sw * 0.03 * mv;
      tg.pelvisY = -0.01 - Math.abs(sw) * 0.03 * mv;
      tg.pelvisRx = 0.04;
      tg.pelvisRy = sw * 0.10 * mv;
      tg.pelvisRz = cw * 0.03 * mv;
      tg.lHipRx = 0.03 - sw * 0.55 * mv;
      tg.lKneeRx = 0.14 + Math.max(0, cw) * 0.80 * mv + Math.max(0, -sw) * 0.10 * mv;
      tg.rHipRx = 0.03 + sw * 0.55 * mv;
      tg.rKneeRx = 0.14 + Math.max(0, -cw) * 0.80 * mv + Math.max(0, sw) * 0.10 * mv;
      tg.spineRx = 0.10 + 0.025 * b - 0.02 * mv;
      tg.spineRy = -0.18 - sw * 0.15 * mv;
      tg.spineRz = Math.sin(time * 5.8 + seed) * 0.025 + sw * 0.02 * mv;
      tg.headRx = -0.06 - 0.02 * b + 0.05 * mv;
      // twitchy skull scan
      tg.headRy = 0.16 + Math.sin(time * 2.4 + seed) * 0.14 + Math.sin(time * 7.3 + seed * 3) * 0.04 - sw * 0.05 * mv;
      tg.headRz = Math.sin(time * 1.9 + seed * 2) * 0.035;
      if (rig.isArcher || e.weapon === 'bow' || e.ai === 'ranged') {
        // Bow mounted in LEFT hand (+X): wepRx cancels left arm pitch so bow stays vertical (totalPitch === 0)
        tg.lShRx = -1.04 + 0.03 * b - sw * 0.08 * mv;
        tg.lShRy = 0.04;
        tg.lShRz = 0.08;
        tg.lElbRx = -0.28 + 0.02 * b;
        tg.rShRx = -0.82 + 0.03 * b + sw * 0.12 * mv;
        tg.rShRy = 0.08;
        tg.rShRz = -0.14;
        tg.rElbRx = -1.32 + 0.04 * b;
        tg.wepRx = -(tg.lShRx + tg.lElbRx);
        tg.wepRy = 0.0;
        tg.wepRz = 0.0;
      } else {
        // Melee skeleton: right hand forward-up guard (totalPitch ≈ +0.78), left buckler outward
        tg.rShRx = -0.34 + 0.03 * b + sw * 0.24 * mv;
        tg.rShRy = 0.04;
        tg.rShRz = -0.18;
        tg.rElbRx = -0.46 + 0.04 * b;
        tg.lShRx = -0.42 - sw * 0.18 * mv + 0.03 * b;
        tg.lShRy = 0.10;
        tg.lShRz = 0.26;
        tg.lElbRx = -0.78 + 0.04 * b;
        tg.wepRx = 1.58 - 0.04 * b;
        tg.wepRy = 0.04;
        tg.wepRz = 0.12;
      }
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'cultist') {
      const b = Math.sin(time * 2.1 + seed);
      const sway = Math.sin(time * 1.35 + seed);
      tg.rootYOff = 0.012 * b + Math.abs(sw * 2.0) * 0.012 * mv;
      tg.rootPitch = 0.10 + 0.03 * b + 0.04 * mv;
      tg.rootRoll = sway * 0.025 - sw * 0.02 * mv;
      tg.pelvisY = -0.03 + 0.01 * b;
      tg.pelvisRx = 0.06;
      tg.pelvisRy = sw * 0.08 * mv;
      tg.pelvisRz = sway * 0.03;
      tg.lHipRx = 0.02 - sw * 0.22 * mv;
      tg.lKneeRx = 0.12 + Math.max(0, cw) * 0.34 * mv;
      tg.rHipRx = 0.02 + sw * 0.22 * mv;
      tg.rKneeRx = 0.12 + Math.max(0, -cw) * 0.34 * mv;
      tg.spineRx = 0.22 + 0.045 * b - 0.02 * mv;
      tg.spineRy = -0.08 - sw * 0.10 * mv;
      tg.spineRz = sway * 0.055 + Math.sin(time * 2.7 + seed) * 0.02;
      tg.headRx = -0.14 + 0.05 * b;
      tg.headRy = 0.08 * Math.sin(time * 0.8 + seed) - sw * 0.04 * mv;
      tg.headRz = 0.03 * Math.sin(time * 1.6 + seed);
      // Staff held upright-forward in right hand (totalPitch ≈ +0.18)
      tg.rShRx = -0.56 + 0.06 * b + sw * 0.08 * mv;
      tg.rShRy = 0.05;
      tg.rShRz = -0.18;
      tg.rElbRx = -0.62 + 0.05 * b;
      tg.lShRx = -0.55 - 0.07 * Math.sin(time * 1.5 + seed + 0.5) - sw * 0.10 * mv;
      tg.lShRy = 0.04;
      tg.lShRz = 0.28;
      tg.lElbRx = -0.82 - 0.05 * b;
      tg.wepRx = 1.36 - 0.06 * b;
      tg.wepRy = 0.04;
      tg.wepRz = 0.10;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'ghoul') {
      const b = Math.sin(time * 1.7 + seed);
      const lurch = Math.sin(time * 1.4 + seed);
      tg.rootYOff = Math.abs(sw) * 0.055 * mv + 0.008 * b;
      tg.rootPitch = 0.10 + 0.05 * mv;
      tg.rootRoll = 0.06 * sw * mv + 0.03 * lurch;
      tg.pelvisY = -0.04 - Math.abs(sw) * 0.035 * mv;
      tg.pelvisRx = 0.08;
      tg.pelvisRy = sw * 0.14 * mv;
      tg.pelvisRz = 0.08 * sw * mv + 0.02 * lurch;
      // asymmetric limp: left leg drags, right leg drives
      tg.lHipRx = 0.04 - sw * 0.24 * mv;
      tg.lKneeRx = 0.26 + Math.max(0, cw) * 0.30 * mv;
      tg.rHipRx = 0.02 + sw * 0.46 * mv;
      tg.rKneeRx = 0.32 + Math.max(0, -cw) * 0.62 * mv + Math.max(0, sw) * 0.10 * mv;
      tg.spineRx = 0.30 + 0.04 * b + 0.05 * mv;
      tg.spineRy = -0.12 - sw * 0.14 * mv;
      tg.spineRz = 0.08 * lurch + 0.06 * sw * mv;
      tg.headRx = 0.18 + 0.06 * Math.sin(time * 1.9 + seed);
      tg.headRy = 0.20 * Math.sin(time * 0.9 + seed * 2) - sw * 0.06 * mv;
      tg.headRz = -0.24 + 0.05 * Math.sin(time * 1.4 + seed);
      // uneven grasping arms (right blade guard totalPitch ≈ +0.81)
      tg.rShRx = -0.62 + 0.08 * Math.sin(time * 2.0 + seed) + sw * 0.14 * mv;
      tg.rShRy = 0.04;
      tg.rShRz = -0.22;
      tg.rElbRx = -0.45 + 0.06 * Math.sin(time * 1.6 + seed);
      tg.lShRx = -0.70 - 0.10 * Math.sin(time * 2.0 + seed + 1.1) - sw * 0.12 * mv;
      tg.lShRy = 0.05;
      tg.lShRz = 0.25;
      tg.lElbRx = -0.62 + 0.06 * Math.sin(time * 1.5 + seed);
      tg.wepRx = 1.88;
      tg.wepRy = 0.05;
      tg.wepRz = 0.12;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'knight') {
      const b = Math.sin(time * 1.9 + seed);
      tg.rootYOff = Math.abs(sw) * 0.03 * mv + 0.006 * b - 0.01;
      tg.rootPitch = 0.04 + 0.06 * mv;
      tg.rootRoll = -sw * 0.025 * mv;
      tg.pelvisY = -0.025 - Math.abs(sw) * 0.028 * mv;
      tg.pelvisRx = 0.05;
      tg.pelvisRy = sw * 0.11 * mv;
      tg.pelvisRz = cw * 0.03 * mv;
      tg.lHipRx = 0.02 - sw * 0.44 * mv;
      tg.lKneeRx = 0.20 + Math.max(0, cw) * 0.68 * mv + Math.max(0, -sw) * 0.08 * mv;
      tg.rHipRx = 0.02 + sw * 0.44 * mv;
      tg.rKneeRx = 0.20 + Math.max(0, -cw) * 0.68 * mv + Math.max(0, sw) * 0.08 * mv;
      tg.spineRx = 0.08 + 0.018 * b - 0.02 * mv;
      tg.spineRy = -0.10 - sw * 0.13 * mv;
      tg.spineRz = sw * 0.025 * mv + 0.01 * Math.sin(time * 0.8 + seed);
      tg.headRx = -0.02 - 0.015 * b + 0.04 * mv;
      tg.headRy = 0.04 * Math.sin(time * 0.7 + seed) - sw * 0.04 * mv;
      tg.headRz = 0.01 * Math.sin(time * 0.9 + seed);
      // Martial forward-up guard (totalPitch ≈ +0.82), left flank arm outward
      tg.rShRx = -0.36 + 0.03 * b + sw * 0.12 * mv;
      tg.rShRy = 0.05;
      tg.rShRz = -0.18;
      tg.rElbRx = -0.48 + 0.03 * b;
      tg.lShRx = -0.34 - sw * 0.14 * mv + 0.03 * b;
      tg.lShRy = 0.08;
      tg.lShRz = 0.24;
      tg.lElbRx = -0.68 + 0.03 * b;
      tg.wepRx = 1.66 - 0.03 * b;
      tg.wepRy = 0.04;
      tg.wepRz = 0.14;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'demon') {
      const b = Math.sin(time * 1.5 + seed);
      tg.rootYOff = Math.abs(sw) * 0.055 * mv + 0.012 * b;
      tg.rootPitch = 0.08 + 0.06 * mv;
      tg.rootRoll = 0.07 * sw * mv + 0.02 * Math.sin(time * 0.6 + seed);
      tg.pelvisY = -0.03 - Math.abs(sw) * 0.055 * mv;
      tg.pelvisRx = 0.07 + 0.02 * mv;
      tg.pelvisRy = sw * 0.17 * mv;
      tg.pelvisRz = cw * 0.075 * mv;
      tg.lHipRx = 0.03 - sw * 0.40 * mv;
      tg.lKneeRx = 0.24 + Math.max(0, cw) * 0.58 * mv + Math.max(0, -sw) * 0.12 * mv;
      tg.rHipRx = 0.03 + sw * 0.40 * mv;
      tg.rKneeRx = 0.24 + Math.max(0, -cw) * 0.58 * mv + Math.max(0, sw) * 0.12 * mv;
      tg.spineRx = 0.16 + 0.035 * b - 0.02 * mv;
      tg.spineRy = -sw * 0.12 * mv;
      tg.spineRz = -0.07 * sw * mv + 0.025 * Math.sin(time * 0.9 + seed);
      tg.headRx = 0.05 - 0.03 * b + 0.04 * mv;
      tg.headRy = 0.08 * Math.sin(time * 0.7 + seed * 2) - sw * 0.05 * mv;
      tg.headRz = 0.025 * Math.sin(time * 0.8 + seed);
      // heavy axe held in forward-up guard (totalPitch ≈ +0.92)
      tg.rShRx = -0.38 + 0.04 * b + sw * 0.10 * mv;
      tg.rShRy = 0.10;
      tg.rShRz = -0.26;
      tg.rElbRx = -0.52 + 0.04 * b;
      tg.wepRx = 1.82 - 0.04 * b;
      tg.wepRy = 0.06;
      tg.wepRz = 0.14;
      tg.lShRx = -0.25 + sw * 0.30 * mv + 0.04 * b;
      tg.lShRy = 0.0;
      tg.lShRz = 0.25;
      tg.lElbRx = -0.55 + 0.04 * b;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'imp') {
      const flapT = time * 34 + seed * 3;
      const flap = Math.sin(flapT) * (0.55 + 0.22 * mv) + Math.sin(time * 7.3 + seed) * 0.10;
      tg.rootYOff = 0.05 + Math.abs(Math.sin(stride)) * 0.07 * mv + 0.025 * Math.sin(time * 6.5 + seed) + 0.01 * br;
      tg.rootPitch = 0.14 + 0.06 * mv;
      tg.rootRoll = sw * 0.05 * mv + 0.03 * Math.sin(flapT * 0.5);
      tg.pelvisY = -0.10 - Math.abs(Math.sin(stride)) * 0.03 * mv;
      tg.pelvisRx = 0.10;
      tg.pelvisRy = sw * 0.14 * mv;
      tg.pelvisRz = cw * 0.04 * mv;
      tg.lHipRx = -0.10 - sw * 0.72 * mv;
      tg.lKneeRx = 0.55 + Math.max(0, cw) * 0.62 * mv;
      tg.rHipRx = -0.10 + sw * 0.72 * mv;
      tg.rKneeRx = 0.55 + Math.max(0, -cw) * 0.62 * mv;
      tg.spineRx = 0.34 + 0.06 * br + 0.08 * Math.abs(sw) * mv;
      tg.spineRy = -sw * 0.14 * mv;
      tg.spineRz = Math.sin(time * 4.4 + seed) * 0.035;
      tg.headRx = -0.22 - 0.03 * br + 0.05 * mv;
      tg.headRy = 0.10 * Math.sin(time * 3.1 + seed * 2);
      tg.headRz = 0.04 * Math.sin(time * 2.3 + seed);
      tg.rShRx = -0.60 + 0.08 * Math.sin(time * 2.5 + seed) + sw * 0.20 * mv;
      tg.rShRy = 0.10;
      tg.rShRz = -0.35;
      tg.rElbRx = -1.00 + 0.08 * Math.sin(time * 3.6 + seed);
      tg.lShRx = -0.55 - 0.08 * Math.sin(time * 2.5 + seed) - sw * 0.20 * mv;
      tg.lShRy = -0.10;
      tg.lShRz = 0.35;
      tg.lElbRx = -1.00 - 0.08 * Math.sin(time * 3.6 + seed);
      tg.wepRx = 0.60;
      tg.wepRy = 0.05;
      tg.wepRz = -0.05;
      tg.wingFlap = flap;
      tg.hoverY = 0.10 + 0.02 * Math.sin(time * 2.3 + seed);
    } else if (arch === 'hound') {
      const idleW = 1 - clamp(mv * 1.2, 0, 1);
      const b = Math.sin(time * 3.0 + seed) * idleW;
      const ab = Math.abs(Math.sin(stride));
      // bounding quadruped gallop: spine pitch arch/extend synced to stride
      tg.rootYOff = 0.02 * b + ab * 0.16 * mv;
      tg.rootPitch = -0.04 + 0.17 * Math.sin(stride - 0.6) * mv + 0.02 * b;
      tg.rootRoll = 0.05 * Math.sin(stride + 0.4) * mv;
      tg.pelvisY = 0.02 + 0.025 * Math.sin(stride * 2) * mv;
      tg.pelvisRx = 0.04 - 0.08 * Math.sin(stride - 0.3) * mv;
      tg.pelvisRy = 0.04 * Math.sin(stride) * mv;
      tg.pelvisRz = 0.05 * Math.sin(stride + 0.7) * mv;
      tg.lHipRx = -0.05 + 0.62 * Math.sin(stride + 0.2) * mv;
      tg.lKneeRx = 0.16 + Math.max(0, -Math.sin(stride + 0.2)) * 0.85 * mv + 0.12 * ab * mv;
      tg.rHipRx = -0.05 + 0.62 * Math.sin(stride + 0.8) * mv;
      tg.rKneeRx = 0.16 + Math.max(0, -Math.sin(stride + 0.8)) * 0.85 * mv + 0.12 * ab * mv;
      tg.spineRx = 0.05 - 0.14 * Math.sin(stride + 0.5) * mv + 0.02 * b;
      tg.spineRy = 0.03 * Math.sin(stride) * mv;
      tg.spineRz = -0.04 * Math.sin(stride + 1.1) * mv;
      tg.headRx = -0.05 + 0.10 * Math.sin(stride - 0.9) * mv + 0.03 * b;
      tg.headRy = 0.05 * Math.sin(time * 1.3 + seed) * idleW;
      tg.headRz = 0.03 * Math.sin(time * 1.1 + seed) * idleW;
      tg.rShRx = -0.10 + 0.45 * Math.sin(stride + 0.6) * mv;
      tg.rShRy = 0.0;
      tg.rShRz = -0.12;
      tg.rElbRx = -0.25 - 0.25 * Math.max(0, Math.sin(stride + 0.9)) * mv;
      tg.lShRx = -0.10 + 0.45 * Math.sin(stride + 0.1) * mv;
      tg.lShRy = 0.0;
      tg.lShRz = 0.12;
      tg.lElbRx = -0.25 - 0.25 * Math.max(0, Math.sin(stride + 0.4)) * mv;
      tg.wepRx = 0;
      tg.wepRy = 0;
      tg.wepRz = 0;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'spider') {
      const idleF = 1 - clamp(mv * 1.2, 0, 1);
      const skit = Math.sin(time * 4.8 + seed) * idleF;
      const s2 = Math.sin(stride * 2);
      const surf = Math.abs(Math.sin(stride * 2 + 0.5));
      tg.rootYOff = 0.02 + surf * 0.035 * mv + 0.015 * skit;
      tg.rootPitch = 0.02 + 0.03 * Math.sin(stride * 2 + 0.7) * mv;
      tg.rootRoll = 0.11 * Math.sin(stride) * mv + 0.05 * skit;
      tg.pelvisY = 0.03 + 0.02 * Math.sin(stride * 2 + 0.3) * mv;
      tg.pelvisRx = 0.02;
      tg.pelvisRy = 0.10 * Math.sin(stride + 0.4) * mv;
      tg.pelvisRz = 0.06 * s2 * mv;
      tg.lHipRx = -0.05 + 0.45 * Math.sin(stride) * mv;
      tg.lKneeRx = 0.30 + 0.35 * Math.max(0, Math.sin(stride + 0.8)) * mv;
      tg.rHipRx = -0.05 - 0.45 * Math.sin(stride) * mv;
      tg.rKneeRx = 0.30 + 0.35 * Math.max(0, -Math.sin(stride + 0.8)) * mv;
      tg.rShRx = -0.15 + 0.40 * Math.sin(stride + 1.3) * mv;
      tg.rShRy = 0.0;
      tg.rShRz = -0.35 + 0.20 * Math.cos(stride) * mv;
      tg.rElbRx = -0.30 - 0.30 * Math.max(0, Math.sin(stride + 1.9)) * mv;
      tg.lShRx = -0.15 + 0.40 * Math.sin(stride + 0.5) * mv;
      tg.lShRy = 0.0;
      tg.lShRz = 0.35 - 0.20 * Math.cos(stride) * mv;
      tg.lElbRx = -0.30 - 0.30 * Math.max(0, Math.sin(stride + 1.1)) * mv;
      tg.spineRx = 0.04 + 0.04 * s2 * mv;
      tg.spineRy = 0.08 * Math.sin(stride + 0.5) * mv;
      tg.spineRz = 0.05 * Math.sin(stride * 2 + 0.4) * mv;
      tg.headRx = -0.05;
      tg.headRy = 0.08 * Math.sin(stride + 0.3) * mv;
      tg.headRz = 0.04 * s2 * mv;
      tg.wepRx = 0;
      tg.wepRy = 0;
      tg.wepRz = 0;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else if (arch === 'golem') {
      const b = Math.sin(time * 1.35 + seed);
      tg.rootYOff = Math.abs(sw) * 0.06 * mv + 0.015 * b - 0.02;
      tg.rootPitch = 0.06 + 0.05 * mv - 0.02 * b;
      tg.rootRoll = 0.10 * sw * mv + 0.03 * Math.sin(time * 0.75 + seed) * (1 - clamp(mv, 0, 1));
      tg.pelvisY = -0.03 - Math.abs(sw) * 0.05 * mv;
      tg.pelvisRx = 0.06 + 0.04 * mv;
      tg.pelvisRy = -sw * 0.14 * mv;
      tg.pelvisRz = 0.06 * sw * mv;
      tg.lHipRx = 0.02 - sw * 0.38 * mv;
      tg.lKneeRx = 0.22 + Math.max(0, cw) * 0.56 * mv + Math.max(0, -sw) * 0.10 * mv;
      tg.rHipRx = 0.02 + sw * 0.38 * mv;
      tg.rKneeRx = 0.22 + Math.max(0, -cw) * 0.56 * mv + Math.max(0, sw) * 0.10 * mv;
      tg.spineRx = 0.16 + 0.04 * b + 0.025 * Math.sin(stride * 2 + 0.5) * mv;
      tg.spineRy = sw * 0.16 * mv;
      tg.spineRz = -0.07 * sw * mv + 0.02 * Math.sin(time * 0.8 + seed);
      tg.headRx = 0.04 - 0.025 * b + 0.03 * mv;
      tg.headRy = -sw * 0.08 * mv + 0.05 * Math.sin(time * 0.6 + seed) * (1 - clamp(mv, 0, 1));
      tg.headRz = 0.02 * Math.sin(time * 0.9 + seed) * (1 - clamp(mv, 0, 1));
      // massive stone arms swing heavily
      tg.rShRx = -0.42 + 0.04 * b + sw * 0.30 * mv;
      tg.rShRy = 0.05;
      tg.rShRz = -0.22;
      tg.rElbRx = -0.45 + 0.04 * b;
      tg.lShRx = -0.36 - sw * 0.30 * mv + 0.04 * b;
      tg.lShRy = -0.05;
      tg.lShRz = 0.22;
      tg.lElbRx = -0.50 + 0.04 * b;
      tg.wepRx = 0.40;
      tg.wepRy = 0.05;
      tg.wepRz = 0;
      tg.wingFlap = 0;
      tg.hoverY = 0;
    } else {
      // wraith: silky figure-8 ethereal levitation + velocity-banked lean
      const t1 = time * 0.9 + seed;
      const x8 = Math.sin(t1);
      const y8 = Math.sin(t1 * 2.0 + 0.7);
      const ref = Math.max(1, finiteNum(e.speed, 4.7));
      const vFwd = vx * sn + vz * cs;
      const vLat = vx * cs - vz * sn;
      const lean = clamp(vFwd / ref, -1, 1.3);
      const bank = clamp(vLat / ref, -1, 1);
      tg.rootYOff = 0.02 * Math.sin(time * 1.1 + seed);
      tg.rootPitch = 0.04 * lean + 0.035 * Math.sin(time * 1.05 + seed);
      tg.rootRoll = -0.24 * bank + 0.06 * Math.sin(time * 0.8 + seed);
      tg.pelvisY = 0.03 * y8;
      tg.pelvisRx = 0.03 * lean;
      tg.pelvisRy = 0.10 * x8;
      tg.pelvisRz = 0.05 * x8;
      tg.lHipRx = 0.16 + 0.10 * Math.sin(time * 1.4 + seed);
      tg.lKneeRx = 0.30 + 0.08 * Math.sin(time * 1.4 + seed + 0.8);
      tg.rHipRx = 0.10 + 0.10 * Math.sin(time * 1.4 + seed + 1.6);
      tg.rKneeRx = 0.28 + 0.08 * Math.sin(time * 1.4 + seed + 2.4);
      tg.spineRx = 0.06 + 0.05 * y8 - 0.06 * lean;
      tg.spineRy = 0.14 * y8;
      tg.spineRz = 0.10 * x8;
      tg.headRx = -0.05 + 0.04 * Math.sin(time * 1.2 + seed) - 0.03 * lean;
      tg.headRy = 0.16 * y8;
      tg.headRz = 0.06 * x8;
      tg.rShRx = -0.55 + 0.16 * Math.sin(time * 1.3 + seed) - 0.30 * lean;
      tg.rShRy = 0.08 + 0.10 * x8;
      tg.rShRz = -0.42 - 0.10 * x8;
      tg.rElbRx = -0.55 + 0.14 * Math.sin(time * 1.1 + seed + 1);
      tg.lShRx = -0.45 + 0.16 * Math.sin(time * 1.3 + seed + 0.9) - 0.30 * lean;
      tg.lShRy = -0.08 - 0.10 * x8;
      tg.lShRz = 0.42 + 0.10 * x8;
      tg.lElbRx = -0.52 + 0.14 * Math.sin(time * 1.1 + seed + 1.9);
      tg.wepRx = 0.30 + 0.10 * Math.sin(time * 1.2 + seed);
      tg.wepRy = 0.05;
      tg.wepRz = -0.05;
      tg.wingFlap = 0;
      tg.hoverY = 0.62 + 0.15 * Math.sin(time * 1.12 + seed) + 0.06 * Math.sin(time * 0.63 + seed * 2) + 0.10 * mv + 0.05 * lean;
    }
  }

  // --------------------------------------------------------------------------
  // Attack overlays: additive coil / strike deltas relative to base pose.
  // styleId: 1 cast, 2 sweep, 3 thrust/lunge, 4 overhead,
  //          5 imp, 6 hound, 7 spider, 8 golem, 9 wraith
  // --------------------------------------------------------------------------
  function applyEnemyAttack(tg, styleId, c, s) {
    if (styleId === 1) {
      // Cast / channel: raise staff tall -> extend forward-up (totalPitch ≈ +0.10 -> +0.76)
      tg.rootYOff += 0.02 * c - 0.04 * s;
      tg.rootPitch += 0.04 * s;
      tg.pelvisY += -0.03 * c - 0.03 * s;
      tg.lHipRx += -0.10 * s;
      tg.lKneeRx += 0.08 * c + 0.20 * s;
      tg.rHipRx += 0.10 * s;
      tg.rKneeRx += 0.06 * c + 0.16 * s;
      tg.spineRx += -0.16 * c + 0.20 * s;
      tg.spineRy += -0.20 * c + 0.24 * s;
      tg.headRx += -0.12 * c + 0.08 * s;
      tg.headRy += 0.10 * c - 0.08 * s;
      tg.rShRx += -0.50 * c - 0.28 * s;
      tg.rShRz += -0.10 * c + 0.08 * s;
      tg.rElbRx += -0.14 * c + 0.24 * s;
      tg.wepRx += 0.56 * c + 0.62 * s;
      tg.wepRz += 0.04 * c + 0.06 * s;
      tg.lShRx += -0.55 * c + 0.35 * s;
      tg.lShRz += 0.20 * c - 0.10 * s;
      tg.lElbRx += -0.25 * c + 0.30 * s;
    } else if (styleId === 2) {
      // Sweep / cleave: big torso coil -> wide horizontal follow-through (totalPitch ≈ -0.08 -> +1.56)
      tg.rootYOff += -0.04 * c - 0.06 * s;
      tg.rootPitch += 0.02 * c + 0.10 * s;
      tg.rootRoll += -0.03 * c + 0.04 * s;
      tg.pelvisY += -0.04 * c - 0.05 * s;
      tg.pelvisRy += -0.18 * c + 0.22 * s;
      tg.lHipRx += -0.10 * c - 0.18 * s;
      tg.lKneeRx += 0.18 * c + 0.14 * s;
      tg.rHipRx += 0.08 * c + 0.12 * s;
      tg.rKneeRx += 0.16 * c + 0.12 * s;
      tg.spineRx += -0.08 * c + 0.22 * s;
      tg.spineRy += -0.55 * c + 0.58 * s;
      tg.spineRz += -0.08 * c + 0.10 * s;
      tg.headRx += 0.02 * c + 0.08 * s;
      tg.headRy += 0.25 * c - 0.20 * s;
      tg.rShRx += -0.52 * c + 0.08 * s;
      tg.rShRy += 0.25 * c - 0.52 * s;
      tg.rShRz += -0.45 * c + 0.80 * s;
      tg.rElbRx += -0.22 * c + 0.36 * s;
      tg.wepRx += -0.12 * c + 0.34 * s;
      tg.wepRy += -0.18 * c + 0.36 * s;
      tg.wepRz += 0.24 * c + 0.18 * s;
      tg.lShRx += -0.35 * c + 0.20 * s;
      tg.lShRz += 0.20 * c + 0.24 * s;
      tg.lElbRx += -0.20 * c + 0.20 * s;
    } else if (styleId === 3) {
      // Thrust / lunge: crouched draw-back -> snapping forward lunge (totalPitch ≈ +1.54..+1.58)
      tg.rootYOff += -0.08 * c + 0.04 * s;
      tg.rootPitch += -0.04 * c + 0.15 * s;
      tg.pelvisY += -0.08 * c - 0.02 * s;
      tg.pelvisRy += -0.15 * c + 0.12 * s;
      tg.lHipRx += -0.25 * c + 0.20 * s;
      tg.lKneeRx += 0.40 * c - 0.05 * s;
      tg.rHipRx += 0.20 * c - 0.35 * s;
      tg.rKneeRx += 0.36 * c + 0.10 * s;
      tg.spineRx += -0.14 * c + 0.28 * s;
      tg.spineRy += -0.30 * c + 0.32 * s;
      tg.headRx += -0.05 * c + 0.12 * s;
      tg.headRy += 0.10 * c - 0.10 * s;
      tg.rShRx += 0.16 * c - 0.62 * s;
      tg.rShRy += 0.20 * c - 0.30 * s;
      tg.rElbRx += -0.52 * c + 0.44 * s;
      tg.wepRx += 0.32 * c + 0.94 * s;
      tg.lShRx += -0.25 * c + 0.15 * s;
      tg.lShRz += 0.15 * s;
      tg.lElbRx += -0.25 * c + 0.15 * s;
    } else if (styleId === 4) {
      // Overhead / slam: cock high overhead (≈ -0.4..-0.5) -> downward cleave (≈ +1.61..+1.75)
      tg.rootYOff += 0.04 * c - 0.12 * s;
      tg.rootPitch += -0.06 * c + 0.14 * s;
      tg.pelvisY += 0.02 * c - 0.10 * s;
      tg.pelvisRx += -0.06 * c + 0.10 * s;
      tg.lKneeRx += 0.12 * c + 0.42 * s;
      tg.rKneeRx += 0.10 * c + 0.36 * s;
      tg.lHipRx += -0.25 * s;
      tg.rHipRx += 0.18 * s;
      tg.spineRx += -0.26 * c + 0.40 * s;
      tg.spineRy += -0.15 * c + 0.10 * s;
      tg.headRx += 0.12 * c + 0.15 * s;
      tg.rShRx += -0.95 * c + 0.10 * s;
      tg.rShRz += -0.12 * c + 0.08 * s;
      tg.rElbRx += -0.25 * c + 0.45 * s;
      tg.wepRx += -0.10 * c + 0.28 * s;
      tg.lShRx += -0.85 * c + 0.65 * s;
      tg.lShRz += -0.15 * c + 0.15 * s;
      tg.lElbRx += -0.30 * c + 0.35 * s;
    } else if (styleId === 5) {
      // Imp: gather fire at mouth, flare wings, hop-spit forward
      tg.rootYOff += 0.05 * c + 0.07 * s;
      tg.rootPitch += -0.08 * c + 0.12 * s;
      tg.pelvisY += -0.04 * c + 0.02 * s;
      tg.lKneeRx += 0.12 * c - 0.10 * s;
      tg.rKneeRx += 0.12 * c - 0.10 * s;
      tg.spineRx += -0.22 * c + 0.34 * s;
      tg.headRx += -0.10 * c + 0.16 * s;
      tg.rShRx += -0.55 * c + 0.75 * s;
      tg.rShRz += 0.15 * c - 0.25 * s;
      tg.rElbRx += -0.45 * c + 0.65 * s;
      tg.lShRx += -0.55 * c + 0.75 * s;
      tg.lShRz += -0.15 * c + 0.25 * s;
      tg.lElbRx += -0.45 * c + 0.65 * s;
      tg.wingFlap += -0.40 * c + 0.85 * s;
      tg.hoverY += 0.04 * c + 0.06 * s;
    } else if (styleId === 6) {
      // Hound: crouch-coil -> snapping forward bite lunge
      tg.rootYOff += -0.14 * c + 0.11 * s;
      tg.rootPitch += 0.10 * c + 0.22 * s;
      tg.pelvisY += -0.06 * c + 0.04 * s;
      tg.pelvisRx += 0.08 * c - 0.10 * s;
      tg.spineRx += 0.10 * c - 0.22 * s;
      tg.headRx += 0.20 * c + 0.42 * s;
      tg.headRy += 0.06 * c - 0.10 * s;
      tg.lHipRx += -0.25 * c + 0.35 * s;
      tg.rHipRx += -0.20 * c + 0.30 * s;
      tg.lKneeRx += 0.35 * c - 0.25 * s;
      tg.rKneeRx += 0.35 * c - 0.20 * s;
      tg.lShRx += -0.30 * c + 0.45 * s;
      tg.rShRx += -0.30 * c + 0.45 * s;
      tg.lElbRx += -0.20 * c + 0.30 * s;
      tg.rElbRx += -0.20 * c + 0.30 * s;
    } else if (styleId === 7) {
      // Spider: venomous rearing coil -> pounce
      tg.rootYOff += 0.14 * c + 0.08 * s;
      tg.rootPitch += -0.32 * c + 0.30 * s;
      tg.spineRx += -0.18 * c + 0.26 * s;
      tg.headRx += 0.10 * c + 0.24 * s;
      tg.lHipRx += -0.35 * c + 0.35 * s;
      tg.rHipRx += -0.35 * c + 0.35 * s;
      tg.lKneeRx += 0.30 * c - 0.15 * s;
      tg.rKneeRx += 0.30 * c - 0.15 * s;
      tg.lShRx += -0.45 * c + 0.55 * s;
      tg.rShRx += -0.45 * c + 0.55 * s;
      tg.lShRz += 0.30 * c + 0.15 * s;
      tg.rShRz += -0.30 * c - 0.15 * s;
    } else if (styleId === 8) {
      // Golem: two-handed overhead earth-smash, huge squash on impact
      tg.rootYOff += 0.05 * c - 0.20 * s;
      tg.rootPitch += -0.10 * c + 0.20 * s;
      tg.pelvisY += 0.03 * c - 0.16 * s;
      tg.pelvisRx += -0.06 * c + 0.12 * s;
      tg.spineRx += -0.34 * c + 0.62 * s;
      tg.spineRy += -0.12 * c + 0.08 * s;
      tg.headRx += 0.10 * c + 0.20 * s;
      tg.rShRx += -1.55 * c + 1.35 * s;
      tg.rShRz += -0.15 * c + 0.20 * s;
      tg.rElbRx += -0.22 * c + 0.50 * s;
      tg.lShRx += -1.55 * c + 1.35 * s;
      tg.lShRz += 0.15 * c - 0.20 * s;
      tg.lElbRx += -0.22 * c + 0.50 * s;
      tg.wepRx += -0.45 * c + 0.95 * s;
      tg.lHipRx += -0.34 * s;
      tg.lKneeRx += -0.10 * c + 0.55 * s;
      tg.rHipRx += 0.26 * s;
      tg.rKneeRx += -0.10 * c + 0.48 * s;
    } else if (styleId === 9) {
      // Wraith: coil across chest -> sweeping spectral claw cast
      tg.rootYOff += 0.06 * c - 0.04 * s;
      tg.rootPitch += -0.10 * c + 0.16 * s;
      tg.rootRoll += -0.06 * c + 0.08 * s;
      tg.spineRx += -0.16 * c + 0.22 * s;
      tg.spineRy += -0.38 * c + 0.52 * s;
      tg.spineRz += -0.10 * c + 0.12 * s;
      tg.headRy += 0.25 * c - 0.22 * s;
      tg.rShRx += -0.35 * c + 0.12 * s;
      tg.rShRy += 0.30 * c - 0.45 * s;
      tg.rShRz += 0.35 * c - 0.62 * s;
      tg.rElbRx += -0.35 * c + 0.42 * s;
      tg.lShRx += -0.30 * c + 0.15 * s;
      tg.lShRz += -0.25 * c + 0.50 * s;
      tg.lElbRx += -0.30 * c + 0.30 * s;
      tg.hoverY += 0.12 * c - 0.06 * s;
      tg.lHipRx += -0.15 * s;
      tg.lKneeRx += 0.18 * s;
    } else if (styleId === 10) {
      // Archer: left hand (+X) braces bow steady aiming forward; right hand (-X) draws string back & releases
      tg.spineRy += -0.20 * c - 0.08 * s;
      tg.headRy += 0.18 * c + 0.08 * s;
      tg.lShRx += -0.22 * c - 0.18 * s;
      tg.lElbRx += -0.02 * c + 0.02 * s;
      tg.rShRx += -0.44 * c - 0.34 * s;
      tg.rShRy += 0.08 * c;
      tg.rShRz += -0.06 * c - 0.10 * s;
      tg.rElbRx += -0.14 * c + 0.42 * s;
      // Keep bow limbs vertical (±Y) and arrow pointed straight forward (+Z)
      tg.wepRx = -(tg.lShRx + tg.lElbRx);
      tg.wepRy = 0.0;
      tg.wepRz = 0.0;
    }
  }

  // --------------------------------------------------------------------------
  // Public: evalEnemyPose(e, dt, timeVal)
  // Returns humanoid locomotion/attack channels + multi-stage death fields:
  //   deathPelvisDrop, deathTorsoPitch, deathTorsoRoll, deathTorsoYaw,
  //   deathKneeBend, deathArmSplay, deathHeadSnap, deathRootPitch
  // --------------------------------------------------------------------------
  function evalEnemyPose(e, dt, timeVal) {
    if (!e || typeof e !== 'object') e = EMPTY_ENTITY;
    const rig = getEnemyRig(e);
    const arch = rig.arch;
    const tg = rig.targets;
    const pose = rig.pose;
    const time = finiteNum(timeVal, 0);
    const seed = rig.seed;
    const facing = readFacing(e);
    const dying = !!e.dying;
    const deathP = readDeathProgress(e);
    const vx = finiteNum(e.vx, 0);
    const vz = finiteNum(e.vz, 0);
    let mv = readMoveAmount(e);
    if (dying) mv = 0;
    let stride = readStride(e, time, mv > 0.05);
    // Distinct gait cadence: scuttling imps/spiders take quicker short steps,
    // bounding hounds bound faster, golems/wraiths drift in slow heavy cycles.
    if (arch === 'hound') stride *= 1.28;
    else if (arch === 'spider') stride *= 1.42;
    else if (arch === 'imp') stride *= 1.55;
    else if (arch === 'golem') stride *= 0.72;
    else if (arch === 'wraith') stride *= 0.70;
    const sw = Math.sin(stride);
    const cw = Math.cos(stride);

    setEnemyBase(rig, arch, e, time, seed, facing, stride, sw, cw, mv, vx, vz);
    snapshotBase(rig);
    injectHitImpulse(rig, e, facing, dying ? 0.4 : 1.0);

    let trail = false;
    if (!dying) {
      const wDur = Math.max(0.05, finiteNum(e.windupDuration, 0.46));
      const wRem = finiteNum(e.windupTimer, 0);
      let coil = 0;
      let strike = 0;
      let attacking = false;
      let atkPhase = 0;
      if (wRem > 0) {
        const wp = clamp(1 - wRem / wDur, 0, 1);
        coil = Math.sin(wp * PI * 0.5);
      } else {
        let ap = -1;
        if (finiteNum(e.attackTimer, 0) > 0) {
          ap = clamp(1 - e.attackTimer / Math.max(0.01, finiteNum(e.attackDuration, 0.34)), 0, 1);
        } else if (finiteNum(e.attackStrikeTimer, 0) > 0) {
          const sd = Math.max(0.01, finiteNum(e.attackStrikeDuration, finiteNum(e.attackDuration, 0.34)));
          ap = clamp(1 - finiteNum(e.attackStrikeTimer, 0) / sd, 0, 1);
        } else if (e.anim && finiteNum(e.anim.swing, 0) > 0) {
          ap = clamp(1 - finiteNum(e.anim.swing, 0), 0, 1);
        } else if (e.anim && (e.anim.state === 'attack' || e.anim.state === 'strike') && finiteNum(e.anim.swingProgress, 0) > 0 && finiteNum(e.anim.swingProgress, 0) < 1) {
          ap = clamp(finiteNum(e.anim.swingProgress, 0), 0, 1);
        } else if (finiteNum(e.attackAnim, 0) > 0) {
          ap = clamp(1 - finiteNum(e.attackAnim, 0) / Math.max(0.01, finiteNum(e.attackDuration, 0.34)), 0, 1);
        }
        if (ap >= 0) {
          attacking = true;
          atkPhase = ap;
          coil = Math.pow(clamp(1 - ap / 0.12, 0, 1), 2);
          strike = attackStrikeCurve(ap);
        } else if (finiteNum(e.attackRecoveryTimer, 0) > 0) {
          const recDur = Math.max(0.01, finiteNum(e.attackRecoveryDuration, 0.32));
          const recProg = clamp(1 - finiteNum(e.attackRecoveryTimer, 0) / recDur, 0, 1);
          strike = 0.22 * (1 - recProg);
        }
      }

      if (coil > 0.0005 || strike > 0.0005 || attacking) {
        const ws = typeof e.windupStyle === 'string' ? e.windupStyle : '';
        let styleId = 4;
        if (arch === 'imp') styleId = 5;
        else if (arch === 'hound') styleId = 6;
        else if (arch === 'spider') styleId = 7;
        else if (arch === 'golem') styleId = 8;
        else if (arch === 'wraith') styleId = 9;
        else if (arch === 'cultist') styleId = 1;
        else if (arch === 'skeleton') {
          if (rig.isArcher || e.ai === 'ranged' || e.weapon === 'bow') styleId = 10;
          else if (ws === 'cast' || ws === 'channel') styleId = 1;
          else if (ws === 'sweep' || ws === 'cleave') styleId = 2;
          else styleId = 4;
        } else if (arch === 'demon') {
          if (ws === 'cast' || ws === 'channel') styleId = 1;
          else if (ws === 'sweep' || ws === 'cleave') styleId = 2;
          else styleId = 4;
        } else if (arch === 'ghoul') {
          styleId = (ws === 'cast' || ws === 'channel') ? 1 : 3;
        } else {
          // knight / default humanoid
          if (ws === 'thrust' || ws === 'lunge') styleId = 3;
          else if (ws === 'sweep' || ws === 'cleave') styleId = 2;
          else if (ws === 'cast' || ws === 'channel') styleId = 1;
          else styleId = 4;
        }
        applyEnemyAttack(tg, styleId, coil, strike);
        trail = attacking && atkPhase > 0.03 && atkPhase < 0.72;
      }
    }

    driveRig(rig, dt);
    if (pose.hoverY < 0) pose.hoverY = 0;
    pose.trailActive = !!trail;
    computeDeathFields(pose, e, rig.deathSeed, time);
    return pose;
  }

  // ==========================================================================
  // AMBIENT TOWN PROP MOTION
  // Returns reused { offY, pitch, roll, yawOff, windAmpBoost }
  // ==========================================================================
  const PROP_FALLBACK_RIG = { seed: 0.7, pose: { offY: 0, pitch: 0, roll: 0, yawOff: 0, windAmpBoost: 0 } };

  function evalPropMotion(prop, timeVal) {
    const isObj = !!(prop && typeof prop === 'object');
    let rig;
    if (isObj) {
      rig = propRigs.get(prop);
      if (!rig) {
        const px = finiteNum(prop.x, 0);
        const pz = finiteNum(prop.z, 0);
        const pr = finiteNum(prop.ry, finiteNum(prop.angle, 0));
        let sd = (px * 1.37 + pz * 2.11 + pr * 3.7) % TAU;
        if (sd < 0) sd += TAU;
        rig = {
          seed: sd,
          pose: { offY: 0, pitch: 0, roll: 0, yawOff: 0, windAmpBoost: 0 }
        };
        propRigs.set(prop, rig);
      }
    } else {
      rig = PROP_FALLBACK_RIG;
    }
    const P = rig.pose;
    P.offY = 0;
    P.pitch = 0;
    P.roll = 0;
    P.yawOff = 0;
    P.windAmpBoost = 0;
    if (!isObj) return P;

    let m = prop.mesh;
    if (typeof m !== 'string' || m.length === 0) m = prop.type;
    if (typeof m !== 'string' || m.length === 0) return P;

    const t = finiteNum(timeVal, 0);
    const x = finiteNum(prop.x, 0);
    const z = finiteNum(prop.z, 0);
    const seed = rig.seed;

    if (m === 'grazing_cow') {
      // 10.2s pastoral cycle: dip 0.8s -> nibble 3.1s -> lift 0.8s ->
      // gentle chewing 4.0s -> idle 1.5s, plus calm breathing.
      const CYCLE = 10.2;
      let u = (t + seed * 0.37) % CYCLE;
      if (u < 0) u += CYCLE;
      const nibbleStart = 0.8;
      const nibbleEnd = 3.9;
      const liftEnd = 4.7;
      const chewEnd = 8.7;
      let dip = 0;
      if (u < nibbleStart) dip = smoothstep(0, nibbleStart, u);
      else if (u < nibbleEnd) dip = 1;
      else if (u < liftEnd) dip = 1 - smoothstep(nibbleEnd, liftEnd, u);
      const nib = (u >= nibbleStart && u < nibbleEnd) ? Math.sin((u - nibbleStart) * 6.4) : 0;
      const chewRaw = (u >= liftEnd && u < chewEnd) ? (u - liftEnd) : 0;
      const chewEnv = (u >= liftEnd && u < chewEnd) ? Math.sin(clamp(chewRaw / (chewEnd - liftEnd), 0, 1) * PI) : 0;
      const chew = Math.sin(chewRaw * 7.4) * chewEnv;
      const breathe = Math.sin(t * 1.05 + seed) * 0.018 + Math.sin(t * 0.47 + seed * 1.7) * 0.010;

      P.offY = breathe - dip * 0.035 + Math.abs(nib) * 0.008;
      P.pitch = dip * 0.30 + nib * 0.035 * dip + chew * 0.028 + Math.sin(t * 0.4 + seed) * 0.008;
      P.roll = Math.sin(t * 0.62 + seed) * 0.022 + dip * 0.035 * Math.sin(t * 0.85 + seed) + chew * 0.012;
      P.yawOff = Math.sin(t * 0.33 + seed * 0.7) * 0.13 + dip * 0.05 * Math.sin(t * 0.5 + seed) + chewEnv * 0.03 * Math.sin(t * 0.31 + seed);
      P.windAmpBoost = 0;
      return P;
    }

    // Foliage: rolling spatial wind-wave gusts ripple across the meadow/reeds
    let base = 0;
    let amp = 0;
    let bendP = 0;
    let bendR = 0;
    let yawP = 0;
    let flut = 0;
    let slow = 0;
    let isTree = false;
    if (m === 'grass_tuft_lush') {
      base = 0.30; amp = 0.85; bendP = 0.075; bendR = 0.050; yawP = 0.045; flut = 0.022;
    } else if (m === 'grass_clump_tall') {
      base = 0.35; amp = 0.95; bendP = 0.110; bendR = 0.072; yawP = 0.065; flut = 0.030;
    } else if (m === 'fern_bush') {
      base = 0.25; amp = 0.70; bendP = 0.055; bendR = 0.042; yawP = 0.035; flut = 0.018;
    } else if (m === 'reed_clump') {
      base = 0.40; amp = 1.05; bendP = 0.150; bendR = 0.085; yawP = 0.075; flut = 0.038;
    } else if (m === 'oak_tree_living') {
      base = 0.45; amp = 1.00; bendP = 0.050; bendR = 0.035; yawP = 0.025; flut = 0.008; slow = 0.014; isTree = true;
    } else {
      return P;
    }

    const wave = Math.sin(x * 0.28 + z * 0.19 - t * 1.65);
    const gustLin = 0.5 + 0.5 * wave;
    const gust = gustLin * gustLin * (3 - 2 * gustLin);
    const cross = Math.sin(x * 0.17 - z * 0.23 - t * 1.15 + seed * 0.5);
    const flutter = Math.sin(t * 4.3 + seed * 3.1 + x * 1.7) * 0.5 + Math.sin(t * 6.1 + z * 2.3 + seed) * 0.5;
    const boost = base + amp * gust;

    P.windAmpBoost = boost;
    let pitch = wave * bendP * boost + flutter * flut;
    if (isTree) {
      pitch += Math.sin(t * 0.55 + seed) * slow + Math.sin(t * 0.31 + seed * 2) * slow * 0.5;
    }
    P.pitch = pitch;
    P.roll = cross * bendR * (0.45 + 0.55 * gust) * (0.6 + 0.4 * boost) + Math.sin(t * 3.7 + seed * 2 + z * 0.6) * flut * 0.55;
    P.yawOff = wave * yawP * boost + flutter * flut * 0.35 + (isTree ? Math.sin(t * 0.42 + seed) * 0.012 : 0);
    P.offY = 0;
    return P;
  }

  // --------------------------------------------------------------------------
  // Export
  // --------------------------------------------------------------------------
  SOA.AnimEnemies = {
    evalAzraelPose: evalAzraelPose,
    evalMalakorPose: evalMalakorPose,
    evalMorvathPose: evalMorvathPose,
    evalEnemyPose: evalEnemyPose,
    evalPropMotion: evalPropMotion
  };

})(typeof window !== 'undefined' ? window : globalThis);
