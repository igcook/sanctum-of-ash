// ============================================================================
// SANCTUM OF ASH - Shared Constants, Math & Cross-Module Contracts
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  // --------------------------------------------------------------------------
  // Tile & World Constants
  // --------------------------------------------------------------------------
  SOA.TILE_SIZE = 2.0; // World units per tile

  SOA.TILES = {
    VOID: 0,
    FLOOR: 1,
    WALL: 2,
    CARPET: 3,      // Cathedral altar carpet / Town cobble path
    LAVA: 4,        // Molten Sanctum glowing magma pit (impassable)
    WATER: 5,       // Blighted toxic pool / Town puddle (impassable or slow)
    GRASS: 6,       // Town lush grass (walkable)
    COBBLE: 7,      // Town cobblestone path (walkable)
    PILLAR: 8,      // Tall fluted pillar / column (blocks movement & casts shadow)
    STAIRS_DOWN: 9, // Portal/stairs to next floor
    STAIRS_UP: 10,  // Return to previous floor / town
    WAYPOINT: 11,   // Glowing fast-travel pad
    BRIDGE: 12      // Walkable weathered stone bridge over water/chasm
  };

  SOA.BIOMES = {
    town: {
      id: 'town',
      name: 'Oakhaven Encampment',
      subtitle: 'Sanctuary of the Ashborn',
      floors: [0],
      // D2R Rogue Encampment twilight: rich overcast dusk, cold wet stone vs warm firelight
      ambientTop: [0.11, 0.145, 0.125],
      ambientBottom: [0.042, 0.040, 0.032],
      sunDir: [-0.46, -0.78, -0.42],
      sunColor: [0.72, 0.74, 0.66],
      sunIntensity: 0.68,
      fogColor: [0.028, 0.036, 0.030],
      fogStart: 22,
      fogEnd: 52,
      floorTex: 'grass_town',
      altFloorTex: 'dirt_cobble',
      wallTex: 'stone_rubble_mossy',
      accentLight: [1.0, 0.50, 0.14],
      isSafe: true,
      minLevel: 1
    },
    cathedral: {
      id: 'cathedral',
      name: 'Sunken Cathedral',
      subtitle: 'Halls of the Moonlit Heresy',
      floors: [1, 2],
      // Deep cold moonlit contrast: ink-indigo shadows pierced by pale silver-blue moonlight & amber candles
      ambientTop: [0.048, 0.088, 0.175],
      ambientBottom: [0.014, 0.020, 0.038],
      sunDir: [-0.5, -0.80, -0.32],
      sunColor: [0.42, 0.66, 1.0],
      sunIntensity: 0.94,
      fogColor: [0.012, 0.018, 0.036],
      fogStart: 16,
      fogEnd: 42,
      floorTex: 'flagstone_cathedral',
      altFloorTex: 'crimson_carpet',
      wallTex: 'cathedral_wall',
      accentLight: [1.0, 0.48, 0.12],
      isSafe: false,
      minLevel: 1
    },
    catacombs: {
      id: 'catacombs',
      name: 'Blighted Catacombs',
      subtitle: 'Vaults of the Plague Warden',
      floors: [3, 4],
      // D2R Andariel Catacombs: cold damp slate moonlight vs ink-black crevices, warmed by amber torches
      // (zero radioactive green soup — toxic pools stay tiny localized accents only)
      ambientTop: [0.045, 0.054, 0.064],
      ambientBottom: [0.012, 0.014, 0.016],
      sunDir: [-0.38, -0.84, -0.36],
      sunColor: [0.46, 0.56, 0.68],
      sunIntensity: 0.46,
      fogColor: [0.011, 0.013, 0.016],
      fogStart: 14,
      fogEnd: 38,
      floorTex: 'catacomb_floor',
      altFloorTex: 'catacomb_floor',
      wallTex: 'catacomb_wall',
      accentLight: [1.0, 0.46, 0.12],
      isSafe: false,
      minLevel: 4
    },
    molten: {
      id: 'molten',
      name: 'Molten Sanctum',
      subtitle: 'Crucible of the Dread Lord',
      floors: [5, 6],
      // Deep obsidian volcanic contrast: charcoal-black basalt, ember-lit underbelly, hard magma accents
      ambientTop: [0.075, 0.072, 0.092],
      ambientBottom: [0.095, 0.032, 0.014],
      sunDir: [-0.42, -0.82, -0.38],
      sunColor: [0.72, 0.70, 0.78],
      sunIntensity: 0.56,
      fogColor: [0.026, 0.012, 0.011],
      fogStart: 16,
      fogEnd: 42,
      floorTex: 'obsidian_floor',
      altFloorTex: 'stone_bridge_wet',
      wallTex: 'obsidian_wall',
      accentLight: [1.0, 0.40, 0.08],
      isSafe: false,
      minLevel: 7
    }
  };

  SOA.FLOOR_LIST = [
    { floor: 0, biome: 'town',      name: 'Oakhaven Encampment',     level: 1, boss: null },
    { floor: 1, biome: 'cathedral', name: 'Sunken Cathedral — Nave', level: 1, boss: null },
    { floor: 2, biome: 'cathedral', name: 'Sunken Cathedral — Altar',level: 3, boss: 'archbishop' },
    { floor: 3, biome: 'catacombs', name: 'Blighted Catacombs — Crypts', level: 5, boss: null },
    { floor: 4, biome: 'catacombs', name: 'Blighted Catacombs — Ossuary', level: 7, boss: 'plague_warden' },
    { floor: 5, biome: 'molten',    name: 'Molten Sanctum — Caldera', level: 9, boss: null },
    { floor: 6, biome: 'molten',    name: 'Molten Sanctum — Throne of Ash', level: 11, boss: 'dread_lord' }
  ];

  // --------------------------------------------------------------------------
  // Rarity & Item Slot Definitions
  // --------------------------------------------------------------------------
  SOA.RARITY = {
    common:    { id: 'common',    name: 'Common',    color: '#c8c4bc', glow: 'rgba(200,196,188,0.25)', beamColor: null,              mult: 1.0,  affixes: 0 },
    magic:     { id: 'magic',     name: 'Magic',     color: '#5fa4ff', glow: 'rgba(95,164,255,0.45)',  beamColor: [0.35, 0.64, 1.0], mult: 1.25, affixes: 1 },
    rare:      { id: 'rare',      name: 'Rare',      color: '#ffd447', glow: 'rgba(255,212,71,0.55)',  beamColor: [1.0, 0.84, 0.25], mult: 1.55, affixes: 2 },
    epic:      { id: 'epic',      name: 'Epic',      color: '#c76bff', glow: 'rgba(199,107,255,0.65)', beamColor: [0.78, 0.35, 1.0], mult: 1.9,  affixes: 3 },
    legendary: { id: 'legendary', name: 'Legendary', color: '#ff7b1c', glow: 'rgba(255,123,28,0.85)',  beamColor: [1.0, 0.45, 0.08], mult: 2.35, affixes: 4 }
  };

  SOA.SLOTS = ['weapon', 'offhand', 'helmet', 'armor', 'gloves', 'boots', 'ring', 'amulet'];

  SOA.SLOT_LABELS = {
    weapon: 'Weapon',
    offhand: 'Off-Hand',
    helmet: 'Helm',
    armor: 'Chest',
    gloves: 'Gloves',
    boots: 'Boots',
    ring: 'Ring',
    amulet: 'Amulet'
  };

  // --------------------------------------------------------------------------
  // 3 Playable Classes & Abilities
  // --------------------------------------------------------------------------
  SOA.CLASSES = {
    warrior: {
      id: 'warrior',
      name: 'Warrior',
      title: 'Ironbound Vanguard',
      lore: 'Blackened plate and brutal steel. The Vanguard cleaves demonic hordes and shatters stone with seismic fury.',
      primaryStat: 'str',
      accentColor: '#e85d3f',
      auraColor: [1.0, 0.58, 0.24],
      baseStats: { str: 14, dex: 8, int: 6, vit: 14, maxHp: 160, maxMp: 65, speed: 6.2, armor: 18 },
      preferredWeapons: ['sword', 'greatsword', 'axe', 'hammer'],
      preferredOffhand: 'shield',
      defaultAppearance: {
        skinColor: [0.68, 0.50, 0.38],
        armorColor: [0.24, 0.26, 0.30],
        cloakColor: [0.26, 0.05, 0.05],
        trimColor: [0.80, 0.62, 0.26]
      },
      skills: [
        { id: 'w_cleave',    key: 'LMB', name: 'Iron Cleave',     mana: 0,  cd: 0.36, desc: 'Sweep your weapon in a wide arc, hitting all enemies in front. Every 3rd strike deals +45% damage.' },
        { id: 'w_whirlwind', key: 'RMB', name: 'Whirlwind',       mana: 14, cd: 1.4,  desc: 'Spin furiously with glowing steel, slashing all nearby enemies 4 times while moving.' },
        { id: 'w_leap',      key: 'Q',   name: 'Leap Slam',       mana: 18, cd: 5.0,  desc: 'Vault toward the cursor and smash the earth, dealing heavy AoE damage and stunning foes for 1.8s.' },
        { id: 'w_warcry',    key: 'W',   name: 'Shattering Roar', mana: 20, cd: 8.5,  desc: 'Unleash a battle cry knocking back foes, granting +40% Armor and +25% Attack Speed for 7s.' },
        { id: 'w_seismic',   key: 'E',   name: 'Seismic Shatter', mana: 24, cd: 6.0,  desc: 'Slam the ground to send a blazing molten shockwave forward, scorching enemies in a cone.' },
        { id: 'w_avatar',    key: 'R',   name: 'Avatar of Ash',   mana: 35, cd: 20.0, desc: 'Ignite with titan fury for 10s: +45% Damage, 15% Lifesteal, and a blazing fire aura.' }
      ],
      passives: [
        { id: 'p_w_juggernaut', name: 'Ironclad',       maxRank: 5, desc: '+12% Max Health and +8 Armor per rank.' },
        { id: 'p_w_cleaver',    name: 'Brutal Strikes', maxRank: 5, desc: '+8% Weapon Damage and +4% Crit Chance per rank.' },
        { id: 'p_w_bloodlust',  name: 'Bloodthirst',    maxRank: 5, desc: '+3% Lifesteal and +6 HP on kill per rank.' },
        { id: 'p_w_fortune',    name: 'War Spoils',     maxRank: 5, desc: '+15% Gold & Magic Find per rank.' }
      ]
    },

    archer: {
      id: 'archer',
      name: 'Archer',
      title: 'Shadowstalker Ranger',
      lore: 'A swift shadow of the wilds who rains frost-tipped arrows from the gloom and vanishes into silver mist.',
      primaryStat: 'dex',
      accentColor: '#3fd48a',
      auraColor: [0.35, 0.92, 0.65],
      baseStats: { str: 8, dex: 15, int: 8, vit: 10, maxHp: 120, maxMp: 95, speed: 7.2, armor: 10 },
      preferredWeapons: ['bow', 'crossbow'],
      preferredOffhand: 'quiver',
      defaultAppearance: {
        skinColor: [0.74, 0.56, 0.44],
        armorColor: [0.28, 0.21, 0.15],
        cloakColor: [0.16, 0.22, 0.16],
        trimColor: [0.68, 0.54, 0.30]
      },
      skills: [
        { id: 'a_shot',     key: 'LMB', name: 'Swift Shot',      mana: 0,  cd: 0.28, desc: 'Fire a razor-sharp arrow. Every 3rd shot looses twin piercing arrows.' },
        { id: 'a_volley',   key: 'RMB', name: 'Frost Volley',    mana: 16, cd: 1.6,  desc: 'Unleash a fan of 5 frost-imbued arrows that pierce and chill enemies for 3s.' },
        { id: 'a_vault',    key: 'Q',   name: 'Shadow Vault',    mana: 14, cd: 4.0,  desc: 'Tumble swiftly toward the cursor, dropping exploding caltrops that slow and bleed pursuers.' },
        { id: 'a_rail',     key: 'W',   name: 'Storm Piercer',   mana: 22, cd: 5.5,  desc: 'Fire a crackling lightning arrow that pierces every foe in a long beam for massive crit damage.' },
        { id: 'a_trap',     key: 'E',   name: 'Venom Snare',     mana: 20, cd: 7.0,  desc: 'Deploy a runic snare that erupts in emerald poison, rooting and corroding enemies over 5s.' },
        { id: 'a_rain',     key: 'R',   name: 'Rain of Starfire',mana: 38, cd: 16.0, desc: 'Call down a glowing tempest of 28 starfire arrows across the target zone over 3.5s.' }
      ],
      passives: [
        { id: 'p_a_deadeye',   name: 'Deadeye',        maxRank: 5, desc: '+5% Crit Chance and +20% Crit Damage per rank.' },
        { id: 'p_a_windstep',  name: 'Windrunner',     maxRank: 5, desc: '+6% Move Speed and +8% Attack Speed per rank.' },
        { id: 'p_a_venom',     name: 'Toxic Fletching',maxRank: 5, desc: '+10% Elemental & Poison Damage per rank.' },
        { id: 'p_a_fortune',   name: 'Scavenger',      maxRank: 5, desc: '+15% Gold & Magic Find per rank.' }
      ]
    },

    mage: {
      id: 'mage',
      name: 'Mage',
      title: 'Arcanist of the Rift',
      lore: 'Master of forbidden lightning, glacial frost, and celestial fire who reduces entire cathedrals to ash.',
      primaryStat: 'int',
      accentColor: '#569cff',
      auraColor: [0.42, 0.65, 1.0],
      baseStats: { str: 5, dex: 8, int: 16, vit: 9, maxHp: 105, maxMp: 145, speed: 6.4, armor: 7 },
      preferredWeapons: ['staff', 'wand'],
      preferredOffhand: 'focus',
      defaultAppearance: {
        skinColor: [0.76, 0.58, 0.45],
        armorColor: [0.09, 0.36, 0.24],
        cloakColor: [0.06, 0.24, 0.18],
        trimColor: [0.88, 0.68, 0.24]
      },
      skills: [
        { id: 'm_bolt',      key: 'LMB', name: 'Arcane Bolt',     mana: 0,  cd: 0.30, desc: 'Launch a luminous sapphire bolt that seeks nearby foes and restores 4 Mana on hit.' },
        { id: 'm_lightning', key: 'RMB', name: 'Chain Lightning', mana: 18, cd: 1.2,  desc: 'Call down jagged lightning from the heavens that arcs through up to 5 enemies.' },
        { id: 'm_blink',     key: 'Q',   name: 'Arcane Blink',    mana: 16, cd: 4.5,  desc: 'Teleport instantaneously to the cursor, discharging a shockwave at your arrival point.' },
        { id: 'm_frostnova', key: 'W',   name: 'Frost Nova',      mana: 22, cd: 6.5,  desc: 'Detonate an expanding ring of jagged frost, freezing all surrounding enemies solid for 2.6s.' },
        { id: 'm_meteor',    key: 'E',   name: 'Meteor Strike',   mana: 30, cd: 7.5,  desc: 'Summon a blazing molten meteor from the sky, shattering enemies and leaving burning magma.' },
        { id: 'm_tempest',   key: 'R',   name: 'Arcane Tempest',  mana: 45, cd: 18.0, desc: 'Surround yourself with an apocalyptic storm of lightning & firebolts for 7 seconds.' }
      ],
      passives: [
        { id: 'p_m_conduit',  name: 'Arcane Conduit', maxRank: 5, desc: '+18 Max Mana and +25% Mana Regen per rank.' },
        { id: 'p_m_cataclysm',name: 'Cataclysm',      maxRank: 5, desc: '+10% Spell Damage and +4% Crit Chance per rank.' },
        { id: 'p_m_ward',     name: 'Runic Barrier',  maxRank: 5, desc: '+10% Max Health and +8% Cooldown Reduction per rank.' },
        { id: 'p_m_fortune',  name: 'Relic Seeker',   maxRank: 5, desc: '+15% Gold & Magic Find per rank.' }
      ]
    }
  };

  // --------------------------------------------------------------------------
  // Lightweight Math & Seeded RNG Utilities
  // --------------------------------------------------------------------------
  SOA.Math = {
    clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    lerp(a, b, t) { return a + (b - a) * t; },
    dist2D(x1, z1, x2, z2) { return Math.hypot(x2 - x1, z2 - z1); },
    angle2D(x1, z1, x2, z2) { return Math.atan2(x2 - x1, z2 - z1); },
    randRange(a, b) { return a + Math.random() * (b - a); },
    randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
    pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; },

    createRNG(seed) {
      let s = (seed >>> 0) || 1337;
      return function () {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },

    // Column-major 4x4 matrix helpers for WebGL2
    mat4Create() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    mat4Identity(out) {
      out.fill(0);
      out[0] = out[5] = out[10] = out[15] = 1;
      return out;
    },
    mat4Multiply(out, a, b) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3],
            a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
            a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11],
            a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      let b0, b1, b2, b3;
      b0 = b[0]; b1 = b[1]; b2 = b[2]; b3 = b[3];
      out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
      out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
      out[8]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[9]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
      out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      return out;
    },
    mat4Perspective(out, fovy, aspect, near, far) {
      const f = 1.0 / Math.tan(fovy / 2);
      const nf = 1 / (near - far);
      out.fill(0);
      out[0] = f / aspect;
      out[5] = f;
      out[10] = (far + near) * nf;
      out[11] = -1;
      out[14] = 2 * far * near * nf;
      return out;
    },
    mat4Ortho(out, left, right, bottom, top, near, far) {
      const lr = 1 / (left - right);
      const bt = 1 / (bottom - top);
      const nf = 1 / (near - far);
      out.fill(0);
      out[0] = -2 * lr;
      out[5] = -2 * bt;
      out[10] = 2 * nf;
      out[12] = (left + right) * lr;
      out[13] = (top + bottom) * bt;
      out[14] = (far + near) * nf;
      out[15] = 1;
      return out;
    },
    mat4LookAt(out, eye, center, up) {
      let x0, x1, x2, y0, y1, y2, z0, z1, z2, len;
      z0 = eye[0] - center[0]; z1 = eye[1] - center[1]; z2 = eye[2] - center[2];
      len = Math.hypot(z0, z1, z2) || 1;
      z0 /= len; z1 /= len; z2 /= len;
      x0 = up[1] * z2 - up[2] * z1;
      x1 = up[2] * z0 - up[0] * z2;
      x2 = up[0] * z1 - up[1] * z0;
      len = Math.hypot(x0, x1, x2) || 1;
      x0 /= len; x1 /= len; x2 /= len;
      y0 = z1 * x2 - z2 * x1;
      y1 = z2 * x0 - z0 * x2;
      y2 = z0 * x1 - z1 * x0;
      out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0;
      out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0;
      out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
      out[12] = -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]);
      out[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]);
      out[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]);
      out[15] = 1;
      return out;
    },
    mat4TRS(out, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      const cy = Math.cos(ry), syr = Math.sin(ry);
      const cz = Math.cos(rz), szr = Math.sin(rz);
      // Y * X * Z rotation order
      const m00 = cy * cz + syr * sxr * szr;
      const m01 = cx * szr;
      const m02 = -syr * cz + cy * sxr * szr;
      const m10 = -cy * szr + syr * sxr * cz;
      const m11 = cx * cz;
      const m12 = syr * szr + cy * sxr * cz;
      const m20 = syr * cx;
      const m21 = -sxr;
      const m22 = cy * cx;
      out[0] = m00 * sx; out[1] = m01 * sx; out[2] = m02 * sx; out[3] = 0;
      out[4] = m10 * sy; out[5] = m11 * sy; out[6] = m12 * sy; out[7] = 0;
      out[8] = m20 * sz; out[9] = m21 * sz; out[10] = m22 * sz; out[11] = 0;
      out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
      return out;
    },
    mat4Invert(out, a) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3],
            a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
            a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11],
            a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10,
            b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
            b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
            b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
            b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31,
            b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!det) return null;
      det = 1.0 / det;
      out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
      out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
      out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
      out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
      out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
      out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
      out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
      out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
      out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return out;
    }
  };

  // --------------------------------------------------------------------------
  // Simple Event Bus for Clean Decoupling (Combat -> UI / Audio / VFX)
  // --------------------------------------------------------------------------
  const listeners = Object.create(null);
  SOA.Events = {
    on(evt, fn) {
      (listeners[evt] = listeners[evt] || []).push(fn);
    },
    off(evt, fn) {
      if (!listeners[evt]) return;
      listeners[evt] = listeners[evt].filter(f => f !== fn);
    },
    emit(evt, data) {
      const list = listeners[evt];
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        try { list[i](data); } catch (e) { console.error('[SOA Event Error]', evt, e); }
      }
    }
  };

  // --------------------------------------------------------------------------
  // Shared Runtime State Skeleton (populated by 06_world & 07_combat)
  // --------------------------------------------------------------------------
  SOA.State = {
    mode: 'title', // 'title' | 'playing' | 'dead' | 'victory'
    previewClass: 'warrior',
    time: 0,
    dt: 0,
    paused: false,
    showAllLootLabels: false,
    camera: { x: 0, y: 0, z: 0, zoom: 1.0, targetZoom: 1.0, shake: 0, shakeX: 0, shakeY: 0 },
    settings: {
      controlMode: 'hybrid', // 'hybrid' (WASD + Mouse) | 'wasd' (Twin-stick Action) | 'classic' (Diablo Click-to-Move)
      autoPickupGold: true,
      smartCast: true,
      foliageDensity: 'high',
      graphicsQuality: 'high', // 'high' | 'medium' | 'low'
      showControlHints: true,
      masterVolume: 0.78,
      musicVolume: 0.55
    },
    mouse: { x: 0, y: 0, worldX: 0, worldZ: 0, downLeft: false, downRight: false, hoveredEntity: null, hoveredLoot: null, hoveredInteractable: null },
    keys: Object.create(null),
    floor: 0,
    biomeId: 'town',
    unlockedFloors: [0, 1],
    townPortal: null, // { floor, x, z }
    player: null,
    map: null,
    enemies: [],
    npcs: [],
    props: [],
    chests: [],
    shrines: [],
    lootDrops: [],
    projectiles: [],
    aoeEffects: [],
    particles: [],
    lightningBolts: [],
    slashArcs: [],
    decals: [],
    floatingTexts: [],
    quests: [],
    stash: [],
    merchantStock: { blacksmith: [], apothecary: [] },
    activeModal: null, // null | 'inventory' | 'skills' | 'blacksmith' | 'apothecary' | 'quests' | 'stash' | 'waypoints' | 'controls'
    bossActive: null
  };
})(window);
