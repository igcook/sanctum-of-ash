// ============================================================================
// SANCTUM OF ASH - Gothic Dark-Fantasy UI, Orb HUD, Overlay & RPG Modals
// Zero external libraries — self-contained DOM, Canvas2D & inline SVG craft
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const M = SOA.Math || {
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t
  };

  // --------------------------------------------------------------------------
  // Module Internal State
  // --------------------------------------------------------------------------
  let uiLayer = null;
  let overlayCanvas = null;
  let overlayCtx = null;
  let minimapCanvas = null;
  let minimapCtx = null;
  let hpOrbCanvas = null;
  let hpOrbCtx = null;
  let mpOrbCanvas = null;
  let mpOrbCtx = null;
  let tooltipEl = null;
  let toastContainer = null;

  let els = {};
  let initialized = false;
  let activeSubTab = {
    blacksmith: 'buy',
    apothecary: 'buy'
  };
  let selectedTemperSlot = 'weapon';
  let lastModalRendered = null;
  let lastModalDataHash = '';
  let pointerOverUI = false;
  let currentTooltipData = null;
  let lastMouseX = 0;
  let lastMouseY = 0;

  // Smooth visual gauges
  let displayHpPct = 1;
  let trailHpPct = 1;
  let displayMpPct = 1;
  let lastTargetId = null;
  let targetTrailPct = 1;

  // Clickable world-space loot nameplate hitboxes
  let lootLabelRects = [];

  // Orb bubble / mote particles
  const hpBubbles = [];
  const mpMotes = [];
  for (let i = 0; i < 20; i++) {
    hpBubbles.push({
      x: Math.random(),
      y: Math.random(),
      r: 1.5 + Math.random() * 3.8,
      speed: 0.10 + Math.random() * 0.22,
      wobble: Math.random() * Math.PI * 2,
      alpha: 0.18 + Math.random() * 0.34
    });
    mpMotes.push({
      x: Math.random(),
      y: Math.random(),
      r: 1.3 + Math.random() * 3.2,
      speed: 0.08 + Math.random() * 0.18,
      phase: Math.random() * Math.PI * 2,
      orbit: 0.04 + Math.random() * 0.11,
      alpha: 0.22 + Math.random() * 0.42
    });
  }

  // --------------------------------------------------------------------------
  // 2x Retina Gothic Renaissance Bas-Relief Basalt Orb Statues (352x408)
  // Inspired by Diablo II: Resurrected — smooth volumetric chiaroscuro stone,
  // multi-tiered curved feathered wings, classical downcast angel profile,
  // anatomical hunched gargoyle with hollowed brow sockets & scalloped bat wings
  // --------------------------------------------------------------------------
  function makeSculptRNG(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function paintSoftDab(ctx, cx, cy, rx, ry, rot, innerRGBA, midRGBA, outerRGBA) {
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0.0, innerRGBA);
    if (midRGBA) g.addColorStop(0.55, midRGBA);
    g.addColorStop(1.0, outerRGBA || 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function paintStoneForm(ctx, pathFn, x0, y0, x1, y1, stops, rimCol, shadowOpts, extraFn) {
    ctx.save();
    if (shadowOpts) {
      ctx.shadowColor = shadowOpts.color || 'rgba(3, 2, 5, 0.84)';
      ctx.shadowBlur = shadowOpts.blur || 12;
      ctx.shadowOffsetX = shadowOpts.ox || 0;
      ctx.shadowOffsetY = shadowOpts.oy || 5;
    }
    ctx.beginPath();
    pathFn(ctx);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();

    if (extraFn || rimCol) {
      ctx.save();
      ctx.beginPath();
      pathFn(ctx);
      ctx.clip();
      if (extraFn) extraFn(ctx);
      if (rimCol) {
        ctx.strokeStyle = rimCol;
        ctx.lineWidth = 2.0;
        ctx.translate(0.9, 1.0);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function paintCurvedPlume(ctx, x0, y0, cx, cy, x1, y1, wBase, wTip, tone) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    // Soft cast ambient-occlusion shadow directly beneath feather
    ctx.save();
    ctx.shadowColor = 'rgba(2, 2, 4, 0.86)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetX = -1;
    ctx.shadowOffsetY = 4;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx + nx * wBase, cy + ny * wBase, x1, y1);
    ctx.quadraticCurveTo(cx - nx * wTip, cy - ny * wTip, x0, y0);
    ctx.closePath();

    // Cylindrical cross-vane shading: bright curved upper edge fading into deep lower crevice
    const gx0 = cx + nx * wBase * 0.85;
    const gy0 = cy + ny * wBase * 0.85;
    const gx1 = cx - nx * wTip * 0.95;
    const gy1 = cy - ny * wTip * 0.95;
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    if (tone === 'hi') {
      g.addColorStop(0.0, '#908982');
      g.addColorStop(0.28, '#66615f');
      g.addColorStop(0.68, '#363338');
      g.addColorStop(1.0, '#161419');
    } else if (tone === 'mid') {
      g.addColorStop(0.0, '#746f6b');
      g.addColorStop(0.32, '#4c494c');
      g.addColorStop(0.72, '#27252a');
      g.addColorStop(1.0, '#111015');
    } else {
      g.addColorStop(0.0, '#524e4e');
      g.addColorStop(0.38, '#323035');
      g.addColorStop(0.78, '#1a181e');
      g.addColorStop(1.0, '#0c0b10');
    }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();

    // Fine carved rachis highlight & curved feather barbs inside clipped plume
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx + nx * wBase, cy + ny * wBase, x1, y1);
    ctx.quadraticCurveTo(cx - nx * wTip, cy - ny * wTip, x0, y0);
    ctx.closePath();
    ctx.clip();

    // Soft lengthwise falloff toward feather tip
    const tipFade = ctx.createLinearGradient(x0, y0, x1, y1);
    tipFade.addColorStop(0.0, 'rgba(215, 208, 198, 0.14)');
    tipFade.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    tipFade.addColorStop(1.0, 'rgba(4, 3, 6, 0.42)');
    ctx.fillStyle = tipFade;
    ctx.fillRect(Math.min(x0, cx, x1) - 30, Math.min(y0, cy, y1) - 30, Math.abs(dx) + 80, Math.abs(dy) + 80);

    // Sculpted central quill ridge
    ctx.beginPath();
    ctx.moveTo(x0 + dx * 0.04, y0 + dy * 0.04);
    ctx.quadraticCurveTo(cx + nx * (wBase - wTip) * 0.22, cy + ny * (wBase - wTip) * 0.22, x1 - dx * 0.08, y1 - dy * 0.08);
    ctx.strokeStyle = tone === 'hi'
      ? 'rgba(196, 188, 178, 0.42)'
      : tone === 'mid'
        ? 'rgba(155, 148, 140, 0.28)'
        : 'rgba(115, 110, 106, 0.18)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Delicate curved stone feather barb notches
    ctx.strokeStyle = 'rgba(7, 6, 10, 0.36)';
    ctx.lineWidth = 0.85;
    for (let t = 0.16; t <= 0.86; t += 0.11) {
      const mt = 1 - t;
      const qx = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const qy = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(qx + nx * wBase * 0.72 + dx * 0.06, qy + ny * wBase * 0.72 + dy * 0.06);
      ctx.moveTo(qx, qy);
      ctx.lineTo(qx - nx * wTip * 0.65 + dx * 0.04, qy - ny * wTip * 0.65 + dy * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paintSculptedFinger(ctx, x0, y0, cx, cy, x1, y1, thickness, hiCol, loCol) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    ctx.save();
    ctx.shadowColor = 'rgba(2, 2, 5, 0.88)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0 + nx * thickness * 0.55, y0 + ny * thickness * 0.55);
    ctx.quadraticCurveTo(cx + nx * thickness * 0.44, cy + ny * thickness * 0.44, x1, y1);
    ctx.quadraticCurveTo(cx - nx * thickness * 0.40, cy - ny * thickness * 0.40, x0 - nx * thickness * 0.50, y0 - ny * thickness * 0.50);
    ctx.closePath();

    const g = ctx.createLinearGradient(cx + nx * thickness, cy + ny * thickness, cx - nx * thickness, cy - ny * thickness);
    g.addColorStop(0.0, hiCol || '#8c867f');
    g.addColorStop(0.5, '#4e4a4c');
    g.addColorStop(1.0, loCol || '#17151b');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  function applyBasaltFinish(ctx, W, H, seed, bounceCore, bounceMid, rimTint, orbX, orbY, orbR, sideSign) {
    const rng = makeSculptRNG(seed);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';

    // 1. Directional colored rim bounce-light from the adjacent crimson/sapphire glass orb
    const bg = ctx.createRadialGradient(orbX, orbY, orbR * 0.65, orbX, orbY, orbR * 1.62);
    bg.addColorStop(0.0, bounceCore);
    bg.addColorStop(0.38, bounceMid);
    bg.addColorStop(0.76, 'rgba(0,0,0,0)');
    bg.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 2. Crisp narrow inner-edge rim-light skimming the stone closest to the orb bezel
    const rimArc = ctx.createRadialGradient(orbX, orbY, orbR * 0.90, orbX, orbY, orbR * 1.18);
    rimArc.addColorStop(0.0, rimTint);
    rimArc.addColorStop(0.45, bounceMid);
    rimArc.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = rimArc;
    ctx.fillRect(0, 0, W, H);

    // 2b. Deep seated occlusion where carved stone meets the orb bezel: the glass
    // sits pressed into a dark chiselled socket, never floating on top of stone.
    const seatAO = ctx.createRadialGradient(orbX, orbY, orbR * 0.94, orbX, orbY, orbR * 1.13);
    seatAO.addColorStop(0.0, 'rgba(4, 5, 7, 0.88)');
    seatAO.addColorStop(0.42, 'rgba(4, 5, 7, 0.56)');
    seatAO.addColorStop(0.78, 'rgba(4, 5, 7, 0.18)');
    seatAO.addColorStop(1.0, 'rgba(4, 5, 7, 0)');
    ctx.fillStyle = seatAO;
    ctx.fillRect(0, 0, W, H);

    // 3. Soft overhead cathedral moonlight top-down sculptural falloff
    const topLight = ctx.createLinearGradient(0, 0, 0, H);
    topLight.addColorStop(0.0, 'rgba(196, 198, 206, 0.13)');
    topLight.addColorStop(0.36, 'rgba(0, 0, 0, 0)');
    topLight.addColorStop(0.82, 'rgba(4, 5, 7, 0.26)');
    topLight.addColorStop(1.0, 'rgba(4, 5, 7, 0.56)');
    ctx.fillStyle = topLight;
    ctx.fillRect(0, 0, W, H);

    // 4. Subtle stone tonal mottling (natural aged cathedral basalt patina)
    for (let m = 0; m < 58; m++) {
      const mx = rng() * W;
      const my = rng() * H;
      const mr = 10 + rng() * 28;
      const dark = rng() < 0.62;
      paintSoftDab(
        ctx, mx, my, mr, mr * (0.65 + rng() * 0.6), rng() * Math.PI,
        dark ? 'rgba(4, 5, 7, 0.20)' : 'rgba(162, 168, 174, 0.075)',
        null, 'rgba(0,0,0,0)'
      );
    }

    // 5. Fine weathered basalt pitting & pale mineral grain
    for (let i = 0; i < 5200; i++) {
      const px = rng() * W;
      const py = rng() * H;
      const sz = 0.65 + rng() * 2.15;
      const roll = rng();
      if (roll < 0.62) {
        ctx.fillStyle = `rgba(4, 5, 7, ${(0.11 + rng() * 0.30).toFixed(3)})`;
      } else if (roll < 0.88) {
        ctx.fillStyle = `rgba(128, 132, 138, ${(0.04 + rng() * 0.095).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(180, 184, 192, ${(0.05 + rng() * 0.11).toFixed(3)})`;
      }
      ctx.fillRect(px, py, sz, sz * (0.7 + rng() * 0.6));
    }

    // 5b. Deep weather-eroded granite pores: dark cavity paired with a tiny
    // cool chisel-lit lower lip so the surface reads as hand-dressed stone.
    for (let p = 0; p < 170; p++) {
      const px = 6 + rng() * (W - 12);
      const py = 18 + rng() * (H - 30);
      const pr = 1.2 + rng() * 3.0;
      const tilt = rng() * Math.PI;
      paintSoftDab(ctx, px, py, pr, pr * (0.55 + rng() * 0.6), tilt,
        `rgba(4, 5, 7, ${(0.38 + rng() * 0.34).toFixed(3)})`, null, 'rgba(0,0,0,0)');
      if (rng() < 0.72) {
        paintSoftDab(ctx, px + 1.0, py + 1.15, pr * 0.72, pr * 0.48, tilt,
          `rgba(178, 184, 194, ${(0.13 + rng() * 0.16).toFixed(3)})`, null, 'rgba(0,0,0,0)');
      }
    }

    // 5c. Hand-carved chisel tooling: thousands of short parallel chisel bites
    // (dark cut trough + cool pale ridge offset toward the top-left light).
    for (let i = 0; i < 420; i++) {
      const px = rng() * W;
      const py = rng() * H;
      const len = 4 + rng() * 11;
      const ang = (rng() < 0.7 ? -0.58 : 2.36) + (rng() - 0.5) * 0.5;
      const ex = px + Math.cos(ang) * len;
      const ey = py + Math.sin(ang) * len;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = `rgba(4, 5, 7, ${(0.16 + rng() * 0.26).toFixed(3)})`;
      ctx.lineWidth = 0.7 + rng() * 0.9;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px + 0.9, py - 1.0);
      ctx.lineTo(ex + 0.9, ey - 1.0);
      ctx.strokeStyle = `rgba(178, 184, 194, ${(0.07 + rng() * 0.13).toFixed(3)})`;
      ctx.lineWidth = 0.55 + rng() * 0.45;
      ctx.stroke();
    }

    // 6. Natural carved stone weathering fractures (dark crevice + faint lit lip)
    ctx.lineCap = 'round';
    for (let c = 0; c < 34; c++) {
      let cx = 22 + rng() * (W - 44);
      let cy = 44 + rng() * (H - 72);
      const pts = [[cx, cy]];
      const segs = 4 + Math.floor(rng() * 4);
      for (let s = 0; s < segs; s++) {
        cx += (rng() - 0.5) * 14 + sideSign * 0.6;
        cy += rng() * 11 + 2.5;
        pts.push([cx, cy]);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0], pts[s][1]);
      ctx.strokeStyle = 'rgba(4, 5, 7, 0.58)';
      ctx.lineWidth = 0.9 + rng() * 0.65;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pts[0][0] + 0.9, pts[0][1] - 0.6);
      for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0] + 0.9, pts[s][1] - 0.6);
      ctx.strokeStyle = 'rgba(178, 184, 194, 0.17)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    // 7. Crisp top-left cathedral stone directional rim sheen: cool pale granite
    // specular catchlight along top-left ridges, warm-charcoal falloff to bottom-right.
    const diagLight = ctx.createLinearGradient(0, 0, W, H);
    diagLight.addColorStop(0.0, 'rgba(205, 212, 222, 0.21)');
    diagLight.addColorStop(0.30, 'rgba(170, 174, 180, 0.07)');
    diagLight.addColorStop(0.56, 'rgba(0, 0, 0, 0)');
    diagLight.addColorStop(0.80, 'rgba(14, 12, 12, 0.20)');
    diagLight.addColorStop(1.0, 'rgba(4, 5, 7, 0.38)');
    ctx.fillStyle = diagLight;
    ctx.fillRect(0, 0, W, H);

    // 8. Subtle weathered dark cathedral moss & soot patina concentrated in
    // lower pedestal crevices and deep shadow folds.
    const mossGrad = ctx.createLinearGradient(0, H * 0.52, 0, H);
    mossGrad.addColorStop(0.0, 'rgba(26, 36, 24, 0)');
    mossGrad.addColorStop(0.55, 'rgba(26, 36, 24, 0.08)');
    mossGrad.addColorStop(0.82, 'rgba(26, 36, 24, 0.16)');
    mossGrad.addColorStop(1.0, 'rgba(12, 20, 12, 0.16)');
    ctx.fillStyle = mossGrad;
    ctx.fillRect(0, H * 0.52, W, H * 0.48);
    const sootGrad = ctx.createLinearGradient(0, H * 0.60, 0, H);
    sootGrad.addColorStop(0.0, 'rgba(6, 5, 8, 0)');
    sootGrad.addColorStop(0.70, 'rgba(6, 5, 8, 0.12)');
    sootGrad.addColorStop(1.0, 'rgba(6, 5, 8, 0.22)');
    ctx.fillStyle = sootGrad;
    ctx.fillRect(0, H * 0.60, W, H * 0.40);
    for (let m = 0; m < 30; m++) {
      const mx = rng() * W;
      const my = H * 0.66 + rng() * H * 0.34;
      const mr = 8 + rng() * 22;
      const isMoss = rng() < 0.52;
      paintSoftDab(
        ctx, mx, my, mr, mr * (0.5 + rng() * 0.5), rng() * Math.PI,
        isMoss ? 'rgba(26, 36, 24, 0.16)' : 'rgba(6, 5, 8, 0.22)',
        null, 'rgba(0,0,0,0)'
      );
    }
    ctx.restore();
  }

  function paintAngelStatue(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 352
    const H = canvas.height; // 408
    ctx.clearRect(0, 0, W, H);

    // Orb geometry in Angel canvas space: center ~(358, 246), outer radius ~142

    // 1. MULTI-TIERED CURVED FEATHERED WING (deeply sculpted crescent behind shoulder)
    // Dark recessed wing silhouette anchors crevices between plumes
    paintStoneForm(ctx, c => {
      c.moveTo(166, 132);
      c.bezierCurveTo(132, 94, 72, 102, 52, 162);
      c.bezierCurveTo(32, 224, 44, 312, 104, 368);
      c.lineTo(174, 366);
      c.closePath();
    }, 46, 104, 172, 368, [
      [0.0, '#2e2b30'],
      [0.52, '#18161c'],
      [1.0, '#0a090e']
    ], null, { blur: 16, ox: -4, oy: 6 });

    // Tier 3: Long curved primary wing plumes sweeping gracefully downward
    const tier3 = [
      [148, 144,  88, 134,  48, 186, 15,  9, 'mid'],
      [148, 160,  82, 164,  44, 222, 16, 10, 'lo'],
      [148, 178,  80, 196,  46, 258, 17, 10, 'mid'],
      [148, 196,  82, 228,  54, 292, 17, 10, 'lo'],
      [150, 214,  88, 256,  66, 322, 16, 10, 'mid'],
      [152, 232,  98, 282,  82, 344, 16,  9, 'lo'],
      [156, 248, 110, 304, 100, 360, 15,  9, 'mid'],
      [160, 262, 124, 322, 118, 368, 14,  8, 'lo']
    ];
    for (let i = 0; i < tier3.length; i++) paintCurvedPlume(ctx, ...tier3[i]);

    // Tier 2: Overlapping sculpted secondary plumes with soft cylindrical volume
    const tier2 = [
      [156, 134, 104, 118,  66, 162, 15, 9, 'hi'],
      [156, 148, 100, 144,  62, 194, 16, 9, 'mid'],
      [158, 164, 100, 174,  66, 226, 16, 9, 'hi'],
      [158, 180, 104, 204,  76, 256, 15, 9, 'mid'],
      [160, 196, 110, 230,  88, 282, 15, 8, 'hi'],
      [164, 212, 118, 254, 102, 304, 14, 8, 'mid'],
      [168, 228, 128, 274, 118, 320, 13, 8, 'lo']
    ];
    for (let i = 0; i < tier2.length; i++) paintCurvedPlume(ctx, ...tier2[i]);

    // Tier 1: Softly rounded upper covert feathers + sunlit wing shoulder crest
    const tier1 = [
      [166, 126, 122, 102,  86, 128, 13, 8, 'hi'],
      [166, 136, 118, 122,  82, 154, 13, 8, 'hi'],
      [168, 148, 118, 146,  86, 180, 13, 8, 'mid'],
      [170, 160, 122, 168,  94, 204, 12, 8, 'hi'],
      [172, 172, 128, 190, 106, 224, 12, 7, 'mid'],
      [174, 184, 136, 210, 120, 240, 11, 7, 'mid']
    ];
    for (let i = 0; i < tier1.length; i++) paintCurvedPlume(ctx, ...tier1[i]);

    // Soft sculpted stone highlight arching over the upper wing shoulder bend
    paintSoftDab(ctx, 118, 124, 34, 16, -0.42, 'rgba(186, 178, 168, 0.24)', 'rgba(120, 114, 110, 0.08)', 'rgba(0,0,0,0)');

    // 2. DRAPED PLEATED CLASSICAL STONE ROBE & TORSO (hugs left bezel curve smoothly)
    paintStoneForm(ctx, c => {
      c.moveTo(116, 374);
      c.bezierCurveTo(118, 304, 128, 222, 150, 168);
      c.bezierCurveTo(164, 144, 198, 138, 224, 154);
      c.bezierCurveTo(240, 176, 232, 222, 222, 258);
      c.bezierCurveTo(222, 300, 236, 338, 248, 374);
      c.closePath();
    }, 136, 146, 244, 372, [
      [0.0, '#6a6564'],
      [0.26, '#434044'],
      [0.62, '#222026'],
      [1.0, '#0f0d13']
    ], 'rgba(178, 170, 160, 0.20)', { blur: 14, ox: 4, oy: 6 }, (c) => {
      // Soft ambient occlusion beneath the bust & waist
      paintSoftDab(c, 198, 218, 38, 22, -0.18, 'rgba(6, 5, 9, 0.56)', 'rgba(6, 5, 9, 0.20)', 'rgba(0,0,0,0)');
      // Warm bust & collarbone relief
      paintSoftDab(c, 196, 184, 32, 18, 0.14, 'rgba(166, 158, 150, 0.30)', 'rgba(110, 104, 100, 0.10)', 'rgba(0,0,0,0)');
    });

    // Organic S-curved classical stone drapery pleats (tubular ridges + deep shadow valleys)
    const robePleats = [
      [[154, 184, 142, 256, 130, 374, 156, 374, 164, 260, 172, 188], '#746f6d', '#28262c', '#100e14'],
      [[172, 188, 164, 262, 158, 374, 182, 374, 184, 260, 188, 192], '#1c1a20', '#0c0b10', '#07060a'],
      [[188, 188, 184, 264, 182, 374, 208, 374, 206, 258, 206, 186], '#666160', '#2b292f', '#121016'],
      [[206, 194, 208, 264, 212, 374, 238, 374, 228, 262, 222, 196], '#4a4649', '#1e1c22', '#0d0c11']
    ];
    robePleats.forEach(([p, hi, mid, lo]) => {
      paintStoneForm(ctx, c => {
        c.moveTo(p[0], p[1]);
        c.quadraticCurveTo(p[2], p[3], p[4], p[5]);
        c.lineTo(p[6], p[7]);
        c.quadraticCurveTo(p[8], p[9], p[10], p[11]);
        c.closePath();
      }, p[0] - 8, p[1], p[6] + 6, p[5], [[0, hi], [0.46, mid], [1, lo]], null, null, (c) => {
        paintSoftDab(c, (p[0] + p[10]) * 0.5, (p[1] + p[5]) * 0.48, 12, 68, 0.04, 'rgba(182, 174, 164, 0.14)', null, 'rgba(0,0,0,0)');
      });
    });

    // Soft draped classical mantle sash curving diagonally from left shoulder across chest
    paintStoneForm(ctx, c => {
      c.moveTo(152, 162);
      c.bezierCurveTo(176, 172, 204, 194, 228, 218);
      c.bezierCurveTo(226, 232, 222, 240, 218, 246);
      c.bezierCurveTo(196, 220, 170, 202, 144, 194);
      c.closePath();
    }, 152, 162, 224, 244, [
      [0.0, '#7c7672'],
      [0.44, '#4a4649'],
      [0.82, '#222026'],
      [1.0, '#100e14']
    ], 'rgba(188, 180, 168, 0.22)', { blur: 9, ox: 2, oy: 5 });

    // Antique tarnished bronze shoulder fibula brooch
    paintStoneForm(ctx, c => {
      c.ellipse(164, 170, 9, 6, -0.35, 0, Math.PI * 2);
    }, 156, 164, 172, 176, [[0, '#b59254'], [0.48, '#6e5228'], [1, '#261a0e']], 'rgba(240,214,160,0.32)', { blur: 4, oy: 2 });

    // 3. GRACEFUL NECK & BACK CASCADING STONE HAIR
    paintStoneForm(ctx, c => {
      c.moveTo(182, 122);
      c.bezierCurveTo(192, 124, 206, 124, 212, 128);
      c.bezierCurveTo(212, 142, 214, 152, 218, 160);
      c.bezierCurveTo(202, 168, 184, 166, 172, 156);
      c.bezierCurveTo(178, 144, 180, 134, 182, 122);
      c.closePath();
    }, 176, 122, 216, 164, [[0, '#6a6564'], [0.55, '#3a373c'], [1, '#161419']], null, null, (c) => {
      // Soft jaw shadow cast onto neck
      paintSoftDab(c, 202, 132, 18, 10, 0.15, 'rgba(6, 5, 9, 0.72)', 'rgba(6, 5, 9, 0.28)', 'rgba(0,0,0,0)');
    });

    // Flowing sculpted back hair waves cascading down shoulder
    paintStoneForm(ctx, c => {
      c.moveTo(176, 86);
      c.bezierCurveTo(150, 108, 140, 148, 144, 188);
      c.bezierCurveTo(148, 202, 156, 208, 162, 202);
      c.bezierCurveTo(170, 188, 176, 170, 182, 152);
      c.bezierCurveTo(178, 128, 182, 104, 194, 88);
      c.closePath();
    }, 144, 88, 186, 204, [[0, '#646060'], [0.46, '#363338'], [1, '#121016']], null, { blur: 8, ox: -2, oy: 4 });

    // 4. CLASSICAL SCULPTED SERENE HEAD (3/4 downcast Renaissance profile)
    paintStoneForm(ctx, c => {
      c.moveTo(182, 104);
      c.bezierCurveTo(182, 78, 200, 68, 218, 74);
      c.bezierCurveTo(228, 78, 232, 87, 231, 96);   // smooth serene forehead & brow
      c.bezierCurveTo(234, 101, 238, 107, 238, 110); // refined classical nose bridge & tip
      c.bezierCurveTo(237, 113, 233, 113, 232, 115); // delicate philtrum
      c.bezierCurveTo(235, 118, 235, 120, 232, 122); // soft sculpted upper lip
      c.bezierCurveTo(234, 124, 232, 126, 230, 127); // lower lip
      c.bezierCurveTo(230, 132, 226, 136, 220, 137); // graceful rounded chin
      c.bezierCurveTo(210, 139, 196, 136, 188, 127); // smooth jaw curve
      c.bezierCurveTo(182, 120, 182, 112, 182, 104);
      c.closePath();
    }, 186, 70, 236, 138, [
      [0.0, '#8a847e'],
      [0.32, '#64605e'],
      [0.68, '#38353a'],
      [1.0, '#18161c']
    ], 'rgba(196, 188, 178, 0.26)', { blur: 10, ox: 2, oy: 4 }, (c) => {
      // Soft sculpted chiaroscuro facial planes (temple, cheekbone, brow, downcast lid)
      paintSoftDab(c, 221, 99, 11, 8, -0.15, 'rgba(10, 9, 14, 0.72)', 'rgba(16, 14, 20, 0.32)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 212, 110, 12, 9, -0.25, 'rgba(194, 186, 176, 0.34)', 'rgba(150, 144, 138, 0.12)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 222, 86, 11, 7, 0.25, 'rgba(198, 190, 180, 0.30)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 233, 107, 5, 7, -0.2, 'rgba(205, 196, 184, 0.28)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 225, 131, 8, 6, 0.1, 'rgba(182, 174, 164, 0.22)', null, 'rgba(0,0,0,0)');
      // Soft shadow beneath cheekbone & nose wing
      paintSoftDab(c, 218, 121, 10, 6, -0.2, 'rgba(10, 9, 14, 0.34)', null, 'rgba(0,0,0,0)');
      // Delicate downcast sculpted eyelid & serene mouth parting
      c.strokeStyle = 'rgba(10, 9, 14, 0.74)';
      c.lineWidth = 1.45;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(214, 99.5);
      c.quadraticCurveTo(220.5, 103.5, 227, 100.5);
      c.stroke();
      c.strokeStyle = 'rgba(190, 182, 172, 0.35)';
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(215, 97.2);
      c.quadraticCurveTo(221, 95.8, 227.5, 97.6);
      c.stroke();
      c.strokeStyle = 'rgba(12, 10, 15, 0.68)';
      c.lineWidth = 1.15;
      c.beginPath();
      c.moveTo(226, 121.5);
      c.quadraticCurveTo(230, 123, 233.5, 121.5);
      c.stroke();
    });

    // Flowing Sculpted Wavy Stone Hair Crown & Cascading Shoulder Locks
    paintStoneForm(ctx, c => {
      c.moveTo(174, 106);
      c.bezierCurveTo(172, 74, 196, 60, 224, 68);
      c.bezierCurveTo(234, 72, 234, 83, 226, 86);
      c.bezierCurveTo(212, 78, 200, 84, 195, 104);
      c.bezierCurveTo(192, 122, 194, 146, 180, 176);
      c.bezierCurveTo(172, 192, 162, 196, 156, 188);
      c.bezierCurveTo(160, 162, 164, 130, 174, 106);
      c.closePath();
    }, 160, 64, 228, 188, [
      [0.0, '#847e79'],
      [0.36, '#524e50'],
      [0.74, '#29272d'],
      [1.0, '#131117']
    ], 'rgba(196, 188, 178, 0.24)', { blur: 8, ox: 1, oy: 4 }, (c) => {
      // Softly carved wavy hair lock crests & dark shadow troughs
      const waves = [
        [208, 72, 188, 92, 184, 128, 172, 172],
        [196, 74, 178, 98, 174, 134, 162, 180],
        [184, 84, 168, 110, 164, 146, 156, 184]
      ];
      waves.forEach(([x0, y0, cx1, cy1, cx2, cy2, x1, y1]) => {
        c.strokeStyle = 'rgba(7, 6, 10, 0.64)';
        c.lineWidth = 2.6;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(x0, y0);
        c.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
        c.stroke();

        c.strokeStyle = 'rgba(196, 188, 178, 0.28)';
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(x0 + 2.2, y0 - 0.8);
        c.bezierCurveTo(cx1 + 2.2, cy1 - 0.8, cx2 + 2.2, cy2 - 0.8, x1 + 2.0, y1 - 0.8);
        c.stroke();
      });
    });

    // 5. GRACEFUL UPPER ARM & SCULPTED HAND RESTING ATOP CRIMSON ORB RIM
    paintStoneForm(ctx, c => {
      c.moveTo(194, 156);
      c.bezierCurveTo(222, 142, 256, 124, 288, 114);
      c.bezierCurveTo(304, 109, 318, 108, 330, 111);
      c.bezierCurveTo(328, 119, 318, 123, 302, 126);
      c.bezierCurveTo(272, 132, 240, 152, 214, 176);
      c.bezierCurveTo(202, 176, 194, 168, 194, 156);
      c.closePath();
    }, 196, 108, 326, 174, [
      [0.0, '#807a75'],
      [0.34, '#545052'],
      [0.72, '#2a282e'],
      [1.0, '#131117']
    ], 'rgba(202, 194, 182, 0.26)', { blur: 10, ox: 2, oy: 5 }, (c) => {
      paintSoftDab(c, 254, 132, 36, 9, -0.34, 'rgba(204, 196, 186, 0.26)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 266, 148, 38, 10, -0.32, 'rgba(7, 6, 10, 0.52)', null, 'rgba(0,0,0,0)');
    });

    // Antique tarnished bronze upper-arm spiral band
    paintStoneForm(ctx, c => {
      c.moveTo(214, 144);
      c.quadraticCurveTo(220, 140, 226, 140);
      c.lineTo(238, 160);
      c.quadraticCurveTo(232, 165, 226, 166);
      c.closePath();
    }, 214, 140, 238, 166, [[0, '#c29e5e'], [0.44, '#735629'], [1, '#261a0e']], 'rgba(246, 222, 172, 0.30)');

    // Sculpted delicate fingers curving naturally along top curve of crimson orb bezel
    paintSculptedFinger(ctx, 304, 111, 324, 108, 342, 113, 5.2, '#928b84', '#1b181f');
    paintSculptedFinger(ctx, 306, 115, 325, 114, 340, 120, 4.6, '#8a847d', '#18161c');
    paintSculptedFinger(ctx, 302, 119, 319, 120, 333, 127, 4.1, '#7e7872', '#16141a');
    paintSculptedFinger(ctx, 294, 123, 308, 126, 320, 133, 3.6, '#706b67', '#131117');

    // 6. GRACEFUL LOWER ARM & HAND CRADLING BOTTOM-LEFT CRIMSON ORB BEZEL
    // Smooth outer shoulder & upper arm curving naturally down to elbow, then forearm around orb rim
    paintStoneForm(ctx, c => {
      c.moveTo(154, 176);
      c.bezierCurveTo(138, 206, 138, 248, 152, 276);
      c.bezierCurveTo(176, 308, 222, 338, 276, 358);
      c.bezierCurveTo(290, 363, 298, 368, 296, 374);
      c.bezierCurveTo(282, 377, 256, 368, 228, 354);
      c.bezierCurveTo(186, 332, 148, 302, 132, 274);
      c.bezierCurveTo(122, 242, 126, 200, 140, 172);
      c.closePath();
    }, 130, 176, 294, 374, [
      [0.0, '#78726e'],
      [0.34, '#4c494c'],
      [0.72, '#252329'],
      [1.0, '#111015']
    ], 'rgba(188, 180, 170, 0.22)', { blur: 10, ox: 2, oy: 5 }, (c) => {
      // Soft cylindrical highlight along outer shoulder, elbow & curved forearm
      paintSoftDab(c, 142, 214, 12, 32, -0.08, 'rgba(194, 186, 176, 0.28)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 208, 324, 42, 10, 0.48, 'rgba(182, 174, 164, 0.24)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 182, 330, 38, 12, 0.52, 'rgba(6, 5, 9, 0.56)', null, 'rgba(0,0,0,0)');
    });

    // Tarnished bronze lower wrist cuff
    paintStoneForm(ctx, c => {
      c.moveTo(234, 330);
      c.lineTo(246, 336);
      c.lineTo(238, 354);
      c.lineTo(226, 348);
      c.closePath();
    }, 226, 330, 246, 354, [[0, '#b59254'], [0.48, '#664b23'], [1, '#22160c']], 'rgba(240, 214, 160, 0.26)');

    // Sculpted lower fingertips cradling bottom-left curve of crimson orb bezel
    paintSculptedFinger(ctx, 274, 356, 294, 360, 312, 367, 4.8, '#88827c', '#18161c');
    paintSculptedFinger(ctx, 268, 362, 288, 367, 304, 374, 4.3, '#7a7570', '#141218');
    paintSculptedFinger(ctx, 260, 367, 278, 373, 294, 379, 3.8, '#6c6763', '#111015');

    // 7. CARVED GOTHIC BASALT PEDESTAL PLINTH
    paintStoneForm(ctx, c => {
      c.moveTo(76, 368); c.lineTo(298, 368); c.lineTo(314, 386); c.lineTo(62, 386); c.closePath();
    }, 76, 368, 76, 386, [[0, '#5a5554'], [0.42, '#302d32'], [1, '#121016']], 'rgba(170,162,154,0.20)', { blur: 10, oy: 4 });
    paintStoneForm(ctx, c => {
      c.moveTo(54, 386); c.lineTo(322, 386); c.lineTo(328, 404); c.lineTo(46, 404); c.closePath();
    }, 54, 386, 54, 404, [[0, '#343035'], [0.55, '#1a181d'], [1, '#09080c']], 'rgba(120,114,108,0.14)');

    // 7b. Museum-grade bas-relief refinement: clavicle/sternum/neck anatomy,
    // wing-tier ambient occlusion, organic arms/fingers and drapery ridges.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.lineCap = 'round';
    // Collarbone / clavicle highlights and sternum valley (top-left light, deep shadow)
    ctx.strokeStyle = 'rgba(196, 188, 178, 0.34)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(178, 150); ctx.quadraticCurveTo(194, 143, 210, 148);
    ctx.moveTo(210, 148); ctx.quadraticCurveTo(222, 152, 230, 162);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(166, 158, 150, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(207, 156); ctx.quadraticCurveTo(208, 176, 205, 196); ctx.stroke();
    ctx.strokeStyle = 'rgba(6, 5, 9, 0.58)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(202, 158); ctx.quadraticCurveTo(200, 178, 199, 198); ctx.stroke();
    // Sternocleidomastoid neck shading: lit ridge + shadow trough pair
    ctx.strokeStyle = 'rgba(188, 180, 170, 0.26)';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(190, 124); ctx.quadraticCurveTo(186, 138, 188, 152); ctx.stroke();
    ctx.strokeStyle = 'rgba(6, 5, 9, 0.55)';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(214, 126); ctx.quadraticCurveTo(218, 140, 216, 154); ctx.stroke();
    paintSoftDab(ctx, 196, 166, 26, 13, 0.08, 'rgba(178, 170, 162, 0.22)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 205, 188, 9, 24, 0.0, 'rgba(6, 5, 9, 0.42)', null, 'rgba(0,0,0,0)');
    // Deep chiseled AO between the three feathered wing tiers + top-left bevel highlights
    const tierSeams = [
      [166, 136, 118, 126, 84, 162],
      [170, 168, 122, 176, 96, 212],
      [172, 196, 128, 214, 112, 252]
    ];
    tierSeams.forEach((s) => {
      ctx.strokeStyle = 'rgba(4, 3, 7, 0.62)';
      ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.quadraticCurveTo(s[2], s[3], s[4], s[5]); ctx.stroke();
      ctx.strokeStyle = 'rgba(205, 198, 188, 0.30)';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(s[0] - 1, s[1] - 3); ctx.quadraticCurveTo(s[2] - 1, s[3] - 3, s[4] - 1, s[5] - 3); ctx.stroke();
    });
    paintSoftDab(ctx, 128, 118, 36, 12, -0.38, 'rgba(210, 202, 192, 0.28)', null, 'rgba(0,0,0,0)');
    // Softer organic shoulder/elbow/forearm/wrist volumes + tapered finger accents on orb bezel
    paintSoftDab(ctx, 202, 160, 24, 12, -0.32, 'rgba(182, 174, 164, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 150, 210, 13, 30, -0.10, 'rgba(190, 182, 172, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 160, 278, 17, 12, 0.30, 'rgba(6, 5, 9, 0.44)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 228, 338, 22, 10, 0.48, 'rgba(186, 178, 168, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 292, 120, 26, 9, -0.36, 'rgba(196, 188, 178, 0.22)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 272, 366, 24, 9, 0.24, 'rgba(186, 178, 168, 0.18)', null, 'rgba(0,0,0,0)');
    // Richer drapery: crisp highlight ridges offset above deep recessed shadow valleys
    const drapeRidges = [
      [158, 200, 148, 280, 140, 360],
      [184, 206, 178, 284, 176, 362],
      [206, 210, 206, 282, 212, 358]
    ];
    drapeRidges.forEach((r) => {
      ctx.strokeStyle = 'rgba(5, 4, 8, 0.52)';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(r[0], r[1]); ctx.quadraticCurveTo(r[2], r[3], r[4], r[5]); ctx.stroke();
      ctx.strokeStyle = 'rgba(188, 180, 170, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(r[0] - 2, r[1] - 2); ctx.quadraticCurveTo(r[2] - 2, r[3] - 2, r[4] - 2, r[5] - 2); ctx.stroke();
    });
    ctx.restore();

    // 8. WEATHERED BASALT PATINA & WARM CRIMSON RIM BOUNCE-LIGHT
    applyBasaltFinish(
      ctx, W, H, 1337,
      'rgba(236, 56, 32, 0.42)',
      'rgba(172, 22, 16, 0.18)',
      'rgba(255, 96, 62, 0.38)',
      358, 246, 142, 1
    );

    // 9. FINAL CARVED GRANITE RELIEF PASS — deep-cavity occlusion, crisp pale-basalt
    // chisel edges and crimson glass-orb bounce on cheek, inner hand & wing edge.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 9a. Deep chiselled cavity ambient occlusion (brow, eye sockets, mouth, neck, drapery folds, wing bays)
    paintSoftDab(ctx, 224, 101, 15, 7.5, -0.16, 'rgba(4, 5, 7, 0.88)', 'rgba(6, 6, 10, 0.50)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 226, 99.5, 9.5, 4.2, -0.12, 'rgba(3, 3, 5, 0.92)', 'rgba(5, 5, 8, 0.55)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 232, 113.5, 6, 4, -0.2, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 227.5, 122.2, 6.5, 2.8, -0.16, 'rgba(4, 5, 7, 0.86)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 205, 135, 19, 7, 0.12, 'rgba(4, 5, 7, 0.86)', 'rgba(6, 5, 9, 0.34)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 194, 142, 14, 8, 0.08, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 167, 176, 11, 26, 0.04, 'rgba(4, 5, 7, 0.82)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 197, 216, 25, 13, -0.1, 'rgba(4, 5, 7, 0.82)', 'rgba(6, 5, 9, 0.30)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 158, 284, 8, 62, 0.06, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 178, 286, 8, 60, -0.02, 'rgba(4, 5, 7, 0.86)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 200, 288, 8, 58, 0.03, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 222, 286, 9, 52, 0.1, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 96, 288, 15, 38, 0.22, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 128, 208, 32, 12, 0.32, 'rgba(4, 5, 7, 0.78)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 174, 334, 20, 11, 0.48, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 164, 262, 8, 40, 0.04, 'rgba(4, 5, 7, 0.72)', null, 'rgba(0,0,0,0)');

    // 9b. Crisp pale-cool basalt chisel highlights (brow, nose bridge, cheekbone, shoulder,
    // wing shoulder, forearm, knuckles, drapery crests and pedestal lip)
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.42)';
    ctx.lineWidth = 1.45;
    // Crown & brow crest
    ctx.beginPath();
    ctx.moveTo(197, 69); ctx.quadraticCurveTo(214, 65, 227, 73);
    ctx.moveTo(214, 82); ctx.quadraticCurveTo(223, 80, 230, 88);
    ctx.stroke();
    // Nose bridge & tip
    ctx.strokeStyle = 'rgba(192, 198, 208, 0.44)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(231.5, 92); ctx.quadraticCurveTo(236, 100, 237.6, 107.6);
    ctx.stroke();
    // Cheekbone & chin ridge
    ctx.beginPath();
    ctx.moveTo(210, 108); ctx.quadraticCurveTo(218, 112, 225, 112);
    ctx.moveTo(221, 133.4); ctx.quadraticCurveTo(226, 133, 230, 130);
    ctx.stroke();
    // Clavicle & shoulder cap
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(178, 149); ctx.quadraticCurveTo(195, 142, 212, 148);
    ctx.moveTo(201, 153); ctx.quadraticCurveTo(240, 128, 288, 113.4);
    ctx.stroke();
    // Upper wing shoulder & coverts crest
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    ctx.moveTo(162, 129); ctx.quadraticCurveTo(126, 106, 88, 129);
    ctx.moveTo(160, 142); ctx.quadraticCurveTo(128, 128, 96, 150);
    ctx.stroke();
    // Arm & forearm outer ridge
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(146, 190); ctx.quadraticCurveTo(137, 238, 160, 282);
    ctx.moveTo(212, 322); ctx.quadraticCurveTo(252, 344, 290, 360);
    ctx.stroke();
    // Fingers & lower claws catching light along the orb bezel
    ctx.strokeStyle = 'rgba(190, 196, 206, 0.46)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(306, 110); ctx.quadraticCurveTo(324, 107, 342, 112);
    ctx.moveTo(304, 116); ctx.quadraticCurveTo(322, 114, 338, 120);
    ctx.moveTo(274, 355); ctx.quadraticCurveTo(294, 359, 312, 366);
    ctx.moveTo(264, 362); ctx.quadraticCurveTo(284, 367, 300, 374);
    ctx.stroke();
    // Drapery pleat crests
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(153, 198); ctx.quadraticCurveTo(141, 260, 130, 358);
    ctx.moveTo(176, 198); ctx.quadraticCurveTo(173, 270, 174, 358);
    ctx.moveTo(200, 202); ctx.quadraticCurveTo(206, 276, 206, 356);
    ctx.stroke();
    // Plinth chiselled top lip
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.32)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(80, 369); ctx.lineTo(292, 369);
    ctx.moveTo(58, 387); ctx.lineTo(316, 387);
    ctx.stroke();

    // 9c. Subtle crimson glass-orb bounce-light licking inner hand, cheek, torso flank & inner wing edge
    paintSoftDab(ctx, 296, 127, 36, 11, -0.32, 'rgba(236, 70, 44, 0.26)', 'rgba(200, 40, 26, 0.10)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 332, 118, 17, 8, 0.20, 'rgba(246, 86, 56, 0.30)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 230, 117, 11, 13, -0.10, 'rgba(232, 58, 36, 0.24)', 'rgba(180, 34, 22, 0.08)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 220, 226, 15, 46, -0.06, 'rgba(224, 48, 30, 0.22)', 'rgba(170, 30, 20, 0.08)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 130, 250, 22, 48, 0.10, 'rgba(214, 44, 28, 0.15)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 288, 360, 24, 10, 0.22, 'rgba(240, 74, 46, 0.28)', 'rgba(196, 40, 26, 0.10)', 'rgba(0,0,0,0)');
    const angelRimBounce = ctx.createRadialGradient(358, 246, 148, 358, 246, 214);
    angelRimBounce.addColorStop(0.0, 'rgba(255, 96, 62, 0.34)');
    angelRimBounce.addColorStop(0.45, 'rgba(224, 50, 30, 0.14)');
    angelRimBounce.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = angelRimBounce;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
  }

  function paintDemonStatue(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 352
    const H = canvas.height; // 408
    ctx.clearRect(0, 0, W, H);

    // Orb geometry in Demon canvas space: center ~(-6, 246), outer radius ~142

    // 1. SCALLOPED RIBBED GARGOYLE BAT WING (curved claw spur & taut stone membrane bays)
    paintStoneForm(ctx, c => {
      c.moveTo(188, 164);
      c.bezierCurveTo(216, 120, 256, 94, 294, 104); // muscular arched wing arm
      c.bezierCurveTo(314, 114, 330, 134, 336, 158); // outer upper wing tip
      c.bezierCurveTo(318, 174, 312, 202, 318, 228); // scallop 1
      c.bezierCurveTo(298, 232, 286, 256, 290, 288); // scallop 2
      c.bezierCurveTo(274, 296, 266, 326, 262, 356); // scallop 3
      c.bezierCurveTo(240, 336, 214, 328, 190, 340); // inner lower margin
      c.bezierCurveTo(184, 286, 182, 222, 188, 164);
      c.closePath();
    }, 186, 102, 334, 354, [
      [0.0, '#4f4c50'],
      [0.34, '#2d2b31'],
      [0.72, '#17151b'],
      [1.0, '#0a090e']
    ], 'rgba(155, 148, 142, 0.16)', { blur: 16, ox: -4, oy: 6 }, (c) => {
      // Sculpted concave leather-stone membrane folds between wing phalanges
      paintSoftDab(c, 268, 152, 42, 24, -0.35, 'rgba(110, 104, 102, 0.22)', 'rgba(32, 30, 36, 0.12)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 258, 212, 44, 26, -0.15, 'rgba(94, 90, 90, 0.18)', 'rgba(24, 22, 28, 0.10)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 238, 276, 36, 26, 0.20, 'rgba(84, 80, 82, 0.16)', null, 'rgba(0,0,0,0)');
      // Deep shadow crevices along wing rib undersides
      paintSoftDab(c, 244, 174, 52, 12, 0.32, 'rgba(5, 4, 8, 0.56)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 238, 238, 48, 12, 0.45, 'rgba(5, 4, 8, 0.56)', null, 'rgba(0,0,0,0)');
    });

    // Curved thumb-claw spur jutting from upper bat-wing joint apex
    paintStoneForm(ctx, c => {
      c.moveTo(278, 104);
      c.bezierCurveTo(286, 86, 298, 76, 308, 74);
      c.bezierCurveTo(300, 86, 296, 98, 294, 108);
      c.closePath();
    }, 278, 74, 306, 108, [[0, '#8c857e'], [0.55, '#464246'], [1, '#16141a']], 'rgba(202, 194, 184, 0.24)');

    // Sculpted cylindrical bony bat-wing phalanges & curved leading arm
    const wingBones = [
      [188, 164, 236, 108, 292, 104, 8.2, '#7d7773', '#232127'],
      [288, 104, 314, 122, 334, 158, 6.2, '#726c68', '#1d1b21'],
      [268, 114, 296, 166, 316, 226, 5.2, '#625d5d', '#19171d'],
      [238, 134, 268, 206, 288, 286, 4.6, '#524e50', '#16141a'],
      [210, 158, 238, 248, 260, 352, 4.0, '#444145', '#131117']
    ];
    wingBones.forEach(([x0, y0, cx, cy, x1, y1, w, hi, lo]) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(4, 3, 7, 0.84)';
      ctx.lineWidth = w + 3.4;
      ctx.beginPath(); ctx.moveTo(x0, y0 + 2.8); ctx.quadraticCurveTo(cx, cy + 2.8, x1, y1 + 2.8); ctx.stroke();
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0.0, hi);
      g.addColorStop(0.65, '#3b383d');
      g.addColorStop(1.0, lo);
      ctx.strokeStyle = g;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(196, 188, 178, 0.24)';
      ctx.lineWidth = Math.max(1.1, w * 0.24);
      ctx.beginPath(); ctx.moveTo(x0, y0 - w * 0.2); ctx.quadraticCurveTo(cx, cy - w * 0.2, x1, y1 - w * 0.16); ctx.stroke();
      ctx.restore();
    });

    // 2. FAR SWEPT-BACK SEGMENTED HORN (rising behind skull crown for 3D depth)
    paintStoneForm(ctx, c => {
      c.moveTo(154, 88);
      c.bezierCurveTo(160, 48, 184, 20, 216, 14);
      c.bezierCurveTo(196, 36, 184, 62, 176, 94);
      c.closePath();
    }, 154, 14, 214, 94, [[0, '#6a6564'], [0.55, '#322f35'], [1, '#121016']], 'rgba(176, 168, 158, 0.16)');

    // 3. ANATOMICAL MUSCULAR DARK-BASALT GARGOYLE TORSO (shoulders, pectorals, gaunt ribcage)
    paintStoneForm(ctx, c => {
      c.moveTo(116, 374);
      c.bezierCurveTo(114, 304, 120, 224, 134, 168);
      c.bezierCurveTo(148, 138, 186, 134, 214, 156);
      c.bezierCurveTo(232, 182, 232, 242, 230, 374);
      c.closePath();
    }, 218, 142, 114, 372, [
      [0.0, '#6a6564'],
      [0.28, '#413e43'],
      [0.66, '#211f25'],
      [1.0, '#0d0c11']
    ], 'rgba(168, 160, 152, 0.20)', { blur: 15, ox: -4, oy: 6 }, (c) => {
      // Hunched trapezius & clavicle highlight
      paintSoftDab(c, 182, 154, 36, 16, 0.18, 'rgba(174, 166, 158, 0.26)', null, 'rgba(0,0,0,0)');
      // Sculpted left & right pectoral volumes + deep sternal sulcus
      paintSoftDab(c, 142, 194, 24, 16, -0.14, 'rgba(164, 156, 148, 0.28)', 'rgba(92, 86, 86, 0.10)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 182, 198, 24, 17, 0.14, 'rgba(154, 148, 142, 0.24)', 'rgba(84, 78, 80, 0.10)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 162, 214, 34, 11, 0.0, 'rgba(5, 4, 8, 0.68)', 'rgba(5, 4, 8, 0.26)', 'rgba(0,0,0,0)');
      // Gaunt sculpted sternum & intercostal ribcage shadows + lit rib arcs
      paintSoftDab(c, 162, 274, 9, 54, 0.0, 'rgba(5, 4, 8, 0.64)', null, 'rgba(0,0,0,0)');
      [234, 254, 274, 294].forEach((ry, idx) => {
        const rw = 26 - idx * 2.5;
        paintSoftDab(c, 162 - rw * 0.62, ry + 5, rw * 0.56, 5.5, 0.22, 'rgba(5, 4, 8, 0.62)', null, 'rgba(0,0,0,0)');
        paintSoftDab(c, 162 + rw * 0.62, ry + 5, rw * 0.56, 5.5, -0.22, 'rgba(5, 4, 8, 0.58)', null, 'rgba(0,0,0,0)');
        paintSoftDab(c, 162 - rw * 0.58, ry - 1, rw * 0.50, 4.2, 0.22, 'rgba(162, 154, 148, 0.20)', null, 'rgba(0,0,0,0)');
        paintSoftDab(c, 162 + rw * 0.58, ry - 1, rw * 0.50, 4.2, -0.22, 'rgba(150, 144, 138, 0.18)', null, 'rgba(0,0,0,0)');
      });
      // Sculpted draped stone waist loincloth folds meeting pedestal
      paintSoftDab(c, 166, 336, 48, 22, 0.0, 'rgba(6, 5, 10, 0.66)', null, 'rgba(0,0,0,0)');
    });

    // 4. POINTED SWEPT-BACK GARGOYLE BAT EAR
    paintStoneForm(ctx, c => {
      c.moveTo(176, 112);
      c.bezierCurveTo(194, 96, 212, 84, 224, 82);
      c.bezierCurveTo(214, 100, 204, 118, 192, 128);
      c.closePath();
    }, 178, 82, 222, 128, [[0, '#6c6765'], [0.55, '#343136'], [1, '#141218']], 'rgba(176, 168, 158, 0.20)', null, (c) => {
      paintSoftDab(c, 196, 108, 12, 5, -0.58, 'rgba(5, 4, 8, 0.72)', null, 'rgba(0,0,0,0)');
    });

    // 5. BROODING SCULPTED GARGOYLE HEAD (anatomical furrowed brow & recessed dark eye sockets, ZERO cartoon eyes!)
    paintStoneForm(ctx, c => {
      c.moveTo(132, 82);
      c.bezierCurveTo(150, 70, 178, 76, 186, 98);
      c.bezierCurveTo(190, 114, 184, 134, 170, 148);
      c.bezierCurveTo(162, 156, 154, 162, 148, 163); // chiseled pointed chin / stone beard
      c.bezierCurveTo(142, 158, 138, 152, 132, 148);
      c.bezierCurveTo(122, 146, 118, 140, 118, 134); // clenched grimacing jaw
      c.bezierCurveTo(116, 129, 121, 126, 121, 123); // upper lip
      c.bezierCurveTo(114, 120, 112, 116, 114, 112); // hooked aquiline gargoyle nose
      c.bezierCurveTo(118, 108, 120, 102, 119, 98);  // projecting furrowed brow
      c.bezierCurveTo(120, 90, 126, 85, 132, 82);
      c.closePath();
    }, 114, 74, 186, 162, [
      [0.0, '#7c7672'],
      [0.34, '#4e4a4e'],
      [0.72, '#27252b'],
      [1.0, '#110f15']
    ], 'rgba(182, 174, 166, 0.24)', { blur: 10, ox: -2, oy: 4 }, (c) => {
      // Deeply recessed hollow orbital eye sockets tucked strictly under the heavy brow overhang
      // ZERO bright white dot/fleck: carved dark-granite cavities only, no catchlight.
      paintSoftDab(c, 136, 107, 16, 9, 0.18, 'rgba(3, 2, 6, 0.97)', 'rgba(6, 5, 10, 0.82)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 122, 106, 9, 7, -0.15, 'rgba(3, 2, 6, 0.96)', 'rgba(6, 5, 10, 0.74)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 135, 107, 13, 7, 0.18, 'rgba(2, 2, 4, 0.92)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 122, 106, 7, 5.5, -0.15, 'rgba(2, 2, 4, 0.90)', null, 'rgba(0,0,0,0)');

      // Heavy sculpted furrowed supraorbital brow ridge catching cool moonlight
      paintSoftDab(c, 140, 97, 20, 6, -0.18, 'rgba(196, 188, 180, 0.38)', 'rgba(130, 124, 120, 0.14)', 'rgba(0,0,0,0)');
      paintSoftDab(c, 124, 96, 9, 5, 0.22, 'rgba(186, 178, 170, 0.34)', null, 'rgba(0,0,0,0)');

      // Deep vertical glabella frown furrow between brows
      c.strokeStyle = 'rgba(5, 4, 8, 0.78)';
      c.lineWidth = 2.0;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(129, 91); c.quadraticCurveTo(128, 97, 128, 102);
      c.moveTo(134, 92); c.quadraticCurveTo(134, 98, 132, 103);
      c.stroke();

      // Prominent gaunt cheekbone arch & hollowed cheek recess
      paintSoftDab(c, 148, 118, 14, 7, -0.32, 'rgba(176, 168, 160, 0.28)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 144, 129, 13, 8, -0.28, 'rgba(6, 5, 9, 0.64)', null, 'rgba(0,0,0,0)');

      // Fierce clenched grimace mouth crevice & subtle carved stone canine fangs
      c.strokeStyle = 'rgba(5, 4, 8, 0.90)';
      c.lineWidth = 2.1;
      c.beginPath();
      c.moveTo(118, 132);
      c.quadraticCurveTo(131, 135, 146, 130);
      c.stroke();
      c.fillStyle = '#4d484b';
      c.beginPath(); c.moveTo(122, 132.5); c.lineTo(124.2, 138.2); c.lineTo(126.5, 133); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(134, 132.2); c.lineTo(136.2, 137.4); c.lineTo(138.6, 131.8); c.closePath(); c.fill();

      // Chiseled stone goatee/chin ridges
      c.strokeStyle = 'rgba(7, 6, 11, 0.64)';
      c.lineWidth = 1.35;
      c.beginPath();
      c.moveTo(143, 144); c.quadraticCurveTo(146, 152, 148, 160);
      c.moveTo(152, 142); c.quadraticCurveTo(152, 150, 151, 158);
      c.stroke();
    });

    // 6. NEAR SEGMENTED SWEPT-BACK CURVED HORN (deep anatomical rings & sculptural taper)
    paintStoneForm(ctx, c => {
      c.moveTo(158, 92);
      c.bezierCurveTo(176, 52, 214, 24, 260, 24);
      c.bezierCurveTo(234, 44, 218, 68, 200, 96);
      c.bezierCurveTo(186, 108, 170, 106, 158, 92);
      c.closePath();
    }, 160, 24, 254, 104, [
      [0.0, '#88817b'],
      [0.36, '#565154'],
      [0.74, '#29272d'],
      [1.0, '#121016']
    ], 'rgba(196, 188, 178, 0.26)', { blur: 9, ox: -2, oy: 4 }, (c) => {
      // Sculpted segmented horn rings (dark groove + lit ridge pair)
      const rings = [
        [168, 80, 194, 88],
        [178, 65, 206, 74],
        [191, 51, 218, 60],
        [206, 39, 232, 46],
        [222, 30, 245, 36]
      ];
      c.lineCap = 'round';
      rings.forEach(([x1, y1, x2, y2]) => {
        c.strokeStyle = 'rgba(6, 5, 9, 0.78)';
        c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(x1, y1); c.quadraticCurveTo((x1 + x2) * 0.5 - 3, (y1 + y2) * 0.5 - 4, x2, y2); c.stroke();
        c.strokeStyle = 'rgba(196, 188, 178, 0.28)';
        c.lineWidth = 1.3;
        c.beginPath(); c.moveTo(x1 + 1.5, y1 - 2.2); c.quadraticCurveTo((x1 + x2) * 0.5 - 2, (y1 + y2) * 0.5 - 6.2, x2 + 1.2, y2 - 2.2); c.stroke();
      });
    });

    // 7. UPPER CLAWED MUSCULAR ARM GRIPPING TOP-RIGHT SAPPHIRE ORB RIM
    paintStoneForm(ctx, c => {
      c.moveTo(156, 156);
      c.bezierCurveTo(126, 140, 92, 122, 60, 114);
      c.bezierCurveTo(44, 110, 30, 110, 22, 114);
      c.bezierCurveTo(24, 122, 36, 126, 50, 128);
      c.bezierCurveTo(80, 134, 110, 154, 136, 178);
      c.bezierCurveTo(148, 178, 156, 168, 156, 156);
      c.closePath();
    }, 24, 110, 156, 176, [
      [0.0, '#78726e'],
      [0.36, '#4d4a4e'],
      [0.74, '#252329'],
      [1.0, '#110f15']
    ], 'rgba(186, 178, 170, 0.24)', { blur: 10, ox: -2, oy: 5 }, (c) => {
      paintSoftDab(c, 98, 132, 34, 9, 0.34, 'rgba(192, 184, 176, 0.24)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 88, 148, 36, 10, 0.34, 'rgba(5, 4, 8, 0.56)', null, 'rgba(0,0,0,0)');
    });

    // Antique Tarnished Bronze Bicep Armlet (signature D2R Demon detail!)
    paintStoneForm(ctx, c => {
      c.moveTo(136, 146);
      c.quadraticCurveTo(130, 142, 124, 141);
      c.lineTo(112, 162);
      c.quadraticCurveTo(118, 166, 124, 168);
      c.closePath();
    }, 112, 141, 136, 168, [[0, '#c09c5a'], [0.46, '#6e5126'], [1, '#24180c']], 'rgba(242, 218, 168, 0.28)');

    // Gnarled Sculpted Stone Talons Hooking Top-Right Sapphire Rim
    paintSculptedFinger(ctx, 48, 112, 28, 108, 10, 116, 5.6, '#8a847e', '#16141b');
    paintSculptedFinger(ctx, 46, 116, 27, 115, 12, 124, 5.0, '#807a75', '#141218');
    paintSculptedFinger(ctx, 50, 121, 34, 122, 20, 131, 4.4, '#746e6b', '#121016');
    paintSculptedFinger(ctx, 58, 125, 44, 128, 32, 136, 3.8, '#666160', '#100e14');

    // 8. OUTER MUSCULAR DELTOID, LOWER ARM & CLAWS CLUTCHING BOTTOM-RIGHT SAPPHIRE RIM
    paintStoneForm(ctx, c => {
      c.moveTo(192, 152);
      c.bezierCurveTo(214, 164, 226, 198, 222, 238);
      c.bezierCurveTo(218, 266, 208, 286, 192, 304);
      c.bezierCurveTo(164, 330, 122, 354, 74, 368);
      c.bezierCurveTo(60, 372, 52, 370, 54, 362);
      c.bezierCurveTo(60, 354, 74, 348, 90, 342);
      c.bezierCurveTo(132, 324, 166, 298, 184, 272);
      c.bezierCurveTo(192, 246, 192, 210, 182, 182);
      c.closePath();
    }, 56, 154, 224, 372, [
      [0.0, '#726d6a'],
      [0.34, '#474448'],
      [0.72, '#232127'],
      [1.0, '#100e14']
    ], 'rgba(176, 168, 160, 0.22)', { blur: 10, ox: -2, oy: 5 }, (c) => {
      // Sculpted rounded deltoid, tricep & gnarled forearm volume
      paintSoftDab(c, 206, 188, 16, 26, 0.14, 'rgba(184, 176, 168, 0.26)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 148, 324, 42, 10, -0.46, 'rgba(172, 164, 156, 0.22)', null, 'rgba(0,0,0,0)');
      paintSoftDab(c, 168, 334, 38, 12, -0.48, 'rgba(5, 4, 8, 0.58)', null, 'rgba(0,0,0,0)');
    });

    // Bronze wrist bracer
    paintStoneForm(ctx, c => {
      c.moveTo(114, 332);
      c.lineTo(102, 338);
      c.lineTo(110, 356);
      c.lineTo(122, 350);
      c.closePath();
    }, 102, 332, 122, 356, [[0, '#b59152'], [0.5, '#644820'], [1, '#20150b']], 'rgba(236, 210, 156, 0.24)');

    // Splayed Curved Stone Claws Gripping Lower-Right Sapphire Bezel
    paintSculptedFinger(ctx, 76, 356, 56, 360, 36, 367, 5.2, '#86807a', '#16141b');
    paintSculptedFinger(ctx, 82, 362, 62, 367, 44, 375, 4.6, '#78736e', '#131117');
    paintSculptedFinger(ctx, 90, 368, 72, 374, 56, 380, 4.0, '#6a6562', '#100e14');

    // 9. CARVED GOTHIC BASALT PEDESTAL PLINTH
    paintStoneForm(ctx, c => {
      c.moveTo(54, 368); c.lineTo(276, 368); c.lineTo(292, 386); c.lineTo(38, 386); c.closePath();
    }, 54, 368, 54, 386, [[0, '#565252'], [0.42, '#2d2a30'], [1, '#100e14']], 'rgba(160,154,148,0.18)', { blur: 10, oy: 4 });
    paintStoneForm(ctx, c => {
      c.moveTo(30, 386); c.lineTo(298, 386); c.lineTo(306, 404); c.lineTo(24, 404); c.closePath();
    }, 30, 386, 30, 404, [[0, '#312e33'], [0.55, '#19171c'], [1, '#09080c']], 'rgba(116,110,104,0.12)');

    // 9b. Museum-grade bas-relief refinement: anatomical torso, organic taloned
    // arms, hollowed bat-wing membrane bays, phalangeal joints & horn sheen.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.lineCap = 'round';
    // Trapezius / clavicles / pectoral striations
    paintSoftDab(ctx, 182, 150, 38, 13, 0.12, 'rgba(180, 172, 164, 0.24)', null, 'rgba(0,0,0,0)');
    ctx.strokeStyle = 'rgba(196, 188, 180, 0.30)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(142, 162); ctx.quadraticCurveTo(158, 154, 176, 156);
    ctx.moveTo(176, 156); ctx.quadraticCurveTo(192, 158, 206, 166);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(5, 4, 8, 0.54)';
    ctx.lineWidth = 1.3;
    [188, 200, 212].forEach((py) => {
      ctx.beginPath();
      ctx.moveTo(132, py); ctx.quadraticCurveTo(146, py + 5, 158, py);
      ctx.moveTo(168, py); ctx.quadraticCurveTo(180, py + 5, 192, py);
      ctx.stroke();
    });
    // Serratus & ribcage arcs with sunken abdominal hollows
    [224, 244, 264, 284].forEach((ry, idx) => {
      const rw = 30 - idx * 2;
      ctx.strokeStyle = 'rgba(5, 4, 8, 0.58)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(162 - rw, ry); ctx.quadraticCurveTo(162, ry + 9, 162 + rw, ry);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(174, 166, 158, 0.20)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(162 - rw + 1, ry - 2.5); ctx.quadraticCurveTo(162, ry + 6.5, 162 + rw - 1, ry - 2.5);
      ctx.stroke();
    });
    paintSoftDab(ctx, 150, 314, 20, 15, 0.1, 'rgba(5, 4, 8, 0.58)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 178, 316, 20, 15, -0.1, 'rgba(5, 4, 8, 0.54)', null, 'rgba(0,0,0,0)');
    // Softer organic deltoid / forearm / knuckle / talon volumes gripping sapphire bezel
    paintSoftDab(ctx, 92, 130, 34, 10, 0.34, 'rgba(196, 188, 180, 0.24)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 206, 190, 15, 26, 0.14, 'rgba(188, 180, 172, 0.22)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 154, 322, 40, 10, -0.46, 'rgba(178, 170, 162, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 44, 118, 24, 9, 0.30, 'rgba(186, 178, 170, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 70, 364, 26, 9, -0.30, 'rgba(186, 178, 170, 0.18)', null, 'rgba(0,0,0,0)');
    // Hollowed leathery bat-wing membrane bays between bony phalanges
    paintSoftDab(ctx, 282, 168, 26, 30, -0.30, 'rgba(5, 4, 8, 0.52)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 262, 232, 26, 32, -0.18, 'rgba(5, 4, 8, 0.50)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 238, 292, 22, 30, 0.14, 'rgba(5, 4, 8, 0.46)', null, 'rgba(0,0,0,0)');
    // Articulated bony phalangeal joint nodes (dark crevice + top-left stone catchlight)
    [[288, 104], [316, 226], [288, 286], [260, 352], [236, 108]].forEach(([jx, jy]) => {
      paintSoftDab(ctx, jx, jy, 8, 6, 0.2, 'rgba(4, 3, 7, 0.72)', null, 'rgba(0,0,0,0)');
      paintSoftDab(ctx, jx - 2, jy - 2, 5, 3.4, 0.2, 'rgba(198, 190, 182, 0.30)', null, 'rgba(0,0,0,0)');
    });
    // Crisp top-left stone specular ridges along swept segmented horns & brow crest
    ctx.strokeStyle = 'rgba(210, 202, 194, 0.34)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(162, 88); ctx.bezierCurveTo(182, 48, 218, 26, 256, 24);
    ctx.moveTo(158, 84); ctx.bezierCurveTo(166, 46, 188, 22, 212, 14);
    ctx.moveTo(122, 94); ctx.quadraticCurveTo(138, 88, 156, 94);
    ctx.stroke();
    ctx.restore();

    // 10. WEATHERED BASALT PATINA & COOL SAPPHIRE RIM BOUNCE-LIGHT
    applyBasaltFinish(
      ctx, W, H, 4242,
      'rgba(64, 138, 255, 0.44)',
      'rgba(24, 70, 204, 0.19)',
      'rgba(110, 176, 255, 0.40)',
      -6, 246, 142, -1
    );

    // 10b. FINAL CARVED GRANITE RELIEF PASS — deep cavity occlusion, crisp pale-basalt
    // chisel edges and sapphire glass-orb bounce on inner claws, ribs, cheek & horn edge.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Deep chiselled cavity ambient occlusion (brow overhang, cheeks, sternum, ribs, wing bays)
    paintSoftDab(ctx, 130, 102, 23, 5.5, -0.10, 'rgba(4, 5, 7, 0.88)', 'rgba(6, 6, 10, 0.42)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 124, 122, 8, 8, -0.2, 'rgba(4, 5, 7, 0.82)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 146, 128, 13, 8, -0.30, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 132, 132.6, 16, 2.6, 0.08, 'rgba(4, 5, 7, 0.88)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 157, 143, 17, 7, -0.10, 'rgba(4, 5, 7, 0.86)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 186, 122, 8, 7, 0.3, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 162, 214, 36, 12, 0.0, 'rgba(4, 5, 7, 0.86)', 'rgba(6, 5, 9, 0.36)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 162, 264, 8, 56, 0.0, 'rgba(4, 5, 7, 0.86)', null, 'rgba(0,0,0,0)');
    [234, 254, 274, 296].forEach((ry) => {
      paintSoftDab(ctx, 132, ry + 5, 16, 5.5, 0.22, 'rgba(4, 5, 7, 0.82)', null, 'rgba(0,0,0,0)');
      paintSoftDab(ctx, 192, ry + 5, 16, 5.5, -0.22, 'rgba(4, 5, 7, 0.82)', null, 'rgba(0,0,0,0)');
    });
    paintSoftDab(ctx, 150, 318, 18, 14, 0.08, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 177, 318, 18, 14, -0.08, 'rgba(4, 5, 7, 0.82)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 282, 168, 24, 26, -0.30, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 262, 232, 24, 30, -0.18, 'rgba(4, 5, 7, 0.78)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 238, 292, 20, 26, 0.14, 'rgba(4, 5, 7, 0.76)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 96, 147, 34, 10, 0.34, 'rgba(4, 5, 7, 0.80)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 164, 337, 38, 11, -0.46, 'rgba(4, 5, 7, 0.84)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 203, 232, 17, 30, 0.16, 'rgba(4, 5, 7, 0.78)', null, 'rgba(0,0,0,0)');

    // Crisp pale-cool basalt chisel highlights (horn crests, brow, hooked nose,
    // trapezius, ribs, wing bones, deltoid, talons and pedestal lip)
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.44)';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    // Far swept horn crest
    ctx.moveTo(158, 83); ctx.bezierCurveTo(166, 48, 186, 24, 213, 16);
    // Near swept horn crest
    ctx.moveTo(164, 88); ctx.bezierCurveTo(180, 52, 214, 26, 257, 25);
    ctx.stroke();
    // Furrowed brow ridge, hooked nose bridge, cheekbone arch
    ctx.strokeStyle = 'rgba(190, 196, 206, 0.46)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(121, 95); ctx.quadraticCurveTo(138, 88.5, 157, 94.5);
    ctx.moveTo(116.5, 107); ctx.quadraticCurveTo(114, 112, 114.5, 118);
    ctx.moveTo(138, 116); ctx.quadraticCurveTo(146, 121, 155, 120.5);
    ctx.stroke();
    // Trapezius & clavicle
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(152, 147); ctx.quadraticCurveTo(180, 140, 208, 152);
    ctx.moveTo(142, 162); ctx.quadraticCurveTo(158, 154, 176, 156);
    ctx.moveTo(176, 156); ctx.quadraticCurveTo(192, 158, 206, 166);
    ctx.stroke();
    // Pectoral crests & lit rib arcs
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(126, 186); ctx.quadraticCurveTo(138, 182, 152, 187);
    ctx.moveTo(170, 188); ctx.quadraticCurveTo(186, 184, 198, 190);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.36)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    [228, 248, 268, 288].forEach((ry) => {
      ctx.moveTo(134, ry); ctx.quadraticCurveTo(150, ry + 7, 156, ry + 1);
      ctx.moveTo(192, ry); ctx.quadraticCurveTo(176, ry + 7, 168, ry + 1);
    });
    ctx.stroke();
    // Bat-wing leading arm & phalange ridges
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(190, 162); ctx.quadraticCurveTo(238, 112, 292, 103);
    ctx.moveTo(294, 106); ctx.quadraticCurveTo(315, 122, 333, 157);
    ctx.stroke();
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(270, 113); ctx.quadraticCurveTo(298, 164, 316, 224);
    ctx.moveTo(240, 134); ctx.quadraticCurveTo(269, 204, 288, 284);
    ctx.moveTo(212, 158); ctx.quadraticCurveTo(239, 246, 260, 350);
    ctx.stroke();
    // Deltoid & outer forearm ridge
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(194, 160); ctx.quadraticCurveTo(216, 194, 212, 238);
    ctx.moveTo(209, 260); ctx.quadraticCurveTo(186, 302, 128, 346);
    ctx.stroke();
    // Splayed talons & knuckle ridges along sapphire bezel
    ctx.strokeStyle = 'rgba(192, 198, 208, 0.46)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(48, 112); ctx.quadraticCurveTo(28, 108, 11, 115);
    ctx.moveTo(46, 117); ctx.quadraticCurveTo(28, 115, 13, 123);
    ctx.moveTo(76, 355); ctx.quadraticCurveTo(56, 360, 38, 366);
    ctx.moveTo(82, 362); ctx.quadraticCurveTo(62, 367, 46, 374);
    ctx.stroke();
    // Plinth chiselled top lip
    ctx.strokeStyle = 'rgba(178, 184, 194, 0.32)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(58, 369); ctx.lineTo(272, 369);
    ctx.moveTo(36, 387); ctx.lineTo(292, 387);
    ctx.stroke();

    // Sapphire glass-orb bounce-light licking inner claws, cheek, ribs, horn base & wing edge
    paintSoftDab(ctx, 122, 116, 12, 16, -0.12, 'rgba(86, 160, 255, 0.26)', 'rgba(40, 100, 220, 0.08)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 170, 74, 30, 19, -0.58, 'rgba(72, 146, 255, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 130, 258, 13, 58, 0.02, 'rgba(78, 152, 255, 0.25)', 'rgba(36, 92, 210, 0.08)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 132, 304, 14, 42, 0.06, 'rgba(72, 146, 255, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 32, 122, 26, 13, 0.28, 'rgba(92, 166, 255, 0.28)', 'rgba(44, 104, 224, 0.10)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 54, 130, 24, 12, 0.30, 'rgba(80, 152, 255, 0.20)', null, 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 64, 366, 32, 12, -0.28, 'rgba(96, 168, 255, 0.30)', 'rgba(46, 108, 228, 0.10)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 214, 248, 14, 52, -0.14, 'rgba(66, 138, 255, 0.15)', null, 'rgba(0,0,0,0)');
    const demonRimBounce = ctx.createRadialGradient(-6, 246, 148, -6, 246, 214);
    demonRimBounce.addColorStop(0.0, 'rgba(110, 178, 255, 0.36)');
    demonRimBounce.addColorStop(0.45, 'rgba(52, 118, 240, 0.15)');
    demonRimBounce.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = demonRimBounce;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();

    // CRITICAL Demon eye fix: AFTER applyBasaltFinish, repaint soft dark-granite
    // recessed shadow strictly inside the stone silhouette (source-atop) so no
    // pale basalt mineral speckle can ever land inside the eye sockets or bleed
    // outside the face contour.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    paintSoftDab(ctx, 136, 107, 16.5, 9.2, 0.18, 'rgba(3, 2, 6, 0.97)', 'rgba(6, 5, 10, 0.82)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 123, 106, 10, 7.4, -0.15, 'rgba(3, 2, 6, 0.96)', 'rgba(6, 5, 10, 0.80)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 136, 107, 10.5, 5.4, 0.18, 'rgba(2, 2, 5, 0.96)', 'rgba(4, 3, 7, 0.62)', 'rgba(0,0,0,0)');
    paintSoftDab(ctx, 123, 106, 5.8, 4.0, -0.15, 'rgba(2, 2, 5, 0.95)', 'rgba(4, 3, 7, 0.58)', 'rgba(0,0,0,0)');
    // Re-assert the heavy stone brow overhang immediately above the hollow sockets
    // so the shadowed orbits read as blind carved granite — zero luminous eye dots.
    paintSoftDab(ctx, 137, 99, 20, 4.4, -0.16, 'rgba(182, 186, 196, 0.34)', null, 'rgba(0,0,0,0)');
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // Procedural Gritty Surface Textures (256x256 tileable offscreen Canvas2D)
  // Injected onto :root as --tex-stone-dark, --tex-iron-grit, --tex-soot-leather
  // --------------------------------------------------------------------------
  function paintUITextures() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const rootStyle = document.documentElement.style;
    const S = 256;

    const makeCanvas = () => {
      const cv = document.createElement('canvas');
      cv.width = S;
      cv.height = S;
      return cv;
    };

    // Helper for tileable radial dab (wraps across edges for seamless repeat)
    const drawWrappedBlob = (ctx, x, y, r, color) => {
      ctx.fillStyle = color;
      for (let ox = -S; ox <= S; ox += S) {
        for (let oy = -S; oy <= S; oy += S) {
          const bx = x + ox, by = y + oy;
          if (bx + r < 0 || bx - r > S || by + r < 0 || by - r > S) continue;
          const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(bx, by, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    // 1. --tex-stone-dark: Pitted, mottled dark charcoal cathedral slate
    {
      const cv = makeCanvas();
      const ctx = cv.getContext('2d');
      const rng = makeSculptRNG(7001);
      ctx.fillStyle = '#161317';
      ctx.fillRect(0, 0, S, S);

      // Broad mottled slate & dark soot smudges
      for (let i = 0; i < 42; i++) {
        const x = rng() * S, y = rng() * S, r = 18 + rng() * 44;
        const v = rng();
        const col = v < 0.45 ? `rgba(10, 9, 12, ${(0.18 + rng() * 0.24).toFixed(2)})`
                  : v < 0.85 ? `rgba(38, 34, 40, ${(0.14 + rng() * 0.22).toFixed(2)})`
                             : `rgba(52, 46, 42, ${(0.08 + rng() * 0.14).toFixed(2)})`;
        drawWrappedBlob(ctx, x, y, r, col);
      }

      // Fine mineral speckle & dark erosion pitting
      for (let i = 0; i < 2400; i++) {
        const px = rng() * S, py = rng() * S;
        const sz = 0.7 + rng() * 1.8;
        ctx.fillStyle = rng() < 0.62
          ? `rgba(6, 5, 8, ${(0.16 + rng() * 0.30).toFixed(2)})`
          : `rgba(122, 114, 106, ${(0.04 + rng() * 0.09).toFixed(2)})`;
        ctx.fillRect(px, py, sz, sz * (0.7 + rng() * 0.6));
      }

      // Faint hairline stone fractures
      ctx.lineCap = 'round';
      for (let c = 0; c < 11; c++) {
        let cx = rng() * S, cy = rng() * S;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 0; s < 6; s++) {
          cx += (rng() - 0.5) * 24;
          cy += (rng() - 0.5) * 20;
          ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = `rgba(5, 4, 6, ${(0.35 + rng() * 0.28).toFixed(2)})`;
        ctx.lineWidth = 0.7 + rng() * 0.8;
        ctx.stroke();
      }
      rootStyle.setProperty('--tex-stone-dark', `url("${cv.toDataURL('image/png')}")`);
    }

    // 2. --tex-iron-grit: Hammered blackened forged iron + oxidized bronze patina
    {
      const cv = makeCanvas();
      const ctx = cv.getContext('2d');
      const rng = makeSculptRNG(8009);
      ctx.fillStyle = '#1b181c';
      ctx.fillRect(0, 0, S, S);

      // Dimpled hammer marks
      for (let i = 0; i < 95; i++) {
        const x = rng() * S, y = rng() * S, r = 6 + rng() * 16;
        drawWrappedBlob(ctx, x, y, r, rng() < 0.5
          ? `rgba(8, 7, 10, ${(0.20 + rng() * 0.24).toFixed(2)})`
          : `rgba(60, 54, 52, ${(0.12 + rng() * 0.16).toFixed(2)})`);
      }

      // Oxidized dark bronze patina wisps
      for (let i = 0; i < 16; i++) {
        drawWrappedBlob(ctx, rng() * S, rng() * S, 14 + rng() * 28,
          `rgba(74, 58, 36, ${(0.05 + rng() * 0.08).toFixed(2)})`);
      }

      // Directional brushed forged-metal micro scratches
      for (let i = 0; i < 520; i++) {
        const sx = rng() * S, sy = rng() * S;
        const len = 8 + rng() * 34;
        const ang = (rng() - 0.5) * 0.18;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
        ctx.strokeStyle = rng() < 0.55
          ? `rgba(130, 122, 114, ${(0.04 + rng() * 0.08).toFixed(2)})`
          : `rgba(4, 3, 5, ${(0.14 + rng() * 0.22).toFixed(2)})`;
        ctx.lineWidth = 0.6 + rng() * 0.6;
        ctx.stroke();
      }
      rootStyle.setProperty('--tex-iron-grit', `url("${cv.toDataURL('image/png')}")`);
    }

    // 3. --tex-soot-leather: Dark worn obsidian-charcoal grain for wells & tooltips
    {
      const cv = makeCanvas();
      const ctx = cv.getContext('2d');
      const rng = makeSculptRNG(9013);
      ctx.fillStyle = '#0e0c10';
      ctx.fillRect(0, 0, S, S);

      for (let i = 0; i < 36; i++) {
        drawWrappedBlob(ctx, rng() * S, rng() * S, 16 + rng() * 36, rng() < 0.6
          ? `rgba(4, 3, 6, ${(0.22 + rng() * 0.24).toFixed(2)})`
          : `rgba(34, 29, 32, ${(0.12 + rng() * 0.18).toFixed(2)})`);
      }

      // Pebble grain
      for (let i = 0; i < 1900; i++) {
        const px = rng() * S, py = rng() * S;
        const r = 0.6 + rng() * 1.4;
        ctx.fillStyle = rng() < 0.52
          ? `rgba(2, 2, 4, ${(0.22 + rng() * 0.26).toFixed(2)})`
          : `rgba(92, 82, 74, ${(0.04 + rng() * 0.08).toFixed(2)})`;
        ctx.fillRect(px, py, r, r);
      }

      // Subtle creased scuffs
      for (let i = 0; i < 48; i++) {
        const x0 = rng() * S, y0 = rng() * S;
        const len = 10 + rng() * 26;
        const ang = rng() * Math.PI;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
        ctx.strokeStyle = `rgba(110, 96, 80, ${(0.03 + rng() * 0.05).toFixed(2)})`;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
      rootStyle.setProperty('--tex-soot-leather', `url("${cv.toDataURL('image/png')}")`);
    }
  }

  function paintSculptedStatues() {
    paintAngelStatue(document.getElementById('angel-statue-canvas'));
    paintDemonStatue(document.getElementById('demon-statue-canvas'));
  }

  // Etched gothic parchment/iron heroic silhouettes inside a pointed arch.
  // Slot anchors: Helm (120,42), Amulet (188,46), Weapon (46,124), Chest (120,122),
  // Offhand (194,124), Gloves (52,202), Ring (188,206), Boots (120,248).
  const PAPERDOLL_CONNECTORS = `
      <g fill="none" stroke="#9e8860" stroke-width="1" stroke-dasharray="3 3" opacity="0.75">
        <path d="M138,50 C158,48 172,47 183,46"/>
        <path d="M66,132 C58,128 52,126 51,124"/>
        <path d="M174,132 C184,128 190,126 191,124"/>
        <path d="M64,196 C58,198 54,200 53,202"/>
        <path d="M176,200 C182,202 186,204 187,206"/>
        <path d="M120,214 L120,242"/>
        <path d="M120,122 L120,86"/>
      </g>
      <g fill="#c6b084" stroke="#6e5e48" stroke-width="1">
        <polygon points="120,36 126,42 120,48 114,42"/>
        <polygon points="188,41 193,46 188,51 183,46"/>
        <polygon points="46,119 51,124 46,129 41,124"/>
        <polygon points="120,117 125,122 120,127 115,122"/>
        <polygon points="194,119 199,124 194,129 189,124"/>
        <polygon points="52,197 57,202 52,207 47,202"/>
        <polygon points="188,201 193,206 188,211 183,206"/>
        <polygon points="120,243 125,248 120,253 115,248"/>
      </g>`;
  const PAPERDOLL_BODY = `
      <g fill="rgba(185, 155, 102, 0.05)" stroke="#9e8860" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
        <path d="M94,82 C104,72 136,72 146,82 L142,150 C136,164 104,164 98,150 Z"/>
        <path d="M92,82 C74,94 60,118 52,146 C50,170 50,188 54,202 L67,198 C64,172 68,148 79,127 C85,112 93,98 101,88 Z"/>
        <path d="M148,82 C166,94 180,118 188,146 C190,170 190,188 186,202 L173,198 C176,172 172,148 161,127 C155,112 147,98 139,88 Z"/>
        <path d="M104,160 L100,210 L106,248 L118,248 L120,206 L122,248 L134,248 L140,210 L136,160 C126,166 114,166 104,160 Z"/>
        <path d="M112,60 L112,74 C116,78 124,78 128,74 L128,60"/>
        <path d="M96,166 L144,166 L142,178 L98,178 Z"/>
      </g>
      <g fill="none" stroke="#6e5e48" stroke-width="1.1" stroke-linecap="round">
        <path d="M98,92 C112,86 128,86 142,92"/>
        <path d="M100,108 C112,103 128,103 140,108"/>
        <path d="M102,124 C113,120 127,120 138,124"/>
        <path d="M104,140 C114,136 126,136 136,140"/>
        <path d="M120,84 L120,162"/>
        <path d="M104,210 L118,212 M122,212 L136,210 M108,228 L118,230 M122,230 L132,228"/>
      </g>`;
  const PAPERDOLL_EMBLEMS = {
    warrior: `<svg class="paperdoll-emblem paperdoll-figure" viewBox="0 0 240 280" xmlns="http://www.w3.org/2000/svg">
      <path d="M20,268 L20,98 C20,46 62,16 120,6 C178,16 220,46 220,98 L220,268 Z" fill="rgba(185, 155, 102, 0.05)" stroke="#c6b084" stroke-width="1.6"/>
      <path d="M30,260 L30,100 C30,56 68,26 120,17 C172,26 210,56 210,100 L210,260" fill="none" stroke="#6e5e48" stroke-width="1"/>
      ${PAPERDOLL_CONNECTORS}
      ${PAPERDOLL_BODY}
      <g fill="rgba(185, 155, 102, 0.05)" stroke="#9e8860" stroke-width="1.3" stroke-linejoin="round">
        <path d="M106,44 C106,28 114,18 120,16 C126,18 134,28 134,44 L130,58 L110,58 Z"/>
        <path d="M120,16 C118,8 122,4 128,6 C124,10 124,14 126,18"/>
        <ellipse cx="98" cy="82" rx="17" ry="10" transform="rotate(-24 98 82)"/>
        <ellipse cx="142" cy="82" rx="17" ry="10" transform="rotate(24 142 82)"/>
        <path d="M106,82 L134,82 M120,58 L120,82" stroke="#c6b084" stroke-width="1.2" fill="none"/>
      </g>
      <g fill="none" stroke="#c6b084" stroke-width="1.2" stroke-linecap="round">
        <path d="M54,112 L42,138 M48,118 L36,142 M54,112 L66,108"/>
        <path d="M176,118 C186,132 188,146 184,162 L168,162 C172,146 172,132 176,118 Z"/>
        <path d="M176,128 L184,128 M176,140 L184,140"/>
      </g>
    </svg>`,
    archer: `<svg class="paperdoll-emblem paperdoll-figure" viewBox="0 0 240 280" xmlns="http://www.w3.org/2000/svg">
      <path d="M20,268 L20,98 C20,46 62,16 120,6 C178,16 220,46 220,98 L220,268 Z" fill="rgba(185, 155, 102, 0.05)" stroke="#c6b084" stroke-width="1.6"/>
      <path d="M30,260 L30,100 C30,56 68,26 120,17 C172,26 210,56 210,100 L210,260" fill="none" stroke="#6e5e48" stroke-width="1"/>
      ${PAPERDOLL_CONNECTORS}
      ${PAPERDOLL_BODY}
      <g fill="rgba(185, 155, 102, 0.05)" stroke="#9e8860" stroke-width="1.3" stroke-linejoin="round">
        <path d="M104,58 C100,30 112,14 120,12 C128,14 140,30 136,58 C130,50 110,50 104,58 Z"/>
        <ellipse cx="120" cy="44" rx="11" ry="14"/>
        <path d="M98,84 L142,128 M142,84 L98,128" stroke="#6e5e48" stroke-width="1.1" fill="none"/>
      </g>
      <g fill="none" stroke="#c6b084" stroke-width="1.3" stroke-linecap="round">
        <path d="M104,86 L140,128"/>
        <path d="M190,96 C206,124 206,162 190,196"/>
        <path d="M190,96 L190,196" stroke-width="1"/>
        <path d="M196,112 L188,116 M198,144 L188,148 M196,176 L188,180" stroke-width="1"/>
      </g>
    </svg>`,
    mage: `<svg class="paperdoll-emblem paperdoll-figure" viewBox="0 0 240 280" xmlns="http://www.w3.org/2000/svg">
      <path d="M20,268 L20,98 C20,46 62,16 120,6 C178,16 220,46 220,98 L220,268 Z" fill="rgba(185, 155, 102, 0.05)" stroke="#c6b084" stroke-width="1.6"/>
      <path d="M30,260 L30,100 C30,56 68,26 120,17 C172,26 210,56 210,100 L210,260" fill="none" stroke="#6e5e48" stroke-width="1"/>
      ${PAPERDOLL_CONNECTORS}
      ${PAPERDOLL_BODY}
      <circle cx="120" cy="42" r="27" fill="none" stroke="#9e8860" stroke-width="1.2" stroke-dasharray="4 3"/>
      <g fill="rgba(185, 155, 102, 0.05)" stroke="#9e8860" stroke-width="1.3" stroke-linejoin="round">
        <path d="M98,78 C100,56 110,44 120,42 C130,44 140,56 142,78 C134,68 106,68 98,78 Z"/>
        <ellipse cx="120" cy="44" rx="11" ry="14"/>
        <path d="M104,70 C110,58 130,58 136,70 L142,84 C130,76 110,76 98,84 Z"/>
      </g>
      <g fill="none" stroke="#c6b084" stroke-width="1.3" stroke-linecap="round">
        <path d="M186,196 L186,92"/>
        <polygon points="186,74 194,88 186,102 178,88" fill="rgba(185, 155, 102, 0.05)"/>
        <circle cx="186" cy="88" r="3"/>
      </g>
    </svg>`
  };

  // Subtle monochrome SVG slot silhouettes for empty paperdoll slots
  const SLOT_SILHOUETTES = {
    helmet: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M10,28 C10,14 16,8 24,8 C32,8 38,14 38,28 L35,38 L29,34 L24,40 L19,34 L13,38 Z"/><path d="M16,24 H32 M24,18 V32"/></svg>`,
    amulet: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M12,10 C12,20 18,24 24,24 C30,24 36,20 36,10"/><polygon points="24,24 32,33 24,42 16,33"/></svg>`,
    weapon: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M36,8 L40,12 L18,34 L14,30 Z"/><path d="M12,26 L22,36 M15,33 L9,39"/></svg>`,
    armor: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M16,8 L24,14 L32,8 L40,14 L36,24 L32,22 L34,40 L14,40 L16,22 L12,24 L8,14 Z"/></svg>`,
    offhand: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M24,7 L38,12 L36,26 C34,34 29,39 24,42 C19,39 14,34 12,26 L10,12 Z"/><path d="M24,11 V38 M15,21 H33"/></svg>`,
    gloves: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M16,38 L14,22 C14,16 17,12 20,12 V20 M20,12 C20,9 24,9 24,12 V20 M24,12 C24,9 28,9 28,12 V20 M28,14 C28,11 32,12 32,15 L33,27 L30,38 Z"/><path d="M14,27 L9,22 C7,20 10,17 12,19 L16,24"/></svg>`,
    ring: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><circle cx="24" cy="27" r="11"/><polygon points="24,9 29,15 24,19 19,15"/></svg>`,
    boots: `<svg class="equip-slot-silhouette" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M16,10 H28 V28 L38,32 C40,33 40,38 36,38 H14 V10 Z"/><path d="M14,33 H38"/></svg>`
  };

  // --------------------------------------------------------------------------
  // Defensive Helpers & Icon Resolution
  // --------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNum(n) {
    return Math.round(Number(n) || 0).toLocaleString();
  }

  function playClick() {
    if (SOA.Audio && SOA.Audio.play) SOA.Audio.play('ui_click');
  }

  function callGame(method, ...args) {
    if (SOA.Game && typeof SOA.Game[method] === 'function') {
      try {
        return SOA.Game[method](...args);
      } catch (err) {
        console.error('[SOA.UI] Error calling SOA.Game.' + method, err);
      }
    }
    return undefined;
  }

  function resolveIconSrc(val) {
    if (!val) return null;
    if (typeof val === 'string') return val;
    if (val instanceof HTMLCanvasElement) {
      try { return val.toDataURL(); } catch (e) { return null; }
    }
    return null;
  }

  function getSkillIconSrc(skillId) {
    if (SOA.Icons && typeof SOA.Icons.getSkillIcon === 'function') {
      try {
        const res = resolveIconSrc(SOA.Icons.getSkillIcon(skillId));
        if (res) return res;
      } catch (e) {}
    }
    return makeFallbackSkillSVG(skillId);
  }

  function getItemIconSrc(item) {
    if (!item) return null;
    if (SOA.Icons && typeof SOA.Icons.getItemIcon === 'function') {
      try {
        const res = resolveIconSrc(SOA.Icons.getItemIcon(item));
        if (res) return res;
      } catch (e) {}
    }
    return makeFallbackItemSVG(item);
  }

  const fallbackCache = Object.create(null);

  function makeFallbackSkillSVG(id) {
    const key = 'sk_' + (id || 'x');
    if (fallbackCache[key]) return fallbackCache[key];
    const palette = {
      w_: ['#6b1c12', '#f28c4b', '⚔'],
      a_: ['#123d2a', '#48e096', '➶'],
      m_: ['#152a61', '#69adff', '✦'],
      dodge: ['#1e3545', '#90d5ff', '»']
    };
    let bg = '#2b2220', fg = '#e4c475', glyph = '✦';
    const str = String(id || '');
    for (const p of Object.keys(palette)) {
      if (str.startsWith(p) || str === p) {
        [bg, fg, glyph] = palette[p];
        break;
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="50%" cy="35%" r="70%"><stop offset="0%" stop-color="${fg}" stop-opacity="0.45"/><stop offset="100%" stop-color="${bg}"/></radialGradient></defs><rect width="64" height="64" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-size="30" fill="#fff4df" font-family="serif">${glyph}</text></svg>`;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    fallbackCache[key] = url;
    return url;
  }

  function makeFallbackItemSVG(item) {
    const r = (item && item.rarity) || 'common';
    const sub = (item && (item.subtype || item.slot)) || 'misc';
    const key = 'it_' + r + '_' + sub;
    if (fallbackCache[key]) return fallbackCache[key];
    const rColor = (SOA.RARITY[r] && SOA.RARITY[r].color) || '#c8c4bc';
    const glyphs = {
      weapon: '⚔', sword: '⚔', greatsword: '🗡', axe: '🪓', hammer: '🔨',
      bow: '➶', crossbow: '➶', staff: '⚚', wand: '✦',
      offhand: '⛨', shield: '⛨', tower_shield: '⛨', quiver: '➴', focus: '◈',
      helmet: '♛', helm_knight: '♛', helm_horned: '♛', helm_hood: '◠', helm_crown: '♛', helm_wizard: '△',
      armor: '⛉', plate: '⛉', leather: '⛉', robe: '⛉',
      gloves: '✋', boots: '⟠', ring: '◎', amulet: '◈',
      hp_potion: '⚗', mp_potion: '⚗', rejuv_potion: '⚗',
      elixir_power: '⚗', elixir_haste: '⚗', portal_scroll: '📜'
    };
    let fill = rColor;
    if (sub === 'hp_potion') fill = '#e6332e';
    else if (sub === 'mp_potion') fill = '#3d82f5';
    else if (sub === 'rejuv_potion') fill = '#c76bff';
    else if (sub === 'elixir_power') fill = '#ff8c2e';
    else if (sub === 'elixir_haste') fill = '#3fd48a';
    else if (sub === 'portal_scroll') fill = '#7ec8ff';
    const g = glyphs[sub] || glyphs[item && item.slot] || '◆';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="24" fill="${fill}" fill-opacity="0.18" stroke="${fill}" stroke-opacity="0.55" stroke-width="2"/><text x="32" y="42" text-anchor="middle" font-size="28" fill="${fill}" font-family="serif">${g}</text></svg>`;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    fallbackCache[key] = url;
    return url;
  }

  function getFloorInfo(floorNum) {
    const list = SOA.FLOOR_LIST || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].floor === floorNum) return list[i];
    }
    return { floor: floorNum || 0, biome: 'town', name: 'Oakhaven Encampment', level: 1, boss: null };
  }

  function getBiomeColor(biomeId) {
    const map = {
      town: '#68b86b',
      cathedral: '#5b8cff',
      catacombs: '#35d996',
      molten: '#ff692e'
    };
    return map[biomeId] || '#c8a256';
  }

  function getItemSellValue(item) {
    if (!item) return 0;
    return Math.max(4, Math.round((item.value || 15) * 0.45));
  }

  function getPlayerGold(p) {
    return p && typeof p.gold === 'number' ? p.gold : 0;
  }

  function getPlayerShards(p) {
    if (!p) return 0;
    if (typeof p.ashShards === 'number') return p.ashShards;
    if (typeof p.shards === 'number') return p.shards;
    return 0;
  }

  function getInventory(p) {
    return p && Array.isArray(p.inventory) ? p.inventory : [];
  }

  function getBelt(p) {
    return p && Array.isArray(p.belt) ? p.belt : [null, null, null, null];
  }

  function getSkillCooldown(p, skill, idx) {
    if (!p) return { rem: 0, max: skill.cd || 0 };
    const cds = p.cooldowns || p.skillCooldowns || {};
    let rem = 0;
    if (Array.isArray(cds)) rem = cds[idx] || 0;
    else if (typeof cds === 'object') {
      rem = cds[skill.id] != null ? cds[skill.id] : (cds[idx] || 0);
    }
    let maxCd = skill.cd || 0;
    const cdr = p.computed && p.computed.cdr ? p.computed.cdr : 0;
    maxCd = Math.max(0.15, maxCd * (1 - cdr / 100));
    return { rem: Math.max(0, rem), max: maxCd };
  }

  function getSkillRank(p, skillId) {
    if (!p || !p.skillRanks) return 1;
    return p.skillRanks[skillId] != null ? p.skillRanks[skillId] : 1;
  }

  function getPassiveRank(p, passiveId) {
    if (!p || !p.passiveRanks) return 0;
    return p.passiveRanks[passiveId] || 0;
  }

  function countUnspentPoints(p) {
    if (!p) return 0;
    return (p.attrPoints || 0) + (p.skillPoints || 0) + (p.passivePoints || 0);
  }

  function countReadyQuests() {
    const qs = SOA.State.quests || [];
    let n = 0;
    for (let i = 0; i < qs.length; i++) {
      if (qs[i].completed && !qs[i].claimed) n++;
    }
    return n;
  }

  // --------------------------------------------------------------------------
  // Modern Controls & Settings Helpers (Synced with SOA.State.settings)
  // --------------------------------------------------------------------------
  const SETTINGS_STORAGE_KEY = 'soa_settings_v1';

  function getSettings() {
    if (!SOA.State.settings) {
      SOA.State.settings = {
        controlMode: 'hybrid',
        autoPickupGold: true,
        smartCast: true,
        foliageDensity: 'high',
        graphicsQuality: 'high',
        showControlHints: true,
        masterVolume: 0.78,
        musicVolume: 0.55
      };
    }
    return SOA.State.settings;
  }

  function loadPersistedSettings() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.assign(getSettings(), parsed);
      }
    } catch (_) {}
  }

  function persistSettings() {
    const st = getSettings();
    try {
      if (global.localStorage) {
        global.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(st));
      }
    } catch (_) {}
    if (SOA.Game && typeof SOA.Game.saveSettings === 'function') {
      try { SOA.Game.saveSettings(st); } catch (_) {}
    }
  }

  function getControlMode() {
    const st = getSettings();
    const m = st.controlMode || 'hybrid';
    return (m === 'wasd' || m === 'classic') ? m : 'hybrid';
  }

  function getGraphicsQuality() {
    const q = getSettings().graphicsQuality;
    return (q === 'medium' || q === 'low') ? q : 'high';
  }

  function applyGraphicsQualitySetting(q) {
    if (q !== 'medium' && q !== 'low') q = 'high';
    getSettings().graphicsQuality = q;
    if (SOA.Game && typeof SOA.Game.setGraphicsQuality === 'function') {
      try { SOA.Game.setGraphicsQuality(q); } catch (_) {}
    } else if (SOA.Renderer && typeof SOA.Renderer.applyGraphicsQuality === 'function') {
      try { SOA.Renderer.applyGraphicsQuality(q); } catch (_) {}
    }
  }

  function getSkillKeyLabel(idx, fallbackSkill) {
    if (SOA.Game && typeof SOA.Game.getSkillKeyLabel === 'function') {
      try {
        const lbl = SOA.Game.getSkillKeyLabel(idx);
        if (lbl) return lbl;
      } catch (_) {}
    }
    const mode = getControlMode();
    const classicKeys = ['LMB', 'RMB', 'Q', 'W', 'E', 'R'];
    const modernKeys = ['LMB', 'RMB', 'Q', 'E', 'R', 'C'];
    const table = mode === 'classic' ? classicKeys : modernKeys;
    return table[idx] || (fallbackSkill && fallbackSkill.key) || '';
  }

  function applyAudioVolumes() {
    const st = getSettings();
    if (!SOA.Audio) return;
    if (typeof SOA.Audio.setMasterVolume === 'function') {
      try { SOA.Audio.setMasterVolume(st.masterVolume); } catch (_) {}
    }
    if (typeof SOA.Audio.setMusicVolume === 'function') {
      try { SOA.Audio.setMusicVolume(st.musicVolume); } catch (_) {}
    }
    if (st.masterVolume <= 0.005 && typeof SOA.Audio.setMuted === 'function') {
      SOA.Audio.setMuted(true);
    } else if (st.masterVolume > 0.005 && SOA.Audio.isMuted && SOA.Audio.isMuted()) {
      SOA.Audio.setMuted(false);
    }
  }

  function clearSlotHighlight() {
    if (!els.modalWindow) return;
    els.modalWindow.querySelectorAll('.equip-slot.slot-target-highlight').forEach(el => {
      el.classList.remove('slot-target-highlight');
    });
  }

  function highlightEquipSlot(slotName) {
    clearSlotHighlight();
    if (!slotName || !els.modalWindow) return;
    const slotEl = els.modalWindow.querySelector(`.equip-slot[data-slot="${slotName}"]`);
    if (slotEl) slotEl.classList.add('slot-target-highlight');
  }

  function updateControlHintStrip() {
    if (!els.controlHintStrip || !els.controlHintText) return;
    const st = getSettings();
    const visible = SOA.State.mode === 'playing' && !SOA.State.activeModal && st.showControlHints !== false;
    els.controlHintStrip.classList.toggle('hidden', !visible);
    if (!visible) return;
    const mode = getControlMode();
    if (mode === 'classic') {
      els.controlHintText.innerHTML =
        `<span class="ch-k">Click</span> Move/Atk <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Shift+LMB</span> Stand <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Q/W/E/R</span> Skills <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Space</span> Dodge <span class="ch-sep">•</span> ` +
        `<span class="ch-k">F</span> Loot <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Scroll</span> Zoom <span class="ch-sep">•</span> ` +
        `<span class="ch-k">I</span> Gear <span class="ch-sep">•</span> ` +
        `<span class="ch-k">?</span> Controls`;
    } else if (mode === 'wasd') {
      els.controlHintText.innerHTML =
        `<span class="ch-k">WASD</span> Move <span class="ch-sep">•</span> ` +
        `<span class="ch-k">LMB</span> Aim Attack <span class="ch-sep">•</span> ` +
        `<span class="ch-k">RMB/Q/E/R/C</span> Skills <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Space</span> Dodge <span class="ch-sep">•</span> ` +
        `<span class="ch-k">F</span> Interact/Loot <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Scroll</span> Zoom <span class="ch-sep">•</span> ` +
        `<span class="ch-k">I</span> Gear <span class="ch-sep">•</span> ` +
        `<span class="ch-k">?</span> Controls`;
    } else {
      els.controlHintText.innerHTML =
        `<span class="ch-k">WASD / Click</span> Move <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Q/E/R/C</span> Skills <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Space</span> Dodge <span class="ch-sep">•</span> ` +
        `<span class="ch-k">F</span> Loot/Interact <span class="ch-sep">•</span> ` +
        `<span class="ch-k">Scroll</span> Zoom <span class="ch-sep">•</span> ` +
        `<span class="ch-k">I</span> Inventory <span class="ch-sep">•</span> ` +
        `<span class="ch-k">?</span> Controls`;
    }
  }

  // --------------------------------------------------------------------------
  // Build Persistent HUD & Root DOM Structure
  // --------------------------------------------------------------------------
  function buildDOM() {
    uiLayer = document.getElementById('ui-layer');
    overlayCanvas = document.getElementById('overlay-canvas');
    if (overlayCanvas) {
      overlayCtx = overlayCanvas.getContext('2d');
    }
    if (!uiLayer) {
      console.error('[SOA.UI] Missing #ui-layer');
      return;
    }

    uiLayer.innerHTML = `
      <!-- TITLE & CLASS SELECTION SCREEN -->
      <div id="title-screen">
        <div class="title-embers" id="title-embers"></div>
        <div class="title-header">
          <div class="title-crest">
            <span class="title-crest-line"></span>
            <span style="color:#e4c475;font-size:18px;text-shadow:0 0 10px rgba(255,140,40,0.8)">✦</span>
            <span class="title-crest-line right"></span>
          </div>
          <h1 class="title-logo">Sanctum of Ash</h1>
          <div class="title-subtitle">Dark Fantasy Action RPG</div>
        </div>
        <div class="title-bottom">
          <div class="class-cards" id="class-cards"></div>
          <div class="title-actions">
            <button class="gothic-btn gothic-btn-primary" id="btn-enter-sanctum">Enter the Sanctum</button>
            <button class="gothic-btn hidden" id="btn-continue-save">Continue Saved Hero</button>
          </div>
        </div>
      </div>

      <!-- IN-GAME HUD WRAPPER -->
      <div id="hud-root" class="hidden">
        <!-- Top-Center Enemy / Boss Health Bar -->
        <div id="target-bar-wrap" class="hidden">
          <div class="target-header">
            <span class="target-name" id="target-name">Enemy</span>
            <span class="target-lvl" id="target-lvl">Lv. 1</span>
          </div>
          <div class="target-subtitle hidden" id="target-subtitle"></div>
          <div class="target-bar-frame">
            <div class="target-bar-trail" id="target-bar-trail"></div>
            <div class="target-bar-fill" id="target-bar-fill"></div>
            <div class="target-bar-text" id="target-bar-text">0 / 0</div>
          </div>
          <div class="target-poise-frame hidden" id="target-poise-frame">
            <div class="target-poise-fill" id="target-poise-fill"></div>
            <span class="target-poise-label" id="target-poise-label">POISE</span>
          </div>
          <div class="target-affixes" id="target-affixes"></div>
          <div id="boss-phase-banner" class="boss-phase-banner hidden">
            <div class="bpb-rule"></div>
            <div class="bpb-title" id="bpb-title"></div>
            <div class="bpb-sub" id="bpb-sub"></div>
            <div class="bpb-rule"></div>
          </div>
        </div>

        <!-- Top-Right Minimap & Active Buffs -->
        <div id="minimap-wrap">
          <div class="minimap-header">
            <div class="minimap-area-name" id="minimap-area-name">Oakhaven Encampment</div>
            <div class="minimap-area-sub" id="minimap-area-sub">Safe Sanctuary • Lv. 1</div>
          </div>
          <div class="minimap-frame" id="minimap-frame" title="Open Realm Map (M)">
            <canvas id="minimap-canvas" width="180" height="180"></canvas>
            <span class="mm-compass e">E</span>
            <span class="mm-compass s">S</span>
            <span class="mm-compass w">W</span>
            <span class="minimap-hint">[M] Map</span>
          </div>
          <div id="buffs-row"></div>
        </div>

        <!-- Bottom Iconic Ornate Orb Action Bar -->
        <div id="hud-bottom">
          <!-- Subtle Dismissible Control Hint Strip -->
          <div id="control-hint-strip" class="control-hint-strip hidden">
            <span id="control-hint-text"></span>
            <button class="control-hint-dismiss" id="btn-dismiss-hints" title="Hide control hints (re-enable in Controls & Settings)">×</button>
          </div>
          <div class="hud-bar-assembly">
            <!-- Left Health Orb + 2x Retina Sculpted Basalt Winged Angel -->
            <div class="orb-unit left" id="hp-orb-unit" title="Life">
              <canvas class="orb-statue-canvas angel" id="angel-statue-canvas" width="352" height="408"></canvas>
              <div class="orb-ring">
                <canvas class="orb-canvas" id="hp-orb-canvas" width="256" height="256"></canvas>
              </div>
              <div class="orb-text">
                <div class="orb-val" id="hp-orb-val">160 / 160</div>
                <div class="orb-label">Life</div>
              </div>
            </div>

            <!-- Center Chiseled Gothic Stone & Riveted Bronze Deck -->
            <div class="hud-center">
              <span class="hud-rivet tl"></span>
              <span class="hud-rivet tr"></span>
              <span class="hud-rivet bl"></span>
              <span class="hud-rivet br"></span>

              <div class="hud-top-strip">
                <div class="hud-level-badge" id="hud-level-badge" title="Hero Level">1</div>
                <div class="xp-bar-track" id="xp-bar-track" title="Experience">
                  <div class="xp-bar-fill" id="xp-bar-fill"></div>
                  <div class="xp-bar-text" id="xp-bar-text">0 / 100 XP</div>
                </div>
                <div class="hud-currencies">
                  <span class="currency-pill currency-gold" title="Gold">◆ <span id="hud-gold">0</span></span>
                  <span class="currency-pill currency-shards" title="Ash Shards (Tempering & Reforging)">✧ <span id="hud-shards">0</span></span>
                </div>
                <div class="hud-quick-menu">
                  <button class="qmenu-btn" data-modal="inventory" title="Inventory & Gear (I)">I</button>
                  <button class="qmenu-btn" data-modal="skills" title="Character & Skills (K)">K<span class="qmenu-badge hidden" id="badge-skills">+</span></button>
                  <button class="qmenu-btn" data-modal="quests" title="Quests (J)">J<span class="qmenu-badge hidden" id="badge-quests">!</span></button>
                  <button class="qmenu-btn" data-modal="waypoints" title="Waypoints & Map (M)">M</button>
                  <button class="qmenu-btn" id="btn-hud-portal" title="Open Town Portal (T)">T</button>
                  <button class="qmenu-btn" data-modal="controls" title="Controls & Settings (? / Esc)">⚙</button>
                  <button class="qmenu-btn" id="btn-hud-mute" title="Toggle Audio Mute">🔊</button>
                </div>
              </div>

              <div class="hud-main-strip">
                <div class="skill-bar" id="skill-bar"></div>
                <div class="hud-divider"></div>
                <div class="belt-bar" id="belt-bar"></div>
              </div>
            </div>

            <!-- Right Mana Orb + 2x Retina Sculpted Basalt Horned Gargoyle -->
            <div class="orb-unit right" id="mp-orb-unit" title="Mana">
              <canvas class="orb-statue-canvas demon" id="demon-statue-canvas" width="352" height="408"></canvas>
              <div class="orb-ring">
                <canvas class="orb-canvas" id="mp-orb-canvas" width="256" height="256"></canvas>
              </div>
              <div class="orb-text">
                <div class="orb-val" id="mp-orb-val">65 / 65</div>
                <div class="orb-label">Mana</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- TOAST / AREA BANNER CONTAINER -->
      <div id="toast-container"></div>

      <!-- MODAL BACKDROP & WINDOW -->
      <div id="modal-backdrop" class="hidden">
        <div class="modal-window gothic-panel" id="modal-window"></div>
      </div>

      <!-- DEATH / VICTORY STATUS OVERLAY -->
      <div id="status-overlay" class="hidden"></div>

      <!-- FLOATING DIABLO-STYLE TOOLTIP -->
      <div id="soa-tooltip" class="hidden"></div>
    `;

    // Cache DOM refs
    els.titleScreen = document.getElementById('title-screen');
    els.classCards = document.getElementById('class-cards');
    els.btnEnter = document.getElementById('btn-enter-sanctum');
    els.btnContinue = document.getElementById('btn-continue-save');
    els.hudRoot = document.getElementById('hud-root');

    els.targetWrap = document.getElementById('target-bar-wrap');
    els.targetPoiseFrame = document.getElementById('target-poise-frame');
    els.targetPoiseFill = document.getElementById('target-poise-fill');
    els.targetPoiseLabel = document.getElementById('target-poise-label');
    els.targetName = document.getElementById('target-name');
    els.targetLvl = document.getElementById('target-lvl');
    els.targetSub = document.getElementById('target-subtitle');
    els.targetTrail = document.getElementById('target-bar-trail');
    els.targetFill = document.getElementById('target-bar-fill');
    els.targetText = document.getElementById('target-bar-text');
    els.targetAffixes = document.getElementById('target-affixes');
    els.bossPhaseBanner = document.getElementById('boss-phase-banner');
    els.bpbTitle = document.getElementById('bpb-title');
    els.bpbSub = document.getElementById('bpb-sub');

    els.minimapAreaName = document.getElementById('minimap-area-name');
    els.minimapAreaSub = document.getElementById('minimap-area-sub');
    els.minimapFrame = document.getElementById('minimap-frame');
    els.buffsRow = document.getElementById('buffs-row');

    els.controlHintStrip = document.getElementById('control-hint-strip');
    els.controlHintText = document.getElementById('control-hint-text');
    els.btnDismissHints = document.getElementById('btn-dismiss-hints');

    els.levelBadge = document.getElementById('hud-level-badge');
    els.xpFill = document.getElementById('xp-bar-fill');
    els.xpText = document.getElementById('xp-bar-text');
    els.gold = document.getElementById('hud-gold');
    els.shards = document.getElementById('hud-shards');
    els.badgeSkills = document.getElementById('badge-skills');
    els.badgeQuests = document.getElementById('badge-quests');
    els.btnPortal = document.getElementById('btn-hud-portal');
    els.btnMute = document.getElementById('btn-hud-mute');
    els.skillBar = document.getElementById('skill-bar');
    els.beltBar = document.getElementById('belt-bar');

    els.hpOrbVal = document.getElementById('hp-orb-val');
    els.mpOrbVal = document.getElementById('mp-orb-val');
    els.modalBackdrop = document.getElementById('modal-backdrop');
    els.modalWindow = document.getElementById('modal-window');
    els.statusOverlay = document.getElementById('status-overlay');

    tooltipEl = document.getElementById('soa-tooltip');
    toastContainer = document.getElementById('toast-container');

    minimapCanvas = document.getElementById('minimap-canvas');
    minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    hpOrbCanvas = document.getElementById('hp-orb-canvas');
    hpOrbCtx = hpOrbCanvas ? hpOrbCanvas.getContext('2d') : null;
    mpOrbCanvas = document.getElementById('mp-orb-canvas');
    mpOrbCtx = mpOrbCanvas ? mpOrbCanvas.getContext('2d') : null;

    spawnTitleEmbers();
    paintSculptedStatues();
    bindGlobalEvents();
    renderClassCards();
    updateContinueButton();
    resizeOverlayCanvas();
  }

  function spawnTitleEmbers() {
    const host = document.getElementById('title-embers');
    if (!host) return;
    let html = '';
    for (let i = 0; i < 28; i++) {
      const left = Math.random() * 100;
      const dur = 5 + Math.random() * 8;
      const delay = -Math.random() * 12;
      const size = 2 + Math.random() * 3.5;
      html += `<span class="ember-dot" style="left:${left.toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;animation-duration:${dur.toFixed(1)}s;animation-delay:${delay.toFixed(1)}s"></span>`;
    }
    host.innerHTML = html;
  }

  function updateContinueButton() {
    if (!els.btnContinue) return;
    const hasSave = !!(SOA.Game && typeof SOA.Game.hasSave === 'function' && SOA.Game.hasSave());
    els.btnContinue.classList.toggle('hidden', !hasSave);
  }

  function renderClassCards() {
    if (!els.classCards) return;
    const selected = SOA.State.previewClass || 'warrior';
    const order = ['warrior', 'archer', 'mage'];
    els.classCards.innerHTML = order.map(id => {
      const cls = SOA.CLASSES[id];
      if (!cls) return '';
      const bs = cls.baseStats;
      const skillsHtml = cls.skills.map((sk, idx) =>
        `<div class="class-skill-mini" title="${escapeHtml(sk.name + ' (' + getSkillKeyLabel(idx, sk) + ')')}">
          <img src="${getSkillIconSrc(sk.id)}" alt="${escapeHtml(sk.name)}" />
        </div>`
      ).join('');
      return `
        <div class="class-card ${selected === id ? 'selected' : ''}" data-class-id="${id}" style="--card-accent:${cls.accentColor}">
          <div class="class-card-head">
            <span class="class-card-name">${escapeHtml(cls.name)}</span>
            <span class="class-card-title">${escapeHtml(cls.title)}</span>
          </div>
          <div class="class-card-lore">${escapeHtml(cls.lore)}</div>
          <div class="class-stats-row">
            <div class="class-stat-pill"><span>HP</span><span>${bs.maxHp}</span></div>
            <div class="class-stat-pill"><span>MP</span><span>${bs.maxMp}</span></div>
            <div class="class-stat-pill"><span>STR</span><span>${bs.str}</span></div>
            <div class="class-stat-pill"><span>DEX</span><span>${bs.dex}</span></div>
            <div class="class-stat-pill"><span>INT</span><span>${bs.int}</span></div>
            <div class="class-stat-pill"><span>VIT</span><span>${bs.vit}</span></div>
          </div>
          <div class="class-skill-previews">${skillsHtml}</div>
        </div>
      `;
    }).join('');
  }

  function resizeOverlayCanvas() {
    if (!overlayCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (overlayCanvas.width !== Math.round(w * dpr) || overlayCanvas.height !== Math.round(h * dpr)) {
      overlayCanvas.width = Math.round(w * dpr);
      overlayCanvas.height = Math.round(h * dpr);
      if (overlayCtx) overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  // --------------------------------------------------------------------------
  // Global Event Binding (Stop Propagation so UI clicks never attack/move)
  // --------------------------------------------------------------------------
  function bindGlobalEvents() {
    window.addEventListener('resize', resizeOverlayCanvas);

    // Track pointer position & whether hovering over interactive UI
    window.addEventListener('pointermove', (e) => {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      pointerOverUI = checkPointerOverUI(e.target);

      // Check loot nameplate hover when not over modal/HUD
      if (!pointerOverUI && SOA.State.mode === 'playing' && !SOA.State.activeModal) {
        const hit = hitTestLootLabel(e.clientX, e.clientY);
        if (hit && hit.loot && hit.loot.item) {
          showItemTooltip(hit.loot.item, e.clientX, e.clientY, {
            hint: 'Click to Pick Up',
            source: 'worldLoot',
            lootRef: hit.loot
          });
          return;
        } else if (currentTooltipData && currentTooltipData.source === 'worldLoot') {
          hideTooltip();
        }
      } else if (currentTooltipData && currentTooltipData.source === 'worldLoot') {
        hideTooltip();
      }

      // Update tooltip position if visible
      if (currentTooltipData && tooltipEl && !tooltipEl.classList.contains('hidden')) {
        positionTooltip(e.clientX, e.clientY);
      }
    }, true);

    // Clear tooltips immediately when pointer leaves viewport or window loses focus
    window.addEventListener('blur', () => hideTooltip());
    document.addEventListener('mouseleave', () => hideTooltip());
    window.addEventListener('pointerleave', () => hideTooltip());
    window.addEventListener('pointercancel', () => hideTooltip());

    // Capture-phase Escape clear so tooltips vanish on the very first Escape
    // even if combat key handler stops immediate propagation
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideTooltip();
      }
    }, true);

    // Allow clicking directly on world-space Diablo loot nameplates!
    window.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (SOA.State.mode !== 'playing' || SOA.State.activeModal) return;
      if (checkPointerOverUI(e.target)) return;
      const hit = hitTestLootLabel(e.clientX, e.clientY);
      if (hit && hit.loot) {
        e.stopPropagation();
        e.preventDefault();
        playClick();
        callGame('pickupLoot', hit.loot);
        hideTooltip();
      }
    }, true);

    // Stop click/pointer propagation on interactive HUD containers
    const stopPropIds = ['hud-bottom', 'minimap-wrap', 'title-screen', 'modal-backdrop', 'status-overlay'];
    stopPropIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('mousedown', (e) => {
        if (e.target.closest('button, input, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card, .control-hint-strip')) {
          e.stopPropagation();
        }
      });
      el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, input, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card, .control-hint-strip')) {
          e.stopPropagation();
        }
      });
      el.addEventListener('click', (e) => {
        if (e.target.closest('button, input, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card, .control-hint-strip')) {
          e.stopPropagation();
        }
      });
      el.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.modal-window, .item-slot, .equip-slot, .hud-bar-assembly')) {
          e.preventDefault();
          e.stopPropagation();
        }
      });
    });

    // Title screen interactions (clicking any class card smoothly steps that hero forward around the campfire)
    if (els.classCards) {
      els.classCards.addEventListener('click', (e) => {
        const card = e.target.closest('.class-card');
        if (!card) return;
        e.stopPropagation();
        const cid = card.getAttribute('data-class-id');
        if (cid && SOA.CLASSES[cid]) {
          playClick();
          SOA.State.previewClass = cid;
          callGame('selectPreviewClass', cid);
          if (SOA.Events && SOA.Events.emit) SOA.Events.emit('preview_class_change', cid);
          renderClassCards();
        }
      });
    }

    if (els.btnEnter) {
      els.btnEnter.addEventListener('click', (e) => {
        e.stopPropagation();
        playClick();
        const cid = SOA.State.previewClass || 'warrior';
        callGame('startNewGame', cid);
      });
    }

    if (els.btnContinue) {
      els.btnContinue.addEventListener('click', (e) => {
        e.stopPropagation();
        playClick();
        callGame('loadGame');
      });
    }

    // Minimap click opens Waypoint Map
    if (els.minimapFrame) {
      els.minimapFrame.addEventListener('click', (e) => {
        e.stopPropagation();
        playClick();
        if (SOA.State.activeModal === 'waypoints') closeModal();
        else openModal('waypoints');
      });
    }

    // Quick Menu Buttons (bind directly on #hud-bottom so stopPropagation never swallows clicks)
    const hudBottomEl = document.getElementById('hud-bottom');
    if (hudBottomEl) {
      hudBottomEl.addEventListener('click', (e) => {
        const qbtn = e.target.closest('.qmenu-btn[data-modal]');
        if (qbtn) {
          e.stopPropagation();
          playClick();
          const m = qbtn.getAttribute('data-modal');
          if (SOA.State.activeModal === m) closeModal();
          else openModal(m);
        }
      });
    }

    if (els.btnPortal) {
      els.btnPortal.addEventListener('click', (e) => {
        e.stopPropagation();
        playClick();
        callGame('openTownPortal');
      });
    }

    if (els.btnMute) {
      els.btnMute.addEventListener('click', (e) => {
        e.stopPropagation();
        if (SOA.Audio) {
          const next = !SOA.Audio.isMuted();
          SOA.Audio.setMuted(next);
          els.btnMute.textContent = next ? '🔇' : '🔊';
          if (!next) playClick();
        }
      });
    }

    if (els.btnDismissHints) {
      els.btnDismissHints.addEventListener('click', (e) => {
        e.stopPropagation();
        playClick();
        getSettings().showControlHints = false;
        persistSettings();
        updateControlHintStrip();
      });
    }

    // Clicking dark modal backdrop outside window closes modal
    if (els.modalBackdrop) {
      els.modalBackdrop.addEventListener('click', (e) => {
        if (e.target === els.modalBackdrop) {
          e.stopPropagation();
          playClick();
          closeModal();
        }
      });
    }

    // Delegate modal actions, right-clicks, sliders & hovers
    if (els.modalWindow) {
      els.modalWindow.addEventListener('click', handleModalClick);
      els.modalWindow.addEventListener('contextmenu', handleModalRightClick);
      els.modalWindow.addEventListener('input', handleModalInput);
      els.modalWindow.addEventListener('mousemove', handleModalHover);
      els.modalWindow.addEventListener('mouseleave', () => {
        clearSlotHighlight();
        hideTooltip();
      });
    }

    // Skill bar & Belt bar interactions
    if (els.skillBar) {
      els.skillBar.addEventListener('click', (e) => {
        const slot = e.target.closest('.skill-slot');
        if (!slot) return;
        e.stopPropagation();
        playClick();
        if (slot.hasAttribute('data-dodge')) {
          if (SOA.Game && typeof SOA.Game.dodge === 'function') SOA.Game.dodge();
          else if (SOA.Game && typeof SOA.Game.useDodge === 'function') SOA.Game.useDodge();
          return;
        }
        const idx = parseInt(slot.getAttribute('data-skill-idx'), 10);
        if (!isNaN(idx)) callGame('useSkill', idx);
      });
      els.skillBar.addEventListener('mousemove', (e) => {
        const slot = e.target.closest('.skill-slot');
        if (!slot) return hideTooltip();
        const p = SOA.State.player;
        if (!p) return;
        if (slot.hasAttribute('data-dodge')) {
          showSimpleTooltip('Dodge Roll', 'Space • Mobility', '#90d5ff', 'Swiftly evade incoming blows and projectiles with brief invulnerability.', e.clientX, e.clientY);
          return;
        }
        const idx = parseInt(slot.getAttribute('data-skill-idx'), 10);
        const cls = SOA.CLASSES[p.classId];
        const sk = cls && cls.skills && cls.skills[idx];
        if (sk) showSkillTooltip(sk, p, idx, e.clientX, e.clientY);
      });
      els.skillBar.addEventListener('mouseleave', () => hideTooltip());
    }

    if (els.beltBar) {
      els.beltBar.addEventListener('click', (e) => {
        const slot = e.target.closest('.belt-slot');
        if (!slot) return;
        e.stopPropagation();
        const idx = parseInt(slot.getAttribute('data-belt-idx'), 10);
        if (!isNaN(idx)) {
          playClick();
          callGame('useBeltSlot', idx);
        }
      });
      els.beltBar.addEventListener('mousemove', (e) => {
        const slot = e.target.closest('.belt-slot');
        if (!slot) return hideTooltip();
        const idx = parseInt(slot.getAttribute('data-belt-idx'), 10);
        const item = getBelt(SOA.State.player)[idx];
        if (item) showItemTooltip(item, e.clientX, e.clientY, { hint: `Press [${idx + 1}] or Click to Use` });
        else showSimpleTooltip(`Belt Slot ${idx + 1}`, 'Empty', '#8a7f6d', 'Pick up or buy potions and elixirs to fill your belt.', e.clientX, e.clientY);
      });
      els.beltBar.addEventListener('mouseleave', () => hideTooltip());
    }

    // Death / Victory overlay buttons
    if (els.statusOverlay) {
      els.statusOverlay.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-status-action]');
        if (!btn) return;
        e.stopPropagation();
        playClick();
        const act = btn.getAttribute('data-status-action');
        if (act === 'resurrect') callGame('resurrectInTown');
        else if (act === 'continue') {
          SOA.State.mode = 'playing';
          showScreen('playing');
        } else if (act === 'title') {
          SOA.State.mode = 'title';
          closeModal();
          showScreen('title');
          updateContinueButton();
        }
      });
    }

    // Keyboard shortcuts (? / F1 toggles Controls & Settings; Esc closes modals)
    window.addEventListener('keydown', (e) => {
      if (SOA.State.mode !== 'playing') return;
      if (e.key === '?' || e.code === 'F1') {
        e.preventDefault();
        playClick();
        if (SOA.State.activeModal === 'controls') closeModal();
        else openModal('controls');
        return;
      }
      if (e.key === 'Escape') {
        hideTooltip();
        if (SOA.State.activeModal) {
          playClick();
          closeModal();
        }
      }
    });

    // Listen to SOA.Events for dynamic banners & refreshes
    if (SOA.Events && SOA.Events.on) {
      SOA.Events.on('toast', (d) => {
        if (!d) return;
        const title = d.title || d.text;
        if (!title) return;
        if (activeBossPhaseTitle && performance.now() < activeBossPhaseUntil) {
          if (String(title).toUpperCase().includes(activeBossPhaseTitle)) return;
        }
        showToast(title, d.subtitle || '', d.color || '#e4c475');
      });
      SOA.Events.on('areaEnter', (d) => {
        if (d && d.name) showToast(d.name, d.subtitle || '', d.color || getBiomeColor(d.biomeId), { isZone: true });
      });
      SOA.Events.on('zone_change', (d) => {
        hideTooltip();
        if (!d) return;
        const fMeta = SOA.FLOOR_LIST[d.floor];
        const bMeta = SOA.BIOMES[d.biomeId];
        if (fMeta) showToast(fMeta.name, (bMeta && bMeta.subtitle) || '', getBiomeColor(d.biomeId), { isZone: true });
        refreshModal();
      });
      SOA.Events.on('ui_refresh', () => {
        refreshModal();
        updateControlHintStrip();
      });
      SOA.Events.on('settings_changed', () => {
        rebuildSkillBar();
        updateControlHintStrip();
        refreshModal();
      });
      SOA.Events.on('modal_change', (m) => {
        if (m) openModal(m);
        else closeModal();
      });
      SOA.Events.on('pause_change', (paused) => {
        if (paused && SOA.State.mode === 'playing' && !SOA.State.activeModal) {
          openModal('controls');
        } else if (!paused && SOA.State.activeModal === 'controls') {
          closeModal();
        }
      });
      SOA.Events.on('game_started', () => {
        hideTooltip();
        showScreen('playing');
      });
      SOA.Events.on('player_dead', () => {
        hideTooltip();
        showScreen('dead');
      });
      SOA.Events.on('victory', () => showScreen('victory'));
      SOA.Events.on('levelUp', (d) => {
        const lv = (d && d.level) || (SOA.State.player && SOA.State.player.level) || '';
        showToast(`Level ${lv} Reached!`, 'Attribute & Skill points gained — Press [K]', '#ffe066');
        refreshModal();
      });
      SOA.Events.on('legendaryDrop', (d) => {
        const name = (d && d.item && d.item.name) || (d && d.name) || 'Legendary Relic';
        showToast('Legendary Drop!', name, '#ff7b1c');
      });
      SOA.Events.on('questComplete', (d) => {
        const title = (d && d.title) || 'Quest Complete';
        showToast('Quest Completed!', `${title} — Press [J] to claim`, '#ffd447');
        refreshModal();
      });
      SOA.Events.on('bossSpawn', (d) => {
        const name = (d && d.name) || 'Dread Boss';
        showToast(name, d && d.subtitle ? d.subtitle : 'A champion rises from the ash', '#ff5436');
      });
      SOA.Events.on('boss_phase', (d) => {
        if (!d) return;
        const pTitle = d.title || `Phase ${d.phase || 2}`;
        const sub = d.subtitle ? `${d.name || 'Boss'} — ${d.subtitle}` : (d.name || 'Boss');
        showBossPhaseBanner(pTitle, sub, d.color || '#ffb84d');
      });
      SOA.Events.on('boss_stagger', (d) => {
        showToast('POISE BROKEN!', `${(d && d.name) || 'Boss'} staggered — 1.6× Critical Riposte Damage!`, '#ffe066');
      });
      SOA.Events.on('inventoryChanged', () => refreshModal());
    }
  }

  function checkPointerOverUI(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (SOA.State.mode === 'title' || SOA.State.mode === 'dead' || SOA.State.mode === 'victory') return true;
    if (SOA.State.activeModal) return true;
    return !!target.closest('.hud-bar-assembly, .control-hint-strip, #minimap-wrap, .modal-window, #status-overlay, #title-screen');
  }

  function hitTestLootLabel(mx, my) {
    for (let i = lootLabelRects.length - 1; i >= 0; i--) {
      const r = lootLabelRects[i];
      if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // Screen Mode Switching
  // --------------------------------------------------------------------------
  function showScreen(mode) {
    const m = mode || SOA.State.mode || 'title';
    if (els.titleScreen) els.titleScreen.classList.toggle('hidden', m !== 'title');
    if (els.hudRoot) els.hudRoot.classList.toggle('hidden', m === 'title');

    if (m === 'title') {
      updateContinueButton();
      renderClassCards();
      hideTooltip();
      if (els.statusOverlay) els.statusOverlay.classList.add('hidden');
      if (els.modalBackdrop) els.modalBackdrop.classList.add('hidden');
      return;
    }

    if (m === 'dead' || m === 'victory') {
      renderStatusOverlay(m);
      if (els.statusOverlay) els.statusOverlay.classList.remove('hidden');
      hideTooltip();
    } else {
      if (els.statusOverlay) els.statusOverlay.classList.add('hidden');
    }

    if (m === 'playing') {
      rebuildSkillBar();
      updateHUD();
      updateControlHintStrip();
    } else {
      updateControlHintStrip();
    }
  }

  function renderStatusOverlay(kind) {
    if (!els.statusOverlay) return;
    const p = SOA.State.player;
    const fInfo = getFloorInfo(SOA.State.floor || 0);
    const kills = (p && (p.kills || p.enemiesSlain)) || 0;
    const lvl = (p && p.level) || 1;

    if (kind === 'dead') {
      els.statusOverlay.innerHTML = `
        <div class="status-card gothic-panel" style="border-color:#9e241b">
          <div class="status-title-dead">You Died</div>
          <p style="color:#c9b8a3;font-size:13px">Your flame flickers out in <strong style="color:#f5d9a8">${escapeHtml(fInfo.name)}</strong>. The Sanctum awaits your return.</p>
          <div class="status-summary">
            <div class="status-stat"><strong>${lvl}</strong><span>Level</span></div>
            <div class="status-stat"><strong>F${SOA.State.floor || 0}</strong><span>Floor</span></div>
            <div class="status-stat"><strong>${formatNum(kills)}</strong><span>Slain</span></div>
          </div>
          <div style="display:flex;gap:12px;margin-top:6px">
            <button class="gothic-btn gothic-btn-primary" data-status-action="resurrect">Resurrect in Oakhaven</button>
          </div>
        </div>`;
    } else {
      els.statusOverlay.innerHTML = `
        <div class="status-card gothic-panel" style="border-color:#e4c475">
          <div class="status-title-victory">Victory!</div>
          <p style="color:#e6d8be;font-size:13.5px">Azrael, Lord of Ash, has been cast back into the abyss. The realm breathes once more — yet deeper treasures still call to the brave.</p>
          <div class="status-summary">
            <div class="status-stat"><strong>${lvl}</strong><span>Level</span></div>
            <div class="status-stat"><strong>${formatNum(getPlayerGold(p))}</strong><span>Gold</span></div>
            <div class="status-stat"><strong>${formatNum(kills)}</strong><span>Slain</span></div>
          </div>
          <div style="display:flex;gap:12px;margin-top:6px;flex-wrap:wrap;justify-content:center">
            <button class="gothic-btn gothic-btn-primary" data-status-action="continue">Continue Exploring</button>
            <button class="gothic-btn" data-status-action="title">Return to Title</button>
          </div>
        </div>`;
    }
  }

  // --------------------------------------------------------------------------
  // Toasts / Area Banners (Deduplicated & Hidden Under Open Modals)
  // --------------------------------------------------------------------------
  const recentToasts = Object.create(null);

  function isBossEncounterActive() {
    const boss = SOA.State && SOA.State.bossActive;
    const bossAlive = !!(boss && !boss.dead && (boss.hp === undefined || boss.hp > 0));
    const barShowsBoss = !!(els.targetWrap && !els.targetWrap.classList.contains('hidden') && els.targetWrap.classList.contains('is-boss'));
    return bossAlive || barShowsBoss;
  }

  function purgeZoneToasts() {
    if (!toastContainer) return;
    const staleZones = toastContainer.querySelectorAll('.soa-toast.is-zone');
    for (let i = 0; i < staleZones.length; i++) {
      const z = staleZones[i];
      if (z.parentNode) z.parentNode.removeChild(z);
    }
    const keys = Object.keys(recentToasts);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const rec = recentToasts[k];
      if (!rec || k.indexOf('zone:') === 0 || (rec.el && rec.el.classList && rec.el.classList.contains('is-zone'))) {
        delete recentToasts[k];
      }
    }
  }

  // Called every frame while the Boss HP bar is on screen: any zone banner still
  // lingering from floor entry collapses into the tiny single-line whisper, and
  // any earlier compact whispers / boss-clear lane offset is cleaned up afterwards.
  function collapseZoneToastsForBoss() {
    if (!toastContainer) return;
    const zones = toastContainer.querySelectorAll('.soa-toast.is-zone');
    if (!zones.length) return;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const sub = z.querySelector('.soa-toast-sub');
      if (sub && sub.parentNode) sub.parentNode.removeChild(sub);
      if (!z.classList.contains('boss-compact')) {
        z.classList.add('boss-compact');
        z.style.animation = 'none';
        void z.offsetWidth;
        z.style.animation = '';
      }
    }
    toastContainer.classList.add('boss-clear');
  }

  function clearBossCompactToasts() {
    if (!toastContainer) return;
    const compact = toastContainer.querySelectorAll('.soa-toast.boss-compact');
    for (let i = 0; i < compact.length; i++) {
      if (compact[i].parentNode) compact[i].parentNode.removeChild(compact[i]);
    }
    toastContainer.classList.remove('boss-clear');
  }

  function showToast(title, subtitle, color, opts) {
    if (!toastContainer || !title) return;
    const isZone = !!(opts && opts.isZone);
    const bossActive = isBossEncounterActive();
    const compactBossZone = isZone && bossActive;

    // Zone banners are strictly single-instance: wipe every previous zone banner
    // and its dedupe entry BEFORE adding the new one, so teleporting / descending
    // can never stack OAKHAVEN ENCAMPMENT above the new area name.
    if (isZone) purgeZoneToasts();

    const key = (isZone ? 'zone:' : '') + String(title).trim().toLowerCase();
    const now = performance.now();
    const prev = recentToasts[key];

    if (prev && now - prev.time < 1500 && prev.el && prev.el.parentNode) {
      if (color) prev.el.style.setProperty('--toast-color', color);
      const subEl = prev.el.querySelector('.soa-toast-sub');
      if (subtitle) {
        if (subEl) subEl.textContent = subtitle;
        else {
          const s = document.createElement('div');
          s.className = 'soa-toast-sub';
          s.textContent = subtitle;
          prev.el.appendChild(s);
        }
      }
      prev.time = now;
      return;
    }

    const div = document.createElement('div');
    div.className = 'soa-toast' + (isZone ? ' is-zone' : '') + (compactBossZone ? ' boss-compact' : '');
    if (color) div.style.setProperty('--toast-color', color);
    const showSubtitle = !!subtitle && !compactBossZone;
    div.innerHTML = `
      <div class="soa-toast-title">${escapeHtml(title)}</div>
      ${showSubtitle ? `<div class="soa-toast-sub">${escapeHtml(subtitle)}</div>` : ''}
    `;

    if (compactBossZone) {
      // Boss framing clearance: clear the lane under the Boss HP bar completely so
      // only one tiny single-line zone whisper remains — the boss silhouette stays 100% unobstructed.
      while (toastContainer.firstChild) toastContainer.removeChild(toastContainer.firstChild);
      toastContainer.classList.add('boss-clear');
    } else {
      // Keep at most 2 stacked banners (and never more than 1 zone banner)
      while (toastContainer.children.length >= 2) {
        toastContainer.removeChild(toastContainer.firstChild);
      }
    }
    toastContainer.appendChild(div);
    recentToasts[key] = { time: now, el: div };
    const lifeMs = compactBossZone ? 1600 : 2450;
    setTimeout(() => {
      if (div.parentNode) div.parentNode.removeChild(div);
      if (recentToasts[key] && recentToasts[key].el === div) delete recentToasts[key];
      if (toastContainer && toastContainer.classList.contains('boss-clear') && !toastContainer.querySelector('.soa-toast.boss-compact')) {
        toastContainer.classList.remove('boss-clear');
      }
    }, lifeMs);
  }

  let bossPhaseTimerId = null;
  let activeBossPhaseTitle = '';
  let activeBossPhaseUntil = 0;

  function showBossPhaseBanner(title, subtitle, color) {
    if (!title) return;
    activeBossPhaseTitle = String(title).trim().toUpperCase();
    activeBossPhaseUntil = performance.now() + 3400;
    if (!els.bossPhaseBanner || !els.bpbTitle) {
      showToast(title, subtitle, color);
      return;
    }
    const el = els.bossPhaseBanner;
    el.style.setProperty('--bpb-color', color || '#ff9c38');
    els.bpbTitle.textContent = title;
    if (els.bpbSub) {
      els.bpbSub.textContent = subtitle || '';
      els.bpbSub.classList.toggle('hidden', !subtitle);
    }
    el.classList.remove('hidden', 'is-active');
    void el.offsetWidth;
    el.classList.add('is-active');
    if (bossPhaseTimerId) clearTimeout(bossPhaseTimerId);
    bossPhaseTimerId = setTimeout(() => {
      el.classList.remove('is-active');
      el.classList.add('hidden');
      bossPhaseTimerId = null;
    }, 3250);
  }

  // --------------------------------------------------------------------------
  // Modal Open / Close / Refresh
  // --------------------------------------------------------------------------
  function openModal(name) {
    if (!name || SOA.State.mode === 'title') return;
    hideTooltip();
    SOA.State.activeModal = name;
    lastModalRendered = null;
    if (els.modalBackdrop) els.modalBackdrop.classList.remove('hidden');
    if (toastContainer) toastContainer.classList.add('dimmed-by-modal');
    renderModal(name);
    syncQuickMenuActive();
    updateControlHintStrip();
  }

  function closeModal() {
    SOA.State.activeModal = null;
    if (SOA.State.paused) SOA.State.paused = false;
    lastModalRendered = null;
    if (els.modalBackdrop) els.modalBackdrop.classList.add('hidden');
    if (toastContainer) toastContainer.classList.remove('dimmed-by-modal');
    clearSlotHighlight();
    hideTooltip();
    syncQuickMenuActive();
    updateControlHintStrip();
  }

  function refreshModal() {
    if (SOA.State.activeModal) {
      renderModal(SOA.State.activeModal);
    }
  }

  function syncQuickMenuActive() {
    const m = SOA.State.activeModal;
    document.querySelectorAll('.qmenu-btn[data-modal]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-modal') === m);
    });
  }

  // --------------------------------------------------------------------------
  // Render Specific Gothic Modals
  // --------------------------------------------------------------------------
  function renderModal(name) {
    if (!els.modalWindow) return;
    const p = SOA.State.player;
    if (!p && name !== 'controls' && name !== 'waypoints') return;

    els.modalWindow.classList.remove('modal-wide', 'modal-narrow', 'modal-controls');
    if (name === 'inventory' || name === 'skills' || name === 'stash' || name === 'controls') els.modalWindow.classList.add('modal-wide');
    else if (name === 'waypoints' || name === 'quests') els.modalWindow.classList.add('modal-narrow');
    if (name === 'controls') els.modalWindow.classList.add('modal-controls');

    if (name === 'inventory') els.modalWindow.innerHTML = buildInventoryHTML(p);
    else if (name === 'skills') els.modalWindow.innerHTML = buildSkillsHTML(p);
    else if (name === 'blacksmith') els.modalWindow.innerHTML = buildBlacksmithHTML(p);
    else if (name === 'apothecary') els.modalWindow.innerHTML = buildApothecaryHTML(p);
    else if (name === 'quests') els.modalWindow.innerHTML = buildQuestsHTML();
    else if (name === 'stash') els.modalWindow.innerHTML = buildStashHTML(p);
    else if (name === 'waypoints') els.modalWindow.innerHTML = buildWaypointsHTML();
    else if (name === 'controls') els.modalWindow.innerHTML = buildControlsHTML();

    lastModalRendered = name;
  }

  function modalHeader(title, subtitle) {
    return `
      <div class="modal-header">
        <div style="display:flex;align-items:baseline;flex-wrap:wrap">
          <span class="modal-title">${escapeHtml(title)}</span>
          ${subtitle ? `<span class="modal-subtitle">${escapeHtml(subtitle)}</span>` : ''}
        </div>
        <button class="modal-close" data-action="close-modal" title="Close (Esc)">✕</button>
      </div>`;
  }

  function renderItemSlotInner(item) {
    if (!item) return '';
    const src = getItemIconSrc(item);
    return `
      <img src="${src}" alt="${escapeHtml(item.name)}" />
      ${item.temper > 0 ? `<span class="item-temper-tag">+${item.temper}</span>` : ''}
      ${item.qty > 1 ? `<span class="item-stack-tag">${item.qty}</span>` : ''}
    `;
  }

  function isSalvageableItem(item) {
    if (!item) return false;
    if (item.slot === 'consumable' || item.type === 'consumable' || item.isConsumable) return false;
    const sub = String(item.subtype || '');
    if (sub.indexOf('potion') !== -1 || sub.indexOf('elixir') !== -1 || sub === 'portal_scroll') return false;
    return item.rarity === 'common' || item.rarity === 'magic';
  }

  function buildBackpackGridHTML(inv, actionType, emptyCount) {
    const total = Math.max(28, emptyCount || 28);
    let cells = '';
    for (let i = 0; i < total; i++) {
      const it = inv[i] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : 'empty-slot';
      cells += `<div class="item-slot ${rCls}" data-action="${it ? actionType : ''}" data-inv-idx="${i}" data-item-id="${it && it.id ? escapeHtml(it.id) : ''}" data-item-source="inventory">${it ? renderItemSlotInner(it) : ''}</div>`;
    }
    return `<div class="inv-grid">${cells}</div>`;
  }

  function buildInventoryHTML(p) {
    const cls = SOA.CLASSES[p.classId] || SOA.CLASSES.warrior;
    const c = p.computed || {};
    const inv = getInventory(p);
    const eq = p.equipped || {};

    const slotsHtml = SOA.SLOTS.map(slot => {
      const it = eq[slot] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : '';
      const emptyInner = `${SLOT_SILHOUETTES[slot] || ''}<span class="equip-slot-label">${escapeHtml(SOA.SLOT_LABELS[slot] || slot)}</span>`;
      return `
        <div class="equip-slot ${rCls}" data-slot="${slot}" data-action="${it ? 'unequip' : ''}" data-item-source="equipped">
          ${it ? renderItemSlotInner(it) : emptyInner}
        </div>`;
    }).join('');

    const salvageCount = inv.filter(isSalvageableItem).length;

    return `
      ${modalHeader('Inventory & Gear', `${cls.name} • Level ${p.level || 1}`)}
      <div class="modal-body">
        <div class="modal-cols-2">
          <div>
            <div class="section-heading"><span>Equipment</span><span style="font-size:10px;color:#9c907b">Click / Right-Click to Unequip</span></div>
            <div class="paperdoll-stage">
              ${PAPERDOLL_EMBLEMS[p.classId] || PAPERDOLL_EMBLEMS.warrior}
              ${slotsHtml}
            </div>
            <div class="stat-summary-grid">
              <div class="stat-line"><span>Damage</span><span>${c.dmgMin || 0}–${c.dmgMax || 0}</span></div>
              <div class="stat-line"><span>Armor</span><span>${c.armor || 0}</span></div>
              <div class="stat-line"><span>Crit Chance</span><span>${Math.round(c.critChance || 0)}%</span></div>
              <div class="stat-line"><span>Crit Dmg</span><span>${Math.round(c.critDmg || 150)}%</span></div>
              <div class="stat-line"><span>Atk Speed</span><span>${(c.atkSpeed || 0) >= 0 ? '+' : ''}${Math.round(c.atkSpeed || 0)}%</span></div>
              <div class="stat-line"><span>Lifesteal</span><span>${Math.round(c.lifesteal || 0)}%</span></div>
            </div>
          </div>
          <div>
            <div class="section-heading"><span>Backpack (${inv.length}/28)</span><span style="font-size:10px;color:#9c907b">Click / Right-Click Equip • Shift+Click Drop</span></div>
            ${buildBackpackGridHTML(inv, 'equip-inv', 28)}
            <div class="inv-footer">
              <div style="display:flex;gap:12px;font-family:var(--font-num);font-size:13px">
                <span class="currency-gold">◆ ${formatNum(getPlayerGold(p))} Gold</span>
                <span class="currency-shards">✧ ${formatNum(getPlayerShards(p))} Shards</span>
              </div>
              <button class="gothic-btn gothic-btn-sm" data-action="salvage-commons" ${salvageCount === 0 ? 'disabled' : ''}>
                Salvage Common/Magic (${salvageCount})
              </button>
            </div>
          </div>
        </div>
      </div>`;
  }

  function buildSkillsHTML(p) {
    const cls = SOA.CLASSES[p.classId] || SOA.CLASSES.warrior;
    const ba = p.baseAttrs || cls.baseStats;
    const c = p.computed || {};
    const ap = p.attrPoints || 0;
    const sp = p.skillPoints || 0;
    const pp = p.passivePoints != null ? p.passivePoints : sp;

    const attrs = [
      { key: 'str', label: 'STR', desc: 'Melee power & Armor', val: c.str != null ? c.str : ba.str },
      { key: 'dex', label: 'DEX', desc: 'Ranged power & Crit Chance', val: c.dex != null ? c.dex : ba.dex },
      { key: 'int', label: 'INT', desc: 'Spell power & Max Mana', val: c.int != null ? c.int : ba.int },
      { key: 'vit', label: 'VIT', desc: '+9 Max Health per point', val: c.vit != null ? c.vit : ba.vit }
    ];

    const attrHtml = attrs.map(a => `
      <div class="attr-card">
        <div class="attr-info"><strong>${a.label}</strong><span>${a.desc}</span></div>
        <div class="attr-controls">
          <span class="attr-val">${Math.round(a.val || 0)}</span>
          <button class="plus-btn" data-action="spend-attr" data-attr="${a.key}" ${ap > 0 ? '' : 'disabled'} title="Spend Attribute Point">+</button>
        </div>
      </div>`).join('');

    const skillsHtml = cls.skills.map((sk, idx) => {
      const rank = getSkillRank(p, sk.id);
      const scalePct = Math.round((rank - 1) * 18);
      const canUp = sp > 0 && rank < 5;
      const keyLbl = getSkillKeyLabel(idx, sk);
      return `
        <div class="skill-upgrade-card">
          <div class="skill-upgrade-icon"><img src="${getSkillIconSrc(sk.id)}" alt="${escapeHtml(sk.name)}" /><span class="skill-key">${escapeHtml(keyLbl)}</span></div>
          <div class="skill-upgrade-body">
            <div class="skill-upgrade-title">
              <strong>${escapeHtml(sk.name)}</strong>
              <span class="skill-upgrade-rank">Rank ${rank}/5 ${scalePct > 0 ? `(+${scalePct}%)` : ''}</span>
            </div>
            <div class="skill-upgrade-desc">${escapeHtml(sk.desc)} <span style="color:#7ab6ff">[${sk.mana} MP • ${sk.cd}s CD]</span></div>
          </div>
          <button class="plus-btn" data-action="upgrade-skill" data-skill-id="${sk.id}" ${canUp ? '' : 'disabled'} title="Upgrade Skill Rank">+</button>
        </div>`;
    }).join('');

    const passivesHtml = cls.passives.map(pa => {
      const rank = getPassiveRank(p, pa.id);
      const canUp = pp > 0 && rank < (pa.maxRank || 5);
      return `
        <div class="passive-card">
          <div class="skill-upgrade-body">
            <div class="skill-upgrade-title">
              <strong style="color:#e8cd8b">${escapeHtml(pa.name)}</strong>
              <span class="skill-upgrade-rank">Rank ${rank}/${pa.maxRank || 5}</span>
            </div>
            <div class="skill-upgrade-desc">${escapeHtml(pa.desc)}</div>
          </div>
          <button class="plus-btn" data-action="upgrade-passive" data-passive-id="${pa.id}" ${canUp ? '' : 'disabled'} title="Upgrade Mastery">+</button>
        </div>`;
    }).join('');

    return `
      ${modalHeader('Character & Skills', `${cls.title} • Level ${p.level || 1}`)}
      <div class="modal-body">
        <div class="modal-cols-2">
          <div>
            <div class="section-heading"><span>Attributes</span><span style="color:#ffd966">${ap} Unspent</span></div>
            ${attrHtml}
            <div class="section-heading" style="margin-top:12px"><span>Combat Ratings</span></div>
            <div class="stat-summary-grid">
              <div class="stat-line"><span>Damage</span><span>${c.dmgMin || 0}–${c.dmgMax || 0}</span></div>
              <div class="stat-line"><span>Armor</span><span>${c.armor || 0}</span></div>
              <div class="stat-line"><span>Max Life</span><span>${formatNum(p.maxHp || c.maxHp)}</span></div>
              <div class="stat-line"><span>Max Mana</span><span>${formatNum(p.maxMp || c.maxMp)}</span></div>
              <div class="stat-line"><span>Crit Chance</span><span>${Math.round(c.critChance || 0)}%</span></div>
              <div class="stat-line"><span>Crit Damage</span><span>${Math.round(c.critDmg || 150)}%</span></div>
              <div class="stat-line"><span>Attack Speed</span><span>${Math.round(c.atkSpeed || 0)}%</span></div>
              <div class="stat-line"><span>Move Speed</span><span>${Math.round(c.moveSpeed || 0)}%</span></div>
              <div class="stat-line"><span>Lifesteal</span><span>${Math.round(c.lifesteal || 0)}%</span></div>
              <div class="stat-line"><span>CDR</span><span>${Math.round(c.cdr || 0)}%</span></div>
              <div class="stat-line"><span>Spell Dmg</span><span>+${Math.round(c.spellDmg || 0)}%</span></div>
              <div class="stat-line"><span>Magic Find</span><span>+${Math.round(c.magicFind || 0)}%</span></div>
              <div class="stat-line"><span>Gold Find</span><span>+${Math.round(c.goldFind || 0)}%</span></div>
              <div class="stat-line"><span>Mana Regen</span><span>${(c.manaRegen || 0).toFixed(1)}/s</span></div>
            </div>
          </div>
          <div>
            <div class="section-heading"><span>Active Skills</span><span style="color:#ffd966">${sp} Skill Pt${sp === 1 ? '' : 's'}</span></div>
            ${skillsHtml}
            <div class="section-heading" style="margin-top:12px"><span>Passive Masteries</span><span style="color:#c9b896">${p.passivePoints != null ? pp + ' Mastery Pts' : 'Uses Skill Pts'}</span></div>
            ${passivesHtml}
          </div>
        </div>
      </div>`;
  }

  function buildBlacksmithHTML(p) {
    const tab = activeSubTab.blacksmith || 'buy';
    const gold = getPlayerGold(p);
    const shards = getPlayerShards(p);
    const stock = (SOA.State.merchantStock && SOA.State.merchantStock.blacksmith) || [];
    const inv = getInventory(p);
    const eq = p.equipped || {};

    let bodyHtml = '';
    if (tab === 'buy') {
      bodyHtml = stock.length === 0
        ? `<p style="color:var(--text-muted)">The forge racks are empty right now. Check back after delving deeper.</p>`
        : `<div class="shop-grid">${stock.map((it, idx) => {
            const rc = (SOA.RARITY[it.rarity] && SOA.RARITY[it.rarity].color) || '#c8c4bc';
            const cost = it.value || 100;
            return `<div class="shop-card" data-action="buy-item" data-merchant="blacksmith" data-shop-idx="${idx}" data-item-source="shop-bs">
              <div class="item-slot rarity-${it.rarity}" style="width:46px;height:46px;flex-shrink:0">${renderItemSlotInner(it)}</div>
              <div class="shop-card-info">
                <div class="shop-card-name" style="color:${rc}">${escapeHtml(it.name)}</div>
                <div class="shop-card-sub">${escapeHtml(SOA.SLOT_LABELS[it.slot] || it.slot)} • Lv.${it.level || 1}</div>
                <div class="shop-card-price" style="color:${gold >= cost ? '#ffd966' : '#ff6b61'}">◆ ${formatNum(cost)} Gold</div>
              </div>
            </div>`;
          }).join('')}</div>`;
    } else if (tab === 'sell') {
      bodyHtml = `
        <div class="section-heading"><span>Click or Right-Click Backpack Items to Sell</span><span style="color:#9c907b">Instant 45% value</span></div>
        ${buildBackpackGridHTML(inv, 'sell-inv', 28)}`;
    } else if (tab === 'temper') {
      const targetSlot = eq[selectedTemperSlot] ? selectedTemperSlot : (SOA.SLOTS.find(s => eq[s]) || 'weapon');
      selectedTemperSlot = targetSlot;
      const item = eq[targetSlot];
      const cost = (SOA.Items && SOA.Items.getTemperCost) ? SOA.Items.getTemperCost(item) : { gold: 150, shards: 1 };
      const atMax = item && (item.temper || 0) >= 10;
      const canAfford = item && !atMax && gold >= cost.gold && shards >= cost.shards;
      const listHtml = SOA.SLOTS.map(s => {
        const it = eq[s];
        if (!it) return '';
        const rc = (SOA.RARITY[it.rarity] && SOA.RARITY[it.rarity].color) || '#c8c4bc';
        return `<div class="shop-card ${targetSlot === s ? 'selected-slot' : ''}" data-action="select-temper-slot" data-slot="${s}" data-item-source="equipped">
          <div class="item-slot rarity-${it.rarity}" style="width:40px;height:40px;flex-shrink:0">${renderItemSlotInner(it)}</div>
          <div class="shop-card-info">
            <div class="shop-card-name" style="color:${rc}">${escapeHtml(it.name)}</div>
            <div class="shop-card-sub">${escapeHtml(SOA.SLOT_LABELS[s] || s)} • +${it.temper || 0}/10</div>
          </div>
        </div>`;
      }).join('');
      bodyHtml = `
        <div class="modal-cols-equal">
          <div>
            <div class="section-heading"><span>Equipped Gear</span></div>
            <div class="temper-slot-list">${listHtml || '<p style="color:var(--text-muted)">No equipped items.</p>'}</div>
          </div>
          <div class="temper-panel">
            ${item ? `
              <div style="display:flex;align-items:center;gap:12px">
                <div class="item-slot rarity-${item.rarity}" style="width:62px;height:62px">${renderItemSlotInner(item)}</div>
                <div>
                  <div style="font-family:var(--font-display);font-size:16px;color:${(SOA.RARITY[item.rarity] && SOA.RARITY[item.rarity].color) || '#fff'}">${escapeHtml(item.name)}</div>
                  <div style="font-size:12px;color:#cfb486">Temper Rank: <strong>+${item.temper || 0}</strong> → <strong style="color:#4ce395">+${Math.min(10, (item.temper || 0) + 1)}</strong></div>
                </div>
              </div>
              <p style="font-size:11.5px;color:var(--text-muted)">Tempering boosts Weapon Damage, Armor, and Max HP/MP by ~12% and grants +1 to core attributes per forge level.</p>
              <div style="font-family:var(--font-num);font-size:13px;display:flex;gap:16px">
                <span style="color:${gold >= cost.gold ? '#ffd966' : '#ff6b61'}">◆ ${formatNum(cost.gold)} Gold</span>
                <span style="color:${shards >= cost.shards ? '#cf8fff' : '#ff6b61'}">✧ ${cost.shards} Ash Shards</span>
              </div>
              <button class="gothic-btn gothic-btn-primary" style="padding:9px 18px;font-size:13px" data-action="do-temper" data-slot="${targetSlot}" ${canAfford ? '' : 'disabled'}>
                ${atMax ? 'Max Temper (+10)' : 'Forge Temper (+1)'}
              </button>` : '<p style="color:var(--text-muted)">Equip an item to temper it at the anvil.</p>'}
          </div>
        </div>`;
    } else if (tab === 'reforge') {
      const targetSlot = eq[selectedTemperSlot] ? selectedTemperSlot : (SOA.SLOTS.find(s => eq[s]) || 'weapon');
      selectedTemperSlot = targetSlot;
      const item = eq[targetSlot];
      const cost = (SOA.Items && SOA.Items.getReforgeCost) ? SOA.Items.getReforgeCost(item) : { gold: 180, shards: 2 };
      const canAfford = item && gold >= cost.gold && shards >= cost.shards;
      const listHtml = SOA.SLOTS.map(s => {
        const it = eq[s];
        if (!it) return '';
        const rc = (SOA.RARITY[it.rarity] && SOA.RARITY[it.rarity].color) || '#c8c4bc';
        return `<div class="shop-card ${targetSlot === s ? 'selected-slot' : ''}" data-action="select-temper-slot" data-slot="${s}" data-item-source="equipped">
          <div class="item-slot rarity-${it.rarity}" style="width:40px;height:40px;flex-shrink:0">${renderItemSlotInner(it)}</div>
          <div class="shop-card-info">
            <div class="shop-card-name" style="color:${rc}">${escapeHtml(it.name)}</div>
            <div class="shop-card-sub">${escapeHtml(SOA.SLOT_LABELS[s] || s)} • ${escapeHtml((SOA.RARITY[it.rarity] && SOA.RARITY[it.rarity].name) || '')}</div>
          </div>
        </div>`;
      }).join('');
      bodyHtml = `
        <div class="modal-cols-equal">
          <div>
            <div class="section-heading"><span>Select Equipped Item</span></div>
            <div class="temper-slot-list">${listHtml}</div>
          </div>
          <div class="temper-panel">
            ${item ? `
              <div style="display:flex;align-items:center;gap:12px">
                <div class="item-slot rarity-${item.rarity}" style="width:62px;height:62px">${renderItemSlotInner(item)}</div>
                <div>
                  <div style="font-family:var(--font-display);font-size:16px;color:${(SOA.RARITY[item.rarity] && SOA.RARITY[item.rarity].color) || '#fff'}">${escapeHtml(item.name)}</div>
                  <div style="font-size:12px;color:#c9b896">Rerolls affixes & keeps your +${item.temper || 0} Temper!</div>
                </div>
              </div>
              <p style="font-size:11.5px;color:var(--text-muted)">Reforging upgrades Magic/Common items to Rare quality and rerolls all bonus modifiers (Unique passives are preserved).</p>
              <div style="font-family:var(--font-num);font-size:13px;display:flex;gap:16px">
                <span style="color:${gold >= cost.gold ? '#ffd966' : '#ff6b61'}">◆ ${formatNum(cost.gold)} Gold</span>
                <span style="color:${shards >= cost.shards ? '#cf8fff' : '#ff6b61'}">✧ ${cost.shards} Ash Shards</span>
              </div>
              <button class="gothic-btn" data-action="do-reforge" data-slot="${targetSlot}" ${canAfford ? '' : 'disabled'}>
                Reforge Affixes
              </button>` : '<p style="color:var(--text-muted)">Select an equipped item.</p>'}
          </div>
        </div>`;
    }

    return `
      ${modalHeader('Garrick the Blacksmith', `◆ ${formatNum(gold)} Gold  •  ✧ ${formatNum(shards)} Ash Shards`)}
      <div class="modal-tabs">
        <button class="modal-tab ${tab === 'buy' ? 'active' : ''}" data-action="tab" data-modal-id="blacksmith" data-tab="buy">Buy Gear</button>
        <button class="modal-tab ${tab === 'sell' ? 'active' : ''}" data-action="tab" data-modal-id="blacksmith" data-tab="sell">Sell Backpack</button>
        <button class="modal-tab ${tab === 'temper' ? 'active' : ''}" data-action="tab" data-modal-id="blacksmith" data-tab="temper">Forge Temper</button>
        <button class="modal-tab ${tab === 'reforge' ? 'active' : ''}" data-action="tab" data-modal-id="blacksmith" data-tab="reforge">Reforge Affixes</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>`;
  }

  function buildApothecaryHTML(p) {
    const tab = activeSubTab.apothecary || 'buy';
    const gold = getPlayerGold(p);
    const stock = (SOA.State.merchantStock && SOA.State.merchantStock.apothecary) || [];
    const inv = getInventory(p);
    const gambleCost = Math.round(180 + (p.level || 1) * 65);

    let bodyHtml = '';
    if (tab === 'buy') {
      bodyHtml = `<div class="shop-grid">${stock.map((it, idx) => {
        const cost = it.value || 40;
        const rc = (SOA.RARITY[it.rarity] && SOA.RARITY[it.rarity].color) || '#c8c4bc';
        return `<div class="shop-card" data-action="buy-item" data-merchant="apothecary" data-shop-idx="${idx}" data-item-source="shop-ap">
          <div class="item-slot rarity-${it.rarity}" style="width:46px;height:46px;flex-shrink:0">${renderItemSlotInner(it)}</div>
          <div class="shop-card-info">
            <div class="shop-card-name" style="color:${rc}">${escapeHtml(it.name)}</div>
            <div class="shop-card-sub">${escapeHtml(it.uniqueDesc || 'Consumable')}</div>
            <div class="shop-card-price" style="color:${gold >= cost ? '#ffd966' : '#ff6b61'}">◆ ${formatNum(cost)} Gold</div>
          </div>
        </div>`;
      }).join('')}</div>`;
    } else if (tab === 'sell') {
      bodyHtml = `
        <div class="section-heading"><span>Click or Right-Click Backpack Items to Sell</span><span style="color:#9c907b">Instant 45% value</span></div>
        ${buildBackpackGridHTML(inv, 'sell-inv', 28)}`;
    } else if (tab === 'gamble') {
      const mysterySlots = [
        { slot: 'weapon', label: 'Mystery Weapon', icon: '⚔' },
        { slot: 'armor', label: 'Mystery Armor', icon: '⛉' },
        { slot: 'helmet', label: 'Mystery Helm', icon: '♛' },
        { slot: 'offhand', label: 'Mystery Off-Hand', icon: '⛨' },
        { slot: 'ring', label: 'Mystery Ring', icon: '◎' },
        { slot: 'amulet', label: 'Mystery Amulet', icon: '◈' }
      ];
      bodyHtml = `
        <p style="color:#cfb486;font-size:12px;margin-bottom:10px">Test fate with Lyra's cursed relics! High chance for <span style="color:#ffd447">Rare</span>, <span style="color:#c76bff">Epic</span>, or even <span style="color:#ff7b1c">Legendary</span> gear scaled to your level.</p>
        <div class="gamble-grid">${mysterySlots.map(m => `
          <div class="gamble-card">
            <div class="gamble-card-icon">${m.icon}</div>
            <strong style="font-family:var(--font-display);font-size:12.5px">${m.label}</strong>
            <span style="color:#ffd966;font-family:var(--font-num);font-size:12px">◆ ${formatNum(gambleCost)}</span>
            <button class="gothic-btn gothic-btn-sm" data-action="gamble" data-slot="${m.slot}" ${gold >= gambleCost ? '' : 'disabled'}>Gamble</button>
          </div>`).join('')}
        </div>`;
    }

    return `
      ${modalHeader('Lyra the Apothecary', `◆ ${formatNum(gold)} Gold`)}
      <div class="modal-tabs">
        <button class="modal-tab ${tab === 'buy' ? 'active' : ''}" data-action="tab" data-modal-id="apothecary" data-tab="buy">Potions & Elixirs</button>
        <button class="modal-tab ${tab === 'sell' ? 'active' : ''}" data-action="tab" data-modal-id="apothecary" data-tab="sell">Sell Backpack</button>
        <button class="modal-tab ${tab === 'gamble' ? 'active' : ''}" data-action="tab" data-modal-id="apothecary" data-tab="gamble">Gamble Relics</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>`;
  }

  function buildQuestsHTML() {
    const qs = SOA.State.quests || [];
    const cards = qs.map(q => {
      const pct = Math.min(100, Math.round(((q.progress || 0) / Math.max(1, q.goal || 1)) * 100));
      const sec = q.secondaryGoal ? `
        <div class="quest-progress-bar" style="margin-top:3px">
          <div class="quest-progress-fill" style="width:${Math.min(100, Math.round(((q.secondaryProgress || 0) / q.secondaryGoal) * 100))}%"></div>
          <div class="quest-progress-text">Chests: ${q.secondaryProgress || 0} / ${q.secondaryGoal}</div>
        </div>` : '';
      const statusCls = q.claimed ? 'done' : q.completed ? 'ready' : '';
      const statusTxt = q.claimed ? 'Claimed' : q.completed ? 'Ready!' : 'In Progress';
      return `
        <div class="quest-card ${q.claimed ? 'claimed' : q.completed ? 'completed' : ''}">
          <div class="quest-head">
            <span class="quest-title">${escapeHtml(q.title)}</span>
            <span class="quest-status ${statusCls}">${statusTxt}</span>
          </div>
          <div style="font-size:12px;color:#d6cbb6">${escapeHtml(q.desc)}</div>
          <div class="quest-progress-bar">
            <div class="quest-progress-fill" style="width:${pct}%"></div>
            <div class="quest-progress-text">${q.progress || 0} / ${q.goal || 1}</div>
          </div>
          ${sec}
          <div class="quest-footer">
            <span>Reward: <strong style="color:#ffd966">${escapeHtml(q.rewardText || '')}</strong></span>
            ${q.completed && !q.claimed ? `<button class="gothic-btn gothic-btn-sm gothic-btn-emerald" data-action="claim-quest" data-quest-id="${q.id}">Claim Reward</button>` : ''}
          </div>
        </div>`;
    }).join('');

    return `
      ${modalHeader('Sanctum Chronicles', 'Elder Aldric • Quest Log')}
      <div class="modal-body">${cards || '<p style="color:var(--text-muted)">No active quests.</p>'}</div>`;
  }

  function buildStashHTML(p) {
    const stash = Array.isArray(SOA.State.stash) ? SOA.State.stash : [];
    const inv = getInventory(p);
    let stashCells = '';
    for (let i = 0; i < 28; i++) {
      const it = stash[i] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : 'empty-slot';
      stashCells += `<div class="item-slot ${rCls}" data-action="${it ? 'take-stash' : ''}" data-stash-idx="${i}" data-item-id="${it && it.id ? escapeHtml(it.id) : ''}" data-item-source="stash">${it ? renderItemSlotInner(it) : ''}</div>`;
    }
    return `
      ${modalHeader('Personal Stash', 'Store treasured relics safely across delves')}
      <div class="modal-body">
        <div class="modal-cols-equal">
          <div>
            <div class="section-heading"><span>Stash Vault (${stash.length}/28)</span><span style="font-size:10px;color:#9c907b">Click / Right-Click Withdraw</span></div>
            <div class="inv-grid">${stashCells}</div>
          </div>
          <div>
            <div class="section-heading"><span>Backpack (${inv.length}/28)</span><span style="font-size:10px;color:#9c907b">Click / Right-Click Deposit</span></div>
            ${buildBackpackGridHTML(inv, 'move-stash', 28)}
          </div>
        </div>
      </div>`;
  }

  function buildWaypointsHTML() {
    const unlocked = SOA.State.unlockedFloors || [0, 1];
    const current = SOA.State.floor || 0;
    const rows = (SOA.FLOOR_LIST || []).map(f => {
      const isUnlocked = unlocked.indexOf(f.floor) !== -1;
      const isCurrent = f.floor === current;
      const col = getBiomeColor(f.biome);
      const bossNames = {
        archbishop: 'Boss: Archbishop Malakor',
        plague_warden: 'Boss: Plague Warden Morvath',
        dread_lord: 'Final Boss: Azrael, Lord of Ash'
      };
      return `
        <div class="wp-row ${isCurrent ? 'current' : ''} ${isUnlocked ? '' : 'locked'}" style="--wp-color:${col}">
          <div class="wp-info">
            <strong>${escapeHtml(f.name)}</strong>
            ${f.boss ? `<span class="wp-boss-tag">${escapeHtml(bossNames[f.boss] || f.boss)}</span>` : ''}
            <div class="wp-meta">Floor ${f.floor} • Recommended Lv. ${f.level} • ${isCurrent ? 'Current Location' : isUnlocked ? 'Waypoint Discovered' : 'Locked'}</div>
          </div>
          <button class="gothic-btn gothic-btn-sm" data-action="travel-floor" data-floor="${f.floor}" ${isUnlocked && !isCurrent ? '' : 'disabled'}>
            ${isCurrent ? 'Here' : isUnlocked ? 'Travel' : 'Locked'}
          </button>
        </div>`;
    }).join('');
    return `
      ${modalHeader('Waypoints & Realm Map', 'Fast Travel Across the Sanctum')}
      <div class="modal-body"><div class="waypoint-list">${rows}</div></div>`;
  }

  function buildControlsHTML() {
    const st = getSettings();
    const mode = getControlMode();
    const zoomVal = Number.isFinite(SOA.State.camera && SOA.State.camera.targetZoom)
      ? SOA.State.camera.targetZoom
      : ((SOA.State.camera && SOA.State.camera.zoom) || 1.0);
    const masterVol = Math.round(M.clamp(st.masterVolume != null ? st.masterVolume : 0.78, 0, 1) * 100);
    const musicVol = Math.round(M.clamp(st.musicVolume != null ? st.musicVolume : 0.55, 0, 1) * 100);

    const schemes = [
      {
        id: 'hybrid',
        title: 'Hybrid Modern',
        badge: 'Recommended',
        desc: 'WASD / Arrows + Click-to-Move • LMB/RMB/Q/E/R/C skills • Space Dodge • F Smart Interact & Loot • Scroll Zoom'
      },
      {
        id: 'wasd',
        title: 'WASD Action',
        badge: 'Twin-Stick',
        desc: 'WASD movement • LMB always aims & attacks toward cursor • RMB/Q/E/R/C skills • Space Dodge • F Interact'
      },
      {
        id: 'classic',
        title: 'Classic ARPG',
        badge: 'Diablo Style',
        desc: 'Click-to-Move & Attack • Shift+LMB Stand Attack • Q/W/E/R skills • Space Dodge • Scroll Zoom'
      }
    ];

    const schemeCardsHtml = schemes.map(sc => `
      <div class="scheme-card ${mode === sc.id ? 'active' : ''}" data-action="set-control-mode" data-mode="${sc.id}">
        <div class="scheme-card-head">
          <strong class="scheme-card-title">${sc.title}</strong>
          <span class="scheme-badge ${sc.id === 'hybrid' ? 'recommended' : ''}">${sc.badge}</span>
        </div>
        <div class="scheme-card-desc">${sc.desc}</div>
      </div>`).join('');

    const skillKeys = mode === 'classic' ? 'Q / W / E / R' : 'Q / E / R / C';
    const moveKey = mode === 'classic' ? 'LMB / Hold' : mode === 'wasd' ? 'W / A / S / D' : 'WASD / Arrows / Click';
    const moveDesc = mode === 'classic' ? 'Move / Attack / Interact' : mode === 'wasd' ? '8-Way Smooth Movement' : 'Move (Mouse Click or Keys)';
    const lmbDesc = mode === 'wasd' ? 'Aimed Primary Attack at Cursor' : 'Primary Skill / Smart Interact';

    const bindings = [
      [moveKey, moveDesc],
      ['LMB', lmbDesc],
      ['RMB', 'Secondary Class Skill'],
      [skillKeys, 'Active Class Skills'],
      ['Space', 'Dodge Roll (Brief Invulnerability)'],
      ['F', 'Smart Interact / Pick Up Nearest Loot'],
      ['Scroll', 'Smooth Camera Zoom In / Out'],
      ['1 / 2 / 3 / 4', 'Use Potion Belt Slots'],
      ['I / K / J / M / T', 'Gear / Skills / Quests / Map / Portal'],
      ['Alt / ? / Esc', 'Loot Labels / Controls / Close']
    ];

    const toggleRow = (key, label, sub, val) => `
      <div class="setting-toggle-row" data-action="toggle-setting" data-setting="${key}">
        <div class="setting-toggle-info">
          <strong>${label}</strong>
          <span>${sub}</span>
        </div>
        <button type="button" class="gothic-toggle ${val ? 'on' : ''}" aria-pressed="${val ? 'true' : 'false'}">
          <span class="gothic-toggle-knob"></span>
        </button>
      </div>`;

    const quality = getGraphicsQuality();
    const qualityDesc = quality === 'medium'
      ? 'Balanced shadows, effects & crisp textures'
      : quality === 'low'
        ? 'Performance mode — lighter shadows & VFX'
        : 'Full shadows, POM relief & atmospheric bloom';

    return `
      ${modalHeader('Controls & Settings', 'Sanctum of Ash • Customize Your Playstyle')}
      <div class="modal-body controls-modal-body">
        <div class="section-heading"><span>Control Scheme</span><span style="font-size:10px;color:#9c907b">Updates HUD Keycaps Instantly</span></div>
        <div class="scheme-cards-grid">${schemeCardsHtml}</div>
        <div class="quality-setting-bar">
          <div class="quality-setting-info">
            <strong>Graphics Quality</strong>
            <span class="quality-setting-desc">${qualityDesc}</span>
          </div>
          <div class="quality-seg-group" role="group" aria-label="Graphics Quality">
            <button type="button" class="quality-seg-btn ${quality === 'high' ? 'active' : ''}" data-action="set-graphics-quality" data-quality="high">High</button>
            <button type="button" class="quality-seg-btn ${quality === 'medium' ? 'active' : ''}" data-action="set-graphics-quality" data-quality="medium">Medium</button>
            <button type="button" class="quality-seg-btn ${quality === 'low' ? 'active' : ''}" data-action="set-graphics-quality" data-quality="low">Low</button>
          </div>
        </div>

        <div class="modal-cols-equal controls-mid-cols">
          <div>
            <div class="section-heading"><span>Gameplay Options</span></div>
            <div class="settings-stack">
              ${toggleRow('autoPickupGold', 'Auto-Pickup Gold', 'Automatically collect nearby gold piles as you move', st.autoPickupGold !== false)}
              ${toggleRow('smartCast', 'Smart-Cast at Cursor', 'Skills immediately target your mouse cursor direction', st.smartCast !== false)}
              ${toggleRow('showControlHints', 'Compact Control Hints', 'Show subtle keybind strip above the bottom action bar', st.showControlHints !== false)}
            </div>
          </div>
          <div>
            <div class="section-heading"><span>Camera & Audio</span></div>
            <div class="settings-stack">
              <div class="setting-slider-row">
                <div class="setting-slider-head">
                  <strong>Camera Zoom</strong>
                  <span class="setting-slider-val" id="val-camera-zoom">${zoomVal.toFixed(2)}×</span>
                </div>
                <input type="range" class="gothic-slider" data-slider="cameraZoom" min="0.65" max="1.55" step="0.05" value="${zoomVal.toFixed(2)}" />
              </div>
              <div class="setting-slider-row">
                <div class="setting-slider-head">
                  <strong>Master Volume</strong>
                  <span class="setting-slider-val" id="val-master-vol">${masterVol}%</span>
                </div>
                <input type="range" class="gothic-slider" data-slider="masterVolume" min="0" max="100" step="1" value="${masterVol}" />
              </div>
              <div class="setting-slider-row">
                <div class="setting-slider-head">
                  <strong>Music & Ambience</strong>
                  <span class="setting-slider-val" id="val-music-vol">${musicVol}%</span>
                </div>
                <input type="range" class="gothic-slider" data-slider="musicVolume" min="0" max="100" step="1" value="${musicVol}" />
              </div>
            </div>
          </div>
        </div>

        <div class="section-heading controls-ref-heading"><span>Active Keybind Reference</span><span style="font-size:10px;color:#9c907b">${mode === 'classic' ? 'Classic Mode' : mode === 'wasd' ? 'WASD Action Mode' : 'Hybrid Modern Mode'}</span></div>
        <div class="controls-grid">
          ${bindings.map(([k, d]) => `<div class="ctrl-row"><span class="ctrl-key">${escapeHtml(k)}</span><span class="ctrl-desc">${escapeHtml(d)}</span></div>`).join('')}
        </div>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // Modal Click / Right-Click / Slider / Hover Handlers
  // --------------------------------------------------------------------------
  function handleModalInput(e) {
    const slider = e.target.closest('input.gothic-slider[data-slider]');
    if (!slider) return;
    e.stopPropagation();
    const kind = slider.getAttribute('data-slider');
    const st = getSettings();
    if (kind === 'cameraZoom') {
      const z = M.clamp(parseFloat(slider.value) || 1.0, 0.65, 1.55);
      if (SOA.State.camera) {
        SOA.State.camera.targetZoom = z;
        SOA.State.camera.zoom = z;
      }
      const lbl = document.getElementById('val-camera-zoom');
      if (lbl) lbl.textContent = z.toFixed(2) + '×';
    } else if (kind === 'masterVolume') {
      const pct = M.clamp(parseInt(slider.value, 10) || 0, 0, 100);
      st.masterVolume = pct / 100;
      applyAudioVolumes();
      persistSettings();
      const lbl = document.getElementById('val-master-vol');
      if (lbl) lbl.textContent = pct + '%';
    } else if (kind === 'musicVolume') {
      const pct = M.clamp(parseInt(slider.value, 10) || 0, 0, 100);
      st.musicVolume = pct / 100;
      applyAudioVolumes();
      persistSettings();
      const lbl = document.getElementById('val-music-vol');
      if (lbl) lbl.textContent = pct + '%';
    }
  }

  function handleModalClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    e.stopPropagation();
    const act = target.getAttribute('data-action');
    if (!act) return;
    const p = SOA.State.player;
    playClick();

    if (act === 'close-modal') return closeModal();
    if (act === 'tab') {
      const mId = target.getAttribute('data-modal-id');
      activeSubTab[mId] = target.getAttribute('data-tab');
      return renderModal(mId);
    }
    if (act === 'set-control-mode') {
      const mode = target.getAttribute('data-mode');
      if (mode === 'hybrid' || mode === 'wasd' || mode === 'classic') {
        getSettings().controlMode = mode;
        callGame('setControlMode', mode);
        persistSettings();
        rebuildSkillBar();
        updateControlHintStrip();
        if (SOA.Events && SOA.Events.emit) SOA.Events.emit('settings_changed', getSettings());
        return refreshModal();
      }
      return;
    }
    if (act === 'set-graphics-quality') {
      const q = target.getAttribute('data-quality');
      if (q === 'high' || q === 'medium' || q === 'low') {
        applyGraphicsQualitySetting(q);
        persistSettings();
        if (SOA.Events && SOA.Events.emit) SOA.Events.emit('settings_changed', getSettings());
        return refreshModal();
      }
      return;
    }
    if (act === 'toggle-setting') {
      const key = target.getAttribute('data-setting');
      const st = getSettings();
      if (key && key in st) {
        st[key] = !st[key];
        persistSettings();
        updateControlHintStrip();
        if (SOA.Events && SOA.Events.emit) SOA.Events.emit('settings_changed', st);
        return refreshModal();
      }
      return;
    }
    if (act === 'unequip') {
      callGame('unequipSlot', target.getAttribute('data-slot'));
      clearSlotHighlight();
      hideTooltip();
      return refreshModal();
    }
    if (act === 'equip-inv') {
      const idx = parseInt(target.getAttribute('data-inv-idx'), 10);
      const it = getInventory(p)[idx];
      if (!it) return;
      if (e.shiftKey) {
        if (SOA.State.activeModal === 'blacksmith' || SOA.State.activeModal === 'apothecary') {
          callGame('sellItem', it.id);
        } else if (SOA.State.activeModal === 'stash') {
          callGame('moveToStash', it.id);
        } else {
          callGame('dropItem', it.id);
        }
      } else {
        callGame('equipItem', it.id);
      }
      clearSlotHighlight();
      hideTooltip();
      return refreshModal();
    }
    if (act === 'salvage-commons') {
      callGame('salvageCommons');
      return refreshModal();
    }
    if (act === 'spend-attr') {
      callGame('spendAttrPoint', target.getAttribute('data-attr'));
      return refreshModal();
    }
    if (act === 'upgrade-skill') {
      callGame('upgradeSkill', target.getAttribute('data-skill-id'));
      rebuildSkillBar();
      return refreshModal();
    }
    if (act === 'upgrade-passive') {
      callGame('upgradePassive', target.getAttribute('data-passive-id'));
      return refreshModal();
    }
    if (act === 'buy-item') {
      const merch = target.getAttribute('data-merchant');
      const idx = parseInt(target.getAttribute('data-shop-idx'), 10);
      const stock = (SOA.State.merchantStock && SOA.State.merchantStock[merch]) || [];
      const it = stock[idx];
      if (!it) return;
      callGame('buyItem', merch, it.id);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'sell-inv') {
      const idx = parseInt(target.getAttribute('data-inv-idx'), 10);
      const it = getInventory(p)[idx];
      if (!it) return;
      callGame('sellItem', it.id);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'select-temper-slot') {
      selectedTemperSlot = target.getAttribute('data-slot');
      return refreshModal();
    }
    if (act === 'do-temper') {
      callGame('temperEquipped', target.getAttribute('data-slot'));
      return refreshModal();
    }
    if (act === 'do-reforge') {
      callGame('reforgeEquipped', target.getAttribute('data-slot'));
      return refreshModal();
    }
    if (act === 'gamble') {
      callGame('gambleItem', target.getAttribute('data-slot'));
      return refreshModal();
    }
    if (act === 'claim-quest') {
      callGame('claimQuest', target.getAttribute('data-quest-id'));
      return refreshModal();
    }
    if (act === 'move-stash') {
      const idx = parseInt(target.getAttribute('data-inv-idx'), 10);
      const it = getInventory(p)[idx];
      if (!it) return;
      callGame('moveToStash', it.id);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'take-stash') {
      const idx = parseInt(target.getAttribute('data-stash-idx'), 10);
      const stash = Array.isArray(SOA.State.stash) ? SOA.State.stash : [];
      const it = stash[idx];
      if (!it) return;
      callGame('takeFromStash', it.id);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'travel-floor') {
      const fl = parseInt(target.getAttribute('data-floor'), 10);
      closeModal();
      callGame('travelToFloor', fl);
      return;
    }
  }

  function handleModalRightClick(e) {
    const p = SOA.State.player;
    if (!p) return;

    // 1. Right-click an equipped paperdoll slot -> instant Unequip!
    const eqSlot = e.target.closest('.equip-slot[data-slot]');
    if (eqSlot && SOA.State.activeModal === 'inventory') {
      const slot = eqSlot.getAttribute('data-slot');
      if (slot && p.equipped && p.equipped[slot]) {
        e.preventDefault();
        e.stopPropagation();
        playClick();
        callGame('unequipSlot', slot);
        clearSlotHighlight();
        hideTooltip();
        refreshModal();
      }
      return;
    }

    // 2. Right-click a stash item -> instant Withdraw!
    const stashSlot = e.target.closest('.item-slot[data-stash-idx]');
    if (stashSlot) {
      const idx = parseInt(stashSlot.getAttribute('data-stash-idx'), 10);
      const stash = Array.isArray(SOA.State.stash) ? SOA.State.stash : [];
      const it = stash[idx];
      if (it) {
        e.preventDefault();
        e.stopPropagation();
        playClick();
        callGame('takeFromStash', it.id);
        hideTooltip();
        refreshModal();
      }
      return;
    }

    // 3. Right-click a shop item -> instant Buy!
    const shopCard = e.target.closest('.shop-card[data-shop-idx]');
    if (shopCard) {
      const merch = shopCard.getAttribute('data-merchant');
      const idx = parseInt(shopCard.getAttribute('data-shop-idx'), 10);
      const stock = (SOA.State.merchantStock && SOA.State.merchantStock[merch]) || [];
      const it = stock[idx];
      if (it) {
        e.preventDefault();
        e.stopPropagation();
        playClick();
        callGame('buyItem', merch, it.id);
        hideTooltip();
        refreshModal();
      }
      return;
    }

    // 4. Right-click an inventory item -> instant Equip / Sell / Deposit to Stash!
    const slot = e.target.closest('.item-slot[data-inv-idx]');
    if (!slot) return;
    const idx = parseInt(slot.getAttribute('data-inv-idx'), 10);
    const it = getInventory(p)[idx];
    if (!it) return;
    e.preventDefault();
    e.stopPropagation();
    playClick();
    if (SOA.State.activeModal === 'blacksmith' || SOA.State.activeModal === 'apothecary') {
      callGame('sellItem', it.id);
    } else if (SOA.State.activeModal === 'stash') {
      callGame('moveToStash', it.id);
    } else {
      callGame('equipItem', it.id);
    }
    clearSlotHighlight();
    hideTooltip();
    refreshModal();
  }

  function handleModalHover(e) {
    const el = e.target.closest('[data-item-source]');
    if (!el) {
      clearSlotHighlight();
      return hideTooltip();
    }
    const p = SOA.State.player;
    if (!p) return;
    const src = el.getAttribute('data-item-source');
    let item = null;
    let opts = {};

    if (src === 'equipped') {
      const slot = el.getAttribute('data-slot');
      item = p.equipped && p.equipped[slot];
      clearSlotHighlight();
      opts = { hint: SOA.State.activeModal === 'inventory' ? 'Click or Right-Click to Unequip' : 'Currently Equipped', noCompare: true };
    } else if (src === 'inventory') {
      const idx = parseInt(el.getAttribute('data-inv-idx'), 10);
      item = getInventory(p)[idx];
      if (item && item.slot && item.slot !== 'consumable' && SOA.State.activeModal === 'inventory') {
        highlightEquipSlot(item.slot);
      } else {
        clearSlotHighlight();
      }
      if (SOA.State.activeModal === 'blacksmith' || SOA.State.activeModal === 'apothecary') opts.hint = 'Click / Right-Click to Sell';
      else if (SOA.State.activeModal === 'stash') opts.hint = 'Click / Right-Click to Deposit';
      else opts.hint = item && item.slot === 'consumable' ? 'Click / Right-Click to Use' : 'Click / Right-Click Equip • Shift+Click Drop';
    } else if (src === 'stash') {
      const idx = parseInt(el.getAttribute('data-stash-idx'), 10);
      item = (SOA.State.stash || [])[idx];
      clearSlotHighlight();
      opts.hint = 'Click / Right-Click to Withdraw';
    } else if (src === 'shop-bs') {
      const idx = parseInt(el.getAttribute('data-shop-idx'), 10);
      item = SOA.State.merchantStock && SOA.State.merchantStock.blacksmith[idx];
      clearSlotHighlight();
      opts.hint = `Click / Right-Click Buy (${formatNum(item ? item.value : 0)}g)`;
    } else if (src === 'shop-ap') {
      const idx = parseInt(el.getAttribute('data-shop-idx'), 10);
      item = SOA.State.merchantStock && SOA.State.merchantStock.apothecary[idx];
      clearSlotHighlight();
      opts.hint = `Click / Right-Click Buy (${formatNum(item ? item.value : 0)}g)`;
    }

    if (item) showItemTooltip(item, e.clientX, e.clientY, opts);
    else {
      clearSlotHighlight();
      hideTooltip();
    }
  }

  // --------------------------------------------------------------------------
  // Diablo-Style Rich Floating Item Comparison Tooltip (with Stat Deltas)
  // --------------------------------------------------------------------------
  const STAT_LABELS = {
    armor: ['Armor', ''],
    str: ['Strength', ''],
    dex: ['Dexterity', ''],
    int: ['Intelligence', ''],
    vit: ['Vitality', ''],
    maxHp: ['Max Health', ''],
    maxMp: ['Max Mana', ''],
    critChance: ['Crit Chance', '%'],
    critDmg: ['Crit Damage', '%'],
    atkSpeed: ['Attack Speed', '%'],
    moveSpeed: ['Move Speed', '%'],
    lifesteal: ['Lifesteal', '%'],
    magicFind: ['Magic Find', '%'],
    goldFind: ['Gold Find', '%'],
    cdr: ['Cooldown Reduction', '%'],
    spellDmg: ['Spell Damage', '%']
  };

  function getItemPowerScore(item) {
    if (!item || !item.stats) return 0;
    const s = item.stats;
    return ((s.dmgMin || 0) + (s.dmgMax || 0)) * 1.5 + (s.armor || 0) * 1.1 +
      ((s.str || 0) + (s.dex || 0) + (s.int || 0) + (s.vit || 0)) * 2.2 +
      (s.maxHp || 0) * 0.25 + (s.maxMp || 0) * 0.2 + (s.critChance || 0) * 3.5 +
      (s.critDmg || 0) * 1.0 + (s.atkSpeed || 0) * 2.0 + (s.lifesteal || 0) * 4.0 +
      (s.spellDmg || 0) * 1.8 + (s.cdr || 0) * 2.2;
  }

  function formatDelta(val, suffix, unitLabel) {
    if (!val) return '';
    const rounded = Math.round(val);
    if (rounded === 0) return '';
    const u = unitLabel ? ` ${unitLabel}` : '';
    return rounded > 0
      ? `<span class="tt-stat-delta-up">+${rounded}${suffix}${u} ▲</span>`
      : `<span class="tt-stat-delta-down">${rounded}${suffix}${u} ▼</span>`;
  }

  function showItemTooltip(item, mx, my, opts) {
    if (!tooltipEl || !item) return;
    opts = opts || {};
    const src = opts.source || 'ui';
    const lootRef = opts.lootRef || null;
    const itemId = item.id || null;
    if (
      src === 'worldLoot' &&
      currentTooltipData &&
      currentTooltipData.source === 'worldLoot' &&
      currentTooltipData.lootRef === lootRef &&
      currentTooltipData.itemId === itemId &&
      !tooltipEl.classList.contains('hidden')
    ) {
      positionTooltip(mx, my);
      return;
    }
    const rDef = SOA.RARITY[item.rarity] || SOA.RARITY.common;
    const p = SOA.State.player;
    const eqItem = (!opts.noCompare && p && p.equipped && item.slot && item.slot !== 'consumable')
      ? p.equipped[item.slot]
      : null;
    const doCompare = !!(eqItem && eqItem.id !== item.id);

    const s = item.stats || {};
    const es = (doCompare && eqItem.stats) || {};
    let primaryHtml = '';
    if (s.dmgMax > 0) {
      const avgD = ((s.dmgMin + s.dmgMax) / 2) - ((es.dmgMin || 0) + (es.dmgMax || 0)) / 2;
      primaryHtml = `<div class="tt-primary">${s.dmgMin}–${s.dmgMax} Damage ${doCompare ? formatDelta(avgD, '', 'DMG') : ''}</div>`;
    } else if (s.armor > 0 && item.slot !== 'weapon') {
      primaryHtml = `<div class="tt-primary">${s.armor} Armor ${doCompare ? formatDelta(s.armor - (es.armor || 0), '', 'Armor') : ''}</div>`;
    }

    let statsHtml = '';
    const lostDeltas = [];
    for (const k of Object.keys(STAT_LABELS)) {
      if (k === 'armor' && s.armor > 0 && item.slot !== 'weapon') continue;
      const v = s[k] || 0;
      const ev = doCompare ? (es[k] || 0) : 0;
      const [label, suf] = STAT_LABELS[k];
      if (v !== 0) {
        const delta = doCompare ? formatDelta(v - ev, suf) : '';
        statsHtml += `<div class="tt-stat">${v > 0 ? '+' : ''}${Math.round(v)}${suf} ${label} ${delta}</div>`;
      } else if (doCompare && ev > 0) {
        lostDeltas.push(`<span class="tt-lost-pill">-${Math.round(ev)}${suf} ${label} ▼</span>`);
      }
    }

    // Item stat requirement indicators (informative only — never blocks equipping)
    let reqHtml = '';
    if (item.statReq && typeof item.statReq === 'object') {
      const heroComp = (p && p.computed) || {};
      const heroBase = (p && p.baseAttrs) || (p && SOA.CLASSES[p.classId] && SOA.CLASSES[p.classId].baseStats) || {};
      const reqChips = [];
      for (const [rk, rv] of Object.entries(item.statReq)) {
        if (!(Number(rv) > 0)) continue;
        const curVal = Number(heroComp[rk] != null ? heroComp[rk] : (heroBase[rk] || 0));
        const met = curVal >= Number(rv);
        const statCode = ({ str: 'STR', dex: 'DEX', int: 'INT', vit: 'VIT' })[rk.toLowerCase()] || rk.toUpperCase();
        reqChips.push(`<span class="tt-req-item ${met ? 'tt-req-met' : 'tt-req-unmet'}">${Math.round(Number(rv))} ${escapeHtml(statCode)}</span>`);
      }
      if (reqChips.length > 0) {
        reqHtml = `<div class="tt-stat-req"><span class="tt-req-label">Requires:</span> ${reqChips.join('')}</div>`;
      }
    }

    let compareHtml = '';
    if (doCompare) {
      const diff = getItemPowerScore(item) - getItemPowerScore(eqItem);
      const cls = diff >= 0 ? 'tt-stat-delta-up' : 'tt-stat-delta-down';
      const label = diff >= 0 ? `▲ Upgrade (+${Math.round(diff)} Rating)` : `▼ Downgrade (${Math.round(diff)} Rating)`;
      const eqR = SOA.RARITY[eqItem.rarity] || SOA.RARITY.common;
      const eqPrimary = (es.dmgMax > 0)
        ? `${es.dmgMin}–${es.dmgMax} DMG`
        : (es.armor > 0 ? `${es.armor} Armor` : '');
      compareHtml = `
        <div class="tt-compare-block">
          <div class="tt-compare-head">
            <span class="tt-compare-title">Equipped: <strong style="color:${eqR.color}">${escapeHtml(eqItem.name)}${eqItem.temper > 0 ? ` +${eqItem.temper}` : ''}</strong></span>
            ${eqPrimary ? `<span class="tt-compare-eqstat">${eqPrimary}</span>` : ''}
          </div>
          <div class="tt-compare-rating"><span class="${cls}" style="margin-left:0">${label}</span></div>
          ${lostDeltas.length > 0 ? `<div class="tt-lost-row">${lostDeltas.join('')}</div>` : ''}
        </div>`;
    }

    const titleText = item.name + (item.temper > 0 ? ` +${item.temper}` : '');
    const slotLabel = item.slot === 'consumable' ? 'Consumable' : (SOA.SLOT_LABELS[item.slot] || item.slot);
    const subText = `${rDef.name} ${slotLabel}${item.slot !== 'consumable' ? ` • iLvl ${item.level || 1}` : ''}`;

    tooltipEl.style.setProperty('--tt-border', rDef.color);
    tooltipEl.style.setProperty('--tt-color', rDef.color);
    tooltipEl.style.setProperty('--tt-glow', rDef.glow || 'transparent');
    tooltipEl.style.setProperty('--tt-band', rDef.glow || 'rgba(80,65,45,0.28)');

    tooltipEl.innerHTML = `
      <div class="tt-header">
        <div class="tt-icon"><img src="${getItemIconSrc(item)}" alt="" /></div>
        <div>
          <div class="tt-name">${escapeHtml(titleText)}</div>
          <div class="tt-sub">${escapeHtml(subText)}</div>
        </div>
      </div>
      <div class="tt-body">
        ${primaryHtml}
        ${statsHtml}
        ${reqHtml}
        ${item.uniqueDesc ? `<div class="${item.rarity === 'legendary' ? 'tt-legendary' : 'tt-flavor'}">${escapeHtml(item.uniqueDesc)}</div>` : ''}
        ${item.enchantElement ? `<div class="tt-stat" style="color:#ffd08a">Element: ${escapeHtml(item.enchantElement.toUpperCase())}</div>` : ''}
        ${compareHtml}
      </div>
      <div class="tt-footer">
        <span style="color:#ffd966">◆ ${formatNum(getItemSellValue(item))}g Sell</span>
        <span>${escapeHtml(opts.hint || '')}</span>
      </div>`;

    currentTooltipData = {
      source: src,
      lootRef: lootRef,
      itemId: itemId
    };
    tooltipEl.classList.remove('hidden');
    positionTooltip(mx, my);
  }

  function showSkillTooltip(sk, p, idx, mx, my) {
    if (!tooltipEl) return;
    const rank = getSkillRank(p, sk.id);
    const cdObj = getSkillCooldown(p, sk, idx);
    const bonus = Math.round((rank - 1) * 18);
    const keyLbl = getSkillKeyLabel(idx, sk);
    tooltipEl.style.setProperty('--tt-border', '#b9934c');
    tooltipEl.style.setProperty('--tt-color', '#f0cf84');
    tooltipEl.style.setProperty('--tt-glow', 'rgba(228,196,117,0.25)');
    tooltipEl.style.setProperty('--tt-band', 'rgba(130,98,42,0.32)');
    tooltipEl.innerHTML = `
      <div class="tt-header">
        <div class="tt-icon"><img src="${getSkillIconSrc(sk.id)}" alt="" /></div>
        <div>
          <div class="tt-name">${escapeHtml(sk.name)}</div>
          <div class="tt-sub">Key: ${escapeHtml(keyLbl)} • Rank ${rank}/5</div>
        </div>
      </div>
      <div class="tt-body">
        <div style="color:#e6d9bf;font-size:12px">${escapeHtml(sk.desc)}</div>
        ${bonus > 0 ? `<div class="tt-stat" style="color:#4ce395">Rank Bonus: +${bonus}% Skill Damage</div>` : ''}
        <div class="tt-stat" style="color:#7ab6ff">Mana Cost: ${sk.mana} • Cooldown: ${cdObj.max.toFixed(1)}s</div>
      </div>`;
    currentTooltipData = { source: 'skill' };
    tooltipEl.classList.remove('hidden');
    positionTooltip(mx, my);
  }

  function showSimpleTooltip(title, sub, color, desc, mx, my) {
    if (!tooltipEl) return;
    tooltipEl.style.setProperty('--tt-border', color || '#b9934c');
    tooltipEl.style.setProperty('--tt-color', color || '#ece2cc');
    tooltipEl.style.setProperty('--tt-glow', 'transparent');
    tooltipEl.style.setProperty('--tt-band', 'rgba(60,55,70,0.35)');
    tooltipEl.innerHTML = `
      <div class="tt-header">
        <div>
          <div class="tt-name">${escapeHtml(title)}</div>
          <div class="tt-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
      <div class="tt-body"><div style="color:#dfd3bc;font-size:12px">${escapeHtml(desc)}</div></div>`;
    currentTooltipData = { source: 'simple' };
    tooltipEl.classList.remove('hidden');
    positionTooltip(mx, my);
  }

  function hideTooltip() {
    currentTooltipData = null;
    if (tooltipEl) tooltipEl.classList.add('hidden');
  }

  function positionTooltip(mx, my) {
    if (!tooltipEl) return;
    const rect = tooltipEl.getBoundingClientRect();
    const tw = rect.width || 292;
    const th = rect.height || 160;
    let x = mx + 16;
    let y = my + 16;
    if (x + tw > window.innerWidth - 10) x = mx - tw - 16;
    if (y + th > window.innerHeight - 10) y = window.innerHeight - th - 10;
    if (x < 8) x = 8;
    if (y < 8) y = 8;
    tooltipEl.style.left = x + 'px';
    tooltipEl.style.top = y + 'px';
  }

  // --------------------------------------------------------------------------
  // Skill Bar & Belt Bar Construction & Live Cooldown Updates
  // --------------------------------------------------------------------------
  let builtSkillClass = null;
  let builtControlMode = null;

  function rebuildSkillBar() {
    const p = SOA.State.player;
    if (!p || !els.skillBar) return;
    const cls = SOA.CLASSES[p.classId];
    if (!cls) return;
    builtSkillClass = p.classId;
    builtControlMode = getControlMode();

    const skillsHtml = cls.skills.map((sk, idx) => {
      const keyLbl = getSkillKeyLabel(idx, sk);
      return `
      <div class="skill-slot" data-skill-idx="${idx}" id="hud-skill-${idx}">
        <img src="${getSkillIconSrc(sk.id)}" alt="${escapeHtml(sk.name)}" />
        <span class="skill-key" id="hud-skill-key-${idx}">${escapeHtml(keyLbl)}</span>
        <span class="skill-rank-pip" id="hud-skill-rank-${idx}">${getSkillRank(p, sk.id) > 1 ? 'R' + getSkillRank(p, sk.id) : ''}</span>
        ${sk.mana > 0 ? `<span class="skill-mana">${sk.mana}</span>` : ''}
        <div class="skill-cd-overlay hidden" id="hud-skill-cd-${idx}">
          <span class="skill-cd-text" id="hud-skill-cdt-${idx}"></span>
        </div>
      </div>`;
    }).join('');

    const dodgeHtml = `
      <div class="hud-divider minor"></div>
      <div class="skill-slot dodge-slot" data-dodge="1" id="hud-dodge-slot">
        <img src="${getSkillIconSrc('dodge')}" alt="Dodge" />
        <span class="skill-key">SPC</span>
        <div class="skill-cd-overlay hidden" id="hud-dodge-cd">
          <span class="skill-cd-text" id="hud-dodge-cdt"></span>
        </div>
      </div>`;

    els.skillBar.innerHTML = skillsHtml + dodgeHtml;
  }

  function updateHUD() {
    const p = SOA.State.player;
    if (!p) return;
    if (builtSkillClass !== p.classId || builtControlMode !== getControlMode()) {
      rebuildSkillBar();
      updateControlHintStrip();
    }

    // Level & XP (matches 07_combat.js xpToNext)
    const xp = Number.isFinite(p.xp) ? p.xp : 0;
    const xpNext = Math.max(1, (Number.isFinite(p.xpToNext) && p.xpToNext > 0) ? p.xpToNext : ((Number.isFinite(p.xpNext) && p.xpNext > 0) ? p.xpNext : 120));
    const xpPct = M.clamp((xp / xpNext) * 100, 0, 100);
    if (els.levelBadge) els.levelBadge.textContent = p.level || 1;
    if (els.xpFill) els.xpFill.style.width = xpPct.toFixed(1) + '%';
    if (els.xpText) els.xpText.textContent = `${formatNum(xp)} / ${formatNum(xpNext)} XP (${Math.round(xpPct)}%)`;

    if (els.gold) els.gold.textContent = formatNum(getPlayerGold(p));
    if (els.shards) els.shards.textContent = formatNum(getPlayerShards(p));

    // Pulsing badges
    const unspent = countUnspentPoints(p);
    if (els.badgeSkills) {
      els.badgeSkills.classList.toggle('hidden', unspent <= 0);
      els.badgeSkills.textContent = unspent > 9 ? '+' : String(unspent);
    }
    const readyQ = countReadyQuests();
    if (els.badgeQuests) {
      els.badgeQuests.classList.toggle('hidden', readyQ <= 0);
      els.badgeQuests.textContent = '!';
    }

    // Orb text overlays
    const hp = Math.max(0, Math.round(p.hp || 0));
    const maxHp = Math.max(1, Math.round(p.maxHp || 1));
    const mp = Math.max(0, Math.round(p.mp || 0));
    const maxMp = Math.max(1, Math.round(p.maxMp || 1));
    if (els.hpOrbVal) els.hpOrbVal.textContent = `${hp} / ${maxHp}`;
    if (els.mpOrbVal) els.mpOrbVal.textContent = `${mp} / ${maxMp}`;

    // Active skill cooldowns & mana states
    const cls = SOA.CLASSES[p.classId];
    if (cls && cls.skills) {
      cls.skills.forEach((sk, idx) => {
        const el = document.getElementById(`hud-skill-${idx}`);
        const cdEl = document.getElementById(`hud-skill-cd-${idx}`);
        const cdtEl = document.getElementById(`hud-skill-cdt-${idx}`);
        const rkEl = document.getElementById(`hud-skill-rank-${idx}`);
        if (!el) return;
        const rk = getSkillRank(p, sk.id);
        if (rkEl) rkEl.textContent = rk > 1 ? 'R' + rk : '';
        el.classList.toggle('no-mana', (p.mp || 0) < (sk.mana || 0));
        const { rem, max } = getSkillCooldown(p, sk, idx);
        if (cdEl && cdtEl) {
          const onCd = rem > 0.05;
          el.classList.toggle('on-cooldown', onCd);
          if (onCd) {
            cdEl.classList.remove('hidden');
            const pct = M.clamp((rem / Math.max(0.1, max)) * 360, 0, 360);
            cdEl.style.background = `conic-gradient(rgba(5,4,9,0.84) ${pct.toFixed(0)}deg, rgba(5,4,9,0.52) 0deg)`;
            cdtEl.textContent = rem >= 1 ? Math.ceil(rem) : rem.toFixed(1);
          } else {
            cdEl.classList.add('hidden');
          }
        }
      });
    }

    // Dodge cooldown (07_combat.js sets dodgeCd = 1.65)
    const rawDodge = p.dodgeCd !== undefined ? p.dodgeCd : (p.dodgeCooldown || 0);
    const dodgeCd = Math.max(0, Number.isFinite(rawDodge) ? rawDodge : 0);
    const dEl = document.getElementById('hud-dodge-cd');
    const dtEl = document.getElementById('hud-dodge-cdt');
    const dodgeSlotEl = document.getElementById('hud-dodge-slot');
    if (dEl && dtEl) {
      const onDodgeCd = dodgeCd > 0.05;
      if (dodgeSlotEl) dodgeSlotEl.classList.toggle('on-cooldown', onDodgeCd);
      if (onDodgeCd) {
        dEl.classList.remove('hidden');
        const pct = M.clamp((dodgeCd / 1.65) * 360, 0, 360);
        dEl.style.background = `conic-gradient(rgba(5,4,9,0.84) ${pct.toFixed(0)}deg, rgba(5,4,9,0.52) 0deg)`;
        dtEl.textContent = dodgeCd.toFixed(1);
      } else {
        dEl.classList.add('hidden');
      }
    }

    // Belt Slots
    if (els.beltBar) {
      const belt = getBelt(p);
      let html = '';
      for (let i = 0; i < 4; i++) {
        const it = belt[i] || null;
        html += `<div class="belt-slot ${it ? `rarity-${it.rarity || 'common'}` : 'empty'}" data-belt-idx="${i}">
          <span class="belt-key">${i + 1}</span>
          ${it ? `<img src="${getItemIconSrc(it)}" alt="${escapeHtml(it.name)}" /><span class="belt-count">${it.qty || 1}</span>` : ''}
        </div>`;
      }
      if (els.beltBar.innerHTML !== html) els.beltBar.innerHTML = html;
    }

    // Minimap header & Buff pills
    const fInfo = getFloorInfo(SOA.State.floor || 0);
    const biome = SOA.BIOMES[SOA.State.biomeId] || SOA.BIOMES.town;
    if (els.minimapAreaName) els.minimapAreaName.textContent = fInfo.name;
    if (els.minimapAreaSub) {
      els.minimapAreaSub.textContent = biome.isSafe
        ? 'Safe Sanctuary'
        : `Floor ${fInfo.floor} • Recommended Lv. ${fInfo.level}`;
    }

    if (els.buffsRow) {
      const buffs = p.buffs || {};
      const defs = [
        { k: 'warcry', label: 'WC', name: 'Shattering Roar', color: '#ff9c2a' },
        { k: 'avatar', label: 'AA', name: 'Avatar of Ash', color: '#ff4e24' },
        { k: 'frenzy', label: 'FR', name: 'Frenzy Shrine', color: '#ff6f3c' },
        { k: 'fortune', label: 'FT', name: 'Fortune Shrine', color: '#ffd447' },
        { k: 'elixirPower', label: 'EP', name: 'Elixir of Fury', color: '#ff8a2a' },
        { k: 'elixirHaste', label: 'EH', name: 'Elixir of Zephyr', color: '#3fd48a' },
        { k: 'protection', label: 'PR', name: 'Protection Shrine', color: '#5fa4ff' }
      ];
      let bHtml = '';
      for (let i = 0; i < defs.length; i++) {
        const d = defs[i];
        const rem = buffs[d.k] || 0;
        if (rem > 0.1) {
          bHtml += `<div class="buff-pill" style="--buff-color:${d.color}" title="${d.name} (${Math.ceil(rem)}s)">
            <span>${d.label}</span>
            <span class="buff-pill-time">${Math.ceil(rem)}</span>
          </div>`;
        }
      }
      if (els.buffsRow.innerHTML !== bHtml) els.buffsRow.innerHTML = bHtml;
    }

    // Mute button sync
    if (els.btnMute && SOA.Audio) {
      els.btnMute.textContent = SOA.Audio.isMuted() ? '🔇' : '🔊';
    }
  }

  // --------------------------------------------------------------------------
  // Top-Center Target / Boss Health Bar
  // --------------------------------------------------------------------------
  function updateTargetBar(dt) {
    if (!els.targetWrap) return;
    const boss = SOA.State.bossActive;
    const hovered = SOA.State.mouse && SOA.State.mouse.hoveredEntity;
    const target = (boss && boss.hp > 0) ? boss : (hovered && hovered.hp > 0 ? hovered : null);

    if (!target) {
      els.targetWrap.classList.add('hidden');
      els.targetWrap.classList.remove('is-boss', 'is-elite');
      lastTargetId = null;
      clearBossCompactToasts();
      return;
    }

    const isBoss = !!(target.isBoss || target === boss);
    const isElite = !!target.isElite;
    const pct = M.clamp((target.hp / Math.max(1, target.maxHp || 1)) * 100, 0, 100);
    const tid = target.id || target.name;
    if (tid !== lastTargetId) {
      lastTargetId = tid;
      targetTrailPct = pct;
    } else {
      targetTrailPct = targetTrailPct > pct ? Math.max(pct, targetTrailPct - dt * 38) : pct;
    }

    els.targetWrap.classList.remove('hidden');
    els.targetWrap.classList.toggle('is-boss', isBoss);
    els.targetWrap.classList.toggle('is-elite', isElite && !isBoss);
    if (isBoss) collapseZoneToastsForBoss();
    else clearBossCompactToasts();

    els.targetName.textContent = target.name || 'Monster';
    els.targetLvl.textContent = `Lv. ${target.level || 1}`;
    if (isBoss && target.subtitle) {
      els.targetSub.textContent = target.subtitle;
      els.targetSub.classList.remove('hidden');
    } else if (isElite) {
      els.targetSub.textContent = 'Elite Champion';
      els.targetSub.classList.remove('hidden');
    } else {
      els.targetSub.classList.add('hidden');
    }

    els.targetFill.style.width = pct.toFixed(1) + '%';
    els.targetTrail.style.width = targetTrailPct.toFixed(1) + '%';
    els.targetText.textContent = `${formatNum(Math.max(0, target.hp))} / ${formatNum(target.maxHp)}`;

    if (els.targetPoiseFrame && els.targetPoiseFill && els.targetPoiseLabel) {
      if (isBoss && target.maxPoise > 0) {
        const staggered = (target.staggerTimer || 0) > 0;
        const poisePct = staggered ? 100 : M.clamp(((target.poise || 0) / target.maxPoise) * 100, 0, 100);
        els.targetPoiseFrame.classList.remove('hidden');
        els.targetPoiseFrame.classList.toggle('is-staggered', staggered);
        els.targetPoiseFill.style.width = poisePct.toFixed(1) + '%';
        els.targetPoiseLabel.textContent = staggered
          ? `STAGGERED — 1.6× DMG (${target.staggerTimer.toFixed(1)}s)`
          : `POISE • PHASE ${target.bossPhase || 1}`;
      } else {
        els.targetPoiseFrame.classList.add('hidden');
      }
    }

    const affixes = Array.isArray(target.affixes) ? target.affixes : [];
    const affixColors = {
      molten: '#ff6f2c', vampiric: '#e63b4c', lightning: '#76b5ff',
      arcane: '#c76bff', hasted: '#42e098', frozen: '#6ed8ff',
      shielding: '#ffd447', plague: '#6ce052'
    };
    els.targetAffixes.innerHTML = affixes.map(af => {
      const key = String(af).toLowerCase();
      let col = '#e4c475';
      for (const k of Object.keys(affixColors)) {
        if (key.includes(k)) { col = affixColors[k]; break; }
      }
      return `<span class="affix-badge" style="border-color:${col};color:${col}">${escapeHtml(af)}</span>`;
    }).join('');
  }

  // --------------------------------------------------------------------------
  // Animated Canvas Orbs (Crimson Health & Sapphire Mana)
  // --------------------------------------------------------------------------
  function drawLiquidOrb(ctx, size, pct, trailPct, t, palette, particles, isMana) {
    if (!ctx) return;
    const safePct = Number.isFinite(pct) ? M.clamp(pct, 0, 1) : 1;
    const safeTrail = Number.isFinite(trailPct) ? M.clamp(trailPct, 0, 1) : safePct;
    const safeT = Number.isFinite(t) ? t : 0;
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 2;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Deep smoked crystal empty interior
    const bg = ctx.createRadialGradient(cx, cy * 0.6, r * 0.08, cx, cy, r);
    bg.addColorStop(0, palette.emptyTop);
    bg.addColorStop(1, palette.emptyBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Trailing damage drain flash (health orb)
    const surfY = cy + r - safePct * (r * 2);
    if (!isMana && safeTrail > safePct + 0.01) {
      const trailY = cy + r - safeTrail * (r * 2);
      ctx.fillStyle = 'rgba(255, 210, 130, 0.5)';
      ctx.fillRect(0, trailY, size, surfY - trailY + 4);
    }

    // Sloshing luminous blown-glass liquid body (scaled cleanly for 256x256 Retina orbs)
    if (safePct > 0.005) {
      const sScale = size / 116;
      ctx.beginPath();
      const waveAmp = (safePct > 0.04 && safePct < 0.97 ? (isMana ? 4.4 : 3.8) : 1.0) * sScale;
      const freq = (isMana ? 0.095 : 0.075) / sScale;
      const speed = isMana ? 2.5 : 2.05;
      ctx.moveTo(0, size);
      for (let x = 0; x <= size; x += 4) {
        const y = surfY + Math.sin(x * freq + safeT * speed) * waveAmp + Math.cos(x * freq * 0.6 - safeT * speed * 0.72) * (waveAmp * 0.55);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(size, size);
      ctx.closePath();

      const liq = ctx.createLinearGradient(0, Math.max(0, surfY - 12 * sScale), 0, size);
      liq.addColorStop(0.0, palette.liqTop);
      liq.addColorStop(0.24, palette.liqMid);
      liq.addColorStop(0.68, palette.liqDeep);
      liq.addColorStop(1.0, palette.liqGlow);
      ctx.fillStyle = liq;
      ctx.fill();

      // Churning volumetric internal caustic nebula clouds (dual counter-swirling cores)
      const neb1X = cx + Math.sin(safeT * (isMana ? 1.15 : 0.92)) * r * 0.25;
      const neb1Y = cy + r * 0.22 + Math.cos(safeT * 0.72) * r * 0.14;
      const neb1 = ctx.createRadialGradient(neb1X, neb1Y, 4 * sScale, neb1X, neb1Y, r * 0.72);
      neb1.addColorStop(0, palette.nebulaCore);
      neb1.addColorStop(0.52, palette.nebulaMid);
      neb1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, size, size);

      const neb2X = cx - Math.cos(safeT * 0.78) * r * 0.24;
      const neb2Y = cy + r * 0.04 + Math.sin(safeT * 1.05) * r * 0.18;
      const neb2 = ctx.createRadialGradient(neb2X, neb2Y, 2 * sScale, neb2X, neb2Y, r * 0.54);
      neb2.addColorStop(0, palette.causticHi);
      neb2.addColorStop(0.55, 'rgba(0,0,0,0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, size, size);

      // Secondary deeper swirl wave
      ctx.beginPath();
      ctx.moveTo(0, size);
      for (let x = 0; x <= size; x += 6) {
        const y = surfY + 5 * sScale + Math.cos(x * freq * 1.18 - safeT * speed * 0.9) * (waveAmp * 0.85);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(size, size);
      ctx.closePath();
      ctx.fillStyle = palette.swirl;
      ctx.fill();

      // Soft luminous meniscus body just beneath the surface (inner liquid glow band)
      const menGlow = ctx.createLinearGradient(0, surfY - 4 * sScale, 0, surfY + 26 * sScale);
      menGlow.addColorStop(0.0, palette.meniscusGlow || 'rgba(255, 130, 90, 0.34)');
      menGlow.addColorStop(0.42, palette.meniscusMid || 'rgba(220, 48, 30, 0.14)');
      menGlow.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = menGlow;
      ctx.fillRect(0, surfY - 4 * sScale, size, 34 * sScale);

      // Bright surface crest meniscus highlight (double-pass: wide soft glow + razor crest)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = 0; x <= size; x += 4) {
        const y = surfY + Math.sin(x * freq + safeT * speed) * waveAmp + Math.cos(x * freq * 0.6 - safeT * speed * 0.72) * (waveAmp * 0.55);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = palette.crest;
      ctx.lineWidth = 5.2 * sScale;
      ctx.globalAlpha = 0.24;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2 * sScale;
      ctx.stroke();

      // Shimmering travelling caustic thread riding the meniscus (animated liquid sheen)
      const shimmerPhase = Math.sin(safeT * 1.9) * 0.5 + 0.5;
      const shimmerX = cx + Math.sin(safeT * 0.9) * r * 0.42;
      const shimmerGrad = ctx.createLinearGradient(shimmerX - r * 0.55, 0, shimmerX + r * 0.55, 0);
      shimmerGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
      shimmerGrad.addColorStop(0.30 + shimmerPhase * 0.08, 'rgba(255,255,255,0.16)');
      shimmerGrad.addColorStop(0.50, 'rgba(255,255,255,0.70)');
      shimmerGrad.addColorStop(0.70 - shimmerPhase * 0.08, 'rgba(255,255,255,0.16)');
      shimmerGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.beginPath();
      for (let x = 0; x <= size; x += 4) {
        const y = surfY - 2.4 * sScale + Math.sin(x * freq + safeT * speed) * waveAmp + Math.cos(x * freq * 0.6 - safeT * speed * 0.72) * (waveAmp * 0.55);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = shimmerGrad;
      ctx.lineWidth = 1.35 * sScale;
      ctx.stroke();
      ctx.restore();

      // Rising subtle translucent blown-glass bubbles / luminous arcane motes
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, surfY + 2 * sScale, size, size - surfY);
      ctx.clip();
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        const pr = pt.r * sScale * 0.72;
        if (isMana) {
          const px = (pt.x + Math.sin(safeT * 1.45 + pt.phase) * pt.orbit) * size;
          const py = ((1 - ((pt.y + safeT * pt.speed) % 1))) * size;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(190, 228, 255, ${(pt.alpha * 0.62).toFixed(2)})`;
          ctx.fill();
        } else {
          const px = (pt.x + Math.sin(safeT * 2.0 + pt.wobble) * 0.032) * size;
          const py = ((1 - ((pt.y + safeT * pt.speed) % 1))) * size;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 196, 165, ${(pt.alpha * 0.48).toFixed(2)})`;
          ctx.fill();
        }
      }
      ctx.restore();
    }

    const sScale2 = size / 116;
    // Deep luminous jewel inner core glow (D2R crimson/sapphire glass brilliance)
    const coreGlow = ctx.createRadialGradient(cx, cy * 0.86, 4 * sScale2, cx, cy * 0.92, r * 0.76);
    coreGlow.addColorStop(0, palette.innerCore);
    coreGlow.addColorStop(0.55, palette.bottomBounce);
    coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGlow;
    ctx.fillRect(0, 0, size, size);

    // Rich spherical Fresnel edge darkening (gives heavy 3D blown-glass curvature)
    const edge = ctx.createRadialGradient(cx, cy, r * 0.42, cx, cy, r);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(0.64, 'rgba(0,0,0,0.34)');
    edge.addColorStop(0.86, palette.fresnelRim);
    edge.addColorStop(0.95, 'rgba(0,0,0,0.82)');
    edge.addColorStop(1, 'rgba(0,0,0,0.96)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, size, size);

    // Signature D2R Glossy Upper-Center Glass Dome Highlight
    const domeSpec = ctx.createRadialGradient(cx * 0.94, cy * 0.42, 2 * sScale2, cx * 0.98, cy * 0.50, r * 0.60);
    domeSpec.addColorStop(0.0, 'rgba(255, 255, 255, 0.78)');
    domeSpec.addColorStop(0.20, 'rgba(255, 255, 255, 0.32)');
    domeSpec.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)');
    domeSpec.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = domeSpec;
    ctx.beginPath();
    ctx.ellipse(cx * 0.96, cy * 0.46, r * 0.50, r * 0.31, -0.14, 0, Math.PI * 2);
    ctx.fill();

    // Soft curved upper glass rim sheen (full arc)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6 * sScale2, -Math.PI * 0.84, -Math.PI * 0.16);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 4.8 * sScale2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Signature thick translucent glass crescent reflection (top-left curved specular band, tapering ends)
    const cresGrad = ctx.createLinearGradient(cx - r * 0.88, cy - r * 0.34, cx - r * 0.12, cy - r * 0.98);
    cresGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
    cresGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.34)');
    cresGrad.addColorStop(0.56, 'rgba(255, 255, 255, 0.74)');
    cresGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0.40)');
    cresGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.beginPath();
    ctx.arc(cx, cy, r - 13 * sScale2, -Math.PI * 0.88, -Math.PI * 0.24);
    ctx.strokeStyle = cresGrad;
    ctx.lineWidth = 8.6 * sScale2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Razor-thin inner crescent specular edge kissing the thick band
    ctx.beginPath();
    ctx.arc(cx, cy, r - 20.5 * sScale2, -Math.PI * 0.80, -Math.PI * 0.36);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = 2.2 * sScale2;
    ctx.stroke();
    ctx.restore();

    // Crisp bright blown-glass window reflection glint + soft bloom + satellite spark
    const glintGlow = ctx.createRadialGradient(cx * 0.84, cy * 0.36, 0, cx * 0.84, cy * 0.36, 22 * sScale2);
    glintGlow.addColorStop(0.0, 'rgba(255, 255, 255, 0.42)');
    glintGlow.addColorStop(0.42, 'rgba(255, 255, 255, 0.12)');
    glintGlow.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glintGlow;
    ctx.beginPath();
    ctx.arc(cx * 0.84, cy * 0.36, 22 * sScale2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx * 0.84, cy * 0.36, 7.8 * sScale2, 4.4 * sScale2, -0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx * 1.64, cy * 0.30, 2.8 * sScale2, 1.7 * sScale2, 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.44)';
    ctx.fill();

    // Bottom-right curved internal caustic bounce & glass thickness rim-light
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = palette.rimReflect;
    ctx.shadowBlur = 12 * sScale2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 8 * sScale2, Math.PI * 0.14, Math.PI * 0.46);
    ctx.strokeStyle = palette.rimReflect;
    ctx.lineWidth = 4.4 * sScale2;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 15.5 * sScale2, Math.PI * 0.22, Math.PI * 0.42);
    ctx.strokeStyle = palette.causticHi;
    ctx.lineWidth = 2.0 * sScale2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 4 * sScale2, Math.PI * 0.56, Math.PI * 0.80);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2.2 * sScale2;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function updateOrbs(dt, t) {
    const p = SOA.State.player;
    if (!p) return;
    const rawHp = (p.hp || 0) / Math.max(1, p.maxHp || 1);
    const rawMp = (p.mp || 0) / Math.max(1, p.maxMp || 1);
    const hpPct = Number.isFinite(rawHp) ? M.clamp(rawHp, 0, 1) : 1;
    const mpPct = Number.isFinite(rawMp) ? M.clamp(rawMp, 0, 1) : 1;
    const safeDt = Number.isFinite(dt) ? M.clamp(dt, 0.001, 0.1) : 0.016;

    if (!Number.isFinite(displayHpPct)) displayHpPct = hpPct;
    if (!Number.isFinite(trailHpPct)) trailHpPct = hpPct;
    if (!Number.isFinite(displayMpPct)) displayMpPct = mpPct;

    displayHpPct = M.lerp(displayHpPct, hpPct, M.clamp(safeDt * 10, 0, 1));
    trailHpPct = trailHpPct > hpPct ? Math.max(hpPct, trailHpPct - safeDt * 0.45) : hpPct;
    displayMpPct = M.lerp(displayMpPct, mpPct, M.clamp(safeDt * 10, 0, 1));

    const hpSafe = Number.isFinite(displayHpPct) ? displayHpPct : hpPct;
    const mpSafe = Number.isFinite(displayMpPct) ? displayMpPct : mpPct;

    drawLiquidOrb(hpOrbCtx, 256, hpSafe, trailHpPct, t, {
      emptyTop: '#160405', emptyBot: '#040102',
      liqTop: '#e22a1e', liqMid: '#9e0b10', liqDeep: '#620609', liqGlow: '#4a0406',
      nebulaCore: 'rgba(236, 48, 24, 0.52)', nebulaMid: 'rgba(148, 8, 12, 0.36)',
      causticHi: 'rgba(255, 128, 78, 0.28)', fresnelRim: 'rgba(180, 26, 20, 0.30)',
      innerCore: `rgba(245, 58, 34, ${(0.18 + hpSafe * 0.28).toFixed(2)})`,
      swirl: 'rgba(58, 2, 6, 0.48)', crest: 'rgba(255, 206, 178, 0.82)',
      meniscusGlow: 'rgba(255, 128, 84, 0.34)', meniscusMid: 'rgba(220, 48, 28, 0.15)',
      rimReflect: 'rgba(232, 86, 54, 0.46)',
      bottomBounce: `rgba(218, 42, 22, ${(0.22 + hpSafe * 0.26).toFixed(2)})`
    }, hpBubbles, false);

    drawLiquidOrb(mpOrbCtx, 256, mpSafe, mpSafe, t, {
      emptyTop: '#05091a', emptyBot: '#010207',
      liqTop: '#2e6cf2', liqMid: '#11379e', liqDeep: '#0a1f74', liqGlow: '#071442',
      nebulaCore: 'rgba(66, 134, 255, 0.52)', nebulaMid: 'rgba(28, 56, 198, 0.38)',
      causticHi: 'rgba(146, 204, 255, 0.28)', fresnelRim: 'rgba(42, 102, 238, 0.32)',
      innerCore: `rgba(68, 138, 255, ${(0.18 + mpSafe * 0.28).toFixed(2)})`,
      swirl: 'rgba(14, 16, 98, 0.46)', crest: 'rgba(192, 228, 255, 0.84)',
      meniscusGlow: 'rgba(132, 190, 255, 0.34)', meniscusMid: 'rgba(56, 122, 240, 0.15)',
      rimReflect: 'rgba(96, 158, 255, 0.48)',
      bottomBounce: `rgba(48, 110, 245, ${(0.22 + mpSafe * 0.26).toFixed(2)})`
    }, mpMotes, true);
  }

  // --------------------------------------------------------------------------
  // Top-Right Fog-of-War Minimap
  // --------------------------------------------------------------------------
  function getTileAt(map, tx, tz) {
    if (!map || !map.tiles) return 0;
    const w = map.width || map.w || 0;
    const h = map.height || map.h || 0;
    if (tx < 0 || tz < 0 || tx >= w || tz >= h) return 0;
    if (Array.isArray(map.tiles[0])) {
      return map.tiles[tz][tx] || 0;
    }
    return map.tiles[tz * w + tx] || 0;
  }

  function isTileExplored(map, tx, tz) {
    if (!map || !map.explored) return true;
    const w = map.width || map.w || 0;
    const h = map.height || map.h || 0;
    if (tx < 0 || tz < 0 || tx >= w || tz >= h) return false;
    if (Array.isArray(map.explored[0])) {
      return !!map.explored[tz][tx];
    }
    return !!map.explored[tz * w + tx];
  }

  let lastMinimapMapRef = null;
  let lastMinimapRevealTX = -9999;
  let lastMinimapRevealTZ = -9999;

  function ensureMinimapReveal(map, tx, tz, radius) {
    if (!map || !map.explored) return;
    const w = map.width || map.w || 0;
    const h = map.height || map.h || 0;
    if (w <= 0 || h <= 0) return;
    const r = radius || 12;
    const r2 = r * r;
    const z0 = Math.max(0, tz - r);
    const z1 = Math.min(h - 1, tz + r);
    const x0 = Math.max(0, tx - r);
    const x1 = Math.min(w - 1, tx + r);
    const is2D = Array.isArray(map.explored[0]);
    for (let z = z0; z <= z1; z++) {
      const dz = z - tz;
      for (let x = x0; x <= x1; x++) {
        const dx = x - tx;
        if (dx * dx + dz * dz <= r2) {
          if (is2D) map.explored[z][x] = 1;
          else map.explored[z * w + x] = 1;
        }
      }
    }
  }

  function drawMinimap(t) {
    if (!minimapCtx) return;
    const map = SOA.State.map;
    const p = SOA.State.player;
    const S = 180;
    minimapCtx.fillStyle = '#09080d';
    minimapCtx.fillRect(0, 0, S, S);
    if (!map || !p) return;

    const w = map.width || map.w || 0;
    const h = map.height || map.h || 0;
    if (w <= 0 || h <= 0) return;

    const ts = SOA.TILE_SIZE || 2.0;
    const pxTile = (p.x || 0) / ts;
    const pzTile = (p.z || 0) / ts;
    const ptx = Math.floor(pxTile);
    const ptz = Math.floor(pzTile);
    const biomeId = map.biomeId || SOA.State.biomeId || 'town';

    // Immediately reveal a generous radius around player on floor entry, teleport, or tile change
    if (biomeId !== 'town') {
      const mapChanged = map !== lastMinimapMapRef;
      const movedTile = ptx !== lastMinimapRevealTX || ptz !== lastMinimapRevealTZ;
      const underUnexplored = !isTileExplored(map, ptx, ptz);
      if (mapChanged || movedTile || underUnexplored) {
        lastMinimapMapRef = map;
        lastMinimapRevealTX = ptx;
        lastMinimapRevealTZ = ptz;
        ensureMinimapReveal(map, ptx, ptz, 13);
        const boss = SOA.State.bossActive;
        if (boss && boss.hp > 0) {
          const btx = Math.floor((boss.x || 0) / ts);
          const btz = Math.floor((boss.z || 0) / ts);
          if (Math.hypot(btx - ptx, btz - ptz) < 22) {
            ensureMinimapReveal(map, btx, btz, 11);
          }
        }
      }
    }

    const pxPerTile = 4.2;
    const cx = S / 2;
    const cy = S / 2;
    const T = SOA.TILES || {};

    const minX = Math.max(0, Math.floor(pxTile - cx / pxPerTile - 1));
    const maxX = Math.min(w - 1, Math.ceil(pxTile + cx / pxPerTile + 1));
    const minZ = Math.max(0, Math.floor(pzTile - cy / pxPerTile - 1));
    const maxZ = Math.min(h - 1, Math.ceil(pzTile + cy / pxPerTile + 1));

    const isWalkableMM = (tl) => tl === T.FLOOR || tl === T.CARPET || tl === T.GRASS || tl === T.COBBLE || tl === T.BRIDGE || tl === T.STAIRS_DOWN || tl === T.STAIRS_UP || tl === T.WAYPOINT;

    // Biome-tuned dungeon minimap palette (atmospheric dark-slate floors & carved wall contours)
    const dungeonThemes = {
      cathedral: { floorA: '#1b2230', floorB: '#1f2737', carpet: '#57222b', wall: '#283142', contour: '#394458', rim: 'rgba(138, 158, 192, 0.58)' },
      catacombs: { floorA: '#16241d', floorB: '#1a2a22', carpet: '#2c3d2d', wall: '#22332a', contour: '#324a3e', rim: 'rgba(124, 168, 144, 0.54)' },
      molten:    { floorA: '#261816', floorB: '#2c1c19', carpet: '#4d231d', wall: '#36231e', contour: '#47312a', rim: 'rgba(178, 126, 102, 0.56)' }
    };
    const dTheme = dungeonThemes[biomeId] || null;

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const tile = getTileAt(map, x, z);
        if (tile === T.VOID) continue;
        const explored = isTileExplored(map, x, z);
        const isWallTile = tile === T.WALL || tile === T.PILLAR;

        // Also show faint carved wall contour directly bordering explored walkable tiles
        let borderExploredWall = false;
        if (!explored && isWallTile) {
          borderExploredWall =
            (isTileExplored(map, x, z - 1) && isWalkableMM(getTileAt(map, x, z - 1))) ||
            (isTileExplored(map, x, z + 1) && isWalkableMM(getTileAt(map, x, z + 1))) ||
            (isTileExplored(map, x - 1, z) && isWalkableMM(getTileAt(map, x - 1, z))) ||
            (isTileExplored(map, x + 1, z) && isWalkableMM(getTileAt(map, x + 1, z)));
        }
        if (!explored && !borderExploredWall) continue;

        let col = dTheme ? dTheme.floorA : '#252129';
        if (tile === T.FLOOR) {
          col = dTheme ? (((x + z) & 1) === 0 ? dTheme.floorA : dTheme.floorB) : '#322d36';
        } else if (isWallTile) {
          col = dTheme ? (borderExploredWall ? dTheme.contour : dTheme.wall) : '#423d3b';
        } else if (tile === T.CARPET) {
          col = dTheme ? dTheme.carpet : '#6b2525';
        } else if (tile === T.LAVA) {
          col = Math.sin(t * 2.8 + x * 0.65 + z * 0.55) > 0.2 ? '#c24614' : '#8f2e0d';
        } else if (tile === T.WATER) {
          col = Math.sin(t * 2.0 + x * 0.6 + z * 0.45) > 0.36 ? '#2b4044' : '#1e2d30';
        } else if (tile === T.GRASS) {
          col = '#243825';
        } else if (tile === T.COBBLE) {
          col = '#45403b';
        } else if (tile === T.BRIDGE) {
          col = '#5c5246';
        } else if (tile === T.STAIRS_DOWN || tile === T.STAIRS_UP || tile === T.WAYPOINT) {
          col = '#35d2ff';
        }

        const sx = cx + (x - pxTile) * pxPerTile;
        const sy = cy + (z - pzTile) * pxPerTile;
        minimapCtx.fillStyle = col;
        minimapCtx.fillRect(sx, sy, pxPerTile + 0.4, pxPerTile + 0.4);

        // Crisp carved wall contours bordering explored walkable floor
        if (isWallTile) {
          const edgeCol = dTheme ? dTheme.rim : 'rgba(208, 194, 166, 0.60)';
          const nWalk = isTileExplored(map, x, z - 1) && isWalkableMM(getTileAt(map, x, z - 1));
          const sWalk = isTileExplored(map, x, z + 1) && isWalkableMM(getTileAt(map, x, z + 1));
          const wWalk = isTileExplored(map, x - 1, z) && isWalkableMM(getTileAt(map, x - 1, z));
          const eWalk = isTileExplored(map, x + 1, z) && isWalkableMM(getTileAt(map, x + 1, z));
          if (nWalk || sWalk || wWalk || eWalk) {
            if (dTheme) {
              minimapCtx.fillStyle = dTheme.contour;
              minimapCtx.fillRect(sx, sy, pxPerTile + 0.4, pxPerTile + 0.4);
            }
            minimapCtx.fillStyle = edgeCol;
            if (nWalk) minimapCtx.fillRect(sx, sy, pxPerTile + 0.4, 1.15);
            if (sWalk) minimapCtx.fillRect(sx, sy + pxPerTile - 0.85, pxPerTile + 0.4, 1.15);
            if (wWalk) minimapCtx.fillRect(sx, sy, 1.15, pxPerTile + 0.4);
            if (eWalk) minimapCtx.fillRect(sx + pxPerTile - 0.85, sy, 1.15, pxPerTile + 0.4);
          }
        }
      }
    }

    const toMM = (wx, wz) => [cx + (wx / ts - pxTile) * pxPerTile, cy + (wz / ts - pzTile) * pxPerTile];

    // Special tiles (waypoints / stairs)
    const specials = [
      map.stairsDown && { x: map.stairsDown.x, z: map.stairsDown.z, col: '#40d9ff' },
      map.stairsUp && { x: map.stairsUp.x, z: map.stairsUp.z, col: '#9ee8ff' },
      map.waypoint && { x: map.waypoint.x, z: map.waypoint.z, col: '#47f5ff' },
      SOA.State.townPortal && SOA.State.townPortal.floor === SOA.State.floor && { x: SOA.State.townPortal.x, z: SOA.State.townPortal.z, col: '#69c2ff' }
    ];
    specials.forEach(sp => {
      if (!sp) return;
      const [sx, sy] = toMM(sp.x, sp.z);
      if (sx < 0 || sx > S || sy < 0 || sy > S) return;
      minimapCtx.save();
      minimapCtx.translate(sx, sy);
      minimapCtx.rotate(Math.PI / 4);
      minimapCtx.fillStyle = sp.col;
      minimapCtx.fillRect(-3, -3, 6, 6);
      minimapCtx.restore();
    });

    // Chests (Gold dots)
    (SOA.State.chests || []).forEach(ch => {
      if (ch.opened) return;
      if (!isTileExplored(map, Math.floor(ch.x / ts), Math.floor(ch.z / ts))) return;
      const [sx, sy] = toMM(ch.x, ch.z);
      minimapCtx.fillStyle = '#ffd447';
      minimapCtx.fillRect(sx - 2, sy - 2, 4, 4);
    });

    // NPCs (Emerald dots)
    (SOA.State.npcs || []).forEach(npc => {
      const [sx, sy] = toMM(npc.x, npc.z);
      minimapCtx.beginPath();
      minimapCtx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      minimapCtx.fillStyle = '#3fd48a';
      minimapCtx.fill();
      minimapCtx.strokeStyle = '#082618';
      minimapCtx.lineWidth = 1;
      minimapCtx.stroke();
    });

    // Enemies (Red dots; pulsing skull ring for Boss)
    (SOA.State.enemies || []).forEach(en => {
      if (!en || en.hp <= 0) return;
      const [sx, sy] = toMM(en.x, en.z);
      if (sx < -4 || sx > S + 4 || sy < -4 || sy > S + 4) return;
      if (en.isBoss) {
        const pulse = 5.5 + Math.sin(t * 7) * 2.0;
        minimapCtx.beginPath();
        minimapCtx.arc(sx, sy, pulse, 0, Math.PI * 2);
        minimapCtx.strokeStyle = '#ff5436';
        minimapCtx.lineWidth = 1.6;
        minimapCtx.stroke();
        minimapCtx.fillStyle = '#ffdf85';
        minimapCtx.font = 'bold 11px serif';
        minimapCtx.textAlign = 'center';
        minimapCtx.textBaseline = 'middle';
        minimapCtx.fillText('☠', sx, sy + 0.5);
      } else {
        minimapCtx.beginPath();
        minimapCtx.arc(sx, sy, en.isElite ? 3.2 : 2.1, 0, Math.PI * 2);
        minimapCtx.fillStyle = en.isElite ? '#ffaa2b' : '#e6332e';
        minimapCtx.fill();
      }
    });

    // Player facing chevron (07_combat.js stores facing angle as p.ry)
    const yaw = p.ry !== undefined ? p.ry : (p.yaw !== undefined ? p.yaw : (p.rotY || 0));
    minimapCtx.save();
    minimapCtx.translate(cx, cy);
    minimapCtx.rotate(yaw);
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, -6.5);
    minimapCtx.lineTo(4.6, 4.6);
    minimapCtx.lineTo(0, 2.0);
    minimapCtx.lineTo(-4.6, 4.6);
    minimapCtx.closePath();
    minimapCtx.fillStyle = '#fff6dc';
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#000';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
    minimapCtx.restore();

    // Subtle dark-stone radial edge vignette over automap
    const mmVig = minimapCtx.createRadialGradient(cx, cy, S * 0.34, cx, cy, S * 0.62);
    mmVig.addColorStop(0, 'rgba(0,0,0,0)');
    mmVig.addColorStop(1, 'rgba(5,4,8,0.62)');
    minimapCtx.fillStyle = mmVig;
    minimapCtx.fillRect(0, 0, S, S);
  }

  // --------------------------------------------------------------------------
  // World-Space Overlay Canvas (Floating Numbers, Loot Labels, Vignette)
  // --------------------------------------------------------------------------
  function worldToScreen(x, y, z) {
    if (SOA.Renderer && typeof SOA.Renderer.worldToScreen === 'function') {
      try {
        const s = SOA.Renderer.worldToScreen(x, y, z);
        if (!s) return null;
        if (s.visible === false) return null;
        return s;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function renderOverlay(t) {
    if (!overlayCtx || !overlayCanvas) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    overlayCtx.clearRect(0, 0, W, H);

    const prevHit = (!pointerOverUI && SOA.State.mode === 'playing' && !SOA.State.activeModal)
      ? hitTestLootLabel(lastMouseX, lastMouseY)
      : null;
    lootLabelRects = [];

    if (SOA.State.mode === 'title') {
      if (currentTooltipData && currentTooltipData.source === 'worldLoot') hideTooltip();
      return;
    }
    const p = SOA.State.player;
    if (!p) {
      if (currentTooltipData && currentTooltipData.source === 'worldLoot') hideTooltip();
      return;
    }

    // 1. Low-Health Dramatic Pulsing Crimson Vignette
    const hpRatio = (p.hp || 0) / Math.max(1, p.maxHp || 1);
    if (hpRatio < 0.30 && SOA.State.mode === 'playing') {
      const intensity = M.clamp((0.30 - hpRatio) / 0.30, 0, 1);
      const pulse = 0.68 + 0.32 * Math.sin(t * 6.0);
      const alpha = (0.28 + intensity * 0.42) * pulse;
      const g = overlayCtx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.66);
      g.addColorStop(0, 'rgba(120, 0, 0, 0)');
      g.addColorStop(1, `rgba(175, 10, 10, ${alpha.toFixed(3)})`);
      overlayCtx.fillStyle = g;
      overlayCtx.fillRect(0, 0, W, H);
    }

    // 2. Enemy Overhead Mini Health Bars (damaged non-boss enemies)
    (SOA.State.enemies || []).forEach(en => {
      if (!en || en.hp <= 0 || en.isBoss) return;
      if (en.hp >= (en.maxHp || en.hp)) return;
      const s = worldToScreen(en.x, (en.height || 2.1) + 0.45, en.z);
      if (!s || s.x < -50 || s.x > W + 50 || s.y < -50 || s.y > H + 50) return;
      const bw = en.isElite ? 52 : 38;
      const bh = en.isElite ? 6 : 4;
      const bx = Math.round(s.x - bw / 2);
      const by = Math.round(s.y);
      const frac = M.clamp(en.hp / Math.max(1, en.maxHp || 1), 0, 1);
      overlayCtx.fillStyle = 'rgba(0,0,0,0.82)';
      overlayCtx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      overlayCtx.fillStyle = en.isElite ? '#ffaa2b' : '#d92620';
      overlayCtx.fillRect(bx, by, Math.round(bw * frac), bh);
      if (en.isElite) {
        overlayCtx.strokeStyle = 'rgba(255,215,90,0.75)';
        overlayCtx.lineWidth = 1;
        overlayCtx.strokeRect(bx - 1, by - 1, bw + 2, bh + 2);
      }
    });

    // 3. NPC Overhead Titles & Quest Exclamation Marks
    const readyQ = countReadyQuests();
    (SOA.State.npcs || []).forEach(npc => {
      const s = worldToScreen(npc.x, 2.55, npc.z);
      if (!s || s.x < -80 || s.x > W + 80 || s.y < -60 || s.y > H + 60) return;
      const name = npc.name || npc.role || 'NPC';
      overlayCtx.save();
      overlayCtx.font = 'bold 12px Georgia, serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.textBaseline = 'middle';
      const tw = overlayCtx.measureText(name).width + 14;
      overlayCtx.fillStyle = 'rgba(10, 8, 12, 0.78)';
      overlayCtx.strokeStyle = 'rgba(200, 162, 86, 0.65)';
      overlayCtx.lineWidth = 1;
      overlayCtx.fillRect(s.x - tw / 2, s.y - 10, tw, 19);
      overlayCtx.strokeRect(s.x - tw / 2, s.y - 10, tw, 19);
      overlayCtx.fillStyle = '#f3dfb0';
      overlayCtx.fillText(name, s.x, s.y);

      const isQuestNpc = /elder|aldric|quest/i.test(String(npc.id || '') + ' ' + name);
      if (isQuestNpc && readyQ > 0) {
        const bob = Math.sin(t * 5) * 4;
        overlayCtx.font = 'bold 26px Georgia, serif';
        overlayCtx.fillStyle = '#ffd847';
        overlayCtx.strokeStyle = '#000';
        overlayCtx.lineWidth = 3;
        overlayCtx.strokeText('!', s.x, s.y - 28 + bob);
        overlayCtx.fillText('!', s.x, s.y - 28 + bob);
      }
      overlayCtx.restore();
    });

    // 4. Diablo-Style Ground Loot Nameplates (with overlap nudging)
    const hoveredLoot = SOA.State.mouse && SOA.State.mouse.hoveredLoot;
    const showAll = !!SOA.State.showAllLootLabels;
    const drops = SOA.State.lootDrops || SOA.State.loot || [];
    const lootLabels = [];
    drops.forEach(drop => {
      if (!drop) return;
      const it = drop.item;
      const isGold = drop.kind === 'gold' || drop.type === 'gold';
      const isShards = drop.kind === 'shards' || drop.type === 'shards';
      const isPotion = drop.kind === 'potion' || drop.type === 'potion';
      const r = it ? (it.rarity || 'common') : (isShards ? 'epic' : (drop.rarity || 'common'));
      const isHigh = r === 'legendary' || r === 'epic';
      const isHover = hoveredLoot === drop || (prevHit && prevHit.loot === drop);
      if (!showAll && !isHigh && !isHover) return;

      const s = worldToScreen(drop.x, 0.72, drop.z);
      if (!s || s.x < -80 || s.x > W + 80 || s.y < -40 || s.y > H + 40) return;
      let label;
      let color;
      if (isGold) {
        label = `${formatNum(drop.amount || drop.gold || 0)} Gold`;
        color = '#ffd966';
      } else if (isShards) {
        const amt = drop.amount || 1;
        label = drop.label || `${formatNum(amt)} Ash Shard${amt > 1 ? 's' : ''}`;
        color = '#c78cff';
      } else if (isPotion) {
        label = drop.label || 'Potion';
        color = '#e06c75';
      } else if (it) {
        label = it.name + (it.temper > 0 ? ` +${it.temper}` : '');
        color = (SOA.RARITY[r] && SOA.RARITY[r].color) || '#c8c4bc';
      } else {
        label = drop.label || `${formatNum(drop.amount || drop.gold || 0)} Gold`;
        color = '#ffd966';
      }
      lootLabels.push({ drop, sx: s.x, sy: s.y, label, color, r });
    });

    // Sort bottom-to-top and nudge overlapping pills upward
    lootLabels.sort((a, b) => b.sy - a.sy);
    overlayCtx.save();
    overlayCtx.font = 'bold 11.5px "Segoe UI", sans-serif';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';

    const placed = [];
    for (let i = 0; i < lootLabels.length; i++) {
      const L = lootLabels[i];
      const padX = 8;
      const w = Math.round(overlayCtx.measureText(L.label).width + padX * 2);
      const h = 20;
      let x = Math.round(L.sx - w / 2);
      let y = Math.round(L.sy - h / 2);
      for (let j = 0; j < placed.length; j++) {
        const q = placed[j];
        if (x < q.x + q.w + 4 && x + w + 4 > q.x && y < q.y + q.h + 2 && y + h + 2 > q.y) {
          y = q.y - h - 3;
        }
      }
      const rect = { x, y, w, h, loot: L.drop };
      placed.push(rect);
      lootLabelRects.push(rect);

      overlayCtx.fillStyle = L.r === 'legendary' ? 'rgba(26, 12, 4, 0.90)' : 'rgba(8, 7, 11, 0.86)';
      overlayCtx.fillRect(x, y, w, h);
      overlayCtx.strokeStyle = L.color;
      overlayCtx.lineWidth = L.r === 'legendary' ? 1.8 : 1.1;
      overlayCtx.strokeRect(x, y, w, h);
      overlayCtx.fillStyle = L.color;
      overlayCtx.fillText(L.label, x + w / 2, y + h / 2 + 0.5);
    }
    overlayCtx.restore();

    // Per-frame stale ground-loot tooltip guard
    if (currentTooltipData && currentTooltipData.source === 'worldLoot') {
      const ref = currentTooltipData.lootRef;
      const invalidState = SOA.State.mode !== 'playing' || !!SOA.State.activeModal || pointerOverUI;
      const missingDrop = !ref || drops.indexOf(ref) === -1;
      const curHit = invalidState ? null : hitTestLootLabel(lastMouseX, lastMouseY);
      if (invalidState || missingDrop || !curHit || curHit.loot !== ref) {
        if (!invalidState && curHit && curHit.loot && curHit.loot.item && drops.indexOf(curHit.loot) !== -1) {
          showItemTooltip(curHit.loot.item, lastMouseX, lastMouseY, {
            hint: 'Click to Pick Up',
            source: 'worldLoot',
            lootRef: curHit.loot
          });
        } else {
          hideTooltip();
        }
      }
    }

    // 5. Interactable Hover Prompt (Shrine, Stairs, Portal, Chest, Waypoint)
    const inter = SOA.State.mouse && SOA.State.mouse.hoveredInteractable;
    if (inter) {
      const s = worldToScreen(inter.x, (inter.height || 1.6) + 0.65, inter.z);
      if (s) {
        const text = `[Click / F] ${inter.label || inter.name || 'Interact'}`;
        overlayCtx.save();
        overlayCtx.font = 'bold 12px Georgia, serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'middle';
        const tw = overlayCtx.measureText(text).width + 18;
        overlayCtx.fillStyle = 'rgba(10, 9, 14, 0.88)';
        overlayCtx.strokeStyle = '#e4c475';
        overlayCtx.lineWidth = 1.2;
        overlayCtx.fillRect(s.x - tw / 2, s.y - 12, tw, 24);
        overlayCtx.strokeRect(s.x - tw / 2, s.y - 12, tw, 24);
        overlayCtx.fillStyle = '#fff0c8';
        overlayCtx.fillText(text, s.x, s.y);
        overlayCtx.restore();
      }
    }

    // 6. Floating Combat Texts (Damage, Crits, Heals, Mana, XP — clamped clear of top-right minimap)
    drawFloatingTexts(W, H);
  }

  function drawFloatingTexts(W, H) {
    const texts = SOA.State.floatingTexts || [];
    if (!overlayCtx || texts.length === 0) return;

    const now = performance.now();
    const suppressPhaseTitle = activeBossPhaseTitle && now < activeBossPhaseUntil;
    const mmLeft = W - 245;
    const mmBottom = 255;

    overlayCtx.save();
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';
    for (let i = 0; i < texts.length; i++) {
      const ft = texts[i];
      if (!ft) continue;
      const label = String(ft.text != null ? ft.text : (ft.value != null ? ft.value : ''));
      if (!label) continue;
      if (suppressPhaseTitle && label.trim().toUpperCase() === activeBossPhaseTitle) continue;

      const s = worldToScreen(ft.x, ft.y != null ? ft.y : 2.0, ft.z);
      if (!s) continue;
      const life = ft.life != null ? ft.life : 1;
      const maxLife = ft.maxLife || 1;
      const alpha = M.clamp(life / Math.max(0.2, maxLife * 0.45), 0, 1);
      const isCrit = !!ft.isCrit || ft.kind === 'crit';
      const scaleMult = Number.isFinite(ft.scale) ? ft.scale : 1.0;
      const baseSize = ft.size || (isCrit ? 22 : Math.round(14 * scaleMult));
      const col = ft.color || (isCrit ? '#ffd447' : ft.kind === 'heal' ? '#3fd48a' : ft.kind === 'mana' ? '#5fa4ff' : ft.kind === 'xp' ? '#f3dfa0' : '#f2ece1');
      const pop = isCrit && (maxLife - life) < 0.14 ? 1.28 : 1.0;

      overlayCtx.globalAlpha = alpha;
      overlayCtx.font = `bold ${Math.round(baseSize * pop)}px Georgia, serif`;
      overlayCtx.lineWidth = isCrit ? 4 : 3;
      overlayCtx.strokeStyle = 'rgba(0, 0, 0, 0.92)';

      const halfW = overlayCtx.measureText(label).width * 0.5 + 8;
      let fx = s.x;
      let fy = s.y;

      // Clamp/avoid top-right minimap & area header zone (x > W - 245 && y < 255)
      if (fx + halfW > mmLeft && fy < mmBottom) {
        const shiftedLeft = mmLeft - halfW - 6;
        if (shiftedLeft >= Math.max(halfW + 12, W * 0.38)) {
          fx = shiftedLeft;
        } else {
          fy = Math.max(fy, mmBottom + 14);
        }
      }
      fx = M.clamp(fx, halfW + 8, W - halfW - 8);
      fy = M.clamp(fy, 22, H - 148);

      overlayCtx.strokeText(label, fx, fy);
      overlayCtx.fillStyle = col;
      overlayCtx.fillText(label, fx, fy);
    }
    overlayCtx.globalAlpha = 1;
    overlayCtx.restore();
  }

  // --------------------------------------------------------------------------
  // Main Per-Frame Update & Init
  // --------------------------------------------------------------------------
  let hudSyncAccum = 0;

  function init() {
    if (initialized) return;
    initialized = true;
    loadPersistedSettings();
    try { applyGraphicsQualitySetting(getGraphicsQuality()); } catch (_) {}
    applyAudioVolumes();
    paintUITextures();
    buildDOM();
    showScreen(SOA.State.mode || 'title');
  }

  function update(arg1, arg2) {
    if (!initialized) init();
    const rawDt = (typeof arg1 === 'object' && arg1 !== null) ? arg2 : arg1;
    const safeDt = (typeof rawDt === 'number' && Number.isFinite(rawDt))
      ? Math.min(0.1, Math.max(0.001, rawDt))
      : 0.016;
    const t = (SOA.State && Number.isFinite(SOA.State.time)) ? SOA.State.time : performance.now() / 1000;

    if (SOA.State.mode === 'title') {
      renderOverlay(t);
      return;
    }

    updateOrbs(safeDt, t);
    updateTargetBar(safeDt);
    drawMinimap(t);
    renderOverlay(t);

    hudSyncAccum += safeDt;
    if (hudSyncAccum >= 0.05) {
      hudSyncAccum = 0;
      updateHUD();
    }
  }

  SOA.UI = {
    init,
    update,
    openModal,
    closeModal,
    refreshModal,
    showToast,
    showScreen,
    hideTooltip,
    isPointerOverUI() {
      return pointerOverUI;
    }
  };
})(window);
