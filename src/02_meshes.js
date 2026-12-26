// ============================================================================
// SANCTUM OF ASH - Procedural 3D Indexed Mesh Library (WebGL2 VAOs)
// Lead 3D Character & Prop Sculptor — D2R 1:7.5 Realistic Proportions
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

    addDoubleFace(p0, p1, p2, p3, u0, v0, u1, v1) {
      this.addFace(p0, p1, p2, p3, u0, v0, u1, v1);
      this.addFace(p1, p0, p3, p2, u1, v0, u0, v1);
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

    addDoubleTriFace(p0, p1, p2, u0, v0, u1, v1, u2, v2) {
      this.addTriFace(p0, p1, p2, u0, v0, u1, v1, u2, v2);
      this.addTriFace(p1, p0, p2, u1, v1, u0, v0, u2, v2);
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
        const rnx = m00 * nx + m01 * ny + m02 * nz;
        const rny = m10 * nx + m11 * ny + m12 * nz;
        const rnz = m20 * nx + m21 * ny + m22 * nz;
        const len = Math.hypot(rnx, rny, rnz) || 1;
        this.norm[k]     = rnx / len;
        this.norm[k + 1] = rny / len;
        this.norm[k + 2] = rnz / len;
      }
    }

    // Recompute crisp flat normals on triangles added since startIdx
    flattenSince(startIdx, blend) {
      const b = blend === undefined ? 1.0 : blend;
      const idxLen = this.idx.length;
      const acc = new Map();
      for (let t = startIdx; t < idxLen; t += 3) {
        const ia = this.idx[t] * 3, ib = this.idx[t + 1] * 3, ic = this.idx[t + 2] * 3;
        const ux = this.pos[ib] - this.pos[ia], uy = this.pos[ib + 1] - this.pos[ia + 1], uz = this.pos[ib + 2] - this.pos[ia + 2];
        const vx = this.pos[ic] - this.pos[ia], vy = this.pos[ic + 1] - this.pos[ia + 1], vz = this.pos[ic + 2] - this.pos[ia + 2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        if (b >= 0.999) {
          // Unshare if needed via direct overwrite when vertices aren't heavily shared, or accumulate
          for (const k of [ia, ib, ic]) {
            const prev = acc.get(k) || [0, 0, 0];
            prev[0] += nx; prev[1] += ny; prev[2] += nz;
            acc.set(k, prev);
          }
        } else {
          for (const k of [ia, ib, ic]) {
            const ox = this.norm[k], oy = this.norm[k + 1], oz = this.norm[k + 2];
            const prev = acc.get(k) || [0, 0, 0];
            prev[0] += ox * (1 - b) + nx * b;
            prev[1] += oy * (1 - b) + ny * b;
            prev[2] += oz * (1 - b) + nz * b;
            acc.set(k, prev);
          }
        }
      }
      if (b >= 0.999) {
        // Hard-faceted flat split (skip zero-area polar triangles so every normal is unit-length!)
        const newPos = [];
        const newNorm = [];
        const newUv = [];
        const newIdx = [];
        for (let t = startIdx; t < idxLen; t += 3) {
          const a = this.idx[t], c1 = this.idx[t + 1], c2 = this.idx[t + 2];
          const ia = a * 3, ib = c1 * 3, ic = c2 * 3;
          const ux = this.pos[ib] - this.pos[ia], uy = this.pos[ib + 1] - this.pos[ia + 1], uz = this.pos[ib + 2] - this.pos[ia + 2];
          const vx = this.pos[ic] - this.pos[ia], vy = this.pos[ic + 1] - this.pos[ia + 1], vz = this.pos[ic + 2] - this.pos[ia + 2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz);
          if (len < 1e-8) continue;
          nx /= len; ny /= len; nz /= len;
          for (const vi of [a, c1, c2]) {
            const k = vi * 3, uk = vi * 2;
            newIdx.push(this.vertCount() + newPos.length / 3);
            newPos.push(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
            newNorm.push(nx, ny, nz);
            newUv.push(this.uv[uk], this.uv[uk + 1]);
          }
        }
        this.idx.length = startIdx;
        for (let i = 0; i < newPos.length; i++) this.pos.push(newPos[i]);
        for (let i = 0; i < newNorm.length; i++) this.norm.push(newNorm[i]);
        for (let i = 0; i < newUv.length; i++) this.uv.push(newUv[i]);
        for (let i = 0; i < newIdx.length; i++) this.idx.push(newIdx[i]);
      } else {
        for (const [k, v] of acc.entries()) {
          const len = Math.hypot(v[0], v[1], v[2]);
          if (len < 1e-8) continue;
          this.norm[k] = v[0] / len;
          this.norm[k + 1] = v[1] / len;
          this.norm[k + 2] = v[2] / len;
        }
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

    // Chamfered/beveled box for crisp specular edges on armor, stone caps & shields
    addBoxBevel(cx, cy, cz, sx, sy, sz, bev, uvScale) {
      const us = uvScale || 1;
      const b = Math.min(bev || 0.02, sx * 0.22, sy * 0.22, sz * 0.22);
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const ringAt = (y, wx, wz) => {
        const cb = Math.min(b, wx * 0.45, wz * 0.45);
        return [
          [cx - wx + cb, y, cz + wz],
          [cx + wx - cb, y, cz + wz],
          [cx + wx,      y, cz + wz - cb],
          [cx + wx,      y, cz - wz + cb],
          [cx + wx - cb, y, cz - wz],
          [cx - wx + cb, y, cz - wz],
          [cx - wx,      y, cz - wz + cb],
          [cx - wx,      y, cz + wz - cb]
        ];
      };
      const r0 = ringAt(cy - hy,     hx - b * 0.65, hz - b * 0.65);
      const r1 = ringAt(cy - hy + b, hx,            hz);
      const r2 = ringAt(cy + hy - b, hx,            hz);
      const r3 = ringAt(cy + hy,     hx - b * 0.65, hz - b * 0.65);
      const rings = [r0, r1, r2, r3];
      const vCoords = [0, 0.2, 0.8, 1];
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < 8; i++) {
          const j = (i + 1) % 8;
          this.addFace(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i], (i / 8) * us, vCoords[k] * us, ((i + 1) / 8) * us, vCoords[k + 1] * us);
        }
      }
      // Top & bottom octagonal caps
      const tc = this.addVert(cx, cy + hy, cz, 0, 1, 0, 0.5, 0.5);
      const ts = this.vertCount();
      for (let i = 0; i < 8; i++) this.addVert(r3[i][0], r3[i][1], r3[i][2], 0, 1, 0, 0.5 + (r3[i][0] - cx) / sx, 0.5 + (r3[i][2] - cz) / sz);
      for (let i = 0; i < 8; i++) this.addTri(tc, ts + i, ts + ((i + 1) % 8));

      const bc = this.addVert(cx, cy - hy, cz, 0, -1, 0, 0.5, 0.5);
      const bs = this.vertCount();
      for (let i = 0; i < 8; i++) this.addVert(r0[i][0], r0[i][1], r0[i][2], 0, -1, 0, 0.5 + (r0[i][0] - cx) / sx, 0.5 + (r0[i][2] - cz) / sz);
      for (let i = 0; i < 8; i++) this.addTri(bc, bs + ((i + 1) % 8), bs + i);
    }

    addRotBox(tx, ty, tz, sx, sy, sz, rx, ry, rz, uvScale, txTop, tzTop) {
      const s = this.vertCount();
      this.addBox(0, 0, 0, sx, sy, sz, uvScale, txTop, tzTop);
      this.transformSince(s, tx, ty, tz, rx, ry, rz, 1, 1, 1);
    }

    addRotBoxBevel(tx, ty, tz, sx, sy, sz, bev, rx, ry, rz, uvScale) {
      const s = this.vertCount();
      this.addBoxBevel(0, 0, 0, sx, sy, sz, bev, uvScale);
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
          const dx = sp * ct, dy = cp, dz = sp * st;
          const m = wobbleFn ? wobbleFn(dx, dy, dz, u, v) : 1;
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
    // Uses exact finite-difference normals + optional capBot / capTop + seam averaging
    addLoft(rings, segs, uvScale, opts) {
      if (rings.length < 2) return;
      const us = uvScale || 1;
      const base = this.vertCount();
      const rows = rings.length;
      const pts = [];

      for (let r = 0; r < rows; r++) {
        const rg = rings[r];
        const vNorm = rows > 1 ? r / (rows - 1) : 0;
        const ox = rg.ox || 0, oz = rg.oz || 0;
        const row = [];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const m = rg.mod ? rg.mod(a, vNorm) : 1.0;
          row.push([ox + ca * rg.rx * m, rg.y, oz + sa * rg.rz * m]);
        }
        pts.push(row);
      }

      for (let r = 0; r < rows; r++) {
        const rPrev = Math.max(0, r - 1);
        const rNext = Math.min(rows - 1, r + 1);
        const vNorm = rows > 1 ? r / (rows - 1) : 0;
        const rowNorms = [];
        for (let i = 0; i < segs; i++) {
          const iPrev = (i - 1 + segs) % segs;
          const iNext = (i + 1) % segs;
          const pL = pts[r][iPrev], pR = pts[r][iNext];
          const pD = pts[rPrev][i], pU = pts[rNext][i];
          const tx = pR[0] - pL[0], ty = pR[1] - pL[1], tz = pR[2] - pL[2];
          const yx = pU[0] - pD[0], yy = pU[1] - pD[1], yz = pU[2] - pD[2];
          let nx = yy * tz - yz * ty;
          let ny = yz * tx - yx * tz;
          let nz = yx * ty - yy * tx;
          const len = Math.hypot(nx, ny, nz);
          if (len < 1e-6) {
            const a = (i / segs) * Math.PI * 2;
            nx = Math.cos(a); ny = 0; nz = Math.sin(a);
          } else {
            nx /= len; ny /= len; nz /= len;
          }
          rowNorms.push([nx, ny, nz]);
        }
        for (let i = 0; i <= segs; i++) {
          const p = pts[r][i];
          const n = rowNorms[i % segs];
          this.addVert(p[0], p[1], p[2], n[0], n[1], n[2], (i / segs) * us, vNorm * us);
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

      if (opts && opts.capBot) {
        const r0 = rings[0];
        const bc = this.addVert(r0.ox || 0, r0.y, r0.oz || 0, 0, -1, 0, 0.5, 0.5);
        const rs = this.vertCount();
        for (let i = 0; i <= segs; i++) {
          const p = pts[0][i];
          const a = (i / segs) * Math.PI * 2;
          this.addVert(p[0], p[1], p[2], 0, -1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        }
        for (let i = 0; i < segs; i++) this.addTri(bc, rs + i, rs + i + 1);
      }

      if (opts && opts.capTop) {
        const rT = rings[rows - 1];
        const tc = this.addVert(rT.ox || 0, rT.y, rT.oz || 0, 0, 1, 0, 0.5, 0.5);
        const rs = this.vertCount();
        for (let i = 0; i <= segs; i++) {
          const p = pts[rows - 1][i];
          const a = (i / segs) * Math.PI * 2;
          this.addVert(p[0], p[1], p[2], 0, 1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        }
        for (let i = 0; i < segs; i++) this.addTri(tc, rs + i + 1, rs + i);
      }
    }

    // Curved sculpted shell (for pauldrons, shields, pectoral collars, cloaks, tabards, drapes)
    // evalFn(u, v) -> [x, y, z]; if thickness > 0 builds solid closed shell
    addCurvedShell(rows, cols, evalFn, thickness, uvScale, flip) {
      const us = uvScale || 1;
      const pts = [];
      const norms = [];
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        const row = [];
        for (let c = 0; c <= cols; c++) {
          row.push(evalFn(c / cols, v));
        }
        pts.push(row);
      }
      for (let r = 0; r <= rows; r++) {
        const rp = Math.max(0, r - 1), rn = Math.min(rows, r + 1);
        const nRow = [];
        for (let c = 0; c <= cols; c++) {
          const cp = Math.max(0, c - 1), cn = Math.min(cols, c + 1);
          const du = [pts[r][cn][0] - pts[r][cp][0], pts[r][cn][1] - pts[r][cp][1], pts[r][cn][2] - pts[r][cp][2]];
          const dv = [pts[rn][c][0] - pts[rp][c][0], pts[rn][c][1] - pts[rp][c][1], pts[rn][c][2] - pts[rp][c][2]];
          let nx = du[1] * dv[2] - du[2] * dv[1];
          let ny = du[2] * dv[0] - du[0] * dv[2];
          let nz = du[0] * dv[1] - du[1] * dv[0];
          if (flip) { nx = -nx; ny = -ny; nz = -nz; }
          const len = Math.hypot(nx, ny, nz);
          if (len < 1e-6) nRow.push([0, 0, flip ? -1 : 1]);
          else nRow.push([nx / len, ny / len, nz / len]);
        }
        norms.push(nRow);
      }

      const fBase = this.vertCount();
      const stride = cols + 1;
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          const p = pts[r][c], n = norms[r][c];
          this.addVert(p[0], p[1], p[2], n[0], n[1], n[2], (c / cols) * us, (r / rows) * us);
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = fBase + r * stride + c;
          const b = a + 1;
          const d = fBase + (r + 1) * stride + c;
          const cc = d + 1;
          if (flip) this.addQuad(a, d, cc, b);
          else this.addQuad(a, b, cc, d);
        }
      }

      const thick = thickness || 0;
      if (thick <= 0) {
        // Double-sided thin cloth/blade
        const bBase = this.vertCount();
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c <= cols; c++) {
            const p = pts[r][c], n = norms[r][c];
            this.addVert(p[0], p[1], p[2], -n[0], -n[1], -n[2], (c / cols) * us, (r / rows) * us);
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const a = bBase + r * stride + c;
            const b = a + 1;
            const d = bBase + (r + 1) * stride + c;
            const cc = d + 1;
            if (flip) this.addQuad(a, b, cc, d);
            else this.addQuad(a, d, cc, b);
          }
        }
      } else {
        // Offset inner surface + stitched perimeter rim
        const bPts = [];
        for (let r = 0; r <= rows; r++) {
          const row = [];
          for (let c = 0; c <= cols; c++) {
            const p = pts[r][c], n = norms[r][c];
            row.push([p[0] - n[0] * thick, p[1] - n[1] * thick, p[2] - n[2] * thick]);
          }
          bPts.push(row);
        }
        const bBase = this.vertCount();
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c <= cols; c++) {
            const p = bPts[r][c], n = norms[r][c];
            this.addVert(p[0], p[1], p[2], -n[0], -n[1], -n[2], (c / cols) * us, (r / rows) * us);
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const a = bBase + r * stride + c;
            const b = a + 1;
            const d = bBase + (r + 1) * stride + c;
            const cc = d + 1;
            if (flip) this.addQuad(a, b, cc, d);
            else this.addQuad(a, d, cc, b);
          }
        }
        // Perimeter edge faces
        const edge = (p0, p1, p2, p3) => {
          if (flip) this.addFace(p1, p0, p3, p2, 0, 0, 0.2, 0.2);
          else this.addFace(p0, p1, p2, p3, 0, 0, 0.2, 0.2);
        };
        for (let c = 0; c < cols; c++) {
          edge(pts[0][c + 1], pts[0][c], bPts[0][c], bPts[0][c + 1]);
          edge(pts[rows][c], pts[rows][c + 1], bPts[rows][c + 1], bPts[rows][c]);
        }
        for (let r = 0; r < rows; r++) {
          edge(pts[r][0], pts[r + 1][0], bPts[r + 1][0], bPts[r][0]);
          edge(pts[r + 1][cols], pts[r][cols], bPts[r][cols], bPts[r + 1][cols]);
        }
      }
    }

    // Deterministic 3D FBM displaced boulder / rounded river fieldstone
    addDisplacedRock(cx, cy, cz, rx, ry, rz, segs, rings, seed, sharp, flatBottom) {
      const s = seed || 1;
      const sh = sharp || 0;
      const startIdx = this.idx.length;
      const dFn = (dx, dy, dz) => {
        const f1 = Math.sin(dx * 3.7 + s * 1.9) * Math.cos(dy * 4.1 - dz * 3.3 + s * 0.7);
        const f2 = Math.sin(dz * 7.2 + dx * 5.8 + s * 3.1) * Math.sin(dy * 6.5 - s * 1.3);
        const f3 = Math.cos(dx * 11.3 - dz * 9.7 + dy * 8.1 + s * 5.7);
        let disp = f1 * 0.19 + f2 * 0.10 + f3 * 0.04;
        if (sh > 0) disp = Math.sign(disp) * Math.pow(Math.abs(disp), 0.76) * (1.0 + sh * 0.28);
        let base = 1.0 + disp;
        if (flatBottom && dy < -0.35) {
          const t = Math.min(1, (-dy - 0.35) / 0.65);
          base = base * (1 - t * 0.42);
        } else if (dy < -0.55) {
          base *= 0.80;
        }
        return Math.max(0.55, base);
      };
      this.addSphere(cx, cy, cz, rx, ry, rz, segs || 10, rings || 7, dFn);
      if (sh >= 0.45) this.flattenSince(startIdx, Math.min(1, sh));
    }

    addFacetedRock(cx, cy, cz, rx, ry, rz, segs, rings, seed, flatBottom) {
      this.addDisplacedRock(cx, cy, cz, rx, ry, rz, segs || 8, rings || 6, seed, 1.0, flatBottom);
    }

    // Swept circular tube along array of [x, y, z, radius] points using parallel-transport frame
    addTube(pts, segs, capStart, capEnd, uvScale) {
      if (pts.length < 2) return;
      const us = uvScale || 1;
      const base = this.vertCount();
      const tangents = [];
      for (let k = 0; k < pts.length; k++) {
        const prev = pts[Math.max(0, k - 1)];
        const next = pts[Math.min(pts.length - 1, k + 1)];
        let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        tangents.push([tx / tl, ty / tl, tz / tl]);
      }

      // Parallel-transport orthonormal frame (N, B = T x N) prevents twist kinks!
      let t0 = tangents[0];
      let refX = 0, refY = 1, refZ = 0;
      if (Math.abs(t0[1]) > 0.86) { refX = 0; refY = 0; refZ = 1; }
      let nx = refY * t0[2] - refZ * t0[1];
      let ny = refZ * t0[0] - refX * t0[2];
      let nz = refX * t0[1] - refY * t0[0];
      let nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      const rings = [];
      for (let k = 0; k < pts.length; k++) {
        const tk = tangents[k];
        if (k > 0) {
          // Project previous N perpendicular to tk
          const dot = nx * tk[0] + ny * tk[1] + nz * tk[2];
          nx -= tk[0] * dot; ny -= tk[1] * dot; nz -= tk[2] * dot;
          nl = Math.hypot(nx, ny, nz);
          if (nl < 1e-4) {
            const rx = Math.abs(tk[1]) > 0.86 ? 0 : 0, ry = Math.abs(tk[1]) > 0.86 ? 0 : 1, rz = Math.abs(tk[1]) > 0.86 ? 1 : 0;
            nx = ry * tk[2] - rz * tk[1]; ny = rz * tk[0] - rx * tk[2]; nz = rx * tk[1] - ry * tk[0];
            nl = Math.hypot(nx, ny, nz) || 1;
          }
          nx /= nl; ny /= nl; nz /= nl;
        }
        // B = T x N -> ensures addQuad(a, b, c, d) faces strictly outward!
        const bx = tk[1] * nz - tk[2] * ny;
        const by = tk[2] * nx - tk[0] * nz;
        const bz = tk[0] * ny - tk[1] * nx;

        const p = pts[k];
        const rad = Math.max(0.001, p[3]);
        const ringVerts = [];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const dx = nx * ca + bx * sa;
          const dy = ny * ca + by * sa;
          const dz = nz * ca + bz * sa;
          const px = p[0] + dx * rad, py = p[1] + dy * rad, pz = p[2] + dz * rad;
          this.addVert(px, py, pz, dx, dy, dz, u * us, (k / (pts.length - 1)) * us);
          if (i < segs) ringVerts.push([px, py, pz]);
        }
        rings.push(ringVerts);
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

      if (capStart) {
        const p = pts[0], t = tangents[0];
        const cIdx = this.addVert(p[0], p[1], p[2], -t[0], -t[1], -t[2], 0.5, 0.5);
        const rs = this.vertCount();
        for (let i = 0; i < segs; i++) {
          const v = rings[0][i];
          const a = (i / segs) * Math.PI * 2;
          this.addVert(v[0], v[1], v[2], -t[0], -t[1], -t[2], 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        }
        for (let i = 0; i < segs; i++) this.addTri(cIdx, rs + ((i + 1) % segs), rs + i);
      }

      if (capEnd) {
        const last = pts.length - 1;
        const p = pts[last], t = tangents[last];
        const cIdx = this.addVert(p[0], p[1], p[2], t[0], t[1], t[2], 0.5, 0.5);
        const rs = this.vertCount();
        for (let i = 0; i < segs; i++) {
          const v = rings[last][i];
          const a = (i / segs) * Math.PI * 2;
          this.addVert(v[0], v[1], v[2], t[0], t[1], t[2], 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        }
        for (let i = 0; i < segs; i++) this.addTri(cIdx, rs + i, rs + ((i + 1) % segs));
      }
    }

    // Soft arched curved double-sided grass / reed blade with gentle upward normals
    addGrassBlade(bx, by, bz, yaw, height, width, arch, droop, segs) {
      const n = segs || 4;
      const dx = Math.cos(yaw), dz = Math.sin(yaw);
      const px = -dz, pz = dx;
      const leftPts = [], rightPts = [], midPts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const rOut = arch * t * t;
        const y = by + height * t - droop * Math.pow(t, 2.4);
        const cx = bx + dx * rOut;
        const cz = bz + dz * rOut;
        const w = width * (1.0 - Math.pow(t, 1.35)) * 0.5;
        midPts.push([cx, y, cz]);
        leftPts.push([cx - px * w, y, cz - pz * w]);
        rightPts.push([cx + px * w, y, cz + pz * w]);
      }
      // Upward-biased soft normals prevent dark black blades in isometric lighting
      const pushSoftTri = (p0, p1, p2, u0, v0, u1, v1, u2, v2, bias) => {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx = nx / len * (1 - bias); ny = ny / len * (1 - bias) + bias; nz = nz / len * (1 - bias);
        const a = this.addVert(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0);
        const b = this.addVert(p1[0], p1[1], p1[2], nx, ny, nz, u1, v1);
        const c = this.addVert(p2[0], p2[1], p2[2], nx, ny, nz, u2, v2);
        this.addTri(a, b, c);
      };
      for (let i = 0; i < n; i++) {
        const v0 = i / n, v1 = (i + 1) / n;
        if (i < n - 1) {
          pushSoftTri(leftPts[i], rightPts[i], rightPts[i + 1], 0, v0, 1, v0, 1, v1, 0.72);
          pushSoftTri(leftPts[i], rightPts[i + 1], leftPts[i + 1], 0, v0, 1, v1, 0, v1, 0.72);
          pushSoftTri(rightPts[i], leftPts[i], leftPts[i + 1], 1, v0, 0, v0, 0, v1, 0.72);
          pushSoftTri(rightPts[i], leftPts[i + 1], rightPts[i + 1], 1, v0, 0, v1, 1, v1, 0.72);
        } else {
          pushSoftTri(leftPts[i], rightPts[i], midPts[n], 0, v0, 1, v0, 0.5, 1, 0.78);
          pushSoftTri(rightPts[i], leftPts[i], midPts[n], 1, v0, 0, v0, 0.5, 1, 0.78);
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

      this.addFace(bL, bF, mF, mL, 0, 0, 0.5, 0.7);
      this.addFace(bF, bR, mR, mF, 0.5, 0, 1, 0.7);
      this.addFace(bR, bK, mK, mR, 0, 0, 0.5, 0.7);
      this.addFace(bK, bL, mL, mK, 0.5, 0, 1, 0.7);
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

  // Helper to build the D2R domed clay/stone forge hearth (shared by forge_dome & forge_hearth_open)
  function buildForgeHearth(tallChimney) {
    const g = new GeomBuilder();
    // Low grounded rough stone plinth base (y=0..0.46)
    g.addCylinder(0, 0.22, -0.10, 1.62, 1.54, 0.44, 18, true, 0, 0, 0.72);
    // Low wide lumpy beehive clay/cobblestone dome with deep recessed arched firebox mouth facing +Z!
    g.addSphere(0, 0.86, -0.16, 1.52, 1.12, 1.38, 24, 14, (dx, dy, dz) => {
      // Deep arched firebox cavern facing +Z
      if (dz > 0.26 && dy < 0.28 && Math.abs(dx) < 0.62) {
        const archH = 0.28 - (dx * dx) * 0.68;
        if (dy < archH) return 0.34;
      }
      const bump = Math.sin(dx * 9.5 + dy * 7.8) * 0.036 + Math.cos(dz * 12.1 - dy * 6.3) * 0.028 + Math.sin(dx * 16 - dz * 14) * 0.014;
      return dy < -0.45 ? 0.82 : 1.0 + bump;
    });
    // Grounded skirt ring so the clay mound melts naturally into dirt at y=0
    g.addLoft([
      { y: 0.00, rx: 1.72, rz: 1.56, oz: -0.12, mod: (a) => 1.0 + Math.sin(a * 9 + 0.5) * 0.035 },
      { y: 0.22, rx: 1.60, rz: 1.46, oz: -0.14, mod: (a) => 1.0 + Math.sin(a * 9 + 0.3) * 0.025 },
      { y: 0.52, rx: 1.44, rz: 1.34, oz: -0.16 }
    ], 20, 0.7, { capBot: true });

    // 11 irregular beveled voussoir stones framing wide arched mouth facing +Z
    for (let i = 0; i < 11; i++) {
      const t = i / 10;
      const a = t * Math.PI;
      const vx = Math.cos(a) * 0.84;
      const vy = 0.42 + Math.sin(a) * 0.72;
      const rz = a - Math.PI * 0.5;
      const sc = 0.90 + (i % 3) * 0.08;
      g.addRotBoxBevel(vx, vy, 0.92 + Math.sin(i * 3.1) * 0.03, 0.26 * sc, 0.28, 0.44, 0.035, 0, 0, rz, 0.75);
    }
    // Thick weathered hearth apron ledge & interior dark soot backwall/vault
    g.addBoxBevel(0, 0.24, 1.18, 2.02, 0.48, 0.58, 0.05, 0.7);
    g.addBoxBevel(0, 0.48, 1.24, 2.12, 0.12, 0.64, 0.025, 0.7);
    // Dark recessed firebox backwall & hearth floor slab
    g.addBox(0, 0.74, 0.18, 1.28, 0.88, 0.16, 1.0);
    g.addCylinder(0, 0.36, 0.62, 0.78, 0.74, 0.20, 14, true);

    // Side forged rock buttresses framing firebox
    for (const s of [-1, 1]) {
      g.addFacetedRock(s * 1.12, 0.36, 0.88, 0.34, 0.36, 0.38, 7, 5, 44 + s * 7, true);
    }

    if (tallChimney) {
      // Integrated tapered stone chimney flue matching smoke emission height (~3.4)
      g.addLoft([
        { y: 1.66, rx: 0.68, rz: 0.62, oz: -0.44, mod: (a) => 1 + Math.sin(a * 6) * 0.04 },
        { y: 2.35, rx: 0.52, rz: 0.48, oz: -0.46 },
        { y: 3.18, rx: 0.42, rz: 0.38, oz: -0.48 },
        { y: 3.40, rx: 0.49, rz: 0.45, oz: -0.48 },
        { y: 3.55, rx: 0.48, rz: 0.44, oz: -0.48 }
      ], 14, 0.75, { capTop: true });
    } else {
      // Low organic clay vent dome (Screenshot 2 Rogue Encampment hearth!)
      g.addLoft([
        { y: 1.62, rx: 0.56, rz: 0.52, oz: -0.40 },
        { y: 2.02, rx: 0.38, rz: 0.36, oz: -0.42 },
        { y: 2.18, rx: 0.44, rz: 0.40, oz: -0.42 }
      ], 12, 0.75, { capTop: true });
    }

    // Iron tongs/poker rack resting against right flank
    g.addRotBox(1.42, 0.82, 0.36, 0.09, 0.78, 0.58, 0, -0.25, -0.18, 1);
    g.addCylinder(1.52, 0.72, 0.22, 0.025, 0.022, 0.92, 6, true);
    g.addCylinder(1.52, 0.68, 0.46, 0.026, 0.026, 0.82, 6, true);
    g.addBoxBevel(1.52, 1.06, 0.46, 0.16, 0.09, 0.14, 0.015, 1);
    return g.build();
  }

  // Helper to build irregularly stacked fieldstone rubble wall (Screenshot 2)
  function buildRubbleWall(countScale, length) {
    const g = new GeomBuilder();
    const len = length || 2.2;
    // Recessed dark dry-stone core spine so zero daylight leaks between courses
    g.addBox(0, 0.36, 0, len * 0.92, 0.68, 0.34, 0.7, 0.92, 0.86);
    const courses = [
      { y: 0.14, n: Math.round(13 * countScale), span: len,        rx: 0.20, ry: 0.16, rz: 0.24 },
      { y: 0.39, n: Math.round(12 * countScale), span: len * 0.96, rx: 0.18, ry: 0.15, rz: 0.22 },
      { y: 0.63, n: Math.round(10 * countScale), span: len * 0.92, rx: 0.17, ry: 0.14, rz: 0.20 },
      { y: 0.82, n: Math.round(6  * countScale), span: len * 0.80, rx: 0.16, ry: 0.11, rz: 0.19 }
    ];
    let idx = 0;
    for (const c of courses) {
      for (let i = 0; i < c.n; i++) {
        const t = c.n > 1 ? i / (c.n - 1) - 0.5 : 0;
        const x = t * c.span + Math.sin(idx * 4.7) * 0.06;
        const z = Math.cos(idx * 3.3) * 0.12;
        const y = Math.max(c.ry * 0.72, c.y + Math.sin(idx * 6.9) * 0.032);
        const s = g.vertCount();
        g.addFacetedRock(
          0, 0, 0,
          c.rx * (0.82 + (idx % 3) * 0.18),
          c.ry * (0.85 + (idx % 2) * 0.22),
          c.rz * (0.86 + (idx % 4) * 0.11),
          6, 4, 17 + idx * 4.1, idx < c.n
        );
        g.transformSince(s, x, y, z, Math.sin(idx * 2.3) * 0.16, Math.cos(idx * 5.7) * 0.55, Math.sin(idx * 3.7) * 0.14, 1, 1, 1);
        idx++;
      }
    }
    return g.build();
  }

  // Helper to build a spoked wooden wheel facing X axis
  function addSpokedWheel(g, cx, cy, cz, radius, rimThick, spokes, hubR) {
    const ws = g.vertCount();
    g.addTorus(0, 0, 0, radius - rimThick * 0.5, rimThick * 0.65, 20, 7);
    // Outer iron tire band
    g.addCylinder(0, 0, 0, radius, radius, rimThick * 0.9, 20, false);
    // Turned wooden hub
    g.addCylinder(0, 0, 0, hubR, hubR * 0.85, rimThick * 2.4, 12, true);
    const sLen = radius - rimThick * 0.6;
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      g.addRotBox(Math.cos(a) * sLen * 0.5, Math.sin(a) * sLen * 0.5, 0, sLen, 0.042, 0.036, 0, 0, a, 1);
    }
    g.transformSince(ws, cx, cy, cz, 0, Math.PI * 0.5, 0, 1, 1, 1);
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
      for (let i = 0; i < segs; i++) g.addTri(c, 1 + i + 1, 1 + i);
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
      const g = new GeomBuilder();
      g.addCylinder(0, 0.5, 0, 0.5, 0.25, 1, 16, false, 0, 0, 1);
      return g.build();
    },

    // --- Architecture & Dungeon Props (ground contact y = 0) ---
    pillar_fluted() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.18, 0, 0.92, 0.88, 0.36, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.44, 0, 0.76, 0.68, 0.22, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.66, 0, 0.64, 0.50, 0.24, 16, true, 0, 0, 0.8);
      g.addCylinder(0, 2.55, 0, 0.46, 0.40, 3.6, 32, false, 16, 0.042, 0.75);
      g.addCylinder(0, 4.24, 0, 0.48, 0.44, 0.14, 24, true);
      g.addCylinder(0, 4.50, 0, 0.42, 0.64, 0.42, 24, true, 8, 0.038, 0.8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        g.addSphere(Math.cos(a) * 0.56, 4.62, Math.sin(a) * 0.56, 0.16, 0.14, 0.16, 8, 6);
      }
      g.addBoxBevel(0, 4.82, 0, 1.36, 0.24, 1.36, 0.035, 0.25);
      g.addBoxBevel(0, 5.00, 0, 1.48, 0.16, 1.48, 0.03, 0.25);
      return g.build();
    },

    pillar_demon() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.22, 0, 0.90, 0.76, 0.44, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 0.56, 0, 0.68, 0.56, 0.26, 8, true, 0, 0, 0.8);
      g.addCylinder(0, 2.55, 0, 0.50, 0.36, 3.8, 8, true, 0, 0, 0.75);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        g.addRotBox(Math.cos(a) * 0.44, 1.95, Math.sin(a) * 0.44, 0.18, 2.9, 0.24, 0, -a + Math.PI * 0.5, 0, 0.8, 0.65, 0.55);
      }
      g.addCylinder(0, 4.32, 0, 0.44, 0.58, 0.28, 8, true);
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.32, 4.36, 0, 0.17],
          [s * 0.68, 4.78, 0.08, 0.12],
          [s * 0.88, 5.42, 0.16, 0.068],
          [s * 0.62, 5.96, 0.22, 0.018]
        ], 9, true, true);
      }
      g.addCylinder(0, 4.92, 0, 0.26, 0.03, 0.92, 6, true, 0, 0, 1);
      return g.build();
    },

    pillar_bone() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.2, 0, 1.24, 0.4, 1.24, 0.05, 0.8);
      for (let i = 0; i < 6; i++) {
        const y = 0.68 + i * 0.62;
        g.addCylinder(0, y, 0, 0.36, 0.36, 0.46, 10, true, 0, 0, 1);
        g.addCylinder(0, y + 0.28, 0, 0.42, 0.40, 0.14, 10, true, 5, 0.04, 1);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const dx = Math.cos(a), dz = Math.sin(a);
        g.addTube([
          [dx * 0.62, 0.2, dz * 0.62, 0.11],
          [dx * 0.52, 0.9, dz * 0.52, 0.08],
          [dx * 0.34, 1.5, dz * 0.34, 0.06]
        ], 6, true, true);
      }
      g.addBoxBevel(0, 4.46, 0, 1.15, 0.32, 1.15, 0.04, 0.8);
      return g.build();
    },

    pew() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.46, 0.02, 2.32, 0.10, 0.56, 0.015, 0.8);
      g.addBox(0, 0.20, -0.06, 2.24, 0.08, 0.12, 0.8);
      g.addRotBox(0, 0.86, -0.22, 2.32, 0.68, 0.085, -0.14, 0, 0, 0.8);
      g.addRotBoxBevel(0, 1.23, -0.27, 2.38, 0.10, 0.14, 0.018, -0.14, 0, 0, 0.8);
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 1.10, 0.24, 0.02, 0.13, 0.48, 0.64, 0.018, 1);
        g.addBox(s * 1.10, 0.72, -0.18, 0.13, 0.52, 0.34, 1);
        g.addBox(s * 1.10, 1.06, -0.22, 0.16, 0.24, 0.28, 1, 0.68, 0.68);
        g.addCylinder(s * 1.10, 1.26, -0.22, 0.09, 0.015, 0.26, 6, true);
      }
      return g.build();
    },

    pew_broken() {
      const g = new GeomBuilder();
      g.addRotBox(-0.18, 0.34, 0.06, 1.56, 0.09, 0.52, 0.08, 0.06, -0.20, 0.8);
      g.addRotBox(-0.22, 0.72, -0.18, 1.48, 0.62, 0.08, -0.26, 0.08, -0.22, 0.8);
      g.addRotBox(-0.92, 0.22, 0.02, 0.13, 0.46, 0.62, 0, 0.06, -0.12, 1);
      g.addRotBox(-0.92, 0.68, -0.16, 0.13, 0.48, 0.30, 0, 0.06, -0.12, 1);
      g.addRotBox(0.76, 0.05, 0.24, 0.88, 0.07, 0.22, 0.02, 0.42, 0.04, 0.9);
      g.addRotBox(0.68, 0.05, -0.22, 0.72, 0.07, 0.18, 0, -0.58, 0, 0.9);
      g.addRotBox(1.06, 0.12, -0.02, 0.14, 0.22, 0.56, 0.12, 0.24, 1.38, 1);
      return g.build();
    },

    altar() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.12, 0, 3.2, 0.24, 1.7, 0.035, 0.6);
      g.addBoxBevel(0, 0.64, 0, 2.5, 0.80, 1.18, 0.03, 0.7);
      for (let i = -1; i <= 1; i++) g.addBoxBevel(i * 0.82, 0.64, 0.60, 0.18, 0.76, 0.10, 0.018, 1);
      g.addBoxBevel(0, 1.14, 0, 2.78, 0.20, 1.42, 0.035, 0.65);
      for (const s of [-1, 1]) {
        g.addCylinder(s * 1.0, 1.38, 0, 0.10, 0.05, 0.30, 8, true);
        g.addCylinder(s * 1.0, 1.56, 0, 0.035, 0.035, 0.20, 6, true);
      }
      return g.build();
    },

    // D2R domed clay/stone forge hearth (open firebox +Z, tall chimney for renderer smoke)
    forge_dome() {
      return buildForgeHearth(true);
    },

    // Low broad Rogue Encampment clay hearth dome (open firebox +Z, Screenshot 2)
    forge_hearth_open() {
      return buildForgeHearth(false);
    },

    // Mounded glowing coal/ember bed for inside forge firebox (strictly y >= 0.0, compact firebox footprint)
    forge_coals() {
      const g = new GeomBuilder();
      // Compact low mound fitting cleanly inside forge_dome firebox above the front stone shelf (|x|<=0.46, |z|<=0.30, y=0..0.23)
      g.addLoft([
        { y: 0.00, rx: 0.42, rz: 0.27, mod: (a) => 1.0 + Math.sin(a * 7) * 0.06 },
        { y: 0.08, rx: 0.37, rz: 0.24, mod: (a) => 1.0 + Math.cos(a * 6 + 0.4) * 0.07 },
        { y: 0.16, rx: 0.23, rz: 0.15, mod: (a) => 1.0 + Math.sin(a * 5) * 0.08 },
        { y: 0.22, rx: 0.07, rz: 0.045 }
      ], 14, 1.0, { capBot: true, capTop: true });
      // Jagged flat-bottomed coal chunks piled strictly inside mound footprint (all cy >= 0.085, flatBottom = true)
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.3;
        const tier = i % 3;
        const r = 0.09 + tier * 0.095;
        const cy = 0.090 + (2 - tier) * 0.052;
        g.addFacetedRock(
          Math.cos(a) * r,
          cy,
          Math.sin(a) * r * 0.62,
          0.058 + (i % 2) * 0.018, 0.042, 0.050, 5, 4, 80 + i * 3.1, true
        );
      }
      // Guarantee zero vertices dip below y = 0.0 (no drooping skirt onto dirt floor)
      for (let k = 1; k < g.pos.length; k += 3) {
        if (g.pos[k] < 0.0) g.pos[k] = 0.0;
      }
      return g.build();
    },

    anvil() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.24, 0, 0.36, 0.32, 0.48, 12, true);
      g.addBoxBevel(0, 0.54, 0, 0.56, 0.14, 0.34, 0.022, 1);
      g.addBoxBevel(0, 0.72, 0, 0.34, 0.26, 0.22, 0.02, 1);
      g.addBoxBevel(0.06, 0.92, 0, 0.68, 0.18, 0.28, 0.022, 1);
      const s = g.vertCount();
      g.addCylinder(0, 0, 0, 0.12, 0.018, 0.38, 10, true);
      g.transformSince(s, 0.54, 0.91, 0, 0, 0, -Math.PI * 0.5, 1, 1, 0.85);
      return g.build();
    },

    lean_to() {
      const g = new GeomBuilder();
      // Rough timber corner posts seated on river boulders
      const postSpecs = [[-1.98, 1.20, 2.48], [1.98, 1.20, 2.48], [-1.98, -1.20, 3.36], [1.98, -1.20, 3.36]];
      for (let k = 0; k < postSpecs.length; k++) {
        const [px, pz, ph] = postSpecs[k];
        g.addFacetedRock(px, 0.10, pz, 0.24, 0.16, 0.24, 7, 5, 12 + k, true);
        g.addTube([
          [px, 0.14, pz, 0.13],
          [px + (k % 2 ? -0.04 : 0.04), ph * 0.52, pz + 0.03, 0.11],
          [px, ph + 0.14, pz, 0.10]
        ], 7, true, true);
      }
      // Diagonal knee-braces & rough cross-purlins
      for (const sx of [-1, 1]) {
        g.addRotBox(sx * 1.56, 2.18, 1.20, 0.10, 0.88, 0.10, 0, 0, sx * 0.78, 1);
        g.addRotBox(sx * 1.98, 2.46, 0.78, 0.10, 0.88, 0.10, 0.78, 0, 0, 1);
        g.addRotBox(sx * 1.98, 2.98, -0.78, 0.10, 0.88, 0.10, -0.78, 0, 0, 1);
      }
      g.addTube([[-2.28, 2.52, 1.20, 0.095], [0, 2.50, 1.22, 0.105], [2.28, 2.54, 1.20, 0.095]], 7, true, true);
      g.addTube([[-2.28, 3.36, -1.20, 0.105], [0, 3.38, -1.22, 0.095], [2.28, 3.35, -1.20, 0.105]], 7, true, true);
      // Center rafter beam
      g.addTube([[-2.22, 2.94, 0.0, 0.085], [0, 2.95, 0.02, 0.08], [2.22, 2.93, -0.02, 0.085]], 7, true, true);

      // 30 irregular crooked saplings & bundled thatch reed roof (Screenshot 2!)
      for (let i = 0; i < 30; i++) {
        const t = i / 29;
        const px = -2.32 + t * 4.64 + Math.sin(i * 4.7) * 0.05;
        const lean = Math.sin(i * 7.3) * 0.08;
        const r = 0.042 + (i % 3) * 0.011;
        const yOff = (i % 2) * 0.03 + Math.cos(i * 5.1) * 0.022;
        const zFront = 1.62 + Math.sin(i * 3.9) * 0.18;
        const zBack = -1.62 + Math.cos(i * 2.7) * 0.14;
        g.addTube([
          [px - lean * 0.5, 3.60 + yOff, zBack, r],
          [px + lean * 0.4, 3.00 + yOff * 0.5, 0.0, r * 1.08],
          [px + lean, 2.38 + yOff, zFront, r * 0.78]
        ], 6, true, true);
      }
      // Subtle thatched reed layer panels resting over rafters
      g.addCurvedShell(4, 10, (u, v) => {
        const x = (u - 0.5) * 4.68;
        const z = -1.52 + v * 3.08;
        const y = 3.58 - v * 1.18 + Math.sin(u * 23 + v * 9) * 0.045;
        return [x, y, z];
      }, 0.06, 1.4);
      // Cross lashing poles holding thatch
      g.addTube([[-2.34, 3.30, -0.56, 0.052], [0, 3.28, -0.54, 0.048], [2.34, 3.31, -0.58, 0.052]], 6, true, true);
      g.addTube([[-2.34, 2.78, 0.64, 0.050], [0, 2.76, 0.66, 0.048], [2.34, 2.79, 0.62, 0.050]], 6, true, true);
      return g.build();
    },

    barrel() {
      const g = new GeomBuilder();
      g.addLathe([
        [0.01, 0.0],
        [0.31, 0.0],
        [0.37, 0.24],
        [0.40, 0.50],
        [0.37, 0.76],
        [0.31, 0.98],
        [0.27, 0.98],
        [0.27, 0.92],
        [0.01, 0.92]
      ], 16, 1);
      g.addCylinder(0, 0.16, 0, 0.362, 0.382, 0.055, 16, false);
      g.addCylinder(0, 0.50, 0, 0.408, 0.408, 0.045, 16, false);
      g.addCylinder(0, 0.82, 0, 0.382, 0.362, 0.055, 16, false);
      return g.build();
    },

    crate() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.45, 0, 0.88, 0.88, 0.88, 0.015, 1);
      for (const sx of [-0.41, 0.41]) {
        for (const sz of [-0.41, 0.41]) g.addBoxBevel(sx, 0.45, sz, 0.11, 0.92, 0.11, 0.012, 1);
      }
      g.addRotBox(0, 0.45, 0.45, 0.96, 0.095, 0.045, 0, 0, 0.78, 1);
      g.addRotBox(0, 0.45, -0.45, 0.96, 0.095, 0.045, 0, 0, -0.78, 1);
      return g.build();
    },

    urn() {
      const g = new GeomBuilder();
      g.addLathe([
        [0.01, 0.0],
        [0.19, 0.0],
        [0.17, 0.12],
        [0.34, 0.40],
        [0.33, 0.66],
        [0.16, 0.84],
        [0.21, 0.98],
        [0.15, 0.98],
        [0.13, 0.84],
        [0.01, 0.84]
      ], 16, 1);
      // Curved amphora ear handles (Screenshot 4)
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.25, 0.68, 0, 0.028],
          [s * 0.36, 0.76, 0, 0.026],
          [s * 0.34, 0.88, 0, 0.024],
          [s * 0.18, 0.89, 0, 0.024]
        ], 6, true, true);
      }
      return g.build();
    },

    cart() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.68, 0, 1.54, 0.14, 2.32, 0.018, 0.7);
      for (const s of [-0.72, 0.72]) {
        g.addBox(s, 0.92, 0, 0.09, 0.10, 2.32, 0.7);
        g.addBox(s, 1.12, 0, 0.09, 0.10, 2.32, 0.7);
        for (const pz of [-0.95, -0.32, 0.32, 0.95]) g.addBox(s, 0.94, pz, 0.10, 0.48, 0.10, 1);
      }
      g.addBox(0, 0.96, -1.12, 1.52, 0.46, 0.10, 0.7);
      g.addBox(-0.48, 0.60, 1.68, 0.10, 0.10, 1.24, 1);
      g.addBox(0.48, 0.60, 1.68, 0.10, 0.10, 1.24, 1);
      g.addBox(0, 0.54, -0.10, 1.88, 0.11, 0.11, 1);

      const bar = g.vertCount();
      g.addLathe([[0.01, -0.48], [0.30, -0.48], [0.36, -0.24], [0.39, 0], [0.36, 0.24], [0.30, 0.48], [0.01, 0.48]], 14, 1);
      g.addCylinder(0, -0.26, 0, 0.365, 0.375, 0.06, 14, false);
      g.addCylinder(0, 0.26, 0, 0.375, 0.365, 0.06, 14, false);
      g.transformSince(bar, 0, 1.08, -0.28, 0, 0, Math.PI * 0.5, 1, 1, 1);

      for (const s of [-0.90, 0.90]) addSpokedWheel(g, s, 0.54, -0.10, 0.54, 0.085, 8, 0.12);
      return g.build();
    },

    // D2R merchant wooden wagon with 4 spoked wheels, arched canopy & cargo (Screenshot 4)
    wooden_wagon() {
      const g = new GeomBuilder();
      // Front & rear timber axles
      g.addBox(0, 0.46, 1.18, 1.98, 0.12, 0.12, 1);
      g.addBox(0, 0.58, -1.04, 2.02, 0.14, 0.14, 1);
      // Reach beam + pull shafts extending +Z
      g.addBox(0, 0.52, 0.10, 0.16, 0.12, 2.50, 1);
      for (const s of [-0.42, 0.42]) {
        g.addTube([[s, 0.50, 1.18, 0.055], [s * 0.85, 0.44, 2.38, 0.048]], 6, true, true);
      }
      g.addBox(0, 0.48, 1.56, 0.92, 0.09, 0.09, 1);

      // 4 authentic multi-spoked wooden wheels (larger rear, smaller front!)
      for (const s of [-0.98, 0.98]) {
        addSpokedWheel(g, s, 0.58, -1.04, 0.58, 0.095, 10, 0.13);
        addSpokedWheel(g, s, 0.46, 1.18, 0.46, 0.085, 8, 0.115);
      }

      // Planked wagon bed (y=0.72) & paneled side walls with framing battens
      g.addBoxBevel(0, 0.74, 0.0, 1.66, 0.14, 3.06, 0.018, 0.7);
      for (const s of [-0.80, 0.80]) {
        g.addBox(s, 1.08, 0.0, 0.08, 0.62, 2.98, 0.75);
        for (const pz of [-1.42, -0.50, 0.48, 1.42]) {
          g.addBoxBevel(s * 1.03, 1.24, pz, 0.10, 0.96, 0.10, 0.012, 1);
        }
        // Upper window lattice posts / side rail
        g.addBox(s, 1.68, 0.0, 0.09, 0.10, 3.02, 0.8);
      }
      // Front driver bench & rear tailgate panel
      g.addBox(0, 1.12, -1.46, 1.62, 0.68, 0.09, 0.75);
      g.addBox(0, 1.04, 1.46, 1.62, 0.48, 0.09, 0.75);
      g.addBoxBevel(0, 1.12, 1.22, 1.54, 0.09, 0.38, 0.015, 0.8);

      // Arched timber ribs & draped weathered canvas canopy roof (Screenshot 4)
      for (const hz of [-1.32, -0.44, 0.44, 1.12]) {
        const hoop = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI;
          hoop.push([Math.cos(a) * 0.84, 1.72 + Math.sin(a) * 0.66, hz, 0.042]);
        }
        g.addTube(hoop, 6, true, true);
      }
      // Canopy draped cloth shell with gentle sag between hoops
      g.addCurvedShell(10, 14, (u, v) => {
        const z = -1.40 + u * 2.60;
        const a = v * Math.PI;
        const sag = Math.abs(Math.sin(u * Math.PI * 3)) * 0.025;
        return [Math.cos(a) * (0.88 - sag), 1.70 + Math.sin(a) * (0.72 - sag), z];
      }, 0.045, 1.4);

      // Cargo strapped on roof/bed: horizontal barrel & burlap sacks
      const b1 = g.vertCount();
      g.addLathe([[0.01, -0.38], [0.24, -0.38], [0.29, 0], [0.24, 0.38], [0.01, 0.38]], 12, 1);
      g.transformSince(b1, -0.32, 2.48, -0.68, 0, 0.25, Math.PI * 0.5, 1, 1, 1);
      const b2 = g.vertCount();
      g.addLathe([[0.01, -0.34], [0.22, -0.34], [0.27, 0], [0.22, 0.34], [0.01, 0.34]], 12, 1);
      g.transformSince(b2, 0.28, 2.46, -0.22, 0, -0.18, Math.PI * 0.5, 1, 1, 1);
      g.addSphere(0.10, 2.42, 0.44, 0.36, 0.22, 0.28, 9, 6);
      g.addBoxBevel(-0.34, 0.98, -0.82, 0.56, 0.48, 0.56, 0.015, 1);
      return g.build();
    },

    // D2R stone well with rough stacked stone curb & windlass crossbeam (Screenshot 4)
    stone_well() {
      const g = new GeomBuilder();
      // Ground apron cobblestones
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        g.addFacetedRock(Math.cos(a) * 1.18, 0.05, Math.sin(a) * 1.18, 0.24, 0.08, 0.22, 6, 4, 30 + i * 2.1, true);
      }
      // Low octagonal stacked-stone well curb wall around deep dark shaft opening
      const courses = [0.16, 0.42, 0.68];
      let idx = 0;
      for (const cy of courses) {
        const n = 12;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + (idx % 2) * 0.22;
          const s = g.vertCount();
          g.addFacetedRock(0, 0, 0, 0.30, 0.155, 0.24, 6, 4, 50 + idx * 3.7, false);
          g.transformSince(s, Math.cos(a) * 0.88, cy, Math.sin(a) * 0.88, 0, -a + Math.PI * 0.5, 0, 1, 1, 1);
          idx++;
        }
      }
      // Recessed stone inner curb liner + dark water shaft bottom at y=0.06
      g.addCylinder(0, 0.42, 0, 0.66, 0.66, 0.80, 12, false);
      g.addCylinder(0, 0.05, 0, 0.68, 0.68, 0.10, 12, true);
      // Weathered beveled coping cap stones around lip
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.addRotBoxBevel(Math.cos(a) * 0.88, 0.85, Math.sin(a) * 0.88, 0.72, 0.12, 0.38, 0.02, 0, -a + Math.PI * 0.5, 0, 0.7);
      }
      // Rugged timber windlass posts, roller beam, crank & suspended wooden bucket
      for (const s of [-0.94, 0.94]) {
        g.addBoxBevel(s, 1.56, 0, 0.13, 1.48, 0.13, 0.015, 0.8);
      }
      const roller = g.vertCount();
      g.addCylinder(0, 0, 0, 0.09, 0.09, 1.98, 10, true);
      g.transformSince(roller, 0, 2.08, 0, 0, 0, Math.PI * 0.5, 1, 1, 1);
      // Crank handle
      g.addBox(1.06, 2.08, 0.08, 0.04, 0.04, 0.22, 1);
      g.addBox(1.18, 2.08, 0.18, 0.22, 0.045, 0.045, 1);
      // Rope & hanging bucket near rim
      g.addCylinder(0, 1.62, 0, 0.018, 0.018, 0.94, 6, false);
      g.addLathe([[0.01, 0.98], [0.16, 0.98], [0.20, 1.24], [0.18, 1.24], [0.14, 1.02], [0.01, 1.02]], 10, 1);
      g.addTube([[-0.18, 1.22, 0, 0.012], [0, 1.38, 0, 0.012], [0.18, 1.22, 0, 0.012]], 4);
      return g.build();
    },

    // D2R wrought-iron tripod encampment fire brazier (Screenshots 2 & 4)
    tripod_brazier() {
      const g = new GeomBuilder();
      // 3 splayed forged wrought-iron tripod legs anchored cleanly at y = 0
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI * 0.16;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addTube([
          [ca * 0.56, 0.00, sa * 0.56, 0.036],
          [ca * 0.44, 0.48, sa * 0.44, 0.030],
          [ca * 0.28, 1.02, sa * 0.28, 0.028],
          [ca * 0.22, 1.28, sa * 0.22, 0.032],
          [ca * 0.46, 1.54, sa * 0.46, 0.026]
        ], 7, true, true);
        // Flat iron foot pad seated at y = 0
        g.addCylinder(ca * 0.56, 0.02, sa * 0.56, 0.068, 0.056, 0.04, 6, true);
      }
      // Stabilizing forged iron collar rings (horizontal plane -> rotate Torus by PI/2 around X)
      const r1 = g.vertCount();
      g.addTorus(0, 0, 0, 0.42, 0.022, 16, 6);
      g.transformSince(r1, 0, 0.54, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      const r2 = g.vertCount();
      g.addTorus(0, 0, 0, 0.27, 0.024, 16, 6);
      g.transformSince(r2, 0, 1.06, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // Forged flared open-bar iron fire basket
      const r3 = g.vertCount();
      g.addTorus(0, 0, 0, 0.36, 0.024, 18, 6);
      g.transformSince(r3, 0, 1.32, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      const r4 = g.vertCount();
      g.addTorus(0, 0, 0, 0.46, 0.028, 18, 6);
      g.transformSince(r4, 0, 1.54, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addTube([
          [ca * 0.14, 1.16, sa * 0.14, 0.018],
          [ca * 0.36, 1.32, sa * 0.36, 0.018],
          [ca * 0.46, 1.58, sa * 0.46, 0.016]
        ], 5, true, true);
      }
      // Solid iron pan floor + mounded coal/ember bed inside basket
      g.addCylinder(0, 1.22, 0, 0.18, 0.32, 0.10, 12, true);
      g.addSphere(0, 1.38, 0, 0.31, 0.15, 0.31, 10, 7, (dx, dy, dz) => 1 + Math.sin(dx * 12 + dz * 9) * 0.14);
      return g.build();
    },

    brazier() {
      const g = new GeomBuilder();
      // Upgraded wrought-iron tripod base + octagonal stone collar + forged ember basket
      g.addCylinder(0, 0.09, 0, 0.44, 0.38, 0.18, 8, true);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addTube([
          [ca * 0.36, 0.16, sa * 0.36, 0.048],
          [ca * 0.24, 0.56, sa * 0.24, 0.038],
          [ca * 0.36, 0.96, sa * 0.36, 0.036],
          [ca * 0.52, 1.28, sa * 0.52, 0.030]
        ], 7, true, true);
      }
      g.addCylinder(0, 0.54, 0, 0.26, 0.26, 0.06, 12, true);
      g.addLathe([
        [0.01, 0.92],
        [0.26, 0.92],
        [0.48, 1.16],
        [0.54, 1.34],
        [0.44, 1.34],
        [0.26, 1.08],
        [0.01, 1.08]
      ], 14, 1);
      g.addSphere(0, 1.19, 0, 0.38, 0.17, 0.38, 10, 6, (dx, dy, dz) => 1 + Math.cos(dx * 11 - dz * 13) * 0.12);
      return g.build();
    },

    torch_stand() {
      const g = new GeomBuilder();
      // Sleek wrought-iron 3-footed cresset torch stand
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        g.addTube([
          [Math.cos(a) * 0.34, 0.0, Math.sin(a) * 0.34, 0.028],
          [Math.cos(a) * 0.20, 0.18, Math.sin(a) * 0.20, 0.026],
          [Math.cos(a) * 0.07, 0.38, Math.sin(a) * 0.07, 0.024]
        ], 6, true, true);
      }
      g.addCylinder(0, 1.10, 0, 0.052, 0.042, 1.88, 10, true);
      g.addCylinder(0, 1.98, 0, 0.08, 0.16, 0.16, 10, true);
      const ring = g.vertCount();
      g.addTorus(0, 0, 0, 0.19, 0.018, 14, 6);
      g.transformSince(ring, 0, 2.24, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.addTube([
          [Math.cos(a) * 0.11, 1.98, Math.sin(a) * 0.11, 0.016],
          [Math.cos(a) * 0.19, 2.22, Math.sin(a) * 0.19, 0.015],
          [Math.cos(a) * 0.22, 2.34, Math.sin(a) * 0.22, 0.011]
        ], 5, true, true);
      }
      g.addSphere(0, 2.09, 0, 0.13, 0.09, 0.13, 8, 5);
      return g.build();
    },

    chest_base() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.26, 0, 1.12, 0.52, 0.72, 0.018, 1);
      for (const sx of [-0.50, 0.50]) g.addBoxBevel(sx, 0.26, 0, 0.10, 0.54, 0.76, 0.012, 1);
      g.addBoxBevel(0, 0.44, 0.37, 0.18, 0.20, 0.06, 0.01, 1);
      return g.build();
    },

    chest_lid() {
      // Pivoted along back hinge edge (z = -0.36, y = 0)
      const g = new GeomBuilder();
      g.addBox(0, 0.10, 0.36, 1.14, 0.20, 0.74, 1, 0.96, 0.84);
      g.addBox(0, 0.24, 0.36, 1.10, 0.12, 0.50, 1, 0.96, 0.72);
      for (const sx of [-0.50, 0.50]) g.addBox(sx, 0.14, 0.36, 0.10, 0.28, 0.76, 1, 1.0, 0.82);
      return g.build();
    },

    shrine() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.14, 0, 0.86, 0.72, 0.28, 6, true);
      g.addCylinder(0, 0.42, 0, 0.62, 0.50, 0.32, 6, true);
      g.addCylinder(0, 1.55, 0, 0.38, 0.24, 2.0, 6, true);
      g.addCylinder(0, 2.75, 0, 0.24, 0.02, 0.50, 6, true);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        g.addRotBoxBevel(Math.cos(a) * 0.48, 1.35, Math.sin(a) * 0.48, 0.10, 0.95, 0.10, 0.015, 0, -a, 0.18, 1);
      }
      return g.build();
    },

    // Low sunken ancient carved stone waypoint ring flush with ground (height ~0.085, ZERO sci-fi manhole!)
    waypoint_pad() {
      const g = new GeomBuilder();
      // Low recessed central carved slab seated almost flush with soil
      g.addCylinder(0, 0.020, 0, 1.18, 1.14, 0.04, 16, true, 0, 0, 0.55);
      // Slight low weathered inner rune-rim ring
      const rim = g.vertCount();
      g.addTorus(0, 0, 0, 1.02, 0.026, 20, 6);
      g.transformSince(rim, 0, 0.042, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // 12 irregular settled beveled ancient ring stones forming weathered outer circle
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.sin(i * 4.3) * 0.06;
        const r = 1.40 + Math.cos(i * 5.7) * 0.06;
        const w = 0.62 + (i % 3) * 0.08;
        const h = 0.072 + (i % 2) * 0.016;
        const d = 0.44 + ((i + 1) % 3) * 0.05;
        const s = g.vertCount();
        g.addBoxBevel(0, h * 0.5, 0, w, h, d, 0.022, 0.65);
        g.transformSince(s, Math.cos(a) * r, 0, Math.sin(a) * r, Math.sin(i * 3.1) * 0.025, -a + Math.PI * 0.5, Math.cos(i * 2.7) * 0.022, 1, 1, 1);
      }
      // 4 slightly proud cardinal cracked monolith wedge markers
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.38;
        g.addRotBoxBevel(Math.cos(a) * 1.66, 0.038, Math.sin(a) * 1.66, 0.28, 0.085, 0.24, 0.02, 0, -a, 0, 0.7);
      }
      return g.build();
    },

    portal_ring() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.14, 0, 2.68, 0.28, 0.96, 0.03, 0.65);
      g.addBoxBevel(0, 0.34, 0, 2.38, 0.14, 0.80, 0.02, 0.65);
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 1.02, 0.56, 0, 0.56, 0.32, 0.64, 0.025, 0.75);
        g.addBoxBevel(s * 1.02, 1.56, 0, 0.44, 1.72, 0.50, 0.02, 0.75);
        g.addBox(s * 1.02, 1.56, 0.24, 0.24, 1.66, 0.12, 0.75);
        g.addBox(s * 1.02, 1.56, -0.24, 0.24, 1.66, 0.12, 0.75);
        g.addBoxBevel(s * 1.02, 2.46, 0, 0.56, 0.22, 0.64, 0.025, 0.75);
      }
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        const a = t * Math.PI;
        const px = Math.cos(a) * 1.02;
        const py = 2.48 + Math.sin(a) * 0.92 + (1 - Math.abs(t - 0.5) * 2) * 0.26;
        g.addRotBoxBevel(px, py, 0, 0.38, 0.42, 0.52, 0.025, 0, 0, a - Math.PI * 0.5, 0.75);
      }
      g.addBoxBevel(0, 3.66, 0, 0.44, 0.56, 0.62, 0.03, 0.75);
      return g.build();
    },

    sarcophagus() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0.36, 0, 1.20, 0.72, 2.35, 0.03, 0.7);
      g.addBoxBevel(0, 0.82, 0, 1.30, 0.20, 2.48, 0.03, 0.7);
      g.addBoxBevel(0, 0.98, 0, 0.96, 0.14, 2.08, 0.025, 0.7);
      g.addBox(0, 1.07, -0.15, 0.14, 0.06, 1.32, 1);
      g.addBox(0, 1.07, 0.22, 0.56, 0.06, 0.14, 1);
      return g.build();
    },

    rock() {
      const g = new GeomBuilder();
      g.addFacetedRock(0, 0.36, 0, 0.76, 0.50, 0.66, 9, 7, 13, true);
      return g.build();
    },

    moss_boulder() {
      const g = new GeomBuilder();
      // Main fractured multifaceted dark-fantasy boulder grounded cleanly at y = 0
      g.addFacetedRock(0, 0.46, 0, 0.88, 0.62, 0.74, 10, 7, 71, true);
      // 2 secondary nestled flank rocks
      g.addFacetedRock(0.68, 0.24, 0.28, 0.38, 0.30, 0.34, 7, 5, 83, true);
      g.addFacetedRock(-0.56, 0.18, -0.34, 0.32, 0.24, 0.30, 7, 5, 97, true);
      return g.build();
    },

    tree_dead() {
      const g = new GeomBuilder();
      g.addTube([
        [0, 0.0, 0, 0.36],
        [0.10, 0.8, 0.06, 0.26],
        [-0.08, 2.1, -0.05, 0.20],
        [0.08, 3.2, 0.05, 0.13],
        [0.02, 4.1, -0.04, 0.08],
        [0.14, 4.7, 0.08, 0.028]
      ], 8, true, true);
      // 5 gnarled gripping roots anchored to y=0
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        g.addTube([
          [Math.cos(a) * 0.20, 0.58, Math.sin(a) * 0.20, 0.13],
          [Math.cos(a) * 0.58, 0.20, Math.sin(a) * 0.58, 0.085],
          [Math.cos(a) * 0.96, 0.02, Math.sin(a) * 0.96, 0.036]
        ], 6, true, true);
      }
      // Crooked primary + secondary skeletal branches
      const branches = [
        [[0.02, 2.0, 0.0, 0.12], [0.68, 2.65, 0.32, 0.075], [1.28, 3.25, 0.48, 0.038], [1.58, 3.72, 0.62, 0.015]],
        [[0.68, 2.65, 0.32, 0.058], [0.95, 3.28, 0.02, 0.028], [1.14, 3.68, -0.18, 0.012]],
        [[-0.06, 2.4, -0.04, 0.11], [-0.78, 3.0, -0.22, 0.065], [-1.36, 3.65, -0.45, 0.026], [-1.62, 4.10, -0.58, 0.012]],
        [[-0.78, 3.0, -0.22, 0.05], [-1.05, 3.55, 0.24, 0.022]],
        [[0.04, 3.2, 0.03, 0.085], [-0.36, 3.9, 0.48, 0.048], [-0.62, 4.5, 0.84, 0.018]],
        [[0.05, 3.4, -0.02, 0.075], [0.56, 4.1, -0.48, 0.042], [0.92, 4.65, -0.78, 0.016]]
      ];
      for (const br of branches) g.addTube(br, 6, true, true);
      return g.build();
    },

    // Lush dark-fantasy gnarled living oak tree (ground y = 0)
    oak_tree_living() {
      const g = new GeomBuilder();
      // Thick gnarled tapering oak trunk
      g.addTube([
        [0, 0.0, 0, 0.56],
        [0.08, 0.9, 0.04, 0.42],
        [-0.06, 1.9, -0.04, 0.34],
        [0.04, 2.8, 0.02, 0.26],
        [0.00, 3.6, 0.00, 0.15]
      ], 9, true, true);
      // 6 flaring buttress roots melting into soil at y = 0
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.sin(i * 2.1) * 0.18;
        g.addTube([
          [Math.cos(a) * 0.34, 0.68, Math.sin(a) * 0.34, 0.18],
          [Math.cos(a) * 0.84, 0.22, Math.sin(a) * 0.84, 0.11],
          [Math.cos(a) * 1.38, 0.02, Math.sin(a) * 1.38, 0.045]
        ], 6, true, true);
      }
      // 5 wide forked spreading boughs supporting canopy masses
      const boughs = [
        [[0.02, 2.4, 0.04, 0.20], [0.92, 3.1, 0.56, 0.13], [1.68, 3.7, 0.86, 0.07]],
        [[-0.04, 2.5, -0.02, 0.19], [-1.02, 3.2, -0.34, 0.12], [-1.72, 3.85, -0.62, 0.06]],
        [[0.02, 2.6, -0.05, 0.17], [0.34, 3.35, -1.04, 0.11], [0.56, 4.05, -1.62, 0.06]],
        [[-0.02, 2.7, 0.05, 0.16], [-0.46, 3.4, 0.98, 0.10], [-0.72, 4.10, 1.54, 0.05]],
        [[0.02, 3.1, 0.00, 0.16], [0.22, 4.0, 0.16, 0.10], [0.10, 4.75, -0.08, 0.05]]
      ];
      for (const b of boughs) g.addTube(b, 6, true, true);

      // 9 layered irregular organic leaf canopy clusters (zero smooth spheres/cones!)
      const clusters = [
        [0.0,   4.95,  0.0,   1.48, 0.92, 1.42, 11],
        [1.58,  3.95,  0.76,  1.22, 0.78, 1.15, 22],
        [-1.62, 4.05, -0.58,  1.28, 0.82, 1.18, 33],
        [0.52,  4.25, -1.52,  1.16, 0.76, 1.10, 44],
        [-0.72, 4.30,  1.42,  1.18, 0.74, 1.12, 55],
        [1.12,  4.65, -0.88,  1.05, 0.70, 1.02, 66],
        [-1.08, 4.60,  0.86,  1.06, 0.72, 1.04, 77],
        [0.78,  3.65,  1.32,  0.92, 0.62, 0.88, 88],
        [-0.18, 5.48,  0.14,  1.04, 0.72, 0.98, 99]
      ];
      for (const [cx, cy, cz, rx, ry, rz, seed] of clusters) {
        g.addDisplacedRock(cx, cy, cz, rx, ry, rz, 10, 7, seed, 0.52, false);
      }
      return g.build();
    },

    // Lush soft arched meadow grass cluster (replaces spiky cones!)
    grass_tuft() {
      const g = new GeomBuilder();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.sin(i * 5.7) * 0.25;
        const rad = 0.03 + (i % 3) * 0.068;
        const h = 0.16 + (i % 4) * 0.048 + (i % 2) * 0.025;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.056, 0.14 + (i % 3) * 0.05, 0.045, 4);
      }
      return g.build();
    },

    grass_tuft_lush() {
      const g = new GeomBuilder();
      // Broad lush meadow cluster (24 softly arched varied blades, r ~0.46–0.58)
      // Inner upright core keeps tufts dense from isometric overhead camera
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.sin(i * 3.1) * 0.25;
        const rad = 0.03 + (i % 2) * 0.055;
        const h = 0.24 + (i % 3) * 0.048;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.064, 0.14 + (i % 2) * 0.045, 0.042, 4);
      }
      // Mid overlapping arch ring
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.18 + Math.cos(i * 4.7) * 0.24;
        const rad = 0.11 + (i % 3) * 0.072;
        const h = 0.20 + (i % 4) * 0.038;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.072, 0.22 + (i % 3) * 0.052, 0.058, 4);
      }
      // Outer broad gracefully sweeping blades (~0.48–0.58 radius)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.37 + Math.sin(i * 5.3) * 0.22;
        const rad = 0.22 + (i % 2) * 0.075;
        const h = 0.17 + (i % 3) * 0.036;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.076, 0.26 + (i % 2) * 0.045, 0.066, 4);
      }
      return g.build();
    },

    grass_clump_tall() {
      const g = new GeomBuilder();
      // Fuller wild tall meadow clump (22 slender gracefully arching blades, r ~0.46–0.58)
      // Upright inner crown stems
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.cos(i * 3.7) * 0.22;
        const rad = 0.035 + (i % 2) * 0.052;
        const h = 0.46 + (i % 3) * 0.088;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.052, 0.18 + (i % 2) * 0.055, 0.075, 5);
      }
      // Sweeping outer tall meadow arcs
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.sin(i * 6.1) * 0.24;
        const rad = 0.10 + (i % 4) * 0.062;
        const h = 0.36 + (i % 5) * 0.064;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.060, 0.24 + (i % 3) * 0.062, 0.102, 5);
      }
      return g.build();
    },

    fern_bush() {
      const g = new GeomBuilder();
      // 10 radial arching woodland fronds with angled pinnae leaflets
      for (let i = 0; i < 10; i++) {
        const yaw = (i / 10) * Math.PI * 2 + (i % 2) * 0.18;
        const len = 0.44 + (i % 3) * 0.08;
        const rise = 0.36 + (i % 2) * 0.09;
        const dx = Math.cos(yaw), dz = Math.sin(yaw);
        const px = -dz, pz = dx;
        // Central stem arch
        const stemPts = [];
        for (let k = 0; k <= 5; k++) {
          const t = k / 5;
          stemPts.push([dx * len * t, rise * Math.sin(t * Math.PI * 0.68), dz * len * t, 0.012 * (1 - t * 0.65)]);
        }
        g.addTube(stemPts, 4, false, true);
        // 6 pairs of angled fern leaflets
        for (let k = 1; k <= 6; k++) {
          const t = k / 6.5;
          const sx = dx * len * t, sy = rise * Math.sin(t * Math.PI * 0.68), sz = dz * len * t;
          const lw = (0.145 * Math.sin(t * Math.PI)) + 0.03;
          for (const side of [-1, 1]) {
            const p0 = [sx, sy, sz];
            const p1 = [sx + dx * 0.048, sy + 0.008, sz + dz * 0.048];
            const tip = [sx + px * side * lw + dx * 0.068, sy - 0.016, sz + pz * side * lw + dz * 0.068];
            g.addDoubleTriFace(p0, p1, tip, 0, 0, 0.5, 0, 1, 1);
          }
        }
      }
      return g.build();
    },

    reed_clump() {
      const g = new GeomBuilder();
      // 12 tall slender gently curving river reeds & 4 cattail heads (Screenshot 3!)
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.sin(i * 3.7) * 0.3;
        const rad = 0.06 + (i % 3) * 0.095;
        const h = 0.72 + (i % 5) * 0.13;
        const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
        const lean = 0.14 + (i % 3) * 0.06;
        const dx = Math.cos(a), dz = Math.sin(a);
        g.addTube([
          [bx, 0.0, bz, 0.020],
          [bx + dx * lean * 0.35, h * 0.52, bz + dz * lean * 0.35, 0.016],
          [bx + dx * lean, h, bz + dz * lean, 0.011]
        ], 5, true, true);
        if (i % 3 === 0) {
          // Iconic cigar-shaped cattail seed head near top
          const ct = g.vertCount();
          g.addCylinder(0, 0, 0, 0.036, 0.034, 0.18, 7, true);
          g.transformSince(ct, bx + dx * lean * 0.85, h - 0.16, bz + dz * lean * 0.85, dz * 0.16, 0, -dx * 0.16, 1, 1, 1);
        }
      }
      // 8 lower ribbon-like rush leaves hugging the base
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.4;
        g.addGrassBlade(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08, a, 0.52 + (i % 3) * 0.12, 0.052, 0.24, 0.11, 4);
      }
      return g.build();
    },

    // --- Stacked Rubble Walls, Bridge & Palisades ---
    stone_low_wall() {
      return buildRubbleWall(1.0, 2.30);
    },

    stone_rubble_wall() {
      return buildRubbleWall(1.05, 2.20);
    },

    // Weathered carved stone bridge parapet segment (length 2.0 along X, height 0.72, Screenshot 3)
    bridge_parapet() {
      const g = new GeomBuilder();
      // Grounded stepped curb plinth
      g.addBoxBevel(0, 0.08, 0, 2.04, 0.16, 0.44, 0.018, 0.7);
      // Ashlar stone wall courses with subtle horizontal seam breaks
      for (let i = 0; i < 4; i++) {
        g.addBoxBevel(-0.75 + i * 0.50, 0.30, 0, 0.48, 0.28, 0.36, 0.016, 0.75);
      }
      for (let i = 0; i < 3; i++) {
        g.addBoxBevel(-0.56 + i * 0.56, 0.51, 0, 0.54, 0.16, 0.35, 0.015, 0.75);
      }
      // Overhanging beveled carved capstone molding slab (y=0.59..0.72)
      g.addBoxBevel(0, 0.655, 0, 2.04, 0.13, 0.46, 0.025, 0.65);
      // Square carved end pillar post & stepped cap at +X end
      g.addBoxBevel(0.96, 0.39, 0, 0.50, 0.78, 0.52, 0.025, 0.7);
      g.addBoxBevel(0.96, 0.81, 0, 0.56, 0.09, 0.58, 0.02, 0.65);
      g.addBox(0.96, 0.89, 0, 0.46, 0.08, 0.48, 0.65, 0.78, 0.78);
      return g.build();
    },

    // Stone arch bridge support span (width 4.0 along X, depth 3.2 along Z, height 1.65, Screenshot 3)
    bridge_arch() {
      const g = new GeomBuilder();
      const halfSpan = 1.48;
      const depth = 3.20;
      const halfD = depth * 0.5;
      // Heavy abutment piers at left & right ends grounded at y=0
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 1.72, 0.825, 0, 0.56, 1.65, depth, 0.03, 0.65);
      }
      // Spandrel infill walls above arch haunches & vault soffit stones (11 radial voussoirs!)
      const segs = 11;
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        const a = t * Math.PI;
        const nextA = ((i + 1) / segs) * Math.PI;
        const prevA = (i / segs) * Math.PI;
        const vx = Math.cos(a) * halfSpan;
        const vy = 0.22 + Math.sin(a) * 1.10;
        const rz = a - Math.PI * 0.5;
        // Front & back protruding arch voussoirs (Screenshot 3 relief!)
        for (const sz of [-1, 1]) {
          g.addRotBoxBevel(vx, vy, sz * (halfD - 0.14), 0.42, 0.32, 0.32, 0.025, 0, 0, rz, 0.72);
        }
        // Keystone emphasized at center
        if (i === 5) {
          for (const sz of [-1, 1]) {
            g.addBoxBevel(0, 1.38, sz * (halfD - 0.10), 0.42, 0.50, 0.36, 0.03, 0.7);
          }
        }
        // Solid stone arch barrel soffit quad connecting front to back
        const x0 = Math.cos(prevA) * halfSpan, y0 = Math.max(0.0, Math.sin(prevA) * 1.14);
        const x1 = Math.cos(nextA) * halfSpan, y1 = Math.max(0.0, Math.sin(nextA) * 1.14);
        g.addFace([x0, y0, -halfD + 0.05], [x1, y1, -halfD + 0.05], [x1, y1, halfD - 0.05], [x0, y0, halfD - 0.05], 0, 0, 0.5, 1.0);
        // Spandrel vertical masonry rising from arch back to deck underside y=1.65
        const topH = Math.max(0.14, 1.65 - (y0 + y1) * 0.5);
        g.addBox((x0 + x1) * 0.5, 1.65 - topH * 0.5, 0, Math.abs(x0 - x1) + 0.06, topH, depth - 0.06, 0.65);
      }
      // Roadway stone slab rim crowning arch
      g.addBoxBevel(0, 1.56, 0, 4.04, 0.18, depth + 0.12, 0.02, 0.6);
      return g.build();
    },

    // Row of 5 sharpened uneven weathered log palisade stakes (Screenshot 2)
    palisade_stakes() {
      const g = new GeomBuilder();
      const heights = [2.18, 2.48, 2.02, 2.58, 2.24];
      for (let i = 0; i < 5; i++) {
        const x = -0.84 + i * 0.42 + Math.sin(i * 4.1) * 0.03;
        const z = Math.cos(i * 5.3) * 0.04;
        const h = heights[i];
        const lean = Math.sin(i * 3.7) * 0.045;
        const s = g.vertCount();
        g.addCylinder(0, h * 0.39, 0, 0.165, 0.15, h * 0.78, 9, true, 0, 0, 0.9);
        // Axe-hewn sharpened point at top
        g.addCylinder(0, h * 0.89, 0, 0.15, 0.015, h * 0.22, 6, true, 0, 0, 0.9);
        g.transformSince(s, x, 0, z, Math.cos(i * 2.9) * 0.03, i * 0.7, lean, 1, 1, 1);
      }
      // Horizontal binding rails & lashed rear bracing stakes
      g.addBoxBevel(0, 1.48, -0.15, 2.12, 0.14, 0.11, 0.015, 0.85);
      g.addBoxBevel(0, 0.62, -0.15, 2.12, 0.13, 0.11, 0.015, 0.85);
      for (const sx of [-0.66, 0.66]) {
        g.addTube([[sx, 1.42, -0.16, 0.075], [sx, 0.02, -0.88, 0.085]], 6, true, true);
      }
      return g.build();
    },

    // Irregular flat organic blood splatter decal resting just above floor (y = 0.025)
    blood_decal() {
      const g = new GeomBuilder();
      const segs = 20;
      const y = 0.025;
      const c = g.addVert(0, y, 0, 0, 1, 0, 0.5, 0.5);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const r = 0.44 + Math.sin(a * 3 + 0.5) * 0.12 + Math.cos(a * 7 - 0.8) * 0.08 + Math.sin(a * 11) * 0.04;
        g.addVert(Math.cos(a) * r, y, Math.sin(a) * r * 0.88, 0, 1, 0, 0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45);
      }
      for (let i = 0; i < segs; i++) g.addTri(c, 1 + i + 1, 1 + i);
      // 3 organic satellite splatter droplets
      const drops = [[0.62, 0.24, 0.11], [-0.56, -0.34, 0.09], [0.22, -0.60, 0.075]];
      for (const [dx, dz, dr] of drops) {
        const dc = g.addVert(dx, y, dz, 0, 1, 0, 0.5, 0.5);
        const ds = g.vertCount();
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rr = dr * (0.85 + Math.sin(a * 3 + dx) * 0.22);
          g.addVert(dx + Math.cos(a) * rr, y, dz + Math.sin(a) * rr, 0, 1, 0, 0.5, 0.5);
        }
        for (let i = 0; i < 8; i++) g.addTri(dc, ds + i + 1, ds + i);
      }
      return g.build();
    },

    wood_planks_pad() {
      const g = new GeomBuilder();
      g.addBox(-0.72, 0.03, 0, 0.14, 0.06, 1.75, 0.8);
      g.addBox(0.72, 0.03, 0, 0.14, 0.06, 1.75, 0.8);
      for (let i = 0; i < 6; i++) {
        const z = -0.75 + i * 0.30;
        g.addRotBox((i % 2 - 0.5) * 0.06, 0.075, z, 1.92 + (i % 2) * 0.14, 0.055, 0.24, 0, ((i % 3) - 1) * 0.03, 0, 0.7);
      }
      return g.build();
    },

    woodpile() {
      const g = new GeomBuilder();
      const log = (x, y, z, len, r, ry) => {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, r, r * 0.92, len, 8, true, 0, 0, 1);
        g.transformSince(s, x, y, z, 0, ry || 0, Math.PI * 0.5, 1, 1, 1);
      };
      for (let i = 0; i < 4; i++) log(0, 0.13, -0.42 + i * 0.28, 1.15 + (i % 2) * 0.1, 0.13, (i % 2 - 0.5) * 0.05);
      for (let i = 0; i < 3; i++) log(0, 0.35, -0.28 + i * 0.28, 1.08 + (i % 2) * 0.12, 0.125, (i % 2 - 0.5) * 0.06);
      for (let i = 0; i < 2; i++) log(0, 0.55, -0.14 + i * 0.28, 1.02, 0.12, 0.03 * (i ? 1 : -1));
      for (const sz of [-0.62, 0.62]) g.addCylinder(0, 0.36, sz, 0.045, 0.03, 0.74, 5, true);
      return g.build();
    },

    weapon_rack() {
      const g = new GeomBuilder();
      for (const sx of [-0.72, 0.72]) {
        g.addBoxBevel(sx, 0.08, 0, 0.12, 0.16, 0.78, 0.015, 0.8);
        g.addRotBox(sx, 0.74, 0.14, 0.10, 1.38, 0.10, -0.20, 0, 0, 0.8);
        g.addRotBox(sx, 0.74, -0.14, 0.10, 1.38, 0.10, 0.20, 0, 0, 0.8);
      }
      g.addBoxBevel(0, 1.34, 0, 1.66, 0.12, 0.14, 0.015, 0.8);
      g.addBoxBevel(0, 0.52, 0, 1.56, 0.10, 0.12, 0.012, 0.8);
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
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.sin(i * 5.1) * 0.3;
        const rad = i < 3 ? 0.18 : 0.38 + (i % 3) * 0.22;
        const sx = 0.16 + (i % 4) * 0.065, sy = 0.11 + (i % 3) * 0.055, sz = 0.15 + ((i + 1) % 4) * 0.06;
        g.addFacetedRock(Math.cos(a) * rad, sy * 0.70 + (i < 3 ? 0.12 : 0), Math.sin(a) * rad, sx, sy, sz, 7, 5, 70 + i * 4.3, true);
      }
      const dr = g.vertCount();
      g.addCylinder(0, 0, 0, 0.26, 0.25, 0.68, 12, true, 8, 0.025, 0.8);
      g.transformSince(dr, 0.38, 0.22, -0.22, 0.28, 0.62, Math.PI * 0.48, 1, 1, 1);
      return g.build();
    },

    weapons_debris() {
      const g = new GeomBuilder();
      const ax = g.vertCount();
      g.addCylinder(0, 0.38, 0, 0.032, 0.036, 1.12, 7, true);
      for (const s of [-1, 1]) g.addRotBox(s * 0.19, 0.76, 0, 0.28, 0.32, 0.04, 0, 0, s * 0.18, 1, 0.8, 0.4);
      g.transformSince(ax, -0.28, 0.06, 0.10, Math.PI * 0.48, 0.68, 0.12, 1, 1, 1);
      const sw = g.vertCount();
      g.addCylinder(0, -0.1, 0, 0.03, 0.03, 0.24, 7, true);
      g.addBox(0, 0.05, 0, 0.30, 0.04, 0.06, 1);
      g.addBlade(0.06, 0.56, 0.095, 0.06, 0.03, 0.12);
      g.transformSince(sw, 0.34, 0.08, -0.06, 1.15, -0.82, 0.25, 1, 1, 1);
      const sh = g.vertCount();
      g.addBoxBevel(0, 0.04, 0, 0.52, 0.46, 0.06, 0.015, 1);
      g.addBox(0, -0.28, 0, 0.38, 0.22, 0.055, 1, 1.32, 1);
      g.addSphere(0, 0.02, 0.045, 0.10, 0.10, 0.06, 8, 5);
      g.transformSince(sh, 0.02, 0.06, 0.30, -1.42, 0.48, 0.12, 1, 1, 1);
      return g.build();
    },

    // Weathered curved ribcage, fractured femurs & deeply socketed broken skull
    bones_pile() {
      const g = new GeomBuilder();
      // Deeply socketed broken human skull tilted half-buried in dust
      const sk = g.vertCount();
      g.addLoft([
        { y: -0.10, rx: 0.076, rz: 0.086, oz: 0.032 }, // fractured maxilla
        { y: -0.02, rx: 0.118, rz: 0.128, oz: 0.012, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.08 - Math.exp(-Math.pow(Math.abs(a - Math.PI * 0.5) - 0.36, 2) * 28) * 0.26 - Math.exp(-Math.pow(a - Math.PI * 0.5, 2) * 40) * 0.18 }, // deep eye sockets & nasal hole
        { y: 0.06,  rx: 0.130, rz: 0.142, oz: -0.008, mod: (a) => 1 + Math.pow(Math.max(0, Math.sin(a)), 4) * 0.10 }, // overhanging brow
        { y: 0.14,  rx: 0.124, rz: 0.136, oz: -0.016 },
        { y: 0.20,  rx: 0.065, rz: 0.078, oz: -0.016 }
      ], 18, 1, { capBot: true, capTop: true });
      g.transformSince(sk, -0.16, 0.12, 0.10, -0.34, 0.72, 0.26, 1.0, 1.0, 1.0);

      // Fractured femurs with bowed shafts & twin bulbous condyle knuckles (NOT smooth toothpicks!)
      const femur = (x, y, z, ry, len, brokenEnd) => {
        const s = g.vertCount();
        g.addTube([
          [-len * 0.5, 0.00, 0.00, 0.028],
          [-len * 0.18, 0.018, 0.014, 0.022],
          [len * 0.18, 0.012, -0.010, 0.023],
          [len * 0.5, 0.00, 0.00, brokenEnd ? 0.016 : 0.030]
        ], 7, true, true);
        // Twin condyle lobes at intact ends
        g.addSphere(-len * 0.5, 0.0, 0.022, 0.036, 0.032, 0.030, 6, 4);
        g.addSphere(-len * 0.5, 0.0, -0.022, 0.034, 0.030, 0.028, 6, 4);
        if (!brokenEnd) {
          g.addSphere(len * 0.5, 0.0, 0.018, 0.034, 0.030, 0.028, 6, 4);
          g.addSphere(len * 0.5, 0.0, -0.018, 0.032, 0.028, 0.026, 6, 4);
        }
        g.transformSince(s, x, y, z, 0.04, ry, 0, 1, 1, 1);
      };
      femur(0.18, 0.042, 0.26, 0.48, 0.56, false);
      femur(-0.08, 0.038, -0.28, -0.92, 0.44, true);
      femur(-0.40, 0.038, -0.06, 0.18, 0.36, true);

      // Curved skeletal ribcage arc attached to short vertebrae spine
      const spine = g.vertCount();
      for (let i = 0; i < 5; i++) {
        g.addCylinder(0.24 + i * 0.072, 0.048, -0.18 + i * 0.015, 0.032, 0.030, 0.056, 7, true);
        const rx = 0.24 + i * 0.072, rz = -0.18 + i * 0.015;
        const arch = 0.18 + Math.sin((i / 4) * Math.PI) * 0.08;
        g.addTube([
          [rx, 0.04, rz, 0.018],
          [rx - 0.02, arch, rz + 0.14, 0.016],
          [rx - 0.06, arch * 0.72, rz + 0.28, 0.014],
          [rx - 0.08, 0.02, rz + 0.34, 0.010]
        ], 5, true, true);
      }
      g.transformSince(spine, 0.04, 0, 0.02, 0, -0.28, 0, 1, 1, 1);
      return g.build();
    },

    bench_work() {
      const g = new GeomBuilder();
      for (const sx of [-0.82, 0.82]) {
        for (const sz of [-0.32, 0.32]) g.addBoxBevel(sx, 0.40, sz, 0.12, 0.80, 0.12, 0.012, 1);
        g.addBox(sx, 0.22, 0, 0.10, 0.08, 0.66, 1);
      }
      g.addBox(0, 0.22, 0, 1.66, 0.08, 0.46, 0.8);
      g.addBoxBevel(0, 0.84, 0, 2.04, 0.10, 0.88, 0.016, 0.7);
      g.addBoxBevel(-0.56, 0.94, 0.08, 0.26, 0.10, 0.14, 0.012, 1);
      g.addCylinder(0.48, 0.98, -0.12, 0.08, 0.05, 0.22, 8, true);
      g.addCylinder(0.68, 0.96, 0.14, 0.06, 0.06, 0.16, 8, true);
      g.addRotBox(0.05, 0.91, 0.02, 0.48, 0.04, 0.06, 0, 0.32, 0, 1);
      return g.build();
    },

    // Realistic creased/folded burlap grain sacks with cinched rope collars & slumped weight
    sack_pile() {
      const g = new GeomBuilder();
      const sack = (x, y, z, rx, ry, rz, s, slump) => {
        const st = g.vertCount();
        g.addLoft([
          { y: 0.00, rx: 0.25, rz: 0.21, mod: (a) => 1 + Math.sin(a * 4 + 0.3) * 0.06 },
          { y: 0.08, rx: 0.32, rz: 0.26, ox: slump * 0.04, mod: (a) => 1 + Math.cos(a * 5) * 0.075 },
          { y: 0.24, rx: 0.29, rz: 0.24, ox: slump * 0.06, mod: (a) => 1 + Math.sin(a * 7 + 0.8) * 0.085 },
          { y: 0.38, rx: 0.20, rz: 0.17, ox: slump * 0.03, mod: (a) => 1 + Math.cos(a * 8) * 0.11 },
          { y: 0.46, rx: 0.078, rz: 0.072, mod: (a) => 1 + Math.sin(a * 9) * 0.12 }, // tight cinched neck creases
          { y: 0.56, rx: 0.145, rz: 0.125, mod: (a) => 1 + Math.sin(a * 6 + 0.5) * 0.18 }, // ruffled cloth top lip
          { y: 0.60, rx: 0.12, rz: 0.10, mod: (a) => 1 + Math.cos(a * 6) * 0.16 }
        ], 16, 1, { capBot: true, capTop: true });
        // Twisted rope tie collar hugging pinched neck
        const rope = g.vertCount();
        g.addTorus(0, 0, 0, 0.086, 0.020, 14, 6);
        g.transformSince(rope, 0, 0.46, 0, Math.PI * 0.5 + 0.08, 0, 0, 1, 1, 1);
        // Hanging rope tail ends
        g.addTube([[0.07, 0.45, 0.06, 0.011], [0.11, 0.37, 0.09, 0.009]], 4, true, true);
        g.addTube([[0.05, 0.45, 0.08, 0.011], [0.06, 0.35, 0.12, 0.009]], 4, true, true);
        g.transformSince(st, x, y, z, rx, ry, rz, s, s, s);
      };
      sack(-0.26, 0.00, 0.14, 0.08, 0.42, 0.10, 1.00, 0.6);
      sack(0.28, 0.00, -0.06, -0.06, -0.58, -0.14, 0.94, -0.5);
      // Heavy grain sack slumped flat across back
      sack(0.02, 0.19, -0.34, 1.48, 0.24, 0.08, 0.88, 0.4);
      return g.build();
    },

    // D2R grazing brown cow (ground y = 0, facing +Z, sturdy anatomically jointed legs, fuller pastoral chest & dewlap)
    grazing_cow() {
      const g = new GeomBuilder();
      // Fuller pastoral barrel chest with defined withers, deep brisket & rounded hindquarters along Z
      const body = g.vertCount();
      g.addLoft([
        { y: -0.94, rx: 0.33, rz: 0.30, ox: 0, oz: 0.05 }, // rounded rump
        { y: -0.58, rx: 0.44, rz: 0.42, ox: 0, oz: 0.03, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.06 }, // full haunches
        { y: -0.08, rx: 0.47, rz: 0.44, ox: 0, oz: -0.02 }, // deep pastoral barrel ribcage
        { y: 0.44,  rx: 0.43, rz: 0.43, ox: 0, oz: 0.01, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.07 }, // broad brisket & withers
        { y: 0.84,  rx: 0.34, rz: 0.34, ox: 0, oz: 0.03 }  // muscular chest front
      ], 16, 1.0, { capBot: true, capTop: true });
      g.transformSince(body, 0, 1.06, 0.02, Math.PI * 0.5, 0, 0, 0.98, 1.0, 1.06);

      // Hanging pastoral dewlap fold sweeping from brisket forward beneath lowered throat
      g.addCurvedShell(6, 5, (u, v) => {
        const s = (u - 0.5) * 2.0;
        const w = (0.068 - v * 0.028) * (1.0 - Math.pow(Math.abs(s), 2.0) * 0.45);
        const z = 0.54 + v * 0.54;
        const y = 0.80 - v * 0.24 - Math.sin(v * Math.PI) * 0.13 + Math.abs(s) * 0.05;
        return [s * w, y, z];
      }, 0.048, 1.0, false);

      // Udder under hind belly
      g.addSphere(0, 0.69, -0.44, 0.16, 0.12, 0.18, 9, 6);

      // Lowered grazing neck & broad bovine head dipping gently toward grass (+Z)
      g.addTube([
        [0, 1.10, 0.72, 0.27],
        [0, 0.88, 1.04, 0.20],
        [0, 0.62, 1.28, 0.155]
      ], 10, true, true);
      const hd = g.vertCount();
      g.addLoft([
        { y: -0.24, rx: 0.12, rz: 0.10 },
        { y: -0.06, rx: 0.16, rz: 0.145 },
        { y: 0.14,  rx: 0.18, rz: 0.155 },
        { y: 0.24,  rx: 0.13, rz: 0.11 }
      ], 12, 1, { capBot: true, capTop: true });
      g.transformSince(hd, 0, 0.50, 1.38, 2.28, 0, 0, 1, 1, 1);
      // Small outward-swept cow horns & drooping ears
      for (const s of [-1, 1]) {
        g.addTube([[s * 0.12, 0.68, 1.28, 0.034], [s * 0.24, 0.74, 1.30, 0.024], [s * 0.28, 0.82, 1.34, 0.009]], 6, true, true);
        g.addRotBox(s * 0.21, 0.62, 1.26, 0.15, 0.042, 0.085, 0.2, 0, -s * 0.45, 1);
      }

      // 4 sturdy anatomically jointed bovine legs (upper shoulder/haunch, distinct knee/hock, cannon, fetlock & broad hooves at y=0)
      const legCoords = [[-0.25, 0.56], [0.25, 0.56], [-0.24, -0.60], [0.24, -0.60]];
      for (const [lx, lz] of legCoords) {
        const isRear = lz < 0;
        const kneeY = isRear ? 0.54 : 0.48;
        const kneeZ = lz + (isRear ? -0.10 : 0.03);
        const fetY = 0.13;
        const fetZ = lz + (isRear ? -0.01 : 0.02);
        const hoofZ = lz + (isRear ? 0.03 : 0.05);
        g.addTube([
          [lx, 0.98, lz, isRear ? 0.172 : 0.148],                      // muscular upper haunch / shoulder
          [lx, 0.74, lz + (isRear ? -0.04 : 0.01), isRear ? 0.132 : 0.115], // gaskin / forearm taper
          [lx, kneeY, kneeZ, isRear ? 0.102 : 0.095],                  // sculpted hock / knee joint swell
          [lx, 0.32, (kneeZ + fetZ) * 0.5, 0.076],                     // sturdy lower cannon bone
          [lx, fetY, fetZ, 0.082],                                     // fetlock / pastern joint
          [lx, 0.00, hoofZ, 0.094]                                     // broad grounded hoof
        ], 9, true, true);
        // Sculpted knee / hock joint cap & grounded beveled cloven hoof pad seated cleanly at y=0
        g.addSphere(lx, kneeY, kneeZ + (isRear ? -0.02 : 0.02), 0.086, 0.072, 0.092, 8, 6);
        g.addCylinder(lx, 0.045, hoofZ + 0.01, 0.096, 0.082, 0.090, 9, true);
      }
      // Curved tail with tuft
      g.addTube([
        [0, 1.18, -0.86, 0.040],
        [0.02, 0.90, -1.00, 0.028],
        [0.04, 0.54, -1.00, 0.022],
        [0.04, 0.42, -0.98, 0.048],
        [0.04, 0.34, -0.97, 0.016]
      ], 6, true, true);
      // Ensure hooves sit strictly at y >= 0.0
      for (let k = 1; k < g.pos.length; k += 3) {
        if (g.pos[k] < 0.0) g.pos[k] = 0.0;
      }
      return g.build();
    },

    // ========================================================================
    // REALISTIC 1:7.5 ANATOMICAL ARTICULATED HERO & CHARACTER MESHES
    // Total standing height ~1.92 units (head ~0.24, shoulders ~0.48)
    // ========================================================================

    // Carved dark-fantasy human head: pivot neck base y=0, deep natural orbital eye sockets, overhanging brow ridge,
    // cheekbones, nose bridge & subtle eyelid folds for authentic D2R campfire chiaroscuro (ZERO dark dot-eye spheres!)
    head_human() {
      const g = new GeomBuilder();
      const front = (a) => Math.max(0, Math.sin(a));
      const angOff = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      const eyePit = (a) => {
        const d = angOff(a);
        return Math.exp(-Math.pow(Math.abs(d) - 0.35, 2) * 28.0);
      };
      // Sculpted neck with sternocleidomastoid tendons & slight throat hollow
      g.addLoft([
        { y: -0.028, rx: 0.062, rz: 0.062, oz: 0.000, mod: (a) => 1 + Math.cos(a * 2 - 0.5) * 0.04 },
        { y: 0.022,  rx: 0.050, rz: 0.054, oz: 0.007, mod: (a) => 1 + Math.abs(Math.cos(a + 0.2)) * 0.06 },
        { y: 0.072,  rx: 0.051, rz: 0.055, oz: 0.013 }
      ], 18, 1, { capBot: true });

      // 30-seg x 13-ring carved anatomical face & cranium with deep chiaroscuro orbital hollows (NO dot-eye spheres!)
      g.addLoft([
        { y: 0.046, rx: 0.024, rz: 0.030, oz: 0.062 }, // sculpted chin
        { y: 0.064, rx: 0.052, rz: 0.064, oz: 0.042, mod: (a) => 1 + Math.pow(front(a), 3) * 0.14 + Math.pow(Math.abs(Math.cos(a)), 3) * 0.08 }, // crisp jaw angles
        { y: 0.084, rx: 0.068, rz: 0.082, oz: 0.028, mod: (a) => 1 + Math.exp(-Math.pow(angOff(a), 2) * 26) * 0.09 }, // chin-to-jaw contour
        { y: 0.099, rx: 0.076, rz: 0.092, oz: 0.020, mod: (a) => 1 + Math.exp(-Math.pow(angOff(a), 2) * 24) * 0.11 }, // lip plane
        { y: 0.114, rx: 0.080, rz: 0.096, oz: 0.015, mod: (a) => 1 - Math.exp(-Math.pow(angOff(a), 2) * 40) * 0.04 + Math.abs(Math.cos(a)) * 0.055 }, // philtrum & sub-malar cheek hollows
        { y: 0.132, rx: 0.091, rz: 0.108, oz: 0.011, mod: (a) => 1 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.10 - eyePit(a) * 0.06 }, // prominent sculpted zygomatic cheekbone planes
        { y: 0.144, rx: 0.090, rz: 0.108, oz: 0.007, mod: (a) => 1 - eyePit(a) * 0.24 + Math.exp(-Math.pow(angOff(a), 2) * 46) * 0.06 }, // lower orbital socket hollow
        { y: 0.155, rx: 0.090, rz: 0.109, oz: 0.006, mod: (a) => 1 - eyePit(a) * 0.27 + Math.exp(-Math.pow(angOff(a), 2) * 46) * 0.07 }, // deep natural upper orbital eye socket shadow!
        { y: 0.170, rx: 0.093, rz: 0.114, oz: 0.006, mod: (a) => 1 + Math.pow(front(a), 3) * 0.14 - eyePit(a) * 0.04 }, // realistic overhanging supraorbital brow ridge!
        { y: 0.188, rx: 0.090, rz: 0.111, oz: 0.001, mod: (a) => 1 + Math.pow(front(a), 4) * 0.04 }, // temple brow break
        { y: 0.218, rx: 0.085, rz: 0.105, oz: -0.005 }, // forehead plane
        { y: 0.250, rx: 0.064, rz: 0.081, oz: -0.009 }, // upper cranium
        { y: 0.268, rx: 0.026, rz: 0.034, oz: -0.010 }  // crown
      ], 30, 1, { capBot: true, capTop: true });

      // Subtle shaded overhanging upper eyelid folds, lower orbital contour, brow arches & angled ears (NO pinpoint eyeballs!)
      for (const s of [-1, 1]) {
        // Subtle shaded upper eyelid fold nestled cleanly beneath the brow overhang
        g.addTube([
          [s * 0.016, 0.153, 0.093, 0.0042],
          [s * 0.033, 0.157, 0.096, 0.0046],
          [s * 0.049, 0.152, 0.088, 0.0038]
        ], 5, true, true);
        // Subtle infraorbital lower eyelid / upper cheek rim catching warm campfire bounce light
        g.addTube([
          [s * 0.018, 0.140, 0.095, 0.0036],
          [s * 0.034, 0.138, 0.098, 0.0038],
          [s * 0.052, 0.141, 0.091, 0.0034]
        ], 5, true, true);
        // Sculpted overhanging curved brow ridge arch
        g.addTube([
          [s * 0.009, 0.168, 0.112, 0.0080],
          [s * 0.034, 0.174, 0.113, 0.0074],
          [s * 0.059, 0.167, 0.098, 0.0062]
        ], 5, true, true);
        // Realistic angled ear
        g.addRotBoxBevel(s * 0.092, 0.142, -0.009, 0.016, 0.044, 0.028, 0.005, -0.14, s * 0.22, -s * 0.08, 1);
      }
      // Defined straight sculpted nose bridge, tip & subtle nostril wings facing +Z
      g.addTube([
        [0, 0.167, 0.105, 0.010],
        [0, 0.143, 0.119, 0.011],
        [0, 0.120, 0.127, 0.0105],
        [0, 0.114, 0.115, 0.009]
      ], 7, true, true);
      for (const s of [-1, 1]) g.addSphere(s * 0.010, 0.118, 0.116, 0.0075, 0.0065, 0.0085, 6, 4);
      // Crisp sculpted lip contour ridge
      g.addTube([
        [-0.022, 0.099, 0.103, 0.005],
        [0.0,    0.101, 0.112, 0.0065],
        [0.022,  0.099, 0.103, 0.005]
      ], 4, true, true);
      return g.build();
    },

    // Layered flowing Sorceress dark hair locks draping softly over both shoulders & framing cheekbones
    hair_sorceress() {
      const g = new GeomBuilder();
      // Helper: sculpted flattened ribbon hair lock (wide across curve, slim depth, feathery tapered tip)
      const addLock = (pts, halfW, thick, flip) => {
        const n = pts.length - 1;
        g.addCurvedShell(n * 2, 4, (u, v) => {
          const ft = v * n;
          const idx = Math.min(n - 1, Math.floor(ft));
          const lt = ft - idx;
          const p0 = pts[idx], p1 = pts[idx + 1];
          const cx = p0[0] + (p1[0] - p0[0]) * lt;
          const cy = p0[1] + (p1[1] - p0[1]) * lt;
          const cz = p0[2] + (p1[2] - p0[2]) * lt;
          const wx = p0[3] + (p1[3] - p0[3]) * lt;
          const wz = p0[4] + (p1[4] - p0[4]) * lt;
          const s = (u - 0.5) * 2.0;
          const taper = Math.sin(Math.min(1, v * 0.85 + 0.15) * Math.PI * 0.5) * (1.0 - Math.pow(v, 2.2) * 0.92);
          const crown = Math.cos(s * Math.PI * 0.48) * thick * (0.45 + 0.55 * (1 - v));
          return [cx + wx * s * halfW * taper, cy, cz + wz * s * halfW * taper + crown];
        }, 0, 1, flip);
      };

      // Snug sculpted scalp cap with subtle center parting (cleared cleanly outside head_human brow/forehead)
      g.addLoft([
        { y: 0.136, rx: 0.105, rz: 0.124, oz: -0.010, mod: (a) => Math.sin(a) > 0.56 ? 0.80 : 1.0 + Math.cos(a * 10) * 0.018 },
        { y: 0.186, rx: 0.107, rz: 0.128, oz: -0.004, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 6.8, 2)) * (Math.sin(a) > 0 ? 0.065 : 0.015) },
        { y: 0.232, rx: 0.097, rz: 0.118, oz: -0.006, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 7.8, 2)) * 0.045 },
        { y: 0.270, rx: 0.064, rz: 0.078, oz: -0.009 },
        { y: 0.286, rx: 0.030, rz: 0.038, oz: -0.010 }
      ], 26, 1, { capTop: true });

      // 6 sculpted cheekbone-framing & shoulder-draping ribbon locks (3 layered per side)
      for (const s of [-1, 1]) {
        // Inner silky temple wisp grazing carved cheekbone & curving down over clavicle
        addLock([
          [s * 0.022, 0.246, 0.100, 0.85, s * 0.52],
          [s * 0.078, 0.204, 0.088, 0.55, s * 0.82],
          [s * 0.104, 0.136, 0.058, 0.25, s * 0.96],
          [s * 0.108, 0.062, 0.044, 0.22, s * 0.96],
          [s * 0.110, -0.042, 0.028, 0.40, s * 0.90],
          [s * 0.116, -0.155, 0.006, 0.55, s * 0.82]
        ], 0.032, s * 0.014, s < 0);
        // Mid layered cheek & jaw sweep curving naturally behind shoulder
        addLock([
          [s * 0.044, 0.240, 0.074, 0.62, s * 0.78],
          [s * 0.098, 0.172, 0.040, 0.22, s * 0.97],
          [s * 0.118, 0.076, 0.002, 0.18, s * 0.98],
          [s * 0.130, -0.048, -0.026, 0.28, s * 0.95],
          [s * 0.138, -0.178, -0.048, 0.42, s * 0.90],
          [s * 0.128, -0.255, -0.062, 0.50, s * 0.86]
        ], 0.040, s * 0.018, s < 0);
        // Outer lush back-swept side curtain lock
        addLock([
          [s * 0.064, 0.222, 0.028, 0.45, s * 0.89],
          [s * 0.110, 0.140, -0.028, 0.18, s * 0.98],
          [s * 0.128, 0.018, -0.070, 0.30, s * 0.95],
          [s * 0.144, -0.128, -0.098, 0.42, s * 0.90],
          [s * 0.152, -0.268, -0.118, 0.55, s * 0.82]
        ], 0.042, s * 0.016, s < 0);
      }
      // 7 overlapping rippled silky back hair ribbon locks cascading past shoulder blades
      for (let i = -3; i <= 3; i++) {
        const bx = i * 0.032;
        const flare = i * 0.020;
        const arch = (3 - Math.abs(i)) * 0.010;
        const drop = 0.24 + (3 - Math.abs(i)) * 0.034;
        addLock([
          [bx * 0.78, 0.228, -0.088 - arch, 0.96, -i * 0.08],
          [bx + flare * 0.35, 0.118, -0.122 - arch * 1.4, 0.96, -i * 0.10],
          [bx + flare * 0.70, -0.018, -0.132 - arch * 1.2, 0.95, -i * 0.12],
          [bx + flare * 1.00, -0.158, -0.154 - arch, 0.94, -i * 0.12],
          [bx + flare * 1.18, -drop - 0.02, -0.172 - arch * 0.6, 0.92, -i * 0.12]
        ], 0.034, -0.016, true);
      }
      // Slim recessed dark hair-edge contour band seated cleanly behind helm_circlet
      g.addTube([
        [-0.098, 0.188, 0.024, 0.0065],
        [-0.064, 0.198, 0.094, 0.0065],
        [0.0,    0.180, 0.116, 0.008],
        [0.064,  0.198, 0.094, 0.0065],
        [0.098,  0.188, 0.024, 0.0065]
      ], 5, true, true);
      return g.build();
    },

    // Sculpted close-cropped Warrior hair + layered texture tufts + trimmed jaw/chin beard & stern brow
    hair_warrior() {
      const g = new GeomBuilder();
      // Slightly fuller close-cropped scalp cap (clears head_human skull & forehead cleanly)
      g.addLoft([
        { y: 0.144, rx: 0.102, rz: 0.122, oz: -0.008, mod: (a) => Math.sin(a) > 0.44 ? 0.88 : 1.0 + Math.cos(a * 14) * 0.028 },
        { y: 0.192, rx: 0.104, rz: 0.124, oz: -0.004, mod: (a) => 1.0 + Math.sin(a * 12) * 0.026 },
        { y: 0.232, rx: 0.094, rz: 0.114, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 10) * 0.022 },
        { y: 0.268, rx: 0.062, rz: 0.076, oz: -0.009 },
        { y: 0.286, rx: 0.028, rz: 0.036, oz: -0.011 }
      ], 24, 1, { capTop: true });
      // Sculpted forward-swept close-cropped crown hair locks for textured hairline
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.032;
        g.addTube([
          [x * 0.9, 0.258, -0.020, 0.018],
          [x,       0.244,  0.056, 0.018],
          [x * 1.06, 0.214, 0.104 - Math.abs(i) * 0.014, 0.012]
        ], 5, true, true);
      }
      // Sideburns curving cleanly outside jawline into rugged trimmed beard + fierce brow tufts
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.094, 0.172, 0.026, 0.016],
          [s * 0.092, 0.118, 0.044, 0.019],
          [s * 0.070, 0.072, 0.072, 0.022],
          [s * 0.034, 0.046, 0.098, 0.023],
          [s * 0.006, 0.040, 0.104, 0.022]
        ], 6, true, true);
        // Sculpted angular dark brow ridges
        g.addTube([
          [s * 0.008, 0.172, 0.118, 0.007],
          [s * 0.036, 0.176, 0.116, 0.0065],
          [s * 0.060, 0.170, 0.101, 0.0055]
        ], 4, true, true);
      }
      // Full trimmed jaw/chin beard seated cleanly OUTSIDE head_human chin/jaw contour (no skin poke-through!)
      g.addLoft([
        { y: 0.024, rx: 0.036, rz: 0.042, oz: 0.068, mod: (a) => 1.0 + Math.sin(a * 9) * 0.09 },
        { y: 0.048, rx: 0.056, rz: 0.068, oz: 0.056, mod: (a) => Math.sin(a) < -0.25 ? 0.65 : 1.0 + Math.cos(a * 11) * 0.06 },
        { y: 0.068, rx: 0.074, rz: 0.080, oz: 0.042, mod: (a) => Math.sin(a) < -0.18 ? 0.58 : 1.0 + Math.sin(a * 10) * 0.05 },
        { y: 0.088, rx: 0.084, rz: 0.082, oz: 0.038, mod: (a) => Math.sin(a) < -0.05 ? 0.42 : 1.0 + Math.cos(a * 8) * 0.04 }
      ], 20, 1, { capBot: true });
      // Tapered rugged front chin beard tufts & trimmed mustache arching above lips
      for (let i = -1; i <= 1; i++) {
        g.addTube([
          [i * 0.020, 0.078, 0.116, 0.013],
          [i * 0.018, 0.044, 0.112, 0.015],
          [i * 0.014, 0.018, 0.102, 0.008]
        ], 5, true, true);
      }
      g.addTube([
        [-0.036, 0.093, 0.100, 0.010],
        [-0.016, 0.106, 0.116, 0.011],
        [0.0,    0.108, 0.120, 0.010],
        [0.016,  0.106, 0.116, 0.011],
        [0.036,  0.093, 0.100, 0.010]
      ], 5, true, true);
      return g.build();
    },

    // Layered windswept mid-length Ranger/Druid hair locks sweeping back + temple strands (Ref 1 right)
    hair_ranger() {
      const g = new GeomBuilder();
      const addLock = (pts, halfW, thick, flip) => {
        const n = pts.length - 1;
        g.addCurvedShell(n * 2, 4, (u, v) => {
          const ft = v * n;
          const idx = Math.min(n - 1, Math.floor(ft));
          const lt = ft - idx;
          const p0 = pts[idx], p1 = pts[idx + 1];
          const cx = p0[0] + (p1[0] - p0[0]) * lt;
          const cy = p0[1] + (p1[1] - p0[1]) * lt;
          const cz = p0[2] + (p1[2] - p0[2]) * lt;
          const wx = p0[3] + (p1[3] - p0[3]) * lt;
          const wz = p0[4] + (p1[4] - p0[4]) * lt;
          const s = (u - 0.5) * 2.0;
          const taper = Math.sin(Math.min(1, v * 0.8 + 0.2) * Math.PI * 0.5) * (1.0 - Math.pow(v, 2.0) * 0.90);
          const ridge = Math.cos(s * Math.PI * 0.48) * thick * (0.5 + 0.5 * (1 - v));
          return [cx + wx * s * halfW * taper, cy, cz + wz * s * halfW * taper + ridge];
        }, 0, 1, flip);
      };

      // Windswept fuller crown cap (clears forehead/temples cleanly with swept widow's peak)
      g.addLoft([
        { y: 0.136, rx: 0.105, rz: 0.126, oz: -0.012, mod: (a) => Math.sin(a) > 0.52 ? 0.82 : 1.0 + Math.sin(a * 11) * 0.038 },
        { y: 0.192, rx: 0.108, rz: 0.130, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 10) * 0.040 },
        { y: 0.236, rx: 0.098, rz: 0.120, oz: -0.010, mod: (a) => 1.0 + Math.sin(a * 9) * 0.028 },
        { y: 0.272, rx: 0.064, rz: 0.080, oz: -0.016 },
        { y: 0.288, rx: 0.032, rz: 0.040, oz: -0.020 }
      ], 24, 1, { capTop: true });

      // Layered swept-back windswept temple & cheek locks curving behind ears (3 per side)
      for (const s of [-1, 1]) {
        // Upper swept brow-to-temple crest lock
        addLock([
          [s * 0.026, 0.244, 0.096, 0.72, s * 0.68],
          [s * 0.088, 0.214, 0.062, 0.35, s * 0.93],
          [s * 0.114, 0.148, -0.008, 0.18, s * 0.98],
          [s * 0.118, 0.062, -0.068, 0.26, s * 0.96],
          [s * 0.102, -0.044, -0.112, 0.42, s * 0.90],
          [s * 0.088, -0.122, -0.142, 0.50, s * 0.86]
        ], 0.036, s * 0.017, s < 0);
        // Mid cheekbone-framing windswept strand
        addLock([
          [s * 0.062, 0.206, 0.068, 0.40, s * 0.92],
          [s * 0.106, 0.142, 0.024, 0.20, s * 0.98],
          [s * 0.116, 0.068, -0.022, 0.22, s * 0.97],
          [s * 0.112, -0.022, -0.056, 0.32, s * 0.94]
        ], 0.028, s * 0.014, s < 0);
        // Lower ear-tucked flared neck lock
        addLock([
          [s * 0.078, 0.172, -0.014, 0.25, s * 0.96],
          [s * 0.114, 0.088, -0.062, 0.34, s * 0.94],
          [s * 0.126, -0.012, -0.104, 0.42, s * 0.90],
          [s * 0.118, -0.108, -0.136, 0.48, s * 0.88]
        ], 0.034, s * 0.016, s < 0);
      }
      // 6 staggered windswept nape ribbon locks fanning lightly over the fur mantle
      for (let i = 0; i < 6; i++) {
        const bx = -0.075 + i * 0.030;
        const spread = (i - 2.5) * 0.014;
        addLock([
          [bx, 0.220, -0.092, 0.96, -spread * 2],
          [bx + spread * 0.4, 0.112, -0.128 - (i % 2) * 0.012, 0.96, -spread * 2],
          [bx + spread * 0.9, -0.018, -0.158 - (i % 3) * 0.010, 0.95, -spread * 2],
          [bx + spread * 1.35, -0.140 - (i % 2) * 0.034, -0.180, 0.94, -spread * 2]
        ], 0.032, -0.016, true);
      }
      // Rugged tufted layered fur neck collar wrap
      g.addLoft([
        { y: -0.022, rx: 0.108, rz: 0.106, oz: -0.006, mod: (a) => 1.0 + Math.sin(a * 13) * 0.095 + Math.cos(a * 7) * 0.04 },
        { y: 0.018,  rx: 0.096, rz: 0.094, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 11) * 0.070 },
        { y: 0.046,  rx: 0.082, rz: 0.082, oz: -0.008, mod: (a) => 1.0 + Math.sin(a * 9) * 0.045 }
      ], 20, 1, { capBot: true });
      return g.build();
    },

    apron_smith() {
      const g = new GeomBuilder();
      g.addCurvedShell(8, 12, (u, v) => {
        const a = (u - 0.5) * Math.PI * 0.92;
        const y = 0.26 - v * 0.72;
        const r = 0.17 + v * 0.045;
        return [Math.sin(a) * r, y, Math.cos(a) * r * 0.85 + 0.02];
      }, 0.022, 1);
      g.addBoxBevel(0, 0.22, 0.15, 0.22, 0.26, 0.035, 0.008, 1);
      return g.build();
    },

    // Deeply V-tapered Gothic steel cuirass w/ fluted ribs, embossed sun medallions, gorget & curved tassets (Ref 1 Paladin!)
    torso_armored() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.04, rx: 0.146, rz: 0.108 },
        { y: 0.04,  rx: 0.134, rz: 0.098 }, // crisp cinched gothic waist
        { y: 0.15,  rx: 0.174, rz: 0.126, mod: (a) => 1.0 + Math.cos(a * 10) * 0.026 }, // fluted Milanese ribs
        { y: 0.25,  rx: 0.204, rz: 0.146, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.068 },
        { y: 0.35,  rx: 0.236, rz: 0.158, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.105 - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.035 }, // heroic broad V-taper chest
        { y: 0.45,  rx: 0.214, rz: 0.126, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.04 },
        { y: 0.52,  rx: 0.106, rz: 0.094 }
      ], 28, 1, { capBot: true, capTop: true });

      // Pronounced central gothic sternum keel ridge & diagonal radiating chest flutes
      g.addRotBoxBevel(0, 0.28, 0.160, 0.056, 0.37, 0.056, 0.013, -0.11, 0, 0, 1);
      g.addRotBoxBevel(0, 0.36, 0.164, 0.28, 0.034, 0.030, 0.008, -0.06, 0, 0, 1);
      for (const s of [-1, 1]) {
        // Curved diagonal gothic pectoral ribs fanning from sternum keel
        for (let r = 0; r < 3; r++) {
          const ry = 0.22 + r * 0.062;
          g.addTube([
            [s * 0.020, ry - 0.020, 0.160 + (r === 2 ? 0.006 : 0), 0.010],
            [s * 0.102, ry + 0.012, 0.148, 0.009],
            [s * 0.172, ry + 0.044, 0.096, 0.008]
          ], 5, true, true);
        }
        // Raised shoulder harness strap & beveled armhole gusset rim
        g.addTube([
          [s * 0.128, 0.47, 0.088, 0.018],
          [s * 0.172, 0.50, 0.010, 0.019],
          [s * 0.148, 0.46, -0.088, 0.018]
        ], 6, true, true);
        g.addTube([
          [s * 0.205, 0.43, 0.082, 0.014],
          [s * 0.224, 0.36, 0.006, 0.015],
          [s * 0.202, 0.30, -0.082, 0.013]
        ], 5, true, true);
      }

      // 4 arched fluted gothic abdominal lames
      for (let i = 0; i < 4; i++) {
        g.addCylinder(0, 0.055 + i * 0.040, 0.010, 0.146 + i * 0.014, 0.155 + i * 0.014, 0.028, 22, false);
      }
      // Embossed twin Paladin sun-emblem medallions w/ crisp radiating rays & beveled central boss
      for (const s of [-1, 1]) {
        const m = g.vertCount();
        g.addCylinder(0, 0, 0, 0.048, 0.042, 0.024, 12, true, 8, 0.0085, 1);
        g.addCylinder(0, 0.014, 0, 0.022, 0.014, 0.016, 10, true);
        g.addBoxBevel(0, 0.018, 0, 0.018, 0.010, 0.018, 0.003, 1);
        g.transformSince(m, s * 0.152, 0.382, 0.130, Math.PI * 0.5 - 0.18, s * 0.44, 0, 1, 1, 1);
      }

      // Beveled upturned flared gothic steel gorget collar w/ pointed front V-lip & rolled rim
      g.addLoft([
        { y: 0.46, rx: 0.194, rz: 0.138 },
        { y: 0.52, rx: 0.128, rz: 0.110 },
        { y: 0.585, rx: 0.106, rz: 0.100, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.12 + Math.pow(Math.max(0, Math.sin(a)), 6) * 0.08 }
      ], 22, 1);
      const gr = g.vertCount();
      g.addTorus(0, 0, 0, 0.106, 0.011, 20, 5);
      g.transformSince(gr, 0, 0.582, 0, Math.PI * 0.5, 0, 0, 1, 0.94, 1);

      // Ornate waist belt + beveled gothic buckle + 4 curved laminated fauld hoops
      g.addCylinder(0, 0.00, 0, 0.160, 0.152, 0.056, 22, false);
      g.addBoxBevel(0, 0.00, 0.122, 0.088, 0.070, 0.034, 0.009, 1);
      for (let i = 0; i < 4; i++) {
        g.addCylinder(0, -0.044 - i * 0.038, 0, 0.162 + i * 0.011, 0.154 + i * 0.009, 0.038, 22, false);
      }
      // Sculpted arched front gothic groin/tabard guard plate (flip=true -> +Z outward)
      g.addCurvedShell(6, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.094 - v * 0.036), -0.02 - v * 0.23, 0.124 + Math.cos(s * 1.2) * 0.024 + v * 0.028];
      }, 0.016, 1, true);
      // Curved overlapping multi-lame buckled hip tassets (3 curved plates per side, zero boxy bricks!)
      for (const s of [-1, 1]) {
        // Twin buckled suspension straps hanging from belt
        for (const zs of [-0.044, 0.044]) {
          g.addRotBoxBevel(s * 0.162, -0.034, zs, 0.020, 0.078, 0.030, 0.004, 0, 0, s * 0.14, 1);
        }
        for (let l = 0; l < 3; l++) {
          const yTop = -0.056 - l * 0.068;
          const rBase = 0.162 + l * 0.016;
          g.addCurvedShell(3, 6, (u, v) => {
            const z = (u - 0.5) * (0.172 - l * 0.012);
            const bow = Math.cos((u - 0.5) * 2.2) * 0.024;
            const flare = v * 0.018;
            return [s * (rBase + bow + flare), yTop - v * 0.072, z + 0.010];
          }, 0.014, 1, s < 0);
        }
      }
      return g.build();
    },

    // Rugged Ranger/Druid tunic: asymmetric wolf-fur mantle, bone/fang necklace, full bandolier & V-split tails
    torso_archer() {
      const g = new GeomBuilder();
      // Athletic V-tapered leather brigandine jerkin w/ subtle vertical quilted seams
      g.addLoft([
        { y: -0.02, rx: 0.144, rz: 0.106 },
        { y: 0.06,  rx: 0.134, rz: 0.098 },
        { y: 0.19,  rx: 0.170, rz: 0.122, mod: (a) => 1.0 + Math.cos(a * 10) * 0.018 },
        { y: 0.34,  rx: 0.204, rz: 0.140, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.058 },
        { y: 0.46,  rx: 0.188, rz: 0.116 },
        { y: 0.54,  rx: 0.094, rz: 0.084 }
      ], 24, 1, { capBot: true, capTop: true });
      // Laced V-neck collar placket along chest center
      for (let i = 0; i < 4; i++) {
        g.addBoxBevel(0, 0.27 + i * 0.036, 0.138 + i * 0.002, 0.046, 0.010, 0.014, 0.003, 1);
      }

      // Layered asymmetric rugged wolf-fur shoulder mantle (irregular organic tufts + pointed back pelt!)
      g.addLoft([
        { y: 0.30, rx: 0.252, rz: 0.176, mod: (a) => 1.0 + Math.sin(a * 13 + 0.4) * 0.095 + Math.cos(a * 7) * 0.05 + (Math.sin(a) > 0.46 ? -0.24 : Math.max(0, -Math.sin(a)) * 0.12) },
        { y: 0.39, rx: 0.236, rz: 0.158, mod: (a) => 1.0 + Math.cos(a * 11) * 0.08 + (Math.sin(a) > 0.58 ? -0.16 : 0.03) },
        { y: 0.48, rx: 0.176, rz: 0.128, mod: (a) => 1.0 + Math.sin(a * 10) * 0.05 },
        { y: 0.55, rx: 0.118, rz: 0.098 }
      ], 26, 1);
      // Shaggy shoulder fur-tuft locks overlapping outer mantle edge
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        if (Math.sin(a) > 0.62) continue; // open V-neck front
        const r = 0.228;
        const drop = Math.sin(a) < -0.35 ? 0.125 : 0.082;
        g.addTube([
          [Math.cos(a) * (r * 0.80), 0.44, Math.sin(a) * (r * 0.66), 0.030],
          [Math.cos(a) * (r * 1.04), 0.36, Math.sin(a) * (r * 0.72), 0.028],
          [Math.cos(a) * (r * 1.08), 0.30 - drop + (i % 2) * 0.03, Math.sin(a) * (r * 0.75), 0.011]
        ], 5, true, true);
      }

      // Predator bone & curved fang chest necklace suspended across open V-neck (Ref 1!)
      g.addTube([
        [-0.084, 0.50, 0.084, 0.0075],
        [-0.054, 0.42, 0.126, 0.0075],
        [0.0,    0.388, 0.138, 0.0075],
        [0.054,  0.42, 0.126, 0.0075],
        [0.084,  0.50, 0.084, 0.0075]
      ], 5, true, true);
      for (let i = -3; i <= 3; i++) {
        const fx = i * 0.020;
        const fy = 0.388 + Math.abs(i) * 0.014;
        const fz = 0.140 - Math.abs(i) * 0.006;
        const fLen = 0.050 - Math.abs(i) * 0.007;
        g.addTube([[fx, fy, fz, 0.0085 - Math.abs(i) * 0.001], [fx * 1.12, fy - fLen * 0.6, fz + 0.013, 0.005], [fx * 1.18, fy - fLen, fz + 0.008, 0.002]], 4, true, true);
      }

      // Full front-AND-back diagonal stitched leather cross-bandolier w/ brass buckle, rivets & vials
      g.addTube([
        [-0.148, 0.48,  0.098, 0.022],
        [-0.074, 0.35,  0.150, 0.022],
        [0.016,  0.21,  0.152, 0.022],
        [0.098,  0.08,  0.130, 0.021],
        [0.146,  0.00,  0.088, 0.020],
        [0.152,  0.02, -0.056, 0.020],
        [0.082,  0.14, -0.128, 0.021],
        [-0.020, 0.28, -0.144, 0.021],
        [-0.118, 0.42, -0.124, 0.021],
        [-0.148, 0.48,  0.098, 0.022]
      ], 6, false, false);
      // Brass chest buckle & D-ring + 2 strapped tiny belt/chest vials
      g.addTorus(-0.086, 0.39, 0.156, 0.028, 0.008, 12, 5);
      g.addBoxBevel(0.016, 0.21, 0.168, 0.052, 0.048, 0.024, 0.006, 1);
      for (let v = 0; v < 2; v++) {
        g.addCylinder(-0.036 + v * 0.038, 0.29 - v * 0.064, 0.162, 0.011, 0.011, 0.052, 7, true);
      }

      // Heavy utility belt + embossed circular brass medallion clasp + rounded leather hip pouches
      g.addCylinder(0, 0.00, 0, 0.158, 0.152, 0.070, 22, false);
      const bk = g.vertCount();
      g.addCylinder(0, 0, 0, 0.050, 0.046, 0.028, 12, true, 6, 0.003, 1);
      g.transformSince(bk, 0, 0.00, 0.120, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (const s of [-1, 1]) {
        // Contoured pouch + rounded overhang flap + buckle tongue
        g.addBoxBevel(s * 0.162, -0.024, 0.038, 0.062, 0.092, 0.086, 0.018, 1);
        g.addRotBoxBevel(s * 0.172, 0.002, 0.038, 0.054, 0.040, 0.088, 0.012, 0, 0, -s * 0.20, 1);
        g.addBoxBevel(s * 0.194, -0.018, 0.038, 0.012, 0.034, 0.018, 0.004, 1);
      }
      // Rolled leather waterskin/pack accent at rear waist
      const wk = g.vertCount();
      g.addCylinder(0, 0, 0, 0.042, 0.042, 0.18, 10, true);
      g.transformSince(wk, 0, -0.02, -0.145, 0, 0, Math.PI * 0.5, 1, 1, 1);

      // Layered dynamic V-split weathered leather tunic tails (tapered angled panels, zero blocky wall!)
      for (const s of [-1, 1]) {
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.028 + u * (0.142 + v * 0.038));
          const len = 0.20 + Math.sin(u * Math.PI * 0.85) * 0.115; // crisp tapered angled V-hem!
          const fold = Math.sin(u * Math.PI * 2.5) * 0.014 * v;
          const z = 0.122 * Math.cos(u * 1.15) + v * 0.042 + fold;
          return [x, -0.01 - v * len, z];
        }, 0.015, 1, s > 0);
      }
      // Split layered weathered back tunic tails (narrower notched twin panels)
      for (const s of [-1, 1]) {
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.018 + u * (0.145 + v * 0.034));
          const len = 0.22 + (1 - u * 0.65) * 0.125;
          const fold = Math.sin(u * Math.PI * 3.0) * 0.016 * v;
          const z = -0.112 * Math.cos(u * 1.05) - v * 0.056 + fold;
          return [x, -0.01 - v * len, z];
        }, 0.014, 1, s < 0);
      }
      return g.build();
    },

    // Iconic D2R Sorceress silhouette: open sweetheart emerald silk bodice exposing bare collarbones/shoulders & gold Egyptian pectoral collar!
    torso_mage() {
      const g = new GeomBuilder();
      const angOff = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      // Slender hourglass emerald bodice terminating in an OPEN sweetheart neckline at y ~ 0.30..0.325
      // (strictly NO tall dark-green funnel, choker, or cap sleeves above y=0.33 so bare collarbones, shoulders & gold pectoral collar read clearly!)
      g.addLoft([
        { y: -0.05, rx: 0.156, rz: 0.112 },
        { y: 0.04,  rx: 0.106, rz: 0.080 }, // crisp contoured waist
        { y: 0.13,  rx: 0.124, rz: 0.094 }, // slender lower ribcage
        { y: 0.22,  rx: 0.158, rz: 0.122, mod: (a) => {
          const d = angOff(a);
          const twin = Math.exp(-Math.pow(Math.abs(d) - 0.42, 2) * 14.0) * 0.21;
          const valley = Math.exp(-d * d * 42.0) * 0.06;
          return 1.0 + twin - valley - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.04;
        }},
        { y: 0.285, rx: 0.162, rz: 0.114, mod: (a) => {
          const d = angOff(a);
          const twin = Math.exp(-Math.pow(Math.abs(d) - 0.42, 2) * 15.0) * 0.15;
          const valley = Math.exp(-d * d * 36.0) * 0.10;
          return 1.0 + twin - valley;
        }},
        { y: 0.320, rx: 0.144, rz: 0.096, mod: (a) => {
          const d = angOff(a);
          // Graceful recessed center-front sweetheart dip so bare upper chest & gold pectoral collar shine unobstructed
          return 1.0 - Math.exp(-d * d * 24.0) * 0.18;
        }}
      ], 28, 1, { capBot: true, capTop: true });

      // Crisp sculpted emerald silk sweetheart neckline trim & crisscross bodice accents (all strictly below y=0.328)
      for (const s of [-1, 1]) {
        g.addTube([
          [0.0,      0.278, 0.112, 0.0085],
          [s * 0.058, 0.312, 0.126, 0.0090],
          [s * 0.124, 0.320, 0.086, 0.0085],
          [s * 0.146, 0.312, 0.008, 0.0080],
          [s * 0.118, 0.308, -0.078, 0.0080],
          [0.0,      0.304, -0.096, 0.0080]
        ], 5, true, true);
        // Sculpted diagonal bodice seam rib accenting hourglass bust
        g.addTube([
          [s * 0.012, 0.175, 0.126, 0.009],
          [s * 0.078, 0.236, 0.136, 0.009],
          [s * 0.128, 0.298, 0.092, 0.008]
        ], 5, true, true);
      }

      // Ornate scalloped waist belt w/ proud embossed octagonal gem medallion clasp
      g.addCylinder(0, 0.00, 0, 0.162, 0.138, 0.072, 24, false);
      const med = g.vertCount();
      g.addCylinder(0, 0, 0, 0.048, 0.042, 0.028, 12, true, 8, 0.005, 1);
      g.addCylinder(0, 0.015, 0, 0.020, 0.013, 0.016, 8, true);
      g.transformSince(med, 0, 0.00, 0.120, Math.PI * 0.5, 0, 0, 1, 1, 1);

      // Scalloped gold-tasseled front & back emerald cloth tabard sashes hanging cleanly to knees
      g.addCurvedShell(10, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.084 + v * 0.018;
        const dip = Math.cos(s * 1.45) * 0.032 * v;
        const fold = Math.sin(u * Math.PI * 3) * 0.009 * v;
        return [s * w, -0.02 - v * 0.41 - dip, 0.122 + Math.cos(s * 1.4) * 0.016 + v * 0.038 + fold];
      }, 0.014, 1, true);
      g.addCurvedShell(10, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.092 + v * 0.028;
        const dip = Math.cos(s * 1.45) * 0.032 * v;
        const fold = Math.sin(u * Math.PI * 3) * 0.009 * v;
        return [s * w, -0.02 - v * 0.41 - dip, -0.108 - Math.cos(s * 1.3) * 0.016 - v * 0.046 + fold];
      }, 0.014, 1, false);
      // 7 gold tassel drops tracing BOTH front & back scalloped hems
      for (let i = -3; i <= 3; i++) {
        const s = i / 3;
        const dip = Math.cos(s * 1.45) * 0.032;
        g.addCylinder(i * 0.032, -0.456 - dip,  0.160 + Math.cos(s * 1.4) * 0.010, 0.007, 0.011, 0.046, 6, true);
        g.addCylinder(i * 0.036, -0.456 - dip, -0.156 - Math.cos(s * 1.3) * 0.010, 0.007, 0.011, 0.046, 6, true);
      }
      // Sculpted side hip sashes & ornamental thigh-strap O-rings suspended tightly around upper hips
      for (const s of [-1, 1]) {
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.175;
          return [s * (0.156 + v * 0.054), -0.02 - v * 0.25, z];
        }, 0.012, 1, s < 0);
        // Vertical hip-garter connector strap + brass O-ring flanking hip joint
        g.addRotBoxBevel(s * 0.160, -0.068, 0.0, 0.016, 0.088, 0.026, 0.004, 0, 0, s * 0.16, 1);
        const hr = g.vertCount();
        g.addTorus(0, 0, 0, 0.024, 0.006, 12, 5);
        g.transformSince(hr, s * 0.174, -0.112, 0.0, 0, Math.PI * 0.5, 0, 1, 1, 1);
        // Upper-thigh wrap strap band hugging top of hip contour cleanly
        const tr = g.vertCount();
        g.addTorus(0, 0, 0, 0.092, 0.010, 18, 5);
        g.transformSince(tr, s * 0.094, -0.114, 0.0, Math.PI * 0.5, 0, 0, 0.94, 1.0, 1.0);
      }
      return g.build();
    },

    // Deeply pleated multi-layered gothic ecclesiastical vestments w/ stole, capelet & hip censer (Archbishop Malakor!)
    torso_robe() {
      const g = new GeomBuilder();
      // Deeply fluted ankle-length inner cassock/robe (32 segs, 14 crisp vertical fabric folds — NO cone!)
      g.addLoft([
        { y: -0.88, rx: 0.34, rz: 0.29, mod: (a) => 1.0 + Math.sin(a * 14 + 0.2) * 0.105 + Math.cos(a * 7) * 0.045 },
        { y: -0.62, rx: 0.29, rz: 0.25, mod: (a) => 1.0 + Math.sin(a * 14 + 0.15) * 0.090 + Math.cos(a * 7) * 0.032 },
        { y: -0.34, rx: 0.23, rz: 0.19, mod: (a) => 1.0 + Math.sin(a * 12) * 0.072 }, // natural knee break
        { y: -0.12, rx: 0.185, rz: 0.148, mod: (a) => 1.0 + Math.sin(a * 10) * 0.048 },
        { y: 0.02,  rx: 0.146, rz: 0.112 }, // tight cinched waist
        { y: 0.24,  rx: 0.190, rz: 0.130 },
        { y: 0.44,  rx: 0.198, rz: 0.118 },
        { y: 0.52,  rx: 0.098, rz: 0.088 }
      ], 32, 1, { capBot: false, capTop: true });

      // Split layered gothic chasuble / dalmatic over-panels (front & back V-pointed hems break cone profile!)
      g.addCurvedShell(9, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.15 + v * 0.085;
        const point = (1 - Math.abs(s)) * 0.14 * v;
        const pleat = Math.sin(u * Math.PI * 5) * 0.018 * v;
        return [s * w, 0.00 - v * 0.56 - point, 0.128 + v * 0.115 + Math.cos(s * 1.1) * 0.024 + pleat];
      }, 0.016, 1, true);
      g.addCurvedShell(9, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.16 + v * 0.110;
        const point = (1 - Math.abs(s)) * 0.16 * v;
        const pleat = Math.sin(u * Math.PI * 5) * 0.022 * v;
        return [s * w, 0.00 - v * 0.58 - point, -0.114 - v * 0.132 - Math.cos(s * 1.1) * 0.026 + pleat];
      }, 0.016, 1, false);

      // Wide sculpted draped ecclesiastical shoulder mantle capelet (mozzetta) w/ undulating folds
      g.addLoft([
        { y: 0.22, rx: 0.284, rz: 0.204, mod: (a) => 1.0 + Math.sin(a * 12) * 0.072 + Math.cos(a * 6) * 0.028 },
        { y: 0.34, rx: 0.258, rz: 0.180, mod: (a) => 1.0 + Math.sin(a * 12 + 0.1) * 0.056 },
        { y: 0.44, rx: 0.214, rz: 0.148, mod: (a) => 1.0 + Math.cos(a * 10) * 0.036 },
        { y: 0.52, rx: 0.138, rz: 0.118 },
        { y: 0.66, rx: 0.126, rz: 0.112, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.20 }
      ], 28, 1);
      // Ornate gothic reliquary brooch/clasp pinning mantle at throat
      g.addBoxBevel(0, 0.42, 0.162, 0.068, 0.068, 0.030, 0.010, 1);

      // Cinched layered waist sash + knot + dual hanging censer tassels on left hip
      g.addCylinder(0, 0.02, 0, 0.168, 0.160, 0.078, 22, false);
      g.addBoxBevel(0, 0.02, 0.130, 0.080, 0.068, 0.032, 0.010, 1);
      for (const [tx, bx, bz, drop] of [[-0.156, -0.214, 0.112, 0.28], [-0.178, -0.244, 0.128, 0.36]]) {
        g.addTube([[tx, 0.01, 0.072, 0.008], [(tx + bx) * 0.5, -drop * 0.5, 0.100, 0.007], [bx, -drop, bz, 0.007]], 4, true, true);
        g.addCylinder(bx, -drop - 0.026, bz, 0.016, 0.008, 0.052, 6, true);
      }

      // Sculpted hanging central embroidered stole panel + raised horizontal cross-bars & fringe
      g.addCurvedShell(10, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.054 + v * 0.032;
        const z = v < 0.28
          ? 0.156 + Math.sin(v * Math.PI * 3.0) * 0.016
          : 0.144 + (v - 0.28) * 0.275 + Math.sin(v * 7.0) * 0.010;
        return [s * w, 0.38 - v * 1.16, z];
      }, 0.015, 1, true);
      // Raised embroidered horizontal cross bars along stole
      for (let i = 0; i < 4; i++) {
        const t = 0.38 + i * 0.18;
        const yBar = 0.38 - t * 1.16;
        const zBar = 0.154 + (t - 0.28) * 0.275 + 0.012;
        g.addBoxBevel(0, yBar, zBar, 0.072 + t * 0.034, 0.018, 0.014, 0.004, 1);
      }

      // Linked chain + faceted octagonal gothic incense censer swinging freely outside right hip folds (zero pole degens!)
      g.addTube([[0.158, 0.01, 0.068, 0.008], [0.214, -0.13, 0.100, 0.007], [0.244, -0.24, 0.118, 0.007]], 4, true, true);
      const cIdx = g.vertCount();
      g.addCylinder(0, 0.00, 0, 0.042, 0.050, 0.044, 8, true);
      g.addCylinder(0, 0.016, 0, 0.055, 0.055, 0.014, 8, true);
      g.addCylinder(0, 0.042, 0, 0.046, 0.012, 0.040, 8, true);
      g.addCylinder(0, -0.040, 0, 0.010, 0.038, 0.042, 8, true);
      g.addCylinder(0, -0.068, 0, 0.004, 0.010, 0.022, 6, true);
      g.transformSince(cIdx, 0.244, -0.30, 0.118, 0, 0, 0, 1, 1, 1);
      return g.build();
    },

    // Heavy layered Gothic full-plate cuirass: fluted chest plates, sternum keel, multi-lame gorget, fauld hoops & hip tassets
    torso_plate_heavy() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.04, rx: 0.152, rz: 0.112 },
        { y: 0.04,  rx: 0.140, rz: 0.102 },
        { y: 0.15,  rx: 0.182, rz: 0.130, mod: (a) => 1.0 + Math.cos(a * 12) * 0.030 },
        { y: 0.25,  rx: 0.214, rz: 0.150, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.072 + Math.cos(a * 12) * 0.020 },
        { y: 0.35,  rx: 0.238, rz: 0.162, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.110 - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.035 + Math.cos(a * 12) * 0.016 },
        { y: 0.45,  rx: 0.218, rz: 0.130, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.04 },
        { y: 0.52,  rx: 0.110, rz: 0.098 }
      ], 28, 1, { capBot: true, capTop: true });

      g.addRotBoxBevel(0, 0.29, 0.172, 0.062, 0.38, 0.060, 0.014, -0.11, 0, 0, 1);
      g.addRotBoxBevel(0, 0.375, 0.178, 0.300, 0.036, 0.032, 0.009, -0.06, 0, 0, 1);
      for (const s of [-1, 1]) {
        for (let r = 0; r < 4; r++) {
          const ry = 0.20 + r * 0.058;
          g.addTube([
            [s * 0.024, ry - 0.022, 0.172 + (r === 3 ? 0.006 : 0), 0.011],
            [s * 0.110, ry + 0.014, 0.160, 0.010],
            [s * 0.186, ry + 0.048, 0.104, 0.008]
          ], 5, true, true);
        }
        g.addTube([
          [s * 0.010, 0.440, 0.128, 0.009],
          [s * 0.120, 0.452, 0.128, 0.009],
          [s * 0.205, 0.418, 0.072, 0.008]
        ], 5, true, true);
        for (let r = 0; r < 4; r++) {
          g.addBoxBevel(s * (0.045 + r * 0.052), 0.446 - r * 0.006, 0.138 - r * 0.012, 0.011, 0.011, 0.010, 0.003, 1);
        }
        g.addTube([
          [s * 0.110, 0.485, 0.095, 0.020],
          [s * 0.175, 0.505, 0.008, 0.021],
          [s * 0.150, 0.470, -0.090, 0.019]
        ], 6, true, true);
        g.addTube([
          [s * 0.212, 0.435, 0.084, 0.014],
          [s * 0.230, 0.360, 0.006, 0.015],
          [s * 0.208, 0.298, -0.082, 0.013]
        ], 5, true, true);
      }
      for (let i = 0; i < 4; i++) {
        g.addCylinder(0, 0.060 + i * 0.042, 0.008, 0.152 + i * 0.015, 0.162 + i * 0.015, 0.030, 22, false);
      }

      // Tall upturned multi-lame Gothic gorget collar with rolled rim
      g.addLoft([
        { y: 0.455, rx: 0.202, rz: 0.142 },
        { y: 0.510, rx: 0.140, rz: 0.118 },
        { y: 0.560, rx: 0.118, rz: 0.108, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.10 + Math.pow(Math.max(0, Math.sin(a)), 6) * 0.07 },
        { y: 0.598, rx: 0.110, rz: 0.102, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.08 }
      ], 22, 1);
      g.addCylinder(0, 0.532, 0, 0.132, 0.124, 0.026, 22, false);
      g.addCylinder(0, 0.572, 0, 0.120, 0.113, 0.024, 22, false);
      const gr = g.vertCount();
      g.addTorus(0, 0, 0, 0.110, 0.011, 20, 5);
      g.transformSince(gr, 0, 0.596, 0, Math.PI * 0.5, 0, 0, 1, 0.94, 1);

      // Heavy waist belt + buckle, 4 overlapping fauld hoops, front groin guard & 4-lame articulated hip tassets
      g.addCylinder(0, 0.00, 0, 0.166, 0.158, 0.062, 22, false);
      g.addBoxBevel(0, 0.00, 0.128, 0.096, 0.076, 0.036, 0.010, 1);
      g.addBoxBevel(0, 0.00, 0.148, 0.052, 0.040, 0.014, 0.005, 1);
      for (let i = 0; i < 4; i++) {
        g.addCylinder(0, -0.046 - i * 0.040, 0, 0.168 + i * 0.012, 0.160 + i * 0.010, 0.040, 22, false);
      }
      g.addCurvedShell(6, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.100 - v * 0.038), -0.02 - v * 0.26, 0.130 + Math.cos(s * 1.2) * 0.026 + v * 0.030];
      }, 0.016, 1, true);
      for (const s of [-1, 1]) {
        for (const zs of [-0.046, 0.046]) {
          g.addRotBoxBevel(s * 0.168, -0.036, zs, 0.022, 0.080, 0.032, 0.004, 0, 0, s * 0.14, 1);
        }
        for (let l = 0; l < 4; l++) {
          const yTop = -0.058 - l * 0.062;
          const rBase = 0.168 + l * 0.015;
          g.addCurvedShell(3, 6, (u, v) => {
            const z = (u - 0.5) * (0.178 - l * 0.011);
            const bow = Math.cos((u - 0.5) * 2.2) * 0.026;
            return [s * (rBase + bow + v * 0.020), yTop - v * 0.068, z + 0.010];
          }, 0.014, 1, s < 0);
        }
      }
      return g.build();
    },

    // Fitted chainmail hauberk: mail torso, scalloped split skirt, coif collar, diagonal leather baldric & buckle
    torso_chainmail() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.06, rx: 0.150, rz: 0.110 },
        { y: 0.04,  rx: 0.138, rz: 0.101, mod: (a) => 1.0 + Math.cos(a * 22) * 0.014 },
        { y: 0.16,  rx: 0.176, rz: 0.126, mod: (a) => 1.0 + Math.cos(a * 22) * 0.016 },
        { y: 0.26,  rx: 0.202, rz: 0.143, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.055 + Math.cos(a * 22) * 0.014 },
        { y: 0.36,  rx: 0.220, rz: 0.150, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.075 + Math.cos(a * 22) * 0.012 },
        { y: 0.46,  rx: 0.196, rz: 0.118 },
        { y: 0.52,  rx: 0.104, rz: 0.094 }
      ], 30, 1, { capBot: true, capTop: true });
      for (let i = 0; i < 3; i++) {
        g.addCylinder(0, 0.14 + i * 0.085, 0.004, 0.184 + i * 0.016, 0.176 + i * 0.016, 0.020, 26, false);
      }
      g.addLoft([
        { y: 0.460, rx: 0.128, rz: 0.112 },
        { y: 0.505, rx: 0.112, rz: 0.104 },
        { y: 0.542, rx: 0.104, rz: 0.098 }
      ], 20, 1);
      const coif = g.vertCount();
      g.addTorus(0, 0, 0, 0.104, 0.012, 20, 5);
      g.transformSince(coif, 0, 0.540, 0, Math.PI * 0.5, 0, 0, 1, 0.95, 1);

      // Diagonal stitched leather baldric wrapping front & back with beveled brass chest buckle
      g.addTube([
        [0.150, 0.475,  0.098, 0.026],
        [0.075, 0.350,  0.152, 0.026],
        [-0.014, 0.215,  0.156, 0.026],
        [-0.096, 0.085,  0.132, 0.025],
        [-0.148, 0.005,  0.090, 0.024],
        [-0.154, 0.025, -0.056, 0.024],
        [-0.080, 0.145, -0.128, 0.025],
        [0.022,  0.285, -0.146, 0.025],
        [0.120,  0.420, -0.122, 0.025],
        [0.150, 0.475,  0.098, 0.026]
      ], 6, false, false);
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        g.addBoxBevel(0.122 - t * 0.212, 0.392 - t * 0.262, 0.166 - Math.sin(t * Math.PI) * 0.010, 0.010, 0.010, 0.010, 0.003, 1);
      }
      g.addRotBoxBevel(0.030, 0.278, 0.168, 0.072, 0.058, 0.028, 0.008, 0, 0, 0.86, 1);
      g.addRotBoxBevel(0.030, 0.278, 0.184, 0.038, 0.026, 0.010, 0.004, 0, 0, 0.86, 1);
      const dring = g.vertCount();
      g.addTorus(0, 0, 0, 0.026, 0.007, 12, 5);
      g.transformSince(dring, -0.048, 0.330, 0.172, 0.15, -0.30, 0.86, 1, 1, 1);

      // Heavy studded leather waist belt + iron buckle + side straps
      g.addCylinder(0, 0.00, 0, 0.162, 0.155, 0.068, 22, false);
      g.addBoxBevel(0, 0.00, 0.124, 0.084, 0.068, 0.032, 0.009, 1);
      g.addBoxBevel(0, 0.00, 0.142, 0.046, 0.034, 0.012, 0.004, 1);
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.164, -0.055, 0.030, 0.020, 0.085, 0.034, 0.004, 0, 0, s * 0.12, 1);
        g.addBoxBevel(s * 0.130, 0.00, 0.108, 0.014, 0.014, 0.014, 0.003, 1);
      }

      // Scalloped split mail hauberk skirt (y=-0.28..0.00)
      for (const s of [-1, 1]) {
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.030 + u * 0.128) - s * 0.004;
          const scallop = Math.abs(Math.sin(u * Math.PI * 3.0 + (s > 0 ? 0.4 : 0))) * 0.045 * v;
          const fold = Math.sin(u * Math.PI * 4.0) * 0.010 * v;
          return [x, -0.015 - v * 0.235 + scallop, 0.112 * Math.cos(u * 1.05) + v * 0.040 + fold];
        }, 0.014, 1, s > 0);
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.026 + u * 0.132);
          const scallop = Math.abs(Math.sin(u * Math.PI * 3.0 + (s > 0 ? 1.2 : 0.7))) * 0.045 * v;
          const fold = Math.sin(u * Math.PI * 4.0 + 0.5) * 0.010 * v;
          return [x, -0.015 - v * 0.250 + scallop, -0.104 * Math.cos(u * 1.05) - v * 0.048 + fold];
        }, 0.014, 1, s < 0);
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.185;
          const scallop = Math.abs(Math.sin(u * Math.PI * 2.0)) * 0.035 * v;
          return [s * (0.158 + v * 0.032 + Math.cos((u - 0.5) * 2.2) * 0.010), -0.015 - v * 0.205 + scallop, z];
        }, 0.013, 1, s < 0);
      }
      return g.build();
    },

    // Quilted ranger brigandine doublet: quilted ribs, asymmetrical shoulder guard/strap, quiver harness, utility belt & V-split tails
    torso_leather_ranger() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.03, rx: 0.146, rz: 0.107 },
        { y: 0.05,  rx: 0.135, rz: 0.099 },
        { y: 0.18,  rx: 0.172, rz: 0.123, mod: (a) => 1.0 + Math.cos(a * 14) * 0.022 },
        { y: 0.32,  rx: 0.206, rz: 0.141, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.064 + Math.cos(a * 14) * 0.014 },
        { y: 0.44,  rx: 0.202, rz: 0.126, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.03 },
        { y: 0.52,  rx: 0.100, rz: 0.090 }
      ], 26, 1, { capBot: true, capTop: true });

      for (const s of [-1, 1]) {
        for (const fx of [0.045, 0.105, 0.162]) {
          g.addTube([
            [s * fx, 0.435, 0.108 - fx * 0.18, 0.0085],
            [s * fx * 1.04, 0.290, 0.142 - fx * 0.22, 0.0085],
            [s * fx * 0.96, 0.140, 0.128 - fx * 0.20, 0.008],
            [s * fx * 0.88, 0.020, 0.104 - fx * 0.16, 0.0075]
          ], 4, true, true);
          g.addTube([
            [s * fx, 0.420, -0.102 + fx * 0.16, 0.008],
            [s * fx * 1.02, 0.270, -0.132 + fx * 0.20, 0.008],
            [s * fx * 0.94, 0.120, -0.116 + fx * 0.18, 0.0075]
          ], 4, true, true);
        }
      }
      // Reinforced horizontal brigandine lamellar chest panel
      g.addCurvedShell(6, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const y = 0.455 - v * 0.165 - Math.abs(s) * 0.018;
        const z = 0.118 + Math.cos(s * 1.25) * 0.034 - Math.abs(s) * 0.030 + Math.sin(v * Math.PI * 4.0) * 0.004;
        return [s * 0.170, y, z];
      }, 0.014, 1, true);
      for (let l = 0; l < 3; l++) {
        const yL = 0.408 - l * 0.052;
        g.addTube([
          [-0.155, yL - 0.008, 0.104, 0.007],
          [-0.070, yL + 0.004, 0.150, 0.007],
          [0.0,    yL + 0.008, 0.158, 0.007],
          [0.070,  yL + 0.004, 0.150, 0.007],
          [0.155,  yL - 0.008, 0.104, 0.007]
        ], 4, true, true);
      }
      // Asymmetrical reinforced leather shoulder guard arching cleanly over the left deltoid (-X)
      g.addCurvedShell(5, 8, (u, v) => {
        const z = (u - 0.5) * 0.21;
        const bow = Math.cos((u - 0.5) * 2.2) * 0.025;
        return [-0.155 - v * 0.095 - bow, 0.495 - v * 0.115 + bow * 0.35, z];
      }, 0.016, 1, true);
      g.addTube([
        [-0.098, 0.495, 0.082, 0.016],
        [-0.168, 0.512, 0.006, 0.017],
        [-0.148, 0.468, -0.082, 0.016]
      ], 6, true, true);
      g.addTube([
        [0.130, 0.480, 0.072, 0.013],
        [0.185, 0.495, 0.000, 0.014],
        [0.165, 0.455, -0.075, 0.013]
      ], 6, true, true);

      // Diagonal quiver harness strap wrapping chest & back with brass D-ring
      g.addTube([
        [-0.150, 0.480,  0.096, 0.023],
        [-0.072, 0.355,  0.150, 0.023],
        [0.018,  0.220,  0.154, 0.023],
        [0.098,  0.090,  0.130, 0.022],
        [0.146,  0.010,  0.088, 0.021],
        [0.152,  0.030, -0.056, 0.021],
        [0.082,  0.150, -0.126, 0.022],
        [-0.020, 0.290, -0.142, 0.022],
        [-0.118, 0.425, -0.122, 0.022],
        [-0.150, 0.480,  0.096, 0.023]
      ], 6, false, false);
      const dring = g.vertCount();
      g.addTorus(0, 0, 0, 0.030, 0.008, 12, 5);
      g.transformSince(dring, 0.052, 0.155, 0.168, 0.20, -0.35, -0.85, 1, 1, 1);

      // Buckled utility belt with contoured hip pouches
      g.addCylinder(0, 0.00, 0, 0.160, 0.153, 0.070, 22, false);
      g.addBoxBevel(0, 0.00, 0.122, 0.076, 0.062, 0.030, 0.009, 1);
      g.addBoxBevel(0, 0.00, 0.138, 0.042, 0.032, 0.012, 0.004, 1);
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 0.163, -0.027, 0.040, 0.064, 0.094, 0.088, 0.018, 1);
        g.addRotBoxBevel(s * 0.173, 0.004, 0.040, 0.056, 0.040, 0.090, 0.012, 0, 0, -s * 0.20, 1);
        g.addBoxBevel(s * 0.196, -0.020, 0.040, 0.012, 0.034, 0.018, 0.004, 1);
      }

      // Angled V-split leather ranger tunic tails
      for (const s of [-1, 1]) {
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.024 + u * (0.140 + v * 0.040));
          const len = 0.19 + Math.sin(u * Math.PI * 0.85) * 0.110 + (s < 0 ? 0.012 : 0);
          const fold = Math.sin(u * Math.PI * 2.5) * 0.014 * v;
          return [x, -0.012 - v * len, 0.120 * Math.cos(u * 1.15) + v * 0.044 + fold];
        }, 0.015, 1, s > 0);
        g.addCurvedShell(7, 6, (u, v) => {
          const x = s * (0.016 + u * (0.144 + v * 0.036));
          const len = 0.21 + (1 - u * 0.65) * 0.120;
          const fold = Math.sin(u * Math.PI * 3.0) * 0.016 * v;
          return [x, -0.012 - v * len, -0.110 * Math.cos(u * 1.05) - v * 0.058 + fold];
        }, 0.014, 1, s < 0);
      }
      return g.build();
    },

    // Layered runic arcane mantle: pleated shoulder drape, high arcana collar, sculpted gold filigree clasp, runic stole & split robe panels
    torso_robe_arcane() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.05, rx: 0.152, rz: 0.114 },
        { y: 0.04,  rx: 0.138, rz: 0.102 },
        { y: 0.18,  rx: 0.176, rz: 0.127, mod: (a) => 1.0 + Math.cos(a * 10) * 0.018 },
        { y: 0.32,  rx: 0.206, rz: 0.143, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.066 },
        { y: 0.45,  rx: 0.198, rz: 0.122 },
        { y: 0.52,  rx: 0.100, rz: 0.090 }
      ], 26, 1, { capBot: true, capTop: true });

      g.addLoft([
        { y: 0.225, rx: 0.272, rz: 0.196, mod: (a) => 1.0 + Math.sin(a * 12 + 0.3) * 0.065 + Math.cos(a * 6) * 0.026 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.10 },
        { y: 0.335, rx: 0.250, rz: 0.178, mod: (a) => 1.0 + Math.sin(a * 12) * 0.052 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.06 },
        { y: 0.440, rx: 0.212, rz: 0.150, mod: (a) => 1.0 + Math.cos(a * 10) * 0.034 },
        { y: 0.520, rx: 0.140, rz: 0.120 }
      ], 28, 1);
      g.addLoft([
        { y: 0.500, rx: 0.132, rz: 0.116 },
        { y: 0.575, rx: 0.124, rz: 0.112, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.22 - Math.pow(Math.max(0, Math.sin(a)), 4) * 0.10 },
        { y: 0.632, rx: 0.116, rz: 0.106, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.16 - Math.pow(Math.max(0, Math.sin(a)), 4) * 0.12 + Math.cos(a * 8) * 0.02 }
      ], 22, 1);
      const collarRim = g.vertCount();
      g.addTorus(0, 0, 0, 0.116, 0.010, 22, 5);
      g.transformSince(collarRim, 0, 0.628, -0.004, Math.PI * 0.5, 0, 0, 1, 0.92, 1);

      // Sculpted gold filigree chest clasp & side filigree scrolls
      g.addBoxBevel(0, 0.415, 0.158, 0.074, 0.070, 0.030, 0.010, 1);
      const claspRing = g.vertCount();
      g.addTorus(0, 0, 0, 0.027, 0.007, 12, 5);
      g.transformSince(claspRing, 0, 0.415, 0.178, 0.12, 0, 0, 1, 1, 1);
      g.addBoxBevel(0, 0.415, 0.180, 0.020, 0.020, 0.014, 0.004, 1);
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.030, 0.430, 0.150, 0.006],
          [s * 0.075, 0.442, 0.120, 0.005],
          [s * 0.118, 0.438, 0.080, 0.004]
        ], 4, true, true);
      }

      // Embossed vertical runic stole panel + raised diamond rune studs
      g.addCurvedShell(9, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.052 + v * 0.026;
        const z = 0.152 + Math.cos(s * 1.3) * 0.014 + v * 0.030 + Math.sin(v * 6.0) * 0.006;
        return [s * w, 0.385 - v * 0.62, z];
      }, 0.014, 1, true);
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const ry = 0.35 - t * 0.50;
        const rz2 = 0.168 + t * 0.028;
        g.addRotBoxBevel(0, ry, rz2, 0.020, 0.020, 0.012, 0.003, 0, 0, Math.PI * 0.25, 1);
        g.addBoxBevel((i % 2 ? 1 : -1) * 0.030, ry - 0.018, rz2 - 0.004, 0.009, 0.009, 0.008, 0.002, 1);
      }

      // Cinched ornate waist sash + medallion
      g.addCylinder(0, 0.015, 0, 0.166, 0.158, 0.074, 22, false);
      g.addBoxBevel(0, 0.015, 0.128, 0.082, 0.064, 0.032, 0.010, 1);
      const sashGem = g.vertCount();
      g.addCylinder(0, 0, 0, 0.026, 0.021, 0.018, 8, true);
      g.transformSince(sashGem, 0, 0.015, 0.150, Math.PI * 0.5, 0, 0, 1, 1, 1);

      // Split pleated arcane lower robe panels
      for (const s of [-1, 1]) {
        g.addCurvedShell(8, 7, (u, v) => {
          const x = s * (0.022 + u * (0.150 + v * 0.055));
          const len = 0.34 + Math.sin(u * Math.PI * 0.9) * 0.075;
          const pleat = Math.sin(u * Math.PI * 4.5) * 0.016 * v;
          return [x, -0.015 - v * len, 0.116 * Math.cos(u * 1.12) + v * 0.066 + pleat];
        }, 0.015, 1, s > 0);
        g.addCurvedShell(8, 7, (u, v) => {
          const x = s * (0.018 + u * (0.156 + v * 0.058));
          const len = 0.36 + (1 - u * 0.55) * 0.055;
          const pleat = Math.sin(u * Math.PI * 4.5 + 0.6) * 0.016 * v;
          return [x, -0.015 - v * len, -0.108 * Math.cos(u * 1.08) - v * 0.072 + pleat];
        }, 0.015, 1, s < 0);
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.190;
          const pleat = Math.sin(u * Math.PI * 3.0) * 0.012 * v;
          return [s * (0.160 + v * 0.040 + Math.cos((u - 0.5) * 2.2) * 0.012), -0.015 - v * 0.300, z + pleat];
        }, 0.013, 1, s < 0);
      }
      return g.build();
    },

    // --- Articulated 2-Segment Hero Limbs (exact joint pivots!) ---

    // Pivot at shoulder y=0, extends DOWN to y=-0.31, radius ~0.068 -> 0.055
    upper_arm() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.310, rx: 0.048, rz: 0.048 }, // rounded elbow socket
        { y: -0.275, rx: 0.054, rz: 0.056 },
        { y: -0.185, rx: 0.058, rz: 0.064 }, // lower bicep
        { y: -0.110, rx: 0.064, rz: 0.070 }, // bicep/tricep swell
        { y: -0.025, rx: 0.068, rz: 0.072 }, // deltoid sweep
        { y: 0.025,  rx: 0.058, rz: 0.060 }, // shoulder cap dome
        { y: 0.052,  rx: 0.024, rz: 0.026 }
      ], 16, 1, { capBot: true, capTop: true });
      return g.build();
    },

    // Pivot at elbow y=0, extends DOWN to y=-0.30, radius ~0.054 -> 0.042 + gauntlet cuff + hand
    forearm_gauntlet() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.228, rx: 0.038, rz: 0.042 }, // slender wrist
        { y: -0.178, rx: 0.048, rz: 0.052 }, // flared gauntlet/vambrace cuff ridge
        { y: -0.135, rx: 0.046, rz: 0.048 },
        { y: -0.075, rx: 0.054, rz: 0.056 }, // forearm muscle swell
        { y: -0.012, rx: 0.050, rz: 0.052 },
        { y: 0.032,  rx: 0.032, rz: 0.034 }  // rounded elbow cap
      ], 14, 1, { capBot: true, capTop: true });
      // Subtle angled gothic elbow guard/couter facing back (-Z)
      g.addRotBoxBevel(0, -0.012, -0.048, 0.072, 0.076, 0.042, 0.01, 0.25, 0, 0, 1);
      // Sculpted closed hand / gauntlet fist (y=-0.228..-0.300)
      g.addBoxBevel(0, -0.264, 0.008, 0.054, 0.072, 0.064, 0.016, 1);
      g.addRotBoxBevel(0.028, -0.258, 0.032, 0.024, 0.044, 0.028, 0.006, 0.35, 0, -0.22, 1);
      return g.build();
    },

    // Pivot at hip y=0, extends DOWN to y=-0.43, radius ~0.095 -> 0.068
    thigh_greave() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.430, rx: 0.062, rz: 0.064 }, // rounded knee end
        { y: -0.375, rx: 0.068, rz: 0.072 }, // above knee
        { y: -0.270, rx: 0.078, rz: 0.084, oz: 0.006 }, // lower quad
        { y: -0.140, rx: 0.092, rz: 0.098, oz: 0.008 }, // muscular mid-upper thigh
        { y: -0.020, rx: 0.095, rz: 0.100, oz: 0.000 }, // hip joint
        { y: 0.040,  rx: 0.074, rz: 0.078 }, // rounded hip socket dome
        { y: 0.062,  rx: 0.030, rz: 0.032 }
      ], 16, 1, { capBot: true, capTop: true });
      return g.build();
    },

    // Pivot at knee y=0, extends DOWN to y=-0.45, radius ~0.066 -> 0.052 + flared boot cuff + foot (+Z)
    shin_boot() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.390, rx: 0.046, rz: 0.050, oz: 0.000 }, // ankle
        { y: -0.320, rx: 0.048, rz: 0.052, oz: -0.004 },
        { y: -0.215, rx: 0.058, rz: 0.068, oz: -0.012 }, // calf swell curves rearward (-Z)
        { y: -0.125, rx: 0.064, rz: 0.072, oz: -0.010 },
        { y: -0.048, rx: 0.068, rz: 0.070, oz: 0.000 }, // flared knee-high boot cuff
        { y: 0.000,  rx: 0.064, rz: 0.066 },
        { y: 0.040,  rx: 0.036, rz: 0.038 }
      ], 16, 1, { capBot: true, capTop: true });
      // Sleek beveled gothic poleyn knee guard facing +Z
      g.addRotBoxBevel(0, -0.006, 0.060, 0.088, 0.096, 0.048, 0.014, 0.14, 0, 0, 1);
      // Forward-pointing realistic boot foot (+Z), flat sole planted EXACTLY at y = -0.450!
      g.addBoxBevel(0, -0.415, 0.048, 0.094, 0.070, 0.228, 0.016, 1);
      g.addRotBoxBevel(0, -0.382, 0.068, 0.082, 0.056, 0.118, 0.014, -0.32, 0, 0, 1);
      // Flat grounded sole slab at bottom
      g.addBox(0, -0.440, 0.048, 0.092, 0.020, 0.226, 1, 0.92, 0.94);
      return g.build();
    },

    // Clean realistic articulated single-segment limb (exact joint pivot y=0, extends DOWN to y=-1.0) for enemies/NPCs
    limb() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -1.00, rx: 0.058, rz: 0.072 },
        { y: -0.86, rx: 0.052, rz: 0.056 },
        { y: -0.62, rx: 0.064, rz: 0.072, oz: -0.008 },
        { y: -0.49, rx: 0.058, rz: 0.060 }, // crisp lower joint pinch
        { y: -0.44, rx: 0.068, rz: 0.070 }, // defined elbow/knee joint swell
        { y: -0.39, rx: 0.062, rz: 0.064 }, // crisp upper joint pinch
        { y: -0.20, rx: 0.084, rz: 0.088 },
        { y: 0.00,  rx: 0.086, rz: 0.088 }, // exact joint pivot
        { y: 0.048, rx: 0.048, rz: 0.050 }
      ], 16, 1, { capBot: true, capTop: true });
      g.addRotBoxBevel(0, -0.44, 0.058, 0.088, 0.096, 0.050, 0.014, 0.10, 0, 0, 1);
      g.addBoxBevel(0, -0.96, 0.054, 0.092, 0.080, 0.185, 0.014, 1);
      return g.build();
    },

    // Layered fluted overlapping gothic steel pauldrons w/ rolled rims, sun medallion & haute-piece
    pauldron() {
      const g = new GeomBuilder();
      // Upper fluted gothic plate dome (~0.15 radius)
      g.addCurvedShell(7, 14, (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.18;
        const flute = Math.cos(u * Math.PI * 6) * 0.006 * v;
        const r = 0.092 + v * 0.062 + flute;
        const x = Math.sin(a) * r * 0.94;
        const y = 0.072 - v * 0.108 + (1 - v) * 0.020;
        const z = Math.cos(a) * r * 1.04 - 0.012;
        return [x, y, z];
      }, 0.015, 1);
      // Rolled beveled upper rim ridge + central embossed spine crest
      g.addTube([
        [-0.088, 0.076, -0.028, 0.012],
        [-0.056, 0.088, 0.062, 0.012],
        [0.0,    0.092, 0.090, 0.013],
        [0.056,  0.088, 0.062, 0.012],
        [0.088,  0.076, -0.028, 0.012]
      ], 5, true, true);
      g.addRotBoxBevel(0, 0.042, 0.062, 0.026, 0.024, 0.118, 0.006, 0.55, 0, 0, 1);
      // 3 crisp overlapping fluted descending steel lames with subtle flared lower rims
      for (let k = 0; k < 3; k++) {
        const yOff = -0.032 - k * 0.038;
        const rad = 0.146 + k * 0.009;
        g.addCurvedShell(3, 10, (u, v) => {
          const a = (u - 0.5) * Math.PI * 1.06;
          const rimFlare = v > 0.72 ? 0.008 : 0.0;
          const rr = rad + v * 0.012 + rimFlare;
          return [Math.sin(a) * rr * 0.94, yOff - v * 0.040, Math.cos(a) * rr * 1.04 - 0.012];
        }, 0.012, 1);
      }
      // Embossed Paladin sun-emblem medallion mounted on outer flank
      const med = g.vertCount();
      g.addCylinder(0, 0, 0, 0.032, 0.028, 0.018, 10, true, 6, 0.004, 1);
      g.transformSince(med, 0, 0.00, 0.142, Math.PI * 0.5 + 0.35, 0, 0, 1, 1, 1);
      // Upturned gothic haute-piece neck flange
      g.addRotBoxBevel(0, 0.095, -0.005, 0.026, 0.072, 0.195, 0.007, 0, 0, 0.14, 1);
      return g.build();
    },

    // Flowing sculpted multi-fold cape with vertical drapery ripples & slight wind flare (y=0..-1.15)
    cloak() {
      const g = new GeomBuilder();
      g.addCurvedShell(14, 18, (u, v) => {
        const s = (u - 0.5) * 2.0; // -1..1
        const width = 0.42 + v * 0.36;
        const x = s * width * 0.5;
        const y = -v * 1.15 - Math.sin(u * Math.PI) * 0.03 * v;
        const shoulderWrap = (1 - v) * Math.pow(Math.abs(s), 2.0) * 0.07;
        const fold = Math.sin(u * Math.PI * 6.0 + v * 0.8) * (0.012 + v * 0.044);
        const z = -0.05 - v * 0.24 - Math.pow(v, 1.8) * 0.08 + shoulderWrap + fold;
        return [x, y, z];
      }, 0.012, 1.0, true);
      return g.build();
    },

    // --- Refined Dark-Fantasy Helms (sized cleanly for head_human: neck y=0, skull y=0.05..0.27) ---

    // Delicate ornate jeweled Sorceress diadem/circlet wrapping brow cleanly outside head_human & hairline with faceted jewel
    helm_circlet() {
      const g = new GeomBuilder();
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const peak = Math.pow(Math.max(0, Math.sin(a)), 6);
        pts.push([
          Math.cos(a) * 0.106,
          0.196 - peak * 0.016,
          Math.sin(a) * 0.127 + 0.002,
          0.0068 + peak * 0.0022
        ]);
      }
      g.addTube(pts, 6, false, false);
      // Curved filigree side wings flanking the central crest
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.016, 0.194, 0.128, 0.0055],
          [s * 0.048, 0.206, 0.112, 0.0042],
          [s * 0.082, 0.208, 0.072, 0.0032],
          [s * 0.102, 0.200, 0.028, 0.0022]
        ], 5, true, true);
        g.addTube([
          [s * 0.030, 0.186, 0.118, 0.0038],
          [s * 0.066, 0.188, 0.086, 0.0028],
          [s * 0.094, 0.182, 0.046, 0.0018]
        ], 4, true, true);
        g.addBoxBevel(s * 0.050, 0.204, 0.110, 0.011, 0.011, 0.010, 0.003, 1);
        g.addBoxBevel(s * 0.082, 0.206, 0.070, 0.009, 0.009, 0.008, 0.002, 1);
      }
      // Peaked central diadem crest & bezel collar
      g.addTube([
        [-0.034, 0.188, 0.122, 0.0048],
        [-0.016, 0.208, 0.130, 0.0050],
        [0.0,    0.216, 0.133, 0.0052],
        [0.016,  0.208, 0.130, 0.0050],
        [0.034,  0.188, 0.122, 0.0048]
      ], 5, true, true);
      g.addTorus(0, 0.198, 0.131, 0.0155, 0.0038, 8, 4);
      // Hard-faceted central jewel catching crisp specular highlights
      const jewelIdx = g.idx.length;
      g.addSphere(0, 0.198, 0.133, 0.0135, 0.019, 0.0085, 4, 4);
      g.flattenSince(jewelIdx, 1.0);
      return g.build();
    },

    // Sleek realistic gothic armet/sallet visor helm with pointed visor & breath slit
    helm_knight() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.045, rx: 0.096, rz: 0.118, oz: 0.006 },
        { y: 0.120, rx: 0.106, rz: 0.128, oz: 0.004 },
        { y: 0.205, rx: 0.108, rz: 0.130, oz: -0.004 },
        { y: 0.268, rx: 0.072, rz: 0.088, oz: -0.010 },
        { y: 0.292, rx: 0.024, rz: 0.032, oz: -0.012 }
      ], 20, 1, { capTop: true });
      // Pointed medieval visor beak facing +Z + central ridge comb
      g.addRotBoxBevel(0, 0.128, 0.122, 0.155, 0.068, 0.082, 0.012, 0.12, 0, 0, 1);
      g.addBoxBevel(0, 0.278, -0.012, 0.024, 0.048, 0.195, 0.006, 1);
      // Slight flared rear lobster-tail neck guard
      g.addRotBoxBevel(0, 0.062, -0.112, 0.165, 0.075, 0.048, 0.01, -0.35, 0, 0, 1);
      return g.build();
    },

    // Fluted Gothic knight greathelm: reinforced crown, front-to-back crest ridge, recessed T-visor, vent ribs & flared neck rim
    helm_greathelm() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.035, rx: 0.122, rz: 0.148, oz: 0.004, mod: (a) => 1.0 + Math.cos(a * 12) * 0.012 },
        { y: 0.085, rx: 0.116, rz: 0.142, oz: 0.004, mod: (a) => 1.0 + Math.cos(a * 12) * 0.016 },
        { y: 0.150, rx: 0.118, rz: 0.144, oz: 0.002, mod: (a) => 1.0 + Math.cos(a * 12) * 0.018 },
        { y: 0.215, rx: 0.114, rz: 0.140, oz: -0.002, mod: (a) => 1.0 + Math.cos(a * 12) * 0.014 },
        { y: 0.262, rx: 0.094, rz: 0.118, oz: -0.006 },
        { y: 0.288, rx: 0.052, rz: 0.072, oz: -0.008 }
      ], 24, 1, { capTop: true });
      const rim = g.vertCount();
      g.addTorus(0, 0, 0, 0.124, 0.012, 24, 5);
      g.transformSince(rim, 0, 0.048, 0.004, Math.PI * 0.5, 0, 0, 1, 1.08, 1);
      // Prominent beveled vertical crest ridge running front-to-back
      g.addRotBoxBevel(0, 0.278, 0.058, 0.026, 0.050, 0.150, 0.008, 0.10, 0, 0, 1);
      g.addRotBoxBevel(0, 0.274, -0.062, 0.026, 0.044, 0.140, 0.008, -0.10, 0, 0, 1);
      g.addRotBoxBevel(0, 0.290, -0.004, 0.020, 0.030, 0.070, 0.006, 0, 0, 0, 1);
      // Sharply framed recessed T-visor face plate & breathing vent ribs
      g.addRotBoxBevel(0, 0.178, 0.146, 0.190, 0.034, 0.026, 0.007, -0.06, 0, 0, 1);
      g.addRotBoxBevel(0, 0.162, 0.150, 0.150, 0.012, 0.020, 0.004, -0.06, 0, 0, 1);
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.082, 0.128, 0.138, 0.052, 0.096, 0.030, 0.007, 0.04, s * 0.30, -s * 0.06, 1);
        g.addRotBoxBevel(s * 0.098, 0.160, 0.122, 0.030, 0.062, 0.026, 0.006, 0.02, s * 0.45, 0, 1);
        for (let r = 0; r < 3; r++) {
          g.addRotBoxBevel(s * (0.042 + r * 0.020), 0.062 + (r % 2) * 0.014, 0.126 - r * 0.006, 0.012, 0.034, 0.014, 0.003, 0.30, s * 0.35, s * 0.35, 1);
        }
        g.addRotBoxBevel(s * 0.108, 0.095, 0.098, 0.014, 0.040, 0.014, 0.003, 0.26, s * 0.75, s * -0.20, 1);
        g.addRotBoxBevel(s * 0.112, 0.062, 0.080, 0.014, 0.034, 0.014, 0.003, 0.26, s * 0.85, s * -0.20, 1);
      }
      g.addRotBoxBevel(0, 0.108, 0.148, 0.064, 0.028, 0.024, 0.006, 0.05, 0, 0, 1);
      g.addBox(0, 0.152, 0.143, 0.116, 0.016, 0.010, 1);
      g.addBox(0, 0.126, 0.143, 0.020, 0.052, 0.010, 1);
      for (const sz of [-1, 1]) {
        g.addRotBoxBevel(0, 0.215, sz * 0.138, 0.030, 0.110, 0.020, 0.005, sz * -0.08, 0, 0, 1);
      }
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        g.addBoxBevel(i * 0.026, 0.180, 0.158, 0.009, 0.009, 0.008, 0.002, 1);
      }
      return g.build();
    },

    // Forged dark-iron horned warhelm: open-faced dome, riveted cheek guards, brow band, nasal guard & curved forged warhorns
    helm_horned() {
      const g = new GeomBuilder();
      // Upper skull dome cleanly clearing head_human brow/forehead (y = 0.172..0.298)
      g.addLoft([
        { y: 0.172, rx: 0.112, rz: 0.134, oz: -0.002 },
        { y: 0.228, rx: 0.105, rz: 0.126, oz: -0.006 },
        { y: 0.278, rx: 0.068, rz: 0.084, oz: -0.010 },
        { y: 0.298, rx: 0.028, rz: 0.036, oz: -0.012 }
      ], 20, 1, { capTop: true });
      // Forged rear-and-side nape skirt wrapping behind ears (leaving front face open between cheek guards!)
      g.addCurvedShell(6, 14, (u, v) => {
        const a = Math.PI * 0.78 + u * Math.PI * 1.44; // wraps +X side -> back -Z -> -X side
        const rx = 0.112 + v * 0.012;
        const rz = 0.132 + v * 0.014;
        return [Math.cos(a) * rx, 0.180 - v * 0.132, Math.sin(a) * rz - 0.004];
      }, 0.014, 1, false);
      // Heavy beveled brow reinforcement band & nasal guard bar
      g.addRotBoxBevel(0, 0.186, 0.126, 0.196, 0.036, 0.040, 0.009, -0.08, 0, 0, 1);
      g.addRotBoxBevel(0, 0.136, 0.138, 0.026, 0.098, 0.022, 0.006, 0.10, 0, 0, 1);
      g.addBoxBevel(0, 0.094, 0.142, 0.018, 0.020, 0.018, 0.004, 1);
      // Central forged skull crest ridge
      g.addRotBoxBevel(0, 0.282, 0.028, 0.022, 0.034, 0.172, 0.006, 0.06, 0, 0, 1);
      // Riveted sculpted cheek guards flaring cleanly along the jawline
      for (const s of [-1, 1]) {
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.146;
          const bow = Math.cos((u - 0.5) * 2.4) * 0.016;
          return [s * (0.104 + bow + v * 0.012 - Math.pow(Math.abs(z - 0.01), 2) * 0.35), 0.168 - v * 0.114, z + 0.016];
        }, 0.013, 1, s < 0);
        g.addTube([
          [s * 0.108, 0.064, 0.084, 0.010],
          [s * 0.118, 0.052, 0.020, 0.011],
          [s * 0.112, 0.054, -0.048, 0.010]
        ], 5, true, true);
        for (let r = 0; r < 4; r++) {
          g.addBoxBevel(s * (0.120 - r * 0.002), 0.142 - r * 0.026, 0.082 - r * 0.006, 0.011, 0.011, 0.011, 0.003, 1);
        }
        g.addBoxBevel(s * 0.088, 0.188, 0.134, 0.010, 0.010, 0.010, 0.003, 1);
        // Forged horn socket collar & proportional swept-back curved warhorns
        g.addCylinder(s * 0.108, 0.205, 0.010, 0.040, 0.034, 0.044, 9, true);
        g.addTube([
          [s * 0.100, 0.198, 0.016, 0.031],
          [s * 0.158, 0.234, -0.010, 0.024],
          [s * 0.198, 0.298, -0.040, 0.015],
          [s * 0.178, 0.364, -0.058, 0.007]
        ], 9, true, true);
        const hr = g.vertCount();
        g.addTorus(0, 0, 0, 0.030, 0.007, 10, 4);
        g.transformSince(hr, s * 0.128, 0.216, 0.004, 0, Math.PI * 0.5, s * -0.85, 1, 1, 1);
      }
      return g.build();
    },

    // Draped shadowy ranger cowl/hood framing face cleanly without clipping hair/brow
    helm_hood() {
      const g = new GeomBuilder();
      // Open-faced cowl shell wrapping temples, cheeks, back & crown (clearing head_human & hair cleanly!)
      g.addCurvedShell(9, 18, (u, v) => {
        // Angle wraps from right cheek (+X front) -> back (-Z) -> left cheek (-X front), leaving front face OPEN!
        const a = Math.PI * 0.72 + u * Math.PI * 1.56;
        const ca = Math.cos(a), sa = Math.sin(a);
        const crownT = Math.max(0, (v - 0.62) / 0.38);
        const rx = (0.132 - crownT * 0.088) * (1.0 + Math.sin(u * Math.PI * 5) * 0.025 * (1 - crownT));
        const rz = (0.152 - crownT * 0.068) * (1.0 + Math.cos(u * Math.PI * 4) * 0.022 * (1 - crownT));
        const oz = -0.008 - Math.pow(crownT, 1.5) * 0.095;
        const y = 0.020 + v * 0.280;
        return [ca * rx, y, oz + sa * rz];
      }, 0.014, 1, true);
      // Shadowed arched hood brow overhang curving over forehead (clears head_human brow y=0.17..0.22 cleanly!)
      g.addCurvedShell(5, 10, (u, v) => {
        const s = (u - 0.5) * 2.0; // -1..1 across brow
        const arch = Math.cos(s * Math.PI * 0.48);
        const x = s * (0.118 + (1 - v) * 0.008);
        const y = 0.205 + arch * 0.082 - v * 0.036;
        const z = 0.065 + arch * 0.062 + v * 0.056;
        return [x, y, z];
      }, 0.015, 1, true);
      // Thick rolled cloth hood-framing cheek/brow drape rim framing the face cleanly
      g.addTube([
        [-0.122, 0.032, 0.068, 0.016],
        [-0.126, 0.126, 0.088, 0.015],
        [-0.104, 0.218, 0.114, 0.015],
        [0.0,    0.256, 0.166, 0.016],
        [0.104,  0.218, 0.114, 0.015],
        [0.126,  0.126, 0.088, 0.015],
        [0.122,  0.032, 0.068, 0.016]
      ], 6, true, true);
      // Draped layered cloth collar folds around lower neck/shoulders
      g.addLoft([
        { y: -0.020, rx: 0.148, rz: 0.164, oz: -0.010, mod: (a) => 1.0 + Math.sin(a * 11 + 0.6) * 0.065 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.14 },
        { y: 0.022,  rx: 0.138, rz: 0.154, oz: -0.008, mod: (a) => 1.0 + Math.sin(a * 10 + 0.2) * 0.045 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.10 },
        { y: 0.052,  rx: 0.128, rz: 0.144, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 9) * 0.028 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.08 }
      ], 24, 1);
      // Pointed trailing cowl tail draping down back of neck (outward normal -Z -> flip=false!)
      g.addCurvedShell(7, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = (1 - Math.pow(v, 1.55)) * 0.102 + 0.006;
        const point = Math.pow(v, 2.0) * 0.095 * (1 - Math.abs(s) * 0.55);
        return [s * w, 0.245 - v * 0.30 - point, -0.126 - v * 0.072 - Math.cos(s * 1.2) * 0.016];
      }, 0.014, 1, false);
      return g.build();
    },

    // Arched Gothic bone-mitre crown for Archbishop Malakor & kings (neck base y=0)
    helm_crown() {
      const g = new GeomBuilder();
      // Heavy sculpted circlet band w/ bevel lip
      g.addCylinder(0, 0.212, 0, 0.104, 0.118, 0.054, 20, false);
      const band = g.vertCount();
      g.addTorus(0, 0, 0, 0.105, 0.009, 20, 5);
      g.transformSince(band, 0, 0.190, 0, Math.PI * 0.5, 0, 0, 1, 1.08, 1);
      // 6 swept jagged bone/gold crown spires around perimeter
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const h = i % 2 === 0 ? 0.125 : 0.078;
        g.addTube([
          [Math.cos(a) * 0.108, 0.232, Math.sin(a) * 0.116, 0.019],
          [Math.cos(a) * 0.118, 0.232 + h * 0.55, Math.sin(a) * 0.124, 0.012],
          [Math.cos(a) * 0.124, 0.232 + h, Math.sin(a) * 0.128, 0.003]
        ], 5, true, true);
      }
      // Twin tall arched ecclesiastical Gothic bone-mitre peaks (+Z front & -Z back)
      for (const sz of [-1, 1]) {
        g.addCurvedShell(6, 6, (u, v) => {
          const s = (u - 0.5) * 2;
          const halfW = (1 - Math.pow(v, 1.35)) * 0.095 + 0.008;
          return [s * halfW, 0.228 + v * 0.195, sz * (0.106 - v * 0.068 - s * s * 0.025)];
        }, 0.016, 1);
        // Raised vertical spine cross rib
        g.addRotBoxBevel(0, 0.315, sz * 0.078, 0.018, 0.165, 0.016, 0.004, sz * 0.34, 0, 0, 1);
      }
      g.addBoxBevel(0, 0.318, 0.090, 0.076, 0.016, 0.016, 0.004, 1);
      return g.build();
    },

    helm_wizard() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.205, 0, 0.215, 0.195, 0.022, 20, true);
      g.addTube([
        [0, 0.210, -0.008, 0.108],
        [0, 0.295, -0.028, 0.088],
        [-0.012, 0.382, -0.088, 0.056],
        [-0.028, 0.415, -0.175, 0.026],
        [-0.036, 0.378, -0.235, 0.009]
      ], 12, true, true);
      return g.build();
    },

    // --- Enemy Anatomy (upgraded menacing dark-fantasy silhouettes & crisp joint pivots) ---
    // Deeply socketed weathered human skull with sharp cheekbones, nasal aperture & clean jaw
    skull() {
      const g = new GeomBuilder();
      const angOff = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      g.addLoft([
        { y: -0.14, rx: 0.056, rz: 0.066, oz: 0.055 },
        { y: -0.08, rx: 0.084, rz: 0.098, oz: 0.044, mod: (a) => 1 + Math.cos(a * 14) * 0.035 },
        { y: -0.01, rx: 0.122, rz: 0.130, oz: 0.014, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.12 - Math.exp(-Math.pow(Math.abs(angOff(a)) - 0.36, 2) * 28) * 0.32 - Math.exp(-Math.pow(angOff(a), 2) * 44) * 0.24 },
        { y: 0.065, rx: 0.132, rz: 0.144, oz: -0.005, mod: (a) => 1 + Math.pow(Math.max(0, Math.sin(a)), 4) * 0.12 },
        { y: 0.14,  rx: 0.124, rz: 0.136, oz: -0.014 },
        { y: 0.20,  rx: 0.066, rz: 0.078, oz: -0.014 }
      ], 24, 1, { capBot: true, capTop: true });
      // Sculpted zygomatic cheek arches & overhanging bony brow ridges
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.014, 0.062, 0.136, 0.011],
          [s * 0.058, 0.068, 0.126, 0.010],
          [s * 0.104, 0.044, 0.086, 0.009]
        ], 5, true, true);
        g.addRotBoxBevel(s * 0.088, -0.032, 0.068, 0.032, 0.036, 0.068, 0.006, 0.14, s * 0.42, 0, 1);
      }
      return g.build();
    },

    // Towering hunched armored demonic torso for Azrael, Lord of Ash:
    // Thick, sharply faceted & beveled solid blackened obsidian pectoral & rib armor plates framing narrow recessed magma cracks
    demon_body() {
      const g = new GeomBuilder();
      // Slightly recessed inner volcanic core (peeks through ONLY in narrow recessed magma fissures between obsidian plates!)
      g.addLoft([
        { y: -0.46, rx: 0.28, rz: 0.20, oz: -0.02 },
        { y: -0.24, rx: 0.23, rz: 0.17, oz: 0.00, mod: (a) => 1.0 + Math.cos(a * 4) * 0.025 },
        { y: 0.04,  rx: 0.40, rz: 0.26, oz: 0.04, mod: (a) => 1.0 + Math.cos(a * 6) * 0.04 },
        { y: 0.34,  rx: 0.62, rz: 0.34, oz: 0.09, mod: (a) => 1.0 + Math.pow(Math.abs(Math.sin(a)), 2) * 0.08 },
        { y: 0.56,  rx: 0.68, rz: 0.36, oz: 0.12, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.16 },
        { y: 0.72,  rx: 0.31, rz: 0.23, oz: 0.17 }
      ], 26, 0.8, { capBot: true, capTop: true });

      // Sharp faceted beveled obsidian armor plates block (hard-faceted volcanic glass normals via flattenSince!)
      const plateStartIdx = g.idx.length;

      // Split-framed central obsidian sternum bastion flanking a narrow recessed glowing core fissure
      g.addRotBoxBevel(0, 0.54, 0.41, 0.24, 0.18, 0.15, 0.026, -0.20, 0, 0, 0.8); // upper sternal keystone
      g.addRotBoxBevel(0, 0.08, 0.36, 0.20, 0.16, 0.14, 0.024, -0.10, 0, 0, 0.8); // lower xiphoid armor plate
      for (const s of [-1, 1]) {
        // Thick sharply beveled obsidian sternum ridge rails framing the narrow central magma vent (gap ~0.055!)
        g.addRotBoxBevel(s * 0.092, 0.33, 0.43, 0.105, 0.34, 0.125, 0.022, -0.18, s * 0.14, s * -0.06, 0.8);

        // Thick, overlapping, sharply faceted obsidian pectoral carapace slabs (upper + lower angular plates!)
        g.addCurvedShell(4, 5, (u, v) => {
          const x = s * (0.14 + u * 0.46);
          const y = 0.60 - v * 0.22 - u * 0.075;
          const z = 0.45 - u * 0.20 + Math.sin(v * Math.PI) * 0.068;
          return [x, y, z];
        }, 0.068, 0.8, s > 0);
        g.addCurvedShell(4, 5, (u, v) => {
          const x = s * (0.15 + u * 0.42);
          const y = 0.36 - v * 0.18 - u * 0.045;
          const z = 0.43 - u * 0.18 + Math.sin(v * Math.PI) * 0.052;
          return [x, y, z];
        }, 0.062, 0.8, s > 0);
        // Sharp diagonal beveled obsidian brow-flange crowning each pectoral plate
        g.addRotBoxBevel(s * 0.34, 0.55, 0.37, 0.38, 0.10, 0.14, 0.022, -0.24, s * 0.34, s * -0.22, 0.8);
        g.addRotBoxBevel(s * 0.46, 0.36, 0.26, 0.22, 0.26, 0.16, 0.024, -0.12, s * 0.72, s * -0.12, 0.8);

        // 4 thick, faceted, sharply beveled obsidian rib-carapace armor plates wrapping flanks (narrow magma cracks between!)
        for (let r = 0; r < 4; r++) {
          const ry = -0.14 + r * 0.120;
          const rw = 0.34 + Math.sin(((r + 0.5) / 4.2) * Math.PI) * 0.26;
          // Front angular beveled rib slab
          g.addRotBoxBevel(s * (0.19 + rw * 0.32), ry + 0.02, 0.34 - r * 0.008, rw * 0.68, 0.092, 0.115, 0.020, -0.08, s * 0.40, s * -0.12, 0.8);
          // Side flank wrap beveled rib armor slab
          g.addRotBoxBevel(s * (rw * 0.94 + 0.10), ry + 0.045, 0.06, 0.125, 0.090, 0.30, 0.020, 0.08, s * 0.14, s * -0.10, 0.8);
          // Rear dorsal rib carapace plate
          g.addRotBoxBevel(s * (rw * 0.64), ry + 0.075, -0.24, rw * 0.66, 0.090, 0.125, 0.020, 0.16, s * -0.34, s * 0.10, 0.8);
        }
        // Thick armored abdominal oblique plates flanking lower waist
        g.addRotBoxBevel(s * 0.16, -0.22, 0.26, 0.20, 0.14, 0.11, 0.020, 0.08, s * 0.24, 0, 0.8);
      }
      // Crisp hard-faceted volcanic obsidian normals on all chest/rib armor plates!
      g.flattenSince(plateStartIdx, 0.88);

      // Upturned jagged gothic armored collar / gorget framing Azrael's head
      g.addLoft([
        { y: 0.60, rx: 0.42, rz: 0.30, oz: 0.13 },
        { y: 0.74, rx: 0.34, rz: 0.26, oz: 0.15, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.24 + Math.cos(a * 6) * 0.05 },
        { y: 0.84, rx: 0.36, rz: 0.28, oz: 0.12, mod: (a) => Math.sin(a) > 0.35 ? 0.82 : 1.0 + Math.max(0, -Math.sin(a)) * 0.28 }
      ], 22, 0.8);

      for (const s of [-1, 1]) {
        // Built-in 3-tier arched rib-plated obsidian shoulder pauldrons covering shoulder joints cleanly
        for (let l = 0; l < 3; l++) {
          const yBase = 0.64 - l * 0.14;
          const rBase = 0.23 + l * 0.045;
          g.addCurvedShell(5, 8, (u, v) => {
            const a = (u - 0.5) * Math.PI * 0.94;
            const ca = Math.cos(a), sa = Math.sin(a);
            const rr = rBase + v * 0.11 + Math.cos(u * Math.PI * 4) * 0.010;
            return [
              s * (0.56 + l * 0.09 + v * 0.25 - (1 - ca) * 0.06),
              yBase - v * 0.17 + ca * 0.09,
              sa * rr + 0.05
            ];
          }, 0.032, 0.8, s < 0);
        }
        // Upper shoulder socket armor cuff wrapping straight into arm joint
        g.addCylinder(s * 0.68, 0.36, 0.05, 0.21, 0.24, 0.24, 14, false);
        // Sweeping serrated curved pauldron horn-blades
        g.addTube([
          [s * 0.66, 0.64, 0.06, 0.140],
          [s * 0.96, 0.94, -0.02, 0.090],
          [s * 1.20, 1.32, -0.11, 0.022]
        ], 8, true, true);
        g.addTube([
          [s * 0.84, 0.54, 0.02, 0.098],
          [s * 1.10, 0.74, -0.06, 0.058],
          [s * 1.32, 0.98, -0.12, 0.016]
        ], 6, true, true);
      }

      // Hunched serrated dorsal carapace spines arching down back
      for (let i = 0; i < 7; i++) {
        const sp = 0.72 - i * 0.18;
        g.addRotBoxBevel(0, sp, -0.29 - (i < 3 ? 0.07 : 0), 0.088, 0.19, 0.38 - i * 0.026, 0.018, -0.68, 0, 0, 0.6);
      }
      // Heavy spiked forged iron war-belt + 12 perimeter iron spikes + horned skull buckle plate
      g.addCylinder(0, -0.38, 0, 0.36, 0.34, 0.15, 20, false);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const px = Math.cos(a) * 0.35, pz = Math.sin(a) * 0.27;
        g.addTube([[px, -0.38, pz, 0.038], [px * 1.28, -0.35, pz * 1.30, 0.006]], 5, true, true);
      }
      g.addBoxBevel(0, -0.38, 0.28, 0.24, 0.21, 0.13, 0.024, 0.8);
      for (const s of [-1, 1]) {
        g.addTube([[s * 0.09, -0.32, 0.34, 0.028], [s * 0.18, -0.24, 0.38, 0.008]], 5, true, true);
      }
      // Tattered obsidian front waist fauld banner w/ ragged V-notched hem + rear tattered fauld
      g.addCurvedShell(8, 7, (u, v) => {
        const s = (u - 0.5) * 2;
        const notch = Math.abs(Math.sin(u * Math.PI * 2.5)) * 0.10 * v;
        return [s * (0.19 - v * 0.055), -0.40 - v * 0.52 + notch, 0.25 + v * 0.11 + Math.sin(u * 10) * 0.022];
      }, 0.024, 1, true);
      g.addCurvedShell(7, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.20 - v * 0.045), -0.42 - v * 0.44 + Math.abs(s) * 0.08 * v, -0.24 - v * 0.10];
      }, 0.022, 1, false);
      // Curved multi-lame hip tassets & muscular armored upper-leg thigh/greave joint cuffs
      for (const s of [-1, 1]) {
        for (let l = 0; l < 2; l++) {
          g.addCurvedShell(4, 6, (u, v) => {
            const z = (u - 0.5) * (0.34 - l * 0.03);
            const bow = Math.cos((u - 0.5) * 2.1) * 0.055;
            return [s * (0.31 + l * 0.035 + bow + v * 0.05), -0.40 - l * 0.21 - v * 0.24, z + 0.02];
          }, 0.028, 0.8, s < 0);
        }
        g.addLoft([
          { y: -0.76, rx: 0.135, rz: 0.140, ox: s * 0.30, oz: 0.01 },
          { y: -0.58, rx: 0.165, rz: 0.172, ox: s * 0.30, oz: 0.02 },
          { y: -0.40, rx: 0.175, rz: 0.180, ox: s * 0.29, oz: 0.01 }
        ], 14, 0.8, { capBot: false, capTop: true });
      }
      return g.build();
    },

    // Arched skeletal-ribbed clawed bat wings with exact curve-fitted scalloped tattered membranes!
    demon_wings() {
      const g = new GeomBuilder();
      const evalQuad = (p0, p1, p2, t) => {
        const mt = 1 - t;
        return [
          mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
          mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
          mt * mt * p0[2] + 2 * mt * t * p1[2] + t * t * p2[2]
        ];
      };
      const addCurvedBone = (p0, p1, p2, r0, r1, r2, segs) => {
        const pts = [];
        for (let k = 0; k <= 6; k++) {
          const t = k / 6;
          const p = evalQuad(p0, p1, p2, t);
          const r = (1 - t) * (1 - t) * r0 + 2 * (1 - t) * t * r1 + t * t * r2;
          pts.push([p[0], p[1], p[2], r]);
        }
        g.addTube(pts, segs || 6, true, true);
      };
      // Seamless curved scalloped tattered membrane attached EXACTLY along adjacent bone curves!
      const spanCurvedMem = (a0, a1, a2, b0, b1, b2, scallop, tearSeed, side) => {
        g.addCurvedShell(7, 7, (u, v) => {
          // Offset slightly off shared wrist/root point so v=0 row never collapses to zero-area tris
          const vt = 0.06 + 0.94 * v;
          const pa = evalQuad(a0, a1, a2, vt);
          const pb = evalQuad(b0, b1, b2, vt);
          // Smooth catenary bat-wing scallop pulling trailing edge inward + gentle ragged tears
          const scPull = Math.pow(v, 1.55) * Math.sin(u * Math.PI) * scallop;
          const tear = v > 0.74 ? Math.abs(Math.sin(u * Math.PI * 3.0 + tearSeed)) * 0.065 * ((v - 0.74) / 0.26) : 0;
          const pull = Math.min(0.42, scPull + tear);
          const mx = pa[0] + (pb[0] - pa[0]) * u;
          const my = pa[1] + (pb[1] - pa[1]) * u;
          const mz = pa[2] + (pb[2] - pa[2]) * u;
          const anchorX = (a0[0] + b0[0]) * 0.5;
          const anchorY = (a0[1] + b0[1]) * 0.5;
          const anchorZ = (a0[2] + b0[2]) * 0.5;
          const billow = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.08;
          return [
            mx + (anchorX - mx) * pull,
            my + (anchorY - my) * pull + pull * 0.08,
            mz + (anchorZ - mz) * pull - billow
          ];
        }, 0, 1.0, side < 0);
      };

      for (const s of [-1, 1]) {
        const root = [s * 0.30, 0.50, -0.22];
        const shoulderBend = [s * 0.78, 1.12, -0.36];
        const wrist = [s * 1.24, 1.60, -0.44];
        const leadMid = [s * 1.98, 1.94, -0.62];
        const tip = [s * 2.66, 1.84, -0.82];
        const flank = [s * 0.36, -0.20, -0.28];

        // Thick muscular skeletal wing-arm bone + condyle joint bulges
        g.addTube([
          [root[0], root[1], root[2], 0.120],
          [shoulderBend[0], shoulderBend[1], shoulderBend[2], 0.095],
          [wrist[0], wrist[1], wrist[2], 0.090],
          [s * 1.72, 1.84, -0.56, 0.064],
          [s * 2.24, 1.92, -0.68, 0.042],
          [tip[0], tip[1], tip[2], 0.018]
        ], 7, true, true);
        // Wicked curved upper thumb-spur talon + secondary wrist claw
        g.addTube([
          [wrist[0], wrist[1], wrist[2], 0.056],
          [wrist[0] + s * 0.07, wrist[1] + 0.28, wrist[2] + 0.16, 0.032],
          [wrist[0] + s * 0.15, wrist[1] + 0.44, wrist[2] + 0.26, 0.008]
        ], 6, true, true);
        g.addTube([
          [wrist[0], wrist[1], wrist[2], 0.040],
          [wrist[0] - s * 0.05, wrist[1] + 0.20, wrist[2] + 0.12, 0.020],
          [wrist[0] - s * 0.08, wrist[1] + 0.32, wrist[2] + 0.18, 0.006]
        ], 5, true, true);

        // 4 gracefully CURVED articulated wing-finger struts (quadratic Bézier bone ribs!)
        const f1 = [wrist, [s * 1.96, 1.32, -0.64], [s * 2.34, 0.68, -0.78]];
        const f2 = [wrist, [s * 1.66, 0.90, -0.58], [s * 1.82, 0.08, -0.66]];
        const f3 = [wrist, [s * 1.24, 0.56, -0.48], [s * 1.18, -0.26, -0.52]];
        const f4 = [root,  [s * 0.72, 0.12, -0.36], [s * 0.64, -0.36, -0.42]];
        for (const f of [f1, f2, f3, f4]) {
          addCurvedBone(f[0], f[1], f[2], 0.048, 0.030, 0.013, 6);
        }

        // Exact curve-fitted deeply scalloped tattered double-sided membranes (ZERO triangle gap!)
        spanCurvedMem(wrist, leadMid, tip, f1[0], f1[1], f1[2], 0.34, 1.1, s);
        spanCurvedMem(f1[0], f1[1], f1[2], f2[0], f2[1], f2[2], 0.38, 2.3, s);
        spanCurvedMem(f2[0], f2[1], f2[2], f3[0], f3[1], f3[2], 0.36, 3.7, s);
        spanCurvedMem(root, shoulderBend, wrist, f3[0], f3[1], f3[2], 0.16, 4.9, s);
        spanCurvedMem(root, f4[1], f4[2], root, [s * 0.34, 0.14, -0.25], flank, 0.28, 6.1, s);
        spanCurvedMem(f3[0], f3[1], f3[2], f4[0], f4[1], f4[2], 0.30, 5.4, s);
      }
      return g.build();
    },

    // Menacing horned demonic visage w/ angular armored brow, fang-ridged jaw, segmented ram horns & iron ash-crown
    demon_head() {
      const g = new GeomBuilder();
      const angOff = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      // Gaunt sculpted demonic cranium & recessed eye hollows (aligned cleanly to eyeGlow at y=0.03, z=0.227!)
      g.addLoft([
        { y: -0.24, rx: 0.105, rz: 0.135, oz: 0.14 }, // clenched pointed chin
        { y: -0.10, rx: 0.185, rz: 0.215, oz: 0.08, mod: (a) => 1.0 + Math.abs(Math.cos(a)) * 0.18 - Math.exp(-Math.pow(Math.abs(angOff(a)) - 0.58, 2) * 20) * 0.08 }, // gaunt cheekbones
        { y: 0.05,  rx: 0.220, rz: 0.242, oz: 0.01, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.abs(angOff(a)) - 0.36, 2) * 22) * 0.29 }, // deep dark eye cavities
        { y: 0.17,  rx: 0.236, rz: 0.268, oz: -0.01, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.18 }, // menacing overhanging brow
        { y: 0.28,  rx: 0.190, rz: 0.225, oz: -0.04 },
        { y: 0.33,  rx: 0.125, rz: 0.150, oz: -0.05 }
      ], 26, 1, { capBot: true, capTop: true });

      // Razor nasal ridge & central armored V-brow crest
      g.addTube([[0, 0.18, 0.245, 0.026], [0, 0.09, 0.275, 0.022], [0, -0.02, 0.285, 0.018]], 5, true, true);
      g.addRotBoxBevel(0, 0.16, 0.258, 0.058, 0.12, 0.068, 0.012, 0.24, 0, 0, 1);

      // Angular armored brow wings, cheekbones, fang-ridged jaw & lower tusks
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.125, 0.165, 0.228, 0.20, 0.072, 0.135, 0.016, 0.22, 0, s * 0.34, 1);
        g.addRotBoxBevel(s * 0.182, -0.035, 0.145, 0.095, 0.064, 0.175, 0.012, -0.18, s * 0.36, 0, 1);
        // Sculpted flaring jaw mandible arm
        g.addTube([
          [s * 0.175, -0.06, 0.02, 0.042],
          [s * 0.152, -0.18, 0.13, 0.038],
          [s * 0.065, -0.22, 0.23, 0.032],
          [0.0,       -0.23, 0.26, 0.030]
        ], 6, true, true);
        // Prominent lower canine tusk + 2 flanking jagged jaw teeth + 2 upper fangs
        g.addTube([[s * 0.078, -0.155, 0.228, 0.020], [s * 0.090, -0.045, 0.256, 0.004]], 5, true, true);
        g.addTube([[s * 0.036, -0.162, 0.246, 0.012], [s * 0.038, -0.102, 0.260, 0.003]], 4, true, true);
        g.addTube([[s * 0.064, -0.048, 0.248, 0.015], [s * 0.070, -0.118, 0.256, 0.003]], 4, true, true);

        // Swept-back curved SEGMENTED ram horns curling wide & forward powerfully!
        const hPts = [];
        for (let k = 0; k <= 16; k++) {
          const t = k / 16;
          const ridge = 1.0 + Math.sin(t * Math.PI * 14) * 0.15;
          const r = (0.102 * Math.pow(1 - t, 0.85) + 0.009) * ridge;
          hPts.push([
            s * (0.17 + Math.sin(t * Math.PI * 0.88) * 0.56),
            0.16 + Math.pow(t, 1.48) * 0.90 - Math.sin(t * Math.PI) * 0.16,
            -0.02 - Math.sin(t * Math.PI) * 0.28 + Math.pow(t, 1.5) * 0.34,
            r
          ]);
        }
        g.addTube(hPts, 10, true, true);
        // Inner vertical curved crown horn
        g.addTube([
          [s * 0.10, 0.25, 0.04, 0.062],
          [s * 0.23, 0.62, 0.03, 0.040],
          [s * 0.28, 0.96, -0.02, 0.022],
          [s * 0.21, 1.20, -0.06, 0.006]
        ], 7, true, true);
      }

      // Jagged forged iron ash-crown encircling brow w/ 7 varied lancet iron spikes
      g.addCylinder(0, 0.225, 0.005, 0.232, 0.256, 0.082, 14, false);
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * 0.10 + (i / 6) * Math.PI * 0.80;
        const h = i === 3 ? 0.30 : (i % 2 === 0 ? 0.21 : 0.15);
        g.addRotBoxBevel(Math.cos(a) * 0.236, 0.265 + h * 0.46, Math.sin(a) * 0.262, 0.044, h, 0.036, 0.008, 0.16, -a + Math.PI * 0.5, 0, 0.6);
      }
      return g.build();
    },

    spider_body() {
      const g = new GeomBuilder();
      // Crisp segmented cephalothorax, waist pedicel & ribbed venomous abdomen
      g.addSphere(0, 0.34, 0.28, 0.28, 0.20, 0.34, 14, 9);
      g.addCylinder(0, 0.36, -0.06, 0.11, 0.11, 0.16, 10, true);
      g.addSphere(0, 0.48, -0.46, 0.45, 0.36, 0.58, 16, 10, (dx, dy, dz) => 1 + (dz < -0.5 ? -0.18 : 0) + Math.sin(dy * 10) * 0.045 + Math.cos(dz * 12) * 0.03);
      // Curved venomous fangs & pedipalps at front (+Z)
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.10, 0.30, 0.56, 0.050],
          [s * 0.15, 0.24, 0.74, 0.032],
          [s * 0.06, 0.14, 0.76, 0.012]
        ], 6, true, true);
        g.addTube([
          [s * 0.18, 0.34, 0.50, 0.032],
          [s * 0.30, 0.42, 0.66, 0.022],
          [s * 0.24, 0.26, 0.80, 0.014]
        ], 5, true, true);
      }
      // 8 crisp double-jointed angular spider legs planted cleanly at y = 0.0
      const zOffsets = [0.34, 0.16, -0.04, -0.24];
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = zOffsets[i];
          const spread = 0.26 + (i === 1 || i === 2 ? 0.16 : 0.05);
          const dirZ = (1.5 - i) * 0.22;
          g.addTube([
            [s * 0.20, 0.36, z, 0.056],
            [s * (0.58 + spread * 0.35), 0.78, z + dirZ * 0.65, 0.044],
            [s * (0.94 + spread * 0.45), 0.46, z + dirZ * 1.15, 0.030],
            [s * (1.16 + spread * 0.52), 0.01, z + dirZ * 1.55, 0.015]
          ], 6, true, true);
        }
      }
      for (let k = 1; k < g.pos.length; k += 3) {
        if (g.pos[k] < 0.0) g.pos[k] = 0.0;
      }
      return g.build();
    },

    hound_body() {
      const g = new GeomBuilder();
      // Gaunt predator anatomy: deep ribcage tapering to tucked muscular waist
      const torso = g.vertCount();
      g.addLoft([
        { y: -0.52, rx: 0.165, rz: 0.165, oz: -0.02 },
        { y: -0.18, rx: 0.145, rz: 0.140, oz: 0.035 },
        { y: 0.16,  rx: 0.220, rz: 0.240, oz: -0.02 },
        { y: 0.46,  rx: 0.190, rz: 0.200, oz: -0.01 }
      ], 14, 1, { capBot: true, capTop: true });
      g.transformSince(torso, 0, 0.56, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // Angular wolf skull, snarling open jaw & swept ears
      g.addTube([[0, 0.62, 0.40, 0.155], [0, 0.72, 0.66, 0.140]], 9, true, true);
      g.addBoxBevel(0, 0.69, 0.86, 0.145, 0.11, 0.28, 0.018, 1);
      g.addRotBoxBevel(0, 0.59, 0.84, 0.11, 0.052, 0.23, 0.010, 0.28, 0, 0, 1);
      for (const s of [-1, 1]) {
        g.addCylinder(s * 0.10, 0.89, 0.58, 0.046, 0.008, 0.20, 5, true);
      }
      // 4 digitigrade legs firmly planted at y = 0.0
      for (const sx of [-0.155, 0.155]) {
        g.addTube([[sx, 0.52, 0.34, 0.072], [sx, 0.26, 0.32, 0.048], [sx, 0.01, 0.38, 0.040]], 7, true, true);
        g.addTube([[sx, 0.54, -0.38, 0.092], [sx, 0.26, -0.52, 0.052], [sx, 0.01, -0.40, 0.040]], 7, true, true);
      }
      // Arching dorsal spine tufts + whipping tail
      for (let i = 0; i < 4; i++) g.addRotBoxBevel(0, 0.77 - i * 0.02, 0.28 - i * 0.18, 0.044, 0.11, 0.12, 0.008, -0.45, 0, 0, 1);
      g.addTube([[0, 0.62, -0.48, 0.050], [0, 0.78, -0.78, 0.032], [0, 0.90, -0.98, 0.013]], 6, true, true);
      for (let k = 1; k < g.pos.length; k += 3) {
        if (g.pos[k] < 0.0) g.pos[k] = 0.0;
      }
      return g.build();
    },

    golem_body() {
      const g = new GeomBuilder();
      // Towering monolithic fractured stone/obsidian golem with sharp faceted planes & clear shoulder sockets (x=+-0.72, y=0.72)
      g.addFacetedRock(0, 0.48, 0, 0.62, 0.46, 0.42, 9, 6, 101);
      g.addFacetedRock(0, -0.18, 0, 0.40, 0.28, 0.30, 8, 5, 113);
      for (const s of [-1, 1]) {
        g.addFacetedRock(s * 0.72, 0.72, 0, 0.31, 0.33, 0.35, 8, 5, 127 + s * 9);
        // Beveled pectoral stone slab framing recessed central chest cleft
        g.addRotBoxBevel(s * 0.28, 0.50, 0.34, 0.34, 0.38, 0.18, 0.03, -0.12, s * 0.28, s * -0.08, 0.8);
      }
      g.addFacetedRock(0, 0.98, 0.24, 0.24, 0.20, 0.22, 7, 5, 139);
      // Dorsal jagged stone spires
      for (const s of [-1, 0, 1]) {
        g.addRotBoxBevel(s * 0.34, 0.96, -0.26, 0.15, 0.44, 0.15, 0.02, -0.48, 0, s * -0.18, 0.8);
      }
      return g.build();
    },

    wraith_body() {
      const g = new GeomBuilder();
      // Eerie tattered spectre shroud with crisp billowing pleats & deep reaper hood cavity
      g.addLoft([
        { y: -0.82, rx: 0.11, rz: 0.11, oz: -0.14, mod: (a) => 1 + Math.sin(a * 5) * 0.26 },
        { y: -0.48, rx: 0.28, rz: 0.22, oz: -0.08, mod: (a) => 1 + Math.sin(a * 6 + 0.3) * 0.18 },
        { y: -0.06, rx: 0.22, rz: 0.18, oz: -0.02, mod: (a) => 1 + Math.cos(a * 7) * 0.08 },
        { y: 0.36,  rx: 0.30, rz: 0.18, oz: 0.00 },
        { y: 0.54,  rx: 0.16, rz: 0.14, oz: 0.02 }
      ], 18, 1, { capTop: true });
      // Deep overhanging pointed reaper hood hiding shadow void
      g.addLoft([
        { y: 0.48, rx: 0.16, rz: 0.18, oz: 0.02 },
        { y: 0.68, rx: 0.18, rz: 0.22, oz: 0.04 },
        { y: 0.86, rx: 0.09, rz: 0.14, oz: -0.06 },
        { y: 0.94, rx: 0.02, rz: 0.03, oz: -0.18 }
      ], 16, 1, { capTop: true });
      // Tattered shroud shoulder streamers
      for (const s of [-1, 1]) {
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.22;
          return [s * (0.28 + v * 0.14), 0.42 - v * 0.72, z - v * 0.18 + Math.sin(v * 5) * 0.03];
        }, 0, 1, s < 0);
      }
      return g.build();
    },

    // --- Visible Equipped Weapons (origin at hand grip y = 0) ---

    // Slightly smaller crisp faceted arcane crystal sphere (r=0.072) drawn inside staff fork
    orb_crystal() {
      const g = new GeomBuilder();
      g.addSphere(0, 0, 0, 0.072, 0.072, 0.072, 10, 6);
      g.flattenSince(0, 0.88);
      return g.build();
    },

    // Realistic Gothic arming sword: wheel pommel, waisted grip, curved quillons, fuller-grooved diamond blade
    weapon_sword() {
      const g = new GeomBuilder();
      const pom = g.vertCount();
      g.addCylinder(0, 0, 0, 0.042, 0.042, 0.028, 8, true);
      g.transformSince(pom, 0, -0.175, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // Tapered leather-ribbed grip
      g.addLoft([
        { y: -0.145, rx: 0.022, rz: 0.026 },
        { y: -0.02,  rx: 0.027, rz: 0.032 },
        { y: 0.115,  rx: 0.023, rz: 0.027 }
      ], 10, 1, { capBot: true, capTop: true });
      // Gracefully curved gothic crossguard quillons with flared tips
      for (const s of [-1, 1]) {
        g.addTube([
          [0, 0.125, 0, 0.022],
          [s * 0.11, 0.132, 0, 0.017],
          [s * 0.18, 0.165, 0, 0.022]
        ], 6, true, true);
      }
      g.addBoxBevel(0, 0.125, 0, 0.078, 0.044, 0.058, 0.008, 1);
      // Sharp diamond blade with central raised fuller edge ribs
      g.addBlade(0.142, 0.94, 0.092, 0.056, 0.028, 0.22);
      g.addBoxBevel(0, 0.44, 0, 0.022, 0.52, 0.034, 0.004, 1);
      return g.build();
    },

    // Wicked notched dark-iron fluted demonic greatsword (NO foam cross!)
    weapon_greatsword() {
      const g = new GeomBuilder();
      // Heavy clawed iron pommel & long two-handed ribbed hilt
      g.addCylinder(0, -0.28, 0, 0.048, 0.026, 0.11, 8, true);
      g.addLoft([
        { y: -0.23, rx: 0.028, rz: 0.032 },
        { y: -0.04, rx: 0.033, rz: 0.036 },
        { y: 0.14,  rx: 0.028, rz: 0.032 }
      ], 10, 1, { capBot: true, capTop: true });
      // Sweeping spiked demonic winged crossguard curling menacingly upward along blade
      for (const s of [-1, 1]) {
        g.addTube([
          [0, 0.15, 0, 0.038],
          [s * 0.18, 0.16, 0, 0.032],
          [s * 0.34, 0.26, 0, 0.024],
          [s * 0.40, 0.39, 0, 0.008]
        ], 6, true, true);
        // Wicked ricasso parry fangs above guard
        g.addRotBoxBevel(s * 0.135, 0.38, 0, 0.088, 0.038, 0.030, 0.006, 0, 0, s * 0.62, 1);
        g.addRotBoxBevel(s * 0.110, 0.72, 0, 0.072, 0.036, 0.026, 0.005, 0, 0, s * 0.58, 1);
        g.addRotBoxBevel(s * 0.088, 1.06, 0, 0.064, 0.034, 0.024, 0.005, 0, 0, s * 0.55, 1);
      }
      g.addBoxBevel(0, 0.155, 0, 0.18, 0.085, 0.092, 0.014, 1);
      // Broad tapered dark-iron fluted cleaver blade w/ central spine ridge
      g.addBlade(0.18, 1.44, 0.175, 0.112, 0.046, 0.30);
      g.addBoxBevel(0, 0.86, 0, 0.044, 1.18, 0.056, 0.008, 1);
      return g.build();
    },

    weapon_axe() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.42, 0, 0.030, 0.035, 1.28, 10, true);
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.21, 0.88, 0, 0.32, 0.36, 0.040, 0.01, 0, 0, s * 0.18, 1);
        g.addRotBox(s * 0.31, 0.72, 0, 0.22, 0.18, 0.028, 0, 0, s * -0.35, 1, 0.6, 0.35);
      }
      g.addCylinder(0, 1.20, 0, 0.048, 0.007, 0.28, 6, true);
      return g.build();
    },

    weapon_hammer() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.44, 0, 0.032, 0.036, 1.34, 10, true);
      g.addBoxBevel(0, 0.98, 0, 0.54, 0.24, 0.24, 0.028, 1);
      g.addBoxBevel(0, 0.98, 0, 0.14, 0.28, 0.28, 0.02, 1);
      g.addCylinder(0, 1.24, 0, 0.052, 0.007, 0.26, 6, true);
      return g.build();
    },

    // Sleek double-curved dark-yew recurve bow w/ wrapped grip, horn tips, taut string & nocked arrow
    weapon_bow() {
      const g = new GeomBuilder();
      // Gracefully double-curved dark-yew recurve bow limbs facing +Z
      g.addTube([
        [0, -0.84, -0.16, 0.014], // lower recurve horn tip
        [0, -0.76, -0.23, 0.019],
        [0, -0.58, 0.02, 0.025],
        [0, -0.28, 0.19, 0.030],
        [0, -0.10, 0.16, 0.033],
        [0,  0.00, 0.15, 0.036], // leather-wrapped riser grip
        [0,  0.10, 0.16, 0.033],
        [0,  0.28, 0.19, 0.030],
        [0,  0.58, 0.02, 0.025],
        [0,  0.76, -0.23, 0.019],
        [0,  0.84, -0.16, 0.014]  // upper recurve horn tip
      ], 8, true, true);
      // Slight wrapped grip swell collar
      g.addCylinder(0, 0.00, 0.15, 0.040, 0.040, 0.16, 10, true);
      // Taut thin bowstring
      g.addTube([[0, -0.78, -0.22, 0.0055], [0, 0.78, -0.22, 0.0055]], 4);
      // Nocked feathered arrow resting cleanly along +Z across grip shelf
      g.addTube([[0.012, 0.03, -0.22, 0.007], [0.012, 0.03, 0.44, 0.007]], 5, true, true);
      g.addBox(0.012, 0.03, -0.14, 0.052, 0.005, 0.11, 1);
      g.addBox(0.012, 0.03, -0.14, 0.005, 0.052, 0.11, 1);
      const ah = g.vertCount();
      g.addCylinder(0, 0, 0, 0.020, 0.003, 0.095, 4, true);
      g.transformSince(ah, 0.012, 0.03, 0.48, Math.PI * 0.5, 0, 0, 1, 1, 1);
      return g.build();
    },

    weapon_crossbow() {
      const g = new GeomBuilder();
      g.addBoxBevel(0, 0, 0.24, 0.075, 0.095, 0.86, 0.012, 1);
      g.addTube([
        [-0.46, 0.04, 0.38, 0.022],
        [-0.24, 0.04, 0.54, 0.034],
        [0, 0.04, 0.58, 0.038],
        [0.24, 0.04, 0.54, 0.034],
        [0.46, 0.04, 0.38, 0.022]
      ], 6, true, true);
      g.addTube([[-0.44, 0.04, 0.38, 0.007], [0, 0.04, 0.12, 0.007], [0.44, 0.04, 0.38, 0.007]], 4);
      return g.build();
    },

    // Gnarlier thickened twisted dark-wood Sorceress staff w/ asymmetrical fork cradling orb_crystal (r=0.072) at (0, 1.04, 0)
    weapon_staff() {
      const g = new GeomBuilder();
      g.addCylinder(0, -0.80, 0, 0.020, 0.034, 0.12, 8, true);
      // Thick gnarled spiraling main trunk + secondary braided root tendril splitting asymmetrically at crown
      const configs = [
        { phase: 0.0,       topY: 1.22, maxR: 0.118, radBase: 0.032, spreadAng: 1.95 },
        { phase: Math.PI,   topY: 1.09, maxR: 0.104, radBase: 0.024, spreadAng: 1.45 }
      ];
      for (const cfg of configs) {
        const pts = [];
        const steps = 24;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const y = -0.78 + t * (cfg.topY + 0.78);
          let spiralR, ang, rad;
          if (y < 0.74) {
            const f = (y + 0.78) / 1.52;
            const knot = Math.sin(f * Math.PI * 11) * 0.006;
            spiralR = 0.016 + Math.sin(f * Math.PI) * 0.014;
            ang = cfg.phase + f * Math.PI * 4.2;
            rad = cfg.radBase + f * 0.012 + knot;
          } else {
            const f = (y - 0.74) / (cfg.topY - 0.74);
            spiralR = 0.028 + Math.sin(f * Math.PI * 0.85) * cfg.maxR;
            ang = cfg.phase + 4.2 * Math.PI + f * cfg.spreadAng;
            rad = (cfg.radBase + 0.012) * (1 - f * 0.60);
          }
          pts.push([Math.cos(ang) * spiralR, y, Math.sin(ang) * spiralR, Math.max(0.011, rad)]);
        }
        g.addTube(pts, 7, true, true);
      }
      // Knotty bark collar & twisted wood spur cradling beneath orb pocket
      g.addTorus(0, 0.76, 0, 0.048, 0.016, 12, 6);
      g.addTube([[0.036, 0.74, 0.02, 0.022], [0.095, 0.86, 0.055, 0.016], [0.072, 0.96, 0.042, 0.010]], 5, true, true);
      return g.build();
    },

    weapon_wand() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.28, 0, 0.026, 0.018, 0.68, 8, true);
      g.addCylinder(0, 0.64, 0, 0.042, 0.034, 0.06, 8, true);
      g.addCylinder(0, 0.77, 0, 0.056, 0.006, 0.22, 6, true);
      return g.build();
    },

    // --- Visible Off-Hands ---

    // Sleek curved gothic heater shield facing +Z w/ proud beveled rim & embossed cross relief (Ref 1 Paladin!)
    offhand_shield() {
      const g = new GeomBuilder();
      const halfWAt = (v) => v < 0.24 ? 0.258 : Math.max(0.018, 0.258 * Math.pow(1 - (v - 0.24) / 0.76, 0.72));
      // Recessed curved iron inner dish face
      g.addCurvedShell(9, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const hw = halfWAt(v);
        const y = 0.30 - v * 0.78;
        const z = Math.cos(s * 0.90) * 0.072 - Math.abs(s) * 0.010;
        return [s * hw, y, z];
      }, 0.030, 1);
      // Proud raised beveled outer border rim framing shield perimeter
      const rimPts = [];
      for (let i = 0; i <= 8; i++) {
        const v = i / 8, hw = halfWAt(v);
        rimPts.push([-hw, 0.30 - v * 0.78, Math.cos(-0.90) * 0.072 + 0.008, 0.016]);
      }
      for (let i = 7; i >= 0; i--) {
        const v = i / 8, hw = halfWAt(v);
        rimPts.push([hw, 0.30 - v * 0.78, Math.cos(0.90) * 0.072 + 0.008, 0.016]);
      }
      rimPts.push([-halfWAt(0), 0.30, Math.cos(-0.90) * 0.072 + 0.008, 0.016]);
      g.addTube(rimPts, 6, false, false);
      // Proud raised embossed Gothic cross relief & domed boss
      g.addBoxBevel(0, -0.04, 0.074, 0.044, 0.64, 0.026, 0.008, 1);
      g.addCurvedShell(3, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * 0.22, 0.06 + (v - 0.5) * 0.042, Math.cos(s * 0.90) * 0.074 + 0.016];
      }, 0.016, 1);
      g.addSphere(0, 0.06, 0.082, 0.062, 0.062, 0.032, 10, 6);
      return g.build();
    },

    offhand_tower_shield() {
      const g = new GeomBuilder();
      g.addCurvedShell(8, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        const halfW = 0.30 * (1 - v * 0.14);
        return [s * halfW, 0.52 - v * 1.08, Math.cos(s * 0.85) * 0.095];
      }, 0.040, 1);
      g.addBoxBevel(0, 0.0, 0.092, 0.08, 1.02, 0.032, 0.01, 1);
      g.addBoxBevel(0, 0.12, 0.090, 0.54, 0.075, 0.030, 0.01, 1);
      return g.build();
    },

    // Tapered leather quiver packed with 7 visible fletched arrows
    offhand_quiver() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0, 0, 0.082, 0.118, 0.58, 12, true);
      g.addTorus(0, 0.27, 0, 0.118, 0.014, 12, 5);
      // 7 angled fletched arrows fanning out
      const offsets = [
        [-0.048, 0.032, 0.08], [0.052, 0.024, -0.07], [0.0, -0.052, 0.04],
        [-0.028, -0.024, -0.04], [0.026, 0.048, 0.05], [0.0, 0.0, 0.0], [-0.044, -0.036, 0.09]
      ];
      for (const [ox, oz, tilt] of offsets) {
        const s = g.vertCount();
        g.addCylinder(0, 0.18, 0, 0.011, 0.011, 0.34, 5, true);
        g.addBox(0, 0.30, 0, 0.058, 0.095, 0.008, 1);
        g.addBox(0, 0.30, 0, 0.008, 0.095, 0.058, 1);
        g.transformSince(s, ox, 0.22, oz, tilt, 0, -tilt * 0.8, 1, 1, 1);
      }
      return g.build();
    },

    // Compact ornate dark Gothic leather-bound grimoire w/ brass corner clasps, spine ribs & iron grip ring (~0.16x0.22x0.06)
    offhand_focus() {
      const g = new GeomBuilder();
      // Recessed parchment page block
      g.addBox(0.004, 0.0, 0.0, 0.144, 0.198, 0.040, 1);
      // Overhanging beveled front & back leather covers
      for (const sz of [-0.025, 0.025]) {
        g.addBoxBevel(0.0, 0.0, sz, 0.158, 0.214, 0.012, 0.004, 1);
      }
      // Rounded leather spine along -X with 4 raised binding cords
      g.addCylinder(-0.076, 0.0, 0.0, 0.030, 0.030, 0.214, 10, true);
      for (let i = 0; i < 4; i++) {
        const ry = -0.072 + i * 0.048;
        g.addBox(-0.082, ry, 0.0, 0.024, 0.012, 0.064, 1);
      }
      // 4 raised brass corner protector clasps on front & back covers
      for (const sy of [-0.092, 0.092]) {
        for (const sz of [-0.031, 0.031]) {
          g.addBoxBevel(0.064, sy, sz, 0.032, 0.030, 0.008, 0.003, 1);
        }
      }
      // Central small embossed octagonal seal medallion on front cover
      const seal = g.vertCount();
      g.addCylinder(0, 0, 0, 0.028, 0.024, 0.010, 8, true);
      g.transformSince(seal, 0.006, 0.0, 0.033, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // Twin iron book clasps gripping +X edge
      for (const sy of [-0.048, 0.048]) g.addBoxBevel(0.079, sy, 0.0, 0.012, 0.018, 0.062, 0.003, 1);
      // Forged iron top carry ring centered cleanly at grip edge
      g.addTorus(0.0, 0.125, 0.0, 0.026, 0.006, 12, 5);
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
