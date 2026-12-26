// ============================================================================
// SANCTUM OF ASH - Handcrafted Town, Procedural Dungeons, Collision & Fog
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const T = SOA.TILES;
  const TS = SOA.TILE_SIZE;
  const M = SOA.Math;

  let nextPropId = 1;
  function makeId(prefix) {
    return prefix + '_' + (nextPropId++);
  }

  function tileToWorld(tx, tz) {
    return { x: (tx + 0.5) * TS, z: (tz + 0.5) * TS };
  }

  function worldToTile(wx, wz) {
    return { tx: Math.floor(wx / TS), tz: Math.floor(wz / TS) };
  }

  function idx(map, tx, tz) {
    return tz * map.width + tx;
  }

  function getTile(map, tx, tz) {
    if (tx < 0 || tz < 0 || tx >= map.width || tz >= map.height) return T.WALL;
    return map.tiles[tz * map.width + tx];
  }

  function setTile(map, tx, tz, val) {
    if (tx < 0 || tz < 0 || tx >= map.width || tz >= map.height) return;
    map.tiles[tz * map.width + tx] = val;
  }

  function fillRect(map, x0, y0, w, h, val) {
    for (let z = y0; z < y0 + h; z++) {
      for (let x = x0; x < x0 + w; x++) {
        setTile(map, x, z, val);
      }
    }
  }

  function carveCorridor(map, x1, z1, x2, z2, halfWidth, floorTile) {
    const hw = Math.max(1, halfWidth || 1);
    const stepX = x2 >= x1 ? 1 : -1;
    const stepZ = z2 >= z1 ? 1 : -1;
    let x = x1, z = z1;
    while (x !== x2) {
      for (let oz = -hw; oz <= hw; oz++) {
        const cur = getTile(map, x, z + oz);
        if (cur === T.VOID || cur === T.WALL) setTile(map, x, z + oz, floorTile);
      }
      x += stepX;
    }
    while (z !== z2) {
      for (let ox = -hw; ox <= hw; ox++) {
        const cur = getTile(map, x + ox, z);
        if (cur === T.VOID || cur === T.WALL) setTile(map, x + ox, z, floorTile);
      }
      z += stepZ;
    }
    for (let oz = -hw; oz <= hw; oz++) {
      for (let ox = -hw; ox <= hw; ox++) {
        const cur = getTile(map, x2 + ox, z2 + oz);
        if (cur === T.VOID || cur === T.WALL) setTile(map, x2 + ox, z2 + oz, floorTile);
      }
    }
  }

  function addWallsAroundFloor(map) {
    const w = map.width, h = map.height;
    const copy = new Uint8Array(map.tiles);
    const isFloorish = (t) => t !== T.VOID && t !== T.WALL;
    for (let z = 1; z < h - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        if (copy[z * w + x] !== T.VOID) continue;
        let touches = false;
        for (let dz = -1; dz <= 1 && !touches; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (isFloorish(copy[(z + dz) * w + (x + dx)])) {
              touches = true;
              break;
            }
          }
        }
        if (touches) map.tiles[z * w + x] = T.WALL;
      }
    }
  }

  function createBaseMap(floor, biomeId, width, height) {
    return {
      floor,
      biomeId,
      width,
      height,
      tileSize: TS,
      tiles: new Uint8Array(width * height),
      explored: new Uint8Array(width * height),
      visible: new Uint8Array(width * height),
      rooms: [],
      spawn: { x: 0, z: 0 },
      stairsUp: null,
      stairsDown: null,
      waypoint: null,
      lights: [],
      props: [],
      npcs: [],
      chests: [],
      shrines: [],
      enemySpawns: [],
      decals: []
    };
  }

  function addProp(map, type, wx, wz, opts) {
    opts = opts || {};
    const p = {
      id: makeId('prop'),
      type,
      x: wx,
      z: wz,
      ry: opts.ry !== undefined ? opts.ry : 0,
      scale: opts.scale !== undefined ? opts.scale : 1.0,
      hp: opts.destructible ? (opts.hp || 18) : 9999,
      maxHp: opts.destructible ? (opts.hp || 18) : 9999,
      destructible: !!opts.destructible,
      blocksMovement: opts.blocksMovement !== undefined ? opts.blocksMovement : true,
      radius: opts.radius !== undefined ? opts.radius : 0.45,
      broken: false
    };
    map.props.push(p);
    if (opts.light) {
      map.lights.push({
        x: wx,
        y: opts.light.y !== undefined ? opts.light.y : 1.8,
        z: wz,
        color: opts.light.color || [1.0, 0.56, 0.2],
        intensity: opts.light.intensity || 2.2,
        radius: opts.light.radius || 10.5,
        flicker: opts.light.flicker !== undefined ? opts.light.flicker : 0.22,
        phase: Math.random() * Math.PI * 2
      });
    }
    return p;
  }

  function addChest(map, type, wx, wz, ry) {
    map.chests.push({
      id: makeId('chest'),
      type, // 'wood' | 'gold' | 'cursed' | 'stash'
      role: type === 'stash' ? 'stash' : 'chest',
      name: type === 'stash' ? 'Personal Stash' : type === 'gold' ? 'Ornate Chest' : type === 'cursed' ? 'Blood Chest' : 'Wooden Chest',
      x: wx,
      z: wz,
      ry: ry || 0,
      opened: false,
      openAnim: 0,
      triggered: false
    });
  }

  function addShrine(map, type, wx, wz) {
    const names = {
      frenzy: 'Shrine of Frenzy',
      healing: 'Healing Well',
      fortune: 'Shrine of Fortune',
      conduit: 'Conduit Shrine'
    };
    const colors = {
      frenzy: [1.0, 0.35, 0.16],
      healing: [0.35, 1.0, 0.58],
      fortune: [1.0, 0.85, 0.26],
      conduit: [0.42, 0.78, 1.0]
    };
    map.shrines.push({
      id: makeId('shrine'),
      type,
      name: names[type] || 'Ancient Shrine',
      color: colors[type] || [1, 0.8, 0.3],
      x: wx,
      z: wz,
      used: false
    });
    map.lights.push({
      x: wx,
      y: 2.2,
      z: wz,
      color: colors[type] || [1, 0.8, 0.3],
      intensity: 2.2,
      radius: 9.0,
      flicker: 0.14,
      phase: Math.random() * Math.PI * 2
    });
  }

  function addDecal(map, type, x, z, radius, color, alpha, rot) {
    map.decals.push({
      type, x, z, radius: radius || 1.2,
      color: color || [0.32, 0.08, 0.06],
      alpha: alpha !== undefined ? alpha : 0.45,
      rot: rot !== undefined ? rot : Math.random() * Math.PI * 2
    });
  }

  // --------------------------------------------------------------------------
  // Floor 0: Oakhaven Encampment (Handcrafted Town — Diablo II Rogue Encampment feel)
  // --------------------------------------------------------------------------
  function paintOrganicPatch(map, cx, cz, rx, rz, tileVal, rng) {
    const x0 = Math.max(2, Math.floor(cx - rx - 1));
    const x1 = Math.min(map.width - 3, Math.ceil(cx + rx + 1));
    const z0 = Math.max(2, Math.floor(cz - rz - 1));
    const z1 = Math.min(map.height - 3, Math.ceil(cz + rz + 1));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) / rx;
        const nz = (z - cz) / rz;
        const d = nx * nx + nz * nz + (rng() - 0.5) * 0.42;
        if (d <= 1.0) setTile(map, x, z, tileVal);
      }
    }
  }

  function buildTown() {
    const w = 34, h = 34;
    const map = createBaseMap(0, 'town', w, h);
    const rng = M.createRNG(4099);

    // Outer perimeter walls & lush grass interior
    fillRect(map, 0, 0, w, h, T.WALL);
    fillRect(map, 2, 2, w - 4, h - 4, T.GRASS);

    // Organic, irregular cobblestone courtyards & stepped flagstones (no harsh box edges!)
    paintOrganicPatch(map, 16, 17, 5.2, 4.6, T.COBBLE, rng); // Central waypoint plaza
    paintOrganicPatch(map, 9.5, 9.5, 5.0, 4.6, T.COBBLE, rng); // NW Blacksmith yard
    paintOrganicPatch(map, 23.5, 9.5, 4.8, 4.4, T.COBBLE, rng); // NE Apothecary & Quest square
    paintOrganicPatch(map, 16, 11.5, 5.6, 2.2, T.COBBLE, rng); // North connecting road
    paintOrganicPatch(map, 11.5, 14.5, 3.4, 2.6, T.COBBLE, rng); // Path blacksmith -> plaza
    paintOrganicPatch(map, 21.5, 14.5, 3.4, 2.6, T.COBBLE, rng); // Path apothecary -> plaza
    paintOrganicPatch(map, 16.5, 22.5, 2.8, 3.4, T.COBBLE, rng); // South road
    paintOrganicPatch(map, 22.5, 24.5, 4.5, 2.6, T.COBBLE, rng); // SE road to Dungeon Gate

    // Scattered mossy grass islands & protruding worn flagstones along courtyard transitions
    const mossyBreaks = [[19, 13], [12, 18], [20, 20], [6, 13], [27, 13]];
    for (const [mx, mz] of mossyBreaks) setTile(map, mx, mz, T.GRASS);
    // Keep the lower-right storage nook ground consistently worn cobblestone/dirt (no isolated grass square!)
    fillRect(map, 12, 11, 3, 3, T.COBBLE);
    setTile(map, 13, 13, T.COBBLE);
    setTile(map, 14, 13, T.COBBLE);
    setTile(map, 12, 13, T.COBBLE);
    const steppingStones = [
      [14, 12], [18, 12], [15, 24], [19, 24], [21, 23], [23, 22], [11, 16], [13, 19], [20, 17],
      [7, 14], [9, 15], [22, 14], [25, 12], [16, 8], [16, 9], [16, 10]
    ];
    for (const [sx, sz] of steppingStones) setTile(map, sx, sz, T.COBBLE);

    // Decorative corner stone pillars on the perimeter
    const wallPillars = [
      [2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3],
      [11, 2], [22, 2], [2, 15], [w - 3, 15]
    ];
    for (const [px, pz] of wallPillars) setTile(map, px, pz, T.PILLAR);

    // Spawn & Waypoint Pad (Center-South Courtyard)
    const wpPos = tileToWorld(16, 17);
    setTile(map, 16, 17, T.WAYPOINT);
    map.waypoint = wpPos;
    map.spawn = tileToWorld(16, 20);
    map.lights.push({
      x: wpPos.x, y: 1.8, z: wpPos.z,
      color: [0.42, 0.78, 1.0], intensity: 2.6, radius: 10.5, flicker: 0.12, phase: 0
    });

    // SE Dungeon Gate -> Sunken Cathedral Floor 1
    const gatePos = tileToWorld(25, 25);
    setTile(map, 25, 25, T.STAIRS_DOWN);
    map.stairsDown = gatePos;
    setTile(map, 24, 24, T.PILLAR);
    setTile(map, 26, 24, T.PILLAR);
    addProp(map, 'brazier', tileToWorld(23, 26).x, tileToWorld(23, 26).z, {
      radius: 0.4, light: { color: [1.0, 0.52, 0.16], intensity: 3.0, radius: 12, flicker: 0.28 }
    });
    addProp(map, 'brazier', tileToWorld(27, 26).x, tileToWorld(27, 26).z, {
      radius: 0.4, light: { color: [1.0, 0.52, 0.16], intensity: 3.0, radius: 12, flicker: 0.28 }
    });

    // ==================== NW BLACKSMITH YARD (Ref #3 Hero Area) ====================
    // Rounded beehive forge dome rotated ry: 0.50 so its arched glowing oven mouth faces SE toward the camera!
    const forgePos = tileToWorld(7, 7);
    addProp(map, 'forge_dome', forgePos.x, forgePos.z, {
      ry: 0.50, scale: 1.18, radius: 1.15,
      light: { y: 1.85, color: [1.0, 0.48, 0.12], intensity: 5.2, radius: 18.0, flicker: 0.30 }
    });
    addDecal(map, 'scorch', forgePos.x + 0.6, forgePos.z + 0.7, 2.8, [0.10, 0.06, 0.04], 0.62, 0);

    // Duckboard wood_planks_pad leading from forge mouth -> anvil -> Garrick
    const pad1 = tileToWorld(8, 8.2);
    const pad2 = tileToWorld(9.1, 9.3);
    addProp(map, 'wood_planks_pad', pad1.x, pad1.z, { ry: 0.45, scale: 1.05, blocksMovement: false });
    addProp(map, 'wood_planks_pad', pad2.x, pad2.z, { ry: 0.35, scale: 1.05, blocksMovement: false });

    // Anvil & Garrick
    addProp(map, 'anvil', tileToWorld(9.2, 8.8).x, tileToWorld(9.2, 8.8).z, { ry: 0.45, scale: 1.05, radius: 0.55 });
    const garrickPos = tileToWorld(10, 9.8);
    map.npcs.push({
      id: 'npc_blacksmith',
      name: 'Garrick',
      title: 'Master Blacksmith',
      role: 'blacksmith',
      x: garrickPos.x,
      z: garrickPos.z,
      ry: 0.65,
      color: [0.46, 0.28, 0.18],
      cloakColor: [0.30, 0.16, 0.10],
      greeting: 'Steel remembers fire. Bring me gold and Ash Shards.'
    });

    // Lean-to workshop shelter angled beside bench, weapon rack, woodpile, quench barrel, sacks & crates
    addProp(map, 'lean_to', tileToWorld(6.2, 10.6).x, tileToWorld(6.2, 10.6).z, { ry: 0.55, scale: 1.12, radius: 1.15 });
    addProp(map, 'bench_work', tileToWorld(8.0, 10.8).x, tileToWorld(8.0, 10.8).z, { ry: 0.42, scale: 1.0, radius: 0.65 });
    addProp(map, 'weapon_rack', tileToWorld(11.4, 7.6).x, tileToWorld(11.4, 7.6).z, { ry: -0.35, scale: 1.05, radius: 0.55 });
    addProp(map, 'woodpile', tileToWorld(5.6, 8.2).x, tileToWorld(5.6, 8.2).z, { ry: 0.6, scale: 1.05, radius: 0.6 });
    addProp(map, 'barrel', tileToWorld(10.5, 7.6).x, tileToWorld(10.5, 7.6).z, { destructible: true, radius: 0.4 });
    addProp(map, 'barrel', tileToWorld(12.2, 7.2).x, tileToWorld(12.2, 7.2).z, { destructible: true, radius: 0.4 });
    addProp(map, 'crate', tileToWorld(12.4, 8.3).x, tileToWorld(12.4, 8.3).z, { destructible: true, radius: 0.45 });
    addProp(map, 'sack_pile', tileToWorld(7.2, 12.1).x, tileToWorld(7.2, 12.1).z, { ry: 0.3, scale: 1.0, radius: 0.45 });
    // Cozy smithy clutter cluster #1: quench barrels, earthenware urn & split firewood tucked beside the forge dome
    addProp(map, 'barrel', tileToWorld(8.6, 6.9).x, tileToWorld(8.6, 6.9).z, { destructible: true, radius: 0.38, scale: 0.96 });
    addProp(map, 'urn', tileToWorld(8.3, 6.3).x, tileToWorld(8.3, 6.3).z, { destructible: true, radius: 0.32, scale: 0.88 });
    addProp(map, 'woodpile', tileToWorld(6.8, 8.9).x, tileToWorld(6.8, 8.9).z, { ry: 0.35, scale: 0.86, radius: 0.48 });
    // Cozy smithy clutter cluster #2: barrels, urn & firewood tucked right beside Garrick's anvil
    addProp(map, 'barrel', tileToWorld(10.6, 9.0).x, tileToWorld(10.6, 9.0).z, { destructible: true, radius: 0.38, scale: 0.94 });
    addProp(map, 'urn', tileToWorld(10.9, 8.5).x, tileToWorld(10.9, 8.5).z, { destructible: true, radius: 0.32, scale: 0.84 });
    addProp(map, 'woodpile', tileToWorld(10.9, 10.2).x, tileToWorld(10.9, 10.2).z, { ry: -0.45, scale: 0.82, radius: 0.46 });
    addProp(map, 'torch_stand', tileToWorld(11.2, 11.2).x, tileToWorld(11.2, 11.2).z, {
      radius: 0.32, light: { y: 2.0, color: [1.0, 0.56, 0.18], intensity: 3.0, radius: 12.5, flicker: 0.28 }
    });

    // Rough stone_low_wall framing the back & side perimeter of the smithy
    addProp(map, 'stone_low_wall', tileToWorld(6.0, 5.2).x, tileToWorld(6.0, 5.2).z, { ry: 0.0, scale: 1.05, radius: 0.8 });
    addProp(map, 'stone_low_wall', tileToWorld(8.2, 5.2).x, tileToWorld(8.2, 5.2).z, { ry: 0.0, scale: 1.05, radius: 0.8 });
    addProp(map, 'stone_low_wall', tileToWorld(10.4, 5.2).x, tileToWorld(10.4, 5.2).z, { ry: 0.0, scale: 1.05, radius: 0.8 });
    addProp(map, 'stone_low_wall', tileToWorld(4.4, 6.8).x, tileToWorld(4.4, 6.8).z, { ry: Math.PI * 0.5, scale: 1.05, radius: 0.8 });
    addProp(map, 'stone_low_wall', tileToWorld(4.4, 9.0).x, tileToWorld(4.4, 9.0).z, { ry: Math.PI * 0.5, scale: 1.05, radius: 0.8 });

    // ==================== ICONIC LOWER-RIGHT STORAGE NOOK (Ref #3 Foreground!) ====================
    // L/V-shaped corner enclosure of boulder stone_low_wall containing spoked cart, barrels, sacks, urns, woodpile & torch_stand
    addProp(map, 'stone_low_wall', tileToWorld(12.2, 13.8).x, tileToWorld(12.2, 13.8).z, { ry: 0.0, scale: 1.02, radius: 0.72 });
    addProp(map, 'stone_low_wall', tileToWorld(14.0, 13.8).x, tileToWorld(14.0, 13.8).z, { ry: 0.06, scale: 1.02, radius: 0.72 });
    addProp(map, 'stone_low_wall', tileToWorld(14.9, 12.2).x, tileToWorld(14.9, 12.2).z, { ry: Math.PI * 0.5, scale: 1.02, radius: 0.72 });
    addProp(map, 'cart', tileToWorld(13.2, 12.2).x, tileToWorld(13.2, 12.2).z, { ry: -0.45, scale: 1.04, radius: 0.9 });
    addProp(map, 'barrel', tileToWorld(12.0, 12.6).x, tileToWorld(12.0, 12.6).z, { destructible: true, radius: 0.4 });
    addProp(map, 'barrel', tileToWorld(12.7, 13.0).x, tileToWorld(12.7, 13.0).z, { destructible: true, radius: 0.4 });
    addProp(map, 'urn', tileToWorld(12.3, 11.7).x, tileToWorld(12.3, 11.7).z, { destructible: true, radius: 0.34, scale: 0.92 });
    addProp(map, 'urn', tileToWorld(14.1, 12.0).x, tileToWorld(14.1, 12.0).z, { destructible: true, radius: 0.34, scale: 0.85 });
    addProp(map, 'sack_pile', tileToWorld(13.8, 12.8).x, tileToWorld(13.8, 12.8).z, { ry: 0.7, scale: 1.0, radius: 0.48 });
    addProp(map, 'sack_pile', tileToWorld(13.3, 13.1).x, tileToWorld(13.3, 13.1).z, { ry: 2.1, scale: 0.86, radius: 0.42 });
    addProp(map, 'woodpile', tileToWorld(13.9, 11.4).x, tileToWorld(13.9, 11.4).z, { ry: 1.1, scale: 0.95, radius: 0.55 });
    addProp(map, 'torch_stand', tileToWorld(14.6, 14.5).x, tileToWorld(14.6, 14.5).z, {
      radius: 0.32, light: { y: 2.0, color: [1.0, 0.56, 0.18], intensity: 3.4, radius: 13.0, flicker: 0.28 }
    });

    // ==================== NE APOTHECARY & ELDER SQUARE ====================
    addProp(map, 'lean_to', tileToWorld(26.2, 7.2).x, tileToWorld(26.2, 7.2).z, { ry: -0.48, scale: 1.08, radius: 1.15 });
    addProp(map, 'bench_work', tileToWorld(24.6, 7.6).x, tileToWorld(24.6, 7.6).z, { ry: -0.32, scale: 1.0, radius: 0.65 });
    addProp(map, 'crate', tileToWorld(27.2, 10.2).x, tileToWorld(27.2, 10.2).z, { destructible: true, radius: 0.45 });
    addProp(map, 'barrel', tileToWorld(27.1, 11.2).x, tileToWorld(27.1, 11.2).z, { destructible: true, radius: 0.4 });
    addProp(map, 'sack_pile', tileToWorld(26.1, 11.5).x, tileToWorld(26.1, 11.5).z, { ry: -0.4, scale: 1.0, radius: 0.48 });
    addProp(map, 'urn', tileToWorld(21.4, 7.2).x, tileToWorld(21.4, 7.2).z, { destructible: true, radius: 0.35 });
    addProp(map, 'urn', tileToWorld(22.2, 7.0).x, tileToWorld(22.2, 7.0).z, { destructible: true, radius: 0.35 });
    addProp(map, 'stone_low_wall', tileToWorld(21.0, 5.4).x, tileToWorld(21.0, 5.4).z, { ry: 0.0, scale: 1.0, radius: 0.75 });
    addProp(map, 'stone_low_wall', tileToWorld(23.2, 5.4).x, tileToWorld(23.2, 5.4).z, { ry: 0.0, scale: 1.0, radius: 0.75 });
    addProp(map, 'stone_low_wall', tileToWorld(25.4, 5.4).x, tileToWorld(25.4, 5.4).z, { ry: 0.0, scale: 1.0, radius: 0.75 });
    addProp(map, 'torch_stand', tileToWorld(21.0, 11.2).x, tileToWorld(21.0, 11.2).z, {
      radius: 0.32, light: { y: 2.0, color: [0.55, 0.94, 0.68], intensity: 2.6, radius: 11, flicker: 0.20 }
    });
    addProp(map, 'torch_stand', tileToWorld(25.4, 13.0).x, tileToWorld(25.4, 13.0).z, {
      radius: 0.32, light: { y: 2.0, color: [1.0, 0.62, 0.24], intensity: 2.8, radius: 11.5, flicker: 0.24 }
    });

    const lyraPos = tileToWorld(24, 9);
    map.npcs.push({
      id: 'npc_apothecary',
      name: 'Lyra',
      title: 'Apothecary',
      role: 'apothecary',
      x: lyraPos.x,
      z: lyraPos.z,
      ry: -0.65,
      color: [0.18, 0.44, 0.36],
      cloakColor: [0.14, 0.28, 0.24],
      greeting: 'My elixirs keep the ash from claiming your lungs.'
    });

    const aldricPos = tileToWorld(22, 9);
    map.npcs.push({
      id: 'npc_elder',
      name: 'Elder Aldric',
      title: 'Lorekeeper',
      role: 'quests',
      x: aldricPos.x,
      z: aldricPos.z,
      ry: -0.35,
      color: [0.28, 0.26, 0.46],
      cloakColor: [0.46, 0.38, 0.18],
      greeting: 'The Cathedral bell tolls again... steel your soul.'
    });

    // Personal Stash Chest near courtyard / NE edge
    const stashPos = tileToWorld(20, 15);
    addChest(map, 'stash', stashPos.x, stashPos.z, -Math.PI * 0.25);

    // Courtyard torches & altar
    const torchTiles = [[12, 16.5], [20, 18.2], [13.5, 21.2], [19.2, 21.2]];
    for (const [tx, tz] of torchTiles) {
      const p = tileToWorld(tx, tz);
      addProp(map, 'brazier', p.x, p.z, {
        radius: 0.38,
        light: { color: [1.0, 0.58, 0.22], intensity: 2.5, radius: 11, flicker: 0.24 }
      });
    }
    addProp(map, 'altar', tileToWorld(16, 6).x, tileToWorld(16, 6).z, {
      ry: 0, scale: 0.9, radius: 0.9,
      light: { y: 2.4, color: [1.0, 0.78, 0.42], intensity: 2.2, radius: 10, flicker: 0.12 }
    });

    // Wild perimeter borders: rocks, dead trees, firewood, barrels & grass tufts so NO corner feels empty!
    addProp(map, 'crate', tileToWorld(7, 22).x, tileToWorld(7, 22).z, { destructible: true, radius: 0.45 });
    addProp(map, 'barrel', tileToWorld(8, 23).x, tileToWorld(8, 23).z, { destructible: true, radius: 0.4 });
    addProp(map, 'barrel', tileToWorld(9, 22).x, tileToWorld(9, 22).z, { destructible: true, radius: 0.4 });
    addProp(map, 'woodpile', tileToWorld(6, 21.5).x, tileToWorld(6, 21.5).z, { ry: 0.4, scale: 1.0, radius: 0.55 });
    addProp(map, 'crate', tileToWorld(6, 23).x, tileToWorld(6, 23).z, { destructible: true, radius: 0.45 });

    const borderTrees = [
      [3.8, 3.8], [13.5, 4.2], [18.5, 4.2], [29.2, 4.4],
      [3.8, 17.5], [4.2, 27.5], [10.5, 29.0], [29.2, 18.0], [29.0, 28.5], [18.0, 29.2]
    ];
    for (const [tx, tz] of borderTrees) {
      const p = tileToWorld(tx, tz);
      addProp(map, 'tree_dead', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.9 + rng() * 0.45, radius: 0.55 });
    }
    const borderRocks = [
      [5.2, 14.8], [4.6, 20.5], [11.2, 25.5], [27.5, 14.5], [28.4, 22.0], [14.0, 28.0], [22.0, 28.8], [28.0, 6.2]
    ];
    for (const [rx, rz] of borderRocks) {
      const p = tileToWorld(rx, rz);
      addProp(map, 'rock', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.8 + rng() * 0.5, radius: 0.6 });
    }
    // Lush wild grass/fern carpet (280+ varied clumps) clustered along walls, rocks, trees & cobble borders!
    const anchors = [];
    for (const [tx, tz] of borderTrees) anchors.push(tileToWorld(tx, tz));
    for (const [rx, rz] of borderRocks) anchors.push(tileToWorld(rx, rz));
    for (const pr of map.props) {
      if (pr.type === 'stone_low_wall') anchors.push({ x: pr.x, z: pr.z });
    }
    // 135 clumps hugging walls, trees, rocks & mud borders
    for (let i = 0; i < 135 && anchors.length > 0; i++) {
      const a = anchors[Math.floor(rng() * anchors.length)];
      const gx = a.x + M.randRange(-2.6, 2.6);
      const gz = a.z + M.randRange(-2.6, 2.6);
      const t = getTile(map, Math.floor(gx / TS), Math.floor(gz / TS));
      if (t !== T.GRASS && t !== T.COBBLE) continue;
      if (t === T.COBBLE && rng() > 0.22) continue;
      addProp(map, 'grass_tuft', gx, gz, {
        ry: rng() * Math.PI * 2, scale: 0.65 + rng() * 0.95, blocksMovement: false
      });
    }
    // 150 wild grass clumps feathering across the entire grassy encampment
    let placedGrass = 0;
    for (let tries = 0; tries < 520 && placedGrass < 150; tries++) {
      const tx = 2.6 + rng() * (w - 5.2);
      const tz = 2.6 + rng() * (h - 5.2);
      const curT = getTile(map, Math.floor(tx), Math.floor(tz));
      if (curT !== T.GRASS) continue;
      const p = tileToWorld(tx, tz);
      addProp(map, 'grass_tuft', p.x + M.randRange(-0.55, 0.55), p.z + M.randRange(-0.55, 0.55), {
        ry: rng() * Math.PI * 2, scale: 0.68 + rng() * 0.92, blocksMovement: false
      });
      placedGrass++;
    }

    addDecal(map, 'dirt', tileToWorld(16, 17).x, tileToWorld(16, 17).z, 3.2, [0.22, 0.18, 0.12], 0.25, 0.4);
    addDecal(map, 'dirt', tileToWorld(9.5, 9.5).x, tileToWorld(9.5, 9.5).z, 3.0, [0.18, 0.13, 0.08], 0.34, 0.2);
    // Soft mud/moss border decals to dissolve any hard cobble-to-grass edges around smithy, storage nook & plaza
    const mudBorders = [
      [13.0, 12.6, 2.8, [0.19, 0.14, 0.09], 0.42],
      [13.6, 13.8, 2.4, [0.17, 0.14, 0.09], 0.38],
      [14.8, 11.8, 2.2, [0.16, 0.15, 0.09], 0.34],
      [11.2, 13.2, 2.4, [0.18, 0.14, 0.09], 0.36],
      [6.4, 12.8, 2.6, [0.16, 0.15, 0.09], 0.35],
      [12.8, 17.6, 2.5, [0.16, 0.16, 0.09], 0.32],
      [19.2, 13.4, 2.5, [0.16, 0.16, 0.09], 0.32],
      [16.0, 12.8, 2.6, [0.19, 0.15, 0.10], 0.30],
      [21.4, 12.6, 2.4, [0.17, 0.15, 0.10], 0.32],
      [20.2, 19.8, 2.4, [0.16, 0.16, 0.09], 0.30]
    ];
    for (const [bx, bz, br, bcol, balpha] of mudBorders) {
      const bp = tileToWorld(bx, bz);
      addDecal(map, 'dirt', bp.x, bp.z, br, bcol, balpha, rng() * Math.PI * 2);
    }

    // Reveal the whole town so Oakhaven feels warm and welcoming immediately
    map.explored.fill(1);
    map.visible.fill(1);
    return map;
  }

  // --------------------------------------------------------------------------
  // Procedural Room Placement & Connectivity Helper
  // --------------------------------------------------------------------------
  function roomsOverlap(a, b, pad) {
    return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x &&
           a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;
  }

  function generateDungeon(floor, biomeId, width, height, rng, isBossFloor) {
    const map = createBaseMap(floor, biomeId, width, height);
    const rooms = map.rooms;

    // 1. Start Room (bottom-left-ish or south)
    const startW = 9, startH = 9;
    const startRoom = {
      x: 4,
      y: Math.floor(height / 2 - startH / 2),
      w: startW,
      h: startH,
      type: 'start'
    };
    startRoom.cx = Math.floor(startRoom.x + startRoom.w / 2);
    startRoom.cy = Math.floor(startRoom.y + startRoom.h / 2);
    rooms.push(startRoom);
    fillRect(map, startRoom.x, startRoom.y, startRoom.w, startRoom.h, T.FLOOR);

    // 2. Boss / End Room (far east)
    const endW = isBossFloor ? 14 : 11;
    const endH = isBossFloor ? 14 : 11;
    const endRoom = {
      x: width - endW - 4,
      y: Math.floor(height / 2 - endH / 2),
      w: endW,
      h: endH,
      type: isBossFloor ? 'boss' : 'end'
    };
    endRoom.cx = Math.floor(endRoom.x + endRoom.w / 2);
    endRoom.cy = Math.floor(endRoom.y + endRoom.h / 2);
    rooms.push(endRoom);
    fillRect(map, endRoom.x, endRoom.y, endRoom.w, endRoom.h, T.FLOOR);

    // 3. Central Grand Room (Cathedral Nave / Crypt Hub / Molten Caldera)
    const midW = biomeId === 'cathedral' ? 14 : 12;
    const midH = biomeId === 'cathedral' ? 12 : 12;
    const midRoom = {
      x: Math.floor(width / 2 - midW / 2) - 1,
      y: Math.floor(height / 2 - midH / 2),
      w: midW,
      h: midH,
      type: biomeId === 'cathedral' ? 'nave' : 'hub'
    };
    midRoom.cx = Math.floor(midRoom.x + midRoom.w / 2);
    midRoom.cy = Math.floor(midRoom.y + midRoom.h / 2);
    if (!roomsOverlap(midRoom, startRoom, 1) && !roomsOverlap(midRoom, endRoom, 1)) {
      rooms.push(midRoom);
      fillRect(map, midRoom.x, midRoom.y, midRoom.w, midRoom.h, T.FLOOR);
    }

    // 4. Additional side rooms / chapels / vaults
    const targetRooms = isBossFloor ? 9 : 11;
    let tries = 0;
    while (rooms.length < targetRooms && tries < 220) {
      tries++;
      const rw = 7 + Math.floor(rng() * 5);
      const rh = 7 + Math.floor(rng() * 5);
      const rx = 3 + Math.floor(rng() * (width - rw - 6));
      const ry = 3 + Math.floor(rng() * (height - rh - 6));
      const candidate = { x: rx, y: ry, w: rw, h: rh, type: 'normal' };
      let ok = true;
      for (let i = 0; i < rooms.length; i++) {
        if (roomsOverlap(candidate, rooms[i], 2)) { ok = false; break; }
      }
      if (!ok) continue;
      candidate.cx = Math.floor(rx + rw / 2);
      candidate.cy = Math.floor(ry + rh / 2);
      rooms.push(candidate);
      fillRect(map, rx, ry, rw, rh, T.FLOOR);
    }

    // 5. Connect all rooms via minimum spanning chain + extra loop corridors (wide 3-tile corridors!)
    const sorted = rooms.slice().sort((a, b) => a.cx - b.cx);
    for (let i = 0; i < sorted.length - 1; i++) {
      carveCorridor(map, sorted[i].cx, sorted[i].cy, sorted[i + 1].cx, sorted[i + 1].cy, 1, T.FLOOR);
    }
    // Always guarantee direct central spine from start -> mid -> end
    if (rooms[2]) {
      carveCorridor(map, startRoom.cx, startRoom.cy, rooms[2].cx, rooms[2].cy, 2, T.FLOOR);
      carveCorridor(map, rooms[2].cx, rooms[2].cy, endRoom.cx, endRoom.cy, 2, T.FLOOR);
    } else {
      carveCorridor(map, startRoom.cx, startRoom.cy, endRoom.cx, endRoom.cy, 2, T.FLOOR);
    }
    // Add 2 extra loops for exploration
    for (let i = 0; i < Math.min(3, sorted.length - 2); i++) {
      const a = sorted[i];
      const b = sorted[Math.min(sorted.length - 1, i + 2)];
      if (M.dist2D(a.cx, a.cy, b.cx, b.cy) < 28) {
        carveCorridor(map, a.cx, a.cy, b.cx, b.cy, 1, T.FLOOR);
      }
    }

    // 6. Biome-specific architectural theming & environmental storytelling
    const lightColor = biomeId === 'cathedral' ? [1.0, 0.56, 0.22]
                     : biomeId === 'catacombs' ? [0.24, 0.96, 0.62]
                     : [1.0, 0.44, 0.10];

    const pillarType = biomeId === 'catacombs' ? 'pillar_bone'
                     : biomeId === 'molten' ? 'pillar_demon'
                     : null;

    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];

      if (biomeId === 'cathedral') {
        if (r.type === 'start') {
          // Richly dressed Cathedral vestibule: fluted columns, pews, crimson aisle, warm braziers, rubble, bones & blood decals!
          fillRect(map, r.x + 1, r.cy - 1, r.w - 2, 3, T.CARPET);
          setTile(map, r.x + 1, r.y + 1, T.PILLAR);
          setTile(map, r.x + r.w - 2, r.y + 1, T.PILLAR);
          setTile(map, r.x + 1, r.y + r.h - 2, T.PILLAR);
          setTile(map, r.x + r.w - 2, r.y + r.h - 2, T.PILLAR);
          const pewXs = [r.x + 2, r.x + 4, r.x + r.w - 3];
          for (const px of pewXs) {
            const pN = tileToWorld(px, r.y + 1.9);
            const pS = tileToWorld(px, r.y + r.h - 2.9);
            addProp(map, 'pew', pN.x, pN.z, { ry: 0, scale: 0.92, radius: 0.52 });
            addProp(map, 'pew', pS.x, pS.z, { ry: 0, scale: 0.92, radius: 0.52 });
          }
          const startBraziers = [
            [r.x + 2, r.y + 1], [r.x + r.w - 3, r.y + 1],
            [r.x + 2, r.y + r.h - 2], [r.x + r.w - 3, r.y + r.h - 2]
          ];
          for (const [bx, bz] of startBraziers) {
            const bp = tileToWorld(bx, bz);
            addProp(map, 'brazier', bp.x, bp.z, { radius: 0.36, light: { color: [1.0, 0.54, 0.18], intensity: 3.1, radius: 13, flicker: 0.26 } });
          }
          addProp(map, 'rubble_pile', tileToWorld(r.x + 1.5, r.y + 2.4).x, tileToWorld(r.x + 1.5, r.y + 2.4).z, { ry: 0.7, scale: 0.95, blocksMovement: false });
          addProp(map, 'rubble_pile', tileToWorld(r.x + r.w - 2.4, r.y + r.h - 2.2).x, tileToWorld(r.x + r.w - 2.4, r.y + r.h - 2.2).z, { ry: 2.1, scale: 0.9, blocksMovement: false });
          addProp(map, 'bones_pile', tileToWorld(r.x + 3.2, r.y + r.h - 1.6).x, tileToWorld(r.x + 3.2, r.y + r.h - 1.6).z, { ry: 1.4, scale: 1.0, blocksMovement: false });
          addProp(map, 'urn', tileToWorld(r.x + 1.3, r.y + r.h - 3.2).x, tileToWorld(r.x + 1.3, r.y + r.h - 3.2).z, { destructible: true, radius: 0.34 });
          addProp(map, 'urn', tileToWorld(r.x + r.w - 1.5, r.y + 2.1).x, tileToWorld(r.x + r.w - 1.5, r.y + 2.1).z, { destructible: true, radius: 0.34 });
          addDecal(map, 'blood', tileToWorld(r.cx + 0.5, r.cy + 1.2).x, tileToWorld(r.cx + 0.5, r.cy + 1.2).z, 1.5, [0.34, 0.05, 0.05], 0.45);
        } else if (r.type === 'nave') {
          // Grand crimson carpet aisle + colonnade pillars + dense parallel rows of pew & pew_broken + east altar + carnage!
          fillRect(map, r.x + 1, r.cy - 1, r.w - 2, 3, T.CARPET);
          for (let px = r.x + 2; px <= r.x + r.w - 3; px += 2) {
            if (px % 4 === (r.x + 2) % 4) {
              setTile(map, px, r.y + 1, T.PILLAR);
              setTile(map, px, r.y + r.h - 2, T.PILLAR);
              const rb1 = tileToWorld(px + 0.55, r.y + 1.45);
              const rb2 = tileToWorld(px - 0.55, r.y + r.h - 2.45);
              addProp(map, 'rubble_pile', rb1.x, rb1.z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
              addProp(map, rng() < 0.55 ? 'bones_pile' : 'rubble_pile', rb2.x, rb2.z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
            }
            // Two dense parallel bench rows on both sides of the crimson carpet runner
            const rowsN = [r.y + 2.05, r.y + 3.45];
            const rowsS = [r.y + r.h - 4.45, r.y + r.h - 3.05];
            for (const ryTile of rowsN) {
              const p1 = tileToWorld(px, ryTile);
              const brk = rng() < 0.32;
              addProp(map, brk ? 'pew_broken' : 'pew', p1.x, p1.z, { ry: brk ? M.randRange(-0.06, 0.06) : 0, scale: 0.98, radius: 0.50 });
            }
            for (const ryTile of rowsS) {
              const p2 = tileToWorld(px, ryTile);
              const brk = rng() < 0.32;
              addProp(map, brk ? 'pew_broken' : 'pew', p2.x, p2.z, { ry: brk ? M.randRange(-0.06, 0.06) : 0, scale: 0.98, radius: 0.50 });
            }
          }
          // East nave altar dais flanked by twin stone urns
          const nAltar = tileToWorld(r.x + r.w - 2.2, r.cy);
          addProp(map, 'altar', nAltar.x, nAltar.z, {
            ry: -Math.PI * 0.5, scale: 1.05, radius: 0.85,
            light: { y: 2.3, color: [1.0, 0.42, 0.16], intensity: 3.4, radius: 14, flicker: 0.24 }
          });
          addProp(map, 'urn', nAltar.x - 0.2, nAltar.z - 2.1, { destructible: true, radius: 0.34, scale: 1.08 });
          addProp(map, 'urn', nAltar.x - 0.2, nAltar.z + 2.1, { destructible: true, radius: 0.34, scale: 1.08 });

          const naveBraziers = [
            [r.x + 2, r.cy - 2], [r.cx, r.cy - 2], [r.x + r.w - 3, r.cy - 2],
            [r.x + 2, r.cy + 2], [r.cx, r.cy + 2], [r.x + r.w - 3, r.cy + 2]
          ];
          for (const [bx, bz] of naveBraziers) {
            const bp = tileToWorld(bx, bz);
            addProp(map, 'brazier', bp.x, bp.z, { radius: 0.36, light: { color: [1.0, 0.52, 0.16], intensity: 3.6, radius: 14.0, flicker: 0.26 } });
          }
          // Scattered fallen weapons & bones across the nave carnage
          for (let k = 0; k < 5; k++) {
            const wp = tileToWorld(r.x + 2 + rng() * (r.w - 4), r.cy + M.randRange(-2.2, 2.2));
            addProp(map, 'weapons_debris', wp.x, wp.z, { ry: rng() * Math.PI * 2, scale: 0.92 + rng() * 0.25, blocksMovement: false });
          }
          for (let k = 0; k < 4; k++) {
            const bp = tileToWorld(r.x + 2 + rng() * (r.w - 4), r.y + 2 + rng() * (r.h - 4));
            addProp(map, k % 2 === 0 ? 'bones_pile' : 'rubble_pile', bp.x, bp.z, { ry: rng() * Math.PI * 2, scale: 0.9 + rng() * 0.3, blocksMovement: false });
          }
          // 14 rich dark arterial crimson blood splatter decals staining the carpet and wet flagstones!
          for (let k = 0; k < 14; k++) {
            const dp = tileToWorld(r.x + 1.8 + rng() * (r.w - 3.6), r.y + 1.8 + rng() * (r.h - 3.6));
            addDecal(map, 'blood', dp.x, dp.z, 1.2 + rng() * 1.4, [0.24, 0.015, 0.018], 0.72, rng() * Math.PI * 2);
          }
        } else if (r.type === 'boss') {
          fillRect(map, r.x + 2, r.cy - 1, r.w - 4, 3, T.CARPET);
          fillRect(map, r.cx - 2, r.cy - 2, 5, 5, T.CARPET);
          setTile(map, r.x + 2, r.y + 2, T.PILLAR);
          setTile(map, r.x + r.w - 3, r.y + 2, T.PILLAR);
          setTile(map, r.x + 2, r.y + r.h - 3, T.PILLAR);
          setTile(map, r.x + r.w - 3, r.y + r.h - 3, T.PILLAR);
          const altarPos = tileToWorld(r.x + r.w - 3, r.cy);
          addProp(map, 'altar', altarPos.x, altarPos.z, {
            ry: -Math.PI * 0.5, scale: 1.25, radius: 1.0,
            light: { y: 2.6, color: [0.95, 0.28, 0.18], intensity: 3.8, radius: 16, flicker: 0.20 }
          });
          const corners = [
            [r.x + 3, r.y + 3], [r.x + r.w - 4, r.y + 3],
            [r.x + 3, r.y + r.h - 4], [r.x + r.w - 4, r.y + r.h - 4]
          ];
          for (const [bx, bz] of corners) {
            const p = tileToWorld(bx, bz);
            addProp(map, 'brazier', p.x, p.z, { radius: 0.4, light: { color: lightColor, intensity: 3.6, radius: 14.5, flicker: 0.28 } });
            addProp(map, 'bones_pile', p.x + M.randRange(-0.9, 0.9), p.z + M.randRange(-0.9, 0.9), { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          }
          addProp(map, 'rubble_pile', tileToWorld(r.x + 2.2, r.y + 3.0).x, tileToWorld(r.x + 2.2, r.y + 3.0).z, { ry: 0.8, scale: 1.05, blocksMovement: false });
          addProp(map, 'rubble_pile', tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.6).x, tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.6).z, { ry: 2.4, scale: 1.05, blocksMovement: false });
        } else if (r.type === 'normal') {
          if (r.w >= 8 && r.h >= 8) {
            setTile(map, r.x + 2, r.y + 2, T.PILLAR);
            setTile(map, r.x + r.w - 3, r.y + r.h - 3, T.PILLAR);
            addProp(map, 'rubble_pile', tileToWorld(r.x + 2.4, r.y + 2.6).x, tileToWorld(r.x + 2.4, r.y + 2.6).z, { ry: rng() * 6, scale: 0.9, blocksMovement: false });
            addProp(map, 'bones_pile', tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.4).x, tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.4).z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          }
          const b1 = tileToWorld(r.x + 2, r.y + 1);
          const b2 = tileToWorld(r.x + r.w - 3, r.y + r.h - 2);
          addProp(map, 'brazier', b1.x, b1.z, { radius: 0.36, light: { color: lightColor, intensity: 2.9, radius: 12, flicker: 0.24 } });
          addProp(map, 'brazier', b2.x, b2.z, { radius: 0.36, light: { color: lightColor, intensity: 2.9, radius: 12, flicker: 0.24 } });
          if (r.w >= 7 && r.h >= 7) {
            addProp(map, 'pew', tileToWorld(r.cx, r.y + 2).x, tileToWorld(r.cx, r.y + 2).z, { ry: 0, scale: 0.9, radius: 0.52 });
          }
        }
      } else if (biomeId === 'catacombs') {
        if (r.type === 'hub' || (r.type === 'normal' && r.w >= 9 && r.h >= 9 && rng() < 0.65)) {
          // Recessed glowing emerald toxic pools along sides (keeping center wide & walkable!)
          fillRect(map, r.x + 1, r.y + 1, 2, 2, T.WATER);
          fillRect(map, r.x + r.w - 3, r.y + r.h - 3, 2, 2, T.WATER);
          const wp = tileToWorld(r.x + 1.5, r.y + 1.5);
          map.lights.push({ x: wp.x, y: 1.0, z: wp.z, color: [0.18, 0.96, 0.56], intensity: 2.4, radius: 9.5, flicker: 0.16, phase: rng() * 6 });
        }
        if (r.type === 'boss') {
          fillRect(map, r.x + 1, r.y + 1, 2, 2, T.WATER);
          fillRect(map, r.x + r.w - 3, r.y + 1, 2, 2, T.WATER);
          fillRect(map, r.x + 1, r.y + r.h - 3, 2, 2, T.WATER);
          fillRect(map, r.x + r.w - 3, r.y + r.h - 3, 2, 2, T.WATER);
          const corners = [
            [r.x + 3, r.y + 3], [r.x + r.w - 4, r.y + 3],
            [r.x + 3, r.y + r.h - 4], [r.x + r.w - 4, r.y + r.h - 4]
          ];
          for (const [bx, bz] of corners) {
            const p = tileToWorld(bx, bz);
            addProp(map, 'pillar_bone', p.x, p.z, { scale: 1.15, radius: 0.55 });
            addProp(map, 'brazier', p.x + (bx < r.cx ? 1.4 : -1.4), p.z, {
              radius: 0.38, light: { color: [0.22, 0.98, 0.60], intensity: 3.4, radius: 14, flicker: 0.25 }
            });
          }
        } else if (r.type !== 'start' && rng() < 0.72) {
          const sp = tileToWorld(r.x + 2, r.y + r.h - 2);
          addProp(map, 'sarcophagus', sp.x, sp.z, { ry: rng() < 0.5 ? 0 : Math.PI * 0.5, scale: 1.0, radius: 0.7 });
          if (pillarType && rng() < 0.6) {
            const pp = tileToWorld(r.x + r.w - 2, r.y + 2);
            addProp(map, pillarType, pp.x, pp.z, { scale: 1.0, radius: 0.5 });
          }
        }
        if (r.type !== 'boss') {
          const bp = tileToWorld(r.cx + (rng() < 0.5 ? -2 : 2), r.y + 1);
          addProp(map, 'brazier', bp.x, bp.z, { radius: 0.38, light: { color: lightColor, intensity: 2.5, radius: 11.5, flicker: 0.20 } });
        }
      } else if (biomeId === 'molten') {
        if (r.type === 'start') {
          // Dramatic volcanic vestibule framing the descent
          const sp = tileToWorld(r.x + 1.5, r.y + 1.5);
          addProp(map, 'pillar_demon', sp.x, sp.z, { scale: 1.15, radius: 0.55 });
          addProp(map, 'pillar_demon', tileToWorld(r.x + r.w - 2.5, r.y + 1.5).x, tileToWorld(r.x + r.w - 2.5, r.y + 1.5).z, { scale: 1.15, radius: 0.55 });
          addProp(map, 'brazier', tileToWorld(r.x + 2, r.y + r.h - 2).x, tileToWorld(r.x + 2, r.y + r.h - 2).z, { radius: 0.36, light: { color: [1.0, 0.42, 0.08], intensity: 3.4, radius: 13.5, flicker: 0.28 } });
          addProp(map, 'rubble_pile', tileToWorld(r.x + 1.8, r.y + r.h - 1.6).x, tileToWorld(r.x + 1.8, r.y + r.h - 1.6).z, { ry: 0.9, scale: 1.05, blocksMovement: false });
          addProp(map, 'bones_pile', tileToWorld(r.x + r.w - 2.2, r.y + r.h - 1.9).x, tileToWorld(r.x + r.w - 2.2, r.y + r.h - 1.9).z, { ry: 2.1, scale: 1.0, blocksMovement: false });
          addDecal(map, 'scorch', tileToWorld(r.cx, r.cy).x, tileToWorld(r.cx, r.cy).z, 2.2, [0.12, 0.04, 0.02], 0.55, 0.4);
        } else if (r.type === 'hub' || (r.type === 'normal' && r.w >= 9 && r.h >= 9 && rng() < 0.72)) {
          // Dramatic glowing magma pits framing wide cobblestone walkway bridges
          fillRect(map, r.x + 1, r.y + 1, 2, 2, T.LAVA);
          fillRect(map, r.x + r.w - 3, r.y + 1, 2, 2, T.LAVA);
          fillRect(map, r.x + 1, r.y + r.h - 3, 2, 2, T.LAVA);
          fillRect(map, r.x + r.w - 3, r.y + r.h - 3, 2, 2, T.LAVA);
          const lp = tileToWorld(r.x + 1.5, r.y + 1.5);
          map.lights.push({ x: lp.x, y: 1.1, z: lp.z, color: [1.0, 0.38, 0.06], intensity: 3.4, radius: 13, flicker: 0.28, phase: rng() * 6 });
        }
        if (r.type === 'boss') {
          // Epic Lava-Ringed Throne of Ash Arena with 4 wide bridges!
          fillRect(map, r.x + 1, r.y + 1, r.w - 2, r.h - 2, T.LAVA);
          // Central octagonal stone arena platform
          fillRect(map, r.x + 3, r.y + 3, r.w - 6, r.h - 6, T.FLOOR);
          // Wide cardinal bridges crossing the magma moat
          fillRect(map, r.x, r.cy - 1, r.w, 3, T.COBBLE);
          fillRect(map, r.cx - 1, r.y, 3, r.h, T.COBBLE);
          const pillars = [
            [r.x + 3.2, r.y + 3.2], [r.x + r.w - 4.2, r.y + 3.2],
            [r.x + 3.2, r.y + r.h - 4.2], [r.x + r.w - 4.2, r.y + r.h - 4.2]
          ];
          for (const [px, pz] of pillars) {
            const p = tileToWorld(px, pz);
            addProp(map, 'pillar_demon', p.x, p.z, { scale: 1.24, radius: 0.58 });
            map.lights.push({ x: p.x, y: 2.2, z: p.z, color: [1.0, 0.36, 0.08], intensity: 3.9, radius: 16, flicker: 0.30, phase: rng() * 6 });
            addProp(map, 'rubble_pile', p.x + (px < r.cx ? -0.9 : 0.9), p.z + (pz < r.cy ? -0.8 : 0.8), { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          }
          // Bridge threshold braziers & demon columns framing the combat arena (keep SW boss sightline open!)
          const bridgeBraziers = [
            [r.x + 3, r.cy - 2], [r.x + r.w - 4, r.cy - 2], [r.x + r.w - 4, r.cy + 2]
          ];
          for (const [bx, bz] of bridgeBraziers) {
            const bp = tileToWorld(bx, bz);
            addProp(map, 'brazier', bp.x, bp.z, { radius: 0.36, light: { color: [1.0, 0.44, 0.08], intensity: 3.4, radius: 13.5, flicker: 0.28 } });
          }
          // Jagged rocks & bones along outer volcanic rim (keep SW diagonal clear for dramatic framing)
          const rimRocks = [[r.x + 3.2, r.y + 3.0], [r.x + r.w - 4.0, r.y + 3.0], [r.x + r.w - 4.0, r.y + r.h - 4.0]];
          for (const [rx, rz] of rimRocks) {
            const rp = tileToWorld(rx, rz);
            addProp(map, 'rock', rp.x, rp.z, { ry: rng() * 6, scale: 0.95 + rng() * 0.45, blocksMovement: false });
            addProp(map, 'bones_pile', rp.x + M.randRange(-0.9, 0.9), rp.z + M.randRange(-0.9, 0.9), { ry: rng() * 6, scale: 1.05, blocksMovement: false });
          }
          // Battle-scarred fallen weapons & debris framing the boss causeway
          for (let k = 0; k < 8; k++) {
            const wt = tileToWorld(r.x + 3.2 + rng() * (r.w - 6.4), r.y + 3.2 + rng() * (r.h - 6.4));
            if (M.dist2D(wt.x, wt.z, tileToWorld(r.cx, r.cy).x, tileToWorld(r.cx, r.cy).z) < 2.1) continue;
            addProp(map, k % 3 === 0 ? 'weapons_debris' : (k % 2 === 0 ? 'rubble_pile' : 'bones_pile'), wt.x, wt.z, {
              ry: rng() * Math.PI * 2, scale: 0.9 + rng() * 0.35, blocksMovement: false
            });
          }
          addDecal(map, 'scorch', tileToWorld(r.cx, r.cy).x, tileToWorld(r.cx, r.cy).z, 3.8, [0.14, 0.04, 0.02], 0.65, 0);
          // 10 rich dark arterial crimson blood pool decals staining the pale basalt boss causeway around player & Azrael!
          for (let k = 0; k < 10; k++) {
            const bd = tileToWorld(r.x + 3.5 + rng() * (r.w - 7.0), r.y + 3.5 + rng() * (r.h - 7.0));
            addDecal(map, 'blood', bd.x, bd.z, 1.5 + rng() * 1.1, [0.22, 0.012, 0.015], 0.72, rng() * Math.PI * 2);
          }
        } else if (r.type !== 'start') {
          const bp = tileToWorld(r.cx, r.y + 1);
          addProp(map, 'brazier', bp.x, bp.z, { radius: 0.38, light: { color: [1.0, 0.44, 0.10], intensity: 3.2, radius: 13, flicker: 0.28 } });
          if (pillarType && r.w >= 8 && rng() < 0.7) {
            const pp = tileToWorld(r.x + 2, r.y + r.h - 2);
            addProp(map, pillarType, pp.x, pp.z, { scale: 1.05, radius: 0.55 });
          }
          addProp(map, 'rubble_pile', tileToWorld(r.x + 1.8, r.y + 2.2).x, tileToWorld(r.x + 1.8, r.y + 2.2).z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          addProp(map, 'bones_pile', tileToWorld(r.x + r.w - 2.2, r.y + r.h - 2.2).x, tileToWorld(r.x + r.w - 2.2, r.y + r.h - 2.2).z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
        }
      }

      // Scatter destructible props (barrels, crates, urns) around edges
      if (r.type !== 'boss') {
        const destructCount = 2 + Math.floor(rng() * 4);
        for (let k = 0; k < destructCount; k++) {
          const tx = r.x + 1 + Math.floor(rng() * (r.w - 2));
          const tz = r.y + 1 + Math.floor(rng() * (r.h - 2));
          if (Math.abs(tx - r.cx) <= 1 && Math.abs(tz - r.cy) <= 1) continue;
          if (getTile(map, tx, tz) !== T.FLOOR) continue;
          const p = tileToWorld(tx, tz);
          const pType = biomeId === 'catacombs' ? (rng() < 0.6 ? 'urn' : 'barrel')
                      : biomeId === 'molten' ? 'urn'
                      : (rng() < 0.4 ? 'barrel' : rng() < 0.7 ? 'crate' : 'urn');
          addProp(map, pType, p.x + M.randRange(-0.25, 0.25), p.z + M.randRange(-0.25, 0.25), {
            destructible: true, hp: 14 + floor * 6, radius: 0.38, ry: rng() * Math.PI * 2
          });
        }
      }

      // Subtle atmospheric decals (blood / scorch / blight)
      if (r.type !== 'start' && rng() < 0.75) {
        const dp = tileToWorld(r.cx + Math.floor(rng() * 3) - 1, r.cy + Math.floor(rng() * 3) - 1);
        const col = biomeId === 'catacombs' ? [0.12, 0.44, 0.24]
                  : biomeId === 'molten' ? [0.14, 0.05, 0.03]
                  : [0.36, 0.05, 0.05];
        addDecal(map, biomeId === 'molten' ? 'scorch' : 'blood', dp.x, dp.z, 1.3 + rng() * 1.1, col, 0.42);
      }
    }

    // 7. Add enclosing walls around every carved tile
    addWallsAroundFloor(map);

    // 7b. Molten Sanctum: densely dress ALL basalt curbs adjacent to LAVA pits with rocks, rubble, bones & fallen weapons!
    if (biomeId === 'molten') {
      let rimCount = 0;
      for (let tz = 2; tz < height - 2; tz++) {
        for (let tx = 2; tx < width - 2; tx++) {
          const cur = getTile(map, tx, tz);
          if (cur !== T.FLOOR && cur !== T.COBBLE) continue;
          let touchesLava = false;
          for (let dz = -1; dz <= 1 && !touchesLava; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (getTile(map, tx + dx, tz + dz) === T.LAVA) { touchesLava = true; break; }
            }
          }
          if (!touchesLava || rng() > 0.62) continue;
          const p = tileToWorld(tx, tz);
          const offX = M.randRange(-0.62, 0.62);
          const offZ = M.randRange(-0.62, 0.62);
          const roll = rng();
          const mType = roll < 0.36 ? 'rock' : roll < 0.68 ? 'rubble_pile' : roll < 0.86 ? 'bones_pile' : 'weapons_debris';
          addProp(map, mType, p.x + offX, p.z + offZ, {
            ry: rng() * Math.PI * 2, scale: 0.72 + rng() * 0.42, blocksMovement: false
          });
          rimCount++;
        }
      }
      // Guarantee extra dramatic scatter near lava if sparse
      if (rimCount < 40 && map.rooms) {
        for (const r of map.rooms) {
          if (r.type !== 'boss' && r.type !== 'hub') continue;
          for (let k = 0; k < 16; k++) {
            const p = tileToWorld(r.x + 2.8 + rng() * (r.w - 5.6), r.y + 2.8 + rng() * (r.h - 5.6));
            if (getTile(map, Math.floor(p.x / TS), Math.floor(p.z / TS)) === T.LAVA) continue;
            addProp(map, k % 4 === 0 ? 'weapons_debris' : (k % 2 === 0 ? 'rock' : 'rubble_pile'), p.x, p.z, {
              ry: rng() * Math.PI * 2, scale: 0.76 + rng() * 0.35, blocksMovement: false
            });
          }
        }
      }
    }

    // 8. Place Stairs Up, Waypoint, Stairs Down & Spawn in guaranteed open tiles
    setTile(map, startRoom.cx - 1, startRoom.cy, T.STAIRS_UP);
    map.stairsUp = tileToWorld(startRoom.cx - 1, startRoom.cy);
    setTile(map, startRoom.cx + 1, startRoom.cy - 2, T.WAYPOINT);
    map.waypoint = tileToWorld(startRoom.cx + 1, startRoom.cy - 2);
    map.lights.push({
      x: map.waypoint.x, y: 1.8, z: map.waypoint.z,
      color: [0.42, 0.78, 1.0], intensity: 2.3, radius: 9.5, flicker: 0.12, phase: 0
    });
    map.spawn = tileToWorld(startRoom.cx, startRoom.cy + 1);
    const startBrazier = tileToWorld(startRoom.cx + 2, startRoom.cy + 2);
    addProp(map, 'brazier', startBrazier.x, startBrazier.z, {
      radius: 0.38, light: { color: lightColor, intensity: 2.8, radius: 12, flicker: 0.22 }
    });

    // Stairs down on non-final floors (for boss floors, placed behind boss altar once boss spawns/or accessible!)
    if (floor < 6) {
      const downTx = isBossFloor ? endRoom.x + endRoom.w - 3 : endRoom.cx;
      const downTz = isBossFloor ? endRoom.y + 2 : endRoom.cy;
      setTile(map, downTx, downTz, T.STAIRS_DOWN);
      map.stairsDown = tileToWorld(downTx, downTz);
    }

    // 9. Place Chests (Wooden, Ornate Gold, Cursed Blood), Shrines & Enemy Spawns
    let chestsPlaced = 0;
    let shrinesPlaced = 0;
    const shrineTypes = ['frenzy', 'healing', 'fortune', 'conduit'];
    const bossId = SOA.FLOOR_LIST[floor] ? SOA.FLOOR_LIST[floor].boss : null;

    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (r.type === 'start') continue;

      if (r.type === 'boss' && bossId) {
        const bp = tileToWorld(r.cx, r.cy);
        map.enemySpawns.push({ x: bp.x, z: bp.z, roomType: 'boss', count: 1, isBoss: true, bossType: bossId });
        // Boss arena side rewards
        const cp = tileToWorld(r.x + 3, r.y + r.h - 4);
        addChest(map, 'gold', cp.x, cp.z, Math.PI * 0.25);
        continue;
      }

      // Enemy pack spawn (richer Cathedral clashes matching Ref #1)
      const packCount = biomeId === 'cathedral'
                      ? (r.type === 'nave' ? 8 : 5 + Math.floor(rng() * 4))
                      : (r.type === 'hub' ? 6 + Math.floor(rng() * 3)
                        : r.type === 'end' ? 5 + Math.floor(rng() * 2)
                        : 4 + Math.floor(rng() * 3));
      const ep = tileToWorld(r.cx, r.cy);
      map.enemySpawns.push({ x: ep.x, z: ep.z, roomType: r.type, count: packCount, isBoss: false, bossType: null });

      // Chests
      if ((rng() < 0.58 || r.type === 'end') && chestsPlaced < 5) {
        const cType = r.type === 'end' ? 'gold' : (rng() < 0.22 ? 'cursed' : rng() < 0.55 ? 'gold' : 'wood');
        const cp = tileToWorld(r.x + r.w - 2, r.y + 2);
        if (getTile(map, r.x + r.w - 2, r.y + 2) === T.FLOOR) {
          addChest(map, cType, cp.x, cp.z, -Math.PI * 0.25);
          chestsPlaced++;
        }
      }

      // Ancient Shrines
      if (rng() < 0.34 && shrinesPlaced < 2 && r.type !== 'end') {
        const sp = tileToWorld(r.x + 2, r.y + 2);
        if (getTile(map, r.x + 2, r.y + 2) === T.FLOOR) {
          addShrine(map, shrineTypes[Math.floor(rng() * shrineTypes.length)], sp.x, sp.z);
          shrinesPlaced++;
        }
      }
    }

    return map;
  }

  function generateFloor(floorIndex, seed) {
    const f = M.clamp(Math.floor(floorIndex || 0), 0, SOA.FLOOR_LIST.length - 1);
    if (f === 0) return buildTown();
    const info = SOA.FLOOR_LIST[f];
    const rng = M.createRNG((seed || (Date.now() & 0xfffffff)) + f * 7919);
    const isBoss = !!info.boss;
    const size = info.biome === 'cathedral' ? 48 : info.biome === 'catacombs' ? 50 : 52;
    return generateDungeon(f, info.biome, size, size, rng, isBoss);
  }

  // --------------------------------------------------------------------------
  // Walkability, Collision Sliding & Fog of War
  // --------------------------------------------------------------------------
  function isTileWalkable(map, tx, tz) {
    const t = getTile(map, tx, tz);
    return t === T.FLOOR || t === T.CARPET || t === T.GRASS || t === T.COBBLE ||
           t === T.STAIRS_DOWN || t === T.STAIRS_UP || t === T.WAYPOINT;
  }

  function isWalkable(map, x, z, radius) {
    if (!map) return true;
    const r = radius !== undefined ? radius : 0.35;
    const checks = [
      [x, z],
      [x + r, z], [x - r, z],
      [x, z + r], [x, z - r],
      [x + r * 0.7, z + r * 0.7], [x - r * 0.7, z + r * 0.7],
      [x + r * 0.7, z - r * 0.7], [x - r * 0.7, z - r * 0.7]
    ];
    for (let i = 0; i < checks.length; i++) {
      const tx = Math.floor(checks[i][0] / TS);
      const tz = Math.floor(checks[i][1] / TS);
      if (!isTileWalkable(map, tx, tz)) return false;
    }
    if (map.props) {
      for (let i = 0; i < map.props.length; i++) {
        const p = map.props[i];
        if (!p.blocksMovement || p.broken) continue;
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < r + (p.radius || 0.42)) return false;
      }
    }
    return true;
  }

  function resolveMovement(map, x, z, dx, dz, radius) {
    const r = radius !== undefined ? radius : 0.42;
    let nx = x + dx;
    let nz = z + dz;
    if (isWalkable(map, nx, nz, r)) {
      return { x: nx, z: nz };
    }
    // Slide along X
    if (isWalkable(map, x + dx, z, r)) {
      return { x: x + dx, z };
    }
    // Slide along Z
    if (isWalkable(map, x, z + dz, r)) {
      return { x, z: z + dz };
    }
    // Gentle push away from blocking props so player never snags on corners
    if (map && map.props) {
      for (let i = 0; i < map.props.length; i++) {
        const p = map.props[i];
        if (!p.blocksMovement || p.broken) continue;
        const pr = p.radius || 0.42;
        const dist = Math.hypot(nx - p.x, nz - p.z);
        if (dist < r + pr && dist > 0.001) {
          const push = (r + pr - dist);
          const px = nx + ((nx - p.x) / dist) * push;
          const pz = nz + ((nz - p.z) / dist) * push;
          if (isWalkable(map, px, pz, r * 0.9)) return { x: px, z: pz };
        }
      }
    }
    return { x, z };
  }

  function revealFog(map, wx, wz, radiusTiles) {
    if (!map) return;
    if (map.biomeId === 'town') {
      map.explored.fill(1);
      map.visible.fill(1);
      return;
    }
    const r = radiusTiles || 8;
    const { tx: cx, tz: cz } = worldToTile(wx, wz);
    const w = map.width, h = map.height;

    // Fade previously visible tiles back to explored
    map.visible.fill(0);
    const r2 = r * r;
    const z0 = Math.max(0, cz - r);
    const z1 = Math.min(h - 1, cz + r);
    const x0 = Math.max(0, cx - r);
    const x1 = Math.min(w - 1, cx + r);

    for (let z = z0; z <= z1; z++) {
      const dz = z - cz;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dz * dz <= r2) {
          const i = z * w + x;
          map.explored[i] = 1;
          map.visible[i] = 1;
        }
      }
    }
  }

  function getFloorHeight() {
    return 0;
  }

  SOA.World = {
    generateFloor,
    tileToWorld,
    worldToTile,
    getTile,
    setTile,
    isTileWalkable,
    isWalkable,
    resolveMovement,
    revealFog,
    getFloorHeight
  };
})(window);
