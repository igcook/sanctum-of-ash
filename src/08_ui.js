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
  // 2x Retina D2R-Grade Weathered Basalt & Tarnished Bronze Orb Statues
  // Deep chiaroscuro charcoal-basalt stone, realistic classical angel profile,
  // menacing chiseled gargoyle (no cartoon eyes), bronze armlets & orb rim glow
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

  function paintStoneForm(ctx, pathFn, x0, y0, x1, y1, stops, rimCol, shadowOpts) {
    ctx.save();
    if (shadowOpts) {
      ctx.shadowColor = shadowOpts.color || 'rgba(4,3,6,0.78)';
      ctx.shadowBlur = shadowOpts.blur || 10;
      ctx.shadowOffsetX = shadowOpts.ox || 0;
      ctx.shadowOffsetY = shadowOpts.oy || 4;
    }
    ctx.beginPath();
    pathFn(ctx);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();

    if (rimCol) {
      ctx.save();
      ctx.beginPath();
      pathFn(ctx);
      ctx.clip();
      ctx.strokeStyle = rimCol;
      ctx.lineWidth = 2.2;
      ctx.translate(1.0, 1.0);
      ctx.stroke();
      ctx.restore();
    }
  }

  function applyBasaltFinish(ctx, W, H, seed, bounceRGBA, rimEdgeRGBA, bx, by, br, rimOffsetX) {
    const rng = makeSculptRNG(seed);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';

    // 1. Directional colored rim bounce from the adjacent glowing orb
    const bg = ctx.createRadialGradient(bx, by, br * 0.14, bx, by, br);
    bg.addColorStop(0.0, bounceRGBA);
    bg.addColorStop(0.45, rimEdgeRGBA);
    bg.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 2. Subtle overhead cathedral moonlight cool falloff (top-down sculptural volume)
    const topLight = ctx.createLinearGradient(0, 0, 0, H);
    topLight.addColorStop(0.0, 'rgba(175, 178, 186, 0.10)');
    topLight.addColorStop(0.42, 'rgba(0, 0, 0, 0)');
    topLight.addColorStop(1.0, 'rgba(4, 3, 6, 0.36)');
    ctx.fillStyle = topLight;
    ctx.fillRect(0, 0, W, H);

    // 3. Multi-scale weathered charcoal-basalt pitting & pale mineral dust flecks
    for (let i = 0; i < 3200; i++) {
      const px = rng() * W;
      const py = rng() * H;
      const sz = 0.7 + rng() * 2.1;
      const roll = rng();
      if (roll < 0.62) {
        ctx.fillStyle = `rgba(6, 5, 8, ${(0.08 + rng() * 0.22).toFixed(3)})`;
      } else if (roll < 0.90) {
        ctx.fillStyle = `rgba(118, 114, 108, ${(0.04 + rng() * 0.09).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(176, 168, 154, ${(0.04 + rng() * 0.08).toFixed(3)})`;
      }
      ctx.fillRect(px, py, sz, sz * (0.7 + rng() * 0.6));
    }

    // 4. Aged cathedral weathering hairline fissures
    ctx.strokeStyle = 'rgba(5, 4, 7, 0.34)';
    ctx.lineWidth = 0.9;
    for (let c = 0; c < 22; c++) {
      let cx = 24 + rng() * (W - 48);
      let cy = 36 + rng() * (H - 64);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rng() - 0.5) * 16 + (rimOffsetX || 0) * 0.4;
        cy += rng() * 13 + 3;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function paintAngelStatue(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 352
    const H = canvas.height; // 408
    ctx.clearRect(0, 0, W, H);

    // 1. Folded Gothic Cathedral Stone Wing (sweeping downward gracefully behind her shoulder)
    // Dark charcoal-basalt layered feather tiers with deep crevices & chiseled stone quills
    const paintBasaltPlume = (x0, y0, x1, y1, w, tone, bend) => {
      ctx.save();
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const mx = (x0 + x1) / 2 + nx * (bend || 0);
      const my = (y0 + y1) / 2 + ny * (bend || 0);

      // Deep crevice shadow beneath overlapping feather
      ctx.beginPath();
      ctx.moveTo(x0 - 2, y0 + 5);
      ctx.quadraticCurveTo(mx + nx * w * 0.92 - 2, my + ny * w * 0.92 + 5, x1 - 2, y1 + 5);
      ctx.quadraticCurveTo(mx - nx * w * 0.48, my - ny * w * 0.48 + 4, x0 + 1, y0 + 3);
      ctx.closePath();
      ctx.fillStyle = 'rgba(5, 4, 7, 0.78)';
      ctx.fill();

      // Chiseled basalt feather form
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(mx + nx * w * 0.76, my + ny * w * 0.76, x1, y1);
      ctx.quadraticCurveTo(mx - nx * w * 0.56, my - ny * w * 0.56, x0, y0);
      ctx.closePath();
      const g = ctx.createLinearGradient(x0, y0 - 8, x1, y1 + 6);
      if (tone === 'hi') {
        g.addColorStop(0.0, '#6c6866');
        g.addColorStop(0.38, '#464345');
        g.addColorStop(0.82, '#242226');
        g.addColorStop(1.0, '#121015');
      } else if (tone === 'mid') {
        g.addColorStop(0.0, '#555253');
        g.addColorStop(0.45, '#343236');
        g.addColorStop(1.0, '#141217');
      } else {
        g.addColorStop(0.0, '#3c393c');
        g.addColorStop(0.50, '#232126');
        g.addColorStop(1.0, '#0f0e12');
      }
      ctx.fillStyle = g;
      ctx.fill();

      // Carved stone barbs & subtle moonlit quill edge
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(x0 + dx * 0.05, y0 + dy * 0.05);
      ctx.quadraticCurveTo(mx + nx * w * 0.14, my + ny * w * 0.14, x1 - dx * 0.06, y1 - dy * 0.06);
      ctx.strokeStyle = tone === 'hi'
        ? 'rgba(164, 158, 150, 0.44)'
        : tone === 'mid'
          ? 'rgba(128, 123, 118, 0.28)'
          : 'rgba(92, 88, 86, 0.18)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(6, 5, 8, 0.42)';
      ctx.lineWidth = 0.9;
      for (let t = 0.16; t < 0.88; t += 0.13) {
        const px = x0 + dx * t;
        const py = y0 + dy * t;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + nx * w * 0.68 + dx * 0.05, py + ny * w * 0.68 + dy * 0.05);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    };

    // Dark recessed wing back-silhouette (anchors feather gaps in deep shadow)
    paintStoneForm(ctx, c => {
      c.moveTo(164, 134);
      c.bezierCurveTo(118, 116, 74, 148, 66, 212);
      c.bezierCurveTo(60, 272, 78, 336, 128, 366);
      c.lineTo(176, 356);
      c.closePath();
    }, 68, 126, 174, 364, [[0, '#2a282c'], [0.55, '#17151a'], [1, '#0b0a0e']], null, { blur: 14, ox: -3, oy: 6 });

    // Tier 3: Long sweeping lower primary stone plumes hugging her flank
    const tier3 = [
      [152, 166, 70,  234, 19, 'lo',  -11],
      [150, 182, 66,  264, 20, 'mid', -10],
      [148, 198, 68,  292, 20, 'lo',   -9],
      [148, 214, 76,  318, 20, 'mid',  -8],
      [150, 228, 88,  340, 19, 'lo',   -7],
      [154, 240, 102, 356, 19, 'mid',  -6],
      [158, 250, 118, 364, 18, 'lo',   -5],
      [164, 258, 134, 366, 17, 'lo',   -4]
    ];
    for (let i = 0; i < tier3.length; i++) paintBasaltPlume(...tier3[i]);

    // Tier 2: Mid-wing secondary carved feathers
    const tier2 = [
      [158, 146, 78,  196, 19, 'mid', -10],
      [158, 158, 76,  222, 19, 'hi',   -9],
      [158, 172, 82,  248, 19, 'mid',  -8],
      [158, 188, 92,  270, 18, 'hi',   -7],
      [160, 202, 104, 288, 18, 'mid',  -6],
      [164, 216, 118, 302, 17, 'mid',  -5],
      [168, 228, 134, 310, 16, 'lo',   -4]
    ];
    for (let i = 0; i < tier2.length; i++) paintBasaltPlume(...tier2[i]);

    // Tier 1: Compact sculpted upper covert arch curving smoothly off the shoulder
    const tier1 = [
      [164, 132, 96,  148, 16, 'hi',  -7],
      [166, 140, 92,  166, 16, 'hi',  -6],
      [168, 150, 96,  186, 16, 'mid', -6],
      [170, 162, 106, 204, 15, 'hi',  -5],
      [172, 174, 118, 220, 15, 'mid', -4],
      [176, 184, 132, 232, 14, 'mid', -3]
    ];
    for (let i = 0; i < tier1.length; i++) paintBasaltPlume(...tier1[i]);

    // 2. Draped Classical Basalt Torso & Flowing Robes (hugs left contour of crimson orb)
    paintStoneForm(ctx, c => {
      c.moveTo(126, 372);
      c.bezierCurveTo(132, 298, 142, 216, 164, 166);
      c.bezierCurveTo(180, 140, 210, 138, 228, 156);
      c.bezierCurveTo(240, 184, 236, 248, 242, 372);
      c.closePath();
    }, 148, 142, 240, 368, [
      [0.0, '#625e5e'],
      [0.26, '#3e3b3f'],
      [0.64, '#211f24'],
      [1.0, '#0f0d12']
    ], 'rgba(155, 148, 140, 0.20)', { blur: 14, ox: 4, oy: 6 });

    // Sculpted vertical chiaroscuro cloth drapery ridges & valleys
    const folds = [
      [[164, 192, 152, 260, 142, 370, 166, 370, 174, 268, 182, 194], '#686464', '#222025', 0.78],
      [[182, 186, 176, 266, 170, 370, 194, 370, 198, 262, 200, 188], '#17151a', '#0a090d', 0.72],
      [[198, 184, 198, 264, 196, 370, 220, 370, 220, 258, 216, 184], '#5c5859', '#1e1c21', 0.74],
      [[216, 192, 222, 264, 224, 370, 240, 370, 238, 256, 230, 190], '#343136', '#110f14', 0.76]
    ];
    folds.forEach(([pts, hi, lo, op]) => {
      ctx.save();
      ctx.globalAlpha = op;
      paintStoneForm(ctx, c => {
        c.moveTo(pts[0], pts[1]);
        c.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]);
        c.lineTo(pts[6], pts[7]);
        c.quadraticCurveTo(pts[8], pts[9], pts[10], pts[11]);
        c.closePath();
      }, pts[0], pts[1], pts[6], pts[7], [[0, hi], [0.52, lo], [1, '#09080c']]);
      ctx.restore();
    });

    // Subtle draped diagonal mantle sash across chest
    paintStoneForm(ctx, c => {
      c.moveTo(162, 176);
      c.bezierCurveTo(186, 188, 212, 206, 234, 224);
      c.lineTo(232, 244);
      c.bezierCurveTo(206, 224, 180, 208, 156, 198);
      c.closePath();
    }, 160, 176, 234, 244, [[0, '#6a6564'], [0.5, '#3b383c'], [1, '#1a181d']]);

    // 3. Neck & Flowing Cascading Stone Hair Waves
    paintStoneForm(ctx, c => {
      c.moveTo(186, 128); c.lineTo(212, 126); c.lineTo(216, 158); c.lineTo(178, 158); c.closePath();
    }, 184, 126, 216, 158, [[0, '#5a5658'], [0.55, '#302d32'], [1, '#141217']]);

    // Back cascading hair wave over shoulder
    paintStoneForm(ctx, c => {
      c.moveTo(182, 92);
      c.bezierCurveTo(156, 118, 148, 154, 158, 198);
      c.bezierCurveTo(166, 192, 172, 176, 178, 158);
      c.bezierCurveTo(172, 134, 180, 110, 194, 96);
      c.closePath();
    }, 152, 92, 190, 198, [[0, '#5e5a5a'], [0.45, '#323034'], [1, '#131116']]);

    // 4. Refined Classical Gothic Stone Maiden Head (3/4 downcast serene profile — natural proportion)
    paintStoneForm(ctx, c => {
      c.moveTo(184, 110);
      c.bezierCurveTo(184, 86, 200, 76, 218, 82);
      c.bezierCurveTo(228, 86, 231, 96, 231, 104);
      c.quadraticCurveTo(236, 111, 237, 114); // delicate refined nose
      c.quadraticCurveTo(234, 117, 232, 118);
      c.quadraticCurveTo(234, 121, 231, 124); // soft lips
      c.quadraticCurveTo(232, 128, 228, 132); // gentle rounded chin
      c.bezierCurveTo(222, 139, 206, 141, 195, 134);
      c.bezierCurveTo(186, 127, 184, 119, 184, 110);
      c.closePath();
    }, 188, 78, 236, 138, [
      [0.0, '#787370'],
      [0.34, '#565252'],
      [0.72, '#302d31'],
      [1.0, '#161419']
    ], 'rgba(175, 168, 158, 0.24)', { blur: 9, ox: 2, oy: 4 });

    // Sculpted face planes (soft shadowed eye hollow, downcast lid, cheek highlight — ZERO cartoon lines!)
    ctx.save();
    const eyeHollow = ctx.createRadialGradient(220, 106, 1, 220, 106, 10);
    eyeHollow.addColorStop(0, 'rgba(10, 9, 13, 0.72)');
    eyeHollow.addColorStop(0.6, 'rgba(18, 16, 20, 0.34)');
    eyeHollow.addColorStop(1, 'rgba(18, 16, 20, 0)');
    ctx.fillStyle = eyeHollow;
    ctx.fillRect(208, 95, 24, 22);

    // Subtle lit brow & cheekbone relief
    const cheekHi = ctx.createRadialGradient(212, 116, 1, 212, 116, 11);
    cheekHi.addColorStop(0, 'rgba(155, 148, 140, 0.28)');
    cheekHi.addColorStop(1, 'rgba(155, 148, 140, 0)');
    ctx.fillStyle = cheekHi;
    ctx.fillRect(200, 104, 24, 24);

    // Delicate downcast stone eyelid crease & shadowed lip parting
    ctx.strokeStyle = 'rgba(12, 10, 14, 0.68)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(214, 106); ctx.quadraticCurveTo(220, 109, 226, 106.5); ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(225, 122.5); ctx.quadraticCurveTo(229, 124, 232, 122.5); ctx.stroke();
    ctx.restore();

    // Sculpted wavy stone hair crown & temple lock
    paintStoneForm(ctx, c => {
      c.moveTo(178, 114);
      c.bezierCurveTo(176, 82, 196, 68, 222, 76);
      c.bezierCurveTo(232, 80, 232, 90, 224, 92);
      c.bezierCurveTo(212, 85, 200, 90, 194, 108);
      c.bezierCurveTo(190, 126, 192, 148, 178, 174);
      c.bezierCurveTo(166, 160, 168, 134, 178, 114);
      c.closePath();
    }, 174, 72, 228, 170, [[0, '#6e6a68'], [0.46, '#3e3b3f'], [1, '#161419']], 'rgba(165, 158, 150, 0.22)');

    // Chiseled hair strand grooves
    ctx.save();
    ctx.strokeStyle = 'rgba(8, 7, 11, 0.56)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(186, 86); ctx.bezierCurveTo(176, 108, 174, 134, 168, 162);
    ctx.moveTo(196, 80); ctx.bezierCurveTo(184, 100, 184, 126, 178, 154);
    ctx.stroke();
    ctx.restore();

    // 5. Graceful Upper Arm & Hand Resting Atop Crimson Orb Rim (10:30–11:40)
    paintStoneForm(ctx, c => {
      c.moveTo(190, 160);
      c.bezierCurveTo(220, 146, 256, 124, 294, 114);
      c.bezierCurveTo(312, 110, 326, 110, 336, 115);
      c.bezierCurveTo(334, 122, 322, 124, 306, 125);
      c.bezierCurveTo(274, 130, 242, 152, 214, 178);
      c.closePath();
    }, 192, 112, 334, 174, [
      [0.0, '#726d6a'],
      [0.40, '#4a4749'],
      [0.78, '#282529'],
      [1.0, '#131116']
    ], 'rgba(182, 174, 164, 0.24)', { blur: 8, ox: 2, oy: 4 });

    // Antique tarnished bronze bicep band (signature D2R detail!)
    paintStoneForm(ctx, c => {
      c.moveTo(212, 148);
      c.lineTo(222, 143);
      c.lineTo(234, 162);
      c.lineTo(224, 168);
      c.closePath();
    }, 212, 144, 234, 166, [[0, '#9c7d48'], [0.45, '#5e4624'], [1, '#261a0e']]);

    // Delicate stone fingers curving softly along top of orb bezel
    ctx.save();
    ctx.lineCap = 'round';
    [[316, 112, 338, 116, 3.2], [314, 116, 336, 122, 2.8], [308, 120, 328, 127, 2.5]].forEach(([x1, y1, x2, y2, lw]) => {
      ctx.strokeStyle = 'rgba(6, 5, 8, 0.72)';
      ctx.lineWidth = lw + 2;
      ctx.beginPath(); ctx.moveTo(x1, y1 + 1.5); ctx.quadraticCurveTo((x1 + x2) / 2 + 2, (y1 + y2) / 2 - 1, x2, y2 + 1.5); ctx.stroke();
      ctx.strokeStyle = '#7c7672';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2 + 2, (y1 + y2) / 2 - 2, x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 6. Lower Arm & Hand Cradling Bottom-Left Orb Rim (7:15–8:15)
    paintStoneForm(ctx, c => {
      c.moveTo(182, 274);
      c.bezierCurveTo(210, 304, 248, 336, 286, 354);
      c.bezierCurveTo(302, 360, 314, 366, 312, 372);
      c.bezierCurveTo(302, 376, 282, 368, 260, 356);
      c.bezierCurveTo(226, 338, 198, 316, 174, 294);
      c.closePath();
    }, 178, 276, 312, 374, [
      [0.0, '#625e5e'],
      [0.48, '#383539'],
      [1.0, '#141217']
    ], 'rgba(155, 148, 140, 0.18)', { blur: 8, ox: 2, oy: 4 });

    // Lower bronze wrist cuff
    paintStoneForm(ctx, c => {
      c.moveTo(244, 326);
      c.lineTo(254, 332);
      c.lineTo(246, 348);
      c.lineTo(236, 342);
      c.closePath();
    }, 236, 326, 254, 348, [[0, '#8d6f3d'], [0.5, '#4e391c'], [1, '#1e140b']]);

    // Lower fingertips cradling beneath bezel
    ctx.save();
    ctx.lineCap = 'round';
    [[292, 358, 316, 366, 3.0], [284, 362, 308, 372, 2.7]].forEach(([x1, y1, x2, y2, lw]) => {
      ctx.strokeStyle = '#6c6764';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2 + 2, (y1 + y2) / 2 - 1, x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 7. Heavy Chiseled Basalt & Dark Iron Plinth Base
    paintStoneForm(ctx, c => {
      c.moveTo(82, 368); c.lineTo(298, 368); c.lineTo(314, 386); c.lineTo(66, 386); c.closePath();
    }, 82, 368, 82, 386, [[0, '#504c4c'], [0.45, '#2b282c'], [1, '#110f14']], 'rgba(150,142,134,0.18)', { blur: 10, oy: 4 });

    paintStoneForm(ctx, c => {
      c.moveTo(60, 386); c.lineTo(320, 386); c.lineTo(326, 404); c.lineTo(52, 404); c.closePath();
    }, 60, 386, 60, 404, [[0, '#2e2b2f'], [0.55, '#19171b'], [1, '#09080c']], 'rgba(110,104,98,0.12)');

    // 8. Weathered Basalt Grain & Warm Crimson Orb Rim-Bounce Glaze
    applyBasaltFinish(ctx, W, H, 1337, 'rgba(224, 38, 22, 0.34)', 'rgba(165, 22, 16, 0.12)', 346, 246, 178, 1);
  }

  function paintDemonStatue(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 352
    const H = canvas.height; // 408
    ctx.clearRect(0, 0, W, H);

    // 1. Folded Sculpted Basalt Gargoyle Bat-Wing (arching tightly along outer right edge)
    paintStoneForm(ctx, c => {
      c.moveTo(186, 166);
      c.bezierCurveTo(222, 114, 266, 94, 304, 114);
      c.bezierCurveTo(304, 152, 314, 186, 318, 224);
      c.bezierCurveTo(296, 220, 282, 238, 276, 268);
      c.bezierCurveTo(288, 286, 286, 318, 266, 348);
      c.bezierCurveTo(242, 334, 218, 326, 192, 334);
      c.bezierCurveTo(186, 286, 182, 224, 186, 166);
      c.closePath();
    }, 188, 108, 316, 344, [
      [0.0, '#4a474b'],
      [0.34, '#2b292e'],
      [0.72, '#17151a'],
      [1.0, '#0a090d']
    ], 'rgba(138, 132, 128, 0.16)', { blur: 14, ox: -4, oy: 6 });

    // Concave sculpted bat-wing leather membranes
    [
      [[198, 168, 246, 128, 296, 124, 276, 184, 228, 210], '#3b383d', '#121015'],
      [[200, 206, 248, 188, 306, 216, 268, 254, 218, 264], '#333036', '#100e13'],
      [[198, 250, 238, 250, 270, 310, 238, 318, 204, 304], '#2a272d', '#0d0c10']
    ].forEach(([p, hi, lo]) => {
      ctx.save();
      ctx.globalAlpha = 0.85;
      paintStoneForm(ctx, c => {
        c.moveTo(p[0], p[1]);
        c.quadraticCurveTo(p[2], p[3], p[4], p[5]);
        c.quadraticCurveTo(p[6], p[7], p[8], p[9]);
        c.closePath();
      }, p[0], p[1], p[4], p[5], [[0, lo], [0.48, hi], [1, lo]]);
      ctx.restore();
    });

    // Chiseled bony bat-wing ribs & spine claw
    ctx.save();
    ctx.lineCap = 'round';
    [
      [[188, 164, 248, 106, 302, 116], 5.6, '#6e6a68'],
      [[194, 178, 256, 162, 314, 220], 4.4, '#5a5656'],
      [[192, 212, 244, 226, 274, 270], 3.8, '#4a4648'],
      [[190, 248, 234, 274, 262, 342], 3.4, '#3e3a3d']
    ].forEach(([p, w, col]) => {
      ctx.strokeStyle = 'rgba(5, 4, 7, 0.80)';
      ctx.lineWidth = w + 3.2;
      ctx.beginPath(); ctx.moveTo(p[0], p[1] + 2.5); ctx.quadraticCurveTo(p[2], p[3] + 2.5, p[4], p[5] + 2.5); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]); ctx.stroke();
    });
    ctx.restore();

    // 2. Far Swept-Back Curved Ram Horn (behind skull)
    paintStoneForm(ctx, c => {
      c.moveTo(154, 92);
      c.bezierCurveTo(158, 52, 178, 24, 206, 18);
      c.bezierCurveTo(188, 38, 178, 62, 172, 96);
      c.closePath();
    }, 154, 18, 204, 96, [[0, '#5a5656'], [0.55, '#2c292d'], [1, '#121015']]);

    // 3. Muscular Basalt Torso, Hunched Back & Chiseled Ribcage
    paintStoneForm(ctx, c => {
      c.moveTo(118, 372);
      c.bezierCurveTo(116, 298, 118, 218, 134, 166);
      c.bezierCurveTo(150, 140, 182, 138, 206, 158);
      c.bezierCurveTo(222, 182, 224, 242, 226, 372);
      c.closePath();
    }, 214, 146, 116, 370, [
      [0.0, '#625e5e'],
      [0.30, '#3e3b3f'],
      [0.68, '#211f24'],
      [1.0, '#0e0c11']
    ], 'rgba(155, 148, 142, 0.20)', { blur: 14, ox: -4, oy: 6 });

    // Sculpted Pectoral & Clavicle Planes
    paintStoneForm(ctx, c => {
      c.moveTo(126, 192);
      c.bezierCurveTo(142, 170, 174, 168, 196, 188);
      c.lineTo(188, 222);
      c.bezierCurveTo(164, 220, 140, 218, 122, 212);
      c.closePath();
    }, 124, 170, 196, 222, [[0, '#686464'], [0.52, '#3a373b'], [1, '#18161b']]);

    // Deeply Recessed Gargoyle Ribcage & Sternum Grooves
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(6, 5, 8, 0.78)';
    ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(154, 218); ctx.lineTo(154, 332); ctx.stroke();
    [238, 260, 282, 304].forEach((ry, idx) => {
      const w = 30 - idx * 3;
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = 'rgba(7, 6, 10, 0.76)';
      ctx.beginPath(); ctx.moveTo(154 - w, ry + 5); ctx.quadraticCurveTo(154 - w * 0.4, ry - 4, 152, ry + 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(154 + w, ry + 5); ctx.quadraticCurveTo(154 + w * 0.4, ry - 4, 156, ry + 2); ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(145, 138, 132, 0.24)';
      ctx.beginPath(); ctx.moveTo(154 - w + 2, ry + 1.5); ctx.quadraticCurveTo(154 - w * 0.4, ry - 6.5, 152, ry - 1.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(154 + w - 2, ry + 1.5); ctx.quadraticCurveTo(154 + w * 0.4, ry - 6.5, 156, ry - 1.5); ctx.stroke();
    });
    ctx.restore();

    // 4. Swept-Back Pointed Gargoyle Bat Ear
    paintStoneForm(ctx, c => {
      c.moveTo(170, 114); c.lineTo(214, 86); c.lineTo(192, 128); c.closePath();
    }, 172, 88, 212, 126, [[0, '#5a5656'], [1, '#18161b']]);

    // 5. Menacing Chiseled Gothic Gargoyle Head (3/4 Left Profile — Sculpted Shadow Planes, ZERO Googly Eyes!)
    paintStoneForm(ctx, c => {
      c.moveTo(134, 84);
      c.bezierCurveTo(152, 74, 174, 82, 182, 100);
      c.bezierCurveTo(186, 116, 178, 136, 164, 148);
      c.lineTo(148, 162); // chiseled pointed chin / stone beard
      c.lineTo(138, 148);
      c.lineTo(122, 144); // clenched angular jaw
      c.lineTo(116, 132); // snarling lip corner
      c.lineTo(122, 124);
      c.lineTo(113, 118); // narrow aquiline demon nose
      c.lineTo(122, 104); // sharp recessed orbital step
      c.bezierCurveTo(124, 92, 128, 86, 134, 84);
      c.closePath();
    }, 116, 80, 182, 160, [
      [0.0, '#726d6a'],
      [0.36, '#484549'],
      [0.72, '#262429'],
      [1.0, '#110f14']
    ], 'rgba(165, 158, 150, 0.22)', { blur: 9, ox: -2, oy: 4 });

    // Sculpted angular brow overhang & narrow recessed shadow slit (replaces flat black dots!)
    ctx.save();
    // Recessed dark shadow triangle tucked directly under angular brow ridge
    ctx.beginPath();
    ctx.moveTo(120, 102);
    ctx.lineTo(138, 108);
    ctx.lineTo(156, 102);
    ctx.lineTo(146, 114);
    ctx.lineTo(134, 114);
    ctx.lineTo(122, 111);
    ctx.closePath();
    ctx.fillStyle = 'rgba(7, 6, 10, 0.86)';
    ctx.fill();

    // Sharp chiseled brow ridge catching overhead moonlight
    ctx.beginPath();
    ctx.moveTo(119, 101);
    ctx.lineTo(138, 107);
    ctx.lineTo(160, 99);
    ctx.strokeStyle = '#847e79';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // Gaunt hollowed cheekbone crease
    ctx.strokeStyle = 'rgba(8, 7, 11, 0.72)';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(152, 118); ctx.quadraticCurveTo(142, 126, 134, 132); ctx.stroke();

    // Snarling clenched mouth crevice & subtle carved stone fangs
    ctx.strokeStyle = 'rgba(7, 6, 10, 0.88)';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(118, 132); ctx.lineTo(132, 134); ctx.lineTo(146, 130); ctx.stroke();
    ctx.fillStyle = '#7c7671';
    ctx.beginPath(); ctx.moveTo(123, 132.5); ctx.lineTo(125, 138); ctx.lineTo(127.5, 133); ctx.fill();
    ctx.beginPath(); ctx.moveTo(134, 132.5); ctx.lineTo(136, 137.5); ctx.lineTo(138.5, 132); ctx.fill();

    // Chiseled stone chin-beard grooves
    ctx.strokeStyle = 'rgba(10, 9, 14, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(142, 144); ctx.lineTo(147, 159); ctx.moveTo(150, 142); ctx.lineTo(150, 157); ctx.stroke();
    ctx.restore();

    // 6. Near Sweeping Ridged Ram Horn (sweeping dramatically back & up like D2R!)
    paintStoneForm(ctx, c => {
      c.moveTo(158, 92);
      c.bezierCurveTo(176, 52, 212, 26, 256, 30);
      c.bezierCurveTo(230, 48, 216, 70, 198, 96);
      c.bezierCurveTo(184, 108, 168, 106, 158, 92);
      c.closePath();
    }, 160, 28, 250, 104, [
      [0.0, '#78726e'],
      [0.42, '#4a4649'],
      [0.80, '#252328'],
      [1.0, '#110f14']
    ], 'rgba(170, 164, 156, 0.24)', { blur: 8, ox: -2, oy: 4 });

    // Chiseled horn rings
    ctx.save();
    ctx.strokeStyle = 'rgba(8, 7, 11, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    [[172, 76, 196, 84], [184, 60, 210, 68], [200, 44, 224, 52], [218, 34, 238, 40]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 7. Muscular Deltoid & Spined Shoulder Crest
    paintStoneForm(ctx, c => {
      c.moveTo(168, 154); c.lineTo(202, 138); c.lineTo(212, 166); c.lineTo(222, 190); c.lineTo(186, 196); c.closePath();
    }, 170, 140, 220, 194, [[0, '#625e5e'], [0.55, '#343136'], [1, '#141217']]);

    // 8. Upper Clawed Arm Gripping Top-Right Sapphire Orb Rim (12:20–1:30)
    paintStoneForm(ctx, c => {
      c.moveTo(156, 158);
      c.bezierCurveTo(126, 142, 92, 122, 56, 114);
      c.bezierCurveTo(38, 110, 24, 110, 16, 115);
      c.bezierCurveTo(18, 122, 30, 124, 46, 126);
      c.bezierCurveTo(78, 132, 110, 152, 136, 178);
      c.closePath();
    }, 18, 112, 156, 174, [
      [0.0, '#6c6866'],
      [0.42, '#454246'],
      [0.80, '#242227'],
      [1.0, '#110f14']
    ], 'rgba(165, 158, 150, 0.22)', { blur: 8, ox: -2, oy: 4 });

    // Antique Tarnished Bronze Bicep Armlet (matching D2R's Demon!)
    paintStoneForm(ctx, c => {
      c.moveTo(134, 148);
      c.lineTo(122, 142);
      c.lineTo(112, 162);
      c.lineTo(124, 168);
      c.closePath();
    }, 112, 142, 134, 168, [[0, '#9c7c46'], [0.48, '#5a4220'], [1, '#24180c']]);

    // Sharp Carved Stone Talons Hooking Top-Right Rim
    ctx.save();
    ctx.lineCap = 'round';
    [[34, 112, 12, 117, 3.6], [38, 116, 16, 124, 3.1], [44, 121, 24, 129, 2.7]].forEach(([x1, y1, x2, y2, lw]) => {
      ctx.strokeStyle = 'rgba(5, 4, 8, 0.78)';
      ctx.lineWidth = lw + 2;
      ctx.beginPath(); ctx.moveTo(x1, y1 + 1.5); ctx.quadraticCurveTo((x1 + x2) / 2 - 2, (y1 + y2) / 2 - 1, x2, y2 + 1.5); ctx.stroke();
      ctx.strokeStyle = '#78726d';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2 - 2, (y1 + y2) / 2 - 2, x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 9. Lower Clawed Arm Gripping Bottom-Right Sapphire Orb Rim (4:45–5:45)
    paintStoneForm(ctx, c => {
      c.moveTo(164, 276);
      c.bezierCurveTo(136, 306, 100, 336, 64, 354);
      c.bezierCurveTo(48, 360, 38, 366, 40, 372);
      c.bezierCurveTo(50, 376, 70, 368, 92, 356);
      c.bezierCurveTo(124, 338, 150, 316, 174, 294);
      c.closePath();
    }, 40, 278, 172, 374, [[0, '#5a5658'], [0.52, '#322f34'], [1, '#131116']], 'rgba(145, 138, 132, 0.18)', { blur: 8, ox: -2, oy: 4 });

    ctx.save();
    ctx.lineCap = 'round';
    [[60, 358, 36, 366, 3.3], [68, 362, 44, 372, 2.9]].forEach(([x1, y1, x2, y2, lw]) => {
      ctx.strokeStyle = '#6c6765';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2 - 2, (y1 + y2) / 2 - 1, x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 10. Heavy Chiseled Basalt Plinth Base
    paintStoneForm(ctx, c => {
      c.moveTo(56, 368); c.lineTo(274, 368); c.lineTo(290, 386); c.lineTo(40, 386); c.closePath();
    }, 56, 368, 56, 386, [[0, '#4c484a'], [0.45, '#272429'], [1, '#0f0d12']], 'rgba(140,134,128,0.16)', { blur: 10, oy: 4 });

    paintStoneForm(ctx, c => {
      c.moveTo(34, 386); c.lineTo(296, 386); c.lineTo(304, 404); c.lineTo(26, 404); c.closePath();
    }, 34, 386, 34, 404, [[0, '#2a272c'], [0.55, '#171519'], [1, '#09080c']], 'rgba(105,100,96,0.12)');

    // 11. Weathered Basalt Grain & Cool Sapphire Orb Rim-Bounce Glaze
    applyBasaltFinish(ctx, W, H, 4242, 'rgba(48, 118, 255, 0.38)', 'rgba(26, 68, 195, 0.14)', 6, 246, 178, -1);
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

  const PAPERDOLL_EMBLEMS = {
    warrior: `<svg class="paperdoll-emblem" viewBox="0 0 120 175" xmlns="http://www.w3.org/2000/svg">
      <path d="M16,168 L16,74 C16,36 38,12 60,4 C82,12 104,36 104,74 L104,168 Z" fill="none" stroke="#8a744d" stroke-width="2" opacity="0.55"/>
      <path d="M26,162 L26,76 C26,44 44,24 60,18 C76,24 94,44 94,76 L94,162" fill="rgba(185,147,76,0.06)" stroke="#5c4d3a" stroke-width="1"/>
      <path d="M60,34 L84,48 L80,92 C76,112 68,126 60,134 C52,126 44,112 40,92 L36,48 Z" fill="#2e211b" stroke="#c8a256" stroke-width="1.8"/>
      <path d="M60,44 L63,104 L60,118 L57,104 Z" fill="#c8a256"/>
      <rect x="46" y="64" width="28" height="4" rx="1.5" fill="#e4c475"/>
    </svg>`,
    archer: `<svg class="paperdoll-emblem" viewBox="0 0 120 175" xmlns="http://www.w3.org/2000/svg">
      <path d="M16,168 L16,74 C16,36 38,12 60,4 C82,12 104,36 104,74 L104,168 Z" fill="none" stroke="#5f9c7e" stroke-width="2" opacity="0.55"/>
      <path d="M26,162 L26,76 C26,44 44,24 60,18 C76,24 94,44 94,76 L94,162" fill="rgba(63,212,138,0.05)" stroke="#3e594c" stroke-width="1"/>
      <path d="M38,44 C78,60 78,112 38,128" fill="none" stroke="#46c889" stroke-width="3.2"/>
      <line x1="38" y1="44" x2="38" y2="128" stroke="#d9d0bd" stroke-width="1.2"/>
      <line x1="24" y1="86" x2="94" y2="86" stroke="#e4c475" stroke-width="2.5"/>
      <polygon points="97,86 84,80 84,92" fill="#e4c475"/>
    </svg>`,
    mage: `<svg class="paperdoll-emblem" viewBox="0 0 120 175" xmlns="http://www.w3.org/2000/svg">
      <path d="M16,168 L16,74 C16,36 38,12 60,4 C82,12 104,36 104,74 L104,168 Z" fill="none" stroke="#6289c4" stroke-width="2" opacity="0.55"/>
      <path d="M26,162 L26,76 C26,44 44,24 60,18 C76,24 94,44 94,76 L94,162" fill="rgba(86,156,255,0.06)" stroke="#3f4e6d" stroke-width="1"/>
      <circle cx="60" cy="86" r="28" fill="none" stroke="#569cff" stroke-width="1.8"/>
      <polygon points="60,48 70,76 98,86 70,96 60,124 50,96 22,86 50,76" fill="rgba(86,156,255,0.18)" stroke="#e4c475" stroke-width="1.6"/>
      <circle cx="60" cy="86" r="8" fill="#7ab6ff"/>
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

      // Update tooltip position if visible
      if (currentTooltipData && tooltipEl && !tooltipEl.classList.contains('hidden')) {
        positionTooltip(e.clientX, e.clientY);
      }

      // Check loot nameplate hover when not over modal/HUD
      if (!pointerOverUI && SOA.State.mode === 'playing' && !SOA.State.activeModal) {
        const hit = hitTestLootLabel(e.clientX, e.clientY);
        if (hit && hit.loot && hit.loot.item) {
          showItemTooltip(hit.loot.item, e.clientX, e.clientY, { hint: 'Click to Pick Up' });
        } else if (currentTooltipData && currentTooltipData.source === 'worldLoot') {
          hideTooltip();
        }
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
      if (e.key === 'Escape' && SOA.State.activeModal) {
        playClick();
        closeModal();
      }
    });

    // Listen to SOA.Events for dynamic banners & refreshes
    if (SOA.Events && SOA.Events.on) {
      SOA.Events.on('toast', (d) => {
        if (!d) return;
        const title = d.title || d.text;
        if (title) showToast(title, d.subtitle || '', d.color || '#e4c475');
      });
      SOA.Events.on('areaEnter', (d) => {
        if (d && d.name) showToast(d.name, d.subtitle || '', d.color || getBiomeColor(d.biomeId));
      });
      SOA.Events.on('zone_change', (d) => {
        if (!d) return;
        const fMeta = SOA.FLOOR_LIST[d.floor];
        const bMeta = SOA.BIOMES[d.biomeId];
        if (fMeta) showToast(fMeta.name, (bMeta && bMeta.subtitle) || '', getBiomeColor(d.biomeId));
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
      SOA.Events.on('game_started', () => showScreen('playing'));
      SOA.Events.on('player_dead', () => showScreen('dead'));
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
        if (typeof showAreaBanner === 'function') showAreaBanner(pTitle, sub);
        showToast(pTitle, sub, d.color || '#ffb84d');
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

  function showToast(title, subtitle, color) {
    if (!toastContainer || !title) return;
    const key = String(title).trim().toLowerCase();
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
    div.className = 'soa-toast';
    if (color) div.style.setProperty('--toast-color', color);
    div.innerHTML = `
      <div class="soa-toast-title">${escapeHtml(title)}</div>
      ${subtitle ? `<div class="soa-toast-sub">${escapeHtml(subtitle)}</div>` : ''}
    `;
    // Keep at most 2 stacked banners
    while (toastContainer.children.length >= 2) {
      toastContainer.removeChild(toastContainer.firstChild);
    }
    toastContainer.appendChild(div);
    recentToasts[key] = { time: now, el: div };
    setTimeout(() => {
      if (div.parentNode) div.parentNode.removeChild(div);
      if (recentToasts[key] && recentToasts[key].el === div) delete recentToasts[key];
    }, 2450);
  }

  // --------------------------------------------------------------------------
  // Modal Open / Close / Refresh
  // --------------------------------------------------------------------------
  function openModal(name) {
    if (!name || SOA.State.mode === 'title') return;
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

    els.modalWindow.classList.remove('modal-wide', 'modal-narrow');
    if (name === 'inventory' || name === 'skills' || name === 'stash' || name === 'controls') els.modalWindow.classList.add('modal-wide');
    else if (name === 'waypoints' || name === 'quests') els.modalWindow.classList.add('modal-narrow');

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

  function buildBackpackGridHTML(inv, actionType, emptyCount) {
    const total = Math.max(28, emptyCount || 28);
    let cells = '';
    for (let i = 0; i < total; i++) {
      const it = inv[i] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : '';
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

    const salvageCount = inv.filter(x => x && (x.rarity === 'common' || x.rarity === 'magic') && x.slot !== 'consumable').length;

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
      const rCls = it ? `rarity-${it.rarity || 'common'}` : '';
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
      ['1 / 2 / 3 / 4', 'Use Potion Belt Slots'],
      ['Mouse Wheel', 'Smooth Camera Zoom In / Out'],
      ['Alt (Hold)', 'Reveal All Ground Loot Labels'],
      ['I / K', 'Inventory & Gear / Character & Skills'],
      ['J / M / T', 'Quests / Waypoints / Town Portal'],
      ['? / Esc', 'Controls & Settings / Close Panel']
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

    return `
      ${modalHeader('Controls & Settings', 'Sanctum of Ash • Customize Your Playstyle')}
      <div class="modal-body controls-modal-body">
        <div class="section-heading"><span>Control Scheme</span><span style="font-size:10px;color:#9c907b">Updates HUD Keycaps Instantly</span></div>
        <div class="scheme-cards-grid">${schemeCardsHtml}</div>

        <div class="modal-cols-equal" style="margin-top:14px">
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

        <div class="section-heading" style="margin-top:14px"><span>Active Keybind Reference</span><span style="font-size:10px;color:#9c907b">${mode === 'classic' ? 'Classic Mode' : mode === 'wasd' ? 'WASD Action Mode' : 'Hybrid Modern Mode'}</span></div>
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
        ${item.uniqueDesc ? `<div class="${item.rarity === 'legendary' ? 'tt-legendary' : 'tt-flavor'}">${escapeHtml(item.uniqueDesc)}</div>` : ''}
        ${item.enchantElement ? `<div class="tt-stat" style="color:#ffd08a">Element: ${escapeHtml(item.enchantElement.toUpperCase())}</div>` : ''}
        ${compareHtml}
      </div>
      <div class="tt-footer">
        <span style="color:#ffd966">◆ ${formatNum(getItemSellValue(item))}g Sell</span>
        <span>${escapeHtml(opts.hint || '')}</span>
      </div>`;

    currentTooltipData = { source: opts.source || 'ui' };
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
      lastTargetId = null;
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

      // Bright surface crest meniscus highlight
      ctx.beginPath();
      for (let x = 0; x <= size; x += 4) {
        const y = surfY + Math.sin(x * freq + safeT * speed) * waveAmp + Math.cos(x * freq * 0.6 - safeT * speed * 0.72) * (waveAmp * 0.55);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = palette.crest;
      ctx.lineWidth = 2.4 * sScale;
      ctx.stroke();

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
    const domeSpec = ctx.createRadialGradient(cx * 0.96, cy * 0.44, 2 * sScale2, cx * 0.98, cy * 0.50, r * 0.56);
    domeSpec.addColorStop(0.0, 'rgba(255, 255, 255, 0.72)');
    domeSpec.addColorStop(0.22, 'rgba(255, 255, 255, 0.28)');
    domeSpec.addColorStop(0.58, 'rgba(255, 255, 255, 0.06)');
    domeSpec.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = domeSpec;
    ctx.beginPath();
    ctx.ellipse(cx * 0.96, cy * 0.46, r * 0.48, r * 0.30, -0.14, 0, Math.PI * 2);
    ctx.fill();

    // Soft curved upper glass rim sheen
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6 * sScale2, -Math.PI * 0.82, -Math.PI * 0.18);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 4.6 * sScale2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Crisp bright window reflection glint
    ctx.beginPath();
    ctx.ellipse(cx * 0.84, cy * 0.36, 7.5 * sScale2, 4.2 * sScale2, -0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();

    // Delicate lower curved internal caustic reflection
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5 * sScale2, Math.PI * 0.16, Math.PI * 0.48);
    ctx.strokeStyle = palette.rimReflect;
    ctx.lineWidth = 2.4 * sScale2;
    ctx.lineCap = 'round';
    ctx.stroke();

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
      emptyTop: '#160405', emptyBot: '#050102',
      liqTop: '#e83424', liqMid: '#a60a0d', liqDeep: '#440306', liqGlow: '#780c0a',
      nebulaCore: 'rgba(236, 48, 24, 0.52)', nebulaMid: 'rgba(148, 8, 12, 0.34)',
      causticHi: 'rgba(255, 118, 66, 0.24)', fresnelRim: 'rgba(180, 26, 20, 0.26)',
      innerCore: `rgba(245, 58, 34, ${(0.18 + hpSafe * 0.28).toFixed(2)})`,
      swirl: 'rgba(58, 2, 6, 0.46)', crest: 'rgba(255, 198, 168, 0.78)',
      rimReflect: 'rgba(220, 74, 48, 0.40)',
      bottomBounce: `rgba(218, 42, 22, ${(0.22 + hpSafe * 0.26).toFixed(2)})`
    }, hpBubbles, false);

    drawLiquidOrb(mpOrbCtx, 256, mpSafe, mpSafe, t, {
      emptyTop: '#05091a', emptyBot: '#020309',
      liqTop: '#4a88ff', liqMid: '#1138c8', liqDeep: '#060c58', liqGlow: '#1b1d8c',
      nebulaCore: 'rgba(66, 134, 255, 0.52)', nebulaMid: 'rgba(28, 56, 198, 0.36)',
      causticHi: 'rgba(136, 196, 255, 0.24)', fresnelRim: 'rgba(42, 102, 238, 0.28)',
      innerCore: `rgba(68, 138, 255, ${(0.18 + mpSafe * 0.28).toFixed(2)})`,
      swirl: 'rgba(14, 16, 98, 0.44)', crest: 'rgba(180, 220, 255, 0.78)',
      rimReflect: 'rgba(84, 146, 255, 0.42)',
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

  function drawMinimap(t) {
    if (!minimapCtx) return;
    const map = SOA.State.map;
    const p = SOA.State.player;
    const S = 180;
    minimapCtx.fillStyle = '#0b0a0f';
    minimapCtx.fillRect(0, 0, S, S);
    if (!map || !p) return;

    const w = map.width || map.w || 0;
    const h = map.height || map.h || 0;
    if (w <= 0 || h <= 0) return;

    const ts = SOA.TILE_SIZE || 2.0;
    const pxTile = (p.x || 0) / ts;
    const pzTile = (p.z || 0) / ts;
    const pxPerTile = 4.2;
    const cx = S / 2;
    const cy = S / 2;
    const T = SOA.TILES || {};

    const minX = Math.max(0, Math.floor(pxTile - cx / pxPerTile - 1));
    const maxX = Math.min(w - 1, Math.ceil(pxTile + cx / pxPerTile + 1));
    const minZ = Math.max(0, Math.floor(pzTile - cy / pxPerTile - 1));
    const maxZ = Math.min(h - 1, Math.ceil(pzTile + cy / pxPerTile + 1));

    const isWalkableMM = (tl) => tl === T.FLOOR || tl === T.CARPET || tl === T.GRASS || tl === T.COBBLE || tl === T.BRIDGE || tl === T.STAIRS_DOWN || tl === T.STAIRS_UP || tl === T.WAYPOINT;

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        if (!isTileExplored(map, x, z)) continue;
        const tile = getTileAt(map, x, z);
        if (tile === T.VOID) continue;
        let col = '#252129';
        if (tile === T.FLOOR) col = '#322d36';
        else if (tile === T.WALL || tile === T.PILLAR) col = '#4a4543';
        else if (tile === T.CARPET) col = '#6f2222';
        else if (tile === T.LAVA) col = Math.sin(t * 3 + x + z) > 0 ? '#ff6a1f' : '#d9480f';
        else if (tile === T.WATER) col = '#227885';
        else if (tile === T.GRASS) col = '#29422a';
        else if (tile === T.COBBLE) col = '#4f4943';
        else if (tile === T.BRIDGE) col = '#655a4d';
        else if (tile === T.STAIRS_DOWN || tile === T.STAIRS_UP || tile === T.WAYPOINT) col = '#35d2ff';

        const sx = cx + (x - pxTile) * pxPerTile;
        const sy = cy + (z - pzTile) * pxPerTile;
        minimapCtx.fillStyle = col;
        minimapCtx.fillRect(sx, sy, pxPerTile + 0.4, pxPerTile + 0.4);

        // Classic Diablo automap crisp 1px ivory/parchment wall edge bordering explored floor
        if (tile === T.WALL || tile === T.PILLAR) {
          minimapCtx.fillStyle = 'rgba(222, 208, 178, 0.72)';
          if (isTileExplored(map, x, z - 1) && isWalkableMM(getTileAt(map, x, z - 1))) minimapCtx.fillRect(sx, sy, pxPerTile + 0.4, 1.1);
          if (isTileExplored(map, x, z + 1) && isWalkableMM(getTileAt(map, x, z + 1))) minimapCtx.fillRect(sx, sy + pxPerTile - 0.8, pxPerTile + 0.4, 1.1);
          if (isTileExplored(map, x - 1, z) && isWalkableMM(getTileAt(map, x - 1, z))) minimapCtx.fillRect(sx, sy, 1.1, pxPerTile + 0.4);
          if (isTileExplored(map, x + 1, z) && isWalkableMM(getTileAt(map, x + 1, z))) minimapCtx.fillRect(sx + pxPerTile - 0.8, sy, 1.1, pxPerTile + 0.4);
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
    lootLabelRects = [];

    if (SOA.State.mode === 'title') return;
    const p = SOA.State.player;
    if (!p) return;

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
    const lootLabels = [];
    (SOA.State.lootDrops || []).forEach(drop => {
      if (!drop) return;
      const it = drop.item;
      const isGold = drop.type === 'gold' || !it;
      const r = (!isGold && it && it.rarity) || 'common';
      const isHigh = r === 'legendary' || r === 'epic';
      const isHover = hoveredLoot === drop;
      if (!showAll && !isHigh && !isHover) return;

      const s = worldToScreen(drop.x, 0.72, drop.z);
      if (!s || s.x < -80 || s.x > W + 80 || s.y < -40 || s.y > H + 40) return;
      const label = isGold ? `${formatNum(drop.amount || drop.gold || 0)} Gold` : (it.name + (it.temper > 0 ? ` +${it.temper}` : ''));
      const color = isGold ? '#ffd966' : ((SOA.RARITY[r] && SOA.RARITY[r].color) || '#c8c4bc');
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

    // 6. Floating Combat Texts (Damage, Crits, Heals, Mana, XP)
    const texts = SOA.State.floatingTexts || [];
    if (texts.length > 0) {
      overlayCtx.save();
      overlayCtx.textAlign = 'center';
      overlayCtx.textBaseline = 'middle';
      for (let i = 0; i < texts.length; i++) {
        const ft = texts[i];
        if (!ft) continue;
        const s = worldToScreen(ft.x, ft.y != null ? ft.y : 2.0, ft.z);
        if (!s) continue;
        const life = ft.life != null ? ft.life : 1;
        const maxLife = ft.maxLife || 1;
        const alpha = M.clamp(life / Math.max(0.2, maxLife * 0.45), 0, 1);
        const isCrit = !!ft.isCrit || ft.kind === 'crit';
        const size = ft.size || (isCrit ? 22 : 14);
        const col = ft.color || (isCrit ? '#ffd447' : ft.kind === 'heal' ? '#3fd48a' : ft.kind === 'mana' ? '#5fa4ff' : ft.kind === 'xp' ? '#f3dfa0' : '#f2ece1');
        const pop = isCrit && (maxLife - life) < 0.14 ? 1.28 : 1.0;

        overlayCtx.globalAlpha = alpha;
        overlayCtx.font = `bold ${Math.round(size * pop)}px Georgia, serif`;
        overlayCtx.lineWidth = isCrit ? 4 : 3;
        overlayCtx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
        const label = String(ft.text != null ? ft.text : (ft.value != null ? ft.value : ''));
        overlayCtx.strokeText(label, s.x, s.y);
        overlayCtx.fillStyle = col;
        overlayCtx.fillText(label, s.x, s.y);
      }
      overlayCtx.globalAlpha = 1;
      overlayCtx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // Main Per-Frame Update & Init
  // --------------------------------------------------------------------------
  let hudSyncAccum = 0;

  function init() {
    if (initialized) return;
    initialized = true;
    loadPersistedSettings();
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
    isPointerOverUI() {
      return pointerOverUI;
    }
  };
})(window);
