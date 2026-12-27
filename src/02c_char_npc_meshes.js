// ============================================================================
// SANCTUM OF ASH — Pass 2C: High-Poly Sculpted NPC Bodies, Heads, Blacksmith
// Anvil & D2R-Inspired Hero Detail Overlays
// Registered via SOA.Meshes.register() (or SOA._extraMeshRecipes fallback).
// Pivot contracts match src/02_meshes.js & src/03_renderer.js:
//   - Torso meshes: spine/waist pivot (0, 0, 0), +Y up, faces +Z.
//     NPC neck base y = 0.49, Warrior/Archer y = 0.505, Mage y = 0.465.
//     Shoulder sockets approx x = +/-0.20, y = 0.42.
//   - Head meshes: neck base pivot (0, 0, 0), skull y = 0.045..0.270, faces +Z.
//     Deep natural orbital eye sockets (ZERO dot-eye spheres).
//   - World props (npc_anvil_detailed): grounded strictly at y = 0.0, XZ centered.
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const PI = Math.PI;
  const TAU = PI * 2;
  const HALF_PI = PI * 0.5;

  function registerMesh(name, fn) {
    if (SOA.Meshes && typeof SOA.Meshes.register === 'function') {
      SOA.Meshes.register(name, fn);
    } else {
      SOA._extraMeshRecipes = SOA._extraMeshRecipes || Object.create(null);
      SOA._extraMeshRecipes[name] = fn;
    }
  }

  function builder() {
    const GB = SOA.Meshes && SOA.Meshes.GeomBuilder;
    if (!GB) throw new Error('02c_char_npc_meshes.js requires SOA.Meshes.GeomBuilder (load 02_meshes.js first)');
    return new GB();
  }

  // Signed angular distance from +Z (angle PI/2 in addLoft convention)
  function angOffFront(a) {
    let d = a - HALF_PI;
    while (d > PI) d -= TAU;
    while (d < -PI) d += TAU;
    return d;
  }

  function frontFactor(a) {
    return Math.max(0, Math.sin(a));
  }

  function settleGround(g, startVert, targetY) {
    let minY = Infinity;
    for (let i = startVert * 3 + 1; i < g.pos.length; i += 3) {
      if (g.pos[i] < minY) minY = g.pos[i];
    }
    if (!isFinite(minY)) return;
    const dy = (targetY || 0) - minY;
    for (let i = startVert * 3 + 1; i < g.pos.length; i += 3) g.pos[i] += dy;
  }

  function recenterXZ(g, startVert) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = startVert * 3; i < g.pos.length; i += 3) {
      const x = g.pos[i], z = g.pos[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (!isFinite(minX)) return;
    const dx = -(minX + maxX) * 0.5;
    const dz = -(minZ + maxZ) * 0.5;
    for (let i = startVert * 3; i < g.pos.length; i += 3) {
      g.pos[i] += dx;
      g.pos[i + 2] += dz;
    }
  }

  // Helper: orient a cylinder along Y then place & rotate
  function addOrientedCyl(g, tx, ty, tz, rBot, rTop, h, segs, rx, ry, rz, capped, flute, fAmp) {
    const s = g.vertCount();
    g.addCylinder(0, 0, 0, rBot, rTop, h, segs, capped !== false, flute, fAmp, 1);
    g.transformSince(s, tx, ty, tz, rx || 0, ry || 0, rz || 0, 1, 1, 1);
  }

  // Helper: place torus oriented around Y axis (flat ring in XZ plane)
  function addHorizTorus(g, cx, cy, cz, majR, minR, majS, minS, sx, sz) {
    const s = g.vertCount();
    g.addTorus(0, 0, 0, majR, minR, majS, minS);
    g.transformSince(s, cx, cy, cz, HALF_PI, 0, 0, sx || 1, sz || 1, 1);
  }

  // Helper: riveted boss / stud dot
  function addRivet(g, x, y, z, r) {
    g.addSphere(x, y, z, r, r, r, 6, 4);
  }

  // Helper: curved sculpted buckle frame
  function addBuckle(g, cx, cy, cz, w, h, d, rx, ry, rz) {
    const s = g.vertCount();
    const hw = w * 0.5, hh = h * 0.5, bar = Math.min(w, h) * 0.22;
    g.addBoxBevel(0, hh - bar * 0.5, 0, w, bar, d, d * 0.22, 1);
    g.addBoxBevel(0, -hh + bar * 0.5, 0, w, bar, d, d * 0.22, 1);
    g.addBoxBevel(-hw + bar * 0.5, 0, 0, bar, h, d, d * 0.22, 1);
    g.addBoxBevel(hw - bar * 0.5, 0, 0, bar, h, d, d * 0.22, 1);
    // Prong tongue
    g.addBoxBevel(0, 0, d * 0.28, bar * 0.55, h * 0.72, d * 0.5, d * 0.12, 1);
    g.transformSince(s, cx, cy, cz, rx || 0, ry || 0, rz || 0, 1, 1, 1);
  }

  // Helper: forged-iron blacksmith tongs (paired crossing jaws + riveted pivot + long reins)
  function addTongs(g, scale, tx, ty, tz, rx, ry, rz) {
    const s = g.vertCount();
    for (const side of [-1, 1]) {
      // Long handle rein tapering slightly
      g.addTube([
        [side * 0.018, 0.00, 0.0, 0.007],
        [side * 0.022, -0.10, 0.003 * side, 0.0065],
        [side * 0.019, -0.22, 0.002 * side, 0.006],
        [side * 0.012, -0.29, 0.0, 0.008]
      ], 6, true, true);
      // Crossing jaw curving inward to grip
      g.addTube([
        [side * 0.014, 0.00, 0.0, 0.0085],
        [-side * 0.014, 0.045, side * 0.004, 0.008],
        [-side * 0.020, 0.088, side * 0.004, 0.0075],
        [-side * 0.006, 0.118, 0.0, 0.006]
      ], 6, true, true);
    }
    // Pivot boss & rivet pin
    addOrientedCyl(g, 0, 0.008, 0, 0.019, 0.019, 0.020, 8, HALF_PI, 0, 0);
    g.addSphere(0, 0.008, 0.011, 0.007, 0.007, 0.005, 6, 4);
    g.addSphere(0, 0.008, -0.011, 0.007, 0.007, 0.005, 6, 4);
    g.transformSince(s, tx, ty, tz, rx || 0, ry || 0, rz || 0, scale, scale, scale);
  }

  // Helper: tiny corked apothecary glass vial
  function addPotionVial(g, cx, cy, cz, scale, rx, ry, rz) {
    const s = g.vertCount();
    g.addLathe([
      [0.001, -0.056],
      [0.016, -0.052],
      [0.023, -0.036],
      [0.023, -0.012],
      [0.014, 0.006],
      [0.010, 0.016],
      [0.010, 0.032],
      [0.014, 0.036],
      [0.011, 0.039],
      [0.008, 0.036]
    ], 10, 1);
    // Cork stopper
    g.addCylinder(0, 0.045, 0, 0.0085, 0.0105, 0.018, 8, true);
    // Neck twine wrap
    g.addTorus(0, 0.024, 0, 0.011, 0.0022, 8, 4);
    g.transformSince(s, cx, cy, cz, rx || 0, ry || 0, rz || 0, scale, scale, scale);
  }

  // Helper: sculpted braided hair lock (alternating interlocking segments)
  function addBraid(g, pts, baseR, segCount) {
    const n = pts.length - 1;
    const sample = (t) => {
      const f = Math.max(0, Math.min(n - 1e-4, t * n));
      const i = Math.floor(f);
      const u = f - i;
      const a = pts[i], b = pts[i + 1];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    };
    // Core tapered rope for continuity
    const core = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      core.push([pts[i][0], pts[i][1], pts[i][2], baseR * (0.95 - t * 0.42)]);
    }
    g.addTube(core, 6, true, true);
    // Alternating chevron plait bumps
    for (let k = 0; k < segCount; k++) {
      const t = (k + 0.5) / segCount;
      const p = sample(t);
      const side = (k % 2 === 0 ? -1 : 1);
      const r = baseR * (0.88 - t * 0.36);
      const s = g.vertCount();
      g.addSphere(0, 0, 0, r * 0.92, r * 1.15, r * 0.72, 7, 5);
      g.transformSince(s, p[0] + side * r * 0.42, p[1], p[2] + r * 0.14, 0.18, side * 0.25, side * -0.46, 1, 1, 1);
    }
    // Bound cord clasp near tip + feathered tassel
    const tip = sample(0.86);
    const tipR = baseR * 0.56;
    addHorizTorus(g, tip[0], tip[1], tip[2], tipR * 1.05, tipR * 0.28, 10, 4, 1, 1);
    const end = pts[n];
    g.addSphere(end[0], end[1] - tipR * 0.7, end[2], tipR * 0.72, tipR * 1.4, tipR * 0.65, 7, 5);
  }

  // Helper: faceted gemstone in bezel setting
  function addBezelGem(g, cx, cy, cz, rx, ry, rz, sides) {
    const s = g.vertCount();
    // Outer raised gold bezel ring
    g.addTorus(0, 0, 0, Math.max(rx, ry) * 1.06, Math.min(rx, ry) * 0.24, sides || 14, 5);
    g.addCylinder(0, 0, -rz * 0.4, rx * 1.08, rx * 0.96, rz * 0.9, sides || 14, true);
    // Faceted gemstone crown
    const startIdx = g.idx.length;
    const gemStart = g.vertCount();
    g.addLathe([
      [0.001, -rz * 0.2],
      [rx * 0.95, 0.0],
      [rx * 0.66, rz * 0.75],
      [0.001, rz * 1.0]
    ], sides || 8, 1);
    g.transformSince(gemStart, 0, 0, 0, HALF_PI, 0, 0, 1, ry / rx, 1);
    g.flattenSince(startIdx, 0.9);
    g.transformSince(s, cx, cy, cz, 0, 0, 0, 1, 1, 1);
  }

  // Helper: curved predatory fang / horn claw
  function addCurvedFang(g, pts, segs) {
    g.addTube(pts, segs || 6, true, true);
  }

  // ==========================================================================
  // 1. npc_garrick_torso — Burly Blacksmith Torso, Leather Apron & Forge Belt
  // Spine pivot (0,0,0), neck base y = 0.49, shoulders x = +/-0.20 y = 0.42
  // ==========================================================================
  registerMesh('npc_garrick_torso', () => {
    const g = builder();

    // Broad muscular soot-stained tunic (barrel chest + heavy trapezius bulk)
    g.addLoft([
      { y: -0.04, rx: 0.192, rz: 0.146 },
      { y: 0.05,  rx: 0.196, rz: 0.148, mod: (a) => 1 + frontFactor(a) * 0.07 }, // sturdy slight forge-belly
      { y: 0.16,  rx: 0.214, rz: 0.156, mod: (a) => 1 + Math.cos(a * 8) * 0.015 },
      { y: 0.28,  rx: 0.242, rz: 0.166, mod: (a) => 1 + Math.pow(frontFactor(a), 2) * 0.07 }, // heavy barrel chest
      { y: 0.39,  rx: 0.256, rz: 0.158, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.06 }, // broad blacksmith shoulders
      { y: 0.455, rx: 0.212, rz: 0.132, mod: (a) => 1 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.08 }, // muscular traps
      { y: 0.495, rx: 0.112, rz: 0.100 } // neck base
    ], 26, 1, { capBot: true, capTop: true });

    // Rolled thick linen collar rim & laced front placket
    const colStart = g.vertCount();
    g.addTorus(0, 0, 0, 0.108, 0.022, 22, 6);
    g.transformSince(colStart, 0, 0.486, 0.004, HALF_PI, 0, 0, 1, 0.90, 1);
    for (let i = 0; i < 4; i++) {
      g.addBoxBevel(0, 0.375 + i * 0.028, 0.158 - i * 0.009, 0.044, 0.012, 0.016, 0.003, 1);
    }

    // Short rolled sleeve cuffs hugging shoulder sockets (x = +/-0.21, y = 0.41)
    for (const s of [-1, 1]) {
      const sl = g.vertCount();
      g.addTorus(0, 0, 0, 0.092, 0.020, 16, 6);
      g.transformSince(sl, s * 0.215, 0.388, 0.0, 0, HALF_PI, s * 0.28, 1, 1, 1.08);
    }

    // Heavy stitched riveted leather blacksmith apron bib (chest y = 0.42..0.0)
    g.addCurvedShell(10, 12, (u, v) => {
      const s = (u - 0.5) * 2;
      const w = 0.152 + v * 0.056; // flares from bib top down toward waist
      const x = s * w;
      const y = 0.418 - v * 0.425;
      const chestBulge = Math.sin(v * PI) * 0.024 + (1 - v) * 0.012;
      const z = 0.168 + Math.cos(s * 1.15) * 0.024 + chestBulge - v * 0.014;
      return [x, y, z];
    }, 0.018, 1, true);

    // Rolled leather stitched trim border across apron bib top + corner brass rivets
    g.addTube([
      [-0.156, 0.418, 0.166, 0.011],
      [-0.080, 0.422, 0.194, 0.012],
      [0.0,    0.424, 0.202, 0.012],
      [0.080,  0.422, 0.194, 0.012],
      [0.156,  0.418, 0.166, 0.011]
    ], 6, true, true);
    for (let i = -3; i <= 3; i++) {
      const s = i / 3;
      addRivet(g, s * 0.145, 0.402, 0.180 + Math.cos(s * 1.15) * 0.020, 0.0085);
    }
    // Lower apron pocket panel stitched across front chest/gut
    g.addCurvedShell(4, 6, (u, v) => {
      const s = (u - 0.5) * 2;
      return [s * 0.095, 0.165 - v * 0.105, 0.196 + Math.cos(s * 1.0) * 0.014];
    }, 0.010, 1, true);
    for (const s of [-1, 1]) addRivet(g, s * 0.086, 0.155, 0.208, 0.007);

    // Heavy lower leather apron skirt draping over thighs (y = 0.0..-0.44)
    g.addCurvedShell(12, 14, (u, v) => {
      const s = (u - 0.5) * 2;
      const w = 0.215 + v * 0.048;
      const fold = Math.sin(u * PI * 5.0) * 0.014 * v;
      const x = s * w;
      const y = 0.008 - v * 0.448;
      const z = 0.148 + Math.cos(s * 1.35) * 0.036 + v * 0.022 + fold;
      return [x, y, z];
    }, 0.016, 1, true);
    // Split side apron wraps around hips to protect thighs
    for (const s of [-1, 1]) {
      g.addCurvedShell(8, 6, (u, v) => {
        const ang = (s > 0 ? 0.35 : -0.35) + s * u * 1.05;
        const r = 0.214 + v * 0.030;
        const y = 0.006 - v * 0.35;
        return [Math.sin(ang) * r, y, Math.cos(ang) * (r * 0.78)];
      }, 0.014, 1, s < 0);
    }

    // Thick shoulder harness straps crossing chest bib over shoulders & X-ing on back
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.140, 0.414, 0.174, 0.018],
        [s * 0.146, 0.466, 0.104, 0.019],
        [s * 0.144, 0.478, 0.006, 0.019],
        [s * 0.120, 0.432, -0.108, 0.018],
        [-s * 0.010, 0.258, -0.168, 0.017],
        [-s * 0.132, 0.088, -0.156, 0.017],
        [-s * 0.184, 0.004, -0.108, 0.017]
      ], 6, true, true);
      // Front brass harness buckles securing bib
      addBuckle(g, s * 0.142, 0.414, 0.186, 0.044, 0.048, 0.018, -0.25, s * 0.35, 0);
    }
    // Rear X-harness brass ring keeper
    g.addCylinder(0, 0.258, -0.176, 0.032, 0.032, 0.018, 12, true);
    const rr = g.vertCount();
    g.addTorus(0, 0, 0, 0.034, 0.007, 14, 5);
    g.transformSince(rr, 0, 0.258, -0.178, 0, 0, 0, 1, 1, 1);

    // Heavy forge tool belt at y = 0.0 + oversized forged-iron center buckle
    g.addCylinder(0, 0.004, 0.0, 0.214, 0.210, 0.078, 26, false);
    const bTop = g.vertCount();
    g.addTorus(0, 0.0, 0.0, 0.214, 0.010, 24, 5);
    g.transformSince(bTop, 0, 0.040, 0, HALF_PI, 0, 0, 1, 0.78, 1);
    const bBot = g.vertCount();
    g.addTorus(0, 0, 0, 0.216, 0.010, 24, 5);
    g.transformSince(bBot, 0, -0.032, 0, HALF_PI, 0, 0, 1, 0.78, 1);
    // Belt studs around circumference
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      if (Math.sin(a) > 0.85) continue;
      addRivet(g, Math.cos(a) * 0.216, 0.004, Math.sin(a) * 0.168, 0.009);
    }
    addBuckle(g, 0, 0.004, 0.184, 0.092, 0.082, 0.030, 0, 0, 0);

    // Right hip (-X): forged iron belt loop + hanging sculpted blacksmith tongs
    const tl = g.vertCount();
    g.addTorus(0, 0, 0, 0.032, 0.007, 12, 5);
    g.transformSince(tl, -0.228, -0.036, 0.032, 0, HALF_PI, 0, 1, 1, 1);
    addTongs(g, 0.92, -0.236, -0.115, 0.034, 0.12, -HALF_PI + 0.18, 0.08);
    // Small secondary hammer-loop bar beside tongs
    g.addRotBoxBevel(-0.222, -0.014, -0.048, 0.022, 0.072, 0.056, 0.006, 0, 0, -0.12, 1);

    // Left hip (+X): thick coal & nail leather pouch with brass clasp & flap
    g.addRotBoxBevel(0.226, -0.068, 0.028, 0.078, 0.128, 0.118, 0.022, 0, 0, 0.12, 1);
    g.addRotBoxBevel(0.240, -0.022, 0.028, 0.066, 0.056, 0.122, 0.016, 0, 0, 0.24, 1);
    addBuckle(g, 0.268, -0.062, 0.028, 0.026, 0.034, 0.012, 0, HALF_PI, 0);
    // Strapped rolled rag hanging behind pouch
    addOrientedCyl(g, 0.194, -0.105, -0.078, 0.028, 0.024, 0.15, 10, 0.22, 0.3, -0.18);

    return g.build();
  });

  // ==========================================================================
  // 2. npc_garrick_head — Weathered Bearded Blacksmith Head & Forge Bandana
  // Neck pivot (0,0,0), skull y = 0.045..0.270, faces +Z, ZERO dot-eye spheres
  // ==========================================================================
  registerMesh('npc_garrick_head', () => {
    const g = builder();
    const eyePit = (a) => {
      const d = angOffFront(a);
      return Math.exp(-Math.pow(Math.abs(d) - 0.36, 2) * 28.0);
    };

    // Thick muscular blacksmith neck
    g.addLoft([
      { y: -0.022, rx: 0.074, rz: 0.072, oz: -0.002, mod: (a) => 1 + Math.cos(a * 2) * 0.05 },
      { y: 0.026,  rx: 0.062, rz: 0.064, oz: 0.006,  mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.06 },
      { y: 0.078,  rx: 0.062, rz: 0.065, oz: 0.012 }
    ], 18, 1, { capBot: true });

    // Broad rugged square-jawed cranium with deep chiaroscuro orbital hollows
    g.addLoft([
      { y: 0.048, rx: 0.036, rz: 0.038, oz: 0.058 },
      { y: 0.068, rx: 0.064, rz: 0.072, oz: 0.038, mod: (a) => 1 + Math.pow(frontFactor(a), 2) * 0.14 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.12 }, // heavy square jaw
      { y: 0.090, rx: 0.078, rz: 0.088, oz: 0.026, mod: (a) => 1 + Math.exp(-Math.pow(angOffFront(a), 2) * 20) * 0.08 },
      { y: 0.112, rx: 0.088, rz: 0.100, oz: 0.018, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.07 - Math.exp(-Math.pow(angOffFront(a), 2) * 34) * 0.03 },
      { y: 0.132, rx: 0.096, rz: 0.110, oz: 0.012, mod: (a) => 1 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.11 - eyePit(a) * 0.06 }, // broad cheekbones
      { y: 0.145, rx: 0.094, rz: 0.109, oz: 0.008, mod: (a) => 1 - eyePit(a) * 0.30 + Math.exp(-Math.pow(angOffFront(a), 2) * 40) * 0.07 }, // recessed eye sockets
      { y: 0.156, rx: 0.094, rz: 0.110, oz: 0.007, mod: (a) => 1 - eyePit(a) * 0.32 + Math.exp(-Math.pow(angOffFront(a), 2) * 40) * 0.08 },
      { y: 0.172, rx: 0.099, rz: 0.119, oz: 0.008, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.18 - eyePit(a) * 0.04 }, // heavy furrowed brow overhang
      { y: 0.192, rx: 0.095, rz: 0.114, oz: 0.002 },
      { y: 0.222, rx: 0.090, rz: 0.108, oz: -0.005 },
      { y: 0.252, rx: 0.068, rz: 0.084, oz: -0.010 },
      { y: 0.270, rx: 0.030, rz: 0.038, oz: -0.012 }
    ], 30, 1, { capBot: true, capTop: true });

    // Thick furrowed overhanging eyebrows, shaded eyelid folds & broad ears
    for (const s of [-1, 1]) {
      // Shaded upper lid shelf (no eyeballs!)
      g.addTube([
        [s * 0.018, 0.154, 0.092, 0.0050],
        [s * 0.036, 0.158, 0.096, 0.0052],
        [s * 0.054, 0.152, 0.088, 0.0042]
      ], 5, true, true);
      // Lower orbital cheek crease
      g.addTube([
        [s * 0.018, 0.138, 0.098, 0.0045],
        [s * 0.038, 0.136, 0.102, 0.0048],
        [s * 0.056, 0.140, 0.093, 0.0042]
      ], 5, true, true);
      // Bushy sculpted blacksmith eyebrow tuft
      g.addTube([
        [s * 0.008, 0.168, 0.122, 0.0110],
        [s * 0.035, 0.175, 0.121, 0.0105],
        [s * 0.062, 0.169, 0.102, 0.0082]
      ], 6, true, true);
      // Craggy cheek fold & ear
      g.addRotBoxBevel(s * 0.096, 0.142, -0.008, 0.019, 0.048, 0.030, 0.006, -0.12, s * 0.22, -s * 0.06, 1);
    }

    // Broad bulbous forged-hammer nose & nostril wings
    g.addTube([
      [0, 0.168, 0.108, 0.013],
      [0, 0.143, 0.125, 0.014],
      [0, 0.120, 0.134, 0.0155],
      [0, 0.112, 0.118, 0.012]
    ], 7, true, true);
    for (const s of [-1, 1]) g.addSphere(s * 0.014, 0.117, 0.120, 0.010, 0.0085, 0.010, 7, 5);

    // Full thick walrus mustache sweeping around mouth corners
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.004, 0.106, 0.118, 0.015],
        [s * 0.028, 0.100, 0.116, 0.0165],
        [s * 0.052, 0.086, 0.102, 0.015],
        [s * 0.068, 0.068, 0.084, 0.011]
      ], 6, true, true);
    }

    // Full layered tufted & twin-braided blacksmith beard (y = 0.09..-0.05)
    g.addLoft([
      { y: -0.048, rx: 0.034, rz: 0.028, oz: 0.092 },
      { y: -0.018, rx: 0.062, rz: 0.046, oz: 0.086, mod: (a) => 1 + Math.cos(a * 7) * 0.10 },
      { y: 0.024,  rx: 0.082, rz: 0.062, oz: 0.070, mod: (a) => 1 + Math.cos(a * 9) * 0.08 },
      { y: 0.066,  rx: 0.094, rz: 0.074, oz: 0.046, mod: (a) => 1 + Math.sin(a * 8) * 0.06 },
      { y: 0.098,  rx: 0.096, rz: 0.084, oz: 0.028 }
    ], 18, 1, { capBot: true, capTop: true });
    // Sculpted side beard tufts & sideburns merging cleanly into cheekbones
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.082, 0.132, 0.050, 0.022],
        [s * 0.088, 0.090, 0.064, 0.026],
        [s * 0.076, 0.038, 0.078, 0.024],
        [s * 0.052, -0.008, 0.086, 0.014]
      ], 6, true, true);
      // Heavy front beard braid with bronze bead ring
      addBraid(g, [
        [s * 0.028, 0.052, 0.112],
        [s * 0.032, 0.005, 0.118],
        [s * 0.028, -0.044, 0.112]
      ], 0.017, 5);
    }
    // Center thick beard lock
    g.addTube([
      [0, 0.076, 0.112, 0.026],
      [0, 0.026, 0.118, 0.028],
      [0, -0.024, 0.106, 0.020],
      [0, -0.056, 0.092, 0.008]
    ], 7, true, true);

    // Tied forge bandana / headscarf wrapping forehead & crown cleanly outside skull
    g.addLoft([
      { y: 0.184, rx: 0.101, rz: 0.123, oz: -0.004, mod: (a) => 1 + Math.sin(a * 9) * 0.018 },
      { y: 0.212, rx: 0.098, rz: 0.118, oz: -0.006, mod: (a) => 1 + Math.cos(a * 7) * 0.016 },
      { y: 0.244, rx: 0.086, rz: 0.104, oz: -0.010 },
      { y: 0.268, rx: 0.056, rz: 0.070, oz: -0.012 },
      { y: 0.278, rx: 0.018, rz: 0.024, oz: -0.013 }
    ], 24, 1, { capTop: true });
    // Rolled bandana forehead band
    const hb = g.vertCount();
    g.addTorus(0, 0, 0, 0.104, 0.015, 24, 6);
    g.transformSince(hb, 0, 0.194, -0.004, HALF_PI + 0.06, 0, 0, 1.01, 1.18, 1);
    // Rear knot & twin trailing cloth tails hanging down nape (-Z)
    g.addSphere(0, 0.188, -0.130, 0.028, 0.024, 0.026, 9, 7);
    for (const s of [-1, 1]) {
      g.addCurvedShell(6, 3, (u, v) => {
        const x = s * (0.014 + u * 0.026 + v * 0.024);
        const y = 0.184 - v * 0.135;
        const z = -0.128 - Math.sin(v * 2.2) * 0.022 - v * 0.028;
        return [x, y, z];
      }, 0.007, 1, s < 0);
    }
    // Coarse dark hair tufts poking out at temples & nape below bandana
    for (const s of [-1, 1]) {
      for (let t = 0; t < 3; t++) {
        g.addTube([
          [s * (0.094 - t * 0.016), 0.182, -0.018 - t * 0.036, 0.015],
          [s * (0.096 - t * 0.018), 0.140, -0.030 - t * 0.042, 0.014],
          [s * (0.088 - t * 0.016), 0.102, -0.042 - t * 0.046, 0.008]
        ], 5, true, true);
      }
    }

    return g.build();
  });

  // ==========================================================================
  // 3. npc_anvil_detailed — Gnarled Oak Stump + London-Pattern Forged Anvil
  // Grounded strictly at y = 0.0, XZ centered, total height ~0.95
  // ==========================================================================
  registerMesh('npc_anvil_detailed', () => {
    const g = builder();

    // Heavy gnarled oak stump base (y = 0.0..0.52, flared roots at base, fluted bark)
    g.addLoft([
      { y: 0.00, rx: 0.372, rz: 0.362, mod: (a) => 1 + Math.sin(a * 7) * 0.075 + Math.cos(a * 11 + 0.8) * 0.042 },
      { y: 0.09, rx: 0.342, rz: 0.336, mod: (a) => 1 + Math.sin(a * 7 + 0.2) * 0.055 + Math.cos(a * 13) * 0.028 },
      { y: 0.24, rx: 0.326, rz: 0.322, mod: (a) => 1 + Math.sin(a * 15) * 0.026 + Math.cos(a * 7 + 0.4) * 0.036 },
      { y: 0.40, rx: 0.320, rz: 0.316, mod: (a) => 1 + Math.sin(a * 15 + 0.3) * 0.024 + Math.cos(a * 7 + 0.6) * 0.030 },
      { y: 0.52, rx: 0.314, rz: 0.310, mod: (a) => 1 + Math.sin(a * 11) * 0.018 }
    ], 32, 1.4, { capBot: true, capTop: true });

    // Thick wood rim grain bevel along top edge
    addHorizTorus(g, 0, 0.514, 0, 0.306, 0.012, 28, 5, 1, 1);

    // 2 riveted forged-iron barrel hoops binding oak stump
    for (const hy of [0.155, 0.395]) {
      const hr = hy < 0.25 ? 0.342 : 0.328;
      g.addCylinder(0, hy, 0, hr + 0.008, hr + 0.006, 0.048, 32, false);
      // Rivets spaced evenly around hoop
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        addRivet(g, Math.cos(a) * (hr + 0.012), hy, Math.sin(a) * (hr + 0.012), 0.011);
      }
      // Overlap strap seam plate
      g.addRotBoxBevel(hr + 0.010, hy, 0, 0.014, 0.052, 0.068, 0.003, 0, 0, 0, 1);
    }

    // Classic London-pattern forged iron anvil (y = 0.52..0.95), horn pointing +Z
    // Splayed base plinth & sculpted foot lugs
    g.addBoxBevel(0, 0.556, -0.02, 0.29, 0.072, 0.44, 0.014, 1);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Splayed arched foot corners
        g.addRotBoxBevel(sx * 0.135, 0.552, -0.02 + sz * 0.195, 0.085, 0.068, 0.105, 0.012, sz * -0.14, sx * sz * 0.18, sx * 0.14, 1);
        // Iron mounting staple wedges pinning anvil to stump
        g.addRotBoxBevel(sx * 0.175, 0.538, -0.02 + sz * 0.175, 0.028, 0.078, 0.036, 0.005, 0, sx * sz * 0.35, -sx * 0.24, 1);
        g.addBoxBevel(sx * 0.195, 0.526, -0.02 + sz * 0.175, 0.042, 0.018, 0.042, 0.004, 1);
      }
    }
    // Arched central base tunnel relief ribs
    for (const sx of [-1, 1]) {
      g.addBoxBevel(sx * 0.105, 0.596, -0.02, 0.072, 0.042, 0.30, 0.010, 1);
    }

    // Concave forged iron waist rising cleanly to heel & horn throat
    g.addLoft([
      { y: 0.585, rx: 0.118, rz: 0.178, oz: -0.02 },
      { y: 0.640, rx: 0.088, rz: 0.146, oz: -0.02 },
      { y: 0.705, rx: 0.078, rz: 0.138, oz: -0.018 },
      { y: 0.770, rx: 0.092, rz: 0.158, oz: -0.012 },
      { y: 0.822, rx: 0.108, rz: 0.205, oz: -0.010 }
    ], 20, 1, { capBot: false, capTop: true });

    // Main anvil body block & heel extending -Z
    g.addBoxBevel(0, 0.868, -0.04, 0.178, 0.112, 0.42, 0.016, 1);
    // Tapered London heel overhang (-Z)
    g.addRotBoxBevel(0, 0.888, -0.295, 0.172, 0.076, 0.155, 0.012, 0.14, 0, 0, 1);
    // Hardened flat working steel face plate (top precisely at y = 0.950)
    g.addBoxBevel(0, 0.934, -0.085, 0.186, 0.032, 0.50, 0.006, 1);

    // Recessed hardy (square) & pritchel (round) hole collars framed on heel
    // Sculpt dark framed opening rims cleanly flush with face plate
    const addHoleRim = (cx, cz, hw, depth, round) => {
      if (round) {
        addHorizTorus(g, cx, 0.949, cz, hw, 0.0055, 14, 5, 1, 1);
      } else {
        g.addBoxBevel(cx, 0.949, cz - hw, hw * 2.2, 0.010, 0.010, 0.002, 1);
        g.addBoxBevel(cx, 0.949, cz + hw, hw * 2.2, 0.010, 0.010, 0.002, 1);
        g.addBoxBevel(cx - hw, 0.949, cz, 0.010, 0.010, hw * 2.2, 0.002, 1);
        g.addBoxBevel(cx + hw, 0.949, cz, 0.010, 0.010, hw * 2.2, 0.002, 1);
      }
      g.addCylinder(cx, 0.946 - depth * 0.5, cz, hw * 0.85, hw * 0.85, depth, round ? 12 : 4, true);
    };
    addHoleRim(0, -0.228, 0.024, 0.016, false); // square hardy hole
    addHoleRim(0.038, -0.285, 0.013, 0.014, true); // round pritchel hole

    // Stepped cutting table shelf between face & conical horn
    g.addBoxBevel(0, 0.916, 0.198, 0.148, 0.044, 0.092, 0.008, 1);

    // Classic tapered conical horn / bick pointing straight +Z
    const hornStart = g.vertCount();
    g.addLathe([
      [0.088, 0.00],
      [0.084, 0.04],
      [0.070, 0.10],
      [0.052, 0.18],
      [0.034, 0.25],
      [0.018, 0.30],
      [0.004, 0.33]
    ], 20, 1);
    g.transformSince(hornStart, 0, 0.878, 0.205, HALF_PI - 0.05, 0, 0, 0.95, 1.0, 0.86);

    // Accent 1: Forged iron horseshoe resting on the stump rim (+X front edge)
    const hs = g.vertCount();
    const hsPts = [];
    for (let i = 0; i <= 14; i++) {
      const a = -0.55 + (i / 14) * (PI + 1.10);
      hsPts.push([Math.cos(a) * 0.056, 0.0, Math.sin(a) * 0.068, 0.011]);
    }
    g.addTube(hsPts, 6, true, true);
    g.transformSince(hs, 0.236, 0.531, 0.105, 0, 0.42, 0, 1, 0.65, 1);

    // Accent 2: Small blacksmith tongs resting flat along opposite stump rim (-X)
    addTongs(g, 0.72, -0.228, 0.531, 0.02, HALF_PI, 0.28, 0.12);

    recenterXZ(g, 0);
    settleGround(g, 0, 0.0);
    return g.build();
  });

  // ==========================================================================
  // 4. npc_lyra_torso — Slender Herbalist Corset, Shawl, Skirt & Potion Rack
  // Spine pivot (0,0,0), neck base y = 0.48..0.49, shoulders x = +/-0.19 y = 0.42
  // ==========================================================================
  registerMesh('npc_lyra_torso', () => {
    const g = builder();

    // Slender hourglass herbalist bodice (linen blouse + fitted leather corset)
    g.addLoft([
      { y: -0.04, rx: 0.158, rz: 0.118 },
      { y: 0.04,  rx: 0.114, rz: 0.088 }, // cinched waist
      { y: 0.14,  rx: 0.132, rz: 0.102 },
      { y: 0.24,  rx: 0.164, rz: 0.128, mod: (a) => {
        const d = angOffFront(a);
        const bust = Math.exp(-Math.pow(Math.abs(d) - 0.40, 2) * 14.0) * 0.18;
        const mid = Math.exp(-d * d * 40.0) * 0.05;
        return 1 + bust - mid;
      }},
      { y: 0.34,  rx: 0.168, rz: 0.116, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.04 },
      { y: 0.425, rx: 0.172, rz: 0.102 },
      { y: 0.482, rx: 0.080, rz: 0.072 }
    ], 26, 1, { capBot: true, capTop: true });

    // Corset top & bottom leather piping seams + front cross-lacing
    for (const cy of [0.052, 0.246]) {
      const r = cy < 0.1 ? 0.118 : 0.168;
      const s = g.vertCount();
      g.addTorus(0, 0, 0, r, 0.008, 22, 5);
      g.transformSince(s, 0, cy, 0.005, HALF_PI, 0, 0, 1, 0.78, 1);
    }
    for (let i = 0; i < 5; i++) {
      const y = 0.085 + i * 0.032;
      const z = 0.098 + Math.sin((i / 4) * PI * 0.75) * 0.034;
      g.addRotBoxBevel(0, y, z, 0.044, 0.007, 0.010, 0.002, 0, 0, (i % 2 === 0 ? 0.32 : -0.32), 1);
    }

    // Layered draped woven herbalist shawl/capelet across shoulders (y = 0.24..0.48)
    g.addLoft([
      { y: 0.255, rx: 0.228, rz: 0.162, mod: (a) => {
        const d = angOffFront(a);
        const frontDip = Math.exp(-d * d * 8) * 0.05;
        return 1 + Math.sin(a * 11) * 0.042 + frontDip;
      }},
      { y: 0.33, rx: 0.218, rz: 0.152, mod: (a) => 1 + Math.cos(a * 9) * 0.035 },
      { y: 0.415, rx: 0.194, rz: 0.130 },
      { y: 0.478, rx: 0.106, rz: 0.090 }
    ], 28, 1);
    // Overlapping upper woven shawl fold edge across chest & shoulders
    g.addCurvedShell(6, 16, (u, v) => {
      const a = -PI * 0.90 + u * PI * 1.80; // wraps from front-left around back to front-right
      const rX = 0.188 + v * 0.046;
      const rZ = 0.134 + v * 0.034;
      const wave = Math.sin(u * PI * 6.0) * 0.012 * v;
      const y = 0.458 - v * 0.138 - Math.pow(Math.sin(u * PI), 1.4) * 0.035 * v;
      return [Math.sin(a) * (rX + wave), y, -Math.cos(a) * (rZ + wave)];
    }, 0.012, 1, false);

    // Sculpted leaf brooch pinning shawl at front sternum
    const br = g.vertCount();
    g.addSphere(0, 0, 0, 0.019, 0.034, 0.010, 10, 6, (dx, dy) => 1 - Math.abs(dy) * 0.28);
    g.addTube([[0, -0.028, 0.008, 0.003], [0, 0.028, 0.008, 0.0025]], 4, true, true);
    g.transformSince(br, 0.0, 0.365, 0.152, -0.22, 0.0, 0.24, 1, 1, 1);

    // Pleated flowing herbalist skirt (y = 0.0..-0.48)
    g.addLoft([
      { y: -0.48, rx: 0.304, rz: 0.256, mod: (a) => 1 + Math.sin(a * 12) * 0.068 + Math.cos(a * 6) * 0.028 },
      { y: -0.34, rx: 0.268, rz: 0.222, mod: (a) => 1 + Math.sin(a * 12 + 0.1) * 0.056 },
      { y: -0.18, rx: 0.222, rz: 0.178, mod: (a) => 1 + Math.sin(a * 12 + 0.15) * 0.042 },
      { y: -0.04, rx: 0.168, rz: 0.128, mod: (a) => 1 + Math.sin(a * 12) * 0.022 },
      { y: 0.015, rx: 0.150, rz: 0.114 }
    ], 32, 1.2, { capBot: false, capTop: true });
    // Decorative embroidered hem band
    addHorizTorus(g, 0, -0.468, 0, 0.296, 0.011, 28, 5, 1, 0.84);

    // Cross-body leather satchel strap (front + back) & sculpted hip satchel (+X)
    g.addTube([
      [-0.132, 0.455, 0.088, 0.015],
      [-0.054, 0.310, 0.154, 0.015],
      [0.048,  0.165, 0.142, 0.015],
      [0.146,  0.020, 0.104, 0.015],
      [0.188, -0.065, 0.022, 0.014],
      [0.142,  0.055, -0.104, 0.015],
      [0.032,  0.225, -0.148, 0.015],
      [-0.088, 0.388, -0.126, 0.015],
      [-0.132, 0.455, 0.088, 0.015]
    ], 6, false, false);
    addBuckle(g, -0.062, 0.326, 0.162, 0.036, 0.038, 0.014, -0.22, -0.28, 0.48);

    // Herbalist hip satchel (+X side)
    g.addRotBoxBevel(0.208, -0.118, 0.022, 0.072, 0.146, 0.142, 0.022, 0.04, 0, 0.20, 1);
    g.addRotBoxBevel(0.226, -0.066, 0.022, 0.066, 0.064, 0.146, 0.016, 0.04, 0, 0.34, 1);
    addBuckle(g, 0.256, -0.112, 0.022, 0.022, 0.032, 0.010, 0, HALF_PI, 0);

    // Utility belt at waist (y = 0.0)
    g.addCylinder(0, 0.004, 0, 0.162, 0.150, 0.054, 24, false);
    addBuckle(g, 0, 0.004, 0.124, 0.064, 0.054, 0.022, 0, 0, 0);

    // Apothecary leather belt rack holding 5 tiny corked potion vials (front-left & left hip)
    const rackAngles = [0.65, 1.05, 1.45, 1.85, 2.25]; // front-to-left side
    for (let i = 0; i < rackAngles.length; i++) {
      const a = rackAngles[i];
      const vx = Math.sin(a) * -0.184;
      const vz = Math.cos(a) * 0.146;
      const rotY = -a;
      // Small leather sleeve loop holding vial
      g.addRotBoxBevel(vx * 0.96, -0.014, vz * 0.96, 0.028, 0.026, 0.028, 0.004, 0, rotY, 0, 1);
      addPotionVial(g, vx, -0.024, vz, 0.88, 0.05, rotY, 0.06);
    }

    // Tied dried herb bundle hanging from rear-right belt
    const hb = g.vertCount();
    for (let h = 0; h < 5; h++) {
      const a = (h / 5) * TAU;
      g.addTube([
        [Math.cos(a) * 0.010, 0.020, Math.sin(a) * 0.010, 0.008],
        [Math.cos(a) * 0.020, -0.068, Math.sin(a) * 0.020, 0.014],
        [Math.cos(a) * 0.026, -0.135, Math.sin(a) * 0.026, 0.006]
      ], 5, true, true);
    }
    addHorizTorus(g, 0, 0.0, 0, 0.016, 0.0045, 10, 4, 1, 1);
    g.transformSince(hb, -0.145, -0.045, -0.095, 0.22, -0.35, -0.18, 1, 1, 1);

    return g.build();
  });

  // ==========================================================================
  // 5. npc_lyra_head — Refined Female Head, Draped Hood & Twin Plaited Braids
  // Neck pivot (0,0,0), skull y = 0.045..0.270, faces +Z, ZERO dot-eye spheres
  // ==========================================================================
  registerMesh('npc_lyra_head', () => {
    const g = builder();
    const eyePit = (a) => {
      const d = angOffFront(a);
      return Math.exp(-Math.pow(Math.abs(d) - 0.34, 2) * 30.0);
    };

    // Slender sculpted neck
    g.addLoft([
      { y: -0.022, rx: 0.054, rz: 0.054, oz: 0.000 },
      { y: 0.024,  rx: 0.044, rz: 0.047, oz: 0.006 },
      { y: 0.072,  rx: 0.046, rz: 0.050, oz: 0.012 }
    ], 18, 1, { capBot: true });

    // Refined oval female face & cranium with recessed eye hollows (ZERO dot eyes)
    g.addLoft([
      { y: 0.046, rx: 0.022, rz: 0.026, oz: 0.060 }, // tapered delicate chin
      { y: 0.066, rx: 0.046, rz: 0.058, oz: 0.040, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.12 },
      { y: 0.088, rx: 0.062, rz: 0.078, oz: 0.026, mod: (a) => 1 + Math.exp(-Math.pow(angOffFront(a), 2) * 28) * 0.08 },
      { y: 0.104, rx: 0.070, rz: 0.088, oz: 0.018, mod: (a) => 1 + Math.exp(-Math.pow(angOffFront(a), 2) * 26) * 0.11 }, // lip plane
      { y: 0.120, rx: 0.076, rz: 0.094, oz: 0.014, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.06 },
      { y: 0.134, rx: 0.086, rz: 0.103, oz: 0.010, mod: (a) => 1 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.09 - eyePit(a) * 0.05 }, // sculpted cheekbones
      { y: 0.146, rx: 0.084, rz: 0.102, oz: 0.007, mod: (a) => 1 - eyePit(a) * 0.24 + Math.exp(-Math.pow(angOffFront(a), 2) * 44) * 0.06 },
      { y: 0.156, rx: 0.084, rz: 0.103, oz: 0.006, mod: (a) => 1 - eyePit(a) * 0.26 + Math.exp(-Math.pow(angOffFront(a), 2) * 44) * 0.06 },
      { y: 0.171, rx: 0.087, rz: 0.108, oz: 0.006, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.10 }, // soft brow arch
      { y: 0.194, rx: 0.085, rz: 0.106, oz: 0.001 },
      { y: 0.224, rx: 0.081, rz: 0.100, oz: -0.005 },
      { y: 0.252, rx: 0.060, rz: 0.076, oz: -0.009 },
      { y: 0.268, rx: 0.025, rz: 0.032, oz: -0.010 }
    ], 28, 1, { capBot: true, capTop: true });

    // Subtle shaded eyelids, delicate arched eyebrows, nose bridge & lips
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.015, 0.154, 0.089, 0.0038],
        [s * 0.031, 0.158, 0.092, 0.0040],
        [s * 0.047, 0.153, 0.084, 0.0034]
      ], 5, true, true);
      g.addTube([
        [s * 0.016, 0.141, 0.090, 0.0032],
        [s * 0.032, 0.139, 0.093, 0.0032],
        [s * 0.048, 0.142, 0.086, 0.0030]
      ], 5, true, true);
      g.addTube([
        [s * 0.010, 0.168, 0.106, 0.0052],
        [s * 0.032, 0.174, 0.106, 0.0048],
        [s * 0.054, 0.167, 0.093, 0.0038]
      ], 5, true, true);
    }
    // Refined straight nose bridge & tip
    g.addTube([
      [0, 0.166, 0.101, 0.0085],
      [0, 0.143, 0.114, 0.0092],
      [0, 0.122, 0.121, 0.0088],
      [0, 0.116, 0.110, 0.0075]
    ], 7, true, true);
    // Soft sculpted lips
    g.addTube([
      [-0.020, 0.101, 0.098, 0.0048],
      [0.0,    0.103, 0.107, 0.0062],
      [0.020,  0.101, 0.098, 0.0048]
    ], 5, true, true);

    // Draped multi-fold apothecary hood framing face cleanly (zero clipping!)
    g.addCurvedShell(14, 18, (u, v) => {
      // u wraps around face opening from right jaw (-PI*0.72) over back to left jaw (+PI*0.72)
      const a = -PI * 0.72 + u * PI * 1.44;
      // v goes from front face-framing brim (0) to back rounded point (1)
      const drape = Math.sin(v * PI);
      const fold = Math.sin(u * PI * 8.0) * 0.008 * v;
      const rX = (0.108 + drape * 0.024) * (1 - Math.pow(v, 2.6) * 0.58) + fold;
      const rZ = (0.116 + drape * 0.030) * (1 - Math.pow(v, 2.6) * 0.25);
      const x = Math.sin(a) * rX;
      const y = 0.058 + Math.pow(Math.cos(a * 0.65), 1.4) * 0.165 * (1 - v * 0.30) + Math.sin(v * PI) * 0.045 - v * 0.04;
      const z = Math.cos(a) * -rZ - v * 0.105 + 0.015;
      // Push outer rim cleanly forward around brow/cheeks while keeping rear trailing point rounded
      const browArch = (1 - v) * Math.max(0, 1 - Math.abs(Math.sin(a)) * 1.2) * 0.01;
      return [x, y + 0.068 + browArch, z];
    }, 0.013, 1, false);

    // Soft arched rolled hood front rim framing temples, forehead & cheeks
    g.addTube([
      [-0.098, 0.058, 0.028, 0.017],
      [-0.108, 0.138, 0.058, 0.019],
      [-0.088, 0.214, 0.084, 0.020],
      [-0.044, 0.254, 0.094, 0.020],
      [0.0,    0.266, 0.096, 0.021],
      [0.044,  0.254, 0.094, 0.020],
      [0.088,  0.214, 0.084, 0.020],
      [0.108,  0.138, 0.058, 0.019],
      [0.098,  0.058, 0.028, 0.017]
    ], 7, true, true);

    // Soft parted forehead hair visible inside hood opening
    for (const s of [-1, 1]) {
      g.addTube([
        [0.0,      0.240, 0.072, 0.016],
        [s * 0.042, 0.228, 0.078, 0.019],
        [s * 0.076, 0.194, 0.066, 0.018],
        [s * 0.086, 0.148, 0.044, 0.015]
      ], 6, true, true);
    }

    // Twin sculpted plaited braids emerging from beneath hood and draping down cheeks/collarbones
    for (const s of [-1, 1]) {
      addBraid(g, [
        [s * 0.088, 0.140, 0.042],
        [s * 0.092, 0.078, 0.064],
        [s * 0.086, 0.012, 0.078],
        [s * 0.082, -0.052, 0.084],
        [s * 0.078, -0.098, 0.082]
      ], 0.0165, 8);
    }

    // Rear draped neck mantle collar uniting hood with shoulders
    g.addLoft([
      { y: -0.018, rx: 0.128, rz: 0.114, oz: -0.022, mod: (a) => 1 + Math.sin(a * 8) * 0.04 },
      { y: 0.024,  rx: 0.112, rz: 0.106, oz: -0.020 },
      { y: 0.068,  rx: 0.096, rz: 0.098, oz: -0.014 }
    ], 22, 1);

    return g.build();
  });

  // ==========================================================================
  // 6. npc_aldric_torso — Elder Scholar Multi-Layer Robes, Stole & Scroll Tubes
  // Spine pivot (0,0,0), robes y = -0.76..0.50, neck base y = 0.49
  // ==========================================================================
  registerMesh('npc_aldric_torso', () => {
    const g = builder();

    // Inner scholar tunic torso (slightly stooped elder silhouette)
    g.addLoft([
      { y: -0.04, rx: 0.168, rz: 0.128 },
      { y: 0.08,  rx: 0.162, rz: 0.124 },
      { y: 0.22,  rx: 0.184, rz: 0.138, mod: (a) => 1 + Math.cos(a * 10) * 0.015 },
      { y: 0.36,  rx: 0.204, rz: 0.146, mod: (a) => 1 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.06 },
      { y: 0.455, rx: 0.186, rz: 0.124 },
      { y: 0.495, rx: 0.092, rz: 0.086 }
    ], 24, 1, { capBot: true, capTop: true });

    // Full-length pleated outer robe skirt (y = 0.0..-0.76) with flared hem
    g.addLoft([
      { y: -0.76, rx: 0.318, rz: 0.268, mod: (a) => 1 + Math.sin(a * 14) * 0.062 + Math.cos(a * 7) * 0.028 },
      { y: -0.58, rx: 0.278, rz: 0.232, mod: (a) => 1 + Math.sin(a * 14 + 0.08) * 0.052 },
      { y: -0.38, rx: 0.242, rz: 0.196, mod: (a) => 1 + Math.sin(a * 14 + 0.12) * 0.042 },
      { y: -0.18, rx: 0.204, rz: 0.158, mod: (a) => 1 + Math.sin(a * 14 + 0.16) * 0.030 },
      { y: 0.005, rx: 0.174, rz: 0.134, mod: (a) => 1 + Math.sin(a * 14) * 0.018 }
    ], 34, 1.5, { capBot: false, capTop: true });
    // Heavy embroidered hem trim ring
    addHorizTorus(g, 0, -0.748, 0, 0.310, 0.016, 30, 5, 1, 0.84);
    addHorizTorus(g, 0, -0.692, 0, 0.296, 0.009, 30, 4, 1, 0.84);

    // Layered gothic scholar mantle / capelet across shoulders (y = 0.22..0.50)
    g.addLoft([
      { y: 0.225, rx: 0.258, rz: 0.188, mod: (a) => 1 + Math.sin(a * 10) * 0.044 + (Math.sin(a) > 0.55 ? -0.14 : 0.0) },
      { y: 0.315, rx: 0.244, rz: 0.174, mod: (a) => 1 + Math.cos(a * 12) * 0.028 },
      { y: 0.415, rx: 0.218, rz: 0.148 },
      { y: 0.488, rx: 0.118, rz: 0.102 }
    ], 28, 1);
    // Scalloped gothic shoulder mantle border rim
    addHorizTorus(g, 0, 0.232, -0.008, 0.252, 0.011, 26, 5, 1, 0.72);
    // High upright embroidered collar lip
    g.addLoft([
      { y: 0.465, rx: 0.122, rz: 0.106 },
      { y: 0.508, rx: 0.110, rz: 0.098, mod: (a) => 1 + Math.max(0, -Math.sin(a)) * 0.12 }
    ], 22, 1);

    // Long central twin-panel embroidered stole draping down front (y = 0.44..-0.66)
    for (const s of [-1, 1]) {
      g.addCurvedShell(16, 5, (u, v) => {
        const w = 0.056 + v * 0.018;
        const x = s * (0.048 + (u - 0.5) * w);
        const y = 0.442 - v * 1.102; // 0.442 .. -0.660
        // Smooth radial envelope hugging chest, waist, then flaring over skirt
        let z;
        if (v < 0.40) z = 0.158 + Math.sin(v * 3.8) * 0.016;
        else {
          const sv = (v - 0.40) / 0.60;
          z = 0.152 + sv * 0.102;
        }
        return [x, y, z + Math.cos((u - 0.5) * 2.2) * 0.006];
      }, 0.012, 1, s > 0 ? true : true);
      // Raised embroidered cross/rune bars along stole
      for (let r = 0; r < 5; r++) {
        const ry = 0.22 - r * 0.19;
        const rz = ry >= 0 ? 0.172 : 0.156 + (-ry / 0.66) * 0.098;
        g.addRotBoxBevel(s * 0.048, ry, rz, 0.042, 0.014, 0.010, 0.002, ry < 0 ? -0.15 : 0, 0, 0, 1);
      }
      // Hanging braided tassels at stole panel bottom (y = -0.66..-0.71)
      for (const tx of [-0.020, 0, 0.020]) {
        g.addCylinder(s * 0.048 + tx, -0.688, 0.258, 0.006, 0.009, 0.058, 6, true);
        g.addSphere(s * 0.048 + tx, -0.660, 0.256, 0.009, 0.009, 0.009, 6, 4);
      }
    }

    // Thick braided scholar waist sash (y = 0.0) with dangling knotted cords
    for (let strand = 0; strand < 2; strand++) {
      const sy = -0.012 + strand * 0.026;
      addHorizTorus(g, 0, sy, 0.002, 0.184, 0.018, 24, 6, 1, 0.78);
    }
    // Front sash knot + twin falling braided cord ends
    g.addSphere(-0.072, -0.006, 0.156, 0.024, 0.022, 0.022, 9, 6);
    for (const dx of [-0.014, 0.014]) {
      g.addTube([
        [-0.072 + dx, -0.012, 0.158, 0.010],
        [-0.078 + dx * 1.4, -0.135, 0.186, 0.009],
        [-0.084 + dx * 1.8, -0.275, 0.214, 0.008]
      ], 6, true, true);
      g.addCylinder(-0.084 + dx * 1.8, -0.298, 0.218, 0.006, 0.012, 0.042, 6, true);
    }

    // Twin brass-capped leather scroll tubes slung at right hip (-X)
    for (let t = 0; t < 2; t++) {
      const s = g.vertCount();
      const len = 0.24 - t * 0.025;
      g.addCylinder(0, 0, 0, 0.028, 0.028, len, 12, true);
      // Brass end-caps & center strap ring
      g.addCylinder(0, len * 0.48, 0, 0.032, 0.032, 0.028, 12, true);
      g.addCylinder(0, -len * 0.48, 0, 0.032, 0.032, 0.028, 12, true);
      g.addTorus(0, 0.04, 0, 0.031, 0.005, 12, 4);
      g.transformSince(s, -0.205 - t * 0.048, -0.068 - t * 0.020, 0.032 - t * 0.056, 0.34 - t * 0.14, 0.15, -0.28, 1, 1, 1);
    }

    // Weathered Horadric reliquary pouch slung at left hip (+X)
    g.addRotBoxBevel(0.206, -0.092, 0.028, 0.072, 0.132, 0.118, 0.020, 0.05, 0, 0.18, 1);
    g.addRotBoxBevel(0.222, -0.042, 0.028, 0.062, 0.056, 0.122, 0.014, 0.05, 0, 0.30, 1);
    // Embossed brass seal emblem on pouch face
    addOrientedCyl(g, 0.244, -0.096, 0.028, 0.026, 0.022, 0.016, 10, 0, 0, HALF_PI, true, 6, 0.003);

    return g.build();
  });

  // ==========================================================================
  // 7. npc_aldric_head — Gaunt Elder Scholar, Long Cascading Beard & Hood
  // Neck pivot (0,0,0), skull y = 0.045..0.270, faces +Z, ZERO dot-eye spheres
  // ==========================================================================
  registerMesh('npc_aldric_head', () => {
    const g = builder();
    const eyePit = (a) => {
      const d = angOffFront(a);
      return Math.exp(-Math.pow(Math.abs(d) - 0.35, 2) * 28.0);
    };

    // Thin aged neck with tendon ridges
    g.addLoft([
      { y: -0.022, rx: 0.056, rz: 0.056, oz: -0.002 },
      { y: 0.026,  rx: 0.046, rz: 0.048, oz: 0.006, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.08 },
      { y: 0.076,  rx: 0.048, rz: 0.052, oz: 0.012 }
    ], 18, 1, { capBot: true });

    // Gaunt aged cranium with hollowed cheeks & deeply recessed orbital sockets
    g.addLoft([
      { y: 0.048, rx: 0.024, rz: 0.030, oz: 0.060 },
      { y: 0.070, rx: 0.048, rz: 0.062, oz: 0.040 },
      { y: 0.092, rx: 0.062, rz: 0.080, oz: 0.026, mod: (a) => 1 - Math.pow(Math.abs(Math.cos(a)), 2) * 0.09 }, // gaunt cheek hollow
      { y: 0.114, rx: 0.072, rz: 0.092, oz: 0.018, mod: (a) => 1 - Math.pow(Math.abs(Math.cos(a)), 2) * 0.11 }, // deep sub-malar hollow
      { y: 0.132, rx: 0.088, rz: 0.106, oz: 0.012, mod: (a) => 1 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.13 - eyePit(a) * 0.08 }, // prominent sharp elder cheekbones
      { y: 0.145, rx: 0.086, rz: 0.106, oz: 0.007, mod: (a) => 1 - eyePit(a) * 0.34 + Math.exp(-Math.pow(angOffFront(a), 2) * 44) * 0.06 }, // deeply shadowed orbital sockets!
      { y: 0.156, rx: 0.086, rz: 0.108, oz: 0.006, mod: (a) => 1 - eyePit(a) * 0.35 + Math.exp(-Math.pow(angOffFront(a), 2) * 44) * 0.07 },
      { y: 0.172, rx: 0.091, rz: 0.114, oz: 0.007, mod: (a) => 1 + Math.pow(frontFactor(a), 3) * 0.16 }, // stern furrowed brow ridge
      { y: 0.194, rx: 0.088, rz: 0.110, oz: 0.001 },
      { y: 0.222, rx: 0.084, rz: 0.104, oz: -0.005 },
      { y: 0.252, rx: 0.062, rz: 0.080, oz: -0.009 },
      { y: 0.268, rx: 0.026, rz: 0.034, oz: -0.010 }
    ], 30, 1, { capBot: true, capTop: true });

    // Stern long furrowed eyebrows & shaded eyelid shelves (NO dot eyes!)
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.016, 0.153, 0.088, 0.0042],
        [s * 0.032, 0.157, 0.091, 0.0046],
        [s * 0.050, 0.151, 0.082, 0.0038]
      ], 5, true, true);
      g.addTube([
        [s * 0.007, 0.168, 0.114, 0.0095],
        [s * 0.034, 0.176, 0.112, 0.0092],
        [s * 0.060, 0.166, 0.096, 0.0074]
      ], 6, true, true);
      // Deep aged nasolabial lines
      g.addTube([
        [s * 0.016, 0.122, 0.112, 0.0045],
        [s * 0.034, 0.104, 0.106, 0.0040],
        [s * 0.042, 0.082, 0.096, 0.0036]
      ], 5, true, true);
    }

    // Prominent aquiline elder nose
    g.addTube([
      [0, 0.168, 0.106, 0.010],
      [0, 0.145, 0.124, 0.0115],
      [0, 0.120, 0.132, 0.0105],
      [0, 0.108, 0.122, 0.0085]
    ], 7, true, true);
    for (const s of [-1, 1]) g.addSphere(s * 0.010, 0.116, 0.116, 0.0072, 0.0068, 0.008, 6, 4);

    // Drooping wise elder mustache
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.004, 0.105, 0.114, 0.012],
        [s * 0.026, 0.096, 0.110, 0.013],
        [s * 0.048, 0.072, 0.098, 0.012],
        [s * 0.056, 0.034, 0.088, 0.008]
      ], 6, true, true);
    }

    // Long flowing sculpted layered elder beard cascading down chest (y = 0.09..-0.18)
    g.addLoft([
      { y: -0.172, rx: 0.024, rz: 0.018, oz: 0.088 },
      { y: -0.120, rx: 0.046, rz: 0.032, oz: 0.088, mod: (a) => 1 + Math.cos(a * 6) * 0.12 },
      { y: -0.052, rx: 0.068, rz: 0.046, oz: 0.082, mod: (a) => 1 + Math.cos(a * 8) * 0.09 },
      { y: 0.020,  rx: 0.082, rz: 0.060, oz: 0.068, mod: (a) => 1 + Math.sin(a * 9) * 0.07 },
      { y: 0.082,  rx: 0.088, rz: 0.074, oz: 0.040 }
    ], 18, 1, { capBot: true, capTop: true });
    // Flowing lateral beard locks framing face
    for (const s of [-1, 1]) {
      g.addTube([
        [s * 0.074, 0.118, 0.046, 0.018],
        [s * 0.078, 0.064, 0.064, 0.020],
        [s * 0.066, -0.012, 0.078, 0.018],
        [s * 0.046, -0.094, 0.084, 0.014],
        [s * 0.030, -0.148, 0.084, 0.007]
      ], 6, true, true);
    }
    // Central braided lock with ornamental gold bead
    addBraid(g, [
      [0.0, 0.056, 0.108],
      [0.0, -0.018, 0.114],
      [0.0, -0.104, 0.108],
      [0.0, -0.180, 0.098]
    ], 0.017, 7);

    // Draped scholar hood / coif with ornamental forehead trim
    g.addCurvedShell(14, 18, (u, v) => {
      const a = -PI * 0.75 + u * PI * 1.50;
      const drape = Math.sin(v * PI);
      const fold = Math.sin(u * PI * 7.0) * 0.008 * v;
      const rX = (0.112 + drape * 0.026) * (1 - Math.pow(v, 2.4) * 0.52) + fold;
      const rZ = (0.122 + drape * 0.032) * (1 - Math.pow(v, 2.4) * 0.22);
      const x = Math.sin(a) * rX;
      const y = 0.050 + Math.pow(Math.cos(a * 0.62), 1.3) * 0.178 * (1 - v * 0.26) + Math.sin(v * PI) * 0.048 - v * 0.035;
      const z = Math.cos(a) * -rZ - v * 0.112 + 0.014;
      return [x, y + 0.068, z];
    }, 0.014, 1, false);
    // Ornamental embroidered front coif trim band around brow & cheeks
    g.addTube([
      [-0.104, 0.046, 0.032, 0.016],
      [-0.112, 0.136, 0.062, 0.018],
      [-0.090, 0.220, 0.092, 0.019],
      [-0.042, 0.262, 0.102, 0.020],
      [0.0,    0.274, 0.106, 0.021],
      [0.042,  0.262, 0.102, 0.020],
      [0.090,  0.220, 0.092, 0.019],
      [0.112,  0.136, 0.062, 0.018],
      [0.104,  0.046, 0.032, 0.016]
    ], 7, true, true);
    // Forehead gilded scholar medallion clasp on hood rim
    addBezelGem(g, 0, 0.244, 0.114, 0.016, 0.020, 0.010, 8);
    // Layered hood collar wrap at neck base
    g.addLoft([
      { y: -0.020, rx: 0.132, rz: 0.118, oz: -0.018, mod: (a) => 1 + Math.cos(a * 10) * 0.03 },
      { y: 0.024,  rx: 0.114, rz: 0.108, oz: -0.016 },
      { y: 0.066,  rx: 0.098, rz: 0.098, oz: -0.012 }
    ], 22, 1);

    return g.build();
  });

  // ==========================================================================
  // 8. hero_warrior_crest_belt — D2R War-Belt, Skull Buckle, Hip Plates & Fang Collar
  // Matches torso_armored spine pivot (0,0,0): waist cylinder r=0.160, chest y=0.35..0.45
  // ==========================================================================
  registerMesh('hero_warrior_crest_belt', () => {
    const g = builder();

    // Heavy riveted steel-and-gold war-belt (y = -0.05..+0.06, clears torso_armored r=0.160)
    g.addLoft([
      { y: -0.048, rx: 0.178, rz: 0.174 },
      { y: -0.018, rx: 0.173, rz: 0.170 },
      { y: 0.026,  rx: 0.171, rz: 0.168 },
      { y: 0.056,  rx: 0.175, rz: 0.172 }
    ], 28, 1);
    // Upper & lower raised gilded trim borders
    addHorizTorus(g, 0, 0.054, 0, 0.174, 0.010, 28, 6, 1, 0.985);
    addHorizTorus(g, 0, -0.046, 0, 0.177, 0.010, 28, 6, 1, 0.985);
    // Ring of heavy forged rivets between borders
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      if (Math.sin(a) > 0.84) continue;
      addRivet(g, Math.cos(a) * 0.177, 0.005, Math.sin(a) * 0.173, 0.010);
    }

    // Massive sculpted crest / skull-embossed hexagonal buckle plate at front (+Z)
    const bk = g.vertCount();
    addOrientedCyl(g, 0, 0.004, 0.184, 0.072, 0.064, 0.032, 6, HALF_PI, 0, 0, true);
    addOrientedCyl(g, 0, 0.004, 0.194, 0.056, 0.048, 0.020, 6, HALF_PI, 0, 0, true);
    // Embossed stylized skull relief crest inside hexagonal frame
    g.addSphere(0, 0.016, 0.208, 0.026, 0.028, 0.018, 10, 7);
    g.addBoxBevel(0, -0.012, 0.208, 0.026, 0.020, 0.018, 0.005, 1);
    for (const sx of [-1, 1]) {
      // Sculpted skull brow & cheekbones
      g.addRotBoxBevel(sx * 0.016, 0.004, 0.214, 0.014, 0.012, 0.010, 0.003, 0, 0, sx * -0.25, 1);
    }
    // Corner studs on hexagonal buckle
    for (let c = 0; c < 6; c++) {
      const a = (c / 6) * TAU + PI / 6;
      addRivet(g, Math.cos(a) * 0.058, 0.004 + Math.sin(a) * 0.058, 0.202, 0.0075);
    }
    void bk;

    // Twin hanging iron-linked chain & embossed seal pendants draping front-thighs
    for (const s of [-1, 1]) {
      // Anchor ring below belt flank
      const ar = g.vertCount();
      g.addTorus(0, 0, 0, 0.018, 0.005, 10, 5);
      g.transformSince(ar, s * 0.098, -0.046, 0.156, 0, s * -0.45, 0, 1, 1, 1);
      // 4 interlocking oval chain links
      for (let k = 0; k < 4; k++) {
        const lk = g.vertCount();
        g.addTorus(0, 0, 0, 0.016, 0.0045, 10, 4);
        const ry = k % 2 === 0 ? 0.35 : HALF_PI + 0.35;
        g.transformSince(lk, s * (0.098 + k * 0.006), -0.072 - k * 0.024, 0.158 + k * 0.004, 0, ry, 0, 0.85, 1.15, 1);
      }
      // Hanging octagonal war-seal pendant
      addOrientedCyl(g, s * 0.122, -0.184, 0.174, 0.028, 0.024, 0.014, 8, HALF_PI, s * -0.35, 0, true, 8, 0.003);
      addRivet(g, s * 0.124, -0.184, 0.184, 0.010);
    }

    // Flared spiked side hip plates (cleanly wrapping outer hip contours)
    for (const s of [-1, 1]) {
      g.addCurvedShell(6, 7, (u, v) => {
        const z = (u - 0.5) * (0.188 + v * 0.036);
        const bow = Math.cos((u - 0.5) * 2.2) * 0.026;
        const flare = v * 0.036;
        const y = -0.028 - v * 0.145;
        return [s * (0.176 + bow + flare), y, z];
      }, 0.015, 1, s < 0);
      // Twin projecting forged hip spikes per side
      for (const zs of [-0.048, 0.048]) {
        g.addTube([
          [s * 0.212, -0.096, zs, 0.016],
          [s * 0.246, -0.106, zs * 1.12, 0.010],
          [s * 0.268, -0.118, zs * 1.20, 0.003]
        ], 6, true, true);
      }
    }

    // Badass upper-chest predator-fang trophy collar (inspired by 09_d2r_campfire_warrior_armor.png!)
    // Curved braided leather & iron mounting band arching cleanly outside torso_armored chest (y = 0.41..0.48)
    const collarPts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const a = -1.28 + t * 2.56; // front chest arc
      const rx = 0.205, rz = 0.188;
      const x = Math.sin(a) * rx;
      const z = Math.cos(a) * rz + 0.008;
      const y = 0.456 - Math.cos(a) * 0.014;
      collarPts.push([x, y, z, 0.015]);
    }
    g.addTube(collarPts, 7, true, true);

    // 9 curved sculpted predator fangs hanging cleanly over upper chest armor
    const fangCount = 9;
    for (let i = 0; i < fangCount; i++) {
      const t = (i / (fangCount - 1)) * 2 - 1; // -1 .. +1
      const a = t * 1.06;
      const bx = Math.sin(a) * 0.206;
      const bz = Math.cos(a) * 0.194 + 0.006;
      const by = 0.452 - Math.cos(a) * 0.012;
      const len = 0.088 - Math.abs(t) * 0.028; // longest hero tusks in center!
      const nx = Math.sin(a), nz = Math.cos(a);
      // Small bronze collar socket cap around fang root
      g.addSphere(bx, by - 0.004, bz, 0.014, 0.013, 0.014, 7, 5);
      addCurvedFang(g, [
        [bx, by - 0.006, bz, 0.0115 - Math.abs(t) * 0.002],
        [bx + nx * 0.016, by - len * 0.42, bz + nz * 0.016, 0.0088 - Math.abs(t) * 0.0018],
        [bx + nx * 0.024, by - len * 0.78, bz + nz * 0.018, 0.0052],
        [bx + nx * 0.020, by - len * 1.06, bz + nz * 0.008, 0.0022]
      ], 6);
    }

    return g.build();
  });

  // ==========================================================================
  // 9. hero_mage_collar_gold — D2R Sorceress Hammered Gold Egyptian Pectoral Collar
  // Matches torso_mage spine pivot (0,0,0): upper chest/collar y = 0.28..0.47
  // Inspired directly by 15_d2r_sorceress_closeup.png
  // ==========================================================================
  registerMesh('hero_mage_collar_gold', () => {
    const g = builder();

    // Multi-tiered curved hammered gold broad collar wrapping neck & collarbones
    // Built as a closed solid curved shell spanning 360 deg around neck (deeper in front +Z!)
    g.addCurvedShell(8, 36, (u, v) => {
      const a = u * TAU; // 0=+X, PI/2=+Z front
      const front = Math.max(0, Math.sin(a));
      const back = Math.max(0, -Math.sin(a));
      // Inner neck radius (v=0) flares cleanly out to broad pectoral edge (v=1)
      const rInX = 0.072, rInZ = 0.070;
      const rOutX = 0.204 + front * 0.010;
      const rOutZ = 0.128 + front * 0.032 + back * 0.006;
      const rx = rInX + (rOutX - rInX) * v;
      const rz = rInZ + (rOutZ - rInZ) * v;
      // Graceful bowl curve sitting above sweetheart bodice (front dips to y = 0.305)
      const yTop = 0.464 - front * 0.008;
      const yBot = 0.352 - Math.pow(front, 1.4) * 0.056 - back * 0.018;
      const arch = Math.sin(v * PI) * 0.014;
      const y = yTop + (yBot - yTop) * v + arch;
      return [Math.cos(a) * rx, y, Math.sin(a) * rz];
    }, 0.010, 1, false);

    // Raised gilded inner neck ring & mid concentric divider rib
    g.addTube((() => {
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * TAU;
        pts.push([Math.cos(a) * 0.074, 0.464 - Math.max(0, Math.sin(a)) * 0.008, Math.sin(a) * 0.072, 0.0085]);
      }
      return pts;
    })(), 6, false, false);

    g.addTube((() => {
      const pts = [];
      for (let i = 0; i <= 28; i++) {
        const a = (i / 28) * TAU;
        const front = Math.max(0, Math.sin(a));
        const back = Math.max(0, -Math.sin(a));
        const rx = 0.132 + front * 0.005;
        const rz = 0.098 + front * 0.018 + back * 0.003;
        const y = 0.418 - Math.pow(front, 1.3) * 0.036 - back * 0.010;
        pts.push([Math.cos(a) * rx, y, Math.sin(a) * rz, 0.0065]);
      }
      return pts;
    })(), 5, false, false);

    // 18 radiating fluted sunburst gold bars across front, sides & back
    const barCount = 18;
    for (let i = 0; i < barCount; i++) {
      const a = (i / barCount) * TAU;
      const front = Math.max(0, Math.sin(a));
      const back = Math.max(0, -Math.sin(a));
      const ca = Math.cos(a), sa = Math.sin(a);
      const rInX = 0.080, rInZ = 0.078;
      const rOutX = 0.200 + front * 0.008;
      const rOutZ = 0.126 + front * 0.030 + back * 0.006;
      const yTop = 0.462 - front * 0.008;
      const yBot = 0.354 - Math.pow(front, 1.4) * 0.054 - back * 0.018;
      g.addTube([
        [ca * rInX, yTop + 0.004, sa * rInZ, 0.0065],
        [ca * ((rInX + rOutX) * 0.5), (yTop + yBot) * 0.5 + 0.016, sa * ((rInZ + rOutZ) * 0.5), 0.0080],
        [ca * rOutX, yBot + 0.004, sa * rOutZ, 0.0065]
      ], 5, true, true);
    }

    // Embossed beaded scalloped outer rim (30 gold beads wrapping outer perimeter)
    const beadCount = 30;
    for (let i = 0; i < beadCount; i++) {
      const a = (i / beadCount) * TAU;
      const front = Math.max(0, Math.sin(a));
      const back = Math.max(0, -Math.sin(a));
      const rx = 0.208 + front * 0.012;
      const rz = 0.132 + front * 0.034 + back * 0.008;
      const y = 0.350 - Math.pow(front, 1.4) * 0.058 - back * 0.018 + (i % 2) * 0.003;
      g.addSphere(Math.cos(a) * rx, y, Math.sin(a) * rz, 0.010, 0.012, 0.010, 7, 5);
    }

    // Central bezel-set faceted crimson gemstone medallion at front sternum (+Z)
    addBezelGem(g, 0, 0.326, 0.164, 0.022, 0.028, 0.014, 10);
    // Flanking tiny accent drop gems
    for (const s of [-1, 1]) {
      addBezelGem(g, s * 0.056, 0.336, 0.156, 0.011, 0.014, 0.008, 8);
    }

    // Delicate layered dark-gold upturned shoulder-cap flanges (matching Sorceress silhouette!)
    for (const s of [-1, 1]) {
      g.addCurvedShell(4, 6, (u, v) => {
        const z = (u - 0.5) * (0.145 - v * 0.048);
        const flare = Math.pow(v, 1.1) * 0.068;
        const lift = Math.sin(v * PI * 0.85) * 0.018 + (1 - v) * 0.010;
        const bow = Math.cos((u - 0.5) * 2.2) * 0.012;
        return [s * (0.184 + flare), 0.376 + lift - v * 0.022 + bow, z];
      }, 0.008, 1, s < 0);
      // Lower secondary flange tier
      g.addCurvedShell(3, 5, (u, v) => {
        const z = (u - 0.5) * (0.122 - v * 0.040);
        const flare = Math.pow(v, 1.1) * 0.054;
        return [s * (0.194 + flare), 0.352 - v * 0.018, z];
      }, 0.007, 1, s < 0);
    }

    return g.build();
  });

  // ==========================================================================
  // 10. hero_archer_hood_mantle — Ragged Ranger Mantle, Cowl Collar & Bandolier
  // Matches torso_archer spine pivot (0,0,0), y = 0.02..0.54, faces +Z
  // ==========================================================================
  registerMesh('hero_archer_hood_mantle', () => {
    const g = builder();

    // Layered ragged ranger shoulder mantle / short capelet (cleanly outside torso_archer!)
    g.addCurvedShell(9, 24, (u, v) => {
      // Open V-front gap so laced jerkin & chest bandolier stay visible
      const a = -PI * 0.80 + u * PI * 1.60; // u=0 front-left, 0.5 back, 1 front-right
      const jagged = Math.sin(u * PI * 15.0) * 0.026 * v + Math.cos(u * PI * 9.0) * 0.016 * v;
      const rx = 0.148 + v * 0.128 + jagged * 0.45;
      const rz = 0.118 + v * 0.088 + jagged * 0.45;
      const x = Math.sin(a) * rx;
      const z = -Math.cos(a) * rz - v * 0.018;
      // Shorter over chest, longer ragged tail down back (-Z)
      const backDrop = Math.pow(Math.max(0, Math.cos(a)), 1.2) * 0.115 * v;
      const y = 0.512 - v * 0.215 - backDrop - Math.abs(jagged) * 0.8;
      return [x, y, z];
    }, 0.013, 1, false);

    // Sculpted fur-and-leather edge tufts trimming outer mantle hem
    const tuftCount = 14;
    for (let i = 0; i < tuftCount; i++) {
      const u = (i + 0.5) / tuftCount;
      const a = -PI * 0.78 + u * PI * 1.56;
      const rX = 0.264, rZ = 0.198;
      const bx = Math.sin(a) * rX;
      const bz = -Math.cos(a) * rZ - 0.018;
      const drop = 0.068 + Math.max(0, Math.cos(a)) * 0.062 + (i % 2) * 0.024;
      const by = 0.305 - Math.max(0, Math.cos(a)) * 0.095;
      g.addTube([
        [bx * 0.90, by + 0.048, bz * 0.90, 0.022],
        [bx * 1.02, by, bz * 1.02, 0.024],
        [bx * 1.05, by - drop, bz * 1.06, 0.008]
      ], 5, true, true);
    }

    // Folded cowl-down hood collar gathered thickly at the nape (-Z, y = 0.44..0.54)
    g.addCurvedShell(8, 16, (u, v) => {
      const a = -PI * 0.62 + u * PI * 1.24; // wraps nape & shoulders
      const fold = Math.sin(v * PI * 3.0) * 0.016;
      const rx = 0.118 + v * 0.062 + fold * 0.35;
      const rz = 0.104 + v * 0.072;
      const x = Math.sin(a) * rx;
      const z = -Math.cos(a) * rz - Math.sin(v * PI) * 0.046;
      const y = 0.538 - v * 0.095 + fold * 0.55;
      return [x, y, z];
    }, 0.016, 1, false);
    // Thick gathered cowl roll rim framing nape
    g.addTube([
      [-0.124, 0.496, 0.064, 0.019],
      [-0.136, 0.514, -0.022, 0.024],
      [-0.088, 0.526, -0.114, 0.028],
      [0.0,    0.530, -0.136, 0.030],
      [0.088,  0.526, -0.114, 0.028],
      [0.136,  0.514, -0.022, 0.024],
      [0.124,  0.496, 0.064, 0.019]
    ], 7, true, true);

    // Heavy diagonal crossed chest bandolier (right shoulder -> left hip + opposite strap!)
    g.addTube([
      [-0.158, 0.496,  0.108, 0.020],
      [-0.082, 0.358,  0.168, 0.021],
      [0.014,  0.214,  0.172, 0.021],
      [0.106,  0.090,  0.152, 0.020],
      [0.162,  0.024,  0.102, 0.019],
      [0.162,  0.042, -0.072, 0.019],
      [0.082,  0.176, -0.146, 0.020],
      [-0.026, 0.332, -0.166, 0.020],
      [-0.128, 0.456, -0.128, 0.020],
      [-0.158, 0.496,  0.108, 0.020]
    ], 6, false, false);

    // Secondary crossed quiver strap running opposite diagonal
    g.addTube([
      [0.156,  0.494,  0.106, 0.016],
      [0.076,  0.348,  0.164, 0.016],
      [-0.020, 0.204,  0.166, 0.016],
      [-0.112, 0.082,  0.146, 0.016],
      [-0.162, 0.026,  0.092, 0.016]
    ], 6, true, true);

    // Brass buckles & quiver ring clasp on bandolier intersections
    addBuckle(g, 0.002, 0.228, 0.188, 0.056, 0.052, 0.022, -0.08, 0.02, 0.42);
    // Quiver brass D-ring clasp on left shoulder front
    const qr = g.vertCount();
    g.addTorus(0, 0, 0, 0.028, 0.007, 14, 5);
    g.transformSince(qr, -0.116, 0.418, 0.156, -0.18, -0.45, 0, 1, 1, 1);
    addBuckle(g, 0.108, 0.402, 0.154, 0.042, 0.040, 0.018, -0.16, 0.42, -0.45);

    // 3 strapped throwing knives & corked poison vials across front chest bandolier
    const knifeSlots = [
      { x: -0.068, y: 0.342, z: 0.184, rz: 0.62 },
      { x: -0.036, y: 0.288, z: 0.188, rz: 0.62 },
      { x:  0.068, y: 0.156, z: 0.180, rz: 0.62 }
    ];
    for (let k = 0; k < knifeSlots.length; k++) {
      const ks = knifeSlots[k];
      const s = g.vertCount();
      // Wrapped leather throwing-knife grip + pommel ring + slim tapered steel blade in sheath
      g.addCylinder(0, 0.032, 0, 0.009, 0.011, 0.062, 8, true);
      g.addTorus(0, 0.070, 0, 0.012, 0.0035, 10, 4);
      g.addBoxBevel(0, 0.0, 0, 0.030, 0.010, 0.012, 0.002, 1);
      g.addCylinder(0, -0.034, 0, 0.005, 0.012, 0.062, 6, true);
      g.transformSince(s, ks.x, ks.y, ks.z, -0.12, 0.08, ks.rz, 1, 1, 1);
    }
    // Paired tiny poison vials tucked along opposite strap
    addPotionVial(g, 0.084, 0.318, 0.180, 0.72, -0.12, 0.18, -0.52);
    addPotionVial(g, 0.048, 0.272, 0.186, 0.72, -0.12, 0.18, -0.52);

    return g.build();
  });

})(typeof window !== 'undefined' ? window : globalThis);
