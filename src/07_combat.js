// ============================================================================
// SANCTUM OF ASH - Real-Time ARPG Combat, AI, Bosses, Loot & Game Controller
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const M = SOA.Math;
  const W = SOA.World;
  const S = SOA.State;

  const SAVE_KEY = 'sanctum_of_ash_save_v1';
  const SETTINGS_KEY = 'sanctum_of_ash_settings_v1';
  const MAX_INVENTORY = 28;
  const MAX_STASH = 28;
  const MAX_PARTICLES = 480;
  const MAX_DECALS = 110;
  const MAX_FLOATING = 75;
  const INPUT_BUFFER_MS = 180;
  const INV_SQRT2 = 0.7071067811865475;

  // Per-skill animation arc lengths (seconds): heavy skills get expressive arcs,
  // primary attacks stay snappy so combat rhythm remains responsive.
  const SKILL_ANIM_DURATIONS = {
    w_cleave: 0.28,
    w_whirlwind: 0.36,
    w_leap: 0.44,
    w_warcry: 0.52,
    w_seismic: 0.48,
    w_avatar: 0.56,
    a_shot: 0.25,
    a_volley: 0.36,
    a_vault: 0.34,
    a_rail: 0.50,
    a_trap: 0.34,
    a_rain: 0.56,
    m_bolt: 0.27,
    m_lightning: 0.38,
    m_blink: 0.30,
    m_frostnova: 0.44,
    m_meteor: 0.56,
    m_tempest: 0.50
  };

  let nextId = 1;
  function uid(p) { return p + '_' + (nextId++); }

  let rafId = null;
  let lastFrameTime = 0;
  let saveTimer = 0;
  let auraTickTimer = 0;
  let conduitTickTimer = 0;
  let hitstopTimer = 0;
  let hitstopCooldown = 0;
  let inputBuffer = null; // { kind: 'skill'|'dodge', skillIndex, x, z, expiresAt }
  let floorCache = Object.create(null);

  // --------------------------------------------------------------------------
  // Bulletproof Inventory / Stock / Loot Index Resolver
  // Accepts: item id string, numeric index, numeric string, or item object
  // --------------------------------------------------------------------------
  function resolveInvIndex(list, idOrIdx) {
    if (!Array.isArray(list) || list.length === 0 || idOrIdx === null || idOrIdx === undefined) return -1;
    if (typeof idOrIdx === 'object') {
      if (idOrIdx.id !== undefined && idOrIdx.id !== null) {
        const byObjId = list.findIndex(i => i && i.id === idOrIdx.id);
        if (byObjId !== -1) return byObjId;
      }
      const byRef = list.indexOf(idOrIdx);
      return byRef !== -1 ? byRef : -1;
    }
    if (typeof idOrIdx === 'string') {
      const byId = list.findIndex(i => i && i.id === idOrIdx);
      if (byId !== -1) return byId;
      const trimmed = idOrIdx.trim();
      if (/^\d+$/.test(trimmed)) {
        const n = parseInt(trimmed, 10);
        if (n >= 0 && n < list.length && list[n]) return n;
      }
      return -1;
    }
    if (typeof idOrIdx === 'number' && Number.isFinite(idOrIdx)) {
      const byId = list.findIndex(i => i && i.id === idOrIdx);
      if (byId !== -1) return byId;
      const n = Math.floor(idOrIdx);
      if (n >= 0 && n < list.length && list[n]) return n;
    }
    return -1;
  }

  // --------------------------------------------------------------------------
  // Audio Helpers with Safe Fallback
  // --------------------------------------------------------------------------
  function playSfxSafe(sfxName, fallbackName, opts) {
    if (!SOA.Audio || typeof SOA.Audio.play !== 'function') return;
    if (typeof SOA.Audio.has === 'function') {
      if (SOA.Audio.has(sfxName)) {
        SOA.Audio.play(sfxName, opts);
      } else if (fallbackName) {
        SOA.Audio.play(fallbackName, opts);
      }
      return;
    }
    const res = SOA.Audio.play(sfxName, opts);
    if (res === false && fallbackName) {
      SOA.Audio.play(fallbackName, opts);
    } else if (res === undefined && fallbackName) {
      if (!(SOA.Audio.SFX && SOA.Audio.SFX[sfxName]) && !(SOA.Audio.sounds && SOA.Audio.sounds[sfxName])) {
        SOA.Audio.play(fallbackName, opts);
      }
    }
  }

  function playEquipSfx(slot) {
    const sfx = (slot === 'gloves' || slot === 'boots') ? 'equip_leather'
              : (slot === 'ring' || slot === 'amulet') ? 'equip_jewel'
              : 'equip_metal';
    playSfxSafe(sfx, 'ui_click');
  }

  // --------------------------------------------------------------------------
  // Settings & Control Mode Management (Persisted to localStorage)
  // --------------------------------------------------------------------------
  const VALID_CONTROL_MODES = ['hybrid', 'wasd', 'classic'];
  const VALID_GRAPHICS_QUALITIES = ['low', 'medium', 'high'];
  let recentFloatingPopups = [];
  let activeBossThemeId = null;

  function nowMs() {
    return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
      ? performance.now()
      : Date.now();
  }

  function syncBossAudioTheme(boss) {
    const nextId = (boss && boss.hp > 0 && !boss.dead && !boss.dying) ? (boss.typeId || boss._bossKey || boss.id) : null;
    if (nextId !== activeBossThemeId) {
      activeBossThemeId = nextId;
      if (SOA.Audio && typeof SOA.Audio.setBossTheme === 'function') SOA.Audio.setBossTheme(nextId);
    }
  }
  const CONTROL_MODE_LABELS = {
    hybrid: 'Hybrid (WASD + Mouse)',
    wasd: 'WASD Twin-Stick',
    classic: 'Classic (Click-to-Move)'
  };

  function getControlMode() {
    const m = S.settings && S.settings.controlMode;
    return VALID_CONTROL_MODES.includes(m) ? m : 'hybrid';
  }

  function getSkillKeyLabel(idx) {
    const mode = getControlMode();
    if (mode === 'classic') {
      return ['LMB', 'RMB', 'Q', 'W', 'E', 'R'][idx] || '';
    }
    return ['LMB', 'RMB', 'Q', 'E', 'R', 'C'][idx] || '';
  }

  function syncSkillKeyLabels() {
    if (!SOA.CLASSES) return;
    for (const cid of Object.keys(SOA.CLASSES)) {
      const cls = SOA.CLASSES[cid];
      if (!cls || !Array.isArray(cls.skills)) continue;
      for (let i = 0; i < cls.skills.length; i++) {
        cls.skills[i].key = getSkillKeyLabel(i);
      }
    }
  }

  function saveSettings() {
    try {
      if (S.settings) {
        global.localStorage.setItem(SETTINGS_KEY, JSON.stringify(S.settings));
      }
    } catch (e) {}
  }

  function applyAudioSettings() {
    if (!S.settings || !SOA.Audio) return;
    if (typeof SOA.Audio.setMasterVolume === 'function' && typeof S.settings.masterVolume === 'number') {
      SOA.Audio.setMasterVolume(S.settings.masterVolume);
    }
    if (typeof SOA.Audio.setMusicVolume === 'function' && typeof S.settings.musicVolume === 'number') {
      SOA.Audio.setMusicVolume(S.settings.musicVolume);
    }
  }

  function applyGraphicsQualitySetting() {
    if (SOA.Renderer && typeof SOA.Renderer.applyGraphicsQuality === 'function') SOA.Renderer.applyGraphicsQuality(S.settings.graphicsQuality);
  }

  function loadSettings() {
    S.settings = S.settings || {
      controlMode: 'hybrid',
      autoPickupGold: true,
      smartCast: true,
      foliageDensity: 'high',
      graphicsQuality: 'high',
      showControlHints: true,
      masterVolume: 0.78,
      musicVolume: 0.55
    };
    if (!S.settings.graphicsQuality) S.settings.graphicsQuality = 'high';
    try {
      const raw = global.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.assign(S.settings, parsed);
          if (!VALID_CONTROL_MODES.includes(S.settings.controlMode)) {
            S.settings.controlMode = 'hybrid';
          }
        }
      }
    } catch (e) {}
    if (!VALID_GRAPHICS_QUALITIES.includes(S.settings.graphicsQuality)) {
      // Fall back to legacy foliageDensity if it is a valid quality, else 'high'
      S.settings.graphicsQuality = VALID_GRAPHICS_QUALITIES.includes(S.settings.foliageDensity) ? S.settings.foliageDensity : 'high';
    }
    S.settings.foliageDensity = S.settings.graphicsQuality;
    syncSkillKeyLabels();
    applyAudioSettings();
    applyGraphicsQualitySetting();
  }

  function setGraphicsQuality(q) {
    const norm = typeof q === 'string' ? q.toLowerCase().trim() : '';
    if (!VALID_GRAPHICS_QUALITIES.includes(norm)) return false;
    S.settings = S.settings || {};
    S.settings.graphicsQuality = norm;
    S.settings.foliageDensity = norm;
    applyGraphicsQualitySetting();
    saveSettings();
    if (SOA.Audio && typeof SOA.Audio.play === 'function') SOA.Audio.play('ui_click');
    if (SOA.Events) {
      SOA.Events.emit('graphics_quality_changed', { quality: norm, value: norm, settings: S.settings });
      SOA.Events.emit('settings_changed', { key: 'graphicsQuality', value: norm, settings: S.settings });
      SOA.Events.emit('ui_refresh');
    }
    return true;
  }

  function setControlMode(mode) {
    if (!VALID_CONTROL_MODES.includes(mode)) return false;
    S.settings.controlMode = mode;
    syncSkillKeyLabels();
    if (S.player) {
      S.player.moveTarget = null;
      S.player.attackTarget = null;
      S.player.interactTarget = null;
    }
    inputBuffer = null;
    saveSettings();
    SOA.Audio.play('ui_click');
    SOA.Events.emit('control_mode_changed', mode);
    SOA.Events.emit('settings_changed', { key: 'controlMode', value: mode, settings: S.settings });
    SOA.Events.emit('ui_refresh');
    if (S.mode === 'playing') {
      toast(`Controls: ${CONTROL_MODE_LABELS[mode]}`, '#f2d99b');
    }
    return true;
  }

  function setSetting(key, value) {
    if (!key) return false;
    if (key === 'controlMode') return setControlMode(value);
    if (key === 'graphicsQuality') return setGraphicsQuality(value);
    S.settings = S.settings || {};
    S.settings[key] = value;
    applyAudioSettings();
    saveSettings();
    SOA.Events.emit('settings_changed', { key, value, settings: S.settings });
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function shortestAngleDiff(from, to) {
    let d = to - from;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function ensurePlayerAnimFields(p) {
    if (!p) return;
    if (!p.anim) p.anim = { state: 'idle', timer: 0, swingProgress: 0, comboStep: 0, hitFlash: 0, runCycle: 0 };
    if (p.moveSpeedNorm === undefined) p.moveSpeedNorm = 0;
    if (p.walkPhase === undefined) p.walkPhase = p.anim.runCycle || 0;
    if (p.animState === undefined) p.animState = p.anim.state || 'idle';
    if (p.attackCombo === undefined) p.attackCombo = p.anim.comboStep || 0;
    if (p.attackTimer === undefined) p.attackTimer = 0;
    if (p.attackDuration === undefined) p.attackDuration = 0.28;
    if (p.attackPhase === undefined) p.attackPhase = 0;
    if (p.aimAngle === undefined) p.aimAngle = p.ry || 0;
    if (p.torsoTwist === undefined) p.torsoTwist = 0;
    if (p.hitFlinch === undefined) p.hitFlinch = 0;
    if (p.dodgeDuration === undefined) p.dodgeDuration = 0.24;
    if (p.dodgeRollProgress === undefined) p.dodgeRollProgress = 0;
    if (p.comboResetTimer === undefined) p.comboResetTimer = 0;
    if (p.moving === undefined) p.moving = false;
    if (p._lastStepIndex === undefined) p._lastStepIndex = 0;
    if (p.y === undefined) p.y = 0;
    // Exact skill choreography state
    if (p.activeSkillId === undefined) p.activeSkillId = null;
    if (p.skillAnimTimer === undefined) p.skillAnimTimer = 0;
    if (p.skillAnimDuration === undefined) p.skillAnimDuration = 0.30;
    // Parabolic airborne skill state (w_leap / a_vault)
    if (p.airborneTimer === undefined) p.airborneTimer = 0;
    if (p.airborneDuration === undefined) p.airborneDuration = 0;
    if (p.airborneY === undefined) p.airborneY = 0;
    if (p.airborneSkill === undefined) p.airborneSkill = null;
    if (p.airborneStartX === undefined) p.airborneStartX = p.x || 0;
    if (p.airborneStartZ === undefined) p.airborneStartZ = p.z || 0;
    if (p.airborneEndX === undefined) p.airborneEndX = p.x || 0;
    if (p.airborneEndZ === undefined) p.airborneEndZ = p.z || 0;
    if (p.airbornePayload === undefined) p.airbornePayload = null;
    // Locomotion animation telemetry
    if (p.strideDist === undefined) p.strideDist = 0;
    if (p.turnRate === undefined) p.turnRate = 0;
    if (p.prevRy === undefined) p.prevRy = p.ry || 0;
    // Directional hit recoil state
    if (p.hitDirX === undefined) p.hitDirX = 0;
    if (p.hitDirZ === undefined) p.hitDirZ = 0;
    if (p.hitImpulse === undefined) p.hitImpulse = 0;
    if (p.hitstopTimer === undefined) p.hitstopTimer = 0;
  }

  // --------------------------------------------------------------------------
  // 15 Enemy Archetypes + 3 Multi-Phase Biome Bosses
  // --------------------------------------------------------------------------
  const ENEMY_DEFS = {
    // Sunken Cathedral (Floors 1-2)
    skeleton_warrior: { name: 'Skeleton Warrior', meshType: 'skeleton', scale: 1.0, hp: 52, dmg: 9, armor: 4, speed: 3.7, range: 1.65, cd: 1.35, xp: 24, gold: 12, color: [0.45, 0.41, 0.35], accent: [0.35, 0.32, 0.28], ai: 'melee', weapon: 'sword' },
    fallen_cultist:   { name: 'Fallen Cultist',   meshType: 'cultist',  scale: 1.0, hp: 44, dmg: 11, armor: 2, speed: 3.4, range: 9.0, cd: 2.1, xp: 28, gold: 14, color: [0.22, 0.03, 0.04], accent: [1.0, 0.44, 0.12], ai: 'ranged', projColor: [1.0, 0.42, 0.16], projEl: 'fire' },
    ghoul:            { name: 'Risen Ghoul',      meshType: 'ghoul',    scale: 0.96, hp: 62, dmg: 12, armor: 3, speed: 4.5, range: 1.55, cd: 1.15, xp: 30, gold: 15, color: [0.36, 0.44, 0.34], accent: [0.58, 0.18, 0.18], ai: 'melee' },
    bone_archer:      { name: 'Bone Archer',      meshType: 'skeleton', scale: 0.95, hp: 42, dmg: 10, armor: 2, speed: 3.6, range: 10.5, cd: 1.9, xp: 28, gold: 14, color: [0.42, 0.38, 0.33], accent: [0.24, 0.22, 0.20], ai: 'ranged', weapon: 'bow', projColor: [0.88, 0.86, 0.74], projEl: null },
    dark_knight:      { name: 'Cathedral Knight', meshType: 'knight',   scale: 1.18, hp: 108, dmg: 17, armor: 10, speed: 3.3, range: 2.0, cd: 1.6, xp: 52, gold: 28, color: [0.24, 0.26, 0.32], accent: [0.82, 0.24, 0.18], ai: 'charger', weapon: 'greatsword' },

    // Blighted Catacombs (Floors 3-4)
    plague_zombie:    { name: 'Plague Zombie',    meshType: 'ghoul',    scale: 1.05, hp: 118, dmg: 19, armor: 6, speed: 3.2, range: 1.7, cd: 1.45, xp: 56, gold: 26, color: [0.34, 0.52, 0.32], accent: [0.28, 0.92, 0.48], ai: 'melee', projEl: 'poison' },
    crypt_spider:     { name: 'Crypt Spider',     meshType: 'spider',   scale: 1.05, hp: 96, dmg: 18, armor: 5, speed: 5.1, range: 6.5, cd: 1.8, xp: 58, gold: 28, color: [0.20, 0.26, 0.22], accent: [0.30, 0.96, 0.48], ai: 'skirmish', projColor: [0.26, 0.96, 0.46], projEl: 'poison' },
    necromancer:      { name: 'Blight Acolyte',   meshType: 'cultist',  scale: 1.05, hp: 94, dmg: 22, armor: 4, speed: 3.3, range: 9.5, cd: 2.4, xp: 68, gold: 34, color: [0.18, 0.32, 0.26], accent: [0.22, 0.98, 0.62], ai: 'ranged', projColor: [0.22, 0.98, 0.60], projEl: 'poison' },
    tomb_golem:       { name: 'Tomb Golem',       meshType: 'golem',    scale: 1.32, hp: 205, dmg: 28, armor: 16, speed: 2.7, range: 2.3, cd: 2.0, xp: 92, gold: 48, color: [0.36, 0.40, 0.36], accent: [0.28, 0.88, 0.58], ai: 'slam' },
    wraith:           { name: 'Crypt Wraith',     meshType: 'wraith',   scale: 1.08, hp: 108, dmg: 24, armor: 6, speed: 4.7, range: 7.5, cd: 1.75, xp: 76, gold: 38, color: [0.22, 0.52, 0.52], accent: [0.46, 0.96, 0.86], ai: 'ranged', projColor: [0.42, 0.95, 0.86], projEl: 'frost' },

    // Molten Sanctum (Floors 5-6)
    brimstone_imp:    { name: 'Brimstone Imp',    meshType: 'imp',      scale: 0.92, hp: 138, dmg: 26, armor: 7, speed: 4.9, range: 8.5, cd: 1.65, xp: 96, gold: 46, color: [0.72, 0.20, 0.12], accent: [1.0, 0.58, 0.14], ai: 'ranged', projColor: [1.0, 0.44, 0.10], projEl: 'fire' },
    hellhound:        { name: 'Cinder Hound',     meshType: 'hound',    scale: 1.08, hp: 162, dmg: 30, armor: 9, speed: 5.5, range: 1.9, cd: 1.05, xp: 104, gold: 52, color: [0.34, 0.14, 0.10], accent: [1.0, 0.42, 0.08], ai: 'charger' },
    obsidian_juggernaut: { name: 'Obsidian Juggernaut', meshType: 'golem', scale: 1.42, hp: 330, dmg: 40, armor: 24, speed: 2.8, range: 2.5, cd: 2.0, xp: 148, gold: 78, color: [0.16, 0.14, 0.16], accent: [1.0, 0.36, 0.08], ai: 'slam' },
    chaos_warlock:    { name: 'Chaos Warlock',    meshType: 'cultist',  scale: 1.12, hp: 165, dmg: 36, armor: 10, speed: 3.4, range: 10.0, cd: 2.1, xp: 128, gold: 66, color: [0.36, 0.10, 0.18], accent: [1.0, 0.32, 0.18], ai: 'ranged', projColor: [1.0, 0.30, 0.16], projEl: 'fire' },
    blood_knight:     { name: 'Dread Knight',     meshType: 'demon',    scale: 1.24, hp: 255, dmg: 38, armor: 18, speed: 3.8, range: 2.15, cd: 1.35, xp: 142, gold: 72, color: [0.46, 0.10, 0.12], accent: [1.0, 0.50, 0.12], ai: 'melee', weapon: 'greatsword' },

    // 3 Multi-Phase Biome Bosses
    archbishop: {
      name: 'Archbishop Malakor', title: 'Heretic of the Sunken Nave',
      meshType: 'boss_archbishop', scale: 1.72, hp: 920, dmg: 24, armor: 14, speed: 3.2, range: 9.0, cd: 1.9,
      xp: 480, gold: 320, color: [0.42, 0.10, 0.14], accent: [1.0, 0.54, 0.18],
      isBoss: true, ai: 'boss', projColor: [1.0, 0.36, 0.14], projEl: 'fire'
    },
    plague_warden: {
      name: 'Morvath the Plague Warden', title: 'Keeper of the Blighted Ossuary',
      meshType: 'boss_warden', scale: 1.85, hp: 1750, dmg: 36, armor: 20, speed: 3.0, range: 8.5, cd: 1.75,
      xp: 980, gold: 680, color: [0.16, 0.38, 0.24], accent: [0.22, 0.98, 0.58],
      isBoss: true, ai: 'boss', projColor: [0.24, 0.98, 0.52], projEl: 'poison'
    },
    dread_lord: {
      name: 'Azrael, Lord of Ash', title: 'Sovereign of the Molten Sanctum',
      meshType: 'boss_dreadlord', scale: 2.05, hp: 3100, dmg: 52, armor: 26, speed: 3.5, range: 9.5, cd: 1.55,
      xp: 2200, gold: 1500, color: [0.26, 0.08, 0.08], accent: [1.0, 0.36, 0.06],
      isBoss: true, ai: 'boss', projColor: [1.0, 0.34, 0.06], projEl: 'fire'
    }
  };

  const BIOME_POOLS = {
    cathedral: ['skeleton_warrior', 'fallen_cultist', 'ghoul', 'bone_archer', 'dark_knight'],
    catacombs: ['plague_zombie', 'crypt_spider', 'necromancer', 'tomb_golem', 'wraith'],
    molten:    ['brimstone_imp', 'hellhound', 'obsidian_juggernaut', 'chaos_warlock', 'blood_knight']
  };

  const ELITE_AFFIXES = [
    { id: 'vampiric',  name: 'Vampiric',  color: [0.92, 0.16, 0.24] },
    { id: 'molten',    name: 'Molten',    color: [1.0, 0.42, 0.08] },
    { id: 'lightning', name: 'Stormbound',color: [0.46, 0.78, 1.0] },
    { id: 'swift',     name: 'Swift',     color: [0.36, 0.96, 0.68] },
    { id: 'arcane',    name: 'Arcane',    color: [0.76, 0.38, 1.0] },
    { id: 'armored',   name: 'Ironclad',  color: [0.88, 0.80, 0.42] }
  ];

  // --------------------------------------------------------------------------
  // VFX & Floating Text Helpers
  // --------------------------------------------------------------------------
  function addParticle(opts) {
    if (S.particles.length >= MAX_PARTICLES) S.particles.shift();
    S.particles.push({
      x: opts.x || 0,
      y: opts.y !== undefined ? opts.y : 0.8,
      z: opts.z || 0,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      vz: opts.vz || 0,
      size: opts.size || 0.22,
      color: opts.color || [1.0, 0.6, 0.2],
      alpha: opts.alpha !== undefined ? opts.alpha : 1.0,
      life: opts.life || 0.5,
      maxLife: opts.life || 0.5,
      gravity: opts.gravity !== undefined ? opts.gravity : 0,
      glow: opts.glow !== false,
      additive: opts.additive !== undefined ? opts.additive : (opts.glow !== false)
    });
  }

  function burstParticles(x, y, z, color, count, speed, life, size, gravity) {
    const n = Math.min(count || 10, 34);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.85) * (speed || 4.0);
      addParticle({
        x: x + M.randRange(-0.15, 0.15),
        y: y + M.randRange(-0.1, 0.2),
        z: z + M.randRange(-0.15, 0.15),
        vx: Math.cos(ang) * sp,
        vy: M.randRange(1.2, 4.2) * (gravity === 0 ? 0.5 : 1),
        vz: Math.sin(ang) * sp,
        size: (size || 0.22) * M.randRange(0.7, 1.35),
        color,
        life: (life || 0.45) * M.randRange(0.7, 1.3),
        gravity: gravity !== undefined ? gravity : 9.0
      });
    }
  }

  function addLightning(x1, y1, z1, x2, y2, z2, color, life, width) {
    S.lightningBolts.push({
      x1, y1, z1, x2, y2, z2,
      color: color || [0.55, 0.82, 1.0],
      life: life || 0.22,
      maxLife: life || 0.22,
      width: width || 0.18,
      seed: Math.random() * 1000
    });
  }

  // Dramatic Ref #1 Forked Sky-to-Ground Lightning Strike with 2 crisp mid-air branches & electric sparks
  function spawnForkedSkyLightning(tx, tz, color) {
    const col = color || [0.72, 0.90, 1.0];
    // Keep at most 1 main sky strike active at a time so bolts never stack into giant ribbons
    S.lightningBolts = S.lightningBolts.filter(b => b.y1 < 12.0);
    const topX = tx + M.randRange(-1.4, 1.4);
    const topZ = tz + M.randRange(-1.4, 1.4);
    // Primary vertical jagged filament bolt (y=18 -> 0.2, razor-thin width 0.14)
    addLightning(topX, 18.0, topZ, tx, 0.2, tz, col, 0.55, 0.14);
    // 2 thinner forked branches peeling off mid-air (y = 10.5..5.0 -> outward ±2.5m)
    for (let b = 0; b < 2; b++) {
      const yStart = M.randRange(5.0, 10.5);
      const t = (18.0 - yStart) / 17.8;
      const sx = M.lerp(topX, tx, t);
      const sz = M.lerp(topZ, tz, t);
      const ang = (b / 2) * Math.PI * 2 + M.randRange(-0.6, 0.6);
      const reach = M.randRange(1.6, 2.5);
      addLightning(sx, yStart, sz, sx + Math.cos(ang) * reach, Math.max(0.25, yStart - M.randRange(3.2, 5.4)), sz + Math.sin(ang) * reach, [0.58, 0.84, 1.0], 0.44, 0.08);
    }
    // Electric impact burst (sleek crisp cyan-white sparks + ground flash ring)
    burstParticles(tx, 0.55, tz, [0.76, 0.94, 1.0], 24, 6.4, 0.50, 0.11, 9.5);
    spawnAoE('ring', tx, tz, 2.4, [0.60, 0.86, 1.0], 0.36);
  }

  function addSlashArc(x, y, z, angle, radius, color, arcSpan, life) {
    S.slashArcs.push({
      x, y: y !== undefined ? y : 1.05, z,
      angle,
      radius: radius || 2.5,
      color: color || [1.0, 0.84, 0.48],
      arcSpan: arcSpan || Math.PI * 0.85,
      life: life || 0.20,
      maxLife: life || 0.20
    });
  }

  function addDecal(type, x, z, radius, color, alpha) {
    if (S.decals.length >= MAX_DECALS) S.decals.shift();
    const d = {
      type: type || 'blood',
      x, z,
      radius: radius || 1.1,
      color: color || [0.35, 0.05, 0.05],
      alpha: alpha !== undefined ? alpha : 0.48,
      rot: Math.random() * Math.PI * 2
    };
    S.decals.push(d);
    if (S.map && S.map.decals !== S.decals) {
      if (S.map.decals.length >= MAX_DECALS) S.map.decals.shift();
      S.map.decals.push(d);
    }
  }

  function spawnFloatingText(x, y, z, text, color, scale, opts) {
    if (!Array.isArray(S.floatingTexts)) S.floatingTexts = [];
    if (S.floatingTexts.length >= MAX_FLOATING) S.floatingTexts.shift();
    const now = nowMs();
    recentFloatingPopups = recentFloatingPopups.filter(e => (now - e.time) <= 220);
    let nearbyCount = 0;
    if (!(opts && opts.noStagger)) {
      for (let i = 0; i < recentFloatingPopups.length; i++) {
        const e = recentFloatingPopups[i];
        const dx = (x || 0) - e.x, dz = (z || 0) - e.z;
        if (dx * dx + dz * dz <= 2.4 * 2.4) nearbyCount++;
      }
    }
    const slot = nearbyCount;
    let lat = 0, yOff = 0, dir = 0;
    if (slot > 0) {
      dir = (slot % 2 === 1) ? 1 : -1;
      const ring = Math.ceil(slot / 2);
      lat = dir * (0.68 + (ring - 1) * 0.64);
      yOff = ((slot % 3) * 0.24) + (ring - 1) * 0.14;
    }
    const jitterX = M && typeof M.randRange === 'function' ? M.randRange(-0.05, 0.05) : (Math.random() * 0.1 - 0.05);
    const jitterZ = M && typeof M.randRange === 'function' ? M.randRange(-0.05, 0.05) : (Math.random() * 0.1 - 0.05);
    const fx = x + lat * INV_SQRT2 + jitterX;
    const fz = z - lat * INV_SQRT2 + jitterZ;
    const fy = (y !== undefined ? y : 2.1) + yOff;
    const vx = (opts && typeof opts.vx === 'number') ? opts.vx : (slot > 0 ? dir * 0.55 * INV_SQRT2 : 0);
    const vz = (opts && typeof opts.vz === 'number') ? opts.vz : (slot > 0 ? -dir * 0.55 * INV_SQRT2 : 0);
    recentFloatingPopups.push({ x: x || 0, z: z || 0, time: now, slot });
    S.floatingTexts.push({
      x: fx,
      y: fy,
      z: fz,
      vx,
      vz,
      slot,
      lat,
      text: String(text),
      color: color || '#ffffff',
      scale: scale || 1.0,
      vy: 2.2,
      life: 0.95,
      maxLife: 0.95
    });
  }

  function addShake(amount) {
    S.camera.shake = Math.min(1.4, Math.max(S.camera.shake || 0, amount));
  }

  function toast(msg, color) {
    SOA.Events.emit('toast', { text: msg, color: color || '#f2d99b' });
  }

  function elementColor(el) {
    switch (el) {
      case 'fire': return [1.0, 0.44, 0.12];
      case 'frost': return [0.40, 0.84, 1.0];
      case 'lightning': return [0.55, 0.82, 1.0];
      case 'poison': return [0.28, 0.96, 0.46];
      case 'arcane': return [0.76, 0.42, 1.0];
      default: return [1.0, 0.86, 0.56];
    }
  }

  // --------------------------------------------------------------------------
  // Player Factory & Stat Helpers
  // --------------------------------------------------------------------------
  function createPlayer(classId) {
    const cls = SOA.CLASSES[classId] || SOA.CLASSES.warrior;
    const base = cls.baseStats;
    const skillRanks = {};
    cls.skills.forEach((sk, idx) => { skillRanks[sk.id] = idx === 0 ? 1 : 1; });
    const passiveRanks = {};
    cls.passives.forEach(ps => { passiveRanks[ps.id] = 0; });

    const p = {
      classId: cls.id,
      name: cls.name,
      x: 0, y: 0, z: 0, ry: 0, vx: 0, vz: 0,
      radius: 0.46,
      level: 1,
      xp: 0,
      xpToNext: 120,
      gold: 180,
      ashShards: 2,
      hp: base.maxHp,
      maxHp: base.maxHp,
      mp: base.maxMp,
      maxMp: base.maxMp,
      baseAttrs: { str: base.str, dex: base.dex, int: base.int, vit: base.vit },
      attrPoints: 0,
      skillPoints: 1,
      skillRanks,
      passiveRanks,
      equipped: SOA.Items.createStarterGear(cls.id),
      inventory: [
        SOA.Items.generateItem(1, { classId: cls.id, rarity: 'magic' })
      ],
      belt: [
        { subtype: 'hp_potion', qty: 5 },
        { subtype: 'mp_potion', qty: 3 },
        { subtype: 'rejuv_potion', qty: 1 },
        { subtype: 'portal_scroll', qty: 2 }
      ],
      anim: { state: 'idle', timer: 0, swingProgress: 0, comboStep: 0, hitFlash: 0, runCycle: 0 },
      moveSpeedNorm: 0,
      walkPhase: 0,
      animState: 'idle',
      attackCombo: 0,
      attackTimer: 0,
      attackDuration: 0.28,
      attackPhase: 0,
      aimAngle: 0,
      torsoTwist: 0,
      hitFlinch: 0,
      comboResetTimer: 0,
      moving: false,
      _lastStepIndex: 0,
      activeSkillId: null,
      skillAnimTimer: 0,
      skillAnimDuration: 0.30,
      airborneTimer: 0,
      airborneDuration: 0,
      airborneY: 0,
      airborneSkill: null,
      airborneStartX: 0,
      airborneStartZ: 0,
      airborneEndX: 0,
      airborneEndZ: 0,
      airbornePayload: null,
      strideDist: 0,
      turnRate: 0,
      prevRy: 0,
      hitDirX: 0,
      hitDirZ: 0,
      hitImpulse: 0,
      hitstopTimer: 0,
      buffs: { warcry: 0, avatar: 0, frenzy: 0, fortune: 0, conduit: 0, elixirPower: 0, elixirHaste: 0, tempest: 0, tempestTick: 0, phoenixCd: 0 },
      attackCd: 0,
      skillCooldowns: {},
      whirlwindTime: 0,
      whirlwindTick: 0,
      dodgeTimer: 0,
      dodgeDuration: 0.24,
      dodgeRollProgress: 0,
      dodgeCd: 0,
      dodgeDx: 0,
      dodgeDz: 0,
      invulnTimer: 0,
      moveTarget: null,
      attackTarget: null,
      interactTarget: null,
      statsSummary: { kills: 0, bossesSlain: 0, chestsOpened: 0, goldEarned: 180, legendariesFound: 0 }
    };
    SOA.Items.computePlayerStats(p);
    p.hp = p.maxHp;
    p.mp = p.maxMp;
    return p;
  }

  function hasUnique(id) {
    return !!(S.player && S.player.computed && S.player.computed.uniques && S.player.computed.uniques[id]);
  }

  function getWeaponElement() {
    const w = S.player && S.player.equipped && S.player.equipped.weapon;
    return (w && w.enchantElement) || null;
  }

  function getSkillCooldown(skillId) {
    if (!S.player) return 0;
    return Math.max(0, S.player.skillCooldowns[skillId] || 0);
  }

  function getSkillMaxCooldown(skillId) {
    if (!S.player) return 1;
    const cls = SOA.CLASSES[S.player.classId];
    const sk = cls && cls.skills.find(s => s.id === skillId);
    if (!sk) return 1;
    const cdr = (S.player.computed && S.player.computed.cdr) || 0;
    const atkSpdBonus = sk.key === 'LMB' ? (S.player.computed.atkSpeed || 0) : 0;
    const cd = sk.cd * (1 - cdr / 100) / Math.max(0.5, 1 + atkSpdBonus / 100);
    return Math.max(0.14, cd);
  }

  // --------------------------------------------------------------------------
  // Enemy Spawning
  // --------------------------------------------------------------------------
  function getEnemyWindupSpec(en) {
    if (!en) return { duration: 0.46, style: 'lunge' };
    const tid = en.typeId || en.type || '';
    const mt = en.meshType || '';
    if (tid === 'tomb_golem' || tid === 'obsidian_juggernaut' || en.ai === 'slam') return { duration: 0.65, style: 'slam' };
    if (tid === 'hellhound' || mt === 'hound') return { duration: 0.38, style: 'bite' };
    if (tid === 'crypt_spider' || mt === 'spider') return { duration: 0.42, style: 'pounce' };
    if (tid === 'dark_knight' || tid === 'blood_knight' || en.ai === 'charger') return { duration: 0.52, style: 'lunge' };
    if (tid === 'fallen_cultist' || tid === 'necromancer' || tid === 'chaos_warlock' || tid === 'wraith' || tid === 'brimstone_imp' || tid === 'bone_archer' || en.ai === 'ranged') return { duration: 0.48, style: 'cast' };
    if (tid === 'skeleton_warrior' || mt === 'skeleton') return { duration: 0.44, style: 'overhead' };
    if (tid === 'ghoul' || tid === 'plague_zombie') return { duration: 0.46, style: 'lunge' };
    return { duration: 0.46, style: 'lunge' };
  }

  function spawnEnemy(typeId, x, z, floor, opts) {
    opts = opts || {};
    const def = ENEMY_DEFS[typeId] || ENEMY_DEFS.skeleton_warrior;
    const scaleLv = Math.max(0, floor - 1);
    const hpMult = (1 + scaleLv * 0.22) * (opts.isElite ? 2.4 : 1.0);
    const dmgMult = (1 + scaleLv * 0.16) * (opts.isElite ? 1.38 : 1.0);
    const affix = opts.isElite ? M.pick(ELITE_AFFIXES) : null;

    const e = {
      id: uid('en'),
      typeId,
      level: opts.level || (SOA.FLOOR_LIST[floor] && SOA.FLOOR_LIST[floor].level) || Math.max(1, floor),
      name: (affix ? affix.name + ' ' : '') + def.name,
      title: def.title || null,
      meshType: def.meshType,
      scale: def.scale * (opts.isElite ? 1.18 : 1.0),
      color: def.color.slice(),
      accent: affix ? affix.color.slice() : def.accent.slice(),
      weapon: def.weapon || null,
      x, y: 0, z,
      homeX: x, homeZ: z,
      ry: Math.random() * Math.PI * 2,
      radius: def.isBoss ? 1.15 : (def.scale > 1.25 ? 0.72 : 0.48),
      hp: Math.round(def.hp * hpMult),
      maxHp: Math.round(def.hp * hpMult),
      dmg: Math.round(def.dmg * dmgMult),
      armor: def.armor + scaleLv * 2 + (affix && affix.id === 'armored' ? 14 : 0),
      speed: def.speed * (affix && affix.id === 'swift' ? 1.32 : 1.0),
      range: def.range,
      attackCd: M.randRange(0.4, 1.0),
      maxAttackCd: def.cd,
      ai: def.ai,
      projColor: def.projColor || [1.0, 0.4, 0.16],
      projEl: def.projEl || null,
      xp: Math.round(def.xp * (1 + scaleLv * 0.2) * (opts.isElite ? 2.6 : 1.0)),
      gold: Math.round(def.gold * (1 + scaleLv * 0.2) * (opts.isElite ? 2.4 : 1.0)),
      isBoss: !!def.isBoss,
      isElite: !!opts.isElite,
      affix: affix ? affix.id : null,
      affixColor: affix ? affix.color : null,
      bossPhase: 0,
      specialCd: 3.8,
      aggro: false,
      aggroRange: def.isBoss ? 16 : 11.5,
      stunTimer: 0,
      freezeTimer: 0,
      chillTimer: 0,
      rootTimer: 0,
      burnTimer: 0,
      burnDmg: 0,
      poisonTimer: 0,
      poisonDmg: 0,
      dotTick: 0,
      hitFlash: 0,
      hitFlinch: 0,
      vx: 0,
      vz: 0,
      moving: false,
      moveSpeedNorm: 0,
      walkPhase: Math.random() * 6,
      animState: 'idle',
      attackCombo: 0,
      attackTimer: 0,
      attackDuration: 0.34,
      attackPhase: 0,
      aimAngle: 0,
      torsoTwist: 0,
      windupTimer: 0,
      windupDuration: getEnemyWindupSpec({ typeId, meshType: def.meshType, ai: def.ai }).duration,
      windupStyle: getEnemyWindupSpec({ typeId, meshType: def.meshType, ai: def.ai }).style,
      windupAimAngle: 0,
      telegraphGlint: 0,
      attackStrikeTimer: 0,
      attackStrikeDuration: 0.22,
      attackRecoveryTimer: 0,
      hitDirX: 0,
      hitDirZ: 0,
      hitImpulse: 0,
      strideDist: Math.random() * 4,
      deathSeed: Math.random(),
      dead: false,
      dying: false,
      deathTime: 0,
      deathProgress: 0,
      anim: { state: 'idle', timer: 0, swing: 0, swingProgress: 0, hitFlash: 0, runCycle: Math.random() * 6 }
    };
    e.anim.runCycle = e.walkPhase;
    e.aimAngle = e.ry;
    if (e.isBoss && SOA.BossAI && SOA.BossAI.initBoss) {
      SOA.BossAI.initBoss(e);
    }
    S.enemies.push(e);
    return e;
  }

  function populateFloorEnemies(map) {
    S.enemies = [];
    if (!map || !map.enemySpawns || map.biomeId === 'town') return;
    const pool = BIOME_POOLS[map.biomeId] || BIOME_POOLS.cathedral;
    for (let i = 0; i < map.enemySpawns.length; i++) {
      const sp = map.enemySpawns[i];
      if (sp.isBoss && sp.bossType) {
        spawnEnemy(sp.bossType, sp.x, sp.z, map.floor, {});
      } else {
        let elitePlaced = false;
        for (let k = 0; k < sp.count; k++) {
          const ang = (k / Math.max(1, sp.count)) * Math.PI * 2 + Math.random() * 0.4;
          const dist = k === 0 ? 0.5 : M.randRange(1.4, 3.3);
          const ex = sp.x + Math.cos(ang) * dist;
          const ez = sp.z + Math.sin(ang) * dist;
          if (!W.isWalkable(map, ex, ez, 0.48)) continue;
          const isElite = !elitePlaced && k === 0 && (sp.roomType === 'nave' || sp.roomType === 'hub' || sp.roomType === 'end' || Math.random() < 0.24);
          if (isElite) elitePlaced = true;
          spawnEnemy(M.pick(pool), ex, ez, map.floor, { isElite });
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Loot Drops & Pickup
  // --------------------------------------------------------------------------
  function spawnLootDrop(x, z, kind, payload) {
    const ang = Math.random() * Math.PI * 2;
    const spd = M.randRange(1.6, 3.6);
    const drop = {
      id: uid('loot'),
      kind, // 'item' | 'gold' | 'shards' | 'potion'
      item: kind === 'item' ? payload : null,
      amount: kind === 'gold' || kind === 'shards' ? payload : 0,
      subtype: kind === 'potion' ? payload : null,
      rarity: kind === 'item' ? payload.rarity : (kind === 'shards' ? 'epic' : 'common'),
      x, y: 0.9, z,
      vx: Math.cos(ang) * spd,
      vy: M.randRange(4.8, 7.2),
      vz: Math.sin(ang) * spd,
      grounded: false,
      age: 0,
      label: kind === 'gold' ? `${payload} Gold`
           : kind === 'shards' ? `${payload} Ash Shard${payload > 1 ? 's' : ''}`
           : kind === 'potion' ? (SOA.Items.CONSUMABLES[payload]?.name || 'Potion')
           : payload.name
    };
    S.lootDrops.push(drop);
    if (kind === 'item' && payload.rarity === 'legendary') {
      SOA.Audio.play('legendary_drop', { x, z });
      addShake(0.35);
      if (S.player) S.player.statsSummary.legendariesFound++;
      toast(`LEGENDARY DROP: ${payload.name}!`, '#ff8c24');
    } else if (kind === 'item' && (payload.rarity === 'epic' || payload.rarity === 'rare')) {
      SOA.Audio.play('loot_drop', { x, z });
    }
    return drop;
  }

  function addItemToInventory(item) {
    if (!S.player || !item) return false;
    if (S.player.inventory.length >= MAX_INVENTORY) {
      toast('Inventory is full! Visit town to sell or salvage.', '#ff7a66');
      return false;
    }
    S.player.inventory.push(item);
    return true;
  }

  function addConsumableToBelt(subtype, qty) {
    if (!S.player) return false;
    const count = qty || 1;
    for (let i = 0; i < S.player.belt.length; i++) {
      if (S.player.belt[i] && S.player.belt[i].subtype === subtype) {
        S.player.belt[i].qty += count;
        return true;
      }
    }
    for (let i = 0; i < S.player.belt.length; i++) {
      if (!S.player.belt[i] || S.player.belt[i].qty <= 0) {
        S.player.belt[i] = { subtype, qty: count };
        return true;
      }
    }
    return false;
  }

  function clearActiveTooltip() {
    if (SOA.UI && typeof SOA.UI.hideTooltip === 'function') {
      SOA.UI.hideTooltip();
    }
  }

  const VALID_WEAPON_SUBTYPES = ['sword', 'greatsword', 'axe', 'hammer', 'bow', 'crossbow', 'staff', 'wand'];
  const VALID_OFFHAND_SUBTYPES = ['shield', 'tower_shield', 'quiver', 'focus'];

  function inferWeaponSubtype(item, classId) {
    if (!item) return null;
    if (VALID_WEAPON_SUBTYPES.includes(item.subtype)) return item.subtype;
    const raw = `${item.subtype || ''} ${item.name || ''} ${item.icon || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    if (raw.includes('greatsword') || raw.includes('great sword') || raw.includes('claymore') || raw.includes('ashbringer')) return 'greatsword';
    if (raw.includes('crossbow') || raw.includes('arbalest') || raw.includes('repeater') || raw.includes('xbow')) return 'crossbow';
    if (raw.includes('wand') || raw.includes('scepter')) return 'wand';
    if (raw.includes('staff') || raw.includes('stave')) return 'staff';
    if (raw.includes('hammer') || raw.includes('maul') || raw.includes('mace')) return 'hammer';
    if (raw.includes('axe') || raw.includes('hatchet') || raw.includes('cleaver')) return 'axe';
    if (raw.includes('bow') || raw.includes('recurve')) return 'bow';
    if (raw.includes('sword') || raw.includes('blade') || raw.includes('fang')) return 'sword';
    const clsPref = SOA.CLASSES[classId] && SOA.CLASSES[classId].preferredWeapons && SOA.CLASSES[classId].preferredWeapons[0];
    return VALID_WEAPON_SUBTYPES.includes(clsPref) ? clsPref : 'sword';
  }

  function inferOffhandSubtype(item, classId) {
    if (!item) return null;
    if (VALID_OFFHAND_SUBTYPES.includes(item.subtype)) return item.subtype;
    const raw = `${item.subtype || ''} ${item.name || ''} ${item.icon || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    if (raw.includes('tower shield') || raw.includes('tower_shield') || raw.includes('aegis') || raw.includes('bulwark') || raw.includes('pavise')) return 'tower_shield';
    if (raw.includes('shield') || raw.includes('buckler') || raw.includes('kite')) return 'shield';
    if (raw.includes('quiver') || raw.includes('arrow')) return 'quiver';
    if (raw.includes('focus') || raw.includes('tome') || raw.includes('grimoire') || raw.includes('book') || raw.includes('orb')) return 'focus';
    const clsPref = SOA.CLASSES[classId] && SOA.CLASSES[classId].preferredOffhand;
    if (VALID_OFFHAND_SUBTYPES.includes(clsPref)) return clsPref;
    if (classId === 'archer') return 'quiver';
    if (classId === 'mage') return 'focus';
    return 'shield';
  }

  function syncHeroEquipmentVisuals(player, emitEvent) {
    if (!player) return;
    if (!player.equipped) player.equipped = {};
    const wep = player.equipped.weapon || null;
    const off = player.equipped.offhand || null;
    if (wep && !VALID_WEAPON_SUBTYPES.includes(wep.subtype)) {
      wep.subtype = inferWeaponSubtype(wep, player.classId);
    }
    if (off && !VALID_OFFHAND_SUBTYPES.includes(off.subtype)) {
      off.subtype = inferOffhandSubtype(off, player.classId);
    }
    player.weaponSubtype = wep ? wep.subtype : null;
    player.offhandSubtype = off ? off.subtype : null;
    if (emitEvent && SOA.Events && typeof SOA.Events.emit === 'function') {
      SOA.Events.emit('equipment_changed', {
        slot: 'all',
        item: wep,
        weapon: wep,
        offhand: off
      });
    }
  }

  function pickupLoot(dropIdOrObj) {
    const idx = resolveInvIndex(S.lootDrops, dropIdOrObj);
    if (idx === -1 || !S.player) return false;
    const d = S.lootDrops[idx];
    const finishPickup = () => {
      S.lootDrops.splice(idx, 1);
      if (S.mouse && S.mouse.hoveredLoot === d) S.mouse.hoveredLoot = null;
      if (S.player && S.player.interactTarget && (S.player.interactTarget === d || (d.id !== undefined && S.player.interactTarget.id === d.id))) {
        S.player.interactTarget = null;
      }
      clearActiveTooltip();
    };
    if (d.kind === 'gold') {
      S.player.gold += d.amount;
      S.player.statsSummary.goldEarned += d.amount;
      SOA.Audio.play('coin');
      spawnFloatingText(d.x, 1.5, d.z, `+${d.amount}g`, '#ffd857', 0.9);
      finishPickup();
      return true;
    }
    if (d.kind === 'shards') {
      S.player.ashShards += d.amount;
      SOA.Audio.play('loot_drop');
      spawnFloatingText(d.x, 1.6, d.z, `+${d.amount} Shard`, '#c77dff', 1.0);
      finishPickup();
      return true;
    }
    if (d.kind === 'potion') {
      if (addConsumableToBelt(d.subtype, 1)) {
        SOA.Audio.play('potion');
        spawnFloatingText(d.x, 1.6, d.z, `+1 ${d.label}`, '#6fffa0', 0.9);
        finishPickup();
        SOA.Events.emit('ui_refresh');
        return true;
      }
      toast('Potion belt is full!', '#ff7a66');
      return false;
    }
    if (d.kind === 'item' && d.item) {
      if (addItemToInventory(d.item)) {
        SOA.Audio.play('ui_click');
        const col = SOA.RARITY[d.item.rarity]?.color || '#ffffff';
        spawnFloatingText(d.x, 1.7, d.z, d.item.name, col, 0.95);
        finishPickup();
        SOA.Events.emit('inventoryChanged');
        SOA.Events.emit('ui_refresh');
        return true;
      }
    }
    return false;
  }

  // --------------------------------------------------------------------------
  // Damage, Status Effects & Kills
  // --------------------------------------------------------------------------
  function rollPlayerDamage(mult) {
    const c = S.player.computed;
    const base = M.randRange(c.dmgMin, c.dmgMax) * (mult || 1.0);
    const isCrit = Math.random() * 100 < c.critChance;
    const dmg = Math.max(1, Math.round(isCrit ? base * (c.critDmg / 100) : base));
    return { dmg, isCrit };
  }

  function damageEnemy(enemy, rawDmg, opts) {
    if (!enemy || enemy.hp <= 0 || enemy.dead || enemy.dying || !S.player) return 0;
    opts = opts || {};
    const isCrit = !!opts.isCrit;
    const isHeavy = !!opts.heavy;
    const el = opts.element || null;
    let bossMult = 1.0;
    if (enemy.isBoss && SOA.BossAI) {
      bossMult = SOA.BossAI.getDamageMultiplier ? SOA.BossAI.getDamageMultiplier(enemy) : 1.0;
      if (bossMult <= 0) {
        if (SOA.BossAI.onBossDamaged) SOA.BossAI.onBossDamaged(enemy, 0, false, false, false);
        return 0;
      }
    }
    const armorRed = enemy.armor / (enemy.armor + 95);
    const dmg = Math.max(1, Math.round(rawDmg * (1 - armorRed) * bossMult));
    enemy.hp -= dmg;
    enemy.hitFlash = 0.16;
    if (enemy.anim) enemy.anim.hitFlash = 0.16;
    enemy.aggro = true;
    if (enemy.isBoss && SOA.BossAI && SOA.BossAI.onBossDamaged) {
      SOA.BossAI.onBossDamaged(enemy, dmg, isHeavy, isCrit, !!opts.isDot);
    }

    // Directional hit recoil vector (from hit source -> enemy)
    const srcX = opts.sourceX !== undefined ? opts.sourceX : (opts.attackerX !== undefined ? opts.attackerX : S.player.x);
    const srcZ = opts.sourceZ !== undefined ? opts.sourceZ : (opts.attackerZ !== undefined ? opts.attackerZ : S.player.z);
    let hdx = enemy.x - srcX;
    let hdz = enemy.z - srcZ;
    const hlen = Math.hypot(hdx, hdz);
    if (hlen > 0.0001) {
      hdx /= hlen;
      hdz /= hlen;
    } else {
      hdx = Math.sin(S.player.ry || 0);
      hdz = Math.cos(S.player.ry || 0);
    }
    enemy.hitDirX = hdx;
    enemy.hitDirZ = hdz;
    if (!opts.isDot) {
      enemy.hitImpulse = (isCrit || isHeavy) ? 1.0 : 0.72;
      enemy.hitFlinch = Math.min(1.0, Math.max(enemy.hitFlinch || 0, isCrit || isHeavy ? 1.0 : 0.68));
      if ((isCrit || isHeavy) && hitstopCooldown <= 0) {
        hitstopTimer = Math.max(hitstopTimer, 0.032);
        hitstopCooldown = 0.14;
        addShake(isHeavy ? 0.24 : 0.14);
      }
    }

    const col = isCrit ? '#ffe44d'
              : el === 'fire' ? '#ff7c32'
              : el === 'frost' ? '#7ce2ff'
              : el === 'lightning' ? '#92d2ff'
              : el === 'poison' ? '#5dff82'
              : el === 'arcane' ? '#d48cff'
              : '#ffffff';
    spawnFloatingText(enemy.x, 2.0 * enemy.scale, enemy.z, isCrit ? `${dmg}!` : `${dmg}`, col, isCrit ? 1.32 : 0.98);
    if (!opts.silent) {
      SOA.Audio.play(isCrit ? 'crit' : 'hit_flesh', { x: enemy.x, z: enemy.z });
    }

    // Directional arterial blood spray + persistent splatter decals on hit
    const bloodCol = S.biomeId === 'catacombs' ? [0.16, 0.56, 0.28] : [0.36, 0.02, 0.025];
    const decalCol = S.biomeId === 'catacombs' ? [0.12, 0.42, 0.20] : [0.24, 0.015, 0.018];
    const sprayDir = M.angle2D(S.player.x, S.player.z, enemy.x, enemy.z);
    const sprayCount = isCrit ? 14 : (isHeavy ? 10 : 6);
    for (let s = 0; s < sprayCount; s++) {
      const spread = sprayDir + M.randRange(-0.75, 0.75);
      const sp = M.randRange(2.4, isCrit ? 6.2 : 4.5);
      addParticle({
        x: enemy.x + M.randRange(-0.14, 0.14),
        y: (0.95 + Math.random() * 0.35) * enemy.scale,
        z: enemy.z + M.randRange(-0.14, 0.14),
        vx: Math.sin(spread) * sp,
        vy: M.randRange(1.5, 4.4),
        vz: Math.cos(spread) * sp,
        size: M.randRange(0.11, isCrit ? 0.20 : 0.16),
        color: bloodCol,
        life: M.randRange(0.32, 0.54),
        gravity: 12.5,
        glow: false,
        additive: false
      });
    }
    if (el) {
      burstParticles(enemy.x, 1.15 * enemy.scale, enemy.z, elementColor(el), isCrit ? 12 : 6, isCrit ? 5.2 : 4.0, 0.38, 0.15, el === 'fire' ? -1.2 : 8.0);
      if (el === 'fire' && (isCrit || isHeavy) && Math.random() < 0.55) {
        addDecal('scorch', enemy.x + M.randRange(-0.3, 0.3), enemy.z + M.randRange(-0.3, 0.3), M.randRange(0.85, 1.35), [0.15, 0.045, 0.02], 0.58);
      } else if (el === 'frost' && (isCrit || isHeavy || Math.random() < 0.35)) {
        addDecal('frost', enemy.x + M.randRange(-0.25, 0.25), enemy.z + M.randRange(-0.25, 0.25), M.randRange(0.85, 1.3), [0.34, 0.78, 1.0], 0.52);
      }
    }
    if ((isCrit && Math.random() < 0.75) || (isHeavy && Math.random() < 0.55) || (!opts.isDot && Math.random() < 0.22)) {
      addDecal('blood', enemy.x + Math.sin(sprayDir) * M.randRange(0.2, 0.65), enemy.z + Math.cos(sprayDir) * M.randRange(0.2, 0.65), M.randRange(0.70, 1.35), decalCol, 0.70);
    }

    // Lifesteal & Unique: Sanguine Fang crit heal
    if (!opts.isDot && S.player.computed.lifesteal > 0) {
      const heal = Math.max(1, Math.round(dmg * (S.player.computed.lifesteal / 100)));
      S.player.hp = Math.min(S.player.maxHp, S.player.hp + heal);
    }
    if (!opts.isDot && isCrit && hasUnique('vampiric_fang')) {
      const heal = Math.round(S.player.maxHp * 0.05);
      S.player.hp = Math.min(S.player.maxHp, S.player.hp + heal);
      spawnFloatingText(S.player.x, 2.2, S.player.z, `+${heal}`, '#5eff88', 0.85);
    }

    // Status ailments
    if (el === 'fire' || (!opts.isDot && hasUnique('ashbringer'))) {
      enemy.burnTimer = Math.max(enemy.burnTimer, 3.2);
      enemy.burnDmg = Math.max(enemy.burnDmg, Math.max(3, Math.round(dmg * 0.22)));
    }
    if (el === 'frost' || (!opts.isDot && hasUnique('frostbite_bow') && opts.isProjectile)) {
      enemy.chillTimer = Math.max(enemy.chillTimer, 3.0);
    }
    if (el === 'poison') {
      enemy.poisonTimer = Math.max(enemy.poisonTimer, 4.0);
      enemy.poisonDmg = Math.max(enemy.poisonDmg, Math.max(4, Math.round(dmg * 0.24)));
    }

    // Unique: Tempest Call (30% chance forked sky lightning on hit)
    if (!opts.isProc && !opts.isDot && hasUnique('tempest_call') && Math.random() < 0.30) {
      spawnForkedSkyLightning(enemy.x, enemy.z, [0.75, 0.90, 1.0]);
      SOA.Audio.play('lightning', { x: enemy.x, z: enemy.z });
      damageEnemy(enemy, rawDmg * 0.65, { element: 'lightning', isProc: true });
    }

    // Unique: Sulfuron's Maw (heavy/crit hits trigger fiery shockwave)
    if (!opts.isProc && !opts.isDot && hasUnique('doomhammer') && (isCrit || opts.heavy)) {
      spawnAoE('ring', enemy.x, enemy.z, 3.6, [1.0, 0.42, 0.10], 0.38);
      addDecal('scorch', enemy.x, enemy.z, 1.9, [0.15, 0.045, 0.02], 0.62);
      SOA.Audio.play('fire', { x: enemy.x, z: enemy.z });
      addShake(0.28);
      for (let i = 0; i < S.enemies.length; i++) {
        const other = S.enemies[i];
        if (other !== enemy && other.hp > 0 && !other.dead && M.dist2D(enemy.x, enemy.z, other.x, other.z) <= 3.6) {
          damageEnemy(other, rawDmg * 0.55, { element: 'fire', isProc: true, silent: true });
        }
      }
    }

    if (enemy.hp <= 0) {
      killEnemy(enemy);
    }
    return dmg;
  }

  function damagePlayer(rawDmg, attacker) {
    if (!S.player || S.mode !== 'playing' || S.player.invulnTimer > 0) return 0;
    const c = S.player.computed;
    const armorRed = c.armor / (c.armor + 110);
    const dmg = Math.max(1, Math.round(rawDmg * (1 - armorRed)));
    S.player.hp -= dmg;
    S.player.anim.hitFlash = 0.20;
    S.player.hitFlinch = 1.0;
    // Directional hit recoil vector (from attacker / nearest threat -> player)
    let threatX = null, threatZ = null;
    if (attacker && typeof attacker.x === 'number' && typeof attacker.z === 'number') {
      threatX = attacker.x;
      threatZ = attacker.z;
    } else if (Array.isArray(S.enemies)) {
      let nearestD = Infinity;
      for (let i = 0; i < S.enemies.length; i++) {
        const en = S.enemies[i];
        if (!en || en.hp <= 0 || en.dead) continue;
        const d = M.dist2D(en.x, en.z, S.player.x, S.player.z);
        if (d < nearestD) {
          nearestD = d;
          threatX = en.x;
          threatZ = en.z;
        }
      }
    }
    let pHitDx, pHitDz;
    if (threatX !== null && threatZ !== null) {
      pHitDx = S.player.x - threatX;
      pHitDz = S.player.z - threatZ;
      const phLen = Math.hypot(pHitDx, pHitDz);
      if (phLen > 0.0001) {
        pHitDx /= phLen;
        pHitDz /= phLen;
      } else {
        pHitDx = -Math.sin(S.player.ry || 0);
        pHitDz = -Math.cos(S.player.ry || 0);
      }
    } else {
      pHitDx = -Math.sin(S.player.ry || 0);
      pHitDz = -Math.cos(S.player.ry || 0);
    }
    S.player.hitDirX = pHitDx;
    S.player.hitDirZ = pHitDz;
    S.player.hitImpulse = 0.9;
    SOA.Audio.play('player_hurt');
    addShake(0.24);
    burstParticles(S.player.x, 1.15, S.player.z, [0.42, 0.03, 0.03], 7, 3.8, 0.36, 0.13, 11.5);
    spawnFloatingText(S.player.x, 2.3, S.player.z, `-${dmg}`, '#ff5555', 1.05);

    // Unique: Aegis of Dawn — blasts nearby foes with holy fire
    if (hasUnique('aegis_dawn')) {
      spawnAoE('ring', S.player.x, S.player.z, 4.0, [1.0, 0.72, 0.22], 0.32);
      const blastDmg = Math.max(8, Math.round(c.armor * 0.65));
      S.enemies.forEach(en => {
        if (en.hp > 0 && !en.dead && M.dist2D(S.player.x, S.player.z, en.x, en.z) <= 4.0) {
          damageEnemy(en, blastDmg, { element: 'fire', isProc: true, silent: true });
        }
      });
    }

    // Unique: Carapace of the Caldera — magma thorns burn attackers
    if (hasUnique('heart_magma') && attacker && attacker.hp > 0 && !attacker.dead) {
      damageEnemy(attacker, Math.max(10, Math.round(c.armor * 0.7)), { element: 'fire', isProc: true, silent: true });
    }

    if (S.player.hp <= 0) {
      // Unique: Phoenix Tear Amulet — revive once every 60s!
      if (hasUnique('amulet_phoenix') && S.player.buffs.phoenixCd <= 0) {
        S.player.hp = Math.round(S.player.maxHp * 0.5);
        S.player.buffs.phoenixCd = 60;
        S.player.invulnTimer = 2.0;
        SOA.Audio.play('level_up');
        addShake(0.55);
        spawnAoE('ring', S.player.x, S.player.z, 6.2, [1.0, 0.45, 0.12], 0.65);
        addDecal('scorch', S.player.x, S.player.z, 3.2, [0.16, 0.05, 0.02], 0.62);
        burstParticles(S.player.x, 1.0, S.player.z, [1.0, 0.55, 0.16], 28, 7.5, 0.8, 0.3, 4);
        S.enemies.forEach(en => {
          if (en.hp > 0 && !en.dead && M.dist2D(S.player.x, S.player.z, en.x, en.z) <= 6.2) {
            damageEnemy(en, S.player.computed.dmgMax * 2.4, { element: 'fire', isProc: true });
          }
        });
        toast('PHOENIX TEAR REVIVED YOU!', '#ffaa33');
        return dmg;
      }

      S.player.hp = 0;
      S.player.animState = 'dead';
      S.player.anim.state = 'dead';
      S.player.airborneTimer = 0;
      S.player.airborneY = 0;
      S.player.airborneSkill = null;
      S.player.airbornePayload = null;
      S.player.y = 0;
      S.mode = 'dead';
      S.bossActive = null;
      syncBossAudioTheme(null);
      clearActiveTooltip();
      SOA.Events.emit('player_dead');
    }
    return dmg;
  }

  function grantXp(amount) {
    if (!S.player) return;
    S.player.xp += amount;
    while (S.player.xp >= S.player.xpToNext) {
      S.player.xp -= S.player.xpToNext;
      S.player.level++;
      S.player.xpToNext = Math.round(S.player.xpToNext * 1.42 + 60);
      S.player.attrPoints += 4;
      S.player.skillPoints += 1;
      SOA.Items.computePlayerStats(S.player);
      S.player.hp = S.player.maxHp;
      S.player.mp = S.player.maxMp;
      SOA.Audio.play('level_up');
      addShake(0.32);
      spawnAoE('ring', S.player.x, S.player.z, 4.8, [1.0, 0.88, 0.35], 0.65);
      burstParticles(S.player.x, 1.2, S.player.z, [1.0, 0.85, 0.32], 26, 5.5, 0.85, 0.28, -2.5);
      spawnFloatingText(S.player.x, 2.8, S.player.z, `LEVEL ${S.player.level}!`, '#ffe45e', 1.45);
      toast(`Reached Level ${S.player.level}! +4 Attributes, +1 Skill Point`, '#ffe45e');
      saveGame();
    }
  }

  function updateQuestsOnEvent(kind, info) {
    for (let i = 0; i < S.quests.length; i++) {
      const q = S.quests[i];
      if (q.completed || q.claimed) continue;
      if (kind === 'kill') {
        if (q.type === 'kill_biome' && q.biome === info.biomeId) {
          q.progress = Math.min(q.goal, q.progress + 1);
          if (q.progress >= q.goal) completeQuest(q);
        } else if (q.type === 'catacombs_purge' && q.biome === info.biomeId) {
          q.progress = Math.min(q.goal, q.progress + 1);
          if (q.progress >= q.goal && q.secondaryProgress >= q.secondaryGoal) completeQuest(q);
        } else if (q.type === 'kill_boss' && info.isBoss && q.bossId === info.bossId) {
          q.progress = 1;
          completeQuest(q);
        }
      } else if (kind === 'chest' && q.type === 'catacombs_purge' && info.biomeId === q.biome) {
        q.secondaryProgress = Math.min(q.secondaryGoal, (q.secondaryProgress || 0) + 1);
        if (q.progress >= q.goal && q.secondaryProgress >= q.secondaryGoal) completeQuest(q);
      }
    }
  }

  function completeQuest(q) {
    q.completed = true;
    SOA.Audio.play('quest_done');
    toast(`Quest Complete: ${q.title}! Claim your reward.`, '#ffd857');
    SOA.Events.emit('ui_refresh');
  }

  function killEnemy(enemy) {
    if (!enemy || enemy.dead) return;
    enemy.hp = 0;
    enemy.dead = true;
    enemy.dying = true;
    enemy.deathTime = 0;
    enemy.deathProgress = 0;
    enemy.moving = false;
    enemy.vx = 0;
    enemy.vz = 0;
    enemy.moveSpeedNorm = 0;
    enemy.animState = 'dead';
    if (enemy.anim) enemy.anim.state = 'dead';
    enemy.windupTimer = 0;
    enemy.telegraphGlint = 0;
    if (SOA.Audio && typeof SOA.Audio.play === 'function') SOA.Audio.play('enemy_death', { x: enemy.x, z: enemy.z });
    if (enemy.isBoss) syncBossAudioTheme(null);

    // Keep enemy briefly (~1.4s) for smooth collapse animation in renderer
    if (!Array.isArray(S.dyingEnemies)) S.dyingEnemies = [];
    if (!S.dyingEnemies.includes(enemy)) S.dyingEnemies.push(enemy);
    if (S.player && S.player.attackTarget === enemy) S.player.attackTarget = null;

    const biome = S.biomeId;
    S.player.statsSummary.kills++;
    if (enemy.isBoss) S.player.statsSummary.bossesSlain++;

    // Passive HP on kill & Void Scepter mana restore
    if (S.player.computed.hpOnKill > 0) {
      S.player.hp = Math.min(S.player.maxHp, S.player.hp + S.player.computed.hpOnKill);
    }
    if (hasUnique('void_scepter')) {
      S.player.mp = Math.min(S.player.maxMp, S.player.mp + 12);
    }

    // Death VFX + rich arterial blood splatter decals
    const dCol = biome === 'catacombs' ? [0.12, 0.42, 0.22] : [0.24, 0.015, 0.018];
    addDecal('blood', enemy.x, enemy.z, enemy.isBoss ? 3.0 : M.randRange(1.25, 1.95), dCol, 0.78);
    if (enemy.isBoss || enemy.isElite) {
      for (let k = 0; k < 2; k++) {
        addDecal('blood', enemy.x + M.randRange(-1.1, 1.1), enemy.z + M.randRange(-1.1, 1.1), M.randRange(0.75, 1.25), dCol, 0.65);
      }
      hitstopTimer = Math.max(hitstopTimer, 0.036);
    }
    burstParticles(enemy.x, 1.0, enemy.z, dCol, enemy.isBoss ? 30 : 14, enemy.isBoss ? 7.2 : 5.0, 0.66, enemy.isBoss ? 0.28 : 0.18, 12.5);
    burstParticles(enemy.x, 1.0, enemy.z, enemy.accent, enemy.isBoss ? 26 : 10, enemy.isBoss ? 7.4 : 4.6, 0.58, enemy.isBoss ? 0.30 : 0.18, 8);

    // Unique: Ashbringer hellfire death explosion
    if (hasUnique('ashbringer')) {
      spawnAoE('ring', enemy.x, enemy.z, 3.8, [1.0, 0.38, 0.08], 0.42);
      addDecal('scorch', enemy.x, enemy.z, 2.0, [0.15, 0.045, 0.02], 0.64);
      S.enemies.forEach(other => {
        if (other !== enemy && other.hp > 0 && !other.dead && M.dist2D(enemy.x, enemy.z, other.x, other.z) <= 3.8) {
          damageEnemy(other, S.player.computed.dmgMax * 0.9, { element: 'fire', isProc: true, silent: true });
        }
      });
    }

    // Unique: Frostbite Bow ice splinter shatter on chilled/frozen foes
    if (hasUnique('frostbite_bow') && (enemy.freezeTimer > 0 || enemy.chillTimer > 0)) {
      addDecal('frost', enemy.x, enemy.z, 1.85, [0.36, 0.80, 1.0], 0.58);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        spawnPlayerProjectile(enemy.x, enemy.z, a, 12.5, S.player.computed.dmgMax * 0.65, [0.42, 0.88, 1.0], 'frost', false, 0.35, 0.55);
      }
    }

    // Experience & Gold
    grantXp(enemy.xp);
    const gfMult = 1 + (S.player.computed.goldFind || 0) / 100;
    const goldAmt = Math.max(5, Math.round(enemy.gold * M.randRange(0.8, 1.3) * gfMult));
    spawnLootDrop(enemy.x, enemy.z, 'gold', goldAmt);

    // Item drops
    const mf = S.player.computed.magicFind || 0;
    if (enemy.isBoss) {
      addShake(0.65);
      SOA.Audio.play('boss_roar', { x: enemy.x, z: enemy.z });
      spawnLootDrop(enemy.x, enemy.z, 'shards', 3 + S.floor);
      spawnLootDrop(enemy.x, enemy.z, 'potion', 'rejuv_potion');
      // Boss guarantees 1 Rare+ and 1 Epic+, plus strong Legendary chance
      spawnLootDrop(enemy.x, enemy.z, 'item', SOA.Items.generateItem(S.player.level + 1, { magicFind: mf + 60, minRarity: 'rare' }));
      spawnLootDrop(enemy.x, enemy.z, 'item', SOA.Items.generateItem(S.player.level + 1, { magicFind: mf + 100, minRarity: 'epic' }));
      if (Math.random() < 0.58 || enemy.typeId === 'dread_lord') {
        spawnLootDrop(enemy.x, enemy.z, 'item', SOA.Items.generateItem(S.player.level + 1, { rarity: 'legendary' }));
      }
      // Unlock next floor!
      if (S.floor < 6 && !S.unlockedFloors.includes(S.floor + 1)) {
        S.unlockedFloors.push(S.floor + 1);
        toast(`Unlocked Floor ${S.floor + 1}: ${SOA.FLOOR_LIST[S.floor + 1].name}!`, '#ffe45e');
      }
      S.bossActive = null;
      if (enemy.typeId === 'dread_lord') {
        toast('VICTORY! Azrael, Lord of Ash, has been vanquished!', '#ffe45e');
        setTimeout(() => {
          S.mode = 'victory';
          saveGame();
          SOA.Events.emit('victory');
        }, 1200);
      }
    } else if (enemy.isElite) {
      spawnLootDrop(enemy.x, enemy.z, 'shards', 1);
      spawnLootDrop(enemy.x, enemy.z, 'item', SOA.Items.generateItem(S.player.level, { magicFind: mf + 45, minRarity: 'rare' }));
      if (Math.random() < 0.45) spawnLootDrop(enemy.x, enemy.z, 'potion', Math.random() < 0.65 ? 'hp_potion' : 'mp_potion');
    } else {
      if (Math.random() < 0.28 + Math.min(0.18, mf * 0.0015)) {
        spawnLootDrop(enemy.x, enemy.z, 'item', SOA.Items.generateItem(S.player.level, { magicFind: mf }));
      }
      if (Math.random() < 0.16) {
        spawnLootDrop(enemy.x, enemy.z, 'potion', Math.random() < 0.7 ? 'hp_potion' : 'mp_potion');
      }
      if (Math.random() < 0.06) {
        spawnLootDrop(enemy.x, enemy.z, 'shards', 1);
      }
    }

    updateQuestsOnEvent('kill', { biomeId: biome, isBoss: enemy.isBoss, bossId: enemy.typeId });
  }

  // --------------------------------------------------------------------------
  // Projectiles & AoE Effects
  // --------------------------------------------------------------------------
  function spawnPlayerProjectile(x, z, angle, speed, dmg, color, element, pierce, radius, life) {
    const col = color || [1, 0.85, 0.4];
    S.projectiles.push({
      id: uid('proj'),
      fromPlayer: true,
      x, y: 1.15, z,
      vx: Math.sin(angle) * speed,
      vz: Math.cos(angle) * speed,
      ry: angle,
      dmg,
      color: col,
      element: element || null,
      lightColor: element === 'fire' ? [1.0, 0.45, 0.12] : element === 'frost' ? [0.42, 0.86, 1.0] : element === 'lightning' ? [0.65, 0.88, 1.0] : col,
      lightRadius: element === 'fire' ? 6.5 : 4.5,
      pierce: !!pierce,
      hitIds: [],
      radius: radius || 0.36,
      life: life || 1.2
    });
  }

  function spawnEnemyProjectile(x, z, angle, speed, dmg, color, element, radius, life) {
    const col = color || [1.0, 0.38, 0.14];
    S.projectiles.push({
      id: uid('eproj'),
      fromPlayer: false,
      x, y: 1.15, z,
      vx: Math.sin(angle) * speed,
      vz: Math.cos(angle) * speed,
      ry: angle,
      dmg,
      color: col,
      element: element || null,
      lightColor: col,
      lightRadius: element === 'fire' ? 5.8 : 4.2,
      pierce: false,
      hitIds: [],
      radius: radius || 0.36,
      life: life || 1.8
    });
  }

  function spawnAoE(type, x, z, radius, color, life, extra) {
    const eff = Object.assign({
      id: uid('aoe'),
      type, // 'ring' | 'telegraph' | 'poison_pool' | 'fire_pool' | 'meteor' | 'rain'
      x, z,
      radius: radius || 3.0,
      color: color || [1.0, 0.5, 0.18],
      life: life || 0.5,
      maxLife: life || 0.5,
      tick: 0
    }, extra || {});
    S.aoeEffects.push(eff);
    return eff;
  }

  // --------------------------------------------------------------------------
  // All 18 Class Skills
  // --------------------------------------------------------------------------
  function useSkill(skillIndex, targetX, targetZ) {
    if (!S.player || S.mode !== 'playing' || S.activeModal || S.paused) return false;
    if (S.player.airborneTimer > 0) return false;
    if (S.player.dodgeTimer > 0) return false;
    const cls = SOA.CLASSES[S.player.classId];
    const sk = cls.skills[skillIndex];
    if (!sk) return false;
    if (getSkillCooldown(sk.id) > 0) return false;
    if (S.player.mp < sk.mana) {
      if (sk.mana > 0) spawnFloatingText(S.player.x, 2.3, S.player.z, 'No Mana', '#66aaff', 0.9);
      return false;
    }

    const tx = targetX !== undefined ? targetX : S.mouse.worldX;
    const tz = targetZ !== undefined ? targetZ : S.mouse.worldZ;
    const aimAngle = M.angle2D(S.player.x, S.player.z, tx, tz);
    S.player.ry = aimAngle;
    S.player.aimAngle = aimAngle;
    S.player.mp = Math.max(0, S.player.mp - sk.mana);
    S.player.skillCooldowns[sk.id] = getSkillMaxCooldown(sk.id);
    const rank = S.player.skillRanks[sk.id] || 1;
    const rankMult = 1 + (rank - 1) * 0.22;
    const spellMult = 1 + (S.player.computed.spellDmg || 0) / 100;
    const wpEl = getWeaponElement();

    const isPrimary = skillIndex === 0;
    const atkDur = isPrimary ? M.clamp(getSkillMaxCooldown(sk.id) * 0.86, 0.20, 0.34) : 0.30;
    S.player.attackDuration = atkDur;
    S.player.attackTimer = atkDur;
    S.player.attackPhase = 0;
    S.player.animState = isPrimary ? 'attack' : 'cast';
    S.player.anim.state = S.player.animState;
    S.player.anim.timer = atkDur;
    S.player.anim.swingProgress = 0;

    // Exact skill choreography metadata for combat animation state
    ensurePlayerAnimFields(S.player);
    const skillAnimDur = SKILL_ANIM_DURATIONS[sk.id] || (isPrimary ? 0.28 : 0.32);
    S.player.activeSkillId = sk.id;
    S.player.skillAnimDuration = skillAnimDur;
    S.player.skillAnimTimer = skillAnimDur;

    // Nightfall Repeater unique bonus venom bolt on LMB/RMB
    const maybeBonusVenomBolt = () => {
      if (hasUnique('nightfall_xbow')) {
        const { dmg } = rollPlayerDamage(0.65);
        spawnPlayerProjectile(S.player.x, S.player.z, aimAngle + M.randRange(-0.08, 0.08), 16.5, dmg, [0.28, 0.96, 0.44], 'poison', false, 0.34, 0.95);
      }
    };

    switch (sk.id) {
      // ==================== WARRIOR ====================
      case 'w_cleave': {
        // 3-hit melee cadence: 0 = forehand slash, 1 = backhand cleave, 2 = heavy overhead slam!
        const combo = S.player.comboResetTimer > 0 ? ((S.player.attackCombo + 1) % 3) : 0;
        S.player.attackCombo = combo;
        S.player.anim.comboStep = combo;
        S.player.comboResetTimer = 1.85;
        const isThird = combo === 2;
        const r = 3.0 + (isThird ? 0.72 : (combo === 1 ? 0.25 : 0)) + (rank - 1) * 0.15;
        SOA.Audio.play(isThird ? 'heavy_hit' : 'slash');
        // Swift burnished-ember steel glints (or weapon element tint): warm, crisp, never bloated white sheets
        const arcCol = wpEl ? elementColor(wpEl) : [1.0, 0.54, 0.16];
        addSlashArc(
          S.player.x, isThird ? 1.25 : (combo === 1 ? 1.02 : 1.12), S.player.z,
          aimAngle + (combo === 1 ? -0.14 : 0.08), r, arcCol,
          isThird ? Math.PI * 1.22 : Math.PI * 0.86, isThird ? 0.28 : 0.22
        );
        if (isThird) {
          addShake(0.24);
          const impX = S.player.x + Math.sin(aimAngle) * 1.7;
          const impZ = S.player.z + Math.cos(aimAngle) * 1.7;
          spawnAoE('ring', impX, impZ, 2.6, arcCol, 0.30);
          addDecal('scorch', impX, impZ, 1.35, [0.14, 0.07, 0.04], 0.48);
          burstParticles(impX, 0.5, impZ, arcCol, 14, 5.2, 0.42, 0.16, 9.5);
        }
        hitArcEnemies(S.player.x, S.player.z, aimAngle, r, isThird ? 1.95 : 1.55, rankMult * (isThird ? 1.45 : (combo === 1 ? 1.08 : 1.0)), wpEl, isThird);
        hitDestructiblesInRadius(S.player.x + Math.sin(aimAngle) * 1.5, S.player.z + Math.cos(aimAngle) * 1.5, 2.2);
        maybeBonusVenomBolt();
        break;
      }
      case 'w_whirlwind': {
        S.player.whirlwindTime = 1.15 + (rank - 1) * 0.15;
        S.player.whirlwindTick = 0;
        S.player.animState = 'whirlwind';
        S.player.anim.state = 'whirlwind';
        SOA.Audio.play('slash');
        addShake(0.15);
        break;
      }
      case 'w_leap': {
        const dist = Math.min(7.5, M.dist2D(S.player.x, S.player.z, tx, tz));
        const dest = W.resolveMovement(S.map, S.player.x, S.player.z, Math.sin(aimAngle) * dist, Math.cos(aimAngle) * dist, S.player.radius);
        const slamR = 3.8 + (rank - 1) * 0.3;
        // Takeoff dust burst, then launch a crisp 0.36s parabolic flight; slam resolves on landing
        burstParticles(S.player.x, 0.4, S.player.z, [0.75, 0.62, 0.42], 10, 3.2, 0.35, 0.22, 8);
        S.player.airborneSkill = 'w_leap';
        S.player.airborneDuration = 0.36;
        S.player.airborneTimer = 0.36;
        S.player.airborneStartX = S.player.x;
        S.player.airborneStartZ = S.player.z;
        S.player.airborneEndX = dest.x;
        S.player.airborneEndZ = dest.z;
        S.player.airborneY = 0;
        S.player.airbornePayload = { slamR, rankMult, wpEl };
        S.player.invulnTimer = Math.max(S.player.invulnTimer || 0, 0.36);
        S.player.vx = 0;
        S.player.vz = 0;
        S.player.moveTarget = null;
        break;
      }
      case 'w_warcry': {
        S.player.buffs.warcry = 7.0 + (rank - 1) * 0.8;
        SOA.Items.computePlayerStats(S.player);
        SOA.Audio.play('boss_roar', { volume: 0.7 });
        addShake(0.32);
        const r = 5.4;
        spawnAoE('ring', S.player.x, S.player.z, r, [1.0, 0.78, 0.28], 0.48);
        S.enemies.slice().forEach(en => {
          if (en.hp <= 0 || en.dead) return;
          const d = M.dist2D(S.player.x, S.player.z, en.x, en.z);
          if (d <= r) {
            const { dmg, isCrit } = rollPlayerDamage(0.9 * rankMult);
            damageEnemy(en, dmg, { isCrit });
            if (!en.isBoss) {
              const ka = M.angle2D(S.player.x, S.player.z, en.x, en.z);
              const kp = W.resolveMovement(S.map, en.x, en.z, Math.sin(ka) * 2.2, Math.cos(ka) * 2.2, en.radius);
              en.x = kp.x; en.z = kp.z;
            }
          }
        });
        toast('Shattering Roar! +40% Armor, +25% Attack Speed', '#ffd447');
        break;
      }
      case 'w_seismic': {
        SOA.Audio.play('fire');
        SOA.Audio.play('heavy_hit');
        addShake(0.45);
        for (let i = -1; i <= 1; i++) {
          const a = aimAngle + i * 0.26;
          const { dmg } = rollPlayerDamage(1.85 * rankMult);
          spawnPlayerProjectile(S.player.x, S.player.z, a, 12.5, dmg, [1.0, 0.42, 0.10], 'fire', true, 0.78, 0.75);
        }
        const sx = S.player.x + Math.sin(aimAngle) * 2.1;
        const sz = S.player.z + Math.cos(aimAngle) * 2.1;
        spawnAoE('ring', sx, sz, 3.2, [1.0, 0.42, 0.08], 0.36);
        addDecal('scorch', sx, sz, 2.1, [0.16, 0.05, 0.02], 0.62);
        burstParticles(sx, 0.5, sz, [1.0, 0.52, 0.12], 18, 5.8, 0.52, 0.18, -1.5);
        break;
      }
      case 'w_avatar': {
        S.player.buffs.avatar = 10.0 + (rank - 1) * 1.2;
        SOA.Items.computePlayerStats(S.player);
        SOA.Audio.play('level_up');
        addShake(0.48);
        spawnAoE('ring', S.player.x, S.player.z, 5.6, [1.0, 0.38, 0.08], 0.65);
        burstParticles(S.player.x, 1.0, S.player.z, [1.0, 0.48, 0.12], 28, 6.2, 0.75, 0.30, -2.0);
        toast('AVATAR OF ASH! +45% Damage, +15% Lifesteal', '#ff7b1c');
        break;
      }

      // ==================== ARCHER ====================
      case 'a_shot': {
        const combo = S.player.comboResetTimer > 0 ? ((S.player.attackCombo + 1) % 3) : 0;
        S.player.attackCombo = combo;
        S.player.anim.comboStep = combo;
        S.player.comboResetTimer = 1.85;
        const isThird = combo === 2;
        SOA.Audio.play('bow');
        const col = wpEl ? elementColor(wpEl) : [0.55, 1.0, 0.75];
        if (isThird) {
          [-0.08, 0.08].forEach(off => {
            const { dmg } = rollPlayerDamage(0.92 * rankMult);
            spawnPlayerProjectile(S.player.x, S.player.z, aimAngle + off, 19.5, dmg, col, wpEl, true, 0.34, 1.0);
          });
        } else {
          const { dmg } = rollPlayerDamage(1.05 * rankMult);
          spawnPlayerProjectile(S.player.x, S.player.z, aimAngle, 19.5, dmg, col, wpEl, false, 0.32, 1.0);
        }
        maybeBonusVenomBolt();
        break;
      }
      case 'a_volley': {
        SOA.Audio.play('frost');
        SOA.Audio.play('bow');
        const count = 5 + Math.floor((rank - 1) / 2) * 2;
        for (let i = 0; i < count; i++) {
          const off = (i - (count - 1) / 2) * 0.14;
          const { dmg } = rollPlayerDamage(1.0 * rankMult);
          spawnPlayerProjectile(S.player.x, S.player.z, aimAngle + off, 17.5, dmg, [0.42, 0.86, 1.0], 'frost', true, 0.36, 0.95);
        }
        maybeBonusVenomBolt();
        break;
      }
      case 'a_vault': {
        const originX = S.player.x, originZ = S.player.z;
        const dist = 5.4 * (1 + (S.player.computed.dodgeBonus || 0) / 100);
        const dest = W.resolveMovement(S.map, originX, originZ, Math.sin(aimAngle) * dist, Math.cos(aimAngle) * dist, S.player.radius);
        // Drop the caltrop poison pool at takeoff origin, then soar 0.26s to the landing spot
        S.player.airborneSkill = 'a_vault';
        S.player.airborneDuration = 0.26;
        S.player.airborneTimer = 0.26;
        S.player.airborneStartX = originX;
        S.player.airborneStartZ = originZ;
        S.player.airborneEndX = dest.x;
        S.player.airborneEndZ = dest.z;
        S.player.airborneY = 0;
        S.player.airbornePayload = null;
        S.player.invulnTimer = Math.max(S.player.invulnTimer || 0, 0.35);
        S.player.vx = 0;
        S.player.vz = 0;
        S.player.moveTarget = null;
        SOA.Audio.play('dodge');
        burstParticles(originX, 0.5, originZ, [0.38, 0.92, 0.65], 14, 4.2, 0.4, 0.2, 8);
        spawnAoE('poison_pool', originX, originZ, 3.0, [0.85, 0.32, 0.24], 3.2, { dmg: Math.round(S.player.computed.dmgMax * 0.48 * rankMult), el: 'poison' });
        break;
      }
      case 'a_rail': {
        SOA.Audio.play('lightning');
        SOA.Audio.play('bow');
        addShake(0.36);
        const endX = S.player.x + Math.sin(aimAngle) * 14;
        const endZ = S.player.z + Math.cos(aimAngle) * 14;
        addLightning(S.player.x, 1.15, S.player.z, endX, 1.15, endZ, [0.75, 0.90, 1.0], 0.32, 0.28);
        spawnForkedSkyLightning(S.player.x + Math.sin(aimAngle) * 6.5, S.player.z + Math.cos(aimAngle) * 6.5, [0.75, 0.90, 1.0]);
        S.enemies.slice().forEach(en => {
          if (en.hp <= 0 || en.dead) return;
          const d = pointToSegmentDist(en.x, en.z, S.player.x, S.player.z, endX, endZ);
          if (d <= en.radius + 0.85) {
            const { dmg, isCrit } = rollPlayerDamage(2.25 * rankMult);
            damageEnemy(en, dmg, { isCrit: isCrit || Math.random() < 0.35, element: 'lightning' });
          }
        });
        break;
      }
      case 'a_trap': {
        const d = Math.min(8.5, M.dist2D(S.player.x, S.player.z, tx, tz));
        const px = S.player.x + Math.sin(aimAngle) * d;
        const pz = S.player.z + Math.cos(aimAngle) * d;
        SOA.Audio.play('poison', { x: px, z: pz });
        spawnAoE('poison_pool', px, pz, 3.8 + (rank - 1) * 0.25, [0.22, 0.96, 0.48], 5.0, {
          dmg: Math.round(S.player.computed.dmgMax * 0.55 * rankMult), el: 'poison', root: true
        });
        // Crisp venom eruption: tight emerald shock ring + 16 slender venom droplets snapping radially outward (zero milky green cloud!)
        spawnAoE('ring', px, pz, 2.3, [0.24, 0.86, 0.42], 0.34);
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2 + M.randRange(-0.12, 0.12);
          const sx = Math.sin(a), sz = Math.cos(a);
          addParticle({
            x: px + sx * M.randRange(0.25, 0.55), y: M.randRange(0.42, 0.95), z: pz + sz * M.randRange(0.25, 0.55),
            vx: sx * M.randRange(5.4, 8.4), vy: M.randRange(0.55, 1.75), vz: sz * M.randRange(5.4, 8.4),
            color: k % 3 === 0 ? [0.62, 0.96, 0.40] : [0.24, 0.86, 0.42],
            size: M.randRange(0.085, 0.14), life: M.randRange(0.32, 0.48), alpha: 0.8, glow: true, additive: true, gravity: 0
          });
        }
        break;
      }
      case 'a_rain': {
        const d = Math.min(9.5, M.dist2D(S.player.x, S.player.z, tx, tz));
        const px = S.player.x + Math.sin(aimAngle) * d;
        const pz = S.player.z + Math.cos(aimAngle) * d;
        SOA.Audio.play('arcane', { x: px, z: pz });
        spawnAoE('rain', px, pz, 5.2, [0.46, 0.96, 0.78], 3.5, {
          dmg: Math.round(S.player.computed.dmgMax * 0.88 * rankMult), el: 'arcane'
        });
        toast('Rain of Starfire!', '#72ffca');
        break;
      }

      // ==================== MAGE ====================
      case 'm_bolt': {
        SOA.Audio.play('arcane');
        const col = wpEl ? elementColor(wpEl) : [0.58, 0.84, 1.0];
        const { dmg } = rollPlayerDamage(1.12 * rankMult * spellMult);
        spawnPlayerProjectile(S.player.x, S.player.z, aimAngle, 16.5, dmg, col, wpEl || 'arcane', false, 0.38, 1.25);
        // Elongated ice-blue/white frost streak burst along cast trajectory
        for (let k = 1; k <= 6; k++) {
          const d = k * 0.42;
          addParticle({
            x: S.player.x + Math.sin(aimAngle) * d, y: 1.15 + M.randRange(-0.08, 0.08), z: S.player.z + Math.cos(aimAngle) * d,
            vx: Math.sin(aimAngle) * (8.5 + k * 0.8), vy: M.randRange(-0.2, 0.3), vz: Math.cos(aimAngle) * (8.5 + k * 0.8),
            color: k % 2 === 0 ? [0.92, 0.98, 1.0] : [0.58, 0.88, 1.0],
            size: 0.10, life: 0.28 + k * 0.03, alpha: 0.9, glow: true, additive: true
          });
        }
        S.player.mp = Math.min(S.player.maxMp, S.player.mp + 4);
        maybeBonusVenomBolt();
        break;
      }
      case 'm_lightning': {
        SOA.Audio.play('lightning');
        addShake(0.28);
        const chains = 4 + rank;
        let hitSet = new Set();
        let curX = S.player.x, curZ = S.player.z;
        for (let c = 0; c < chains; c++) {
          let best = null, bestD = c === 0 ? 11.5 : 7.0;
          for (let i = 0; i < S.enemies.length; i++) {
            const en = S.enemies[i];
            if (!en || en.hp <= 0 || en.dead || hitSet.has(en.id)) continue;
            const d = c === 0 ? M.dist2D(tx, tz, en.x, en.z) : M.dist2D(curX, curZ, en.x, en.z);
            if (d < bestD && M.dist2D(S.player.x, S.player.z, en.x, en.z) < 13.5) {
              best = en; bestD = d;
            }
          }
          if (!best) {
            if (c === 0) spawnForkedSkyLightning(tx, tz, [0.75, 0.90, 1.0]);
            break;
          }
          hitSet.add(best.id);
          if (c === 0) {
            spawnForkedSkyLightning(best.x, best.z, [0.75, 0.90, 1.0]);
          } else {
            addLightning(curX, 1.1, curZ, best.x, 1.1, best.z, [0.72, 0.88, 1.0], 0.28, 0.22);
          }
          const { dmg, isCrit } = rollPlayerDamage(1.38 * rankMult * spellMult * Math.pow(0.92, c));
          damageEnemy(best, dmg, { isCrit, element: 'lightning' });
          curX = best.x; curZ = best.z;
        }
        break;
      }
      case 'm_blink': {
        const oldX = S.player.x, oldZ = S.player.z;
        const dist = Math.min(8.5, M.dist2D(oldX, oldZ, tx, tz));
        const dest = W.resolveMovement(S.map, oldX, oldZ, Math.sin(aimAngle) * dist, Math.cos(aimAngle) * dist, S.player.radius);
        burstParticles(oldX, 1.0, oldZ, [0.52, 0.72, 1.0], 14, 4.2, 0.45, 0.22, 0);
        S.player.x = dest.x; S.player.z = dest.z;
        S.player.invulnTimer = 0.25;
        SOA.Audio.play('arcane');
        spawnAoE('ring', dest.x, dest.z, 3.6, [0.58, 0.74, 1.0], 0.38);
        S.enemies.slice().forEach(en => {
          if (en.hp > 0 && !en.dead && M.dist2D(dest.x, dest.z, en.x, en.z) <= 3.6) {
            const { dmg, isCrit } = rollPlayerDamage(1.1 * rankMult * spellMult);
            damageEnemy(en, dmg, { isCrit, element: 'arcane' });
          }
        });
        break;
      }
      case 'm_frostnova': {
        const r = 5.4 + (rank - 1) * 0.35;
        SOA.Audio.play('frost');
        addShake(0.30);
        // D2R crystalline frost nova: translucent icy-cyan ring + low-alpha rime decal so flagstones & foes stay crystal clear
        spawnAoE('ring', S.player.x, S.player.z, r, [0.42, 0.84, 1.0], 0.36);
        addDecal('frost', S.player.x, S.player.z, r * 0.65, [0.32, 0.72, 1.0], 0.34);
        // 12 tiny crisp ice-spark motes spiraling off the caster (no milky white blob burst!)
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + M.randRange(-0.26, 0.26);
          const rr = M.randRange(0.18, 0.72);
          const motesize = M.randRange(0.06, 0.09);
          addParticle({
            x: S.player.x + Math.sin(a) * rr, y: M.randRange(0.5, 1.2), z: S.player.z + Math.cos(a) * rr,
            vx: Math.sin(a) * M.randRange(2.2, 4.8), vy: M.randRange(0.35, 1.25), vz: Math.cos(a) * M.randRange(2.2, 4.8),
            color: [0.55, 0.86, 1.0], size: motesize, life: M.randRange(0.26, 0.40), alpha: 0.65, glow: true, additive: true
          });
        }
        // 24 sleek radial crystalline ice shards screaming outward along the nova perimeter (slender 2-facet slivers, never round blobs)
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2 + M.randRange(-0.05, 0.05);
          const sx = Math.sin(a), sz = Math.cos(a);
          const rim = r * M.randRange(0.66, 0.94);
          const spd = M.randRange(10.2, 13.8);
          const shardLife = M.randRange(0.30, 0.42);
          const shardSize = M.randRange(0.075, 0.11);
          const shardY = M.randRange(0.28, 0.95);
          addParticle({
            x: S.player.x + sx * rim, y: shardY, z: S.player.z + sz * rim,
            vx: sx * spd, vy: M.randRange(-0.04, 0.20), vz: sz * spd,
            color: [0.65, 0.90, 1.0], size: shardSize, life: shardLife, alpha: 0.75, glow: true, additive: true
          });
          // Tapered trailing ice facet hugging the shard's tail so it reads as a razor crystal sliver
          addParticle({
            x: S.player.x + sx * (rim - 0.24), y: shardY + 0.05, z: S.player.z + sz * (rim - 0.24),
            vx: sx * spd, vy: M.randRange(-0.04, 0.14), vz: sz * spd,
            color: [0.46, 0.82, 1.0], size: shardSize * 0.58, life: shardLife * 0.82, alpha: 0.55, glow: true, additive: true
          });
        }
        S.enemies.slice().forEach(en => {
          if (en.hp > 0 && !en.dead && M.dist2D(S.player.x, S.player.z, en.x, en.z) <= r) {
            const { dmg, isCrit } = rollPlayerDamage(1.45 * rankMult * spellMult);
            damageEnemy(en, dmg, { isCrit, element: 'frost' });
            en.freezeTimer = Math.max(en.freezeTimer, en.isBoss ? 1.1 : 2.6);
          }
        });
        break;
      }
      case 'm_meteor': {
        const d = Math.min(10.5, M.dist2D(S.player.x, S.player.z, tx, tz));
        const px = S.player.x + Math.sin(aimAngle) * d;
        const pz = S.player.z + Math.cos(aimAngle) * d;
        SOA.Audio.play('fire');
        spawnAoE('meteor', px, pz, 4.6 + (rank - 1) * 0.25, [1.0, 0.36, 0.08], 0.68, {
          dmg: Math.round(S.player.computed.dmgMax * 2.8 * rankMult * spellMult), el: 'fire'
        });
        break;
      }
      case 'm_tempest': {
        S.player.buffs.tempest = 7.0 + (rank - 1) * 0.8;
        S.player.buffs.tempestTick = 0;
        SOA.Audio.play('level_up');
        addShake(0.38);
        spawnAoE('ring', S.player.x, S.player.z, 6.4, [0.52, 0.78, 1.0], 0.62);
        toast('ARCANE TEMPEST UNLEASHED!', '#7ab8ff');
        break;
      }
    }

    SOA.Events.emit('skill_used', { id: sk.id });
    return true;
  }

  function hitArcEnemies(x, z, angle, range, arcRad, dmgMult, element, heavy) {
    S.enemies.slice().forEach(en => {
      if (en.hp <= 0 || en.dead) return;
      const d = M.dist2D(x, z, en.x, en.z);
      if (d > range + en.radius) return;
      const ea = M.angle2D(x, z, en.x, en.z);
      let diff = ea - angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= arcRad * 0.5 || d < 1.35) {
        const { dmg, isCrit } = rollPlayerDamage(dmgMult);
        damageEnemy(en, dmg, { isCrit, element, heavy });
      }
    });
  }

  function hitDestructiblesInRadius(x, z, r) {
    if (!S.map || !S.map.props) return;
    for (let i = 0; i < S.map.props.length; i++) {
      const p = S.map.props[i];
      if (!p.destructible || p.broken) continue;
      if (M.dist2D(x, z, p.x, p.z) <= r + (p.radius || 0.4)) {
        breakProp(p);
      }
    }
  }

  function breakProp(p) {
    p.broken = true;
    p.destroyed = true;
    p.blocksMovement = false;
    SOA.Audio.play('break_prop', { x: p.x, z: p.z });
    burstParticles(p.x, 0.6, p.z, p.type === 'urn' ? [0.68, 0.62, 0.52] : [0.56, 0.36, 0.20], 10, 4.2, 0.5, 0.20, 12);
    if (Math.random() < 0.38) {
      spawnLootDrop(p.x, p.z, 'gold', M.randInt(8, 22) + S.floor * 6);
    } else if (Math.random() < 0.14) {
      spawnLootDrop(p.x, p.z, 'potion', Math.random() < 0.7 ? 'hp_potion' : 'mp_potion');
    }
  }

  function pointToSegmentDist(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const len2 = dx * dx + dz * dz || 1;
    const t = M.clamp(((px - x1) * dx + (pz - z1) * dz) / len2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  }

  // --------------------------------------------------------------------------
  // Interactables: NPCs, Chests, Shrines, Stairs, Waypoint, Town Portal
  // --------------------------------------------------------------------------
  function interactWith(target) {
    if (!target || !S.player) return;

    // Loot drop
    if (target.kind === 'item' || target.kind === 'gold' || target.kind === 'shards' || target.kind === 'potion') {
      pickupLoot(target.id !== undefined ? target.id : target);
      return;
    }

    // NPC
    if (target.role === 'blacksmith') {
      SOA.Audio.play('ui_click');
      S.activeModal = 'blacksmith';
      SOA.Events.emit('modal_change', 'blacksmith');
      return;
    }
    if (target.role === 'apothecary') {
      SOA.Audio.play('ui_click');
      S.activeModal = 'apothecary';
      SOA.Events.emit('modal_change', 'apothecary');
      return;
    }
    if (target.role === 'quests') {
      SOA.Audio.play('ui_click');
      S.activeModal = 'quests';
      SOA.Events.emit('modal_change', 'quests');
      return;
    }

    // Stash chest
    if (target.role === 'stash' || target.type === 'stash') {
      SOA.Audio.play('chest_open', { x: target.x, z: target.z });
      S.activeModal = 'stash';
      SOA.Events.emit('modal_change', 'stash');
      return;
    }

    // Dungeon Chest
    if (target.role === 'chest' && !target.opened) {
      if (target.type === 'cursed' && !target.triggered) {
        target.triggered = true;
        SOA.Audio.play('boss_roar', { volume: 0.65, x: target.x, z: target.z });
        addShake(0.35);
        toast('CURSED BLOOD CHEST! Slay the ambush!', '#ff5555');
        const pool = BIOME_POOLS[S.biomeId] || BIOME_POOLS.cathedral;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          const sx = target.x + Math.cos(a) * 3.0;
          const sz = target.z + Math.sin(a) * 3.0;
          if (W.isWalkable(S.map, sx, sz, 0.45)) {
            spawnEnemy(M.pick(pool), sx, sz, S.floor, { isElite: i === 0 });
            burstParticles(sx, 0.8, sz, [0.95, 0.18, 0.24], 12, 3.6, 0.5, 0.24, 2);
          }
        }
      }
      target.opened = true;
      S.player.statsSummary.chestsOpened++;
      SOA.Audio.play('chest_open', { x: target.x, z: target.z });
      const mf = (S.player.computed.magicFind || 0) + (target.type === 'gold' ? 60 : target.type === 'cursed' ? 110 : 15);
      const minR = target.type === 'cursed' ? 'epic' : target.type === 'gold' ? 'rare' : 'magic';
      spawnLootDrop(target.x, target.z, 'gold', M.randInt(35, 80) + S.floor * 32);
      spawnLootDrop(target.x, target.z, 'item', SOA.Items.generateItem(S.player.level, { magicFind: mf, minRarity: minR }));
      if (target.type === 'gold' || target.type === 'cursed') {
        spawnLootDrop(target.x, target.z, 'shards', target.type === 'cursed' ? 2 : 1);
      }
      updateQuestsOnEvent('chest', { biomeId: S.biomeId });
      return;
    }

    // Ancient Shrine
    if (target.type && !target.used && ['frenzy', 'healing', 'fortune', 'conduit'].includes(target.type)) {
      target.used = true;
      SOA.Audio.play('level_up', { volume: 0.75 });
      burstParticles(target.x, 1.2, target.z, target.color || [1, 0.8, 0.3], 22, 5.2, 0.65, 0.26, -1);
      if (target.type === 'healing') {
        S.player.hp = S.player.maxHp;
        S.player.mp = S.player.maxMp;
        toast('Healing Well! Health & Mana fully restored.', '#5eff96');
      } else if (target.type === 'frenzy') {
        S.player.buffs.frenzy = 25;
        SOA.Items.computePlayerStats(S.player);
        toast('Shrine of Frenzy! +45% Attack Speed, +40% Move Speed (25s)', '#ff7832');
      } else if (target.type === 'fortune') {
        S.player.buffs.fortune = 25;
        SOA.Items.computePlayerStats(S.player);
        toast('Shrine of Fortune! +100% Gold & Magic Find (25s)', '#ffd847');
      } else if (target.type === 'conduit') {
        S.player.buffs.conduit = 25;
        toast('Conduit Shrine! Sky lightning strikes nearby foes (25s)', '#6ec4ff');
      }
      return;
    }

    // Stairs / Waypoint / Town Portal
    if (target.interactType === 'stairs_down') {
      const nextFloor = Math.min(6, S.floor + 1);
      if (!S.unlockedFloors.includes(nextFloor)) S.unlockedFloors.push(nextFloor);
      travelToFloor(nextFloor);
    } else if (target.interactType === 'stairs_up') {
      travelToFloor(Math.max(0, S.floor - 1));
    } else if (target.interactType === 'waypoint') {
      SOA.Audio.play('portal', { volume: 0.7 });
      S.activeModal = 'waypoints';
      SOA.Events.emit('modal_change', 'waypoints');
    } else if (target.interactType === 'town_portal' && S.townPortal) {
      if (S.floor === 0) {
        const dest = S.townPortal.floor;
        const px = S.townPortal.x, pz = S.townPortal.z;
        S.townPortal = null;
        travelToFloor(dest, px, pz);
      } else {
        travelToFloor(0);
      }
    }
  }

  // Smart Interact / Loot Pickup (F key) — picks up nearest loot or interacts with nearest NPC/chest/shrine/portal/stairs within range
  function interactNearest(maxRange) {
    if (!S.player || S.mode !== 'playing' || S.activeModal || S.paused) return false;
    const range = maxRange || 3.8;
    const px = S.player.x, pz = S.player.z;
    let bestTarget = null;
    let bestScore = Infinity;

    const consider = (target, dist, priorityBias) => {
      if (dist > range) return;
      const score = dist + (priorityBias || 0);
      if (score < bestScore) {
        bestScore = score;
        bestTarget = target;
      }
    };

    // 1) Loot drops (slight priority boost so spamming F scoops loot first)
    for (let i = 0; i < S.lootDrops.length; i++) {
      const l = S.lootDrops[i];
      if (!l) continue;
      consider(l, M.dist2D(px, pz, l.x, l.z), -0.65);
    }
    // 2) Unopened chests & Town Stash
    for (let i = 0; i < S.chests.length; i++) {
      const c = S.chests[i];
      if (!c) continue;
      if (!c.opened || c.type === 'stash' || c.role === 'stash') {
        consider(c, M.dist2D(px, pz, c.x, c.z), -0.2);
      }
    }
    // 3) Unused Shrines
    for (let i = 0; i < S.shrines.length; i++) {
      const sh = S.shrines[i];
      if (sh && !sh.used) consider(sh, M.dist2D(px, pz, sh.x, sh.z), -0.2);
    }
    // 4) NPCs
    for (let i = 0; i < S.npcs.length; i++) {
      const n = S.npcs[i];
      if (n) consider(n, M.dist2D(px, pz, n.x, n.z), 0);
    }
    // 5) Stairs / Waypoint / Town Portal
    if (S.map) {
      if (S.map.stairsDown) {
        consider({ interactType: 'stairs_down', name: 'Descend', x: S.map.stairsDown.x, z: S.map.stairsDown.z }, M.dist2D(px, pz, S.map.stairsDown.x, S.map.stairsDown.z), 0.15);
      }
      if (S.map.stairsUp) {
        consider({ interactType: 'stairs_up', name: 'Ascend', x: S.map.stairsUp.x, z: S.map.stairsUp.z }, M.dist2D(px, pz, S.map.stairsUp.x, S.map.stairsUp.z), 0.15);
      }
      if (S.map.waypoint) {
        consider({ interactType: 'waypoint', name: 'Waypoint', x: S.map.waypoint.x, z: S.map.waypoint.z }, M.dist2D(px, pz, S.map.waypoint.x, S.map.waypoint.z), 0.1);
      }
      if (S.floor === 0 && S.townPortal && S.map.spawn) {
        const tpx = S.map.spawn.x + 2.5, tpz = S.map.spawn.z;
        consider({ interactType: 'town_portal', name: 'Town Portal', x: tpx, z: tpz }, M.dist2D(px, pz, tpx, tpz), 0.05);
      }
    }

    if (bestTarget) {
      interactWith(bestTarget);
      return true;
    }
    return false;
  }

  // --------------------------------------------------------------------------
  // Zone Travel & Town Portal
  // --------------------------------------------------------------------------
  function travelToFloor(floorIndex, customX, customZ) {
    const f = M.clamp(Math.floor(floorIndex || 0), 0, SOA.FLOOR_LIST.length - 1);
    if (!S.unlockedFloors.includes(f)) S.unlockedFloors.push(f);

    let map = floorCache[f];
    if (!map) {
      map = W.generateFloor(f);
      floorCache[f] = map;
      S.map = map;
      S.floor = f;
      S.biomeId = map.biomeId;
      populateFloorEnemies(map);
      floorCache[f]._enemies = S.enemies;
      floorCache[f]._loot = [];
    } else {
      S.map = map;
      S.floor = f;
      S.biomeId = map.biomeId;
      map._enemies = (map._enemies || []).filter(e => e && !e.dead && e.hp > 0);
      S.enemies = map._enemies;
    }

    S.dyingEnemies = [];
    S.props = map.props;
    S.npcs = map.npcs;
    S.chests = map.chests;
    S.shrines = map.shrines;
    S.decals = map.decals;
    S.lootDrops = map._loot || [];
    S.projectiles = [];
    S.aoeEffects = [];
    S.particles = [];
    S.lightningBolts = [];
    S.slashArcs = [];
    S.floatingTexts = [];
    S.bossActive = null;
    S.bossCameraScale = 1.0;
    syncBossAudioTheme(null);
    S.activeModal = null;
    if (S.mouse) {
      S.mouse.hoveredLoot = null;
      S.mouse.hoveredInteractable = null;
      S.mouse.hoveredEntity = null;
    }
    clearActiveTooltip();
    inputBuffer = null;

    if (S.player) {
      S.player.x = customX !== undefined ? customX : map.spawn.x;
      S.player.z = customZ !== undefined ? customZ : map.spawn.z;
      S.player.y = 0;
      S.player.airborneTimer = 0;
      S.player.airborneDuration = 0;
      S.player.airborneY = 0;
      S.player.airborneSkill = null;
      S.player.airborneStartX = S.player.x;
      S.player.airborneStartZ = S.player.z;
      S.player.airborneEndX = S.player.x;
      S.player.airborneEndZ = S.player.z;
      S.player.airbornePayload = null;
      S.player.prevRy = S.player.ry || 0;
      S.player.turnRate = 0;
      S.player.hitImpulse = 0;
      S.player.moveTarget = null;
      S.player.attackTarget = null;
      S.player.interactTarget = null;
      W.revealFog(map, S.player.x, S.player.z, 9);
      S.camera.x = S.player.x;
      S.camera.z = S.player.z;
      if (f === 0) {
        S.player.hp = S.player.maxHp;
        S.player.mp = S.player.maxMp;
      }
    }

    if (SOA.Renderer && typeof SOA.Renderer.rebuildMap === 'function') {
      SOA.Renderer.rebuildMap(map);
    }
    SOA.Audio.setBiomeAmbience(map.biomeId);
    SOA.Audio.play('portal', { volume: 0.65 });
    saveGame();
    SOA.Events.emit('zone_change', { floor: f, biomeId: map.biomeId });
  }

  function openTownPortal() {
    if (!S.player || S.mode !== 'playing') return false;
    if (S.floor === 0) {
      if (S.townPortal) {
        const tp = S.townPortal;
        S.townPortal = null;
        travelToFloor(tp.floor, tp.x, tp.z);
        return true;
      }
      toast('Already in Oakhaven Encampment.', '#cfd4dc');
      return false;
    }
    S.townPortal = { floor: S.floor, x: S.player.x, z: S.player.z };
    SOA.Audio.play('portal');
    toast('Town Portal opened! Returning to Oakhaven.', '#78c6ff');
    travelToFloor(0);
    return true;
  }

  function resurrectInTown() {
    if (!S.player) return;
    clearActiveTooltip();
    S.mode = 'playing';
    S.player.anim.state = 'idle';
    S.player.hp = S.player.maxHp;
    S.player.mp = S.player.maxMp;
    S.player.invulnTimer = 2.0;
    const loss = Math.round(S.player.gold * 0.08);
    if (loss > 0) S.player.gold = Math.max(0, S.player.gold - loss);
    travelToFloor(0);
    if (loss > 0) toast(`Resurrected in Oakhaven (-${loss}g).`, '#ffaa66');
  }

  // --------------------------------------------------------------------------
  // Potion Belt, Inventory, Forge, Merchant, Stash, Skills & Quests
  // --------------------------------------------------------------------------
  function useBeltSlot(index) {
    if (!S.player || S.mode !== 'playing') return false;
    const slot = S.player.belt[index];
    if (!slot || slot.qty <= 0) return false;
    const sub = slot.subtype;

    if (sub === 'hp_potion') {
      const heal = Math.round(S.player.maxHp * 0.45);
      S.player.hp = Math.min(S.player.maxHp, S.player.hp + heal);
      spawnFloatingText(S.player.x, 2.2, S.player.z, `+${heal} HP`, '#ff6666', 1.0);
      burstParticles(S.player.x, 1.0, S.player.z, [1.0, 0.2, 0.24], 10, 2.5, 0.45, 0.2, -2);
    } else if (sub === 'mp_potion') {
      const mana = Math.round(S.player.maxMp * 0.50);
      S.player.mp = Math.min(S.player.maxMp, S.player.mp + mana);
      spawnFloatingText(S.player.x, 2.2, S.player.z, `+${mana} MP`, '#66aaff', 1.0);
      burstParticles(S.player.x, 1.0, S.player.z, [0.28, 0.58, 1.0], 10, 2.5, 0.45, 0.2, -2);
    } else if (sub === 'rejuv_potion') {
      const heal = Math.round(S.player.maxHp * 0.65);
      const mana = Math.round(S.player.maxMp * 0.65);
      S.player.hp = Math.min(S.player.maxHp, S.player.hp + heal);
      S.player.mp = Math.min(S.player.maxMp, S.player.mp + mana);
      spawnFloatingText(S.player.x, 2.3, S.player.z, `+${heal} / +${mana}`, '#d87cff', 1.05);
    } else if (sub === 'elixir_power') {
      S.player.buffs.elixirPower = 45;
      SOA.Items.computePlayerStats(S.player);
      toast('Elixir of Fury active (45s)!', '#ff9944');
    } else if (sub === 'elixir_haste') {
      S.player.buffs.elixirHaste = 45;
      SOA.Items.computePlayerStats(S.player);
      toast('Elixir of Zephyr active (45s)!', '#44ffa8');
    } else if (sub === 'portal_scroll') {
      if (!openTownPortal()) return false;
    }

    if (sub !== 'portal_scroll') SOA.Audio.play('potion');
    slot.qty--;
    if (slot.qty <= 0) S.player.belt[index] = null;
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function equipItem(idOrIdx) {
    if (!S.player) return false;
    const idx = resolveInvIndex(S.player.inventory, idOrIdx);
    if (idx === -1) return false;
    const item = S.player.inventory[idx];
    if (!item) return false;

    if (item.slot === 'consumable') {
      if (!addConsumableToBelt(item.subtype, item.qty || 1)) {
        toast('Potion belt is full!', '#ff7a66');
        return false;
      }
      S.player.inventory.splice(idx, 1);
      SOA.Audio.play('potion');
      toast(`Added ${item.name} to belt`, '#6fffa0');
      saveGame();
      SOA.Events.emit('inventoryChanged');
      SOA.Events.emit('ui_refresh');
      return true;
    }

    const slot = item.slot;
    if (!slot || !SOA.SLOTS.includes(slot)) return false;

    const prev = S.player.equipped[slot] || null;
    S.player.equipped[slot] = item;
    if (prev) {
      // Swap cleanly in-place so the previous item stays in the clicked slot
      S.player.inventory[idx] = prev;
    } else {
      S.player.inventory.splice(idx, 1);
    }

    SOA.Items.computePlayerStats(S.player);
    S.player.hp = M.clamp(S.player.hp, 0, S.player.maxHp);
    S.player.mp = M.clamp(S.player.mp, 0, S.player.maxMp);
    syncHeroEquipmentVisuals(S.player, false);

    playEquipSfx(slot);
    const rCol = (SOA.RARITY[item.rarity] && SOA.RARITY[item.rarity].color) || '#f2d99b';
    toast(`Equipped ${item.name}`, rCol);
    saveGame();
    SOA.Events.emit('equipment_changed', { slot, item, previous: prev });
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function unequipSlot(slot) {
    if (!S.player || !slot || !S.player.equipped[slot]) return false;
    if (S.player.inventory.length >= MAX_INVENTORY) {
      toast('Inventory is full!', '#ff7a66');
      return false;
    }
    const item = S.player.equipped[slot];
    S.player.inventory.push(item);
    S.player.equipped[slot] = null;
    SOA.Items.computePlayerStats(S.player);
    S.player.hp = M.clamp(S.player.hp, 0, S.player.maxHp);
    S.player.mp = M.clamp(S.player.mp, 0, S.player.maxMp);
    syncHeroEquipmentVisuals(S.player, false);

    playEquipSfx(slot);
    toast(`Unequipped ${item.name}`, '#d6cbb6');
    saveGame();
    SOA.Events.emit('equipment_changed', { slot, item: null, previous: item });
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function dropItem(idOrIdx) {
    if (!S.player) return false;
    const idx = resolveInvIndex(S.player.inventory, idOrIdx);
    if (idx === -1) return false;
    const [item] = S.player.inventory.splice(idx, 1);
    spawnLootDrop(S.player.x, S.player.z, 'item', item);
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function salvageCommons() {
    if (!S.player) return 0;
    let totalGold = 0, totalShards = 0, count = 0;
    S.player.inventory = S.player.inventory.filter(it => {
      if (!it) return false;
      if (it.slot !== 'consumable' && (it.rarity === 'common' || it.rarity === 'magic')) {
        const sv = SOA.Items.getSalvageValue(it);
        totalGold += sv.gold;
        totalShards += sv.shards;
        count++;
        return false;
      }
      return true;
    });
    if (count > 0) {
      S.player.gold += totalGold;
      S.player.ashShards += totalShards;
      SOA.Audio.play('forge');
      toast(`Salvaged ${count} items: +${totalGold}g, +${totalShards} Ash Shards`, '#ffd857');
      saveGame();
      SOA.Events.emit('inventoryChanged');
      SOA.Events.emit('ui_refresh');
    } else {
      toast('No Common or Magic items to salvage.', '#c8c4bc');
    }
    return count;
  }

  function buyItem(merchant, idOrIdx) {
    const stock = S.merchantStock && S.merchantStock[merchant];
    if (!stock || !S.player) return false;
    const idx = resolveInvIndex(stock, idOrIdx);
    if (idx === -1) return false;
    const item = stock[idx];
    if (!item) return false;
    if (S.player.gold < item.value) {
      toast('Not enough Gold!', '#ff7a66');
      return false;
    }
    if (item.slot === 'consumable') {
      if (!addConsumableToBelt(item.subtype, 1)) {
        toast('Potion belt is full!', '#ff7a66');
        return false;
      }
      S.player.gold -= item.value;
      SOA.Audio.play('coin');
      toast(`Bought ${item.name}`, '#6fffa0');
      saveGame();
      SOA.Events.emit('inventoryChanged');
      SOA.Events.emit('ui_refresh');
      return true;
    }
    if (S.player.inventory.length >= MAX_INVENTORY) {
      toast('Inventory is full!', '#ff7a66');
      return false;
    }
    S.player.gold -= item.value;
    S.player.inventory.push(item);
    stock.splice(idx, 1);
    SOA.Audio.play('coin');
    toast(`Bought ${item.name}`, (SOA.RARITY[item.rarity] && SOA.RARITY[item.rarity].color) || '#ffd857');
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function sellItem(idOrIdx) {
    if (!S.player) return false;
    const idx = resolveInvIndex(S.player.inventory, idOrIdx);
    if (idx === -1) return false;
    const [item] = S.player.inventory.splice(idx, 1);
    const val = Math.max(5, Math.round((item.value || 15) * 0.45));
    S.player.gold += val;
    SOA.Audio.play('coin');
    toast(`Sold ${item.name} for ${val}g`, '#ffd857');
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function gambleItem(preferredSlot) {
    const cost = Math.round(180 + (S.player ? S.player.level * 65 : 0));
    if (!S.player || S.player.gold < cost) {
      toast(`Need ${cost} Gold to gamble!`, '#ff7a66');
      return null;
    }
    if (S.player.inventory.length >= MAX_INVENTORY) {
      toast('Inventory is full!', '#ff7a66');
      return null;
    }
    S.player.gold -= cost;
    const validSlot = (typeof preferredSlot === 'string' && SOA.SLOTS.includes(preferredSlot)) ? preferredSlot : undefined;
    const item = SOA.Items.generateItem(S.player.level + 1, {
      slot: validSlot,
      classId: S.player.classId,
      magicFind: 120,
      minRarity: 'rare'
    });
    S.player.inventory.push(item);
    SOA.Audio.play(item.rarity === 'legendary' ? 'legendary_drop' : 'forge');
    toast(`Forged Mystery Item: ${item.name}!`, SOA.RARITY[item.rarity]?.color || '#ffd857');
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return item;
  }

  function temperEquipped(slot) {
    const item = S.player && S.player.equipped[slot];
    if (!item) return false;
    if ((item.temper || 0) >= 10) {
      toast(`${item.name} is already at Max Temper (+10)!`, '#ffd857');
      return false;
    }
    const cost = SOA.Items.getTemperCost(item);
    if (S.player.gold < cost.gold || S.player.ashShards < cost.shards) {
      toast(`Need ${cost.gold}g and ${cost.shards} Ash Shards!`, '#ff7a66');
      return false;
    }
    S.player.gold -= cost.gold;
    S.player.ashShards -= cost.shards;
    SOA.Items.temperItem(item);
    SOA.Items.computePlayerStats(S.player);
    S.player.hp = M.clamp(S.player.hp, 0, S.player.maxHp);
    S.player.mp = M.clamp(S.player.mp, 0, S.player.maxMp);
    SOA.Audio.play('forge');
    toast(`Tempered ${item.name} to +${item.temper}!`, '#ffaa44');
    saveGame();
    SOA.Events.emit('equipment_changed', { slot, item });
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function reforgeEquipped(slot) {
    const item = S.player && S.player.equipped[slot];
    if (!item) return false;
    const cost = SOA.Items.getReforgeCost(item);
    if (S.player.gold < cost.gold || S.player.ashShards < cost.shards) {
      toast(`Need ${cost.gold}g and ${cost.shards} Ash Shards!`, '#ff7a66');
      return false;
    }
    S.player.gold -= cost.gold;
    S.player.ashShards -= cost.shards;
    SOA.Items.reforgeItem(item);
    SOA.Items.computePlayerStats(S.player);
    S.player.hp = M.clamp(S.player.hp, 0, S.player.maxHp);
    S.player.mp = M.clamp(S.player.mp, 0, S.player.maxMp);
    SOA.Audio.play('forge');
    toast(`Reforged into ${item.name}!`, '#c77dff');
    saveGame();
    SOA.Events.emit('equipment_changed', { slot, item });
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function moveToStash(idOrIdx) {
    if (!S.player) return false;
    if (S.stash.length >= MAX_STASH) {
      toast('Stash vault is full!', '#ff7a66');
      return false;
    }
    const idx = resolveInvIndex(S.player.inventory, idOrIdx);
    if (idx === -1) return false;
    const [item] = S.player.inventory.splice(idx, 1);
    S.stash.push(item);
    playEquipSfx(item.slot);
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function takeFromStash(idOrIdx) {
    if (!S.player) return false;
    if (S.player.inventory.length >= MAX_INVENTORY) {
      toast('Inventory is full!', '#ff7a66');
      return false;
    }
    const idx = resolveInvIndex(S.stash, idOrIdx);
    if (idx === -1) return false;
    const [item] = S.stash.splice(idx, 1);
    S.player.inventory.push(item);
    playEquipSfx(item.slot);
    saveGame();
    SOA.Events.emit('inventoryChanged');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function spendAttrPoint(attr) {
    if (!S.player || S.player.attrPoints <= 0) return false;
    if (!['str', 'dex', 'int', 'vit'].includes(attr)) return false;
    S.player.baseAttrs[attr] += 2;
    S.player.attrPoints--;
    SOA.Items.computePlayerStats(S.player);
    SOA.Audio.play('ui_click');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function upgradeSkill(skillId) {
    if (!S.player || S.player.skillPoints <= 0) return false;
    const cur = S.player.skillRanks[skillId] || 1;
    if (cur >= 5) return false;
    S.player.skillRanks[skillId] = cur + 1;
    S.player.skillPoints--;
    SOA.Audio.play('level_up', { volume: 0.45 });
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function upgradePassive(passiveId) {
    if (!S.player || S.player.skillPoints <= 0) return false;
    const cur = S.player.passiveRanks[passiveId] || 0;
    if (cur >= 5) return false;
    S.player.passiveRanks[passiveId] = cur + 1;
    S.player.skillPoints--;
    SOA.Items.computePlayerStats(S.player);
    SOA.Audio.play('ui_click');
    SOA.Events.emit('ui_refresh');
    return true;
  }

  function claimQuest(questId) {
    const q = S.quests.find(x => x.id === questId);
    if (!q || !q.completed || q.claimed || !S.player) return false;
    q.claimed = true;
    const r = q.reward || {};
    if (r.gold) S.player.gold += r.gold;
    if (r.shards) S.player.ashShards += r.shards;
    if (r.xp) grantXp(r.xp);
    if (r.itemOpts) {
      const it = SOA.Items.generateItem(S.player.level, r.itemOpts);
      if (!addItemToInventory(it)) spawnLootDrop(S.player.x, S.player.z, 'item', it);
    }
    SOA.Audio.play('quest_done');
    toast(`Claimed reward: ${q.rewardText}`, '#ffe45e');
    saveGame();
    SOA.Events.emit('ui_refresh');
    return true;
  }

  // --------------------------------------------------------------------------
  // Screen-Aligned Isometric Keyboard Movement Vector & Input Buffer Helpers
  // Camera eye sits at (+14.5, +17.8, +14.5) looking at target (0, 0.8, 0):
  //   Screen UP    = (-X, -Z) / sqrt(2)
  //   Screen DOWN  = (+X, +Z) / sqrt(2)
  //   Screen LEFT  = (-X, +Z) / sqrt(2)
  //   Screen RIGHT = (+X, -Z) / sqrt(2)
  // --------------------------------------------------------------------------
  function getKeyboardMoveVector() {
    const mode = getControlMode();
    const useWASD = mode === 'hybrid' || mode === 'wasd';
    let mx = 0, mz = 0;
    if (S.keys['ArrowUp']    || (useWASD && S.keys['KeyW'])) { mx -= INV_SQRT2; mz -= INV_SQRT2; }
    if (S.keys['ArrowDown']  || (useWASD && S.keys['KeyS'])) { mx += INV_SQRT2; mz += INV_SQRT2; }
    if (S.keys['ArrowLeft']  || (useWASD && S.keys['KeyA'])) { mx -= INV_SQRT2; mz += INV_SQRT2; }
    if (S.keys['ArrowRight'] || (useWASD && S.keys['KeyD'])) { mx += INV_SQRT2; mz -= INV_SQRT2; }
    const len = Math.hypot(mx, mz);
    if (len > 0.001) {
      return { x: mx / len, z: mz / len, active: true };
    }
    return { x: 0, z: 0, active: false };
  }

  function queueOrExecuteSkill(skillIndex, tx, tz) {
    const p = S.player;
    if (!p || S.mode !== 'playing' || S.activeModal || S.paused) return false;
    if (p.dodgeTimer <= 0 && useSkill(skillIndex, tx, tz)) {
      inputBuffer = null;
      return true;
    }
    const cls = SOA.CLASSES[p.classId];
    const sk = cls && cls.skills[skillIndex];
    if (!sk || p.mp < sk.mana) return false;
    const cd = getSkillCooldown(sk.id);
    if (p.dodgeTimer > 0 || cd <= INPUT_BUFFER_MS / 1000 || p.attackTimer > 0) {
      inputBuffer = {
        kind: 'skill',
        skillIndex,
        x: tx !== undefined ? tx : S.mouse.worldX,
        z: tz !== undefined ? tz : S.mouse.worldZ,
        expiresAt: performance.now() + INPUT_BUFFER_MS
      };
    }
    return false;
  }

  function queueOrExecuteDodge() {
    const p = S.player;
    if (!p || S.mode !== 'playing' || S.activeModal || S.paused) return false;
    if (triggerDodge()) {
      inputBuffer = null;
      return true;
    }
    if (p.dodgeCd <= INPUT_BUFFER_MS / 1000 || p.dodgeTimer > 0) {
      inputBuffer = {
        kind: 'dodge',
        expiresAt: performance.now() + INPUT_BUFFER_MS
      };
    }
    return false;
  }

  function playFootstepForPosition(x, z) {
    if (!S.map) return;
    const tx = Math.floor(x / (SOA.TILE_SIZE || 2.0));
    const tz = Math.floor(z / (SOA.TILE_SIZE || 2.0));
    const tile = W.getTile(S.map, tx, tz);
    let sfx = 'footstep_stone';
    let dustCol = [0.55, 0.52, 0.48];
    if (tile === SOA.TILES.GRASS) {
      sfx = 'footstep_grass';
      dustCol = [0.34, 0.48, 0.28];
    } else if (tile === SOA.TILES.WATER || S.biomeId === 'catacombs') {
      sfx = 'footstep_mud';
      dustCol = [0.24, 0.46, 0.34];
    } else if (S.biomeId === 'molten') {
      dustCol = [0.52, 0.34, 0.24];
    }
    playSfxSafe(sfx, null, { volume: 0.40 });
    if (Math.random() < 0.65) {
      addParticle({
        x: x + M.randRange(-0.18, 0.18),
        y: 0.12,
        z: z + M.randRange(-0.18, 0.18),
        vx: M.randRange(-0.45, 0.45),
        vy: M.randRange(0.4, 1.0),
        vz: M.randRange(-0.45, 0.45),
        size: M.randRange(0.08, 0.14),
        color: dustCol,
        alpha: 0.34,
        life: 0.28,
        gravity: 2.2,
        glow: false,
        additive: false
      });
    }
  }

  // --------------------------------------------------------------------------
  // Update Loops (Player, Enemies, Bosses, Projectiles, AoEs, Particles, Loot)
  // --------------------------------------------------------------------------
  function computePlayerTurnRate(p, prevRy, dt) {
    const delta = shortestAngleDiff(prevRy, p.ry || 0);
    const rawTurn = M.clamp(delta / Math.max(0.001, dt), -12, 12);
    p.turnRate = M.lerp(p.turnRate || 0, rawTurn, 1 - Math.exp(-14 * dt));
    p.prevRy = p.ry || 0;
  }

  function updatePlayer(dt) {
    const p = S.player;
    if (!p || p.hp <= 0) return;
    ensurePlayerAnimFields(p);

    const prevX = p.x, prevZ = p.z;
    const prevRy = p.prevRy;

    // Cooldowns & timers
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.dodgeCd > 0) p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    if (p.anim.hitFlash > 0) p.anim.hitFlash = Math.max(0, p.anim.hitFlash - dt);
    if (p.hitFlinch > 0) p.hitFlinch = Math.max(0, p.hitFlinch - dt * 5.2);
    if (p.skillAnimTimer > 0) p.skillAnimTimer = Math.max(0, p.skillAnimTimer - dt);
    if (p.hitImpulse > 0) {
      p.hitImpulse *= Math.exp(-7.5 * dt);
      if (p.hitImpulse < 0.01) p.hitImpulse = 0;
    }
    if (p.hitstopTimer > 0) p.hitstopTimer = Math.max(0, p.hitstopTimer - dt);
    if (p.comboResetTimer > 0) {
      p.comboResetTimer = Math.max(0, p.comboResetTimer - dt);
      if (p.comboResetTimer === 0) {
        p.attackCombo = 0;
        p.anim.comboStep = 0;
      }
    }
    if (p.attackTimer > 0) {
      p.attackTimer = Math.max(0, p.attackTimer - dt);
      const dur = p.attackDuration || 0.28;
      p.attackPhase = M.clamp(1 - p.attackTimer / dur, 0, 1);
      p.anim.timer = p.attackTimer;
      p.anim.swingProgress = p.attackTimer > 0 ? p.attackPhase : 0;
    } else {
      p.attackPhase = 0;
      p.anim.timer = 0;
      p.anim.swingProgress = 0;
    }
    for (const k of Object.keys(p.skillCooldowns)) {
      if (p.skillCooldowns[k] > 0) p.skillCooldowns[k] = Math.max(0, p.skillCooldowns[k] - dt);
    }

    // Parabolic airborne skill flight (Warrior Leap Slam / Archer Shadow Vault)
    if (p.airborneTimer > 0) {
      const airDur = Math.max(0.001, p.airborneDuration || 0.3);
      p.airborneTimer = Math.max(0, p.airborneTimer - dt);
      const airT = M.clamp(1 - p.airborneTimer / airDur, 0, 1);
      const arcPeak = p.airborneSkill === 'a_vault' ? 1.45 : 2.65;
      p.x = M.lerp(p.airborneStartX, p.airborneEndX, airT);
      p.z = M.lerp(p.airborneStartZ, p.airborneEndZ, airT);
      p.airborneY = Math.sin(airT * Math.PI) * arcPeak;
      p.y = p.airborneY;
      p.vx = (p.x - prevX) / Math.max(0.001, dt);
      p.vz = (p.z - prevZ) / Math.max(0.001, dt);
      p.moving = true;
      p.moveSpeedNorm = 1.0;
      p.animState = 'airborne';
      p.anim.state = 'airborne';
      if (p.airborneTimer > 0) {
        computePlayerTurnRate(p, prevRy, dt);
        return;
      }

      // Touched down: resolve the exact landing skill effect and arc payload
      const landedSkill = p.airborneSkill;
      const payload = p.airbornePayload || {};
      p.x = p.airborneEndX;
      p.z = p.airborneEndZ;
      p.y = 0;
      p.airborneY = 0;
      p.airborneTimer = 0;
      p.airborneDuration = 0;
      p.airborneSkill = null;
      p.airbornePayload = null;
      p.moving = false;
      p.moveSpeedNorm = 0;
      p.vx = 0;
      p.vz = 0;
      if (landedSkill === 'w_leap') {
        const wRank = (p.skillRanks && p.skillRanks.w_leap) || 1;
        const rankMult = payload.rankMult !== undefined ? payload.rankMult : (1 + (wRank - 1) * 0.22);
        const slamR = payload.slamR || (3.8 + (wRank - 1) * 0.3);
        const wpEl = payload.wpEl !== undefined ? payload.wpEl : getWeaponElement();
        SOA.Audio.play('heavy_hit');
        addShake(0.42);
        spawnAoE('ring', p.x, p.z, slamR, wpEl ? elementColor(wpEl) : [1.0, 0.56, 0.20], 0.42);
        addDecal('scorch', p.x, p.z, slamR * 0.55, [0.16, 0.10, 0.06], 0.45);
        burstParticles(p.x, 0.3, p.z, [1.0, 0.58, 0.22], 18, 5.5, 0.55, 0.26, 10);
        burstParticles(p.x, 0.25, p.z, [0.78, 0.68, 0.52], 10, 3.8, 0.40, 0.22, 9);
        p.hitstopTimer = Math.max(p.hitstopTimer || 0, 0.035);
        S.enemies.slice().forEach(en => {
          if (en.hp > 0 && !en.dead && M.dist2D(p.x, p.z, en.x, en.z) <= slamR) {
            const { dmg, isCrit } = rollPlayerDamage(1.65 * rankMult);
            damageEnemy(en, dmg, { isCrit, element: wpEl, heavy: true });
            en.stunTimer = Math.max(en.stunTimer, 1.8);
          }
        });
        hitDestructiblesInRadius(p.x, p.z, slamR);
      } else if (landedSkill === 'a_vault') {
        p.invulnTimer = Math.max(p.invulnTimer || 0, 0.35);
        burstParticles(p.x, 0.35, p.z, [0.74, 0.68, 0.56], 12, 3.0, 0.34, 0.20, 8);
      }
      W.revealFog(S.map, p.x, p.z, 9);
      computePlayerTurnRate(p, prevRy, dt);
      if (p.skillAnimTimer <= 0 && p.whirlwindTime <= 0) p.activeSkillId = null;
      p.animState = 'idle';
      p.anim.state = 'idle';
      return;
    }

    // Track cursor aim angle smoothly
    p.aimAngle = M.angle2D(p.x, p.z, S.mouse.worldX, S.mouse.worldZ);

    // Buff decay
    let recompute = false;
    for (const bk of ['warcry', 'avatar', 'frenzy', 'fortune', 'conduit', 'elixirPower', 'elixirHaste', 'tempest', 'phoenixCd']) {
      if (p.buffs[bk] > 0) {
        p.buffs[bk] = Math.max(0, p.buffs[bk] - dt);
        if (p.buffs[bk] === 0 && ['warcry', 'avatar', 'frenzy', 'fortune', 'elixirPower', 'elixirHaste'].includes(bk)) {
          recompute = true;
        }
      }
    }
    if (recompute) SOA.Items.computePlayerStats(p);

    // Passive mana regen & town hp regen
    p.mp = Math.min(p.maxMp, p.mp + (p.computed.manaRegen || 6) * dt);
    if (S.floor === 0) {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.14 * dt);
    }

    // Active Whirlwind spin
    if (p.whirlwindTime > 0) {
      p.whirlwindTime = Math.max(0, p.whirlwindTime - dt);
      p.whirlwindTick -= dt;
      p.ry += dt * 18;
      if (p.whirlwindTick <= 0) {
        p.whirlwindTick = 0.22;
        SOA.Audio.play('slash');
        const wwEl = getWeaponElement();
        addSlashArc(p.x, 1.05, p.z, p.ry, 3.2, wwEl ? elementColor(wwEl) : [1.0, 0.54, 0.16], Math.PI * 1.4, 0.22);
        S.enemies.slice().forEach(en => {
          if (en.hp > 0 && !en.dead && M.dist2D(p.x, p.z, en.x, en.z) <= 3.3 + en.radius) {
            const { dmg, isCrit } = rollPlayerDamage(0.88);
            damageEnemy(en, dmg, { isCrit, element: getWeaponElement() });
          }
        });
        hitDestructiblesInRadius(p.x, p.z, 3.0);
      }
    }

    // Active Arcane Tempest
    if (p.buffs.tempest > 0) {
      p.buffs.tempestTick = (p.buffs.tempestTick || 0) - dt;
      if (p.buffs.tempestTick <= 0) {
        p.buffs.tempestTick = 0.42;
        const targets = S.enemies.filter(e => e.hp > 0 && !e.dead && M.dist2D(p.x, p.z, e.x, e.z) <= 8.5);
        if (targets.length > 0) {
          const t = M.pick(targets);
          addLightning(t.x, 11, t.z, t.x, 0.7, t.z, [0.55, 0.84, 1.0], 0.22, 0.24);
          SOA.Audio.play('lightning', { volume: 0.65 });
          const { dmg, isCrit } = rollPlayerDamage(1.15);
          damageEnemy(t, dmg, { isCrit, element: Math.random() < 0.5 ? 'lightning' : 'fire' });
        }
      }
    }

    // Conduit Shrine auto-zap
    if (p.buffs.conduit > 0) {
      conduitTickTimer -= dt;
      if (conduitTickTimer <= 0) {
        conduitTickTimer = 0.55;
        const near = S.enemies.filter(e => e.hp > 0 && !e.dead && M.dist2D(p.x, p.z, e.x, e.z) <= 7.5);
        if (near.length > 0) {
          const t = M.pick(near);
          addLightning(p.x, 1.5, p.z, t.x, 1.0, t.z, [0.46, 0.86, 1.0], 0.22, 0.24);
          damageEnemy(t, p.computed.dmgMax * 1.35, { element: 'lightning', isProc: true });
        }
      }
    }

    // Helm of the Horned Lord / Avatar of Ash fire aura
    if (hasUnique('helm_diablo') || p.buffs.avatar > 0) {
      auraTickTimer -= dt;
      if (auraTickTimer <= 0) {
        auraTickTimer = 0.75;
        const burn = Math.max(8, Math.round(p.computed.dmgMax * 0.42));
        S.enemies.forEach(e => {
          if (e.hp > 0 && !e.dead && M.dist2D(p.x, p.z, e.x, e.z) <= 4.0) {
            damageEnemy(e, burn, { element: 'fire', isDot: true, silent: true });
          }
        });
        addParticle({ x: p.x + M.randRange(-1.4, 1.4), y: 0.4, z: p.z + M.randRange(-1.4, 1.4), vy: 2.2, color: [1, 0.44, 0.1], size: 0.22, life: 0.4 });
      }
    }

    // Dodge roll override
    if (p.dodgeTimer > 0) {
      p.dodgeTimer = Math.max(0, p.dodgeTimer - dt);
      const dur = p.dodgeDuration || 0.24;
      p.dodgeRollProgress = M.clamp(1 - p.dodgeTimer / dur, 0, 1);
      const spd = 16.5 * (1 + (p.computed.dodgeBonus || 0) / 100);
      const res = W.resolveMovement(S.map, p.x, p.z, p.dodgeDx * spd * dt, p.dodgeDz * spd * dt, p.radius);
      p.x = res.x; p.z = res.z;
      p.vx = (p.x - prevX) / Math.max(0.001, dt);
      p.vz = (p.z - prevZ) / Math.max(0.001, dt);
      p.moving = true;
      p.moveSpeedNorm = 1.0;
      p.animState = 'dodge';
      p.anim.state = 'dodge';
      if (Math.random() < 0.75) {
        addParticle({ x: p.x, y: 0.5, z: p.z, color: [0.8, 0.86, 0.96], size: 0.24, life: 0.24, alpha: 0.45 });
      }
      W.revealFog(S.map, p.x, p.z, 9);
      computePlayerTurnRate(p, prevRy, dt);
      if (p.skillAnimTimer <= 0 && p.whirlwindTime <= 0) p.activeSkillId = null;
      return;
    } else {
      p.dodgeRollProgress = 0;
    }

    // Drain 180ms input buffer on frame 0 of recovery!
    if (inputBuffer) {
      if (performance.now() > inputBuffer.expiresAt) {
        inputBuffer = null;
      } else if (inputBuffer.kind === 'dodge') {
        if (triggerDodge()) {
          inputBuffer = null;
          return;
        }
      } else if (inputBuffer.kind === 'skill') {
        const useLiveAim = !S.settings || S.settings.smartCast !== false;
        const bx = useLiveAim ? S.mouse.worldX : inputBuffer.x;
        const bz = useLiveAim ? S.mouse.worldZ : inputBuffer.z;
        if (useSkill(inputBuffer.skillIndex, bx, bz)) {
          inputBuffer = null;
        }
      }
    }

    const mode = getControlMode();
    const kb = getKeyboardMoveVector();
    let mx = kb.x, mz = kb.z;

    const forceAttack = !!(S.keys['ShiftLeft'] || S.keys['ShiftRight'] || (mode === 'classic' && S.keys['KeyA']));

    if (S.mouse.downLeft && !S.activeModal && !S.paused) {
      if (mode === 'wasd') {
        // Twin-stick WASD mode: LMB always attacks toward cursor without walking (except interacting in safe town)
        if (!forceAttack && S.floor === 0 && (S.mouse.hoveredInteractable || S.mouse.hoveredLoot)) {
          p.interactTarget = S.mouse.hoveredLoot || S.mouse.hoveredInteractable;
          p.attackTarget = null;
        } else {
          p.moveTarget = null;
          p.attackTarget = null;
          p.interactTarget = null;
          queueOrExecuteSkill(0, S.mouse.worldX, S.mouse.worldZ);
        }
      } else {
        // Hybrid & Classic modes: seamless click/hold LMB
        if (forceAttack) {
          p.moveTarget = null;
          p.attackTarget = null;
          p.interactTarget = null;
          queueOrExecuteSkill(0, S.mouse.worldX, S.mouse.worldZ);
        } else if (S.mouse.hoveredEntity) {
          p.attackTarget = S.mouse.hoveredEntity;
          p.interactTarget = null;
          p.moveTarget = null;
        } else if (S.mouse.hoveredLoot) {
          p.interactTarget = S.mouse.hoveredLoot;
          p.attackTarget = null;
        } else if (S.mouse.hoveredInteractable) {
          p.interactTarget = S.mouse.hoveredInteractable;
          p.attackTarget = null;
        } else if (!kb.active) {
          p.moveTarget = { x: S.mouse.worldX, z: S.mouse.worldZ };
          p.attackTarget = null;
          p.interactTarget = null;
        }
      }
    }

    if (S.mouse.downRight && !S.activeModal && !S.paused) {
      queueOrExecuteSkill(1, S.mouse.worldX, S.mouse.worldZ);
    }

    // WASD / Arrow movement immediately overrides click-to-move smoothly
    if (kb.active) {
      p.moveTarget = null;
      p.attackTarget = null;
      p.interactTarget = null;
    }

    // Process interact target
    if (p.interactTarget) {
      const it = p.interactTarget;
      const dist = M.dist2D(p.x, p.z, it.x, it.z);
      if (dist <= 2.45) {
        p.interactTarget = null;
        p.moveTarget = null;
        interactWith(it);
      } else if (mode !== 'wasd' || S.floor === 0) {
        p.moveTarget = { x: it.x, z: it.z };
      } else {
        p.interactTarget = null;
      }
    }

    // Process attack target (pursue into range & attack)
    if (p.attackTarget) {
      const en = p.attackTarget;
      if (!en || en.hp <= 0 || en.dead || !S.enemies.includes(en)) {
        p.attackTarget = null;
      } else {
        const atkRange = S.player.classId === 'warrior' ? 2.75 + en.radius : 8.8;
        const d = M.dist2D(p.x, p.z, en.x, en.z);
        if (d <= atkRange) {
          p.moveTarget = null;
          queueOrExecuteSkill(0, en.x, en.z);
        } else {
          p.moveTarget = { x: en.x, z: en.z };
        }
      }
    }

    // If a skill launched us airborne this frame (w_leap / a_vault), hand off to flight next frame
    if (p.airborneTimer > 0) {
      p.vx = 0;
      p.vz = 0;
      p.moving = true;
      p.moveSpeedNorm = 1.0;
      p.animState = 'airborne';
      p.anim.state = 'airborne';
      computePlayerTurnRate(p, prevRy, dt);
      return;
    }

    // Resolve click-to-move direction when keyboard isn't steering
    if (!kb.active && p.moveTarget) {
      const dx = p.moveTarget.x - p.x;
      const dz = p.moveTarget.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.30) {
        mx = dx / d;
        mz = dz / d;
      } else {
        p.moveTarget = null;
      }
    }

    const maxSpd = p.computed.worldMoveSpeed || 6.4;
    if (mx !== 0 || mz !== 0) {
      const res = W.resolveMovement(S.map, p.x, p.z, mx * maxSpd * dt, mz * maxSpd * dt, p.radius);
      p.x = res.x; p.z = res.z;
      if (p.whirlwindTime <= 0 && p.attackTimer <= 0) {
        const targetAng = Math.atan2(mx, mz);
        const turnDiff = shortestAngleDiff(p.ry, targetAng);
        p.ry += turnDiff * Math.min(1, dt * 18);
      }
      W.revealFog(S.map, p.x, p.z, 9);
    }

    // Compute smooth displacement telemetry & animation state
    const dispX = p.x - prevX;
    const dispZ = p.z - prevZ;
    const stepDist = Math.hypot(p.x - prevX, p.z - prevZ);
    p.strideDist = (p.strideDist || 0) + stepDist;
    const actualSpd = Math.hypot(dispX, dispZ) / Math.max(0.001, dt);
    p.vx = dispX / Math.max(0.001, dt);
    p.vz = dispZ / Math.max(0.001, dt);
    const targetNorm = M.clamp(actualSpd / Math.max(1.0, maxSpd), 0, 1);
    p.moveSpeedNorm = M.lerp(p.moveSpeedNorm, targetNorm, 1 - Math.exp(-16 * dt));
    p.moving = p.moveSpeedNorm > 0.08;

    if (p.moveSpeedNorm > 0.04) {
      p.walkPhase += dt * actualSpd * 1.45;
      p.anim.runCycle = p.walkPhase;
      const stepIdx = Math.floor(p.walkPhase / Math.PI);
      if (p.moveSpeedNorm > 0.25 && stepIdx !== p._lastStepIndex) {
        p._lastStepIndex = stepIdx;
        playFootstepForPosition(p.x, p.z);
      }
    }

    // Smooth torso twist toward mouse aim during combat / twin-stick aiming
    const twistTarget = (p.whirlwindTime <= 0 && (p.attackTimer > 0 || mode === 'wasd' || S.mouse.hoveredEntity))
      ? M.clamp(shortestAngleDiff(p.ry, p.aimAngle), -0.65, 0.65)
      : 0;
    p.torsoTwist = M.lerp(p.torsoTwist, twistTarget, 1 - Math.exp(-14 * dt));

    // Authoritative animState synced to p.anim.state
    if (p.whirlwindTime > 0) {
      p.animState = 'whirlwind';
    } else if (p.attackTimer > 0) {
      p.animState = p.anim.state === 'cast' ? 'cast' : 'attack';
    } else if (p.hitFlinch > 0.55 && !p.moving) {
      p.animState = 'hit';
    } else if (p.moving) {
      p.animState = 'run';
    } else {
      p.animState = 'idle';
    }
    p.anim.state = p.animState;

    // Smooth angular turn velocity for animation lean/twist
    computePlayerTurnRate(p, prevRy, dt);

    // Clear active skill once its animation arc ends (unless channeling whirlwind / airborne)
    if (p.skillAnimTimer <= 0 && p.whirlwindTime <= 0 && p.airborneTimer <= 0) {
      p.activeSkillId = null;
    }
  }

  function updateEnemies(dt) {
    const p = S.player;
    if (!p) return;
    S.bossActive = null;

    const syncEnemyKinematics = (en, prevX, prevZ) => {
      const dx = en.x - prevX;
      const dz = en.z - prevZ;
      en.strideDist = (en.strideDist || 0) + Math.hypot(dx, dz);
      const invDt = 1 / Math.max(0.001, dt);
      const k = 1 - Math.exp(-16 * dt);
      en.vx = M.lerp(en.vx || 0, dx * invDt, k);
      en.vz = M.lerp(en.vz || 0, dz * invDt, k);
    };

    for (let i = S.enemies.length - 1; i >= 0; i--) {
      const en = S.enemies[i];
      if (!en) {
        S.enemies.splice(i, 1);
        continue;
      }

      // Smooth 1.4s death collapse animation for slain enemies
      if (en.dead || en.dying || en.hp <= 0) {
        en.windupTimer = 0;
        en.telegraphGlint = 0;
        en.dead = true;
        en.dying = true;
        en.deathTime = (en.deathTime || 0) + dt;
        en.deathProgress = M.clamp(en.deathTime / 1.4, 0, 1);
        en.y = -en.deathProgress * 0.22;
        en.animState = 'dead';
        if (en.anim) en.anim.state = 'dead';
        en.hitFlinch = Math.max(0, (en.hitFlinch || 0) - dt * 4);
        en.hitFlash = Math.max(0, (en.hitFlash || 0) - dt);
        if (en.deathTime >= 1.4) {
          S.enemies.splice(i, 1);
          if (Array.isArray(S.dyingEnemies)) {
            const di = S.dyingEnemies.indexOf(en);
            if (di !== -1) S.dyingEnemies.splice(di, 1);
          }
        }
        continue;
      }

      const prevX = en.x, prevZ = en.z;
      if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - dt);
      if (en.anim && en.anim.hitFlash > 0) en.anim.hitFlash = Math.max(0, en.anim.hitFlash - dt);
      if (en.hitFlinch > 0) en.hitFlinch = Math.max(0, en.hitFlinch - dt * 5.0);
      if (en.hitImpulse > 0) {
        en.hitImpulse *= Math.exp(-7.5 * dt);
        if (en.hitImpulse < 0.01) en.hitImpulse = 0;
      }
      if (en.attackStrikeTimer > 0) en.attackStrikeTimer = Math.max(0, en.attackStrikeTimer - dt);
      if (en.attackRecoveryTimer > 0) en.attackRecoveryTimer = Math.max(0, en.attackRecoveryTimer - dt);
      // 3-stage attack animation: strike leads into recovery, driving swingProgress 0 -> 1 smoothly
      let strikeSwing = 0;
      if (en.attackStrikeTimer > 0) {
        const sDur = Math.max(0.01, en.attackStrikeDuration || 0.22);
        strikeSwing = 0.60 * (1 - en.attackStrikeTimer / sDur);
      } else if (en.attackRecoveryTimer > 0) {
        strikeSwing = 0.60 + 0.40 * (1 - en.attackRecoveryTimer / 0.26);
      }
      const strikeActive = en.attackStrikeTimer > 0 || en.attackRecoveryTimer > 0;
      if (en.attackTimer > 0) {
        en.attackTimer = Math.max(0, en.attackTimer - dt);
        const adur = en.attackDuration || 0.34;
        en.attackPhase = M.clamp(1 - en.attackTimer / adur, 0, 1);
        if (en.anim) en.anim.swingProgress = strikeActive ? M.clamp(strikeSwing, 0, 1) : (en.attackTimer > 0 ? en.attackPhase : 0);
      } else {
        en.attackPhase = 0;
        if (en.anim) en.anim.swingProgress = strikeActive ? M.clamp(strikeSwing, 0, 1) : 0;
      }

      // DoTs (Burn / Poison)
      en.dotTick += dt;
      if (en.dotTick >= 0.55) {
        en.dotTick = 0;
        if (en.burnTimer > 0) {
          en.burnTimer -= 0.55;
          damageEnemy(en, en.burnDmg, { element: 'fire', isDot: true, silent: true });
          if (en.hp <= 0 || en.dead) continue;
        }
        if (en.poisonTimer > 0) {
          en.poisonTimer -= 0.55;
          damageEnemy(en, en.poisonDmg, { element: 'poison', isDot: true, silent: true });
          if (en.hp <= 0 || en.dead) continue;
        }
      }

      if (en.isBoss && SOA.BossAI && SOA.BossAI.updateBoss) {
        const bDist = M.dist2D(en.x, en.z, p.x, p.z);
        if (bDist <= 22) S.bossActive = en;
        if (SOA.BossAI.updateBoss(en, dt, {
          damagePlayer,
          spawnParticles: addParticle,
          spawnFloatingText,
          spawnDecal: addDecal,
          spawnSlashArc: addSlashArc,
          spawnLightning: addLightning,
          addCameraShake: addShake,
          spawnMinion: spawnEnemy,
          toast,
          clampToWalkable: (x, z, r) => W.resolveMovement(S.map, x, z, 0, 0, r)
        })) {
          syncEnemyKinematics(en, prevX, prevZ);
          continue;
        }
      }

      if (en.stunTimer > 0) {
        en.windupTimer = 0;
        en.telegraphGlint = 0;
        en.stunTimer -= dt;
        en.moving = false;
        en.moveSpeedNorm = M.lerp(en.moveSpeedNorm || 0, 0, 1 - Math.exp(-12 * dt));
        syncEnemyKinematics(en, prevX, prevZ);
        en.animState = 'hit';
        if (en.anim) en.anim.state = 'hit';
        continue;
      }
      if (en.freezeTimer > 0) {
        en.windupTimer = 0;
        en.telegraphGlint = 0;
        en.freezeTimer -= dt;
        en.moving = false;
        en.moveSpeedNorm = 0;
        syncEnemyKinematics(en, prevX, prevZ);
        continue;
      }
      if (en.chillTimer > 0) en.chillTimer -= dt;
      if (en.rootTimer > 0) en.rootTimer -= dt;

      const dist = M.dist2D(en.x, en.z, p.x, p.z);
      if (dist <= en.aggroRange) en.aggro = true;
      if (!en.aggro) {
        en.moving = false;
        en.moveSpeedNorm = M.lerp(en.moveSpeedNorm || 0, 0, 1 - Math.exp(-10 * dt));
        syncEnemyKinematics(en, prevX, prevZ);
        en.animState = 'idle';
        if (en.anim) en.anim.state = 'idle';
        continue;
      }

      if (en.isBoss && dist <= 18) S.bossActive = en;

      const ang = M.angle2D(en.x, en.z, p.x, p.z);
      en.aimAngle = ang;
      en.ry += shortestAngleDiff(en.ry, ang) * Math.min(1, dt * 12);
      en.torsoTwist = M.clamp(shortestAngleDiff(en.ry, ang), -0.5, 0.5);
      const spdMult = en.chillTimer > 0 ? 0.55 : 1.0;

      // Regular-enemy windup: hold position, track early, lock aim after 60%, then strike
      if (!en.isBoss && en.windupTimer > 0) {
        en.windupTimer = Math.max(0, en.windupTimer - dt);
        const wDur = Math.max(0.05, en.windupDuration || 0.46);
        const progress = M.clamp(1 - en.windupTimer / wDur, 0, 1);
        en.telegraphGlint = M.clamp(Math.pow(progress, 2.2), 0, 1);
        if (progress < 0.60) {
          en.ry += shortestAngleDiff(en.ry, ang) * Math.min(1, dt * 6);
          en.windupAimAngle = en.ry;
          en.aimAngle = en.ry;
        } else if (en.windupAimAngle !== undefined && en.windupAimAngle !== null) {
          en.ry = en.windupAimAngle;
          en.aimAngle = en.windupAimAngle;
        }
        en.moving = false;
        en.moveSpeedNorm = M.lerp(en.moveSpeedNorm || 0, 0, 1 - Math.exp(-12 * dt));
        en.animState = 'windup';
        if (en.anim) en.anim.state = 'windup';
        if (en.windupTimer > 0) {
          if (en.anim) en.anim.swingProgress = 0;
          syncEnemyKinematics(en, prevX, prevZ);
          continue;
        }
        // Strike release: 3-stage attack (strike 0.22s -> recovery 0.26s) drives swingProgress
        en.windupTimer = 0;
        en.telegraphGlint = 0;
        const releaseAim = (en.windupAimAngle !== undefined && en.windupAimAngle !== null) ? en.windupAimAngle : ang;
        en.attackDuration = 0.34;
        en.attackTimer = 0.34;
        en.attackPhase = 0;
        en.attackStrikeDuration = 0.22;
        en.attackStrikeTimer = 0.22;
        en.attackRecoveryTimer = 0.26;
        en.attackCd = en.maxAttackCd;
        en.attackCombo = ((en.attackCombo || 0) + 1) % 3;
        if (en.anim) { en.anim.state = 'attack'; en.anim.swing = 1.0; en.anim.swingProgress = 0; }
        en.animState = 'attack';
        if (en.ai === 'ranged' || en.ai === 'skirmish') {
          spawnEnemyProjectile(en.x, en.z, releaseAim, 10.5, en.dmg, en.projColor, en.projEl, 0.38, 1.9);
          SOA.Audio.play(en.projEl === 'poison' ? 'poison' : en.projEl === 'frost' ? 'frost' : 'fire', { volume: 0.45, x: en.x, z: en.z });
        } else if (en.ai === 'slam' || en.windupStyle === 'slam') {
          spawnAoE('ring', en.x, en.z, 3.2, [1.0, 0.3, 0.14], 0.35);
          burstParticles(en.x, 0.45, en.z, [1.0, 0.42, 0.12], 14, 4.5, 0.4, 0.2, 8);
          addDecal('scorch', en.x, en.z, 2.0, [0.15, 0.045, 0.02], 0.55);
          SOA.Audio.play('heavy_hit', { volume: 0.9, x: en.x, z: en.z });
          addShake(0.3);
          if (dist <= 3.2) damagePlayer(Math.round(en.dmg * 1.25), en);
        } else {
          addSlashArc(en.x, 1.05 * (en.scale || 1), en.z, releaseAim, en.range + 0.85, en.accent || [1.0, 0.54, 0.16], Math.PI * 0.85, 0.22);
          if (en.windupStyle === 'lunge' || en.windupStyle === 'pounce' || en.windupStyle === 'bite') {
            const hop = W.resolveMovement(S.map, en.x, en.z, Math.sin(releaseAim) * 0.6, Math.cos(releaseAim) * 0.6, en.radius);
            en.x = hop.x; en.z = hop.z;
          }
          const strikeDist = M.dist2D(en.x, en.z, p.x, p.z);
          if (strikeDist <= en.range + 0.85) {
            const dealt = damagePlayer(en.dmg, en);
            if (en.affix === 'vampiric' && dealt > 0) {
              en.hp = Math.min(en.maxHp, en.hp + Math.round(dealt * 1.2));
            }
          }
        }
        syncEnemyKinematics(en, prevX, prevZ);
        continue;
      }

      // Boss multi-phase mechanics
      if (en.isBoss) {
        const hpRatio = en.hp / en.maxHp;
        if (hpRatio < 0.66 && en.bossPhase < 1) {
          en.bossPhase = 1;
          SOA.Audio.play('boss_roar', { x: en.x, z: en.z });
          addShake(0.5);
          toast(`${en.name} enters Phase II!`, '#ff7b3a');
          spawnAoE('ring', en.x, en.z, 6.0, en.accent, 0.55);
          const mType = S.biomeId === 'catacombs' ? 'plague_zombie' : S.biomeId === 'molten' ? 'brimstone_imp' : 'skeleton_warrior';
          for (let k = 0; k < 2; k++) {
            spawnEnemy(mType, en.x + M.randRange(-3, 3), en.z + M.randRange(-3, 3), S.floor, {});
          }
        } else if (hpRatio < 0.33 && en.bossPhase < 2) {
          en.bossPhase = 2;
          SOA.Audio.play('boss_roar', { x: en.x, z: en.z });
          addShake(0.65);
          toast(`${en.name} is ENRAGED!`, '#ff3b3b');
          spawnAoE('ring', en.x, en.z, 7.2, [1.0, 0.22, 0.12], 0.6);
        }

        en.specialCd -= dt;
        if (en.specialCd <= 0) {
          en.specialCd = en.bossPhase >= 2 ? 2.9 : 4.2;
          const roll = Math.random();
          if (roll < 0.45) {
            spawnAoE('telegraph', p.x, p.z, 3.6, [1.0, 0.22, 0.14], 0.95, { dmg: Math.round(en.dmg * 1.45), el: en.projEl });
          } else if (roll < 0.8) {
            const count = 8 + en.bossPhase * 3;
            SOA.Audio.play(en.projEl === 'poison' ? 'poison' : 'fire', { x: en.x, z: en.z });
            for (let k = 0; k < count; k++) {
              const a = (k / count) * Math.PI * 2 + en.ry;
              spawnEnemyProjectile(en.x, en.z, a, 8.8, Math.round(en.dmg * 0.95), en.projColor, en.projEl, 0.44, 2.2);
            }
          } else {
            addLightning(p.x, 12, p.z, p.x, 0.4, p.z, en.accent, 0.32, 0.34);
            SOA.Audio.play('lightning', { x: p.x, z: p.z });
            damagePlayer(Math.round(en.dmg * 1.2), en);
          }
        }
      }

      // Movement toward player (or maintain range)
      const desiredRange = en.ai === 'ranged' || en.ai === 'skirmish' ? en.range * 0.72 : en.range * 0.88;
      if (en.rootTimer <= 0 && dist > desiredRange) {
        const step = en.speed * spdMult * dt;
        const res = W.resolveMovement(S.map, en.x, en.z, Math.sin(ang) * step, Math.cos(ang) * step, en.radius);
        en.x = res.x; en.z = res.z;
      }

      // Soft separation between live enemies so packs look natural
      for (let j = i - 1; j >= 0; j--) {
        const o = S.enemies[j];
        if (!o || o.dead || o.hp <= 0) continue;
        const dx = en.x - o.x, dz = en.z - o.z;
        const minD = en.radius + o.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.35;
          const nx = dx / d, nz = dz / d;
          const r1 = W.resolveMovement(S.map, en.x, en.z, nx * push, nz * push, en.radius);
          en.x = r1.x; en.z = r1.z;
        }
      }

      // Smooth enemy velocity, stride distance & walk phase telemetry
      const eDisp = Math.hypot(en.x - prevX, en.z - prevZ);
      const eSpd = eDisp / Math.max(0.001, dt);
      syncEnemyKinematics(en, prevX, prevZ);
      const eNorm = M.clamp(eSpd / Math.max(1.0, en.speed || 3.5), 0, 1);
      en.moveSpeedNorm = M.lerp(en.moveSpeedNorm || 0, eNorm, 1 - Math.exp(-14 * dt));
      en.moving = en.moveSpeedNorm > 0.1;
      if (en.moveSpeedNorm > 0.05) {
        en.walkPhase = (en.walkPhase || 0) + dt * eSpd * 1.45;
        if (en.anim) en.anim.runCycle = en.walkPhase;
      }

      // Attack: regular enemies wind up first; bosses keep immediate fallback attack
      en.attackCd -= dt;
      if (!en.isBoss && en.windupTimer <= 0 && en.attackCd <= 0 && dist <= en.range + 0.55) {
        const spec = getEnemyWindupSpec(en);
        en.windupDuration = spec.duration;
        en.windupTimer = spec.duration;
        en.windupStyle = spec.style;
        en.telegraphGlint = 0.04;
        en.windupAimAngle = ang;
        en.animState = 'windup';
        if (en.anim) en.anim.state = 'windup';
        if (spec.style === 'slam' || en.ai === 'slam') {
          spawnAoE('ring', en.x, en.z, 3.2, [1.0, 0.3, 0.14], Math.max(0.35, spec.duration));
          if (typeof burstParticles === 'function') burstParticles(en.x, 0.5, en.z, [1.0, 0.5, 0.16], 5, 2.2, 0.35, 0.14, 4);
        }
      } else if (en.isBoss && en.attackCd <= 0 && dist <= en.range + 0.55) {
        en.attackCd = en.maxAttackCd;
        en.attackCombo = ((en.attackCombo || 0) + 1) % 3;
        en.attackDuration = 0.34;
        en.attackTimer = 0.34;
        en.attackPhase = 0;
        en.attackStrikeDuration = 0.22;
        en.attackStrikeTimer = 0.22;
        en.attackRecoveryTimer = 0.26;
        if (en.anim) {
          en.anim.state = 'attack';
          en.anim.swing = 1.0;
          en.anim.swingProgress = 0;
        }
        if (en.ai === 'ranged' || en.ai === 'skirmish' || (en.ai === 'boss' && dist > 3.6)) {
          spawnEnemyProjectile(en.x, en.z, ang, 10.5, en.dmg, en.projColor, en.projEl, 0.38, 1.9);
          SOA.Audio.play(en.projEl === 'poison' ? 'poison' : en.projEl === 'frost' ? 'frost' : 'fire', { volume: 0.45, x: en.x, z: en.z });
        } else if (en.ai === 'slam') {
          spawnAoE('telegraph', en.x, en.z, 3.2, [1.0, 0.3, 0.14], 0.72, { dmg: Math.round(en.dmg * 1.25), el: 'fire' });
        } else {
          const dealt = damagePlayer(en.dmg, en);
          if (en.affix === 'vampiric' && dealt > 0) {
            en.hp = Math.min(en.maxHp, en.hp + Math.round(dealt * 1.2));
          }
        }
      }
      if (en.anim && en.anim.swing > 0) en.anim.swing = Math.max(0, en.anim.swing - dt * 4);

      const enemyStriking = en.attackTimer > 0 || en.attackStrikeTimer > 0 || en.attackRecoveryTimer > 0;
      en.animState = en.windupTimer > 0 ? 'windup' : (enemyStriking ? 'attack' : (en.hitFlinch > 0.55 ? 'hit' : (en.moving ? 'run' : 'idle')));
      if (en.anim) en.anim.state = en.animState;
    }
    syncBossAudioTheme(S.bossActive);
  }

  function updateProjectiles(dt) {
    for (let i = S.projectiles.length - 1; i >= 0; i--) {
      const pr = S.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;

      if (pr.element === 'frost' || pr.element === 'arcane') {
        // Sleek crisp cyan-white crystalline streak motes (0.09-0.15)
        const mistCol = pr.element === 'frost' ? [0.74, 0.95, 1.0] : [0.70, 0.86, 1.0];
        addParticle({
          x: pr.x + M.randRange(-0.10, 0.10), y: pr.y + M.randRange(-0.08, 0.10), z: pr.z + M.randRange(-0.10, 0.10),
          vx: -pr.vx * 0.10 + M.randRange(-0.5, 0.5), vy: M.randRange(0.15, 0.7), vz: -pr.vz * 0.10 + M.randRange(-0.5, 0.5),
          color: mistCol, size: M.randRange(0.09, 0.15), life: 0.32, alpha: 0.78, glow: true, additive: true
        });
        addParticle({
          x: pr.x, y: pr.y, z: pr.z,
          vx: -pr.vx * 0.16 + M.randRange(-0.7, 0.7), vy: M.randRange(-0.2, 0.4), vz: -pr.vz * 0.16 + M.randRange(-0.7, 0.7),
          color: [0.92, 0.98, 1.0], size: 0.10, life: 0.24, alpha: 0.92, glow: true, additive: true
        });
      } else if (pr.element === 'fire') {
        // Fiery fireball ember trail + rising sparks
        addParticle({
          x: pr.x + M.randRange(-0.14, 0.14), y: pr.y + M.randRange(-0.1, 0.14), z: pr.z + M.randRange(-0.14, 0.14),
          vx: -pr.vx * 0.14 + M.randRange(-0.9, 0.9), vy: M.randRange(0.5, 2.1), vz: -pr.vz * 0.14 + M.randRange(-0.9, 0.9),
          color: Math.random() < 0.45 ? [1.0, 0.84, 0.28] : [1.0, 0.38, 0.08],
          size: M.randRange(0.10, 0.19), life: 0.30, alpha: 0.88, gravity: -1.6, glow: true, additive: true
        });
      } else if (Math.random() < 0.65) {
        addParticle({ x: pr.x, y: pr.y, z: pr.z, color: pr.color, size: 0.15, life: 0.20, alpha: 0.70, glow: true, additive: true });
      }

      if (pr.life <= 0 || !W.isWalkable(S.map, pr.x, pr.z, 0.16)) {
        burstParticles(pr.x, pr.y, pr.z, pr.color, pr.element === 'fire' ? 10 : 5, pr.element === 'fire' ? 3.8 : 2.5, 0.30, 0.14, pr.element === 'fire' ? -0.8 : 2.5);
        if (pr.element === 'fire') {
          addDecal('scorch', pr.x, pr.z, 1.05, [0.14, 0.045, 0.02], 0.52);
        } else if (pr.element === 'frost') {
          addDecal('frost', pr.x, pr.z, 0.95, [0.36, 0.80, 1.0], 0.44);
        }
        S.projectiles.splice(i, 1);
        continue;
      }

      if (pr.fromPlayer) {
        hitDestructiblesInRadius(pr.x, pr.z, pr.radius + 0.35);
        let removed = false;
        for (let j = S.enemies.length - 1; j >= 0; j--) {
          const en = S.enemies[j];
          if (!en || en.hp <= 0 || en.dead || pr.hitIds.includes(en.id)) continue;
          if (M.dist2D(pr.x, pr.z, en.x, en.z) <= pr.radius + en.radius) {
            pr.hitIds.push(en.id);
            const isCrit = Math.random() * 100 < (S.player.computed.critChance || 10);
            damageEnemy(en, pr.dmg, { isCrit, element: pr.element, isProjectile: true });
            if (pr.element === 'fire') {
              addDecal('scorch', en.x, en.z, 1.15, [0.15, 0.045, 0.02], 0.52);
            }
            if (!pr.pierce) {
              S.projectiles.splice(i, 1);
              removed = true;
              break;
            }
          }
        }
        if (removed) continue;
      } else if (S.player && M.dist2D(pr.x, pr.z, S.player.x, S.player.z) <= pr.radius + S.player.radius) {
        damagePlayer(pr.dmg, null);
        burstParticles(pr.x, pr.y, pr.z, pr.color, 8, 3.2, 0.30, 0.16, 4);
        if (pr.element === 'fire') {
          addDecal('scorch', pr.x, pr.z, 1.0, [0.15, 0.045, 0.02], 0.48);
        }
        S.projectiles.splice(i, 1);
      }
    }
  }

  function updateAoEs(dt) {
    for (let i = S.aoeEffects.length - 1; i >= 0; i--) {
      const a = S.aoeEffects[i];
      a.life -= dt;
      if (a.type === 'poison_pool') {
        a.tick -= dt;
        if (a.tick <= 0) {
          a.tick = 0.6;
          S.enemies.slice().forEach(en => {
            if (en.hp > 0 && !en.dead && M.dist2D(a.x, a.z, en.x, en.z) <= a.radius) {
              damageEnemy(en, a.dmg || 14, { element: a.el || 'poison', isDot: true, silent: true });
              if (a.root && !en.isBoss) en.rootTimer = Math.max(en.rootTimer, 1.0);
            }
          });
        }
      } else if (a.type === 'rain') {
        a.tick -= dt;
        if (a.tick <= 0) {
          a.tick = 0.13;
          const ang = Math.random() * Math.PI * 2;
          const rad = Math.random() * a.radius;
          const rx = a.x + Math.cos(ang) * rad;
          const rz = a.z + Math.sin(ang) * rad;
          addLightning(rx + 0.8, 11, rz - 0.8, rx, 0.2, rz, a.color, 0.16, 0.14);
          burstParticles(rx, 0.4, rz, a.color, 5, 3.0, 0.3, 0.16, 6);
          S.enemies.slice().forEach(en => {
            if (en.hp > 0 && !en.dead && M.dist2D(rx, rz, en.x, en.z) <= 1.85) {
              damageEnemy(en, a.dmg || 18, { element: 'arcane', silent: true });
            }
          });
        }
      } else if (a.life <= 0) {
        if (a.type === 'meteor') {
          SOA.Audio.play('heavy_hit', { x: a.x, z: a.z });
          SOA.Audio.play('fire', { x: a.x, z: a.z });
          addShake(0.55);
          spawnAoE('ring', a.x, a.z, a.radius, [1.0, 0.38, 0.08], 0.45);
          addDecal('scorch', a.x, a.z, a.radius * 0.72, [0.12, 0.04, 0.02], 0.65);
          burstParticles(a.x, 0.6, a.z, [1.0, 0.46, 0.12], 26, 6.8, 0.68, 0.30, 8);
          S.enemies.slice().forEach(en => {
            if (en.hp > 0 && !en.dead && M.dist2D(a.x, a.z, en.x, en.z) <= a.radius) {
              damageEnemy(en, a.dmg || 60, { isCrit: Math.random() < 0.35, element: 'fire', heavy: true });
            }
          });
          hitDestructiblesInRadius(a.x, a.z, a.radius);
        } else if (a.type === 'telegraph') {
          SOA.Audio.play('heavy_hit', { volume: 0.75, x: a.x, z: a.z });
          addShake(0.32);
          spawnAoE('ring', a.x, a.z, a.radius, a.color, 0.36);
          burstParticles(a.x, 0.5, a.z, a.color, 16, 4.8, 0.45, 0.22, 8);
          if (S.player && M.dist2D(a.x, a.z, S.player.x, S.player.z) <= a.radius) {
            damagePlayer(a.dmg || 25, null);
          }
        }
      }
      if (a.life <= 0) S.aoeEffects.splice(i, 1);
    }
  }

  function updateLootDrops(dt) {
    for (let i = S.lootDrops.length - 1; i >= 0; i--) {
      const d = S.lootDrops[i];
      d.age += dt;
      if (!d.grounded) {
        d.vy -= 18.0 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        if (d.y <= 0.28) {
          d.y = 0.28;
          if (Math.abs(d.vy) > 2.0) {
            d.vy = -d.vy * 0.32;
            d.vx *= 0.5; d.vz *= 0.5;
          } else {
            d.grounded = true;
          }
        }
      }
      // Auto-pickup gold coins (when setting enabled) & ash shards when walking nearby!
      if (d.grounded && S.player) {
        const autoGold = !S.settings || S.settings.autoPickupGold !== false;
        if ((d.kind === 'gold' && autoGold) || d.kind === 'shards') {
          if (M.dist2D(S.player.x, S.player.z, d.x, d.z) <= 2.4) {
            pickupLoot(d.id);
          }
        }
      }
    }
  }

  function updateVFX(dt) {
    for (let i = S.particles.length - 1; i >= 0; i--) {
      const pt = S.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { S.particles.splice(i, 1); continue; }
      pt.vy -= pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y = Math.max(0.05, pt.y + pt.vy * dt);
      pt.z += pt.vz * dt;
    }
    for (let i = S.lightningBolts.length - 1; i >= 0; i--) {
      S.lightningBolts[i].life -= dt;
      if (S.lightningBolts[i].life <= 0) S.lightningBolts.splice(i, 1);
    }
    for (let i = S.slashArcs.length - 1; i >= 0; i--) {
      S.slashArcs[i].life -= dt;
      if (S.slashArcs[i].life <= 0) S.slashArcs.splice(i, 1);
    }
    for (let i = S.floatingTexts.length - 1; i >= 0; i--) {
      const ft = S.floatingTexts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      if (ft.vx) { ft.x += ft.vx * dt; ft.vx *= 0.90; }
      if (ft.vz) { ft.z += ft.vz * dt; ft.vz *= 0.90; }
      if (ft.life <= 0) S.floatingTexts.splice(i, 1);
    }
    {
      const _now = nowMs();
      recentFloatingPopups = recentFloatingPopups.filter(e => (_now - e.time) <= 220);
    }
    for (let i = 0; i < S.chests.length; i++) {
      const c = S.chests[i];
      if (c.opened && c.openAnim < 1) c.openAnim = Math.min(1, c.openAnim + dt * 3.5);
    }
  }

  function updateCamera(dt) {
    if (S.mode === 'title') {
      S.bossCameraScale = 1.0;
      if (S.map) {
        S.camera.x = S.map.spawn.x;
        S.camera.z = S.map.spawn.z - 2.0;
      }
      return;
    }
    if (S.player) {
      const lerpT = 1 - Math.exp(-8.5 * dt);
      S.camera.x = M.lerp(S.camera.x, S.player.x, lerpT);
      S.camera.z = M.lerp(S.camera.z, S.player.z, lerpT);
    }
    const activeBoss = S.bossActive && S.bossActive.hp > 0 && !S.bossActive.dead && !S.bossActive.dying ? S.bossActive : null;
    const targetBossScale = activeBoss
      ? (activeBoss.bossCameraScaleHint || (activeBoss.typeId === 'dread_lord' ? 1.18 : 1.12))
      : 1.0;
    const bossScaleLerp = 1 - Math.exp(-3.2 * dt);
    S.bossCameraScale = M.lerp(Number.isFinite(S.bossCameraScale) ? S.bossCameraScale : 1.0, targetBossScale, bossScaleLerp);

    const tz = M.clamp(S.camera.targetZoom !== undefined ? S.camera.targetZoom : (S.camera.zoom || 1.0), 0.50, 1.45);
    S.camera.targetZoom = tz;
    const zoomLerp = 1 - Math.exp(-10.5 * dt);
    S.camera.zoom = M.lerp(S.camera.zoom || 1.0, tz, zoomLerp);

    if (S.camera.shake > 0) {
      S.camera.shakeX = M.randRange(-1, 1) * S.camera.shake * 0.65;
      S.camera.shakeY = M.randRange(-1, 1) * S.camera.shake * 0.65;
      S.camera.shake = Math.max(0, S.camera.shake - dt * 2.8);
    } else {
      S.camera.shakeX = 0;
      S.camera.shakeY = 0;
    }
  }

  // --------------------------------------------------------------------------
  // Hover Raycasting
  // --------------------------------------------------------------------------
  function updateHover() {
    if (SOA.Renderer && typeof SOA.Renderer.screenToWorld === 'function') {
      const wp = SOA.Renderer.screenToWorld(S.mouse.x, S.mouse.y);
      if (wp) { S.mouse.worldX = wp.x; S.mouse.worldZ = wp.z; }
    } else {
      // Fallback approximate isometric ground projection
      const nx = (S.mouse.x / Math.max(1, global.innerWidth)) * 2 - 1;
      const ny = (S.mouse.y / Math.max(1, global.innerHeight)) * 2 - 1;
      const span = 14 * (S.camera.zoom || 1);
      S.mouse.worldX = S.camera.x + (nx * span + ny * span * 0.9);
      S.mouse.worldZ = S.camera.z + (-nx * span + ny * span * 0.9);
    }

    const wx = S.mouse.worldX, wz = S.mouse.worldZ;
    S.mouse.hoveredEntity = null;
    S.mouse.hoveredLoot = null;
    S.mouse.hoveredInteractable = null;

    // Enemies (skip dead/dying)
    let bestD = 1.65;
    for (let i = 0; i < S.enemies.length; i++) {
      const en = S.enemies[i];
      if (!en || en.hp <= 0 || en.dead || en.dying) continue;
      const d = M.dist2D(wx, wz, en.x, en.z) - en.radius * 0.6;
      if (d < bestD) { bestD = d; S.mouse.hoveredEntity = en; }
    }
    if (S.mouse.hoveredEntity) return;

    // Loot (pick closest drop within responsive hover radius)
    let bestLoot = null;
    let bestLootD = 1.35;
    for (let i = 0; i < S.lootDrops.length; i++) {
      const l = S.lootDrops[i];
      if (!l) continue;
      const d = M.dist2D(wx, wz, l.x, l.z);
      if (d < bestLootD || (d === bestLootD && !bestLoot)) {
        bestLootD = d;
        bestLoot = l;
      }
    }
    if (bestLoot) { S.mouse.hoveredLoot = bestLoot; return; }

    // NPCs
    for (let i = 0; i < S.npcs.length; i++) {
      const n = S.npcs[i];
      if (M.dist2D(wx, wz, n.x, n.z) <= 1.55) { S.mouse.hoveredInteractable = n; return; }
    }
    // Chests
    for (let i = 0; i < S.chests.length; i++) {
      const c = S.chests[i];
      if ((!c.opened || c.type === 'stash') && M.dist2D(wx, wz, c.x, c.z) <= 1.45) {
        S.mouse.hoveredInteractable = c; return;
      }
    }
    // Shrines
    for (let i = 0; i < S.shrines.length; i++) {
      const sh = S.shrines[i];
      if (!sh.used && M.dist2D(wx, wz, sh.x, sh.z) <= 1.55) { S.mouse.hoveredInteractable = sh; return; }
    }
    // Stairs / Waypoint / Town Portal
    if (S.map) {
      if (S.map.stairsDown && M.dist2D(wx, wz, S.map.stairsDown.x, S.map.stairsDown.z) <= 1.85) {
        S.mouse.hoveredInteractable = { interactType: 'stairs_down', name: 'Descend', x: S.map.stairsDown.x, z: S.map.stairsDown.z };
      } else if (S.map.stairsUp && M.dist2D(wx, wz, S.map.stairsUp.x, S.map.stairsUp.z) <= 1.85) {
        S.mouse.hoveredInteractable = { interactType: 'stairs_up', name: 'Ascend', x: S.map.stairsUp.x, z: S.map.stairsUp.z };
      } else if (S.map.waypoint && M.dist2D(wx, wz, S.map.waypoint.x, S.map.waypoint.z) <= 1.85) {
        S.mouse.hoveredInteractable = { interactType: 'waypoint', name: 'Waypoint', x: S.map.waypoint.x, z: S.map.waypoint.z };
      } else if (S.floor === 0 && S.townPortal && M.dist2D(wx, wz, S.map.spawn.x + 2.5, S.map.spawn.z) <= 1.8) {
        S.mouse.hoveredInteractable = { interactType: 'town_portal', name: 'Town Portal', x: S.map.spawn.x + 2.5, z: S.map.spawn.z };
      }
    }
  }

  // --------------------------------------------------------------------------
  // Input Listeners
  // --------------------------------------------------------------------------
  function bindInputs() {
    global.addEventListener('mousemove', e => {
      S.mouse.x = e.clientX;
      S.mouse.y = e.clientY;
    });

    const isGameCanvas = (t) => t && (t.id === 'gl-canvas' || t.id === 'overlay-canvas' || t.id === 'game-root');

    global.addEventListener('mousedown', e => {
      if (!isGameCanvas(e.target)) return;
      if (S.mode !== 'playing' || S.activeModal || S.paused) return;
      S.mouse.x = e.clientX;
      S.mouse.y = e.clientY;
      updateHover();
      if (e.button === 0) {
        S.mouse.downLeft = true;
        const mode = getControlMode();
        const forceAtk = !!(S.keys['ShiftLeft'] || S.keys['ShiftRight'] || (mode === 'classic' && S.keys['KeyA']));
        if (mode === 'wasd' && (forceAtk || S.floor !== 0 || (!S.mouse.hoveredInteractable && !S.mouse.hoveredLoot))) {
          queueOrExecuteSkill(0, S.mouse.worldX, S.mouse.worldZ);
        } else if (forceAtk) {
          queueOrExecuteSkill(0, S.mouse.worldX, S.mouse.worldZ);
        }
      } else if (e.button === 2) {
        S.mouse.downRight = true;
        queueOrExecuteSkill(1, S.mouse.worldX, S.mouse.worldZ);
      }
    });

    global.addEventListener('mouseup', e => {
      if (e.button === 0) S.mouse.downLeft = false;
      if (e.button === 2) S.mouse.downRight = false;
    });

    global.addEventListener('blur', () => {
      for (const k of Object.keys(S.keys)) S.keys[k] = false;
      S.mouse.downLeft = false;
      S.mouse.downRight = false;
      S.showAllLootLabels = false;
      inputBuffer = null;
    });

    global.addEventListener('contextmenu', e => {
      if (isGameCanvas(e.target)) e.preventDefault();
    });

    // Smooth Mouse Wheel Zoom (scroll UP = zoom IN closer toward 0.50; scroll DOWN = zoom OUT toward 1.45)
    global.addEventListener('wheel', e => {
      if (S.activeModal || S.mode !== 'playing') return;
      if (e.target && e.target.closest && e.target.closest('.modal-window')) return;
      const cur = S.camera.targetZoom !== undefined ? S.camera.targetZoom : (S.camera.zoom || 1.0);
      const factor = e.deltaY > 0 ? 1.09 : 0.915;
      S.camera.targetZoom = M.clamp(cur * factor, 0.50, 1.45);
    }, { passive: true });

    global.addEventListener('keydown', e => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      S.keys[e.code] = true;
      if (e.code === 'AltLeft' || e.code === 'AltRight') S.showAllLootLabels = true;
      if (S.mode !== 'playing') return;

      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        clearActiveTooltip();
        if (S.activeModal) {
          S.activeModal = null;
          S.paused = false;
          SOA.Audio.play('ui_click');
          SOA.Events.emit('modal_change', null);
        } else {
          S.activeModal = 'controls';
          SOA.Audio.play('ui_click');
          SOA.Events.emit('modal_change', 'controls');
        }
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        toggleModal('waypoints');
        return;
      }

      if (e.code === 'KeyI') { toggleModal('inventory'); return; }
      if (e.code === 'KeyK') { toggleModal('skills'); return; }
      if (e.code === 'KeyM') { toggleModal('waypoints'); return; }
      if (e.code === 'KeyJ') { toggleModal('quests'); return; }

      if (S.activeModal || S.paused) return;

      const mode = getControlMode();
      if (mode === 'classic') {
        if (e.code === 'KeyQ') queueOrExecuteSkill(2);
        else if (e.code === 'KeyW') queueOrExecuteSkill(3);
        else if (e.code === 'KeyE') queueOrExecuteSkill(4);
        else if (e.code === 'KeyR') queueOrExecuteSkill(5);
      } else {
        // Hybrid & WASD modes: W/A/S/D move, skills bound cleanly to Q / E / R / C
        if (e.code === 'KeyQ') queueOrExecuteSkill(2);
        else if (e.code === 'KeyE') queueOrExecuteSkill(3);
        else if (e.code === 'KeyR') queueOrExecuteSkill(4);
        else if (e.code === 'KeyC') queueOrExecuteSkill(5);
      }

      if (e.code === 'KeyF') {
        interactNearest(3.8);
      } else if (e.code === 'Digit1') {
        useBeltSlot(0);
      } else if (e.code === 'Digit2') {
        useBeltSlot(1);
      } else if (e.code === 'Digit3') {
        useBeltSlot(2);
      } else if (e.code === 'Digit4') {
        useBeltSlot(3);
      } else if (e.code === 'KeyT') {
        openTownPortal();
      } else if (e.code === 'Space') {
        e.preventDefault();
        queueOrExecuteDodge();
      }
    });

    global.addEventListener('keyup', e => {
      S.keys[e.code] = false;
      if (e.code === 'AltLeft' || e.code === 'AltRight') S.showAllLootLabels = false;
    });
  }

  function toggleModal(name) {
    S.activeModal = S.activeModal === name ? null : name;
    SOA.Audio.play('ui_click');
    SOA.Events.emit('modal_change', S.activeModal);
  }

  function triggerDodge() {
    const p = S.player;
    if (!p || p.hp <= 0 || p.airborneTimer > 0 || p.dodgeCd > 0 || p.dodgeTimer > 0) return false;

    // Directional Dodge Roll: rolls in WASD/Arrow movement direction if moving, otherwise toward mouse cursor
    const kb = getKeyboardMoveVector();
    let dx, dz;
    if (kb.active) {
      dx = kb.x;
      dz = kb.z;
    } else {
      dx = S.mouse.worldX - p.x;
      dz = S.mouse.worldZ - p.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.05) {
        dx /= len;
        dz /= len;
      } else {
        dx = Math.sin(p.ry || 0);
        dz = Math.cos(p.ry || 0);
      }
    }

    p.dodgeDx = dx;
    p.dodgeDz = dz;
    p.dodgeDuration = 0.24;
    p.dodgeTimer = 0.24;
    p.dodgeRollProgress = 0;
    p.dodgeCd = 1.55;
    p.invulnTimer = 0.32;
    p.moveTarget = null;
    p.attackTarget = null;
    p.interactTarget = null;
    p.ry = Math.atan2(p.dodgeDx, p.dodgeDz);
    p.animState = 'dodge';
    if (p.anim) p.anim.state = 'dodge';
    burstParticles(p.x, 0.35, p.z, [0.76, 0.82, 0.90], 8, 3.4, 0.30, 0.16, 6.0);
    SOA.Audio.play('dodge');
    return true;
  }

  // --------------------------------------------------------------------------
  // Persistence (localStorage Auto-Save)
  // --------------------------------------------------------------------------
  function saveGame() {
    if (!S.player || S.mode === 'title') return;
    try {
      const payload = {
        v: 1,
        player: S.player,
        floor: S.floor,
        unlockedFloors: S.unlockedFloors,
        quests: S.quests,
        stash: S.stash
      };
      global.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function hasSave() {
    try { return !!global.localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  }

  function deleteSave() {
    try { global.localStorage.removeItem(SAVE_KEY); } catch (e) {}
  }

  function loadGame() {
    try {
      const raw = global.localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !data.player) return false;
      floorCache = Object.create(null);
      S.player = data.player;
      ensurePlayerAnimFields(S.player);
      S.unlockedFloors = data.unlockedFloors || [0, 1];
      S.quests = data.quests || SOA.Items.getInitialQuests();
      S.stash = data.stash || [];
      SOA.Items.computePlayerStats(S.player);
      syncHeroEquipmentVisuals(S.player, true);
      S.merchantStock = SOA.Items.generateMerchantStock(S.player.level, S.player.classId);
      S.mode = 'playing';
      S.paused = false;
      travelToFloor(data.floor || 0);
      SOA.Events.emit('game_started');
      return true;
    } catch (e) {
      return false;
    }
  }

  // --------------------------------------------------------------------------
  // Ambient Biome Atmosphere Particles
  // --------------------------------------------------------------------------
  let ambParticleTimer = 0;
  let cathedralStormTimer = 1.6;
  function updateAmbientAtmosphere(dt) {
    const map = S.map;
    if (!map) return;

    // Reliable vivid Cathedral Storm Lightning cadence (every 1.3-2.0s, or 0.35s after ?jump=cathedral)
    if (map.biomeId === 'cathedral' && S.mode === 'playing' && !S.paused) {
      cathedralStormTimer -= dt;
      if (cathedralStormTimer <= 0) {
        cathedralStormTimer = M.randRange(1.3, 2.0);
        const cxS = S.camera ? S.camera.x : (S.player ? S.player.x : map.spawn.x);
        const czS = S.camera ? S.camera.z : (S.player ? S.player.z : map.spawn.z);
        const nearEnemies = S.enemies.filter(e => e.hp > 0 && M.dist2D(cxS, czS, e.x, e.z) < 12.5);
        let tx = cxS + M.randRange(-4.0, 4.0);
        let tz = czS + M.randRange(-4.0, 4.0);
        if (nearEnemies.length > 0) {
          const target = M.pick(nearEnemies);
          tx = target.x + M.randRange(-0.5, 0.5);
          tz = target.z + M.randRange(-0.5, 0.5);
        }
        spawnForkedSkyLightning(tx, tz, [0.72, 0.90, 1.0]);
        SOA.Audio.play('lightning', { volume: 0.45 });
      }
    }

    ambParticleTimer += dt;
    if (ambParticleTimer < 0.065) return;
    ambParticleTimer = 0;

    const cx = S.camera ? S.camera.x : (S.player ? S.player.x : map.spawn.x);
    const cz = S.camera ? S.camera.z : (S.player ? S.player.z : map.spawn.z);
    const biome = map.biomeId;
    const TS = SOA.TILE_SIZE || 2.0;

    if (biome === 'molten') {
      // Sample nearby T.LAVA tiles within ~16 units for vigorous rising embers + dark smoke puffs
      let spawned = 0;
      for (let attempt = 0; attempt < 26 && spawned < 3; attempt++) {
        const rx = cx + M.randRange(-16, 16);
        const rz = cz + M.randRange(-16, 16);
        const tx = Math.floor(rx / TS);
        const tz = Math.floor(rz / TS);
        if (W.getTile(map, tx, tz) !== SOA.TILES.LAVA) continue;
        spawned++;
        if (Math.random() < 0.78) {
          addParticle({
            x: rx, y: 0.16, z: rz,
            vx: M.randRange(-0.52, 0.52),
            vy: M.randRange(1.6, 4.1),
            vz: M.randRange(-0.52, 0.52),
            size: M.randRange(0.11, 0.24),
            color: Math.random() < 0.48 ? [1.0, 0.80, 0.28] : [1.0, 0.42, 0.08],
            life: M.randRange(0.95, 2.0),
            gravity: -0.38,
            glow: true,
            additive: true
          });
        } else {
          addParticle({
            x: rx, y: 0.25, z: rz,
            vx: M.randRange(-0.35, 0.35),
            vy: M.randRange(0.85, 1.7),
            vz: M.randRange(-0.35, 0.35),
            size: M.randRange(0.45, 0.85),
            color: [0.12, 0.08, 0.07],
            alpha: 0.36,
            life: M.randRange(1.6, 2.8),
            gravity: -0.1,
            glow: false,
            additive: false
          });
        }
      }
      // Also drift dense ambient volcanic ash flakes & glowing ember sparks across viewport
      if (Math.random() < 0.92) {
        addParticle({
          x: cx + M.randRange(-14, 14), y: M.randRange(0.3, 2.8), z: cz + M.randRange(-14, 14),
          vx: M.randRange(-0.85, 0.85), vy: M.randRange(0.8, 2.3), vz: M.randRange(-0.85, 0.85),
          size: M.randRange(0.08, 0.17), color: Math.random() < 0.45 ? [1.0, 0.78, 0.28] : [1.0, 0.46, 0.12], life: M.randRange(1.2, 2.5),
          gravity: 0, glow: true, additive: true
        });
      }
      if (Math.random() < 0.60) {
        addParticle({
          x: cx + M.randRange(-15, 15), y: M.randRange(0.8, 4.0), z: cz + M.randRange(-15, 15),
          vx: M.randRange(-0.9, 0.5), vy: M.randRange(-0.4, 0.35), vz: M.randRange(-0.7, 0.7),
          size: M.randRange(0.11, 0.22), color: [0.14, 0.10, 0.09], alpha: 0.62, life: M.randRange(1.8, 3.2),
          gravity: 0, glow: false, additive: false
        });
      }
    } else if (biome === 'catacombs') {
      // Eerie slow-drifting emerald spores above nearby T.WATER toxic pools
      for (let attempt = 0; attempt < 14; attempt++) {
        const rx = cx + M.randRange(-16, 16);
        const rz = cz + M.randRange(-16, 16);
        const tx = Math.floor(rx / TS);
        const tz = Math.floor(rz / TS);
        if (W.getTile(map, tx, tz) !== SOA.TILES.WATER) continue;
        addParticle({
          x: rx, y: 0.2, z: rz,
          vx: M.randRange(-0.28, 0.28),
          vy: M.randRange(0.45, 1.15),
          vz: M.randRange(-0.28, 0.28),
          size: M.randRange(0.12, 0.24),
          color: Math.random() < 0.5 ? [0.22, 0.98, 0.62] : [0.46, 1.0, 0.42],
          alpha: 0.72,
          life: M.randRange(1.4, 2.6),
          gravity: 0,
          glow: true,
          additive: true
        });
        break;
      }
      if (Math.random() < 0.35) {
        addParticle({
          x: cx + M.randRange(-13, 13), y: M.randRange(0.5, 2.8), z: cz + M.randRange(-13, 13),
          vx: M.randRange(-0.22, 0.22), vy: M.randRange(0.15, 0.5), vz: M.randRange(-0.22, 0.22),
          size: M.randRange(0.08, 0.14), color: [0.32, 0.88, 0.62], alpha: 0.48,
          life: M.randRange(1.8, 3.0), gravity: 0, glow: true, additive: true
        });
      }
    } else if (biome === 'cathedral') {
      // Cold moonlit dust motes drifting across the hall
      if (Math.random() < 0.62) {
        addParticle({
          x: cx + M.randRange(-14, 14), y: M.randRange(0.6, 3.8), z: cz + M.randRange(-14, 14),
          vx: M.randRange(-0.28, 0.28), vy: M.randRange(-0.12, 0.25), vz: M.randRange(-0.28, 0.28),
          size: M.randRange(0.07, 0.14), color: [0.62, 0.78, 1.0], alpha: 0.42,
          life: M.randRange(1.6, 2.8), gravity: 0, glow: true, additive: true
        });
      }
      // Warm embers rising from nearby braziers
      if (S.props) {
        for (let i = 0; i < S.props.length; i++) {
          const p = S.props[i];
          if (!p || p.broken || (p.type !== 'brazier' && p.type !== 'torch_stand')) continue;
          if (Math.abs(p.x - cx) > 16 || Math.abs(p.z - cz) > 16) continue;
          if (Math.random() < 0.28) {
            addParticle({
              x: p.x + M.randRange(-0.18, 0.18), y: 1.38, z: p.z + M.randRange(-0.18, 0.18),
              vx: M.randRange(-0.35, 0.35), vy: M.randRange(1.1, 2.2), vz: M.randRange(-0.35, 0.35),
              size: M.randRange(0.09, 0.18), color: [1.0, 0.62, 0.18],
              life: M.randRange(0.6, 1.2), gravity: -0.25, glow: true, additive: true
            });
          }
        }
      }
    } else if (biome === 'town') {
      // Blacksmith forge embers + dark chimney smoke + flickering torch sparks
      if (S.props) {
        for (let i = 0; i < S.props.length; i++) {
          const p = S.props[i];
          if (!p || p.broken) continue;
          if (p.type === 'forge_dome') {
            if (Math.random() < 0.85) {
              const pAng = p.ry || 0;
              addParticle({
                x: p.x + Math.sin(pAng) * 0.65 + M.randRange(-0.28, 0.28),
                y: M.randRange(0.9, 1.6),
                z: p.z + Math.cos(pAng) * 0.65 + M.randRange(-0.28, 0.28),
                vx: M.randRange(-0.45, 0.45),
                vy: M.randRange(1.4, 2.9),
                vz: M.randRange(-0.45, 0.45),
                size: M.randRange(0.09, 0.20),
                color: Math.random() < 0.4 ? [1.0, 0.80, 0.26] : [1.0, 0.45, 0.10],
                life: M.randRange(0.7, 1.5),
                gravity: -0.35,
                glow: true,
                additive: true
              });
            }
            if (Math.random() < 0.42) {
              addParticle({
                x: p.x + M.randRange(-0.22, 0.22),
                y: 2.85,
                z: p.z + M.randRange(-0.22, 0.22),
                vx: M.randRange(-0.32, 0.45),
                vy: M.randRange(0.9, 1.6),
                vz: M.randRange(-0.32, 0.32),
                size: M.randRange(0.45, 0.88),
                color: [0.16, 0.14, 0.13],
                alpha: 0.32,
                life: M.randRange(1.5, 2.6),
                gravity: -0.1,
                glow: false,
                additive: false
              });
            }
          } else if (p.type === 'brazier' || p.type === 'torch_stand') {
            if (Math.abs(p.x - cx) > 18 || Math.abs(p.z - cz) > 18) continue;
            if (Math.random() < 0.32) {
              addParticle({
                x: p.x + M.randRange(-0.15, 0.15),
                y: p.type === 'torch_stand' ? 1.85 : 1.38,
                z: p.z + M.randRange(-0.15, 0.15),
                vx: M.randRange(-0.32, 0.32),
                vy: M.randRange(0.9, 1.9),
                vz: M.randRange(-0.32, 0.32),
                size: M.randRange(0.08, 0.16),
                color: [1.0, 0.62, 0.18],
                life: M.randRange(0.55, 1.15),
                gravity: -0.2,
                glow: true,
                additive: true
              });
            }
          }
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Main Loop & Lifecycle
  // --------------------------------------------------------------------------
  function frame(now) {
    rafId = global.requestAnimationFrame(frame);
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const dt = M.clamp(rawDt || 0.016, 0.001, 0.05);
    S.dt = dt;
    S.time += dt;

    if (hitstopCooldown > 0) hitstopCooldown = Math.max(0, hitstopCooldown - dt);
    updateAmbientAtmosphere(dt);

    if (S.mode === 'playing' && !S.paused) {
      updateHover();
      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
        updateVFX(dt * 0.25);
      } else {
        updatePlayer(dt);
        updateEnemies(dt);
        updateProjectiles(dt);
        updateAoEs(dt);
        updateLootDrops(dt);
        updateVFX(dt);
      }

      saveTimer += dt;
      if (saveTimer >= 20) {
        saveTimer = 0;
        saveGame();
      }
    } else {
      updateVFX(dt);
    }

    updateCamera(dt);

    if (SOA.Renderer && typeof SOA.Renderer.render === 'function') {
      SOA.Renderer.render(S, dt);
    }
    if (SOA.UI && typeof SOA.UI.update === 'function') {
      SOA.UI.update(dt);
    }
  }

  function selectPreviewClass(classId) {
    if (!SOA.CLASSES[classId]) return;
    S.previewClass = classId;
    S.player = createPlayer(classId);
    if (S.map) {
      S.player.x = S.map.spawn.x;
      S.player.z = S.map.spawn.z;
    }
    SOA.Audio.play('ui_click');
    SOA.Events.emit('ui_refresh');
  }

  function startNewGame(classId) {
    clearActiveTooltip();
    floorCache = Object.create(null);
    S.player = createPlayer(classId || S.previewClass || 'warrior');
    syncHeroEquipmentVisuals(S.player, true);
    S.unlockedFloors = [0, 1];
    S.quests = SOA.Items.getInitialQuests();
    S.stash = [];
    S.townPortal = null;
    S.merchantStock = SOA.Items.generateMerchantStock(1, S.player.classId);
    S.mode = 'playing';
    S.paused = false;
    S.activeModal = null;
    travelToFloor(0);
    saveGame();
    SOA.Events.emit('game_started');
  }

  function init() {
    loadSettings();
    S.dyingEnemies = S.dyingEnemies || [];
    S.bossCameraScale = 1.0;
    if (S.camera.targetZoom === undefined) S.camera.targetZoom = S.camera.zoom || 1.0;

    SOA.Audio.init();
    applyAudioSettings();
    if (SOA.Renderer && typeof SOA.Renderer.init === 'function') {
      SOA.Renderer.init();
    }
    applyGraphicsQualitySetting();
    bindInputs();

    // Load town preview behind title screen
    const townMap = W.generateFloor(0);
    floorCache[0] = townMap;
    S.map = townMap;
    S.floor = 0;
    S.biomeId = 'town';
    S.props = townMap.props;
    S.npcs = townMap.npcs;
    S.chests = townMap.chests;
    S.shrines = townMap.shrines;
    S.decals = townMap.decals;
    S.player = createPlayer(S.previewClass || 'warrior');
    S.player.x = townMap.spawn.x;
    S.player.z = townMap.spawn.z;
    S.camera.x = townMap.spawn.x;
    S.camera.z = townMap.spawn.z;
    if (SOA.Renderer && typeof SOA.Renderer.rebuildMap === 'function') {
      SOA.Renderer.rebuildMap(townMap);
    }
    SOA.Audio.setBiomeAmbience('town');

    if (SOA.UI && typeof SOA.UI.init === 'function') {
      SOA.UI.init();
    }

    // Optional URL parameter jump for quick biome preview/testing
    try {
      const params = new URLSearchParams(global.location.search || '');
      const jump = params.get('jump');
      const clsParam = params.get('class');
      if (jump) {
        startNewGame(clsParam || 'warrior');
        S.unlockedFloors = [0, 1, 2, 3, 4, 5, 6];
        if (jump === 'town') {
          // Frame Garrick's Blacksmith Yard + Forge mouth + Lean-to + Low stone wall + Cart/Barrels nook
          const smith = S.npcs.find(n => n.role === 'blacksmith');
          const fx = smith ? smith.x - 1.0 : 19.0;
          const fz = smith ? smith.z + 1.5 : 21.0;
          S.player.x = fx + 4.2; S.player.z = fz + 4.6;
          S.player.ry = M.angle2D(S.player.x, S.player.z, fx, fz);
          S.camera.x = fx + 2.0; S.camera.z = fz + 2.2;
        } else if (jump === 'cathedral') {
          travelToFloor(1);
          // Frame the grand Nave with fluted columns, pews, crimson carpet, warm braziers & dense enemy pack + live sky lightning/frost showcase!
          const nave = S.map && S.map.rooms ? S.map.rooms.find(r => r.type === 'nave') : null;
          if (nave) {
            const np = W.tileToWorld(nave.cx, nave.cy);
            S.player.x = np.x - 4.2; S.player.z = np.z + 2.0;
            S.player.ry = M.angle2D(S.player.x, S.player.z, np.x + 2.0, np.z);
            W.revealFog(S.map, np.x, np.z, 14);
            S.camera.x = np.x - 0.5; S.camera.z = np.z + 0.4;
            S.camera.zoom = 1.0;
            S.camera.targetZoom = 1.0;
            // Ensure at least 5 foes are right inside the grand nave framing
            const naveNear = S.enemies.filter(e => !e.dead && M.dist2D(np.x, np.z, e.x, e.z) < 8.5);
            const extras = ['skeleton_warrior', 'fallen_cultist', 'ghoul', 'bone_archer', 'dark_knight'];
            for (let k = naveNear.length; k < 6; k++) {
              spawnEnemy(extras[k % extras.length], np.x + M.randRange(0.8, 4.4), np.z + M.randRange(-2.6, 2.2), 1, { isElite: k === 5 });
            }
            cathedralStormTimer = 0.35;
            spawnForkedSkyLightning(np.x + 1.8, np.z - 0.6, [0.72, 0.90, 1.0]);
          } else if (S.enemies.length > 0) {
            const e0 = S.enemies[0];
            S.player.x = e0.x - 4.5; S.player.z = e0.z + 4.5;
            S.camera.x = (S.player.x + e0.x) * 0.5; S.camera.z = (S.player.z + e0.z) * 0.5;
          }
        } else if (jump === 'catacombs') {
          travelToFloor(3);
          const hub = S.map && S.map.rooms ? S.map.rooms.find(r => r.type === 'hub') : null;
          if (hub) {
            const hp = W.tileToWorld(hub.cx, hub.cy);
            S.player.x = hp.x - 4.0; S.player.z = hp.z + 3.2;
            W.revealFog(S.map, hp.x, hp.z, 11);
            S.camera.x = hp.x; S.camera.z = hp.z;
          } else if (S.enemies.length > 0) {
            const e0 = S.enemies[0];
            S.player.x = e0.x - 4.0; S.player.z = e0.z + 4.0;
            S.camera.x = S.player.x; S.camera.z = S.player.z;
          }
        } else if (jump === 'molten') {
          travelToFloor(6);
          const boss = S.enemies.find(e => e.isBoss) || S.enemies[0];
          if (boss) {
            const px = boss.x - 3.6;
            const pz = boss.z + 2.8;
            S.player.x = px; S.player.z = pz;
            S.player.ry = M.angle2D(S.player.x, S.player.z, boss.x, boss.z);
            W.revealFog(S.map, boss.x, boss.z, 14);
            S.camera.x = (S.player.x + boss.x) * 0.5;
            S.camera.z = (S.player.z + boss.z) * 0.5;
            S.camera.zoom = 1.05;
            S.camera.targetZoom = 1.05;
            S.bossActive = boss;
            S.bossCameraScale = boss.typeId === 'dread_lord' ? 1.18 : 1.12;
            syncBossAudioTheme(boss);
          }
        }
      }
    } catch (_) {}

    lastFrameTime = performance.now();
    rafId = global.requestAnimationFrame(frame);
  }

  SOA.Game = {
    init,
    hasSave,
    loadGame,
    saveGame,
    deleteSave,
    startNewGame,
    selectPreviewClass,
    travelToFloor,
    openTownPortal,
    resurrectInTown,
    useSkill,
    useBeltSlot,
    equipItem,
    unequipSlot,
    dropItem,
    salvageCommons,
    buyItem,
    sellItem,
    gambleItem,
    temperEquipped,
    reforgeEquipped,
    moveToStash,
    takeFromStash,
    spendAttrPoint,
    upgradeSkill,
    upgradePassive,
    claimQuest,
    pickupLoot,
    interactWith,
    interactNearest,
    triggerDodge,
    toggleModal,
    setControlMode,
    setGraphicsQuality,
    setSetting,
    getSkillKeyLabel,
    spawnFloatingText,
    addParticle,
    addLightning,
    addSlashArc,
    addDecal,
    getSkillCooldown,
    getSkillMaxCooldown
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => SOA.Game.init());
  } else {
    setTimeout(() => SOA.Game.init(), 0);
  }
})(window);
