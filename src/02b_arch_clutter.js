// ============================================================================
// SANCTUM OF ASH — Pass 2B: High-Poly Sculpted Gothic Architecture,
// Storytelling Clutter & Campfire Title-Screen Ruins
// Every recipe returns a mesh from SOA.Meshes.GeomBuilder, grounded at y = 0
// and centred in X/Z. Recipes are registered through SOA.Meshes.register()
// when available, otherwise parked in SOA._extraMeshRecipes for build wiring.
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
    if (!GB) throw new Error('02b_arch_clutter.js requires SOA.Meshes.GeomBuilder (load 02_meshes.js first)');
    return new GB();
  }

  // --------------------------------------------------------------------------
  // Deterministic PRNG + general sculpting helpers
  // --------------------------------------------------------------------------
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Rotate a local (x, z) pair around Y by angle a; local +X becomes radial direction.
  function rotXZ(x, z, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return [x * c - z * s, x * s + z * c];
  }

  // Shift every vertex added since `start` (vertex index) in Y so the lowest
  // vertex rests on floorY + sink. Returns the shift applied.
  function settleSince(g, start, floorY, sink) {
    let minY = Infinity;
    const from = start * 3 + 1;
    for (let i = from; i < g.pos.length; i += 3) if (g.pos[i] < minY) minY = g.pos[i];
    const dy = (floorY === undefined ? 0 : floorY) + (sink || 0) - minY;
    for (let i = from; i < g.pos.length; i += 3) g.pos[i] += dy;
    return dy;
  }

  // Clamp all vertices to the ground plane (flattens the lowest sunk faces onto y = floorY).
  function clampGround(g, floorY) {
    const fy = floorY || 0;
    for (let i = 1; i < g.pos.length; i += 3) if (g.pos[i] < fy) g.pos[i] = fy;
  }

  // Translate every vertex added since `start` so the XZ bounding box is centred on 0.
  function recenterXZ(g, start) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = start * 3; i < g.pos.length; i += 3) {
      if (g.pos[i] < minX) minX = g.pos[i];
      if (g.pos[i] > maxX) maxX = g.pos[i];
      if (g.pos[i + 2] < minZ) minZ = g.pos[i + 2];
      if (g.pos[i + 2] > maxZ) maxZ = g.pos[i + 2];
    }
    const dx = -(minX + maxX) * 0.5, dz = -(minZ + maxZ) * 0.5;
    for (let i = start * 3; i < g.pos.length; i += 3) {
      g.pos[i] += dx;
      g.pos[i + 2] += dz;
    }
    return [dx, dz];
  }

  // Catmull-Rom smoothing of a tube control path [[x, y, z, r], ...]; radius is
  // linearly interpolated so tips never overshoot below zero.
  function sampleTube(ctrl, subdiv) {
    const n = ctrl.length;
    if (n < 2) return ctrl.slice();
    const sub = Math.max(1, subdiv || 3);
    const out = [];
    for (let i = 0; i < n - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i];
      const p2 = ctrl[i + 1], p3 = ctrl[Math.min(n - 1, i + 2)];
      const steps = (i === n - 2) ? sub + 1 : sub;
      for (let k = 0; k < steps; k++) {
        const u = k / sub, u2 = u * u, u3 = u2 * u;
        const h00 = -0.5 * u3 + u2 - 0.5 * u;
        const h10 = 1.5 * u3 - 2.5 * u2 + 1;
        const h01 = -1.5 * u3 + 2 * u2 + 0.5 * u;
        const h11 = 0.5 * u3 - 0.5 * u2;
        const r = Math.max(0.002, p1[3] + (p2[3] - p1[3]) * u);
        out.push([
          h00 * p0[0] + h10 * p1[0] + h01 * p2[0] + h11 * p3[0],
          h00 * p0[1] + h10 * p1[1] + h01 * p2[1] + h11 * p3[1],
          h00 * p0[2] + h10 * p1[2] + h01 * p2[2] + h11 * p3[2],
          r
        ]);
      }
    }
    return out;
  }

  // Add small organic sinuous wobble to interior samples of a path (keeps endpoints fixed).
  function wobblePath(pts, amp, phase, freq) {
    const n = pts.length;
    if (n < 3 || !amp) return pts;
    const f = freq || 2.1;
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const env = Math.sin(t * PI);
      const p = pts[i];
      out.push([
        p[0] + Math.sin(t * PI * 2 * f + phase) * amp * env,
        p[1] + Math.cos(t * PI * 2 * f * 0.83 + phase * 1.7) * amp * 0.55 * env,
        p[2] + Math.cos(t * PI * 2 * f + phase * 0.6 + 1.1) * amp * env,
        p[3]
      ]);
    }
    return out;
  }

  // Smooth, optionally gnarled tube from a few sculpted control points.
  function addGnarledTube(g, ctrl, subdiv, segs, amp, phase, capStart, capEnd, uvScale, freq) {
    let pts = sampleTube(ctrl, subdiv);
    if (amp) pts = wobblePath(pts, amp, phase || 0, freq);
    g.addTube(pts, segs, capStart !== false, capEnd !== false, uvScale || 1);
    return pts;
  }

  // Straight (optionally tapered) beam from p0 to p1. w = cross-section width in
  // the horizontal perpendicular, h = second cross-section dimension.
  function addBeam(g, p0, p1, w, h, bev, uvs, taper) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-5) return;
    const hz = Math.hypot(dx, dz);
    const s = g.vertCount();
    if (taper) g.addBox(0, L * 0.5, 0, w, L, h, uvs || 1, taper[0], taper[1]);
    else g.addBoxBevel(0, L * 0.5, 0, w, L, h, bev === undefined ? 0.018 : bev, uvs || 1);
    g.transformSince(s, p0[0], p0[1], p0[2], Math.atan2(hz, dy), Math.atan2(dx, dz), 0, 1, 1, 1);
  }

  // Lathe around the vertical axis at an offset (x, y, z).
  function addLatheAt(g, profile, segs, x, y, z, us) {
    const s = g.vertCount();
    g.addLathe(profile, segs, us === undefined ? 1 : us);
    if (x || y || z) g.transformSince(s, x || 0, y || 0, z || 0, 0, 0, 0, 1, 1, 1);
  }

  // Horizontal iron hoop / collar (torus rotated to wrap around the Y axis).
  // sx / sz allow elliptical hoops in the XZ plane.
  function addHoop(g, x, y, z, majorR, minorR, majorSegs, minorSegs, sx, sz) {
    const s = g.vertCount();
    g.addTorus(0, 0, 0, majorR, minorR, majorSegs || 18, minorSegs || 6);
    g.transformSince(s, x, y, z, HALF_PI, 0, 0, sx === undefined ? 1 : sx, sz === undefined ? 1 : sz, 1);
  }

  // Vertical free ring (stays in the XY plane, facing Z) at a position.
  function addVHoops(g, x, y, z, majorR, minorR, majorSegs, minorSegs, ry) {
    const s = g.vertCount();
    g.addTorus(0, 0, 0, majorR, minorR, majorSegs || 16, minorSegs || 6);
    g.transformSince(s, x, y, z, 0, ry || 0, 0, 1, 1, 1);
  }

  // Rivet / stud / small ball.
  function addStud(g, x, y, z, r, segs, rings) {
    g.addSphere(x, y, z, r, r, r, segs || 6, rings || 4);
  }

  // Arch chain of interlocking torus links between two points. Plane of each
  // link alternates between XY and ZY so the chain reads as interlocking rings.
  function addChain(g, top, bot, scale, thick, jitter, rng) {
    const dx = bot[0] - top[0], dy = bot[1] - top[1], dz = bot[2] - top[2];
    const dist = Math.hypot(dx, dy, dz);
    const sc = scale || 1;
    const pitch = dist / Math.max(1, Math.round(dist / (0.118 * sc)));
    const n = Math.max(1, Math.round(dist / (0.118 * sc)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const s = g.vertCount();
      g.addTorus(0, 0, 0, 0.046, thick || 0.014, 12, 5);
      const j = jitter || 0;
      const jx = j && rng ? (rng() - 0.5) * j : 0;
      const jz = j && rng ? (rng() - 0.5) * j : 0;
      g.transformSince(s, top[0] + dx * t + jx, top[1] + dy * t, top[2] + dz * t + jz,
        j && rng ? (rng() - 0.5) * 0.18 : 0,
        (i % 2 ? HALF_PI : 0) + (j && rng ? (rng() - 0.5) * 0.25 : 0),
        j && rng ? (rng() - 0.5) * 0.15 : 0,
        0.90 * sc, 1.62 * sc, 0.95 * sc);
    }
  }

  // Point on a pointed (Gothic) arch arc. `halfSpan` & `springY` locate the
  // springing line relative to the arch centre-line; R is the arc radius.
  // side -1 = left arc, +1 = right arc; t = 0 at the springing, 1 at the apex.
  function archPt(halfSpan, R, springY, side, t) {
    const c = R - halfSpan;
    const thApex = Math.acos(-c / R);
    const th = PI + (thApex - PI) * t;
    const lx = c + R * Math.cos(th);
    const ly = R * Math.sin(th);
    return {
      x: -side * lx,
      y: springY + ly,
      rx: -side * Math.cos(th),
      ry: Math.sin(th)
    };
  }

  function archApexY(halfSpan, R, springY) {
    const c = R - halfSpan;
    return springY + Math.sqrt(Math.max(0, R * R - c * c));
  }

  // Order of radial bevelled voussoir blocks following a pointed arch.
  // ax = arch centre X in world space. `halfSpan` is derived from R and the
  // fixed centre offset c: pass halfSpan = R - c.
  function addPointedVoussoirs(g, ax, springY, halfSpan, R, radial, depth, z, n, opts) {
    const o = opts || {};
    const sides = o.sides || [-1, 1];
    const c = R - halfSpan;
    const thA = Math.acos(-c / R);
    const arcLen = R * (PI - thA) / n;
    const w = o.w || arcLen * 1.06;
    const t0 = o.t0 === undefined ? 0 : o.t0;
    const t1 = o.t1 === undefined ? 1 : o.t1;
    const count = o.count || n;
    for (const side of sides) {
      for (let i = 0; i < count; i++) {
        const t = t0 + ((i + 0.5) / count) * (t1 - t0);
        const p = archPt(halfSpan, R, springY, side, t);
        const off = o.radialOff || 0;
        const cx = ax + p.x + p.rx * (radial * 0.5 + off);
        const cy = p.y + p.ry * (radial * 0.5 + off);
        const rz = Math.atan2(p.ry, p.rx) - HALF_PI + (o.rzBias || 0);
        g.addRotBoxBevel(cx, cy, z, w, radial, depth, o.bev === undefined ? 0.026 : o.bev, 0, 0, rz, o.us || 0.62);
        if (o.crocket) {
          const k = radial + off;
          addStud(g, ax + p.x + p.rx * k, p.y + p.ry * k, z, o.crocket, 7, 4);
        }
      }
    }
  }

  // Polyline points along an arch arc (for roll mouldings / hood moulds).
  function archArcPts(ax, halfSpan, R, springY, side, t0, t1, n, z, tubeR) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = t0 + (t1 - t0) * (i / n);
      const p = archPt(halfSpan, R, springY, side, t);
      pts.push([ax + p.x, p.y, z, tubeR]);
    }
    return pts;
  }

  // ==========================================================================
  // 1) candelabra_cluster — Wrought-iron Cathedral floor candelabra, 13 candles
  // ==========================================================================
  function meshCandelabraCluster() {
    const g = builder();
    const rng = makeRng(0x51A7);

    // ---- sculpted wax candle with melted crater, wax puddles, drips & wick
    function addCandle(x, yBase, z, radius, height, seed) {
      // body lathe: pooled foot -> slightly waisted column -> melted rim -> crater pool
      const lathe = [
        [radius * 1.22, yBase - 0.003],
        [radius * 1.16, yBase + 0.005],
        [radius * 1.04, yBase + 0.028],
        [radius * 1.00, yBase + Math.min(0.07, height * 0.3)],
        [radius * 0.985, yBase + height * 0.62],
        [radius * 0.95, yBase + height - 0.022],
        [radius * 1.02, yBase + height - 0.008],
        [radius * 0.96, yBase + height + 0.002],
        [radius * 0.74, yBase + height - 0.003],
        [radius * 0.44, yBase + height - 0.020],
        [radius * 0.16, yBase + height - 0.025],
        [0.002, yBase + height - 0.024]
      ];
      const sl = g.vertCount();
      g.addLathe(lathe, 16, 1.1);
      g.transformSince(sl, x, 0, z, 0, seed * 1.7, 0, 1, 1, 1);
      // melted wax puddle lobes hugging the foot
      for (let i = 0; i < 3; i++) {
        const a = seed * 2.1 + i * (TAU / 3) + (rng() - 0.5) * 0.65;
        const pr = radius * (0.40 + rng() * 0.26);
        const px = x + Math.cos(a) * radius * 1.12, pz = z + Math.sin(a) * radius * 1.12;
        g.addSphere(px, yBase + 0.004, pz, pr, 0.011, pr, 8, 5);
      }
      // wax drips running down the side
      const nDrips = height > 0.2 ? 2 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2);
      for (let i = 0; i < nDrips; i++) {
        const a = seed * 1.9 + i * 2.25 + rng() * 0.7;
        const dx = Math.cos(a), dz = Math.sin(a);
        const len = Math.min(height * 0.55, 0.045 + rng() * 0.09);
        const y0 = yBase + height - 0.002;
        const rr = radius * 0.93;
        g.addTube([
          [x + dx * (rr + 0.004), y0, z + dz * (rr + 0.004), radius * 0.34],
          [x + dx * (rr + 0.008), y0 - len * 0.32, z + dz * (rr + 0.008), radius * 0.29],
          [x + dx * (rr + 0.011), y0 - len * 0.66, z + dz * (rr + 0.011), radius * 0.26],
          [x + dx * (rr + 0.009), y0 - len, z + dz * (rr + 0.009), radius * 0.34],
          [x + dx * (rr + 0.007), y0 - len - 0.007, z + dz * (rr + 0.007), radius * 0.12]
        ], 6, true, true, 1.2);
        // teardrop bead at the drip end
        g.addSphere(x + dx * (rr + 0.009), y0 - len - 0.004, z + dz * (rr + 0.009),
          radius * 0.42, radius * 0.60, radius * 0.42, 8, 5);
      }
      // wick: bent charred cord emerging from the molten pool
      const wTop = yBase + height - 0.018;
      g.addTube([
        [x, wTop, z, 0.0052],
        [x + 0.004, wTop + 0.013, z + 0.002, 0.0048],
        [x + 0.011, wTop + 0.026, z + 0.005, 0.0038]
      ], 5, true, true, 1);
    }

    // ---- ornate 3-footed scrolled iron tripod base (y = 0 .. 0.42)
    for (let k = 0; k < 3; k++) {
      const a = PI / 6 + k * TAU / 3;
      const P = (r, y) => { const q = rotXZ(r, 0, a); return [q[0], y, q[1]]; };

      // sweeping main leg from stem to floor paw
      const legCtrl = [
        P(0.050, 0.385), P(0.14, 0.35), P(0.25, 0.27), P(0.36, 0.165), P(0.455, 0.072)
      ].map((p, i) => [p[0], p[1], p[2], [0.038, 0.036, 0.033, 0.030, 0.027][i]]);
      g.addTube(sampleTube(legCtrl, 3), 8, true, true, 1.2);

      // toe volute scroll curling outward & up (spiral in the radial-vertical plane)
      const vc = [0.468, 0.118];
      const volPts = [];
      for (let i = 0; i <= 11; i++) {
        const f = i / 11;
        const ph = -HALF_PI + f * 1.62 * PI;
        const rad = 0.086 * (1 - f * 0.76);
        const r = vc[0] + Math.cos(ph) * rad, y = vc[1] + Math.sin(ph) * rad;
        const w = P(r, y);
        volPts.push([w[0], w[1], w[2], 0.026 - f * 0.010]);
      }
      g.addTube(volPts, 7, true, true, 1.2);
      addStud(g, volPts[11][0], volPts[11][1], volPts[11][2], 0.016, 7, 4);

      // grounded paw pad (low squashed forged foot)
      const paw = P(0.455, 0);
      g.addSphere(paw[0], 0.027, paw[2], 0.070, 0.027, 0.060, 10, 5);

      // upper counter-scroll brace knee
      const sc = P(0.238, 0.236);
      const kneePts = [];
      const kneeA = [
        [0.070, 0.560, 0.026], [0.155, 0.535, 0.025], [0.245, 0.475, 0.024],
        [0.315, 0.395, 0.023], [0.352, 0.305, 0.022]
      ];
      for (const [r, y, tr] of kneeA) { const w = P(r, y); kneePts.push([w[0], w[1], w[2], tr]); }
      // little curl under the knee
      for (let i = 1; i <= 6; i++) {
        const f = i / 6;
        const ph = -0.25 + f * 1.45 * PI;
        const rad = 0.070 * (1 - f * 0.72);
        const r = 0.292 + Math.cos(ph) * rad, y = 0.300 + Math.sin(ph) * rad;
        const w = P(r, y);
        kneePts.push([w[0], w[1], w[2], 0.021 - f * 0.007]);
      }
      g.addTube(sampleTube(kneePts, 2), 7, true, true, 1.2);
      // forged ball where the foot meets the stem
      const bal = P(0.088, 0.405);
      addStud(g, bal[0], bal[1], bal[2], 0.044, 10, 6);
      // leaf-like drop under the ball
      addStud(g, sc[0] * 0.8, 0.345, sc[2] * 0.8, 0.026, 7, 4);
    }

    // ---- stepped baluster collar + twisted fluted iron stem (y = 0.36 .. 1.42)
    addLatheAt(g, [
      [0.02, 0.355], [0.098, 0.355], [0.112, 0.375], [0.104, 0.398], [0.070, 0.418],
      [0.078, 0.438], [0.090, 0.452], [0.066, 0.468], [0.058, 0.482]
    ], 20, 0, 0, 0, 1.0);

    // twisted fluted lower shaft
    function addTwistedShaft(y0, y1, r0, r1, lobes, twist, amp, nRings) {
      const rings = [];
      for (let i = 0; i <= nRings; i++) {
        const t = i / nRings;
        const rad = r0 + (r1 - r0) * t + Math.sin(t * PI) * 0.006;
        const ph = twist * t;
        rings.push({
          y: y0 + (y1 - y0) * t, rx: rad, rz: rad,
          mod: (a) => 1 + amp * Math.sin(a * lobes + ph)
        });
      }
      g.addLoft(rings, 36, 0.95);
    }
    addTwistedShaft(0.50, 0.76, 0.064, 0.055, 10, 5.2, 0.095, 7);

    // decorative knop & collars
    addHoop(g, 0, 0.50, 0, 0.066, 0.016, 20, 6);
    addLatheAt(g, [
      [0.04, 0.752], [0.060, 0.762], [0.092, 0.785], [0.102, 0.802], [0.090, 0.820],
      [0.056, 0.838], [0.042, 0.852]
    ], 20, 0, 0, 0, 1.0);
    addHoop(g, 0, 0.80, 0, 0.098, 0.012, 20, 5);

    // opposite-twist fluted upper shaft
    addTwistedShaft(0.85, 1.02, 0.055, 0.060, 9, -4.2, 0.090, 5);
    addHoop(g, 0, 0.862, 0, 0.060, 0.013, 18, 5);
    addLatheAt(g, [
      [0.04, 1.012], [0.062, 1.022], [0.082, 1.040], [0.088, 1.056], [0.070, 1.074], [0.055, 1.088]
    ], 18, 0, 0, 0, 1.0);
    addHoop(g, 0, 1.048, 0, 0.085, 0.011, 18, 5);

    // upper stem swelling into a cage knop & candle basket hub
    addTwistedShaft(1.09, 1.40, 0.050, 0.078, 8, 4.6, 0.08, 8);
    addLatheAt(g, [
      [0.03, 1.13], [0.070, 1.145], [0.098, 1.165], [0.104, 1.185], [0.092, 1.205],
      [0.058, 1.220], [0.046, 1.235]
    ], 20, 0, 0, 0, 1.0);
    addHoop(g, 0, 1.185, 0, 0.100, 0.012, 20, 5);
    addHoop(g, 0, 1.30, 0, 0.066, 0.012, 18, 5);
    addHoop(g, 0, 1.355, 0, 0.078, 0.013, 18, 5);
    // drop finial under the hub
    addLatheAt(g, [
      [0.004, 1.00], [0.026, 1.02], [0.044, 1.062], [0.034, 1.105], [0.012, 1.13], [0.004, 1.135]
    ], 12, 0, 0, 0, 1.0);

    // twin iron vines spiralling up the stem
    for (let v = 0; v < 2; v++) {
      const vine = [];
      const n = 30;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const y = 0.52 + t * 0.86;
        const ang = v * PI + t * TAU * 1.65;
        // radius loosely follows stem radius + tube clearance
        const core = 0.068 - 0.02 * t + 0.022 * Math.exp(-Math.pow((t - 0.48) / 0.13, 2)) + 0.028 * Math.pow(t, 3);
        const rr = core + 0.010;
        vine.push([Math.cos(ang) * rr, y, Math.sin(ang) * rr, 0.0115 - 0.002 * t]);
      }
      g.addTube(vine, 5, true, true, 1.4);
    }

    // ---- outer tier: 3 S-scrolled arms holding scalloped drip saucers (y ~ 1.145)
    const outerAngles = [PI / 2, PI / 2 + TAU / 3, PI / 2 + 2 * TAU / 3];
    for (let k = 0; k < 3; k++) {
      const a = outerAngles[k];
      const P = (r, y) => { const q = rotXZ(r, 0, a); return [q[0], y, q[1]]; };
      // sweeping arm
      const armCtrl = [
        [0.062, 1.005, 0.030], [0.145, 0.985, 0.029], [0.235, 0.995, 0.027],
        [0.318, 1.045, 0.025], [0.378, 1.100, 0.023], [0.398, 1.135, 0.020]
      ].map(([r, y, tr]) => { const w = P(r, y); return [w[0], w[1], w[2], tr]; });
      g.addTube(sampleTube(armCtrl, 3), 8, true, true, 1.2);
      // under-arm C-scroll volute
      const vol = [];
      for (let i = 0; i <= 10; i++) {
        const f = i / 10;
        const ph = -0.55 * PI + f * 1.9 * PI;
        const rad = 0.078 * (1 - f * 0.80);
        const r = 0.292 + Math.cos(ph) * rad, y = 1.068 + Math.sin(ph) * rad;
        const w = P(r, y);
        vol.push([w[0], w[1], w[2], 0.021 - f * 0.008]);
      }
      g.addTube(vol, 7, true, true, 1.2);
      // brace scroll from stem to arm
      const br = [[0.060, 0.845, 0.024], [0.108, 0.852, 0.023], [0.158, 0.892, 0.022], [0.196, 0.945, 0.021], [0.228, 0.996, 0.020]]
        .map(([r, y, tr]) => { const w = P(r, y); return [w[0], w[1], w[2], tr]; });
      g.addTube(sampleTube(br, 3), 7, true, true, 1.2);
      // curly leaf finial over the arm bend
      const fin = P(0.335, 1.085);
      addStud(g, fin[0], fin[1], fin[2], 0.030, 8, 5);

      // scalloped drip saucer (bobeche) at r = 0.378
      const pan = P(0.378, 0);
      const saucer = [
        [0.004, 1.098], [0.020, 1.098], [0.028, 1.108], [0.056, 1.118],
        [0.088, 1.132], [0.100, 1.143], [0.096, 1.149], [0.086, 1.141],
        [0.056, 1.130], [0.028, 1.124], [0.004, 1.122]
      ];
      addLatheAt(g, saucer, 24, pan[0], 0, pan[2], 1.1);
      addHoop(g, pan[0], 1.145, pan[2], 0.095, 0.007, 20, 5);
      // drip-catching wax lobes spilling over the saucer lip
      for (let d = 0; d < 2; d++) {
        const da = a + 0.6 + d * 2.4;
        addStud(g, pan[0] + Math.cos(da) * 0.090, 1.148, pan[2] + Math.sin(da) * 0.090, 0.018, 7, 4);
      }
      // 2 candles per outer saucer (6 total)
      const off = 0.052;
      const perp = [-Math.sin(a), Math.cos(a)];
      const hts = [[0.300, 0.205], [0.245, 0.155], [0.330, 0.190]][k];
      for (let j = 0; j < 2; j++) {
        const sgn = j === 0 ? -1 : 1;
        const cx = pan[0] + perp[0] * off * sgn;
        const cz = pan[2] + perp[1] * off * sgn;
        const rC = j === 0 ? 0.031 : 0.025;
        addCandle(cx, 1.142, cz, rC, hts[j], 10 + k * 2 + j);
      }
    }

    // ---- middle tier: 4-pointed scalloped drip pan (y ~ 1.27..1.31)
    {
      const rings = [
        { y: 1.232, rx: 0.028, rz: 0.028, amp: 0.00 },
        { y: 1.240, rx: 0.050, rz: 0.050, amp: 0.00 },
        { y: 1.252, rx: 0.105, rz: 0.105, amp: 0.02 },
        { y: 1.266, rx: 0.190, rz: 0.190, amp: 0.04 },
        { y: 1.284, rx: 0.258, rz: 0.258, amp: 0.05 },
        { y: 1.300, rx: 0.272, rz: 0.272, amp: 0.055 },
        { y: 1.310, rx: 0.266, rz: 0.266, amp: 0.055 },
        { y: 1.312, rx: 0.250, rz: 0.250, amp: 0.050 },
        { y: 1.300, rx: 0.222, rz: 0.222, amp: 0.045 },
        { y: 1.286, rx: 0.168, rz: 0.168, amp: 0.030 },
        { y: 1.278, rx: 0.090, rz: 0.090, amp: 0.010 },
        { y: 1.275, rx: 0.030, rz: 0.030, amp: 0.00 }
      ];
      const loft = rings.map((r) => ({
        y: r.y, rx: r.rx, rz: r.rz,
        mod: (ang) => 1 + r.amp * (0.78 * Math.cos(ang * 8) + 0.22 * Math.cos(ang * 16))
      }));
      g.addLoft(loft, 48, 0.9, { capBot: true, capTop: true });
      // thick rolled iron rim of the pan
      addHoop(g, 0, 1.305, 0, 0.268, 0.012, 40, 5, 1.0, 1.0);
      // 4 scrolled brackets carrying the pan from the hub
      for (let k = 0; k < 4; k++) {
        const a = k * (TAU / 4) + PI / 4;
        const P = (r, y) => { const q = rotXZ(r, 0, a); return [q[0], y, q[1]]; };
        const br = [[0.055, 1.115, 0.026], [0.098, 1.135, 0.025], [0.140, 1.185, 0.023], [0.168, 1.240, 0.021], [0.178, 1.272, 0.020]]
          .map(([r, y, tr]) => { const w = P(r, y); return [w[0], w[1], w[2], tr]; });
        g.addTube(sampleTube(br, 3), 7, true, true, 1.2);
        // little scroll curl under each bracket
        const cv = [];
        for (let i = 0; i <= 7; i++) {
          const f = i / 7, ph = -0.3 + f * 1.35 * PI, rad = 0.040 * (1 - f * 0.75);
          const w = P(0.135 + Math.cos(ph) * rad, 1.19 + Math.sin(ph) * rad);
          cv.push([w[0], w[1], w[2], 0.014 - f * 0.006]);
        }
        g.addTube(cv, 6, true, true, 1.2);
      }
      // 4 candles seated in the pan recess (staggered 45 deg, r = 0.185)
      const heights = [0.335, 0.265, 0.385, 0.235];
      const radii = [0.031, 0.027, 0.032, 0.024];
      for (let k = 0; k < 4; k++) {
        const a = k * (TAU / 4) + PI / 4;
        addCandle(Math.cos(a) * 0.185, 1.288, Math.sin(a) * 0.185, radii[k], heights[k], 30 + k);
      }
    }

    // ---- centre tier: scalloped crown dish (y ~ 1.40..1.46) & 3 candles
    {
      const rings = [
        { y: 1.385, rx: 0.030, rz: 0.030, amp: 0.00 },
        { y: 1.394, rx: 0.052, rz: 0.052, amp: 0.00 },
        { y: 1.404, rx: 0.085, rz: 0.085, amp: 0.025 },
        { y: 1.418, rx: 0.130, rz: 0.130, amp: 0.04 },
        { y: 1.434, rx: 0.168, rz: 0.168, amp: 0.05 },
        { y: 1.448, rx: 0.186, rz: 0.186, amp: 0.055 },
        { y: 1.460, rx: 0.184, rz: 0.184, amp: 0.055 },
        { y: 1.464, rx: 0.168, rz: 0.168, amp: 0.050 },
        { y: 1.452, rx: 0.148, rz: 0.148, amp: 0.040 },
        { y: 1.438, rx: 0.105, rz: 0.105, amp: 0.025 },
        { y: 1.430, rx: 0.055, rz: 0.055, amp: 0.00 },
        { y: 1.428, rx: 0.020, rz: 0.020, amp: 0.00 }
      ];
      const loft = rings.map((r) => ({
        y: r.y, rx: r.rx, rz: r.rz,
        mod: (ang) => 1 + r.amp * (0.75 * Math.cos(ang * 8 + 0.3) + 0.25 * Math.cos(ang * 16))
      }));
      g.addLoft(loft, 44, 0.9, { capBot: true, capTop: true });
      addHoop(g, 0, 1.459, 0, 0.182, 0.010, 36, 5);
      // 3 crown candles: one tall master + two acolytes
      addCandle(0.0, 1.432, 0.060, 0.036, 0.404, 51);
      addCandle(-0.068, 1.432, -0.042, 0.030, 0.265, 52);
      addCandle(0.066, 1.432, -0.044, 0.026, 0.215, 53);
      // three small crown spikes between the candles around the dish rim
      for (let k = 0; k < 3; k++) {
        const a = PI * 0.5 + k * TAU / 3 + 0.5;
        const bx = Math.cos(a) * 0.178, bz = Math.sin(a) * 0.178;
        addLatheAt(g, [
          [0.020, 1.44], [0.026, 1.462], [0.018, 1.482], [0.010, 1.50], [0.003, 1.512]
        ], 8, bx, 0, bz, 1.0);
      }
    }

    clampGround(g, 0);
    recenterXZ(g, 0);
    return g.build();
  }

  // ==========================================================================
  // 2) cathedral_wall_arch — Sculpted Gothic blind-arcade recessed wall bay
  //    width 2.0, height 3.25, depth 0.45 (front = +Z)
  // ==========================================================================
  function meshCathedralWallArch() {
    const g = builder();
    const H = 3.25;
    const SPRING = 1.60;        // arch springing line
    const HS = 0.60;            // intrados half-span
    const R1 = 1.20;            // intrados arc radius (equilateral pointed arch)
    const C = R1 - HS;          // 0.60 arc centre offset from arch centreline

    // ---- recessed back wall mass (z = -0.225 .. -0.075)
    g.addBoxBevel(0, H * 0.5, -0.150, 2.0, H, 0.15, 0.024, 0.56);

    // ---- grounded two-step stylobate / base courses
    g.addBoxBevel(0, 0.12, 0.0, 2.0, 0.24, 0.43, 0.03, 0.55);
    g.addBoxBevel(0, 0.295, 0.008, 1.985, 0.11, 0.395, 0.022, 0.55);

    // ---- twin fluted side pilasters (centres x = ±0.80)
    for (const sx of [-1, 1]) {
      const px = sx * 0.80;
      // moulded plinth base & torus
      g.addBoxBevel(px, 0.405, 0.030, 0.40, 0.13, 0.33, 0.022, 0.6);
      g.addBoxBevel(px, 0.487, 0.036, 0.40, 0.05, 0.31, 0.018, 0.6);
      // attached rectangular pilaster core
      g.addBoxBevel(px, 0.95, 0.010, 0.35, 0.88, 0.165, 0.022, 0.6);
      // fluted engaged half-column
      g.addCylinder(px, 0.95, 0.080, 0.118, 0.110, 0.86, 28, false, 8, 0.012, 0.75);
      // slender flanking shafts + base/capital rings
      for (const e of [-1, 1]) {
        const fx = px + e * 0.137;
        g.addCylinder(fx, 0.95, 0.055, 0.042, 0.039, 0.86, 10, true, 0, 0, 0.8);
        g.addBoxBevel(fx, 0.487, 0.055, 0.10, 0.055, 0.125, 0.012, 0.7);
        g.addBoxBevel(fx, 1.400, 0.055, 0.105, 0.062, 0.13, 0.012, 0.7);
        addStud(g, fx, 1.452, 0.100, 0.052, 8, 5);
        addStud(g, fx, 1.408, 0.094, 0.036, 7, 4);
      }
      // carved foliate bell capital (lathe flare) + crocket leaves
      addLatheAt(g, [
        [0.109, 1.380], [0.122, 1.395], [0.113, 1.415], [0.125, 1.450],
        [0.153, 1.505], [0.180, 1.545], [0.190, 1.560], [0.190, 1.575], [0.02, 1.575]
      ], 20, px, 0, 0.030, 0.8);
      const leaves = [[0, 0.088, 1], [-0.105, 0.022, 0.88], [0.105, 0.022, 0.88], [-0.058, 0.072, 0.82], [0.058, 0.072, 0.82]];
      for (const [ox, oz, sc] of leaves) {
        addStud(g, px + ox, 1.505, 0.034 + oz, 0.050 * sc, 8, 5);
        addStud(g, px + ox * 0.9, 1.452, 0.034 + oz * 0.9, 0.036 * sc, 7, 4);
      }
      // impost abacus
      g.addBoxBevel(px, 1.585, 0.040, 0.40, 0.07, 0.30, 0.018, 0.6);
    }

    // ---- recessed fresco panel (z = -0.078 .. -0.018) & raised border mouldings
    g.addBoxBevel(0, 1.60, -0.046, 1.23, 2.52, 0.06, 0.014, 0.6);
    for (const sx of [-1, 1]) g.addBoxBevel(sx * 0.535, 1.58, -0.006, 0.065, 2.38, 0.040, 0.012, 0.9);
    g.addBoxBevel(0, 0.415, -0.006, 1.10, 0.065, 0.040, 0.012, 0.9);
    g.addBoxBevel(0, 2.765, -0.006, 1.10, 0.065, 0.040, 0.012, 0.9);

    // sculpted relief on the fresco: nested pointed-arch frame, sacred flame leaves, medallion
    const relZ = -0.014;
    {
      const fp = [];
      fp.push([-0.40, 0.62, relZ, 0.022], [-0.40, 1.05, relZ, 0.022], [-0.40, 1.52, relZ, 0.024]);
      for (let i = 1; i <= 9; i++) { const p = archPt(0.40, 0.80, 1.52, -1, i / 9); fp.push([p.x, p.y, relZ, 0.024]); }
      for (let i = 1; i <= 9; i++) { const p = archPt(0.40, 0.80, 1.52, 1, 1 - i / 9); fp.push([p.x, p.y, relZ, 0.024]); }
      fp.push([0.40, 1.52, relZ, 0.024], [0.40, 1.05, relZ, 0.022], [0.40, 0.62, relZ, 0.022]);
      g.addTube(fp, 7, true, true, 1.1);

      // trefoil sacred flame cluster in the lower tablet
      const flameA = sampleTube([
        [0.0, 0.72, relZ - 0.002, 0.014], [-0.040, 0.86, relZ - 0.002, 0.036],
        [-0.012, 1.01, relZ - 0.002, 0.044], [0.034, 1.13, relZ - 0.002, 0.032],
        [0.006, 1.25, relZ - 0.002, 0.022], [0.018, 1.35, relZ - 0.002, 0.007]
      ], 3);
      g.addTube(flameA, 7, true, true, 1.1);
      const leafL = sampleTube([
        [-0.02, 0.74, relZ - 0.002, 0.014], [-0.135, 0.83, relZ - 0.002, 0.032],
        [-0.205, 0.97, relZ - 0.002, 0.030], [-0.155, 1.10, relZ - 0.002, 0.022],
        [-0.090, 1.15, relZ - 0.002, 0.007]
      ], 3);
      g.addTube(leafL, 7, true, true, 1.1);
      const leafR = sampleTube([
        [0.02, 0.74, relZ - 0.002, 0.014], [0.135, 0.83, relZ - 0.002, 0.032],
        [0.205, 0.97, relZ - 0.002, 0.030], [0.155, 1.10, relZ - 0.002, 0.022],
        [0.090, 1.15, relZ - 0.002, 0.007]
      ], 3);
      g.addTube(leafR, 7, true, true, 1.1);
      g.addSphere(0, 0.675, relZ + 0.004, 0.068, 0.050, 0.034, 10, 6);

      // quatrefoil medallion in the upper tablet
      g.addTorus(0, 1.88, relZ + 0.002, 0.158, 0.030, 24, 6);
      g.addTorus(0, 1.88, relZ + 0.012, 0.090, 0.016, 18, 5);
      for (let k = 0; k < 4; k++) {
        const a = PI / 4 + k * HALF_PI;
        g.addSphere(Math.cos(a) * 0.055, 1.88 + Math.sin(a) * 0.055, relZ + 0.012, 0.045, 0.045, 0.028, 9, 5);
      }
      addStud(g, 0, 1.88, relZ + 0.022, 0.040, 9, 5);
      // small trefoil boss in the small tympanum
      g.addTorus(0, 2.42, relZ, 0.055, 0.020, 16, 5);
      addStud(g, 0, 2.42, relZ + 0.012, 0.042, 9, 5);
      // two flanking relief bosses
      for (const sx of [-1, 1]) {
        g.addTorus(sx * 0.455, 1.44, relZ, 0.050, 0.018, 14, 5);
        addStud(g, sx * 0.455, 1.44, relZ + 0.010, 0.038, 8, 5);
      }
    }

    // ---- stepped spandrel masonry filling corners around the arch (behind voussoirs)
    {
      const steps = [
        [0.9375, 1.82, 0.125, 0.40],
        [0.895, 2.15, 0.21, 0.26],
        [0.8325, 2.38, 0.335, 0.20],
        [0.745, 2.57, 0.51, 0.18],
        [0.650, 2.74, 0.70, 0.16]
      ];
      for (const sx of [-1, 1]) {
        for (const [cx, cy, w, h] of steps) {
          g.addBoxBevel(sx * cx, cy, 0.020, w, h, 0.18, 0.022, 0.58);
        }
      }
      g.addBoxBevel(0, 2.90, 0.020, 2.0, 0.16, 0.18, 0.022, 0.58);
    }

    // ---- twin-order pointed Gothic archivolt with crocket buds
    // inner order: intrados radius 1.20, radial thickness 0.15
    addPointedVoussoirs(g, 0, SPRING, HS, R1, 0.15, 0.25, 0.065, 7, { bevel: 0.030, us: 0.62, w: 0.192 });
    // outer order: concentric arc radius 1.35 (halfSpan = 1.35 - 0.60 = 0.75), radially 0.135
    addPointedVoussoirs(g, 0, SPRING, 0.75, 1.35, 0.135, 0.21, 0.035, 8, { bevel: 0.028, us: 0.62, w: 0.198, crocket: 0.036 });

    // ---- projecting stone hood mould (roll tube) with label-stop finials & crockets
    {
      const R_HOOD = 1.52;                 // centreline radius (halfSpan = 1.52 - 0.60 = 0.92)
      const pts = [];
      pts.push([-0.925, 1.415, 0.165, 0.034], [-0.923, 1.475, 0.165, 0.040], [-0.920, 1.535, 0.165, 0.044]);
      for (let i = 0; i <= 12; i++) { const p = archPt(0.92, R_HOOD, SPRING, -1, i / 12); pts.push([p.x, p.y, 0.165, 0.042]); }
      for (let i = 1; i <= 12; i++) { const p = archPt(0.92, R_HOOD, SPRING, 1, 1 - i / 12); pts.push([p.x, p.y, 0.165, 0.042]); }
      pts.push([0.920, 1.535, 0.165, 0.044], [0.923, 1.475, 0.165, 0.040], [0.925, 1.415, 0.165, 0.034]);
      g.addTube(pts, 8, true, true, 1.2);
      // label-stop bosses
      for (const sx of [-1, 1]) {
        g.addSphere(sx * 0.925, 1.50, 0.165, 0.058, 0.066, 0.056, 10, 6);
        g.addSphere(sx * 0.925, 1.415, 0.165, 0.036, 0.036, 0.036, 8, 5);
        // carved crocket buds along the hood's upper curve
        for (const t of [0.80, 0.92]) {
          const p = archPt(0.92, R_HOOD, SPRING, sx, t);
          g.addSphere(p.x + p.rx * 0.052, p.y + p.ry * 0.052, 0.165, 0.044, 0.050, 0.042, 8, 5);
        }
      }
      // apex finial bud clinging to the hood
      g.addSphere(0, archApexY(0.92, R_HOOD, SPRING) + 0.038, 0.165, 0.050, 0.056, 0.048, 9, 5);
    }

    // ---- jamb colonnettes inside the opening (x = ±0.585)
    for (const sx of [-1, 1]) {
      const jx = sx * 0.585;
      addLatheAt(g, [
        [0.020, 0.340], [0.078, 0.340], [0.086, 0.362], [0.064, 0.390], [0.052, 0.430], [0.046, 0.462]
      ], 14, jx, 0, 0.070, 1.0);
      g.addCylinder(jx, 0.98, 0.070, 0.046, 0.042, 1.04, 10, true, 0, 0, 0.9);
      addLatheAt(g, [
        [0.042, 1.500], [0.058, 1.514], [0.050, 1.530], [0.064, 1.552],
        [0.086, 1.584], [0.094, 1.600], [0.04, 1.604]
      ], 14, jx, 0, 0.070, 1.0);
      g.addBoxBevel(jx, 1.618, 0.070, 0.175, 0.052, 0.172, 0.014, 0.7);
      addStud(g, jx, 1.565, 0.155, 0.036, 7, 4);
    }

    // ---- carved stone corbels flanking the arch under the frieze
    for (const sx of [-1, 1]) {
      addLatheAt(g, [
        [0.050, 0.00], [0.072, 0.020], [0.070, 0.055], [0.052, 0.085],
        [0.084, 0.115], [0.110, 0.140], [0.104, 0.155], [0.050, 0.160], [0.02, 0.160]
      ], 14, sx * 0.862, 2.818, 0.098, 1.0);
      g.addSphere(sx * 0.862, 2.885, 0.184, 0.040, 0.042, 0.032, 9, 5);
      // little volute scroll tube at the corbel cheek
      g.addTube([
        [sx * 0.862, 2.975, 0.196, 0.024], [sx * 0.885, 2.94, 0.196, 0.023],
        [sx * 0.862, 2.912, 0.196, 0.020], [sx * 0.835, 2.93, 0.196, 0.015],
        [sx * 0.848, 2.955, 0.196, 0.010]
      ], 6, true, true, 1.2);
    }

    // ---- carved frieze, dentil corbels, cornice & cap (y = 2.98 .. 3.25)
    g.addBoxBevel(0, 3.035, 0.0, 2.0, 0.11, 0.39, 0.020, 0.58);
    for (let i = 0; i < 11; i++) {
      const x = -0.80 + i * 0.16;
      g.addBoxBevel(x, 3.032, 0.198, 0.078, 0.078, 0.050, 0.012, 0.8);
    }
    g.addBoxBevel(0, 3.145, 0.0, 2.0, 0.11, 0.45, 0.024, 0.56);
    g.addBoxBevel(0, 3.224, 0.0, 1.92, 0.052, 0.42, 0.018, 0.56);

    return g.build();
  }

  // ==========================================================================
  // 3) stone_font — Ornate carved Gothic octagonal baptismal/blood basin
  //    height ~1.35, radius ~0.65
  // ==========================================================================
  function meshStoneFont() {
    const g = builder();

    // ---- stepped octagonal plinth (three tiers with chamfered weatherings)
    function addOct(cy, h, rBot, rTop, segs) {
      const st = g.vertCount();
      g.addCylinder(0, 0, 0, rBot, rTop, h, segs || 8, true, 0, 0, 0.8);
      g.transformSince(st, 0, cy, 0, 0, -PI / 8, 0, 1, 1, 1);
    }
    addOct(0.065, 0.13, 0.660, 0.648);      // tier 1 body      y 0.00 .. 0.13
    addOct(0.150, 0.040, 0.648, 0.596);     // chamfer          y 0.13 .. 0.17
    addOct(0.230, 0.120, 0.578, 0.566);     // tier 2 body      y 0.17 .. 0.29
    addOct(0.305, 0.030, 0.566, 0.518);     // chamfer          y 0.29 .. 0.32
    addOct(0.370, 0.100, 0.482, 0.466);     // tier 3 body      y 0.32 .. 0.42
    addOct(0.435, 0.030, 0.466, 0.420);     // chamfer          y 0.42 .. 0.45
    // small corner bosses / gadroons on the top tier faces
    for (let k = 0; k < 8; k++) {
      const a = PI / 8 + k * PI / 4;
      g.addSphere(Math.cos(a) * 0.462, 0.372, Math.sin(a) * 0.462, 0.036, 0.038, 0.036, 8, 5);
    }

    // ---- pedestal base collar (y 0.45 .. 0.54)
    addLatheAt(g, [
      [0.300, 0.448], [0.332, 0.460], [0.342, 0.488], [0.318, 0.512],
      [0.280, 0.528], [0.262, 0.540]
    ], 40, 0, 0, 0, 0.95);

    // ---- fluted central shaft (y 0.53 .. 0.81) — 16 flutes via loft modulation
    {
      const rings = [];
      const ys = [0.530, 0.560, 0.610, 0.665, 0.720, 0.765, 0.805];
      const rs = [0.262, 0.256, 0.244, 0.236, 0.238, 0.248, 0.262];
      for (let i = 0; i < ys.length; i++) {
        const t = i / (ys.length - 1);
        rings.push({
          y: ys[i], rx: rs[i], rz: rs[i],
          mod: (a) => 1 + 0.058 * Math.cos(a * 16) * (0.72 + 0.28 * Math.sin(t * PI))
        });
      }
      g.addLoft(rings, 64, 0.95);
    }
    // top astragal collar & flared bowl seat (y 0.80 .. 0.875)
    addLatheAt(g, [
      [0.248, 0.800], [0.282, 0.812], [0.300, 0.832], [0.290, 0.852],
      [0.268, 0.862], [0.300, 0.872], [0.320, 0.884]
    ], 40, 0, 0, 0, 0.95);
    addHoop(g, 0, 0.826, 0, 0.292, 0.012, 40, 5);

    // ---- 4 buttress ribs at cardinal faces with volute brackets
    for (let k = 0; k < 4; k++) {
      const a = k * HALF_PI;
      const R = 0.262;
      const cx = Math.cos(a) * R, cz = Math.sin(a) * R;
      const st = g.vertCount();
      g.addLathe([
        [0.008, 0.448], [0.086, 0.448], [0.104, 0.470], [0.090, 0.500],
        [0.070, 0.530], [0.062, 0.575], [0.058, 0.640], [0.060, 0.700],
        [0.070, 0.750], [0.092, 0.790], [0.118, 0.822], [0.128, 0.842], [0.008, 0.850]
      ], 14, 1.0);
      g.transformSince(st, cx, 0, cz, 0, -a, 0, 1, 1, 0.86);
      // little volute scroll curling out under the bowl
      const P = (r, y) => { const q = rotXZ(r, 0, a); return [q[0], y, q[1]]; };
      const sc = [];
      for (let i = 0; i <= 9; i++) {
        const f = i / 9;
        const ph = -0.55 + f * 1.8 * PI;
        const rad = 0.056 * (1 - f * 0.76);
        const r = 0.415 + Math.cos(ph) * rad, y = 0.805 + Math.sin(ph) * rad;
        const w = P(r, y);
        sc.push([w[0], w[1], w[2], 0.030 - f * 0.012]);
      }
      g.addTube(sc, 8, true, true, 1.2);
      // leaf crocket boss at the rib top
      const lf = P(0.345, 0.862);
      g.addSphere(lf[0], lf[1], lf[2], 0.078, 0.060, 0.072, 10, 6);
    }

    // ---- wide scalloped octagonal bowl with carved lip and recessed basin
    {
      // [y, radius, scallopAmp]
      const BS = 0.972;
      const prof = [
        [0.845, 0.272, 0.000],
        [0.872, 0.305, 0.015],
        [0.905, 0.405, 0.038],
        [0.952, 0.505, 0.046],
        [1.012, 0.574, 0.044],
        [1.068, 0.604, 0.036],
        [1.112, 0.616, 0.032],
        [1.146, 0.620, 0.030],
        [1.168, 0.606, 0.028],
        [1.172, 0.585, 0.026],
        [1.158, 0.560, 0.022],
        [1.092, 0.486, 0.012],
        [1.012, 0.368, 0.000],
        [0.958, 0.235, 0.000],
        [0.930, 0.110, 0.000],
        [0.922, 0.028, 0.000]
      ];
      const loft = prof.map(([y, r, amp]) => ({
        y, rx: r * BS, rz: r * BS,
        mod: (a) => 1 + amp * (0.82 * Math.cos(a * 8) + 0.18 * Math.cos(a * 16 + 0.4))
      }));
      g.addLoft(loft, 64, 0.92);

      // 8 raised gadroon ribs running up the bowl belly along each scallop lobe
      const lobeProf = [
        [0.878, 0.322], [0.908, 0.423], [0.955, 0.526], [1.015, 0.597], [1.07, 0.627], [1.115, 0.638]
      ];
      for (let k = 0; k < 8; k++) {
        const a = k * PI / 4;
        const pts = lobeProf.map(([y, r], i) => [
          Math.cos(a) * (r * BS + 0.004), y, Math.sin(a) * (r * BS + 0.004), 0.021 - i * 0.002
        ]);
        g.addTube(pts, 8, true, true, 1.2);
        // carved rosette stud at each lobe crest on the lip
        g.addSphere(Math.cos(a) * 0.606, 1.158, Math.sin(a) * 0.606, 0.044, 0.040, 0.044, 9, 5);
      }

      // 4 carved shell / rosette medallions on the bowl walls (cardinal directions)
      for (let k = 0; k < 4; k++) {
        const a = k * HALF_PI;
        const rr = 0.575;
        const mx = Math.cos(a) * rr, mz = Math.sin(a) * rr, my = 1.035;
        const st = g.vertCount();
        g.addTorus(0, 0, 0, 0.078, 0.024, 18, 6);
        g.transformSince(st, mx, my, mz, 0, HALF_PI - a, 0, 1, 1, 1);
        g.addSphere(mx + Math.cos(a) * 0.012, my, mz + Math.sin(a) * 0.012, 0.046, 0.046, 0.046, 9, 5);
        // small radial petals around the medallion
        for (let p = 0; p < 6; p++) {
          const pa = p * PI / 3 + 0.3;
          // tangent & vertical offsets on bowl surface
          const tx = -Math.sin(a), tz = Math.cos(a);
          g.addSphere(mx + tx * Math.cos(pa) * 0.088, my + Math.sin(pa) * 0.088, mz + tz * Math.cos(pa) * 0.088,
            0.026, 0.026, 0.026, 7, 4);
        }
      }
    }

    // ---- 4 corner acorn spire finials on the rim (diagonals), reaching y = 1.35
    for (let k = 0; k < 4; k++) {
      const a = PI / 4 + k * HALF_PI;
      const fx = Math.cos(a) * 0.556, fz = Math.sin(a) * 0.556;
      addLatheAt(g, [
        [0.070, 1.170], [0.088, 1.192], [0.074, 1.212], [0.048, 1.226],
        [0.066, 1.250], [0.052, 1.282], [0.032, 1.310], [0.014, 1.336], [0.003, 1.350]
      ], 12, fx, 0, fz, 1.0);
      addHoop(g, fx, 1.196, fz, 0.082, 0.012, 14, 5);
    }

    // ---- basin interior: small carved drain boss & four leaf ribs in the bowl floor
    addLatheAt(g, [
      [0.085, 0.922], [0.092, 0.940], [0.066, 0.962], [0.036, 0.975], [0.020, 0.990], [0.003, 0.994]
    ], 16, 0, 0, 0, 1.0);
    for (let k = 0; k < 4; k++) {
      const a = PI / 4 + k * HALF_PI;
      const P = (r, y) => { const q = rotXZ(r, 0, a); return [q[0], y, q[1]]; };
      const pts = [[0.070, 0.955, 0.022], [0.17, 0.945, 0.026], [0.27, 0.975, 0.026], [0.34, 1.03, 0.020]]
        .map(([r, y, tr]) => { const w = P(r, y); return [w[0], w[1], w[2], tr]; });
      g.addTube(sampleTube(pts, 3), 7, true, true, 1.2);
    }

    return g.build();
  }

  // ==========================================================================
  // 4) floor_books_debris — Storytelling cluster: 2 open tomes, 1 clasped
  //    grimoire, 2 rolled scrolls & 4 loose stone/wood scraps (y 0..0.18, r~0.7)
  // ==========================================================================
  function meshFloorBooksDebris() {
    const g = builder();

    // ---- splayed open leather-bound tome (local spine along Z)
    function addOpenTome(tx, tz, ry, sc, tiltX) {
      const s0 = g.vertCount();
      for (const sd of [-1, 1]) {
        // leather board, slightly raised toward the fore-edge, + embossed border strip
        g.addRotBoxBevel(sd * 0.128, 0.030, 0, 0.272, 0.024, 0.385, 0.007, 0, 0, sd * 0.075, 1.0);
        g.addRotBox(sd * 0.240, 0.051, 0, 0.014, 0.008, 0.330, 0, 0, sd * 0.075, 1.0);
        // brass corner protectors on each board
        for (const cz of [-0.174, 0.174]) {
          g.addRotBoxBevel(sd * 0.250, 0.055, cz, 0.038, 0.020, 0.046, 0.005, 0, 0, sd * 0.075, 1.1);
        }
        // curved page stack (rows bulge toward the spine, soften toward the fore-edge)
        g.addCurvedShell(4, 7, (u, v) => {
          const x = sd * (0.016 + u * 0.228);
          const z = 0.176 - v * 0.352;
          const ripple = 0.0045 * Math.sin(v * 11.5 + u * 3.0 + sd * 1.3);
          const y = 0.064 + 0.034 * Math.pow(1 - u, 0.92) + 0.010 * Math.sin(u * PI) + ripple * (1 - 0.4 * u);
          return [x, y, z];
        }, 0.038, 1.15, sd < 0);
        // loose top leaf peeling away at the fore-edge
        g.addCurvedShell(2, 5, (u, v) => {
          const x = sd * (0.030 + u * 0.232);
          const z = 0.168 - v * 0.336;
          const base = 0.064 + 0.034 * Math.pow(1 - u, 0.92) + 0.010 * Math.sin(u * PI);
          const y = base + 0.007 + 0.032 * u * u + 0.006 * Math.sin(v * 7 + u * 4 + sd);
          return [x, y, z];
        }, 0.0045, 1.15, sd < 0);
      }
      // rounded spine leather & raised binding cords
      {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, 0.028, 0.028, 0.388, 12, true, 0, 0, 1.1);
        g.transformSince(s, 0, 0.032, 0, HALF_PI, 0, 0, 1, 1, 1);
      }
      for (const bz of [-0.132, -0.045, 0.045, 0.132]) g.addTorus(0, 0.032, bz, 0.029, 0.008, 10, 5);
      // silk ribbon bookmark draping over the right-hand page & off the fore-edge
      g.addTube(sampleTube([
        [0.0, 0.104, 0.045, 0.011], [0.070, 0.114, 0.050, 0.011], [0.150, 0.106, 0.058, 0.010],
        [0.215, 0.088, 0.066, 0.010], [0.262, 0.060, 0.076, 0.009], [0.288, 0.031, 0.088, 0.008]
      ], 3), 5, true, true, 1.4);
      // leather tabs protruding from the gutter at the head
      g.addRotBox(0.020, 0.100, -0.194, 0.034, 0.008, 0.060, 0, 0.12, 0.05, 1.3);
      g.addRotBox(-0.012, 0.096, 0.196, 0.028, 0.008, 0.050, 0, -0.10, -0.04, 1.3);

      g.transformSince(s0, tx, 0, tz, tiltX || 0, ry, 0, sc, sc, sc);
      settleSince(g, s0, 0, 0);
    }

    // ---- closed clasped leather grimoire lying flat
    function addClosedGrimoire(tx, tz, ry, sc) {
      const s0 = g.vertCount();
      g.addBoxBevel(0, 0.014, 0, 0.280, 0.028, 0.370, 0.008, 1.05);     // bottom board
      g.addBoxBevel(0, 0.088, 0, 0.280, 0.028, 0.370, 0.008, 1.05);     // top board
      g.addBox(0.008, 0.051, 0, 0.252, 0.048, 0.342, 1.15);             // recessed page block
      // brass corner bosses on the top cover
      for (const cx of [-0.108, 0.108]) for (const cz of [-0.146, 0.146]) {
        g.addBoxBevel(cx, 0.101, cz, 0.062, 0.022, 0.062, 0.008, 1.0);
        addStud(g, cx, 0.114, cz, 0.014, 6, 4);
      }
      // rounded spine along the -X edge + 4 raised binding bands
      {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, 0.048, 0.048, 0.372, 14, true, 0, 0, 1.1);
        g.transformSince(s, -0.128, 0.052, 0, HALF_PI, 0, 0, 1, 1, 1);
      }
      for (const bz of [-0.132, -0.044, 0.044, 0.132]) g.addTorus(-0.128, 0.052, bz, 0.050, 0.010, 12, 5);
      // central embossed seal medallion & 4 corner gem studs
      addHoop(g, -0.004, 0.104, 0, 0.056, 0.012, 18, 5);
      g.addSphere(-0.004, 0.103, 0, 0.028, 0.018, 0.028, 9, 5);
      for (let k = 0; k < 4; k++) {
        const a = k * HALF_PI + 0.6;
        addStud(g, -0.004 + Math.cos(a) * 0.100, 0.104, Math.sin(a) * 0.100, 0.014, 6, 4);
      }
      // raised spine cords crossing the top board
      for (const rx0 of [-0.094, -0.060]) g.addBoxBevel(rx0, 0.103, 0, 0.016, 0.010, 0.336, 0.004, 1.1);
      // two iron clasps gripping the fore-edge (+X)
      for (const cz of [-0.078, 0.078]) {
        g.addBoxBevel(0.146, 0.052, cz, 0.018, 0.090, 0.042, 0.005, 1.0);
        g.addBoxBevel(0.110, 0.108, cz, 0.080, 0.014, 0.042, 0.004, 1.0);
        g.addBoxBevel(0.110, -0.002, cz, 0.080, 0.014, 0.042, 0.004, 1.0);
        g.addSphere(0.146, 0.052, cz, 0.012, 0.030, 0.026, 7, 4);
      }
      g.transformSince(s0, tx, 0, tz, 0, ry, 0, sc, sc, sc);
      settleSince(g, s0, 0, 0);
    }

    // ---- rolled parchment scroll with spiral ends, curled flap & tied cord
    function addScroll(tx, tz, ry, sc, floorY) {
      const s0 = g.vertCount();
      const cy = 0.054, L = 0.30, R = 0.052;
      // main roll along local X
      const c1 = g.vertCount();
      g.addCylinder(0, 0, 0, R, R * 0.98, L, 18, true, 0, 0, 1.25);
      g.transformSince(c1, 0, cy, 0, 0, 0, HALF_PI, 1, 1, 1);
      // inner loose roll peeking from the +X end
      const c2 = g.vertCount();
      g.addCylinder(0, 0, 0, 0.032, 0.029, L + 0.046, 14, true, 0, 0, 1.3);
      g.transformSince(c2, 0.018, cy + 0.007, 0, 0, 0, HALF_PI, 1, 1, 1);
      // spiral parchment coils on both roll ends
      for (const ex of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 16; i++) {
          const f = i / 16;
          const ang = f * 1.3 * TAU + ex * 0.5;
          const rad = 0.050 - f * 0.026;
          pts.push([ex * (L * 0.5 + 0.006), cy + Math.cos(ang) * rad, Math.sin(ang) * rad, 0.0065]);
        }
        g.addTube(pts, 5, true, true, 1.4);
      }
      // curled loose parchment flap unwinding toward local +Z and lifting up
      g.addCurvedShell(2, 7, (u, v) => {
        const x = 0.148 - u * 0.296;
        const z = 0.036 + v * 0.112;
        const y = 0.060 + 0.012 * v + 0.050 * Math.pow(v, 2.3) + 0.006 * Math.sin(u * 8.5 + 0.6) * v;
        return [x, y, z];
      }, 0.005, 1.3);
      // tied cord loops & a hanging cord tail
      for (const bx of [-0.072, 0.068]) {
        const s = g.vertCount();
        g.addTorus(0, 0, 0, R + 0.007, 0.008, 16, 5);
        g.transformSince(s, bx, cy, 0, 0, HALF_PI, 0, 1, 1, 1);
      }
      g.addTube(sampleTube([
        [0.068, cy - R - 0.003, 0.030, 0.008], [0.086, cy - R - 0.022, 0.060, 0.007],
        [0.120, 0.022, 0.086, 0.006], [0.162, 0.012, 0.070, 0.005], [0.186, 0.008, 0.092, 0.004]
      ], 3), 5, true, true, 1.4);
      g.transformSince(s0, tx, 0, tz, 0, ry, 0, sc, sc, sc);
      settleSince(g, s0, floorY || 0, 0);
    }

    // ---- cluster layout: 2 open splayed tomes
    addOpenTome(-0.22, 0.10, 0.50, 1.16, 0.0);      // large tome, left
    addOpenTome(0.345, 0.16, -0.72, 0.89, 0.035);    // smaller tome, right, slightly cocked
    // ---- closed clasped grimoire in front
    addClosedGrimoire(0.02, -0.40, 0.32, 1.15);
    // ---- 2 rolled scrolls: one resting on the right tome's pages, one on the floor
    addScroll(0.43, 0.115, -0.47, 0.72, 0.079);
    addScroll(-0.40, -0.38, -0.75, 0.82, 0);

    // ---- 4 scattered tilted loose scraps (2 stones + 2 wooden splinters)
    {
      let s = g.vertCount();
      g.addFacetedRock(0, 0, 0, 0.098, 0.062, 0.084, 8, 5, 601, true);
      g.transformSince(s, -0.60, 0, 0.24, 0.12, 0.7, 0.1, 1, 1, 1);
      settleSince(g, s, 0, -0.004);
    }
    {
      let s = g.vertCount();
      g.addFacetedRock(0, 0, 0, 0.102, 0.048, 0.086, 8, 5, 613, true);
      g.transformSince(s, 0.50, 0, -0.30, -0.08, 1.8, 0.14, 1, 1, 1);
      settleSince(g, s, 0, -0.004);
    }
    {
      let s = g.vertCount();
      g.addRotBoxBevel(0, 0, 0, 0.30, 0.028, 0.060, 0.008, 0.0, 0.50, 0.035, 1.1);
      g.transformSince(s, -0.02, 0, 0.53, 0, 0, 0, 1, 1, 1);
      settleSince(g, s, 0, -0.002);
      // splintered shard broken from the same plank
      s = g.vertCount();
      g.addRotBoxBevel(0, 0, 0, 0.085, 0.024, 0.040, 0.007, 0.1, 0.90, 0.06, 1.1);
      g.transformSince(s, 0.075, 0, 0.60, 0, 0, 0, 1, 1, 1);
      settleSince(g, s, 0, -0.002);
    }
    {
      let s = g.vertCount();
      g.addRotBoxBevel(0, 0, 0, 0.215, 0.030, 0.056, 0.008, 0.0, 1.25, 0.04, 1.1);
      g.transformSince(s, 0.655, 0, 0.035, 0, 0, 0, 1, 1, 1);
      settleSince(g, s, 0, -0.002);
    }

    clampGround(g, 0);
    recenterXZ(g, 0);
    return g.build();
  }

  // ==========================================================================
  // 5) masonry_rubble_cluster — Fractured carved arch fragment, 5 tumbled
  //    beveled ashlar blocks, 14 jagged stone chunks & pebbles (y 0..0.55, r~0.95)
  // ==========================================================================
  function meshMasonryRubbleCluster() {
    const g = builder();

    // ---- fractured carved arch fragment, tipped onto the rubble mound
    {
      const s0 = g.vertCount();
      const a0 = -1.10, a1 = 0.72;
      const R_IN = 0.255, R_OUT = 0.405, THICK = 0.19;
      // curved stone barrel slab
      g.addCurvedShell(8, 14, (u, v) => {
        const a = a0 + u * (a1 - a0);
        const rad = R_IN + v * (R_OUT - R_IN);
        return [Math.cos(a) * rad, Math.sin(a) * rad, 0];
      }, THICK, 0.85);
      // carved roll mouldings along the soffit on both barrel faces
      for (const zf of [-0.004, THICK + 0.004]) {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const a = a0 + 0.045 + (i / 10) * (a1 - a0 - 0.09);
          pts.push([Math.cos(a) * (R_IN + 0.020), Math.sin(a) * (R_IN + 0.020), zf, 0.026]);
        }
        g.addTube(pts, 7, true, true, 1.2);
      }
      // extrados carved voussoirs standing proud of the barrel
      for (const a of [-0.82, -0.38, 0.06, 0.47]) {
        const rr = 0.462;
        g.addRotBoxBevel(Math.cos(a) * rr, Math.sin(a) * rr, 0.095, 0.270, 0.155, 0.265, 0.026, 0, 0, a - HALF_PI, 0.75);
      }
      // broken stub half-voussoir at the +end
      g.addRotBoxBevel(Math.cos(0.67) * 0.452, Math.sin(0.67) * 0.452, 0.095, 0.105, 0.125, 0.225, 0.020, 0.15, 0.20, 0.67 - HALF_PI + 0.22, 0.75);
      // rosette medallion carved on the +Z face
      addVHoops(g, Math.cos(-0.30) * 0.330, Math.sin(-0.30) * 0.330, THICK - 0.002, 0.050, 0.016, 14, 5, 0);
      addStud(g, Math.cos(-0.30) * 0.330, Math.sin(-0.30) * 0.330, THICK + 0.006, 0.034, 8, 5);
      // jagged broken ends masking the clean shell ends
      g.addFacetedRock(Math.cos(a0) * 0.330, Math.sin(a0) * 0.330, 0.095, 0.100, 0.100, 0.115, 6, 4, 301, false);
      g.addFacetedRock(Math.cos(a1) * 0.330, Math.sin(a1) * 0.330, 0.100, 0.095, 0.085, 0.100, 6, 4, 317, false);
      g.addFacetedRock(Math.cos(0.26) * 0.500, Math.sin(0.26) * 0.500, 0.130, 0.065, 0.070, 0.080, 5, 4, 331, false);
      // tip the fragment back (face looking up), skew & drop it onto the mound
      g.transformSince(s0, 0.16, 0.015, -0.05, -1.26, 0.85, 0.22, 0.97, 0.97, 0.97);
      settleSince(g, s0, 0.04, 0);
    }

    // ---- 5 tumbled beveled ashlar blocks at varied angles
    {
      const blocks = [
        // [x, z, sx, sy, sz, rx, ry, rz, floorY]
        [-0.36, 0.42, 0.42, 0.20, 0.28, 0.15, 0.50, 0.20, 0],
        [0.38, 0.36, 0.36, 0.19, 0.26, -0.26, -0.42, 0.12, 0],
        [-0.24, -0.34, 0.30, 0.19, 0.24, 0.10, 1.02, -0.24, 0],
        [0.44, -0.26, 0.28, 0.17, 0.23, 0.22, 0.34, 0.32, 0],
        [-0.40, -0.14, 0.34, 0.17, 0.25, -0.30, 0.86, 0.40, 0.20]
      ];
      for (const [x, z, sx, sy, sz, rx, ry, rz, fy] of blocks) {
        const s = g.vertCount();
        g.addRotBoxBevel(0, 0, 0, sx, sy, sz, 0.028, rx, ry, rz, 0.78);
        g.transformSince(s, x, 0, z, 0, 0, 0, 1, 1, 1);
        settleSince(g, s, fy || 0, -0.004);
      }
    }

    // ---- 14 jagged stone chunks & pebbles resting naturally around the pile
    {
      const chunks = [
        // [x, z, rx, ry, rz, seed, sharp]
        [-0.10, 0.74, 0.150, 0.105, 0.130, 401, 0.65],
        [0.40, 0.58, 0.125, 0.090, 0.110, 409, 0.60],
        [0.78, 0.12, 0.112, 0.082, 0.100, 419, 0.60],
        [-0.72, -0.10, 0.130, 0.092, 0.120, 431, 0.60],
        [-0.10, -0.70, 0.120, 0.085, 0.105, 443, 0.60],
        [0.36, -0.68, 0.105, 0.075, 0.095, 457, 0.55],
        [-0.56, 0.44, 0.070, 0.052, 0.062, 461, 0.30],
        [0.12, 0.42, 0.060, 0.045, 0.056, 463, 0.30],
        [0.63, 0.36, 0.070, 0.050, 0.062, 467, 0.30],
        [0.68, -0.22, 0.066, 0.048, 0.060, 479, 0.30],
        [0.04, -0.42, 0.056, 0.042, 0.050, 487, 0.30],
        [-0.44, -0.56, 0.064, 0.046, 0.058, 491, 0.30],
        [-0.80, 0.30, 0.054, 0.040, 0.048, 499, 0.30],
        [0.86, -0.04, 0.050, 0.038, 0.046, 503, 0.30]
      ];
      for (const [x, z, rx, ry, rz, seed, sharp] of chunks) {
        const s = g.vertCount();
        g.addFacetedRock(0, 0, 0, rx, ry, rz, 8, 6, seed, sharp > 0.5);
        g.transformSince(s, x, 0, z, 0, (seed % 7) * 0.9, 0, 1, 1, 1);
        settleSince(g, s, 0, -0.012);
      }
    }

    clampGround(g, 0);
    recenterXZ(g, 0);
    return g.build();
  }

  // ==========================================================================
  // 6) iron_cage_gibbet — Weathered timber post, diagonal cross-braces,
  //    forged iron bracket, hanging chain links & slatted gibbet cage
  //    (height ~3.4, cage y = 1.40 .. 2.57)
  // ==========================================================================
  function meshIronCageGibbet() {
    const g = builder();
    const rng = makeRng(0x6B8E);
    const px = -0.46;            // timber post centre X
    const cageX = px + 0.82;     // hanging cage centre X
    const armY = 3.08;           // forged bracket arm height

    // ---- weathered hewn timber post (y 0 .. 3.22) with twisted adze facets
    {
      const ys = [0.00, 0.16, 0.55, 1.05, 1.55, 2.00, 2.45, 2.85, 3.10, 3.22];
      const rs = [0.140, 0.133, 0.125, 0.118, 0.112, 0.106, 0.100, 0.094, 0.091, 0.080];
      const rings = ys.map((y, i) => ({
        y, rx: rs[i], rz: rs[i] * 0.96,
        ox: px + Math.sin(i * 1.3) * 0.008, oz: Math.cos(i * 1.7) * 0.008,
        mod: (a) => 1 + 0.060 * Math.cos(a * 4 + i * 0.55) + 0.020 * Math.cos(a * 8 - i * 0.35)
      }));
      g.addLoft(rings, 16, 0.9, { capBot: true, capTop: true });
    }
    // gnarled knots / burls swelling from the post
    g.addSphere(px + 0.085, 1.12, 0.055, 0.075, 0.105, 0.075, 9, 6, (dx, dy) => 1 + 0.10 * Math.sin(dy * 7 + dx * 5));
    g.addSphere(px - 0.075, 2.02, -0.055, 0.070, 0.095, 0.070, 9, 6, (dx, dy, dz) => 1 + 0.10 * Math.cos(dy * 8 + dz * 5));
    g.addSphere(px + 0.020, 0.62, 0.105, 0.060, 0.075, 0.055, 8, 5, (dx, dy) => 1 + 0.12 * Math.sin(dy * 9));

    // forged iron bands binding the post, studded with rivets
    for (const [by, bw] of [[0.52, 0.085], [1.36, 0.075], [2.52, 0.080]]) {
      g.addBoxBevel(px, by, 0, 0.305, bw, 0.295, 0.018, 0.9);
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) addStud(g, px + sx * 0.075, by, sz * 0.152, 0.018, 6, 4);
    }

    // rough fieldstone packing around the post's foot
    {
      const foot = [[px - 0.15, 0.075, 0.115], [px + 0.13, -0.11, 0.100], [px + 0.05, 0.15, 0.105], [px - 0.07, -0.15, 0.095]];
      for (let i = 0; i < foot.length; i++) {
        const [fx, fz, fr] = foot[i];
        const s = g.vertCount();
        g.addFacetedRock(0, 0, 0, fr, fr * 0.72, fr * 0.86, 7, 5, 510 + i * 13, true);
        g.transformSince(s, fx, 0, fz, 0, i * 1.1, 0, 1, 1, 1);
        settleSince(g, s, 0, -0.012);
      }
    }

    // ---- diagonal cross-braces & timber tie rail
    addBeam(g, [px - 0.05, 1.44, 0.02], [px - 0.56, 0.03, 0.03], 0.095, 0.085, 0.016, 0.9, [0.78, 0.80]);
    addBeam(g, [px - 0.04, 0.92, -0.07], [px - 0.46, 0.03, -0.08], 0.078, 0.072, 0.014, 0.9, [0.80, 0.82]);
    addBeam(g, [px - 0.58, 0.30, -0.06], [px - 0.06, 0.30, -0.05], 0.088, 0.080, 0.016, 0.9);
    // iron pins at the brace joinery
    addStud(g, px - 0.08, 1.37, 0.085, 0.022, 6, 4);
    addStud(g, px - 0.50, 0.14, 0.085, 0.020, 6, 4);
    addStud(g, px - 0.26, 0.30, -0.108, 0.020, 6, 4);
    // small timber wedge foot under the main brace
    {
      const s = g.vertCount();
      g.addFacetedRock(0, 0, 0, 0.13, 0.085, 0.12, 7, 5, 577, true);
      g.transformSince(s, px - 0.55, 0, 0.03, 0, 0.4, 0, 1, 1, 1);
      settleSince(g, s, 0, -0.012);
    }

    // ---- forged iron bracket arm & S-scrolled braces (armY = 3.08)
    addBeam(g, [px - 0.10, armY, 0], [cageX + 0.07, armY, 0], 0.068, 0.058, 0.014, 1.1);
    // strap collar where the arm is bolted to the post
    g.addBoxBevel(px, armY, 0, 0.31, 0.095, 0.30, 0.02, 0.9);
    for (const sz of [-1, 1]) {
      addStud(g, px + 0.08, armY, sz * 0.155, 0.020, 6, 4);
      addStud(g, px - 0.08, armY, sz * 0.155, 0.020, 6, 4);
    }
    // primary S-scroll brace under the arm
    {
      const sb = [
        [0.075, 2.74, 0.036], [0.185, 2.70, 0.034], [0.315, 2.71, 0.032], [0.425, 2.78, 0.030],
        [0.490, 2.87, 0.028], [0.505, 2.97, 0.026], [0.470, 3.030, 0.024], [0.410, 3.040, 0.022],
        [0.370, 3.010, 0.020], [0.365, 2.960, 0.018], [0.395, 2.930, 0.016], [0.432, 2.948, 0.011]
      ].map(([r, y, tr]) => [px + r, y, 0, tr]);
      g.addTube(sampleTube(sb, 2), 8, true, true, 1.2);
      // hanging leaf drop under the scroll belly
      g.addTube(sampleTube([
        [px + 0.27, 2.712, 0, 0.026], [px + 0.26, 2.64, 0.010, 0.022],
        [px + 0.285, 2.585, 0, 0.012], [px + 0.302, 2.552, 0, 0.004]
      ], 2), 6, true, true, 1.2);
    }
    // secondary back-plane scroll brace
    {
      const sb2 = [
        [0.070, 2.86, 0.030], [0.170, 2.82, 0.028], [0.280, 2.85, 0.026], [0.360, 2.91, 0.024],
        [0.390, 2.975, 0.021], [0.360, 3.020, 0.018], [0.325, 2.995, 0.015], [0.325, 2.955, 0.011]
      ].map(([r, y, tr]) => [px + r, y, -0.032, tr]);
      g.addTube(sampleTube(sb2, 2), 7, true, true, 1.2);
    }
    // upswept scroll + hanging hook ring at the arm tip
    {
      const tip = [
        [0.0, 0.0, 0.044], [0.06, 0.045, 0.040], [0.105, 0.095, 0.034], [0.10, 0.15, 0.028],
        [0.06, 0.17, 0.024], [0.02, 0.155, 0.020], [0.012, 0.12, 0.015], [0.04, 0.108, 0.010]
      ].map(([dx, dy, tr]) => [cageX + 0.06 + dx, armY + dy - 0.02, 0, tr]);
      g.addTube(tip, 7, true, true, 1.2);
      addVHoops(g, cageX, armY - 0.070, 0, 0.040, 0.013, 12, 5, 0);
    }
    // small forged link ring on the post top cap
    addVHoops(g, px, 2.70, 0.145, 0.030, 0.012, 10, 4, 0);

    // ---- hanging chain links from arm hook down to the cage crown
    addChain(g, [cageX, armY - 0.095, 0], [cageX, 2.60, 0], 1.2, 0.015, 0.010, rng);

    // ---- slatted wrought-iron gibbet cage (y 1.40 .. 2.57, radius ~0.33)
    addVHoops(g, cageX, 2.618, 0, 0.036, 0.013, 12, 5, HALF_PI);     // crown eye
    addHoop(g, cageX, 2.575, 0, 0.070, 0.020, 18, 6);                // crown ring
    addHoop(g, cageX, 2.42, 0, 0.248, 0.026, 26, 6);
    addHoop(g, cageX, 2.20, 0, 0.312, 0.022, 30, 6);
    addHoop(g, cageX, 1.94, 0, 0.328, 0.022, 30, 6);
    addHoop(g, cageX, 1.68, 0, 0.316, 0.022, 28, 6);
    addHoop(g, cageX, 1.46, 0, 0.252, 0.024, 26, 6);
    addHoop(g, cageX, 1.425, 0, 0.238, 0.034, 26, 7);                // heavy bottom ring

    const N_BARS = 10;
    for (let k = 0; k < N_BARS; k++) {
      const a = HALF_PI + k * TAU / N_BARS;
      const ca = Math.cos(a), sa = Math.sin(a);
      // barrel-curved vertical bar
      g.addTube(sampleTube([
        [cageX + ca * 0.236, 1.435, sa * 0.236, 0.021],
        [cageX + ca * 0.272, 1.56, sa * 0.272, 0.020],
        [cageX + ca * 0.312, 1.76, sa * 0.312, 0.019],
        [cageX + ca * 0.326, 1.95, sa * 0.326, 0.019],
        [cageX + ca * 0.310, 2.16, sa * 0.310, 0.019],
        [cageX + ca * 0.272, 2.34, sa * 0.272, 0.020],
        [cageX + ca * 0.246, 2.425, sa * 0.246, 0.021]
      ], 2), 7, true, true, 1.1);
      // crown rib curving inward to the crown ring
      g.addTube(sampleTube([
        [cageX + ca * 0.245, 2.42, sa * 0.245, 0.019],
        [cageX + ca * 0.212, 2.475, sa * 0.212, 0.018],
        [cageX + ca * 0.150, 2.53, sa * 0.150, 0.017],
        [cageX + ca * 0.075, 2.562, sa * 0.075, 0.016]
      ], 2), 7, true, true, 1.1);
      // rivets where the bars cross the hoops
      for (const [ry, rr] of [[2.20, 0.318], [1.94, 0.334], [1.68, 0.322], [2.42, 0.252]]) {
        addStud(g, cageX + ca * rr, ry, sa * rr, 0.024, 6, 4);
      }
    }
    // bottom grate: 5 crossed flat iron straps + centre boss & finial
    for (let k = 0; k < 5; k++) {
      const a = k * PI / 5;
      g.addRotBox(cageX, 1.432, 0, 0.50, 0.030, 0.046, 0, a, 0, 1.1);
    }
    addHoop(g, cageX, 1.418, 0, 0.070, 0.032, 16, 6);
    addLatheAt(g, [
      [0.062, 1.384], [0.075, 1.404], [0.070, 1.440], [0.045, 1.462], [0.003, 1.468]
    ], 14, cageX, 0, 0, 1.0);
    // 4 downward hanging spike drops at the bottom ring
    for (let k = 0; k < 4; k++) {
      const a = PI / 4 + k * HALF_PI;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube(sampleTube([
        [cageX + ca * 0.238, 1.425, sa * 0.238, 0.030],
        [cageX + ca * 0.246, 1.385, sa * 0.246, 0.022],
        [cageX + ca * 0.250, 1.352, sa * 0.250, 0.005]
      ], 2), 6, true, true, 1.1);
    }
    // front door latch plate, padlock & hinge knuckles (front = +Z)
    g.addBoxBevel(cageX, 1.90, 0.336, 0.100, 0.150, 0.032, 0.010, 1.0);
    addVHoops(g, cageX, 1.842, 0.350, 0.030, 0.011, 12, 5, 0);
    g.addBoxBevel(cageX, 1.788, 0.352, 0.070, 0.070, 0.038, 0.012, 1.0);
    addStud(g, cageX, 1.788, 0.374, 0.010, 5, 3);
    for (const hy of [1.66, 2.20]) {
      addStud(g, cageX - 0.165, hy, 0.288, 0.034, 7, 4);
      g.addRotBox(cageX - 0.155, hy, 0.276, 0.055, 0.035, 0.100, 0, -0.55, 0, 1.0);
    }

    // ---- post cap & forged finial (top y = 3.40)
    g.addBoxBevel(px, 3.235, 0, 0.220, 0.050, 0.215, 0.014, 0.9);
    addLatheAt(g, [
      [0.088, 3.255], [0.094, 3.272], [0.068, 3.292], [0.076, 3.310],
      [0.050, 3.335], [0.032, 3.365], [0.016, 3.392], [0.003, 3.402]
    ], 14, px, 0, 0, 1.0);
    addHoop(g, px, 3.268, 0, 0.090, 0.014, 18, 5);

    // short decorative chain tail hanging from the bracket arm
    addChain(g, [cageX + 0.115, armY - 0.020, 0.022], [cageX + 0.128, armY - 0.285, 0.022], 0.66, 0.010, 0.008, rng);

    clampGround(g, 0);
    recenterXZ(g, 0);
    return g.build();
  }

  // ==========================================================================
  // 7) wagon_wheel_broken — Detailed leaning spoked wooden wagon wheel
  //    (radius ~0.62, segmented felloe, split iron tire, turned hub, 10 spokes
  //    with 2 broken/splintered and a rim-hung stump)
  // ==========================================================================
  function meshWagonWheelBroken() {
    const g = builder();
    const s0 = g.vertCount();
    const R_FELLOE = 0.582, TH_FELLOE = 0.088, W_FELLOE = 0.088;
    const R_TIRE = 0.612, TH_TIRE = 0.032, W_TIRE = 0.074;
    const R_RIM_IN = R_FELLOE - TH_FELLOE;   // 0.494 — spoke tenons seat here

    // ---- 6 segmented timber rim felloes (break gap at angle 0)
    for (let j = 0; j < 6; j++) {
      const gap = 0.042;
      const a0 = j * TAU / 6 + gap, a1 = (j + 1) * TAU / 6 - gap;
      g.addCurvedShell(1, 10, (u, v) => {
        const a = a0 + u * (a1 - a0);
        const r = R_FELLOE + 0.0035 * Math.sin(u * PI * 3 + j * 2.1) + 0.002 * Math.cos(u * 17 + j);
        return [Math.cos(a) * r, Math.sin(a) * r, -W_FELLOE * 0.5 + v * W_FELLOE];
      }, TH_FELLOE, 1.15);
      // small iron joint clamp across each felloe seam on both flanks
      for (const sd of [-1, 1]) {
        for (const end of [a0, a1]) {
          const rj = 0.528;
          // skip the clamp on the open break near angle 0
          if (Math.min(end % TAU, TAU - (end % TAU)) < 0.09) continue;
          g.addRotBoxBevel(Math.cos(end) * rj, Math.sin(end) * rj, sd * (W_FELLOE * 0.5 + 0.008), 0.085, 0.048, 0.020, 0.005, 0, 0, end - HALF_PI, 1.2);
          addStud(g, Math.cos(end) * rj + Math.cos(end) * 0.034, Math.sin(end) * rj + Math.sin(end) * 0.034, sd * (W_FELLOE * 0.5 + 0.018), 0.010, 6, 4);
        }
      }
    }

    // ---- iron tire band, split open near the break, with a curled loose lip
    {
      const t0 = 0.10, t1 = TAU - 0.035;
      g.addCurvedShell(1, 52, (u, v) => {
        const a = t0 + u * (t1 - t0);
        return [Math.cos(a) * R_TIRE, Math.sin(a) * R_TIRE, -W_TIRE * 0.5 + v * W_TIRE];
      }, TH_TIRE, 1.3);
      // torn iron lip curling away at the far end of the band
      g.addTube(sampleTube([
        [Math.cos(t1) * 0.598, Math.sin(t1) * 0.598, -0.022, 0.024],
        [Math.cos(t1 + 0.040) * 0.622, Math.sin(t1 + 0.040) * 0.622, -0.006, 0.021],
        [Math.cos(t1 + 0.105) * 0.642, Math.sin(t1 + 0.105) * 0.642, 0.024, 0.016],
        [Math.cos(t1 + 0.165) * 0.630, Math.sin(t1 + 0.165) * 0.630, 0.056, 0.008]
      ], 3), 6, true, true, 1.3);
      // second torn lip at the start end
      g.addTube(sampleTube([
        [Math.cos(t0) * 0.598, Math.sin(t0) * 0.598, 0.020, 0.022],
        [Math.cos(t0 - 0.030) * 0.610, Math.sin(t0 - 0.030) * 0.610, 0.040, 0.017],
        [Math.cos(t0 - 0.075) * 0.600, Math.sin(t0 - 0.075) * 0.600, 0.068, 0.010],
        [Math.cos(t0 - 0.100) * 0.578, Math.sin(t0 - 0.100) * 0.578, 0.086, 0.004]
      ], 3), 6, true, true, 1.3);
      // 12 iron nail heads on both tire flanks
      for (let k = 0; k < 12; k++) {
        const a = 0.34 + k * TAU / 12;
        const nx = Math.cos(a) * 0.596, ny = Math.sin(a) * 0.596;
        g.addSphere(nx, ny, W_TIRE * 0.5 + 0.003, 0.014, 0.014, 0.010, 7, 4);
        g.addSphere(nx, ny, -W_TIRE * 0.5 - 0.003, 0.014, 0.014, 0.010, 7, 4);
      }
    }

    // ---- turned central hub with iron collars, hub caps & axle socket
    {
      const hs = g.vertCount();
      g.addLathe([
        [0.004, -0.195], [0.078, -0.195], [0.094, -0.180], [0.086, -0.155],
        [0.108, -0.130], [0.126, -0.085], [0.138, -0.040], [0.142, 0.0],
        [0.138, 0.040], [0.126, 0.085], [0.108, 0.130], [0.086, 0.155],
        [0.094, 0.180], [0.078, 0.195], [0.004, 0.195]
      ], 22, 1.05);
      g.transformSince(hs, 0, 0, 0, HALF_PI, 0, 0, 1, 1, 1);
      // forged iron collars
      for (const hz of [-0.128, 0.128]) g.addTorus(0, 0, hz, 0.116, 0.020, 22, 6);
      for (const sd of [-1, 1]) {
        const cs = g.vertCount();
        g.addCylinder(0, 0, 0, 0.088, 0.082, 0.036, 16, true, 0, 0, 1.1);
        g.transformSince(cs, 0, 0, sd * 0.194, HALF_PI, 0, 0, 1, 1, 1);
        g.addBox(0, 0, sd * 0.215, 0.054, 0.054, 0.010, 1.0);     // square axle socket shadow
        for (let k = 0; k < 6; k++) {
          const a = k * PI / 3;
          addStud(g, Math.cos(a) * 0.068, Math.sin(a) * 0.068, sd * 0.213, 0.012, 6, 4);
        }
      }
      // iron linch pin through the outer hub cap
      addBeam(g, [-0.028, -0.024, 0.212], [0.028, 0.026, 0.252], 0.015, 0.015, 0.004, 1.2);
    }

    // ---- 10 turned wooden spokes (2 snapped with splinters + rim-hung stump)
    function spokeTransform(nVerts, angle) {
      g.transformSince(nVerts, 0, 0, 0, 0, 0, angle - HALF_PI, 1, 1, 1);
    }
    function addSpokeRings(angle, rings) {
      const st = g.vertCount();
      g.addLoft(rings, 10, 1.1, { capBot: true, capTop: true });
      spokeTransform(st, angle);
    }
    function addSplinters(angle, baseY, count, lenBase, seed) {
      const rr = makeRng(seed);
      for (let i = 0; i < count; i++) {
        const lx = (rr() - 0.5) * 0.058, lz = (rr() - 0.5) * 0.058;
        const len = lenBase * (0.55 + rr() * 0.80);
        const bx = lx * 2.4 + (rr() - 0.5) * 0.055, bz = lz * 2.4 + (rr() - 0.5) * 0.055;
        const st = g.vertCount();
        g.addTube(sampleTube([
          [lx, baseY - 0.030, lz, 0.018],
          [lx + (bx - lx) * 0.48, baseY + len * 0.46, lz + (bz - lz) * 0.48, 0.011],
          [bx, baseY + len, bz, 0.0025]
        ], 2), 6, true, true, 1.3);
        spokeTransform(st, angle);
      }
    }
    const N_SP = 10;
    for (let k = 0; k < N_SP; k++) {
      const angle = PI / 10 + k * TAU / N_SP;
      if (k === 2) {
        // snapped spoke: stout hub stub with jagged splinters pointing at the rim
        addSpokeRings(angle, [
          { y: 0.092, rx: 0.041, rz: 0.037 }, { y: 0.135, rx: 0.052, rz: 0.046 },
          { y: 0.200, rx: 0.046, rz: 0.041 }, { y: 0.252, rx: 0.040, rz: 0.035 },
          { y: 0.272, rx: 0.030, rz: 0.026 }
        ]);
        addSplinters(angle, 0.266, 5, 0.105, 71);
        // matching jagged stump still wedged in the rim, pointing inward
        addSpokeRings(angle, [
          { y: 0.516, rx: 0.030, rz: 0.027 }, { y: 0.468, rx: 0.039, rz: 0.035 },
          { y: 0.412, rx: 0.034, rz: 0.031 }, { y: 0.368, rx: 0.020, rz: 0.018 },
          { y: 0.345, rx: 0.004, rz: 0.004 }
        ]);
      } else if (k === 8) {
        // second broken spoke: short splintered stub close to the hub
        addSpokeRings(angle, [
          { y: 0.092, rx: 0.041, rz: 0.037 }, { y: 0.135, rx: 0.052, rz: 0.046 },
          { y: 0.176, rx: 0.044, rz: 0.039 }
        ]);
        addSplinters(angle, 0.172, 4, 0.080, 83);
      } else {
        addSpokeRings(angle, [
          { y: 0.092, rx: 0.041, rz: 0.037 }, { y: 0.135, rx: 0.052, rz: 0.046 },
          { y: 0.200, rx: 0.045, rz: 0.040 }, { y: 0.290, rx: 0.037, rz: 0.033 },
          { y: 0.380, rx: 0.033, rz: 0.030 }, { y: 0.468, rx: 0.038, rz: 0.034 },
          { y: 0.520, rx: 0.029, rz: 0.026 }
        ]);
      }
    }
    // iron reinforcing strap bridging two cracked felloes (lower right quadrant)
    {
      const a = 0.96;
      for (const sd of [-1, 1]) {
        g.addRotBoxBevel(Math.cos(a + 0.16) * 0.535, Math.sin(a + 0.16) * 0.535, sd * 0.050, 0.30, 0.060, 0.018, 0.005, 0, 0, a + 0.16 - HALF_PI - HALF_PI, 1.2);
      }
      for (let i = 0; i < 3; i++) {
        const aa = a + 0.06 + i * 0.10;
        for (const sd of [-1, 1]) addStud(g, Math.cos(aa) * 0.535, Math.sin(aa) * 0.535, sd * 0.064, 0.012, 6, 4);
      }
    }

    // ---- lean the wheel back against an unseen wall, ground it & recentre
    g.transformSince(s0, 0, 0.630, 0, 0.255, -0.520, 0, 1, 1, 1);
    settleSince(g, s0, 0, 0);
    clampGround(g, 0);
    recenterXZ(g, s0);
    return g.build();
  }

  // ==========================================================================
  // 8) title_watchtower — Hero ruined Gothic stone watchtower for the outdoor
  //    Campfire Title Screen. Battered plinth, stepped corner buttresses,
  //    projecting gabled portal, hollow upper keep with real pointed lancet
  //    openings, broken merloned crown & ruined round stair turret.
  //    width ~4.4, height ~9.5, depth ~4.2 (ground at y = 0)
  // ==========================================================================
  function meshTitleWatchtower() {
    const g = builder();
    const s0 = g.vertCount();

    // ---- local helper: narrow carved slit window (dark inset + pointed cap)
    function addSlit(x, y0, y1, z, w, ry) {
      const s = g.vertCount();
      const h = y1 - y0, ym = (y0 + y1) * 0.5;
      g.addBox(0, ym, 0.012, w, h, 0.05, 0.7);
      for (const sx of [-1, 1]) g.addBoxBevel(sx * (w * 0.5 + 0.055), ym, 0.045, 0.11, h + 0.10, 0.11, 0.022, 0.7);
      g.addBoxBevel(0, y0 - 0.07, 0.075, w + 0.34, 0.13, 0.17, 0.025, 0.7);
      for (const sx of [-1, 1]) g.addRotBoxBevel(sx * w * 0.30, y1 + 0.095, 0.055, 0.15, w * 0.92, 0.13, 0.022, 0, 0, sx * 0.55, 0.7);
      addStud(g, 0, y1 + 0.185, 0.08, 0.05, 7, 4);
      g.transformSince(s, x, 0, z, 0, ry || 0, 0, 1, 1, 1);
    }

    // ---- local helper: hollow upper wall built in local XY (thickness along Z, +Z = exterior)
    function buildLancetWall(W, T, yBase, topProfile, windows, tx, tz, ry) {
      const sw = g.vertCount();
      const halfW = W * 0.5;
      const topAtX = (x) => {
        let best = yBase;
        for (const seg of topProfile) if (x >= seg.x0 - 1e-6 && x <= seg.x1 + 1e-6) best = Math.max(best, seg.y);
        return best;
      };
      // 1) piers between window columns, cut at top-profile step boundaries
      const sorted = windows.map((w) => ({ x: w.x, xa: w.x - w.w * 0.5, xb: w.x + w.w * 0.5 })).sort((a, b) => a.xa - b.xa);
      const gaps = [];
      let cur = -halfW;
      for (const w of sorted) { gaps.push([cur, w.xa]); cur = w.xb; }
      gaps.push([cur, halfW]);
      for (const [ga, gb] of gaps) {
        if (gb - ga < 0.03) continue;
        const cuts = [ga, gb];
        for (const seg of topProfile) {
          if (seg.x0 > ga + 0.01 && seg.x0 < gb - 0.01) cuts.push(seg.x0);
          if (seg.x1 > ga + 0.01 && seg.x1 < gb - 0.01) cuts.push(seg.x1);
        }
        cuts.sort((a, b) => a - b);
        for (let c = 0; c < cuts.length - 1; c++) {
          const ca = cuts[c], cb = cuts[c + 1];
          if (cb - ca < 0.04) continue;
          const top = topAtX((ca + cb) * 0.5);
          if (top <= yBase + 0.05) continue;
          g.addBoxBevel((ca + cb) * 0.5, (yBase + top) * 0.5, 0, cb - ca + 0.010, top - yBase, T, 0.032, 0.42);
        }
      }
      // 2) window columns: below sill, above arch, twin-order voussoirs, sills, jamb shafts, hood
      for (const w of windows) {
        const h = w.w * 0.5, R = w.w, spring = w.spring, sill = w.sill;
        const vSet = 0.24, vOut = 0.15;
        const riseOut = Math.sqrt((R + vSet) * (R + vSet) - h * h);
        const yCol = spring + riseOut - 0.06;
        const colTop = topAtX(w.x);
        // below sill
        g.addBoxBevel(w.x, (yBase + sill) * 0.5, 0, w.w + 0.010, sill - yBase, T, 0.030, 0.42);
        // above arch
        if (colTop > yCol + 0.03) g.addBoxBevel(w.x, (yCol + colTop) * 0.5, 0, w.w + 0.010, colTop - yCol, T, 0.032, 0.42);
        // inner & outer pointed voussoir orders (proud of the exterior face)
        addPointedVoussoirs(g, w.x, spring, h, R, vSet, T + 0.12, 0.022, 6, { bevel: 0.026, us: 0.42, w: (R * 1.047 / 6) * 1.06 });
        addPointedVoussoirs(g, w.x, spring, h + vSet, R + vSet, vOut, T + 0.05, 0.006, 7, { bevel: 0.022, us: 0.42, w: ((R + vSet) * 1.047 / 7) * 1.06 });
        // moulded projecting sill
        g.addBoxBevel(w.x, sill - 0.065, T * 0.5 + 0.040, w.w + 0.36, 0.15, 0.20, 0.026, 0.42);
        // jamb strips & slender corner colonnettes framing the opening
        for (const sx of [-1, 1]) {
          const jx = w.x + sx * (h + 0.075);
          g.addBoxBevel(jx, (sill + spring) * 0.5, T * 0.5 + 0.010, 0.11, spring - sill, 0.16, 0.020, 0.42);
          const cs = g.vertCount();
          g.addCylinder(0, 0, 0, 0.044, 0.040, spring - sill - 0.10, 10, true, 0, 0, 0.65);
          g.transformSince(cs, jx, (sill + spring) * 0.5, T * 0.5 + 0.095, 0, 0, 0, 1, 1, 1);
        }
        // raised hood mould over the window head with label-stop bosses
        {
          const Rh = R + vSet + vOut + 0.025;
          const hs = h + vSet + vOut + 0.025;
          const pts = [];
          for (let i = 0; i <= 8; i++) { const p = archPt(hs, Rh, spring, -1, i / 8); pts.push([w.x + p.x, p.y, T * 0.5 + 0.060, 0.030]); }
          for (let i = 1; i <= 8; i++) { const p = archPt(hs, Rh, spring, 1, 1 - i / 8); pts.push([w.x + p.x, p.y, T * 0.5 + 0.060, 0.030]); }
          g.addTube(pts, 7, true, true, 0.7);
          for (const sx of [-1, 1]) addStud(g, w.x + sx * (h + vSet + vOut + 0.03), spring - 0.03, T * 0.5 + 0.060, 0.050, 7, 4);
        }
      }
      g.transformSince(sw, tx, 0, tz, 0, ry, 0, 1, 1, 1);
    }

    function addMerlon(x, yBase, z, w, h, d, rx, ry, rz) {
      const s = g.vertCount();
      g.addBoxBevel(0, 0, 0, w, h, d, 0.028, 0.42);
      g.transformSince(s, x, yBase + h * 0.5, z, rx || 0, ry || 0, rz || 0, 1, 1, 1);
    }

    // ======================================================================
    // A) battered wider stone base plinth (y 0 .. 1.72)
    // ======================================================================
    g.addBoxBevel(0, 0.13, 0, 4.40, 0.26, 3.72, 0.045, 0.42);
    g.addBox(0, 0.82, 0, 4.16, 1.14, 3.52, 0.40, 0.885, 0.885);
    g.addBoxBevel(0, 1.47, 0, 3.96, 0.18, 3.36, 0.035, 0.42);
    g.addBoxBevel(0, 1.64, 0, 3.80, 0.16, 3.20, 0.030, 0.42);
    // front entrance steps & threshold landing
    g.addBoxBevel(0, 0.075, 1.930, 1.70, 0.15, 0.34, 0.028, 0.45);
    g.addBoxBevel(0, 0.225, 1.800, 1.56, 0.15, 0.32, 0.028, 0.45);
    g.addBoxBevel(0, 0.375, 1.670, 1.42, 0.15, 0.30, 0.028, 0.45);
    g.addBoxBevel(0, 0.525, 1.560, 1.28, 0.16, 0.46, 0.028, 0.45);
    // battered corner buttresses on the plinth
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      g.addBox(sx * 1.80, 0.78, sz * 1.58, 0.80, 1.14, 0.76, 0.42, 0.86, 0.86);
      g.addBox(sx * 1.77, 1.60, sz * 1.55, 0.62, 0.50, 0.60, 0.45, 0.72, 0.72);
    }
    // a few weathered stones bedded on the plinth ledge
    {
      const rocks = [[-2.03, 1.80, 0.13, 811], [1.92, 1.84, 0.11, 823], [2.02, -1.70, 0.12, 829], [-1.96, -1.78, 0.10, 839]];
      for (const [rx, rz, rr, seed] of rocks) {
        const st = g.vertCount();
        g.addFacetedRock(0, 0, 0, rr, rr * 0.7, rr * 0.85, 7, 5, seed, true);
        g.transformSince(st, rx, 0, rz, 0, seed, 0, 1, 1, 1);
        settleSince(g, st, 0.26, -0.01);
      }
    }

    // ======================================================================
    // B) lower solid keep (y 1.72 .. 4.20) + stepped corner buttresses
    // ======================================================================
    g.addBoxBevel(0, 2.96, 0, 3.30, 2.46, 3.06, 0.045, 0.36);
    g.addBoxBevel(0, 2.86, 0, 3.40, 0.13, 3.16, 0.028, 0.36);
    {
      const specs = [[1, 1, 3.32, 0], [-1, 1, 4.44, 1], [-1, -1, 4.90, 1], [1, -1, 3.74, 0]];
      for (const [sx, sz, topY, capped] of specs) {
        const bx = sx * 1.71, bz = sz * 1.59;
        g.addBox(bx, 2.40, bz, 0.56, 1.42, 0.54, 0.42, 0.86, 0.86);
        if (topY > 3.36) g.addBox(bx, (3.10 + topY) * 0.5, bz, 0.46, topY - 3.10, 0.44, 0.44, 0.80, 0.80);
        if (capped) g.addBox(bx, topY + 0.045, bz, 0.42, 0.09, 0.40, 0.44, 0.55, 0.55);
        else g.addRotBoxBevel(bx + 0.05, topY + 0.02, bz - 0.02, 0.28, 0.20, 0.26, 0.035, 0.14, 0.4, 0.30, 0.42);
      }
    }

    // ======================================================================
    // C) projecting gabled Gothic entrance portal (front +Z, z 1.36 .. 2.03)
    // ======================================================================
    {
      for (const sx of [-1, 1]) {
        const px = sx * 0.61;
        g.addBoxBevel(px, 0.30, 1.75, 0.48, 0.60, 0.64, 0.035, 0.42);           // plinth
        g.addBoxBevel(px, 1.78, 1.73, 0.40, 2.96, 0.60, 0.035, 0.40);           // pier y 0.30..3.26
        g.addBoxBevel(px, 2.90, 1.73, 0.46, 0.18, 0.66, 0.028, 0.42);           // impost
        // engaged corner colonnette + base & capital
        const cs = g.vertCount();
        g.addCylinder(0, 0, 0, 0.085, 0.078, 2.36, 14, true, 0, 0, 0.7);
        g.transformSince(cs, sx * 0.82, 1.64, 1.93, 0, 0, 0, 1, 1, 1);
        addLatheAt(g, [[0.085, 0.44], [0.130, 0.48], [0.128, 0.54], [0.100, 0.60], [0.086, 0.64]], 14, sx * 0.82, 0, 1.93, 0.8);
        addLatheAt(g, [[0.080, 2.74], [0.112, 2.78], [0.104, 2.82], [0.136, 2.88], [0.150, 2.92], [0.050, 2.935]], 14, sx * 0.82, 0, 1.93, 0.8);
      }
      // dark backing + vertical oak planks + arch head
      g.addBox(0, 1.86, 1.548, 0.86, 2.66, 0.05, 0.9);
      g.addBox(0, 3.05, 1.552, 0.82, 0.62, 0.05, 0.9);
      for (let i = 0; i < 5; i++) {
        const dx = -0.336 + i * 0.168;
        g.addBoxBevel(dx, 1.56, 1.596, 0.160, 2.50, 0.075, 0.014, 1.0);
      }
      // iron strap hinges + ring pull
      for (const hy of [1.24, 2.20]) {
        g.addBoxBevel(0, hy, 1.640, 0.780, 0.085, 0.022, 0.008, 1.1);
        for (let i = 0; i < 5; i++) addStud(g, -0.32 + i * 0.16, hy, 1.654, 0.018, 6, 4);
      }
      addVHoops(g, 0.05, 1.62, 1.665, 0.075, 0.016, 14, 6, 0);
      addStud(g, 0.05, 1.70, 1.665, 0.032, 8, 5);

      // porch arch: opening half-span 0.40, spring 2.98, R = 0.80 (equilateral), centre offset 0.40
      addPointedVoussoirs(g, 0, 2.98, 0.40, 0.80, 0.22, 0.46, 1.775, 6, { bevel: 0.028, us: 0.45, w: 0.150 });
      addPointedVoussoirs(g, 0, 2.98, 0.62, 1.02, 0.15, 0.40, 1.752, 7, { bevel: 0.024, us: 0.45, w: 0.182 });
      // stepped gable spandrel blocks behind the arch orders (front face at z = 1.93)
      for (const sx of [-1, 1]) {
        g.addBoxBevel(sx * 0.800, 3.20, 1.65, 0.26, 0.50, 0.56, 0.030, 0.45);
        g.addBoxBevel(sx * 0.660, 3.62, 1.65, 0.42, 0.42, 0.56, 0.030, 0.45);
        g.addBoxBevel(sx * 0.420, 3.92, 1.65, 0.62, 0.36, 0.56, 0.030, 0.45);
      }
      // gable crest & crocket finial
      g.addBox(0, 4.13, 1.70, 1.30, 0.22, 0.52, 0.42, 0.72, 0.92);
      addLatheAt(g, [[0.090, 4.20], [0.110, 4.24], [0.075, 4.28], [0.060, 4.34], [0.040, 4.40], [0.018, 4.470], [0.003, 4.505]], 12, 0, 0, 1.70, 0.9);
      for (const sx of [-1, 1]) addStud(g, sx * 0.52, 4.27, 1.90, 0.07, 8, 5);

      // hood mould over the porch arch
      {
        const Rh = 1.23, hs = 0.83;
        const pts = [];
        for (let i = 0; i <= 10; i++) { const p = archPt(hs, Rh, 2.98, -1, i / 10); pts.push([p.x, p.y, 1.965, 0.040]); }
        for (let i = 1; i <= 10; i++) { const p = archPt(hs, Rh, 2.98, 1, 1 - i / 10); pts.push([p.x, p.y, 1.965, 0.040]); }
        g.addTube(pts, 8, true, true, 0.8);
        for (const sx of [-1, 1]) {
          addStud(g, sx * hs, 2.94, 1.965, 0.075, 9, 5);
          // crocket buds along the hood
          for (const t of [0.72, 0.90]) {
            const p = archPt(hs, Rh, 2.98, sx, t);
            addStud(g, p.x + p.rx * 0.05, p.y + p.ry * 0.05, 1.965, 0.046, 7, 4);
          }
        }
      }
    }

    // ---- lower keep slit windows (front flanks, both sides, back)
    addSlit(-1.16, 2.05, 3.25, 1.53, 0.16, 0);
    addSlit(1.16, 2.05, 3.25, 1.53, 0.16, 0);
    addSlit(1.74, 2.12, 3.28, 0, 0.16, HALF_PI);
    addSlit(-1.74, 2.12, 3.28, 0, 0.16, -HALF_PI);
    addSlit(0, 2.10, 3.30, -1.74, 0.16, PI);

    // ======================================================================
    // D) hollow upper keep (y 4.16 .. ~9.0) with real pointed lancet openings
    // ======================================================================
    const U_BASE = 4.16;
    g.addBoxBevel(0, 4.25, 0, 3.22, 0.20, 2.98, 0.03, 0.36);            // interior floor slab
    // front wall (+Z): two lancets, stepped broken top
    buildLancetWall(3.30, 0.34, U_BASE,
      [{ x0: -1.65, x1: -0.92, y: 8.86 }, { x0: -0.92, x1: 0.20, y: 8.44 }, { x0: 0.20, x1: 1.65, y: 7.98 }],
      [{ x: -0.62, w: 0.56, sill: 5.42, spring: 6.92 }, { x: 0.62, w: 0.56, sill: 5.42, spring: 6.92 }],
      0, 1.36, 0);
    // back wall (-Z, local x maps to -world x): two lancets, tall right-hand remnant
    buildLancetWall(3.30, 0.34, U_BASE,
      [{ x0: -1.65, x1: -0.92, y: 7.98 }, { x0: -0.92, x1: 0.30, y: 8.62 }, { x0: 0.30, x1: 1.65, y: 9.03 }],
      [{ x: -0.62, w: 0.56, sill: 5.42, spring: 6.92 }, { x: 0.62, w: 0.56, sill: 5.42, spring: 6.92 }],
      0, -1.36, PI);
    // right wall (+X): one wide lancet
    buildLancetWall(2.72, 0.34, U_BASE,
      [{ x0: -1.36, x1: 1.36, y: 8.16 }],
      [{ x: 0, w: 0.62, sill: 5.52, spring: 7.02 }],
      1.48, 0, HALF_PI);
    // left wall (-X): one wide lancet, stepped broken top
    buildLancetWall(2.72, 0.34, U_BASE,
      [{ x0: -1.36, x1: -0.42, y: 8.70 }, { x0: -0.42, x1: 1.36, y: 8.26 }],
      [{ x: 0, w: 0.62, sill: 5.52, spring: 7.05 }],
      -1.48, 0, -HALF_PI);

    // string course / lancet sill band wrapping the upper keep
    g.addBoxBevel(0, 5.295, 1.36, 3.50, 0.14, 0.44, 0.030, 0.40);
    g.addBoxBevel(0, 5.295, -1.36, 3.50, 0.14, 0.44, 0.030, 0.40);
    g.addBoxBevel(1.48, 5.295, 0, 0.44, 0.14, 2.90, 0.030, 0.40);
    g.addBoxBevel(-1.48, 5.295, 0, 0.44, 0.14, 2.90, 0.030, 0.40);

    // clasping corner buttresses rising the full height of the upper keep (varied tops)
    for (const [bx, bz, ty] of [[-1.55, 1.42, 9.02], [1.55, 1.42, 8.34], [1.55, -1.42, 8.50], [-1.55, -1.42, 8.95]]) {
      const lowTop = ty - 0.55;
      g.addBox(bx, (U_BASE + lowTop) * 0.5, bz, 0.46, lowTop - U_BASE, 0.46, 0.44, 0.84, 0.84);
      g.addBox(bx, ty - 0.26, bz, 0.38, 0.52, 0.38, 0.46, 0.62, 0.62);
      if (ty < 8.6) {
        // broken cap: tilted stub instead of clean weathering
        g.addRotBoxBevel(bx, ty + 0.02, bz, 0.32, 0.16, 0.32, 0.03, 0.12, 0.35, 0.20, 0.42);
      } else {
        g.addBoxBevel(bx, ty + 0.03, bz, 0.30, 0.09, 0.30, 0.022, 0.42);
      }
    }

    // crenellation merlons (some missing / broken / tilted) on the broken wall tops
    // front wall (z = 1.36)
    addMerlon(-1.42, 8.86, 1.36, 0.42, 0.34, 0.40);
    addMerlon(-1.00, 8.86, 1.36, 0.24, 0.16, 0.38, 0.06, 0.05, -0.10);
    addMerlon(-0.62, 8.44, 1.36, 0.42, 0.32, 0.40);
    addMerlon(-0.13, 8.44, 1.36, 0.34, 0.20, 0.38, 0.12, 0.10, -0.24);
    addMerlon(0.46, 7.98, 1.36, 0.34, 0.14, 0.38);
    // back wall (z = -1.36)
    addMerlon(-1.42, 9.03, -1.36, 0.42, 0.34, 0.40);
    addMerlon(-0.86, 9.03, -1.36, 0.42, 0.34, 0.40);
    addMerlon(-0.42, 9.03, -1.36, 0.26, 0.15, 0.38, -0.08, 0.1, 0.16);
    addMerlon(0.34, 8.62, -1.36, 0.42, 0.32, 0.40);
    addMerlon(0.80, 8.62, -1.36, 0.34, 0.19, 0.38, 0.10, -0.08, 0.20);
    addMerlon(1.22, 7.98, -1.36, 0.30, 0.13, 0.38);
    // right wall (x = 1.48)
    addMerlon(1.48, 8.16, -0.95, 0.40, 0.32, 0.40);
    addMerlon(1.48, 8.16, -0.28, 0.34, 0.18, 0.38, 0.10, 0.08, 0.22);
    addMerlon(1.48, 8.16, 0.38, 0.40, 0.32, 0.40);
    // left wall (x = -1.48)
    addMerlon(-1.48, 8.26, -1.04, 0.40, 0.30, 0.40);
    addMerlon(-1.48, 8.26, -0.48, 0.28, 0.14, 0.38, -0.08, 0.05, -0.14);
    addMerlon(-1.48, 8.70, 0.30, 0.40, 0.32, 0.40);
    addMerlon(-1.48, 8.70, 0.96, 0.40, 0.32, 0.40);
    // tumbled rubble lumps resting on free wall-head ledges & the tall buttress cap
    const lumps = [[0.95, 7.98, 1.36, 0.15, 911], [-0.12, 8.62, -1.36, 0.15, 919], [1.48, 8.16, 0.85, 0.14, 929], [-1.48, 8.70, 0.63, 0.12, 937], [-1.55, 9.05, 1.42, 0.10, 941]];
    for (const [lx, ly, lz, lr, seed] of lumps) {
      const st = g.vertCount();
      g.addFacetedRock(0, 0, 0, lr, lr * 0.66, lr * 0.85, 7, 5, seed, true);
      g.transformSince(st, lx, 0, lz, 0, seed * 0.7, 0, 1, 1, 1);
      settleSince(g, st, ly, -0.015);
    }

    // ======================================================================
    // E) ruined round stair turret rising from the back-left corner to y=9.5
    // ======================================================================
    {
      const tx0 = -1.30, tz0 = -1.18;
      const rings = [
        [1.30, 0.66], [1.75, 0.64], [3.20, 0.62], [4.10, 0.61], [4.36, 0.58],
        [5.60, 0.575], [6.80, 0.565], [7.90, 0.555], [8.55, 0.545], [8.64, 0.50], [8.86, 0.505], [9.02, 0.47]
      ];
      g.addLoft(rings.map(([y, r], i) => ({
        y, rx: r, rz: r, ox: tx0, oz: tz0,
        mod: (a) => 1 + 0.020 * Math.cos(a * 9 + i * 1.1) + 0.008 * Math.cos(a * 17)
      })), 20, 0.42, { capTop: true, capBot: true });
      // broken conical spire crown reaching y = 9.50
      const spire = [[9.00, 0.50], [9.14, 0.42], [9.30, 0.30], [9.42, 0.17], [9.50, 0.05]];
      g.addLoft(spire.map(([y, r], i) => ({
        y, rx: r, rz: r, ox: tx0 + 0.018 * i, oz: tz0 - 0.014 * i,
        mod: (a) => 1 + 0.060 * Math.cos(a * 6 + i * 1.3)
      })), 14, 0.5, { capTop: true, capBot: true });
      // turret string courses
      for (const [by, br] of [[4.20, 0.625], [5.55, 0.60], [6.95, 0.59], [8.10, 0.58], [8.90, 0.535]]) {
        addHoop(g, tx0, by, tz0, br, 0.032, 22, 5);
      }
      // narrow lancet slits around the visible turret faces
      const slits = [[0.32, 5.62, 6.22], [0.32, 7.02, 7.62], [1.08, 6.28, 6.88], [1.08, 7.90, 8.42], [-0.25, 7.20, 7.75]];
      for (const [ang, ya, yb] of slits) {
        const rx = tx0 + Math.cos(ang) * 0.548, rz = tz0 + Math.sin(ang) * 0.548;
        addSlit(rx, ya, yb, rz, 0.14, HALF_PI - ang);
      }
    }

    clampGround(g, 0);
    recenterXZ(g, s0);
    return g.build();
  }

  // ==========================================================================
  // 9) title_arch_ruin — Crumbling ruined Gothic stone archway & weathered
  //    half-timbered dark village wall flank with broken rafters & beam lintels
  //    width ~6.0-6.2, height ~5.2 (ground at y = 0, front = +Z)
  // ==========================================================================
  function meshTitleArchRuin() {
    const g = builder();
    const s0 = g.vertCount();

    // ---- helper: jagged splintered timber tuft at a broken beam end
    function addTuft(p, dir, len, spread, seed, n) {
      const rr = makeRng(seed);
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const dx = dir[0] / dl, dy = dir[1] / dl, dz = dir[2] / dl;
      const ax = Math.abs(dy) > 0.8 ? [1, 0, 0] : [0, 1, 0];
      let ux = dy * ax[2] - dz * ax[1], uy = dz * ax[0] - dx * ax[2], uz = dx * ax[1] - dy * ax[0];
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      for (let i = 0; i < (n || 3); i++) {
        const a = rr() * TAU, m = rr() * spread;
        const ox = (ux * Math.cos(a) + vx * Math.sin(a)) * m;
        const oy = (uy * Math.cos(a) + vy * Math.sin(a)) * m;
        const oz = (uz * Math.cos(a) + vz * Math.sin(a)) * m;
        const L = len * (0.5 + rr() * 0.8);
        g.addTube([
          [p[0] - dx * 0.03 + ox * 0.25, p[1] - dy * 0.03 + oy * 0.25, p[2] - dz * 0.03 + oz * 0.25, 0.030],
          [p[0] + dx * L * 0.5 + ox * 0.6, p[1] + dy * L * 0.5 + oy * 0.6, p[2] + dz * L * 0.5 + oz * 0.6, 0.016],
          [p[0] + dx * L + ox, p[1] + dy * L + oy, p[2] + dz * L + oz, 0.003]
        ], 5, true, true, 1.0);
      }
    }

    // ======================================================================
    // A) CRUMBLING STONE ARCHWAY (arch centreline x = -0.58, opening half-span 0.88)
    // ======================================================================
    const AX = -0.58, HS = 0.88, SPRING = 2.74, R1 = 1.76, ZARCH = 0.05;
    // ---- left pier (x -2.68 .. -1.48 -> centre -2.08)
    g.addBoxBevel(-2.08, 0.22, 0.06, 1.30, 0.44, 1.20, 0.040, 0.45);      // plinth
    g.addBoxBevel(-2.08, 1.54, 0.05, 1.12, 2.20, 1.00, 0.045, 0.42);      // shaft y 0.44..2.64
    g.addBoxBevel(-2.08, 2.71, 0.05, 1.28, 0.18, 1.14, 0.030, 0.45);      // impost y 2.62..2.80
    g.addBoxBevel(-2.14, 3.72, 0.04, 0.80, 1.84, 0.90, 0.040, 0.42);      // upper pier y 2.80..4.64
    g.addBoxBevel(-2.10, 4.79, 0.04, 1.04, 0.34, 0.96, 0.035, 0.42);      // parapet y 4.62..4.96
    // engaged colonnettes + bases + capitals on the pier front
    for (const cx of [-2.50, -1.66]) {
      g.addCylinder(cx, 1.52, 0.555, 0.085, 0.078, 1.94, 12, true, 0, 0, 0.75);
      addLatheAt(g, [[0.085, 0.44], [0.125, 0.47], [0.128, 0.54], [0.100, 0.59], [0.086, 0.64]], 14, cx, 0, 0.555, 0.85);
      addLatheAt(g, [[0.078, 2.42], [0.100, 2.45], [0.096, 2.50], [0.130, 2.56], [0.148, 2.60], [0.060, 2.615]], 14, cx, 0, 0.555, 0.85);
    }
    // carved heraldic shield + cross relief on the pier front
    g.addRotBoxBevel(-2.08, 1.56, 0.562, 0.30, 0.40, 0.064, 0.022, 0, 0, 0, 0.9);
    addStud(g, -2.08, 1.56, 0.605, 0.088, 9, 5);
    g.addBoxBevel(-2.08, 1.56, 0.615, 0.24, 0.045, 0.035, 0.010, 1.0);
    g.addBoxBevel(-2.08, 1.56, 0.615, 0.045, 0.30, 0.035, 0.010, 1.0);
    // parapet merlons on the left pier (top reaches y = 5.20)
    {
      let s = g.vertCount();
      g.addBoxBevel(0, 0, 0, 0.36, 0.24, 0.88, 0.026, 0.42);
      g.transformSince(s, -2.42, 5.08, 0.04, 0, 0, 0, 1, 1, 1);
      s = g.vertCount();
      g.addBoxBevel(0, 0, 0, 0.36, 0.24, 0.88, 0.026, 0.42);
      g.transformSince(s, -1.88, 5.08, 0.04, 0, 0, 0, 1, 1, 1);
      s = g.vertCount();
      g.addBoxBevel(0, 0, 0, 0.22, 0.15, 0.84, 0.026, 0.42);
      g.transformSince(s, -1.60, 5.03, 0.04, 0.10, 0.12, -0.20, 1, 1, 1);
    }

    // ---- right pier (x 0.30 .. 1.04 -> centre 0.67) with broken crown
    g.addBoxBevel(0.67, 0.22, 0.06, 0.90, 0.44, 1.08, 0.035, 0.45);
    g.addBoxBevel(0.67, 1.54, 0.04, 0.74, 2.20, 0.92, 0.040, 0.42);
    g.addBoxBevel(0.67, 2.71, 0.04, 0.86, 0.18, 1.02, 0.030, 0.45);
    // broken crown blocks (stair-stepped ragged masonry)
    g.addBox(0.64, 2.96, 0.02, 0.56, 0.32, 0.84, 0.42, 0.86, 0.86);
    g.addBox(0.80, 3.14, 0.03, 0.46, 0.22, 0.72, 0.42, 0.78, 0.82);
    g.addRotBoxBevel(0.62, 3.27, 0.00, 0.36, 0.22, 0.60, 0.030, 0.10, 0.20, 0.16, 0.42);
    {
      const s = g.vertCount();
      g.addFacetedRock(0, 0, 0, 0.17, 0.12, 0.16, 7, 5, 953, true);
      g.transformSince(s, 0.84, 0, 0.10, 0, 0.6, 0, 1, 1, 1);
      settleSince(g, s, 3.12, -0.02);
    }

    // ---- carved pointed arch voussoirs (left arc intact, right arc shattered!)
    // inner order (R = 1.76, radial 0.24, depth 0.70)
    addPointedVoussoirs(g, AX, SPRING, HS, R1, 0.24, 0.70, ZARCH, 8, { sides: [-1], bevel: 0.034, us: 0.42 });
    // fractured apex block (hanging on the left half)
    {
      const p = archPt(HS, R1, SPRING, -1, 0.975);
      const rx = Math.atan2(p.ry, p.rx) - HALF_PI + 0.10;
      g.addRotBoxBevel(AX + p.x + p.rx * 0.12, p.y + p.ry * 0.12 - 0.02, ZARCH - 0.01, 0.130, 0.24, 0.64, 0.030, 0, 0, rx, 0.42);
      g.addFacetedRock(AX + p.x + p.rx * 0.10, p.y + p.ry * 0.10, ZARCH - 0.06, 0.14, 0.13, 0.24, 6, 4, 971, false);
    }
    // outer order (R = 2.00, radial 0.15, depth 0.56) — left arc
    addPointedVoussoirs(g, AX, SPRING, 1.12, 2.00, 0.15, 0.56, 0.00, 9, { sides: [-1], bevel: 0.028, us: 0.42 });
    // right arc springers (3 inner blocks, 2 outer blocks) + one dangling fractured voussoir
    addPointedVoussoirs(g, AX, SPRING, HS, R1, 0.24, 0.70, ZARCH, 3, { sides: [1], t0: 0.0, t1: 0.42, count: 3, bevel: 0.034, us: 0.42 });
    addPointedVoussoirs(g, AX, SPRING, 1.12, 2.00, 0.15, 0.56, 0.00, 2, { sides: [1], t0: 0.0, t1: 0.30, count: 2, bevel: 0.028, us: 0.42 });
    {
      const p = archPt(HS, R1, SPRING, 1, 0.525);
      const rx = Math.atan2(p.ry, p.rx) - HALF_PI + 0.30;
      g.addRotBoxBevel(AX + p.x + p.rx * 0.055, p.y + p.ry * 0.055 - 0.07, ZARCH - 0.02, 0.236, 0.235, 0.66, 0.032, 0, 0.08, rx, 0.42);
      // jagged fracture chunk at the start of the dangling block
      const q = archPt(HS, R1, SPRING, 1, 0.43);
      g.addFacetedRock(AX + q.x + q.rx * 0.10, q.y + q.ry * 0.10, ZARCH + 0.02, 0.13, 0.12, 0.20, 6, 4, 983, false);
    }

    // ---- stepped spandrel fill masonry behind the arch (front face z = 0.26)
    {
      const sp = [
        [-2.10, 3.38, 0.80, 1.16],
        [-1.96, 4.12, 1.08, 0.32],
        [-1.76, 4.40, 1.48, 0.24],
        [-1.60, 4.60, 1.80, 0.16],
        [-1.88, 4.75, 1.24, 0.14],
        [-1.16, 4.72, 0.88, 0.10]
      ];
      for (const [cx, cy, w, h] of sp) g.addBoxBevel(cx, cy, -0.02, w, h, 0.56, 0.032, 0.42);
      // jagged tilted break block & raw rubble chunks where the arch collapsed at the apex
      g.addRotBoxBevel(-0.76, 4.70, -0.02, 0.36, 0.12, 0.52, 0.030, 0.06, 0.15, -0.16, 0.42);
      const brk = [[-0.60, 4.585, 0.075, 0.125, 0.105, 0.21, 991], [-0.70, 4.80, -0.02, 0.11, 0.095, 0.17, 997], [-0.95, 4.50, 0.20, 0.10, 0.09, 0.13, 1009]];
      for (const [bx, by, bz, rx, ry, rz, seed] of brk) {
        g.addFacetedRock(bx, by, bz, rx, ry, rz, 7, 5, seed, false);
      }
    }

    // ---- projecting stone hood mould over the left arc, snapped at the break
    {
      const RH = 2.18, HSH = RH - (R1 - HS);
      const pts = [];
      pts.push([AX - HSH, 2.62, 0.365, 0.038], [AX - HSH + 0.004, 2.69, 0.365, 0.044]);
      for (let i = 0; i <= 14; i++) {
        const p = archPt(HSH, RH, SPRING, -1, i / 14 * 0.955);
        pts.push([AX + p.x, p.y, 0.365, 0.045]);
      }
      g.addTube(pts, 8, true, true, 0.9);
      addStud(g, AX - HSH, 2.60, 0.365, 0.072, 9, 5);            // left label stop
      // snapped open end tube stub at the apex break
      const pe = archPt(HSH, RH, SPRING, -1, 0.955);
      const pn = archPt(HSH, RH, SPRING, -1, 0.975);
      g.addTube([[AX + pe.x, pe.y, 0.365, 0.044], [AX + pn.x, pn.y + 0.02, 0.375, 0.032], [AX + pn.x - 0.06, pn.y - 0.04, 0.40, 0.016]], 7, true, true, 0.9);
      // right springer hood stub
      const rpts = [[AX + HSH, 2.63, 0.365, 0.036], [AX + HSH - 0.002, 2.70, 0.365, 0.044]];
      for (let i = 0; i <= 4; i++) {
        const p = archPt(HSH, RH, SPRING, 1, i / 4 * 0.33);
        rpts.push([AX + p.x, p.y, 0.365, 0.044]);
      }
      g.addTube(rpts, 8, true, true, 0.9);
      addStud(g, AX + HSH, 2.60, 0.365, 0.070, 9, 5);            // right label stop
    }

    // ---- weathered broken timber lintel beam shoring the left arch springer
    addBeam(g, [-2.66, 3.07, 0.572], [-1.74, 3.01, 0.572], 0.20, 0.24, 0.028, 0.9);
    addTuft([-1.74, 3.01, 0.572], [0.92, -0.06, 0], 0.24, 0.075, 1201, 4);
    // iron strap + rivets binding the timber lintel
    g.addBoxBevel(-2.38, 3.065, 0.575, 0.055, 0.262, 0.212, 0.012, 1.0);
    addStud(g, -2.38, 3.14, 0.682, 0.020, 6, 4);
    addStud(g, -2.38, 2.99, 0.682, 0.020, 6, 4);

    // ======================================================================
    // B) VILLAGE FLANK: stone ground story + jettied half-timbered upper wall
    // ======================================================================
    // ---- stone ground story (x 1.04 .. 3.22, z -0.36..0.36)
    {
      const courses = [
        [0.39, 0.74, [[1.620, 1.16], [2.630, 0.86], [3.140, 0.19]]],
        [1.16, 0.74, [[1.390, 0.70], [2.180, 0.88], [2.930, 0.62]]],
        [1.92, 0.74, [[1.720, 1.36], [2.710, 0.62]]]
      ];
      let ci = 0;
      for (const [cy, ch, blks] of courses) {
        for (const [cx, cw] of blks) {
          const jz = 0.012 * Math.sin(ci * 2.1 + 0.4);
          const jy = 0.010 * Math.cos(ci * 1.7);
          g.addBoxBevel(cx, cy + jy, jz, cw, ch, 0.72, 0.034, 0.42);
          ci++;
        }
      }
      // broken top-right corner chunk & tumbled right-edge stones
      g.addRotBoxBevel(3.10, 2.06, 0.03, 0.30, 0.44, 0.62, 0.035, 0.10, 0.15, -0.22, 0.42);
      const edgeRocks = [[3.10, 0.88, 0.14, 1051], [3.08, 1.52, 0.12, 1061], [3.14, 0.24, 0.16, 1063]];
      for (const [rx, ry, rr, seed] of edgeRocks) {
        const s = g.vertCount();
        g.addFacetedRock(0, 0, 0, rr, rr * 0.72, rr * 0.86, 7, 5, seed, true);
        g.transformSince(s, rx, 0, 0.02, 0, seed * 0.3, 0, 1, 1, 1);
        settleSince(g, s, ry, -0.012);
      }
    }

    // ---- shuttered timber window in the stone story (centre x = 2.06)
    {
      const wx = 2.06, wy = 1.44;
      g.addBox(wx, wy, 0.362, 0.62, 0.84, 0.05, 0.8);                        // dark recess
      for (const [bx, by, bw, bh, bz] of [[0, -0.45, 0.88, 0.10, 0.40], [0, 0.45, 0.88, 0.11, 0.40], [-0.345, 0, 0.10, 0.90, 0.40], [0.345, 0, 0.10, 0.90, 0.40]]) {
        g.addBoxBevel(wx + bx, wy + by, bz, bw, bh, 0.12, 0.018, 0.9);
      }
      // three weathered shutter planks (one hanging slightly ajar)
      g.addRotBoxBevel(wx - 0.185, wy, 0.408, 0.185, 0.80, 0.045, 0.012, 0.02, 0, 0.05, 1.0);
      g.addBoxBevel(wx, wy, 0.412, 0.185, 0.80, 0.045, 0.012, 1.0);
      g.addBoxBevel(wx + 0.185, wy, 0.410, 0.185, 0.80, 0.045, 0.012, 1.0);
      // iron strap hinges
      for (const hy of [1.20, 1.68]) g.addBoxBevel(wx - 0.05, hy, 0.438, 0.52, 0.060, 0.020, 0.006, 1.1);
      // small pointed relieving arch stones above the window
      for (const sx of [-1, 1]) g.addRotBoxBevel(wx + sx * 0.24, 1.98, 0.40, 0.12, 0.56, 0.14, 0.022, 0, 0, sx * 0.72, 0.42);
    }

    // ---- jettied bressummer beam + carved timber corbel brackets
    addBeam(g, [0.98, 2.42, 0.50], [3.21, 2.42, 0.50], 0.24, 0.26, 0.030, 0.9);
    addTuft([3.21, 2.42, 0.50], [0.98, 0.04, 0], 0.20, 0.07, 1301, 3);
    for (const bx of [1.18, 1.72, 2.26, 2.80]) {
      addBeam(g, [bx, 1.86, 0.36], [bx, 2.315, 0.585], 0.12, 0.11, 0.020, 0.9, [0.82, 0.86]);
      g.addBoxBevel(bx, 1.80, 0.39, 0.15, 0.17, 0.13, 0.024, 0.9);
    }
    // iron anchor plates on the bressummer
    for (const bx of [1.45, 2.53]) {
      g.addBoxBevel(bx, 2.42, 0.622, 0.15, 0.22, 0.022, 0.008, 1.1);
      addStud(g, bx, 2.48, 0.638, 0.018, 6, 4);
      addStud(g, bx, 2.36, 0.638, 0.018, 6, 4);
    }

    // ---- half-timbered upper story frame (posts at x = 1.14, 1.76, 2.38, 2.97)
    // posts
    addBeam(g, [1.14, 2.40, 0.50], [1.14, 4.68, 0.50], 0.17, 0.20, 0.022, 0.9);
    addBeam(g, [1.76, 2.40, 0.50], [1.76, 4.62, 0.50], 0.17, 0.20, 0.022, 0.9);
    addBeam(g, [2.38, 2.40, 0.50], [2.38, 4.66, 0.50], 0.17, 0.20, 0.022, 0.9);
    addBeam(g, [2.97, 2.40, 0.50], [2.97, 4.14, 0.50], 0.17, 0.20, 0.022, 0.9, [0.9, 0.92]);
    addTuft([2.97, 4.14, 0.50], [0, 1, 0.02], 0.30, 0.075, 1409, 4);
    // rails: sill plate, mid rail, top plate
    addBeam(g, [1.06, 2.62, 0.560], [3.06, 2.62, 0.560], 0.15, 0.13, 0.020, 0.9);
    addBeam(g, [1.06, 3.52, 0.552], [2.82, 3.52, 0.552], 0.14, 0.12, 0.020, 0.9);
    addTuft([2.82, 3.52, 0.552], [1, 0.02, 0], 0.16, 0.05, 1423, 3);
    addBeam(g, [1.04, 4.66, 0.53], [3.06, 4.66, 0.53], 0.22, 0.20, 0.030, 0.9);
    addTuft([1.04, 4.66, 0.53], [-1, 0.03, 0], 0.16, 0.06, 1429, 3);

    // plaster infill panels (z 0.385..0.525) — some missing/broken
    g.addBoxBevel(1.45, 3.62, 0.455, 0.44, 1.82, 0.14, 0.026, 0.85);       // bay 1 intact
    g.addBoxBevel(2.07, 3.00, 0.455, 0.44, 0.58, 0.14, 0.026, 0.85);       // bay 2 lower panel
    g.addBoxBevel(2.07, 4.10, 0.455, 0.44, 0.74, 0.14, 0.026, 0.85);       // bay 2 upper panel
    g.addBoxBevel(2.67, 3.56, 0.455, 0.42, 1.70, 0.14, 0.026, 0.85);       // bay 3 panel
    g.addRotBoxBevel(2.84, 4.36, 0.458, 0.24, 0.34, 0.13, 0.026, 0.10, 0.20, 0.30, 0.85);  // bay 3 broken top corner
    // diagonal braces (timber)
    addBeam(g, [1.20, 2.72, 0.555], [1.72, 3.44, 0.555], 0.105, 0.095, 0.018, 0.9);        // bay 1 /
    addBeam(g, [1.82, 3.42, 0.555], [2.34, 4.04, 0.555], 0.100, 0.090, 0.018, 0.9);        // bay 2 / (across opening)
    addBeam(g, [2.32, 3.76, 0.555], [2.19, 3.50, 0.555], 0.095, 0.085, 0.016, 0.9);        // bay 2 broken counter stub
    addTuft([2.19, 3.50, 0.555], [-0.75, -0.66, 0], 0.16, 0.05, 1447, 3);
    addBeam(g, [2.44, 2.73, 0.555], [2.92, 3.42, 0.555], 0.105, 0.095, 0.018, 0.9);        // bay 3 /
    addBeam(g, [2.90, 2.73, 0.555], [2.72, 3.06, 0.555], 0.100, 0.090, 0.018, 0.9);        // bay 3 short \

    // ======================================================================
    // C) BROKEN PROJECTING ROOF RAFTERS, PURLINS & DECK BOARDS
    // ======================================================================
    const rafters = [
      // [x, topY, topZ, endY, endZ, splinterSeed]
      [1.12, 4.98, 0.24, 4.16, 1.10, 0],
      [1.42, 5.01, 0.24, 4.58, 0.72, 1501],
      [1.72, 5.03, 0.24, 4.08, 1.20, 0],
      [2.02, 5.02, 0.24, 4.36, 0.92, 1511],
      [2.33, 5.00, 0.24, 4.14, 1.12, 0],
      [2.66, 5.00, 0.24, 4.74, 0.52, 0],
      [2.97, 4.96, 0.24, 4.44, 0.78, 1523]
    ];
    for (const [x, y0, z0, y1, z1, seed] of rafters) {
      addBeam(g, [x, y0, z0], [x, y1, z1], 0.105, 0.130, 0.020, 0.9);
      if (seed) {
        const tl = Math.hypot(y1 - y0, z1 - z0) || 1;
        addTuft([x, y1, z1], [0, (y1 - y0) / tl, (z1 - z0) / tl], 0.26, 0.07, seed, 4);
      }
    }
    // purlins resting across the rafters (snapped into two lengths)
    addBeam(g, [1.02, 4.70, 0.66], [2.42, 4.70, 0.66], 0.11, 0.10, 0.020, 0.9);
    addBeam(g, [2.54, 4.70, 0.66], [3.06, 4.685, 0.66], 0.11, 0.10, 0.020, 0.9);
    addTuft([2.42, 4.70, 0.66], [1, 0, 0], 0.16, 0.05, 1531, 3);
    // broken roof deck boards lying on the rafters (slope rot rx ~ 0.76)
    {
      const RX = Math.atan2(0.9, 0.94);
      g.addRotBoxBevel(1.52, 4.785, 0.60, 0.94, 0.045, 0.36, 0.014, RX, 0.02, 0.02, 0.85);
      g.addRotBoxBevel(2.28, 4.765, 0.64, 0.86, 0.045, 0.34, 0.014, RX, -0.03, -0.03, 0.85);
      g.addRotBoxBevel(1.20, 4.60, 0.96, 0.38, 0.045, 0.32, 0.014, RX, 0.14, 0.10, 0.85);
      g.addRotBoxBevel(2.78, 4.86, 0.48, 0.50, 0.045, 0.33, 0.014, RX, 0.06, -0.08, 0.85);
    }

    // ======================================================================
    // D) FALLEN VOUSSOIRS & GROUND RUBBLE AT THE ARCH FOOT
    // ======================================================================
    {
      const fallen = [
        [0.86, 0.98, 0.24, 0.20, 0.34, 0.10, 0.55, 0.12],
        [1.24, 0.82, 0.22, 0.19, 0.32, -0.18, 1.15, -0.20],
        [0.40, 1.06, 0.25, 0.20, 0.36, 0.26, 0.22, 0.30]
      ];
      for (const [x, z, sx, sy, sz, rx, ry, rz] of fallen) {
        const s = g.vertCount();
        g.addRotBoxBevel(0, 0, 0, sx, sy, sz, 0.030, rx, ry, rz, 0.42);
        g.transformSince(s, x, 0, z, 0, 0, 0, 1, 1, 1);
        settleSince(g, s, 0, 0);
      }
      const rubble = [
        [-1.86, 0.88, 0.16, 1071], [-1.28, 1.04, 0.12, 1081], [0.56, 0.86, 0.13, 1091],
        [1.56, 0.94, 0.11, 1097], [2.42, 0.84, 0.15, 1103], [2.98, 0.94, 0.10, 1109],
        [-0.06, 0.92, 0.09, 1117], [-2.48, 0.72, 0.10, 1123]
      ];
      for (const [rx, rz, rr, seed] of rubble) {
        const s = g.vertCount();
        g.addFacetedRock(0, 0, 0, rr, rr * 0.66, rr * 0.84, 7, 5, seed, true);
        g.transformSince(s, rx, 0, rz, 0, seed * 0.37, 0, 1, 1, 1);
        settleSince(g, s, 0, -0.012);
      }
    }

    clampGround(g, 0);
    recenterXZ(g, s0);
    return g.build();
  }

  // ==========================================================================
  // 10) title_dead_tree — Sprawling gnarled ancient dead oak for the stormy
  //     moonlit Campfire Title Screen. Height ~7.5, spread ~6.5, ground y = 0:
  //     buttressed twisting root flare, thick crooked knotted trunk, 6 sweeping
  //     primary boughs, 14 twisting secondary branches & 24 skeletal twigs.
  // ==========================================================================
  function meshTitleDeadTree() {
    const g = builder();
    const s0 = g.vertCount();
    const rng = makeRng(0xDEAD77);

    // ---- 1) flaring buttressed root-flare base with 5 twisting root lobes (y = 0 .. 1.68)
    {
      const spec = [
        [0.00, 1.06, 0.98, 1.00],
        [0.12, 0.95, 0.88, 0.94],
        [0.34, 0.80, 0.74, 0.82],
        [0.66, 0.64, 0.60, 0.62],
        [1.00, 0.535, 0.50, 0.40],
        [1.36, 0.46, 0.44, 0.20],
        [1.68, 0.42, 0.41, 0.08]
      ];
      const rings = spec.map(([y, rx, rz, amp]) => ({
        y, rx, rz,
        mod: (a) => 1 + amp * (0.62 * Math.cos(a * 5 + 0.5) + 0.28 * Math.cos(a * 3 + 1.1) + 0.10 * Math.cos(a * 9 + 0.3))
      }));
      g.addLoft(rings, 40, 0.85, { capTop: true });
    }

    // ---- 2) 7 sprawling buttress roots gripping into the soil (+ forked rootlets)
    for (let k = 0; k < 7; k++) {
      const a = k * TAU / 7 + 0.35 + Math.sin(k * 2.3) * 0.22;
      const R = 1.62 + (k % 3) * 0.30 + Math.sin(k * 1.7) * 0.12;
      const ca = Math.cos(a), sa = Math.sin(a);
      const bend = 0.26 * Math.sin(k * 3.3 + 0.5);
      const ctrl = [
        [ca * 0.38, 0.82, sa * 0.38, 0.210],
        [Math.cos(a + 0.16 + bend * 0.4) * 0.84, 0.46, Math.sin(a + 0.16 + bend * 0.4) * 0.84, 0.155],
        [Math.cos(a - 0.10 + bend) * 1.20, 0.19, Math.sin(a - 0.10 + bend) * 1.20, 0.105],
        [Math.cos(a + 0.06 + bend * 0.5) * (R * 0.84), 0.085, Math.sin(a + 0.06 + bend * 0.5) * (R * 0.84), 0.070],
        [Math.cos(a - 0.05) * R, 0.030, Math.sin(a - 0.05) * R, 0.026]
      ];
      g.addTube(wobblePath(sampleTube(ctrl, 4), 0.045, k * 1.7, 1.6), 9, true, true, 0.9);
      if (k % 2 === 0) {
        const a2 = a + (k % 4 === 0 ? 0.42 : -0.46);
        const R2 = R * 0.80;
        const c2 = [
          [Math.cos(a - 0.05) * R * 0.72, 0.10, Math.sin(a - 0.05) * R * 0.72, 0.058],
          [Math.cos(a2 - 0.05) * (R * 0.86), 0.060, Math.sin(a2 - 0.05) * (R * 0.86), 0.040],
          [Math.cos(a2 + 0.10) * (R2 + 0.24), 0.026, Math.sin(a2 + 0.10) * (R2 + 0.24), 0.022]
        ];
        g.addTube(sampleTube(c2, 3), 7, true, true, 0.9);
      }
    }

    // ---- 3) thick crooked gnarled trunk (addTube) with twisting bark ridges
    const trunkPts = sampleTube([
      [0.00, 0.50, 0.00, 0.475],
      [0.07, 1.10, 0.05, 0.435],
      [-0.05, 1.70, 0.10, 0.405],
      [-0.14, 2.25, 0.04, 0.385],
      [-0.03, 2.78, -0.08, 0.355],
      [0.14, 3.25, 0.02, 0.325],
      [0.24, 3.68, 0.12, 0.305],
      [0.17, 4.02, 0.16, 0.285]
    ], 4);
    g.addTube(trunkPts, 18, true, true, 0.9);
    // three twisting bark/spiral buttress ridges hugging the trunk
    for (let rIdx = 0; rIdx < 3; rIdx++) {
      const ridge = [];
      const nR = 26;
      for (let k = 0; k <= nR; k++) {
        const t = k / nR;
        const pi = Math.min(trunkPts.length - 1, Math.round(t * (trunkPts.length - 1)));
        const p = trunkPts[pi];
        const ang = rIdx * TAU / 3 + t * TAU * (1.15 + rIdx * 0.12) + 0.4;
        const rr = p[3] * 0.985;
        ridge.push([p[0] + Math.cos(ang) * rr, p[1], p[2] + Math.sin(ang) * rr, 0.070 * (1 - t * 0.55) + 0.012]);
      }
      g.addTube(sampleTube(ridge, 1), 8, true, true, 0.9);
    }
    // gnarled burls / knotted growths swelling from the trunk
    {
      const burls = [
        [-0.34, 1.48, 0.26, 0.19, 0.25, 0.18, 1],
        [0.32, 1.92, 0.24, 0.16, 0.21, 0.15, 2],
        [-0.30, 2.56, -0.18, 0.15, 0.22, 0.16, 3],
        [0.36, 2.98, 0.24, 0.15, 0.20, 0.14, 4],
        [-0.06, 3.36, 0.38, 0.13, 0.17, 0.12, 5]
      ];
      for (const [bx, by, bz, rx, ry, rz, seed] of burls) {
        g.addSphere(bx, by, bz, rx, ry, rz, 10, 7, (dx, dy, dz) => 1 + 0.16 * Math.sin(dx * 6 + seed) * Math.cos(dy * 5 + dz * 4));
      }
      // hollow knot scar facing the front
      addVHoops(g, 0.24, 1.34, 0.41, 0.105, 0.040, 14, 6, 0.25);
      g.addSphere(0.24, 1.34, 0.40, 0.060, 0.075, 0.030, 8, 5);
    }

    // ---- 4) 6 sweeping gnarled primary boughs arching asymmetrically outward
    function addBough(ctrl, segs, amp, phase) {
      const pts = wobblePath(sampleTube(ctrl, 4), amp, phase, 1.7);
      g.addTube(pts, segs, true, true, 0.9);
      return pts;
    }
    const bough1 = addBough([[0.16, 3.60, 0.10, 0.255], [0.72, 4.04, 0.22, 0.210], [1.32, 4.54, 0.18, 0.165], [1.92, 5.14, 0.34, 0.120], [2.45, 5.70, 0.22, 0.080], [2.86, 6.20, 0.42, 0.048], [3.06, 6.60, 0.36, 0.020]], 11, 0.055, 0.4);
    const bough2 = addBough([[0.02, 3.36, -0.02, 0.245], [-0.55, 3.80, -0.20, 0.205], [-1.18, 4.24, -0.16, 0.160], [-1.80, 4.86, -0.34, 0.115], [-2.36, 5.40, -0.22, 0.075], [-2.78, 6.00, -0.44, 0.045], [-2.98, 6.46, -0.32, 0.020]], 11, 0.055, 1.9);
    const bough3 = addBough([[0.18, 3.94, 0.14, 0.220], [0.62, 4.44, 0.62, 0.175], [0.98, 4.94, 1.12, 0.130], [1.48, 5.26, 1.52, 0.090], [1.86, 5.54, 1.90, 0.050], [2.02, 5.96, 2.10, 0.020]], 10, 0.050, 3.3);
    const bough4 = addBough([[-0.06, 3.10, 0.00, 0.230], [-0.48, 3.60, -0.52, 0.180], [-0.86, 4.10, -0.98, 0.135], [-1.20, 4.60, -1.42, 0.095], [-1.46, 4.96, -1.86, 0.055], [-1.58, 5.34, -2.16, 0.022]], 10, 0.050, 4.6);
    const bough5 = addBough([[0.12, 3.26, 0.04, 0.195], [0.58, 3.64, -0.34, 0.155], [1.10, 4.00, -0.66, 0.115], [1.62, 4.38, -0.96, 0.078], [2.12, 4.64, -1.28, 0.045], [2.46, 4.92, -1.44, 0.020]], 10, 0.048, 5.7);
    const bough6 = addBough([[0.16, 3.90, 0.10, 0.275], [0.06, 4.50, 0.06, 0.215], [0.24, 5.06, 0.22, 0.170], [0.12, 5.64, 0.10, 0.125], [0.34, 6.16, 0.24, 0.085], [0.22, 6.66, 0.10, 0.050], [0.42, 7.02, 0.20, 0.024]], 12, 0.055, 7.1);
    const boughs = [bough1, bough2, bough3, bough4, bough5, bough6];

    function pathPoint(pts, f) {
      const idx = Math.min(pts.length - 1, Math.max(0, Math.round(f * (pts.length - 1))));
      return pts[idx];
    }

    // ---- 5) 14 twisting secondary branches sweeping off the primary boughs
    const secSpecs = [
      // [boughIdx, frac, yawOffset, elevation, length, seed]
      [0, 0.46, 0.85, 0.55, 1.45, 11], [0, 0.66, -0.85, 0.70, 1.25, 12], [0, 0.82, 0.60, 0.65, 1.05, 13],
      [1, 0.52, -0.80, 0.60, 1.40, 21], [1, 0.74, 0.75, 0.75, 1.15, 22],
      [2, 0.50, 0.80, 0.55, 1.20, 31], [2, 0.74, -0.70, 0.70, 1.05, 32],
      [3, 0.48, 0.85, 0.60, 1.25, 41], [3, 0.74, -0.80, 0.70, 1.10, 42],
      [4, 0.50, -0.90, 0.75, 1.15, 51], [4, 0.76, 0.70, 0.80, 1.05, 52],
      [5, 0.42, 0.90, 0.55, 1.20, 61], [5, 0.64, -0.85, 0.65, 1.00, 62], [5, 0.82, 0.55, 0.45, 0.85, 63]
    ];
    const secPtsAll = [];
    for (const [bi, frac, yawOff, elev, len, seed] of secSpecs) {
      const bp = pathPoint(boughs[bi], frac);
      const r0 = bp[3];
      const hl = Math.hypot(bp[0], bp[2]) || 1;
      const baseYaw = Math.atan2(bp[2], bp[0]) + yawOff;
      const dx = Math.cos(baseYaw), dz = Math.sin(baseYaw), dy = elev;
      const dl = Math.hypot(dx, dy, dz);
      const ux = dx / dl, uy = dy / dl, uz = dz / dl;
      let L = len * (0.9 + rng() * 0.2);
      // keep tips inside the art-direction envelope
      const limX = 3.16, limZ = 2.55, limY = 7.05;
      if (ux > 0.05) L = Math.min(L, (limX - bp[0]) / ux);
      if (ux < -0.05) L = Math.min(L, (-limX - bp[0]) / ux);
      if (uz > 0.05) L = Math.min(L, (limZ - bp[2]) / uz);
      if (uz < -0.05) L = Math.min(L, (-limZ - bp[2]) / uz);
      if (uy > 0.05) L = Math.min(L, (limY - bp[1]) / uy);
      L = Math.max(0.55, L);
      const px = -uz, pz = ux;
      const w1 = (rng() - 0.5) * 0.5 * L, w2 = (rng() - 0.5) * 0.5 * L, sgn = rng() > 0.5 ? 1 : -1;
      const ctrl = [
        [bp[0], bp[1], bp[2], r0 * 0.72],
        [bp[0] + ux * L * 0.30 + px * w1, bp[1] + uy * L * 0.34 + 0.10 * L, bp[2] + uz * L * 0.30 + pz * w1, r0 * 0.54],
        [bp[0] + ux * L * 0.62 + px * w2 * 0.5, bp[1] + uy * L * 0.66 + 0.04 * L, bp[2] + uz * L * 0.62 + pz * w2 * 0.5, r0 * 0.34],
        [bp[0] + ux * L * 0.84 - px * sgn * 0.10 * L, bp[1] + uy * L * 0.88 + 0.12 * L, bp[2] + uz * L * 0.84 - pz * sgn * 0.10 * L, r0 * 0.20],
        [bp[0] + ux * L, bp[1] + uy * L * 1.04, bp[2] + uz * L, 0.012]
      ];
      const sp = wobblePath(sampleTube(ctrl, 3), 0.06, seed * 1.3, 1.9);
      for (const p of sp) {
        p[0] = Math.max(-3.18, Math.min(3.18, p[0]));
        p[2] = Math.max(-2.58, Math.min(2.58, p[2]));
        p[1] = Math.min(7.12, p[1]);
      }
      g.addTube(sp, 8, true, true, 0.9);
      secPtsAll.push(sp);
    }

    // ---- 6) 24 thin crooked skeletal upper twigs branching off the secondaries
    const twigCounts = [2, 2, 2, 2, 2, 1, 2, 2, 1, 2, 2, 1, 2, 1];
    let twigSeed = 300;
    for (let si = 0; si < secPtsAll.length; si++) {
      const sp = secPtsAll[si];
      for (let ti = 0; ti < twigCounts[si]; ti++) {
        const f = ti === 0 ? 0.56 + rng() * 0.12 : 0.76 + rng() * 0.12;
        const tp = pathPoint(sp, f);
        const yaw = rng() * TAU;
        const elev = 0.45 + rng() * 0.65;
        const dx = Math.cos(yaw), dz = Math.sin(yaw), dy = elev;
        const dl = Math.hypot(dx, dy, dz);
        const ux = dx / dl, uy = dy / dl, uz = dz / dl;
        let lt = 0.52 + rng() * 0.42;
        if (ux > 0.05) lt = Math.min(lt, (3.22 - tp[0]) / ux);
        if (ux < -0.05) lt = Math.min(lt, (-3.22 - tp[0]) / ux);
        if (uz > 0.05) lt = Math.min(lt, (2.60 - tp[2]) / uz);
        if (uz < -0.05) lt = Math.min(lt, (-2.60 - tp[2]) / uz);
        if (uy > 0.05) lt = Math.min(lt, (7.46 - tp[1]) / uy);
        lt = Math.max(0.28, lt);
        const px = -uz, pz = ux;
        const k1 = (rng() - 0.5) * 0.56 * lt, k2 = (rng() - 0.5) * 0.5 * lt;
        const rBase = Math.max(0.018, tp[3] * 0.85);
        const ctrl = [
          [tp[0], tp[1], tp[2], rBase],
          [tp[0] + ux * lt * 0.34 + px * k1, tp[1] + uy * lt * 0.30 - 0.04 * lt, tp[2] + uz * lt * 0.34 + pz * k1, Math.max(0.013, rBase * 0.66)],
          [tp[0] + ux * lt * 0.70 - px * k2, tp[1] + uy * lt * 0.74 + 0.05 * lt, tp[2] + uz * lt * 0.70 - pz * k2, Math.max(0.008, rBase * 0.40)],
          [tp[0] + ux * lt, tp[1] + uy * lt, tp[2] + uz * lt, 0.004]
        ];
        const tsp = wobblePath(sampleTube(ctrl, 2), 0.03, twigSeed * 0.7, 2.3);
        for (const p of tsp) {
          p[0] = Math.max(-3.25, Math.min(3.25, p[0]));
          p[2] = Math.max(-2.60, Math.min(2.60, p[2]));
          p[1] = Math.min(7.48, p[1]);
        }
        g.addTube(tsp, 5, true, true, 1.0);
        twigSeed++;
      }
    }

    clampGround(g, 0);
    recenterXZ(g, s0);
    return g.build();
  }

  // ==== MESH REGISTRATIONS ====
  registerMesh('candelabra_cluster', meshCandelabraCluster);
  registerMesh('cathedral_wall_arch', meshCathedralWallArch);
  registerMesh('stone_font', meshStoneFont);
  registerMesh('floor_books_debris', meshFloorBooksDebris);
  registerMesh('masonry_rubble_cluster', meshMasonryRubbleCluster);
  registerMesh('iron_cage_gibbet', meshIronCageGibbet);
  registerMesh('wagon_wheel_broken', meshWagonWheelBroken);
  registerMesh('title_watchtower', meshTitleWatchtower);
  registerMesh('title_arch_ruin', meshTitleArchRuin);
  registerMesh('title_dead_tree', meshTitleDeadTree);

})(window);
