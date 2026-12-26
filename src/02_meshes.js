// ============================================================================
// SANCTUM OF ASH - Procedural 3D Indexed Mesh Library (WebGL2 VAOs)
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  // --------------------------------------------------------------------------
  // Geometry Builder (a_pos loc 0, a_norm loc 1, a_uv loc 2)
  // --------------------------------------------------------------------------
  class GeomBuilder {
    constructor() {
      this.pos = [];
      this.norm = [];
      this.uv = [];
      this.idx = [];
    }

    vertCount() {
      return this.pos.length / 3;
    }

    addVert(x, y, z, nx, ny, nz, u, v) {
      this.pos.push(x, y, z);
      const len = Math.hypot(nx, ny, nz) || 1;
      this.norm.push(nx / len, ny / len, nz / len);
      this.uv.push(u, v);
      return (this.pos.length / 3) - 1;
    }

    addTri(a, b, c) {
      this.idx.push(a, b, c);
    }

    addQuad(a, b, c, d) {
      this.idx.push(a, b, c, a, c, d);
    }

    addFace(p0, p1, p2, p3, u0, v0, u1, v1) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const ua = u0 === undefined ? 0 : u0;
      const va = v0 === undefined ? 0 : v0;
      const ub = u1 === undefined ? 1 : u1;
      const vb = v1 === undefined ? 1 : v1;
      const a = this.addVert(p0[0], p0[1], p0[2], nx, ny, nz, ua, va);
      const b = this.addVert(p1[0], p1[1], p1[2], nx, ny, nz, ub, va);
      const c = this.addVert(p2[0], p2[1], p2[2], nx, ny, nz, ub, vb);
      const d = this.addVert(p3[0], p3[1], p3[2], nx, ny, nz, ua, vb);
      this.addQuad(a, b, c, d);
    }

    addTriFace(p0, p1, p2, u0, v0, u1, v1, u2, v2) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const a = this.addVert(p0[0], p0[1], p0[2], nx, ny, nz, u0 || 0, v0 || 0);
      const b = this.addVert(p1[0], p1[1], p1[2], nx, ny, nz, u1 === undefined ? 1 : u1, v1 || 0);
      const c = this.addVert(p2[0], p2[1], p2[2], nx, ny, nz, u2 === undefined ? 0.5 : u2, v2 === undefined ? 1 : v2);
      this.addTri(a, b, c);
    }

    // Apply transform to vertices added since startVert
    transformSince(startVert, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
      const cx = Math.cos(rx || 0), sxr = Math.sin(rx || 0);
      const cy = Math.cos(ry || 0), syr = Math.sin(ry || 0);
      const cz = Math.cos(rz || 0), szr = Math.sin(rz || 0);
      const msx = sx === undefined ? 1 : sx;
      const msy = sy === undefined ? 1 : sy;
      const msz = sz === undefined ? 1 : sz;

      // Y * X * Z rotation matrix
      const m00 = cy * cz + syr * sxr * szr;
      const m01 = -cy * szr + syr * sxr * cz;
      const m02 = syr * cx;
      const m10 = cx * szr;
      const m11 = cx * cz;
      const m12 = -sxr;
      const m20 = -syr * cz + cy * sxr * szr;
      const m21 = syr * szr + cy * sxr * cz;
      const m22 = cy * cx;

      const count = this.vertCount();
      for (let i = startVert; i < count; i++) {
        const k = i * 3;
        const px = this.pos[k] * msx;
        const py = this.pos[k + 1] * msy;
        const pz = this.pos[k + 2] * msz;
        this.pos[k]     = m00 * px + m01 * py + m02 * pz + (tx || 0);
        this.pos[k + 1] = m10 * px + m11 * py + m12 * pz + (ty || 0);
        this.pos[k + 2] = m20 * px + m21 * py + m22 * pz + (tz || 0);

        const nx = this.norm[k] / (msx || 1);
        const ny = this.norm[k + 1] / (msy || 1);
        const nz = this.norm[k + 2] / (msz || 1);
        let rnx = m00 * nx + m01 * ny + m02 * nz;
        let rny = m10 * nx + m11 * ny + m12 * nz;
        let rnz = m20 * nx + m21 * ny + m22 * nz;
        const len = Math.hypot(rnx, rny, rnz) || 1;
        this.norm[k]     = rnx / len;
        this.norm[k + 1] = rny / len;
        this.norm[k + 2] = rnz / len;
      }
    }

    // Add axis-aligned box with optional taper on top face
    addBox(cx, cy, cz, sx, sy, sz, uvScale, txTop, tzTop) {
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const thX = hx * (txTop === undefined ? 1 : txTop);
      const thZ = hz * (tzTop === undefined ? 1 : tzTop);
      const us = uvScale || 1;

      const b0 = [cx - hx, cy - hy, cz + hz];
      const b1 = [cx + hx, cy - hy, cz + hz];
      const b2 = [cx + hx, cy - hy, cz - hz];
      const b3 = [cx - hx, cy - hy, cz - hz];
      const t0 = [cx - thX, cy + hy, cz + thZ];
      const t1 = [cx + thX, cy + hy, cz + thZ];
      const t2 = [cx + thX, cy + hy, cz - thZ];
      const t3 = [cx - thX, cy + hy, cz - thZ];

      this.addFace(b0, b1, t1, t0, 0, 0, sx * us, sy * us); // Front +Z
      this.addFace(b2, b3, t3, t2, 0, 0, sx * us, sy * us); // Back -Z
      this.addFace(b1, b2, t2, t1, 0, 0, sz * us, sy * us); // Right +X
      this.addFace(b3, b0, t0, t3, 0, 0, sz * us, sy * us); // Left -X
      this.addFace(t0, t1, t2, t3, 0, 0, sx * us, sz * us); // Top +Y
      this.addFace(b3, b2, b1, b0, 0, 0, sx * us, sz * us); // Bottom -Y
    }

    addRotBox(tx, ty, tz, sx, sy, sz, rx, ry, rz, uvScale, txTop, tzTop) {
      const s = this.vertCount();
      this.addBox(0, 0, 0, sx, sy, sz, uvScale, txTop, tzTop);
      this.transformSince(s, tx, ty, tz, rx, ry, rz, 1, 1, 1);
    }

    addCylinder(cx, cy, cz, rBot, rTop, h, segs, capped, fluting, fluteAmp, uvScale) {
      const hy = h * 0.5;
      const us = uvScale || 1;
      const base = this.vertCount();
      const rings = 2;

      for (let ry = 0; ry < rings; ry++) {
        const y = cy + (ry === 0 ? -hy : hy);
        const radBase = ry === 0 ? rBot : rTop;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const flute = fluting ? Math.cos(a * fluting) * (fluteAmp || 0.08) : 0;
          const rad = Math.max(0.001, radBase + flute);
          const nx = Math.cos(a);
          const nz = Math.sin(a);
          const slope = (rBot - rTop) / (h || 1);
          this.addVert(cx + nx * rad, y, cz + nz * rad, nx, slope, nz, u * Math.max(1, Math.round(rBot * 6 * us)), ry * h * us);
        }
      }

      const stride = segs + 1;
      for (let i = 0; i < segs; i++) {
        const a = base + i;
        const b = a + 1;
        const c = base + stride + i + 1;
        const d = base + stride + i;
        this.addQuad(a, d, c, b);
      }

      if (capped !== false) {
        if (rTop > 0.001) {
          const tc = this.addVert(cx, cy + hy, cz, 0, 1, 0, 0.5, 0.5);
          const ringStart = this.vertCount();
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const fl = fluting ? Math.cos(a * fluting) * (fluteAmp || 0.08) : 0;
            const r = Math.max(0.001, rTop + fl);
            this.addVert(cx + Math.cos(a) * r, cy + hy, cz + Math.sin(a) * r, 0, 1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
          }
          for (let i = 0; i < segs; i++) {
            this.addTri(tc, ringStart + i + 1, ringStart + i);
          }
        }
        if (rBot > 0.001) {
          const bc = this.addVert(cx, cy - hy, cz, 0, -1, 0, 0.5, 0.5);
          const ringStart = this.vertCount();
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const fl = fluting ? Math.cos(a * fluting) * (fluteAmp || 0.08) : 0;
            const r = Math.max(0.001, rBot + fl);
            this.addVert(cx + Math.cos(a) * r, cy - hy, cz + Math.sin(a) * r, 0, -1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
          }
          for (let i = 0; i < segs; i++) {
            this.addTri(bc, ringStart + i, ringStart + i + 1);
          }
        }
      }
    }

    addLathe(profile, segs, uvScale) {
      // profile = [[radius, y], ...] from bottom to top
      const us = uvScale || 1;
      const base = this.vertCount();
      const rows = profile.length;
      for (let r = 0; r < rows; r++) {
        const [rad, y] = profile[r];
        const prev = profile[Math.max(0, r - 1)];
        const next = profile[Math.min(rows - 1, r + 1)];
        const dr = next[0] - prev[0];
        const dy = next[1] - prev[1];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          // Outward normal perpendicular to tangent (dr, dy)
          const nx = ca * dy;
          const ny = -dr;
          const nz = sa * dy;
          this.addVert(ca * rad, y, sa * rad, nx, ny, nz, u * us, (r / (rows - 1)) * us);
        }
      }
      const stride = segs + 1;
      for (let r = 0; r < rows - 1; r++) {
        for (let i = 0; i < segs; i++) {
          const a = base + r * stride + i;
          const b = a + 1;
          const c = base + (r + 1) * stride + i + 1;
          const d = base + (r + 1) * stride + i;
          this.addQuad(a, d, c, b);
        }
      }
    }

    addSphere(cx, cy, cz, rx, ry, rz, segs, rings, wobbleFn) {
      const base = this.vertCount();
      for (let j = 0; j <= rings; j++) {
        const v = j / rings;
        const phi = v * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const th = u * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          let dx = sp * ct, dy = cp, dz = sp * st;
          let m = 1;
          if (wobbleFn) m = wobbleFn(dx, dy, dz, u, v);
          this.addVert(cx + dx * rx * m, cy + dy * ry * m, cz + dz * rz * m, dx / rx, dy / ry, dz / rz, u, v);
        }
      }
      const stride = segs + 1;
      for (let j = 0; j < rings; j++) {
        for (let i = 0; i < segs; i++) {
          const a = base + j * stride + i;
          const b = a + 1;
          const c = base + (j + 1) * stride + i + 1;
          const d = base + (j + 1) * stride + i;
          this.addQuad(a, b, c, d);
        }
      }
    }

    addTorus(cx, cy, cz, majorR, minorR, majorSegs, minorSegs) {
      const base = this.vertCount();
      for (let i = 0; i <= majorSegs; i++) {
        const u = i / majorSegs;
        const th = u * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        for (let j = 0; j <= minorSegs; j++) {
          const v = j / minorSegs;
          const ph = v * Math.PI * 2;
          const cp = Math.cos(ph), sp = Math.sin(ph);
          const rr = majorR + minorR * cp;
          this.addVert(
            cx + rr * ct,
            cy + rr * st,
            cz + minorR * sp,
            cp * ct,
            cp * st,
            sp,
            u * 3,
            v
          );
        }
      }
      const stride = minorSegs + 1;
      for (let i = 0; i < majorSegs; i++) {
        for (let j = 0; j < minorSegs; j++) {
          const a = base + i * stride + j;
          const b = base + (i + 1) * stride + j;
          const c = base + (i + 1) * stride + j + 1;
          const d = a + 1;
          this.addQuad(a, b, c, d);
        }
      }
    }

    // Loft smooth high-segment anatomical surface along ring cross-sections
    // rings = [{ y, rx, rz, ox, oz, squashFn }, ...] from bottom to top
    addLoft(rings, segs, uvScale) {
      if (rings.length < 2) return;
      const us = uvScale || 1;
      const base = this.vertCount();
      const rows = rings.length;
      for (let r = 0; r < rows; r++) {
        const rg = rings[r];
        const prev = rings[Math.max(0, r - 1)];
        const next = rings[Math.min(rows - 1, r + 1)];
        const dy = next.y - prev.y || 1e-4;
        const dr = ((next.rx + next.rz) - (prev.rx + prev.rz)) * 0.5;
        const ox = rg.ox || 0, oz = rg.oz || 0;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const m = rg.mod ? rg.mod(a, r / (rows - 1)) : 1.0;
          const px = ox + ca * rg.rx * m;
          const pz = oz + sa * rg.rz * m;
          const nx = ca * dy / Math.max(rg.rx, 0.01);
          const ny = -dr * 0.65;
          const nz = sa * dy / Math.max(rg.rz, 0.01);
          this.addVert(px, rg.y, pz, nx, ny, nz, u * us, (r / (rows - 1)) * us);
        }
      }
      const stride = segs + 1;
      for (let r = 0; r < rows - 1; r++) {
        for (let i = 0; i < segs; i++) {
          const a = base + r * stride + i;
          const b = a + 1;
          const c = base + (r + 1) * stride + i + 1;
          const d = base + (r + 1) * stride + i;
          this.addQuad(a, d, c, b);
        }
      }
    }

    // Deterministic 3D FBM displaced boulder / rounded river fieldstone
    addDisplacedRock(cx, cy, cz, rx, ry, rz, segs, rings, seed, sharp) {
      const s = seed || 1;
      const sh = sharp || 0;
      const dFn = (dx, dy, dz) => {
        const f1 = Math.sin(dx * 3.7 + s * 1.9) * Math.cos(dy * 4.1 - dz * 3.3 + s * 0.7);
        const f2 = Math.sin(dz * 7.2 + dx * 5.8 + s * 3.1) * Math.sin(dy * 6.5 - s * 1.3);
        const f3 = Math.cos(dx * 11.3 - dz * 9.7 + dy * 8.1 + s * 5.7);
        let disp = f1 * 0.19 + f2 * 0.10 + f3 * 0.04;
        if (sh > 0) disp = Math.sign(disp) * Math.pow(Math.abs(disp), 0.78) * (1.0 + sh * 0.25);
        return Math.max(0.58, (dy < -0.55 ? 0.78 : 1.0) + disp);
      };
      this.addSphere(cx, cy, cz, rx, ry, rz, segs || 10, rings || 7, dFn);
    }

    // Swept circular tube along array of [x, y, z, radius] points
    addTube(pts, segs) {
      if (pts.length < 2) return;
      const base = this.vertCount();
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const prev = pts[Math.max(0, k - 1)];
        const next = pts[Math.min(pts.length - 1, k + 1)];
        let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;

        // Orthonormal basis (N, B)
        let ux = 0, uy = 1, uz = 0;
        if (Math.abs(ty) > 0.9) { ux = 0; uy = 0; uz = 1; }
        let nx = uy * tz - uz * ty;
        let ny = uz * tx - ux * tz;
        let nz = ux * ty - uy * tx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const bx = ty * nz - tz * ny;
        const by = tz * nx - tx * nz;
        const bz = tx * ny - ty * nx;

        const rad = p[3];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const dx = nx * ca + bx * sa;
          const dy = ny * ca + by * sa;
          const dz = nz * ca + bz * sa;
          this.addVert(p[0] + dx * rad, p[1] + dy * rad, p[2] + dz * rad, dx, dy, dz, u, k / (pts.length - 1));
        }
      }
      const stride = segs + 1;
      for (let k = 0; k < pts.length - 1; k++) {
        for (let i = 0; i < segs; i++) {
          const a = base + k * stride + i;
          const b = a + 1;
          const c = base + (k + 1) * stride + i + 1;
          const d = base + (k + 1) * stride + i;
          this.addQuad(a, b, c, d);
        }
      }
    }

    // Diamond-section beveled sword blade pointing along +Y
    addBlade(yStart, len, widthBase, widthMid, thick, tipLen) {
      const yMid = yStart + len * 0.72;
      const yTip = yStart + len + tipLen;
      const bL = [-widthBase * 0.5, yStart, 0], bR = [widthBase * 0.5, yStart, 0];
      const bF = [0, yStart, thick * 0.5], bK = [0, yStart, -thick * 0.5];
      const mL = [-widthMid * 0.5, yMid, 0], mR = [widthMid * 0.5, yMid, 0];
      const mF = [0, yMid, thick * 0.42], mK = [0, yMid, -thick * 0.42];
      const tip = [0, yTip, 0];

      // Lower shaft (4 beveled diamond faces)
      this.addFace(bL, bF, mF, mL, 0, 0, 0.5, 0.7);
      this.addFace(bF, bR, mR, mF, 0.5, 0, 1, 0.7);
      this.addFace(bR, bK, mK, mR, 0, 0, 0.5, 0.7);
      this.addFace(bK, bL, mL, mK, 0.5, 0, 1, 0.7);
      // Tapered sharp tip
      this.addTriFace(mL, mF, tip, 0, 0.7, 0.5, 0.7, 0.5, 1);
      this.addTriFace(mF, mR, tip, 0.5, 0.7, 1, 0.7, 0.5, 1);
      this.addTriFace(mR, mK, tip, 0, 0.7, 0.5, 0.7, 0.5, 1);
      this.addTriFace(mK, mL, tip, 0.5, 0.7, 1, 0.7, 0.5, 1);
    }

    build() {
      const pArr = new Float32Array(this.pos);
      const nArr = new Float32Array(this.norm);
      const uArr = new Float32Array(this.uv);
      const use32 = this.vertCount() > 65535;
      const iArr = use32 ? new Uint32Array(this.idx) : new Uint16Array(this.idx);

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < pArr.length; i += 3) {
        if (pArr[i] < minX) minX = pArr[i];
        if (pArr[i] > maxX) maxX = pArr[i];
        if (pArr[i + 1] < minY) minY = pArr[i + 1];
        if (pArr[i + 1] > maxY) maxY = pArr[i + 1];
        if (pArr[i + 2] < minZ) minZ = pArr[i + 2];
        if (pArr[i + 2] > maxZ) maxZ = pArr[i + 2];
      }
      return {
        positions: pArr,
        normals: nArr,
        uvs: uArr,
        indices: iArr,
        bounds: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }
      };
    }
  }

  function uploadMesh(gl, data) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const vboNorm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboNorm);
    gl.bufferData(gl.ARRAY_BUFFER, data.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const vboUv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboUv);
    gl.bufferData(gl.ARRAY_BUFFER, data.uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return {
      vao,
      count: data.indices.length,
      indexType: data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      vboPos, vboNorm, vboUv, ibo,
      bounds: data.bounds
    };
  }

  function deleteMesh(gl, m) {
    if (!m) return;
    if (m.vao) gl.deleteVertexArray(m.vao);
    if (m.vboPos) gl.deleteBuffer(m.vboPos);
    if (m.vboNorm) gl.deleteBuffer(m.vboNorm);
    if (m.vboUv) gl.deleteBuffer(m.vboUv);
    if (m.ibo) gl.deleteBuffer(m.ibo);
  }

  // --------------------------------------------------------------------------
  // Mesh Recipes
  // --------------------------------------------------------------------------
  const RECIPES = {
    // --- Primitives ---
    cube() {
      const g = new GeomBuilder();
      g.addBox(0, 0, 0, 1, 1, 1, 1);
      return g.build();
    },

    plane() {
      const g = new GeomBuilder();
      g.addFace([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], 0, 0, 1, 1);
      return g.build();
    },

    disc() {
      const g = new GeomBuilder();
      const segs = 32;
      const c = g.addVert(0, 0, 0, 0, 1, 0, 0.5, 0.5);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        g.addVert(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, 0, 1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
      }
      for (let i = 0; i < segs; i++) {
        g.addTri(c, 1 + i + 1, 1 + i);
      }
      return g.build();
    },

    cylinder() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0, 0, 0.5, 0.5, 1, 16, true, 0, 0, 1);
      return g.build();
    },

    sphere() {
      const g = new GeomBuilder();
      g.addSphere(0, 0, 0, 0.5, 0.5, 0.5, 16, 12);
      return g.build();
    },

    beam() {
      // Open-ended tapered vertical cylinder for loot beams (y=0..1)
      const g = new GeomBuilder();
      g.addCylinder(0, 0.5, 0, 0.5, 0.25, 1, 16, false, 0, 0, 1);
      return g.build();
    },

    // --- Architecture & Props ---
    pillar_fluted() {
      const g = new GeomBuilder();
      // Monumental 32-seg 16-flute Gothic pier with octagonal stepped molded plinth & ornate capital
      g.addCylinder(0, 0.18, 0, 0.92, 0.88, 0.36, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.44, 0, 0.76, 0.68, 0.22, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.66, 0, 0.64, 0.50, 0.24, 16, true, 0, 0, 0.8);
      // 32-seg 16-flute carved shaft
      g.addCylinder(0, 2.55, 0, 0.46, 0.40, 3.6, 32, false, 16, 0.042, 0.75);
      // Astragal collar ring + flared Corinthian capital with corner volutes
      g.addCylinder(0, 4.24, 0, 0.48, 0.44, 0.14, 24, true);
      g.addCylinder(0, 4.50, 0, 0.42, 0.64, 0.42, 24, true, 8, 0.038, 0.8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        g.addSphere(Math.cos(a) * 0.56, 4.62, Math.sin(a) * 0.56, 0.16, 0.14, 0.16, 8, 6);
      }
      // Heavy weathered stone abacus (low UV scale 0.25 so cropped foreground caps read as solid stone slab!)
      g.addBox(0, 4.82, 0, 1.36, 0.24, 1.36, 0.25);
      g.addBox(0, 5.00, 0, 1.48, 0.16, 1.48, 0.25);
      return g.build();
    },

    pillar_demon() {
      const g = new GeomBuilder();
      // Volcanic basalt stepped plinth
      g.addCylinder(0, 0.22, 0, 0.90, 0.76, 0.44, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.56, 0, 0.68, 0.56, 0.26, 8, true, 0, 0, 0.8);
      // Buttressed volcanic basalt obelisk with chamfered vertical ribs
      g.addCylinder(0, 2.55, 0, 0.50, 0.36, 3.8, 8, true, 0, 0, 0.75);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const dx = Math.cos(a), dz = Math.sin(a);
        g.addRotBox(dx * 0.44, 1.95, dz * 0.44, 0.18, 2.9, 0.24, 0, -a + Math.PI * 0.5, 0, 0.8, 0.65, 0.55);
      }
      // Collar ring + ridged curved crown horns
      g.addCylinder(0, 4.32, 0, 0.44, 0.58, 0.28, 8, true);
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.32, 4.36, 0, 0.17],
          [s * 0.68, 4.78, 0.08, 0.12],
          [s * 0.88, 5.42, 0.16, 0.068],
          [s * 0.62, 5.96, 0.22, 0.018]
        ], 9);
      }
      g.addCylinder(0, 4.92, 0, 0.26, 0.03, 0.92, 6, true, 0, 0, 1);
      return g.build();
    },

    pillar_bone() {
      const g = new GeomBuilder();
      g.addBox(0, 0.2, 0, 1.24, 0.4, 1.24, 0.8, 0.88, 0.88);
      // Stacked vertebrae drums
      for (let i = 0; i < 6; i++) {
        const y = 0.68 + i * 0.62;
        g.addCylinder(0, y, 0, 0.36, 0.36, 0.46, 10, true, 0, 0, 1);
        g.addCylinder(0, y + 0.28, 0, 0.42, 0.40, 0.14, 10, true, 5, 0.04, 1);
      }
      // Ribbed bone buttresses around base
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const dx = Math.cos(a), dz = Math.sin(a);
        g.addTube([
          [dx * 0.62, 0.2, dz * 0.62, 0.11],
          [dx * 0.52, 0.9, dz * 0.52, 0.08],
          [dx * 0.34, 1.5, dz * 0.34, 0.06]
        ], 6);
      }
      g.addBox(0, 4.46, 0, 1.15, 0.32, 1.15, 0.8);
      return g.build();
    },

    pew() {
      const g = new GeomBuilder();
      // Heavy chamfered oak seat & stretcher rail
      g.addBox(0, 0.46, 0.02, 2.32, 0.10, 0.56, 0.8);
      g.addBox(0, 0.20, -0.06, 2.24, 0.08, 0.12, 0.8);
      // Slanted paneled backrest + carved rail
      g.addRotBox(0, 0.86, -0.22, 2.32, 0.68, 0.085, -0.14, 0, 0, 0.8);
      g.addRotBox(0, 1.23, -0.27, 2.38, 0.10, 0.14, -0.14, 0, 0, 0.8);
      // Pointed-arch carved Gothic end cheeks & trefoil finials
      for (const s of [-1, 1]) {
        g.addBox(s * 1.10, 0.24, 0.02, 0.13, 0.48, 0.64, 1);
        g.addBox(s * 1.10, 0.72, -0.18, 0.13, 0.52, 0.34, 1);
        g.addBox(s * 1.10, 1.06, -0.22, 0.16, 0.24, 0.28, 1, 0.68, 0.68);
        g.addCylinder(s * 1.10, 1.26, -0.22, 0.09, 0.015, 0.26, 6, true);
      }
      return g.build();
    },

    pew_broken() {
      const g = new GeomBuilder();
      // Splintered tilted cathedral pew wreckage
      g.addRotBox(-0.18, 0.34, 0.06, 1.56, 0.09, 0.52, 0.08, 0.06, -0.20, 0.8);
      g.addRotBox(-0.22, 0.72, -0.18, 1.48, 0.62, 0.08, -0.26, 0.08, -0.22, 0.8);
      // Intact left cheek
      g.addRotBox(-0.92, 0.22, 0.02, 0.13, 0.46, 0.62, 0, 0.06, -0.12, 1);
      g.addRotBox(-0.92, 0.68, -0.16, 0.13, 0.48, 0.30, 0, 0.06, -0.12, 1);
      // Fallen splintered right planks lying on flagstones
      g.addRotBox(0.76, 0.05, 0.24, 0.88, 0.07, 0.22, 0.02, 0.42, 0.04, 0.9);
      g.addRotBox(0.68, 0.05, -0.22, 0.72, 0.07, 0.18, 0, -0.58, 0, 0.9);
      g.addRotBox(1.06, 0.12, -0.02, 0.14, 0.22, 0.56, 0.12, 0.24, 1.38, 1);
      return g.build();
    },

    altar() {
      const g = new GeomBuilder();
      // Stepped stone dais
      g.addBox(0, 0.12, 0, 3.2, 0.24, 1.7, 0.6);
      g.addBox(0, 0.64, 0, 2.5, 0.80, 1.18, 0.7);
      // Recessed front panels (pillar strips)
      for (let i = -1; i <= 1; i++) {
        g.addBox(i * 0.82, 0.64, 0.60, 0.18, 0.76, 0.10, 1);
      }
      // Overhanging beveled tabletop
      g.addBox(0, 1.14, 0, 2.78, 0.20, 1.42, 0.65);
      // Side candelabras
      for (const s of [-1, 1]) {
        g.addCylinder(s * 1.0, 1.38, 0, 0.10, 0.05, 0.30, 8, true);
        g.addCylinder(s * 1.0, 1.56, 0, 0.035, 0.035, 0.20, 6, true);
      }
      return g.build();
    },

    forge_dome() {
      const g = new GeomBuilder();
      // Massive rounded cobblestone beehive stone oven (20x12 bumpy masonry dome!)
      g.addCylinder(0, 0.28, -0.08, 1.48, 1.42, 0.56, 16, true, 0, 0, 0.7);
      g.addSphere(0, 1.08, -0.18, 1.36, 1.18, 1.28, 20, 12, (dx, dy, dz) => {
        if (dz > 0.34 && dy < 0.32) return 0.58; // deep recessed arched hearth tunnel facing +Z
        const bump = Math.sin(dx * 11 + dy * 9) * 0.032 + Math.cos(dz * 13 - dy * 7) * 0.028;
        return dy < -0.35 ? 0.88 : 1.0 + bump;
      });
      // 9 individual beveled voussoir arch stones framing the recessed tunnel mouth (+Z)
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const a = t * Math.PI;
        const vx = Math.cos(a) * 0.76;
        const vy = 0.82 + Math.sin(a) * 0.78;
        const rz = a - Math.PI * 0.5;
        g.addRotBox(vx, vy, 0.86, 0.26, 0.32, 0.52, 0, 0, rz, 0.75, 0.86, 0.92);
      }
      // Heavy protruding hearth stone apron ledge
      g.addBox(0, 0.54, 1.14, 1.98, 0.16, 0.60, 0.7);
      // Dark interior soot tunnel backplate
      g.addBox(0, 0.98, 0.18, 1.06, 0.96, 0.12, 1);
      // Tapered stone chimney vent with dark soot crown
      g.addCylinder(0, 2.58, -0.36, 0.58, 0.40, 1.95, 12, true, 0, 0, 0.75);
      g.addCylinder(0, 3.60, -0.36, 0.48, 0.52, 0.24, 12, true, 0, 0, 0.75);
      // Side iron tool rack mounted on right flank
      g.addBox(1.38, 1.12, 0.24, 0.10, 0.72, 0.56, 1);
      g.addBox(1.48, 0.92, 0.08, 0.04, 0.82, 0.04, 1);
      g.addBox(1.48, 0.98, 0.32, 0.05, 0.68, 0.05, 1);
      g.addBox(1.48, 1.30, 0.32, 0.14, 0.08, 0.14, 1);
      return g.build();
    },

    anvil() {
      const g = new GeomBuilder();
      // Oak stump base
      g.addCylinder(0, 0.24, 0, 0.36, 0.32, 0.48, 10, true);
      // Iron anvil foot & waist
      g.addBox(0, 0.54, 0, 0.56, 0.14, 0.34, 1, 0.75, 0.75);
      g.addBox(0, 0.72, 0, 0.34, 0.26, 0.22, 1);
      // Anvil face & horn
      g.addBox(0.06, 0.92, 0, 0.68, 0.18, 0.28, 1);
      const s = g.vertCount();
      g.addCylinder(0, 0, 0, 0.12, 0.02, 0.38, 8, true);
      g.transformSince(s, 0.54, 0.91, 0, 0, 0, -Math.PI * 0.5, 1, 1, 0.9);
      return g.build();
    },

    lean_to() {
      const g = new GeomBuilder();
      // Rough bark-textured timber corner posts with boulder footings
      const postSpecs = [[-1.98, 1.20, 2.48], [1.98, 1.20, 2.48], [-1.98, -1.20, 3.36], [1.98, -1.20, 3.36]];
      for (let k = 0; k < postSpecs.length; k++) {
        const [px, pz, ph] = postSpecs[k];
        g.addDisplacedRock(px, 0.12, pz, 0.24, 0.18, 0.24, 8, 6, 12 + k);
        g.addTube([
          [px, 0.16, pz, 0.14],
          [px + (k % 2 ? -0.04 : 0.04), ph * 0.52, pz + 0.03, 0.12],
          [px, ph + 0.12, pz, 0.11]
        ], 7);
      }
      // Diagonal knee-braces & rough cross-purlins
      for (const sx of [-1, 1]) {
        g.addRotBox(sx * 1.56, 2.18, 1.20, 0.11, 0.88, 0.11, 0, 0, sx * 0.78, 1);
        g.addRotBox(sx * 1.98, 2.46, 0.78, 0.11, 0.88, 0.11, 0.78, 0, 0, 1);
        g.addRotBox(sx * 1.98, 2.98, -0.78, 0.11, 0.88, 0.11, -0.78, 0, 0, 1);
      }
      g.addTube([[-2.25, 2.52, 1.20, 0.10], [0, 2.50, 1.22, 0.11], [2.25, 2.54, 1.20, 0.10]], 7);
      g.addTube([[-2.25, 3.36, -1.20, 0.11], [0, 3.38, -1.22, 0.10], [2.25, 3.35, -1.20, 0.11]], 7);

      // 22 irregular crooked wooden poles/saplings forming rustic stick-thatch workshop roof!
      for (let i = 0; i < 22; i++) {
        const t = i / 21;
        const px = -2.28 + t * 4.56 + Math.sin(i * 4.7) * 0.06;
        const lean = Math.sin(i * 7.3) * 0.08;
        const r = 0.048 + (i % 3) * 0.012;
        const yOff = (i % 2) * 0.035 + Math.cos(i * 5.1) * 0.025;
        const zFront = 1.56 + Math.sin(i * 3.9) * 0.16;
        const zBack = -1.56 + Math.cos(i * 2.7) * 0.14;
        g.addTube([
          [px - lean * 0.5, 3.58 + yOff, zBack, r],
          [px + lean * 0.4, 3.00 + yOff * 0.5, 0.0, r * 1.08],
          [px + lean, 2.40 + yOff, zFront, r * 0.85]
        ], 6);
      }
      // Cross lashing poles across top
      g.addTube([[-2.32, 3.24, -0.52, 0.055], [0, 3.22, -0.50, 0.052], [2.32, 3.25, -0.54, 0.055]], 6);
      g.addTube([[-2.32, 2.78, 0.62, 0.052], [0, 2.76, 0.64, 0.050], [2.32, 2.79, 0.60, 0.052]], 6);
      return g.build();
    },

    barrel() {
      const g = new GeomBuilder();
      g.addLathe([
        [0.01, 0.0],
        [0.31, 0.0],
        [0.37, 0.25],
        [0.40, 0.50],
        [0.37, 0.75],
        [0.31, 0.98],
        [0.01, 0.98]
      ], 14, 1);
      // Iron hoops
      g.addCylinder(0, 0.18, 0, 0.365, 0.378, 0.06, 14, false);
      g.addCylinder(0, 0.80, 0, 0.378, 0.365, 0.06, 14, false);
      return g.build();
    },

    crate() {
      const g = new GeomBuilder();
      g.addBox(0, 0.45, 0, 0.90, 0.90, 0.90, 1);
      // Corner battens
      for (const sx of [-0.42, 0.42]) {
        for (const sz of [-0.42, 0.42]) {
          g.addBox(sx, 0.45, sz, 0.12, 0.94, 0.12, 1);
        }
      }
      // Diagonal brace across front & back
      g.addRotBox(0, 0.45, 0.46, 0.98, 0.10, 0.05, 0, 0, 0.78, 1);
      g.addRotBox(0, 0.45, -0.46, 0.98, 0.10, 0.05, 0, 0, -0.78, 1);
      return g.build();
    },

    urn() {
      const g = new GeomBuilder();
      g.addLathe([
        [0.01, 0.0],
        [0.20, 0.0],
        [0.18, 0.14],
        [0.34, 0.42],
        [0.32, 0.68],
        [0.18, 0.84],
        [0.22, 0.98],
        [0.16, 0.98],
        [0.01, 0.86]
      ], 14, 1);
      return g.build();
    },

    cart() {
      const g = new GeomBuilder();
      // Weathered timber bed & side slat rails
      g.addBox(0, 0.68, 0, 1.54, 0.14, 2.32, 0.7);
      for (const s of [-0.72, 0.72]) {
        g.addBox(s, 0.92, 0, 0.09, 0.10, 2.32, 0.7);
        g.addBox(s, 1.12, 0, 0.09, 0.10, 2.32, 0.7);
        for (const pz of [-0.95, -0.32, 0.32, 0.95]) g.addBox(s, 0.94, pz, 0.10, 0.48, 0.10, 1);
      }
      g.addBox(0, 0.96, -1.12, 1.52, 0.46, 0.10, 0.7);
      // Pull shafts & axle beam
      g.addBox(-0.48, 0.60, 1.68, 0.10, 0.10, 1.24, 1);
      g.addBox(0.48, 0.60, 1.68, 0.10, 0.10, 1.24, 1);
      g.addBox(0, 0.54, -0.10, 1.88, 0.11, 0.11, 1);

      // Lashed horizontal iron-hooped barrel riding in cart bed
      const bar = g.vertCount();
      g.addLathe([[0.01, -0.48], [0.30, -0.48], [0.36, -0.24], [0.39, 0], [0.36, 0.24], [0.30, 0.48], [0.01, 0.48]], 14, 1);
      g.addCylinder(0, -0.26, 0, 0.365, 0.375, 0.06, 14, false);
      g.addCylinder(0, 0.26, 0, 0.375, 0.365, 0.06, 14, false);
      g.transformSince(bar, 0, 1.08, -0.28, 0, 0, Math.PI * 0.5, 1, 1, 1);

      // 2 authentic spoked wheels (hub + 8 radial wooden spokes + 16-seg rim + iron tire)
      for (const s of [-0.90, 0.90]) {
        const ws = g.vertCount();
        g.addTorus(0, 0, 0, 0.48, 0.055, 16, 6);
        g.addCylinder(0, 0, 0, 0.12, 0.12, 0.16, 10, true);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          g.addRotBox(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0, 0.44, 0.048, 0.048, 0, 0, a, 1);
        }
        g.transformSince(ws, s, 0.54, -0.10, 0, Math.PI * 0.5, 0, 1, 1, 1);
      }
      return g.build();
    },

    brazier() {
      const g = new GeomBuilder();
      // Octagonal carved stone pedestal
      g.addCylinder(0, 0.14, 0, 0.44, 0.36, 0.28, 8, true);
      g.addCylinder(0, 0.56, 0, 0.24, 0.20, 0.58, 8, true);
      g.addCylinder(0, 0.90, 0, 0.26, 0.48, 0.18, 8, true);
      // Flared wrought-iron fire bowl
      g.addLathe([
        [0.01, 0.96],
        [0.24, 0.96],
        [0.48, 1.18],
        [0.54, 1.32],
        [0.44, 1.32],
        [0.26, 1.10],
        [0.01, 1.10]
      ], 12, 1);
      // Glowing ember mound inside bowl
      g.addSphere(0, 1.18, 0, 0.36, 0.16, 0.36, 10, 6);
      return g.build();
    },

    torch_stand() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.08, 0, 0.28, 0.22, 0.16, 8, true);
      g.addCylinder(0, 1.05, 0, 0.06, 0.05, 1.9, 8, true);
      // Iron cage basket at top
      g.addCylinder(0, 2.04, 0, 0.10, 0.18, 0.28, 8, true);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        g.addRotBox(Math.cos(a) * 0.16, 2.12, Math.sin(a) * 0.16, 0.03, 0.28, 0.03, 0, -a, 0.15, 1);
      }
      return g.build();
    },

    chest_base() {
      const g = new GeomBuilder();
      g.addBox(0, 0.26, 0, 1.12, 0.52, 0.72, 1);
      // Metal corner straps
      for (const sx of [-0.50, 0.50]) {
        g.addBox(sx, 0.26, 0, 0.10, 0.54, 0.76, 1);
      }
      // Lock plate on front
      g.addBox(0, 0.44, 0.37, 0.18, 0.20, 0.06, 1);
      return g.build();
    },

    chest_lid() {
      // Pivoted along back hinge edge (z = -0.36, y = 0)
      const g = new GeomBuilder();
      g.addBox(0, 0.10, 0.36, 1.14, 0.20, 0.74, 1, 0.96, 0.84);
      g.addBox(0, 0.24, 0.36, 1.10, 0.12, 0.50, 1, 0.96, 0.72);
      for (const sx of [-0.50, 0.50]) {
        g.addBox(sx, 0.14, 0.36, 0.10, 0.28, 0.76, 1, 1.0, 0.82);
      }
      return g.build();
    },

    shrine() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.14, 0, 0.86, 0.72, 0.28, 6, true);
      g.addCylinder(0, 0.42, 0, 0.62, 0.50, 0.32, 6, true);
      // Tall rune-carved monolith obelisk
      g.addCylinder(0, 1.55, 0, 0.38, 0.24, 2.0, 6, true);
      g.addCylinder(0, 2.75, 0, 0.24, 0.02, 0.50, 6, true);
      // Floating crystal ring shoulder prongs
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        g.addRotBox(Math.cos(a) * 0.48, 1.35, Math.sin(a) * 0.48, 0.10, 0.95, 0.10, 0, -a, 0.18, 1);
      }
      return g.build();
    },

    waypoint_pad() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.08, 0, 1.65, 1.54, 0.16, 8, true);
      g.addCylinder(0, 0.20, 0, 1.36, 1.28, 0.10, 8, true);
      return g.build();
    },

    portal_ring() {
      const g = new GeomBuilder();
      // Stepped carved Gothic plinth base
      g.addBox(0, 0.14, 0, 2.68, 0.28, 0.96, 0.65);
      g.addBox(0, 0.34, 0, 2.38, 0.14, 0.80, 0.65);
      // Twin fluted Gothic stone jamb pillars
      for (const s of [-1, 1]) {
        g.addBox(s * 1.02, 0.56, 0, 0.56, 0.32, 0.64, 0.75);
        g.addBox(s * 1.02, 1.56, 0, 0.44, 1.72, 0.50, 0.75);
        g.addBox(s * 1.02, 1.56, 0.24, 0.24, 1.66, 0.12, 0.75);
        g.addBox(s * 1.02, 1.56, -0.24, 0.24, 1.66, 0.12, 0.75);
        g.addBox(s * 1.02, 2.46, 0, 0.56, 0.22, 0.64, 0.75);
      }
      // Pointed Gothic stone voussoir arch & keystone
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        const a = t * Math.PI;
        const px = Math.cos(a) * 1.02;
        const py = 2.48 + Math.sin(a) * 0.92 + (1 - Math.abs(t - 0.5) * 2) * 0.26;
        const rz = a - Math.PI * 0.5;
        g.addRotBox(px, py, 0, 0.38, 0.42, 0.52, 0, 0, rz, 0.75);
      }
      // Prominent carved keystone crown
      g.addBox(0, 3.66, 0, 0.44, 0.56, 0.62, 0.75, 0.72, 0.85);
      return g.build();
    },

    sarcophagus() {
      const g = new GeomBuilder();
      g.addBox(0, 0.36, 0, 1.20, 0.72, 2.35, 0.7);
      // Heavy stepped lid
      g.addBox(0, 0.82, 0, 1.30, 0.20, 2.48, 0.7, 0.88, 0.92);
      g.addBox(0, 0.98, 0, 0.96, 0.14, 2.08, 0.7, 0.82, 0.90);
      // Relief cross on lid
      g.addBox(0, 1.07, -0.15, 0.14, 0.06, 1.32, 1);
      g.addBox(0, 1.07, 0.22, 0.56, 0.06, 0.14, 1);
      return g.build();
    },

    rock() {
      const g = new GeomBuilder();
      g.addSphere(0, 0.42, 0, 0.75, 0.52, 0.65, 9, 7, (dx, dy, dz) => {
        const n = Math.sin(dx * 5.2 + dz * 3.8) * 0.16 + Math.cos(dy * 4.5 - dx * 2.7) * 0.12;
        return dy < -0.35 ? 0.82 : 0.92 + n;
      });
      return g.build();
    },

    tree_dead() {
      const g = new GeomBuilder();
      // Twisted gnarled trunk
      g.addTube([
        [0, 0, 0, 0.34],
        [0.08, 1.1, 0.05, 0.24],
        [-0.08, 2.4, -0.06, 0.18],
        [0.06, 3.6, 0.04, 0.11],
        [0.12, 4.4, 0.08, 0.04]
      ], 7);
      // Exposed roots
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.3;
        g.addTube([
          [Math.cos(a) * 0.18, 0.55, Math.sin(a) * 0.18, 0.12],
          [Math.cos(a) * 0.62, 0.12, Math.sin(a) * 0.62, 0.08],
          [Math.cos(a) * 0.95, 0.02, Math.sin(a) * 0.95, 0.04]
        ], 5);
      }
      // Skeletal bare limbs
      const branches = [
        [[0.02, 2.1, 0, 0.11], [0.75, 2.8, 0.35, 0.07], [1.35, 3.3, 0.55, 0.03]],
        [[-0.05, 2.5, -0.04, 0.10], [-0.82, 3.1, -0.25, 0.06], [-1.30, 3.7, -0.45, 0.025]],
        [[0.02, 3.2, 0.02, 0.08], [-0.42, 4.0, 0.52, 0.045], [-0.65, 4.5, 0.85, 0.02]],
        [[0.05, 3.4, -0.02, 0.07], [0.58, 4.1, -0.48, 0.04], [0.92, 4.55, -0.78, 0.02]]
      ];
      for (const br of branches) g.addTube(br, 5);
      return g.build();
    },

    grass_tuft() {
      const g = new GeomBuilder();
      // Dense 16-blade curved arched grass & wild fern clump with organic spread
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.sin(i * 5.7) * 0.22;
        const h = 0.26 + (i % 4) * 0.085 + (i % 2) * 0.04;
        const rad = 0.04 + (i % 3) * 0.075;
        const dx = Math.cos(a), dz = Math.sin(a);
        const px = -dz, pz = dx;
        const bx = dx * rad, bz = dz * rad;
        const midX = bx + dx * 0.11, midZ = bz + dz * 0.11, midY = h * 0.56;
        const tipX = bx + dx * 0.26, tipZ = bz + dz * 0.26, tipY = h;
        const w0 = 0.052, w1 = 0.032;
        // Double-sided curved 2-segment blade
        g.addFace([bx - px * w0, 0, bz - pz * w0], [bx + px * w0, 0, bz + pz * w0], [midX + px * w1, midY, midZ + pz * w1], [midX - px * w1, midY, midZ - pz * w1], 0, 0, 1, 0.6);
        g.addFace([bx + px * w0, 0, bz + pz * w0], [bx - px * w0, 0, bz - pz * w0], [midX - px * w1, midY, midZ - pz * w1], [midX + px * w1, midY, midZ + pz * w1], 0, 0, 1, 0.6);
        g.addTriFace([midX - px * w1, midY, midZ - pz * w1], [midX + px * w1, midY, midZ + pz * w1], [tipX, tipY, tipZ], 0, 0.6, 1, 0.6, 0.5, 1);
        g.addTriFace([midX + px * w1, midY, midZ + pz * w1], [midX - px * w1, midY, midZ - pz * w1], [tipX, tipY, tipZ], 0, 0.6, 1, 0.6, 0.5, 1);
      }
      return g.build();
    },

    // --- Upgraded Organic Environment Clutter Props ---
    stone_low_wall() {
      const g = new GeomBuilder();
      // Recessed dark mortar core spine
      g.addBox(0, 0.42, 0, 2.18, 0.72, 0.42, 0.6);
      // 34 individually placed, rotated, deformed rounded fieldstone boulders in 3 interlocking courses!
      let idx = 0;
      const courses = [
        { y: 0.16, count: 13, span: 2.30, rx: 0.21, ry: 0.17, rz: 0.24 },
        { y: 0.47, count: 12, span: 2.16, rx: 0.19, ry: 0.16, rz: 0.22 },
        { y: 0.76, count: 9,  span: 1.92, rx: 0.18, ry: 0.14, rz: 0.20 }
      ];
      for (const c of courses) {
        for (let i = 0; i < c.count; i++) {
          const t = c.count > 1 ? i / (c.count - 1) - 0.5 : 0;
          const x = t * c.span + Math.sin(idx * 4.3) * 0.05;
          const z = Math.cos(idx * 3.1) * 0.11;
          const y = c.y + Math.sin(idx * 6.7) * 0.035;
          const s = g.vertCount();
          g.addDisplacedRock(0, 0, 0, c.rx * (0.85 + (idx % 3) * 0.14), c.ry * 1.18 * (0.88 + (idx % 2) * 0.18), c.rz * 1.25 * (0.86 + (idx % 4) * 0.09), 7, 5, 20 + idx * 3.7, 0.1);
          g.transformSince(s, x, y, z, Math.sin(idx * 2.1) * 0.22, Math.cos(idx * 5.3) * 0.6, Math.sin(idx * 3.9) * 0.16, 1, 1, 1);
          idx++;
        }
      }
      return g.build();
    },

    wood_planks_pad() {
      const g = new GeomBuilder();
      // Sub-rails under duckboard
      g.addBox(-0.72, 0.03, 0, 0.14, 0.06, 1.75, 0.8);
      g.addBox(0.72, 0.03, 0, 0.14, 0.06, 1.75, 0.8);
      // Uneven worn duckboard planks laid over mud
      for (let i = 0; i < 6; i++) {
        const z = -0.75 + i * 0.30;
        const ry = ((i % 3) - 1) * 0.03;
        g.addRotBox((i % 2 - 0.5) * 0.06, 0.075, z, 1.92 + (i % 2) * 0.14, 0.055, 0.24, 0, ry, 0, 0.7);
      }
      return g.build();
    },

    woodpile() {
      const g = new GeomBuilder();
      const log = (x, y, z, len, r, ry) => {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, r, r * 0.92, len, 7, true, 0, 0, 1);
        g.transformSince(s, x, y, z, 0, ry || 0, Math.PI * 0.5, 1, 1, 1);
      };
      // Bottom row of 4 split logs
      for (let i = 0; i < 4; i++) log(0, 0.13, -0.42 + i * 0.28, 1.15 + (i % 2) * 0.1, 0.13, (i % 2 - 0.5) * 0.05);
      // Second row of 3 logs
      for (let i = 0; i < 3; i++) log(0, 0.35, -0.28 + i * 0.28, 1.08 + (i % 2) * 0.12, 0.125, (i % 2 - 0.5) * 0.06);
      // Top row of 2 logs
      for (let i = 0; i < 2; i++) log(0, 0.55, -0.14 + i * 0.28, 1.02, 0.12, 0.03 * (i ? 1 : -1));
      // Side retainer stakes
      for (const sz of [-0.62, 0.62]) g.addCylinder(0, 0.36, sz, 0.045, 0.03, 0.74, 5, true);
      return g.build();
    },

    weapon_rack() {
      const g = new GeomBuilder();
      // Timber A-frame base & uprights
      for (const sx of [-0.72, 0.72]) {
        g.addBox(sx, 0.08, 0, 0.12, 0.16, 0.78, 0.8);
        g.addRotBox(sx, 0.74, 0.14, 0.10, 1.38, 0.10, -0.20, 0, 0, 0.8);
        g.addRotBox(sx, 0.74, -0.14, 0.10, 1.38, 0.10, 0.20, 0, 0, 0.8);
      }
      g.addBox(0, 1.34, 0, 1.66, 0.12, 0.14, 0.8);
      g.addBox(0, 0.52, 0, 1.56, 0.10, 0.12, 0.8);
      // Leaning swords & polearm/axe silhouettes
      const s1 = g.vertCount();
      g.addBlade(-0.1, 0.85, 0.09, 0.06, 0.03, 0.18);
      g.addBox(0, -0.1, 0, 0.26, 0.04, 0.06, 1);
      g.transformSince(s1, -0.42, 0.38, 0.14, -0.24, 0.1, 0.06, 1, 1, 1);
      const s2 = g.vertCount();
      g.addBlade(-0.1, 1.05, 0.12, 0.08, 0.04, 0.20);
      g.addBox(0, -0.1, 0, 0.32, 0.05, 0.07, 1);
      g.transformSince(s2, 0.02, 0.34, 0.14, -0.22, -0.05, -0.04, 1, 1, 1);
      g.addRotBox(0.42, 0.88, 0.12, 0.055, 1.35, 0.055, -0.22, 0, 0.08, 1);
      g.addRotBox(0.48, 1.32, 0.06, 0.28, 0.28, 0.04, -0.22, 0, 0.22, 1, 0.78, 0.5);
      return g.build();
    },

    rubble_pile() {
      const g = new GeomBuilder();
      // 12 angular faceted displaced basalt chunks + broken fluted column drum
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.sin(i * 5.1) * 0.3;
        const rad = i < 3 ? 0.18 : 0.38 + (i % 3) * 0.22;
        const sx = 0.16 + (i % 4) * 0.065;
        const sy = 0.11 + (i % 3) * 0.055;
        const sz = 0.15 + ((i + 1) % 4) * 0.06;
        g.addDisplacedRock(Math.cos(a) * rad, sy * 0.75 + (i < 3 ? 0.14 : 0), Math.sin(a) * rad, sx, sy, sz, 7, 5, 70 + i * 4.3, 0.9);
      }
      // Fallen broken column drum resting beside rubble
      const dr = g.vertCount();
      g.addCylinder(0, 0, 0, 0.26, 0.25, 0.68, 12, true, 8, 0.025, 0.8);
      g.transformSince(dr, 0.38, 0.22, -0.22, 0.28, 0.62, Math.PI * 0.48, 1, 1, 1);
      return g.build();
    },

    weapons_debris() {
      const g = new GeomBuilder();
      // Fallen double-headed battleaxe
      const ax = g.vertCount();
      g.addCylinder(0, 0.38, 0, 0.032, 0.036, 1.12, 7, true);
      for (const s of [-1, 1]) g.addRotBox(s * 0.19, 0.76, 0, 0.28, 0.32, 0.04, 0, 0, s * 0.18, 1, 0.8, 0.4);
      g.transformSince(ax, -0.28, 0.06, 0.10, Math.PI * 0.48, 0.68, 0.12, 1, 1, 1);
      // Broken sword half-buried
      const sw = g.vertCount();
      g.addCylinder(0, -0.1, 0, 0.03, 0.03, 0.24, 7, true);
      g.addBox(0, 0.05, 0, 0.30, 0.04, 0.06, 1);
      g.addBlade(0.06, 0.56, 0.095, 0.06, 0.03, 0.12);
      g.transformSince(sw, 0.34, 0.08, -0.06, 1.15, -0.82, 0.25, 1, 1, 1);
      // Splintered kite shield lying flat
      const sh = g.vertCount();
      g.addBox(0, 0.04, 0, 0.52, 0.46, 0.06, 1);
      g.addBox(0, -0.28, 0, 0.38, 0.22, 0.055, 1, 1.32, 1);
      g.addSphere(0, 0.02, 0.045, 0.10, 0.10, 0.06, 8, 5);
      g.transformSince(sh, 0.02, 0.06, 0.30, -1.42, 0.48, 0.12, 1, 1, 1);
      return g.build();
    },

    bones_pile() {
      const g = new GeomBuilder();
      // Scattered weathered skull + femurs + ribs
      const sk = g.vertCount();
      g.addSphere(0, 0.04, -0.02, 0.17, 0.18, 0.18, 9, 7);
      g.addBox(0, -0.10, 0.07, 0.18, 0.10, 0.16, 1, 0.8, 0.85);
      g.transformSince(sk, -0.12, 0.14, 0.08, -0.25, 0.65, 0.18, 1, 1, 1);

      const femur = (x, y, z, ry, len) => {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, 0.032, 0.030, len, 6, true);
        g.addSphere(0, len * 0.5, 0, 0.052, 0.044, 0.044, 6, 4);
        g.addSphere(0, -len * 0.5, 0, 0.050, 0.042, 0.042, 6, 4);
        g.transformSince(s, x, y, z, 0, ry, Math.PI * 0.5, 1, 1, 1);
      };
      femur(0.18, 0.05, 0.22, 0.52, 0.62);
      femur(0.06, 0.05, -0.26, -0.84, 0.54);
      femur(-0.34, 0.05, -0.16, 0.18, 0.48);
      // Curved ribs
      for (let i = 0; i < 3; i++) {
        g.addTube([
          [0.24 + i * 0.10, 0.03, -0.08, 0.02],
          [0.28 + i * 0.10, 0.18, 0.08, 0.018],
          [0.16 + i * 0.10, 0.12, 0.24, 0.016]
        ], 4);
      }
      return g.build();
    },

    bench_work() {
      const g = new GeomBuilder();
      // Sturdy timber legs & stretcher
      for (const sx of [-0.82, 0.82]) {
        for (const sz of [-0.32, 0.32]) {
          g.addBox(sx, 0.40, sz, 0.12, 0.80, 0.12, 1);
        }
        g.addBox(sx, 0.22, 0, 0.10, 0.08, 0.66, 1);
      }
      g.addBox(0, 0.22, 0, 1.66, 0.08, 0.46, 0.8);
      // Thick plank tabletop
      g.addBox(0, 0.84, 0, 2.04, 0.10, 0.88, 0.7);
      // Small props resting on top (tongs/ingot/bottle silhouettes)
      g.addBox(-0.56, 0.94, 0.08, 0.26, 0.10, 0.14, 1, 0.82, 0.82);
      g.addCylinder(0.48, 0.98, -0.12, 0.08, 0.05, 0.22, 8, true);
      g.addCylinder(0.68, 0.96, 0.14, 0.06, 0.06, 0.16, 8, true);
      g.addRotBox(0.05, 0.91, 0.02, 0.48, 0.04, 0.06, 0, 0.32, 0, 1);
      return g.build();
    },

    sack_pile() {
      const g = new GeomBuilder();
      const sack = (x, y, z, rx, ry, rz, s) => {
        const st = g.vertCount();
        g.addSphere(0, 0.26, 0, 0.30, 0.32, 0.26, 9, 7, (dx, dy) => dy > 0.4 ? 0.62 : (dy < -0.5 ? 0.86 : 1.0));
        g.addCylinder(0, 0.56, 0, 0.11, 0.16, 0.14, 7, true);
        g.transformSince(st, x, y, z, rx, ry, rz, s, s, s);
      };
      sack(-0.24, 0, 0.12, 0.06, 0.4, 0.08, 1.0);
      sack(0.26, 0, -0.06, -0.05, -0.6, -0.12, 0.94);
      sack(0.04, 0.06, -0.26, 0.92, 0.2, 0.0, 0.88);
      return g.build();
    },

    // --- High-Poly Sculpted Character, NPC & Boss Anatomy ---
    head_human() {
      const g = new GeomBuilder();
      // 16-seg lofted human head: smooth tapered jaw -> cheekbones -> cranium dome (~0.38 tall, r ~0.16-0.19)
      g.addLoft([
        { y: -0.18, rx: 0.085, rz: 0.095, oz: 0.04 },
        { y: -0.12, rx: 0.125, rz: 0.145, oz: 0.03 },
        { y: -0.02, rx: 0.162, rz: 0.175, oz: 0.01 },
        { y: 0.06,  rx: 0.175, rz: 0.185, oz: 0.00 },
        { y: 0.15,  rx: 0.168, rz: 0.178, oz: -0.01 },
        { y: 0.20,  rx: 0.088, rz: 0.095, oz: -0.01 }
      ], 16, 1);
      // Subtle brow ridge & nose bridge facing +Z
      g.addBox(0, 0.055, 0.162, 0.18, 0.042, 0.052, 1, 0.85, 0.65);
      g.addBox(0, -0.02, 0.178, 0.042, 0.085, 0.058, 1, 0.58, 0.48);
      return g.build();
    },

    apron_smith() {
      // Curved leather blacksmith apron wrapping front torso & thighs smoothly
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.52, rx: 0.27, rz: 0.24 },
        { y: -0.26, rx: 0.26, rz: 0.23 },
        { y: 0.02,  rx: 0.25, rz: 0.21 },
        { y: 0.26,  rx: 0.22, rz: 0.19 }
      ], 14, 1);
      // Scale only front half visually via front waist strap + chest bib
      g.addBox(0, 0.16, 0.19, 0.28, 0.30, 0.045, 1, 0.88, 1);
      return g.build();
    },

    torso_armored() {
      const g = new GeomBuilder();
      // 18-seg lofted gothic breastplate (cinched waist -> broad V-taper chest -> beveled gorget)
      g.addLoft([
        { y: -0.34, rx: 0.24, rz: 0.17 },
        { y: -0.20, rx: 0.21, rz: 0.155 },
        { y: -0.02, rx: 0.24, rz: 0.175 },
        { y: 0.16,  rx: 0.31, rz: 0.20, mod: (a) => 1.0 + Math.sin(a) * 0.06 },
        { y: 0.30,  rx: 0.28, rz: 0.175 },
        { y: 0.42,  rx: 0.15, rz: 0.135 }
      ], 18, 1);
      // Sternum keel bevel ridge + 3 curved laminated waist lames
      g.addRotBox(0, 0.14, 0.175, 0.12, 0.38, 0.09, -0.12, 0, 0, 1, 0.55, 0.45);
      for (let i = 0; i < 3; i++) {
        g.addCylinder(0, -0.18 - i * 0.09, 0, 0.235 + i * 0.015, 0.215 + i * 0.012, 0.085, 16, false);
      }
      // Flared hip faulds / tassets & belt buckle
      g.addBox(0, -0.34, 0.175, 0.13, 0.12, 0.05, 1);
      g.addRotBox(0, -0.49, 0.16, 0.24, 0.24, 0.05, -0.18, 0, 0, 1, 0.80, 1);
      for (const s of [-1, 1]) {
        g.addRotBox(s * 0.25, -0.46, 0.03, 0.19, 0.26, 0.24, 0, 0, s * 0.24, 1, 0.78, 0.84);
      }
      // Beveled gorget collar
      g.addCylinder(0, 0.41, 0.01, 0.24, 0.18, 0.11, 16, true);
      return g.build();
    },

    torso_robe() {
      const g = new GeomBuilder();
      // 20-seg draped robes with deep asymmetric cloth pleats
      g.addLoft([
        { y: -0.84, rx: 0.49, rz: 0.46, mod: (a) => 1.0 + Math.sin(a * 7 + 0.4) * 0.085 },
        { y: -0.52, rx: 0.36, rz: 0.33, mod: (a) => 1.0 + Math.sin(a * 7 + 0.2) * 0.068 },
        { y: -0.18, rx: 0.24, rz: 0.21, mod: (a) => 1.0 + Math.sin(a * 6) * 0.045 },
        { y: 0.02,  rx: 0.22, rz: 0.17 },
        { y: 0.24,  rx: 0.27, rz: 0.18 },
        { y: 0.42,  rx: 0.18, rz: 0.15 }
      ], 20, 1);
      // Shoulder mantle + cinched belt + hanging stole + high collar
      g.addCylinder(0, 0.31, 0, 0.42, 0.24, 0.20, 18, true, 7, 0.022, 1);
      g.addCylinder(0, -0.02, 0, 0.24, 0.245, 0.11, 16, false);
      g.addCylinder(0, 0.46, -0.05, 0.22, 0.28, 0.16, 14, false);
      g.addBox(0, -0.32, 0.22, 0.14, 0.90, 0.04, 1);
      return g.build();
    },

    limb() {
      // 14-seg anatomical lofted limb pivoted at y = 0, extending to y = -1.0
      const g = new GeomBuilder();
      g.addLoft([
        { y: -1.00, rx: 0.105, rz: 0.128 },
        { y: -0.84, rx: 0.116, rz: 0.116 },
        { y: -0.62, rx: 0.088, rz: 0.094 },
        { y: -0.44, rx: 0.098, rz: 0.105 },
        { y: -0.22, rx: 0.122, rz: 0.122 },
        { y: 0.00,  rx: 0.130, rz: 0.130 }
      ], 14, 1);
      // Beveled knee / elbow guard & armored boot toe cap
      g.addBox(0, -0.44, 0.075, 0.145, 0.16, 0.12, 1, 0.78, 0.60);
      g.addBox(0, -0.95, 0.072, 0.142, 0.095, 0.21, 1, 0.78, 0.68);
      return g.build();
    },

    pauldron() {
      const g = new GeomBuilder();
      // Sculpted curved multi-lame Gothic shoulder dome with raised rolled edge trim
      g.addLoft([
        { y: -0.18, rx: 0.22, rz: 0.23 },
        { y: -0.06, rx: 0.24, rz: 0.25 },
        { y: 0.07,  rx: 0.21, rz: 0.22 },
        { y: 0.16,  rx: 0.11, rz: 0.12 }
      ], 14, 1);
      g.addRotBox(0.06, -0.14, 0, 0.34, 0.07, 0.34, 0, 0, 0.35, 1);
      g.addRotBox(0.00, 0.13, 0, 0.16, 0.06, 0.32, 0, 0, 0.08, 1, 0.55, 0.85);
      return g.build();
    },

    cloak() {
      // 12x8 subdivided curved sheet draping smoothly with 5 sinusoidal cloth folds & clean hem
      const g = new GeomBuilder();
      const cols = 12, rows = 8;
      const base = g.vertCount();
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const y = -v * 0.94;
        const width = 0.54 + v * 0.26;
        const zCurve = -0.06 - v * 0.22 - Math.pow(v, 2.0) * 0.06;
        for (let i = 0; i <= cols; i++) {
          const u = i / cols;
          const x = (u - 0.5) * width;
          const fold = Math.sin(u * Math.PI * 5.0) * (0.015 + v * 0.048);
          g.addVert(x, y, zCurve + fold, Math.cos(u * Math.PI * 5.0) * 0.22, 0.2, -1.0, u, v);
        }
      }
      const stride = cols + 1;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = base + j * stride + i;
          const b = a + 1;
          const c = base + (j + 1) * stride + i + 1;
          const d = base + (j + 1) * stride + i;
          g.addQuad(a, b, c, d);
        }
      }
      return g.build();
    },

    helm_knight() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.18, rx: 0.23, rz: 0.24 },
        { y: -0.04, rx: 0.24, rz: 0.26 },
        { y: 0.14,  rx: 0.23, rz: 0.24 },
        { y: 0.28,  rx: 0.08, rz: 0.10 }
      ], 16, 1);
      g.addBox(0, -0.02, 0.20, 0.30, 0.12, 0.18, 1, 0.80, 0.62);
      g.addBox(0, 0.26, -0.02, 0.055, 0.12, 0.38, 1, 0.55, 0.85);
      return g.build();
    },

    helm_horned() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.17, rx: 0.23, rz: 0.23 },
        { y: 0.02,  rx: 0.25, rz: 0.25 },
        { y: 0.20,  rx: 0.20, rz: 0.20 },
        { y: 0.29,  rx: 0.06, rz: 0.06 }
      ], 16, 1);
      g.addBox(0, 0.06, 0.21, 0.32, 0.07, 0.12, 1);
      // 12-seg ridged curved Viking horns
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.20, 0.08, 0.02, 0.078],
          [s * 0.34, 0.14, 0.05, 0.064],
          [s * 0.44, 0.28, 0.09, 0.048],
          [s * 0.42, 0.44, 0.14, 0.028],
          [s * 0.30, 0.54, 0.18, 0.012]
        ], 10);
      }
      return g.build();
    },

    helm_hood() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.16, rx: 0.25, rz: 0.27 },
        { y: 0.05,  rx: 0.27, rz: 0.29 },
        { y: 0.24,  rx: 0.21, rz: 0.24, oz: -0.06 },
        { y: 0.32,  rx: 0.06, rz: 0.10, oz: -0.22 }
      ], 16, 1);
      g.addRotBox(0, 0.20, 0.20, 0.34, 0.08, 0.22, 0.35, 0, 0, 1, 0.6, 0.8);
      return g.build();
    },

    helm_crown() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.16, 0, 0.22, 0.25, 0.14, 16, false);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const h = i % 2 === 0 ? 0.24 : 0.14;
        g.addCylinder(Math.cos(a) * 0.23, 0.22 + h * 0.5, Math.sin(a) * 0.23, 0.048, 0.008, h, 4, true);
      }
      return g.build();
    },

    helm_wizard() {
      // Dark weathered slouching gothic archmage hood/hat (NOT a bright toy cone!)
      const g = new GeomBuilder();
      g.addCylinder(0, 0.13, 0, 0.42, 0.38, 0.04, 18, true);
      g.addTube([
        [0, 0.13, -0.02, 0.23],
        [0, 0.28, -0.06, 0.19],
        [-0.02, 0.44, -0.16, 0.13],
        [-0.05, 0.52, -0.32, 0.06],
        [-0.06, 0.46, -0.44, 0.018]
      ], 12);
      return g.build();
    },

    skull() {
      const g = new GeomBuilder();
      g.addSphere(0, 0.04, -0.02, 0.19, 0.20, 0.20, 12, 9);
      g.addBox(0, -0.12, 0.08, 0.20, 0.12, 0.18, 1, 0.82, 0.85);
      return g.build();
    },

    demon_body() {
      const g = new GeomBuilder();
      // 20-seg massive muscular V-tapered demonic torso (rx=0.68 chest -> 0.38 lean waist!)
      g.addLoft([
        { y: -0.44, rx: 0.42, rz: 0.30 },
        { y: -0.22, rx: 0.38, rz: 0.27 },
        { y: 0.04,  rx: 0.48, rz: 0.32, mod: (a) => 1.0 + Math.sin(a * 4) * 0.04 },
        { y: 0.30,  rx: 0.66, rz: 0.39, mod: (a) => 1.0 + Math.abs(Math.sin(a)) * 0.08 },
        { y: 0.52,  rx: 0.68, rz: 0.36 },
        { y: 0.68,  rx: 0.34, rz: 0.25 }
      ], 20, 0.8);
      // 6 pairs of protruding curved obsidian bone ribs wrapping the chest
      for (const s of [-1, 1]) {
        for (let r = 0; r < 6; r++) {
          const ry = -0.04 + r * 0.095;
          const rw = 0.44 + Math.sin((r / 5) * Math.PI) * 0.16;
          g.addTube([
            [s * 0.18, ry, 0.30, 0.032],
            [s * rw * 0.82, ry + 0.02, 0.28, 0.028],
            [s * rw * 1.02, ry + 0.04, 0.02, 0.026],
            [s * rw * 0.62, ry + 0.06, -0.26, 0.024]
          ], 5);
        }
        // Flared bone shoulder crests
        g.addTube([
          [s * 0.56, 0.54, 0.02, 0.14],
          [s * 0.86, 0.80, -0.02, 0.09],
          [s * 1.06, 1.12, -0.08, 0.03]
        ], 8);
      }
      // Jagged dorsal spine spikes down back
      for (let i = 0; i < 6; i++) {
        g.addRotBox(0, 0.60 - i * 0.18, -0.34, 0.08, 0.14, 0.26, -0.55, 0, 0, 1, 0.35, 0.35);
      }
      // Spiked waist belt & tattered demon loincloth
      g.addCylinder(0, -0.38, 0, 0.44, 0.42, 0.12, 16, false);
      g.addRotBox(0, -0.64, 0.26, 0.32, 0.50, 0.06, -0.14, 0, 0, 1, 0.62, 1);
      return g.build();
    },

    demon_wings() {
      // Dedicated charred obsidian-black serrated multi-bone bat-wings (separate material from torso!)
      const g = new GeomBuilder();
      for (const s of [-1, 1]) {
        const root = [s * 0.36, 0.48, -0.26];
        const elbow = [s * 1.02, 1.18, -0.48];
        const tip = [s * 2.02, 1.56, -0.78];
        const f1 = [s * 1.88, 0.72, -0.70];
        const f2 = [s * 1.44, 0.24, -0.58];
        const f3 = [s * 0.94, -0.08, -0.46];
        const f4 = [s * 0.56, -0.20, -0.38];
        g.addTube([[root[0], root[1], root[2], 0.085], [elbow[0], elbow[1], elbow[2], 0.07], [tip[0], tip[1], tip[2], 0.028]], 6);
        g.addTube([[elbow[0], elbow[1], elbow[2], 0.045], [f1[0], f1[1], f1[2], 0.018]], 5);
        g.addTube([[elbow[0], elbow[1], elbow[2], 0.042], [f2[0], f2[1], f2[2], 0.018]], 5);
        g.addTube([[elbow[0], elbow[1], elbow[2], 0.040], [f3[0], f3[1], f3[2], 0.018]], 5);
        g.addTube([[root[0], root[1], root[2], 0.045], [f4[0], f4[1], f4[2], 0.018]], 5);
        const memTri = (a, b, c) => {
          g.addTriFace(a, b, c, 0, 0, 1, 0, 0.5, 1);
          g.addTriFace(a, c, b, 0, 0, 0.5, 1, 1, 0);
        };
        const sc1 = [(tip[0] + f1[0]) * 0.5 - s * 0.14, (tip[1] + f1[1]) * 0.5 + 0.10, (tip[2] + f1[2]) * 0.5];
        const sc2 = [(f1[0] + f2[0]) * 0.5 - s * 0.10, (f1[1] + f2[1]) * 0.5 + 0.12, (f1[2] + f2[2]) * 0.5];
        const sc3 = [(f2[0] + f3[0]) * 0.5 - s * 0.08, (f2[1] + f3[1]) * 0.5 + 0.10, (f2[2] + f3[2]) * 0.5];
        memTri(elbow, tip, sc1); memTri(elbow, sc1, f1);
        memTri(elbow, f1, sc2); memTri(elbow, sc2, f2);
        memTri(elbow, f2, sc3); memTri(elbow, sc3, f3);
        memTri(root, elbow, f3); memTri(root, f3, f4);
      }
      return g.build();
    },

    demon_head() {
      // Snarling horned skull-visage with 4 towering sweeping ridged spire-horns!
      const g = new GeomBuilder();
      g.addSphere(0, 0.06, -0.02, 0.24, 0.26, 0.27, 14, 10);
      // Jutting cheekbones & snarling jaw
      g.addBox(0, -0.06, 0.16, 0.34, 0.16, 0.22, 1, 0.78, 0.72);
      g.addBox(0, -0.18, 0.18, 0.22, 0.14, 0.24, 1, 0.70, 0.78);
      // Flared menacing brow ridge
      g.addRotBox(-0.12, 0.16, 0.20, 0.20, 0.08, 0.14, 0.15, 0, -0.25, 1);
      g.addRotBox(0.12, 0.16, 0.20, 0.20, 0.08, 0.14, 0.15, 0, 0.25, 1);
      // 2 massive outer sweeping ram horns + 2 vertical jagged crown horns
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.18, 0.14, -0.02, 0.095],
          [s * 0.44, 0.24, -0.06, 0.072],
          [s * 0.62, 0.50, 0.04, 0.048],
          [s * 0.54, 0.80, 0.18, 0.026],
          [s * 0.36, 0.96, 0.28, 0.010]
        ], 9);
        g.addTube([
          [s * 0.10, 0.24, 0.06, 0.065],
          [s * 0.22, 0.54, 0.08, 0.044],
          [s * 0.26, 0.86, 0.06, 0.024],
          [s * 0.20, 1.08, 0.04, 0.008]
        ], 7);
      }
      return g.build();
    },

    spider_body() {
      const g = new GeomBuilder();
      // Cephalothorax + large bulbous abdomen
      g.addSphere(0, 0.36, 0.26, 0.32, 0.24, 0.36, 10, 8);
      g.addSphere(0, 0.46, -0.42, 0.46, 0.38, 0.56, 12, 9);
      // 8 angled arachnid legs
      const zOffsets = [0.34, 0.14, -0.06, -0.26];
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = zOffsets[i];
          const spread = 0.28 + (i === 1 || i === 2 ? 0.14 : 0.04);
          g.addTube([
            [s * 0.24, 0.36, z, 0.065],
            [s * (0.68 + spread * 0.3), 0.72, z + (1.5 - i) * 0.18, 0.05],
            [s * (1.02 + spread * 0.4), 0.02, z + (1.5 - i) * 0.30, 0.025]
          ], 5);
        }
      }
      return g.build();
    },

    hound_body() {
      const g = new GeomBuilder();
      // Predator torso
      g.addBox(0, 0.52, 0, 0.42, 0.38, 0.98, 1, 0.92, 0.94);
      // Snarling wolf/hellhound head + snout
      g.addBox(0, 0.68, 0.62, 0.32, 0.28, 0.36, 1, 0.85, 0.85);
      g.addBox(0, 0.62, 0.88, 0.18, 0.14, 0.28, 1, 0.65, 0.72);
      // Pointed ears
      for (const s of [-1, 1]) {
        g.addCylinder(s * 0.12, 0.89, 0.56, 0.055, 0.01, 0.18, 4, true);
      }
      // 4 sturdy legs
      for (const sx of [-0.16, 0.16]) {
        for (const sz of [-0.36, 0.36]) {
          g.addCylinder(sx, 0.22, sz, 0.055, 0.075, 0.44, 6, true);
        }
      }
      // Whipping tail
      g.addTube([[0, 0.58, -0.48, 0.055], [0, 0.72, -0.78, 0.035], [0, 0.86, -0.96, 0.015]], 5);
      return g.build();
    },

    golem_body() {
      const g = new GeomBuilder();
      // Massive rocky torso blocks
      g.addBox(0, 0.48, 0, 1.18, 0.86, 0.74, 0.7, 1.14, 1.05);
      g.addBox(0, -0.18, 0, 0.78, 0.52, 0.52, 0.7);
      // Jagged stone shoulder crags
      for (const s of [-1, 1]) {
        g.addRotBox(s * 0.72, 0.74, 0, 0.50, 0.54, 0.56, 0.12, 0.18 * s, s * -0.22, 0.8, 0.72, 0.72);
      }
      // Sunken rock head
      g.addBox(0, 0.96, 0.24, 0.44, 0.36, 0.40, 0.8, 0.85, 0.85);
      return g.build();
    },

    wraith_body() {
      const g = new GeomBuilder();
      // Ghostly tattered tapered shroud
      g.addLathe([
        [0.01, -0.78],
        [0.14, -0.68],
        [0.34, -0.34],
        [0.24, 0.08],
        [0.32, 0.42],
        [0.18, 0.62],
        [0.01, 0.68]
      ], 10, 1);
      // Hood cowl
      g.addSphere(0, 0.68, 0.04, 0.24, 0.26, 0.26, 10, 8);
      return g.build();
    },

    // --- Visible Equipped Weapons (origin at hand grip y = 0) ---
    weapon_sword() {
      const g = new GeomBuilder();
      // Pommel & leather grip
      g.addSphere(0, -0.18, 0, 0.055, 0.055, 0.055, 8, 6);
      g.addCylinder(0, -0.02, 0, 0.032, 0.032, 0.28, 8, true);
      // Crossguard
      g.addBox(0, 0.14, 0, 0.36, 0.055, 0.075, 1, 0.9, 0.85);
      // Double-edged fuller blade extending along +Y
      g.addBlade(0.16, 0.92, 0.11, 0.072, 0.038, 0.22);
      return g.build();
    },

    weapon_greatsword() {
      const g = new GeomBuilder();
      g.addCylinder(0, -0.24, 0, 0.06, 0.035, 0.10, 6, true);
      g.addCylinder(0, -0.04, 0, 0.036, 0.038, 0.38, 8, true);
      // Swept heavy crossguard
      g.addBox(0, 0.16, 0, 0.54, 0.07, 0.10, 1);
      g.addRotBox(-0.24, 0.22, 0, 0.16, 0.055, 0.07, 0, 0, 0.45, 1);
      g.addRotBox(0.24, 0.22, 0, 0.16, 0.055, 0.07, 0, 0, -0.45, 1);
      // Massive broad claymore blade
      g.addBlade(0.19, 1.32, 0.165, 0.115, 0.052, 0.30);
      return g.build();
    },

    weapon_axe() {
      const g = new GeomBuilder();
      // Long steel-bound haft
      g.addCylinder(0, 0.42, 0, 0.036, 0.042, 1.25, 8, true);
      // Twin bearded battle-axe blades
      for (const s of [-1, 1]) {
        g.addRotBox(s * 0.22, 0.86, 0, 0.34, 0.38, 0.045, 0, 0, s * 0.18, 1, 0.82, 0.4);
        g.addRotBox(s * 0.32, 0.72, 0, 0.22, 0.20, 0.032, 0, 0, s * -0.35, 1, 0.6, 0.35);
      }
      // Top spear spike
      g.addCylinder(0, 1.18, 0, 0.055, 0.008, 0.28, 6, true);
      return g.build();
    },

    weapon_hammer() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.44, 0, 0.04, 0.044, 1.32, 8, true);
      // Heavy iron warhammer head
      g.addBox(0, 0.98, 0, 0.56, 0.26, 0.26, 1, 0.94, 0.94);
      g.addBox(0, 0.98, 0, 0.14, 0.30, 0.30, 1);
      // Top armor-piercing spike
      g.addCylinder(0, 1.24, 0, 0.06, 0.008, 0.26, 6, true);
      return g.build();
    },

    weapon_bow() {
      const g = new GeomBuilder();
      // Recurve arc in YZ plane facing +Z
      g.addTube([
        [0, -0.78, -0.22, 0.022],
        [0, -0.58, 0.04, 0.034],
        [0, -0.26, 0.18, 0.042],
        [0, 0.0, 0.16, 0.046],
        [0, 0.26, 0.18, 0.042],
        [0, 0.58, 0.04, 0.034],
        [0, 0.78, -0.22, 0.022]
      ], 6);
      // Bowstring
      g.addTube([[0, -0.76, -0.22, 0.009], [0, 0.76, -0.22, 0.009]], 4);
      return g.build();
    },

    weapon_crossbow() {
      const g = new GeomBuilder();
      // Stock extending forward along +Z
      g.addBox(0, 0, 0.24, 0.085, 0.10, 0.86, 1);
      // Steel prod limbs across X
      g.addTube([
        [-0.46, 0.04, 0.38, 0.025],
        [-0.24, 0.04, 0.54, 0.038],
        [0, 0.04, 0.58, 0.042],
        [0.24, 0.04, 0.54, 0.038],
        [0.46, 0.04, 0.38, 0.025]
      ], 6);
      // String
      g.addTube([[-0.44, 0.04, 0.38, 0.008], [0, 0.04, 0.12, 0.008], [0.44, 0.04, 0.38, 0.008]], 4);
      return g.build();
    },

    weapon_staff() {
      const g = new GeomBuilder();
      // Tall gnarled mage staff
      g.addCylinder(0, 0.56, 0, 0.036, 0.048, 1.85, 8, true);
      // Ornate cradle prongs around tip orb
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        g.addTube([
          [Math.cos(a) * 0.04, 1.40, Math.sin(a) * 0.04, 0.028],
          [Math.cos(a) * 0.17, 1.60, Math.sin(a) * 0.17, 0.022],
          [Math.cos(a) * 0.08, 1.80, Math.sin(a) * 0.08, 0.015]
        ], 5);
      }
      // Crown crystal orb
      g.addSphere(0, 1.64, 0, 0.115, 0.145, 0.115, 10, 8);
      return g.build();
    },

    weapon_wand() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.28, 0, 0.032, 0.022, 0.68, 8, true);
      g.addCylinder(0, 0.64, 0, 0.048, 0.038, 0.07, 8, true);
      // Faceted arcane tip crystal
      g.addCylinder(0, 0.78, 0, 0.065, 0.008, 0.22, 6, true);
      return g.build();
    },

    // --- Visible Off-Hands ---
    offhand_shield() {
      const g = new GeomBuilder();
      // Kite/heater shield facing +Z
      g.addBox(0, 0.08, 0, 0.56, 0.54, 0.08, 1, 1.0, 1.0);
      g.addBox(0, -0.32, 0, 0.42, 0.28, 0.075, 1, 1.32, 1.0);
      // Central boss dome
      g.addSphere(0, 0.04, 0.055, 0.12, 0.12, 0.08, 10, 6);
      return g.build();
    },

    offhand_tower_shield() {
      const g = new GeomBuilder();
      g.addBox(0, 0, 0, 0.64, 1.12, 0.10, 1, 0.96, 1.0);
      g.addBox(0, 0, 0.06, 0.12, 1.08, 0.05, 1);
      g.addBox(0, 0.12, 0.06, 0.62, 0.10, 0.05, 1);
      return g.build();
    },

    offhand_quiver() {
      const g = new GeomBuilder();
      // Leather tube angled across back
      g.addCylinder(0, 0, 0, 0.11, 0.135, 0.62, 10, true);
      // Feathered arrow shafts poking out
      const offsets = [[-0.05, 0.03], [0.05, 0.02], [0.0, -0.05], [-0.03, -0.02]];
      for (const [ox, oz] of offsets) {
        g.addCylinder(ox, 0.40, oz, 0.015, 0.015, 0.30, 5, true);
        g.addBox(ox, 0.52, oz, 0.07, 0.10, 0.015, 1);
      }
      return g.build();
    },

    offhand_focus() {
      const g = new GeomBuilder();
      // Floating glowing arcane grimoire / diamond crystal
      g.addRotBox(0, 0, 0, 0.32, 0.38, 0.09, 0.25, 0.35, 0, 1);
      g.addSphere(0, 0.32, 0.04, 0.09, 0.12, 0.09, 8, 6);
      return g.build();
    }
  };

  // --------------------------------------------------------------------------
  // SOA.Meshes Public API
  // --------------------------------------------------------------------------
  const cache = Object.create(null);

  SOA.Meshes = {
    GeomBuilder,
    upload: uploadMesh,
    destroy: deleteMesh,
    initialized: false,

    init(gl) {
      if (this.initialized) return;
      const keys = Object.keys(RECIPES);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        cache[key] = uploadMesh(gl, RECIPES[key]());
      }
      this.initialized = true;
    },

    get(name) {
      return cache[name] || cache.cube;
    },

    has(name) {
      return !!cache[name];
    },

    list() {
      return Object.keys(cache);
    }
  };
})(window);
