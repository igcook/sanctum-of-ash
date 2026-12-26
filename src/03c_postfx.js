// ============================================================================
// Sanctum of Ash — AAA Diablo II: Resurrected WebGL2 Post-Processing & Night Sky
// ----------------------------------------------------------------------------
// SOA.PostFX:
//   init(gl)                                 -> compile GLSL ES 3.00 shaders, init state
//   resize(w, h)                             -> (re)allocate SSAO + 4-level Kawase bloom targets
//   isReady()                                -> true only when ALL shaders & FBOs are valid
//   renderTitleSky(gl, matInvVP, camPos, timeVal, emptyVAO)
//   renderPost(gl, hdrTex, depthTex, emptyVAO, opts)
//
// Passes:
//   1. Procedural stormy moonlit night sky dome (domain-warped fbm5 clouds,
//      backlit silver rim scattering, full moon + halo, twinkling stars, jagged
//      mountain ridges laced with cold blue-grey horizon mist).
//   2. 24-tap view-space hemisphere SSAO (golden-angle spiral + IGN, depth-aware
//      range check) + 2-pass separable 9-tap depth-preserving cross-bilateral blur.
//   3. 4-level Dual-Filter Kawase HDR bloom (bright soft-knee + firefly clamp,
//      4 downsample passes 1/2..1/16, 3 progressive tent upsample passes).
//   4. D2R filmic composite: molten heat haze, emissive-protected SSAO,
//      atmospheric depth mist, ACES filmic tone mapping, biome split-toning,
//      ink-black roll-off, chromatic aberration, cinematic vignette, film grain.
// ============================================================================
(function (global) {
  'use strict';
  const SOA = (global.SOA = global.SOA || {});

  // --------------------------------------------------------------------------
  // Biome catalogue (mode ids are also read by COMPOSITE_FS; 4 == molten)
  // --------------------------------------------------------------------------
  const BIOME_MODE = { title: 0, town: 1, cathedral: 2, catacombs: 3, molten: 4 };

  const GRADES = {
    title: {
      exposure: 1.24, bloom: 0.34, aoStrength: 0.92, aoPower: 1.25,
      shadowTint: [0.83, 0.90, 1.13], highlightTint: [1.10, 0.98, 0.86],
      crushBlacks: 0.32, saturation: 1.08, ca: 0.0024, grain: 0.028, heatHaze: 0.0,
      mistColor: [0.042, 0.056, 0.084], mist: [11.5, 40.0, 0.68]
    },
    town: {
      exposure: 1.26, bloom: 0.32, aoStrength: 0.92, aoPower: 1.28,
      shadowTint: [0.88, 0.95, 0.90], highlightTint: [1.10, 1.01, 0.86],
      crushBlacks: 0.20, saturation: 1.09, ca: 0.0024, grain: 0.026, heatHaze: 0.0,
      mistColor: [0.046, 0.054, 0.056], mist: [22.0, 86.0, 0.44]
    },
    cathedral: {
      exposure: 1.26, bloom: 0.36, aoStrength: 0.98, aoPower: 1.32,
      shadowTint: [0.82, 0.91, 1.14], highlightTint: [1.11, 0.98, 0.85],
      crushBlacks: 0.32, saturation: 1.10, ca: 0.0028, grain: 0.028, heatHaze: 0.0,
      mistColor: [0.048, 0.068, 0.100], mist: [20.0, 80.0, 0.52]
    },
    catacombs: {
      // TRUE D2R dark gothic slate-charcoal shadows (NO radioactive green cast)
      // against warm flickering amber torchlight.
      exposure: 1.32, bloom: 0.34, aoStrength: 0.98, aoPower: 1.30,
      shadowTint: [0.86, 0.90, 0.96], highlightTint: [1.10, 0.96, 0.84],
      crushBlacks: 0.30, saturation: 1.06, ca: 0.0028, grain: 0.030, heatHaze: 0.0,
      mistColor: [0.025, 0.027, 0.032], mist: [18.0, 72.0, 0.48]
    },
    molten: {
      // Deep obsidian-charcoal shadows vs incandescent volcanic gold-crimson highlights.
      exposure: 1.28, bloom: 0.42, aoStrength: 0.96, aoPower: 1.28,
      shadowTint: [0.92, 0.86, 0.90], highlightTint: [1.12, 0.96, 0.84],
      crushBlacks: 0.24, saturation: 1.12, ca: 0.0030, grain: 0.030, heatHaze: 1.0,
      mistColor: [0.085, 0.040, 0.020], mist: [20.0, 78.0, 0.46]
    }
  };

  // --------------------------------------------------------------------------
  // GLSL ES 3.00 Sources
  // --------------------------------------------------------------------------
  const POST_VS = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  const vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  gl_Position = vec4(p, 0.0, 1.0);
  v_uv = p * 0.5 + 0.5;
}`;

  // --------------------------------------------------------------------------
  // 1) Procedural stormy moonlit night sky dome
  // --------------------------------------------------------------------------
  const SKY_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform mat4 u_invVP;
uniform vec3 u_camPos;
uniform float u_time;
out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  float n = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    n += a;
    p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.07 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return s / n;
}

float fbm5(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  float n = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    n += a;
    p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.03 + vec2(17.3, 9.1);
    a *= 0.52;
  }
  return s / n;
}

float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  float a = hash12(vec2(i, 17.13));
  float b = hash12(vec2(i + 1.0, 17.13));
  return mix(a, b, u);
}

float ridgeNoise(float x) {
  float s = 0.0;
  float a = 0.55;
  for (int i = 0; i < 5; i++) {
    float v = noise1(x);
    float ridge = 1.0 - abs(v * 2.0 - 1.0);
    ridge = pow(ridge, 1.35);
    s += a * ridge;
    x = x * 2.13 + 11.3;
    a *= 0.52;
  }
  return s;
}

// Multi-octave domain-warped storm cloud field (scrolled gently by u_time)
float cloudField(vec2 q, float t) {
  vec2 wind = vec2(t * 0.0105, t * 0.0042);
  vec2 p = q * 0.62;
  vec2 w1 = vec2(
    fbm3(p * 0.85 + vec2(1.7, 9.2) + wind * 0.30),
    fbm3(p * 0.85 + vec2(8.3, 2.8) - wind * 0.24)
  ) - 0.5;
  vec2 rp = p + w1 * 1.05 + wind + vec2(0.0, t * 0.0009);
  float base = fbm5(rp);
  float detail = fbm3(rp * 2.55 + vec2(t * 0.0045, -t * 0.0032) - w1 * 1.35);
  float wisp = fbm3(rp * 5.4 + vec2(-t * 0.0075, t * 0.0036) + w1 * 2.1);
  return base * 0.74 + detail * 0.32 + wisp * 0.17 - 0.065;
}

float cloudDensity(float field) {
  return smoothstep(0.43, 0.65, field);
}

void main() {
  // Reconstruct world-space view ray from NDC
  vec4 wh = u_invVP * vec4(v_uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(wh.xyz / wh.w - u_camPos);
  float t = u_time;
  float elev = dir.y;
  float az = atan(dir.x, -dir.z);

  // ---- deep midnight-slate to cold indigo vertical zenith gradient ----
  vec3 zenithCol = vec3(0.014, 0.020, 0.036);
  vec3 midCol = vec3(0.030, 0.043, 0.068);
  vec3 horizonSky = vec3(0.045, 0.062, 0.095);
  float upT = pow(clamp(elev, 0.0, 1.0), 0.58);
  vec3 grad = mix(mix(horizonSky, midCol, smoothstep(0.0, 0.22, elev)), zenithCol, upT);
  grad += vec3(0.026, 0.038, 0.062) * exp(-max(elev, 0.0) * 7.5);

  // ---- obscured silver-blue full moon ----
  vec3 moonDir = normalize(vec3(-0.22, 0.34, -0.91));
  float cosM = clamp(dot(dir, moonDir), -1.0, 1.0);
  float ang = acos(cosM);
  vec3 mRight = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
  vec3 mUp = normalize(cross(mRight, moonDir));
  vec2 mp = vec2(dot(dir, mRight), dot(dir, mUp)) / 0.0225;
  float rM = length(mp);
  float disc = 1.0 - smoothstep(0.87, 1.04, rM);
  float mariaMask = 0.5;
  if (rM < 1.25) {
    float maria = fbm5(mp * 1.85 + vec2(3.7, 1.3));
    mariaMask = smoothstep(0.44, 0.66, maria);
  }
  float limb = 1.0 - 0.34 * pow(clamp(rM, 0.0, 1.0), 2.6);
  vec3 moonCore = vec3(2.25, 2.48, 2.95) * disc * limb * (1.0 - 0.34 * mariaMask);
  float limbRim = smoothstep(0.72, 0.96, rM) * disc;
  moonCore += vec3(0.22, 0.38, 0.72) * limbRim * 0.50;

  float haloNear = exp(-ang * 26.0) * 0.85 + exp(-ang * 7.5) * 0.45;
  float haloWide = exp(-ang * 2.4) * 0.22 + exp(-ang * 1.15) * 0.075;
  vec3 haloCol = vec3(0.52, 0.68, 0.98) * haloNear + vec3(0.16, 0.24, 0.44) * haloWide;

  // ---- subtle faint twinkling stars near zenith ----
  float starAcc = 0.0;
  vec2 sp = dir.xz / max(dir.y + 0.32, 0.09);
  for (int layer = 0; layer < 2; layer++) {
    float fl = float(layer);
    float sc = layer == 0 ? 27.0 : 49.0;
    vec2 g = sp * sc + vec2(fl * 23.1, fl * 11.7);
    vec2 id = floor(g);
    vec2 f = fract(g);
    float h = hash12(id + fl * 37.0 + 0.5);
    if (h > 0.78) {
      vec2 spos = vec2(hash12(id + 3.7), hash12(id + 9.1)) * 0.64 + 0.18;
      float sd = length(f - spos);
      float rad = 0.042 + 0.050 * hash12(id + 5.3);
      float core = smoothstep(rad, 0.0, sd);
      core *= core;
      float tw = 0.62 + 0.38 * sin(t * (1.6 + 3.0 * hash12(id + 1.9)) + h * 73.0);
      float bri = 0.20 + 1.55 * pow(hash12(id + 7.7), 3.0);
      starAcc += core * tw * bri;
    }
  }
  vec3 starCol = vec3(0.72, 0.84, 1.0) * starAcc;

  // ---- drifting domain-warped storm clouds with backlit scattering ----
  vec2 q = dir.xz / max(elev + 0.20, 0.10);
  float breakNoise = fbm3(q * 2.15 + vec2(11.3, 4.7) + vec2(t * 0.012, -t * 0.006));
  float breakR = 0.070 + 0.085 * breakNoise;
  float b0 = 1.0 - smoothstep(0.18, 1.0, ang / breakR);

  // 2 extra probes marching toward the moon (volumetric self-shadowing / rim)
  vec3 tm = moonDir - dir * cosM;
  float tmL = length(tm);
  vec3 mT = tmL > 0.0001 ? tm / tmL : vec3(0.0, 1.0, 0.0);
  vec3 probe1 = normalize(dir + mT * 0.075);
  vec3 probe2 = normalize(dir + mT * 0.165);
  vec2 q1 = probe1.xz / max(probe1.y + 0.20, 0.10);
  vec2 q2 = probe2.xz / max(probe2.y + 0.20, 0.10);

  float d0 = cloudDensity(cloudField(q, t));
  float d1 = cloudDensity(cloudField(q1, t));
  float d2 = cloudDensity(cloudField(q2, t));
  float b1 = 1.0 - smoothstep(0.18, 1.0, max(ang - 0.075, 0.0) / breakR);
  float b2 = 1.0 - smoothstep(0.18, 1.0, max(ang - 0.165, 0.0) / breakR);
  d0 *= mix(1.0, 0.10, b0);
  d1 *= mix(1.0, 0.10, b1);
  d2 *= mix(1.0, 0.10, b2);
  float cf = smoothstep(-0.03, 0.07, elev);
  d0 *= cf;
  d1 *= cf;
  d2 *= cf;

  float lightSum = d0 * 0.60 + d1 * 0.55 + d2 * 0.46;
  float lightT = exp(-lightSum * 2.35);
  float nearMoon = exp(-ang * 4.8);
  float cPos = max(cosM, 0.0);
  float phase = 0.30 + 0.52 * pow(cPos, 2.0) + 1.30 * pow(cPos, 16.0);
  float rim = clamp((d0 - d1) * 1.65 + (d0 - d2) * 0.75, 0.0, 1.0);
  float thickness = clamp(d0, 0.0, 1.0);

  vec3 cloudDark = vec3(0.011, 0.016, 0.030);
  vec3 cloudMid = vec3(0.028, 0.040, 0.068);
  vec3 cloudCol = mix(cloudMid, cloudDark, smoothstep(0.30, 0.95, thickness));
  cloudCol += vec3(0.45, 0.61, 0.94) * lightT * phase * (1.05 - 0.45 * thickness);
  cloudCol += vec3(0.62, 0.77, 1.0) * rim * (0.30 + 0.70 * nearMoon) * (0.40 + 0.60 * lightT) * 1.15;
  cloudCol += vec3(0.36, 0.50, 0.82) * nearMoon * (1.0 - smoothstep(0.15, 0.70, thickness)) * 0.55;
  float hMistN = fbm3(vec2(az * 2.6 + t * 0.012, elev * 8.0 + t * 0.02));
  vec3 horizonMistC = vec3(0.058, 0.084, 0.126) * (0.72 + 0.42 * hMistN);
  cloudCol = mix(horizonMistC, cloudCol, smoothstep(-0.01, 0.16, elev));

  float trans = exp(-d0 * 3.1);
  float starVis = smoothstep(0.10, 0.44, elev) * exp(-d0 * 7.0)
                * (1.0 - clamp(haloNear * 0.55 + haloWide * 2.2, 0.0, 0.95));

  // ---- high thin cirrus streaks drifting across clear breaks ----
  vec2 cp = dir.xz / max(elev + 0.20, 0.10) * 0.62;
  vec2 cwind = vec2(t * 0.016, t * 0.006);
  float cField = fbm3(vec2(cp.x * 1.15, cp.y * 2.35) + cwind * 1.4 + vec2(4.1, 2.7));
  float cirrus = smoothstep(0.50, 0.80, cField) * smoothstep(-0.02, 0.14, elev);
  vec3 cirrusCol = vec3(0.062, 0.082, 0.128) + vec3(0.17, 0.23, 0.36) * nearMoon;

  vec3 skyClear = grad + haloCol + moonCore + starCol * starVis + cirrusCol * cirrus * 0.85;
  vec3 col = mix(cloudCol, skyClear, trans);
  col += vec3(0.42, 0.56, 0.92) * (haloNear * 0.55 + haloWide * 0.9) * (1.0 - trans);

  // ---- distant jagged mountain ridges ----
  float azWarp = noise1(az * 1.9 + 3.7) - 0.5;
  float rFar = ridgeNoise(az * 4.6 + 13.1 + azWarp * 0.9);
  float rFar2 = ridgeNoise(az * 12.5 + 41.0 + azWarp * 2.2);
  float hFar = 0.028 + 0.056 * rFar * (0.62 + 0.58 * noise1(az * 2.3 + 8.1)) + 0.020 * rFar2 * rFar;
  float rNear = ridgeNoise(az * 6.2 + 4.3 + azWarp * 1.4);
  float rNear2 = ridgeNoise(az * 17.0 + 19.7 + azWarp * 2.6);
  float hNear = 0.003 + 0.050 * rNear * (0.58 + 0.62 * noise1(az * 3.1 + 1.9)) + 0.020 * rNear2 * rNear;

  float azMoon = atan(moonDir.x, -moonDir.z);
  float dAz = abs(atan(sin(az - azMoon), cos(az - azMoon)));
  float moonAzGlow = exp(-dAz * 2.8) * 0.65 + exp(-dAz * 9.0) * 0.35;

  if (elev < hFar) {
    float depthT = clamp((hFar - elev) / 0.085, 0.0, 1.0);
    float rockF = 0.82 + 0.36 * noise1(az * 31.0 + elev * 140.0);
    vec3 farCol = mix(vec3(0.060, 0.086, 0.128), vec3(0.024, 0.036, 0.061), smoothstep(0.0, 0.62, depthT));
    farCol *= rockF;
    farCol += vec3(0.060, 0.082, 0.125) * moonAzGlow * exp(-depthT * 3.6);
    col = mix(col, farCol, smoothstep(0.0, 0.0035, hFar - elev));
    if (elev < hNear) {
      float dn = clamp((hNear - elev) / 0.07, 0.0, 1.0);
      float rockN = 0.84 + 0.34 * noise1(az * 41.0 + elev * 190.0);
      vec3 nearCol = mix(vec3(0.023, 0.032, 0.054), vec3(0.0075, 0.0105, 0.0195), smoothstep(0.0, 0.55, dn));
      nearCol *= rockN;
      float crest = smoothstep(0.0, 0.004, hNear - elev) * (1.0 - smoothstep(0.004, 0.013, hNear - elev));
      nearCol += vec3(0.10, 0.14, 0.22) * crest * (0.10 + 0.90 * moonAzGlow) * 0.80;
      col = mix(col, nearCol, smoothstep(0.0, 0.0028, hNear - elev));
    }
  }

  // ---- cold atmospheric blue-grey horizon mist ----
  float mistNoise = fbm3(vec2(az * 3.4 + t * 0.014, elev * 9.0 - t * 0.026));
  float mistBand = exp(-abs(elev) * 11.0);
  vec3 mistCol = mix(vec3(0.050, 0.072, 0.108), vec3(0.088, 0.120, 0.175), mistNoise) * (0.85 + 0.45 * moonAzGlow);
  float mistMix = clamp(mistBand * (0.28 + 0.50 * mistNoise), 0.0, 0.58);
  col = mix(col, mistCol, mistMix);

  // tiny dither to kill HDR gradient banding
  col += (hash12(gl_FragCoord.xy + vec2(3.17, 9.41)) - 0.5) * 0.0018;
  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

  // --------------------------------------------------------------------------
  // 2a) 24-tap depth-aware golden-angle hemisphere SSAO
  // --------------------------------------------------------------------------
  const SSAO_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_depth;
uniform vec4 u_projParams; // x = proj[0], y = proj[5], z = proj[10], w = proj[14]
uniform float u_radius;
uniform float u_bias;
uniform float u_intensity;
out vec4 fragColor;

const int TAPS = 24;
const float GOLDEN_ANGLE = 2.399963229728653;

vec3 reconstructView(vec2 uv, float depth) {
  float ndcZ = depth * 2.0 - 1.0;
  // OpenGL perspective: viewZ positive distance along -Z camera axis
  float viewZ = u_projParams.w / (ndcZ + u_projParams.z);
  float x = (uv.x * 2.0 - 1.0) * viewZ / u_projParams.x;
  float y = (uv.y * 2.0 - 1.0) * viewZ / u_projParams.y;
  return vec3(x, y, -viewZ);
}

void main() {
  float depth = texture(u_depth, v_uv).r;
  vec3 viewPos = reconstructView(v_uv, depth);
  // screen-space derivatives are evaluated in uniform control flow
  vec3 nRaw = cross(dFdx(viewPos), dFdy(viewPos));
  float nLen = length(nRaw);
  vec3 normal = nLen > 1e-8 ? nRaw / nLen : vec3(0.0, 0.0, 1.0);
  if (normal.z < 0.0) normal = -normal;

  if (depth >= 0.9999) {
    fragColor = vec4(1.0);
    return;
  }

  // Interleaved gradient noise rotation
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float rot = ign * 6.283185307179586;
  vec3 helper = abs(normal.z) < 0.92 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 t0 = normalize(cross(helper, normal));
  vec3 b0 = cross(normal, t0);
  float cr = cos(rot);
  float sr = sin(rot);
  vec3 T = t0 * cr + b0 * sr;
  vec3 B = -t0 * sr + b0 * cr;

  float occ = 0.0;
  float soft = 0.035;
  for (int i = 0; i < TAPS; i++) {
    float fi = float(i);
    float tt = (fi + 0.5) / float(TAPS);
    float rr = sqrt(tt);
    float zz = sqrt(max(1.0 - tt, 0.0));
    float phi = fi * GOLDEN_ANGLE;
    vec3 hemi = vec3(cos(phi) * rr, sin(phi) * rr, zz);
    vec3 spos = viewPos + (T * hemi.x + B * hemi.y + normal * hemi.z) * u_radius;
    float invW = 1.0 / max(-spos.z, 1e-4);
    vec2 suv = vec2(spos.x * u_projParams.x, spos.y * u_projParams.y) * invW * 0.5 + 0.5;
    if (suv.x <= 0.0 || suv.x >= 1.0 || suv.y <= 0.0 || suv.y >= 1.0) continue;
    float sd = texture(u_depth, suv).r;
    if (sd >= 0.9999) continue;
    vec3 bpos = reconstructView(suv, sd);
    float rangeCheck = smoothstep(0.0, 1.0, u_radius / max(abs(viewPos.z - bpos.z), 0.001));
    float occluder = smoothstep(spos.z + u_bias - soft, spos.z + u_bias + soft, bpos.z);
    vec3 delta = bpos - viewPos;
    float dist = length(delta);
    float ndl = max(dot(normal, delta / max(dist, 1e-4)), 0.0);
    float falloff = 1.0 - smoothstep(u_radius * 0.65, u_radius * 1.35, dist);
    occ += occluder * rangeCheck * falloff * (0.35 + 0.65 * ndl) * (1.0 - 0.35 * tt);
  }
  float ao = 1.0 - clamp((occ / float(TAPS)) * u_intensity, 0.0, 1.0);
  ao = pow(ao, 1.2);
  fragColor = vec4(ao, ao, ao, 1.0);
}`;

  // --------------------------------------------------------------------------
  // 2b) 9-tap separable depth-preserving cross-bilateral SSAO blur
  // --------------------------------------------------------------------------
  const SSAO_BLUR_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_ssao;
uniform sampler2D u_depth;
uniform vec4 u_projParams;
uniform vec2 u_dir;
uniform float u_depthThreshold;
out vec4 fragColor;

float linearZ(float d) {
  float ndcZ = d * 2.0 - 1.0;
  return u_projParams.w / (ndcZ + u_projParams.z);
}

void main() {
  const float W[5] = float[5](0.1887, 0.1702, 0.1248, 0.0745, 0.0361);
  float dCenter = texture(u_depth, v_uv).r;
  if (dCenter >= 0.9999) {
    fragColor = vec4(1.0);
    return;
  }
  float z0 = linearZ(dCenter);
  float lo = u_depthThreshold * 0.78;
  float hi = u_depthThreshold;

  float sum = texture(u_ssao, v_uv).r * W[0];
  float wsum = W[0];
  for (int i = 1; i < 5; i++) {
    float fi = float(i);
    float wi = W[i];
    vec2 off = u_dir * fi;
    vec2 uvP = v_uv + off;
    float dP = texture(u_depth, uvP).r;
    if (dP < 0.9999) {
      float wP = wi * (1.0 - smoothstep(lo, hi, abs(linearZ(dP) - z0)));
      sum += texture(u_ssao, uvP).r * wP;
      wsum += wP;
    }
    vec2 uvN = v_uv - off;
    float dN = texture(u_depth, uvN).r;
    if (dN < 0.9999) {
      float wN = wi * (1.0 - smoothstep(lo, hi, abs(linearZ(dN) - z0)));
      sum += texture(u_ssao, uvN).r * wN;
      wsum += wN;
    }
  }
  float ao = sum / max(wsum, 1e-4);
  fragColor = vec4(ao, ao, ao, 1.0);
}`;

  // --------------------------------------------------------------------------
  // 3a) HDR bright pass with soft-knee threshold + firefly clamp
  // --------------------------------------------------------------------------
  const BRIGHT_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_threshold;
uniform float u_fireflyCap;
out vec4 fragColor;

void main() {
  vec2 h = u_texel * 0.5;
  vec3 c0 = min(texture(u_tex, v_uv + vec2(-h.x, -h.y)).rgb, vec3(u_fireflyCap));
  vec3 c1 = min(texture(u_tex, v_uv + vec2( h.x, -h.y)).rgb, vec3(u_fireflyCap));
  vec3 c2 = min(texture(u_tex, v_uv + vec2(-h.x,  h.y)).rgb, vec3(u_fireflyCap));
  vec3 c3 = min(texture(u_tex, v_uv + vec2( h.x,  h.y)).rgb, vec3(u_fireflyCap));
  vec3 c = max((c0 + c1 + c2 + c3) * 0.25, vec3(0.0));

  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float knee = max(u_threshold * 0.55, 1e-3);
  float soft = clamp(lum - u_threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  float contrib = max(soft, lum - u_threshold) / max(lum, 1e-4);
  fragColor = vec4(c * max(contrib, 0.0), 1.0);
}`;

  // --------------------------------------------------------------------------
  // 3b) 5-tap Dual-Kawase box-center downsample
  // --------------------------------------------------------------------------
  const KAWASE_DOWN_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel; // 1 / source resolution
out vec4 fragColor;

void main() {
  vec2 h = u_texel * 0.5;
  vec3 s = texture(u_tex, v_uv).rgb * 4.0;
  s += texture(u_tex, v_uv + vec2(-h.x, -h.y)).rgb;
  s += texture(u_tex, v_uv + vec2( h.x, -h.y)).rgb;
  s += texture(u_tex, v_uv + vec2(-h.x,  h.y)).rgb;
  s += texture(u_tex, v_uv + vec2( h.x,  h.y)).rgb;
  fragColor = vec4(s * 0.125, 1.0);
}`;

  // --------------------------------------------------------------------------
  // 3c) 8-tap Dual-Kawase tent upsample, additive with matching downsample level
  // --------------------------------------------------------------------------
  const KAWASE_UP_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_src;
uniform sampler2D u_base;
uniform vec2 u_texel; // 1 / src resolution
out vec4 fragColor;

void main() {
  vec2 h = u_texel * 0.5;
  vec3 s = texture(u_src, v_uv + vec2(-2.0 * h.x, 0.0)).rgb;
  s += texture(u_src, v_uv + vec2(-h.x,  h.y)).rgb * 2.0;
  s += texture(u_src, v_uv + vec2(0.0,  2.0 * h.y)).rgb;
  s += texture(u_src, v_uv + vec2( h.x,  h.y)).rgb * 2.0;
  s += texture(u_src, v_uv + vec2( 2.0 * h.x, 0.0)).rgb;
  s += texture(u_src, v_uv + vec2( h.x, -h.y)).rgb * 2.0;
  s += texture(u_src, v_uv + vec2(0.0, -2.0 * h.y)).rgb;
  s += texture(u_src, v_uv + vec2(-h.x, -h.y)).rgb * 2.0;
  s /= 12.0;
  vec3 base = texture(u_base, v_uv).rgb;
  fragColor = vec4(s * 0.88 + base * 0.72, 1.0);
}`;

  // --------------------------------------------------------------------------
  // 4) D2R filmic composite
  // --------------------------------------------------------------------------
  const COMPOSITE_FS = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform sampler2D u_ssao;
uniform sampler2D u_depth;
uniform vec2 u_resolution;
uniform vec4 u_projParams;
uniform float u_time;
uniform int u_biomeMode;
uniform float u_exposure;
uniform float u_bloomStrength;
uniform float u_aoStrength;
uniform float u_aoPower;
uniform float u_crushBlacks;
uniform float u_saturation;
uniform vec3 u_shadowTint;
uniform vec3 u_highlightTint;
uniform vec3 u_mistColor;
uniform vec4 u_mistParams; // x = mist start, y = mist end, z = strength
uniform float u_heatHaze;
uniform float u_ca;
uniform float u_grain;
out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  float n = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    n += a;
    p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.07 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return s / n;
}

// ACES filmic tone mapping (Stephen Hill RRT+ODT fit)
vec3 aces(vec3 color) {
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777)
  );
  const mat3 ACESOutputMat = mat3(
    vec3( 1.60475, -0.10208, -0.00327),
    vec3(-0.53108,  1.10813, -0.07276),
    vec3(-0.07367, -0.00605,  1.07602)
  );
  color = ACESInputMat * color;
  vec3 a = color * (color + 0.0245786) - 0.000090537;
  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
  color = a / b;
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 uv = v_uv;

  // ---- Molten Sanctum subtle rising heat haze (bottom/mid warmth + noise) ----
  if (u_biomeMode == 4 && u_heatHaze > 0.0) {
    vec3 warmSrc = texture(u_scene, v_uv).rgb;
    float warmth = clamp((warmSrc.r - warmSrc.b) * 2.1, 0.0, 1.0);
    vec2 hp = vec2(v_uv.x * aspect, v_uv.y);
    float wmask = smoothstep(0.68, 0.05, v_uv.y) * (0.25 + 0.75 * warmth);
    float wx = sin(hp.y * 42.0 - u_time * 2.65 + sin(hp.x * 7.5 + u_time * 0.85) * 1.7)
             + 0.55 * sin(hp.x * 19.0 - u_time * 1.85 + hp.y * 11.0);
    float wy = sin(hp.y * 31.0 - u_time * 2.30 + hp.x * 5.5)
             + 0.50 * sin(hp.x * 16.0 + u_time * 1.40 - hp.y * 6.0);
    uv += vec2(wx * 0.62, wy * 0.42) * (u_heatHaze * 0.0011) * wmask;
  }

  // ---- scene sample with subtle radial chromatic aberration ----
  vec2 dir = v_uv - 0.5;
  float r2 = dot(dir, dir);
  float caOff = u_ca * r2;
  vec3 sceneCol = vec3(
    texture(u_scene, uv + dir * caOff).r,
    texture(u_scene, uv).g,
    texture(u_scene, uv - dir * caOff).b
  );
  vec3 bloomCol = texture(u_bloom, uv).rgb;

  // ---- emissive-protected SSAO ----
  float lum = dot(sceneCol, vec3(0.2126, 0.7152, 0.0722));
  float aoRaw = texture(u_ssao, uv).r;
  float aoProtect = smoothstep(0.45, 1.35, lum);
  float finalAO = mix(pow(clamp(aoRaw, 0.0, 1.0), u_aoPower), 1.0, aoProtect);
  vec3 hdr = sceneCol * mix(1.0, finalAO, u_aoStrength);

  // ---- gentle drifting atmospheric depth mist ----
  float depth = texture(u_depth, uv).r;
  if (u_mistParams.z > 0.001) {
    float ndcZ = depth * 2.0 - 1.0;
    float denom = ndcZ + u_projParams.z;
    float linZ = abs(denom) > 1e-5 ? (u_projParams.w / denom) : 1.0e6;
    float mistFar = smoothstep(u_mistParams.x, u_mistParams.y, linZ)
                  * (1.0 - smoothstep(0.9990, 0.9998, depth));
    if (mistFar > 0.001) {
      vec2 mUV = vec2(v_uv.x * aspect, v_uv.y);
      float n1 = fbm3(vec2(mUV.x * 2.1 + u_time * 0.024, mUV.y * 1.8 - u_time * 0.011));
      float n2 = fbm3(vec2(mUV.x * 4.7 - u_time * 0.017 + 4.2, mUV.y * 3.9 + u_time * 0.008 + 1.3));
      float drift = smoothstep(0.20, 0.82, n1 * 0.68 + n2 * 0.42);
      float mistAlpha = clamp(mistFar * (0.30 + 0.70 * drift) * u_mistParams.z, 0.0, 0.36);
      vec3 mistTint = u_mistColor * (0.72 + 0.56 * n2);
      hdr = mix(hdr, mistTint, mistAlpha);
    }
  }

  // ---- bloom + exposure + ACES filmic tone mapping ----
  vec3 col = (hdr + bloomCol * u_bloomStrength) * u_exposure;
  col = aces(col);

  // ---- Catacombs: flush residual green ambient cast into gothic slate-charcoal ----
  // (green-dominant shadows/mids neutralise toward cold slate; warm torches and bright
  //  emissive spell cores keep their chroma)
  if (u_biomeMode == 3) {
    float lC = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float gRel = clamp((col.g - max(col.r, col.b)) / max(col.g, 1e-4), 0.0, 1.0);
    float slateMix = clamp(gRel * 3.8, 0.0, 0.94) * (0.30 + 0.70 * (1.0 - smoothstep(0.32, 0.72, lC)));
    vec3 slateCol = vec3(lC) * vec3(0.93, 0.98, 1.07);
    col = mix(col, slateCol, slateMix);
  }

  // ---- D2R dark-gothic shadow / highlight split-toning ----
  float l0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l0), col, u_saturation), vec3(0.0));
  float lumA = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float gradeMix = smoothstep(0.06, 0.72, pow(clamp(lumA, 0.0, 1.0), 0.80));
  vec3 tint = mix(u_shadowTint, u_highlightTint, gradeMix);
  tint = mix(tint, vec3(1.0), smoothstep(0.80, 1.0, lumA) * 0.35);
  col *= tint;

  // ---- ink-black shadow roll-off ----
  if (u_crushBlacks > 0.001) {
    vec3 crushed = smoothstep(vec3(0.016), vec3(1.0), clamp(col, 0.0, 1.0));
    col = mix(col, crushed, u_crushBlacks);
  }

  // ---- rich cinematic vignette ----
  float vig = 1.0 - smoothstep(0.30, 0.88, r2 * 2.15);
  col *= mix(0.56, 1.0, vig);

  // ---- gamma + shadow-weighted organic film grain ----
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  float gt = floor(u_time * 24.0);
  float g1 = hash12(gl_FragCoord.xy + vec2(gt * 37.13, gt * 19.71));
  float g2 = hash12(gl_FragCoord.yx * 1.31 + vec2(gt * 11.7 + 7.0, gt * 53.3 + 3.0));
  float grain = g1 + g2 - 1.0;
  float lumG = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float shadowW = 1.0 - smoothstep(0.03, 0.60, lumG);
  col += grain * u_grain * mix(0.28, 1.0, shadowW);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  // --------------------------------------------------------------------------
  // Module State
  // --------------------------------------------------------------------------
  let glRef = null;
  let shadersReady = false;
  let targetsReady = false;
  let progs = null;

  let width = 0;
  let height = 0;
  let ssaoSize = { w: 0, h: 0 };
  let ssaoRaw = null;
  let ssaoH = null;
  let ssaoV = null;
  const BLOOM_LEVELS = 4;
  const BLOOM_UP_LEVELS = 3;
  let bloomDown = [];
  let bloomUp = [];
  let bloomHDR = false;

  // --------------------------------------------------------------------------
  // Shader / Program Builders
  // --------------------------------------------------------------------------
  function compileShader(gl, type, src, label) {
    const sh = gl.createShader(type);
    if (!sh) {
      console.error('[SOA.PostFX] createShader failed for ' + label);
      return null;
    }
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('[SOA.PostFX] Shader compile error (' + label + '):\n' + gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function makeProgram(gl, vsSrc, fsSrc, label, requiredUniforms) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, label + '.vs');
    if (!vs) return null;
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, label + '.fs');
    if (!fs) {
      gl.deleteShader(vs);
      return null;
    }
    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      console.error('[SOA.PostFX] createProgram failed for ' + label);
      return null;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[SOA.PostFX] Program link error (' + label + '):\n' + gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    const u = Object.create(null);
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (!info) continue;
      const cleanName = info.name.replace(/\[0\]$/, '');
      u[cleanName] = gl.getUniformLocation(prog, info.name);
    }
    if (requiredUniforms && requiredUniforms.length) {
      let ok = true;
      for (let i = 0; i < requiredUniforms.length; i++) {
        const name = requiredUniforms[i];
        if (u[name] === undefined || u[name] === null) {
          console.error('[SOA.PostFX] Uniform mismatch in ' + label + ': missing "' + name + '"');
          ok = false;
        }
      }
      if (!ok) {
        gl.deleteProgram(prog);
        return null;
      }
    }
    return { prog: prog, u: u };
  }

  function bindSamplerUnits(gl, p) {
    gl.useProgram(p.ssao.prog);
    gl.uniform1i(p.ssao.u.u_depth, 0);

    gl.useProgram(p.ssaoBlur.prog);
    gl.uniform1i(p.ssaoBlur.u.u_ssao, 0);
    gl.uniform1i(p.ssaoBlur.u.u_depth, 1);

    gl.useProgram(p.bright.prog);
    gl.uniform1i(p.bright.u.u_tex, 0);

    gl.useProgram(p.kawaseDown.prog);
    gl.uniform1i(p.kawaseDown.u.u_tex, 0);

    gl.useProgram(p.kawaseUp.prog);
    gl.uniform1i(p.kawaseUp.u.u_src, 0);
    gl.uniform1i(p.kawaseUp.u.u_base, 1);

    gl.useProgram(p.composite.prog);
    gl.uniform1i(p.composite.u.u_scene, 0);
    gl.uniform1i(p.composite.u.u_bloom, 1);
    gl.uniform1i(p.composite.u.u_ssao, 2);
    gl.uniform1i(p.composite.u.u_depth, 3);

    gl.useProgram(null);
  }

  // --------------------------------------------------------------------------
  // Framebuffer Targets
  // --------------------------------------------------------------------------
  function deleteTarget(gl, t) {
    if (!t) return;
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.tex) gl.deleteTexture(t.tex);
  }

  function destroyTargets(gl) {
    if (!gl) return;
    deleteTarget(gl, ssaoRaw);
    deleteTarget(gl, ssaoH);
    deleteTarget(gl, ssaoV);
    for (let i = 0; i < bloomDown.length; i++) deleteTarget(gl, bloomDown[i]);
    for (let i = 0; i < bloomUp.length; i++) deleteTarget(gl, bloomUp[i]);
    ssaoRaw = null;
    ssaoH = null;
    ssaoV = null;
    bloomDown = [];
    bloomUp = [];
    targetsReady = false;
  }

  function createColorTarget(gl, w, h, internal, format, type, filter, quiet) {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 0);
    const fbo = gl.createFramebuffer();
    if (!fbo) {
      gl.deleteTexture(tex);
      return null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      if (!quiet) {
        console.error('[SOA.PostFX] Incomplete FBO 0x' + status.toString(16) + ' (' + w + 'x' + h + ')');
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return null;
    }
    return { fbo: fbo, tex: tex, w: w, h: h };
  }

  function buildBloomPyramid(gl, pw, ph, internal, type, hdrFlag, quiet) {
    const downs = [];
    const ups = [];
    const sizes = [];
    for (let lv = 0; lv < BLOOM_LEVELS; lv++) {
      const div = 1 << (lv + 1);
      sizes.push({
        w: Math.max(1, Math.floor(pw / div)),
        h: Math.max(1, Math.floor(ph / div))
      });
    }
    let ok = true;
    for (let lv = 0; lv < BLOOM_LEVELS && ok; lv++) {
      const t = createColorTarget(gl, sizes[lv].w, sizes[lv].h, internal, gl.RGBA, type, gl.LINEAR, quiet);
      if (!t) { ok = false; break; }
      downs.push(t);
    }
    if (ok) {
      for (let lv = 0; lv < BLOOM_UP_LEVELS && ok; lv++) {
        const t = createColorTarget(gl, sizes[lv].w, sizes[lv].h, internal, gl.RGBA, type, gl.LINEAR, quiet);
        if (!t) { ok = false; break; }
        ups.push(t);
      }
    }
    if (!ok) {
      for (let i = 0; i < downs.length; i++) deleteTarget(gl, downs[i]);
      for (let i = 0; i < ups.length; i++) deleteTarget(gl, ups[i]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return null;
    }
    return { down: downs, up: ups, hdr: hdrFlag };
  }

  // --------------------------------------------------------------------------
  // Public API: init / resize / isReady
  // --------------------------------------------------------------------------
  function init(gl) {
    if (!gl || typeof gl.createShader !== 'function' || typeof gl.createFramebuffer !== 'function') {
      console.error('[SOA.PostFX] init: invalid WebGL2 context');
      return false;
    }
    if (glRef === gl) {
      destroyTargets(gl);
      if (progs) {
        const old = [progs.sky, progs.ssao, progs.ssaoBlur, progs.bright, progs.kawaseDown, progs.kawaseUp, progs.composite];
        for (let i = 0; i < old.length; i++) {
          if (old[i] && old[i].prog) gl.deleteProgram(old[i].prog);
        }
      }
      gl.useProgram(null);
    } else if (glRef) {
      // Context changed: drop references to old-context objects without deleting on the new context
      ssaoRaw = ssaoH = ssaoV = null;
      bloomDown = [];
      bloomUp = [];
      targetsReady = false;
    }
    glRef = gl;
    shadersReady = false;
    targetsReady = false;
    progs = null;
    width = 0;
    height = 0;
    ssaoSize = { w: 0, h: 0 };

    // Needed to render into RGBA16F bloom targets (graceful RGBA8 fallback if absent)
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    gl.getExtension('OES_texture_half_float_linear');

    const sky = makeProgram(gl, POST_VS, SKY_FS, 'sky', ['u_invVP', 'u_camPos', 'u_time']);
    const ssao = makeProgram(gl, POST_VS, SSAO_FS, 'ssao', ['u_depth', 'u_projParams', 'u_radius', 'u_bias', 'u_intensity']);
    const ssaoBlur = makeProgram(gl, POST_VS, SSAO_BLUR_FS, 'ssaoBlur', ['u_ssao', 'u_depth', 'u_projParams', 'u_dir', 'u_depthThreshold']);
    const bright = makeProgram(gl, POST_VS, BRIGHT_FS, 'bright', ['u_tex', 'u_texel', 'u_threshold', 'u_fireflyCap']);
    const kawaseDown = makeProgram(gl, POST_VS, KAWASE_DOWN_FS, 'kawaseDown', ['u_tex', 'u_texel']);
    const kawaseUp = makeProgram(gl, POST_VS, KAWASE_UP_FS, 'kawaseUp', ['u_src', 'u_base', 'u_texel']);
    const composite = makeProgram(gl, POST_VS, COMPOSITE_FS, 'composite', [
      'u_scene', 'u_bloom', 'u_ssao', 'u_depth', 'u_resolution', 'u_projParams', 'u_time',
      'u_biomeMode', 'u_exposure', 'u_bloomStrength', 'u_aoStrength', 'u_aoPower',
      'u_crushBlacks', 'u_saturation', 'u_shadowTint', 'u_highlightTint',
      'u_mistColor', 'u_mistParams', 'u_heatHaze', 'u_ca', 'u_grain'
    ]);

    if (!sky || !ssao || !ssaoBlur || !bright || !kawaseDown || !kawaseUp || !composite) {
      console.error('[SOA.PostFX] init failed: one or more shaders/programs did not build');
      const built = [sky, ssao, ssaoBlur, bright, kawaseDown, kawaseUp, composite];
      for (let i = 0; i < built.length; i++) {
        if (built[i] && built[i].prog) gl.deleteProgram(built[i].prog);
      }
      return false;
    }

    progs = {
      sky: sky,
      ssao: ssao,
      ssaoBlur: ssaoBlur,
      bright: bright,
      kawaseDown: kawaseDown,
      kawaseUp: kawaseUp,
      composite: composite
    };
    bindSamplerUnits(gl, progs);
    shadersReady = true;
    return true;
  }

  function resize(w, h) {
    const gl = glRef;
    if (!gl) return false;
    const pw = Math.max(2, Math.floor(Number(w) || 0));
    const ph = Math.max(2, Math.floor(Number(h) || 0));
    if (targetsReady && pw === width && ph === height) return true;

    destroyTargets(gl);
    width = pw;
    height = ph;

    // 3/4-resolution RGBA8 SSAO targets (universally LINEAR-filterable, no extensions)
    ssaoSize = {
      w: Math.max(2, Math.floor(pw * 0.75)),
      h: Math.max(2, Math.floor(ph * 0.75))
    };
    ssaoRaw = createColorTarget(gl, ssaoSize.w, ssaoSize.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, false);
    ssaoH = createColorTarget(gl, ssaoSize.w, ssaoSize.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, false);
    ssaoV = createColorTarget(gl, ssaoSize.w, ssaoSize.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, false);
    if (!ssaoRaw || !ssaoH || !ssaoV) {
      console.error('[SOA.PostFX] resize: failed to allocate SSAO targets');
      destroyTargets(gl);
      return false;
    }

    // 4-level Kawase bloom pyramid: prefer RGBA16F, fall back to RGBA8
    const fmts = [];
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      fmts.push({ internal: gl.RGBA16F, type: gl.HALF_FLOAT, hdr: true, quiet: true });
    }
    fmts.push({ internal: gl.RGBA8, type: gl.UNSIGNED_BYTE, hdr: false, quiet: false });

    let built = null;
    for (let i = 0; i < fmts.length && !built; i++) {
      const f = fmts[i];
      built = buildBloomPyramid(gl, pw, ph, f.internal, f.type, f.hdr, f.quiet);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    if (!built) {
      console.error('[SOA.PostFX] resize: failed to allocate bloom pyramid');
      destroyTargets(gl);
      return false;
    }
    bloomDown = built.down;
    bloomUp = built.up;
    bloomHDR = built.hdr;
    targetsReady = true;
    return true;
  }

  function isReady() {
    return !!(glRef && shadersReady && targetsReady && progs && bloomDown.length === BLOOM_LEVELS && bloomUp.length === BLOOM_UP_LEVELS);
  }

  // --------------------------------------------------------------------------
  // Public API: renderTitleSky
  // --------------------------------------------------------------------------
  function renderTitleSky(gl, matInvVP, camPos, timeVal, emptyVAO) {
    if (!gl || gl !== glRef || !progs || !shadersReady || !matInvVP || !camPos) return false;
    const prevCull = gl.isEnabled(gl.CULL_FACE);
    const prevBlend = gl.isEnabled(gl.BLEND);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    const p = progs.sky;
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.u.u_invVP, false, matInvVP);
    gl.uniform3f(p.u.u_camPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform1f(p.u.u_time, Number.isFinite(+timeVal) ? +timeVal : 0);
    gl.bindVertexArray(emptyVAO || null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    // ALWAYS restore depth test & depth write
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    if (prevCull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
    if (prevBlend) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    return true;
  }

  // --------------------------------------------------------------------------
  // Public API: renderPost
  // --------------------------------------------------------------------------
  function renderPost(gl, hdrTex, depthTex, emptyVAO, opts) {
    if (!gl || gl !== glRef || !progs || !shadersReady) return false;
    if (!hdrTex || !depthTex || !opts) return false;

    // Auto-(re)allocate if targets are missing or the requested view size changed
    const reqW = Math.max(2, Math.floor(Number(opts.viewW) || width || 0));
    const reqH = Math.max(2, Math.floor(Number(opts.viewH) || height || 0));
    if ((reqW !== width || reqH !== height || !targetsReady) && glRef === gl) {
      resize(reqW, reqH);
    }
    if (!isReady()) return false;

    const proj = opts.projMat;
    if (!proj || proj.length < 16) {
      console.error('[SOA.PostFX] renderPost: projMat missing');
      return false;
    }
    const p0 = +proj[0], p5 = +proj[5], p10 = +proj[10], p14 = +proj[14];
    if (!Number.isFinite(p0) || !Number.isFinite(p5) || !Number.isFinite(p10) || !Number.isFinite(p14) ||
        Math.abs(p0) < 1e-7 || Math.abs(p5) < 1e-7) {
      console.error('[SOA.PostFX] renderPost: invalid projection matrix');
      return false;
    }

    const viewW = width;
    const viewH = height;
    const isTitle = !!opts.isTitle;
    const biomeIn = String(opts.biomeId || '').toLowerCase();
    let biomeKey = isTitle ? 'title' : biomeIn;
    if (!GRADES[biomeKey]) biomeKey = 'cathedral';
    const grade = GRADES[biomeKey];
    const mode = isTitle ? BIOME_MODE.title : (BIOME_MODE[biomeKey] !== undefined ? BIOME_MODE[biomeKey] : BIOME_MODE.cathedral);
    const timeVal = Number.isFinite(+opts.timeVal) ? +opts.timeVal : 0;
    const quality = String(opts.quality || 'high').toLowerCase();
    const qScale = quality === 'low' ? 0.74 : quality === 'medium' ? 0.88 : 1.0;

    // ---- capture state for clean restoration ----
    const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
    const prevCull = gl.isEnabled(gl.CULL_FACE);
    const prevBlend = gl.isEnabled(gl.BLEND);
    const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK);
    let prevVAO = null;
    try { prevVAO = gl.getParameter(gl.VERTEX_ARRAY_BINDING); } catch (e) { prevVAO = null; }

    // ---- force point-sampled, clamped depth texture for our sampler2D lookups ----
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    const pmMin = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER);
    const pmMag = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER);
    const pmWs = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S);
    const pmWt = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T);
    const pmCmp = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE);
    let depthParamsChanged = false;
    if (pmMin !== gl.NEAREST || pmMag !== gl.NEAREST) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      depthParamsChanged = true;
    }
    if (pmWs !== gl.CLAMP_TO_EDGE || pmWt !== gl.CLAMP_TO_EDGE) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      depthParamsChanged = true;
    }
    if (pmCmp !== gl.NONE) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
      depthParamsChanged = true;
    }

    // ---- bind fullscreen post state ----
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(emptyVAO || null);

    const bindTex = function (unit, tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    };
    const drawTri = function () {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // ======================= A) SSAO raw (3/4 res) =======================
    let p = progs.ssao;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoRaw.fbo);
    gl.viewport(0, 0, ssaoSize.w, ssaoSize.h);
    gl.useProgram(p.prog);
    bindTex(0, depthTex);
    gl.uniform4f(p.u.u_projParams, p0, p5, p10, p14);
    gl.uniform1f(p.u.u_radius, isTitle ? 0.55 : 0.85);
    gl.uniform1f(p.u.u_bias, isTitle ? 0.020 : 0.026);
    gl.uniform1f(p.u.u_intensity, isTitle ? 2.10 : 2.80);
    drawTri();

    // ======================= B) SSAO cross-bilateral blur H ===============
    p = progs.ssaoBlur;
    gl.useProgram(p.prog);
    gl.uniform4f(p.u.u_projParams, p0, p5, p10, p14);
    gl.uniform1f(p.u.u_depthThreshold, 0.35);

    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoH.fbo);
    gl.viewport(0, 0, ssaoSize.w, ssaoSize.h);
    gl.uniform2f(p.u.u_dir, 1.0 / ssaoSize.w, 0.0);
    bindTex(0, ssaoRaw.tex);
    bindTex(1, depthTex);
    drawTri();

    // ======================= C) SSAO cross-bilateral blur V ===============
    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoV.fbo);
    gl.viewport(0, 0, ssaoSize.w, ssaoSize.h);
    gl.uniform2f(p.u.u_dir, 0.0, 1.0 / ssaoSize.h);
    bindTex(0, ssaoH.tex);
    bindTex(1, depthTex);
    drawTri();

    // ======================= D) Bright extract -> bloom down[0] (1/2) =====
    p = progs.bright;
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomDown[0].fbo);
    gl.viewport(0, 0, bloomDown[0].w, bloomDown[0].h);
    gl.useProgram(p.prog);
    bindTex(0, hdrTex);
    gl.uniform2f(p.u.u_texel, 1.0 / viewW, 1.0 / viewH);
    gl.uniform1f(p.u.u_threshold, opts.useHDR ? 1.28 : 0.88);
    gl.uniform1f(p.u.u_fireflyCap, 12.0);
    drawTri();

    // ======================= E) Kawase downsample 1/2 -> 1/4 -> 1/8 -> 1/16
    p = progs.kawaseDown;
    gl.useProgram(p.prog);
    for (let lv = 1; lv < BLOOM_LEVELS; lv++) {
      const src = bloomDown[lv - 1];
      const dst = bloomDown[lv];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      bindTex(0, src.tex);
      gl.uniform2f(p.u.u_texel, 1.0 / src.w, 1.0 / src.h);
      drawTri();
    }

    // ======================= F) Kawase upsample 1/16 -> 1/8 -> 1/4 -> 1/2
    p = progs.kawaseUp;
    gl.useProgram(p.prog);
    for (let lv = 2; lv >= 0; lv--) {
      const src = lv === 2 ? bloomDown[3] : bloomUp[lv + 1];
      const base = bloomDown[lv];
      const dst = bloomUp[lv];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      bindTex(0, src.tex);
      bindTex(1, base.tex);
      gl.uniform2f(p.u.u_texel, 1.0 / src.w, 1.0 / src.h);
      drawTri();
    }

    // ======================= G) D2R filmic composite -> screen ============
    p = progs.composite;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, viewW, viewH);
    gl.useProgram(p.prog);
    bindTex(0, hdrTex);
    bindTex(1, bloomUp[0].tex);
    bindTex(2, ssaoV.tex);
    bindTex(3, depthTex);
    gl.uniform2f(p.u.u_resolution, viewW, viewH);
    gl.uniform4f(p.u.u_projParams, p0, p5, p10, p14);
    gl.uniform1f(p.u.u_time, timeVal);
    gl.uniform1i(p.u.u_biomeMode, mode);
    gl.uniform1f(p.u.u_exposure, grade.exposure);
    gl.uniform1f(p.u.u_bloomStrength, grade.bloom * qScale);
    gl.uniform1f(p.u.u_aoStrength, grade.aoStrength * qScale);
    gl.uniform1f(p.u.u_aoPower, grade.aoPower);
    gl.uniform1f(p.u.u_crushBlacks, grade.crushBlacks);
    gl.uniform1f(p.u.u_saturation, grade.saturation);
    gl.uniform3f(p.u.u_shadowTint, grade.shadowTint[0], grade.shadowTint[1], grade.shadowTint[2]);
    gl.uniform3f(p.u.u_highlightTint, grade.highlightTint[0], grade.highlightTint[1], grade.highlightTint[2]);
    gl.uniform3f(p.u.u_mistColor, grade.mistColor[0], grade.mistColor[1], grade.mistColor[2]);
    gl.uniform4f(p.u.u_mistParams, grade.mist[0], grade.mist[1], grade.mist[2] * qScale, 0.0);
    gl.uniform1f(p.u.u_heatHaze, mode === 4 ? grade.heatHaze : 0.0);
    gl.uniform1f(p.u.u_ca, grade.ca);
    gl.uniform1f(p.u.u_grain, grade.grain);
    drawTri();

    // ---- restore depth texture parameters if we changed them ----
    if (depthParamsChanged) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pmMin);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, pmMag);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, pmWs);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, pmWt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, pmCmp);
    }

    // ---- restore GL state ----
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(prevVAO || null);
    gl.depthMask(!!prevDepthMask);
    if (prevDepthTest) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    if (prevCull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
    if (prevBlend) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    return true;
  }

  SOA.PostFX = {
    init: init,
    resize: resize,
    isReady: isReady,
    renderTitleSky: renderTitleSky,
    renderPost: renderPost
  };
})(window);
