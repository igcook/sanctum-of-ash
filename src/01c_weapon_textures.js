// ============================================================================
// SANCTUM OF ASH - Bespoke Weapon, Shield & Filigree PBR Textures (512x512)
// Module: src/01c_weapon_textures.js
// Registers 7 D2R-inspired dark-fantasy weapon/shield/staff/bronze recipes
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
  // Compact Local Fallbacks (used only if SOA.Textures._utils is absent)
  // --------------------------------------------------------------------------
  function _clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function _lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function _smooth(t) {
    return t * t * (3 - 2 * t);
  }

  function _sstep(edge0, edge1, x) {
    const t = _clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function _hash2(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function _makeRng(seed) {
    let s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function _buildFBMField(size, basePx, basePy, octaves, seed) {
    const out = new Float32Array(size * size);
    const ix0Arr = new Int32Array(size);
    const ix1Arr = new Int32Array(size);
    const fxArr = new Float32Array(size);
    let amp = 0.5;
    let norm = 0;
    let px = basePx;
    let py = basePy;

    for (let o = 0; o < octaves; o++) {
      const lat = new Float32Array(px * py);
      const sd = seed + o * 97;
      for (let ly = 0; ly < py; ly++) {
        const row = ly * px;
        for (let lx = 0; lx < px; lx++) {
          lat[row + lx] = hash2(lx, ly, sd);
        }
      }
      const scaleX = px / size;
      for (let x = 0; x < size; x++) {
        const fx = x * scaleX;
        const f0 = Math.floor(fx);
        const i0 = ((f0 % px) + px) % px;
        const f = fx - f0;
        ix0Arr[x] = i0;
        ix1Arr[x] = (i0 + 1) % px;
        fxArr[x] = f * f * (3 - 2 * f);
      }
      const scaleY = py / size;
      for (let y = 0; y < size; y++) {
        const fyFull = y * scaleY;
        const y0 = Math.floor(fyFull);
        const iy0 = ((y0 % py) + py) % py;
        const iy1 = (iy0 + 1) % py;
        const f = fyFull - y0;
        const fy = f * f * (3 - 2 * f);
        const r0 = iy0 * px;
        const r1 = iy1 * px;
        const outRow = y * size;
        for (let x = 0; x < size; x++) {
          const i0 = ix0Arr[x];
          const i1 = ix1Arr[x];
          const fx = fxArr[x];
          const a = lat[r0 + i0];
          const b = lat[r0 + i1];
          const c = lat[r1 + i0];
          const d = lat[r1 + i1];
          const top = a + (b - a) * fx;
          const bot = c + (d - c) * fx;
          out[outRow + x] += amp * (top + (bot - top) * fy);
        }
      }
      norm += amp;
      amp *= 0.5;
      px *= 2;
      py *= 2;
    }
    const invNorm = 1 / norm;
    const total = size * size;
    for (let i = 0; i < total; i++) out[i] *= invNorm;
    return out;
  }

  function _buildNoise1Field(size, cells, seed) {
    return buildFBMField(size, cells, cells, 1, seed);
  }

  function _buildVoronoiField(size, cells, seed, jitter) {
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
    const cRows = [0, 0, 0];
    const cCols = [0, 0, 0];
    const cGys = [0, 0, 0];
    const cGxs = [0, 0, 0];
    for (let y = 0; y < size; y++) {
      const py = y * scale;
      const iy = Math.floor(py);
      cRows[0] = ((iy - 1 + cells) % cells) * cells;
      cRows[1] = (iy % cells) * cells;
      cRows[2] = ((iy + 1) % cells) * cells;
      cGys[0] = iy - 1;
      cGys[1] = iy;
      cGys[2] = iy + 1;
      const outRow = y * size;

      for (let x = 0; x < size; x++) {
        const px = x * scale;
        const ix = Math.floor(px);
        cCols[0] = (ix - 1 + cells) % cells;
        cCols[1] = ix % cells;
        cCols[2] = (ix + 1) % cells;
        cGxs[0] = ix - 1;
        cGxs[1] = ix;
        cGxs[2] = ix + 1;

        let d1 = 99;
        let d2 = 99;
        let id = 0;
        for (let oy = 0; oy < 3; oy++) {
          const rBase = cRows[oy];
          const gy = cGys[oy];
          for (let ox = 0; ox < 3; ox++) {
            const k = rBase + cCols[ox];
            const dx = (cGxs[ox] + rxArr[k]) - px;
            const dy = (gy + ryArr[k]) - py;
            const dsq = dx * dx + dy * dy;
            if (dsq < d1) {
              d2 = d1;
              d1 = dsq;
              id = idArr[k];
            } else if (dsq < d2) {
              d2 = dsq;
            }
          }
        }
        const s1 = Math.sqrt(d1);
        const s2 = Math.sqrt(d2);
        const idx = outRow + x;
        d1Out[idx] = s1;
        edgeOut[idx] = s2 - s1;
        idOut[idx] = id;
      }
    }
    return { d1: d1Out, edge: edgeOut, id: idOut, size };
  }

  function _setPixel(buf, x, y, r, g, b, h, a) {
    const idx = y * buf.size + x;
    const i = idx * 4;
    buf.albedo[i]     = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
    buf.albedo[i + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
    buf.albedo[i + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
    buf.albedo[i + 3] = a === undefined ? 255 : (a <= 0 ? 0 : a >= 1 ? 255 : (a * 255 + 0.5) | 0);
    buf.height[idx] = h <= 0 ? 0 : h >= 1 ? 1 : h;
  }

  function _setORM(buf, x, y, ao, rough, height, wetness) {
    const idx = y * buf.size + x;
    const i = idx * 4;
    buf.orm[i]     = ao <= 0 ? 0 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
    buf.orm[i + 1] = rough <= 0 ? 0 : rough >= 1 ? 255 : (rough * 255 + 0.5) | 0;
    buf.orm[i + 2] = height <= 0 ? 0 : height >= 1 ? 255 : (height * 255 + 0.5) | 0;
    const w = wetness || 0;
    buf.orm[i + 3] = w <= 0 ? 0 : w >= 1 ? 255 : (w * 255 + 0.5) | 0;
    buf.ormWritten = true;
  }

  function _blendPixel(buf, x, y, r, g, b, h, ao, rough, wet, alpha) {
    if (alpha <= 0.001) return;
    const a = alpha > 1 ? 1 : alpha;
    const inv = 1 - a;
    const idx = y * buf.size + x;
    const i = idx * 4;
    const al = buf.albedo;
    const orm = buf.orm;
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
  }

  const SIZE = (U && U.SIZE) || 512;
  const clamp = (U && U.clamp) || _clamp;
  const lerp = (U && U.lerp) || _lerp;
  const smooth = (U && U.smooth) || _smooth;
  const sstep = (U && U.sstep) || _sstep;
  const hash2 = (U && U.hash2) || _hash2;
  const makeRng = (U && U.makeRng) || _makeRng;
  const buildFBMField = (U && U.buildFBMField) || _buildFBMField;
  const buildVoronoiField = (U && U.buildVoronoiField) || _buildVoronoiField;
  const buildNoise1Field = (U && U.buildNoise1Field) || _buildNoise1Field;
  const setPixel = (U && U.setPixel) || _setPixel;
  const setORM = (U && U.setORM) || _setORM;
  const blendPixel = (U && U.blendPixel) || _blendPixel;

  // Compact bilinear field sampler (power-of-2 square Float32Array)
  function sampleF(field, size, u, v) {
    const mask = size - 1;
    const x = u * size;
    const y = v * size;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const ix0 = x0 & mask;
    const iy0 = y0 & mask;
    const ix1 = (ix0 + 1) & mask;
    const iy1 = (iy0 + 1) & mask;
    const r0 = iy0 * size;
    const r1 = iy1 * size;
    const a = field[r0 + ix0];
    const b = field[r0 + ix1];
    const c = field[r1 + ix0];
    const d = field[r1 + ix1];
    const t = a + (b - a) * fx;
    return t + ((c + (d - c) * fx) - t) * fy;
  }

  // Shortest squared distance from point (px, py) to segment (ax, ay)-(bx, by)
  function distToSegSq(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const apx = px - ax;
    const apy = py - ay;
    const denom = abx * abx + aby * aby;
    let t = denom > 1e-9 ? (apx * abx + apy * aby) / denom : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const dx = apx - abx * t;
    const dy = apy - aby * t;
    return dx * dx + dy * dy;
  }

  // Non-wrapping crisp segment-slash / scratch stamper into buffer
  function drawGouge(buf, u0, v0, u1, v1, width, depth, brightRim, rCore, gCore, bCore, roughCore) {
    const S = buf.size;
    const minX = Math.max(0, Math.floor((Math.min(u0, u1) - width * 3.0) * S));
    const maxX = Math.min(S - 1, Math.ceil((Math.max(u0, u1) + width * 3.0) * S));
    const minY = Math.max(0, Math.floor((Math.min(v0, v1) - width * 3.0) * S));
    const maxY = Math.min(S - 1, Math.ceil((Math.max(v0, v1) + width * 3.0) * S));
    const invS = 1 / S;
    const abx = u1 - u0;
    const aby = v1 - v0;
    const abLenSq = abx * abx + aby * aby || 1e-9;

    for (let y = minY; y <= maxY; y++) {
      const v = y * invS;
      const apy = v - v0;
      const row = y * S;
      for (let x = minX; x <= maxX; x++) {
        const u = x * invS;
        const apx = u - u0;
        const t = clamp((apx * abx + apy * aby) / abLenSq, 0, 1);
        const taper = 0.25 + 0.75 * Math.sin(t * Math.PI);
        const w = width * taper;
        if (w <= 1e-5) continue;
        const dx = apx - abx * t;
        const dy = apy - aby * t;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > w * 2.5) continue;

        const idx = row + x;
        const hCur = buf.height[idx];
        const side = abx * dy - aby * dx >= 0 ? 1 : -1;
        if (d < w) {
          const core = 1 - d / w;
          const m = core * core * (3 - 2 * core);
          const nh = clamp(hCur - depth * m, 0, 1);
          const ao = lerp(0.95, 0.28, m);
          blendPixel(buf, x, y, rCore, gCore, bCore, nh, ao, roughCore, 0.0, m * 0.92);
        } else if (brightRim > 0 && d < w * 2.2) {
          const rimT = 1 - (d - w) / (w * 1.2);
          const rim = rimT * rimT * (side > 0 ? 0.85 : 0.45) * brightRim;
          const nh = clamp(hCur + depth * 0.28 * rim, 0, 1);
          blendPixel(buf, x, y, 0.56, 0.58, 0.62, nh, 1.0, 0.16, 0.04, rim * 0.65);
        }
      }
    }
  }

  // ==========================================================================
  // 1. blade_damascus_steel — Folded Acid-Etched Watered Steel + Fuller
  // ==========================================================================
  registerTex('blade_damascus_steel', {
    size: SIZE,
    normalStrength: 1.9,
    roughness: 0.24,
    metallic: 0.94,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const warpA = buildFBMField(S, 3, 6, 4, 1401);
      const warpB = buildFBMField(S, 6, 12, 3, 1423);
      const swirl = buildFBMField(S, 8, 24, 3, 1451);
      const patina = buildFBMField(S, 4, 8, 4, 1487);
      const grind = buildFBMField(S, 8, 128, 2, 1511);
      const micro = buildNoise1Field(S, 64, 1543);
      const rng = makeRng(1597);

      // Precompute deterministic tiny battle notches along both edges
      const edgeNotches = [];
      for (let i = 0; i < 16; i++) {
        edgeNotches.push({
          side: i % 2 === 0 ? 0 : 1,
          v: 0.12 + rng() * 0.78,
          r: 0.006 + rng() * 0.015,
          depth: 0.25 + rng() * 0.45
        });
      }

      const al = buf.albedo;
      const orm = buf.orm;
      const ht = buf.height;
      buf.ormWritten = true;

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        // Fuller tapers out cleanly near base ricasso and tip
        const fullerSpan = sstep(0.05, 0.13, v) * (1 - sstep(0.80, 0.92, v));
        // Ricasso oil/temper darkening near base
        const ricassoMask = 1 - sstep(0.0, 0.16, v);
        // Subtle ladder fold rhythm lengthwise
        const ladder = Math.sin(v * Math.PI * 16) * 0.025;

        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;
          const du = u > 0.5 ? u - 0.5 : 0.5 - u;

          // Domain-warped undulating Damascus laminations running along v
          const w1 = (warpA[idx] - 0.5) * 0.22;
          const w2 = (warpB[idx] - 0.5) * 0.11;
          const sw = (swirl[idx] - 0.5) * 0.16;
          const coord = (du * 2.1 + w1 + w2 + ladder) * 26.0 + sw * 9.0;
          const eye = Math.sin(v * 34.0 + w1 * 18.0) * Math.cos(u * 22.0 + w2 * 15.0) * 0.6;
          const bandRaw = 0.5 + 0.5 * Math.sin(coord + eye * 1.4);
          // Crisp acid-etched layer contrast: bright nickel-steel vs dark high-carbon
          const band = sstep(0.24, 0.78, bandRaw);
          const fineBand = 0.5 + 0.5 * Math.sin(coord * 2.0 + 0.7);
          const damascus = lerp(band, fineBand, 0.28);

          // Recessed central fuller groove around u = 0.5
          const fHalfW = 0.095;
          const fNorm = du / fHalfW;
          const fullerProfile = fNorm < 1.0 ? Math.sqrt(1 - fNorm * fNorm) * fullerSpan : 0;
          const fEdgeT = (du - fHalfW) * 83.3333;
          const fullerEdge = Math.exp(-fEdgeT * fEdgeT) * fullerSpan;

          // Sharpened bevel edges (u < 0.15 and u > 0.85) with crisp shinogi ridge
          const bevelMask = sstep(0.32, 0.36, du);
          const bevelSlope = clamp((du - 0.34) * 6.25, 0, 1);
          const shT = (du - 0.345) * 100.0;
          const shinogiHighlight = Math.exp(-shT * shT);

          // Perpendicular whetstone grind scratches concentrated on honed bevels
          const grindStreak = (grind[idx] - 0.5) * 2.0;
          const microVal = micro[idx] - 0.5;

          // Base flat steel color: dark moody Damascus steel inspired by D2R Barbarian axe
          let r = 0.16 + 0.32 * damascus;
          let g = 0.17 + 0.33 * damascus;
          let b = 0.19 + 0.35 * damascus;

          // Height: flat blade center, carved fuller, beveled outer edges
          let h = 0.64 + damascus * 0.045 - fullerProfile * 0.40 - bevelSlope * 0.26;
          let rough = 0.36 - 0.16 * damascus;
          let ao = 0.90 + 0.09 * damascus;
          let wet = 0.03;

          // Inside fuller: darker forge oil, acid shadow & rougher trough
          if (fullerProfile > 0.001) {
            const fOil = clamp(fullerProfile * (0.72 + patina[idx] * 0.45), 0, 1);
            r = lerp(r, 0.09, fOil * 0.78);
            g = lerp(g, 0.095, fOil * 0.78);
            b = lerp(b, 0.11, fOil * 0.78);
            ao = lerp(ao, 0.34, fullerProfile * 0.88);
            rough = lerp(rough, 0.46, fullerProfile * 0.65);
            wet = lerp(wet, 0.16, fOil * 0.6);
          }

          // Sharp catch on fuller rim & shinogi bevel ridge
          const rimCatch = (fullerEdge * 0.55 + shinogiHighlight * 0.75);
          r += rimCatch * 0.08;
          g += rimCatch * 0.085;
          b += rimCatch * 0.095;
          h += rimCatch * 0.025;
          rough = clamp(rough - rimCatch * 0.06, 0.11, 0.85);

          // Mirror-honed sharpened bevels with perpendicular whetstone scratches
          if (bevelMask > 0.001) {
            const honR = 0.58 + grindStreak * 0.10 + damascus * 0.06;
            const honG = 0.60 + grindStreak * 0.10 + damascus * 0.06;
            const honB = 0.64 + grindStreak * 0.10 + damascus * 0.06;
            const bAmt = bevelMask * (0.55 + bevelSlope * 0.42);
            r = lerp(r, honR, bAmt);
            g = lerp(g, honG, bAmt);
            b = lerp(b, honB, bAmt);
            h += grindStreak * 0.012 * bevelMask;
            rough = lerp(rough, clamp(0.14 + (grindStreak < 0 ? -grindStreak : grindStreak) * 0.06, 0.10, 0.28), bAmt);
            ao = lerp(ao, 1.0, bAmt * 0.7);
          }

          // Dark oil patina & soot near ricasso base
          const patNoise = sstep(0.32, 0.76, patina[idx]);
          const oilMask = clamp(ricassoMask * (0.45 + 0.55 * patNoise) + patNoise * 0.16 * (1 - bevelMask), 0, 0.88);
          r = lerp(r, 0.11, oilMask * 0.65);
          g = lerp(g, 0.10, oilMask * 0.65);
          b = lerp(b, 0.095, oilMask * 0.65);
          rough = lerp(rough, 0.48, oilMask * 0.55);
          ao = lerp(ao, 0.58, oilMask * 0.5);
          wet = lerp(wet, 0.22, oilMask * 0.55);

          // Subtle micro grain
          r += microVal * 0.025;
          g += microVal * 0.025;
          b += microVal * 0.028;
          h += microVal * 0.01;

          // Edge battle notches (only check outer 5% edge bands)
          if (du > 0.445) {
            for (let n = 0; n < edgeNotches.length; n++) {
              const nt = edgeNotches[n];
              const eu = nt.side === 0 ? u : 1 - u;
              if (eu > nt.r * 2.2) continue;
              const dv = (v - nt.v) / (nt.r * 1.15);
              const duN = eu / nt.r;
              const d2 = duN * duN + dv * dv;
              if (d2 < 1.0) {
                const nm = (1 - d2) * nt.depth;
                h -= nm * 0.45;
                r = lerp(r, 0.07, nm * 0.85);
                g = lerp(g, 0.07, nm * 0.85);
                b = lerp(b, 0.08, nm * 0.85);
                ao = lerp(ao, 0.25, nm * 0.85);
                rough = lerp(rough, 0.62, nm * 0.7);
              }
            }
          }

          const hc = h <= 0 ? 0 : h >= 1 ? 1 : h;
          const p = idx * 4;
          al[p]     = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
          al[p + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
          al[p + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
          al[p + 3] = 255;
          ht[idx] = hc;
          orm[p]     = ao <= 0 ? 0 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
          orm[p + 1] = rough <= 0 ? 0 : rough >= 1 ? 255 : (rough * 255 + 0.5) | 0;
          orm[p + 2] = (hc * 255 + 0.5) | 0;
          orm[p + 3] = wet <= 0 ? 0 : wet >= 1 ? 255 : (wet * 255 + 0.5) | 0;
        }
      }

      // Fine combat micro-scratches across the flat & bevels
      for (let i = 0; i < 24; i++) {
        const u0 = 0.06 + rng() * 0.88;
        const v0 = 0.08 + rng() * 0.84;
        const ang = (rng() - 0.5) * 2.4;
        const len = 0.05 + rng() * 0.16;
        const u1 = clamp(u0 + Math.cos(ang) * len, 0.01, 0.99);
        const v1 = clamp(v0 + Math.sin(ang) * len, 0.01, 0.99);
        drawGouge(buf, u0, v0, u1, v1, 0.0014 + rng() * 0.0022, 0.06 + rng() * 0.08, 0.42, 0.09, 0.095, 0.11, 0.44);
      }
    }
  });

  // ==========================================================================
  // 2. blade_demonic_obsidian — Conchoidal Glassy Obsidian + Molten Ember Runes
  // ==========================================================================
  registerTex('blade_demonic_obsidian', {
    size: SIZE,
    normalStrength: 2.2,
    roughness: 0.28,
    metallic: 0.42,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const vorBig = buildVoronoiField(S, 9, 2111, 0.84);
      const vorFine = buildVoronoiField(S, 21, 2137, 0.82);
      const slagField = buildFBMField(S, 8, 8, 4, 2161);
      const pitField = buildFBMField(S, 16, 16, 3, 2179);
      const warpX = buildFBMField(S, 6, 6, 3, 2203);
      const warpY = buildFBMField(S, 6, 6, 3, 2221);

      // Angular demonic spine rune segments (centered on u = 0.5)
      const segs = [
        // Central vertical spine crack
        [0.50, 0.08, 0.50, 0.90],
        // Upper chevron rune
        [0.37, 0.20, 0.50, 0.13], [0.63, 0.20, 0.50, 0.13],
        [0.39, 0.26, 0.50, 0.34], [0.61, 0.26, 0.50, 0.34],
        // Mid diamond sigil
        [0.50, 0.38, 0.36, 0.49], [0.50, 0.38, 0.64, 0.49],
        [0.36, 0.49, 0.50, 0.60], [0.64, 0.49, 0.50, 0.60],
        // Lower branching horns
        [0.50, 0.66, 0.33, 0.58], [0.50, 0.66, 0.67, 0.58],
        [0.50, 0.74, 0.39, 0.82], [0.50, 0.74, 0.61, 0.82],
        // Outer vein barbs
        [0.36, 0.49, 0.25, 0.44], [0.64, 0.49, 0.75, 0.44],
        [0.41, 0.23, 0.29, 0.28], [0.59, 0.23, 0.71, 0.28]
      ];

      const al = buf.albedo;
      const orm = buf.orm;
      const ht = buf.height;
      buf.ormWritten = true;
      const nSegs = segs.length;

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        const inRuneV = v > 0.01 && v < 0.96;
        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;

          // Warped sample coordinates for organic conchoidal fracturing
          const wu = u + (warpX[idx] - 0.5) * 0.055;
          const wv = v + (warpY[idx] - 0.5) * 0.055;
          const edgeBig = vorBig.edge[idx];
          const d1Big = vorBig.d1[idx];
          const idBig = vorBig.id[idx];
          const edgeFine = vorFine.edge[idx];
          const idFine = vorFine.id[idx];

          // Conchoidal glassy shell ripples inside each obsidian facet
          const shellRipple = 0.5 + 0.5 * Math.sin(d1Big * 38.0 + idBig * 6.283 + (warpX[idx] - 0.5) * 2.5);
          const facetHeight = clamp(0.46 + (idBig - 0.5) * 0.26 + (idFine - 0.5) * 0.09 + shellRipple * 0.06, 0, 1);
          const ridgeSharp = Math.exp(-edgeBig * 22.0);
          const fineCrack = 1 - sstep(0.015, 0.075, edgeFine);

          // Volcanic slag crust mask settling in pockets and coarse seams
          const slagMask = sstep(0.56, 0.78, slagField[idx] + fineCrack * 0.24 - ridgeSharp * 0.18);
          const pit = sstep(0.58, 0.85, pitField[idx]) * slagMask;

          // Obsidian glassy dark blue-charcoal albedo with cool specular tint on edges
          const glint = ridgeSharp * 0.55 + (1 - sstep(0.0, 0.09, edgeBig)) * 0.25;
          let r = 0.045 + idBig * 0.035 + glint * 0.095;
          let g = 0.052 + idBig * 0.042 + glint * 0.125;
          let b = 0.072 + idBig * 0.058 + glint * 0.175;
          let h = clamp(facetHeight + ridgeSharp * 0.14 - fineCrack * 0.14, 0, 1);
          let rough = clamp(0.11 + idBig * 0.08 + shellRipple * 0.035 - ridgeSharp * 0.04, 0.08, 0.24);
          let ao = lerp(0.96, 0.42, fineCrack * 0.75);
          let wet = 0.18;

          // Apply matte pitted volcanic slag crust
          if (slagMask > 0.001) {
            r = lerp(r, 0.055 - pit * 0.025, slagMask * 0.9);
            g = lerp(g, 0.050 - pit * 0.022, slagMask * 0.9);
            b = lerp(b, 0.052 - pit * 0.020, slagMask * 0.9);
            h = clamp(lerp(h, 0.34 - pit * 0.22 + (pitField[idx] - 0.5) * 0.12, slagMask * 0.82), 0, 1);
            rough = lerp(rough, 0.78 + pit * 0.14, slagMask);
            ao = lerp(ao, 0.46 - pit * 0.18, slagMask * 0.8);
            wet = lerp(wet, 0.0, slagMask);
          }

          // Compute shortest distance to carved arcane demonic runes (bounded to central spine)
          let minD = 99;
          if (inRuneV && u > 0.16 && u < 0.84) {
            let minD2 = 99;
            for (let s = 0; s < nSegs; s++) {
              const sg = segs[s];
              const d2 = distToSegSq(wu, wv, sg[0], sg[1], sg[2], sg[3]);
              if (d2 < minD2) minD2 = d2;
            }
            if (minD2 < 0.0064) minD = Math.sqrt(minD2);
          }
          // Subtle branching magma fissures along big Voronoi seams near center
          const duC = u > 0.5 ? u - 0.5 : 0.5 - u;
          const centerProx = duC < 0.48 ? (1 - sstep(0.18, 0.48, duC)) : 0;
          const magmaCrack = centerProx > 0 ? (1 - sstep(0.008, 0.042, edgeBig)) * centerProx * sstep(0.32, 0.68, slagField[idx]) : 0;

          if (minD < 0.075 || magmaCrack > 0.001) {
            const runeCore = minD < 0.015 ? (1 - sstep(0.004, 0.014, minD)) : 0;
            const runeGlow = minD < 0.037 ? (1 - sstep(0.008, 0.036, minD)) : 0;
            const scorchHalo = minD < 0.073 ? (1 - sstep(0.018, 0.072, minD)) * (1 - runeCore) : 0;

            if (scorchHalo > 0.001) {
              r = lerp(r, 0.038, scorchHalo * 0.72);
              g = lerp(g, 0.028, scorchHalo * 0.72);
              b = lerp(b, 0.026, scorchHalo * 0.72);
              rough = lerp(rough, 0.82, scorchHalo * 0.65);
              ao = lerp(ao, 0.40, scorchHalo * 0.55);
            }

            const emberAmt = clamp(Math.max(runeCore, magmaCrack * 0.85), 0, 1);
            const haloEmber = clamp(Math.max(runeGlow * 0.55, magmaCrack * 0.45), 0, 1);
            if (haloEmber > 0.001 || emberAmt > 0.001) {
              const pulse = 0.78 + 0.22 * Math.sin(v * 28.0 + warpX[idx] * 9.0);
              const eCore = emberAmt * pulse;
              r = lerp(r, 0.82, haloEmber * 0.68);
              g = lerp(g, 0.20, haloEmber * 0.68);
              b = lerp(b, 0.04, haloEmber * 0.68);
              r = lerp(r, 1.0, eCore * 0.96);
              g = lerp(g, 0.58 + eCore * 0.24, eCore * 0.94);
              b = lerp(b, 0.14 + eCore * 0.12, eCore * 0.88);
              h = clamp(h - runeGlow * 0.22 - magmaCrack * 0.14, 0, 1);
              rough = lerp(rough, 0.26, eCore * 0.85);
              ao = lerp(ao, 0.92, eCore * 0.8);
              wet = lerp(wet, 0.08, eCore * 0.6);
            }
          }

          const hc = h <= 0 ? 0 : h >= 1 ? 1 : h;
          const p = idx * 4;
          al[p]     = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
          al[p + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
          al[p + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
          al[p + 3] = 255;
          ht[idx] = hc;
          orm[p]     = ao <= 0 ? 0 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
          orm[p + 1] = rough <= 0 ? 0 : rough >= 1 ? 255 : (rough * 255 + 0.5) | 0;
          orm[p + 2] = (hc * 255 + 0.5) | 0;
          orm[p + 3] = wet <= 0 ? 0 : wet >= 1 ? 255 : (wet * 255 + 0.5) | 0;
        }
      }
    }
  });

  // ==========================================================================
  // 3. grip_wrapped_leather — Crisscross Diamond-Bound Hilt Leather Wrap
  // ==========================================================================
  registerTex('grip_wrapped_leather', {
    size: SIZE,
    normalStrength: 2.1,
    roughness: 0.62,
    metallic: 0.02,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const grainA = buildFBMField(S, 16, 16, 3, 3011);
      const grainVor = buildVoronoiField(S, 32, 3037, 0.88);
      const wearField = buildFBMField(S, 4, 4, 3, 3061);
      const micro = buildNoise1Field(S, 64, 3083);

      // Integer diagonal wrap counts guarantee seamless wrapping in both u and v
      const KU = 6;
      const KV = 4;

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        // Palm wear strongest across the central grip section
        const palmZone = Math.exp(-Math.pow((v - 0.5) / 0.34, 2));

        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;

          // Subtle organic warp so cords feel hand-wrapped rather than sterile CAD
          const wCord = (grainA[idx] - 0.5) * 0.06;
          const aRaw = u * KU + v * KV + wCord;
          const bRaw = u * KU - v * KV + wCord * 0.85;
          const cellA = Math.floor(aRaw);
          const cellB = Math.floor(bRaw);
          const fa = aRaw - cellA;
          const fb = bRaw - cellB;

          // Distance from center of each diagonal cord strap
          const da = Math.abs(fa - 0.5);
          const db = Math.abs(fb - 0.5);

          // Strap half-width and raised cushion dome profile
          const halfW = 0.255;
          const strapA = da < halfW ? Math.sqrt(Math.max(0, 1 - (da / halfW) * (da / halfW))) : 0;
          const strapB = db < halfW ? Math.sqrt(Math.max(0, 1 - (db / halfW) * (db / halfW))) : 0;

          // Alternating weave overlap at intersections so cords interlock realistically
          const overA = ((cellA + cellB) & 1) === 0;
          let hA = strapA * 0.52 + (overA ? 0.14 : 0.0);
          let hB = strapB * 0.52 + (overA ? 0.0 : 0.14);
          let hStrap = 0;
          let onStrap = 0;
          let cordDist = 1;
          let cordAlong = 0;
          let strapId = 0;

          if (strapA > 0 || strapB > 0) {
            if (hA >= hB) {
              hStrap = hA;
              onStrap = sstep(0.0, 0.14, strapA);
              cordDist = da;
              cordAlong = bRaw;
              strapId = hash2(cellA & 15, 7, 3109);
            } else {
              hStrap = hB;
              onStrap = sstep(0.0, 0.14, strapB);
              cordDist = db;
              cordAlong = aRaw;
              strapId = hash2(cellB & 15, 19, 3121);
            }
          }

          // Fine pebbled leather grain (Voronoi dome cells + high-freq noise)
          const pebble = (1 - clamp(grainVor.d1[idx] * 1.45, 0, 1)) * 0.065;
          const pore = sstep(0.55, 0.90, grainVor.edge[idx]) * 0.025;
          const gFine = (micro[idx] - 0.5) * 0.04;

          // Recessed leather base inside diamond gaps
          let baseR = 0.085 + (grainA[idx] - 0.5) * 0.025;
          let baseG = 0.056 + (grainA[idx] - 0.5) * 0.018;
          let baseB = 0.038 + (grainA[idx] - 0.5) * 0.012;
          let h = 0.16 + pebble * 0.55 + gFine * 0.3;
          let ao = 0.32 + pebble * 0.5;
          let rough = 0.86;
          let wet = 0.0;

          if (onStrap > 0.001) {
            // Subtle per-strap shade variation
            const tone = 0.86 + strapId * 0.28;
            // Raised ridge & palm wear warm the dark leather and polish roughness
            const wear = clamp(palmZone * 0.65 + (wearField[idx] - 0.3) * 0.55, 0, 1) * sstep(0.28, 0.62, hStrap);
            let sr = (0.20 + wear * 0.095 + pebble * 0.55) * tone;
            let sg = (0.125 + wear * 0.062 + pebble * 0.32) * tone;
            let sb = (0.078 + wear * 0.036 + pebble * 0.18) * tone;

            // Shadow crease near strap border where cord meets diamond gap
            const edgeAo = sstep(0.0, 0.08, halfW - cordDist);
            // Darken under-passing cord slightly right next to intersection
            const underDim = (overA && hA < hB) || (!overA && hB < hA) ? 0.78 : 1.0;

            // Subtle waxed-linen dashed edge stitching along both edges of each cord
            const stitchBand = Math.exp(-Math.pow((cordDist - (halfW - 0.048)) / 0.013, 2));
            const stitchDash = sstep(0.55, 0.78, Math.sin(cordAlong * Math.PI * 10));
            const stitchHole = sstep(0.85, 0.99, Math.cos(cordAlong * Math.PI * 10));
            const stitchMask = stitchBand * stitchDash * (1 - stitchHole * 0.35);

            if (stitchMask > 0.001) {
              sr = lerp(sr, 0.44, stitchMask * 0.82);
              sg = lerp(sg, 0.35, stitchMask * 0.82);
              sb = lerp(sb, 0.22, stitchMask * 0.82);
            }

            const sh = clamp(0.28 + hStrap + pebble + pore + gFine * 0.5 + stitchMask * 0.045, 0, 1);
            const sAo = clamp((0.36 + edgeAo * 0.62) * underDim, 0.20, 1.0);
            const sRough = clamp(lerp(0.76, 0.34, wear) + (1 - edgeAo) * 0.14 - stitchMask * 0.08, 0.28, 0.92);
            const sWet = wear * 0.08;

            baseR = lerp(baseR, sr, onStrap);
            baseG = lerp(baseG, sg, onStrap);
            baseB = lerp(baseB, sb, onStrap);
            h = lerp(h, sh, onStrap);
            ao = lerp(ao, sAo, onStrap);
            rough = lerp(rough, sRough, onStrap);
            wet = lerp(wet, sWet, onStrap);
          }

          setPixel(buf, x, y, baseR, baseG, baseB, h);
          setORM(buf, x, y, ao, rough, h, wet);
        }
      }
    }
  });

  // ==========================================================================
  // 4. shield_crusader_embossed — UV-Aligned Heater Shield Plate + Brass Cross
  //    (v=0 TOP, v=1 BOTTOM; cross center at u=0.5, v=0.34)
  // ==========================================================================
  registerTex('shield_crusader_embossed', {
    size: SIZE,
    normalStrength: 2.2,
    roughness: 0.36,
    metallic: 0.84,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const hammer = buildVoronoiField(S, 18, 4019, 0.80);
      const chipField = buildFBMField(S, 10, 10, 4, 4049);
      const grimeField = buildFBMField(S, 6, 12, 4, 4073);
      const micro = buildNoise1Field(S, 64, 4099);

      // Compute heater-shield half-width at any vertical coordinate v (0 top -> 1 bottom)
      function shieldHalfWidth(v) {
        if (v < 0.05) return 0.44;
        if (v < 0.36) return 0.44 - (v - 0.05) * 0.04;
        const t = clamp((v - 0.36) / 0.59, 0, 1);
        return Math.max(0.0, 0.4276 * (1 - t * t * (0.85 + 0.15 * t)));
      }

      // Precompute domed rivet coordinates along the shield perimeter border
      const rivets = [];
      for (let i = 0; i < 9; i++) {
        const u = 0.11 + (i / 8) * 0.78;
        rivets.push([u, 0.085]);
      }
      const sideVs = [0.17, 0.27, 0.38, 0.49, 0.60, 0.70, 0.79, 0.87];
      for (let i = 0; i < sideVs.length; i++) {
        const rv = sideVs[i];
        const hw = shieldHalfWidth(rv) - 0.036;
        if (hw > 0.04) {
          rivets.push([0.5 - hw, rv]);
          rivets.push([0.5 + hw, rv]);
        }
      }
      rivets.push([0.5, 0.915]);

      const cx = 0.5;
      const cy = 0.34;

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        const hw = shieldHalfWidth(v);
        const topDist = v - 0.05;
        const botDist = 0.955 - v;

        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;
          const dx = Math.abs(u - cx);
          const dy = v - cy;
          const ady = Math.abs(dy);

          // Signed inward distance from the shield outer edge
          const sideDist = hw - dx;
          const edgeDist = Math.min(sideDist, Math.min(topDist, botDist));

          // Hammered planishing dimples on dark gunmetal plate
          const peen = clamp(hammer.d1[idx] * 1.4, 0, 1);
          const dimple = peen * peen * 0.055;
          const wear = chipField[idx];
          const grime = grimeField[idx];

          // Base dark gunmetal iron underneath chipped slate enamel
          let metalR = 0.24 + (wear - 0.5) * 0.08 + peen * 0.04;
          let metalG = 0.25 + (wear - 0.5) * 0.08 + peen * 0.04;
          let metalB = 0.28 + (wear - 0.5) * 0.08 + peen * 0.045;

          // Weathered slate-charcoal enamel paint on inner dish (chips off near edges/wear)
          const chipThreshold = 0.44 + (edgeDist < 0.14 ? (0.14 - edgeDist) * 1.5 : 0);
          const enamelMask = sstep(chipThreshold - 0.04, chipThreshold + 0.06, wear);
          const enameledR = 0.095 + (micro[idx] - 0.5) * 0.025;
          const enameledG = 0.105 + (micro[idx] - 0.5) * 0.025;
          const enameledB = 0.125 + (micro[idx] - 0.5) * 0.030;

          let r = lerp(metalR, enameledR, enamelMask);
          let g = lerp(metalG, enameledG, enamelMask);
          let b = lerp(metalB, enameledB, enamelMask);
          let h = 0.42 + dimple + enamelMask * 0.025;
          let rough = lerp(0.28, 0.52, enamelMask);
          let ao = 0.92;
          let wet = 0.02;

          // Faint warm rust trace inside deep chipped enamel pockets
          const rustMask = (1 - enamelMask) * sstep(0.62, 0.85, grime) * 0.45;
          r = lerp(r, 0.24, rustMask);
          g = lerp(g, 0.12, rustMask);
          b = lerp(b, 0.07, rustMask);
          rough = lerp(rough, 0.72, rustMask);

          // Engraved raised perimeter antique-brass border frame
          const outerRim = edgeDist >= -0.02 && edgeDist <= 0.066;
          const rimFactor = sstep(-0.008, 0.006, edgeDist) * (1 - sstep(0.058, 0.074, edgeDist));
          const innerBead = Math.exp(-Math.pow((edgeDist - 0.088) / 0.008, 2));
          const rimChannel = Math.exp(-Math.pow((edgeDist - 0.033) / 0.007, 2));
          const brassFrame = clamp(rimFactor + innerBead * 0.78, 0, 1);

          // Flared Gothic cross + fleur-de-lis finials centered at (0.5, 0.34)
          let crossMask = 0;
          let crossEngrave = 0;
          // Horizontal arm (u = 0.22..0.78 -> dx <= 0.28)
          if (dx <= 0.29 && ady <= 0.105) {
            const flare = 0.032 + (dx / 0.28) * (dx / 0.28) * 0.044;
            const arm = 1 - sstep(flare - 0.009, flare + 0.005, ady);
            const tip = 1 - sstep(0.268, 0.288, dx);
            crossMask = Math.max(crossMask, arm * tip);
            // Fleur-de-lis serif curl at outer tips
            const finD = Math.sqrt((dx - 0.275) * (dx - 0.275) + (ady - 0.068) * (ady - 0.068));
            crossMask = Math.max(crossMask, 1 - sstep(0.020, 0.030, finD));
            // Incised interior line
            if (dx > 0.07 && dx < 0.24) {
              crossEngrave = Math.max(crossEngrave, Math.exp(-Math.pow(ady / 0.006, 2)));
            }
          }
          // Vertical arm (top reaches v = 0.145, bottom extends longer to v = 0.735)
          if (dy >= -0.205 && dy <= 0.405 && dx <= 0.115) {
            const armLen = dy < 0 ? 0.19 : 0.39;
            const tVert = clamp(ady / armLen, 0, 1);
            const flare = 0.034 + tVert * tVert * (dy < 0 ? 0.046 : 0.056);
            const arm = 1 - sstep(flare - 0.009, flare + 0.005, dx);
            const tip = 1 - sstep(armLen - 0.015, armLen + 0.006, ady);
            crossMask = Math.max(crossMask, arm * tip);
            // Fleur-de-lis finials at top and bottom cross ends
            const finTop = Math.sqrt((dx - 0.068) * (dx - 0.068) + (dy + 0.185) * (dy + 0.185));
            const finBot = Math.sqrt((dx - 0.076) * (dx - 0.076) + (dy - 0.382) * (dy - 0.382));
            crossMask = Math.max(crossMask, 1 - sstep(0.020, 0.030, finTop));
            crossMask = Math.max(crossMask, 1 - sstep(0.022, 0.032, finBot));
            if (ady > 0.075 && ady < armLen - 0.045) {
              crossEngrave = Math.max(crossEngrave, Math.exp(-Math.pow(dx / 0.006, 2)));
            }
          }

          // Central raised shield boss / rosette medallion at (0.5, 0.34)
          const rBoss = Math.sqrt(dx * dx + dy * dy);
          const bossMask = 1 - sstep(0.074, 0.088, rBoss);
          const bossDome = rBoss < 0.082 ? Math.sqrt(Math.max(0, 1 - (rBoss / 0.082) * (rBoss / 0.082))) : 0;
          const bossRing = Math.exp(-Math.pow((rBoss - 0.082) / 0.008, 2));

          // Combine all raised antique-bronze embossing
          const emboss = clamp(Math.max(brassFrame, crossMask, bossMask), 0, 1);
          const embossHalo = clamp(Math.max(
            rimFactor > 0 ? 0 : Math.exp(-Math.pow((edgeDist - 0.070) / 0.018, 2)) * 0.6,
            bossRing * 0.75
          ), 0, 1);

          // Grime pooling around recessed embossing edges
          const recessAo = 1 - embossHalo * 0.55;
          ao *= recessAo;
          r *= lerp(1.0, 0.62, embossHalo * grime);
          g *= lerp(1.0, 0.60, embossHalo * grime);
          b *= lerp(1.0, 0.56, embossHalo * grime);

          if (emboss > 0.001) {
            // Muted burnished antique bronze (authentic D2R dark bronze/gold — NO bright yellow!)
            const patinaVar = 0.78 + wear * 0.36;
            const engrave = Math.max(outerRim ? rimChannel * 0.85 : 0, crossEngrave * 0.9);
            const rub = clamp(0.35 + (1 - grime) * 0.45 + bossDome * 0.35 - engrave * 0.65, 0, 1);
            let br = lerp(0.28, 0.58, rub) * patinaVar;
            let bg = lerp(0.20, 0.43, rub) * patinaVar;
            let bb = lerp(0.10, 0.21, rub) * patinaVar;
            // Subtle aged dark-umber inside incised cross/border lines
            br = lerp(br, 0.14, engrave * 0.75);
            bg = lerp(bg, 0.10, engrave * 0.75);
            bb = lerp(bb, 0.055, engrave * 0.75);

            const bh = clamp(0.68 + dimple * 0.7 + bossDome * 0.22 + innerBead * 0.08 - engrave * 0.18, 0, 1);
            const bRough = clamp(lerp(0.56, 0.22, rub) + engrave * 0.28, 0.18, 0.82);
            const bAo = clamp(lerp(0.96, 0.38, engrave * 0.75), 0.28, 1.0);

            r = lerp(r, br, emboss);
            g = lerp(g, bg, emboss);
            b = lerp(b, bb, emboss);
            h = lerp(h, bh, emboss);
            rough = lerp(rough, bRough, emboss);
            ao = lerp(ao, bAo, emboss);
          }

          // Domed perimeter iron/brass rivets (only check near shield border)
          if (edgeDist >= -0.025 && edgeDist <= 0.085) {
            for (let i = 0; i < rivets.length; i++) {
              const rv = rivets[i];
              const ddx = u - rv[0];
              const ddy = v - rv[1];
              const d2 = ddx * ddx + ddy * ddy;
              if (d2 > 0.00075) continue;
              const d = Math.sqrt(d2);
              if (d < 0.017) {
                const t = d / 0.017;
                const dome = Math.sqrt(Math.max(0, 1 - t * t));
                const highlight = clamp(0.45 + dome * 0.55 - (ddx + ddy) * 14.0, 0.2, 1.0);
                r = lerp(0.28, 0.56, highlight);
                g = lerp(0.22, 0.44, highlight);
                b = lerp(0.14, 0.25, highlight);
                h = clamp(0.76 + dome * 0.22, 0, 1);
                rough = lerp(0.44, 0.19, dome);
                ao = lerp(0.52, 1.0, dome);
              } else {
                const halo = 1 - (d - 0.017) / 0.010;
                ao = lerp(ao, 0.28, halo * 0.78);
                r *= lerp(1.0, 0.55, halo * 0.6);
                g *= lerp(1.0, 0.52, halo * 0.6);
                b *= lerp(1.0, 0.48, halo * 0.6);
              }
            }
          }

          // Overall vertical weathering/soot darkening toward lower point
          const botGrime = sstep(0.52, 0.96, v) * (0.28 + grime * 0.35);
          r *= 1 - botGrime * 0.35;
          g *= 1 - botGrime * 0.36;
          b *= 1 - botGrime * 0.38;
          rough = clamp(rough + botGrime * 0.16, 0.16, 0.92);

          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, ao, rough, h, wet);
        }
      }

      // Battle sword-slash gouges & impact dents
      drawGouge(buf, 0.23, 0.26, 0.66, 0.52, 0.0055, 0.26, 0.85, 0.08, 0.08, 0.09, 0.56);
      drawGouge(buf, 0.74, 0.19, 0.39, 0.44, 0.0042, 0.22, 0.78, 0.09, 0.09, 0.10, 0.52);
      drawGouge(buf, 0.31, 0.63, 0.58, 0.77, 0.0038, 0.20, 0.72, 0.09, 0.085, 0.09, 0.58);
      drawGouge(buf, 0.56, 0.22, 0.76, 0.37, 0.0030, 0.15, 0.65, 0.11, 0.11, 0.12, 0.48);
    }
  });

  // ==========================================================================
  // 5. wood_bow_yew — English Yew Hardwood + Horn Tips + Sinew Grip Lashing
  // ==========================================================================
  registerTex('wood_bow_yew', {
    size: SIZE,
    normalStrength: 1.75,
    roughness: 0.52,
    metallic: 0.0,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const warpA = buildFBMField(S, 3, 6, 4, 5009);
      const warpB = buildFBMField(S, 8, 24, 3, 5023);
      const fibers = buildFBMField(S, 32, 8, 3, 5051);
      const curl = buildFBMField(S, 4, 16, 3, 5077);
      const micro = buildNoise1Field(S, 64, 5099);

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        // Polished dark horn tip nock bands at v < 0.07 and v > 0.93
        const hornTop = 1 - sstep(0.062, 0.074, v);
        const hornBot = sstep(0.926, 0.938, v);
        const hornMask = Math.max(hornTop, hornBot);
        const hornCollar = Math.exp(-Math.pow((v - 0.072) / 0.007, 2)) + Math.exp(-Math.pow((v - 0.928) / 0.007, 2));
        // Nock string grooves carved inside horn tips
        const nockGroove = Math.exp(-Math.pow((v - 0.028) / 0.006, 2)) + Math.exp(-Math.pow((v - 0.972) / 0.006, 2));

        // Tightly bound rawhide/sinew lashing collar wraps at center riser (v = 0.455..0.545)
        const lashMask = sstep(0.452, 0.460, v) * (1 - sstep(0.540, 0.548, v));
        const lashEdgeTrim = Math.exp(-Math.pow((v - 0.456) / 0.005, 2)) + Math.exp(-Math.pow((v - 0.544) / 0.005, 2));

        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;

          // Undulating tight English yew growth rings running along v
          const du = Math.abs(u - 0.5);
          const w1 = (warpA[idx] - 0.5) * 0.28;
          const w2 = (warpB[idx] - 0.5) * 0.08;
          const ringCoord = (u * 5.2 + w1 + w2) * 18.0 + Math.sin(v * 6.28318) * 1.4;
          const ringWave = 0.5 + 0.5 * Math.sin(ringCoord);
          const latewood = sstep(0.42, 0.86, ringWave);

          // Heartwood (rich reddish-walnut) to golden-amber sapwood near outer back/edges
          const sapMix = clamp(sstep(0.24, 0.46, du + (warpA[idx] - 0.5) * 0.16), 0, 1);
          const heartR = 0.30, heartG = 0.135, heartB = 0.072;
          const sapR = 0.48, sapG = 0.30, sapB = 0.15;
          let r = lerp(heartR, sapR, sapMix);
          let g = lerp(heartG, sapG, sapMix);
          let b = lerp(heartB, sapB, sapMix);

          // Dark latewood growth lines + warm chatoyant curl
          const fib = fibers[idx];
          const pore = sstep(0.68, 0.94, fib) * 0.18;
          const sheenCurl = (curl[idx] - 0.5) * 0.08;
          r = r * lerp(1.06, 0.66, latewood) + sheenCurl - pore * 0.08;
          g = g * lerp(1.05, 0.62, latewood) + sheenCurl * 0.6 - pore * 0.05;
          b = b * lerp(1.03, 0.58, latewood) + sheenCurl * 0.35 - pore * 0.03;

          let h = 0.54 + (1 - latewood) * 0.055 - pore * 0.18 + (micro[idx] - 0.5) * 0.025;
          // Satin hand-rubbed linseed oil sheen (lower roughness on latewood crests)
          let rough = clamp(lerp(0.54, 0.37, latewood) + pore * 0.25, 0.30, 0.78);
          let ao = clamp(0.95 - pore * 0.45, 0.55, 1.0);
          let wet = 0.04;

          // Polished dark carved horn-tip nock bands
          if (hornMask > 0.001) {
            const hornStreak = (fib - 0.5) * 0.08 + (warpB[idx] - 0.5) * 0.06;
            const hr = 0.11 + hornStreak * 0.5 + (1 - nockGroove) * 0.035;
            const hg = 0.095 + hornStreak * 0.42 + (1 - nockGroove) * 0.028;
            const hb = 0.082 + hornStreak * 0.38 + (1 - nockGroove) * 0.022;
            const hh = clamp(0.64 - nockGroove * 0.30 + hornStreak * 0.08, 0, 1);
            const hRough = clamp(0.26 + nockGroove * 0.32, 0.20, 0.68);
            const hAo = clamp(0.96 - nockGroove * 0.52, 0.38, 1.0);
            r = lerp(r, hr, hornMask);
            g = lerp(g, hg, hornMask);
            b = lerp(b, hb, hornMask);
            h = lerp(h, hh, hornMask);
            rough = lerp(rough, hRough, hornMask);
            ao = lerp(ao, hAo, hornMask);
            wet = lerp(wet, 0.08, hornMask);
          }

          // Subtle antique-brass transition rings below horn tips
          if (hornCollar > 0.05) {
            const cm = clamp(hornCollar, 0, 1);
            r = lerp(r, 0.46, cm * 0.85);
            g = lerp(g, 0.34, cm * 0.85);
            b = lerp(b, 0.18, cm * 0.85);
            h = clamp(h + cm * 0.14, 0, 1);
            rough = lerp(rough, 0.28, cm * 0.85);
          }

          // Rawhide/sinew lashing collar wraps at center riser
          if (lashMask > 0.001) {
            const turn = (v - 0.455) * 140.0 + u * 6.28318 * 0.0 + Math.sin(u * Math.PI * 2) * 0.25;
            const cord = 0.5 + 0.5 * Math.cos(turn);
            const cordProfile = Math.sqrt(Math.max(0, cord));
            const crease = 1 - sstep(0.08, 0.40, cord);
            const sinewVar = (warpB[idx] - 0.5) * 0.14;
            const lr = (0.31 + cordProfile * 0.10 + sinewVar) * (1 - crease * 0.5);
            const lg = (0.22 + cordProfile * 0.075 + sinewVar * 0.7) * (1 - crease * 0.5);
            const lb = (0.125 + cordProfile * 0.042 + sinewVar * 0.4) * (1 - crease * 0.5);
            const lh = clamp(0.62 + cordProfile * 0.20 - crease * 0.18, 0, 1);
            const lRough = clamp(0.68 + crease * 0.22 - cordProfile * 0.08, 0.56, 0.94);
            const lAo = clamp(lerp(0.96, 0.34, crease), 0.28, 1.0);
            r = lerp(r, lr, lashMask);
            g = lerp(g, lg, lashMask);
            b = lerp(b, lb, lashMask);
            h = lerp(h, lh, lashMask);
            rough = lerp(rough, lRough, lashMask);
            ao = lerp(ao, lAo, lashMask);
            wet = lerp(wet, 0.0, lashMask);
          }
          if (lashEdgeTrim > 0.05) {
            ao *= clamp(1 - lashEdgeTrim * 0.38, 0.5, 1);
          }

          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, ao, rough, h, wet);
        }
      }
    }
  });

  // ==========================================================================
  // 6. staff_gnarled_bark — Twisted Dark Ironwood Bark + Faint Amethyst Runes
  // ==========================================================================
  registerTex('staff_gnarled_bark', {
    size: SIZE,
    normalStrength: 2.15,
    roughness: 0.68,
    metallic: 0.04,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const warpA = buildFBMField(S, 4, 4, 4, 6007);
      const warpB = buildFBMField(S, 8, 8, 4, 6029);
      const barkFine = buildFBMField(S, 16, 32, 3, 6053);
      const micro = buildNoise1Field(S, 64, 6079);

      // Organic knot whorl centers
      const knots = [
        { u: 0.32, v: 0.28, r: 0.11 },
        { u: 0.72, v: 0.62, r: 0.125 },
        { u: 0.28, v: 0.84, r: 0.095 }
      ];

      // Subtle carved arcane rune sigils along a spiraling vertical spine
      const runeSegs = [
        [0.48, 0.16, 0.54, 0.26], [0.46, 0.21, 0.55, 0.20],
        [0.54, 0.34, 0.46, 0.44], [0.54, 0.39, 0.45, 0.40], [0.50, 0.36, 0.50, 0.46],
        [0.46, 0.54, 0.56, 0.60], [0.56, 0.60, 0.46, 0.67],
        [0.51, 0.75, 0.45, 0.83], [0.51, 0.75, 0.57, 0.83], [0.47, 0.80, 0.55, 0.80]
      ];

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;

          // Organic knot radial deflection
          let kDeflect = 0;
          let kRing = 0;
          let kCup = 0;
          for (let i = 0; i < knots.length; i++) {
            const kn = knots[i];
            let du = u - kn.u;
            if (du > 0.5) du -= 1;
            else if (du < -0.5) du += 1;
            let dv = v - kn.v;
            if (dv > 0.5) dv -= 1;
            else if (dv < -0.5) dv += 1;
            const d = Math.sqrt(du * du + dv * dv);
            if (d < kn.r * 1.4) {
              const t = 1 - d / (kn.r * 1.4);
              kDeflect += t * t * (du >= 0 ? 0.35 : -0.35);
              if (d < kn.r) {
                const kt = d / kn.r;
                kRing = Math.max(kRing, (0.5 + 0.5 * Math.cos(kt * 22.0)) * (1 - kt * 0.4));
                kCup = Math.max(kCup, (1 - kt) * (1 - kt) * 0.45);
              }
            }
          }

          // Spiraling gnarled hardwood bark ridges (tileable integer frequencies 3 & 2)
          const w1 = (warpA[idx] - 0.5) * 0.42;
          const w2 = (warpB[idx] - 0.5) * 0.16;
          const helix = (u * 3.0 + v * 2.0 + w1 + w2 + kDeflect) * Math.PI * 2;
          const majorRidge = 0.5 + 0.5 * Math.sin(helix);
          // Secondary splintery bark plates along the spiral
          const minorRidge = 0.5 + 0.5 * Math.sin(helix * 3.0 + (barkFine[idx] - 0.5) * 3.2);
          const ridgeHeight = clamp(Math.pow(majorRidge, 0.72) * 0.72 + minorRidge * 0.22 + barkFine[idx] * 0.16 - kCup * 0.45, 0, 1);

          // Deep dark bark fissures between twisted cords
          const fissure = 1 - sstep(0.08, 0.36, majorRidge);
          const fineCrack = 1 - sstep(0.10, 0.28, minorRidge);
          const crestWear = sstep(0.62, 0.94, ridgeHeight);

          // Dark oak/ironwood palette matching D2R Sorceress staff (ref 15)
          const fissR = 0.045, fissG = 0.032, fissB = 0.025;
          const midR = 0.145, midG = 0.095, midB = 0.064;
          const crestR = 0.275, crestG = 0.185, crestB = 0.125;

          let r = lerp(fissR, midR, 1 - fissure);
          let g = lerp(fissG, midG, 1 - fissure);
          let b = lerp(fissB, midB, 1 - fissure);
          r = lerp(r, crestR, crestWear * 0.85);
          g = lerp(g, crestG, crestWear * 0.85);
          b = lerp(b, crestB, crestWear * 0.85);

          // Knot whorl rings darker & tighter
          if (kRing > 0.01) {
            r *= lerp(1.0, 0.72 + kRing * 0.42, clamp(kCup * 2.0, 0, 0.85));
            g *= lerp(1.0, 0.68 + kRing * 0.38, clamp(kCup * 2.0, 0, 0.85));
            b *= lerp(1.0, 0.65 + kRing * 0.34, clamp(kCup * 2.0, 0, 0.85));
          }

          // Micro splinter detail
          const spl = (micro[idx] - 0.5) * 0.035;
          r += spl;
          g += spl * 0.7;
          b += spl * 0.5;
          let h = clamp(ridgeHeight - fineCrack * 0.18 - fissure * 0.22 + spl * 0.4, 0, 1);
          let rough = clamp(lerp(0.92, 0.42, crestWear) + fissure * 0.12 + fineCrack * 0.10, 0.38, 0.96);
          let ao = clamp(lerp(0.96, 0.18, fissure * 0.9 + fineCrack * 0.45), 0.15, 1.0);
          let wet = 0.02 * crestWear;

          // Subtle recessed twilight-amethyst carved rune channels (bounded region)
          if (u > 0.39 && u < 0.63 && v > 0.11 && v < 0.88) {
            let minD2 = 99;
            const ru = u + (warpB[idx] - 0.5) * 0.015;
            const rv = v + (warpA[idx] - 0.5) * 0.015;
            for (let s = 0; s < runeSegs.length; s++) {
              const sg = runeSegs[s];
              const d2 = distToSegSq(ru, rv, sg[0], sg[1], sg[2], sg[3]);
              if (d2 < minD2) minD2 = d2;
            }
            if (minD2 < 0.001024) {
              const minD = Math.sqrt(minD2);
              const core = minD < 0.0095 ? (1 - sstep(0.002, 0.009, minD)) : 0;
              const halo = 1 - sstep(0.006, 0.028, minD);
              r = lerp(r, 0.26, halo * 0.42);
              g = lerp(g, 0.12, halo * 0.42);
              b = lerp(b, 0.42, halo * 0.42);
              r = lerp(r, 0.58, core * 0.85);
              g = lerp(g, 0.30, core * 0.85);
              b = lerp(b, 0.88, core * 0.85);
              h = clamp(h - halo * 0.26, 0, 1);
              rough = lerp(rough, 0.32, core * 0.7);
              ao = lerp(ao, 0.48, halo * (1 - core) * 0.7);
            }
          }

          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, ao, rough, h, wet);
        }
      }
    }
  });

  // ==========================================================================
  // 7. metal_bronze_etched — Ritual Engraved Bronze + Muted Verdigris Patina
  // ==========================================================================
  registerTex('metal_bronze_etched', {
    size: SIZE,
    normalStrength: 1.95,
    roughness: 0.38,
    metallic: 0.86,
    gen(buf) {
      const S = buf.size;
      const invS = 1 / S;
      const peen = buildVoronoiField(S, 28, 7013, 0.82);
      const patField = buildFBMField(S, 6, 6, 4, 7043);
      const fineField = buildFBMField(S, 16, 16, 3, 7069);
      const micro = buildNoise1Field(S, 64, 7099);

      for (let y = 0; y < S; y++) {
        const v = y * invS;
        const row = y * S;
        // Seamless horizontal ornamental bands
        const vCenter = Math.abs(v - 0.5);
        // Main top/bottom divider moldings
        const mold = Math.exp(-Math.pow((vCenter - 0.30) / 0.012, 2)) +
                     Math.exp(-Math.pow((vCenter - 0.42) / 0.010, 2));
        // Raised beading band at vCenter ≈ 0.36
        const beadBand = Math.exp(-Math.pow((vCenter - 0.36) / 0.018, 2));
        // Outer braided border band near v = 0 / v = 1
        const outerBand = vCenter > 0.43;

        for (let x = 0; x < S; x++) {
          const u = x * invS;
          const idx = row + x;

          // Hammered micro-peening dimples
          const peenD = clamp(peen.d1[idx] * 1.45, 0, 1);
          const peenRim = Math.exp(-peen.edge[idx] * 26.0);
          const patinaN = patField[idx];
          const fineN = fineField[idx];

          // Incised geometric/runic bandwork & scrollwork (tileable horizontally)
          let engrave = 0;
          let raisedOrn = mold * 0.75;

          // Beaded pearls along vCenter ≈ 0.36
          const beadX = (u * 24.0) % 1.0 - 0.5;
          const beadY = (vCenter - 0.36) / 0.022;
          const beadD = Math.sqrt(beadX * beadX + beadY * beadY * 1.8);
          if (beadBand > 0.08 && beadD < 0.42) {
            raisedOrn = Math.max(raisedOrn, (1 - beadD / 0.42) * 0.92);
          }

          // Central frieze (vCenter < 0.27): interlocking Gothic diamonds + scrolling vine
          if (vCenter < 0.28) {
            const tileU = (u * 6.0) % 1.0 - 0.5;
            const dDiam = Math.abs(tileU) * 0.52 + vCenter;
            // Outer & inner diamond incised grooves
            engrave = Math.max(engrave, Math.exp(-Math.pow((dDiam - 0.21) / 0.013, 2)));
            engrave = Math.max(engrave, Math.exp(-Math.pow((dDiam - 0.14) / 0.010, 2)));
            // Central ritual star cross inside each diamond
            const star = Math.exp(-Math.pow((Math.abs(tileU) - 0.0) / 0.022, 2)) * (1 - sstep(0.06, 0.09, vCenter)) +
                         Math.exp(-Math.pow(vCenter / 0.014, 2)) * (1 - sstep(0.10, 0.14, Math.abs(tileU)));
            engrave = Math.max(engrave, clamp(star, 0, 1) * 0.85);
            // Scrolling arabesque sinusoidal wave weaving through the frieze
            const s1 = Math.sin(u * Math.PI * 12.0) * 0.11;
            const s2 = -s1;
            engrave = Math.max(engrave, Math.exp(-Math.pow((v - 0.5 - s1) / 0.011, 2)) * 0.82);
            engrave = Math.max(engrave, Math.exp(-Math.pow((v - 0.5 - s2) / 0.011, 2)) * 0.65);
            // Raised ridge flanking diamond border
            raisedOrn = Math.max(raisedOrn, Math.exp(-Math.pow((dDiam - 0.175) / 0.014, 2)) * 0.65);
          }

          // Outer edge chevron / runic tooth frieze
          if (outerBand) {
            const tooth = Math.abs(((u * 16.0) % 1.0) - 0.5) * 2.0;
            const tLine = Math.abs((vCenter - 0.43) / 0.07 - tooth);
            engrave = Math.max(engrave, Math.exp(-Math.pow(tLine / 0.18, 2)) * 0.85);
          }

          engrave = clamp(engrave, 0, 1);
          raisedOrn = clamp(raisedOrn * (1 - engrave * 0.6), 0, 1);

          // Rich dark antique hammered bronze base
          const peenTone = 0.86 + peenD * 0.18 + peenRim * 0.10;
          const burnish = clamp(0.32 + raisedOrn * 0.55 + (1 - patinaN) * 0.35 - engrave * 0.72, 0, 1);
          let r = lerp(0.28, 0.64, burnish) * peenTone;
          let g = lerp(0.20, 0.47, burnish) * peenTone;
          let b = lerp(0.10, 0.25, burnish) * peenTone;

          // Dark-umber oxidation + muted verdigris patina settled inside recessed engravings & valleys
          const verdMask = clamp(
            engrave * sstep(0.34, 0.72, patinaN) * 0.82 +
            (1 - raisedOrn) * sstep(0.66, 0.88, patinaN + fineN * 0.22) * 0.45,
            0, 0.90
          );
          const umberMask = clamp(engrave * 0.78 + (1 - burnish) * 0.25, 0, 0.88);

          // Umber tarnish first, then muted antique verdigris mineral deposit
          r = lerp(r, 0.13, umberMask * 0.68);
          g = lerp(g, 0.09, umberMask * 0.68);
          b = lerp(b, 0.055, umberMask * 0.68);

          r = lerp(r, 0.17, verdMask * 0.75);
          g = lerp(g, 0.31, verdMask * 0.75);
          b = lerp(b, 0.25, verdMask * 0.75);

          // Micro surface variation
          const mv = (micro[idx] - 0.5) * 0.025;
          r += mv;
          g += mv * 0.9;
          b += mv * 0.75;

          const h = clamp(0.54 + peenD * 0.055 + raisedOrn * 0.22 - engrave * 0.34 + mv * 0.3, 0, 1);
          const rough = clamp(lerp(0.20, 0.56, 1 - burnish) + engrave * 0.24 + verdMask * 0.28, 0.18, 0.90);
          const ao = clamp(lerp(0.96, 0.22, engrave * 0.85) - (1 - peenD) * 0.06, 0.18, 1.0);
          const wet = 0.02 * burnish * (1 - verdMask);

          setPixel(buf, x, y, r, g, b, h);
          setORM(buf, x, y, ao, rough, h, wet);
        }
      }
    }
  });

})(typeof window !== 'undefined' ? window : globalThis);
