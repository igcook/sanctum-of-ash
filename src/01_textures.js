// ============================================================================
// SANCTUM OF ASH - Procedural PBR Textures & Painted Medieval Icons
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  // --------------------------------------------------------------------------
  // Tileable Periodic Noise Utilities (seamless wrapping in [0, 1]^2)
  // --------------------------------------------------------------------------
  function hash2(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function smooth(t) {
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Fast deterministic PRNG for organic toroidal stamping
  function makeRng(seed) {
    let s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function noisePeriodic(u, v, px, py, seed) {
    const x = u * px;
    const y = v * py;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const ix0 = ((x0 % px) + px) % px;
    const iy0 = ((y0 % py) + py) % py;
    const ix1 = (ix0 + 1) % px;
    const iy1 = (iy0 + 1) % py;
    const a = hash2(ix0, iy0, seed);
    const b = hash2(ix1, iy0, seed);
    const c = hash2(ix0, iy1, seed);
    const d = hash2(ix1, iy1, seed);
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  }

  function fbmPeriodic(u, v, basePx, basePy, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let px = basePx;
    let py = basePy;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noisePeriodic(u, v, px, py, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      px *= 2;
      py *= 2;
    }
    return sum / norm;
  }

  // Blazing-fast separable lattice periodic FBM field (10-20x faster than per-pixel)
  function buildFBMField(size, basePx, basePy, octaves, seed) {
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

  // Fast bilinear sample from a power-of-2 square Float32Array field
  function sampleField(field, size, u, v) {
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

  // Fast nearest-wrap sample (good for crisp cellular IDs)
  function buildVoronoiField(size, cells, seed, jitter) {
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
    // Reusable scratch rows/cols — zero per-pixel allocations even at 1024x1024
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

  // Fast isotropic value-noise array (single octave)
  function buildNoise1Field(size, cells, seed) {
    return buildFBMField(size, cells, cells, 1, seed);
  }

  function brickPattern(u, v, cols, rows, mortar, seed, stagger) {
    const y = v * rows;
    const row = Math.floor(y);
    const rowFrac = y - row;
    const rowShift = stagger ? (row % 2) * 0.5 + (hash2(0, row, seed + 17) - 0.5) * 0.14 : 0;
    const x = (u + rowShift) * cols;
    const col = Math.floor(x);
    const colFrac = x - col;
    const id = hash2(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, seed);
    const edgeX = Math.min(colFrac, 1 - colFrac) * (1 / cols);
    const edgeY = Math.min(rowFrac, 1 - rowFrac) * (1 / rows);
    const dist = Math.min(edgeX, edgeY);
    const warp = (fbmPeriodic(u, v, 10, 10, 2, seed + 211) - 0.5) * mortar * 0.55;
    const m = smooth(clamp((dist + warp) / mortar, 0, 1));
    const bevel = smooth(clamp((dist + warp) / (mortar * 3.0), 0, 1));
    return { inside: m, bevel, id, row, col, fx: colFrac, fy: rowFrac };
  }

  // Fast irregular slab lookup taking precomputed chip-warp noise value
  function makeSlabTables(rows, avgCols, seed) {
    const rowWarp = new Float32Array(rows);
    const rowCols = new Int32Array(rows);
    const rowShift = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
      rowWarp[r] = (hash2(3, r, seed + 29) - 0.5) * 0.22;
      rowCols[r] = Math.max(2, avgCols + Math.round((hash2(7, r, seed + 53) - 0.5) * 2));
      rowShift[r] = hash2(11, r, seed + 71);
    }
    return { rows, avgCols, seed, rowWarp, rowCols, rowShift };
  }

  function evalSlabFast(tbl, u, v, mortar, chipNoise) {
    const rows = tbl.rows;
    const r0 = ((Math.floor(v * rows) % rows) + rows) % rows;
    const vAdj = (v + tbl.rowWarp[r0] / rows + 1) % 1;
    const y = vAdj * rows;
    const row = Math.floor(y);
    const rowFrac = y - row;
    const colChoices = tbl.rowCols[row];
    const x = ((u + tbl.rowShift[row]) % 1) * colChoices;
    const col = Math.floor(x);
    const colFrac = x - col;
    const id = hash2(col, row, tbl.seed);
    const edgeX = Math.min(colFrac, 1 - colFrac) / colChoices;
    const edgeY = Math.min(rowFrac, 1 - rowFrac) / rows;
    const dist = edgeX < edgeY ? edgeX : edgeY;
    const warp = (chipNoise - 0.5) * mortar * 0.65;
    const tIn = clamp((dist + warp) / mortar, 0, 1);
    const tBv = clamp((dist + warp) / (mortar * 2.9), 0, 1);
    return {
      inside: tIn * tIn * (3 - 2 * tIn),
      bevel: tBv * tBv * (3 - 2 * tBv),
      id, row, col, fx: colFrac, fy: rowFrac, dist
    };
  }

  // Smoothstep helper (works with inverted edges too)
  function sstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Zero-allocation slab evaluator writing into a reusable scratch buffer:
  // out = [inside, bevel, id, row, col, fx, fy, dist]
  function evalSlabInto(tbl, u, v, mortar, chipNoise, out) {
    const rows = tbl.rows;
    const r0 = ((Math.floor(v * rows) % rows) + rows) % rows;
    const vAdj = (v + tbl.rowWarp[r0] / rows + 1) % 1;
    const y = vAdj * rows;
    const row = Math.floor(y);
    const rowFrac = y - row;
    const colChoices = tbl.rowCols[row];
    const x = ((u + tbl.rowShift[row]) % 1) * colChoices;
    const col = Math.floor(x);
    const colFrac = x - col;
    const id = hash2(col, row, tbl.seed);
    const edgeX = (colFrac < 1 - colFrac ? colFrac : 1 - colFrac) / colChoices;
    const edgeY = (rowFrac < 1 - rowFrac ? rowFrac : 1 - rowFrac) / rows;
    const dist = edgeX < edgeY ? edgeX : edgeY;
    const warp = (chipNoise - 0.5) * mortar * 0.65;
    const tIn = clamp((dist + warp) / mortar, 0, 1);
    const tBv = clamp((dist + warp) / (mortar * 2.9), 0, 1);
    out[0] = tIn * tIn * (3 - 2 * tIn);
    out[1] = tBv * tBv * (3 - 2 * tBv);
    out[2] = id; out[3] = row; out[4] = col; out[5] = colFrac; out[6] = rowFrac; out[7] = dist;
  }

  // Zero-allocation Gothic blind-arcade evaluator (tileable across u).
  // Arches point upward: cApex (top) < cSpring < cBase (bottom).
  // out = [sd (signed distance to opening, <0 inside), x (bay-local -0.5..0.5),
  //        hw (current half-width), v, xNorm (|x|/halfW)]
  function evalGothicArcade(u, v, count, cApex, cSpring, cBase, halfW, out) {
    const lu = u * count;
    const x = lu - Math.floor(lu) - 0.5;
    const ax = x < 0 ? -x : x;
    let hw = 0;
    if (v >= cSpring) hw = halfW;
    else if (v > cApex) {
      const dy = (cSpring - v) / (cSpring - cApex);
      hw = halfW * (1 - Math.pow(dy, 1.55));
    }
    const dx = ax - hw;
    const dy2 = v - cBase;
    out[0] = dx > dy2 ? dx : dy2;
    out[1] = x;
    out[2] = hw;
    out[3] = v;
    out[4] = ax / (halfW || 1);
  }

  // --------------------------------------------------------------------------
  // PBR Texture Buffer & Fast Toroidal Stamping Primitives
  // --------------------------------------------------------------------------
  const SIZE = 512;
  const ENV_SIZE = 1024;

  function createBuffer(size) {
    return {
      size,
      albedo: new Uint8ClampedArray(size * size * 4),
      orm: new Uint8ClampedArray(size * size * 4),
      height: new Float32Array(size * size),
      ormWritten: false
    };
  }

  function setPixel(buf, x, y, r, g, b, h, a) {
    const idx = y * buf.size + x;
    const i = idx * 4;
    buf.albedo[i]     = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
    buf.albedo[i + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
    buf.albedo[i + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
    buf.albedo[i + 3] = a === undefined ? 255 : (a <= 0 ? 0 : a >= 1 ? 255 : (a * 255 + 0.5) | 0);
    buf.height[idx] = h <= 0 ? 0 : h >= 1 ? 1 : h;
  }

  function setORM(buf, x, y, ao, rough, height, wetness) {
    const idx = y * buf.size + x;
    const i = idx * 4;
    buf.orm[i]     = ao <= 0 ? 0 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
    buf.orm[i + 1] = rough <= 0 ? 0 : rough >= 1 ? 255 : (rough * 255 + 0.5) | 0;
    buf.orm[i + 2] = height <= 0 ? 0 : height >= 1 ? 255 : (height * 255 + 0.5) | 0;
    const w = wetness || 0;
    buf.orm[i + 3] = w <= 0 ? 0 : w >= 1 ? 255 : (w * 255 + 0.5) | 0;
    buf.ormWritten = true;
  }

  function blendPixel(buf, x, y, r, g, b, h, ao, rough, wet, alpha) {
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

  // Toroidal curved tapered grass/fur/straw blade stamper
  function stampBlade(buf, mask, cx, cy, angle, len, halfW, curve, r0, g0, b0, r1, g1, b1, h0, h1, rough0, rough1, ao0, ao1, wet, shadowAmt) {
    const s = buf.size;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const px = -sa;
    const py = ca;
    const steps = Math.max(4, Math.ceil(len * 1.15));
    const invSteps = 1 / steps;
    const al = buf.albedo;
    const orm = buf.orm;
    const ht = buf.height;

    for (let k = 0; k <= steps; k++) {
      const t = k * invSteps;
      const arch = curve * t * t;
      const bx = cx + ca * (t * len) + px * arch;
      const by = cy + sa * (t * len) + py * arch;
      const hw = halfW * (1.0 - t * 0.84);
      const rCol = (r0 + (r1 - r0) * t) * 255;
      const gCol = (g0 + (g1 - g0) * t) * 255;
      const bCol = (b0 + (b1 - b0) * t) * 255;
      const bh = h0 + (h1 - h0) * t;
      const bAo = (ao0 + (ao1 - ao0) * t) * 255;
      const bR = (rough0 + (rough1 - rough0) * t) * 255;
      const bW = wet * 255;

      // Subtle grounded contact shadow offset beneath blade
      if (shadowAmt > 0 && k < steps) {
        const sx = (Math.round(bx + 0.9)) & mask;
        const sy = (Math.round(by + 1.0)) & mask;
        const si = (sy * s + sx) * 4;
        const sh = 1 - shadowAmt * (1 - t * 0.55);
        al[si] *= sh; al[si + 1] *= sh; al[si + 2] *= sh;
        orm[si] *= (1 - shadowAmt * 0.5);
      }

      const wSpan = hw < 0.7 ? 0 : Math.ceil(hw);
      for (let w = -wSpan; w <= wSpan; w++) {
        const ix = (Math.round(bx + px * w)) & mask;
        const iy = (Math.round(by + py * w)) & mask;
        const idx = iy * s + ix;
        const i = idx * 4;
        // Center ridge of blade is slightly raised & lighter
        const ridge = wSpan === 0 ? 1.0 : clamp(1.0 - Math.abs(w) / (hw + 0.6), 0.25, 1.0);
        const alpha = clamp((0.68 + 0.32 * ridge) * (1.0 - t * 0.14), 0, 1);
        const inv = 1 - alpha;
        const rShade = 0.86 + 0.20 * ridge;
        al[i]     = clamp(al[i] * inv + rCol * rShade * alpha, 0, 255);
        al[i + 1] = clamp(al[i + 1] * inv + gCol * rShade * alpha, 0, 255);
        al[i + 2] = clamp(al[i + 2] * inv + bCol * rShade * alpha, 0, 255);
        al[i + 3] = 255;
        const nh = clamp(ht[idx] * (0.35 + 0.35 * inv) + (bh * (0.8 + 0.2 * ridge)) * (0.65 * alpha), 0, 1);
        ht[idx] = nh;
        orm[i]     = clamp(orm[i] * inv + bAo * (0.82 + 0.18 * ridge) * alpha, 0, 255);
        orm[i + 1] = clamp(orm[i + 1] * inv + bR * alpha, 0, 255);
        orm[i + 2] = (nh * 255 + 0.5) | 0;
        orm[i + 3] = clamp(orm[i + 3] * inv + bW * alpha, 0, 255);
      }
    }
    buf.ormWritten = true;
  }

  // Toroidal irregular rounded pebble / sunken fieldstone stamper
  function stampPebble(buf, mask, cx, cy, rx, ry, angle, cr, cg, cb, baseH, rough, wet, seedP) {
    const s = buf.size;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const bound = Math.ceil(Math.max(rx, ry) * 1.45) + 2;
    const phaseA = seedP * 6.2831;
    const phaseB = (seedP * 17.3) % 6.2831;
    for (let dy = -bound; dy <= bound; dy++) {
      const iy = (Math.round(cy + dy)) & mask;
      for (let dx = -bound; dx <= bound; dx++) {
        const lx = (dx * ca + dy * sa) / rx;
        const ly = (-dx * sa + dy * ca) / ry;
        const ang = Math.atan2(ly, lx);
        const radMod = 1.0 + 0.14 * Math.sin(ang * 3 + phaseA) + 0.08 * Math.cos(ang * 5 + phaseB);
        const d = Math.hypot(lx, ly) / radMod;
        if (d > 1.24) continue;
        const ix = (Math.round(cx + dx)) & mask;
        if (d > 1.0) {
          // Soft sunken rim AO around stone
          const rim = (1.24 - d) / 0.24;
          const idx = iy * s + ix;
          const i = idx * 4;
          const dark = 1.0 - rim * 0.34;
          buf.albedo[i] *= dark;
          buf.albedo[i + 1] *= dark;
          buf.albedo[i + 2] *= dark;
          buf.orm[i] *= (1.0 - rim * 0.38);
          continue;
        }
        const edge = clamp((1.0 - d) / 0.26, 0, 1);
        const dome = Math.sqrt(Math.max(0, 1.0 - d * d * 0.72));
        const micro = (hash2(ix, iy, (seedP * 997) | 0) - 0.5) * 0.07;
        const shade = 0.78 + dome * 0.28 + micro;
        const h = baseH + dome * 0.18;
        const ao = 0.62 + edge * 0.34;
        blendPixel(buf, ix, iy, cr * shade, cg * shade, cb * shade, h, ao, rough - dome * 0.08, wet, edge * 0.94);
      }
    }
  }

  // Toroidal pointed woodland leaf stamper (with subtle shadow & central midrib)
  function stampLeaf(buf, mask, cx, cy, angle, len, wid, r, g, b, hBase, rough, wet) {
    const s = buf.size;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const bound = Math.ceil(len * 0.78) + 2;
    for (let dy = -bound; dy <= bound; dy++) {
      const iy = (Math.round(cy + dy)) & mask;
      for (let dx = -bound; dx <= bound; dx++) {
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        const u = lx / (len * 0.5);
        if (u < -1.08 || u > 1.08) continue;
        // Pointed almond/oak-like leaf silhouette
        const widthAtU = Math.max(0, (1 - u * u)) * (0.85 - u * 0.25) * wid;
        const ady = Math.abs(ly);
        if (ady > widthAtU + 1.1) continue;
        const ix = (Math.round(cx + dx)) & mask;
        if (ady > widthAtU) {
          // Soft leaf cast shadow
          const idx = iy * s + ix;
          const i = idx * 4;
          buf.albedo[i] *= 0.72;
          buf.albedo[i + 1] *= 0.72;
          buf.albedo[i + 2] *= 0.72;
          buf.orm[i] *= 0.68;
          continue;
        }
        const edge = clamp((widthAtU - ady) / Math.max(0.9, widthAtU * 0.35), 0, 1);
        const vein = Math.exp(-Math.pow(ly / 0.85, 2)) * 0.14;
        const tipGrad = 0.86 + (u * 0.5 + 0.5) * 0.22;
        const shade = (0.76 + 0.24 * edge) * tipGrad + vein * 0.4;
        const h = clamp(hBase + 0.08 * edge + (1 - Math.abs(ly) / Math.max(1, widthAtU)) * 0.06 + vein * 0.25, 0, 1);
        const ao = 0.56 + 0.40 * edge;
        blendPixel(buf, ix, iy, r * shade, g * shade, b * shade, h, ao, rough - vein * 0.12, wet, 0.90 * clamp(edge + 0.35, 0, 1));
      }
    }
  }

  function finalizeORM(buf, baseRough) {
    if (buf.ormWritten) return;
    const n = buf.size * buf.size;
    for (let idx = 0; idx < n; idx++) {
      const h = buf.height[idx];
      const ao = clamp(0.42 + h * 0.62, 0.2, 1.0);
      const r = clamp(baseRough + (0.5 - h) * 0.14, 0.08, 0.98);
      const i = idx * 4;
      buf.orm[i]     = Math.round(ao * 255);
      buf.orm[i + 1] = Math.round(r * 255);
      buf.orm[i + 2] = Math.round(h * 255);
      buf.orm[i + 3] = 0;
    }
  }

  // Fast anti-aliased 2px Sobel using power-of-2 bitmasks & row pointers
  function buildNormalData(height, size, strength) {
    const out = new Uint8ClampedArray(size * size * 4);
    if (strength <= 0.001) {
      for (let i = 0; i < out.length; i += 4) {
        out[i] = 128; out[i + 1] = 128; out[i + 2] = 255; out[i + 3] = 255;
      }
      return out;
    }
    const mask = size - 1;
    const isPow2 = (size & mask) === 0;
    const sc = strength * 1.15;

    for (let y = 0; y < size; y++) {
      const rm = (isPow2 ? ((y - 2) & mask) : ((y - 2 + size) % size)) * size;
      const r0 = y * size;
      const rp = (isPow2 ? ((y + 2) & mask) : ((y + 2) % size)) * size;
      const outRow = r0 * 4;

      for (let x = 0; x < size; x++) {
        const xm = isPow2 ? ((x - 2) & mask) : ((x - 2 + size) % size);
        const xp = isPow2 ? ((x + 2) & mask) : ((x + 2) % size);

        const tl = height[rm + xm], t = height[rm + x], tr = height[rm + xp];
        const l  = height[r0 + xm],                     r  = height[r0 + xp];
        const bl = height[rp + xm], b = height[rp + x], br = height[rp + xp];
        const nx0 = -((tr + r + r + br) - (tl + l + l + bl)) * sc;
        const ny0 = -((bl + b + b + br) - (tl + t + t + tr)) * sc;
        const invLen = 1 / Math.sqrt(nx0 * nx0 + ny0 * ny0 + 1.0);
        const i = outRow + x * 4;
        const rx = ((nx0 * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
        const ry = ((ny0 * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
        const rz = ((invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
        out[i]     = rx < 0 ? 0 : rx > 255 ? 255 : rx;
        out[i + 1] = ry < 0 ? 0 : ry > 255 ? 255 : ry;
        out[i + 2] = rz < 0 ? 0 : rz > 255 ? 255 : rz;
        out[i + 3] = 255;
      }
    }
    return out;
  }

  function uploadTexture(gl, data, size, srgb, anisoExt) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (anisoExt) {
      const maxAniso = Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }
    return tex;
  }

  // --------------------------------------------------------------------------
  // Texture Recipes (17 Core + 33 Bespoke D2R Materials = 50 PBR+ORM+Normal)
  // --------------------------------------------------------------------------
  const RECIPES = {
    // 1. HERO 1024: Dense dark-olive D2R meadow turf — layered short under-blades, fine olive-green grass, muted straw tufts, clover, fallen dark oak leaves, muddy soil gaps & morning-dew roughness pools
    grass_town: {
      size: ENV_SIZE,
      normalStrength: 2.05,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const macro = buildFBMField(s, 4, 4, 4, 11);
        const shadeM = buildFBMField(s, 3, 3, 3, 19);
        const clump = buildFBMField(s, 10, 10, 4, 29);
        const dryN = buildFBMField(s, 6, 6, 3, 47);
        const mossN = buildFBMField(s, 9, 9, 3, 73);
        const loam = buildFBMField(s, 28, 28, 3, 109);
        const micro = buildNoise1Field(s, 210, 131);
        const dewN = buildFBMField(s, 8, 8, 3, 137);

        // Layer 0: damp dark loam soil underlay, mossy pockets & dappled shade
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const m = macro[idx], sm = shadeM[idx], c = clump[idx], dr = dryN[idx], mo = mossN[idx], lm = loam[idx], mc = micro[idx];
            const soilPatch = sstep(0.60, 0.78, m + (lm - 0.5) * 0.10);
            const mossPocket = sstep(0.47, 0.28, mo) * (1 - soilPatch * 0.75);
            const dryPatch = sstep(0.54, 0.74, dr) * (1 - soilPatch * 0.85);
            const dapple = 0.74 + sm * 0.46;
            let r = (0.078 + c * 0.050 + (lm - 0.5) * 0.030 + (mc - 0.5) * 0.018) * dapple;
            let g = (0.126 + c * 0.078 + (lm - 0.5) * 0.034 + (mc - 0.5) * 0.022) * dapple;
            let b = (0.050 + c * 0.028 + (lm - 0.5) * 0.014 + (mc - 0.5) * 0.010) * dapple;
            // velvety damp moss pockets
            r = lerp(r, (0.044 + mo * 0.030) * dapple, mossPocket * 0.82);
            g = lerp(g, (0.092 + mo * 0.055) * dapple, mossPocket * 0.82);
            b = lerp(b, (0.036 + mo * 0.018) * dapple, mossPocket * 0.82);
            // muted dry-straw thatch underlayer
            r = lerp(r, (0.185 + lm * 0.050) * (0.85 + sm * 0.25), dryPatch * 0.50);
            g = lerp(g, (0.160 + lm * 0.040) * (0.85 + sm * 0.25), dryPatch * 0.44);
            b = lerp(b, (0.078 + lm * 0.022) * (0.85 + sm * 0.25), dryPatch * 0.34);
            // wet dark humus peeking through thin turf
            r = lerp(r, 0.105 + lm * 0.048 + (mc - 0.5) * 0.026, soilPatch * 0.92);
            g = lerp(g, 0.080 + lm * 0.036 + (mc - 0.5) * 0.020, soilPatch * 0.92);
            b = lerp(b, 0.055 + lm * 0.024 + (mc - 0.5) * 0.014, soilPatch * 0.92);
            const h = clamp(0.18 + c * 0.22 + lm * 0.10 - soilPatch * 0.12 + mossPocket * 0.07, 0.05, 0.62);
            const ao = clamp(0.26 + h * 0.62 - mossPocket * 0.10 + soilPatch * 0.06, 0.18, 0.88);
            const rough = clamp(0.89 + soilPatch * 0.05 - mossPocket * 0.05 + (mc - 0.5) * 0.06, 0.80, 0.95);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, mossPocket * 0.06);
          }
        }

        const rng = makeRng(42071);

        // Layer 1: 46,000 short dark under-blades building a dense turf cushion
        for (let i = 0; i < 46000; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const m = macro[idx];
          if (m > 0.64 && rng() < (m - 0.56) * 4.5) continue;
          const c = clump[idx], sm = shadeM[idx];
          const dapple = 0.78 + sm * 0.38;
          const ang = rng() * Math.PI * 2;
          const len = 3.6 + rng() * 6.4 + (c > 0.55 ? 2.2 : 0);
          const hw = 0.70 + rng() * 0.55;
          const curve = (rng() - 0.5) * len * 0.42;
          const shade = (0.62 + c * 0.52 + rng() * 0.28) * dapple;
          const em = rng() < 0.28 ? 0.012 : 0;
          const r0 = (0.050 - em * 0.5) * shade, g0 = (0.084 + em) * shade, b0 = (0.036 + em * 0.4) * shade;
          const r1 = (0.105 + rng() * 0.038 - em * 0.5) * shade, g1 = (0.160 + rng() * 0.046 + em) * shade, b1 = (0.058 + rng() * 0.020) * shade;
          const hBase = 0.18 + rng() * 0.14;
          const hTip = hBase + 0.22 + rng() * 0.16;
          stampBlade(buf, mask, cx, cy, ang, len, hw, curve, r0, g0, b0, r1, g1, b1, hBase, hTip, 0.92, 0.86 + rng() * 0.06, 0.34 + rng() * 0.14, 0.88, 0.0, 0.10);
        }

        // Layer 2: 34,000 fine olive-green grass blades (main carpet, zero neon green)
        for (let i = 0; i < 34000; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const m = macro[idx];
          if (m > 0.66 && rng() < (m - 0.56) * 4.2) continue;
          const c = clump[idx], dr = dryN[idx];
          const dapple = 0.76 + shadeM[idx] * 0.42;
          const ang = rng() * Math.PI * 2;
          const len = 6.5 + rng() * 11.0 + (c > 0.52 ? 3.0 : 0);
          const hw = 0.80 + rng() * 0.62;
          const curve = (rng() - 0.5) * len * 0.44;
          const dryBlade = rng() < (0.08 + Math.max(0, dr - 0.50) * 0.80);
          let r0, g0, b0, r1, g1, b1;
          if (dryBlade) {
            const k = (0.80 + rng() * 0.32) * dapple;
            r0 = 0.155 * k; g0 = 0.132 * k; b0 = 0.062 * k;
            r1 = 0.300 * k; g1 = 0.250 * k; b1 = 0.112 * k;
          } else {
            const shade = (0.70 + c * 0.44 + rng() * 0.22) * dapple;
            const emeraldShift = rng() < 0.30 ? 0.020 : 0.0;
            r0 = (0.066 - emeraldShift * 0.4) * shade;
            g0 = (0.112 + emeraldShift * 0.6) * shade;
            b0 = (0.045 + emeraldShift * 0.3) * shade;
            r1 = (0.148 + rng() * 0.040 - emeraldShift * 0.5) * shade;
            g1 = (0.222 + rng() * 0.046 + emeraldShift * 0.5) * shade;
            b1 = (0.076 + rng() * 0.024) * shade;
          }
          const hBase = clamp(0.26 + rng() * 0.14, 0, 1);
          const hTip = clamp(hBase + 0.28 + rng() * 0.18, 0, 1);
          const rgh = 0.82 + rng() * 0.11;
          stampBlade(buf, mask, cx, cy, ang, len, hw, curve, r0, g0, b0, r1, g1, b1, hBase, hTip, rgh + 0.04, rgh - 0.03, 0.46, 0.94, 0.0, 0.13);
        }

        // Layer 3: muted dry-straw tufts clustered in sun-dried pockets
        for (let i = 0; i < 120; i++) {
          const tx = rng() * s, ty = rng() * s;
          const tidx = ((ty | 0) & mask) * s + ((tx | 0) & mask);
          if (dryN[tidx] < 0.54 || macro[tidx] > 0.64) continue;
          const blades = 7 + ((rng() * 7) | 0);
          for (let j = 0; j < blades; j++) {
            const k = 0.82 + rng() * 0.30;
            stampBlade(buf, mask, tx + (rng() - 0.5) * 7, ty + (rng() - 0.5) * 7, rng() * Math.PI * 2, 9 + rng() * 11, 0.85, (rng() - 0.5) * 4,
              0.19 * k, 0.155 * k, 0.072 * k, 0.315 * k, 0.262 * k, 0.118 * k, 0.34, 0.80, 0.92, 0.84, 0.48, 0.94, 0.0, 0.11);
          }
        }

        // Layer 4: clover patches & sparse pale clover blossoms
        for (let i = 0; i < 1700; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          if (macro[idx] > 0.62) continue;
          if (mossN[idx] < 0.42 && rng() < 0.45) continue;
          const baseAng = rng() * Math.PI * 2;
          const px = (Math.round(cx)) & mask, py = (Math.round(cy)) & mask;
          const rad = 2 + ((rng() * 2) | 0);
          const cr = (0.060 + rng() * 0.022) * (0.8 + shadeM[idx] * 0.4);
          const cg = (0.142 + rng() * 0.036) * (0.8 + shadeM[idx] * 0.4);
          const cb = (0.070 + rng() * 0.020) * (0.8 + shadeM[idx] * 0.4);
          for (let j = 0; j < 3; j++) {
            const a = baseAng + j * 2.094;
            const lx = (px + Math.cos(a) * (rad + 0.6)) & mask;
            const ly = (py + Math.sin(a) * (rad + 0.6)) & mask;
            for (let oy = -rad; oy <= rad; oy++) {
              for (let ox = -rad; ox <= rad; ox++) {
                const dd = ox * ox + oy * oy;
                if (dd > rad * rad + 0.4) continue;
                const k = 1.0 - 0.20 * (dd / (rad * rad + 1));
                blendPixel(buf, (lx + ox) & mask, (ly + oy) & mask, cr * k, cg * k, cb * k, 0.56, 0.84, 0.86, 0.0, 0.86);
              }
            }
          }
          blendPixel(buf, px, py, cr * 0.55, cg * 0.62, cb * 0.55, 0.46, 0.62, 0.9, 0.0, 0.8);
        }
        // sparse clover blossoms (muted dusty cream-pink, tiny)
        for (let i = 0; i < 130; i++) {
          const cx = (rng() * s) | 0, cy = (rng() * s) | 0;
          const idx = (cy & mask) * s + (cx & mask);
          if (macro[idx] > 0.62) continue;
          const br = 0.52 + rng() * 0.06, bg = 0.46 + rng() * 0.06, bb = 0.40 + rng() * 0.05;
          for (let k = 0; k < 5; k++) {
            const a = k * 1.2566 + rng();
            const bx = (cx + Math.round(Math.cos(a) * 1.6)) & mask;
            const by = (cy + Math.round(Math.sin(a) * 1.6)) & mask;
            blendPixel(buf, bx, by, br, bg, bb, 0.66, 0.86, 0.85, 0.0, 0.78);
            blendPixel(buf, (bx + 1) & mask, by, br * 0.94, bg * 0.94, bb * 0.94, 0.62, 0.84, 0.86, 0.0, 0.7);
          }
          blendPixel(buf, cx & mask, cy & mask, 0.36, 0.29, 0.18, 0.60, 0.74, 0.88, 0.0, 0.8);
        }

        // Layer 5: fallen dark oak leaves (umber, russet-brown, dull olive — half-buried)
        for (let i = 0; i < 440; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          if (macro[idx] > 0.68) continue;
          const ang = rng() * Math.PI * 2;
          const t = rng();
          let lr, lg, lb;
          if (t < 0.45) { lr = 0.145 + rng() * 0.045; lg = 0.092 + rng() * 0.028; lb = 0.042 + rng() * 0.014; }
          else if (t < 0.82) { lr = 0.195 + rng() * 0.048; lg = 0.128 + rng() * 0.032; lb = 0.052 + rng() * 0.016; }
          else { lr = 0.150 + rng() * 0.040; lg = 0.140 + rng() * 0.032; lb = 0.058 + rng() * 0.014; }
          const dim = 0.72 + rng() * 0.36 + shadeM[idx] * 0.20;
          stampLeaf(buf, mask, cx, cy, ang, 9.0 + rng() * 11.0, 3.2 + rng() * 3.4, lr * dim, lg * dim, lb * dim, 0.50 + rng() * 0.08, 0.82 + rng() * 0.10, 0.05);
        }

        // Layer 6: tiny muddy pebbles & dry twig debris pressed into the turf
        for (let i = 0; i < 190; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          if (macro[idx] < 0.54) continue;
          const tone = 0.19 + rng() * 0.10;
          stampPebble(buf, mask, cx, cy, 2.0 + rng() * 2.8, 1.7 + rng() * 2.4, rng() * Math.PI, tone * 1.03, tone * 0.97, tone * 0.88, 0.30, 0.78, 0.08, rng());
        }
        for (let i = 0; i < 620; i++) {
          const k = 0.72 + rng() * 0.42;
          stampBlade(buf, mask, rng() * s, rng() * s, rng() * Math.PI * 2, 4 + rng() * 8, 0.55 + rng() * 0.25, (rng() - 0.5) * 3.0,
            0.090 * k, 0.062 * k, 0.036 * k, 0.165 * k, 0.118 * k, 0.068 * k, 0.38, 0.50, 0.92, 0.86, 0.58, 0.84, 0.0, 0.10);
        }

        // Layer 7: morning dew — pooled micro-sheen that lowers roughness & lifts wetness
        const orm = buf.orm;
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const i = idx * 4;
            // final tonal lift into the target dark-olive meadow range (still deep & saturated, never neon)
            buf.albedo[i] = buf.albedo[i] * 1.20;
            buf.albedo[i + 1] = buf.albedo[i + 1] * 1.22;
            buf.albedo[i + 2] = buf.albedo[i + 2] * 1.28;
            const dew = sstep(0.52, 0.72, dewN[idx]) * (0.35 + 0.65 * sstep(0.46, 0.66, micro[idx]));
            if (dew < 0.01) continue;
            const rOld = orm[i + 1] / 255, wOld = orm[i + 3] / 255;
            orm[i + 1] = clamp(lerp(rOld, 0.48, dew * 0.62), 0.42, 0.96) * 255;
            orm[i + 3] = clamp(wOld + dew * 0.24, 0, 0.30) * 255;
          }
        }
      }
    },

    // 2. HERO 1024: Damp churned wagon-track earth — dark umber mud, worn mossy river cobblestones half-sunk in soil, gravel, grass tufts & deep wet wheel-rut puddles (ORM.a 0.7..0.95)
    dirt_cobble: {
      size: ENV_SIZE,
      normalStrength: 2.45,
      roughness: 0.82,
      metallic: 0.01,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const TAU = Math.PI * 2;
        const macro = buildFBMField(s, 5, 5, 4, 77);
        const mud = buildFBMField(s, 14, 14, 4, 93);
        const grit = buildFBMField(s, 42, 42, 3, 55);
        const gritF = buildFBMField(s, 108, 108, 3, 59);
        const crumb = buildNoise1Field(s, 180, 139);
        const gravel = buildNoise1Field(s, 220, 127);
        const poolN = buildFBMField(s, 4, 4, 3, 191);
        const mossN = buildFBMField(s, 8, 8, 3, 211);
        const cobbleN = buildFBMField(s, 6, 6, 3, 223);
        const rutWarp = buildFBMField(s, 4, 4, 3, 227);

        // Wheel-rut field helper (two meandering ruts running along v, periodic in v)
        function rutAt(px, py) {
          const ix = ((px | 0) & mask), iy = ((py | 0) & mask);
          const idx = iy * s + ix;
          const vv = py / s;
          const sv = Math.sin(vv * TAU) * 0.030 + (rutWarp[idx] - 0.5) * 0.050;
          const cv = Math.cos(vv * TAU) * 0.030;
          const a = Math.exp(-Math.pow((px / s - 0.24 + sv) / 0.060, 2));
          const b = Math.exp(-Math.pow((px / s - 0.76 + cv) / 0.060, 2));
          return clamp((a + b) * (0.62 + macro[idx] * 0.38), 0, 1);
        }

        // ---- Base damp churned earth ----
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const sinV = Math.sin(v * TAU) * 0.030;
          const cosV = Math.cos(v * TAU) * 0.030;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const ma = macro[idx], mu = mud[idx], gr = grit[idx], grF = gritF[idx];
            const cr = crumb[idx], gv = gravel[idx];
            const sv = sinV + (rutWarp[idx] - 0.5) * 0.050;
            const rutA = Math.exp(-Math.pow((u - 0.24 + sv) / 0.060, 2));
            const rutB = Math.exp(-Math.pow((u - 0.76 + cosV) / 0.060, 2));
            const rut = clamp((rutA + rutB) * (0.62 + ma * 0.38), 0, 1);
            const crown = 1 - rut;
            const moss = sstep(0.56, 0.76, mossN[idx]) * (1 - rut * 0.9);
            const damp = sstep(0.40, 0.64, mu) * 0.5 + rut * 0.5;

            // dark umber forest earth with crumbly micro-relief
            let r = 0.138 + ma * 0.078 + mu * 0.050 + (gr - 0.5) * 0.040 + (grF - 0.5) * 0.022 + (cr - 0.5) * 0.050;
            let g = 0.108 + ma * 0.058 + mu * 0.036 + (gr - 0.5) * 0.032 + (grF - 0.5) * 0.018 + (cr - 0.5) * 0.044;
            let b = 0.077 + ma * 0.040 + mu * 0.025 + (gr - 0.5) * 0.026 + (grF - 0.5) * 0.014 + (cr - 0.5) * 0.032;
            // slightly drier pale crown earth on raised ground
            const dryK = crown * sstep(0.46, 0.70, ma) * 0.42;
            r = lerp(r, r * 1.12 + 0.028, dryK);
            g = lerp(g, g * 1.10 + 0.022, dryK);
            b = lerp(b, b * 1.08 + 0.014, dryK);
            // damp moss creeping on the crown
            r = lerp(r, 0.060 + grF * 0.024, moss * 0.62);
            g = lerp(g, 0.100 + grF * 0.036, moss * 0.62);
            b = lerp(b, 0.048 + grF * 0.018, moss * 0.62);
            // wet ruts darken the earth
            const rk = rut * (0.34 + mu * 0.24);
            r *= 1 - rk; g *= 1 - rk * 0.94; b *= 1 - rk * 0.86;
            // fine gravel flecks
            if (gv > 0.90) {
              const gt = (gv - 0.90) * 0.34;
              r += gt; g += gt * 0.92; b += gt * 0.80;
            }

            const h = clamp(0.36 + mu * 0.12 + (gr - 0.5) * 0.07 + (grF - 0.5) * 0.04 + (cr - 0.5) * 0.045 - rut * 0.13 + (gv > 0.9 ? 0.035 : 0) - moss * 0.02, 0.10, 0.64);
            const ao = clamp(0.68 + mu * 0.22 - rut * 0.10 - moss * 0.08, 0.32, 0.94);
            const rough = clamp(lerp(0.90, 0.56, clamp(rut * 0.85 + damp * 0.35, 0, 1)) - (gv > 0.9 ? 0.10 : 0), 0.44, 0.95);
            const wet = clamp(rut * 0.36 + damp * 0.16 + moss * 0.06, 0, 0.58);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }

        // ---- Stamped worn river cobblestones, cobbles, pebbles & gravel ----
        const rng = makeRng(88421);
        // Large river cobbles clustered where cobbleN is high, avoiding rut centers
        for (let i = 0; i < 640; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const rt = rutAt(cx, cy);
          const cluster = cobbleN[idx];
          const rx = 11 + rng() * 15, ry = 8.0 + rng() * 10.5;
          if (cluster < 0.45 || rt > 0.64 + rng() * 0.10) continue;
          const warm = rng();
          const tone = 0.235 + rng() * 0.105 + (cluster - 0.5) * 0.05;
          const ang = (rng() - 0.5) * 0.9;
          stampPebble(buf, mask, cx, cy, rx, ry, ang,
            tone * (1.02 + warm * 0.10), tone * (0.985 + warm * 0.02), tone * (0.93 - warm * 0.08),
            0.44 + rng() * 0.08, 0.70 + rng() * 0.14, 0.10 + rng() * 0.10, rng());
        }
        // Medium worn cobbles & fieldstones
        for (let i = 0; i < 980; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const rt = rutAt(cx, cy);
          const cluster = cobbleN[idx];
          if (cluster < 0.40 || rt > 0.72) continue;
          const rx = 5.5 + rng() * 5.0, ry = 4.2 + rng() * 4.0;
          const warm = rng();
          const tone = 0.205 + rng() * 0.115;
          stampPebble(buf, mask, cx, cy, rx, ry, rng() * Math.PI,
            tone * (1.03 + warm * 0.08), tone * (0.98 + warm * 0.02), tone * (0.92 - warm * 0.06),
            0.40 + rng() * 0.07, 0.72 + rng() * 0.15, 0.10 + rng() * 0.10, rng());
        }
        // Embedded small pebbles & angular gravel (everywhere, thinning in wet rut centers)
        for (let i = 0; i < 3200; i++) {
          const cx = rng() * s, cy = rng() * s;
          const rt = rutAt(cx, cy);
          if (rt > 0.80 && rng() < 0.55) continue;
          const rx = 1.6 + rng() * 2.6, ry = 1.3 + rng() * 2.2;
          const warm = rng();
          const tone = 0.205 + rng() * 0.13;
          stampPebble(buf, mask, cx, cy, rx, ry, rng() * Math.PI,
            tone * (1.03 + warm * 0.08), tone * (0.97 + warm * 0.02), tone * (0.90 - warm * 0.05),
            0.35 + rng() * 0.07, 0.74 + rng() * 0.14, 0.12 + rng() * 0.10, rng());
        }
        // Fallen dead autumn leaves pressed into the mud
        for (let i = 0; i < 190; i++) {
          const cx = rng() * s, cy = rng() * s;
          if (rutAt(cx, cy) > 0.5) continue;
          const russet = rng();
          const dim = 0.78 + rng() * 0.34;
          const lr = (0.21 + russet * 0.08) * dim, lg = (0.125 + russet * 0.05) * dim, lb = (0.062 + russet * 0.022) * dim;
          stampLeaf(buf, mask, cx, cy, rng() * Math.PI * 2, 6.5 + rng() * 6.5, 2.7 + rng() * 2.2, lr, lg, lb, 0.42 + rng() * 0.05, 0.80 + rng() * 0.12, 0.14);
        }
        // Tufted olive grass & weeds on the mossy crown / cobble gaps
        for (let i = 0; i < 760; i++) {
          const cx = rng() * s, cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const rt = rutAt(cx, cy);
          if (rt > 0.38) continue;
          if (mossN[idx] < 0.50 && cobbleN[idx] > 0.55) continue;
          const hw = 0.66 + rng() * 0.42;
          const len = 5 + rng() * 8;
          const shade = 0.80 + rng() * 0.34;
          const em = rng() < 0.3 ? 0.02 : 0;
          stampBlade(buf, mask, cx, cy, rng() * Math.PI * 2, len, hw, (rng() - 0.5) * 3.2,
            (0.072 - em) * shade, (0.112 + em) * shade, (0.048 + em * 0.4) * shade,
            (0.142 + rng() * 0.036 - em) * shade, (0.200 + rng() * 0.040 + em) * shade, (0.074 + rng() * 0.020) * shade,
            0.44, 0.66, 0.88, 0.84, 0.54, 0.90, 0.04, 0.10);
        }
        // Dry twigs & straw debris
        for (let i = 0; i < 420; i++) {
          const cx = rng() * s, cy = rng() * s;
          const rt = rutAt(cx, cy);
          const k = 0.72 + rng() * 0.42;
          const hw = rt > 0.55 ? 0.52 : 0.66;
          stampBlade(buf, mask, cx, cy, rng() * Math.PI * 2, rt > 0.55 ? 4 + rng() * 5 : 6 + rng() * 10, hw, (rng() - 0.5) * 3.4,
            0.115 * k, 0.082 * k, 0.050 * k, 0.200 * k, 0.148 * k, 0.088 * k, 0.40, 0.54, 0.90, 0.86, 0.56, 0.86, 0.06, 0.10);
        }

        // ---- Final pass: creeping moss on cobble tops + wet rut darkening + deep glistening puddles ----
        const al = buf.albedo, orm = buf.orm, ht = buf.height;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const sinV = Math.sin(v * TAU) * 0.030;
          const cosV = Math.cos(v * TAU) * 0.030;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const i = idx * 4;
            const ma = macro[idx], mu = mud[idx], grF = gritF[idx], cr = crumb[idx];
            const sv = sinV + (rutWarp[idx] - 0.5) * 0.050;
            const rutA = Math.exp(-Math.pow((u - 0.24 + sv) / 0.060, 2));
            const rutB = Math.exp(-Math.pow((u - 0.76 + cosV) / 0.060, 2));
            const rut = clamp((rutA + rutB) * (0.62 + ma * 0.38), 0, 1);
            let hNow = ht[idx];

            // moss creeping over the tops of river cobbles in damp patches
            const stoneTop = sstep(0.535, 0.615, hNow);
            const mossOn = sstep(0.58, 0.74, mossN[idx] + (cr - 0.5) * 0.10) * stoneTop * (1 - rut * 0.95);
            if (mossOn > 0.01) {
              const mk = clamp(mossOn * 0.78, 0, 0.9);
              al[i] = lerp(al[i], (0.058 + grF * 0.030) * 255, mk);
              al[i + 1] = lerp(al[i + 1], (0.104 + grF * 0.042) * 255, mk);
              al[i + 2] = lerp(al[i + 2], (0.046 + grF * 0.020) * 255, mk);
              hNow += mossOn * 0.014;
              orm[i + 1] = lerp(orm[i + 1], 0.93 * 255, mk);
              orm[i + 3] = clamp(orm[i + 3] + mossOn * 22, 0, 255);
            }

            const rutWet = sstep(0.24, 0.70, rut);
            // pooled water in low wheel ruts (crisp mask from basin field)
            const pd = clamp(sstep(0.555, 0.660, poolN[idx] + rut * 0.17 + (mu - 0.5) * 0.10) * rutWet, 0, 1);

            // damp base sheen everywhere
            let wetNow = orm[i + 3] / 255;
            let roughNow = orm[i + 1] / 255;
            const dampBase = 0.06 + 0.10 * sstep(0.40, 0.66, mu);
            let wet = Math.max(wetNow * 0.82, dampBase);
            wet = lerp(wet, 0.68 + 0.24 * sstep(0.25, 0.85, rut), rutWet);
            wet = lerp(wet, 0.70 + 0.25 * pd, pd);

            if (rutWet > 0.002) {
              // saturated dark rut earth
              const dk = 1 - rutWet * 0.24;
              al[i] *= dk; al[i + 1] *= dk; al[i + 2] *= dk;
              hNow = lerp(hNow, hNow * 0.93, rutWet);
              roughNow = lerp(roughNow, 0.40, rutWet * (1 - pd));
            }
            if (pd > 0.002) {
              // pooled water: flat surface, dark muddy water tint, wet clearcoat
              const wH = 0.228 + (grF - 0.5) * 0.010;
              hNow = lerp(hNow, wH, pd * 0.92);
              al[i] = lerp(al[i], 47, pd * 0.44);
              al[i + 1] = lerp(al[i + 1], 43, pd * 0.44);
              al[i + 2] = lerp(al[i + 2], 38, pd * 0.42);
              roughNow = lerp(roughNow, 0.095 + grF * 0.045, pd);
              orm[i] = lerp(orm[i] / 255, 0.90, pd * 0.65) * 255;
            }

            ht[idx] = clamp(hNow, 0.05, 0.98);
            orm[i + 1] = clamp(roughNow, 0.08, 0.96) * 255;
            orm[i + 2] = ht[idx] * 255;
            orm[i + 3] = clamp(wet, 0, 0.95) * 255;
          }
        }
      }
    },

    // 3. UPGRADED (Pass 2): Eroded irregular medieval dark stonework with missing mortar, soot & damp streaks
    stone_wall: {
      size: ENV_SIZE,
      normalStrength: 2.25,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(7, 4, 101);
        const warpU = buildFBMField(s, 7, 7, 3, 113);
        const warpV = buildFBMField(s, 7, 7, 3, 127);
        const chip = buildFBMField(s, 18, 18, 4, 297);
        const grit = buildFBMField(s, 28, 28, 4, 131);
        const macro = buildFBMField(s, 5, 5, 3, 149);
        const soot = buildFBMField(s, 4, 4, 3, 157);
        const streak = buildFBMField(s, 14, 3, 3, 173);
        const erode = buildFBMField(s, 9, 9, 3, 181);
        const micro = buildNoise1Field(s, 128, 193);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            // Multi-scale warp breaks up clean repeating brick rectangles
            const wu = (u + (warpU[idx] - 0.5) * 0.042 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.032 + 1) % 1;
            const sl = evalSlabFast(tbl, wu, wv, 0.017, chip[idx]);
            const gr = grit[idx];
            const ma = macro[idx];
            const st = streak[idx];
            const mc = micro[idx];
            // Eroded missing mortar pockets & chipped stone corners
            const pocket = smooth(clamp((0.36 - erode[idx]) / 0.16, 0, 1)) * smooth(clamp((0.68 - sl.inside) / 0.45, 0, 1));
            const inside = clamp(sl.inside * (1.0 - pocket * 0.90), 0, 1);
            const bev = Math.pow(sl.bevel, 0.42);
            const dampStreak = smooth(clamp((st - 0.48) / 0.28, 0, 1));
            const sootPatch = smooth(clamp((soot[idx] - 0.54) / 0.28, 0, 1)) * 0.52;
            const moss = clamp(
              (1.0 - inside * 0.72) * smooth(clamp((ma - 0.46) / 0.24, 0, 1)) +
              dampStreak * smooth(clamp((ma - 0.58) / 0.22, 0, 1)) * 0.45, 0, 1
            );

            // Deep dark eroded mortar cavities
            let r = 0.032 + gr * 0.022;
            let g = 0.031 + gr * 0.020;
            let b = 0.029 + gr * 0.018;

            const warm = hash2(sl.col, sl.row, 163) - 0.5;
            const tone = 0.16 + sl.id * 0.15 + (gr - 0.5) * 0.11 - dampStreak * 0.055 + (mc - 0.5) * 0.04;
            const bm = 0.62 + bev * 0.42;
            r = lerp(r, tone * (1.02 + warm * 0.14) * bm, inside);
            g = lerp(g, tone * (0.98 + warm * 0.06) * bm, inside);
            b = lerp(b, tone * (0.93 - warm * 0.08) * bm, inside);

            // Soot stains & damp vertical water streaks
            r *= (1 - sootPatch) * (1 - dampStreak * 0.28);
            g *= (1 - sootPatch * 0.96) * (1 - dampStreak * 0.26);
            b *= (1 - sootPatch * 0.92) * (1 - dampStreak * 0.22);

            // Dark mossy crevices
            r = lerp(r, 0.055 + gr * 0.022, moss * 0.76);
            g = lerp(g, 0.118 + gr * 0.038, moss * 0.76);
            b = lerp(b, 0.048 + gr * 0.018, moss * 0.76);

            const h = clamp(lerp(0.03, 0.50 + bev * 0.24 + gr * 0.20 + (mc - 0.5) * 0.06, inside) - pocket * 0.18, 0.02, 1.0);
            const ao = clamp(lerp(0.12, 0.74 + bev * 0.24 - sootPatch * 0.22 - dampStreak * 0.12, inside), 0.10, 1.0);
            const rough = clamp(0.88 - dampStreak * 0.26 + (1 - inside) * 0.08 + (mc - 0.5) * 0.08, 0.56, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, dampStreak * 0.40);
          }
        }
      }
    },

    // 4. HERO 1024: Sunken cathedral flagstones — irregular cold blue-grey gothic slabs, split flags, chipped bevels, hairline fractures, lichen, dried blood & crisp glistening rain pools
    flagstone_cathedral: {
      size: ENV_SIZE,
      normalStrength: 2.55,
      roughness: 0.56,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 4, 4, 4, 2301);
        const warpV = buildFBMField(s, 4, 4, 4, 2311);
        const chip = buildFBMField(s, 17, 17, 4, 2327);
        const chipFine = buildFBMField(s, 60, 60, 3, 2333);
        const grit = buildFBMField(s, 38, 38, 4, 2339);
        const strata = buildFBMField(s, 5, 24, 4, 2347);
        const crackN = buildFBMField(s, 11, 11, 4, 2351);
        const crackM = buildFBMField(s, 26, 26, 3, 2357);
        const crackSel = buildFBMField(s, 6, 6, 3, 2361);
        const poolN = buildFBMField(s, 3, 3, 4, 2371);
        const dampN = buildFBMField(s, 6, 6, 3, 2377);
        const lichenN = buildFBMField(s, 15, 15, 4, 2381);
        const bloodN = buildFBMField(s, 5, 5, 4, 2389);
        const grimeN = buildFBMField(s, 13, 13, 4, 2393);
        const dustN = buildFBMField(s, 20, 20, 3, 2397);
        const mossN = buildFBMField(s, 9, 9, 3, 2399);
        const pitN = buildNoise1Field(s, 160, 2411);
        const pitN2 = buildNoise1Field(s, 70, 2417);

        // Irregular gothic flagstones: big Voronoi flags (cells 5), selectively split into smaller slabs (cells 7), fine fracture web (cells 17)
        const vorA = buildVoronoiField(s, 5, 2421, 0.90);
        const vorB = buildVoronoiField(s, 7, 2437, 0.86);
        const vorC = buildVoronoiField(s, 17, 2441, 0.90);
        const edgeA = vorA.edge, idA = vorA.id;
        const edgeB = vorB.edge, idB = vorB.id;
        const edgeC = vorC.edge;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wU = (u + (warpU[idx] - 0.5) * 0.060 + 1) % 1;
            const wV = (v + (warpV[idx] - 0.5) * 0.060 + 1) % 1;
            const wi = (((wV * s) | 0) & (s - 1)) * s + (((wU * s) | 0) & (s - 1));
            const ch = chip[idx], chF = chipFine[idx];
            const gr = grit[idx], st = strata[idx];
            const sidA = idA[wi], sidB = idB[wi];
            const splitOn = hash2((sidA * 12289) | 0, 3, 2447) > 0.72;
            const eA = edgeA[wi] + (ch - 0.5) * 0.032 + (chF - 0.5) * 0.012;
            const eB = edgeB[wi] + (chF - 0.5) * 0.016 + (ch - 0.5) * 0.010;
            const eMin = splitOn ? Math.min(eA, eB * 1.20) : eA;

            // Chipped / spalled rims & corners
            const chipPocket = sstep(0.36, 0.20, ch) * (1 - sstep(0.04, 0.17, eMin));
            const inside = sstep(0.018, 0.060, eA) * (splitOn ? sstep(0.014, 0.044, eB) : 1) * (1 - chipPocket * 0.85);
            const bevel = sstep(0.018, 0.125, eMin) * (1 - chipPocket * 0.5);
            const lip = sstep(0.048, 0.085, eMin) * (1 - sstep(0.085, 0.17, eMin));
            const sid = splitOn ? sidB : sidA;
            const sidQ = (sid * 16381) | 0;

            // Multi-scale fracture cracks: polygonal web + hairline fissures
            const sel = crackSel[idx];
            const crackPoly = sstep(0.014, 0.002, edgeC[wi] + (chF - 0.5) * 0.012) * sstep(0.46, 0.64, hash2(sidQ, 5, 2459)) * inside;
            const crackC = sstep(0.0095, 0.0012, Math.abs(crackN[idx] - 0.5)) * sstep(0.42, 0.64, sel) * inside;
            const crackD = sstep(0.0065, 0.0010, Math.abs(crackM[idx] - 0.5)) * sstep(0.58, 0.74, sel) * inside;
            const crack = clamp(Math.max(crackPoly * 0.9, crackC * 0.88, crackD * 0.70), 0, 1);

            // Cold blue-grey slate / limestone body with per-slab hue & strata
            const hue = hash2(sidQ, 13, 2467) - 0.5;
            let base = 0.206 + sid * 0.074 + (gr - 0.5) * 0.054 + (st - 0.5) * 0.032;
            base *= 0.935 + 0.065 * bevel + 0.040 * lip;
            const pit = sstep(0.86, 0.98, pitN[idx]) * 0.7 + sstep(0.88, 0.99, pitN2[idx]) * 0.5;
            const vein = sstep(0.80, 0.93, st) * 0.042;
            let sr = base * (0.925 + hue * 0.10) + vein;
            let sg = base * (0.995 + hue * 0.03) + vein;
            let sb = base * (1.135 - hue * 0.12) + vein * 1.10;

            // Gritty dark lime mortar in joints
            const mortarTone = 0.046 + gr * 0.022 + sstep(0.55, 0.80, dustN[idx]) * 0.034;
            let r = mortarTone * 0.96, g = mortarTone * 0.99, b = mortarTone * 1.07;

            r = lerp(r, sr, inside);
            g = lerp(g, sg, inside);
            b = lerp(b, sb, inside);

            const ck = 1 - crack * 0.62;
            r *= ck; g *= ck; b *= ck;
            const pk = 1 - pit * 0.34;
            r *= pk; g *= pk; b *= pk;

            // Grime, soot & dried dark bloodstains soaked into stone
            const grime = sstep(0.55, 0.80, grimeN[idx]);
            const gk = grime * (0.24 + 0.30 * (1 - inside));
            r = lerp(r, r * 0.70, gk); g = lerp(g, g * 0.69, gk); b = lerp(b, b * 0.66, gk);
            const bRaw = bloodN[idx];
            const bCore = sstep(0.645, 0.695, bRaw) * (1 - sstep(0.715, 0.775, bRaw)) * (0.55 + 0.45 * inside);
            const bRing = sstep(0.009, 0.0, Math.abs(bRaw - 0.702)) * 0.16 * (0.4 + 0.6 * inside);
            const bAmt = clamp(bCore * 0.62 + bRing, 0, 1);
            r = lerp(r, r * 0.62 + 0.020, bAmt);
            g = lerp(g, g * 0.52 + 0.010, bAmt);
            b = lerp(b, b * 0.48 + 0.008, bAmt);

            // Pale sage-grey lichen crusts on exposed slab tops
            const lich = sstep(0.70, 0.80, lichenN[idx]) * inside * (1 - bevel * 0.6);
            r = lerp(r, 0.300, lich * 0.42); g = lerp(g, 0.332, lich * 0.42); b = lerp(b, 0.300, lich * 0.42);

            // Dark olive moss tucked ONLY into joints & cracks
            const crev = clamp((1 - inside) + crack * 0.8, 0, 1);
            const mossC = clamp(sstep(0.48, 0.68, mossN[idx]) * crev, 0, 1) * 0.62;
            r = lerp(r, 0.058 + gr * 0.020, mossC);
            g = lerp(g, 0.090 + gr * 0.028, mossC);
            b = lerp(b, 0.044 + gr * 0.014, mossC);

            // Rainwater pools in low basins (crisp, high-contrast mask)
            const basin = 0.405 - poolN[idx] + (sid - 0.5) * 0.035 * inside;
            const puddle = clamp(sstep(0.010, 0.055, basin) * (0.86 + 0.14 * (1 - inside)), 0, 1);
            r = lerp(r, 0.072, puddle * 0.38); g = lerp(g, 0.084, puddle * 0.38); b = lerp(b, 0.104, puddle * 0.38);
            const ps = 1 - puddle * 0.50;
            r *= ps; g *= ps; b *= ps;

            // ---- Height ----
            let hStone = 0.600 + (sid - 0.5) * 0.10 + (gr - 0.5) * 0.10 + (st - 0.5) * 0.06 + lip * 0.032;
            hStone += bevel * 0.18 - 0.09;
            hStone -= pit * 0.09 + crack * 0.22;
            const hMortar = 0.05 + gr * 0.06 + (chF - 0.5) * 0.025;
            let h = lerp(hMortar, hStone, inside);
            h = lerp(h, 0.600 + (gr - 0.5) * 0.008, puddle * 0.90);
            h = clamp(h, 0.02, 0.98);

            // ---- ORM ----
            let ao = lerp(0.15, 0.82 + bevel * 0.14 + lip * 0.05 - crack * 0.48 - pit * 0.22, inside);
            ao = lerp(ao, 0.95, puddle * 0.55);
            ao = clamp(ao - grime * 0.05, 0.10, 1.0);

            const damp = sstep(0.36, 0.70, dampN[idx]);
            let rough = lerp(0.91, 0.56 + (gr - 0.5) * 0.16 - lip * 0.12 + (st - 0.5) * 0.08, inside);
            rough += crack * 0.12 + lich * 0.14 + grime * 0.08;
            rough = lerp(rough, 0.07 + gr * 0.03, puddle);
            rough = clamp(rough, 0.055, 0.96);

            // Wetness: gentle damp sheen on raised faces (0.12..0.24), 0.55..0.95 in pooled basins
            let wet = lerp((1 - inside) * (0.36 + damp * 0.12), 0.12 + damp * 0.12, inside);
            wet = lerp(wet, 0.58 + puddle * 0.37, puddle);
            wet = clamp(wet, 0, 0.95);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 5. HERO 1024: Worn woven crimson damask cathedral rug — rich oxblood wool pile, intricate dark wine brocade medallions, interlaced tarnished antique-gold braid border, frayed hemp threads, ash & dried blood smudges
    crimson_carpet: {
      size: ENV_SIZE,
      normalStrength: 1.95,
      roughness: 0.90,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const weaveN = buildFBMField(s, 6, 6, 4, 8101);      // yarn slub / dye variation
        const wearN = buildFBMField(s, 7, 7, 4, 8111);       // worn foot-traffic patches
        const grimeN = buildFBMField(s, 10, 10, 4, 8121);    // soot, ash & grime smudges
        const bloodN = buildFBMField(s, 6, 6, 3, 8133);      // dried dark blood stains
        const yarnN = buildNoise1Field(s, 300, 8141);        // fine yarn fuzz / twist
        const THREADS = 320;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const fy = v * THREADS;
          const iy = Math.floor(fy);
          const ry = Math.sin((fy - iy) * Math.PI);
          const weftR = Math.pow(ry > 0 ? ry : 0, 0.72);
          const dvT = v, dvB = 1 - v;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const fx = u * THREADS;
            const ix = Math.floor(fx);
            const rx = Math.sin((fx - ix) * Math.PI);
            const warpR = Math.pow(rx > 0 ? rx : 0, 0.72);
            const iyW = ((iy % THREADS) + THREADS) % THREADS;
            const ixW = ((ix % THREADS) + THREADS) % THREADS;
            const over = ((ix + iy) & 1) === 0;
            const tVar = hash2(ixW, iyW, 8105);
            const hYarn = (over ? warpR : weftR) * (0.82 + 0.18 * tVar);
            const slub = weaveN[idx];
            const yn = yarnN[idx];
            const wear = sstep(0.54, 0.80, wearN[idx]);
            const grime = sstep(0.58, 0.82, grimeN[idx]);
            const bloodRaw = bloodN[idx];
            const blood = sstep(0.63, 0.72, bloodRaw) * (1 - sstep(0.78, 0.86, bloodRaw)) * (0.65 + 0.35 * wear);

            // Nearest rug border edge (frame repeats with tile)
            const duL = u, duR = 1 - u;
            const bDist = Math.min(duL, duR, dvT, dvB);
            const isSide = bDist === duL || bDist === duR;
            const along = isSide ? v : u;
            const field = sstep(0.084, 0.092, bDist);

            // ---- Damask medallion motif (2x2 lattice in the inner field) ----
            let damask = 0, diaper = 0;
            if (field > 0.001) {
              const fu = (u - 0.09) / 0.82;
              const fv = (v - 0.09) / 0.82;
              const cu = fu * 2, cv = fv * 2;
              const tu = cu - Math.floor(cu) - 0.5;
              const tv = cv - Math.floor(cv) - 0.5;
              const rad = Math.sqrt(tu * tu + tv * tv);
              const ang = Math.atan2(tv, tu);
              // 8-petal central rosette + core boss
              const rosette = Math.abs(rad - (0.152 + 0.034 * Math.cos(ang * 8)));
              const rose = sstep(0.021, 0.008, rosette);
              const core = sstep(0.050, 0.038, rad);
              // outer palmette scroll ring
              const ringO = Math.abs(rad - (0.285 + 0.022 * Math.cos(ang * 4) + 0.012 * Math.cos(ang * 8)));
              const outer = sstep(0.019, 0.007, ringO) * sstep(0.40, 0.34, rad);
              // diamond ogee frame
              const dia = Math.abs((Math.abs(tu) + Math.abs(tv)) * 0.7071 - 0.365);
              const frame = sstep(0.018, 0.007, dia) * sstep(0.50, 0.46, rad);
              // corner quatrefoil spandrels
              const qx = 0.5 - Math.abs(tu), qy = 0.5 - Math.abs(tv);
              const qr = Math.sqrt(qx * qx + qy * qy);
              const qa = Math.atan2(qy, qx);
              const qf = Math.abs(qr - (0.078 + 0.026 * Math.cos(qa * 4)));
              const spandrel = sstep(0.018, 0.007, qf) * sstep(0.16, 0.13, qr);
              // tiny connecting buds between medallions
              const bud = sstep(0.030, 0.016, Math.sqrt((Math.abs(tu) - 0.5) * (Math.abs(tu) - 0.5) + tv * tv)) * (1 - sstep(0.035, 0.06, rad));
              damask = clamp(Math.max(rose, core * 0.8, outer, frame * 0.92, spandrel * 0.86, bud * 0.75), 0, 1) * field;
              // subtle brocade diaper pin-dots across the ground
              const du2 = ((u - 0.09) / 0.82) * 14, dv2 = ((v - 0.09) / 0.82) * 14;
              const px2 = du2 - Math.floor(du2) - 0.5, py2 = dv2 - Math.floor(dv2) - 0.5;
              diaper = sstep(0.135, 0.075, Math.sqrt(px2 * px2 + py2 * py2)) * field * (1 - damask * 0.6);
            }

            // ---- Rich oxblood wool ground (0.18..0.34 red, deep blood shadows) ----
            const weaveK = 0.84 + 0.30 * hYarn + (slub - 0.5) * 0.24 + (yn - 0.5) * 0.13;
            let r = (0.178 + 0.118 * hYarn) * weaveK * (0.92 + 0.16 * tVar);
            let g = (0.023 + 0.017 * hYarn) * weaveK + (yn - 0.5) * 0.006;
            let b = (0.027 + 0.016 * hYarn) * weaveK + (yn - 0.5) * 0.006;

            // subtle darker damask-ground pin dots
            r = lerp(r, r * 0.72, diaper * 0.55); g = lerp(g, g * 0.80, diaper * 0.55); b = lerp(b, b * 0.84, diaper * 0.55);

            // ---- Dark wine brocade medallions (silky, darker, raised pile) ----
            if (damask > 0.001) {
              const br = (0.092 + 0.080 * hYarn) * weaveK * (0.90 + 0.20 * slub);
              const bg = (0.015 + 0.012 * hYarn) * weaveK;
              const bb = (0.019 + 0.013 * hYarn) * weaveK;
              r = lerp(r, br, damask * 0.86);
              g = lerp(g, bg, damask * 0.86);
              b = lerp(b, bb, damask * 0.86);
            }

            // ---- Deep wine binding band around the border ----
            const bind = sstep(0.059, 0.065, bDist) * sstep(0.089, 0.082, bDist);
            if (bind > 0.001) {
              const cord = 0.5 + 0.5 * Math.cos((bDist - 0.060) * Math.PI * 2 * 100 + along * Math.PI * 2 * 4);
              const bk = 0.82 + 0.28 * cord + (slub - 0.5) * 0.16;
              r = lerp(r, 0.088 * bk, bind * 0.88);
              g = lerp(g, 0.017 * bk, bind * 0.88);
              b = lerp(b, 0.020 * bk, bind * 0.88);
            }

            // ---- Tarnished antique-gold guard lines & interlaced braid rope ----
            const guard = Math.max(
              sstep(0.0055, 0.0020, Math.abs(bDist - 0.0075)),
              sstep(0.0055, 0.0020, Math.abs(bDist - 0.0555))
            );
            const braidZone = sstep(0.054, 0.049, bDist) * sstep(0.010, 0.015, bDist);
            let braidM = 0, braidDome = 0;
            if (braidZone > 0.001) {
              const bn = (bDist - 0.013) / 0.040;
              const sw = 0.5 + 0.5 * Math.sin(along * Math.PI * 2 * 22);
              const p1 = 0.14 + 0.72 * sw;
              const p2 = 0.14 + 0.72 * (1 - sw);
              const d1 = Math.abs(bn - p1), d2 = Math.abs(bn - p2);
              const sA = sstep(0.21, 0.07, d1), sB = sstep(0.21, 0.07, d2);
              braidM = Math.max(sA, sB) * braidZone;
              const dm = sA > sB ? d1 : d2;
              braidDome = Math.sqrt(Math.max(0, 1 - (dm / 0.21) * (dm / 0.21))) * braidZone;
            }
            // deep shadow in braid recesses
            const braidBg = braidZone * (1 - braidM);
            r = lerp(r, 0.060, braidBg * 0.70); g = lerp(g, 0.014, braidBg * 0.70); b = lerp(b, 0.016, braidBg * 0.70);
            const tarnish = 0.62 + 0.38 * (1 - grime) * (0.72 + 0.28 * slub);
            const gs = 0.50 + 0.50 * braidDome;
            const goldR = (0.47 * gs + 0.075) * tarnish;
            const goldG = (0.345 * gs + 0.052) * tarnish;
            const goldB = (0.135 * gs + 0.020) * tarnish;
            const goldM = clamp(Math.max(braidM, guard * 0.92), 0, 1);
            if (goldM > 0.001) {
              const gk = guard > braidM ? 0.84 : 1.0;
              r = lerp(r, goldR * gk, goldM);
              g = lerp(g, goldG * gk, goldM);
              b = lerp(b, goldB * gk, goldM);
            }

            // ---- Worn foot-traffic piles, frayed hemp threads, soot/ash & dried blood smudges ----
            const dusty = wear * 0.48;
            r = lerp(r, r * 0.86 + 0.036, dusty); g = lerp(g, g * 0.86 + 0.030, dusty); b = lerp(b, b * 0.86 + 0.025, dusty);
            r = lerp(r, 0.052, grime * 0.62); g = lerp(g, 0.046, grime * 0.62); b = lerp(b, 0.042, grime * 0.62);
            r = lerp(r, 0.058, blood * 0.72); g = lerp(g, 0.016, blood * 0.76); b = lerp(b, 0.014, blood * 0.76);
            // frayed fibres peek out in worn patches (dull hemp / raw warp, never bright)
            const fray = sstep(0.50, 0.78, wearN[idx]) * (0.55 + 0.45 * slub) * sstep(0.80, 0.94, yn) * (1 - goldM * 0.8) * (1 - grime * 0.5);
            const frayK = clamp(fray * 0.80, 0, 1);
            r = lerp(r, 0.315 + 0.06 * hYarn, frayK); g = lerp(g, 0.255 + 0.05 * hYarn, frayK); b = lerp(b, 0.175 + 0.04 * hYarn, frayK);

            // ---- Height / ORM ----
            let h = 0.34 + 0.36 * hYarn + (slub - 0.5) * 0.10 - wear * 0.07;
            h = lerp(h, 0.42 + 0.34 * hYarn + 0.07 * slub, damask * 0.86);
            h += diaper * 0.035 - frayK * 0.06 + guard * 0.10;
            h = lerp(h, 0.50 + 0.36 * braidDome, braidM);
            h = clamp(h - grime * 0.04, 0.05, 0.98);

            let ao = 0.58 + 0.34 * hYarn + damask * 0.06 - grime * 0.10 - wear * 0.04;
            ao = lerp(ao, 0.56 + 0.38 * braidDome, goldM);
            ao = clamp(ao, 0.24, 1.0);

            let rough = 0.92 - hYarn * 0.06 - damask * 0.17 + grime * 0.06 + wear * 0.035 + frayK * 0.04;
            rough = lerp(rough, 0.47 + grime * 0.16 + (1 - braidDome) * 0.10, goldM);
            rough = clamp(rough, 0.42, 0.97);

            const wet = clamp(blood * 0.26 + grime * 0.05, 0, 0.32);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 6. HERO 1024: Weathered Gothic cathedral masonry — warped pale limestone & cool slate ashlar, carved pointed blind arcade, fluted colonnettes, rubble-recessed bays, water-drip stains, rising damp soot & chipped lime mortar
    cathedral_wall: {
      size: ENV_SIZE,
      normalStrength: 2.25,
      roughness: 0.80,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(7, 4, 3301);
        const warpU = buildFBMField(s, 6, 6, 3, 3313);
        const warpV = buildFBMField(s, 6, 6, 3, 3319);
        const chip = buildFBMField(s, 18, 18, 4, 3613);
        const grit = buildFBMField(s, 28, 28, 4, 3327);
        const gritF = buildFBMField(s, 92, 92, 3, 3329);
        const speck = buildNoise1Field(s, 170, 3331);
        const gritPix = buildNoise1Field(s, 300, 3373);
        const erode = buildFBMField(s, 10, 10, 3, 3337);
        const crackN = buildFBMField(s, 15, 15, 3, 3339);
        const drip = buildFBMField(s, 10, 2, 4, 3347);       // long vertical water-drip runs
        const dripFine = buildFBMField(s, 34, 4, 3, 3349);
        const sootN = buildFBMField(s, 5, 5, 3, 3359);
        const mossN = buildFBMField(s, 9, 9, 3, 3361);
        const mossF = buildFBMField(s, 26, 26, 2, 3363);
        const dampN = buildFBMField(s, 6, 6, 3, 3371);
        const sl = new Float32Array(8);
        const arc = new Float32Array(5);

        // Irregular dark rubble filling the recessed arcade bays
        const vorRec = buildVoronoiField(s, 24, 3343, 0.92);

        // Arcade geometry: 2 grand pointed bays per tile
        const ARCH_N = 2, ARCH_APEX = 0.296, ARCH_SPRING = 0.418, ARCH_BASE = 0.590;
        const ARCH_W = 0.335, RING_W = 0.066, CORN_V = 0.236, SILL_V = ARCH_BASE + 0.034;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const sootBaseV = sstep(0.58, 1.0, v);
          const underCornV = sstep(CORN_V + 0.020, CORN_V + 0.030, v) * (1 - sstep(CORN_V + 0.050, CORN_V + 0.080, v));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.040 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.032 + 1) % 1;
            evalSlabInto(tbl, wu, wv, 0.0145, chip[idx], sl);
            evalGothicArcade(u, v, ARCH_N, ARCH_APEX, ARCH_SPRING, ARCH_BASE, ARCH_W, arc);
            const sd = arc[0], bx = arc[1];
            const abx = bx < 0 ? -bx : bx;
            const gr = grit[idx], grF = gritF[idx], spk = speck[idx], gPix = gritPix[idx], ch = chip[idx];

            // Chipped blocks & missing lime mortar pockets
            const pocket = sstep(0.36, 0.19, erode[idx]) * sstep(0.68, 0.28, sl[0]);
            const inside = clamp(sl[0] * (1 - pocket * 0.86), 0, 1);
            const bev = Math.pow(sl[1], 0.42);

            // Water-drip runs & soot
            const dA = drip[idx], dB = dripFine[idx];
            const dripV = sstep(0.42, 0.68, dA) * (0.52 + 0.48 * sstep(0.34, 0.64, dB));
            const dripRim = sstep(0.78, 0.92, dB) * sstep(0.40, 0.56, dA);
            const sootPatch = sstep(0.52, 0.80, sootN[idx]);
            const sootAmt = clamp(sootPatch * 0.58 + sootBaseV * (0.34 + 0.34 * sootN[idx]), 0, 1);
            const dampV = sstep(0.34, 0.68, dampN[idx]);
            const crackM = sstep(0.0095, 0.0015, Math.abs(crackN[idx] - 0.5)) * sstep(0.48, 0.64, hash2(sl[4], sl[3], 3333)) * inside;

            // ---- Weathered ashlar: warm limestone blocks mixed with cool blue-grey slate blocks ----
            const warm = hash2(sl[4], sl[3], 3307);
            let tone = 0.122 + sl[2] * 0.112 + (gr - 0.5) * 0.060 + (grF - 0.5) * 0.044 + (gPix - 0.5) * 0.050 - dripV * 0.016;
            tone += spk > 0.915 ? 0.042 : spk < 0.085 ? -0.026 : 0;
            const bm = 0.58 + bev * 0.48 + (sl[6] - 0.5) * 0.05;
            tone *= bm * (1 - crackM * 0.58) * (1 - pocket * 0.28);
            const mortarTone = 0.040 + gr * 0.018 + sstep(0.58, 0.80, ch) * 0.088;
            let r = mortarTone * 0.97;
            let g = mortarTone * 1.00;
            let b = mortarTone * 1.05;
            const sr = tone * (0.94 + warm * 0.22);
            const sg = tone * (0.99 + warm * 0.09);
            const sb = tone * (1.08 - warm * 0.26);
            r = lerp(r, sr, inside);
            g = lerp(g, sg, inside);
            b = lerp(b, sb, inside);
            let hAsh = lerp(0.05 + gr * 0.05, 0.50 + bev * 0.24 + (gr - 0.5) * 0.08 + (grF - 0.5) * 0.032 + (gPix - 0.5) * 0.03 + (sl[2] - 0.5) * 0.07, inside) - pocket * 0.16 - crackM * 0.14;
            let aoAsh = lerp(0.13, 0.77 + bev * 0.21 - pocket * 0.20 - crackM * 0.28, inside);
            let roughAsh = clamp(0.87 + (gr - 0.5) * 0.10 - dripV * 0.24 + (1 - inside) * 0.06 + crackM * 0.06, 0.52, 0.97);
            if (underCornV > 0.001) {
              const uk = underCornV * 0.58;
              aoAsh = lerp(aoAsh, 0.28, uk);
              r *= 1 - uk * 0.44; g *= 1 - uk * 0.44; b *= 1 - uk * 0.42;
            }

            // ---- Carved gothic trim: round archivolt ring, fluted colonnettes, capitals, abacus, cornice, sill ----
            const opening = sstep(0.012, -0.010, sd);
            const bayEdge = 0.5 - abx;
            const pilR = clamp(bayEdge / 0.070, 0, 1);
            const pilProf = Math.sqrt(Math.max(0, 1 - pilR * pilR));
            const groove = 0.5 - 0.5 * Math.cos(pilR * Math.PI * 6.0);
            const pil = sstep(0.070, 0.050, bayEdge);
            const capV = Math.abs(v - ARCH_SPRING);
            const cap = sstep(0.088, 0.058, bayEdge) * sstep(0.026, 0.016, capV);
            const abacus = sstep(0.100, 0.074, bayEdge) * sstep(0.012, 0.006, Math.abs(v - (ARCH_SPRING - 0.021)));
            const cornV = Math.abs(v - CORN_V);
            const corn = sstep(0.021, 0.009, cornV) * (v > CORN_V ? 0.78 + 0.22 * (0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 36)) : 1.0);
            const sill = sstep(0.021, 0.009, Math.abs(v - SILL_V));
            let ring = 0, bead = 0, ringTt = 0, ringProf = 0;
            if (sd > -0.004 && sd < RING_W && v > ARCH_APEX - 0.055) {
              ringTt = (RING_W - sd) / RING_W;
              ring = sstep(0.0, 0.38, ringTt) * (1 - opening);
              ring *= 1 - sstep(0.32, 0.17, ch) * 0.72;
              ringProf = sstep(0.0, 0.26, ringTt) * (1 - sstep(0.72, 1.0, ringTt));
              bead = sstep(0.18, 0.44, ringTt) * (1 - sstep(0.44, 0.78, ringTt)) * ring;
            }
            const trimMask = clamp(Math.max(ring, pil, cap, abacus, corn, sill), 0, 1);
            if (trimMask > 0.001) {
              const trimTone = 0.232 + gr * 0.060 + (gPix - 0.5) * 0.042 + (spk - 0.5) * 0.035 + (ch - 0.5) * 0.030 - dripV * 0.035 + bead * 0.050;
              const ringShade = ringTt > 0 ? 0.70 + 0.38 * ringProf : 1;
              const pilShade = pil > 0.01 ? (0.60 + 0.48 * pilProf - 0.15 * groove) * (1 - cap * 0.08 - abacus * 0.06) : 1;
              const tS = trimTone * ringShade * pilShade;
              r = lerp(r, tS * 1.00, trimMask);
              g = lerp(g, tS * 1.008, trimMask);
              b = lerp(b, tS * 1.035, trimMask);
              const trimH = 0.55 + gr * 0.045 + ring * (0.07 + 0.15 * ringProf) + pil * (0.24 + 0.74 * pilProf - 0.24 * groove) * 0.17 + cap * 0.11 + abacus * 0.08 + corn * 0.12 + sill * 0.11 + bead * 0.025;
              const trimAo = clamp(0.82 + bead * 0.11 + ring * 0.04 + pilProf * 0.04 - dripV * 0.12 - sootAmt * 0.15, 0.30, 0.98);
              const trimRough = clamp(0.77 + (gr - 0.5) * 0.10 - bead * 0.08 - dripV * 0.20, 0.48, 0.95);
              hAsh = lerp(hAsh, trimH, trimMask);
              aoAsh = lerp(aoAsh, trimAo, trimMask);
              roughAsh = lerp(roughAsh, trimRough, trimMask);
            }

            // Olive moss creeping in joints & on ledges only
            const mossMask = sstep(0.52, 0.70, mossN[idx]) * (0.50 + 0.50 * sstep(0.40, 0.64, mossF[idx]));
            const mossC = clamp(mossMask * ((1 - inside) * 0.95 + sill * 0.35 + corn * 0.22) * (1 - opening), 0, 1) * 0.74;
            r = lerp(r, 0.044 + grF * 0.018, mossC); g = lerp(g, 0.062 + grF * 0.026, mossC); b = lerp(b, 0.036 + grF * 0.012, mossC);
            roughAsh = lerp(roughAsh, 0.92, mossC * 0.5);

            // Rising damp soot, water-drip darkening & faint mineral tide marks
            r = lerp(r, 0.028, sootAmt * 0.62); g = lerp(g, 0.029, sootAmt * 0.62); b = lerp(b, 0.032, sootAmt * 0.62);
            r *= 1 - dripV * 0.40; g *= 1 - dripV * 0.38; b *= 1 - dripV * 0.34;
            const rimK = dripRim * 0.24;
            r = lerp(r, r * 0.84 + 0.045, rimK); g = lerp(g, g * 0.84 + 0.046, rimK); b = lerp(b, b * 0.84 + 0.045, rimK);

            let h = hAsh, ao = aoAsh, rough = roughAsh;
            let wet = clamp(0.04 + dampV * 0.08 + dripV * 0.38 + mossC * 0.10, 0, 0.60);

            // ---- Recessed arcade interior: irregular dark stone rubble in shadow ----
            if (opening > 0.001) {
              const re = vorRec.edge[idx] + (grF - 0.5) * 0.030;
              const rId = vorRec.id[idx];
              const rJoint = sstep(0.016, 0.070, re);
              const rt = 0.032 + rId * 0.070 + (grF - 0.5) * 0.022 + (gPix - 0.5) * 0.018;
              const rShade = (0.32 + 0.68 * rJoint) * (0.80 + 0.20 * sstep(0.06, 0.26, re)) * (0.84 + 0.32 * rId);
              r = lerp(r, rt * 0.95 * rShade, opening);
              g = lerp(g, rt * 0.98 * rShade, opening);
              b = lerp(b, rt * 1.06 * rShade, opening);
              h = lerp(h, 0.075 + rJoint * (0.14 + rId * 0.11) + (grF - 0.5) * 0.035, opening);
              ao = lerp(ao, 0.15 + rJoint * (0.22 + 0.08 * rId), opening);
              rough = lerp(rough, 0.90 - dampV * 0.10, opening);
              wet = clamp(wet + opening * (0.24 + dampV * 0.12), 0, 0.60);
            }

            h = clamp(h, 0.02, 1.0);
            ao = clamp(ao, 0.10, 1.0);
            rough = clamp(rough, 0.40, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 6b. NEW: Cracked peeling medieval fresco — dark-ochre / vermilion / umber mural of a haloed saint flaking away to reveal weathered ashlar masonry beneath
    cathedral_fresco: {
      size: SIZE,
      normalStrength: 2.20,
      roughness: 0.87,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(6, 3, 9101);
        const warpU = buildFBMField(s, 5, 5, 3, 9111);
        const warpV = buildFBMField(s, 5, 5, 3, 9113);
        const chip = buildFBMField(s, 16, 16, 3, 9121);
        const grit = buildFBMField(s, 30, 30, 3, 9123);
        const gritF = buildFBMField(s, 96, 96, 3, 9127);
        const pF = buildFBMField(s, 5, 5, 4, 9131);           // plaster survival
        const pFine = buildFBMField(s, 24, 24, 3, 9137);      // plaster tooth & edge breakup
        const paintWear = buildFBMField(s, 12, 12, 4, 9151);  // paint loss patches
        const pFlake = buildFBMField(s, 36, 36, 3, 9157);
        const m1 = buildFBMField(s, 5, 5, 3, 9161);           // mural mottling
        const m2 = buildFBMField(s, 7, 7, 3, 9163);
        const m3 = buildFBMField(s, 9, 9, 3, 9167);
        const cr1 = buildFBMField(s, 8, 8, 4, 9173);          // major plaster cracks
        const cr2 = buildFBMField(s, 19, 19, 3, 9179);        // hairline craze
        const crSel = buildFBMField(s, 6, 6, 3, 9181);
        const sootN = buildFBMField(s, 5, 5, 3, 9191);
        const dripN = buildFBMField(s, 10, 3, 4, 9193);
        const sl = new Float32Array(8);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const gr = grit[idx], grF = gritF[idx], ch = chip[idx], pf = pFine[idx];

            // ---- Underlying weathered ashlar masonry ----
            const wuS = (u + (warpU[idx] - 0.5) * 0.035 + 1) % 1;
            const wvS = (v + (warpV[idx] - 0.5) * 0.028 + 1) % 1;
            evalSlabInto(tbl, wuS, wvS, 0.014, ch, sl);
            const inside = sl[0];
            const bev = Math.pow(sl[1], 0.45);
            const warmS = hash2(sl[4], sl[3], 9199) - 0.5;
            const stTone = (0.125 + sl[2] * 0.095 + (gr - 0.5) * 0.070 + (grF - 0.5) * 0.040) * (0.62 + bev * 0.44) * inside;
            let sr = lerp(0.042 + gr * 0.022, stTone * (1.02 + warmS * 0.16), inside);
            let sg = lerp(0.040 + gr * 0.020, stTone * (0.98 + warmS * 0.06), inside);
            let sb = lerp(0.036 + gr * 0.018, stTone * (0.92 - warmS * 0.10), inside);
            let hStone = lerp(0.06 + gr * 0.04, 0.28 + bev * 0.10 + (sl[2] - 0.5) * 0.06 + (gr - 0.5) * 0.07 + (grF - 0.5) * 0.03, inside);
            let aoStone = lerp(0.28, 0.72 + bev * 0.20, inside);
            let roughStone = 0.93 + (gr - 0.5) * 0.05;
            let wetStone = 0.04;

            // ---- Plaster mask (domain-warped, organic peeling horizons) ----
            const pu = (u + (warpU[idx] - 0.5) * 0.060 + 1) % 1;
            const pv = (v + (warpV[idx] - 0.5) * 0.060 + 1) % 1;
            const pwi = (((pv * s) | 0) & (s - 1)) * s + (((pu * s) | 0) & (s - 1));
            const pWear = paintWear[idx];
            const pRaw = pF[pwi] + 0.060 + (pf - 0.5) * 0.10 + (pFlake[idx] - 0.5) * 0.03;
            const plaster = sstep(0.445, 0.490, pRaw);
            const flakeLip = sstep(0.445, 0.490, pRaw) * (1 - sstep(0.490, 0.560, pRaw)); // thick plaster edge
            const edgeShadow = sstep(0.412, 0.447, pRaw) * (1 - sstep(0.447, 0.480, pRaw)); // cast shadow on stone

            let r = sr, g = sg, b = sb;
            let h = hStone, ao = aoStone, rough = roughStone, wet = wetStone;

            if (plaster > 0.002) {
              // ---------- Mural painting (under global plaster-loss masking) ----------
              const tu = u - 0.5;
              const atu = tu < 0 ? -tu : tu;
              const brush = (pf - 0.5) * 0.055;
              const mott = (m1[idx] - 0.5) * 0.08;

              // Dark ochre-umber ground wash with cloudy brush mottling
              let mr = (0.185 + m2[idx] * 0.105 + mott + brush) * 0.96;
              let mg = (0.130 + m2[idx] * 0.072 + mott * 0.75 + brush * 0.75);
              let mb = (0.058 + m3[idx] * 0.040 + mott * 0.45 + brush * 0.5);

              // Side pilaster borders: deep vermilion-umber bands with ochre lozenges
              const border = sstep(0.402, 0.416, atu);
              if (border > 0.001) {
                const bU = (atu - 0.402) / 0.098;           // 0 (inner edge) .. 1 (panel edge)
                const lzv = ((v * 8) % 1) - 0.5;
                const lzu = (bU - 0.40) / 0.34;
                const diamond = sstep(0.10, 0.0, Math.abs(Math.abs(lzu) * 0.55 + Math.abs(lzv) * 1.65 - 0.56));
                const edgeLine = sstep(0.07, 0.02, Math.abs(bU - 0.14)) + sstep(0.07, 0.02, Math.abs(bU - 0.88));
                let br = 0.205 + 0.07 * m2[idx], bgc = 0.058 + 0.02 * m2[idx], bbc = 0.034 + 0.014 * m2[idx];
                br = lerp(br, 0.455 + 0.06 * m1[idx], diamond * 0.90);
                bgc = lerp(bgc, 0.325 + 0.045 * m1[idx], diamond * 0.90);
                bbc = lerp(bbc, 0.115, diamond * 0.90);
                const darkL = clamp(edgeLine, 0, 1) * 0.85;
                br = lerp(br, 0.072, darkL); bgc = lerp(bgc, 0.044, darkL); bbc = lerp(bbc, 0.028, darkL);
                mr = lerp(mr, br, border); mg = lerp(mg, bgc, border); mb = lerp(mb, bbc, border);
              }
              const inField = 1 - sstep(0.398, 0.408, atu);

              // Upper spandrel medallions
              if (inField > 0.001) {
                const sx = atu - 0.282, sy = v - 0.128;
                const spr = Math.sqrt(sx * sx + sy * sy);
                if (spr < 0.10) {
                  const sang = Math.atan2(sy, sx);
                  const disc = sstep(0.090, 0.082, spr) * inField;
                  let sr2 = 0.44 + 0.05 * m1[idx], sg2 = 0.325, sb2 = 0.115;
                  const rays = sstep(0.012, 0.003, Math.abs(spr - 0.045)) * sstep(0.30, 0.62, Math.cos(sang * 8));
                  const ring = Math.max(sstep(0.008, 0.003, Math.abs(spr - 0.066)), sstep(0.006, 0.002, Math.abs(spr - 0.022)));
                  const boss = sstep(0.018, 0.008, spr);
                  sr2 = lerp(sr2, 0.36, boss * 0.9); sg2 = lerp(sg2, 0.085, boss * 0.9); sb2 = lerp(sb2, 0.048, boss * 0.9);
                  const dk = clamp(Math.max(rays, ring), 0, 1) * 0.86;
                  sr2 = lerp(sr2, 0.085, dk); sg2 = lerp(sg2, 0.050, dk); sb2 = lerp(sb2, 0.028, dk);
                  mr = lerp(mr, sr2, disc); mg = lerp(mg, sg2, disc); mb = lerp(mb, sb2, disc);
                }
              }

              // Golden halo with radiant rim & inner cross
              const hx = tu, hy = v - 0.360;
              const hr = Math.sqrt(hx * hx + hy * hy);
              if (hr < 0.172) {
                const hang = Math.atan2(hy, hx);
                const haloDisc = sstep(0.165, 0.157, hr);
                const ray = 0.5 + 0.5 * Math.cos(hang * 32);
                let hc = 0.465 + 0.090 * ray;
                let hR = hc * 1.04, hG = hc * 0.78, hB = hc * 0.255;
                const innerM = sstep(0.130, 0.121, hr);
                hR = lerp(hR, 0.455, innerM); hG = lerp(hG, 0.370, innerM); hB = lerp(hB, 0.190, innerM);
                const crL = Math.max(
                  sstep(0.0075, 0.003, Math.abs(hx)) * sstep(0.082, 0.072, Math.abs(hy)),
                  sstep(0.0075, 0.003, Math.abs(hy)) * sstep(0.082, 0.072, Math.abs(hx))
                ) * innerM;
                hR = lerp(hR, 0.265, crL * 0.72); hG = lerp(hG, 0.185, crL * 0.72); hB = lerp(hB, 0.070, crL * 0.72);
                const ringD = Math.max(sstep(0.0075, 0.0025, Math.abs(hr - 0.159)), sstep(0.0060, 0.0022, Math.abs(hr - 0.127)));
                hR = lerp(hR, 0.078, ringD * 0.88); hG = lerp(hG, 0.048, ringD * 0.88); hB = lerp(hB, 0.028, ringD * 0.88);
                mr = lerp(mr, hR, haloDisc); mg = lerp(mg, hG, haloDisc); mb = lerp(mb, hB, haloDisc);
              }

              // Flared vermilion mantle / robe with umber fold creases
              const wRobe = 0.070 + 0.150 * sstep(0.405, 0.960, v);
              const robeMask = sstep(wRobe + 0.007, wRobe - 0.007, atu) * sstep(0.392, 0.412, v);
              if (robeMask > 0.001) {
                const foldT = tu / (wRobe + 0.001);
                const fold = 0.5 + 0.5 * Math.sin(foldT * 17 + 1.4 * Math.sin(v * 26) + 0.8 * Math.cos(v * 11 + tu * 9));
                const fold2 = 0.5 + 0.5 * Math.sin(foldT * 31 + 2.0 * Math.sin(v * 17 + 1.0));
                const lit = clamp(1.06 - tu * 1.12, 0.34, 1.34);
                let rk = (0.72 + 0.34 * fold + 0.12 * fold2) * lit;
                let rr = 0.388 * rk, rgc = 0.078 * rk, rbc = 0.043 * rk;
                const crease = sstep(0.15, 0.04, fold) * 0.58;
                rr = lerp(rr, 0.108, crease); rgc = lerp(rgc, 0.034, crease); rbc = lerp(rbc, 0.026, crease);
                // deep umber-ochre yoke across the shoulders
                const yoke = sstep(0.446, 0.432, v) * sstep(0.398, 0.412, v) * (1 - sstep(0.236, 0.20, atu) * 0.0);
                rr = lerp(rr, 0.098, yoke * 0.84); rgc = lerp(rgc, 0.058, yoke * 0.84); rbc = lerp(rbc, 0.034, yoke * 0.84);
                // tarnished ochre trim line below yoke
                const trimY = sstep(0.0065, 0.0025, Math.abs(v - 0.449));
                rr = lerp(rr, 0.455, trimY * 0.82); rgc = lerp(rgc, 0.335, trimY * 0.82); rbc = lerp(rbc, 0.118, trimY * 0.82);
                // central ochre stola with dark crosses
                const stola = sstep(0.038, 0.028, atu) * sstep(0.450, 0.470, v) * sstep(0.905, 0.865, v);
                if (stola > 0.001) {
                  const sShade = 0.80 + 0.28 * fold + 0.04 * brush * 4;
                  let sR = 0.455 * sShade, sG = 0.345 * sShade, sB = 0.125 * sShade;
                  const cdV = Math.abs(((v - 0.525) / 0.085) - Math.round((v - 0.525) / 0.085)) * 0.085;
                  const cd = Math.max(
                    sstep(0.015, 0.007, atu) * sstep(0.0085, 0.0040, cdV),
                    sstep(0.0075, 0.0030, atu) * sstep(0.019, 0.010, cdV)
                  ) * sstep(0.505, 0.52, v) * sstep(0.875, 0.855, v);
                  sR = lerp(sR, 0.105, cd * 0.86); sG = lerp(sG, 0.055, cd * 0.86); sB = lerp(sB, 0.032, cd * 0.86);
                  rr = lerp(rr, sR, stola); rgc = lerp(rgc, sG, stola); rbc = lerp(rbc, sB, stola);
                }
                // dark umber silhouette outline
                const robeLine = sstep(0.0075, 0.0025, Math.abs(atu - wRobe)) * sstep(0.392, 0.412, v);
                rr = lerp(rr, 0.075, robeLine * 0.80); rgc = lerp(rgc, 0.046, robeLine * 0.80); rbc = lerp(rbc, 0.028, robeLine * 0.80);
                mr = lerp(mr, rr, robeMask); mg = lerp(mg, rgc, robeMask); mb = lerp(mb, rbc, robeMask);

                // Raised blessing hand over the robe
                const handEx = (u - 0.604) / 0.029, handEy = (v - 0.560) / 0.041;
                const handD = Math.sqrt(handEx * handEx + handEy * handEy);
                if (handD < 1.08) {
                  const hm = sstep(1.06, 0.92, handD) * robeMask;
                  const hsh = 0.80 + 0.22 * (1 - handEx * 0.7);
                  let hr2 = 0.470 * hsh, hg2 = 0.378 * hsh, hb2 = 0.245 * hsh;
                  const fLine = Math.max(
                    sstep(0.0038, 0.0014, Math.abs(u - 0.595)),
                    Math.max(sstep(0.0038, 0.0014, Math.abs(u - 0.604)), sstep(0.0038, 0.0014, Math.abs(u - 0.613)))
                  ) * sstep(0.606, 0.586, v) * sstep(0.508, 0.530, v);
                  const hEdge = sstep(0.090, 0.030, Math.abs(handD - 0.96));
                  hr2 = lerp(hr2, 0.090, fLine * 0.74); hg2 = lerp(hg2, 0.052, fLine * 0.74); hb2 = lerp(hb2, 0.032, fLine * 0.74);
                  hr2 = lerp(hr2, 0.085, hEdge * 0.70); hg2 = lerp(hg2, 0.050, hEdge * 0.70); hb2 = lerp(hb2, 0.030, hEdge * 0.70);
                  mr = lerp(mr, hr2, hm); mg = lerp(mg, hg2, hm); mb = lerp(mb, hb2, hm);
                }
              }

              // Haloed head: ochre flesh, umber hair crown & beard, minimal facial strokes
              const hdx = tu / 0.052, hdy = (v - 0.356) / 0.066;
              const headD = Math.sqrt(hdx * hdx + hdy * hdy);
              if (headD < 1.10) {
                const headM = sstep(1.05, 0.93, headD);
                const hsh = clamp(0.92 + 0.20 * (1 - hdx * 0.9) - 0.10 * Math.abs(hdy), 0.62, 1.12);
                let fr = 0.505 * hsh, fg = 0.405 * hsh, fb = 0.260 * hsh;
                // dark hair crown
                const crown = sstep(0.92, 0.34, hdy + Math.abs(hdx) * 0.46);
                fr = lerp(fr, 0.092, crown * 0.92); fg = lerp(fg, 0.058, crown * 0.92); fb = lerp(fb, 0.034, crown * 0.92);
                // dark beard / lower face shadow
                const beard = sstep(0.50, 0.84, hdy) * sstep(0.58, 0.24, Math.abs(hdx)) * (1 - sstep(0.58, 0.92, hdy));
                fr = lerp(fr, 0.110, beard * 0.78); fg = lerp(fg, 0.070, beard * 0.78); fb = lerp(fb, 0.042, beard * 0.78);
                // eyes
                const eLx = (tu + 0.021) / 0.013, eRx = (tu - 0.021) / 0.013, ey = (v - 0.350) / 0.0068;
                const eyes = Math.max(
                  sstep(1.15, 0.50, Math.sqrt(eLx * eLx + ey * ey)),
                  sstep(1.15, 0.50, Math.sqrt(eRx * eRx + ey * ey))
                );
                fr = lerp(fr, 0.085, eyes * 0.88); fg = lerp(fg, 0.050, eyes * 0.88); fb = lerp(fb, 0.030, eyes * 0.88);
                // nose & mouth strokes
                const nose = sstep(0.008, 0.003, Math.abs(tu - 0.001)) * sstep(0.016, 0.008, Math.abs(v - 0.365));
                const mouth = sstep(0.0045, 0.0018, Math.abs(v - 0.381)) * sstep(0.020, 0.008, Math.abs(tu));
                const feat = clamp(nose + mouth * 0.8, 0, 1) * 0.72;
                fr = lerp(fr, 0.105, feat); fg = lerp(fg, 0.062, feat); fb = lerp(fb, 0.038, feat);
                // dark contour around the face
                const hEdge = sstep(0.10, 0.02, Math.abs(headD - 0.97));
                fr = lerp(fr, 0.082, hEdge * 0.78); fg = lerp(fg, 0.048, hEdge * 0.78); fb = lerp(fb, 0.028, hEdge * 0.78);
                mr = lerp(mr, fr, headM); mg = lerp(mg, fg, headM); mb = lerp(mb, fb, headM);
              }

              // ---------- Age, flaking paint & plaster base ----------
              const c1raw = Math.abs(cr1[idx] - 0.5);
              const c2raw = Math.abs(cr2[idx] - 0.5);
              const c1 = sstep(0.0105, 0.0020, c1raw);
              const c2 = sstep(0.0065, 0.0012, c2raw) * sstep(0.44, 0.60, crSel[idx]);
              const crackPl = clamp(Math.max(c1, c2 * 0.82), 0, 1);
              // paint flakes off first along cracks and in worn patches, exposing pale lime plaster/gesso
              const lossRaw = pWear + (pFlake[idx] - 0.5) * 0.14 + sstep(0.050, 0.014, c1raw) * 0.070 + flakeLip * 0.09;
              const paintLoss = clamp(sstep(0.438, 0.368, lossRaw), 0, 1);
              // darken & age pigments
              mr *= 0.90 + 0.20 * m1[idx];
              mg *= 0.88 + 0.20 * m1[idx];
              mb *= 0.86 + 0.18 * m1[idx];
              const gesso = (0.385 + (pf - 0.5) * 0.11 + (m3[idx] - 0.5) * 0.07) * (0.92 + 0.16 * m2[idx]);
              let pr = lerp(gesso * 1.045, mr, (1 - paintLoss) * 0.94);
              let pg = lerp(gesso * 0.945, mg, (1 - paintLoss) * 0.94);
              let pb = lerp(gesso * 0.745, mb, (1 - paintLoss) * 0.94);
              // deeper exposed lime plaster along the broken flake edge
              pr = lerp(pr, 0.420, flakeLip * 0.42); pg = lerp(pg, 0.382, flakeLip * 0.42); pb = lerp(pb, 0.305, flakeLip * 0.42);
              // plaster cracks: dark recessed fissures
              pr = lerp(pr, 0.060, crackPl * 0.88); pg = lerp(pg, 0.044, crackPl * 0.88); pb = lerp(pb, 0.030, crackPl * 0.88);

              // soot / smoke staining & damp water runs
              const soot = sstep(0.50, 0.80, sootN[idx]);
              const damp = sstep(0.54, 0.76, dripN[idx]);
              pr = lerp(pr, 0.090, soot * 0.52); pg = lerp(pg, 0.078, soot * 0.52); pb = lerp(pb, 0.060, soot * 0.52);
              pr *= 1 - damp * 0.40; pg *= 1 - damp * 0.38; pb *= 1 - damp * 0.34;

              const hPl = 0.515 + (pf - 0.5) * 0.065 + (pFlake[idx] - 0.5) * 0.05 + flakeLip * 0.055 - crackPl * 0.25 - paintLoss * 0.015;
              const aoPl = clamp(0.87 + (pf - 0.5) * 0.10 - crackPl * 0.42 - soot * 0.12 - paintLoss * 0.02, 0.24, 1.0);
              const roughPl = clamp(0.855 + (pf - 0.5) * 0.09 + soot * 0.07 + paintLoss * 0.05 - damp * 0.25, 0.52, 0.97);
              const wetPl = clamp(0.03 + damp * 0.30 + crackPl * 0.05, 0, 0.42);

              r = lerp(r, pr, plaster); g = lerp(g, pg, plaster); b = lerp(b, pb, plaster);
              h = lerp(h, hPl, plaster);
              ao = lerp(ao, aoPl, plaster);
              rough = lerp(rough, roughPl, plaster);
              wet = lerp(wet, wetPl, plaster);
            }

            // flake cast shadow on the exposed stone beneath peeled plaster edges
            if (edgeShadow > 0.001) {
              const es = edgeShadow * 0.55;
              ao *= 1 - es;
              r *= 1 - es * 0.45; g *= 1 - es * 0.45; b *= 1 - es * 0.42;
            }

            h = clamp(h, 0.04, 0.98);
            ao = clamp(ao, 0.10, 1.0);
            rough = clamp(rough, 0.50, 0.97);
            wet = clamp(wet, 0, 0.45);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 7. HERO 1024: Damp charcoal-slate catacomb flagstones — irregular fractal Voronoi flags, chipped bevels, deep mortar, glistening puddles (ZERO green grid!)
    catacomb_floor: {
      size: ENV_SIZE,
      normalStrength: 2.45,
      roughness: 0.66,
      metallic: 0.03,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 4, 4, 4, 4101);
        const warpV = buildFBMField(s, 4, 4, 4, 4111);
        const chip = buildFBMField(s, 18, 18, 4, 4127);
        const chipFine = buildFBMField(s, 64, 64, 3, 4133);
        const grit = buildFBMField(s, 40, 40, 4, 4139);
        const strata = buildFBMField(s, 4, 26, 4, 4153);      // horizontal sedimentary clefts
        const crackN = buildFBMField(s, 12, 12, 4, 4157);
        const crackM = buildFBMField(s, 29, 29, 3, 4159);
        const crackSel = buildFBMField(s, 6, 6, 3, 4161);
        const poolN = buildFBMField(s, 3, 3, 4, 4177);
        const dampN = buildFBMField(s, 6, 6, 3, 4181);
        const mossN = buildFBMField(s, 9, 9, 4, 4187);
        const oxN = buildFBMField(s, 5, 5, 4, 4199);
        const sootN = buildFBMField(s, 7, 7, 3, 4201);
        const pitN = buildNoise1Field(s, 150, 4211);
        const pitN2 = buildNoise1Field(s, 64, 4217);

        // Irregular polygonal flagstones (jittered Voronoi) + secondary fracture network
        const vorA = buildVoronoiField(s, 5, 4221, 0.88);
        const vorB = buildVoronoiField(s, 12, 4231, 0.90);
        const edgeA = vorA.edge, idA = vorA.id;
        const edgeB = vorB.edge, idB = vorB.id;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wU = (u + (warpU[idx] - 0.5) * 0.055 + 1) % 1;
            const wV = (v + (warpV[idx] - 0.5) * 0.055 + 1) % 1;
            const wi = (((wV * s) | 0) & (s - 1)) * s + (((wU * s) | 0) & (s - 1));
            const chipN = chip[idx];
            const chipF = chipFine[idx];
            const gr = grit[idx];
            const st = strata[idx];
            const eA = edgeA[wi] + (chipN - 0.5) * 0.030 + (chipF - 0.5) * 0.010;
            const sid = idA[wi];
            const eB = edgeB[wi] + (chipF - 0.5) * 0.014 + (chipN - 0.5) * 0.010;
            const sidB = idB[wi];

            // Primary mortar joints (chipped / irregular width) + stone edge bevel
            const inside = sstep(0.018, 0.060, eA);
            const bevel = sstep(0.020, 0.125, eA);
            const lip = sstep(0.050, 0.085, eA) * (1 - sstep(0.085, 0.165, eA)); // caught light along chipped rim

            // Multi-scale fractures crossing the stones
            const sel = crackSel[idx];
            const selB = hash2((sidB * 8191) | 0, 7, 4229);
            const insideOuter = sstep(0.060, 0.130, eA);
            const crackB = sstep(0.024, 0.004, eB) * sstep(0.42, 0.62, selB) * insideOuter;
            const crackC = sstep(0.0105, 0.0015, Math.abs(crackN[idx] - 0.5)) * sstep(0.44, 0.66, sel) * inside;
            const crackD = sstep(0.0065, 0.0010, Math.abs(crackM[idx] - 0.5)) * sstep(0.58, 0.74, sel) * inside;
            const crack = clamp(Math.max(crackB, crackC * 0.9, crackD * 0.72), 0, 1);

            // Stone body: charcoal slate with cool/warm block variation & sedimentary clefts
            const hue = hash2((sid * 16381) | 0, 13, 4231) - 0.5;
            let base = 0.154 + sid * 0.066 + (gr - 0.5) * 0.050 + (st - 0.5) * 0.028;
            base *= 0.91 + 0.09 * bevel + 0.05 * lip;
            // Slate grain / pitting inside stone faces
            const pit = sstep(0.86, 0.98, pitN[idx]) * 0.7 + sstep(0.88, 0.99, pitN2[idx]) * 0.5;
            let sr = base * (0.955 + hue * 0.14);
            let sg = base * (1.000 + hue * 0.05);
            let sb = base * (1.090 - hue * 0.16);
            // subtle pale mineral veins
            const vein = sstep(0.80, 0.92, st) * 0.030;
            sr += vein; sg += vein; sb += vein * 1.08;

            // Deep charcoal mortar / packed crypt dirt in joints
            const mortarTone = 0.030 + gr * 0.020 + (chipF - 0.5) * 0.010;
            let r = mortarTone * 0.94, g = mortarTone * 0.98, b = mortarTone * 1.06;

            // Blend stone over mortar
            r = lerp(r, sr, inside);
            g = lerp(g, sg, inside);
            b = lerp(b, sb, inside);

            // Fracture cracks & pits darken stone, exposing dark inner slate
            const crackShade = 1 - crack * 0.64;
            r *= crackShade; g *= crackShade; b *= crackShade;
            const pitShade = 1 - pit * 0.38;
            r *= pitShade; g *= pitShade; b *= pitShade;

            // Soot smudges & subtle dried oxblood stains on stone faces
            const soot = sstep(0.54, 0.78, sootN[idx]) * 0.30 * inside;
            r = lerp(r, 0.040, soot); g = lerp(g, 0.041, soot); b = lerp(b, 0.046, soot);
            const oxRaw = oxN[idx];
            const ox = sstep(0.62, 0.70, oxRaw) * (1 - sstep(0.74, 0.84, oxRaw)) * inside;
            r = lerp(r, r * 0.74 + 0.016, ox * 0.55);
            g = lerp(g, g * 0.58, ox * 0.55);
            b = lerp(b, b * 0.52, ox * 0.55);

            // Damp dark-olive moss ONLY tucked into joints & fracture crevices
            const crevice = clamp((1 - inside) + crack * 0.85, 0, 1);
            const mossC = clamp(sstep(0.46, 0.66, mossN[idx]) * crevice, 0, 1) * 0.70;
            r = lerp(r, 0.058 + gr * 0.020, mossC);
            g = lerp(g, 0.086 + gr * 0.028, mossC);
            b = lerp(b, 0.040 + gr * 0.014, mossC);

            // Puddles: pooled in low basins & flat mortar runs (strong, crisp mask)
            const basin = 0.415 - poolN[idx] + (sid - 0.5) * 0.050 * inside;
            const puddle = clamp(sstep(0.015, 0.070, basin) * (0.82 + 0.18 * (1 - inside)), 0, 1);
            r = lerp(r, 0.050, puddle * 0.40); g = lerp(g, 0.056, puddle * 0.40); b = lerp(b, 0.064, puddle * 0.40);
            const pShade = 1 - puddle * 0.46;
            r *= pShade; g *= pShade; b *= pShade;

            // ---- Height field ----
            let hStone = 0.590 + (sid - 0.5) * 0.10 + (gr - 0.5) * 0.11 + (st - 0.5) * 0.07 + lip * 0.035;
            hStone += bevel * 0.19 - 0.10;
            hStone -= pit * 0.10 + crack * 0.24;
            const hMortar = 0.045 + gr * 0.065 + (chipF - 0.5) * 0.03;
            let h = lerp(hMortar, hStone, inside);
            h = lerp(h, 0.615 + (gr - 0.5) * 0.006, puddle * 0.90); // pooled water flattens height
            h = clamp(h, 0.02, 0.98);

            // ---- ORM ----
            let ao = lerp(0.16, 0.80 + bevel * 0.16 + lip * 0.06 - crack * 0.50 - pit * 0.24, inside);
            ao = lerp(ao, 0.94, puddle * 0.55);
            ao = clamp(ao, 0.10, 1.0);

            const damp = sstep(0.38, 0.70, dampN[idx]);
            let rough = lerp(0.91, 0.64 + (gr - 0.5) * 0.16 - lip * 0.12 + (st - 0.5) * 0.08, inside);
            rough += crack * 0.10 - pit * 0.04;
            rough = lerp(rough, 0.24, puddle);
            rough = clamp(rough, 0.10, 0.96);

            // Wetness: 0.08..0.20 damp sheen on raised stone, 0.55..0.95 in pooled lows
            let wet = lerp((1 - inside) * (0.36 + damp * 0.14), 0.08 + damp * 0.12, inside);
            wet = lerp(wet, 0.55 + puddle * 0.40, puddle);
            wet = clamp(wet, 0, 0.96);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 8. HERO 1024: Damp Gothic catacomb ashlar — recessed blind-arcade registers, fluted engaged shafts, dark rubble infill, soot streaks, chipped lime mortar & subtle recessed ossuary niches
    catacomb_wall: {
      size: ENV_SIZE,
      normalStrength: 2.15,
      roughness: 0.78,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(8, 4, 5101);
        const warpU = buildFBMField(s, 6, 6, 3, 5113);
        const warpV = buildFBMField(s, 6, 6, 3, 5119);
        const chip = buildFBMField(s, 18, 18, 4, 5413);
        const grit = buildFBMField(s, 30, 30, 4, 5127);
        const gritF = buildFBMField(s, 96, 96, 3, 5151);
        const speck = buildNoise1Field(s, 170, 5117);
        const gritPix = buildNoise1Field(s, 300, 5173);
        const erode = buildFBMField(s, 10, 10, 3, 5137);
        const crackN = buildFBMField(s, 15, 15, 3, 5139);
        const streak = buildFBMField(s, 13, 3, 3, 5147);
        const streak2 = buildFBMField(s, 31, 4, 3, 5149);
        const sootN = buildFBMField(s, 5, 5, 3, 5153);
        const mossN = buildFBMField(s, 9, 9, 3, 5167);
        const mossF = buildFBMField(s, 26, 26, 2, 5169);
        const dampN = buildFBMField(s, 6, 6, 3, 5171);
        const sl = new Float32Array(8);
        const arc = new Float32Array(5);

        // Irregular dark crypt rubble filling the recessed arcade bays
        const vorRec = buildVoronoiField(s, 26, 5121, 0.92);

        // Arcade geometry: 3 pointed bays per tile, recessed register between cornice and sill
        const ARCH_N = 3, ARCH_APEX = 0.300, ARCH_SPRING = 0.415, ARCH_BASE = 0.595;
        const ARCH_W = 0.37, RING_W = 0.060, CORN_V = 0.244, SILL_V = ARCH_BASE + 0.032;

        // Ossuary niche: 3 dim skulls + stacked long bones (bay-local coords)
        const N_TOP = ARCH_BASE - 0.180, N_SPRING = ARCH_BASE - 0.126, N_BASE = ARCH_BASE - 0.022, N_HW = 0.132;
        const skX = [-0.080, 0.0, 0.080];
        const skY = [ARCH_BASE - 0.031, ARCH_BASE - 0.029, ARCH_BASE - 0.031];
        const skRX = [0.030, 0.032, 0.030];
        const skRY = [0.024, 0.026, 0.024];

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const sootBaseV = sstep(0.62, 1.0, v);
          const underCornV = sstep(CORN_V + 0.019, CORN_V + 0.028, v) * (1 - sstep(CORN_V + 0.046, CORN_V + 0.074, v));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.040 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.030 + 1) % 1;
            evalSlabInto(tbl, wu, wv, 0.015, chip[idx], sl);
            evalGothicArcade(u, v, ARCH_N, ARCH_APEX, ARCH_SPRING, ARCH_BASE, ARCH_W, arc);
            const sd = arc[0], bx = arc[1];
            const abx = bx < 0 ? -bx : bx;
            const gr = grit[idx], grF = gritF[idx], spk = speck[idx], gPix = gritPix[idx], ch = chip[idx];

            // Chipped / eroded ashlar blocks & missing mortar pockets
            const pocket = sstep(0.37, 0.19, erode[idx]) * sstep(0.68, 0.28, sl[0]);
            const inside = clamp(sl[0] * (1 - pocket * 0.86), 0, 1);
            const bev = Math.pow(sl[1], 0.42);
            const streakV = sstep(0.42, 0.70, streak[idx]) * (0.58 + 0.42 * sstep(0.32, 0.66, streak2[idx]));
            const sootPatch = sstep(0.54, 0.82, sootN[idx]);
            const sootAmt = clamp(sootPatch * 0.62 + sootBaseV * (0.30 + 0.32 * sootN[idx]), 0, 1);
            const dampV = sstep(0.36, 0.68, dampN[idx]);
            const crackM = sstep(0.0095, 0.0015, Math.abs(crackN[idx] - 0.5)) * sstep(0.48, 0.64, hash2(sl[4], sl[3], 5133)) * inside;

            // ---- Base ashlar masonry (damp dark slate-limestone, crisp grain & bevels) ----
            const warm = hash2(sl[4], sl[3], 5107) - 0.5;
            let tone = 0.102 + sl[2] * 0.110 + (gr - 0.5) * 0.060 + (grF - 0.5) * 0.044 + (gPix - 0.5) * 0.050 - streakV * 0.024;
            tone += spk > 0.915 ? 0.046 : spk < 0.085 ? -0.028 : 0;
            const bm = 0.56 + bev * 0.50 + (sl[6] - 0.5) * 0.05;
            tone *= bm * (1 - crackM * 0.62) * (1 - pocket * 0.30);
            let r = (0.026 + gr * 0.013 + sstep(0.60, 0.80, ch) * 0.076) * 0.95;
            let g = (0.027 + gr * 0.014 + sstep(0.60, 0.80, ch) * 0.076) * 0.99;
            let b = (0.029 + gr * 0.015 + sstep(0.60, 0.80, ch) * 0.078) * 1.04;
            const sr = tone * (1.00 + warm * 0.14);
            const sg = tone * (1.03 + warm * 0.05);
            const sb = tone * (1.10 - warm * 0.12);
            r = lerp(r, sr, inside);
            g = lerp(g, sg, inside);
            b = lerp(b, sb, inside);
            let hAsh = lerp(0.045 + gr * 0.045, 0.50 + bev * 0.24 + (gr - 0.5) * 0.08 + (grF - 0.5) * 0.032 + (gPix - 0.5) * 0.03 + (sl[2] - 0.5) * 0.07, inside) - pocket * 0.16 - crackM * 0.15;
            let aoAsh = lerp(0.11, 0.76 + bev * 0.23 - pocket * 0.20 - crackM * 0.30, inside);
            let roughAsh = clamp(0.87 + (gr - 0.5) * 0.10 - streakV * 0.24 + (1 - inside) * 0.06 + crackM * 0.06, 0.52, 0.97);
            // Deep cast shadow directly beneath the cornice
            if (underCornV > 0.001) {
              const uk = underCornV * 0.58;
              aoAsh = lerp(aoAsh, 0.28, uk);
              r *= 1 - uk * 0.46; g *= 1 - uk * 0.46; b *= 1 - uk * 0.44;
            }

            // ---- Carved gothic trim: round archivolt ring, fluted engaged shafts, capitals, cornice, sill ----
            const opening = sstep(0.012, -0.010, sd);
            const bayEdge = 0.5 - abx;
            const pilR = clamp(bayEdge / 0.064, 0, 1);
            const pilProf = Math.sqrt(Math.max(0, 1 - pilR * pilR));       // round column profile
            const groove = 0.5 - 0.5 * Math.cos(pilR * Math.PI * 6.0);        // fluting grooves
            const pil = sstep(0.064, 0.046, bayEdge);
            const cap = sstep(0.084, 0.054, bayEdge) * sstep(0.025, 0.015, Math.abs(v - ARCH_SPRING));
            const cornV = Math.abs(v - CORN_V);
            const corn = sstep(0.019, 0.008, cornV) * (v > CORN_V ? 0.80 + 0.20 * (0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 48)) : 1.0);
            const sill = sstep(0.019, 0.008, Math.abs(v - SILL_V));
            let ring = 0, bead = 0, ringTt = 0, ringProf = 0;
            if (sd > -0.004 && sd < RING_W && v > ARCH_APEX - 0.050) {
              ringTt = (RING_W - sd) / RING_W;
              ring = sstep(0.0, 0.38, ringTt) * (1 - opening);
              ring *= 1 - sstep(0.32, 0.17, ch) * 0.74; // chipped bits in the molding
              ringProf = sstep(0.0, 0.26, ringTt) * (1 - sstep(0.72, 1.0, ringTt)); // rounded roll shading
              bead = sstep(0.20, 0.46, ringTt) * (1 - sstep(0.46, 0.78, ringTt)) * ring;
            }
            const trimMask = clamp(Math.max(ring, pil, cap, corn, sill), 0, 1);
            if (trimMask > 0.001) {
              const trimTone = 0.200 + gr * 0.058 + (gPix - 0.5) * 0.040 + (spk - 0.5) * 0.030 + (ch - 0.5) * 0.030 - streakV * 0.030 + bead * 0.050;
              const ringShade = ringTt > 0 ? 0.70 + 0.38 * ringProf : 1;
              const pilShade = pil > 0.01 ? (0.60 + 0.48 * pilProf - 0.15 * groove) * (1 - cap * 0.10) : 1;
              const tS = trimTone * ringShade * pilShade;
              r = lerp(r, tS * 0.965, trimMask);
              g = lerp(g, tS * 1.005, trimMask);
              b = lerp(b, tS * 1.050, trimMask);
              const trimH = 0.55 + gr * 0.045 + ring * (0.07 + 0.14 * ringProf) + pil * (0.24 + 0.74 * pilProf - 0.24 * groove) * 0.17 + cap * 0.10 + corn * 0.12 + sill * 0.11 + bead * 0.025;
              const trimAo = clamp(0.82 + bead * 0.11 + ring * 0.04 + pilProf * 0.04 - streakV * 0.11 - sootAmt * 0.16, 0.30, 0.98);
              const trimRough = clamp(0.77 + (gr - 0.5) * 0.10 - bead * 0.08 - streakV * 0.20, 0.48, 0.95);
              hAsh = lerp(hAsh, trimH, trimMask);
              aoAsh = lerp(aoAsh, trimAo, trimMask);
              roughAsh = lerp(roughAsh, trimRough, trimMask);
            }

            // Dark olive moss creeping ONLY in joints & under ledges (broken into organic patches)
            const mossMask = sstep(0.50, 0.68, mossN[idx]) * (0.50 + 0.50 * sstep(0.40, 0.64, mossF[idx]));
            const mossC = clamp(mossMask * (1 - inside) * (1 - trimMask * 0.78), 0, 1) * 0.74;
            r = lerp(r, 0.042 + grF * 0.020, mossC);
            g = lerp(g, 0.060 + grF * 0.028, mossC);
            b = lerp(b, 0.032 + grF * 0.012, mossC);
            roughAsh = lerp(roughAsh, 0.92, mossC * 0.5);

            // Deep black soot, damp streaks & grime
            r = lerp(r, 0.026, sootAmt * 0.64); g = lerp(g, 0.027, sootAmt * 0.64); b = lerp(b, 0.030, sootAmt * 0.64);
            r *= 1 - streakV * 0.30; g *= 1 - streakV * 0.28; b *= 1 - streakV * 0.24;

            let h = hAsh, ao = aoAsh, rough = roughAsh;
            let wet = clamp(0.04 + dampV * 0.08 + streakV * 0.34 + mossC * 0.12, 0, 0.58);

            // ---- Recessed blind-arcade interior: irregular dark crypt rubble ----
            if (opening > 0.001) {
              const re = vorRec.edge[idx] + (grF - 0.5) * 0.030;
              const rId = vorRec.id[idx];
              const rJoint = sstep(0.016, 0.070, re);
              const rt = 0.030 + rId * 0.064 + (grF - 0.5) * 0.022 + (gPix - 0.5) * 0.018;
              const rShade = (0.30 + 0.70 * rJoint) * (0.78 + 0.22 * sstep(0.06, 0.26, re)) * (0.84 + 0.32 * rId);
              const rr = rt * 0.94 * rShade;
              const rg = rt * 0.98 * rShade;
              const rb = rt * 1.05 * rShade;
              r = lerp(r, rr, opening); g = lerp(g, rg, opening); b = lerp(b, rb, opening);
              const hRec = 0.075 + rJoint * (0.14 + rId * 0.10) + (grF - 0.5) * 0.035;
              h = lerp(h, hRec, opening);
              ao = lerp(ao, 0.14 + rJoint * (0.22 + 0.08 * rId), opening);
              rough = lerp(rough, 0.90 - dampV * 0.10, opening);
              wet = lerp(wet, 0.26 + dampV * 0.14, opening);

              // Subtle ossuary niche carved into the base of the recess (dim, shadowed, grimy bones)
              let nhw = 0;
              if (v >= N_SPRING) nhw = N_HW;
              else if (v > N_TOP) {
                const dy = (N_SPRING - v) / (N_SPRING - N_TOP);
                nhw = N_HW * (1 - Math.pow(dy, 1.5));
              }
              const nSd = Math.max(abx - nhw, v - N_BASE);
              const niche = sstep(0.006, -0.006, nSd) * opening;
              if (niche > 0.003) {
                // deeper dark cavity back with dim cool shadow
                r = lerp(r, 0.016, niche * 0.82); g = lerp(g, 0.017, niche * 0.82); b = lerp(b, 0.019, niche * 0.82);
                h = lerp(h, 0.070, niche * 0.66);
                ao = lerp(ao, 0.12, niche * 0.66);

                // Three dim skulls on the lower ledge
                let boneM = 0, boneD = 0;
                for (let k = 0; k < 3; k++) {
                  const ex = (bx - skX[k]) / skRX[k];
                  const ey = (v - skY[k]) / skRY[k];
                  const ell = Math.sqrt(ex * ex + ey * ey);
                  const km = sstep(1.05, 0.86, ell);
                  if (km > 0.01) {
                    const dome = Math.sqrt(Math.max(0, 1 - ell * ell * 0.86));
                    let sh = (0.32 + 0.44 * dome) * (0.62 + 0.52 * grF);
                    // irregular dark eye sockets + nasal cavity
                    const eL = Math.sqrt(Math.pow((bx - skX[k] + 0.0105) / 0.0082, 2) + Math.pow((v - skY[k] + 0.003) / 0.0088, 2));
                    const eR = Math.sqrt(Math.pow((bx - skX[k] - 0.0100) / 0.0082, 2) + Math.pow((v - skY[k] + 0.003) / 0.0088, 2));
                    const eye = Math.max(sstep(1.1, 0.55, eL), sstep(1.1, 0.55, eR));
                    const nose = sstep(1.1, 0.5, Math.sqrt(Math.pow((bx - skX[k]) / 0.0046, 2) + Math.pow((v - skY[k] - 0.008) / 0.0064, 2)));
                    sh *= 1 - eye * 0.84 - nose * 0.60;
                    // organic grime mottling
                    sh *= 0.74 + 0.26 * sstep(0.28, 0.66, grF);
                    r = lerp(r, 0.258 * sh, km * niche * 0.90);
                    g = lerp(g, 0.234 * sh, km * niche * 0.90);
                    b = lerp(b, 0.180 * sh, km * niche * 0.90);
                    if (km > boneM) { boneM = km; boneD = dome; }
                  }
                }
                if (boneM > 0.01) {
                  const bm2 = boneM * niche;
                  h = lerp(h, 0.20 + boneD * 0.09, bm2);
                  ao = lerp(ao, 0.46 + boneD * 0.36, bm2);
                  rough = lerp(rough, 0.76, bm2);
                }
                // Two stacked long bones above the skulls
                for (let bI = 0; bI < 2; bI++) {
                  const by = N_BASE - 0.072 - bI * 0.023;
                  const halfL = 0.086 - bI * 0.020;
                  const bv = Math.abs(v - by);
                  const endD = Math.abs(abx - halfL);
                  const bw = 0.0090 + 0.0060 * sstep(0.022, 0.0, endD);
                  const bm3 = sstep(bw + 0.004, bw - 0.003, bv) * sstep(halfL + 0.013, halfL + 0.006, abx) * niche;
                  if (bm3 > 0.01) {
                    const bsh = (0.42 + 0.38 * Math.sqrt(Math.max(0, 1 - (bv / bw) * (bv / bw)))) * (0.62 + 0.52 * grF) * 0.9;
                    r = lerp(r, 0.250 * bsh, bm3 * 0.86);
                    g = lerp(g, 0.228 * bsh, bm3 * 0.86);
                    b = lerp(b, 0.176 * bsh, bm3 * 0.86);
                    h = lerp(h, 0.185 + 0.055 * (1 - bv / bw), bm3);
                    ao = lerp(ao, 0.52, bm3);
                  }
                }
              }
            }

            h = clamp(h, 0.02, 1.0);
            ao = clamp(ao, 0.10, 1.0);
            rough = clamp(rough, 0.40, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 9. HERO 1024: Molten Sanctum cooled volcanic basalt — sharp polygonal Voronoi fracture plates, deep jagged recessed seams (h=0.04, AO~0.15), vitrified glassy micro-facets (rough 0.35..0.78) & ZERO baked ember paint
    obsidian_floor: {
      size: ENV_SIZE,
      normalStrength: 2.70,
      roughness: 0.58,
      metallic: 0.10,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 4, 4, 3, 6101);
        const warpV = buildFBMField(s, 4, 4, 3, 6111);
        const chip = buildFBMField(s, 20, 20, 3, 6121);
        const grit = buildFBMField(s, 44, 44, 4, 6131);
        const gritF = buildFBMField(s, 110, 110, 3, 6133);
        const sootN = buildFBMField(s, 6, 6, 3, 6141);
        const crackN = buildFBMField(s, 14, 14, 3, 6171);
        const pitN = buildNoise1Field(s, 150, 6161);
        const pitN2 = buildNoise1Field(s, 64, 6163);

        // A: primary tectonic plates (7x7), B: secondary angular fracture network (15x15), C: vitrified micro-facets (28x28)
        const vorA = buildVoronoiField(s, 7, 6201, 0.90);
        const vorB = buildVoronoiField(s, 15, 6211, 0.92);
        const vorC = buildVoronoiField(s, 28, 6221, 0.94);
        const edgeA = vorA.edge, idA = vorA.id;
        const edgeB = vorB.edge, idB = vorB.id;
        const edgeC = vorC.edge, idC = vorC.id;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wU = (u + (warpU[idx] - 0.5) * 0.055 + 1) % 1;
            const wV = (v + (warpV[idx] - 0.5) * 0.055 + 1) % 1;
            const wi = (((wV * s) | 0) & (s - 1)) * s + (((wU * s) | 0) & (s - 1));
            const gr = grit[idx], grF = gritF[idx], ch = chip[idx];

            const sid = idA[wi];
            const sidQ = (sid * 8191) | 0;
            // primary jagged fracture seam
            const eA = edgeA[wi] + (ch - 0.5) * 0.026 + (grF - 0.5) * 0.010;
            const groove = sstep(0.048, 0.005, eA);                       // 1 deep in rift -> 0 on plate
            const bevel = sstep(0.050, 0.165, eA);                         // sharp chamfered plate rim
            const lip = sstep(0.060, 0.105, eA) * (1 - sstep(0.105, 0.195, eA)); // hard fracture lip catching light
            // secondary fractures inside plates (selective per plate)
            const eB = edgeB[wi] + (ch - 0.5) * 0.014 + (grF - 0.5) * 0.008;
            const crackB = sstep(0.018, 0.003, eB) * sstep(0.46, 0.62, hash2(sidQ, 5, 6231));
            const crackC = sstep(0.0085, 0.0015, Math.abs(crackN[idx] - 0.5)) * sstep(0.50, 0.68, hash2(sidQ, 9, 6241));
            const crack = clamp(Math.max(crackB * 0.9, crackC * 0.82), 0, 1) * (1 - groove);

            // Vitrified micro-facets (conchoidal obsidian glass shards)
            const fId = idC[wi];
            const fEdge = edgeC[wi] + (grF - 0.5) * 0.012;
            const glass = sstep(0.50, 0.80, hash2(((fId * 4093) | 0), 3, 6251));
            const facetStep = fId - 0.5;
            const facetEdge = sstep(0.020, 0.004, fEdge);
            const pit = sstep(0.88, 0.99, pitN[idx]) * 0.8 + sstep(0.90, 0.995, pitN2[idx]) * 0.5;
            const soot = sstep(0.55, 0.80, sootN[idx]);

            // ---- Albedo: cool charcoal-obsidian basalt, NO ember/orange paint ----
            let base = 0.112 + (sid - 0.5) * 0.042 + facetStep * 0.020 + (gr - 0.5) * 0.022 + (grF - 0.5) * 0.013;
            base *= (0.74 + 0.26 * bevel) * (1 - soot * 0.22);
            let r = base * (0.95 - glass * 0.06);
            let g = base * (0.905 + glass * 0.01);
            let b = base * (1.035 + glass * 0.09);
            r += lip * 0.014; g += lip * 0.016; b += lip * 0.022;
            // facet edge micro-occlusion & pitting / hairline cracks
            const microK = 1 - facetEdge * 0.22 * (1 - groove) - pit * 0.30 * (1 - groove) - crack * 0.58;
            r *= microK; g *= microK; b *= microK;
            // deep fracture grooves: near-black chilled basalt
            r = lerp(r, 0.022, groove * 0.96);
            g = lerp(g, 0.021, groove * 0.96);
            b = lerp(b, 0.026, groove * 0.96);

            // ---- Height ----
            let hPlate = 0.62 + (sid - 0.5) * 0.13 + facetStep * 0.045 + (gr - 0.5) * 0.070 + (grF - 0.5) * 0.025;
            hPlate += bevel * 0.16 - 0.05 + lip * 0.040 + glass * 0.022;
            hPlate -= pit * 0.11 + crack * 0.27 + facetEdge * 0.040;
            const hGroove = 0.040 + (grF - 0.5) * 0.016;
            const h = clamp(lerp(hGroove, hPlate, sstep(0.0, 1.0, Math.pow(bevel, 0.72)) * (1 - groove * 0.15)), 0.025, 0.97);

            // ---- ORM ----
            let ao = 0.86 + (gr - 0.5) * 0.10 + lip * 0.05 + bevel * 0.06 - pit * 0.26 - crack * 0.30 - facetEdge * 0.14;
            ao = lerp(0.15, ao, sstep(0.0, 1.0, Math.pow(bevel, 0.62)));
            ao = lerp(ao, 0.15, groove);
            ao = clamp(ao, 0.12, 1.0);

            let rough = 0.72 + (gr - 0.5) * 0.10 + soot * 0.08 - lip * 0.06 + pit * 0.10 + facetEdge * 0.05;
            // glassy vitrified facets: low roughness (0.35..0.50) vs matte basalt (0.62..0.80)
            const rGlass = 0.355 + (grF - 0.5) * 0.10 - lip * 0.07;
            rough = lerp(rough, rGlass, glass * 0.94);
            rough = lerp(rough, 0.84, groove);
            rough = clamp(rough, 0.35, 0.86);

            const wet = clamp(0.04 + glass * 0.07 + groove * 0.10 + crack * 0.04, 0, 0.24);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 10. HERO 1024: Infernal citadel wall — jagged columnar black basalt prism shafts, conchoidal obsidian facets & iron-riveted reinforcement bands with deep sharp relief (NO baked orange)
    obsidian_wall: {
      size: ENV_SIZE,
      normalStrength: 2.60,
      roughness: 0.58,
      metallic: 0.12,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 5, 5, 3, 7101);
        const warpV = buildFBMField(s, 5, 5, 3, 7111);
        const grit = buildFBMField(s, 36, 36, 4, 7121);
        const gritF = buildFBMField(s, 100, 100, 3, 7123);
        const chip = buildFBMField(s, 16, 16, 4, 7131);
        const glassN = buildFBMField(s, 12, 12, 3, 7161);
        const oxideN = buildFBMField(s, 10, 10, 3, 7171);
        const facetN = buildVoronoiField(s, 28, 7141, 0.92);

        const COLS = 9, SEGS = 5;
        const BAND1 = 0.125, BAND2 = 0.625, BAND_H = 0.026;
        const RIV_U0 = 0.0625, RIV_STEP = 0.125, RIV_R = 0.0195;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const gr = grit[idx], grF = gritF[idx], ch = chip[idx];

            // ---- Columnar basalt shafts ----
            const wu = (u + (warpU[idx] - 0.5) * 0.046 + 1) % 1;
            const cu = wu * COLS + 0.34 * Math.sin(wu * Math.PI * 4) + 0.15 * Math.sin(wu * Math.PI * 6 + 0.7);
            const col = Math.floor(cu);
            const cf = cu - col;
            const colW = ((col % COLS) + COLS) % COLS;
            const colId = hash2(colW, 3, 7201);
            const colEdge = cf < 1 - cf ? cf : 1 - cf;
            const colSeam = sstep(0.012, 0.100, colEdge + (ch - 0.5) * 0.030 + (grF - 0.5) * 0.012);
            // staggered, deeply warped vertical fracture joints
            const sv = v * SEGS + colId * 1.7 + (warpV[idx] - 0.5) * 0.78 + (grF - 0.5) * 0.05;
            const seg = Math.floor(sv);
            const sf = sv - seg;
            const segW = ((seg % SEGS) + SEGS) % SEGS;
            const segId = hash2(colW * 7 + 13, segW * 11 + 5, 7211);
            const jointEdge = sf < 1 - sf ? sf : 1 - sf;
            const jointSeam = sstep(0.012, 0.074, jointEdge + (ch - 0.5) * 0.010 + (grF - 0.5) * 0.010);
            const inside = colSeam * jointSeam;
            // faceted prism profile across the column
            const ridge = 1 - Math.abs(cf - 0.5) * 2;
            const prism = 0.45 + 0.55 * Math.sqrt(ridge > 0 ? ridge : 0);
            // conchoidal fracture facets & glassy patches
            const fEdge = facetN.edge[idx] + (grF - 0.5) * 0.018;
            const fId = facetN.id[idx];
            const facet = sstep(0.028, 0.10, fEdge);
            const glass = sstep(0.52, 0.80, hash2(((fId * 4093) | 0), 7, 7241) * 0.6 + glassN[idx] * 0.4);
            const fStep = fId - 0.5;

            // basalt albedo (cool charcoal-black, glassy facets slightly bluer)
            let base = 0.104 + (segId - 0.5) * 0.052 + (colId - 0.5) * 0.030 + fStep * 0.020 + (gr - 0.5) * 0.026 + (grF - 0.5) * 0.015;
            base += glass * 0.020 + prism * 0.026;
            base *= 0.86 + 0.14 * inside;
            let r = base * (0.95 - glass * 0.06);
            let g = base * (0.92 + glass * 0.01);
            let b = base * (1.03 + glass * 0.08);
            const soot = sstep(0.50, 0.80, oxideN[idx]);
            r *= 1 - soot * 0.20; g *= 1 - soot * 0.20; b *= 1 - soot * 0.18;
            r = lerp(0.020, r, inside); g = lerp(0.019, g, inside); b = lerp(0.023, b, inside);

            let hBase = 0.42 + segId * 0.16 + colId * 0.06 + (prism - 0.5) * 0.26 + fStep * 0.045 + (gr - 0.5) * 0.04 + glass * 0.02;
            hBase -= (1 - facet) * 0.035;
            let h = lerp(0.055 + grF * 0.020, hBase, inside);

            let ao = 0.78 + prism * 0.16 + glass * 0.04 - (1 - facet) * 0.10 + (segId - 0.5) * 0.06;
            ao = clamp(lerp(0.14, ao, inside), 0.12, 1.0);

            let rough = 0.60 + (gr - 0.5) * 0.09 + soot * 0.06 + (1 - facet) * 0.05;
            rough = lerp(rough, 0.36 + (grF - 0.5) * 0.08, glass * 0.92);
            rough = lerp(0.86, rough, inside);
            rough = clamp(rough, 0.35, 0.88);

            let wet = clamp(0.04 + glass * 0.06 + (1 - inside) * 0.10, 0, 0.24);

            // ---- Wrought-iron reinforcement bands with domed rivets ----
            const bandV = Math.min(Math.abs(v - BAND1), Math.abs(v - BAND2));
            const bandMask = sstep(BAND_H + 0.005, BAND_H - 0.005, bandV + (ch - 0.5) * 0.004);
            const bandShadow = sstep(BAND_H + 0.032, BAND_H + 0.004, bandV) * (1 - bandMask);
            if (bandShadow > 0.001) {
              const sk = bandShadow * 0.55;
              ao = lerp(ao, 0.28, sk);
              r *= 1 - sk * 0.42; g *= 1 - sk * 0.42; b *= 1 - sk * 0.40;
            }
            if (bandMask > 0.001) {
              const bandCore = sstep(BAND_H, BAND_H - 0.012, bandV);
              const isB1 = Math.abs(v - BAND1) < Math.abs(v - BAND2);
              const dv = isB1 ? v - BAND1 : v - BAND2;
              const rus = (u - RIV_U0) / RIV_STEP;
              const du = (rus - Math.round(rus)) * RIV_STEP;
              const rd = Math.sqrt(du * du + dv * dv) / RIV_R;
              const rivet = sstep(1.05, 0.82, rd);
              const rDome = rd < 1 ? Math.sqrt(1 - rd * rd) : 0;
              const ox = sstep(0.42, 0.74, oxideN[idx] + (1 - bandCore) * 0.25 + (1 - sstep(1.5, 1.05, rd)) * 0.12);
              let iT = 0.120 + (gr - 0.5) * 0.050 + (grF - 0.5) * 0.022 + bandCore * 0.075 - ox * 0.035;
              iT += rDome * rivet * 0.10;
              let ir = iT * 0.94, ig = iT * 0.97, ib = iT * 1.07;
              const oil = clamp(ox * 0.6 + (1 - bandCore) * 0.55, 0, 1);
              ir = lerp(ir, 0.070, oil * 0.55); ig = lerp(ig, 0.040, oil * 0.55); ib = lerp(ib, 0.026, oil * 0.55);
              const rivDome = rDome * rivet;
              ir = lerp(ir, 0.205 + rDome * 0.115 + (grF - 0.5) * 0.03, rivDome);
              ig = lerp(ig, 0.218 + rDome * 0.115 + (grF - 0.5) * 0.03, rivDome);
              ib = lerp(ib, 0.245 + rDome * 0.115 + (grF - 0.5) * 0.03, rivDome);
              r = lerp(r, ir, bandMask); g = lerp(g, ig, bandMask); b = lerp(b, ib, bandMask);

              const hBand = 0.70 + bandCore * 0.10 + (grF - 0.5) * 0.03;
              h = lerp(h, hBand, bandMask);
              h = lerp(h, 0.80 + rDome * 0.17, rivet);
              ao = lerp(ao, 0.82 + bandCore * 0.16 - oil * 0.12, bandMask);
              ao = lerp(ao, 0.86 + rDome * 0.12, rivet);
              rough = lerp(rough, 0.36 + ox * 0.26 + (gr - 0.5) * 0.08, bandMask);
              rough = lerp(rough, 0.30 + (1 - rDome) * 0.12, rivet);
              wet = lerp(wet, 0.06 + ox * 0.05, bandMask);
            }

            h = clamp(h, 0.025, 0.98);
            ao = clamp(ao, 0.10, 1.0);
            rough = clamp(rough, 0.26, 0.90);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 11. UPGRADED: Weathered dark umber oak planks — wavy annual rings, knots, long splits, saw bevels, silvered wear, rusted iron nail heads & dark crevice grime (NEVER bright orange)
    wood_planks: {
      size: SIZE,
      normalStrength: 2.05,
      roughness: 0.82,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const TAU = Math.PI * 2;
        const grainA = buildFBMField(s, 3, 32, 4, 1719);
        const warpV = buildFBMField(s, 5, 9, 3, 1723);
        const ringN = buildFBMField(s, 4, 22, 3, 1733);
        const fineG = buildFBMField(s, 7, 96, 3, 1741);
        const grime = buildFBMField(s, 8, 8, 3, 1743);
        const crackF = buildFBMField(s, 2, 26, 3, 1753);
        const grit = buildNoise1Field(s, 210, 1759);
        const numPlanks = 6;

        // Per-plank layout data (butt joints, knots, rusted nail heads)
        const buttU = new Float32Array(numPlanks);
        const knotU = new Float32Array(numPlanks * 2);
        const knotV = new Float32Array(numPlanks * 2);
        const plankNails = [];
        for (let p = 0; p < numPlanks; p++) {
          buttU[p] = hash2(3, p, 1703) > 0.42 ? 0.24 + hash2(5, p, 1709) * 0.52 : -1;
          knotU[p * 2] = 0.14 + hash2(9, p, 1733) * 0.30;
          knotV[p * 2] = 0.26 + hash2(13, p, 1737) * 0.44;
          knotU[p * 2 + 1] = 0.56 + hash2(17, p, 1745) * 0.30;
          knotV[p * 2 + 1] = 0.24 + hash2(19, p, 1751) * 0.50;
          const arr = [];
          const add = (uu, lv) => { if (uu > 0.018 && uu < 0.982) arr.push([uu, lv]); };
          add(0.050, 0.27); add(0.050, 0.73); add(0.950, 0.27); add(0.950, 0.73);
          if (buttU[p] >= 0) {
            add(buttU[p] - 0.030, 0.27); add(buttU[p] - 0.030, 0.73);
            add(buttU[p] + 0.030, 0.27); add(buttU[p] + 0.030, 0.73);
          }
          plankNails.push(arr);
        }

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const pPos = v * numPlanks;
          const pId = Math.floor(pPos);
          const pf = pPos - pId;
          const rand = hash2(0, pId, 1701);
          const edgeV = pf < 1 - pf ? pf : 1 - pf;
          const seam = sstep(0.028, 0.080, edgeV + 0.012 * Math.sin(v * 60 + pId));
          const bev = sstep(0.020, 0.240, edgeV);
          const bU = buttU[pId];
          const nailsHere = plankNails[pId];

          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const gw = grainA[idx], wv = warpV[idx], rn = ringN[idx], fine = fineG[idx], gv = grit[idx];
            const inside = seam * (bU >= 0 ? sstep(0.0035, 0.0115, Math.abs(u - bU)) : 1);

            // ---- Knots & wavy annual rings ----
            let kDist = 9, kCore = 0;
            for (let k = 0; k < 2; k++) {
              const dku = (u - knotU[pId * 2 + k]) * 3.6;
              const dkv = (pf - knotV[pId * 2 + k]) * 1.15;
              const kd2 = dku * dku + dkv * dkv;
              const dk = Math.sqrt(kd2);
              if (dk < kDist) kDist = dk;
              const kc = Math.exp(-kd2 * 26);
              if (kc > kCore) kCore = kc;
            }
            const ringWarp = Math.exp(-kDist * kDist * 12) * (kDist > 0 ? 1 : 0);
            const ringPhase = pf * 7.8 + (gw - 0.5) * 4.4 + (wv - 0.5) * 1.9 + (rn - 0.5) * 1.6 + rand * 7 + ringWarp * 4.2;
            const rings = 0.5 + 0.5 * Math.sin(ringPhase * TAU);
            // long fibrous streaks & splits
            const split = sstep(0.0125, 0.0020, Math.abs(crackF[idx] - 0.5)) * sstep(0.42, 0.60, hash2(11, pId, 1739)) * inside;
            const splitHalo = sstep(0.040, 0.0125, Math.abs(crackF[idx] - 0.5)) * (1 - split) * inside;
            const gr = sstep(0.52, 0.80, grime[idx]);
            const wear = sstep(0.50, 0.76, rings * 0.45 + fine * 0.35 + rn * 0.20 + bev * 0.10);
            // chipped corners / end-grain wear near joints
            const endWear = sstep(0.045, 0.005, Math.min(u, 1 - u)) * sstep(0.35, 0.65, gw);
            const chip = clamp(endWear * (bU >= 0 ? 1 : 0.55), 0, 1);

            // ---- Dark umber oak body ----
            let base = 0.232 * (0.86 + rand * 0.24) + (rings - 0.5) * 0.066 + (gw - 0.5) * 0.048 + (fine - 0.5) * 0.046 + (rn - 0.5) * 0.030 + (gv - 0.5) * 0.026;
            base *= 0.74 + 0.28 * bev;
            let r = base * 1.04, g = base * 0.705, b = base * 0.452;
            // weathered silvered grain on raised wear
            const wk = wear * 0.24;
            r = lerp(r, 0.262, wk); g = lerp(g, 0.228, wk); b = lerp(b, 0.182, wk);
            // exposed lighter fibre lip along splits
            r += splitHalo * 0.022; g += splitHalo * 0.016; b += splitHalo * 0.010;
            // dark knot heart
            const kk = clamp(kCore * 1.25, 0, 1);
            r = lerp(r, 0.092, kk * 0.82); g = lerp(g, 0.058, kk * 0.82); b = lerp(b, 0.036, kk * 0.82);
            // grime, soot & damp stains
            const gk = gr * (0.34 + 0.34 * (1 - inside));
            r = lerp(r, r * 0.52, gk); g = lerp(g, g * 0.50, gk); b = lerp(b, b * 0.48, gk);
            // dark split fissures
            r = lerp(r, 0.030, split * 0.88); g = lerp(g, 0.021, split * 0.88); b = lerp(b, 0.015, split * 0.88);
            // chipped gritty ends
            r = lerp(r, 0.115 + rings * 0.06, chip * 0.55); g = lerp(g, 0.088 + rings * 0.045, chip * 0.55); b = lerp(b, 0.062 + rings * 0.03, chip * 0.55);

            // ---- Deep dark crevice at seams & butt joints ----
            const seamTone = 0.034 + gv * 0.020 + (1 - pf) * 0.0;
            r = lerp(seamTone * 1.02, r, inside); g = lerp(seamTone * 0.82, g, inside); b = lerp(seamTone * 0.64, b, inside);

            // ---- Iron nail heads with corrosion halos ----
            let nailMask = 0, nailDome = 0, nailHalo = 0;
            for (let k = 0; k < nailsHere.length; k++) {
              const nu = nailsHere[k][0] - u;
              const nv = (nailsHere[k][1] - pf) / numPlanks;
              const nd = Math.sqrt(nu * nu + nv * nv);
              const halo = sstep(0.027, 0.0105, nd);
              if (halo > nailHalo) nailHalo = halo;
              if (nd < 0.0108) {
                const nm = sstep(0.0110, 0.0084, nd);
                if (nm > nailMask) {
                  nailMask = nm;
                  nailDome = Math.sqrt(Math.max(0, 1 - (nd / 0.0104) * (nd / 0.0104)));
                  nailHalo = 1;
                }
              }
            }
            // dark damp rust-stained wood around the iron
            const hk = clamp(nailHalo * 0.58 + gr * 0.10, 0, 0.8);
            r = lerp(r, 0.070, hk * 0.55); g = lerp(g, 0.048, hk * 0.55); b = lerp(b, 0.036, hk * 0.55);
            let rough = 0.855 + (fine - 0.5) * 0.09 + gr * 0.06 - wear * 0.04 + chip * 0.05;
            let ao = 0.82 + (rings - 0.5) * 0.08 + bev * 0.08 - split * 0.38 - kCore * 0.12 - gr * 0.08 + (1 - inside) * 0.04;
            let h = 0.46 + (rings - 0.5) * 0.10 + (fine - 0.5) * 0.06 + (gw - 0.5) * 0.05 + (gv - 0.5) * 0.03 - kCore * 0.055 - split * 0.25 + bev * 0.10 - chip * 0.05;
            const hSeam = 0.050 + gv * 0.035;
            h = lerp(hSeam, h, inside);
            ao = lerp(0.14, ao, inside);

            if (nailMask > 0.001) {
              const rust = sstep(0.38, 0.74, grime[idx] * 0.5 + rand * 0.3 + (1 - nailDome) * 0.35);
              let nr = 0.062 + nailDome * 0.125, ng = 0.060 + nailDome * 0.120, nb = 0.066 + nailDome * 0.128;
              nr = lerp(nr, 0.205 + nailDome * 0.05, rust * 0.70);
              ng = lerp(ng, 0.105 + nailDome * 0.03, rust * 0.70);
              nb = lerp(nb, 0.050 + nailDome * 0.015, rust * 0.70);
              r = lerp(r, nr * (0.84 + 0.30 * nailDome + (gv - 0.5) * 0.2), nailMask);
              g = lerp(g, ng * (0.84 + 0.30 * nailDome + (gv - 0.5) * 0.2), nailMask);
              b = lerp(b, nb * (0.84 + 0.30 * nailDome + (gv - 0.5) * 0.2), nailMask);
              h = lerp(h, 0.53 + nailDome * 0.17, nailMask);
              ao = lerp(ao, 0.58 + nailDome * 0.36, nailMask);
              rough = lerp(rough, 0.38 + rust * 0.28 - nailDome * 0.06, nailMask);
            }

            h = clamp(h, 0.025, 0.98);
            ao = clamp(ao, 0.12, 1.0);
            rough = clamp(rough, 0.30, 0.96);
            const wet = clamp(0.04 + gr * 0.08 + (1 - inside) * 0.12 + split * 0.08 - wear * 0.02, 0, 0.26);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 12. UPGRADED: Brushed forged gunmetal steel (clean armor plate, NOT noisy stone!)
    metal_dark: {
      size: SIZE,
      normalStrength: 1.25,
      roughness: 0.32,
      metallic: 0.90,
      gen(buf) {
        const s = buf.size;
        const brush = buildFBMField(s, 6, 128, 2, 769);
        const patina = buildFBMField(s, 8, 8, 3, 787);
        const ding = buildFBMField(s, 22, 22, 2, 797);
        const scratchF = buildNoise1Field(s, 96, 809);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const seamY = smooth(clamp((0.022 - Math.min(v, 1 - v)) / 0.010, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const br = brush[idx];
            const pt = patina[idx];
            const dg = ding[idx];
            const seamX = smooth(clamp((0.022 - Math.min(u, 1 - u)) / 0.010, 0, 1));
            const seam = Math.max(seamX, seamY);
            const scr = scratchF[(y * 2 & (s - 1)) * s + ((x + y * 3) & (s - 1))] > 0.94 ? 0.55 : 0;

            let tone = 0.38 + br * 0.09 + (dg - 0.5) * 0.06 - pt * 0.08 + scr * 0.12;
            tone *= 1.0 - seam * 0.62;
            const r = clamp(tone * 0.94, 0.06, 0.64);
            const g = clamp(tone * 0.98, 0.06, 0.66);
            const b = clamp(tone * 1.08, 0.08, 0.72);
            const h = clamp(0.56 + br * 0.08 + (dg - 0.5) * 0.12 - scr * 0.10 - seam * 0.38, 0.08, 0.96);
            const ao = clamp(0.82 + (dg - 0.5) * 0.12 - pt * 0.14 - seam * 0.58, 0.18, 1.0);
            const rough = clamp(0.26 + pt * 0.18 - scr * 0.08 + seam * 0.35 + (0.5 - br) * 0.06, 0.20, 0.72);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 13. UPGRADED: Sculpted antique hammered gold baroque trim with ORM
    gold_trim: {
      size: SIZE,
      normalStrength: 1.55,
      roughness: 0.28,
      metallic: 0.94,
      gen(buf) {
        const s = buf.size;
        const hammer = buildFBMField(s, 14, 14, 3, 811);
        const grime = buildFBMField(s, 10, 10, 2, 823);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const border = smooth(clamp((0.055 - Math.min(v, 1 - v)) / 0.025, 0, 1))
                       + smooth(clamp((0.022 - Math.abs(v - 0.145)) / 0.012, 0, 1)) * 0.9
                       + smooth(clamp((0.022 - Math.abs(v - 0.855)) / 0.012, 0, 1)) * 0.9;
          const beadV = Math.min(Math.abs(v - 0.10), Math.abs(v - 0.90));
          const tv = (v - 0.5) / 0.32;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const hm = hammer[idx];
            const gr = grime[idx];
            const bandMask = Math.abs(tv) < 1.0 ? 1.0 : 0.0;
            const waveA = Math.sin(u * Math.PI * 12) * 0.42;
            const waveB = -waveA;
            const scrollA = smooth(clamp((0.20 - Math.abs(tv - waveA)) / 0.09, 0, 1)) * bandMask;
            const scrollB = smooth(clamp((0.20 - Math.abs(tv - waveB)) / 0.09, 0, 1)) * bandMask;
            const tu = ((u * 6) % 1) - 0.5;
            const boss = smooth(clamp((0.18 - Math.sqrt(tu * tu * 0.55 + tv * tv * 0.35)) / 0.07, 0, 1)) * bandMask;
            const bu = ((u * 24) % 1) - 0.5;
            const bead = smooth(clamp((0.022 - Math.sqrt((bu / 24) * (bu / 24) + beadV * beadV)) / 0.009, 0, 1));
            const raised = clamp(Math.max(border, scrollA * 0.90, scrollB * 0.90, boss * 0.95, bead), 0, 1);

            const r = lerp(0.30, 0.88 + (hm - 0.5) * 0.12, raised) - gr * 0.09;
            const g = lerp(0.20, 0.68 + (hm - 0.5) * 0.11, raised) - gr * 0.08;
            const b = lerp(0.065, 0.25 + (hm - 0.5) * 0.06, raised) - gr * 0.04;
            const h = clamp(0.18 + raised * 0.58 + (hm - 0.5) * 0.14 + bead * 0.12, 0.08, 1.0);
            const ao = clamp(0.42 + raised * 0.52 - gr * 0.10, 0.24, 1.0);
            const rough = clamp(lerp(0.56, 0.23, raised) + gr * 0.08, 0.20, 0.66);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 14. UPGRADED: Fine neutral woven medieval linen/wool cloth (for clean tinting!)
    cloth: {
      size: SIZE,
      normalStrength: 1.35,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const fold = buildFBMField(s, 4, 4, 3, 839);
        const wear = buildFBMField(s, 18, 18, 3, 853);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const weft = Math.sin(v * Math.PI * 160) * 0.5 + 0.5;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const warp = Math.sin(u * Math.PI * 160) * 0.5 + 0.5;
            const over = (((x >> 1) + (y >> 1)) & 1) ? 0.68 : 0.32;
            const weave = warp * over + weft * (1 - over);
            const f = fold[idx];
            const w = wear[idx];
            const shade = clamp(0.62 + weave * 0.20 + (f - 0.5) * 0.18 + (w - 0.5) * 0.08, 0.42, 0.94);
            const h = clamp(0.28 + weave * 0.36 + f * 0.22, 0.12, 0.92);
            const ao = clamp(0.56 + weave * 0.30 + f * 0.14, 0.38, 1.0);
            const rough = clamp(0.84 + (1 - weave) * 0.12, 0.80, 0.97);
            setPixel(buf, x, y, shade * 1.01, shade, shade * 0.97, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 15. UPGRADED 512: Aged yellowish-grey porous catacomb bone — longitudinal striations, sponge pores, grime-filled cracks, brown age stains, grey calcified patches & dark damp joint crevices
    bone: {
      size: SIZE,
      normalStrength: 1.95,
      roughness: 0.70,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const macro = buildFBMField(s, 4, 4, 4, 1861);
        const grain = buildFBMField(s, 6, 30, 4, 1863);
        const grainF = buildFBMField(s, 16, 80, 3, 1867);
        const stain = buildFBMField(s, 7, 7, 3, 1877);
        const stainF = buildFBMField(s, 18, 18, 3, 1879);
        const poresS = buildNoise1Field(s, 70, 1881);
        const poresF = buildNoise1Field(s, 150, 1883);
        const crackN = buildFBMField(s, 7, 7, 4, 1887);
        const crackN2 = buildFBMField(s, 17, 17, 3, 1889);
        const jointN = buildFBMField(s, 3, 3, 3, 1893);
        const gritPix = buildNoise1Field(s, 220, 1895);

        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const mc = macro[idx], gr = grain[idx], grF = grainF[idx], gP = gritPix[idx];
            const stF = stainF[idx];
            // longitudinal bone striations & fibrous grain
            const stri = (gr - 0.5) * 0.62 + (grF - 0.5) * 0.48 + (gP - 0.5) * 0.30;
            // sponge porosity (two scales of pinholes)
            const pit1 = sstep(0.86, 0.975, poresS[idx]);
            const pit2 = sstep(0.89, 0.99, poresF[idx]);
            const pit = clamp(pit1 * 0.9 + pit2 * 0.6, 0, 1);
            // grime-filled cracks (major + fine crazing)
            const cr1 = sstep(0.0100, 0.0018, Math.abs(crackN[idx] - 0.5));
            const cr2 = sstep(0.0060, 0.0010, Math.abs(crackN2[idx] - 0.5));
            const crack = clamp(Math.max(cr1, cr2 * 0.78), 0, 1);
            // dark damp joint crevice zones (low-frequency)
            const jRaw = jointN[idx] + (stF - 0.5) * 0.07;
            const joint = sstep(0.380, 0.292, jRaw);

            // ---- Aged ivory / yellowish-grey bone body ----
            let shade = 0.528 + (mc - 0.5) * 0.085 + stri * 0.105 + (stF - 0.5) * 0.030;
            let r = clamp(shade * (1.045 + (mc - 0.5) * 0.06), 0.42, 0.585);
            let g = clamp(shade * (0.935 + (mc - 0.5) * 0.03), 0.39, 0.522);
            let b = clamp(shade * (0.765 + (stF - 0.5) * 0.05), 0.305, 0.412);
            // faint mineral veining & tiny pale marrow flecks along striations
            const fleck = sstep(0.80, 0.94, grF) * 0.035;
            r += fleck; g += fleck * 0.92; b += fleck * 0.74;

            // brown age stains & earthy patina
            const st = sstep(0.50, 0.72, stain[idx]);
            r = lerp(r, 0.415, st * 0.55); g = lerp(g, 0.328, st * 0.55); b = lerp(b, 0.210, st * 0.55);
            // grey calcified / weathered patches
            const calc = sstep(0.50, 0.72, stF * 0.6 + (1 - grain[idx]) * 0.5) * (1 - st * 0.6);
            r = lerp(r, 0.500, calc * 0.34); g = lerp(g, 0.488, calc * 0.34); b = lerp(b, 0.428, calc * 0.34);

            // ---- Grime in pores, cracks & joint crevices ----
            r = lerp(r, 0.170, pit * 0.74); g = lerp(g, 0.136, pit * 0.74); b = lerp(b, 0.092, pit * 0.74);
            r = lerp(r, 0.100, crack * 0.90); g = lerp(g, 0.076, crack * 0.90); b = lerp(b, 0.052, crack * 0.90);
            // dark damp joints with greenish-grey mould bloom
            r = lerp(r, 0.160, joint * 0.82); g = lerp(g, 0.124, joint * 0.82); b = lerp(b, 0.084, joint * 0.82);
            const mould = sstep(0.56, 0.78, stF + joint * 0.18) * joint * 0.44;
            r = lerp(r, 0.112, mould); g = lerp(g, 0.132, mould); b = lerp(b, 0.084, mould);

            // ---- Height ----
            const h = clamp(0.585 + (mc - 0.5) * 0.07 + stri * 0.105 - pit * 0.25 - crack * 0.26 - joint * 0.24, 0.08, 0.96);

            // ---- ORM ----
            let ao = 0.82 + (mc - 0.5) * 0.08 + stri * 0.05 - pit * 0.33 - crack * 0.40 - joint * 0.36 - st * 0.04;
            ao = clamp(ao, 0.18, 1.0);

            let rough = 0.68 + (gP - 0.5) * 0.06 + pit * 0.20 + crack * 0.16 + st * 0.12 + joint * 0.16 - calc * 0.04;
            rough = clamp(rough, 0.56, 0.94);

            const wet = clamp(0.03 + joint * 0.22 + pit * 0.10 + crack * 0.06, 0, 0.36);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 16. Pure white 4x4 fallback
    white: {
      size: 4,
      normalStrength: 0.0,
      roughness: 0.5,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            setPixel(buf, x, y, 1, 1, 1, 0.5);
            setORM(buf, x, y, 1, 0.5, 0.5, 0);
          }
        }
      }
    },

    // ========================================================================
    // 32 NEW BESPOKE D2R-GRADE PBR + ORM + NORMAL MATERIALS
    // ========================================================================

    // 17. Stacked irregular fieldstones with deep mortar shadows & emerald moss (100% seamless!)
    stone_rubble_mossy: {
      size: SIZE,
      normalStrength: 2.35,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(8, 5, 1013);
        const warpU = buildFBMField(s, 10, 10, 3, 1021);
        const warpV = buildFBMField(s, 10, 10, 3, 1031);
        const chip = buildFBMField(s, 18, 18, 3, 1039);
        const grit = buildFBMField(s, 32, 32, 4, 1049);
        const mossN = buildFBMField(s, 6, 6, 3, 1061);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.032 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.022 + 1) % 1;
            const sl = evalSlabFast(tbl, wu, wv, 0.017, chip[idx]);
            const inside = sl.inside;
            const bev = Math.sqrt(sl.bevel);
            const gr = grit[idx];
            const mo = mossN[idx];
            const jointMask = 1.0 - smooth(clamp((inside - 0.12) / 0.52, 0, 1));
            const moss = clamp(jointMask * 1.1 * smooth(clamp((mo - 0.40) / 0.24, 0, 1)) + smooth(clamp((mo - 0.64) / 0.20, 0, 1)) * 0.42, 0, 1);

            let r = 0.034 + gr * 0.020;
            let g = 0.036 + gr * 0.020;
            let b = 0.034 + gr * 0.018;

            const warm = hash2(sl.col, sl.row, 1093);
            const tone = 0.19 + sl.id * 0.15 + (gr - 0.5) * 0.14;
            const bm = 0.62 + bev * 0.42;
            const sr = tone * (0.94 + warm * 0.14) * bm;
            const sg = tone * (0.95 + warm * 0.08) * bm;
            const sb = tone * (1.02 - warm * 0.10) * bm;

            r = lerp(r, sr, inside);
            g = lerp(g, sg, inside);
            b = lerp(b, sb, inside);

            r = lerp(r, 0.068 + gr * 0.024, moss * 0.85);
            g = lerp(g, 0.150 + gr * 0.048, moss * 0.85);
            b = lerp(b, 0.056 + gr * 0.020, moss * 0.85);

            const h = clamp(lerp(0.04, 0.56 + bev * 0.22 + gr * 0.22, inside) + moss * 0.05, 0.03, 1.0);
            const ao = clamp(lerp(0.14, 0.72 + bev * 0.28, inside) - moss * 0.10, 0.12, 1.0);
            const rough = clamp(0.89 + (1 - inside) * 0.07 - moss * 0.06, 0.72, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, moss * 0.24);
          }
        }
      }
    },

    // 18. Weathered wet bridge flagstones (Pass 2: flat mottled grit, lichen flecks, hairline cracks, puddles & mud!)
    stone_bridge_wet: {
      size: SIZE,
      normalStrength: 1.75,
      roughness: 0.62,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(6, 3, 1103);
        const warpU = buildFBMField(s, 9, 9, 3, 1109);
        const warpV = buildFBMField(s, 9, 9, 3, 1113);
        const chip = buildFBMField(s, 18, 18, 4, 1117);
        const grain = buildFBMField(s, 32, 32, 4, 1129);
        const poolN = buildFBMField(s, 4, 4, 3, 1151);
        const mossN = buildFBMField(s, 7, 7, 3, 1163);
        const lichenN = buildFBMField(s, 14, 14, 3, 1169);
        const crackN = buildFBMField(s, 16, 16, 4, 1171);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.020 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.020 + 1) % 1;
            const sl = evalSlabFast(tbl, wu, wv, 0.012, chip[idx]);
            const crispBev = Math.pow(sl.bevel, 0.34); // Flat stone tops, zero chocolate-bar puff!
            const gr = grain[idx];
            const crack = smooth(clamp((0.008 - Math.abs(crackN[idx] - 0.5)) / 0.008, 0, 1)) * sl.inside * 0.80;
            const puddle = smooth(clamp((0.40 - poolN[idx]) / 0.14, 0, 1));
            const moss = clamp(
              ((1 - sl.inside) * 0.90 + crack * 0.65) * smooth(clamp((mossN[idx] - 0.44) / 0.22, 0, 1))
              + smooth(clamp((mossN[idx] - 0.68) / 0.18, 0, 1)) * 0.24, 0, 1
            );
            const lichen = smooth(clamp((lichenN[idx] - 0.72) / 0.12, 0, 1)) * sl.inside * (1 - puddle * 0.8);
            const mudGrit = (1 - sl.inside) * (0.45 + gr * 0.55) + smooth(clamp((chip[idx] - 0.68) / 0.22, 0, 1)) * 0.22;

            // Muddy dark joint grit
            let r = 0.072 + gr * 0.028, g = 0.066 + gr * 0.026, b = 0.056 + gr * 0.022;
            const base = 0.175 + sl.id * 0.10 + (gr - 0.5) * 0.105;
            const bm = 0.82 + crispBev * 0.18;
            r = lerp(r, base * 0.97 * bm, sl.inside);
            g = lerp(g, base * 0.97 * bm, sl.inside);
            b = lerp(b, base * 0.99 * bm, sl.inside);

            // Mud dusting & pale grey-sage lichen flecks
            r = lerp(r, 0.135, mudGrit * 0.30); g = lerp(g, 0.112, mudGrit * 0.30); b = lerp(b, 0.084, mudGrit * 0.30);
            r = lerp(r, 0.29, lichen * 0.52); g = lerp(g, 0.31, lichen * 0.52); b = lerp(b, 0.26, lichen * 0.52);

            r *= 1 - crack * 0.54; g *= 1 - crack * 0.54; b *= 1 - crack * 0.50;
            r = lerp(r, 0.065, moss * 0.80); g = lerp(g, 0.132, moss * 0.80); b = lerp(b, 0.052, moss * 0.80);
            r *= 1 - puddle * 0.30; g *= 1 - puddle * 0.28; b *= 1 - puddle * 0.24;

            const h = clamp(lerp(0.10, 0.62 + crispBev * 0.12 + (gr - 0.5) * 0.16 - crack * 0.22, sl.inside), 0.04, 1.0);
            const ao = clamp(lerp(0.28, 0.82 + crispBev * 0.14 - crack * 0.40, sl.inside), 0.16, 1.0);
            const rough = clamp(lerp(0.82 + gr * 0.12, 0.24 + gr * 0.08, puddle) + moss * 0.16, 0.20, 0.95);
            const wet = clamp(puddle * 0.72 + (1 - rough) * 0.12, 0, 0.82);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 19. Rich dark emerald-olive multi-blade grass & fern foliage (for 3D tufts)
    grass_foliage: {
      size: SIZE,
      normalStrength: 1.85,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const base = buildFBMField(s, 12, 12, 3, 1201);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const k = base[row + x];
            setPixel(buf, x, y, 0.055 + k * 0.04, 0.115 + k * 0.075, 0.042 + k * 0.025, 0.16 + k * 0.12);
            setORM(buf, x, y, 0.30 + k * 0.18, 0.90, 0.16 + k * 0.12, 0.05);
          }
        }
        const rng = makeRng(12131);
        for (let i = 0; i < 6200; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const ang = -Math.PI * 0.5 + (rng() - 0.5) * 1.15;
          const len = 18 + rng() * 34;
          const hw = 1.6 + rng() * 1.8;
          const curve = (rng() - 0.5) * len * 0.45;
          const shade = 0.68 + rng() * 0.52;
          stampBlade(buf, mask, cx, cy, ang, len, hw, curve,
            0.05 * shade, 0.115 * shade, 0.04 * shade,
            0.16 * shade, 0.28 * shade, 0.09 * shade,
            0.22, 0.86, 0.88, 0.78, 0.36, 0.94, 0.04, 0.18);
        }
        // Subtle olive fern leaves woven in
        for (let i = 0; i < 520; i++) {
          stampLeaf(buf, mask, rng() * s, rng() * s, rng() * Math.PI * 2, 12 + rng() * 10, 3.8 + rng() * 2.5,
            0.11 + rng() * 0.05, 0.21 + rng() * 0.08, 0.075 + rng() * 0.03, 0.48, 0.82, 0.05);
        }
      }
    },

    // 20. Deeply fissured dark charcoal-brown oak bark with lichen flecks
    bark_oak: {
      size: SIZE,
      normalStrength: 2.35,
      roughness: 0.92,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const warp = buildFBMField(s, 8, 4, 3, 1249);
        const ridge = buildFBMField(s, 22, 5, 4, 1259);
        const plate = buildFBMField(s, 14, 18, 3, 1277);
        const lichen = buildFBMField(s, 10, 10, 3, 1289);
        const grit = buildNoise1Field(s, 128, 1297);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const w = warp[idx];
            const f1 = Math.sin((u * 14 + w * 2.6) * Math.PI * 2) * 0.5 + 0.5;
            const fissure = smooth(clamp((ridge[idx] * 0.65 + f1 * 0.35 - 0.34) / 0.32, 0, 1));
            const sc = plate[idx];
            const gr = grit[idx];
            const lich = smooth(clamp((lichen[idx] - 0.68) / 0.14, 0, 1)) * fissure;

            const tone = 0.09 + fissure * (0.14 + sc * 0.08) + (gr - 0.5) * 0.035;
            let r = tone * 1.12;
            let g = tone * 0.88;
            let b = tone * 0.66;
            // Pale dusty grey-sage lichen flecks & tiny moss wisps
            r = lerp(r, 0.24, lich * 0.62);
            g = lerp(g, 0.29, lich * 0.62);
            b = lerp(b, 0.20, lich * 0.62);

            const h = clamp(0.08 + fissure * 0.68 + sc * 0.16 + (gr - 0.5) * 0.06, 0.04, 1.0);
            const ao = clamp(0.18 + fissure * 0.72 + sc * 0.10, 0.15, 1.0);
            const rough = clamp(0.95 - fissure * 0.07 + lich * 0.04, 0.84, 0.98);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 21. Dense dark woodland leaf cluster canopy texture
    foliage_canopy: {
      size: SIZE,
      normalStrength: 1.75,
      roughness: 0.86,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const back = buildFBMField(s, 8, 8, 3, 1301);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const k = back[row + x];
            setPixel(buf, x, y, 0.035 + k * 0.03, 0.068 + k * 0.05, 0.028 + k * 0.02, 0.10 + k * 0.12);
            setORM(buf, x, y, 0.22 + k * 0.18, 0.92, 0.10 + k * 0.12, 0.0);
          }
        }
        const rng = makeRng(13171);
        for (let i = 0; i < 3400; i++) {
          const layer = i / 3400; // dark shadowed under-leaves -> slightly brighter top leaves
          const cx = rng() * s;
          const cy = rng() * s;
          const ang = rng() * Math.PI * 2;
          const len = 14 + rng() * 14;
          const wid = 6.5 + rng() * 5.5;
          const lum = 0.56 + layer * 0.62 + (rng() - 0.5) * 0.18;
          const warm = rng() < 0.24; // sparse muted olive-brown autumn oak leaf
          const r = (warm ? 0.15 : 0.075) * lum;
          const g = (warm ? 0.165 : 0.165) * lum;
          const b = (warm ? 0.068 : 0.062) * lum;
          stampLeaf(buf, mask, cx, cy, ang, len, wid, r, g, b, 0.18 + layer * 0.68, 0.88 - layer * 0.12, 0.04);
        }
      }
    },

    // 22. UPGRADED 512: Pitted dark granite boulder — mineral-flecked blocky rock planes, hairline cracks, pale sage / ochre lichen crusts & thick bumpy dark olive-emerald moss cushions in crevices
    moss_boulder: {
      size: SIZE,
      normalStrength: 2.55,
      roughness: 0.84,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const planes = buildVoronoiField(s, 6, 1361, 0.86);
        const microF = buildVoronoiField(s, 16, 1367, 0.90);
        const grit = buildFBMField(s, 30, 30, 4, 1373);
        const gritF = buildFBMField(s, 98, 98, 3, 1377);
        const speck = buildNoise1Field(s, 160, 1381);
        const pores = buildNoise1Field(s, 84, 1383);
        const mossN = buildFBMField(s, 5, 5, 4, 1399);
        const mossF = buildFBMField(s, 22, 22, 3, 1403);
        const mossBump = buildNoise1Field(s, 150, 1407);
        const lichenN = buildFBMField(s, 14, 14, 4, 1409);
        const crackN = buildFBMField(s, 10, 10, 3, 1411);
        const edgeP = planes.edge, idP = planes.id;
        const edgeM = microF.edge, idM = microF.id;

        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const gr = grit[idx], grF = gritF[idx], sp = speck[idx], po = pores[idx];
            const pid = idP[idx], mid = idM[idx];
            const plEdge = sstep(0.0, 0.080, edgeP[idx] + (grF - 0.5) * 0.030);
            const mEdge = sstep(0.0, 0.045, edgeM[idx] + (grF - 0.5) * 0.020);
            const crack = sstep(0.014, 0.002, Math.abs(crackN[idx] - 0.5));
            const crev = clamp((1 - plEdge) * 0.92 + crack * 0.72 + (1 - mEdge) * 0.22, 0, 1);
            const pit = sstep(0.865, 0.975, po) * 0.8 + sstep(0.905, 0.99, sp) * 0.5;

            // ---- Pitted dark granite with mica / biotite flecks ----
            let base = 0.205 + (pid - 0.5) * 0.074 + (mid - 0.5) * 0.040 + (gr - 0.5) * 0.058 + (grF - 0.5) * 0.040;
            base += sp > 0.88 ? 0.080 : sp < 0.12 ? -0.048 : 0;
            base *= (0.60 + 0.40 * plEdge) * (1 - pit * 0.34);
            let r = base * (0.96 + (pid - 0.5) * 0.10);
            let g = base * 0.975;
            let b = base * (1.00 - (pid - 0.5) * 0.06);
            // dark damp seams & fissures
            r = lerp(r, 0.032, crev * 0.72); g = lerp(g, 0.033, crev * 0.72); b = lerp(b, 0.032, crev * 0.70);

            // ---- Thick creeping moss cushions: concentrated in crevices, low planes & damp patches ----
            const mossRaw = mossN[idx] + crev * 0.18 + (mossF[idx] - 0.5) * 0.20 + (pid - 0.5) * 0.05;
            const moss = clamp(sstep(0.52, 0.63, mossRaw) * (0.68 + 0.32 * sstep(0.34, 0.64, mossF[idx])), 0, 1);
            const bump = mossBump[idx];
            const lump = 0.5 + 0.5 * Math.sin((mossF[idx] * 2.3 + bump * 1.5 + pid * 3.1) * Math.PI * 2);
            const mShade = 0.72 + 0.44 * lump + (grF - 0.5) * 0.18;
            let mr = (0.056 + mossF[idx] * 0.034) * mShade;
            let mg = (0.112 + mossF[idx] * 0.070) * mShade;
            let mb = (0.040 + mossF[idx] * 0.022) * mShade;
            // sun-dried yellow-olive tips on the highest moss lumps
            const tip = sstep(0.62, 0.86, lump) * sstep(0.50, 0.70, mossF[idx]) * 0.38;
            mr = lerp(mr, 0.150, tip); mg = lerp(mg, 0.195, tip); mb = lerp(mb, 0.060, tip);
            // deep shadow where moss meets rock & inside crevices
            const mCrev = clamp((1 - plEdge) * 0.7 + crack * 0.5, 0, 1) * 0.42;
            r = lerp(r, mr * (1 - mCrev), moss * 0.94);
            g = lerp(g, mg * (1 - mCrev), moss * 0.94);
            b = lerp(b, mb * (1 - mCrev), moss * 0.94);

            // crusty lichen blotches on exposed bare granite (pale sage-grey & ochre)
            const lichRaw = sstep(0.66, 0.74, lichenN[idx] + (grF - 0.5) * 0.08) * (1 - moss * 0.94) * sstep(0.20, 0.55, edgeP[idx]);
            const lichPale = lichRaw * (1 - sstep(0.78, 0.86, lichenN[idx]));
            const lichOchre = lichRaw * sstep(0.78, 0.86, lichenN[idx]);
            const lk = lichPale * 0.58;
            r = lerp(r, 0.325 + (sp - 0.5) * 0.07, lk); g = lerp(g, 0.345 + (grF - 0.5) * 0.06, lk); b = lerp(b, 0.265 + (sp - 0.5) * 0.05, lk);
            const ok = lichOchre * 0.52;
            r = lerp(r, 0.365 + (sp - 0.5) * 0.06, ok); g = lerp(g, 0.305 + (grF - 0.5) * 0.05, ok); b = lerp(b, 0.150, ok);

            // ---- Height ----
            let hRock = 0.50 + (pid - 0.5) * 0.11 + (mid - 0.5) * 0.065 + (gr - 0.5) * 0.085 + (grF - 0.5) * 0.045 + plEdge * 0.10 - crack * 0.22 - pit * 0.11 + (sp - 0.5) * 0.02;
            hRock = lerp(0.13, hRock, sstep(0.0, 1.0, Math.pow(plEdge, 0.72)) * (1 - crack * 0.55));
            let hMoss = 0.44 + mossF[idx] * 0.10 + bump * 0.11 + (lump - 0.5) * 0.09 + crev * 0.06;
            const h = clamp(lerp(hRock, Math.max(hRock, hMoss) + 0.03, moss) + pit * (1 - moss) * 0.0, 0.06, 0.99);

            // ---- ORM ----
            let ao = 0.84 - crev * 0.52 - pit * 0.20 + (pid - 0.5) * 0.08 - lichRaw * 0.04;
            const aoMoss = 0.80 - crev * 0.30 + (lump - 0.5) * 0.22 + (bump - 0.5) * 0.10;
            ao = lerp(ao, aoMoss, moss * 0.92);
            ao = clamp(ao, 0.16, 1.0);

            let rough = 0.86 + (gr - 0.5) * 0.08 - lichRaw * 0.08;      // granite 0.80..0.92, lichen drier crust
            rough = lerp(rough, 0.80 + (bump - 0.5) * 0.12 + (lump - 0.5) * 0.06, moss); // moss 0.70..0.86
            rough = clamp(rough, 0.66, 0.95);

            const wet = clamp(0.04 + crev * 0.14 + moss * (0.28 + 0.18 * bump) + lichRaw * 0.03, 0, 0.52);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 23. UPGRADED 512: D2R campfire Warrior battle-scarred gunmetal hammered steel — 2x2 overlapping riveted armor plates, chamfered bevels, worn rim lips, multi-scale peen dimples, crisp anisotropic brushing, bright diagonal/horizontal battle scratches, edge nicks & dark oiled carbon grime around seams and aged-iron/brass rivets
    steel_burnished: {
      size: SIZE,
      normalStrength: 2.25,
      roughness: 0.30,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const areaMask = s * s - 1;
        const brush = buildFBMField(s, 172, 6, 2, 1911);
        const brushF = buildNoise1Field(s, 300, 1913);
        const sheen = buildFBMField(s, 5, 5, 3, 1917);
        const plateN = buildFBMField(s, 9, 9, 3, 1919);
        const dingN = buildFBMField(s, 28, 28, 3, 1921);
        const scrN = buildFBMField(s, 54, 14, 2, 1923);
        const scrN2 = buildFBMField(s, 96, 9, 2, 1927);
        const oilN = buildFBMField(s, 8, 8, 3, 1931);
        const nickN = buildNoise1Field(s, 128, 1937);
        const hammer = buildVoronoiField(s, 11, 1933, 0.92);
        const hammerFine = buildVoronoiField(s, 23, 1943, 0.88);
        const hD1 = hammer.d1;
        const hD2 = hammerFine.d1;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const br = brush[idx] * 0.58 + brushF[idx] * 0.42;
            const sh = sheen[idx], pn = plateN[idx], dg = dingN[idx];
            const gP = brushF[(idx + 977) & areaMask];

            // ---- 2x2 overlapping riveted armor plates: seams at u/v = 0 and 0.5 ----
            const su = u - Math.round(u * 2) * 0.5;
            const sv = v - Math.round(v * 2) * 0.5;
            const au = su < 0 ? -su : su;
            const av = sv < 0 ? -sv : sv;
            const sdist = au < av ? au : av;
            const plId = (u > 0.5 ? 1 : 0) + (v > 0.5 ? 2 : 0);
            const plRnd = hash2(plId, 3, 1941);
            const lapStep = (plId & 1 ? 0.018 : -0.012) + (plId > 1 ? 0.010 : -0.010);
            const seamW = 0.0105;
            const seam = sstep(seamW + 0.0052, seamW - 0.0026, sdist + (dg - 0.5) * 0.0032);
            const edgeD = sdist - seamW;
            const bevel = sstep(0.0, 0.048, edgeD);
            const lip = sstep(0.002, 0.012, edgeD) * (1 - sstep(0.012, 0.029, edgeD));
            const edgeWear = lip * (0.58 + 0.42 * sh);
            const seamGrime = sstep(0.088, 0.015, sdist);

            // ---- Multi-scale hammered peen dimples (coarse irregular + fine planishing) ----
            const hd = hD1[idx];
            const dShift = hammer.id[idx] - 0.5;
            const dStr = 0.30 + 0.70 * Math.abs(dShift) * 2;
            const dimple = sstep(0.39, 0.05, hd) * (1 - seam * 0.72) * dStr;
            const dimpleRim = sstep(0.51, 0.37, hd) * (1 - sstep(0.37, 0.25, hd)) * (1 - seam) * (0.45 + 0.55 * dStr);
            const fd = hD2[idx];
            const fineDimple = sstep(0.34, 0.06, fd) * (1 - seam * 0.8) * (0.35 + 0.65 * hammerFine.id[idx]);

            // ---- Crisp battle scratches (horizontal & sheared diagonal) with faint burr highlight ----
            const sA = Math.abs(scrN[idx] - 0.5);
            const diagIdx1 = (((y + x) & mask) * s) + x;
            const diagIdx2 = (((y - (x >> 1) + s) & mask) * s) + x;
            const sB = Math.abs(scrN2[diagIdx1] - 0.5);
            const sC = Math.abs(scrN2[diagIdx2] - 0.5);
            const scrMaskA = sstep(0.36, 0.58, sh + (plRnd - 0.5) * 0.30);
            const scratchA = sstep(0.0125, 0.0020, sA) * scrMaskA;
            const scratchB = sstep(0.0092, 0.0016, sB) * sstep(0.42, 0.62, oilN[idx] + 0.12);
            const scratchC = sstep(0.0068, 0.0012, sC) * sstep(0.52, 0.72, pn + 0.08);
            const scratch = clamp(Math.max(scratchA, scratchB, scratchC * 0.85), 0, 1);
            const burr = clamp(Math.max(
              sstep(0.022, 0.013, sA) * (1 - sstep(0.013, 0.008, sA)) * scrMaskA,
              sstep(0.018, 0.010, sB) * (1 - sstep(0.010, 0.006, sB))
            ), 0, 1);
            const nick = sstep(0.952, 0.992, nickN[idx]) * (0.55 + 0.45 * sstep(0.08, 0.01, edgeD));

            // ---- Domed iron / subtly aged-brass rivets flanking every seam ----
            const rvV = (v - 0.0625) - Math.round((v - 0.0625) / 0.125) * 0.125;
            const rvU = (u - 0.0625) - Math.round((u - 0.0625) / 0.125) * 0.125;
            const dV = Math.sqrt((au - 0.0275) * (au - 0.0275) + rvV * rvV);
            const dU = Math.sqrt((av - 0.0275) * (av - 0.0275) + rvU * rvU);
            const rd = dV < dU ? dV : dU;
            const rivet = sstep(0.0130, 0.0092, rd);
            const dome = rd < 0.0128 ? Math.sqrt(Math.max(0, 1 - (rd / 0.0125) * (rd / 0.0125))) : 0;
            const rivHalo = sstep(0.038, 0.012, rd) * (1 - rivet);
            const brassMix = ((((Math.round((u + v) * 8) & 1) === 0) ? 0.28 : 0.08)) * rivet;

            const grime = sstep(0.49, 0.78, oilN[idx]);
            const oil = clamp(grime * 0.56 + seamGrime * 0.56 + rivHalo * 0.48 + dimple * 0.14 + fineDimple * 0.06, 0, 1);

            // ---- Gunmetal steel albedo (cool dark slate-silver with bright edge wear & battle scratches) ----
            let tone = 0.365 + lapStep * 0.5 + (plRnd - 0.5) * 0.075 + (br - 0.5) * 0.135 + (sh - 0.5) * 0.082 + (pn - 0.5) * 0.044 + (gP - 0.5) * 0.026;
            tone += edgeWear * 0.095 - dimple * 0.042 + dimpleRim * 0.030 - fineDimple * 0.016 + dShift * 0.020 + scratch * 0.185 + burr * 0.040 - nick * 0.075;
            tone *= 0.88 + 0.12 * bevel;
            let r = tone * 0.890;
            let g = tone * 0.945;
            let b = tone * 1.065;

            // dark oiled carbon grime / soot patina in seams, around rivets & peen hollows
            const oilK = oil * 0.68;
            r = lerp(r, 0.068 + (pn - 0.5) * 0.020, oilK * 0.82);
            g = lerp(g, 0.060 + (pn - 0.5) * 0.018, oilK * 0.82);
            b = lerp(b, 0.056 + (pn - 0.5) * 0.016, oilK * 0.78);

            // deep oiled crevice seam
            r = lerp(r, 0.020, seam * 0.94);
            g = lerp(g, 0.020, seam * 0.94);
            b = lerp(b, 0.024, seam * 0.94);

            // rivet heads (worn domed iron with occasional subtle aged-brass sheen)
            if (rivet > 0.001) {
              const rrTone = (0.275 + dome * 0.24 + (gP - 0.5) * 0.06) * (0.90 + 0.10 * (1 - oil * 0.55));
              let rr = rrTone * 0.90, rg = rrTone * 0.96, rb = rrTone * 1.08;
              rr = lerp(rr, rrTone * 1.18, brassMix);
              rg = lerp(rg, rrTone * 0.94, brassMix);
              rb = lerp(rb, rrTone * 0.56, brassMix);
              r = lerp(r, rr, rivet);
              g = lerp(g, rg, rivet);
              b = lerp(b, rb, rivet);
            }

            // ---- Height ----
            let hPlate = 0.555 + lapStep + bevel * 0.100 + lip * 0.058 - dimple * 0.105 + dimpleRim * 0.028 - fineDimple * 0.036 + (dg - 0.5) * 0.036 + (br - 0.5) * 0.026 - scratch * 0.055 + burr * 0.018 - nick * 0.048;
            let h = lerp(hPlate, 0.055 + dg * 0.02, seam);
            h = lerp(h, 0.805 + dome * 0.155, rivet);
            h = clamp(h, 0.04, 0.985);

            // ---- ORM (roughness strictly ~0.24-0.58) ----
            let ao = 0.84 + bevel * 0.10 + lip * 0.06 - dimple * 0.14 - fineDimple * 0.05 - scratch * 0.11 - nick * 0.12 - oil * 0.18;
            ao = lerp(ao, 0.14, seam);
            ao = lerp(ao, 0.84 + dome * 0.14, rivet);
            ao = clamp(ao, 0.12, 1.0);

            let rough = 0.275 + (plRnd - 0.5) * 0.042 + (br - 0.5) * 0.068 - edgeWear * 0.050 - scratch * 0.045 + dimple * 0.080 + fineDimple * 0.030 + oil * 0.245 + nick * 0.120;
            rough = lerp(rough, 0.56, seam * 0.85);
            rough = lerp(rough, 0.36 - dome * 0.07, rivet * 0.78);
            rough = clamp(rough, 0.24, 0.58);

            const wet = clamp(0.03 + oil * 0.10 + seam * 0.08, 0, 0.22);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 23b. NEW: Glossy obsidian-charcoal arachnid carapace — overlapping arched chitin plates with ribbed micro-striae, central keel, organic pitting, deep underlap seams, low roughness & wet specular sheen (NEVER neon mint)
    chitin_dark: {
      size: SIZE,
      normalStrength: 2.15,
      roughness: 0.30,
      metallic: 0.12,
      gen(buf) {
        const s = buf.size;
        const TAU = Math.PI * 2;
        const warpU = buildFBMField(s, 5, 5, 3, 9301);
        const warpV = buildFBMField(s, 6, 6, 3, 9303);
        const ribN = buildFBMField(s, 6, 20, 3, 9311);
        const sheenN = buildFBMField(s, 5, 5, 3, 9313);
        const pitS = buildNoise1Field(s, 70, 9317);
        const pitF = buildNoise1Field(s, 150, 9319);
        const speckN = buildNoise1Field(s, 220, 9323);
        const plateN = buildFBMField(s, 10, 10, 2, 9329);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const shn = sheenN[idx], pn = plateN[idx], spk = speckN[idx];

            // periodic u-domain warp so plates bulge organically
            const uw = u + (warpU[idx] - 0.5) * 0.030 + 0.012 * Math.sin(v * TAU * 2);
            const uwm = uw - Math.floor(uw);

            // ---- Overlapping arched tergite plates (4 per tile, chevron-down rims) ----
            const chev = 0.085 * Math.cos((uwm - 0.5) * TAU) + 0.030 * Math.cos((uwm - 0.5) * TAU * 2 + 0.6);
            const pv = v * 4 + chev + (warpV[idx] - 0.5) * 0.10 + 0.040 * Math.sin(uwm * TAU * 3);
            const pidF = Math.floor(pv);
            const pidW = ((pidF % 4) + 4) % 4;
            const pf = pv - pidF;                                  // 0 = tuck-under seam at top, 1 = lower overlapping rim
            const pidR = hash2(pidW, 7, 9337);
            const rise = sstep(0.0, 0.24, pf);
            const drop = 1 - sstep(0.80, 0.985, pf);
            const arch = rise * drop;                               // main plate dome profile 0..1
            const seamCut = sstep(0.0, 0.085, pf) * sstep(1.0, 0.90, pf);
            const gap = 1 - seamCut;                                // 1 in the dark underlap seams
            const topSeam = sstep(0.090, 0.0, pf);
            const lowerLip = sstep(0.950, 1.0, pf);

            // rounded cross-section across u + central keel ridge
            const domeU = 0.5 + 0.5 * Math.cos((uwm - 0.5) * TAU);
            const keel = Math.pow(Math.max(0, domeU), 10);

            // ---- Ribbed chitin micro-sculpture (transverse ribs following plate curvature + longitudinal striae) ----
            const ribPhase = (pf * 7.2 + 0.32 * Math.cos((uwm - 0.5) * TAU * 2) + ribN[idx] * 1.5 + pidR * 3.0) * TAU;
            const ribSharp = Math.pow(0.5 + 0.5 * Math.sin(ribPhase), 0.62);
            const stria = 0.5 + 0.5 * Math.sin((uwm * 30 + 1.4 * ribN[idx] + 0.8 * pf) * TAU);
            const rimLip = sstep(0.86, 0.93, pf) * sstep(0.995, 0.955, pf);

            // organic pitting & pores on the plates
            const pit1 = sstep(0.845, 0.965, pitS[idx]);
            const pit2 = sstep(0.885, 0.990, pitF[idx]);
            const pitM = clamp(pit1 * 0.85 + pit2 * 0.55, 0, 1) * (1 - gap * 0.82);

            // ---- Albedo: dark obsidian-charcoal chitin with cool blue-violet sheen ----
            const plateShade = 0.74 + 0.26 * arch;
            let tone = (0.067 + pidR * 0.022 + arch * 0.021 + domeU * 0.016 + (ribSharp - 0.5) * 0.024 + (stria - 0.5) * 0.008 + (shn - 0.5) * 0.012 + (pn - 0.5) * 0.007) * plateShade;
            tone += spk > 0.93 ? 0.014 : spk < 0.07 ? -0.006 : 0;
            let r = tone * 0.88;
            let g = tone * 0.96;
            let b = tone * 1.06;
            // keel & polished rim sheen (cool blue-violet)
            r += keel * 0.016; g += keel * 0.019; b += keel * 0.027;
            r += rimLip * 0.014; g += rimLip * 0.016; b += rimLip * 0.021;
            // blue-violet specular tint on rib crests
            const crest = sstep(0.60, 0.92, ribSharp) * arch;
            r += crest * 0.007; g += crest * 0.009; b += crest * 0.017;
            // pitting slightly darkens the shell
            const pk = 1 - pitM * 0.50;
            r *= pk; g *= pk; b *= pk;
            // deep seam underlap: nearly black
            const gapK = gap * 0.92;
            r = lerp(r, 0.016, gapK); g = lerp(g, 0.017, gapK); b = lerp(b, 0.021, gapK);

            // ---- Height: raised glossy plates (0.94) -> deep tucked seams (0.05) ----
            let h = 0.22 + arch * 0.58 + domeU * 0.10 + (ribSharp - 0.5) * 0.090 * arch + (stria - 0.5) * 0.020 + keel * 0.06 - pitM * 0.105;
            h = lerp(h, 0.052 + pit2 * 0.020, gap * 0.94);
            h = clamp(h, 0.03, 0.99);

            // ---- ORM ----
            let ao = 0.80 + arch * 0.12 + domeU * 0.05 + ribSharp * 0.03 - pitM * 0.31;
            ao = lerp(ao, 0.16, gap * 0.94);
            ao = clamp(ao, 0.12, 1.0);

            let rough = 0.272 + (1 - arch) * 0.050 + (1 - ribSharp) * 0.046 - domeU * 0.020 - rimLip * 0.032 - crest * 0.028 + pitM * 0.115 + gap * 0.13 - (shn - 0.5) * 0.050;
            rough = clamp(rough, 0.22, 0.48);

            // specular wetness: glossy living carapace 0.40..0.70
            let wet = 0.40 + 0.16 * domeU + 0.10 * arch + 0.12 * (shn - 0.30) - pitM * 0.10 + gap * 0.12 - 0.04;
            wet = clamp(wet, 0.40, 0.70);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 24. UPGRADED 512: Crisp 4-in-1 interlocking dark iron mail rings — tubular wire cross-section, true over/under weave depth, specular crowns, deep crevice AO & subtle oiled tarnish / tiny rust flecks
    steel_chainmail: {
      size: SIZE,
      normalStrength: 2.55,
      roughness: 0.28,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const cols = 14;
        const rows = 22;
        const grime = buildFBMField(s, 8, 8, 3, 1481);
        const rustN = buildFBMField(s, 20, 20, 3, 1489);
        const wireNoise = buildNoise1Field(s, 220, 1493);
        const total = s * s;
        for (let i = 0; i < total; i++) {
          buf.albedo[i * 4] = 6; buf.albedo[i * 4 + 1] = 6; buf.albedo[i * 4 + 2] = 8; buf.albedo[i * 4 + 3] = 255;
          buf.height[i] = 0.025;
          buf.orm[i * 4] = 16; buf.orm[i * 4 + 1] = 240; buf.orm[i * 4 + 2] = 6; buf.orm[i * 4 + 3] = 0;
        }
        buf.ormWritten = true;

        const cellW = s / cols;
        const cellH = s / rows;
        const rx = cellW * 0.45;
        const ry = cellH * 0.58;
        const thick = cellW * 0.095;
        const bound = Math.ceil(Math.max(rx, ry) + thick) + 2;

        for (let r = -1; r <= rows + 1; r++) {
          const isOdd = (r & 1) !== 0;
          const stagger = isOdd ? cellW * 0.5 : 0;
          const tilt = isOdd ? 0.34 : -0.34;
          const ct = Math.cos(tilt);
          const st = Math.sin(tilt);
          const cy = (r + 0.5) * cellH;
          for (let c = -1; c <= cols + 1; c++) {
            const cx = (c + 0.5) * cellW + stagger;
            const ringSeed = hash2(((c % cols) + cols) % cols, ((r % rows) + rows) % rows, 1487);
            const ringTone = 0.80 + ringSeed * 0.34;
            for (let dy = -bound; dy <= bound; dy++) {
              const iy = (Math.round(cy + dy) + s * 4) & mask;
              const yRow = iy * s;
              for (let dx = -bound; dx <= bound; dx++) {
                const lx = dx * ct + dy * st;
                const ly = -dx * st + dy * ct;
                const ex = lx / rx;
                const ey = ly / ry;
                const ell = Math.sqrt(ex * ex + ey * ey);
                const distFromWire = Math.abs(ell - 0.83) * rx;
                if (distFromWire > thick) continue;
                const ix = (Math.round(cx + dx) + s * 4) & mask;
                const idx = yRow + ix;
                const uTube = distFromWire / thick;
                const wireProf = Math.sqrt(Math.max(0, 1 - uTube * uTube));
                // True 4-in-1 over/under weave tilt: upper/lower halves interlock naturally
                const overUnder = Math.sin(Math.atan2(ey, ex) * 2.0) * 0.08 + (ex * 0.14);
                const weaveH = clamp(0.28 + wireProf * 0.58 + overUnder, 0.08, 0.98);
                if (weaveH < buf.height[idx]) continue;

                const gr = grime[idx];
                const wn = wireNoise[idx] - 0.5;
                // Bright worn specular metallic crown along center spine of each wire
                const crown = Math.pow(wireProf, 2.2);
                const tarnish = sstep(0.45, 0.85, gr);
                const rust = sstep(0.76, 0.92, rustN[idx]) * (1 - crown * 0.65) * 0.42;

                const baseTone = (0.19 + wireProf * 0.30 + crown * 0.22 + wn * 0.05 - tarnish * 0.10) * ringTone;
                let red = baseTone * 0.91;
                let grn = baseTone * 0.96;
                let blu = baseTone * 1.07;
                // Dark oiled tarnish & subtle iron rust flecks in recesses
                red = lerp(red, 0.26, rust * 0.55);
                grn = lerp(grn, 0.115, rust * 0.55);
                blu = lerp(blu, 0.06, rust * 0.55);

                const ao = clamp(0.24 + wireProf * 0.64 + overUnder * 0.45 - tarnish * 0.12, 0.14, 1.0);
                const rough = clamp(0.20 + (1 - crown) * 0.12 + tarnish * 0.10 + rust * 0.14 + wn * 0.04, 0.20, 0.44);
                setPixel(buf, ix, iy, red, grn, blu, weaveH);
                setORM(buf, ix, iy, ao, rough, weaveH, tarnish * 0.06);
              }
            }
          }
        }
      }
    },

    // 25. UPGRADED 512: D2R Sorceress aged hammered antique gold — fluted borders, ornate gothic quatrefoil/scrollwork relief with crisp bevelled edges, raised tiny bead rivets, hammered micro-texture & deep dark umber patina recesses
    gold_filigree: {
      size: SIZE,
      normalStrength: 2.35,
      roughness: 0.30,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const patina = buildFBMField(s, 10, 10, 3, 1511);
        const micro = buildNoise1Field(s, 160, 1517);
        const peen = buildVoronoiField(s, 26, 1523, 0.88);
        const TAU = Math.PI * 2;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 4) % 1) - 0.5;
          // Fluted top & bottom border bands
          const bDist = Math.min(Math.abs(v - 0.085), Math.abs(v - 0.915));
          const borderBase = sstep(0.055, 0.036, bDist);
          const borderRim = sstep(0.013, 0.004, Math.abs(bDist - 0.040));
          const vInner = (v < 0.085 || v > 0.915) ? 1 : 0;
          const edgeTrim = sstep(0.016, 0.004, Math.min(Math.abs(v - 0.025), Math.abs(v - 0.975)));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const pt = patina[idx];
            const mc = micro[idx] - 0.5;
            const tu = ((u * 4) % 1) - 0.5;
            // Fine vertical reeding/fluting inside border bands
            const flute = (Math.sin(u * TAU * 48) * 0.5 + 0.5) * borderBase * (1 - borderRim);
            // Tiny raised bead rivets along border edges
            const bu = ((u * 24) % 1) - 0.5;
            const beadTop = sstep(0.014, 0.005, Math.hypot(bu / 24, bDist - 0.040));

            // Repeating gothic quatrefoil + curling acanthus scrollwork + diamond frame
            const rad = Math.hypot(tu, tv);
            const ang = Math.atan2(tv, tu);
            const qDist = Math.abs(rad - (0.275 + 0.088 * Math.cos(ang * 4)));
            const quatrefoil = sstep(0.056, 0.018, qDist);
            const qCrest = sstep(0.028, 0.005, qDist);
            const diamondDist = Math.abs(Math.abs(tu) + Math.abs(tv) - 0.465);
            const diamond = sstep(0.046, 0.014, diamondDist);
            const dCrest = sstep(0.022, 0.004, diamondDist);
            const innerRing = sstep(0.026, 0.008, Math.abs(rad - 0.145));
            const cornerBead = sstep(0.068, 0.022, Math.hypot(Math.abs(tu) - 0.48, Math.abs(tv) - 0.48));
            const scrollWave = Math.abs(rad - (0.37 + 0.045 * Math.sin(ang * 8 + rad * 12)));
            const filigree = sstep(0.026, 0.007, scrollWave) * (1 - vInner * 0.45);
            const bossDome = rad < 0.115 ? Math.sqrt(Math.max(0, 1 - (rad / 0.115) * (rad / 0.115))) : 0;
            const boss = sstep(0.118, 0.090, rad);

            // Crisp layered relief height
            const mainRelief = clamp(Math.max(
              quatrefoil * 0.90,
              diamond * 0.85,
              innerRing * 0.78,
              filigree * 0.62,
              boss * (0.72 + bossDome * 0.28),
              borderRim * 0.96,
              flute * 0.72,
              beadTop * 1.0,
              cornerBead * 0.92,
              edgeTrim * 0.84
            ), 0, 1);
            const crest = clamp(Math.max(qCrest, dCrest, bossDome * 0.85, beadTop, borderRim * 0.9, cornerBead * 0.7), 0, 1);
            const peenDimple = sstep(0.36, 0.04, peen.d1[idx]) * (0.30 + 0.70 * peen.id[idx]);
            const dirt = clamp(sstep(0.42, 0.84, pt) * (1 - crest * 0.65) + (1 - mainRelief) * 0.55, 0, 1);

            // Rich aged antique gold (dark umber recesses -> burnished warm gold crests, zero neon yellow)
            let r = lerp(0.16, 0.78 + crest * 0.12 + mc * 0.05 - peenDimple * 0.04, mainRelief);
            let g = lerp(0.10, 0.56 + crest * 0.10 + mc * 0.04 - peenDimple * 0.03, mainRelief);
            let b = lerp(0.032, 0.195 + crest * 0.05 + mc * 0.02 - peenDimple * 0.015, mainRelief);
            // Deep burnt-umber patina pooling in recessed crevices
            r = lerp(r, 0.12, dirt * 0.52);
            g = lerp(g, 0.072, dirt * 0.52);
            b = lerp(b, 0.024, dirt * 0.48);

            const h = clamp(0.10 + mainRelief * 0.68 + crest * 0.16 - peenDimple * 0.045 + mc * 0.020, 0.05, 0.99);
            const ao = clamp(0.22 + mainRelief * 0.64 + crest * 0.12 - dirt * 0.16, 0.18, 1.0);
            const rough = clamp(lerp(0.56, 0.24, crest) + dirt * 0.14 + peenDimple * 0.04 + mc * 0.04, 0.22, 0.58);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 26. Dark antique hammered bronze with crisp engraved verdigris crevices
    bronze_engraved: {
      size: SIZE,
      normalStrength: 1.85,
      roughness: 0.40,
      metallic: 0.84,
      gen(buf) {
        const s = buf.size;
        const brush = buildFBMField(s, 72, 8, 2, 1553);
        const tarnish = buildFBMField(s, 9, 9, 3, 1567);
        const peenF = buildFBMField(s, 28, 28, 2, 1579);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 4) % 1) - 0.5;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const tu = ((u * 4) % 1) - 0.5;
            const gr = brush[idx] * 0.5 + peenF[idx] * 0.5;
            const groove = clamp(
              smooth(clamp((0.036 - Math.abs(Math.abs(tu) + Math.abs(tv) - 0.34)) / 0.016, 0, 1)) +
              smooth(clamp((0.022 - Math.abs(Math.hypot(tu, tv) - 0.16)) / 0.010, 0, 1)) * 0.85, 0, 1
            );
            const verd = clamp(groove * 0.90 + smooth(clamp((tarnish[idx] - 0.65) / 0.16, 0, 1)) * 0.42, 0, 1);

            let r = 0.48 + (gr - 0.5) * 0.14 - tarnish[idx] * 0.08;
            let g = 0.35 + (gr - 0.5) * 0.11 - tarnish[idx] * 0.06;
            let b = 0.18 + (gr - 0.5) * 0.06 - tarnish[idx] * 0.03;
            r = lerp(r, 0.12, verd * 0.78);
            g = lerp(g, 0.32, verd * 0.78);
            b = lerp(b, 0.25, verd * 0.78);

            const h = clamp(0.62 + (gr - 0.5) * 0.12 - groove * 0.44, 0.10, 0.96);
            const ao = clamp(0.86 - groove * 0.56 - tarnish[idx] * 0.08, 0.24, 1.0);
            const rough = clamp(lerp(0.30, 0.86, verd), 0.26, 0.90);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 27. Soot-blackened hand-hammered wrought iron (braziers, anvils, weapons)
    iron_forged: {
      size: SIZE,
      normalStrength: 1.85,
      roughness: 0.54,
      metallic: 0.78,
      gen(buf) {
        const s = buf.size;
        const vor = buildVoronoiField(s, 18, 1597, 0.86);
        const grit = buildFBMField(s, 36, 36, 3, 1607);
        const soot = buildFBMField(s, 8, 8, 4, 1609);
        const rust = buildFBMField(s, 14, 14, 3, 1621);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            // Subtle crisp hammered facets (no soft circular polka dots!)
            const ridge = smooth(clamp((0.10 - vor.edge[idx]) / 0.10, 0, 1));
            const st = soot[idx];
            const gr = grit[idx];
            const rs = smooth(clamp((rust[idx] - 0.70) / 0.15, 0, 1)) * (1 - ridge * 0.4);
            const base = 0.16 + vor.id[idx] * 0.075 + ridge * 0.06 + (gr - 0.5) * 0.075 - st * 0.06;
            let r = base * 0.97, g = base * 0.99, b = base * 1.05;
            r = lerp(r, 0.28, rs * 0.55); g = lerp(g, 0.135, rs * 0.55); b = lerp(b, 0.07, rs * 0.55);
            const h = clamp(0.46 + vor.id[idx] * 0.14 + ridge * 0.18 + (gr - 0.5) * 0.16 - rs * 0.12, 0.12, 0.94);
            const ao = clamp(0.68 + ridge * 0.20 - st * 0.18 - rs * 0.14, 0.30, 1.0);
            const rough = clamp(0.42 + st * 0.20 + rs * 0.34, 0.36, 0.92);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 28. UPGRADED 512: D2R Sorceress deep jewel forest-emerald damask silk weave — low-blue rich emerald, anisotropic silk twill sheen across soft drapery folds, raised jacquard botanical damask motif & delicate antique-gold woven border trim
    cloth_emerald_silk: {
      size: SIZE,
      normalStrength: 1.50,
      roughness: 0.44,
      metallic: 0.14,
      gen(buf) {
        const s = buf.size;
        const drape = buildFBMField(s, 4, 4, 3, 1657);
        const ripple = buildFBMField(s, 11, 5, 2, 1669);
        const wear = buildFBMField(s, 14, 14, 3, 1681);
        const slub = buildNoise1Field(s, 220, 1687);
        const TAU = Math.PI * 2;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 4) % 1) - 0.5;
          const tBand = Math.min(Math.abs(v - 0.075), Math.abs(v - 0.925));
          const trimBase = sstep(0.028, 0.018, tBand);
          const trimPiping = sstep(0.008, 0.002, Math.abs(tBand - 0.022));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const warp = Math.sin(u * TAU * 128) * 0.5 + 0.5;
            const weft = Math.sin(v * TAU * 128) * 0.5 + 0.5;
            const twill = (Math.sin((u + v * 0.5) * Math.PI * 216) * 0.5 + 0.5) * 0.65 + (warp * 0.5 + weft * 0.5) * 0.35;
            const dr = drape[idx] * 0.62 + ripple[idx] * 0.38;
            const wr = wear[idx];
            const sl = (slub[idx] - 0.5) * 0.012;
            // Subtle anisotropic silk sheen shifting with drapery slope
            const sheenBand = Math.pow(Math.max(0, Math.sin((dr * 2.4 + u * 0.5) * Math.PI)), 2.2) * 0.38;

            // Raised jacquard botanical damask motif (tone-on-tone emerald + delicate gold weave)
            const tu = ((u * 4) % 1) - 0.5;
            const rad = Math.hypot(tu, tv);
            const ang = Math.atan2(tv, tu);
            const lotus = Math.abs(rad - (0.245 + 0.078 * Math.cos(ang * 4)));
            const vine = Math.abs(Math.abs(tu) + Math.abs(tv) - 0.48);
            const damask = clamp(Math.max(
              sstep(0.036, 0.012, lotus),
              sstep(0.068, 0.022, rad) * 0.85,
              sstep(0.026, 0.008, vine) * 0.72
            ), 0, 1);
            // Woven antique-gold border trim with delicate chevron pattern
            const chev = Math.sin(u * TAU * 32 + Math.abs(v - 0.075) * TAU * 48) * 0.5 + 0.5;
            const borderGold = clamp(trimBase * (0.55 + 0.45 * chev) + trimPiping, 0, 1);
            const goldEmb = clamp(Math.max(
              borderGold,
              (sstep(0.020, 0.007, lotus) * 0.65 + sstep(0.044, 0.014, rad) * 0.58) * (0.72 + wr * 0.32)
            ), 0, 1);

            // Deep jewel forest-emerald (strictly low blue, zero neon teal!)
            let r = 0.019 + dr * 0.028 + sheenBand * 0.016 + twill * 0.012 + damask * 0.016 + sl;
            let g = 0.118 + dr * 0.145 + sheenBand * 0.068 + twill * 0.044 + damask * 0.056 + sl * 1.4;
            let b = 0.042 + dr * 0.050 + sheenBand * 0.022 + twill * 0.016 + damask * 0.018 + sl;

            // Delicate antique-gold woven embroidery & border trim
            const gShade = 0.84 + dr * 0.24 + (wr - 0.5) * 0.14;
            r = lerp(r, 0.58 * gShade, goldEmb * 0.90);
            g = lerp(g, 0.43 * gShade, goldEmb * 0.90);
            b = lerp(b, 0.145 * gShade, goldEmb * 0.90);

            const h = clamp(0.32 + twill * 0.14 + dr * 0.22 + damask * 0.12 + goldEmb * 0.22, 0.14, 0.98);
            const ao = clamp(0.56 + dr * 0.28 + damask * 0.06 + goldEmb * 0.08, 0.38, 1.0);
            const rough = clamp(lerp(0.56 - dr * 0.11 - sheenBand * 0.12 - twill * 0.05 - damask * 0.06, 0.32, goldEmb), 0.32, 0.62);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 29. UPGRADED 512: Heavy dark oxblood-crimson woven velvet/wool cape — deep crushed nap texture, broad drapery fold shading, subtle woven gothic motif & realistic dark ash/mud weathering near lower hem (v > 0.65)
    cloth_crimson_velvet: {
      size: SIZE,
      normalStrength: 1.60,
      roughness: 0.87,
      metallic: 0.01,
      gen(buf) {
        const s = buf.size;
        const nap = buildFBMField(s, 42, 42, 3, 1693);
        const pile = buildNoise1Field(s, 220, 1697);
        const fold = buildFBMField(s, 4, 3, 3, 1709);
        const soot = buildFBMField(s, 8, 8, 4, 1721);
        const spatter = buildNoise1Field(s, 96, 1723);
        const TAU = Math.PI * 2;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 5) % 1) - 0.5;
          // Realistic dark ash/mud weathering pooling toward the lower cape hem (v > 0.65)
          const hemGrad = sstep(0.62, 0.99, v);
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const tu = ((u * 5) % 1) - 0.5;
            const weave = (Math.sin(u * TAU * 92) * 0.5 + 0.5) * 0.28 + (Math.sin(v * TAU * 92) * 0.5 + 0.5) * 0.28 + nap[idx] * 0.28 + pile[idx] * 0.16;
            const rad = Math.hypot(tu, tv);
            const ang = Math.atan2(tv, tu);
            const motif = clamp(Math.max(
              sstep(0.044, 0.018, Math.abs(Math.abs(tu) + Math.abs(tv) - 0.34)),
              sstep(0.032, 0.010, Math.abs(rad - (0.16 + 0.04 * Math.cos(ang * 4)))) * 0.8
            ), 0, 1);
            // Soft broad drapery fold shading + crushed velvet sheen variation
            const f = fold[idx];
            const foldWave = 0.5 + 0.5 * Math.sin(u * TAU * 3 + f * 2.1);
            const dr = f * 0.62 + foldWave * 0.38;
            const crushed = sstep(0.32, 0.72, nap[idx]);
            const ashNoise = soot[idx] * 0.70 + spatter[idx] * 0.30;
            const hemWear = clamp(hemGrad * (0.48 + 0.62 * sstep(0.36, 0.78, ashNoise)) + sstep(0.66, 0.92, soot[idx]) * 0.24, 0, 1);

            // Deep dark oxblood-crimson wool/velvet (rich muted shadow tones, zero neon red)
            let r = 0.132 + dr * 0.095 + crushed * 0.022 + weave * 0.028 + motif * 0.042;
            let g = 0.018 + dr * 0.016 + crushed * 0.005 + weave * 0.007 + motif * 0.009;
            let b = 0.022 + dr * 0.019 + crushed * 0.006 + weave * 0.008 + motif * 0.010;
            // Dark ash / dried mud weathering near lower hem
            r = lerp(r, 0.068 + ashNoise * 0.035, hemWear * 0.72);
            g = lerp(g, 0.056 + ashNoise * 0.028, hemWear * 0.72);
            b = lerp(b, 0.046 + ashNoise * 0.022, hemWear * 0.72);

            const h = clamp(0.34 + weave * 0.24 + dr * 0.18 + motif * 0.14 - hemWear * 0.06, 0.14, 0.94);
            const ao = clamp(0.50 + dr * 0.28 + weave * 0.16 - hemWear * 0.18, 0.30, 1.0);
            const rough = clamp(0.84 + (1 - dr) * 0.08 + hemWear * 0.05 - motif * 0.05 - crushed * 0.02, 0.78, 0.95);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, hemWear * 0.08);
          }
        }
      }
    },

    // 30. UPGRADED 512: Mottled dark moss/pine/bark heavy weathered wool cloak — visible herringbone/twill wool fibers, organic woodland mottling, frayed wear & damp mud-spattered lower hem
    cloth_ranger_cloak: {
      size: SIZE,
      normalStrength: 1.65,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mud = buildFBMField(s, 7, 7, 4, 1733);
        const mottle = buildFBMField(s, 5, 5, 3, 1741);
        const yarn = buildFBMField(s, 52, 52, 2, 1747);
        const fuzz = buildNoise1Field(s, 220, 1753);
        const spatter = buildNoise1Field(s, 64, 1759);
        const TAU = Math.PI * 2;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const hemDirt = sstep(0.56, 0.98, v);
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            // Visible crisp herringbone chevron wool weave + yarn slub
            const colFlip = ((Math.floor(u * 24) & 1) === 0) ? 1 : -1;
            const herr = Math.sin((u * colFlip + v) * Math.PI * 144) * 0.5 + 0.5;
            const warp = Math.sin(u * TAU * 84) * 0.5 + 0.5;
            const twill = herr * 0.72 + warp * 0.28;
            const mu = mud[idx];
            const mo = mottle[idx];
            const yr = yarn[idx];
            const fz = (fuzz[idx] - 0.5) * 0.025;
            const splat = sstep(0.70, 0.94, spatter[idx]) * sstep(0.40, 0.85, v);
            const fray = sstep(0.68, 0.94, yr) * sstep(0.55, 0.92, mu) * 0.35;
            const stain = clamp(hemDirt * 0.68 + sstep(0.56, 0.84, mu) * 0.44 + splat * 0.75, 0, 1);

            // Organic dark moss / pine / bark woodland mottling
            let r = lerp(0.088, 0.128, mo) + yr * 0.042 + twill * 0.026 + fray * 0.055 + fz;
            let g = lerp(0.132, 0.172, mo) + yr * 0.052 + twill * 0.032 + fray * 0.045 + fz;
            let b = lerp(0.072, 0.098, mo) + yr * 0.030 + twill * 0.018 + fray * 0.028 + fz;
            // Damp mud spatters & bark-brown grime near lower hem
            r = lerp(r, 0.118 + yr * 0.026, stain * 0.68);
            g = lerp(g, 0.090 + yr * 0.020, stain * 0.68);
            b = lerp(b, 0.060 + yr * 0.016, stain * 0.68);

            const h = clamp(0.32 + twill * 0.28 + yr * 0.18 + splat * 0.08 - fray * 0.10, 0.12, 0.90);
            const ao = clamp(0.52 + twill * 0.26 + yr * 0.16 - stain * 0.16 - fray * 0.08, 0.32, 1.0);
            const rough = clamp(0.88 + (1 - twill) * 0.08 - splat * 0.04, 0.84, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, clamp(stain * 0.16 + splat * 0.20, 0, 0.32));
          }
        }
      }
    },

    // 31. UPGRADED 512: D2R Barbarian/Amazon cracked stitched dark brown/oxblood oiled hide — crisp organic pebbled hide grain, stressed fold crack lines with worn edges, heavy saddle-stitched waxed tan thread seams with stitch-hole depressions & tarnished aged-brass dome rivets
    leather_weathered: {
      size: SIZE,
      normalStrength: 1.95,
      roughness: 0.64,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const pebble = buildVoronoiField(s, 38, 1777, 0.80);
        const microPeb = buildVoronoiField(s, 72, 1783, 0.76);
        const wear = buildFBMField(s, 8, 8, 4, 1789);
        const crease = buildFBMField(s, 14, 14, 3, 1801);
        const grain = buildNoise1Field(s, 200, 1811);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const stitchLine = Math.min(Math.abs(v - 0.095), Math.abs(v - 0.905));
          const studRow = Math.min(Math.abs(v - 0.042), Math.abs(v - 0.958));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            // Multi-scale crisp organic pebbled hide grain
            const pebA = smooth(clamp(1.0 - pebble.d1[idx] * 1.45, 0, 1));
            const pebB = smooth(clamp(1.0 - microPeb.d1[idx] * 1.35, 0, 1));
            const peb = pebA * 0.70 + pebB * 0.30;
            const wr = wear[idx];
            const gr = (grain[idx] - 0.5) * 0.028;

            // Stressed fold crack lines with deep fissure & lighter worn scuffed shoulder edges
            const cDist = Math.abs(crease[idx] - 0.5);
            const crack = sstep(0.018, 0.002, cDist);
            const crackEdge = sstep(0.042, 0.018, cDist) * (1 - sstep(0.018, 0.008, cDist));

            // Heavy saddle-stitched waxed tan thread seams + recessed dark stitch-hole depressions
            const sCycle = (u * 28) % 1;
            const dash = sstep(0.18, 0.25, sCycle) * (1 - sstep(0.75, 0.82, sCycle));
            const stitchCenter = sstep(0.0085, 0.0025, stitchLine);
            const stitch = stitchCenter * dash;
            const stitchHole = sstep(0.011, 0.003, Math.hypot(Math.min(Math.abs(sCycle - 0.19), Math.abs(sCycle - 0.81)) / 28, stitchLine));

            // Tarnished aged-brass dome rivets with socket halo AO
            const su = ((u * 8) % 1) - 0.5;
            const sd = Math.hypot(su / 8, studRow);
            const stud = sstep(0.0165, 0.0125, sd);
            const studDome = sd < 0.016 ? Math.sqrt(Math.max(0, 1 - (sd / 0.016) * (sd / 0.016))) : 0;
            const studHalo = sstep(0.030, 0.014, sd) * (1 - stud);

            // Rich dark brown / oxblood oiled hide (subtle worn lighter ridges on cracks & pebble crowns)
            let r = 0.205 + peb * 0.056 + (wr - 0.5) * 0.110 + crackEdge * 0.072 - crack * 0.095 + gr;
            let g = 0.105 + peb * 0.032 + (wr - 0.5) * 0.064 + crackEdge * 0.044 - crack * 0.055 + gr * 0.65;
            let b = 0.062 + peb * 0.019 + (wr - 0.5) * 0.036 + crackEdge * 0.026 - crack * 0.035 + gr * 0.45;
            // Darken stitch-hole depressions & rivet halos
            const holeDark = 1 - Math.max(stitchHole * 0.68, studHalo * 0.45);
            r *= holeDark; g *= holeDark; b *= holeDark;
            // Waxed tan saddle stitch thread
            r = lerp(r, 0.58 + (wr - 0.5) * 0.08, stitch * 0.90);
            g = lerp(g, 0.44 + (wr - 0.5) * 0.06, stitch * 0.90);
            b = lerp(b, 0.24 + (wr - 0.5) * 0.04, stitch * 0.90);
            // Tarnished aged-brass dome rivets
            if (stud > 0.001) {
              const bShade = 0.62 + studDome * 0.36 + (wr - 0.5) * 0.12;
              r = lerp(r, 0.66 * bShade, stud);
              g = lerp(g, 0.49 * bShade, stud);
              b = lerp(b, 0.20 * bShade, stud);
            }

            const h = clamp(0.46 + peb * 0.18 + crackEdge * 0.04 - crack * 0.30 - stitchHole * 0.22 + stitch * 0.20 + stud * (0.24 + studDome * 0.12), 0.10, 0.98);
            const ao = clamp(0.66 + peb * 0.18 - crack * 0.40 - stitchHole * 0.32 - studHalo * 0.24 + stud * 0.14, 0.22, 1.0);
            const rough = clamp(lerp(0.60 + (1 - peb) * 0.14 + crack * 0.18 - wr * 0.09, 0.30, stud), 0.28, 0.84);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, (1 - peb) * 0.04 + crack * 0.04);
          }
        }
      }
    },

    // 32. UPGRADED 512: Rich layered dark charcoal/umber/silver-tipped shaggy wolf pelt — dense clumped directional multi-length hair strands with warm-brown undercoat AO, coarse guard hairs & subtle silver-grey tips
    fur_wolf: {
      size: SIZE,
      normalStrength: 2.15,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const under = buildFBMField(s, 7, 7, 3, 1823);
        const streak = buildFBMField(s, 44, 6, 3, 1831);
        const clump = buildFBMField(s, 14, 4, 2, 1847);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const k = under[idx] * 0.46 + streak[idx] * 0.34 + clump[idx] * 0.20;
            // Warm dark umber-charcoal undercoat AO base
            setPixel(buf, x, y, 0.095 + k * 0.125, 0.080 + k * 0.105, 0.068 + k * 0.088, 0.16 + k * 0.22);
            setORM(buf, x, y, 0.26 + k * 0.32, 0.93, 0.16 + k * 0.22, 0.0);
          }
        }
        const rng = makeRng(18411);
        // Pass 1: dense short warm-umber underfur clumps
        for (let i = 0; i < 3200; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const un = under[idx];
          const cl = clump[idx] - 0.5;
          const ang = Math.PI * 0.5 + cl * 0.48 + (rng() - 0.5) * 0.32;
          const k = 0.70 + un * 0.40;
          stampBlade(buf, mask, cx, cy, ang, 10 + rng() * 14, 1.8 + rng() * 1.3, (rng() - 0.5) * 3.8,
            0.095 * k, 0.080 * k, 0.068 * k,
            0.19 * k, 0.16 * k, 0.132 * k,
            0.18, 0.48, 0.95, 0.88, 0.30, 0.74, 0.0, 0.09);
        }
        // Pass 2: medium dark charcoal/taupe clumped body tufts
        for (let i = 0; i < 3600; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const un = under[idx];
          const cl = clump[idx] - 0.5;
          const ang = Math.PI * 0.5 + Math.sin(cy * 0.028 + cx * 0.022) * 0.28 + cl * 0.32 + (rng() - 0.5) * 0.28;
          const warm = rng() < 0.46 ? 0.032 : 0.0;
          const k = 0.74 + un * 0.42;
          stampBlade(buf, mask, cx, cy, ang, 16 + rng() * 20, 1.4 + rng() * 1.2, (rng() - 0.5) * 5.0,
            (0.105 + warm) * k, 0.095 * k, (0.084 - warm * 0.25) * k,
            (0.24 + warm) * k, 0.215 * k, (0.192 - warm * 0.2) * k,
            0.28, 0.72, 0.94, 0.86, 0.36, 0.90, 0.0, 0.08);
        }
        // Pass 3: coarse longer guard hairs with crisp silver-grey tips
        for (let i = 0; i < 1800; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const un = under[idx];
          const ang = Math.PI * 0.5 + Math.sin(cy * 0.024 + cx * 0.020) * 0.25 + (rng() - 0.5) * 0.24;
          const isSilver = rng() < 0.62;
          const k = (isSilver ? 1.08 : 0.84) * (0.78 + un * 0.38);
          stampBlade(buf, mask, cx, cy, ang, 24 + rng() * 24, 1.0 + rng() * 0.9, (rng() - 0.5) * 6.0,
            0.12 * k, 0.11 * k, 0.10 * k,
            (isSilver ? 0.42 : 0.29) * k, (isSilver ? 0.40 : 0.26) * k, (isSilver ? 0.37 : 0.23) * k,
            0.40, isSilver ? 0.94 : 0.78, 0.92, 0.84, 0.44, 0.98, 0.0, 0.07);
        }
      }
    },

    // 33. UPGRADED 512: Natural warm weathered dark-fantasy human skin — rich olive-tan undertone, soft subsurface warmth, subtle rosy capillary variation, fine multi-scale skin pores & organic micro-creases (zero plastic shine, seamless tileable)
    skin_hero: {
      size: SIZE,
      normalStrength: 1.15,
      roughness: 0.73,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const toneN = buildFBMField(s, 3, 3, 4, 1861);     // gentle broad chiaroscuro warmth
        const mottle = buildFBMField(s, 8, 8, 3, 1871);    // organic capillary/melanin mottle
        const flush = buildFBMField(s, 5, 5, 3, 1877);     // subtle rosy subsurface flush vs earthy hollow
        const grain = buildFBMField(s, 26, 26, 3, 1889);   // fine epidermal relief
        const crease = buildFBMField(s, 60, 26, 2, 1895);  // delicate micro-creases
        const poreC = buildNoise1Field(s, 110, 1873);      // medium soft pores
        const poreF = buildNoise1Field(s, 210, 1879);      // fine pores
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const tn = toneN[idx] - 0.5;
            const mt = mottle[idx] - 0.5;
            const fl = flush[idx];
            const gn = grain[idx] - 0.5;
            const cr = crease[idx] - 0.5;
            // Subtle warm rosy capillary pockets & muted olive-earthy shadow variation
            const rosy = sstep(0.45, 0.74, fl);
            const shadePocket = sstep(0.47, 0.22, fl);
            // Multi-scale soft skin pores (never harsh black dots)
            const pitC = sstep(0.79, 0.96, poreC[idx]);
            const pitF = sstep(0.82, 0.98, poreF[idx]);
            const pit = clamp(pitC * 0.65 + pitF * 0.45, 0, 1);
            const poreGrain = (poreF[idx] - 0.5) * 0.015;
            const microCrease = sstep(0.04, 0.0, Math.abs(cr)) * 0.16;

            // Rich warm olive-tan weathered human skin base ~ (0.56, 0.41, 0.305)
            let r = 0.56 + tn * 0.072 + mt * 0.048 + gn * 0.024 + cr * 0.012;
            let g = 0.41 + tn * 0.056 + mt * 0.036 + gn * 0.018 + cr * 0.009;
            let b = 0.305 + tn * 0.040 + mt * 0.026 + gn * 0.012 + cr * 0.006;
            // Soft subsurface warmth & rosy capillary variation
            r += rosy * 0.046; g += rosy * 0.008; b += rosy * 0.006;
            r -= shadePocket * 0.022; g -= shadePocket * 0.026; b -= shadePocket * 0.020;
            // Gentle pores & micro-creases
            const dark = pit * 0.024 + microCrease * 0.026;
            r -= dark + poreGrain;
            g -= dark * 0.88 + poreGrain * 0.88;
            b -= dark * 0.76 + poreGrain * 0.78;

            const h = clamp(0.50 + tn * 0.08 + mt * 0.08 + gn * 0.14 + cr * 0.08 - pit * 0.15 - microCrease * 0.18, 0.14, 0.86);
            const ao = clamp(0.88 + mt * 0.06 + tn * 0.04 + gn * 0.04 - pit * 0.09 - microCrease * 0.06, 0.72, 0.96);
            // Realistic matte-soft skin roughness strictly inside 0.68-0.78
            const rough = clamp(0.73 - rosy * 0.028 + shadePocket * 0.020 + pit * 0.040 + microCrease * 0.022 + mt * 0.028 - gn * 0.018, 0.68, 0.78);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 34. Deep dark oiled yew/walnut hardwood grain (Pass 2: darker richer patina!)
    wood_twisted_staff: {
      size: SIZE,
      normalStrength: 1.85,
      roughness: 0.50,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const warp = buildFBMField(s, 7, 7, 4, 1901);
        const fine = buildFBMField(s, 52, 8, 2, 1913);
        const knotN = buildFBMField(s, 14, 14, 3, 1931);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const tw = (u * 3 + v * 2 + warp[idx] * 0.65);
            const flute = Math.sin(tw * Math.PI * 2) * 0.5 + 0.5;
            const fiber = Math.sin((tw * 16 + fine[idx] * 3.4) * Math.PI * 2) * 0.5 + 0.5;
            const groove = smooth(clamp((0.20 - flute) / 0.20, 0, 1));
            const burl = knotN[idx];
            const tone = (0.74 + burl * 0.34 + (fiber - 0.5) * 0.24) * (1.0 - groove * 0.60);
            const r = 0.20 * tone;
            const g = 0.132 * tone;
            const b = 0.082 * tone;
            const h = clamp(0.62 + fiber * 0.14 + burl * 0.12 - groove * 0.44, 0.08, 0.96);
            const ao = clamp(0.84 + burl * 0.12 - groove * 0.58, 0.20, 1.0);
            const rough = clamp(lerp(0.42, 0.84, groove) + (0.5 - fiber) * 0.08, 0.36, 0.88);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 35. Luminous 3D-faceted deep violet/amethyst-sapphire arcane crystal
    crystal_arcane: {
      size: SIZE,
      normalStrength: 1.65,
      roughness: 0.12,
      metallic: 0.14,
      gen(buf) {
        const s = buf.size;
        const warp = buildFBMField(s, 6, 6, 3, 1951);
        const vor = buildVoronoiField(s, 6, 1949, 0.86);
        const sheen = buildFBMField(s, 10, 10, 3, 1973);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warp[idx] - 0.5) * 0.025 + 1) % 1;
            const wv = (v + (warp[idx] - 0.5) * 0.025 + 1) % 1;
            const wi = (((wv * s) | 0) & (s - 1)) * s + (((wu * s) | 0) & (s - 1));
            const e = vor.edge[wi];
            const id = vor.id[wi];
            // Simulated flat planar facet lighting from facet ID angle
            const facetLight = 0.28 + 0.72 * (0.5 + 0.5 * Math.cos(id * 25.13 + (u - 0.5) * 3.0 + (v - 0.5) * 2.5));
            const bevelGlint = smooth(clamp((0.028 - e) / 0.024, 0, 1)) * 0.35;
            const sh = sheen[idx];
            const sapphire = id > 0.62 ? 1 : 0;

            let r = lerp(0.18 + facetLight * 0.44, 0.08 + facetLight * 0.24, sapphire) + sh * 0.08;
            let g = lerp(0.05 + facetLight * 0.16, 0.10 + facetLight * 0.28, sapphire) + sh * 0.06;
            let b = lerp(0.36 + facetLight * 0.54, 0.42 + facetLight * 0.50, sapphire) + sh * 0.10;
            r += bevelGlint * 0.48;
            g += bevelGlint * 0.38;
            b += bevelGlint * 0.62;

            const h = clamp(0.30 + facetLight * 0.48 + (1 - vor.d1[wi]) * 0.16, 0.12, 0.98);
            const ao = clamp(0.76 + facetLight * 0.20, 0.62, 1.0);
            const rough = clamp(0.09 + (1 - facetLight) * 0.08 + sh * 0.04, 0.08, 0.22);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.72);
          }
        }
      }
    },

    // 36. Burnished steel heater-shield with flared Gothic gold cross, sunburst & 4-side rivets
    shield_crest: {
      size: SIZE,
      normalStrength: 1.95,
      roughness: 0.36,
      metallic: 0.84,
      gen(buf) {
        const s = buf.size;
        const brush = buildFBMField(s, 72, 8, 2, 1993);
        const wear = buildFBMField(s, 10, 10, 3, 2003);
        const gashW = buildFBMField(s, 18, 18, 2, 2017);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const dy = v - 0.46;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const dx = u - 0.5;
            const idx = row + x;
            const br = brush[idx];
            const wr = wear[idx];
            const distC = Math.sqrt(dx * dx + dy * dy);
            const minEdge = Math.min(u, 1 - u, v, 1 - v);
            const edgeBorder = smooth(clamp((0.085 - minEdge) / 0.020, 0, 1));
            const innerLip = smooth(clamp((0.015 - Math.abs(minEdge - 0.085)) / 0.008, 0, 1));

            // Flared Gothic cross arms
            const crossHalfW = 0.032 + Math.pow(Math.min(Math.abs(dy), 0.36), 2.0) * 0.30;
            const crossHalfH = 0.032 + Math.pow(Math.min(Math.abs(dx), 0.36), 2.0) * 0.30;
            const crossV = smooth(clamp((crossHalfW - Math.abs(dx)) / 0.012, 0, 1));
            const crossH = smooth(clamp((crossHalfH - Math.abs(dy)) / 0.012, 0, 1));
            const ang = Math.atan2(dy, dx);
            const rayWave = Math.pow(Math.max(0, Math.cos(ang * 8)), 2.2);
            const rays = rayWave * smooth(clamp((0.26 - distC) / 0.14, 0, 1)) * smooth(clamp((distC - 0.07) / 0.04, 0, 1));
            const boss = smooth(clamp((0.095 - distC) / 0.020, 0, 1));
            const goldMask = clamp(Math.max(crossV, crossH, rays * 0.90, boss), 0, 1) * (1 - edgeBorder * 0.80);

            // Subtle natural battle scratch (slightly curved, not a razor black line)
            const gw = (gashW[idx] - 0.5) * 0.016;
            const gashDist = Math.abs((u - 0.24) * 0.68 - (v - 0.26) + gw);
            const gash = smooth(clamp((0.0055 - gashDist) / 0.0035, 0, 1)) * (u > 0.20 && u < 0.72 ? 1 : 0);

            // Perimeter rivets on all 4 sides
            const ru = ((u * 8) % 1) - 0.5;
            const rv = ((v * 8) % 1) - 0.5;
            const rTopBot = Math.min(Math.abs(v - 0.045), Math.abs(v - 0.955));
            const rLeftRt = Math.min(Math.abs(u - 0.045), Math.abs(u - 0.955));
            const rDist = Math.min(Math.sqrt((ru / 8) * (ru / 8) + rTopBot * rTopBot), Math.sqrt(rLeftRt * rLeftRt + (rv / 8) * (rv / 8)));
            const rivet = smooth(clamp((0.015 - rDist) / 0.005, 0, 1));

            let r = 0.30 + br * 0.09 - wr * 0.10;
            let g = 0.32 + br * 0.09 - wr * 0.10;
            let b = 0.37 + br * 0.10 - wr * 0.09;
            r = lerp(r, 0.16, edgeBorder); g = lerp(g, 0.16, edgeBorder); b = lerp(b, 0.18, edgeBorder);
            r = lerp(r, 0.62, innerLip * 0.5); g = lerp(g, 0.48, innerLip * 0.5); b = lerp(b, 0.22, innerLip * 0.5);
            const bossDome = boss * Math.sqrt(Math.max(0, 1 - (distC / 0.095) * (distC / 0.095)));
            r = lerp(r, 0.78 + bossDome * 0.14 - wr * 0.16, goldMask);
            g = lerp(g, 0.59 + bossDome * 0.12 - wr * 0.14, goldMask);
            b = lerp(b, 0.22 + bossDome * 0.06 - wr * 0.07, goldMask);
            r = lerp(r, 0.66, rivet); g = lerp(g, 0.54, rivet); b = lerp(b, 0.32, rivet);
            r *= 1 - gash * 0.52; g *= 1 - gash * 0.52; b *= 1 - gash * 0.48;

            const h = clamp(0.42 + edgeBorder * 0.24 + innerLip * 0.16 + goldMask * 0.22 + bossDome * 0.18 + rivet * 0.22 - gash * 0.26, 0.08, 0.99);
            const ao = clamp(0.76 + goldMask * 0.18 - gash * 0.40, 0.26, 1.0);
            const rough = clamp(lerp(0.38 + wr * 0.14, 0.25, goldMask) + edgeBorder * 0.16 - gash * 0.10, 0.22, 0.68);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 37. Soot-darkened domed baked clay & fieldstone hearth exterior
    clay_forge: {
      size: SIZE,
      normalStrength: 2.0,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const clay = buildFBMField(s, 7, 7, 4, 2027);
        const grit = buildFBMField(s, 28, 28, 3, 2039);
        const crackN = buildFBMField(s, 9, 9, 3, 2053);
        const soot = buildFBMField(s, 5, 5, 3, 2063);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const cl = clay[idx];
            const gr = grit[idx];
            const crack = smooth(clamp((0.010 - Math.abs(crackN[idx] - 0.5)) / 0.010, 0, 1)) * 0.52;
            const st = clamp(smooth(clamp((soot[idx] - 0.50) / 0.30, 0, 1)) * 0.56, 0, 1);

            let r = 0.31 + cl * 0.12 + (gr - 0.5) * 0.06;
            let g = 0.24 + cl * 0.09 + (gr - 0.5) * 0.05;
            let b = 0.18 + cl * 0.07 + (gr - 0.5) * 0.04;
            r *= (1 - st * 0.54) * (1 - crack * 0.48);
            g *= (1 - st * 0.56) * (1 - crack * 0.48);
            b *= (1 - st * 0.54) * (1 - crack * 0.45);
            const h = clamp(0.46 + cl * 0.26 + (gr - 0.5) * 0.14 - crack * 0.28, 0.08, 0.94);
            const ao = clamp(0.76 + cl * 0.16 - crack * 0.42 - st * 0.14, 0.20, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, clamp(0.90 + st * 0.05, 0.84, 0.97), h, 0.0);
          }
        }
        const rng = makeRng(20691);
        for (let i = 0; i < 42; i++) {
          const t = 0.24 + rng() * 0.10;
          stampPebble(buf, s - 1, rng() * s, rng() * s, 9 + rng() * 14, 7 + rng() * 10, rng() * 3.14, t * 1.04, t * 0.94, t * 0.84, 0.44, 0.88, 0.0, rng());
        }
      }
    },

    // 38. HERO 512: Jagged charred charcoal chunks (h 0.74..0.95) fractured by incandescent orange-red ember rifts (h 0.05..0.24, [1.0, 0.28, 0.03]) — NEVER a flat yellow oval
    burning_coals: {
      size: SIZE,
      normalStrength: 2.60,
      roughness: 0.78,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 6, 6, 3, 2083);
        const warpV = buildFBMField(s, 6, 6, 3, 2089);
        const chip = buildFBMField(s, 16, 16, 3, 2093);
        const grit = buildFBMField(s, 28, 28, 4, 2099);
        const gritF = buildFBMField(s, 90, 90, 3, 2101);
        const ashN = buildFBMField(s, 10, 10, 3, 2103);
        const heatN = buildFBMField(s, 5, 5, 3, 2111);
        const charCrack = buildFBMField(s, 14, 14, 3, 2113);
        const charCrack2 = buildFBMField(s, 30, 30, 3, 2117);
        const facN = buildVoronoiField(s, 12, 2129, 0.92);
        const facEdgeA = facN.edge, facIdA = facN.id;

        // Primary coal lumps (6x6) + secondary fracture splits inside chunks (14x14)
        const vorA = buildVoronoiField(s, 6, 2081, 0.88);
        const vorB = buildVoronoiField(s, 14, 2091, 0.90);
        const edgeA = vorA.edge, idA = vorA.id;
        const edgeB = vorB.edge, idB = vorB.id;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wU = (u + (warpU[idx] - 0.5) * 0.075 + 1) % 1;
            const wV = (v + (warpV[idx] - 0.5) * 0.075 + 1) % 1;
            const wi = (((wV * s) | 0) & (s - 1)) * s + (((wU * s) | 0) & (s - 1));
            const ch = chip[idx], gr = grit[idx], grF = gritF[idx];

            const sid = idA[wi];
            const sidQ = (sid * 8191) | 0;
            const sidB = idB[wi];
            const splitOn = hash2(sidQ, 5, 2119) > 0.32 ? 1 : 0;
            // jagged fracture distance from chunk boundary
            const eA = edgeA[wi] + (ch - 0.5) * 0.040 + (grF - 0.5) * 0.014;
            // secondary glowing split crease inside the chunk
            const eB = edgeB[wi] + (ch - 0.5) * 0.022 + (grF - 0.5) * 0.010;
            const splitMask = splitOn ? sstep(0.044, 0.010, eB) : 0;

            // height/glow separation: 0 = ember bed inside rift, 1 = raised coal lump
            const edgeK = sstep(0.020, 0.078, eA) * (1 - splitMask * 0.95);
            const eGlow = 1 - edgeK;
            const rim = sstep(0.030, 0.085, eA);
            const dome = sstep(0.065, 0.245, eA);
            const depth = clamp(1 - eA / 0.085, 0, 1);

            // charred micro-cracks across the coal skin
            const cc1 = sstep(0.0075, 0.0012, Math.abs(charCrack[idx] - 0.5));
            const cc2 = sstep(0.0050, 0.0008, Math.abs(charCrack2[idx] - 0.5));
            const charCrackM = clamp(Math.max(cc1, cc2 * 0.8), 0, 1) * Math.max(dome, rim * 0.6) * (1 - eGlow * 0.8);
            const heatZone = sstep(0.46, 0.70, heatN[idx]);
            const vein = clamp(cc1 * heatZone * 0.80 * (1 - eGlow) * (0.4 + 0.6 * rim), 0, 1);
            const ash = sstep(0.56, 0.82, ashN[idx] + (grF - 0.5) * 0.12) * (0.35 + 0.65 * dome) * (1 - eGlow);
            // angular conchoidal fracture facets break up the coal surface
            const facStep = facIdA[idx] - 0.5;
            const facEdgeM = sstep(0.030, 0.004, facEdgeA[idx] + (grF - 0.5) * 0.012);

            // ---- Charred coal skin: matte soot-black carbon with dusty grey ash patches ----
            const chunkTone = splitOn ? sidB : sid;
            let base = 0.028 + (chunkTone - 0.5) * 0.020 + (gr - 0.5) * 0.020 + (grF - 0.5) * 0.012 + dome * (0.012 + facStep * 0.020);
            base = lerp(base, 0.095 + (grF - 0.5) * 0.040, ash * 0.55);
            let r = base * 1.05;
            let g = base * 0.94;
            let b = base * 0.94;
            // charred fissures & facet edges blacken the skin
            const darkEdge = 1 - charCrackM * 0.55 - facEdgeM * 0.22 * (1 - eGlow);
            r *= darkEdge; g *= darkEdge; b *= darkEdge;
            // faint warm rim light bleeding onto the coal edges next to glowing rifts
            const bleed = sstep(0.120, 0.060, eA) * (1 - eGlow) * 0.55;
            r = lerp(r, 0.340, bleed * 0.55); g = lerp(g, 0.070, bleed * 0.45); b = lerp(b, 0.020, bleed * 0.35);

            // ---- Incandescent ember bed: deep crimson -> orange-red [1.0, 0.28, 0.03] -> tiny molten highlights ----
            const t = clamp((0.45 + 0.80 * heatN[idx]) * (0.52 + 0.58 * depth) + 0.10 + (grF - 0.5) * 0.22, 0, 1.4);
            let egR, egG, egB;
            if (t < 0.80) {
              const k = t / 0.80;
              egR = lerp(0.36, 1.00, k); egG = lerp(0.035, 0.280, k); egB = lerp(0.005, 0.030, k);
            } else {
              const k = Math.min(1, (t - 0.80) / 0.55);
              egR = 1.00; egG = lerp(0.280, 0.520, k); egB = lerp(0.030, 0.100, k);
            }
            // tiny brighter ember flecks/sparks inside molten pockets
            const hot = sstep(0.74, 0.94, grF) * depth * (0.4 + 0.6 * heatZone);
            egG = lerp(egG, 0.56, hot * 0.62); egB = lerp(egB, 0.125, hot * 0.55);

            // charcoal crust islands floating at the rift edges
            const crust = sstep(0.70, 0.86, gr) * sstep(0.40, 0.72, heatZone) * (1 - dome) * 0.55;
            r = lerp(r, egR, eGlow); g = lerp(g, egG, eGlow); b = lerp(b, egB, eGlow);
            r = lerp(r, 0.045, eGlow * crust); g = lerp(g, 0.038, eGlow * crust); b = lerp(b, 0.036, eGlow * crust);

            // glowing hairline veins on hotter chunks
            r = lerp(r, 0.960, vein * 0.85); g = lerp(g, 0.300, vein * 0.80); b = lerp(b, 0.035, vein * 0.72);

            // ---- Height: raised lumps 0.74..0.95, rifts 0.05..0.24 ----
            let hCoal = 0.750 + dome * 0.162 + dome * (facStep * 0.075 - facEdgeM * 0.032) + (chunkTone - 0.5) * 0.050 + (gr - 0.5) * 0.060 + (grF - 0.5) * 0.028 + ash * 0.012;
            hCoal -= charCrackM * 0.095;
            hCoal = clamp(hCoal, 0.735, 0.955);
            let hBed = 0.072 + (grF - 0.5) * 0.056 + (heatN[idx] - 0.5) * 0.145 + (ch - 0.5) * 0.050;
            hBed = clamp(hBed, 0.045, 0.235);
            const h = clamp(lerp(hBed, hCoal, edgeK), 0.04, 0.97);

            // ---- ORM ----
            let ao = 0.88 + dome * 0.08 + (gr - 0.5) * 0.06 - charCrackM * 0.22 - crust * 0.1;
            ao = lerp(ao, 0.42 + 0.18 * clamp(heatN[idx], 0, 1), eGlow);
            ao = lerp(ao, 0.56, vein * 0.7);
            ao = clamp(ao, 0.30, 1.0);

            let rough = 0.90 + (gr - 0.5) * 0.08 + ash * 0.05;
            rough = clamp(rough, 0.82, 0.97);
            const carbon = sstep(0.60, 0.82, grF) * dome * (1 - ash * 0.6); // glassy carbon facets
            rough = lerp(rough, 0.62, carbon * 0.62);
            rough = lerp(rough, 0.395 + (grF - 0.5) * 0.10, eGlow);
            rough = clamp(rough, 0.34, 0.97);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 39. Layered criss-crossed weathered straw/reed thatch roof bundles
    thatch_roof: {
      size: SIZE,
      normalStrength: 2.2,
      roughness: 0.94,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const tiers = 4;
        const mossN = buildFBMField(s, 7, 7, 3, 2131);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const tf = (v * tiers) % 1;
          const eaveAO = smooth(clamp(tf / 0.28, 0, 1));
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const mo = smooth(clamp((mossN[row + x] - 0.64) / 0.22, 0, 1));
            const r = lerp(0.18 * (0.35 + eaveAO * 0.65), 0.09, mo * 0.55);
            const g = lerp(0.145 * (0.35 + eaveAO * 0.65), 0.135, mo * 0.55);
            const b = lerp(0.088 * (0.35 + eaveAO * 0.65), 0.06, mo * 0.55);
            setPixel(buf, x, y, r, g, b, 0.18 + tf * 0.34);
            setORM(buf, x, y, 0.24 + eaveAO * 0.44, 0.94, 0.18 + tf * 0.34, 0.0);
          }
        }
        const rng = makeRng(21419);
        for (let i = 0; i < 14000; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const ang = Math.PI * 0.5 + (rng() - 0.5) * 0.52;
          const len = 18 + rng() * 24;
          const k = 0.65 + rng() * 0.65;
          const gray = rng() < 0.28 ? 0.04 : 0;
          stampBlade(buf, mask, cx, cy, ang, len, 0.9 + rng() * 0.7, (rng() - 0.5) * 5.0,
            (0.19 + gray) * k, (0.155 + gray) * k, (0.095 + gray) * k,
            (0.35 + gray) * k, (0.29 + gray) * k, (0.175 + gray) * k,
            0.28, 0.82, 0.96, 0.88, 0.38, 0.96, 0.0, 0.12);
        }
      }
    },

    // 40. Aged curved dark oak barrel planks with dark iron hoop bands & nails
    wood_barrel: {
      size: SIZE,
      normalStrength: 2.0,
      roughness: 0.78,
      metallic: 0.18,
      gen(buf) {
        const s = buf.size;
        const grain = buildFBMField(s, 36, 4, 3, 2179);
        const grime = buildFBMField(s, 8, 8, 3, 2203);
        const staves = 8;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const hoopA = smooth(clamp((0.048 - Math.abs(v - 0.22)) / 0.012, 0, 1));
          const hoopB = smooth(clamp((0.048 - Math.abs(v - 0.78)) / 0.012, 0, 1));
          const hoop = Math.max(hoopA, hoopB);
          const bottomDamp = smooth(clamp((v - 0.62) / 0.38, 0, 1)) * 0.32;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const sPos = u * staves;
            const sId = Math.floor(sPos);
            const sFrac = sPos - sId;
            const seam = smooth(clamp(Math.min(sFrac, 1 - sFrac) / 0.05, 0, 1));
            const rand = hash2(sId, 0, 2161);
            const gr = grain[idx];
            const gm = grime[idx];
            const rings = Math.sin((sFrac * 7.5 + gr * 4.5 + rand * 9) * Math.PI) * 0.5 + 0.5;
            const nu = (((u * staves) % 1) - 0.5) / staves;
            const nv = Math.min(Math.abs(v - 0.22), Math.abs(v - 0.78));
            const nail = smooth(clamp((0.011 - Math.sqrt(nu * nu + nv * nv)) / 0.004, 0, 1)) * hoop;

            let r = (0.21 + rand * 0.08 + rings * 0.055) * (0.35 + seam * 0.65) * (1 - bottomDamp);
            let g = (0.13 + rand * 0.05 + rings * 0.035) * (0.35 + seam * 0.65) * (1 - bottomDamp);
            let b = (0.075 + rand * 0.03 + rings * 0.020) * (0.35 + seam * 0.65) * (1 - bottomDamp * 0.85);

            // Soot-iron hoop bands
            r = lerp(r, 0.14 + gm * 0.06, hoop);
            g = lerp(g, 0.14 + gm * 0.06, hoop);
            b = lerp(b, 0.15 + gm * 0.07, hoop);
            r = lerp(r, 0.34, nail); g = lerp(g, 0.33, nail); b = lerp(b, 0.34, nail);

            const h = clamp(lerp(seam * (0.38 + rings * 0.14), 0.84 + nail * 0.14, hoop), 0.05, 0.99);
            const ao = clamp(lerp(0.20 + seam * 0.68 - bottomDamp * 0.2, 0.92, hoop), 0.16, 1.0);
            const rough = clamp(lerp(0.84 - bottomDamp * 0.25, 0.38, hoop), 0.32, 0.95);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, bottomDamp * 0.35 * (1 - hoop));
          }
        }
      }
    },

    // 41. Weathered rough-hewn dark timber palisade logs with vertical cracks
    wood_palisade: {
      size: SIZE,
      normalStrength: 2.25,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const grain = buildFBMField(s, 36, 4, 4, 2221);
        const mossN = buildFBMField(s, 7, 7, 3, 2237);
        const logs = 5;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const baseMud = smooth(clamp((v - 0.68) / 0.32, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const lp = u * logs;
            const lId = Math.floor(lp);
            const lFrac = lp - lId;
            const rand = hash2(lId, 7, 2213);
            const cyl = Math.sqrt(Math.max(0, 1 - Math.pow((lFrac - 0.5) * 2.02, 2)));
            const gr = grain[idx];
            const split = smooth(clamp((0.018 - Math.abs(gr - 0.5)) / 0.018, 0, 1));
            const moss = baseMud * smooth(clamp((mossN[idx] - 0.48) / 0.22, 0, 1));

            const tone = (0.14 + rand * 0.07 + gr * 0.06) * (0.35 + cyl * 0.72) * (1 - split * 0.72);
            let r = tone * 1.12;
            let g = tone * 0.90;
            let b = tone * 0.68;
            r = lerp(r, 0.08, moss * 0.68); g = lerp(g, 0.135, moss * 0.68); b = lerp(b, 0.06, moss * 0.68);
            const h = clamp(cyl * (0.76 + gr * 0.16) - split * 0.34, 0.04, 0.96);
            const ao = clamp(0.18 + cyl * 0.74 - split * 0.42, 0.14, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, clamp(0.90 - baseMud * 0.12, 0.74, 0.96), h, baseMud * 0.18);
          }
        }
      }
    },

    // 42. Dusty coarse grey-taupe woven hemp sackcloth (Pass 2: muted from yellow-brown!)
    burlap_sack: {
      size: SIZE,
      normalStrength: 1.8,
      roughness: 0.95,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const dirt = buildFBMField(s, 7, 7, 3, 2269);
        const wWarp = buildFBMField(s, 10, 10, 2, 2273);
        const fuzz = buildNoise1Field(s, 128, 2281);
        const freq = 42;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const seamDist = Math.abs(v - 0.5);
          const seam = smooth(clamp((0.024 - seamDist) / 0.010, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const j = (wWarp[idx] - 0.5) * 0.004;
            const wu = (u + j) * freq;
            const wv = (v - j) * freq;
            const warpS = Math.pow(Math.abs(Math.sin(wu * Math.PI)), 0.7);
            const weftS = Math.pow(Math.abs(Math.sin(wv * Math.PI)), 0.7);
            const over = ((Math.floor(wu) + Math.floor(wv)) & 1) ? 1 : 0;
            const fiber = over ? Math.max(warpS, weftS * 0.42) : Math.max(weftS, warpS * 0.42);
            const dt = dirt[idx];
            const fz = fuzz[idx];
            const stitch = smooth(clamp((0.010 - Math.abs(seamDist - 0.018)) / 0.005, 0, 1)) * (Math.sin(u * Math.PI * 22) > 0.25 ? 1 : 0);

            // Dusty desaturated grey-taupe hemp
            let r = (0.115 + fiber * 0.255 + fz * 0.03) * (0.82 + dt * 0.24);
            let g = (0.108 + fiber * 0.232 + fz * 0.03) * (0.82 + dt * 0.22);
            let b = (0.092 + fiber * 0.195 + fz * 0.025) * (0.82 + dt * 0.20);
            r *= 1 - seam * 0.34; g *= 1 - seam * 0.34; b *= 1 - seam * 0.34;
            r = lerp(r, 0.42, stitch * 0.85); g = lerp(g, 0.38, stitch * 0.85); b = lerp(b, 0.32, stitch * 0.85);

            const h = clamp(0.14 + fiber * 0.62 + stitch * 0.20 - seam * 0.12, 0.06, 0.98);
            const ao = clamp(0.26 + fiber * 0.70 - seam * 0.20, 0.18, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, 0.95, h, 0.0);
          }
        }
      }
    },

    // 43. Muted dusty aged dark terracotta / stoneware earthenware (Pass 2: desaturated!)
    pottery_clay: {
      size: SIZE,
      normalStrength: 1.5,
      roughness: 0.80,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mottle = buildFBMField(s, 9, 9, 4, 2309);
        const ashN = buildFBMField(s, 6, 6, 3, 2321);
        const grit = buildNoise1Field(s, 112, 2333);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const wheelRib = Math.sin(v * Math.PI * 56) * 0.5 + 0.5;
          const kiln = Math.exp(-Math.pow((v - 0.18) / 0.18, 2)) * 0.50 + smooth(clamp((v - 0.70) / 0.30, 0, 1)) * 0.42;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const mt = mottle[idx];
            const gr = grit[idx];
            const ashDust = smooth(clamp((ashN[idx] - 0.56) / 0.26, 0, 1)) * 0.38;
            // Muted dark dusty earthenware (pulled back from bright orange-red)
            let r = 0.28 + (mt - 0.5) * 0.10 + wheelRib * 0.03 + (gr - 0.5) * 0.04;
            let g = 0.21 + (mt - 0.5) * 0.075 + wheelRib * 0.02 + (gr - 0.5) * 0.03;
            let b = 0.165 + (mt - 0.5) * 0.055 + wheelRib * 0.015 + (gr - 0.5) * 0.02;
            r = lerp(r, 0.25, ashDust); g = lerp(g, 0.23, ashDust); b = lerp(b, 0.20, ashDust);
            const scorch = clamp(kiln * (0.45 + mt * 0.8), 0, 0.84);
            r *= 1 - scorch * 0.56; g *= 1 - scorch * 0.56; b *= 1 - scorch * 0.52;
            const h = clamp(0.42 + wheelRib * 0.22 + (mt - 0.5) * 0.16 + (gr - 0.5) * 0.06, 0.16, 0.88);
            const ao = clamp(0.74 + wheelRib * 0.14 - scorch * 0.18, 0.42, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, clamp(0.76 + (gr - 0.5) * 0.14 + scorch * 0.12 + ashDust * 0.10, 0.64, 0.94), h, 0.0);
          }
        }
      }
    },

    // 44. Pass 3: Soft matte weathered umber/taupe & muted oatmeal-patch cow hide with ~9,000 curved brindled fur strokes (rough 0.90, metal 0)
    hide_cow: {
      size: SIZE,
      normalStrength: 1.25,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const patch = buildFBMField(s, 4, 4, 3, 2357);
        const patchEdge = buildFBMField(s, 9, 9, 3, 2363);
        const hair = buildFBMField(s, 48, 12, 2, 2371);
        const mottle = buildFBMField(s, 12, 12, 3, 2381);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const pv = patch[idx] * 0.72 + patchEdge[idx] * 0.28;
            const cream = smooth(clamp((pv - 0.555) / 0.095, 0, 1));
            const hr = hair[idx];
            const mt = mottle[idx];
            const br = smooth(clamp((hr - 0.56) / 0.18, 0, 1));
            const dk = smooth(clamp((0.44 - hr) / 0.16, 0, 1));
            const mott = smooth(clamp((mt - 0.54) / 0.20, 0, 1));

            // Desaturated weathered umber/taupe base (r 0.21-0.28, g 0.15-0.21, b 0.105-0.145)
            const rU = clamp(0.246 + (hr - 0.5) * 0.034 - mott * 0.022 + br * 0.012 - dk * 0.012, 0.212, 0.278);
            const gU = clamp(0.180 + (hr - 0.5) * 0.028 - mott * 0.017 + br * 0.009 - dk * 0.010, 0.152, 0.208);
            const bU = clamp(0.126 + (hr - 0.5) * 0.019 - mott * 0.012 + br * 0.007 - dk * 0.007, 0.107, 0.143);
            // Muted warm-cream/oatmeal patches (r 0.48-0.56, g 0.43-0.50, b 0.34-0.40)
            const rC = clamp(0.518 + (hr - 0.5) * 0.036 - mott * 0.022 + br * 0.018 - dk * 0.014, 0.482, 0.558);
            const gC = clamp(0.463 + (hr - 0.5) * 0.032 - mott * 0.018 + br * 0.015 - dk * 0.012, 0.432, 0.498);
            const bC = clamp(0.368 + (hr - 0.5) * 0.026 - mott * 0.014 + br * 0.012 - dk * 0.009, 0.342, 0.398);

            const r = lerp(rU, rC, cream);
            const g = lerp(gU, gC, cream);
            const b = lerp(bU, bC, cream);
            const h = clamp(0.42 + (hr - 0.5) * 0.16 + (mt - 0.5) * 0.10 + cream * 0.02, 0.16, 0.72);
            const ao = clamp(0.82 + (hr - 0.5) * 0.10 - mott * 0.09 + cream * 0.03, 0.62, 0.94);
            const rough = clamp(0.89 + (0.5 - hr) * 0.045 + (mt - 0.5) * 0.025, 0.85, 0.93);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
        // ~9,000 overlapping short curved directional fur brush strokes (matte brushed coat, rough 0.85-0.92, wet 0.0)
        const rng = makeRng(23819);
        for (let i = 0; i < 9000; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const ix = (cx | 0) & mask;
          const iy = (cy | 0) & mask;
          const idx = iy * s + ix;
          const pv = patch[idx] * 0.72 + patchEdge[idx] * 0.28;
          const cream = smooth(clamp((pv - 0.555) / 0.095, 0, 1));
          const hr = hair[idx];
          const mt = mottle[idx];
          const mott = smooth(clamp((mt - 0.54) / 0.20, 0, 1));
          const br = smooth(clamp((hr - 0.56) / 0.18, 0, 1));
          const dk = smooth(clamp((0.44 - hr) / 0.16, 0, 1));

          // Palette envelopes per patch type so brindle strokes never drift orange, saturated or plastic
          const loR = lerp(0.212, 0.482, cream), hiR = lerp(0.278, 0.558, cream);
          const loG = lerp(0.152, 0.432, cream), hiG = lerp(0.208, 0.498, cream);
          const loB = lerp(0.107, 0.342, cream), hiB = lerp(0.143, 0.398, cream);
          const baseR = lerp(0.246, 0.518, cream) + (hr - 0.5) * 0.030 - mott * 0.020 + br * 0.014 - dk * 0.012;
          const baseG = lerp(0.180, 0.463, cream) + (hr - 0.5) * 0.026 - mott * 0.016 + br * 0.011 - dk * 0.010;
          const baseB = lerp(0.126, 0.368, cream) + (hr - 0.5) * 0.020 - mott * 0.012 + br * 0.009 - dk * 0.008;

          // Subtle brindle hue variation (warm oat highlights vs deeper taupe-umber strands)
          const brindle = (rng() - 0.5) * 0.05;
          const warm = (rng() - 0.5) * 0.022;
          const ang = Math.PI * 0.5 + Math.sin(cy * 0.03 + cx * 0.025) * 0.28 + (rng() - 0.5) * 0.36;
          const len = 6 + rng() * 8;
          const r0 = clamp((baseR + brindle + warm) * 0.92, loR, hiR);
          const g0 = clamp((baseG + brindle * 0.82 + warm * 0.25) * 0.92, loG, hiG);
          const b0 = clamp((baseB + brindle * 0.56 - warm * 0.35) * 0.92, loB, hiB);
          const r1 = clamp((baseR + brindle * 0.9 + warm) * 1.06, loR, hiR);
          const g1 = clamp((baseG + brindle * 0.74 + warm * 0.25) * 1.06, loG, hiG);
          const b1 = clamp((baseB + brindle * 0.50 - warm * 0.35) * 1.06, loB, hiB);
          stampBlade(buf, mask, cx, cy, ang, len, 0.45 + rng() * 0.55, (rng() - 0.5) * 2.4,
            r0, g0, b0, r1, g1, b1,
            0.38, 0.62, 0.92, 0.85, 0.78, 0.96, 0.0, 0.0);
        }
      }
    },

    // 45. Pale desaturated grey-green rotting corpse flesh with soft subcutaneous veins
    flesh_undead: {
      size: SIZE,
      normalStrength: 1.7,
      roughness: 0.66,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mottle = buildFBMField(s, 7, 7, 4, 2411);
        const veinN = buildFBMField(s, 8, 8, 4, 2423);
        const rot = buildFBMField(s, 14, 14, 3, 2437);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const mt = mottle[idx];
            const vn = smooth(clamp((0.036 - Math.abs(veinN[idx] - 0.5)) / 0.036, 0, 1)) * 0.48;
            const bruise = smooth(clamp((rot[idx] - 0.58) / 0.24, 0, 1));
            let r = 0.36 + mt * 0.14;
            let g = 0.39 + mt * 0.13;
            let b = 0.31 + mt * 0.10;
            r = lerp(r, 0.22, bruise * 0.58); g = lerp(g, 0.17, bruise * 0.58); b = lerp(b, 0.25, bruise * 0.58);
            r = lerp(r, 0.15, vn); g = lerp(g, 0.18, vn); b = lerp(b, 0.19, vn);
            const h = clamp(0.46 + mt * 0.18 + vn * 0.16 - bruise * 0.16, 0.14, 0.94);
            const ao = clamp(0.78 - bruise * 0.26 + mt * 0.12, 0.34, 1.0);
            const rough = clamp(0.68 - bruise * 0.24 + (0.5 - mt) * 0.10, 0.38, 0.86);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, bruise * 0.38);
          }
        }
      }
    },

    // 46. Charred volcanic obsidian-crimson demonic hide with organic ember fissures
    flesh_demon: {
      size: SIZE,
      normalStrength: 2.1,
      roughness: 0.64,
      metallic: 0.06,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 7, 7, 3, 2471);
        const warpV = buildFBMField(s, 7, 7, 3, 2473);
        const scales = buildVoronoiField(s, 9, 2467, 0.84);
        const crust = buildFBMField(s, 14, 14, 3, 2477);
        const magma = buildFBMField(s, 5, 5, 3, 2503);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.055 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.055 + 1) % 1;
            const wi = (((wv * s) | 0) & (s - 1)) * s + (((wu * s) | 0) & (s - 1));
            const e = scales.edge[wi];
            const cr = crust[idx];
            const fissure = smooth(clamp((0.085 - e) / 0.072, 0, 1)) * smooth(clamp((magma[idx] - 0.36) / 0.34, 0, 1));
            const plate = smooth(clamp(1 - scales.d1[wi] * 1.2, 0, 1));

            let r = 0.14 + plate * 0.13 + cr * 0.06;
            let g = 0.045 + plate * 0.04 + cr * 0.02;
            let b = 0.05 + plate * 0.038 + cr * 0.02;
            r = lerp(r, 0.98, fissure);
            g = lerp(g, 0.28 + fissure * 0.30, fissure);
            b = lerp(b, 0.035, fissure);

            const h = clamp(lerp(0.50 + plate * 0.30 + cr * 0.12, 0.08, fissure), 0.05, 0.98);
            const ao = clamp(lerp(0.68 + plate * 0.28, 0.95, fissure), 0.34, 1.0);
            const rough = clamp(lerp(0.66 - plate * 0.14, 0.26, fissure), 0.24, 0.86);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 47. Pass 3: Glossy coagulated oxblood splatter — pooled #4a0b09 core, dark venous clots & feathery dried #2b0705 crust (fast bbox-culled organic blobs, 32 total)
    blood_splatter: {
      size: SIZE,
      normalStrength: 1.75,
      roughness: 0.18,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 7, 7, 4, 2521);
        const warpV = buildFBMField(s, 7, 7, 4, 2527);
        const clot = buildFBMField(s, 14, 14, 4, 2539);
        const fray = buildFBMField(s, 20, 20, 3, 2551);
        const fine = buildFBMField(s, 56, 56, 3, 2557);
        const rng = makeRng(25571);
        const TAU = Math.PI * 2;
        const blobs = [];
        const addBlob = (x, y, rx, ry, angle, mass, fadeW, frayAmt) => {
          const maxR = Math.max(rx, ry);
          const pad = maxR * 1.2 + 0.095; // covers fractal fray + FBM domain warp
          blobs.push({
            x, y, rx, ry, mass,
            ca: Math.cos(angle), sa: Math.sin(angle),
            invFade: 1 / fadeW, fray: frayAmt,
            minX: x - pad, maxX: x + pad, minY: y - pad, maxY: y + pad
          });
        };
        // 1. Central irregular pooled core (slightly elliptical, never a stamped disc)
        addBlob(0.5 + (rng() - 0.5) * 0.025, 0.5 + (rng() - 0.5) * 0.025,
          0.195 + rng() * 0.020, 0.165 + rng() * 0.025, rng() * Math.PI, 1.0, 0.30, 0.26);
        // 7 mid splatters: radial flung blobs & elongated directional streaks
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * TAU + (rng() - 0.5) * 0.55;
          const dist = 0.235 + rng() * 0.085;
          const bx = 0.5 + Math.cos(ang) * dist;
          const by = 0.5 + Math.sin(ang) * dist;
          const baseRad = 0.035 + rng() * 0.033;
          const isStreak = (i & 1) === 0;
          const rx = Math.min(isStreak ? baseRad * (1.35 + rng() * 0.55) : baseRad * (0.92 + rng() * 0.22), 0.125);
          const ry = isStreak ? baseRad * (0.52 + rng() * 0.20) : baseRad * (0.82 + rng() * 0.30);
          const rot = isStreak ? ang + (rng() - 0.5) * 0.30 : rng() * Math.PI;
          addBlob(bx, by, rx, ry, rot, 0.70 + rng() * 0.18, 0.42, 0.34);
        }
        // 24 fine flung micro-droplets scattered around the perimeter (some elongated satellite streaks)
        for (let i = 0; i < 24; i++) {
          const cluster = ((i % 7) / 7) * TAU + (rng() - 0.5) * 1.15;
          const dist = 0.245 + rng() * rng() * 0.155;
          const bx = 0.5 + Math.cos(cluster) * dist;
          const by = 0.5 + Math.sin(cluster) * dist;
          const rad = 0.008 + rng() * rng() * 0.018;
          const streak = rng() < 0.38;
          const rx = Math.min(streak ? rad * (1.5 + rng() * 1.0) : rad * (0.9 + rng() * 0.25), 0.05);
          const ry = streak ? rad * (0.55 + rng() * 0.20) : rad * (0.85 + rng() * 0.3);
          const rot = streak ? cluster + (rng() - 0.5) * 0.4 : rng() * Math.PI;
          addBlob(bx, by, rx, ry, rot, 0.26 + rng() * 0.18, 0.60, 0.30);
        }
        const nBlobs = blobs.length;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            // 2D FBM domain warp for authentic flung splash silhouettes
            const wu = u + (warpU[idx] - 0.5) * 0.105;
            const wv = v + (warpV[idx] - 0.5) * 0.105;
            const fr = fray[idx];
            let cov = 0;
            let mass = 0;
            for (let b = 0; b < nBlobs; b++) {
              const bl = blobs[b];
              if (wu < bl.minX || wu > bl.maxX || wv < bl.minY || wv > bl.maxY) continue;
              const dx = wu - bl.x;
              const dy = wv - bl.y;
              const lx = (dx * bl.ca + dy * bl.sa) / bl.rx;
              const ly = (-dx * bl.sa + dy * bl.ca) / bl.ry;
              const d = Math.sqrt(lx * lx + ly * ly) + (fr - 0.5) * bl.fray;
              const t = clamp((1 - d) * bl.invFade, 0, 1);
              const m = t * t * (3 - 2 * t);
              if (m > cov) { cov = m; mass = bl.mass; }
            }
            const cl = clot[idx];
            const fn = fine[idx];
            // Thickness: 1 = wet coagulated pooled interior, 0 = feathery dried rim (micro-droplets stay mostly matte)
            const T = smooth(clamp((cov - 0.32) / 0.52, 0, 1)) * mass;
            // Dark venous clotted swirls, lighter pooled swirls & irregular dried crust flecks
            const clotDeep = smooth(clamp((0.43 - cl) / 0.15, 0, 1)) * T;
            const clotLift = smooth(clamp((cl - 0.57) / 0.18, 0, 1)) * T;
            const crustFlake = smooth(clamp((fn - 0.48) / 0.24, 0, 1)) * (1 - T);

            // Feathery dried outer rim ~ #2b0705 (r 0.14-0.17, g 0.024-0.030, b 0.018-0.024)
            const rimR = 0.156 + (fn - 0.5) * 0.036 + (cl - 0.5) * 0.018;
            const rimG = 0.027 + (fn - 0.5) * 0.008 + (cl - 0.5) * 0.004;
            const rimB = 0.021 + (fn - 0.5) * 0.006 + (cl - 0.5) * 0.003;
            // Dense coagulated core ~ #4a0b09-#360706 (r 0.20-0.29, g 0.022-0.044, b 0.018-0.036)
            const coreR = 0.247 + (cl - 0.5) * 0.070 + (fn - 0.5) * 0.022 + clotLift * 0.020;
            const coreG = 0.031 + (cl - 0.5) * 0.017 + (fn - 0.5) * 0.008;
            const coreB = 0.026 + (cl - 0.5) * 0.012 + (fn - 0.5) * 0.006;

            let r = lerp(rimR, coreR, T);
            let g = lerp(rimG, coreG, T);
            let b = lerp(rimB, coreB, T);
            // Deep venous clots darken toward #240504
            r = lerp(r, 0.143, clotDeep * 0.88);
            g = lerp(g, 0.020, clotDeep * 0.88);
            b = lerp(b, 0.016, clotDeep * 0.88);
            // Irregular dried crust flecks darken the feathery rim
            r = lerp(r, 0.122, crustFlake * 0.55);
            g = lerp(g, 0.022, crustFlake * 0.50);
            b = lerp(b, 0.017, crustFlake * 0.50);

            // Surface-tension meniscus dome raised inside thick clots, matte crust micro-relief at rim
            const dome = cov * (0.20 + 0.24 * T) + T * 0.20 + (cl - 0.5) * 0.14 * T;
            const h = clamp(0.11 + dome + (fn - 0.5) * (0.11 - 0.05 * T), 0.05, 0.96);
            // Wet glossy core (rough 0.12-0.22, wetness 0.88-0.96) -> matte dried crust rim (rough 0.74-0.88, wetness 0.04-0.16)
            const roughRim = clamp(0.81 + (fn - 0.5) * 0.11 + crustFlake * 0.05 + (cl - 0.5) * 0.04, 0.74, 0.88);
            const roughCore = clamp(0.16 + (cl - 0.5) * 0.09 + (fn - 0.5) * 0.05 - clotDeep * 0.02, 0.12, 0.22);
            const wetRim = clamp(0.10 + (fn - 0.5) * 0.09 + (cl - 0.5) * 0.04, 0.04, 0.16);
            const wetCore = clamp(0.92 + (cl - 0.5) * 0.05, 0.88, 0.96);
            const rough = lerp(roughRim, roughCore, T);
            const wet = lerp(wetRim, wetCore, T);
            const ao = clamp(lerp(0.80 + (fn - 0.5) * 0.10, 0.91 - (cl - 0.5) * 0.10, T), 0.70, 0.98);
            setPixel(buf, x, y, r, g, b, h, cov);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    // 48. Dark carved mossy granite stone slab with ancient recessed runic rings
    rune_stone_ancient: {
      size: SIZE,
      normalStrength: 2.25,
      roughness: 0.84,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const grit = buildFBMField(s, 28, 28, 4, 2579);
        const mossN = buildFBMField(s, 8, 8, 3, 2593);
        const crackN = buildFBMField(s, 11, 11, 3, 2609);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const dy = v - 0.5;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const dx = u - 0.5;
            const idx = row + x;
            const gr = grit[idx];
            const dist = Math.hypot(dx, dy);
            const ang = Math.atan2(dy, dx);
            const ring1 = smooth(clamp((0.014 - Math.abs(dist - 0.40)) / 0.008, 0, 1));
            const ring2 = smooth(clamp((0.012 - Math.abs(dist - 0.27)) / 0.007, 0, 1));
            const ring3 = smooth(clamp((0.011 - Math.abs(dist - 0.12)) / 0.006, 0, 1));
            // Carved ancient radial notch runes between ring1 and ring2
            const inBand = dist > 0.295 && dist < 0.375;
            const spoke = Math.abs(Math.sin(ang * 12));
            const glyph = inBand ? smooth(clamp((0.12 - spoke) / 0.08, 0, 1)) * (hash2(Math.floor((ang + 3.2) * 3.8), 1, 2617) > 0.28 ? 1 : 0) : 0;
            const cross = dist < 0.265 ? smooth(clamp((0.012 - Math.min(Math.abs(dx), Math.abs(dy))) / 0.007, 0, 1)) : 0;
            const carved = clamp(Math.max(ring1, ring2, ring3, glyph, cross), 0, 1);
            const crack = smooth(clamp((0.010 - Math.abs(crackN[idx] - 0.5)) / 0.010, 0, 1)) * 0.62;
            const moss = smooth(clamp((mossN[idx] - 0.58 + (dist > 0.42 ? 0.18 : 0)) / 0.20, 0, 1)) * (1 - carved * 0.4);

            let r = 0.18 + (gr - 0.5) * 0.09;
            let g = 0.195 + (gr - 0.5) * 0.09;
            let b = 0.215 + (gr - 0.5) * 0.10;
            // Deeply recessed shadowed rune carvings
            r = lerp(r, 0.055, carved * 0.85);
            g = lerp(g, 0.068, carved * 0.85);
            b = lerp(b, 0.082, carved * 0.85);
            r *= 1 - crack * 0.58; g *= 1 - crack * 0.58; b *= 1 - crack * 0.55;
            r = lerp(r, 0.078, moss * 0.72); g = lerp(g, 0.148, moss * 0.72); b = lerp(b, 0.068, moss * 0.72);

            const h = clamp(0.66 + (gr - 0.5) * 0.12 - carved * 0.44 - crack * 0.28, 0.08, 0.96);
            const ao = clamp(0.84 - carved * 0.58 - crack * 0.42, 0.18, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, clamp(0.84 + carved * 0.08 - moss * 0.10, 0.66, 0.95), h, moss * 0.22);
          }
        }
      }
    }
  };

  // --------------------------------------------------------------------------
  // SOA.Textures Public API
  // --------------------------------------------------------------------------
  const cache = Object.create(null);
  let _lastGl = null;
  let _lastAniso = null;

  function normalizeRecipe(recipe) {
    if (typeof recipe === 'function') {
      return {
        size: SIZE,
        normalStrength: 1.5,
        roughness: 0.65,
        metallic: 0.0,
        gen: recipe
      };
    }
    if (recipe && typeof recipe === 'object') {
      const gen = typeof recipe.gen === 'function' ? recipe.gen
                : (typeof recipe.fn === 'function' ? recipe.fn
                : (typeof recipe.build === 'function' ? recipe.build : null));
      if (!gen) return null;
      return {
        size: recipe.size || SIZE,
        normalStrength: recipe.normalStrength !== undefined ? recipe.normalStrength : 1.5,
        roughness: recipe.roughness !== undefined ? recipe.roughness : 0.65,
        metallic: recipe.metallic !== undefined ? recipe.metallic : 0.0,
        gen
      };
    }
    return null;
  }

  function buildRecipeEntry(gl, anisoExt, key, recipe) {
    const norm = normalizeRecipe(recipe);
    if (!norm) return null;
    const sz = key === 'white' ? 4 : (norm.size || SIZE);
    const buf = createBuffer(sz);
    norm.gen(buf);
    finalizeORM(buf, norm.roughness);
    const normData = buildNormalData(buf.height, sz, norm.normalStrength);
    return {
      name: key,
      albedo: uploadTexture(gl, buf.albedo, sz, true, anisoExt),
      normal: uploadTexture(gl, normData, sz, false, anisoExt),
      orm: uploadTexture(gl, buf.orm, sz, false, anisoExt),
      roughness: norm.roughness,
      metallic: norm.metallic
    };
  }

  SOA.Textures = {
    initialized: false,
    _utils: {
      SIZE,
      ENV_SIZE,
      hash2,
      smooth,
      sstep,
      lerp,
      clamp,
      makeRng,
      noisePeriodic,
      fbmPeriodic,
      buildFBMField,
      sampleField,
      buildVoronoiField,
      buildNoise1Field,
      createBuffer,
      setPixel,
      setORM,
      blendPixel,
      stampBlade,
      stampPebble,
      stampLeaf,
      finalizeORM,
      buildNormalData
    },

    init(gl) {
      if (this.initialized) return;
      const anisoExt =
        gl.getExtension('EXT_texture_filter_anisotropic') ||
        gl.getExtension('MOZ_EXT_texture_filter_anisotropic') ||
        gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
      _lastGl = gl;
      _lastAniso = anisoExt;

      // Merge any extra or overriding texture recipes registered by sibling modules
      const extras = SOA._extraTexRecipes;
      if (extras) {
        const mergeExtra = (name, recipe) => {
          if (!name) return;
          const norm = normalizeRecipe(recipe);
          if (!norm) return;
          RECIPES[name] = norm;
        };
        if (Array.isArray(extras)) {
          for (let i = 0; i < extras.length; i++) {
            const e = extras[i];
            if (Array.isArray(e)) mergeExtra(e[0], e[1]);
            else if (e && typeof e === 'object') mergeExtra(e.name, e.recipe || e.fn || e.gen || e.build || e);
          }
        } else if (typeof extras === 'object') {
          const ekeys = Object.keys(extras);
          for (let i = 0; i < ekeys.length; i++) mergeExtra(ekeys[i], extras[ekeys[i]]);
        }
      }

      const keys = Object.keys(RECIPES);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const entry = buildRecipeEntry(gl, anisoExt, key, RECIPES[key]);
        if (entry) cache[key] = entry;
      }
      this.initialized = true;
    },

    buildAll(gl) {
      return this.init(gl);
    },

    register(name, recipeFn) {
      if (!name || !recipeFn) return null;
      const norm = normalizeRecipe(recipeFn);
      if (!norm) return null;
      RECIPES[name] = norm;
      if (Array.isArray(SOA._extraTexRecipes)) {
        SOA._extraTexRecipes.push([name, norm]);
      } else {
        SOA._extraTexRecipes = SOA._extraTexRecipes || Object.create(null);
        SOA._extraTexRecipes[name] = norm;
      }
      if (this.initialized && _lastGl) {
        const entry = buildRecipeEntry(_lastGl, _lastAniso, name, norm);
        if (entry) cache[name] = entry;
      }
      return norm;
    },

    has(name) {
      return !!cache[name] || !!RECIPES[name];
    },

    getRecipe(name) {
      return RECIPES[name] || null;
    },

    get(name) {
      if (!name) return cache.white || cache.stone_wall;
      return cache[name] || cache.stone_wall || cache.white;
    },

    list() {
      return Object.keys(cache);
    }
  };

  // --------------------------------------------------------------------------
  // SOA.Icons — Gritty Dark-Fantasy Painted 64x64 Item & Skill Icons
  // --------------------------------------------------------------------------
  const iconCache = Object.create(null);

  function parseColor(c, fallback) {
    if (!c) return fallback;
    if (Array.isArray(c)) {
      const r = Math.round(clamp(c[0], 0, 1) * 255);
      const g = Math.round(clamp(c[1], 0, 1) * 255);
      const b = Math.round(clamp(c[2], 0, 1) * 255);
      return `rgb(${r},${g},${b})`;
    }
    if (typeof c === 'string') return c;
    return fallback;
  }

  function hexToRgbStr(hexOrRgb) {
    if (!hexOrRgb) return null;
    if (Array.isArray(hexOrRgb)) {
      return [
        Math.round(clamp(hexOrRgb[0], 0, 1) * 255),
        Math.round(clamp(hexOrRgb[1], 0, 1) * 255),
        Math.round(clamp(hexOrRgb[2], 0, 1) * 255)
      ];
    }
    if (typeof hexOrRgb === 'string' && hexOrRgb.startsWith('#')) {
      const h = hexOrRgb.length === 4
        ? hexOrRgb[1] + hexOrRgb[1] + hexOrRgb[2] + hexOrRgb[2] + hexOrRgb[3] + hexOrRgb[3]
        : hexOrRgb.slice(1, 7);
      const n = parseInt(h, 16);
      if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    return null;
  }

  function shadeColor(rgb, mult) {
    return `rgb(${clamp(Math.round(rgb[0] * mult), 0, 255)},${clamp(Math.round(rgb[1] * mult), 0, 255)},${clamp(Math.round(rgb[2] * mult), 0, 255)})`;
  }

  function rgbaStr(rgb, a) {
    return `rgba(${clamp(Math.round(rgb[0]), 0, 255)},${clamp(Math.round(rgb[1]), 0, 255)},${clamp(Math.round(rgb[2]), 0, 255)},${a})`;
  }

  function mixRgb(a, b, t) {
    return [
      lerp(a[0], b[0], t),
      lerp(a[1], b[1], t),
      lerp(a[2], b[2], t)
    ];
  }

  function desatDark(rgb, sat, lum) {
    const l = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
    return [
      clamp(Math.round(lerp(l, rgb[0], sat) * lum), 0, 255),
      clamp(Math.round(lerp(l, rgb[1], sat) * lum), 0, 255),
      clamp(Math.round(lerp(l, rgb[2], sat) * lum), 0, 255)
    ];
  }

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 9973) + 1;
  }

  const ELEMENT_COLORS = {
    fire:      [196, 86, 28],
    ice:       [88, 152, 186],
    frost:     [88, 152, 186],
    cold:      [88, 152, 186],
    lightning: [108, 146, 206],
    poison:    [76, 152, 74],
    arcane:    [138, 86, 178],
    shadow:    [118, 72, 156],
    holy:      [198, 162, 86]
  };

  const GRIT_RARITY_AURA = {
    common:    [104, 98, 92],
    magic:     [68, 108, 168],
    rare:      [176, 134, 54],
    epic:      [126, 72, 156],
    legendary: [192, 92, 34]
  };

  function makeIconCanvas() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    return c;
  }

  function paintGrittyIconBase(ctx, rarityId, accentRgb, seed, customAuraRgb) {
    const s = seed || 17;
    const rarRgb = customAuraRgb || GRIT_RARITY_AURA[rarityId] || (
      (SOA.RARITY && SOA.RARITY[rarityId] && hexToRgbStr(SOA.RARITY[rarityId].color))
        ? desatDark(hexToRgbStr(SOA.RARITY[rarityId].color), 0.72, 0.78)
        : [104, 98, 92]
    );

    // Deep charred soot / obsidian-slate base
    const bg = ctx.createRadialGradient(32, 27, 3, 32, 32, 46);
    bg.addColorStop(0, '#1a1618');
    bg.addColorStop(0.5, '#0d0b0e');
    bg.addColorStop(1, '#070608');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 64, 64);

    // Mottled soot & grime cloud blotches
    for (let i = 0; i < 12; i++) {
      const bx = hash2(i, 3, s) * 64;
      const by = hash2(i, 7, s) * 64;
      const br = 8 + hash2(i, 11, s) * 18;
      const light = hash2(i, 19, s) > 0.56;
      const mg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      if (light) {
        mg.addColorStop(0, `rgba(68,60,54,${0.08 + hash2(i, 23, s) * 0.08})`);
      } else {
        mg.addColorStop(0, `rgba(3,2,4,${0.28 + hash2(i, 29, s) * 0.24})`);
      }
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, 64, 64);
    }

    // Moody desaturated rarity / elemental aura
    const glowAlpha = rarityId === 'legendary' ? 0.34
      : rarityId === 'epic' ? 0.28
      : rarityId === 'rare' ? 0.24
      : rarityId === 'magic' ? 0.22
      : rarityId === 'skill' ? 0.36
      : 0.08;
    const rg = ctx.createRadialGradient(32, 31, 2, 32, 32, 33);
    rg.addColorStop(0, rgbaStr(rarRgb, glowAlpha));
    rg.addColorStop(0.55, rgbaStr(rarRgb, glowAlpha * 0.42));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 64, 64);

    if (accentRgb) {
      const muted = desatDark(accentRgb, 0.85, 0.92);
      const ag = ctx.createRadialGradient(32, 29, 1, 32, 30, 27);
      ag.addColorStop(0, rgbaStr(muted, 0.30));
      ag.addColorStop(0.65, rgbaStr(muted, 0.10));
      ag.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ag;
      ctx.fillRect(0, 0, 64, 64);
    }

    // Deterministic pitting & ash micro-grain across background
    for (let i = 0; i < 120; i++) {
      const px = Math.floor(hash2(i, 31, s) * 64);
      const py = Math.floor(hash2(i, 37, s) * 64);
      const v = hash2(i, 41, s);
      if (v > 0.62) {
        ctx.fillStyle = `rgba(110,98,88,${(v - 0.62) * 0.24})`;
      } else {
        ctx.fillStyle = `rgba(2,2,3,${0.18 + (1 - v) * 0.24})`;
      }
      ctx.fillRect(px, py, hash2(i, 43, s) > 0.86 ? 2 : 1, 1);
    }

    // Subtle diagonal hairline scratches in the dark slate plate
    ctx.save();
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 5; i++) {
      const sx = hash2(i, 53, s) * 52 + 6;
      const sy = hash2(i, 59, s) * 52 + 6;
      const len = 8 + hash2(i, 61, s) * 18;
      const ang = -0.95 + hash2(i, 67, s) * 0.55;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(130,118,104,0.08)' : 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paintGrittyIconFinish(ctx, rarityRgb, rarityId, seed) {
    const s = (seed || 17) + 193;

    // Fine weathered soot / oil-canvas grain across the subject
    for (let i = 0; i < 150; i++) {
      const px = Math.floor(hash2(i, 71, s) * 64);
      const py = Math.floor(hash2(i, 73, s) * 64);
      const v = hash2(i, 79, s);
      if (v > 0.68) {
        ctx.fillStyle = `rgba(182,162,138,${(v - 0.68) * 0.14})`;
      } else if (v < 0.44) {
        ctx.fillStyle = `rgba(4,3,4,${0.12 + (0.44 - v) * 0.34})`;
      } else {
        continue;
      }
      ctx.fillRect(px, py, 1, 1);
    }

    // Occasional faint cross-hatch grime nick over subject
    ctx.save();
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 3; i++) {
      const x = 10 + hash2(i, 83, s) * 44;
      const y = 10 + hash2(i, 89, s) * 44;
      const l = 6 + hash2(i, 97, s) * 11;
      const a = -0.8 + hash2(i, 101, s) * 0.6;
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    ctx.restore();

    // Heavy dark-soot radial corner vignette
    const vig = ctx.createRadialGradient(32, 31, 17, 32, 32, 43);
    vig.addColorStop(0, 'rgba(3,2,4,0)');
    vig.addColorStop(0.66, 'rgba(3,2,4,0.20)');
    vig.addColorStop(1, 'rgba(3,2,4,0.72)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 64, 64);

    // Chipped tarnished-iron inner bezel
    // Outer soot lip
    ctx.strokeStyle = 'rgba(4,3,5,0.92)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 62, 62);

    // Worn dark-bronze top/left highlight
    ctx.strokeStyle = 'rgba(138,112,78,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(2.5, 61.5);
    ctx.lineTo(2.5, 2.5);
    ctx.lineTo(61.5, 2.5);
    ctx.stroke();

    // Recessed soot bottom/right shadow
    ctx.strokeStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath();
    ctx.moveTo(61.5, 2.5);
    ctx.lineTo(61.5, 61.5);
    ctx.lineTo(2.5, 61.5);
    ctx.stroke();

    // Subtle rarity-stained edge line
    if (rarityRgb && rarityId !== 'skill') {
      const rarAlpha = rarityId === 'common' ? 0.16 : rarityId === 'magic' ? 0.42 : rarityId === 'rare' ? 0.48 : 0.56;
      ctx.strokeStyle = rgbaStr(desatDark(rarityRgb, 0.78, 0.86), rarAlpha);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(1.5, 1.5, 61, 61);
    }

    // 3 tiny chipped iron nicks along the bezel
    ctx.fillStyle = 'rgba(5,4,6,0.9)';
    const n1 = Math.floor(8 + hash2(1, 107, s) * 48);
    const n2 = Math.floor(8 + hash2(2, 109, s) * 48);
    const n3 = Math.floor(8 + hash2(3, 113, s) * 48);
    ctx.fillRect(n1, 1, 2, 2.5);
    ctx.fillRect(1, n2, 2.5, 2);
    ctx.fillRect(n3, 60.5, 2, 2.5);
  }

  function drawEnchantSparks(ctx, elRgb, seed) {
    if (!elRgb) return;
    const s = seed || 43;
    const muted = desatDark(elRgb, 0.9, 1.0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const px = 12 + hash2(i, 127, s) * 40;
      const py = 10 + hash2(i, 131, s) * 42;
      const rad = 1.1 + hash2(i, 137, s) * 1.6;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad * 3.4);
      g.addColorStop(0, rgbaStr(mixRgb(muted, [235, 224, 200], 0.35), 0.75));
      g.addColorStop(0.4, rgbaStr(muted, 0.32));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSteelGrad(ctx, x1, y1, x2, y2, rgb) {
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    g.addColorStop(0, shadeColor(rgb, 1.24));
    g.addColorStop(0.32, shadeColor(rgb, 0.96));
    g.addColorStop(0.50, shadeColor(rgb, 0.42));
    g.addColorStop(0.76, shadeColor(rgb, 0.74));
    g.addColorStop(1, shadeColor(rgb, 0.34));
    return g;
  }

  function drawIronHiltWrap(ctx, x, y, w, h, leatherRgb) {
    ctx.fillStyle = shadeColor(leatherRgb, 0.56);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 0.9;
    const steps = Math.max(2, Math.floor(h / 2.6));
    for (let i = 0; i < steps; i++) {
      const yy = y + (i + 0.3) * (h / steps);
      ctx.beginPath();
      ctx.moveTo(x, yy);
      ctx.lineTo(x + w, yy + 1.5);
      ctx.stroke();
    }
    ctx.strokeStyle = '#0c0907';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(x, y, w, h);
  }

  function drawRivets(ctx, pts, col) {
    for (let i = 0; i < pts.length; i++) {
      const [rx, ry, rr] = pts[i];
      const rad = rr || 1.1;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.beginPath(); ctx.arc(rx + 0.4, ry + 0.5, rad + 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col || 'rgba(182,158,118,0.75)';
      ctx.beginPath(); ctx.arc(rx, ry, rad, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawItemArtwork(ctx, subtype, tintRgb, elRgb, seed) {
    const baseMetal = tintRgb ? desatDark(tintRgb, 0.58, 0.78) : [126, 130, 138];
    const darkSteel = desatDark(baseMetal, 0.7, 0.72);
    const bronze = [138, 106, 56];
    const agedGold = [158, 124, 58];
    const leather = [78, 48, 30];
    const oak = [68, 46, 30];
    const cloth = tintRgb ? desatDark(tintRgb, 0.65, 0.72) : [64, 52, 82];
    const bone = [164, 148, 118];

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    switch (subtype) {
      case 'sword': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.25);
        // Subtle moody blade glow if enchanted
        if (elRgb) {
          ctx.save();
          ctx.shadowColor = rgbaStr(elRgb, 0.65);
          ctx.shadowBlur = 7;
          ctx.fillStyle = rgbaStr(elRgb, 0.25);
          ctx.beginPath();
          ctx.moveTo(-4, 10); ctx.lineTo(-3.4, -18); ctx.lineTo(0, -28); ctx.lineTo(3.4, -18); ctx.lineTo(4, 10);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        // Cast drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.moveTo(-2.5, 11.5); ctx.lineTo(-2.2, -16.5); ctx.lineTo(1.8, -26); ctx.lineTo(5.6, -16.5); ctx.lineTo(5.8, 11.5);
        ctx.closePath(); ctx.fill();
        // Notched forged blade
        ctx.fillStyle = drawSteelGrad(ctx, -4.5, 0, 4.5, 0, baseMetal);
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-4.2, 10); ctx.lineTo(-3.8, -3); ctx.lineTo(-2.5, -4.2); ctx.lineTo(-3.6, -5.8);
        ctx.lineTo(-3.4, -18); ctx.lineTo(0, -27.5); ctx.lineTo(3.4, -18);
        ctx.lineTo(3.6, -11); ctx.lineTo(2.4, -9.8); ctx.lineTo(3.8, -8.5); ctx.lineTo(4.2, 10);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Deep blood fuller
        ctx.strokeStyle = 'rgba(10,10,14,0.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0.2, 8); ctx.lineTo(0.2, -18); ctx.stroke();
        // Faint whetstone edge glint
        ctx.strokeStyle = elRgb ? rgbaStr(elRgb, 0.72) : 'rgba(218,220,224,0.45)';
        ctx.lineWidth = 0.85;
        ctx.beginPath(); ctx.moveTo(-2.9, 6); ctx.lineTo(-2.6, -18); ctx.lineTo(-0.2, -25.8); ctx.stroke();
        // Oxidized bronze crossguard with downturned tips
        ctx.fillStyle = drawSteelGrad(ctx, -12, 9, 12, 14, bronze);
        ctx.strokeStyle = '#0f0b07'; ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-11.5, 11.5); ctx.lineTo(-8, 9); ctx.lineTo(8, 9); ctx.lineTo(11.5, 11.5);
        ctx.lineTo(10, 14); ctx.lineTo(4.5, 12.6); ctx.lineTo(-4.5, 12.6); ctx.lineTo(-10, 14);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Wrapped leather grip & heavy iron pommel
        drawIronHiltWrap(ctx, -2.3, 13, 4.6, 10, leather);
        ctx.fillStyle = drawSteelGrad(ctx, -3.5, 22, 3.5, 28, bronze);
        ctx.strokeStyle = '#0c0907'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(0, 25, 3.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        break;
      }

      case 'greatsword': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.25);
        if (elRgb) {
          ctx.save();
          ctx.shadowColor = rgbaStr(elRgb, 0.65); ctx.shadowBlur = 8;
          ctx.fillStyle = rgbaStr(elRgb, 0.22);
          ctx.beginPath();
          ctx.moveTo(-6, 12); ctx.lineTo(-5.2, -20); ctx.lineTo(0, -29); ctx.lineTo(5.2, -20); ctx.lineTo(6, 12);
          ctx.closePath(); ctx.fill(); ctx.restore();
        }
        // Broad heavy blade
        ctx.fillStyle = drawSteelGrad(ctx, -7, 0, 7, 0, baseMetal);
        ctx.strokeStyle = '#08080a'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-5.8, 12); ctx.lineTo(-5.4, 2); ctx.lineTo(-6.8, -0.5); ctx.lineTo(-5.1, -2.5);
        ctx.lineTo(-4.8, -19.5); ctx.lineTo(0, -29.5); ctx.lineTo(4.8, -19.5);
        ctx.lineTo(5.1, -13); ctx.lineTo(3.8, -11.4); ctx.lineTo(5.2, -9.8);
        ctx.lineTo(5.4, 2); ctx.lineTo(6.8, -0.5); ctx.lineTo(5.8, 12);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Dark etched rune fuller
        ctx.strokeStyle = 'rgba(8,8,12,0.85)'; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(0, -21); ctx.stroke();
        if (elRgb) {
          ctx.strokeStyle = rgbaStr(elRgb, 0.85); ctx.lineWidth = 1.0;
          ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(0, -19); ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(205,210,218,0.42)'; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(-3.9, 6); ctx.lineTo(-3.7, -19); ctx.stroke();
        }
        // Swept Gothic blackened-iron guard
        ctx.fillStyle = drawSteelGrad(ctx, -14, 9, 14, 15, darkSteel);
        ctx.strokeStyle = '#090707'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-14.5, 7); ctx.lineTo(-6, 10.5); ctx.lineTo(6, 10.5); ctx.lineTo(14.5, 7);
        ctx.lineTo(11.5, 14.5); ctx.lineTo(0, 13.5); ctx.lineTo(-11.5, 14.5);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        drawRivets(ctx, [[-8.5, 12.2, 0.9], [0, 12.0, 1.1], [8.5, 12.2, 0.9]], rgbaStr(agedGold, 0.78));
        // Long two-handed leather hilt
        drawIronHiltWrap(ctx, -2.5, 13.5, 5, 12.5, leather);
        // Faceted iron pommel
        ctx.fillStyle = drawSteelGrad(ctx, -4, 24, 4, 31, bronze);
        ctx.strokeStyle = '#0b0806'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(0, 24.5); ctx.lineTo(4.2, 28); ctx.lineTo(0, 31.5); ctx.lineTo(-4.2, 28); ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      }

      case 'axe': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.22);
        // Charred oak haft
        ctx.fillStyle = drawSteelGrad(ctx, -2.6, 0, 2.6, 0, oak);
        ctx.strokeStyle = '#0b0806'; ctx.lineWidth = 1.4;
        ctx.fillRect(-2.3, -22, 4.6, 48); ctx.strokeRect(-2.3, -22, 4.6, 48);
        drawIronHiltWrap(ctx, -2.6, 9, 5.2, 12, leather);
        // Heavy scarred twin bearded blades
        ctx.fillStyle = drawSteelGrad(ctx, -18, -18, 18, 2, baseMetal);
        ctx.strokeStyle = '#08080a'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-2, -16);
        ctx.quadraticCurveTo(-13, -24, -18.5, -12.5);
        ctx.lineTo(-16.2, -9.2); ctx.lineTo(-18.2, -7.2);
        ctx.quadraticCurveTo(-17.5, -1, -11, 4.5);
        ctx.quadraticCurveTo(-6.5, -2.5, -2, -5);
        ctx.lineTo(2, -5);
        ctx.quadraticCurveTo(6.5, -2.5, 11, 4.5);
        ctx.quadraticCurveTo(18.5, -1.5, 18.2, -12.5);
        ctx.quadraticCurveTo(13, -24, 2, -16);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Dried dark-blood stain near edge
        ctx.fillStyle = 'rgba(72,14,14,0.38)';
        ctx.beginPath(); ctx.ellipse(-13.5, -3, 3.8, 6.2, 0.2, 0, Math.PI * 2); ctx.fill();
        // Crisp whetstone edge highlights
        ctx.strokeStyle = elRgb ? rgbaStr(elRgb, 0.72) : 'rgba(218,220,226,0.50)';
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.moveTo(-16.6, -12); ctx.quadraticCurveTo(-16.8, -3, -10.8, 3.0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(16.6, -12); ctx.quadraticCurveTo(16.8, -3, 10.8, 3.0); ctx.stroke();
        // Oxidized bronze collar & top spike
        ctx.fillStyle = drawSteelGrad(ctx, -4, -28, 4, -16, bronze);
        ctx.strokeStyle = '#0c0806'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-3.6, -18); ctx.lineTo(3.6, -18); ctx.lineTo(0, -29); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillRect(-3.4, -17.5, 6.8, 12.5); ctx.strokeRect(-3.4, -17.5, 6.8, 12.5);
        drawRivets(ctx, [[0, -14, 0.9], [0, -8.5, 0.9]], rgbaStr(agedGold, 0.75));
        break;
      }

      case 'hammer': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.23);
        ctx.fillStyle = drawSteelGrad(ctx, -2.6, 0, 2.6, 0, oak);
        ctx.strokeStyle = '#0a0806'; ctx.lineWidth = 1.4;
        ctx.fillRect(-2.4, -18, 4.8, 44); ctx.strokeRect(-2.4, -18, 4.8, 44);
        drawIronHiltWrap(ctx, -2.7, 9, 5.4, 13, leather);
        // Heavy flanged warhammer block
        ctx.fillStyle = drawSteelGrad(ctx, -16, -21, 16, -6, baseMetal);
        ctx.strokeStyle = '#08080a'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-15.5, -20.5); ctx.lineTo(-13.5, -21.8); ctx.lineTo(13.5, -21.8); ctx.lineTo(15.5, -20.5);
        ctx.lineTo(16.2, -13.5); ctx.lineTo(15.5, -6.5); ctx.lineTo(13.5, -5.2); ctx.lineTo(-13.5, -5.2); ctx.lineTo(-15.5, -6.5);
        ctx.lineTo(-16.2, -13.5);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Oxidized bronze strap bands & central socket
        ctx.fillStyle = drawSteelGrad(ctx, -11, -21, 11, -6, bronze);
        ctx.fillRect(-10.5, -21.4, 3.2, 15.8);
        ctx.fillRect(7.3, -21.4, 3.2, 15.8);
        ctx.fillRect(-3.8, -22.2, 7.6, 17.6);
        ctx.strokeStyle = '#0d0906'; ctx.lineWidth = 1.1;
        ctx.strokeRect(-3.8, -22.2, 7.6, 17.6);
        drawRivets(ctx, [[-9, -18, 0.85], [-9, -9, 0.85], [9, -18, 0.85], [9, -9, 0.85]], 'rgba(202,174,120,0.72)');
        // Top iron spike
        ctx.fillStyle = drawSteelGrad(ctx, -3, -29, 3, -22, darkSteel);
        ctx.beginPath(); ctx.moveTo(-3.2, -22); ctx.lineTo(3.2, -22); ctx.lineTo(0, -30); ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      }

      case 'bow': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.14);
        // Frayed hemp bowstring
        ctx.strokeStyle = 'rgba(176,162,134,0.72)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(-8, -24.5); ctx.lineTo(-10.5, 0); ctx.lineTo(-8, 24.5); ctx.stroke();
        // Weathered ash/yew recurve limbs
        const bowCol = tintRgb ? desatDark(tintRgb, 0.65, 0.68) : [96, 66, 40];
        ctx.strokeStyle = '#0b0805'; ctx.lineWidth = 6.8;
        ctx.beginPath();
        ctx.moveTo(-8, -24.5);
        ctx.bezierCurveTo(6, -22, 16, -12, 14, 0);
        ctx.bezierCurveTo(16, 12, 6, 22, -8, 24.5);
        ctx.stroke();
        ctx.strokeStyle = shadeColor(bowCol, 0.96); ctx.lineWidth = 3.8;
        ctx.stroke();
        // Subtle lightwood highlight along spine
        ctx.strokeStyle = 'rgba(196,162,118,0.28)'; ctx.lineWidth = 1.1;
        ctx.stroke();
        // Iron limb tips & rawhide grip
        ctx.fillStyle = shadeColor(bronze, 0.85);
        ctx.fillRect(10.5, -5.5, 6.2, 11);
        ctx.strokeStyle = '#0e0906'; ctx.lineWidth = 1.1; ctx.strokeRect(10.5, -5.5, 6.2, 11);
        // Nocked dark war arrow
        ctx.strokeStyle = '#8b7355'; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(22, 0); ctx.stroke();
        ctx.fillStyle = '#5c1f1c';
        ctx.beginPath(); ctx.moveTo(-10.5, 0); ctx.lineTo(-6.5, -3.2); ctx.lineTo(-4.5, 0); ctx.lineTo(-6.5, 3.2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = elRgb ? rgbaStr(elRgb, 0.92) : shadeColor(baseMetal, 1.1);
        ctx.strokeStyle = '#0b0a0a'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(25.5, 0); ctx.lineTo(17.5, -3.5); ctx.lineTo(18.8, 0); ctx.lineTo(17.5, 3.5); ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      }

      case 'crossbow': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.22);
        // Stirrup at front
        ctx.strokeStyle = shadeColor(darkSteel, 0.95); ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.arc(0, -17.5, 4.8, Math.PI, 0); ctx.stroke();
        // Heavy walnut stock
        ctx.fillStyle = drawSteelGrad(ctx, -4, -18, 4, 22, oak);
        ctx.strokeStyle = '#0b0805'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-3.4, -16); ctx.lineTo(3.4, -16); ctx.lineTo(4.2, 18); ctx.lineTo(2.4, 24);
        ctx.lineTo(-2.4, 24); ctx.lineTo(-4.2, 18);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Scarred blackened steel prod
        ctx.strokeStyle = '#0a0a0c'; ctx.lineWidth = 6.2;
        ctx.beginPath(); ctx.moveTo(-21, -8); ctx.quadraticCurveTo(0, -21, 21, -8); ctx.stroke();
        ctx.strokeStyle = shadeColor(baseMetal, 0.92); ctx.lineWidth = 3.2; ctx.stroke();
        // Taut twisted string
        ctx.strokeStyle = 'rgba(182,168,140,0.74)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-20, -8); ctx.lineTo(0, 6); ctx.lineTo(20, -8); ctx.stroke();
        // Bolt rail & heavy quarrel
        ctx.strokeStyle = shadeColor(bronze, 0.95); ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, -23.5); ctx.stroke();
        ctx.fillStyle = elRgb ? rgbaStr(elRgb, 0.92) : shadeColor(baseMetal, 1.15);
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(0, -27.5); ctx.lineTo(-3.8, -19.5); ctx.lineTo(3.8, -19.5); ctx.closePath();
        ctx.fill(); ctx.stroke();
        drawRivets(ctx, [[0, 6, 1.1], [0, 14, 0.9]], rgbaStr(agedGold, 0.72));
        break;
      }

      case 'staff': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.22);
        // Gnarled blackened oak shaft
        ctx.fillStyle = drawSteelGrad(ctx, -3, -12, 3, 28, tintRgb ? desatDark(tintRgb, 0.55, 0.52) : [64, 44, 30]);
        ctx.strokeStyle = '#0a0705'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-2.6, -12); ctx.lineTo(2.6, -12); ctx.lineTo(2.9, 27); ctx.lineTo(-2.3, 28);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        drawIronHiltWrap(ctx, -2.9, 2, 5.8, 9, leather);
        // Wrought-iron clawed cradle
        ctx.strokeStyle = '#0c0a09'; ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(-2.2, -10); ctx.quadraticCurveTo(-11.5, -18, -5, -27.5);
        ctx.moveTo(2.2, -10); ctx.quadraticCurveTo(11.5, -18, 5, -27.5);
        ctx.stroke();
        ctx.strokeStyle = shadeColor(bronze, 0.88); ctx.lineWidth = 2.0; ctx.stroke();
        // Smoky cracked crystal orb with restrained glow
        const orbRgb = elRgb || [84, 132, 178];
        const og = ctx.createRadialGradient(-1.5, -20.5, 1, 0, -19.5, 11);
        og.addColorStop(0, rgbaStr(mixRgb(orbRgb, [232, 224, 210], 0.55), 0.92));
        og.addColorStop(0.32, rgbaStr(orbRgb, 0.88));
        og.addColorStop(0.68, rgbaStr(desatDark(orbRgb, 0.7, 0.38), 0.90));
        og.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.arc(0, -19.5, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(20,16,24,0.8)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, -19.5, 6.2, 0, Math.PI * 2); ctx.stroke();
        // Tiny cracked shard glint
        ctx.fillStyle = 'rgba(240,235,220,0.62)';
        ctx.beginPath(); ctx.ellipse(-2.2, -21.8, 1.3, 2.4, 0.5, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'wand': {
        ctx.translate(32, 32); ctx.rotate(-Math.PI * 0.25);
        ctx.fillStyle = drawSteelGrad(ctx, -2.5, 0, 2.5, 0, tintRgb ? desatDark(tintRgb, 0.5, 0.58) : [78, 60, 48]);
        ctx.strokeStyle = '#0a0706'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-2.9, 23); ctx.lineTo(-1.7, -10); ctx.lineTo(1.7, -10); ctx.lineTo(2.9, 23);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Oxidized bronze collars
        ctx.fillStyle = shadeColor(bronze, 0.92);
        ctx.fillRect(-3.5, -11, 7, 3.8); ctx.strokeRect(-3.5, -11, 7, 3.8);
        ctx.fillRect(-3.2, 7.5, 6.4, 3);
        // Jagged rune shard
        const wRgb = elRgb || [136, 94, 178];
        const wg = ctx.createRadialGradient(0, -19, 1, 0, -19, 10.5);
        wg.addColorStop(0, rgbaStr(wRgb, 0.72));
        wg.addColorStop(0.55, rgbaStr(wRgb, 0.24));
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(0, -19, 10.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = drawSteelGrad(ctx, -5, -26, 5, -11, mixRgb(wRgb, [215, 208, 224], 0.22));
        ctx.strokeStyle = '#0e0a14'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, -27); ctx.lineTo(4.8, -18.5); ctx.lineTo(0, -10.5); ctx.lineTo(-4.8, -18.5); ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      }

      case 'shield': {
        const sRgb = tintRgb ? desatDark(tintRgb, 0.55, 0.72) : [78, 82, 92];
        // Drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.48)';
        ctx.beginPath();
        ctx.moveTo(15.5, 14); ctx.lineTo(51.5, 14); ctx.lineTo(51.5, 31);
        ctx.quadraticCurveTo(49.5, 49, 33.5, 57.5); ctx.quadraticCurveTo(17.5, 49, 15.5, 31);
        ctx.closePath(); ctx.fill();
        // Scarred blackened iron heater shield
        ctx.fillStyle = drawSteelGrad(ctx, 13, 10, 51, 55, sRgb);
        ctx.beginPath();
        ctx.moveTo(14, 12); ctx.lineTo(50, 12); ctx.lineTo(50, 29.5);
        ctx.quadraticCurveTo(48, 48, 32, 56);
        ctx.quadraticCurveTo(16, 48, 14, 29.5);
        ctx.closePath(); ctx.fill();
        // Tarnished bronze rim
        ctx.strokeStyle = shadeColor(bronze, 0.88); ctx.lineWidth = 3.0; ctx.stroke();
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.4; ctx.stroke();
        // Recessed cross straps
        ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 4.2;
        ctx.beginPath(); ctx.moveTo(32, 14); ctx.lineTo(32, 53); ctx.moveTo(16, 30); ctx.lineTo(48, 30); ctx.stroke();
        ctx.strokeStyle = shadeColor(bronze, 0.78); ctx.lineWidth = 2.0;
        ctx.stroke();
        // Boss & rivets
        ctx.fillStyle = drawSteelGrad(ctx, 25, 23, 39, 37, bronze);
        ctx.strokeStyle = '#0b0907'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(32, 30, 6.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        drawRivets(ctx, [[19, 16], [45, 16], [19, 39], [45, 39], [32, 49]], 'rgba(182,152,102,0.72)');
        // Diagonal battle gash
        ctx.strokeStyle = 'rgba(6,6,8,0.75)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(20, 20); ctx.lineTo(41, 41); ctx.stroke();
        ctx.strokeStyle = 'rgba(200,204,212,0.34)'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(20.6, 19.2); ctx.lineTo(41.6, 40.2); ctx.stroke();
        break;
      }

      case 'tower_shield': {
        const tRgb = tintRgb ? desatDark(tintRgb, 0.5, 0.68) : [68, 70, 78];
        ctx.fillStyle = drawSteelGrad(ctx, 14, 8, 50, 56, tRgb);
        ctx.beginPath();
        ctx.moveTo(17, 10); ctx.quadraticCurveTo(32, 5.5, 47, 10);
        ctx.lineTo(49, 46); ctx.quadraticCurveTo(32, 57.5, 15, 46);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = shadeColor(bronze, 0.85); ctx.lineWidth = 3.0; ctx.stroke();
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.5; ctx.stroke();
        // Heavy vertical iron & bronze reinforcing ribs
        ctx.fillStyle = drawSteelGrad(ctx, 29.5, 9, 34.5, 52, bronze);
        ctx.fillRect(29.8, 9, 4.4, 43);
        ctx.fillRect(17, 25, 30, 3.6);
        ctx.strokeStyle = '#0c0907'; ctx.lineWidth = 1.0;
        ctx.strokeRect(29.8, 9, 4.4, 43); ctx.strokeRect(17, 25, 30, 3.6);
        drawRivets(ctx, [[21, 14], [43, 14], [21, 26.8], [43, 26.8], [21, 44], [43, 44]], 'rgba(182,154,104,0.68)');
        ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(19, 36); ctx.lineTo(39, 17); ctx.stroke();
        break;
      }

      case 'quiver': {
        ctx.translate(32, 32); ctx.rotate(0.28);
        // Darkened raven / dried-blood / bone arrow fletchings
        const feathers = [[-6.5, -24, '#6e2422'], [-0.5, -27.5, '#b6aa94'], [5.5, -23.5, '#3a3840']];
        for (const [fx, fy, col] of feathers) {
          ctx.strokeStyle = '#7e6546'; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(fx * 0.65, -4); ctx.lineTo(fx, fy); ctx.stroke();
          ctx.fillStyle = col; ctx.strokeStyle = '#0d0907'; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx - 3.6, fy + 8.5); ctx.lineTo(fx + 3.6, fy + 8.5); ctx.closePath();
          ctx.fill(); ctx.stroke();
        }
        // Oiled scarred leather tube
        ctx.fillStyle = drawSteelGrad(ctx, -10, -8, 10, 22, tintRgb ? desatDark(tintRgb, 0.55, 0.62) : leather);
        ctx.strokeStyle = '#0c0806'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.roundRect(-9.5, -8, 19, 31, 4); ctx.fill(); ctx.stroke();
        // Brass bands & buckle
        ctx.fillStyle = drawSteelGrad(ctx, -10, -4, 10, 0, bronze);
        ctx.fillRect(-10, -4.5, 20, 3.8); ctx.strokeRect(-10, -4.5, 20, 3.8);
        ctx.fillRect(-9.8, 12, 19.6, 3.6); ctx.strokeRect(-9.8, 12, 19.6, 3.6);
        drawRivets(ctx, [[-6, -2.6, 0.8], [6, -2.6, 0.8], [-6, 13.8, 0.8], [6, 13.8, 0.8]], 'rgba(204,174,116,0.75)');
        break;
      }

      case 'focus': {
        // Iron-bound Gothic grimoire + moody soul orb
        const fRgb = tintRgb ? desatDark(tintRgb, 0.55, 0.52) : [54, 42, 66];
        const eRgb = elRgb || [96, 132, 178];
        ctx.fillStyle = drawSteelGrad(ctx, 14, 19, 48, 52, fRgb);
        ctx.strokeStyle = '#0b080d'; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.roundRect(15, 21, 32, 29, 2.5); ctx.fill(); ctx.stroke();
        // Oxidized brass corner clasps
        ctx.fillStyle = shadeColor(bronze, 0.88);
        ctx.fillRect(15, 21, 5.5, 5.5); ctx.fillRect(41.5, 21, 5.5, 5.5);
        ctx.fillRect(15, 44.5, 5.5, 5.5); ctx.fillRect(41.5, 44.5, 5.5, 5.5);
        // Soot-stained parchment page edge
        ctx.fillStyle = '#9c8c72';
        ctx.fillRect(19, 45.5, 24, 3.6);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(19, 47.3); ctx.lineTo(43, 47.3); ctx.stroke();
        // Engraved occult sigil
        ctx.strokeStyle = rgbaStr(agedGold, 0.72); ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(31, 34, 6.8, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(31, 26); ctx.lineTo(31, 42); ctx.moveTo(23, 34); ctx.lineTo(39, 34); ctx.stroke();
        // Dim moody hovering orb
        const fg = ctx.createRadialGradient(31.5, 16.5, 1, 32, 17, 12);
        fg.addColorStop(0, rgbaStr(mixRgb(eRgb, [225, 220, 212], 0.48), 0.9));
        fg.addColorStop(0.45, rgbaStr(eRgb, 0.65));
        fg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.arc(32, 17, 12, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'helm_knight': {
        ctx.fillStyle = drawSteelGrad(ctx, 16, 11, 48, 53, baseMetal);
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(16, 33); ctx.quadraticCurveTo(16, 10, 32, 10); ctx.quadraticCurveTo(48, 10, 48, 33);
        ctx.lineTo(46, 48); ctx.lineTo(32, 54); ctx.lineTo(18, 48);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Deep recessed shadow visor slit
        ctx.fillStyle = '#040406';
        ctx.fillRect(19.5, 29, 25, 5.2);
        ctx.fillRect(30, 31, 4, 16);
        // Breath holes
        ctx.fillStyle = '#070709';
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 2; c++) {
            ctx.beginPath(); ctx.arc(23 + c * 3.5, 39 + r * 3.8, 0.95, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(37.5 + c * 3.5, 39 + r * 3.8, 0.95, 0, Math.PI * 2); ctx.fill();
          }
        }
        // Tarnished bronze brow cross & rivets
        ctx.strokeStyle = shadeColor(bronze, 0.95); ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(32, 11); ctx.lineTo(32, 28.5); ctx.moveTo(18, 28.2); ctx.lineTo(46, 28.2); ctx.stroke();
        drawRivets(ctx, [[21, 20], [43, 20], [21, 46], [43, 46]], 'rgba(182,152,102,0.72)');
        break;
      }

      case 'helm_horned': {
        // Scarred curved ivory-bone horns
        ctx.fillStyle = drawSteelGrad(ctx, 8, 6, 23, 24, bone);
        ctx.strokeStyle = '#120d08'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(19, 24); ctx.quadraticCurveTo(3.5, 17, 10, 5.5); ctx.quadraticCurveTo(14.5, 15.5, 23, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = drawSteelGrad(ctx, 41, 6, 56, 24, bone);
        ctx.beginPath(); ctx.moveTo(45, 24); ctx.quadraticCurveTo(60.5, 17, 54, 5.5); ctx.quadraticCurveTo(49.5, 15.5, 41, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
        // Blackened iron dreadhelm
        ctx.fillStyle = drawSteelGrad(ctx, 18, 14, 46, 52, tintRgb ? desatDark(tintRgb, 0.45, 0.58) : [68, 58, 60]);
        ctx.strokeStyle = '#090809'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(18, 34); ctx.quadraticCurveTo(18, 14, 32, 14); ctx.quadraticCurveTo(46, 14, 46, 34);
        ctx.lineTo(43, 50); ctx.lineTo(32, 54); ctx.lineTo(21, 50);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Deep visor shadow + narrow smoldering eye slits
        ctx.fillStyle = '#050406';
        ctx.fillRect(21, 29, 22, 6);
        const eyeCol = elRgb ? rgbaStr(elRgb, 0.92) : '#d44c1c';
        ctx.fillStyle = eyeCol;
        ctx.fillRect(22.5, 31, 6.2, 2.2);
        ctx.fillRect(35.3, 31, 6.2, 2.2);
        break;
      }

      case 'helm_hood': {
        const hRgb = tintRgb ? desatDark(tintRgb, 0.62, 0.58) : [36, 52, 42];
        ctx.fillStyle = drawSteelGrad(ctx, 12, 10, 52, 54, hRgb);
        ctx.strokeStyle = '#070a08'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(32, 8); ctx.quadraticCurveTo(52, 18, 50, 50);
        ctx.lineTo(32, 55); ctx.lineTo(14, 50); ctx.quadraticCurveTo(12, 18, 32, 8);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Heavy draped folds
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(32, 9); ctx.quadraticCurveTo(21, 18, 19, 44); ctx.moveTo(32, 9); ctx.quadraticCurveTo(43, 18, 45, 44); ctx.stroke();
        // Deep abyssal void
        ctx.fillStyle = '#040506';
        ctx.beginPath(); ctx.ellipse(32, 34, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
        // Subtle narrowed shadowed eyes
        ctx.fillStyle = elRgb ? rgbaStr(elRgb, 0.88) : 'rgba(138,186,154,0.8)';
        ctx.fillRect(26, 32.5, 3.8, 1.8); ctx.fillRect(34.2, 32.5, 3.8, 1.8);
        break;
      }

      case 'helm_crown': {
        const cRgb = tintRgb ? desatDark(tintRgb, 0.62, 0.76) : agedGold;
        ctx.fillStyle = drawSteelGrad(ctx, 10, 14, 54, 48, cRgb);
        ctx.strokeStyle = '#120c04'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(12, 46); ctx.lineTo(10, 21); ctx.lineTo(21.5, 30); ctx.lineTo(32, 12.5);
        ctx.lineTo(42.5, 30); ctx.lineTo(54, 21); ctx.lineTo(52, 46);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.fillRect(13, 35, 38, 10);
        // Deep blood-ruby cabochons
        const gCol = elRgb ? rgbaStr(elRgb, 0.92) : '#9e1c24';
        ctx.fillStyle = gCol; ctx.strokeStyle = '#140c06'; ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.arc(32, 39.5, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(20, 40, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(44, 40, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,218,200,0.58)';
        ctx.beginPath(); ctx.arc(31, 38.2, 1.0, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'helm_wizard': {
        const wRgb = tintRgb ? desatDark(tintRgb, 0.56, 0.56) : [44, 40, 68];
        ctx.fillStyle = drawSteelGrad(ctx, 10, 10, 54, 52, wRgb);
        ctx.strokeStyle = '#09070e'; ctx.lineWidth = 1.6;
        // Battered drooping brim
        ctx.beginPath(); ctx.ellipse(32, 45, 23, 8, -0.05, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Slouching Gothic spire
        ctx.beginPath();
        ctx.moveTo(19, 43); ctx.quadraticCurveTo(20, 21, 41, 9);
        ctx.quadraticCurveTo(37, 23, 45, 43);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Tarnished bronze buckle band
        ctx.fillStyle = shadeColor(bronze, 0.88);
        ctx.fillRect(19, 39, 26, 4.2); ctx.strokeRect(19, 39, 26, 4.2);
        ctx.fillStyle = shadeColor(agedGold, 0.95);
        ctx.fillRect(28.5, 38.2, 7, 5.8); ctx.strokeRect(28.5, 38.2, 7, 5.8);
        ctx.fillStyle = '#0c0a12';
        ctx.fillRect(30.5, 39.8, 3, 2.6);
        break;
      }

      case 'plate': {
        ctx.fillStyle = drawSteelGrad(ctx, 12, 12, 52, 54, baseMetal);
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.6;
        // Layered fluted pauldrons
        ctx.beginPath(); ctx.arc(17, 22, 9.2, Math.PI * 0.8, Math.PI * 2.1); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(47, 22, 9.2, Math.PI * 0.9, Math.PI * 2.2); ctx.fill(); ctx.stroke();
        // Gothic sculpted cuirass
        ctx.beginPath();
        ctx.moveTo(18, 16); ctx.lineTo(26, 13); ctx.quadraticCurveTo(32, 18.5, 38, 13); ctx.lineTo(46, 16);
        ctx.lineTo(44, 46); ctx.lineTo(32, 54); ctx.lineTo(20, 46);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Laminated waist lames & sternum keel
        ctx.strokeStyle = 'rgba(0,0,0,0.62)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(20, 34); ctx.lineTo(44, 34); ctx.moveTo(20.5, 40); ctx.lineTo(43.5, 40); ctx.stroke();
        ctx.strokeStyle = shadeColor(bronze, 0.9); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(32, 17); ctx.lineTo(32, 52); ctx.stroke();
        drawRivets(ctx, [[21, 19], [43, 19], [23, 36.8], [41, 36.8], [15, 22], [49, 22]], 'rgba(182,152,102,0.72)');
        break;
      }

      case 'leather': {
        const lRgb = tintRgb ? desatDark(tintRgb, 0.62, 0.66) : leather;
        ctx.fillStyle = drawSteelGrad(ctx, 14, 14, 50, 52, lRgb);
        ctx.strokeStyle = '#0c0805'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(17, 15); ctx.lineTo(26, 12); ctx.lineTo(32, 19); ctx.lineTo(38, 12); ctx.lineTo(47, 15);
        ctx.lineTo(48, 28); ctx.lineTo(42, 30); ctx.lineTo(43, 52); ctx.lineTo(21, 52); ctx.lineTo(22, 30); ctx.lineTo(16, 28);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Crossed leather harness & rusted buckle
        ctx.strokeStyle = 'rgba(20,12,8,0.82)'; ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(21, 41); ctx.lineTo(43, 41); ctx.moveTo(22, 22); ctx.lineTo(42, 38); ctx.stroke();
        ctx.fillStyle = shadeColor(bronze, 0.9); ctx.fillRect(29, 38, 6, 6);
        ctx.strokeStyle = '#0b0805'; ctx.lineWidth = 1.0; ctx.strokeRect(29, 38, 6, 6);
        drawRivets(ctx, [[24, 18], [40, 18], [24, 48], [40, 48], [24, 34], [40, 34]], 'rgba(176,144,96,0.70)');
        break;
      }

      case 'robe': {
        ctx.fillStyle = drawSteelGrad(ctx, 14, 12, 50, 56, cloth);
        ctx.strokeStyle = '#0a070d'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(24, 12); ctx.lineTo(10, 24); ctx.lineTo(14, 34); ctx.lineTo(20, 30);
        ctx.lineTo(14.5, 56); ctx.lineTo(23, 53.5); ctx.lineTo(32, 56.5); ctx.lineTo(41, 53.5); ctx.lineTo(49.5, 56);
        ctx.lineTo(44, 30); ctx.lineTo(50, 34); ctx.lineTo(54, 24); ctx.lineTo(40, 12);
        ctx.quadraticCurveTo(32, 20, 24, 12);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Heavy shadowed folds
        ctx.strokeStyle = 'rgba(0,0,0,0.48)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(25, 36); ctx.lineTo(21, 54); ctx.moveTo(39, 36); ctx.lineTo(43, 54); ctx.stroke();
        // Tarnished gold stole & belt
        ctx.strokeStyle = shadeColor(bronze, 0.92); ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(32, 18); ctx.lineTo(32, 55); ctx.moveTo(20, 35); ctx.lineTo(44, 35); ctx.stroke();
        break;
      }

      case 'gloves': {
        const gRgb = tintRgb ? desatDark(tintRgb, 0.55, 0.72) : baseMetal;
        ctx.fillStyle = drawSteelGrad(ctx, 18, 12, 46, 54, gRgb);
        ctx.strokeStyle = '#09090b'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(20, 52); ctx.lineTo(17.5, 34); ctx.lineTo(14, 26); ctx.lineTo(19, 22);
        ctx.lineTo(22, 14); ctx.lineTo(27, 13); ctx.lineTo(29, 10); ctx.lineTo(35, 10);
        ctx.lineTo(38, 13); ctx.lineTo(43, 15); ctx.lineTo(44.5, 34); ctx.lineTo(42, 52);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(19, 36); ctx.lineTo(43, 36); ctx.moveTo(20, 25); ctx.lineTo(43, 25); ctx.stroke();
        ctx.strokeStyle = shadeColor(bronze, 0.9); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(19, 34.8); ctx.lineTo(43, 34.8); ctx.stroke();
        drawRivets(ctx, [[23, 24], [31, 24], [39, 24], [24, 46], [38, 46]], 'rgba(182,152,102,0.72)');
        break;
      }

      case 'boots': {
        const bRgb = tintRgb ? desatDark(tintRgb, 0.55, 0.64) : leather;
        ctx.fillStyle = drawSteelGrad(ctx, 14, 12, 52, 52, bRgb);
        ctx.strokeStyle = '#0b0806'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(20, 14); ctx.lineTo(36, 14); ctx.lineTo(36, 37);
        ctx.quadraticCurveTo(50, 39.5, 52, 50); ctx.lineTo(18, 50); ctx.lineTo(20, 14);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Mud-caked dark sole
        ctx.fillStyle = '#181412';
        ctx.fillRect(18, 47.5, 33.5, 3.2);
        // Iron greave knee cuff & straps
        ctx.fillStyle = shadeColor(bronze, 0.85);
        ctx.fillRect(19, 14, 18, 4.2); ctx.strokeRect(19, 14, 18, 4.2);
        ctx.fillRect(19, 31.5, 18, 3.0);
        // Iron toe cap
        ctx.fillStyle = drawSteelGrad(ctx, 41, 41, 52, 48, darkSteel);
        ctx.beginPath(); ctx.moveTo(41, 40.5); ctx.quadraticCurveTo(50.5, 42, 52, 48); ctx.lineTo(40, 48); ctx.closePath(); ctx.fill();
        break;
      }

      case 'ring': {
        const rMetal = tintRgb ? desatDark(tintRgb, 0.62, 0.78) : agedGold;
        ctx.strokeStyle = '#0f0a04'; ctx.lineWidth = 9.2;
        ctx.beginPath(); ctx.ellipse(32, 36.5, 15, 12, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = shadeColor(rMetal, 0.92); ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(225,204,158,0.34)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(32, 35.8, 15.2, 12, 0, Math.PI * 1.1, Math.PI * 1.85); ctx.stroke();
        // Faceted deep gem & dark prongs
        const rGem = elRgb || [84, 128, 168];
        ctx.fillStyle = drawSteelGrad(ctx, 24, 14, 40, 29, rGem);
        ctx.strokeStyle = '#0e0a0c'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(32, 13.5); ctx.lineTo(40, 22); ctx.lineTo(32, 29.5); ctx.lineTo(24, 22); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(240,235,225,0.65)';
        ctx.beginPath(); ctx.arc(29.8, 19.6, 1.5, 0, Math.PI * 2); ctx.fill();
        break;
      }

      case 'amulet': {
        // Heavy oxidized link chain
        ctx.strokeStyle = '#0d0905'; ctx.lineWidth = 3.8;
        ctx.beginPath(); ctx.moveTo(15, 10); ctx.quadraticCurveTo(32, 35, 49, 10); ctx.stroke();
        ctx.strokeStyle = shadeColor(bronze, 0.95); ctx.lineWidth = 1.9;
        ctx.stroke();
        // Gothic diamond reliquary frame
        ctx.fillStyle = drawSteelGrad(ctx, 20, 23, 44, 54, bronze);
        ctx.strokeStyle = '#0d0804'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(32, 22.5); ctx.lineTo(44.5, 38); ctx.lineTo(32, 54.5); ctx.lineTo(19.5, 38); ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Deep blood / arcane cabochon gem
        const aGem = elRgb || (tintRgb ? desatDark(tintRgb, 0.72, 0.85) : [146, 30, 36]);
        const ag = ctx.createRadialGradient(29.5, 35.5, 1, 32, 38, 10.5);
        ag.addColorStop(0, rgbaStr(mixRgb(aGem, [238, 224, 210], 0.42), 0.95));
        ag.addColorStop(0.45, rgbaStr(aGem, 0.95));
        ag.addColorStop(1, rgbaStr(desatDark(aGem, 0.7, 0.25), 0.98));
        ctx.fillStyle = ag;
        ctx.beginPath(); ctx.moveTo(32, 27); ctx.lineTo(39.8, 38); ctx.lineTo(32, 49); ctx.lineTo(24.2, 38); ctx.closePath();
        ctx.fill();
        break;
      }

      case 'hp_potion':
      case 'mp_potion':
      case 'rejuv_potion': {
        // Authentic Diablo II Resurrected blown-glass medieval flask
        const liq = subtype === 'hp_potion' ? [146, 18, 24]
          : subtype === 'mp_potion' ? [26, 58, 134]
          : [98, 32, 128];
        const liqHi = subtype === 'hp_potion' ? [206, 52, 48]
          : subtype === 'mp_potion' ? [68, 122, 206]
          : [152, 74, 186];

        // Ground shadow beneath flask
        ctx.fillStyle = 'rgba(0,0,0,0.52)';
        ctx.beginPath(); ctx.ellipse(32, 54, 14, 3.6, 0, 0, Math.PI * 2); ctx.fill();

        // Wooden cork stopper
        ctx.fillStyle = drawSteelGrad(ctx, 27, 8, 37, 17, [104, 72, 46]);
        ctx.strokeStyle = '#0d0805'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(27.2, 9); ctx.lineTo(36.8, 9); ctx.lineTo(35.8, 17.5); ctx.lineTo(28.2, 17.5); ctx.closePath();
        ctx.fill(); ctx.stroke();

        // Smoky thick glass neck
        ctx.fillStyle = 'rgba(136,144,148,0.22)';
        ctx.strokeStyle = 'rgba(182,190,194,0.42)'; ctx.lineWidth = 1.4;
        ctx.fillRect(25.5, 16.5, 13, 8.5); ctx.strokeRect(25.5, 16.5, 13, 8.5);
        // Thick blown lip rim
        ctx.fillStyle = 'rgba(162,170,174,0.34)';
        ctx.beginPath(); ctx.roundRect(23.5, 15, 17, 3.2, 1.5); ctx.fill(); ctx.stroke();

        // Hemp twine wrap around neck
        ctx.strokeStyle = '#8b7352'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(24.5, 20.5); ctx.lineTo(39.5, 21.8); ctx.moveTo(24.5, 23); ctx.lineTo(39.5, 21.2); ctx.stroke();

        // Dark wax drip seal on neck
        ctx.fillStyle = subtype === 'mp_potion' ? '#4a1b24' : '#521216';
        ctx.beginPath();
        ctx.moveTo(35.5, 18.5); ctx.lineTo(39.5, 21.5); ctx.lineTo(38, 28); ctx.quadraticCurveTo(36.5, 26, 35.5, 22);
        ctx.closePath(); ctx.fill();

        // Smoky outer blown-glass body
        const glassBg = ctx.createRadialGradient(26, 34, 2, 32, 39, 17.5);
        glassBg.addColorStop(0, 'rgba(128,132,138,0.24)');
        glassBg.addColorStop(0.75, 'rgba(34,34,38,0.68)');
        glassBg.addColorStop(1, 'rgba(12,12,14,0.92)');
        ctx.fillStyle = glassBg;
        ctx.beginPath(); ctx.arc(32, 39, 16.5, 0, Math.PI * 2); ctx.fill();

        // Liquid clipped inside lower ~78% of flask
        ctx.save();
        ctx.beginPath(); ctx.arc(32, 39, 14.5, 0, Math.PI * 2); ctx.clip();
        const lg = ctx.createRadialGradient(27.5, 36, 1, 32, 42, 16);
        lg.addColorStop(0, rgbaStr(liqHi, 0.96));
        lg.addColorStop(0.45, rgbaStr(liq, 0.96));
        lg.addColorStop(1, rgbaStr(desatDark(liq, 0.7, 0.25), 0.98));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(15, 31.5);
        ctx.quadraticCurveTo(32, 34.5, 49, 30.8);
        ctx.lineTo(49, 57); ctx.lineTo(15, 57);
        ctx.closePath(); ctx.fill();
        // Meniscus highlight
        ctx.strokeStyle = rgbaStr(mixRgb(liqHi, [235, 225, 210], 0.35), 0.55);
        ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(18, 31.8); ctx.quadraticCurveTo(32, 34.2, 46, 31.2); ctx.stroke();
        ctx.restore();

        // Thick smoky glass contour & diagonal scratches
        ctx.strokeStyle = 'rgba(168,176,182,0.36)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(32, 39, 16.2, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(8,8,10,0.88)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(32, 39, 17.0, 0, Math.PI * 2); ctx.stroke();

        // Restrained curved glass specular highlight
        ctx.strokeStyle = 'rgba(232,236,240,0.52)'; ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.arc(32, 39, 12.6, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
        ctx.strokeStyle = 'rgba(210,214,220,0.22)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(39, 33); ctx.lineTo(43, 37); ctx.stroke();
        break;
      }

      case 'elixir_power':
      case 'elixir_haste': {
        const liq = subtype === 'elixir_power' ? [168, 86, 24] : [48, 124, 96];
        const liqHi = subtype === 'elixir_power' ? [220, 146, 54] : [96, 176, 134];
        // Cork + twine
        ctx.fillStyle = drawSteelGrad(ctx, 27, 8, 37, 16, [104, 72, 46]);
        ctx.strokeStyle = '#0d0805'; ctx.lineWidth = 1.3;
        ctx.fillRect(27.5, 8.5, 9, 7.5); ctx.strokeRect(27.5, 8.5, 9, 7.5);
        // Faceted medieval alchemical flask
        const eg = ctx.createLinearGradient(18, 22, 46, 54);
        eg.addColorStop(0, rgbaStr(liqHi, 0.94));
        eg.addColorStop(0.55, rgbaStr(liq, 0.96));
        eg.addColorStop(1, rgbaStr(desatDark(liq, 0.7, 0.28), 0.98));
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.moveTo(26, 16); ctx.lineTo(38, 16); ctx.lineTo(48, 47); ctx.quadraticCurveTo(32, 55.5, 16, 47);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = shadeColor(bronze, 0.92); ctx.lineWidth = 1.8; ctx.stroke();
        ctx.strokeStyle = '#0b0806'; ctx.lineWidth = 1.0; ctx.stroke();
        // Neck collar
        ctx.fillStyle = shadeColor(bronze, 0.85);
        ctx.fillRect(24.5, 15.5, 15, 4.2); ctx.strokeRect(24.5, 15.5, 15, 4.2);
        // Restrained curved glass highlight
        ctx.strokeStyle = 'rgba(232,226,214,0.48)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(26, 26); ctx.lineTo(20.5, 44); ctx.stroke();
        break;
      }

      case 'portal_scroll': {
        ctx.translate(32, 32); ctx.rotate(-0.22);
        // Aged torn yellowed-soot parchment
        ctx.fillStyle = drawSteelGrad(ctx, -15, -22, 15, 22, [154, 134, 98]);
        ctx.strokeStyle = '#1b1208'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-13, -21); ctx.lineTo(13, -21);
        ctx.lineTo(14.5, -6); ctx.lineTo(11.8, -1); ctx.lineTo(13.8, 5); ctx.lineTo(13, 21);
        ctx.lineTo(-13, 21); ctx.lineTo(-14.2, 8); ctx.lineTo(-12.2, 2); ctx.lineTo(-13.6, -9);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Charred edge soot
        ctx.fillStyle = 'rgba(26,18,10,0.42)';
        ctx.fillRect(-13.5, -20.5, 27, 3.8);
        ctx.fillRect(-13.5, 17, 27, 3.8);
        // Wooden scroll dowels
        ctx.fillStyle = drawSteelGrad(ctx, -17, -24, 17, -18, oak);
        ctx.fillRect(-17, -23.8, 34, 5.2); ctx.strokeRect(-17, -23.8, 34, 5.2);
        ctx.fillRect(-17, 18.4, 34, 5.2); ctx.strokeRect(-17, 18.4, 34, 5.2);
        // Inked & faintly glowing cold-blue rune glyph
        ctx.strokeStyle = 'rgba(24,52,102,0.85)'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(0, -1, 7.6, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(104,162,226,0.92)'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(0, -1, 7.6, 0, Math.PI * 2);
        ctx.moveTo(0, -10.5); ctx.lineTo(0, 8.5); ctx.moveTo(-9.5, -1); ctx.lineTo(9.5, -1); ctx.stroke();
        // Dark crimson wax seal on lower corner
        ctx.fillStyle = '#5c1418'; ctx.strokeStyle = '#1b0608'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(8.5, 12.5, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(196,68,62,0.45)';
        ctx.beginPath(); ctx.arc(7.4, 11.4, 1.4, 0, Math.PI * 2); ctx.fill();
        break;
      }

      default: {
        // Tarnished antique gold medallion / coin relic
        const g = ctx.createRadialGradient(28, 26, 2, 32, 32, 16);
        g.addColorStop(0, '#c29e54'); g.addColorStop(0.6, '#7a5c24'); g.addColorStop(1, '#2b1e0a');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(32, 32, 15, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#140c04'; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.strokeStyle = 'rgba(218,188,120,0.4)'; ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.arc(32, 32, 10.5, 0, Math.PI * 2); ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }

  function addEmberDust(ctx, rgb, count, seed) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const px = 6 + hash2(i, 151, seed) * 52;
      const py = 6 + hash2(i, 157, seed) * 52;
      const r = 0.8 + hash2(i, 163, seed) * 1.4;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 3.0);
      g.addColorStop(0, rgbaStr(mixRgb(rgb, [242, 230, 208], 0.45), 0.72));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px, py, r * 3.0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function strokePainterly(ctx, drawPathFn, outerRgb, coreRgb, outerW, coreW) {
    ctx.save();
    ctx.strokeStyle = rgbaStr(outerRgb, 0.34);
    ctx.lineWidth = outerW * 2.1;
    drawPathFn(); ctx.stroke();

    ctx.strokeStyle = rgbaStr(outerRgb, 0.88);
    ctx.lineWidth = outerW;
    drawPathFn(); ctx.stroke();

    ctx.strokeStyle = rgbaStr(coreRgb, 0.96);
    ctx.lineWidth = coreW;
    drawPathFn(); ctx.stroke();
    ctx.restore();
  }

  function drawSkillIcon(skillId) {
    const c = makeIconCanvas();
    const ctx = c.getContext('2d');
    const seed = hashStr('skill_' + skillId);

    const themes = {
      // Warrior — blood iron, charred ember, smoked steel
      w_cleave:    [[84, 24, 16], [198, 78, 30], [238, 198, 134]],
      w_whirlwind: [[78, 28, 18], [186, 92, 34], [228, 202, 148]],
      w_leap:      [[66, 32, 16], [192, 102, 32], [238, 208, 138]],
      w_warcry:    [[74, 34, 14], [196, 128, 38], [242, 222, 162]],
      w_seismic:   [[82, 20, 14], [204, 62, 22], [240, 186, 98]],
      w_avatar:    [[92, 18, 14], [208, 56, 22], [242, 206, 122]],
      // Archer — weathered moss, cold storm-blue, smoked ash
      a_shot:      [[20, 48, 34], [64, 156, 106], [198, 226, 204]],
      a_volley:    [[18, 40, 58], [76, 148, 192], [208, 228, 240]],
      a_vault:     [[30, 22, 52], [122, 92, 178], [218, 208, 232]],
      a_rail:      [[18, 36, 62], [78, 152, 212], [232, 242, 250]],
      a_trap:      [[20, 46, 24], [74, 158, 78], [202, 226, 174]],
      a_rain:      [[22, 38, 58], [94, 164, 204], [224, 218, 188]],
      // Mage — abyssal indigo, glacial steel, smoked amethyst, volcanic ember
      m_bolt:      [[16, 30, 62], [74, 132, 212], [212, 228, 248]],
      m_lightning: [[18, 32, 66], [94, 158, 224], [240, 246, 255]],
      m_blink:     [[34, 20, 62], [134, 88, 192], [226, 214, 242]],
      m_frostnova: [[14, 42, 62], [96, 182, 216], [234, 246, 252]],
      m_meteor:    [[78, 18, 12], [204, 68, 24], [244, 206, 122]],
      m_tempest:   [[24, 28, 66], [104, 148, 216], [238, 212, 142]],
      // Utility — smoked silver-iron & cold twilight sapphire
      dodge:       [[24, 24, 28], [132, 138, 146], [216, 218, 222]],
      portal:      [[16, 32, 60], [66, 132, 208], [208, 228, 248]]
    };

    const [bgRgb, midRgb, hiRgb] = themes[skillId] || [[34, 32, 36], [138, 132, 126], [212, 206, 198]];
    paintGrittyIconBase(ctx, 'skill', bgRgb, seed, bgRgb);

    // Subtle secondary dark-tinted glow behind focal point
    const ag = ctx.createRadialGradient(32, 31, 2, 32, 32, 27);
    ag.addColorStop(0, rgbaStr(midRgb, 0.34));
    ag.addColorStop(0.65, rgbaStr(bgRgb, 0.16));
    ag.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ag;
    ctx.fillRect(0, 0, 64, 64);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (skillId) {
      case 'w_cleave':
        // Violent jagged sweeping axe/blade arc + blood-ember spray
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.arc(21, 39, 25, -1.32, 0.32);
        }, midRgb, hiRgb, 5.4, 2.2);
        ctx.strokeStyle = rgbaStr([162, 24, 20], 0.72); ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(21, 39, 28.5, -1.05, 0.18); ctx.stroke();
        // Dark steel blade silhouette behind arc
        ctx.strokeStyle = '#121014'; ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(14, 52); ctx.lineTo(44, 18); ctx.stroke();
        addEmberDust(ctx, midRgb, 8, seed);
        break;

      case 'w_whirlwind':
        // Torn vortex of overlapping dark-steel & ember slash rings
        for (let i = 0; i < 3; i++) {
          strokePainterly(ctx, () => {
            ctx.beginPath(); ctx.arc(32, 32, 10 + i * 7.2, i * 1.45, i * 1.45 + 4.3);
          }, i === 0 ? midRgb : [132, 92, 62], i === 0 ? hiRgb : midRgb, 3.8 - i * 0.7, 1.5);
        }
        ctx.fillStyle = rgbaStr(hiRgb, 0.92);
        ctx.beginPath(); ctx.arc(32, 32, 3.2, 0, Math.PI * 2); ctx.fill();
        addEmberDust(ctx, midRgb, 10, seed);
        break;

      case 'w_leap':
        // Towering arched downward plunge slamming cracked earth
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(12, 46); ctx.quadraticCurveTo(28, 6, 46, 40);
        }, midRgb, hiRgb, 3.6, 1.5);
        // Cracked impact ground burst
        ctx.strokeStyle = rgbaStr(midRgb, 0.9); ctx.lineWidth = 2.4;
        for (let a = 0; a < 6; a++) {
          const ang = -Math.PI + a * 0.62;
          ctx.beginPath(); ctx.moveTo(45, 45); ctx.lineTo(45 + Math.cos(ang) * 14, 45 + Math.sin(ang) * 7.5); ctx.stroke();
        }
        addEmberDust(ctx, midRgb, 8, seed);
        break;

      case 'w_warcry':
        // Dark helm silhouette shouting jagged shockwaves
        ctx.fillStyle = '#0d0b0d';
        ctx.beginPath(); ctx.ellipse(17, 32, 9, 13, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgbaStr(midRgb, 0.65); ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = rgbaStr(hiRgb, 0.95);
        ctx.beginPath(); ctx.arc(20, 32, 3.2, 0, Math.PI * 2); ctx.fill();
        for (let i = 0; i < 3; i++) {
          const r = 10 + i * 7.5;
          strokePainterly(ctx, () => {
            ctx.beginPath(); ctx.arc(21, 32, r, -0.82, 0.82);
          }, midRgb, hiRgb, 3.0 - i * 0.5, 1.2);
        }
        addEmberDust(ctx, midRgb, 7, seed);
        break;

      case 'w_seismic':
        // Fractured dark basalt slabs split by molten fissures
        ctx.fillStyle = '#181416';
        ctx.fillRect(6, 6, 52, 52);
        strokePainterly(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(10, 52); ctx.lineTo(25, 36); ctx.lineTo(22, 24); ctx.lineTo(38, 12);
          ctx.moveTo(25, 36); ctx.lineTo(48, 42); ctx.moveTo(26, 22); ctx.lineTo(50, 18);
          ctx.moveTo(25, 36); ctx.lineTo(38, 52);
        }, midRgb, hiRgb, 4.0, 1.7);
        addEmberDust(ctx, midRgb, 10, seed);
        break;

      case 'w_avatar':
        // Looming horned iron warlord visage wreathed in dark ember flame
        strokePainterly(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(32, 8); ctx.quadraticCurveTo(50, 22, 46, 52);
          ctx.lineTo(32, 44); ctx.lineTo(18, 52); ctx.quadraticCurveTo(14, 22, 32, 8);
          ctx.closePath();
        }, midRgb, hiRgb, 3.4, 1.4);
        ctx.fillStyle = '#140c0b';
        ctx.beginPath();
        ctx.moveTo(22, 20); ctx.lineTo(12, 12); ctx.lineTo(19, 28);
        ctx.lineTo(20, 44); ctx.lineTo(32, 50); ctx.lineTo(44, 44);
        ctx.lineTo(45, 28); ctx.lineTo(52, 12); ctx.lineTo(42, 20);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = rgbaStr(hiRgb, 0.96);
        ctx.fillRect(23, 29, 6, 2.6); ctx.fillRect(35, 29, 6, 2.6);
        addEmberDust(ctx, midRgb, 10, seed);
        break;

      case 'a_shot':
        // Taut steel-tipped war arrow cutting diagonally through dark mist
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(11, 51); ctx.lineTo(48, 14);
        }, midRgb, hiRgb, 3.8, 1.5);
        ctx.fillStyle = rgbaStr(hiRgb, 0.96); ctx.strokeStyle = '#090d0b'; ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.moveTo(54, 8); ctx.lineTo(38, 16); ctx.lineTo(42, 21); ctx.lineTo(47, 25); ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Dark fletching feathers
        ctx.strokeStyle = rgbaStr(midRgb, 0.8); ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(14, 48); ctx.lineTo(12, 41); ctx.moveTo(16, 46); ctx.lineTo(22, 48); ctx.stroke();
        addEmberDust(ctx, midRgb, 6, seed);
        break;

      case 'a_volley':
        // Fan of 5 lethal arrows slicing diagonally across smoky air
        for (let i = -2; i <= 2; i++) {
          const ex = 44 + i * 5.2, ey = 14 + Math.abs(i) * 4.5;
          strokePainterly(ctx, () => {
            ctx.beginPath(); ctx.moveTo(14, 51); ctx.lineTo(ex, ey);
          }, midRgb, i === 0 ? hiRgb : midRgb, i === 0 ? 2.6 : 1.9, i === 0 ? 1.2 : 0.9);
          ctx.fillStyle = rgbaStr(hiRgb, 0.92);
          ctx.beginPath(); ctx.arc(ex, ey, 1.4, 0, Math.PI * 2); ctx.fill();
        }
        addEmberDust(ctx, midRgb, 7, seed);
        break;

      case 'a_vault':
        // Dark-cloaked evasive backflip silhouette with shadowy mist trail
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(10, 44); ctx.bezierCurveTo(22, 12, 40, 12, 52, 36);
        }, midRgb, hiRgb, 3.6, 1.4);
        ctx.fillStyle = '#0e0c14';
        ctx.beginPath(); ctx.arc(46, 26, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(46, 30); ctx.lineTo(54, 42); ctx.lineTo(38, 46); ctx.closePath(); ctx.fill();
        addEmberDust(ctx, midRgb, 7, seed);
        break;

      case 'a_rail':
        // Searing cold-steel piercing rail beam splitting dark clouds
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(6, 54); ctx.lineTo(58, 10);
        }, midRgb, hiRgb, 6.2, 2.2);
        // Jagged secondary shock arcs
        ctx.strokeStyle = rgbaStr(hiRgb, 0.65); ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(18, 40); ctx.lineTo(25, 36); ctx.lineTo(30, 26); ctx.moveTo(34, 34); ctx.lineTo(42, 26); ctx.stroke();
        addEmberDust(ctx, hiRgb, 9, seed);
        break;

      case 'a_trap':
        // Rusted jagged iron snare trap in murky poison haze
        ctx.fillStyle = rgbaStr(midRgb, 0.22);
        ctx.beginPath(); ctx.ellipse(32, 39, 22, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#141a14'; ctx.lineWidth = 5.0;
        ctx.beginPath(); ctx.ellipse(32, 38, 18, 10, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#7c8276'; ctx.lineWidth = 2.0;
        ctx.stroke();
        // Jagged teeth
        ctx.fillStyle = '#aeb4a4';
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          const bx = 32 + Math.cos(a) * 16, by = 38 + Math.sin(a) * 9;
          ctx.beginPath(); ctx.moveTo(bx - 2, by); ctx.lineTo(bx + 2, by); ctx.lineTo(bx, by - 7); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = rgbaStr(hiRgb, 0.85);
        ctx.beginPath(); ctx.arc(32, 38, 3.6, 0, Math.PI * 2); ctx.fill();
        addEmberDust(ctx, midRgb, 8, seed);
        break;

      case 'a_rain':
        // Steep tempest volley of cold-glint steel arrows through rain/ash
        for (let i = 0; i < 7; i++) {
          const x = 10 + i * 7.2, y = 8 + (i % 3) * 10;
          ctx.strokeStyle = rgbaStr(midRgb, 0.45); ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.moveTo(x + 9, y); ctx.lineTo(x, y + 24); ctx.stroke();
          ctx.strokeStyle = rgbaStr(hiRgb, 0.92); ctx.lineWidth = 1.0;
          ctx.beginPath(); ctx.moveTo(x + 5, y + 10); ctx.lineTo(x, y + 24); ctx.stroke();
        }
        addEmberDust(ctx, midRgb, 6, seed);
        break;

      case 'm_bolt':
        // Crackling storm-blue arcane fire orb trailing dark ash
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(10, 52); ctx.quadraticCurveTo(22, 32, 38, 25);
        }, midRgb, hiRgb, 4.4, 1.5);
        const bg = ctx.createRadialGradient(38, 25, 1, 38, 25, 13);
        bg.addColorStop(0, rgbaStr(hiRgb, 0.98));
        bg.addColorStop(0.45, rgbaStr(midRgb, 0.82));
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(38, 25, 13, 0, Math.PI * 2); ctx.fill();
        addEmberDust(ctx, midRgb, 9, seed);
        break;

      case 'm_lightning':
        // Ferocious branching lightning bolt searing down through dark clouds
        strokePainterly(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(40, 5); ctx.lineTo(23, 27); ctx.lineTo(35, 30); ctx.lineTo(20, 57);
          ctx.moveTo(28, 29); ctx.lineTo(15, 39);
          ctx.moveTo(32, 38); ctx.lineTo(44, 46);
        }, midRgb, hiRgb, 4.8, 2.0);
        addEmberDust(ctx, hiRgb, 8, seed);
        break;

      case 'm_blink':
        // Fractured twilight-amethyst dimensional rift sigil
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.ellipse(32, 32, 16, 16, 0, 0, Math.PI * 2);
        }, midRgb, hiRgb, 2.6, 1.0);
        ctx.fillStyle = rgbaStr(hiRgb, 0.94);
        ctx.beginPath();
        ctx.moveTo(32, 11); ctx.lineTo(35.8, 28.2); ctx.lineTo(53, 32); ctx.lineTo(35.8, 35.8);
        ctx.lineTo(32, 53); ctx.lineTo(28.2, 35.8); ctx.lineTo(11, 32); ctx.lineTo(28.2, 28.2);
        ctx.closePath(); ctx.fill();
        addEmberDust(ctx, midRgb, 9, seed);
        break;

      case 'm_frostnova':
        // Jagged glacial crystal spikes erupting from a frozen slate core
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          const x2 = 32 + Math.cos(a) * 23, y2 = 32 + Math.sin(a) * 23;
          strokePainterly(ctx, () => {
            ctx.beginPath(); ctx.moveTo(32, 32); ctx.lineTo(x2, y2);
            const lx = 32 + Math.cos(a) * 14, ly = 32 + Math.sin(a) * 14;
            ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(a + 0.7) * 6.5, ly + Math.sin(a + 0.7) * 6.5);
            ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(a - 0.7) * 6.5, ly + Math.sin(a - 0.7) * 6.5);
          }, midRgb, hiRgb, 2.6, 1.1);
        }
        ctx.strokeStyle = rgbaStr(hiRgb, 0.85); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(32, 32, 8.5, 0, Math.PI * 2); ctx.stroke();
        addEmberDust(ctx, hiRgb, 7, seed);
        break;

      case 'm_meteor':
        // Blazing charred volcanic boulder plunging through heavy soot smoke
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(52, 10); ctx.lineTo(25, 38);
        }, midRgb, hiRgb, 7.6, 2.6);
        // Dark volcanic rock crust core rimmed by incandescent fire
        const mg = ctx.createRadialGradient(23, 41, 2, 24, 40, 14);
        mg.addColorStop(0, rgbaStr(hiRgb, 0.96));
        mg.addColorStop(0.45, rgbaStr(midRgb, 0.94));
        mg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(24, 40, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#241410';
        ctx.beginPath(); ctx.arc(23.5, 40.5, 6.2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgbaStr(hiRgb, 0.9); ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(19, 39); ctx.lineTo(26, 43); ctx.moveTo(23, 36); ctx.lineTo(25, 44); ctx.stroke();
        addEmberDust(ctx, midRgb, 11, seed);
        break;

      case 'm_tempest':
        // Swirling dark cyclone ring framing jagged pale lightning strikes
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.arc(32, 32, 20, 0.25, 5.55);
        }, midRgb, hiRgb, 3.0, 1.2);
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.moveTo(35, 9); ctx.lineTo(25, 29); ctx.lineTo(36, 32); ctx.lineTo(26, 53);
        }, [140, 172, 224], hiRgb, 3.4, 1.4);
        addEmberDust(ctx, hiRgb, 8, seed);
        break;

      case 'dodge': {
        // Gritty dark-cloaked shadow-roll / tattered ash-mist dash (NO bright cyan arrow!)
        // Swirling dark ash-mist wake ribbons
        ctx.strokeStyle = 'rgba(116,118,124,0.34)'; ctx.lineWidth = 5.2;
        ctx.beginPath(); ctx.moveTo(7, 46); ctx.quadraticCurveTo(22, 42, 36, 26); ctx.stroke();
        ctx.strokeStyle = 'rgba(168,170,174,0.28)'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(9, 36); ctx.quadraticCurveTo(20, 30, 30, 18); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(12, 50); ctx.quadraticCurveTo(28, 48, 46, 39); ctx.stroke();

        // Faded ghost afterimage cloak
        ctx.fillStyle = 'rgba(72,72,80,0.38)';
        ctx.beginPath();
        ctx.moveTo(22, 21); ctx.quadraticCurveTo(10, 34, 11, 47);
        ctx.lineTo(22, 43); ctx.lineTo(28, 30); ctx.closePath(); ctx.fill();

        // Main leaping dark-cloaked silhouette
        ctx.fillStyle = '#0c0b0e';
        ctx.strokeStyle = 'rgba(196,192,184,0.58)'; ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(39, 15);
        ctx.quadraticCurveTo(49, 16, 48, 25);
        ctx.lineTo(54, 42);
        ctx.lineTo(43, 45);
        ctx.lineTo(39, 35);
        ctx.lineTo(24, 46);
        ctx.lineTo(19, 41);
        ctx.lineTo(31, 25);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Hood highlight edge
        ctx.strokeStyle = 'rgba(226,222,212,0.72)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(41.5, 20.5, 4.6, -1.2, 0.4); ctx.stroke();
        // Tattered trailing cloak tips
        ctx.fillStyle = '#18161a';
        ctx.beginPath(); ctx.moveTo(30, 30); ctx.lineTo(14, 34); ctx.lineTo(22, 38); ctx.closePath(); ctx.fill();
        // Subtle ember & ash dust
        addEmberDust(ctx, [178, 126, 78], 6, seed);
        break;
      }

      case 'portal':
        // Dark carved stone rift tear into cold swirling twilight-sapphire mist
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.ellipse(32, 32, 14.5, 21, 0, 0, Math.PI * 2);
        }, midRgb, hiRgb, 3.8, 1.4);
        strokePainterly(ctx, () => {
          ctx.beginPath(); ctx.ellipse(32, 32, 8.5, 13.5, 0.35, 0, Math.PI * 2);
        }, bgRgb, midRgb, 2.4, 1.0);
        addEmberDust(ctx, hiRgb, 8, seed);
        break;

      default:
        ctx.fillStyle = rgbaStr(hiRgb, 0.85);
        ctx.beginPath(); ctx.arc(32, 32, 12, 0, Math.PI * 2); ctx.fill();
        break;
    }
    ctx.restore();

    paintGrittyIconFinish(ctx, midRgb, 'skill', seed);
    return c.toDataURL('image/png');
  }

  SOA.Icons = {
    getItemIcon(item) {
      if (!item) return '';
      const subtype = typeof item === 'string' ? item : (item.subtype || item.icon || item.type || 'sword');
      const rarity = (typeof item === 'object' && item.rarity) ? item.rarity : 'common';
      const tintRgb = (typeof item === 'object' && item.colorTint) ? hexToRgbStr(item.colorTint) : null;
      const enchant = (typeof item === 'object' && item.enchantElement) ? String(item.enchantElement).toLowerCase() : '';
      const elRgb = enchant ? ELEMENT_COLORS[enchant] : null;
      const key = `item|${subtype}|${rarity}|${tintRgb ? tintRgb.join(',') : ''}|${enchant}`;
      if (iconCache[key]) return iconCache[key];

      const seed = hashStr(key);
      const rar = (SOA.RARITY && SOA.RARITY[rarity]) || SOA.RARITY.common;
      const rarRgb = hexToRgbStr(rar.color) || [136, 132, 126];

      const c = makeIconCanvas();
      const ctx = c.getContext('2d');
      paintGrittyIconBase(ctx, rarity, elRgb, seed);
      drawItemArtwork(ctx, subtype, tintRgb, elRgb, seed);
      if (elRgb) drawEnchantSparks(ctx, elRgb, seed);
      paintGrittyIconFinish(ctx, rarRgb, rarity, seed);

      const url = c.toDataURL('image/png');
      iconCache[key] = url;
      return url;
    },

    getSkillIcon(skillId) {
      const key = `skill|${skillId}`;
      if (iconCache[key]) return iconCache[key];
      const url = drawSkillIcon(skillId);
      iconCache[key] = url;
      return url;
    }
  };
})(window);
