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

    // Mounded glowing coal/ember bed for inside forge firebox (ground/hearth floor y = 0)
    forge_coals() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.00, rx: 0.56, rz: 0.36, mod: (a) => 1.0 + Math.sin(a * 7) * 0.08 },
        { y: 0.10, rx: 0.48, rz: 0.31, mod: (a) => 1.0 + Math.cos(a * 6 + 0.4) * 0.10 },
        { y: 0.21, rx: 0.28, rz: 0.18, mod: (a) => 1.0 + Math.sin(a * 5) * 0.12 },
        { y: 0.28, rx: 0.08, rz: 0.05 }
      ], 14, 1.0, { capBot: true, capTop: true });
      // Jagged coal chunks piled across mound
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + 0.3;
        const r = 0.12 + (i % 3) * 0.12;
        g.addFacetedRock(
          Math.cos(a) * r,
          0.08 + (2 - (i % 3)) * 0.07,
          Math.sin(a) * r * 0.65,
          0.075 + (i % 2) * 0.025, 0.055, 0.065, 5, 4, 80 + i * 3.1
        );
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

    waypoint_pad() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.08, 0, 1.65, 1.54, 0.16, 8, true);
      g.addCylinder(0, 0.20, 0, 1.36, 1.28, 0.10, 8, true);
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
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + Math.cos(i * 4.3) * 0.28;
        const rad = 0.04 + (i % 4) * 0.065;
        const h = 0.14 + (i % 5) * 0.042;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.062, 0.18 + (i % 3) * 0.06, 0.062, 4);
      }
      return g.build();
    },

    grass_clump_tall() {
      const g = new GeomBuilder();
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + Math.sin(i * 6.1) * 0.22;
        const rad = 0.03 + (i % 3) * 0.055;
        const h = 0.36 + (i % 5) * 0.072;
        g.addGrassBlade(Math.cos(a) * rad, 0, Math.sin(a) * rad, a, h, 0.048, 0.22 + (i % 3) * 0.08, 0.095, 5);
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

    bones_pile() {
      const g = new GeomBuilder();
      const sk = g.vertCount();
      g.addSphere(0, 0.04, -0.02, 0.16, 0.17, 0.18, 10, 7);
      g.addBoxBevel(0, -0.10, 0.07, 0.16, 0.10, 0.14, 0.015, 1);
      g.transformSince(sk, -0.12, 0.14, 0.08, -0.25, 0.65, 0.18, 1, 1, 1);
      const femur = (x, y, z, ry, len) => {
        const s = g.vertCount();
        g.addCylinder(0, 0, 0, 0.030, 0.028, len, 6, true);
        g.addSphere(0, len * 0.5, 0, 0.048, 0.042, 0.042, 6, 4);
        g.addSphere(0, -len * 0.5, 0, 0.046, 0.040, 0.040, 6, 4);
        g.transformSince(s, x, y, z, 0, ry, Math.PI * 0.5, 1, 1, 1);
      };
      femur(0.18, 0.05, 0.22, 0.52, 0.62);
      femur(0.06, 0.05, -0.26, -0.84, 0.54);
      femur(-0.34, 0.05, -0.16, 0.18, 0.48);
      for (let i = 0; i < 4; i++) {
        g.addTube([
          [0.24 + i * 0.09, 0.02, -0.08, 0.018],
          [0.28 + i * 0.09, 0.16, 0.08, 0.016],
          [0.16 + i * 0.09, 0.10, 0.24, 0.014]
        ], 4, true, true);
      }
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

    sack_pile() {
      const g = new GeomBuilder();
      const sack = (x, y, z, rx, ry, rz, s) => {
        const st = g.vertCount();
        g.addLoft([
          { y: 0.00, rx: 0.22, rz: 0.19 },
          { y: 0.16, rx: 0.30, rz: 0.26, mod: (a) => 1 + Math.sin(a * 5) * 0.045 },
          { y: 0.36, rx: 0.26, rz: 0.22, mod: (a) => 1 + Math.cos(a * 6) * 0.055 },
          { y: 0.48, rx: 0.10, rz: 0.09 },
          { y: 0.58, rx: 0.16, rz: 0.14, mod: (a) => 1 + Math.sin(a * 7) * 0.10 }
        ], 12, 1, { capBot: true, capTop: true });
        g.transformSince(st, x, y, z, rx, ry, rz, s, s, s);
      };
      sack(-0.24, 0, 0.12, 0.06, 0.4, 0.08, 1.0);
      sack(0.26, 0, -0.06, -0.05, -0.6, -0.10, 0.94);
      sack(0.02, 0.22, -0.32, 1.38, 0.22, 0.0, 0.88);
      return g.build();
    },

    // D2R grazing brown cow (ground y = 0, facing +Z, lowered grazing head, Screenshot 2)
    grazing_cow() {
      const g = new GeomBuilder();
      // Deep barrel torso with subtle withers & rump along Z
      const body = g.vertCount();
      g.addLoft([
        { y: -0.92, rx: 0.30, rz: 0.26, ox: 0, oz: 0.06 },
        { y: -0.58, rx: 0.39, rz: 0.37, ox: 0, oz: 0.04 },
        { y: -0.10, rx: 0.42, rz: 0.40, ox: 0, oz: -0.02 },
        { y: 0.42,  rx: 0.38, rz: 0.38, ox: 0, oz: 0.02 },
        { y: 0.82,  rx: 0.30, rz: 0.30, ox: 0, oz: 0.04 }
      ], 14, 1.0, { capBot: true, capTop: true });
      g.transformSince(body, 0, 1.08, 0.02, Math.PI * 0.5, 0, 0, 0.95, 1.0, 1.06);

      // Udder under hind belly
      g.addSphere(0, 0.72, -0.44, 0.15, 0.11, 0.17, 8, 6);

      // Lowered grazing neck & broad bovine head dipping gently toward grass (+Z)
      g.addTube([
        [0, 1.12, 0.74, 0.24],
        [0, 0.88, 1.04, 0.18],
        [0, 0.62, 1.28, 0.145]
      ], 10, true, true);
      const hd = g.vertCount();
      g.addLoft([
        { y: -0.24, rx: 0.11, rz: 0.095 },
        { y: -0.06, rx: 0.15, rz: 0.14 },
        { y: 0.14,  rx: 0.17, rz: 0.145 },
        { y: 0.24,  rx: 0.12, rz: 0.10 }
      ], 10, 1, { capBot: true, capTop: true });
      g.transformSince(hd, 0, 0.50, 1.38, 2.28, 0, 0, 1, 1, 1);
      // Small outward-swept cow horns & drooping ears
      for (const s of [-1, 1]) {
        g.addTube([[s * 0.12, 0.68, 1.28, 0.032], [s * 0.24, 0.74, 1.30, 0.022], [s * 0.28, 0.82, 1.34, 0.008]], 6, true, true);
        g.addRotBox(s * 0.20, 0.62, 1.26, 0.14, 0.04, 0.08, 0.2, 0, -s * 0.45, 1);
      }

      // 4 anatomically jointed slender legs with dark hooves firmly grounded at y = 0
      const legCoords = [[-0.24, 0.58], [0.24, 0.58], [-0.23, -0.62], [0.23, -0.62]];
      for (const [lx, lz] of legCoords) {
        const isRear = lz < 0;
        g.addTube([
          [lx, 0.94, lz, isRear ? 0.125 : 0.105],
          [lx, 0.52, lz + (isRear ? -0.05 : 0.02), 0.065],
          [lx, 0.12, lz + (isRear ? 0.02 : 0.02), 0.048],
          [lx, 0.00, lz + (isRear ? 0.03 : 0.03), 0.056]
        ], 7, true, true);
      }
      // Curved tail with tuft
      g.addTube([
        [0, 1.18, -0.84, 0.036],
        [0.02, 0.90, -0.98, 0.026],
        [0.04, 0.54, -0.98, 0.020],
        [0.04, 0.42, -0.96, 0.044],
        [0.04, 0.34, -0.95, 0.015]
      ], 6, true, true);
      return g.build();
    },

    // ========================================================================
    // REALISTIC 1:7.5 ANATOMICAL ARTICULATED HERO & CHARACTER MESHES
    // Total standing height ~1.92 units (head ~0.24, shoulders ~0.48)
    // ========================================================================

    // Pivot at base of neck y=0; skull center ~y=0.145, crown ~y=0.268, r~0.11
    head_human() {
      const g = new GeomBuilder();
      // Sleek neck cylinder seated slightly below y=0 so tilting never creates gaps
      g.addLoft([
        { y: -0.028, rx: 0.060, rz: 0.062, oz: 0.000 },
        { y: 0.022,  rx: 0.051, rz: 0.054, oz: 0.006 },
        { y: 0.072,  rx: 0.052, rz: 0.055, oz: 0.012 }
      ], 14, 1, { capBot: true });

      // Sculpted human head: tapered chin -> jawline -> cheekbones -> brow -> cranium (+Z face!)
      g.addLoft([
        { y: 0.048, rx: 0.028, rz: 0.032, oz: 0.058 }, // chin tip
        { y: 0.070, rx: 0.060, rz: 0.070, oz: 0.036, mod: (a) => 1.0 + Math.max(0, Math.sin(a)) * 0.10 }, // mandible jaw
        { y: 0.104, rx: 0.078, rz: 0.094, oz: 0.020, mod: (a) => 1.0 + Math.max(0, Math.sin(a)) * 0.05 }, // cheeks/lips
        { y: 0.138, rx: 0.090, rz: 0.108, oz: 0.008, mod: (a) => 1.0 + Math.abs(Math.cos(a)) * 0.04 - Math.pow(Math.max(0, Math.sin(a)), 6) * 0.04 }, // cheekbones/eye recess
        { y: 0.172, rx: 0.091, rz: 0.111, oz: 0.004, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 4) * 0.06 }, // brow ridge
        { y: 0.214, rx: 0.086, rz: 0.106, oz: -0.004 }, // forehead
        { y: 0.248, rx: 0.066, rz: 0.082, oz: -0.008 }, // upper cranium
        { y: 0.268, rx: 0.028, rz: 0.036, oz: -0.008 }  // crown
      ], 20, 1, { capBot: true, capTop: true });

      // Subtle sculpted nose bridge & brow ridge facing +Z
      g.addTube([
        [0, 0.162, 0.104, 0.012],
        [0, 0.132, 0.118, 0.013],
        [0, 0.118, 0.114, 0.011]
      ], 6, true, true);
      // Subtle ears
      for (const s of [-1, 1]) {
        g.addSphere(s * 0.091, 0.136, -0.006, 0.014, 0.026, 0.020, 6, 5);
      }
      return g.build();
    },

    // Flowing long Sorceress dark hair draping past shoulders + center part + brow circlet band (Screenshot 1)
    hair_sorceress() {
      const g = new GeomBuilder();
      // Fitted crown cap with subtle center part valley along x=0 at brow
      g.addLoft([
        { y: 0.140, rx: 0.102, rz: 0.118, oz: -0.018, mod: (a) => Math.sin(a) > 0.68 ? 0.80 : 1.0 },
        { y: 0.188, rx: 0.102, rz: 0.120, oz: -0.010, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 6, 2)) * (Math.sin(a) > 0 ? 0.09 : 0.0) },
        { y: 0.236, rx: 0.088, rz: 0.106, oz: -0.010, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 7, 2)) * 0.06 },
        { y: 0.278, rx: 0.044, rz: 0.056, oz: -0.012 }
      ], 20, 1, { capTop: true });
      // Side temple framing locks curving past cheeks to collarbone
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.042, 0.242, 0.084, 0.026],
          [s * 0.098, 0.180, 0.058, 0.028],
          [s * 0.112, 0.096, 0.022, 0.028],
          [s * 0.116, -0.012, -0.018, 0.022],
          [s * 0.128, -0.105, -0.052, 0.012]
        ], 6, true, true);
      }
      // Flowing sculpted long dark mane draping past shoulders down upper back
      g.addCurvedShell(10, 12, (u, v) => {
        const s = (u - 0.5) * 2.0; // -1..1
        const w = 0.112 + v * 0.072;
        const x = s * w;
        const y = 0.205 - v * 0.48;
        const z = -0.095 - Math.cos(s * 1.45) * (0.028 + v * 0.025) - v * 0.062 + Math.sin(u * Math.PI * 5) * 0.012 * v;
        return [x, y, z];
      }, 0.028, 1.0);
      // Slim brow band accent flush against forehead (layers seamlessly under helm_circlet)
      const band = g.vertCount();
      g.addTube([
        [-0.096, 0.188, 0.028, 0.008],
        [-0.062, 0.196, 0.092, 0.008],
        [0.0,    0.178, 0.114, 0.010],
        [0.062,  0.196, 0.092, 0.008],
        [0.096,  0.188, 0.028, 0.008]
      ], 5, true, true);
      g.transformSince(band, 0, 0, 0, 0, 0, 0, 1, 1, 1);
      return g.build();
    },

    // Sculpted short dark hair & rugged jaw beard silhouette for Warrior/Paladin
    hair_warrior() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.148, rx: 0.098, rz: 0.116, oz: -0.012, mod: (a) => Math.sin(a) > 0.55 ? 0.84 : 1.0 },
        { y: 0.196, rx: 0.098, rz: 0.116, oz: -0.008 },
        { y: 0.244, rx: 0.082, rz: 0.098, oz: -0.010 },
        { y: 0.278, rx: 0.036, rz: 0.044, oz: -0.012 }
      ], 18, 1, { capTop: true });
      // Short rugged cropped beard & mustache wrapping jawline cleanly
      g.addLoft([
        { y: 0.032, rx: 0.038, rz: 0.042, oz: 0.056 },
        { y: 0.058, rx: 0.068, rz: 0.066, oz: 0.042, mod: (a) => Math.sin(a) < -0.2 ? 0.72 : 1.0 },
        { y: 0.096, rx: 0.086, rz: 0.080, oz: 0.026, mod: (a) => Math.sin(a) < -0.15 ? 0.65 : 1.0 }
      ], 14, 1, { capBot: true });
      return g.build();
    },

    // Windswept mid-length Ranger/Druid hair & neck collar (Screenshot 1 right)
    hair_ranger() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.140, rx: 0.102, rz: 0.120, oz: -0.018, mod: (a) => Math.sin(a) > 0.62 ? 0.80 : 1.0 },
        { y: 0.194, rx: 0.104, rz: 0.124, oz: -0.012 },
        { y: 0.242, rx: 0.088, rz: 0.108, oz: -0.016 },
        { y: 0.282, rx: 0.044, rz: 0.056, oz: -0.018 }
      ], 18, 1, { capTop: true });
      // Swept-back side locks framing face
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.068, 0.232, 0.068, 0.025],
          [s * 0.106, 0.172, 0.018, 0.026],
          [s * 0.112, 0.072, -0.048, 0.024],
          [s * 0.092, -0.032, -0.096, 0.014]
        ], 6, true, true);
      }
      // Mid-length swept back hair tail
      g.addCurvedShell(6, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.095 + v * 0.042), 0.19 - v * 0.29, -0.10 - Math.cos(s * 1.4) * 0.022 - v * 0.048 + Math.sin(u * 12) * 0.01 * v];
      }, 0.024, 1);
      // Rugged low hood/fur collar wrap at neck base
      g.addLoft([
        { y: -0.018, rx: 0.096, rz: 0.094, oz: -0.004, mod: (a) => 1 + Math.sin(a * 9) * 0.06 },
        { y: 0.038,  rx: 0.082, rz: 0.082, oz: -0.008 }
      ], 14, 1, { capBot: true });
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

    // Sculpted Gothic steel cuirass (pivot at waist/pelvis y=0, height ~0.58, Screenshot 1 Paladin!)
    torso_armored() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.04, rx: 0.156, rz: 0.114 },
        { y: 0.04,  rx: 0.146, rz: 0.106 }, // cinched athletic waist
        { y: 0.17,  rx: 0.176, rz: 0.128 },
        { y: 0.31,  rx: 0.218, rz: 0.148, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.075 }, // heroic V-taper chest
        { y: 0.44,  rx: 0.204, rz: 0.124 }, // clavicles/traps
        { y: 0.52,  rx: 0.106, rz: 0.094 }  // neck base
      ], 24, 1, { capBot: true, capTop: true });

      // Crisp gothic sternum ridge & pectoral cross trim facing +Z
      g.addRotBoxBevel(0, 0.28, 0.148, 0.056, 0.34, 0.048, 0.012, -0.10, 0, 0, 1);
      g.addRotBoxBevel(0, 0.35, 0.154, 0.24, 0.036, 0.028, 0.008, -0.06, 0, 0, 1);
      // Twin Paladin pectoral sun medallions (Screenshot 1)
      for (const s of [-1, 1]) {
        const m = g.vertCount();
        g.addCylinder(0, 0, 0, 0.044, 0.040, 0.022, 10, true);
        g.transformSince(m, s * 0.145, 0.38, 0.122, Math.PI * 0.5 - 0.18, s * 0.45, 0, 1, 1, 1);
      }

      // Upturned flared gothic steel gorget collar (y=0.47..0.58)
      g.addLoft([
        { y: 0.46, rx: 0.185, rz: 0.132 },
        { y: 0.52, rx: 0.128, rz: 0.108 },
        { y: 0.58, rx: 0.102, rz: 0.096, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.08 }
      ], 18, 1);

      // Ornate waist belt + front buckle + 3 curved laminated fauld hoops
      g.addCylinder(0, 0.00, 0, 0.162, 0.158, 0.056, 18, false);
      g.addBoxBevel(0, 0.00, 0.122, 0.082, 0.068, 0.030, 0.008, 1);
      for (let i = 0; i < 3; i++) {
        g.addCylinder(0, -0.06 - i * 0.048, 0, 0.168 + i * 0.012, 0.158 + i * 0.010, 0.048, 18, false);
      }
      // Sculpted layered hip tassets flanking thighs + tapered front fauld tabard
      g.addCurvedShell(4, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.092 - v * 0.028), -0.03 - v * 0.20, 0.125 + Math.cos(s * 1.2) * 0.022 + v * 0.024];
      }, 0.016, 1);
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.165, -0.14, 0.015, 0.135, 0.20, 0.175, 0.016, 0, 0, s * 0.22, 1);
      }
      return g.build();
    },

    // Fitted dark-fantasy Ranger/Druid leather tunic + fur mantle + cross-chest bandolier (Screenshot 1 right)
    torso_archer() {
      const g = new GeomBuilder();
      // Contoured athletic leather jerkin (y=-0.02..0.52)
      g.addLoft([
        { y: -0.02, rx: 0.148, rz: 0.110 },
        { y: 0.06,  rx: 0.138, rz: 0.102 },
        { y: 0.19,  rx: 0.168, rz: 0.122 },
        { y: 0.33,  rx: 0.198, rz: 0.136, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.05 },
        { y: 0.46,  rx: 0.184, rz: 0.114 },
        { y: 0.54,  rx: 0.095, rz: 0.084 }
      ], 22, 1, { capBot: true, capTop: true });

      // Rugged fur-trimmed asymmetrical shoulder mantle (y=0.35..0.55)
      g.addLoft([
        { y: 0.36, rx: 0.232, rz: 0.156, mod: (a) => 1.0 + Math.sin(a * 11) * 0.065 + (Math.sin(a) > 0.5 ? -0.18 : 0.02) },
        { y: 0.46, rx: 0.212, rz: 0.138, mod: (a) => 1.0 + Math.cos(a * 9) * 0.05 },
        { y: 0.55, rx: 0.118, rz: 0.100 }
      ], 20, 1);

      // Diagonal cross-chest leather bandolier strap with iron rings
      g.addTube([
        [-0.145, 0.49, 0.096, 0.020],
        [-0.072, 0.37, 0.142, 0.020],
        [0.015,  0.22, 0.144, 0.020],
        [0.095,  0.08, 0.124, 0.020],
        [0.142,  0.00, 0.088, 0.018]
      ], 6, true, true);
      // Chest buckle ring
      g.addTorus(-0.085, 0.40, 0.148, 0.028, 0.007, 10, 5);

      // Thick utility belt + ornate round medallion buckle + side pouches
      g.addCylinder(0, 0.00, 0, 0.156, 0.152, 0.068, 18, false);
      const bk = g.vertCount();
      g.addCylinder(0, 0, 0, 0.048, 0.046, 0.026, 12, true);
      g.transformSince(bk, 0, 0.00, 0.118, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (const s of [-1, 1]) g.addBoxBevel(s * 0.162, -0.02, 0.04, 0.065, 0.095, 0.085, 0.01, 1);

      // Split V-cut leather tunic tails draping cleanly over hips & upper thighs (y=-0.28..0.00)
      for (const s of [-1, 1]) {
        g.addCurvedShell(5, 6, (u, v) => {
          const x = s * (0.028 + u * 0.148);
          const z = 0.118 * Math.cos(u * 1.18) + v * 0.032;
          const y = -0.01 - v * (0.24 + (1 - Math.abs(u - 0.5) * 2) * 0.05);
          return [x, y, z];
        }, 0.016, 1);
      }
      g.addCurvedShell(5, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.145 + v * 0.038), -0.01 - v * 0.27, -0.108 - v * 0.048 - Math.cos(s * 1.3) * 0.022];
      }, 0.015, 1);
      return g.build();
    },

    // Iconic D2R Sorceress silhouette: hourglass bodice + flared pectoral collar + front/back tabard sash (Screenshot 1 center!)
    torso_mage() {
      const g = new GeomBuilder();
      // Slender hourglass bodice & contoured waist/hips
      g.addLoft([
        { y: -0.05, rx: 0.156, rz: 0.112 }, // hips
        { y: 0.05,  rx: 0.118, rz: 0.088 }, // narrow sculpted midriff waist
        { y: 0.15,  rx: 0.132, rz: 0.098 }, // lower ribcage
        { y: 0.27,  rx: 0.166, rz: 0.128, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.14 - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.04 }, // sculpted bodice/bust
        { y: 0.38,  rx: 0.180, rz: 0.102 }, // sleek shoulders/collarbone
        { y: 0.47,  rx: 0.070, rz: 0.066 }  // slender neck base
      ], 24, 1, { capBot: true, capTop: true });

      // Crisscross bodice wrap trim bands framing chest
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.015, 0.20, 0.134, 0.013],
          [s * 0.092, 0.26, 0.128, 0.013],
          [s * 0.145, 0.34, 0.088, 0.012]
        ], 5, true, true);
      }

      // Iconic wide ornate flared golden pectoral collar sweeping over shoulders (Screenshot 1!)
      g.addLoft([
        { y: 0.38, rx: 0.242, rz: 0.145, mod: (a) => 1.0 + Math.abs(Math.cos(a)) * 0.14 + Math.cos(a * 16) * 0.018 },
        { y: 0.43, rx: 0.182, rz: 0.122, mod: (a) => 1.0 + Math.cos(a * 16) * 0.018 },
        { y: 0.48, rx: 0.098, rz: 0.086, mod: (a) => 1.0 + Math.cos(a * 16) * 0.014 },
        { y: 0.56, rx: 0.076, rz: 0.072 }
      ], 24, 1);

      // Ornate wide waist/hip belt & gemmed central round medallion
      g.addCylinder(0, 0.00, 0, 0.160, 0.140, 0.068, 20, false);
      const med = g.vertCount();
      g.addCylinder(0, 0, 0, 0.044, 0.040, 0.028, 12, true);
      g.transformSince(med, 0, 0.00, 0.114, Math.PI * 0.5, 0, 0, 1, 1, 1);

      // Long draped front & back emerald/gold cloth tabard sash hanging to knees (y = -0.44..0.00!)
      g.addCurvedShell(9, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.082 + v * 0.016;
        return [s * w, -0.02 - v * 0.42, 0.118 + Math.cos(s * 1.4) * 0.014 + v * 0.036 + Math.sin(u * Math.PI * 3) * 0.008 * v];
      }, 0.014, 1);
      g.addCurvedShell(9, 8, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.092 + v * 0.024;
        return [s * w, -0.02 - v * 0.42, -0.106 - Math.cos(s * 1.3) * 0.016 - v * 0.044 + Math.sin(u * Math.PI * 3) * 0.008 * v];
      }, 0.014, 1);
      // Decorative tiny hem tassels along bottom edge of front tabard
      for (let i = -2; i <= 2; i++) {
        g.addCylinder(i * 0.036, -0.46, 0.156, 0.008, 0.011, 0.042, 5, true);
      }
      // Sculpted flared side hip sash panels framing upper thighs cleanly
      for (const s of [-1, 1]) {
        g.addCurvedShell(6, 5, (u, v) => {
          const z = (u - 0.5) * 0.18;
          return [s * (0.156 + v * 0.056), -0.02 - v * 0.25, z];
        }, 0.012, 1);
      }
      return g.build();
    },

    // Upgraded realistic draped dark-fantasy NPC/cultist robe (no traffic cone!)
    torso_robe() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.88, rx: 0.34, rz: 0.31, mod: (a) => 1.0 + Math.sin(a * 9 + 0.4) * 0.068 },
        { y: -0.52, rx: 0.26, rz: 0.23, mod: (a) => 1.0 + Math.sin(a * 9 + 0.2) * 0.055 },
        { y: -0.18, rx: 0.18, rz: 0.15, mod: (a) => 1.0 + Math.sin(a * 7) * 0.038 },
        { y: 0.02,  rx: 0.148, rz: 0.114 }, // cinched waist
        { y: 0.26,  rx: 0.188, rz: 0.128 },
        { y: 0.44,  rx: 0.195, rz: 0.116 }, // natural realistic shoulders
        { y: 0.52,  rx: 0.098, rz: 0.088 }
      ], 22, 1, { capBot: false, capTop: true });
      // Draped pleated shoulder mantle & high folded stand collar
      g.addLoft([
        { y: 0.32, rx: 0.242, rz: 0.168, mod: (a) => 1.0 + Math.sin(a * 8) * 0.035 },
        { y: 0.46, rx: 0.196, rz: 0.132 },
        { y: 0.58, rx: 0.118, rz: 0.104, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.12 }
      ], 20, 1);
      // Cinched sash belt + long hanging front stole
      g.addCylinder(0, 0.02, 0, 0.160, 0.156, 0.068, 18, false);
      g.addCurvedShell(8, 4, (u, v) => {
        return [(u - 0.5) * 0.095, 0.00 - v * 0.78, 0.122 + v * 0.18];
      }, 0.012, 1);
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

    // Clean realistic fallback single-segment limb (y=0..-1.0) for enemies/NPCs
    limb() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -1.00, rx: 0.060, rz: 0.074 },
        { y: -0.84, rx: 0.054, rz: 0.058 },
        { y: -0.60, rx: 0.062, rz: 0.070, oz: -0.008 },
        { y: -0.45, rx: 0.066, rz: 0.068 },
        { y: -0.22, rx: 0.082, rz: 0.086 },
        { y: 0.00,  rx: 0.086, rz: 0.088 },
        { y: 0.045, rx: 0.046, rz: 0.048 }
      ], 14, 1, { capBot: true, capTop: true });
      g.addBoxBevel(0, -0.45, 0.056, 0.088, 0.098, 0.052, 0.012, 1);
      g.addBoxBevel(0, -0.96, 0.054, 0.092, 0.080, 0.185, 0.014, 1);
      return g.build();
    },

    // Sleek layered curved gothic steel shoulder plates (NOT giant cartoon spheres! ~0.15 radius)
    pauldron() {
      const g = new GeomBuilder();
      // Upper swept curved plate dome
      g.addCurvedShell(6, 10, (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.15;
        const r = 0.095 + v * 0.058;
        const x = Math.sin(a) * r * 0.92;
        const y = 0.068 - v * 0.112 + (1 - v) * 0.022;
        const z = Math.cos(a) * r * 1.05 - 0.015;
        return [x, y, z];
      }, 0.015, 1);
      // 2 overlapping descending curved steel lames
      for (let k = 0; k < 2; k++) {
        const yOff = -0.052 - k * 0.046;
        const rad = 0.145 + k * 0.010;
        g.addCurvedShell(3, 8, (u, v) => {
          const a = (u - 0.5) * Math.PI * 1.02;
          return [Math.sin(a) * (rad + v * 0.012) * 0.92, yOff - v * 0.048, Math.cos(a) * (rad + v * 0.012) * 1.02 - 0.015];
        }, 0.012, 1);
      }
      // Subtle raised gothic flange rim along inner neck edge
      g.addRotBoxBevel(0, 0.072, 0.00, 0.032, 0.058, 0.215, 0.008, 0, 0, 0.08, 1);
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

    // Delicate ornate jeweled Sorceress diadem/circlet resting cleanly on brow (Screenshot 1)
    helm_circlet() {
      const g = new GeomBuilder();
      // Curved gold brow band wrapping head cleanly slightly outside skull
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const peak = Math.pow(Math.max(0, Math.sin(a)), 6);
        pts.push([
          Math.cos(a) * 0.098,
          0.194 - peak * 0.018,
          Math.sin(a) * 0.118 + 0.004,
          0.0075 + peak * 0.003
        ]);
      }
      g.addTube(pts, 6, false, false);
      // Central peaked diadem crest & bezel teardrop gem facing +Z
      g.addRotBoxBevel(0, 0.205, 0.118, 0.034, 0.044, 0.016, 0.005, -0.18, 0, 0, 1);
      g.addSphere(0, 0.198, 0.128, 0.011, 0.016, 0.009, 6, 5);
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.038, 0.204, 0.106, 0.042, 0.014, 0.010, 0.003, 0, -s * 0.35, -s * 0.25, 1);
      }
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

    // Menacing realistic dark-fantasy warhelm with proportional swept-back curved horns
    helm_horned() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.055, rx: 0.098, rz: 0.118, oz: 0.004 },
        { y: 0.140, rx: 0.108, rz: 0.126, oz: 0.000 },
        { y: 0.220, rx: 0.102, rz: 0.120, oz: -0.006 },
        { y: 0.285, rx: 0.034, rz: 0.040, oz: -0.010 }
      ], 18, 1, { capTop: true });
      // Nasal guard bar & brow band
      g.addBoxBevel(0, 0.158, 0.118, 0.168, 0.026, 0.034, 0.006, 1);
      g.addBoxBevel(0, 0.116, 0.128, 0.022, 0.088, 0.022, 0.005, 1);
      // Sleek proportional swept-back curved war horns (NOT giant goofy handlebars!)
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.096, 0.195, 0.018, 0.032],
          [s * 0.156, 0.232, -0.008, 0.024],
          [s * 0.194, 0.296, -0.038, 0.016],
          [s * 0.172, 0.362, -0.054, 0.007]
        ], 9, true, true);
      }
      return g.build();
    },

    // Sculpted draped dark ranger cowl with pointed back fold & shadowed brow overhang
    helm_hood() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: 0.025, rx: 0.114, rz: 0.132, oz: -0.006 },
        { y: 0.145, rx: 0.124, rz: 0.146, oz: -0.004 },
        { y: 0.252, rx: 0.104, rz: 0.136, oz: -0.032 },
        { y: 0.295, rx: 0.038, rz: 0.068, oz: -0.105 }
      ], 18, 1, { capTop: true });
      g.addRotBoxBevel(0, 0.235, 0.114, 0.165, 0.038, 0.095, 0.01, 0.32, 0, 0, 1);
      return g.build();
    },

    helm_crown() {
      const g = new GeomBuilder();
      g.addCylinder(0, 0.215, 0, 0.100, 0.114, 0.062, 18, false);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const h = i % 2 === 0 ? 0.105 : 0.062;
        g.addCylinder(Math.cos(a) * 0.106, 0.242 + h * 0.5, Math.sin(a) * 0.106, 0.022, 0.004, h, 4, true);
      }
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

    // --- Enemy Anatomy (upgraded menacing dark-fantasy silhouettes) ---
    skull() {
      const g = new GeomBuilder();
      // Anatomically sculpted cranium + cheekbones + sunken brow + maxilla jaw
      g.addLoft([
        { y: -0.14, rx: 0.058, rz: 0.068, oz: 0.055 }, // jaw chin
        { y: -0.08, rx: 0.088, rz: 0.098, oz: 0.042 }, // teeth ridge
        { y: -0.01, rx: 0.118, rz: 0.125, oz: 0.016, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.08 - Math.pow(Math.max(0, Math.sin(a)), 6) * 0.14 }, // cheekbones & sunken nose/eyes
        { y: 0.06,  rx: 0.128, rz: 0.138, oz: -0.004, mod: (a) => 1 + Math.pow(Math.max(0, Math.sin(a)), 4) * 0.08 }, // heavy brow
        { y: 0.14,  rx: 0.122, rz: 0.135, oz: -0.012 },
        { y: 0.20,  rx: 0.068, rz: 0.080, oz: -0.014 }
      ], 16, 1, { capBot: true, capTop: true });
      return g.build();
    },

    demon_body() {
      const g = new GeomBuilder();
      // Leaner, sharper, towering muscular V-taper demonic anatomy
      g.addLoft([
        { y: -0.44, rx: 0.36, rz: 0.25 },
        { y: -0.22, rx: 0.31, rz: 0.22 }, // lean sculpted waist
        { y: 0.04,  rx: 0.44, rz: 0.29, mod: (a) => 1.0 + Math.sin(a * 4) * 0.05 },
        { y: 0.32,  rx: 0.64, rz: 0.36, mod: (a) => 1.0 + Math.pow(Math.abs(Math.sin(a)), 2) * 0.10 },
        { y: 0.54,  rx: 0.66, rz: 0.32 },
        { y: 0.70,  rx: 0.30, rz: 0.22 }
      ], 22, 0.8, { capBot: true, capTop: true });
      // Curved protruding obsidian bone ribs
      for (const s of [-1, 1]) {
        for (let r = 0; r < 6; r++) {
          const ry = -0.06 + r * 0.095;
          const rw = 0.42 + Math.sin((r / 5) * Math.PI) * 0.18;
          g.addTube([
            [s * 0.14, ry, 0.28, 0.030],
            [s * rw * 0.84, ry + 0.02, 0.25, 0.026],
            [s * rw * 1.04, ry + 0.05, 0.00, 0.024],
            [s * rw * 0.58, ry + 0.06, -0.25, 0.022]
          ], 5, true, true);
        }
        // Sharp swept bone shoulder crests
        g.addTube([
          [s * 0.54, 0.54, 0.02, 0.125],
          [s * 0.86, 0.84, -0.04, 0.080],
          [s * 1.08, 1.18, -0.10, 0.022]
        ], 8, true, true);
      }
      // Jagged dorsal spine spikes
      for (let i = 0; i < 6; i++) {
        g.addRotBox(0, 0.62 - i * 0.18, -0.32, 0.065, 0.16, 0.28, -0.60, 0, 0, 1, 0.28, 0.28);
      }
      g.addCylinder(0, -0.36, 0, 0.39, 0.37, 0.12, 16, false);
      g.addCurvedShell(6, 6, (u, v) => {
        const s = (u - 0.5) * 2;
        return [s * (0.16 - v * 0.04), -0.38 - v * 0.46, 0.24 + v * 0.08 + Math.sin(u * 9) * 0.02];
      }, 0.018, 1);
      return g.build();
    },

    demon_wings() {
      const g = new GeomBuilder();
      for (const s of [-1, 1]) {
        const root = [s * 0.34, 0.48, -0.24];
        const elbow = [s * 1.08, 1.24, -0.46];
        const tip = [s * 2.18, 1.64, -0.78];
        const f1 = [s * 1.98, 0.72, -0.70];
        const f2 = [s * 1.50, 0.18, -0.58];
        const f3 = [s * 0.96, -0.16, -0.46];
        const f4 = [s * 0.54, -0.26, -0.38];
        g.addTube([root, elbow, tip].map((p, i) => [p[0], p[1], p[2], [0.085, 0.072, 0.024][i]]), 6, true, true);
        // Clawed thumb-spur jutting up from wing-wrist
        g.addTube([elbow, [elbow[0] + s * 0.12, elbow[1] + 0.26, elbow[2] + 0.10, 0.014]].map((p, i) => i === 0 ? [p[0], p[1], p[2], 0.042] : p), 5, true, true);
        g.addTube([[...elbow, 0.044], [...f1, 0.016]], 5, true, true);
        g.addTube([[...elbow, 0.040], [...f2, 0.016]], 5, true, true);
        g.addTube([[...elbow, 0.038], [...f3, 0.016]], 5, true, true);
        g.addTube([[...root, 0.044], [...f4, 0.016]], 5, true, true);
        const sc1 = [(tip[0] + f1[0]) * 0.5 - s * 0.18, (tip[1] + f1[1]) * 0.5 + 0.12, (tip[2] + f1[2]) * 0.5];
        const sc2 = [(f1[0] + f2[0]) * 0.5 - s * 0.14, (f1[1] + f2[1]) * 0.5 + 0.14, (f1[2] + f2[2]) * 0.5];
        const sc3 = [(f2[0] + f3[0]) * 0.5 - s * 0.10, (f2[1] + f3[1]) * 0.5 + 0.12, (f2[2] + f3[2]) * 0.5];
        g.addDoubleTriFace(elbow, tip, sc1, 0, 0, 1, 0, 0.5, 1);
        g.addDoubleTriFace(elbow, sc1, f1, 0, 0, 0.5, 1, 1, 0);
        g.addDoubleTriFace(elbow, f1, sc2, 0, 0, 1, 0, 0.5, 1);
        g.addDoubleTriFace(elbow, sc2, f2, 0, 0, 0.5, 1, 1, 0);
        g.addDoubleTriFace(elbow, f2, sc3, 0, 0, 1, 0, 0.5, 1);
        g.addDoubleTriFace(elbow, sc3, f3, 0, 0, 0.5, 1, 1, 0);
        g.addDoubleTriFace(root, elbow, f3, 0, 0, 1, 0, 0.5, 1);
        g.addDoubleTriFace(root, f3, f4, 0, 0, 1, 0, 0.5, 1);
      }
      return g.build();
    },

    demon_head() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.22, rx: 0.11, rz: 0.14, oz: 0.14 },
        { y: -0.06, rx: 0.19, rz: 0.22, oz: 0.08, mod: (a) => 1 + Math.abs(Math.cos(a)) * 0.12 },
        { y: 0.10,  rx: 0.23, rz: 0.26, oz: 0.00 },
        { y: 0.26,  rx: 0.18, rz: 0.22, oz: -0.04 }
      ], 16, 1, { capBot: true, capTop: true });
      for (const s of [-1, 1]) {
        g.addRotBoxBevel(s * 0.12, 0.16, 0.21, 0.19, 0.07, 0.12, 0.015, 0.16, 0, s * 0.28, 1);
        // Outer sweeping ram horns
        g.addTube([
          [s * 0.17, 0.14, -0.02, 0.092],
          [s * 0.44, 0.24, -0.08, 0.068],
          [s * 0.64, 0.54, 0.02, 0.046],
          [s * 0.54, 0.86, 0.16, 0.024],
          [s * 0.34, 1.04, 0.26, 0.009]
        ], 9, true, true);
        // Inner vertical spire horns
        g.addTube([
          [s * 0.09, 0.24, 0.04, 0.060],
          [s * 0.20, 0.58, 0.06, 0.040],
          [s * 0.25, 0.90, 0.04, 0.022],
          [s * 0.19, 1.12, 0.02, 0.007]
        ], 7, true, true);
      }
      return g.build();
    },

    spider_body() {
      const g = new GeomBuilder();
      // Segmented cephalothorax + tapered ribbed venomous abdomen
      g.addSphere(0, 0.34, 0.26, 0.28, 0.20, 0.34, 12, 8);
      g.addSphere(0, 0.46, -0.44, 0.44, 0.36, 0.58, 14, 10, (dx, dy, dz) => 1 + (dz < -0.5 ? -0.18 : 0) + Math.sin(dy * 10) * 0.04);
      // Curved venomous fangs / pedipalps at front (+Z)
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.10, 0.30, 0.54, 0.048],
          [s * 0.15, 0.24, 0.72, 0.032],
          [s * 0.06, 0.14, 0.74, 0.012]
        ], 5, true, true);
      }
      // 8 slender double-jointed angular spider legs reaching y=0
      const zOffsets = [0.34, 0.16, -0.04, -0.24];
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = zOffsets[i];
          const spread = 0.26 + (i === 1 || i === 2 ? 0.16 : 0.05);
          const dirZ = (1.5 - i) * 0.22;
          g.addTube([
            [s * 0.20, 0.36, z, 0.055],
            [s * (0.58 + spread * 0.35), 0.78, z + dirZ * 0.65, 0.042],
            [s * (0.94 + spread * 0.45), 0.46, z + dirZ * 1.15, 0.030],
            [s * (1.16 + spread * 0.52), 0.00, z + dirZ * 1.55, 0.014]
          ], 5, true, true);
        }
      }
      return g.build();
    },

    hound_body() {
      const g = new GeomBuilder();
      // Gaunt predator anatomy: deep chest tapering to tucked muscular waist (NO box!)
      const torso = g.vertCount();
      g.addLoft([
        { y: -0.52, rx: 0.16, rz: 0.16, oz: -0.02 }, // rump
        { y: -0.18, rx: 0.15, rz: 0.14, oz: 0.03 },  // tucked lean waist
        { y: 0.16,  rx: 0.21, rz: 0.23, oz: -0.02 }, // deep ribcage
        { y: 0.46,  rx: 0.18, rz: 0.19, oz: -0.01 }  // muscular shoulders
      ], 12, 1, { capBot: true, capTop: true });
      g.transformSince(torso, 0, 0.56, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      // Angular wolf skull, snarling snout & swept ears
      g.addTube([[0, 0.62, 0.40, 0.15], [0, 0.72, 0.66, 0.135]], 8, true, true);
      g.addBoxBevel(0, 0.69, 0.86, 0.14, 0.11, 0.28, 0.018, 1);
      g.addRotBox(0, 0.60, 0.84, 0.11, 0.05, 0.22, 0.26, 0, 0, 1);
      for (const s of [-1, 1]) {
        g.addCylinder(s * 0.10, 0.89, 0.58, 0.045, 0.008, 0.19, 4, true);
      }
      // 4 digitigrade legs firmly planted at y = 0
      for (const sx of [-0.15, 0.15]) {
        g.addTube([[sx, 0.52, 0.34, 0.068], [sx, 0.26, 0.32, 0.046], [sx, 0.00, 0.38, 0.038]], 6, true, true);
        g.addTube([[sx, 0.54, -0.38, 0.088], [sx, 0.26, -0.52, 0.050], [sx, 0.00, -0.40, 0.038]], 6, true, true);
      }
      // Arching dorsal spine tufts + whipping tail
      for (let i = 0; i < 4; i++) g.addRotBox(0, 0.76 - i * 0.02, 0.28 - i * 0.18, 0.04, 0.10, 0.12, -0.45, 0, 0, 1, 0.4, 0.4);
      g.addTube([[0, 0.62, -0.48, 0.048], [0, 0.78, -0.78, 0.030], [0, 0.90, -0.98, 0.012]], 5, true, true);
      return g.build();
    },

    golem_body() {
      const g = new GeomBuilder();
      // Towering monolithic fractured stone/obsidian golem
      g.addFacetedRock(0, 0.48, 0, 0.62, 0.46, 0.42, 9, 6, 101);
      g.addFacetedRock(0, -0.18, 0, 0.40, 0.28, 0.30, 8, 5, 113);
      for (const s of [-1, 1]) {
        g.addFacetedRock(s * 0.72, 0.72, 0, 0.30, 0.32, 0.34, 8, 5, 127 + s * 9);
      }
      g.addFacetedRock(0, 0.98, 0.24, 0.24, 0.20, 0.22, 7, 5, 139);
      // Dorsal jagged stone spires
      for (const s of [-1, 0, 1]) {
        g.addRotBox(s * 0.34, 0.96, -0.26, 0.14, 0.42, 0.14, -0.48, 0, s * -0.18, 0.8, 0.2, 0.2);
      }
      return g.build();
    },

    wraith_body() {
      const g = new GeomBuilder();
      // Eerie tattered spectre shroud with sweeping pleated ribbon tails
      g.addLoft([
        { y: -0.82, rx: 0.10, rz: 0.10, oz: -0.14, mod: (a) => 1 + Math.sin(a * 5) * 0.28 },
        { y: -0.48, rx: 0.28, rz: 0.22, oz: -0.08, mod: (a) => 1 + Math.sin(a * 6 + 0.3) * 0.18 },
        { y: -0.06, rx: 0.22, rz: 0.18, oz: -0.02, mod: (a) => 1 + Math.cos(a * 7) * 0.08 },
        { y: 0.36,  rx: 0.30, rz: 0.18, oz: 0.00 },
        { y: 0.54,  rx: 0.16, rz: 0.14, oz: 0.02 }
      ], 16, 1, { capTop: true });
      // Deep overhanging pointed reaper hood hiding shadow void
      g.addLoft([
        { y: 0.48, rx: 0.16, rz: 0.18, oz: 0.02 },
        { y: 0.68, rx: 0.18, rz: 0.22, oz: 0.04 },
        { y: 0.86, rx: 0.09, rz: 0.14, oz: -0.06 },
        { y: 0.94, rx: 0.02, rz: 0.03, oz: -0.18 }
      ], 14, 1, { capTop: true });
      return g.build();
    },

    // --- Visible Equipped Weapons (origin at hand grip y = 0) ---

    // Faceted glowing arcane crystal sphere (r=0.095) drawn separately inside staff cradle!
    orb_crystal() {
      const g = new GeomBuilder();
      g.addSphere(0, 0, 0, 0.095, 0.095, 0.095, 10, 6);
      g.flattenSince(0, 0.72);
      return g.build();
    },

    weapon_sword() {
      const g = new GeomBuilder();
      g.addSphere(0, -0.18, 0, 0.046, 0.048, 0.046, 10, 6);
      g.addCylinder(0, -0.02, 0, 0.026, 0.026, 0.28, 10, true);
      g.addBoxBevel(0, 0.135, 0, 0.34, 0.042, 0.064, 0.01, 1);
      g.addBlade(0.155, 0.96, 0.095, 0.062, 0.032, 0.20);
      return g.build();
    },

    weapon_greatsword() {
      const g = new GeomBuilder();
      g.addCylinder(0, -0.25, 0, 0.052, 0.032, 0.10, 8, true);
      g.addCylinder(0, -0.04, 0, 0.030, 0.032, 0.38, 10, true);
      g.addBoxBevel(0, 0.16, 0, 0.52, 0.058, 0.088, 0.012, 1);
      for (const s of [-1, 1]) g.addRotBoxBevel(s * 0.24, 0.21, 0, 0.15, 0.044, 0.058, 0.008, 0, 0, -s * 0.45, 1);
      g.addBlade(0.18, 1.38, 0.145, 0.096, 0.044, 0.28);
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

    weapon_bow() {
      const g = new GeomBuilder();
      g.addTube([
        [0, -0.82, -0.22, 0.018],
        [0, -0.60, 0.05, 0.028],
        [0, -0.26, 0.19, 0.036],
        [0, 0.0, 0.16, 0.040],
        [0, 0.26, 0.19, 0.036],
        [0, 0.60, 0.05, 0.028],
        [0, 0.82, -0.22, 0.018]
      ], 7, true, true);
      g.addTube([[0, -0.80, -0.22, 0.007], [0, 0.80, -0.22, 0.007]], 4);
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

    // Iconic gnarled TWISTED hardwood Sorceress staff (y=-0.85..+1.20) cradling open orb pocket at (0, 1.04, 0)!
    // Screenshot 1 center — renderer draws `orb_crystal` at (0, 1.04, 0) with emissive bloom!
    weapon_staff() {
      const g = new GeomBuilder();
      // Tapered bottom iron ferrule tip at y = -0.85
      g.addCylinder(0, -0.80, 0, 0.016, 0.028, 0.10, 8, true);
      // Twin organically spiraling twisted hardwood tendrils sweeping smoothly from y=-0.78 up to y=+1.20!
      for (const phase of [0, Math.PI]) {
        const pts = [];
        const steps = 22;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const y = -0.78 + t * 1.98; // -0.78 .. +1.20
          let spiralR, ang, rad;
          if (y < 0.72) {
            // Tightly braided gnarled double-helix shaft
            const f = (y + 0.78) / 1.50;
            spiralR = 0.012 + Math.sin(f * Math.PI) * 0.010;
            ang = phase + f * Math.PI * 3.8;
            rad = 0.024 + f * 0.011;
          } else {
            // Twin branches flair gracefully apart to cradle glowing orb pocket at (0, 1.04, 0)!
            const f = (y - 0.72) / 0.48; // 0..1
            spiralR = 0.022 + Math.sin(f * Math.PI * 0.88) * 0.125;
            ang = phase + 3.8 * Math.PI + f * 1.65;
            rad = 0.034 - f * 0.018;
          }
          pts.push([Math.cos(ang) * spiralR, y, Math.sin(ang) * spiralR, rad]);
        }
        g.addTube(pts, 7, true, true);
      }
      // Small secondary gnarled wooden grip knot & collar spur beneath orb socket
      g.addTorus(0, 0.78, 0, 0.038, 0.012, 10, 5);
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

    // Sleek curved gothic heater/kite shield facing +Z with beveled outer rim & boss (Screenshot 1 Paladin!)
    offhand_shield() {
      const g = new GeomBuilder();
      g.addCurvedShell(8, 8, (u, v) => {
        const s = (u - 0.5) * 2; // -1..1
        // Classic tapered heater shield contour: wide top brow -> curved gothic point bottom
        const halfW = v < 0.25 ? 0.255 : Math.max(0.018, 0.255 * Math.pow(1 - (v - 0.25) / 0.75, 0.72));
        const x = s * halfW;
        const y = 0.30 - v * 0.78;
        const z = Math.cos(s * 0.92) * 0.075 - Math.abs(s) * 0.012;
        return [x, y, z];
      }, 0.034, 1);
      // Raised beveled central ridge cross & subtle boss dome
      g.addBoxBevel(0, -0.02, 0.072, 0.046, 0.62, 0.028, 0.008, 1);
      g.addBoxBevel(0, 0.08, 0.070, 0.44, 0.042, 0.028, 0.008, 1);
      g.addSphere(0, 0.08, 0.076, 0.068, 0.068, 0.036, 10, 6);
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

    offhand_focus() {
      const g = new GeomBuilder();
      g.addRotBoxBevel(0, 0, 0, 0.28, 0.36, 0.075, 0.014, 0.25, 0.35, 0, 1);
      g.addSphere(0, 0.29, 0.04, 0.082, 0.11, 0.082, 8, 6);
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
