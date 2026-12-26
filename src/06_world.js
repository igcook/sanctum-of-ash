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
      y: opts.y !== undefined ? opts.y : 0,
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
    if (opts.sx !== undefined) p.sx = opts.sx;
    if (opts.sy !== undefined) p.sy = opts.sy;
    if (opts.sz !== undefined) p.sz = opts.sz;
    if (opts.colorTint !== undefined || opts.tint !== undefined) {
      const c = opts.colorTint !== undefined ? opts.colorTint : opts.tint;
      p.colorTint = c;
      p.tint = c;
    }
    if (opts.colorVar !== undefined) p.colorVar = opts.colorVar;
    if (opts.foliageTier !== undefined) {
      p.foliageTier = opts.foliageTier;
    } else if (type === 'grass_tuft_lush' || type === 'grass_clump_tall' || type === 'fern_bush' || type === 'reed_clump' || type === 'grass_tuft') {
      p.foliageTier = 0;
    }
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
  // Floor 0: Oakhaven Encampment (Handcrafted Town — D2R Rogue Encampment Diorama)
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

  function paintWindingRoad(map, points, radius, tileVal, rng) {
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, z0] = points[i];
      const [x1, z1] = points[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(2, Math.ceil(dist * 2.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = x0 + (x1 - x0) * t;
        const cz = z0 + (z1 - z0) * t;
        const rx = radius + (rng() - 0.5) * 0.35;
        const rz = radius + (rng() - 0.5) * 0.35;
        const minX = Math.max(2, Math.floor(cx - rx - 1));
        const maxX = Math.min(map.width - 3, Math.ceil(cx + rx + 1));
        const minZ = Math.max(2, Math.floor(cz - rz - 1));
        const maxZ = Math.min(map.height - 3, Math.ceil(cz + rz + 1));
        for (let z = minZ; z <= maxZ; z++) {
          for (let x = minX; x <= maxX; x++) {
            const dx = (x - cx) / rx;
            const dz = (z - cz) / rz;
            if (dx * dx + dz * dz <= 1.0 + (rng() - 0.5) * 0.25) {
              setTile(map, x, z, tileVal);
            }
          }
        }
      }
    }
  }

  function buildTown() {
    const w = 40, h = 38;
    const map = createBaseMap(0, 'town', w, h);
    const rng = M.createRNG(4099);

    // Rich dark-fantasy organic meadow color palette (dark olive, damp moss, weathered sage, dry straw)
    const FOLIAGE_PALETTE = [
      [0.40, 0.52, 0.28], // dark olive
      [0.33, 0.48, 0.29], // damp moss
      [0.48, 0.60, 0.34], // rich meadow green
      [0.64, 0.58, 0.36], // dry straw / clover
      [0.36, 0.50, 0.28]  // deep woodland moss
    ];
    function makeFoliageOpts(scaleMin, scaleSpan, extra) {
      const base = FOLIAGE_PALETTE[Math.floor(rng() * FOLIAGE_PALETTE.length)];
      const j = (rng() - 0.5) * 0.08;
      const tint = [
        Number(M.clamp(base[0] + j, 0.22, 0.78).toFixed(3)),
        Number(M.clamp(base[1] + j * 0.9, 0.30, 0.76).toFixed(3)),
        Number(M.clamp(base[2] + j * 0.6, 0.18, 0.52).toFixed(3))
      ];
      const tierRoll = rng();
      // Tier distribution: ~25% tier 0 (core), ~30% tier 1 (medium), ~45% tier 2 (high extra density)
      const foliageTier = tierRoll < 0.25 ? 0 : (tierRoll < 0.55 ? 1 : 2);
      return Object.assign({
        ry: rng() * Math.PI * 2,
        scale: scaleMin + rng() * scaleSpan,
        blocksMovement: false,
        colorTint: tint,
        tint: tint,
        colorVar: Number(rng().toFixed(3)),
        foliageTier
      }, extra || {});
    }

    // 1. Outer perimeter boundary & rich dark meadow grass interior
    fillRect(map, 0, 0, w, h, T.WALL);
    fillRect(map, 2, 2, w - 4, h - 4, T.GRASS);

    // 2. Organic irregular central plaza, compound yards & winding muddy dirt roads
    paintOrganicPatch(map, 15.8, 18.0, 4.8, 4.4, T.COBBLE, rng); // Central Waypoint & Well square
    paintOrganicPatch(map, 9.6, 9.4, 4.8, 4.4, T.COBBLE, rng);   // NW Blacksmith compound yard
    paintOrganicPatch(map, 19.2, 9.4, 4.2, 3.8, T.COBBLE, rng);  // NE Apothecary & Wagon square
    paintOrganicPatch(map, 33.4, 20.0, 3.6, 3.8, T.COBBLE, rng); // East Bank Cathedral Gate court

    // Winding dirt/cobble trails connecting every landmark organically
    paintWindingRoad(map, [[10.0, 10.6], [10.8, 12.6], [12.0, 14.5], [14.2, 16.5], [15.8, 18.0]], 1.45, T.COBBLE, rng); // Blacksmith -> Central Plaza
    paintWindingRoad(map, [[11.0, 9.8], [14.5, 9.6], [17.8, 10.0], [19.4, 9.8]], 1.25, T.COBBLE, rng);                   // Blacksmith -> Apothecary north lane
    paintWindingRoad(map, [[19.2, 10.6], [18.0, 13.4], [17.2, 16.0], [16.0, 17.5]], 1.35, T.COBBLE, rng);                // Apothecary/Elder -> Central Plaza
    paintWindingRoad(map, [[15.2, 20.0], [18.5, 19.8], [21.5, 20.0], [23.8, 20.0]], 1.55, T.COBBLE, rng);                // Central Plaza -> West Bridgehead
    paintWindingRoad(map, [[29.4, 20.0], [31.6, 20.0], [34.0, 20.0]], 1.55, T.COBBLE, rng);                              // East Bridgehead -> Cathedral Gate
    paintWindingRoad(map, [[15.0, 20.8], [13.4, 23.8], [10.8, 26.2]], 1.15, T.COBBLE, rng);                              // SW camp footpath
    paintWindingRoad(map, [[15.8, 20.4], [17.4, 22.4], [18.4, 23.4]], 1.0, T.COBBLE, rng);                               // Soft path grazing toward SE meadow

    // Keep blacksmith storage nook & bridge approaches solidly grounded
    fillRect(map, 13, 12, 3, 3, T.COBBLE);
    fillRect(map, 22, 19, 2, 3, T.COBBLE);
    fillRect(map, 30, 19, 2, 3, T.COBBLE);

    // Subtle mossy grass breaks & stepping stones dissolving road edges
    const mossyBreaks = [[13, 11], [15, 12], [20, 13], [11, 21], [21, 17]];
    for (const [mx, mz] of mossyBreaks) setTile(map, mx, mz, T.GRASS);
    const steppingStones = [
      [11, 15], [13, 16], [17, 14], [19, 15], [21, 19], [21, 21],
      [13, 21], [16, 22], [18, 21], [8, 13], [14, 8]
    ];
    for (const [sx, sz] of steppingStones) setTile(map, sx, sz, T.COBBLE);

    // 3. Scenic Winding Dark Murky River (WATER, 3-4 tiles wide) along East/SE Flank
    function getRiverCenterX(tz) {
      if (tz >= 17 && tz <= 23) return 26.5; // Straightened for the arched stone bridge span
      if (tz < 17) return 26.5 + Math.sin((17 - tz) * 0.24) * 1.45 + (17 - tz) * 0.08;
      return 26.5 - (tz - 23) * 0.26 + Math.sin((tz - 23) * 0.30) * 1.05;
    }
    const riverBanks = [];
    for (let tz = 2; tz <= h - 3; tz++) {
      const rcx = getRiverCenterX(tz);
      const halfW = (tz >= 17 && tz <= 23) ? 1.85 : (1.65 + Math.sin(tz * 0.5) * 0.28);
      const xMin = Math.max(20, Math.round(rcx - halfW));
      const xMax = Math.min(w - 5, Math.round(rcx + halfW));
      for (let tx = xMin; tx <= xMax; tx++) {
        setTile(map, tx, tz, T.WATER);
      }
      riverBanks.push({ tz, westX: xMin - 1, eastX: xMax + 1, waterMin: xMin, waterMax: xMax });
    }

    // 4. Dramatic 3-Tile-Wide Arched Stone Bridge (BRIDGE) Spanning the Murky River
    // Runs along +X (tx = 24..29, tz = 19..21) — matches D2R diagonal bridge composition!
    for (let tz = 19; tz <= 21; tz++) {
      for (let tx = 24; tx <= 29; tx++) {
        setTile(map, tx, tz, T.BRIDGE);
      }
    }
    // Weathered stone bridge parapets (length 2.04u = 1.0 tile) seamlessly lining both bridge edges!
    for (let bx = 24; bx <= 29; bx++) {
      const pN = tileToWorld(bx, 18.48);
      const pS = tileToWorld(bx, 21.52);
      addProp(map, 'bridge_parapet', pN.x, pN.z, { ry: 0, scale: 1.0, radius: 0.30 });
      addProp(map, 'bridge_parapet', pS.x, pS.z, { ry: 0, scale: 1.0, radius: 0.30 });
    }
    // Bridgehead tripod fire braziers casting warm amber firelight across the stone arch & dark water
    const bridgeheadBraziers = [
      [23.2, 18.25], [23.2, 21.75],
      [29.8, 18.25], [29.8, 21.75]
    ];
    for (const [bx, bz] of bridgeheadBraziers) {
      const bp = tileToWorld(bx, bz);
      addProp(map, 'tripod_brazier', bp.x, bp.z, {
        radius: 0.34,
        light: { y: 1.9, color: [1.0, 0.50, 0.14], intensity: 3.2, radius: 11.5, flicker: 0.26 }
      });
    }

    // Shoreline storytelling along BOTH dark riverbanks (dense overlapping wet boulders, reeds, ferns & damp mud to mask grid edges!)
    for (let i = 0; i < riverBanks.length; i++) {
      const b = riverBanks[i];
      const inBridgeDeck = b.tz >= 19 && b.tz <= 21;

      if (inBridgeDeck) {
        // Right beside the stone bridge abutments, scatter protruding wet rocks & reeds in the shallows
        if (b.tz === 19 || b.tz === 21) {
          const zEdge = b.tz === 19 ? 18.08 : 21.92;
          for (const bx of [24.2, 25.4, 27.6, 28.8]) {
            const p = tileToWorld(bx + M.randRange(-0.25, 0.25), zEdge + M.randRange(-0.18, 0.18));
            addProp(map, 'moss_boulder', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.62 + rng() * 0.65, blocksMovement: false });
          }
          for (const rx of [24.7, 26.0, 27.1, 28.4]) {
            const rp = tileToWorld(rx + M.randRange(-0.2, 0.2), zEdge + M.randRange(-0.22, 0.22));
            addProp(map, 'reed_clump', rp.x, rp.z, makeFoliageOpts(0.90, 0.48));
          }
        }
        continue;
      }

      // Bridge wing-wall junctions (tz 17-18 & 22-23): rich overlapping boulder/reed/fern nests softening the stonework!
      if (b.tz === 17 || b.tz === 18 || b.tz === 22 || b.tz === 23) {
        const wingXs = [23.6, 24.4, 25.1, 28.1, 28.9, 29.5];
        for (const wx of wingXs) {
          if (rng() < 0.72) {
            const wp = tileToWorld(wx + M.randRange(-0.28, 0.28), b.tz + M.randRange(-0.28, 0.28));
            addProp(map, 'moss_boulder', wp.x, wp.z, { ry: rng() * Math.PI * 2, scale: 0.58 + rng() * 0.72, blocksMovement: false });
          }
          if (rng() < 0.78) {
            const rp = tileToWorld(wx + M.randRange(-0.32, 0.32), b.tz + M.randRange(-0.32, 0.32));
            addProp(map, rng() < 0.68 ? 'reed_clump' : 'fern_bush', rp.x, rp.z, makeFoliageOpts(0.85, 0.48));
          }
        }
        const dmW = tileToWorld(23.8, b.tz);
        const dmE = tileToWorld(29.2, b.tz);
        addDecal(map, 'dirt', dmW.x, dmW.z, 2.6, [0.09, 0.09, 0.07], 0.52, rng() * Math.PI * 2);
        addDecal(map, 'dirt', dmE.x, dmE.z, 2.6, [0.09, 0.09, 0.07], 0.52, rng() * Math.PI * 2);
      }

      // West bank: continuous overlapping boulders right on water-grass seam + tangled reeds + overhanging ferns
      const wBoulderCount = rng() < 0.55 ? 2 : 1;
      for (let k = 0; k < wBoulderCount; k++) {
        const wb = tileToWorld(b.waterMin - 0.45 + rng() * 0.68, b.tz + M.randRange(-0.42, 0.42));
        addProp(map, 'moss_boulder', wb.x, wb.z, {
          ry: rng() * Math.PI * 2, scale: 0.55 + rng() * 0.80, blocksMovement: false
        });
      }
      const wReedCount = rng() < 0.65 ? 2 : 1;
      for (let k = 0; k < wReedCount; k++) {
        const wr = tileToWorld(b.waterMin - 0.25 + rng() * 0.62, b.tz + M.randRange(-0.42, 0.42));
        addProp(map, 'reed_clump', wr.x, wr.z, makeFoliageOpts(0.78, 0.62));
      }
      if (rng() < 0.78) {
        const wf = tileToWorld(b.westX - 0.35 + M.randRange(-0.35, 0.35), b.tz + M.randRange(-0.38, 0.38));
        if (getTile(map, Math.floor(wf.x / TS), Math.floor(wf.z / TS)) === T.GRASS) {
          addProp(map, rng() < 0.62 ? 'fern_bush' : 'grass_clump_tall', wf.x, wf.z, makeFoliageOpts(0.82, 0.52));
        }
      }

      // East bank: continuous overlapping boulders right on water-grass seam + tangled reeds + overhanging ferns
      const eBoulderCount = rng() < 0.55 ? 2 : 1;
      for (let k = 0; k < eBoulderCount; k++) {
        const eb = tileToWorld(b.waterMax + 0.45 - rng() * 0.68, b.tz + M.randRange(-0.42, 0.42));
        addProp(map, 'moss_boulder', eb.x, eb.z, {
          ry: rng() * Math.PI * 2, scale: 0.55 + rng() * 0.80, blocksMovement: false
        });
      }
      const eReedCount = rng() < 0.65 ? 2 : 1;
      for (let k = 0; k < eReedCount; k++) {
        const er = tileToWorld(b.waterMax + 0.25 - rng() * 0.62, b.tz + M.randRange(-0.42, 0.42));
        addProp(map, 'reed_clump', er.x, er.z, makeFoliageOpts(0.78, 0.62));
      }
      if (rng() < 0.78) {
        const ef = tileToWorld(b.eastX + 0.35 + M.randRange(-0.35, 0.35), b.tz + M.randRange(-0.38, 0.38));
        if (getTile(map, Math.floor(ef.x / TS), Math.floor(ef.z / TS)) === T.GRASS) {
          addProp(map, rng() < 0.62 ? 'fern_bush' : 'grass_clump_tall', ef.x, ef.z, makeFoliageOpts(0.82, 0.52));
        }
      }

      // Continuous damp dark mud & mossy shoreline decals dissolving every bank step
      if (b.tz % 2 === 0) {
        const dmW = tileToWorld(b.westX + 0.38, b.tz + M.randRange(-0.25, 0.25));
        const dmE = tileToWorld(b.eastX - 0.38, b.tz + M.randRange(-0.25, 0.25));
        addDecal(map, 'dirt', dmW.x, dmW.z, 2.2 + rng() * 0.7, [0.09, 0.10, 0.07], 0.48, rng() * Math.PI * 2);
        addDecal(map, 'dirt', dmE.x, dmE.z, 2.2 + rng() * 0.7, [0.09, 0.10, 0.07], 0.48, rng() * Math.PI * 2);
      }
    }

    // 5. Central Square: Spawn, Waypoint Pad, Stone Well & Personal Stash
    const wpPos = tileToWorld(16, 17);
    setTile(map, 16, 17, T.WAYPOINT);
    map.waypoint = wpPos;
    map.spawn = tileToWorld(15, 20);
    map.lights.push({
      x: wpPos.x, y: 1.8, z: wpPos.z,
      color: [0.42, 0.78, 1.0], intensity: 2.5, radius: 10.5, flicker: 0.12, phase: 0
    });

    // Stone Well (D2R Camp Square Landmark) with organic pottery nest tucked tightly against stonework + barrels, sacks, woodpile & crate
    const wellPos = tileToWorld(12.2, 18.8);
    addProp(map, 'stone_well', wellPos.x, wellPos.z, { ry: 0.22, scale: 1.08, radius: 0.95 });
    // Tightly clustered varied clay pottery hugging SE stone apron (zero straight line!)
    addProp(map, 'urn', tileToWorld(12.92, 19.32).x, tileToWorld(12.92, 19.32).z, { destructible: true, ry: 0.45, radius: 0.26, scale: 0.66 });
    addProp(map, 'urn', tileToWorld(12.56, 19.70).x, tileToWorld(12.56, 19.70).z, { destructible: true, ry: 2.15, radius: 0.32, scale: 1.02 });
    addProp(map, 'urn', tileToWorld(13.24, 19.64).x, tileToWorld(13.24, 19.64).z, { destructible: true, ry: 4.30, radius: 0.28, scale: 0.78 });
    // Paired burlap sacks, barrel, crate & chopped firewood wrapping west/north rim of well
    addProp(map, 'sack_pile', tileToWorld(11.24, 19.18).x, tileToWorld(11.24, 19.18).z, { ry: 0.62, scale: 0.98, radius: 0.44 });
    addProp(map, 'sack_pile', tileToWorld(11.62, 19.78).x, tileToWorld(11.62, 19.78).z, { ry: 2.40, scale: 0.78, radius: 0.38 });
    addProp(map, 'barrel', tileToWorld(11.32, 18.02).x, tileToWorld(11.32, 18.02).z, { destructible: true, ry: 0.3, radius: 0.38, scale: 0.96 });
    // Tucked snugly SW of the stone well so no stray tan box peeks at bottom edge of blacksmith view
    addProp(map, 'crate', tileToWorld(11.15, 19.65).x, tileToWorld(11.15, 19.65).z, { destructible: true, ry: 0.34, radius: 0.38, scale: 0.84 });
    addProp(map, 'woodpile', tileToWorld(10.78, 18.62).x, tileToWorld(10.78, 18.62).z, { ry: 0.72, scale: 0.88, radius: 0.48 });
    addProp(map, 'tripod_brazier', tileToWorld(13.6, 17.4).x, tileToWorld(13.6, 17.4).z, {
      radius: 0.34,
      light: { y: 1.9, color: [1.0, 0.50, 0.14], intensity: 2.8, radius: 11.0, flicker: 0.24 }
    });

    // Personal Stash Chest conveniently accessible on NE rim of central plaza
    const stashPos = tileToWorld(19.4, 16.0);
    addChest(map, 'stash', stashPos.x, stashPos.z, -Math.PI * 0.25);

    // Plaza perimeter tripod braziers lighting the crossroads
    const plazaBraziers = [[18.8, 18.4], [14.2, 22.0], [18.8, 21.8]];
    for (const [tx, tz] of plazaBraziers) {
      const bp = tileToWorld(tx, tz);
      addProp(map, 'tripod_brazier', bp.x, bp.z, {
        radius: 0.34,
        light: { y: 1.9, color: [1.0, 0.50, 0.14], intensity: 2.7, radius: 10.5, flicker: 0.24 }
      });
    }

    // 6. East Bank Sanctuary: Ancient Cathedral Gate -> Sunken Cathedral Floor 1
    const gatePos = tileToWorld(34, 20);
    setTile(map, 34, 20, T.STAIRS_DOWN);
    map.stairsDown = gatePos;
    setTile(map, 33, 18, T.PILLAR);
    setTile(map, 33, 22, T.PILLAR);
    addProp(map, 'tripod_brazier', tileToWorld(32.3, 18.6).x, tileToWorld(32.3, 18.6).z, {
      radius: 0.36,
      light: { y: 1.9, color: [1.0, 0.48, 0.14], intensity: 3.3, radius: 12.0, flicker: 0.28 }
    });
    addProp(map, 'tripod_brazier', tileToWorld(32.3, 21.4).x, tileToWorld(32.3, 21.4).z, {
      radius: 0.36,
      light: { y: 1.9, color: [1.0, 0.48, 0.14], intensity: 3.3, radius: 12.0, flicker: 0.28 }
    });
    // Ruined stone walls & weathered altar framing the east cathedral gate
    addProp(map, 'stone_rubble_wall', tileToWorld(34.6, 17.4).x, tileToWorld(34.6, 17.4).z, { ry: 0.15, scale: 1.05, radius: 0.72 });
    addProp(map, 'stone_rubble_wall', tileToWorld(34.6, 22.6).x, tileToWorld(34.6, 22.6).z, { ry: -0.15, scale: 1.05, radius: 0.72 });
    addProp(map, 'altar', tileToWorld(32.8, 15.2).x, tileToWorld(32.8, 15.2).z, {
      ry: 0.4, scale: 0.92, radius: 0.85,
      light: { y: 2.3, color: [1.0, 0.72, 0.36], intensity: 2.2, radius: 9.5, flicker: 0.14 }
    });
    addProp(map, 'rubble_pile', tileToWorld(31.8, 17.5).x, tileToWorld(31.8, 17.5).z, { ry: 0.8, scale: 0.95, blocksMovement: false });
    addProp(map, 'rubble_pile', tileToWorld(35.2, 21.5).x, tileToWorld(35.2, 21.5).z, { ry: 2.1, scale: 0.92, blocksMovement: false });
    addProp(map, 'urn', tileToWorld(33.2, 17.2).x, tileToWorld(33.2, 17.2).z, { destructible: true, radius: 0.34 });
    addProp(map, 'urn', tileToWorld(33.2, 22.8).x, tileToWorld(33.2, 22.8).z, { destructible: true, radius: 0.34 });

    // 7. NW BLACKSMITH COMPOUND (D2R Rogue Encampment Hero Diorama)
    // Domed beehive hearth forge on screen-left with glowing forge_coals strictly tucked inside the firebox recess
    const forgePos = tileToWorld(6.5, 9.2);
    const forgeRy = 0.55;
    const forgeScale = 1.20;
    addProp(map, 'forge_dome', forgePos.x, forgePos.z, {
      ry: forgeRy, scale: forgeScale, radius: 1.15,
      light: { y: 1.85, color: [1.0, 0.46, 0.10], intensity: 5.4, radius: 16.5, flicker: 0.30 }
    });
    // Seat forge_coals strictly inside the recessed firebox cavity (local z=0.50, y=0.58 world > 0.552 hearth floor top)
    // so ZERO glowing yellow coal ever pokes underneath the front stone apron ledge onto the dirt floor!
    const coalLocalZ = 0.50;
    const coalsX = forgePos.x + Math.sin(forgeRy) * coalLocalZ * forgeScale;
    const coalsZ = forgePos.z + Math.cos(forgeRy) * coalLocalZ * forgeScale;
    addProp(map, 'forge_coals', coalsX, coalsZ, {
      y: 0.58,
      ry: forgeRy,
      scale: 0.92,
      sx: 1.00,
      sy: 0.88,
      sz: 0.78,
      blocksMovement: false,
      light: { y: 1.12, color: [1.0, 0.38, 0.08], intensity: 3.2, radius: 9.0, flicker: 0.34 }
    });
    addDecal(map, 'scorch', forgePos.x + 0.7, forgePos.z + 0.8, 2.9, [0.10, 0.06, 0.04], 0.62, 0);

    // Garrick's thatched timber lean-to canopy roof positioned visibly over his workbench & anvil area
    // (open 4-post canopy roof: blocksMovement: false so players walk freely under eaves to Garrick & anvil)
    addProp(map, 'lean_to', tileToWorld(9.25, 7.65).x, tileToWorld(9.25, 7.65).z, { ry: 0.22, scale: 1.26, blocksMovement: false });
    addProp(map, 'bench_work', tileToWorld(8.6, 7.3).x, tileToWorld(8.6, 7.3).z, { ry: 0.18, scale: 1.0, radius: 0.60 });
    addProp(map, 'weapon_rack', tileToWorld(10.9, 7.1).x, tileToWorld(10.9, 7.1).z, { ry: -0.25, scale: 1.05, radius: 0.52 });

    // Worn timber duckboards under forge hearth -> anvil -> Garrick
    const pad1 = tileToWorld(8.1, 8.9);
    const pad2 = tileToWorld(9.2, 8.3);
    addProp(map, 'wood_planks_pad', pad1.x, pad1.z, { ry: 0.42, scale: 1.05, blocksMovement: false });
    addProp(map, 'wood_planks_pad', pad2.x, pad2.z, { ry: 0.25, scale: 1.05, blocksMovement: false });

    // Anvil & Master Blacksmith Garrick
    addProp(map, 'anvil', tileToWorld(9.1, 8.8).x, tileToWorld(9.1, 8.8).z, { ry: 0.42, scale: 1.06, radius: 0.52 });
    const garrickPos = tileToWorld(10.0, 9.8);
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

    // Authentic smithy clutter: quench barrels, stacked chopped firewood, clay urns, crates & burlap sacks
    addProp(map, 'barrel', tileToWorld(8.2, 9.8).x, tileToWorld(8.2, 9.8).z, { destructible: true, radius: 0.36, scale: 0.94 });
    addProp(map, 'barrel', tileToWorld(7.7, 7.4).x, tileToWorld(7.7, 7.4).z, { destructible: true, radius: 0.38, scale: 0.98 });
    addProp(map, 'barrel', tileToWorld(10.5, 8.4).x, tileToWorld(10.5, 8.4).z, { destructible: true, radius: 0.36, scale: 0.92 });
    addProp(map, 'urn', tileToWorld(7.3, 7.0).x, tileToWorld(7.3, 7.0).z, { destructible: true, radius: 0.30, scale: 0.90 });
    addProp(map, 'urn', tileToWorld(10.9, 8.0).x, tileToWorld(10.9, 8.0).z, { destructible: true, radius: 0.30, scale: 0.85 });
    addProp(map, 'woodpile', tileToWorld(11.6, 9.2).x, tileToWorld(11.6, 9.2).z, { ry: -0.35, scale: 1.05, radius: 0.52 });
    addProp(map, 'woodpile', tileToWorld(11.9, 10.2).x, tileToWorld(11.9, 10.2).z, { ry: 0.45, scale: 0.90, radius: 0.48 });
    addProp(map, 'woodpile', tileToWorld(5.5, 7.6).x, tileToWorld(5.5, 7.6).z, { ry: 0.55, scale: 0.98, radius: 0.52 });
    addProp(map, 'crate', tileToWorld(11.6, 7.6).x, tileToWorld(11.6, 7.6).z, { destructible: true, radius: 0.42 });
    addProp(map, 'sack_pile', tileToWorld(6.7, 11.4).x, tileToWorld(6.7, 11.4).z, { ry: 0.35, scale: 0.98, radius: 0.44 });

    // Tripod fire braziers flanking forge mouth & smithy lane
    addProp(map, 'tripod_brazier', tileToWorld(5.4, 10.7).x, tileToWorld(5.4, 10.7).z, {
      radius: 0.32,
      light: { y: 1.9, color: [1.0, 0.50, 0.14], intensity: 3.1, radius: 11.5, flicker: 0.28 }
    });
    addProp(map, 'tripod_brazier', tileToWorld(11.1, 10.8).x, tileToWorld(11.1, 10.8).z, {
      radius: 0.32,
      light: { y: 1.9, color: [1.0, 0.52, 0.16], intensity: 3.0, radius: 11.5, flicker: 0.26 }
    });

    // Continuous stacked stone_rubble_wall (length 2.2u = 1.1 tiles) framing north & northeast compound perimeter
    for (const wx of [6.0, 7.05, 8.1, 9.15, 10.2, 11.25]) {
      const wp = tileToWorld(wx, 4.95);
      addProp(map, 'stone_rubble_wall', wp.x, wp.z, { ry: (rng() - 0.5) * 0.04, scale: 1.02, radius: 0.65 });
    }
    for (const wz of [5.6, 6.65, 7.7, 8.75]) {
      const wp = tileToWorld(12.3, wz);
      addProp(map, 'stone_rubble_wall', wp.x, wp.z, { ry: Math.PI * 0.5 + (rng() - 0.5) * 0.04, scale: 1.02, radius: 0.65 });
    }

    // Iconic foreground L-shaped stone rubble storage nook (leaving ?jump=town spot at ~11.6, 12.85 wide open!)
    for (const wx of [13.2, 14.25, 15.25]) {
      const wp = tileToWorld(wx, 14.85);
      addProp(map, 'stone_rubble_wall', wp.x, wp.z, { ry: 0.02, scale: 1.0, radius: 0.62 });
    }
    for (const wz of [12.75, 13.8]) {
      const wp = tileToWorld(15.85, wz);
      addProp(map, 'stone_rubble_wall', wp.x, wp.z, { ry: Math.PI * 0.5, scale: 1.0, radius: 0.62 });
    }
    addProp(map, 'cart', tileToWorld(14.2, 13.2).x, tileToWorld(14.2, 13.2).z, { ry: -0.45, scale: 1.02, radius: 0.82 });
    addProp(map, 'barrel', tileToWorld(13.1, 13.5).x, tileToWorld(13.1, 13.5).z, { destructible: true, radius: 0.38 });
    addProp(map, 'barrel', tileToWorld(13.7, 14.0).x, tileToWorld(13.7, 14.0).z, { destructible: true, radius: 0.38 });
    addProp(map, 'urn', tileToWorld(13.38, 12.62).x, tileToWorld(13.38, 12.62).z, { destructible: true, ry: 0.9, radius: 0.28, scale: 0.72 });
    addProp(map, 'urn', tileToWorld(15.22, 14.28).x, tileToWorld(15.22, 14.28).z, { destructible: true, ry: 2.6, radius: 0.32, scale: 0.98 });
    addProp(map, 'urn', tileToWorld(15.32, 13.78).x, tileToWorld(15.32, 13.78).z, { destructible: true, ry: 4.1, radius: 0.26, scale: 0.64 });
    addProp(map, 'sack_pile', tileToWorld(14.78, 13.86).x, tileToWorld(14.78, 13.86).z, { ry: 0.7, scale: 0.98, radius: 0.44 });
    addProp(map, 'sack_pile', tileToWorld(14.28, 14.18).x, tileToWorld(14.28, 14.18).z, { ry: 2.1, scale: 0.85, radius: 0.40 });
    addProp(map, 'woodpile', tileToWorld(14.9, 12.1).x, tileToWorld(14.9, 12.1).z, { ry: 1.1, scale: 0.92, radius: 0.50 });
    addProp(map, 'tripod_brazier', tileToWorld(16.2, 14.9).x, tileToWorld(16.2, 14.9).z, {
      radius: 0.32,
      light: { y: 1.9, color: [1.0, 0.50, 0.14], intensity: 3.1, radius: 11.5, flicker: 0.26 }
    });

    // 8. NE APOTHECARY, QUEST MASTER & MERCHANT WAGON SQUARE
    // Detailed wooden merchant wagon flanked by tight wheel-side pottery clusters, crates, barrels, sacks & firewood
    const wagonPos = tileToWorld(21.2, 7.6);
    addProp(map, 'wooden_wagon', wagonPos.x, wagonPos.z, { ry: 0.38, scale: 1.12, radius: 1.25 });
    addProp(map, 'crate', tileToWorld(22.6, 9.2).x, tileToWorld(22.6, 9.2).z, { destructible: true, ry: 0.22, radius: 0.44 });
    addProp(map, 'crate', tileToWorld(22.9, 8.2).x, tileToWorld(22.9, 8.2).z, { destructible: true, ry: -0.35, radius: 0.42, scale: 0.86 });
    addProp(map, 'barrel', tileToWorld(21.8, 9.6).x, tileToWorld(21.8, 9.6).z, { destructible: true, ry: 0.4, radius: 0.38 });
    addProp(map, 'barrel', tileToWorld(20.4, 6.2).x, tileToWorld(20.4, 6.2).z, { destructible: true, ry: 1.1, radius: 0.38 });
    addProp(map, 'woodpile', tileToWorld(22.55, 6.75).x, tileToWorld(22.55, 6.75).z, { ry: 0.85, scale: 0.92, radius: 0.50 });
    addProp(map, 'sack_pile', tileToWorld(20.85, 9.85).x, tileToWorld(20.85, 9.85).z, { ry: -0.45, scale: 1.0, radius: 0.46 });
    addProp(map, 'sack_pile', tileToWorld(22.2, 10.2).x, tileToWorld(22.2, 10.2).z, { ry: 1.2, scale: 0.84, radius: 0.42 });
    // Organic pottery trio tucked tightly against front wagon wheel & tongue
    addProp(map, 'urn', tileToWorld(20.12, 8.28).x, tileToWorld(20.12, 8.28).z, { destructible: true, ry: 0.5, radius: 0.26, scale: 0.64 });
    addProp(map, 'urn', tileToWorld(20.45, 8.58).x, tileToWorld(20.45, 8.58).z, { destructible: true, ry: 2.3, radius: 0.32, scale: 1.02 });
    addProp(map, 'urn', tileToWorld(19.86, 8.62).x, tileToWorld(19.86, 8.62).z, { destructible: true, ry: 3.9, radius: 0.28, scale: 0.78 });

    // Apothecary thatched lean-to shelter & herbalist workbench centered cleanly behind Lyra (zero right-edge peek in blacksmith framing)
    addProp(map, 'lean_to', tileToWorld(19.1, 6.6).x, tileToWorld(19.1, 6.6).z, { ry: -0.22, scale: 1.08, blocksMovement: false });
    addProp(map, 'bench_work', tileToWorld(19.1, 7.9).x, tileToWorld(19.1, 7.9).z, { ry: -0.20, scale: 1.0, radius: 0.60 });
    addProp(map, 'urn', tileToWorld(16.18, 5.45).x, tileToWorld(16.18, 5.45).z, { destructible: true, ry: 1.2, radius: 0.32, scale: 0.96 });
    addProp(map, 'urn', tileToWorld(16.52, 5.38).x, tileToWorld(16.52, 5.38).z, { destructible: true, ry: 3.4, radius: 0.26, scale: 0.66 });
    addProp(map, 'barrel', tileToWorld(17.95, 7.75).x, tileToWorld(17.95, 7.75).z, { destructible: true, ry: 0.6, radius: 0.36, scale: 0.92 });
    addProp(map, 'sack_pile', tileToWorld(18.25, 8.25).x, tileToWorld(18.25, 8.25).z, { ry: 0.85, scale: 0.84, radius: 0.40 });
    for (const wx of [16.2, 17.25, 18.3, 19.35, 20.4, 21.45]) {
      const wp = tileToWorld(wx, 4.65);
      addProp(map, 'stone_rubble_wall', wp.x, wp.z, { ry: 0.0, scale: 1.0, radius: 0.64 });
    }

    addProp(map, 'tripod_brazier', tileToWorld(16.1, 10.6).x, tileToWorld(16.1, 10.6).z, {
      radius: 0.32,
      light: { y: 1.9, color: [1.0, 0.54, 0.18], intensity: 2.8, radius: 11.0, flicker: 0.24 }
    });
    addProp(map, 'tripod_brazier', tileToWorld(21.4, 11.4).x, tileToWorld(21.4, 11.4).z, {
      radius: 0.32,
      light: { y: 1.9, color: [0.56, 0.94, 0.66], intensity: 2.4, radius: 10.0, flicker: 0.18 }
    });

    const lyraPos = tileToWorld(19.4, 9.8);
    map.npcs.push({
      id: 'npc_apothecary',
      name: 'Lyra',
      title: 'Apothecary',
      role: 'apothecary',
      x: lyraPos.x,
      z: lyraPos.z,
      ry: -0.58,
      color: [0.18, 0.44, 0.36],
      cloakColor: [0.14, 0.28, 0.24],
      greeting: 'My elixirs keep the ash from claiming your lungs.'
    });

    const aldricPos = tileToWorld(17.4, 11.2);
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

    // 9. LUSH SE/SOUTH MEADOW & PEACEFUL GRAZING COW
    const cowPos = tileToWorld(19.4, 25.0);
    addProp(map, 'grazing_cow', cowPos.x, cowPos.z, { ry: -0.92, scale: 1.06, radius: 0.82 });
    addProp(map, 'moss_boulder', tileToWorld(17.6, 23.6).x, tileToWorld(17.6, 23.6).z, { ry: 0.6, scale: 1.05, radius: 0.65 });
    addProp(map, 'moss_boulder', tileToWorld(21.0, 27.0).x, tileToWorld(21.0, 27.0).z, { ry: 2.2, scale: 0.92, radius: 0.58 });
    // Lush multi-ring wildflower & tall meadow grass halo around the grazing cow (3-4x density)
    for (let k = 0; k < 52; k++) {
      const a = (k / 52) * Math.PI * 2 + rng() * 0.28;
      const dist = 1.4 + rng() * 3.8;
      const gx = cowPos.x + Math.cos(a) * dist;
      const gz = cowPos.z + Math.sin(a) * dist;
      if (getTile(map, Math.floor(gx / TS), Math.floor(gz / TS)) !== T.GRASS) continue;
      const fType = k % 3 === 0 ? 'grass_clump_tall' : (k % 5 === 0 ? 'fern_bush' : 'grass_tuft_lush');
      addProp(map, fType, gx, gz, makeFoliageOpts(0.68, 0.64));
    }

    // SW Camp Supply Corner (tucked neatly inward so zero stray tan crate peeks at spawn camera left edge)
    addProp(map, 'crate', tileToWorld(10.2, 24.9).x, tileToWorld(10.2, 24.9).z, { destructible: true, radius: 0.42 });
    addProp(map, 'barrel', tileToWorld(8.6, 26.2).x, tileToWorld(8.6, 26.2).z, { destructible: true, radius: 0.38 });
    addProp(map, 'barrel', tileToWorld(9.4, 25.3).x, tileToWorld(9.4, 25.3).z, { destructible: true, radius: 0.38 });
    addProp(map, 'woodpile', tileToWorld(7.0, 24.4).x, tileToWorld(7.0, 24.4).z, { ry: 0.45, scale: 1.0, radius: 0.54 });
    addProp(map, 'sack_pile', tileToWorld(8.4, 24.6).x, tileToWorld(8.4, 24.6).z, { ry: 1.4, scale: 0.92, radius: 0.44 });

    // 10. CAMP PERIMETER: SHARPENED PALISADE STAKES (1.0 tile pitch), LIVING OAKS, DEAD TREES & WILDERNESS BOULDERS
    const palisadeSegments = [
      // Continuous NW & western defensive stockade (visible left of forge & upper-left meadow!)
      [4.0, 5.6, Math.PI * 0.5], [4.0, 6.6, Math.PI * 0.5],
      [4.0, 7.6, Math.PI * 0.5], [4.0, 8.6, Math.PI * 0.5], [4.0, 9.6, Math.PI * 0.5],
      [4.0, 10.6, Math.PI * 0.5], [4.0, 11.6, Math.PI * 0.5], [4.0, 12.6, Math.PI * 0.5],
      [4.0, 16.2, Math.PI * 0.5], [4.0, 17.2, Math.PI * 0.5], [4.0, 18.2, Math.PI * 0.5],
      [4.0, 19.2, Math.PI * 0.5], [4.0, 20.2, Math.PI * 0.5], [4.0, 21.2, Math.PI * 0.5],
      [4.2, 26.2, Math.PI * 0.45], [4.6, 27.2, Math.PI * 0.40], [5.1, 28.2, Math.PI * 0.35],
      [5.8, 29.4, Math.PI * 0.28], [6.6, 30.6, Math.PI * 0.22],
      // Continuous southern camp palisade stockade
      [8.0, 32.9, 0.02], [9.0, 32.95, 0.0], [10.0, 33.0, 0.0], [11.0, 33.0, -0.02], [12.0, 32.95, -0.02],
      [15.4, 32.95, 0.02], [16.4, 32.95, 0.0], [17.4, 32.9, -0.03], [18.4, 32.85, -0.04],
      // Northern clearing edge stakes
      [4.9, 4.0, 0.06], [13.2, 4.3, 0.02], [14.2, 4.3, 0.0], [22.8, 4.4, 0.06], [23.8, 4.5, 0.08]
    ];
    for (const [px, pz, pry] of palisadeSegments) {
      const pp = tileToWorld(px, pz);
      addProp(map, 'palisade_stakes', pp.x, pp.z, { ry: pry, scale: 1.02, radius: 0.62 });
    }

    // Towering living oak trees framing the dark wilderness clearing & east bank sanctuary
    const livingOaks = [
      [3.4, 4.0], [5.8, 3.4], [12.4, 3.4], [22.8, 3.4], [30.4, 4.0], [35.4, 4.8],
      [3.2, 9.2], [3.4, 14.4], [3.2, 20.4], [3.5, 23.8], [4.4, 31.8], [6.6, 33.8],
      [7.8, 34.6], [14.2, 34.6], [17.0, 34.4], [19.8, 34.2],
      [31.8, 9.6], [36.2, 12.4], [36.4, 26.6], [31.6, 29.8], [28.6, 33.6], [35.6, 33.4]
    ];
    for (const [tx, tz] of livingOaks) {
      const p = tileToWorld(tx, tz);
      addProp(map, 'oak_tree_living', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.96 + rng() * 0.42, radius: 0.72 });
    }

    // Occasional gnarled dead trees in the darker outer gloom & near the haunted Cathedral Gate
    const deadTrees = [
      [4.2, 29.6], [11.6, 34.2], [35.4, 16.4], [35.8, 23.6], [30.2, 13.8], [32.8, 32.2]
    ];
    for (const [tx, tz] of deadTrees) {
      const p = tileToWorld(tx, tz);
      addProp(map, 'tree_dead', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.92 + rng() * 0.40, radius: 0.56 });
    }

    // Mossy fieldstone boulders tucked across NW, W, S & east meadow clearings (with natural scrub halos!)
    const meadowBoulders = [
      // NW & West meadow expanse (breaks up upper-left emptiness!)
      [5.4, 14.6], [6.8, 15.8], [8.2, 17.4], [5.8, 19.6], [7.8, 20.8], [5.6, 22.6],
      [8.4, 14.2], [6.2, 13.4], [14.2, 6.2], [13.8, 7.6],
      // Southern & SW meadow expanse
      [9.6, 29.6], [12.4, 28.6], [15.4, 29.2], [17.2, 30.4], [20.4, 30.8], [13.8, 25.4], [16.6, 26.8],
      // Eastern & riverbank outer pockets
      [22.4, 14.2], [21.8, 16.6], [31.0, 16.6], [31.2, 24.4], [34.8, 27.6], [33.4, 12.2]
    ];
    for (const [rx, rz] of meadowBoulders) {
      const p = tileToWorld(rx, rz);
      addProp(map, 'moss_boulder', p.x, p.z, { ry: rng() * Math.PI * 2, scale: 0.65 + rng() * 0.62, radius: 0.54 });
    }

    // Fallen timber / weathered wilderness woodpiles & mossy rock outcrops across outer meadows (well clear of walkways!)
    const wildernessDebris = [
      ['woodpile', 5.6, 17.4, 0.65, 0.95],
      ['rock', 6.4, 17.9, 1.4, 0.85],
      ['woodpile', 7.4, 28.6, 1.15, 0.98],
      ['rock', 8.3, 29.2, 2.3, 0.82],
      ['woodpile', 13.4, 27.6, -0.45, 0.92],
      ['rock', 14.6, 28.1, 0.9, 0.78],
      ['woodpile', 21.4, 13.6, 0.52, 0.90],
      ['rock', 22.1, 14.8, 1.8, 0.76],
      ['woodpile', 32.0, 12.2, 0.75, 0.94],
      ['rock', 6.2, 26.8, 2.7, 0.84]
    ];
    for (const [dType, dx, dz, dry, dScale] of wildernessDebris) {
      const p = tileToWorld(dx, dz);
      addProp(map, dType, p.x, p.z, { ry: dry, scale: dScale, radius: 0.46, blocksMovement: false });
    }

    // 11. DENSE MULTI-SCALE ORGANIC FOLIAGE CARPET (Zero-Tiling Lush D2R Wilderness Meadow!)
    const foliageAnchors = [];
    for (const [tx, tz] of livingOaks) foliageAnchors.push(tileToWorld(tx, tz));
    for (const [tx, tz] of deadTrees) foliageAnchors.push(tileToWorld(tx, tz));
    for (const [rx, rz] of meadowBoulders) foliageAnchors.push(tileToWorld(rx, rz));
    for (const pr of map.props) {
      if (pr.type === 'stone_rubble_wall' || pr.type === 'palisade_stakes') {
        foliageAnchors.push({ x: pr.x, z: pr.z });
      }
    }

    // 520 dense organic scrub, clover & fern clusters hugging trees, stone walls, palisades, boulders & road seams
    for (let i = 0; i < 520 && foliageAnchors.length > 0; i++) {
      const a = foliageAnchors[Math.floor(rng() * foliageAnchors.length)];
      const gx = a.x + M.randRange(-3.1, 3.1);
      const gz = a.z + M.randRange(-3.1, 3.1);
      const t = getTile(map, Math.floor(gx / TS), Math.floor(gz / TS));
      if (t !== T.GRASS && t !== T.COBBLE) continue;
      if (t === T.COBBLE && rng() > 0.10) continue;
      const roll = rng();
      const fType = roll < 0.46 ? 'grass_tuft_lush' : roll < 0.76 ? 'grass_clump_tall' : 'fern_bush';
      addProp(map, fType, gx, gz, makeFoliageOpts(0.60, 0.88));
    }

    // Systematic per-tile lush 3D meadow grass & wild clover carpet across ALL GRASS tiles (3-4x density in NW lawn & SE/south cow meadow!)
    for (let tz = 2; tz <= h - 3; tz++) {
      for (let tx = 2; tx <= w - 3; tx++) {
        if (getTile(map, tx, tz) !== T.GRASS) continue;
        const inNwLawn = tx <= 14 && tz <= 16;
        const inWestMeadow = tx <= 14 && tz >= 12;
        const inSouthCowMeadow = tz >= 21 && tx <= 25;
        const inFocusMeadow = inNwLawn || inWestMeadow || inSouthCowMeadow;
        const p = tileToWorld(tx, tz);
        // 3-4x density across NW town lawn, west lawn & SE/south cow meadow; lush varied cover elsewhere
        const count = inFocusMeadow
          ? (3 + (rng() < 0.45 ? 1 : 0))
          : (1 + (rng() < 0.45 ? 1 : 0));
        for (let c = 0; c < count; c++) {
          const roll = rng();
          const fType = roll < 0.56 ? 'grass_tuft_lush' : roll < 0.84 ? 'grass_clump_tall' : 'fern_bush';
          addProp(map, fType, p.x + M.randRange(-0.92, 0.92), p.z + M.randRange(-0.92, 0.92), makeFoliageOpts(0.58, 0.86));
        }
      }
    }

    // Soft mud/moss ground decals dissolving road-to-grass transitions & breaking up meadow grass uniformity
    addDecal(map, 'dirt', tileToWorld(15.8, 18.0).x, tileToWorld(15.8, 18.0).z, 3.4, [0.20, 0.16, 0.10], 0.28, 0.4);
    addDecal(map, 'dirt', tileToWorld(9.6, 9.4).x, tileToWorld(9.6, 9.4).z, 3.2, [0.18, 0.13, 0.08], 0.34, 0.2);
    const mudBorders = [
      [13.4, 13.8, 2.8, [0.19, 0.14, 0.09], 0.40],
      [14.8, 14.6, 2.4, [0.17, 0.14, 0.09], 0.36],
      [11.4, 12.6, 2.4, [0.18, 0.14, 0.09], 0.35],
      [6.4, 12.0, 2.5, [0.16, 0.15, 0.09], 0.34],
      [12.4, 18.8, 2.6, [0.16, 0.15, 0.09], 0.34],
      [19.2, 12.6, 2.5, [0.16, 0.16, 0.09], 0.32],
      [16.2, 14.4, 2.5, [0.18, 0.15, 0.10], 0.30],
      [21.2, 9.2, 2.6, [0.18, 0.14, 0.09], 0.34],
      [22.6, 20.0, 2.6, [0.16, 0.14, 0.09], 0.36],
      [30.6, 20.0, 2.6, [0.16, 0.14, 0.09], 0.36],
      [19.4, 25.0, 2.4, [0.14, 0.16, 0.09], 0.26]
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
            addProp(map, 'tripod_brazier', bp.x, bp.z, { radius: 0.34, light: { color: [1.0, 0.52, 0.16], intensity: 3.1, radius: 13, flicker: 0.26 } });
          }
          addProp(map, 'rubble_pile', tileToWorld(r.x + 1.5, r.y + 2.4).x, tileToWorld(r.x + 1.5, r.y + 2.4).z, { ry: 0.7, scale: 0.95, blocksMovement: false });
          addProp(map, 'rubble_pile', tileToWorld(r.x + r.w - 2.4, r.y + r.h - 2.2).x, tileToWorld(r.x + r.w - 2.4, r.y + r.h - 2.2).z, { ry: 2.1, scale: 0.9, blocksMovement: false });
          addProp(map, 'bones_pile', tileToWorld(r.x + 3.2, r.y + r.h - 1.6).x, tileToWorld(r.x + 3.2, r.y + r.h - 1.6).z, { ry: 1.4, scale: 1.0, blocksMovement: false });
          addProp(map, 'fern_bush', tileToWorld(r.x + 1.15, r.y + 1.45).x, tileToWorld(r.x + 1.15, r.y + 1.45).z, { ry: 0.8, scale: 0.85, blocksMovement: false });
          addProp(map, 'fern_bush', tileToWorld(r.x + r.w - 1.35, r.y + r.h - 1.45).x, tileToWorld(r.x + r.w - 1.35, r.y + r.h - 1.45).z, { ry: 2.4, scale: 0.88, blocksMovement: false });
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
              if (rng() < 0.55) {
                addProp(map, 'fern_bush', rb1.x - 0.45, rb1.z - 0.35, { ry: rng() * 6, scale: 0.78, blocksMovement: false });
              }
            }
            // Two dense parallel bench rows on both sides of the crimson carpet runner
            const rowsN = [r.y + 2.05, r.y + 3.45];
            const rowsS = [r.y + r.h - 4.45, r.y + r.h - 3.05];
            for (const ryTile of rowsN) {
              const p1 = tileToWorld(px, ryTile);
              const brk = rng() < 0.34;
              addProp(map, brk ? 'pew_broken' : 'pew', p1.x, p1.z, { ry: brk ? M.randRange(-0.06, 0.06) : 0, scale: 0.98, radius: 0.50 });
            }
            for (const ryTile of rowsS) {
              const p2 = tileToWorld(px, ryTile);
              const brk = rng() < 0.34;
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
          for (let bi = 0; bi < naveBraziers.length; bi++) {
            const [bx, bz] = naveBraziers[bi];
            const bp = tileToWorld(bx, bz);
            addProp(map, bi % 2 === 0 ? 'tripod_brazier' : 'brazier', bp.x, bp.z, { radius: 0.36, light: { color: [1.0, 0.52, 0.16], intensity: 3.6, radius: 14.0, flicker: 0.26 } });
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
            addProp(map, 'tripod_brazier', p.x, p.z, { radius: 0.36, light: { color: lightColor, intensity: 3.6, radius: 14.5, flicker: 0.28 } });
            addProp(map, 'bones_pile', p.x + M.randRange(-0.9, 0.9), p.z + M.randRange(-0.9, 0.9), { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          }
          addProp(map, 'rubble_pile', tileToWorld(r.x + 2.2, r.y + 3.0).x, tileToWorld(r.x + 2.2, r.y + 3.0).z, { ry: 0.8, scale: 1.05, blocksMovement: false });
          addProp(map, 'rubble_pile', tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.6).x, tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.6).z, { ry: 2.4, scale: 1.05, blocksMovement: false });
          addProp(map, 'weapons_debris', tileToWorld(r.cx - 2.0, r.cy + 2.1).x, tileToWorld(r.cx - 2.0, r.cy + 2.1).z, { ry: 1.2, scale: 1.0, blocksMovement: false });
          addProp(map, 'fern_bush', tileToWorld(r.x + 1.2, r.y + 1.2).x, tileToWorld(r.x + 1.2, r.y + 1.2).z, { ry: 0.5, scale: 0.92, blocksMovement: false });
          addProp(map, 'fern_bush', tileToWorld(r.x + r.w - 1.3, r.y + r.h - 1.3).x, tileToWorld(r.x + r.w - 1.3, r.y + r.h - 1.3).z, { ry: 2.1, scale: 0.92, blocksMovement: false });
        } else if (r.type === 'normal' || r.type === 'end') {
          if (r.type === 'normal' && r.w >= 10 && r.h >= 10 && rng() < 0.45) {
            // Flooded sunken chapel basin with a walkable weathered stone bridge crossing!
            fillRect(map, r.cx - 1, r.y + 2, 2, r.h - 4, T.WATER);
            fillRect(map, r.cx - 1, r.cy - 1, 2, 3, T.BRIDGE);
            for (const bx of [r.cx - 1, r.cx]) {
              const pN = tileToWorld(bx, r.cy - 1.52);
              const pS = tileToWorld(bx, r.cy + 1.52);
              addProp(map, 'bridge_parapet', pN.x, pN.z, { ry: 0, scale: 1.0, radius: 0.28 });
              addProp(map, 'bridge_parapet', pS.x, pS.z, { ry: 0, scale: 1.0, radius: 0.28 });
            }
            addProp(map, 'moss_boulder', tileToWorld(r.cx - 2.1, r.y + 2.4).x, tileToWorld(r.cx - 2.1, r.y + 2.4).z, { ry: rng() * 6, scale: 0.85, blocksMovement: false });
            addProp(map, 'fern_bush', tileToWorld(r.cx + 1.6, r.y + r.h - 2.6).x, tileToWorld(r.cx + 1.6, r.y + r.h - 2.6).z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
          } else if (r.w >= 8 && r.h >= 8) {
            setTile(map, r.x + 2, r.y + 2, T.PILLAR);
            setTile(map, r.x + r.w - 3, r.y + r.h - 3, T.PILLAR);
            addProp(map, 'rubble_pile', tileToWorld(r.x + 2.4, r.y + 2.6).x, tileToWorld(r.x + 2.4, r.y + 2.6).z, { ry: rng() * 6, scale: 0.9, blocksMovement: false });
            addProp(map, 'bones_pile', tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.4).x, tileToWorld(r.x + r.w - 2.6, r.y + r.h - 2.4).z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          }
          const b1 = tileToWorld(r.x + 2, r.y + 1);
          const b2 = tileToWorld(r.x + r.w - 3, r.y + r.h - 2);
          addProp(map, 'tripod_brazier', b1.x, b1.z, { radius: 0.34, light: { color: lightColor, intensity: 2.9, radius: 12, flicker: 0.24 } });
          addProp(map, 'tripod_brazier', b2.x, b2.z, { radius: 0.34, light: { color: lightColor, intensity: 2.9, radius: 12, flicker: 0.24 } });
          if (r.w >= 7 && r.h >= 7) {
            const pPos = tileToWorld(r.x + 2.4, r.y + r.h - 2.4);
            addProp(map, rng() < 0.45 ? 'pew_broken' : 'pew', pPos.x, pPos.z, { ry: 0, scale: 0.9, radius: 0.50 });
            addProp(map, 'weapons_debris', tileToWorld(r.cx + M.randRange(-1.4, 1.4), r.cy + M.randRange(-1.4, 1.4)).x, tileToWorld(r.cx + M.randRange(-1.4, 1.4), r.cy + M.randRange(-1.4, 1.4)).z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
          }
          // Damp mossy fern corners
          addProp(map, 'fern_bush', tileToWorld(r.x + 1.15, r.y + 1.15).x, tileToWorld(r.x + 1.15, r.y + 1.15).z, { ry: rng() * 6, scale: 0.82, blocksMovement: false });
          addProp(map, 'fern_bush', tileToWorld(r.x + r.w - 1.25, r.y + 1.25).x, tileToWorld(r.x + r.w - 1.25, r.y + 1.25).z, { ry: rng() * 6, scale: 0.80, blocksMovement: false });
        }
      } else if (biomeId === 'catacombs') {
        if (r.type === 'hub' || (r.type === 'normal' && r.w >= 10 && r.h >= 10 && rng() < 0.60)) {
          // Murky toxic waterway trench spanned by a sturdy 3-tile stone BRIDGE with parapets, reeds & mossy boulders!
          fillRect(map, r.cx - 1, r.y + 1, 2, r.h - 2, T.WATER);
          fillRect(map, r.cx - 1, r.cy - 1, 2, 3, T.BRIDGE);
          // Ensure perimeter ring stays connected on north & south edges
          fillRect(map, r.cx - 1, r.y, 2, 1, T.FLOOR);
          fillRect(map, r.cx - 1, r.y + r.h - 1, 2, 1, T.FLOOR);
          for (const bx of [r.cx - 1, r.cx]) {
            const pN = tileToWorld(bx, r.cy - 1.52);
            const pS = tileToWorld(bx, r.cy + 1.52);
            addProp(map, 'bridge_parapet', pN.x, pN.z, { ry: 0, scale: 1.0, radius: 0.28 });
            addProp(map, 'bridge_parapet', pS.x, pS.z, { ry: 0, scale: 1.0, radius: 0.28 });
          }
          const wp1 = tileToWorld(r.cx - 0.5, r.y + 2.0);
          const wp2 = tileToWorld(r.cx - 0.5, r.y + r.h - 3.0);
          map.lights.push({ x: wp1.x, y: 1.0, z: wp1.z, color: [0.18, 0.96, 0.56], intensity: 2.5, radius: 10.0, flicker: 0.16, phase: rng() * 6 });
          map.lights.push({ x: wp2.x, y: 1.0, z: wp2.z, color: [0.18, 0.96, 0.56], intensity: 2.5, radius: 10.0, flicker: 0.16, phase: rng() * 6 });
          // Reeds & mossy boulders hugging the canal banks
          for (const rz of [r.y + 1.8, r.y + 3.0, r.y + r.h - 2.8, r.y + r.h - 1.8]) {
            const rl = tileToWorld(r.cx - 1.65, rz);
            const rr = tileToWorld(r.cx + 1.65, rz);
            addProp(map, 'reed_clump', rl.x, rl.z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
            addProp(map, 'reed_clump', rr.x, rr.z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
          }
          addProp(map, 'moss_boulder', tileToWorld(r.cx - 2.3, r.y + 2.2).x, tileToWorld(r.cx - 2.3, r.y + 2.2).z, { ry: rng() * 6, scale: 0.88, blocksMovement: false });
          addProp(map, 'moss_boulder', tileToWorld(r.cx + 2.2, r.y + r.h - 2.4).x, tileToWorld(r.cx + 2.2, r.y + r.h - 2.4).z, { ry: rng() * 6, scale: 0.92, blocksMovement: false });
        } else if (r.type === 'normal' && r.w >= 8 && r.h >= 8 && rng() < 0.65) {
          // Recessed glowing emerald toxic pools along sides (keeping center wide & walkable!)
          fillRect(map, r.x + 1, r.y + 1, 2, 2, T.WATER);
          fillRect(map, r.x + r.w - 3, r.y + r.h - 3, 2, 2, T.WATER);
          const wp = tileToWorld(r.x + 1.5, r.y + 1.5);
          map.lights.push({ x: wp.x, y: 1.0, z: wp.z, color: [0.18, 0.96, 0.56], intensity: 2.4, radius: 9.5, flicker: 0.16, phase: rng() * 6 });
          addProp(map, 'reed_clump', tileToWorld(r.x + 2.9, r.y + 1.6).x, tileToWorld(r.x + 2.9, r.y + 1.6).z, { ry: rng() * 6, scale: 0.9, blocksMovement: false });
          addProp(map, 'moss_boulder', tileToWorld(r.x + r.w - 3.3, r.y + r.h - 2.1).x, tileToWorld(r.x + r.w - 3.3, r.y + r.h - 2.1).z, { ry: rng() * 6, scale: 0.85, blocksMovement: false });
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
            addProp(map, 'tripod_brazier', p.x + (bx < r.cx ? 1.4 : -1.4), p.z, {
              radius: 0.36, light: { color: [0.22, 0.98, 0.60], intensity: 3.4, radius: 14, flicker: 0.25 }
            });
            addProp(map, 'reed_clump', p.x + (bx < r.cx ? -1.4 : 1.4), p.z + (bz < r.cy ? -0.9 : 0.9), { ry: rng() * 6, scale: 1.0, blocksMovement: false });
            addProp(map, 'bones_pile', p.x + M.randRange(-0.8, 0.8), p.z + M.randRange(-0.8, 0.8), { ry: rng() * 6, scale: 0.98, blocksMovement: false });
          }
        } else if (r.type !== 'start' && rng() < 0.78) {
          const sp = tileToWorld(r.x + 2, r.y + r.h - 2);
          if (getTile(map, r.x + 2, r.y + r.h - 2) === T.FLOOR) {
            addProp(map, 'sarcophagus', sp.x, sp.z, { ry: rng() < 0.5 ? 0 : Math.PI * 0.5, scale: 1.0, radius: 0.7 });
          }
          addProp(map, 'bones_pile', tileToWorld(r.x + 1.8, r.y + 2.2).x, tileToWorld(r.x + 1.8, r.y + 2.2).z, { ry: rng() * 6, scale: 0.95, blocksMovement: false });
          if (pillarType && rng() < 0.6) {
            const pp = tileToWorld(r.x + r.w - 2, r.y + 2);
            if (getTile(map, r.x + r.w - 2, r.y + 2) === T.FLOOR) {
              addProp(map, pillarType, pp.x, pp.z, { scale: 1.0, radius: 0.5 });
            }
          }
        }
        if (r.type !== 'boss') {
          const bx = r.cx + (rng() < 0.5 ? -2 : 2);
          const bp = tileToWorld(bx, r.y + 1);
          if (getTile(map, bx, r.y + 1) === T.FLOOR) {
            addProp(map, 'tripod_brazier', bp.x, bp.z, { radius: 0.36, light: { color: lightColor, intensity: 2.6, radius: 11.5, flicker: 0.22 } });
          }
        }
      } else if (biomeId === 'molten') {
        if (r.type === 'start') {
          // Dramatic volcanic vestibule framing the descent
          const sp = tileToWorld(r.x + 1.5, r.y + 1.5);
          addProp(map, 'pillar_demon', sp.x, sp.z, { scale: 1.15, radius: 0.55 });
          addProp(map, 'pillar_demon', tileToWorld(r.x + r.w - 2.5, r.y + 1.5).x, tileToWorld(r.x + r.w - 2.5, r.y + 1.5).z, { scale: 1.15, radius: 0.55 });
          addProp(map, 'tripod_brazier', tileToWorld(r.x + 2, r.y + r.h - 2).x, tileToWorld(r.x + 2, r.y + r.h - 2).z, { radius: 0.34, light: { color: [1.0, 0.42, 0.08], intensity: 3.4, radius: 13.5, flicker: 0.28 } });
          addProp(map, 'rubble_pile', tileToWorld(r.x + 1.8, r.y + r.h - 1.6).x, tileToWorld(r.x + 1.8, r.y + r.h - 1.6).z, { ry: 0.9, scale: 1.05, blocksMovement: false });
          addProp(map, 'bones_pile', tileToWorld(r.x + r.w - 2.2, r.y + r.h - 1.9).x, tileToWorld(r.x + r.w - 2.2, r.y + r.h - 1.9).z, { ry: 2.1, scale: 1.0, blocksMovement: false });
          addDecal(map, 'scorch', tileToWorld(r.cx, r.cy).x, tileToWorld(r.cx, r.cy).z, 2.2, [0.12, 0.04, 0.02], 0.55, 0.4);
        } else if (r.type === 'hub') {
          // Volcanic caldera bisected by a glowing LAVA river crossed by an obsidian BRIDGE with parapets & fiery braziers!
          fillRect(map, r.cx - 1, r.y + 1, 2, r.h - 2, T.LAVA);
          fillRect(map, r.cx - 1, r.cy - 1, 2, 3, T.BRIDGE);
          fillRect(map, r.cx - 1, r.y, 2, 1, T.FLOOR);
          fillRect(map, r.cx - 1, r.y + r.h - 1, 2, 1, T.FLOOR);
          for (const bx of [r.cx - 1, r.cx]) {
            const pN = tileToWorld(bx, r.cy - 1.52);
            const pS = tileToWorld(bx, r.cy + 1.52);
            addProp(map, 'bridge_parapet', pN.x, pN.z, { ry: 0, scale: 1.0, radius: 0.28 });
            addProp(map, 'bridge_parapet', pS.x, pS.z, { ry: 0, scale: 1.0, radius: 0.28 });
          }
          for (const [bx, bz] of [[r.cx - 2.3, r.cy - 1.6], [r.cx + 1.3, r.cy + 1.6]]) {
            const bp = tileToWorld(bx, bz);
            addProp(map, 'tripod_brazier', bp.x, bp.z, { radius: 0.34, light: { color: [1.0, 0.40, 0.08], intensity: 3.6, radius: 14.0, flicker: 0.30 } });
          }
          addProp(map, 'pillar_demon', tileToWorld(r.x + 2, r.y + 2).x, tileToWorld(r.x + 2, r.y + 2).z, { scale: 1.15, radius: 0.55 });
          addProp(map, 'pillar_demon', tileToWorld(r.x + r.w - 3, r.y + r.h - 3).x, tileToWorld(r.x + r.w - 3, r.y + r.h - 3).z, { scale: 1.15, radius: 0.55 });
          const lp = tileToWorld(r.cx - 0.5, r.y + 2.0);
          map.lights.push({ x: lp.x, y: 1.1, z: lp.z, color: [1.0, 0.38, 0.06], intensity: 3.5, radius: 13.5, flicker: 0.28, phase: rng() * 6 });
        } else if (r.type === 'normal' && r.w >= 9 && r.h >= 9 && rng() < 0.72) {
          // Dramatic glowing magma pits framing wide basalt walkway bridges
          fillRect(map, r.x + 1, r.y + 1, 2, 2, T.LAVA);
          fillRect(map, r.x + r.w - 3, r.y + 1, 2, 2, T.LAVA);
          fillRect(map, r.x + 1, r.y + r.h - 3, 2, 2, T.LAVA);
          fillRect(map, r.x + r.w - 3, r.y + r.h - 3, 2, 2, T.LAVA);
          const lp = tileToWorld(r.x + 1.5, r.y + 1.5);
          map.lights.push({ x: lp.x, y: 1.1, z: lp.z, color: [1.0, 0.38, 0.06], intensity: 3.4, radius: 13, flicker: 0.28, phase: rng() * 6 });
        }
        if (r.type === 'boss') {
          // Epic Lava-Ringed Throne of Ash Arena with 4 wide obsidian BRIDGE spans!
          fillRect(map, r.x + 1, r.y + 1, r.w - 2, r.h - 2, T.LAVA);
          // Central octagonal stone arena platform
          fillRect(map, r.x + 3, r.y + 3, r.w - 6, r.h - 6, T.FLOOR);
          // Wide cardinal obsidian bridges crossing the magma moat
          fillRect(map, r.x, r.cy - 1, 3, 3, T.BRIDGE);
          fillRect(map, r.x + r.w - 3, r.cy - 1, 3, 3, T.BRIDGE);
          fillRect(map, r.cx - 1, r.y, 3, 3, T.BRIDGE);
          fillRect(map, r.cx - 1, r.y + r.h - 3, 3, 3, T.BRIDGE);
          // Seamless parapets flanking the west & east lava bridge spans (1.0 tile pitch)
          for (const bx of [r.x + 1, r.x + 2, r.x + r.w - 3, r.x + r.w - 2]) {
            addProp(map, 'bridge_parapet', tileToWorld(bx, r.cy - 1.52).x, tileToWorld(bx, r.cy - 1.52).z, { ry: 0, scale: 1.0, radius: 0.28 });
            addProp(map, 'bridge_parapet', tileToWorld(bx, r.cy + 1.52).x, tileToWorld(bx, r.cy + 1.52).z, { ry: 0, scale: 1.0, radius: 0.28 });
          }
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
            addProp(map, 'tripod_brazier', bp.x, bp.z, { radius: 0.34, light: { color: [1.0, 0.44, 0.08], intensity: 3.4, radius: 13.5, flicker: 0.28 } });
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
        } else if (r.type !== 'start' && r.type !== 'hub') {
          const bp = tileToWorld(r.cx, r.y + 1);
          addProp(map, 'tripod_brazier', bp.x, bp.z, { radius: 0.36, light: { color: [1.0, 0.44, 0.10], intensity: 3.2, radius: 13, flicker: 0.28 } });
          if (pillarType && r.w >= 8 && rng() < 0.7) {
            const pp = tileToWorld(r.x + 2, r.y + r.h - 2);
            if (getTile(map, r.x + 2, r.y + r.h - 2) === T.FLOOR) {
              addProp(map, pillarType, pp.x, pp.z, { scale: 1.05, radius: 0.55 });
            }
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

    // 7b. Molten Sanctum: break up ALL rectangular LAVA pit borders with jagged rim slag clusters & scorched ash decals!
    if (biomeId === 'molten') {
      let rimCount = 0;
      const cardinalDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let tz = 2; tz < height - 2; tz++) {
        for (let tx = 2; tx < width - 2; tx++) {
          const cur = getTile(map, tx, tz);
          if (cur !== T.FLOOR && cur !== T.COBBLE) continue;
          // Compute exact seam vector toward adjacent LAVA tiles to break up straight rectangular edges!
          let vx = 0, vz = 0, lavaNeighbors = 0;
          for (const [dx, dz] of cardinalDirs) {
            if (getTile(map, tx + dx, tz + dz) === T.LAVA) {
              vx += dx;
              vz += dz;
              lavaNeighbors++;
            }
          }
          if (lavaNeighbors === 0) continue;
          const vLen = Math.hypot(vx, vz) || 1;
          vx /= vLen;
          vz /= vLen;
          const px = -vz, pz = vx; // tangent along the lava curb
          const p = tileToWorld(tx, tz);

          // Place 1-2 jagged slag/rock/rubble props right ON the lava rim seam (blocksMovement: false -> zero combat shrinkage!)
          const clusterCount = lavaNeighbors >= 2 || rng() < 0.58 ? 2 : 1;
          for (let k = 0; k < clusterCount; k++) {
            const seamPush = 0.72 + rng() * 0.34;
            const tangOff = M.randRange(-0.72, 0.72);
            const sx = p.x + vx * seamPush + px * tangOff;
            const sz = p.z + vz * seamPush + pz * tangOff;
            const roll = rng();
            const mType = roll < 0.34 ? 'rock' : roll < 0.64 ? 'moss_boulder' : roll < 0.88 ? 'rubble_pile' : 'bones_pile';
            addProp(map, mType, sx, sz, {
              ry: rng() * Math.PI * 2,
              scale: 0.58 + rng() * 0.68,
              blocksMovement: false
            });
            rimCount++;
          }
          // Scorched ash & melted basalt edge decals softening the rectangular pit rim
          if (rng() < 0.62) {
            addDecal(map, 'scorch', p.x + vx * 0.55, p.z + vz * 0.55, 1.45 + rng() * 0.85, [0.09, 0.03, 0.02], 0.58, rng() * Math.PI * 2);
          }
        }
      }
      // Extra dramatic collapsed volcanic slag clusters along Azrael's Boss Arena & Hub magma moats
      if (map.rooms) {
        for (const r of map.rooms) {
          if (r.type !== 'boss' && r.type !== 'hub') continue;
          const bossCorners = r.type === 'boss' ? [
            [r.x + 2.8, r.y + 2.8], [r.x + r.w - 3.8, r.y + 2.8],
            [r.x + 2.8, r.y + r.h - 3.8], [r.x + r.w - 3.8, r.y + r.h - 3.8],
            [r.x + 2.8, r.cy - 1.8], [r.x + 2.8, r.cy + 1.8],
            [r.x + r.w - 3.8, r.cy - 1.8], [r.x + r.w - 3.8, r.cy + 1.8]
          ] : [
            [r.cx - 1.6, r.cy - 1.8], [r.cx + 0.6, r.cy - 1.8],
            [r.cx - 1.6, r.cy + 1.8], [r.cx + 0.6, r.cy + 1.8]
          ];
          for (const [cx, cz] of bossCorners) {
            const cp = tileToWorld(cx, cz);
            addProp(map, rng() < 0.5 ? 'rock' : 'moss_boulder', cp.x + M.randRange(-0.4, 0.4), cp.z + M.randRange(-0.4, 0.4), {
              ry: rng() * Math.PI * 2, scale: 0.78 + rng() * 0.55, blocksMovement: false
            });
            addProp(map, 'rubble_pile', cp.x + M.randRange(-0.55, 0.55), cp.z + M.randRange(-0.55, 0.55), {
              ry: rng() * Math.PI * 2, scale: 0.85 + rng() * 0.42, blocksMovement: false
            });
            addDecal(map, 'scorch', cp.x, cp.z, 2.1, [0.08, 0.025, 0.015], 0.64, rng() * Math.PI * 2);
          }
        }
      }
      if (rimCount < 40 && map.rooms) {
        for (const r of map.rooms) {
          if (r.type !== 'boss' && r.type !== 'hub') continue;
          for (let k = 0; k < 16; k++) {
            const p = tileToWorld(r.x + 2.8 + rng() * (r.w - 5.6), r.y + 2.8 + rng() * (r.h - 5.6));
            const tt = getTile(map, Math.floor(p.x / TS), Math.floor(p.z / TS));
            if (tt === T.LAVA || tt === T.BRIDGE) continue;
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
           t === T.STAIRS_DOWN || t === T.STAIRS_UP || t === T.WAYPOINT ||
           t === T.BRIDGE;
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
