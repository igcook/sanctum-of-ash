// ============================================================================
// SANCTUM OF ASH - Elden-Ring / Soulsborne Multi-Phase Boss Combat System
// Module: SOA.BossAI
// Bosses:
//   - archbishop    : Archbishop Malakor, Heretic of the Eclipse (Floor 2)
//   - plague_warden : Morvath, Sovereign of Rot (Floor 4)
//   - dread_lord    : Azrael, First Cinder of the Abyss (Floor 6)
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  // Dynamic module accessors so load order between 07_combat.js / 07b_bosses.js is forgiving
  function getState() { return SOA.State; }
  function getWorld() { return SOA.World; }
  function getAudio() { return SOA.Audio; }
  function getEvents() { return SOA.Events; }

  // Safe math helpers (uses SOA.Math when available)
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function dist2D(x1, z1, x2, z2) { return Math.hypot(x2 - x1, z2 - z1); }
  function angle2D(x1, z1, x2, z2) { return Math.atan2(x2 - x1, z2 - z1); }
  function randRange(a, b) { return a + Math.random() * (b - a); }
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function lerpAngle(a, b, t) {
    return a + wrapAngle(b - a) * t;
  }
  function pointToSegmentDist(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz || 1;
    const t = clamp(((px - x1) * dx + (pz - z1) * dz) / len2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  }

  let uidCounter = 1;
  function bUid(prefix) { return 'boss_' + prefix + '_' + (uidCounter++); }

  const MAX_PARTICLES_SOFT = 400;
  const STAGGER_DURATION = 2.2;
  const STAGGER_DMG_MULT = 1.6;
  const POISE_REGEN_WAIT = 4.0;

  // --------------------------------------------------------------------------
  // Boss Definitions & Phase Metadata
  // --------------------------------------------------------------------------
  const BOSS_CONFIG = {
    archbishop: {
      name: 'Archbishop Malakor',
      subtitle: 'Heretic of the Eclipse',
      maxPhases: 2,
      basePoise: 140,
      baseGlow: [1.0, 0.56, 0.18],
      phaseThresholds: [
        { phase: 2, ratio: 0.55, title: 'ECLIPSE ASCENSION', subtitle: 'Heretic of the Eclipse', color: '#ffbb33', bannerColor: '#ffbe44', glow: [1.0, 0.84, 0.30], aura: 1.48, scaleMult: 1.08, speedMult: 1.18, poiseMult: 1.15 }
      ]
    },
    plague_warden: {
      name: 'Morvath, Sovereign of Rot',
      subtitle: 'Sovereign of Rot',
      maxPhases: 2,
      basePoise: 185,
      baseGlow: [0.22, 0.98, 0.52],
      phaseThresholds: [
        { phase: 2, ratio: 0.50, title: 'BLOOM OF DECAY', subtitle: 'Avatar of Scarlet Rot', color: '#4cff8a', bannerColor: '#56ff90', glow: [0.46, 1.0, 0.34], aura: 1.50, scaleMult: 1.12, speedMult: 1.16, poiseMult: 1.15 }
      ]
    },
    dread_lord: {
      name: 'Azrael, First Cinder of the Abyss',
      subtitle: 'First Cinder of the Abyss',
      maxPhases: 3,
      basePoise: 230,
      baseGlow: [1.0, 0.38, 0.08],
      phaseThresholds: [
        { phase: 2, ratio: 0.60, title: 'LORD OF CINDER AWAKENED', subtitle: 'Heir of the First Flame', color: '#ff7b1c', bannerColor: '#ff8a2b', glow: [1.0, 0.58, 0.14], aura: 1.52, scaleMult: 1.09, speedMult: 1.20, poiseMult: 1.12 },
        { phase: 3, ratio: 0.25, title: 'ASHEN CATACLYSM', subtitle: 'First Cinder Unbound', color: '#ff3b1f', bannerColor: '#ff492e', glow: [1.0, 0.84, 0.32], aura: 1.78, scaleMult: 1.15, speedMult: 1.35, poiseMult: 1.22 }
      ]
    }
  };

  function resolveBossKey(en) {
    const t = String((en && (en.typeId || en.meshType || en.type)) || '').toLowerCase();
    if (t.includes('archbishop')) return 'archbishop';
    if (t.includes('warden') || t.includes('plague')) return 'plague_warden';
    if (t.includes('dread') || t.includes('azrael')) return 'dread_lord';
    return 'archbishop';
  }

  let activeBossAudioSource = null;

  function playSfx(name, volume, x, z) {
    const A = getAudio();
    if (!A || typeof A.play !== 'function') return;
    let opts;
    if (volume && typeof volume === 'object') {
      opts = Object.assign({}, volume);
    } else {
      opts = {};
      if (typeof volume === 'number') opts.volume = volume;
      if (typeof x === 'number' && typeof z === 'number') {
        opts.x = x;
        opts.z = z;
      } else if (name !== 'player_hurt' && name !== 'level_up' && activeBossAudioSource && typeof activeBossAudioSource.x === 'number' && typeof activeBossAudioSource.z === 'number') {
        opts.x = activeBossAudioSource.x;
        opts.z = activeBossAudioSource.z;
      }
    }
    A.play(name, Object.keys(opts).length ? opts : undefined);
  }

  // --------------------------------------------------------------------------
  // Unified FX / World Adapter (prefers injected helpers, falls back cleanly)
  // --------------------------------------------------------------------------
  function makeFX(helpers) {
    const h = helpers || {};
    const S = getState();
    const W = getWorld();

    function spawnParticle(opts) {
      if (!opts) return;
      if (typeof h.spawnParticles === 'function') {
        h.spawnParticles(opts);
        return;
      }
      if (!S || !S.particles) return;
      if (S.particles.length >= MAX_PARTICLES_SOFT) S.particles.shift();
      const life = opts.life !== undefined ? opts.life : 0.45;
      S.particles.push({
        x: opts.x || 0,
        y: opts.y !== undefined ? opts.y : 0.8,
        z: opts.z || 0,
        vx: opts.vx || 0,
        vy: opts.vy || 0,
        vz: opts.vz || 0,
        size: opts.size || 0.2,
        color: opts.color || [1.0, 0.6, 0.2],
        alpha: opts.alpha !== undefined ? opts.alpha : 1.0,
        life,
        maxLife: opts.maxLife !== undefined ? opts.maxLife : life,
        gravity: opts.gravity !== undefined ? opts.gravity : 0,
        glow: opts.glow !== false,
        additive: opts.additive !== undefined ? opts.additive : (opts.glow !== false)
      });
    }

    function burst(x, y, z, color, count, speed, life, size, gravity, upBias) {
      const n = Math.min(count || 10, 28);
      const spd = speed || 4.2;
      const g = gravity !== undefined ? gravity : 9.0;
      const u = upBias !== undefined ? upBias : 1.0;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = (0.35 + Math.random() * 0.85) * spd;
        spawnParticle({
          x: x + randRange(-0.18, 0.18),
          y: Math.max(0.08, y + randRange(-0.1, 0.2)),
          z: z + randRange(-0.18, 0.18),
          vx: Math.cos(a) * sp,
          vy: randRange(1.0, 4.2) * u * (g === 0 ? 0.45 : 1.0),
          vz: Math.sin(a) * sp,
          size: (size || 0.20) * randRange(0.72, 1.32),
          color: color || [1.0, 0.65, 0.22],
          life: (life || 0.45) * randRange(0.72, 1.28),
          gravity: g,
          glow: true,
          additive: true
        });
      }
    }

    function damagePlayer(dmg, attacker) {
      if (!S || !S.player || S.mode !== 'playing') return 0;
      if (typeof h.damagePlayer === 'function') {
        return h.damagePlayer(Math.max(1, Math.round(dmg)), attacker);
      }
      if (S.player.invulnTimer > 0) return 0;
      const c = S.player.computed || { armor: 10 };
      const red = (c.armor || 0) / ((c.armor || 0) + 110);
      const finalDmg = Math.max(1, Math.round(dmg * (1 - red)));
      S.player.hp = Math.max(0, S.player.hp - finalDmg);
      if (S.player.anim) S.player.anim.hitFlash = 0.2;
      playSfx('player_hurt');
      shake(0.24);
      floatingText(S.player.x, 2.3, S.player.z, '-' + finalDmg, '#ff5555', 1.05);
      if (S.player.hp <= 0) {
        if (S.player.anim) S.player.anim.state = 'dead';
        S.mode = 'dead';
        const E = getEvents();
        if (E) E.emit('player_dead');
      }
      return finalDmg;
    }

    function floatingText(x, y, z, text, color, scale) {
      if (typeof h.spawnFloatingText === 'function') {
        h.spawnFloatingText(x, y, z, text, color, scale);
        return;
      }
      if (!S || !S.floatingTexts) return;
      if (S.floatingTexts.length >= 75) S.floatingTexts.shift();
      S.floatingTexts.push({
        x: x + randRange(-0.22, 0.22),
        y: y !== undefined ? y : 2.3,
        z: z + randRange(-0.22, 0.22),
        text: String(text),
        color: color || '#ffffff',
        scale: scale || 1.0,
        vy: 2.2,
        life: 1.0,
        maxLife: 1.0
      });
    }

    function decal(type, x, z, radius, color, alpha) {
      if (typeof h.spawnDecal === 'function') {
        h.spawnDecal(type, x, z, radius, color, alpha);
        return;
      }
      if (!S || !S.decals) return;
      if (S.decals.length >= 90) S.decals.shift();
      const d = {
        type: type || 'scorch',
        x, z,
        radius: radius || 1.6,
        color: color || [0.12, 0.05, 0.03],
        alpha: alpha !== undefined ? alpha : 0.58,
        rot: Math.random() * Math.PI * 2
      };
      S.decals.push(d);
      if (S.map && S.map.decals && S.map.decals !== S.decals) {
        if (S.map.decals.length >= 90) S.map.decals.shift();
        S.map.decals.push(d);
      }
    }

    function slashArc(x, y, z, angle, radius, color, arcSpan, life) {
      if (typeof h.spawnSlashArc === 'function') {
        h.spawnSlashArc(x, y, z, angle, radius, color, arcSpan, life);
        return;
      }
      if (!S || !S.slashArcs) return;
      S.slashArcs.push({
        x,
        y: y !== undefined ? y : 1.15,
        z,
        angle: angle || 0,
        radius: radius || 3.2,
        color: color || [1.0, 0.72, 0.24],
        arcSpan: arcSpan || Math.PI * 0.9,
        life: life || 0.24,
        maxLife: life || 0.24
      });
    }

    function lightning(x1, y1, z1, x2, y2, z2, color, life, width) {
      if (typeof h.spawnLightning === 'function') {
        h.spawnLightning(x1, y1, z1, x2, y2, z2, color, life, width);
        return;
      }
      if (!S || !S.lightningBolts) return;
      S.lightningBolts.push({
        x1, y1, z1, x2, y2, z2,
        color: color || [1.0, 0.85, 0.4],
        life: life || 0.28,
        maxLife: life || 0.28,
        width: width || 0.16,
        seed: Math.random() * 1000
      });
    }

    function shake(amount) {
      if (typeof h.addCameraShake === 'function') {
        h.addCameraShake(amount);
        return;
      }
      if (S && S.camera) {
        S.camera.shake = Math.min(1.4, Math.max(S.camera.shake || 0, amount));
      }
    }

    function toast(msg, color) {
      if (typeof h.toast === 'function') {
        h.toast(msg, color);
        return;
      }
      const E = getEvents();
      if (E) E.emit('toast', { text: msg, color: color || '#ffd45e' });
    }

    function clampWalkable(x, z, radius) {
      if (typeof h.clampToWalkable === 'function') {
        return h.clampToWalkable(x, z, radius || 0.8);
      }
      return findNearestWalkable(x, z, radius || 0.8);
    }

    function moveEntity(en, dx, dz) {
      if (W && S && S.map && typeof W.resolveMovement === 'function') {
        const res = W.resolveMovement(S.map, en.x, en.z, dx, dz, en.radius || 1.0);
        en.x = res.x;
        en.z = res.z;
        return res;
      }
      const next = clampWalkable(en.x + dx, en.z + dz, en.radius || 1.0);
      en.x = next.x;
      en.z = next.z;
      return next;
    }

    function spawnMinion(typeId, x, z, floor) {
      const pos = clampWalkable(x, z, 0.5);
      if (typeof h.spawnMinion === 'function') {
        return h.spawnMinion(typeId, pos.x, pos.z, floor !== undefined ? floor : (S ? S.floor : 4), {});
      }
      if (!S || !S.enemies) return null;
      const f = floor !== undefined ? floor : (S.floor || 4);
      const hp = Math.round(92 * (1 + Math.max(0, f - 1) * 0.18));
      const m = {
        id: bUid('thrall'),
        typeId: typeId || 'plague_zombie',
        level: Math.max(1, f),
        name: 'Plague Thrall',
        meshType: 'ghoul',
        scale: 0.96,
        color: [0.24, 0.56, 0.30],
        accent: [0.24, 1.0, 0.52],
        x: pos.x, y: 0, z: pos.z,
        homeX: pos.x, homeZ: pos.z,
        ry: 0,
        radius: 0.48,
        hp, maxHp: hp,
        dmg: Math.round(14 * (1 + Math.max(0, f - 1) * 0.15)),
        armor: 4,
        speed: 3.3,
        range: 1.65,
        attackCd: 0.8,
        maxAttackCd: 1.45,
        ai: 'melee',
        projColor: [0.26, 0.96, 0.48],
        projEl: 'poison',
        xp: 18,
        gold: 6,
        isBoss: false,
        isElite: false,
        isSummoned: true,
        aggro: true,
        aggroRange: 18,
        stunTimer: 0, freezeTimer: 0, chillTimer: 0, rootTimer: 0,
        burnTimer: 0, burnDmg: 0, poisonTimer: 0, poisonDmg: 0, dotTick: 0,
        hitFlash: 0,
        anim: { state: 'idle', timer: 0, swing: 0, swingProgress: 0, runCycle: Math.random() * 6 }
      };
      S.enemies.push(m);
      return m;
    }

    function spawnAoEVisual(type, x, z, radius, color, life, extra) {
      if (!S || !S.aoeEffects) return null;
      // Use non-auto-damaging 'boss_telegraph' / 'boss_pool' / 'ring' types so 07_combat.js updateAoEs never double-damages player
      const eff = Object.assign({
        id: bUid('aoe'),
        type: type || 'ring',
        bossManaged: true,
        x, z,
        radius: radius || 3.0,
        color: color || [0.95, 0.38, 0.10],
        warnColor: (extra && extra.warnColor) || color || [1.0, 0.36, 0.08],
        delay: life || 0.6,
        life: life || 0.5,
        maxLife: life || 0.5,
        dmg: 0,
        tick: 0
      }, extra || {});
      S.aoeEffects.push(eff);
      return eff;
    }

    function spawnProjectile(x, z, angle, speed, dmg, color, el, radius, life, extra) {
      if (!S || !S.projectiles) return null;
      const pr = Object.assign({
        id: bUid('bproj'),
        fromPlayer: false,
        x, y: 1.25, z,
        vx: Math.sin(angle) * speed,
        vz: Math.cos(angle) * speed,
        ry: angle,
        speed,
        dmg: Math.max(1, Math.round(dmg)),
        color: color || [1.0, 0.42, 0.14],
        element: el || null,
        pierce: false,
        hitIds: [],
        radius: radius || 0.42,
        life: life || 2.4
      }, extra || {});
      S.projectiles.push(pr);
      return pr;
    }

    return {
      spawnParticle,
      burst,
      damagePlayer,
      floatingText,
      decal,
      slashArc,
      lightning,
      shake,
      toast,
      clampWalkable,
      moveEntity,
      spawnMinion,
      spawnAoEVisual,
      spawnProjectile
    };
  }

  function findNearestWalkable(x, z, radius) {
    const S = getState();
    const W = getWorld();
    const r = radius || 0.85;
    if (!S || !S.map || !W || typeof W.isWalkable !== 'function') return { x, z };
    if (W.isWalkable(S.map, x, z, r)) return { x, z };
    for (let ring = 1; ring <= 6; ring++) {
      const d = ring * 1.1;
      const steps = 8 + ring * 2;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const tx = x + Math.cos(a) * d;
        const tz = z + Math.sin(a) * d;
        if (W.isWalkable(S.map, tx, tz, r)) return { x: tx, z: tz };
      }
    }
    if (S.player && W.isWalkable(S.map, S.player.x, S.player.z, r)) {
      return { x: S.player.x, z: S.player.z };
    }
    return { x, z };
  }

  function setAirborne(en, height) {
    const h = Math.max(0, height || 0);
    en.airborneHeight = h;
    // Also sync en.y so existing 03_renderer.js lifts bosses immediately before custom airborne support is wired
    en.y = h;
  }

  function setAnimState(en, state, swingProg) {
    en.anim = en.anim || { state: 'idle', timer: 0, swing: 0, swingProgress: 0, runCycle: 0 };
    en.anim.state = state;
    if (swingProg !== undefined) {
      en.anim.swing = swingProg;
      en.anim.swingProgress = swingProg;
      en.attackAnim = swingProg * 0.28;
    }
  }

  function emitBossTelegraph(en, entry) {
    if (!en.bossTelegraphs) en.bossTelegraphs = [];
    en.bossTelegraphs.push(entry);
  }

  function clearMoveTelemetry(en) {
    en.bossTelegraphs = [];
    en.bossTelegraphAngle = null;
    en.bossBeamActive = false;
    en.bossBeamLength = 0;
    en.bossBeam2Active = false;
    en.bossOrbiters = [];
  }

  // --------------------------------------------------------------------------
  // Boss Animation Telemetry (consumed by SOA.AnimEnemies / 03_renderer.js)
  //   bossMovePhase    : 0..1 normalized progress across the active move
  //   bossMoveSubphase : 'windup' | 'strike' | 'channel' | 'recovery' |
  //                      'airborne' | 'dash' | 'phase_transition' | null
  //   bossComboHit     : 0..3 combo hit index for multi-hit moves
  //   bossSwingDir     : -1 forehand (right-to-left) | +1 backhand (left-to-right)
  //   staggerProgress  : 0..1 progress through STAGGER_DURATION (0 when upright)
  //   phaseTransTimer  : positive countdown during dramatic phase transitions
  //   deathSeed        : deterministic (0.5) seed for consistent death pose
  // --------------------------------------------------------------------------
  function resetBossMoveTelemetry(en) {
    en.bossMovePhase = 0;
    en.bossMoveSubphase = null;
    en.bossComboHit = 0;
    en.bossSwingDir = -1;
    en.windupTimer = 0;
    en.telegraphGlint = 0;
  }

  function setBossMoveTelemetry(en, subphase, phase, opts) {
    opts = opts || {};
    en.bossMoveSubphase = subphase;
    en.bossMovePhase = clamp(Number.isFinite(phase) ? phase : 0, 0, 1);
    if (opts.comboHit !== undefined) {
      en.bossComboHit = clamp(Math.round(opts.comboHit), 0, 3);
    }
    if (opts.swingDir !== undefined) {
      en.bossSwingDir = opts.swingDir < 0 ? -1 : 1;
    }
    if (opts.windupElapsed !== undefined) {
      const wd = Math.max(0.05, opts.windupDur !== undefined ? opts.windupDur : 0.5);
      const wp = clamp(opts.windupElapsed / wd, 0, 1);
      en.windupDuration = wd;
      en.windupTimer = Math.max(0, wd * (1 - wp));
      en.telegraphGlint = clamp(Math.pow(wp, 2.2), 0, 1);
    } else {
      en.windupTimer = 0;
      en.telegraphGlint = 0;
    }
  }

  function addBossHazard(en, hazard, fx) {
    if (!en.bossHazards) en.bossHazards = [];
    en.bossHazards.push(hazard);
    if (fx && hazard.aoeType) {
      fx.spawnAoEVisual(hazard.aoeType, hazard.x, hazard.z, hazard.radius, hazard.color, hazard.life, {
        warnColor: hazard.warnColor || hazard.color,
        shape: hazard.shape || 'ring',
        innerRadius: hazard.innerRadius || 0,
        angle: hazard.angle || 0,
        length: hazard.length || 0,
        width: hazard.width || 0,
        arcSpan: hazard.arcSpan || 0
      });
    }
  }

  function finishMove(en, recoverDuration) {
    en.bossLastMove = en.bossMove;
    en.bossMove = null;
    en.bossMoveTimer = 0;
    en.bossMoveStage = 0;
    en.bossMoveData = null;
    clearMoveTelemetry(en);
    resetBossMoveTelemetry(en);
    const phaseScale = en.bossPhase >= 3 ? 0.62 : (en.bossPhase === 2 ? 0.80 : 1.0);
    en.bossRecoverTimer = (recoverDuration !== undefined ? recoverDuration : 0.9) * phaseScale;
    en.isInvulnerable = false;
    const hover = (en._bossKey === 'archbishop' && en.bossPhase >= 2) ? 0.85 : 0;
    setAirborne(en, hover);
    setAnimState(en, 'idle', 0);
  }

  // --------------------------------------------------------------------------
  // Public API: initBoss
  // --------------------------------------------------------------------------
  function initBoss(en) {
    if (!en) return en;
    const key = resolveBossKey(en);
    const cfg = BOSS_CONFIG[key] || BOSS_CONFIG.archbishop;
    en._bossKey = key;
    en._bossInitialized = true;
    en.isBoss = true;
    en.bossPhase = 1;
    en.bossMaxPhases = cfg.maxPhases;
    en.bossSubtitle = cfg.subtitle;
    en.subtitle = cfg.subtitle;
    en.maxPoise = cfg.basePoise;
    en.poise = cfg.basePoise;
    en.poiseRegenDelay = 0;
    en.poiseRegenRate = cfg.basePoise * 0.075;
    en.staggerTimer = 0;
    en.staggerProgress = 0;
    en.phaseTransTimer = 0;
    en.deathSeed = 0.5;
    en.invulnTimer = 0;
    en.isInvulnerable = false;
    en.bossMove = null;
    en.bossMoveTimer = 0;
    en.bossMoveStage = 0;
    en.bossMoveData = null;
    en.bossPhaseTransition = null;
    en.bossMovePhase = 0;
    en.bossMoveSubphase = null;
    en.bossComboHit = 0;
    en.bossSwingDir = -1;
    en.windupTimer = 0;
    if (!(en.windupDuration > 0)) en.windupDuration = 0.55;
    en.telegraphGlint = 0;
    en.bossCooldowns = {};
    en.bossLastMove = null;
    en.bossRecoverTimer = 0.55;
    en.bossTelegraphs = [];
    en.bossHazards = [];
    en.bossOrbiters = [];
    en.bossSiphonThralls = [];
    en.bossSiphonTimer = 0;
    en.bossMeteorPassiveCd = 2.6;
    en.airborneHeight = 0;
    en.bossBaseScale = en.scale || 1.72;
    en.bossBaseSpeed = en.speed || 3.2;
    en.bossBaseMaxCd = en.maxAttackCd || 1.8;
    en.bossGlowColor = cfg.baseGlow.slice();
    en.bossAuraScale = 1.0;
    en.bossTelegraphAngle = null;
    en.bossBeamAngle = 0;
    en.bossBeamLength = 0;
    en.bossBeamWidth = 1.2;
    en.bossBeamActive = false;
    en.bossBeamColor = cfg.baseGlow.slice();
    en.bossBeam2Angle = 0;
    en.bossBeam2Active = false;
    en.bossEnraged = false;
    en.aggroRange = Math.max(en.aggroRange || 16, 17.5);
    en.anim = en.anim || { state: 'idle', timer: 0, swing: 0, swingProgress: 0, runCycle: 0 };
    if (en.anim.swingProgress === undefined) en.anim.swingProgress = 0;
    return en;
  }

  function ensureInit(en) {
    if (!en._bossInitialized) initBoss(en);
  }

  // --------------------------------------------------------------------------
  // Phase Transition Triggering & Update
  // --------------------------------------------------------------------------
  function startPhaseTransition(en, threshold, fx) {
    const key = en._bossKey || resolveBossKey(en);
    en.bossPhase = threshold.phase;
    en.bossSubtitle = threshold.subtitle || en.bossSubtitle;
    en.subtitle = en.bossSubtitle;
    en.bossEnraged = threshold.phase >= 2;
    en.bossMove = null;
    en.bossMoveData = null;
    en.bossMoveStage = 0;
    en.bossMoveTimer = 0;
    en.staggerTimer = 0;
    en.staggerProgress = 0;
    clearMoveTelemetry(en);
    resetBossMoveTelemetry(en);

    // Escalate base stats on transition
    en.scale = (en.bossBaseScale || 1.72) * (threshold.scaleMult || 1.08);
    en.speed = (en.bossBaseSpeed || 3.2) * (threshold.speedMult || 1.16);
    en.maxAttackCd = (en.bossBaseMaxCd || 1.8) * (threshold.phase >= 3 ? 0.72 : 0.84);
    en.maxPoise = Math.round((BOSS_CONFIG[key].basePoise || 150) * (threshold.poiseMult || 1.15));
    en.poise = en.maxPoise;
    en.poiseRegenRate = en.maxPoise * 0.085;
    en.bossGlowColor = threshold.glow.slice();
    en.bossAuraScale = threshold.aura || 1.45;

    const dur = key === 'plague_warden' ? 2.25 : (key === 'dread_lord' ? (threshold.phase === 3 ? 1.75 : 1.95) : 1.65);
    en.invulnTimer = dur;
    en.isInvulnerable = true;
    en.phaseTransTimer = dur;
    en.bossMoveSubphase = 'phase_transition';
    en.bossMovePhase = 0;
    en.bossComboHit = 0;
    en.bossSwingDir = -1;
    en.bossPhaseTransition = {
      key,
      phase: threshold.phase,
      title: threshold.title,
      color: threshold.color,
      bannerColor: threshold.bannerColor || threshold.color,
      glow: threshold.glow.slice(),
      timer: 0,
      duration: dur,
      didBlast1: false,
      didBlast2: false
    };

    // Emit dramatic phase transition event for UI banner & audio hooks
    const E = getEvents();
    if (E) {
      E.emit('boss_phase', {
        bossId: en.typeId || key,
        enemy: en,
        name: en.name,
        phase: threshold.phase,
        title: threshold.title,
        subtitle: en.bossSubtitle,
        color: threshold.bannerColor || threshold.color
      });
    }

    playSfx('boss_roar', 1.0);
    fx.shake(threshold.phase >= 3 ? 1.4 : 1.05);
    fx.toast(`${en.name.toUpperCase()} — ${threshold.title}!`, threshold.bannerColor || '#ffbb33');
    fx.spawnAoEVisual('ring', en.x, en.z, 6.5, threshold.glow, 0.75);
    fx.burst(en.x, 1.4, en.z, threshold.glow, 24, 7.2, 0.75, 0.28, 3.0, 1.2);
    setAnimState(en, 'phase_transition', 0.4);
  }

  function checkPhaseThresholds(en, fx) {
    if (!en || en.hp <= 0 || en.bossPhaseTransition) return false;
    const key = en._bossKey || resolveBossKey(en);
    const cfg = BOSS_CONFIG[key];
    if (!cfg) return false;
    const ratio = en.hp / Math.max(1, en.maxHp);
    for (let i = 0; i < cfg.phaseThresholds.length; i++) {
      const th = cfg.phaseThresholds[i];
      if (en.bossPhase < th.phase && ratio <= th.ratio) {
        startPhaseTransition(en, th, fx);
        return true;
      }
    }
    return false;
  }

  function updatePhaseTransition(en, dt, fx) {
    const pt = en.bossPhaseTransition;
    const S = getState();
    const p = S && S.player;
    pt.timer += dt;
    en.invulnTimer = Math.max(en.invulnTimer, Math.max(0.05, pt.duration - pt.timer));
    en.isInvulnerable = true;

    const tNorm = clamp(pt.timer / pt.duration, 0, 1);
    en.phaseTransTimer = Math.max(0, pt.duration - pt.timer);
    en.bossMoveSubphase = 'phase_transition';
    en.bossMovePhase = tNorm;
    en.bossComboHit = 0;
    en.bossSwingDir = -1;
    en.windupTimer = 0;
    en.telegraphGlint = 0;

    if (pt.key === 'archbishop') {
      // ECLIPSE ASCENSION: levitates up into blinding golden solar shockwave!
      const h = tNorm < 0.6 ? Math.sin((tNorm / 0.6) * Math.PI * 0.5) * 4.2 : lerp(4.2, 0.85, (tNorm - 0.6) / 0.4);
      setAirborne(en, h);
      if (Math.random() < 0.85) {
        const a = Math.random() * Math.PI * 2;
        fx.spawnParticle({
          x: en.x + Math.cos(a) * 3.8, y: 0.4 + Math.random() * 2.5, z: en.z + Math.sin(a) * 3.8,
          vx: -Math.cos(a) * 4.2, vy: 2.2, vz: -Math.sin(a) * 4.2,
          color: Math.random() < 0.5 ? [1.0, 0.90, 0.45] : [1.0, 0.30, 0.16],
          size: 0.24, life: 0.48, gravity: 0, glow: true, additive: true
        });
      }
      if (!pt.didBlast1 && pt.timer >= 0.9) {
        pt.didBlast1 = true;
        playSfx('lightning', 1.0);
        playSfx('heavy_hit', 1.0);
        fx.shake(1.1);
        fx.spawnAoEVisual('ring', en.x, en.z, 8.6, [1.0, 0.85, 0.30], 0.68);
        fx.burst(en.x, 1.8, en.z, [1.0, 0.90, 0.45], 26, 9.5, 0.72, 0.30, 2.0, 1.0);
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + 0.4;
          const lx = en.x + Math.cos(ang) * 4.6;
          const lz = en.z + Math.sin(ang) * 4.6;
          fx.lightning(lx, 18.0, lz, lx, 0.2, lz, [1.0, 0.86, 0.35], 0.55, 0.18);
        }
        if (p && dist2D(en.x, en.z, p.x, p.z) <= 6.2) {
          fx.damagePlayer(en.dmg * 1.15, en);
        }
      }
    } else if (pt.key === 'plague_warden') {
      // BLOOM OF DECAY: iconic Malenia-style dual-ring Scarlet/Emerald Rot Bloom!
      const h = tNorm < 0.42 ? lerp(0, 2.6, tNorm / 0.42) : lerp(2.6, 0, Math.min(1, (tNorm - 0.42) / 0.28));
      setAirborne(en, Math.max(0, h));

      if (!pt.didBlast1 && pt.timer < 0.92 && Math.random() < 0.9) {
        const a = Math.random() * Math.PI * 2;
        const r = randRange(2.4, 5.2);
        fx.spawnParticle({
          x: en.x + Math.cos(a) * r, y: randRange(0.4, 3.0), z: en.z + Math.sin(a) * r,
          vx: -Math.cos(a) * 3.8, vy: randRange(-0.5, 1.4), vz: -Math.sin(a) * 3.8,
          color: Math.random() < 0.45 ? [0.95, 0.26, 0.36] : [0.28, 1.0, 0.48],
          size: 0.24, life: 0.5, gravity: 0, glow: true, additive: true
        });
      }
      if (pt.timer < 0.1 && en.bossTelegraphs.length === 0) {
        fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 4.5, [0.84, 0.22, 0.30], 0.95, { warnColor: [0.24, 0.92, 0.42], shape: 'ring' });
        fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 9.4, [0.24, 0.92, 0.42], 1.45, { warnColor: [0.84, 0.22, 0.30], shape: 'ring', innerRadius: 4.3 });
        emitBossTelegraph(en, { kind: 'ring', x: en.x, z: en.z, radius: 4.5, color: [0.84, 0.22, 0.30], progress: 0 });
        emitBossTelegraph(en, { kind: 'ring', x: en.x, z: en.z, radius: 9.4, innerRadius: 4.3, color: [0.24, 0.92, 0.42], progress: 0 });
      }
      if (!pt.didBlast1 && pt.timer >= 0.95) {
        pt.didBlast1 = true;
        playSfx('poison', 1.0);
        playSfx('heavy_hit', 1.0);
        fx.shake(1.15);
        fx.decal('blood', en.x, en.z, 4.6, [0.16, 0.58, 0.26], 0.72);
        fx.spawnAoEVisual('ring', en.x, en.z, 4.8, [0.95, 0.28, 0.38], 0.65);
        fx.burst(en.x, 1.2, en.z, [0.95, 0.28, 0.38], 22, 8.2, 0.78, 0.30, 4.5, 1.3);
        fx.burst(en.x, 1.5, en.z, [0.32, 1.0, 0.48], 18, 6.5, 0.85, 0.26, 2.5, 1.4);
        if (p && dist2D(en.x, en.z, p.x, p.z) <= 4.6) {
          fx.damagePlayer(en.dmg * 1.45, en);
        }
      }
      if (!pt.didBlast2 && pt.timer >= 1.45) {
        pt.didBlast2 = true;
        playSfx('poison', 1.0);
        fx.shake(0.85);
        fx.spawnAoEVisual('ring', en.x, en.z, 9.6, [0.28, 1.0, 0.48], 0.75);
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const bx = en.x + Math.cos(a) * 6.8;
          const bz = en.z + Math.sin(a) * 6.8;
          fx.burst(bx, 0.6, bz, k % 2 === 0 ? [0.26, 1.0, 0.46] : [0.95, 0.32, 0.40], 4, 3.6, 0.65, 0.22, 4.0, 1.2);
          if (k % 4 === 0) {
            const safe = fx.clampWalkable(bx, bz, 0.6);
            addBossHazard(en, {
              kind: 'pool', aoeType: 'boss_pool',
              x: safe.x, z: safe.z, radius: 2.3,
              life: 5.5, tick: 0.35, tickRate: 0.65,
              dmg: en.dmg * 0.32, color: [0.24, 0.96, 0.44]
            }, fx);
          }
        }
        if (p) {
          const d = dist2D(en.x, en.z, p.x, p.z);
          if (d >= 4.0 && d <= 9.6) {
            fx.damagePlayer(en.dmg * 1.25, en);
          }
        }
      }
    } else {
      // DREAD LORD: Armor-shatter supernova (Phase 2 & Phase 3!)
      const h = tNorm < 0.45 ? lerp(0, 1.9, tNorm / 0.45) : lerp(1.9, 0, Math.min(1, (tNorm - 0.45) / 0.35));
      setAirborne(en, Math.max(0, h));
      if (pt.timer < 0.1 && en.bossTelegraphs.length === 0) {
        fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 8.8, pt.phase === 3 ? [0.92, 0.18, 0.06] : [1.0, 0.36, 0.08], 0.85, { warnColor: [1.0, 0.36, 0.08], shape: 'ring' });
      }
      if (Math.random() < 0.95) {
        const a = Math.random() * Math.PI * 2;
        fx.spawnParticle({
          x: en.x + Math.cos(a) * randRange(1.2, 4.5), y: randRange(0.4, 3.2), z: en.z + Math.sin(a) * randRange(1.2, 4.5),
          vx: -Math.cos(a) * 4.5, vy: 3.0, vz: -Math.sin(a) * 4.5,
          color: Math.random() < 0.4 ? [1.0, 0.90, 0.42] : [1.0, 0.34, 0.06],
          size: 0.26, life: 0.45, gravity: 0, glow: true, additive: true
        });
      }
      if (!pt.didBlast1 && pt.timer >= 0.85) {
        pt.didBlast1 = true;
        playSfx('boss_roar', 1.0);
        playSfx('fire', 1.0);
        playSfx('heavy_hit', 1.0);
        fx.shake(1.4);
        fx.decal('scorch', en.x, en.z, 5.2, [0.10, 0.03, 0.02], 0.78);
        fx.spawnAoEVisual('ring', en.x, en.z, 9.2, [1.0, 0.46, 0.10], 0.72);
        fx.spawnAoEVisual('ring', en.x, en.z, 6.2, [1.0, 0.88, 0.36], 0.55);
        fx.burst(en.x, 1.5, en.z, [1.0, 0.52, 0.12], 28, 10.5, 0.78, 0.32, 3.5, 1.3);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          fx.lightning(en.x, 2.2, en.z, en.x + Math.cos(a) * 7.5, 0.4, en.z + Math.sin(a) * 7.5, [1.0, 0.66, 0.18], 0.42, 0.18);
        }
        if (p && dist2D(en.x, en.z, p.x, p.z) <= 8.6) {
          fx.damagePlayer(en.dmg * 1.35, en);
        }
      }
    }

    if (pt.timer >= pt.duration) {
      en.bossPhaseTransition = null;
      en.invulnTimer = 0;
      en.isInvulnerable = false;
      en.phaseTransTimer = 0;
      clearMoveTelemetry(en);
      resetBossMoveTelemetry(en);
      setAirborne(en, (pt.key === 'archbishop' && en.bossPhase >= 2) ? 0.85 : 0);
      en.bossRecoverTimer = 0.45;
      // Immediately queue signature Phase 2/3 showcase move soon!
      if (pt.key === 'archbishop') en.bossCooldowns.waterfowl_flurry = 0.2;
      if (pt.key === 'plague_warden') en.bossCooldowns.boomerang_scythes = 0.3;
      if (pt.key === 'dread_lord' && pt.phase === 2) en.bossCooldowns.radahn_comet_dive = 0.3;
      if (pt.key === 'dread_lord' && pt.phase === 3) en.bossCooldowns.cataclysm_beams = 0.2;
      setAnimState(en, 'idle', 0);
    }
  }

  // --------------------------------------------------------------------------
  // Public API: onBossDamaged (Poise / Stagger Break + Phase Check)
  // --------------------------------------------------------------------------
  function onBossDamaged(en, dmg, isHeavy, isCrit, isDot) {
    if (!en || !en.isBoss) {
      return { dmgMult: 1.0, staggered: false, phaseTriggered: false, invulnerable: false };
    }
    ensureInit(en);
    const prevSource = activeBossAudioSource;
    activeBossAudioSource = en;
    const fx = makeFX(null);

    if (en.invulnTimer > 0 || en.isInvulnerable || en.bossPhaseTransition) {
      fx.floatingText(en.x, 2.6 * en.scale, en.z, 'IMMUNE', '#ffe477', 1.05);
      activeBossAudioSource = prevSource;
      return { dmgMult: 0, staggered: false, phaseTriggered: false, invulnerable: true };
    }

    const wasStaggered = en.staggerTimer > 0;
    const dmgMult = wasStaggered ? STAGGER_DMG_MULT : 1.0;

    // Accumulate Poise damage when not already staggered
    let staggered = false;
    if (!wasStaggered && en.hp > 0) {
      const hpPct = (dmg || 0) / Math.max(1, en.maxHp);
      let poiseDmg = (isHeavy ? 34 : 13) + hpPct * 115;
      if (isCrit) poiseDmg *= 1.45;
      if (isDot) poiseDmg *= 0.14;
      else en.poiseRegenDelay = POISE_REGEN_WAIT;

      en.poise = Math.max(0, en.poise - poiseDmg);
      if (en.poise <= 0) {
        staggered = true;
        triggerPoiseBreak(en, fx);
      }
    }

    // Check Phase Transitions (only if still alive!)
    const phaseTriggered = (en.hp > 0) ? checkPhaseThresholds(en, fx) : false;

    return { dmgMult, staggered, phaseTriggered, invulnerable: false };
  }

  function triggerPoiseBreak(en, fx) {
    en.staggerTimer = STAGGER_DURATION;
    en.staggerProgress = 0;
    en.poise = 0;
    en.bossMove = null;
    en.bossMoveData = null;
    en.bossMoveStage = 0;
    en.bossMoveTimer = 0;
    en.bossRecoverTimer = 0.65;
    en.isInvulnerable = false;
    clearMoveTelemetry(en);
    resetBossMoveTelemetry(en);
    setAirborne(en, 0);
    setAnimState(en, 'stagger', 0);

    playSfx('level_up', 0.9);
    playSfx('heavy_hit', 1.0);
    fx.shake(0.65);
    fx.floatingText(en.x, 3.1 * en.scale, en.z, 'POISE BROKEN!', '#ffe44d', 1.5);
    fx.toast(`${en.name} STAGGERED! 1.6x Damage for 2.2s!`, '#ffe44d');
    fx.spawnAoEVisual('ring', en.x, en.z, 5.4, [1.0, 0.86, 0.22], 0.65);
    fx.burst(en.x, 1.4, en.z, [1.0, 0.88, 0.26], 28, 7.8, 0.72, 0.28, 5.5, 1.25);
    fx.slashArc(en.x, 1.4, en.z, 0, 3.8, [1.0, 0.92, 0.45], Math.PI * 2.0, 0.35);

    const E = getEvents();
    if (E) {
      E.emit('boss_stagger', { bossId: en.typeId || en._bossKey, enemy: en, name: en.name, duration: STAGGER_DURATION });
    }
  }

  function getDamageMultiplier(en) {
    if (!en || !en.isBoss) return 1.0;
    ensureInit(en);
    if (en.invulnTimer > 0 || en.isInvulnerable || en.bossPhaseTransition) return 0;
    if (en.staggerTimer > 0) return STAGGER_DMG_MULT;
    return 1.0;
  }

  function getBossInfo(en) {
    if (!en || !en.isBoss) return null;
    ensureInit(en);
    return {
      name: en.name,
      subtitle: en.bossSubtitle || en.subtitle || '',
      phase: en.bossPhase,
      maxPhases: en.bossMaxPhases,
      poise: Math.round(en.poise),
      maxPoise: en.maxPoise,
      poisePct: en.maxPoise > 0 ? clamp(en.poise / en.maxPoise, 0, 1) : 0,
      staggered: en.staggerTimer > 0,
      staggerTimer: en.staggerTimer,
      invulnerable: en.invulnTimer > 0 || en.isInvulnerable,
      activeMove: en.bossMove,
      hpRatio: en.hp / Math.max(1, en.maxHp)
    };
  }

  // --------------------------------------------------------------------------
  // Persistent Hazard / Homing Projectile / Siphon Updaters
  // --------------------------------------------------------------------------
  function updateHazards(en, dt, fx) {
    const S = getState();
    const p = S && S.player;
    emitActiveTelegraphEmbers(en, fx);
    if (!en.bossHazards || en.bossHazards.length === 0) return;

    for (let i = en.bossHazards.length - 1; i >= 0; i--) {
      const hz = en.bossHazards[i];
      hz.life -= dt;

      if (hz.kind === 'delayed_blast') {
        if (hz.life <= 0) {
          playSfx(hz.sfx || 'heavy_hit', 0.65, hz.x, hz.z);
          fx.shake(hz.shake || 0.25);
          fx.spawnAoEVisual('ring', hz.x, hz.z, hz.radius, hz.color, 0.38);
          fx.burst(hz.x, 0.65, hz.z, hz.color, hz.particles || 12, 5.2, 0.48, 0.22, 6.0, 1.15);
          if (hz.decalColor) fx.decal('scorch', hz.x, hz.z, hz.radius * 0.72, hz.decalColor, 0.52);
          if (hz.skyBolt) {
            fx.lightning(hz.x, 18.0, hz.z, hz.x, 0.2, hz.z, hz.color, 0.42, 0.22);
            fx.lightning(hz.x + randRange(-0.8, 0.8), 11.0, hz.z + randRange(-0.8, 0.8), hz.x + randRange(-1.6, 1.6), 4.0, hz.z + randRange(-1.6, 1.6), [1.0, 0.94, 0.72], 0.32, 0.1);
          }
          if (p) {
            const d = dist2D(hz.x, hz.z, p.x, p.z);
            const inner = hz.innerRadius || 0;
            if (d <= hz.radius && d >= inner) {
              fx.damagePlayer(hz.dmg, en);
            }
          }
          en.bossHazards.splice(i, 1);
        }
      } else if (hz.kind === 'pool') {
        hz.tick -= dt;
        if (Math.random() < 0.35) {
          fx.spawnParticle({
            x: hz.x + randRange(-hz.radius * 0.7, hz.radius * 0.7),
            y: 0.18,
            z: hz.z + randRange(-hz.radius * 0.7, hz.radius * 0.7),
            vx: randRange(-0.3, 0.3), vy: randRange(0.8, 1.9), vz: randRange(-0.3, 0.3),
            color: hz.color, size: 0.15, life: 0.42, gravity: -0.4, glow: true, additive: true
          });
        }
        if (hz.tick <= 0) {
          hz.tick = hz.tickRate || 0.6;
          if (p && dist2D(hz.x, hz.z, p.x, p.z) <= hz.radius) {
            fx.damagePlayer(hz.dmg, en);
          }
        }
        if (hz.life <= 0) en.bossHazards.splice(i, 1);
      } else if (hz.kind === 'expanding_ring') {
        const prevR = hz.curRadius;
        hz.curRadius += hz.expandSpeed * dt;
        hz.hitCd = Math.max(0, (hz.hitCd || 0) - dt);
        // Emit fiery ring arc motes
        const segs = 12;
        for (let k = 0; k < segs; k++) {
          const a = (k / segs) * Math.PI * 2 + hz.curRadius * 0.25;
          fx.spawnParticle({
            x: hz.x + Math.cos(a) * hz.curRadius,
            y: 0.45,
            z: hz.z + Math.sin(a) * hz.curRadius,
            vx: Math.cos(a) * 1.4, vy: randRange(0.6, 2.2), vz: Math.sin(a) * 1.4,
            color: k % 2 === 0 ? hz.color : (hz.color2 || hz.color),
            size: 0.24, life: 0.26, gravity: 1.5, glow: true, additive: true
          });
        }
        if (p && hz.hitCd <= 0) {
          const d = dist2D(hz.x, hz.z, p.x, p.z);
          const halfW = hz.thickness || 1.2;
          if (d >= Math.min(prevR, hz.curRadius) - halfW && d <= hz.curRadius + halfW) {
            hz.hitCd = 0.55;
            fx.damagePlayer(hz.dmg, en);
          }
        }
        if (hz.curRadius >= hz.maxRadius || hz.life <= 0) en.bossHazards.splice(i, 1);
      } else if (hz.life <= 0) {
        en.bossHazards.splice(i, 1);
      }
    }
  }

  function emitActiveTelegraphEmbers(en, fx) {
    const S = getState();
    if (!S || !S.aoeEffects || S.aoeEffects.length === 0) return;
    let emitted = 0;
    const MAX_PER_FRAME = 4;
    for (let i = 0; i < S.aoeEffects.length && emitted < MAX_PER_FRAME; i++) {
      const aoe = S.aoeEffects[i];
      if (!aoe || aoe.type !== 'boss_telegraph' || aoe.life <= 0) continue;
      if (Math.random() > 0.65) continue;
      const baseCol = aoe.warnColor || aoe.color || [1.0, 0.36, 0.08];
      // Slight incandescent shift toward molten core without washing into flat neon yellow
      const sparkCol = [
        Math.min(1.0, baseCol[0] * 1.08),
        Math.min(1.0, baseCol[1] * 1.15 + 0.06),
        Math.min(1.0, baseCol[2] * 1.05)
      ];
      let px = aoe.x;
      let pz = aoe.z;
      if (aoe.shape === 'line') {
        const ang = aoe.angle || 0;
        const d = randRange(0.4, aoe.length || 8.0);
        const wOff = randRange(-(aoe.width || 1.6) * 0.48, (aoe.width || 1.6) * 0.48);
        px += Math.sin(ang) * d + Math.cos(ang) * wOff;
        pz += Math.cos(ang) * d - Math.sin(ang) * wOff;
      } else if (aoe.shape === 'cone') {
        const ang = (aoe.angle || 0) + randRange(-(aoe.arcSpan || 1.4) * 0.5, (aoe.arcSpan || 1.4) * 0.5);
        const r = (aoe.radius || 4.5) * (0.55 + Math.random() * 0.45);
        px += Math.sin(ang) * r;
        pz += Math.cos(ang) * r;
      } else {
        const a = Math.random() * Math.PI * 2;
        const outer = aoe.radius || 3.0;
        const inner = aoe.innerRadius || 0;
        const r = (inner > 0 && Math.random() < 0.35) ? inner : outer * randRange(0.86, 1.02);
        px += Math.cos(a) * r;
        pz += Math.sin(a) * r;
      }
      fx.spawnParticle({
        x: px,
        y: randRange(0.10, 0.28),
        z: pz,
        vx: randRange(-0.42, 0.42),
        vy: randRange(1.45, 3.15),
        vz: randRange(-0.42, 0.42),
        color: sparkCol,
        size: randRange(0.08, 0.15),
        life: randRange(0.32, 0.62),
        gravity: -0.65,
        alpha: 0.92,
        glow: true,
        additive: true
      });
      emitted++;
    }
  }

  function updateBossProjectiles(en, dt, fx) {
    const S = getState();
    if (!S || !S.projectiles || !S.player) return;
    const p = S.player;
    for (let i = S.projectiles.length - 1; i >= 0; i--) {
      const pr = S.projectiles[i];
      if (!pr || pr.ownerId !== en.id) continue;

      if (pr.bossHoming) {
        // Gentle homing plague skull steering (fairly jukeable!)
        if (pr.homingTime > 0) {
          pr.homingTime -= dt;
          const desired = angle2D(pr.x, pr.z, p.x, p.z);
          const diff = wrapAngle(desired - pr.ry);
          const maxTurn = (pr.turnRate || 1.9) * dt;
          pr.ry += clamp(diff, -maxTurn, maxTurn);
          pr.vx = Math.sin(pr.ry) * pr.speed;
          pr.vz = Math.cos(pr.ry) * pr.speed;
        }
        if (Math.random() < 0.75) {
          fx.spawnParticle({
            x: pr.x, y: pr.y, z: pr.z,
            vx: randRange(-0.4, 0.4), vy: randRange(0.2, 0.8), vz: randRange(-0.4, 0.4),
            color: pr.color, size: 0.19, life: 0.28, gravity: 0, glow: true, additive: true
          });
        }
      } else if (pr.bossHelix) {
        // Spiraling golden fire orb expanding outward along an angular helix curve!
        pr.age = (pr.age || 0) + dt;
        const r = pr.helixStartR + pr.helixRadialSpeed * pr.age;
        const a = pr.helixBaseAngle + pr.helixOmega * pr.age;
        const tx = pr.helixCX + Math.cos(a) * r;
        const tz = pr.helixCZ + Math.sin(a) * r;
        const invDt = dt > 0.0001 ? 1 / dt : 60;
        pr.vx = (tx - pr.x) * invDt;
        pr.vz = (tz - pr.z) * invDt;
        pr.ry = Math.atan2(pr.vx, pr.vz);
        if (Math.random() < 0.6) {
          fx.spawnParticle({
            x: pr.x, y: 1.15, z: pr.z,
            vx: 0, vy: 0.4, vz: 0,
            color: [1.0, 0.84, 0.28], size: 0.16, life: 0.24, gravity: 0, glow: true, additive: true
          });
        }
      }
    }
  }

  function updatePlagueSiphon(en, dt, fx) {
    if (!en.bossSiphonThralls || en.bossSiphonThralls.length === 0) return;
    const S = getState();
    if (!S || !S.enemies) return;

    // Filter to still-living summoned thralls
    const alive = [];
    for (let i = 0; i < en.bossSiphonThralls.length; i++) {
      const rec = en.bossSiphonThralls[i];
      rec.wait -= dt;
      const thrall = S.enemies.find(m => m && m.id === rec.id && m.hp > 0);
      if (thrall) alive.push({ rec, thrall });
    }
    en.bossSiphonThralls = alive.map(a => a.rec);
    if (alive.length === 0) return;

    const ready = alive.filter(a => a.rec.wait <= 0);
    if (ready.length === 0) return;

    en.bossSiphonTimer -= dt;
    // Continuous eerie tether lightning pulse
    for (let i = 0; i < ready.length; i++) {
      const th = ready[i].thrall;
      if (Math.random() < 0.25) {
        fx.lightning(th.x, 1.2, th.z, en.x, 1.8 * en.scale * 0.65, en.z, [0.22, 1.0, 0.52], 0.22, 0.16);
      }
    }

    if (en.bossSiphonTimer <= 0) {
      en.bossSiphonTimer = 1.65;
      let totalHeal = 0;
      for (let i = 0; i < ready.length; i++) {
        const th = ready[i].thrall;
        const healAmt = Math.round(en.maxHp * 0.028);
        totalHeal += healAmt;
        fx.lightning(th.x, 1.25, th.z, en.x, 2.0, en.z, [0.24, 1.0, 0.54], 0.42, 0.22);
        fx.burst(th.x, 1.1, th.z, [0.26, 1.0, 0.52], 6, 3.0, 0.4, 0.18, -1.0, 0.8);
        ready[i].rec.ticks = (ready[i].rec.ticks || 0) + 1;
        // Consume thrall after 3 siphons so siphon doesn't stall forever
        if (ready[i].rec.ticks >= 3) {
          th.hp = 0;
          const idx = S.enemies.indexOf(th);
          if (idx !== -1) S.enemies.splice(idx, 1);
          fx.burst(th.x, 1.0, th.z, [0.28, 1.0, 0.46], 12, 4.5, 0.5, 0.22, 6.0, 1.0);
        }
      }
      if (totalHeal > 0) {
        en.hp = Math.min(en.maxHp, en.hp + totalHeal);
        playSfx('poison', 0.75);
        fx.floatingText(en.x, 2.8 * en.scale, en.z, `+${totalHeal} SIPHON`, '#5dff96', 1.15);
        fx.spawnAoEVisual('ring', en.x, en.z, 3.4, [0.24, 1.0, 0.52], 0.45);
      }
    }
  }

  function updatePhaseAuraParticles(en, dt, fx) {
    if (en.bossPhase < 2 && en.staggerTimer <= 0) return;
    if (en.staggerTimer > 0) {
      if (Math.random() < 0.45) {
        fx.spawnParticle({
          x: en.x + randRange(-1.4, 1.4), y: randRange(0.5, 2.0), z: en.z + randRange(-1.4, 1.4),
          vx: randRange(-0.4, 0.4), vy: randRange(1.2, 2.4), vz: randRange(-0.4, 0.4),
          color: [1.0, 0.88, 0.30], size: 0.16, life: 0.4, gravity: 0, glow: true, additive: true
        });
      }
      return;
    }
    const prob = en.bossPhase >= 3 ? 0.78 : 0.46;
    if (Math.random() < prob) {
      const col = en.bossGlowColor || [1.0, 0.52, 0.16];
      const ang = Math.random() * Math.PI * 2;
      const rad = randRange(0.6, 1.9);
      fx.spawnParticle({
        x: en.x + Math.cos(ang) * rad,
        y: (en.airborneHeight || 0) + randRange(0.4, 2.6),
        z: en.z + Math.sin(ang) * rad,
        vx: randRange(-0.5, 0.5), vy: randRange(1.4, 3.2), vz: randRange(-0.5, 0.5),
        color: col, size: randRange(0.12, 0.22), life: randRange(0.4, 0.72),
        gravity: -0.6, glow: true, additive: true
      });
    }
  }

  // --------------------------------------------------------------------------
  // Move Pickers (Smart distance/phase-weighted variety, no stale repeats)
  // --------------------------------------------------------------------------
  function chooseNextMove(en, dist) {
    const key = en._bossKey || resolveBossKey(en);
    const cd = en.bossCooldowns || {};
    const candidates = [];
    const add = (id, weight) => {
      if ((cd[id] || 0) <= 0) {
        candidates.push({ id, weight: id === en.bossLastMove ? weight * 0.2 : weight });
      }
    };

    if (key === 'archbishop') {
      add('eclipse_lances', 1.2);
      add('phantom_blink_cleave', dist > 3.5 ? 1.5 : 1.0);
      add('sacred_orbitals', 1.05);
      if (en.bossPhase >= 2) {
        add('waterfowl_flurry', 1.85);
        add('eclipse_beam', 1.75);
      }
    } else if (key === 'plague_warden') {
      add('rot_leap_fissures', dist > 3.2 ? 1.55 : 1.15);
      add('plague_swarm', dist > 4.2 ? 1.35 : 0.9);
      add('crypt_siphon', 0.95);
      if (en.bossPhase >= 2) {
        add('boomerang_scythes', 1.85);
        add('pestilence_vortex', 1.6);
      }
    } else {
      add('cinder_4hit_combo', dist < 6.5 ? 1.6 : 0.95);
      add('magma_faultlines', 1.25);
      add('abyssal_meteors', 1.1);
      if (en.bossPhase >= 2) {
        add('radahn_comet_dive', 1.9);
        add('cinder_breath_sweep', 1.55);
        add('infernal_charge', dist > 4.0 ? 1.55 : 1.0);
      }
      if (en.bossPhase >= 3) {
        add('cataclysm_beams', 2.0);
      }
    }

    if (candidates.length === 0) return null;
    let total = 0;
    for (let i = 0; i < candidates.length; i++) total += candidates[i].weight;
    let r = Math.random() * total;
    for (let i = 0; i < candidates.length; i++) {
      r -= candidates[i].weight;
      if (r <= 0) return candidates[i].id;
    }
    return candidates[0].id;
  }

  function startMove(en, moveId, p, fx) {
    en.bossMove = moveId;
    en.bossMoveTimer = 0;
    en.bossMoveStage = 0;
    en.bossMoveData = {};
    clearMoveTelemetry(en);
    resetBossMoveTelemetry(en);
    en.bossMoveSubphase = 'windup';

    // Base cooldowns per signature move
    const cds = {
      eclipse_lances: 7.5,
      phantom_blink_cleave: 8.2,
      sacred_orbitals: 9.8,
      waterfowl_flurry: 10.5,
      eclipse_beam: 12.2,
      rot_leap_fissures: 7.5,
      plague_swarm: 7.2,
      crypt_siphon: 14.5,
      boomerang_scythes: 9.6,
      pestilence_vortex: 11.8,
      cinder_4hit_combo: 6.8,
      magma_faultlines: 8.2,
      abyssal_meteors: 9.8,
      radahn_comet_dive: 12.8,
      cinder_breath_sweep: 10.5,
      infernal_charge: 9.4,
      cataclysm_beams: 11.0
    };
    const mult = en.bossPhase >= 3 ? 0.72 : (en.bossPhase === 2 ? 0.85 : 1.0);
    en.bossCooldowns[moveId] = (cds[moveId] || 8.0) * mult;

    // Immediate opening cue per move
    if (moveId === 'waterfowl_flurry') {
      playSfx('arcane', 0.9);
      fx.floatingText(en.x, 3.0 * en.scale, en.z, 'ECLIPSE FLURRY', '#ffcb4d', 1.15);
    } else if (moveId === 'eclipse_beam') {
      playSfx('arcane', 1.0);
      fx.floatingText(en.x, 3.0 * en.scale, en.z, 'SOLAR ECLIPSE', '#ffe078', 1.18);
    } else if (moveId === 'radahn_comet_dive') {
      playSfx('boss_roar', 0.95);
      fx.floatingText(en.x, 3.3 * en.scale, en.z, 'STARFALL CINDER', '#ff9438', 1.28);
    } else if (moveId === 'cataclysm_beams') {
      playSfx('boss_roar', 0.9);
      fx.floatingText(en.x, 3.2 * en.scale, en.z, 'ASHEN CATACLYSM', '#ff492e', 1.25);
    } else if (moveId === 'boomerang_scythes') {
      playSfx('slash', 0.95);
      fx.floatingText(en.x, 3.0 * en.scale, en.z, 'REAPING SPIRAL', '#6dff92', 1.15);
    } else if (moveId === 'pestilence_vortex') {
      playSfx('poison', 1.0);
      fx.floatingText(en.x, 3.0 * en.scale, en.z, 'ROT VORTEX', '#5dff88', 1.15);
    } else if (moveId === 'crypt_siphon') {
      playSfx('poison', 0.85);
    }
  }

  // ==========================================================================
  // ARCHBISHOP MALAKOR MOVESET (Floor 2)
  // ==========================================================================
  function updateArchbishopMove(en, dt, p, fx) {
    const md = en.bossMoveData;
    en.bossMoveTimer += dt;
    const t = en.bossMoveTimer;

    switch (en.bossMove) {
      // 1. ECLIPSE LANCES: 5 sequentially tracked gold-crimson ground sigils erupting into sky pillars
      case 'eclipse_lances': {
        if (md.count === undefined) { md.count = 0; md.nextAt = 0.05; }
        const lanceSub = t < 0.40 ? 'windup'
          : ((md.count >= 5 && t >= md.nextAt) ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, lanceSub, clamp(t / 3.0, 0, 1), {
          windupDur: 0.40,
          windupElapsed: lanceSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        en.ry = lerpAngle(en.ry, angle2D(en.x, en.z, p.x, p.z), clamp(dt * 8, 0, 1));
        setAnimState(en, 'cast', 0.5 + 0.3 * Math.sin(t * 8));
        if (md.count < 5 && t >= md.nextAt) {
          md.count++;
          md.nextAt += 0.48;
          const lead = 0.35 + (md.count % 2) * 0.4;
          const tx = p.x + (p.vx || 0) * lead + randRange(-0.9, 0.9);
          const tz = p.z + (p.vz || 0) * lead + randRange(-0.9, 0.9);
          const safe = fx.clampWalkable(tx, tz, 0.6);
          playSfx('arcane', 0.55);
          addBossHazard(en, {
            kind: 'delayed_blast', aoeType: 'boss_telegraph',
            x: safe.x, z: safe.z, radius: 2.35,
            life: 0.85, dmg: en.dmg * 1.18,
            color: [0.95, 0.56, 0.14], warnColor: [0.92, 0.22, 0.12],
            sfx: 'lightning', shake: 0.34, particles: 14,
            skyBolt: true, decalColor: [0.18, 0.08, 0.03]
          }, fx);
        }
        if (md.count >= 5 && t >= md.nextAt + 0.55) {
          finishMove(en, 0.95);
        }
        return;
      }

      // 2. PHANTOM BLINK CLEAVE: Teleports behind player, 0.55s tense red-gold glint, giant 260° slash wave
      case 'phantom_blink_cleave': {
        const blinkTotal = 1.03; // 0.55s blink windup + 0.48s cleave/recovery
        if (en.bossMoveStage === 0) {
          // Teleport disappear burst
          fx.burst(en.x, 1.3, en.z, [1.0, 0.78, 0.24], 16, 5.8, 0.45, 0.22, 0, 1.0);
          playSfx('portal', 0.75);
          // Pick walkable position behind player
          const backAng = (p.ry || 0) + Math.PI;
          let targetPos = null;
          const offsets = [0, 0.95, -0.95, 1.9, -1.9, Math.PI];
          const W = getWorld(), S = getState();
          for (let i = 0; i < offsets.length; i++) {
            const a = backAng + offsets[i];
            const candX = p.x + Math.sin(a) * 2.9;
            const candZ = p.z + Math.cos(a) * 2.9;
            if (!W || !S || !S.map || W.isWalkable(S.map, candX, candZ, en.radius || 1.0)) {
              targetPos = { x: candX, z: candZ };
              break;
            }
          }
          if (!targetPos) targetPos = fx.clampWalkable(p.x + 2.8, p.z + 2.8, en.radius || 1.0);
          en.x = targetPos.x;
          en.z = targetPos.z;
          en.ry = angle2D(en.x, en.z, p.x, p.z);
          md.aimAngle = en.ry;
          fx.burst(en.x, 1.3, en.z, [1.0, 0.34, 0.16], 16, 5.5, 0.42, 0.22, 0, 1.0);
          en.bossTelegraphAngle = md.aimAngle;
          const span = (260 * Math.PI) / 180;
          fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 5.0, [0.92, 0.22, 0.12], 0.55, {
            warnColor: [0.95, 0.56, 0.14], shape: 'cone', angle: md.aimAngle, arcSpan: span, length: 5.0
          });
          emitBossTelegraph(en, { kind: 'cone', x: en.x, z: en.z, radius: 5.0, angle: md.aimAngle, arcSpan: span, color: [1.0, 0.26, 0.14], progress: 0 });
          setAnimState(en, 'windup', 0.2);
          setBossMoveTelemetry(en, 'windup', 0, {
            comboHit: 0,
            swingDir: -1,
            windupDur: 0.55,
            windupElapsed: 0
          });
          en.bossMoveStage = 1;
          en.bossMoveTimer = 0;
        } else if (en.bossMoveStage === 1) {
          // 0.55s tense glint charge!
          setBossMoveTelemetry(en, 'windup', clamp(t / blinkTotal, 0, 1), {
            comboHit: 0,
            swingDir: -1,
            windupDur: 0.55,
            windupElapsed: t
          });
          const pNorm = clamp(t / 0.55, 0, 1);
          if (en.bossTelegraphs[0]) en.bossTelegraphs[0].progress = pNorm;
          if (Math.random() < 0.7) {
            const gx = en.x + Math.sin(md.aimAngle - 1.1) * 1.6;
            const gz = en.z + Math.cos(md.aimAngle - 1.1) * 1.6;
            fx.spawnParticle({ x: gx, y: 1.9, z: gz, color: [1.0, 0.90, 0.40], size: 0.26, life: 0.16, gravity: 0, glow: true, additive: true });
          }
          if (t >= 0.55) {
            // Unleash massive 260° crescent slash wave!
            const span = (260 * Math.PI) / 180;
            playSfx('slash', 1.0);
            playSfx('heavy_hit', 0.95);
            fx.shake(0.52);
            fx.slashArc(en.x, 1.35, en.z, md.aimAngle, 5.2, [1.0, 0.86, 0.32], span, 0.32);
            fx.slashArc(en.x, 1.25, en.z, md.aimAngle, 4.7, [1.0, 0.24, 0.14], span * 0.92, 0.28);
            setAnimState(en, 'attack', 1.0);
            setBossMoveTelemetry(en, 'strike', clamp(0.55 / blinkTotal, 0, 1), { comboHit: 0, swingDir: -1 });
            // Hit check
            const d = dist2D(en.x, en.z, p.x, p.z);
            const diff = Math.abs(wrapAngle(angle2D(en.x, en.z, p.x, p.z) - md.aimAngle));
            if (d <= 5.2 && (diff <= span * 0.5 || d <= 1.8)) {
              fx.damagePlayer(en.dmg * 1.45, en);
            }
            // Send out 3 expanding golden wave projectiles
            for (let k = -1; k <= 1; k++) {
              fx.spawnProjectile(en.x, en.z, md.aimAngle + k * 0.38, 12.2, en.dmg * 0.9, [1.0, 0.72, 0.20], 'fire', 0.55, 1.35);
            }
            en.bossTelegraphs = [];
            en.bossTelegraphAngle = null;
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 2) {
          const blinkSub = t < 0.18 ? 'strike' : 'recovery';
          setBossMoveTelemetry(en, blinkSub, clamp((0.55 + t) / blinkTotal, 0, 1), {
            comboHit: 0,
            swingDir: -1
          });
          if (t >= 0.48) finishMove(en, 0.85);
        }
        return;
      }

      // 3. SACRED ORBITALS: 8 spiraling golden fire orbs radiating outward in a curving helix
      case 'sacred_orbitals': {
        if (en.bossMoveStage === 0) {
          en.bossMoveStage = 1;
          md.launched = 0;
          md.nextLaunch = 0.25;
          playSfx('arcane', 0.85);
          fx.spawnAoEVisual('ring', en.x, en.z, 3.8, [1.0, 0.82, 0.28], 0.55);
          setAnimState(en, 'cast', 0.4);
        }
        const orbWindupDur = 0.50;
        const orbSub = t < orbWindupDur ? 'windup'
          : ((md.launched >= 8 && t >= 2.45) ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, orbSub, clamp(t / 2.8, 0, 1), {
          windupDur: orbWindupDur,
          windupElapsed: orbSub === 'windup' ? t : undefined
        });
        const orbBaseHover = en.bossPhase >= 2 ? 0.85 : 0;
        let hoverTarget;
        if (t < 0.55) {
          const rise = clamp(t / 0.55, 0, 1);
          hoverTarget = orbBaseHover + (1.35 - orbBaseHover) * Math.sin(rise * Math.PI * 0.5);
        } else if (t < 2.45) {
          hoverTarget = 1.35 + 0.10 * Math.sin(clamp((t - 0.55) / 1.90, 0, 1) * Math.PI);
        } else {
          const settle = clamp((t - 2.45) / 0.35, 0, 1);
          const ease = settle * settle * (3 - 2 * settle);
          hoverTarget = lerp(1.35, orbBaseHover, ease);
        }
        setAirborne(en, Math.max(orbBaseHover, hoverTarget));
        // Slowly advance toward player
        const ang = angle2D(en.x, en.z, p.x, p.z);
        en.ry = lerpAngle(en.ry, ang, clamp(dt * 4, 0, 1));
        if (dist2D(en.x, en.z, p.x, p.z) > 4.2) {
          fx.moveEntity(en, Math.sin(ang) * en.speed * 0.48 * dt, Math.cos(ang) * en.speed * 0.48 * dt);
        }
        if (md.launched < 8 && t >= md.nextLaunch) {
          const isSecond = md.launched >= 4;
          const idx = md.launched % 4;
          const baseA = en.ry + (idx / 4) * Math.PI * 2 + (isSecond ? Math.PI * 0.25 : 0);
          const dir = isSecond ? -1 : 1;
          const ox = en.x + Math.cos(baseA) * 1.5;
          const oz = en.z + Math.sin(baseA) * 1.5;
          fx.spawnProjectile(ox, oz, baseA, 6.2, en.dmg * 0.85, [1.0, 0.78, 0.22], 'fire', 0.44, 3.2, {
            ownerId: en.id,
            bossHelix: true,
            age: 0,
            helixCX: en.x,
            helixCZ: en.z,
            helixBaseAngle: baseA,
            helixStartR: 1.5,
            helixRadialSpeed: 2.9,
            helixOmega: dir * 1.65
          });
          playSfx('fire', 0.5);
          md.launched++;
          md.nextLaunch += 0.26;
        }
        if (md.launched >= 8 && t >= 2.8) {
          finishMove(en, 0.82);
        }
        return;
      }

      // 4. [P2] WATERFOWL FLURRY: 3-stage rapid chain dash-flurry with blazing ribbons & delayed ember trails
      case 'waterfowl_flurry': {
        if (md.dashIdx === undefined) {
          md.dashIdx = 0;
          md.sub = 'telegraph';
          md.subT = 0;
        }
        md.subT += dt;
        const teleDur = md.dashIdx === 0 ? 0.42 : (md.dashIdx === 1 ? 0.30 : 0.34);
        const dashDur = 0.23;
        const flurryHit = clamp(md.dashIdx, 0, 2);
        const flurryDir = flurryHit % 2 === 0 ? -1 : 1;
        let flurrySub;
        if (md.sub === 'recover') flurrySub = 'recovery';
        else if (md.sub === 'telegraph' && md.dashIdx === 0) flurrySub = 'airborne';
        else flurrySub = flurryHit === 1 ? 'strike' : 'dash';
        setBossMoveTelemetry(en, flurrySub, clamp(t / 2.45, 0, 1), {
          comboHit: flurryHit,
          swingDir: flurryDir,
          windupDur: teleDur,
          windupElapsed: md.sub === 'telegraph' ? md.subT : undefined
        });
        const flurryBaseHover = 0.85;
        if (md.sub === 'telegraph' && md.dashIdx === 0) {
          const rise = clamp(md.subT / teleDur, 0, 1);
          setAirborne(en, flurryBaseHover + 0.55 * Math.sin(rise * Math.PI * 0.5));
        } else if (md.sub !== 'recover') {
          setAirborne(en, lerp(en.airborneHeight || flurryBaseHover, flurryBaseHover + 0.12, clamp(dt * 7, 0, 1)));
        } else {
          setAirborne(en, lerp(en.airborneHeight || flurryBaseHover, flurryBaseHover, clamp(dt * 8, 0, 1)));
        }

        if (md.sub === 'telegraph') {
          if (md.subT <= dt * 1.2) {
            md.dir = angle2D(en.x, en.z, p.x, p.z);
            en.ry = md.dir;
            en.bossTelegraphAngle = md.dir;
            md.didHit = false;
            fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 8.5, [0.92, 0.24, 0.12], teleDur, {
              warnColor: [0.95, 0.56, 0.14], shape: 'line', angle: md.dir, length: 8.5, width: 1.9
            });
            playSfx('arcane', 0.72);
            fx.burst(en.x, 1.8, en.z, [1.0, 0.92, 0.42], 8, 3.8, 0.28, 0.22, 0, 0.5);
            setAnimState(en, 'windup', 0.35);
          }
          if (md.subT >= teleDur) {
            md.sub = 'dash';
            md.subT = 0;
            md.trailTick = 0;
            playSfx('slash', 1.0);
            playSfx('dodge', 0.85);
            fx.shake(0.32);
          }
        } else if (md.sub === 'dash') {
          const speed = 36.0;
          fx.moveEntity(en, Math.sin(md.dir) * speed * dt, Math.cos(md.dir) * speed * dt);
          en.ry = md.dir;
          setAnimState(en, 'attack', 0.95);
          md.trailTick -= dt;
          if (md.trailTick <= 0) {
            md.trailTick = 0.045;
            // Blazing gold-crimson waterfowl slash ribbons!
            fx.slashArc(en.x, 1.25 + (en.airborneHeight || 0) * 0.3, en.z, md.dir + randRange(-0.9, 0.9), 3.6, md.dashIdx % 2 === 0 ? [1.0, 0.86, 0.30] : [1.0, 0.26, 0.14], Math.PI * 1.45, 0.22);
            fx.spawnParticle({ x: en.x, y: 1.2, z: en.z, color: [1.0, 0.76, 0.24], size: 0.24, life: 0.35, gravity: 0, glow: true, additive: true });
            // Delayed exploding ember orbs left along dash path!
            addBossHazard(en, {
              kind: 'delayed_blast', aoeType: 'boss_telegraph',
              x: en.x + randRange(-0.4, 0.4), z: en.z + randRange(-0.4, 0.4),
              radius: 2.0, life: 0.65, dmg: en.dmg * 0.78,
              color: [0.95, 0.42, 0.12], warnColor: [0.95, 0.56, 0.14],
              sfx: 'fire', shake: 0.16, particles: 8
            }, fx);
          }
          if (!md.didHit && dist2D(en.x, en.z, p.x, p.z) <= 2.45) {
            md.didHit = true;
            fx.damagePlayer(en.dmg * 1.05, en);
          }
          if (md.subT >= dashDur) {
            md.dashIdx++;
            if (md.dashIdx < 3) {
              md.sub = 'telegraph';
              md.subT = 0;
            } else {
              // Dramatic finishing cross-slash nova!
              fx.slashArc(en.x, 1.35, en.z, 0, 4.4, [1.0, 0.92, 0.46], Math.PI * 2.0, 0.32);
              fx.spawnAoEVisual('ring', en.x, en.z, 4.4, [1.0, 0.38, 0.16], 0.42);
              playSfx('heavy_hit', 0.9);
              fx.shake(0.5);
              if (dist2D(en.x, en.z, p.x, p.z) <= 4.3) {
                fx.damagePlayer(en.dmg * 1.15, en);
              }
              md.sub = 'recover';
              md.subT = 0;
              en.bossTelegraphAngle = null;
            }
          }
        } else if (md.subT >= 0.70) {
          finishMove(en, 0.92);
        }
        return;
      }

      // 5. [P2] ECLIPSE BEAM: 160° sweeping solar-eclipse laser beam (dodge-rollable!)
      case 'eclipse_beam': {
        const BEAM_LEN = 15.0;
        const SWEEP_SPAN = (160 * Math.PI) / 180;
        const SWEEP_DUR = 2.4;
        const BEAM_WINDUP = 0.70;
        const BEAM_RECOVER = 0.60;
        const BEAM_TOTAL = BEAM_WINDUP + SWEEP_DUR + BEAM_RECOVER;
        const beamBaseHover = en.bossPhase >= 2 ? 0.85 : 0;
        if (en.bossMoveStage === 0) {
          const toP = angle2D(en.x, en.z, p.x, p.z);
          md.dirSign = Math.random() < 0.5 ? 1 : -1;
          md.startAngle = toP - md.dirSign * (SWEEP_SPAN * 0.5);
          md.hitCd = 0;
          en.bossBeamAngle = md.startAngle;
          en.bossBeamLength = BEAM_LEN;
          en.bossBeamWidth = 1.25;
          en.bossBeamColor = [1.0, 0.80, 0.24];
          en.bossBeamActive = false;
          en.bossTelegraphAngle = md.startAngle;
          en.ry = md.startAngle;
          fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 2.2, [0.95, 0.56, 0.14], 0.70, {
            warnColor: [0.92, 0.22, 0.12], shape: 'line', angle: md.startAngle, length: BEAM_LEN, width: 1.6
          });
          emitBossTelegraph(en, { kind: 'line', x: en.x, z: en.z, angle: md.startAngle, length: BEAM_LEN, width: 1.6, color: [1.0, 0.86, 0.32], progress: 0 });
          playSfx('arcane', 0.95);
          setBossMoveTelemetry(en, 'windup', 0, {
            swingDir: md.dirSign,
            windupDur: BEAM_WINDUP,
            windupElapsed: 0
          });
          en.bossMoveStage = 1;
          en.bossMoveTimer = 0;
        } else if (en.bossMoveStage === 1) {
          const wuP = clamp(t / BEAM_WINDUP, 0, 1);
          const wuEase = 1 - Math.pow(1 - wuP, 2);
          setAirborne(en, beamBaseHover + (1.55 - beamBaseHover) * wuEase);
          setBossMoveTelemetry(en, 'windup', clamp(t / BEAM_TOTAL, 0, 1), {
            swingDir: md.dirSign,
            windupDur: BEAM_WINDUP,
            windupElapsed: t
          });
          if (en.bossTelegraphs[0]) en.bossTelegraphs[0].progress = clamp(t / 0.70, 0, 1);
          // Telegraph glint particles along the line
          if (Math.random() < 0.85) {
            const dist = randRange(0.8, BEAM_LEN);
            fx.spawnParticle({
              x: en.x + Math.sin(md.startAngle) * dist,
              y: 1.25,
              z: en.z + Math.cos(md.startAngle) * dist,
              color: [1.0, 0.92, 0.48], size: 0.16, life: 0.18, gravity: 0, glow: true, additive: true
            });
          }
          if (t >= BEAM_WINDUP) {
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
            en.bossBeamActive = true;
            en.bossTelegraphs = [];
            playSfx('boss_roar', 0.72);
            playSfx('lightning', 1.0);
            fx.shake(0.55);
          }
        } else if (en.bossMoveStage === 2) {
          const pNorm = clamp(t / SWEEP_DUR, 0, 1);
          const curA = md.startAngle + md.dirSign * SWEEP_SPAN * pNorm;
          en.bossBeamAngle = curA;
          en.ry = curA;
          en.bossTelegraphAngle = curA;
          setBossMoveTelemetry(en, 'channel', clamp((BEAM_WINDUP + t) / BEAM_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          // Smooth levitating lift into the sweep, then gentle settle at the tail
          const sweepLift = 1.55 + 0.50 * Math.sin(pNorm * Math.PI) - 0.25 * pNorm;
          setAirborne(en, Math.max(beamBaseHover, sweepLift));
          setAnimState(en, 'cast', 0.85);
          const ex = en.x + Math.sin(curA) * BEAM_LEN;
          const ez = en.z + Math.cos(curA) * BEAM_LEN;
          const by = 1.35 + (en.airborneHeight || 0) * 0.45;
          // Dense crackling laser visuals
          if (Math.random() < 0.55) {
            fx.lightning(en.x + Math.sin(curA) * 1.1, by, en.z + Math.cos(curA) * 1.1, ex, 0.55, ez, [1.0, 0.88, 0.34], 0.14, 0.18);
          }
          for (let s = 1; s <= 5; s++) {
            const d = (s / 5) * BEAM_LEN;
            fx.spawnParticle({
              x: en.x + Math.sin(curA) * d + randRange(-0.18, 0.18),
              y: lerp(by, 0.45, s / 5),
              z: en.z + Math.cos(curA) * d + randRange(-0.18, 0.18),
              vx: randRange(-0.8, 0.8), vy: randRange(0.5, 2.0), vz: randRange(-0.8, 0.8),
              color: s % 2 === 0 ? [1.0, 0.94, 0.55] : [1.0, 0.32, 0.14],
              size: s === 5 ? 0.30 : 0.22, life: 0.18, gravity: 0, glow: true, additive: true
            });
          }
          if (Math.random() < 0.3) playSfx('fire', 0.42);
          fx.shake(0.18);

          // Raycast hit check (dodge-rollable with i-frames!)
          md.hitCd = Math.max(0, md.hitCd - dt);
          if (md.hitCd <= 0) {
            const dLine = pointToSegmentDist(p.x, p.z, en.x, en.z, ex, ez);
            if (dLine <= (en.bossBeamWidth * 0.5 + (p.radius || 0.46))) {
              md.hitCd = 0.42;
              fx.damagePlayer(en.dmg * 1.2, en);
            }
          }

          if (t >= SWEEP_DUR) {
            en.bossBeamActive = false;
            en.bossBeamLength = 0;
            en.bossTelegraphAngle = null;
            en.bossMoveStage = 3;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 3) {
          const settle = clamp(t / BEAM_RECOVER, 0, 1);
          const settleEase = settle * settle * (3 - 2 * settle);
          setAirborne(en, lerp(1.30, beamBaseHover, settleEase));
          setBossMoveTelemetry(en, 'recovery', clamp((BEAM_WINDUP + SWEEP_DUR + t) / BEAM_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          if (t >= BEAM_RECOVER) finishMove(en, 1.0);
        }
        return;
      }

      default:
        finishMove(en, 0.6);
    }
  }

  // ==========================================================================
  // MORVATH, SOVEREIGN OF ROT MOVESET (Floor 4)
  // ==========================================================================
  function updatePlagueWardenMove(en, dt, p, fx) {
    const md = en.bossMoveData;
    en.bossMoveTimer += dt;
    const t = en.bossMoveTimer;

    switch (en.bossMove) {
      // 1. ROT LEAP FISSURES: Leaps to height 7.0, tracks then locks floor ring, slams with 6 branching rot fissures + acid pools
      case 'rot_leap_fissures': {
        if (en.bossMoveStage === 0) {
          setBossMoveTelemetry(en, 'windup', clamp(t / 2.0, 0, 1), {
            windupDur: 0.28,
            windupElapsed: t,
            swingDir: -1
          });
          if (t <= dt * 1.2) {
            playSfx('heavy_hit', 0.65);
            fx.burst(en.x, 0.5, en.z, [0.24, 0.96, 0.48], 12, 4.5, 0.45, 0.22, 6.0, 1.0);
            setAnimState(en, 'windup', 0.25);
          }
          if (t >= 0.28) {
            md.targetX = p.x;
            md.targetZ = p.z;
            md.startX = en.x;
            md.startZ = en.z;
            md.locked = false;
            en.bossMoveStage = 1;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 1) {
          const leapDur = 1.12;
          const pNorm = clamp(t / leapDur, 0, 1);
          setBossMoveTelemetry(en, 'airborne', clamp((0.28 + t) / 2.0, 0, 1), { swingDir: -1 });
          // Soaring parabola up to height 7.0!
          setAirborne(en, Math.sin(pNorm * Math.PI) * 7.0);
          // Track player for first 0.62s, then lock!
          if (!md.locked && t < 0.62) {
            md.targetX = lerp(md.targetX, p.x, clamp(dt * 8, 0, 1));
            md.targetZ = lerp(md.targetZ, p.z, clamp(dt * 8, 0, 1));
            if (Math.random() < 0.55) {
              fx.spawnParticle({ x: md.targetX + randRange(-2.5, 2.5), y: 0.25, z: md.targetZ + randRange(-2.5, 2.5), color: [0.28, 1.0, 0.48], size: 0.22, life: 0.2, gravity: 0, glow: true, additive: true });
            }
          } else if (!md.locked) {
            md.locked = true;
            const safe = fx.clampWalkable(md.targetX, md.targetZ, en.radius || 1.1);
            md.targetX = safe.x;
            md.targetZ = safe.z;
            fx.spawnAoEVisual('boss_telegraph', md.targetX, md.targetZ, 3.8, [0.24, 0.92, 0.42], leapDur - t, {
              warnColor: [0.84, 0.22, 0.30], shape: 'ring'
            });
          }
          // Glide horizontally to locked target
          en.x = lerp(md.startX, md.targetX, pNorm);
          en.z = lerp(md.startZ, md.targetZ, pNorm);
          if (t >= leapDur) {
            setAirborne(en, 0);
            const safe = fx.clampWalkable(md.targetX, md.targetZ, en.radius || 1.1);
            en.x = safe.x;
            en.z = safe.z;
            playSfx('heavy_hit', 1.0);
            playSfx('poison', 1.0);
            fx.shake(0.82);
            fx.decal('blood', en.x, en.z, 3.6, [0.14, 0.52, 0.24], 0.72);
            fx.spawnAoEVisual('ring', en.x, en.z, 4.0, [0.26, 1.0, 0.48], 0.52);
            fx.burst(en.x, 0.7, en.z, [0.28, 1.0, 0.48], 24, 7.6, 0.65, 0.28, 8.0, 1.2);
            if (dist2D(en.x, en.z, p.x, p.z) <= 3.85) {
              fx.damagePlayer(en.dmg * 1.4, en);
            }
            // Spawn 6 branching emerald-rot fissure waves outward!
            const baseA = en.ry;
            for (let b = 0; b < 6; b++) {
              const ba = baseA + (b / 6) * Math.PI * 2;
              for (let s = 1; s <= 5; s++) {
                const dist = 2.0 + s * 1.7;
                const branchOff = s >= 4 ? (b % 2 === 0 ? 0.14 : -0.14) : 0;
                const fxX = en.x + Math.sin(ba + branchOff) * dist;
                const fxZ = en.z + Math.cos(ba + branchOff) * dist;
                const safeF = fx.clampWalkable(fxX, fxZ, 0.5);
                addBossHazard(en, {
                  kind: 'delayed_blast', aoeType: 'boss_telegraph',
                  x: safeF.x, z: safeF.z, radius: 1.45,
                  life: 0.26 + s * 0.13, dmg: en.dmg * 0.85,
                  color: [0.20, 0.86, 0.40], warnColor: [0.24, 0.92, 0.42],
                  sfx: 'poison', shake: 0.12, particles: 7,
                  decalColor: [0.12, 0.44, 0.20]
                }, fx);
              }
            }
            // Leave 3 glowing acid pools
            for (let k = 0; k < 3; k++) {
              const pa = (k / 3) * Math.PI * 2 + Math.random() * 0.6;
              const safeP = fx.clampWalkable(en.x + Math.cos(pa) * 3.1, en.z + Math.sin(pa) * 3.1, 0.6);
              addBossHazard(en, {
                kind: 'pool', aoeType: 'boss_pool',
                x: safeP.x, z: safeP.z, radius: 2.25,
                life: 4.5, tick: 0.4, tickRate: 0.65,
                dmg: en.dmg * 0.32, color: [0.22, 0.96, 0.44]
              }, fx);
            }
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 2) {
          const slamSub = t < 0.18 ? 'strike' : 'recovery';
          setBossMoveTelemetry(en, slamSub, clamp((1.40 + t) / 2.0, 0, 1), { swingDir: -1 });
          if (t >= 0.60) finishMove(en, 0.95);
        }
        return;
      }

      // 2. PLAGUE SWARM: Staggered double-wave fan of eerie homing plague skulls
      case 'plague_swarm': {
        const swarmSub = t < 0.38 ? 'windup' : (t >= 1.18 ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, swarmSub, clamp(t / 1.55, 0, 1), {
          windupDur: 0.38,
          windupElapsed: swarmSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        en.ry = lerpAngle(en.ry, angle2D(en.x, en.z, p.x, p.z), clamp(dt * 7, 0, 1));
        setAnimState(en, 'cast', 0.45);
        if (en.bossMoveStage === 0 && t >= 0.38) {
          playSfx('poison', 0.9);
          const count = 4;
          for (let k = 0; k < count; k++) {
            const off = (k - (count - 1) / 2) * 0.44;
            fx.spawnProjectile(en.x, en.z, en.ry + off, 7.2, en.dmg * 0.85, [0.24, 1.0, 0.52], 'poison', 0.44, 3.0, {
              ownerId: en.id, bossHoming: true, homingTime: 2.2, turnRate: 1.75
            });
          }
          fx.burst(en.x, 1.6, en.z, [0.28, 1.0, 0.48], 10, 4.2, 0.38, 0.22, 0, 0.8);
          en.bossMoveStage = 1;
        } else if (en.bossMoveStage === 1 && t >= 0.95) {
          playSfx('poison', 1.0);
          const count = 5;
          for (let k = 0; k < count; k++) {
            const off = (k - (count - 1) / 2) * 0.42;
            fx.spawnProjectile(en.x, en.z, en.ry + off, 8.2, en.dmg * 0.92, [0.68, 1.0, 0.26], 'poison', 0.46, 3.1, {
              ownerId: en.id, bossHoming: true, homingTime: 2.4, turnRate: 2.0
            });
          }
          en.bossMoveStage = 2;
        } else if (en.bossMoveStage === 2 && t >= 1.55) {
          finishMove(en, 0.85);
        }
        return;
      }

      // 3. CRYPT SIPHON: Summons 3 plague thralls from green ritual circles (heal siphon after 5s!)
      case 'crypt_siphon': {
        const S = getState();
        const siphonSub = t < 0.45 ? 'windup' : (t >= 1.10 ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, siphonSub, clamp(t / 1.45, 0, 1), {
          windupDur: 0.45,
          windupElapsed: siphonSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        if (en.bossMoveStage === 0) {
          const activeThralls = (S && S.enemies ? S.enemies.filter(m => m && m.isSummoned && m.hp > 0).length : 0);
          if (activeThralls >= 4) {
            // Skip duplicate summon and redirect to plague swarm pressure
            startMove(en, 'plague_swarm', p, fx);
            return;
          }
          md.spots = [];
          for (let k = 0; k < 3; k++) {
            const a = en.ry + (k / 3) * Math.PI * 2 + 0.5;
            const pos = fx.clampWalkable(en.x + Math.cos(a) * 4.2, en.z + Math.sin(a) * 4.2, 0.6);
            md.spots.push(pos);
            fx.spawnAoEVisual('boss_telegraph', pos.x, pos.z, 1.55, [0.18, 0.82, 0.44], 0.90, {
              warnColor: [0.24, 0.92, 0.42], shape: 'ring'
            });
          }
          playSfx('poison', 0.9);
          fx.toast('Morvath summons Plague Thralls — slay them before he siphons!', '#62ff96');
          setAnimState(en, 'windup', 0.5);
          en.bossMoveStage = 1;
        } else if (en.bossMoveStage === 1 && t >= 0.90) {
          playSfx('boss_roar', 0.65);
          for (let k = 0; k < md.spots.length; k++) {
            const sp = md.spots[k];
            const th = fx.spawnMinion('plague_zombie', sp.x, sp.z, S ? S.floor : 4);
            fx.spawnAoEVisual('ring', sp.x, sp.z, 2.0, [0.22, 1.0, 0.52], 0.45);
            fx.burst(sp.x, 0.8, sp.z, [0.24, 1.0, 0.50], 10, 4.2, 0.5, 0.22, 4.0, 1.1);
            if (th && th.id) {
              en.bossSiphonThralls.push({ id: th.id, wait: 5.0, ticks: 0 });
            }
          }
          en.bossMoveStage = 2;
        } else if (en.bossMoveStage === 2 && t >= 1.45) {
          finishMove(en, 0.9);
        }
        return;
      }

      // 4. [P2] BOOMERANG SCYTHES: 2 giant spectral scythes spiral to 8.2u and return while Morvath performs 3-hit combo!
      case 'boomerang_scythes': {
        const TOTAL = 3.2;
        if (en.bossMoveStage === 0) {
          const baseA = angle2D(en.x, en.z, p.x, p.z);
          md.scythes = [
            { baseA: baseA - 0.55, spinDir: 1, x: en.x, z: en.z, hitCd: 0, rot: 0 },
            { baseA: baseA + 0.55, spinDir: -1, x: en.x, z: en.z, hitCd: 0, rot: 0 }
          ];
          md.comboStep = 0;
          md.comboT = 0;
          md.comboWindup = true;
          playSfx('slash', 1.0);
          en.bossMoveStage = 1;
        }

        // Update boomerang scythes every frame!
        const sNorm = clamp(t / TOTAL, 0, 1);
        en.bossOrbiters = [];
        for (let k = 0; k < md.scythes.length; k++) {
          const sc = md.scythes[k];
          const rad = Math.sin(sNorm * Math.PI) * 8.2;
          const orbA = sc.baseA + sc.spinDir * sNorm * Math.PI * 1.45;
          sc.x = en.x + Math.sin(orbA) * rad;
          sc.z = en.z + Math.cos(orbA) * rad;
          sc.rot += dt * 15.0 * sc.spinDir;
          sc.hitCd = Math.max(0, sc.hitCd - dt);
          en.bossOrbiters.push({ x: sc.x, y: 1.25, z: sc.z, angle: sc.rot, radius: 1.45, kind: 'scythe', color: [0.32, 1.0, 0.52] });
          // Blazing whirling spectral blade visual arcs
          if (Math.random() < 0.72) {
            fx.slashArc(sc.x, 1.25, sc.z, sc.rot, 1.75, k === 0 ? [0.28, 1.0, 0.50] : [0.92, 0.34, 0.42], Math.PI * 1.35, 0.14);
          }
          if (sc.hitCd <= 0 && dist2D(sc.x, sc.z, p.x, p.z) <= 1.55) {
            sc.hitCd = 0.46;
            fx.damagePlayer(en.dmg * 0.95, en);
          }
        }

        // Simultaneous 3-hit delayed melee combo!
        md.comboT += dt;
        const windups = [0.55, 0.38, 0.62];
        const toP = angle2D(en.x, en.z, p.x, p.z);
        if (md.comboStep < 3) {
          if (md.comboWindup) {
            en.ry = lerpAngle(en.ry, toP, clamp(dt * 8, 0, 1));
            if (dist2D(en.x, en.z, p.x, p.z) > 2.6) {
              fx.moveEntity(en, Math.sin(toP) * en.speed * 0.95 * dt, Math.cos(toP) * en.speed * 0.95 * dt);
            }
            if (md.comboT <= dt * 1.2) {
              md.aim = toP;
              const isSlam = md.comboStep === 2;
              fx.spawnAoEVisual('boss_telegraph', en.x, en.z, isSlam ? 3.8 : 4.1, [0.24, 0.92, 0.42], windups[md.comboStep], {
                warnColor: [0.84, 0.22, 0.30], shape: isSlam ? 'ring' : 'cone', angle: toP, arcSpan: Math.PI * 0.9
              });
              setAnimState(en, 'windup', 0.35);
            }
            if (md.comboT >= windups[md.comboStep]) {
              const isSlam = md.comboStep === 2;
              md.comboT = 0;
              md.comboWindup = false;
              playSfx(isSlam ? 'heavy_hit' : 'slash', 0.95);
              if (isSlam) {
                fx.shake(0.6);
                fx.spawnAoEVisual('ring', en.x, en.z, 4.0, [0.28, 1.0, 0.46], 0.45);
                if (dist2D(en.x, en.z, p.x, p.z) <= 3.85) fx.damagePlayer(en.dmg * 1.35, en);
                addBossHazard(en, { kind: 'pool', aoeType: 'boss_pool', x: en.x, z: en.z, radius: 2.3, life: 4.0, tick: 0.4, tickRate: 0.65, dmg: en.dmg * 0.32, color: [0.24, 0.98, 0.46] }, fx);
              } else {
                const fwd = angle2D(en.x, en.z, p.x, p.z);
                fx.moveEntity(en, Math.sin(fwd) * 1.4, Math.cos(fwd) * 1.4);
                fx.slashArc(en.x, 1.25, en.z, fwd, 4.2, [0.32, 1.0, 0.50], Math.PI * 0.95, 0.24);
                const d = dist2D(en.x, en.z, p.x, p.z);
                if (d <= 4.2 && (Math.abs(wrapAngle(fwd - angle2D(en.x, en.z, p.x, p.z))) <= 1.2 || d <= 1.8)) {
                  fx.damagePlayer(en.dmg * (1.05 + md.comboStep * 0.08), en);
                }
              }
              setAnimState(en, 'attack', 1.0);
            }
          } else if (md.comboT >= 0.28) {
            md.comboStep++;
            md.comboT = 0;
            md.comboWindup = true;
          }
        }

        const comboHitIdx = Math.min(md.comboStep || 0, 2);
        const comboDir = comboHitIdx % 2 === 0 ? -1 : 1;
        const scytheSub = md.comboStep < 3
          ? (md.comboWindup ? 'windup' : 'strike')
          : 'recovery';
        setBossMoveTelemetry(en, scytheSub, clamp(t / TOTAL, 0, 1), {
          comboHit: comboHitIdx,
          swingDir: comboDir,
          windupDur: windups[comboHitIdx],
          windupElapsed: scytheSub === 'windup' ? md.comboT : undefined
        });

        if (t >= TOTAL) {
          finishMove(en, 0.95);
        }
        return;
      }

      // 5. [P2] PESTILENCE VORTEX: Pulls player gently inward while 4 concentric poison geyser rings erupt outward!
      case 'pestilence_vortex': {
        if (md.ringIdx === undefined) { md.ringIdx = 0; md.nextRing = 0.2; }
        const vortexSub = t < 0.45 ? 'windup' : (t >= 3.32 ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, vortexSub, clamp(t / 3.82, 0, 1), {
          windupDur: 0.45,
          windupElapsed: vortexSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        setAnimState(en, 'cast', 0.65 + 0.2 * Math.sin(t * 10));
        en.bossAuraScale = 1.9 + 0.2 * Math.sin(t * 12);

        // Gentle inward vortex pull (easily countered by dodge roll or sprinting!)
        const dP = dist2D(en.x, en.z, p.x, p.z);
        if (dP > 1.8 && dP < 12.5 && p.invulnTimer <= 0) {
          const pullA = angle2D(p.x, p.z, en.x, en.z);
          const pullSpd = 2.75 * dt;
          const W = getWorld(), S = getState();
          if (W && S && S.map) {
            const np = W.resolveMovement(S.map, p.x, p.z, Math.sin(pullA) * pullSpd, Math.cos(pullA) * pullSpd, p.radius || 0.46);
            p.x = np.x; p.z = np.z;
          }
        }
        // Swirling emerald spore spiral
        for (let k = 0; k < 2; k++) {
          const a = t * 5.0 + k * Math.PI + Math.random() * 0.4;
          const r = randRange(2.5, 8.5);
          fx.spawnParticle({
            x: en.x + Math.cos(a) * r, y: 0.45, z: en.z + Math.sin(a) * r,
            vx: -Math.cos(a) * 3.0, vy: 0.8, vz: -Math.sin(a) * 3.0,
            color: [0.24, 1.0, 0.48], size: 0.16, life: 0.36, gravity: 0, glow: true, additive: true
          });
        }

        const radii = [2.8, 5.1, 7.5, 9.9];
        if (md.ringIdx < radii.length && t >= md.nextRing) {
          const r = radii[md.ringIdx];
          const inner = md.ringIdx === 0 ? 0 : radii[md.ringIdx - 1] - 0.35;
          addBossHazard(en, {
            kind: 'delayed_blast', aoeType: 'boss_telegraph',
            x: en.x, z: en.z, radius: r, innerRadius: inner,
            life: 0.65, dmg: en.dmg * 1.15,
            color: [0.24, 0.92, 0.42], warnColor: [0.84, 0.22, 0.30],
            sfx: 'poison', shake: 0.38, particles: 20
          }, fx);
          md.ringIdx++;
          md.nextRing += 0.78;
        }
        if (md.ringIdx >= radii.length && t >= md.nextRing + 0.5) {
          en.bossAuraScale = 1.5;
          finishMove(en, 1.05);
        }
        return;
      }

      default:
        finishMove(en, 0.6);
    }
  }

  // ==========================================================================
  // AZRAEL, FIRST CINDER OF THE ABYSS MOVESET (Floor 6)
  // ==========================================================================
  function updateDreadLordMove(en, dt, p, fx) {
    const md = en.bossMoveData;
    en.bossMoveTimer += dt;
    const t = en.bossMoveTimer;

    switch (en.bossMove) {
      // 1. CINDER 4-HIT COMBO: Delayed heavy right -> fast backhand -> ground-drag charge -> overhead slam cone!
      case 'cinder_4hit_combo': {
        if (md.step === undefined) { md.step = 0; md.windup = true; md.st = 0; }
        md.st += dt;
        const comboWindupDur = md.step === 0 ? 0.55 : (md.step === 1 ? 0.28 : (md.step === 2 ? 0.42 : 0.60));
        const cinderHit = clamp(md.step, 0, 3);
        let cinderSub = 'strike';
        if (md.windup) cinderSub = 'windup';
        else if (md.step === 3 && md.st > 0.26) cinderSub = 'recovery';
        setBossMoveTelemetry(en, cinderSub, clamp(t / 3.25, 0, 1), {
          comboHit: cinderHit,
          swingDir: cinderHit % 2 === 0 ? -1 : 1,
          windupDur: comboWindupDur,
          windupElapsed: cinderSub === 'windup' ? md.st : undefined
        });
        const toP = angle2D(en.x, en.z, p.x, p.z);

        if (md.step === 0) {
          // Hit 1: Delayed heavy right swing (0.55s windup)
          if (md.windup) {
            en.ry = lerpAngle(en.ry, toP, clamp(dt * 8, 0, 1));
            if (md.st <= dt * 1.2) {
              fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 4.5, [0.92, 0.28, 0.08], 0.55, { warnColor: [1.0, 0.36, 0.08], shape: 'cone', angle: toP, arcSpan: 2.35 });
              setAnimState(en, 'windup', 0.25);
            }
            if (md.st >= 0.55) {
              md.windup = false; md.st = 0;
              en.ry = toP;
              fx.moveEntity(en, Math.sin(toP) * 1.8, Math.cos(toP) * 1.8);
              playSfx('slash', 1.0); playSfx('fire', 0.7);
              fx.slashArc(en.x, 1.4, en.z, toP, 4.7, [1.0, 0.58, 0.12], 2.45, 0.26);
              fx.shake(0.32);
              const d = dist2D(en.x, en.z, p.x, p.z);
              if (d <= 4.7 && (Math.abs(wrapAngle(angle2D(en.x, en.z, p.x, p.z) - toP)) <= 1.25 || d <= 2.0)) fx.damagePlayer(en.dmg * 1.15, en);
              setAnimState(en, 'attack', 1.0);
            }
          } else if (md.st >= 0.18) { md.step = 1; md.windup = true; md.st = 0; }
        } else if (md.step === 1) {
          // Hit 2: Fast reverse backhand (0.28s)
          if (md.windup) {
            en.ry = lerpAngle(en.ry, toP, clamp(dt * 12, 0, 1));
            if (md.st >= 0.28) {
              md.windup = false; md.st = 0;
              fx.moveEntity(en, Math.sin(toP) * 1.6, Math.cos(toP) * 1.6);
              playSfx('slash', 1.0);
              fx.slashArc(en.x, 1.35, en.z, toP, 4.8, [1.0, 0.34, 0.08], 2.75, 0.22);
              const d = dist2D(en.x, en.z, p.x, p.z);
              if (d <= 4.8 && (Math.abs(wrapAngle(angle2D(en.x, en.z, p.x, p.z) - toP)) <= 1.4 || d <= 2.0)) fx.damagePlayer(en.dmg * 1.0, en);
              setAnimState(en, 'attack', 0.95);
            }
          } else if (md.st >= 0.16) { md.step = 2; md.windup = true; md.st = 0; }
        } else if (md.step === 2) {
          // Hit 3: Fiery ground-drag charge (0.42s sparks -> 0.28s charge!)
          if (md.windup) {
            if (md.st <= dt * 1.2) {
              md.dir = toP;
              fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 7.6, [0.92, 0.26, 0.06], 0.42, { warnColor: [1.0, 0.36, 0.08], shape: 'line', angle: md.dir, length: 7.6, width: 2.0 });
              playSfx('fire', 0.75);
              setAnimState(en, 'windup', 0.4);
            }
            fx.spawnParticle({ x: en.x + randRange(-0.8, 0.8), y: 0.25, z: en.z + randRange(-0.8, 0.8), vy: 2.4, color: [1.0, 0.72, 0.20], size: 0.18, life: 0.25, gravity: 4, glow: true, additive: true });
            if (md.st >= 0.42) { md.windup = false; md.st = 0; md.didHit = false; playSfx('heavy_hit', 0.85); }
          } else {
            fx.moveEntity(en, Math.sin(md.dir) * 26.0 * dt, Math.cos(md.dir) * 26.0 * dt);
            en.ry = md.dir;
            if (Math.random() < 0.7) fx.spawnParticle({ x: en.x, y: 0.3, z: en.z, vy: 2.0, color: [1.0, 0.42, 0.08], size: 0.26, life: 0.4, gravity: 4, glow: true, additive: true });
            if (!md.didHit && dist2D(en.x, en.z, p.x, p.z) <= 2.45) {
              md.didHit = true;
              fx.damagePlayer(en.dmg * 1.15, en);
            }
            if (md.st >= 0.28) { md.step = 3; md.windup = true; md.st = 0; }
          }
        } else if (md.step === 3) {
          // Hit 4: Explosive overhead slam sending a molten shockwave cone!
          if (md.windup) {
            if (md.st <= dt * 1.2) {
              md.dir = toP;
              en.ry = toP;
              fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 7.8, [0.92, 0.22, 0.06], 0.60, { warnColor: [1.0, 0.36, 0.08], shape: 'cone', angle: md.dir, arcSpan: 1.3 });
              setAnimState(en, 'windup', 0.6);
            }
            if (md.st >= 0.60) {
              md.windup = false; md.st = 0;
              playSfx('heavy_hit', 1.0); playSfx('fire', 1.0);
              fx.shake(0.85);
              fx.decal('scorch', en.x + Math.sin(md.dir) * 2.5, en.z + Math.cos(md.dir) * 2.5, 3.6, [0.10, 0.03, 0.02], 0.72);
              fx.slashArc(en.x, 1.5, en.z, md.dir, 5.4, [1.0, 0.82, 0.26], 1.5, 0.32);
              for (let s = 1; s <= 3; s++) {
                const dist = s * 2.4;
                for (let k = -1; k <= 1; k++) {
                  const ca = md.dir + k * 0.28 * (s / 2);
                  const cx = en.x + Math.sin(ca) * dist;
                  const cz = en.z + Math.cos(ca) * dist;
                  fx.burst(cx, 0.5, cz, s === 1 ? [1.0, 0.86, 0.32] : [1.0, 0.36, 0.06], 6, 4.5, 0.48, 0.24, 6.0, 1.2);
                }
                fx.spawnAoEVisual('ring', en.x + Math.sin(md.dir) * dist, en.z + Math.cos(md.dir) * dist, 1.9 + s * 0.5, [1.0, 0.42, 0.08], 0.42);
              }
              const d = dist2D(en.x, en.z, p.x, p.z);
              const diff = Math.abs(wrapAngle(angle2D(en.x, en.z, p.x, p.z) - md.dir));
              if ((d <= 7.8 && diff <= 0.68) || d <= 2.7) {
                fx.damagePlayer(en.dmg * 1.5, en);
              }
              setAnimState(en, 'attack', 1.0);
            }
          } else if (md.st >= 0.78) {
            finishMove(en, 0.92);
          }
        }
        return;
      }

      // 2. MAGMA FAULTLINES: 3 glowing cracks fanned toward player erupting sequentially!
      case 'magma_faultlines': {
        const faultSub = t < 0.50 ? 'windup' : (t < 0.95 ? 'strike' : 'recovery');
        setBossMoveTelemetry(en, faultSub, clamp(t / 1.75, 0, 1), {
          windupDur: 0.50,
          windupElapsed: faultSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        if (en.bossMoveStage === 0) {
          md.aim = angle2D(en.x, en.z, p.x, p.z);
          en.ry = md.aim;
          setAnimState(en, 'windup', 0.5);
          if (t >= 0.50) {
            playSfx('heavy_hit', 0.95);
            playSfx('fire', 0.9);
            fx.shake(0.55);
            for (let lane = -1; lane <= 1; lane++) {
              const la = md.aim + lane * 0.48;
              for (let s = 1; s <= 5; s++) {
                const d = 1.9 + s * 1.85;
                const safe = fx.clampWalkable(en.x + Math.sin(la) * d, en.z + Math.cos(la) * d, 0.5);
                addBossHazard(en, {
                  kind: 'delayed_blast', aoeType: 'boss_telegraph',
                  x: safe.x, z: safe.z, radius: 1.55,
                  life: 0.75 + s * 0.13, dmg: en.dmg * 1.18,
                  color: [0.95, 0.34, 0.08], warnColor: [1.0, 0.36, 0.08],
                  sfx: 'fire', shake: 0.22, particles: 10,
                  decalColor: [0.12, 0.03, 0.02]
                }, fx);
              }
            }
            en.bossMoveStage = 1;
          }
        } else if (en.bossMoveStage === 1 && t >= 1.75) {
          finishMove(en, 0.88);
        }
        return;
      }

      // 3. ABYSSAL METEORS: 7 staggering flaming meteors with vivid ground target rings!
      case 'abyssal_meteors': {
        if (md.count === undefined) { md.count = 0; md.nextAt = 0.2; }
        const meteorSub = t < 0.42 ? 'windup' : (t >= 2.64 ? 'recovery' : 'channel');
        setBossMoveTelemetry(en, meteorSub, clamp(t / 3.16, 0, 1), {
          windupDur: 0.42,
          windupElapsed: meteorSub === 'windup' ? t : undefined,
          swingDir: -1
        });
        setAnimState(en, 'cast', 0.6);
        if (md.count < 7 && t >= md.nextAt) {
          md.count++;
          md.nextAt += 0.32;
          const nearPlayer = md.count <= 2 || md.count === 5;
          const mx = nearPlayer ? p.x + randRange(-1.4, 1.4) : p.x + randRange(-6.2, 6.2);
          const mz = nearPlayer ? p.z + randRange(-1.4, 1.4) : p.z + randRange(-6.2, 6.2);
          const safe = fx.clampWalkable(mx, mz, 0.7);
          playSfx('fire', 0.48);
          addBossHazard(en, {
            kind: 'delayed_blast', aoeType: 'boss_telegraph',
            x: safe.x, z: safe.z, radius: 2.75,
            life: 0.92, dmg: en.dmg * 1.25,
            color: [0.92, 0.26, 0.06], warnColor: [1.0, 0.36, 0.08],
            sfx: 'heavy_hit', shake: 0.44, particles: 18,
            decalColor: [0.10, 0.03, 0.02]
          }, fx);
          // Falling comet streak indicator
          fx.lightning(safe.x + 3.2, 16.0, safe.z - 2.2, safe.x, 0.4, safe.z, [1.0, 0.56, 0.14], 0.45, 0.20);
        }
        if (md.count >= 7 && t >= md.nextAt + 0.72) {
          finishMove(en, 0.85);
        }
        return;
      }

      // 4. [P2] RADAHN COMET DIVE: Shoots to height 18.0, locks massive sigil, crashes with TWIN expanding fire shockwave rings!
      case 'radahn_comet_dive': {
        const DIVE_WINDUP = 0.42;
        const DIVE_AIR = 1.80;
        const DIVE_CRASH = 1.15;
        const DIVE_TOTAL = DIVE_WINDUP + DIVE_AIR + DIVE_CRASH;
        if (en.bossMoveStage === 0) {
          setBossMoveTelemetry(en, 'windup', clamp(t / DIVE_TOTAL, 0, 1), {
            windupDur: DIVE_WINDUP,
            windupElapsed: t,
            swingDir: -1
          });
          if (t <= dt * 1.2) {
            playSfx('boss_roar', 1.0);
            playSfx('fire', 1.0);
            fx.shake(0.5);
            fx.burst(en.x, 1.0, en.z, [1.0, 0.58, 0.14], 22, 7.2, 0.6, 0.28, 3.0, 1.5);
            setAnimState(en, 'windup', 0.5);
          }
          if (t >= DIVE_WINDUP) {
            md.targetX = p.x;
            md.targetZ = p.z;
            md.locked = false;
            en.isInvulnerable = true;
            en.bossMoveStage = 1;
            en.bossMoveTimer = 0;
            playSfx('heavy_hit', 1.0);
          }
        } else if (en.bossMoveStage === 1) {
          // Airborne comet ascent & descent (1.8s total!)
          const airDur = DIVE_AIR;
          setBossMoveTelemetry(en, 'airborne', clamp((DIVE_WINDUP + t) / DIVE_TOTAL, 0, 1), { swingDir: -1 });
          if (t < 0.45) {
            const ascent = clamp(t / 0.45, 0, 1);
            setAirborne(en, 18.0 * (1 - Math.pow(1 - ascent, 2)));
            fx.spawnParticle({ x: en.x + randRange(-0.8, 0.8), y: en.airborneHeight, z: en.z + randRange(-0.8, 0.8), vy: -6.0, color: [1.0, 0.68, 0.18], size: 0.34, life: 0.45, gravity: 0, glow: true, additive: true });
          } else if (t < 1.15) {
            // High in embers above — track player!
            setAirborne(en, 18.0);
            md.targetX = lerp(md.targetX, p.x, clamp(dt * 6.5, 0, 1));
            md.targetZ = lerp(md.targetZ, p.z, clamp(dt * 6.5, 0, 1));
            if (Math.random() < 0.7) {
              fx.spawnParticle({ x: md.targetX + randRange(-3.2, 3.2), y: 0.22, z: md.targetZ + randRange(-3.2, 3.2), color: [1.0, 0.44, 0.08], size: 0.24, life: 0.22, gravity: 0, glow: true, additive: true });
            }
          } else {
            if (!md.locked) {
              md.locked = true;
              md.crashStartX = en.x;
              md.crashStartZ = en.z;
              const safe = fx.clampWalkable(md.targetX, md.targetZ, en.radius || 1.2);
              md.targetX = safe.x;
              md.targetZ = safe.z;
              fx.spawnAoEVisual('boss_telegraph', md.targetX, md.targetZ, 5.2, [0.92, 0.20, 0.06], airDur - t, {
                warnColor: [1.0, 0.36, 0.08], shape: 'ring'
              });
              fx.toast('Azrael plummets from the heavens — DODGE!', '#ffaa38');
              playSfx('arcane', 0.95);
            }
            const crashNorm = clamp((t - 1.15) / (airDur - 1.15), 0, 1);
            setAirborne(en, lerp(18.0, 0, crashNorm * crashNorm));
            en.x = lerp(md.crashStartX, md.targetX, crashNorm);
            en.z = lerp(md.crashStartZ, md.targetZ, crashNorm);
            fx.spawnParticle({
              x: en.x + randRange(-0.9, 0.9), y: en.airborneHeight + 0.5, z: en.z + randRange(-0.9, 0.9),
              vx: randRange(-1.5, 1.5), vy: 3.5, vz: randRange(-1.5, 1.5),
              color: Math.random() < 0.5 ? [1.0, 0.92, 0.42] : [1.0, 0.38, 0.08],
              size: 0.38, life: 0.32, gravity: 0, glow: true, additive: true
            });
          }

          if (t >= airDur) {
            // METEOR IMPACT + TWIN STAGGERED EXPANDING FIRE SHOCKWAVE RINGS!
            setAirborne(en, 0);
            setBossMoveTelemetry(en, 'strike', clamp((DIVE_WINDUP + DIVE_AIR) / DIVE_TOTAL, 0, 1), { swingDir: -1 });
            en.isInvulnerable = false;
            const safe = fx.clampWalkable(md.targetX, md.targetZ, en.radius || 1.2);
            en.x = safe.x; en.z = safe.z;
            playSfx('boss_roar', 1.0);
            playSfx('heavy_hit', 1.0);
            playSfx('fire', 1.0);
            fx.shake(1.38);
            fx.decal('scorch', en.x, en.z, 5.2, [0.10, 0.03, 0.02], 0.80);
            fx.spawnAoEVisual('ring', en.x, en.z, 5.2, [1.0, 0.88, 0.32], 0.65);
            fx.burst(en.x, 1.2, en.z, [1.0, 0.50, 0.10], 28, 10.5, 0.78, 0.34, 4.0, 1.4);
            // Direct crater hit
            if (dist2D(en.x, en.z, p.x, p.z) <= 4.7) {
              fx.damagePlayer(en.dmg * 1.55, en);
            }
            // Ring 1 (fast inner expanding fire wall)
            addBossHazard(en, {
              kind: 'expanding_ring',
              x: en.x, z: en.z, curRadius: 2.2, maxRadius: 8.6, expandSpeed: 10.5,
              thickness: 1.25, life: 0.9, dmg: en.dmg * 1.15,
              color: [1.0, 0.82, 0.28], color2: [1.0, 0.36, 0.06]
            }, fx);
            // Ring 2 (delayed outer expanding fire wall — roll right through it!)
            md.didRing2 = false;
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 2) {
          const crashSub = t < 0.22 ? 'strike' : 'recovery';
          setBossMoveTelemetry(en, crashSub, clamp((DIVE_WINDUP + DIVE_AIR + t) / DIVE_TOTAL, 0, 1), { swingDir: -1 });
          if (!md.didRing2 && t >= 0.52) {
            md.didRing2 = true;
            playSfx('fire', 1.0);
            fx.shake(0.75);
            addBossHazard(en, {
              kind: 'expanding_ring',
              x: en.x, z: en.z, curRadius: 4.0, maxRadius: 11.4, expandSpeed: 10.0,
              thickness: 1.35, life: 1.1, dmg: en.dmg * 1.28,
              color: [1.0, 0.32, 0.06], color2: [1.0, 0.88, 0.36]
            }, fx);
          }
          if (t >= 1.15) finishMove(en, 1.0);
        }
        return;
      }

      // 5. [P2] CINDER BREATH SWEEP: 110° cone of roaring white-hot dragonfire!
      case 'cinder_breath_sweep': {
        const CONE_LEN = 10.6;
        const SWEEP_ARC = (110 * Math.PI) / 180;
        const BREATH_WINDUP = 0.65;
        const BREATH_DUR = 2.2;
        const BREATH_RECOVER = 0.32;
        const BREATH_TOTAL = BREATH_WINDUP + BREATH_DUR + BREATH_RECOVER;
        if (en.bossMoveStage === 0) {
          const toP = angle2D(en.x, en.z, p.x, p.z);
          md.dirSign = Math.random() < 0.5 ? 1 : -1;
          md.startA = toP - md.dirSign * (SWEEP_ARC * 0.5);
          md.centerA = toP;
          md.hitCd = 0;
          en.ry = md.startA;
          fx.spawnAoEVisual('boss_telegraph', en.x, en.z, CONE_LEN, [0.96, 0.36, 0.08], 0.65, {
            warnColor: [1.0, 0.36, 0.08], shape: 'cone', angle: md.centerA, arcSpan: SWEEP_ARC
          });
          playSfx('fire', 0.9);
          setAnimState(en, 'windup', 0.45);
          setBossMoveTelemetry(en, 'windup', 0, {
            swingDir: md.dirSign,
            windupDur: BREATH_WINDUP,
            windupElapsed: 0
          });
          en.bossMoveStage = 1;
        } else if (en.bossMoveStage === 1) {
          setBossMoveTelemetry(en, 'windup', clamp(t / BREATH_TOTAL, 0, 1), {
            swingDir: md.dirSign,
            windupDur: BREATH_WINDUP,
            windupElapsed: t
          });
          if (t >= BREATH_WINDUP) {
            playSfx('boss_roar', 0.8);
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 2) {
          const pNorm = clamp(t / BREATH_DUR, 0, 1);
          const curA = md.startA + md.dirSign * SWEEP_ARC * pNorm;
          en.ry = curA;
          setBossMoveTelemetry(en, 'channel', clamp((BREATH_WINDUP + t) / BREATH_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          setAnimState(en, 'cast', 0.8);
          // Roaring white-hot flame jet particles!
          const mx = en.x + Math.sin(curA) * 1.4;
          const mz = en.z + Math.cos(curA) * 1.4;
          for (let k = 0; k < 4; k++) {
            const spread = curA + randRange(-0.24, 0.24);
            const spd = randRange(10.5, 16.5);
            fx.spawnParticle({
              x: mx, y: 2.0, z: mz,
              vx: Math.sin(spread) * spd, vy: randRange(-1.4, -0.4), vz: Math.cos(spread) * spd,
              color: k === 0 ? [1.0, 0.94, 0.62] : (k === 1 ? [1.0, 0.58, 0.12] : [1.0, 0.24, 0.05]),
              size: randRange(0.28, 0.48), life: randRange(0.45, 0.68), gravity: 0, glow: true, additive: true
            });
          }
          if (Math.random() < 0.25) playSfx('fire', 0.52);
          md.hitCd = Math.max(0, md.hitCd - dt);
          if (md.hitCd <= 0) {
            const d = dist2D(en.x, en.z, p.x, p.z);
            const diff = Math.abs(wrapAngle(angle2D(en.x, en.z, p.x, p.z) - curA));
            if (d <= CONE_LEN && diff <= 0.30) {
              md.hitCd = 0.42;
              fx.damagePlayer(en.dmg * 1.08, en);
            }
          }
          if (t >= BREATH_DUR) {
            en.bossMoveStage = 3;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 3) {
          setBossMoveTelemetry(en, 'recovery', clamp((BREATH_WINDUP + BREATH_DUR + t) / BREATH_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          if (t >= BREATH_RECOVER) finishMove(en, 0.9);
        }
        return;
      }

      // 6. [P2] INFERNAL CHARGE: 2 relentless flaming charges leaving burning lava wall trails!
      case 'infernal_charge': {
        if (md.chargeIdx === undefined) { md.chargeIdx = 0; md.sub = 'telegraph'; md.subT = 0; }
        md.subT += dt;
        const chargeDir = md.chargeIdx % 2 === 0 ? -1 : 1;
        if (md.sub === 'telegraph') {
          setBossMoveTelemetry(en, 'windup', clamp(t / 2.08, 0, 1), {
            swingDir: chargeDir,
            windupDur: 0.42,
            windupElapsed: md.subT
          });
          if (md.subT <= dt * 1.2) {
            md.dir = angle2D(en.x, en.z, p.x, p.z);
            en.ry = md.dir;
            md.didHit = false;
            md.trailT = 0;
            fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 10.5, [0.92, 0.24, 0.06], 0.42, {
              warnColor: [1.0, 0.36, 0.08], shape: 'line', angle: md.dir, length: 10.5, width: 2.2
            });
            playSfx('fire', 0.8);
            setAnimState(en, 'windup', 0.3);
          }
          if (md.subT >= 0.42) {
            md.sub = 'charge'; md.subT = 0;
            playSfx('heavy_hit', 0.85);
            fx.shake(0.35);
          }
        } else if (md.sub === 'charge') {
          setBossMoveTelemetry(en, md.subT < 0.20 ? 'dash' : 'strike', clamp(t / 2.08, 0, 1), {
            swingDir: chargeDir
          });
          fx.moveEntity(en, Math.sin(md.dir) * 28.0 * dt, Math.cos(md.dir) * 28.0 * dt);
          en.ry = md.dir;
          setAnimState(en, 'attack', 0.95);
          md.trailT -= dt;
          if (md.trailT <= 0) {
            md.trailT = 0.09;
            fx.slashArc(en.x, 1.35, en.z, md.dir, 3.0, [1.0, 0.46, 0.08], Math.PI * 0.95, 0.22);
            addBossHazard(en, {
              kind: 'pool', aoeType: 'boss_pool',
              x: en.x, z: en.z, radius: 1.45,
              life: 3.6, tick: 0.2, tickRate: 0.55,
              dmg: en.dmg * 0.38, color: [1.0, 0.34, 0.06]
            }, fx);
          }
          if (!md.didHit && dist2D(en.x, en.z, p.x, p.z) <= 2.4) {
            md.didHit = true;
            fx.damagePlayer(en.dmg * 1.25, en);
          }
          if (md.subT >= 0.38) {
            md.chargeIdx++;
            if (md.chargeIdx < 2) {
              md.sub = 'telegraph'; md.subT = 0;
            } else {
              md.sub = 'recover'; md.subT = 0;
            }
          }
        } else {
          setBossMoveTelemetry(en, 'recovery', clamp(t / 2.08, 0, 1), { swingDir: chargeDir });
          if (md.subT >= 0.48) {
            finishMove(en, 0.85);
          }
        }
        return;
      }

      // 7. [P3] CATACLYSM BEAMS: Simultaneous rotating twin opposing lava beams!
      case 'cataclysm_beams': {
        const BEAM_LEN = 14.0;
        const SWEEP_SPAN = (195 * Math.PI) / 180;
        const SWEEP_DUR = 3.0;
        const CATA_WINDUP = 0.75;
        const CATA_RECOVER = 0.55;
        const CATA_TOTAL = CATA_WINDUP + SWEEP_DUR + CATA_RECOVER;
        if (en.bossMoveStage === 0) {
          md.startA = angle2D(en.x, en.z, p.x, p.z) + Math.PI * 0.35;
          md.dirSign = Math.random() < 0.5 ? 1 : -1;
          md.hitCd = 0;
          en.bossBeamAngle = md.startA;
          en.bossBeam2Angle = md.startA + Math.PI;
          en.bossBeamLength = BEAM_LEN;
          en.bossBeamWidth = 1.22;
          en.bossBeamColor = [1.0, 0.38, 0.08];
          en.bossBeamActive = false;
          en.bossBeam2Active = false;
          fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 2.0, [0.92, 0.22, 0.06], 0.75, { warnColor: [1.0, 0.36, 0.08], shape: 'line', angle: md.startA, length: BEAM_LEN, width: 1.5 });
          fx.spawnAoEVisual('boss_telegraph', en.x, en.z, 2.0, [0.92, 0.22, 0.06], 0.75, { warnColor: [1.0, 0.36, 0.08], shape: 'line', angle: md.startA + Math.PI, length: BEAM_LEN, width: 1.5 });
          playSfx('arcane', 1.0);
          setAnimState(en, 'windup', 0.6);
          setBossMoveTelemetry(en, 'windup', 0, {
            swingDir: md.dirSign,
            windupDur: CATA_WINDUP,
            windupElapsed: 0
          });
          en.bossMoveStage = 1;
        } else if (en.bossMoveStage === 1) {
          setBossMoveTelemetry(en, 'windup', clamp(t / CATA_TOTAL, 0, 1), {
            swingDir: md.dirSign,
            windupDur: CATA_WINDUP,
            windupElapsed: t
          });
          if (t >= CATA_WINDUP) {
            en.bossMoveStage = 2;
            en.bossMoveTimer = 0;
            en.bossBeamActive = true;
            en.bossBeam2Active = true;
            playSfx('boss_roar', 0.9);
            playSfx('fire', 1.0);
            fx.shake(0.65);
          }
        } else if (en.bossMoveStage === 2) {
          const pNorm = clamp(t / SWEEP_DUR, 0, 1);
          const a1 = md.startA + md.dirSign * SWEEP_SPAN * pNorm;
          const a2 = a1 + Math.PI;
          en.bossBeamAngle = a1;
          en.bossBeam2Angle = a2;
          en.ry = a1;
          setBossMoveTelemetry(en, 'channel', clamp((CATA_WINDUP + t) / CATA_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          setAnimState(en, 'cast', 0.9);
          md.hitCd = Math.max(0, md.hitCd - dt);

          const beams = [a1, a2];
          for (let b = 0; b < 2; b++) {
            const a = beams[b];
            const ex = en.x + Math.sin(a) * BEAM_LEN;
            const ez = en.z + Math.cos(a) * BEAM_LEN;
            if (Math.random() < 0.45) {
              fx.lightning(en.x + Math.sin(a) * 1.1, 1.5, en.z + Math.cos(a) * 1.1, ex, 0.5, ez, [1.0, 0.70, 0.20], 0.14, 0.17);
            }
            for (let s = 1; s <= 4; s++) {
              const d = (s / 4) * BEAM_LEN;
              fx.spawnParticle({
                x: en.x + Math.sin(a) * d, y: lerp(1.5, 0.4, s / 4), z: en.z + Math.cos(a) * d,
                vx: randRange(-0.7, 0.7), vy: randRange(0.5, 2.0), vz: randRange(-0.7, 0.7),
                color: s % 2 === 0 ? [1.0, 0.90, 0.42] : [1.0, 0.28, 0.06],
                size: 0.24, life: 0.18, gravity: 0, glow: true, additive: true
              });
            }
            if (md.hitCd <= 0 && pointToSegmentDist(p.x, p.z, en.x, en.z, ex, ez) <= (en.bossBeamWidth * 0.5 + (p.radius || 0.46))) {
              md.hitCd = 0.42;
              fx.damagePlayer(en.dmg * 1.18, en);
            }
          }
          fx.shake(0.22);
          if (t >= SWEEP_DUR) {
            en.bossBeamActive = false;
            en.bossBeam2Active = false;
            en.bossBeamLength = 0;
            en.bossMoveStage = 3;
            en.bossMoveTimer = 0;
          }
        } else if (en.bossMoveStage === 3) {
          setBossMoveTelemetry(en, 'recovery', clamp((CATA_WINDUP + SWEEP_DUR + t) / CATA_TOTAL, 0, 1), {
            swingDir: md.dirSign
          });
          if (t >= CATA_RECOVER) finishMove(en, 0.78);
        }
        return;
      }

      default:
        finishMove(en, 0.6);
    }
  }

  function updateBossCameraHint(en, dt, dist) {
    const S = getState();
    if (!S || !en) return;
    let targetScale = 1.0;
    if (en.aggro && dist <= 26 && en.hp > 0) {
      if (en._bossKey === 'dread_lord') {
        // Azrael: pull camera out wider for massive volcanic arena & aerial dive visibility
        const isDramatic = !!en.bossPhaseTransition || en.bossPhase >= 3 || en.bossMove === 'radahn_comet_dive' || en.bossMove === 'cataclysm_beams';
        targetScale = isDramatic ? 1.24 : 1.18;
      } else {
        const isDramatic = !!en.bossPhaseTransition || en.bossPhase >= 2;
        targetScale = isDramatic ? 1.16 : 1.12;
      }
    }
    en.bossCameraScaleHint = targetScale;
    const prev = Number.isFinite(S.bossCameraScale) ? S.bossCameraScale : 1.0;
    S.bossCameraScale = lerp(prev, targetScale, clamp(dt * 3.0, 0, 1));
  }

  // --------------------------------------------------------------------------
  // Public API: updateBoss
  // --------------------------------------------------------------------------
  function updateBoss(en, dt, helpers) {
    if (!en || !en.isBoss || en.hp <= 0) return false;
    ensureInit(en);
    const S = getState();
    const p = S && S.player;
    if (!S || !p) return false;

    activeBossAudioSource = en;
    const fx = makeFX(helpers);
    const dist = dist2D(en.x, en.z, p.x, p.z);

    // Keep aggro, boss camera zoom hint, boss audio theme & health bar active cleanly across whole boss arena
    if (dist <= en.aggroRange) en.aggro = true;
    if (en.aggro && dist <= 26) {
      S.bossActive = en;
      const A = getAudio();
      if (A && typeof A.setBossTheme === 'function') {
        A.setBossTheme(en._bossKey || en.typeId);
      }
    }
    updateBossCameraHint(en, dt, dist);

    // Decay status timers cleanly (bosses don't get permastunned by trash-mob CC)
    if (en.hitFlash > 0) en.hitFlash -= dt;
    if (en.chillTimer > 0) en.chillTimer = Math.max(0, en.chillTimer - dt);
    if (en.rootTimer > 0) en.rootTimer = Math.max(0, en.rootTimer - dt);
    if (en.stunTimer > 0) en.stunTimer = Math.max(0, en.stunTimer - dt * 2.5);
    if (en.freezeTimer > 0) en.freezeTimer = Math.max(0, en.freezeTimer - dt * 2.5);

    // Persistent floor hazards, homing skulls / helix orbs, plague siphon & phase aura always tick!
    updateHazards(en, dt, fx);
    updateBossProjectiles(en, dt, fx);
    updatePlagueSiphon(en, dt, fx);
    updatePhaseAuraParticles(en, dt, fx);

    if (!en.aggro) return true;

    // Check phase transition in case external damage/DoT pushed boss past threshold
    if (!en.bossPhaseTransition) {
      checkPhaseThresholds(en, fx);
    }

    // Active Phase Transition sequence (brief invulnerability + shockwave + transformation!)
    if (en.bossPhaseTransition) {
      updatePhaseTransition(en, dt, fx);
      return true;
    }

    // Passive Phase 3 Azrael Cinder Cataclysm meteor rain!
    if (en._bossKey === 'dread_lord' && en.bossPhase >= 3 && en.staggerTimer <= 0) {
      en.bossMeteorPassiveCd -= dt;
      if (en.bossMeteorPassiveCd <= 0) {
        en.bossMeteorPassiveCd = randRange(2.1, 2.9);
        const safe = fx.clampWalkable(p.x + randRange(-2.6, 2.6), p.z + randRange(-2.6, 2.6), 0.7);
        addBossHazard(en, {
          kind: 'delayed_blast', aoeType: 'boss_telegraph',
          x: safe.x, z: safe.z, radius: 2.35,
          life: 0.95, dmg: en.dmg * 0.95,
          color: [0.92, 0.26, 0.06], warnColor: [1.0, 0.36, 0.08],
          sfx: 'fire', shake: 0.28, particles: 12,
          decalColor: [0.10, 0.03, 0.02]
        }, fx);
        fx.lightning(safe.x + 2.6, 16.0, safe.z - 1.8, safe.x, 0.3, safe.z, [1.0, 0.56, 0.14], 0.38, 0.16);
      }
    }

    // Invuln timer decay
    if (en.invulnTimer > 0) {
      en.invulnTimer = Math.max(0, en.invulnTimer - dt);
      en.isInvulnerable = en.invulnTimer > 0;
    }

    // POISE BROKEN / STAGGERED kneel (2.2s punish window taking 1.6x damage!)
    if (en.staggerTimer > 0) {
      en.staggerTimer = Math.max(0, en.staggerTimer - dt);
      en.staggerProgress = en.staggerTimer > 0
        ? clamp(1 - en.staggerTimer / STAGGER_DURATION, 0, 1)
        : 0;
      setAnimState(en, 'stagger', 0);
      if (en.staggerTimer <= 0) {
        en.staggerProgress = 0;
        en.poise = en.maxPoise;
        en.bossRecoverTimer = 0.4;
        setAnimState(en, 'idle', 0);
        fx.spawnAoEVisual('ring', en.x, en.z, 3.0, en.bossGlowColor, 0.35);
      }
      return true;
    } else if (en.staggerProgress !== 0) {
      en.staggerProgress = 0;
    }

    // Poise slow regeneration after 4.0s without taking direct hits
    if (en.poiseRegenDelay > 0) {
      en.poiseRegenDelay -= dt;
    } else if (en.poise < en.maxPoise) {
      en.poise = Math.min(en.maxPoise, en.poise + en.poiseRegenRate * dt);
    }

    // Slight chill slowdown on boss cadence (keeps player frost builds rewarding!)
    const effDt = en.chillTimer > 0 ? dt * 0.84 : dt;

    // Tick move cooldowns
    const cdKeys = Object.keys(en.bossCooldowns);
    for (let i = 0; i < cdKeys.length; i++) {
      const k = cdKeys[i];
      if (en.bossCooldowns[k] > 0) en.bossCooldowns[k] = Math.max(0, en.bossCooldowns[k] - effDt);
    }

    // Execute active signature move!
    if (en.bossMove) {
      if (en._bossKey === 'archbishop') updateArchbishopMove(en, effDt, p, fx);
      else if (en._bossKey === 'plague_warden') updatePlagueWardenMove(en, effDt, p, fx);
      else updateDreadLordMove(en, effDt, p, fx);
      return true;
    }

    // Between moves: menacing stalk / basic melee cleave check / choose next signature move
    en.bossRecoverTimer = Math.max(0, en.bossRecoverTimer - effDt);
    const ang = angle2D(en.x, en.z, p.x, p.z);
    en.ry = lerpAngle(en.ry, ang, clamp(effDt * 7.5, 0, 1));

    const targetHover = (en._bossKey === 'archbishop' && en.bossPhase >= 2) ? 0.85 : 0;
    if (Math.abs((en.airborneHeight || 0) - targetHover) > 0.02) {
      setAirborne(en, lerp(en.airborneHeight || 0, targetHover, clamp(effDt * 5, 0, 1)));
    }

    if (en.bossRecoverTimer <= 0 && dist <= 16.5) {
      const nextMove = chooseNextMove(en, dist);
      if (nextMove) {
        startMove(en, nextMove, p, fx);
        return true;
      }
    }

    // Basic melee approach / punishing swing if player hugs ankles during recovery
    if (dist > 2.95) {
      const step = en.speed * effDt;
      fx.moveEntity(en, Math.sin(ang) * step, Math.cos(ang) * step);
      setAnimState(en, 'run');
      en.anim.runCycle = (en.anim.runCycle || 0) + effDt * en.speed * 1.4;
    } else {
      setAnimState(en, 'idle');
    }

    en.attackCd = (en.attackCd || 0) - effDt;
    if (en.attackCd <= 0 && dist <= 3.6 && en.bossRecoverTimer <= 0.35) {
      en.attackCd = en.maxAttackCd;
      playSfx('slash', 0.85);
      setAnimState(en, 'attack', 1.0);
      fx.slashArc(en.x, 1.25, en.z, en.ry, 3.8, en.bossGlowColor, Math.PI * 0.88, 0.24);
      fx.damagePlayer(en.dmg * 0.92, en);
    }
    if (en.anim.swing > 0) en.anim.swing = Math.max(0, en.anim.swing - effDt * 4.0);
    if (en.anim.swingProgress > 0) en.anim.swingProgress = Math.max(0, en.anim.swingProgress - effDt * 4.0);
    if (en.attackAnim > 0) en.attackAnim = Math.max(0, en.attackAnim - effDt);

    return true;
  }

  // --------------------------------------------------------------------------
  // Export SOA.BossAI
  // --------------------------------------------------------------------------
  SOA.BossAI = {
    BOSS_CONFIG,
    initBoss,
    onBossDamaged,
    updateBoss,
    getDamageMultiplier,
    getBossInfo
  };
})(window);
