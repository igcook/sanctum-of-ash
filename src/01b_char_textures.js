// ============================================================================
// SANCTUM OF ASH - Bespoke Hero & NPC Character PBR Textures
// 10 x 512x512 procedural PBR recipes registered via SOA.Textures.register
// (with fallback queue SOA._extraTexRecipes for load-order independence).
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const U = (SOA.Textures && SOA.Textures._utils) || null;

  function registerTex(name, recipe) {
    if (SOA.Textures && typeof SOA.Textures.register === 'function') {
      SOA.Textures.register(name, recipe);
    } else {
      SOA._extraTexRecipes = SOA._extraTexRecipes || Object.create(null);
      SOA._extraTexRecipes[name] = recipe;
    }
  }

  // --------------------------------------------------------------------------
  // Compact local utility fallbacks (used when 01_textures._utils is absent)
  // --------------------------------------------------------------------------
  const SIZE = (U && U.SIZE) || 512;

  const clamp = (U && U.clamp) || function (v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  };
  const lerp = (U && U.lerp) || function (a, b, t) {
    return a + (b - a) * t;
  };
  const smooth = (U && U.smooth) || function (t) {
    return t * t * (3 - 2 * t);
  };
  const sstep = (U && U.sstep) || function (edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const hash2 = (U && U.hash2) || function (ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const makeRng = (U && U.makeRng) || function (seed) {
    let s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const buildFBMField = (U && U.buildFBMField) || function (size, basePx, basePy, octaves, seed) {
    const out = new Float32Array(size * size);
    const ix0Arr = new Int32Array(size);
    const ix1Arr = new Int32Array(size);
    const fxArr = new Float32Array(size);
    let amp = 0.5, norm = 0, px = basePx, py = basePy;
    for (let o = 0; o < octaves; o++) {
      const lat = new Float32Array(px * py);
      const sd = seed + o * 97;
      for (let ly = 0; ly < py; ly++) {
        const row = ly * px;
        for (let lx = 0; lx < px; lx++) lat[row + lx] = hash2(lx, ly, sd);
      }
      const scaleX = px / size;
      for (let x = 0; x < size; x++) {
        const fx = x * scaleX;
        const i0 = Math.floor(fx) % px;
        const f = fx - Math.floor(fx);
        ix0Arr[x] = i0;
        ix1Arr[x] = (i0 + 1) % px;
        fxArr[x] = f * f * (3 - 2 * f);
      }
      const scaleY = py / size;
      for (let y = 0; y < size; y++) {
        const fyFull = y * scaleY;
        const iy0 = Math.floor(fyFull) % py;
        const iy1 = (iy0 + 1) % py;
        const f = fyFull - Math.floor(fyFull);
        const fy = f * f * (3 - 2 * f);
        const r0 = iy0 * px, r1 = iy1 * px, outRow = y * size;
        for (let x = 0; x < size; x++) {
          const i0 = ix0Arr[x], i1 = ix1Arr[x], fx = fxArr[x];
          const top = lat[r0 + i0] + (lat[r0 + i1] - lat[r0 + i0]) * fx;
          const bot = lat[r1 + i0] + (lat[r1 + i1] - lat[r1 + i0]) * fx;
          out[outRow + x] += amp * (top + (bot - top) * fy);
        }
      }
      norm += amp; amp *= 0.5; px *= 2; py *= 2;
    }
    const inv = 1 / norm;
    for (let i = 0; i < size * size; i++) out[i] *= inv;
    return out;
  };
  const buildNoise1Field = (U && U.buildNoise1Field) || function (size, cells, seed) {
    return buildFBMField(size, cells, cells, 1, seed);
  };
  const buildVoronoiField = (U && U.buildVoronoiField) || function (size, cells, seed, jitter) {
    const n = size * size;
    const d1Out = new Float32Array(n);
    const edgeOut = new Float32Array(n);
    const idOut = new Float32Array(n);
    const jit = jitter === undefined ? 0.78 : jitter;
    const pad = (1 - jit) * 0.5;
    const cc = cells * cells;
    const rxArr = new Float32Array(cc);
    const ryArr = new Float32Array(cc);
    const idArr = new Float32Array(cc);
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        const k = cy * cells + cx;
        rxArr[k] = hash2(cx, cy, seed) * jit + pad;
        ryArr[k] = hash2(cx, cy, seed + 53) * jit + pad;
        idArr[k] = hash2(cx, cy, seed + 131);
      }
    }
    const scale = cells / size;
    const cRows = [0, 0, 0], cCols = [0, 0, 0], cGys = [0, 0, 0], cGxs = [0, 0, 0];
    for (let y = 0; y < size; y++) {
      const py = y * scale, iy = Math.floor(py);
      cRows[0] = ((iy - 1 + cells) % cells) * cells;
      cRows[1] = (iy % cells) * cells;
      cRows[2] = ((iy + 1) % cells) * cells;
      cGys[0] = iy - 1; cGys[1] = iy; cGys[2] = iy + 1;
      const outRow = y * size;
      for (let x = 0; x < size; x++) {
        const px = x * scale, ix = Math.floor(px);
        cCols[0] = (ix - 1 + cells) % cells;
        cCols[1] = ix % cells;
        cCols[2] = (ix + 1) % cells;
        cGxs[0] = ix - 1; cGxs[1] = ix; cGxs[2] = ix + 1;
        let d1 = 99, d2 = 99, id = 0;
        for (let oy = 0; oy < 3; oy++) {
          const rBase = cRows[oy], gy = cGys[oy];
          for (let ox = 0; ox < 3; ox++) {
            const k = rBase + cCols[ox];
            const dx = (cGxs[ox] + rxArr[k]) - px;
            const dy = (gy + ryArr[k]) - py;
            const dsq = dx * dx + dy * dy;
            if (dsq < d1) { d2 = d1; d1 = dsq; id = idArr[k]; }
            else if (dsq < d2) { d2 = dsq; }
          }
        }
        const s1 = Math.sqrt(d1), s2 = Math.sqrt(d2);
        const idx = outRow + x;
        d1Out[idx] = s1; edgeOut[idx] = s2 - s1; idOut[idx] = id;
      }
    }
    return { d1: d1Out, edge: edgeOut, id: idOut, size };
  };
  const setPixel = (U && U.setPixel) || function (buf, x, y, r, g, b, h, a) {
    const idx = y * buf.size + x, i = idx * 4;
    buf.albedo[i]     = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
    buf.albedo[i + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
    buf.albedo[i + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
    buf.albedo[i + 3] = a === undefined ? 255 : (a <= 0 ? 0 : a >= 1 ? 255 : (a * 255 + 0.5) | 0);
    buf.height[idx] = h <= 0 ? 0 : h >= 1 ? 1 : h;
  };
  const setORM = (U && U.setORM) || function (buf, x, y, ao, rough, height, wetness) {
    const idx = y * buf.size + x, i = idx * 4;
    buf.orm[i]     = ao <= 0 ? 0 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
    buf.orm[i + 1] = rough <= 0 ? 0 : rough >= 1 ? 255 : (rough * 255 + 0.5) | 0;
    buf.orm[i + 2] = height <= 0 ? 0 : height >= 1 ? 255 : (height * 255 + 0.5) | 0;
    const w = wetness || 0;
    buf.orm[i + 3] = w <= 0 ? 0 : w >= 1 ? 255 : (w * 255 + 0.5) | 0;
    buf.ormWritten = true;
  };
  const blendPixel = (U && U.blendPixel) || function (buf, x, y, r, g, b, h, ao, rough, wet, alpha) {
    if (alpha <= 0.001) return;
    const a = alpha > 1 ? 1 : alpha, inv = 1 - a;
    const idx = y * buf.size + x, i = idx * 4;
    const al = buf.albedo, orm = buf.orm;
    al[i]     = clamp(al[i] * inv + r * 255 * a, 0, 255);
    al[i + 1] = clamp(al[i + 1] * inv + g * 255 * a, 0, 255);
    al[i + 2] = clamp(al[i + 2] * inv + b * 255 * a, 0, 255);
    al[i + 3] = 255;
    const nh = buf.height[idx] * inv + h * a;
    buf.height[idx] = nh <= 0 ? 0 : nh >= 1 ? 1 : nh;
    orm[i]     = clamp(orm[i] * inv + ao * 255 * a, 0, 255);
    orm[i + 1] = clamp(orm[i + 1] * inv + rough * 255 * a, 0, 255);
    orm[i + 2] = clamp(nh * 255, 0, 255);
    orm[i + 3] = clamp(orm[i + 3] * inv + wet * 255 * a, 0, 255);
    buf.ormWritten = true;
  };
  const stampBlade = (U && U.stampBlade) || function (buf, mask, cx, cy, angle, len, halfW, curve, r0, g0, b0, r1, g1, b1, h0, h1, rough0, rough1, ao0, ao1, wet, shadowAmt) {
    const s = buf.size, ca = Math.cos(angle), sa = Math.sin(angle);
    const px = -sa, py = ca;
    const steps = Math.max(4, Math.ceil(len * 1.15));
    const invSteps = 1 / steps;
    const al = buf.albedo, orm = buf.orm, ht = buf.height;
    for (let k = 0; k <= steps; k++) {
      const t = k * invSteps;
      const arch = curve * t * t;
      const bx = cx + ca * (t * len) + px * arch;
      const by = cy + sa * (t * len) + py * arch;
      const hw = halfW * (1 - t * 0.84);
      const rCol = (r0 + (r1 - r0) * t) * 255;
      const gCol = (g0 + (g1 - g0) * t) * 255;
      const bCol = (b0 + (b1 - b0) * t) * 255;
      const bh = h0 + (h1 - h0) * t;
      const bAo = (ao0 + (ao1 - ao0) * t) * 255;
      const bR = (rough0 + (rough1 - rough0) * t) * 255;
      const bW = wet * 255;
      if (shadowAmt > 0 && k < steps) {
        const sx = (Math.round(bx + 0.9)) & mask;
        const sy = (Math.round(by + 1.0)) & mask;
        const si = (sy * s + sx) * 4;
        const sh = 1 - shadowAmt * (1 - t * 0.55);
        al[si] *= sh; al[si + 1] *= sh; al[si + 2] *= sh;
        orm[si] *= (1 - shadowAmt * 0.5);
      }
      const span = Math.max(0, Math.ceil(hw));
      for (let w = -span; w <= span; w++) {
        const d = span === 0 ? 0 : Math.abs(w) / (hw + 0.35);
        if (d > 1) continue;
        const x = (Math.round(bx + px * w)) & mask;
        const y = (Math.round(by + py * w)) & mask;
        const idx = y * s + x;
        const ridge = 1 - d * d * 0.42;
        const nh = clamp(bh * ridge, 0, 1);
        if (nh >= ht[idx] - 0.04) {
          const i = idx * 4;
          const shade = 0.86 + 0.16 * ridge;
          al[i]     = clamp(rCol * shade, 0, 255);
          al[i + 1] = clamp(gCol * shade, 0, 255);
          al[i + 2] = clamp(bCol * shade, 0, 255);
          al[i + 3] = 255;
          ht[idx] = nh;
          orm[i]     = clamp(bAo * (0.9 + 0.1 * ridge), 0, 255);
          orm[i + 1] = clamp(bR, 0, 255);
          orm[i + 2] = (nh * 255 + 0.5) | 0;
          orm[i + 3] = clamp(bW, 0, 255);
        }
      }
    }
    buf.ormWritten = true;
  };

  // Seamless signed delta across periodic [0,1)
  function wrapDelta(a, b) {
    let d = a - b;
    if (d > 0.5) d -= 1;
    else if (d < -0.5) d += 1;
    return d;
  }

  function gaussian(dx, dy, sx, sy) {
    const nx = dx / sx, ny = dy / sy;
    return Math.exp(-0.5 * (nx * nx + ny * ny));
  }

  // Fast bilinear sample from power-of-2 square field
  function sampleF(field, s, u, v) {
    const mask = s - 1;
    const x = u * s, y = v * s;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const ix0 = x0 & mask, iy0 = y0 & mask;
    const ix1 = (ix0 + 1) & mask, iy1 = (iy0 + 1) & mask;
    const r0 = iy0 * s, r1 = iy1 * s;
    const t = field[r0 + ix0] + (field[r0 + ix1] - field[r0 + ix0]) * fx;
    return t + ((field[r1 + ix0] + (field[r1 + ix1] - field[r1 + ix0]) * fx) - t) * fy;
  }

  // Helper to stamp a smooth domed metallic rivet
  function stampRivet(buf, cx, cy, rad, baseR, baseG, baseB, hiR, hiG, hiB, baseRough, metalBright) {
    const s = buf.size, mask = s - 1;
    const span = Math.ceil(rad * 1.9);
    for (let dy = -span; dy <= span; dy++) {
      const y = (cy + dy) & mask;
      for (let dx = -span; dx <= span; dx++) {
        const x = (cx + dx) & mask;
        const d = Math.sqrt(dx * dx + dy * dy) / rad;
        if (d > 1.85) continue;
        if (d > 1.0) {
          // Recessed contact shadow ring around rivet collar
          const ring = Math.exp(-Math.pow((d - 1.08) / 0.28, 2));
          const a = ring * 0.62;
          blendPixel(buf, x, y, 0.04, 0.035, 0.03, 0.14, 0.26, 0.86, 0.02, a);
        } else {
          // Spherical rivet dome with directional top-left sheen
          const z = Math.sqrt(Math.max(0, 1 - d * d));
          const spec = clamp(0.38 - (dx / rad) * 0.42 - (dy / rad) * 0.48 + z * 0.45, 0, 1);
          const rim = sstep(0.68, 0.98, d);
          const rr = lerp(baseR, hiR, spec * metalBright) * (1 - rim * 0.35);
          const gg = lerp(baseG, hiG, spec * metalBright) * (1 - rim * 0.35);
          const bb = lerp(baseB, hiB, spec * metalBright) * (1 - rim * 0.35);
          const h = clamp(0.58 + z * 0.40, 0, 1);
          const ao = lerp(0.56, 1.0, z);
          const rough = clamp(baseRough - spec * 0.14 + rim * 0.18, 0.14, 0.9);
          setPixel(buf, x, y, rr, gg, bb, h);
          setORM(buf, x, y, ao, rough, h, 0.02);
        }
      }
    }
  }

  // Helper to paint an anatomical segment (line) with tapered width
  function drawLineSegment(buf, x0, y0, x1, y1, w0, w1, r, g, b, h, ao, rough, alpha) {
    const s = buf.size, mask = s - 1;
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.max(2, Math.ceil(len * 1.4));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = x0 + dx * t, cy = y0 + dy * t;
      const hw = lerp(w0, w1, t);
      const rad = Math.ceil(hw + 1);
      for (let oy = -rad; oy <= rad; oy++) {
        for (let ox = -rad; ox <= rad; ox++) {
          const dist = Math.sqrt(ox * ox + oy * oy);
          if (dist > hw + 0.6) continue;
          const cov = 1 - sstep(hw * 0.35, hw + 0.6, dist);
          const a = alpha * cov;
          if (a <= 0.005) continue;
          const x = (Math.round(cx) + ox) & mask;
          const y = (Math.round(cy) + oy) & mask;
          blendPixel(buf, x, y, r, g, b, h, ao, rough, 0, a);
        }
      }
    }
  }

  // ==========================================================================
  // SHARED ANATOMICAL FACE PAINTING ENGINE (aligned precisely to head_human)
  // u = 0.25 -> front (+Z), right eye u = 0.1943, left eye u = 0.3057, v = 0.545
  // v = 0.00 chin .. v = 0.25 lips .. v = 0.34 nostrils .. v = 0.65 brows .. v = 1.00 crown
  // ==========================================================================
  function paintHumanFace(buf, cfg) {
    const s = buf.size;
    const inv = 1 / s;
    const seed = cfg.seed;

    const fBroad = buildFBMField(s, 4, 4, 3, seed + 11);
    const fMid = buildFBMField(s, 14, 14, 3, seed + 47);
    const fPore = buildFBMField(s, 64, 64, 2, seed + 93);
    const fFine = buildNoise1Field(s, 128, seed + 157);
    const fStreak = buildFBMField(s, 8, 28, 3, seed + 211);

    const skR = cfg.skin[0], skG = cfg.skin[1], skB = cfg.skin[2];
    const shR = cfg.shadow[0], shG = cfg.shadow[1], shB = cfg.shadow[2];
    const flR = cfg.flush[0], flG = cfg.flush[1], flB = cfg.flush[2];
    const lipR = cfg.lips[0], lipG = cfg.lips[1], lipB = cfg.lips[2];
    const iris0 = cfg.irisOuter, iris1 = cfg.irisInner;
    const hairR = cfg.hair[0], hairG = cfg.hair[1], hairB = cfg.hair[2];
    const browR = cfg.brow[0], browG = cfg.brow[1], browB = cfg.brow[2];
    const baseRough = cfg.rough;

    for (let y = 0; y < s; y++) {
      const v = (y + 0.5) * inv;
      const row = y * s;

      // Neck/lower jaw shadow & upper crown hairline transition
      const neckShadow = sstep(0.18, 0.0, v);
      const hairlineBase = 0.875 + 0.028 * Math.cos((v) * Math.PI);

      for (let x = 0; x < s; x++) {
        const u = (x + 0.5) * inv;
        const idx = row + x;
        const du = wrapDelta(u, 0.25); // 0 = center of face (+Z)
        const au = Math.abs(du);
        const frontMask = sstep(0.32, 0.08, au);
        const sideMask = sstep(0.46, 0.18, au);

        const nB = fBroad[idx];
        const nM = fMid[idx];
        const nP = fPore[idx];
        const nF = fFine[idx];
        const nS = fStreak[idx];

        // Start from mottled organic skin tone
        const mottle = (nB - 0.5) * 0.09 + (nM - 0.5) * 0.065;
        let r = skR + mottle * 0.95;
        let g = skG + mottle * 0.80;
        let b = skB + mottle * 0.65;

        // Slight cooler/darker back-of-head & side neck tone (seamless around u=0..1)
        const backShade = sstep(0.17, 0.48, au);
        r = lerp(r, r * 0.80 + shR * 0.14, backShade * 0.65);
        g = lerp(g, g * 0.78 + shG * 0.14, backShade * 0.65);
        b = lerp(b, b * 0.76 + shB * 0.16, backShade * 0.65);

        let h = 0.52 + (nM - 0.5) * 0.06 + (nP - 0.5) * 0.05;
        let ao = 0.90 + (nB - 0.5) * 0.08 - (0.5 - nP) * 0.05;
        let rough = baseRough + (nP - 0.5) * 0.09 + (nM - 0.5) * 0.06;
        let wet = 0.02;

        // Subtle pore dimpling
        const pore = Math.max(0, 0.44 - nP) * 2.2 * (0.45 + 0.55 * nF);
        h -= pore * 0.032;
        ao -= pore * 0.075;
        rough += pore * 0.06;

        // Fast spatial guard: skip expensive front-face anatomy on sides/back of head
        if (au < 0.24 && v > 0.10 && v < 0.92) {
        // Facial macro chiaroscuro planes
        // 1. Forehead center & brow ridge highlight
        const foreheadHi = v > 0.54 ? gaussian(du, v - 0.74, 0.085, 0.075) : 0;
        r += foreheadHi * 0.072; g += foreheadHi * 0.060; b += foreheadHi * 0.045;
        rough -= foreheadHi * 0.07;

        const browRidgeHi = (v > 0.56 && v < 0.74) ? gaussian(au - 0.052, v - 0.650, 0.048, 0.022) * frontMask : 0;
        r += browRidgeHi * 0.055; g += browRidgeHi * 0.044; b += browRidgeHi * 0.030;
        h += browRidgeHi * 0.08;

        // Temple recess shading
        const templeSh = (au > 0.05 && v > 0.48 && v < 0.86) ? gaussian(au - 0.135, v - 0.67, 0.038, 0.065) : 0;
        r = lerp(r, shR, templeSh * 0.34);
        g = lerp(g, shG, templeSh * 0.34);
        b = lerp(b, shB, templeSh * 0.32);
        ao -= templeSh * 0.14;

        // 2. Zygomatic cheekbones (warm flush + subtle highlight + lower cheek hollow)
        const cheekFlush = (v > 0.29 && v < 0.58) ? gaussian(au - 0.076, v - 0.435, 0.042, 0.048) : 0;
        const cheekHi = (v > 0.37 && v < 0.54) ? gaussian(au - 0.070, v - 0.456, 0.032, 0.024) : 0;
        r = lerp(r, flR, cheekFlush * (cfg.cheekFlushAmt || 0.34));
        g = lerp(g, flG, cheekFlush * (cfg.cheekFlushAmt || 0.34));
        b = lerp(b, flB, cheekFlush * (cfg.cheekFlushAmt || 0.34));
        r += cheekHi * (cfg.cheekHiAmt || 0.065);
        g += cheekHi * (cfg.cheekHiAmt || 0.052);
        b += cheekHi * (cfg.cheekHiAmt || 0.038);
        h += cheekHi * 0.07;
        rough -= cheekHi * 0.08;

        const subMalar = (v > 0.14 && v < 0.50) ? gaussian(au - 0.088, v - 0.315, 0.036, 0.065) : 0;
        r = lerp(r, shR, subMalar * (cfg.hollowAmt || 0.36));
        g = lerp(g, shG, subMalar * (cfg.hollowAmt || 0.36));
        b = lerp(b, shB, subMalar * (cfg.hollowAmt || 0.36));
        ao -= subMalar * 0.16;

        // 3. Nose bridge highlight, soft side planes, rounded tip, nostril wings & shadow
        if (au < 0.085 && v > 0.24 && v < 0.72) {
        const noseBridge = gaussian(du, v - 0.475, 0.011, 0.095);
        const noseSide = gaussian(au - 0.020, v - 0.450, 0.013, 0.075);
        const noseTip = gaussian(du, v - 0.365, 0.014, 0.020);
        const noseUnder = gaussian(du, v - 0.332, 0.024, 0.014);
        const nostril = gaussian(au - 0.0145, v - 0.338, 0.0058, 0.0055);
        const philtrum = gaussian(du, v - 0.304, 0.0075, 0.024);

        r += (noseBridge * 0.085 + noseTip * 0.105);
        g += (noseBridge * 0.068 + noseTip * 0.080);
        b += (noseBridge * 0.048 + noseTip * 0.056);
        r = lerp(r, flR, noseTip * 0.24);
        g = lerp(g, flG, noseTip * 0.24);
        b = lerp(b, flB, noseTip * 0.24);
        h += noseBridge * 0.11 + noseTip * 0.13;
        rough -= noseBridge * 0.09 + noseTip * 0.12;

        r = lerp(r, shR, noseSide * 0.30 + noseUnder * 0.46 + philtrum * 0.22);
        g = lerp(g, shG, noseSide * 0.30 + noseUnder * 0.46 + philtrum * 0.22);
        b = lerp(b, shB, noseSide * 0.28 + noseUnder * 0.44 + philtrum * 0.22);
        ao -= (noseSide * 0.12 + noseUnder * 0.24 + philtrum * 0.10);

        if (nostril > 0.04) {
          r = lerp(r, 0.06, nostril * 0.92);
          g = lerp(g, 0.035, nostril * 0.92);
          b = lerp(b, 0.03, nostril * 0.92);
          h -= nostril * 0.24;
          ao -= nostril * 0.56;
          rough = lerp(rough, 0.85, nostril);
        }

        // Nasolabial fold crease
        const nlX = 0.028 + Math.max(0, 0.36 - v) * 0.22;
        const nlBand = sstep(0.36, 0.32, v) * sstep(0.18, 0.24, v);
        if (nlBand > 0.005) {
          const nlD = (au - nlX) / 0.0085;
          const nasolabial = Math.exp(-nlD * nlD) * nlBand * (cfg.foldAmt || 0.35);
          r = lerp(r, shR * 0.82, nasolabial);
          g = lerp(g, shG * 0.80, nasolabial);
          b = lerp(b, shB * 0.80, nasolabial);
          h -= nasolabial * 0.055;
          ao -= nasolabial * 0.22;
        }
        }

        // 4. Deep natural orbital eye sockets (centered u = 0.25 ± 0.0557, v = 0.545)
        if (v > 0.42 && v < 0.68 && au < 0.16) {
        const eyeDU = au - 0.0557;
        const eyeDV = v - 0.545;
        const socket = gaussian(eyeDU, eyeDV + 0.004, 0.031, 0.038);
        const innerCorner = gaussian(au - 0.029, eyeDV + 0.002, 0.014, 0.020);
        const underEyeBag = gaussian(eyeDU, eyeDV + 0.027, 0.026, 0.010);
        const socketDark = clamp(socket * 0.72 + innerCorner * 0.42, 0, 0.88);
        r = lerp(r, shR * 0.66, socketDark);
        g = lerp(g, shG * 0.60, socketDark);
        b = lerp(b, shB * 0.62, socketDark);
        ao -= socketDark * 0.40;
        h -= socket * 0.14;

        // Slight infraorbital highlight rim catching campfire bounce
        r += underEyeBag * 0.032; g += underEyeBag * 0.025; b += underEyeBag * 0.018;
        h += underEyeBag * 0.03;

        // 5. Realistic almond eye (sclera + iris + pupil + catchlight + upper crease + lashes)
        const eyeTilt = cfg.eyeTilt || 0.06;
        const ex = eyeDU / 0.0235;
        const ey = (eyeDV - eyeTilt * eyeDU) / 0.0112;
        const eyeEnvTop = Math.max(0, 1 - ex * ex) * 1.05;
        const eyeEnvBot = Math.max(0, 1 - ex * ex) * 0.82;
        if (Math.abs(ex) < 1.38 && Math.abs(ey) < 2.2) {
          // Upper lid crease fold above the eye
          const creaseDist = Math.abs(ey - (eyeEnvTop + 0.48));
          const crease = Math.exp(-creaseDist * creaseDist * 14.0) * sstep(1.22, 0.72, Math.abs(ex));
          r = lerp(r, shR * 0.36, crease * 0.68);
          g = lerp(g, shG * 0.32, crease * 0.68);
          b = lerp(b, shB * 0.32, crease * 0.68);
          h -= crease * 0.06;
          ao -= crease * 0.30;

          // Subtle upper lash / optional kohl wing line
          const lashAmt = cfg.kohl ? 0.90 : 0.72;
          const kohlD = ey - 0.16;
          const kohlWing = cfg.kohl ? sstep(0.65, 1.28, ex) * Math.exp(-kohlD * kohlD * 18) * 0.65 : 0;
          const ulD = ey - eyeEnvTop, llD = ey + eyeEnvBot;
          const upperLash = Math.exp(-ulD * ulD * 15.0) * sstep(1.20, 0.82, Math.abs(ex)) * lashAmt;
          const lowerLash = Math.exp(-llD * llD * 18.0) * sstep(1.12, 0.68, Math.abs(ex)) * (cfg.kohl ? 0.52 : 0.28);
          const lash = clamp(upperLash + lowerLash + kohlWing, 0, 0.95);

          // Inside eyeball almond opening
          const inEye = ey < eyeEnvTop && ey > -eyeEnvBot;
          if (inEye) {
            const topShade = sstep(-eyeEnvBot, eyeEnvTop, ey);
            const cornerShade = sstep(0.42, 1.02, Math.abs(ex));
            // Shadowed warm ivory-slate sclera (authentic D2R chiaroscuro, never glowing white!)
            let er = 0.64 - topShade * 0.24 - cornerShade * 0.22;
            let eg = 0.60 - topShade * 0.24 - cornerShade * 0.23;
            let eb = 0.57 - topShade * 0.22 - cornerShade * 0.20;
            // Inner caruncle warm pink tint
            if (ex < -0.68) {
              const car = sstep(-0.68, -0.96, ex);
              er = lerp(er, 0.44, car * 0.7);
              eg = lerp(eg, 0.22, car * 0.7);
              eb = lerp(eb, 0.20, car * 0.7);
            }

            // Iris & pupil in isotropic angular space
            const ix = eyeDU / 0.0110;
            const iy = (eyeDV - 0.0005) / 0.0110;
            const ir = Math.sqrt(ix * ix + iy * iy);
            if (ir < 1.02) {
              const ia = Math.atan2(iy, ix);
              const fiber = 0.5 + 0.5 * Math.sin(ia * 26.0 + nF * 4.0) * 0.5 + 0.25 * Math.sin(ia * 44.0 - nP * 5.0);
              const midT = clamp((ir - 0.28) / 0.62, 0, 1);
              let irR = lerp(iris1[0], iris0[0], midT) * (0.76 + fiber * 0.42);
              let irG = lerp(iris1[1], iris0[1], midT) * (0.76 + fiber * 0.42);
              let irB = lerp(iris1[2], iris0[2], midT) * (0.76 + fiber * 0.42);
              // Dark limbal ring around iris edge
              const limbal = sstep(0.70, 0.98, ir);
              irR = lerp(irR, 0.05, limbal * 0.85);
              irG = lerp(irG, 0.04, limbal * 0.85);
              irB = lerp(irB, 0.04, limbal * 0.85);
              // Deep dark pupil
              const pupil = 1 - sstep(0.28, 0.40, ir);
              irR = lerp(irR, 0.025, pupil);
              irG = lerp(irG, 0.022, pupil);
              irB = lerp(irB, 0.024, pupil);
              // Subtle brow overhang darkening across top of iris
              const irisShadow = 1 - sstep(0.25, 0.95, topShade) * 0.46;
              irR *= irisShadow; irG *= irisShadow; irB *= irisShadow;
              const edgeBlend = 1 - sstep(0.90, 1.02, ir);
              er = lerp(er, irR, edgeBlend);
              eg = lerp(eg, irG, edgeBlend);
              eb = lerp(eb, irB, edgeBlend);
              // Tiny subtle corneal catchlight
              const cl = gaussian(ix + 0.28, iy - 0.30, 0.14, 0.12);
              er += cl * 0.62; eg += cl * 0.58; eb += cl * 0.52;
            }
            const eyeSoft = sstep(eyeEnvTop, eyeEnvTop - 0.18, ey) * sstep(-eyeEnvBot, -eyeEnvBot + 0.14, ey);
            r = lerp(r, er, eyeSoft);
            g = lerp(g, eg, eyeSoft);
            b = lerp(b, eb, eyeSoft);
            h = lerp(h, 0.54, eyeSoft * 0.5);
            rough = lerp(rough, 0.11, eyeSoft);
            wet = lerp(wet, 0.52, eyeSoft);
            ao = lerp(ao, 0.56 + 0.20 * (1 - topShade), eyeSoft);
          }

          if (lash > 0.02) {
            r = lerp(r, 0.045, lash);
            g = lerp(g, 0.032, lash);
            b = lerp(b, 0.028, lash);
            h += lash * 0.02;
            ao -= lash * 0.35;
            rough = lerp(rough, 0.78, lash);
          }
        }
        }

        // 6. Sculpted multi-layered eyebrows (curved natural arch + tapered ends + hair strands)
        if (v > 0.56 && v < 0.72) {
        const bxNorm = (au - 0.024) / 0.068; // 0 inner .. 1 outer
        if (bxNorm > -0.1 && bxNorm < 1.1) {
          const archV = 0.625 + Math.sin(clamp(bxNorm, 0, 1) * Math.PI * 0.92) * (cfg.browArch || 0.026)
            - clamp(bxNorm, 0, 1) * (cfg.browSlope || 0.008)
            + (1 - clamp(bxNorm, 0, 1)) * (cfg.browDip || 0.0);
          const halfThick = (cfg.browThick || 0.011) * (0.45 + 0.68 * Math.sin(clamp(bxNorm, 0, 1) * Math.PI * 0.85)) * (bxNorm > 0.85 ? sstep(1.06, 0.80, bxNorm) : 1);
          const dvB = v - archV;
          const bMask = (1 - sstep(halfThick * 0.4, halfThick * 1.25, Math.abs(dvB)))
            * sstep(-0.08, 0.10, bxNorm) * sstep(1.08, 0.84, bxNorm);
          if (bMask > 0.01) {
            const hairWave = 0.5 + 0.5 * Math.sin((au * 380 + dvB * 480) + nS * 5.0);
            const strand = bMask * (0.42 + 0.58 * hairWave) * (cfg.browDensity || 0.88);
            const brShade = 0.82 + 0.30 * hairWave;
            r = lerp(r, browR * brShade, strand);
            g = lerp(g, browG * brShade, strand);
            b = lerp(b, browB * brShade, strand);
            h += strand * 0.055;
            ao -= strand * 0.18;
            rough = lerp(rough, 0.86, strand);
          }
        }

        // Glabella frown furrow lines between brows (warrior/archer intensity)
        if (cfg.furrowAmt > 0 && au < 0.04) {
          const f1 = (au - 0.011) / 0.0038, f2 = au / 0.003;
          const fur = (Math.exp(-f1 * f1) + 0.45 * Math.exp(-f2 * f2))
            * gaussian(0, v - 0.618, 1.0, 0.025) * cfg.furrowAmt;
          r = lerp(r, shR * 0.52, fur);
          g = lerp(g, shG * 0.48, fur);
          b = lerp(b, shB * 0.48, fur);
          h -= fur * 0.06;
          ao -= fur * 0.28;
        }
        }

        // 7. Realistic shaded lips (centered u=0.25, v=0.25, width Δu=±0.036)
        const lx = au / (cfg.lipWidth || 0.036);
        if (lx < 1.15 && v > 0.19 && v < 0.31) {
          const bowD = au / 0.007;
          const bowDip = Math.exp(-bowD * bowD) * 0.0045;
          const upLim = 0.250 + Math.max(0, 1 - lx * lx) * 0.019 - bowDip * (1 - lx * 0.5);
          const loLim = 0.250 - Math.max(0, 1 - lx * lx) * 0.023;
          const partY = 0.250 + Math.sin(lx * Math.PI * 0.5) * 0.0022;
          if (v < upLim + 0.005 && v > loLim - 0.006) {
            const upMask = sstep(upLim + 0.004, upLim - 0.004, v) * sstep(partY - 0.001, partY + 0.002, v);
            const loMask = sstep(loLim - 0.004, loLim + 0.004, v) * sstep(partY + 0.001, partY - 0.002, v);
            const edgeFade = sstep(1.06, 0.55, lx);
            const lipTex = 0.90 + 0.16 * Math.sin(u * 460 + nF * 3.0);
            if (upMask > 0.01) {
              const a = upMask * edgeFade * 0.85;
              r = lerp(r, lipR * 0.78 * lipTex, a);
              g = lerp(g, lipG * 0.74 * lipTex, a);
              b = lerp(b, lipB * 0.74 * lipTex, a);
              h += a * 0.035;
              rough = lerp(rough, 0.54, a);
            }
            if (loMask > 0.01) {
              const a = loMask * edgeFade * 0.88;
              const loHi = gaussian(du, v - 0.238, 0.015, 0.008) * edgeFade;
              r = lerp(r, lipR * 1.06 * lipTex + loHi * 0.12, a);
              g = lerp(g, lipG * 1.02 * lipTex + loHi * 0.10, a);
              b = lerp(b, lipB * 1.00 * lipTex + loHi * 0.09, a);
              h += a * 0.055;
              rough = lerp(rough, 0.44 - loHi * 0.14, a);
              wet = lerp(wet, 0.14 + loHi * 0.12, a);
            }
            // Dark lip parting seam & mouth corners
            const pD = (v - partY) / 0.0028;
            const part = Math.exp(-pD * pD) * sstep(1.04, 0.85, lx);
            const corner = gaussian(au - (cfg.lipWidth || 0.036) * 0.96, v - 0.251, 0.005, 0.005);
            const seam = clamp(part * 0.76 + corner * 0.58, 0, 0.9);
            r = lerp(r, 0.09, seam); g = lerp(g, 0.045, seam); b = lerp(b, 0.042, seam);
            h -= seam * 0.07;
            ao -= seam * 0.42;
          }
          // Under-lip chin shadow
          const chinShadow = gaussian(du, v - 0.214, 0.022, 0.011);
          r = lerp(r, shR * 0.72, chinShadow * 0.34);
          g = lerp(g, shG * 0.70, chinShadow * 0.34);
          b = lerp(b, shB * 0.70, chinShadow * 0.34);
          ao -= chinShadow * 0.18;
        }

        // Chin highlight & lower jaw shading
        const chinHi = v < 0.26 ? gaussian(du, v - 0.172, 0.026, 0.020) : 0;
        r += chinHi * 0.045; g += chinHi * 0.036; b += chinHi * 0.026;
        h += chinHi * 0.04;
        } // end front-face spatial guard

        // Character-specific overlays
        if (cfg.overlay) {
          const ov = cfg.overlay(u, v, du, au, nB, nM, nP, nF, nS, r, g, b, h, ao, rough, wet);
          r = ov[0]; g = ov[1]; b = ov[2]; h = ov[3]; ao = ov[4]; rough = ov[5]; wet = ov[6];
        }

        // Gentle forehead/neck/hairline grounding (keeps back/crown completely seamless)
        const hlEdge = hairlineBase + (nS - 0.5) * 0.024 - (1 - frontMask) * 0.055;
        const crownBlend = sstep(hlEdge - 0.055, hlEdge + 0.045, v) * (cfg.hairBlendAmt || 0.82);
        if (crownBlend > 0.01) {
          const hs = 0.78 + nS * 0.38;
          r = lerp(r, hairR * hs, crownBlend);
          g = lerp(g, hairG * hs, crownBlend);
          b = lerp(b, hairB * hs, crownBlend);
          h += crownBlend * 0.04;
          ao -= crownBlend * 0.12;
          rough = lerp(rough, 0.72, crownBlend);
        }

        // Neck under-jaw shadow
        r = lerp(r, shR * 0.58, neckShadow * 0.50);
        g = lerp(g, shG * 0.55, neckShadow * 0.50);
        b = lerp(b, shB * 0.56, neckShadow * 0.50);
        ao -= neckShadow * 0.24;

        setPixel(buf, x, y, r, g, b, clamp(h, 0, 1));
        setORM(buf, x, y, clamp(ao, 0.12, 1), clamp(rough, 0.08, 0.98), clamp(h, 0, 1), clamp(wet, 0, 1));
      }
    }

    // Fine directional brow hair strokes for painterly D2R crispness
    const rng = makeRng(seed + 777);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 38; i++) {
        const t = i / 37;
        const uBase = 0.25 + side * lerp(0.024, 0.089, t);
        const archV = 0.625 + Math.sin(t * Math.PI * 0.92) * (cfg.browArch || 0.026) - t * (cfg.browSlope || 0.008) + (1 - t) * (cfg.browDip || 0);
        const vBase = archV + (rng() - 0.5) * 0.012;
        const len = lerp(0.011, 0.017, Math.sin(t * Math.PI)) * s;
        const slopeAng = lerp(0.28, -0.34, t);
        const ang = (side > 0 ? slopeAng : Math.PI - slopeAng) + (rng() - 0.5) * 0.16;
        const shade = 0.68 + rng() * 0.52;
        stampBlade(
          buf, s - 1, uBase * s, vBase * s, ang, len, 0.85, side * 0.9,
          browR * shade * 0.85, browG * shade * 0.85, browB * shade * 0.85,
          browR * shade * 1.15, browG * shade * 1.15, browB * shade * 1.15,
          0.56, 0.60, 0.84, 0.76, 0.72, 0.88, 0, 0.16
        );
      }
    }
    // Optional post-pass (e.g. warrior battle scar & coarse stubble hairs)
    if (cfg.post) cfg.post(buf, s, rng);
  }

  // --------------------------------------------------------------------------
  // 1. face_warrior — Battle-hardened weathered warrior visage
  // --------------------------------------------------------------------------
  registerTex('face_warrior', {
    size: SIZE,
    normalStrength: 1.5,
    roughness: 0.70,
    metallic: 0.0,
    gen(buf) {
      paintHumanFace(buf, {
        seed: 1101,
        skin: [0.58, 0.42, 0.31],
        shadow: [0.30, 0.19, 0.15],
        flush: [0.64, 0.34, 0.24],
        lips: [0.43, 0.24, 0.21],
        irisOuter: [0.22, 0.27, 0.28],
        irisInner: [0.46, 0.48, 0.38],
        hair: [0.16, 0.12, 0.10],
        brow: [0.15, 0.11, 0.09],
        rough: 0.71,
        browArch: 0.017,
        browSlope: 0.013,
        browDip: -0.008,
        browThick: 0.013,
        browDensity: 0.96,
        furrowAmt: 0.68,
        hollowAmt: 0.46,
        foldAmt: 0.56,
        cheekFlushAmt: 0.28,
        cheekHiAmt: 0.055,
        lipWidth: 0.036,
        hairBlendAmt: 0.72,
        overlay(u, v, du, au, nB, nM, nP, nF, nS, r, g, b, h, ao, rough, wet) {
          // Coarse salt-and-pepper stubble across jaw, chin, sideburns & upper lip
          const jawZone = sstep(0.28, 0.20, v) * sstep(0.01, 0.08, v) * sstep(0.22, 0.13, au);
          const lipMustache = gaussian(du, v - 0.287, 0.036, 0.016);
          const stubbleMask = clamp(jawZone + lipMustache * 0.85, 0, 1);
          if (stubbleMask > 0.02) {
            const spec = nF > 0.48 ? 1 : 0;
            const silver = nP > 0.76 ? 0.58 : 0.0;
            const stAmt = stubbleMask * (0.34 + 0.50 * spec) * (0.65 + 0.35 * nM);
            const sr = lerp(0.11, 0.46, silver);
            const sg = lerp(0.095, 0.44, silver);
            const sb = lerp(0.085, 0.42, silver);
            r = lerp(r, sr, stAmt);
            g = lerp(g, sg, stAmt);
            b = lerp(b, sb, stAmt);
            h += stAmt * 0.03;
            ao -= stAmt * 0.16;
            rough = lerp(rough, 0.90, stAmt);
          }
          // Subtle ash & battlefield soot grime along cheekbones, jaw & forehead
          const grime = Math.max(0, nB - 0.44) * sstep(0.25, 0.70, nM) * 0.36;
          r = lerp(r, 0.18, grime); g = lerp(g, 0.16, grime); b = lerp(b, 0.145, grime);
          rough = lerp(rough, 0.88, grime);

          // Healed diagonal battle scar across right brow down to cheek (u≈0.19 -> 0.165)
          const sdLine = (du + 0.068) - (v - 0.56) * 0.26;
          if (v > 0.43 && v < 0.69 && Math.abs(sdLine) < 0.012) {
            const tEnd = sstep(0.43, 0.47, v) * sstep(0.69, 0.65, v);
            const groove = Math.exp(-Math.pow(sdLine / 0.0024, 2)) * tEnd;
            const ridge = Math.exp(-Math.pow((Math.abs(sdLine) - 0.0048) / 0.0028, 2)) * tEnd;
            r = lerp(r, 0.38, groove * 0.65); g = lerp(g, 0.21, groove * 0.65); b = lerp(b, 0.18, groove * 0.65);
            r += ridge * 0.095; g += ridge * 0.068; b += ridge * 0.056;
            h = h - groove * 0.08 + ridge * 0.05;
            ao -= groove * 0.32;
            rough = lerp(rough, 0.52, groove * 0.6 + ridge * 0.5);
          }
          return [r, g, b, h, ao, rough, wet];
        },
        post(buf, s, rng) {
          // Subtle extra coarse salt-and-pepper beard-stubble flecks along chin/jaw
          for (let i = 0; i < 320; i++) {
            const u = 0.25 + (rng() - 0.5) * 0.26;
            const v = 0.08 + rng() * 0.17;
            if (v > 0.215 && Math.abs(u - 0.25) < 0.042) continue; // skip mouth
            const isGrey = rng() > 0.72;
            const shade = isGrey ? 0.44 + rng() * 0.2 : 0.09 + rng() * 0.11;
            const len = (2.2 + rng() * 3.0);
            stampBlade(buf, s - 1, u * s, v * s, -Math.PI * 0.5 + (rng() - 0.5) * 0.5, len, 0.55, 0,
              shade, shade * 0.92, shade * 0.86, shade * 1.05, shade * 0.97, shade * 0.91,
              0.52, 0.57, 0.88, 0.84, 0.74, 0.88, 0, 0.08);
          }
        }
      });
    }
  });

  // --------------------------------------------------------------------------
  // 2. face_mage — D2R Sorceress regal olive-bronze visage
  // --------------------------------------------------------------------------
  registerTex('face_mage', {
    size: SIZE,
    normalStrength: 1.35,
    roughness: 0.65,
    metallic: 0.0,
    gen(buf) {
      paintHumanFace(buf, {
        seed: 2203,
        skin: [0.64, 0.47, 0.34],
        shadow: [0.34, 0.21, 0.16],
        flush: [0.70, 0.38, 0.28],
        lips: [0.56, 0.27, 0.26],
        irisOuter: [0.22, 0.12, 0.06],
        irisInner: [0.68, 0.44, 0.16],
        hair: [0.09, 0.068, 0.060],
        brow: [0.10, 0.072, 0.060],
        rough: 0.64,
        kohl: true,
        eyeTilt: 0.08,
        browArch: 0.032,
        browSlope: 0.006,
        browDip: 0.002,
        browThick: 0.0095,
        browDensity: 0.94,
        furrowAmt: 0.0,
        hollowAmt: 0.34,
        foldAmt: 0.20,
        cheekFlushAmt: 0.36,
        cheekHiAmt: 0.088,
        lipWidth: 0.034,
        hairBlendAmt: 0.92,
        overlay(u, v, du, au, nB, nM, nP, nF, nS, r, g, b, h, ao, rough, wet) {
          // Faint warm bronze temple shimmer & cheekbone luminosity
          const bronzeGlow = gaussian(au - 0.115, v - 0.60, 0.045, 0.055) * 0.16;
          r += bronzeGlow * 0.65; g += bronzeGlow * 0.42; b += bronzeGlow * 0.16;
          rough -= bronzeGlow * 0.25;
          // Silky faint smoky eyeshadow above upper lid
          const lidSmoke = gaussian(au - 0.058, v - 0.568, 0.026, 0.015) * 0.42;
          r = lerp(r, 0.16, lidSmoke); g = lerp(g, 0.10, lidSmoke); b = lerp(b, 0.11, lidSmoke);
          rough = lerp(rough, 0.58, lidSmoke);
          // Delicate golden forehead bindi/arc accent hint? Keep subtle regal shadow
          const noseBridgeGlow = gaussian(du, v - 0.48, 0.009, 0.075) * 0.05;
          r += noseBridgeGlow; g += noseBridgeGlow * 0.85; b += noseBridgeGlow * 0.65;
          return [r, g, b, h, ao, rough, wet];
        }
      });
    }
  });

  // --------------------------------------------------------------------------
  // 3. face_archer — D2R Amazon/Ranger sun-and-wind-tanned visage
  // --------------------------------------------------------------------------
  registerTex('face_archer', {
    size: SIZE,
    normalStrength: 1.4,
    roughness: 0.69,
    metallic: 0.0,
    gen(buf) {
      paintHumanFace(buf, {
        seed: 3307,
        skin: [0.68, 0.51, 0.40],
        shadow: [0.36, 0.23, 0.19],
        flush: [0.74, 0.39, 0.31],
        lips: [0.54, 0.30, 0.27],
        irisOuter: [0.16, 0.26, 0.18],
        irisInner: [0.44, 0.54, 0.32],
        hair: [0.24, 0.16, 0.11],
        brow: [0.20, 0.13, 0.09],
        rough: 0.69,
        eyeTilt: 0.05,
        browArch: 0.024,
        browSlope: 0.010,
        browDip: -0.004,
        browThick: 0.0105,
        browDensity: 0.90,
        furrowAmt: 0.32,
        hollowAmt: 0.36,
        foldAmt: 0.28,
        cheekFlushAmt: 0.44,
        cheekHiAmt: 0.068,
        lipWidth: 0.035,
        hairBlendAmt: 0.84,
        overlay(u, v, du, au, nB, nM, nP, nF, nS, r, g, b, h, ao, rough, wet) {
          // Sun-and-windburn across bridge of nose & upper cheeks
          const windZone = gaussian(du, v - 0.44, 0.095, 0.042);
          r = lerp(r, 0.72, windZone * 0.18);
          g = lerp(g, 0.37, windZone * 0.16);
          b = lerp(b, 0.29, windZone * 0.14);
          // Subtle natural freckles scattered across nose & cheeks
          const freckleZone = gaussian(du, v - 0.435, 0.072, 0.032) * (1 - gaussian(du, v - 0.435, 0.012, 0.008) * 0.4);
          if (freckleZone > 0.15 && nF > 0.74 && nP > 0.46) {
            const fAmt = freckleZone * sstep(0.74, 0.92, nF) * 0.42;
            r = lerp(r, 0.38, fAmt); g = lerp(g, 0.23, fAmt); b = lerp(b, 0.17, fAmt);
          }
          // Faint charcoal woodland smudge beneath eyes (hunter glare-reduction)
          const smudge = gaussian(au - 0.058, v - 0.506, 0.024, 0.009) * (0.45 + 0.55 * nM);
          r = lerp(r, 0.14, smudge * 0.44);
          g = lerp(g, 0.13, smudge * 0.44);
          b = lerp(b, 0.12, smudge * 0.44);
          rough = lerp(rough, 0.86, smudge * 0.5);
          return [r, g, b, h, ao, rough, wet];
        }
      });
    }
  });

  // --------------------------------------------------------------------------
  // 4. npc_garrick_apron — Heavy soot-stained riveted forge leather apron
  // --------------------------------------------------------------------------
  registerTex('npc_garrick_apron', {
    size: SIZE,
    normalStrength: 2.3,
    roughness: 0.66,
    metallic: 0.06,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fMacro = buildFBMField(s, 4, 4, 3, 4101);
      const fGrain = buildFBMField(s, 24, 24, 3, 4133);
      const fSoot = buildFBMField(s, 6, 6, 3, 4177);
      const vCrack = buildVoronoiField(s, 18, 4211, 0.84);
      const fFine = buildNoise1Field(s, 96, 4253);

      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nM = fMacro[idx], nG = fGrain[idx], nS = fSoot[idx], nF = fFine[idx];
          const crackEdge = vCrack.edge[idx];
          const crack = 1 - sstep(0.015, 0.095, crackEdge);

          // Rich cracked charcoal-chestnut heavy leather base
          let r = lerp(0.16, 0.29, nM) + (nG - 0.5) * 0.05;
          let g = lerp(0.10, 0.17, nM) + (nG - 0.5) * 0.035;
          let b = lerp(0.07, 0.11, nM) + (nG - 0.5) * 0.025;
          let h = 0.54 + (nM - 0.5) * 0.10 + (nG - 0.5) * 0.08 + (nF - 0.5) * 0.03;
          let ao = 0.88 + (nM - 0.5) * 0.12;
          let rough = 0.62 + (nG - 0.5) * 0.14 + (nM - 0.5) * 0.10;
          let wet = 0.03;

          // Crease crackle darkened lines
          r = lerp(r, 0.07, crack * 0.55);
          g = lerp(g, 0.045, crack * 0.55);
          b = lerp(b, 0.035, crack * 0.55);
          h -= crack * 0.09;
          ao -= crack * 0.28;
          rough += crack * 0.14;

          // Dark forge soot & scorch patches (heavier near waist/lower apron)
          const scorchBias = sstep(0.20, 0.88, v) * 0.55 + 0.18;
          const scorch = clamp((nS - 0.34) * 1.9 * scorchBias, 0, 0.88);
          r = lerp(r, 0.065, scorch * 0.78);
          g = lerp(g, 0.058, scorch * 0.78);
          b = lerp(b, 0.055, scorch * 0.76);
          rough = lerp(rough, 0.90, scorch * 0.75);
          ao -= scorch * 0.12;

          // Vertical strap bands & horizontal apron seam belt
          const vStrap = Math.min(Math.abs(u - 0.18), Math.abs(u - 0.82)) < 0.042;
          const hBelt = v > 0.43 && v < 0.51;
          const hemBand = v > 0.90 || v < 0.045;
          if (vStrap || hBelt || hemBand) {
            const borderEdge = vStrap
              ? Math.min(Math.abs(Math.abs(u - 0.18) - 0.042), Math.abs(Math.abs(u - 0.82) - 0.042))
              : hBelt ? Math.min(v - 0.43, 0.51 - v) : Math.min(0.045 - v, v - 0.90);
            const bev = sstep(0.0, 0.009, Math.abs(borderEdge));
            r = lerp(0.07, 0.24 + (nG - 0.5) * 0.06, bev);
            g = lerp(0.045, 0.145 + (nG - 0.5) * 0.04, bev);
            b = lerp(0.032, 0.095 + (nG - 0.5) * 0.025, bev);
            h = lerp(0.32, 0.76 + (nG - 0.5) * 0.05, bev);
            ao = lerp(0.38, 0.92, bev);
            rough = lerp(0.78, 0.54, bev);

            // Double-stitched dashed linen thread inside strap borders
            const stitchLine = Math.abs(Math.abs(borderEdge) - 0.008) < 0.0022;
            const dashPos = vStrap ? v * 88 : u * 88;
            if (stitchLine && (dashPos - Math.floor(dashPos)) < 0.56) {
              r = 0.56; g = 0.46; b = 0.34;
              h = 0.86; rough = 0.82;
            }
          }

          // Subtle worn warm oil polish across center chest/front panel
          const rub = gaussian(u - 0.5, v - 0.62, 0.22, 0.18) * (1 - scorch * 0.6);
          r += rub * 0.05; g += rub * 0.03; b += rub * 0.015;
          rough -= rub * 0.14;

          setPixel(buf, x, y, r, g, b, clamp(h, 0, 1));
          setORM(buf, x, y, clamp(ao, 0.15, 1), clamp(rough, 0.22, 0.96), clamp(h, 0, 1), wet);
        }
      }

      // Forged iron rivets along straps & belt intersections
      const rivetCoords = [
        [0.18, 0.08], [0.18, 0.26], [0.18, 0.47], [0.18, 0.70], [0.18, 0.94],
        [0.82, 0.08], [0.82, 0.26], [0.82, 0.47], [0.82, 0.70], [0.82, 0.94],
        [0.34, 0.47], [0.50, 0.47], [0.66, 0.47],
        [0.08, 0.47], [0.92, 0.47], [0.50, 0.94]
      ];
      for (const rc of rivetCoords) {
        stampRivet(buf, Math.round(rc[0] * s), Math.round(rc[1] * s), 7.2, 0.22, 0.21, 0.20, 0.58, 0.55, 0.52, 0.36, 0.92);
      }

      // Warm forge-ember ash dust flecks near lower apron (v > 0.55)
      const rng = makeRng(4299);
      for (let i = 0; i < 140; i++) {
        const fx = Math.floor(rng() * s);
        const fy = Math.floor((0.55 + Math.pow(rng(), 0.75) * 0.43) * s);
        const isHot = rng() > 0.72;
        const rad = isHot ? 1.4 : 1.0 + rng() * 1.4;
        const r = isHot ? 0.96 : 0.44 + rng() * 0.22;
        const g = isHot ? 0.44 + rng() * 0.24 : 0.38 + rng() * 0.16;
        const b = isHot ? 0.14 : 0.33 + rng() * 0.12;
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            const d = Math.sqrt(ox * ox + oy * oy);
            if (d > rad) continue;
            const a = (1 - d / rad) * (isHot ? 0.92 : 0.55);
            blendPixel(buf, (fx + ox) & (s - 1), (fy + oy) & (s - 1), r, g, b, 0.62, isHot ? 1.0 : 0.72, 0.90, 0, a);
          }
        }
      }
    }
  });

  // --------------------------------------------------------------------------
  // 5. npc_garrick_beard — Coarse salt-and-pepper weathered beard & ash dust
  // --------------------------------------------------------------------------
  registerTex('npc_garrick_beard', {
    size: SIZE,
    normalStrength: 2.4,
    roughness: 0.88,
    metallic: 0.0,
    gen(buf) {
      const s = buf.size;
      const fBase = buildFBMField(s, 12, 6, 3, 5101);
      const fFine = buildFBMField(s, 32, 10, 2, 5147);

      // Deep shadowed under-hair root bed
      for (let y = 0; y < s; y++) {
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const idx = row + x;
          const n = fBase[idx] * 0.6 + fFine[idx] * 0.4;
          const r = lerp(0.06, 0.15, n);
          const g = lerp(0.05, 0.12, n);
          const b = lerp(0.045, 0.105, n);
          const h = 0.16 + n * 0.18;
          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, 0.24 + n * 0.18, 0.94, h, 0);
        }
      }

      // Layered coarse tangled downward beard strands (dark charcoal, espresso, silver streaks, ash dust)
      const rng = makeRng(5199);
      const mask = s - 1;
      for (let pass = 0; pass < 3; pass++) {
        const count = pass === 0 ? 1100 : pass === 1 ? 1300 : 850;
        for (let i = 0; i < count; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const len = (pass === 0 ? 36 : pass === 1 ? 30 : 22) + rng() * 26;
          const halfW = (pass === 0 ? 2.1 : pass === 1 ? 1.5 : 1.05) + rng() * 0.8;
          const ang = Math.PI * 0.5 + (rng() - 0.5) * 0.52;
          const curve = (rng() - 0.5) * 14.0;
          const roll = rng();
          let r0, g0, b0, r1, g1, b1;
          if (roll > 0.72) {
            // Iron-grey / weathered silver salt-and-pepper streak
            const t = 0.36 + rng() * 0.26;
            r0 = t * 0.82; g0 = t * 0.80; b0 = t * 0.78;
            r1 = t * 1.12; g1 = t * 1.08; b1 = t * 1.02;
          } else if (roll > 0.34) {
            // Coarse dark charcoal-brown
            const t = 0.13 + rng() * 0.10;
            r0 = t * 0.95; g0 = t * 0.78; b0 = t * 0.65;
            r1 = t * 1.42; g1 = t * 1.14; b1 = t * 0.94;
          } else {
            // Deep soot-black base locks
            const t = 0.06 + rng() * 0.06;
            r0 = t; g0 = t * 0.92; b0 = t * 0.88;
            r1 = t * 1.65; g1 = t * 1.45; b1 = t * 1.32;
          }
          // Subtle warm forge-ash dusting on outer pass
          if (pass === 2 && rng() > 0.78) {
            r1 = lerp(r1, 0.52, 0.35);
            g1 = lerp(g1, 0.45, 0.35);
            b1 = lerp(b1, 0.39, 0.35);
          }
          const hBase = 0.26 + pass * 0.18 + rng() * 0.10;
          stampBlade(buf, mask, cx, cy, ang, len, halfW, curve,
            r0, g0, b0, r1, g1, b1,
            hBase, Math.min(0.98, hBase + 0.24),
            0.93, 0.80,
            0.38 + pass * 0.12, 0.88 + pass * 0.04,
            0, 0.26
          );
        }
      }
    }
  });

  // --------------------------------------------------------------------------
  // 6. npc_lyra_garb — Deep plum & muted forest-teal linen + leather belt
  // --------------------------------------------------------------------------
  registerTex('npc_lyra_garb', {
    size: SIZE,
    normalStrength: 1.85,
    roughness: 0.84,
    metallic: 0.02,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fMacro = buildFBMField(s, 4, 4, 3, 6101);
      const fSlub = buildFBMField(s, 18, 42, 2, 6143);
      const fFine = buildNoise1Field(s, 128, 6197);

      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nM = fMacro[idx], nS = fSlub[idx], nF = fFine[idx];

          // Slubbed medieval linen warp/weft basket weave
          const wx = Math.sin(u * s * 1.15);
          const wy = Math.sin(v * s * 1.15);
          const weave = (wx * wy) * 0.5 + 0.5;
          const slub = (nS - 0.5) * 0.12;

          // Deep plum upper bodice (v < 0.44), muted forest-teal lower skirt (v > 0.56)
          const tealMix = sstep(0.46, 0.54, v);
          let r = lerp(0.28, 0.14, tealMix) + (nM - 0.5) * 0.06 + slub * 0.18;
          let g = lerp(0.14, 0.25, tealMix) + (nM - 0.5) * 0.05 + slub * 0.16;
          let b = lerp(0.22, 0.23, tealMix) + (nM - 0.5) * 0.05 + slub * 0.16;
          let h = 0.44 + weave * 0.16 + slub * 0.20 + (nM - 0.5) * 0.08;
          let ao = 0.80 + weave * 0.14 + (nM - 0.5) * 0.08;
          let rough = 0.86 + (0.5 - weave) * 0.08 + (nF - 0.5) * 0.06;

          // Subtle vertical fold shadows
          const fold = Math.sin(u * Math.PI * 10 + nM * 2.4) * 0.5 + 0.5;
          r *= 0.84 + fold * 0.24;
          g *= 0.84 + fold * 0.24;
          b *= 0.84 + fold * 0.24;
          ao *= 0.84 + fold * 0.18;

          // Embroidered botanical leaf/herb border trim (near v=0.39 and v=0.86)
          for (const tv of [0.39, 0.86]) {
            const dt = Math.abs(v - tv);
            if (dt < 0.036) {
              const bandEdge = sstep(0.036, 0.028, dt);
              // Subtle dark trim ground + alternating herb leaves along vine wave
              const vine = Math.sin(u * Math.PI * 24) * 0.011;
              const leafWave = Math.abs(v - (tv + vine));
              const leaf = sstep(0.005, 0.001, leafWave);
              const pod = Math.sin(u * Math.PI * 48) > 0.45 && Math.abs(v - tv - Math.sign(vine) * 0.014) < 0.009;
              r = lerp(r, 0.16, bandEdge * 0.45);
              g = lerp(g, 0.12, bandEdge * 0.45);
              b = lerp(b, 0.10, bandEdge * 0.45);
              if (leaf > 0.05 || pod) {
                const em = pod ? 0.85 : leaf;
                r = lerp(r, 0.54, em * 0.78);
                g = lerp(g, 0.58, em * 0.78);
                b = lerp(b, 0.34, em * 0.78);
                h += em * 0.10;
                rough = lerp(rough, 0.68, em);
              }
            }
          }

          // Stitched dark-brown leather waist belt band (v = 0.44..0.56)
          if (v > 0.435 && v < 0.565) {
            const edgeDist = Math.min(v - 0.435, 0.565 - v);
            const bev = sstep(0.0, 0.012, edgeDist);
            r = lerp(0.08, 0.27 + (nS - 0.5) * 0.06, bev);
            g = lerp(0.05, 0.155 + (nS - 0.5) * 0.04, bev);
            b = lerp(0.03, 0.092 + (nS - 0.5) * 0.025, bev);
            h = lerp(0.32, 0.78 + (nF - 0.5) * 0.06, bev);
            ao = lerp(0.36, 0.94, bev);
            rough = lerp(0.80, 0.52, bev);

            // Stitched upper & lower seam threads
            const onStitch = Math.abs(edgeDist - 0.014) < 0.0028 && ((u * 96) % 1) < 0.58;
            if (onStitch) { r = 0.62; g = 0.52; b = 0.36; h = 0.88; rough = 0.80; }

            // Central aged brass buckle frame
            if (Math.abs(u - 0.50) < 0.058 && v > 0.446 && v < 0.554) {
              const bx = Math.abs(u - 0.50), by = Math.abs(v - 0.50);
              const frame = bx > 0.042 || by > 0.038 || (Math.abs(v - 0.50) < 0.006 && u > 0.49);
              if (frame) {
                const br = 0.58 + (nF - 0.5) * 0.12;
                r = br * 1.02; g = br * 0.78; b = br * 0.34;
                h = 0.92; rough = 0.34; ao = 0.95;
              }
            }
          }

          // Stitched leather herb-pouch patches on skirt hips (u≈0.22 & 0.78, v=0.61..0.77)
          const pDistU = Math.min(Math.abs(u - 0.22), Math.abs(u - 0.78));
          if (pDistU < 0.068 && v > 0.60 && v < 0.77) {
            const pEdge = Math.min(0.068 - pDistU, v - 0.60, 0.77 - v);
            const bev = sstep(0.0, 0.010, pEdge);
            const flap = v < 0.655;
            r = lerp(0.07, (flap ? 0.30 : 0.25) + (nS - 0.5) * 0.05, bev);
            g = lerp(0.04, (flap ? 0.18 : 0.15) + (nS - 0.5) * 0.035, bev);
            b = lerp(0.025, (flap ? 0.11 : 0.09) + (nS - 0.5) * 0.025, bev);
            h = lerp(0.38, (flap ? 0.84 : 0.74) + (nF - 0.5) * 0.04, bev);
            ao = lerp(0.38, 0.92, bev);
            rough = lerp(0.84, 0.58, bev);
            // Dried sage herb dust near pouch seam
            const sage = clamp((nM - 0.36) * sstep(0.67, 0.62, v) * 0.95, 0, 0.55);
            r = lerp(r, 0.44, sage); g = lerp(g, 0.50, sage); b = lerp(b, 0.36, sage);
            rough = lerp(rough, 0.94, sage);
          }

          setPixel(buf, x, y, r, g, b, clamp(h, 0, 1));
          setORM(buf, x, y, clamp(ao, 0.18, 1), clamp(rough, 0.22, 0.96), clamp(h, 0, 1), 0);
        }
      }

      // Aged brass studs along waist belt
      for (const su of [0.08, 0.18, 0.28, 0.38, 0.62, 0.72, 0.82, 0.92]) {
        stampRivet(buf, Math.round(su * s), Math.round(0.50 * s), 5.6, 0.42, 0.30, 0.13, 0.86, 0.68, 0.32, 0.34, 0.95);
      }
    }
  });

  // --------------------------------------------------------------------------
  // 7. npc_aldric_robe — Aged parchment-ivory & deep burgundy damask robe
  // --------------------------------------------------------------------------
  registerTex('npc_aldric_robe', {
    size: SIZE,
    normalStrength: 1.65,
    roughness: 0.78,
    metallic: 0.08,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fMacro = buildFBMField(s, 4, 4, 3, 7103);
      const fPatina = buildFBMField(s, 10, 10, 3, 7151);
      const fFine = buildNoise1Field(s, 128, 7211);

      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nM = fMacro[idx], nP = fPatina[idx], nF = fFine[idx];

          // Subtle diagonal twill weave
          const twill = Math.sin((u * s + v * s) * 0.92) * 0.5 + 0.5;

          // Center parchment-ivory tabard panel (u=0.34..0.66) flanked by deep burgundy damask
          const burgMask = sstep(0.32, 0.36, u) * sstep(0.68, 0.64, u);
          // Repeating Gothic vine/fleuron jacquard motif
          const gu = (u * 8) % 1 - 0.5;
          const gv = (v * 8) % 1 - 0.5;
          const dia = Math.abs(gu) + Math.abs(gv);
          const scroll = Math.sin(u * Math.PI * 16) * Math.sin(v * Math.PI * 16);
          const jacq = clamp(
            sstep(0.46, 0.36, Math.abs(dia - 0.32)) * 0.65 +
            sstep(0.35, 0.68, scroll) * 0.48 +
            sstep(0.11, 0.05, Math.sqrt(gu * gu + gv * gv)) * 0.72,
            0, 1
          );

          // Aged parchment-ivory body
          let pr = lerp(0.56, 0.69, nM) + (nF - 0.5) * 0.04;
          let pg = lerp(0.49, 0.61, nM) + (nF - 0.5) * 0.035;
          let pb = lerp(0.38, 0.48, nM) + (nF - 0.5) * 0.03;
          // Woven darker damask shift
          pr = lerp(pr, pr * 0.85, jacq * 0.42);
          pg = lerp(pg, pg * 0.82, jacq * 0.42);
          pb = lerp(pb, pb * 0.80, jacq * 0.42);

          // Deep burgundy side panels with subtle antique-gold/wine jacquard gleam
          let br = lerp(0.28, 0.38, nM) + jacq * 0.095;
          let bg = lerp(0.08, 0.12, nM) + jacq * 0.042;
          let bb = lerp(0.10, 0.14, nM) + jacq * 0.036;

          let r = lerp(pr, br, burgMask);
          let g = lerp(pg, bg, burgMask);
          let b = lerp(pb, bb, burgMask);

          let h = 0.44 + twill * 0.08 + jacq * 0.14 + (nM - 0.5) * 0.08;
          let ao = 0.82 + twill * 0.08 + (nM - 0.5) * 0.08;
          let rough = 0.82 - jacq * 0.12 + (nF - 0.5) * 0.06;

          // Tarnished antique-gold vertical border bands & lower hem band
          const vTrim = Math.min(Math.abs(u - 0.34), Math.abs(u - 0.66)) < 0.024;
          const hTrim = v > 0.86 && v < 0.94;
          if (vTrim || hTrim) {
            const ptn = 0.5 + 0.5 * Math.sin((vTrim ? v : u) * Math.PI * 56) * Math.cos((vTrim ? u : v) * Math.PI * 96);
            const gBase = 0.42 + ptn * 0.24 + (nF - 0.5) * 0.08;
            r = gBase * 1.12;
            g = gBase * 0.88;
            b = gBase * 0.40;
            h = 0.72 + ptn * 0.14;
            rough = 0.40 + (1 - ptn) * 0.18;
            ao = 0.88;
          }

          // Soft parchment age & ink patina along folds & lower hem
          const fold = Math.sin(u * Math.PI * 8 + nM * 1.8) * 0.5 + 0.5;
          const hemDust = sstep(0.68, 0.99, v) * 0.38;
          const patina = clamp((nP - 0.42) * 0.42 + hemDust, 0, 0.52);
          r = lerp(r, 0.20, patina * 0.55) * (0.86 + fold * 0.20);
          g = lerp(g, 0.16, patina * 0.55) * (0.86 + fold * 0.20);
          b = lerp(b, 0.13, patina * 0.55) * (0.86 + fold * 0.20);
          ao *= 0.86 + fold * 0.16;

          setPixel(buf, x, y, r, g, b, clamp(h, 0, 1));
          setORM(buf, x, y, clamp(ao, 0.2, 1), clamp(rough, 0.28, 0.96), clamp(h, 0, 1), 0);
        }
      }
    }
  });

  // --------------------------------------------------------------------------
  // 8. hair_dark_braid — Deep raven/espresso interlocking diagonal braids
  // --------------------------------------------------------------------------
  registerTex('hair_dark_braid', {
    size: SIZE,
    normalStrength: 2.35,
    roughness: 0.52,
    metallic: 0.04,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fMacro = buildFBMField(s, 6, 6, 2, 8101);
      const fFine = buildNoise1Field(s, 128, 8147);

      const cols = 4; // 4 seamless braid columns across u
      const rows = 8; // 8 interlocking plaits down v
      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nM = fMacro[idx], nF = fFine[idx];

          const cu = u * cols;
          const lx = (cu - Math.floor(cu)) - 0.5; // -0.5..0.5 inside braid column
          const side = lx >= 0 ? 1 : -1;
          const cv = v * rows + (side > 0 ? 0.5 : 0.0);
          const ly = (cv - Math.floor(cv)) - 0.5; // -0.5..0.5 inside single plait

          // Diagonal woven plait profile curving toward center seam
          const diag = ly + Math.abs(lx) * 0.56 - 0.08;
          const lobeX = (Math.abs(lx) - 0.21) / 0.31;
          const lobeY = diag / 0.52;
          const lobeW = Math.max(0, 1 - lobeX * lobeX);
          const lobeH = Math.max(0, 1 - lobeY * lobeY);
          const plait = Math.sqrt(lobeW * lobeH);

          // Center tuck groove & outer braid column trough
          const tuck = 1 - (1 - sstep(0.0, 0.09, Math.abs(lx))) * 0.65;
          const height = clamp(plait * tuck * 0.94 + 0.06, 0, 1);

          // Fine directional hair strand striations running diagonally along each plait
          const strandCoord = (ly - side * lx * 0.85) * 44.0 + nM * 2.2;
          const strand = 0.5 + 0.5 * Math.sin(strandCoord * Math.PI * 2);
          const fineStrand = 0.5 + 0.5 * Math.sin(strandCoord * Math.PI * 4.5 + nF * 1.4);

          // Deep raven/espresso base with warm dark-chestnut anisotropic sheen on braid crests
          const hCurve = height * Math.sqrt(height);
          const crestSheen = hCurve * (0.48 + 0.52 * strand);
          const r = lerp(0.036, 0.24, crestSheen) + fineStrand * height * 0.06;
          const g = lerp(0.026, 0.16, crestSheen) + fineStrand * height * 0.04;
          const b = lerp(0.024, 0.125, crestSheen) + fineStrand * height * 0.03;

          const h = clamp(height * 0.82 + (strand * 0.11 + fineStrand * 0.07) * plait, 0, 1);
          const ao = clamp(0.18 + Math.pow(height, 0.72) * 0.82, 0.15, 1.0);
          const rough = clamp(0.66 - crestSheen * 0.30 + (1 - strand) * 0.09, 0.28, 0.84);

          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, ao, rough, h, 0.04 * crestSheen);
        }
      }
    }
  });

  // --------------------------------------------------------------------------
  // 9. hair_ranger_brown — Organic clumped flowing chestnut/bark-brown hair
  // --------------------------------------------------------------------------
  registerTex('hair_ranger_brown', {
    size: SIZE,
    normalStrength: 2.0,
    roughness: 0.64,
    metallic: 0.02,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fWarp = buildFBMField(s, 6, 3, 3, 8609);
      const fLock = buildFBMField(s, 18, 4, 2, 8647);
      const fFine = buildNoise1Field(s, 128, 8693);

      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nW = fWarp[idx], nL = fLock[idx], nF = fFine[idx];

          // Warped vertical flowing hair clumps
          const flowU = u + (nW - 0.5) * 0.06 + Math.sin(v * Math.PI * 2) * 0.012;
          const clump = 0.5 + 0.5 * Math.sin(flowU * Math.PI * 20 + nL * 2.5);
          const strand = 0.5 + 0.5 * Math.sin(flowU * Math.PI * 140 + nW * 8.0 + nF * 1.6);
          const micro = 0.5 + 0.5 * Math.sin(flowU * Math.PI * 280 + nL * 4.0);

          const height = clamp(0.18 + Math.pow(clump, 0.72) * 0.56 + strand * 0.18 + micro * 0.08, 0, 1);
          // Warm umber base with muted ash-brown highlight streaks
          const ashStreak = sstep(0.58, 0.90, nL) * clump;
          const specBand = Math.exp(-Math.pow((v - 0.34 - (nW - 0.5) * 0.08) / 0.14, 2)) * clump;
          let r = lerp(0.11, 0.30, height * 0.85) + ashStreak * 0.10 + specBand * 0.09;
          let g = lerp(0.075, 0.21, height * 0.85) + ashStreak * 0.09 + specBand * 0.065;
          let b = lerp(0.052, 0.145, height * 0.85) + ashStreak * 0.075 + specBand * 0.042;

          const ao = clamp(0.24 + Math.pow(clump, 0.8) * 0.70 + strand * 0.08, 0.18, 1.0);
          const rough = clamp(0.76 - height * 0.20 - specBand * 0.14, 0.38, 0.88);
          setPixel(buf, x, y, r, g, b, height);
          setORM(buf, x, y, ao, rough, height, 0.02);
        }
      }

      // Loose flowing chestnut hair strands for painterly breakup
      const rng = makeRng(8731);
      for (let i = 0; i < 420; i++) {
        const cx = rng() * s;
        const cy = rng() * s;
        const len = 34 + rng() * 44;
        const ang = Math.PI * 0.5 + (rng() - 0.5) * 0.18;
        const curve = (rng() - 0.5) * 10.0;
        const light = rng() > 0.64;
        const r0 = light ? 0.28 : 0.14, g0 = light ? 0.20 : 0.095, b0 = light ? 0.14 : 0.065;
        stampBlade(buf, s - 1, cx, cy, ang, len, 0.9 + rng() * 0.5, curve,
          r0, g0, b0, r0 * 1.32, g0 * 1.28, b0 * 1.22,
          0.54, 0.78, 0.68, 0.52, 0.64, 0.94, 0.02, 0.12);
      }
    }
  });

  // --------------------------------------------------------------------------
  // 10. armor_blackened_plate — D2R campfire Warrior hammered blackened steel
  // --------------------------------------------------------------------------
  registerTex('armor_blackened_plate', {
    size: SIZE,
    normalStrength: 2.2,
    roughness: 0.34,
    metallic: 0.90,
    gen(buf) {
      const s = buf.size, inv = 1 / s;
      const fMacro = buildFBMField(s, 4, 4, 3, 9103);
      const fOil = buildFBMField(s, 8, 8, 3, 9151);
      const fFine = buildNoise1Field(s, 96, 9199);
      const vPeen = buildVoronoiField(s, 22, 9241, 0.86);

      const lames = 4; // 4 overlapping beveled forged armor plates vertically
      for (let y = 0; y < s; y++) {
        const v = (y + 0.5) * inv;
        const row = y * s;
        for (let x = 0; x < s; x++) {
          const u = (x + 0.5) * inv;
          const idx = row + x;
          const nM = fMacro[idx], nO = fOil[idx], nF = fFine[idx];
          const peen = clamp(vPeen.d1[idx], 0, 1);
          const peenDimple = Math.pow(peen, 1.55);

          // Overlapping plate seam geometry with bevels & subtle vertical panel joints
          const lv = v * lames;
          const lIdx = Math.floor(lv);
          const lFrac = lv - lIdx;
          const panelShift = (lIdx & 1) * 0.5;
          const lu = ((u + panelShift) * 2) % 1;
          const distEdgeV = Math.min(lFrac, 1 - lFrac);
          const distEdgeU = Math.min(lu, 1 - lu);

          const bevelV = sstep(0.0, 0.085, distEdgeV);
          const bevelU = sstep(0.0, 0.045, distEdgeU);
          const bevel = Math.min(bevelV, bevelU);
          const seamCrease = 1 - sstep(0.0, 0.025, Math.min(distEdgeV, distEdgeU * 1.6));
          const plateOverlap = lFrac; // slight top-to-bottom forged slope

          // Heat-blued blackened gunmetal charcoal steel
          const blueTint = nM * 0.025;
          let r = lerp(0.14, 0.25, nM) + (peenDimple - 0.5) * 0.045;
          let g = lerp(0.145, 0.26, nM) + (peenDimple - 0.5) * 0.045;
          let b = lerp(0.16, 0.29, nM) + blueTint + (peenDimple - 0.5) * 0.050;

          // Subtle warm-bronze burnished edge glint along plate bevel lips
          const edgeLip = sstep(0.025, 0.068, distEdgeV) * sstep(0.125, 0.072, distEdgeV);
          r += edgeLip * 0.095;
          g += edgeLip * 0.082;
          b += edgeLip * 0.068;

          let h = 0.42 + bevel * 0.28 + plateOverlap * 0.08 + peenDimple * 0.085 - seamCrease * 0.34;
          let ao = clamp(0.24 + bevel * 0.72 - seamCrease * 0.20, 0.14, 1.0);
          let rough = clamp(0.30 + (1 - peenDimple) * 0.10 + (nO - 0.5) * 0.10, 0.16, 0.85);

          // Oiled grime & forge-soot pooled inside recessed weld seams & crevices
          const grime = clamp(seamCrease * 0.88 + sstep(0.56, 0.85, nO) * (1 - bevel * 0.55) * 0.65, 0, 0.90);
          r = lerp(r, 0.055, grime * 0.80);
          g = lerp(g, 0.052, grime * 0.80);
          b = lerp(b, 0.050, grime * 0.78);
          rough = lerp(rough, 0.74, grime * 0.75);

          // Fine brushed forged steel grain
          const brush = (nF - 0.5) * 0.03;
          r += brush; g += brush; b += brush;

          setPixel(buf, x, y, r, g, b, clamp(h, 0, 1));
          setORM(buf, x, y, ao, rough, clamp(h, 0, 1), 0.04 * (1 - grime));
        }
      }

      // Recessed rows of forged dome rivets along plate seams
      for (let row = 0; row < lames; row++) {
        const yTop = Math.round(((row + 0.13) / lames) * s);
        const yBot = Math.round(((row + 0.87) / lames) * s);
        for (let k = 0; k < 8; k++) {
          const rx = Math.round(((k + 0.5) / 8) * s);
          stampRivet(buf, rx, yTop, 6.2, 0.18, 0.19, 0.21, 0.56, 0.55, 0.54, 0.30, 0.95);
          if ((k & 1) === 0) {
            stampRivet(buf, rx, yBot, 5.4, 0.16, 0.17, 0.19, 0.50, 0.49, 0.48, 0.34, 0.90);
          }
        }
      }

      // Crisp bright-steel diagonal battle scrapes & sword nicks
      const rng = makeRng(9319);
      for (let i = 0; i < 48; i++) {
        const x0 = rng() * s;
        const y0 = rng() * s;
        const ang = -0.65 + (rng() - 0.5) * 1.1;
        const len = 18 + rng() * 58;
        const x1 = x0 + Math.cos(ang) * len;
        const y1 = y0 + Math.sin(ang) * len;
        const w = 0.65 + rng() * 0.95;
        // Dark gouged trough
        drawLineSegment(buf, x0, y0, x1, y1, w, w * 0.45, 0.05, 0.05, 0.055, 0.22, 0.28, 0.68, 0.72);
        // Bright bare-steel scraped shoulder
        drawLineSegment(buf, x0 + 0.9, y0 - 0.9, x1 + 0.9, y1 - 0.9, w * 0.75, w * 0.3, 0.64, 0.66, 0.70, 0.72, 0.98, 0.18, 0.68);
      }
    }
  });
})(window);
