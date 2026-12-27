// ============================================================================
// SANCTUM OF ASH — Pass 2D: Studio-Grade D2R Weapons, Shields, Offhands & NPC Props
// Every recipe uses SOA.Meshes.GeomBuilder and obeys exact grip-origin contracts
// at (0, 0, 0). Registered through SOA.Meshes.register() (with _extraMeshRecipes
// fallback) so these override the low-detail weapon/offhand recipes in 02_meshes.js.
//
// GRIP ORIGIN CONTRACTS (0, 0, 0):
//   Melee (sword, greatsword, axe, hammer, wand, npc_smith_hammer):
//     palm grip center = (0,0,0), extends along +Y, cutting edge / face -> +Z
//   Staves (weapon_staff, hero_twisted_staff, npc_elder_staff):
//     mid-shaft grip center = (0,0,0), shaft -0.92..+0.92, cradle around (0,+0.86,0)
//   Bows/Crossbow (weapon_bow, hero_recurve_bow, weapon_crossbow):
//     riser / trigger grip = (0,0,0), arrows/bolts/rail point along +Z
//   Shields (offhand_shield, offhand_tower_shield):
//     inner handle/strap = (0,0,0), curved steel face & boss point along +Z
//   Offhands & Props (offhand_focus, offhand_quiver, npc_alchemy_flask):
//     grip/mount center = (0,0,0)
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
    if (!GB) {
      throw new Error('02d_weapons_gear.js requires SOA.Meshes.GeomBuilder (load 02_meshes.js first)');
    }
    return new GB();
  }

  // --------------------------------------------------------------------------
  // Shared sculpting helpers
  // --------------------------------------------------------------------------

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Add a torus rotated into an arbitrary orientation around (cx, cy, cz)
  function addOrientedTorus(g, cx, cy, cz, majorR, minorR, majSegs, minSegs, rx, ry, rz) {
    const s = g.vertCount();
    g.addTorus(0, 0, 0, majorR, minorR, majSegs, minSegs);
    g.transformSince(s, cx, cy, cz, rx || 0, ry || 0, rz || 0, 1, 1, 1);
  }

  // Add a horizontal collar ring centered at (cx, cy, cz) with axis along Y
  function addCollarRing(g, cx, cy, cz, majorR, minorR, majSegs, minSegs) {
    addOrientedTorus(g, cx, cy, cz, majorR, minorR, majSegs || 16, minSegs || 8, HALF_PI, 0, 0);
  }

  // Add a faceted pyramid/cone spike pointing from base [bx,by,bz] to tip [tx,ty,tz]
  function addSpike(g, base, tip, rBase, sides, baseCap) {
    const dx = tip[0] - base[0], dy = tip[1] - base[1], dz = tip[2] - base[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    let refX = 0, refY = 1, refZ = 0;
    if (Math.abs(uy) > 0.9) { refX = 1; refY = 0; refZ = 0; }
    let ax = refY * uz - refZ * uy;
    let ay = refZ * ux - refX * uz;
    let az = refX * uy - refY * ux;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    const bx = uy * az - uz * ay;
    const by = uz * ax - ux * az;
    const bz = ux * ay - uy * ax;

    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      ring.push([
        base[0] + (ax * ca + bx * sa) * rBase,
        base[1] + (ay * ca + by * sa) * rBase,
        base[2] + (az * ca + bz * sa) * rBase
      ]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      g.addTriFace(ring[i], ring[j], tip, 0, 0, 1, 0, 0.5, 1);
    }
    if (baseCap !== false) {
      for (let i = 1; i < sides - 1; i++) {
        g.addTriFace(ring[0], ring[i + 1], ring[i], 0, 0, 0.5, 1, 1, 0);
      }
    }
  }

  // Add a domed rivet sitting on surface point p oriented along outward normal n
  function addRivet(g, p, n, r, h, segs) {
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const ux = n[0] / nl, uy = n[1] / nl, uz = n[2] / nl;
    const s = g.vertCount();
    g.addSphere(0, 0, 0, r, h, r, segs || 8, 4);
    // Align local +Y to (ux, uy, uz)
    const rx = Math.acos(clamp(uy, -1, 1));
    const ry = Math.atan2(ux, uz);
    // Since Y-up -> rotate around X by rx brings +Y to (0, cos rx, sin rx); then around Y by ry brings it to (sin rx sin ry, cos rx, sin rx cos ry)
    g.transformSince(s, p[0], p[1], p[2], rx, ry, 0, 1, 1, 1);
  }

  // Add a waisted oval leather-ribbed handle along y0..y1 with ferrules & cord wraps
  function addRibbedGrip(g, y0, y1, rxBase, rzBase, ribs, segs, addFerrules) {
    const rows = Math.max(10, ribs * 4 + 2);
    const rings = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const y = lerp(y0, y1, t);
      // Slight ergonomic palm swell near center, gently pinched toward ferrules
      const swell = 1.0 + 0.14 * Math.sin(t * PI);
      const ribWave = Math.sin(t * ribs * TAU);
      const ribAmp = (t > 0.06 && t < 0.94) ? 0.095 * Math.pow(Math.max(0, ribWave), 1.4) : 0;
      const scale = swell + ribAmp;
      rings.push({ y, rx: rxBase * scale, rz: rzBase * scale });
    }
    g.addLoft(rings, segs || 14, 1.4, { capBot: true, capTop: true });

    if (addFerrules !== false) {
      // Crisp beveled end ferrules
      const fH = (y1 - y0) * 0.075;
      g.addLoft([
        { y: y0 - 0.002, rx: rxBase * 1.12, rz: rzBase * 1.12 },
        { y: y0 + fH * 0.5, rx: rxBase * 1.24, rz: rzBase * 1.24 },
        { y: y0 + fH, rx: rxBase * 1.10, rz: rzBase * 1.10 }
      ], segs || 14, 1, { capBot: true, capTop: false });
      g.addLoft([
        { y: y1 - fH, rx: rxBase * 1.10, rz: rzBase * 1.10 },
        { y: y1 - fH * 0.5, rx: rxBase * 1.24, rz: rzBase * 1.24 },
        { y: y1 + 0.002, rx: rxBase * 1.12, rz: rzBase * 1.12 }
      ], segs || 14, 1, { capBot: false, capTop: true });
    }
  }

  // Loft a closed 2D cross-section polygon extruded along +Y with crisp faceted strips
  // sections: array of { y, pts: [[x, z], ...] } — all must have the same pts length, CCW viewed from +Y
  function addHardLoft(g, sections, uvScale) {
    const us = uvScale || 1;
    const rows = sections.length;
    if (rows < 2) return;
    const cols = sections[0].pts.length;
    for (let r = 0; r < rows - 1; r++) {
      const s0 = sections[r];
      const s1 = sections[r + 1];
      const v0 = (r / (rows - 1)) * us;
      const v1 = ((r + 1) / (rows - 1)) * us;
      for (let i = 0; i < cols; i++) {
        const j = (i + 1) % cols;
        const p0 = [s0.pts[i][0], s0.y, s0.pts[i][1]];
        const p1 = [s0.pts[j][0], s0.y, s0.pts[j][1]];
        const p2 = [s1.pts[j][0], s1.y, s1.pts[j][1]];
        const p3 = [s1.pts[i][0], s1.y, s1.pts[i][1]];
        // Outward winding for CCW (x,z) viewed from +Y: cross((p1-p0),(p3-p0)) points outward!
        // Check: p0=(1,0,0), p1=(0,0,1), p3=(1,1,0) -> (p1-p0)=(-1,0,1), (p3-p0)=(0,1,0) -> (-1,0,0) inward!
        // So swap p0,p1 -> p1,p0,p3,p2!
        // Verify: p1=(0,0,1), p0=(1,0,0), p2=(0,1,1): (p0-p1)=(1,0,-1), (p2-p1)=(0,1,0) -> (1,0,1) outward!
        g.addFace(p1, p0, p3, p2, (i / cols) * us, v0, ((i + 1) / cols) * us, v1);
      }
    }
  }

  // Smoothly cap the bottom (yMin) and top (yMax) of a CCW (x,z) polygon section
  function capPolygonY(g, sec, up) {
    const pts = sec.pts;
    let cx = 0, cz = 0;
    for (let i = 0; i < pts.length; i++) { cx += pts[i][0]; cz += pts[i][1]; }
    cx /= pts.length; cz /= pts.length;
    const ny = up ? 1 : -1;
    const cIdx = g.addVert(cx, sec.y, cz, 0, ny, 0, 0.5, 0.5);
    const rs = g.vertCount();
    for (let i = 0; i < pts.length; i++) {
      g.addVert(pts[i][0], sec.y, pts[i][1], 0, ny, 0, 0.5 + pts[i][0] * 4, 0.5 + pts[i][1] * 4);
    }
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      if (up) g.addTri(cIdx, rs + j, rs + i);
      else g.addTri(cIdx, rs + i, rs + j);
    }
  }

  // Build a double-edged fuller-grooved blade extending along +Y
  // Cutting edges face ±Z, flat faces & fullers face ±X!
  function addFullerBlade(g, yStart, yEnd, ySteps, halfWidthFn, halfThickFn, fullerDepthFn, fullerSpanFn, zOffsetFn) {
    const sections = [];
    for (let s = 0; s <= ySteps; s++) {
      const t = s / ySteps;
      const y = lerp(yStart, yEnd, t);
      const hw = Math.max(0.0008, halfWidthFn(t, y)); // along Z (cutting edges)
      const ht = Math.max(0.0005, halfThickFn(t, y)); // along X (flat faces)
      const fd = clamp(fullerDepthFn(t, y), 0, ht * 0.65);
      const fs = clamp(fullerSpanFn(t, y), 0.0002, hw * 0.48);
      const zo = zOffsetFn ? zOffsetFn(t, y) : 0;
      const shoulderZ = hw * 0.62;
      const shoulderX = ht * 0.88;
      const flatX = ht;
      const grooveX = Math.max(0.0003, ht - fd);
      // 12-point symmetric cross-section, CCW viewed from +Y:
      // Wait: atan2(z,x) increases CCW when looking from +Y -> actually in right-handed (X right, Y up, Z toward viewer):
      // +X -> -Z -> -X -> +Z is CCW when viewed from +Y.
      // Let's verify cross product: p0=(+X,0), p1=(0,-Z), p2=(0,-Z,+Y)
      // (p1-p0)=(-1,0,-1), (p2-p0)=(-1,1,-1) -> cross = (1, 0, -1) Wait no:
      // ny*uz - nz*uy = 0*... (-1,0,-1) x (-1,1,-1) = (0 - (-1), 1 - 1, -1 - 0) = (+1, 0, -1) OUTWARD!
      // So order +X -> -Z -> -X -> +Z is indeed CCW from +Y for addHardLoft!
      const pts = [
        [0, zo + hw],                  // 0: +Z razor cutting edge
        [shoulderX, zo + shoulderZ],   // 1: +X front bevel shoulder
        [flatX, zo + fs],              // 2: +X front fuller rim
        [grooveX, zo],                 // 3: +X fuller groove trough
        [flatX, zo - fs],              // 4: +X rear fuller rim
        [shoulderX, zo - shoulderZ],   // 5: +X rear bevel shoulder
        [0, zo - hw],                  // 6: -Z razor cutting edge
        [-shoulderX, zo - shoulderZ],  // 7: -X rear bevel shoulder
        [-flatX, zo - fs],             // 8: -X rear fuller rim
        [-grooveX, zo],                // 9: -X fuller groove trough
        [-flatX, zo + fs],             // 10: -X front fuller rim
        [-shoulderX, zo + shoulderZ]   // 11: -X front bevel shoulder
      ];
      sections.push({ y, pts });
    }
    addHardLoft(g, sections, 2.0);
    capPolygonY(g, sections[0], false);
    capPolygonY(g, sections[sections.length - 1], true);
  }

  // Extrude a closed 2D (y, z) plate with beveled thickness along ±X
  // profile is CCW in (y, z) plane: [y, z] pairs
  function addBeveledYZPlate(g, outlineYZ, halfThick, bevel, zMinForEdge) {
    const n = outlineYZ.length;
    if (n < 3) return;
    // Compute centroid
    let cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { cy += outlineYZ[i][0]; cz += outlineYZ[i][1]; }
    cy /= n; cz /= n;

    // Inner offset ring (for crisp forged bevel along blade cheek / edge)
    const inner = [];
    const outerMid = [];
    for (let i = 0; i < n; i++) {
      const p = outlineYZ[i];
      const prev = outlineYZ[(i - 1 + n) % n];
      const next = outlineYZ[(i + 1) % n];
      // Average edge tangent
      const dy1 = p[0] - prev[0], dz1 = p[1] - prev[1];
      const dy2 = next[0] - p[0], dz2 = next[1] - p[1];
      const l1 = Math.hypot(dy1, dz1) || 1, l2 = Math.hypot(dy2, dz2) || 1;
      // Inward normal for CCW (y,z) polygon is (-dz, dy)
      const ny = -(dz1 / l1 + dz2 / l2) * 0.5;
      const nz = (dy1 / l1 + dy2 / l2) * 0.5;
      const nl = Math.hypot(ny, nz) || 1;
      // Sharpen forward cutting edge (when z >= zMinForEdge) to a razor edge thickness
      const isEdge = zMinForEdge !== undefined && p[1] >= zMinForEdge;
      const inset = bevel * (isEdge ? 1.55 : 0.75);
      inner.push([p[0] + (ny / nl) * inset, p[1] + (nz / nl) * inset]);
      outerMid.push(isEdge ? 0.0018 : halfThick * 0.42);
    }

    // Build +X and -X beveled side faces + perimeter rim
    for (const s of [1, -1]) {
      const cIdx = g.addVert(s * halfThick, cy, cz, s, 0, 0, 0.5, 0.5);
      const rs = g.vertCount();
      for (let i = 0; i < n; i++) {
        g.addVert(s * halfThick, inner[i][0], inner[i][1], s, 0, 0, 0.5 + (inner[i][0] - cy) * 2.5, 0.5 + (inner[i][1] - cz) * 2.5);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (s > 0) g.addTri(cIdx, rs + i, rs + j);
        else g.addTri(cIdx, rs + j, rs + i);
      }
      // Bevel strip from inner ring to outer edge
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const p0 = [s * halfThick, inner[i][0], inner[i][1]];
        const p1 = [s * halfThick, inner[j][0], inner[j][1]];
        const p2 = [s * outerMid[j], outlineYZ[j][0], outlineYZ[j][1]];
        const p3 = [s * outerMid[i], outlineYZ[i][0], outlineYZ[i][1]];
        if (s > 0) g.addFace(p0, p3, p2, p1, 0, 0, 1, 0.4);
        else g.addFace(p0, p1, p2, p3, 0, 0, 1, 0.4);
      }
    }
    // Outer edge thickness band
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p0 = [outerMid[i], outlineYZ[i][0], outlineYZ[i][1]];
      const p1 = [outerMid[j], outlineYZ[j][0], outlineYZ[j][1]];
      const p2 = [-outerMid[j], outlineYZ[j][0], outlineYZ[j][1]];
      const p3 = [-outerMid[i], outlineYZ[i][0], outlineYZ[i][1]];
      g.addFace(p0, p1, p2, p3, 0, 0, 0.5, 0.15);
    }
  }

  // Sculpted 3-vane arrow fletching + shaft + optional broadhead along arbitrary axis
  function addArrowAlongZ(g, zTail, zHead, radius, vaneLen, vaneH, headLen, headW, rollOffset) {
    // Hardwood shaft
    const s = g.vertCount();
    g.addCylinder(0, 0, 0, radius, radius * 0.96, zHead - zTail, 8, true);
    g.transformSince(s, 0, 0, (zTail + zHead) * 0.5, HALF_PI, 0, 0, 1, 1, 1);

    // Nock collar at tail
    const ns = g.vertCount();
    g.addLoft([
      { y: -0.014, rx: radius * 1.45, rz: radius * 1.45 },
      { y: -0.004, rx: radius * 1.1, rz: radius * 1.1 },
      { y: 0.010, rx: radius * 1.05, rz: radius * 1.05 }
    ], 8, 1, { capBot: true, capTop: false });
    g.transformSince(ns, 0, 0, zTail + 0.010, HALF_PI, 0, 0, 1, 1, 1);

    // 3 curved feather vanes
    for (let v = 0; v < 3; v++) {
      const ang = (v / 3) * TAU + (rollOffset || 0);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const z0 = zTail + 0.022;
      const z1 = z0 + vaneLen * 0.25;
      const z2 = z0 + vaneLen * 0.80;
      const z3 = z0 + vaneLen;
      const r0 = radius * 0.9;
      const r1 = radius + vaneH;
      const r2 = radius + vaneH * 0.85;
      g.addDoubleFace(
        [ca * r0, sa * r0, z0],
        [ca * r1, sa * r1, z1],
        [ca * r2, sa * r2, z2],
        [ca * r0, sa * r0, z3],
        0, 0, 1, 1
      );
    }

    // Socketed steel broadhead
    if (headLen > 0) {
      const hs = g.vertCount();
      g.addCylinder(0, 0, 0, radius * 1.45, radius * 1.05, 0.024, 8, true);
      g.transformSince(hs, 0, 0, zHead - headLen + 0.008, HALF_PI, 0, 0, 1, 1, 1);

      const tip = [0, 0, zHead];
      const baseZ = zHead - headLen + 0.016;
      const barbZ = zHead - headLen - 0.008;
      const tX = radius * 1.55;
      // 4-sided diamond broadhead with swept barbs
      const pL = [-headW * 0.5, 0, barbZ];
      const pR = [headW * 0.5, 0, barbZ];
      const pT = [0, tX, baseZ];
      const pB = [0, -tX, baseZ];
      const pM = [0, 0, baseZ + 0.006];
      g.addTriFace(pL, pT, tip, 0, 0, 1, 0, 0.5, 1);
      g.addTriFace(pT, pR, tip, 0, 0, 1, 0, 0.5, 1);
      g.addTriFace(pR, pB, tip, 0, 0, 1, 0, 0.5, 1);
      g.addTriFace(pB, pL, tip, 0, 0, 1, 0, 0.5, 1);
      g.addTriFace(pT, pL, pM, 0, 0, 1, 0, 0.5, 0.5);
      g.addTriFace(pR, pT, pM, 0, 0, 1, 0, 0.5, 0.5);
      g.addTriFace(pB, pR, pM, 0, 0, 1, 0, 0.5, 0.5);
      g.addTriFace(pL, pB, pM, 0, 0, 1, 0, 0.5, 0.5);
    }
  }

  // Curved shield helper: evaluates heater-kite contour coordinates (x, y, z)
  // u in [0,1] maps left -> right, v in [0,1] maps bottom tip -> top edge
  function makeHeaterEvaluator(halfW, yBot, yTop, zBase, curveX, curveY) {
    return (u, v) => {
      const su = u * 2 - 1; // -1..+1
      // Heater-kite width profile: sharp rounded point at v=0, full curved shoulder at v=0.62..1.0
      let wFrac;
      if (v < 0.60) {
        wFrac = 0.06 + 0.94 * Math.pow(v / 0.60, 0.72);
      } else {
        const vt = (v - 0.60) / 0.40;
        wFrac = 1.0 - 0.08 * vt * vt;
      }
      const x = su * halfW * wFrac;
      // Gentle arched top crown
      const topLift = Math.pow(Math.max(0, v - 0.65) / 0.35, 1.8) * (1 - su * su * 0.85) * 0.032;
      const y = lerp(yBot, yTop, v) + topLift;
      // Smooth convex steel belly curving forward along +Z
      const dome = (1 - su * su) * curveX + Math.sin(v * PI) * curveY;
      const z = zBase + dome;
      return [x, y, z];
    };
  }

  // Curved tower pavise shield evaluator (taller, squared gothic arch top & bottom)
  function makePaviseEvaluator(halfW, yBot, yTop, zBase, curveX, curveY) {
    return (u, v) => {
      const su = u * 2 - 1;
      let wFrac = 1.0;
      if (v < 0.14) wFrac = lerp(0.76, 1.0, v / 0.14);
      else if (v > 0.82) wFrac = lerp(1.0, 0.84, (v - 0.82) / 0.18);
      const x = su * halfW * wFrac;
      const archTop = Math.pow(Math.max(0, v - 0.78) / 0.22, 1.6) * (1 - su * su) * 0.05;
      const y = lerp(yBot, yTop, v) + archTop;
      const dome = (1 - su * su) * curveX + Math.sin(v * PI) * curveY;
      return [x, y, zBase + dome];
    };
  }

  // Add inner iron grip bar + leather forearm strap centered at (0,0,0) attached to shield back
  function addShieldInnerGrip(g, zAttach) {
    // Iron hand grip vertical bar centered right at (0, 0, 0)
    g.addTube([
      [0.025, -0.095, zAttach, 0.011],
      [0.025, -0.075, 0.004, 0.011],
      [0.025, 0.0, -0.004, 0.014],
      [0.025, 0.075, 0.004, 0.011],
      [0.025, 0.095, zAttach, 0.011]
    ], 8, true, true);
    // Curved horizontal leather forearm strap opposite side spanning X centered at z=0
    g.addTube([
      [-0.12, 0.0, zAttach, 0.010],
      [-0.10, 0.0, -0.008, 0.010],
      [-0.04, 0.0, -0.014, 0.011],
      [0.01, 0.0, zAttach * 0.35, 0.010]
    ], 8, true, true);
    // Riveted anchor plates inside shield back
    for (const py of [-0.095, 0.095]) {
      g.addBoxBevel(0.025, py, zAttach - 0.002, 0.036, 0.028, 0.012, 0.003, 1);
    }
    g.addBoxBevel(-0.12, 0.0, zAttach - 0.002, 0.034, 0.044, 0.012, 0.003, 1);
    // Leather palm wrap at exact (0,0,0)
    g.addBoxBevel(0.0, 0.0, 0.0, 0.068, 0.076, 0.024, 0.005, 1);
  }

  // ==========================================================================
  // 1. MELEE WEAPONS (Grip = (0,0,0), extends +Y, edge/face -> +Z)
  // ==========================================================================

  // --------------------------------------------------------------------------
  // weapon_sword — High-detail Gothic arming sword
  // --------------------------------------------------------------------------
  registerMesh('weapon_sword', function () {
    const g = builder();

    // Beveled wheel / scent-stopper pommel (y = -0.15..-0.08)
    const ps = g.vertCount();
    g.addLoft([
      { y: -0.020, rx: 0.026, rz: 0.026 },
      { y: -0.014, rx: 0.036, rz: 0.036 },
      { y: 0.0, rx: 0.040, rz: 0.040 },
      { y: 0.014, rx: 0.036, rz: 0.036 },
      { y: 0.020, rx: 0.026, rz: 0.026 }
    ], 12, 1, { capBot: true, capTop: true });
    g.transformSince(ps, 0, -0.114, 0, 0, 0, HALF_PI, 1, 1, 1);
    // Raised central wheel bosses & peen nut at y = -0.15
    for (const sx of [-1, 1]) {
      g.addSphere(sx * 0.019, -0.114, 0, 0.011, 0.019, 0.019, 10, 6);
    }
    g.addCylinder(0, -0.146, 0, 0.010, 0.015, 0.014, 8, true);
    addCollarRing(g, 0, -0.084, 0, 0.021, 0.005, 12, 6);

    // Leather-ribbed oval grip (y = -0.08..+0.08)
    addRibbedGrip(g, -0.080, 0.080, 0.016, 0.022, 7, 14, true);
    // Central palm riser ring
    addCollarRing(g, 0, 0, 0, 0.021, 0.0045, 14, 6);

    // Ornate arched Gothic crossguard with curled quillons along ±Z (y = +0.09..+0.13)
    for (const sz of [-1, 1]) {
      g.addTube([
        [0, 0.104, sz * 0.012, 0.018],
        [0, 0.106, sz * 0.068, 0.013],
        [0, 0.118, sz * 0.118, 0.010],
        [0, 0.134, sz * 0.146, 0.013],
        [0, 0.122, sz * 0.156, 0.009]
      ], 10, true, true);
      // Scroll collar mid-quillon
      const qs = g.vertCount();
      g.addTorus(0, 0, 0, 0.014, 0.004, 10, 6);
      g.transformSince(qs, 0, 0.110, sz * 0.090, 0, 0, 0, 1, 1, 1);
    }
    // Central écusson block + rain-guard chappe overlapping blade base
    g.addBoxBevel(0, 0.108, 0, 0.044, 0.036, 0.072, 0.006, 1);
    for (const sx of [-1, 1]) {
      g.addTriFace([sx * 0.022, 0.112, 0.024], [sx * 0.022, 0.112, -0.024], [sx * 0.015, 0.162, 0], 0, 0, 1, 0, 0.5, 1);
      g.addTriFace([sx * 0.022, 0.112, -0.024], [sx * 0.022, 0.112, 0.024], [sx * 0.015, 0.162, 0], 0, 0, 1, 0, 0.5, 1);
    }

    // Tapered fuller-grooved double-edged blade (y = +0.12..+1.05), cutting edge along ±Z
    addFullerBlade(
      g,
      0.12, 1.05, 22,
      (t) => {
        if (t < 0.72) return lerp(0.038, 0.024, t / 0.72);
        const u = (t - 0.72) / 0.28;
        return 0.024 * Math.pow(1 - u, 0.85);
      },
      (t) => lerp(0.012, 0.0032, t),
      (t) => t < 0.66 ? 0.0048 * (1 - smoothstep(0.52, 0.66, t)) : 0,
      (t) => t < 0.66 ? lerp(0.011, 0.006, t / 0.66) : 0.002
    );

    // Subtle central medial ridge spine near tip (y = 0.68..1.01) for crisp light catch
    for (const sx of [-1, 1]) {
      g.addTube([
        [sx * 0.0055, 0.69, 0, 0.0028],
        [sx * 0.0042, 0.88, 0, 0.0020],
        [0, 1.03, 0, 0.0008]
      ], 6, true, true);
    }

    return g.build();
  });

  // --------------------------------------------------------------------------
  // weapon_greatsword — Massive dark-fantasy Gothic/flamberge greatsword
  // --------------------------------------------------------------------------
  registerMesh('weapon_greatsword', function () {
    const g = builder();

    // Heavy clawed iron pommel (y = -0.18..-0.10)
    g.addLoft([
      { y: -0.180, rx: 0.008, rz: 0.008 },
      { y: -0.160, rx: 0.026, rz: 0.028 },
      { y: -0.132, rx: 0.036, rz: 0.040 },
      { y: -0.106, rx: 0.024, rz: 0.028 },
      { y: -0.098, rx: 0.022, rz: 0.026 }
    ], 12, 1, { capBot: true, capTop: true });
    for (let i = 0; i < 4; i++) {
      const a = i * HALF_PI + PI * 0.25;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube([
        [ca * 0.020, -0.104, sa * 0.022, 0.006],
        [ca * 0.038, -0.128, sa * 0.042, 0.007],
        [ca * 0.028, -0.158, sa * 0.030, 0.005],
        [ca * 0.010, -0.178, sa * 0.011, 0.003]
      ], 6, true, true);
    }

    // Extended two-handed ribbed grip (y = -0.10..+0.10)
    addRibbedGrip(g, -0.100, 0.100, 0.019, 0.025, 9, 14, true);
    addCollarRing(g, 0, 0.0, 0, 0.026, 0.006, 14, 8);
    g.addBoxBevel(0, 0.0, 0, 0.046, 0.016, 0.056, 0.003, 1);

    // Sweeping spiked winged crossguard along ±Z (y = +0.10..+0.14 center, tips curl forward)
    for (const sz of [-1, 1]) {
      g.addTube([
        [0, 0.118, sz * 0.016, 0.024],
        [0, 0.122, sz * 0.105, 0.020],
        [0, 0.146, sz * 0.185, 0.015],
        [0, 0.198, sz * 0.232, 0.010],
        [0, 0.246, sz * 0.242, 0.004]
      ], 8, true, true);
      // Lower guard spur
      addSpike(g, [0, 0.118, sz * 0.125], [0, 0.072, sz * 0.170], 0.012, 6);
    }
    // Protective side rings on ±X
    for (const sx of [-1, 1]) {
      addOrientedTorus(g, sx * 0.036, 0.126, 0, 0.034, 0.007, 14, 6, 0, HALF_PI, 0);
    }
    g.addBoxBevel(0, 0.122, 0, 0.062, 0.046, 0.096, 0.009, 1);

    // Leather-wrapped squared ricasso (y = +0.14..+0.34) with parrying lugs
    g.addBoxBevel(0, 0.240, 0, 0.026, 0.200, 0.068, 0.006, 1.2);
    for (const ry of [0.185, 0.240, 0.295]) {
      g.addBoxBevel(0, ry, 0, 0.032, 0.014, 0.074, 0.003, 1);
    }
    // Parrying lugs (Schilt) at y = +0.34 extending along ±Z
    for (const sz of [-1, 1]) {
      addSpike(g, [0, 0.340, sz * 0.032], [0, 0.376, sz * 0.118], 0.018, 6);
    }

    // Broad deeply fluted beveled flamberge greatsword blade (y = +0.33..+1.55), edge along ±Z
    addFullerBlade(
      g,
      0.33, 1.55, 34,
      (t) => {
        const wave = (t > 0.06 && t < 0.78) ? Math.sin(t * 26) * 0.0075 : 0;
        if (t < 0.76) return lerp(0.062, 0.040, t / 0.76) + wave;
        const u = (t - 0.76) / 0.24;
        return 0.040 * Math.pow(1 - u, 0.85);
      },
      (t) => lerp(0.016, 0.004, t),
      (t) => t < 0.68 ? 0.0072 * (1 - smoothstep(0.55, 0.68, t)) : 0,
      (t) => t < 0.68 ? lerp(0.018, 0.010, t / 0.68) : 0.0025
    );
    // Raised Gothic center ribs flanking the fuller
    for (const sx of [-1, 1]) {
      g.addTube([
        [sx * 0.012, 0.35, 0, 0.004],
        [sx * 0.009, 0.88, 0, 0.003],
        [sx * 0.005, 1.24, 0, 0.0022],
        [0, 1.52, 0, 0.001]
      ], 6, true, true);
    }

    return g.build();
  });

  // --------------------------------------------------------------------------
  // weapon_axe — Authentic D2R bearded battle-axe (refs 09 & 14)
  // --------------------------------------------------------------------------
  registerMesh('weapon_axe', function () {
    const g = builder();

    // Flanged spiked iron pommel cap (y = -0.15..-0.08)
    g.addLoft([
      { y: -0.130, rx: 0.028, rz: 0.032 },
      { y: -0.112, rx: 0.032, rz: 0.036 },
      { y: -0.094, rx: 0.024, rz: 0.028 },
      { y: -0.080, rx: 0.020, rz: 0.024 }
    ], 10, 1, { capBot: true, capTop: true });
    addSpike(g, [0, -0.126, 0], [0, -0.152, 0], 0.016, 6);
    addCollarRing(g, 0, -0.084, 0, 0.023, 0.005, 12, 6);

    // Leather-wrapped palm grip (y = -0.08..+0.08)
    addRibbedGrip(g, -0.080, 0.080, 0.019, 0.023, 7, 14, true);

    // Riveted iron-banded hardwood haft (y = +0.08..+0.96)
    g.addLoft([
      { y: 0.080, rx: 0.018, rz: 0.023 },
      { y: 0.300, rx: 0.018, rz: 0.024, oz: -0.004 },
      { y: 0.540, rx: 0.019, rz: 0.025, oz: 0.003 },
      { y: 0.780, rx: 0.020, rz: 0.026, oz: 0.006 },
      { y: 0.960, rx: 0.019, rz: 0.024, oz: 0.002 }
    ], 14, 2.2, { capBot: true, capTop: true });

    // Iron langet cheek straps flanking ±X (y = +0.58..+0.96) with rivets
    for (const sx of [-1, 1]) {
      g.addBoxBevel(sx * 0.020, 0.77, 0.003, 0.007, 0.38, 0.024, 0.002, 1);
      for (const ry of [0.62, 0.69, 0.76, 0.89]) {
        addRivet(g, [sx * 0.023, ry, 0.003], [sx, 0, 0], 0.0042, 0.0035, 6);
      }
    }
    // Lower brass collar band
    addCollarRing(g, 0, 0.578, 0.003, 0.023, 0.006, 14, 8);
    addCollarRing(g, 0, 0.745, 0.005, 0.025, 0.006, 14, 8);

    // Heavy beveled iron axe eye socket (y = +0.76..+0.97)
    g.addBoxBevel(0, 0.865, 0.005, 0.056, 0.190, 0.072, 0.010, 1);
    addCollarRing(g, 0, 0.958, 0.003, 0.026, 0.007, 14, 8);

    // Sweeping crescent bearded axe blade extending forward along +Z (y = +0.62..+1.02, z = +0.03..+0.35)
    // CCW in (y, z) plane: top horn -> sweeping convex belly -> bottom beard hook -> concave neck
    const bladeYZ = [
      [0.955, 0.030],   // top eye attachment
      [0.985, 0.125],   // upper shoulder sweep
      [1.020, 0.245],   // upper crescent horn
      [0.945, 0.318],   // upper cutting edge
      [0.835, 0.350],   // leading edge belly (+Z max = 0.350)
      [0.715, 0.328],   // lower cutting edge
      [0.622, 0.258],   // bearded bottom horn
      [0.648, 0.175],   // beard inner tip
      [0.718, 0.138],   // beard throat curve
      [0.775, 0.092],   // neck under-arch
      [0.778, 0.030]    // lower eye attachment
    ];
    addBeveledYZPlate(g, bladeYZ, 0.020, 0.028, 0.235);

    // Forged relief ribs etched on ±X cheeks of the bearded blade
    for (const sx of [-1, 1]) {
      g.addTube([
        [sx * 0.020, 0.865, 0.038, 0.005],
        [sx * 0.018, 0.885, 0.140, 0.0045],
        [sx * 0.015, 0.935, 0.220, 0.0035]
      ], 6, true, true);
      g.addTube([
        [sx * 0.020, 0.835, 0.038, 0.005],
        [sx * 0.018, 0.785, 0.138, 0.0045],
        [sx * 0.015, 0.700, 0.215, 0.0035]
      ], 6, true, true);
      addRivet(g, [sx * 0.028, 0.865, 0.008], [sx, 0, 0], 0.009, 0.007, 8);
    }

    // Rear armor-piercing fluke spike (-Z)
    g.addBoxBevel(0, 0.875, -0.048, 0.034, 0.068, 0.046, 0.007, 1);
    addSpike(g, [0, 0.875, -0.066], [0, 0.858, -0.180], 0.020, 4);

    // Top faceted pyramid spear finial (y = +0.96..+1.05)
    addSpike(g, [0, 0.962, 0.003], [0, 1.050, 0.003], 0.022, 4);

    return g.build();
  });

  // --------------------------------------------------------------------------
  // weapon_hammer — Gothic warhammer / maul (ref 06)
  // --------------------------------------------------------------------------
  registerMesh('weapon_hammer', function () {
    const g = builder();

    // Flanged octagonal iron pommel (y = -0.15..-0.08)
    g.addLoft([
      { y: -0.150, rx: 0.012, rz: 0.012 },
      { y: -0.132, rx: 0.030, rz: 0.030 },
      { y: -0.108, rx: 0.032, rz: 0.032 },
      { y: -0.082, rx: 0.021, rz: 0.021 }
    ], 8, 1, { capBot: true, capTop: true });
    addCollarRing(g, 0, -0.084, 0, 0.023, 0.005, 12, 6);

    // Ribbed leather grip (y = -0.08..+0.08)
    addRibbedGrip(g, -0.080, 0.080, 0.019, 0.022, 7, 14, true);

    // Banded ash haft (y = +0.08..+0.96)
    g.addLoft([
      { y: 0.080, rx: 0.018, rz: 0.021 },
      { y: 0.450, rx: 0.019, rz: 0.022 },
      { y: 0.780, rx: 0.021, rz: 0.024 },
      { y: 0.960, rx: 0.020, rz: 0.023 }
    ], 12, 2.0, { capBot: true, capTop: true });

    // Riveted iron langet straps flanking ±X & ±Z
    for (const sx of [-1, 1]) {
      g.addBoxBevel(sx * 0.020, 0.70, 0, 0.007, 0.46, 0.022, 0.002, 1);
      for (const ry of [0.51, 0.59, 0.67, 0.74]) {
        addRivet(g, [sx * 0.023, ry, 0], [sx, 0, 0], 0.004, 0.003, 6);
      }
    }
    addCollarRing(g, 0, 0.47, 0, 0.023, 0.006, 12, 6);
    addCollarRing(g, 0, 0.74, 0, 0.027, 0.007, 12, 8);

    // Central forged hexagonal head hub (y = +0.76..+0.98)
    g.addBoxBevel(0, 0.870, 0, 0.084, 0.165, 0.088, 0.014, 1);
    for (const sx of [-1, 1]) {
      g.addBoxBevel(sx * 0.044, 0.870, 0, 0.014, 0.125, 0.072, 0.005, 1);
      addRivet(g, [sx * 0.052, 0.870, 0], [sx, 0, 0], 0.013, 0.009, 8);
    }

    // Massive beveled hexagonal forged striking face toward +Z (z = +0.04..+0.26)
    const hs = g.vertCount();
    g.addLoft([
      { y: 0.040, rx: 0.046, rz: 0.056 },
      { y: 0.110, rx: 0.038, rz: 0.046 },
      { y: 0.195, rx: 0.056, rz: 0.068 },
      { y: 0.240, rx: 0.062, rz: 0.074 },
      { y: 0.252, rx: 0.052, rz: 0.064 }
    ], 6, 1.2, { capBot: false, capTop: true });
    g.transformSince(hs, 0, 0.870, 0, HALF_PI, 0, 0, 1, 1, 1);
    // Tenderizer pyramid studs on striking face (+Z)
    for (const oy of [-0.032, 0, 0.032]) {
      for (const ox of [-0.026, 0, 0.026]) {
        if (Math.abs(ox) > 0.02 && Math.abs(oy) > 0.02) continue;
        addSpike(g, [ox, 0.870 + oy, 0.248], [ox, 0.870 + oy, 0.266], 0.010, 4);
      }
    }

    // Curved armor-piercing beak toward -Z (z = -0.04..-0.24)
    g.addTube([
      [0, 0.878, -0.038, 0.030],
      [0, 0.872, -0.105, 0.024],
      [0, 0.848, -0.175, 0.015],
      [0, 0.812, -0.238, 0.005]
    ], 4, true, true);
    // Top buttress rib on beak
    g.addBoxBevel(0, 0.902, -0.088, 0.018, 0.026, 0.105, 0.004, 1);

    // Top crown spike (y = +0.96..+1.05)
    addCollarRing(g, 0, 0.958, 0, 0.028, 0.007, 12, 6);
    addSpike(g, [0, 0.960, 0], [0, 1.050, 0], 0.022, 4);

    return g.build();
  });

  // --------------------------------------------------------------------------
  // weapon_wand — Dark arcane bone-and-obsidian wand
  // --------------------------------------------------------------------------
  registerMesh('weapon_wand', function () {
    const g = builder();

    // Bone-knuckle pommel (y = -0.14..-0.08)
    g.addCylinder(0, -0.105, 0, 0.013, 0.015, 0.050, 10, true);
    for (const sx of [-1, 1]) {
      g.addSphere(sx * 0.013, -0.128, 0, 0.013, 0.012, 0.013, 10, 6);
    }
    addCollarRing(g, 0, -0.084, 0, 0.018, 0.0045, 12, 6);

    // Carved leather-and-bone palm grip (y = -0.08..+0.08)
    addRibbedGrip(g, -0.080, 0.080, 0.014, 0.016, 6, 12, true);

    // Ornate brass filigree collar (y = +0.09..+0.13)
    g.addLoft([
      { y: 0.088, rx: 0.020, rz: 0.020 },
      { y: 0.104, rx: 0.028, rz: 0.028 },
      { y: 0.118, rx: 0.032, rz: 0.032 },
      { y: 0.132, rx: 0.022, rz: 0.022 }
    ], 12, 1, { capBot: true, capTop: true });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      addRivet(g, [Math.cos(a) * 0.030, 0.112, Math.sin(a) * 0.030], [Math.cos(a), 0, Math.sin(a)], 0.0045, 0.004, 6);
    }

    // Spiraled rune-carved bone & obsidian shaft (y = +0.10..+0.50)
    for (let strand = 0; strand < 2; strand++) {
      const pts = [];
      const phase = strand * PI;
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        const y = lerp(0.110, 0.460, t);
        const tw = t * TAU * 2.1 + phase;
        const rOrbit = lerp(0.008, 0.005, t) + Math.sin(t * PI) * 0.004;
        const rTube = lerp(0.011, 0.007, t);
        const leanZ = t * t * 0.028;
        pts.push([Math.cos(tw) * rOrbit, y, leanZ + Math.sin(tw) * rOrbit, rTube]);
      }
      g.addTube(pts, 8, true, true);
    }
    addCollarRing(g, 0, 0.452, 0.026, 0.015, 0.0045, 12, 6);

    // Clawed brass/obsidian cage cradling crystal tip tilted toward +Z (y = +0.45..+0.56)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + PI * 0.25;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube([
        [ca * 0.013, 0.452, 0.026 + sa * 0.013, 0.005],
        [ca * 0.034, 0.486, 0.034 + sa * 0.034, 0.0045],
        [ca * 0.030, 0.526, 0.044 + sa * 0.030, 0.0038],
        [ca * 0.014, 0.556, 0.052 + sa * 0.014, 0.002]
      ], 6, true, true);
    }

    // Hard-faceted crystal focus tip (center ~ [0, 0.506, 0.038])
    const cs = g.vertCount();
    const ci = g.idx.length;
    g.addLoft([
      { y: -0.046, rx: 0.002, rz: 0.002 },
      { y: -0.014, rx: 0.020, rz: 0.020 },
      { y: 0.018, rx: 0.018, rz: 0.018 },
      { y: 0.054, rx: 0.001, rz: 0.001 }
    ], 6, 1, { capBot: false, capTop: false });
    g.flattenSince(ci, 1.0);
    g.transformSince(cs, 0, 0.505, 0.038, 0.22, 0, 0, 1, 1, 1);

    return g.build();
  });

  // --------------------------------------------------------------------------
  // npc_smith_hammer — Garrick's forged blacksmith cross-peen hammer
  // --------------------------------------------------------------------------
  registerMesh('npc_smith_hammer', function () {
    const g = builder();

    // Flared hickory handle butt (y = -0.13..-0.08)
    g.addLoft([
      { y: -0.130, rx: 0.022, rz: 0.028 },
      { y: -0.112, rx: 0.024, rz: 0.030 },
      { y: -0.082, rx: 0.019, rz: 0.024 }
    ], 12, 1, { capBot: true, capTop: true });

    // Ergonomic palm grip (y = -0.08..+0.08)
    addRibbedGrip(g, -0.080, 0.080, 0.018, 0.023, 5, 14, true);

    // Stout oval hardwood handle (y = +0.08..+0.58)
    g.addLoft([
      { y: 0.080, rx: 0.018, rz: 0.023 },
      { y: 0.260, rx: 0.019, rz: 0.024 },
      { y: 0.430, rx: 0.021, rz: 0.026 },
      { y: 0.578, rx: 0.019, rz: 0.025 }
    ], 12, 1.5, { capBot: true, capTop: true });
    // Forged eye wedge cap peeking above head
    g.addBoxBevel(0, 0.578, 0, 0.026, 0.016, 0.038, 0.004, 1);

    // Heavy forged-iron hammer hub (y = +0.44..+0.56)
    g.addBoxBevel(0, 0.500, 0, 0.092, 0.116, 0.092, 0.014, 1);
    for (const sx of [-1, 1]) {
      g.addBoxBevel(sx * 0.048, 0.500, 0, 0.010, 0.086, 0.068, 0.004, 1);
    }

    // Flat beveled square striking face toward +Z (z = +0.03..+0.16)
    g.addBoxBevel(0, 0.500, 0.092, 0.080, 0.088, 0.072, 0.010, 1);
    g.addBoxBevel(0, 0.500, 0.140, 0.094, 0.104, 0.040, 0.008, 1);

    // Tapered horizontal wedge cross-peen toward -Z (z = -0.03..-0.15)
    const pw = 0.044;
    const pBack = [-pw, 0.544, -0.040], pBackR = [pw, 0.544, -0.040];
    const pBotL = [-pw, 0.456, -0.040], pBotR = [pw, 0.456, -0.040];
    const edgeL = [-pw * 0.90, 0.509, -0.150], edgeR = [pw * 0.90, 0.509, -0.150];
    const edgeBL = [-pw * 0.90, 0.491, -0.150], edgeBR = [pw * 0.90, 0.491, -0.150];
    // Top, bottom, rear chisel tip, left (-X), right (+X) — all outward winding!
    g.addFace(pBackR, pBack, edgeL, edgeR, 0, 0, 1, 1);
    g.addFace(pBotL, pBotR, edgeBR, edgeBL, 0, 0, 1, 1);
    g.addFace(edgeR, edgeL, edgeBL, edgeBR, 0, 0, 1, 0.2);
    g.addFace(pBack, pBotL, edgeBL, edgeL, 0, 0, 1, 0.5);
    g.addFace(pBotR, pBackR, edgeR, edgeBR, 0, 0, 1, 0.5);
    // Collar reinforcing sleeve at peen neck
    g.addBoxBevel(0, 0.500, -0.056, 0.090, 0.088, 0.028, 0.006, 1);

    return g.build();
  });

  // ==========================================================================
  // 2. STAVES (Grip = (0,0,0), y = -0.92..+0.92, crown around (0,+0.86,0))
  // ==========================================================================

  function buildTwistedStaff() {
    const g = builder();

    // Lower bronze-shod ferrule butt (y = -0.92..-0.76)
    g.addLoft([
      { y: -0.920, rx: 0.005, rz: 0.005 },
      { y: -0.875, rx: 0.017, rz: 0.017 },
      { y: -0.815, rx: 0.024, rz: 0.024 },
      { y: -0.762, rx: 0.028, rz: 0.028 }
    ], 12, 1, { capBot: true, capTop: true });
    addCollarRing(g, 0, -0.764, 0, 0.027, 0.006, 14, 8);
    addCollarRing(g, 0, -0.822, 0, 0.023, 0.005, 12, 6);

    // Core dark hardwood shaft stabilizing the twisted strands (-0.77..+0.58)
    g.addLoft([
      { y: -0.770, rx: 0.018, rz: 0.018 },
      { y: -0.400, rx: 0.020, rz: 0.019, ox: 0.004 },
      { y: 0.000, rx: 0.021, rz: 0.021 },
      { y: 0.340, rx: 0.022, rz: 0.020, oz: -0.005 },
      { y: 0.580, rx: 0.020, rz: 0.019 }
    ], 12, 2.4, { capBot: true, capTop: true });

    // Leather-corded mid-shaft hand grip centered at (0,0,0) (y = -0.10..+0.10)
    addRibbedGrip(g, -0.100, 0.100, 0.024, 0.024, 8, 16, true);

    // Multi-strand gnarled spiraling dark-wood vines braided upward (-0.75..+0.64)
    for (let s = 0; s < 3; s++) {
      const pts = [];
      const phase = (s / 3) * TAU;
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const y = lerp(-0.74, 0.64, t);
        // Tight flush near hand grip (t ~ 0.53) so palm closes naturally
        const gripMask = 1 - 0.72 * Math.exp(-Math.pow((t - 0.53) / 0.14, 2));
        const orbit = lerp(0.011, 0.026, Math.pow(t, 1.3)) * gripMask;
        const tw = t * TAU * 2.6 + phase;
        const rad = lerp(0.0095, 0.0135, t) * (1 - 0.25 * (1 - gripMask)) + 0.002 * Math.sin(t * 23 + s);
        pts.push([Math.cos(tw) * orbit, y, Math.sin(tw) * orbit, rad]);
      }
      g.addTube(pts, 7, true, true);
    }

    // Ornate brass neck rings marking transition to upper crook
    addCollarRing(g, 0, 0.585, 0, 0.032, 0.007, 14, 8);
    addCollarRing(g, 0, 0.625, 0, 0.029, 0.006, 14, 8);

    // 4 asymmetrical gnarled vine-like prongs cradling orb_crystal (radius 0.072) at (0, +0.86, 0)
    // Open pocket keeps inner radial distance >= 0.090 around (0, 0.86, 0) so ZERO clipping!
    const prongs = [
      // Main tall sweeping horn curving over crown to y = +0.92
      [
        [0.012, 0.59, 0.008, 0.021],
        [0.096, 0.68, 0.048, 0.018],
        [0.136, 0.79, 0.056, 0.015],
        [0.128, 0.885, 0.036, 0.012],
        [0.088, 0.916, 0.014, 0.008],
        [0.072, 0.920, 0.006, 0.004]
      ],
      // Secondary counter-spiral cradling opposite side
      [
        [-0.016, 0.59, -0.010, 0.019],
        [-0.104, 0.69, -0.052, 0.016],
        [-0.132, 0.81, -0.034, 0.013],
        [-0.112, 0.892, 0.020, 0.010],
        [-0.084, 0.912, 0.044, 0.005]
      ],
      // Forward lower clasping tendril (+Z)
      [
        [-0.006, 0.60, 0.018, 0.016],
        [-0.056, 0.69, 0.104, 0.013],
        [-0.014, 0.78, 0.134, 0.011],
        [0.048, 0.855, 0.122, 0.008],
        [0.072, 0.884, 0.098, 0.004]
      ],
      // Rear curling root-spur (-Z)
      [
        [0.006, 0.60, -0.018, 0.017],
        [0.064, 0.68, -0.102, 0.014],
        [0.026, 0.77, -0.132, 0.011],
        [-0.038, 0.848, -0.118, 0.008],
        [-0.064, 0.886, -0.090, 0.004]
      ]
    ];
    for (const p of prongs) {
      g.addTube(p, 8, true, true);
    }

    // Small sculpted twig offshoots along upper crook (all staying outside orb radius)
    g.addTube([
      [0.092, 0.69, 0.042, 0.009],
      [0.148, 0.71, 0.018, 0.006],
      [0.168, 0.75, -0.004, 0.003]
    ], 6, true, true);
    g.addTube([
      [-0.098, 0.70, -0.046, 0.009],
      [-0.146, 0.74, -0.062, 0.006],
      [-0.156, 0.79, -0.042, 0.003]
    ], 6, true, true);

    return g.build();
  }

  registerMesh('weapon_staff', buildTwistedStaff);
  registerMesh('hero_twisted_staff', buildTwistedStaff);

  // --------------------------------------------------------------------------
  // npc_elder_staff — Elder Aldric's ornate Horadric walking staff
  // --------------------------------------------------------------------------
  registerMesh('npc_elder_staff', function () {
    const g = builder();

    // Iron-shod oak ferrule (y = -0.92..-0.77)
    g.addLoft([
      { y: -0.920, rx: 0.006, rz: 0.006 },
      { y: -0.880, rx: 0.018, rz: 0.018 },
      { y: -0.785, rx: 0.025, rz: 0.025 },
      { y: -0.768, rx: 0.027, rz: 0.027 }
    ], 12, 1, { capBot: true, capTop: true });
    addCollarRing(g, 0, -0.772, 0, 0.026, 0.0055, 14, 6);

    // Carved oak shaft (-0.77..+0.68) with rune-ring bands
    g.addLoft([
      { y: -0.770, rx: 0.020, rz: 0.020 },
      { y: -0.350, rx: 0.021, rz: 0.021 },
      { y: 0.000, rx: 0.022, rz: 0.022 },
      { y: 0.360, rx: 0.023, rz: 0.023 },
      { y: 0.675, rx: 0.024, rz: 0.024 }
    ], 14, 2.4, { capBot: true, capTop: true });

    // Leather palm grip centered at (0,0,0)
    addRibbedGrip(g, -0.100, 0.100, 0.024, 0.024, 7, 14, true);

    // Brass rune bands along shaft
    for (const ry of [-0.46, -0.24, 0.28, 0.50, 0.64, 0.68]) {
      addCollarRing(g, 0, ry, 0, 0.0255, 0.0055, 14, 6);
    }

    // Gothic brass lantern / shepherd-crook crown framing (0, +0.86, 0) up to y = +0.92
    for (let i = 0; i < 4; i++) {
      const a = i * HALF_PI;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube([
        [ca * 0.020, 0.675, sa * 0.020, 0.008],
        [ca * 0.095, 0.725, sa * 0.095, 0.007],
        [ca * 0.108, 0.810, sa * 0.108, 0.0065],
        [ca * 0.068, 0.885, sa * 0.068, 0.006],
        [0, 0.920, 0, 0.006]
      ], 6, true, true);
    }
    // Lower & upper lantern rings
    addCollarRing(g, 0, 0.725, 0, 0.095, 0.006, 16, 6);
    addCollarRing(g, 0, 0.878, 0, 0.068, 0.005, 16, 6);
    // Hanging iron talisman ring & diamond charm centered at (0, +0.81, 0) inside lantern
    addOrientedTorus(g, 0, 0.805, 0, 0.036, 0.005, 14, 6, 0, 0, 0);
    g.addSphere(0, 0.805, 0, 0.016, 0.022, 0.016, 6, 4);

    return g.build();
  });

  // ==========================================================================
  // 3. BOWS & CROSSBOW (Grip = (0,0,0), projectiles point along +Z)
  // ==========================================================================

  function buildRecurveBow() {
    const g = builder();

    // Ergonomic sculpted riser grip centered EXACTLY at (0, 0, 0)
    g.addLoft([
      { y: -0.100, rx: 0.017, rz: 0.026, oz: -0.004 },
      { y: -0.065, rx: 0.016, rz: 0.023, oz: 0.004 },
      { y: 0.000, rx: 0.016, rz: 0.022, oz: 0.002 },
      { y: 0.055, rx: 0.015, rz: 0.022, oz: 0.000 },
      { y: 0.068, rx: 0.011, rz: 0.021, ox: -0.004 }, // subtle arrow shelf cutout on +X
      { y: 0.100, rx: 0.017, rz: 0.025, oz: -0.004 }
    ], 12, 1, { capBot: true, capTop: true });
    // Leather wrap grip band centered at y = 0
    addRibbedGrip(g, -0.078, 0.058, 0.0175, 0.024, 6, 12, true);

    // Symmetrical laminated double-curved dark-yew recurve limbs (y = -0.68..+0.68)
    for (const sy of [-1, 1]) {
      const limbPts = [
        [0, sy * 0.095, -0.004, 0.019],
        [0, sy * 0.210, -0.020, 0.017],
        [0, sy * 0.340, -0.062, 0.015],
        [0, sy * 0.470, -0.128, 0.013],
        [0, sy * 0.575, -0.194, 0.011],
        [0, sy * 0.640, -0.228, 0.0095],
        [0, sy * 0.680, -0.220, 0.0075] // recurved horn nock tip at (±0.68, -0.22)
      ];
      g.addTube(limbPts, 10, true, true);
      // Horn tip overlay nock cap
      addSpike(g, [0, sy * 0.660, -0.224], [0, sy * 0.680, -0.205], 0.009, 6);
      // Decorative brass/leather limb binding wraps
      for (const frac of [0.16, 0.36]) {
        const yw = sy * lerp(0.095, 0.575, frac);
        const zw = lerp(-0.004, -0.194, frac * frac);
        g.addBoxBevel(0, yw, zw * 0.85, 0.036, 0.024, 0.028, 0.004, 1);
      }
    }

    // Taut vertical bowstring at z = -0.22 (y = -0.66..+0.66)
    g.addTube([
      [0, -0.660, -0.220, 0.0032],
      [0, 0.000, -0.220, 0.0032],
      [0, 0.660, -0.220, 0.0032]
    ], 6, true, true);

    // Nocked feathered arrow resting cleanly across shelf pointing along +Z (-0.22..+0.48)
    const as = g.vertCount();
    addArrowAlongZ(g, -0.220, 0.480, 0.0052, 0.130, 0.022, 0.088, 0.042, 0.3);
    g.transformSince(as, 0.012, 0.068, 0, 0, 0, 0, 1, 1, 1);

    return g.build();
  }

  registerMesh('weapon_bow', buildRecurveBow);
  registerMesh('hero_recurve_bow', buildRecurveBow);

  // --------------------------------------------------------------------------
  // weapon_crossbow — Dark-walnut heavy arbalest
  // --------------------------------------------------------------------------
  registerMesh('weapon_crossbow', function () {
    const g2 = builder();
    // Pistol / trigger grip centered at (0, 0, 0)
    {
      const sG = g2.vertCount();
      addRibbedGrip(g2, -0.095, 0.045, 0.019, 0.024, 5, 12, true);
      g2.transformSince(sG, 0, 0.0, 0.0, 0.22, 0, 0, 1, 1, 1);
    }
    // Iron trigger lever
    g2.addTube([
      [0, 0.012, 0.032, 0.006],
      [0, -0.055, 0.062, 0.005],
      [0, -0.050, 0.132, 0.005],
      [0, 0.018, 0.145, 0.005]
    ], 6, true, true);
    // Cheek stock (z = -0.24..+0.02)
    {
      const st = g2.vertCount();
      g2.addLoft([
        { y: -0.240, rx: 0.020, rz: 0.056, oz: 0.026 },
        { y: -0.140, rx: 0.022, rz: 0.046, oz: 0.032 },
        { y: -0.030, rx: 0.024, rz: 0.038, oz: 0.038 },
        { y: 0.020, rx: 0.026, rz: 0.034, oz: 0.042 }
      ], 12, 1.2, { capBot: true, capTop: true });
      g2.transformSince(st, 0, 0, 0, HALF_PI, 0, 0, 1, 1, 1);
      // Iron buttplate at z = -0.242
      g2.addBoxBevel(0, 0.026, -0.242, 0.044, 0.114, 0.016, 0.004, 1);
    }
    // Main grooved bolted rail (z = 0.0..+0.60)
    g2.addBoxBevel(0, 0.036, 0.300, 0.062, 0.042, 0.600, 0.007, 1.4);
    // Raised steel side guides creating recessed bolt groove
    for (const sx of [-1, 1]) {
      g2.addBoxBevel(sx * 0.024, 0.061, 0.320, 0.014, 0.014, 0.560, 0.003, 1);
      for (const rz of [0.10, 0.24, 0.38, 0.52]) {
        addRivet(g2, [sx * 0.031, 0.038, rz], [sx, 0, 0], 0.0045, 0.0035, 6);
      }
    }
    // Brass trigger rolling nut at z = +0.08
    {
      const ns = g2.vertCount();
      g2.addCylinder(0, 0, 0, 0.018, 0.018, 0.026, 12, true);
      g2.transformSince(ns, 0, 0.064, 0.080, 0, 0, HALF_PI, 1, 1, 1);
    }
    // Heavy iron prod bracket at z = +0.46
    g2.addBoxBevel(0, 0.042, 0.460, 0.108, 0.064, 0.082, 0.010, 1);
    // Recurved laminated steel prod bow spanning x = -0.44..+0.44 at z = +0.46
    for (const sx of [-1, 1]) {
      g2.addTube([
        [sx * 0.035, 0.044, 0.460, 0.020],
        [sx * 0.165, 0.048, 0.452, 0.018],
        [sx * 0.300, 0.054, 0.415, 0.014],
        [sx * 0.405, 0.058, 0.362, 0.011],
        [sx * 0.440, 0.060, 0.340, 0.009]
      ], 8, true, true);
    }
    // Taut drawn bowstring from prod tips back to rolling nut (z = +0.08)
    for (const sx of [-1, 1]) {
      g2.addTube([
        [sx * 0.434, 0.060, 0.342, 0.0038],
        [0, 0.068, 0.080, 0.0038]
      ], 6, true, true);
    }
    // Iron loading stirrup protruding forward at z = +0.62
    g2.addTube([
      [-0.032, 0.034, 0.560, 0.008],
      [-0.064, 0.024, 0.620, 0.008],
      [0.0, 0.020, 0.628, 0.0085],
      [0.064, 0.024, 0.620, 0.008],
      [0.032, 0.034, 0.560, 0.008]
    ], 8, true, true);

    // Loaded broadhead steel bolt resting cleanly in groove (+Z)
    {
      const bs = g2.vertCount();
      addArrowAlongZ(g2, 0.082, 0.565, 0.0062, 0.090, 0.018, 0.078, 0.038, 0);
      g2.transformSince(bs, 0, 0.066, 0, 0, 0, 0, 1, 1, 1);
    }

    return g2.build();
  });

  // ==========================================================================
  // 4. OFFHANDS & NPC PROPS (Grip / Mount centered at (0, 0, 0))
  // ==========================================================================

  // --------------------------------------------------------------------------
  // offhand_shield — D2R spiked/riveted heater-kite shield (refs 06 & 09)
  // --------------------------------------------------------------------------
  registerMesh('offhand_shield', function () {
    const g = builder();

    const evalFace = makeHeaterEvaluator(0.268, -0.44, 0.32, 0.044, 0.048, 0.028);

    // Inner iron handle & curved leather forearm strap centered at (0, 0, 0)
    addShieldInnerGrip(g, 0.046);

    // Curved solid steel heater-kite shield body facing +Z
    g.addCurvedShell(14, 14, evalFace, 0.022, 1.5, false);

    // Thick embossed metallic outer border rim along entire perimeter
    const rimPts = [];
    for (let i = 0; i <= 12; i++) rimPts.push(evalFace(0, i / 12));
    for (let i = 1; i <= 10; i++) rimPts.push(evalFace(i / 10, 1));
    for (let i = 11; i >= 0; i--) rimPts.push(evalFace(1, i / 12));
    for (let i = 0; i < rimPts.length; i++) {
      rimPts[i] = [rimPts[i][0], rimPts[i][1], rimPts[i][2] + 0.008, 0.017];
    }
    g.addTube(rimPts, 8, true, true);

    // 16 domed perimeter rivets evenly studded along the border rim
    for (let i = 0; i < 16; i++) {
      const idx = Math.floor((i / 16) * (rimPts.length - 1));
      const rp = rimPts[idx];
      addRivet(g, [rp[0], rp[1], rp[2] + 0.013], [rp[0] * 0.4, 0, 1], 0.0095, 0.0085, 8);
    }

    // Embossed Gothic cross & 4 radial reinforcement ribs converging to center boss
    const bossPos = evalFace(0.5, 0.60);
    // Vertical spine rib
    const vRib = [];
    for (let i = 0; i <= 10; i++) {
      const p = evalFace(0.5, lerp(0.05, 0.96, i / 10));
      vRib.push([p[0], p[1], p[2] + 0.009, 0.012]);
    }
    g.addTube(vRib, 6, true, true);
    // Horizontal cross bar
    const hRib = [];
    for (let i = 0; i <= 10; i++) {
      const p = evalFace(lerp(0.06, 0.94, i / 10), 0.60);
      hRib.push([p[0], p[1], p[2] + 0.009, 0.012]);
    }
    g.addTube(hRib, 6, true, true);
    // 4 diagonal radial ribs
    for (const [tu, tv] of [[0.10, 0.88], [0.90, 0.88], [0.22, 0.25], [0.78, 0.25]]) {
      const pEnd = evalFace(tu, tv);
      const pMid = evalFace(lerp(0.5, tu, 0.5), lerp(0.60, tv, 0.5));
      g.addTube([
        [bossPos[0], bossPos[1], bossPos[2] + 0.008, 0.010],
        [pMid[0], pMid[1], pMid[2] + 0.008, 0.009],
        [pEnd[0], pEnd[1], pEnd[2] + 0.008, 0.008]
      ], 6, true, true);
    }

    // Prominent domed steel center boss ringed with 8 rivets + central defensive spike (+Z)
    g.addSphere(bossPos[0], bossPos[1], bossPos[2] + 0.004, 0.064, 0.064, 0.044, 14, 8);
    addOrientedTorus(g, bossPos[0], bossPos[1], bossPos[2] + 0.014, 0.062, 0.009, 16, 6, 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      addRivet(g, [bossPos[0] + Math.cos(a) * 0.072, bossPos[1] + Math.sin(a) * 0.072, bossPos[2] + 0.009], [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 1], 0.0065, 0.0055, 6);
    }
    addSpike(g, [bossPos[0], bossPos[1], bossPos[2] + 0.042], [bossPos[0], bossPos[1], bossPos[2] + 0.120], 0.022, 6);

    // Subtle forged perimeter edge studs inspired by D2R warrior shield (ref 09)
    const studSamples = [
      [0, 0.18], [0, 0.44], [0, 0.72], [0, 0.94],
      [1, 0.18], [1, 0.44], [1, 0.72], [1, 0.94],
      [0.5, 0.0], [0.25, 1.0], [0.75, 1.0]
    ];
    for (const [su, sv] of studSamples) {
      const p = evalFace(su, sv);
      const dx = su === 0 ? -1 : su === 1 ? 1 : (su - 0.5) * 1.4;
      const dy = sv === 0 ? -1 : sv >= 0.98 ? 1 : (sv - 0.55) * 0.5;
      const dl = Math.hypot(dx, dy) || 1;
      addSpike(g, [p[0], p[1], p[2] + 0.004], [p[0] + (dx / dl) * 0.048, p[1] + (dy / dl) * 0.048, p[2] + 0.014], 0.010, 4);
    }

    return g.build();
  });

  // --------------------------------------------------------------------------
  // offhand_tower_shield — Heavy cathedral pavise tower shield
  // --------------------------------------------------------------------------
  registerMesh('offhand_tower_shield', function () {
    const g = builder();

    const evalFace = makePaviseEvaluator(0.305, -0.56, 0.49, 0.042, 0.064, 0.024);

    // Inner grip handle + forearm strap at (0, 0, 0)
    addShieldInnerGrip(g, 0.046);

    // Solid curved pavise face (+Z)
    g.addCurvedShell(16, 14, evalFace, 0.024, 1.8, false);

    // Thick riveted perimeter frame border
    const rim = [];
    for (let i = 0; i <= 12; i++) rim.push(evalFace(0, i / 12));
    for (let i = 1; i <= 10; i++) rim.push(evalFace(i / 10, 1));
    for (let i = 11; i >= 0; i--) rim.push(evalFace(1, i / 12));
    for (let i = 9; i >= 0; i--) rim.push(evalFace(i / 10, 0));
    for (let i = 0; i < rim.length; i++) {
      rim[i] = [rim[i][0], rim[i][1], rim[i][2] + 0.010, 0.020];
    }
    g.addTube(rim, 8, true, true);

    // 20 domed perimeter rivets
    for (let i = 0; i < 20; i++) {
      const idx = Math.floor((i / 20) * (rim.length - 1));
      const rp = rim[idx];
      addRivet(g, [rp[0], rp[1], rp[2] + 0.016], [rp[0] * 0.45, 0, 1], 0.010, 0.008, 8);
    }

    // Raised Gothic pointed-arch relief frame across the face
    const archPts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const u = lerp(0.18, 0.82, t);
      const archV = 0.72 + Math.sin(t * PI) * 0.19 - Math.abs(t - 0.5) * 0.04;
      const p = evalFace(u, archV);
      archPts.push([p[0], p[1], p[2] + 0.011, 0.013]);
    }
    g.addTube(archPts, 6, true, true);
    for (const su of [0.18, 0.82]) {
      const col = [];
      for (let i = 0; i <= 8; i++) {
        const p = evalFace(su, lerp(0.12, 0.72, i / 8));
        col.push([p[0], p[1], p[2] + 0.011, 0.012]);
      }
      g.addTube(col, 6, true, true);
    }
    // Central vertical keel ridge + horizontal bar
    const keel = [];
    for (let i = 0; i <= 12; i++) {
      const p = evalFace(0.5, lerp(0.05, 0.94, i / 12));
      keel.push([p[0], p[1], p[2] + 0.013, 0.014]);
    }
    g.addTube(keel, 6, true, true);
    const bar = [];
    for (let i = 0; i <= 10; i++) {
      const p = evalFace(lerp(0.08, 0.92, i / 10), 0.54);
      bar.push([p[0], p[1], p[2] + 0.011, 0.012]);
    }
    g.addTube(bar, 6, true, true);

    // Center domed steel boss
    const boss = evalFace(0.5, 0.54);
    g.addSphere(boss[0], boss[1], boss[2] + 0.006, 0.072, 0.072, 0.044, 14, 8);
    addOrientedTorus(g, boss[0], boss[1], boss[2] + 0.014, 0.070, 0.010, 16, 6, 0, 0, 0);

    return g.build();
  });

  // --------------------------------------------------------------------------
  // offhand_focus — Ornate Gothic leather-bound grimoire
  // Bounds ≈ x: -0.08..+0.08, y: -0.11..+0.11, z: -0.03..+0.03
  // --------------------------------------------------------------------------
  registerMesh('offhand_focus', function () {
    const g = builder();

    // Recessed beveled parchment page block
    g.addBoxBevel(0.004, 0.0, 0.0, 0.136, 0.198, 0.036, 0.004, 1.5);
    // Page-edge ruling ridges
    for (const sz of [-0.009, 0.0, 0.009]) {
      g.addBox(0.0725, 0.0, sz, 0.002, 0.190, 0.003, 1);
    }

    // Overhanging embossed leather front (+Z) & back (-Z) covers
    for (const sz of [-1, 1]) {
      g.addBoxBevel(0.002, 0.0, sz * 0.023, 0.156, 0.218, 0.012, 0.003, 1.2);
      // Recessed rectangular border molding on covers
      g.addBoxBevel(0.004, 0.094, sz * 0.028, 0.132, 0.010, 0.004, 0.001, 1);
      g.addBoxBevel(0.004, -0.094, sz * 0.028, 0.132, 0.010, 0.004, 0.001, 1);
      g.addBoxBevel(-0.056, 0.0, sz * 0.028, 0.010, 0.190, 0.004, 0.001, 1);
      g.addBoxBevel(0.064, 0.0, sz * 0.028, 0.010, 0.190, 0.004, 0.001, 1);
    }

    // Rounded ribbed leather spine on -X with 5 raised binding cords
    g.addLoft([
      { y: -0.109, rx: 0.016, rz: 0.029, ox: -0.068 },
      { y: 0.000, rx: 0.017, rz: 0.030, ox: -0.068 },
      { y: 0.109, rx: 0.016, rz: 0.029, ox: -0.068 }
    ], 14, 1, { capBot: true, capTop: true });
    for (const cy of [-0.072, -0.036, 0.0, 0.036, 0.072]) {
      g.addLoft([
        { y: cy - 0.006, rx: 0.020, rz: 0.032, ox: -0.069 },
        { y: cy, rx: 0.022, rz: 0.034, ox: -0.069 },
        { y: cy + 0.006, rx: 0.020, rz: 0.032, ox: -0.069 }
      ], 12, 1, { capBot: false, capTop: false });
    }

    // 8 brass corner protector clasps
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const cx = sx > 0 ? 0.068 : -0.062;
          const cy = sy * 0.098;
          g.addBoxBevel(cx, cy, sz * 0.026, 0.024, 0.024, 0.009, 0.002, 1);
          addRivet(g, [cx - sx * 0.004, cy - sy * 0.004, sz * 0.030], [0, 0, sz], 0.0032, 0.0024, 6);
        }
      }
    }

    // Central embossed octagonal arcane seal medallion on +Z cover
    const ms = g.vertCount();
    g.addLoft([
      { y: 0.0, rx: 0.044, rz: 0.044 },
      { y: 0.007, rx: 0.040, rz: 0.040 },
      { y: 0.011, rx: 0.030, rz: 0.030 }
    ], 8, 1, { capBot: true, capTop: true });
    g.transformSince(ms, 0.006, 0.0, 0.027, HALF_PI, 0, 0, 1, 1, 1);
    addOrientedTorus(g, 0.006, 0.0, 0.031, 0.030, 0.004, 12, 6, 0, 0, 0);
    g.addBoxBevel(0.006, 0.0, 0.033, 0.009, 0.044, 0.005, 0.001, 1);
    g.addBoxBevel(0.006, 0.0, 0.033, 0.044, 0.009, 0.005, 0.001, 1);

    // Twin iron edge clasps wrapping over +X fore-edge
    for (const cy of [-0.046, 0.046]) {
      g.addBoxBevel(0.078, cy, 0.0, 0.012, 0.022, 0.056, 0.002, 1);
      g.addBoxBevel(0.068, cy, 0.027, 0.024, 0.018, 0.007, 0.001, 1);
      g.addBoxBevel(0.068, cy, -0.027, 0.024, 0.018, 0.007, 0.001, 1);
    }

    // Top iron carry ring mounted to spine crown
    addOrientedTorus(g, -0.068, 0.116, 0.0, 0.014, 0.0032, 12, 6, 0, HALF_PI, 0);

    return g.build();
  });

  // --------------------------------------------------------------------------
  // offhand_quiver — Stitched leather quiver with 9 feathered arrows (+Y)
  // --------------------------------------------------------------------------
  registerMesh('offhand_quiver', function () {
    const g = builder();

    // Tapered stitched leather body (y = -0.28..+0.29)
    g.addLoft([
      { y: -0.280, rx: 0.054, rz: 0.042 },
      { y: -0.220, rx: 0.064, rz: 0.050 },
      { y: 0.000, rx: 0.076, rz: 0.058 },
      { y: 0.210, rx: 0.088, rz: 0.066 },
      { y: 0.290, rx: 0.094, rz: 0.070 }
    ], 16, 1.8, { capBot: true, capTop: true });

    // Rolled stitched mouth collar at top (y = +0.28..+0.31)
    addOrientedTorus(g, 0, 0.292, 0, 0.083, 0.014, 18, 8, HALF_PI, 0, 0);

    // 3 raised leather reinforcement bands
    for (const [by, rScale] of [[-0.18, 0.90], [0.02, 1.02], [0.19, 1.15]]) {
      g.addLoft([
        { y: by - 0.018, rx: 0.078 * rScale, rz: 0.060 * rScale },
        { y: by, rx: 0.083 * rScale, rz: 0.065 * rScale },
        { y: by + 0.018, rx: 0.078 * rScale, rz: 0.060 * rScale }
      ], 16, 1, { capBot: false, capTop: false });
    }
    // Brass strap buckle on front (+Z)
    g.addBoxBevel(0, 0.020, 0.068, 0.036, 0.036, 0.010, 0.002, 1);
    g.addBoxBevel(0, 0.020, 0.072, 0.012, 0.028, 0.008, 0.001, 1);
    // Side strap attachment loops
    addOrientedTorus(g, -0.076, 0.185, 0, 0.016, 0.004, 10, 6, 0, 0, HALF_PI);
    addOrientedTorus(g, -0.068, -0.175, 0, 0.016, 0.004, 10, 6, 0, 0, HALF_PI);

    // 9 staggered wooden arrows with sculpted 3-vane feather fletchings protruding along +Y (y = +0.28..+0.56)
    const arrowSpecs = [
      [0.000, 0.000, 0.560, 0.02, -0.01],
      [-0.042, 0.012, 0.535, -0.08, 0.04],
      [0.044, -0.010, 0.542, 0.09, -0.03],
      [-0.022, -0.032, 0.515, -0.05, -0.07],
      [0.026, 0.030, 0.525, 0.06, 0.07],
      [-0.052, -0.016, 0.500, -0.11, -0.04],
      [0.052, 0.016, 0.508, 0.10, 0.05],
      [-0.010, 0.038, 0.492, -0.03, 0.09],
      [0.014, -0.038, 0.496, 0.04, -0.08]
    ];
    for (let i = 0; i < arrowSpecs.length; i++) {
      const [ox, oz, yTop, rx, rz] = arrowSpecs[i];
      const as = g.vertCount();
      // Build arrow along +Z then rotate -HALF_PI around X so tail points down into quiver & fletchings point +Y
      const yLen = yTop - 0.18;
      // Shaft
      g.addCylinder(0, yLen * 0.5, 0, 0.0048, 0.0048, yLen, 6, true);
      // 3 feather vanes near top
      const v0 = yLen - 0.125;
      const v3 = yLen - 0.018;
      for (let v = 0; v < 3; v++) {
        const a = (v / 3) * TAU + i * 0.47;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addDoubleFace(
          [ca * 0.004, v0, sa * 0.004],
          [ca * 0.020, v0 + 0.025, sa * 0.020],
          [ca * 0.018, v3 - 0.022, sa * 0.018],
          [ca * 0.004, v3, sa * 0.004],
          0, 0, 1, 1
        );
      }
      // Small nock knob
      g.addCylinder(0, yLen, 0, 0.0062, 0.0055, 0.012, 6, true);
      g.transformSince(as, ox, 0.18, oz, rx, 0, rz, 1, 1, 1);
    }

    return g.build();
  });

  // --------------------------------------------------------------------------
  // npc_alchemy_flask — Apothecary Lyra's glowing potion vial
  // --------------------------------------------------------------------------
  registerMesh('npc_alchemy_flask', function () {
    const g = builder();

    // Faceted rounded glass bulb (y = -0.10..+0.02, radius 0.068)
    const bs = g.vertCount();
    const bi = g.idx.length;
    g.addLoft([
      { y: -0.100, rx: 0.028, rz: 0.028 },
      { y: -0.092, rx: 0.052, rz: 0.052 },
      { y: -0.066, rx: 0.068, rz: 0.068 },
      { y: -0.036, rx: 0.066, rz: 0.066 },
      { y: -0.004, rx: 0.044, rz: 0.044 },
      { y: 0.022, rx: 0.022, rz: 0.022 }
    ], 12, 1, { capBot: true, capTop: false });
    g.flattenSince(bi, 0.45);
    void bs;

    // Narrow flared glass neck (y = +0.02..+0.09) & rolled glass lip
    g.addLoft([
      { y: 0.020, rx: 0.022, rz: 0.022 },
      { y: 0.055, rx: 0.019, rz: 0.019 },
      { y: 0.082, rx: 0.025, rz: 0.025 },
      { y: 0.094, rx: 0.029, rz: 0.029 },
      { y: 0.098, rx: 0.022, rz: 0.022 }
    ], 14, 1, { capBot: false, capTop: true });
    addCollarRing(g, 0, 0.090, 0, 0.027, 0.006, 14, 8);

    // Stitched leather/brass sling cradle wrapping the bulb
    addCollarRing(g, 0, -0.048, 0, 0.070, 0.0065, 18, 8);
    addCollarRing(g, 0, 0.014, 0, 0.028, 0.0055, 16, 6);
    addCollarRing(g, 0, 0.026, 0, 0.023, 0.0042, 14, 6);
    addCollarRing(g, 0, -0.094, 0, 0.036, 0.0055, 16, 6);
    g.addBoxBevel(0, -0.048, 0.074, 0.018, 0.018, 0.008, 0.002, 1); // tiny brass buckle
    for (let i = 0; i < 4; i++) {
      const a = i * HALF_PI + PI * 0.25;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube([
        [ca * 0.026, -0.098, sa * 0.026, 0.0045],
        [ca * 0.068, -0.068, sa * 0.068, 0.005],
        [ca * 0.072, -0.040, sa * 0.072, 0.005],
        [ca * 0.048, -0.004, sa * 0.048, 0.0045],
        [ca * 0.028, 0.015, sa * 0.028, 0.004]
      ], 6, true, true);
      addRivet(g, [ca * 0.075, -0.048, sa * 0.075], [ca, 0, sa], 0.0042, 0.0032, 6);
    }

    // Tapered beveled cork stopper (y = +0.08..+0.135)
    g.addLoft([
      { y: 0.082, rx: 0.018, rz: 0.018 },
      { y: 0.112, rx: 0.022, rz: 0.022 },
      { y: 0.132, rx: 0.024, rz: 0.024 },
      { y: 0.136, rx: 0.019, rz: 0.019 }
    ], 12, 1, { capBot: false, capTop: true });

    return g.build();
  });
})(window);
