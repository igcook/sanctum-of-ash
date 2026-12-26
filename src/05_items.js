// ============================================================================
// SANCTUM OF ASH - Items, 16 Handcrafted Legendaries, Affixes, Stats & Quests
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const M = SOA.Math;

  let nextItemUid = 1;
  function makeItemId() {
    return 'itm_' + (nextItemUid++) + '_' + Math.floor(Math.random() * 1e6).toString(36);
  }

  function emptyStats() {
    return {
      dmgMin: 0, dmgMax: 0, armor: 0,
      str: 0, dex: 0, int: 0, vit: 0,
      maxHp: 0, maxMp: 0,
      critChance: 0, critDmg: 0,
      atkSpeed: 0, moveSpeed: 0,
      lifesteal: 0, magicFind: 0, cdr: 0,
      goldFind: 0, spellDmg: 0
    };
  }

  const WEAPON_BASES = {
    sword:      { name: 'Longsword',      dmgMin: 7,  dmgMax: 13, atkSpeed: 4,  tint: [0.76, 0.78, 0.82] },
    greatsword: { name: 'Greatsword',     dmgMin: 11, dmgMax: 19, atkSpeed: -4, tint: [0.70, 0.72, 0.78] },
    axe:        { name: 'Battle Axe',     dmgMin: 9,  dmgMax: 17, atkSpeed: 0,  tint: [0.68, 0.65, 0.62] },
    hammer:     { name: 'Warhammer',      dmgMin: 10, dmgMax: 21, atkSpeed: -5, tint: [0.62, 0.60, 0.64] },
    bow:        { name: 'Recurve Bow',    dmgMin: 7,  dmgMax: 14, atkSpeed: 6,  tint: [0.58, 0.42, 0.26] },
    crossbow:   { name: 'Arbalest',       dmgMin: 10, dmgMax: 18, atkSpeed: -2, tint: [0.48, 0.36, 0.26] },
    staff:      { name: 'Arcane Staff',   dmgMin: 8,  dmgMax: 15, atkSpeed: 0,  tint: [0.48, 0.34, 0.22] },
    wand:       { name: 'Runed Wand',     dmgMin: 6,  dmgMax: 12, atkSpeed: 8,  tint: [0.52, 0.42, 0.66] }
  };

  const OFFHAND_BASES = {
    shield:       { name: 'Kite Shield',   armor: 10, tint: [0.58, 0.56, 0.54] },
    tower_shield: { name: 'Tower Shield',  armor: 16, tint: [0.52, 0.54, 0.58] },
    quiver:       { name: 'Leather Quiver',armor: 4,  dex: 3, atkSpeed: 6, tint: [0.45, 0.32, 0.20] },
    focus:        { name: 'Eldritch Tome', armor: 4,  int: 3, maxMp: 18,   tint: [0.36, 0.24, 0.54] }
  };

  const HELMET_BASES = {
    helm_knight: { name: 'Knight Helm',     armor: 9,  tint: [0.64, 0.66, 0.70] },
    helm_horned: { name: 'Horned Visor',    armor: 11, tint: [0.42, 0.38, 0.36] },
    helm_hood:   { name: 'Shadow Hood',     armor: 5,  dex: 2, tint: [0.22, 0.28, 0.24] },
    helm_crown:  { name: 'Iron Crown',      armor: 7,  int: 2, tint: [0.78, 0.68, 0.34] },
    helm_wizard: { name: 'Archmage Hat',    armor: 4,  int: 3, tint: [0.24, 0.20, 0.48] }
  };

  const ARMOR_BASES = {
    plate:   { name: 'Warplate',       armor: 18, tint: [0.52, 0.54, 0.58] },
    leather: { name: 'Brigandine',     armor: 11, tint: [0.32, 0.26, 0.20] },
    robe:    { name: 'Silk Vestments', armor: 7,  maxMp: 20, tint: [0.24, 0.22, 0.48] }
  };

  const SLOT_BASES = {
    gloves: { name: 'Gauntlets', armor: 5, tint: [0.46, 0.44, 0.42] },
    boots:  { name: 'Greaves',   armor: 5, moveSpeed: 5, tint: [0.42, 0.38, 0.34] },
    ring:   { name: 'Signet Ring', armor: 0, tint: [0.82, 0.68, 0.28] },
    amulet: { name: 'Talisman',    armor: 0, tint: [0.76, 0.58, 0.32] }
  };

  const CONSUMABLES = {
    hp_potion:    { name: 'Crimson Vial',       value: 35,  desc: 'Restores 45% of Max Health immediately.', colorTint: [0.95, 0.18, 0.22] },
    mp_potion:    { name: 'Sapphire Vial',      value: 35,  desc: 'Restores 50% of Max Mana immediately.', colorTint: [0.24, 0.52, 1.0] },
    rejuv_potion: { name: 'Rejuvenation Flask', value: 75,  desc: 'Restores 65% Health and 65% Mana.', colorTint: [0.78, 0.32, 0.96] },
    elixir_power: { name: 'Elixir of Fury',     value: 110, desc: '+25% Damage & +10% Crit Chance for 45s.', colorTint: [1.0, 0.48, 0.14] },
    elixir_haste: { name: 'Elixir of Zephyr',   value: 110, desc: '+25% Attack Speed & +20% Move Speed for 45s.', colorTint: [0.24, 0.95, 0.68] },
    portal_scroll:{ name: 'Scroll of Return',   value: 45,  desc: 'Opens a glowing Town Portal back to Oakhaven.', colorTint: [0.42, 0.78, 1.0] }
  };

  const PREFIXES = [
    { name: 'Blazing',     el: 'fire',      tint: [1.0, 0.42, 0.14], apply: (s, lv) => { s.dmgMax += 3 + lv * 2; s.critDmg += 10; } },
    { name: 'Glacial',     el: 'frost',     tint: [0.38, 0.78, 1.0], apply: (s, lv) => { s.dmgMin += 2 + lv; s.int += 2 + Math.floor(lv / 2); } },
    { name: 'Stormforged', el: 'lightning', tint: [0.58, 0.82, 1.0], apply: (s, lv) => { s.dmgMax += 2 + lv * 2; s.atkSpeed += 6; } },
    { name: 'Venomous',    el: 'poison',    tint: [0.32, 0.94, 0.46], apply: (s, lv) => { s.dmgMin += 2 + lv; s.dex += 2 + Math.floor(lv / 2); } },
    { name: 'Runic',       el: 'arcane',    tint: [0.72, 0.44, 1.0], apply: (s, lv) => { s.int += 3 + Math.floor(lv / 2); s.maxMp += 12 + lv * 3; } },
    { name: 'Vampiric',    el: 'shadow',    tint: [0.85, 0.18, 0.28], apply: (s, lv) => { s.lifesteal += 3 + Math.floor(lv / 3); s.maxHp += 10 + lv * 4; } },
    { name: 'Umbral',      el: 'shadow',    tint: [0.48, 0.22, 0.72], apply: (s, lv) => { s.dmgMax += 2 + lv; s.critChance += 2 + Math.floor(lv / 4); s.lifesteal += 2 + Math.floor(lv / 4); } },
    { name: 'Obsidian',    el: null,        tint: [0.24, 0.24, 0.28], apply: (s, lv) => { s.armor += 6 + lv * 3; s.vit += 2 + Math.floor(lv / 2); } },
    { name: 'Brutal',      el: null,        tint: [0.82, 0.32, 0.24], apply: (s, lv) => { s.str += 3 + Math.floor(lv / 2); s.dmgMax += 2 + lv; } },
    { name: 'Keen',        el: null,        tint: [0.74, 0.86, 0.72], apply: (s, lv) => { s.critChance += 4 + Math.floor(lv / 3); s.dex += 2 + Math.floor(lv / 2); } },
    { name: 'Gilded',      el: null,        tint: [1.0, 0.82, 0.28], apply: (s, lv) => { s.magicFind += 12 + lv * 2; s.goldFind += 15 + lv * 2; } },
    { name: 'Stalwart',    el: null,        tint: [0.66, 0.70, 0.76], apply: (s, lv) => { s.vit += 3 + Math.floor(lv / 2); s.maxHp += 18 + lv * 6; } },
    { name: 'Astral',      el: 'arcane',    tint: [0.46, 0.62, 1.0], apply: (s, lv) => { s.cdr += 5 + Math.floor(lv / 3); s.spellDmg += 8 + lv; } }
  ];

  const SUFFIXES = [
    { name: 'of Slaughter',   apply: (s, lv) => { s.dmgMax += 3 + lv * 2; s.critDmg += 12; } },
    { name: 'of the Titan',   apply: (s, lv) => { s.str += 3 + lv; s.vit += 2 + Math.floor(lv / 2); } },
    { name: 'of Alacrity',    apply: (s, lv) => { s.atkSpeed += 6 + Math.floor(lv / 2); s.moveSpeed += 4; } },
    { name: 'of Fortune',     apply: (s, lv) => { s.magicFind += 14 + lv * 2; s.goldFind += 18 + lv * 2; } },
    { name: 'of the Fox',     apply: (s, lv) => { s.dex += 3 + lv; s.critChance += 4; } },
    { name: 'of the Archmage',apply: (s, lv) => { s.int += 3 + lv; s.maxMp += 16 + lv * 4; } },
    { name: 'of Vitality',    apply: (s, lv) => { s.maxHp += 22 + lv * 8; s.vit += 2 + Math.floor(lv / 2); } },
    { name: 'of Precision',   apply: (s, lv) => { s.critChance += 5 + Math.floor(lv / 3); s.critDmg += 15; } },
    { name: 'of the Leech',   apply: (s, lv) => { s.lifesteal += 3 + Math.floor(lv / 3); } },
    { name: 'of Mastery',     apply: (s, lv) => { s.cdr += 6 + Math.floor(lv / 3); s.spellDmg += 8 + lv; } },
    { name: 'of the Bastion', apply: (s, lv) => { s.armor += 8 + lv * 3; s.maxHp += 14 + lv * 5; } },
    { name: 'of the Wind',    apply: (s, lv) => { s.moveSpeed += 7 + Math.floor(lv / 2); s.atkSpeed += 4; } }
  ];

  // 16 Handcrafted Legendary / Unique Special Items
  const UNIQUES = {
    ashbringer: {
      uniqueId: 'ashbringer', name: "Ashbringer's Edge", slot: 'weapon', subtype: 'greatsword',
      enchantElement: 'fire', colorTint: [1.0, 0.36, 0.08],
      uniqueDesc: 'Strikes ignite foes with hellfire, and slain enemies erupt in a fiery blast.',
      base: { dmgMin: 22, dmgMax: 38, str: 14, vit: 8, critChance: 10, critDmg: 28, atkSpeed: 8 }
    },
    tempest_call: {
      uniqueId: 'tempest_call', name: 'Tempest Call', slot: 'weapon', subtype: 'staff',
      enchantElement: 'lightning', colorTint: [0.45, 0.78, 1.0],
      uniqueDesc: 'Attacks have a 30% chance to call down a bolt of crackling sky lightning.',
      base: { dmgMin: 18, dmgMax: 34, int: 16, maxMp: 35, critChance: 10, spellDmg: 22, cdr: 8 }
    },
    frostbite_bow: {
      uniqueId: 'frostbite_bow', name: 'Frostbite Recurve', slot: 'weapon', subtype: 'bow',
      enchantElement: 'frost', colorTint: [0.36, 0.84, 1.0],
      uniqueDesc: 'Arrows chill foes on hit, and frozen enemies shatter into piercing ice splinters.',
      base: { dmgMin: 19, dmgMax: 33, dex: 16, atkSpeed: 16, critChance: 12, critDmg: 24 }
    },
    doomhammer: {
      uniqueId: 'doomhammer', name: "Sulfuron's Maw", slot: 'weapon', subtype: 'hammer',
      enchantElement: 'fire', colorTint: [1.0, 0.44, 0.12],
      uniqueDesc: 'Heavy strikes unleash a scorching molten shockwave around your target.',
      base: { dmgMin: 24, dmgMax: 44, str: 16, vit: 10, critDmg: 35 }
    },
    vampiric_fang: {
      uniqueId: 'vampiric_fang', name: 'Sanguine Fang', slot: 'weapon', subtype: 'sword',
      enchantElement: 'shadow', colorTint: [0.92, 0.14, 0.24],
      uniqueDesc: '+10% Lifesteal, and critical strikes restore 5% of your Max Health.',
      base: { dmgMin: 18, dmgMax: 30, str: 10, dex: 10, lifesteal: 10, critChance: 12, atkSpeed: 10 }
    },
    nightfall_xbow: {
      uniqueId: 'nightfall_xbow', name: 'Nightfall Repeater', slot: 'weapon', subtype: 'crossbow',
      enchantElement: 'poison', colorTint: [0.28, 0.96, 0.44],
      uniqueDesc: 'Fires an extra bonus venom bolt on every single attack.',
      base: { dmgMin: 20, dmgMax: 34, dex: 15, atkSpeed: 14, critChance: 10 }
    },
    void_scepter: {
      uniqueId: 'void_scepter', name: 'Scepter of the Rift', slot: 'weapon', subtype: 'wand',
      enchantElement: 'arcane', colorTint: [0.76, 0.36, 1.0],
      uniqueDesc: '+25% Spell Damage, and every slain foe restores 12 Mana.',
      base: { dmgMin: 15, dmgMax: 27, int: 18, maxMp: 40, spellDmg: 25, critChance: 10, cdr: 10 }
    },
    aegis_dawn: {
      uniqueId: 'aegis_dawn', name: 'Aegis of Dawn', slot: 'offhand', subtype: 'tower_shield',
      enchantElement: 'fire', colorTint: [1.0, 0.72, 0.24],
      uniqueDesc: '+35 Armor, and taking damage blasts nearby foes with holy fire.',
      base: { armor: 35, vit: 14, str: 8, maxHp: 65 }
    },
    soulweaver_tome: {
      uniqueId: 'soulweaver_tome', name: "Soulweaver's Grimoire", slot: 'offhand', subtype: 'focus',
      enchantElement: 'arcane', colorTint: [0.64, 0.42, 1.0],
      uniqueDesc: '-18% Cooldowns and +35 Max Mana.',
      base: { int: 14, maxMp: 35, cdr: 18, spellDmg: 15, armor: 8 }
    },
    windrunner_quiver: {
      uniqueId: 'windrunner_quiver', name: 'Quiver of Endless Gale', slot: 'offhand', subtype: 'quiver',
      enchantElement: 'lightning', colorTint: [0.44, 0.94, 0.78],
      uniqueDesc: '+22% Attack Speed and +15% Move Speed.',
      base: { dex: 14, atkSpeed: 22, moveSpeed: 15, critChance: 8, armor: 6 }
    },
    crown_fallen: {
      uniqueId: 'crown_fallen', name: 'Crown of the Fallen King', slot: 'helmet', subtype: 'helm_crown',
      enchantElement: 'arcane', colorTint: [0.95, 0.80, 0.28], visualVariant: 'crown',
      uniqueDesc: '+15 to all Attributes and +25% Magic Find.',
      base: { armor: 18, str: 15, dex: 15, int: 15, vit: 15, magicFind: 25, maxHp: 45 }
    },
    helm_diablo: {
      uniqueId: 'helm_diablo', name: 'Visage of the Horned Lord', slot: 'helmet', subtype: 'helm_horned',
      enchantElement: 'fire', colorTint: [0.98, 0.26, 0.10], visualVariant: 'horned',
      uniqueDesc: '+25% Crit Damage and a radiating fire aura that burns nearby foes.',
      base: { armor: 24, str: 12, vit: 12, critDmg: 25, critChance: 6, maxHp: 50 }
    },
    shadow_cowl: {
      uniqueId: 'shadow_cowl', name: "Nightstalker's Cowl", slot: 'helmet', subtype: 'helm_hood',
      enchantElement: 'poison', colorTint: [0.22, 0.88, 0.48], visualVariant: 'hood',
      uniqueDesc: '+12% Crit Chance and +20% Dodge speed & distance.',
      base: { armor: 12, dex: 14, critChance: 12, moveSpeed: 10, atkSpeed: 8 }
    },
    heart_magma: {
      uniqueId: 'heart_magma', name: 'Carapace of the Caldera', slot: 'armor', subtype: 'plate',
      enchantElement: 'fire', colorTint: [0.96, 0.34, 0.08], visualVariant: 'plate',
      uniqueDesc: 'Massive Armor & Vitality; scorching magma thorns burn attackers.',
      base: { armor: 46, vit: 20, str: 12, maxHp: 110 }
    },
    ring_avarice: {
      uniqueId: 'ring_avarice', name: 'Band of the Gilded Crypt', slot: 'ring', subtype: 'ring',
      enchantElement: null, colorTint: [1.0, 0.84, 0.22],
      uniqueDesc: '+45% Gold & Magic Find and +8% Crit Chance.',
      base: { goldFind: 45, magicFind: 45, critChance: 8, maxHp: 30, str: 5, dex: 5, int: 5 }
    },
    amulet_phoenix: {
      uniqueId: 'amulet_phoenix', name: 'Phoenix Tear Amulet', slot: 'amulet', subtype: 'amulet',
      enchantElement: 'fire', colorTint: [1.0, 0.48, 0.14],
      uniqueDesc: 'Once every 60s, fatal damage instead revives you with 50% HP in a fiery blast!',
      base: { vit: 12, maxHp: 75, critChance: 8, critDmg: 20, str: 6, int: 6, dex: 6 }
    }
  };

  const UNIQUE_KEYS = Object.keys(UNIQUES);

  function scaleUniqueStats(base, level) {
    const mult = 1 + Math.max(0, level - 3) * 0.095;
    const s = emptyStats();
    for (const k of Object.keys(base)) {
      if (k === 'dmgMin' || k === 'dmgMax' || k === 'armor' || k === 'maxHp' || k === 'maxMp' ||
          k === 'str' || k === 'dex' || k === 'int' || k === 'vit') {
        s[k] = Math.round(base[k] * mult);
      } else {
        s[k] = base[k];
      }
    }
    return s;
  }

  function pickWeaponSubtype(classId) {
    if (classId && SOA.CLASSES[classId] && Math.random() < 0.72) {
      return M.pick(SOA.CLASSES[classId].preferredWeapons);
    }
    return M.pick(Object.keys(WEAPON_BASES));
  }

  function pickOffhandSubtype(classId) {
    if (classId === 'warrior' && Math.random() < 0.75) return M.pick(['shield', 'tower_shield']);
    if (classId === 'archer' && Math.random() < 0.75) return 'quiver';
    if (classId === 'mage' && Math.random() < 0.75) return 'focus';
    return M.pick(Object.keys(OFFHAND_BASES));
  }

  function pickHelmetSubtype(classId) {
    if (classId === 'warrior' && Math.random() < 0.7) return M.pick(['helm_knight', 'helm_horned', 'helm_crown']);
    if (classId === 'archer' && Math.random() < 0.7) return M.pick(['helm_hood', 'helm_crown']);
    if (classId === 'mage' && Math.random() < 0.7) return M.pick(['helm_wizard', 'helm_crown']);
    return M.pick(Object.keys(HELMET_BASES));
  }

  function pickArmorSubtype(classId) {
    if (classId === 'warrior' && Math.random() < 0.75) return 'plate';
    if (classId === 'archer' && Math.random() < 0.75) return 'leather';
    if (classId === 'mage' && Math.random() < 0.75) return 'robe';
    return M.pick(Object.keys(ARMOR_BASES));
  }

  function rollRarity(level, magicFind, minRarity) {
    const order = ['common', 'magic', 'rare', 'epic', 'legendary'];
    const minIdx = minRarity ? Math.max(0, order.indexOf(minRarity)) : 0;
    const mf = (magicFind || 0) * 0.008;
    const r = Math.random();
    let leg = Math.min(0.18, 0.02 + level * 0.006 + mf * 0.045);
    let epi = Math.min(0.32, 0.075 + level * 0.012 + mf * 0.09);
    let rar = Math.min(0.50, 0.22 + level * 0.015 + mf * 0.14);
    let mag = 0.78;
    let idx = 0;
    if (r < leg) idx = 4;
    else if (r < leg + epi) idx = 3;
    else if (r < leg + epi + rar) idx = 2;
    else if (r < mag) idx = 1;
    else idx = 0;
    return order[Math.max(idx, minIdx)];
  }

  // --------------------------------------------------------------------------
  // Visual Variant, Thematic Element & Soft Stat Requirement Metadata
  // --------------------------------------------------------------------------
  const WEAPON_THEMATIC_ELEMENTS = {
    staff:      ['arcane', 'lightning', 'frost'],
    wand:       ['arcane', 'lightning', 'shadow'],
    bow:        ['frost', 'lightning', 'shadow'],
    crossbow:   ['shadow', 'frost', 'lightning'],
    sword:      ['fire', 'shadow', 'lightning'],
    greatsword: ['fire', 'lightning', 'shadow'],
    axe:        ['fire', 'shadow', 'lightning'],
    hammer:     ['fire', 'lightning', 'shadow']
  };

  function pickThematicWeaponElement(subtype, level, classId) {
    const table = WEAPON_THEMATIC_ELEMENTS[subtype] || ['fire', 'frost', 'lightning', 'shadow', 'arcane'];
    const seed = (level || 1) + (classId ? classId.length : 0) + (subtype ? subtype.length : 0);
    return table[Math.abs(seed) % table.length];
  }

  // Deterministic visual variant resolver for helmet & chest armor meshes:
  //   helmet: 'greathelm' | 'horned' | 'hood' | 'circlet' | 'crown' | 'wizard'
  //   armor:  'plate' | 'chainmail' | 'leather' | 'robe'
  //   all other slots: null
  function resolveVisualVariant(slot, subtype, opts) {
    opts = opts || {};
    if (slot === 'helmet') {
      if (opts.visualVariant) return opts.visualVariant;
      const rarity = opts.rarity || 'common';
      const level = opts.level || 1;
      const classId = opts.classId || '';
      switch (subtype) {
        case 'helm_knight': return 'greathelm';
        case 'helm_horned': return 'horned';
        case 'helm_hood':   return 'hood';
        case 'helm_wizard':
          // Higher-tier mage wizard hats lean into an arcane circlet look
          if (classId === 'mage' && (rarity === 'rare' || rarity === 'epic') && level >= 4) {
            return 'circlet';
          }
          return 'wizard';
        case 'helm_crown':
          if (opts.uniqueId === 'crown_fallen' || rarity === 'legendary' || rarity === 'epic') {
            return 'crown';
          }
          if (classId === 'mage') return 'circlet';
          if (classId === 'warrior' || classId === 'archer') return 'crown';
          // Low/mid-tier unclassed crowns lean circlet; higher tiers lean crown
          if (level <= 5 || rarity === 'magic') return 'circlet';
          return 'crown';
        default:
          return 'greathelm';
      }
    }
    if (slot === 'armor') {
      if (opts.visualVariant) return opts.visualVariant;
      switch (subtype) {
        case 'plate': {
          if (opts.uniqueId === 'heart_magma') return 'plate';
          const rarity = opts.rarity || 'common';
          const level = opts.level || 1;
          const classId = opts.classId || '';
          if (rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' || level > 5) {
            return 'plate';
          }
          if (rarity === 'common' || (rarity === 'magic' && level <= 5) || classId === 'archer') {
            return 'chainmail';
          }
          return 'plate';
        }
        case 'leather': return 'leather';
        case 'robe':    return 'robe';
        default:        return 'plate';
      }
    }
    return null;
  }

  const STAT_REQ_RARITY_OFFSET = { common: 0, magic: 2, rare: 4, epic: 7, legendary: 10 };
  const STAT_REQ_AFFINITY = {
    sword: 'str', greatsword: 'str', axe: 'str', hammer: 'str',
    shield: 'str', tower_shield: 'str', helm_knight: 'str', helm_horned: 'str', plate: 'str',
    bow: 'dex', crossbow: 'dex', quiver: 'dex', helm_hood: 'dex', leather: 'dex',
    staff: 'int', wand: 'int', focus: 'int', helm_wizard: 'int', helm_crown: 'int', robe: 'int'
  };

  // Soft, purely informative affinity stat requirement (never blocks equipping).
  function computeStatReq(slot, subtype, level, rarity, stats) {
    if (!slot || slot === 'consumable') return null;
    const lv = Math.max(1, Math.round(level || 1));
    const rar = rarity || 'common';
    if (lv <= 1 && rar === 'common') return null;
    const rOff = STAT_REQ_RARITY_OFFSET[rar] || 0;
    const value = Math.max(8, Math.round(6 + lv * 2.2 + rOff));
    let attr = STAT_REQ_AFFINITY[subtype] || null;
    if (!attr && (slot === 'gloves' || slot === 'boots' || slot === 'ring' || slot === 'amulet')) {
      const s = stats || {};
      const strV = s.str || 0;
      const dexV = s.dex || 0;
      const intV = s.int || 0;
      const maxV = Math.max(strV, dexV, intV);
      if (maxV > 0) {
        if (strV === maxV) attr = 'str';
        else if (dexV === maxV) attr = 'dex';
        else attr = 'int';
      }
    }
    if (!attr) return null;
    const req = {};
    req[attr] = value;
    return req;
  }

  function calcValue(item) {
    const rMult = { common: 1, magic: 2.0, rare: 3.8, epic: 6.5, legendary: 12.0 }[item.rarity] || 1;
    const s = item.stats;
    const power = (s.dmgMin + s.dmgMax) * 1.4 + s.armor * 1.2 + (s.str + s.dex + s.int + s.vit) * 2.5 +
                  s.maxHp * 0.4 + s.maxMp * 0.35 + s.critChance * 4 + s.critDmg * 1.5 + s.lifesteal * 5;
    return Math.max(15, Math.round((18 + item.level * 12 + power) * rMult * (1 + (item.temper || 0) * 0.18)));
  }

  function createUnique(uniqueId, level) {
    const def = UNIQUES[uniqueId];
    if (!def) return null;
    const lv = Math.max(1, level || 1);
    const stats = scaleUniqueStats(def.base, lv);
    const item = {
      id: makeItemId(),
      name: def.name,
      slot: def.slot,
      subtype: def.subtype,
      rarity: 'legendary',
      level: lv,
      temper: 0,
      stats,
      colorTint: def.colorTint.slice(),
      enchantElement: def.enchantElement,
      visualVariant: resolveVisualVariant(def.slot, def.subtype, {
        rarity: 'legendary',
        level: lv,
        uniqueId: def.uniqueId,
        visualVariant: def.visualVariant
      }),
      statReq: computeStatReq(def.slot, def.subtype, lv, 'legendary', stats),
      uniqueId: def.uniqueId,
      uniqueDesc: def.uniqueDesc,
      value: 0,
      qty: 1
    };
    item.value = calcValue(item);
    return item;
  }

  function generateItem(level, opts) {
    opts = opts || {};
    const lv = Math.max(1, Math.round(level || 1));
    const classId = opts.classId || (SOA.State.player && SOA.State.player.classId) || 'warrior';
    const rarity = opts.rarity || rollRarity(lv, opts.magicFind || 0, opts.minRarity);

    if (opts.uniqueId && UNIQUES[opts.uniqueId]) {
      return createUnique(opts.uniqueId, lv);
    }

    // Legendary items pull from our 16 handcrafted uniques (preferring matching slot if specified)
    if (rarity === 'legendary') {
      let pool = UNIQUE_KEYS;
      if (opts.slot) {
        const filtered = UNIQUE_KEYS.filter(k => UNIQUES[k].slot === opts.slot);
        if (filtered.length > 0) pool = filtered;
      }
      if (pool.length > 0 && Math.random() < 0.88) {
        return createUnique(M.pick(pool), lv);
      }
    }

    const slot = opts.slot || M.pick(SOA.SLOTS);
    const rDef = SOA.RARITY[rarity] || SOA.RARITY.common;
    const stats = emptyStats();
    let subtype = slot;
    let baseName = '';
    let colorTint = [0.7, 0.7, 0.7];
    let enchantElement = null;

    if (slot === 'weapon') {
      subtype = opts.subtype || pickWeaponSubtype(classId);
      const b = WEAPON_BASES[subtype] || WEAPON_BASES.sword;
      baseName = b.name;
      colorTint = b.tint.slice();
      const mult = (1 + (lv - 1) * 0.24) * rDef.mult;
      stats.dmgMin = Math.max(2, Math.round(b.dmgMin * mult));
      stats.dmgMax = Math.max(stats.dmgMin + 2, Math.round(b.dmgMax * mult));
      stats.atkSpeed += b.atkSpeed || 0;
    } else if (slot === 'offhand') {
      subtype = opts.subtype || pickOffhandSubtype(classId);
      const b = OFFHAND_BASES[subtype] || OFFHAND_BASES.shield;
      baseName = b.name;
      colorTint = b.tint.slice();
      const mult = (1 + (lv - 1) * 0.18) * rDef.mult;
      stats.armor = Math.round((b.armor || 0) * mult);
      if (b.dex) stats.dex += Math.round(b.dex * mult);
      if (b.int) stats.int += Math.round(b.int * mult);
      if (b.atkSpeed) stats.atkSpeed += b.atkSpeed;
      if (b.maxMp) stats.maxMp += Math.round(b.maxMp * mult);
    } else if (slot === 'helmet') {
      subtype = opts.subtype || pickHelmetSubtype(classId);
      const b = HELMET_BASES[subtype] || HELMET_BASES.helm_knight;
      baseName = b.name;
      colorTint = b.tint.slice();
      const mult = (1 + (lv - 1) * 0.18) * rDef.mult;
      stats.armor = Math.round(b.armor * mult);
      if (b.dex) stats.dex += Math.round(b.dex * mult);
      if (b.int) stats.int += Math.round(b.int * mult);
    } else if (slot === 'armor') {
      subtype = opts.subtype || pickArmorSubtype(classId);
      const b = ARMOR_BASES[subtype] || ARMOR_BASES.plate;
      baseName = b.name;
      colorTint = b.tint.slice();
      const mult = (1 + (lv - 1) * 0.20) * rDef.mult;
      stats.armor = Math.round(b.armor * mult);
      if (b.maxMp) stats.maxMp += Math.round(b.maxMp * mult);
    } else {
      const b = SLOT_BASES[slot] || SLOT_BASES.ring;
      baseName = b.name;
      colorTint = b.tint.slice();
      const mult = (1 + (lv - 1) * 0.16) * rDef.mult;
      stats.armor = Math.round((b.armor || 0) * mult);
      if (b.moveSpeed) stats.moveSpeed += b.moveSpeed;
      if (slot === 'ring') stats.critChance += Math.round(2 * rDef.mult);
      if (slot === 'amulet') stats.maxHp += Math.round(12 * mult);
    }

    let finalName = baseName;
    if (rDef.affixes >= 1) {
      const p = M.pick(PREFIXES);
      p.apply(stats, lv);
      finalName = p.name + ' ' + finalName;
      if (p.el) enchantElement = p.el;
      if (p.tint) {
        colorTint = [
          M.lerp(colorTint[0], p.tint[0], 0.65),
          M.lerp(colorTint[1], p.tint[1], 0.65),
          M.lerp(colorTint[2], p.tint[2], 0.65)
        ];
      }
    }
    if (rDef.affixes >= 2) {
      const sx = M.pick(SUFFIXES);
      sx.apply(stats, lv);
      finalName = finalName + ' ' + sx.name;
    }
    if (rDef.affixes >= 3) {
      const extraP = M.pick(PREFIXES);
      extraP.apply(stats, lv);
      if (!enchantElement && extraP.el) enchantElement = extraP.el;
    }
    if (rDef.affixes >= 4) {
      const extraS = M.pick(SUFFIXES);
      extraS.apply(stats, lv);
    }

    // Epic & Legendary weapons always carry a thematic elemental trail
    if (slot === 'weapon' && !enchantElement && (rarity === 'epic' || rarity === 'legendary')) {
      enchantElement = pickThematicWeaponElement(subtype, lv, classId);
    }

    const visualVariant = resolveVisualVariant(slot, subtype, {
      rarity,
      level: lv,
      classId,
      visualVariant: opts.visualVariant
    });
    const statReq = computeStatReq(slot, subtype, lv, rarity, stats);

    const item = {
      id: makeItemId(),
      name: finalName,
      slot,
      subtype,
      rarity,
      level: lv,
      temper: 0,
      stats,
      colorTint,
      enchantElement,
      visualVariant,
      statReq,
      uniqueId: null,
      uniqueDesc: null,
      value: 0,
      qty: 1
    };
    item.value = calcValue(item);
    return item;
  }

  function createConsumable(subtype, qty) {
    const def = CONSUMABLES[subtype] || CONSUMABLES.hp_potion;
    return {
      id: makeItemId(),
      name: def.name,
      slot: 'consumable',
      subtype,
      rarity: subtype === 'rejuv_potion' || subtype.startsWith('elixir') ? 'magic' : 'common',
      level: 1,
      temper: 0,
      stats: emptyStats(),
      colorTint: def.colorTint.slice(),
      enchantElement: null,
      visualVariant: null,
      statReq: null,
      uniqueId: null,
      uniqueDesc: def.desc,
      value: def.value,
      qty: Math.max(1, qty || 1)
    };
  }

  function createStarterGear(classId) {
    if (classId === 'archer') {
      return {
        weapon: generateItem(1, { slot: 'weapon', subtype: 'bow', rarity: 'common', classId }),
        offhand: generateItem(1, { slot: 'offhand', subtype: 'quiver', rarity: 'common', classId }),
        helmet: generateItem(1, { slot: 'helmet', subtype: 'helm_hood', rarity: 'common', classId }),
        armor: generateItem(1, { slot: 'armor', subtype: 'leather', rarity: 'common', classId }),
        gloves: null,
        boots: null,
        ring: null,
        amulet: null
      };
    }
    if (classId === 'mage') {
      return {
        weapon: generateItem(1, { slot: 'weapon', subtype: 'staff', rarity: 'common', classId }),
        offhand: generateItem(1, { slot: 'offhand', subtype: 'focus', rarity: 'common', classId }),
        helmet: generateItem(1, { slot: 'helmet', subtype: 'helm_wizard', rarity: 'common', classId }),
        armor: generateItem(1, { slot: 'armor', subtype: 'robe', rarity: 'common', classId }),
        gloves: null,
        boots: null,
        ring: null,
        amulet: null
      };
    }
    return {
      weapon: generateItem(1, { slot: 'weapon', subtype: 'sword', rarity: 'common', classId: 'warrior' }),
      offhand: generateItem(1, { slot: 'offhand', subtype: 'shield', rarity: 'common', classId: 'warrior' }),
      helmet: generateItem(1, { slot: 'helmet', subtype: 'helm_knight', rarity: 'common', classId: 'warrior' }),
      armor: generateItem(1, { slot: 'armor', subtype: 'plate', rarity: 'common', classId: 'warrior' }),
      gloves: null,
      boots: null,
      ring: null,
      amulet: null
    };
  }

  function getEquippedUniques(player) {
    const set = Object.create(null);
    if (!player || !player.equipped) return set;
    for (const slot of SOA.SLOTS) {
      const it = player.equipped[slot];
      if (it && it.uniqueId) set[it.uniqueId] = it;
    }
    return set;
  }

  function computePlayerStats(player) {
    const cls = SOA.CLASSES[player.classId] || SOA.CLASSES.warrior;
    const base = cls.baseStats;
    const ba = player.baseAttrs || { str: base.str, dex: base.dex, int: base.int, vit: base.vit };
    const lv = player.level || 1;
    const pr = player.passiveRanks || {};
    const buffs = player.buffs || {};

    let str = ba.str;
    let dex = ba.dex;
    let intel = ba.int;
    let vit = ba.vit;
    let dmgMin = 4 + lv * 2;
    let dmgMax = 8 + lv * 3;
    let armor = base.armor + lv * 2;
    let bonusHp = 0;
    let bonusMp = 0;
    let critChance = 8;
    let critDmg = 155; // percentage (155 = 1.55x)
    let atkSpeed = 0;
    let moveSpeed = 0;
    let lifesteal = 0;
    let magicFind = 0;
    let goldFind = 0;
    let cdr = 0;
    let spellDmg = 0;
    let hpOnKill = 0;
    let manaRegen = 6.5 + lv * 0.4;
    let dodgeBonus = 0;

    let maxHpPct = 0;
    let dmgPct = 0;
    let armorPct = 0;

    // Sum equipped items
    const uniques = getEquippedUniques(player);
    for (const slot of SOA.SLOTS) {
      const it = player.equipped && player.equipped[slot];
      if (!it || !it.stats) continue;
      const s = it.stats;
      str += s.str || 0;
      dex += s.dex || 0;
      intel += s.int || 0;
      vit += s.vit || 0;
      dmgMin += s.dmgMin || 0;
      dmgMax += s.dmgMax || 0;
      armor += s.armor || 0;
      bonusHp += s.maxHp || 0;
      bonusMp += s.maxMp || 0;
      critChance += s.critChance || 0;
      critDmg += s.critDmg || 0;
      atkSpeed += s.atkSpeed || 0;
      moveSpeed += s.moveSpeed || 0;
      lifesteal += s.lifesteal || 0;
      magicFind += s.magicFind || 0;
      goldFind += s.goldFind || 0;
      cdr += s.cdr || 0;
      spellDmg += s.spellDmg || 0;
    }

    // Class passives
    if (player.classId === 'warrior') {
      const j = pr.p_w_juggernaut || 0;
      maxHpPct += j * 12;
      armor += j * 8;
      const c = pr.p_w_cleaver || 0;
      dmgPct += c * 8;
      critChance += c * 4;
      const b = pr.p_w_bloodlust || 0;
      lifesteal += b * 3;
      hpOnKill += b * 6;
      const f = pr.p_w_fortune || 0;
      goldFind += f * 15;
      magicFind += f * 15;
    } else if (player.classId === 'archer') {
      const d = pr.p_a_deadeye || 0;
      critChance += d * 5;
      critDmg += d * 20;
      const w = pr.p_a_windstep || 0;
      moveSpeed += w * 6;
      atkSpeed += w * 8;
      const v = pr.p_a_venom || 0;
      dmgPct += v * 10;
      const f = pr.p_a_fortune || 0;
      goldFind += f * 15;
      magicFind += f * 15;
    } else if (player.classId === 'mage') {
      const c = pr.p_m_conduit || 0;
      bonusMp += c * 18;
      manaRegen *= (1 + c * 0.25);
      const cat = pr.p_m_cataclysm || 0;
      spellDmg += cat * 10;
      critChance += cat * 4;
      const w = pr.p_m_ward || 0;
      maxHpPct += w * 10;
      cdr += w * 8;
      const f = pr.p_m_fortune || 0;
      goldFind += f * 15;
      magicFind += f * 15;
    }

    // Active Unique bonuses beyond raw stats
    if (uniques.shadow_cowl) dodgeBonus += 20;

    // Active Buffs
    if (buffs.warcry > 0) {
      armorPct += 40;
      atkSpeed += 25;
    }
    if (buffs.avatar > 0) {
      dmgPct += 45;
      lifesteal += 15;
    }
    if (buffs.frenzy > 0) {
      atkSpeed += 45;
      moveSpeed += 40;
    }
    if (buffs.fortune > 0) {
      goldFind += 100;
      magicFind += 100;
    }
    if (buffs.elixirPower > 0) {
      dmgPct += 25;
      critChance += 10;
    }
    if (buffs.elixirHaste > 0) {
      atkSpeed += 25;
      moveSpeed += 20;
    }

    // Primary stat scaling
    const primaryVal = cls.primaryStat === 'str' ? str : cls.primaryStat === 'dex' ? dex : intel;
    const dmgScale = (1 + primaryVal * 0.03) * (1 + dmgPct / 100);
    dmgMin = Math.max(1, Math.round(dmgMin * dmgScale));
    dmgMax = Math.max(dmgMin + 2, Math.round(dmgMax * dmgScale));

    armor = Math.round((armor + str * 0.5) * (1 + armorPct / 100));
    const maxHp = Math.round((base.maxHp + (lv - 1) * 18 + vit * 9 + bonusHp) * (1 + maxHpPct / 100));
    const maxMp = Math.round(base.maxMp + (lv - 1) * 8 + intel * 5 + bonusMp);

    critChance = M.clamp(critChance + dex * 0.25, 5, 75);
    atkSpeed = M.clamp(atkSpeed, -20, 140);
    moveSpeed = M.clamp(moveSpeed, -10, 90);
    cdr = M.clamp(cdr, 0, 60);
    lifesteal = M.clamp(lifesteal, 0, 45);

    const computed = {
      str, dex, int: intel, vit,
      dmgMin, dmgMax, armor,
      maxHp, maxMp,
      critChance, critDmg,
      atkSpeed, moveSpeed,
      lifesteal, magicFind, goldFind,
      cdr, spellDmg, hpOnKill, manaRegen, dodgeBonus,
      worldMoveSpeed: base.speed * (1 + moveSpeed / 100),
      uniques
    };

    player.maxHp = maxHp;
    player.maxMp = maxMp;
    if (player.hp > maxHp) player.hp = maxHp;
    if (player.mp > maxMp) player.mp = maxMp;
    player.computed = computed;
    return computed;
  }

  function generateMerchantStock(playerLevel, classId) {
    const lv = Math.max(1, playerLevel || 1);
    const blacksmith = [
      generateItem(lv, { slot: 'weapon', classId, minRarity: 'magic' }),
      generateItem(lv + 1, { slot: 'weapon', classId, minRarity: 'rare' }),
      generateItem(lv, { slot: 'offhand', classId, minRarity: 'magic' }),
      generateItem(lv, { slot: 'armor', classId, minRarity: 'magic' }),
      generateItem(lv, { slot: 'helmet', classId, minRarity: 'rare' }),
      generateItem(lv, { slot: 'gloves', classId, minRarity: 'magic' }),
      generateItem(lv, { slot: 'boots', classId, minRarity: 'magic' }),
      generateItem(lv + 1, { slot: M.pick(['ring', 'amulet']), classId, minRarity: 'rare' })
    ];
    const apothecary = [
      createConsumable('hp_potion', 1),
      createConsumable('mp_potion', 1),
      createConsumable('rejuv_potion', 1),
      createConsumable('elixir_power', 1),
      createConsumable('elixir_haste', 1),
      createConsumable('portal_scroll', 1)
    ];
    return { blacksmith, apothecary };
  }

  function getTemperCost(item) {
    const t = item && item.temper ? item.temper : 0;
    return {
      gold: Math.round(120 * Math.pow(1.65, t) + (item ? item.level * 25 : 0)),
      shards: 1 + t
    };
  }

  function temperItem(item) {
    if (!item || item.slot === 'consumable') return item;
    item.temper = (item.temper || 0) + 1;
    const s = item.stats;
    if (s.dmgMin > 0) s.dmgMin = Math.max(s.dmgMin + 1, Math.round(s.dmgMin * 1.12));
    if (s.dmgMax > 0) s.dmgMax = Math.max(s.dmgMax + 2, Math.round(s.dmgMax * 1.12));
    if (s.armor > 0) s.armor = Math.max(s.armor + 1, Math.round(s.armor * 1.12));
    if (s.str > 0) s.str += 1;
    if (s.dex > 0) s.dex += 1;
    if (s.int > 0) s.int += 1;
    if (s.vit > 0) s.vit += 1;
    if (s.maxHp > 0) s.maxHp = Math.round(s.maxHp * 1.1);
    if (s.maxMp > 0) s.maxMp = Math.round(s.maxMp * 1.1);
    item.value = calcValue(item);
    return item;
  }

  function getReforgeCost(item) {
    return {
      gold: Math.round(160 + (item ? item.level * 30 : 0)),
      shards: 2
    };
  }

  function reforgeItem(item) {
    if (!item || item.slot === 'consumable') return item;
    const lv = item.level || 1;
    const prevTemper = item.temper || 0;
    if (item.uniqueId && UNIQUES[item.uniqueId]) {
      const def = UNIQUES[item.uniqueId];
      // Reroll slightly higher / fresh stats on unique while keeping identity
      const fresh = scaleUniqueStats(def.base, lv + 1);
      for (const k of Object.keys(fresh)) {
        if (fresh[k] > 0) fresh[k] = Math.round(fresh[k] * M.randRange(0.95, 1.18));
      }
      item.stats = fresh;
      item.temper = 0;
      for (let i = 0; i < prevTemper; i++) temperItem(item);
      item.visualVariant = resolveVisualVariant(item.slot, item.subtype, {
        rarity: item.rarity || 'legendary',
        level: lv,
        uniqueId: item.uniqueId,
        visualVariant: def.visualVariant
      });
      item.statReq = computeStatReq(item.slot, item.subtype, lv, item.rarity || 'legendary', item.stats);
      item.value = calcValue(item);
      return item;
    }
    const minRarity = item.rarity === 'legendary' ? 'legendary' : item.rarity === 'epic' ? 'epic' : 'rare';
    const rerolled = generateItem(lv, { slot: item.slot, subtype: item.subtype, minRarity });
    item.name = rerolled.name;
    item.stats = rerolled.stats;
    item.colorTint = rerolled.colorTint;
    item.enchantElement = rerolled.enchantElement;
    item.visualVariant = rerolled.visualVariant;
    item.statReq = rerolled.statReq;
    item.temper = 0;
    for (let i = 0; i < prevTemper; i++) temperItem(item);
    item.value = calcValue(item);
    return item;
  }

  function getInitialQuests() {
    return [
      {
        id: 'q_cathedral_cull',
        title: "Sanctuary's Call",
        desc: 'Slay 12 Undead inside the Sunken Cathedral (Floors 1–2).',
        type: 'kill_biome',
        biome: 'cathedral',
        progress: 0,
        goal: 12,
        completed: false,
        claimed: false,
        reward: { gold: 350, xp: 200, shards: 2, itemOpts: { slot: 'weapon', rarity: 'rare' } },
        rewardText: '350 Gold, 200 XP, Rare Weapon'
      },
      {
        id: 'q_archbishop',
        title: 'The Heretic Archbishop',
        desc: 'Defeat Archbishop Malakor in the Sunken Cathedral (Floor 2).',
        type: 'kill_boss',
        bossId: 'archbishop',
        progress: 0,
        goal: 1,
        completed: false,
        claimed: false,
        reward: { gold: 800, xp: 550, shards: 5, itemOpts: { minRarity: 'epic' } },
        rewardText: '800 Gold, 550 XP, 5 Ash Shards, Epic+ Item'
      },
      {
        id: 'q_purge_blight',
        title: 'Purge the Blight',
        desc: 'Slay 18 Monsters and open 3 Chests in the Blighted Catacombs.',
        type: 'catacombs_purge',
        biome: 'catacombs',
        progress: 0,
        goal: 18,
        secondaryProgress: 0,
        secondaryGoal: 3,
        completed: false,
        claimed: false,
        reward: { gold: 1200, xp: 900, shards: 8 },
        rewardText: '1,200 Gold, 900 XP, 8 Ash Shards'
      },
      {
        id: 'q_plague_warden',
        title: 'The Plague Warden',
        desc: 'Defeat Morvath the Plague Warden in the Catacombs (Floor 4).',
        type: 'kill_boss',
        bossId: 'plague_warden',
        progress: 0,
        goal: 1,
        completed: false,
        claimed: false,
        reward: { gold: 2000, xp: 1600, shards: 12, itemOpts: { rarity: 'legendary' } },
        rewardText: '2,000 Gold, 1,600 XP, 12 Ash Shards, Legendary Item'
      },
      {
        id: 'q_lord_of_ash',
        title: 'Lord of Ash',
        desc: 'Slay Azrael, Dread Lord of the Molten Sanctum (Floor 6).',
        type: 'kill_boss',
        bossId: 'dread_lord',
        progress: 0,
        goal: 1,
        completed: false,
        claimed: false,
        reward: { gold: 5000, xp: 3500, shards: 25, itemOpts: { rarity: 'legendary', uniqueId: 'crown_fallen' } },
        rewardText: '5,000 Gold, 3,500 XP, Legendary Relic'
      }
    ];
  }

  SOA.Items = {
    UNIQUES,
    CONSUMABLES,
    resolveVisualVariant,
    computeStatReq,
    generateItem,
    createUnique,
    createStarterGear,
    createConsumable,
    computePlayerStats,
    generateMerchantStock,
    getTemperCost,
    temperItem,
    getReforgeCost,
    reforgeItem,
    getInitialQuests,
    getSalvageValue(item) {
      if (!item || item.slot === 'consumable') return { gold: 0, shards: 0 };
      const gold = Math.max(8, Math.round((item.value || 20) * 0.4));
      const shards = { common: 0, magic: 1, rare: 2, epic: 4, legendary: 8 }[item.rarity] || 0;
      return { gold, shards };
    }
  };
})(window);
