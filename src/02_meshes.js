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
  // Deeply recessed arched smithy furnace: grounded cobble skirt, clay beehive dome, heavy voussoir arch
  // with carved keystone, recessed hearth bed, wrought-iron fire guard grate, overhanging soot hood and
  // tapering corbelled stone chimney stack. Firebox mouth faces +Z; coals rest at local (0, 0.58, 0.50).
  function buildForgeHearth(tallChimney) {
    const g = new GeomBuilder();

    // ---- 1. Grounded irregular clay & cobble skirt (y = 0..0.56) ----
    g.addLoft([
      { y: 0.00, rx: 1.74, rz: 1.58, oz: -0.12, mod: (a) => 1.0 + Math.sin(a * 9 + 0.5) * 0.035 + Math.cos(a * 17) * 0.015 },
      { y: 0.14, rx: 1.66, rz: 1.52, oz: -0.13, mod: (a) => 1.0 + Math.sin(a * 9 + 0.3) * 0.028 },
      { y: 0.34, rx: 1.56, rz: 1.44, oz: -0.14, mod: (a) => 1.0 + Math.sin(a * 9 + 0.1) * 0.022 },
      { y: 0.56, rx: 1.44, rz: 1.34, oz: -0.15 }
    ], 44, 0.7, { capBot: true });
    // Rough cobblestones embedded around the skirt base (front apron left clear)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.17;
      if (Math.sin(a) > 0.5) continue;
      const rr = 1.60 + Math.sin(i * 3.3) * 0.05;
      addOrganicBoulder(g, Math.cos(a) * rr, 0.06, Math.sin(a) * rr * 0.9 - 0.12, 0.22 + (i % 3) * 0.035, 0.13 + (i % 2) * 0.03, 0.20, 200 + i * 3.7, { segs: 16, rings: 11, strataFreq: 4.0, strataAmp: 0.03, lobeAmp: 0.14 });
    }

    // ---- 2. Hand-packed clay & cobble beehive dome with deep carved arch firebox cavern (+Z) ----
    g.addSphere(0, 0.86, -0.14, 1.50, 1.10, 1.36, 56, 32, (dx, dy, dz) => {
      let carve = 0;
      if (dz > 0.04) {
        const ax = Math.abs(dx) / 0.64;
        const top = 0.43 - ax * ax * 0.52;
        if (ax < 1.03 && dy < top) {
          carve = smooth01((1.03 - ax) / 0.20) * smooth01((top - dy) / 0.18) * smooth01((dz - 0.04) / 0.34);
        }
      }
      const bump = Math.sin(dx * 9.5 + dy * 7.8) * 0.028 + Math.cos(dz * 12.1 - dy * 6.3) * 0.024
                 + Math.sin(dx * 21.0 - dz * 17.0 + dy * 13.0) * 0.010 + Math.cos(dx * 5.1 + dz * 4.3 + 1.7) * 0.018;
      let base = 1.0 + bump;
      if (dy < -0.45) base *= 1 - smooth01((-dy - 0.45) / 0.55) * 0.16;
      base *= 1 - carve * 0.70;
      return Math.max(0.24, base);
    });

    // ---- 3. Recessed hearth bed, foundation block & weathered stone apron ledge (top y = 0.485) ----
    g.addBoxBevel(0, 0.20, 0.98, 2.24, 0.36, 0.86, 0.055, 0.7);
    g.addBoxBevel(0, 0.435, 1.10, 2.34, 0.10, 0.74, 0.030, 0.7);
    // Interior hearth floor slab & soot-dark back wall inside the cavern
    g.addBoxBevel(0, 0.39, 0.56, 1.40, 0.22, 0.98, 0.035, 0.8);
    g.addBox(0, 0.80, 0.15, 1.36, 0.90, 0.14, 1.0);
    // Worn wedge hearthstones flanking the apron
    for (const s of [-1, 1]) {
      g.addRotBoxBevel(s * 1.25, 0.20, 0.84, 0.30, 0.40, 0.66, 0.04, 0, s * -0.36, s * 0.06, 0.7);
    }

    // ---- 4. Heavy voussoir stone arch framing the firebox mouth (+Z) ----
    const archCY = 0.50, archCZ = 0.94, Rmid = 0.80, nV = 13;
    for (let i = 0; i < nV; i++) {
      const a = ((i + 0.5) / nV) * Math.PI;         // 0 (right spring) -> PI (left spring)
      const isKey = i === ((nV - 1) >> 1);
      const wStone = (Math.PI * Rmid / nV) * (isKey ? 1.34 : 1.12);
      const hStone = isKey ? 0.40 : 0.33;
      const dStone = isKey ? 0.50 : 0.42;
      const jx = Math.sin(i * 5.1) * 0.012, jy = Math.cos(i * 3.7) * 0.014, jz = Math.sin(i * 2.3) * 0.028;
      g.addRotBoxBevel(
        Math.cos(a) * (Rmid + 0.02) + jx * Math.cos(a),
        archCY + Math.sin(a) * (Rmid + 0.02) + jy * Math.sin(a),
        archCZ + (isKey ? 0.05 : 0) + jz,
        wStone, hStone, dStone, 0.038, 0, 0, a - Math.PI * 0.5, 0.72
      );
    }
    // Carved keystone rosette
    addRosetteFace(g, 0, archCY + Rmid + 0.02, archCZ + 0.315, 0.085, 0, 8);
    // Stacked quoin jamb stones each side of the opening
    for (const s of [-1, 1]) {
      const jambDefs = [
        [0.13, 0.48, 0.17, 0.52, 0.945],
        [0.29, 0.42, 0.17, 0.48, 0.935],
        [0.435, 0.46, 0.14, 0.50, 0.955]
      ];
      for (let k = 0; k < jambDefs.length; k++) {
        const [yy, ww, hh, dd, zz] = jambDefs[k];
        g.addRotBoxBevel(s * (0.87 + (k === 1 ? 0.025 : 0)), yy, zz, ww, hh, dd, 0.035, 0, s * 0.05 * (k - 1), 0, 0.72);
      }
    }

    // ---- 5. Dark wrought-iron fire grate & bowed fire-guard bars inside the mouth ----
    // Low fire-grate floor rails supporting the coal bed (sit just above the hearth floor lip)
    for (const gz of [0.955, 0.80]) {
      const rail = g.vertCount();
      g.addCylinder(0, 0, 0, 0.030, 0.030, 1.16, 9, true);
      g.transformSince(rail, 0, 0.535, gz, 0, 0, Math.PI * 0.5, 1, 1, 1);
      for (const gx of [-0.45, 0, 0.45]) {
        const lug = g.vertCount();
        g.addCylinder(0, 0, 0, 0.045, 0.045, 0.05, 8, true);
        g.transformSince(lug, gx, 0.535, gz, 0, 0, 0, 1, 1, 1);
      }
    }
    // Tall bowed wrought-iron fire guard bars standing in the arch mouth (in front of the glowing coals)
    for (let k = 0; k < 5; k++) {
      const bx = -0.48 + k * 0.24;
      const bow = 0.055 * (1 - Math.pow(bx / 0.52, 2));
      g.addTube([
        [bx, 0.52, 0.965, 0.024],
        [bx, 0.72, 1.015 + bow, 0.023],
        [bx, 0.94, 1.010 + bow, 0.022],
        [bx, 1.05, 0.940, 0.022],
        [bx, 1.055, 0.870, 0.024]
      ], 8, true, true);
      // Forged leaf finial on each bar
      g.addRotBoxBevel(bx, 1.085, 0.905, 0.036, 0.075, 0.052, 0.010, -0.5, 0, 0, 1);
    }
    // Horizontal iron cross-rails holding the guard bars
    g.addTube([[-0.60, 0.70, 0.93, 0.026], [-0.36, 0.70, 0.985, 0.026], [0, 0.70, 1.015, 0.026], [0.36, 0.70, 0.985, 0.026], [0.60, 0.70, 0.93, 0.026]], 8, true, true);
    g.addTube([[-0.60, 0.96, 0.93, 0.026], [-0.36, 0.96, 0.995, 0.026], [0, 0.96, 1.02, 0.026], [0.36, 0.96, 0.995, 0.026], [0.60, 0.96, 0.93, 0.026]], 8, true, true);
    for (const s of [-1, 1]) {
      g.addSphere(s * 0.61, 0.70, 0.93, 0.045, 0.045, 0.045, 8, 6);
      g.addSphere(s * 0.61, 0.96, 0.93, 0.045, 0.045, 0.045, 8, 6);
    }

    // ---- 6. Overhanging soot-blackened hood / smoke canopy above the arch ----
    g.addCurvedShell(12, 22, (u, v) => {
      const s = u * 2 - 1;
      const hw = 0.86 + v * 0.19;
      return [
        s * hw,
        1.84 - v * 0.14 - v * v * 0.25 - (1 - s * s) * 0.035 * v - Math.abs(s) * 0.055 * v,
        0.40 + v * 0.95 + (1 - s * s) * 0.10 * v
      ];
    }, 0.11, 1.1);
    // Rolled stone lip molding along the hood's leading edge
    {
      const lip = [];
      for (let i = 0; i <= 14; i++) {
        const s = (i / 14) * 2 - 1;
        lip.push([s * 1.055, 1.445 - (1 - s * s) * 0.035 - Math.abs(s) * 0.055, 1.35 + (1 - s * s) * 0.10, 0.060]);
      }
      g.addTube(lip, 10, true, true);
    }
    // Forged iron hood braces & stone corbel brackets
    for (const s of [-1, 1]) {
      g.addTube([[s * 1.00, 1.68, 0.72, 0.030], [s * 1.01, 1.56, 0.98, 0.030], [s * 1.02, 1.49, 1.26, 0.030]], 8, true, true);
      g.addSphere(s * 1.02, 1.67, 0.73, 0.045, 0.045, 0.045, 8, 6);
      g.addSphere(s * 1.02, 1.49, 1.27, 0.045, 0.045, 0.045, 8, 6);
      g.addRotBoxBevel(s * 1.02, 1.56, 0.64, 0.22, 0.24, 0.42, 0.035, 0.15, s * -0.12, 0, 0.75);
    }

    // ---- 7. Tapering corbelled chimney stack (tall) or organic clay vent with twin smoke pots (low) ----
    if (tallChimney) {
      g.addLoft([
        { y: 1.62, rx: 0.84, rz: 0.76, oz: -0.34, mod: (a) => 1 + Math.sin(a * 7 + 1.0) * 0.035 },
        { y: 1.86, rx: 0.73, rz: 0.66, oz: -0.37, mod: (a) => 1 + Math.sin(a * 9 + 0.4) * 0.022 },
        { y: 1.95, rx: 0.80, rz: 0.73, oz: -0.37, mod: (a) => 1 + Math.sin(a * 8) * 0.018 },
        { y: 2.03, rx: 0.65, rz: 0.60, oz: -0.39 },
        { y: 2.42, rx: 0.565, rz: 0.52, oz: -0.41, mod: (a) => 1 + Math.sin(a * 11 + 0.7) * 0.014 },
        { y: 2.84, rx: 0.48, rz: 0.445, oz: -0.43 },
        { y: 2.95, rx: 0.575, rz: 0.535, oz: -0.43, mod: (a) => 1 + Math.sin(a * 12) * 0.02 },
        { y: 3.06, rx: 0.48, rz: 0.445, oz: -0.43 },
        { y: 3.40, rx: 0.415, rz: 0.385, oz: -0.44 },
        { y: 3.47, rx: 0.52, rz: 0.485, oz: -0.44 },
        { y: 3.56, rx: 0.51, rz: 0.475, oz: -0.44 },
        { y: 3.575, rx: 0.37, rz: 0.345, oz: -0.44 }
      ], 36, 0.75, { capTop: true });
      addRing(g, 0, 2.045, -0.39, 0.675, 0.052, 36, 10);
      addRing(g, 0, 2.975, -0.43, 0.572, 0.050, 36, 10);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.15;
        g.addRotBoxBevel(Math.cos(a) * 0.745, 1.915, -0.37 + Math.sin(a) * 0.68, 0.20, 0.11, 0.20, 0.024, 0, -a, 0, 0.72);
      }
      // Soot-dark inner flue lip
      g.addCylinder(0, 3.535, -0.44, 0.345, 0.345, 0.10, 28, true);
    } else {
      g.addLoft([
        { y: 1.62, rx: 0.62, rz: 0.58, oz: -0.36, mod: (a) => 1 + Math.sin(a * 7 + 1.0) * 0.04 },
        { y: 1.96, rx: 0.44, rz: 0.41, oz: -0.39, mod: (a) => 1 + Math.sin(a * 8 + 0.4) * 0.03 },
        { y: 2.04, rx: 0.50, rz: 0.46, oz: -0.39 },
        { y: 2.12, rx: 0.36, rz: 0.34, oz: -0.40 },
        { y: 2.26, rx: 0.34, rz: 0.32, oz: -0.40 },
        { y: 2.32, rx: 0.40, rz: 0.38, oz: -0.40 },
        { y: 2.40, rx: 0.38, rz: 0.36, oz: -0.40 }
      ], 28, 0.75, { capTop: true });
      addRing(g, 0, 2.065, -0.39, 0.49, 0.045, 30, 9);
      for (const px of [-0.30, 0.28]) {
        g.addLoft([
          { y: 2.30, rx: 0.15, rz: 0.15, ox: px, oz: -0.42 },
          { y: 2.48, rx: 0.125, rz: 0.125, ox: px, oz: -0.42 },
          { y: 2.54, rx: 0.155, rz: 0.155, ox: px, oz: -0.42 }
        ], 18, 1);
        g.addCylinder(px, 2.54, -0.42, 0.095, 0.095, 0.02, 16, true);
        addRing(g, px, 2.44, -0.42, 0.135, 0.018, 18, 6);
      }
    }

    // ---- 8. Organic stone buttresses hugging the flanks ----
    for (const s of [-1, 1]) {
      addOrganicBoulder(g, s * 1.18, 0.42, 0.82, 0.40, 0.44, 0.44, 44 + s * 7, { segs: 24, rings: 18, strataFreq: 4.6, strataAmp: 0.07, lobeAmp: 0.16 });
      addOrganicBoulder(g, s * 1.24, 0.36, 0.18, 0.36, 0.38, 0.42, 58 + s * 5, { segs: 22, rings: 16, strataFreq: 4.4, strataAmp: 0.06, lobeAmp: 0.15 });
      for (let k = 0; k < 3; k++) {
        g.addRotBoxBevel(s * (1.13 - k * 0.08), 0.30 + k * 0.34, 0.62 - k * 0.07, 0.26, 0.30, 0.42, 0.035, 0.05, s * (-0.25 + k * 0.08), 0, 0.72);
      }
    }

    // ---- 9. Smith's tools: iron tool rack with poker, tongs & shovel leaning on the flanks ----
    g.addRotBoxBevel(1.43, 0.84, 0.44, 0.10, 0.82, 0.62, 0.02, 0, -0.24, -0.16, 1);
    g.addSphere(1.43, 0.86, 0.62, 0.05, 0.05, 0.05, 8, 6);
    g.addSphere(1.43, 0.86, 0.28, 0.05, 0.05, 0.05, 8, 6);
    g.addTube([[1.54, 0.06, 0.50, 0.026], [1.58, 0.72, 0.44, 0.024], [1.62, 1.16, 0.40, 0.024]], 8, true, true);
    g.addRotBoxBevel(1.62, 1.24, 0.395, 0.05, 0.15, 0.14, 0.014, 0.2, 0, 0, 1);
    g.addTube([[1.48, 0.06, 0.32, 0.022], [1.52, 0.70, 0.36, 0.022], [1.55, 1.08, 0.38, 0.020]], 8, true, true);
    g.addTube([[1.42, 0.06, 0.30, 0.022], [1.49, 0.70, 0.34, 0.022], [1.55, 1.08, 0.38, 0.020]], 8, true, true);
    g.addSphere(1.55, 1.10, 0.38, 0.04, 0.04, 0.04, 8, 6);
    g.addTube([[-1.48, 0.06, 0.72, 0.024], [-1.42, 0.80, 0.78, 0.022], [-1.38, 1.28, 0.82, 0.022]], 8, true, true);
    g.addRotBoxBevel(-1.36, 1.40, 0.83, 0.20, 0.26, 0.035, 0.014, 0.24, 0, 0, 1);

    for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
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

  // --------------------------------------------------------------------------
  // High-Poly Sculpting Helpers (shared by the upgraded architecture, props & enemies)
  // --------------------------------------------------------------------------
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function smooth01(v) { const t = clamp01(v); return t * t * (3 - 2 * t); }
  function hash01(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return x - Math.floor(x); }
  function wrapAngle(d) { while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

  // Horizontal torus ring (axis = Y) centered at (cx, cy, cz)
  function addRing(g, cx, cy, cz, majorR, minorR, majorSegs, minorSegs) {
    const s = g.vertCount();
    g.addTorus(0, 0, 0, majorR, minorR, majorSegs || 32, minorSegs || 10);
    g.transformSince(s, cx, cy, cz, Math.PI * 0.5, 0, 0, 1, 1, 1);
  }

  // Chamfered square / octagonal prismatic tier between two heights (each ring is a chamfered rectangle).
  // For a regular octagon set chamfer c = 0.5858 * h and hx = hz.
  function addChamferTier(g, y0, y1, h0x, h0z, c0, h1x, h1z, c1, uvScale, capTop, capBot) {
    const us = uvScale || 1;
    const mkRing = (y, hx, hz, cRaw) => {
      const c = Math.min(cRaw, hx * 0.92, hz * 0.92);
      return [
        [-hx + c, y,  hz], [ hx - c, y,  hz], [ hx, y,  hz - c], [ hx, y, -hz + c],
        [ hx - c, y, -hz], [-hx + c, y, -hz], [-hx, y, -hz + c], [-hx, y,  hz - c]
      ];
    };
    const r0 = mkRing(y0, h0x, h0z, c0);
    const r1 = mkRing(y1, h1x, h1z, c1);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      g.addFace(r0[i], r0[j], r1[j], r1[i], (i / 8) * us, 0, ((i + 1) / 8) * us, us);
    }
    if (capTop) {
      const tc = g.addVert(0, y1, 0, 0, 1, 0, 0.5, 0.5);
      const ts = g.vertCount();
      for (let i = 0; i < 8; i++) g.addVert(r1[i][0], y1, r1[i][2], 0, 1, 0, 0.5 + r1[i][0] * 0.5, 0.5 + r1[i][2] * 0.5);
      for (let i = 0; i < 8; i++) g.addTri(tc, ts + i, ts + ((i + 1) % 8));
    }
    if (capBot) {
      const bc = g.addVert(0, y0, 0, 0, -1, 0, 0.5, 0.5);
      const bs = g.vertCount();
      for (let i = 0; i < 8; i++) g.addVert(r0[i][0], y0, r0[i][2], 0, -1, 0, 0.5 + r0[i][0] * 0.5, 0.5 + r0[i][2] * 0.5);
      for (let i = 0; i < 8; i++) g.addTri(bc, bs + ((i + 1) % 8), bs + i);
    }
  }

  // Extrude an arbitrary 2D polygon along a principal axis with crisp flat-shaded caps & walls.
  // axis 'x': profile entries are [y, z]   ;  axis 'y': [z, x]  ;  axis 'z': [x, y]
  function addPrism(g, profile2D, axis, c0, c1, uvScale) {
    const us = uvScale || 1;
    const n = profile2D.length;
    if (n < 3) return;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const a = profile2D[i], b = profile2D[(i + 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const prof = area < 0 ? profile2D.slice().reverse() : profile2D;
    const toXYZ = axis === 'x' ? (u, v, w) => [w, u, v]
                : axis === 'y' ? (u, v, w) => [v, w, u]
                : (u, v, w) => [u, v, w];
    let cu = 0, cv = 0;
    for (let i = 0; i < n; i++) { cu += prof[i][0]; cv += prof[i][1]; }
    cu /= n; cv /= n;
    for (let i = 0; i < n; i++) {
      const a = prof[i], b = prof[(i + 1) % n];
      g.addFace(toXYZ(a[0], a[1], c0), toXYZ(b[0], b[1], c0), toXYZ(b[0], b[1], c1), toXYZ(a[0], a[1], c1), 0, 0, us, us);
    }
    const capC = toXYZ(cu, cv, c1);
    const capB = toXYZ(cu, cv, c0);
    for (let i = 0; i < n; i++) {
      const a = prof[i], b = prof[(i + 1) % n];
      g.addTriFace(capC, toXYZ(a[0], a[1], c1), toXYZ(b[0], b[1], c1), 0.5, 0.5, 0, 0, 1, 0);
      g.addTriFace(capB, toXYZ(b[0], b[1], c0), toXYZ(a[0], a[1], c0), 0.5, 0.5, 1, 0, 0, 0);
    }
  }

  // High-subdivision multi-lobed organic boulder with rounded dome, natural strata ledges & crevices.
  function addOrganicBoulder(g, cx, cy, cz, rx, ry, rz, seed, opts) {
    const o = opts || {};
    const segs = o.segs || 26, rings = o.rings || 20;
    const strataFreq = o.strataFreq === undefined ? 6.0 : o.strataFreq;
    const strataAmp = o.strataAmp === undefined ? 0.085 : o.strataAmp;
    const lobeAmp = o.lobeAmp === undefined ? 0.17 : o.lobeAmp;
    const sp = seed * 1.37;
    const startIdx = g.idx.length;
    g.addSphere(cx, cy, cz, rx, ry, rz, segs, rings, (dx, dy, dz) => {
      const lobe = Math.sin(dx * 2.3 + sp) * Math.cos(dz * 2.6 - dy * 1.4 + sp * 0.6) * 0.62
                 + Math.sin(dz * 3.4 + sp * 1.9 + dx * 1.8) * Math.cos(dx * 2.9 - sp) * 0.38;
      const med = Math.sin(dx * 6.1 + dy * 5.3 + sp * 2.3) * Math.cos(dz * 5.9 - sp) * 0.028
                + Math.sin(dy * 7.7 - dx * 6.2 + sp * 3.1) * 0.020;
      const fine = Math.sin(dx * 15.3 + dz * 13.1 + sp) * 0.008;
      let strata = 0;
      if (strataAmp > 0) {
        const band = dy * strataFreq + Math.sin(dx * 2.2 + sp * 0.5) * 0.85 + Math.cos(dz * 2.0 - sp * 0.3) * 0.70;
        const ridge = Math.pow(Math.max(0, Math.sin(band * Math.PI)), 3.2);
        const shelf = Math.sin(band * Math.PI * 2 + 0.8) * 0.5 + 0.5;
        strata = (ridge * 0.72 + shelf * shelf * 0.28) * strataAmp * (0.55 + 0.45 * Math.sin(dx * 3.7 + dz * 3.1 + sp));
      }
      let base = 1.0 + lobe * lobeAmp + med + fine + strata;
      if (dy < -0.35) base *= 1 - smooth01((-dy - 0.35) / 0.65) * 0.20;
      return Math.max(0.55, base);
    });
    if (o.facet) g.flattenSince(startIdx, o.facet);
  }

  // Lush sculpted moss cushion draped over a boulder top (flattened pebbled lobe)
  function addMossPad(g, cx, cy, cz, rx, ry, rz, seed) {
    const sp = seed * 2.1;
    g.addSphere(cx, cy, cz, rx, ry, rz, 16, 10, (dx, dy, dz) => {
      const bump = Math.sin(dx * 8.5 + sp) * Math.cos(dz * 9.3 - sp * 0.7) * 0.11
                 + Math.sin(dx * 15.0 + dz * 13.0 + sp) * 0.05;
      const base = 1 + bump;
      return dy < -0.2 ? base * (1 - smooth01((-dy - 0.2) / 0.8) * 0.35) : base;
    });
  }

  // Sculpted foliate acanthus leaf hugging a column capital (curls outward at the tip)
  function addAcanthusLeaf(g, ang, yBase, h, w, rBase, flare, bend, thick, curlDrop) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const tx = -sa, tz = ca;
    const drop = curlDrop === undefined ? 0.035 : curlDrop;
    const evalLeaf = (u, v) => {
      const s = (u - 0.5) * 2;
      const vv = clamp01(v);
      const prof = Math.pow(Math.sin(Math.PI * Math.min(1, 0.07 + vv * 0.93)), 0.70);
      const lobe = 1 + 0.20 * Math.sin(vv * Math.PI * 5.5 + 0.4) * Math.abs(s);
      const hw = Math.max(0.008, w * 0.5 * prof * lobe);
      const rad = rBase + flare * Math.pow(vv, 1.15) + bend * Math.pow(vv, 2.6)
                + 0.042 * (1 - s * s) * (0.25 + 0.75 * vv)
                + 0.014 * Math.cos(s * 2.6) * prof;
      const yy = yBase + h * vv - drop * Math.pow(vv, 3.0);
      const off = hw * s;
      return [ca * rad + tx * off, yy, sa * rad + tz * off];
    };
    g.addCurvedShell(10, 8, evalLeaf, thick === undefined ? 0.022 : thick, 1, true);
    // Raised curling midrib tendril
    const rib = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const rad = rBase + flare * Math.pow(t, 1.15) + bend * Math.pow(t, 2.6) + 0.056 * (0.25 + 0.75 * t);
      const yy = yBase + h * t - drop * Math.pow(t, 3.0);
      rib.push([ca * rad, yy, sa * rad, 0.024 * (1 - t) + 0.008]);
    }
    g.addTube(rib, 6, true, true);
  }

  // Spiral stone scroll volute in the radial-vertical plane at angle ang
  function addVolute(g, ox, oy, oz, ang, radC, yC, startR, turns, tubeR0, tubeR1, startA) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const steps = 34;
    const a0 = startA === undefined ? -Math.PI * 0.5 : startA;
    const total = turns * Math.PI * 2;
    const pts = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const a = a0 + t * total;
      const rr = startR * (1 - 0.86 * Math.pow(t, 0.9));
      const rad = radC + Math.cos(a) * rr;
      const yy = yC + Math.sin(a) * rr;
      pts.push([ox + ca * rad, oy + yy, oz + sa * rad, tubeR0 + (tubeR1 - tubeR0) * t]);
    }
    g.addTube(pts, 10, true, true);
    const er = startR * 0.17 + 0.012;
    g.addSphere(ox + ca * radC, oy + yC, oz + sa * radC, er, er, er, 10, 7);
  }

  // Upright carved rosette facing +Z (medallion in XY plane)
  function addRosetteFace(g, x, y, z, r, ry, petals) {
    const s = g.vertCount();
    const ring = (maj, min, ms, ns, zz) => {
      const s0 = g.vertCount();
      g.addTorus(0, 0, 0, maj, min, ms, ns);
      g.transformSince(s0, 0, 0, zz || 0, 0, 0, 0, 1, 1, 1);
    };
    ring(r * 0.78, r * 0.17, 22, 8, 0);
    g.addSphere(0, 0, r * 0.04, r * 0.34, r * 0.34, r * 0.24, 12, 8);
    const np = petals || 6;
    for (let i = 0; i < np; i++) {
      const a = (i / np) * Math.PI * 2 + 0.26;
      g.addSphere(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.05, r * 0.19, r * 0.26, r * 0.16, 10, 6);
    }
    ring(r * 0.47, r * 0.06, 18, 6, r * 0.06);
    g.transformSince(s, x, y, z, 0, ry || 0, 0, 1, 1, 1);
  }

  // Stylized high-relief skull embedded in masonry, facing outward at angle ang from (cx, cy, cz)
  function addSkullRelief(g, ang, cx, cy, cz, radius, scale, tilt, openJaw) {
    const s = g.vertCount();
    const k = scale || 1;
    // Cranium dome
    g.addSphere(0, 0.06, -0.01, 0.165, 0.175, 0.125, 18, 12, (dx, dy, dz) => {
      const brow = dy > 0.15 && dz > 0.2 ? 1.04 : 1.0;
      const temple = Math.abs(dx) > 0.6 && dy > -0.1 ? 0.95 : 1.0;
      return brow * temple;
    });
    // Heavy brow ridge
    g.addTube([[-0.135, 0.060, 0.085, 0.026], [-0.075, 0.090, 0.118, 0.032], [0, 0.102, 0.132, 0.030], [0.075, 0.090, 0.118, 0.032], [0.135, 0.060, 0.085, 0.026]], 8, true, true);
    // Cheekbones
    for (const sx of [-1, 1]) {
      g.addSphere(sx * 0.112, -0.055, 0.075, 0.052, 0.042, 0.058, 10, 7);
      // Sunken eye socket rims & deep inner sockets
      g.addTorus(sx * 0.068, 0.005, 0.112, 0.046, 0.016, 16, 7);
      g.addSphere(sx * 0.068, 0.004, 0.090, 0.032, 0.032, 0.022, 10, 6);
      // Tiny nasal concha
      g.addSphere(sx * 0.014, -0.058, 0.118, 0.012, 0.022, 0.014, 8, 5);
      // Upper molars
      for (let t = 0; t < 4; t++) {
        const tx = sx * (0.022 + t * 0.024);
        g.addRotBoxBevel(tx, -0.158 - t * 0.008, 0.088 - t * 0.016, 0.019, 0.040, 0.022, 0.004, 0.08, 0, 0, 1);
      }
    }
    // Nasal bridge & triangular nasal aperture
    g.addTube([[0, 0.095, 0.118, 0.022], [0, 0.03, 0.138, 0.024], [0, -0.032, 0.134, 0.020]], 7, true, true);
    g.addRotBoxBevel(0, -0.058, 0.120, 0.040, 0.052, 0.026, 0.008, 0.10, 0, 0, 1);
    // Maxilla arch & upper teeth row
    g.addTube([[-0.098, -0.108, 0.050, 0.028], [-0.058, -0.140, 0.086, 0.030], [0, -0.150, 0.102, 0.030], [0.058, -0.140, 0.086, 0.030], [0.098, -0.108, 0.050, 0.028]], 8, true, true);
    // Mandible (jaw) – slightly dropped for a menacing rictus
    const jawDrop = openJaw === false ? 0.0 : 0.030;
    const jy = -0.235 - jawDrop;
    g.addTube([
      [-0.102, -0.118, 0.040, 0.024], [-0.090, -0.186 - jawDrop * 0.8, 0.078, 0.026],
      [-0.052, jy, 0.092, 0.026], [0, jy - 0.010, 0.098, 0.026],
      [0.052, jy, 0.092, 0.026], [0.090, -0.186 - jawDrop * 0.8, 0.078, 0.026],
      [0.102, -0.118, 0.040, 0.024]
    ], 8, true, true);
    for (let t = -2; t <= 2; t++) {
      g.addRotBoxBevel(t * 0.030, jy + 0.030, 0.094 - Math.abs(t) * 0.010, 0.021, 0.034, 0.022, 0.004, 0.05, 0, 0, 1);
    }
    // Zygomatic arch bridges back into the wall
    for (const sx of [-1, 1]) {
      g.addTube([[sx * 0.10, -0.045, 0.060, 0.022], [sx * 0.155, -0.02, -0.01, 0.024], [sx * 0.16, 0.03, -0.07, 0.022]], 6, true, true);
    }
    const ry = Math.PI * 0.5 - ang;
    g.transformSince(s, cx + Math.cos(ang) * (radius + 0.012), cy, cz + Math.sin(ang) * (radius + 0.012), 0, ry, tilt || 0, k, k, k);
  }

  // Gothic pointed arch tracery crest (double arch with inner trefoil cusp) built from tubes
  function addGothicArchCrest(g, cx, baseY, baseZ, width, height, tubeR, recline) {
    const s = g.vertCount();
    const w = width, h = height;
    const trace = (scaleW, scaleH, r, offsetY) => {
      const pts = [];
      const n = 8;
      // left outer arc (quadratic bezier)
      for (let i = 0; i <= n; i++) {
        const t = i / n, mt = 1 - t;
        const x = mt * mt * (-w * 0.5 * scaleW) + 2 * mt * t * (-w * 0.47 * scaleW) + t * t * 0;
        const y = mt * mt * 0 + 2 * mt * t * (h * 0.72 * scaleH) + t * t * (h * scaleH);
        pts.push([x, y + offsetY, 0, r]);
      }
      // right outer arc back down
      for (let i = 1; i <= n; i++) {
        const t = i / n, mt = 1 - t;
        const x = mt * mt * 0 + 2 * mt * t * (w * 0.47 * scaleW) + t * t * (w * 0.5 * scaleW);
        const y = mt * mt * (h * scaleH) + 2 * mt * t * (h * 0.72 * scaleH) + t * t * 0;
        pts.push([x, y + offsetY, 0, r]);
      }
      g.addTube(pts, 6, true, true);
    };
    trace(1.0, 1.0, tubeR, 0);
    trace(0.52, 0.50, tubeR * 0.72, 0.012);
    // Central crocket bud
    g.addSphere(0, h * 1.02, 0, tubeR * 1.5, tubeR * 2.1, tubeR * 1.4, 8, 6);
    g.transformSince(s, cx, baseY, baseZ, recline || 0, 0, 0, 1, 1, 1);
  }

  // Closed / open prayer book helper (lying flat, spine along Z, local base at y = 0)
  function addPrayerBook(g, cx, cy, cz, yaw, open, sc, tilt) {
    const s = g.vertCount();
    if (!open) {
      // Leather covers & parchment page block
      g.addBoxBevel(0, 0.008, 0, 0.24, 0.016, 0.32, 0.005, 1);
      g.addBoxBevel(0.006, 0.038, 0, 0.214, 0.046, 0.288, 0.007, 1);
      g.addBoxBevel(0, 0.070, 0, 0.24, 0.016, 0.32, 0.005, 1);
      // Rounded leather spine along -X
      const sp = g.vertCount();
      g.addCylinder(0, 0, 0, 0.040, 0.040, 0.324, 12, true);
      g.transformSince(sp, -0.118, 0.039, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (const bz of [-0.105, -0.035, 0.035, 0.105]) g.addTorus(-0.118, 0.039, bz, 0.043, 0.0075, 12, 6);
      // Iron clasps on +X edge
      for (const cz2 of [-0.088, 0.088]) {
        g.addBoxBevel(0.112, 0.039, cz2, 0.078, 0.022, 0.038, 0.005, 1);
        g.addSphere(0.142, 0.040, cz2, 0.012, 0.014, 0.014, 6, 4);
      }
      // Brass corner bosses on front cover
      for (const sx of [-0.094, 0.092]) for (const sz of [-0.134, 0.134]) g.addSphere(sx, 0.079, sz, 0.014, 0.006, 0.014, 6, 4);
      // Embossed central cross
      g.addBoxBevel(0, 0.080, 0, 0.022, 0.008, 0.125, 0.003, 1);
      g.addBoxBevel(0, 0.080, 0.022, 0.082, 0.008, 0.022, 0.003, 1);
      // Ribbon bookmark draping over front edge
      g.addTube([[0.03, 0.081, 0.04, 0.012], [0.032, 0.081, 0.150, 0.011], [0.036, 0.056, 0.172, 0.009], [0.040, 0.010, 0.176, 0.008]], 5, true, true);
    } else {
      // Open book: two halves raised in a V
      for (const side of [-1, 1]) {
        const h = g.vertCount();
        g.addBoxBevel(side * 0.060, 0.008, 0, 0.118, 0.016, 0.32, 0.005, 1);
        g.addBoxBevel(side * 0.060, 0.038, 0, 0.102, 0.046, 0.288, 0.007, 1);
        g.addCurvedShell(2, 8, (u, v) => {
          const x = side * (0.012 + u * 0.098);
          const arch = Math.sin(u * Math.PI) * 0.018 * (0.45 + 0.55 * (1 - Math.abs(v - 0.5) * 2));
          return [x, 0.064 + arch, (v - 0.5) * 0.288];
        }, 0.010, 1, side < 0);
        g.transformSince(h, 0, 0, 0, 0, 0, side * 0.11, 1, 1, 1);
      }
      const sp = g.vertCount();
      g.addCylinder(0, 0, 0, 0.030, 0.030, 0.326, 12, true);
      g.transformSince(sp, 0, 0.026, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
      g.addTube([[-0.03, 0.062, 0.05, 0.010], [-0.035, 0.056, 0.15, 0.009], [-0.04, 0.026, 0.172, 0.008], [-0.045, -0.004, 0.178, 0.007]], 5, true, true);
    }
    g.transformSince(s, cx, cy, cz, tilt || 0, yaw || 0, 0, sc || 1, sc || 1, sc || 1);
  }

  // Barrel / keg helper (local base at y = 0) with stave bulge & iron hoops
  function addBarrelShape(g, cx, baseY, cz, radius, height, hoops, openTop, yaw, segs) {
    const s = g.vertCount();
    const r = radius, h = height;
    const bulge = r * 0.13;
    const hw = r - bulge * 0.55;
    g.addLathe([
      [0.012, 0.0], [r * 0.80, 0.0], [hw, h * 0.06], [r, h * 0.34], [r, h * 0.66], [hw, h * 0.94],
      [r * 0.82, h], [r * 0.70, h], [r * 0.68, h * 0.93], [0.012, h * 0.93]
    ], segs || 26, 1);
    const nh = hoops || 3;
    for (let i = 0; i < nh; i++) {
      const t = nh === 1 ? 0.5 : i / (nh - 1);
      const yy = h * (0.13 + t * 0.74);
      const rr = yy < h * 0.5 ? hw + (r - hw) * smooth01((yy / h - 0.06) / 0.28) : hw + (r - hw) * smooth01(((1 - yy / h) - 0.06) / 0.28);
      const hb = g.vertCount();
      g.addCylinder(0, 0, 0, rr + 0.010, rr + 0.010, h * 0.048, segs || 26, false);
      g.transformSince(hb, 0, yy, 0, 0, 0, 0, 1, 1, 1);
      addRing(g, 0, yy - h * 0.024, 0, rr + 0.010, 0.009, segs || 26, 6);
      addRing(g, 0, yy + h * 0.024, 0, rr + 0.010, 0.009, segs || 26, 6);
    }
    if (!openTop) {
      // Lid boards + bung
      g.addCylinder(0, h * 0.965, 0, r * 0.72, r * 0.72, 0.018, segs || 26, true);
      g.addCylinder(r * 0.30, h * 0.985, 0.12, 0.028, 0.024, 0.03, 8, true);
    }
    g.transformSince(s, cx, baseY, cz, 0, yaw || 0, 0, 1, 1, 1);
  }

  // Framed & braced wooden cargo crate with planked lid (local base at y = 0)
  function addCrateCargo(g, cx, baseY, cz, size, yaw) {
    const s = g.vertCount();
    const h = size, hh = h * 0.5;
    g.addBoxBevel(0, hh, 0, h * 0.93, h * 0.93, h * 0.93, 0.022, 1);
    // Corner posts
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      g.addBoxBevel(sx * (hh - 0.032), hh, sz * (hh - 0.032), 0.078, h, 0.078, 0.013, 1);
    }
    // Top/bottom framing battens on all four sides
    for (const sy of [0.095 * h, 0.905 * h]) {
      for (const s2 of [-1, 1]) {
        g.addBoxBevel(s2 * (hh - 0.012), sy, 0, 0.036, 0.072, h + 0.018, 0.010, 1);
        g.addBoxBevel(0, sy, s2 * (hh - 0.012), h + 0.018, 0.072, 0.036, 0.010, 1);
      }
    }
    // Diagonal braces on all four faces
    for (const s2 of [-1, 1]) {
      g.addRotBoxBevel(0, hh, s2 * (hh + 0.002), 0.056, h * 1.05, 0.030, 0.008, 0, 0, s2 * 0.72, 1);
      g.addRotBoxBevel(s2 * (hh + 0.002), hh, 0, 0.030, h * 1.05, 0.056, 0.008, s2 * 0.72, 0, 0, 1);
    }
    // Lid planks & forged nails
    for (let i = -1; i <= 1; i++) {
      g.addBoxBevel(0, h + 0.018, i * h * 0.302, h * 0.985, 0.036, h * 0.288, 0.012, 1);
      for (const sx of [-1, 1]) g.addSphere(sx * h * 0.36, h + 0.038, i * h * 0.302 + h * 0.08, 0.016, 0.010, 0.016, 6, 4);
    }
    g.transformSince(s, cx, baseY, cz, 0, yaw || 0, 0, 1, 1, 1);
  }

  // Lumpy tied burlap cargo sack (center at cy, bereft of hard edges)
  function addSack(g, cx, cy, cz, rx, ry, rz, seed, yaw) {
    const s = g.vertCount();
    const sp = seed * 1.9;
    g.addSphere(0, 0, 0, rx, ry, rz, 20, 14, (dx, dy, dz) => {
      let m = 1 + Math.sin(dx * 4.6 + sp) * Math.cos(dz * 4.2 - sp * 0.6) * 0.10
                + Math.sin(dy * 6.0 + dx * 3.0 + sp) * 0.045
                + Math.sin(dx * 9.5 - dz * 8.5 + sp * 2.0) * 0.02;
      if (dy < -0.25) m *= 1 - smooth01((-dy - 0.25) / 0.75) * 0.30;
      if (dy > 0.70) m *= 1 - smooth01((dy - 0.70) / 0.30) * 0.40;
      return m;
    });
    // Gathered tie knot & flared burlap ruffle
    g.addSphere(0, ry * 0.96, 0, rx * 0.22, ry * 0.17, rz * 0.22, 10, 7);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + seed;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addTube([
        [ca * rx * 0.09, ry * 0.95, sa * rz * 0.09, 0.034],
        [ca * rx * 0.24, ry * 1.13, sa * rz * 0.24, 0.050],
        [ca * rx * 0.35, ry * 1.00, sa * rz * 0.35, 0.016]
      ], 6, true, true);
    }
    g.transformSince(s, cx, cy, cz, 0, yaw || 0, 0, 1, 1, 1);
  }

  // Heavy spoked wooden wheel with iron tyre, hub bands & rivets. Built facing X axis (axle = X)
  function addSpokedWheel(g, cx, cy, cz, radius, rimThick, spokes, hubR) {
    const ws = g.vertCount();
    const rimR = radius - rimThick * 0.55;
    // Wooden felloes (thick rounded rim)
    g.addTorus(0, 0, 0, rimR, rimThick * 0.62, 40, 10);
    // Second inner shoulder ring
    g.addTorus(0, 0, 0, rimR - rimThick * 0.56, rimThick * 0.26, 40, 7);
    // Outer iron tire band (hollow cylinder along local Z)
    const tire = g.vertCount();
    g.addCylinder(0, 0, 0, radius, radius, rimThick * 1.10, 44, false);
    g.transformSince(tire, 0, 0, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
    const tireIn = g.vertCount();
    g.addCylinder(0, 0, 0, radius - rimThick * 0.20, radius - rimThick * 0.20, rimThick * 1.12, 40, false);
    g.transformSince(tireIn, 0, 0, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
    // Raised tread strakes + tyre nail heads
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      g.addSphere(Math.cos(a) * (radius - 0.004), Math.sin(a) * (radius - 0.004), 0, 0.020, 0.014, rimThick * 0.50, 6, 5);
    }
    // Turned wooden hub with iron bands & end cap
    const hub = g.vertCount();
    g.addLathe([
      [0.012, -rimThick * 1.35], [hubR * 0.78, -rimThick * 1.35], [hubR * 0.94, -rimThick * 1.12],
      [hubR * 0.82, -rimThick * 0.55], [hubR * 0.82, rimThick * 0.55], [hubR * 0.94, rimThick * 1.12],
      [hubR * 0.78, rimThick * 1.35], [0.012, rimThick * 1.35]
    ], 18, 1);
    g.transformSince(hub, 0, 0, 0, Math.PI * 0.5, 0, 0, 1, 1, 1);
    for (const hz of [-rimThick * 1.02, rimThick * 1.02]) {
      const band = g.vertCount();
      g.addCylinder(0, 0, 0, hubR * 0.99, hubR * 0.99, rimThick * 0.24, 18, false);
      g.transformSince(band, 0, 0, hz, Math.PI * 0.5, 0, 0, 1, 1, 1);
    }
    const cap = g.vertCount();
    g.addCylinder(0, 0, 0, hubR * 0.46, hubR * 0.40, rimThick * 0.20, 14, true);
    g.transformSince(cap, 0, 0, rimThick * 1.42, Math.PI * 0.5, 0, 0, 1, 1, 1);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      g.addSphere(Math.cos(a) * hubR * 0.64, Math.sin(a) * hubR * 0.64, rimThick * 1.42, 0.020, 0.020, 0.014, 6, 5);
    }
    // Spokes: slender turned/beveled spokes with hub ferrules
    const sLen = rimR - rimThick * 0.35 - hubR * 0.55;
    const sMid = hubR * 0.55 + sLen * 0.5;
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.addRotBoxBevel(ca * sMid, sa * sMid, 0, sLen, 0.050, 0.044, 0.010, 0, 0, a, 1);
      // Tapered outer spoke tongue re-seating in the felloe
      g.addRotBox(ca * (rimR - rimThick * 0.24), sa * (rimR - rimThick * 0.24), 0, rimThick * 0.7, 0.062, 0.050, 0, 0, a, 1, 0.8, 0.85);
      // Hub ferrule
      g.addRotBox(ca * (hubR * 0.82), sa * (hubR * 0.82), 0, hubR * 0.34, 0.058, 0.058, 0, 0, a, 1);
      // Felloe joint rivets
      const ja = a + Math.PI / spokes;
      g.addSphere(Math.cos(ja) * rimR, Math.sin(ja) * rimR, rimThick * 0.62, 0.016, 0.016, 0.012, 6, 4);
      g.addSphere(Math.cos(ja) * rimR, Math.sin(ja) * rimR, -rimThick * 0.62, 0.016, 0.016, 0.012, 6, 4);
    }
    g.transformSince(ws, cx, cy, cz, 0, Math.PI * 0.5, 0, 1, 1, 1);
  }

  // Splintered timber shard (resting near ground; caller transforms)
  function addSplinter(g, x, y, z, yaw, roll, len, w, seed) {
    const s = g.vertCount();
    const bend = (hash01(seed * 3.3) - 0.5) * w * 2.2;
    g.addTube([
      [-len * 0.5, 0, 0, w * 0.72],
      [-len * 0.18, bend * 0.35, 0, w],
      [len * 0.16, bend, 0.004, w * 0.72],
      [len * 0.5, bend * 1.25, -0.004, 0.004]
    ], 5, true, true);
    g.transformSince(s, x, y, z, 0, yaw, roll, 1, 1, 1);
  }

  // Ornate Gothic oak bench end-standard (profile extruded along X, with raised moulded panel, arm scroll & rosettes)
  function addPewEndStandard(g, xCenter, thick, tx, ty, tz, rx, ry, rz, isRight) {
    const s = g.vertCount();
    const ht = thick * 0.5;
    const prof = [
      [-0.44, 0.00], [0.40, 0.00], [0.44, 0.06], [0.42, 0.14],
      [0.34, 0.26], [0.30, 0.44], [0.33, 0.60], [0.40, 0.68],
      [0.42, 0.76], [0.36, 0.83], [0.24, 0.85], [0.08, 0.83],
      [0.00, 0.86], [0.02, 0.99], [0.06, 1.10], [0.04, 1.20],
      [-0.02, 1.28], [-0.10, 1.31], [-0.14, 1.40], [-0.21, 1.47],
      [-0.28, 1.40], [-0.31, 1.32], [-0.38, 1.24], [-0.43, 1.08],
      [-0.45, 0.84], [-0.41, 0.52], [-0.43, 0.24], [-0.46, 0.10]
    ];
    // Main slab (profile is [z, y]; prism axis 'x' expects [u,v] = [y,z])
    addPrism(g, prof.map(p => [p[1], p[0]]), 'x', -ht, ht, 0.8);
    // Raised moulded Gothic panel plate on each face
    const cz0 = 0.0, cy0 = 0.62;
    const inner = prof.map(p => [cz0 + (p[0] - cz0) * 0.82, cy0 + (p[1] - cy0) * 0.83]);
    addPrism(g, inner.map(p => [p[1], p[0]]), 'x', ht, ht + 0.018, 0.8);
    addPrism(g, inner.map(p => [p[1], p[0]]), 'x', -ht - 0.018, -ht, 0.8);
    // Front armrest scroll volutes (both faces)
    addVolute(g, ht + 0.012, 0, 0, Math.PI * 0.5, 0.355, 0.752, 0.070, 1.18, 0.024, 0.013, -Math.PI * 0.5);
    addVolute(g, -ht - 0.012, 0, 0, Math.PI * 0.5, 0.355, 0.752, 0.070, 1.18, 0.024, 0.013, -Math.PI * 0.5);
    // Carved rosettes on outer faces (upper back panel + lower trestle)
    addRosetteFace(g, ht + 0.020, 1.05, -0.215, 0.095, Math.PI * 0.5, 6);
    addRosetteFace(g, -ht - 0.020, 1.05, -0.215, 0.095, -Math.PI * 0.5, 6);
    addRosetteFace(g, ht + 0.020, 0.50, -0.05, 0.115, Math.PI * 0.5, 8);
    addRosetteFace(g, -ht - 0.020, 0.50, -0.05, 0.115, -Math.PI * 0.5, 8);
    // Finial bud crowning the trefoil peak + crocket knob on armrest
    g.addSphere(0, 1.46, -0.21, 0.070, 0.062, 0.062, 10, 7);
    g.addSphere(0, 0.855, 0.24, 0.070, 0.030, 0.040, 8, 6);
    g.transformSince(s, xCenter + (tx || 0), ty || 0, tz || 0, rx || 0, ry || 0, rz || 0, 1, 1, 1);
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
    // Museum-grade clustered Gothic cathedral pier (D2R Cathedral): 3-tier octagonal plinth, torus base
    // moldings, 8 engaged colonnettes + 16 fluted ribs around a 16-flute core, foliate acanthus capital
    // with corner scroll volutes, and stepped beveled abacus (ground y = 0, crown y = 5.10)
    pillar_fluted() {
      const g = new GeomBuilder();
      // ---- 1. Tiered chamfered octagonal plinth (y = 0..0.65) ----
      const oct = 0.5858;
      addChamferTier(g, 0.00, 0.20, 1.00, 1.00, 1.00 * oct, 0.965, 0.965, 0.965 * oct, 0.8, false, true);
      addChamferTier(g, 0.20, 0.26, 0.965, 0.965, 0.965 * oct, 0.86, 0.86, 0.86 * oct, 0.8, true, false);
      addChamferTier(g, 0.26, 0.44, 0.86, 0.86, 0.86 * oct, 0.835, 0.835, 0.835 * oct, 0.8, false, true);
      addChamferTier(g, 0.44, 0.50, 0.835, 0.835, 0.835 * oct, 0.72, 0.72, 0.72 * oct, 0.8, true, false);
      addChamferTier(g, 0.50, 0.65, 0.72, 0.72, 0.72 * oct, 0.69, 0.69, 0.69 * oct, 0.8, true, true);
      // Carved corner bosses & plinth face rosettes
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        addRosetteFace(g, Math.sin(a) * 0.852, 0.35, Math.cos(a) * 0.852, 0.086, a, 8);
      }

      // ---- 2. Torus base moldings (y = 0.65..0.95) ----
      addRing(g, 0, 0.665, 0, 0.705, 0.072, 48, 14);
      addRing(g, 0, 0.765, 0, 0.645, 0.075, 48, 14);
      addRing(g, 0, 0.868, 0, 0.565, 0.048, 44, 10);
      addRing(g, 0, 0.935, 0, 0.505, 0.036, 40, 10);

      // ---- 3. Shaft: 16-flute core + 8 engaged colonnettes + 16 fluted ribs (y = 0.65..4.25) ----
      g.addCylinder(0, 2.45, 0, 0.452, 0.398, 3.60, 128, true, 16, 0.040, 0.75);
      const coreR = (y) => 0.452 + (0.398 - 0.452) * ((y - 0.65) / 3.60);
      // 8 engaged colonnettes (every 45 deg) with miniature base rings, capitals & shafts
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        const pts = [];
        const steps = 10;
        for (let j = 0; j <= steps; j++) {
          const y = 0.70 + (j / steps) * 3.48;
          const rr = coreR(y) + 0.040;
          const rad = 0.082 - (j / steps) * 0.014;
          pts.push([ca * rr, y, sa * rr, rad]);
        }
        g.addTube(pts, 12, true, true);
        // Colonnette base torus & necking ring
        addRing(g, ca * (coreR(0.72) + 0.040), 0.72, sa * (coreR(0.72) + 0.040), 0.090, 0.030, 18, 8);
        addRing(g, ca * (coreR(0.78) + 0.040), 0.78, sa * (coreR(0.78) + 0.040), 0.080, 0.022, 18, 8);
        // Miniature foliate capital
        const capR = coreR(4.14) + 0.040;
        g.addCylinder(ca * capR, 4.155, sa * capR, 0.076, 0.106, 0.085, 14, true, 8, 0.006, 1);
        addRing(g, ca * (coreR(4.19) + 0.045), 4.19, sa * (coreR(4.19) + 0.045), 0.088, 0.024, 16, 7);
      }
      // 16 slender fluted shaft ribs tucked between the colonnettes
      for (let k = 0; k < 16; k++) {
        const a = (k + 0.5) * Math.PI * 0.125;
        const ca = Math.cos(a), sa = Math.sin(a);
        const pts = [];
        const steps = 8;
        for (let j = 0; j <= steps; j++) {
          const y = 0.70 + (j / steps) * 3.46;
          const rr = coreR(y) + 0.016;
          const rad = 0.050 - (j / steps) * 0.008;
          pts.push([ca * rr, y, sa * rr, rad]);
        }
        g.addTube(pts, 8, true, true);
      }
      // Astragal collar at the top of the shaft
      addRing(g, 0, 4.225, 0, 0.435, 0.052, 44, 12);
      addRing(g, 0, 4.285, 0, 0.420, 0.036, 40, 10);

      // ---- 4. Sculpted foliate acanthus capital (y = 4.25..4.75) ----
      // Flaring bell core with leaf-ribbed modulation
      g.addLoft([
        { y: 4.26, rx: 0.40, rz: 0.40, mod: (a) => 1.0 + 0.018 * Math.cos(a * 16) },
        { y: 4.40, rx: 0.418, rz: 0.418, mod: (a) => 1.0 + 0.024 * Math.cos(a * 16 + 0.4) },
        { y: 4.54, rx: 0.452, rz: 0.452, mod: (a) => 1.0 + 0.028 * Math.cos(a * 16 + 0.8) },
        { y: 4.66, rx: 0.492, rz: 0.492, mod: (a) => 1.0 + 0.022 * Math.cos(a * 16 + 1.2) },
        { y: 4.745, rx: 0.505, rz: 0.505 }
      ], 72, 1, { capBot: true, capTop: true });
      // Row 1: 8 grand acanthus leaves radiating outward (aligned with colonnettes)
      for (let k = 0; k < 8; k++) {
        addAcanthusLeaf(g, k * Math.PI * 0.25, 4.255, 0.44, 0.30, 0.405, 0.26, 0.075, 0.036, 0.065);
      }
      // Row 2: 8 overlapping upper leaves (offset 22.5 deg)
      for (let k = 0; k < 8; k++) {
        addAcanthusLeaf(g, (k + 0.5) * Math.PI * 0.25, 4.36, 0.36, 0.255, 0.425, 0.235, 0.075, 0.032, 0.060);
      }
      // Row 3: 16 small collar leaves hugging the abacus bed
      for (let k = 0; k < 16; k++) {
        addAcanthusLeaf(g, k * Math.PI * 0.125, 4.52, 0.235, 0.175, 0.465, 0.175, 0.070, 0.026, 0.045);
      }
      // Four grand corner scroll volutes (diagonals) + four smaller face volutes (cardinals)
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5 + Math.PI * 0.25;
        addVolute(g, 0, 0, 0, a, 0.595, 4.565, 0.162, 1.38, 0.048, 0.024, -Math.PI * 0.5);
        // Secondary inner eye scroll tucked under the corner volute
        addVolute(g, 0, 0, 0, a, 0.535, 4.475, 0.088, 1.15, 0.030, 0.017, Math.PI * 0.5);
      }
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5;
        addVolute(g, 0, 0, 0, a, 0.585, 4.560, 0.108, 1.28, 0.036, 0.019, -Math.PI * 0.5);
        // Twin small helices flanking each face volute
        for (const s of [-1, 1]) {
          addVolute(g, 0, 0, 0, a + s * 0.22, 0.575, 4.545, 0.058, 1.05, 0.024, 0.015, Math.PI * 0.5);
        }
      }

      // ---- 5. Stepped beveled abacus cap (y = 4.75..5.10) ----
      g.addBoxBevel(0, 4.815, 0, 1.34, 0.13, 1.34, 0.032, 0.25);
      g.addBoxBevel(0, 4.935, 0, 1.47, 0.12, 1.47, 0.028, 0.25);
      g.addBoxBevel(0, 5.045, 0, 1.56, 0.11, 1.56, 0.034, 0.25);
      // Egg-and-dart bead course under the crowning slab
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        const ca = Math.cos(a), sa = Math.sin(a);
        for (let j = -3; j <= 3; j++) {
          const off = j * 0.185;
          g.addSphere(ca * 0.705 - sa * off, 4.935, sa * 0.705 + ca * off, 0.042, 0.038, 0.042, 8, 6);
        }
        // Corner rosettes on the top slab edge
        for (const s of [-1, 1]) {
          const cx = ca * 0.735 - sa * s * 0.25;
          const cz = sa * 0.735 + ca * s * 0.25;
          g.addSphere(cx, 5.01, cz, 0.036, 0.036, 0.036, 8, 6);
        }
      }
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

    // D2R Catacombs bone-spiked Gothic stone column: square-chamfered dark masonry shaft, moulded plinth
    // & capital, iron straps, 3 tiers of 4 curved bone tusks + embedded skull reliefs (ground y = 0)
    pillar_bone() {
      const g = new GeomBuilder();
      // ---- Moulded square plinth (y = 0..0.47) ----
      g.addBoxBevel(0, 0.10, 0, 1.38, 0.20, 1.38, 0.048, 0.8);
      g.addBoxBevel(0, 0.27, 0, 1.21, 0.16, 1.21, 0.042, 0.8);
      g.addBoxBevel(0, 0.395, 0, 1.03, 0.09, 1.03, 0.032, 0.8);
      // Iron corner brackets bolted onto plinth corners
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5 + Math.PI * 0.25;
        const cx = Math.cos(a), cz = Math.sin(a);
        g.addRotBoxBevel(cx * 0.66, 0.115, cz * 0.66, 0.24, 0.20, 0.055, 0.012, 0, -a + Math.PI * 0.5, 0, 1);
        g.addSphere(cx * 0.70, 0.115, cz * 0.70, 0.028, 0.028, 0.028, 8, 5);
      }

      // ---- Chamfered masonry shaft with corner engaged shafts & stone drum joints (y = 0.45..4.08) ----
      g.addBoxBevel(0, 2.265, 0, 0.78, 3.64, 0.78, 0.085, 0.72);
      // Engaged octagonal corner shafts
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          g.addTube([
            [sx * 0.385, 0.44, sz * 0.385, 0.068],
            [sx * 0.385, 1.4, sz * 0.385, 0.062],
            [sx * 0.385, 2.6, sz * 0.385, 0.060],
            [sx * 0.385, 4.06, sz * 0.385, 0.056]
          ], 8, true, true);
        }
      }
      // Horizontal masonry drum joints
      for (const y of [1.02, 1.98, 2.86, 3.56]) {
        g.addBoxBevel(0, y, 0, 0.815, 0.055, 0.815, 0.022, 1);
      }

      // ---- Wrought-iron straps with corner rivets (y = 0.86, 2.14, 3.80) ----
      for (const y of [0.86, 2.14, 3.80]) {
        g.addBoxBevel(0, y, 0, 0.865, 0.085, 0.865, 0.022, 1);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            g.addSphere(sx * 0.425, y, sz * 0.28, 0.030, 0.030, 0.030, 8, 5);
            g.addSphere(sx * 0.28, y, sz * 0.425, 0.030, 0.030, 0.030, 8, 5);
          }
        }
      }

      // ---- Three tiers of four curved bone horns / tusks jutting outward ----
      const tiers = [
        { y: 1.24, L: 0.62, rise: 0.36, droop: 0.0,  baseR: 0.104, sway: 0.10 },
        { y: 2.34, L: 0.70, rise: 0.42, droop: 0.02, baseR: 0.114, sway: 0.12 },
        { y: 3.36, L: 0.60, rise: 0.20, droop: 0.26, baseR: 0.100, sway: 0.11 }
      ];
      for (let ti = 0; ti < tiers.length; ti++) {
        const T = tiers[ti];
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI * 0.5;
          const ca = Math.cos(a), sa = Math.sin(a);
          const sgn = (i % 2 === 0) ? 1 : -1;
          // Iron socket collar at the tusk root
          const col = g.vertCount();
          g.addTorus(0, 0, 0, 0.128, 0.032, 22, 9);
          g.transformSince(col, ca * 0.405, T.y, sa * 0.405, 0, Math.PI * 0.5 - a, 0, 1, 1, 1);
          g.addSphere(ca * 0.39, T.y, sa * 0.39, 0.125, 0.118, 0.125, 12, 8);
          // Sweeping curved tusk with growth ridges & tapered point
          const pts = [];
          const N = 18;
          for (let k = 0; k <= N; k++) {
            const t = k / N;
            const out = 0.36 + T.L * (0.74 * t + 0.26 * Math.sin(t * Math.PI * 0.56));
            const yy = T.y + T.rise * (t * t * 1.06) - T.droop * Math.pow(t, 2.3) + Math.sin(t * Math.PI) * 0.035;
            const sw = T.sway * sgn * Math.sin(t * Math.PI * 0.92) * t;
            const rr = T.baseR * Math.pow(1 - t, 1.02) * (1 + 0.13 * Math.sin(t * Math.PI * 9.0)) + 0.006;
            pts.push([ca * out - sa * sw, yy, sa * out + ca * sw, rr]);
          }
          g.addTube(pts, 12, true, true);
          // Secondary spur tusk budding from the root (alternating sides)
          if (ti !== 1) {
            const a2 = a + 0.34 * sgn;
            g.addTube([
              [ca * 0.44, T.y + 0.03, sa * 0.44, 0.050],
              [Math.cos(a2) * 0.62, T.y + 0.13, Math.sin(a2) * 0.62, 0.036],
              [Math.cos(a2) * 0.74, T.y + 0.28, Math.sin(a2) * 0.74, 0.010]
            ], 7, true, true);
          }
        }
      }

      // ---- Embedded skull reliefs (two tiers of 4 on the cardinal faces) ----
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        addSkullRelief(g, a, 0, 1.73, 0, 0.385, 1.06, (i % 2 === 0 ? 1 : -1) * 0.05, true);
        addSkullRelief(g, a, 0, 2.83, 0, 0.385, 0.92, (i % 2 === 0 ? -1 : 1) * 0.06, true);
      }

      // ---- Molded Gothic capital (y = 4.07..4.65) ----
      g.addBoxBevel(0, 4.12, 0, 0.95, 0.10, 0.95, 0.032, 1);
      g.addBoxBevel(0, 4.185, 0, 0.86, 0.05, 0.86, 0.022, 1);
      // Flaring square bell with concave gargoyle corners
      g.addBox(0, 4.31, 0, 0.82, 0.26, 0.82, 0.8, 1.50, 1.50);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5 + Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        // Corner crocket horn buds
        g.addTube([
          [ca * 0.58, 4.25, sa * 0.58, 0.070],
          [ca * 0.72, 4.34, sa * 0.72, 0.052],
          [ca * 0.80, 4.52, sa * 0.80, 0.026],
          [ca * 0.72, 4.72, sa * 0.72, 0.006]
        ], 8, true, true);
      }
      // Skull reliefs on each face of the capital bell (facing cardinal directions)
      for (let i = 0; i < 4; i++) {
        addSkullRelief(g, i * Math.PI * 0.5, 0, 4.34, 0, 0.495, 0.66, 0, true);
      }
      g.addBoxBevel(0, 4.49, 0, 1.32, 0.12, 1.32, 0.034, 0.8);
      g.addBoxBevel(0, 4.60, 0, 1.44, 0.12, 1.44, 0.036, 0.8);
      // Small upward bone finials on abacus corners
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5 + Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addTube([
          [ca * 0.60, 4.60, sa * 0.60, 0.050],
          [ca * 0.685, 4.70, sa * 0.685, 0.036],
          [ca * 0.70, 4.83, sa * 0.70, 0.010]
        ], 7, true, true);
      }
      return g.build();
    },

    // Richly carved Gothic cathedral oak bench: trefoil/arched end standards with scroll finials &
    // rosettes, beveled slatted backrest with lancet tracery cresting, under-seat stretchers, iron strap
    // brackets, and resting prayer books (ground y = 0, faces +Z)
    pew() {
      const g = new GeomBuilder();
      const EX = 1.13;
      addPewEndStandard(g, EX, 0.11, 0, 0, 0, 0, 0, 0, true);
      addPewEndStandard(g, -EX, 0.11, 0, 0, 0, 0, 0, 0, false);

      // Under-seat frame rails, centre support block & stretchers
      g.addBoxBevel(0, 0.415, 0.14, 2.26, 0.075, 0.09, 0.016, 0.8);
      g.addBoxBevel(0, 0.415, -0.16, 2.26, 0.075, 0.09, 0.016, 0.8);
      g.addBoxBevel(0, 0.335, 0.02, 0.16, 0.13, 0.46, 0.02, 0.8);
      g.addBoxBevel(0, 0.165, -0.05, 2.24, 0.075, 0.11, 0.018, 0.8);
      g.addBoxBevel(0, 0.135, 0.235, 2.24, 0.060, 0.085, 0.015, 0.8);

      // Four beveled seat planks with tiny reveals + rounded bullnose front edge
      const plankZ = [-0.187, -0.031, 0.125, 0.279];
      for (let i = 0; i < 4; i++) {
        g.addBoxBevel(0, 0.471, plankZ[i], 2.245, 0.056, 0.149, 0.017, 0.8);
        // Forged nails along each plank
        for (const nx of [-0.88, -0.30, 0.30, 0.88]) {
          g.addSphere(nx, 0.500, plankZ[i] + (i % 2 ? 0.036 : -0.036), 0.016, 0.010, 0.016, 6, 4);
        }
      }
      const nose = g.vertCount();
      g.addCylinder(0, 0, 0, 0.031, 0.031, 2.25, 16, true);
      g.transformSince(nose, 0, 0.472, 0.353, 0, 0, Math.PI * 0.5, 1, 1, 1);

      // Reclined slatted backrest: lower rail, 7 carved slats w/ lancet crests, top rail
      const rec = -0.13;
      const zAt = (y) => -0.283 + (y - 0.555) * Math.tan(rec);
      g.addRotBoxBevel(0, 0.555, -0.283, 2.235, 0.085, 0.072, 0.018, rec, 0, 0, 0.8);
      g.addRotBoxBevel(0, 1.175, zAt(1.175), 2.26, 0.10, 0.098, 0.022, rec, 0, 0, 0.8);
      const nSlats = 7;
      for (let i = 0; i < nSlats; i++) {
        const sx2 = -0.93 + i * 0.31;
        const sz2 = zAt(0.855);
        g.addRotBoxBevel(sx2, 0.855, sz2, 0.218, 0.575, 0.050, 0.016, rec, 0, 0, 0.8);
        // Raised lancet centre moulding on each slat
        g.addRotBoxBevel(sx2, 0.85, sz2 + 0.030, 0.108, 0.40, 0.024, 0.010, rec, 0, 0, 1);
        // Carved trefoil arch tracery cresting crowning each slat
        addGothicArchCrest(g, sx2, 1.232, zAt(1.232) - 0.012, 0.215, 0.135, 0.021, rec);
      }
      // Carved rosette bosses along the top rail between the arches
      for (let i = 0; i < 6; i++) {
        addRosetteFace(g, -0.775 + i * 0.31, 1.178, zAt(1.178) + 0.050, 0.050, 0, 6);
      }

      // Wrought-iron strap corner brackets & rivets
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 1.015, 0.472, 0.362, 0.13, 0.082, 0.020, 0.006, 1);
        g.addBoxBevel(s * 1.04, 0.506, 0.278, 0.10, 0.016, 0.16, 0.005, 1);
        g.addSphere(s * 1.015, 0.472, 0.374, 0.018, 0.018, 0.012, 6, 5);
        g.addSphere(s * 1.04, 0.516, 0.225, 0.017, 0.012, 0.017, 6, 4);
        g.addSphere(s * 1.04, 0.516, 0.332, 0.017, 0.012, 0.017, 6, 4);
        g.addRotBoxBevel(s * 1.005, 1.175, zAt(1.175) + 0.047, 0.105, 0.118, 0.018, 0.005, rec, 0, 0, 1);
        g.addSphere(s * 1.005, 1.175, zAt(1.175) + 0.058, 0.020, 0.020, 0.012, 6, 5);
        g.addRotBoxBevel(s * 0.72, 0.555, -0.246, 0.085, 0.095, 0.018, 0.005, rec, 0, 0, 1);
        g.addBoxBevel(s * (EX + 0.078), 0.065, 0.36, 0.018, 0.12, 0.105, 0.006, 1);
        g.addBoxBevel(s * (EX + 0.078), 0.065, -0.40, 0.018, 0.12, 0.085, 0.006, 1);
        g.addSphere(s * (EX + 0.088), 0.065, 0.36, 0.012, 0.02, 0.02, 6, 5);
      }

      // Resting prayer books: closed leather-bound tome + open illuminated psalter
      addPrayerBook(g, 0.56, 0.502, 0.075, 0.20, false, 0.92, 0);
      addPrayerBook(g, -0.50, 0.521, 0.085, -0.14, true, 0.95, 0);
      return g.build();
    },

    // Shattered cathedral pew: standing fractured left end-standard, splintered jagged seat planks &
    // backrest, collapsed fallen end panel, scattered plank chunks, splinters & a fallen prayer book
    pew_broken() {
      const g = new GeomBuilder();
      // 1. Left end standard still standing, knocked slightly askew
      addPewEndStandard(g, -0.93, 0.11, 0, 0, 0, 0.03, 0.07, 0.085, false);

      // 2. Broken seat remnant: 3 jagged fracture planks extruded along Z
      const seatY0 = 0.446, seatY1 = 0.502;
      const plankDefs = [
        { z: -0.188, xEnd: -0.15, drop: 0.000, seed: 1 },
        { z: -0.032, xEnd: -0.33, drop: -0.014, seed: 2 },
        { z:  0.124, xEnd: -0.06, drop: -0.032, seed: 3 }
      ];
      for (const pd of plankDefs) {
        const xL = -1.07, xB = pd.xEnd, yb = seatY0, yt = seatY1 + pd.drop;
        const j1 = (hash01(pd.seed * 3.7) - 0.5) * 0.09;
        const j2 = (hash01(pd.seed * 7.1) - 0.5) * 0.08;
        const prof = [
          [xL, yb], [xB - 0.10 + j1, yb], [xB - 0.015, yb + 0.012], [xB + 0.080 + j2, (yb + yt) * 0.5],
          [xB - 0.005 + j1, yt - 0.009], [xB - 0.12, yt], [xL, yt]
        ];
        addPrism(g, prof, 'z', pd.z - 0.074, pd.z + 0.074, 0.8);
      }
      // Remaining support rails & a broken splayed leg under the remnant
      g.addBoxBevel(-0.66, 0.405, 0.13, 0.82, 0.070, 0.085, 0.015, 0.8);
      g.addBoxBevel(-0.66, 0.405, -0.16, 0.82, 0.070, 0.085, 0.015, 0.8);
      g.addBoxBevel(-0.66, 0.16, -0.05, 0.86, 0.07, 0.10, 0.016, 0.8);
      g.addRotBoxBevel(-0.28, 0.21, 0.20, 0.10, 0.42, 0.09, 0.016, 0.1, 0.1, 0.35, 1);

      // 3. Remaining backrest: jagged rails, leaning slats & broken half-slats
      const rec = -0.13;
      const zAt = (y) => -0.283 + (y - 0.555) * Math.tan(rec);
      // Lower rail: jagged left fragment
      let s0 = g.vertCount();
      addPrism(g, [[-1.06, -0.043], [-0.36, -0.043], [-0.30, -0.022], [-0.35, -0.004], [-0.25, 0.008], [-0.33, 0.026], [-0.43, 0.043], [-1.06, 0.043]], 'z', -0.038, 0.038, 0.8);
      g.transformSince(s0, 0, 0.555, -0.283, rec, 0, 0, 1, 1, 1);
      // Top rail: jagged left fragment
      s0 = g.vertCount();
      addPrism(g, [[-1.06, -0.05], [-0.68, -0.05], [-0.61, -0.026], [-0.68, -0.008], [-0.57, 0.01], [-0.67, 0.028], [-0.77, 0.05], [-1.06, 0.05]], 'z', -0.049, 0.049, 0.8);
      g.transformSince(s0, 0, 1.178, zAt(1.178), rec, 0, 0, 1, 1, 1);
      // Slat A (mostly intact, knocked crooked)
      s0 = g.vertCount();
      addPrism(g, [[-0.105, -0.285], [0.105, -0.285], [0.105, 0.225], [0.070, 0.285], [-0.070, 0.285], [-0.105, 0.225]], 'z', -0.025, 0.025, 0.8);
      g.transformSince(s0, -0.90, 0.855, zAt(0.855), rec, 0.06, 0.075, 1, 1, 1);
      // Slat B (jagged snapped stub leaning outward)
      s0 = g.vertCount();
      addPrism(g, [[-0.105, -0.16], [0.105, -0.15], [0.10, 0.09], [0.035, 0.17], [-0.02, 0.055], [-0.06, 0.135], [-0.105, 0.04]], 'z', -0.025, 0.025, 0.8);
      g.transformSince(s0, -0.585, 0.74, zAt(0.74), rec, -0.10, -0.16, 1, 1, 1);
      // Slat C (short splintered bottom stub)
      s0 = g.vertCount();
      addPrism(g, [[-0.105, -0.115], [0.105, -0.115], [0.08, 0.03], [0.03, 0.11], [-0.02, 0.0], [-0.07, 0.09], [-0.105, 0.0]], 'z', -0.025, 0.025, 0.8);
      g.transformSince(s0, -0.275, 0.59, zAt(0.59), rec, 0.08, 0.14, 1, 1, 1);
      // Toppled top-rail fragment leaning on the fallen panel
      s0 = g.vertCount();
      addPrism(g, [[-0.34, -0.05], [0.34, -0.05], [0.385, -0.012], [0.31, 0.012], [0.36, 0.05], [-0.34, 0.05]], 'z', -0.05, 0.05, 0.8);
      g.transformSince(s0, 0.42, 0.30, 0.06, 0.18, 0.55, -0.32, 1, 1, 1);

      // 4. Collapsed right end standard lying shattered on the ground
      addPewEndStandard(g, 0, 0.11, 0.24, 0.47, 0.30, -1.45, -0.90, 0.0, true);
      // Collapsed long front plank with jagged ends draped across the wreckage
      s0 = g.vertCount();
      addPrism(g, [[-0.62, -0.028], [0.46, -0.028], [0.62, 0.0], [0.48, 0.028], [-0.62, 0.028]], 'z', -0.082, 0.082, 0.8);
      g.transformSince(s0, 0.40, 0.095, 0.40, 0.05, 0.36, 0.075, 1, 1, 1);

      // 5. Scattered broken plank chunks resting on the ground
      const chunks = [
        [0.66, 0.048, 0.56, 0.55, 0.40, 0.025, 0.24],
        [-0.52, 0.045, 0.58, -0.72, 0.34, 0.20, 0.20],
        [0.00, 0.050, -0.36, 0.25, 0.44, 0.022, 0.24],
        [1.05, 0.050, -0.32, 1.15, 0.36, 0.15, 0.21],
        [-0.98, 0.036, 0.52, 0.30, 0.26, 0.018, 0.18]
      ];
      for (let ci = 0; ci < chunks.length; ci++) {
        const [cx, cy, cz, ry, w, h, d] = chunks[ci];
        s0 = g.vertCount();
        const w2 = w * 0.5, h2 = h * 0.5;
        addPrism(g, [
          [-w2, -h2], [w2 * 0.78, -h2], [w2, -h2 * 0.2], [w2 * 0.72, h2], [w2 * 0.1, h2 * 0.82],
          [-w2 * 0.35, h2], [-w2 * 0.82, h2 * 0.3], [-w2, -h2 * 0.3]
        ], 'z', -d * 0.5, d * 0.5, 0.8);
        g.transformSince(s0, cx, cy, cz, 0, ry, (hash01(ci * 4.7 + 1.3) - 0.5) * 0.16, 1, 1, 1);
      }

      // 6. 30 jagged timber splinters & shards scattered around ground contact y = 0
      for (let i = 0; i < 30; i++) {
        const h1 = hash01(i * 5.3 + 1.7), h2 = hash01(i * 9.1 + 4.2), h3 = hash01(i * 3.7 + 8.8), h4 = hash01(i * 7.7 + 2.1);
        const px = -1.14 + h1 * 2.34;
        const pz = -0.50 + h2 * 1.06;
        const len = 0.13 + h3 * 0.36;
        const w = 0.013 + h4 * 0.026;
        addSplinter(g, px, w * 0.86, pz, h2 * 6.283, (h1 - 0.5) * 0.24, len, w, i + 1);
      }

      // 7. Dropped iron bracket & fallen prayer books
      g.addRotBoxBevel(0.82, 0.030, 0.10, 0.20, 0.045, 0.075, 0.010, 0.04, 0.9, 0.06, 1);
      g.addRotBoxBevel(-0.34, 0.028, -0.42, 0.16, 0.04, 0.06, 0.008, -0.03, 0.4, -0.08, 1);
      addPrayerBook(g, 0.16, 0.004, 0.54, -0.55, false, 0.90, 0);
      addPrayerBook(g, -0.72, 0.523, 0.09, 0.12, true, 0.90, 0);

      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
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

    // Heaped glowing ember & coal cluster for inside the forge firebox: bumpy ember bed, 14 overlapping
    // irregular coal lump mounds in 3 tiers + charred log ends (strictly y >= 0, compact firebox footprint)
    forge_coals() {
      const g = new GeomBuilder();
      // Irregular bumpy ember bed under-layer (soft embers glowing between the coal lumps)
      g.addLoft([
        { y: 0.00, rx: 0.45, rz: 0.29, mod: (a) => 1.0 + Math.sin(a * 7) * 0.06 + Math.cos(a * 13 + 0.6) * 0.03 },
        { y: 0.055, rx: 0.43, rz: 0.275, mod: (a) => 1.0 + Math.cos(a * 6 + 0.4) * 0.07 + Math.sin(a * 11) * 0.035 },
        { y: 0.12, rx: 0.36, rz: 0.23, mod: (a) => 1.0 + Math.sin(a * 5 + 1.1) * 0.08 },
        { y: 0.17, rx: 0.22, rz: 0.14, mod: (a) => 1.0 + Math.cos(a * 4 + 0.3) * 0.08 }
      ], 30, 1.0, { capBot: true, capTop: true });

      // 14 overlapping irregular coal mounds heaped in 3 tiers
      const lumps = [
        [ 0.000, 0.085,  0.000, 0.135, 0.085, 0.105, 11],
        [ 0.225, 0.075,  0.060, 0.115, 0.078, 0.095, 23],
        [-0.215, 0.078,  0.055, 0.120, 0.080, 0.092, 37],
        [ 0.090, 0.076, -0.175, 0.118, 0.076, 0.088, 41],
        [-0.115, 0.078, -0.170, 0.122, 0.080, 0.088, 53],
        [ 0.180, 0.070, -0.095, 0.100, 0.072, 0.086, 67],
        [-0.185, 0.065, -0.075, 0.105, 0.070, 0.084, 79],
        [-0.265, 0.062,  0.145, 0.085, 0.062, 0.078, 83],
        [ 0.270, 0.060,  0.150, 0.082, 0.060, 0.074, 97],
        // mid tier
        [-0.045, 0.155,  0.070, 0.112, 0.080, 0.092, 101],
        [ 0.130, 0.140, -0.045, 0.105, 0.076, 0.086, 113],
        [-0.135, 0.135, -0.070, 0.100, 0.074, 0.084, 127],
        // crown
        [ 0.015, 0.205, -0.010, 0.105, 0.082, 0.086, 139],
        [ 0.060, 0.165,  0.135, 0.078, 0.060, 0.070, 149]
      ];
      for (const [lx, ly, lz, rx, ry, rz, seed] of lumps) {
        g.addDisplacedRock(lx, ly, lz, rx, ry, rz, 12, 8, seed, 0.36, true);
      }
      // 10 smaller glowing ember shards wedged into crevices between the lumps
      const embers = [
        [-0.31, 0.075, -0.02, 0.052, 0.046, 0.048, 201],
        [ 0.33, 0.070, -0.04, 0.048, 0.042, 0.045, 211],
        [ 0.02, 0.070,  0.22, 0.056, 0.044, 0.046, 223],
        [-0.04, 0.072, -0.25, 0.050, 0.042, 0.044, 233],
        [ 0.20, 0.135,  0.12, 0.050, 0.046, 0.046, 241],
        [-0.20, 0.130,  0.10, 0.048, 0.046, 0.044, 251],
        [-0.07, 0.185, -0.12, 0.052, 0.048, 0.046, 263],
        [ 0.17, 0.195, -0.03, 0.046, 0.046, 0.044, 271],
        [-0.15, 0.200,  0.01, 0.046, 0.048, 0.042, 281],
        [ 0.03, 0.265,  0.055, 0.054, 0.048, 0.046, 293]
      ];
      for (const [ex, ey, ez, rx, ry, rz, seed] of embers) {
        g.addDisplacedRock(ex, ey, ez, rx, ry, rz, 10, 7, seed, 0.50, true);
      }
      // Charred log ends poking out of the coal heap with cracked glowing end-knobs
      const logs = [
        // [x0,y0,z0, x1,y1,z1, r0, r1]
        [-0.32, 0.070, -0.08, -0.42, 0.150,  0.09, 0.050, 0.042],
        [ 0.30, 0.068, -0.13,  0.41, 0.140,  0.015, 0.046, 0.038],
        [ 0.05, 0.080, -0.22, -0.03, 0.195, -0.255, 0.052, 0.040],
        [-0.13, 0.068,  0.18, -0.23, 0.135,  0.255, 0.042, 0.032],
        [ 0.17, 0.072,  0.16,  0.27, 0.155,  0.235, 0.044, 0.034],
        [-0.02, 0.100,  0.02,  0.02, 0.240, -0.20, 0.040, 0.030]
      ];
      for (let li = 0; li < logs.length; li++) {
        const [x0, y0, z0, x1, y1, z1, r0, r1] = logs[li];
        const mx = (x0 + x1) * 0.5 + (hash01(li * 3.1) - 0.5) * 0.06;
        const my = (y0 + y1) * 0.5 + 0.035;
        const mz = (z0 + z1) * 0.5 + (hash01(li * 5.7) - 0.5) * 0.05;
        g.addTube([
          [x0, y0, z0, r0 * 0.92],
          [mx, my, mz, r0 * 1.04],
          [x1, y1, z1, r1]
        ], 12, true, true);
        // Charred cracked end knob + glowing split core
        g.addDisplacedRock(x1, y1, z1, r1 * 1.18, r1 * 1.12, r1 * 1.18, 10, 7, 330 + li * 7, 0.32, false);
        g.addSphere(x1 + (x1 - x0) * 0.16, y1 + 0.004, z1 + (z1 - z0) * 0.16, r1 * 0.62, r1 * 0.58, r1 * 0.62, 11, 7);
        // Two split splinters at the charred tip
        for (const s of [-1, 1]) {
          g.addTube([
            [x1 * 0.86, y1 * 0.88, z1 * 0.86, r1 * 0.34],
            [x1 + (x1 - x0) * 0.24 - (z1 - z0) * 0.3 * s, y1 + 0.02 * s, z1 + (z1 - z0) * 0.24 + (x1 - x0) * 0.3 * s, 0.006]
          ], 5, true, true);
        }
      }
      // Guarantee zero vertices dip below y = 0.0 and keep strictly inside the firebox footprint
      for (let k = 0; k < g.pos.length; k += 3) {
        if (g.pos[k] < -0.455) g.pos[k] = -0.455;
        if (g.pos[k] >  0.455) g.pos[k] =  0.455;
        if (g.pos[k + 2] < -0.295) g.pos[k + 2] = -0.295;
        if (g.pos[k + 2] >  0.295) g.pos[k + 2] =  0.295;
        if (g.pos[k + 1] < 0.0) g.pos[k + 1] = 0.0;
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

    // D2R Rogue Encampment two-wheeled supply hand cart: planked bed with slatted side walls,
    // heavy 12-spoke iron-tyred wheels, rest prop legs, long pull shafts + laden cargo
    cart() {
      const g = new GeomBuilder();
      // ---- Axle beam, iron caps, undercarriage rails & bolsters ----
      g.addRotBoxBevel(0, 0.56, -0.10, 1.92, 0.125, 0.125, 0.024, 0, 0, 0, 1);
      for (const s of [-1, 1]) {
        const cap = g.vertCount();
        g.addCylinder(0, 0, 0, 0.082, 0.082, 0.05, 14, true);
        g.transformSince(cap, s * 0.975, 0.56, -0.10, 0, 0, Math.PI * 0.5, 1, 1, 1);
        g.addBoxBevel(s * 0.555, 0.56, -0.10, 0.085, 0.155, 0.155, 0.02, 1);
        g.addRotBoxBevel(s * 0.60, 0.675, -0.02, 0.105, 0.10, 2.18, 0.018, 0, 0, 0, 0.8);
        g.addBoxBevel(s * 0.60, 0.70, -0.10, 0.14, 0.12, 0.24, 0.02, 1);
        g.addBoxBevel(s * 0.60, 0.70, 0.84, 0.13, 0.11, 0.20, 0.02, 1);
      }
      g.addBoxBevel(0, 0.655, 0.0, 0.10, 0.09, 2.06, 0.016, 0.8);

      // ---- Heavy 12-spoke wheels (radius 0.56, tyres touch y = 0 exactly) ----
      addSpokedWheel(g,  0.92, 0.56, -0.10, 0.56, 0.095, 12, 0.135);
      addSpokedWheel(g, -0.92, 0.56, -0.10, 0.56, 0.095, 12, 0.135);

      // ---- Planked bed (5 beveled boards, top y = 0.80) ----
      const bedX = [-0.60, -0.30, 0.0, 0.30, 0.60];
      for (let i = 0; i < 5; i++) {
        g.addBoxBevel(bedX[i], 0.775, 0.01, 0.292, 0.050, 2.24, 0.013, 0.8);
        for (const nz of [-0.95, -0.32, 0.32, 0.95]) g.addSphere(bedX[i] + 0.085, 0.801, nz, 0.015, 0.009, 0.015, 6, 4);
      }
      // Bed floor cross battens under the planks
      for (const bz of [-1.02, -0.34, 0.34, 1.02]) g.addBoxBevel(0, 0.71, bz, 1.58, 0.06, 0.085, 0.014, 0.8);

      // ---- Slatted side walls with staked standards & knobs ----
      for (const s of [-1, 1]) {
        for (const sy of [0.955, 1.115, 1.275]) {
          g.addBoxBevel(s * 0.78, sy, 0.0, 0.046, 0.11, 2.18, 0.014, 0.8);
        }
        // top rail
        g.addBoxBevel(s * 0.78, 1.395, 0.0, 0.065, 0.075, 2.24, 0.018, 0.8);
        for (const pz of [-1.01, -0.34, 0.34, 1.01]) {
          g.addBoxBevel(s * 0.795, 1.07, pz, 0.078, 0.66, 0.085, 0.016, 0.8);
          g.addSphere(s * 0.795, 1.425, pz, 0.052, 0.06, 0.056, 10, 7);
        }
        // Iron strap brackets on the side slats
        for (const pz of [-0.68, 0.0, 0.68]) g.addBoxBevel(s * 0.808, 1.115, pz, 0.018, 0.46, 0.070, 0.006, 1);
      }
      // Rear tailgate slats (facing -Z) & front headboard slats (facing +Z)
      for (const sy of [0.955, 1.115, 1.275, 1.395]) g.addBoxBevel(0, sy, -1.10, 1.60, 0.105, 0.05, 0.015, 0.8);
      for (const rx2 of [-0.70, -0.24, 0.24, 0.70]) g.addBoxBevel(rx2, 1.10, -1.115, 0.085, 0.66, 0.065, 0.014, 0.8);
      for (const sy of [0.98, 1.16, 1.34]) g.addBoxBevel(0, sy, 1.10, 1.60, 0.12, 0.05, 0.015, 0.8);

      // ---- Resting prop legs (footed on y = 0) + cross brace ----
      for (const s of [-1, 1]) {
        g.addTube([[s * 0.50, 0.72, 0.78, 0.046], [s * 0.52, 0.40, 0.87, 0.043], [s * 0.55, 0.045, 0.97, 0.048]], 10, true, true);
        g.addBoxBevel(s * 0.55, 0.025, 0.975, 0.16, 0.05, 0.16, 0.015, 1);
      }
      g.addRotBoxBevel(0, 0.34, 0.875, 1.06, 0.065, 0.065, 0.016, 0, 0, 0, 1);

      // ---- Long pull shafts, crossbar grip & iron hitch ferrules ----
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.46, 0.60, 1.06, 0.052],
          [s * 0.47, 0.60, 1.55, 0.049],
          [s * 0.50, 0.66, 2.02, 0.048],
          [s * 0.53, 0.72, 2.30, 0.052]
        ], 10, true, true);
        // iron ferrule bands
        g.addSphere(s * 0.465, 0.60, 1.28, 0.062, 0.062, 0.040, 10, 6);
        g.addSphere(s * 0.515, 0.70, 2.20, 0.060, 0.060, 0.040, 10, 6);
      }
      g.addRotBoxBevel(0, 0.72, 2.30, 1.20, 0.075, 0.075, 0.02, 0, 0, 0, 1);
      // leather-wrapped hand grip
      const grip = g.vertCount();
      g.addCylinder(0, 0, 0, 0.052, 0.052, 0.42, 14, true);
      g.transformSince(grip, 0, 0.72, 2.30, 0, 0, Math.PI * 0.5, 1, 1, 1);
      for (const gx of [-0.18, -0.06, 0.06, 0.18]) g.addSphere(gx, 0.72, 2.30, 0.015, 0.060, 0.060, 8, 5);

      // ---- Cargo on the planked bed (top y = 0.80) ----
      // Lying heavy barrel with 4 iron hoops, axis along X, resting on the floor planks
      const bar = g.vertCount();
      g.addLathe([
        [0.012, -0.48], [0.30, -0.48], [0.355, -0.24], [0.38, 0.0], [0.355, 0.24], [0.30, 0.48], [0.012, 0.48]
      ], 26, 1);
      for (const hy of [-0.33, -0.11, 0.11, 0.33]) {
        const hrad = 0.38 - 0.08 * Math.pow(hy / 0.48, 2) + 0.011;
        g.addCylinder(0, hy, 0, hrad, hrad, 0.045, 26, false);
        addRing(g, 0, hy - 0.022, 0, hrad, 0.010, 26, 6);
        addRing(g, 0, hy + 0.022, 0, hrad, 0.010, 26, 6);
      }
      g.addCylinder(0, 0.10, 0, 0.040, 0.036, 0.05, 10, true);
      g.transformSince(bar, 0, 1.18, -0.30, 0, 0, Math.PI * 0.5, 1, 1, 1);

      // Framed cargo crates & burlap sacks
      addCrateCargo(g, 0.42, 0.80, 0.46, 0.54, 0.16);
      addCrateCargo(g, -0.38, 0.80, 0.56, 0.46, -0.14);
      addSack(g, 0.14, 1.485, 0.42, 0.27, 0.17, 0.22, 7, 0.85);
      addSack(g, -0.30, 0.965, 0.90, 0.25, 0.20, 0.20, 3, 0.35);
      addSack(g, 0.32, 0.945, -0.97, 0.22, 0.18, 0.19, 5, -0.30);
      // Coiled hemp rope hung on rear standard
      for (const ry2 of [0, 1]) {
        const rc = g.vertCount();
        g.addTorus(0, 0, 0, 0.125 - ry2 * 0.018, 0.026, 20, 7);
        g.transformSince(rc, -0.835, 1.11, -0.99 - ry2 * 0.045, 0, Math.PI * 0.5, 0.1, 1, 1, 1);
      }
      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
      return g.build();
    },

    // D2R Rogue Encampment merchant supply wagon: planked timber bed, slatted paneled sides, 4 heavy
    // iron-tyred spoked wheels (12/10 spokes), heavy axles, front hitch shafts, curved wooden canopy
    // ribs draped with a sculpted tattered canvas tarpaulin, nestled cargo inside & strapped roof goods
    wooden_wagon() {
      const g = new GeomBuilder();
      // ---- Heavy axles, iron caps, straps & bolsters ----
      const axles = [
        { z: 1.18, y: 0.46, half: 1.04, cap: 0.075 },
        { z: -1.04, y: 0.58, half: 1.08, cap: 0.085 }
      ];
      for (const ax of axles) {
        g.addRotBoxBevel(0, ax.y, ax.z, ax.half * 2, 0.13, 0.13, 0.024, 0, 0, 0, 1);
        for (const s of [-1, 1]) {
          const cap = g.vertCount();
          g.addCylinder(0, 0, 0, ax.cap, ax.cap, 0.055, 14, true);
          g.transformSince(cap, s * (ax.half + 0.012), ax.y, ax.z, 0, 0, Math.PI * 0.5, 1, 1, 1);
          const pin = g.vertCount();
          g.addCylinder(0, 0, 0, 0.022, 0.016, 0.15, 8, true);
          g.transformSince(pin, s * (ax.half + 0.035), ax.y + 0.06, ax.z, 0, 0, 0, 1, 1, 1);
          g.addBoxBevel(s * 0.60, ax.y, ax.z, 0.085, 0.16, 0.16, 0.02, 1);
        }
      }

      // ---- Four heavy multi-spoked wheels (rear 12-spoke 0.58, front 10-spoke 0.46) ----
      for (const s of [-0.98, 0.98]) {
        addSpokedWheel(g, s, 0.58, -1.04, 0.58, 0.100, 12, 0.135);
        addSpokedWheel(g, s, 0.46, 1.18, 0.46, 0.090, 10, 0.120);
      }

      // ---- Reach beam, bolsters & front hitch shafts (+Z) ----
      g.addBoxBevel(0, 0.50, 0.06, 0.16, 0.13, 2.50, 0.025, 1);
      g.addBoxBevel(0, 0.655, 1.18, 1.70, 0.12, 0.17, 0.022, 0.8);
      g.addBoxBevel(0, 0.715, -1.04, 1.76, 0.12, 0.17, 0.022, 0.8);
      g.addBoxBevel(0, 0.66, 0.62, 1.62, 0.09, 0.12, 0.02, 0.8);
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.43, 0.50, 1.22, 0.056],
          [s * 0.44, 0.48, 1.74, 0.052],
          [s * 0.46, 0.55, 2.14, 0.050],
          [s * 0.47, 0.58, 2.44, 0.054]
        ], 10, true, true);
        // iron shaft ferrules & side evener hooks
        g.addSphere(s * 0.44, 0.48, 1.48, 0.066, 0.066, 0.036, 10, 6);
        g.addSphere(s * 0.46, 0.54, 2.10, 0.064, 0.064, 0.036, 10, 6);
      }
      // Double-tree hitch crossbar at z = 2.32, iron hitch ring & leather wraps
      g.addRotBoxBevel(0, 0.575, 2.32, 1.22, 0.08, 0.085, 0.022, 0, 0, 0, 1);
      g.addTorus(0, 0.575, 2.375, 0.085, 0.020, 18, 8);
      for (const gx of [-0.30, -0.10, 0.10, 0.30]) {
        const wrap = g.vertCount();
        g.addCylinder(0, 0, 0, 0.055, 0.055, 0.065, 12, true);
        g.transformSince(wrap, gx, 0.575, 2.32, 0, 0, Math.PI * 0.5, 1, 1, 1);
      }
      for (const s of [-1, 1]) g.addSphere(s * 0.455, 0.58, 2.47, 0.03, 0.06, 0.06, 8, 6);

      // ---- Planked timber bed (5 beveled floor boards, top y = 0.80) ----
      const floorX = [-0.66, -0.33, 0.0, 0.33, 0.66];
      for (let i = 0; i < 5; i++) {
        g.addBoxBevel(floorX[i], 0.772, 0.0, 0.322, 0.056, 3.04, 0.014, 0.75);
      }
      for (const bz of [-1.40, -0.70, 0.0, 0.70, 1.40]) g.addBoxBevel(0, 0.70, bz, 1.72, 0.07, 0.10, 0.014, 0.8);
      for (const s of [-0.72, 0.0, 0.72]) g.addBoxBevel(s, 0.645, 0.0, 0.11, 0.09, 3.02, 0.015, 0.8);

      // ---- Paneled side walls, upper slat rails & framing posts ----
      for (const s of [-0.80, 0.80]) {
        // Lower paneled plank wall (two rails)
        g.addBoxBevel(s, 0.925, 0.0, 0.055, 0.215, 2.96, 0.016, 0.8);
        g.addBoxBevel(s, 1.11, 0.0, 0.055, 0.12, 2.96, 0.016, 0.8);
        // Upper open slat rails
        g.addBoxBevel(s, 1.285, 0.0, 0.048, 0.115, 2.96, 0.014, 0.8);
        g.addBoxBevel(s, 1.455, 0.0, 0.048, 0.115, 2.96, 0.014, 0.8);
        // Top canopy rail
        g.addBoxBevel(s, 1.685, 0.0, 0.085, 0.095, 3.04, 0.02, 0.8);
        // Main framing posts (rising to canopy rail with carved knobs)
        for (const pz of [-1.43, -0.47, 0.48, 1.42]) {
          g.addBoxBevel(s * 0.835, 1.22, pz, 0.095, 1.00, 0.10, 0.018, 0.8);
          g.addSphere(s * 0.835, 1.745, pz, 0.058, 0.062, 0.062, 10, 7);
        }
        // Intermediate vertical slats
        for (const pz of [-0.95, 0.0, 0.95]) {
          g.addBoxBevel(s * 0.80, 1.37, pz, 0.052, 0.60, 0.065, 0.014, 0.8);
        }
        // Forged iron strap brackets along the wall
        for (const pz of [-1.20, -0.72, 0.24, 0.72, 1.20]) {
          g.addBoxBevel(s * 0.83, 1.11, pz, 0.02, 0.13, 0.075, 0.006, 1);
        }
      }

      // ---- Rear headboard & front tailgate (planked with beveled caps) ----
      // Rear tall paneled headboard at z = -1.50
      for (let i = -1; i <= 1; i++) {
        g.addBoxBevel(i * 0.525, 1.09, -1.50, 0.515, 0.66, 0.075, 0.018, 0.8);
      }
      g.addBoxBevel(0, 1.435, -1.50, 1.66, 0.10, 0.115, 0.022, 0.8);
      g.addBoxBevel(0, 1.505, -1.50, 1.54, 0.06, 0.14, 0.022, 0.8);
      for (const s of [-0.75, 0.75]) g.addBoxBevel(s, 1.12, -1.535, 0.09, 0.76, 0.05, 0.015, 1);
      // Front tailgate: 3 horizontal boards + top cap at z = +1.50
      for (const sy of [0.845, 1.005, 1.165]) g.addBoxBevel(0, sy, 1.50, 1.60, 0.142, 0.055, 0.015, 0.8);
      g.addBoxBevel(0, 1.255, 1.50, 1.68, 0.085, 0.095, 0.02, 0.8);
      for (const s of [-0.74, 0.74]) g.addBoxBevel(s, 1.05, 1.535, 0.085, 0.62, 0.05, 0.014, 1);
      // Iron corner brackets on the box corners
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        g.addBoxBevel(sx * 0.845, 1.27, sz * 1.485, 0.03, 0.96, 0.09, 0.008, 1);
        g.addBoxBevel(sx * 0.835, 1.70, sz * 1.45, 0.12, 0.035, 0.13, 0.008, 1);
      }

      // ---- Curved wooden canopy ribs (5 arched hoops), ridge pole & stringers ----
      const hoopZ = [-1.42, -0.68, 0.06, 0.80, 1.44];
      for (const hz of hoopZ) {
        const hoop = [];
        for (let i = 0; i <= 18; i++) {
          const a = (i / 18) * Math.PI;
          hoop.push([Math.cos(a) * 0.855, 1.71 + Math.sin(a) * 0.735, hz, 0.046]);
        }
        g.addTube(hoop, 10, true, true);
        // Iron hoop shoes pinned to the top rails
        for (const s of [-1, 1]) {
          g.addRotBoxBevel(s * 0.855, 1.715, hz, 0.10, 0.10, 0.13, 0.02, 0, 0, 0, 1);
        }
      }
      // Longitudinal stringers: ridge pole + twin shoulder purlins
      g.addTube([[0, 2.455, -1.48, 0.040], [0, 2.47, -0.4, 0.040], [0, 2.47, 0.6, 0.040], [0, 2.455, 1.50, 0.040]], 8, true, true);
      for (const s of [-1, 1]) {
        g.addTube([[s * 0.60, 2.235, -1.46, 0.034], [s * 0.60, 2.25, 0.0, 0.034], [s * 0.60, 2.235, 1.48, 0.034]], 8, true, true);
      }

      // ---- Sculpted tattered canvas tarpaulin draped over the hoops ----
      // main draped canopy cloth with sag between hoops, ripples & ragged hanging side hems
      g.addCurvedShell(28, 34, (u, v) => {
        const z = -1.47 + u * 2.90;
        const bay = Math.abs(Math.sin(u * 4.0 * Math.PI));
        const sag = 0.052 * Math.pow(bay, 1.15);
        const ripple = Math.sin(u * 25 + v * 9) * 0.010 + Math.cos(u * 17 - v * 13) * 0.008 + Math.sin(v * 19 + u * 7) * 0.006;
        const rx = 0.895 - sag * 0.55 + ripple;
        const ry = 0.775 - sag + ripple * 0.55;
        const a = v * Math.PI;
        // hanging tattered side hems (uneven along Z)
        const hemL = 0.05 + 0.34 * Math.pow(Math.max(0, Math.sin(u * 15.0 + 0.5)), 2.4) + 0.09 * Math.pow(Math.max(0, Math.sin(u * 33.0 + 1.7)), 3.0);
        const hemR = 0.05 + 0.32 * Math.pow(Math.max(0, Math.sin(u * 13.0 + 2.3)), 2.4) + 0.10 * Math.pow(Math.max(0, Math.sin(u * 29.0 + 0.4)), 3.0);
        const drop = hemL * Math.pow(Math.max(0, 1 - v / 0.085), 1.6) + hemR * Math.pow(Math.max(0, (v - 0.915) / 0.085), 1.6);
        const flare = drop * 0.10 + Math.sin(u * 41 + v * 3) * 0.018;
        return [
          Math.cos(a) * (rx + flare),
          1.705 + Math.sin(a) * ry - drop,
          z + Math.sin(a * 2) * 0.012 + ripple * 0.6
        ];
      }, 0.038, 1.5);

      // Rear tattered curtain flap hanging from the back hoop
      g.addCurvedShell(14, 14, (u, v) => {
        const a = u * Math.PI;
        const len = 0.30 + 0.38 * Math.pow(Math.max(0, Math.sin(u * Math.PI * 3.4 + 0.4)), 2.2) + 0.09 * Math.pow(Math.max(0, Math.sin(u * Math.PI * 8.0 + 1.2)), 3.0);
        const sway = Math.sin(u * 11 + v * 4) * 0.025 * v;
        return [
          Math.cos(a) * (0.895 - v * 0.02 + sway * 0.4),
          1.71 + Math.sin(a) * 0.765 - Math.pow(v, 0.92) * len - v * 0.10 * Math.abs(Math.cos(a)),
          -1.485 - v * 0.035 - 0.06 * Math.sin(a) * v + sway
        ];
      }, 0.028, 1.5, true);

      // Front half-drawn tattered curtain (shorter, torn on right, tied back on left)
      g.addCurvedShell(12, 14, (u, v) => {
        const a = u * Math.PI;
        const lenBase = 0.14 + 0.26 * Math.pow(Math.max(0, Math.cos(u * Math.PI)), 1.6) + 0.12 * Math.pow(Math.max(0, Math.sin(u * Math.PI * 4.2 + 0.7)), 2.6);
        const len = lenBase * (1 - 0.55 * smooth01((u - 0.72) / 0.28)); // torn away on one side
        const sway = Math.sin(u * 13 + v * 5) * 0.028 * v;
        return [
          Math.cos(a) * (0.892 - v * 0.025 + sway * 0.4),
          1.71 + Math.sin(a) * 0.768 - Math.pow(v, 0.95) * len,
          1.47 + v * 0.05 + 0.05 * Math.sin(a) * v + sway
        ];
      }, 0.026, 1.5, false);

      // Leather tie straps & wooden peg toggles pinning the front curtain on the left
      for (const ty of [1.98, 1.78]) {
        g.addSphere(-0.875 - (1.98 - ty) * 0.03, ty, 1.52, 0.045, 0.032, 0.075, 8, 6);
      }
      g.addTube([[-0.90, 2.02, 1.515, 0.018], [-0.92, 1.90, 1.50, 0.018], [-0.90, 1.74, 1.53, 0.016]], 6, true, true);

      // ---- Cargo nestled inside the wagon bed (floor top y = 0.80) ----
      addBarrelShape(g, -0.34, 0.80, -0.64, 0.285, 0.88, 4, false, 0.35, 24);
      addBarrelShape(g, -0.35, 0.80, 0.24, 0.245, 0.68, 3, false, 1.10, 22);
      addCrateCargo(g, 0.33, 0.80, -0.78, 0.62, -0.08);
      addCrateCargo(g, 0.31, 0.80, 0.10, 0.54, 0.12);
      addCrateCargo(g, 0.30, 0.80, 0.80, 0.44, -0.18);
      addSack(g, 0.30, 1.47, -0.74, 0.27, 0.17, 0.24, 21, 0.4);
      addSack(g, -0.34, 1.60, -0.62, 0.25, 0.16, 0.23, 23, -0.5);
      addSack(g, -0.33, 0.965, 0.92, 0.26, 0.21, 0.24, 27, 0.6);

      // ---- Strapped cargo bundles riding on the tarpaulin roof ----
      addSack(g, -0.30, 2.52, -0.66, 0.36, 0.21, 0.30, 31, 0.35);
      addSack(g, 0.27, 2.50, -0.22, 0.34, 0.19, 0.28, 37, -0.30);
      addSack(g, 0.10, 2.47, 0.46, 0.33, 0.17, 0.28, 41, 1.05);
      // Rope lashings over the roof cargo anchored to the side rails
      for (const lz of [-0.66, -0.22, 0.46]) {
        const rope = [];
        for (let i = 0; i <= 12; i++) {
          const a = (i / 12) * Math.PI;
          rope.push([Math.cos(a) * (0.90 + 0.02), 1.72 + Math.sin(a) * 0.80 + Math.sin(a) * 0.10, lz, 0.024]);
        }
        g.addTube(rope, 7, true, true);
      }
      // Hanging iron lantern on the front-left corner post
      g.addRotBoxBevel(-0.88, 1.56, 1.47, 0.12, 0.035, 0.12, 0.012, 0, 0.5, 0, 1);
      g.addTube([[-0.90, 1.58, 1.49, 0.014], [-0.93, 1.48, 1.52, 0.014], [-0.93, 1.40, 1.52, 0.014]], 6, true, true);
      g.addBoxBevel(-0.93, 1.34, 1.52, 0.12, 0.14, 0.12, 0.02, 1);
      g.addCylinder(-0.93, 1.435, 1.52, 0.085, 0.025, 0.06, 8, true);

      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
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

    // Weathered carved Gothic stone obelisk shrine monument: 3-tier octagonal stepped plinth, tapered
    // piered obelisk with recessed pointed-arch niches on all 4 faces, tracery & rosettes, and an ornate
    // stone cradle with claw prongs + finial ribs cupping the floating crystal at y ~ 3.05 (ground y = 0)
    shrine() {
      const g = new GeomBuilder();
      const OCT = 0.5858;
      // ---- 3-tier octagonal stepped plinth (y = 0..0.84) ----
      addChamferTier(g, 0.00, 0.24, 0.94, 0.94, 0.94 * OCT, 0.92, 0.92, 0.92 * OCT, 0.75, true, true);
      addChamferTier(g, 0.24, 0.46, 0.81, 0.81, 0.81 * OCT, 0.795, 0.795, 0.795 * OCT, 0.75, true, true);
      addChamferTier(g, 0.46, 0.68, 0.68, 0.68, 0.68 * OCT, 0.665, 0.665, 0.665 * OCT, 0.75, true, true);
      // Moulded cap blocks transitioning into the obelisk base
      addChamferTier(g, 0.68, 0.78, 0.58, 0.58, 0.58 * 0.45, 0.56, 0.56, 0.56 * 0.45, 0.75, true, true);
      addChamferTier(g, 0.78, 0.84, 0.50, 0.50, 0.50 * 0.18, 0.50, 0.50, 0.50 * 0.18, 0.75, true, true);
      // Carved rosette medallions on each plinth tier face + corner bosses
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        addRosetteFace(g, Math.sin(a) * 0.805, 0.35, Math.cos(a) * 0.805, 0.076, a, 8);
        addRosetteFace(g, Math.sin(a) * 0.676, 0.57, Math.cos(a) * 0.676, 0.068, a, 6);
      }

      // ---- Tapered chamfered obelisk core (y = 0.84..2.48) ----
      const hwPts = [[0.84, 0.355], [1.30, 0.335], [1.66, 0.31], [2.02, 0.275], [2.36, 0.235], [2.48, 0.222]];
      const hwAt = (y) => {
        if (y <= hwPts[0][0]) return hwPts[0][1];
        for (let i = 1; i < hwPts.length; i++) {
          if (y <= hwPts[i][0]) {
            const t = (y - hwPts[i - 1][0]) / (hwPts[i][0] - hwPts[i - 1][0]);
            return hwPts[i - 1][1] + (hwPts[i][1] - hwPts[i - 1][1]) * t;
          }
        }
        return hwPts[hwPts.length - 1][1];
      };
      for (let i = 0; i < hwPts.length - 1; i++) {
        const [y0, h0] = hwPts[i], [y1, h1] = hwPts[i + 1];
        addChamferTier(g, y0, y1, h0, h0, h0 * 0.10, h1, h1, h1 * 0.10, 0.75, false, i === 0);
      }
      // Base moldings at the foot of the shaft
      addChamferTier(g, 0.84, 0.885, 0.405, 0.405, 0.405 * 0.28, 0.385, 0.385, 0.385 * 0.28, 0.75, true, false);
      addChamferTier(g, 0.885, 0.93, 0.38, 0.38, 0.38 * 0.20, 0.368, 0.368, 0.368 * 0.20, 0.75, true, false);

      // ---- 4 corner engaged shafts with base blocks, capitals & finial buds ----
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pts = [];
          for (let k = 0; k <= 8; k++) {
            const y = 0.94 + (k / 8) * 1.56;
            const rr = hwAt(y) + 0.040;
            pts.push([sx * rr, y, sz * rr, 0.072 - (k / 8) * 0.022]);
          }
          g.addTube(pts, 10, true, true);
          const b0 = hwAt(0.97) + 0.040, b1 = hwAt(2.48) + 0.040;
          g.addRotBoxBevel(sx * b0, 0.955, sz * b0, 0.155, 0.085, 0.155, 0.024, 0, Math.PI * 0.25, 0, 1);
          g.addRotBoxBevel(sx * b1, 2.455, sz * b1, 0.14, 0.085, 0.14, 0.024, 0, Math.PI * 0.25, 0, 1);
          g.addSphere(sx * b1, 2.53, sz * b1, 0.058, 0.065, 0.058, 10, 7);
        }
      }

      // ---- Recessed Gothic arch niches, tracery & rosettes on all 4 faces ----
      const facePos = (a, lat, y, out) => {
        const r = hwAt(y) + out;
        return [Math.sin(a) * r + Math.cos(a) * lat, y, Math.cos(a) * r - Math.sin(a) * lat];
      };
      const buildLancet = (a, latC, yBot, ys, wb, archR, tubeR, out, withJambs) => {
        const cc = archR - wb;
        const thetaA = Math.acos(-cc / archR);
        const path = [];
        if (withJambs) {
          const jb = Math.max(yBot, ys - 0.40);
          for (let k = 0; k <= 4; k++) {
            const yy = jb + (ys - jb) * (k / 4);
            const p = facePos(a, latC - wb, yy, out);
            path.push([p[0], p[1], p[2], tubeR]);
          }
        }
        // left arc up to apex
        for (let k = 0; k <= 10; k++) {
          const th = Math.PI + (thetaA - Math.PI) * (k / 10);
          const lat = latC + cc + archR * Math.cos(th);
          const yy = ys + archR * Math.sin(th);
          const p = facePos(a, lat, yy, out);
          path.push([p[0], p[1], p[2], tubeR]);
        }
        // right arc down from apex
        for (let k = 1; k <= 10; k++) {
          const th = (Math.PI - thetaA) * (1 - k / 10);
          const lat = latC - cc + archR * Math.cos(th);
          const yy = ys + archR * Math.sin(th);
          const p = facePos(a, lat, yy, out);
          path.push([p[0], p[1], p[2], tubeR]);
        }
        if (withJambs) {
          const jb = Math.max(yBot, ys - 0.40);
          for (let k = 1; k <= 4; k++) {
            const yy = ys + (jb - ys) * (k / 4);
            const p = facePos(a, latC + wb, yy, out);
            path.push([p[0], p[1], p[2], tubeR]);
          }
        }
        g.addTube(path, 8, true, true);
      };
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        // Tall lower lancet niche: double archivolt + engaged jamb colonnettes (real ~0.11 deep recess)
        buildLancet(a, 0, 1.05, 1.50, 0.205, 0.40, 0.030, 0.024, true);
        buildLancet(a, 0, 1.10, 1.50, 0.160, 0.36, 0.017, 0.031, false);
        // Niche sill slab & springline capitals
        {
          const ps = facePos(a, 0, 1.035, 0.010);
          g.addRotBoxBevel(ps[0], ps[1], ps[2], 0.58, 0.055, 0.11, 0.016, 0, a, 0, 1);
          for (const s of [-1, 1]) {
            const pc = facePos(a, s * 0.205, 1.50, 0.038);
            g.addRotBoxBevel(pc[0], pc[1], pc[2], 0.105, 0.065, 0.095, 0.016, 0, a, 0, 1);
            // Trefoil cusp buds on the arch haunches
            const pb = facePos(a, s * 0.135, 1.53, 0.040);
            g.addSphere(pb[0], pb[1], pb[2], 0.032, 0.032, 0.032, 8, 6);
          }
          // Carved apex finial bud
          const apexY = 1.50 + Math.sqrt(0.40 * 0.40 - 0.195 * 0.195);
          const pa = facePos(a, 0, apexY + 0.040, 0.026);
          g.addSphere(pa[0], pa[1], pa[2], 0.050, 0.060, 0.050, 10, 7);
        }
        // Inner votive rosette inside the recessed niche + slender mullion
        {
          const pr = facePos(a, 0, 1.63, 0.014);
          addRosetteFace(g, pr[0], pr[1], pr[2], 0.088, a, 8);
          const pm = facePos(a, 0, 1.30, 0.012);
          g.addTube([facePos(a, 0, 1.06, 0.010).concat([0.020]), pm.concat([0.022]), facePos(a, 0, 1.50, 0.012).concat([0.018])], 7, true, true);
        }
        // Upper tracery lancet with quatrefoil rosette
        buildLancet(a, 0, 2.0, 2.055, 0.108, 0.195, 0.020, 0.022, true);
        {
          const pr2 = facePos(a, 0, 2.105, 0.012);
          addRosetteFace(g, pr2[0], pr2[1], pr2[2], 0.050, a, 4);
          const apex2 = 2.055 + Math.sqrt(0.195 * 0.195 - (0.195 - 0.108) * (0.195 - 0.108));
          const pa2 = facePos(a, 0, apex2 + 0.032, 0.022);
          g.addSphere(pa2[0], pa2[1], pa2[2], 0.036, 0.045, 0.036, 8, 6);
        }
        // Carved trefoil boss tucked beneath the cornice
        {
          const pb2 = facePos(a, 0, 2.335, 0.020);
          addRosetteFace(g, pb2[0], pb2[1], pb2[2], 0.058, a, 6);
        }
      }

      // ---- Stepped cornice & necking (y = 2.48..2.74) ----
      addChamferTier(g, 2.48, 2.56, 0.275, 0.275, 0.275 * 0.24, 0.315, 0.315, 0.315 * 0.24, 0.75, true, true);
      addChamferTier(g, 2.56, 2.635, 0.39, 0.39, 0.39 * OCT, 0.39, 0.39, 0.39 * OCT, 0.75, true, true);
      addChamferTier(g, 2.635, 2.71, 0.43, 0.43, 0.43 * OCT, 0.325, 0.325, 0.325 * OCT, 0.75, true, true);
      // Cornice face rosettes
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        addRosetteFace(g, Math.sin(a) * 0.405, 2.60, Math.cos(a) * 0.405, 0.052, a, 6);
      }

      // ---- Ornate top stone cradle cupping the floating crystal (y = 2.70..3.20) ----
      // Goblet socket drum
      g.addLathe([
        [0.02, 2.70], [0.215, 2.70], [0.235, 2.73], [0.215, 2.77], [0.165, 2.80], [0.15, 2.87],
        [0.185, 2.915], [0.175, 2.945], [0.02, 2.90]
      ], 32, 1);
      addRing(g, 0, 2.725, 0, 0.228, 0.032, 36, 10);
      addRing(g, 0, 2.905, 0, 0.188, 0.026, 30, 9);
      // 4 grand curved stone claw prongs on the diagonals, curling up around the crystal
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5 + Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.addTube([
          [ca * 0.20, 2.72, sa * 0.20, 0.072],
          [ca * 0.31, 2.79, sa * 0.31, 0.062],
          [ca * 0.385, 2.92, sa * 0.385, 0.050],
          [ca * 0.36, 3.06, sa * 0.36, 0.036],
          [ca * 0.30, 3.15, sa * 0.30, 0.020],
          [ca * 0.255, 3.19, sa * 0.255, 0.007]
        ], 14, true, true);
        // Twin side claw spurs cradling the crystal flanks
        for (const s of [-1, 1]) {
          const a2 = a + s * 0.17;
          g.addTube([
            [ca * 0.335, 2.855, sa * 0.335, 0.038],
            [Math.cos(a2) * 0.40, 2.96, Math.sin(a2) * 0.40, 0.027],
            [Math.cos(a2) * 0.385, 3.07, Math.sin(a2) * 0.385, 0.009]
          ], 9, true, true);
        }
      }
      // 8 carved finial ribs / flame crockets rising from the cradle bowl
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        const hgt = k % 2 === 0 ? 0.28 : 0.19;
        g.addTube([
          [ca * 0.235, 2.655, sa * 0.235, 0.046],
          [ca * 0.300, 2.725, sa * 0.300, 0.040],
          [ca * 0.370, 2.73 + hgt * 0.55, sa * 0.370, 0.028],
          [ca * 0.352, 2.73 + hgt, sa * 0.352, 0.010]
        ], 9, true, true);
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

    // High-subdivision multi-lobed organic fieldstone (smooth stratified dome + nestled base stones)
    rock() {
      const g = new GeomBuilder();
      addOrganicBoulder(g, 0, 0.42, 0, 0.80, 0.54, 0.70, 13, { segs: 34, rings: 26, strataFreq: 5.6, strataAmp: 0.078, lobeAmp: 0.16, facet: 0.20 });
      addOrganicBoulder(g, -0.16, 0.79, 0.05, 0.40, 0.29, 0.37, 29, { segs: 28, rings: 20, strataFreq: 5.0, strataAmp: 0.060, lobeAmp: 0.15 });
      addOrganicBoulder(g, 0.54, 0.17, 0.30, 0.34, 0.23, 0.30, 41, { segs: 24, rings: 18, strataFreq: 4.6, strataAmp: 0.050, lobeAmp: 0.14 });
      addOrganicBoulder(g, -0.50, 0.14, -0.29, 0.30, 0.20, 0.28, 57, { segs: 24, rings: 18, strataFreq: 4.6, strataAmp: 0.050, lobeAmp: 0.14 });
      addOrganicBoulder(g, 0.15, 0.10, -0.50, 0.26, 0.17, 0.22, 63, { segs: 22, rings: 16, strataFreq: 4.2, strataAmp: 0.040, lobeAmp: 0.12 });
      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
      return g.build();
    },

    // AAA mossy riven boulder cluster: smooth rounded stratified domes, nested secondary stones & moss cushions
    moss_boulder() {
      const g = new GeomBuilder();
      // Main lobed boulder dome
      addOrganicBoulder(g, 0, 0.44, 0, 0.86, 0.62, 0.74, 71, { segs: 40, rings: 30, strataFreq: 5.8, strataAmp: 0.090, lobeAmp: 0.17 });
      // Upper stacked shoulder lobe
      addOrganicBoulder(g, 0.13, 0.92, -0.09, 0.46, 0.34, 0.42, 83, { segs: 30, rings: 22, strataFreq: 5.2, strataAmp: 0.062, lobeAmp: 0.15 });
      // Nested secondary stones nestled around the base (all seated at y >= 0)
      addOrganicBoulder(g, 0.66, 0.20, 0.30, 0.38, 0.28, 0.34, 97, { segs: 26, rings: 20, strataFreq: 4.8, strataAmp: 0.055, lobeAmp: 0.14 });
      addOrganicBoulder(g, -0.56, 0.17, -0.34, 0.34, 0.25, 0.31, 109, { segs: 26, rings: 20, strataFreq: 4.8, strataAmp: 0.055, lobeAmp: 0.14 });
      addOrganicBoulder(g, -0.34, 0.11, 0.52, 0.30, 0.19, 0.26, 121, { segs: 24, rings: 18, strataFreq: 4.4, strataAmp: 0.045, lobeAmp: 0.13 });
      addOrganicBoulder(g, 0.28, 0.09, -0.56, 0.28, 0.18, 0.24, 137, { segs: 24, rings: 18, strataFreq: 4.4, strataAmp: 0.045, lobeAmp: 0.13 });
      addOrganicBoulder(g, -0.74, 0.08, 0.10, 0.22, 0.13, 0.20, 151, { segs: 20, rings: 14, strataFreq: 4.0, strataAmp: 0.035, lobeAmp: 0.12 });
      // Lush lumpy moss cushions draped over the crown, ledges & shoulders
      addMossPad(g, 0.10, 1.19, -0.06, 0.48, 0.19, 0.40, 3);
      addMossPad(g, -0.34, 1.06, 0.16, 0.34, 0.16, 0.32, 5);
      addMossPad(g, 0.38, 1.04, 0.26, 0.30, 0.15, 0.28, 7);
      addMossPad(g, -0.10, 1.00, -0.47, 0.36, 0.15, 0.24, 13);
      addMossPad(g, 0.54, 0.73, 0.44, 0.27, 0.15, 0.25, 9);
      addMossPad(g, -0.64, 0.82, 0.20, 0.24, 0.14, 0.26, 11);
      addMossPad(g, 0.68, 0.68, 0.26, 0.22, 0.13, 0.22, 15);
      addMossPad(g, -0.50, 0.78, -0.36, 0.23, 0.13, 0.21, 17);
      addMossPad(g, 0.74, 0.36, 0.42, 0.20, 0.12, 0.18, 19);
      addMossPad(g, -0.22, 0.36, 0.66, 0.24, 0.12, 0.17, 21);
      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0) g.pos[k] = 0; }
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
        return Math.exp(-Math.pow(Math.abs(d) - 0.34, 2) * 30.0);
      };
      const glabella = (a) => Math.exp(-Math.pow(angOff(a), 2) * 58.0);
      const cheekBone = (a) => {
        const d = Math.abs(angOff(a));
        return Math.exp(-Math.pow(d - 0.72, 2) * 14.0);
      };
      const subMalar = (a) => {
        const d = Math.abs(angOff(a));
        return Math.exp(-Math.pow(d - 0.86, 2) * 18.0);
      };
      const temple = (a) => {
        const d = Math.abs(angOff(a));
        return Math.exp(-Math.pow(d - 0.95, 2) * 20.0);
      };

      // Sculpted neck with trapezius flare, sternocleidomastoid tendons, thyroid cartilage & throat hollow
      g.addLoft([
        { y: -0.028, rx: 0.068, rz: 0.064, oz: -0.002, mod: (a) => 1.0 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.08 + Math.max(0, -Math.sin(a)) * 0.05 },
        { y: -0.004, rx: 0.056, rz: 0.058, oz: 0.002,  mod: (a) => 1.0 + Math.cos(a * 2 - 0.4) * 0.035 - glabella(a) * 0.035 },
        { y: 0.022,  rx: 0.050, rz: 0.055, oz: 0.007,  mod: (a) => 1.0 + Math.exp(-Math.pow(Math.abs(angOff(a)) - 0.62, 2) * 18) * 0.075 + glabella(a) * 0.045 },
        { y: 0.048,  rx: 0.050, rz: 0.056, oz: 0.011,  mod: (a) => 1.0 + Math.exp(-Math.pow(Math.abs(angOff(a)) - 0.82, 2) * 16) * 0.06 },
        { y: 0.072,  rx: 0.051, rz: 0.055, oz: 0.013 }
      ], 28, 1, { capBot: true });

      // Twin sculpted sternocleidomastoid tendons running from mastoid behind ears to suprasternal notch
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.048, 0.078, -0.014, 0.010],
          [s * 0.040, 0.042,  0.012, 0.010],
          [s * 0.024, 0.006,  0.036, 0.009],
          [s * 0.010, -0.018, 0.046, 0.007]
        ], 6, true, true);
      }

      // High-detail 44-seg x 19-ring anatomical face & cranium (y = 0.045..0.270, ZERO dot-eye spheres!)
      g.addLoft([
        { y: 0.045, rx: 0.021, rz: 0.026, oz: 0.065, mod: (a) => 1.0 - glabella(a) * 0.08 }, // cleft chin base
        { y: 0.055, rx: 0.037, rz: 0.048, oz: 0.055, mod: (a) => 1.0 + Math.pow(front(a), 3) * 0.14 - glabella(a) * 0.055 }, // sculpted chin mental protuberance + cleft
        { y: 0.068, rx: 0.057, rz: 0.069, oz: 0.039, mod: (a) => 1.0 + Math.pow(front(a), 3) * 0.10 + Math.pow(Math.abs(Math.cos(a)), 3) * 0.10 }, // crisp mandibular jaw angles
        { y: 0.082, rx: 0.069, rz: 0.082, oz: 0.028, mod: (a) => 1.0 + glabella(a) * 0.04 - Math.exp(-Math.pow(angOff(a), 2) * 32) * 0.025 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.06 }, // chin-to-jaw & mental crease
        { y: 0.094, rx: 0.074, rz: 0.089, oz: 0.022, mod: (a) => 1.0 + Math.exp(-Math.pow(angOff(a), 2) * 20) * 0.095 - subMalar(a) * 0.04 }, // lower lip & chin junction
        { y: 0.103, rx: 0.076, rz: 0.091, oz: 0.020, mod: (a) => 1.0 + Math.exp(-Math.pow(angOff(a), 2) * 26) * 0.055 - subMalar(a) * 0.05 }, // subtle parted mouth furrow
        { y: 0.112, rx: 0.079, rz: 0.095, oz: 0.016, mod: (a) => 1.0 + Math.exp(-Math.pow(angOff(a), 2) * 22) * 0.08 - glabella(a) * 0.055 - subMalar(a) * 0.065 }, // philtrum dimple & hollowed sub-malar cheeks
        { y: 0.125, rx: 0.087, rz: 0.104, oz: 0.012, mod: (a) => 1.0 + cheekBone(a) * 0.12 - subMalar(a) * 0.035 }, // carved lower cheek sweep
        { y: 0.135, rx: 0.091, rz: 0.108, oz: 0.010, mod: (a) => 1.0 + cheekBone(a) * 0.145 - eyePit(a) * 0.06 }, // prominent zygomatic cheekbone planes
        { y: 0.145, rx: 0.090, rz: 0.108, oz: 0.007, mod: (a) => 1.0 - eyePit(a) * 0.255 + glabella(a) * 0.065 }, // deep infraorbital socket hollow
        { y: 0.156, rx: 0.090, rz: 0.109, oz: 0.006, mod: (a) => 1.0 - eyePit(a) * 0.295 + glabella(a) * 0.075 }, // deeply recessed upper orbital eye sockets!
        { y: 0.169, rx: 0.093, rz: 0.114, oz: 0.006, mod: (a) => 1.0 + Math.pow(front(a), 3) * 0.155 - glabella(a) * 0.048 - eyePit(a) * 0.035 }, // stern overhanging supraorbital brow ridge & glabella furrow
        { y: 0.182, rx: 0.091, rz: 0.112, oz: 0.002, mod: (a) => 1.0 + Math.pow(front(a), 4) * 0.055 - temple(a) * 0.045 }, // supra-brow break & temple fossa
        { y: 0.198, rx: 0.089, rz: 0.110, oz: -0.002, mod: (a) => 1.0 - temple(a) * 0.035 }, // lower forehead
        { y: 0.218, rx: 0.086, rz: 0.107, oz: -0.005, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.045 }, // upper forehead & occipital curve
        { y: 0.238, rx: 0.078, rz: 0.098, oz: -0.008 }, // parietal swell
        { y: 0.254, rx: 0.062, rz: 0.079, oz: -0.010 }, // upper cranium
        { y: 0.265, rx: 0.040, rz: 0.052, oz: -0.011 },
        { y: 0.270, rx: 0.018, rz: 0.024, oz: -0.011 }  // crown
      ], 44, 1, { capBot: true, capTop: true });

      // Sculpted facial planes: overhanging upper/lower eyelid folds, brow arches, detailed ears with helix/lobe
      for (const s of [-1, 1]) {
        // Upper eyelid fold shadowed sharply under the brow ridge
        g.addTube([
          [s * 0.014, 0.151, 0.090, 0.0036],
          [s * 0.026, 0.156, 0.095, 0.0046],
          [s * 0.039, 0.155, 0.093, 0.0044],
          [s * 0.051, 0.150, 0.085, 0.0032]
        ], 7, true, true);
        // Subtle lower eyelid / infraorbital rim catching campfire bounce light
        g.addTube([
          [s * 0.016, 0.141, 0.092, 0.0030],
          [s * 0.029, 0.138, 0.097, 0.0036],
          [s * 0.042, 0.139, 0.095, 0.0035],
          [s * 0.053, 0.142, 0.087, 0.0028]
        ], 7, true, true);
        // Sculpted stern overhanging supraorbital brow arch
        g.addTube([
          [s * 0.007, 0.165, 0.112, 0.0082],
          [s * 0.024, 0.172, 0.115, 0.0078],
          [s * 0.044, 0.174, 0.109, 0.0068],
          [s * 0.062, 0.165, 0.095, 0.0056]
        ], 7, true, true);
        // Carved cheekbone contour ridge
        g.addTube([
          [s * 0.036, 0.130, 0.101, 0.0060],
          [s * 0.062, 0.134, 0.085, 0.0072],
          [s * 0.082, 0.136, 0.052, 0.0060]
        ], 6, true, true);
        // Anatomically sculpted ear: outer helix curve, inner antihelix, tragus & lobe
        g.addTube([
          [s * 0.088, 0.156,  0.004, 0.0058],
          [s * 0.098, 0.166, -0.007, 0.0062],
          [s * 0.101, 0.150, -0.020, 0.0060],
          [s * 0.097, 0.130, -0.017, 0.0056],
          [s * 0.091, 0.118, -0.005, 0.0068] // soft earlobe
        ], 7, true, true);
        g.addTube([
          [s * 0.092, 0.152, -0.005, 0.0046],
          [s * 0.094, 0.140, -0.011, 0.0044],
          [s * 0.091, 0.128, -0.008, 0.0042]
        ], 6, true, true);
        // Backing ear shell so zero gaps appear from behind
        g.addRotBoxBevel(s * 0.092, 0.143, -0.011, 0.010, 0.042, 0.024, 0.004, -0.14, s * 0.28, -s * 0.06, 1);
      }

      // Defined straight sculpted nose bridge, rounded tip, septum & nostril alae facing +Z
      g.addTube([
        [0, 0.168, 0.104, 0.0095],
        [0, 0.156, 0.113, 0.0092],
        [0, 0.141, 0.121, 0.0100],
        [0, 0.126, 0.128, 0.0104],
        [0, 0.119, 0.129, 0.0094], // crisp tip
        [0, 0.114, 0.116, 0.0072]  // septum
      ], 10, true, true);
      for (const s of [-1, 1]) {
        // Sculpted nostril alae wings
        g.addSphere(s * 0.0105, 0.119, 0.118, 0.0082, 0.0068, 0.0092, 10, 6);
        g.addTube([
          [s * 0.009, 0.128, 0.119, 0.0055],
          [s * 0.015, 0.118, 0.116, 0.0060],
          [s * 0.012, 0.113, 0.110, 0.0040]
        ], 6, true, true);
      }

      // Parted sculpted upper lip (Cupid's bow) & fuller lower lip + philtrum pillars
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.0038, 0.113, 0.108, 0.0024],
          [s * 0.0044, 0.104, 0.110, 0.0026]
        ], 5, true, true);
      }
      g.addTube([
        [-0.025, 0.097, 0.097, 0.0036],
        [-0.011, 0.101, 0.109, 0.0050],
        [0.0,    0.100, 0.111, 0.0048],
        [0.011,  0.101, 0.109, 0.0050],
        [0.025,  0.097, 0.097, 0.0036]
      ], 7, true, true);
      g.addTube([
        [-0.022, 0.092, 0.096, 0.0034],
        [-0.009, 0.090, 0.109, 0.0054],
        [0.0,    0.089, 0.111, 0.0058],
        [0.009,  0.090, 0.109, 0.0054],
        [0.022,  0.092, 0.096, 0.0034]
      ], 7, true, true);
      // Slight sculpted jawline edge reinforcing crisp masculine/heroic silhouette
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.018, 0.056, 0.091, 0.0072],
          [s * 0.052, 0.068, 0.064, 0.0080],
          [s * 0.078, 0.096, 0.012, 0.0076]
        ], 6, true, true);
      }
      return g.build();
    },

    // Layered flowing Sorceress dark hair locks draping softly over both shoulders & framing cheekbones
    hair_sorceress() {
      const g = new GeomBuilder();
      const addLock = (pts, halfW, thick, flip) => {
        const n = pts.length - 1;
        g.addCurvedShell(n * 3, 6, (u, v) => {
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
          const taper = Math.sin(Math.min(1, v * 0.85 + 0.15) * Math.PI * 0.5) * (1.0 - Math.pow(v, 2.15) * 0.92);
          const wave = Math.sin(v * Math.PI * 2.4) * 0.005;
          const rib = Math.cos(s * Math.PI * 0.48) * thick * (0.48 + 0.52 * (1 - v)) + Math.cos(s * Math.PI * 2.0) * thick * 0.14;
          return [cx + wx * s * halfW * taper + wave, cy, cz + wz * s * halfW * taper + rib];
        }, 0, 1, flip);
      };

      // High-res sculpted scalp cap with center parting & silky strand ridges (cleanly clears head_human!)
      g.addLoft([
        { y: 0.136, rx: 0.106, rz: 0.125, oz: -0.010, mod: (a) => Math.sin(a) > 0.56 ? 0.80 : 1.0 + Math.cos(a * 14) * 0.020 },
        { y: 0.168, rx: 0.108, rz: 0.128, oz: -0.007, mod: (a) => Math.sin(a) > 0.64 ? 0.88 : 1.0 + Math.sin(a * 18) * 0.016 },
        { y: 0.194, rx: 0.108, rz: 0.129, oz: -0.004, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 6.8, 2)) * (Math.sin(a) > 0 ? 0.068 : 0.018) + Math.cos(a * 16) * 0.012 },
        { y: 0.228, rx: 0.100, rz: 0.120, oz: -0.006, mod: (a) => 1.0 - Math.exp(-Math.pow(Math.cos(a) * 7.8, 2)) * 0.048 + Math.cos(a * 14) * 0.010 },
        { y: 0.256, rx: 0.082, rz: 0.099, oz: -0.008 },
        { y: 0.276, rx: 0.056, rz: 0.068, oz: -0.010 },
        { y: 0.289, rx: 0.026, rz: 0.034, oz: -0.011 }
      ], 36, 1, { capTop: true });

      // 8 sculpted cheekbone-framing & shoulder-draping ribbon locks (4 layered per side)
      for (const s of [-1, 1]) {
        // Inner silky temple wisp grazing carved cheekbone & curling over clavicle
        addLock([
          [s * 0.020, 0.248,  0.102, 0.86, s * 0.50],
          [s * 0.072, 0.208,  0.090, 0.58, s * 0.81],
          [s * 0.102, 0.142,  0.060, 0.26, s * 0.96],
          [s * 0.108, 0.064,  0.046, 0.24, s * 0.96],
          [s * 0.112, -0.040, 0.030, 0.38, s * 0.92],
          [s * 0.120, -0.165, 0.008, 0.54, s * 0.84]
        ], 0.034, s * 0.015, s < 0);
        // Fine face-framing secondary strand tucking just inside jaw
        addLock([
          [s * 0.034, 0.236,  0.088, 0.72, s * 0.68],
          [s * 0.090, 0.178,  0.062, 0.36, s * 0.93],
          [s * 0.112, 0.092,  0.028, 0.22, s * 0.97],
          [s * 0.124, -0.026, 0.002, 0.34, s * 0.94],
          [s * 0.130, -0.150, -0.020, 0.48, s * 0.88]
        ], 0.026, s * 0.013, s < 0);
        // Mid layered cheek & jaw sweep curving naturally behind shoulder
        addLock([
          [s * 0.048, 0.242,  0.074, 0.62, s * 0.78],
          [s * 0.100, 0.172,  0.038, 0.22, s * 0.97],
          [s * 0.120, 0.074,  0.000, 0.18, s * 0.98],
          [s * 0.132, -0.052, -0.028, 0.28, s * 0.95],
          [s * 0.140, -0.184, -0.050, 0.42, s * 0.90],
          [s * 0.130, -0.278, -0.064, 0.50, s * 0.86]
        ], 0.042, s * 0.018, s < 0);
        // Outer lush back-swept side curtain lock
        addLock([
          [s * 0.066, 0.224,  0.026, 0.45, s * 0.89],
          [s * 0.112, 0.140, -0.030, 0.18, s * 0.98],
          [s * 0.130, 0.014, -0.072, 0.30, s * 0.95],
          [s * 0.146, -0.134, -0.102, 0.42, s * 0.90],
          [s * 0.154, -0.292, -0.122, 0.55, s * 0.82]
        ], 0.044, s * 0.017, s < 0);
      }

      // 9 overlapping rippled silky back hair ribbon locks cascading past shoulder blades
      for (let i = -4; i <= 4; i++) {
        const bx = i * 0.026;
        const flare = i * 0.018;
        const arch = (4 - Math.abs(i)) * 0.008;
        const drop = 0.24 + (4 - Math.abs(i)) * 0.028;
        addLock([
          [bx * 0.80, 0.232, -0.088 - arch, 0.96, -i * 0.07],
          [bx + flare * 0.32, 0.122, -0.124 - arch * 1.4, 0.96, -i * 0.09],
          [bx + flare * 0.68, -0.018, -0.136 - arch * 1.2, 0.95, -i * 0.11],
          [bx + flare * 0.96, -0.168, -0.158 - arch, 0.94, -i * 0.11],
          [bx + flare * 1.15, -drop - 0.04, -0.178 - arch * 0.6, 0.92, -i * 0.11]
        ], 0.032, -0.016, true);
      }

      // Slim recessed dark hairline contour band seated cleanly behind helm_circlet
      g.addTube([
        [-0.099, 0.188, 0.024, 0.0068],
        [-0.066, 0.198, 0.096, 0.0068],
        [0.0,    0.181, 0.117, 0.0082],
        [0.066,  0.198, 0.096, 0.0068],
        [0.099,  0.188, 0.024, 0.0068]
      ], 7, true, true);
      return g.build();
    },

    // Sculpted close-cropped Warrior hair + layered texture tufts + rugged full jaw/chin beard & mustache
    hair_warrior() {
      const g = new GeomBuilder();
      // High-detail close-cropped scalp cap cleanly clearing head_human skull & forehead
      g.addLoft([
        { y: 0.144, rx: 0.103, rz: 0.123, oz: -0.008, mod: (a) => Math.sin(a) > 0.44 ? 0.87 : 1.0 + Math.cos(a * 16) * 0.028 },
        { y: 0.176, rx: 0.105, rz: 0.125, oz: -0.006, mod: (a) => 1.0 + Math.sin(a * 18) * 0.022 },
        { y: 0.204, rx: 0.104, rz: 0.124, oz: -0.004, mod: (a) => 1.0 + Math.cos(a * 14) * 0.024 },
        { y: 0.236, rx: 0.094, rz: 0.115, oz: -0.006, mod: (a) => 1.0 + Math.sin(a * 12) * 0.022 },
        { y: 0.264, rx: 0.068, rz: 0.083, oz: -0.009 },
        { y: 0.282, rx: 0.042, rz: 0.052, oz: -0.011 },
        { y: 0.289, rx: 0.022, rz: 0.028, oz: -0.012 }
      ], 34, 1, { capTop: true });

      // 9 overlapping forward-swept textured crown locks forming rugged hairline
      for (let i = -4; i <= 4; i++) {
        const x = i * 0.020;
        const edge = Math.abs(i) / 4;
        g.addTube([
          [x * 0.85, 0.268 - edge * 0.022, -0.032, 0.014],
          [x * 0.96, 0.252 - edge * 0.022,  0.048, 0.016],
          [x * 1.04, 0.218 - edge * 0.020,  0.104 - edge * 0.044, 0.011]
        ], 7, true, true);
      }

      // Layered nape hairline locks tapering neatly down back of neck
      for (let i = -3; i <= 3; i++) {
        const x = i * 0.022;
        g.addTube([
          [x * 0.88, 0.172, -0.116, 0.014],
          [x,        0.118, -0.110, 0.012],
          [x * 0.95, 0.072, -0.092, 0.008]
        ], 6, true, true);
      }

      // Sideburns curving cleanly outside jawline into rugged beard + fierce sculpted brow tufts
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.094, 0.174, 0.028, 0.015],
          [s * 0.094, 0.122, 0.044, 0.018],
          [s * 0.078, 0.076, 0.068, 0.022],
          [s * 0.042, 0.046, 0.098, 0.023],
          [s * 0.010, 0.038, 0.106, 0.022]
        ], 8, true, true);
        // Sculpted angular dark brow ridges
        g.addTube([
          [s * 0.007, 0.168, 0.118, 0.0072],
          [s * 0.026, 0.175, 0.119, 0.0070],
          [s * 0.046, 0.176, 0.113, 0.0062],
          [s * 0.063, 0.168, 0.099, 0.0052]
        ], 6, true, true);
      }

      // Full rugged jaw/chin beard seated cleanly outside head_human chin/jaw contour (zero skin poke-through!)
      g.addLoft([
        { y: 0.008, rx: 0.028, rz: 0.034, oz: 0.072, mod: (a) => 1.0 + Math.sin(a * 11) * 0.12 },
        { y: 0.028, rx: 0.044, rz: 0.050, oz: 0.066, mod: (a) => 1.0 + Math.cos(a * 13) * 0.095 },
        { y: 0.050, rx: 0.062, rz: 0.070, oz: 0.054, mod: (a) => Math.sin(a) < -0.22 ? 0.62 : 1.0 + Math.cos(a * 12) * 0.07 },
        { y: 0.070, rx: 0.076, rz: 0.082, oz: 0.042, mod: (a) => Math.sin(a) < -0.14 ? 0.56 : 1.0 + Math.sin(a * 11) * 0.055 },
        { y: 0.090, rx: 0.086, rz: 0.084, oz: 0.038, mod: (a) => Math.sin(a) < -0.02 ? 0.40 : 1.0 + Math.cos(a * 10) * 0.042 }
      ], 28, 1, { capBot: true });

      // 7 carved overlapping hanging front beard locks with rugged tapered tips
      for (let i = -3; i <= 3; i++) {
        const x = i * 0.015;
        const centerFactor = 1.0 - Math.abs(i) / 3.8;
        g.addTube([
          [x * 1.15, 0.080, 0.106 - Math.abs(i) * 0.010, 0.0115],
          [x * 1.05, 0.042, 0.114 - Math.abs(i) * 0.012, 0.0135],
          [x * 0.90, 0.010 - centerFactor * 0.024, 0.104 - Math.abs(i) * 0.012, 0.0095],
          [x * 0.78, -0.010 - centerFactor * 0.030, 0.096 - Math.abs(i) * 0.012, 0.0042]
        ], 7, true, true);
      }

      // Full sculpted drooping mustache arching cleanly over parted lips
      for (const s of [-1, 1]) {
        g.addTube([
          [0.0,       0.109, 0.121, 0.0095],
          [s * 0.014, 0.107, 0.118, 0.0105],
          [s * 0.030, 0.098, 0.106, 0.0102],
          [s * 0.040, 0.082, 0.092, 0.0085]
        ], 7, true, true);
      }
      // Chin soul-patch tuft beneath lower lip
      g.addTube([
        [0.0, 0.085, 0.112, 0.0075],
        [0.0, 0.066, 0.115, 0.0085],
        [0.0, 0.052, 0.110, 0.0050]
      ], 6, true, true);
      return g.build();
    },

    // Layered windswept mid-length Ranger hair locks sweeping back + temple strands + tufted wolf-fur collar
    hair_ranger() {
      const g = new GeomBuilder();
      const addLock = (pts, halfW, thick, flip) => {
        const n = pts.length - 1;
        g.addCurvedShell(n * 3, 6, (u, v) => {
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
          const ridge = Math.cos(s * Math.PI * 0.48) * thick * (0.5 + 0.5 * (1 - v)) + Math.sin(s * Math.PI * 2.0) * thick * 0.15;
          return [cx + wx * s * halfW * taper, cy, cz + wz * s * halfW * taper + ridge];
        }, 0, 1, flip);
      };

      // High-detail windswept crown cap with textured swept locks (clears head_human cleanly)
      g.addLoft([
        { y: 0.136, rx: 0.106, rz: 0.127, oz: -0.012, mod: (a) => Math.sin(a) > 0.52 ? 0.82 : 1.0 + Math.sin(a * 14) * 0.040 },
        { y: 0.168, rx: 0.109, rz: 0.131, oz: -0.008, mod: (a) => Math.sin(a) > 0.62 ? 0.90 : 1.0 + Math.cos(a * 16) * 0.036 },
        { y: 0.198, rx: 0.108, rz: 0.131, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 12) * 0.040 },
        { y: 0.236, rx: 0.098, rz: 0.121, oz: -0.010, mod: (a) => 1.0 + Math.sin(a * 11) * 0.030 },
        { y: 0.264, rx: 0.072, rz: 0.090, oz: -0.015 },
        { y: 0.282, rx: 0.044, rz: 0.056, oz: -0.019 },
        { y: 0.290, rx: 0.024, rz: 0.032, oz: -0.021 }
      ], 34, 1, { capTop: true });

      // 8 swept-back windswept temple & cheek locks (4 layered per side)
      for (const s of [-1, 1]) {
        // Upper swept brow-to-temple crest lock
        addLock([
          [s * 0.024, 0.246,  0.098, 0.72, s * 0.68],
          [s * 0.088, 0.214,  0.062, 0.35, s * 0.93],
          [s * 0.116, 0.148, -0.008, 0.18, s * 0.98],
          [s * 0.120, 0.060, -0.070, 0.26, s * 0.96],
          [s * 0.106, -0.046, -0.116, 0.42, s * 0.90],
          [s * 0.092, -0.136, -0.148, 0.50, s * 0.86]
        ], 0.038, s * 0.018, s < 0);
        // Mid cheekbone-framing windswept strand
        addLock([
          [s * 0.060, 0.208,  0.070, 0.40, s * 0.92],
          [s * 0.108, 0.142,  0.026, 0.20, s * 0.98],
          [s * 0.118, 0.066, -0.020, 0.22, s * 0.97],
          [s * 0.114, -0.030, -0.056, 0.32, s * 0.94]
        ], 0.028, s * 0.014, s < 0);
        // Wispy angled temple flick
        addLock([
          [s * 0.072, 0.194,  0.044, 0.34, s * 0.94],
          [s * 0.114, 0.118, -0.022, 0.28, s * 0.96],
          [s * 0.130, 0.034, -0.078, 0.40, s * 0.91]
        ], 0.024, s * 0.012, s < 0);
        // Lower ear-tucked flared neck lock
        addLock([
          [s * 0.080, 0.172, -0.014, 0.25, s * 0.96],
          [s * 0.116, 0.086, -0.064, 0.34, s * 0.94],
          [s * 0.128, -0.018, -0.108, 0.42, s * 0.90],
          [s * 0.120, -0.124, -0.142, 0.48, s * 0.88]
        ], 0.035, s * 0.016, s < 0);
      }

      // 8 staggered windswept nape ribbon locks fanning dynamically over the fur collar
      for (let i = 0; i < 8; i++) {
        const bx = -0.084 + i * 0.024;
        const spread = (i - 3.5) * 0.013;
        addLock([
          [bx, 0.222, -0.092, 0.96, -spread * 2],
          [bx + spread * 0.4, 0.114, -0.130 - (i % 2) * 0.014, 0.96, -spread * 2],
          [bx + spread * 0.9, -0.020, -0.162 - (i % 3) * 0.012, 0.95, -spread * 2],
          [bx + spread * 1.35, -0.148 - (i % 2) * 0.036, -0.186, 0.94, -spread * 2]
        ], 0.030, -0.016, true);
      }

      // Rugged multi-tiered tufted wolf-fur collar wrap
      g.addLoft([
        { y: -0.028, rx: 0.116, rz: 0.114, oz: -0.008, mod: (a) => 1.0 + Math.sin(a * 15) * 0.105 + Math.cos(a * 9) * 0.045 },
        { y: 0.000,  rx: 0.108, rz: 0.106, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 13) * 0.085 },
        { y: 0.024,  rx: 0.096, rz: 0.094, oz: -0.006, mod: (a) => 1.0 + Math.sin(a * 11) * 0.065 },
        { y: 0.048,  rx: 0.082, rz: 0.082, oz: -0.008, mod: (a) => 1.0 + Math.cos(a * 9) * 0.045 }
      ], 28, 1, { capBot: true });
      // 14 individual sculpted drooping fur tufts framing the collar
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        if (Math.sin(a) > 0.72) continue; // open front chin clearance
        const r = 0.098;
        const backLen = Math.sin(a) < -0.25 ? 0.042 : 0.022;
        g.addTube([
          [Math.cos(a) * r * 0.88, 0.040, Math.sin(a) * r * 0.88 - 0.006, 0.016],
          [Math.cos(a) * r * 1.12, 0.004, Math.sin(a) * r * 1.10 - 0.008, 0.015],
          [Math.cos(a) * r * 1.16, -0.028 - backLen + (i % 2) * 0.012, Math.sin(a) * r * 1.14 - 0.010, 0.005]
        ], 6, true, true);
      }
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

    // D2R Campfire Warrior Gothic steel cuirass: V-tapered fluted breastplate, fang-trimmed chest collar,
    // central keel, radiating flutes, embossed medallions, abdominal lames, gorget & 3-lame buckled tassets
    torso_armored() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.04, rx: 0.146, rz: 0.108 },
        { y: 0.03,  rx: 0.134, rz: 0.098 }, // crisp cinched gothic waist
        { y: 0.10,  rx: 0.156, rz: 0.114, mod: (a) => 1.0 + Math.cos(a * 12) * 0.022 },
        { y: 0.17,  rx: 0.180, rz: 0.130, mod: (a) => 1.0 + Math.cos(a * 12) * 0.028 }, // fluted Milanese ribs
        { y: 0.25,  rx: 0.208, rz: 0.148, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.072 },
        { y: 0.34,  rx: 0.238, rz: 0.160, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.112 - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.036 }, // heroic V-taper chest
        { y: 0.42,  rx: 0.226, rz: 0.140, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.048 }, // shoulder socket line x=±0.22, y=0.42
        { y: 0.465, rx: 0.204, rz: 0.120 },
        { y: 0.505, rx: 0.108, rz: 0.094 } // neck y=0.505
      ], 38, 1, { capBot: true, capTop: true });

      // Pronounced central gothic sternum keel ridge & upper pectoral arch bar
      g.addRotBoxBevel(0, 0.265, 0.162, 0.046, 0.34, 0.052, 0.012, -0.10, 0, 0, 1);
      g.addTube([
        [-0.206, 0.404, 0.102, 0.014],
        [-0.120, 0.368, 0.162, 0.015],
        [0.0,    0.354, 0.178, 0.016],
        [0.120,  0.368, 0.162, 0.015],
        [0.206,  0.404, 0.102, 0.014]
      ], 7, true, true);

      // Iconic D2R Campfire Warrior (09) fang-trimmed upper chest collar: 7 curved forged bone/steel trophy fangs!
      for (let i = -3; i <= 3; i++) {
        const fx = i * 0.046;
        const t = Math.abs(i) / 3.0;
        const fy = 0.358 + t * 0.030;
        const fz = 0.172 - t * t * 0.052;
        const fLen = 0.095 - t * 0.028;
        const outX = fx * (1.0 + 0.18 * t);
        g.addTube([
          [fx, fy + 0.010, fz, 0.0145 - t * 0.0025],
          [outX, fy - fLen * 0.42, fz + 0.020 - t * 0.006, 0.0110 - t * 0.002],
          [outX * 1.04, fy - fLen * 0.80, fz + 0.014 - t * 0.005, 0.0058],
          [outX * 1.06, fy - fLen, fz + 0.004 - t * 0.004, 0.0022]
        ], 7, true, true);
        // Socket collar rivet anchoring each fang to chest rim
        g.addBox(fx, fy + 0.012, fz + 0.008, 0.022, 0.018, 0.014, 1);
      }

      // Radiating diagonal gothic chest flutes & back carapace spines
      for (const s of [-1, 1]) {
        for (let r = 0; r < 4; r++) {
          const ry = 0.185 + r * 0.048;
          g.addTube([
            [s * 0.020, ry - 0.018, 0.156 + r * 0.005, 0.009],
            [s * 0.104, ry + 0.012, 0.146 + r * 0.002, 0.0085],
            [s * 0.178, ry + 0.042, 0.094, 0.0072]
          ], 6, true, true);
        }
        // Back dorsal flutes
        for (let r = 0; r < 3; r++) {
          const ry = 0.22 + r * 0.064;
          g.addTube([
            [s * 0.022, ry, -0.146, 0.009],
            [s * 0.118, ry + 0.022, -0.128, 0.008],
            [s * 0.188, ry + 0.042, -0.082, 0.007]
          ], 5, true, true);
        }
        // Raised shoulder harness straps & beveled armhole gusset rims
        g.addTube([
          [s * 0.124, 0.468,  0.090, 0.019],
          [s * 0.174, 0.498,  0.010, 0.020],
          [s * 0.148, 0.462, -0.090, 0.019]
        ], 7, true, true);
        g.addTube([
          [s * 0.212, 0.432,  0.084, 0.015],
          [s * 0.228, 0.362,  0.006, 0.016],
          [s * 0.208, 0.296, -0.084, 0.014]
        ], 6, true, true);
      }

      // 5 articulated arched fluted abdominal lames with central rivets
      for (let i = 0; i < 5; i++) {
        const y = 0.036 + i * 0.034;
        g.addCylinder(0, y, 0.010, 0.144 + i * 0.013, 0.153 + i * 0.013, 0.026, 28, false, 12, 0.0022);
        g.addBox(0, y, 0.152 + i * 0.011, 0.018, 0.016, 0.014, 1);
      }

      // Embossed twin Paladin/Warlord sun medallions with radiating rays & beveled central boss
      for (const s of [-1, 1]) {
        const m = g.vertCount();
        g.addCylinder(0, 0, 0, 0.048, 0.042, 0.024, 14, true, 8, 0.0085, 1);
        g.addCylinder(0, 0.014, 0, 0.022, 0.014, 0.016, 12, true);
        g.addBox(0, 0.019, 0, 0.018, 0.010, 0.018, 1);
        g.transformSince(m, s * 0.154, 0.376, 0.132, Math.PI * 0.5 - 0.18, s * 0.44, 0, 1, 1, 1);
      }

      // Beveled upturned flared gothic steel gorget collar (neck y=0.505) w/ rolled rim & pointed V-lip
      g.addLoft([
        { y: 0.460, rx: 0.194, rz: 0.138 },
        { y: 0.505, rx: 0.136, rz: 0.114 },
        { y: 0.562, rx: 0.110, rz: 0.102, mod: (a) => 1.0 + Math.max(0, -Math.sin(a)) * 0.12 + Math.pow(Math.max(0, Math.sin(a)), 6) * 0.09 }
      ], 28, 1);
      const gr = g.vertCount();
      g.addTorus(0, 0, 0, 0.110, 0.011, 26, 6);
      g.transformSince(gr, 0, 0.560, 0, Math.PI * 0.5, 0, 0, 1, 0.94, 1);

      // Heavy riveted war-belt + ornate beveled gothic buckle + perimeter studs
      g.addCylinder(0, 0.00, 0, 0.162, 0.154, 0.060, 28, false);
      g.addBoxBevel(0, 0.00, 0.126, 0.094, 0.076, 0.036, 0.010, 1);
      g.addBoxBevel(0, 0.00, 0.144, 0.052, 0.044, 0.014, 0.005, 1);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        if (Math.sin(a) > 0.85) continue;
        g.addBox(Math.cos(a) * 0.162, 0.00, Math.sin(a) * 0.152, 0.012, 0.014, 0.012, 1);
      }

      // 4 curved laminated fauld hoops
      for (let i = 0; i < 4; i++) {
        g.addCylinder(0, -0.044 - i * 0.036, 0, 0.164 + i * 0.012, 0.156 + i * 0.010, 0.036, 28, false);
      }

      // Sculpted arched front gothic groin/tabard guard plate (y=-0.02..-0.27)
      g.addCurvedShell(8, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const point = (1 - Math.abs(s)) * 0.032 * v;
        return [s * (0.094 - v * 0.034), -0.02 - v * 0.22 - point, 0.128 + Math.cos(s * 1.2) * 0.024 + v * 0.028];
      }, 0.016, 1, true);
      // Central ridge on front tabard guard
      g.addRotBoxBevel(0, -0.14, 0.166, 0.018, 0.21, 0.016, 0.004, -0.12, 0, 0, 1);

      // Curved overlapping 3-lame buckled hip tassets (y = -0.02..-0.28)
      for (const s of [-1, 1]) {
        for (const zs of [-0.046, 0.046]) {
          g.addRotBoxBevel(s * 0.164, -0.036, zs, 0.022, 0.080, 0.032, 0.005, 0, 0, s * 0.14, 1);
          g.addBox(s * 0.178, -0.048, zs, 0.012, 0.022, 0.026, 1); // buckle clasp
        }
        for (let l = 0; l < 3; l++) {
          const yTop = -0.056 - l * 0.070;
          const rBase = 0.164 + l * 0.016;
          g.addCurvedShell(4, 9, (u, v) => {
            const z = (u - 0.5) * (0.178 - l * 0.014);
            const bow = Math.cos((u - 0.5) * 2.2) * 0.024;
            const flare = v * 0.018;
            return [s * (rBase + bow + flare), yTop - v * 0.078, z + 0.010];
          }, 0.014, 1, s < 0);
          // Edge rivets on each tasset lame
          for (const rz of [-0.062, 0.062]) {
            g.addBox(s * (rBase + 0.022), yTop - 0.036, rz * (1 - l * 0.08) + 0.010, 0.011, 0.011, 0.011, 1);
          }
        }
      }
      return g.build();
    },

    // Rugged Ranger brigandine jerkin: quilted seams, laced V-neck, shaggy wolf-fur mantle, bone/fang necklace,
    // full front-and-back cross-bandolier w/ brass buckle/vials, utility belt w/ hip pouches & V-split tunic tails
    torso_archer() {
      const g = new GeomBuilder();
      // Athletic V-tapered leather brigandine jerkin w/ quilted ribbing (shoulders x=±0.20, y=0.435, neck y=0.505)
      g.addLoft([
        { y: -0.02, rx: 0.144, rz: 0.106 },
        { y: 0.06,  rx: 0.134, rz: 0.098 },
        { y: 0.15,  rx: 0.158, rz: 0.114, mod: (a) => 1.0 + Math.cos(a * 12) * 0.018 },
        { y: 0.24,  rx: 0.184, rz: 0.132, mod: (a) => 1.0 + Math.cos(a * 12) * 0.020 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.045 },
        { y: 0.34,  rx: 0.204, rz: 0.142, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 3) * 0.062 },
        { y: 0.435, rx: 0.200, rz: 0.124 }, // shoulders x=±0.20, y=0.435
        { y: 0.475, rx: 0.168, rz: 0.108 },
        { y: 0.505, rx: 0.096, rz: 0.086 }  // neck y=0.505
      ], 34, 1, { capBot: true, capTop: true });

      // Laced V-neck collar placket with eyelets & criss-cross leather cords
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.016, 0.240, 0.136, 0.008],
          [s * 0.032, 0.335, 0.148, 0.009],
          [s * 0.056, 0.415, 0.140, 0.009]
        ], 5, true, true);
      }
      for (let i = 0; i < 5; i++) {
        const y = 0.258 + i * 0.032;
        const w = 0.032 + i * 0.008;
        g.addBoxBevel(0, y, 0.142 + (i < 3 ? i * 0.003 : 0.006), w, 0.009, 0.013, 0.003, 1);
      }

      // Shaggy layered wolf-fur shoulder mantle (irregular organic pelts + pointed rear capelet)
      g.addLoft([
        { y: 0.295, rx: 0.256, rz: 0.180, mod: (a) => 1.0 + Math.sin(a * 15 + 0.4) * 0.105 + Math.cos(a * 9) * 0.052 + (Math.sin(a) > 0.44 ? -0.25 : Math.max(0, -Math.sin(a)) * 0.14) },
        { y: 0.365, rx: 0.246, rz: 0.168, mod: (a) => 1.0 + Math.cos(a * 13) * 0.085 + (Math.sin(a) > 0.54 ? -0.18 : 0.04) },
        { y: 0.435, rx: 0.220, rz: 0.150, mod: (a) => 1.0 + Math.sin(a * 11) * 0.068 + (Math.sin(a) > 0.62 ? -0.12 : 0.02) },
        { y: 0.485, rx: 0.172, rz: 0.124, mod: (a) => 1.0 + Math.cos(a * 10) * 0.048 },
        { y: 0.530, rx: 0.118, rz: 0.096 }
      ], 34, 1);
      // 18 shaggy overlapping shoulder & back fur-tuft locks
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        if (Math.sin(a) > 0.58) continue; // leave open laced V-neck
        const r = 0.232;
        const drop = Math.sin(a) < -0.30 ? 0.145 : 0.086;
        g.addTube([
          [Math.cos(a) * (r * 0.80), 0.445, Math.sin(a) * (r * 0.66), 0.028],
          [Math.cos(a) * (r * 1.04), 0.365, Math.sin(a) * (r * 0.72), 0.026],
          [Math.cos(a) * (r * 1.09), 0.295 - drop + (i % 3) * 0.026, Math.sin(a) * (r * 0.76), 0.009]
        ], 6, true, true);
      }

      // Predator bone & curved fang chest necklace (9 tapered fangs across open V-neck)
      g.addTube([
        [-0.088, 0.495, 0.084, 0.0075],
        [-0.056, 0.415, 0.130, 0.0075],
        [0.0,    0.382, 0.142, 0.0075],
        [0.056,  0.415, 0.130, 0.0075],
        [0.088,  0.495, 0.084, 0.0075]
      ], 6, true, true);
      for (let i = -4; i <= 4; i++) {
        const fx = i * 0.017;
        const fy = 0.382 + Math.abs(i) * 0.012;
        const fz = 0.144 - Math.abs(i) * 0.0055;
        const fLen = 0.054 - Math.abs(i) * 0.007;
        g.addTube([
          [fx, fy, fz, 0.0085 - Math.abs(i) * 0.001],
          [fx * 1.12, fy - fLen * 0.58, fz + 0.014, 0.005],
          [fx * 1.18, fy - fLen, fz + 0.008, 0.002]
        ], 5, true, true);
      }

      // Full front-AND-back diagonal stitched leather cross-bandolier w/ brass buckle, D-ring & 3 vials
      g.addTube([
        [-0.150, 0.470,  0.098, 0.023],
        [-0.074, 0.345,  0.152, 0.023],
        [0.016,  0.208,  0.154, 0.023],
        [0.098,  0.080,  0.132, 0.022],
        [0.148,  0.000,  0.088, 0.021],
        [0.154,  0.022, -0.056, 0.021],
        [0.084,  0.144, -0.130, 0.022],
        [-0.020, 0.282, -0.146, 0.022],
        [-0.120, 0.420, -0.124, 0.022],
        [-0.150, 0.470,  0.098, 0.023]
      ], 8, false, false);
      // Secondary opposing shoulder strap
      g.addTube([
        [0.142, 0.468,  0.096, 0.018],
        [0.068, 0.342,  0.146, 0.018],
        [-0.032, 0.195, 0.148, 0.018],
        [-0.138, 0.010, 0.098, 0.018]
      ], 6, true, true);
      // Brass chest buckle, D-ring & 3 corked alchemical belt vials
      g.addTorus(-0.088, 0.388, 0.158, 0.029, 0.0085, 14, 6);
      g.addBoxBevel(0.016, 0.208, 0.170, 0.054, 0.050, 0.026, 0.007, 1);
      for (let v = 0; v < 3; v++) {
        const vx = -0.046 + v * 0.034;
        const vy = 0.296 - v * 0.052;
        g.addCylinder(vx, vy, 0.165, 0.011, 0.011, 0.052, 9, true);
        g.addCylinder(vx, vy + 0.031, 0.165, 0.0065, 0.0075, 0.012, 8, true); // cork
      }

      // Heavy utility belt + embossed circular brass medallion clasp + contoured hip pouches w/ buckles
      g.addCylinder(0, 0.00, 0, 0.160, 0.154, 0.072, 28, false);
      const bk = g.vertCount();
      g.addCylinder(0, 0, 0, 0.052, 0.046, 0.030, 14, true, 8, 0.0035, 1);
      g.addCylinder(0, 0.015, 0, 0.024, 0.018, 0.012, 10, true);
      g.transformSince(bk, 0, 0.00, 0.122, Math.PI * 0.5, 0, 0, 1, 1, 1);
      for (const s of [-1, 1]) {
        g.addBoxBevel(s * 0.164, -0.026, 0.038, 0.064, 0.096, 0.088, 0.018, 1);
        g.addRotBoxBevel(s * 0.174, 0.002, 0.038, 0.056, 0.042, 0.090, 0.012, 0, 0, -s * 0.20, 1);
        g.addBoxBevel(s * 0.196, -0.018, 0.038, 0.014, 0.036, 0.020, 0.004, 1);
      }
      // Rolled leather rear pack with twin binding straps
      const wk = g.vertCount();
      g.addCylinder(0, 0, 0, 0.046, 0.046, 0.21, 14, true);
      g.transformSince(wk, 0, -0.022, -0.148, 0, 0, Math.PI * 0.5, 1, 1, 1);
      for (const sx of [-0.066, 0.066]) {
        const st = g.vertCount();
        g.addTorus(0, 0, 0, 0.047, 0.008, 12, 5);
        g.transformSince(st, sx, -0.022, -0.148, 0, Math.PI * 0.5, 0, 1, 1, 1);
      }

      // Layered dynamic V-split weathered leather tunic tails (front & back pleated notched shells)
      for (const s of [-1, 1]) {
        g.addCurvedShell(9, 10, (u, v) => {
          const x = s * (0.026 + u * (0.146 + v * 0.040));
          const len = 0.20 + Math.sin(u * Math.PI * 0.85) * 0.125;
          const fold = Math.sin(u * Math.PI * 3.0) * 0.016 * v;
          const z = 0.124 * Math.cos(u * 1.15) + v * 0.044 + fold;
          return [x, -0.01 - v * len, z];
        }, 0.015, 1, s > 0);
        g.addCurvedShell(9, 10, (u, v) => {
          const x = s * (0.018 + u * (0.148 + v * 0.036));
          const len = 0.23 + (1 - u * 0.65) * 0.130;
          const fold = Math.sin(u * Math.PI * 3.5) * 0.018 * v;
          const z = -0.114 * Math.cos(u * 1.05) - v * 0.058 + fold;
          return [x, -0.01 - v * len, z];
        }, 0.014, 1, s < 0);
      }
      return g.build();
    },

    // Iconic D2R Sorceress silhouette (15): open sweetheart emerald bodice strictly <= y=0.325,
    // scalloped gem-clasp waist belt, pleated front/back split tabards w/ gold tassel drops & thigh-strap O-rings
    torso_mage() {
      const g = new GeomBuilder();
      const angOff = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      // High-res 40-seg hourglass emerald silk bodice strictly terminating <= y=0.322
      // (cleanly exposes bare collarbones, shoulders x=±0.178, y=0.362 & gold pectoral collar!)
      g.addLoft([
        { y: -0.05, rx: 0.156, rz: 0.112 },
        { y: 0.03,  rx: 0.106, rz: 0.080 }, // crisp cinched hourglass waist
        { y: 0.10,  rx: 0.114, rz: 0.086 },
        { y: 0.16,  rx: 0.136, rz: 0.104 },
        { y: 0.22,  rx: 0.160, rz: 0.124, mod: (a) => {
          const d = angOff(a);
          const twin = Math.exp(-Math.pow(Math.abs(d) - 0.42, 2) * 14.0) * 0.215;
          const valley = Math.exp(-d * d * 42.0) * 0.065;
          return 1.0 + twin - valley - Math.pow(Math.max(0, -Math.sin(a)), 4) * 0.04;
        }},
        { y: 0.275, rx: 0.164, rz: 0.116, mod: (a) => {
          const d = angOff(a);
          const twin = Math.exp(-Math.pow(Math.abs(d) - 0.42, 2) * 15.0) * 0.155;
          const valley = Math.exp(-d * d * 36.0) * 0.105;
          return 1.0 + twin - valley;
        }},
        { y: 0.304, rx: 0.154, rz: 0.104, mod: (a) => {
          const d = angOff(a);
          return 1.0 - Math.exp(-d * d * 24.0) * 0.15;
        }},
        { y: 0.320, rx: 0.144, rz: 0.096, mod: (a) => {
          const d = angOff(a);
          return 1.0 - Math.exp(-d * d * 24.0) * 0.185;
        }}
      ], 40, 1, { capBot: true, capTop: true });

      // Crisp sculpted emerald & gold sweetheart neckline trim + diagonal bustier seam ribs (all <= y=0.325)
      for (const s of [-1, 1]) {
        g.addTube([
          [0.0,       0.276,  0.112, 0.0086],
          [s * 0.056, 0.310,  0.126, 0.0092],
          [s * 0.124, 0.318,  0.086, 0.0086],
          [s * 0.146, 0.310,  0.008, 0.0082],
          [s * 0.118, 0.306, -0.078, 0.0082],
          [0.0,       0.302, -0.096, 0.0082]
        ], 7, true, true);
        g.addTube([
          [s * 0.012, 0.172, 0.128, 0.0085],
          [s * 0.078, 0.234, 0.138, 0.0088],
          [s * 0.128, 0.296, 0.094, 0.0080]
        ], 6, true, true);
        g.addTube([
          [s * 0.016, 0.130, 0.110, 0.0068],
          [s * 0.082, 0.165, 0.106, 0.0068],
          [s * 0.134, 0.215, 0.068, 0.0065]
        ], 5, true, true);
      }

      // Ornate scalloped waist belt w/ raised upper/lower moldings & proud faceted gem medallion clasp
      g.addCylinder(0, 0.00, 0, 0.162, 0.138, 0.072, 32, false);
      for (const yOff of [-0.032, 0.032]) {
        const br = g.vertCount();
        g.addTorus(0, 0, 0, yOff < 0 ? 0.160 : 0.140, 0.0085, 30, 6);
        g.transformSince(br, 0, yOff, 0, Math.PI * 0.5, 0, 0, 1, 0.72, 1);
      }
      // Faceted gem clasp medallion
      const med = g.vertCount();
      g.addCylinder(0, 0, 0, 0.050, 0.044, 0.028, 14, true, 8, 0.0055, 1);
      const gemIdx = g.idx.length;
      g.addSphere(0, 0.018, 0, 0.022, 0.014, 0.026, 6, 4);
      g.flattenSince(gemIdx, 1.0);
      g.transformSince(med, 0, 0.00, 0.122, Math.PI * 0.5, 0, 0, 1, 1, 1);

      // Richly pleated front & back scalloped split tabard sashes (10x14 shells)
      g.addCurvedShell(10, 14, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.088 + v * 0.020;
        const dip = Math.cos(s * 1.45) * 0.034 * v;
        const fold = Math.sin(u * Math.PI * 5.0) * (0.005 + 0.011 * v);
        return [s * w, -0.02 - v * 0.415 - dip, 0.122 + Math.cos(s * 1.4) * 0.018 + v * 0.040 + fold];
      }, 0.014, 1, true);
      g.addCurvedShell(10, 14, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = 0.096 + v * 0.030;
        const dip = Math.cos(s * 1.45) * 0.034 * v;
        const fold = Math.sin(u * Math.PI * 5.0) * (0.005 + 0.012 * v);
        return [s * w, -0.02 - v * 0.415 - dip, -0.108 - Math.cos(s * 1.3) * 0.018 - v * 0.048 + fold];
      }, 0.014, 1, false);
      // 9 sculpted gold tassel drops with knot caps tracing BOTH front & back scalloped hems
      for (let i = -4; i <= 4; i++) {
        const s = i / 4;
        const dip = Math.cos(s * 1.45) * 0.034;
        g.addSphere(i * 0.025, -0.436 - dip,  0.162 + Math.cos(s * 1.4) * 0.010, 0.008, 0.008, 0.008, 7, 5);
        g.addCylinder(i * 0.025, -0.460 - dip,  0.162 + Math.cos(s * 1.4) * 0.010, 0.006, 0.010, 0.044, 7, true);
        g.addSphere(i * 0.029, -0.436 - dip, -0.158 - Math.cos(s * 1.3) * 0.010, 0.008, 0.008, 0.008, 7, 5);
        g.addCylinder(i * 0.029, -0.460 - dip, -0.158 - Math.cos(s * 1.3) * 0.010, 0.006, 0.010, 0.044, 7, true);
      }

      // Sculpted pleated side hip drapes & ornamental thigh-strap O-rings
      for (const s of [-1, 1]) {
        g.addCurvedShell(8, 10, (u, v) => {
          const z = (u - 0.5) * 0.185;
          const pleat = Math.sin(u * Math.PI * 3.0) * 0.010 * v;
          return [s * (0.158 + v * 0.056 + pleat), -0.02 - v * 0.26, z];
        }, 0.012, 1, s < 0);
        g.addRotBoxBevel(s * 0.162, -0.068, 0.0, 0.016, 0.088, 0.028, 0.004, 0, 0, s * 0.16, 1);
        const hr = g.vertCount();
        g.addTorus(0, 0, 0, 0.025, 0.0065, 14, 6);
        g.transformSince(hr, s * 0.176, -0.114, 0.0, 0, Math.PI * 0.5, 0, 1, 1, 1);
        const tr = g.vertCount();
        g.addTorus(0, 0, 0, 0.094, 0.0105, 24, 6);
        g.transformSince(tr, s * 0.094, -0.116, 0.0, Math.PI * 0.5, 0, 0, 0.94, 1.0, 1.0);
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

    // Pivot at shoulder y=0, extends DOWN to y=-0.310 (elbow pivot at y=-0.300)
    upper_arm() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.310, rx: 0.048, rz: 0.049 }, // rounded elbow condyle
        { y: -0.282, rx: 0.053, rz: 0.055, mod: (a) => 1.0 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.07 }, // humeral condyle flare
        { y: -0.228, rx: 0.056, rz: 0.060 },
        { y: -0.172, rx: 0.060, rz: 0.066, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.06 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.05 }, // lower bicep/tricep
        { y: -0.115, rx: 0.065, rz: 0.072, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.08 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.07 }, // peak bicep & tricep horseshoe
        { y: -0.068, rx: 0.067, rz: 0.073, mod: (a) => 1.0 + Math.cos(a * 4) * 0.025 }, // deltoid insertion
        { y: -0.022, rx: 0.070, rz: 0.074, mod: (a) => 1.0 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.08 }, // sculpted deltoid sweep
        { y: 0.022,  rx: 0.060, rz: 0.062 },
        { y: 0.050,  rx: 0.026, rz: 0.028 }
      ], 26, 1, { capBot: true, capTop: true });
      // Subtle riveted rerebrace/armband guard ridges wrapping outer upper arm
      for (const ay of [-0.145, -0.215]) {
        const b = g.vertCount();
        g.addTorus(0, 0, 0, ay === -0.145 ? 0.064 : 0.059, 0.0068, 24, 6);
        g.transformSince(b, 0, ay, 0, Math.PI * 0.5, 0, 0, 1, 1.08, 1);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        g.addBoxBevel(Math.cos(a) * 0.067, -0.180, Math.sin(a) * 0.070, 0.010, 0.062, 0.010, 0.003, 1);
      }
      // Curved outer rerebrace steel plate
      g.addCurvedShell(6, 10, (u, v) => {
        const a = (u - 0.5) * Math.PI * 0.95;
        const r = 0.066 + Math.sin(v * Math.PI) * 0.008;
        return [Math.cos(a) * r, -0.082 - v * 0.148, Math.sin(a) * r * 1.08];
      }, 0.009, 1, false);
      return g.build();
    },

    // Pivot at elbow y=0, extends DOWN to y=-0.300: couter elbow wing, fluted vambrace & TRUE closed-fist gauntlet
    // Grip socket centered at (0, -0.264, 0.025) ready to grip weapons solidly!
    forearm_gauntlet() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.228, rx: 0.038, rz: 0.042 }, // slender wrist
        { y: -0.198, rx: 0.045, rz: 0.049 }, // wrist lame
        { y: -0.172, rx: 0.050, rz: 0.054, mod: (a) => 1.0 + Math.cos(a * 8) * 0.020 }, // fluted rolled vambrace cuff
        { y: -0.132, rx: 0.048, rz: 0.050 },
        { y: -0.078, rx: 0.055, rz: 0.058, mod: (a) => 1.0 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.06 }, // forearm muscle swell
        { y: -0.028, rx: 0.053, rz: 0.055 },
        { y: 0.000,  rx: 0.048, rz: 0.050 },
        { y: 0.030,  rx: 0.030, rz: 0.032 }
      ], 24, 1, { capBot: true, capTop: true });

      // Rolled beveled cuff rims & 2 overlapping articulated wrist lames
      for (const wy of [-0.172, -0.200, -0.222]) {
        const rr = g.vertCount();
        g.addTorus(0, 0, 0, wy === -0.172 ? 0.051 : 0.044, 0.0058, 22, 6);
        g.transformSince(rr, 0, wy, 0, Math.PI * 0.5, 0, 0, 1, 1.08, 1);
      }
      // Fluted outer vambrace ridge plate & buckled leather strap accents
      g.addRotBoxBevel(0.052, -0.105, 0, 0.016, 0.132, 0.026, 0.005, 0, 0, -0.06, 1);
      for (const sy of [-0.075, -0.138]) {
        g.addBoxBevel(-0.050, sy, 0.008, 0.014, 0.022, 0.034, 0.004, 1);
      }

      // Sculpted Gothic couter elbow guard (-Z) with lateral swept fan wing
      g.addCurvedShell(6, 10, (u, v) => {
        const a = Math.PI + (u - 0.5) * Math.PI * 1.15;
        const point = Math.cos((u - 0.5) * Math.PI) * 0.016 * Math.sin(v * Math.PI);
        const r = 0.054 + point;
        return [Math.cos(a) * r, 0.028 - v * 0.088, Math.sin(a) * r * 1.18];
      }, 0.011, 1, false);
      g.addRotBoxBevel(0, -0.014, -0.058, 0.024, 0.062, 0.034, 0.007, 0.22, 0, 0, 1);
      g.addRotBoxBevel(0.056, -0.012, -0.034, 0.042, 0.064, 0.014, 0.005, 0.12, -0.52, 0, 1); // side wing

      // TRUE SCULPTED CLOSED-FIST ARMORED GAUNTLET (y=-0.228..-0.300), grip socket at (0, -0.264, 0.025)
      // Metacarpal back-of-hand palm plate (-Z side so +Z is open grip cavity wrapped by fingers!)
      g.addBoxBevel(0, -0.258, -0.008, 0.058, 0.060, 0.034, 0.010, 1);
      // Raised articulated knuckle plate with 4 faceted knuckle bosses
      g.addBoxBevel(0, -0.282, 0.004, 0.060, 0.022, 0.026, 0.006, 1);
      for (let i = 0; i < 4; i++) {
        const fx = -0.021 + i * 0.014;
        g.addSphere(fx, -0.286, 0.010, 0.0075, 0.0075, 0.0075, 6, 4);
        // Curled armored finger wrapping cleanly around grip socket center (0, -0.264, 0.025)
        g.addTube([
          [fx, -0.286, 0.010, 0.0072],
          [fx, -0.292, 0.030, 0.0068],
          [fx, -0.274, 0.044, 0.0064],
          [fx, -0.254, 0.036, 0.0056]
        ], 6, true, true);
      }
      // Opposing wrapped armored thumb closing firmly across front of fist
      g.addTube([
        [0.028, -0.244, 0.000, 0.0105],
        [0.032, -0.256, 0.026, 0.0092],
        [0.016, -0.268, 0.044, 0.0078],
        [-0.004, -0.266, 0.046, 0.0068]
      ], 7, true, true);
      // Crisp lower edge guard keeping exact minY = -0.300
      g.addBoxBevel(0, -0.293, 0.018, 0.052, 0.014, 0.024, 0.004, 1);
      return g.build();
    },

    // Pivot at hip y=0, extends DOWN to y=-0.430 (EXACT knee pivot!)
    thigh_greave() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.430, rx: 0.062, rz: 0.064 }, // EXACT knee pivot end
        { y: -0.382, rx: 0.068, rz: 0.072 },
        { y: -0.312, rx: 0.075, rz: 0.082, oz: 0.005, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.06 }, // lower quad teardrop
        { y: -0.232, rx: 0.084, rz: 0.092, oz: 0.007, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.07 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.05 }, // quad/hamstring swell
        { y: -0.145, rx: 0.093, rz: 0.099, oz: 0.008, mod: (a) => 1.0 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.05 }, // mid-upper thigh
        { y: -0.055, rx: 0.096, rz: 0.101, oz: 0.002 },
        { y: 0.000,  rx: 0.092, rz: 0.096, oz: 0.000 },
        { y: 0.038,  rx: 0.072, rz: 0.076 },
        { y: 0.060,  rx: 0.028, rz: 0.030 }
      ], 26, 1, { capBot: true, capTop: true });

      // Layered fluted Gothic cuisse armor plate wrapping front & outer thigh
      g.addCurvedShell(8, 12, (u, v) => {
        const a = Math.PI * 0.05 + u * Math.PI * 0.96;
        const flute = Math.cos(u * Math.PI * 5.0) * 0.0038;
        const rx = 0.096 - v * 0.022 + flute;
        const rz = 0.104 - v * 0.026 + flute;
        return [Math.cos(a) * rx, -0.072 - v * 0.285, Math.sin(a) * rz + 0.008];
      }, 0.011, 1, true);
      // Central beveled cuisse keel ridge & rolled lower rim
      g.addRotBoxBevel(0, -0.215, 0.100, 0.020, 0.258, 0.018, 0.005, -0.08, 0, 0, 1);
      // 3 buckled leather thigh straps wrapping rear
      for (const sy of [-0.118, -0.222, -0.324]) {
        const t = (-sy - 0.072) / 0.285;
        const sr = 0.093 - t * 0.020;
        const st = g.vertCount();
        g.addTorus(0, 0, 0, sr, 0.0068, 22, 5);
        g.transformSince(st, 0, sy, 0.004, Math.PI * 0.5, 0, 0, 1, 1.06, 1);
        g.addBoxBevel(sr + 0.006, sy, 0.006, 0.014, 0.024, 0.022, 0.004, 1); // buckle
      }
      return g.build();
    },

    // Pivot at knee y=0, extends DOWN to EXACT y=-0.450 (flat grounded sole at y=-0.450 so 0.430+0.450=0.880!)
    shin_boot() {
      const g = new GeomBuilder();
      g.addLoft([
        { y: -0.392, rx: 0.046, rz: 0.050, oz: 0.000 }, // ankle
        { y: -0.340, rx: 0.048, rz: 0.052, oz: -0.003 },
        { y: -0.275, rx: 0.054, rz: 0.062, oz: -0.009 },
        { y: -0.212, rx: 0.060, rz: 0.070, oz: -0.013, mod: (a) => 1.0 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.08 }, // anatomical calf swell
        { y: -0.140, rx: 0.064, rz: 0.073, oz: -0.010 },
        { y: -0.072, rx: 0.068, rz: 0.072, oz: -0.002 }, // flared boot cuff
        { y: -0.032, rx: 0.070, rz: 0.072, oz: 0.000 },
        { y: 0.000,  rx: 0.064, rz: 0.066 },
        { y: 0.038,  rx: 0.034, rz: 0.036 }
      ], 26, 1, { capBot: true, capTop: true });

      // Rolled flared boot cuff rim & shin greave ridge
      const cuff = g.vertCount();
      g.addTorus(0, 0, 0, 0.070, 0.0075, 24, 6);
      g.transformSince(cuff, 0, -0.044, 0, Math.PI * 0.5, 0, 0, 1, 1.03, 1);

      // Fluted Gothic greave front armor plate with crisp shin keel ridge
      g.addCurvedShell(8, 10, (u, v) => {
        const a = Math.PI * 0.14 + u * Math.PI * 0.72;
        const rx = 0.072 - v * 0.018;
        const rz = 0.076 - v * 0.020;
        const keel = Math.exp(-Math.pow((u - 0.5) * 4.5, 2)) * 0.010;
        return [Math.cos(a) * rx, -0.056 - v * 0.305, Math.sin(a) * (rz + keel)];
      }, 0.010, 1, true);
      g.addRotBoxBevel(0, -0.210, 0.072, 0.018, 0.275, 0.018, 0.005, 0.06, 0, 0, 1);

      // Fluted Gothic poleyn knee guard (+Z) with central keel & lateral fan wing
      g.addCurvedShell(6, 10, (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.1;
        const dome = Math.sin(v * Math.PI) * 0.020;
        const keel = Math.exp(-Math.pow((u - 0.5) * 4.0, 2)) * 0.010;
        const r = 0.066 + dome + keel;
        return [Math.sin(a) * r, 0.048 - v * 0.104, Math.cos(a) * r + 0.010];
      }, 0.012, 1, true);
      g.addRotBoxBevel(0, -0.004, 0.092, 0.024, 0.068, 0.024, 0.007, 0.12, 0, 0, 1);
      g.addRotBoxBevel(0.072, -0.006, 0.024, 0.048, 0.078, 0.014, 0.005, 0.08, 0.42, 0, 1); // lateral fan wing

      // 3 buckled ankle/calf straps
      for (const sy of [-0.145, -0.270, -0.352]) {
        const sr = sy === -0.352 ? 0.050 : (sy === -0.270 ? 0.058 : 0.067);
        const st = g.vertCount();
        g.addTorus(0, 0, 0, sr, 0.0062, 22, 5);
        g.transformSince(st, 0, sy, sy === -0.352 ? -0.002 : -0.009, Math.PI * 0.5, 0, 0, 1, 1.08, 1);
        g.addBoxBevel(sr + 0.006, sy, 0.004, 0.013, 0.022, 0.020, 0.004, 1);
      }

      // Armored boot body, contoured heel cup & 4 laminated sabaton toe plates
      g.addBoxBevel(0, -0.412, 0.046, 0.094, 0.068, 0.228, 0.016, 1);
      g.addRotBoxBevel(0, -0.382, 0.068, 0.082, 0.052, 0.118, 0.013, -0.30, 0, 0, 1);
      for (let l = 0; l < 4; l++) {
        g.addCurvedShell(3, 8, (u, v) => {
          const s = (u - 0.5) * 2;
          const arch = Math.cos(s * 1.35) * 0.024;
          return [s * (0.048 - l * 0.003), -0.376 - l * 0.014 + arch - v * 0.012, 0.046 + l * 0.032 + v * 0.030];
        }, 0.009, 1, true);
      }
      // Flat grounded sole slab planted EXACTLY at y = -0.450!
      g.addBox(0, -0.440, 0.048, 0.094, 0.020, 0.228, 1, 0.92, 0.94);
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

    // 4-lame laminated beveled Gothic steel pauldron: rolled rim, fluting, rivets, sun medallion & haute-piece
    pauldron() {
      const g = new GeomBuilder();
      // Upper fluted gothic plate dome (lame 1)
      g.addCurvedShell(9, 18, (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.22;
        const flute = Math.cos(u * Math.PI * 8.0) * 0.0062 * v;
        const r = 0.092 + v * 0.066 + flute;
        const x = Math.sin(a) * r * 0.96;
        const y = 0.074 - v * 0.106 + (1 - v) * 0.022;
        const z = Math.cos(a) * r * 1.04 - 0.012;
        return [x, y, z];
      }, 0.016, 1);
      // Rolled beveled upper rim ridge + central embossed spine crest
      g.addTube([
        [-0.092, 0.076, -0.028, 0.013],
        [-0.058, 0.090,  0.064, 0.013],
        [0.0,    0.094,  0.094, 0.014],
        [0.058,  0.090,  0.064, 0.013],
        [0.092,  0.076, -0.028, 0.013]
      ], 7, true, true);
      g.addRotBoxBevel(0, 0.042, 0.066, 0.028, 0.026, 0.126, 0.007, 0.56, 0, 0, 1);

      // 3 crisp overlapping fluted descending steel lames (total 4 lames!) with flared rolled rims & rivets
      for (let k = 0; k < 3; k++) {
        const yOff = -0.028 - k * 0.039;
        const rad = 0.148 + k * 0.010;
        g.addCurvedShell(5, 14, (u, v) => {
          const a = (u - 0.5) * Math.PI * (1.10 - k * 0.04);
          const flute = Math.cos(u * Math.PI * 6.0) * 0.0035;
          const rimFlare = v > 0.72 ? 0.009 : 0.0;
          const rr = rad + v * 0.012 + rimFlare + flute;
          return [Math.sin(a) * rr * 0.96, yOff - v * 0.042, Math.cos(a) * rr * 1.04 - 0.012];
        }, 0.013, 1);
        // Perimeter forged rivets along each lame
        for (let i = -2; i <= 2; i++) {
          const a = i * 0.34;
          const rr = rad + 0.013;
          g.addBoxBevel(Math.sin(a) * rr * 0.96, yOff - 0.020, Math.cos(a) * rr * 1.04 - 0.012, 0.010, 0.010, 0.010, 0.003, 1);
        }
      }
      // Embossed Paladin sun-emblem medallion mounted on outer flank
      const med = g.vertCount();
      g.addCylinder(0, 0, 0, 0.034, 0.028, 0.020, 12, true, 8, 0.0045, 1);
      g.addCylinder(0, 0.012, 0, 0.016, 0.010, 0.010, 10, true);
      g.transformSince(med, 0, 0.002, 0.146, Math.PI * 0.5 + 0.34, 0, 0, 1, 1, 1);
      // Tall upturned Gothic haute-piece neck guard w/ rolled edge
      g.addRotBoxBevel(0, 0.100, -0.005, 0.026, 0.078, 0.204, 0.007, 0, 0, 0.15, 1);
      g.addTube([
        [-0.008, 0.136, -0.102, 0.011],
        [-0.012, 0.142,  0.000, 0.012],
        [-0.008, 0.136,  0.094, 0.011]
      ], 6, true, true);
      return g.build();
    },

    // Sleeker swept curved 3-lame dark-fantasy pauldron with beveled ridges & edge rivets
    hero_pauldron_sleek() {
      const g = new GeomBuilder();
      // Swept elongated upper dome (lame 1)
      g.addCurvedShell(8, 16, (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.12;
        const ridge = Math.exp(-Math.pow((u - 0.5) * 4.5, 2)) * 0.016;
        const r = 0.088 + v * 0.062 + ridge;
        const sweep = (1 - Math.abs(u - 0.5) * 2) * 0.020;
        return [Math.sin(a) * r * 0.94, 0.068 - v * 0.096 + sweep * (1 - v), Math.cos(a) * r * 1.06 - 0.012];
      }, 0.013, 1);
      // Rolled beveled upper trim & flanking chevron ridges
      g.addTube([
        [-0.084, 0.070, -0.022, 0.010],
        [-0.048, 0.086,  0.064, 0.010],
        [0.0,    0.094,  0.092, 0.011],
        [0.048,  0.086,  0.064, 0.010],
        [0.084,  0.070, -0.022, 0.010]
      ], 6, true, true);
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.014, 0.082, 0.096, 0.008],
          [s * 0.068, 0.022, 0.118, 0.007],
          [s * 0.104, -0.048, 0.102, 0.006]
        ], 5, true, true);
      }
      // 2 swept overlapping curved lower lames (total 3 lames) w/ beveled rims & edge rivets
      for (let k = 0; k < 2; k++) {
        const yOff = -0.028 - k * 0.044;
        const rad = 0.142 + k * 0.010;
        g.addCurvedShell(5, 14, (u, v) => {
          const a = (u - 0.5) * Math.PI * (1.02 - k * 0.08);
          const point = Math.cos((u - 0.5) * Math.PI) * 0.020 * v;
          const rr = rad + v * 0.010 + (v > 0.78 ? 0.006 : 0.0);
          return [Math.sin(a) * rr * 0.94, yOff - v * 0.046 - point, Math.cos(a) * rr * 1.06 - 0.012];
        }, 0.011, 1);
        for (const ri of [-0.42, -0.18, 0.18, 0.42]) {
          const rr = rad + 0.012;
          g.addBoxBevel(Math.sin(ri) * rr * 0.94, yOff - 0.022, Math.cos(ri) * rr * 1.06 - 0.012, 0.009, 0.009, 0.009, 0.003, 1);
        }
      }
      // Subtle swept neck-lip guard
      g.addRotBoxBevel(0, 0.086, -0.008, 0.018, 0.042, 0.156, 0.005, 0, 0, 0.22, 1);
      return g.build();
    },

    // Deeply pleated heavy Gothic velvet/wool mantle: sculpted collar/shoulder wrap,
    // 7 deep catenary vertical folds, weighted embroidered hem trim & subtle natural wind flare (y=0..-1.15)
    cloak() {
      const g = new GeomBuilder();
      g.addCurvedShell(24, 28, (u, v) => {
        const s = (u - 0.5) * 2.0; // -1..1
        const width = 0.46 + Math.pow(v, 0.92) * 0.40;
        const x = s * width * 0.5;
        const hemCurve = Math.sin(u * Math.PI) * 0.042 * v;
        const y = -v * 1.15 - hemCurve * 0.35;
        const shoulderWrap = Math.pow(1 - v, 1.8) * Math.pow(Math.abs(s), 1.8) * 0.105;
        // 7 deep catenary vertical folds growing richer toward weighted hem
        const fold = Math.sin(u * Math.PI * 7.0 + v * 0.55) * (0.014 + v * 0.052) + Math.cos(u * Math.PI * 3.5) * 0.012 * v;
        const z = -0.048 - v * 0.24 - Math.pow(v, 1.85) * 0.095 + shoulderWrap + fold;
        return [x, y, z];
      }, 0.014, 1.0, true);
      // Sculpted rolled mantle collar / shoulder wrap draping gracefully across upper back & clavicles
      g.addTube([
        [-0.215, -0.045,  0.042, 0.032],
        [-0.175,  0.010, -0.032, 0.036],
        [-0.085,  0.026, -0.072, 0.038],
        [0.0,     0.028, -0.082, 0.039],
        [0.085,   0.026, -0.072, 0.038],
        [0.175,   0.010, -0.032, 0.036],
        [0.215,  -0.045,  0.042, 0.032]
      ], 9, true, true);
      // Weighted embroidered hem trim cord tracing the 7 deep folds along bottom edge
      const hemPts = [];
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        const s = (u - 0.5) * 2.0;
        const x = s * 0.86 * 0.5;
        const y = -1.15 - Math.sin(u * Math.PI) * 0.015;
        const fold = Math.sin(u * Math.PI * 7.0 + 0.55) * 0.066 + Math.cos(u * Math.PI * 3.5) * 0.012;
        hemPts.push([x, y, -0.383 + fold, 0.012]);
      }
      g.addTube(hemPts, 6, true, true);
      return g.build();
    },

    // --- Refined Dark-Fantasy Helms (sized cleanly for head_human: neck y=0, skull y=0.05..0.27) ---

    // Ornate Sorceress hammered gold diadem (15) with filigree side wings, beaded brow band, peaked crest & faceted jewel
    helm_circlet() {
      const g = new GeomBuilder();
      const pts = [];
      for (let i = 0; i <= 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const peak = Math.pow(Math.max(0, Math.sin(a)), 6);
        pts.push([
          Math.cos(a) * 0.107,
          0.197 - peak * 0.018,
          Math.sin(a) * 0.128 + 0.002,
          0.0072 + peak * 0.0024
        ]);
      }
      g.addTube(pts, 8, false, false);
      // Beaded hammering rivets tracing the front brow band
      for (let i = -5; i <= 5; i++) {
        if (i === 0) continue;
        const a = Math.PI * 0.5 + i * 0.18;
        g.addSphere(Math.cos(a) * 0.111, 0.196 - Math.pow(Math.max(0, Math.sin(a)), 6) * 0.018, Math.sin(a) * 0.132 + 0.002, 0.0046, 0.0046, 0.0046, 6, 4);
      }
      // Curved multi-tier filigree side wings & twin flanking tiny gems
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.014, 0.198, 0.130, 0.0058],
          [s * 0.044, 0.214, 0.116, 0.0048],
          [s * 0.078, 0.218, 0.078, 0.0038],
          [s * 0.104, 0.208, 0.028, 0.0026],
          [s * 0.108, 0.198, -0.018, 0.0020]
        ], 6, true, true);
        g.addTube([
          [s * 0.026, 0.186, 0.121, 0.0042],
          [s * 0.064, 0.188, 0.088, 0.0032],
          [s * 0.096, 0.181, 0.042, 0.0022]
        ], 5, true, true);
        g.addTube([
          [s * 0.048, 0.214, 0.114, 0.0036],
          [s * 0.068, 0.228, 0.092, 0.0030],
          [s * 0.086, 0.220, 0.064, 0.0022]
        ], 5, true, true);
        const sgIdx = g.idx.length;
        g.addSphere(s * 0.052, 0.208, 0.114, 0.0075, 0.0095, 0.006, 4, 4);
        g.flattenSince(sgIdx, 1.0);
        g.addBoxBevel(s * 0.084, 0.210, 0.070, 0.010, 0.010, 0.009, 0.0025, 1);
      }
      // Tall peaked central diadem crest & carved bezel collar
      g.addTube([
        [-0.036, 0.190, 0.122, 0.0052],
        [-0.018, 0.218, 0.131, 0.0054],
        [0.0,    0.244, 0.134, 0.0058],
        [0.018,  0.218, 0.131, 0.0054],
        [0.036,  0.190, 0.122, 0.0052]
      ], 7, true, true);
      g.addTorus(0, 0.198, 0.132, 0.0168, 0.0042, 12, 6);
      // Hard-faceted central teardrop jewel catching crisp specular highlights
      const jewelIdx = g.idx.length;
      g.addSphere(0, 0.199, 0.135, 0.0145, 0.022, 0.0095, 6, 4);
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

    // Authentic Gothic sallet/armet visored helm: fluted skull bowl, crest comb, sharp pointed pig-face visor,
    // narrow ocular slit & slotted breather vents, riveted chin bevor & 3-lame lobster-tail nape guard
    helm_visor() {
      const g = new GeomBuilder();
      // Fluted skull bowl (clearing head_human y=0.05..0.27)
      g.addLoft([
        { y: 0.068, rx: 0.104, rz: 0.126, oz: -0.004, mod: (a) => 1.0 + Math.cos(a * 12) * 0.012 },
        { y: 0.128, rx: 0.110, rz: 0.132, oz: -0.002, mod: (a) => 1.0 + Math.cos(a * 12) * 0.015 },
        { y: 0.195, rx: 0.112, rz: 0.134, oz: -0.004, mod: (a) => 1.0 + Math.cos(a * 12) * 0.016 },
        { y: 0.252, rx: 0.088, rz: 0.108, oz: -0.008 },
        { y: 0.285, rx: 0.046, rz: 0.060, oz: -0.010 },
        { y: 0.296, rx: 0.018, rz: 0.024, oz: -0.010 }
      ], 32, 1, { capTop: true });
      // Prominent beveled central Gothic crest comb running front-to-back
      g.addTube([
        [0, 0.205,  0.132, 0.014],
        [0, 0.278,  0.072, 0.016],
        [0, 0.304, -0.006, 0.018],
        [0, 0.272, -0.088, 0.015],
        [0, 0.188, -0.138, 0.012]
      ], 6, true, true);

      // Sharp beveled pointed pig-face visor (+Z) framing narrow ocular slit
      g.addCurvedShell(6, 12, (u, v) => {
        const s = (u - 0.5) * 2;
        const point = (1 - Math.abs(s)) * (0.048 + Math.sin(v * Math.PI) * 0.026);
        return [s * (0.108 - v * 0.016), 0.146 - v * 0.078, 0.112 + point + Math.cos(s * 1.4) * 0.024];
      }, 0.014, 1, true);
      // Visor brow overhang shielding ocular slit
      g.addRotBoxBevel(0, 0.172, 0.138, 0.194, 0.024, 0.040, 0.007, -0.14, 0, 0, 1);
      // Dark visor slit recessed bar & central nasal ridge keel
      g.addBox(0, 0.152, 0.146, 0.130, 0.012, 0.010, 1);
      g.addRotBoxBevel(0, 0.112, 0.170, 0.020, 0.074, 0.036, 0.006, 0.24, 0, 0, 1);
      // Slotted breather vent ribs (5 per side flanking visor beak)
      for (const s of [-1, 1]) {
        for (let r = 0; r < 5; r++) {
          g.addRotBoxBevel(s * (0.034 + r * 0.012), 0.102 - (r % 2) * 0.008, 0.162 - r * 0.008, 0.007, 0.026, 0.012, 0.002, 0.18, s * 0.42, 0, 1);
        }
        // Hinged visor pivot rosette & rivets
        const hz = g.vertCount();
        g.addCylinder(0, 0, 0, 0.020, 0.016, 0.020, 10, true, 6, 0.002, 1);
        g.transformSince(hz, s * 0.112, 0.148, 0.024, 0, 0, Math.PI * 0.5, 1, 1, 1);
      }

      // Riveted sculpted chin bevor wrapping lower jaw
      g.addCurvedShell(4, 10, (u, v) => {
        const a = Math.PI * 0.10 + u * Math.PI * 0.80;
        return [Math.cos(a) * (0.102 - v * 0.010), 0.088 - v * 0.044, Math.sin(a) * (0.132 - v * 0.008)];
      }, 0.012, 1, true);
      for (let i = -2; i <= 2; i++) {
        const a = Math.PI * 0.5 + i * 0.34;
        g.addBoxBevel(Math.cos(a) * 0.108, 0.068, Math.sin(a) * 0.136, 0.009, 0.009, 0.009, 0.0025, 1);
      }

      // Articulated 3-lame lobster-tail nape guard sweeping rearward
      for (let l = 0; l < 3; l++) {
        const yTop = 0.088 - l * 0.028;
        const rz = 0.128 + l * 0.024;
        g.addCurvedShell(3, 12, (u, v) => {
          const a = Math.PI * 1.06 + u * Math.PI * 0.88;
          return [Math.cos(a) * (0.112 + l * 0.008), yTop - v * 0.032, Math.sin(a) * (rz + v * 0.022)];
        }, 0.011, 1, false);
      }
      return g.build();
    },

    // D2R Campfire Warrior (09) horned steel warhelm: ribbed skull dome, riveted brow band,
    // hinged riveted cheek guards & nasal/faceplate framing dark shadowed eye slit, horn sockets & tall sweeping segmented warhorns!
    helm_horned() {
      const g = new GeomBuilder();
      // Ribbed forged iron skull dome cleanly clearing head_human brow/forehead (y = 0.168..0.304)
      g.addLoft([
        { y: 0.168, rx: 0.114, rz: 0.136, oz: -0.002, mod: (a) => 1.0 + Math.cos(a * 12) * 0.016 },
        { y: 0.214, rx: 0.110, rz: 0.132, oz: -0.005, mod: (a) => 1.0 + Math.cos(a * 12) * 0.018 },
        { y: 0.258, rx: 0.086, rz: 0.104, oz: -0.008, mod: (a) => 1.0 + Math.cos(a * 10) * 0.014 },
        { y: 0.288, rx: 0.052, rz: 0.066, oz: -0.010 },
        { y: 0.304, rx: 0.022, rz: 0.028, oz: -0.012 }
      ], 32, 1, { capTop: true });
      // Central forged skull crest ridge running front-to-back
      g.addTube([
        [0, 0.194,  0.134, 0.014],
        [0, 0.278,  0.072, 0.016],
        [0, 0.312, -0.008, 0.017],
        [0, 0.274, -0.092, 0.015],
        [0, 0.180, -0.140, 0.012]
      ], 6, true, true);

      // Flared rear-and-side nape skirt wrapping behind ears with rolled lower rim
      g.addCurvedShell(8, 18, (u, v) => {
        const a = Math.PI * 0.78 + u * Math.PI * 1.44;
        const rx = 0.114 + v * 0.016;
        const rz = 0.134 + v * 0.018;
        return [Math.cos(a) * rx, 0.178 - v * 0.142, Math.sin(a) * rz - 0.004];
      }, 0.014, 1, false);

      // Heavy riveted brow reinforcement band wrapping front & temples
      g.addCurvedShell(3, 14, (u, v) => {
        const a = Math.PI * 0.02 + u * Math.PI * 0.96;
        return [Math.cos(a) * 0.119, 0.200 - v * 0.036, Math.sin(a) * 0.142];
      }, 0.016, 1, true);
      for (let i = -4; i <= 4; i++) {
        const a = Math.PI * 0.5 + i * 0.30;
        g.addBoxBevel(Math.cos(a) * 0.125, 0.182, Math.sin(a) * 0.148, 0.011, 0.011, 0.011, 0.003, 1);
      }

      // Broad D2R Campfire Warrior (09) faceplate framing a dark shadowed eye slit!
      g.addRotBoxBevel(0, 0.122, 0.142, 0.034, 0.112, 0.024, 0.006, 0.08, 0, 0, 1); // heavy nasal bar
      g.addBoxBevel(0, 0.148, 0.136, 0.124, 0.014, 0.010, 0.002, 1); // recessed dark eye slit plate
      // Riveted sculpted hinged cheek guards meeting closely around lower faceplate
      for (const s of [-1, 1]) {
        g.addCurvedShell(7, 8, (u, v) => {
          const z = (u - 0.5) * 0.158;
          const bow = Math.cos((u - 0.5) * 2.3) * 0.018;
          const taperIn = u > 0.5 ? (u - 0.5) * 0.048 : 0;
          return [s * (0.106 + bow + v * 0.010 - taperIn), 0.166 - v * 0.126, z + 0.026];
        }, 0.014, 1, s < 0);
        // Lower cheek-guard trim bar
        g.addTube([
          [s * 0.088, 0.048,  0.106, 0.010],
          [s * 0.118, 0.040,  0.028, 0.011],
          [s * 0.114, 0.046, -0.048, 0.010]
        ], 6, true, true);
        // Rivets tracing cheek guard edge
        for (let r = 0; r < 4; r++) {
          g.addBoxBevel(s * (0.118 - r * 0.004), 0.144 - r * 0.028, 0.094 - r * 0.008, 0.011, 0.011, 0.011, 0.003, 1);
        }

        // Forged iron horn socket collar + DRAMATIC tall sweeping curved segmented warhorns!
        const hs = g.vertCount();
        g.addCylinder(0, 0, 0, 0.044, 0.036, 0.048, 12, true);
        g.transformSince(hs, s * 0.112, 0.208, 0.012, 0, 0, s * -1.08, 1, 1, 1);
        // Organic S-curved tall warhorn rising dramatically to y ~ 0.44
        const hPts = [
          [s * 0.106, 0.206,  0.012, 0.033],
          [s * 0.152, 0.226, -0.004, 0.029],
          [s * 0.194, 0.264, -0.020, 0.024],
          [s * 0.214, 0.312, -0.028, 0.019],
          [s * 0.206, 0.362, -0.020, 0.014],
          [s * 0.184, 0.406, -0.004, 0.009],
          [s * 0.156, 0.438,  0.012, 0.004]
        ];
        g.addTube(hPts, 12, true, true);
        // Bone-growth segmentation rings along lower/mid horn
        for (let ri = 1; ri <= 4; ri++) {
          const hp = hPts[ri];
          const hr = g.vertCount();
          g.addTorus(0, 0, 0, hp[3] * 1.03, 0.0052, 12, 5);
          g.transformSince(hr, hp[0], hp[1], hp[2], Math.PI * 0.46, 0, s * (ri < 3 ? -0.95 : 0.25), 1, 1, 1);
        }
      }
      return g.build();
    },

    // Shadowed multi-fold Ranger cowl framing face cleanly: thick rolled front drape,
    // arched brow overhang, layered shoulder folds & pointed trailing nape tail
    helm_hood() {
      const g = new GeomBuilder();
      // Deep sculpted open-faced cowl shell wrapping temples, cheeks, back & crown (clearing head_human & hair!)
      g.addCurvedShell(14, 24, (u, v) => {
        const a = Math.PI * 0.72 + u * Math.PI * 1.56;
        const ca = Math.cos(a), sa = Math.sin(a);
        const crownT = Math.max(0, (v - 0.60) / 0.40);
        const pleat = (Math.sin(u * Math.PI * 7.0) * 0.008 + Math.cos(u * Math.PI * 4.0) * 0.006) * (1 - crownT * 0.7);
        const rx = 0.134 - crownT * 0.090 + pleat;
        const rz = 0.154 - crownT * 0.070 + pleat;
        const oz = -0.008 - Math.pow(crownT, 1.5) * 0.102;
        const y = 0.020 + v * 0.282;
        return [ca * rx, y, oz + sa * rz];
      }, 0.015, 1, true);
      // Shadowed arched hood brow overhang curving sharply forward over forehead
      g.addCurvedShell(8, 16, (u, v) => {
        const s = (u - 0.5) * 2.0;
        const arch = Math.cos(s * Math.PI * 0.48);
        const ripple = Math.sin(u * Math.PI * 5.0) * 0.005 * v;
        const x = s * (0.120 + (1 - v) * 0.008);
        const y = 0.206 + arch * 0.084 - v * 0.038;
        const z = 0.066 + arch * 0.064 + v * 0.060 + ripple;
        return [x, y, z];
      }, 0.016, 1, true);
      // Thick rolled cloth front-framing cheek/brow drape rim
      g.addTube([
        [-0.124, 0.030, 0.068, 0.018],
        [-0.128, 0.126, 0.090, 0.017],
        [-0.106, 0.218, 0.118, 0.017],
        [0.0,    0.258, 0.172, 0.018],
        [0.106,  0.218, 0.118, 0.017],
        [0.128,  0.126, 0.090, 0.017],
        [0.124,  0.030, 0.068, 0.018]
      ], 9, true, true);
      // Secondary inner shadow cowl fold
      g.addTube([
        [-0.116, 0.052, 0.058, 0.012],
        [-0.118, 0.140, 0.078, 0.012],
        [-0.092, 0.216, 0.108, 0.012],
        [0.0,    0.244, 0.148, 0.013],
        [0.092,  0.216, 0.108, 0.012],
        [0.118,  0.140, 0.078, 0.012],
        [0.116,  0.052, 0.058, 0.012]
      ], 7, true, true);
      // Draped layered cloth collar folds around lower neck/shoulders (2 overlapping tiers)
      g.addLoft([
        { y: -0.024, rx: 0.152, rz: 0.168, oz: -0.010, mod: (a) => 1.0 + Math.sin(a * 13 + 0.6) * 0.072 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.14 },
        { y: 0.012,  rx: 0.144, rz: 0.158, oz: -0.008, mod: (a) => 1.0 + Math.cos(a * 11) * 0.054 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.12 },
        { y: 0.036,  rx: 0.138, rz: 0.152, oz: -0.008, mod: (a) => 1.0 + Math.sin(a * 10 + 0.2) * 0.044 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.10 },
        { y: 0.058,  rx: 0.128, rz: 0.144, oz: -0.006, mod: (a) => 1.0 + Math.cos(a * 9) * 0.028 - Math.pow(Math.max(0, Math.sin(a)), 3) * 0.08 }
      ], 32, 1);
      // Pointed trailing folded cowl tail draping down back of neck
      g.addCurvedShell(10, 10, (u, v) => {
        const s = (u - 0.5) * 2;
        const w = (1 - Math.pow(v, 1.55)) * 0.108 + 0.006;
        const point = Math.pow(v, 2.0) * 0.102 * (1 - Math.abs(s) * 0.55);
        const fold = Math.cos(s * Math.PI * 2.0) * 0.010 * v;
        return [s * w, 0.248 - v * 0.31 - point, -0.128 - v * 0.076 - Math.cos(s * 1.2) * 0.018 + fold];
      }, 0.015, 1, false);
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

    // AAA dark-fantasy giant arachnid: bulbous chitin-ribbed segmented abdomen with thorn rows, armored
    // cephalothorax, 6 frontal ocelli, curved jagged venomous fangs, jointed pedipalps, and 8 multi-segment
    // spiny legs (coxa, femur, patella, tibia, tarsus) planted cleanly on y = 0 (faces +Z, origin on ground)
    spider_body() {
      const g = new GeomBuilder();

      // ---- 1. Bulbous ribbed segmented abdomen (36x22 deformed sphere with chitin ridge rings) ----
      const AC = [0, 0.55, -0.52];
      g.addSphere(AC[0], AC[1], AC[2], 0.50, 0.42, 0.64, 36, 22, (dx, dy, dz) => {
        const rp = dz * 4.4 + Math.sin(dx * 2.2) * 0.45 + Math.sin(dy * 2.4) * 0.22;
        const sTerm = Math.sin(rp * Math.PI * 0.5);
        const ridge = Math.pow(Math.abs(sTerm), 2.2);
        const groove = -0.060 * Math.pow(1 - Math.abs(sTerm), 6);
        const crest = Math.max(0, dy) * Math.max(0, 1 - Math.abs(dx) * 1.5) * 0.075;
        const side = Math.abs(dx) > 0.70 ? (dy > -0.1 ? 0.065 : -0.035) : 0;
        let base = 1.0 + ridge * 0.080 + groove + crest + side;
        if (dz < -0.52) base *= 1 - smooth01((-dz - 0.52) / 0.48) * 0.36;
        if (dy < -0.45) base *= 1 - smooth01((-dy - 0.45) / 0.55) * 0.14;
        return Math.max(0.5, base);
      });
      // Armored dorsal plate thorn spines (two rows of 5 backward-swept spikes)
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const t = k / 4;
          const z = 0.02 - t * 0.98;
          const xn = sx * (0.235 + 0.075 * Math.sin(t * Math.PI));
          const ell = 1 - Math.pow(xn / 0.50, 2) - Math.pow((z - AC[2]) / 0.64, 2);
          const ySurf = AC[1] + 0.42 * Math.sqrt(Math.max(0.06, ell));
          g.addSphere(xn, ySurf - 0.035, z, 0.082, 0.062, 0.10, 12, 8);
          g.addTube([
            [xn, ySurf - 0.03, z + 0.04, 0.054],
            [xn * 1.07, ySurf + 0.085, z - 0.01, 0.036],
            [xn * 1.10, ySurf + 0.155, z - 0.09, 0.006]
          ], 9, true, true);
        }
      }
      // Ventral lateral abdomen spines (3 short hooked spikes each flank)
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const z = -0.18 - k * 0.30;
          const xn = sx * 0.485;
          const ys = 0.50 + 0.30 * Math.sqrt(Math.max(0.08, 1 - Math.pow((z - AC[2]) / 0.64, 2)));
          g.addTube([
            [xn * 0.92, ys, z, 0.048],
            [xn * 1.10, ys + 0.05, z - 0.04, 0.030],
            [xn * 1.18, ys + 0.13, z - 0.10, 0.006]
          ], 8, true, true);
        }
      }
      // Spinnerets at the rear tip
      for (const sx of [-1, 1]) {
        g.addTube([
          [sx * 0.055, 0.43, -1.00, 0.062],
          [sx * 0.085, 0.365, -1.13, 0.046],
          [sx * 0.10, 0.285, -1.215, 0.018]
        ], 10, true, true);
      }
      g.addTube([[0, 0.35, -1.04, 0.052], [0, 0.275, -1.155, 0.035], [0, 0.20, -1.215, 0.012]], 9, true, true);

      // ---- 2. Segmented waist pedicel ----
      g.addLoft([
        { y: 0.38, rx: 0.105, rz: 0.105, oz: -0.03 },
        { y: 0.41, rx: 0.085, rz: 0.085, oz: -0.10 },
        { y: 0.44, rx: 0.10, rz: 0.10, oz: -0.18 },
        { y: 0.47, rx: 0.125, rz: 0.125, oz: -0.27 },
        { y: 0.50, rx: 0.13, rz: 0.13, oz: -0.34 }
      ], 18, 1, { capBot: true, capTop: true });

      // ---- 3. Sculpted armored cephalothorax (carapace shield) ----
      g.addSphere(0, 0.38, 0.26, 0.31, 0.235, 0.37, 30, 20, (dx, dy, dz) => {
        let m = 1.0;
        if (dy > 0.10) m += Math.pow(Math.max(0, 1 - Math.abs(dx) * 1.35), 1.5) * dy * 0.11;
        const gr = Math.abs(Math.sin((dz + dx * 0.35) * 4.6));
        m -= Math.pow(gr, 8) * 0.050 * Math.max(0, dy + 0.25);
        if (dz > 0.60) m *= 0.94;
        if (dy < -0.35) m *= 1 - smooth01((-dy - 0.35) / 0.65) * 0.16;
        return m;
      });
      // Raised cephalothorax foveal groove & dorsal shield keel
      g.addTube([[0, 0.61, 0.14, 0.030], [0, 0.635, 0.30, 0.040], [0, 0.615, 0.44, 0.030]], 8, true, true);
      // Overhanging brow armor ridge above the eyes
      g.addTube([
        [-0.215, 0.475, 0.430, 0.042], [-0.130, 0.530, 0.520, 0.042], [0, 0.552, 0.565, 0.038],
        [0.130, 0.530, 0.520, 0.042], [0.215, 0.475, 0.430, 0.042]
      ], 12, true, true);
      // 6 small frontal ocelli bump domes (clustered in 3 pairs with raised sockets)
      const ocelli = [
        [ 0.052, 0.452, 0.588, 0.044],
        [-0.052, 0.452, 0.588, 0.044],
        [ 0.128, 0.452, 0.552, 0.036],
        [-0.128, 0.452, 0.552, 0.036],
        [ 0.198, 0.432, 0.482, 0.028],
        [-0.198, 0.432, 0.482, 0.028]
      ];
      for (const [ex, ey, ez, er] of ocelli) {
        g.addSphere(ex, ey - 0.008, ez - 0.022, er * 1.32, er * 1.20, er * 0.85, 12, 8);
        g.addSphere(ex, ey, ez, er, er, er * 0.92, 14, 10);
      }

      // ---- 4. Chelicerae, curved jagged venomous fangs & jointed pedipalps ----
      for (const s of [-1, 1]) {
        // Chelicera basal bulb & armored sheath plate
        g.addSphere(s * 0.125, 0.295, 0.515, 0.098, 0.108, 0.108, 16, 11, (dx, dy, dz) => 1 + Math.max(0, dy) * 0.08);
        g.addTube([[s * 0.09, 0.365, 0.47, 0.062], [s * 0.165, 0.345, 0.565, 0.050], [s * 0.205, 0.275, 0.655, 0.034]], 10, true, true);
        // Fang centerline [x, y, z, r]
        const fang = [
          [s * 0.125, 0.305, 0.575, 0.074],
          [s * 0.170, 0.262, 0.670, 0.060],
          [s * 0.186, 0.196, 0.762, 0.044],
          [s * 0.158, 0.118, 0.832, 0.030],
          [s * 0.095, 0.062, 0.868, 0.017],
          [s * 0.040, 0.040, 0.866, 0.006]
        ];
        g.addTube(fang, 14, true, true);
        // Jagged inner serration teeth along the fang's concave edge
        for (let k = 1; k <= 4; k++) {
          const t = k / 5;
          const idx = t * (fang.length - 1);
          const i0 = Math.floor(idx), f = idx - i0;
          const a = fang[i0], b = fang[Math.min(fang.length - 1, i0 + 1)];
          const fx = a[0] + (b[0] - a[0]) * f, fy = a[1] + (b[1] - a[1]) * f, fz = a[2] + (b[2] - a[2]) * f;
          const fr = a[3] + (b[3] - a[3]) * f;
          g.addTube([
            [fx - s * fr * 0.45, fy - fr * 0.25, fz + fr * 0.25, 0.020 - k * 0.002],
            [fx - s * (fr * 0.55 + 0.045), fy - fr * 0.55 - 0.030, fz + fr * 0.20, 0.012],
            [fx - s * (fr * 0.50 + 0.062), fy - fr * 0.50 - 0.060, fz + fr * 0.05, 0.003]
          ], 6, true, true);
        }
        // Jointed pedipalp (3 segments with knuckle joints & sensory spines)
        const pp0 = [s * 0.235, 0.305, 0.435], pp1 = [s * 0.375, 0.275, 0.600], pp2 = [s * 0.365, 0.170, 0.785], pp3 = [s * 0.275, 0.085, 0.895];
        g.addTube([[pp0[0], pp0[1], pp0[2], 0.058], [(pp0[0] + pp1[0]) * 0.5, 0.30, (pp0[2] + pp1[2]) * 0.5, 0.050], [pp1[0], pp1[1], pp1[2], 0.040]], 11, true, true);
        g.addSphere(pp1[0], pp1[1], pp1[2], 0.054, 0.054, 0.054, 11, 8);
        g.addTube([[pp1[0], pp1[1], pp1[2], 0.040], [(pp1[0] + pp2[0]) * 0.5 + s * 0.02, 0.235, (pp1[2] + pp2[2]) * 0.5, 0.035], [pp2[0], pp2[1], pp2[2], 0.028]], 10, true, true);
        g.addSphere(pp2[0], pp2[1], pp2[2], 0.040, 0.040, 0.040, 10, 7);
        g.addTube([[pp2[0], pp2[1], pp2[2], 0.028], [(pp2[0] + pp3[0]) * 0.5 + s * 0.015, 0.125, (pp2[2] + pp3[2]) * 0.5, 0.022], [pp3[0], pp3[1], pp3[2], 0.006]], 9, true, true);
        // Small pedipalp spines
        g.addTube([[pp1[0], pp1[1] + 0.03, pp1[2], 0.020], [pp1[0] + s * 0.04, pp1[1] + 0.10, pp1[2] + 0.01, 0.004]], 6, true, true);
        g.addTube([[pp0[0] + s * 0.04, pp0[1] + 0.03, pp0[2] + 0.06, 0.020], [pp0[0] + s * 0.075, pp0[1] + 0.10, pp0[2] + 0.115, 0.004]], 6, true, true);
      }

      // ---- 5. Eight high-detail multi-segment spiny chitin legs (coxa, femur, patella, tibia, tarsus) ----
      const zRoots = [0.37, 0.21, 0.04, -0.13];
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const zR = zRoots[i];
          const spread = 0.26 + ((i === 1 || i === 2) ? 0.16 : 0.05);
          const dirZ = (1.5 - i) * 0.22;
          const dirS = dirZ >= 0 ? 1 : -1;
          const kneeY = 0.92 + (i === 1 || i === 2 ? 0.035 : 0);

          // Joint positions (mirrored on X by side s)
          const R0 = [s * 0.215, 0.385, zR * 0.86 + 0.035];
          const C1 = [s * 0.475, 0.455, zR + dirZ * 0.20];
          const FM = [s * 0.615, 0.610, zR + dirZ * 0.40];
          const K0 = [s * (0.80 + spread * 0.40), 0.820 + (kneeY - 0.92) * 0.4, zR + dirZ * 0.63];
          const K1 = [s * (0.92 + spread * 0.45), kneeY, zR + dirZ * 0.84];
          const TM = [s * (1.10 + spread * 0.50), 0.640, zR + dirZ * 1.10];
          const A0 = [s * (1.235 + spread * 0.53), 0.340 + (i % 2) * 0.028, zR + dirZ * 1.34];
          const TM2 = [s * (1.31 + spread * 0.56), 0.150, zR + dirZ * 1.51];
          const FT = [s * (1.36 + spread * 0.58), 0.020, zR + dirZ * 1.63];

          // Coxa (hip segment) with basal condyle
          g.addSphere(R0[0], R0[1], R0[2], 0.108, 0.100, 0.106, 14, 10);
          g.addTube([[R0[0], R0[1], R0[2], 0.090], [(R0[0] + C1[0]) * 0.5, 0.415, (R0[2] + C1[2]) * 0.5, 0.084], [C1[0], C1[1], C1[2], 0.074]], 12, true, true);
          g.addSphere(C1[0], C1[1], C1[2], 0.084, 0.082, 0.084, 12, 8);
          // Femur (long powerful upper segment)
          g.addTube([[C1[0], C1[1], C1[2], 0.074], [FM[0], FM[1], FM[2], 0.069], [K0[0], K0[1], K0[2], 0.062], [K1[0], K1[1], K1[2], 0.056]], 12, true, true);
          // Patella (knee knuckle + short elbow segment)
          g.addSphere(K0[0], K0[1], K0[2], 0.072, 0.070, 0.072, 12, 8);
          g.addSphere(K1[0], K1[1], K1[2], 0.076, 0.076, 0.076, 14, 9);
          g.addTube([[K1[0], K1[1], K1[2], 0.060], [K1[0] + (TM[0] - K1[0]) * 0.34, K1[1] - 0.07, K1[2] + dirZ * 0.085, 0.054]], 10, true, true);
          // Tibia (descending shin segment)
          g.addTube([[K1[0] + (TM[0] - K1[0]) * 0.34, K1[1] - 0.07, K1[2] + dirZ * 0.085, 0.054], [TM[0], TM[1], TM[2], 0.048], [A0[0], A0[1], A0[2], 0.038]], 12, true, true);
          g.addSphere(A0[0], A0[1], A0[2], 0.052, 0.050, 0.052, 11, 8);
          // Tarsus (slender lower segment + grounded claw tip)
          g.addTube([[A0[0], A0[1], A0[2], 0.038], [TM2[0], TM2[1], TM2[2], 0.027], [FT[0], FT[1], FT[2], 0.014]], 10, true, true);
          // Hooked ground claw
          g.addTube([[FT[0], 0.034, FT[2], 0.020], [FT[0] + s * 0.004, 0.022, FT[2] + dirS * 0.065, 0.015], [FT[0] - s * 0.010, 0.005, FT[2] + dirS * 0.105, 0.005]], 8, true, true);

          // Spiny chitin barbs bristling along coxa, femur, patella & tibia
          const barb = (px, py, pz, dx, dy, dz, len, baseR) => {
            const l = Math.hypot(dx, dy, dz) || 1;
            g.addTube([
              [px, py, pz, baseR],
              [px + dx / l * len * 0.55, py + dy / l * len * 0.55, pz + dz / l * len * 0.55, baseR * 0.55],
              [px + dx / l * len, py + dy / l * len, pz + dz / l * len, 0.004]
            ], 6, true, true);
          };
          // Coxa spines (2)
          barb((R0[0] + C1[0]) * 0.5, 0.49, (R0[2] + C1[2]) * 0.5, s * 0.35, 1.0, -0.25, 0.105, 0.026);
          barb(C1[0], C1[1] + 0.065, C1[2], s * 0.25, 1.0, -0.35, 0.12, 0.028);
          // Femur spines (5 along the upper/outer ridge)
          for (let k = 0; k < 5; k++) {
            const t = 0.12 + k * 0.19;
            let px, py, pz, rx, ry, rz;
            if (t < 0.36) {
              const f = (t - 0.12) / 0.24;
              px = C1[0] + (FM[0] - C1[0]) * f; py = C1[1] + (FM[1] - C1[1]) * f; pz = C1[2] + (FM[2] - C1[2]) * f;
              rx = s * 0.52; ry = 0.78; rz = -0.32;
            } else if (t < 0.68) {
              const f = (t - 0.36) / 0.32;
              px = FM[0] + (K0[0] - FM[0]) * f; py = FM[1] + (K0[1] - FM[1]) * f; pz = FM[2] + (K0[2] - FM[2]) * f;
              rx = s * 0.42; ry = 0.86; rz = -0.28;
            } else {
              const f = (t - 0.68) / 0.24;
              px = K0[0] + (K1[0] - K0[0]) * f; py = K0[1] + (K1[1] - K0[1]) * f; pz = K0[2] + (K1[2] - K0[2]) * f;
              rx = s * 0.30; ry = 1.0; rz = -0.20;
            }
            const off = 0.055;
            barb(px, py + off, pz, rx, ry, rz, 0.11 + (k % 2) * 0.045, 0.026);
            if (k === 1 || k === 3) barb(px, py + 0.02, pz, s * 0.85, 0.45, -0.35, 0.085, 0.020);
          }
          // Patella crown spines (2)
          barb(K0[0], K0[1] + 0.058, K0[2], s * 0.15, 1.0, -0.28, 0.115, 0.026);
          barb(K1[0], K1[1] + 0.062, K1[2], s * 0.30, 1.0, 0.10, 0.125, 0.028);
          // Tibia spines (4 descending along trailing edge)
          for (let k = 0; k < 4; k++) {
            const f = 0.14 + k * 0.24;
            const f2 = Math.min(1, f * 1.05);
            const px = K1[0] + (TM[0] - K1[0]) * (0.34 + f2 * 0.66);
            const py = (K1[1] - 0.07) + (TM[1] - (K1[1] - 0.07)) * f2;
            const pz = (K1[2] + dirZ * 0.085) + (TM[2] - (K1[2] + dirZ * 0.085)) * f2;
            barb(px + s * 0.02, py + 0.02, pz, s * 0.55, 0.55, -0.62, 0.085 + (k % 2) * 0.035, 0.021);
          }
          // Tarsus dew spines (2)
          barb(TM2[0], TM2[1] + 0.02, TM2[2], s * 0.35, 0.55, -0.75, 0.065, 0.015);
          barb((TM2[0] + FT[0]) * 0.5, 0.085, (TM2[2] + FT[2]) * 0.5, s * 0.25, 0.45, -0.85, 0.05, 0.012);
        }
      }
      for (let k = 1; k < g.pos.length; k += 3) { if (g.pos[k] < 0.0) g.pos[k] = 0.0; }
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
    },

    // ==========================================================================
    // Sculpted Enemy Archetype Meshes (Pass 4 enemy rig + registration support)
    // ==========================================================================

    // Skeletal ribcage torso — exact hero_torso_male anchor & height (spine pivot origin, shoulder
    // joints at x = +-0.22 / y ~ 0.28, head pivot at y = 0.42, hip sockets y ~ -0.12, base y = -0.20).
    // 17 articulated vertebrae, 6 pairs of distinct curved ribs around a hollow thoracic cavity,
    // clavicles, scapulae, pelvic hip crest, and a diagonal weathered leather baldric.
    skeleton_torso() {
      const g = new GeomBuilder();
      // ---- 1. Articulated vertebral column (lumbar -> thoracic -> cervical) ----
      const nVert = 17;
      const spineAt = (t) => {
        const y = -0.158 + t * 0.555;             // -0.158 .. 0.397
        const z = -0.072 - Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.86) * 0.066
                + Math.pow(Math.max(0, (t - 0.74) / 0.26), 2) * 0.105;
        return [y, z];
      };
      for (let i = 0; i < nVert; i++) {
        const t = i / (nVert - 1);
        const [y, z] = spineAt(t);
        const sc = i < 5 ? 1.0 + (4 - i) * 0.03
                 : (i > 13 ? 0.78 - (i - 13) * 0.045 : 0.86 + Math.sin(((i - 5) / 8) * Math.PI) * 0.24);
        // Vertebral centrum
        g.addBoxBevel(0, y, z, 0.074 * sc, 0.026, 0.050 * sc, 0.010, 1);
        // Spinous process swept back & down (horizontal lumbar -> steep thoracic)
        const tilt = -0.10 - t * 0.55;
        g.addRotBoxBevel(0, y - 0.006, z - 0.042 * sc, 0.021, 0.030 * sc, 0.082 * sc, 0.008, tilt, 0, 0, 1, 0.55, 0.62);
        // Transverse processes + posterior articular facets
        for (const s of [-1, 1]) {
          g.addRotBox(s * 0.050 * sc, y, z - 0.008, 0.056 * sc, 0.018, 0.024, 0, 0, 0, -s * 0.26, 1, 0.6, 0.6);
          g.addSphere(s * 0.030 * sc, y + 0.010, z - 0.020 * sc, 0.017 * sc, 0.016 * sc, 0.018 * sc, 7, 5);
        }
        // Intervertebral disc pad filling the gap to the next vertebra
        if (i < nVert - 1) {
          const [yn, zn] = spineAt((i + 1) / (nVert - 1));
          g.addBoxBevel(0, (y + yn) * 0.5, (z + zn) * 0.5, 0.060 * sc, 0.012, 0.042 * sc, 0.004, 1);
        }
      }

      // ---- 2. Six pairs of curved ribs wrapping around a hollow thoracic cavity ----
      const ribYs = [0.300, 0.252, 0.200, 0.148, 0.096, 0.046];
      const ribRx = [0.118, 0.152, 0.183, 0.204, 0.216, 0.204];
      const ribRz = [0.092, 0.118, 0.140, 0.156, 0.162, 0.150];
      for (let r = 0; r < 6; r++) {
        const rx = ribRx[r], rz = ribRz[r];
        const yS = ribYs[r] + 0.038;            // ribs slope downward from the spine
        const drop = 0.030 + r * 0.012;
        const zC = 0.008;
        for (const s of [-1, 1]) {
          const pts = [];
          const N = 12;
          for (let k = 0; k <= N; k++) {
            const f = k / N;
            const u = 0.34 + f * 2.26;
            const bow = 1 + 0.045 * Math.sin(f * Math.PI);
            const x = s * rx * Math.sin(u) * bow;
            const z = zC - rz * Math.cos(u) * (0.96 + 0.04 * Math.sin(f * Math.PI));
            const y = yS - drop * Math.pow(f, 1.28) + 0.010 * Math.sin(f * Math.PI) * (r < 2 ? 1 : 0.3);
            pts.push([x, y, z, 0.0245 - f * 0.0075]);
          }
          g.addTube(pts, 10, true, true);
          // Costal cartilage tip curling toward the sternum (top two pairs reach the manubrium)
          const last = pts[pts.length - 1];
          const tipX = s * (r < 2 ? 0.034 : rx * 0.20);
          g.addTube([
            [last[0], last[1], last[2], 0.017],
            [s * rx * 0.32, last[1] - 0.012, zC + rz * 1.01, 0.015],
            [tipX, last[1] - 0.020 + (r < 2 ? 0.006 : 0.0), zC + rz * 1.035, 0.010]
          ], 8, true, true);
          // Bony rib head knob at the spine
          g.addSphere(pts[0][0], pts[0][1], pts[0][2], 0.032, 0.030, 0.032, 9, 6);
        }
      }

      // ---- 3. Sternum (manubrium, gladiolus, xiphoid) & sternoclavicular knobs ----
      g.addRotBoxBevel(0, 0.312, 0.148, 0.068, 0.072, 0.034, 0.012, 0.10, 0, 0, 1);
      g.addRotBoxBevel(0, 0.242, 0.164, 0.052, 0.070, 0.028, 0.010, 0.06, 0, 0, 1);
      g.addRotBoxBevel(0, 0.178, 0.173, 0.046, 0.060, 0.026, 0.010, 0.03, 0, 0, 1);
      g.addTube([[0, 0.150, 0.176, 0.020], [0, 0.118, 0.176, 0.014], [0, 0.088, 0.168, 0.005]], 7, true, true);
      for (const s of [-1, 1]) g.addSphere(s * 0.032, 0.338, 0.142, 0.025, 0.024, 0.025, 9, 6);

      // ---- 4. Clavicles, shoulder joints, scapulae & acromion spines ----
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.028, 0.335, 0.128, 0.024],
          [s * 0.085, 0.348, 0.126, 0.023],
          [s * 0.155, 0.340, 0.095, 0.023],
          [s * 0.205, 0.315, 0.050, 0.027],
          [s * 0.224, 0.292, 0.010, 0.030]
        ], 10, true, true);
        // Humeral head / shoulder joint
        g.addSphere(s * 0.228, 0.282, 0.0, 0.052, 0.050, 0.050, 14, 9);
        // Scapular spine + acromion process
        g.addTube([[s * 0.224, 0.296, 0.004, 0.026], [s * 0.205, 0.332, -0.045, 0.024], [s * 0.155, 0.318, -0.108, 0.022], [s * 0.095, 0.285, -0.128, 0.018]], 9, true, true);
        // Flat triangular scapula blade floating behind the ribcage (true mirrored profile, no negative scale)
        const sq = g.vertCount();
        addPrism(g, [[-0.052 * s, -0.070], [0.058 * s, -0.050], [0.066 * s, 0.045], [0.026 * s, 0.086], [-0.036 * s, 0.072]], 'z', -0.014, 0.014, 1);
        g.transformSince(sq, s * 0.132, 0.205, -0.142, -0.10, s * -0.34, s * 0.20, 1, 1, 1);
        // Glenoid neck linking scapula to the shoulder joint
        g.addTube([[s * 0.195, 0.272, -0.070, 0.028], [s * 0.215, 0.278, -0.030, 0.028], [s * 0.224, 0.282, -0.004, 0.030]], 9, true, true);
      }

      // ---- 5. Pelvic hip crest (ilium wings, sacrum, pubic arch, hip sockets) ----
      g.addRotBoxBevel(0, -0.118, -0.046, 0.095, 0.110, 0.050, 0.014, 0.22, 0, 0, 1, 0.55, 0.7);
      g.addTube([[0, -0.170, -0.056, 0.026], [0, -0.194, -0.060, 0.016], [0, -0.203, -0.066, 0.005]], 8, true, true);
      for (const s of [-1, 1]) {
        // Flared ilium wing blades hugging the flanks
        g.addRotBoxBevel(s * 0.128, -0.062, -0.006, 0.165, 0.118, 0.036, 0.014, -0.14, s * -0.42, s * 0.56, 1, 0.62, 0.75);
        // Curved iliac crest rim
        g.addTube([
          [s * 0.050, -0.030, 0.062, 0.024], [s * 0.115, -0.012, 0.056, 0.028],
          [s * 0.180, -0.038, 0.020, 0.026], [s * 0.222, -0.086, -0.030, 0.022]
        ], 10, true, true);
        // Anterior superior iliac spine knob
        g.addSphere(s * 0.196, -0.028, 0.040, 0.030, 0.028, 0.028, 10, 7);
        // Acetabulum (hip socket) knob where the thigh pivots
        g.addSphere(s * 0.132, -0.118, 0.004, 0.056, 0.052, 0.056, 14, 9);
        // Pubic arch & ischium ring
        g.addTube([[s * 0.128, -0.130, 0.030, 0.032], [s * 0.078, -0.160, 0.076, 0.028], [s * 0.020, -0.172, 0.094, 0.026]], 9, true, true);
        g.addTube([[s * 0.126, -0.140, -0.006, 0.034], [s * 0.090, -0.186, -0.036, 0.030], [s * 0.036, -0.190, -0.048, 0.026]], 9, true, true);
        g.addSphere(s * 0.096, -0.178, -0.030, 0.038, 0.034, 0.036, 10, 7);
        // Sacroiliac joint strut
        g.addTube([[s * 0.040, -0.100, -0.052, 0.026], [s * 0.090, -0.094, -0.040, 0.030], [s * 0.130, -0.078, -0.022, 0.032]], 8, true, true);
      }

      // ---- 6. Diagonal weathered leather baldric strap across the ribcage ----
      const torsoRx = (y) => 0.238 - Math.pow((y - 0.11) / 0.35, 2) * 0.075;
      const torsoRz = (y) => 0.172 - Math.pow((y - 0.10) / 0.38, 2) * 0.050;
      const chestZ = (x, y) => 0.016 + torsoRz(y) * Math.sqrt(Math.max(0.06, 1 - Math.pow(x / torsoRx(y), 2)));
      const strapPt = (u, off, out) => {
        const cx = -0.160 + u * 0.365;
        const cy = 0.318 - u * 0.415;
        const px = cx + 0.752 * off, py = cy + 0.66 * off;
        return [px, py, chestZ(px, py) + (out || 0.010)];
      };
      g.addCurvedShell(24, 5, (u, v) => strapPt(u, (v - 0.5) * 0.088, 0.010), 0.015, 1.0, false);
      // Stitched leather edge piping
      for (const s of [-1, 1]) {
        const edge = [];
        for (let k = 0; k <= 22; k++) {
          const p = strapPt(k / 22, s * 0.040, 0.025);
          edge.push([p[0], p[1], p[2], 0.0075]);
        }
        g.addTube(edge, 6, true, true);
      }
      // Brass/leather studs along the baldric
      for (let k = 1; k <= 9; k++) {
        if (k === 4 || k === 5) continue;
        const p = strapPt(k / 10, 0, 0.028);
        g.addSphere(p[0], p[1], p[2], 0.016, 0.016, 0.010, 8, 5);
      }
      // Forged iron buckle frame & tongue at mid-chest
      {
        const bp = strapPt(0.46, 0, 0.033);
        const bs = g.vertCount();
        g.addTorus(0, 0, 0, 0.052, 0.012, 22, 7);
        g.addBoxBevel(0, 0, -0.004, 0.014, 0.10, 0.014, 0.004, 1);
        g.transformSince(bs, bp[0], bp[1], bp[2], 0, 0, -0.86, 1, 1, 1);
      }
      // Curved shoulder strap draping the baldric over the right shoulder (front -> up -> back) + rivet
      g.addCurvedShell(12, 4, (u, v) => {
        const z = 0.112 - u * 0.232;
        const y = 0.318 + Math.sin(u * Math.PI) * 0.058 - Math.abs(v - 0.5) * 0.030;
        const x = -0.176 + (v - 0.5) * 0.088 - Math.sin(u * Math.PI) * 0.012;
        return [x, y, z];
      }, 0.016, 1.0, true);
      g.addSphere(-0.176, 0.372, 0.040, 0.022, 0.014, 0.022, 8, 5);
      // Tattered leather tail hanging from the left hip end of the baldric
      g.addCurvedShell(10, 4, (u, v) => {
        const s = (v - 0.5) * 2;
        const w = 0.046 * (1 - 0.10 * u) * (1 - 0.55 * Math.pow(u, 2.2));
        return [
          0.208 + s * w * 0.64,
          -0.095 - u * 0.135,
          0.086 + 0.034 * u + s * w * 0.76 + Math.sin(u * 4.2 + 0.4) * 0.020 * u
        ];
      }, 0.014, 1.0, false);
      // Weathered belt pouch hanging at the left hip
      g.addRotBoxBevel(0.252, -0.145, 0.048, 0.095, 0.105, 0.052, 0.018, 0.08, 1.15, -0.20, 1, 0.82, 0.82);
      g.addRotBoxBevel(0.258, -0.110, 0.070, 0.100, 0.050, 0.030, 0.012, 0.22, 1.15, -0.20, 1, 0.72, 0.8);
      g.addSphere(0.262, -0.126, 0.086, 0.017, 0.017, 0.011, 8, 5);
      return g.build();
    },

    // Sculpted skeletal limb (femur / humerus): extends downward from y = 0 to y = -0.438, matching
    // hero_thigh / hero_shin / hero_upper_arm joint anchors. Knobby proximal head, waisted three-ridged
    // bone shaft with swollen distal condyle knuckles, patellar knob & bony osteophyte spurs.
    skeleton_limb() {
      const g = new GeomBuilder();
      // Proximal articular head + trochanters
      g.addSphere(0.004, -0.012, -0.004, 0.070, 0.068, 0.072, 20, 14, (dx, dy, dz) => 1 + Math.sin(dx * 5.3 + dy * 4.1) * 0.035);
      g.addSphere(0.060, -0.004, 0.014, 0.042, 0.046, 0.044, 14, 10, (dx, dy, dz) => 1 + Math.sin(dx * 6 + dz * 5) * 0.05);
      g.addSphere(-0.052, -0.038, -0.018, 0.032, 0.038, 0.034, 12, 9);
      // Neck connecting head to shaft
      g.addLoft([
        { y: -0.020, rx: 0.070, rz: 0.074, oz: 0.000 },
        { y: -0.046, rx: 0.064, rz: 0.070, oz: 0.004 }
      ], 24, 1, { capBot: true, capTop: true });
      // Waisted mid-shaft with three longitudinal bony ridges
      g.addLoft([
        { y: -0.036, rx: 0.062, rz: 0.068, oz: 0.004, mod: (a) => 1 + 0.030 * Math.cos(a * 3 + 0.5) },
        { y: -0.075, rx: 0.052, rz: 0.058, oz: 0.008, mod: (a) => 1 + 0.045 * Math.cos(a * 3 + 0.5) },
        { y: -0.120, rx: 0.041, rz: 0.048, oz: 0.012, mod: (a) => 1 + 0.060 * Math.cos(a * 3 + 0.5) },
        { y: -0.170, rx: 0.034, rz: 0.041, oz: 0.015, mod: (a) => 1 + 0.072 * Math.cos(a * 3 + 0.5) },
        { y: -0.215, rx: 0.031, rz: 0.038, oz: 0.016, mod: (a) => 1 + 0.078 * Math.cos(a * 3 + 0.5) },
        { y: -0.262, rx: 0.035, rz: 0.042, oz: 0.013, mod: (a) => 1 + 0.070 * Math.cos(a * 3 + 0.5) },
        { y: -0.310, rx: 0.045, rz: 0.050, oz: 0.008, mod: (a) => 1 + 0.052 * Math.cos(a * 3 + 0.5) },
        { y: -0.352, rx: 0.058, rz: 0.060, oz: 0.002, mod: (a) => 1 + 0.032 * Math.cos(a * 3 + 0.5) },
        { y: -0.382, rx: 0.068, rz: 0.064, oz: -0.002 }
      ], 32, 1, { capBot: true, capTop: true });
      // Distal twin condyle knuckles + intercondylar fossa
      for (const s of [-1, 1]) {
        g.addSphere(s * 0.035, -0.392, -0.006, 0.042, 0.046, 0.056, 18, 12, (dx, dy, dz) => 1 + Math.sin(dy * 7 + dz * 4 + s) * 0.035);
        g.addSphere(s * 0.050, -0.386, 0.012, 0.028, 0.032, 0.036, 12, 9);
        // Epicondyle bumps
        g.addSphere(s * 0.069, -0.372, 0.000, 0.022, 0.026, 0.028, 10, 7);
      }
      g.addBoxBevel(0, -0.392, -0.010, 0.040, 0.050, 0.060, 0.014, 1);
      // Anterior patellar / trochlear knob
      g.addSphere(0, -0.362, 0.048, 0.036, 0.036, 0.030, 14, 10);
      // Bony osteophyte spurs & a healed fracture callus along the shaft
      g.addTube([[0.018, -0.235, -0.032, 0.022], [0.030, -0.262, -0.058, 0.015], [0.026, -0.292, -0.074, 0.005]], 8, true, true);
      g.addTube([[-0.040, -0.145, 0.012, 0.018], [-0.058, -0.160, 0.020, 0.012], [-0.068, -0.184, 0.018, 0.004]], 7, true, true);
      g.addSphere(-0.036, -0.318, 0.006, 0.034, 0.038, 0.034, 12, 9, (dx, dy, dz) => 1 + Math.sin(dy * 9 + dx * 5) * 0.09);
      return g.build();
    },

    // Battered iron-rimmed round wooden buckler (r = 0.30, centered on origin, facing +Z) with a domed
    // hammered iron boss, riveted rim (broken arcs at battle notches), planked seams, wood notches,
    // back grip bar & arm strap.
    skeleton_buckler() {
      const g = new GeomBuilder();
      const R0 = 0.30;
      // Battle notches around the perimeter: [centerAngle, angularHalfWidth, depth]
      const notches = [
        [0.62, 0.085, 0.052],
        [2.38, 0.105, 0.064],
        [4.46, 0.080, 0.046],
        [5.52, 0.060, 0.034]
      ];
      const radiusAt = (th) => {
        let r = R0;
        for (const [c, w, d] of notches) {
          const dd = Math.abs(wrapAngle(th - c));
          if (dd < w * 1.8) r -= d * Math.exp(-Math.pow(dd / w, 4));
        }
        return r;
      };

      // ---- 1. Domed wooden face with jagged battle-notch silhouette (thick closed shell) ----
      g.addCurvedShell(12, 60, (u, v) => {
        const th = u * Math.PI * 2;
        const rr = radiusAt(th) * (0.05 + v * 0.95);
        const dome = 0.034 + 0.062 * (1 - Math.pow(rr / R0, 2));
        // subtle planks grain ripple
        const grain = 0.0025 * Math.sin(u * Math.PI * 2 * 23 + v * 6) * v;
        return [Math.cos(th) * rr, Math.sin(th) * rr, dome + grain];
      }, 0.028, 1.0, true);

      // Carved plank seams (vertical stave joints following the dome curvature)
      for (const sx of [-0.170, -0.058, 0.058, 0.170]) {
        const yMax = Math.sqrt(Math.max(0.001, 0.288 * 0.288 - sx * sx));
        const path = [];
        for (let k = 0; k <= 10; k++) {
          const y = -yMax + (k / 10) * yMax * 2;
          const rr = Math.hypot(sx, y);
          const z = 0.034 + 0.062 * (1 - Math.pow(rr / R0, 2)) + 0.0015;
          path.push([sx, y, z, 0.0065]);
        }
        g.addTube(path, 6, true, true);
      }
      // Two battle-crack grooves across the planks
      g.addTube([[-0.235, 0.075, 0.040, 0.006], [-0.13, 0.098, 0.062, 0.007], [-0.03, 0.065, 0.083, 0.004]], 5, true, true);
      g.addTube([[0.175, -0.185, 0.044, 0.006], [0.115, -0.125, 0.069, 0.007], [0.075, -0.115, 0.078, 0.004]], 5, true, true);

      // ---- 2. Iron rim arcs (skipping notches, ends curled inward where the rim was torn away) ----
      const sorted = notches.slice().sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i], nxt = sorted[(i + 1) % sorted.length];
        const aStart = cur[0] + cur[1] * 1.12;
        const aEnd = (i === sorted.length - 1 ? nxt[0] + Math.PI * 2 : nxt[0]) - nxt[1] * 1.12;
        const pts = [];
        const N = 26;
        for (let k = 0; k <= N; k++) {
          const f = k / N;
          const a = aStart + (aEnd - aStart) * f;
          const endDist = Math.min(f, 1 - f);
          const curl = endDist < 0.06 ? 1 - endDist / 0.06 : 0;   // bent-in tips at torn ends
          const rr = 0.286 - curl * 0.020;
          pts.push([Math.cos(a) * rr, Math.sin(a) * rr, 0.045 - curl * 0.010, 0.027 - curl * 0.006]);
        }
        g.addTube(pts, 12, true, true);
      }
      // Riveted iron rim clamps (four diagonal forged plates)
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5 + Math.PI * 0.25;
        const cs = g.vertCount();
        g.addBoxBevel(0, 0, 0, 0.105, 0.050, 0.020, 0.008, 1);
        g.transformSince(cs, Math.cos(a) * 0.262, Math.sin(a) * 0.262, 0.066, 0, 0, a + Math.PI * 0.5, 1, 1, 1);
        g.addSphere(Math.cos(a) * 0.274, Math.sin(a) * 0.274, 0.078, 0.019, 0.019, 0.012, 8, 5);
        g.addSphere(Math.cos(a) * 0.242, Math.sin(a) * 0.242, 0.080, 0.019, 0.019, 0.012, 8, 5);
      }
      // Rim rivets (domed heads) around the intact arcs
      for (let k = 0; k < 22; k++) {
        const a = (k / 22) * Math.PI * 2;
        let inNotch = false;
        for (const [c, w] of notches) if (Math.abs(wrapAngle(a - c)) < w * 1.45) inNotch = true;
        if (inNotch) continue;
        g.addSphere(Math.cos(a) * 0.286, Math.sin(a) * 0.286, 0.073, 0.017, 0.017, 0.012, 9, 6);
      }

      // ---- 3. Hammered central iron boss, flange ring & rivets ----
      g.addSphere(0, 0, 0.090, 0.112, 0.112, 0.086, 28, 18, (dx, dy, dz) => {
        if (dz < 0.05) return 0.94;
        return 1 + Math.sin(dx * 9 + dy * 7) * 0.022 + Math.cos(dx * 14 - dy * 11) * 0.012;
      });
      // Boss flange ring seated on the wood
      g.addTorus(0, 0, 0.086, 0.122, 0.020, 36, 10);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        g.addSphere(Math.cos(a) * 0.135, Math.sin(a) * 0.135, 0.090, 0.016, 0.016, 0.012, 8, 5);
      }
      // Four short forged iron straps radiating from the boss flange
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5 + Math.PI * 0.25;
        const st = g.vertCount();
        g.addBoxBevel(0, 0, 0, 0.105, 0.046, 0.016, 0.006, 1);
        g.transformSince(st, Math.cos(a) * 0.195, Math.sin(a) * 0.195, 0.072, 0, 0, a, 1, 1, 1);
        g.addSphere(Math.cos(a) * 0.232, Math.sin(a) * 0.232, 0.080, 0.014, 0.014, 0.010, 8, 5);
      }
      // Raised iron boss stud / spike button
      g.addSphere(0, 0, 0.172, 0.028, 0.028, 0.022, 12, 8);
      g.addTorus(0, 0, 0.166, 0.044, 0.011, 18, 7);

      // ---- 4. Back side: leather-wrapped grip bar, iron risers & padded arm strap ----
      g.addSphere(0.012, 0.0, -0.004, 0.085, 0.085, 0.030, 14, 9);
      for (const sy of [-0.105, 0.105]) g.addBoxBevel(0.015, sy, -0.032, 0.075, 0.042, 0.060, 0.012, 1);
      g.addTube([[0.015, -0.155, -0.048, 0.026], [0.015, -0.075, -0.060, 0.028], [0.015, 0.075, -0.060, 0.028], [0.015, 0.155, -0.048, 0.026]], 12, true, true);
      for (const sy of [-0.07, 0.0, 0.07]) g.addTorus(0.015, sy, -0.060, 0.030, 0.007, 12, 6);
      g.addTube([[-0.035, -0.125, -0.036, 0.018], [-0.120, -0.060, -0.078, 0.022], [-0.130, 0.060, -0.078, 0.022], [-0.035, 0.125, -0.036, 0.018]], 10, true, true);
      return g.build();
    },

    // Layered draped tattered hooded cultist robe — hero_torso_male anchor (spine pivot origin,
    // shoulders y ~ 0.28, cowl collar around the neck/head pivot y ~ 0.42, flared ragged skirt to y ~ -0.42).
    // Pleated under-tunic, flared pleated overskirt with tattered hem, shoulder mantle with V-dipped front,
    // layered scalloped capelet, raised cowl collar + drooping pointed hood, braided rope belt sash with
    // hanging tassels, hanging ritual talisman (iron ring, bone fang, medallion, beads) & tattered streamers.
    cultist_robe() {
      const g = new GeomBuilder();

      // ---- 1. Pleated under-tunic body ----
      g.addLoft([
        { y: -0.335, rx: 0.245, rz: 0.195, mod: (a) => 1.0 + 0.060 * Math.sin(a * 9 + 0.5) },
        { y: -0.220, rx: 0.208, rz: 0.162, mod: (a) => 1.0 + 0.055 * Math.sin(a * 9 + 0.3) },
        { y: -0.100, rx: 0.172, rz: 0.126, mod: (a) => 1.0 + 0.040 * Math.sin(a * 10 + 0.2) },
        { y:  0.020, rx: 0.168, rz: 0.121, mod: (a) => 1.0 + 0.035 * Math.sin(a * 11) },
        { y:  0.150, rx: 0.200, rz: 0.138, mod: (a) => 1.0 + 0.030 * Math.sin(a * 12 + 0.4) },
        { y:  0.260, rx: 0.222, rz: 0.146, mod: (a) => 1.0 + 0.018 * Math.sin(a * 10 + 0.2) },
        { y:  0.345, rx: 0.155, rz: 0.115 },
        { y:  0.405, rx: 0.086, rz: 0.080 }
      ], 40, 1, { capBot: true, capTop: true });
      // Raised vertical pleat tubes down the visible chest V
      for (const sx of [-0.075, -0.028, 0.028, 0.075]) {
        const xb = sx, xt = sx * 1.18;
        g.addTube([
          [xb, -0.02, 0.120 + (0.03 - Math.abs(sx) * 0.25), 0.014],
          [sx * 1.05, 0.10, 0.165 - Math.abs(sx) * 0.28, 0.015],
          [xt, 0.21, 0.168 - Math.abs(sx) * 0.30, 0.013]
        ], 7, true, true);
      }

      // ---- 2. Flared overskirt with tattered ragged hem ----
      g.addCurvedShell(18, 48, (u, v) => {
        const a = u * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const tat = Math.pow(Math.abs(Math.sin(u * Math.PI * 2 * 7.0 + 0.4)), 2.6);
        const tat2 = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 13.0 + 1.1);
        const saPos = Math.max(0, sa);
        const hemY = -0.342 - 0.080 * tat - 0.040 * tat2 + 0.055 * saPos * Math.pow(saPos, 1.5);
        const y = -0.045 + (hemY + 0.045) * v;
        const flare = Math.pow(v, 0.86);
        const pleat = (0.006 + 0.040 * v) * Math.sin(a * 11 + Math.sin(v * 3 + u * 22) * 0.4 + 0.5)
                    + (0.002 + 0.014 * v) * Math.sin(a * 17 - v * 4 + 1.2);
        const rx = 0.178 + 0.145 * flare + pleat;
        const rz = 0.127 + 0.115 * flare + pleat * 0.8;
        return [ca * rx, y + pleat * 0.30 * v, sa * rz];
      }, 0.024, 1.4);
      // Raised embroidered hem band along the overskirt (upper border piping just above the rags)
      {
        const band = [];
        for (let k = 0; k <= 44; k++) {
          const u = k / 44, a = u * Math.PI * 2, v = 0.80;
          const pleat = (0.006 + 0.040 * v) * Math.sin(a * 11 + Math.sin(v * 3 + u * 22) * 0.4 + 0.5)
                      + (0.002 + 0.014 * v) * Math.sin(a * 17 - v * 4 + 1.2);
          const rx = 0.178 + 0.145 * Math.pow(v, 0.86) + pleat + 0.010;
          const rz = 0.127 + 0.115 * Math.pow(v, 0.86) + pleat * 0.8 + 0.010;
          const hemY = -0.342 + 0.055 * Math.max(0, Math.sin(a));
          band.push([Math.cos(a) * rx, -0.045 + (hemY + 0.045) * v, Math.sin(a) * rz, 0.013]);
        }
        g.addTube(band, 8, false, false);
      }

      // ---- 3. Draped shoulder mantle / hooded cloak over chest & shoulders (open V front hem) ----
      const mantlePoint = (u, v, out) => {
        const a = u * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const front = smooth01((sa - 0.12) / 0.55);
        const side = Math.abs(ca);
        // tattered back hem trailing low, shorter front hem lifting into a V over the chest
        const hemBack = -0.020 - 0.070 * Math.pow(Math.abs(Math.sin(a * 8.5 + 0.7)), 2.2) - 0.036 * Math.sin(a * 15 + 0.3);
        const hemFront = 0.085 + 0.080 * Math.pow(side, 1.3) + 0.032 * Math.pow(Math.abs(Math.sin(a * 9.0)), 2.5) + 0.120 * Math.pow(Math.max(0, sa), 2.2);
        const hemY = hemBack * (1 - front) + hemFront * front;
        const y = 0.412 + (hemY - 0.412) * Math.pow(v, 0.92);
        const sh = smooth01(v / 0.34);
        const grow = smooth01((v - 0.34) / 0.66);
        const rx = 0.104 + 0.192 * Math.pow(sh, 0.72) + 0.042 * grow;
        const rz = 0.096 + 0.112 * Math.pow(sh, 0.78) + 0.022 * grow;
        const fold = (0.010 + 0.022 * v) * Math.sin(a * 9 + Math.sin(v * 6.0 + u * 14.0) * 0.7 + 0.4)
                   + (0.006 + 0.010 * v) * Math.sin(a * 15 - v * 5 + 1.2);
        return [ca * (rx + fold + out), y + fold * 0.30, sa * (rz + fold * 0.8 + out)];
      };
      g.addCurvedShell(18, 52, (u, v) => mantlePoint(u, v, 0), 0.026, 1.4);
      // Embroidered border piping along the mantle's tattered hem
      {
        const trim = [];
        for (let k = 0; k <= 50; k++) { const p = mantlePoint(k / 50, 1.0, 0.012); trim.push([p[0], p[1] + 0.008, p[2], 0.014]); }
        g.addTube(trim, 8, false, false);
      }
      // Front V-neck embroidered border bands (two raised cursive ribbons)
      for (const s of [-1, 1]) {
        const ribbon = [];
        for (let k = 0; k <= 12; k++) {
          const v = 0.30 + (k / 12) * 0.68;
          // columns just beside the front-center V opening
          const a = Math.PI * 0.5 + s * (0.36 + 0.10 * Math.sin(v * 4.5));
          const u = ((a / (Math.PI * 2)) % 1 + 1) % 1;
          const p = mantlePoint(u, v, 0.016);
          ribbon.push([p[0], p[1], p[2], 0.013]);
        }
        g.addTube(ribbon, 8, true, true);
      }

      // ---- 4. Layered scalloped shoulder capelet ----
      g.addCurvedShell(9, 46, (u, v) => {
        const a = u * Math.PI * 2;
        const front = Math.max(0, Math.sin(a));
        const scallop = Math.pow(Math.abs(Math.sin(u * Math.PI * 2 * 7.0 + 0.4)), 2.5);
        const endY = 0.225 + 0.060 * front - 0.042 * scallop - 0.018 * Math.cos(a * 13.0);
        const y = 0.416 + (endY - 0.416) * Math.pow(v, 0.95);
        const sh = smooth01(v);
        const fold = 0.010 * v * Math.sin(a * 11 + 0.8 + v * 2.2) + 0.005 * v * Math.sin(a * 19 - v * 3);
        const rx = 0.112 + 0.205 * Math.pow(sh, 0.72) + 0.014 + fold;
        const rz = 0.098 + 0.128 * Math.pow(sh, 0.76) + 0.012 + fold * 0.8;
        return [Math.cos(a) * rx, y + fold * 0.2, Math.sin(a) * rz];
      }, 0.020, 1.3);
      {
        const hem2 = [];
        for (let k = 0; k <= 44; k++) {
          const u = k / 44, a = u * Math.PI * 2;
          const front = Math.max(0, Math.sin(a));
          const scallop = Math.pow(Math.abs(Math.sin(u * Math.PI * 2 * 7.0 + 0.4)), 2.5);
          const endY = 0.225 + 0.060 * front - 0.042 * scallop - 0.018 * Math.cos(a * 13.0);
          const rx = 0.112 + 0.205 + 0.026, rz = 0.098 + 0.128 + 0.024;
          hem2.push([Math.cos(a) * rx, endY + 0.006, Math.sin(a) * rz, 0.010]);
        }
        g.addTube(hem2, 7, false, false);
      }

      // ---- 5. Raised cowl collar + draped pointed hood hanging behind the neck ----
      // Rolled cowl collar encircling the neck, rising higher at the back
      {
        const collar = [];
        for (let k = 0; k <= 34; k++) {
          const a = (k / 34) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const back = Math.max(0, -sa);
          const front = Math.max(0, sa);
          collar.push([
            ca * (0.128 + back * 0.030 - front * 0.018),
            0.425 + back * 0.052 - front * 0.030,
            sa * (0.122 + back * 0.040) - 0.018 - back * 0.010,
            0.028 + back * 0.008
          ]);
        }
        g.addTube(collar, 12, false, false);
      }
      // Flared cowl skirt ring under the roll
      g.addLoft([
        { y: 0.330, rx: 0.150, rz: 0.132, oz: -0.004 },
        { y: 0.385, rx: 0.132, rz: 0.122, oz: -0.010 },
        { y: 0.435, rx: 0.120, rz: 0.112, oz: -0.018, mod: (a) => 1 + Math.pow(Math.max(0, -Math.sin(a)), 2) * 0.26 - Math.pow(Math.max(0, Math.sin(a)), 2) * 0.16 }
      ], 32, 1, { capBot: true, capTop: true });
      // Drooping pointed hood shell hanging from the cowl down the upper back
      const hoodEval = (u, v) => {
        const s = (u - 0.5) * 2;
        const halfW = 0.156 * Math.pow(1 - v, 0.70) + 0.012;
        const fold = 0.020 * Math.cos(s * 2.2) * (1 - v * 0.55) + 0.010 * Math.sin(v * 11 + s * 3);
        return [
          s * halfW * (1 + 0.08 * Math.sin(v * 7 + 1.0)),
          0.452 - v * 0.43 - v * v * 0.055 - (1 - s * s) * 0.022,
          -0.088 - v * 0.082 - Math.pow(v, 2.1) * 0.052 - (1 - s * s) * 0.034 - fold * 0.6
        ];
      };
      g.addCurvedShell(16, 12, hoodEval, 0.026, 1.3);
      // Raised hood brim piping along both sides + pointed hood tip tassel
      for (const su of [0.0, 1.0]) {
        const brim = [];
        for (let k = 0; k <= 12; k++) { const p = hoodEval(su, k / 12); brim.push([p[0], p[1], p[2] - 0.010, 0.017]); }
        g.addTube(brim, 8, true, true);
      }
      g.addSphere(0.0, -0.036, -0.248, 0.030, 0.036, 0.030, 10, 7);
      g.addTube([[0, -0.058, -0.252, 0.020], [0.016, -0.115, -0.262, 0.016], [0.030, -0.165, -0.255, 0.008]], 8, true, true);

      // ---- 6. Braided rope belt sash, knot & hanging tassels ----
      const ropeLoop = (yBase, rx, rz, phase, tubeR) => {
        const pts = [];
        const N = 64;
        for (let k = 0; k <= N; k++) {
          const a = (k / N) * Math.PI * 2;
          const braid = 1 + 0.10 * Math.sin(a * 14 + phase + k * 0.25);
          pts.push([
            Math.cos(a) * rx * braid,
            yBase + 0.010 * Math.sin(a * 3 + phase) + 0.004 * Math.sin(a * 15 + phase),
            Math.sin(a) * rz * braid,
            tubeR * (0.90 + 0.14 * Math.sin(a * 16 + phase))
          ]);
        }
        g.addTube(pts, 9, true, true);
      };
      ropeLoop(-0.036, 0.206, 0.152, 0.0, 0.024);
      ropeLoop(-0.062, 0.218, 0.161, 1.7, 0.023);
      ropeLoop(-0.088, 0.230, 0.169, 3.1, 0.021);
      // Knot & loops at front-left hip (proud of the pleated overskirt)
      g.addSphere(-0.108, -0.060, 0.180, 0.052, 0.046, 0.044, 12, 9);
      g.addTorus(-0.132, -0.060, 0.184, 0.040, 0.017, 14, 8);
      g.addTorus(-0.082, -0.060, 0.190, 0.036, 0.016, 14, 8);
      // Two hanging rope ends with frayed tassels
      g.addTube([[-0.122, -0.086, 0.184, 0.022], [-0.138, -0.150, 0.204, 0.020], [-0.130, -0.225, 0.214, 0.018], [-0.144, -0.278, 0.218, 0.016]], 9, true, true);
      g.addTube([[-0.094, -0.086, 0.190, 0.021], [-0.076, -0.145, 0.208, 0.019], [-0.086, -0.205, 0.218, 0.017], [-0.074, -0.248, 0.224, 0.015]], 9, true, true);
      for (const [tx, ty, tz, seed] of [[-0.144, -0.292, 0.219, 1.2], [-0.074, -0.262, 0.225, 2.6]]) {
        g.addSphere(tx, ty + 0.018, tz, 0.024, 0.024, 0.024, 9, 6);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + seed;
          g.addTube([
            [tx, ty + 0.010, tz, 0.010],
            [tx + Math.cos(a) * 0.020, ty - 0.032, tz + Math.sin(a) * 0.016, 0.009],
            [tx + Math.cos(a) * 0.032, ty - 0.072 - (k % 2) * 0.012, tz + Math.sin(a) * 0.024, 0.004]
          ], 6, true, true);
        }
      }

      // ---- 7. Hanging ritual talisman at front-right hip ----
      // Cord with bone beads
      g.addTube([[0.098, -0.062, 0.164, 0.012], [0.104, -0.105, 0.184, 0.011], [0.108, -0.150, 0.196, 0.010], [0.110, -0.186, 0.202, 0.010]], 8, true, true);
      for (const [by, br] of [[-0.098, 0.020], [-0.132, 0.018], [-0.165, 0.017]]) g.addSphere(0.106, by, 0.190 + (by + 0.1) * 0.12, br, br, br, 10, 7);
      // Forged iron soul-ring
      g.addTorus(0.112, -0.200, 0.208, 0.034, 0.010, 20, 8);
      // Curved bone fang charm
      g.addTube([[0.078, -0.226, 0.212, 0.020], [0.060, -0.262, 0.216, 0.017], [0.050, -0.296, 0.213, 0.011], [0.050, -0.330, 0.205, 0.004]], 9, true, true);
      g.addSphere(0.078, -0.228, 0.212, 0.022, 0.018, 0.020, 9, 6);
      // Octagonal medallion with raised pentacle studs
      {
        const md = g.vertCount();
        g.addCylinder(0, 0, 0, 0.060, 0.060, 0.018, 8, true);
        g.transformSince(md, 0.140, -0.250, 0.208, Math.PI * 0.5, 0, 0, 1, 1, 1);
        g.addTorus(0.140, -0.250, 0.219, 0.048, 0.009, 20, 7);
        g.addSphere(0.140, -0.250, 0.220, 0.016, 0.016, 0.012, 8, 5);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + Math.PI * 0.5;
          g.addSphere(0.140 + Math.cos(a) * 0.032, -0.250 + Math.sin(a) * 0.032, 0.220, 0.010, 0.010, 0.008, 7, 4);
        }
      }
      // Short chain links connecting ring to medallion
      g.addTorus(0.124, -0.226, 0.212, 0.018, 0.006, 14, 6);

      // ---- 8. Tattered cloth streamers trailing off mantle & waist ----
      // [startX, startY, startZ, length, width, phase, driftX, driftZ, tangentX, tangentZ]
      const strips = [
        [ 0.286,  0.105,  0.030, 0.32, 0.150, 0.0, -0.024,  0.020, 0.28,  0.96],
        [-0.280,  0.095,  0.025, 0.35, 0.145, 1.0,  0.020,  0.010, 0.28, -0.96],
        [ 0.150, -0.010, -0.250, 0.32, 0.160, 2.0,  0.020, -0.030, 0.97,  0.24],
        [-0.155, -0.020, -0.244, 0.29, 0.150, 3.0, -0.020, -0.025, 0.97, -0.24],
        [ 0.030,  0.000,  0.166, 0.21, 0.115, 4.0,  0.012,  0.030, 0.985, -0.17],
        [-0.196,  0.010,  0.120, 0.24, 0.120, 5.0, -0.020,  0.020, 0.62,  0.78]
      ];
      for (const [sx, sy, sz, len, wid, ph, driftX, driftZ, tanX, tanZ] of strips) {
        g.addCurvedShell(9, 4, (u, v) => {
          const s = (v - 0.5) * 2;
          const taper = 1 - 0.55 * Math.pow(u, 1.6) - (u > 0.86 ? 0.30 * Math.sin(((u - 0.86) / 0.14) * Math.PI * 0.5) : 0);
          const w = wid * 0.5 * Math.max(0.10, taper) * (1 + 0.12 * Math.sin(u * 9 + ph));
          const drop = u * len * (1 + 0.16 * Math.max(0, s) * Math.sin(ph * 2.1 + u * 3.0));
          const billow = Math.sin(u * 5.5 + ph) * 0.020 * u;
          return [
            sx + s * w * tanX + driftX * u * u + billow * tanZ,
            sy - drop,
            sz + s * w * tanZ + driftZ * u + billow * tanX
          ];
        }, 0.014, 1.2, false);
      }

      // ---- 9. Tattered shoulder drape on the left arm opening & stitched chest sigil ----
      g.addCurvedShell(8, 6, (u, v) => {
        const s = (v - 0.5) * 2;
        return [
          0.268 - u * 0.060 + 0.026 * Math.sin(u * Math.PI) - Math.abs(s) * 0.016,
          0.295 - u * 0.275 - 0.050 * s * u,
          0.070 * s + 0.012 + 0.018 * Math.sin(u * 4.5 + v * 5.0)
        ];
      }, 0.014, 1.2, true);
      // Raised iron cult sigil brooch pinning the mantle at the right collar
      addRosetteFace(g, -0.118, 0.320, 0.142, 0.050, -0.42, 5);
      return g.build();
    }
  };

  // --------------------------------------------------------------------------
  // SOA.Meshes Public API
  // --------------------------------------------------------------------------
  const cache = Object.create(null);
  let _lastGl = null;

  SOA.Meshes = {
    GeomBuilder,
    upload: uploadMesh,
    destroy: deleteMesh,
    initialized: false,

    init(gl) {
      if (this.initialized) return;
      _lastGl = gl;
      const keys = Object.keys(RECIPES);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        cache[key] = uploadMesh(gl, RECIPES[key]());
      }
      // Upload any extra mesh recipes registered by sibling modules (e.g. src/02b_arch_clutter.js)
      const extras = SOA._extraMeshRecipes;
      if (extras) {
        const addExtra = (name, recipe) => {
          const fn = typeof recipe === 'function' ? recipe
                   : (recipe && typeof recipe.recipe === 'function' ? recipe.recipe
                   : (recipe && typeof recipe.fn === 'function' ? recipe.fn
                   : (recipe && typeof recipe.build === 'function' ? recipe.build : null)));
          if (!name || !fn || cache[name]) return;
          RECIPES[name] = fn;
          cache[name] = uploadMesh(gl, fn());
        };
        if (Array.isArray(extras)) {
          for (let i = 0; i < extras.length; i++) {
            const e = extras[i];
            if (Array.isArray(e)) addExtra(e[0], e[1]);
            else if (e && typeof e === 'object') addExtra(e.name, e.recipe || e.fn || e.build || e);
          }
        } else if (typeof extras === 'object') {
          const ekeys = Object.keys(extras);
          for (let i = 0; i < ekeys.length; i++) addExtra(ekeys[i], extras[ekeys[i]]);
        }
      }
      this.initialized = true;
    },

    // Register a new procedural mesh recipe at runtime (before or after init)
    register(name, recipeFn) {
      if (!name || typeof recipeFn !== 'function') return recipeFn;
      RECIPES[name] = recipeFn;
      if (this.initialized && _lastGl) cache[name] = uploadMesh(_lastGl, recipeFn());
      return recipeFn;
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
