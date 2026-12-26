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
    for (let y = 0; y < size; y++) {
      const py = y * scale;
      const iy = Math.floor(py);
      const outRow = y * size;
      const cyM = (iy - 1 + cells) % cells;
      const cy0 = iy % cells;
      const cyP = (iy + 1) % cells;
      const cRows = [cyM * cells, cy0 * cells, cyP * cells];

      for (let x = 0; x < size; x++) {
        const px = x * scale;
        const ix = Math.floor(px);
        const cxM = (ix - 1 + cells) % cells;
        const cx0 = ix % cells;
        const cxP = (ix + 1) % cells;
        const cCols = [cxM, cx0, cxP];

        let d1 = 99;
        let d2 = 99;
        let id = 0;
        for (let oy = 0; oy < 3; oy++) {
          const rBase = cRows[oy];
          const gy = iy + oy - 1;
          for (let ox = 0; ox < 3; ox++) {
            const k = rBase + cCols[ox];
            const dx = (ix + ox - 1 + rxArr[k]) - px;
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
  // Texture Recipes (16 Core + 32 Bespoke D2R Materials = 48 PBR+ORM+Normal)
  // --------------------------------------------------------------------------
  const RECIPES = {
    // 1. HERO TERRAIN: Overhauled organic dark forest-meadow grass (Pass 2: deeper tonal depth, moss pockets, clover & straw tufts!)
    grass_town: {
      size: ENV_SIZE,
      normalStrength: 1.65,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const macro = buildFBMField(s, 4, 4, 4, 11);
        const shadeM = buildFBMField(s, 3, 3, 3, 19);
        const clump = buildFBMField(s, 10, 10, 4, 29);
        const dryN  = buildFBMField(s, 6, 6, 3, 47);
        const mossN = buildFBMField(s, 9, 9, 3, 73);
        const loam  = buildFBMField(s, 28, 28, 3, 109);
        const micro = buildNoise1Field(s, 160, 131);

        // Layer 1: Rich damp dark loam soil, deep emerald moss pockets & dappled olive under-canopy
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const m = macro[idx];
            const sm = shadeM[idx];
            const c = clump[idx];
            const dr = dryN[idx];
            const mo = mossN[idx];
            const lm = loam[idx];
            const mc = micro[idx];

            const soilPatch = smooth(clamp((m - 0.58) / 0.20, 0, 1));
            const mossPocket = smooth(clamp((0.46 - mo) / 0.20, 0, 1)) * (1 - soilPatch * 0.72);
            const dryPatch = smooth(clamp((dr - 0.53) / 0.22, 0, 1)) * (1 - soilPatch * 0.82);
            const dapple = 0.72 + sm * 0.48; // organic broad meadow tonal depth

            // Base muted dark forest turf (deep olive/emerald with loam warmth)
            let r = (0.088 + c * 0.056 + (lm - 0.5) * 0.032 + (mc - 0.5) * 0.018) * dapple;
            let g = (0.142 + c * 0.088 + (lm - 0.5) * 0.036 + (mc - 0.5) * 0.022) * dapple;
            let b = (0.060 + c * 0.032 + (lm - 0.5) * 0.016 + (mc - 0.5) * 0.010) * dapple;

            // Dark damp velvety moss pockets
            r = lerp(r, 0.044 + mo * 0.024, mossPocket * 0.82);
            g = lerp(g, 0.098 + mo * 0.044, mossPocket * 0.82);
            b = lerp(b, 0.038 + mo * 0.018, mossPocket * 0.82);

            // Warm muted dry-straw earth underlayer
            r = lerp(r, (0.195 + lm * 0.048) * (0.85 + sm * 0.25), dryPatch * 0.52);
            g = lerp(g, (0.172 + lm * 0.038) * (0.85 + sm * 0.25), dryPatch * 0.44);
            b = lerp(b, (0.086 + lm * 0.020) * (0.85 + sm * 0.25), dryPatch * 0.36);

            // Damp dark forest humus soil peeking through thin meadow patches
            r = lerp(r, 0.122 + lm * 0.048 + (mc - 0.5) * 0.024, soilPatch * 0.86);
            g = lerp(g, 0.096 + lm * 0.036 + (mc - 0.5) * 0.020, soilPatch * 0.86);
            b = lerp(b, 0.068 + lm * 0.024 + (mc - 0.5) * 0.014, soilPatch * 0.86);

            const h = clamp(0.22 + c * 0.22 + lm * 0.10 - soilPatch * 0.14 + mossPocket * 0.08, 0.05, 0.68);
            const ao = clamp(0.28 + h * 0.60 - mossPocket * 0.12 + soilPatch * 0.06, 0.18, 0.86);
            const rough = clamp(0.84 + soilPatch * 0.08 - mossPocket * 0.05 + (mc - 0.5) * 0.06, 0.78, 0.94);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, mossPocket * 0.06);
          }
        }

        // Layer 2: 36,000 isotropic curved micro grass-blades in random angles [0, 2π)
        const rng = makeRng(42071);
        for (let i = 0; i < 36000; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const m = macro[idx];
          if (m > 0.63 && rng() < (m - 0.56) * 3.1) continue;

          const c = clump[idx];
          const dr = dryN[idx];
          const dapple = 0.74 + shadeM[idx] * 0.44;
          const ang = rng() * Math.PI * 2;
          const len = 7.0 + rng() * 11.5 + (c > 0.52 ? 3.2 : 0);
          const hw = 0.78 + rng() * 0.64;
          const curve = (rng() - 0.5) * (len * 0.42);
          const dryBlade = rng() < (0.11 + Math.max(0, dr - 0.48) * 0.85);

          let r0, g0, b0, r1, g1, b1;
          if (dryBlade) {
            const k = (0.78 + rng() * 0.36) * dapple;
            r0 = 0.15 * k; g0 = 0.13 * k; b0 = 0.062 * k;
            r1 = 0.33 * k; g1 = 0.27 * k; b1 = 0.125 * k;
          } else {
            const shade = (0.70 + c * 0.42 + rng() * 0.24) * dapple;
            const emeraldShift = rng() < 0.34 ? 0.024 : 0.0;
            r0 = (0.060 - emeraldShift * 0.4) * shade;
            g0 = (0.112 + emeraldShift * 0.5) * shade;
            b0 = (0.044 + emeraldShift * 0.3) * shade;
            r1 = (0.168 + rng() * 0.048 - emeraldShift * 0.5) * shade;
            g1 = (0.258 + rng() * 0.058 + emeraldShift * 0.5) * shade;
            b1 = (0.098 + rng() * 0.026) * shade;
          }
          const hBase = clamp(0.28 + rng() * 0.14, 0, 1);
          const hTip = clamp(hBase + 0.28 + rng() * 0.20, 0, 1);
          const rgh = 0.80 + rng() * 0.13;
          stampBlade(buf, mask, cx, cy, ang, len, hw, curve, r0, g0, b0, r1, g1, b1, hBase, hTip, rgh + 0.04, rgh - 0.03, 0.44, 0.94, 0.0, 0.13);
        }

        // Layer 3: Warm dry-straw tufts clustered in sunny dry pockets
        for (let i = 0; i < 95; i++) {
          const tx = rng() * s;
          const ty = rng() * s;
          const tidx = ((ty | 0) & mask) * s + ((tx | 0) & mask);
          if (dryN[tidx] < 0.54 || macro[tidx] > 0.64) continue;
          const blades = 7 + ((rng() * 7) | 0);
          for (let j = 0; j < blades; j++) {
            const ang = rng() * Math.PI * 2;
            const len = 10 + rng() * 12;
            const k = 0.82 + rng() * 0.32;
            stampBlade(buf, mask, tx + (rng() - 0.5) * 6, ty + (rng() - 0.5) * 6, ang, len, 0.85, (rng() - 0.5) * 4,
              0.16 * k, 0.13 * k, 0.06 * k, 0.36 * k, 0.29 * k, 0.13 * k, 0.34, 0.82, 0.90, 0.82, 0.48, 0.94, 0.0, 0.12);
          }
        }

        // Layer 4: Richer organic clover clusters & sparse meadow specks (clustered near damp moss!)
        for (let i = 0; i < 1050; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          if (macro[idx] > 0.60) continue;
          if (mossN[idx] > 0.58 && rng() < 0.55) continue;
          const isSpeck = rng() < 0.11;
          const count = isSpeck ? 1 : 3;
          const baseAng = rng() * Math.PI * 2;
          for (let j = 0; j < count; j++) {
            const a = baseAng + j * 2.09 + (rng() - 0.5) * 0.4;
            const px = (Math.round(cx + Math.cos(a) * 2.4)) & mask;
            const py = (Math.round(cy + Math.sin(a) * 2.4)) & mask;
            const rad = isSpeck ? 1 : 2;
            const cr = isSpeck ? 0.46 + rng() * 0.10 : 0.10 + rng() * 0.05;
            const cg = isSpeck ? 0.47 + rng() * 0.09 : 0.22 + rng() * 0.07;
            const cb = isSpeck ? 0.34 + rng() * 0.08 : 0.09 + rng() * 0.04;
            for (let oy = -rad; oy <= rad; oy++) {
              for (let ox = -rad; ox <= rad; ox++) {
                if (ox * ox + oy * oy > rad * rad + 0.3) continue;
                blendPixel(buf, (px + ox) & mask, (py + oy) & mask, cr, cg, cb, 0.72, 0.84, 0.86, 0.0, 0.80);
              }
            }
          }
        }

        // Layer 5: Tiny damp sunken earth pebbles in thin patches
        for (let i = 0; i < 120; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          if (macro[idx] < 0.55) continue;
          const tone = 0.20 + rng() * 0.11;
          stampPebble(buf, mask, cx, cy, 2.2 + rng() * 3.0, 1.8 + rng() * 2.6, rng() * Math.PI, tone * 1.02, tone * 0.96, tone * 0.88, 0.30, 0.76, 0.08, rng());
        }
      }
    },

    // 2. HERO TERRAIN: Damp dark forest mud/earth path with sunken fieldstones & puddles
    dirt_cobble: {
      size: ENV_SIZE,
      normalStrength: 1.65,
      roughness: 0.84,
      metallic: 0.01,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const macro = buildFBMField(s, 5, 5, 4, 77);
        const mud   = buildFBMField(s, 14, 14, 4, 93);
        const grit  = buildFBMField(s, 42, 42, 3, 55);
        const puddleN = buildFBMField(s, 4, 4, 3, 191);
        const mossN = buildFBMField(s, 8, 8, 3, 211);
        const gravel = buildNoise1Field(s, 168, 127);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const sinV = Math.sin(v * Math.PI * 2) * 0.045;
          const cosV = Math.cos(v * Math.PI * 2) * 0.045;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const ma = macro[idx];
            const mu = mud[idx];
            const gr = grit[idx];
            const gv = gravel[idx];

            // Subtle worn organic wagon/foot ruts + rain depressions
            const rutA = Math.exp(-Math.pow((u - 0.30 + sinV) / 0.11, 2));
            const rutB = Math.exp(-Math.pow((u - 0.70 + cosV) / 0.11, 2));
            const rut = clamp((rutA + rutB) * (0.42 + ma * 0.55), 0, 1);
            const puddle = smooth(clamp((0.39 - puddleN[idx]) / 0.14, 0, 1)) * (0.5 + rut * 0.5);
            const damp = clamp(puddle * 0.92 + rut * 0.35 + smooth(clamp((0.46 - mu) / 0.24, 0, 1)) * 0.28, 0, 1);
            const moss = smooth(clamp((mossN[idx] - 0.62) / 0.20, 0, 1)) * (1.0 - damp * 0.68);
            const dryRidge = smooth(clamp((ma - 0.52) / 0.26, 0, 1)) * (1.0 - damp * 0.9);

            // Warm-dark umber forest earth blending seamlessly into grass_town
            let r = 0.165 + ma * 0.068 + mu * 0.036 + (gr - 0.5) * 0.038;
            let g = 0.132 + ma * 0.052 + mu * 0.028 + (gr - 0.5) * 0.030;
            let b = 0.098 + ma * 0.038 + mu * 0.020 + (gr - 0.5) * 0.024;

            // Slightly drier sandy-earth crown highlights
            r = lerp(r, r + 0.068, dryRidge * 0.58);
            g = lerp(g, g + 0.052, dryRidge * 0.58);
            b = lerp(b, b + 0.032, dryRidge * 0.58);

            // Crushed gravel grit
            if (gv > 0.935) {
              const gt = 0.055 + (gv - 0.935) * 1.4;
              r += gt; g += gt * 0.93; b += gt * 0.80;
            }

            // Creeping moss edges
            r = lerp(r, 0.088, moss * 0.58);
            g = lerp(g, 0.145, moss * 0.58);
            b = lerp(b, 0.064, moss * 0.58);

            // Damp dark puddle earth
            r *= 1.0 - damp * 0.32;
            g *= 1.0 - damp * 0.29;
            b *= 1.0 - damp * 0.24;

            const h = clamp(0.38 + mu * 0.12 + (gr - 0.5) * 0.07 - rut * 0.07 - puddle * 0.08 + (gv > 0.935 ? 0.06 : 0), 0.14, 0.72);
            const ao = clamp(0.62 + mu * 0.26 - rut * 0.12 - moss * 0.14, 0.38, 0.96);
            const rough = clamp(lerp(0.92, 0.35, clamp(puddle * 1.1 + damp * 0.28, 0, 1)) - (gv > 0.935 ? 0.12 : 0), 0.32, 0.95);
            const wet = clamp(puddle * 0.78 + rut * 0.18, 0, 0.85);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }

        // Fine organic soil crumb & gravel micro-grain across mud
        const crumb = buildNoise1Field(s, 96, 139);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const cb = (crumb[idx] - 0.5) * 0.052;
            const i = idx * 4;
            buf.albedo[i]     = clamp(buf.albedo[i] + cb * 255, 0, 255);
            buf.albedo[i + 1] = clamp(buf.albedo[i + 1] + cb * 225, 0, 255);
            buf.albedo[i + 2] = clamp(buf.albedo[i + 2] + cb * 190, 0, 255);
            buf.height[idx]   = clamp(buf.height[idx] + cb * 0.85, 0.08, 0.92);
          }
        }

        // Smaller weathered earth-toned gravel pebbles & sunken fieldstones
        const rng = makeRng(88421);
        for (let i = 0; i < 580; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const isBig = rng() < 0.12;
          const isGravel = !isBig && rng() < 0.55;
          const rx = isBig ? 5.8 + rng() * 6.0 : (isGravel ? 1.5 + rng() * 2.0 : 2.6 + rng() * 3.6);
          const ry = isBig ? 4.2 + rng() * 4.8 : (isGravel ? 1.3 + rng() * 1.7 : 2.0 + rng() * 2.8);
          const warm = rng();
          const tone = (isGravel ? 0.23 : 0.20) + rng() * 0.12;
          stampPebble(
            buf, mask, cx, cy, rx, ry, rng() * Math.PI,
            tone * (1.06 + warm * 0.08), tone * (0.95 + warm * 0.03), tone * (0.80 - warm * 0.04),
            isBig ? 0.40 : 0.36, 0.70 + rng() * 0.16, 0.14 + rng() * 0.12, rng()
          );
        }

        // Fallen dead autumn leaf flecks pressed into damp forest mud
        for (let i = 0; i < 310; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const ang = rng() * Math.PI * 2;
          const russet = rng();
          const lr = 0.22 + russet * 0.11;
          const lg = 0.13 + russet * 0.07;
          const lb = 0.068 + russet * 0.032;
          stampLeaf(buf, mask, cx, cy, ang, 5.5 + rng() * 5.5, 2.4 + rng() * 2.0, lr, lg, lb, 0.42, 0.80 + rng() * 0.12, 0.16);
        }

        // Stray dried twigs, dead grass flecks, & micro moss blades embedded in mud
        for (let i = 0; i < 3600; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const isGrass = mossN[((cy | 0) & mask) * s + ((cx | 0) & mask)] > 0.60 && rng() < 0.7;
          if (isGrass) {
            stampBlade(buf, mask, cx, cy, rng() * 6.28, 5 + rng() * 6, 0.65, (rng() - 0.5) * 2.5,
              0.08, 0.13, 0.05, 0.16, 0.23, 0.09, 0.42, 0.62, 0.88, 0.84, 0.55, 0.88, 0.0, 0.1);
          } else {
            const isTwig = rng() < 0.25;
            const k = 0.75 + rng() * 0.4;
            stampBlade(buf, mask, cx, cy, rng() * 6.28, isTwig ? 8 + rng() * 11 : 4 + rng() * 7.5, isTwig ? 0.72 : 0.55, (rng() - 0.5) * (isTwig ? 3.0 : 2.0),
              (isTwig ? 0.12 : 0.16) * k, (isTwig ? 0.09 : 0.12) * k, (isTwig ? 0.06 : 0.075) * k,
              (isTwig ? 0.19 : 0.27) * k, (isTwig ? 0.14 : 0.21) * k, (isTwig ? 0.09 : 0.12) * k,
              0.40, isTwig ? 0.52 : 0.48, 0.90, 0.86, 0.56, 0.82, 0.0, 0.10);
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

    // 4. Cathedral slate flagstones (Pass 2: flatter worn slate, sharp chipped edges, mortar dust, rich slab variance!)
    flagstone_cathedral: {
      size: ENV_SIZE,
      normalStrength: 1.75,
      roughness: 0.50,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(5, 4, 211);
        const warpU = buildFBMField(s, 8, 8, 3, 223);
        const warpV = buildFBMField(s, 8, 8, 3, 227);
        const chip = buildFBMField(s, 18, 18, 4, 409);
        const grain = buildFBMField(s, 30, 30, 4, 233);
        const dust = buildFBMField(s, 10, 10, 3, 241);
        const pit = buildNoise1Field(s, 128, 251);
        const crackN = buildFBMField(s, 16, 16, 3, 263);
        const poolN = buildFBMField(s, 3, 3, 3, 277);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.022 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.022 + 1) % 1;
            const sl = evalSlabFast(tbl, wu, wv, 0.010, chip[idx]);
            const gr = grain[idx];
            const pt = pit[idx];
            // Chipped stone corners instead of puffy pillow rounding
            const cornerDist = Math.hypot(Math.min(sl.fx, 1 - sl.fx), Math.min(sl.fy, 1 - sl.fy));
            const cornerChip = smooth(clamp((0.12 - cornerDist) / 0.08, 0, 1)) * smooth(clamp((chip[idx] - 0.42) / 0.28, 0, 1));
            const inside = clamp(sl.inside * (1.0 - cornerChip * 0.82), 0, 1);
            const crispBev = Math.pow(sl.bevel, 0.34); // Flat slab top + crisp chiseled rim!

            const crackA = Math.abs(crackN[idx] - 0.5);
            const crackMask = smooth(clamp((0.0085 - crackA) / 0.0085, 0, 1)) * smooth(clamp((hash2(sl.col, sl.row, 281) - 0.40) / 0.14, 0, 1)) * inside;
            const puddle = smooth(clamp((0.39 - poolN[idx]) / 0.13, 0, 1));
            const mortarDust = (1.0 - inside) * (0.45 + dust[idx] * 0.55);

            // Dusty weathered dark-slate mortar (not pitch-black uniform grooves)
            let r = 0.068 + gr * 0.030 + mortarDust * 0.038;
            let g = 0.069 + gr * 0.028 + mortarDust * 0.034;
            let b = 0.076 + gr * 0.030 + mortarDust * 0.030;

            // Rich slab-to-slab hue & value variance (cool blue-slate, neutral ash, faint warm shale)
            const hueVar = hash2(sl.col, sl.row, 293) - 0.5;
            const base = 0.125 + sl.id * 0.115 + (gr - 0.5) * 0.068 - (pt > 0.88 ? 0.028 : 0);
            let sr = base * (0.88 + hueVar * 0.22);
            let sg = base * (0.93 + hueVar * 0.08);
            let sb = base * (1.06 - hueVar * 0.20);
            const bm = 0.82 + crispBev * 0.18;
            r = lerp(r, sr * bm, inside);
            g = lerp(g, sg * bm, inside);
            b = lerp(b, sb * bm, inside);

            // Subtle dusty scuffs & rainwater darkening
            const scuff = smooth(clamp((dust[idx] - 0.62) / 0.24, 0, 1)) * inside * 0.20;
            r = lerp(r, 0.20, scuff); g = lerp(g, 0.19, scuff); b = lerp(b, 0.18, scuff);
            r *= (1 - crackMask * 0.60) * (1 - puddle * 0.28);
            g *= (1 - crackMask * 0.60) * (1 - puddle * 0.24);
            b *= (1 - crackMask * 0.52) * (1 - puddle * 0.18);

            const h = clamp(lerp(0.12, 0.66 + crispBev * 0.12 + (gr - 0.5) * 0.14 - (pt > 0.88 ? 0.07 : 0) - crackMask * 0.26, inside), 0.04, 1.0);
            const ao = clamp(lerp(0.32, 0.82 + crispBev * 0.14 - crackMask * 0.44, inside), 0.18, 1.0);
            const rough = clamp(lerp(0.62 + gr * 0.18 + scuff * 0.4, 0.13 + gr * 0.06, puddle), 0.11, 0.90);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, puddle * 0.88);
          }
        }
      }
    },

    // 5. Ornate gothic dark-oxblood cathedral runner carpet (Pass 2: frayed antique gold, ash burns, woven damask!)
    crimson_carpet: {
      size: SIZE,
      normalStrength: 1.5,
      roughness: 0.92,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const dirtN = buildFBMField(s, 8, 8, 4, 307);
        const frayN = buildFBMField(s, 22, 22, 3, 317);
        const burnN = buildFBMField(s, 5, 5, 3, 331);
        const yarnN = buildNoise1Field(s, 144, 347);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const weft = Math.sin(v * Math.PI * 168) * 0.5 + 0.5;
          const tv = ((v * 4) % 1) - 0.5;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const warp = Math.sin(u * Math.PI * 168) * 0.5 + 0.5;
            const over = (((x >> 1) + (y >> 1)) & 1) ? 0.65 : 0.35;
            const weave = warp * over + weft * (1 - over);
            const dirt = dirtN[idx];
            const fray = frayN[idx];
            const yn = yarnN[idx];

            // Worn darkened foot-traffic center path & grimy outer edges blending into flagstones
            const traffic = Math.exp(-Math.pow((u - 0.5) / 0.24, 2)) * (0.34 + dirt * 0.42);
            const edgeGrime = smooth(clamp((0.12 - Math.min(u, 1 - u)) / 0.12, 0, 1)) * (0.55 + fray * 0.45);
            const burn = smooth(clamp((burnN[idx] - 0.64) / 0.16, 0, 1));

            // Ornate Gothic damask diamond/scroll motif woven into oxblood cloth
            const tu = ((u * 4) % 1) - 0.5;
            const rad = Math.hypot(tu, tv);
            const ang = Math.atan2(tv, tu);
            const scroll = Math.abs(rad - (0.28 + 0.06 * Math.cos(ang * 4)));
            const diamond = Math.abs((Math.abs(tu) + Math.abs(tv)) - 0.38);
            const brocade = clamp(
              smooth(clamp((0.036 - scroll) / 0.018, 0, 1)) * 0.85 +
              smooth(clamp((0.034 - diamond) / 0.018, 0, 1)) * 0.65, 0, 1
            ) * (0.65 + weave * 0.35);

            // Frayed tarnished antique-gold border (NO cartoon mustard yellow!)
            const borderDist = Math.min(u, 1 - u);
            const trimRaw = smooth(clamp((0.017 - Math.abs(borderDist - 0.095)) / 0.010, 0, 1))
                          + smooth(clamp((0.011 - Math.abs(borderDist - 0.145)) / 0.007, 0, 1)) * 0.72;
            const edgeTrim = clamp(trimRaw * (0.52 + fray * 0.68) * (1.0 - burn * 0.55), 0, 1);

            // Deep weathered dark-oxblood woven wool
            const tex = 0.76 + weave * 0.30 + (yn - 0.5) * 0.18;
            let r = (0.19 - dirt * 0.065) * tex;
            let g = (0.024 - dirt * 0.009) * tex;
            let b = (0.030 - dirt * 0.010) * tex;

            // Subtle darker-burgundy / faint bronze woven damask
            r = lerp(r, 0.28 * tex, brocade * 0.42);
            g = lerp(g, 0.065 * tex, brocade * 0.42);
            b = lerp(b, 0.045 * tex, brocade * 0.42);

            // Tarnished antique gold-bronze trim heavily weathered by soot
            r = lerp(r, (0.44 - dirt * 0.16) * (0.8 + weave * 0.25), edgeTrim);
            g = lerp(g, (0.33 - dirt * 0.12) * (0.8 + weave * 0.25), edgeTrim);
            b = lerp(b, (0.145 - dirt * 0.05) * (0.8 + weave * 0.25), edgeTrim);

            // Foot traffic, ash burns & grimy edges blending into slate
            r *= (1.0 - traffic * 0.46) * (1.0 - edgeGrime * 0.52);
            g *= (1.0 - traffic * 0.48) * (1.0 - edgeGrime * 0.44);
            b *= (1.0 - traffic * 0.46) * (1.0 - edgeGrime * 0.36);
            r = lerp(r, 0.065, burn * 0.70);
            g = lerp(g, 0.052, burn * 0.70);
            b = lerp(b, 0.048, burn * 0.70);

            const h = clamp(0.32 + weave * 0.28 + brocade * 0.14 + edgeTrim * 0.18 - burn * 0.10, 0.10, 0.96);
            const ao = clamp(0.54 + weave * 0.26 + edgeTrim * 0.14 - traffic * 0.14 - edgeGrime * 0.16, 0.26, 1.0);
            const rough = clamp(0.88 + (1.0 - weave) * 0.08 - edgeTrim * 0.20 + burn * 0.06, 0.60, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 6. Cathedral dark eroded medieval limestone/slate wall (Pass 2: warped irregular stone, soot, damp streaks!)
    cathedral_wall: {
      size: ENV_SIZE,
      normalStrength: 2.05,
      roughness: 0.84,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(7, 4, 353);
        const warpU = buildFBMField(s, 7, 7, 3, 367);
        const warpV = buildFBMField(s, 7, 7, 3, 373);
        const chip = buildFBMField(s, 18, 18, 4, 541);
        const grit = buildFBMField(s, 26, 26, 4, 379);
        const streak = buildFBMField(s, 14, 3, 3, 397);
        const sootN = buildFBMField(s, 5, 5, 3, 401);
        const erode = buildFBMField(s, 10, 10, 3, 409);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const bandRaw = smooth(clamp((0.024 - Math.abs(v - 0.16)) / 0.016, 0, 1))
                        + smooth(clamp((0.030 - Math.abs(v - 0.85)) / 0.020, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.038 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.028 + 1) % 1;
            const sl = evalSlabFast(tbl, wu, wv, 0.015, chip[idx]);
            const gr = grit[idx];
            const st = streak[idx];
            const pocket = smooth(clamp((0.35 - erode[idx]) / 0.16, 0, 1)) * smooth(clamp((0.65 - sl.inside) / 0.45, 0, 1));
            const inside = clamp(sl.inside * (1 - pocket * 0.88), 0, 1);
            const bev = Math.pow(sl.bevel, 0.42);
            const bMask = clamp(bandRaw * (0.55 + chip[idx] * 0.55) * (1 - pocket * 0.7), 0, 1);
            const dampStreak = smooth(clamp((st - 0.46) / 0.28, 0, 1));
            const sootPatch = smooth(clamp((sootN[idx] - 0.52) / 0.28, 0, 1)) * 0.48;
            const moss = dampStreak * smooth(clamp((sootN[idx] - 0.42) / 0.24, 0, 1)) * (1.0 - inside * 0.5) * 0.65;

            let r = 0.038 + gr * 0.022;
            let g = 0.042 + gr * 0.024;
            let b = 0.056 + gr * 0.028;
            const tone = 0.15 + sl.id * 0.105 + (gr - 0.5) * 0.08 - dampStreak * 0.05;
            const bm = 0.66 + bev * 0.36;
            r = lerp(r, tone * 0.88 * bm, inside);
            g = lerp(g, tone * 0.92 * bm, inside);
            b = lerp(b, tone * 1.04 * bm, inside);

            r = lerp(r, 0.23 + gr * 0.04, bMask * 0.58);
            g = lerp(g, 0.24 + gr * 0.04, bMask * 0.58);
            b = lerp(b, 0.28 + gr * 0.05, bMask * 0.58);
            r = lerp(r, 0.058, moss); g = lerp(g, 0.112, moss); b = lerp(b, 0.064, moss);
            r *= (1 - sootPatch) * (1 - dampStreak * 0.26);
            g *= (1 - sootPatch * 0.96) * (1 - dampStreak * 0.24);
            b *= (1 - sootPatch * 0.90) * (1 - dampStreak * 0.20);

            const h = clamp(lerp(0.04, 0.50 + bev * 0.24 + gr * 0.16, inside) + bMask * 0.18 - pocket * 0.16, 0.02, 1.0);
            const ao = clamp(lerp(0.14, 0.78 + bev * 0.20 - sootPatch * 0.22, inside), 0.12, 1.0);
            const rough = clamp(0.84 - dampStreak * 0.28 + (1 - inside) * 0.10, 0.50, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, dampStreak * 0.45);
          }
        }
      }
    },

    // 7. Damp moss-teal crypt floor
    catacomb_floor: {
      size: ENV_SIZE,
      normalStrength: 1.75,
      roughness: 0.76,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(5, 4, 419);
        const chip = buildFBMField(s, 14, 14, 3, 607);
        const grit = buildFBMField(s, 22, 22, 4, 431);
        const rot = buildFBMField(s, 6, 6, 3, 449);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const sl = evalSlabFast(tbl, u, v, 0.015, chip[idx]);
            const gr = grit[idx];
            const moss = smooth(clamp((rot[idx] - 0.50) / 0.24, 0, 1));

            let r = 0.06 + gr * 0.03;
            let g = 0.085 + gr * 0.038;
            let b = 0.072 + gr * 0.032;
            const boneTone = 0.19 + sl.id * 0.085 + gr * 0.065;
            const bm = 0.72 + sl.bevel * 0.30;
            r = lerp(r, boneTone * 0.94 * bm, sl.inside);
            g = lerp(g, boneTone * 1.00 * bm, sl.inside);
            b = lerp(b, boneTone * 0.86 * bm, sl.inside);
            r = lerp(r, 0.075, moss * 0.52);
            g = lerp(g, 0.21, moss * 0.52);
            b = lerp(b, 0.155, moss * 0.52);

            const h = lerp(0.10, 0.52 + sl.bevel * 0.28 + gr * 0.14, sl.inside);
            const ao = clamp(lerp(0.24, 0.80 + sl.bevel * 0.20, sl.inside), 0.18, 1.0);
            const rough = clamp(0.76 + (1 - sl.inside) * 0.12 - moss * 0.14, 0.52, 0.94);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, moss * 0.28);
          }
        }
      }
    },

    // 8. Ossuary catacomb brick wall
    catacomb_wall: {
      size: SIZE,
      normalStrength: 1.9,
      roughness: 0.82,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const grit = buildFBMField(s, 16, 16, 4, 503);
        const mossN = buildFBMField(s, 6, 6, 3, 521);
        const chip = buildFBMField(s, 10, 10, 2, 691);
        const rows = 5, cols = 4, mortar = 0.015;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const brY = v * rows;
          const bRow = Math.floor(brY);
          const rowFrac = brY - bRow;
          const rowShift = (bRow % 2) * 0.5 + (hash2(0, bRow, 504) - 0.5) * 0.14;
          const boneRow = smooth(clamp((0.08 - Math.abs(v - 0.5)) / 0.04, 0, 1));
          const edgeY = Math.min(rowFrac, 1 - rowFrac) / rows;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const gr = grit[idx];
            const brX = (u + rowShift) * cols;
            const bCol = Math.floor(brX);
            const colFrac = brX - bCol;
            const id = hash2(((bCol % cols) + cols) % cols, ((bRow % rows) + rows) % rows, 487);
            const edgeX = Math.min(colFrac, 1 - colFrac) / cols;
            const dist = edgeX < edgeY ? edgeX : edgeY;
            const warp = (chip[idx] - 0.5) * mortar * 0.55;
            const inside = smooth(clamp((dist + warp) / mortar, 0, 1));
            const bevel = smooth(clamp((dist + warp) / (mortar * 3.0), 0, 1));
            const moss = smooth(clamp((mossN[idx] - 0.5) / 0.22, 0, 1));
            const skullBump = smooth(clamp((Math.sin(u * Math.PI * 16) * 0.5 + 0.5) * boneRow, 0, 1));

            let r = 0.08 + gr * 0.03, g = 0.12 + gr * 0.04, b = 0.10 + gr * 0.03;
            const tone = 0.20 + id * 0.10 + gr * 0.08;
            const bm = 0.76 + bevel * 0.28;
            r = lerp(r, tone * 0.85 * bm, inside);
            g = lerp(g, tone * 0.96 * bm, inside);
            b = lerp(b, tone * 0.86 * bm, inside);
            r = lerp(r, 0.54 + gr * 0.08, skullBump * 0.65);
            g = lerp(g, 0.50 + gr * 0.08, skullBump * 0.65);
            b = lerp(b, 0.38 + gr * 0.06, skullBump * 0.65);
            r = lerp(r, 0.09, moss * 0.45); g = lerp(g, 0.26, moss * 0.45); b = lerp(b, 0.19, moss * 0.45);

            const h = clamp(lerp(0.14, 0.48 + bevel * 0.28 + gr * 0.12, inside) + skullBump * 0.22, 0, 1);
            const ao = clamp(lerp(0.24, 0.82 + bevel * 0.18, inside), 0.18, 1.0);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, clamp(0.84 - skullBump * 0.12, 0.58, 0.94), h, moss * 0.16);
          }
        }
      }
    },

    // 9. CRITICAL Pass 3: True cracked charcoal-basalt volcanic floor (#1a1718-#282325) — pitted basalt, beveled fracture lips, vitrified facets & hairline ember veins!
    obsidian_floor: {
      size: ENV_SIZE,
      normalStrength: 2.35,
      roughness: 0.80,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 8, 8, 3, 541);
        const warpV = buildFBMField(s, 8, 8, 3, 563);
        const crackN = buildFBMField(s, 11, 11, 4, 607);
        const crackFine = buildFBMField(s, 27, 27, 3, 641);
        const grit = buildFBMField(s, 36, 36, 4, 593);
        const sootN = buildFBMField(s, 5, 5, 3, 601);
        const vitN = buildFBMField(s, 12, 12, 3, 643);
        const heatN = buildFBMField(s, 4, 4, 3, 613);
        const speck = buildNoise1Field(s, 140, 617);
        const vesicleBig = buildNoise1Field(s, 84, 627);
        const vesicleFine = buildNoise1Field(s, 190, 631);
        const vSize = 512;
        const vorA = buildVoronoiField(vSize, 6, 577, 0.82);   // primary fractured basalt plates
        const vorB = buildVoronoiField(vSize, 13, 587, 0.86);  // secondary angular fracture network

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.052 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.052 + 1) % 1;
            const vIdx = (((wv * vSize) | 0) & (vSize - 1)) * vSize + (((wu * vSize) | 0) & (vSize - 1));
            const ve = vorA.edge[vIdx];
            const vi = vorA.id[vIdx];
            const ve2 = vorB.edge[vIdx];

            // Dual-scale fracture network: big tectonic seams + secondary angular cracks + FBM hairline fractures
            const crevA = smooth(clamp((0.050 - ve) / 0.036, 0, 1)) * 0.96;
            const crevB = smooth(clamp((0.026 - ve2) / 0.020, 0, 1)) * 0.80;
            const crevC = smooth(clamp((0.015 - Math.abs(crackN[idx] - 0.5)) / 0.013, 0, 1)) * 0.86;
            const crevD = smooth(clamp((0.011 - Math.abs(crackFine[idx] - 0.5)) / 0.009, 0, 1)) * 0.62;
            const crev = clamp(Math.max(crevA, crevB, Math.max(crevC, crevD)), 0, 1);
            // Crisp raised fracture lips flanking the rifts (fresh angular bevels)
            const lipA = smooth(clamp((0.092 - ve) / 0.042, 0, 1)) * (1 - crevA);
            const lipB = smooth(clamp((0.058 - ve2) / 0.032, 0, 1)) * (1 - crevB);
            const lip = clamp(Math.max(lipA, lipB * 0.72), 0, 1);

            const gr = grit[idx];
            const sp = speck[idx];
            const spGlint = smooth(clamp((sp - 0.90) / 0.075, 0, 1));
            const soot = smooth(clamp((sootN[idx] - 0.48) / 0.30, 0, 1));
            const heat = smooth(clamp((heatN[idx] - 0.38) / 0.34, 0, 1));
            const vit = smooth(clamp((vitN[idx] - 0.54) / 0.15, 0, 1)) * smooth(clamp((sp - 0.34) / 0.34, 0, 1)) * (1 - crev);

            // Volcanic basalt vesicles & micro-pitting (tiny dark porous pits in albedo + height)
            const pitB = smooth(clamp((vesicleBig[idx] - 0.855) / 0.085, 0, 1));
            const pitF = smooth(clamp((vesicleFine[idx] - 0.84) / 0.095, 0, 1));
            const pit = clamp(pitB * 0.74 + pitF * 0.46, 0, 1) * (1 - crev * 0.8);

            // Hairline ember veins strictly confined to the deepest narrowest tectonic seam centerline
            const emberBed = smooth(clamp((0.0115 - ve) / 0.0110, 0, 1)) * heat * (1 - pitB * 0.7);
            const emberCore = smooth(clamp((0.0050 - ve) / 0.0050, 0, 1)) * smooth(clamp((heat - 0.42) / 0.30, 0, 1));

            // True neutral-cool charcoal-basalt base (#1a1718 - #282325): r=base*0.96, g=base*0.91, b=base*0.96
            let base = 0.100 + vi * 0.040 + (gr - 0.5) * 0.026 + spGlint * 0.016 + lip * 0.012;
            base *= 1 - soot * 0.46;
            base *= 1 - pit * 0.56;
            // Vitrified obsidian facets: deeper, cooler glassy charcoal
            const vitShade = vit * 0.45;
            let r = base * 0.96 * (1 - vitShade * 0.10);
            let g = base * 0.91 * (1 - vitShade * 0.04);
            let b = base * 0.96 * (1 + vitShade * 0.06);

            // Deep jagged volcanic seams (scorched dark floor)
            r = lerp(r, 0.020, crev * 0.94);
            g = lerp(g, 0.017, crev * 0.94);
            b = lerp(b, 0.018, crev * 0.94);

            // Very restrained narrow dark-crimson thermal rim hugging the heated hairline (plates stay cold charcoal)
            const rimW = smooth(clamp((0.030 - ve) / 0.022, 0, 1)) * heat * (1 - emberBed) * 0.32;
            r = lerp(r, 0.21, rimW);
            g = lerp(g, 0.036, rimW);
            b = lerp(b, 0.012, rimW);

            // Hairline ember vein: deep crimson #8a1404 -> white-hot magma core #f54408
            r = lerp(r, 0.541, emberBed * 0.94);
            g = lerp(g, 0.078, emberBed * 0.88);
            b = lerp(b, 0.016, emberBed * 0.82);
            r = lerp(r, 0.961, emberCore);
            g = lerp(g, 0.267, emberCore);
            b = lerp(b, 0.031, emberCore * 0.92);

            // High-contrast basalt relief: plate tilt + raised lips + vitrified lift - pitting - deep cracks
            let h = 0.60 + vi * 0.09 + (gr - 0.5) * 0.15 + lip * 0.18 + spGlint * 0.03 + vit * 0.03 - pit * 0.23 - soot * 0.02;
            h = clamp(lerp(h, 0.05, crev), 0.04, 0.98);

            // AO: matte stone tops, crisp bright lips, dark pitted pores & deep crevices
            let ao = 0.84 + (gr - 0.5) * 0.14 + lip * 0.11 - soot * 0.18 - pit * 0.30;
            ao = lerp(ao, 0.14, crev * 0.94);
            ao = lerp(ao, 0.74, Math.max(emberBed, emberCore) * 0.72);
            ao = clamp(ao, 0.12, 1.0);

            // Roughness: matte pitted basalt 0.74-0.92, glassy vitrified facets ~0.40, ember crevices 0.34-0.50
            let rough = 0.82 + (gr - 0.5) * 0.08 + soot * 0.05 + pit * 0.09 - lip * 0.02;
            rough = clamp(rough, 0.74, 0.92);
            rough = lerp(rough, 0.40 + (gr - 0.5) * 0.10, vit * 0.85);
            rough = lerp(rough, 0.88, crev * 0.85);
            rough = lerp(rough, 0.45 + (heat - 0.5) * 0.10, emberBed);
            rough = lerp(rough, 0.36, emberCore);
            rough = clamp(rough, 0.34, 0.94);

            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 10. Obsidian citadel wall with ember micro-fissures
    obsidian_wall: {
      size: ENV_SIZE,
      normalStrength: 2.0,
      roughness: 0.68,
      metallic: 0.09,
      gen(buf) {
        const s = buf.size;
        const tbl = makeSlabTables(6, 3, 619);
        const chip = buildFBMField(s, 14, 14, 3, 811);
        const grit = buildFBMField(s, 24, 24, 4, 631);
        const streak = buildFBMField(s, 14, 4, 3, 643);
        const veinF = buildFBMField(s, 7, 7, 4, 647);
        const emberMaskF = buildFBMField(s, 4, 4, 2, 659);

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const baseGrime = smooth(clamp((v - 0.58) / 0.42, 0, 1)) * 0.32;
          const vEmber = smooth(clamp((v - 0.42) / 0.55, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const sl = evalSlabFast(tbl, u, v, 0.015, chip[idx]);
            const gr = grit[idx];
            const ember = smooth(clamp((0.012 - Math.abs(veinF[idx] - 0.5)) / 0.011, 0, 1))
                        * smooth(clamp((emberMaskF[idx] - 0.62) / 0.16, 0, 1)) * vEmber;

            let r = 0.048 + gr * 0.022, g = 0.044 + gr * 0.020, b = 0.048 + gr * 0.022;
            const tone = 0.11 + sl.id * 0.065 + gr * 0.05 - streak[idx] * 0.045;
            const bm = 0.70 + sl.bevel * 0.34;
            r = lerp(r, tone * 1.04 * bm, sl.inside);
            g = lerp(g, tone * 0.97 * bm, sl.inside);
            b = lerp(b, tone * 1.00 * bm, sl.inside);
            r *= 1 - baseGrime; g *= 1 - baseGrime; b *= 1 - baseGrime;
            r = lerp(r, 0.95, ember * 0.72); g = lerp(g, 0.30, ember * 0.64); b = lerp(b, 0.04, ember * 0.55);

            const h = clamp(lerp(0.06, 0.54 + sl.bevel * 0.30 + gr * 0.14, sl.inside) - ember * 0.18, 0.04, 1.0);
            const ao = clamp(lerp(0.20, 0.82 + sl.bevel * 0.18 - baseGrime * 0.22, sl.inside), 0.16, 1.0);
            const rough = clamp(0.68 - (sl.bevel > 0.7 ? 0.10 : 0) + baseGrime * 0.12, 0.42, 0.92);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, baseGrime * 0.2);
          }
        }
      }
    },

    // 11. UPGRADED: Weathered dark oak planks with knots, fiber grain, nails & ORM
    wood_planks: {
      size: SIZE,
      normalStrength: 1.7,
      roughness: 0.82,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const grain = buildFBMField(s, 3, 28, 3, 719);
        const grime = buildFBMField(s, 8, 8, 3, 743);
        const fine = buildFBMField(s, 6, 96, 2, 757);
        const numPlanks = 6;

        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const pPos = v * numPlanks;
          const pId = Math.floor(pPos);
          const pFrac = pPos - pId;
          const rand = hash2(0, pId, 701);
          const seam = smooth(clamp(Math.min(pFrac, 1 - pFrac) / 0.052, 0, 1));
          const bevel = smooth(clamp(Math.min(pFrac, 1 - pFrac) / 0.12, 0, 1));
          const buttPos = (0.28 + hash2(5, pId, 709) * 0.44);
          const knotU = 0.20 + hash2(9, pId, 733) * 0.60;
          const knotV = 0.25 + hash2(13, pId, 739) * 0.50;

          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const gw = grain[idx];
            const gr = grime[idx];
            const fn = fine[idx];
            const buttEdge = Math.min(Math.abs(u - buttPos), 1);
            const buttSeam = smooth(clamp(buttEdge / 0.008, 0, 1));
            const joint = seam * buttSeam;

            // Wood knot distortion
            const ku = (u - knotU) * 4.5;
            const kv = (pFrac - knotV) * 1.4;
            const kd = Math.hypot(ku, kv);
            const knot = Math.exp(-kd * kd * 14);
            const rings = Math.sin((pFrac * 9.5 + gw * 4.8 + rand * 12 + knot * 3.8) * Math.PI) * 0.5 + 0.5;
            const crack = smooth(clamp((0.18 - fn) / 0.18, 0, 1)) * 0.25;

            // Iron nail heads near plank ends and butt joints
            const nailU = Math.min(Math.abs(u - 0.045), Math.abs(u - 0.955), Math.abs(u - buttPos - 0.035), Math.abs(u - buttPos + 0.035));
            const nailV = Math.min(Math.abs(pFrac - 0.24), Math.abs(pFrac - 0.76));
            const nailD = Math.hypot(nailU, nailV / numPlanks);
            const nail = smooth(clamp((0.015 - nailD) / 0.006, 0, 1));

            const tone = (0.85 + rand * 0.28 + (gr - 0.5) * 0.22) * (0.72 + bevel * 0.30);
            let r = (0.24 + rings * 0.068 + fn * 0.035 - knot * 0.08 - crack * 0.12) * tone;
            let g = (0.155 + rings * 0.042 + fn * 0.022 - knot * 0.06 - crack * 0.08) * tone;
            let b = (0.095 + rings * 0.024 + fn * 0.012 - knot * 0.04 - crack * 0.05) * tone;

            r = lerp(0.035, r, joint);
            g = lerp(0.025, g, joint);
            b = lerp(0.018, b, joint);

            r = lerp(r, 0.14 + (0.015 - nailD) * 4, nail);
            g = lerp(g, 0.14 + (0.015 - nailD) * 4, nail);
            b = lerp(b, 0.16 + (0.015 - nailD) * 4, nail);

            const h = clamp(joint * (0.44 + bevel * 0.18 + rings * 0.14 + fn * 0.08 - crack * 0.16 - knot * 0.10) + nail * 0.26, 0.04, 1.0);
            const ao = clamp(lerp(0.16, 0.78 + bevel * 0.20 - crack * 0.25 - gr * 0.10, joint), 0.14, 1.0);
            const rough = clamp(lerp(0.86 - rings * 0.08 + gr * 0.08, 0.42, nail), 0.36, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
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

    // 15. UPGRADED: Aged porous yellowish-ivory bone with subtle marrow grain & ORM
    bone: {
      size: SIZE,
      normalStrength: 1.45,
      roughness: 0.72,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const grain = buildFBMField(s, 5, 22, 4, 863);
        const stain = buildFBMField(s, 7, 7, 3, 877);
        const pores = buildNoise1Field(s, 72, 881);
        const crackN = buildFBMField(s, 6, 6, 3, 887);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const gr = grain[idx];
            const st = stain[idx];
            const pr = pores[idx] > 0.84 ? (pores[idx] - 0.84) * 2.8 : 0;
            const cr = smooth(clamp((0.011 - Math.abs(crackN[idx] - 0.5)) / 0.011, 0, 1)) * 0.55;
            const shade = clamp(0.64 + (gr - 0.5) * 0.18 - st * 0.16 - pr * 0.16 - cr * 0.24, 0.20, 0.86);
            const r = shade * (1.03 + st * 0.03);
            const g = shade * 0.94;
            const b = shade * (0.76 - st * 0.08);
            const h = clamp(0.56 + (gr - 0.5) * 0.18 - pr * 0.18 - cr * 0.22, 0.14, 0.94);
            const ao = clamp(0.78 + (gr - 0.5) * 0.14 - pr * 0.22 - cr * 0.34, 0.30, 1.0);
            const rough = clamp(0.64 + st * 0.14 + pr * 0.16 + cr * 0.16, 0.54, 0.92);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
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

    // 22. Weathered dark granite boulder with patches of wet forest moss
    moss_boulder: {
      size: SIZE,
      normalStrength: 2.15,
      roughness: 0.84,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const planes = buildVoronoiField(s, 7, 1361, 0.85);
        const grit = buildFBMField(s, 28, 28, 4, 1373);
        const speck = buildNoise1Field(s, 140, 1381);
        const mossN = buildFBMField(s, 6, 6, 4, 1399);
        const crackN = buildFBMField(s, 12, 12, 3, 1409);

        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const gr = grit[idx];
            const sp = speck[idx];
            const plEdge = smooth(clamp((0.08 - planes.edge[idx]) / 0.08, 0, 1));
            const crack = smooth(clamp((0.016 - Math.abs(crackN[idx] - 0.5)) / 0.016, 0, 1));
            const rockDark = Math.max(plEdge * 0.45, crack * 0.85);
            const moss = smooth(clamp((mossN[idx] - 0.54 + plEdge * 0.14) / 0.18, 0, 1));

            const mineral = sp > 0.88 ? 0.06 : sp < 0.14 ? -0.04 : 0;
            const base = 0.22 + planes.id[idx] * 0.09 + (gr - 0.5) * 0.10 + mineral;
            let r = base * 0.94 * (1 - rockDark * 0.62);
            let g = base * 0.96 * (1 - rockDark * 0.62);
            let b = base * 1.00 * (1 - rockDark * 0.58);

            r = lerp(r, 0.072 + gr * 0.025, moss * 0.88);
            g = lerp(g, 0.158 + gr * 0.052, moss * 0.88);
            b = lerp(b, 0.056 + gr * 0.020, moss * 0.88);

            const h = clamp(0.56 + (1 - planes.d1[idx]) * 0.20 + (gr - 0.5) * 0.14 - rockDark * 0.34 + moss * 0.06, 0.06, 1.0);
            const ao = clamp(0.78 - rockDark * 0.48 + (gr - 0.5) * 0.12 - moss * 0.08, 0.18, 1.0);
            const rough = clamp(lerp(0.84, 0.68, moss * 0.55) + rockDark * 0.08, 0.56, 0.95);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, moss * 0.36);
          }
        }
      }
    },

    // 23. Cool dark-silver burnished forged knight steel (Pass 2: crisp metallic bevels, zero warm/yellow tint!)
    steel_burnished: {
      size: SIZE,
      normalStrength: 1.4,
      roughness: 0.28,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const brushH = buildFBMField(s, 110, 6, 2, 1423);
        const brushFine = buildFBMField(s, 160, 12, 1, 1429);
        const sheen = buildFBMField(s, 5, 5, 3, 1439);
        const scratchN = buildNoise1Field(s, 96, 1451);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const dSeamY = Math.min(v, 1 - v, Math.abs(v - 0.5));
          const seamY = smooth(clamp((0.016 - dSeamY) / 0.007, 0, 1));
          const lipY = smooth(clamp((0.012 - Math.abs(dSeamY - 0.022)) / 0.006, 0, 1));
          const bevY = smooth(clamp(dSeamY / 0.048, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const br = brushH[idx] * 0.65 + brushFine[idx] * 0.35;
            const sh = sheen[idx];
            const scr = scratchN[((y * 2 + (x >> 2)) & (s - 1)) * s + ((x + y) & (s - 1))] > 0.960 ? 0.90 : 0;
            const dSeamX = Math.min(u, 1 - u);
            const seamX = smooth(clamp((0.016 - dSeamX) / 0.007, 0, 1));
            const lipX = smooth(clamp((0.012 - Math.abs(dSeamX - 0.022)) / 0.006, 0, 1));
            const bevX = smooth(clamp(dSeamX / 0.048, 0, 1));
            const seam = Math.max(seamX, seamY);
            const lip = Math.max(lipX, lipY) * (1 - seam);
            const bev = Math.min(bevX, bevY);

            const ru = ((u * 8) % 1) - 0.5;
            const rv = Math.min(Math.abs(v - 0.05), Math.abs(v - 0.95), Math.abs(v - 0.46), Math.abs(v - 0.54));
            const rd = Math.sqrt((ru / 8) * (ru / 8) + rv * rv);
            const rivet = smooth(clamp((0.013 - rd) / 0.005, 0, 1));

            let tone = (0.40 + br * 0.10 + (sh - 0.5) * 0.10 + scr * 0.16 + lip * 0.14) * (0.76 + bev * 0.24);
            tone *= 1.0 - seam * 0.72;
            tone = lerp(tone, 0.62 + (0.013 - rd) * 14, rivet);

            // Crisp cool blue-silver gunmetal steel (strictly zero yellow/brown tint!)
            const r = clamp(tone * 0.90, 0.06, 0.74);
            const g = clamp(tone * 0.95, 0.07, 0.78);
            const b = clamp(tone * 1.07, 0.09, 0.84);
            const h = clamp(0.46 + bev * 0.18 + lip * 0.10 + br * 0.05 - scr * 0.08 - seam * 0.38 + rivet * 0.28, 0.06, 0.99);
            const ao = clamp(0.76 + bev * 0.22 - sh * 0.12 - seam * 0.58, 0.18, 1.0);
            const rough = clamp(0.26 + (1 - br) * 0.06 + sh * 0.07 - scr * 0.08 - lip * 0.08 + seam * 0.30 - rivet * 0.05, 0.18, 0.60);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 24. Interlocked metallic steel 4-in-1 chainmail rings
    steel_chainmail: {
      size: SIZE,
      normalStrength: 2.3,
      roughness: 0.30,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const cols = 12;
        const rows = 20;
        const grime = buildFBMField(s, 8, 8, 3, 1481);
        for (let i = 0; i < s * s; i++) {
          buf.albedo[i * 4] = 8; buf.albedo[i * 4 + 1] = 9; buf.albedo[i * 4 + 2] = 12; buf.albedo[i * 4 + 3] = 255;
          buf.height[i] = 0.04;
          buf.orm[i * 4] = 24; buf.orm[i * 4 + 1] = 235; buf.orm[i * 4 + 2] = 10; buf.orm[i * 4 + 3] = 0;
        }
        buf.ormWritten = true;

        const cellW = s / cols;
        const cellH = s / rows;
        const rx = cellW * 0.44;
        const ry = cellH * 0.56;
        const thick = cellW * 0.088;
        const bound = Math.ceil(Math.max(rx, ry) + thick) + 2;

        for (let r = -1; r <= rows + 1; r++) {
          const stagger = (r & 1) ? cellW * 0.5 : 0;
          const tilt = (r & 1) ? 0.30 : -0.30;
          const ct = Math.cos(tilt);
          const st = Math.sin(tilt);
          const cy = (r + 0.5) * cellH;
          for (let c = -1; c <= cols + 1; c++) {
            const cx = (c + 0.5) * cellW + stagger;
            const ringTone = 0.86 + hash2((c + cols) % cols, (r + rows) % rows, 1487) * 0.28;
            for (let dy = -bound; dy <= bound; dy++) {
              const iy = (Math.round(cy + dy) + s * 4) & mask;
              for (let dx = -bound; dx <= bound; dx++) {
                const lx = dx * ct + dy * st;
                const ly = -dx * st + dy * ct;
                const ex = lx / rx;
                const ey = ly / ry;
                const ell = Math.sqrt(ex * ex + ey * ey);
                const distFromWire = Math.abs(ell - 0.84) * rx;
                if (distFromWire > thick) continue;
                const ix = (Math.round(cx + dx) + s * 4) & mask;
                const wireProf = Math.sqrt(Math.max(0, 1 - (distFromWire / thick) * (distFromWire / thick)));
                // Smooth over/under weave depth
                const weaveH = 0.34 + wireProf * 0.54 + (lx / rx) * 0.10;
                const idx = iy * s + ix;
                if (weaveH < buf.height[idx]) continue;
                const gr = grime[idx];
                const tone = (0.34 + wireProf * 0.34 - gr * 0.08) * ringTone;
                setPixel(buf, ix, iy, tone * 0.94, tone * 0.98, tone * 1.08, weaveH);
                setORM(buf, ix, iy, 0.38 + wireProf * 0.60, clamp(0.22 + gr * 0.14, 0.18, 0.42), weaveH, 0.0);
              }
            }
          }
        }
      }
    },

    // 25. Rich ornate antique gold embossed scrollwork & fine rivets
    gold_filigree: {
      size: SIZE,
      normalStrength: 2.0,
      roughness: 0.28,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        const patina = buildFBMField(s, 12, 12, 3, 1511);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 4) % 1) - 0.5;
          const band = smooth(clamp((0.028 - Math.abs(v - 0.08)) / 0.012, 0, 1))
                     + smooth(clamp((0.028 - Math.abs(v - 0.92)) / 0.012, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const pt = patina[idx];
            const tu = ((u * 4) % 1) - 0.5;
            // Repeating gothic quatrefoil + diamond scrollwork
            const rad = Math.hypot(tu, tv);
            const ang = Math.atan2(tv, tu);
            const petal = Math.abs(rad - (0.28 + 0.08 * Math.cos(ang * 4)));
            const scroll = smooth(clamp((0.055 - petal) / 0.028, 0, 1));
            const diamond = smooth(clamp((0.045 - Math.abs(Math.abs(tu) + Math.abs(tv) - 0.46)) / 0.024, 0, 1));
            const centerBoss = smooth(clamp((0.12 - rad) / 0.04, 0, 1));
            const bu = ((u * 16) % 1) - 0.5;
            const rivet = smooth(clamp((0.018 - Math.hypot(bu / 16, Math.min(Math.abs(v - 0.04), Math.abs(v - 0.96)))) / 0.008, 0, 1));
            const relief = clamp(Math.max(scroll, diamond * 0.9, centerBoss, band, rivet), 0, 1);

            const r = lerp(0.28, 0.88 + (pt - 0.5) * 0.12, relief);
            const g = lerp(0.19, 0.68 + (pt - 0.5) * 0.10, relief);
            const b = lerp(0.065, 0.25 + (pt - 0.5) * 0.06, relief);
            const h = clamp(0.14 + relief * 0.72 + (pt - 0.5) * 0.08, 0.08, 1.0);
            const ao = clamp(0.32 + relief * 0.64, 0.24, 1.0);
            const rough = clamp(lerp(0.56, 0.24, relief) + pt * 0.09, 0.22, 0.62);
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

    // 28. Sorceress deep jewel forest-emerald woven silk with subtle antique-gold embroidery (Pass 2: zero bright teal!)
    cloth_emerald_silk: {
      size: SIZE,
      normalStrength: 1.3,
      roughness: 0.48,
      metallic: 0.14,
      gen(buf) {
        const s = buf.size;
        const drape = buildFBMField(s, 4, 4, 3, 1657);
        const ripple = buildFBMField(s, 10, 4, 2, 1669);
        const wear = buildFBMField(s, 14, 14, 3, 1681);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 4) % 1) - 0.5;
          const trim = smooth(clamp((0.020 - Math.abs(v - 0.075)) / 0.009, 0, 1))
                     + smooth(clamp((0.020 - Math.abs(v - 0.925)) / 0.009, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const twill = Math.sin((u + v * 0.5) * Math.PI * 192) * 0.5 + 0.5;
            const dr = drape[idx] * 0.65 + ripple[idx] * 0.35;
            const wr = wear[idx];
            const tu = ((u * 4) % 1) - 0.5;
            const rad = Math.sqrt(tu * tu + tv * tv);
            const ang = Math.atan2(tv, tu);
            const lotus = Math.abs(rad - (0.24 + 0.07 * Math.cos(ang * 4)));
            const goldEmb = clamp(
              smooth(clamp((0.024 - lotus) / 0.011, 0, 1)) +
              smooth(clamp((0.052 - rad) / 0.018, 0, 1)) * 0.85 +
              trim, 0, 1
            ) * (0.72 + wr * 0.35);

            // Deep jewel forest-emerald (much lower blue than teal, darker & richer!)
            let r = 0.026 + dr * 0.036 + twill * 0.014;
            let g = 0.145 + dr * 0.165 + twill * 0.048;
            let b = 0.068 + dr * 0.072 + twill * 0.022;

            // Subtle antique gold embroidery (never neon yellow)
            r = lerp(r, 0.58 + (dr - 0.5) * 0.12, goldEmb * 0.88);
            g = lerp(g, 0.44 + (dr - 0.5) * 0.10, goldEmb * 0.88);
            b = lerp(b, 0.155 + (dr - 0.5) * 0.04, goldEmb * 0.88);

            const h = clamp(0.38 + twill * 0.14 + dr * 0.22 + goldEmb * 0.22, 0.16, 0.98);
            const ao = clamp(0.60 + dr * 0.30 + goldEmb * 0.08, 0.40, 1.0);
            const rough = clamp(lerp(0.52 - dr * 0.12 - twill * 0.06, 0.32, goldEmb), 0.26, 0.66);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 29. Deep weathered oxblood gothic wool/velvet (Pass 2: NOT bright red!)
    cloth_crimson_velvet: {
      size: SIZE,
      normalStrength: 1.4,
      roughness: 0.88,
      metallic: 0.01,
      gen(buf) {
        const s = buf.size;
        const nap = buildFBMField(s, 36, 36, 3, 1693);
        const fold = buildFBMField(s, 4, 4, 3, 1709);
        const soot = buildFBMField(s, 8, 8, 3, 1721);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const tv = ((v * 5) % 1) - 0.5;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const tu = ((u * 5) % 1) - 0.5;
            const weave = (Math.sin(u * Math.PI * 160) * 0.5 + 0.5) * 0.4 + (Math.sin(v * Math.PI * 160) * 0.5 + 0.5) * 0.4 + nap[idx] * 0.2;
            const motif = smooth(clamp((0.042 - Math.abs(Math.abs(tu) + Math.abs(tv) - 0.32)) / 0.022, 0, 1));
            const f = fold[idx];
            const dirt = 1.0 - smooth(clamp((soot[idx] - 0.52) / 0.32, 0, 1)) * 0.32;

            // Deep weathered oxblood wool/velvet
            const r = (0.145 + f * 0.085 + weave * 0.032 + motif * 0.045) * dirt;
            const g = (0.022 + f * 0.014 + weave * 0.008 + motif * 0.010) * dirt;
            const b = (0.026 + f * 0.016 + weave * 0.009 + motif * 0.010) * dirt;
            const h = clamp(0.36 + weave * 0.24 + f * 0.20 + motif * 0.12, 0.16, 0.94);
            const ao = clamp(0.56 + f * 0.26 + weave * 0.16, 0.38, 1.0);
            const rough = clamp(0.84 + (1 - f) * 0.10 - motif * 0.06, 0.76, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 30. Weathered dark pine-green & mud-stained heavy woven wool cloak
    cloth_ranger_cloak: {
      size: SIZE,
      normalStrength: 1.45,
      roughness: 0.90,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mud = buildFBMField(s, 7, 7, 4, 1733);
        const yarn = buildFBMField(s, 48, 48, 2, 1747);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const hemDirt = smooth(clamp((v - 0.58) / 0.42, 0, 1));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const twill = Math.sin((u + v) * Math.PI * 128) * 0.5 + 0.5;
            const mu = mud[idx];
            const yr = yarn[idx];
            const stain = clamp(hemDirt * 0.72 + smooth(clamp((mu - 0.58) / 0.22, 0, 1)) * 0.48, 0, 1);

            let r = 0.11 + yr * 0.045 + twill * 0.025;
            let g = 0.17 + yr * 0.060 + twill * 0.032;
            let b = 0.105 + yr * 0.035 + twill * 0.020;
            r = lerp(r, 0.16 + yr * 0.03, stain * 0.62);
            g = lerp(g, 0.125 + yr * 0.025, stain * 0.62);
            b = lerp(b, 0.088 + yr * 0.02, stain * 0.62);
            const h = clamp(0.34 + twill * 0.28 + yr * 0.18, 0.16, 0.88);
            const ao = clamp(0.56 + twill * 0.26 + yr * 0.16 - stain * 0.12, 0.36, 1.0);
            const rough = clamp(0.88 + (1 - twill) * 0.08, 0.84, 0.97);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, stain * 0.10);
          }
        }
      }
    },

    // 31. Dark oiled stitched brown saddle leather with pebbled grain & brass studs
    leather_weathered: {
      size: SIZE,
      normalStrength: 1.65,
      roughness: 0.62,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        const pebble = buildVoronoiField(s, 36, 1777, 0.78);
        const wear = buildFBMField(s, 8, 8, 4, 1789);
        const crease = buildFBMField(s, 14, 14, 3, 1801);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          const stitchLine = Math.min(Math.abs(v - 0.09), Math.abs(v - 0.91));
          const studRow = Math.min(Math.abs(v - 0.04), Math.abs(v - 0.96));
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const peb = smooth(clamp(1.0 - pebble.d1[idx] * 1.4, 0, 1));
            const wr = wear[idx];
            const cr = smooth(clamp((0.022 - Math.abs(crease[idx] - 0.5)) / 0.022, 0, 1));
            // Dashed tan thread stitches
            const dash = Math.sin(u * Math.PI * 56) > 0.0 ? 1 : 0;
            const stitch = smooth(clamp((0.008 - stitchLine) / 0.004, 0, 1)) * dash;
            const su = ((u * 8) % 1) - 0.5;
            const stud = smooth(clamp((0.015 - Math.hypot(su / 8, studRow)) / 0.006, 0, 1));

            let r = 0.25 + peb * 0.065 + (wr - 0.5) * 0.12 - cr * 0.06;
            let g = 0.145 + peb * 0.042 + (wr - 0.5) * 0.08 - cr * 0.04;
            let b = 0.082 + peb * 0.024 + (wr - 0.5) * 0.045 - cr * 0.025;
            r = lerp(r, 0.58, stitch * 0.85); g = lerp(g, 0.45, stitch * 0.85); b = lerp(b, 0.26, stitch * 0.85);
            r = lerp(r, 0.72, stud); g = lerp(g, 0.55, stud); b = lerp(b, 0.24, stud);

            const h = clamp(0.46 + peb * 0.18 - cr * 0.24 + stitch * 0.18 + stud * 0.28, 0.14, 0.98);
            const ao = clamp(0.70 + peb * 0.18 - cr * 0.34, 0.30, 1.0);
            const rough = clamp(lerp(0.56 + (1 - peb) * 0.14 + cr * 0.22 - wr * 0.08, 0.28, stud), 0.26, 0.86);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    // 32. Lush shaggy layered dark grey-brown wolf pelt fur tufts
    fur_wolf: {
      size: SIZE,
      normalStrength: 1.9,
      roughness: 0.92,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const mask = s - 1;
        const under = buildFBMField(s, 8, 8, 3, 1823);
        const streak = buildFBMField(s, 42, 6, 3, 1831);
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const k = under[idx] * 0.55 + streak[idx] * 0.45;
            setPixel(buf, x, y, 0.13 + k * 0.14, 0.115 + k * 0.125, 0.098 + k * 0.11, 0.22 + k * 0.26);
            setORM(buf, x, y, 0.34 + k * 0.30, 0.92, 0.22 + k * 0.26, 0.0);
          }
        }
        const rng = makeRng(18411);
        for (let i = 0; i < 6500; i++) {
          const cx = rng() * s;
          const cy = rng() * s;
          const idx = ((cy | 0) & mask) * s + ((cx | 0) & mask);
          const un = under[idx];
          const ang = Math.PI * 0.5 + Math.sin(cy * 0.03 + cx * 0.025) * 0.28 + (rng() - 0.5) * 0.36;
          const len = 18 + rng() * 24;
          const isSilver = rng() < 0.28;
          const warm = rng() < 0.48 ? 0.03 : 0.0;
          const k = (isSilver ? 1.15 : 0.78) * (0.76 + un * 0.42);
          stampBlade(buf, mask, cx, cy, ang, len, 1.5 + rng() * 1.4, (rng() - 0.5) * 5.0,
            (0.12 + warm) * k, 0.11 * k, (0.098 - warm * 0.3) * k,
            (isSilver ? 0.36 : 0.24 + warm) * k, (isSilver ? 0.34 : 0.21) * k, (isSilver ? 0.31 : 0.185) * k,
            0.28, isSilver ? 0.88 : 0.68, 0.94, 0.84, 0.38, 0.96, 0.0, 0.08);
        }
      }
    },

    // 33. Pass 3: Painterly dark-fantasy weathered human skin — rosy capillary mottle, earthy shadow pockets & micro-pores (rough 0.72, metal 0)
    skin_hero: {
      size: SIZE,
      normalStrength: 1.05,
      roughness: 0.72,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        const toneN = buildFBMField(s, 3, 3, 4, 1861);     // low-freq tonal chiaroscuro
        const mottle = buildFBMField(s, 9, 9, 3, 1871);    // mid-freq painterly mottle
        const flush = buildFBMField(s, 5, 5, 3, 1877);     // rosy capillary pockets vs muted earthy shadow pockets
        const grain = buildFBMField(s, 24, 24, 3, 1889);   // natural skin micro-grain relief
        const weave = buildFBMField(s, 56, 28, 2, 1895);   // fine directional skin lines
        const pore = buildNoise1Field(s, 160, 1879);       // tiny organic pores
        for (let y = 0; y < s; y++) {
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const idx = row + x;
            const tn = toneN[idx] - 0.5;
            const mt = mottle[idx] - 0.5;
            const fl = flush[idx];
            const gn = grain[idx] - 0.5;
            const wv = weave[idx] - 0.5;
            const pv = pore[idx];
            // Warm rosy subsurface flush pockets vs muted earthy shadow variation (zero painted features)
            const rosy = smooth(clamp((fl - 0.46) / 0.26, 0, 1));
            const shadePocket = smooth(clamp((0.47 - fl) / 0.24, 0, 1));
            // Soft micro-pore pits (no hard pinpoint dots)
            const pit = smooth(clamp((pv - 0.805) / 0.17, 0, 1));
            const poreGrain = (pv - 0.5) * 0.016;

            // Warm weathered olive-fair base ~ (0.59, 0.44, 0.34) with painterly chiaroscuro
            let r = 0.59 + tn * 0.085 + mt * 0.050 + gn * 0.024 + wv * 0.012;
            let g = 0.44 + tn * 0.064 + mt * 0.036 + gn * 0.018 + wv * 0.009;
            let b = 0.34 + tn * 0.048 + mt * 0.028 + gn * 0.013 + wv * 0.007;
            // Warm rosy capillary flush & muted earthy shadow variation
            r += rosy * 0.042; g += rosy * 0.004; b += rosy * 0.010;
            r -= shadePocket * 0.026; g -= shadePocket * 0.030; b -= shadePocket * 0.024;
            // Fine pores gently pitted in both albedo & height
            r -= pit * 0.030 + poreGrain;
            g -= pit * 0.026 + poreGrain * 0.9;
            b -= pit * 0.021 + poreGrain * 0.8;

            // Soft multi-scale skin relief: broad undulation + grain + fine lines + pores
            const h = clamp(0.50 + tn * 0.10 + mt * 0.09 + gn * 0.15 + wv * 0.07 - pit * 0.15, 0.12, 0.88);
            const ao = clamp(0.88 + mt * 0.08 + tn * 0.05 + gn * 0.04 - pit * 0.11, 0.72, 0.96);
            // Matte-soft skin roughness kept strictly inside 0.66-0.79 (kills plastic sheen)
            const rough = clamp(0.72 - rosy * 0.030 + shadePocket * 0.022 + pit * 0.050 + (0.5 - gn) * 0.020 + mt * 0.030, 0.66, 0.79);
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

    // 38. Craggy charred black coals over soft glowing molten ember beds (domain-warped!)
    burning_coals: {
      size: SIZE,
      normalStrength: 2.25,
      roughness: 0.80,
      metallic: 0.04,
      gen(buf) {
        const s = buf.size;
        const warpU = buildFBMField(s, 8, 8, 3, 2083);
        const warpV = buildFBMField(s, 8, 8, 3, 2089);
        const vor = buildVoronoiField(s, 8, 2081, 0.84);
        const grit = buildFBMField(s, 28, 28, 4, 2099);
        const heat = buildFBMField(s, 5, 5, 3, 2111);
        for (let y = 0; y < s; y++) {
          const v = y / s;
          const row = y * s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const idx = row + x;
            const wu = (u + (warpU[idx] - 0.5) * 0.065 + 1) % 1;
            const wv = (v + (warpV[idx] - 0.5) * 0.065 + 1) % 1;
            const wi = (((wv * s) | 0) & (s - 1)) * s + (((wu * s) | 0) & (s - 1));
            const e = vor.edge[wi];
            const gr = grit[idx];
            const ht = heat[idx];
            const coreGlow = smooth(clamp((0.15 - e) / 0.14, 0, 1)) * (0.45 + ht * 0.85);
            const coalMask = smooth(clamp((e - 0.025) / 0.085, 0, 1));
            const glow = clamp(coreGlow * (1.0 - coalMask * 0.72), 0, 1);

            const ash = 0.045 + gr * 0.06 + (gr > 0.70 ? 0.085 : 0);
            const er = clamp(glow * 1.65, 0, 1.0);
            const eg = clamp(Math.pow(glow, 1.8) * 0.92, 0, 0.95);
            const eb = clamp(Math.pow(glow, 3.8) * 0.52, 0, 0.50);

            const r = lerp(er, ash, (1 - glow) * 0.94);
            const g = lerp(eg, ash * 0.96, (1 - glow) * 0.96);
            const b = lerp(eb, ash * 0.92, (1 - glow) * 0.96);
            const h = clamp(lerp(0.10, 0.62 + gr * 0.24 + (1 - vor.d1[wi]) * 0.14, coalMask), 0.04, 1.0);
            const ao = clamp(lerp(0.95, 0.44 + gr * 0.34, coalMask), 0.30, 1.0);
            const rough = clamp(lerp(0.32, 0.94, coalMask), 0.28, 0.97);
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

  SOA.Textures = {
    initialized: false,
    init(gl) {
      if (this.initialized) return;
      const anisoExt =
        gl.getExtension('EXT_texture_filter_anisotropic') ||
        gl.getExtension('MOZ_EXT_texture_filter_anisotropic') ||
        gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');

      const keys = Object.keys(RECIPES);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const recipe = RECIPES[key];
        const sz = key === 'white' ? 4 : (recipe.size || SIZE);
        const buf = createBuffer(sz);
        recipe.gen(buf);
        finalizeORM(buf, recipe.roughness);
        const normData = buildNormalData(buf.height, sz, recipe.normalStrength);
        cache[key] = {
          name: key,
          albedo: uploadTexture(gl, buf.albedo, sz, true, anisoExt),
          normal: uploadTexture(gl, normData, sz, false, anisoExt),
          orm: uploadTexture(gl, buf.orm, sz, false, anisoExt),
          roughness: recipe.roughness,
          metallic: recipe.metallic
        };
      }
      this.initialized = true;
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
