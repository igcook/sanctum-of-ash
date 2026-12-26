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
  // 2x Retina Painterly Chiaroscuro Limestone Orb Statues (Canvas2D)
  // Zero cartoon outlines — directional lighting, AO crevices, 30+ carved
  // angel feathers, limestone pitting grain & colored orb bounce reflections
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
      ctx.shadowColor = shadowOpts.color || 'rgba(8,6,10,0.62)';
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
      ctx.lineWidth = 2.6;
      ctx.translate(1.2, 1.2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function paintFeather(ctx, ox, oy, len, wid, angle, curve, tone) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(angle);

    // Recessed cast shadow under each feather overlap
    ctx.save();
    ctx.translate(0, wid * 0.32);
    ctx.beginPath();
    ctx.moveTo(0, -wid * 0.28);
    ctx.quadraticCurveTo(len * 0.45, -wid * 0.72 + curve * 0.4, len, curve);
    ctx.quadraticCurveTo(len * 0.55, wid * 0.65 + curve * 0.6, 0, wid * 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10, 8, 13, 0.55)';
    ctx.fill();
    ctx.restore();

    // Sculpted asymmetric tapered stone plume
    ctx.beginPath();
    ctx.moveTo(0, -wid * 0.36);
    ctx.bezierCurveTo(len * 0.32, -wid * 0.78 + curve * 0.15, len * 0.74, -wid * 0.44 + curve * 0.65, len, curve);
    ctx.bezierCurveTo(len * 0.72, wid * 0.62 + curve * 0.8, len * 0.30, wid * 0.56 + curve * 0.25, 0, wid * 0.36);
    ctx.closePath();

    const g = ctx.createLinearGradient(0, -wid * 0.65, len * 0.2, wid * 0.65);
    const lHi = tone === 'bright' ? '#ded6c9' : tone === 'mid' ? '#bcb4a8' : '#857e78';
    const lMd = tone === 'bright' ? '#9e968b' : tone === 'mid' ? '#7a746f' : '#514c4d';
    const lLo = tone === 'bright' ? '#585352' : tone === 'mid' ? '#3d393b' : '#252226';
    g.addColorStop(0.0, lHi);
    g.addColorStop(0.36, lMd);
    g.addColorStop(0.84, lLo);
    g.addColorStop(1.0, '#19161b');
    ctx.fillStyle = g;
    ctx.fill();

    // Delicate chiselled feather barbs along plume width
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(20, 16, 20, 0.26)';
    ctx.lineWidth = 1.05;
    for (let t = 0.14; t < 0.90; t += 0.105) {
      const qx = len * t;
      const qy = curve * t * t;
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(qx + len * 0.085, qy - wid * 0.75);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(qx + len * 0.075, qy + wid * 0.70);
      ctx.stroke();
    }
    // Raised central rachis / quill catching overhead light
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.quadraticCurveTo(len * 0.48, curve * 0.35 - 1.5, len * 0.96, curve);
    ctx.strokeStyle = tone === 'bright' ? 'rgba(248, 242, 232, 0.78)' : tone === 'mid' ? 'rgba(222, 214, 200, 0.52)' : 'rgba(162, 155, 146, 0.32)';
    ctx.lineWidth = tone === 'bright' ? 2.4 : 1.7;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function applyLimestoneFinish(ctx, W, H, seed, bounceRGBA, bx, by, br) {
    const rng = makeSculptRNG(seed);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';

    // Colored bounce light glaze reflected from the glowing glass orb!
    const bg = ctx.createRadialGradient(bx, by, br * 0.06, bx, by, br);
    bg.addColorStop(0.0, bounceRGBA);
    bg.addColorStop(0.55, bounceRGBA.replace(/[\d.]+\)$/, '0.09)'));
    bg.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle limestone erosion pitting, mineral speckles & mica flecks
    for (let i = 0; i < 2400; i++) {
      const px = rng() * W;
      const py = rng() * H;
      const sz = 0.7 + rng() * 1.9;
      if (rng() < 0.58) {
        ctx.fillStyle = `rgba(18, 15, 20, ${(0.04 + rng() * 0.14).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(232, 224, 210, ${(0.03 + rng() * 0.09).toFixed(3)})`;
      }
      ctx.fillRect(px, py, sz, sz * (0.7 + rng() * 0.6));
    }

    // Fine cathedral weathering hairlines
    ctx.strokeStyle = 'rgba(20, 17, 22, 0.18)';
    ctx.lineWidth = 0.85;
    for (let c = 0; c < 18; c++) {
      let cx = 24 + rng() * (W - 48);
      let cy = 30 + rng() * (H - 60);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rng() - 0.5) * 18;
        cy += rng() * 14 + 3;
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

    // 1. Cohesive Sculpted Limestone Wing (ZERO teardrop blob & ZERO bunny-ear plumes!)
    // Built exclusively from 3 scalloped, downward-cascading overlapping stone feather tiers
    const paintPlume = (x0, y0, x1, y1, w, tone, bend) => {
      ctx.save();
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const mx = (x0 + x1) / 2 + nx * (bend || 0);
      const my = (y0 + y1) / 2 + ny * (bend || 0);

      // Deep dark-stone recess shadow directly beneath EVERY feather edge
      ctx.beginPath();
      ctx.moveTo(x0 - 2, y0 + 4);
      ctx.quadraticCurveTo(mx + nx * w * 0.96 - 3, my + ny * w * 0.96 + 5, x1 - 3, y1 + 5);
      ctx.quadraticCurveTo(mx - nx * w * 0.52 - 1, my - ny * w * 0.52 + 4, x0 + 1, y0 + 3);
      ctx.closePath();
      ctx.fillStyle = 'rgba(16, 13, 18, 0.62)';
      ctx.fill();

      // Overlapping scalloped stone feather body
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(mx + nx * w * 0.78, my + ny * w * 0.78, x1, y1);
      ctx.quadraticCurveTo(mx - nx * w * 0.58, my - ny * w * 0.58, x0, y0);
      ctx.closePath();
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      if (tone === 'hi') {
        g.addColorStop(0.0, '#ded7ca'); g.addColorStop(0.45, '#b8b0a3'); g.addColorStop(1.0, '#6c6664');
      } else if (tone === 'mid') {
        g.addColorStop(0.0, '#bfb8ab'); g.addColorStop(0.48, '#989188'); g.addColorStop(1.0, '#555052');
      } else {
        g.addColorStop(0.0, '#8d8780'); g.addColorStop(0.50, '#686362'); g.addColorStop(1.0, '#484446');
      }
      ctx.fillStyle = g;
      ctx.fill();

      // Subtle sculpted barbs & central quill highlight
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(x0 + dx * 0.06, y0 + dy * 0.06);
      ctx.quadraticCurveTo(mx + nx * w * 0.12, my + ny * w * 0.12, x1 - dx * 0.06, y1 - dy * 0.06);
      ctx.strokeStyle = tone === 'hi' ? 'rgba(250, 245, 236, 0.64)' : tone === 'mid' ? 'rgba(226, 218, 204, 0.42)' : 'rgba(170, 162, 152, 0.28)';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(20, 16, 20, 0.22)';
      ctx.lineWidth = 0.9;
      for (let t = 0.18; t < 0.86; t += 0.14) {
        const px = x0 + dx * t;
        const py = y0 + dy * t;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + nx * w * 0.65 + dx * 0.06, py + ny * w * 0.65 + dy * 0.06);
        ctx.stroke();
      }
      ctx.restore();

      ctx.restore();
    };

    // Tier 3 (10 long primary feathers sweeping downward along tight Ref #3 crescent x=48..145, y=340)
    const tier3 = [
      [148, 128, 52,  218, 22, 'lo',  -12],
      [144, 146, 48,  248, 23, 'mid', -11],
      [142, 164, 52,  276, 23, 'lo',  -10],
      [140, 182, 60,  302, 23, 'mid',  -9],
      [142, 198, 72,  322, 22, 'lo',   -8],
      [146, 212, 86,  334, 22, 'mid',  -7],
      [152, 224, 102, 340, 21, 'lo',   -6],
      [158, 234, 118, 340, 20, 'lo',   -5],
      [164, 242, 132, 336, 19, 'lo',   -4],
      [168, 248, 145, 328, 18, 'lo',   -3]
    ];
    for (let i = 0; i < tier3.length; i++) paintPlume(...tier3[i]);

    // Tier 2 (9 overlapping mid-wing secondary plumes curving out from shoulder crest)
    const tier2 = [
      [156, 112, 66,  180, 22, 'mid', -10],
      [154, 126, 62,  208, 22, 'hi',  -10],
      [152, 142, 68,  234, 22, 'mid',  -9],
      [152, 158, 78,  256, 21, 'hi',   -8],
      [154, 174, 92,  272, 21, 'mid',  -7],
      [158, 188, 108, 282, 20, 'hi',   -6],
      [162, 200, 124, 286, 19, 'mid',  -5],
      [166, 210, 138, 284, 18, 'mid',  -4],
      [172, 218, 150, 276, 17, 'lo',   -3]
    ];
    for (let i = 0; i < tier2.length; i++) paintPlume(...tier2[i]);

    // Tier 1 (8 sunlit upper covert plumes hugging shoulder arch around x=162, y=104)
    const tier1 = [
      [162, 102, 92,  136, 19, 'hi',  -7],
      [164, 112, 86,  156, 19, 'hi',  -7],
      [166, 124, 90,  178, 19, 'hi',  -6],
      [168, 138, 100, 196, 18, 'mid', -6],
      [170, 150, 114, 210, 18, 'hi',  -5],
      [172, 162, 128, 218, 17, 'hi',  -4],
      [176, 172, 142, 222, 16, 'mid', -3],
      [180, 180, 154, 220, 15, 'mid', -2]
    ];
    for (let i = 0; i < tier1.length; i++) paintPlume(...tier1[i]);

    // 2. Sculpted stone halo arc recessed softly behind head
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(212, 84, 38, 14, -0.22, Math.PI * 1.06, Math.PI * 1.98);
    ctx.strokeStyle = 'rgba(222, 214, 200, 0.56)';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 3. Classical Draped Stone Body & Flowing Gown
    paintStoneForm(ctx, c => {
      c.moveTo(132, 356);
      c.bezierCurveTo(138, 286, 148, 210, 168, 164);
      c.bezierCurveTo(186, 130, 218, 130, 238, 152);
      c.bezierCurveTo(254, 178, 262, 230, 266, 356);
      c.closePath();
    }, 152, 142, 266, 356, [
      [0.0, '#dcd5c9'],
      [0.28, '#a69e94'],
      [0.64, '#625d5b'],
      [1.0, '#2e2a2d']
    ], 'rgba(244, 238, 226, 0.30)', { blur: 12, ox: 4, oy: 6 });

    // Sculptural vertical cloth drapery folds
    const folds = [
      [[168, 182, 156, 250, 148, 354, 174, 354, 180, 260, 186, 186], '#e2dbd0', '#504b4c', 0.65],
      [[188, 178, 182, 258, 178, 354, 204, 354, 204, 254, 206, 180], '#4d484a', '#242024', 0.58],
      [[208, 174, 208, 256, 208, 354, 236, 354, 232, 250, 224, 174], '#d6cec2', '#524d4e', 0.60],
      [[232, 186, 240, 256, 242, 354, 262, 354, 258, 246, 246, 184], '#807974', '#282428', 0.62]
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
      }, pts[0], pts[1], pts[6], pts[7], [[0, hi], [0.55, lo], [1, '#1d1a1e']]);
      ctx.restore();
    });

    // 4. Neck & Flowing S-Curved Carved Stone Hair Locks
    paintStoneForm(ctx, c => {
      c.moveTo(194, 122); c.lineTo(226, 120); c.lineTo(230, 158); c.lineTo(186, 158); c.closePath();
    }, 190, 120, 230, 158, [[0, '#d0c8bc'], [0.55, '#86807b'], [1, '#3b3739']]);

    paintStoneForm(ctx, c => {
      c.moveTo(194, 86);
      c.bezierCurveTo(166, 112, 156, 148, 166, 184);
      c.bezierCurveTo(148, 168, 146, 132, 174, 88);
      c.closePath();
    }, 154, 88, 194, 182, [[0, '#dcd5c9'], [0.55, '#968f87'], [1, '#444042']]);

    paintStoneForm(ctx, c => {
      c.moveTo(202, 82);
      c.bezierCurveTo(182, 110, 176, 142, 188, 174);
      c.bezierCurveTo(170, 160, 168, 122, 192, 82);
      c.closePath();
    }, 174, 82, 202, 174, [[0, '#e6dfd3'], [0.55, '#a29a90'], [1, '#4e494b']]);

    // 5. Refined Greek Classical 3/4 Marble Profile Facing Right
    paintStoneForm(ctx, c => {
      c.moveTo(192, 102);
      c.bezierCurveTo(192, 74, 214, 62, 234, 72);
      c.bezierCurveTo(244, 78, 246, 90, 246, 98);
      c.lineTo(255, 110); // refined straight Greek nose bridge
      c.lineTo(247, 114);
      c.lineTo(249, 119); // delicate upper lip
      c.lineTo(246, 123); // lips part
      c.lineTo(248, 128); // soft classical chin
      c.bezierCurveTo(242, 138, 222, 140, 208, 132);
      c.bezierCurveTo(196, 122, 192, 112, 192, 102);
      c.closePath();
    }, 196, 68, 252, 136, [
      [0.0, '#eae3d7'],
      [0.36, '#c2bab0'],
      [0.72, '#807975'],
      [1.0, '#3e3a3c']
    ], 'rgba(250, 245, 236, 0.36)', { blur: 8, ox: 2, oy: 4 });

    // Sculpted crown hair waves
    paintStoneForm(ctx, c => {
      c.moveTo(186, 106);
      c.bezierCurveTo(186, 72, 210, 56, 238, 66);
      c.bezierCurveTo(248, 70, 248, 82, 240, 86);
      c.bezierCurveTo(228, 76, 212, 80, 202, 102);
      c.closePath();
    }, 188, 60, 244, 102, [[0, '#e3dcd0'], [0.55, '#999188'], [1, '#443f41']]);

    // Soft serene closed eyelid, brow & delicate lips
    ctx.save();
    const eyeSh = ctx.createRadialGradient(234, 98, 1, 234, 98, 12);
    eyeSh.addColorStop(0, 'rgba(42, 37, 39, 0.46)');
    eyeSh.addColorStop(1, 'rgba(42, 37, 39, 0)');
    ctx.fillStyle = eyeSh;
    ctx.fillRect(220, 84, 28, 28);
    ctx.strokeStyle = 'rgba(46, 40, 42, 0.62)';
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(226, 95); ctx.quadraticCurveTo(235, 92, 243, 95); ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(228, 101); ctx.quadraticCurveTo(234, 103.5, 241, 101); ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(239, 121); ctx.quadraticCurveTo(244, 123, 247, 121); ctx.stroke();
    ctx.restore();

    // 6. Ref #3 Exact Embrace: Upper arm reaches UP to 10:30-11:30 top-left orb rim (ZERO center crossing!)
    paintStoneForm(ctx, c => {
      c.moveTo(198, 152);
      c.bezierCurveTo(226, 134, 260, 118, 294, 112);
      c.bezierCurveTo(310, 110, 324, 112, 330, 118);
      c.bezierCurveTo(328, 126, 316, 128, 302, 128);
      c.bezierCurveTo(274, 132, 244, 148, 222, 168);
      c.closePath();
    }, 200, 110, 328, 166, [
      [0.0, '#e5ded2'],
      [0.42, '#b5ada1'],
      [0.82, '#746e6b'],
      [1.0, '#3e3a3c']
    ], 'rgba(250, 245, 236, 0.36)', { blur: 8, ox: 2, oy: 4 });

    // Lower hand cradling 7:30-8:30 bottom-left bezel (keeps center orb 100% open!)
    paintStoneForm(ctx, c => {
      c.moveTo(192, 292);
      c.bezierCurveTo(224, 308, 258, 328, 290, 342);
      c.bezierCurveTo(302, 346, 310, 352, 306, 358);
      c.bezierCurveTo(298, 362, 282, 356, 264, 346);
      c.bezierCurveTo(234, 332, 208, 318, 186, 308);
      c.closePath();
    }, 188, 294, 308, 358, [
      [0.0, '#d2cac0'],
      [0.45, '#928b84'],
      [1.0, '#3a3638']
    ], 'rgba(244, 238, 226, 0.28)', { blur: 8, ox: 2, oy: 4 });

    // Delicate fingertips resting atop 10:30-11:30 & beneath 7:30-8:30 rims
    ctx.save();
    ctx.strokeStyle = '#e6dfd3';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.6;
    [[314, 114, 336, 120], [312, 118, 332, 128], [292, 344, 314, 350], [286, 348, 308, 356]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 + 2, (y1 + y2) / 2 - 2, x2, y2);
      ctx.stroke();
    });
    ctx.restore();

    // 7. Chiseled Cathedral Limestone Plinth Base
    paintStoneForm(ctx, c => {
      c.moveTo(86, 354); c.lineTo(294, 354); c.lineTo(312, 376); c.lineTo(68, 376); c.closePath();
    }, 86, 354, 86, 376, [[0, '#aca49a'], [0.45, '#6c6662'], [1, '#2c282b']], 'rgba(235,228,214,0.22)', { blur: 10, oy: 4 });

    paintStoneForm(ctx, c => {
      c.moveTo(64, 376); c.lineTo(318, 376); c.lineTo(326, 400); c.lineTo(54, 400); c.closePath();
    }, 64, 376, 64, 400, [[0, '#5e5857'], [0.55, '#353134'], [1, '#161317']], 'rgba(182,174,164,0.16)');

    // 8. Limestone pitting grain & warm ruby bounce light glaze
    applyLimestoneFinish(ctx, W, H, 1337, 'rgba(225, 52, 34, 0.22)', 334, 240, 160);
  }

  function paintDemonStatue(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 352
    const H = canvas.height; // 408
    ctx.clearRect(0, 0, W, H);

    // 1. Compact Sculpted Bat-Wings Folding Cleanly along Outer-Right Edge
    paintStoneForm(ctx, c => {
      c.moveTo(186, 152);
      c.bezierCurveTo(222, 92, 266, 36, 314, 34);
      c.bezierCurveTo(306, 70, 318, 102, 330, 130);
      c.bezierCurveTo(306, 128, 290, 146, 286, 174);
      c.bezierCurveTo(304, 184, 310, 214, 294, 246);
      c.bezierCurveTo(272, 238, 254, 252, 244, 280);
      c.bezierCurveTo(222, 262, 200, 244, 180, 228);
      c.closePath();
    }, 192, 46, 326, 274, [
      [0.0, '#7c7777'],
      [0.34, '#494549'],
      [0.72, '#282529'],
      [1.0, '#141216']
    ], 'rgba(205, 198, 192, 0.18)', { blur: 12, ox: -4, oy: 6 });

    // Subtle membrane highlights & carved finger bone struts
    [[[202, 144, 244, 92, 302, 46, 274, 114, 234, 148], '#656062', '#221f23'],
     [[202, 168, 246, 142, 314, 132, 274, 168, 226, 190], '#5a5557', '#1f1c20']].forEach(([p, hi, lo]) => {
      ctx.save();
      ctx.globalAlpha = 0.7;
      paintStoneForm(ctx, c => {
        c.moveTo(p[0], p[1]);
        c.quadraticCurveTo(p[2], p[3], p[4], p[5]);
        c.quadraticCurveTo(p[6], p[7], p[8], p[9]);
        c.closePath();
      }, p[0], p[1], p[4], p[5], [[0, lo], [0.5, hi], [1, lo]]);
      ctx.restore();
    });

    ctx.save();
    ctx.lineCap = 'round';
    [[[188, 146, 246, 86, 310, 38], 5.6, '#c8c1b8'],
     [[194, 162, 254, 134, 326, 128], 4.6, '#aaa39d'],
     [[190, 192, 240, 186, 290, 238], 3.8, '#8d8784']].forEach(([p, w, col]) => {
      ctx.strokeStyle = 'rgba(12, 10, 14, 0.6)';
      ctx.lineWidth = w + 3;
      ctx.beginPath(); ctx.moveTo(p[0], p[1] + 2); ctx.quadraticCurveTo(p[2], p[3] + 2, p[4], p[5] + 2); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]); ctx.stroke();
    });
    ctx.restore();

    // 2. Curled Gargoyle Tail
    paintStoneForm(ctx, c => {
      c.moveTo(222, 324);
      c.bezierCurveTo(268, 312, 286, 280, 274, 250);
      c.lineTo(290, 242); c.lineTo(266, 230); c.lineTo(256, 256);
      c.bezierCurveTo(264, 278, 250, 298, 214, 308);
      c.closePath();
    }, 220, 230, 280, 326, [[0, '#968f8b'], [0.55, '#524e50'], [1, '#201d21']]);

    // 3. Long Curved Ridged Ram Horns (Far Horn arching up & left)
    paintStoneForm(ctx, c => {
      c.moveTo(154, 86);
      c.bezierCurveTo(136, 36, 98, 8, 56, 18);
      c.bezierCurveTo(84, 32, 108, 56, 126, 92);
      c.closePath();
    }, 60, 14, 152, 92, [[0, '#968f8a'], [0.55, '#4e4a4c'], [1, '#201d21']]);

    // 4. Lean Muscular Torso, Deltoids & Anatomical Ribcage
    paintStoneForm(ctx, c => {
      c.moveTo(106, 354);
      c.bezierCurveTo(102, 288, 108, 210, 130, 162);
      c.bezierCurveTo(148, 132, 180, 130, 206, 152);
      c.bezierCurveTo(226, 174, 230, 230, 232, 354);
      c.closePath();
    }, 218, 144, 106, 354, [
      [0.0, '#c6bfb6'],
      [0.32, '#888280'],
      [0.68, '#4a4649'],
      [1.0, '#1e1b1f']
    ], 'rgba(225, 218, 208, 0.24)', { blur: 14, ox: -4, oy: 6 });

    // Chiseled Collarbone & Pectorals
    paintStoneForm(ctx, c => {
      c.moveTo(122, 192);
      c.bezierCurveTo(138, 166, 170, 164, 196, 184);
      c.lineTo(188, 218);
      c.bezierCurveTo(164, 216, 138, 216, 118, 210);
      c.closePath();
    }, 122, 168, 196, 218, [[0, '#d0c9c0'], [0.55, '#767172'], [1, '#2e2b2e']]);

    // Recessed Anatomical Ribcage Grooves
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(18, 15, 20, 0.68)';
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(154, 214); ctx.lineTo(154, 324); ctx.stroke();
    [234, 256, 278, 300].forEach((ry, idx) => {
      const w = 34 - idx * 3;
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = 'rgba(18, 15, 20, 0.66)';
      ctx.beginPath(); ctx.moveTo(154 - w, ry + 6); ctx.quadraticCurveTo(154 - w * 0.4, ry - 4, 152, ry + 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(154 + w, ry + 6); ctx.quadraticCurveTo(154 + w * 0.4, ry - 4, 156, ry + 2); ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(214, 206, 196, 0.34)';
      ctx.beginPath(); ctx.moveTo(154 - w + 2, ry + 2); ctx.quadraticCurveTo(154 - w * 0.4, ry - 7, 152, ry - 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(154 + w - 2, ry + 2); ctx.quadraticCurveTo(154 + w * 0.4, ry - 7, 156, ry - 2); ctx.stroke();
    });
    ctx.restore();

    // 5. Sharp Swept-Back Bat Ear
    paintStoneForm(ctx, c => {
      c.moveTo(176, 108); c.lineTo(222, 74); c.lineTo(202, 122); c.closePath();
    }, 178, 76, 220, 120, [[0, '#b5aea7'], [1, '#302c2f']]);

    // 6. Menacing Angular Gothic Gargoyle Head in 3/4 Left Profile
    // (Sharp brow, sunken cheeks, aquiline nose, clenched fanged jaw, pointed chin beard)
    paintStoneForm(ctx, c => {
      c.moveTo(132, 78);
      c.bezierCurveTo(150, 68, 174, 76, 184, 96);
      c.bezierCurveTo(190, 114, 182, 134, 166, 146);
      c.lineTo(148, 164); // pointed carved stone chin beard!
      c.lineTo(136, 148);
      c.lineTo(118, 142); // angular jaw line
      c.lineTo(110, 128); // clenched fanged mouth corner
      c.lineTo(116, 120);
      c.lineTo(106, 114); // narrow aquiline demon nose tip
      c.lineTo(118, 98);  // sharp cheek-brow step
      c.bezierCurveTo(122, 86, 126, 80, 132, 78);
      c.closePath();
    }, 110, 74, 184, 160, [
      [0.0, '#d6cfc6'],
      [0.36, '#908a88'],
      [0.72, '#4d494c'],
      [1.0, '#221f23']
    ], 'rgba(235, 228, 218, 0.28)', { blur: 9, ox: -2, oy: 4 });

    // Angular deeply shadowed eye sockets & sharp frowning V-brow ridge (NO round sunglasses!)
    ctx.save();
    const sLeft = ctx.createRadialGradient(124, 104, 1, 124, 104, 13);
    sLeft.addColorStop(0, 'rgba(8, 6, 10, 0.96)');
    sLeft.addColorStop(0.65, 'rgba(18, 15, 20, 0.72)');
    sLeft.addColorStop(1, 'rgba(18, 15, 20, 0)');
    ctx.fillStyle = sLeft;
    ctx.fillRect(108, 90, 32, 28);

    const sRight = ctx.createRadialGradient(152, 106, 1, 152, 106, 12);
    sRight.addColorStop(0, 'rgba(8, 6, 10, 0.92)');
    sRight.addColorStop(1, 'rgba(18, 15, 20, 0)');
    ctx.fillStyle = sRight;
    ctx.fillRect(138, 92, 28, 26);

    // Chiseled sharp brow ridge angled down sharply to nose bridge
    ctx.beginPath();
    ctx.moveTo(116, 94);
    ctx.lineTo(136, 104);
    ctx.lineTo(164, 92);
    ctx.strokeStyle = '#e0d9ce';
    ctx.lineWidth = 3.0;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // Sunken angular cheek shadow & fanged snarl jaw line
    ctx.strokeStyle = 'rgba(18, 14, 20, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(112, 129);
    ctx.lineTo(128, 132);
    ctx.lineTo(146, 128);
    ctx.stroke();
    // Subtle carved stone fangs
    ctx.fillStyle = '#d6cfc4';
    ctx.beginPath(); ctx.moveTo(118, 130); ctx.lineTo(120, 137); ctx.lineTo(123, 130); ctx.fill();
    ctx.beginPath(); ctx.moveTo(132, 130); ctx.lineTo(134, 136); ctx.lineTo(137, 129); ctx.fill();
    // Carved beard ridges
    ctx.strokeStyle = 'rgba(30, 26, 30, 0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(140, 142); ctx.lineTo(146, 160); ctx.moveTo(148, 140); ctx.lineTo(150, 158); ctx.stroke();
    ctx.restore();

    // 7. Near Long Sweeping Ridged Ram Horn (Forefront relief arcing outward & up!)
    paintStoneForm(ctx, c => {
      c.moveTo(156, 86);
      c.bezierCurveTo(168, 34, 212, 4, 264, 14);
      c.bezierCurveTo(234, 34, 224, 62, 204, 88);
      c.bezierCurveTo(188, 104, 168, 102, 156, 86);
      c.closePath();
    }, 158, 10, 256, 98, [
      [0.0, '#e0d9ce'],
      [0.42, '#99928d'],
      [0.82, '#4c484a'],
      [1.0, '#221f22']
    ], 'rgba(246, 240, 228, 0.34)', { blur: 8, ox: -2, oy: 4 });

    // Growth ridges along curved ram horn
    ctx.save();
    ctx.strokeStyle = 'rgba(26, 22, 26, 0.65)';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    [[172, 68, 200, 76], [182, 50, 212, 58], [198, 32, 228, 40], [218, 18, 242, 26]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
    ctx.restore();

    // 8. Chiseled Spined Shoulder Mantle
    paintStoneForm(ctx, c => {
      c.moveTo(176, 150); c.lineTo(206, 128); c.lineTo(214, 156); c.lineTo(236, 154); c.lineTo(218, 186); c.lineTo(192, 190); c.closePath();
    }, 178, 130, 232, 188, [[0, '#c8c0b6'], [0.6, '#625d5e'], [1, '#242024']]);

    // 9. Ref #3 Exact Claw Grip: Upper claw hooks 12:30-1:30 top-right rim (ZERO center crossing!)
    paintStoneForm(ctx, c => {
      c.moveTo(154, 150);
      c.bezierCurveTo(124, 130, 90, 114, 58, 108);
      c.bezierCurveTo(42, 106, 28, 108, 22, 114);
      c.bezierCurveTo(26, 122, 38, 124, 52, 124);
      c.bezierCurveTo(80, 128, 110, 146, 132, 166);
      c.closePath();
    }, 24, 106, 152, 164, [
      [0.0, '#d8d1c7'],
      [0.42, '#96908c'],
      [0.82, '#504c4e'],
      [1.0, '#262326']
    ], 'rgba(238, 230, 220, 0.30)', { blur: 8, ox: -2, oy: 4 });

    // Lower clawed hand grips 4:30-5:30 lower-right bezel (keeps center orb 100% open!)
    paintStoneForm(ctx, c => {
      c.moveTo(160, 294);
      c.bezierCurveTo(128, 310, 94, 330, 62, 344);
      c.bezierCurveTo(50, 348, 44, 354, 48, 360);
      c.bezierCurveTo(58, 364, 74, 356, 92, 346);
      c.bezierCurveTo(120, 332, 144, 318, 166, 308);
      c.closePath();
    }, 46, 296, 164, 360, [[0, '#c0b9b0'], [0.55, '#6e696a'], [1, '#262326']]);

    // Sharp Carved Stone Claws hooking top-right & bottom-right bezel edges
    ctx.save();
    ctx.strokeStyle = '#dcd5ca';
    ctx.lineCap = 'round';
    ctx.lineWidth = 4.2;
    [[36, 110, 14, 118], [40, 115, 18, 126], [62, 344, 38, 350], [68, 348, 46, 358]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 - 2, (y1 + y2) / 2 - 2, x2, y2);
      ctx.stroke();
    });
    ctx.restore();

    // 10. Chiseled Cathedral Limestone Plinth Base
    paintStoneForm(ctx, c => {
      c.moveTo(60, 354); c.lineTo(276, 354); c.lineTo(294, 376); c.lineTo(42, 376); c.closePath();
    }, 60, 354, 60, 376, [[0, '#9c958d'], [0.45, '#5e595a'], [1, '#242124']], 'rgba(220,212,202,0.20)', { blur: 10, oy: 4 });

    paintStoneForm(ctx, c => {
      c.moveTo(36, 376); c.lineTo(298, 376); c.lineTo(308, 400); c.lineTo(28, 400); c.closePath();
    }, 36, 376, 36, 400, [[0, '#544f50'], [0.55, '#2f2b2f'], [1, '#141216']], 'rgba(170,164,158,0.14)');

    // 11. Limestone pitting grain & cool sapphire bounce light glaze
    applyLimestoneFinish(ctx, W, H, 4242, 'rgba(64, 128, 255, 0.24)', 18, 240, 160);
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
          <div class="hud-bar-assembly">
            <!-- Left Health Orb + 2x Retina Sculpted Limestone Winged Angel -->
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

            <!-- Center Chiseled Gothic Stone Deck -->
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
                  <button class="qmenu-btn" data-modal="controls" title="Controls Guide (?)">?</button>
                  <button class="qmenu-btn" id="btn-hud-mute" title="Toggle Audio Mute">🔊</button>
                </div>
              </div>

              <div class="hud-main-strip">
                <div class="skill-bar" id="skill-bar"></div>
                <div class="hud-divider"></div>
                <div class="belt-bar" id="belt-bar"></div>
              </div>
            </div>

            <!-- Right Mana Orb + 2x Retina Sculpted Limestone Horned Gargoyle -->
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
      const skillsHtml = cls.skills.map(sk =>
        `<div class="class-skill-mini" title="${escapeHtml(sk.name + ' (' + sk.key + ')')}">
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
        if (e.target.closest('button, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card')) {
          e.stopPropagation();
        }
      });
      el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card')) {
          e.stopPropagation();
        }
      });
      el.addEventListener('click', (e) => {
        if (e.target.closest('button, .class-card, .skill-slot, .belt-slot, .minimap-frame, .modal-window, .status-card')) {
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

    // Title screen interactions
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

    // Delegate modal actions & hovers
    if (els.modalWindow) {
      els.modalWindow.addEventListener('click', handleModalClick);
      els.modalWindow.addEventListener('contextmenu', handleModalRightClick);
      els.modalWindow.addEventListener('mousemove', handleModalHover);
      els.modalWindow.addEventListener('mouseleave', () => hideTooltip());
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

    // Keyboard shortcuts (Esc to close modals)
    window.addEventListener('keydown', (e) => {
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
      SOA.Events.on('ui_refresh', () => refreshModal());
      SOA.Events.on('modal_change', (m) => {
        if (m) openModal(m);
        else closeModal();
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
      SOA.Events.on('inventoryChanged', () => refreshModal());
    }
  }

  function checkPointerOverUI(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (SOA.State.mode === 'title' || SOA.State.mode === 'dead' || SOA.State.mode === 'victory') return true;
    if (SOA.State.activeModal) return true;
    return !!target.closest('.hud-bar-assembly, #minimap-wrap, .modal-window, #status-overlay, #title-screen');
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
  }

  function closeModal() {
    SOA.State.activeModal = null;
    lastModalRendered = null;
    if (els.modalBackdrop) els.modalBackdrop.classList.add('hidden');
    if (toastContainer) toastContainer.classList.remove('dimmed-by-modal');
    hideTooltip();
    syncQuickMenuActive();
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
    if (name === 'inventory' || name === 'skills' || name === 'stash') els.modalWindow.classList.add('modal-wide');
    else if (name === 'waypoints' || name === 'controls' || name === 'quests') els.modalWindow.classList.add('modal-narrow');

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
    const total = Math.max(24, emptyCount || 24);
    let cells = '';
    for (let i = 0; i < total; i++) {
      const it = inv[i] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : '';
      cells += `<div class="item-slot ${rCls}" data-action="${it ? actionType : ''}" data-inv-idx="${i}" data-item-source="inventory">${it ? renderItemSlotInner(it) : ''}</div>`;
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

    const commonCount = inv.filter(x => x && x.rarity === 'common' && x.slot !== 'consumable').length;

    return `
      ${modalHeader('Inventory & Gear', `${cls.name} • Level ${p.level || 1}`)}
      <div class="modal-body">
        <div class="modal-cols-2">
          <div>
            <div class="section-heading"><span>Equipment</span><span style="font-size:10px;color:#9c907b">Click to Unequip</span></div>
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
            <div class="section-heading"><span>Backpack (${inv.length}/24)</span><span style="font-size:10px;color:#9c907b">Click to Equip / Use</span></div>
            ${buildBackpackGridHTML(inv, 'equip-inv', 24)}
            <div class="inv-footer">
              <div style="display:flex;gap:12px;font-family:var(--font-num);font-size:13px">
                <span class="currency-gold">◆ ${formatNum(getPlayerGold(p))} Gold</span>
                <span class="currency-shards">✧ ${formatNum(getPlayerShards(p))} Shards</span>
              </div>
              <button class="gothic-btn gothic-btn-sm" data-action="salvage-commons" ${commonCount === 0 ? 'disabled' : ''}>
                Salvage Commons (${commonCount})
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

    const skillsHtml = cls.skills.map(sk => {
      const rank = getSkillRank(p, sk.id);
      const scalePct = Math.round((rank - 1) * 18);
      const canUp = sp > 0 && rank < 5;
      return `
        <div class="skill-upgrade-card">
          <div class="skill-upgrade-icon"><img src="${getSkillIconSrc(sk.id)}" alt="${escapeHtml(sk.name)}" /><span class="skill-key">${escapeHtml(sk.key)}</span></div>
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
        <div class="section-heading"><span>Click Backpack Items to Sell</span><span style="color:#9c907b">Instant 45% value</span></div>
        ${buildBackpackGridHTML(inv, 'sell-inv', 24)}`;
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
        <div class="section-heading"><span>Click Backpack Items to Sell</span></div>
        ${buildBackpackGridHTML(inv, 'sell-inv', 24)}`;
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
    for (let i = 0; i < 24; i++) {
      const it = stash[i] || null;
      const rCls = it ? `rarity-${it.rarity || 'common'}` : '';
      stashCells += `<div class="item-slot ${rCls}" data-action="${it ? 'take-stash' : ''}" data-stash-idx="${i}" data-item-source="stash">${it ? renderItemSlotInner(it) : ''}</div>`;
    }
    return `
      ${modalHeader('Personal Stash', 'Store treasured relics safely across delves')}
      <div class="modal-body">
        <div class="modal-cols-equal">
          <div>
            <div class="section-heading"><span>Stash Vault (${stash.length}/24)</span><span style="font-size:10px;color:#9c907b">Click to Withdraw</span></div>
            <div class="inv-grid">${stashCells}</div>
          </div>
          <div>
            <div class="section-heading"><span>Backpack (${inv.length}/24)</span><span style="font-size:10px;color:#9c907b">Click to Deposit</span></div>
            ${buildBackpackGridHTML(inv, 'move-stash', 24)}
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
    const bindings = [
      ['LMB / Hold', 'Move / Primary Skill / Interact'],
      ['RMB', 'Secondary Class Skill'],
      ['Q / W / E / R', 'Active Class Skills'],
      ['Space', 'Dodge Roll (Brief Invulnerability)'],
      ['1 / 2 / 3 / 4', 'Use Potion Belt Slots'],
      ['Alt (Hold)', 'Show All Ground Loot Labels'],
      ['I', 'Inventory & Paperdoll'],
      ['K', 'Attributes & Skill Tree'],
      ['J', 'Quest Log'],
      ['M', 'Waypoint Realm Map'],
      ['T', 'Open Town Portal'],
      ['Esc', 'Close Active Panel']
    ];
    return `
      ${modalHeader('Controls & Keybindings', 'Sanctum of Ash')}
      <div class="modal-body">
        <div class="controls-grid">
          ${bindings.map(([k, d]) => `<div class="ctrl-row"><span class="ctrl-key">${k}</span><span style="color:#d9ccb3;font-size:12px">${d}</span></div>`).join('')}
        </div>
      </div>`;
  }

  // --------------------------------------------------------------------------
  // Modal Click / Right-Click / Hover Handlers
  // --------------------------------------------------------------------------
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
    if (act === 'unequip') {
      callGame('unequipSlot', target.getAttribute('data-slot'));
      hideTooltip();
      return refreshModal();
    }
    if (act === 'equip-inv') {
      const idx = parseInt(target.getAttribute('data-inv-idx'), 10);
      const it = getInventory(p)[idx];
      if (!it) return;
      if (e.shiftKey && SOA.State.activeModal === 'blacksmith') callGame('sellItem', idx);
      else callGame('equipItem', idx);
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
      callGame('buyItem', merch, idx);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'sell-inv') {
      const idx = parseInt(target.getAttribute('data-inv-idx'), 10);
      callGame('sellItem', idx);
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
      callGame('moveToStash', idx);
      hideTooltip();
      return refreshModal();
    }
    if (act === 'take-stash') {
      const idx = parseInt(target.getAttribute('data-stash-idx'), 10);
      callGame('takeFromStash', idx);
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
    const slot = e.target.closest('.item-slot[data-inv-idx]');
    if (!slot) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = parseInt(slot.getAttribute('data-inv-idx'), 10);
    playClick();
    if (SOA.State.activeModal === 'blacksmith' || SOA.State.activeModal === 'apothecary') {
      callGame('sellItem', idx);
    } else if (SOA.State.activeModal === 'stash') {
      callGame('moveToStash', idx);
    } else {
      callGame('equipItem', idx);
    }
    hideTooltip();
    refreshModal();
  }

  function handleModalHover(e) {
    const el = e.target.closest('[data-item-source]');
    if (!el) return hideTooltip();
    const p = SOA.State.player;
    if (!p) return;
    const src = el.getAttribute('data-item-source');
    let item = null;
    let opts = {};

    if (src === 'equipped') {
      const slot = el.getAttribute('data-slot');
      item = p.equipped && p.equipped[slot];
      opts = { hint: SOA.State.activeModal === 'inventory' ? 'Click to Unequip' : 'Currently Equipped', noCompare: true };
    } else if (src === 'inventory') {
      const idx = parseInt(el.getAttribute('data-inv-idx'), 10);
      item = getInventory(p)[idx];
      if (SOA.State.activeModal === 'blacksmith' || SOA.State.activeModal === 'apothecary') opts.hint = 'Click to Sell';
      else if (SOA.State.activeModal === 'stash') opts.hint = 'Click to Deposit in Stash';
      else opts.hint = item && item.slot === 'consumable' ? 'Click to Use / Belt' : 'Click to Equip';
    } else if (src === 'stash') {
      const idx = parseInt(el.getAttribute('data-stash-idx'), 10);
      item = (SOA.State.stash || [])[idx];
      opts.hint = 'Click to Withdraw';
    } else if (src === 'shop-bs') {
      const idx = parseInt(el.getAttribute('data-shop-idx'), 10);
      item = SOA.State.merchantStock && SOA.State.merchantStock.blacksmith[idx];
      opts.hint = `Click to Buy (${formatNum(item ? item.value : 0)}g)`;
    } else if (src === 'shop-ap') {
      const idx = parseInt(el.getAttribute('data-shop-idx'), 10);
      item = SOA.State.merchantStock && SOA.State.merchantStock.apothecary[idx];
      opts.hint = `Click to Buy (${formatNum(item ? item.value : 0)}g)`;
    }

    if (item) showItemTooltip(item, e.clientX, e.clientY, opts);
    else hideTooltip();
  }

  // --------------------------------------------------------------------------
  // Diablo-Style Rich Floating Item Comparison Tooltip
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

  function formatDelta(val, suffix) {
    if (!val) return '';
    const rounded = Math.round(val);
    if (rounded === 0) return '';
    return rounded > 0
      ? `<span class="tt-stat-delta-up">▲ +${rounded}${suffix}</span>`
      : `<span class="tt-stat-delta-down">▼ ${rounded}${suffix}</span>`;
  }

  function showItemTooltip(item, mx, my, opts) {
    if (!tooltipEl || !item) return;
    opts = opts || {};
    const rDef = SOA.RARITY[item.rarity] || SOA.RARITY.common;
    const p = SOA.State.player;
    const eqItem = (!opts.noCompare && p && p.equipped && item.slot && item.slot !== 'consumable')
      ? p.equipped[item.slot]
      : null;

    const s = item.stats || {};
    const es = (eqItem && eqItem.stats) || {};
    let primaryHtml = '';
    if (s.dmgMax > 0) {
      const avgD = ((s.dmgMin + s.dmgMax) / 2) - ((es.dmgMin || 0) + (es.dmgMax || 0)) / 2;
      primaryHtml = `<div class="tt-primary">${s.dmgMin}–${s.dmgMax} Damage ${eqItem ? formatDelta(avgD, '') : ''}</div>`;
    } else if (s.armor > 0 && item.slot !== 'weapon') {
      primaryHtml = `<div class="tt-primary">${s.armor} Armor ${eqItem ? formatDelta(s.armor - (es.armor || 0), '') : ''}</div>`;
    }

    let statsHtml = '';
    for (const k of Object.keys(STAT_LABELS)) {
      if (k === 'armor' && s.armor > 0 && item.slot !== 'weapon') continue;
      const v = s[k] || 0;
      if (v === 0) continue;
      const [label, suf] = STAT_LABELS[k];
      const delta = eqItem ? formatDelta(v - (es[k] || 0), suf) : '';
      statsHtml += `<div class="tt-stat">${v > 0 ? '+' : ''}${Math.round(v)}${suf} ${label} ${delta}</div>`;
    }

    let compareHtml = '';
    if (eqItem && eqItem.id !== item.id) {
      const diff = getItemPowerScore(item) - getItemPowerScore(eqItem);
      const cls = diff >= 0 ? 'tt-stat-delta-up' : 'tt-stat-delta-down';
      const label = diff >= 0 ? `Upgrade (+${Math.round(diff)} Rating)` : `Downgrade (${Math.round(diff)} Rating)`;
      compareHtml = `
        <div class="tt-compare-block">
          <div class="tt-compare-title">vs. Equipped ${escapeHtml(eqItem.name)}</div>
          <span class="${cls}" style="margin-left:0">${label}</span>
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
    tooltipEl.style.setProperty('--tt-border', '#b9934c');
    tooltipEl.style.setProperty('--tt-color', '#f0cf84');
    tooltipEl.style.setProperty('--tt-glow', 'rgba(228,196,117,0.25)');
    tooltipEl.style.setProperty('--tt-band', 'rgba(130,98,42,0.32)');
    tooltipEl.innerHTML = `
      <div class="tt-header">
        <div class="tt-icon"><img src="${getSkillIconSrc(sk.id)}" alt="" /></div>
        <div>
          <div class="tt-name">${escapeHtml(sk.name)}</div>
          <div class="tt-sub">Key: ${escapeHtml(sk.key)} • Rank ${rank}/5</div>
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
    const tw = rect.width || 280;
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

  function rebuildSkillBar() {
    const p = SOA.State.player;
    if (!p || !els.skillBar) return;
    const cls = SOA.CLASSES[p.classId];
    if (!cls) return;
    builtSkillClass = p.classId;

    const skillsHtml = cls.skills.map((sk, idx) => `
      <div class="skill-slot" data-skill-idx="${idx}" id="hud-skill-${idx}">
        <img src="${getSkillIconSrc(sk.id)}" alt="${escapeHtml(sk.name)}" />
        <span class="skill-key">${escapeHtml(sk.key)}</span>
        <span class="skill-rank-pip" id="hud-skill-rank-${idx}">${getSkillRank(p, sk.id) > 1 ? 'R' + getSkillRank(p, sk.id) : ''}</span>
        ${sk.mana > 0 ? `<span class="skill-mana">${sk.mana}</span>` : ''}
        <div class="skill-cd-overlay hidden" id="hud-skill-cd-${idx}">
          <span class="skill-cd-text" id="hud-skill-cdt-${idx}"></span>
        </div>
      </div>`).join('');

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
    if (builtSkillClass !== p.classId) rebuildSkillBar();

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

      // Rising translucent blown-glass bubbles / luminous arcane motes
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, surfY + 2 * sScale, size, size - surfY);
      ctx.clip();
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        const pr = pt.r * sScale;
        if (isMana) {
          const px = (pt.x + Math.sin(safeT * 1.45 + pt.phase) * pt.orbit) * size;
          const py = ((1 - ((pt.y + safeT * pt.speed) % 1))) * size;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(205, 238, 255, ${pt.alpha})`;
          ctx.fill();
        } else {
          const px = (pt.x + Math.sin(safeT * 2.0 + pt.wobble) * 0.035) * size;
          const py = ((1 - ((pt.y + safeT * pt.speed) % 1))) * size;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 218, 195, ${(pt.alpha * 0.70).toFixed(2)})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(255, 244, 228, ${(pt.alpha * 0.52).toFixed(2)})`;
          ctx.lineWidth = 0.8 * sScale;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const sScale2 = size / 116;
    // Inner bottom fiery/arcane core bounce glow
    const botGlow = ctx.createRadialGradient(cx, size * 0.90, 4 * sScale2, cx, size * 0.90, r * 0.78);
    botGlow.addColorStop(0, palette.bottomBounce);
    botGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, 0, size, size);

    // Thick blown-glass Fresnel rim refraction shadow & inner edge halo
    const edge = ctx.createRadialGradient(cx, cy, r * 0.52, cx, cy, r);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(0.72, 'rgba(0,0,0,0.30)');
    edge.addColorStop(0.92, palette.fresnelRim);
    edge.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, size, size);

    // Signature D2R Dual Specular Glaze (Broad curved upper-left dome highlight)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6 * sScale2, -Math.PI * 0.86, -Math.PI * 0.22);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 6.2 * sScale2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    const spec = ctx.createRadialGradient(cx * 0.62, cy * 0.42, 2 * sScale2, cx * 0.68, cy * 0.48, r * 0.54);
    spec.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    spec.addColorStop(0.28, 'rgba(255, 255, 255, 0.18)');
    spec.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spec;
    ctx.beginPath();
    ctx.ellipse(cx * 0.72, cy * 0.46, r * 0.40, r * 0.22, -0.56, 0, Math.PI * 2);
    ctx.fill();

    // Crisp bright specular reflection bead + secondary glint
    ctx.beginPath();
    ctx.arc(cx * 0.50, cy * 0.40, 3.8 * sScale2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx * 0.60, cy * 0.32, 1.8 * sScale2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.fill();

    // Delicate lower-right curved bounce caustic crescent
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5 * sScale2, Math.PI * 0.14, Math.PI * 0.46);
    ctx.strokeStyle = palette.rimReflect;
    ctx.lineWidth = 2.6 * sScale2;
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
      emptyTop: '#1a0607', emptyBot: '#060203',
      liqTop: '#cf3e2c', liqMid: '#8f0b0d', liqDeep: '#3d0306', liqGlow: '#6e100d',
      nebulaCore: 'rgba(215, 62, 30, 0.44)', nebulaMid: 'rgba(130, 10, 14, 0.30)',
      causticHi: 'rgba(235, 138, 86, 0.18)', fresnelRim: 'rgba(205, 52, 36, 0.24)',
      swirl: 'rgba(64, 3, 8, 0.44)', crest: 'rgba(242, 198, 168, 0.72)',
      rimReflect: 'rgba(205, 96, 62, 0.38)',
      bottomBounce: `rgba(210, 58, 28, ${(0.24 + hpSafe * 0.26).toFixed(2)})`
    }, hpBubbles, false);

    drawLiquidOrb(mpOrbCtx, 256, mpSafe, mpSafe, t, {
      emptyTop: '#060a1c', emptyBot: '#03040b',
      liqTop: '#5698e0', liqMid: '#133aa3', liqDeep: '#090e4a', liqGlow: '#321978',
      nebulaCore: 'rgba(82, 152, 232, 0.42)', nebulaMid: 'rgba(72, 34, 162, 0.32)',
      causticHi: 'rgba(148, 198, 240, 0.20)', fresnelRim: 'rgba(62, 122, 215, 0.26)',
      swirl: 'rgba(42, 16, 118, 0.42)', crest: 'rgba(182, 218, 242, 0.74)',
      rimReflect: 'rgba(98, 156, 225, 0.38)',
      bottomBounce: `rgba(68, 126, 225, ${(0.24 + mpSafe * 0.26).toFixed(2)})`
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

    const isWalkableMM = (tl) => tl === T.FLOOR || tl === T.CARPET || tl === T.GRASS || tl === T.COBBLE || tl === T.STAIRS_DOWN || tl === T.STAIRS_UP || tl === T.WAYPOINT;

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
        const text = `[Click] ${inter.label || inter.name || 'Interact'}`;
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
