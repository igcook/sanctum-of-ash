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

  function voronoiPeriodic(u, v, cells, seed) {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let d1 = 99;
    let d2 = 99;
    let id = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = ((ix + ox) % cells + cells) % cells;
        const cy = ((iy + oy) % cells + cells) % cells;
        const rx = hash2(cx, cy, seed) * 0.78 + 0.11;
        const ry = hash2(cx, cy, seed + 53) * 0.78 + 0.11;
        const dx = (ix + ox + rx) - x;
        const dy = (iy + oy + ry) - y;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          id = hash2(cx, cy, seed + 131);
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return { d1, d2, edge: d2 - d1, id };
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
    const warp = (fbmPeriodic(u, v, 10, 10, 3, seed + 211) - 0.5) * mortar * 0.55;
    const m = smooth(clamp((dist + warp) / mortar, 0, 1));
    const bevel = smooth(clamp((dist + warp) / (mortar * 3.0), 0, 1));
    return { inside: m, bevel, id, row, col, fx: colFrac, fy: rowFrac };
  }

  // Asymmetric irregular stone ashlar/slab layout (breaks obvious grid repetition)
  function irregularSlabPattern(u, v, rows, avgCols, mortar, seed) {
    // Non-uniform row heights via periodic warp on v
    const vy = v * rows;
    const r0 = ((Math.floor(vy) % rows) + rows) % rows;
    const rowWarp = (hash2(3, r0, seed + 29) - 0.5) * 0.22;
    const vAdj = (v + rowWarp * (1 / rows) + 1) % 1;
    const y = vAdj * rows;
    const row = Math.floor(y);
    const rowFrac = y - row;

    // Varying column count & offset per row
    const colChoices = Math.max(2, avgCols + Math.round((hash2(7, row, seed + 53) - 0.5) * 2));
    const rowShift = hash2(11, row, seed + 71);
    const x = ((u + rowShift) % 1) * colChoices;
    const col = Math.floor(x);
    const colFrac = x - col;
    const id = hash2(col, row, seed);

    const edgeX = Math.min(colFrac, 1 - colFrac) / colChoices;
    const edgeY = Math.min(rowFrac, 1 - rowFrac) / rows;
    const dist = Math.min(edgeX, edgeY);
    const chipWarp = (fbmPeriodic(u, v, 16, 16, 3, seed + 197) - 0.5) * mortar * 0.65;
    const m = smooth(clamp((dist + chipWarp) / mortar, 0, 1));
    const bevel = smooth(clamp((dist + chipWarp) / (mortar * 2.9), 0, 1));
    return { inside: m, bevel, id, row, col, fx: colFrac, fy: rowFrac, dist };
  }

  // --------------------------------------------------------------------------
  // PBR Texture Generation (1024/512 Albedo + Multi-Scale Sobel Normal + ORM)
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
    buf.albedo[i]     = clamp(Math.round(r * 255), 0, 255);
    buf.albedo[i + 1] = clamp(Math.round(g * 255), 0, 255);
    buf.albedo[i + 2] = clamp(Math.round(b * 255), 0, 255);
    buf.albedo[i + 3] = a === undefined ? 255 : clamp(Math.round(a * 255), 0, 255);
    buf.height[idx] = clamp(h, 0, 1);
  }

  function setORM(buf, x, y, ao, rough, height, wetness) {
    const idx = y * buf.size + x;
    const i = idx * 4;
    buf.orm[i]     = clamp(Math.round(ao * 255), 0, 255);
    buf.orm[i + 1] = clamp(Math.round(rough * 255), 0, 255);
    buf.orm[i + 2] = clamp(Math.round(height * 255), 0, 255);
    buf.orm[i + 3] = clamp(Math.round((wetness || 0) * 255), 0, 255);
    buf.ormWritten = true;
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

  // Multi-scale Sobel: (2px, 4px) offsets for buttery-smooth anti-aliased bevels on 1024px maps
  function buildNormalData(height, size, strength) {
    const out = new Uint8ClampedArray(size * size * 4);
    const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Medium 2px relief (zero 1px static!)
        const tl = at(x - 2, y - 2), t = at(x, y - 2), tr = at(x + 2, y - 2);
        const l  = at(x - 2, y),                        r  = at(x + 2, y);
        const bl = at(x - 2, y + 2), b = at(x, y + 2), br = at(x + 2, y + 2);
        const dx2 = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const dy2 = (bl + 2 * b + br) - (tl + 2 * t + tr);

        // Coarse 4px macro-bevel
        const tl4 = at(x - 4, y - 4), t4 = at(x, y - 4), tr4 = at(x + 4, y - 4);
        const l4  = at(x - 4, y),                         r4  = at(x + 4, y);
        const bl4 = at(x - 4, y + 4), b4 = at(x, y + 4), br4 = at(x + 4, y + 4);
        const dx4 = (tr4 + 2 * r4 + br4) - (tl4 + 2 * l4 + bl4);
        const dy4 = (bl4 + 2 * b4 + br4) - (tl4 + 2 * t4 + tr4);

        let nx = -(dx2 * 0.58 + dx4 * 0.42) * strength;
        let ny = -(dy2 * 0.58 + dy4 * 0.42) * strength;
        let nz = 1.0;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        const i = (y * size + x) * 4;
        out[i]     = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
        out[i + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
        out[i + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
        out[i + 3] = 255;
      }
    }
    return out;
  }

  function uploadTexture(gl, data, size, srgb, anisoExt) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internal = gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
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

  // Texture Recipes
  const RECIPES = {
    grass_town: {
      size: ENV_SIZE,
      normalStrength: 1.4,
      roughness: 0.86,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const macro = fbmPeriodic(u, v, 5, 5, 4, 11);
            const clump = fbmPeriodic(u, v, 14, 14, 4, 29);
            const dryPatch = smooth(clamp((fbmPeriodic(u, v, 8, 8, 3, 47) - 0.56) / 0.24, 0, 1));
            // Layered directional grass-blade strokes
            const strokeA = noisePeriodic((u + v * 0.22) % 1, (v * 0.35 + 1) % 1, 140, 28, 71);
            const strokeB = noisePeriodic((u * 0.38 + 1) % 1, (v - u * 0.18 + 1) % 1, 32, 136, 89);
            const blades = strokeA * 0.55 + strokeB * 0.45;
            const soilPatch = smooth(clamp((macro - 0.62) / 0.22, 0, 1));
            const cloverDark = smooth(clamp((0.46 - clump) / 0.24, 0, 1));
            const pebble = noisePeriodic(u, v, 128, 128, 103);

            // Dark-fantasy olive/forest-emerald meadow + dark humus soil
            let r = 0.095 + clump * 0.075 + blades * 0.062;
            let g = 0.155 + clump * 0.112 + blades * 0.088;
            let b = 0.062 + clump * 0.042 + blades * 0.030;

            r = lerp(r, 0.052 + blades * 0.028, cloverDark * 0.68);
            g = lerp(g, 0.110 + blades * 0.048, cloverDark * 0.68);
            b = lerp(b, 0.048 + blades * 0.022, cloverDark * 0.68);

            // Subtle dry straw highlights
            r = lerp(r, 0.21 + blades * 0.06, dryPatch * 0.44);
            g = lerp(g, 0.18 + blades * 0.05, dryPatch * 0.34);
            b = lerp(b, 0.08 + blades * 0.02, dryPatch * 0.32);

            // Dark humus soil
            r = lerp(r, 0.12 + clump * 0.05, soilPatch * 0.78);
            g = lerp(g, 0.095 + clump * 0.038, soilPatch * 0.78);
            b = lerp(b, 0.065 + clump * 0.024, soilPatch * 0.78);

            if (pebble > 0.968) {
              const pTone = 0.22 + (pebble - 0.968) * 3.8;
              r = lerp(r, pTone, 0.75);
              g = lerp(g, pTone * 0.97, 0.75);
              b = lerp(b, pTone * 0.90, 0.75);
            }
            const h = clamp(0.24 + blades * 0.44 + clump * 0.20 - soilPatch * 0.22 + (pebble > 0.968 ? 0.22 : 0), 0.06, 0.96);
            const ao = clamp(0.28 + h * 0.76 - cloverDark * 0.14, 0.18, 1.0);
            const rough = clamp(0.68 + (1.0 - blades) * 0.24 + soilPatch * 0.04, 0.68, 0.94);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, soilPatch * 0.12);
          }
        }
      }
    },

    dirt_cobble: {
      size: ENV_SIZE,
      normalStrength: 1.5,
      roughness: 0.84,
      metallic: 0.01,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            // Ref 3 Rogue Encampment: 72% rich organic multi-scale damp mud/earth/gravel
            const macro = fbmPeriodic(u, v, 5, 5, 4, 77);
            const mud = fbmPeriodic(u, v, 14, 14, 4, 93);
            const grit = fbmPeriodic(u, v, 48, 48, 3, 55);
            const gravel = noisePeriodic(u, v, 140, 140, 127);

            // Damp wheel-rut moisture streaks
            const rutA = Math.exp(-Math.pow((u - 0.28 + Math.sin(v * Math.PI * 2) * 0.04) / 0.08, 2));
            const rutB = Math.exp(-Math.pow((u - 0.72 + Math.cos(v * Math.PI * 2) * 0.04) / 0.08, 2));
            const rut = clamp((rutA + rutB) * (0.55 + macro * 0.55), 0, 1);

            // Scattered SMALL irregular flat worn cobbles & pebbles (Voronoi 18-26, gentle low relief 0.42-0.62!)
            const warpU = (u + (fbmPeriodic(u, v, 10, 10, 2, 13) - 0.5) * 0.024 + 1) % 1;
            const warpV = (v + (fbmPeriodic(u, v, 10, 10, 2, 37) - 0.5) * 0.024 + 1) % 1;
            const vor1 = voronoiPeriodic(warpU, warpV, 18, 167);
            const vor2 = voronoiPeriodic(warpU, warpV, 26, 239);
            const exist1 = smooth(clamp((vor1.id - 0.62) / 0.14, 0, 1));
            const exist2 = smooth(clamp((vor2.id - 0.76) / 0.12, 0, 1));
            const cobble1 = smooth(clamp((vor1.edge - 0.07) / 0.14, 0, 1)) * exist1;
            const cobble2 = smooth(clamp((vor2.edge - 0.08) / 0.15, 0, 1)) * exist2;
            const stoneMask = clamp(cobble1 + cobble2 * 0.8, 0, 1) * (1.0 - rut * 0.62);

            const moss = smooth(clamp((fbmPeriodic(u, v, 7, 7, 3, 191) - 0.56) / 0.22, 0, 1)) * (1.0 - stoneMask * 0.85);

            // Rich organic damp mud / earth / gravel (albedo ~0.14-0.21)
            let r = 0.14 + macro * 0.052 + mud * 0.024 + (grit - 0.5) * 0.028;
            let g = 0.114 + macro * 0.042 + mud * 0.020 + (grit - 0.5) * 0.022;
            let b = 0.088 + macro * 0.032 + mud * 0.015 + (grit - 0.5) * 0.018;

            // Fine scattered gravel specks
            if (gravel > 0.94 && stoneMask < 0.3) {
              r += 0.045; g += 0.040; b += 0.034;
            }

            // Mossy dark crevices
            r = lerp(r, 0.068, moss * 0.62);
            g = lerp(g, 0.122, moss * 0.62);
            b = lerp(b, 0.054, moss * 0.62);

            // Small flat worn cobbles & pebbles
            const sTone = 0.19 + vor1.id * 0.06 + (grit - 0.5) * 0.03;
            r = lerp(r, sTone * 1.03, stoneMask * 0.85);
            g = lerp(g, sTone * 0.99, stoneMask * 0.85);
            b = lerp(b, sTone * 0.93, stoneMask * 0.85);

            // Damp mud ruts darken slightly
            r *= 1.0 - rut * 0.22;
            g *= 1.0 - rut * 0.20;
            b *= 1.0 - rut * 0.16;

            // Gentle low relief (0.34-0.62, NO puffy brown waffles!)
            const h = lerp(0.34 + mud * 0.10 + (grit - 0.5) * 0.06 - rut * 0.06, 0.52 + (1 - vor1.d1) * 0.10, stoneMask);
            const ao = clamp(lerp(0.68 + mud * 0.22 - moss * 0.18, 0.88, stoneMask) - rut * 0.10, 0.42, 1.0);
            const rough = clamp(lerp(0.88, 0.64, stoneMask) - rut * 0.38, 0.34, 0.94);
            const wet = clamp(rut * 0.45 + moss * 0.12, 0, 1);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    stone_wall: {
      size: ENV_SIZE,
      normalStrength: 2.0,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const sl = irregularSlabPattern(u, v, 6, 4, 0.014, 101);
            const grit = fbmPeriodic(u, v, 24, 24, 4, 131);
            const macro = fbmPeriodic(u, v, 5, 5, 3, 149);
            const streak = fbmPeriodic(u, v * 0.25, 16, 4, 3, 173);
            const baseGrime = smooth(clamp((v - 0.52) / 0.48, 0, 1)) * 0.38;
            const moss = smooth(clamp((v - 0.58) / 0.38, 0, 1)) * smooth(clamp((macro - 0.42) / 0.26, 0, 1)) * (1.0 - sl.inside * 0.45);

            // Deep dark mortar
            let r = 0.075 + grit * 0.035;
            let g = 0.072 + grit * 0.032;
            let b = 0.066 + grit * 0.028;

            // Varied rough fieldstone blocks
            const tone = 0.21 + sl.id * 0.14 + grit * 0.09 - streak * 0.06;
            r = lerp(r, tone * 1.03 * (0.68 + sl.bevel * 0.36), sl.inside);
            g = lerp(g, tone * 0.99 * (0.68 + sl.bevel * 0.36), sl.inside);
            b = lerp(b, tone * 0.92 * (0.68 + sl.bevel * 0.36), sl.inside);

            // Creeping base moss & moisture darkening
            r = lerp(r, 0.095, moss * 0.65);
            g = lerp(g, 0.185, moss * 0.65);
            b = lerp(b, 0.080, moss * 0.65);
            r *= 1 - baseGrime; g *= 1 - baseGrime * 0.9; b *= 1 - baseGrime;

            const h = lerp(0.06, 0.48 + sl.bevel * 0.36 + grit * 0.16, sl.inside);
            const ao = clamp(lerp(0.20, 0.80 + sl.bevel * 0.20 - baseGrime * 0.28, sl.inside), 0.16, 1.0);
            const rough = clamp(0.84 - baseGrime * 0.35 + (1 - sl.inside) * 0.10, 0.56, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, baseGrime * 0.45);
          }
        }
      }
    },

    flagstone_cathedral: {
      size: ENV_SIZE,
      normalStrength: 1.8,
      roughness: 0.48,
      metallic: 0.05,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const sl = irregularSlabPattern(u, v, 5, 4, 0.011, 211);
            const grain = fbmPeriodic(u, v, 32, 32, 4, 233);
            const pit = noisePeriodic(u, v, 128, 128, 251);
            const crackA = Math.abs(fbmPeriodic(u * 2.0, v * 2.0, 9, 9, 3, 263) - 0.5);
            const crackMask = smooth(clamp((0.009 - crackA) / 0.009, 0, 1)) * smooth(clamp((hash2(sl.col, sl.row, 281) - 0.48) / 0.1, 0, 1)) * sl.inside;

            // Macro rainwater puddle pools mirroring cold moonlight & warm braziers!
            const poolN = fbmPeriodic(u, v, 3, 3, 3, 277);
            const puddle = smooth(clamp((0.40 - poolN) / 0.13, 0, 1));

            // Deep carved slate mortar grooves (orm.b = 0.05, orm.r = 0.22)
            let r = 0.038 + grain * 0.020;
            let g = 0.044 + grain * 0.022;
            let b = 0.062 + grain * 0.030;

            const base = 0.16 + sl.id * 0.08 + grain * 0.056 - (pit > 0.88 ? 0.03 : 0);
            let sr = base * 0.86;
            let sg = base * 0.94;
            let sb = base * 1.14;

            const chiseled = smooth(clamp((sl.bevel - 0.58) / 0.36, 0, 1)) * (1.0 - crackMask);
            sr += chiseled * 0.025; sg += chiseled * 0.030; sb += chiseled * 0.042;

            r = lerp(r, sr * (0.72 + sl.bevel * 0.30), sl.inside);
            g = lerp(g, sg * (0.72 + sl.bevel * 0.30), sl.inside);
            b = lerp(b, sb * (0.72 + sl.bevel * 0.30), sl.inside);

            r *= 1 - crackMask * 0.62;
            g *= 1 - crackMask * 0.62;
            b *= 1 - crackMask * 0.54;

            // Slightly darkened rainwater-slicked albedo
            r *= 1.0 - puddle * 0.28;
            g *= 1.0 - puddle * 0.24;
            b *= 1.0 - puddle * 0.16;

            const h = lerp(0.05, 0.62 + sl.bevel * 0.26 + grain * 0.10 - (pit > 0.88 ? 0.09 : 0) - crackMask * 0.30, sl.inside);
            const ao = clamp(lerp(0.22, 0.84 + sl.bevel * 0.16 - crackMask * 0.45, sl.inside), 0.16, 1.0);
            const rough = clamp(lerp(0.54 + grain * 0.18, 0.12 + grain * 0.06, puddle), 0.10, 0.88);
            const wet = clamp(puddle * 0.92, 0, 1);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, wet);
          }
        }
      }
    },

    crimson_carpet: {
      size: SIZE,
      normalStrength: 1.3,
      roughness: 0.90,
      metallic: 0.05,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const weave = (Math.sin(u * Math.PI * 192) * 0.5 + 0.5) * 0.5 + (Math.sin(v * Math.PI * 192) * 0.5 + 0.5) * 0.5;
            const dirt = fbmPeriodic(u, v, 8, 8, 4, 307);
            const sootCenter = Math.exp(-Math.pow((u - 0.5) / 0.22, 2)) * (0.25 + dirt * 0.35);
            const stain = smooth(clamp((fbmPeriodic(u, v, 5, 5, 3, 331) - 0.68) / 0.16, 0, 1));

            // Ornate Gothic damask diamond motif
            const du = Math.abs(((u * 4) % 1) - 0.5);
            const dv = Math.abs(((v * 4) % 1) - 0.5);
            const diamond = Math.abs((du + dv) - 0.36);
            const brocade = smooth(clamp((0.045 - diamond) / 0.028, 0, 1));
            const borderDist = Math.min(u, 1 - u);
            const goldBand = smooth(clamp((0.018 - Math.abs(borderDist - 0.09)) / 0.011, 0, 1))
                           + smooth(clamp((0.012 - Math.abs(borderDist - 0.145)) / 0.008, 0, 1)) * 0.72;
            const edgeTrim = clamp(goldBand, 0, 1);

            // Deep weathered burgundy wool
            let r = 0.28 + weave * 0.05 - dirt * 0.08;
            let g = 0.038 + weave * 0.010 - dirt * 0.015;
            let b = 0.045 + weave * 0.012 - dirt * 0.015;

            r = lerp(r, 0.42, brocade * 0.36);
            g = lerp(g, 0.10, brocade * 0.36);
            b = lerp(b, 0.06, brocade * 0.36);

            // Antique-gold Gothic border
            r = lerp(r, 0.62 - dirt * 0.16, edgeTrim);
            g = lerp(g, 0.46 - dirt * 0.13, edgeTrim);
            b = lerp(b, 0.18 - dirt * 0.05, edgeTrim);

            // Scuffed soot trail & dried dark bloodstains
            r *= 1.0 - sootCenter * 0.38; g *= 1.0 - sootCenter * 0.42; b *= 1.0 - sootCenter * 0.42;
            r = lerp(r, 0.12, stain * 0.52);
            g = lerp(g, 0.02, stain * 0.58);
            b = lerp(b, 0.02, stain * 0.58);

            const h = 0.36 + weave * 0.24 + brocade * 0.14 + edgeTrim * 0.22;
            const ao = clamp(0.60 + weave * 0.25 + edgeTrim * 0.15 - sootCenter * 0.12, 0.42, 1.0);
            const rough = clamp(0.84 + (1.0 - weave) * 0.10 - edgeTrim * 0.22, 0.55, 0.96);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, stain * 0.12);
          }
        }
      }
    },

    cathedral_wall: {
      size: ENV_SIZE,
      normalStrength: 1.9,
      roughness: 0.78,
      metallic: 0.03,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const sl = irregularSlabPattern(u, v, 7, 4, 0.013, 353);
            const grit = fbmPeriodic(u, v, 24, 24, 4, 379);
            const streak = fbmPeriodic(u, v * 0.22, 14, 4, 3, 397);
            const baseGrime = smooth(clamp((v - 0.55) / 0.45, 0, 1)) * 0.35;
            const moss = smooth(clamp((v - 0.62) / 0.35, 0, 1)) * smooth(clamp((streak - 0.44) / 0.26, 0, 1)) * 0.45;

            // Carved horizontal stringcourse bands
            const band = smooth(clamp((0.026 - Math.abs(v - 0.16)) / 0.018, 0, 1))
                       + smooth(clamp((0.034 - Math.abs(v - 0.85)) / 0.022, 0, 1));
            const bMask = clamp(band, 0, 1);

            let r = 0.06 + grit * 0.025;
            let g = 0.068 + grit * 0.028;
            let b = 0.092 + grit * 0.034;

            const tone = 0.19 + sl.id * 0.09 + grit * 0.065 - streak * 0.065;
            r = lerp(r, tone * 0.86 * (0.70 + sl.bevel * 0.32), sl.inside);
            g = lerp(g, tone * 0.92 * (0.70 + sl.bevel * 0.32), sl.inside);
            b = lerp(b, tone * 1.10 * (0.70 + sl.bevel * 0.32), sl.inside);

            // Molded band highlights
            r = lerp(r, 0.28 + grit * 0.04, bMask * 0.68);
            g = lerp(g, 0.30 + grit * 0.04, bMask * 0.68);
            b = lerp(b, 0.36 + grit * 0.05, bMask * 0.68);

            // Subtle base moss & moisture streak darkening
            r = lerp(r, 0.075, moss);
            g = lerp(g, 0.135, moss);
            b = lerp(b, 0.090, moss);
            r *= 1 - baseGrime; g *= 1 - baseGrime * 0.92; b *= 1 - baseGrime * 0.85;

            const h = clamp(lerp(0.06, 0.50 + sl.bevel * 0.30 + grit * 0.12, sl.inside) + bMask * 0.24, 0, 1);
            const ao = clamp(lerp(0.20, 0.82 + sl.bevel * 0.18 - baseGrime * 0.28, sl.inside), 0.16, 1.0);
            const rough = clamp(0.76 - baseGrime * 0.32 + (1 - sl.inside) * 0.12, 0.48, 0.94);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, baseGrime * 0.55);
          }
        }
      }
    },

    catacomb_floor: {
      size: ENV_SIZE,
      normalStrength: 1.7,
      roughness: 0.76,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const sl = irregularSlabPattern(u, v, 5, 4, 0.015, 419);
            const grit = fbmPeriodic(u, v, 22, 22, 4, 431);
            const rot = fbmPeriodic(u, v, 6, 6, 3, 449);
            const moss = smooth(clamp((rot - 0.50) / 0.24, 0, 1));

            let r = 0.06 + grit * 0.03;
            let g = 0.085 + grit * 0.038;
            let b = 0.072 + grit * 0.032;

            const boneTone = 0.19 + sl.id * 0.085 + grit * 0.065;
            r = lerp(r, boneTone * 0.94 * (0.72 + sl.bevel * 0.30), sl.inside);
            g = lerp(g, boneTone * 1.00 * (0.72 + sl.bevel * 0.30), sl.inside);
            b = lerp(b, boneTone * 0.86 * (0.72 + sl.bevel * 0.30), sl.inside);

            // Eerie damp moss-teal creeping across crypt floor
            r = lerp(r, 0.075, moss * 0.52);
            g = lerp(g, 0.21, moss * 0.52);
            b = lerp(b, 0.155, moss * 0.52);

            const h = lerp(0.11, 0.52 + sl.bevel * 0.28 + grit * 0.14, sl.inside);
            setPixel(buf, x, y, r, g, b, h);
          }
        }
      }
    },

    catacomb_wall: {
      normalStrength: 1.9,
      roughness: 0.82,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const br = brickPattern(u, v, 4, 5, 0.015, 487, true);
            const grit = fbmPeriodic(u, v, 16, 16, 4, 503);
            const moss = smooth(clamp((fbmPeriodic(u, v, 6, 6, 3, 521) - 0.5) / 0.22, 0, 1));

            // Ossuary bone band midway up wall
            const boneRow = smooth(clamp((0.08 - Math.abs(v - 0.5)) / 0.04, 0, 1));
            const skullBump = smooth(clamp((Math.sin(u * Math.PI * 16) * 0.5 + 0.5) * boneRow, 0, 1));

            let r = 0.08 + grit * 0.03;
            let g = 0.12 + grit * 0.04;
            let b = 0.10 + grit * 0.03;

            const tone = 0.20 + br.id * 0.10 + grit * 0.08;
            r = lerp(r, tone * 0.85 * (0.76 + br.bevel * 0.28), br.inside);
            g = lerp(g, tone * 0.96 * (0.76 + br.bevel * 0.28), br.inside);
            b = lerp(b, tone * 0.86 * (0.76 + br.bevel * 0.28), br.inside);

            // Embedded bone accents
            r = lerp(r, 0.54 + grit * 0.08, skullBump * 0.65);
            g = lerp(g, 0.50 + grit * 0.08, skullBump * 0.65);
            b = lerp(b, 0.38 + grit * 0.06, skullBump * 0.65);

            // Emerald-teal crypt lichen
            r = lerp(r, 0.09, moss * 0.45);
            g = lerp(g, 0.26, moss * 0.45);
            b = lerp(b, 0.19, moss * 0.45);

            const h = lerp(0.16, 0.48 + br.bevel * 0.28 + grit * 0.12, br.inside) + skullBump * 0.22;
            setPixel(buf, x, y, r, g, b, h);
          }
        }
      }
    },

    obsidian_floor: {
      size: ENV_SIZE,
      normalStrength: 1.8,
      roughness: 0.88,
      metallic: 0.02,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            // Ref 2: weathered pale ash-grey fractured stone causeway (0.24-0.36 neutral cool slate-ash!)
            const warpU = (u + (fbmPeriodic(u, v, 8, 8, 3, 541) - 0.5) * 0.032 + 1) % 1;
            const warpV = (v + (fbmPeriodic(u, v, 8, 8, 3, 563) - 0.5) * 0.032 + 1) % 1;
            const vor = voronoiPeriodic(warpU, warpV, 6, 577);
            const fbmCrack = Math.abs(fbmPeriodic(u, v, 11, 11, 4, 607) - 0.5);
            const crev = clamp(
              smooth(clamp((0.034 - vor.edge) / 0.026, 0, 1)) * 0.92 +
              smooth(clamp((0.013 - fbmCrack) / 0.012, 0, 1)) * 0.78,
              0, 1
            );
            const grit = fbmPeriodic(u, v, 36, 36, 4, 593);
            const speck = noisePeriodic(u, v, 140, 140, 617);
            const ash = smooth(clamp((fbmPeriodic(u, v, 6, 6, 3, 601) - 0.42) / 0.32, 0, 1));

            // Pale cool ash-slate stone (0.24 - 0.36)
            const base = 0.24 + vor.id * 0.075 + grit * 0.048 + (speck > 0.95 ? 0.035 : 0);
            let r = base * 0.95;
            let g = base * 0.96;
            let b = base * 1.02;

            // Subtle lighter volcanic ash dust
            r = lerp(r, 0.36, ash * 0.22);
            g = lerp(g, 0.36, ash * 0.22);
            b = lerp(b, 0.38, ash * 0.22);

            // Sharp jagged dark tectonic fracture cracks (orm.r = 0.14, orm.b = 0.08)
            r = lerp(r, 0.042, crev * 0.92);
            g = lerp(g, 0.040, crev * 0.92);
            b = lerp(b, 0.046, crev * 0.92);

            const h = lerp(0.68 + grit * 0.14 + vor.id * 0.08, 0.08, crev);
            const ao = clamp(lerp(0.90 + grit * 0.10, 0.14, crev), 0.14, 1.0);
            const rough = clamp(0.82 + ash * 0.08 + crev * 0.06, 0.80, 0.94);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    obsidian_wall: {
      size: ENV_SIZE,
      normalStrength: 2.0,
      roughness: 0.68,
      metallic: 0.09,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const sl = irregularSlabPattern(u, v, 6, 3, 0.015, 619);
            const grit = fbmPeriodic(u, v, 24, 24, 4, 631);
            const streak = fbmPeriodic(u, v * 0.25, 14, 4, 3, 643);
            const baseGrime = smooth(clamp((v - 0.58) / 0.42, 0, 1)) * 0.32;
            const veinN = Math.abs(fbmPeriodic(u, v, 7, 7, 4, 647) - 0.5);
            const ember = smooth(clamp((0.012 - veinN) / 0.011, 0, 1))
                        * smooth(clamp((fbmPeriodic(u, v, 4, 4, 2, 659) - 0.62) / 0.16, 0, 1))
                        * smooth(clamp((v - 0.42) / 0.55, 0, 1));

            let r = 0.048 + grit * 0.022;
            let g = 0.044 + grit * 0.020;
            let b = 0.048 + grit * 0.022;

            const tone = 0.11 + sl.id * 0.065 + grit * 0.05 - streak * 0.045;
            r = lerp(r, tone * 1.04 * (0.70 + sl.bevel * 0.34), sl.inside);
            g = lerp(g, tone * 0.97 * (0.70 + sl.bevel * 0.34), sl.inside);
            b = lerp(b, tone * 1.00 * (0.70 + sl.bevel * 0.34), sl.inside);

            r *= 1 - baseGrime; g *= 1 - baseGrime; b *= 1 - baseGrime;

            // Subtle lower ember micro-fissures only
            r = lerp(r, 0.95, ember * 0.72);
            g = lerp(g, 0.30, ember * 0.64);
            b = lerp(b, 0.04, ember * 0.55);

            const h = clamp(lerp(0.06, 0.54 + sl.bevel * 0.30 + grit * 0.14, sl.inside) - ember * 0.18, 0.04, 1.0);
            const ao = clamp(lerp(0.20, 0.82 + sl.bevel * 0.18 - baseGrime * 0.22, sl.inside), 0.16, 1.0);
            const rough = clamp(0.68 - (sl.bevel > 0.7 ? 0.10 : 0) + baseGrime * 0.12, 0.42, 0.92);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, baseGrime * 0.2);
          }
        }
      }
    },

    wood_planks: {
      normalStrength: 1.3,
      roughness: 0.78,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const numPlanks = 6;
            const pPos = v * numPlanks;
            const pId = Math.floor(pPos);
            const pFrac = pPos - pId;
            const seam = smooth(clamp(Math.min(pFrac, 1 - pFrac) / 0.045, 0, 1));
            const rand = hash2(0, pId, 701);

            // Flowing wood grain
            const grainWave = fbmPeriodic(u, v + rand * 0.7, 3, 24, 3, 719 + pId * 13);
            const rings = Math.sin((v * 42 + grainWave * 9.5 + rand * 12) * Math.PI) * 0.5 + 0.5;
            const micro = noisePeriodic(u, v, 64, 16, 733);

            // Iron nail heads near plank ends
            const nailU = Math.min(Math.abs(u - 0.08), Math.abs(u - 0.92));
            const nailV = Math.min(Math.abs(pFrac - 0.25), Math.abs(pFrac - 0.75));
            const nail = smooth(clamp((0.018 - Math.hypot(nailU, nailV / numPlanks)) / 0.008, 0, 1));

            let r = (0.28 + rand * 0.09 + rings * 0.07 + micro * 0.03) * (0.45 + seam * 0.55);
            let g = (0.17 + rand * 0.05 + rings * 0.04 + micro * 0.02) * (0.45 + seam * 0.55);
            let b = (0.09 + rand * 0.03 + rings * 0.02 + micro * 0.01) * (0.45 + seam * 0.55);

            r = lerp(r, 0.14, nail);
            g = lerp(g, 0.14, nail);
            b = lerp(b, 0.16, nail);

            const h = seam * (0.50 + rings * 0.18 + micro * 0.08) + nail * 0.22;
            setPixel(buf, x, y, r, g, b, h);
          }
        }
      }
    },

    metal_dark: {
      size: SIZE,
      normalStrength: 1.2,
      roughness: 0.30,
      metallic: 0.92,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const vor = voronoiPeriodic(u, v, 14, 757);
            const brush = noisePeriodic(u, v, 8, 128, 769);
            const scratch = smooth(clamp((noisePeriodic((u + v * 0.4) % 1, v, 96, 12, 773) - 0.86) / 0.10, 0, 1));
            const patina = fbmPeriodic(u, v, 8, 8, 3, 787);
            const hammer = smooth(clamp(1.0 - vor.d1 * 1.55, 0, 1));

            // Polished forged gunmetal steel (albedo ~0.36-0.52 with crisp brushed micro-highlights!)
            const tone = 0.36 + hammer * 0.10 + brush * 0.06 + scratch * 0.10 - patina * 0.05;
            const r = clamp(tone * 0.96, 0.24, 0.60);
            const g = clamp(tone * 0.99, 0.25, 0.62);
            const b = clamp(tone * 1.07, 0.28, 0.66);
            const h = 0.42 + hammer * 0.32 + brush * 0.10 - scratch * 0.12;
            const ao = clamp(0.68 + hammer * 0.28 - patina * 0.12, 0.45, 1.0);
            const rough = clamp(0.20 + patina * 0.22 - scratch * 0.08 + (1.0 - hammer) * 0.06, 0.18, 0.46);
            setPixel(buf, x, y, r, g, b, h);
            setORM(buf, x, y, ao, rough, h, 0.0);
          }
        }
      }
    },

    gold_trim: {
      normalStrength: 1.1,
      roughness: 0.28,
      metallic: 0.94,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const hammer = fbmPeriodic(u, v, 12, 12, 3, 811);
            const scroll = Math.sin(u * Math.PI * 16) * Math.sin(v * Math.PI * 8) * 0.5 + 0.5;
            const r = 0.80 + hammer * 0.14 - (1 - scroll) * 0.12;
            const g = 0.62 + hammer * 0.12 - (1 - scroll) * 0.14;
            const b = 0.24 + hammer * 0.06 - (1 - scroll) * 0.08;
            const h = 0.45 + hammer * 0.25 + scroll * 0.18;
            setPixel(buf, x, y, r, g, b, h);
          }
        }
      }
    },

    cloth: {
      normalStrength: 1.1,
      roughness: 0.88,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const diag = Math.sin((u + v) * Math.PI * 96) * 0.5 + 0.5;
            const cross = Math.sin((u - v) * Math.PI * 96) * 0.5 + 0.5;
            const weave = diag * 0.6 + cross * 0.4;
            const fold = fbmPeriodic(u, v, 4, 4, 3, 839);
            const shade = 0.68 + weave * 0.18 + fold * 0.16;
            setPixel(buf, x, y, shade, shade, shade, 0.35 + weave * 0.25 + fold * 0.25);
          }
        }
      }
    },

    bone: {
      normalStrength: 1.3,
      roughness: 0.72,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          const v = y / s;
          for (let x = 0; x < s; x++) {
            const u = x / s;
            const grain = fbmPeriodic(u, v, 10, 10, 4, 863);
            const pores = noisePeriodic(u, v, 48, 48, 877);
            const crackN = Math.abs(fbmPeriodic(u, v, 7, 7, 3, 887) - 0.5);
            const crack = smooth(clamp((0.02 - crackN) / 0.02, 0, 1));
            const shade = 0.66 + grain * 0.20 - pores * 0.07 - crack * 0.34;
            const r = shade * 1.02;
            const g = shade * 0.96;
            const b = shade * 0.80;
            setPixel(buf, x, y, r, g, b, 0.52 + grain * 0.24 - pores * 0.10 - crack * 0.3);
          }
        }
      }
    },

    white: {
      normalStrength: 0.0,
      roughness: 0.5,
      metallic: 0.0,
      gen(buf) {
        const s = buf.size;
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            setPixel(buf, x, y, 1, 1, 1, 0.5);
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
      return cache[name] || cache.white;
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
