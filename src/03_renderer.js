// ============================================================================
// SANCTUM OF ASH - Pure WebGL2 3D Isometric PBR Rendering Engine (Work Order 4-A)
// 2048 Rotated-Poisson PCF | Steep POM | ORM | Wet Clearcoat | IBL |
// Height-Based Splat Terrain | 3-Level Bloom | Volumetric Fire & Backlit Smoke
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const M = SOA.Math;
  const T = SOA.TILES;

  // --------------------------------------------------------------------------
  // Shared GLSL ES 3.00 Snippets (Rotated 16-Tap Poisson PCF + FBM + GGX)
  // --------------------------------------------------------------------------
  const GLSL_NOISE = `
  float h21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float n2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
      mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm3(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * n2(p); p = p * 2.07 + vec2(11.3, 7.1); a *= 0.5; }
    return v;
  }
  float fbm4(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * n2(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
    return v;
  }`;

  const GLSL_LIGHTING = `
  const vec2 POISSON16[16] = vec2[16](
    vec2(-0.94201624, -0.39906216), vec2(0.94558609, -0.76890725),
    vec2(-0.09418410, -0.92938870), vec2(0.34495938,  0.29387760),
    vec2(-0.91588581,  0.45771432), vec2(-0.81544232, -0.87912464),
    vec2(-0.38277543,  0.27676845), vec2(0.97484398,  0.75648379),
    vec2(0.44323325, -0.97511554), vec2(0.53742981, -0.47373420),
    vec2(-0.26496911, -0.41893023), vec2(0.79197514,  0.19090188),
    vec2(-0.24188840,  0.99706507), vec2(-0.81409955,  0.91437590),
    vec2(0.19984126,  0.78641367), vec2(0.14383161, -0.14100790)
  );

  float calcShadow(vec4 sp, float ndl, sampler2D shMap, vec2 texel, float enabled) {
    if (enabled < 0.5) return 1.0;
    vec3 proj = sp.xyz / max(sp.w, 1e-5);
    proj = proj * 0.5 + 0.5;
    if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
    float bias = max(0.0022 * (1.0 - ndl), 0.00055);
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float ang = ign * 6.2831853;
    float ca = cos(ang), sa = sin(ang);
    mat2 rot = mat2(ca, -sa, sa, ca);
    float rad = 2.2;
    float shadow = 0.0;
    for (int i = 0; i < 16; i++) {
      vec2 off = (rot * POISSON16[i]) * texel * rad;
      float pcf = texture(shMap, proj.xy + off).r;
      shadow += (proj.z - bias <= pcf) ? 1.0 : 0.0;
    }
    return shadow * 0.0625;
  }

  float specGGX(vec3 N, vec3 V, vec3 L, float rough) {
    vec3 H = normalize(V + L);
    float ndh = max(dot(N, H), 0.0);
    float a = max(rough * rough, 0.04);
    float a2 = a * a;
    float d = ndh * ndh * (a2 - 1.0) + 1.0;
    return min(a2 / max(3.14159265 * d * d, 1e-3), 18.0);
  }

  mat3 buildTBN(vec3 N, vec3 pos, vec2 uv) {
    vec3 dp1 = dFdx(pos);
    vec3 dp2 = dFdy(pos);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
    float maxLen = max(dot(T, T), dot(B, B));
    if (maxLen < 1e-6) return mat3(vec3(1,0,0), vec3(0,0,1), N);
    float invMax = inversesqrt(maxLen);
    return mat3(T * invMax, B * invMax, N);
  }

  // 12-layer Steep Parallax Occlusion Mapping against ORM.b heightfield
  vec2 steepPOM(vec2 uv, vec3 viewTS, sampler2D ormTex, float scale) {
    if (scale <= 0.001) return uv;
    const float numLayers = 12.0;
    float layerDepth = 1.0 / numLayers;
    float curLayerDepth = 0.0;
    vec2 p = viewTS.xy / max(abs(viewTS.z), 0.25) * scale;
    vec2 deltaUV = p / numLayers;
    vec2 curUV = uv;
    float curDepth = 1.0 - texture(ormTex, curUV).b;
    for (int i = 0; i < 12; i++) {
      if (curLayerDepth >= curDepth) break;
      curUV -= deltaUV;
      curDepth = 1.0 - texture(ormTex, curUV).b;
      curLayerDepth += layerDepth;
    }
    vec2 prevUV = curUV + deltaUV;
    float afterDepth = curDepth - curLayerDepth;
    float beforeDepth = (1.0 - texture(ormTex, prevUV).b) - curLayerDepth + layerDepth;
    float w = afterDepth / max(afterDepth - beforeDepth, 1e-4);
    return mix(curUV, prevUV, clamp(w, 0.0, 1.0));
  }`;

  // --------------------------------------------------------------------------
  // Shader Sources
  // --------------------------------------------------------------------------
  const SHADOW_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  uniform mat4 u_lightVP;
  uniform mat4 u_model;
  void main() { gl_Position = u_lightVP * u_model * vec4(a_pos, 1.0); }`;

  const SHADOW_FS = `#version 300 es
  precision mediump float;
  void main() {}`;

  const PBR_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 1) in vec3 a_norm;
  layout(location = 2) in vec2 a_uv;
  uniform mat4 u_model;
  uniform mat4 u_vp;
  uniform mat4 u_lightVP;
  uniform vec2 u_uvScale;
  out vec3 v_worldPos;
  out vec3 v_worldNorm;
  out vec2 v_uv;
  out vec4 v_shadowPos;
  void main() {
    vec4 wp = u_model * vec4(a_pos, 1.0);
    v_worldPos = wp.xyz;
    mat3 nMat = transpose(inverse(mat3(u_model)));
    v_worldNorm = normalize(nMat * a_norm);
    v_uv = a_uv * u_uvScale;
    v_shadowPos = u_lightVP * wp;
    gl_Position = u_vp * wp;
  }`;

  const PBR_FS = `#version 300 es
  precision highp float;
  in vec3 v_worldPos;
  in vec3 v_worldNorm;
  in vec2 v_uv;
  in vec4 v_shadowPos;

  uniform sampler2D u_albedo;
  uniform sampler2D u_normal;
  uniform sampler2D u_shadowMap;
  uniform sampler2D u_orm;

  uniform vec3 u_camPos;
  uniform vec3 u_tint;
  uniform vec3 u_emissive;
  uniform float u_roughness;
  uniform float u_metallic;
  uniform float u_normalStrength;
  uniform float u_pomScale;
  uniform float u_alpha;
  uniform float u_flash;
  uniform float u_freeze;
  uniform float u_poison;

  uniform vec3 u_ambientTop;
  uniform vec3 u_ambientBottom;
  uniform vec3 u_sunDir;
  uniform vec3 u_sunColor;
  uniform float u_sunIntensity;
  uniform vec3 u_rimColor;
  uniform float u_rimStrength;
  uniform vec3 u_fogColor;
  uniform float u_fogStart;
  uniform float u_fogEnd;

  uniform int u_numLights;
  uniform vec4 u_lightPosRad[32];
  uniform vec4 u_lightColInt[32];
  uniform vec2 u_shadowTexel;
  uniform float u_shadowEnabled;

  out vec4 fragColor;
  ${GLSL_NOISE}
  ${GLSL_LIGHTING}

  void main() {
    vec3 baseN = normalize(v_worldNorm);
    vec3 V = normalize(u_camPos - v_worldPos);
    mat3 TBN = buildTBN(baseN, v_worldPos, v_uv);

    vec2 uv = v_uv;
    if (u_pomScale > 0.001) {
      vec3 viewTS = transpose(TBN) * V;
      uv = steepPOM(v_uv, viewTS, u_orm, u_pomScale);
    }

    vec4 texCol = texture(u_albedo, uv);
    vec3 orm = texture(u_orm, uv).rgb;
    float wetness = texture(u_orm, uv).a;
    vec3 mapN = texture(u_normal, uv).xyz * 2.0 - 1.0;
    mapN.xy = clamp(mapN.xy * u_normalStrength, vec2(-0.65), vec2(0.65));
    mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.14));
    vec3 N = normalize(TBN * mapN);

    float macro = fbm3(v_worldPos.xz * 0.16);
    float macro2 = fbm3(v_worldPos.xz * 0.42 + vec2(5.2, 3.7));
    float macroMod = mix(0.84, 1.16, macro * 0.65 + macro2 * 0.35);

    vec3 albedo = pow(max(texCol.rgb, vec3(0.0)), vec3(2.2)) * u_tint * macroMod;
    // Wetness darkens diffuse slightly
    albedo *= mix(1.0, 0.72, wetness * 0.6);

    float ao = mix(1.0, orm.r, 0.85);
    float rough = clamp(mix(u_roughness, orm.g, 0.78) + (macro2 - 0.5) * 0.10, 0.06, 1.0);
    float metal = clamp(u_metallic, 0.0, 1.0);
    vec3 f0 = mix(vec3(0.04), albedo, metal);
    vec3 diffColor = albedo * (1.0 - metal * 0.86);

    // Hemisphere ambient + baked crevice AO
    float hemi = baseN.y * 0.5 + 0.5;
    vec3 color = diffColor * mix(u_ambientBottom, u_ambientTop, hemi) * ao;

    // Procedural Hemisphere Specular IBL strictly from baseN damped by ao*ao (kills white mortar sparkles!)
    float ndv = max(dot(N, V), 0.0);
    float ndvBase = max(dot(baseN, V), 0.0);
    float ao2 = ao * ao;
    vec3 R = reflect(-V, baseN);
    vec3 envCol = mix(u_ambientBottom, u_ambientTop * 1.45, smoothstep(-0.1, 0.6, R.y));
    vec3 Fenv = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - ndvBase, 4.5);
    color += envCol * Fenv * pow(1.0 - rough, 2.2) * ao2 * (0.28 + 0.72 * metal);

    // Directional Sun/Moon light + 16-tap Rotated Poisson PCF + Wet Clearcoat
    vec3 Lsun = normalize(-u_sunDir);
    float ndlSun = max(dot(N, Lsun), 0.0);
    if (ndlSun > 0.0) {
      float sh = calcShadow(v_shadowPos, max(dot(baseN, Lsun), 0.0), u_shadowMap, u_shadowTexel, u_shadowEnabled);
      vec3 sunRad = u_sunColor * u_sunIntensity * sh;
      float D = specGGX(N, V, Lsun, rough);
      vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(normalize(V + Lsun), V), 0.0), 5.0);
      vec3 spec = D * F * (0.28 + 0.16 * ndv);
      if (wetness > 0.1) {
        float Dc = specGGX(N, V, Lsun, 0.08);
        spec += vec3(0.04) * Dc * wetness * 1.1;
      }
      color += (diffColor * 0.92 + spec) * sunRad * ndlSun;
    }

    // 32 Dynamic Point Lights + Clearcoat response on wet surfaces
    for (int i = 0; i < 32; i++) {
      if (i >= u_numLights) break;
      vec3 lPos = u_lightPosRad[i].xyz;
      float lRad = u_lightPosRad[i].w;
      vec3 toL = lPos - v_worldPos;
      float d2 = dot(toL, toL);
      float r2 = lRad * lRad;
      if (d2 >= r2) continue;
      float d = sqrt(max(d2, 1e-4));
      vec3 L = toL / d;
      float ndl = max(dot(N, L), 0.0);
      if (ndl <= 0.0) continue;
      float att = clamp(1.0 - d2 / r2, 0.0, 1.0);
      att = att * att / (1.0 + d2 * 0.15);
      vec3 lRadCol = u_lightColInt[i].rgb * u_lightColInt[i].w * att;
      float D = specGGX(N, V, L, rough);
      vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(normalize(V + L), V), 0.0), 5.0);
      vec3 spec = D * F * 0.25;
      if (wetness > 0.1) {
        float Dc = specGGX(N, V, L, 0.08);
        spec += vec3(0.04) * Dc * wetness * 0.95;
      }
      color += (diffColor + spec) * lRadCol * ndl;
    }

    // Colored Fresnel silhouette rim strictly from baseN damped by ao*ao
    float fres = pow(1.0 - ndvBase, 3.8);
    float fresRim = fres * ao2;
    color += u_rimColor * fresRim * u_rimStrength * 0.55;

    // Emissive channel
    color += u_emissive;

    // Status effect overlays
    if (u_freeze > 0.01) {
      color = mix(color, color * vec3(0.55, 0.85, 1.30) + vec3(0.45, 0.85, 1.0) * fres * 0.85, u_freeze * 0.45);
    }
    if (u_poison > 0.01) {
      vec3 toxCol = vec3(0.18, 0.95, 0.34);
      color = mix(color, color * vec3(0.55, 1.25, 0.55) + toxCol * 0.18, u_poison * 0.62);
    }
    if (u_flash > 0.01) {
      // Physically grounded hit-impact pulse preserving 100% of armor/robe shading!
      float fl = clamp(u_flash, 0.0, 1.0);
      color = mix(color, color * 1.45 + vec3(0.95, 0.28, 0.14) * (0.16 + fresRim * 0.95), fl * 0.48);
    }

    // Grounded vertical AO + heavy wall/pillar top cap darkening
    if (v_worldPos.y < 0.70 && baseN.y < 0.85) {
      color *= mix(0.66, 1.0, smoothstep(0.0, 0.65, v_worldPos.y));
    }
    if (baseN.y > 0.85 && v_worldPos.y > 1.80) {
      color *= 0.68;
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    color = mix(color, u_fogColor, fogT * fogT);

    fragColor = vec4(color, u_alpha);
  }`;

  // True World-Space Height-Based Splat-Map Terrain Shader
  const TERRAIN_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 1) in vec3 a_norm;
  layout(location = 2) in vec2 a_uv;
  uniform mat4 u_vp;
  uniform mat4 u_lightVP;
  uniform vec2 u_worldSize;
  out vec3 v_worldPos;
  out vec2 v_tileUV;
  out vec2 v_splatUV;
  out vec4 v_shadowPos;
  void main() {
    vec4 wp = vec4(a_pos, 1.0);
    v_worldPos = wp.xyz;
    v_tileUV = wp.xz / 7.5;
    v_splatUV = clamp(wp.xz / max(u_worldSize, vec2(1.0)), 0.0, 1.0);
    v_shadowPos = u_lightVP * wp;
    gl_Position = u_vp * wp;
  }`;

  const TERRAIN_FS = `#version 300 es
  precision highp float;
  in vec3 v_worldPos;
  in vec2 v_tileUV;
  in vec2 v_splatUV;
  in vec4 v_shadowPos;

  uniform sampler2D u_albedo0;
  uniform sampler2D u_norm0;
  uniform sampler2D u_orm0;
  uniform sampler2D u_albedo1;
  uniform sampler2D u_norm1;
  uniform sampler2D u_orm1;
  uniform sampler2D u_splatTex;
  uniform sampler2D u_shadowMap;

  uniform vec3 u_camPos;
  uniform float u_pomScale;
  uniform float u_isCathedral;
  uniform float u_isMolten;
  uniform float u_isTown;
  uniform vec3 u_ambientTop;
  uniform vec3 u_ambientBottom;
  uniform vec3 u_sunDir;
  uniform vec3 u_sunColor;
  uniform float u_sunIntensity;
  uniform vec3 u_fogColor;
  uniform float u_fogStart;
  uniform float u_fogEnd;
  uniform int u_numLights;
  uniform vec4 u_lightPosRad[32];
  uniform vec4 u_lightColInt[32];
  uniform vec2 u_shadowTexel;
  uniform float u_shadowEnabled;

  out vec4 fragColor;
  ${GLSL_NOISE}
  ${GLSL_LIGHTING}

  void main() {
    vec3 baseN = vec3(0.0, 1.0, 0.0);
    vec3 V = normalize(u_camPos - v_worldPos);
    mat3 TBN = buildTBN(baseN, v_worldPos, v_tileUV);

    vec4 splat = texture(u_splatTex, v_splatUV);
    // World-space FBM perturbation breaks up any residual grid transitions
    float fPert = (fbm3(v_worldPos.xz * 0.65) - 0.5) * 0.24;
    float fMacro = fbm3(v_worldPos.xz * 0.14);
    float s0 = clamp(splat.r + (u_isCathedral > 0.5 ? 0.0 : -fPert), 0.0, 1.0);
    float s1 = clamp(splat.g + (u_isCathedral > 0.5 ? fPert * 0.25 : fPert), 0.0, 1.0);
    float dampBias = splat.b;
    float prox = splat.a;

    // Steep POM raymarch against dominant layer
    vec3 viewTS = transpose(TBN) * V;
    vec2 uv = (s1 > s0)
      ? steepPOM(v_tileUV, viewTS, u_orm1, u_pomScale)
      : steepPOM(v_tileUV, viewTS, u_orm0, u_pomScale);

    vec3 a0 = pow(max(texture(u_albedo0, uv).rgb, vec3(0.0)), vec3(2.2));
    vec3 a1 = pow(max(texture(u_albedo1, uv).rgb, vec3(0.0)), vec3(2.2));
    vec4 o0 = texture(u_orm0, uv);
    vec4 o1 = texture(u_orm1, uv);
    vec3 n0 = texture(u_norm0, uv).xyz * 2.0 - 1.0;
    vec3 n1 = texture(u_norm1, uv).xyz * 2.0 - 1.0;

    // Height-based splat blend so cobbles/flags poke organically through mud & grass!
    float h0 = o0.b + s0;
    float h1 = o1.b + s1;
    float ma = max(h0, h1) - 0.18;
    float w0 = max(h0 - ma, 0.0);
    float w1 = max(h1 - ma, 0.0);
    float t = w1 / max(w0 + w1, 1e-4);

    vec3 albedo = mix(a0, a1, t) * mix(0.84, 1.16, fMacro);
    vec3 mapN = mix(n0, n1, t);
    mapN.xy = clamp(mapN.xy, vec2(-0.60), vec2(0.60));
    mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.16));
    mapN = normalize(mapN);
    vec4 orm = mix(o0, o1, t);

    // Cathedral crisp frayed antique-gold carpet border trim
    if (u_isCathedral > 0.5) {
      float edgeMask = smoothstep(0.30, 0.44, splat.g) * (1.0 - smoothstep(0.56, 0.70, splat.g));
      float fray = n2(v_worldPos.xz * 18.0);
      vec3 goldTrim = vec3(0.46, 0.34, 0.13) * (0.7 + 0.4 * fray);
      albedo = mix(albedo, goldTrim, edgeMask * 0.72);
      orm.g = mix(orm.g, 0.42, edgeMask * 0.6);
    }

    // Damp mud / moss / scorch darkening near walls & pits
    albedo *= mix(1.0, 0.68, dampBias * 0.48);
    float wetness = clamp(orm.a + (u_isMolten < 0.5 ? prox * 0.55 : 0.0), 0.0, 1.0);
    if (u_isMolten < 0.5) {
      albedo *= mix(1.0, 0.72, wetness * 0.55);
    }

    vec3 N = normalize(TBN * mapN);
    float ao = mix(1.0, orm.r, 0.85);
    float rough = clamp(mix(orm.g, 0.10, wetness * 0.55), 0.08, 0.96);

    float ndv = max(dot(N, V), 0.0);
    float ndvBase = max(dot(baseN, V), 0.0);
    float ndvBlend = mix(ndv, ndvBase, 0.55);
    float ao2 = ao * ao;
    vec3 f0 = vec3(0.04);
    vec3 color = albedo * mix(u_ambientBottom, u_ambientTop, 0.92) * ao;

    // Specular sky IBL reflection damped by ao*ao (kills chalk-white mortar edges!)
    vec3 R = reflect(-V, baseN);
    vec3 envCol = mix(u_ambientBottom, u_ambientTop * 1.55, smoothstep(-0.08, 0.55, R.y));
    float Fenv = 0.04 + (1.0 - 0.04) * pow(1.0 - ndvBlend, 4.5);
    color += envCol * Fenv * pow(1.0 - rough, 2.2) * ao2 * (0.45 + wetness * 1.05);

    // Directional light + 16-tap rotated Poisson PCF + Wet Clearcoat
    vec3 Lsun = normalize(-u_sunDir);
    float ndlSun = max(dot(N, Lsun), 0.0);
    if (ndlSun > 0.0) {
      float sh = calcShadow(v_shadowPos, max(dot(baseN, Lsun), 0.0), u_shadowMap, u_shadowTexel, u_shadowEnabled);
      vec3 sunRad = u_sunColor * u_sunIntensity * sh;
      float D = specGGX(N, V, Lsun, rough);
      vec3 spec = vec3(0.04) * D * (0.3 + 0.15 * ndv);
      if (wetness > 0.1) {
        spec += vec3(0.04) * specGGX(N, V, Lsun, 0.08) * wetness * 1.15;
      }
      color += (albedo * 0.92 + spec) * sunRad * ndlSun;
    }

    // 32 Dynamic Point Lights
    for (int i = 0; i < 32; i++) {
      if (i >= u_numLights) break;
      vec3 lPos = u_lightPosRad[i].xyz;
      float lRad = u_lightPosRad[i].w;
      vec3 toL = lPos - v_worldPos;
      float d2 = dot(toL, toL);
      float r2 = lRad * lRad;
      if (d2 >= r2) continue;
      float d = sqrt(max(d2, 1e-4));
      vec3 L = toL / d;
      float ndl = max(dot(N, L), 0.0);
      if (ndl <= 0.0) continue;
      float att = clamp(1.0 - d2 / r2, 0.0, 1.0);
      att = att * att / (1.0 + d2 * 0.15);
      vec3 lRadCol = u_lightColInt[i].rgb * u_lightColInt[i].w * att;
      float D = specGGX(N, V, L, rough);
      vec3 spec = vec3(0.04) * D * 0.28;
      if (wetness > 0.1) {
        spec += vec3(0.04) * specGGX(N, V, L, 0.08) * wetness * 1.0;
      }
      color += (albedo + spec) * lRadCol * ndl;
    }

    // Tightened lava proximity fiery rim-glow so center causeway stays crisp pale ash-grey stone!
    if (u_isMolten > 0.5 && prox > 0.01) {
      float heat = pow(prox, 2.2);
      color += vec3(0.85, 0.22, 0.02) * heat * 0.36 * (1.0 - orm.b * 0.35);
      color *= mix(1.0, 0.78, heat * 0.28);
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    color = mix(color, u_fogColor, fogT * fogT);

    fragColor = vec4(color, 1.0);
  }`;

  const LIQUID_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 2) in vec2 a_uv;
  uniform mat4 u_vp;
  uniform mat4 u_model;
  out vec3 v_worldPos;
  void main() {
    vec4 wp = u_model * vec4(a_pos, 1.0);
    v_worldPos = wp.xyz;
    gl_Position = u_vp * wp;
  }`;

  const LIQUID_FS = `#version 300 es
  precision highp float;
  in vec3 v_worldPos;
  uniform float u_time;
  uniform int u_mode; // 0 = lava, 1 = toxic water, 2 = town water
  uniform vec3 u_camPos;
  uniform vec3 u_fogColor;
  uniform float u_fogStart;
  uniform float u_fogEnd;
  out vec4 fragColor;
  ${GLSL_NOISE}

  void main() {
    vec2 p = v_worldPos.xz * 0.44;
    vec3 col;

    if (u_mode == 0) {
      // Superheated braided molten rivers + white-gold veins + ~25-30% dark slag crust islands
      vec2 flow1 = vec2(u_time * 0.16, -u_time * 0.11);
      vec2 flow2 = vec2(-u_time * 0.13, u_time * 0.14);
      float warp = fbm4(p * 1.15 + flow1);
      float warp2 = fbm4(p * 1.95 - flow2 + warp * 1.05);
      float n1 = fbm4(p * 1.85 + vec2(warp, warp2) * 1.55 + flow2);
      float cracks = abs(n1 - 0.5) * 2.0;
      float heat = smoothstep(0.62, 0.02, cracks) * 0.94 + smoothstep(0.56, 0.94, warp2) * 0.58;
      heat *= 0.90 + 0.16 * sin(u_time * 3.1 + p.x * 2.2 + p.y * 1.7);

      vec3 crust = vec3(0.04, 0.015, 0.01);
      vec3 crimson = vec3(1.15, 0.16, 0.02);
      vec3 orange = vec3(2.35, 0.72, 0.06);
      vec3 whiteGold = vec3(3.4, 2.2, 0.65);

      col = mix(crust, crimson, smoothstep(0.24, 0.44, heat));
      col = mix(col, orange, smoothstep(0.42, 0.72, heat));
      col = mix(col, whiteGold, smoothstep(0.74, 1.02, heat));
    } else if (u_mode == 1) {
      vec2 flow = vec2(u_time * 0.08, u_time * 0.05);
      float w = fbm4(p * 1.2 + flow);
      float n = fbm4(p * 2.2 - w * 1.3 - flow * 0.8);
      float vein = smoothstep(0.32, 0.84, n);
      float bubble = smoothstep(0.74, 0.88, n2(p * 5.0 + vec2(0.0, u_time * 0.9)));
      col = mix(vec3(0.015, 0.06, 0.045), vec3(0.08, 0.62, 0.38), vein);
      col = mix(col, vec3(0.35, 1.85, 0.95), bubble * 0.8 + smoothstep(0.72, 0.98, n) * 0.45);
    } else {
      float w = fbm4(p * 1.8 + vec2(u_time * 0.12, u_time * 0.08));
      float w2 = fbm4(p * 2.8 - vec2(u_time * 0.09, -u_time * 0.11));
      float spec = smoothstep(0.58, 0.90, w * w2 * 2.2);
      col = mix(vec3(0.04, 0.09, 0.12), vec3(0.14, 0.27, 0.34), w) + vec3(0.28, 0.36, 0.42) * spec;
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    col = mix(col, u_fogColor, fogT * fogT);
    fragColor = vec4(col, 1.0);
  }`;

  const RUNE_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 2) in vec2 a_uv;
  uniform mat4 u_vp;
  uniform mat4 u_model;
  out vec2 v_uv;
  void main() { v_uv = a_uv; gl_Position = u_vp * u_model * vec4(a_pos, 1.0); }`;

  const RUNE_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  uniform vec3 u_color;
  uniform float u_alpha;
  uniform float u_time;
  uniform int u_style; // 0=aura, 1=decal, 2=beam, 3=telegraph, 4=portal, 6=contact AO, 7=moonlight shaft
  out vec4 fragColor;
  ${GLSL_NOISE}
  void main() {
    if (u_style == 7) {
      float across = sin(clamp(v_uv.x, 0.0, 1.0) * 3.14159265);
      float along = smoothstep(0.0, 0.25, v_uv.y) * smoothstep(1.0, 0.12, v_uv.y);
      float shimmer = 0.90 + 0.10 * sin(v_uv.x * 9.0 + u_time * 0.45);
      fragColor = vec4(u_color, pow(across, 2.2) * along * shimmer * u_alpha);
      return;
    }
    if (u_style == 2) {
      float fadeY = smoothstep(0.0, 0.08, v_uv.y) * pow(1.0 - v_uv.y, 1.65);
      float core = 0.65 + 0.35 * sin(v_uv.x * 18.84955 + u_time * 3.0);
      fragColor = vec4(u_color * (1.35 + 0.35 * (1.0 - v_uv.y)), fadeY * core * u_alpha);
      return;
    }
    vec2 p = (v_uv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    if (u_style == 6) {
      fragColor = vec4(u_color, pow(clamp(1.0 - r, 0.0, 1.0), 1.65) * u_alpha);
      return;
    }
    if (u_style == 1) {
      // Domain-warped FBM coagulated blood splatter pool (lets cracked flagstones breathe!)
      vec2 sp = p * 2.6 + vec2(u_color.r * 19.3, u_color.b * 31.7);
      float w = fbm3(sp);
      float n = fbm3(sp * 1.65 + vec2(w, -w) * 1.4);
      float radial = clamp(1.0 - r, 0.0, 1.0);
      float pool = radial * 0.78 + (n - 0.35) * 0.62;
      float mask = smoothstep(0.32, 0.46, pool) * smoothstep(1.0, 0.68, r);
      float core = smoothstep(0.42, 0.78, pool);
      vec3 col = mix(u_color * 0.72, u_color * 0.34, core);
      float glint = smoothstep(0.68, 0.86, n) * core * 0.22;
      col += vec3(0.38, 0.06, 0.05) * glint;
      fragColor = vec4(col, mask * u_alpha);
      return;
    }
    if (u_style == 3) {
      float outer = smoothstep(0.045, 0.0, abs(r - 0.90));
      float inner = smoothstep(0.02, 0.0, abs(r - 0.72));
      float fill = smoothstep(0.92, 0.0, r) * 0.18;
      float tick = smoothstep(0.25, 0.9, sin(ang * 12.0 + u_time * 2.5)) * smoothstep(0.06, 0.0, abs(r - 0.81));
      fragColor = vec4(u_color * 1.4, (outer * 0.95 + inner * 0.45 + tick * 0.6 + fill) * u_alpha);
      return;
    }
    if (u_style == 4) {
      float swirl = sin(r * 16.0 - u_time * 5.2 + ang * 3.0) * 0.5 + 0.5;
      float swirl2 = cos(r * 11.0 + u_time * 3.8 - ang * 2.0) * 0.5 + 0.5;
      float disc = smoothstep(1.0, 0.68, r);
      float core = smoothstep(0.45, 0.0, r);
      vec3 c = u_color * (0.75 + swirl * 1.1 + swirl2 * 0.6) + vec3(0.9, 0.97, 1.0) * core * 1.6;
      fragColor = vec4(c, disc * u_alpha);
      return;
    }
    float a1 = ang + u_time * 0.50;
    float a2 = ang - u_time * 0.85;
    float outerRing = smoothstep(0.026, 0.004, abs(r - 0.89));
    float midRing = smoothstep(0.018, 0.003, abs(r - 0.69));
    float innerRing = smoothstep(0.018, 0.003, abs(r - 0.38));
    float spikes = pow(max(0.0, cos(a1 * 12.0)), 6.0) * smoothstep(0.99, 0.78, r) * smoothstep(0.52, 0.86, r) * 0.95;
    float sigilTicks = smoothstep(0.55, 0.98, sin(a1 * 16.0)) * smoothstep(0.075, 0.012, abs(r - 0.78));
    float runes = smoothstep(0.52, 0.96, sin(a2 * 8.0) * cos(a2 * 3.0)) * smoothstep(0.095, 0.015, abs(r - 0.54));
    float softCore = smoothstep(0.95, 0.0, r) * 0.16;
    float pulse = 0.88 + 0.16 * sin(u_time * 3.4);
    float intensity = (outerRing * 1.15 + midRing * 0.75 + innerRing * 0.65 + spikes + sigilTicks * 0.85 + runes * 0.95 + softCore) * pulse;
    fragColor = vec4(u_color * (1.35 * intensity), clamp(intensity, 0.0, 1.0) * u_alpha);
  }`;

  const FX_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 1) in vec2 a_uv;
  layout(location = 2) in vec4 a_col;
  uniform mat4 u_vp;
  out vec2 v_uv;
  out vec4 v_col;
  void main() { v_uv = a_uv; v_col = a_col; gl_Position = u_vp * vec4(a_pos, 1.0); }`;

  // Domain-warped 4-octave FBM procedural flame-tongue billboard shader
  const FLAME_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  in vec4 v_col;
  uniform float u_time;
  out vec4 fragColor;
  ${GLSL_NOISE}
  void main() {
    vec2 uv = v_uv;
    float seed = v_col.a;
    float cx = uv.x - 0.5;
    float sway = sin(u_time * 6.8 + uv.y * 5.2 + seed * 11.0) * 0.15 * uv.y;
    float width = mix(0.49, 0.07, pow(uv.y, 0.82));
    float side = 1.0 - abs(cx - sway) / max(width, 0.04);

    float warp = fbm4(vec2(cx * 3.2 + seed * 2.1, uv.y * 2.5 - u_time * 3.6));
    float n = fbm4(vec2((cx - sway) * 4.4 + warp * 0.9 + seed * 3.3, uv.y * 3.8 - u_time * 4.8));
    float shape = side + (n - 0.44) * 0.95 - uv.y * 0.24;
    float alpha = smoothstep(0.06, 0.54, shape) * smoothstep(0.0, 0.14, uv.y) * smoothstep(1.0, 0.48, uv.y);
    if (alpha < 0.02) discard;

    vec3 darkRed = vec3(0.85, 0.09, 0.01);
    vec3 orange = vec3(2.25, 0.66, 0.05);
    vec3 gold = vec3(3.15, 2.05, 0.55);
    vec3 col = mix(darkRed, orange, smoothstep(0.20, 0.62, shape));
    col = mix(col, gold, smoothstep(0.64, 1.04, shape) * (1.0 - uv.y * 0.40));
    fragColor = vec4(col * v_col.rgb, alpha * 0.90);
  }`;

  // Backlit volumetric FBM smoke shader (fiery molten under-lighting!)
  const SMOKE_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  in vec4 v_col; // rgb = underlit bounce multiplier, a = alpha
  uniform float u_time;
  out vec4 fragColor;
  ${GLSL_NOISE}
  void main() {
    vec2 p = (v_uv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float swirl = fbm3(p * 1.65 + vec2(u_time * 0.22, -u_time * 0.34));
    float puff = smoothstep(1.0, 0.18, r + (swirl - 0.5) * 0.55);
    if (puff < 0.02) discard;
    // Bottom lit warm backlit orange-amber from lava/forge below; top cools to volcanic charcoal
    vec3 underLit = vec3(1.1, 0.42, 0.10) * v_col.rgb;
    vec3 topCool = vec3(0.10, 0.08, 0.09);
    float underMask = smoothstep(0.65, -0.75, p.y) * (0.45 + swirl * 0.55);
    vec3 col = mix(topCool, underLit, underMask);
    fragColor = vec4(col, puff * v_col.a);
  }`;

  const FX_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  in vec4 v_col;
  out vec4 fragColor;
  void main() {
    vec2 p = (v_uv - 0.5) * 2.0;
    float d2 = dot(p, p);
    if (d2 > 1.0) discard;
    float falloff = pow(1.0 - d2, 1.75);
    fragColor = vec4(v_col.rgb * falloff, v_col.a * falloff);
  }`;

  const RIBBON_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  in vec4 v_col;
  out vec4 fragColor;
  void main() {
    float across = sin(clamp(v_uv.y, 0.0, 1.0) * 3.14159265);
    float core = pow(across, 0.75);
    fragColor = vec4(v_col.rgb * (0.7 + core * 1.1), v_col.a * core);
  }`;

  const POST_VS = `#version 300 es
  const vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  out vec2 v_uv;
  void main() {
    vec2 p = pos[gl_VertexID];
    gl_Position = vec4(p, 0.0, 1.0);
    v_uv = p * 0.5 + 0.5;
  }`;

  const BRIGHT_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  uniform float u_threshold;
  out vec4 fragColor;
  void main() {
    vec3 c = texture(u_tex, v_uv).rgb;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float knee = 0.25;
    float soft = clamp(lum - u_threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    float contrib = max(soft, lum - u_threshold) / max(lum, 1e-4);
    fragColor = vec4(c * max(contrib, 0.0), 1.0);
  }`;

  const COPY_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  out vec4 fragColor;
  void main() { fragColor = texture(u_tex, v_uv); }`;

  const BLUR_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  uniform vec2 u_dir;
  out vec4 fragColor;
  void main() {
    const float w[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
    vec3 sum = texture(u_tex, v_uv).rgb * w[0];
    for (int i = 1; i < 5; i++) {
      vec2 off = u_dir * float(i);
      sum += texture(u_tex, v_uv + off).rgb * w[i];
      sum += texture(u_tex, v_uv - off).rgb * w[i];
    }
    fragColor = vec4(sum, 1.0);
  }`;

  const COMPOSITE_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  uniform sampler2D u_scene;
  uniform sampler2D u_bloom0;
  uniform sampler2D u_bloom1;
  uniform sampler2D u_bloom2;
  uniform float u_bloomStrength;
  uniform float u_exposure;
  uniform vec3 u_shadowTint;
  uniform vec3 u_highlightTint;
  uniform float u_time;
  uniform float u_crushBlacks;
  out vec4 fragColor;

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  float grainHash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123);
  }

  void main() {
    vec2 dir = v_uv - 0.5;
    float r2 = dot(dir, dir);
    float ca = 0.0022 * r2;
    vec3 hdr = vec3(
      texture(u_scene, v_uv + dir * ca).r,
      texture(u_scene, v_uv).g,
      texture(u_scene, v_uv - dir * ca).b
    );

    // 3-Level wide bloom pyramid sum (half + quarter + eighth)
    vec3 bHalf = texture(u_bloom0, v_uv).rgb;
    vec3 bQtr  = texture(u_bloom1, v_uv).rgb;
    vec3 bEth  = texture(u_bloom2, v_uv).rgb;
    vec3 bloom = bHalf * 0.45 + bQtr * 0.35 + bEth * 0.28;

    vec3 col = (hdr + bloom * u_bloomStrength) * u_exposure;
    col = aces(col);

    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col *= mix(u_shadowTint, u_highlightTint, smoothstep(0.16, 0.80, lum));
    if (u_crushBlacks > 0.01) col = mix(col, smoothstep(0.025, 1.0, col), u_crushBlacks);

    float vig = 1.0 - smoothstep(0.32, 0.88, r2 * 2.15);
    col *= mix(0.66, 1.0, vig);

    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
    float n = grainHash(gl_FragCoord.xy + vec2(fract(u_time) * 37.0, fract(u_time * 1.3) * 19.0)) - 0.5;
    col = clamp(col + vec3(n * mix(0.026, 0.006, smoothstep(0.0, 0.72, lum))), 0.0, 1.0);
    fragColor = vec4(col, 1.0);
  }`;

  // --------------------------------------------------------------------------
  // Shader Compilation Helper
  // --------------------------------------------------------------------------
  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('[SOA Shader Error]', gl.getShaderInfoLog(sh), '\n', src);
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[SOA Link Error]', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    const uniforms = Object.create(null);
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (!info) continue;
      const cleanName = info.name.replace(/\[0\]$/, '');
      uniforms[cleanName] = gl.getUniformLocation(prog, info.name);
      if (info.name.endsWith('[0]')) uniforms[info.name] = uniforms[cleanName];
    }
    return { prog, u: uniforms };
  }

  // --------------------------------------------------------------------------
  // Color & Helpers
  // --------------------------------------------------------------------------
  function toRGB(c, fallback) {
    if (!c) return fallback || [1, 1, 1];
    if (Array.isArray(c) || c instanceof Float32Array) return [c[0], c[1], c[2]];
    if (typeof c === 'string' && c.startsWith('#')) {
      const h = c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1, 7);
      const n = parseInt(h, 16);
      if (!Number.isNaN(n)) return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
    return fallback || [1, 1, 1];
  }

  const ELEMENT_GLOW = {
    fire: [1.9, 0.55, 0.08], ice: [0.35, 1.3, 2.0], frost: [0.35, 1.3, 2.0],
    cold: [0.35, 1.3, 2.0], lightning: [0.55, 1.15, 2.4], poison: [0.25, 1.85, 0.45],
    arcane: [1.15, 0.45, 2.2], shadow: [0.95, 0.30, 1.8], holy: [1.85, 1.50, 0.55]
  };

  function getWeaponMeshName(sub) {
    return ({ sword: 'weapon_sword', greatsword: 'weapon_greatsword', axe: 'weapon_axe', hammer: 'weapon_hammer', bow: 'weapon_bow', crossbow: 'weapon_crossbow', staff: 'weapon_staff', wand: 'weapon_wand' })[sub] || 'weapon_sword';
  }
  function getOffhandMeshName(sub) {
    return ({ shield: 'offhand_shield', tower_shield: 'offhand_tower_shield', quiver: 'offhand_quiver', focus: 'offhand_focus' })[sub] || null;
  }
  function getHelmMeshName(sub) {
    return ({ helm_knight: 'helm_knight', helm_horned: 'helm_horned', helm_hood: 'helm_hood', helm_crown: 'helm_crown', helm_wizard: 'helm_wizard' })[sub] || null;
  }

  const matI = M.mat4Create();
  const matTmp = M.mat4Create(), matTmp2 = M.mat4Create(), matTmp3 = M.mat4Create();
  const matJoint = M.mat4Create(), matSub = M.mat4Create(), matChar = M.mat4Create();

  // --------------------------------------------------------------------------
  // Internal State
  // --------------------------------------------------------------------------
  let gl = null, canvas = null, dpr = 1, viewW = 1, viewH = 1;
  let progShadow = null, progPBR = null, progTerrain = null, progLiquid = null;
  let progRune = null, progFX = null, progRibbon = null, progFlame = null, progSmoke = null;
  let progBright = null, progCopy = null, progBlur = null, progComposite = null;

  const SHADOW_SIZE = 2048;
  let shadowFBO = null, shadowTex = null;
  let hdrFBO = null, hdrTex = null, hdrDepth = null;
  // 3-Level bloom pyramid: [0]=half, [1]=quarter, [2]=eighth
  const bloomLevels = [
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 },
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 },
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 }
  ];
  let useHDR = false, postReady = false, emptyVAO = null;

  const camPos = [14.5, 17.8, 14.5], camTarget = [0, 0.8, 0];
  const matView = M.mat4Create(), matProj = M.mat4Create(), matVP = M.mat4Create(), matInvVP = M.mat4Create();
  const matLightView = M.mat4Create(), matLightProj = M.mat4Create(), matLightVP = M.mat4Create();

  const MAX_LIGHTS = 32;
  const lightPosRadData = new Float32Array(MAX_LIGHTS * 4);
  const lightColIntData = new Float32Array(MAX_LIGHTS * 4);

  const MAX_FX_VERTS = 12288;
  let fxBuf = null, fxVAO = null;
  const fxData = new Float32Array(MAX_FX_VERTS * 9);
  let fxVertCount = 0;

  let mapCache = null, builtMapRef = null;
  let curBiome = SOA.BIOMES.town, curNumLights = 0, isShadowPass = false;

  // --------------------------------------------------------------------------
  // Framebuffers (2048 Shadow + HDR + 3-Level Bloom Pyramid)
  // --------------------------------------------------------------------------
  function createShadowTarget() {
    shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    shadowFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(shadowFBO); shadowFBO = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function destroyPostTargets() {
    if (hdrFBO) gl.deleteFramebuffer(hdrFBO);
    if (hdrTex) gl.deleteTexture(hdrTex);
    if (hdrDepth) gl.deleteRenderbuffer(hdrDepth);
    for (let lv = 0; lv < 3; lv++) {
      for (let i = 0; i < 2; i++) {
        if (bloomLevels[lv].fbo[i]) gl.deleteFramebuffer(bloomLevels[lv].fbo[i]);
        if (bloomLevels[lv].tex[i]) gl.deleteTexture(bloomLevels[lv].tex[i]);
        bloomLevels[lv].fbo[i] = null; bloomLevels[lv].tex[i] = null;
      }
    }
    hdrFBO = null; hdrTex = null; hdrDepth = null; postReady = false;
  }

  function createPostTargets(w, h) {
    destroyPostTargets();
    if (w < 2 || h < 2) return;
    const floatExt = gl.getExtension('EXT_color_buffer_float');
    const halfExt = gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    gl.getExtension('OES_texture_half_float_linear');

    const fmts = [];
    if (floatExt || halfExt) fmts.push({ internal: gl.RGBA16F, type: gl.HALF_FLOAT, hdr: true });
    fmts.push({ internal: gl.RGBA8, type: gl.UNSIGNED_BYTE, hdr: false });

    for (const fmt of fmts) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, w, h, 0, gl.RGBA, fmt.type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        hdrFBO = fbo; hdrTex = tex; hdrDepth = rb; useHDR = fmt.hdr; break;
      }
      gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(rb); gl.deleteTexture(tex);
    }
    if (!hdrFBO) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return; }

    const bInt = useHDR ? gl.RGBA16F : gl.RGBA8;
    const bType = useHDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    for (let lv = 0; lv < 3; lv++) {
      const div = 1 << (lv + 1);
      const lw = Math.max(1, Math.floor(w / div));
      const lh = Math.max(1, Math.floor(h / div));
      bloomLevels[lv].w = lw;
      bloomLevels[lv].h = lh;
      for (let i = 0; i < 2; i++) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, bInt, lw, lh, 0, gl.RGBA, bType, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
          bloomLevels[lv].fbo[i] = fbo; bloomLevels[lv].tex[i] = tex;
        } else {
          gl.deleteFramebuffer(fbo); gl.deleteTexture(tex);
        }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    postReady = !!(hdrFBO && bloomLevels[0].fbo[0] && bloomLevels[1].fbo[0] && bloomLevels[2].fbo[0]);
  }

  // --------------------------------------------------------------------------
  // VFX Batch Helpers
  // --------------------------------------------------------------------------
  const camRight = [1, 0, 0], camUp = [0, 1, 0];
  function updateCamBasis() {
    camRight[0] = matView[0]; camRight[1] = matView[4]; camRight[2] = matView[8];
    camUp[0] = matView[1];    camUp[1] = matView[5];    camUp[2] = matView[9];
  }
  function fxReset() { fxVertCount = 0; }
  function fxPushVert(x, y, z, u, v, r, g, b, a) {
    if (fxVertCount >= MAX_FX_VERTS) return;
    const k = fxVertCount * 9;
    fxData[k] = x; fxData[k + 1] = y; fxData[k + 2] = z;
    fxData[k + 3] = u; fxData[k + 4] = v;
    fxData[k + 5] = r; fxData[k + 6] = g; fxData[k + 7] = b; fxData[k + 8] = a;
    fxVertCount++;
  }
  function fxPushQuad(p0, p1, p2, p3, r, g, b, a, u0, v0, u1, v1) {
    if (fxVertCount + 6 > MAX_FX_VERTS) return;
    const ua = u0 === undefined ? 0 : u0, va = v0 === undefined ? 0 : v0;
    const ub = u1 === undefined ? 1 : u1, vb = v1 === undefined ? 1 : v1;
    fxPushVert(p0[0], p0[1], p0[2], ua, va, r, g, b, a);
    fxPushVert(p1[0], p1[1], p1[2], ub, va, r, g, b, a);
    fxPushVert(p2[0], p2[1], p2[2], ub, vb, r, g, b, a);
    fxPushVert(p0[0], p0[1], p0[2], ua, va, r, g, b, a);
    fxPushVert(p2[0], p2[1], p2[2], ub, vb, r, g, b, a);
    fxPushVert(p3[0], p3[1], p3[2], ua, vb, r, g, b, a);
  }
  function fxFlush(prog, additive, timeVal) {
    if (fxVertCount === 0 || !prog) return;
    gl.useProgram(prog.prog);
    gl.uniformMatrix4fv(prog.u.u_vp, false, matVP);
    if (prog.u.u_time && timeVal !== undefined) gl.uniform1f(prog.u.u_time, timeVal);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(fxVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fxData.subarray(0, fxVertCount * 9));
    gl.drawArrays(gl.TRIANGLES, 0, fxVertCount);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    fxVertCount = 0;
  }
  function pushBillboard(x, y, z, size, r, g, b, a) {
    const hs = size * 0.5;
    const rx = camRight[0] * hs, ry = camRight[1] * hs, rz = camRight[2] * hs;
    const ux = camUp[0] * hs,    uy = camUp[1] * hs,    uz = camUp[2] * hs;
    fxPushQuad(
      [x - rx - ux, y - ry - uy, z - rz - uz],
      [x + rx - ux, y + ry - uy, z + rz - uz],
      [x + rx + ux, y + ry + uy, z + rz + uz],
      [x - rx + ux, y - ry + uy, z - rz + uz],
      r, g, b, a
    );
  }
  function pushFlameBillboard(x, y, z, width, height, tr, tg, tb, seed) {
    const hw = width * 0.5;
    const rx = camRight[0] * hw, rz = camRight[2] * hw;
    fxPushQuad([x - rx, y, z - rz], [x + rx, y, z + rz], [x + rx, y + height, z + rz], [x - rx, y + height, z - rz], tr, tg, tb, seed, 0, 0, 1, 1);
  }

  // --------------------------------------------------------------------------
  // Static Map Batching + 4x Smoothed Splat-Map Texture Builder
  // --------------------------------------------------------------------------
  function getTile(map, gx, gz) {
    if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.height) return T.VOID;
    if (Array.isArray(map.tiles[0])) return map.tiles[gz][gx];
    return map.tiles[gz * map.width + gx];
  }

  function clearMapCache() {
    if (!mapCache || !gl) { mapCache = null; return; }
    for (const k of ['terrainMesh', 'walls', 'wallTrim', 'lava', 'water']) {
      if (mapCache[k]) SOA.Meshes.destroy(gl, mapCache[k]);
    }
    if (mapCache.splatTex) gl.deleteTexture(mapCache.splatTex);
    mapCache = null; builtMapRef = null;
  }

  function buildSplatTexture(map, biomeId) {
    const w = map.width, h = map.height;
    const sw = w * 4, sh = h * 4;
    const isCathedral = biomeId === 'cathedral';
    const isMolten = biomeId === 'molten';
    const len = sw * sh;
    let r = new Float32Array(len), g = new Float32Array(len);
    let b = new Float32Array(len), a = new Float32Array(len);

    // Distance field to nearest LAVA / WATER / WALL for proximity heat & damp bleed
    const isOpen = (t) => t !== T.VOID && t !== T.WALL;
    for (let sy = 0; sy < sh; sy++) {
      const gz = Math.floor(sy / 4);
      for (let sx = 0; sx < sw; sx++) {
        const gx = Math.floor(sx / 4);
        const t = getTile(map, gx, gz);
        const i = sy * sw + sx;
        const sec = (t === T.CARPET || t === T.COBBLE);
        r[i] = sec ? 0.0 : 1.0;
        g[i] = sec ? 1.0 : 0.0;

        let wallNear = 0.0, proxMax = 0.0;
        for (let oy = -3; oy <= 3; oy++) {
          for (let ox = -3; ox <= 3; ox++) {
            const nt = getTile(map, gx + ox, gz + oy);
            const d = Math.hypot(ox, oy);
            if (nt === T.WALL && d <= 1.5) wallNear = Math.max(wallNear, 0.72 * (1 - d / 2.2));
            if (nt === T.LAVA || nt === T.WATER) {
              if (d <= 3.6) proxMax = Math.max(proxMax, 1.0 - d / 3.6);
            }
          }
        }
        b[i] = Math.min(1.0, wallNear + proxMax * 0.65);
        a[i] = proxMax;
        if (!isOpen(t) && t !== T.WALL) { r[i] = 1.0; g[i] = 0.0; }
      }
    }

    const blurChan = (src, passes) => {
      let cur = src, tmp = new Float32Array(len);
      const kw = [0.25, 0.5, 0.25];
      for (let p = 0; p < passes; p++) {
        // Horizontal
        for (let y = 0; y < sh; y++) {
          const row = y * sw;
          for (let x = 0; x < sw; x++) {
            const xl = Math.max(0, x - 1), xr = Math.min(sw - 1, x + 1);
            tmp[row + x] = cur[row + xl] * kw[0] + cur[row + x] * kw[1] + cur[row + xr] * kw[2];
          }
        }
        // Vertical
        for (let y = 0; y < sh; y++) {
          const yt = Math.max(0, y - 1) * sw, ym = y * sw, yb = Math.min(sh - 1, y + 1) * sw;
          for (let x = 0; x < sw; x++) {
            cur[ym + x] = tmp[yt + x] * kw[0] + tmp[ym + x] * kw[1] + tmp[yb + x] * kw[2];
          }
        }
      }
      return cur;
    };

    const gPasses = isCathedral ? 1 : 3;
    r = blurChan(r, isCathedral ? 1 : 3);
    g = blurChan(g, gPasses);
    b = blurChan(b, 3);
    a = blurChan(a, 3);

    // Slight organic FBM noise perturbation into secondary/damp channels
    const px = new Uint8Array(len * 4);
    for (let i = 0; i < len; i++) {
      const x = i % sw, y = Math.floor(i / sw);
      const n = Math.sin(x * 0.43 + y * 0.31) * 0.06 + Math.cos(x * 0.27 - y * 0.51) * 0.05;
      const ri = M.clamp(Math.round((r[i] + (isCathedral ? 0 : n)) * 255), 0, 255);
      const gi = M.clamp(Math.round((g[i] + (isCathedral ? 0 : -n)) * 255), 0, 255);
      const bi = M.clamp(Math.round((b[i] + (isMolten ? 0.12 : 0.0)) * 255), 0, 255);
      const ai = M.clamp(Math.round(a[i] * 255), 0, 255);
      px[i * 4] = ri; px[i * 4 + 1] = gi; px[i * 4 + 2] = bi; px[i * 4 + 3] = ai;
    }

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function buildMapGeometry(map) {
    if (!gl || !map || !map.tiles) return;
    clearMapCache();
    builtMapRef = map;

    const ts = map.tileSize || SOA.TILE_SIZE;
    const w = map.width, h = map.height;
    const ox = map.offsetX || 0, oz = map.offsetZ || 0;
    const biomeId = map.biome || map.biomeId || SOA.State.biomeId || 'town';
    const isTown = biomeId === 'town', isMolten = biomeId === 'molten', isCatacombs = biomeId === 'catacombs', isCathedral = biomeId === 'cathedral';

    const GB = SOA.Meshes.GeomBuilder;
    const bTerrain = new GB(), bWalls = new GB(), bTrim = new GB(), bLava = new GB(), bWater = new GB();
    const pillars = [], waypoints = [], stairsDown = [], stairsUp = [], grassTufts = [], lavaGlowCenters = [];

    const wallH = isTown ? 2.55 : 3.25;
    const pitDepth = -0.82, liqY = -0.58;
    const rng = M.createRNG((map.seed || 42) + 99);
    const isOpen = (t) => t !== T.VOID && t !== T.WALL;
    const isLiquid = (t) => t === T.LAVA || t === T.WATER;

    for (let gz = 0; gz < h; gz++) {
      for (let gx = 0; gx < w; gx++) {
        const tile = getTile(map, gx, gz);
        if (tile === T.VOID) continue;
        const cx = ox + (gx + 0.5) * ts, cz = oz + (gz + 0.5) * ts;
        const x0 = cx - ts * 0.5, x1 = cx + ts * 0.5, z0 = cz - ts * 0.5, z1 = cz + ts * 0.5;

        if (tile === T.WALL) {
          const nN = getTile(map, gx, gz - 1), nS = getTile(map, gx, gz + 1), nW = getTile(map, gx - 1, gz), nE = getTile(map, gx + 1, gz);
          if (!(isOpen(nN) || isOpen(nS) || isOpen(nW) || isOpen(nE))) continue;
          bWalls.addFace([x0, wallH, z1], [x1, wallH, z1], [x1, wallH, z0], [x0, wallH, z0], x0 / 8, z0 / 8, x1 / 8, z1 / 8);
          bTrim.addBox(cx, wallH - 0.14, cz, ts + 0.18, 0.30, ts + 0.18, 0.7);
          bTrim.addBox(cx, 0.16, cz, ts + 0.14, 0.34, ts + 0.14, 0.7);
          const uS = 0.65, vS = wallH / (ts * 1.45), uOff = (gx + gz) * 0.31;
          if (isOpen(nS)) bWalls.addFace([x0, 0, z1], [x1, 0, z1], [x1, wallH, z1], [x0, wallH, z1], uOff, 0, uOff + uS, vS);
          if (isOpen(nN)) bWalls.addFace([x1, 0, z0], [x0, 0, z0], [x0, wallH, z0], [x1, wallH, z0], uOff, 0, uOff + uS, vS);
          if (isOpen(nE)) bWalls.addFace([x1, 0, z1], [x1, 0, z0], [x1, wallH, z0], [x1, wallH, z1], uOff, 0, uOff + uS, vS);
          if (isOpen(nW)) bWalls.addFace([x0, 0, z0], [x0, 0, z1], [x0, wallH, z1], [x0, wallH, z0], uOff, 0, uOff + uS, vS);
          continue;
        }

        if (tile === T.LAVA || tile === T.WATER) {
          if (tile === T.LAVA) {
            bLava.addFace([x0, liqY, z1], [x1, liqY, z1], [x1, liqY, z0], [x0, liqY, z0], 0, 0, 1, 1);
            if ((gx + gz) % 2 === 0) lavaGlowCenters.push({ x: cx, y: 0.45, z: cz });
          } else {
            bWater.addFace([x0, liqY, z1], [x1, liqY, z1], [x1, liqY, z0], [x0, liqY, z0], 0, 0, 1, 1);
          }
          continue;
        }

        // Single continuous walkable terrain mesh (seamless height-splatted!)
        bTerrain.addFace([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], x0 / 7.5, z1 / 7.5, x1 / 7.5, z0 / 7.5);

        // Deep recessed lava/water pit parapet curb architecture
        const addDrop = (p0, p1, adjTile) => {
          bWalls.addFace([p0[0], pitDepth, p0[1]], [p1[0], pitDepth, p1[1]], [p1[0], 0.0, p1[1]], [p0[0], 0.0, p0[1]], 0, 0, 1, 0.45);
          const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
          const horiz = Math.abs(p0[0] - p1[0]) > 0.1;
          if (adjTile === T.LAVA) {
            bTrim.addBox(mx, 0.15, mz, horiz ? ts + 0.14 : 0.36, 0.32, horiz ? 0.36 : ts + 0.14, 0.7);
            bTrim.addBox(p0[0], 0.24, p0[1], 0.44, 0.48, 0.44, 0.75, 0.86, 0.86);
            bTrim.addBox(mx, -0.34, mz, horiz ? ts * 0.52 : 0.28, 0.58, horiz ? 0.28 : ts * 0.52, 0.7);
          } else {
            bTrim.addBox(mx, 0.05, mz, horiz ? ts + 0.08 : 0.22, 0.12, horiz ? 0.22 : ts + 0.08, 0.65);
          }
        };
        const tS = getTile(map, gx, gz + 1), tN = getTile(map, gx, gz - 1), tE = getTile(map, gx + 1, gz), tW = getTile(map, gx - 1, gz);
        if (isLiquid(tS)) addDrop([x0, z1], [x1, z1], tS);
        if (isLiquid(tN)) addDrop([x1, z0], [x0, z0], tN);
        if (isLiquid(tE)) addDrop([x1, z1], [x1, z0], tE);
        if (isLiquid(tW)) addDrop([x0, z0], [x0, z1], tW);

        if (tile === T.PILLAR) pillars.push({ x: cx, z: cz, rot: Math.floor(rng() * 4) * Math.PI * 0.5 });
        else if (tile === T.WAYPOINT) waypoints.push({ x: cx, z: cz });
        else if (tile === T.STAIRS_DOWN) stairsDown.push({ x: cx, z: cz });
        else if (tile === T.STAIRS_UP) stairsUp.push({ x: cx, z: cz });

        if (isTown && (tile === T.GRASS || tile === T.FLOOR) && rng() < 0.36) {
          const count = rng() < 0.48 ? 2 : 1;
          for (let i = 0; i < count; i++) {
            grassTufts.push({ x: cx + (rng() - 0.5) * ts * 0.78, z: cz + (rng() - 0.5) * ts * 0.78, s: 0.72 + rng() * 0.68, ry: rng() * Math.PI * 2 });
          }
        }
      }
    }

    const up = (b) => b.idx.length > 0 ? SOA.Meshes.upload(gl, b.build()) : null;
    mapCache = {
      biomeId, isMolten, isCatacombs, isTown, isCathedral,
      worldW: w * ts, worldH: h * ts,
      terrainMesh: up(bTerrain),
      splatTex: buildSplatTexture(map, biomeId),
      walls: up(bWalls), wallTrim: up(bTrim), lava: up(bLava), water: up(bWater),
      pillars, waypoints, stairsDown, stairsUp, grassTufts, lavaGlowCenters
    };
  }

  // --------------------------------------------------------------------------
  // Draw Helpers
  // --------------------------------------------------------------------------
  function drawPBRMesh(meshNameOrObj, modelMat, texKey, tint, opts) {
    const mesh = typeof meshNameOrObj === 'string' ? SOA.Meshes.get(meshNameOrObj) : meshNameOrObj;
    if (!mesh || mesh.count === 0) return;
    if (isShadowPass) {
      gl.uniformMatrix4fv(progShadow.u.u_model, false, modelMat);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      return;
    }
    const tex = SOA.Textures.get(texKey || 'white');
    const o = opts || {};
    gl.uniformMatrix4fv(progPBR.u.u_model, false, modelMat);
    const uvS = o.uvScale || [1, 1];
    gl.uniform2f(progPBR.u.u_uvScale, uvS[0], uvS[1]);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.albedo);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.normal);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex.orm || SOA.Textures.get('white').orm);

    const t = tint || [1, 1, 1];
    gl.uniform3f(progPBR.u.u_tint, t[0], t[1], t[2]);
    const em = o.emissive || [0, 0, 0];
    gl.uniform3f(progPBR.u.u_emissive, em[0], em[1], em[2]);
    gl.uniform1f(progPBR.u.u_roughness, o.roughness !== undefined ? o.roughness : tex.roughness);
    gl.uniform1f(progPBR.u.u_metallic, o.metallic !== undefined ? o.metallic : tex.metallic);
    gl.uniform1f(progPBR.u.u_normalStrength, o.normalStrength !== undefined ? o.normalStrength : 1.0);
    gl.uniform1f(progPBR.u.u_pomScale, o.pomScale !== undefined ? o.pomScale : 0.0);
    if (o.noRim) gl.uniform1f(progPBR.u.u_rimStrength, 0.0);
    gl.uniform1f(progPBR.u.u_alpha, o.alpha !== undefined ? o.alpha : 1.0);
    gl.uniform1f(progPBR.u.u_flash, o.flash || 0);
    gl.uniform1f(progPBR.u.u_freeze, o.freeze || 0);
    gl.uniform1f(progPBR.u.u_poison, o.poison || 0);

    if (o.doubleSided) gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    if (o.doubleSided) gl.enable(gl.CULL_FACE);
    if (o.noRim) gl.uniform1f(progPBR.u.u_rimStrength, curBiome.id === 'molten' ? 0.56 : 0.42);
  }

  function drawRuneQuad(x, y, z, radius, rotY, color, alpha, style, timeVal, upright) {
    if (isShadowPass) return;
    gl.useProgram(progRune.prog);
    gl.uniformMatrix4fv(progRune.u.u_vp, false, matVP);
    M.mat4TRS(matTmp, x, y, z, upright ? Math.PI * 0.5 : 0, rotY, 0, radius * 2, 1, radius * 2);
    gl.uniformMatrix4fv(progRune.u.u_model, false, matTmp);
    gl.uniform3f(progRune.u.u_color, color[0], color[1], color[2]);
    gl.uniform1f(progRune.u.u_alpha, alpha);
    gl.uniform1f(progRune.u.u_time, timeVal);
    gl.uniform1i(progRune.u.u_style, style || 0);
    gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, (style === 1 || style === 6) ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
    const mesh = SOA.Meshes.get('plane');
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
  }

  function drawLootBeam(x, y, z, radius, height, color, alpha, timeVal) {
    if (isShadowPass) return;
    gl.useProgram(progRune.prog);
    gl.uniformMatrix4fv(progRune.u.u_vp, false, matVP);
    M.mat4TRS(matTmp, x, y, z, 0, timeVal * 0.6, 0, radius * 2, height, radius * 2);
    gl.uniformMatrix4fv(progRune.u.u_model, false, matTmp);
    gl.uniform3f(progRune.u.u_color, color[0], color[1], color[2]);
    gl.uniform1f(progRune.u.u_alpha, alpha);
    gl.uniform1f(progRune.u.u_time, timeVal);
    gl.uniform1i(progRune.u.u_style, 2);
    gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    const mesh = SOA.Meshes.get('beam');
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
  }

  // --------------------------------------------------------------------------
  // Hero, Enemy & NPC Rendering
  // --------------------------------------------------------------------------
  function getRarityEmissive(item, timeVal) {
    if (!item) return [0, 0, 0];
    if (item.enchantElement) {
      const eCol = ELEMENT_GLOW[String(item.enchantElement).toLowerCase()];
      if (eCol) {
        const p = 0.14 + 0.05 * Math.sin(timeVal * 4.2);
        return [eCol[0] * p, eCol[1] * p, eCol[2] * p];
      }
    }
    const rar = item.rarity;
    if (rar === 'legendary') return [0.24, 0.10, 0.015];
    if (rar === 'epic') return [0.16, 0.05, 0.22];
    if (rar === 'rare') return [0.14, 0.10, 0.015];
    return [0, 0, 0];
  }

  function drawHero(hero, timeVal, isPreview) {
    const classDef = SOA.CLASSES[hero.classId || hero.class || 'warrior'] || SOA.CLASSES.warrior;
    const defApp = classDef.defaultAppearance;
    const eq = hero.equipped || hero.equipment || {};
    const armorItem = eq.armor, helmItem = eq.helmet, wepItem = eq.weapon, offItem = eq.offhand;

    const skinCol = toRGB((hero.appearance && hero.appearance.skinColor) || defApp.skinColor);
    const armorCol = armorItem && armorItem.colorTint ? toRGB(armorItem.colorTint) : toRGB(defApp.armorColor);
    const cloakCol = toRGB((hero.appearance && hero.appearance.cloakColor) || defApp.cloakColor);
    const trimCol = toRGB(defApp.trimColor);
    const isRobe = (armorItem && armorItem.subtype === 'robe') || (!armorItem && classDef.id === 'mage');
    const isPlate = (armorItem && armorItem.subtype === 'plate') || (!armorItem && classDef.id === 'warrior');

    const hx = hero.x || 0, hy = hero.y || 0, hz = hero.z || 0;
    const angle = hero.angle !== undefined ? hero.angle : (hero.ry !== undefined ? hero.ry : (hero.facing || 0));
    const speedMag = hero.moving ? 1.0 : Math.min(1, Math.hypot(hero.vx || 0, hero.vz || 0) * 0.25);
    const phase = (hero.anim && hero.anim.runCycle !== undefined) ? hero.anim.runCycle : (hero.animTime !== undefined ? hero.animTime * 9.5 : timeVal * 8.0);
    const walkSwing = isPreview ? 0 : Math.sin(phase) * 0.62 * speedMag;
    const breath = Math.sin(timeVal * 2.8) * 0.035;
    const swingProg = (hero.anim && hero.anim.swingProgress > 0) ? hero.anim.swingProgress : 0;
    const atkT = hero.attackAnim > 0 ? hero.attackAnim : (hero.swingTimer > 0 ? hero.swingTimer : swingProg * 0.3);
    const atkSwing = swingProg > 0 ? Math.sin(swingProg * Math.PI) : (atkT > 0 ? Math.sin(Math.min(1, atkT * 3.8) * Math.PI) : 0);

    const avatarOn = !!(hero.buffs && (hero.buffs.avatar > 0 || hero.buffs.w_avatar > 0));
    const tempestOn = !!(hero.buffs && (hero.buffs.tempest > 0 || hero.buffs.m_tempest > 0));
    const flashRaw = hero.hurtFlash > 0 ? hero.hurtFlash : ((hero.anim && hero.anim.hitFlash > 0) ? hero.anim.hitFlash : 0);
    const flash = flashRaw > 0 ? Math.min(1, flashRaw * 3.5) : 0;
    const freeze = hero.freezeTimer > 0 ? Math.min(1, hero.freezeTimer) : 0;
    const poison = hero.poisonTimer > 0 ? Math.min(1, hero.poisonTimer) : 0;
    const scale = (hero.scale || 1.0) * (avatarOn ? 1.18 : 1.0);
    const status = { flash, freeze, poison, emissive: avatarOn ? [0.85, 0.22, 0.03] : tempestOn ? [0.16, 0.34, 0.85] : [0, 0, 0] };

    const bob = Math.abs(Math.sin(phase)) * 0.07 * speedMag + breath;
    const wwActive = (hero.whirlwindTimer > 0 || hero.whirlwindTime > 0);
    M.mat4TRS(matChar, hx, hy + bob, hz, wwActive ? 0.14 : 0, angle + (wwActive ? timeVal * 18 : 0), 0, scale, scale, scale);

    for (let s = -1; s <= 1; s += 2) {
      M.mat4TRS(matSub, s * 0.16, 0.84, 0, s * walkSwing, 0, 0, 0.95, 0.84, 0.95);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('limb', matJoint, isPlate ? 'metal_dark' : 'cloth', isPlate ? armorCol : [0.18, 0.16, 0.14], {
        flash, freeze, poison, metallic: isPlate ? 0.85 : 0.05, roughness: isPlate ? 0.32 : 0.86
      });
    }

    M.mat4TRS(matSub, 0, 1.18, 0, atkSwing * 0.22, 0, 0, 1, 1, 1);
    M.mat4Multiply(matJoint, matChar, matSub);
    drawPBRMesh(isRobe ? 'torso_robe' : 'torso_armored', matJoint, isRobe ? 'cloth' : (isPlate ? 'metal_dark' : 'cloth'), armorCol, {
      ...status, metallic: isPlate ? 0.90 : isRobe ? 0.06 : 0.22, roughness: isPlate ? 0.28 : 0.82
    });

    if (!isRobe || isPreview) {
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.38, 1.44, 0, 0, 0, s * -0.22, isPlate ? 1.08 : 0.78, isPlate ? 1.0 : 0.75, isPlate ? 1.04 : 0.82);
        M.mat4Multiply(matJoint, matChar, matSub);
        drawPBRMesh('pauldron', matJoint, isPlate ? 'metal_dark' : 'gold_trim', isPlate ? armorCol : trimCol, {
          ...status, metallic: isPlate ? 0.92 : 0.60, roughness: 0.28
        });
      }
    }

    const capeFlutter = 0.08 + speedMag * 0.40 + Math.sin(timeVal * 5.2) * (0.05 + speedMag * 0.15);
    M.mat4TRS(matSub, 0, 1.46, -0.14, capeFlutter, 0, 0, isRobe ? 1.05 : 0.98, isRobe ? 1.04 : 0.96, 1);
    M.mat4Multiply(matJoint, matChar, matSub);
    drawPBRMesh('cloak', matJoint, 'cloth', cloakCol, { flash, freeze, poison, doubleSided: true, roughness: 0.92, metallic: 0.02 });

    M.mat4TRS(matSub, 0, 1.66, 0.02, -atkSwing * 0.1, 0, 0, 1, 1, 1);
    M.mat4Multiply(matJoint, matChar, matSub);
    drawPBRMesh('head_human', matJoint, 'white', skinCol, { flash, freeze, poison, roughness: 0.78, metallic: 0.0 });

    let helmMesh = helmItem ? getHelmMeshName(helmItem.subtype) : null;
    if (!helmMesh && isPreview) helmMesh = classDef.id === 'warrior' ? 'helm_horned' : classDef.id === 'archer' ? 'helm_hood' : 'helm_wizard';
    if (helmMesh) {
      const hCol = (helmItem && helmItem.colorTint) ? toRGB(helmItem.colorTint) : (helmMesh === 'helm_crown' ? trimCol : armorCol);
      M.mat4TRS(matSub, 0, 1.68, 0.02, 0, 0, 0, 1.04, 1.04, 1.04);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh(helmMesh, matJoint, helmMesh === 'helm_hood' || helmMesh === 'helm_wizard' ? 'cloth' : 'metal_dark', hCol, {
        ...status,
        metallic: (helmMesh === 'helm_hood' || helmMesh === 'helm_wizard') ? 0.04 : 0.90,
        roughness: (helmMesh === 'helm_hood' || helmMesh === 'helm_wizard') ? 0.88 : 0.28
      });
    }

    const wSubtype = wepItem ? wepItem.subtype : classDef.preferredWeapons[0];
    const isRanged = wSubtype === 'bow' || wSubtype === 'crossbow';
    const rArmRx = isRanged ? -1.15 - atkSwing * 0.25 : -0.42 - walkSwing * 0.45 - atkSwing * 1.45;
    M.mat4TRS(matSub, -0.38, 1.44, 0.02, rArmRx, 0, -0.14 - atkSwing * 0.35, 1, 1, 1);
    M.mat4Multiply(matTmp2, matChar, matSub);
    M.mat4TRS(matSub, 0, 0, 0, 0, 0, 0, 0.78, 0.66, 0.78);
    M.mat4Multiply(matJoint, matTmp2, matSub);
    drawPBRMesh('limb', matJoint, isPlate ? 'metal_dark' : 'cloth', armorCol, { flash, freeze, poison });

    if (wSubtype) {
      const wepMesh = getWeaponMeshName(wSubtype);
      const wepCol = (wepItem && wepItem.colorTint) ? toRGB(wepItem.colorTint) : [0.76, 0.80, 0.86];
      const wepEmissive = getRarityEmissive(wepItem || (isPreview ? { rarity: 'epic', enchantElement: classDef.id === 'mage' ? 'lightning' : classDef.id === 'warrior' ? 'fire' : 'ice' } : null), timeVal);
      M.mat4TRS(matSub, 0, isRanged ? -0.60 : -0.62, 0.08, isRanged ? 1.15 : (1.25 + atkSwing * 0.55), 0, 0, 1.08, 1.08, 1.08);
      M.mat4Multiply(matJoint, matTmp2, matSub);
      drawPBRMesh(wepMesh, matJoint, (wSubtype === 'bow' || wSubtype === 'staff') ? 'wood_planks' : 'metal_dark', wepCol, {
        emissive: wepEmissive, metallic: (wSubtype === 'bow' || wSubtype === 'staff') ? 0.25 : 0.94, roughness: 0.24, flash, freeze, poison
      });
    }

    const offSub = offItem ? offItem.subtype : (isPreview ? classDef.preferredOffhand : null);
    M.mat4TRS(matSub, 0.38, 1.44, 0.02, (offSub === 'shield' || offSub === 'tower_shield') ? -0.68 : -0.25 + walkSwing * 0.45, 0, 0.14, 1, 1, 1);
    M.mat4Multiply(matTmp3, matChar, matSub);
    M.mat4TRS(matSub, 0, 0, 0, 0, 0, 0, 0.78, 0.66, 0.78);
    M.mat4Multiply(matJoint, matTmp3, matSub);
    drawPBRMesh('limb', matJoint, isPlate ? 'metal_dark' : 'cloth', armorCol, { flash, freeze, poison });

    if (offSub) {
      const offMesh = getOffhandMeshName(offSub);
      const isShield = offSub === 'shield' || offSub === 'tower_shield';
      const offCol = isShield ? [0.28, 0.30, 0.35] : ((offItem && offItem.colorTint) ? toRGB(offItem.colorTint) : trimCol);
      const offEm = isShield ? [0, 0, 0] : getRarityEmissive(offItem || (isPreview && offSub === 'focus' ? { rarity: 'epic', enchantElement: 'arcane' } : null), timeVal);
      if (offSub === 'quiver') {
        M.mat4TRS(matSub, -0.05, 1.28, -0.26, 0.14, 0, 0.48, 0.95, 0.95, 0.95);
        M.mat4Multiply(matJoint, matChar, matSub);
        drawPBRMesh(offMesh, matJoint, 'wood_planks', offCol, { flash, freeze, poison });
      } else if (offSub === 'focus') {
        const fBob = Math.sin(timeVal * 3.4) * 0.12, fAng = timeVal * 1.4;
        M.mat4TRS(matSub, 0.76 + Math.cos(fAng) * 0.08, 1.56 + fBob, 0.28 + Math.sin(fAng) * 0.08, 0.18, fAng * 0.5, 0, 0.95, 0.95, 0.95);
        M.mat4Multiply(matJoint, matChar, matSub);
        drawPBRMesh(offMesh, matJoint, 'gold_trim', offCol, { emissive: (offEm[0] + offEm[1] + offEm[2] > 0.05) ? offEm : [0.16, 0.38, 0.78], metallic: 0.5, roughness: 0.28 });
      } else if (offMesh) {
        M.mat4TRS(matSub, 0.12, -0.45, 0.14, 0.68, 0.42, 0, 0.95, 0.95, 0.95);
        M.mat4Multiply(matJoint, matTmp3, matSub);
        drawPBRMesh(offMesh, matJoint, 'metal_dark', offCol, { emissive: [0, 0, 0], metallic: 0.92, roughness: 0.28, flash, freeze, poison });
      }
    }
  }

  function drawEnemy(e, timeVal) {
    if (!e || (e.hp !== undefined && e.hp <= 0 && !e.dying)) return;
    const type = String(e.meshType || e.typeId || e.type || e.kind || e.archetype || 'skeleton').toLowerCase();
    const isBoss = !!(e.isBoss || type === 'archbishop' || type === 'plague_warden' || type === 'dread_lord' || type.includes('boss_'));
    const isElite = !!(e.isElite || e.elite);
    const scale = e.scale || (isBoss ? 1.55 : isElite ? 1.18 : 1.0);
    const angle = e.angle !== undefined ? e.angle : (e.ry !== undefined ? e.ry : (e.facing || 0));
    const speedMag = e.moving ? 1 : Math.min(1, Math.hypot(e.vx || 0, e.vz || 0) * 0.3);
    const swing = Math.sin(((e.anim && e.anim.runCycle) || e.animTime || timeVal) * 7.8) * 0.55 * speedMag;
    const eSwing = (e.anim && e.anim.swingProgress > 0) ? Math.sin(e.anim.swingProgress * Math.PI) : 0;
    const atk = eSwing > 0 ? eSwing : (e.attackAnim > 0 ? Math.sin(Math.min(1, e.attackAnim * 3.5) * Math.PI) : 0);
    const eFlash = Math.max(e.hitFlash || 0, e.hurtFlash || 0, (e.anim && e.anim.hitFlash) || 0);
    const flash = eFlash > 0 ? Math.min(1, eFlash * 4.0) : 0;
    const freeze = (e.freezeTimer > 0 || e.frozen > 0 || (e.status && (e.status.freeze > 0 || e.status.chill > 0))) ? 1.0 : 0;
    const poison = (e.poisonTimer > 0 || e.poisoned > 0 || (e.status && e.status.poison > 0)) ? 1.0 : 0;
    const tint = (e.colorTint || e.color) ? toRGB(e.colorTint || e.color) : null;
    const opts = { flash, freeze, poison };

    M.mat4TRS(matChar, e.x || 0, e.y || 0, e.z || 0, 0, angle, 0, scale, scale, scale);
    const eyeGlow = isBoss ? [2.6, 0.45, 0.10] : type.includes('plague') || type.includes('spider') || type.includes('poison') ? [0.25, 2.2, 0.65] : type.includes('wraith') || type.includes('mage') ? [0.35, 1.4, 2.6] : [2.2, 0.42, 0.12];

    const isDreadLord = type.includes('dreadlord') || type.includes('dread_lord');
    const isArchbishop = type.includes('archbishop');
    const isWarden = type.includes('warden');
    const isImp = type.includes('imp');

    if (isDreadLord) {
      // AZRAEL, LORD OF ASH — dark abyssal charcoal-indigo flesh + obsidian ribs + 4-horn demon_head + dark volcanic greatsword!
      const azSkin = [0.075, 0.095, 0.145];
      M.mat4TRS(matSub, 0, 1.24 + Math.abs(swing) * 0.05, 0, atk * 0.24, 0, 0, 1.08, 1.08, 1.08);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_body', matJoint, 'stone_wall', azSkin, {
        ...opts, doubleSided: true, roughness: 0.58, metallic: 0.10, emissive: [0.02, 0.006, 0.004]
      });
      drawPBRMesh('demon_wings', matJoint, 'cloth', [0.032, 0.028, 0.038], {
        ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, emissive: [0, 0, 0], noRim: true
      });
      M.mat4TRS(matSub, 0, 2.02, 0.18, 0.06, 0, 0, 1.32, 1.32, 1.32);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_head', matJoint, 'stone_wall', [0.068, 0.085, 0.13], { ...opts, roughness: 0.54, metallic: 0.12 });
      M.mat4TRS(matSub, 0, 2.06, 0.48, 0, 0, 0, 0.20, 0.065, 0.06);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: [2.6, 0.90, 0.18] });

      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.32, 0.88, 0, s * swing, 0, 0, 1.48, 0.92, 1.48);
        M.mat4Multiply(matJoint, matChar, matSub);
        drawPBRMesh('limb', matJoint, 'stone_wall', azSkin, { ...opts, roughness: 0.58, metallic: 0.10 });
        M.mat4TRS(matSub, s * 0.72, 1.66, 0.06, s === -1 ? -0.45 - atk * 1.4 : -0.25 + swing * 0.5, 0, s * 0.18, 1.38, 0.90, 1.38);
        M.mat4Multiply(matTmp2, matChar, matSub);
        drawPBRMesh('limb', matTmp2, 'stone_wall', azSkin, { ...opts, roughness: 0.58, metallic: 0.10 });
        if (s === -1) {
          M.mat4TRS(matSub, 0, -0.82, 0.08, 1.3, 0, 0, 1.36, 1.36, 1.36);
          M.mat4Multiply(matJoint, matTmp2, matSub);
          drawPBRMesh('weapon_greatsword', matJoint, 'metal_dark', [0.09, 0.09, 0.12], {
            emissive: [0.10, 0.025, 0.004], metallic: 0.82, roughness: 0.34
          });
        }
      }
      return;
    }

    if (type.includes('demon') || type.includes('brute')) {
      const dSkin = tint || [0.32, 0.12, 0.12];
      M.mat4TRS(matSub, 0, 1.16 + Math.abs(swing) * 0.05, 0, atk * 0.24, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_body', matJoint, 'obsidian_wall', dSkin, { ...opts, doubleSided: true, roughness: 0.48 });
      drawPBRMesh('demon_wings', matJoint, 'cloth', [0.032, 0.028, 0.038], {
        ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, emissive: [0, 0, 0], noRim: true
      });
      M.mat4TRS(matSub, 0, 1.90, 0.14, 0, 0, 0, 1.18, 1.18, 1.18);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_head', matJoint, 'obsidian_wall', [0.22, 0.09, 0.10], opts);
      M.mat4TRS(matSub, 0, 1.92, 0.42, 0, 0, 0, 0.20, 0.06, 0.05);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.30, 0.88, 0, s * swing, 0, 0, 1.4, 0.90, 1.4);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'obsidian_wall', dSkin, opts);
        M.mat4TRS(matSub, s * 0.66, 1.58, 0.04, s === -1 ? -0.45 - atk * 1.4 : -0.25 + swing * 0.5, 0, s * 0.18, 1.3, 0.86, 1.3);
        M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'obsidian_wall', dSkin, opts);
        if (s === -1) {
          M.mat4TRS(matSub, 0, -0.82, 0.08, 1.3, 0, 0, 1.12, 1.12, 1.12);
          M.mat4Multiply(matJoint, matTmp2, matSub);
          drawPBRMesh('weapon_axe', matJoint, 'metal_dark', [0.24, 0.18, 0.18], { metallic: 0.90, roughness: 0.30 });
        }
      }
      return;
    }

    if (isImp) {
      M.mat4TRS(matSub, 0, 0.58 + Math.abs(swing) * 0.08, 0.06, 0.28 + atk * 0.25, 0, 0, 0.60, 0.58, 0.60);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_body', matJoint, 'obsidian_wall', tint || [0.38, 0.10, 0.09], { ...opts, doubleSided: true });
      drawPBRMesh('demon_wings', matJoint, 'cloth', [0.04, 0.03, 0.035], {
        ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, emissive: [0, 0, 0], noRim: true
      });
      M.mat4TRS(matSub, 0, 1.00, 0.18, 0.22, 0, 0, 0.78, 0.78, 0.78);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_horned', matJoint, 'obsidian_wall', [0.30, 0.08, 0.08], opts);
      M.mat4TRS(matSub, 0, 1.02, 0.34, 0, 0, 0, 0.14, 0.05, 0.05);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: [2.4, 0.55, 0.10] });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.18, 0.44, 0, s * swing * 1.1, 0, 0, 0.70, 0.48, 0.70);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'obsidian_wall', [0.28, 0.08, 0.08], opts);
        M.mat4TRS(matSub, s * 0.36, 0.80, 0.12, -0.8 - atk * 1.1, 0, s * 0.25, 0.64, 0.52, 0.64);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'obsidian_wall', [0.46, 0.12, 0.08], { ...opts, emissive: [0.45, 0.10, 0.02] });
      }
      return;
    }

    if (isArchbishop) {
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.18, 0.85, 0, s * swing * 0.5, 0, 0, 0.9, 0.85, 0.9);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'cloth', [0.16, 0.05, 0.07], opts);
      }
      M.mat4TRS(matSub, 0, 1.25, 0, atk * 0.18, 0, 0, 1.12, 1.15, 1.12);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('torso_robe', matJoint, 'cloth', [0.28, 0.05, 0.07], { ...opts, roughness: 0.90 });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.44, 1.62, 0, 0, 0, s * -0.18, 1.0, 0.9, 1.0);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('pauldron', matJoint, 'gold_trim', [0.76, 0.58, 0.24], { ...opts, metallic: 0.92, roughness: 0.26 });
      }
      M.mat4TRS(matSub, 0, 1.86, 0.02, 0, 0, 0, 1.05, 1.05, 1.05);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('skull', matJoint, 'bone', [0.76, 0.68, 0.54], opts);
      M.mat4TRS(matSub, 0, 2.02, -0.02, -0.06, 0, 0, 0.86, 0.92, 0.86);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_wizard', matJoint, 'cloth', [0.28, 0.05, 0.07], opts);
      M.mat4TRS(matSub, 0, 2.38 + Math.sin(timeVal * 3.0) * 0.06, -0.10, Math.PI * 0.5, timeVal * 0.8, 0, 1.65, 1.65, 1.65);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_crown', matJoint, 'gold_trim', [0.92, 0.70, 0.22], { ...opts, emissive: [0.35, 0.18, 0.03], metallic: 0.95, roughness: 0.20 });
      M.mat4TRS(matSub, -0.44, 1.54, 0.04, -0.52 - atk * 1.2, 0, -0.12, 0.82, 0.70, 0.82);
      M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'cloth', [0.28, 0.05, 0.07], opts);
      M.mat4TRS(matSub, 0, -0.78, 0.12, 1.28, 0, 0, 1.2, 1.2, 1.2);
      M.mat4Multiply(matJoint, matTmp2, matSub); drawPBRMesh('weapon_staff', matJoint, 'gold_trim', [0.72, 0.54, 0.20], { ...opts, emissive: [0.35, 0.12, 0.04], metallic: 0.88, roughness: 0.28 });
      return;
    }

    if (isWarden) {
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.24, 0.84, 0, s * swing, 0, 0, 1.28, 0.88, 1.28);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'metal_dark', [0.18, 0.26, 0.20], opts);
      }
      M.mat4TRS(matSub, 0, 1.22, 0.12, 0.22 + atk * 0.2, 0, 0, 1.18, 1.12, 1.18);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('torso_armored', matJoint, 'metal_dark', tint || [0.18, 0.30, 0.22], { ...opts, roughness: 0.52, metallic: 0.72 });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.58, 1.56, 0.14, 0, 0, s * -0.25, 1.28, 1.18, 1.28);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('pauldron', matJoint, 'bone', [0.72, 0.68, 0.54], opts);
      }
      M.mat4TRS(matSub, 0, 1.72, 0.22, 0.18, 0, 0, 1.2, 1.2, 1.2);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_horned', matJoint, 'metal_dark', [0.22, 0.32, 0.24], opts);
      M.mat4TRS(matSub, -0.58, 1.46, 0.16, -0.5 - atk * 1.25, 0, -0.14, 1.1, 0.80, 1.1);
      M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'metal_dark', [0.20, 0.30, 0.22], opts);
      M.mat4TRS(matSub, 0, -0.82, 0.10, 1.25, 0, 0, 1.18, 1.18, 1.18);
      M.mat4Multiply(matJoint, matTmp2, matSub); drawPBRMesh('weapon_hammer', matJoint, 'metal_dark', [0.24, 0.36, 0.26], { ...opts, emissive: [0.16, 0.85, 0.32], metallic: 0.85, roughness: 0.30 });
      return;
    }

    if (type.includes('spider')) {
      M.mat4TRS(matSub, 0, Math.abs(swing) * 0.06, 0, 0, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('spider_body', matJoint, 'obsidian_wall', tint || [0.16, 0.22, 0.18], { ...opts, roughness: 0.48, emissive: [0.05, 0.18, 0.10] });
      M.mat4TRS(matSub, 0, 0.42, 0.58, 0, 0, 0, 0.16, 0.08, 0.08);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }
    if (type.includes('hound') || type.includes('wolf')) {
      M.mat4TRS(matSub, 0, Math.abs(swing) * 0.10, 0, -atk * 0.2, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('hound_body', matJoint, 'cloth', tint || [0.26, 0.12, 0.10], { ...opts, roughness: 0.72 });
      M.mat4TRS(matSub, 0, 0.72, 0.78, 0, 0, 0, 0.16, 0.06, 0.06);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }
    if (type.includes('golem')) {
      M.mat4TRS(matSub, 0, 0.85 + Math.abs(swing) * 0.06, 0, atk * 0.28, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('golem_body', matJoint, isBoss ? 'obsidian_wall' : 'stone_wall', tint || [0.40, 0.36, 0.34], opts);
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.80, 1.05, 0.08, -atk * 1.1 + s * swing * 0.5, 0, 0, 1.85, 1.05, 1.85);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'stone_wall', tint || [0.36, 0.32, 0.30], opts);
      }
      return;
    }
    if (type.includes('wraith') || type.includes('ghost')) {
      const hover = 0.72 + Math.sin(timeVal * 3.4 + (e.x || 0)) * 0.16;
      M.mat4TRS(matSub, 0, hover, 0, 0.10, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('wraith_body', matJoint, 'cloth', tint || [0.22, 0.44, 0.56], { ...opts, emissive: [0.12, 0.32, 0.56], alpha: 0.9 });
      M.mat4TRS(matSub, 0, hover + 0.64, 0.22, 0, 0, 0, 0.18, 0.06, 0.06);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }

    // Humanoids (Skeleton, Cultist, Knight, Archer, Ghoul) — weathered crypt ivory bone [0.40, 0.36, 0.30]!
    const isSkel = type.includes('skeleton') || type.includes('bone');
    const isCult = type.includes('cult') || type.includes('mage');
    const bodyTex = isSkel ? 'bone' : isCult ? 'cloth' : 'metal_dark';
    const bodyCol = tint || (isSkel ? [0.40, 0.36, 0.30] : isCult ? [0.28, 0.05, 0.07] : [0.34, 0.34, 0.38]);
    const hOpts = isSkel ? { ...opts, roughness: 0.88, metallic: 0.0 } : (isCult ? { ...opts, roughness: 0.90 } : opts);
    for (const s of [-1, 1]) {
      M.mat4TRS(matSub, s * 0.15, 0.80, 0, s * swing, 0, 0, isSkel ? 0.68 : 0.92, 0.82, isSkel ? 0.68 : 0.92);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, bodyTex, bodyCol, hOpts);
    }
    M.mat4TRS(matSub, 0, 1.15, 0, atk * 0.22, 0, 0, isSkel ? 0.85 : 1.0, 1.0, isSkel ? 0.85 : 1.0);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh(isCult ? 'torso_robe' : 'torso_armored', matJoint, bodyTex, bodyCol, hOpts);
    M.mat4TRS(matSub, 0, 1.64, 0.02, 0, 0, 0, 1, 1, 1);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh(isSkel ? 'skull' : 'head_human', matJoint, isSkel ? 'bone' : 'cloth', isSkel ? [0.40, 0.36, 0.30] : [0.42, 0.30, 0.24], { ...opts, roughness: isSkel ? 0.88 : 0.85, metallic: 0.0 });
    if (isElite) drawPBRMesh('helm_crown', matJoint, 'gold_trim', [0.88, 0.68, 0.26], { ...opts, metallic: 0.92, roughness: 0.24 });
    else if (isCult) drawPBRMesh('helm_hood', matJoint, 'cloth', bodyCol, opts);
    else if (type.includes('knight')) drawPBRMesh('helm_knight', matJoint, 'metal_dark', bodyCol, opts);
    M.mat4TRS(matSub, 0, 1.66, 0.20, 0, 0, 0, 0.16, 0.055, 0.05);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
    M.mat4TRS(matSub, -0.36, 1.40, 0, -0.45 - atk * 1.45 - swing * 0.4, 0, -0.1, isSkel ? 0.62 : 0.8, 0.66, isSkel ? 0.62 : 0.8);
    M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, bodyTex, bodyCol, opts);
    M.mat4TRS(matSub, 0, -0.82, 0.08, 1.25, 0, 0, 1, 1, 1);
    M.mat4Multiply(matJoint, matTmp2, matSub);
    drawPBRMesh(type.includes('archer') ? 'weapon_bow' : isCult ? 'weapon_staff' : 'weapon_sword', matJoint, isCult ? 'wood_planks' : 'metal_dark', [0.64, 0.66, 0.72], { ...opts, metallic: 0.88, roughness: 0.28 });
  }

  function drawNPC(npc, timeVal) {
    if (!npc) return;
    const role = String(npc.role || npc.type || npc.id || npc.name || 'elder').toLowerCase();
    const angle = npc.angle !== undefined ? npc.angle : (npc.ry !== undefined ? npc.ry : (npc.rotY || 0));
    const isSmith = role.includes('smith') || role.includes('garrick');
    const isApoth = role.includes('apoth') || role.includes('heal') || role.includes('lyra');
    const isElder = role.includes('elder') || role.includes('aldric') || role.includes('quest');

    const bodyCol = isSmith ? [0.10, 0.085, 0.075] : isApoth ? [0.14, 0.34, 0.28] : role.includes('stash') ? [0.30, 0.23, 0.16] : [0.20, 0.18, 0.30];
    M.mat4TRS(matChar, npc.x || 0, 0, npc.z || 0, 0, angle, 0, 1.05, 1.05, 1.05);
    for (const s of [-1, 1]) {
      M.mat4TRS(matSub, s * 0.16, 0.82, 0, 0, 0, 0, 0.95, 0.84, 0.95);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'cloth', [0.10, 0.085, 0.07], { roughness: 0.90 });
    }
    M.mat4TRS(matSub, 0, 1.16, 0, 0, 0, 0, isSmith ? 1.08 : 0.98, 1.0, isSmith ? 1.08 : 0.98);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh(isSmith ? 'torso_armored' : 'torso_robe', matJoint, 'cloth', bodyCol, { roughness: 0.92 });
    if (isSmith) {
      M.mat4TRS(matSub, 0, 1.02, 0.02, 0.02, 0, 0, 1.02, 1.0, 1.04);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('apron_smith', matJoint, 'cloth', [0.19, 0.075, 0.038], { roughness: 0.92 });
    }
    if (isApoth) {
      M.mat4TRS(matSub, 0.26, 0.96, 0.16, 0, 0, 0, 0.12, 0.18, 0.12);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('cylinder', matJoint, 'white', [0.22, 0.92, 0.65], { emissive: [0.10, 0.52, 0.34] });
    }
    M.mat4TRS(matSub, 0, 1.66, 0.02, 0, 0, 0, 1, 1, 1);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('head_human', matJoint, 'white', isSmith ? [0.42, 0.27, 0.19] : [0.54, 0.39, 0.30], { roughness: 0.90, metallic: 0.0 });
    if (isSmith) {
      M.mat4TRS(matSub, 0, 1.78, -0.02, 0, 0, 0, 0.42, 0.22, 0.40);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'cloth', [0.07, 0.05, 0.04], { roughness: 0.94 });
      M.mat4TRS(matSub, 0, 1.50, 0.14, 0.14, 0, 0, 0.28, 0.26, 0.18);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('cube', matJoint, 'cloth', [0.07, 0.05, 0.04], { roughness: 0.95 });
    } else if (isApoth) {
      M.mat4TRS(matSub, 0, 1.68, 0.02, 0, 0, 0, 1.04, 1.04, 1.04);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_hood', matJoint, 'cloth', [0.14, 0.34, 0.26], { roughness: 0.88 });
    } else if (isElder) {
      M.mat4TRS(matSub, 0, 1.68, 0.02, 0, 0, 0, 1.04, 1.04, 1.04);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_hood', matJoint, 'cloth', [0.20, 0.18, 0.30], { roughness: 0.88 });
      M.mat4TRS(matSub, 0, 1.44, 0.15, 0.16, 0, 0, 0.24, 0.36, 0.16);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('cube', matJoint, 'cloth', [0.72, 0.70, 0.66], { roughness: 0.92 });
    }
    const hammerSwing = isSmith ? Math.sin(timeVal * 4.2) * 0.55 - 0.5 : -0.25;
    M.mat4TRS(matSub, -0.38, 1.42, 0, hammerSwing, 0, -0.08, 0.82, 0.68, 0.82);
    M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'cloth', bodyCol);
    M.mat4TRS(matSub, 0.38, 1.42, 0, -0.2, 0, 0.08, 0.82, 0.68, 0.82);
    M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'cloth', bodyCol);
    if (isSmith) {
      M.mat4TRS(matSub, 0, -0.78, 0.1, 1.25, 0, 0, 0.78, 0.78, 0.78);
      M.mat4Multiply(matJoint, matTmp2, matSub); drawPBRMesh('weapon_hammer', matJoint, 'metal_dark', [0.36, 0.36, 0.40], { metallic: 0.90, roughness: 0.30 });
    } else if (isElder) {
      M.mat4TRS(matSub, 0, -0.74, 0.12, 0.24, 0, 0, 0.90, 0.95, 0.90);
      M.mat4Multiply(matJoint, matTmp2, matSub); drawPBRMesh('weapon_staff', matJoint, 'wood_planks', [0.46, 0.34, 0.22], { emissive: [0.10, 0.22, 0.42] });
    }
  }

  // --------------------------------------------------------------------------
  // World Props & Set Dressing
  // --------------------------------------------------------------------------
  function getPropTex(meshName) {
    if (meshName === 'pew' || meshName === 'pew_broken' || meshName === 'lean_to' || meshName === 'barrel' || meshName === 'crate' || meshName === 'cart' || meshName === 'tree_dead' || meshName === 'wood_planks_pad' || meshName === 'woodpile' || meshName === 'weapon_rack' || meshName === 'bench_work') return 'wood_planks';
    if (meshName === 'anvil' || meshName === 'brazier' || meshName === 'torch_stand' || meshName === 'weapons_debris') return 'metal_dark';
    if (meshName === 'forge_dome' || meshName === 'altar' || meshName === 'rock' || meshName === 'sarcophagus' || meshName === 'waypoint_pad' || meshName === 'stone_low_wall' || meshName === 'rubble_pile') return 'stone_wall';
    if (meshName === 'pillar_demon') return 'obsidian_wall';
    if (meshName === 'pillar_bone' || meshName === 'bones_pile') return 'bone';
    if (meshName === 'pillar_fluted' || meshName === 'shrine' || meshName === 'portal_ring') return 'cathedral_wall';
    if (meshName === 'grass_tuft') return 'grass_town';
    if (meshName === 'sack_pile') return 'cloth';
    return 'stone_wall';
  }

  function drawWorldProps(state, timeVal) {
    const props = state.props || [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type || 'crate';
      const s = p.scale || 1.0;
      const pAng = p.angle !== undefined ? p.angle : (p.ry !== undefined ? p.ry : (p.rotY !== undefined ? p.rotY : (p.rot || 0)));
      M.mat4TRS(matTmp, p.x || 0, p.y || 0, p.z || 0, 0, pAng, 0, p.sx || s, p.sy || s, p.sz || s);
      const texKey = p.tex || getPropTex(m);
      const tint = p.colorTint ? toRGB(p.colorTint) :
        (m === 'forge_dome' ? [0.52, 0.48, 0.45] :
         m === 'sack_pile' ? [0.34, 0.28, 0.20] :
         m === 'stone_low_wall' ? [0.68, 0.65, 0.60] :
         m === 'rubble_pile' ? [0.46, 0.44, 0.40] :
         m === 'urn' ? [0.62, 0.50, 0.38] :
         m === 'grass_tuft' ? [0.24, 0.42, 0.18] : [1, 1, 1]);
      drawPBRMesh(m, matTmp, texKey, tint, {
        emissive: m === 'forge_dome' ? [0, 0, 0] : (p.emissive || [0, 0, 0]),
        roughness: m === 'sack_pile' ? 0.94 : (m === 'grass_tuft' ? 0.96 : undefined),
        metallic: m === 'grass_tuft' ? 0.0 : undefined,
        noRim: m === 'grass_tuft',
        doubleSided: m === 'grass_tuft',
        pomScale: (m === 'stone_low_wall' || m === 'forge_dome') ? 0.011 : 0.0
      });
      if (m === 'brazier') {
        const accent = curBiome.accentLight || [1, 0.5, 0.15];
        M.mat4TRS(matTmp, p.x || 0, 1.22 * (p.sy || s), p.z || 0, 0, 0, 0, 0.44 * (p.sx || s), 0.18 * (p.sy || s), 0.44 * (p.sz || s));
        drawPBRMesh('sphere', matTmp, 'white', accent, { emissive: [accent[0] * 1.8, accent[1] * 1.0, accent[2] * 0.4] });
      }
    }

    if (mapCache) {
      const pMesh = mapCache.isMolten ? 'pillar_demon' : mapCache.isCatacombs ? 'pillar_bone' : 'pillar_fluted';
      const pTex = mapCache.isMolten ? 'obsidian_wall' : mapCache.isCatacombs ? 'bone' : 'cathedral_wall';
      for (const pil of mapCache.pillars) {
        M.mat4TRS(matTmp, pil.x, 0, pil.z, 0, pil.rot, 0, 1, 1, 1);
        drawPBRMesh(pMesh, matTmp, pTex, [1, 1, 1], { emissive: mapCache.isMolten ? [0.05, 0.012, 0.0] : [0, 0, 0] });
      }
      for (const wp of mapCache.waypoints) {
        M.mat4TRS(matTmp, wp.x, 0, wp.z, 0, 0, 0, 0.85, 0.9, 0.85);
        drawPBRMesh('waypoint_pad', matTmp, 'cathedral_wall', [0.75, 0.82, 0.92], { emissive: [0.05, 0.16, 0.36] });
      }
      for (const st of mapCache.stairsDown) {
        M.mat4TRS(matTmp, st.x, 0, st.z, 0, 0, 0, 1.05, 1.05, 1.05);
        drawPBRMesh('portal_ring', matTmp, mapCache.isMolten ? 'obsidian_wall' : 'cathedral_wall', [0.34, 0.36, 0.44], { emissive: [0.04, 0.06, 0.14] });
      }
      for (const st of mapCache.stairsUp) {
        M.mat4TRS(matTmp, st.x, 0, st.z, 0, 0, 0, 1.05, 1.05, 1.05);
        drawPBRMesh('portal_ring', matTmp, 'stone_wall', [0.46, 0.46, 0.48], { emissive: [0.04, 0.08, 0.16] });
      }
      for (const gt of mapCache.grassTufts) {
        M.mat4TRS(matTmp, gt.x, 0, gt.z, 0, gt.ry, 0, gt.s, gt.s, gt.s);
        drawPBRMesh('grass_tuft', matTmp, 'grass_town', [0.24, 0.42, 0.18], { doubleSided: true, roughness: 0.96, metallic: 0.0, noRim: true });
      }
    }

    for (const ch of (state.chests || [])) {
      const opened = !!ch.opened;
      const openRot = opened ? -1.45 : (ch.openAnim || 0) * -1.45;
      M.mat4TRS(matChar, ch.x, 0, ch.z, 0, ch.angle !== undefined ? ch.angle : (ch.ry !== undefined ? ch.ry : (ch.rotY || 0)), 0, 1, 1, 1);
      drawPBRMesh('chest_base', matChar, 'wood_planks', [0.34, 0.22, 0.14], { emissive: opened ? [0, 0, 0] : [0.06, 0.04, 0.008], roughness: 0.72 });
      M.mat4TRS(matSub, 0, 0.52, -0.36, openRot, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('chest_lid', matJoint, 'metal_dark', [0.55, 0.44, 0.24], { metallic: 0.88, roughness: 0.34 });
    }

    for (const sh of (state.shrines || [])) {
      const active = !sh.used;
      const col = sh.color ? toRGB(sh.color) : [0.35, 0.78, 1.0];
      M.mat4TRS(matTmp, sh.x, 0, sh.z, 0, 0, 0, 1, 1, 1);
      drawPBRMesh('shrine', matTmp, 'cathedral_wall', active ? [0.78, 0.80, 0.88] : [0.38, 0.38, 0.42], { emissive: active ? [col[0] * 0.26, col[1] * 0.26, col[2] * 0.26] : [0, 0, 0] });
      if (active) {
        M.mat4TRS(matTmp, sh.x, 3.05 + Math.sin(timeVal * 3.0 + sh.x) * 0.16, sh.z, 0, timeVal * 2.0, 0, 0.30, 0.50, 0.30);
        drawPBRMesh('sphere', matTmp, 'white', col, { emissive: [col[0] * 1.65, col[1] * 1.65, col[2] * 1.65] });
      }
    }

    if (state.townPortal && state.townPortal.floor === state.floor) {
      M.mat4TRS(matTmp, state.townPortal.x, 0, state.townPortal.z, 0, 0, 0, 1, 1, 1);
      drawPBRMesh('portal_ring', matTmp, 'cathedral_wall', [0.34, 0.36, 0.44], { emissive: [0.04, 0.06, 0.14] });
    }

    // Grounded Diablo-style loot drops (tiny gold coins + compact relics under rarity beams!)
    for (const d of (state.lootDrops || [])) {
      const item = d.item || d;
      const rar = (SOA.RARITY && SOA.RARITY[item.rarity]) || SOA.RARITY.common;
      const col = rar.beamColor ? rar.beamColor : [0.95, 0.84, 0.42];
      const bob = 0.08 + Math.sin(timeVal * 3.8 + d.x * 3.1) * 0.03;
      const isGold = d.kind === 'gold' || item.type === 'gold';
      if (isGold) {
        M.mat4TRS(matTmp, d.x, 0.04, d.z, 0, timeVal * 1.4 + d.z, 0, 0.14, 0.05, 0.14);
        drawPBRMesh('cylinder', matTmp, 'gold_trim', [0.82, 0.62, 0.18], { emissive: [0.14, 0.09, 0.01], metallic: 0.88, roughness: 0.30 });
      } else {
        M.mat4TRS(matTmp, d.x, bob, d.z, 0, timeVal * 1.8 + d.z, 0, 0.18, 0.12, 0.18);
        drawPBRMesh('cube', matTmp, 'metal_dark', [0.36, 0.32, 0.28], { emissive: [col[0] * 0.25, col[1] * 0.25, col[2] * 0.25], metallic: 0.72, roughness: 0.40 });
      }
    }

    // Oriented tapered energy bolts / crystalline ice shards (NO ping-pong balls!)
    for (const pr of (state.projectiles || [])) {
      const col = pr.color ? toRGB(pr.color) : [1.0, 0.46, 0.08];
      const rad = pr.radius || 0.26;
      const ang = pr.angle !== undefined ? pr.angle : Math.atan2(pr.vx || 0, pr.vz || 0);
      const isArrow = pr.kind === 'arrow' || pr.type === 'arrow';
      M.mat4TRS(matTmp, pr.x, pr.y || 1.15, pr.z, 0, ang, 0,
        isArrow ? 0.065 : rad * 0.26,
        isArrow ? 0.065 : rad * 0.26,
        isArrow ? 0.96 : rad * 1.9);
      drawPBRMesh(isArrow ? 'cube' : 'sphere', matTmp, 'white', col, { emissive: [col[0] * 1.55, col[1] * 1.55, col[2] * 1.55] });
    }
  }

  function drawTitleDiorama(timeVal, previewClass) {
    M.mat4TRS(matTmp, 0, -0.35, 0, 0, 0, 0, 4.6, 0.7, 4.6);
    drawPBRMesh('cylinder', matTmp, 'flagstone_cathedral', [0.72, 0.78, 0.90], { pomScale: 0.0 });
    M.mat4TRS(matTmp, 0, -0.02, 0, 0, 0, 0, 2.35, 1.0, 2.35);
    drawPBRMesh('waypoint_pad', matTmp, 'cathedral_wall', [0.78, 0.82, 0.92]);
    M.mat4TRS(matTmp, 0, -0.7, 0, 0, 0, 0, 48, 1, 48);
    drawPBRMesh('plane', matTmp, 'flagstone_cathedral', [0.56, 0.62, 0.74], { uvScale: [6, 6], pomScale: 0.032 });

    const pillarPos = [[-5.6, -4.4], [5.6, -4.4], [-8.8, 1.2], [8.8, 1.2], [-4.8, -9.8], [4.8, -9.8]];
    for (const [px, pz] of pillarPos) {
      M.mat4TRS(matTmp, px, -0.7, pz, 0, 0, 0, 1.25, 1.55, 1.25);
      drawPBRMesh('pillar_fluted', matTmp, 'cathedral_wall', [0.68, 0.72, 0.84]);
    }
    for (const sx of [-3.4, 3.4]) {
      M.mat4TRS(matTmp, sx, -0.7, 1.6, 0, 0, 0, 1.15, 1.25, 1.15);
      drawPBRMesh('brazier', matTmp, 'metal_dark', [0.48, 0.48, 0.52]);
      M.mat4TRS(matTmp, sx, 0.78, 1.6, 0, 0, 0, 0.48, 0.22, 0.48);
      drawPBRMesh('sphere', matTmp, 'white', [1.0, 0.46, 0.10], { emissive: [1.8, 0.65, 0.08] });
    }
    const cd = SOA.CLASSES[previewClass] || SOA.CLASSES.warrior;
    drawHero({
      classId: cd.id, x: 0, y: 0.24, z: 0, angle: Math.sin(timeVal * 0.45) * 0.38 + timeVal * 0.22, moving: false,
      equipment: {
        weapon: { subtype: cd.preferredWeapons[0], rarity: 'legendary', enchantElement: cd.id === 'warrior' ? 'fire' : cd.id === 'archer' ? 'ice' : 'lightning' },
        offhand: { subtype: cd.preferredOffhand, rarity: 'rare' },
        helmet: { subtype: cd.id === 'warrior' ? 'helm_horned' : cd.id === 'archer' ? 'helm_hood' : 'helm_wizard', rarity: 'epic' },
        armor: { subtype: cd.id === 'warrior' ? 'plate' : cd.id === 'archer' ? 'leather' : 'robe', rarity: 'epic' }
      }
    }, timeVal, true);
  }

  // --------------------------------------------------------------------------
  // Dynamic Lights (up to 32)
  // --------------------------------------------------------------------------
  function gatherLights(state, timeVal, isTitle) {
    const list = [];
    const add = (x, y, z, col, intensity, radius) => {
      const dist = Math.hypot(x - camTarget[0], z - camTarget[2]);
      if (dist > radius + 28) return;
      list.push({ x, y, z, col, intensity, radius, score: (intensity * radius) / (dist + 2.5) });
    };

    if (isTitle) {
      const cd = SOA.CLASSES[state.previewClass] || SOA.CLASSES.warrior;
      add(-3.4, 1.8, 1.6, [1.0, 0.56, 0.16], 3.8 + Math.sin(timeVal * 9.3) * 0.45, 14.0);
      add(3.4, 1.8, 1.6, [1.0, 0.52, 0.14], 3.5 + Math.cos(timeVal * 10.7) * 0.45, 14.0);
      add(0, 2.2, 2.4, cd.auraColor || [0.5, 0.7, 1.0], 2.5, 11.0);
      add(-2.5, 4.8, -4.5, [0.44, 0.68, 1.0], 3.0, 18.0);
      // Subtle front-upper silver-blue key fill light so Title Warrior plate & shield gleam like forged steel!
      add(1.8, 4.2, 5.5, [0.55, 0.72, 1.0], 2.2, 16.0);
    } else {
      if (state.player) {
        const p = state.player;
        const av = p.buffs && (p.buffs.avatar > 0 || p.buffs.w_avatar > 0);
        const tp = p.buffs && (p.buffs.tempest > 0 || p.buffs.m_tempest > 0);
        add(p.x, (p.y || 0) + 2.2, p.z, av ? [1.0, 0.46, 0.10] : tp ? [0.46, 0.76, 1.0] : [1.0, 0.78, 0.48], av ? 4.0 : tp ? 3.6 : 1.9, av ? 16.0 : tp ? 15.0 : 13.0);
      }
      if (state.map && state.map.lights) {
        for (const l of state.map.lights) {
          const fl = l.flicker ? (0.86 + Math.sin(timeVal * 8.5 + l.x * 1.7 + l.z * 2.3) * 0.14) : 1.0;
          add(l.x, l.y || 2.2, l.z, toRGB(l.color, curBiome.accentLight), (l.intensity || 2.6) * fl, l.radius || 12.0);
        }
      }
      if (state.props) {
        for (let i = 0; i < state.props.length; i++) {
          const p = state.props[i];
          if (!p || p.broken || p.destroyed) continue;
          const m = p.mesh || p.type;
          if (m === 'brazier' || m === 'torch_stand') {
            const fl = 0.86 + Math.sin(timeVal * 9.1 + i * 2.7) * 0.16;
            add(p.x, m === 'torch_stand' ? 2.4 : 1.65, p.z, curBiome.accentLight || [1.0, 0.55, 0.18], (m === 'brazier' ? 3.0 : 2.3) * fl, 12.5);
          } else if (m === 'forge_dome') {
            add(p.x, 1.4, p.z, [1.0, 0.44, 0.08], 4.6 * (0.9 + Math.sin(timeVal * 7.2) * 0.12), 15.0);
          }
        }
      }
      // Tightened lava pit lights (radius 9.6, intensity 3.6 so center causeway stays crisp pale ash-grey!)
      if (mapCache && mapCache.lavaGlowCenters.length > 0) {
        for (let i = 0; i < mapCache.lavaGlowCenters.length; i += 2) {
          const lc = mapCache.lavaGlowCenters[i];
          const fl = 3.2 + 0.8 * (0.5 + 0.5 * Math.sin(timeVal * 2.8 + lc.x + lc.z));
          add(lc.x, 0.75, lc.z, [1.0, 0.38, 0.06], fl, 9.6);
        }
      }
      if (mapCache) {
        for (const wp of mapCache.waypoints) add(wp.x, 1.2, wp.z, [0.35, 0.72, 1.0], 2.4, 9.5);
      }
      if (state.townPortal && state.townPortal.floor === state.floor) add(state.townPortal.x, 1.6, state.townPortal.z, [0.32, 0.72, 1.0], 3.2, 11.5);
      if (state.lightningBolts) {
        for (const b of state.lightningBolts) {
          add((b.x1 + b.x2) * 0.5, 2.2, (b.z1 + b.z2) * 0.5, b.color ? toRGB(b.color) : [0.55, 0.82, 1.0], 5.0 * Math.max(0, b.life / (b.maxLife || 0.25)), 16.0);
        }
      }
      if (state.projectiles) {
        for (let i = 0; i < Math.min(state.projectiles.length, 6); i++) {
          const pr = state.projectiles[i];
          add(pr.x, pr.y || 1.1, pr.z, pr.color ? toRGB(pr.color) : [1.0, 0.55, 0.16], 2.0, 8.0);
        }
      }
    }

    list.sort((a, b) => b.score - a.score);
    const n = Math.min(MAX_LIGHTS, list.length);
    curNumLights = n;
    for (let i = 0; i < n; i++) {
      const l = list[i];
      lightPosRadData[i * 4] = l.x; lightPosRadData[i * 4 + 1] = l.y; lightPosRadData[i * 4 + 2] = l.z; lightPosRadData[i * 4 + 3] = l.radius;
      lightColIntData[i * 4] = l.col[0]; lightColIntData[i * 4 + 1] = l.col[1]; lightColIntData[i * 4 + 2] = l.col[2]; lightColIntData[i * 4 + 3] = l.intensity;
    }
  }

  // --------------------------------------------------------------------------
  // Scene Passes
  // --------------------------------------------------------------------------
  function drawSceneGeometry(state, timeVal, isTitle, sdx, sdy, sdz) {
    if (isTitle) { drawTitleDiorama(timeVal, state.previewClass); return; }

    // Continuous Height-Based Splat-Map Terrain Pass
    if (!isShadowPass && mapCache && mapCache.terrainMesh && progTerrain) {
      const t0 = SOA.Textures.get(curBiome.floorTex);
      const t1 = SOA.Textures.get(curBiome.altFloorTex);
      gl.useProgram(progTerrain.prog);
      gl.uniformMatrix4fv(progTerrain.u.u_vp, false, matVP);
      gl.uniformMatrix4fv(progTerrain.u.u_lightVP, false, matLightVP);
      gl.uniform2f(progTerrain.u.u_worldSize, mapCache.worldW, mapCache.worldH);
      gl.uniform3f(progTerrain.u.u_camPos, camPos[0], camPos[1], camPos[2]);
      // Biome-tuned subtle POM scale (kills puffy 30cm brown town waffles!)
      const terrainPom = mapCache.isTown ? 0.007 : mapCache.isCathedral ? 0.013 : mapCache.isMolten ? 0.017 : 0.012;
      gl.uniform1f(progTerrain.u.u_pomScale, terrainPom);
      gl.uniform1f(progTerrain.u.u_isCathedral, mapCache.isCathedral ? 1.0 : 0.0);
      gl.uniform1f(progTerrain.u.u_isMolten, mapCache.isMolten ? 1.0 : 0.0);
      gl.uniform1f(progTerrain.u.u_isTown, mapCache.isTown ? 1.0 : 0.0);
      gl.uniform3f(progTerrain.u.u_ambientTop, curBiome.ambientTop[0], curBiome.ambientTop[1], curBiome.ambientTop[2]);
      gl.uniform3f(progTerrain.u.u_ambientBottom, curBiome.ambientBottom[0], curBiome.ambientBottom[1], curBiome.ambientBottom[2]);
      gl.uniform3f(progTerrain.u.u_sunDir, sdx, sdy, sdz);
      gl.uniform3f(progTerrain.u.u_sunColor, curBiome.sunColor[0], curBiome.sunColor[1], curBiome.sunColor[2]);
      gl.uniform1f(progTerrain.u.u_sunIntensity, curBiome.sunIntensity);
      gl.uniform3f(progTerrain.u.u_fogColor, curBiome.fogColor[0], curBiome.fogColor[1], curBiome.fogColor[2]);
      gl.uniform1f(progTerrain.u.u_fogStart, curBiome.fogStart);
      gl.uniform1f(progTerrain.u.u_fogEnd, curBiome.fogEnd);
      gl.uniform1i(progTerrain.u.u_numLights, curNumLights);
      gl.uniform4fv(progTerrain.u.u_lightPosRad, lightPosRadData);
      gl.uniform4fv(progTerrain.u.u_lightColInt, lightColIntData);
      gl.uniform2f(progTerrain.u.u_shadowTexel, 1 / SHADOW_SIZE, 1 / SHADOW_SIZE);
      gl.uniform1f(progTerrain.u.u_shadowEnabled, shadowFBO ? 1.0 : 0.0);

      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t0.albedo);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t0.normal);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t0.orm || SOA.Textures.get('white').orm);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t1.albedo);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t1.normal);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, t1.orm || SOA.Textures.get('white').orm);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, mapCache.splatTex);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }

      gl.bindVertexArray(mapCache.terrainMesh.vao);
      gl.drawElements(gl.TRIANGLES, mapCache.terrainMesh.count, mapCache.terrainMesh.indexType, 0);

      // Switch back to PBR shader & re-bind shadow map on unit 2
      gl.useProgram(progPBR.prog);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }
    }

    if (mapCache) {
      if (mapCache.walls) drawPBRMesh(mapCache.walls, matI, curBiome.wallTex, [1, 1, 1], { pomScale: 0.011 });
      if (mapCache.wallTrim) drawPBRMesh(mapCache.wallTrim, matI, curBiome.wallTex, [0.80, 0.78, 0.82], { pomScale: 0.011 });
    }
    drawWorldProps(state, timeVal);
    if (state.npcs) for (const npc of state.npcs) drawNPC(npc, timeVal);
    if (state.enemies) for (const e of state.enemies) drawEnemy(e, timeVal);
    if (state.player) drawHero(state.player, timeVal, false);
  }

  function drawLiquids(timeVal) {
    if (!mapCache || (!mapCache.lava && !mapCache.water)) return;
    gl.useProgram(progLiquid.prog);
    gl.uniformMatrix4fv(progLiquid.u.u_vp, false, matVP);
    gl.uniformMatrix4fv(progLiquid.u.u_model, false, matI);
    gl.uniform1f(progLiquid.u.u_time, timeVal);
    gl.uniform3f(progLiquid.u.u_camPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform3f(progLiquid.u.u_fogColor, curBiome.fogColor[0], curBiome.fogColor[1], curBiome.fogColor[2]);
    gl.uniform1f(progLiquid.u.u_fogStart, curBiome.fogStart);
    gl.uniform1f(progLiquid.u.u_fogEnd, curBiome.fogEnd);
    if (mapCache.lava) { gl.uniform1i(progLiquid.u.u_mode, 0); gl.bindVertexArray(mapCache.lava.vao); gl.drawElements(gl.TRIANGLES, mapCache.lava.count, mapCache.lava.indexType, 0); }
    if (mapCache.water) { gl.uniform1i(progLiquid.u.u_mode, mapCache.isCatacombs ? 1 : 2); gl.bindVertexArray(mapCache.water.vao); gl.drawElements(gl.TRIANGLES, mapCache.water.count, mapCache.water.indexType, 0); }
  }

  function drawVFXAndAuras(state, timeVal, isTitle) {
    // Contact AO Grounding Decals
    if (!isTitle) {
      const aoCol = [0.02, 0.018, 0.022];
      const ao = (x, z, r, a) => drawRuneQuad(x, 0.016, z, r, 0, aoCol, a || 0.58, 6, timeVal, false);
      if (state.player) ao(state.player.x, state.player.z, 0.92, 0.62);
      for (const npc of (state.npcs || [])) ao(npc.x, npc.z, 0.92, 0.58);
      for (const e of (state.enemies || [])) {
        if (!e || (e.hp !== undefined && e.hp <= 0)) continue;
        const es = e.scale || (e.isBoss ? 1.55 : e.isElite ? 1.18 : 1.0);
        ao(e.x, e.z, 0.86 * es, e.isBoss ? 0.68 : 0.56);
      }
      const aoR = { barrel: 0.72, crate: 0.84, sack_pile: 0.92, woodpile: 1.02, cart: 1.68, bench_work: 1.35, stone_low_wall: 1.52, rubble_pile: 1.18, weapons_debris: 1.05, pew: 1.42, pew_broken: 1.35, anvil: 0.78, forge_dome: 2.25, brazier: 0.86, torch_stand: 0.56, lean_to: 2.65, weapon_rack: 1.15, urn: 0.60, sarcophagus: 1.55, altar: 2.05, rock: 1.15, tree_dead: 1.35 };
      for (const p of (state.props || [])) {
        if (!p || p.broken || p.destroyed) continue;
        const r = aoR[p.mesh || p.type];
        if (r) ao(p.x, p.z, r * (p.scale || 1.0), 0.55);
      }
      for (const ch of (state.chests || [])) ao(ch.x, ch.z, 0.96, 0.58);
      for (const sh of (state.shrines || [])) ao(sh.x, sh.z, 1.32, 0.58);
      if (mapCache) for (const pil of mapCache.pillars) ao(pil.x, pil.z, 1.35, 0.56);
    } else {
      drawRuneQuad(0, 0.245, 0, 1.05, 0, [0.02, 0.018, 0.022], 0.62, 6, timeVal, false);
    }

    if (!isTitle && state.decals) {
      for (const dc of state.decals) drawRuneQuad(dc.x, 0.025, dc.z, dc.radius || 0.9, dc.rot || 0, dc.color ? toRGB(dc.color) : [0.35, 0.03, 0.03], dc.alpha !== undefined ? dc.alpha : 0.72, 1, timeVal, false);
    }

    if (isTitle) {
      const cd = SOA.CLASSES[state.previewClass] || SOA.CLASSES.warrior;
      drawRuneQuad(0, 0.25, 0, 2.3, timeVal * 0.22, cd.auraColor || [0.5, 0.7, 1.0], 0.85, 0, timeVal, false);
      // Moonlight shafts
      const pm = SOA.Meshes.get('plane');
      gl.useProgram(progRune.prog); gl.uniformMatrix4fv(progRune.u.u_vp, false, matVP);
      gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(pm.vao);
      for (let i = 0; i < 3; i++) {
        M.mat4TRS(matTmp, -4.2 + i * 4.2, 4.2, -4.6 + (i % 2) * 1.1, Math.PI * 0.5, 0.22, -0.34, 2.8, 1, 10.5);
        gl.uniformMatrix4fv(progRune.u.u_model, false, matTmp);
        gl.uniform3f(progRune.u.u_color, 0.32, 0.52, 0.94); gl.uniform1f(progRune.u.u_alpha, 0.06);
        gl.uniform1f(progRune.u.u_time, timeVal + i * 2.1); gl.uniform1i(progRune.u.u_style, 7);
        gl.drawElements(gl.TRIANGLES, pm.count, pm.indexType, 0);
      }
      gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);

      fxReset();
      for (let i = 0; i < 2; i++) {
        const sx = i === 0 ? -3.4 : 3.4;
        pushFlameBillboard(sx, 0.72, 1.6, 1.16, 1.72, 1.0, 0.92, 0.76, i * 17.3);
        pushFlameBillboard(sx + 0.14, 0.76, 1.54, 0.80, 1.32, 1.1, 0.85, 0.65, i * 29.1 + 3.0);
      }
      fxFlush(progFlame, true, timeVal);
      fxReset();
      for (let i = 0; i < 18; i++) {
        const a = timeVal * 0.35 + i * 2.37, rad = 2.0 + (i % 4) * 0.85, py = ((timeVal * (0.72 + (i % 3) * 0.32) + i * 1.1) % 4.8) + 0.4;
        pushBillboard(Math.cos(a) * rad, py, Math.sin(a) * rad, 0.11, 1.0, 0.50, 0.14, 0.65 * (1 - py / 5.2));
      }
      fxFlush(progFX, true);
      return;
    }

    if (state.player) {
      const p = state.player, cd = SOA.CLASSES[p.classId || 'warrior'] || SOA.CLASSES.warrior;
      const av = p.buffs && (p.buffs.avatar > 0 || p.buffs.w_avatar > 0);
      drawRuneQuad(p.x, 0.04, p.z, av ? 2.1 : 1.18, 0, av ? [1.0, 0.42, 0.08] : cd.auraColor, av ? 0.92 : 0.46, 0, timeVal, false);
    }

    // Enemy auras + Azrael blazing crown flare billboard between his brow horns!
    if (state.enemies) {
      fxReset();
      for (const e of state.enemies) {
        if (!e || (e.hp !== undefined && e.hp <= 0)) continue;
        const type = String(e.meshType || e.typeId || e.type || '').toLowerCase();
        if (e.isBoss || e.isElite || e.elite) {
          drawRuneQuad(e.x, 0.04, e.z, e.isBoss ? 2.35 : 1.35, 0, e.isBoss ? [1.0, 0.24, 0.08] : [0.95, 0.68, 0.16], e.isBoss ? 0.78 : 0.52, 0, timeVal, false);
        }
        if (type.includes('dreadlord') || type.includes('dread_lord')) {
          const s = e.scale || 1.55;
          const pulse = 0.88 + 0.14 * Math.sin(timeVal * 6.0);
          // Tighter sharper celestial-infernal crown glint between brow horns
          pushBillboard(e.x, (e.y || 0) + 2.75 * s, e.z, 0.92 * pulse, 1.2, 2.2, 2.8, 0.76);
          pushBillboard(e.x, (e.y || 0) + 2.75 * s, e.z, 0.56 * pulse, 2.5, 2.0, 0.88, 0.88);
        }
      }
      fxFlush(progFX, true);
    }

    if (mapCache) {
      for (const wp of mapCache.waypoints) drawRuneQuad(wp.x, 0.26, wp.z, 1.42, 0, [0.35, 0.74, 1.0], 0.85, 0, timeVal, false);
      for (const st of mapCache.stairsDown) drawRuneQuad(st.x, 1.56, st.z, 1.05, 0, mapCache.isMolten ? [1.0, 0.4, 0.08] : [0.66, 0.36, 1.0], 0.88, 4, timeVal, true);
      for (const st of mapCache.stairsUp) drawRuneQuad(st.x, 1.56, st.z, 1.05, 0, [0.42, 0.82, 1.0], 0.85, 4, timeVal, true);
    }
    if (state.townPortal && state.townPortal.floor === state.floor) drawRuneQuad(state.townPortal.x, 1.48, state.townPortal.z, 1.02, 0, [0.28, 0.72, 1.0], 0.95, 4, timeVal, true);
    for (const sh of (state.shrines || [])) if (!sh.used) drawRuneQuad(sh.x, 0.05, sh.z, 1.65, 0, sh.color ? toRGB(sh.color) : [0.35, 0.82, 1.0], 0.78, 0, timeVal, false);
    for (const aoe of (state.aoeEffects || [])) drawRuneQuad(aoe.x, 0.06, aoe.z, aoe.radius || 2.5, 0, aoe.color ? toRGB(aoe.color) : [1.0, 0.42, 0.14], (aoe.maxLife ? Math.min(1, aoe.life / aoe.maxLife) : 0.85) * 0.88, 3, timeVal, false);

    for (const d of (state.lootDrops || [])) {
      const item = d.item || d, rar = (SOA.RARITY && SOA.RARITY[item.rarity]) || SOA.RARITY.common;
      if (!rar.beamColor) continue;
      drawLootBeam(d.x, 0.08, d.z, item.rarity === 'legendary' ? 0.32 : 0.22, item.rarity === 'legendary' ? 6.5 : item.rarity === 'epic' ? 5.2 : item.rarity === 'rare' ? 4.2 : 3.0, rar.beamColor, item.rarity === 'legendary' ? 0.56 : item.rarity === 'epic' ? 0.44 : item.rarity === 'rare' ? 0.34 : 0.24, timeVal);
    }

    // Slash Arcs
    if (state.slashArcs && state.slashArcs.length > 0) {
      fxReset();
      for (const sa of state.slashArcs) {
        const lifeT = Math.max(0, sa.life / (sa.maxLife || 0.25)), col = sa.color ? toRGB(sa.color) : [1.0, 0.78, 0.46];
        const rad = sa.radius || 2.4, arc = sa.arcSpan || sa.arc || Math.PI * 0.75, startA = (sa.angle || 0) - arc * 0.5, y = sa.y || 1.15, innerR = rad * 0.46;
        for (let i = 0; i < 14; i++) {
          const t0 = i / 14, t1 = (i + 1) / 14, a0 = startA + t0 * arc, a1 = startA + t1 * arc, f0 = Math.sin(t0 * Math.PI) * lifeT, f1 = Math.sin(t1 * Math.PI) * lifeT;
          fxPushVert(sa.x + Math.sin(a0) * innerR, y, sa.z + Math.cos(a0) * innerR, t0, 0, col[0], col[1], col[2], f0 * 0.15);
          fxPushVert(sa.x + Math.sin(a0) * rad, y, sa.z + Math.cos(a0) * rad, t0, 1, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, f0 * 0.92);
          fxPushVert(sa.x + Math.sin(a1) * rad, y, sa.z + Math.cos(a1) * rad, t1, 1, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, f1 * 0.92);
          fxPushVert(sa.x + Math.sin(a0) * innerR, y, sa.z + Math.cos(a0) * innerR, t0, 0, col[0], col[1], col[2], f0 * 0.15);
          fxPushVert(sa.x + Math.sin(a1) * rad, y, sa.z + Math.cos(a1) * rad, t1, 1, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, f1 * 0.92);
          fxPushVert(sa.x + Math.sin(a1) * innerR, y, sa.z + Math.cos(a1) * innerR, t1, 0, col[0], col[1], col[2], f1 * 0.15);
        }
      }
      fxFlush(progRibbon, true);
    }

    // Jagged 3D Lightning Bolts (transposed UVs: v_uv.y runs across width for silky Gaussian filament falloff!)
    if (state.lightningBolts && state.lightningBolts.length > 0) {
      fxReset();
      const pushBoltSeg = (ax, ay, az, bx, by, bz, hw, r, g, bl, a) => {
        const rx = camRight[0] * hw, ry = camRight[1] * hw, rz = camRight[2] * hw;
        fxPushVert(ax - rx, ay - ry, az - rz, 0, 0, r, g, bl, a);
        fxPushVert(ax + rx, ay + ry, az + rz, 0, 1, r, g, bl, a);
        fxPushVert(bx + rx, by + ry, bz + rz, 1, 1, r, g, bl, a);
        fxPushVert(ax - rx, ay - ry, az - rz, 0, 0, r, g, bl, a);
        fxPushVert(bx + rx, by + ry, bz + rz, 1, 1, r, g, bl, a);
        fxPushVert(bx - rx, by - ry, bz - rz, 1, 0, r, g, bl, a);
      };
      for (let bi = 0; bi < state.lightningBolts.length; bi++) {
        const b = state.lightningBolts[bi];
        const lifeT = Math.max(0, b.life / (b.maxLife || 0.25));
        const baseW = Math.min(b.width || 0.14, 0.16) * (0.6 + lifeT * 0.5);
        const wHalo = baseW * 0.78;
        const wCore = baseW * 0.24;
        const seed = (b.seed !== undefined ? b.seed : (b.x1 * 13.7 + b.z2 * 7.3 + bi * 5.1));
        const flicker = Math.floor(timeVal * 26.0) * 1.37;
        const segs = 14;
        let px = b.x1, py = b.y1, pz = b.z1;
        for (let i = 1; i <= segs; i++) {
          const t = i / segs;
          let nx = M.lerp(b.x1, b.x2, t), ny = M.lerp(b.y1, b.y2, t), nz = M.lerp(b.z1, b.z2, t);
          if (i < segs) {
            const env = Math.sin(t * Math.PI);
            const amp = 0.34 * env;
            nx += Math.sin(i * 19.7 + seed + flicker) * amp;
            ny += Math.cos(i * 23.1 + seed * 1.3 + flicker * 0.7) * (amp * 0.45);
            nz += Math.cos(i * 17.3 + seed * 0.9 - flicker) * amp;
          }
          // Outer electric indigo-blue halo pass
          pushBoltSeg(px, py, pz, nx, ny, nz, wHalo, 0.35, 0.52, 2.2, lifeT * 0.52);
          // Inner razor-sharp white-cyan filament core
          pushBoltSeg(px, py, pz, nx, ny, nz, wCore, 1.75, 1.95, 2.55, lifeT * 0.95);
          px = nx; py = ny; pz = nz;
        }
      }
      fxFlush(progRibbon, true);
    }

    // Dense Overlapping Volumetric Fire Walls (braziers, torches, forge mouth, 48-64 Molten Sanctum lava curtains!)
    fxReset();
    for (let i = 0; i < (state.props || []).length; i++) {
      const p = state.props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type;
      if (m === 'brazier' || m === 'torch_stand') {
        const c = curBiome.accentLight || [1.0, 0.55, 0.16];
        const tr = c[1] > c[0] * 1.1 ? 0.25 : 1.05, tg = c[1] > c[0] * 1.1 ? 1.35 : 0.92, tb = c[1] > c[0] * 1.1 ? 0.75 : 0.72;
        const fy = m === 'brazier' ? 1.18 : 2.02, w = m === 'brazier' ? 1.15 : 0.65, h = m === 'brazier' ? 1.56 : 1.0;
        pushFlameBillboard(p.x, fy, p.z, w, h, tr, tg, tb, i * 13.7);
        pushFlameBillboard(p.x + 0.10, fy + 0.06, p.z, w * 0.72, h * 0.80, tr * 1.1, tg, tb, i * 23.1 + 5.0);
      } else if (m === 'forge_dome') {
        const pAng = p.angle !== undefined ? p.angle : (p.ry !== undefined ? p.ry : (p.rotY !== undefined ? p.rotY : (p.rot || 0)));
        const fx = (p.x || 0) + Math.sin(pAng) * 0.44, fz = (p.z || 0) + Math.cos(pAng) * 0.44;
        pushFlameBillboard(fx, 0.68, fz, 0.94, 0.98, 1.05, 0.86, 0.62, 4.2);
        pushFlameBillboard(fx - Math.cos(pAng) * 0.18, 0.70, fz + Math.sin(pAng) * 0.18, 0.64, 0.76, 1.15, 0.95, 0.72, 9.7);
      }
    }
    let sortedLava = [];
    if (mapCache && mapCache.lavaGlowCenters.length > 0) {
      sortedLava = mapCache.lavaGlowCenters
        .map((lc, idx) => ({ lc, idx, d2: (lc.x - camTarget[0]) ** 2 + (lc.z - camTarget[2]) ** 2 }))
        .sort((a, b) => a.d2 - b.d2)
        .slice(0, 56);
      for (let i = 0; i < sortedLava.length; i++) {
        const lc = sortedLava[i].lc, idx = sortedLava[i].idx;
        const w = 1.6 + ((idx * 37) % 12) * 0.10;
        const h = 2.2 + ((idx * 53) % 16) * 0.10;
        pushFlameBillboard(lc.x + Math.sin(idx * 2.1) * 0.35, -0.54, lc.z + Math.cos(idx * 3.3) * 0.35, w, h, 1.12, 0.88, 0.58, idx * 7.13);
      }
    }
    fxFlush(progFlame, true, timeVal);

    // Backlit Volumetric FBM Smoke rising 1.0m -> 5.5m over lava pits, forge chimney & braziers!
    fxReset();
    for (let i = 0; i < (state.props || []).length; i++) {
      const p = state.props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type;
      if (m === 'brazier' || m === 'forge_dome') {
        const baseY = m === 'forge_dome' ? 3.5 : 2.1;
        for (let k = 0; k < 2; k++) {
          const ph = (timeVal * 0.34 + i * 0.37 + k * 0.5) % 1.0;
          pushBillboard(p.x + Math.sin(timeVal * 0.7 + i + k) * 0.45 * ph, baseY + ph * 3.2, p.z, 1.1 + ph * 1.6, 1.0, 0.85, 0.65, (1 - ph) * 0.34);
        }
      }
    }
    // Taller backlit volcanic smoke plumes rising y=0.4 -> 5.4 over 20 nearest lava pit centers
    for (let i = 0; i < Math.min(sortedLava.length, 20); i++) {
      const lc = sortedLava[i].lc, idx = sortedLava[i].idx;
      for (let k = 0; k < 2; k++) {
        const ph = (timeVal * 0.22 + idx * 0.29 + k * 0.5) % 1.0;
        const size = (2.4 + ((idx * 19 + k * 7) % 10) * 0.18) * (0.85 + ph * 0.45);
        pushBillboard(lc.x + Math.sin(timeVal * 0.55 + idx + k) * 0.75 * ph, 0.4 + ph * 5.0, lc.z, size, 1.15, 0.90, 0.65, (1 - ph) * 0.38);
      }
    }
    fxFlush(progSmoke, false, timeVal);

    // Cathedral volumetric moonlight shafts
    if (curBiome.id === 'cathedral') {
      const pm = SOA.Meshes.get('plane');
      const bx = Math.round(camTarget[0] / 8.0) * 8.0, bz = Math.round(camTarget[2] / 8.0) * 8.0;
      gl.useProgram(progRune.prog); gl.uniformMatrix4fv(progRune.u.u_vp, false, matVP);
      gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(pm.vao);
      const offs = [[-8, -6], [0, -2], [6, 4], [-5, 7], [10, -5]];
      for (let i = 0; i < offs.length; i++) {
        M.mat4TRS(matTmp, bx + offs[i][0], 4.6, bz + offs[i][1], Math.PI * 0.5, 0.68, -0.38, 3.2 + (i % 2) * 0.9, 1, 12.5);
        gl.uniformMatrix4fv(progRune.u.u_model, false, matTmp);
        gl.uniform3f(progRune.u.u_color, 0.32, 0.52, 0.94); gl.uniform1f(progRune.u.u_alpha, 0.06 + (i % 3) * 0.014);
        gl.uniform1f(progRune.u.u_time, timeVal + i * 1.7); gl.uniform1i(progRune.u.u_style, 7);
        gl.drawElements(gl.TRIANGLES, pm.count, pm.indexType, 0);
      }
      gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
    }

    // 3-step additive motion-blur glow trail + crisp directional flare behind every projectile
    if (state.projectiles && state.projectiles.length > 0) {
      fxReset();
      for (const pr of state.projectiles) {
        const col = pr.color ? toRGB(pr.color) : [1.0, 0.46, 0.08], rad = pr.radius || 0.26, py = pr.y || 1.15;
        const vx = pr.vx || 0, vz = pr.vz || 0, vl = Math.hypot(vx, vz) || 1;
        const dx = vx / vl, dz = vz / vl;
        pushBillboard(pr.x, py, pr.z, rad * 2.5, col[0] * 1.4, col[1] * 1.4, col[2] * 1.4, 0.72);
        for (let k = 1; k <= 3; k++) {
          const step = k * 0.28;
          pushBillboard(pr.x - dx * step, py, pr.z - dz * step, rad * (2.2 - k * 0.45), col[0] * 1.1, col[1] * 1.1, col[2] * 1.1, 0.52 - k * 0.13);
        }
      }
      fxFlush(progFX, true);
    }

    // Particles
    if (state.particles && state.particles.length > 0) {
      fxReset();
      for (const pt of state.particles) {
        if (pt.glow !== false && pt.additive !== false) continue;
        const lt = pt.maxLife ? Math.max(0, pt.life / pt.maxLife) : 1.0, col = pt.color ? toRGB(pt.color) : [0.32, 0.30, 0.28];
        pushBillboard(pt.x, pt.y, pt.z, pt.size || 0.35, col[0], col[1], col[2], (pt.alpha !== undefined ? pt.alpha : 0.72) * lt);
      }
      fxFlush(progFX, false);
      fxReset();
      for (const pt of state.particles) {
        if (!(pt.glow !== false && pt.additive !== false)) continue;
        const lt = pt.maxLife ? Math.max(0, pt.life / pt.maxLife) : 1.0, col = pt.color ? toRGB(pt.color) : [1.0, 0.56, 0.18];
        pushBillboard(pt.x, pt.y, pt.z, (pt.size || 0.30) * (0.65 + 0.35 * lt), col[0] * 1.65, col[1] * 1.65, col[2] * 1.65, (pt.alpha !== undefined ? pt.alpha : 0.85) * lt);
      }
      fxFlush(progFX, true);
    }
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------
  const Renderer = {
    init(canvasEl) {
      canvas = canvasEl || document.getElementById('gl-canvas');
      if (!canvas) return false;
      gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
      if (!gl) { console.error('[SOA] WebGL2 is required but unavailable.'); return false; }
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);

      progShadow = createProgram(gl, SHADOW_VS, SHADOW_FS);
      progPBR = createProgram(gl, PBR_VS, PBR_FS);
      progTerrain = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
      progLiquid = createProgram(gl, LIQUID_VS, LIQUID_FS);
      progRune = createProgram(gl, RUNE_VS, RUNE_FS);
      progFX = createProgram(gl, FX_VS, FX_FS);
      progRibbon = createProgram(gl, FX_VS, RIBBON_FS);
      progFlame = createProgram(gl, FX_VS, FLAME_FS);
      progSmoke = createProgram(gl, FX_VS, SMOKE_FS);
      progBright = createProgram(gl, POST_VS, BRIGHT_FS);
      progCopy = createProgram(gl, POST_VS, COPY_FS);
      progBlur = createProgram(gl, POST_VS, BLUR_FS);
      progComposite = createProgram(gl, POST_VS, COMPOSITE_FS);

      gl.useProgram(progPBR.prog);
      gl.uniform1i(progPBR.u.u_albedo, 0);
      gl.uniform1i(progPBR.u.u_normal, 1);
      gl.uniform1i(progPBR.u.u_shadowMap, 2);
      gl.uniform1i(progPBR.u.u_orm, 3);

      gl.useProgram(progTerrain.prog);
      gl.uniform1i(progTerrain.u.u_albedo0, 0);
      gl.uniform1i(progTerrain.u.u_norm0, 1);
      gl.uniform1i(progTerrain.u.u_orm0, 2);
      gl.uniform1i(progTerrain.u.u_albedo1, 3);
      gl.uniform1i(progTerrain.u.u_norm1, 4);
      gl.uniform1i(progTerrain.u.u_orm1, 5);
      gl.uniform1i(progTerrain.u.u_splatTex, 6);
      gl.uniform1i(progTerrain.u.u_shadowMap, 7);

      emptyVAO = gl.createVertexArray();
      fxVAO = gl.createVertexArray();
      gl.bindVertexArray(fxVAO);
      fxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf);
      gl.bufferData(gl.ARRAY_BUFFER, fxData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
      gl.bindVertexArray(null);

      SOA.Textures.init(gl);
      SOA.Meshes.init(gl);
      createShadowTarget();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      return true;
    },

    resize() {
      if (!gl || !canvas) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2.0);
      const rect = canvas.getBoundingClientRect();
      const cw = Math.max(2, Math.floor((rect.width || window.innerWidth) * dpr));
      const ch = Math.max(2, Math.floor((rect.height || window.innerHeight) * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw; canvas.height = ch; viewW = cw; viewH = ch;
        createPostTargets(cw, ch);
      }
    },

    buildMapGeometry,
    rebuildMap: buildMapGeometry,

    render(state) {
      if (!gl || !progPBR) return;
      const st = state || SOA.State, timeVal = st.time || 0, isTitle = st.mode === 'title';
      if (!isTitle && st.map && st.map !== builtMapRef) buildMapGeometry(st.map);
      curBiome = isTitle ? SOA.BIOMES.cathedral : (SOA.BIOMES[st.biomeId] || SOA.BIOMES.cathedral);

      const cam = st.camera;
      if (isTitle) {
        camTarget[0] = 0; camTarget[1] = 1.15; camTarget[2] = 0;
        camPos[0] = 7.4; camPos[1] = 4.9; camPos[2] = 10.6;
        M.mat4Perspective(matProj, 28 * Math.PI / 180, viewW / Math.max(1, viewH), 0.5, 120);
      } else {
        const zoom = cam.zoom || 1.0;
        if (st.player) { cam.x = M.lerp(cam.x, st.player.x, 0.14); cam.z = M.lerp(cam.z, st.player.z, 0.14); }
        camTarget[0] = cam.x + (cam.shakeX || 0); camTarget[1] = 0.8; camTarget[2] = cam.z + (cam.shakeY || 0);
        camPos[0] = camTarget[0] + 14.5 * zoom; camPos[1] = 17.8 * zoom; camPos[2] = camTarget[2] + 14.5 * zoom;
        M.mat4Perspective(matProj, 28 * Math.PI / 180, viewW / Math.max(1, viewH), 0.5, 140);
      }
      M.mat4LookAt(matView, camPos, camTarget, [0, 1, 0]);
      M.mat4Multiply(matVP, matProj, matView);
      M.mat4Invert(matInvVP, matVP);
      updateCamBasis();
      gatherLights(st, timeVal, isTitle);

      // 1) 2048x2048 Shadow Map Pass
      const sd = curBiome.sunDir, sunLen = Math.hypot(sd[0], sd[1], sd[2]) || 1;
      const sdx = sd[0] / sunLen, sdy = sd[1] / sunLen, sdz = sd[2] / sunLen;
      const orthoR = isTitle ? 12.0 : 26.0, tw = (orthoR * 2) / SHADOW_SIZE;
      const sx = Math.round(camTarget[0] / tw) * tw, sz = Math.round(camTarget[2] / tw) * tw;
      M.mat4LookAt(matLightView, [sx - sdx * 36, -sdy * 36, sz - sdz * 36], [sx, 0, sz], [0, 1, 0]);
      M.mat4Ortho(matLightProj, -orthoR, orthoR, -orthoR, orthoR, 2.0, 96.0);
      M.mat4Multiply(matLightVP, matLightProj, matLightView);

      if (shadowFBO) {
        isShadowPass = true;
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
        gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(progShadow.prog);
        gl.uniformMatrix4fv(progShadow.u.u_lightVP, false, matLightVP);
        gl.cullFace(gl.FRONT);
        drawSceneGeometry(st, timeVal, isTitle, sdx, sdy, sdz);
        gl.cullFace(gl.BACK);
        isShadowPass = false;
      }

      // 2) Main HDR Pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, postReady ? hdrFBO : null);
      gl.viewport(0, 0, viewW, viewH);
      gl.clearColor(curBiome.fogColor[0], curBiome.fogColor[1], curBiome.fogColor[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(progPBR.prog);
      gl.uniformMatrix4fv(progPBR.u.u_vp, false, matVP);
      gl.uniformMatrix4fv(progPBR.u.u_lightVP, false, matLightVP);
      gl.uniform3f(progPBR.u.u_camPos, camPos[0], camPos[1], camPos[2]);
      gl.uniform3f(progPBR.u.u_ambientTop, curBiome.ambientTop[0], curBiome.ambientTop[1], curBiome.ambientTop[2]);
      gl.uniform3f(progPBR.u.u_ambientBottom, curBiome.ambientBottom[0], curBiome.ambientBottom[1], curBiome.ambientBottom[2]);
      gl.uniform3f(progPBR.u.u_sunDir, sdx, sdy, sdz);
      gl.uniform3f(progPBR.u.u_sunColor, curBiome.sunColor[0], curBiome.sunColor[1], curBiome.sunColor[2]);
      gl.uniform1f(progPBR.u.u_sunIntensity, curBiome.sunIntensity);
      const rimCol = curBiome.id === 'molten' ? [1.0, 0.36, 0.12] : curBiome.id === 'catacombs' ? [0.22, 0.92, 0.62] : curBiome.id === 'town' ? [0.95, 0.78, 0.52] : [0.44, 0.68, 1.0];
      gl.uniform3f(progPBR.u.u_rimColor, rimCol[0], rimCol[1], rimCol[2]);
      gl.uniform1f(progPBR.u.u_rimStrength, curBiome.id === 'molten' ? 0.56 : 0.42);
      gl.uniform3f(progPBR.u.u_fogColor, curBiome.fogColor[0], curBiome.fogColor[1], curBiome.fogColor[2]);
      gl.uniform1f(progPBR.u.u_fogStart, isTitle ? 12 : curBiome.fogStart);
      gl.uniform1f(progPBR.u.u_fogEnd, isTitle ? 30 : curBiome.fogEnd);
      gl.uniform1i(progPBR.u.u_numLights, curNumLights);
      gl.uniform4fv(progPBR.u.u_lightPosRad, lightPosRadData);
      gl.uniform4fv(progPBR.u.u_lightColInt, lightColIntData);
      gl.uniform2f(progPBR.u.u_shadowTexel, 1 / SHADOW_SIZE, 1 / SHADOW_SIZE);
      gl.uniform1f(progPBR.u.u_shadowEnabled, shadowFBO ? 1.0 : 0.0);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }

      drawSceneGeometry(st, timeVal, isTitle, sdx, sdy, sdz);
      if (!isTitle) drawLiquids(timeVal);
      drawVFXAndAuras(st, timeVal, isTitle);

      // 3) 3-Level Wide Bloom Pyramid + Cinema Composite
      if (postReady) {
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(emptyVAO);

        // Bright extract into Level 0 (1/2 res)
        const b0 = bloomLevels[0], b1 = bloomLevels[1], b2 = bloomLevels[2];
        gl.bindFramebuffer(gl.FRAMEBUFFER, b0.fbo[0]);
        gl.viewport(0, 0, b0.w, b0.h);
        gl.useProgram(progBright.prog);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hdrTex);
        gl.uniform1i(progBright.u.u_tex, 0);
        gl.uniform1f(progBright.u.u_threshold, useHDR ? 1.02 : 0.80);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        const blurLevel = (lv) => {
          gl.useProgram(progBlur.prog); gl.uniform1i(progBlur.u.u_tex, 0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fbo[1]); gl.bindTexture(gl.TEXTURE_2D, lv.tex[0]);
          gl.uniform2f(progBlur.u.u_dir, 1.45 / lv.w, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fbo[0]); gl.bindTexture(gl.TEXTURE_2D, lv.tex[1]);
          gl.uniform2f(progBlur.u.u_dir, 0, 1.45 / lv.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
        };
        const downCopy = (src, dst) => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo[0]); gl.viewport(0, 0, dst.w, dst.h);
          gl.useProgram(progCopy.prog); gl.uniform1i(progCopy.u.u_tex, 0);
          gl.bindTexture(gl.TEXTURE_2D, src.tex[0]); gl.drawArrays(gl.TRIANGLES, 0, 3);
        };

        blurLevel(b0);
        downCopy(b0, b1); blurLevel(b1);
        downCopy(b1, b2); blurLevel(b2);

        const grade = {
          title:     { sh: [0.86, 0.92, 1.10], hi: [1.08, 0.98, 0.88], bloom: 0.48, crush: 0.28, exp: 1.18 },
          cathedral: { sh: [0.84, 0.92, 1.12], hi: [1.06, 1.00, 0.92], bloom: 0.48, crush: 0.34, exp: 1.20 },
          molten:    { sh: [0.98, 0.84, 0.82], hi: [1.10, 0.98, 0.86], bloom: 0.56, crush: 0.22, exp: 1.18 },
          town:      { sh: [0.88, 0.95, 0.92], hi: [1.06, 1.02, 0.90], bloom: 0.42, crush: 0.12, exp: 1.08 },
          catacombs: { sh: [0.84, 1.02, 0.94], hi: [1.02, 1.06, 0.96], bloom: 0.46, crush: 0.26, exp: 1.16 }
        };
        const gp = isTitle ? grade.title : (grade[curBiome.id] || grade.cathedral);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, viewW, viewH);
        gl.useProgram(progComposite.prog);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hdrTex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b0.tex[0]);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, b1.tex[0]);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, b2.tex[0]);
        gl.uniform1i(progComposite.u.u_scene, 0);
        gl.uniform1i(progComposite.u.u_bloom0, 1);
        gl.uniform1i(progComposite.u.u_bloom1, 2);
        gl.uniform1i(progComposite.u.u_bloom2, 3);
        gl.uniform1f(progComposite.u.u_bloomStrength, gp.bloom);
        gl.uniform1f(progComposite.u.u_exposure, gp.exp);
        gl.uniform3f(progComposite.u.u_shadowTint, gp.sh[0], gp.sh[1], gp.sh[2]);
        gl.uniform3f(progComposite.u.u_highlightTint, gp.hi[0], gp.hi[1], gp.hi[2]);
        gl.uniform1f(progComposite.u.u_time, timeVal);
        gl.uniform1f(progComposite.u.u_crushBlacks, gp.crush);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindVertexArray(null);
        gl.enable(gl.DEPTH_TEST);
      }
    },

    screenToWorld(clientX, clientY) {
      if (!canvas) return { x: 0, z: 0 };
      const rect = canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = 1 - ((clientY - rect.top) / Math.max(1, rect.height)) * 2;
      const unproj = (zNdc) => {
        const x = matInvVP[0] * nx + matInvVP[4] * ny + matInvVP[8] * zNdc + matInvVP[12];
        const y = matInvVP[1] * nx + matInvVP[5] * ny + matInvVP[9] * zNdc + matInvVP[13];
        const z = matInvVP[2] * nx + matInvVP[6] * ny + matInvVP[10] * zNdc + matInvVP[14];
        const w = matInvVP[3] * nx + matInvVP[7] * ny + matInvVP[11] * zNdc + matInvVP[15] || 1;
        return [x / w, y / w, z / w];
      };
      const p0 = unproj(-1), p1 = unproj(1), dy = p1[1] - p0[1];
      if (Math.abs(dy) < 1e-5) return { x: camTarget[0], z: camTarget[2] };
      const t = -p0[1] / dy;
      return { x: p0[0] + (p1[0] - p0[0]) * t, z: p0[2] + (p1[2] - p0[2]) * t };
    },

    worldToScreen(wx, wy, wz) {
      if (!canvas) return { x: -9999, y: -9999, visible: false };
      const rect = canvas.getBoundingClientRect();
      const cx = matVP[0] * wx + matVP[4] * wy + matVP[8] * wz + matVP[12];
      const cy = matVP[1] * wx + matVP[5] * wy + matVP[9] * wz + matVP[13];
      const cz = matVP[2] * wx + matVP[6] * wy + matVP[10] * wz + matVP[14];
      const cw = matVP[3] * wx + matVP[7] * wy + matVP[11] * wz + matVP[15];
      if (cw <= 0.001) return { x: -9999, y: -9999, visible: false };
      const nx = cx / cw, ny = cy / cw, nz = cz / cw;
      return { x: (nx * 0.5 + 0.5) * rect.width, y: (0.5 - ny * 0.5) * rect.height, visible: nx >= -1.15 && nx <= 1.15 && ny >= -1.15 && ny <= 1.15 && nz >= -1.0 && nz <= 1.0 };
    }
  };

  SOA.Renderer = Renderer;
})(window);
