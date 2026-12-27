// ============================================================================
// SANCTUM OF ASH - Pure WebGL2 3D Isometric PBR Rendering Engine
// D2R Visual Standard: 2048 Rotated-Poisson PCF | Steep POM | ORM | Clearcoat
// Rotated Macro-Detail Splat Terrain | Wet Stone Bridges | Murky Reflective River
// Articulated Hierarchical Humanoid Rig & 3-Phase Combat Kinematics
// Studio Volumetric Fire/Smoke/Embers/Spell VFX | 3-Hero Campfire Title Screen
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});
  const M = SOA.Math;
  const T = SOA.TILES;

  // --------------------------------------------------------------------------
  // Shared GLSL ES 3.00 Snippets (Noise + Rotated FBM + 16-Tap Poisson PCF + GGX)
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
  const mat2 FBM_ROT = mat2(0.80, -0.60, 0.60, 0.80);
  float fbm3(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * n2(p);
      p = FBM_ROT * p * 2.07 + vec2(11.3, 7.1);
      a *= 0.5;
    }
    return v;
  }
  float fbm4(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * n2(p);
      p = FBM_ROT * p * 2.03 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }
  // Fast 2D Voronoi edge distance: F2 - F1 (distance to nearest polygonal cell boundary)
  float voronoiCrack(vec2 p) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = vec2(
          h21(n + g),
          h21(n + g + vec2(17.31, 9.73))
        );
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
    return sqrt(d2) - sqrt(d1);
  }`;

  const GLSL_LIGHTING = `
  // 32-tap Poisson disk (unit disk) for PCSS + rotated PCF
  const vec2 POISSON32[32] = vec2[32](
    vec2(-0.975402, -0.071139), vec2(-0.920347, -0.411420),
    vec2(-0.883908,  0.217872), vec2(-0.884518,  0.568070),
    vec2(-0.820010,  0.149087), vec2(-0.787906,  0.792684),
    vec2(-0.712551, -0.520741), vec2(-0.687585,  0.333603),
    vec2(-0.637896, -0.275309), vec2(-0.627464,  0.607588),
    vec2(-0.548359, -0.863040), vec2(-0.545422,  0.046939),
    vec2(-0.496837,  0.266375), vec2(-0.459605, -0.506941),
    vec2(-0.417570,  0.816425), vec2(-0.402330, -0.117092),
    vec2(-0.397404,  0.409501), vec2(-0.355371, -0.772004),
    vec2(-0.331334,  0.661111), vec2(-0.308942, -0.325893),
    vec2(-0.228469,  0.129346), vec2(-0.221983,  0.907648),
    vec2(-0.146733, -0.656211), vec2(-0.106333,  0.446036),
    vec2( 0.004088, -0.270604), vec2( 0.024070,  0.556338),
    vec2( 0.055136, -0.717738), vec2( 0.104552,  0.054330),
    vec2( 0.168012,  0.884864), vec2( 0.187045, -0.404658),
    vec2( 0.243986,  0.252600), vec2( 0.401682,  0.737099)
  );

  // PCSS (Percentage-Closer Soft Shadows):
  //   1) 8-tap blocker search -> average occluder depth
  //   2) Contact-hardening penumbra radius from receiver-to-blocker depth gap
  //   3) 32-tap rotated Poisson PCF
  float calcShadow(vec4 sp, float ndl, sampler2D shMap, vec2 texel, float enabled) {
    if (enabled < 0.5) return 1.0;
    vec3 proj = sp.xyz / max(sp.w, 1e-5);
    proj = proj * 0.5 + 0.5;
    if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
    float edgeFade = min(min(proj.x, 1.0 - proj.x), min(proj.y, 1.0 - proj.y));
    float fadeW = smoothstep(0.0, 0.08, edgeFade);
    float bias = max(0.0019 * (1.0 - ndl), 0.00048);
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float ang = ign * 6.2831853;
    float ca = cos(ang), sa = sin(ang);
    mat2 rot = mat2(ca, -sa, sa, ca);

    // 1) 8-tap blocker search around proj.xy to estimate average blocker depth
    float searchR = 8.0;
    float blockerSum = 0.0;
    float blockerCount = 0.0;
    for (int i = 0; i < 8; i++) {
      vec2 off = (rot * POISSON32[i * 4]) * texel * searchR;
      float sd = texture(shMap, proj.xy + off).r;
      if (sd < proj.z - bias) {
        blockerSum += sd;
        blockerCount += 1.0;
      }
    }
    float avgBlocker = blockerCount > 0.5 ? clamp(blockerSum / blockerCount, 0.0, 1.0) : proj.z;

    // 2) Variable penumbra: crisp contact shadows at boots/pillars, soft wide penumbra far from occluders
    float penumbra = blockerCount > 0.5
      ? clamp((proj.z - avgBlocker) * 42.0, 1.2, 6.5)
      : 1.6;

    // 3) 32-tap rotated Poisson PCF using penumbra * texel
    float shadow = 0.0;
    for (int i = 0; i < 32; i++) {
      vec2 off = (rot * POISSON32[i]) * texel * penumbra;
      float pcf = texture(shMap, proj.xy + off).r;
      shadow += (proj.z - bias <= pcf) ? 1.0 : 0.0;
    }
    return mix(1.0, shadow * 0.03125, fadeW);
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
    if (maxLen < 1e-6) return mat3(vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0), N);
    float invMax = inversesqrt(maxLen);
    return mat3(T * invMax, B * invMax, N);
  }

  // Dynamic-step Steep Parallax Occlusion Mapping against ORM.b heightfield (up to 24 steps: 24 / 6 / 0)
  vec2 steepPOM(vec2 uv, vec3 viewTS, sampler2D ormTex, float scale, float numSteps) {
    if (scale <= 0.001 || numSteps < 0.5) return uv;
    float numLayers = clamp(numSteps, 1.0, 24.0);
    float layerDepth = 1.0 / numLayers;
    float curLayerDepth = 0.0;
    vec2 p = viewTS.xy / max(abs(viewTS.z), 0.25) * scale;
    vec2 deltaUV = p / numLayers;
    vec2 curUV = uv;
    float curDepth = 1.0 - texture(ormTex, curUV).b;
    for (int i = 0; i < 24; i++) {
      if (float(i) >= numLayers || curLayerDepth >= curDepth) break;
      curUV -= deltaUV;
      curDepth = 1.0 - texture(ormTex, curUV).b;
      curLayerDepth += layerDepth;
    }
    vec2 prevUV = curUV + deltaUV;
    float afterDepth = curDepth - curLayerDepth;
    float beforeDepth = (1.0 - texture(ormTex, prevUV).b) - curLayerDepth + layerDepth;
    float w = afterDepth / max(afterDepth - beforeDepth, 1e-4);
    return mix(curUV, prevUV, clamp(w, 0.0, 1.0));
  }

  // 6-step heightfield self-shadowing march toward the tangent-space sun/moon light.
  // Raised stone blocks occlude recessed mortar seams -> genuine micro-shadows in cracks.
  float pomSelfShadow(vec2 uv, vec3 lightTS, sampler2D ormTex, float scale) {
    if (scale <= 0.002) return 1.0;
    float surfH = texture(ormTex, uv).b;
    if (surfH <= 0.02 || lightTS.z <= 0.04) return 1.0;
    vec2 dir = (lightTS.xy / max(lightTS.z, 0.10)) * scale;
    float stepH = (1.0 - surfH) / 6.0;
    vec2 p = uv;
    float rayH = surfH;
    float vis = 1.0;
    for (int i = 0; i < 6; i++) {
      rayH += stepH;
      p += dir * stepH;
      float occH = texture(ormTex, p).b;
      if (occH > rayH + 0.03) {
        vis = min(vis, 1.0 - smoothstep(0.0, 0.10, occH - rayH - 0.03));
      }
    }
    return vis;
  }`;

  // --------------------------------------------------------------------------
  // Shader Sources (WebGL2 GLSL ES 3.00)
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
  uniform float u_time;
  uniform float u_windAmp;
  uniform float u_windPhase;
  out vec3 v_worldPos;
  out vec3 v_worldNorm;
  out vec2 v_uv;
  out vec4 v_shadowPos;
  void main() {
    vec3 lp = a_pos;
    if (u_windAmp > 0.0001 && lp.y > 0.01) {
      float h = clamp(lp.y, 0.0, 3.0);
      float w = h * h;
      float gust = sin(u_time * 1.9 + u_windPhase + lp.x * 2.1 + lp.z * 1.7) * 0.65
                 + sin(u_time * 3.7 + u_windPhase * 1.7 - lp.z * 2.8) * 0.35;
      lp.x += gust * u_windAmp * w;
      lp.z += cos(u_time * 1.5 + u_windPhase * 0.8 + lp.x * 1.6) * u_windAmp * 0.55 * w;
    }
    vec4 wp = u_model * vec4(lp, 1.0);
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
  uniform float u_pomSteps;
  uniform float u_wetnessBoost;
  uniform float u_sss;
  uniform float u_worldMacro;
  uniform float u_isWorld;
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
    if (!gl_FrontFacing) baseN = -baseN;
    vec3 V = normalize(u_camPos - v_worldPos);
    mat3 TBN = buildTBN(baseN, v_worldPos, v_uv);

    vec2 uv = v_uv;
    if (u_pomScale > 0.001 && u_pomSteps >= 0.5) {
      vec3 viewTS = transpose(TBN) * V;
      uv = steepPOM(v_uv, viewTS, u_orm, u_pomScale, u_pomSteps);
    }

    vec4 texCol = texture(u_albedo, uv);
    if (texCol.a < 0.15) discard;
    vec4 ormTex = texture(u_orm, uv);
    vec3 orm = ormTex.rgb;
    float wetness = clamp(ormTex.a + u_wetnessBoost, 0.0, 1.0);
    vec3 mapN = texture(u_normal, uv).xyz * 2.0 - 1.0;
    mapN.xy = clamp(mapN.xy * u_normalStrength, vec2(-0.65), vec2(0.65));
    mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.14));
    vec3 N = normalize(TBN * mapN);

    float macro = fbm3(v_worldPos.xz * 0.16);
    float macro2 = fbm3(v_worldPos.xz * 0.44 + vec2(5.2, 3.7));
    float macroMod = mix(1.0, mix(0.80, 1.18, macro * 0.65 + macro2 * 0.35), u_worldMacro);

    vec3 albedo = pow(max(texCol.rgb, vec3(0.0)), vec3(2.2)) * u_tint * macroMod;
    albedo *= mix(1.0, 0.70, wetness * 0.52);

    float ao = mix(1.0, orm.r, 0.85);
    float rough = clamp(mix(u_roughness, orm.g, u_worldMacro > 0.5 ? 0.78 : 0.42) + (macro2 - 0.5) * 0.08 * u_worldMacro, 0.08, 1.0);
    rough = mix(rough, 0.12, wetness * 0.48);
    float metal = clamp(u_metallic, 0.0, 1.0);
    vec3 f0 = mix(vec3(0.04), albedo, metal);
    vec3 diffColor = albedo * (1.0 - metal * 0.88);

    // Hemisphere ambient + baked crevice AO
    float hemi = baseN.y * 0.5 + 0.5;
    vec3 color = diffColor * mix(u_ambientBottom, u_ambientTop, hemi) * ao;

    // Procedural Hemisphere Specular IBL strictly from baseN damped by ao*ao
    float ndv = max(dot(N, V), 0.0);
    float ndvBase = max(dot(baseN, V), 0.0);
    float ao2 = ao * ao;
    vec3 R = reflect(-V, baseN);
    vec3 envCol = mix(u_ambientBottom, u_ambientTop * 1.55, smoothstep(-0.08, 0.58, R.y));
    vec3 Fenv = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - ndvBase, 4.5);
    color += envCol * Fenv * pow(1.0 - rough, 2.2) * ao2 * (0.20 + 0.80 * metal + wetness * 0.42);

    // Directional Sun/Moon light + 32-tap PCSS + POM self-shadow + Wet Clearcoat
    vec3 Lsun = normalize(-u_sunDir);
    float ndlSun = max(dot(N, Lsun), 0.0);
    if (ndlSun > 0.0 || u_sss > 0.01) {
      float sh = calcShadow(v_shadowPos, max(dot(baseN, Lsun), 0.0), u_shadowMap, u_shadowTexel, u_shadowEnabled);
      // Parallax self-shadowing: raised masonry lips cast micro-shadows into recessed mortar cracks
      float pomSS = 1.0;
      if (u_pomScale > 0.002 && u_pomSteps >= 6.0) {
        vec3 lightTS = normalize(transpose(TBN) * Lsun);
        pomSS = pomSelfShadow(uv, lightTS, u_orm, u_pomScale);
      }
      vec3 sunRad = u_sunColor * u_sunIntensity * sh * mix(0.25, 1.0, pomSS);
      if (ndlSun > 0.0) {
        float D = specGGX(N, V, Lsun, rough);
        vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(normalize(V + Lsun), V), 0.0), 5.0);
        vec3 spec = D * F * (0.26 + 0.16 * ndv);
        if (wetness > 0.08) {
          spec += vec3(0.04) * specGGX(N, V, Lsun, 0.08) * wetness * 1.15;
        }
        color += (diffColor * 0.92 + spec) * sunRad * ndlSun;
      }
      if (u_sss > 0.01) {
        float wrap = max((dot(N, Lsun) + 0.55) / 1.55, 0.0);
        float back = pow(max(dot(V, -Lsun), 0.0), 2.5);
        color += diffColor * sunRad * (wrap * 0.42 + back * 0.32) * u_sss;
      }
    }

    // 32 Dynamic Point Lights + Clearcoat + Foliage/Skin Subsurface Translucency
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
      float ndlRaw = dot(N, L);
      float ndl = max(ndlRaw, 0.0);
      float att = clamp(1.0 - d2 / r2, 0.0, 1.0);
      att = att * att / (1.0 + d2 * 0.14);
      vec3 lRadCol = u_lightColInt[i].rgb * u_lightColInt[i].w * att;
      if (ndl > 0.0) {
        float D = specGGX(N, V, L, rough);
        vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(normalize(V + L), V), 0.0), 5.0);
        vec3 spec = D * F * (0.24 + metal * 0.24);
        if (wetness > 0.08) {
          spec += vec3(0.045) * specGGX(N, V, L, 0.075) * wetness * 1.25;
        }
        color += (diffColor + spec) * lRadCol * ndl;
      }
      if (u_sss > 0.01) {
        float wrap = max((ndlRaw + 0.5) / 1.5, 0.0);
        color += diffColor * lRadCol * wrap * u_sss * 0.36;
      }
    }

    // Subtle moody Fresnel silhouette rim damped by ao*ao (no plastic sheen!)
    float fres = pow(1.0 - ndvBase, 3.8);
    float fresRim = fres * ao2;
    color += u_rimColor * fresRim * u_rimStrength * (0.38 + 0.26 * metal);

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
      float fl = clamp(u_flash, 0.0, 1.0);
      color = mix(color, color * 1.45 + vec3(0.95, 0.28, 0.14) * (0.16 + fresRim * 0.95), fl * 0.52);
    }

    // Grounded vertical AO on walls/props only (preserves crisp character boots!)
    if (u_isWorld > 0.5) {
      if (v_worldPos.y < 0.70 && baseN.y < 0.85) {
        color *= mix(0.62, 1.0, smoothstep(0.0, 0.65, v_worldPos.y));
      }
      if (baseN.y > 0.85 && v_worldPos.y > 1.80) {
        color *= 0.66;
      }
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    color = mix(color, u_fogColor, fogT * fogT);

    fragColor = vec4(color, u_alpha);
  }`;

  // World-Space Height-Based Splat Terrain with Rotated Dual-Scale Detail Breakup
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
    v_tileUV = wp.xz / 6.8;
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
  uniform float u_pomSteps;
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
    // Multi-octave rotated world-space FBM kills ALL square grid seams & tile repetition
    float fMacroLow = fbm4(v_worldPos.xz * 0.075);
    float fMacroMid = fbm3(v_worldPos.xz * 0.22 + vec2(9.1, -4.3));
    float fPert = (fbm3(v_worldPos.xz * 0.62) - 0.5) * 0.34 + (fbm3(v_worldPos.xz * 2.15 + vec2(3.4, 7.2)) - 0.5) * 0.14;
    float s0 = clamp(splat.r + (u_isCathedral > 0.5 ? 0.0 : -fPert), 0.0, 1.0);
    float s1 = clamp(splat.g + (u_isCathedral > 0.5 ? fPert * 0.20 : fPert), 0.0, 1.0);
    float dampBias = splat.b;
    float prox = splat.a;

    // Steep POM raymarch against dominant layer
    vec3 viewTS = transpose(TBN) * V;
    vec2 uv = (s1 > s0)
      ? steepPOM(v_tileUV, viewTS, u_orm1, u_pomScale, u_pomSteps)
      : steepPOM(v_tileUV, viewTS, u_orm0, u_pomScale, u_pomSteps);

    // Rotated irrational secondary UV completely kills repeating grass/dirt patterns
    const mat2 ROT37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);
    vec2 uvB = ROT37 * (v_tileUV * 0.73) + vec2(0.37, 0.61);
    float rotMix = smoothstep(0.28, 0.72, fMacroMid);

    vec3 a0A = pow(max(texture(u_albedo0, uv).rgb, vec3(0.0)), vec3(2.2));
    vec3 a0B = pow(max(texture(u_albedo0, uvB).rgb, vec3(0.0)), vec3(2.2));
    vec3 a0 = u_isTown > 0.5 ? mix(a0A, a0B, rotMix * 0.58) : a0A;

    vec3 a1A = pow(max(texture(u_albedo1, uv).rgb, vec3(0.0)), vec3(2.2));
    vec3 a1B = pow(max(texture(u_albedo1, uvB).rgb, vec3(0.0)), vec3(2.2));
    vec3 a1 = u_isTown > 0.5 ? mix(a1A, a1B, rotMix * 0.45) : a1A;

    vec4 o0 = texture(u_orm0, uv);
    vec4 o1 = texture(u_orm1, uv);
    vec3 n0 = mix(texture(u_norm0, uv).xyz, texture(u_norm0, uvB).xyz, u_isTown > 0.5 ? rotMix * 0.42 : 0.0) * 2.0 - 1.0;
    vec3 n1 = mix(texture(u_norm1, uv).xyz, texture(u_norm1, uvB).xyz, u_isTown > 0.5 ? rotMix * 0.35 : 0.0) * 2.0 - 1.0;

    // Height-based splat blend so cobbles/earth poke organically through tufted grass borders
    float h0 = o0.b * 0.78 + s0;
    float h1 = o1.b * 0.78 + s1;
    float ma = max(h0, h1) - (u_isTown > 0.5 ? 0.24 : 0.18);
    float w0 = max(h0 - ma, 0.0);
    float w1 = max(h1 - ma, 0.0);
    float t = w1 / max(w0 + w1, 1e-4);

    vec3 albedo = mix(a0, a1, t);

    // Rich D2R world-space macro hue/value breakup: mossy dark hollows, dry warm earth, damp mud rims
    if (u_isTown > 0.5) {
      vec3 mossDark = vec3(0.46, 0.56, 0.36);
      vec3 earthWarm = vec3(0.95, 0.82, 0.60);
      vec3 tintVar = mix(mossDark, earthWarm, smoothstep(0.24, 0.78, fMacroLow) * 0.72 + fMacroMid * 0.28);
      albedo *= tintVar;
      // Rich dark damp olive-moss border right where grass yields to brown dirt path
      float border = sin(clamp(t, 0.0, 1.0) * 3.14159265);
      albedo = mix(albedo, albedo * vec3(0.48, 0.46, 0.36), border * 0.54);
    } else {
      albedo *= mix(0.80, 1.18, fMacroLow * 0.65 + fMacroMid * 0.35);
    }

    vec3 mapN = mix(n0, n1, t);
    mapN.xy = clamp(mapN.xy, vec2(-0.62), vec2(0.62));
    mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.16));
    mapN = normalize(mapN);
    vec4 orm = mix(o0, o1, t);

    // Molten Sanctum stone: dark charcoal-basalt plates (desaturated, cooled — never warm tan-ochre!)
    if (u_isMolten > 0.5) {
      // True LINEAR-space dark charcoal basalt (was an sRGB-lit 0.42 constant mixed at 0.64 -> sandy tan on HDR!)
      vec3 basalt = vec3(0.024, 0.023, 0.028) * (0.78 + 0.52 * fMacroLow + 0.24 * fMacroMid);
      albedo = mix(albedo, basalt, 0.26);
      float lumA = dot(albedo, vec3(0.299, 0.587, 0.114));
      albedo = mix(vec3(lumA), albedo, 0.48);
      albedo *= mix(1.0, 0.70, clamp(1.0 - orm.b, 0.0, 1.0) * 0.55);
    }

    // Cathedral crisp frayed antique-gold carpet border trim
    if (u_isCathedral > 0.5) {
      float edgeMask = smoothstep(0.30, 0.44, splat.g) * (1.0 - smoothstep(0.56, 0.70, splat.g));
      float fray = n2(v_worldPos.xz * 18.0);
      vec3 goldTrim = vec3(0.46, 0.34, 0.13) * (0.7 + 0.4 * fray);
      albedo = mix(albedo, goldTrim, edgeMask * 0.72);
      orm.g = mix(orm.g, 0.42, edgeMask * 0.6);
    }

    // D2R wet puddle pools: world-space mask pooled in stone/mud hollows across cathedral flagstones,
    // catacombs slate and town cobbles/mud (never on molten basalt)
    float puddle = (u_isMolten < 0.5) ? smoothstep(0.56, 0.78, fMacroMid * 0.65 + fMacroLow * 0.35) * smoothstep(0.65, 0.22, orm.b) : 0.0;
    albedo *= mix(1.0, 0.66, dampBias * 0.50);
    float wetness = clamp(orm.a + (u_isMolten < 0.5 ? prox * 0.65 + puddle * 0.62 : 0.0), 0.0, 1.0);
    if (u_isMolten < 0.5) {
      albedo *= mix(1.0, 0.68, wetness * 0.52);
      // Pools deepen stone into slick dark wet slate and flatten surface ripples into mirror water
      albedo *= mix(1.0, 0.58, puddle);
      mapN = normalize(mix(mapN, vec3(0.0, 0.0, 1.0), puddle * 0.68));
    }

    vec3 N = normalize(TBN * mapN);
    float ao = mix(1.0, orm.r, 0.85);
    float rough = clamp(mix(orm.g, 0.10, wetness * 0.58), 0.09, 0.96);
    rough = mix(rough, 0.055, puddle);

    float ndv = max(dot(N, V), 0.0);
    float ndvBase = max(dot(baseN, V), 0.0);
    float ndvBlend = mix(ndv, ndvBase, 0.55);
    float ao2 = ao * ao;
    vec3 color = albedo * mix(u_ambientBottom, u_ambientTop, 0.88) * ao;

    // Hemisphere Sky IBL specular reflection damped by ao*ao
    vec3 R = reflect(-V, baseN);
    vec3 envCol = mix(u_ambientBottom, u_ambientTop * 1.48, smoothstep(-0.08, 0.55, R.y));
    float Fenv = 0.04 + 0.96 * pow(1.0 - ndvBlend, 4.5);
    color += envCol * Fenv * pow(1.0 - rough, 2.2) * ao2 * (0.36 + wetness * 1.05);

    // Directional light + 32-tap PCSS + POM self-shadow + Wet Clearcoat
    vec3 Lsun = normalize(-u_sunDir);
    float ndlSun = max(dot(N, Lsun), 0.0);
    if (ndlSun > 0.0) {
      float sh = calcShadow(v_shadowPos, max(dot(baseN, Lsun), 0.0), u_shadowMap, u_shadowTexel, u_shadowEnabled);
      // Parallax self-shadowing: raised cobbles/blocks block the sun/moon from recessed mortar seams
      float pomSS = 1.0;
      if (u_pomScale > 0.002 && u_pomSteps >= 6.0) {
        vec3 lightTS = normalize(transpose(TBN) * Lsun);
        pomSS = (s1 > s0)
          ? pomSelfShadow(uv, lightTS, u_orm1, u_pomScale)
          : pomSelfShadow(uv, lightTS, u_orm0, u_pomScale);
      }
      vec3 sunRad = u_sunColor * u_sunIntensity * sh * mix(0.25, 1.0, pomSS);
      float D = specGGX(N, V, Lsun, rough);
      vec3 spec = vec3(0.04) * D * (0.28 + 0.14 * ndv);
      if (wetness > 0.1) {
        spec += vec3(0.04) * specGGX(N, V, Lsun, 0.08) * wetness * 1.1;
        spec += vec3(0.06) * specGGX(N, V, Lsun, 0.05) * wetness * puddle * 2.1;
      }
      color += (albedo * (1.0 - puddle * 0.35) + spec) * sunRad * ndlSun;
    }

    // 32 Dynamic Point Lights (warm pools across damp dirt paths & mossy meadows!)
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
      att = att * att / (1.0 + d2 * 0.14);
      vec3 lRadCol = u_lightColInt[i].rgb * u_lightColInt[i].w * att;
      float D = specGGX(N, V, L, rough);
      vec3 spec = vec3(0.04) * D * 0.30;
      if (wetness > 0.1) {
        spec += vec3(0.045) * specGGX(N, V, L, 0.08) * wetness * 1.25;
        // D2R wet puddle clearcoat: vivid amber brazier & electric spell glints streaking across pooled water
        spec += vec3(0.075) * specGGX(N, V, L, 0.05) * wetness * puddle * 2.1;
      }
      color += (albedo * (1.0 - puddle * 0.45) + spec) * lRadCol * ndl;
    }

    // Molten Sanctum floor: multi-scale domain-warped Voronoi volcanic basalt fractures.
    // Crisp incandescent ember seams strictly inside narrow recessed basalt cracks: orange-gold near lava rivers,
    // cooling to deep glowing crimson embers further out (ZERO floating cartoon contour loops)
    if (u_isMolten > 0.5) {
      vec2 bp = v_worldPos.xz * 0.52;
      vec2 warp = vec2(
        fbm3(bp * 0.90 + vec2(3.1, 7.7)),
        fbm3(bp * 0.90 + vec2(13.4, -5.2))
      ) - 0.5;
      vec2 vp = bp + warp * 1.45;
      float edge1 = voronoiCrack(vp);
      float edge2 = voronoiCrack(vp * 2.35 + vec2(4.1, 1.9));
      float seam1 = 1.0 - smoothstep(0.012, 0.085, edge1);
      float seam2 = (1.0 - smoothstep(0.010, 0.060, edge2)) * (1.0 - smoothstep(0.10, 0.22, edge1)) * 0.55;
      float crevice = clamp(1.0 - orm.b, 0.0, 1.0);
      // Glow lives strictly inside recessed cracks + Voronoi seams and vanishes on raised cooled plate faces
      float recess = smoothstep(0.24, 0.76, crevice * 0.78 + (seam1 + seam2) * 0.34);
      float crackMask = clamp(seam1 + seam2, 0.0, 1.0) * recess;
      float heat = clamp(prox, 0.0, 1.0);
      float emberGlow = crackMask * (0.20 + 0.80 * pow(heat, 1.35));
      vec3 deepEmber = vec3(0.62, 0.045, 0.010);
      vec3 hotMagma = vec3(1.95, 0.50, 0.055);
      vec3 whiteGold = vec3(2.65, 1.42, 0.34);
      vec3 crackCol = mix(deepEmber, hotMagma, smoothstep(0.18, 0.82, heat));
      crackCol = mix(crackCol, whiteGold, smoothstep(0.62, 0.98, heat) * seam1 * 0.62);
      color += crackCol * emberGlow * 1.25;
      if (heat > 0.01) {
        float hGlow = pow(heat, 2.2);
        color += vec3(0.85, 0.22, 0.02) * hGlow * 0.22 * (1.0 - orm.b * 0.35);
        color *= mix(1.0, 0.82, hGlow * 0.28);
      }
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    color = mix(color, u_fogColor, fogT * fogT);

    fragColor = vec4(color, 1.0);
  }`;

  // Dark Murky Reflective River Water + Blighted Crypt Pool + Superheated Molten Lava
  const LIQUID_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 2) in vec2 a_uv;
  uniform mat4 u_vp;
  uniform mat4 u_model;
  out vec3 v_worldPos;
  out float v_shore;
  void main() {
    vec4 wp = u_model * vec4(a_pos, 1.0);
    v_worldPos = wp.xyz;
    v_shore = a_uv.x;
    gl_Position = u_vp * wp;
  }`;

  const LIQUID_FS = `#version 300 es
  precision highp float;
  in vec3 v_worldPos;
  in float v_shore;
  uniform float u_time;
  uniform int u_mode; // 0 = lava, 1 = murky blighted water, 2 = dark reflective river water
  uniform vec3 u_camPos;
  uniform vec3 u_ambientTop;
  uniform vec3 u_fogColor;
  uniform float u_fogStart;
  uniform float u_fogEnd;
  uniform int u_numLights;
  uniform vec4 u_lightPosRad[32];
  uniform vec4 u_lightColInt[32];
  out vec4 fragColor;
  ${GLSL_NOISE}
  ${GLSL_LIGHTING}

  void main() {
    vec2 p = v_worldPos.xz * 0.44;
    vec3 V = normalize(u_camPos - v_worldPos);
    vec3 col;

    if (u_mode == 0) {
      // Viscous dark obsidian-black cooling basalt crust plates split by incandescent magma fissures
      vec2 flow1 = vec2(u_time * 0.065, -u_time * 0.048);
      vec2 flow2 = vec2(-u_time * 0.052, u_time * 0.058);
      float warp = fbm4(p * 1.10 + flow1);
      float warp2 = fbm4(p * 1.85 - flow2 + warp * 0.92);
      float n1 = fbm4(p * 1.55 + vec2(warp, warp2) * 1.35 + flow2);
      float n2Ridge = fbm3(p * 3.10 - vec2(warp2, warp) * 1.15 + flow1 * 0.8);
      float mainFissure = abs(n1 - 0.5) * 2.0;
      float microFissure = abs(n2Ridge - 0.5) * 2.0;
      // ~60% dark cooled basalt crust plates with crisp glowing molten seams between them
      float crackBig = 1.0 - smoothstep(0.015, 0.26, mainFissure);
      float crackFine = (1.0 - smoothstep(0.01, 0.16, microFissure)) * (1.0 - smoothstep(0.18, 0.55, mainFissure)) * 0.82;
      float heat = clamp(crackBig * 1.05 + crackFine * 0.72, 0.0, 1.15);
      float pulse = 0.86 + 0.18 * sin(u_time * 2.4 + p.x * 2.0 + warp * 4.5);
      heat *= pulse;

      float crustTex = fbm3(p * 5.2 + warp * 0.5);
      vec3 crust = mix(vec3(0.016, 0.011, 0.010), vec3(0.042, 0.028, 0.025), crustTex);
      vec3 crimson = vec3(1.15, 0.10, 0.012);
      vec3 orange = vec3(2.25, 0.56, 0.04);
      vec3 whiteGold = vec3(3.15, 1.88, 0.52);
      col = mix(crust, crimson, smoothstep(0.10, 0.34, heat));
      col = mix(col, orange, smoothstep(0.38, 0.68, heat));
      col = mix(col, whiteGold, smoothstep(0.76, 1.02, heat));
      // Subtle specular glint on dark cooled basalt plate rims
      vec3 lavaN = normalize(vec3((warp - warp2) * 0.45, 1.0, (crustTex - 0.5) * 0.45));
      float crustSpec = pow(max(dot(reflect(-V, lavaN), vec3(0.0, 1.0, 0.0)), 0.0), 10.0) * (1.0 - smoothstep(0.08, 0.35, heat));
      col += vec3(0.14, 0.05, 0.02) * crustSpec;
    } else {
      // Animated dual-scroll surface normals for murky reflective dark river / crypt water
      vec2 flowA = p * 2.3 + vec2(u_time * 0.14, u_time * 0.09);
      vec2 flowB = p * 3.9 - vec2(u_time * 0.11, -u_time * 0.13);
      float eps = 0.07;
      float hC = fbm3(flowA) * 0.58 + fbm3(flowB) * 0.42;
      float hX = fbm3(flowA + vec2(eps, 0.0)) * 0.58 + fbm3(flowB + vec2(eps, 0.0)) * 0.42;
      float hZ = fbm3(flowA + vec2(0.0, eps)) * 0.58 + fbm3(flowB + vec2(0.0, eps)) * 0.42;
      vec3 N = normalize(vec3((hC - hX) * 3.9, 1.0, (hC - hZ) * 3.9));

      float ndv = max(dot(N, V), 0.0);
      float fres = 0.028 + 0.972 * pow(1.0 - ndv, 4.8);

      if (u_mode == 1) {
        // Blighted murky olive-emerald crypt water
        float w = fbm4(p * 1.2 + vec2(u_time * 0.08, u_time * 0.05));
        float vein = smoothstep(0.46, 0.88, fbm4(p * 2.2 - w * 1.2));
        float bubble = smoothstep(0.80, 0.93, n2(p * 5.2 + vec2(0.0, u_time * 0.9)));
        col = mix(vec3(0.008, 0.018, 0.015), vec3(0.036, 0.22, 0.14), vein * 0.65);
        col += vec3(0.20, 1.05, 0.58) * bubble * 0.50;
      } else {
        // Near-black murky peat-green-charcoal river water (D2R Ref 3!)
        float silt = fbm3(p * 1.15 + vec2(u_time * 0.05, u_time * 0.03));
        col = mix(vec3(0.008, 0.013, 0.012), vec3(0.015, 0.024, 0.022), silt);
        // Drastically restrained sky reflection (no pale foggy slate ice!)
        vec3 skyRef = u_ambientTop * vec3(0.55, 0.65, 0.72) * (0.45 + 0.55 * hC);
        col = mix(col, skyRef, fres * 0.11);
        // Crisp narrow cool-silver moonlight ripple glints
        vec3 Lmoon = normalize(vec3(-0.35, 0.78, -0.52));
        float moonGlint = specGGX(N, V, Lmoon, 0.075);
        col += vec3(0.24, 0.28, 0.30) * moonGlint * (0.045 + 0.095 * fres);
      }

      // Dynamic crisp narrow amber-silver fire/torch specular glints across ripples!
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
        float att = clamp(1.0 - d2 / r2, 0.0, 1.0);
        att = att * att / (1.0 + d2 * 0.11);
        float D = specGGX(N, V, L, 0.078);
        col += u_lightColInt[i].rgb * u_lightColInt[i].w * att * D * (0.14 + 0.34 * fres);
      }

      // Subtle broken swirling whitecap eddies around rocks & bridge piers
      float eddy = fbm3(p * 5.8 + vec2(u_time * 0.28, -u_time * 0.20));
      float foamCurl = fbm3(p * 9.5 - vec2(u_time * 0.22, u_time * 0.18) + eddy * 1.4);
      float foamWave = sin(v_shore * 18.0 - u_time * 2.5 + eddy * 6.4) * 0.5 + 0.5;
      float shoreMask = smoothstep(0.36, 0.92, v_shore) * smoothstep(0.56, 0.88, eddy * 0.55 + foamCurl * 0.35 + foamWave * 0.26);
      vec3 foamCol = u_mode == 1 ? vec3(0.09, 0.18, 0.13) : vec3(0.18, 0.20, 0.19);
      col = mix(col, foamCol, clamp(shoreMask * 0.38, 0.0, 0.40));
    }

    float dist = length(u_camPos - v_worldPos);
    float fogT = clamp((dist - u_fogStart) / max(u_fogEnd - u_fogStart, 1.0), 0.0, 1.0);
    col = mix(col, u_fogColor, fogT * fogT);
    fragColor = vec4(col, 1.0);
  }`;

  // Ground Decals, Waypoint Carved Runes, Blood Splatters, Burning Ground, Shockwaves, Portals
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
  uniform int u_style; // 0=aura, 1=blood, 2=beam, 3=telegraph, 4=portal, 5=ancient_waypoint, 6=contactAO, 7=shaft, 8=burning_scorch, 9=frost_patch, 10=shockwave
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
      float core = pow(clamp(1.0 - r * 1.35, 0.0, 1.0), 1.65) * 0.42;
      float outer = pow(clamp(1.0 - r, 0.0, 1.0), 1.55) * 0.72;
      fragColor = vec4(u_color, clamp(core + outer, 0.0, 0.96) * u_alpha);
      return;
    }
    if (u_style == 1) {
      // Glossy coagulated oxblood splatter (#4a0b09 core -> #2b0705 feathery dried edges + droplet scatter)
      vec2 sp = p * 2.6 + vec2(u_color.r * 19.3, u_color.b * 31.7);
      float w = fbm3(sp);
      float n = fbm3(sp * 1.8 + vec2(w, -w) * 1.6);
      float radial = clamp(1.0 - r, 0.0, 1.0);
      float pool = radial * 0.76 + (n - 0.36) * 0.68;
      float drops = smoothstep(0.73, 0.85, n2(sp * 4.2)) * smoothstep(0.99, 0.42, r) * 0.82;
      float fineDrops = smoothstep(0.80, 0.90, n2(sp * 7.8 + 4.3)) * smoothstep(0.98, 0.50, r) * 0.60;
      float poolMask = smoothstep(0.30, 0.50, pool) * smoothstep(1.0, 0.62, r);
      float mask = max(poolMask, max(drops, fineDrops));
      float core = smoothstep(0.44, 0.82, pool);
      // Linear-space coagulated oxblood so post-ACES sRGB lands in #4a0b09 core -> #2b0705 dried rim
      vec3 driedRim = u_color * 0.12;
      vec3 wetCore = u_color * 0.28;
      vec3 baseBlood = mix(driedRim, wetCore, core) * mix(0.68, 1.06, n);
      float glint = pow(smoothstep(0.64, 0.90, n), 1.6) * core * 0.36;
      baseBlood += vec3(0.14, 0.022, 0.018) * glint;
      fragColor = vec4(baseBlood, mask * u_alpha * mix(0.78, 1.0, core));
      return;
    }
    if (u_style == 11) {
      // Organic feathered dirt / mud / moss / ash ground decal strictly using u_color
      vec2 sp = p * 2.2 + vec2(u_color.r * 11.7, u_color.g * 23.1);
      float w = fbm3(sp);
      float n = fbm3(sp * 1.8 + vec2(w, -w) * 1.1);
      float mask = smoothstep(0.96, 0.22, r + (w - 0.48) * 0.48);
      vec3 col = pow(max(u_color, vec3(0.01)), vec3(1.6)) * mix(0.55, 1.05, n);
      fragColor = vec4(col, mask * u_alpha * 0.78);
      return;
    }
    if (u_style == 8) {
      // Scorch / burning ground patch: softened radial black soot char edges with feathered FBM streaks
      // fading smoothly to zero at outer edges, plus glowing fractured ember cracks near hot center.
      vec2 sp = p * 2.9 + vec2(7.3, 11.1);
      float w = fbm3(sp);
      float w2 = fbm3(sp * 2.3 + vec2(w, -w) * 1.4);
      float cracks = abs(fbm3(sp * 2.4 + vec2(w, -w) * 1.6) - 0.5) * 2.0;
      float edge = r + (w - 0.5) * 0.52 + (w2 - 0.5) * 0.28;
      float body = smoothstep(1.02, 0.32, edge);
      float sootCore = smoothstep(0.84, 0.22, edge);
      float streakN = fbm3(sp * 4.5 + vec2(3.7, 8.2));
      float streaks = smoothstep(0.54, 0.86, streakN) * smoothstep(1.14, 0.62, edge);
      float feather = 1.0 - smoothstep(0.88, 1.18, edge);
      float isHot = smoothstep(0.22, 0.65, u_color.r);
      float pulse = 0.72 + 0.28 * sin(u_time * 5.2 + w * 9.0);
      float emberMask = smoothstep(0.22, 0.03, cracks) * smoothstep(0.76, 0.14, r + (w - 0.5) * 0.28) * pulse * isHot;
      vec3 soot = mix(vec3(0.045, 0.038, 0.034), vec3(0.010, 0.008, 0.008), sootCore);
      soot = mix(soot, vec3(0.09, 0.075, 0.065), streaks * 0.42 * (1.0 - sootCore));
      vec3 hot = mix(vec3(1.4, 0.25, 0.02), vec3(3.0, 1.38, 0.22), smoothstep(0.45, 0.95, emberMask));
      vec3 col = mix(soot, hot, emberMask);
      float sootAlpha = clamp(body * (0.34 + 0.50 * sootCore) + streaks * 0.28, 0.0, 1.0) * feather;
      float a = clamp(sootAlpha + emberMask * 0.55 * feather, 0.0, 1.0) * u_alpha;
      fragColor = vec4(col, a);
      return;
    }
    if (u_style == 9) {
      // Translucent crystalline Frost Nova: delicate radial ice-shard veins + jagged hoarfrost cracks
      // (NO opaque milky-white disc fill — flagstones & enemies show cleanly through the frost!)
      float angJit = (fbm3(vec2(r * 3.6, 4.2)) - 0.5) * 0.55;
      float spokes = abs(sin((ang + angJit) * 6.0 + r * 2.6));
      float radialShard = (1.0 - smoothstep(0.035, 0.16, spokes))
        * smoothstep(0.95, 0.52, r) * smoothstep(0.05, 0.24, r);
      float rw = fbm3(p * 3.1 + vec2(2.3, 5.1));
      float crackNL = abs(fbm3(p * 4.4 + vec2(rw, -rw) * 1.6) - 0.5);
      float crack = (1.0 - smoothstep(0.008, 0.045, crackNL))
        * smoothstep(1.0, 0.25, r) * smoothstep(0.06, 0.20, r);
      float jag = 1.0 - smoothstep(0.0, 0.065, abs(r - 0.80 + (rw - 0.5) * 0.30));
      float shard = clamp(radialShard * 0.90 + crack * 0.85 + jag * 0.55, 0.0, 1.0);
      vec3 col = mix(vec3(0.18, 0.44, 0.72), vec3(0.85, 1.35, 1.75), shard);
      float a = (shard * 0.86 + jag * 0.42 + pow(max(1.0 - r, 0.0), 2.2) * 0.12);
      fragColor = vec4(col, clamp(a, 0.0, 1.0) * 0.34 * u_alpha);
      return;
    }
    if (u_style == 10) {
      // Expanding razor-crisp impact shockwave ring (zero cloudy inner fill)
      float ring = smoothstep(0.055, 0.0, abs(r - 0.84));
      float inner = smoothstep(0.84, 0.30, r) * 0.04;
      fragColor = vec4(u_color * 1.8, (ring + inner) * u_alpha);
      return;
    }
    if (u_style == 5) {
      // Delicate recessed warm-amber ancient stone waypoint runes (zero neon cyan sci-fi ring!)
      float wear = 0.65 + 0.35 * fbm3(p * 4.8 + vec2(3.1, 7.7));
      float pulse = 0.72 + 0.28 * sin(u_time * 1.55);
      float outerR = 1.0 - smoothstep(0.003, 0.018, abs(r - 0.78));
      float innerR = 1.0 - smoothstep(0.003, 0.015, abs(r - 0.51));
      float glyphs = smoothstep(0.68, 0.96, sin(ang * 12.0) * cos(ang * 4.0 - 0.45)) * (1.0 - smoothstep(0.012, 0.068, abs(r - 0.64)));
      float cross = pow(max(0.0, cos(ang * 4.0)), 18.0) * (1.0 - smoothstep(0.20, 0.50, r)) * smoothstep(0.10, 0.24, r);
      float energy = (outerR * 0.58 + innerR * 0.52 + glyphs * 0.85 + cross * 0.42) * wear * pulse;
      float edgeFade = 1.0 - smoothstep(0.78, 0.96, r);
      fragColor = vec4(u_color * (0.85 + energy * 0.55), clamp(energy * 0.60, 0.0, 0.65) * edgeFade * u_alpha);
      return;
    }
    if (u_style == 3) {
      // Incised boss ground telegraph blended naturally into stone/carpet (no flat pasted yellow disc!)
      float grain = fbm3(p * 5.2 + vec2(11.3, 4.7));
      float outerFade = 1.0 - smoothstep(0.82, 1.0, r);
      float outer = (1.0 - smoothstep(0.003, 0.028, abs(r - 0.88))) * (0.72 + 0.28 * grain);
      float inner = (1.0 - smoothstep(0.003, 0.014, abs(r - 0.68))) * (0.65 + 0.35 * grain);
      float fill = pow(1.0 - smoothstep(0.0, 0.90, r), 1.75) * (0.06 + 0.05 * grain);
      float tick = smoothstep(0.42, 0.92, sin(ang * 16.0 + u_time * 1.8)) * (1.0 - smoothstep(0.004, 0.042, abs(r - 0.78)));
      float glow = (outer * 0.72 + inner * 0.38 + tick * 0.48 + fill) * outerFade;
      fragColor = vec4(u_color * (0.95 + outer * 0.45), clamp(glow, 0.0, 0.82) * u_alpha);
      return;
    }
    if (u_style == 4) {
      float swirl = sin(r * 16.0 - u_time * 5.2 + ang * 3.0) * 0.5 + 0.5;
      float swirl2 = cos(r * 11.0 + u_time * 3.8 - ang * 2.0) * 0.5 + 0.5;
      float disc = 1.0 - smoothstep(0.68, 1.0, r);
      float core = 1.0 - smoothstep(0.0, 0.45, r);
      vec3 c = u_color * (0.75 + swirl * 1.1 + swirl2 * 0.6) + vec3(0.9, 0.97, 1.0) * core * 1.6;
      fragColor = vec4(c, disc * u_alpha);
      return;
    }
    // style == 0: refined subtle rune ring (active combat buffs / boss marker)
    float grain0 = 0.68 + 0.32 * fbm3(p * 4.6);
    float a1 = ang + u_time * 0.42;
    float outerRing = (1.0 - smoothstep(0.0025, 0.016, abs(r - 0.87))) * grain0;
    float midRing = (1.0 - smoothstep(0.0025, 0.012, abs(r - 0.66))) * grain0;
    float runes = smoothstep(0.66, 0.96, sin(a1 * 12.0) * cos(ang * 4.0)) * (1.0 - smoothstep(0.012, 0.065, abs(r - 0.77)));
    float softCore = (1.0 - smoothstep(0.0, 0.90, r)) * 0.045;
    float pulse = 0.84 + 0.16 * sin(u_time * 2.6);
    float intensity = (outerRing * 0.66 + midRing * 0.42 + runes * 0.55 + softCore) * pulse * (1.0 - smoothstep(0.84, 1.0, r));
    fragColor = vec4(u_color * (1.05 * intensity), clamp(intensity, 0.0, 0.76) * u_alpha);
  }`;

  const FX_VS = `#version 300 es
  layout(location = 0) in vec3 a_pos;
  layout(location = 1) in vec2 a_uv;
  layout(location = 2) in vec4 a_col;
  uniform mat4 u_vp;
  out vec2 v_uv;
  out vec4 v_col;
  void main() { v_uv = a_uv; v_col = a_col; gl_Position = u_vp * vec4(a_pos, 1.0); }`;

  // Studio-quality asymmetric turbulent flickering amber tongues + detached rising sparks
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
    float lean = sin(seed * 3.71) * 0.14;
    float sway = (lean * uv.y)
      + (sin(u_time * 6.8 + uv.y * 5.2 + seed * 11.0) * 0.14 + sin(u_time * 13.4 + uv.y * 9.8 + seed * 4.3) * 0.075) * pow(uv.y, 0.85);
    float width = mix(0.46, 0.08, pow(uv.y, 0.82));
    float side = 1.0 - abs(cx - sway) / max(width, 0.03);

    vec2 q = vec2((cx - sway) * 3.8 + seed * 2.3, uv.y * 2.6 - u_time * 4.1);
    float w1 = fbm4(q);
    float w2 = fbm4(q * 1.75 + vec2(w1 * 1.40, -u_time * 2.1));
    float n = fbm4(vec2((cx - sway) * 5.4 + (w2 - 0.5) * 1.65 + seed * 3.1, uv.y * 4.6 - u_time * 5.9));
    // Break up smooth symmetrical cone silhouette with curling side tongues
    float lick = (fbm3(vec2(uv.x * 6.0 + seed, uv.y * 3.2 - u_time * 4.8)) - 0.48) * 0.45 * uv.y;

    float shape = side + (n - 0.46) * 1.15 + lick - uv.y * 0.34;
    float alpha = smoothstep(0.10, 0.52, shape) * smoothstep(0.0, 0.10, uv.y) * (1.0 - smoothstep(0.42, 1.0, uv.y));

    // Crisp detached rising ember flecks
    float sparkGrid = n2(vec2((cx - sway) * 28.0 + seed * 1.7, uv.y * 22.0 - u_time * 9.4));
    float spark = smoothstep(0.925, 0.98, sparkGrid) * smoothstep(0.14, 0.95, uv.y) * (1.0 - smoothstep(0.08, 0.48, abs(cx - sway)));

    if (alpha < 0.02 && spark < 0.02) discard;

    vec3 crimson = vec3(0.82, 0.08, 0.008);
    vec3 orange = vec3(2.25, 0.56, 0.04);
    vec3 coreWhite = vec3(3.35, 2.20, 0.72);
    vec3 col = mix(crimson, orange, smoothstep(0.14, 0.56, shape));
    col = mix(col, coreWhite, smoothstep(0.66, 1.04, shape) * (1.0 - uv.y * 0.58));
    col += vec3(3.8, 1.75, 0.38) * spark;

    float outA = clamp(alpha * 0.90 + spark * 0.90, 0.0, 1.0);
    fragColor = vec4(col * v_col.rgb, outA);
  }`;

  // Dark soot curling backlit smoke wisps (zero milky tan puffs!)
  const SMOKE_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  in vec4 v_col;
  uniform float u_time;
  out vec4 fragColor;
  ${GLSL_NOISE}
  void main() {
    vec2 p = (v_uv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float w = fbm3(p * 1.55 + vec2(u_time * 0.16, -u_time * 0.28));
    float swirl = fbm3(p * 2.3 + vec2(w, -w) * 0.95 - vec2(0.0, u_time * 0.22));
    float puff = 1.0 - smoothstep(0.20, 1.0, r + (swirl - 0.5) * 0.70);
    if (puff < 0.02) discard;
    vec3 underLit = vec3(0.46, 0.16, 0.04) * v_col.rgb;
    vec3 topCool = vec3(0.030, 0.030, 0.036);
    float underMask = (1.0 - smoothstep(-0.82, 0.45, p.y)) * (0.28 + swirl * 0.52);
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
    float falloff = pow(1.0 - d2, 1.85);
    fragColor = vec4(v_col.rgb * falloff, v_col.a * falloff);
  }`;

  const RIBBON_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  in vec4 v_col;
  out vec4 fragColor;
  void main() {
    float across = sin(clamp(v_uv.y, 0.0, 1.0) * 3.14159265);
    // Razor-thin central body with a crisp glint spine and soft feathered edges (never a solid blown-out sheet)
    float core = pow(across, 1.12);
    float spine = pow(across, 5.0);
    fragColor = vec4(v_col.rgb * (0.55 + core * 0.90 + spine * 0.40), v_col.a * core);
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
    float knee = 0.28;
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
  uniform vec3 u_bloomWeights;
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
    float ca = 0.0010 * r2;
    vec3 hdr = vec3(
      texture(u_scene, v_uv + dir * ca).r,
      texture(u_scene, v_uv).g,
      texture(u_scene, v_uv - dir * ca).b
    );

    vec3 bHalf = texture(u_bloom0, v_uv).rgb;
    vec3 bQtr  = texture(u_bloom1, v_uv).rgb;
    vec3 bEth  = texture(u_bloom2, v_uv).rgb;
    vec3 bloom = bHalf * u_bloomWeights.x + bQtr * u_bloomWeights.y + bEth * u_bloomWeights.z;

    vec3 col = (hdr + bloom * u_bloomStrength) * u_exposure;
    col = aces(col);

    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col *= mix(u_shadowTint, u_highlightTint, smoothstep(0.14, 0.78, lum));
    if (u_crushBlacks > 0.01) col = mix(col, smoothstep(0.022, 1.0, col), u_crushBlacks);

    float vig = 1.0 - smoothstep(0.30, 0.88, r2 * 2.15);
    col *= mix(0.60, 1.0, vig);

    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
    float n = grainHash(gl_FragCoord.xy + vec2(fract(u_time) * 37.0, fract(u_time * 1.3) * 19.0)) - 0.5;
    col = clamp(col + vec3(n * mix(0.020, 0.005, smoothstep(0.0, 0.70, lum))), 0.0, 1.0);
    fragColor = vec4(col, 1.0);
  }`;

  // --------------------------------------------------------------------------
  // Shader Compilation Helper
  // --------------------------------------------------------------------------
  function compileShader(glCtx, type, src) {
    const sh = glCtx.createShader(type);
    glCtx.shaderSource(sh, src);
    glCtx.compileShader(sh);
    if (!glCtx.getShaderParameter(sh, glCtx.COMPILE_STATUS)) {
      console.error('[SOA Shader Error]', glCtx.getShaderInfoLog(sh), '\n', src);
      glCtx.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createProgram(glCtx, vsSrc, fsSrc) {
    const vs = compileShader(glCtx, glCtx.VERTEX_SHADER, vsSrc);
    const fs = compileShader(glCtx, glCtx.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = glCtx.createProgram();
    glCtx.attachShader(prog, vs);
    glCtx.attachShader(prog, fs);
    glCtx.linkProgram(prog);
    glCtx.deleteShader(vs);
    glCtx.deleteShader(fs);
    if (!glCtx.getProgramParameter(prog, glCtx.LINK_STATUS)) {
      console.error('[SOA Link Error]', glCtx.getProgramInfoLog(prog));
      glCtx.deleteProgram(prog);
      return null;
    }
    const uniforms = Object.create(null);
    const count = glCtx.getProgramParameter(prog, glCtx.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = glCtx.getActiveUniform(prog, i);
      if (!info) continue;
      const cleanName = info.name.replace(/\[0\]$/, '');
      uniforms[cleanName] = glCtx.getUniformLocation(prog, info.name);
      if (info.name.endsWith('[0]')) uniforms[info.name] = uniforms[cleanName];
    }
    return { prog, u: uniforms };
  }

  // --------------------------------------------------------------------------
  // Color & Safe Asset Resolution Helpers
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
    fire: [2.1, 0.58, 0.08], ice: [0.35, 1.35, 2.1], frost: [0.35, 1.35, 2.1],
    cold: [0.35, 1.35, 2.1], lightning: [0.55, 1.2, 2.5], poison: [0.25, 1.9, 0.45],
    arcane: [1.35, 0.45, 2.4], shadow: [0.95, 0.30, 1.85], holy: [1.95, 1.55, 0.55]
  };

  let texKeySet = new Set();
  let lastTexCount = -1;
  const localMeshes = Object.create(null);

  function refreshTexSet() {
    if (!SOA.Textures || !SOA.Textures.list) return;
    const list = SOA.Textures.list();
    if (list.length !== lastTexCount) {
      texKeySet = new Set(list);
      lastTexCount = list.length;
    }
  }

  function hasTex(name) {
    if (!name || !SOA.Textures) return false;
    if (typeof SOA.Textures.has === 'function') return SOA.Textures.has(name);
    refreshTexSet();
    return texKeySet.has(name);
  }

  function getTex(name, fallback) {
    if (!SOA.Textures) return null;
    if (name && hasTex(name)) return SOA.Textures.get(name);
    if (Array.isArray(fallback)) {
      for (let i = 0; i < fallback.length; i++) {
        if (hasTex(fallback[i])) return SOA.Textures.get(fallback[i]);
      }
    } else if (fallback && hasTex(fallback)) {
      return SOA.Textures.get(fallback);
    }
    return SOA.Textures.get('white');
  }

  function hasMesh(name) {
    if (!name) return false;
    if (localMeshes[name]) return true;
    return !!(SOA.Meshes && typeof SOA.Meshes.has === 'function' && SOA.Meshes.has(name));
  }

  function getMesh(name, fallback) {
    if (name && localMeshes[name]) return localMeshes[name];
    if (name && SOA.Meshes && SOA.Meshes.has && SOA.Meshes.has(name)) return SOA.Meshes.get(name);
    if (Array.isArray(fallback)) {
      for (let i = 0; i < fallback.length; i++) {
        const f = fallback[i];
        if (localMeshes[f]) return localMeshes[f];
        if (SOA.Meshes && SOA.Meshes.has && SOA.Meshes.has(f)) return SOA.Meshes.get(f);
      }
    } else if (fallback) {
      if (localMeshes[fallback]) return localMeshes[fallback];
      if (SOA.Meshes && SOA.Meshes.has && SOA.Meshes.has(fallback)) return SOA.Meshes.get(fallback);
    }
    return SOA.Meshes ? SOA.Meshes.get('cube') : null;
  }

  function getWeaponMeshName(sub) {
    return ({ sword: 'weapon_sword', greatsword: 'weapon_greatsword', axe: 'weapon_axe', hammer: 'weapon_hammer', bow: 'weapon_bow', crossbow: 'weapon_crossbow', staff: 'weapon_staff', wand: 'weapon_wand' })[sub] || 'weapon_sword';
  }
  function getOffhandMeshName(sub) {
    return ({ shield: 'offhand_shield', tower_shield: 'offhand_tower_shield', quiver: 'offhand_quiver', focus: 'offhand_focus' })[sub] || null;
  }
  function getHelmMeshName(sub) {
    return ({ helm_knight: 'helm_knight', helm_horned: 'helm_horned', helm_hood: 'helm_hood', helm_crown: 'helm_crown', helm_wizard: 'helm_wizard', helm_circlet: 'helm_circlet', helm_greathelm: 'helm_greathelm', greathelm: 'helm_greathelm', knight: 'helm_knight', hood: 'helm_hood', crown: 'helm_crown', wizard: 'helm_wizard', circlet: 'helm_circlet', horned: 'helm_horned' })[sub] || null;
  }
  function helmMeshForItem(item) {
    if (!item) return null;
    const vv = item.visualVariant;
    if (vv && hasMesh(vv)) return vv;
    return getHelmMeshName(item.subtype);
  }
  function drawHelmByMesh(hm, tint, statusBase, fallbackTint) {
    if (!hm || !hasMesh(hm)) return false;
    const t = tint || fallbackTint;
    if (hm === 'helm_circlet') {
      msDraw('helm_circlet', 'gold_filigree', ['gold_trim'], t || [0.76, 0.56, 0.20], { ...statusBase, metallic: 0.94, roughness: 0.22 });
    } else if (hm === 'helm_hood') {
      msDraw('helm_hood', 'cloth_emerald_silk', ['cloth_ranger_cloak', 'cloth'], t, { ...statusBase, roughness: 0.86, metallic: 0.02 });
    } else if (hm === 'helm_wizard') {
      msDraw('helm_wizard', 'cloth_ranger_cloak', ['cloth'], t || [0.14, 0.12, 0.20], { ...statusBase, roughness: 0.86 });
    } else if (hm === 'helm_crown') {
      msDraw('helm_crown', 'gold_filigree', ['gold_trim'], t || [0.88, 0.64, 0.18], { ...statusBase, metallic: 0.94, roughness: 0.22 });
    } else {
      msDraw(hm, 'steel_burnished', ['iron_forged', 'metal_dark'], t, { ...statusBase, metallic: 0.90, roughness: 0.28 });
    }
    return true;
  }
  function armorMeshForItem(item) {
    if (!item) return null;
    const vv = item.visualVariant;
    if (vv && hasMesh(vv)) return vv;
    const sub = item.subtype;
    const mapped = ({ plate: 'torso_plate_heavy', plate_heavy: 'torso_plate_heavy', heavy_plate: 'torso_plate_heavy', torso_plate_heavy: 'torso_plate_heavy', chainmail: 'torso_chainmail', mail: 'torso_chainmail', torso_chainmail: 'torso_chainmail', leather: 'torso_leather_ranger', leather_ranger: 'torso_leather_ranger', ranger: 'torso_leather_ranger', torso_leather_ranger: 'torso_leather_ranger', robe: 'torso_robe_arcane', robe_arcane: 'torso_robe_arcane', arcane_robe: 'torso_robe_arcane', torso_robe_arcane: 'torso_robe_arcane', cloth: 'torso_robe_arcane' })[sub] || null;
    return (mapped && hasMesh(mapped)) ? mapped : null;
  }
  function drawArmorVariantMesh(meshName, tintSteel, tintLeather, tintRobe, statusBase) {
    if (meshName === 'torso_chainmail') {
      msDraw(meshName, 'iron_forged', ['metal_dark', 'steel_burnished'], tintSteel, { ...statusBase, doubleSided: true, metallic: 0.82, roughness: 0.44 });
      return true;
    }
    if (meshName === 'torso_leather_ranger') {
      msDraw(meshName, 'leather_weathered', ['cloth'], tintLeather, { ...statusBase, doubleSided: true, roughness: 0.80, metallic: 0.05 });
      return true;
    }
    if (meshName === 'torso_robe_arcane') {
      msDraw(meshName, 'cloth_emerald_silk', ['cloth'], tintRobe, { ...statusBase, doubleSided: true, roughness: 0.52, metallic: 0.10 });
      return true;
    }
    msDraw(meshName, 'steel_burnished', ['iron_forged', 'metal_dark'], tintSteel, { ...statusBase, doubleSided: true, metallic: 0.88, roughness: 0.30 });
    return true;
  }

  // --------------------------------------------------------------------------
  // Hierarchical 4x4 Matrix Stack (zero per-frame allocations!)
  // --------------------------------------------------------------------------
  const matI = M.mat4Create();
  const matTmp = M.mat4Create(), matTmp2 = M.mat4Create(), matTmp3 = M.mat4Create();
  const matJoint = M.mat4Create(), matSub = M.mat4Create(), matChar = M.mat4Create();
  const MAT_STACK_MAX = 16;
  const matStack = [];
  for (let i = 0; i < MAT_STACK_MAX; i++) matStack.push(M.mat4Create());
  let matSP = 0;

  function msReset(baseMat) {
    matSP = 0;
    matStack[0].set(baseMat);
  }
  function msPush() {
    if (matSP < MAT_STACK_MAX - 1) {
      matStack[matSP + 1].set(matStack[matSP]);
      matSP++;
    }
  }
  function msPop() {
    if (matSP > 0) matSP--;
  }
  function msTop() {
    return matStack[matSP];
  }
  function msMulTRS(tx, ty, tz, rx, ry, rz, sx, sy, sz) {
    M.mat4TRS(matSub, tx || 0, ty || 0, tz || 0, rx || 0, ry || 0, rz || 0, sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    M.mat4Multiply(matTmp3, matStack[matSP], matSub);
    matStack[matSP].set(matTmp3);
  }
  function msDraw(mesh, texKey, texFallback, tint, opts) {
    drawPBRMesh(mesh, matStack[matSP], texKey, tint, opts, texFallback);
  }

  // --------------------------------------------------------------------------
  // Bespoke Local Anatomical Hero & Campfire Diorama Meshes (built once at init)
  // --------------------------------------------------------------------------
  function buildLocalMeshes(glCtx) {
    const GB = SOA.Meshes && SOA.Meshes.GeomBuilder;
    if (!GB) return;
    const up = (name, b) => { localMeshes[name] = SOA.Meshes.upload(glCtx, b.build()); };

    // Smooth realistic male torso (hip y=-0.16 -> chest -> shoulder y=+0.34)
    {
      const g = new GB();
      g.addLoft([
        { y: -0.18, rx: 0.168, rz: 0.118 },
        { y: -0.06, rx: 0.156, rz: 0.112 },
        { y:  0.08, rx: 0.182, rz: 0.128 },
        { y:  0.22, rx: 0.226, rz: 0.138, mod: (a) => 1.0 + Math.sin(a) * 0.08 },
        { y:  0.32, rx: 0.202, rz: 0.118 },
        { y:  0.37, rx: 0.095, rz: 0.088 }
      ], 18, 1);
      // Slight sculpted chest keel for cuirass
      g.addRotBox(0, 0.15, 0.124, 0.09, 0.25, 0.048, -0.08, 0, 0, 1, 0.45, 0.35);
      up('hero_torso_male', g);
    }

    // Athletic female pelvis/hips + sculpted waist/bodice (Sorceress proportions!)
    {
      const g = new GB();
      g.addLoft([
        { y: -0.12, rx: 0.168, rz: 0.118 },
        { y:  0.00, rx: 0.148, rz: 0.102 },
        { y:  0.08, rx: 0.122, rz: 0.088 }
      ], 16, 1);
      up('hero_pelvis_fem', g);

      // Open-neckline emerald silk bodice: stops cleanly at the upper bust/décolletage (no dark funnel swallowing collarbones!)
      const gB = new GB();
      const angOffF = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      gB.addLoft([
        { y: 0.11, rx: 0.116, rz: 0.086 },
        { y: 0.18, rx: 0.146, rz: 0.106 },
        { y: 0.25, rx: 0.172, rz: 0.128, mod: (a) => {
          const d = angOffF(a);
          const twin = Math.exp(-Math.pow(Math.abs(d) - 0.42, 2) * 14.0) * 0.22;
          const valley = Math.exp(-d * d * 40.0) * 0.06;
          return 1.0 + twin - valley;
        }},
        { y: 0.305, rx: 0.166, rz: 0.112, mod: (a) => {
          // Graceful dipped sweetheart/V-cut neckline opening in front (+Z)
          const d = angOffF(a);
          const neckCut = Math.exp(-d * d * 6.0) * 0.08;
          return 1.0 - neckCut;
        }}
      ], 24, 1, { capBot: true, capTop: true });
      // Crisp crisscross emerald bodice straps rising softly toward shoulders without forming a funnel
      for (const s of [-1, 1]) {
        gB.addTube([
          [s * 0.045, 0.255, 0.132, 0.011],
          [s * 0.102, 0.305, 0.112, 0.010],
          [s * 0.148, 0.360, 0.064, 0.009]
        ], 5, true, true);
      }
      up('hero_torso_fem', gB);

      // Bare sculpted upper chest, collarbones & slender neck base exposed cleanly above the open emerald bodice
      const gClav = new GB();
      gClav.addLoft([
        { y: 0.25, rx: 0.154, rz: 0.104 },
        { y: 0.32, rx: 0.168, rz: 0.102, mod: (a) => 1.0 + Math.pow(Math.max(0, Math.sin(a)), 2) * 0.04 },
        { y: 0.38, rx: 0.170, rz: 0.094 },
        { y: 0.43, rx: 0.072, rz: 0.066 },
        { y: 0.48, rx: 0.056, rz: 0.054 }
      ], 22, 1, { capBot: true, capTop: true });
      up('hero_clavicle_skin', gClav);

      // Bare sculpted midriff segment between belt & emerald bodice
      const gM = new GB();
      gM.addLoft([
        { y: -0.02, rx: 0.138, rz: 0.098 },
        { y:  0.05, rx: 0.112, rz: 0.082 },
        { y:  0.13, rx: 0.124, rz: 0.090 }
      ], 18, 1, { capBot: true, capTop: true });
      up('hero_midriff', gM);
    }

    // Male pelvis / tassets hip block
    {
      const g = new GB();
      g.addLoft([
        { y: -0.14, rx: 0.172, rz: 0.122 },
        { y: -0.02, rx: 0.168, rz: 0.118 },
        { y:  0.05, rx: 0.154, rz: 0.110 }
      ], 16, 1);
      up('hero_pelvis_male', g);
    }

    // Wide Egyptian/Zann-Esu chased-gold pectoral collar seated cleanly over bare collarbones (Screenshot 1!)
    {
      const g = new GB();
      if (typeof g.addCurvedShell === 'function') {
        g.addCurvedShell(10, 28, (u, v) => {
          const a = u * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const frontDip = Math.pow(Math.max(0, sa), 1.8) * 0.044;
          const backDip = Math.pow(Math.max(0, -sa), 2.0) * 0.020;
          const shSpread = Math.abs(ca) * 0.020;
          const rx = 0.074 + v * (0.126 + shSpread);
          const rz = 0.070 + v * (0.076 + frontDip * 0.42);
          const tierWave = Math.sin(v * Math.PI * 3.0) * 0.0045;
          const rayRidge = Math.cos(a * 20.0) * 0.0045 * (0.3 + v * 0.7);
          const y = 0.448 - Math.pow(v, 0.82) * (0.106 + frontDip + backDip) + tierWave + rayRidge;
          return [ca * rx, y, sa * rz];
        }, 0.011, 1.0, false);
      } else {
        g.addLoft([
          { y: 0.32, rx: 0.200, rz: 0.142 },
          { y: 0.36, rx: 0.164, rz: 0.120 },
          { y: 0.41, rx: 0.092, rz: 0.084 },
          { y: 0.45, rx: 0.074, rz: 0.070 }
        ], 22, 1);
      }
      // Raised radiating chased-gold sun-ribs & outer bezel teardrop studs
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const drop = Math.pow(Math.max(0, sa), 1.8) * 0.044 + Math.pow(Math.max(0, -sa), 2.0) * 0.020;
        g.addRotBox(ca * 0.152, 0.382 - drop * 0.6, sa * 0.114, 0.013, 0.082, 0.013, sa * 0.56, -a, ca * 0.56, 1);
        g.addSphere(ca * (0.204 + Math.abs(ca) * 0.018), 0.338 - drop, sa * (0.146 + Math.pow(Math.max(0, sa), 1.8) * 0.018), 0.011, 0.016, 0.010, 6, 4);
      }
      // Snug beaded gold neck choker ring
      g.addTorus(0, 0.446, 0, 0.074, 0.011, 20, 6);
      up('hero_pectoral_collar', g);
    }

    // Flowing emerald silk front tabard + side hip panels (Screenshot 1!)
    {
      const g = new GB();
      // Front ornate tabard strip
      g.addRotBox(0, -0.25, 0.128, 0.145, 0.48, 0.022, -0.05, 0, 0, 1, 1.0, 1.0);
      // Back drape panel
      g.addRotBox(0, -0.24, -0.125, 0.195, 0.46, 0.022, 0.08, 0, 0, 1, 1.15, 1.0);
      // Side hip flaps
      for (const s of [-1, 1]) {
        g.addRotBox(s * 0.165, -0.16, -0.01, 0.026, 0.30, 0.16, 0, 0, s * -0.16, 1, 1.0, 1.0);
      }
      up('hero_sorc_skirt', g);
    }

    // Sleek athletic thighs, shins, boots, upper arms, forearms, hands, neck
    {
      const gTM = new GB();
      gTM.addLoft([
        { y: -0.45, rx: 0.064, rz: 0.066 },
        { y: -0.28, rx: 0.078, rz: 0.082 },
        { y: -0.12, rx: 0.092, rz: 0.095 },
        { y:  0.00, rx: 0.096, rz: 0.096 }
      ], 14, 1);
      up('hero_thigh', gTM);

      const gTF = new GB();
      gTF.addLoft([
        { y: -0.44, rx: 0.052, rz: 0.055 },
        { y: -0.27, rx: 0.066, rz: 0.070 },
        { y: -0.10, rx: 0.082, rz: 0.086 },
        { y:  0.00, rx: 0.084, rz: 0.084 }
      ], 14, 1);
      up('hero_thigh_fem', gTF);

      const gSh = new GB();
      gSh.addLoft([
        { y: -0.43, rx: 0.044, rz: 0.048 },
        { y: -0.28, rx: 0.056, rz: 0.062 },
        { y: -0.14, rx: 0.068, rz: 0.074 },
        { y:  0.00, rx: 0.062, rz: 0.064 }
      ], 14, 1);
      up('hero_shin', gSh);

      const gBt = new GB();
      gBt.addLoft([
        { y: -0.09, rx: 0.054, rz: 0.118, oz: 0.052 },
        { y: -0.03, rx: 0.052, rz: 0.102, oz: 0.042 },
        { y:  0.04, rx: 0.049, rz: 0.058, oz: 0.004 }
      ], 12, 1);
      up('hero_boot', gBt);

      const gUA = new GB();
      gUA.addLoft([
        { y: -0.29, rx: 0.044, rz: 0.046 },
        { y: -0.17, rx: 0.054, rz: 0.056 },
        { y: -0.06, rx: 0.062, rz: 0.064 },
        { y:  0.00, rx: 0.060, rz: 0.060 }
      ], 12, 1);
      up('hero_upper_arm', gUA);

      const gFA = new GB();
      gFA.addLoft([
        { y: -0.27, rx: 0.034, rz: 0.036 },
        { y: -0.14, rx: 0.044, rz: 0.046 },
        { y:  0.00, rx: 0.048, rz: 0.048 }
      ], 12, 1);
      up('hero_forearm', gFA);

      const gH = new GB();
      gH.addSphere(0, -0.032, 0.006, 0.036, 0.046, 0.034, 10, 8);
      up('hero_hand', gH);

      const gN = new GB();
      gN.addLoft([
        { y: 0.00, rx: 0.072, rz: 0.068 },
        { y: 0.06, rx: 0.056, rz: 0.056 },
        { y: 0.12, rx: 0.054, rz: 0.054 }
      ], 12, 1);
      up('hero_neck', gN);
    }

    // Realistic 1:7.5 sculpted human head with deep orbital eye-socket cavities & overhanging brow ridge
    // Catches natural warm firelight chiaroscuro with ZERO pinpoint black dot eyes!
    {
      const g = new GB();
      const frontH = (a) => Math.max(0, Math.sin(a));
      const angOffH = (a) => {
        let d = a - Math.PI * 0.5;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      const eyePitH = (a) => {
        const d = angOffH(a);
        return Math.exp(-Math.pow(Math.abs(d) - 0.36, 2) * 30.0);
      };
      g.addLoft([
        { y: -0.115, rx: 0.028, rz: 0.036, oz: 0.056 },
        { y: -0.094, rx: 0.058, rz: 0.070, oz: 0.036, mod: (a) => 1 + Math.pow(frontH(a), 3) * 0.12 + Math.pow(Math.abs(Math.cos(a)), 3) * 0.07 },
        { y: -0.064, rx: 0.078, rz: 0.092, oz: 0.020, mod: (a) => 1 + Math.exp(-Math.pow(angOffH(a), 2) * 24) * 0.09 },
        { y: -0.034, rx: 0.086, rz: 0.100, oz: 0.012, mod: (a) => 1 - Math.exp(-Math.pow(angOffH(a), 2) * 38) * 0.04 + Math.abs(Math.cos(a)) * 0.06 },
        { y: -0.010, rx: 0.094, rz: 0.108, oz: 0.008, mod: (a) => 1 + Math.pow(Math.abs(Math.cos(a)), 2) * 0.09 - eyePitH(a) * 0.10 }, // high cheekbones
        { y:  0.014, rx: 0.095, rz: 0.110, oz: 0.004, mod: (a) => 1 - eyePitH(a) * 0.25 + Math.exp(-Math.pow(angOffH(a), 2) * 44) * 0.05 }, // deep orbital eye sockets
        { y:  0.038, rx: 0.098, rz: 0.116, oz: 0.003, mod: (a) => 1 + Math.pow(frontH(a), 3) * 0.14 - eyePitH(a) * 0.06 }, // pronounced overhanging brow ridge
        { y:  0.068, rx: 0.094, rz: 0.112, oz: -0.003 },
        { y:  0.108, rx: 0.082, rz: 0.098, oz: -0.008 },
        { y:  0.142, rx: 0.042, rz: 0.048, oz: -0.010 }
      ], 26, 1, { capBot: true, capTop: true });
      // Curved sculpted orbital brow arches & straight nose bridge facing +Z (zero black dot eyes!)
      for (const s of [-1, 1]) {
        g.addTube([
          [s * 0.010, 0.038, 0.114, 0.0085],
          [s * 0.035, 0.043, 0.115, 0.0080],
          [s * 0.060, 0.036, 0.099, 0.0065]
        ], 5, true, true);
        // Subtle recessed eyelid fold inside socket to deepen orbital shadow
        g.addTube([
          [s * 0.018, 0.022, 0.098, 0.0045],
          [s * 0.034, 0.026, 0.101, 0.0045],
          [s * 0.048, 0.021, 0.092, 0.0040]
        ], 4, true, true);
      }
      g.addTube([
        [0,  0.035, 0.108, 0.010],
        [0,  0.008, 0.122, 0.011],
        [0, -0.016, 0.130, 0.0105],
        [0, -0.022, 0.118, 0.0085]
      ], 6, true, true);
      g.addTube([
        [-0.022, -0.056, 0.104, 0.005],
        [ 0.0,   -0.054, 0.113, 0.0065],
        [ 0.022, -0.056, 0.104, 0.005]
      ], 4, true, true);
      up('hero_head_sculpt', g);
    }

    // Sleek dark hair styles matching Screenshot 1 (Sorceress long sleek, Ranger swept back, Paladin short)
    {
      const gLong = new GB();
      gLong.addLoft([
        { y: -0.22, rx: 0.135, rz: 0.092, oz: -0.075 },
        { y: -0.06, rx: 0.122, rz: 0.114, oz: -0.032 },
        { y:  0.06, rx: 0.114, rz: 0.118, oz: -0.012 },
        { y:  0.13, rx: 0.098, rz: 0.106, oz: -0.010 },
        { y:  0.16, rx: 0.042, rz: 0.046, oz: -0.010 }
      ], 16, 1);
      for (const s of [-1, 1]) {
        gLong.addRotBox(s * 0.095, -0.04, 0.028, 0.042, 0.24, 0.065, 0.05, 0, s * -0.10, 1);
      }
      up('hero_hair_long', gLong);

      const gRang = new GB();
      gRang.addLoft([
        { y: -0.14, rx: 0.116, rz: 0.108, oz: -0.042 },
        { y: -0.02, rx: 0.112, rz: 0.118, oz: -0.024 },
        { y:  0.08, rx: 0.110, rz: 0.120, oz: -0.012 },
        { y:  0.15, rx: 0.062, rz: 0.070, oz: -0.014 }
      ], 16, 1);
      for (const s of [-1, 1]) {
        gRang.addRotBox(s * 0.092, -0.01, 0.022, 0.038, 0.18, 0.078, 0.12, 0, s * -0.14, 1);
      }
      up('hero_hair_ranger', gRang);

      const gShort = new GB();
      gShort.addLoft([
        { y: 0.01, rx: 0.105, rz: 0.112, oz: -0.014 },
        { y: 0.09, rx: 0.108, rz: 0.114, oz: -0.010 },
        { y: 0.14, rx: 0.086, rz: 0.092, oz: -0.010 },
        { y: 0.16, rx: 0.036, rz: 0.038, oz: -0.008 }
      ], 14, 1);
      up('hero_hair_short', gShort);
    }

    // Golden Sorceress circlet tiara (Screenshot 1)
    {
      const g = new GB();
      g.addTorus(0, 0.0, 0.0, 0.108, 0.011, 24, 6);
      // Gem medallion at forehead (+Z)
      g.addSphere(0, -0.015, 0.116, 0.016, 0.022, 0.014, 8, 6);
      up('hero_circlet', g);
    }

    // Sleek fluted Gothic plate pauldron (proportional, NOT bowling balls!)
    {
      const g = new GB();
      g.addLoft([
        { y: -0.10, rx: 0.115, rz: 0.118 },
        { y: -0.02, rx: 0.128, rz: 0.128 },
        { y:  0.05, rx: 0.112, rz: 0.114 },
        { y:  0.09, rx: 0.058, rz: 0.064 }
      ], 14, 1);
      g.addRotBox(0.032, -0.075, 0, 0.16, 0.032, 0.18, 0, 0, 0.28, 1);
      g.addRotBox(-0.045, 0.075, 0, 0.032, 0.09, 0.16, 0, 0, 0.22, 1);
      up('hero_pauldron_sleek', g);
    }

    // Ranger fur shoulder mantle (Screenshot 1!)
    {
      const g = new GB();
      g.addLoft([
        { y: -0.08, rx: 0.285, rz: 0.185, mod: (a) => 1.0 + Math.sin(a * 11.0) * 0.08 },
        { y:  0.02, rx: 0.265, rz: 0.172, mod: (a) => 1.0 + Math.cos(a * 9.0) * 0.06 },
        { y:  0.09, rx: 0.165, rz: 0.132 }
      ], 18, 1);
      up('hero_wolf_mantle', g);
    }

    // Gnarled twin-helical twisted wood staff cradling glowing violet orb (grip at 0,0,0; -0.92..+0.92; orb at +0.86)
    {
      const g = new GB();
      const ptsA = [], ptsB = [];
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        const y = -0.92 + t * 1.84;
        const ang = t * Math.PI * 5.2;
        const spread = t > 0.78 ? 0.024 + (t - 0.78) * 0.36 : 0.013 + Math.sin(t * Math.PI) * 0.011;
        const r = t > 0.85 ? 0.017 : 0.023 - t * 0.004;
        ptsA.push([Math.cos(ang) * spread, y, Math.sin(ang) * spread, r]);
        ptsB.push([Math.cos(ang + Math.PI) * spread, y, Math.sin(ang + Math.PI) * spread, r * 0.92]);
      }
      g.addTube(ptsA, 6);
      g.addTube(ptsB, 6);
      // Curved top crown prong cradling orb at (0, +0.86, 0)
      g.addTube([
        [-0.07, 0.72, 0, 0.019],
        [-0.10, 0.86, 0.02, 0.015],
        [-0.02, 0.98, 0.01, 0.011],
        [0.07, 0.93, -0.02, 0.010]
      ], 6);
      up('hero_twisted_staff', g);
    }

    // Sleek sculpted heater shield & recurve bow
    {
      const gS = new GB();
      gS.addBox(0, 0.14, 0, 0.44, 0.38, 0.042, 1, 1.0, 1.0);
      gS.addBox(0, -0.18, 0, 0.34, 0.28, 0.038, 1, 1.28, 1.0);
      gS.addSphere(0, 0.06, 0.028, 0.09, 0.09, 0.042, 10, 6);
      up('hero_kite_shield', gS);

      const gB = new GB();
      // Left-hand riser grip at (0,0,0), limbs ±Y (-0.68..+0.68) sweeping toward -Z, string at z = -0.22
      gB.addTube([
        [0, -0.68, -0.22, 0.015],
        [0, -0.50, -0.05, 0.022],
        [0, -0.22,  0.03, 0.028],
        [0,  0.00,  0.00, 0.030],
        [0,  0.22,  0.03, 0.028],
        [0,  0.50, -0.05, 0.022],
        [0,  0.68, -0.22, 0.015]
      ], 6);
      gB.addTube([[0, -0.67, -0.22, 0.006], [0, 0.67, -0.22, 0.006]], 4);
      up('hero_recurve_bow', gB);
    }

    // Segmented dynamic cape panels (upper + lower)
    {
      const makeSheet = (w0, w1, h, zBend) => {
        const g = new GB();
        const cols = 10, rows = 5;
        const base = g.vertCount();
        for (let j = 0; j <= rows; j++) {
          const v = j / rows;
          const y = -v * h;
          const w = w0 + (w1 - w0) * v;
          const z = -v * zBend;
          for (let i = 0; i <= cols; i++) {
            const u = i / cols;
            const x = (u - 0.5) * w;
            const fold = Math.sin(u * Math.PI * 4.0) * (0.012 + v * 0.032);
            g.addVert(x, y, z + fold, Math.cos(u * Math.PI * 4.0) * 0.2, 0.15, -1.0, u, v);
          }
        }
        const stride = cols + 1;
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            const a = base + j * stride + i;
            g.addQuad(a, a + 1, a + stride + 1, a + stride);
          }
        }
        return g;
      };
      up('hero_cape_upper', makeSheet(0.42, 0.50, 0.44, 0.08));
      up('hero_cape_lower', makeSheet(0.50, 0.64, 0.52, 0.14));
    }

    // Campfire stone ring + crossed charred logs (Title screen foreground!)
    {
      const gR = new GB();
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const rad = 0.50 + Math.sin(i * 3.7) * 0.04;
        gR.addDisplacedRock(Math.cos(a) * rad, 0.075, Math.sin(a) * rad, 0.14, 0.10, 0.13, 7, 5, 100 + i);
      }
      up('camp_stones', gR);

      const gL = new GB();
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI * 0.5) + 0.35;
        gL.addTube([
          [Math.cos(a) * 0.38, 0.07, Math.sin(a) * 0.38, 0.072],
          [Math.cos(a) * 0.04, 0.24, Math.sin(a) * 0.04, 0.062],
          [-Math.cos(a) * 0.06, 0.34, -Math.sin(a) * 0.06, 0.042]
        ], 7);
      }
      up('camp_logs', gL);
    }

    // Moody asymmetric stone-brick ruin backdrop wall with broken crenellations, doorway & pitched timber eaves
    {
      const gW = new GB();
      // Main tall damp brick facade (slightly irregular weathered roofline)
      gW.addBox(0, 2.15, -1.85, 11.8, 5.0, 0.65, 0.42);
      // Asymmetric LEFT flank: taller ruined parapet with stepped buttress & broken stone crenellations
      gW.addBox(-4.55, 2.05, -0.82, 2.15, 4.70, 2.25, 0.44);
      gW.addBox(-3.48, 1.35, -1.35, 0.62, 2.75, 0.85, 0.48); // protruding weathered buttress pier
      gW.addBox(-4.25, 4.58, -0.40, 0.74, 0.68, 0.72, 0.52); // tall broken left merlon
      gW.addBox(-5.15, 4.46, -0.95, 0.80, 0.48, 0.78, 0.52); // staggered outer merlon
      gW.addRotBox(-3.68, 3.85, -1.18, 0.72, 0.55, 0.68, 0.04, 0.08, -0.10, 0.52); // fractured corner cap stone
      gW.addBox(-2.95, 4.65, -1.78, 1.15, 0.48, 0.72, 0.48); // upper back-left battlement tooth
      // Asymmetric RIGHT flank: lower collapsed stepped stonework & crumbling crenellation stumps
      gW.addBox(4.35, 1.48, -0.98, 2.05, 3.10, 2.05, 0.44);
      gW.addBox(5.35, 0.92, -0.68, 1.45, 1.95, 1.72, 0.46); // stepped lower collapsed wing
      gW.addBox(3.48, 1.15, -1.42, 0.56, 2.35, 0.74, 0.48); // lower staggered right buttress
      gW.addRotBox(3.92, 3.12, -0.78, 0.76, 0.52, 0.64, -0.05, -0.12, 0.14, 0.52); // jagged leaning merlon stump
      gW.addBox(4.85, 2.86, -1.32, 0.64, 0.42, 0.58, 0.52); // broken masonry tooth
      gW.addBox(2.45, 4.52, -1.78, 0.96, 0.36, 0.70, 0.48); // back-right chipped parapet block
      gW.addRotBox(3.45, 4.22, -1.76, 0.85, 0.42, 0.66, 0.02, 0, 0.16, 0.50); // sloped broken wall edge
      // Recessed stone arch doorway pilasters
      gW.addBox(-1.12, 1.45, -1.42, 0.42, 2.9, 0.36, 0.55);
      gW.addBox(1.12, 1.45, -1.42, 0.42, 2.9, 0.36, 0.55);
      gW.addBox(0, 2.86, -1.42, 2.66, 0.40, 0.40, 0.55);
      // Upper left balcony stone ledge & right broken corbel sill
      gW.addBox(-2.65, 2.48, -1.32, 2.4, 0.22, 0.62, 0.55);
      gW.addBox(2.58, 1.88, -1.44, 1.35, 0.20, 0.48, 0.55);
      up('title_ruin_wall', gW);

      const gT = new GB();
      // Heavy sloped timber awning rafters & pitched eaves above doorway (iconic Ref 1 silhouette!)
      gT.addRotBox(0, 2.52, -0.82, 4.6, 0.16, 1.55, 0.46, 0, 0, 0.65);
      for (let i = -3; i <= 3; i++) {
        gT.addRotBox(i * 0.68, 2.40, -0.85, 0.14, 0.18, 1.65, 0.46, 0, 0, 0.8);
      }
      // Corner vertical timber posts (removed flat stage-curb horizontal log!)
      gT.addBox(-2.35, 1.35, -1.35, 0.22, 2.75, 0.22, 0.7);
      gT.addBox(2.35, 1.35, -1.35, 0.22, 2.75, 0.22, 0.7);
      // Short asymmetric half-buried weathered ruin timbers flanking sides only
      gT.addTube([[-3.35, 0.06, -0.92, 0.095], [-2.10, 0.05, -0.80, 0.082]], 7);
      gT.addTube([[2.05, 0.05, -0.78, 0.080], [3.45, 0.06, -0.98, 0.098]], 7);
      up('title_ruin_timber', gT);

      // Deep pitch-shadowed recessed doorway void behind Sorceress (Ref 1 chiaroscuro!)
      const gD = new GB();
      gD.addBox(0, 1.34, -1.55, 1.92, 2.70, 0.14, 0.75);
      up('title_door_recess', gD);
    }
  }

  // --------------------------------------------------------------------------
  // Internal State
  // --------------------------------------------------------------------------
  let gl = null, canvas = null, dpr = 1, viewW = 1, viewH = 1;
  let progShadow = null, progPBR = null, progTerrain = null, progLiquid = null;
  let progRune = null, progFX = null, progRibbon = null, progFlame = null, progSmoke = null;
  let progBright = null, progCopy = null, progBlur = null, progComposite = null;

  // Graphics quality preset state (dynamically controlled by SOA.Renderer.applyGraphicsQuality)
  let curGraphicsQuality = 'high';
  let shadowSize = 4096;
  let curPomSteps = 24.0;
  let curBloomLevels = 3;
  let curFoliageTierCap = 2;
  let curGrassStride = 1;
  let postFxWarned = false;
  function reportPostFxError(tag, err) {
    if (postFxWarned) return;
    postFxWarned = true;
    try { if (typeof console !== 'undefined' && console.warn) console.warn('[SOA.Renderer] SOA.PostFX.' + tag + ' failed; using built-in post pipeline.', err); } catch (e) {}
  }
  let shadowFBO = null, shadowTex = null;
  let hdrFBO = null, hdrTex = null, hdrDepth = null;
  const bloomLevels = [
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 },
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 },
    { fbo: [null, null], tex: [null, null], w: 1, h: 1 }
  ];
  let useHDR = false, postReady = false, emptyVAO = null;

  // Pre-allocated zero-GC pool for enemy attack telegraph glints (rendered in drawVFXAndAuras)
  const MAX_TELEGRAPH_GLINTS = 24;
  const telegraphGlints = [];
  for (let i = 0; i < MAX_TELEGRAPH_GLINTS; i++) {
    telegraphGlints.push({ x: 0, y: 0, z: 0, intensity: 0, r: 1, g: 0.9, b: 0.65 });
  }
  let telegraphGlintCount = 0;
  function recordTelegraphGlint(x, y, z, intensity, r, g, b) {
    if (isShadowPass || intensity <= 0.01 || telegraphGlintCount >= MAX_TELEGRAPH_GLINTS) return;
    const slot = telegraphGlints[telegraphGlintCount++];
    slot.x = x; slot.y = y; slot.z = z;
    slot.intensity = intensity;
    slot.r = r; slot.g = g; slot.b = b;
  }
  function recordTelegraphGlintFromMat(mat, lx, ly, lz, intensity, r, g, b) {
    if (isShadowPass || intensity <= 0.01 || telegraphGlintCount >= MAX_TELEGRAPH_GLINTS) return;
    const wx = mat[0] * lx + mat[4] * ly + mat[8] * lz + mat[12];
    const wy = mat[1] * lx + mat[5] * ly + mat[9] * lz + mat[13];
    const wz = mat[2] * lx + mat[6] * ly + mat[10] * lz + mat[14];
    recordTelegraphGlint(wx, wy, wz, intensity, r, g, b);
  }

  const camPos = [14.5, 17.8, 14.5], camTarget = [0, 0.8, 0];
  let bossCamScale = 1.0;
  // Equipped-weapon enchant blade track (reused arrays, zero per-frame allocations!)
  const enchantBladeBase = [0, 0, 0], enchantBladeTip = [0, 0, 0], enchantBladeCol = [1.8, 0.72, 0.16];
  let enchantBladeActive = false;
  const LEGENDARY_ENCHANT_COL = [1.8, 0.72, 0.16];
  function captureEnchantBlade(mat, len, colArr) {
    enchantBladeBase[0] = mat[12]; enchantBladeBase[1] = mat[13]; enchantBladeBase[2] = mat[14];
    let ax = mat[4], ay = mat[5], az = mat[6];
    const al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    ax = ax / al * len; ay = ay / al * len; az = az / al * len;
    enchantBladeTip[0] = enchantBladeBase[0] + ax;
    enchantBladeTip[1] = enchantBladeBase[1] + ay;
    enchantBladeTip[2] = enchantBladeBase[2] + az;
    enchantBladeCol[0] = colArr[0]; enchantBladeCol[1] = colArr[1]; enchantBladeCol[2] = colArr[2];
    enchantBladeActive = true;
  }
  const matView = M.mat4Create(), matProj = M.mat4Create(), matVP = M.mat4Create(), matInvVP = M.mat4Create();
  const matLightView = M.mat4Create(), matLightProj = M.mat4Create(), matLightVP = M.mat4Create();

  const MAX_LIGHTS = 32;
  const lightPosRadData = new Float32Array(MAX_LIGHTS * 4);
  const lightColIntData = new Float32Array(MAX_LIGHTS * 4);

  const MAX_FX_VERTS = 16384;
  let fxBuf = null, fxVAO = null;
  const fxData = new Float32Array(MAX_FX_VERTS * 9);
  let fxVertCount = 0;

  let mapCache = null, builtMapRef = null;
  let curBiome = SOA.BIOMES.town, curNumLights = 0, isShadowPass = false, curTime = 0, curRimStrength = 0.36;
  const curRimColor = [0.44, 0.68, 1.0];

  // Title screen smooth interpolation state & live Sorceress staff orb world position
  const titleStep = { warrior: 0.0, mage: 1.0, archer: 0.0 };
  const titleOrbWorld = [0.45, 1.85, 0.35];

  // --------------------------------------------------------------------------
  // Framebuffers (2048 Shadow + HDR + 3-Level Bloom Pyramid)
  // --------------------------------------------------------------------------
  function createShadowTarget() {
    if (!gl) return;
    if (shadowFBO) { gl.deleteFramebuffer(shadowFBO); shadowFBO = null; }
    if (shadowTex) { gl.deleteTexture(shadowTex); shadowTex = null; }
    shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, shadowSize, shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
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
    if (hdrDepth) gl.deleteTexture(hdrDepth);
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

      // Readable DEPTH_COMPONENT24 texture (not a renderbuffer) so SOA.PostFX can sample scene depth
      // for SSR / fog / depth-of-field / outline passes. NEAREST + CLAMP_TO_EDGE + compare mode NONE.
      const dTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, dTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dTex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        hdrFBO = fbo; hdrTex = tex; hdrDepth = dTex; useHDR = fmt.hdr; break;
      }
      gl.deleteFramebuffer(fbo); gl.deleteTexture(dTex); gl.deleteTexture(tex);
    }
    // Never leave the depth texture bound to a sampler unit while its FBO is the active render target
    gl.bindTexture(gl.TEXTURE_2D, null);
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
  // Static Map Batching + 4x Smoothed Splat-Map + Stone Bridges & River Foam
  // --------------------------------------------------------------------------
  function getTile(map, gx, gz) {
    if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.height) return T.VOID;
    if (Array.isArray(map.tiles[0])) return map.tiles[gz][gx];
    return map.tiles[gz * map.width + gx];
  }

  function clearMapCache() {
    if (!mapCache || !gl) { mapCache = null; return; }
    for (const k of ['terrainMesh', 'bridgeDeck', 'bridgeParapet', 'riverBank', 'walls', 'wallTrim', 'lava', 'water']) {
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

    const isOpen = (t) => t !== T.VOID && t !== T.WALL;
    for (let sy = 0; sy < sh; sy++) {
      const gz = Math.floor(sy / 4);
      for (let sx = 0; sx < sw; sx++) {
        const gx = Math.floor(sx / 4);
        const t = getTile(map, gx, gz);
        const i = sy * sw + sx;
        const sec = (t === T.CARPET || t === T.COBBLE || t === T.BRIDGE);
        r[i] = sec ? 0.0 : 1.0;
        g[i] = sec ? 1.0 : 0.0;

        let wallNear = 0.0, proxMax = 0.0;
        for (let oy = -3; oy <= 3; oy++) {
          for (let ox = -3; ox <= 3; ox++) {
            const nt = getTile(map, gx + ox, gz + oy);
            const d = Math.hypot(ox, oy);
            if (nt === T.WALL && d <= 1.6) wallNear = Math.max(wallNear, 0.72 * (1 - d / 2.2));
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
        for (let y = 0; y < sh; y++) {
          const row = y * sw;
          for (let x = 0; x < sw; x++) {
            const xl = Math.max(0, x - 1), xr = Math.min(sw - 1, x + 1);
            tmp[row + x] = cur[row + xl] * kw[0] + cur[row + x] * kw[1] + cur[row + xr] * kw[2];
          }
        }
        for (let y = 0; y < sh; y++) {
          const yt = Math.max(0, y - 1) * sw, ym = y * sw, yb = Math.min(sh - 1, y + 1) * sw;
          for (let x = 0; x < sw; x++) {
            cur[ym + x] = tmp[yt + x] * kw[0] + tmp[ym + x] * kw[1] + tmp[yb + x] * kw[2];
          }
        }
      }
      return cur;
    };

    const gPasses = isCathedral ? 1 : 4;
    r = blurChan(r, isCathedral ? 1 : 4);
    g = blurChan(g, gPasses);
    b = blurChan(b, 3);
    a = blurChan(a, 3);

    const px = new Uint8Array(len * 4);
    for (let i = 0; i < len; i++) {
      const x = i % sw, y = Math.floor(i / sw);
      const n = Math.sin(x * 0.43 + y * 0.31) * 0.07 + Math.cos(x * 0.27 - y * 0.51) * 0.06;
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
    const bTerrain = new GB(), bBridge = new GB(), bBridgePara = new GB(), bRiverBank = new GB();
    const bWalls = new GB(), bTrim = new GB(), bLava = new GB(), bWater = new GB();
    const pillars = [], waypoints = [], stairsDown = [], stairsUp = [], grassTufts = [], lavaGlowCenters = [];

    const wallH = isTown ? 2.50 : 3.25;
    const pitDepth = -0.82, liqY = -0.58, bridgeY = 0.08;
    const rng = M.createRNG((map.seed || 42) + 99);
    const isOpen = (t) => t !== T.VOID && t !== T.WALL;
    const isLiquid = (t) => t === T.LAVA || t === T.WATER;
    const isBridge = (t) => t === T.BRIDGE;
    const isSolidEdge = (t) => t !== T.WATER && t !== T.LAVA;
    const hasParapetProps = Array.isArray(map.props) && map.props.some(p => p && (p.mesh === 'bridge_parapet' || p.type === 'bridge_parapet'));

    // Corner shore proximity helper (0 = open deep water, 1 = bank / pier)
    const waterCornerShore = (vx, vz) => {
      let s = 0;
      for (let dz = -1; dz <= 0; dz++) {
        for (let dx = -1; dx <= 0; dx++) {
          const nt = getTile(map, vx + dx, vz + dz);
          if (isSolidEdge(nt) || isBridge(nt)) s = 1.0;
        }
      }
      return s;
    };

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
            const s00 = waterCornerShore(gx, gz + 1), s10 = waterCornerShore(gx + 1, gz + 1);
            const s11 = waterCornerShore(gx + 1, gz), s01 = waterCornerShore(gx, gz);
            const a = bWater.addVert(x0, liqY, z1, 0, 1, 0, s00, 0);
            const b = bWater.addVert(x1, liqY, z1, 0, 1, 0, s10, 0);
            const c = bWater.addVert(x1, liqY, z0, 0, 1, 0, s11, 0);
            const d = bWater.addVert(x0, liqY, z0, 0, 1, 0, s01, 0);
            bWater.addQuad(a, b, c, d);
          }
          continue;
        }

        if (tile === T.BRIDGE) {
          // Elevated wet stone bridge slab over flowing murky water/lava!
          bBridge.addFace([x0, bridgeY, z1], [x1, bridgeY, z1], [x1, bridgeY, z0], [x0, bridgeY, z0], x0 / 2.8, z0 / 2.8, x1 / 2.8, z1 / 2.8);
          if (isMolten) {
            bLava.addFace([x0, liqY, z1], [x1, liqY, z1], [x1, liqY, z0], [x0, liqY, z0], 0, 0, 1, 1);
          } else {
            const a = bWater.addVert(x0, liqY, z1, 0, 1, 0, 0.72, 0);
            const b = bWater.addVert(x1, liqY, z1, 0, 1, 0, 0.72, 0);
            const c = bWater.addVert(x1, liqY, z0, 0, 1, 0, 0.72, 0);
            const d = bWater.addVert(x0, liqY, z0, 0, 1, 0, 0.72, 0);
            bWater.addQuad(a, b, c, d);
          }
          // Stone parapets, square cap bollards & arch support piers facing open water/chasm
          const bS = getTile(map, gx, gz + 1), bN = getTile(map, gx, gz - 1), bE = getTile(map, gx + 1, gz), bW = getTile(map, gx - 1, gz);
          const addParapet = (px, pz, horiz, sx0, sz0) => {
            if (!hasParapetProps) {
              bBridgePara.addBox(px, bridgeY + 0.24, pz, horiz ? ts + 0.08 : 0.30, 0.48, horiz ? 0.30 : ts + 0.08, 0.85);
              bBridgePara.addBox(px, bridgeY + 0.50, pz, horiz ? ts + 0.14 : 0.38, 0.10, horiz ? 0.38 : ts + 0.14, 0.85);
              bBridgePara.addBox(sx0, bridgeY + 0.32, sz0, 0.44, 0.68, 0.44, 0.8);
            }
            // Masonry arch drop into murky river below
            bBridgePara.addBox(px, -0.34, pz, horiz ? ts * 0.42 : 0.32, 0.90, horiz ? 0.32 : ts * 0.42, 0.7);
            bBridgePara.addBox(px, -0.02, pz, horiz ? ts + 0.04 : 0.26, 0.24, horiz ? 0.26 : ts + 0.04, 0.7);
          };
          if (isLiquid(bS) || bS === T.VOID) addParapet(cx, z1 - 0.12, true, x0, z1 - 0.12);
          if (isLiquid(bN) || bN === T.VOID) addParapet(cx, z0 + 0.12, true, x1, z0 + 0.12);
          if (isLiquid(bE) || bE === T.VOID) addParapet(x1 - 0.12, cz, false, x1 - 0.12, z1);
          if (isLiquid(bW) || bW === T.VOID) addParapet(x0 + 0.12, cz, false, x0 + 0.12, z0);

          // Soft sloped stone approach apron ramps where bridge deck meets dirt/floor road (kills knife-edge drop!)
          const isRoad = (nt) => nt !== T.BRIDGE && !isLiquid(nt) && nt !== T.VOID && nt !== T.WALL;
          const rampLen = 0.62;
          if (isRoad(bW)) bBridge.addFace([x0 - rampLen, -0.01, z1], [x0, bridgeY, z1], [x0, bridgeY, z0], [x0 - rampLen, -0.01, z0], (x0 - rampLen) / 2.8, z0 / 2.8, x0 / 2.8, z1 / 2.8);
          if (isRoad(bE)) bBridge.addFace([x1, bridgeY, z1], [x1 + rampLen, -0.01, z1], [x1 + rampLen, -0.01, z0], [x1, bridgeY, z0], x1 / 2.8, z0 / 2.8, (x1 + rampLen) / 2.8, z1 / 2.8);
          if (isRoad(bN)) bBridge.addFace([x0, bridgeY, z0], [x1, bridgeY, z0], [x1, -0.01, z0 - rampLen], [x0, -0.01, z0 - rampLen], x0 / 2.8, (z0 - rampLen) / 2.8, x1 / 2.8, z0 / 2.8);
          if (isRoad(bS)) bBridge.addFace([x0, -0.01, z1 + rampLen], [x1, -0.01, z1 + rampLen], [x1, bridgeY, z1], [x0, bridgeY, z1], x0 / 2.8, z1 / 2.8, x1 / 2.8, (z1 + rampLen) / 2.8);
          continue;
        }

        // Seamless height-splatted continuous terrain mesh
        bTerrain.addFace([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], x0 / 6.8, z1 / 6.8, x1 / 6.8, z0 / 6.8);

        // Organic sloped muddy riverbanks (no 90-degree brick staircase!) & volcanic lava pit edges
        const tS = getTile(map, gx, gz + 1), tN = getTile(map, gx, gz - 1), tE = getTile(map, gx + 1, gz), tW = getTile(map, gx - 1, gz);
        const edgeJitter = (px, pz, amp) => (Math.sin(px * 0.91 + pz * 0.67) * 0.55 + Math.cos(px * 1.43 - pz * 1.19) * 0.45) * amp;
        const addDrop = (p0, p1, nx, nz, adjTile) => {
          const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
          const horiz = Math.abs(p0[0] - p1[0]) > 0.1;
          if (adjTile === T.LAVA) {
            bWalls.addFace([p0[0], pitDepth, p0[1]], [p1[0], pitDepth, p1[1]], [p1[0], 0.0, p1[1]], [p0[0], 0.0, p0[1]], 0, 0, 1, 0.45);
            bTrim.addBox(mx, 0.12, mz, horiz ? ts + 0.14 : 0.34, 0.26, horiz ? 0.34 : ts + 0.14, 0.7);
            bTrim.addBox(p0[0], 0.20, p0[1], 0.40, 0.42, 0.40, 0.75, 0.86, 0.86);
            bTrim.addBox(mx, -0.34, mz, horiz ? ts * 0.52 : 0.28, 0.58, horiz ? 0.28 : ts * 0.52, 0.7);
          } else {
            // 3-step organic sloped muddy riverbank skirt angling beneath waterline (y = 0.02 -> -0.78)
            const segs = 3;
            const rows = [
              { push: -0.06, y: 0.02, v: 0.0, jit: 0.10 },
              { push:  0.22, y: -0.18, v: 0.35, jit: 0.16 },
              { push:  0.54, y: -0.46, v: 0.70, jit: 0.22 },
              { push:  0.84, y: -0.78, v: 1.0,  jit: 0.26 }
            ];
            const ringIdx = [];
            for (let ri = 0; ri < rows.length; ri++) {
              const rw = rows[ri];
              const rowIds = [];
              for (let si = 0; si <= segs; si++) {
                const f = si / segs;
                const bx = p0[0] + (p1[0] - p0[0]) * f;
                const bz = p0[1] + (p1[1] - p0[1]) * f;
                const j = edgeJitter(bx, bz, rw.jit);
                const px = bx + nx * (rw.push + j);
                const pz = bz + nz * (rw.push + j);
                const uCoord = (horiz ? px : pz) * 0.36;
                rowIds.push(bRiverBank.addVert(px, rw.y, pz, nx * 0.58, 0.81, nz * 0.58, uCoord, rw.v));
              }
              ringIdx.push(rowIds);
            }
            for (let ri = 0; ri < rows.length - 1; ri++) {
              for (let si = 0; si < segs; si++) {
                const a = ringIdx[ri][si], b = ringIdx[ri][si + 1];
                const c = ringIdx[ri + 1][si + 1], d = ringIdx[ri + 1][si];
                bRiverBank.addQuad(d, c, b, a);
              }
            }
          }
        };
        if (isLiquid(tS)) addDrop([x0, z1], [x1, z1],  0,  1, tS);
        if (isLiquid(tN)) addDrop([x1, z0], [x0, z0],  0, -1, tN);
        if (isLiquid(tE)) addDrop([x1, z1], [x1, z0],  1,  0, tE);
        if (isLiquid(tW)) addDrop([x0, z0], [x0, z1], -1,  0, tW);

        if (tile === T.PILLAR) pillars.push({ x: cx, z: cz, rot: Math.floor(rng() * 4) * Math.PI * 0.5 });
        else if (tile === T.WAYPOINT) waypoints.push({ x: cx, z: cz });
        else if (tile === T.STAIRS_DOWN) stairsDown.push({ x: cx, z: cz });
        else if (tile === T.STAIRS_UP) stairsUp.push({ x: cx, z: cz });

        if (isTown && (tile === T.GRASS || tile === T.FLOOR)) {
          const nearWater = isLiquid(tS) || isLiquid(tN) || isLiquid(tE) || isLiquid(tW);
          const spawnChance = tile === T.FLOOR ? 0.18 : (nearWater ? 0.90 : 0.78);
          if (rng() < spawnChance) {
            const count = tile === T.FLOOR ? 1 : (nearWater ? 3 : (rng() < 0.62 ? 2 : 1));
            for (let i = 0; i < count; i++) {
              let gKind = 'grass_tuft_lush';
              if (nearWater && rng() < 0.62) gKind = 'reed_clump';
              else {
                const rr = rng();
                if (rr < 0.28) gKind = 'fern_bush';
                else if (rr < 0.58) gKind = 'grass_clump_tall';
              }
              grassTufts.push({
                x: cx + (rng() - 0.5) * ts * 0.88,
                z: cz + (rng() - 0.5) * ts * 0.88,
                s: 0.78 + rng() * 0.70,
                ry: rng() * Math.PI * 2,
                kind: gKind,
                phase: rng() * 12.0,
                tv: 0.74 + rng() * 0.44
              });
            }
          }
        }
      }
    }

    const up = (b) => b.idx.length > 0 ? SOA.Meshes.upload(gl, b.build()) : null;
    mapCache = {
      biomeId, isMolten, isCatacombs, isTown, isCathedral,
      worldW: w * ts, worldH: h * ts,
      terrainMesh: up(bTerrain),
      bridgeDeck: up(bBridge),
      bridgeParapet: up(bBridgePara),
      riverBank: up(bRiverBank),
      splatTex: buildSplatTexture(map, biomeId),
      walls: up(bWalls), wallTrim: up(bTrim), lava: up(bLava), water: up(bWater),
      pillars, waypoints, stairsDown, stairsUp, grassTufts, lavaGlowCenters
    };
  }

  // --------------------------------------------------------------------------
  // PBR Draw Helper (with Wind Sway, SSS Translucency, Safe Mesh/Tex Fallbacks)
  // --------------------------------------------------------------------------
  function drawPBRMesh(meshNameOrObj, modelMat, texKey, tint, opts, texFallback) {
    const o = opts || {};
    const mesh = typeof meshNameOrObj === 'string' ? getMesh(meshNameOrObj, o.meshFallback) : meshNameOrObj;
    if (!mesh || mesh.count === 0) return;
    if (isShadowPass) {
      gl.uniformMatrix4fv(progShadow.u.u_model, false, modelMat);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
      return;
    }
    const tex = getTex(texKey || 'white', texFallback);
    gl.uniformMatrix4fv(progPBR.u.u_model, false, modelMat);
    const uvS = o.uvScale || [1, 1];
    gl.uniform2f(progPBR.u.u_uvScale, uvS[0], uvS[1]);
    gl.uniform1f(progPBR.u.u_windAmp, o.windAmp || 0.0);
    gl.uniform1f(progPBR.u.u_windPhase, o.windPhase || 0.0);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.albedo);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.normal);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex.orm || getTex('white').orm);

    const t = tint || [1, 1, 1];
    gl.uniform3f(progPBR.u.u_tint, t[0], t[1], t[2]);
    const em = o.emissive || [0, 0, 0];
    gl.uniform3f(progPBR.u.u_emissive, em[0], em[1], em[2]);
    gl.uniform1f(progPBR.u.u_roughness, o.roughness !== undefined ? o.roughness : tex.roughness);
    gl.uniform1f(progPBR.u.u_metallic, o.metallic !== undefined ? o.metallic : tex.metallic);
    gl.uniform1f(progPBR.u.u_normalStrength, o.normalStrength !== undefined ? o.normalStrength : 1.0);
    gl.uniform1f(progPBR.u.u_pomScale, o.pomScale !== undefined ? o.pomScale : 0.0);
    gl.uniform1f(progPBR.u.u_wetnessBoost, o.wetnessBoost || 0.0);
    gl.uniform1f(progPBR.u.u_sss, o.sss || 0.0);
    gl.uniform1f(progPBR.u.u_worldMacro, o.worldMacro !== undefined ? o.worldMacro : 0.25);
    gl.uniform1f(progPBR.u.u_isWorld, o.isWorld ? 1.0 : 0.0);
    if (o.noRim) gl.uniform1f(progPBR.u.u_rimStrength, 0.0);
    gl.uniform1f(progPBR.u.u_alpha, o.alpha !== undefined ? o.alpha : 1.0);
    gl.uniform1f(progPBR.u.u_flash, o.flash || 0);
    gl.uniform1f(progPBR.u.u_freeze, o.freeze || 0);
    gl.uniform1f(progPBR.u.u_poison, o.poison || 0);

    if (o.doubleSided) gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    if (o.doubleSided) gl.enable(gl.CULL_FACE);
    if (o.noRim) gl.uniform1f(progPBR.u.u_rimStrength, curRimStrength);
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
    const useAlpha = (style === 1 || style === 6 || style === 8 || style === 9 || style === 11);
    gl.blendFunc(gl.SRC_ALPHA, useAlpha ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
    const mesh = getMesh('plane');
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
    const mesh = getMesh('beam', 'cylinder');
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
  }

  // --------------------------------------------------------------------------
  // Equipment Rarity Glow Helper
  // --------------------------------------------------------------------------
  function getRarityEmissive(item, timeVal) {
    if (!item) return [0, 0, 0];
    if (item.enchantElement) {
      const eCol = ELEMENT_GLOW[String(item.enchantElement).toLowerCase()];
      if (eCol) {
        const p = 0.032 + 0.014 * Math.sin(timeVal * 4.2);
        return [eCol[0] * p, eCol[1] * p, eCol[2] * p];
      }
    }
    // Restrained whisper only so weapons ALWAYS keep crisp brushed steel / dark wood PBR shading!
    const rar = item.rarity;
    if (rar === 'legendary') return [0.028, 0.010, 0.002];
    if (rar === 'epic') return [0.016, 0.005, 0.024];
    if (rar === 'rare') return [0.010, 0.007, 0.001];
    return [0, 0, 0];
  }

  // --------------------------------------------------------------------------
  // Animation Module Integration State (SOA.Anim / SOA.AnimEnemies — safely guarded!)
  // --------------------------------------------------------------------------
  let curFrameDt = 0.016;
  let lastAnimTime = -1;
  const heroPoseCache = new Map(), enemyPoseCache = new Map(), npcPoseCache = new Map(), propMotionCache = new Map();
  const animErrSeen = {};
  function reportAnimError(tag, err) {
    if (animErrSeen[tag]) return;
    animErrSeen[tag] = true;
    try { if (typeof console !== 'undefined' && console.warn) console.warn('[SOA.Renderer] ' + tag + ' failed; using fallback pose.', err); } catch (e) {}
  }
  function numOr(v, fb) { return (typeof v === 'number' && isFinite(v)) ? v : fb; }
  // SOA.AnimEnemies / SOA.Anim return pelvisY as an ADDITIVE offset from the rest pelvis height (~0.88 etc.)
  function resolvePelvisY(poseY, restY, fallbackY) {
    if (typeof poseY !== 'number' || !isFinite(poseY)) return fallbackY;
    return restY + poseY;
  }
  function clampPoseVal(v, lo, hi, fb) {
    const n = numOr(v, fb);
    return n < lo ? lo : n > hi ? hi : n;
  }
  const TRAIL_COL_HERO_WARRIOR = [1.0, 0.62, 0.26];
  const TRAIL_COL_HERO_ARCHER = [0.88, 0.80, 0.46];
  const TRAIL_COL_HERO_MAGE = [0.62, 0.34, 1.0];
  const TRAIL_COL_AZRAEL = [1.0, 0.30, 0.07];
  const TRAIL_COL_MALAKOR = [1.0, 0.72, 0.28];
  const TRAIL_COL_MORVATH = [0.24, 1.0, 0.42];
  const TRAIL_COL_DEMON_AXE = [1.0, 0.46, 0.16];
  const TRAIL_COL_CULT = [0.72, 0.42, 1.0];
  const TRAIL_COL_SKEL = [0.82, 0.88, 1.0];
  const TRAIL_COL_GHOUL = [0.72, 0.48, 0.28];
  const TRAIL_COL_KNIGHT = [1.0, 0.72, 0.32];
  // 5 candle flame offsets on a candelabra_cluster (x, y offset from 1.53 -> y 1.55..1.85, z)
  const candleClusterOffsets = [
    [0.0, 0.32, 0.0],
    [0.17, 0.24, 0.08],
    [-0.16, 0.20, 0.10],
    [0.09, 0.09, -0.16],
    [-0.11, 0.02, -0.14]
  ];

  // Copy a pose out of the evaluator's reused singleton object (SOA.Anim returns one shared pose for all
  // heroes/NPCs) so cached per-entity poses stay isolated between shadow/main passes and across entities.
  function snapshotPose(pose) {
    if (!pose || typeof pose !== 'object') return null;
    const out = {};
    for (const k in pose) {
      const v = pose[k];
      if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out[k] = v;
      else if (Array.isArray(v) || ArrayBuffer.isView(v)) out[k] = v;
    }
    return out;
  }

  function getHeroPose(hero, frameDt, timeVal, isPreview, titleOpts) {
    const A = SOA.Anim;
    if (!A || typeof A.evalHeroPose !== 'function' || !hero) return null;
    const eq = hero.equipped || hero.equipment || {};
    const w = eq.weapon || {};
    const key = isPreview
      ? ('pv|' + (hero.classId || hero.class || '') + '|' + (titleOpts && titleOpts.selected ? '1' : '0') + '|' + (w.subtype || ''))
      : hero;
    const rec = heroPoseCache.get(key);
    if (rec && rec.t === timeVal) return rec.pose;
    let pose = null;
    try { pose = snapshotPose(A.evalHeroPose(hero, frameDt, timeVal, isPreview, titleOpts)); } catch (err) { reportAnimError('evalHeroPose', err); pose = null; }
    heroPoseCache.set(key, { t: timeVal, pose });
    return pose;
  }
  function getEnemyPose(e, kind, timeVal) {
    const AE = SOA.AnimEnemies;
    if (!AE || !e) return null;
    const fnName = kind === 'azrael' ? 'evalAzraelPose' : kind === 'malakor' ? 'evalMalakorPose' : kind === 'morvath' ? 'evalMorvathPose' : 'evalEnemyPose';
    const fn = AE[fnName];
    if (typeof fn !== 'function') return null;
    const rec = enemyPoseCache.get(e);
    if (rec && rec.t === timeVal && rec.kind === kind) return rec.pose;
    let pose = null;
    try { pose = snapshotPose(fn.call(AE, e, curFrameDt, timeVal)); } catch (err) { reportAnimError(fnName, err); pose = null; }
    enemyPoseCache.set(e, { t: timeVal, kind, pose });
    return pose;
  }
  function getNPCPose(npc, player, timeVal) {
    const A = SOA.Anim;
    if (!A || typeof A.evalNPCPose !== 'function' || !npc) return null;
    const rec = npcPoseCache.get(npc);
    if (rec && rec.t === timeVal) return rec.pose;
    let pose = null;
    try { pose = snapshotPose(A.evalNPCPose(npc, player || null, curFrameDt, timeVal)); } catch (err) { reportAnimError('evalNPCPose', err); pose = null; }
    npcPoseCache.set(npc, { t: timeVal, pose });
    return pose;
  }
  function getPropMotion(p, timeVal) {
    const AE = SOA.AnimEnemies;
    if (!AE || typeof AE.evalPropMotion !== 'function' || !p) return null;
    const rec = propMotionCache.get(p);
    if (rec && rec.t === timeVal) return rec.pose;
    let pose = null;
    try { pose = snapshotPose(AE.evalPropMotion(p, timeVal)); } catch (err) { reportAnimError('evalPropMotion', err); pose = null; }
    propMotionCache.set(p, { t: timeVal, pose });
    return pose;
  }

  // Transform a local point through msTop() and push a 3D weapon trail sample (zero allocations!)
  const trailPtA = [0, 0, 0], trailPtB = [0, 0, 0];
  function xformLocalPt(mat, x, y, z, out) {
    out[0] = mat[0] * x + mat[4] * y + mat[8] * z + mat[12];
    out[1] = mat[1] * x + mat[5] * y + mat[9] * z + mat[13];
    out[2] = mat[2] * x + mat[6] * y + mat[10] * z + mat[14];
  }
  function pushEntityTrail(entity, baseLen, tipLen, col, active) {
    const A = SOA.Anim;
    if (!A || typeof A.pushWeaponTrailSample !== 'function') return;
    const m = msTop();
    xformLocalPt(m, 0, baseLen, 0, trailPtA);
    xformLocalPt(m, 0, tipLen, 0, trailPtB);
    try {
      A.pushWeaponTrailSample(entity, trailPtA[0], trailPtA[1], trailPtA[2], trailPtB[0], trailPtB[1], trailPtB[2], col, !!active);
    } catch (err) { reportAnimError('pushWeaponTrailSample', err); }
  }
  function resolveTrailColor(hint, fallback) {
    if (hint && typeof hint.length === 'number' && hint.length >= 3) {
      const r = numOr(hint[0], NaN), g = numOr(hint[1], NaN), b = numOr(hint[2], NaN);
      if (isFinite(r) && isFinite(g) && isFinite(b)) return [r, g, b];
    }
    return fallback;
  }

  // Garrick's forge anvil sparks (emitted once on hammerStrikeFlash rising edge > 0.85)
  const npcSparkPrev = new Map(), npcSparkLastT = new Map();
  function emitAnvilSparks(npc, state, timeVal, angle) {
    if (!state || !Array.isArray(state.particles)) return;
    if (state.particles.length >= 466) return;
    const lastT = npcSparkLastT.get(npc);
    if (lastT !== undefined && timeVal - lastT < 0.12) return;
    npcSparkLastT.set(npc, timeVal);
    let ax = (npc.x || 0) + Math.sin(angle) * 0.86;
    let az = (npc.z || 0) + Math.cos(angle) * 0.86;
    let ay = 0.92;
    const props = state.props || [];
    let bestD = 9.0;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (!pr || pr.broken || pr.destroyed) continue;
      const pm = pr.mesh || pr.type;
      if (pm !== 'anvil') continue;
      const dx = (pr.x || 0) - (npc.x || 0), dz = (pr.z || 0) - (npc.z || 0);
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; ax = pr.x || 0; az = pr.z || 0; ay = 0.86 * (pr.scale || 1) + 0.18; }
    }
    const n = 9 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const ra = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 2.4;
      const warm = Math.random();
      const col = warm > 0.66 ? [1.0, 0.86, 0.48] : warm > 0.30 ? [1.0, 0.62, 0.18] : [1.0, 0.42, 0.08];
      const life = 0.24 + Math.random() * 0.26;
      state.particles.push({
        x: ax + (Math.random() - 0.5) * 0.22,
        y: ay + (Math.random() - 0.5) * 0.10,
        z: az + (Math.random() - 0.5) * 0.22,
        vx: Math.cos(ra) * sp * (0.55 + Math.random() * 0.7),
        vy: 1.6 + Math.random() * 2.6,
        vz: Math.sin(ra) * sp * (0.55 + Math.random() * 0.7),
        size: 0.030 + Math.random() * 0.032,
        color: col,
        alpha: 0.96,
        life: life,
        maxLife: life,
        gravity: 10.5,
        glow: true,
        additive: true
      });
    }
  }

  // --------------------------------------------------------------------------
  // ARTICULATED HIERARCHICAL 1:7.5 CHARACTER RIG & SMOOTH KINEMATICS
  // pelvis -> spine/chest -> neck -> head/hair/helm
  // chest  -> L/R shoulder -> upper_arm -> elbow -> forearm/gauntlet -> hand -> weapon/shield
  // pelvis -> L/R hip -> thigh -> knee -> shin -> boot
  // chest  -> 2-segment flowing cloak
  // --------------------------------------------------------------------------
  function drawHero(hero, timeVal, isPreview, titleOpts) {
    const classDef = SOA.CLASSES[hero.classId || hero.class || 'warrior'] || SOA.CLASSES.warrior;
    const cid = classDef.id;
    const isWarrior = cid === 'warrior';
    const isArcher = cid === 'archer';
    const isMage = cid === 'mage';
    const defApp = classDef.defaultAppearance;
    const eq = hero.equipped || hero.equipment || {};
    const armorItem = eq.armor, helmItem = eq.helmet, wepItem = eq.weapon, offItem = eq.offhand;
    if (!isPreview) enchantBladeActive = false;
    let enchCol = null;
    if (!isPreview && wepItem && (wepItem.rarity === 'legendary' || wepItem.enchantElement)) {
      enchCol = wepItem.enchantElement
        ? (ELEMENT_GLOW[String(wepItem.enchantElement).toLowerCase()] || LEGENDARY_ENCHANT_COL)
        : LEGENDARY_ENCHANT_COL;
    }
    const helmMeshWanted = helmMeshForItem(helmItem);

    // Class-authentic gritty D2R PBR material palettes
    const skinTint = toRGB((hero.appearance && hero.appearance.skinColor) || (isWarrior ? [0.40, 0.25, 0.18] : isArcher ? [0.58, 0.42, 0.33] : [0.68, 0.50, 0.40]));
    const eqArmorTint = armorItem && armorItem.colorTint ? toRGB(armorItem.colorTint) : null;
    const eqHelmTint = helmItem && helmItem.colorTint ? toRGB(helmItem.colorTint) : null;
    const eqWepTint = wepItem && wepItem.colorTint ? toRGB(wepItem.colorTint) : null;
    const eqOffTint = offItem && offItem.colorTint ? toRGB(offItem.colorTint) : null;

    const steelTint = eqArmorTint || [0.36, 0.40, 0.46];
    const goldTint = [0.76, 0.56, 0.20];
    const crimsonTint = [0.30, 0.038, 0.048];
    const emeraldTint = eqArmorTint || [0.034, 0.20, 0.13];
    const leatherTint = eqArmorTint || [0.30, 0.21, 0.15];
    const furTint = [0.48, 0.42, 0.34];
    const cloakTint = toRGB((hero.appearance && hero.appearance.cloakColor) || (isWarrior ? crimsonTint : isArcher ? [0.14, 0.18, 0.13] : [0.035, 0.17, 0.12]));
    const trimTint = toRGB(defApp.trimColor || goldTint);

    const hx = hero.x || 0, hy = hero.y || 0, hz = hero.z || 0;
    const angle = hero.angle !== undefined ? hero.angle : (hero.ry !== undefined ? hero.ry : (hero.facing || 0));
    const animObj = hero.anim || {};
    const animState = animObj.state || 'idle';
    const spdRaw = hero.moving ? 1.0 : Math.min(1.0, Math.hypot(hero.vx || 0, hero.vz || 0) * 0.22);
    const speedNorm = isPreview ? 0.0 : (animState === 'run' ? Math.max(0.6, spdRaw) : spdRaw);
    const walkPhase = animObj.runCycle !== undefined ? animObj.runCycle : (hero.animTime !== undefined ? hero.animTime * 9.0 : timeVal * 8.5);
    const combo = (animObj.comboStep !== undefined ? animObj.comboStep : (hero.attackCombo || 0)) % 3;

    // 3-phase combat timing (anticipation coil -> explosive cleave/thrust/draw -> recovery)
    let atkProg = 0.0;
    if (animObj.swingProgress > 0 && animObj.swingProgress < 1) atkProg = animObj.swingProgress;
    else if (animObj.timer > 0 && (animState === 'attack' || animState === 'cast')) atkProg = M.clamp(1.0 - animObj.timer / (hero.attackDuration || 0.28), 0, 1);
    else if (hero.attackAnim > 0) atkProg = M.clamp(1.0 - hero.attackAnim * 3.5, 0, 1);
    else if (hero.swingTimer > 0) atkProg = M.clamp(1.0 - hero.swingTimer * 3.2, 0, 1);
    const isAttacking = !isPreview && atkProg > 0.001 && atkProg < 0.999;

    let atkCoil = 0.0, atkStrike = 0.0;
    if (isAttacking) {
      if (atkProg < 0.26) atkCoil = Math.sin((atkProg / 0.26) * Math.PI * 0.5);
      else if (atkProg < 0.60) {
        const s = (atkProg - 0.26) / 0.34;
        atkCoil = 1.0 - s; atkStrike = Math.sin(s * Math.PI * 0.5);
      } else {
        atkStrike = Math.cos(((atkProg - 0.60) / 0.40) * Math.PI * 0.5);
      }
    }

    const dodgeT = hero.dodgeTimer || 0;
    const isDodging = !isPreview && dodgeT > 0;
    const wwActive = !isPreview && (hero.whirlwindTimer > 0 || hero.whirlwindTime > 0);
    const avatarOn = !!(hero.buffs && (hero.buffs.avatar > 0 || hero.buffs.w_avatar > 0));
    const tempestOn = !!(hero.buffs && (hero.buffs.tempest > 0 || hero.buffs.m_tempest > 0));
    const flashRaw = Math.max(hero.hurtFlash || 0, animObj.hitFlash || 0, hero.hitFlinch || 0);
    const flash = flashRaw > 0 ? Math.min(1, flashRaw * 3.5) : 0;
    const freeze = hero.freezeTimer > 0 ? Math.min(1, hero.freezeTimer) : 0;
    const poison = hero.poisonTimer > 0 ? Math.min(1, hero.poisonTimer) : 0;
    const baseScale = (hero.scale || 1.0) * (isMage ? 1.08 : 1.12) * (avatarOn ? 1.15 : 1.0);

    const breathPhase = timeVal * 2.0 + (isWarrior ? 0.0 : isMage ? 1.7 : 3.2);
    const breath = Math.sin(breathPhase);
    const sway = Math.sin(timeVal * 0.72 + (isMage ? 1.1 : 0.2)) * (isPreview ? 0.018 : 0.010);

    const lSwing = Math.sin(walkPhase);
    const rSwing = -lSwing;
    const lKneeBend = speedNorm > 0.05 ? Math.max(0.10, -Math.cos(walkPhase) * 0.85 + 0.34) * speedNorm : (isPreview ? (isMage ? 0.14 : 0.08) : 0.06);
    const rKneeBend = speedNorm > 0.05 ? Math.max(0.10,  Math.cos(walkPhase) * 0.85 + 0.34) * speedNorm : (isPreview ? (isMage ? 0.22 : 0.10) : 0.08);
    const runBob = Math.abs(Math.sin(walkPhase)) * 0.062 * speedNorm;
    const sprintLean = speedNorm * 0.22;
    const hipTwist = lSwing * 0.16 * speedNorm;
    const chestTwist = -lSwing * 0.20 * speedNorm + (isAttacking ? (combo === 1 ? (atkCoil * 0.45 - atkStrike * 0.72) : (-atkCoil * 0.48 + atkStrike * 0.78)) : 0);

    const dodgeTilt = isDodging ? (1.0 - Math.min(1, dodgeT / 0.22)) * Math.PI * 2 : 0;
    // Shared 02_meshes.js origin: thigh_greave(0..-0.43) + shin_boot(0..-0.450) = 0.880 EXACT!
    const pelvisY = 0.88 + runBob + breath * 0.006 - (isDodging ? 0.30 : 0);

    const statusBase = {
      flash, freeze, poison, worldMacro: 0.06, isWorld: false,
      emissive: avatarOn ? [0.14, 0.035, 0.006] : tempestOn ? [0.025, 0.065, 0.16] : [0, 0, 0]
    };

    const wSubtype = wepItem ? wepItem.subtype : classDef.preferredWeapons[0];
    const isRanged = wSubtype === 'bow' || wSubtype === 'crossbow';
    const isStaff = wSubtype === 'staff' || wSubtype === 'wand';
    const offSub = offItem ? offItem.subtype : (isPreview ? classDef.preferredOffhand : (isWarrior ? 'shield' : isArcher ? 'quiver' : null));
    const rarityTrim = (armorItem && (armorItem.rarity === 'legendary' || armorItem.rarity === 'epic' || armorItem.rarity === 'rare'))
      ? getRarityEmissive(armorItem, timeVal) : [0, 0, 0];

    const useSculpt = hasMesh('thigh_greave') && hasMesh('shin_boot') && hasMesh('upper_arm') && hasMesh('forearm_gauntlet') && hasMesh('head_human');

    // Smooth spring-driven animation pose (SOA.Anim) — null fallback when animation module absent
    const hp = getHeroPose(hero, curFrameDt, timeVal, isPreview, titleOpts);
    const hpOk = !!hp;
    const heroTrailCol = resolveTrailColor(hpOk ? hp.trailColorHint : null, enchCol || (isWarrior ? TRAIL_COL_HERO_WARRIOR : isMage ? TRAIL_COL_HERO_MAGE : TRAIL_COL_HERO_ARCHER));

    // Lift character slightly when standing on elevated T.BRIDGE stone slab!
    let bridgeLift = 0.0;
    if (!isPreview && SOA.State.map && SOA.State.map.tiles) {
      const mp = SOA.State.map, ts = mp.tileSize || SOA.TILE_SIZE;
      const gx = Math.floor((hx - (mp.offsetX || 0)) / ts), gz = Math.floor((hz - (mp.offsetZ || 0)) / ts);
      if (getTile(mp, gx, gz) === T.BRIDGE) bridgeLift = 0.08;
    }

    const heroRootRx = hpOk ? numOr(hp.rootPitch, 0) : (isDodging ? dodgeTilt : (wwActive ? 0.16 : 0));
    const heroRootRy = angle + (hpOk ? numOr(hp.rootYawOff, 0) : (wwActive ? timeVal * 19.0 : 0));
    const heroRootRz = hpOk ? numOr(hp.rootRoll, 0) : 0;
    const heroRootY = hy + bridgeLift + (hpOk ? numOr(hp.rootYOff, 0) : 0);
    const heroSqXZ = baseScale * (hpOk ? clampPoseVal(hp.stretchXZ, 0.25, 3.0, 1) : 1);
    const heroSqY = baseScale * (hpOk ? clampPoseVal(hp.squashY, 0.25, 3.0, 1) : 1);
    M.mat4TRS(matChar, hx, heroRootY, hz, heroRootRx, heroRootRy, heroRootRz, heroSqXZ, heroSqY, heroSqXZ);
    msReset(matChar);

    // Natural subtle contrapposto weight shifts for title screen heroes (hip shift, counter-tilted shoulders, relaxed knee)
    const cpHipShift = isPreview ? (isMage ? -0.044 : isWarrior ? 0.034 : 0.030) : 0;
    const cpPelvisRoll = isPreview ? (isMage ? 0.072 : isWarrior ? -0.052 : -0.048) : 0;
    const cpSpineRoll = -cpPelvisRoll * 1.16;
    const cpSpineYaw = isPreview ? (isMage ? -0.10 : isWarrior ? 0.08 : -0.09) : 0;

    // 1) PELVIS (y = 0.880 in char space)
    {
      const fbPX = sway * 0.4 + cpHipShift;
      const fbPY = pelvisY - (isPreview ? 0.012 : 0);
      const fbPRx = sprintLean * 0.32;
      const fbPRy = hipTwist + (isPreview ? (isMage ? 0.08 : -0.05) : 0);
      const fbPRz = sway * 0.22 + cpPelvisRoll;
      msMulTRS(
        hpOk ? numOr(hp.pelvisX, fbPX) : fbPX,
        hpOk ? clampPoseVal(hp.pelvisY, 0.20, 1.30, fbPY) : fbPY,
        hpOk ? numOr(hp.pelvisZ, 0) : 0,
        hpOk ? numOr(hp.pelvisRx, fbPRx) : fbPRx,
        hpOk ? numOr(hp.pelvisRy, fbPRy) : fbPRy,
        hpOk ? numOr(hp.pelvisRz, fbPRz) : fbPRz,
        1, 1, 1
      );
    }

    // 2) LEGS (L/R hip -> thigh_greave [-0.43] -> knee -> shin_boot [-0.45])
    const thighMesh = useSculpt ? 'thigh_greave' : (isMage ? 'hero_thigh_fem' : 'hero_thigh');
    const shinMesh = useSculpt ? 'shin_boot' : 'hero_shin';
    for (let s = -1; s <= 1; s += 2) {
      const isLeft = s === -1;
      const hipX = s * (isMage ? 0.088 : 0.104);
      const stride = isLeft ? lSwing : rSwing;
      // Weight-bearing straight leg vs relaxed slightly bent contrapposto knee on title screen
      const cpKnee = isPreview
        ? (isMage ? (isLeft ? 0.04 : 0.24) : isWarrior ? (isLeft ? 0.18 : 0.04) : (isLeft ? 0.20 : 0.05))
        : (isLeft ? lKneeBend : rKneeBend);
      let knee = speedNorm > 0.05 ? (isLeft ? lKneeBend : rKneeBend) : cpKnee;
      const idleHipX = isPreview
        ? (isMage ? (isLeft ? -0.04 : -0.18) : isWarrior ? (isLeft ? -0.15 : 0.03) : (isLeft ? -0.16 : 0.04))
        : (isLeft ? -0.05 : 0.05);
      let hipRx = speedNorm > 0.05 ? (-stride * 0.68 * speedNorm - 0.10 * speedNorm) : idleHipX;
      let hipRz = isPreview ? (s * 0.048 - cpPelvisRoll * 0.85) : s * 0.022;
      let hipRy = isPreview ? (isMage ? (isLeft ? -0.06 : 0.22) : (isLeft ? -0.16 : 0.12)) : 0;
      if (hpOk) {
        // SOA.Anim's evalTitlePreview preserves the original leg-side labelling (left = -X) for the title
        // diorama; gameplay poses use anatomical left = +X (matching the left arm/shield side).
        const poseLeft = isPreview ? (s === -1) : (s === 1);
        hipRx = numOr(poseLeft ? hp.lHipRx : hp.rHipRx, hipRx);
        hipRy = numOr(poseLeft ? hp.lHipRy : hp.rHipRy, hipRy);
        hipRz = numOr(poseLeft ? hp.lHipRz : hp.rHipRz, hipRz);
        knee = numOr(poseLeft ? hp.lKneeRx : hp.rKneeRx, knee);
      }

      msPush();
      msMulTRS(hipX, 0.0, 0, hipRx, hipRy, hipRz, isMage ? 0.88 : 1.0, 1, isMage ? 0.88 : 1.0);
      if (isMage) {
        msDraw(thighMesh, 'skin_hero', ['white'], skinTint, { ...statusBase, roughness: 0.64, metallic: 0.0, sss: 0.20 });
        msPush();
        msMulTRS(0, -0.14, 0, 0, 0, 0, 0.19, 0.022, 0.20);
        msDraw('cylinder', 'leather_weathered', ['wood_planks'], [0.20, 0.13, 0.09], { ...statusBase, roughness: 0.80 });
        msPop();
      } else if (isWarrior) {
        msDraw(thighMesh, 'steel_burnished', ['metal_dark'], steelTint, { ...statusBase, metallic: 0.86, roughness: 0.32 });
      } else {
        msDraw(thighMesh, 'leather_weathered', ['cloth'], [0.26, 0.18, 0.12], { ...statusBase, roughness: 0.78 });
      }

      // Knee joint (-0.43 exact!)
      msMulTRS(0, -0.43, 0, knee, 0, 0, 1, 1, 1);
      if (isWarrior) {
        msDraw(shinMesh, 'steel_burnished', ['metal_dark'], [steelTint[0] * 0.92, steelTint[1] * 0.92, steelTint[2] * 0.95], { ...statusBase, metallic: 0.86, roughness: 0.30 });
        msPush();
        msMulTRS(0, -0.01, 0.056, 0, 0, 0, 0.068, 0.072, 0.044);
        msDraw('sphere', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.90, roughness: 0.24 });
        msPop();
      } else if (isMage) {
        msDraw(shinMesh, 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.84, roughness: 0.26 });
      } else {
        msDraw(shinMesh, 'leather_weathered', ['wood_planks'], [0.22, 0.15, 0.10], { ...statusBase, roughness: 0.82 });
        msPush();
        msMulTRS(0, -0.045, 0, 0, 0, 0, 0.145, 0.065, 0.155);
        msDraw('cylinder', 'fur_wolf', ['cloth'], furTint, { ...statusBase, roughness: 0.94 });
        msPop();
      }
      msPop();
    }

    // 3) SPINE / TORSO (waist at +0.06 above pelvis -> y = 0.94)
    {
      const fbSx = sprintLean * 0.65 + (isAttacking ? (atkStrike * 0.24 - atkCoil * 0.10) : 0) + breath * 0.010;
      const fbSy = chestTwist + cpSpineYaw;
      const fbSz = cpSpineRoll;
      msMulTRS(0, 0.06, 0,
        hpOk ? numOr(hp.spineRx, fbSx) : fbSx,
        hpOk ? numOr(hp.spineRy, fbSy) : fbSy,
        hpOk ? numOr(hp.spineRz, fbSz) : fbSz,
        1, 1 + breath * 0.012, 1);
    }

    const armorMeshVariant = armorMeshForItem(armorItem);
    if (armorMeshVariant && hasMesh(armorMeshVariant) && !isPreview) {
      drawArmorVariantMesh(armorMeshVariant, steelTint, leatherTint, emeraldTint, statusBase);
      if (armorMeshVariant === 'torso_robe_arcane') {
        msPush();
        msMulTRS(0, 0.00, 0, 0, 0, 0, 0.32, 0.066, 0.23);
        msDraw('cylinder', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.92, roughness: 0.22 });
        msPop();
      }
    } else if (isMage) {
      // Open-neckline Mage ensemble: bare sculpted midriff + bare collarbones/upper chest + open emerald bodice
      // + flowing emerald silk tabard + ornate gold waist belt + proud chased-gold Egyptian pectoral collar!
      msDraw('hero_midriff', 'skin_hero', ['white'], skinTint, { ...statusBase, roughness: 0.62, metallic: 0.0, sss: 0.18 });
      msDraw('hero_clavicle_skin', 'skin_hero', ['white'], skinTint, { ...statusBase, roughness: 0.62, metallic: 0.0, sss: 0.18 });
      msDraw('hero_torso_fem', 'cloth_emerald_silk', ['cloth'], emeraldTint, { ...statusBase, doubleSided: true, roughness: 0.46, metallic: 0.12 });
      msDraw('hero_sorc_skirt', 'cloth_emerald_silk', ['cloth'], emeraldTint, { ...statusBase, doubleSided: true, roughness: 0.48, metallic: 0.10 });
      msPush();
      msMulTRS(0, 0.00, 0, 0, 0, 0, 0.32, 0.066, 0.23);
      msDraw('cylinder', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.92, roughness: 0.22 });
      msPop();
      msPush();
      msMulTRS(0, 0.018, 0.004, 0.03, 0, 0, 1.02, 1.0, 1.02);
      msDraw(hasMesh('hero_mage_collar_gold') ? 'hero_mage_collar_gold' : 'hero_pectoral_collar', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, doubleSided: true, metallic: 0.95, roughness: 0.20 });
      msPop();
    } else if (isWarrior && hasMesh('torso_armored')) {
      msDraw('torso_armored', 'armor_blackened_plate', ['steel_burnished', 'metal_dark'], steelTint, { ...statusBase, doubleSided: true, metallic: 0.90, roughness: 0.28, emissive: statusBase.emissive });
      // Crisp subtle gold filigree chest cross & belt buckle / crest belt overlay
      msPush();
      msMulTRS(0, 0.34, 0.156, -0.06, 0, 0, 0.23, 0.028, 0.022);
      msDraw('cube', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.94, roughness: 0.22 });
      msPop();
      msPush();
      msMulTRS(0, 0.28, 0.152, -0.08, 0, 0, 0.032, 0.30, 0.022);
      msDraw('cube', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.94, roughness: 0.22 });
      msPop();
      if (hasMesh('hero_warrior_crest_belt')) {
        msPush();
        msMulTRS(0, 0.0, 0.0, 0, 0, 0, 1.0, 1.0, 1.0);
        msDraw('hero_warrior_crest_belt', 'metal_bronze_etched', ['gold_filigree', 'gold_trim'], goldTint, { ...statusBase, doubleSided: true, metallic: 0.92, roughness: 0.24 });
        msPop();
      }
    } else if (isArcher && hasMesh('torso_archer')) {
      msDraw('torso_archer', 'leather_weathered', ['cloth'], leatherTint, { ...statusBase, doubleSided: true, roughness: 0.78, metallic: 0.06 });
      // Highlighted wolf fur mantle / ranger hood-mantle overlay across shoulders
      msPush();
      msMulTRS(0, 0.42, -0.01, 0.04, 0, 0, 0.88, 0.95, 0.92);
      msDraw(hasMesh('hero_archer_hood_mantle') ? 'hero_archer_hood_mantle' : 'hero_wolf_mantle', 'fur_wolf', ['cloth'], furTint, { ...statusBase, roughness: 0.94, metallic: 0.0 });
      msPop();
    } else {
      msDraw(isMage ? 'hero_torso_fem' : 'hero_torso_male', isWarrior ? 'armor_blackened_plate' : isMage ? 'cloth_emerald_silk' : 'leather_weathered', isWarrior ? ['steel_burnished', 'metal_dark'] : ['cloth'], isWarrior ? steelTint : isMage ? emeraldTint : leatherTint, isWarrior ? { ...statusBase, metallic: 0.90, roughness: 0.28 } : statusBase);
    }

    // 4) DYNAMIC FLOWING CLOAK (Warrior & Archer)
    if (!isMage) {
      const capeAmp = 0.08 + speedNorm * 0.56 + Math.sin(timeVal * 4.2 + breathPhase) * (0.04 + speedNorm * 0.16);
      const cloakRx = hpOk ? numOr(hp.cloakRx, capeAmp) : capeAmp;
      const cloakRz = hpOk ? numOr(hp.cloakRz, 0) : 0;
      msPush();
      msMulTRS(0, isWarrior ? 0.44 : 0.46, -0.125, cloakRx, 0, cloakRz, isWarrior ? 0.96 : 0.86, 0.96, 1.0);
      msDraw(hasMesh('cloak') ? 'cloak' : 'hero_cape_upper', isWarrior ? 'cloth_crimson_velvet' : 'cloth_ranger_cloak', ['cloth'], cloakTint, { ...statusBase, doubleSided: true, roughness: 0.88, metallic: 0.02 });
      msPop();
    }

    // 5) HEAD + MATCHED HAIR / HELM (exact 02_meshes.js shared origin!)
    msPush();
    const headYaw = isPreview ? (isWarrior ? -0.16 : isArcher ? 0.20 : 0.09 + Math.sin(timeVal * 0.55) * 0.06) : -chestTwist * 0.55;
    const headRoll = isPreview ? (isMage ? -0.045 : isWarrior ? 0.032 : 0.038) : 0;
    const headY = isMage ? 0.465 : 0.505;
    const headPitchFb = -sprintLean * 0.52 - breath * 0.012;
    msMulTRS(0, headY, 0.0,
      hpOk ? numOr(hp.headRx, headPitchFb) : headPitchFb,
      hpOk ? numOr(hp.headRy, headYaw) : headYaw,
      hpOk ? numOr(hp.headRz, headRoll) : headRoll,
      1, 1, 1);
    const faceTexKey = isWarrior ? 'face_warrior' : isMage ? 'face_mage' : 'face_archer';
    const hasDedicatedFace = hasTex(faceTexKey);
    const headSkinTint = (isPreview && isWarrior)
      ? (hasDedicatedFace ? [0.78, 0.72, 0.68] : [0.14, 0.11, 0.10])
      : (isPreview && isArcher)
        ? (hasDedicatedFace ? [0.88, 0.82, 0.78] : [skinTint[0] * 0.72, skinTint[1] * 0.70, skinTint[2] * 0.72])
        : (hasDedicatedFace ? [0.94, 0.88, 0.84] : skinTint);
    msDraw(useSculpt ? 'head_human' : 'hero_head_sculpt', faceTexKey, ['skin_hero', 'white'], headSkinTint, {
      ...statusBase,
      roughness: hasDedicatedFace ? 0.54 : ((isPreview && isWarrior) ? 0.85 : 0.62),
      metallic: 0.0,
      sss: hasDedicatedFace ? 0.42 : ((isPreview && isWarrior) ? 0.0 : 0.14)
    });

    // Hair & Helms anchored at EXACT same origin (0,0,0) as head_human!
    // Carved brow ridges & deeply recessed eye sockets catch natural chiaroscuro shadow (ZERO painted black dot-eyes!)
    const helmSub = helmItem ? helmItem.subtype : null;
    if (isMage) {
      msDraw(hasMesh('hair_sorceress') ? 'hair_sorceress' : 'hero_hair_long', 'hair_sorceress', ['cloth'], [0.048, 0.040, 0.040], { ...statusBase, doubleSided: true, roughness: 0.36, metallic: 0.08 });
      if (hasMesh('helm_circlet')) {
        msDraw('helm_circlet', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.94, roughness: 0.22 });
      }
      // Unify Mage gameplay head with Campfire Sorceress: conical wizard hat only when wanted mesh/subtype says so
      if (!isPreview && helmMeshWanted !== 'helm_circlet') {
        if (helmMeshWanted === 'helm_wizard' || helmSub === 'wizard') {
          drawHelmByMesh('helm_wizard', eqHelmTint || [0.14, 0.12, 0.20], statusBase, emeraldTint);
        } else if (helmMeshWanted) {
          drawHelmByMesh(helmMeshWanted, eqHelmTint || emeraldTint, statusBase, emeraldTint);
        }
      }
    } else if (isArcher) {
      msDraw(hasMesh('hair_ranger') ? 'hair_ranger' : 'hero_hair_ranger', 'hair_sorceress', ['cloth'], [0.11, 0.095, 0.085], { ...statusBase, doubleSided: true, roughness: 0.46, metallic: 0.04 });
      if (isPreview) {
        // Title screen Ranger: shadowy ranger hood framing her face cleanly (D2R Campfire group ref)
        if (hasMesh('helm_hood')) {
          msDraw('helm_hood', 'cloth_ranger_cloak', ['cloth'], [0.16, 0.14, 0.12], { ...statusBase, roughness: 0.88, metallic: 0.02 });
        }
      } else if (helmMeshWanted && hasMesh(helmMeshWanted)) {
        drawHelmByMesh(helmMeshWanted, eqHelmTint || cloakTint, statusBase, cloakTint);
      }
    } else {
      // Title screen Warrior: dark hammered-steel horned warhelm (D2R Campfire Warrior armor ref!)
      if (isPreview && hasMesh('helm_horned')) {
        msDraw('helm_horned', 'steel_burnished', ['iron_forged', 'metal_dark'], [0.38, 0.40, 0.46], { ...statusBase, metallic: 0.92, roughness: 0.28 });
      } else {
        msDraw(hasMesh('hair_warrior') ? 'hair_warrior' : 'hero_hair_short', 'hair_sorceress', ['cloth'], [0.055, 0.045, 0.040], { ...statusBase, roughness: 0.56 });
        if (!isPreview && helmMeshWanted && hasMesh(helmMeshWanted)) {
          drawHelmByMesh(helmMeshWanted, eqHelmTint || steelTint, statusBase, steelTint);
        }
      }
    }
    msPop(); // end head

    // 6) SHOULDERS & PAULDRONS + ARMS (Right Weapon = -X, Left Shield/Support = +X)
    const shX = isWarrior ? 0.220 : isArcher ? 0.198 : 0.178;
    const shY = isMage ? 0.362 : isArcher ? 0.435 : 0.422;

    if (isWarrior) {
      for (const s of [-1, 1]) {
        msPush();
        msMulTRS(s * shX, shY + 0.025, 0, 0, 0, s * -0.18, 0.92, 0.92, 0.92);
        msDraw(hasMesh('pauldron') ? 'pauldron' : 'hero_pauldron_sleek', 'steel_burnished', ['metal_dark'], steelTint, { ...statusBase, doubleSided: true, metallic: 0.90, roughness: 0.26 });
        msPop();
      }
    }

    const uaMesh = useSculpt ? 'upper_arm' : 'hero_upper_arm';
    const faMesh = useSculpt ? 'forearm_gauntlet' : 'hero_forearm';

    // ---- RIGHT ARM (-X): Weapon Arm ----
    let rShRx = -0.16, rShRy = 0.0, rShRz = -0.14, rElbRx = -0.55;
    if (isPreview) {
      if (isMage) {
        // Angled outward & slightly forward so the glowing amethyst orb is framed cleanly beside her shoulder
        // and NEVER clipped or swallowed by the title roof awning/lintel!
        rShRx = -0.22; rShRy = 0.18; rShRz = -0.32; rElbRx = -0.76;
      } else if (isWarrior) {
        rShRx = -0.16; rShRy = 0.04; rShRz = -0.24; rElbRx = -0.38;
      } else {
        rShRx = -0.14; rShRy = 0.08; rShRz = -0.18; rElbRx = -0.34;
      }
    } else if (isAttacking) {
      if (isRanged) {
        rShRx = -1.18 - atkCoil * 0.22 + atkStrike * 0.12; rShRz = -0.20; rElbRx = -1.35 + atkStrike * 0.55;
      } else if (isStaff) {
        rShRx = -0.52 - atkCoil * 0.95 + atkStrike * 0.42; rElbRx = -0.65 - atkCoil * 0.25 + atkStrike * 0.35;
      } else if (combo === 0) {
        rShRx = -0.45 - atkCoil * 1.15 + atkStrike * 1.35; rShRy = -atkCoil * 0.8 + atkStrike * 1.1; rShRz = -0.45 + atkStrike * 0.25; rElbRx = -0.55 - atkCoil * 0.45 + atkStrike * 0.35;
      } else if (combo === 1) {
        rShRx = -0.65 - atkCoil * 0.7 + atkStrike * 0.9; rShRy = atkCoil * 0.9 - atkStrike * 1.3; rShRz = 0.25 - atkStrike * 0.65; rElbRx = -0.42;
      } else {
        rShRx = -0.35 - atkCoil * 2.15 + atkStrike * 2.55; rShRz = -0.1; rElbRx = -0.55 + atkStrike * 0.45;
      }
    } else {
      rShRx = -0.16 - rSwing * 0.48 * speedNorm;
      rElbRx = -0.48 - Math.max(0, rSwing) * 0.52 * speedNorm;
    }

    let rElbRz = 0;
    if (hpOk) {
      rShRx = numOr(hp.rShRx, rShRx);
      rShRy = numOr(hp.rShRy, rShRy);
      rShRz = numOr(hp.rShRz, rShRz);
      rElbRx = numOr(hp.rElbRx, rElbRx);
      rElbRz = numOr(hp.rElbRz, 0);
    }
    const bowInLeftHand = isRanged && ((hpOk && !!hp.bowInLeftHand) || isPreview);
    // SOA.Anim wepOffX/Y/Z are ABSOLUTE local positions in the hand/forearm fist palm center (0, -0.264, 0.018)
    const wepPosX = hpOk ? numOr(hp.wepOffX, 0) : 0;
    const wepPosY = hpOk ? numOr(hp.wepOffY, -0.264) : -0.264;
    const wepPosZ = hpOk ? numOr(hp.wepOffZ, 0.018) : 0.018;

    msPush();
    msMulTRS(-shX, shY, 0, rShRx, rShRy, rShRz, isMage ? 0.84 : 0.96, 1, isMage ? 0.84 : 0.96);
    if (isMage) {
      // Bare warm upper arm + chased-gold bicep cuff band (cleanly exposed Sorceress silhouette!)
      msDraw(uaMesh, 'skin_hero', ['white'], skinTint, { ...statusBase, metallic: 0.0, roughness: 0.62, sss: 0.16 });
      msPush();
      msMulTRS(0, -0.135, 0, 0, 0, 0, 0.128, 0.026, 0.128);
      msDraw('cylinder', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.92, roughness: 0.22 });
      msPop();
    } else {
      msDraw(uaMesh, isWarrior ? 'steel_burnished' : 'leather_weathered', isWarrior ? ['metal_dark'] : ['cloth'], isWarrior ? steelTint : leatherTint, { ...statusBase, metallic: isWarrior ? 0.86 : 0.06, roughness: isWarrior ? 0.30 : 0.64 });
    }
    msMulTRS(0, -0.30, 0, rElbRx, 0, rElbRz, 1, 1, 1);
    msDraw(faMesh, isWarrior ? 'steel_burnished' : isMage ? 'gold_filigree' : 'leather_weathered', isWarrior ? ['metal_dark'] : isMage ? ['gold_trim'] : ['wood_planks'], isWarrior ? steelTint : isMage ? goldTint : [0.24, 0.17, 0.12], { ...statusBase, metallic: isWarrior || isMage ? 0.88 : 0.08, roughness: isWarrior || isMage ? 0.26 : 0.78 });

    // Weapon attached directly to forearm_gauntlet fist palm center (0, -0.264, 0.018)
    if (wSubtype && !bowInLeftHand) {
      const wepEm = isPreview ? [0, 0, 0] : getRarityEmissive(wepItem, timeVal);
      msPush();
      if (isMage && isStaff) {
        // Dark gnarled twisted wood staff planted cleanly on dirt (-0.92 butt) with glowing amethyst orb at (0, 0.86, 0)
        const staffFx = isPreview ? 1.16 : 1.08, staffFy = isPreview ? 0.12 : 0, staffFz = isPreview ? 0.34 : 0;
        const staffPx = hpOk ? numOr(hp.wepOffX, 0) : 0;
        const staffPy = hpOk ? numOr(hp.wepOffY, -0.264) : -0.264;
        const staffPz = hpOk ? numOr(hp.wepOffZ, 0.018) : 0.018;
        const staffScale = isPreview ? 0.92 : 0.94;
        msMulTRS(
          staffPx, staffPy, staffPz,
          hpOk ? numOr(hp.wepRx, staffFx) : staffFx,
          hpOk ? numOr(hp.wepRy, staffFy) : staffFy,
          hpOk ? numOr(hp.wepRz, staffFz) : staffFz,
          staffScale, staffScale, staffScale);
        if (enchCol) captureEnchantBlade(msTop(), 0.92, enchCol);
        if (!isShadowPass && !isPreview) pushEntityTrail(hero, 0.15, 0.92, heroTrailCol, hpOk && !!hp.isSwingTrailActive);
        msDraw(hasMesh('weapon_staff') ? 'weapon_staff' : 'hero_twisted_staff', 'staff_gnarled_bark', ['wood_twisted_staff', 'wood_planks'], eqWepTint || [0.32, 0.24, 0.17], { ...statusBase, roughness: 0.78, metallic: 0.04, emissive: [0, 0, 0] });
        msMulTRS(0, 0.86, 0, 0, timeVal * 1.4, 0, 0.78, 0.78, 0.78);
        if (isPreview) {
          const m = msTop();
          titleOrbWorld[0] = m[12]; titleOrbWorld[1] = m[13]; titleOrbWorld[2] = m[14];
        }
        msDraw(hasMesh('orb_crystal') ? 'orb_crystal' : 'sphere', 'crystal_arcane', ['white'], [0.44, 0.16, 0.72], { emissive: [0.68, 0.18, 1.24], metallic: 0.18, roughness: 0.12 });
      } else if (isRanged) {
        msMulTRS(
          hpOk ? numOr(hp.wepOffX, 0) : 0,
          hpOk ? numOr(hp.wepOffY, -0.264) : -0.264,
          hpOk ? numOr(hp.wepOffZ, 0.018) : 0.018,
          hpOk ? numOr(hp.wepRx, 1.15) : 1.15,
          hpOk ? numOr(hp.wepRy, 0) : 0,
          hpOk ? numOr(hp.wepRz, 0) : 0,
          0.92, 0.92, 0.92);
        if (enchCol) captureEnchantBlade(msTop(), 0.82, enchCol);
        msDraw(getWeaponMeshName(wSubtype), 'wood_bow_yew', ['wood_twisted_staff', 'wood_planks'], eqWepTint || [0.34, 0.24, 0.16], { ...statusBase, emissive: wepEm, roughness: 0.76, metallic: 0.03, meshFallback: 'hero_recurve_bow' });
      } else {
        const wepMesh = getWeaponMeshName(wSubtype);
        const wepDefRx = isPreview ? 0.98 : (1.12 + atkStrike * 0.42);
        const wepDefRz = isPreview ? 0.26 : 0;
        const heroTrailTip = wSubtype === 'greatsword' ? 1.55 : (isStaff ? 0.92 : 1.05);
        msMulTRS(
          wepPosX, wepPosY, wepPosZ,
          hpOk ? numOr(hp.wepRx, wepDefRx) : wepDefRx,
          hpOk ? numOr(hp.wepRy, 0) : 0,
          hpOk ? numOr(hp.wepRz, wepDefRz) : wepDefRz,
          0.90, 0.90, 0.90);
        if (enchCol) captureEnchantBlade(msTop(), heroTrailTip, enchCol);
        if (!isShadowPass && !isPreview) pushEntityTrail(hero, 0.15, heroTrailTip, heroTrailCol, hpOk && !!hp.isSwingTrailActive);
        msDraw(wepMesh, 'blade_damascus_steel', ['steel_burnished', 'metal_dark'], eqWepTint || [0.58, 0.62, 0.68], { ...statusBase, emissive: wepEm, metallic: 0.94, roughness: 0.20 });
      }
      msPop();
    }
    msPop(); // end right arm

    // ---- LEFT ARM (+X): Shield / Support Arm (or two-handed bow hand when aiming!) ----
    let lShRx = -0.16, lShRy = 0.0, lShRz = 0.14, lElbRx = -0.52, lElbRz = 0;
    const isShield = offSub === 'shield' || offSub === 'tower_shield';
    if (isPreview) {
      if (isMage) {
        lShRx = -0.44; lShRy = -0.28; lShRz = 0.12; lElbRx = -0.88;
      } else if (isWarrior) {
        lShRx = -0.28; lShRy = -0.18; lShRz = 0.14; lElbRx = -0.68;
      } else {
        lShRx = -0.14; lShRy = -0.06; lShRz = 0.14; lElbRx = -0.26;
      }
    } else if (isAttacking && isMage) {
      lShRx = -0.95 - atkStrike * 0.35; lElbRx = -0.55;
    } else if (isShield) {
      lShRx = -0.44 + lSwing * 0.18 * speedNorm; lElbRx = -0.68;
    } else {
      lShRx = -0.16 - lSwing * 0.48 * speedNorm;
      lElbRx = -0.48 - Math.max(0, lSwing) * 0.52 * speedNorm;
    }
    if (hpOk) {
      lShRx = numOr(hp.lShRx, lShRx);
      lShRy = numOr(hp.lShRy, lShRy);
      lShRz = numOr(hp.lShRz, lShRz);
      lElbRx = numOr(hp.lElbRx, lElbRx);
      lElbRz = numOr(hp.lElbRz, 0);
    }

    msPush();
    msMulTRS(shX, shY, 0, lShRx, lShRy, lShRz, isMage ? 0.84 : 0.96, 1, isMage ? 0.84 : 0.96);
    if (isMage) {
      msDraw(uaMesh, 'skin_hero', ['white'], skinTint, { ...statusBase, metallic: 0.0, roughness: 0.62, sss: 0.16 });
      msPush();
      msMulTRS(0, -0.135, 0, 0, 0, 0, 0.128, 0.026, 0.128);
      msDraw('cylinder', 'gold_filigree', ['gold_trim'], goldTint, { ...statusBase, metallic: 0.92, roughness: 0.22 });
      msPop();
    } else {
      msDraw(uaMesh, isWarrior ? 'steel_burnished' : 'leather_weathered', isWarrior ? ['metal_dark'] : ['cloth'], isWarrior ? steelTint : leatherTint, { ...statusBase, metallic: isWarrior ? 0.86 : 0.06, roughness: isWarrior ? 0.30 : 0.64 });
    }
    msMulTRS(0, -0.30, 0, lElbRx, 0, lElbRz, 1, 1, 1);
    msDraw(faMesh, isWarrior ? 'steel_burnished' : isMage ? 'gold_filigree' : 'leather_weathered', isWarrior ? ['metal_dark'] : isMage ? ['gold_trim'] : ['wood_planks'], isWarrior ? steelTint : isMage ? goldTint : [0.24, 0.17, 0.12], { ...statusBase, metallic: isWarrior || isMage ? 0.88 : 0.08, roughness: isWarrior || isMage ? 0.26 : 0.78 });

    if (isShield) {
      const shDefRx = isPreview ? 0.84 : 1.22, shDefRy = isPreview ? 0.58 : 0.48, shDefRz = -0.04;
      msPush();
      msMulTRS(0.068, -0.16, 0.038,
        hpOk ? numOr(hp.shieldRx, shDefRx) : shDefRx,
        hpOk ? numOr(hp.shieldRy, shDefRy) : shDefRy,
        hpOk ? numOr(hp.shieldRz, shDefRz) : shDefRz,
        0.92, 0.92, 0.92);
      const shieldMesh = getOffhandMeshName(offSub) || 'hero_kite_shield';
      msDraw(shieldMesh, 'shield_crusader_embossed', ['shield_crest', 'steel_burnished', 'metal_dark'], eqOffTint || [0.58, 0.56, 0.54], { ...statusBase, doubleSided: true, metallic: 0.84, roughness: 0.30, meshFallback: 'hero_kite_shield' });
      msPop();
    }

    // True Two-Handed Archery: recurve bow / crossbow braced forward in the LEFT hand (+X) while right hand draws!
    if (bowInLeftHand) {
      const bowEm = isPreview ? [0, 0, 0] : getRarityEmissive(wepItem, timeVal);
      msPush();
      msMulTRS(
        hpOk ? numOr(hp.wepOffX, 0) : 0,
        hpOk ? numOr(hp.wepOffY, -0.264) : -0.264,
        hpOk ? numOr(hp.wepOffZ, 0.018) : 0.018,
        hpOk ? numOr(hp.wepRx, 1.15) : 1.15,
        hpOk ? numOr(hp.wepRy, 0) : 0,
        hpOk ? numOr(hp.wepRz, 0) : 0,
        0.92, 0.92, 0.92);
      if (enchCol) captureEnchantBlade(msTop(), 0.82, enchCol);
      msDraw(getWeaponMeshName(wSubtype), 'wood_bow_yew', ['wood_twisted_staff', 'wood_planks'], eqWepTint || [0.34, 0.24, 0.16], { ...statusBase, emissive: bowEm, roughness: 0.76, metallic: 0.03, meshFallback: 'hero_recurve_bow' });
      msPop();
    }
    msPop(); // end left arm

    // Quiver slung across Archer's back OR compact leather-bound grimoire tucked tightly at Mage's left hip!
    if (offSub === 'quiver') {
      msPush();
      msMulTRS(-0.04, 0.26, -0.15, 0.12, 0, 0.48, 0.72, 0.72, 0.72);
      msDraw('offhand_quiver', 'leather_weathered', ['wood_planks'], eqOffTint || [0.34, 0.24, 0.16], { ...statusBase, roughness: 0.80 });
      msPop();
    } else if (offSub === 'focus' && !isPreview) {
      // Compact dark leather grimoire + engraved bronze clasp tucked tightly at left hip (ZERO bright floating lilac slab!)
      msPush();
      msMulTRS(0.21, -0.01, 0.09, 0.14 + lSwing * 0.05 * speedNorm, 0.45, -0.24, 0.64, 0.64, 0.64);
      msDraw('offhand_focus', 'leather_weathered', ['wood_planks'], [0.24, 0.16, 0.11], { ...statusBase, roughness: 0.82, metallic: 0.06, emissive: [0, 0, 0] });
      msMulTRS(0.01, 0.0, 0.036, 0, 0, 0, 0.058, 0.058, 0.014);
      msDraw('cube', 'bronze_engraved', ['gold_trim'], [0.64, 0.48, 0.22], { ...statusBase, metallic: 0.86, roughness: 0.30, emissive: [0, 0, 0] });
      msPop();
    }
  }

  // --------------------------------------------------------------------------
  // Enemy Rendering (with Hit Flinch, Smooth Death Collapse, Bespoke Textures!)
  // --------------------------------------------------------------------------
  // Wrapper: gives Azrael, Lord of Ash a temporary molten volcanic rim flash so his horned skull,
  // rib plates & tattered wings separate unmistakably from the volcanic gloom (restores state afterwards).
  function drawEnemy(e, timeVal) {
    if (!e || (e.hp !== undefined && e.hp <= 0 && !e.dying)) return;
    const eType = String(e.meshType || e.typeId || e.type || e.kind || e.archetype || 'skeleton').toLowerCase();
    const eIsDread = eType.includes('dreadlord') || eType.includes('dread_lord');
    if (!eIsDread || isShadowPass) { drawEnemyInner(e, timeVal); return; }
    const prevR = curRimColor[0], prevG = curRimColor[1], prevB = curRimColor[2], prevStr = curRimStrength;
    gl.useProgram(progPBR.prog);
    gl.uniform3f(progPBR.u.u_rimColor, 1.0, 0.40, 0.08);
    gl.uniform1f(progPBR.u.u_rimStrength, 0.78);
    curRimStrength = 0.78;
    try {
      drawEnemyInner(e, timeVal);
    } finally {
      curRimStrength = prevStr;
      gl.useProgram(progPBR.prog);
      gl.uniform3f(progPBR.u.u_rimColor, prevR, prevG, prevB);
      gl.uniform1f(progPBR.u.u_rimStrength, prevStr);
    }
  }

  function drawEnemyInner(e, timeVal) {
    if (!e || (e.hp !== undefined && e.hp <= 0 && !e.dying)) return;
    const type = String(e.meshType || e.typeId || e.type || e.kind || e.archetype || 'skeleton').toLowerCase();
    const isBoss = !!(e.isBoss || type === 'archbishop' || type === 'plague_warden' || type === 'dread_lord' || type.includes('boss_'));
    const isElite = !!(e.isElite || e.elite);
    const scale = e.scale || (isBoss ? 1.55 : isElite ? 1.18 : 1.0);
    const angle = e.angle !== undefined ? e.angle : (e.ry !== undefined ? e.ry : (e.facing || 0));
    const speedMag = e.moving ? 1 : Math.min(1, Math.hypot(e.vx || 0, e.vz || 0) * 0.3);
    const runC = ((e.anim && e.anim.runCycle) || e.animTime || timeVal) * 7.8;
    const swing = Math.sin(runC) * 0.55 * speedMag;
    const eSwing = (e.anim && e.anim.swing > 0) ? Math.sin(e.anim.swing * Math.PI) : ((e.anim && e.anim.swingProgress > 0) ? Math.sin(e.anim.swingProgress * Math.PI) : 0);
    const atk = eSwing > 0 ? eSwing : (e.attackAnim > 0 ? Math.sin(Math.min(1, e.attackAnim * 3.5) * Math.PI) : 0);
    const eFlash = Math.max(e.hitFlash || 0, e.hurtFlash || 0, e.hitFlinch || 0, (e.anim && e.anim.hitFlash) || 0);
    const flash = eFlash > 0 ? Math.min(1, eFlash * 4.0) : 0;
    const flinchTilt = eFlash > 0 ? -Math.min(0.32, eFlash * 1.4) : 0;
    const deathP = e.dying ? M.clamp(e.deathProgress !== undefined ? e.deathProgress : (1.0 - Math.max(0, e.deathTimer || 0) / 0.65), 0, 1) : 0;
    const deathRx = deathP * -1.48;
    const deathY = deathP * 0.16;

    const freeze = (e.freezeTimer > 0 || e.frozen > 0 || (e.status && (e.status.freeze > 0 || e.status.chill > 0))) ? 1.0 : 0;
    const poison = (e.poisonTimer > 0 || e.poisoned > 0 || (e.status && e.status.poison > 0)) ? 1.0 : 0;
    const tint = (e.colorTint || e.color) ? toRGB(e.colorTint || e.color) : null;
    const opts = { flash, freeze, poison, worldMacro: 0.12, isWorld: false };

    // Multi-part attack windup & telegraph glint parameters (safe defaults when absent!)
    const phase = (e.x || 0) * 1.7 + (e.z || 0) * 1.3;
    const wRem = e.windupTimer > 0 ? e.windupTimer : 0;
    const wDur = e.windupDuration > 0 ? e.windupDuration : 0.65;
    const windupP = wRem > 0 ? M.clamp(1.0 - wRem / Math.max(0.05, wDur), 0, 1) : 0;
    const wCoil = windupP > 0 ? Math.sin(windupP * Math.PI * 0.5) : 0;
    const wStyle = String(e.windupStyle || '').toLowerCase();
    const glintVal = typeof e.telegraphGlint === 'number'
      ? M.clamp(e.telegraphGlint, 0, 1.5)
      : (e.telegraphGlint ? 1.0 : 0);

    const isDreadLord = type.includes('dreadlord') || type.includes('dread_lord');
    const isArchbishop = type.includes('archbishop');
    const isWarden = type.includes('warden');
    const isImp = type.includes('imp');

    // Generic enemy pose (SOA.AnimEnemies.evalEnemyPose) — bosses fetch their own bespoke poses below
    const genPose = (!isDreadLord && !isArchbishop && !isWarden) ? getEnemyPose(e, 'enemy', timeVal) : null;
    const poseOk = !!genPose;

    if (poseOk) {
      // Root transform: smooth spring root pitch/roll/Y + hover lift + squash/stretch + multi-stage death root pitch
      const gRootPitch = numOr(genPose.rootPitch, 0) + numOr(genPose.deathRootPitch, 0);
      const gRootRoll = numOr(genPose.rootRoll, 0);
      const gRootY = (e.y || 0) + numOr(genPose.rootYOff, 0) + numOr(genPose.hoverY, 0);
      const gSqXZ = clampPoseVal(genPose.stretchXZ, 0.25, 2.4, 1);
      const gSqY = clampPoseVal(genPose.squashY, 0.25, 2.4, 1);
      M.mat4TRS(matChar, e.x || 0, gRootY, e.z || 0, gRootPitch, angle, gRootRoll, scale * gSqXZ, scale * gSqY, scale * gSqXZ);
    } else {
      M.mat4TRS(matChar, e.x || 0, (e.y || 0) + deathY, e.z || 0, deathRx + flinchTilt * 0.45, angle, 0, scale, scale, scale);
    }
    // Menacing crimson-amber spider eyes (no neon-mint glow!) vs sickly plague-green / ghostly blue / ember-orange
    const eyeGlow = type.includes('spider') ? [2.4, 0.28, 0.08] : isBoss ? [2.6, 0.45, 0.10] : type.includes('plague') || type.includes('poison') ? [0.25, 2.2, 0.65] : type.includes('wraith') || type.includes('mage') ? [0.35, 1.4, 2.6] : [2.2, 0.42, 0.12];

    const isStaggered = !!(e.staggerTimer > 0 || (e.anim && e.anim.state === 'stagger'));

    // Multi-stage death collapse deltas (additive to base pose; pose already encodes all base motion)
    const dPelvisDrop = poseOk ? numOr(genPose.deathPelvisDrop, 0) : 0;
    const dKneeBend = poseOk ? numOr(genPose.deathKneeBend, 0) : 0;
    const dTorsoPitch = poseOk ? numOr(genPose.deathTorsoPitch, 0) : 0;
    const dTorsoRoll = poseOk ? numOr(genPose.deathTorsoRoll, 0) : 0;
    const dTorsoYaw = poseOk ? numOr(genPose.deathTorsoYaw, 0) : 0;
    const dArmSplay = poseOk ? numOr(genPose.deathArmSplay, 0) : 0;
    const dHeadSnap = poseOk ? numOr(genPose.deathHeadSnap, 0) : 0;

    if (isDreadLord) {
      // Azrael, Lord of Ash — menacing bent-elbow battle stance, obsidian armor, rune greatsword, kneeling stagger!
      const azSkin = [0.14, 0.10, 0.12];
      const obsArmor = [0.16, 0.15, 0.19];
      const breathe = Math.sin(timeVal * 2.2) * 0.03;
      const stagDrop = isStaggered ? -0.36 : 0.0;
      const stagHunch = isStaggered ? 0.50 : 0.14;
      const wingBreath = Math.sin(timeVal * 2.2) * 0.08;
      const azPose = getEnemyPose(e, 'azrael', timeVal);

      if (azPose) {
        // ---- Azrael driven by SOA.AnimEnemies.evalAzraelPose ----
        const azRootPitch = numOr(azPose.rootPitch, 0);
        const azRootRoll = numOr(azPose.rootRoll, 0);
        const azRootYOff = numOr(azPose.rootYOff, 0);
        M.mat4TRS(matChar, e.x || 0, (e.y || 0) + azRootYOff, e.z || 0, azRootPitch, angle, azRootRoll, scale, scale, scale);
        msReset(matChar);
        const azPelvisY = resolvePelvisY(azPose.pelvisY, 0.94, 0.94 + Math.abs(swing) * 0.04 + stagDrop);
        msMulTRS(0, azPelvisY, 0,
          numOr(azPose.pelvisRx, 0), numOr(azPose.pelvisRy, 0), numOr(azPose.pelvisRz, 0), 1, 1, 1);

        // Articulated obsidian legs & greaves (exact 0.43 knee / 0.44 shin proportions)
        for (const s of [-1, 1]) {
          const isLeftLeg = s === 1;
          const hipRx = numOr(isLeftLeg ? azPose.lHipRx : azPose.rHipRx, isStaggered ? -0.68 : (s * swing * 0.55 - 0.10));
          const kneeRx = numOr(isLeftLeg ? azPose.lKneeRx : azPose.rKneeRx, isStaggered ? 1.15 : Math.max(0.18, -s * swing * 0.4 + 0.20));
          msPush();
          msMulTRS(s * 0.30, 0.0, 0, hipRx, s * -0.10, s * 0.08, 1.15, 1.05, 1.15);
          msDraw('hero_thigh', 'flesh_demon', ['obsidian_wall', 'stone_wall'], azSkin, { ...opts, roughness: 0.56 }, ['obsidian_wall']);
          msMulTRS(0, -0.43, 0, kneeRx, 0, 0, 1, 1, 1);
          msDraw('hero_shin', 'obsidian_wall', ['iron_forged', 'metal_dark'], obsArmor, { ...opts, metallic: 0.72, roughness: 0.34 });
          msPop();
        }

        // Hunched torso carapace + recessed molten sternum vents + dynamic bat wings
        msMulTRS(0, 0.34 + breathe, 0.02,
          numOr(azPose.spineRx, stagHunch + atk * 0.28 + flinchTilt),
          numOr(azPose.spineRy, isStaggered ? 0.08 : -atk * 0.30),
          numOr(azPose.spineRz, 0),
          1.12, 1.10, 1.12);
        msDraw('demon_body', 'obsidian_wall', ['iron_forged', 'metal_dark'], [0.11, 0.11, 0.13], { ...opts, doubleSided: true, roughness: 0.34, metallic: 0.62, emissive: [0.012, 0.003, 0.001] });
        {
          const ventEm = [1.9, 0.48, 0.06];
          msPush();
          msMulTRS(0, 0.30, 0.30, 0.06, 0, 0, 0.034, 0.26, 0.022);
          msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: ventEm, noRim: true });
          msPop();
          msPush();
          msMulTRS(-0.17, 0.16, 0.27, 0.06, 0, 0.38, 0.028, 0.18, 0.020);
          msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: [1.5, 0.36, 0.05], noRim: true });
          msPop();
          msPush();
          msMulTRS(0.17, 0.16, 0.27, 0.06, 0, -0.38, 0.028, 0.18, 0.020);
          msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: [1.5, 0.36, 0.05], noRim: true });
          msPop();
        }
        // Bat wings: wingFlare (additive X-spread scale delta), wingPitch (fold/unfurl), wingSweep (Y-yaw)
        const wingSX = clampPoseVal((numOr(azPose.wingFlare, 0.15) + 1.0) * 0.96, 0.32, 2.8, 1.06);
        const wingPitch = numOr(azPose.wingPitch, -0.06 + wingBreath);
        const wingSweep = numOr(azPose.wingSweep, 0);
        msPush();
        msMulTRS(0, 0.02, -0.04, wingPitch, wingSweep, 0, wingSX, 1.06, 1.06);
        msDraw('demon_wings', 'cloth', ['obsidian_wall'], [0.045, 0.036, 0.048], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0 });
        msPop();

        // Skull helm + molten ember eyes
        msPush();
        msMulTRS(0, 0.78, 0.18,
          numOr(azPose.headRx, isStaggered ? 0.42 : (0.04 + flinchTilt * 0.5)),
          numOr(azPose.headRy, 0), numOr(azPose.headRz, 0),
          1.24, 1.24, 1.24);
        msDraw('demon_head', 'obsidian_wall', ['iron_forged', 'metal_dark'], [0.11, 0.11, 0.13], { ...opts, roughness: 0.32, metallic: 0.64, emissive: [0.012, 0.003, 0.001] });
        msMulTRS(0, 0.04, 0.24, 0, 0, 0, 0.15, 0.042, 0.045);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: [2.8, 0.65, 0.10] });
        msPop();

        // Right arm (-X): notched obsidian greatsword with crimson-orange rune fuller
        msPush();
        msMulTRS(-0.68, 0.46, 0.06,
          numOr(azPose.rShRx, isStaggered ? -0.18 : (-0.52 - atk * 1.15)),
          numOr(azPose.rShRy, -0.22),
          numOr(azPose.rShRz, -0.28),
          1.08, 1.08, 1.08);
        msDraw('hero_upper_arm', 'obsidian_wall', ['iron_forged'], obsArmor, { ...opts, metallic: 0.68, roughness: 0.34 });
        msMulTRS(0, -0.29, 0, numOr(azPose.rElbRx, isStaggered ? -0.45 : (-0.88 + atk * 0.45)), 0, 0.14, 1, 1, 1);
        msDraw('hero_forearm', 'iron_forged', ['metal_dark'], obsArmor, { ...opts, metallic: 0.84, roughness: 0.30 });
        msMulTRS(0, -0.264, 0.022,
          numOr(azPose.wepRx, isStaggered ? 1.65 : (1.18 + atk * 0.38 - wCoil * 0.42)),
          numOr(azPose.wepRy, 0.10),
          numOr(azPose.wepRz, -0.16),
          1.48, 1.48, 1.48);
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.95, 0, glintVal * 1.2, 1.0, 0.62, 0.22);
        if (!isShadowPass) pushEntityTrail(e, 0.16, 1.55, TRAIL_COL_AZRAEL, !!azPose.trailActive);
        msDraw('weapon_greatsword', 'blade_demonic_obsidian', ['steel_burnished', 'iron_forged', 'metal_dark'], [0.18, 0.16, 0.22], { ...opts, emissive: [0.02, 0.004, 0.0], metallic: 0.90, roughness: 0.26 });
        msPush();
        msMulTRS(0, 0.82, 0, 0, 0, 0, 0.022, 1.04, 0.064);
        msDraw('cube', 'white', null, [1.0, 0.35, 0.06], { emissive: [2.8, 0.52, 0.06], noRim: true });
        msPop();
        msPush();
        msMulTRS(0, 0.155, 0.048, 0, 0, 0, 0.045, 0.045, 0.032);
        msDraw('sphere', 'white', null, [1.0, 0.4, 0.08], { emissive: [2.4, 0.42, 0.05], noRim: true });
        msPop();
        msPop();

        // Left arm (+X): crooked clawed obsidian bracer
        msPush();
        msMulTRS(0.68, 0.46, 0.06,
          numOr(azPose.lShRx, isStaggered ? -0.10 : (-0.42 + swing * 0.35)),
          numOr(azPose.lShRy, 0.18), numOr(azPose.lShRz, 0.26),
          1.06, 1.06, 1.06);
        msDraw('hero_upper_arm', 'obsidian_wall', ['iron_forged'], obsArmor, { ...opts, metallic: 0.68, roughness: 0.34 });
        msMulTRS(0, -0.29, 0, numOr(azPose.lElbRx, isStaggered ? -0.35 : -0.92), 0, -0.16, 1, 1, 1);
        msDraw('hero_forearm', 'iron_forged', ['metal_dark'], obsArmor, { ...opts, metallic: 0.84, roughness: 0.30 });
        msPop();
        return;
      }

      // ---- Fallback pose (SOA.AnimEnemies absent) ----
      msReset(matChar);
      msMulTRS(0, 0.94 + Math.abs(swing) * 0.04 + stagDrop, 0, 0, 0, 0, 1, 1, 1);

      // Planted armored legs with knee bend during kneeling stagger
      for (const s of [-1, 1]) {
        msPush();
        msMulTRS(s * 0.30, 0.0, 0, isStaggered ? -0.68 : (s * swing * 0.55 - 0.10), s * -0.10, s * 0.08, 1.15, 1.05, 1.15);
        msDraw('hero_thigh', 'flesh_demon', ['obsidian_wall', 'stone_wall'], azSkin, { ...opts, roughness: 0.56 }, ['obsidian_wall']);
        msMulTRS(0, -0.43, 0, isStaggered ? 1.15 : Math.max(0.18, -s * swing * 0.4 + 0.20), 0, 0, 1, 1, 1);
        msDraw('hero_shin', 'obsidian_wall', ['iron_forged', 'metal_dark'], obsArmor, { ...opts, metallic: 0.72, roughness: 0.34 });
        msPop();
      }

      // Hunched torso carapace + tattered bat wings + obsidian rib pauldrons
      msMulTRS(0, 0.34 + breathe, 0.02, stagHunch + atk * 0.28 + flinchTilt, isStaggered ? 0.08 : -atk * 0.30, 0, 1.12, 1.10, 1.12);
      msDraw('demon_body', 'obsidian_wall', ['iron_forged', 'metal_dark'], [0.11, 0.11, 0.13], { ...opts, doubleSided: true, roughness: 0.34, metallic: 0.62, emissive: [0.012, 0.003, 0.001] });
      // Subtle molten core glow strictly inside recessed sternum / rib seam vents (never translucent orange blocks!)
      {
        const ventEm = [1.9, 0.48, 0.06];
        msPush();
        msMulTRS(0, 0.30, 0.30, 0.06, 0, 0, 0.034, 0.26, 0.022);
        msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: ventEm, noRim: true });
        msPop();
        msPush();
        msMulTRS(-0.17, 0.16, 0.27, 0.06, 0, 0.38, 0.028, 0.18, 0.020);
        msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: [1.5, 0.36, 0.05], noRim: true });
        msPop();
        msPush();
        msMulTRS(0.17, 0.16, 0.27, 0.06, 0, -0.38, 0.028, 0.18, 0.020);
        msDraw('cube', 'white', null, [1.0, 0.42, 0.06], { emissive: [1.5, 0.36, 0.05], noRim: true });
        msPop();
      }
      msPush();
      msMulTRS(0, 0.02, -0.04, -0.06 + wingBreath, 0, 0, 1.06, 1.06, 1.06);
      msDraw('demon_wings', 'cloth', ['obsidian_wall'], [0.045, 0.036, 0.048], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0 });
      msPop();

      // Head + glowing molten ember eyes
      msPush();
      msMulTRS(0, 0.78, 0.18, isStaggered ? 0.42 : (0.04 + flinchTilt * 0.5), 0, 0, 1.24, 1.24, 1.24);
      msDraw('demon_head', 'obsidian_wall', ['iron_forged', 'metal_dark'], [0.11, 0.11, 0.13], { ...opts, roughness: 0.32, metallic: 0.64, emissive: [0.012, 0.003, 0.001] });
      msMulTRS(0, 0.04, 0.24, 0, 0, 0, 0.15, 0.042, 0.045);
      msDraw('sphere', 'white', null, [1, 1, 1], { emissive: [2.8, 0.65, 0.10] });
      msPop();

      // Articulated bent-elbow arms! Right (-X) wields notched obsidian greatsword with crimson-orange rune fuller
      msPush();
      msMulTRS(-0.68, 0.46, 0.06, isStaggered ? -0.18 : (-0.52 - atk * 1.15), -0.22, -0.28, 1.08, 1.08, 1.08);
      msDraw('hero_upper_arm', 'obsidian_wall', ['iron_forged'], obsArmor, { ...opts, metallic: 0.68, roughness: 0.34 });
      msMulTRS(0, -0.29, 0, isStaggered ? -0.45 : (-0.88 + atk * 0.45), 0, 0.14, 1, 1, 1);
      msDraw('hero_forearm', 'iron_forged', ['metal_dark'], obsArmor, { ...opts, metallic: 0.84, roughness: 0.30 });
      // Notched obsidian greatsword (cool dark steel + razor-sharp glowing rune fuller core — NOT flat orange!)
      msMulTRS(0, -0.264, 0.022, isStaggered ? 1.65 : (1.18 + atk * 0.38 - wCoil * 0.42), 0.10, -0.16, 1.48, 1.48, 1.48);
      if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.95, 0, glintVal * 1.2, 1.0, 0.62, 0.22);
      msDraw('weapon_greatsword', 'blade_demonic_obsidian', ['steel_burnished', 'iron_forged', 'metal_dark'], [0.18, 0.16, 0.22], { ...opts, emissive: [0.02, 0.004, 0.0], metallic: 0.90, roughness: 0.26 });
      msPush();
      msMulTRS(0, 0.82, 0, 0, 0, 0, 0.022, 1.04, 0.064);
      msDraw('cube', 'white', null, [1.0, 0.35, 0.06], { emissive: [2.8, 0.52, 0.06], noRim: true });
      msPop();
      msPush();
      msMulTRS(0, 0.155, 0.048, 0, 0, 0, 0.045, 0.045, 0.032);
      msDraw('sphere', 'white', null, [1.0, 0.4, 0.08], { emissive: [2.4, 0.42, 0.05], noRim: true });
      msPop();
      msPop();

      // Left arm (+X) crooked aggressively forward with dark clawed obsidian bracer
      msPush();
      msMulTRS(0.68, 0.46, 0.06, isStaggered ? -0.10 : (-0.42 + swing * 0.35), 0.18, 0.26, 1.06, 1.06, 1.06);
      msDraw('hero_upper_arm', 'obsidian_wall', ['iron_forged'], obsArmor, { ...opts, metallic: 0.68, roughness: 0.34 });
      msMulTRS(0, -0.29, 0, isStaggered ? -0.35 : -0.92, 0, -0.16, 1, 1, 1);
      msDraw('hero_forearm', 'iron_forged', ['metal_dark'], obsArmor, { ...opts, metallic: 0.84, roughness: 0.30 });
      msPop();
      return;
    }

    if (type.includes('demon') || type.includes('brute')) {
      const dSkin = tint || [0.42, 0.14, 0.13];
      if (poseOk) {
        msReset(matChar);
        const dpY = resolvePelvisY(genPose.pelvisY, 1.16, 1.16 + Math.abs(swing) * 0.05) - dPelvisDrop;
        msMulTRS(0, dpY, 0,
          numOr(genPose.pelvisRx, 0) + dTorsoPitch * 0.45,
          numOr(genPose.pelvisRy, 0) + dTorsoYaw * 0.45,
          numOr(genPose.pelvisRz, 0) + dTorsoRoll * 0.45,
          1, 1, 1);
        // Hunched brute torso + tattered wings
        msPush();
        msMulTRS(0, 0, 0,
          numOr(genPose.spineRx, atk * 0.24 + flinchTilt) + dTorsoPitch * 0.55,
          numOr(genPose.spineRy, 0) + dTorsoYaw * 0.55,
          numOr(genPose.spineRz, 0) + dTorsoRoll * 0.55,
          1, 1, 1);
        msDraw('demon_body', 'flesh_demon', ['obsidian_wall'], dSkin, { ...opts, doubleSided: true, roughness: 0.52 }, ['obsidian_wall']);
        msPush();
        msMulTRS(0, 0.04, -0.05, numOr(genPose.wingFlap, 0) * 0.72, 0, 0, 1.02, 1.02, 1.02);
        msDraw('demon_wings', 'cloth', ['obsidian_wall'], [0.04, 0.03, 0.04], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, noRim: true });
        msPop();
        msPush();
        msMulTRS(0, 0.74, 0.14,
          numOr(genPose.headRx, 0) + dHeadSnap * 0.65,
          numOr(genPose.headRy, 0), numOr(genPose.headRz, 0),
          1.18, 1.18, 1.18);
        msDraw('demon_head', 'flesh_demon', ['obsidian_wall'], [0.30, 0.11, 0.11], opts);
        msMulTRS(0, 0.035, 0.245, 0, 0, 0, 0.20, 0.06, 0.05);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
        msPop();
        msPop(); // end torso
        // Legs (articulated thigh + shin)
        for (let s = -1; s <= 1; s += 2) {
          const isLeftLeg = s === 1;
          const hipRx = numOr(isLeftLeg ? genPose.lHipRx : genPose.rHipRx, s * swing);
          const hipRy = numOr(isLeftLeg ? genPose.lHipRy : genPose.rHipRy, 0);
          const hipRz = numOr(isLeftLeg ? genPose.lHipRz : genPose.rHipRz, s * 0.04);
          const knee = numOr(isLeftLeg ? genPose.lKneeRx : genPose.rKneeRx, 0.16) + dKneeBend;
          msPush();
          msMulTRS(s * 0.30, -0.28, 0, hipRx, hipRy, hipRz, 1.25, 1.0, 1.25);
          msDraw('hero_thigh', 'flesh_demon', ['obsidian_wall'], dSkin, { ...opts, roughness: 0.55 }, ['obsidian_wall']);
          msMulTRS(0, -0.43, 0, knee, 0, 0, 1, 1, 1);
          msDraw('hero_shin', 'flesh_demon', ['obsidian_wall'], dSkin, { ...opts, roughness: 0.55 }, ['obsidian_wall']);
          msPop();
        }
        // Articulated arms: right wields notched axe, left grasping claw
        for (let s = -1; s <= 1; s += 2) {
          const isLeftArm = s === 1;
          const shRx = numOr(isLeftArm ? genPose.lShRx : genPose.rShRx, isLeftArm ? (-0.25 + swing * 0.5) : (-0.45 - atk * 1.4));
          const shRy = numOr(isLeftArm ? genPose.lShRy : genPose.rShRy, 0);
          const shRz = numOr(isLeftArm ? genPose.lShRz : genPose.rShRz, s * 0.18) + s * dArmSplay;
          const elb = numOr(isLeftArm ? genPose.lElbRx : genPose.rElbRx, -0.5);
          msPush();
          msMulTRS(s * 0.62, 0.42, 0.04, shRx, shRy, shRz, 1.50, 1.18, 1.50);
          msDraw('hero_upper_arm', 'flesh_demon', ['obsidian_wall'], dSkin, { ...opts, roughness: 0.55 }, ['obsidian_wall']);
          msMulTRS(0, -0.29, 0, elb, 0, 0, 1, 1, 1);
          msDraw('hero_forearm', 'flesh_demon', ['obsidian_wall'], dSkin, { ...opts, roughness: 0.55 }, ['obsidian_wall']);
          if (!isLeftArm) {
            msMulTRS(0, -0.264, 0.018,
              numOr(genPose.wepRx, 1.3), numOr(genPose.wepRy, 0), numOr(genPose.wepRz, 0),
              0.90, 0.90, 0.90);
            if (!isShadowPass) pushEntityTrail(e, 0.15, 1.05, TRAIL_COL_DEMON_AXE, !!genPose.trailActive);
            msDraw('weapon_axe', 'iron_forged', ['metal_dark'], [0.30, 0.24, 0.24], { ...opts, metallic: 0.90, roughness: 0.32 });
          }
          msPop();
        }
        msPop(); // end pelvis group
        return;
      }
      M.mat4TRS(matSub, 0, 1.16 + Math.abs(swing) * 0.05, 0, atk * 0.24 + flinchTilt, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_body', matJoint, 'flesh_demon', dSkin, { ...opts, doubleSided: true, roughness: 0.52 }, ['obsidian_wall']);
      drawPBRMesh('demon_wings', matJoint, 'cloth', [0.04, 0.03, 0.04], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, noRim: true });
      M.mat4TRS(matSub, 0, 1.90, 0.14, 0, 0, 0, 1.18, 1.18, 1.18);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_head', matJoint, 'flesh_demon', [0.30, 0.11, 0.11], opts, ['obsidian_wall']);
      M.mat4TRS(matSub, 0, 1.92, 0.42, 0, 0, 0, 0.20, 0.06, 0.05);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.30, 0.88, 0, s * swing, 0, 0, 1.4, 0.90, 1.4);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'flesh_demon', dSkin, opts, ['obsidian_wall']);
        M.mat4TRS(matSub, s * 0.66, 1.58, 0.04, s === -1 ? -0.45 - atk * 1.4 : -0.25 + swing * 0.5, 0, s * 0.18, 1.3, 0.86, 1.3);
        M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'flesh_demon', dSkin, opts, ['obsidian_wall']);
        if (s === -1) {
          M.mat4TRS(matSub, 0, -0.82, 0.08, 1.3, 0, 0, 1.12, 1.12, 1.12);
          M.mat4Multiply(matJoint, matTmp2, matSub);
          drawPBRMesh('weapon_axe', matJoint, 'iron_forged', [0.30, 0.24, 0.24], { metallic: 0.90, roughness: 0.32 }, ['metal_dark']);
        }
      }
      return;
    }

    if (isImp) {
      if (poseOk) {
        msReset(matChar);
        msPush();
        const iy = resolvePelvisY(genPose.pelvisY, 0.58, 0.58) - dPelvisDrop;
        msMulTRS(0, iy, 0.06, 0, 0, 0, 1, 1, 1);
        // Half-scale hunched demon body + fluttering wings + horned head
        msPush();
        msMulTRS(0, 0, 0,
          numOr(genPose.pelvisRx, 0) + numOr(genPose.spineRx, 0.28 + atk * 0.25 + flinchTilt) + dTorsoPitch,
          numOr(genPose.pelvisRy, 0) + numOr(genPose.spineRy, 0) + dTorsoYaw,
          numOr(genPose.pelvisRz, 0) + numOr(genPose.spineRz, 0) + dTorsoRoll,
          0.60, 0.58, 0.60);
        msDraw('demon_body', 'flesh_demon', ['obsidian_wall'], tint || [0.46, 0.12, 0.10], { ...opts, doubleSided: true }, ['obsidian_wall']);
        msPush();
        msMulTRS(0, 0.20, -0.05, numOr(genPose.wingFlap, 0) * 0.85, 0, 0, 1, 1, 1);
        msDraw('demon_wings', 'cloth', ['obsidian_wall'], [0.04, 0.03, 0.035], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, noRim: true });
        msPop();
        msPush();
        msMulTRS(0, 0.72, 0.20,
          numOr(genPose.headRx, 0.22) + dHeadSnap * 0.60,
          numOr(genPose.headRy, 0), numOr(genPose.headRz, 0),
          1.30, 1.34, 1.30);
        msDraw('helm_horned', 'flesh_demon', ['obsidian_wall'], [0.34, 0.09, 0.09], opts);
        msMulTRS(0, 0.02, 0.20, 0, 0, 0, 0.18, 0.06, 0.06);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: [2.4, 0.55, 0.10] });
        msPop();
        msPop();
        // Stubby articulated legs
        for (let s = -1; s <= 1; s += 2) {
          const isLeftLeg = s === 1;
          const hipRx = numOr(isLeftLeg ? genPose.lHipRx : genPose.rHipRx, s * swing * 1.1) + numOr(isLeftLeg ? genPose.lKneeRx : genPose.rKneeRx, 0.25) * 0.35 + dKneeBend * 0.5;
          msPush();
          msMulTRS(s * 0.16, -0.13, 0, hipRx, 0, s * 0.05, 0.52, 0.46, 0.52);
          msDraw('limb', 'flesh_demon', ['obsidian_wall'], [0.32, 0.09, 0.09], opts);
          msPop();
        }
        // Small bent-elbow arms with glowing hellfire palms
        for (let s = -1; s <= 1; s += 2) {
          const isLeftArm = s === 1;
          const shRx = numOr(isLeftArm ? genPose.lShRx : genPose.rShRx, -0.8 - atk * 1.1);
          const shRy = numOr(isLeftArm ? genPose.lShRy : genPose.rShRy, 0);
          const shRz = numOr(isLeftArm ? genPose.lShRz : genPose.rShRz, s * 0.25) + s * dArmSplay;
          const elb = numOr(isLeftArm ? genPose.lElbRx : genPose.rElbRx, -0.6);
          msPush();
          msMulTRS(s * 0.32, 0.22, 0.08, shRx, shRy, shRz, 0.62, 0.62, 0.62);
          msDraw('hero_upper_arm', 'flesh_demon', ['obsidian_wall'], [0.32, 0.09, 0.09], opts);
          msMulTRS(0, -0.29, 0, elb, 0, 0, 1, 1, 1);
          msDraw('hero_forearm', 'flesh_demon', ['obsidian_wall'], [0.50, 0.14, 0.09], { ...opts, emissive: [0.42, 0.09, 0.02] });
          msMulTRS(0, -0.26, 0.02, 0, 0, 0, 0.9, 0.9, 0.9);
          msDraw('sphere', 'white', null, [1.0, 0.5, 0.14], { emissive: [1.8, 0.42, 0.08], noRim: true });
          msPop();
        }
        msPop();
        return;
      }
      M.mat4TRS(matSub, 0, 0.58 + Math.abs(swing) * 0.08, 0.06, 0.28 + atk * 0.25 + flinchTilt, 0, 0, 0.60, 0.58, 0.60);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('demon_body', matJoint, 'flesh_demon', tint || [0.46, 0.12, 0.10], { ...opts, doubleSided: true }, ['obsidian_wall']);
      drawPBRMesh('demon_wings', matJoint, 'cloth', [0.04, 0.03, 0.035], { ...opts, doubleSided: true, roughness: 0.90, metallic: 0.0, noRim: true });
      M.mat4TRS(matSub, 0, 1.00, 0.18, 0.22, 0, 0, 0.78, 0.78, 0.78);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_horned', matJoint, 'flesh_demon', [0.34, 0.09, 0.09], opts, ['obsidian_wall']);
      M.mat4TRS(matSub, 0, 1.02, 0.34, 0, 0, 0, 0.14, 0.05, 0.05);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: [2.4, 0.55, 0.10] });
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.18, 0.44, 0, s * swing * 1.1, 0, 0, 0.70, 0.48, 0.70);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'flesh_demon', [0.32, 0.09, 0.09], opts, ['obsidian_wall']);
        M.mat4TRS(matSub, s * 0.36, 0.80, 0.12, -0.8 - atk * 1.1, 0, s * 0.25, 0.64, 0.52, 0.64);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'flesh_demon', [0.50, 0.14, 0.09], { ...opts, emissive: [0.42, 0.09, 0.02] }, ['obsidian_wall']);
      }
      return;
    }

    if (isArchbishop) {
      const malPose = getEnemyPose(e, 'malakor', timeVal);
      if (malPose) {
        // ---- Archbishop Malakor driven by SOA.AnimEnemies.evalMalakorPose ----
        const malRootY = (e.y || 0) + numOr(malPose.rootYOff, 0) + numOr(malPose.hoverY, 0);
        M.mat4TRS(matChar, e.x || 0, malRootY, e.z || 0,
          numOr(malPose.rootPitch, 0), angle, numOr(malPose.rootRoll, 0), scale, scale, scale);
        msReset(matChar);
        const malPelvisY = resolvePelvisY(malPose.pelvisY, 0.88, 0.88);
        msMulTRS(0, malPelvisY, 0,
          numOr(malPose.pelvisRx, 0), numOr(malPose.pelvisRy, 0), numOr(malPose.pelvisRz, 0), 1, 1, 1);

        // Articulated crimson-velvet legs with chased-gold greaves
        for (const s of [-1, 1]) {
          const isLeftLeg = s === 1;
          const hipRx = numOr(isLeftLeg ? malPose.lHipRx : malPose.rHipRx, 0);
          const kneeRx = numOr(isLeftLeg ? malPose.lKneeRx : malPose.rKneeRx, 0.08);
          msPush();
          msMulTRS(s * 0.17, 0.0, 0, hipRx, 0, s * 0.03, 0.94, 1.0, 0.94);
          msDraw('hero_thigh', 'cloth_crimson_velvet', ['cloth'], [0.18, 0.025, 0.038], opts);
          msMulTRS(0, -0.43, 0, kneeRx, 0, 0, 1, 1, 1);
          msDraw('hero_shin', 'gold_filigree', ['gold_trim'], [0.64, 0.47, 0.18], { ...opts, metallic: 0.78, roughness: 0.34 });
          msPop();
        }

        // Torso group: center 0.37 above pelvis (rest torso center ~1.25)
        msPush();
        msMulTRS(0, 0.37, 0,
          numOr(malPose.spineRx, 0), numOr(malPose.spineRy, 0), numOr(malPose.spineRz, 0),
          1.14, 1.16, 1.14);
        msDraw('torso_robe', 'cloth_crimson_velvet', ['cloth'], [0.24, 0.032, 0.042], { ...opts, roughness: 0.86, doubleSided: true });
        // Flowing crimson capelet / stole sway driven by capeSway
        const capeSway = numOr(malPose.capeSway, 0);
        if (hasMesh('cloak') || hasMesh('hero_cape_upper')) {
          msPush();
          msMulTRS(0, 0.20, -0.15, -0.08 + capeSway * 0.55, 0, capeSway * 0.85, 1.10, 1.10, 0.30);
          msDraw(hasMesh('cloak') ? 'cloak' : 'hero_cape_upper', 'cloth_crimson_velvet', ['cloth'], [0.17, 0.022, 0.032], { ...opts, doubleSided: true, roughness: 0.88 });
          msPop();
        }
        // Vertical gold filigree chest stole trim (sways subtly with cape)
        msPush();
        msMulTRS(0, -0.02, 0.22, 0, 0, capeSway * 0.38, 0.12, 0.92, 0.028);
        msDraw('cube', 'gold_filigree', ['gold_trim'], [0.80, 0.58, 0.18], { ...opts, metallic: 0.92, roughness: 0.26 });
        msPop();
        for (const s of [-1, 1]) {
          msPush();
          msMulTRS(s * 0.42, 0.36, 0, 0, 0, s * -0.18, 0.86, 0.82, 0.86);
          msDraw('hero_pauldron_sleek', 'gold_filigree', ['gold_trim'], [0.82, 0.60, 0.20], { ...opts, metallic: 0.92, roughness: 0.24 });
          msPop();
        }

        // Skull + tall arched bone-mitre + rotating eclipse halo (haloSpeed)
        msPush();
        msMulTRS(0, 0.56, 0.02,
          numOr(malPose.headRx, 0), numOr(malPose.headRy, 0), numOr(malPose.headRz, 0),
          1.02, 1.02, 1.02);
        msDraw('skull', 'bone', ['bone'], [0.72, 0.64, 0.50], opts);
        msPush();
        msMulTRS(0, 0.12, -0.02, -0.06, 0, 0, 0.82, 0.88, 0.82);
        msDraw('helm_wizard', 'cloth_crimson_velvet', ['cloth'], [0.20, 0.026, 0.036], opts);
        msPop();
        for (const s of [-1, 1]) {
          msPush();
          msMulTRS(s * 0.08, 0.24, 0.04, -0.08, 0, s * -0.16, 0.055, 0.32, 0.16);
          msDraw('cube', 'bone', ['bone'], [0.72, 0.64, 0.50], { ...opts, roughness: 0.72 });
          msPop();
        }
        const haloRate = numOr(malPose.haloSpeed, 1.0);
        msPush();
        msMulTRS(0, 0.40 + Math.sin(timeVal * 2.8) * 0.05, -0.12, Math.PI * 0.5, timeVal * 0.75 * haloRate, 0, 1.72, 1.72, 1.72);
        msDraw('helm_crown', 'gold_filigree', ['gold_trim'], [0.88, 0.64, 0.18], { ...opts, emissive: [0.32, 0.15, 0.02], metallic: 0.94, roughness: 0.20 });
        msPop();
        msPop(); // end head

        // Right arm (-X): ornate Eclipse Crozier
        msPush();
        msMulTRS(-0.44, 0.26, 0.05,
          numOr(malPose.rShRx, -0.54), numOr(malPose.rShRy, 0), numOr(malPose.rShRz, -0.14),
          0.86, 0.76, 0.86);
        msDraw('hero_upper_arm', 'cloth_crimson_velvet', ['cloth'], [0.22, 0.030, 0.040], opts);
        msMulTRS(0, -0.28, 0, numOr(malPose.rElbRx, -0.68), 0, 0, 1, 1, 1);
        msDraw('hero_forearm', 'gold_filigree', ['gold_trim'], [0.72, 0.54, 0.20], { ...opts, metallic: 0.88, roughness: 0.28 });
        msMulTRS(0, -0.264, 0.020,
          numOr(malPose.wepRx, 1.32), numOr(malPose.wepRy, 0), numOr(malPose.wepRz, 0),
          1.24, 1.24, 1.24);
        if (!isShadowPass) pushEntityTrail(e, 0.15, 1.05, TRAIL_COL_MALAKOR, !!malPose.trailActive);
        msDraw('weapon_staff', 'metal_bronze_etched', ['gold_filigree', 'gold_trim'], [0.76, 0.56, 0.22], { ...opts, emissive: [0.06, 0.02, 0.005], metallic: 0.90, roughness: 0.24 });
        // Dark iron eclipse core floating atop crozier prongs at (0, 0.86, 0)
        msMulTRS(0, 0.86, 0, 0, timeVal * 1.6, 0, 1.0, 1.0, 1.0);
        msDraw('helm_crown', 'iron_forged', ['metal_dark'], [0.16, 0.12, 0.14], { ...opts, emissive: [0.35, 0.10, 0.02], metallic: 0.90, roughness: 0.26 });
        msMulTRS(0, 0.02, 0, 0, 0, 0, 0.11, 0.11, 0.11);
        msDraw('sphere', 'white', null, [1.0, 0.48, 0.10], { emissive: [2.8, 0.92, 0.16], noRim: true });
        msPop();

        // Left arm (+X): articulated crimson sleeve + gold gauntlet holding swaying bronze octagonal censer
        const censerSwing = numOr(malPose.censerSwing, 0);
        const malLShRx = numOr(malPose.lShRx, -0.42);
        const malLElbRx = numOr(malPose.lElbRx, -0.72);
        msPush();
        msMulTRS(0.44, 0.26, 0.05,
          malLShRx, numOr(malPose.lShRy, 0), numOr(malPose.lShRz, 0.14),
          0.86, 0.76, 0.86);
        msDraw('hero_upper_arm', 'cloth_crimson_velvet', ['cloth'], [0.22, 0.030, 0.040], opts);
        msMulTRS(0, -0.28, 0, malLElbRx, 0, 0, 1, 1, 1);
        msDraw('hero_forearm', 'gold_filigree', ['gold_trim'], [0.72, 0.54, 0.20], { ...opts, metallic: 0.88, roughness: 0.28 });
        // Hanging chain + bronze octagonal censer swinging naturally downward under gravity (cancel arm pitch!)
        msPush();
        msMulTRS(0, -0.264, 0.018, -(malLShRx + malLElbRx) + censerSwing, 0, censerSwing * 0.55, 1, 1, 1);
        // Chain links
        msPush();
        msMulTRS(0, -0.15, 0, 0, 0, 0, 0.022, 0.30, 0.022);
        msDraw('cylinder', 'metal_bronze_etched', ['gold_filigree', 'gold_trim'], [0.62, 0.46, 0.20], { ...opts, metallic: 0.88, roughness: 0.30 });
        msPop();
        // Censer body assembly at chain bottom
        msPush();
        msMulTRS(0, -0.38, 0, 0, timeVal * 0.35, 0, 1, 1, 1);
        msPush();
        msMulTRS(0, 0, 0, 0, Math.PI / 8, 0, 0.22, 0.17, 0.22);
        msDraw('cylinder', 'metal_bronze_etched', ['bronze_engraved', 'gold_trim'], [0.74, 0.52, 0.22], { ...opts, metallic: 0.90, roughness: 0.28, emissive: [0.20, 0.06, 0.01] });
        msPop();
        msPush();
        msMulTRS(0, 0.105, 0, 0, 0, 0, 0.16, 0.07, 0.16);
        msDraw('cylinder', 'metal_bronze_etched', ['bronze_engraved', 'gold_trim'], [0.68, 0.48, 0.20], { ...opts, metallic: 0.90, roughness: 0.26 });
        msPop();
        msPush();
        msMulTRS(0, -0.15, 0, 0, 0, 0, 0.055, 0.10, 0.055);
        msDraw('sphere', 'gold_filigree', ['gold_trim'], [0.64, 0.44, 0.16], { ...opts, metallic: 0.90, roughness: 0.28 });
        msPop();
        // Smoldering sacramental embers pulsing inside the pierced censer
        const censerFl = 0.84 + 0.16 * Math.sin(timeVal * 6.2 + (e.x || 0));
        msPush();
        msMulTRS(0, 0.135, 0, 0, 0, 0, 0.11, 0.08, 0.11);
        msDraw('sphere', 'burning_coals', ['white'], [1.0, 0.52, 0.10], { emissive: [2.5 * censerFl, 0.72 * censerFl, 0.10 * censerFl], noRim: true }, ['white']);
        msPop();
        msPop(); // end censer body
        msPop(); // end pendulum
        msPop(); // end left arm
        msPop(); // end torso
        return;
      }

      // ---- Fallback pose (SOA.AnimEnemies absent) ----
      // Deep dark crimson velvet vestments, gold filigree trim, arched bone-mitre, ornate eclipse crozier!
      const mDrop = isStaggered ? -0.26 : (e.airborneHeight || 0);
      const mBow = isStaggered ? 0.36 : (atk * 0.18 + flinchTilt);
      msReset(matChar);
      msMulTRS(0, mDrop, 0, 0, 0, 0, 1, 1, 1);

      for (const s of [-1, 1]) {
        msPush();
        msMulTRS(s * 0.18, 0.85, 0, s * swing * 0.5, 0, 0, 0.9, 0.85, 0.9);
        msDraw('limb', 'cloth_crimson_velvet', ['cloth'], [0.18, 0.025, 0.038], opts);
        msPop();
      }
      msPush();
      msMulTRS(0, 1.25, 0, mBow, 0, 0, 1.14, 1.16, 1.14);
      msDraw('torso_robe', 'cloth_crimson_velvet', ['cloth'], [0.24, 0.032, 0.042], { ...opts, roughness: 0.86, doubleSided: true });
      // Vertical gold filigree chest stole trim
      msPush();
      msMulTRS(0, -0.02, 0.22, 0, 0, 0, 0.12, 0.92, 0.028);
      msDraw('cube', 'gold_filigree', ['gold_trim'], [0.80, 0.58, 0.18], { ...opts, metallic: 0.92, roughness: 0.26 });
      msPop();
      for (const s of [-1, 1]) {
        msPush();
        msMulTRS(s * 0.42, 0.36, 0, 0, 0, s * -0.18, 0.86, 0.82, 0.86);
        msDraw('hero_pauldron_sleek', 'gold_filigree', ['gold_trim'], [0.82, 0.60, 0.20], { ...opts, metallic: 0.92, roughness: 0.24 });
        msPop();
      }
      // Skull + tall arched bone-mitre + crimson velvet inner hood
      msPush();
      msMulTRS(0, 0.56, 0.02, isStaggered ? 0.30 : 0, 0, 0, 1.02, 1.02, 1.02);
      msDraw('skull', 'bone', ['bone'], [0.72, 0.64, 0.50], opts);
      msPush();
      msMulTRS(0, 0.12, -0.02, -0.06, 0, 0, 0.82, 0.88, 0.82);
      msDraw('helm_wizard', 'cloth_crimson_velvet', ['cloth'], [0.20, 0.026, 0.036], opts);
      msPop();
      // Twin arched bone-mitre horns flanking crest
      for (const s of [-1, 1]) {
        msPush();
        msMulTRS(s * 0.08, 0.24, 0.04, -0.08, 0, s * -0.16, 0.055, 0.32, 0.16);
        msDraw('cube', 'bone', ['bone'], [0.72, 0.64, 0.50], { ...opts, roughness: 0.72 });
        msPop();
      }
      // Rotating eclipse crown halo behind mitre
      msPush();
      msMulTRS(0, 0.40 + Math.sin(timeVal * 2.8) * 0.05, -0.12, Math.PI * 0.5, timeVal * 0.75, 0, 1.72, 1.72, 1.72);
      msDraw('helm_crown', 'gold_filigree', ['gold_trim'], [0.88, 0.64, 0.18], { ...opts, emissive: [0.32, 0.15, 0.02], metallic: 0.94, roughness: 0.20 });
      msPop();
      msPop();

      // Ornate Eclipse Crozier wielded in bent right arm
      msPush();
      msMulTRS(-0.44, 0.26, 0.05, isStaggered ? -0.18 : (-0.54 - atk * 1.15), 0, -0.14, 0.86, 0.76, 0.86);
      msDraw('hero_upper_arm', 'cloth_crimson_velvet', ['cloth'], [0.22, 0.030, 0.040], opts);
      msMulTRS(0, -0.28, 0, isStaggered ? -0.35 : -0.68, 0, 0, 1, 1, 1);
      msDraw('hero_forearm', 'gold_filigree', ['gold_trim'], [0.72, 0.54, 0.20], { ...opts, metallic: 0.88, roughness: 0.28 });
      msMulTRS(0, -0.264, 0.020, 1.32, 0, 0, 1.24, 1.24, 1.24);
      msDraw('weapon_staff', 'metal_bronze_etched', ['gold_filigree', 'gold_trim'], [0.76, 0.56, 0.22], { ...opts, emissive: [0.06, 0.02, 0.005], metallic: 0.90, roughness: 0.24 });
      // Dark iron eclipse core floating atop crozier prongs at (0, 0.86, 0)
      msMulTRS(0, 0.86, 0, 0, timeVal * 1.6, 0, 1.0, 1.0, 1.0);
      msDraw('helm_crown', 'iron_forged', ['metal_dark'], [0.16, 0.12, 0.14], { ...opts, emissive: [0.35, 0.10, 0.02], metallic: 0.90, roughness: 0.26 });
      msMulTRS(0, 0.02, 0, 0, 0, 0, 0.11, 0.11, 0.11);
      msDraw('sphere', 'white', null, [1.0, 0.48, 0.10], { emissive: [2.8, 0.92, 0.16], noRim: true });
      msPop();
      msPop();
      return;
    }

    if (isWarden) {
      const morPose = getEnemyPose(e, 'morvath', timeVal);
      if (morPose) {
        // ---- Morvath, the Plague Warden — full articulated rig driven by evalMorvathPose ----
        const morRootY = (e.y || 0) + numOr(morPose.rootYOff, 0) + numOr(morPose.hoverY, 0);
        M.mat4TRS(matChar, e.x || 0, morRootY, e.z || 0,
          numOr(morPose.rootPitch, 0), angle, numOr(morPose.rootRoll, 0), scale, scale, scale);
        msReset(matChar);
        const morPelvisY = resolvePelvisY(morPose.pelvisY, 0.84, 0.84);
        msMulTRS(0, morPelvisY, 0,
          numOr(morPose.pelvisRx, 0), numOr(morPose.pelvisRy, 0), numOr(morPose.pelvisRz, 0), 1, 1, 1);

        // Articulated grave-iron greaves + mossy knee plates
        for (const s of [-1, 1]) {
          const isLeftLeg = s === 1;
          const hipRx = numOr(isLeftLeg ? morPose.lHipRx : morPose.rHipRx, 0);
          const kneeRx = numOr(isLeftLeg ? morPose.lKneeRx : morPose.rKneeRx, 0.12);
          msPush();
          msMulTRS(s * 0.22, 0.0, 0, hipRx, 0, s * 0.04, 1.25, 1.0, 1.25);
          msDraw('hero_thigh', 'iron_forged', ['metal_dark'], [0.22, 0.30, 0.24], opts);
          msMulTRS(0, -0.43, 0, kneeRx, 0, 0, 1, 1, 1);
          msDraw('hero_shin', 'iron_forged', ['metal_dark'], [0.22, 0.30, 0.24], opts);
          msPop();
        }

        // Torso group: center 0.38 above pelvis (rest torso center ~1.22)
        msMulTRS(0, 0.38, 0,
          numOr(morPose.spineRx, 0.18), numOr(morPose.spineRy, 0), numOr(morPose.spineRz, 0),
          1.14, 1.10, 1.14);
        msDraw('torso_armored', 'iron_forged', ['metal_dark'], tint || [0.20, 0.32, 0.24], { ...opts, roughness: 0.52, metallic: 0.72 });
        // Bone pauldrons anchored to torso shoulders
        for (const s of [-1, 1]) {
          msPush();
          msMulTRS(s * 0.44, 0.31, 0.12, 0, 0, s * -0.22, 0.88, 0.86, 0.88);
          msDraw('hero_pauldron_sleek', 'bone', ['bone'], [0.72, 0.68, 0.54], opts);
          msPop();
        }
        // Horned helm + burning blight-green gaze
        msPush();
        msMulTRS(0, 0.45, 0.19,
          numOr(morPose.headRx, 0.18), numOr(morPose.headRy, 0), numOr(morPose.headRz, 0),
          1.04, 1.04, 1.04);
        msDraw('helm_horned', 'iron_forged', ['metal_dark'], [0.22, 0.32, 0.24], opts);
        msMulTRS(0, 0.02, 0.15, 0, 0, 0, 0.20, 0.052, 0.050);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: [0.24, 1.55, 0.46] });
        msPop();

        // Right arm (-X): articulated warhammer arm
        msPush();
        msMulTRS(-0.46, 0.22, 0.13,
          numOr(morPose.rShRx, -0.50), numOr(morPose.rShRy, 0), numOr(morPose.rShRz, -0.14),
          1.35, 1.35, 1.35);
        msDraw('hero_upper_arm', 'iron_forged', ['metal_dark'], [0.22, 0.30, 0.24], opts);
        msMulTRS(0, -0.29, 0, numOr(morPose.rElbRx, -0.80), 0, 0, 1, 1, 1);
        msDraw('hero_forearm', 'iron_forged', ['metal_dark'], [0.22, 0.30, 0.24], opts);
        msMulTRS(0, -0.264, 0.020,
          numOr(morPose.wepRx, 1.25), numOr(morPose.wepRy, 0), numOr(morPose.wepRz, 0),
          0.78, 0.78, 0.78);
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.95, 0, glintVal * 1.15, 0.42, 1.0, 0.55);
        if (!isShadowPass) pushEntityTrail(e, 0.15, 1.08, TRAIL_COL_MORVATH, !!morPose.trailActive);
        msDraw('weapon_hammer', 'blade_demonic_obsidian', ['iron_forged', 'metal_dark'], [0.24, 0.36, 0.26], { ...opts, emissive: [0.16, 0.85, 0.32], metallic: 0.86, roughness: 0.28 });
        msPop();

        // Left arm (+X): articulated armored claw / plague-channeling gauntlet
        msPush();
        msMulTRS(0.46, 0.22, 0.13,
          numOr(morPose.lShRx, -0.42), numOr(morPose.lShRy, 0), numOr(morPose.lShRz, 0.16),
          1.32, 1.32, 1.32);
        msDraw('hero_upper_arm', 'iron_forged', ['metal_dark'], [0.20, 0.28, 0.23], opts);
        msMulTRS(0, -0.29, 0, numOr(morPose.lElbRx, -0.90), 0, 0, 1, 1, 1);
        msDraw('hero_forearm', 'bone', ['bone'], [0.52, 0.50, 0.42], { ...opts, roughness: 0.68, metallic: 0.28 });
        // Skeletal gauntlet palm + three splayed iron talons + channelled blight ember
        msPush();
        msMulTRS(0, -0.26, 0.05, 0.22, 0, 0, 1, 1, 1);
        msDraw('sphere', 'bone', ['bone'], [0.58, 0.56, 0.46], { ...opts, roughness: 0.68 });
        msPush();
        msMulTRS(0, 0.02, 0.11, 0, 0, 0, 0.085, 0.09, 0.085);
        msDraw('sphere', 'white', null, [0.3, 1.0, 0.5], { emissive: [0.22, 1.50, 0.52], noRim: true });
        msPop();
        for (let c = 0; c < 3; c++) {
          const ca = (c - 1) * 0.55;
          msPush();
          msMulTRS(Math.sin(ca) * 0.10, 0.05, 0.10 + Math.cos(ca) * 0.05, 0.85, ca, 0, 0.038, 0.26, 0.038);
          msDraw('cube', 'iron_forged', ['metal_dark'], [0.20, 0.28, 0.22], { ...opts, metallic: 0.80, roughness: 0.34, emissive: [0.10, 0.55, 0.20] });
          msPop();
        }
        msPop();
        msPop(); // end left arm
        msPop(); // end torso
        return;
      }
      // ---- Fallback pose (SOA.AnimEnemies absent) ----
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.24, 0.84, 0, s * swing, 0, 0, 1.15, 0.86, 1.15);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'iron_forged', [0.22, 0.30, 0.24], opts, ['metal_dark']);
      }
      M.mat4TRS(matSub, 0, 1.22, 0.12, 0.22 + atk * 0.2 + flinchTilt, 0, 0, 1.14, 1.10, 1.14);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('torso_armored', matJoint, 'iron_forged', tint || [0.20, 0.32, 0.24], { ...opts, roughness: 0.52, metallic: 0.72 }, ['metal_dark']);
      for (const s of [-1, 1]) {
        M.mat4TRS(matSub, s * 0.48, 1.56, 0.14, 0, 0, s * -0.25, 1.0, 0.95, 1.0);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('hero_pauldron_sleek', matJoint, 'bone', [0.72, 0.68, 0.54], opts);
      }
      M.mat4TRS(matSub, 0, 1.72, 0.22, 0.18, 0, 0, 1.15, 1.15, 1.15);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('helm_horned', matJoint, 'iron_forged', [0.22, 0.32, 0.24], opts, ['metal_dark']);
      M.mat4TRS(matSub, -0.52, 1.46, 0.16, -0.5 - atk * 1.25, 0, -0.14, 1.0, 0.78, 1.0);
      M.mat4Multiply(matTmp2, matChar, matSub); drawPBRMesh('limb', matTmp2, 'iron_forged', [0.22, 0.30, 0.24], opts, ['metal_dark']);
      M.mat4TRS(matSub, 0, -0.82, 0.10, 1.25, 0, 0, 1.18, 1.18, 1.18);
      M.mat4Multiply(matJoint, matTmp2, matSub); drawPBRMesh('weapon_hammer', matJoint, 'blade_demonic_obsidian', [0.24, 0.36, 0.26], { ...opts, emissive: [0.16, 0.85, 0.32], metallic: 0.86, roughness: 0.28 }, ['iron_forged', 'metal_dark']);
      return;
    }

    if (type.includes('spider')) {
      const idleFactor = 1.0 - speedMag;
      const skitterTilt = Math.sin(timeVal * 4.8 + phase) * 0.07 * idleFactor;
      const skitterBob = Math.abs(Math.sin(timeVal * 3.4 + phase)) * 0.035 * idleFactor;
      const rearRx = -wCoil * (wStyle === 'pounce' || wStyle === 'lunge' ? 0.48 : 0.36) + atk * 0.26;
      const rearY = Math.abs(swing) * 0.06 + skitterBob + wCoil * 0.14;
      // Dark glossy chitin carapace (ZERO linear emissive — that turned the whole spider into a neon-mint nightlight!)
      const spTint = tint || [0.10, 0.11, 0.12];
      const spOpts = { ...opts, roughness: 0.24, metallic: 0.16, wetnessBoost: 0.42, emissive: [0, 0, 0] };
      if (poseOk) {
        msReset(matChar);
        const spY = (genPose.pelvisY !== undefined ? numOr(genPose.pelvisY, 0) : rearY) - dPelvisDrop * 0.5;
        msPush();
        msMulTRS(0, spY, numOr(genPose.pelvisZ, 0),
          numOr(genPose.pelvisRx, rearRx) + numOr(genPose.spineRx, 0) + dTorsoPitch,
          numOr(genPose.pelvisRy, 0) + numOr(genPose.spineRy, 0) + dTorsoYaw,
          numOr(genPose.pelvisRz, skitterTilt) + numOr(genPose.spineRz, 0) + dTorsoRoll,
          1, 1, 1);
        msDraw('spider_body', 'chitin_dark', ['flesh_demon', 'obsidian_wall'], spTint, spOpts);
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.48, 0.68, glintVal, 1.0, 0.42, 0.18);
        msPush();
        msMulTRS(0, 0.42, 0.58 - wCoil * 0.06,
          numOr(genPose.headRx, 0), numOr(genPose.headRy, 0), numOr(genPose.headRz, 0),
          0.16, 0.08, 0.08);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
        msPop();
        msPop();
        return;
      }
      M.mat4TRS(matSub, 0, rearY, -wCoil * 0.10, rearRx, Math.sin(timeVal * 2.2 + phase) * 0.06 * idleFactor, skitterTilt, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('spider_body', matJoint, 'chitin_dark', spTint, spOpts, ['flesh_demon', 'obsidian_wall']);
      if (glintVal > 0) recordTelegraphGlintFromMat(matJoint, 0, 0.48, 0.68, glintVal, 1.0, 0.42, 0.18);
      M.mat4TRS(matSub, 0, rearY + 0.42 + wCoil * 0.12, 0.58 - wCoil * 0.06, rearRx * 0.6, 0, 0, 0.16, 0.08, 0.08);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }
    if (type.includes('hound') || type.includes('wolf')) {
      const idleFactor = 1.0 - speedMag;
      const crouchBreath = Math.sin(timeVal * 3.6 + phase) * 0.035 * idleFactor;
      const crouchY = Math.abs(swing) * 0.10 - 0.05 * idleFactor - wCoil * 0.14 + crouchBreath;
      const crouchRx = -atk * 0.22 + 0.08 * idleFactor - wCoil * (wStyle === 'bite' ? 0.22 : 0.32);
      const coilZ = -wCoil * 0.18 + atk * 0.16;
      if (poseOk) {
        msReset(matChar);
        const hY = (genPose.pelvisY !== undefined ? numOr(genPose.pelvisY, 0) : crouchY) - dPelvisDrop * 0.5;
        msPush();
        msMulTRS(0, hY, genPose.pelvisZ !== undefined ? numOr(genPose.pelvisZ, 0) : coilZ,
          numOr(genPose.pelvisRx, crouchRx) + numOr(genPose.spineRx, 0) + dTorsoPitch,
          numOr(genPose.pelvisRy, 0) + numOr(genPose.spineRy, 0) + dTorsoYaw,
          numOr(genPose.pelvisRz, 0) + numOr(genPose.spineRz, 0) + dTorsoRoll,
          1, 1, 1);
        msDraw('hound_body', 'fur_wolf', ['cloth'], tint || [0.26, 0.12, 0.10], { ...opts, roughness: 0.82 });
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.74, 0.86, glintVal, 1.0, 0.78, 0.32);
        msPush();
        msMulTRS(0, 0.72, 0.78,
          numOr(genPose.headRx, 0) + dHeadSnap * 0.65,
          numOr(genPose.headRy, 0), numOr(genPose.headRz, 0),
          0.16, 0.06, 0.06);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
        msPop();
        msPop();
        return;
      }
      M.mat4TRS(matSub, 0, crouchY, coilZ, crouchRx, Math.sin(timeVal * 1.9 + phase) * 0.07 * idleFactor, 0, 1, 1 - wCoil * 0.08, 1 + wCoil * 0.06);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('hound_body', matJoint, 'fur_wolf', tint || [0.26, 0.12, 0.10], { ...opts, roughness: 0.82 }, ['cloth']);
      if (glintVal > 0) recordTelegraphGlintFromMat(matJoint, 0, 0.74, 0.86, glintVal, 1.0, 0.78, 0.32);
      M.mat4TRS(matSub, 0, crouchY + 0.72, 0.78 + coilZ, crouchRx * 0.5, 0, 0, 0.16, 0.06, 0.06);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }
    if (type.includes('golem')) {
      const idleFactor = 1.0 - speedMag;
      const heavyBreath = Math.sin(timeVal * 1.35 + phase) * 0.045 * idleFactor;
      const rockRz = Math.sin(timeVal * 0.95 + phase) * 0.055 * idleFactor;
      const isSweep = wStyle === 'sweep' || wStyle === 'cleave';
      const torsoRx = atk * 0.32 + flinchTilt - (isSweep ? 0.10 : 0.26) * wCoil;
      const torsoRy = isSweep ? (-0.52 * wCoil + atk * 0.65) : 0;
      if (poseOk) {
        msReset(matChar);
        const gy = resolvePelvisY(genPose.pelvisY, 0.85, 0.85 + Math.abs(swing) * 0.06 + heavyBreath - wCoil * 0.08) - dPelvisDrop;
        msPush();
        msMulTRS(0, gy, 0,
          numOr(genPose.pelvisRx, torsoRx) + numOr(genPose.spineRx, 0) + dTorsoPitch,
          numOr(genPose.pelvisRy, torsoRy) + numOr(genPose.spineRy, 0) + dTorsoYaw,
          numOr(genPose.pelvisRz, rockRz) + numOr(genPose.spineRz, 0) + dTorsoRoll,
          1, 1, 1);
        msDraw('golem_body', isBoss ? 'obsidian_wall' : 'stone_rubble_mossy', ['stone_wall'], tint || [0.44, 0.40, 0.36], opts);
        // Articulated massive stone arms (shoulder -> elbow -> forearm)
        for (let s = -1; s <= 1; s += 2) {
          const isLeftArm = s === 1;
          const armDefRx = isSweep
            ? (isLeftArm ? (-0.35 + wCoil * 0.35) : (-0.75 - wCoil * 0.85 + atk * 1.45))
            : (-0.25 - wCoil * 1.95 + atk * 1.65 + s * swing * 0.5);
          const armDefRz = isSweep ? (s * (0.18 + wCoil * 0.42)) : (s * (0.12 - wCoil * 0.10));
          const armRx = numOr(isLeftArm ? genPose.lShRx : genPose.rShRx, armDefRx);
          const armRy = numOr(isLeftArm ? genPose.lShRy : genPose.rShRy, torsoRy * 0.6);
          const armRz = numOr(isLeftArm ? genPose.lShRz : genPose.rShRz, armDefRz) + s * dArmSplay;
          const elb = numOr(isLeftArm ? genPose.lElbRx : genPose.rElbRx, -0.22);
          msPush();
          msMulTRS(s * 0.78, 0.20, 0.08, armRx, armRy, armRz, 1.75, 1.85, 1.75);
          msDraw('hero_upper_arm', 'stone_rubble_mossy', ['stone_wall'], tint || [0.40, 0.36, 0.32], opts);
          if (!isLeftArm && glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, -0.78, 0.05, glintVal * 1.15, 1.0, 0.82, 0.42);
          msMulTRS(0, -0.29, 0, elb, 0, 0, 1, 1, 1);
          msDraw('hero_forearm', 'stone_rubble_mossy', ['stone_wall'], tint || [0.40, 0.36, 0.32], opts);
          msPop();
        }
        msPop();
        return;
      }
      M.mat4TRS(matSub, 0, 0.85 + Math.abs(swing) * 0.06 + heavyBreath - wCoil * 0.08, 0, torsoRx, torsoRy, rockRz, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('golem_body', matJoint, isBoss ? 'obsidian_wall' : 'stone_rubble_mossy', tint || [0.44, 0.40, 0.36], opts, ['stone_wall']);
      for (const s of [-1, 1]) {
        const armRx = isSweep
          ? (s === -1 ? (-0.75 - wCoil * 0.85 + atk * 1.45) : (-0.35 + wCoil * 0.35))
          : (-0.25 - wCoil * 1.95 + atk * 1.65 + s * swing * 0.5);
        const armRz = isSweep ? (s * (0.18 + wCoil * 0.42)) : (s * (0.12 - wCoil * 0.10));
        M.mat4TRS(matSub, s * 0.80, 1.05 + heavyBreath * 0.8 + wCoil * 0.18, 0.08, armRx, torsoRy * 0.6, armRz, 1.75, 1.05, 1.75);
        M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('limb', matJoint, 'stone_rubble_mossy', tint || [0.40, 0.36, 0.32], opts, ['stone_wall']);
        if (s === -1 && glintVal > 0) recordTelegraphGlintFromMat(matJoint, 0, -0.78, 0.05, glintVal * 1.15, 1.0, 0.82, 0.42);
      }
      return;
    }
    if (type.includes('wraith') || type.includes('ghost')) {
      const hover = 0.72 + Math.sin(timeVal * 3.4 + (e.x || 0)) * 0.16 + wCoil * 0.22;
      if (poseOk) {
        msReset(matChar);
        // Wraith levitation height is carried by genPose.hoverY on the root transform; pelvisY is only a local offset.
        const wy = numOr(genPose.pelvisY, 0) - dPelvisDrop * 0.6;
        msPush();
        msMulTRS(0, wy, 0,
          numOr(genPose.pelvisRx, 0.10 - wCoil * 0.28) + numOr(genPose.spineRx, 0) + dTorsoPitch,
          numOr(genPose.pelvisRy, 0) + numOr(genPose.spineRy, 0) + dTorsoYaw,
          numOr(genPose.pelvisRz, Math.sin(timeVal * 2.1 + phase) * 0.08) + numOr(genPose.spineRz, 0) + dTorsoRoll,
          1, 1, 1);
        msDraw('wraith_body', 'cloth_ranger_cloak', ['cloth'], tint || [0.12, 0.20, 0.28], { ...opts, emissive: [0.012, 0.032, 0.056], alpha: 0.76, roughness: 0.74 });
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.55, 0.35, glintVal, 0.55, 0.92, 1.0);
        msPush();
        msMulTRS(0, 0.64, 0.22,
          numOr(genPose.headRx, 0) + dHeadSnap * 0.6, numOr(genPose.headRy, 0), numOr(genPose.headRz, 0),
          0.18, 0.06, 0.06);
        msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
        msPop();
        msPop();
        return;
      }
      M.mat4TRS(matSub, 0, hover, 0, 0.10 - wCoil * 0.28, 0, Math.sin(timeVal * 2.1 + phase) * 0.08, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('wraith_body', matJoint, 'cloth_ranger_cloak', tint || [0.12, 0.20, 0.28], { ...opts, emissive: [0.012, 0.032, 0.056], alpha: 0.76, roughness: 0.74 }, ['cloth']);
      if (glintVal > 0) recordTelegraphGlintFromMat(matJoint, 0, 0.55, 0.35, glintVal, 0.55, 0.92, 1.0);
      M.mat4TRS(matSub, 0, hover + 0.64, 0.22, 0, 0, 0, 0.18, 0.06, 0.06);
      M.mat4Multiply(matJoint, matChar, matSub); drawPBRMesh('sphere', matJoint, 'white', [1, 1, 1], { emissive: eyeGlow });
      return;
    }

    // Articulated Humanoid Undead / Cultist / Knight / Fallen / Ghoul with distinct idle stances & multi-part windups
    const isSkel = type.includes('skeleton') || type.includes('bone');
    const isCult = type.includes('cult') || type.includes('mage');
    const isGhoul = type.includes('ghoul') || type.includes('zombie') || type.includes('fallen');
    // Aged dark-ivory bone & deep ritual crimson-charcoal palettes (safe fallbacks to generic hero meshes)
    const boneCol = [0.50, 0.45, 0.36];
    const cultCol = [0.28, 0.05, 0.06];
    const bodyTex = isSkel ? 'bone' : isGhoul ? 'flesh_undead' : isCult ? 'cloth_crimson_velvet' : 'iron_forged';
    const bodyFallback = isSkel ? ['bone'] : isCult ? ['cloth'] : isGhoul ? ['cloth'] : ['metal_dark'];
    const bodyCol = tint || (isSkel ? boneCol : isGhoul ? [0.56, 0.46, 0.42] : isCult ? cultCol : [0.42, 0.42, 0.46]);
    const hOpts = isSkel || isGhoul ? { ...opts, roughness: 0.86, metallic: 0.0 } : (isCult ? { ...opts, roughness: 0.88 } : { ...opts, metallic: 0.82, roughness: 0.36 });
    const torsoMesh = (isSkel && hasMesh('skeleton_torso')) ? 'skeleton_torso'
      : (isCult && hasMesh('cultist_robe')) ? 'cultist_robe' : 'hero_torso_male';
    const skelLimbShared = isSkel && hasMesh('skeleton_limb') ? 'skeleton_limb' : null;
    const pickSkelLimb = (specific, fallback) => {
      if (!isSkel) return fallback;
      if (hasMesh(specific)) return specific;
      return skelLimbShared || fallback;
    };
    const thighMesh = pickSkelLimb('skeleton_thigh', 'hero_thigh');
    const shinMesh = pickSkelLimb('skeleton_shin', 'hero_shin');
    const upperArmMesh = pickSkelLimb('skeleton_upper_arm', 'hero_upper_arm');
    const foreArmMesh = pickSkelLimb('skeleton_forearm', 'hero_forearm');
    // Battered buckler strapped to the left forearm (+X) for melee skeleton warriors
    const isSkelMelee = isSkel && !isCult && !type.includes('archer') && !type.includes('caster') && !type.includes('mage') && hasMesh('skeleton_buckler');

    // Distinct archetype idle stances (smoothly damped when moving)
    const idleW = 1.0 - speedMag;
    const idleBreath = Math.sin(timeVal * (isSkel ? 3.2 : isCult ? 2.1 : isGhoul ? 1.7 : 2.0) + phase);
    let stTorsoRx = 0, stTorsoRy = 0, stTorsoRz = 0;
    let stHeadRx = -0.08, stHeadRy = 0, stHeadRz = 0;
    let stRArmRx = -0.42, stRArmRy = 0, stRArmRz = -0.12, stRElbRx = -0.52;
    let stLArmRx = -0.20, stLArmRz = 0.12, stLElbRx = -0.45;

    if (isSkel) {
      // Bony rattled guard stance: angled torso, cocked blade ready, subtle twitchy head scan
      stTorsoRx = 0.06 * idleW;
      stTorsoRy = -0.22 * idleW;
      stTorsoRz = Math.sin(timeVal * 5.8 + phase) * 0.025 * idleW;
      stHeadRy = (0.18 + Math.sin(timeVal * 2.4 + phase) * 0.09) * idleW;
      stRArmRx = -0.56 * idleW - 0.42 * speedMag;
      stRArmRz = -0.22 * idleW - 0.12 * speedMag;
      stRElbRx = -0.78 * idleW - 0.52 * speedMag;
      stLArmRx = -0.42 * idleW - 0.20 * speedMag;
      stLElbRx = -0.72 * idleW - 0.45 * speedMag;
    } else if (isCult) {
      // Hunched hooded chanting sway with staff held forward/aloft
      stTorsoRx = (0.18 + idleBreath * 0.045) * idleW;
      stTorsoRz = Math.sin(timeVal * 1.35 + phase) * 0.055 * idleW;
      stHeadRx = -0.14 + idleBreath * 0.05 * idleW;
      stRArmRx = (-0.78 + idleBreath * 0.08) * idleW - 0.42 * speedMag;
      stRElbRx = -0.68 * idleW - 0.52 * speedMag;
      stLArmRx = (-0.52 - idleBreath * 0.06) * idleW - 0.20 * speedMag;
      stLElbRx = -0.82 * idleW - 0.45 * speedMag;
    } else if (isGhoul) {
      // Asymmetric shambling lurch: slumped torso, drooping crooked head, uneven grasping outstretched arms
      stTorsoRx = (0.24 + idleBreath * 0.04) * idleW + 0.14 * speedMag;
      stTorsoRz = (0.12 + Math.sin(timeVal * 1.65 + phase) * 0.075) * idleW;
      stHeadRx = 0.14 * idleW;
      stHeadRz = -0.22 * idleW;
      stRArmRx = (-0.98 + idleBreath * 0.10) * idleW - 0.65 * speedMag;
      stRElbRx = -0.34 * idleW - 0.40 * speedMag;
      stLArmRx = (-0.72 - idleBreath * 0.09) * idleW - 0.45 * speedMag;
      stLElbRx = -0.58 * idleW - 0.45 * speedMag;
    } else {
      // Knight / armed humanoid: grounded martial ready guard
      stTorsoRy = -0.14 * idleW;
      stRArmRx = -0.48 * idleW - 0.42 * speedMag;
      stRElbRx = -0.62 * idleW - 0.52 * speedMag;
    }

    // Multi-part attack windup pose offsets driven by e.windupTimer / e.windupDuration / e.windupStyle
    const effStyle = wStyle || (isCult ? 'cast' : isGhoul ? 'overhead' : isSkel ? 'sweep' : 'overhead');
    let wuTorsoRx = 0, wuTorsoRy = 0, wuRArmRx = 0, wuRArmRy = 0, wuRArmRz = 0, wuRElbRx = 0, wuLArmRx = 0, wuWepRx = 0;
    if (wCoil > 0) {
      if (effStyle === 'sweep' || effStyle === 'cleave') {
        wuTorsoRx = -0.12 * wCoil; wuTorsoRy = -0.62 * wCoil;
        wuRArmRx = -0.78 * wCoil; wuRArmRy = -0.55 * wCoil; wuRArmRz = -0.58 * wCoil;
        wuRElbRx = -0.38 * wCoil; wuLArmRx = 0.25 * wCoil; wuWepRx = -0.22 * wCoil;
      } else if (effStyle === 'thrust' || effStyle === 'lunge') {
        wuTorsoRx = 0.16 * wCoil; wuTorsoRy = -0.45 * wCoil;
        wuRArmRx = 0.35 * wCoil; wuRArmRz = -0.18 * wCoil;
        wuRElbRx = -0.92 * wCoil; wuLArmRx = -0.55 * wCoil; wuWepRx = 0.36 * wCoil;
      } else if (effStyle === 'cast' || effStyle === 'channel') {
        wuTorsoRx = -0.18 * wCoil;
        wuRArmRx = -1.68 * wCoil; wuRArmRz = -0.24 * wCoil;
        wuRElbRx = -0.18 * wCoil; wuLArmRx = -1.32 * wCoil; wuWepRx = -0.48 * wCoil;
      } else {
        // 'overhead' / 'slam' default: heave weapon high overhead and arch back before strike
        wuTorsoRx = -0.26 * wCoil; wuTorsoRy = -0.18 * wCoil;
        wuRArmRx = -2.05 * wCoil; wuRArmRz = -0.16 * wCoil;
        wuRElbRx = -0.55 * wCoil; wuLArmRx = -0.65 * wCoil; wuWepRx = -0.35 * wCoil;
      }
    }

    if (poseOk) {
      // ---- Humanoid undead/cultist/knight driven by SOA.AnimEnemies.evalEnemyPose ----
      msReset(matChar);
      const huPosePelvisY = resolvePelvisY(genPose.pelvisY, 0.92, 0.92 + Math.abs(swing) * 0.04 - wCoil * 0.05 + idleBreath * 0.012 * idleW) - dPelvisDrop;
      msMulTRS(0, huPosePelvisY, 0,
        numOr(genPose.pelvisRx, 0), numOr(genPose.pelvisRy, 0), numOr(genPose.pelvisRz, 0),
        1, 1, 1);

      // Legs: hip -> thigh -> knee bend (stagger + multi-stage death collapse) -> shin
      for (let s = -1; s <= 1; s += 2) {
        const isLeftLeg = s === 1;
        const kBend = Math.max(0.10, -s * Math.cos(runC) * 0.65 * speedMag + 0.18 + wCoil * 0.18);
        const hipRx = numOr(isLeftLeg ? genPose.lHipRx : genPose.rHipRx, s * swing * 0.8 - wCoil * 0.12);
        const hipRy = numOr(isLeftLeg ? genPose.lHipRy : genPose.rHipRy, 0);
        const hipRz = numOr(isLeftLeg ? genPose.lHipRz : genPose.rHipRz, s * 0.03);
        const knee = numOr(isLeftLeg ? genPose.lKneeRx : genPose.rKneeRx, kBend) + dKneeBend;
        msPush();
        msMulTRS(s * 0.11, -0.02, 0, hipRx, hipRy, hipRz, 0.92, 0.96, 0.92);
        msDraw(thighMesh, bodyTex, bodyFallback, bodyCol, hOpts);
        msMulTRS(0, -0.43, 0, knee, 0, 0, 1, 1, 1);
        msDraw(shinMesh, bodyTex, bodyFallback, bodyCol, hOpts);
        msPop();
      }

      // Spine/torso pivot 0.08 above pelvis, with death torso pitch/roll/yaw buckles
      msMulTRS(0, 0.08, 0,
        numOr(genPose.spineRx, stTorsoRx + wuTorsoRx + atk * 0.28 + flinchTilt * 0.6) + dTorsoPitch,
        numOr(genPose.spineRy, stTorsoRy + wuTorsoRy + atk * 0.42) + dTorsoYaw,
        numOr(genPose.spineRz, stTorsoRz) + dTorsoRoll,
        isSkel ? 0.88 : 1.0, 1.0, isSkel ? 0.88 : 1.0);
      msDraw(torsoMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      // Head + helm/hood + eye glint (death head snap)
      msPush();
      msMulTRS(0, 0.42, 0.01,
        numOr(genPose.headRx, stHeadRx - wuTorsoRx * 0.6 + flinchTilt * 0.5) + dHeadSnap,
        numOr(genPose.headRy, stHeadRy - wuTorsoRy * 0.55),
        numOr(genPose.headRz, stHeadRz),
        1, 1, 1);
      msDraw(isSkel ? 'skull' : 'hero_head_sculpt', isSkel ? 'bone' : 'flesh_undead', isSkel ? ['bone'] : ['cloth'], isSkel ? boneCol : [0.52, 0.42, 0.36], { ...opts, roughness: 0.86, metallic: 0.0 });
      if (isElite) msDraw('helm_crown', 'gold_filigree', ['gold_trim'], [0.88, 0.68, 0.26], { ...opts, metallic: 0.92, roughness: 0.24 });
      else if (isCult) {
        msPush(); msMulTRS(0, 0.02, 0, 0, 0, 0, 0.65, 0.65, 0.65); msDraw('helm_hood', 'cloth_crimson_velvet', ['cloth'], bodyCol, hOpts); msPop();
      } else if (type.includes('knight')) {
        msPush(); msMulTRS(0, 0.02, 0, 0, 0, 0, 0.58, 0.58, 0.58); msDraw('helm_knight', 'iron_forged', ['metal_dark'], bodyCol, hOpts); msPop();
      }
      msMulTRS(0, 0.025, 0.11, 0, 0, 0, 0.095, 0.032, 0.032);
      msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
      msPop();

      // Right arm (-X): weapon arm (melee/staff; bone_archer keeps right hand free to draw bowstring!)
      const isBowMob = type.includes('archer');
      const huRShRx = numOr(genPose.rShRx, stRArmRx + wuRArmRx - atk * 1.45 - swing * 0.4);
      const huRShRy = numOr(genPose.rShRy, stRArmRy + wuRArmRy);
      const huRShRz = numOr(genPose.rShRz, stRArmRz + wuRArmRz) - dArmSplay;
      const huRElb = numOr(genPose.rElbRx, stRElbRx + wuRElbRx + atk * 0.4);
      msPush();
      msMulTRS(-0.22, 0.28, 0, huRShRx, huRShRy, huRShRz, isSkel ? 0.72 : 0.95, 0.95, isSkel ? 0.72 : 0.95);
      msDraw(upperArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      msMulTRS(0, -0.27, 0, huRElb, 0, 0, 1, 1, 1);
      msDraw(foreArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      if (!isBowMob) {
        msMulTRS(0, -0.264, 0.018, numOr(genPose.wepRx, 1.15 + wuWepRx), numOr(genPose.wepRy, 0), numOr(genPose.wepRz, 0), 0.95, 0.95, 0.95);
        if (glintVal > 0) {
          const gc = isCult ? [0.68, 0.45, 1.0] : [1.0, 0.88, 0.56];
          recordTelegraphGlintFromMat(msTop(), 0, isCult ? 0.92 : 0.78, 0, glintVal, gc[0], gc[1], gc[2]);
        }
        if (!isShadowPass) {
          const tcol = isCult ? TRAIL_COL_CULT : isSkel ? TRAIL_COL_SKEL : isGhoul ? TRAIL_COL_GHOUL : TRAIL_COL_KNIGHT;
          pushEntityTrail(e, isCult ? 0.15 : 0.15, isCult ? 0.92 : 1.05, tcol, !!genPose.trailActive);
        }
        msDraw(isCult ? 'weapon_staff' : 'weapon_sword', isCult ? 'staff_gnarled_bark' : 'blade_damascus_steel', isCult ? ['wood_twisted_staff', 'wood_planks'] : ['iron_forged', 'metal_dark'], isCult ? [0.46, 0.34, 0.24] : [0.64, 0.68, 0.74], { ...opts, metallic: isCult ? 0.06 : 0.92, roughness: isCult ? 0.76 : 0.24 });
      }
      msPop();

      // Left arm (+X): bow hand for bone_archer, buckler forearm for melee skeletons, or balance
      const huLShRx = numOr(genPose.lShRx, stLArmRx + wuLArmRx + swing * 0.4);
      const huLShRy = numOr(genPose.lShRy, 0);
      const huLShRz = numOr(genPose.lShRz, stLArmRz) + dArmSplay;
      const huLElb = numOr(genPose.lElbRx, stLElbRx);
      msPush();
      msMulTRS(0.22, 0.28, 0, huLShRx, huLShRy, huLShRz, isSkel ? 0.72 : 0.95, 0.95, isSkel ? 0.72 : 0.95);
      msDraw(upperArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      msMulTRS(0, -0.27, 0, huLElb, 0, 0, 1, 1, 1);
      msDraw(foreArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      if (isBowMob) {
        msMulTRS(0, -0.264, 0.018, numOr(genPose.wepRx, 1.15 + wuWepRx), numOr(genPose.wepRy, 0), numOr(genPose.wepRz, 0), 0.95, 0.95, 0.95);
        if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.35, 0.25, glintVal, 1.0, 0.88, 0.56);
        msDraw(hasMesh('weapon_bow') ? 'weapon_bow' : 'hero_recurve_bow', 'wood_bow_yew', ['wood_twisted_staff', 'wood_planks'], [0.46, 0.32, 0.20], { ...opts, roughness: 0.76, metallic: 0.04, meshFallback: 'hero_recurve_bow' });
      }
      // Battered round buckler strapped flush to the outer left forearm (+X) for melee skeletons
      if (isSkelMelee) {
        msPush();
        msMulTRS(0.065, -0.16, 0.04, 0.95, 0.52, -0.04, 0.60, 0.60, 0.60);
        msDraw('skeleton_buckler', 'iron_forged', ['wood_planks', 'metal_dark'], [0.36, 0.30, 0.24], { ...opts, doubleSided: true, metallic: 0.58, roughness: 0.60 });
        msPop();
      }
      msPop();
      return;
    }

    msReset(matChar);
    msMulTRS(0, 0.92 + Math.abs(swing) * 0.04 - wCoil * 0.05 + idleBreath * 0.012 * idleW, 0, flinchTilt * 0.5, 0, 0, 1, 1, 1);
    for (const s of [-1, 1]) {
      const kBend = Math.max(0.10, -s * Math.cos(runC) * 0.65 * speedMag + 0.18 + wCoil * 0.18);
      msPush();
      msMulTRS(s * 0.11, -0.02, 0, s * swing * 0.8 - wCoil * 0.12, 0, s * 0.03, 0.92, 0.96, 0.92);
      msDraw(thighMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      msMulTRS(0, -0.43, 0, kBend, 0, 0, 1, 1, 1);
      msDraw(shinMesh, bodyTex, bodyFallback, bodyCol, hOpts);
      msPop();
    }
    msMulTRS(0, 0.08, 0, stTorsoRx + wuTorsoRx + atk * 0.28 + flinchTilt * 0.6, stTorsoRy + wuTorsoRy + atk * 0.42, stTorsoRz, isSkel ? 0.88 : 1.0, 1.0, isSkel ? 0.88 : 1.0);
    msDraw(torsoMesh, bodyTex, bodyFallback, bodyCol, hOpts);
    msPush();
    msMulTRS(0, 0.42, 0.01, stHeadRx - wuTorsoRx * 0.6 + flinchTilt * 0.5, stHeadRy - wuTorsoRy * 0.55, stHeadRz, 1, 1, 1);
    msDraw(isSkel ? 'skull' : 'hero_head_sculpt', isSkel ? 'bone' : 'flesh_undead', isSkel ? ['bone'] : ['cloth'], isSkel ? boneCol : [0.52, 0.42, 0.36], { ...opts, roughness: 0.86, metallic: 0.0 });
    if (isElite) msDraw('helm_crown', 'gold_filigree', ['gold_trim'], [0.88, 0.68, 0.26], { ...opts, metallic: 0.92, roughness: 0.24 });
    else if (isCult) {
      msPush(); msMulTRS(0, 0.02, 0, 0, 0, 0, 0.65, 0.65, 0.65); msDraw('helm_hood', 'cloth_crimson_velvet', ['cloth'], bodyCol, hOpts); msPop();
    } else if (type.includes('knight')) {
      msPush(); msMulTRS(0, 0.02, 0, 0, 0, 0, 0.58, 0.58, 0.58); msDraw('helm_knight', 'iron_forged', ['metal_dark'], bodyCol, hOpts); msPop();
    }
    msMulTRS(0, 0.025, 0.11, 0, 0, 0, 0.095, 0.032, 0.032);
    msDraw('sphere', 'white', null, [1, 1, 1], { emissive: eyeGlow });
    msPop();

    const isBowMobFb = type.includes('archer');
    msPush();
    msMulTRS(-0.22, 0.28, 0, stRArmRx + wuRArmRx - atk * 1.45 - swing * 0.4, stRArmRy + wuRArmRy, stRArmRz + wuRArmRz, isSkel ? 0.72 : 0.95, 0.95, isSkel ? 0.72 : 0.95);
    msDraw(upperArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
    msMulTRS(0, -0.27, 0, stRElbRx + wuRElbRx + atk * 0.4, 0, 0, 1, 1, 1);
    msDraw(foreArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
    if (!isBowMobFb) {
      msMulTRS(0, -0.264, 0.018, 1.15 + wuWepRx, 0, 0, 0.95, 0.95, 0.95);
      if (glintVal > 0) {
        const gc = isCult ? [0.68, 0.45, 1.0] : [1.0, 0.88, 0.56];
        recordTelegraphGlintFromMat(msTop(), 0, isCult ? 0.92 : 0.78, 0, glintVal, gc[0], gc[1], gc[2]);
      }
      msDraw(isCult ? 'weapon_staff' : 'weapon_sword', isCult ? 'staff_gnarled_bark' : 'blade_damascus_steel', isCult ? ['wood_twisted_staff', 'wood_planks'] : ['iron_forged', 'metal_dark'], isCult ? [0.46, 0.34, 0.24] : [0.64, 0.68, 0.74], { ...opts, metallic: isCult ? 0.06 : 0.92, roughness: isCult ? 0.76 : 0.24 });
    }
    msPop();

    msPush();
    msMulTRS(0.22, 0.28, 0, stLArmRx + wuLArmRx + swing * 0.4, 0, stLArmRz, isSkel ? 0.72 : 0.95, 0.95, isSkel ? 0.72 : 0.95);
    msDraw(upperArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
    msMulTRS(0, -0.27, 0, stLElbRx, 0, 0, 1, 1, 1);
    msDraw(foreArmMesh, bodyTex, bodyFallback, bodyCol, hOpts);
    if (isBowMobFb) {
      msMulTRS(0, -0.264, 0.018, 1.15 + wuWepRx, 0, 0, 0.95, 0.95, 0.95);
      if (glintVal > 0) recordTelegraphGlintFromMat(msTop(), 0, 0.35, 0.25, glintVal, 1.0, 0.88, 0.56);
      msDraw(hasMesh('weapon_bow') ? 'weapon_bow' : 'hero_recurve_bow', 'wood_bow_yew', ['wood_twisted_staff', 'wood_planks'], [0.46, 0.32, 0.20], { ...opts, roughness: 0.76, metallic: 0.04, meshFallback: 'hero_recurve_bow' });
    }
    if (isSkelMelee) {
      msPush();
      msMulTRS(0.065, -0.16, 0.04, 0.95, 0.52, -0.04, 0.60, 0.60, 0.60);
      msDraw('skeleton_buckler', 'iron_forged', ['wood_planks', 'metal_dark'], [0.36, 0.30, 0.24], { ...opts, doubleSided: true, metallic: 0.58, roughness: 0.60 });
      msPop();
    }
    msPop();
  }

  // --------------------------------------------------------------------------
  // Articulated Town NPCs (Blacksmith Garrick, Apothecary Lyra, Elder Aldric)
  // --------------------------------------------------------------------------
  function drawNPC(npc, timeVal, state) {
    if (!npc) return;
    const role = String(npc.role || npc.type || npc.id || npc.name || 'elder').toLowerCase();
    const angle = npc.angle !== undefined ? npc.angle : (npc.ry !== undefined ? npc.ry : (npc.rotY || 0));
    const isSmith = role.includes('smith') || role.includes('garrick');
    const isApoth = role.includes('apoth') || role.includes('heal') || role.includes('lyra');
    const isElder = role.includes('elder') || role.includes('aldric') || role.includes('quest');

    const bodyCol = isSmith ? [0.22, 0.16, 0.12] : isApoth ? [0.10, 0.36, 0.26] : role.includes('stash') ? [0.34, 0.25, 0.17] : [0.22, 0.19, 0.32];
    const bodyTex = isSmith ? 'leather_weathered' : isApoth ? 'cloth_emerald_silk' : 'cloth_ranger_cloak';
    const skinCol = isSmith ? [0.54, 0.36, 0.26] : [0.66, 0.49, 0.38];
    const breath = Math.sin(timeVal * 1.9 + (npc.x || 0)) * 0.010;
    const opts = { worldMacro: 0.08, isWorld: false };
    const useSculpt = hasMesh('thigh_greave') && hasMesh('shin_boot') && hasMesh('upper_arm') && hasMesh('forearm_gauntlet') && hasMesh('head_human');

    // Smooth NPC pose (SOA.Anim.evalNPCPose): pelvis/spine/head look-at + both arms + hammer strike flash
    const npcPose = getNPCPose(npc, state && state.player, timeVal);
    const npcPoseOk = !!npcPose;

    // Garrick anvil sparks on rising edge of hammerStrikeFlash > 0.85 (main pass only, once per strike)
    if (!isShadowPass) {
      const prevFlash = npcSparkPrev.get(npc);
      const curFlash = npcPoseOk ? numOr(npcPose.hammerStrikeFlash, 0) : 0;
      if (isSmith && curFlash > 0.85 && (prevFlash === undefined || prevFlash <= 0.85)) {
        emitAnvilSparks(npc, state, timeVal, angle);
      }
      npcSparkPrev.set(npc, curFlash);
    }

    M.mat4TRS(matChar, npc.x || 0, 0, npc.z || 0, 0, angle, 0, 1.05, 1.05, 1.05);
    msReset(matChar);
    const npcPelvisY = npcPoseOk ? clampPoseVal(npcPose.pelvisY, 0.25, 1.25, 0.88 + breath) : (0.88 + breath);
    const npcPelvisRz = npcPoseOk ? numOr(npcPose.pelvisRz, 0) : 0;
    msMulTRS(0, npcPelvisY, 0, 0, 0, npcPelvisRz, 1, 1, 1);

    for (const s of [-1, 1]) {
      msPush();
      msMulTRS(s * 0.10, 0, 0, 0, 0, s * 0.025, 1, 1, 1);
      msDraw(useSculpt ? 'thigh_greave' : 'hero_thigh', 'leather_weathered', ['cloth'], [0.20, 0.16, 0.13], { ...opts, roughness: 0.86 });
      msMulTRS(0, -0.43, 0, 0.05, 0, 0, 1, 1, 1);
      msDraw(useSculpt ? 'shin_boot' : 'hero_shin', 'leather_weathered', ['cloth'], [0.16, 0.13, 0.10], { ...opts, roughness: 0.84 });
      msPop();
    }

    msMulTRS(0, 0.06, 0,
      npcPoseOk ? numOr(npcPose.spineRx, 0) : 0,
      npcPoseOk ? numOr(npcPose.spineRy, 0) : 0,
      npcPoseOk ? numOr(npcPose.spineRz, 0) : 0,
      isSmith ? 1.08 : 0.98, 1.0, isSmith ? 1.08 : 0.98);
    const npcTorsoMesh = isSmith
      ? (hasMesh('npc_garrick_torso') ? 'npc_garrick_torso' : (hasMesh('torso_archer') ? 'torso_archer' : 'hero_torso_male'))
      : isApoth
        ? (hasMesh('npc_lyra_torso') ? 'npc_lyra_torso' : 'torso_robe')
        : isElder
          ? (hasMesh('npc_aldric_torso') ? 'npc_aldric_torso' : 'torso_robe')
          : 'torso_robe';
    const npcTorsoTex = isSmith ? 'npc_garrick_apron' : isApoth ? 'npc_lyra_garb' : isElder ? 'npc_aldric_robe' : bodyTex;
    const npcTorsoFb = isSmith ? ['leather_weathered', 'cloth'] : isApoth ? ['cloth_emerald_silk', 'cloth'] : ['cloth_ranger_cloak', 'cloth'];
    msDraw(npcTorsoMesh, npcTorsoTex, npcTorsoFb, bodyCol, { ...opts, doubleSided: true, roughness: 0.84 });
    if (isSmith && hasMesh('apron_smith') && !hasMesh('npc_garrick_torso')) {
      msPush();
      msMulTRS(0, -0.02, 0.04, 0.02, 0, 0, 0.72, 0.78, 0.72);
      msDraw('apron_smith', 'npc_garrick_apron', ['leather_weathered', 'cloth'], [0.22, 0.10, 0.05], { ...opts, roughness: 0.90 });
      msPop();
    }
    if (isApoth) {
      // Herbalist belt vials
      for (const vx of [-0.16, 0.18, 0.24]) {
        msPush();
        msMulTRS(vx, -0.04, 0.16, 0, 0, vx > 0.2 ? -0.18 : 0.06, vx > 0.2 ? 0.05 : 0.07, vx > 0.2 ? 0.10 : 0.13, vx > 0.2 ? 0.05 : 0.07);
        msDraw('cylinder', 'crystal_arcane', ['white'], vx < 0 ? [0.78, 0.26, 0.28] : [0.22, 0.92, 0.65], { emissive: vx < 0 ? [0.42, 0.10, 0.12] : [0.14, 0.62, 0.42] });
        msPop();
      }
    }
    if (isElder) {
      // Gold-embroidered trim along scholar robe stole
      msPush();
      msMulTRS(0, 0.02, 0.19, 0, 0, 0, 0.07, 0.78, 0.024);
      msDraw('cube', 'gold_filigree', ['gold_trim'], [0.80, 0.60, 0.22], { ...opts, metallic: 0.90, roughness: 0.26 });
      msPop();
    }

    msPush();
    msMulTRS(0, 0.49, 0.0,
      npcPoseOk ? numOr(npcPose.headRx, 0) : 0,
      npcPoseOk ? numOr(npcPose.headRy, 0) : 0,
      npcPoseOk ? numOr(npcPose.headRz, 0) : 0,
      1, 1, 1);
    const npcHeadMesh = isSmith
      ? (hasMesh('npc_garrick_head') ? 'npc_garrick_head' : (useSculpt ? 'head_human' : 'hero_head_sculpt'))
      : isApoth
        ? (hasMesh('npc_lyra_head') ? 'npc_lyra_head' : (useSculpt ? 'head_human' : 'hero_head_sculpt'))
        : isElder
          ? (hasMesh('npc_aldric_head') ? 'npc_aldric_head' : (useSculpt ? 'head_human' : 'hero_head_sculpt'))
          : (useSculpt ? 'head_human' : 'hero_head_sculpt');
    const npcHeadTex = isSmith ? 'face_warrior' : isApoth ? 'face_mage' : 'skin_hero';
    const npcHeadFb = ['skin_hero', 'white'];
    msDraw(npcHeadMesh, npcHeadTex, npcHeadFb, skinCol, { ...opts, roughness: 0.62, sss: isApoth ? 0.42 : isSmith ? 0.38 : 0.36 });
    if (isSmith) {
      msDraw(hasMesh('hair_warrior') ? 'hair_warrior' : 'hero_hair_short', 'hair_sorceress', ['cloth'], [0.08, 0.06, 0.05], { ...opts, roughness: 0.76 });
      // Sculpted weathered beard overlay
      msPush();
      msMulTRS(0, 0.015, 0.072, 0.14, 0, 0, 0.115, 0.135, 0.068);
      msDraw('cube', 'npc_garrick_beard', ['fur_wolf', 'cloth'], [0.22, 0.16, 0.12], { ...opts, roughness: 0.92 });
      msPop();
    } else if (isApoth) {
      msDraw(hasMesh('hair_sorceress') ? 'hair_sorceress' : 'hero_hair_long', 'hair_sorceress', ['cloth'], [0.14, 0.09, 0.07], { ...opts, doubleSided: true, roughness: 0.46 });
      if (hasMesh('helm_hood')) msDraw('helm_hood', 'cloth_emerald_silk', ['cloth'], [0.14, 0.36, 0.26], { ...opts, roughness: 0.84 });
    } else if (isElder) {
      if (hasMesh('helm_hood')) msDraw('helm_hood', 'cloth_ranger_cloak', ['cloth'], [0.22, 0.19, 0.32], { ...opts, roughness: 0.86 });
      // Long silver scholar beard
      msPush();
      msMulTRS(0, -0.02, 0.076, 0.14, 0, 0, 0.115, 0.24, 0.072);
      msDraw('cube', 'fur_wolf', ['cloth'], [0.80, 0.78, 0.74], { ...opts, roughness: 0.92 });
      msPop();
    }
    msPop();

    const hammerSwing = isSmith ? Math.sin(timeVal * 4.2) * 0.55 - 0.55 : -0.22;
    const npcRShRx = npcPoseOk ? numOr(npcPose.rShRx, hammerSwing) : hammerSwing;
    const npcRShRy = npcPoseOk ? numOr(npcPose.rShRy, 0) : 0;
    const npcRShRz = npcPoseOk ? numOr(npcPose.rShRz, -0.10) : -0.10;
    const npcRElbRx = npcPoseOk ? numOr(npcPose.rElbRx, isSmith ? -0.62 : -0.42) : (isSmith ? -0.62 : -0.42);
    const npcDefWepRx = isSmith ? 1.45 : isApoth ? 1.68 : 1.06;
    const npcWepRx = npcPoseOk ? numOr(npcPose.wepRx, npcDefWepRx) : npcDefWepRx;
    const npcWepRy = npcPoseOk ? numOr(npcPose.wepRy, 0) : 0;
    const npcWepRz = npcPoseOk ? numOr(npcPose.wepRz, 0) : 0;
    msPush();
    msMulTRS(-0.20, 0.42, 0, npcRShRx, npcRShRy, npcRShRz, 1, 1, 1);
    msDraw(useSculpt ? 'upper_arm' : 'hero_upper_arm', bodyTex, ['cloth'], bodyCol, opts);
    msMulTRS(0, -0.30, 0, npcRElbRx, 0, 0, 1, 1, 1);
    msDraw(useSculpt ? 'forearm_gauntlet' : 'hero_forearm', 'skin_hero', ['white'], skinCol, { ...opts, roughness: 0.64, sss: isSmith ? 0.36 : 0.38 });
    if (isSmith) {
      msMulTRS(0, -0.264, 0.018, npcWepRx, npcWepRy, npcWepRz, 0.72, 0.72, 0.72);
      msDraw(hasMesh('npc_smith_hammer') ? 'npc_smith_hammer' : 'weapon_hammer', 'iron_forged', ['metal_dark'], [0.40, 0.40, 0.44], { metallic: 0.90, roughness: 0.30 });
    } else if (isApoth) {
      msMulTRS(0, -0.264, 0.022, npcWepRx, npcWepRy, npcWepRz, 0.85, 0.85, 0.85);
      msDraw(hasMesh('npc_alchemy_flask') ? 'npc_alchemy_flask' : 'cylinder', 'crystal_arcane', ['white'], [0.22, 0.92, 0.65], { emissive: [0.16, 0.72, 0.46], roughness: 0.16, metallic: 0.12 });
    } else if (isElder) {
      msMulTRS(0, -0.264, 0.018, npcWepRx, npcWepRy, npcWepRz, 0.88, 0.90, 0.88);
      msDraw(hasMesh('npc_elder_staff') ? 'npc_elder_staff' : (hasMesh('weapon_staff') ? 'weapon_staff' : 'hero_twisted_staff'), 'staff_gnarled_bark', ['wood_twisted_staff', 'wood_planks'], [0.46, 0.34, 0.22], { ...opts, roughness: 0.78, metallic: 0.04 });
      msMulTRS(0, 0.86, 0, 0, timeVal * 1.1, 0, 0.56, 0.56, 0.56);
      msDraw(hasMesh('orb_crystal') ? 'orb_crystal' : 'sphere', 'crystal_arcane', ['white'], [0.34, 0.56, 0.96], { emissive: [0.22, 0.48, 1.05], metallic: 0.16, roughness: 0.14 });
    }
    msPop();

    const npcLShRx = npcPoseOk ? numOr(npcPose.lShRx, -0.20) : -0.20;
    const npcLShRy = npcPoseOk ? numOr(npcPose.lShRy, 0) : 0;
    const npcLShRz = npcPoseOk ? numOr(npcPose.lShRz, 0.10) : 0.10;
    const npcLElbRx = npcPoseOk ? numOr(npcPose.lElbRx, -0.35) : -0.35;
    msPush();
    msMulTRS(0.20, 0.42, 0, npcLShRx, npcLShRy, npcLShRz, 1, 1, 1);
    msDraw(useSculpt ? 'upper_arm' : 'hero_upper_arm', bodyTex, ['cloth'], bodyCol, opts);
    msMulTRS(0, -0.30, 0, npcLElbRx, 0, 0, 1, 1, 1);
    msDraw(useSculpt ? 'forearm_gauntlet' : 'hero_forearm', 'skin_hero', ['white'], skinCol, { ...opts, roughness: 0.64, sss: isSmith ? 0.36 : 0.38 });
    msPop();
  }

  // --------------------------------------------------------------------------
  // Bespoke Prop Texture Mapping & Rich World Prop Drawing
  // --------------------------------------------------------------------------
  function getPropMaterial(m) {
    switch (m) {
      case 'grass_tuft':
      case 'grass_tuft_lush':
      case 'grass_clump_tall':
      case 'fern_bush':
      case 'reed_clump':
        return { tex: 'grass_foliage', fb: ['grass_town'], tint: m === 'fern_bush' ? [0.52, 0.66, 0.42] : [0.62, 0.72, 0.48], rough: 0.86, metal: 0.0, sss: 0.44, double: true, noRim: true, wind: m === 'reed_clump' ? 0.14 : 0.085, fbMesh: 'grass_tuft' };
      case 'stone_rubble_wall':
      case 'stone_low_wall':
      case 'stone_well':
      case 'rubble_pile':
        return { tex: 'stone_rubble_mossy', fb: ['stone_wall'], tint: [0.64, 0.62, 0.58], pom: 0.007, normalStrength: 0.72, fbMesh: 'stone_low_wall' };
      case 'bridge_parapet':
      case 'bridge_arch':
        return { tex: 'stone_bridge_wet', fb: ['stone_rubble_mossy', 'stone_wall'], tint: [0.72, 0.70, 0.68], wet: 0.36, pom: 0.008, normalStrength: 0.85, fbMesh: 'stone_low_wall' };
      case 'forge_dome':
        return { tex: 'clay_forge', fb: ['stone_wall'], tint: [0.48, 0.43, 0.39], pom: 0.006, normalStrength: 0.75 };
      case 'forge_coals':
        // Restrained emissive so dark charred charcoal chunks & bright orange crevices in burning_coals stay crisp
        return { tex: 'burning_coals', fb: ['obsidian_floor', 'white'], tint: [0.82, 0.42, 0.14], emissive: [0.95, 0.22, 0.03], rough: 0.74, metal: 0.0, noRim: true };
      case 'lean_to':
        return { tex: 'thatch_roof', fb: ['wood_planks'], tint: [0.72, 0.62, 0.48] };
      case 'tripod_brazier':
      case 'brazier':
      case 'torch_stand':
      case 'anvil':
      case 'weapons_debris':
        return { tex: 'iron_forged', fb: ['metal_dark'], tint: [0.68, 0.68, 0.72], metal: 0.86, rough: 0.36, fbMesh: 'brazier' };
      case 'barrel':
        return { tex: 'wood_barrel', fb: ['wood_planks'], tint: [0.78, 0.68, 0.58] };
      case 'palisade_stakes':
        return { tex: 'wood_palisade', fb: ['wood_planks'], tint: [0.64, 0.56, 0.48] };
      case 'oak_tree_living':
      case 'tree_dead':
        return { tex: 'bark_oak', fb: ['wood_planks'], tint: [0.68, 0.60, 0.52] };
      case 'oak_canopy':
      case 'oak_tree_canopy':
        return { tex: 'foliage_canopy', fb: ['grass_foliage', 'grass_town'], tint: [0.56, 0.66, 0.44], rough: 0.88, sss: 0.42, double: true, noRim: true, wind: 0.055 };
      case 'sack_pile':
        return { tex: 'burlap_sack', fb: ['cloth'], tint: [0.70, 0.60, 0.46], rough: 0.94 };
      case 'urn':
        return { tex: 'pottery_clay', fb: ['stone_wall'], tint: [0.74, 0.56, 0.42], rough: 0.78 };
      case 'grazing_cow':
        return { tex: 'hide_cow', fb: ['cloth'], tint: [0.76, 0.58, 0.46], rough: 0.84 };
      case 'wooden_wagon':
      case 'cart':
      case 'pew':
      case 'pew_broken':
      case 'crate':
      case 'wood_planks_pad':
      case 'weapon_rack':
      case 'bench_work':
        return { tex: 'wood_planks', fb: ['wood_planks'], tint: [0.76, 0.66, 0.56] };
      case 'woodpile':
        // Dark weathered split oak (NOT bright orange raw lumber!)
        return { tex: 'wood_planks', fb: ['wood_planks'], tint: [0.34, 0.26, 0.20], rough: 0.88 };
      case 'moss_boulder':
      case 'rock':
        return { tex: 'moss_boulder', fb: ['stone_rubble_mossy', 'stone_wall'], tint: [0.74, 0.74, 0.70], fbMesh: 'rock' };
      case 'pillar_demon':
        return { tex: 'obsidian_wall', fb: ['stone_wall'], tint: [0.85, 0.82, 0.82] };
      case 'pillar_bone':
      case 'bones_pile':
        return { tex: 'bone', fb: ['bone'], tint: [0.84, 0.80, 0.72] };
      case 'pillar_fluted':
      case 'shrine':
      case 'portal_ring':
        return { tex: 'cathedral_wall', fb: ['stone_wall'], tint: [0.84, 0.86, 0.92] };
      case 'waypoint_pad':
        return { tex: 'rune_stone_ancient', fb: ['stone_rubble_mossy', 'cathedral_wall', 'stone_wall'], tint: [0.38, 0.40, 0.42] };
      // --- Expanded architectural & clutter prop library ---
      case 'candelabra_cluster':
        return { tex: 'iron_forged', fb: ['metal_dark'], tint: [0.42, 0.38, 0.34], metal: 0.84, rough: 0.38 };
      case 'cathedral_wall_arch':
        return { tex: 'cathedral_fresco', fb: ['cathedral_wall', 'stone_wall'], tint: [0.66, 0.64, 0.62], pom: 0.008, normalStrength: 0.85 };
      case 'stone_font':
        return { tex: 'cathedral_wall', fb: ['stone_wall'], tint: [0.56, 0.58, 0.62], pom: 0.010, normalStrength: 0.88 };
      case 'floor_books_debris':
        return { tex: 'leather_weathered', fb: ['cloth', 'wood_planks'], tint: [0.44, 0.34, 0.26], rough: 0.86 };
      case 'masonry_rubble_cluster':
        return { tex: 'stone_rubble_mossy', fb: ['stone_wall'], tint: [0.48, 0.48, 0.46], pom: 0.007, normalStrength: 0.78 };
      case 'iron_cage_gibbet':
        return { tex: 'iron_forged', fb: ['metal_dark'], tint: [0.34, 0.34, 0.38], metal: 0.82, rough: 0.44 };
      case 'wagon_wheel_broken':
        return { tex: 'wood_planks', fb: ['wood_planks'], tint: [0.38, 0.28, 0.20], rough: 0.86 };
      // --- Outdoor Campfire title diorama ruin silhouettes ---
      case 'title_watchtower':
      case 'title_arch_ruin':
        return { tex: 'stone_rubble_mossy', fb: ['stone_wall'], tint: m === 'title_watchtower' ? [0.12, 0.14, 0.20] : [0.11, 0.13, 0.18], pom: 0.010, normalStrength: 0.85, rough: 0.90, fbMesh: 'title_ruin_wall' };
      case 'title_dead_tree':
        return { tex: 'bark_oak', fb: ['wood_planks'], tint: [0.10, 0.09, 0.11], rough: 0.92, fbMesh: 'tree_dead' };
      default:
        return { tex: 'stone_wall', fb: ['stone_wall'], tint: [0.80, 0.78, 0.76] };
    }
  }

  function drawWorldProps(state, timeVal) {
    const props = state.props || [];
    const hasForgeCoalsProp = props.some(pr => pr && !pr.broken && !pr.destroyed && (pr.mesh || pr.type) === 'forge_coals');
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.broken || p.destroyed) continue;
      // Graphics quality 3D foliage density tier cap (missing foliageTier defaults to 0)
      const fTier = p.foliageTier !== undefined ? p.foliageTier : 0;
      if (fTier > curFoliageTierCap) continue;
      const m = p.mesh || p.type || 'crate';
      const s = p.scale || 1.0;
      const pAng = p.angle !== undefined ? p.angle : (p.ry !== undefined ? p.ry : (p.rotY !== undefined ? p.rotY : (p.rot || 0)));
      const matDef = getPropMaterial(m);
      const texKey = p.tex || matDef.tex;
      const tint = p.colorTint ? toRGB(p.colorTint) : matDef.tint;
      const sx = p.sx || s, sy = p.sy || s, sz = p.sz || s;
      // Forge coals guard: lift low/y=0 coals props onto the hearth firebox floor and cap scale
      // so the coal mound NEVER peeks underneath the forge apron shelf!
      let effY = p.y || 0, effSx = sx, effSy = sy, effSz = sz;
      if (m === 'forge_coals' && (p.y === undefined || p.y < 0.48)) {
        effY = 0.56;
        effSx = Math.min(sx, 0.88); effSy = Math.min(sy, 0.78); effSz = Math.min(sz, 0.82);
      }

      // Prop motion (SOA.AnimEnemies.evalPropMotion): rolling wind-gust modulation + grazing cow head-dip/breathing
      const propMotion = getPropMotion(p, timeVal);
      const cowBob = !propMotion && m === 'grazing_cow' ? Math.sin(timeVal * 1.4 + i) * 0.03 : 0;
      const mOffY = propMotion ? numOr(propMotion.offY, 0) : cowBob;
      const mPitch = propMotion ? numOr(propMotion.pitch, 0) : (m === 'grazing_cow' ? cowBob * 0.8 : 0);
      const mRoll = propMotion ? numOr(propMotion.roll, 0) : 0;
      const mYawOff = propMotion ? numOr(propMotion.yawOff, 0) : 0;
      const windFactor = (propMotion && matDef.wind) ? clampPoseVal(propMotion.windAmpBoost, 0.08, 3.0, 1) : 1;
      M.mat4TRS(matTmp, p.x || 0, effY + mOffY, p.z || 0, mPitch, pAng + mYawOff, mRoll, effSx, effSy, effSz);

      // Campfire prop: built from camp_stones + camp_logs + glowing burning_coals bed (never fallback cube!)
      if (m === 'campfire') {
        const cfl = 0.88 + Math.sin(timeVal * 8.4 + i * 1.7) * 0.14;
        M.mat4TRS(matTmp, p.x || 0, 0, p.z || 0, 0, pAng, 0, sx, sy, sz);
        drawPBRMesh('camp_stones', matTmp, 'moss_boulder', [0.44, 0.42, 0.40], { roughness: 0.88, isWorld: true }, ['stone_wall']);
        drawPBRMesh('camp_logs', matTmp, 'bark_oak', [0.28, 0.19, 0.12], { roughness: 0.88, isWorld: true }, ['wood_planks']);
        M.mat4TRS(matTmp, p.x || 0, 0.075 * sy, p.z || 0, 0, pAng, 0, 0.42 * sx, 0.13 * sy, 0.42 * sz);
        drawPBRMesh('sphere', matTmp, 'burning_coals', [0.92, 0.46, 0.14], {
          emissive: [1.85 * cfl, 0.48 * cfl, 0.07 * cfl], roughness: 0.72, noRim: true
        }, ['white']);
        continue;
      }

      const pulseEm = m === 'forge_coals'
        ? [0.95 + Math.sin(timeVal * 6.5 + i) * 0.16, 0.22 + Math.sin(timeVal * 8.1 + i) * 0.045, 0.03]
        : (p.emissive || matDef.emissive || [0, 0, 0]);

      drawPBRMesh(m, matTmp, texKey, tint, {
        emissive: pulseEm,
        roughness: matDef.rough,
        metallic: matDef.metal,
        noRim: !!matDef.noRim,
        doubleSided: !!matDef.double,
        pomScale: matDef.pom || 0.0,
        normalStrength: matDef.normalStrength !== undefined ? matDef.normalStrength : 1.0,
        wetnessBoost: matDef.wet || 0.0,
        sss: matDef.sss || 0.0,
        windAmp: matDef.wind ? Math.min(0.60, matDef.wind * windFactor) : 0.0,
        windPhase: (p.x || 0) * 0.7 + (p.z || 0) * 0.5,
        worldMacro: matDef.wind ? 0.18 : 0.42,
        isWorld: true,
        meshFallback: matDef.fbMesh
      }, matDef.fb);

      // Glowing ember coals mound inside domed forge hearth opening (skip if world provides forge_coals prop!)
      if (m === 'forge_dome' && !hasForgeCoalsProp) {
        const fx = (p.x || 0) + Math.sin(pAng) * 0.56 * sx;
        const fz = (p.z || 0) + Math.cos(pAng) * 0.56 * sz;
        const fl = 0.88 + Math.sin(timeVal * 7.8 + i) * 0.18;
        const useCoalsMesh = hasMesh('forge_coals');
        M.mat4TRS(matTmp, fx, 0.56 * sy, fz, 0, pAng, 0,
          (useCoalsMesh ? 0.80 : 0.46) * sx, (useCoalsMesh ? 0.24 : 0.15) * sy, (useCoalsMesh ? 0.55 : 0.36) * sz);
        drawPBRMesh(useCoalsMesh ? 'forge_coals' : 'sphere', matTmp, 'burning_coals', [0.82, 0.42, 0.14], {
          emissive: [0.95 * fl, 0.22 * fl, 0.03 * fl], roughness: 0.74, metallic: 0.0, noRim: true, meshFallback: 'sphere'
        }, ['obsidian_floor', 'white']);
      }
      // Glowing ember coals bed seated inside braziers & tripod_brazier iron baskets
      if (m === 'brazier' || m === 'tripod_brazier') {
        const accent = curBiome.accentLight || [1.0, 0.48, 0.12];
        const fl = 0.88 + Math.sin(timeVal * 9.2 + i * 1.9) * 0.16;
        M.mat4TRS(matTmp, p.x || 0, (m === 'tripod_brazier' ? 1.38 : 1.20) * sy, p.z || 0, 0, 0, 0, (m === 'tripod_brazier' ? 0.56 : 0.44) * sx, 0.18 * sy, (m === 'tripod_brazier' ? 0.56 : 0.44) * sz);
        drawPBRMesh('sphere', matTmp, 'burning_coals', accent, {
          emissive: [accent[0] * 2.5 * fl, accent[1] * 1.15 * fl, accent[2] * 0.35 * fl], noRim: true
        }, ['white']);
      }
    }

    if (mapCache) {
      // Organic dark damp muddy sloped riverbanks (kills 90-degree brick canal steps!)
      if (mapCache.riverBank) {
        drawPBRMesh(mapCache.riverBank, matI, 'moss_boulder', [0.34, 0.30, 0.24], {
          pomScale: 0.010, normalStrength: 0.95, wetnessBoost: 0.72, roughness: 0.46, worldMacro: 0.68, doubleSided: true, isWorld: true
        }, ['dirt_cobble', 'stone_rubble_mossy']);
      }
      // Elevated weathered wet stone bridge deck, sloped aprons & parapet masonry!
      if (mapCache.bridgeDeck) {
        drawPBRMesh(mapCache.bridgeDeck, matI, 'stone_bridge_wet', [0.60, 0.58, 0.54], {
          pomScale: 0.008, normalStrength: 0.85, wetnessBoost: 0.28, worldMacro: 0.54, isWorld: false
        }, ['stone_rubble_mossy', 'stone_wall']);
      }
      if (mapCache.bridgeParapet) {
        drawPBRMesh(mapCache.bridgeParapet, matI, 'stone_bridge_wet', [0.56, 0.54, 0.50], {
          pomScale: 0.008, normalStrength: 0.82, wetnessBoost: 0.26, worldMacro: 0.45, isWorld: true
        }, ['stone_rubble_mossy', 'stone_wall']);
      }

      const pMesh = mapCache.isMolten ? 'pillar_demon' : mapCache.isCatacombs ? 'pillar_bone' : 'pillar_fluted';
      const pTex = mapCache.isMolten ? 'obsidian_wall' : mapCache.isCatacombs ? 'bone' : 'cathedral_wall';
      for (const pil of mapCache.pillars) {
        M.mat4TRS(matTmp, pil.x, 0, pil.z, 0, pil.rot, 0, 1, 1, 1);
        drawPBRMesh(pMesh, matTmp, pTex, [1, 1, 1], { emissive: mapCache.isMolten ? [0.05, 0.012, 0.0] : [0, 0, 0], isWorld: true });
      }
      // Dark ancient carved stone waypoint slab sunken flush (ZERO neon cyan tech ring!)
      for (const wp of mapCache.waypoints) {
        M.mat4TRS(matTmp, wp.x, -0.01, wp.z, 0, 0, 0, 0.94, 0.85, 0.94);
        drawPBRMesh('waypoint_pad', matTmp, 'rune_stone_ancient', [0.44, 0.44, 0.42], {
          pomScale: 0.012, wetnessBoost: 0.22, roughness: 0.78, emissive: [0.0, 0.0, 0.0], isWorld: true
        }, ['stone_rubble_mossy', 'stone_wall']);
      }
      for (const st of mapCache.stairsDown) {
        M.mat4TRS(matTmp, st.x, 0, st.z, 0, 0, 0, 1.05, 1.05, 1.05);
        drawPBRMesh('portal_ring', matTmp, mapCache.isMolten ? 'obsidian_wall' : 'cathedral_wall', [0.34, 0.36, 0.44], { emissive: [0.04, 0.06, 0.14], isWorld: true });
      }
      for (const st of mapCache.stairsUp) {
        M.mat4TRS(matTmp, st.x, 0, st.z, 0, 0, 0, 1.05, 1.05, 1.05);
        drawPBRMesh('portal_ring', matTmp, 'stone_rubble_mossy', [0.46, 0.46, 0.48], { emissive: [0.04, 0.08, 0.16], isWorld: true }, ['stone_wall']);
      }
      // Dense lush meadow grass tufts, ferns & waterside reeds (capped cleanly by graphicsQuality & foliageDensity!)
      const fdSetting = String((state.settings && state.settings.foliageDensity) || 'high').toLowerCase();
      const fdStride = fdSetting === 'low' ? 4 : fdSetting === 'medium' ? 2 : 1;
      const grassStride = Math.max(curGrassStride, fdStride);
      for (let gi = 0; gi < mapCache.grassTufts.length; gi += grassStride) {
        const gt = mapCache.grassTufts[gi];
        M.mat4TRS(matTmp, gt.x, 0, gt.z, 0, gt.ry, 0, gt.s, gt.s, gt.s);
        const isReed = gt.kind === 'reed_clump';
        const isFern = gt.kind === 'fern_bush';
        const tv = gt.tv || 1.0;
        const gTint = isReed
          ? [0.42 * tv, 0.48 * tv, 0.32 * tv]
          : isFern
            ? [0.36 * tv, 0.50 * tv, 0.28 * tv]
            : [0.44 * tv, 0.56 * tv, 0.32 * tv];
        drawPBRMesh(gt.kind, matTmp, 'grass_foliage', gTint, {
          doubleSided: true, roughness: 0.88, metallic: 0.0, noRim: true, sss: 0.40,
          windAmp: isReed ? 0.14 : 0.085, windPhase: gt.phase, worldMacro: 0.28,
          meshFallback: 'grass_tuft'
        }, ['grass_town']);
      }
    }

    for (const ch of (state.chests || [])) {
      const opened = !!ch.opened;
      const openRot = opened ? -1.45 : (ch.openAnim || 0) * -1.45;
      M.mat4TRS(matChar, ch.x, 0, ch.z, 0, ch.angle !== undefined ? ch.angle : (ch.ry !== undefined ? ch.ry : (ch.rotY || 0)), 0, 1, 1, 1);
      drawPBRMesh('chest_base', matChar, 'wood_planks', [0.36, 0.24, 0.15], { emissive: opened ? [0, 0, 0] : [0.06, 0.04, 0.008], roughness: 0.72, isWorld: true });
      M.mat4TRS(matSub, 0, 0.52, -0.36, openRot, 0, 0, 1, 1, 1);
      M.mat4Multiply(matJoint, matChar, matSub);
      drawPBRMesh('chest_lid', matJoint, 'iron_forged', [0.55, 0.44, 0.24], { metallic: 0.88, roughness: 0.34 }, ['metal_dark']);
    }

    for (const sh of (state.shrines || [])) {
      const active = !sh.used;
      const col = sh.color ? toRGB(sh.color) : [0.35, 0.78, 1.0];
      M.mat4TRS(matTmp, sh.x, 0, sh.z, 0, 0, 0, 1, 1, 1);
      // Dark carved weathered stone monument: shaded strictly by torches, shadows & ambient (ZERO fake self-glow!)
      drawPBRMesh('shrine', matTmp, 'cathedral_wall', [0.38, 0.40, 0.44], {
        emissive: [0, 0, 0], roughness: 0.84, metallic: 0.0,
        pomScale: 0.007, normalStrength: 0.9, worldMacro: 0.45, isWorld: true
      }, ['stone_wall']);
      // ONLY the floating crystal orb at y = 3.05 (+ subtle recessed floor rune glow drawn in VFX pass) is emissive
      if (active) {
        M.mat4TRS(matTmp, sh.x, 3.05 + Math.sin(timeVal * 3.0 + sh.x) * 0.16, sh.z, 0, timeVal * 2.0, 0, 0.30, 0.50, 0.30);
        drawPBRMesh('sphere', matTmp, 'crystal_arcane', col, { emissive: [col[0] * 1.65, col[1] * 1.65, col[2] * 1.65], roughness: 0.18 }, ['white']);
      }
    }

    if (state.townPortal && state.townPortal.floor === state.floor) {
      M.mat4TRS(matTmp, state.townPortal.x, 0, state.townPortal.z, 0, 0, 0, 1, 1, 1);
      drawPBRMesh('portal_ring', matTmp, 'cathedral_wall', [0.34, 0.36, 0.44], { emissive: [0.04, 0.06, 0.14], isWorld: true });
    }

    for (const d of (state.lootDrops || [])) {
      const item = d.item || d;
      const rar = (SOA.RARITY && SOA.RARITY[item.rarity]) || SOA.RARITY.common;
      const col = rar.beamColor ? rar.beamColor : [0.95, 0.84, 0.42];
      const bob = 0.08 + Math.sin(timeVal * 3.8 + d.x * 3.1) * 0.03;
      const isGold = d.kind === 'gold' || item.type === 'gold';
      if (isGold) {
        M.mat4TRS(matTmp, d.x, 0.04, d.z, 0, timeVal * 1.4 + d.z, 0, 0.14, 0.05, 0.14);
        drawPBRMesh('cylinder', matTmp, 'gold_filigree', [0.82, 0.62, 0.18], { emissive: [0.14, 0.09, 0.01], metallic: 0.88, roughness: 0.30 }, ['gold_trim']);
      } else {
        M.mat4TRS(matTmp, d.x, bob, d.z, 0, timeVal * 1.8 + d.z, 0, 0.18, 0.12, 0.18);
        drawPBRMesh('cube', matTmp, 'iron_forged', [0.36, 0.32, 0.28], { emissive: [col[0] * 0.25, col[1] * 0.25, col[2] * 0.25], metallic: 0.72, roughness: 0.40 }, ['metal_dark']);
      }
    }

    for (const pr of (state.projectiles || [])) {
      let col = pr.color ? toRGB(pr.color) : [1.0, 0.46, 0.08];
      const rad = pr.radius || 0.26;
      const ang = pr.angle !== undefined ? pr.angle : Math.atan2(pr.vx || 0, pr.vz || 0);
      const isArrow = pr.kind === 'arrow' || pr.type === 'arrow';
      const pIdent = String((pr.kind || '') + ' ' + (pr.type || '') + ' ' + (pr.element || '') + ' ' + (pr.spellId || pr.spell || '') + ' ' + (pr.id || '') + ' ' + (pr.name || '')).toLowerCase();
      const isFireProj = !isArrow && (/fire|magma|meteor|flame|lava|ember|inferno/.test(pIdent)
        || (!/arcane|frost|ice|lightning|poison|shadow|holy/.test(pIdent) && col[0] > 0.62 && col[0] > col[1] * 1.2));
      if (isFireProj) col = [1.0, 0.42, 0.06];
      // Compact rounded core (never a stretched bright-white capsule!); arrows stay sleek
      M.mat4TRS(matTmp, pr.x, pr.y || 1.15, pr.z, 0, ang, 0,
        isArrow ? 0.065 : rad * 0.40,
        isArrow ? 0.065 : rad * 0.40,
        isArrow ? 0.96 : rad * 0.40);
      const pEm = isFireProj
        ? [2.15, 0.72, 0.09]
        : [col[0] * 1.65, col[1] * 1.45, col[2] * 1.25];
      drawPBRMesh(isArrow ? 'cube' : 'sphere', matTmp, 'white', col, { emissive: pEm, noRim: true });
    }
  }

  // --------------------------------------------------------------------------
  // CINEMATIC 3-HERO CAMPFIRE TITLE SCREEN (Inspired by Screenshot 1!)
  // --------------------------------------------------------------------------
  function drawTitleDiorama(timeVal, previewClass) {
    const sel = previewClass || 'mage';
    for (const cid of ['warrior', 'mage', 'archer']) {
      const target = cid === sel ? 1.0 : 0.0;
      titleStep[cid] = M.lerp(titleStep[cid], target, 0.08);
    }

    const pickMesh = (name, fb) => (hasMesh(name) ? name : fb);

    // ---- 1) EXPANSIVE OPEN-AIR NIGHT CLEARING GROUND ----
    // Dark muddy rocky earth & mossy cobble (96 x 96) blending seamlessly into far mountain mist (zero horizon cutoff!)
    M.mat4TRS(matTmp, 0, -0.02, -14.0, 0, 0, 0, 96, 1, 96);
    drawPBRMesh('plane', matTmp, 'dirt_cobble', [0.15, 0.135, 0.12], {
      uvScale: [28.0, 28.0], pomScale: 0.016, normalStrength: 1.15, wetnessBoost: 0.24,
      roughness: 0.84, worldMacro: 0.85
    }, ['grass_town', 'stone_wall']);

    // ---- 2) SILHOUETTED OUTDOOR RUINS & GNARLED DEAD TREES (OPEN STORMY SKY BEHIND THE HEROES!) ----
    // Lone ruined gothic watchtower back-right (& offset from center) silhouetted against the moonlit clouds
    M.mat4TRS(matTmp, 4.6, -0.1, -10.5, 0, -0.28, 0, 1.05, 1.05, 1.05);
    drawPBRMesh(pickMesh('title_watchtower', 'title_ruin_wall'), matTmp, 'stone_rubble_mossy', [0.12, 0.14, 0.20], {
      pomScale: 0.010, normalStrength: 0.85, wetnessBoost: 0.15, roughness: 0.90, worldMacro: 0.60, isWorld: true
    }, ['stone_wall']);
    // Fractured gothic arch ruin back-left
    M.mat4TRS(matTmp, -5.2, -0.05, -8.2, 0, 0.28, 0, 0.95, 0.95, 0.95);
    drawPBRMesh(pickMesh('title_arch_ruin', 'title_ruin_wall'), matTmp, 'stone_rubble_mossy', [0.11, 0.13, 0.18], {
      pomScale: 0.010, normalStrength: 0.85, wetnessBoost: 0.15, roughness: 0.90, worldMacro: 0.60, isWorld: true
    }, ['stone_wall']);
    // Two sprawling gnarled dead trees framing left & right, twisted bare branches raking across the moonlit sky
    const treeMesh = pickMesh('title_dead_tree', 'tree_dead');
    M.mat4TRS(matTmp, -5.4, 0.0, -4.2, 0, 0.6, 0, 0.92, 0.92, 0.92);
    drawPBRMesh(treeMesh, matTmp, 'bark_oak', [0.10, 0.09, 0.11], {
      roughness: 0.92, normalStrength: 0.90, worldMacro: 0.40, isWorld: true
    }, ['wood_planks']);
    M.mat4TRS(matTmp, 5.6, 0.0, -4.8, 0, -1.1, 0, 0.98, 0.98, 0.98);
    drawPBRMesh(treeMesh, matTmp, 'bark_oak', [0.10, 0.09, 0.11], {
      roughness: 0.92, normalStrength: 0.90, worldMacro: 0.40, isWorld: true
    }, ['wood_planks']);

    // ---- 3) SCULPTED MOSSY BOULDERS, RUBBLE PILES & DENSE DARK GRASS / FERN CLUSTERS (CENTER KEPT CLEAR!) ----
    const boulders = [
      // x, z, sx, sy, sz, rotY
      [-2.95, 0.42, 0.58, 0.34, 0.50, 0.30], [-3.62, -0.38, 0.74, 0.42, 0.62, 1.20],
      [2.98, 0.50, 0.62, 0.36, 0.54, 2.10], [3.78, -0.28, 0.80, 0.46, 0.66, 0.70],
      [-2.25, -1.28, 0.46, 0.28, 0.40, 0.90], [2.42, -1.40, 0.52, 0.30, 0.44, 2.40],
      [-1.10, -3.40, 0.86, 0.48, 0.74, 0.50], [1.85, -3.85, 0.98, 0.52, 0.84, 1.70],
      [0.35, -5.60, 1.20, 0.62, 1.00, 0.80], [-4.30, -2.20, 0.90, 0.52, 0.78, 1.40],
      [4.45, -2.05, 0.92, 0.50, 0.80, 0.20], [-6.20, -5.60, 1.35, 0.75, 1.15, 0.60],
      [6.40, -6.20, 1.45, 0.80, 1.25, 1.10]
    ];
    for (let i = 0; i < boulders.length; i++) {
      const b = boulders[i];
      M.mat4TRS(matTmp, b[0], -0.02, b[1], 0, b[5], 0, b[2], b[3], b[4]);
      drawPBRMesh('moss_boulder', matTmp, 'moss_boulder', [0.20, 0.20, 0.19], { roughness: 0.86, worldMacro: 0.5, isWorld: true }, ['stone_rubble_mossy', 'stone_wall']);
    }
    const rubblePiles = [
      [2.35, 0.05, 0.72, 0.52, 0.66, 0.85], [-2.70, -0.10, 0.66, 0.46, 0.60, -0.60],
      [1.70, -3.20, 0.92, 0.60, 0.80, -0.30], [-4.80, -7.20, 1.15, 0.78, 1.00, 0.50],
      [4.20, -9.40, 1.25, 0.82, 1.10, 1.60], [-3.50, 0.95, 0.55, 0.36, 0.50, 2.10]
    ];
    for (let i = 0; i < rubblePiles.length; i++) {
      const rp = rubblePiles[i];
      M.mat4TRS(matTmp, rp[0], -0.02, rp[1], 0, rp[5] || 0, 0, rp[2], rp[3], rp[4]);
      drawPBRMesh('rubble_pile', matTmp, 'stone_rubble_mossy', [0.20, 0.21, 0.24], { roughness: 0.88, worldMacro: 0.5, isWorld: true, meshFallback: 'moss_boulder' }, ['stone_wall']);
    }
    const tufts = [
      // x, z, scale, rotY, kind
      [-3.25, 1.88, 1.02, 0.4, 'fern_bush'], [-2.35, 2.32, 0.74, 1.1, 'grass_tuft_lush'],
      [-1.68, 1.52, 0.64, 0.7, 'grass_clump_tall'], [1.72, 1.58, 0.66, 2.2, 'reed_clump'],
      [2.52, 2.30, 0.82, -0.4, 'grass_tuft_lush'], [3.28, 1.72, 1.05, 0.9, 'fern_bush'],
      [-2.55, 0.25, 0.90, 1.5, 'grass_tuft_lush'], [-3.45, -1.05, 1.00, -0.8, 'fern_bush'],
      [2.62, 0.18, 0.86, 1.8, 'grass_clump_tall'], [3.55, -1.20, 1.00, 0.2, 'reed_clump'],
      [-2.20, -1.95, 0.82, 2.5, 'grass_tuft_lush'], [2.18, -2.05, 0.84, 2.6, 'fern_bush'],
      [-1.55, -2.75, 0.95, 0.3, 'fern_bush'], [0.55, -3.10, 0.88, 1.3, 'grass_tuft_lush'],
      [1.45, -3.55, 0.92, 2.0, 'grass_clump_tall'], [-3.85, -3.30, 1.05, 0.6, 'reed_clump'],
      [3.95, -3.45, 1.00, 1.4, 'fern_bush'], [-0.62, -4.55, 0.92, 2.8, 'grass_tuft_lush'],
      [0.95, -4.75, 0.98, 0.9, 'grass_clump_tall'], [-5.10, -3.10, 1.10, 1.9, 'fern_bush'],
      [5.20, -3.35, 1.12, 0.1, 'fern_bush'], [-3.90, 2.10, 1.05, 2.4, 'reed_clump'],
      [3.95, 2.15, 1.08, 0.8, 'grass_clump_tall'], [-1.25, 2.62, 0.72, 1.5, 'grass_tuft_lush'],
      [1.15, 2.72, 0.70, 2.1, 'grass_tuft_lush']
    ];
    for (const tf of tufts) {
      M.mat4TRS(matTmp, tf[0], 0.0, tf[1], 0, tf[3], 0, tf[2], tf[2] * 0.92, tf[2]);
      drawPBRMesh(tf[4], matTmp, 'grass_foliage', [0.19, 0.24, 0.15], {
        doubleSided: true, noRim: true, roughness: 0.88, sss: 0.30, windAmp: 0.06, worldMacro: 0.25,
        meshFallback: 'grass_tuft'
      }, ['grass_town']);
    }

    // ---- 4) DARK STORYTELLING PROPS ALONG OUTER FLANKS (CENTER & HERO SILHOUETTES 100% CLEAN!) ----
    // Left flank: weathered camp supply cache — crate, barrels, broken wagon wheel & split firewood
    M.mat4TRS(matTmp, -3.02, 0.0, -1.52, 0, 0.28, 0, 0.70, 0.62, 0.70);
    drawPBRMesh('crate', matTmp, 'wood_planks', [0.16, 0.13, 0.11], { isWorld: true, roughness: 0.88 });
    M.mat4TRS(matTmp, -3.58, 0.0, -1.18, 0, 0.74, 0, 0.60, 0.72, 0.60);
    drawPBRMesh('barrel', matTmp, 'wood_barrel', [0.17, 0.15, 0.14], { isWorld: true }, ['wood_planks']);
    M.mat4TRS(matTmp, -3.92, 0.0, -1.62, 0, -0.30, 0, 0.64, 0.70, 0.64);
    drawPBRMesh('barrel', matTmp, 'wood_barrel', [0.18, 0.15, 0.13], { isWorld: true }, ['wood_planks']);
    M.mat4TRS(matTmp, -3.86, 0.18, -0.72, 0.05, 0.35, 1.42, 0.52, 0.60, 0.52);
    drawPBRMesh('barrel', matTmp, 'wood_barrel', [0.16, 0.14, 0.13], { isWorld: true }, ['wood_planks']);
    if (hasMesh('wagon_wheel_broken')) {
      M.mat4TRS(matTmp, -3.24, 0.38, -1.34, 0.16, 0.50, 1.24, 1.06, 1.06, 1.06);
      drawPBRMesh('wagon_wheel_broken', matTmp, 'wood_planks', [0.20, 0.16, 0.13], { roughness: 0.90, worldMacro: 0.4, isWorld: true });
    }
    M.mat4TRS(matTmp, -3.42, 0.0, 0.30, 0, 0.42, 0, 0.80, 0.80, 0.80);
    drawPBRMesh(pickMesh('woodpile', 'crate'), matTmp, 'wood_planks', [0.24, 0.18, 0.14], { roughness: 0.88, worldMacro: 0.4, isWorld: true });
    // Right flank: toppled crate stack, split barrel, wheel & rubble breaking symmetry
    M.mat4TRS(matTmp, 3.04, 0.0, -1.45, 0, -0.36, 0, 0.68, 0.60, 0.68);
    drawPBRMesh('crate', matTmp, 'wood_planks', [0.16, 0.14, 0.13], { isWorld: true, roughness: 0.88 });
    M.mat4TRS(matTmp, 3.60, 0.0, -1.05, 0, 0.22, 0, 0.58, 0.70, 0.58);
    drawPBRMesh('barrel', matTmp, 'wood_barrel', [0.17, 0.15, 0.14], { isWorld: true }, ['wood_planks']);
    M.mat4TRS(matTmp, 3.55, 0.20, -0.40, 0.10, -0.62, Math.PI * 0.46, 0.50, 0.58, 0.50);
    drawPBRMesh('barrel', matTmp, 'wood_barrel', [0.17, 0.14, 0.13], { isWorld: true }, ['wood_planks']);
    if (hasMesh('wagon_wheel_broken')) {
      M.mat4TRS(matTmp, 2.74, 0.36, -1.12, -0.14, -0.70, -1.20, 1.00, 1.00, 1.00);
      drawPBRMesh('wagon_wheel_broken', matTmp, 'wood_planks', [0.20, 0.16, 0.13], { roughness: 0.90, worldMacro: 0.4, isWorld: true });
    }
    // Grounded split logs beside the central campfire
    M.mat4TRS(matTmp, -0.92, 0.06, 2.02, 0, 0.55, 0.0, 0.62, 0.62, 0.62);
    drawPBRMesh('camp_logs', matTmp, 'bark_oak', [0.17, 0.12, 0.08], { roughness: 0.90, isWorld: true }, ['wood_planks']);
    M.mat4TRS(matTmp, 0.98, 0.05, 2.18, 0, -0.42, 0.0, 0.52, 0.52, 0.52);
    drawPBRMesh('camp_logs', matTmp, 'bark_oak', [0.16, 0.11, 0.08], { roughness: 0.90, isWorld: true }, ['wood_planks']);

    // ---- 5) CENTRAL FOREGROUND ROARING CAMPFIRE (LOW & CLEAR IN FRONT OF HERO BOOTS LIKE D2R!) ----
    const fireX = 0.0, fireY = -0.05, fireZ = 2.08;
    M.mat4TRS(matTmp, fireX, fireY, fireZ, 0, 0.30, 0, 0.72, 0.72, 0.72);
    drawPBRMesh('camp_stones', matTmp, 'moss_boulder', [0.34, 0.32, 0.30], { roughness: 0.88, worldMacro: 0.45, isWorld: true }, ['stone_wall']);
    drawPBRMesh('camp_logs', matTmp, 'bark_oak', [0.18, 0.115, 0.075], { roughness: 0.88, worldMacro: 0.4, isWorld: true }, ['wood_planks']);
    M.mat4TRS(matTmp, fireX, fireY + 0.070, fireZ, 0, 0, 0, 0.34, 0.105, 0.34);
    drawPBRMesh('sphere', matTmp, 'burning_coals', [0.86, 0.44, 0.14], { emissive: [1.35, 0.36, 0.05], roughness: 0.74, noRim: true }, ['white']);

    // 3 HEROES: Warrior (Left), Sorceress/Mage (Center), Ranger/Archer (Right)
    // Use rarity: 'common' in diorama so steel stays cool burnished silver & bow/staff stay dark wood!
    const heroes = [
      { id: 'warrior', bx: -1.30, bz: -0.34, baseAng: 0.28, wep: 'sword', off: 'shield', arm: 'plate' },
      { id: 'mage',    bx:  0.00, bz: -0.24, baseAng: -0.06, wep: 'staff', off: 'focus', arm: 'robe' },
      { id: 'archer',  bx:  1.30, bz: -0.30, baseAng: -0.32, wep: 'bow', off: 'quiver', arm: 'leather' }
    ];
    for (const h of heroes) {
      const f = titleStep[h.id];
      const hz = h.bz - 0.34 + f * 0.68;
      drawHero({
        classId: h.id,
        x: h.bx, y: 0.0, z: hz,
        angle: h.baseAng * (1.0 - f * 0.35),
        moving: false,
        equipment: {
          weapon: { subtype: h.wep, rarity: 'common', enchantElement: null },
          offhand: { subtype: h.off, rarity: 'common' },
          armor: { subtype: h.arm, rarity: 'common' }
        }
      }, timeVal, true, { selected: h.id === sel });
    }
  }

  // --------------------------------------------------------------------------
  // Dynamic Lights (up to 32 active lights)
  // --------------------------------------------------------------------------
  function gatherLights(state, timeVal, isTitle) {
    const list = [];
    const add = (x, y, z, col, intensity, radius) => {
      const dist = Math.hypot(x - camTarget[0], z - camTarget[2]);
      if (dist > radius + 30) return;
      list.push({ x, y, z, col, intensity, radius, score: (intensity * radius) / (dist + 2.5) });
    };

    if (isTitle) {
      const fl = 0.88 + Math.sin(timeVal * 8.9) * 0.12 + Math.sin(timeVal * 15.3) * 0.06;
      // Central foreground roaring campfire (0.0, 0.38, 2.08): warm orange upward bounce
      // illuminating all 3 heroes' boots, greaves, shields, armor & robes without scorching faces!
      add(0.0, 0.38, 2.08, [1.0, 0.42, 0.08], 4.6 * fl, 8.8);
      // Mid-height warm fire key softly wrapping torsos, shields & chased-gold trim
      add(0.0, 1.15, 1.75, [1.0, 0.52, 0.16], 1.75 * fl, 5.4);
      // Low foreground ember bounce skimming boots & greaves across the muddy clearing floor
      add(0.0, 0.26, 2.38, [1.0, 0.46, 0.12], 1.85 * fl, 5.6);
      // Tight smoky-amethyst orb rim strictly near Sorceress's staff orb
      add(titleOrbWorld[0], titleOrbWorld[1], titleOrbWorld[2], [0.64, 0.24, 0.98], 0.85 + Math.sin(timeVal * 4.5) * 0.10, 2.2);
      // Crisp cool silver-blue moonlight key/fill illuminating watchtower, dead trees, armor & silhouettes
      add(3.6, 5.2, -3.5, [0.46, 0.64, 1.0], 3.4, 22.0);
      add(-3.8, 5.0, -3.2, [0.38, 0.56, 0.96], 2.8, 20.0);
      // Soft cool moonlit rim grazing Archer & Warrior flanks so armor/leather gleam cleanly
      add(2.4, 2.1, 0.7, [0.50, 0.70, 1.0], 1.75, 5.8);
      add(-2.4, 2.1, 0.7, [0.48, 0.66, 1.0], 1.65, 5.8);
      // Gentle focused warm key on the currently selected hero
      const sel = state.previewClass || 'mage';
      const selX = sel === 'warrior' ? -1.30 : sel === 'archer' ? 1.30 : 0.0;
      add(selX, 1.42, 1.65, [1.0, 0.72, 0.42], 0.95, 4.2);
    } else {
      if (state.player) {
        const p = state.player;
        const av = p.buffs && (p.buffs.avatar > 0 || p.buffs.w_avatar > 0);
        const tp = p.buffs && (p.buffs.tempest > 0 || p.buffs.m_tempest > 0);
        add(p.x, (p.y || 0) + 2.1, p.z, av ? [1.0, 0.46, 0.10] : tp ? [0.46, 0.76, 1.0] : [1.0, 0.76, 0.46], av ? 4.2 : tp ? 3.8 : 1.75, av ? 16.0 : tp ? 15.0 : 12.5);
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
          if (m === 'brazier' || m === 'tripod_brazier' || m === 'torch_stand' || m === 'campfire') {
            const fl = 0.84 + Math.sin(timeVal * 9.3 + i * 2.7) * 0.16;
            const ly = m === 'torch_stand' ? 2.35 : m === 'campfire' ? 0.72 : 1.58;
            const baseI = m === 'campfire' ? 5.2 : m === 'torch_stand' ? 3.4 : 4.2;
            const baseR = m === 'campfire' ? 14.5 : 13.5;
            add(p.x, ly, p.z, curBiome.accentLight || [1.0, 0.50, 0.14], baseI * fl, baseR);
            if (m === 'campfire') {
              add(p.x, 0.95, p.z, [1.0, 0.55, 0.20], 2.2 * fl, 7.2);
            }
          } else if (m === 'candelabra_cluster') {
            // Warm amber candle point light for iron candelabra clusters
            const fl = 0.90 + Math.sin(timeVal * 11.7 + i * 2.1) * 0.10;
            add(p.x, 1.78, p.z, [1.0, 0.62, 0.26], 2.4 * fl, 7.4);
          } else if (m === 'forge_dome' || m === 'forge_coals') {
            const fl = 0.90 + Math.sin(timeVal * 7.4 + i) * 0.14;
            add(p.x, 1.35, p.z, [1.0, 0.42, 0.08], 5.4 * fl, 16.0);
          }
        }
      }
      // Glowing ember ground patches cast dynamic warm flicker onto nearby wet bridge flagstones!
      if (state.decals) {
        for (let i = 0; i < state.decals.length; i++) {
          const dc = state.decals[i];
          if (dc && (dc.type === 'fire' || dc.type === 'burning')) {
            const fl = 0.84 + Math.sin(timeVal * 11.2 + i * 3.1) * 0.18;
            add(dc.x, 0.48, dc.z, [1.0, 0.42, 0.08], 3.2 * fl, (dc.radius || 1.1) * 5.6);
          }
        }
      }
      if (mapCache && mapCache.lavaGlowCenters.length > 0) {
        for (let i = 0; i < mapCache.lavaGlowCenters.length; i += 2) {
          const lc = mapCache.lavaGlowCenters[i];
          const fl = 2.6 + 0.60 * (0.5 + 0.5 * Math.sin(timeVal * 2.8 + lc.x + lc.z));
          add(lc.x, 0.60, lc.z, [1.0, 0.32, 0.05], fl, 10.8);
        }
      }
      // Dramatic molten volcanic under-light on Azrael so his obsidian armor, horns & greatsword gleam!
      if (state.bossActive && !state.bossActive.dead && (state.bossActive.hp === undefined || state.bossActive.hp > 0)) {
        const ba = state.bossActive;
        const bIdent = String((ba.meshType || '') + ' ' + (ba.typeId || '') + ' ' + (ba.type || '') + ' ' + (ba.name || '')).toLowerCase();
        if (bIdent.includes('dread') || bIdent.includes('azrael')) {
          const bfl = 0.90 + 0.10 * Math.sin(timeVal * 4.5);
          add(ba.x + 1.2, 1.55, ba.z + 1.5, [1.0, 0.42, 0.10], 4.2 * bfl, 11.0);
          add(ba.x - 1.4, 2.80, ba.z + 0.8, [0.72, 0.78, 1.0], 1.9, 10.0);
        }
      }
      if (mapCache) {
        // Subtle muted warm-amber waypoint glow (NO neon cyan!)
        for (const wp of mapCache.waypoints) add(wp.x, 0.65, wp.z, [0.92, 0.58, 0.24], 0.55, 4.8);
      }
      if (state.townPortal && state.townPortal.floor === state.floor) add(state.townPortal.x, 1.6, state.townPortal.z, [0.32, 0.72, 1.0], 3.2, 11.5);
      if (state.enemies) {
        for (const e of state.enemies) {
          if (e && e.bossBeamActive && e.bossBeamLength > 0) {
            const ba = e.bossBeamAngle || 0, bc = e.bossBeamColor || [1.0, 0.52, 0.14];
            add(e.x + Math.sin(ba) * e.bossBeamLength * 0.45, 1.2, e.z + Math.cos(ba) * e.bossBeamLength * 0.45, bc, 4.8, 13.0);
          }
          if (e && e.bossBeam2Active && e.bossBeamLength > 0) {
            const ba2 = e.bossBeam2Angle || 0, bc = e.bossBeamColor || [1.0, 0.42, 0.08];
            add(e.x + Math.sin(ba2) * e.bossBeamLength * 0.45, 1.2, e.z + Math.cos(ba2) * e.bossBeamLength * 0.45, bc, 4.6, 12.5);
          }
        }
      }
      if (state.lightningBolts) {
        for (const b of state.lightningBolts) {
          const lt = Math.max(0, b.life / (b.maxLife || 0.25));
          add((b.x1 + b.x2) * 0.5, 2.2, (b.z1 + b.z2) * 0.5, b.color ? toRGB(b.color) : [0.58, 0.86, 1.0], 7.8 * lt, 18.5);
          add(b.x2, 0.65, b.z2, [0.72, 0.90, 1.0], 5.6 * lt, 11.0);
        }
      }
      if (state.projectiles) {
        for (let i = 0; i < Math.min(state.projectiles.length, 8); i++) {
          const pr = state.projectiles[i];
          const pCol = pr.color ? toRGB(pr.color) : [1.0, 0.48, 0.12];
          add(pr.x, pr.y || 1.15, pr.z, pCol, 3.8, 10.5);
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

    if (!isShadowPass && mapCache && mapCache.terrainMesh && progTerrain) {
      const t0 = getTex(curBiome.floorTex, ['grass_town']);
      const t1 = getTex(curBiome.altFloorTex, ['dirt_cobble', 'stone_wall']);
      gl.useProgram(progTerrain.prog);
      gl.uniformMatrix4fv(progTerrain.u.u_vp, false, matVP);
      gl.uniformMatrix4fv(progTerrain.u.u_lightVP, false, matLightVP);
      gl.uniform2f(progTerrain.u.u_worldSize, mapCache.worldW, mapCache.worldH);
      gl.uniform3f(progTerrain.u.u_camPos, camPos[0], camPos[1], camPos[2]);
      const terrainPom = mapCache.isTown ? 0.008 : mapCache.isCathedral ? 0.013 : mapCache.isMolten ? 0.017 : 0.012;
      gl.uniform1f(progTerrain.u.u_pomScale, terrainPom);
      gl.uniform1f(progTerrain.u.u_pomSteps, curPomSteps);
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
      gl.uniform2f(progTerrain.u.u_shadowTexel, 1 / shadowSize, 1 / shadowSize);
      gl.uniform1f(progTerrain.u.u_shadowEnabled, shadowFBO ? 1.0 : 0.0);

      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t0.albedo);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t0.normal);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t0.orm || getTex('white').orm);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t1.albedo);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t1.normal);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, t1.orm || getTex('white').orm);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, mapCache.splatTex);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }

      gl.bindVertexArray(mapCache.terrainMesh.vao);
      gl.drawElements(gl.TRIANGLES, mapCache.terrainMesh.count, mapCache.terrainMesh.indexType, 0);

      gl.useProgram(progPBR.prog);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }
    }

    if (mapCache) {
      if (mapCache.walls) drawPBRMesh(mapCache.walls, matI, curBiome.wallTex, [0.92, 0.90, 0.88], { pomScale: 0.012, isWorld: true, worldMacro: 0.45 }, ['stone_wall']);
      if (mapCache.wallTrim) drawPBRMesh(mapCache.wallTrim, matI, curBiome.wallTex, [0.72, 0.70, 0.72], { pomScale: 0.010, isWorld: true, worldMacro: 0.40 }, ['stone_wall']);
    }
    drawWorldProps(state, timeVal);
    if (state.npcs) for (const npc of state.npcs) drawNPC(npc, timeVal, state);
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
    gl.uniform3f(progLiquid.u.u_ambientTop, curBiome.ambientTop[0], curBiome.ambientTop[1], curBiome.ambientTop[2]);
    gl.uniform3f(progLiquid.u.u_fogColor, curBiome.fogColor[0], curBiome.fogColor[1], curBiome.fogColor[2]);
    gl.uniform1f(progLiquid.u.u_fogStart, curBiome.fogStart);
    gl.uniform1f(progLiquid.u.u_fogEnd, curBiome.fogEnd);
    gl.uniform1i(progLiquid.u.u_numLights, curNumLights);
    gl.uniform4fv(progLiquid.u.u_lightPosRad, lightPosRadData);
    gl.uniform4fv(progLiquid.u.u_lightColInt, lightColIntData);
    if (mapCache.lava) { gl.uniform1i(progLiquid.u.u_mode, 0); gl.bindVertexArray(mapCache.lava.vao); gl.drawElements(gl.TRIANGLES, mapCache.lava.count, mapCache.lava.indexType, 0); }
    if (mapCache.water) { gl.uniform1i(progLiquid.u.u_mode, mapCache.isCatacombs ? 1 : 2); gl.bindVertexArray(mapCache.water.vao); gl.drawElements(gl.TRIANGLES, mapCache.water.count, mapCache.water.indexType, 0); }
  }

  function drawVFXAndAuras(state, timeVal, isTitle) {
    // Stronger, tighter Contact AO Grounding Decals + dark charcoal soot beds beneath fire braziers
    if (!isTitle) {
      const aoCol = [0.010, 0.009, 0.012];
      const ao = (x, z, r, a) => drawRuneQuad(x, 0.016, z, r, 0, aoCol, a || 0.76, 6, timeVal, false);
      if (state.player) {
        ao(state.player.x, state.player.z, 0.78, 0.80);
        ao(state.player.x, state.player.z, 0.42, 0.84);
      }
      for (const npc of (state.npcs || [])) ao(npc.x, npc.z, 0.76, 0.76);
      for (const e of (state.enemies || [])) {
        if (!e || (e.hp !== undefined && e.hp <= 0 && !e.dying)) continue;
        const es = e.scale || (e.isBoss ? 1.55 : e.isElite ? 1.18 : 1.0);
        ao(e.x, e.z, (e.isBoss ? 0.96 : 0.76) * es, e.isBoss ? 0.88 : 0.74);
        if (e.isBoss) ao(e.x, e.z, 0.58 * es, 0.86);
      }
      const aoR = { barrel: 0.70, crate: 0.82, sack_pile: 0.90, woodpile: 1.0, cart: 1.65, wooden_wagon: 1.75, bench_work: 1.32, stone_low_wall: 1.48, stone_rubble_wall: 1.52, stone_well: 1.35, rubble_pile: 1.15, weapons_debris: 1.0, pew: 1.40, pew_broken: 1.32, anvil: 0.76, forge_dome: 2.25, brazier: 0.78, tripod_brazier: 0.74, torch_stand: 0.52, lean_to: 2.60, weapon_rack: 1.12, urn: 0.58, sarcophagus: 1.55, altar: 2.0, rock: 1.12, moss_boulder: 1.16, oak_tree_living: 1.45, tree_dead: 1.32, grazing_cow: 1.38, candelabra_cluster: 0.56, cathedral_wall_arch: 1.95, stone_font: 0.92, floor_books_debris: 0.74, masonry_rubble_cluster: 1.28, iron_cage_gibbet: 0.72, wagon_wheel_broken: 0.86 };
      for (const p of (state.props || [])) {
        if (!p || p.broken || p.destroyed) continue;
        const pm = p.mesh || p.type;
        const r = aoR[pm];
        if (r) ao(p.x, p.z, r * (p.scale || 1.0), 0.72);
        // Dark charcoal soot bed beneath tripod braziers, braziers & campfires
        if (pm === 'brazier' || pm === 'tripod_brazier' || pm === 'campfire') {
          drawRuneQuad(p.x, 0.022, p.z, (pm === 'campfire' ? 0.95 : 0.76) * (p.scale || 1.0), (p.x * 3.1) % 6.28, [0.036, 0.032, 0.028], 0.78, 11, timeVal, false);
        }
      }
      for (const ch of (state.chests || [])) ao(ch.x, ch.z, 0.94, 0.72);
      for (const sh of (state.shrines || [])) ao(sh.x, sh.z, 1.30, 0.72);
      if (mapCache) for (const pil of mapCache.pillars) ao(pil.x, pil.z, 1.32, 0.74);
    } else {
      // Tight double-layered grounding contact shadows under all 3 heroes & campfire
      const hxW = -0.24 - 0.34 + titleStep.warrior * 0.68;
      const hxM = -0.02 - 0.34 + titleStep.mage * 0.68;
      const hxA = -0.20 - 0.34 + titleStep.archer * 0.68;
      drawRuneQuad(-1.16, 0.006, hxW, 0.68, 0, [0.008, 0.008, 0.010], 0.86, 6, timeVal, false);
      drawRuneQuad(0.0,   0.006, hxM, 0.64, 0, [0.008, 0.008, 0.010], 0.86, 6, timeVal, false);
      drawRuneQuad(1.16,  0.006, hxA, 0.66, 0, [0.008, 0.008, 0.010], 0.86, 6, timeVal, false);
      // Central foreground campfire: grounded contact occlusion + dark charcoal soot/dirt bed
      drawRuneQuad(0.0, 0.006, 1.72, 1.08, 0, [0.040, 0.030, 0.024], 0.62, 11, timeVal, false);
      drawRuneQuad(0.0, 0.004, 1.72, 0.92, 0, [0.008, 0.006, 0.006], 0.86, 6, timeVal, false);
    }

    // Persistent Ground Decals: blood (1), dirt/mud/moss/ash (11), scorch/burning (8), frost (9)
    // Automatically lifts onto elevated T.BRIDGE stone slab (y=0.098) so bridge blood/burning patches never clip underneath!
    if (!isTitle && state.decals) {
      const mp = state.map, ts = (mp && mp.tileSize) || SOA.TILE_SIZE;
      const mox = (mp && mp.offsetX) || 0, moz = (mp && mp.offsetZ) || 0;
      for (const dc of state.decals) {
        const dt = String(dc.type || 'blood').toLowerCase();
        const style = (dt === 'scorch' || dt === 'fire' || dt === 'burning') ? 8
          : (dt === 'frost' || dt === 'ice') ? 9
          : (dt === 'dirt' || dt === 'mud' || dt === 'moss' || dt === 'ash' || dt === 'puddle' || dt === 'damp') ? 11
          : 1;
        let dy = 0.026;
        if (mp && mp.tiles) {
          const gx = Math.floor((dc.x - mox) / ts), gz = Math.floor((dc.z - moz) / ts);
          if (getTile(mp, gx, gz) === T.BRIDGE) dy = 0.098;
        }
        const dCol = dc.color ? toRGB(dc.color) : (style === 11 ? [0.16, 0.13, 0.09] : [0.24, 0.015, 0.015]);
        drawRuneQuad(dc.x, dy, dc.z, dc.radius || 0.95, dc.rot || 0, dCol, dc.alpha !== undefined ? dc.alpha : 0.80, style, timeVal, false);
      }
    }

    // Title Screen: CENTRAL FOREGROUND ROARING CAMPFIRE (0.0, -0.05, 2.08) + dark smoke + low clearing mist + embers
    if (isTitle) {
      const fx = 0.0, fy = -0.05, fz = 2.08;
      fxReset();
      pushFlameBillboard(fx, fy + 0.09, fz, 0.62, 0.58, 1.06, 0.84, 0.56, 3.1);
      pushFlameBillboard(fx + 0.11, fy + 0.10, fz - 0.04, 0.42, 0.46, 1.15, 0.76, 0.44, 11.7);
      pushFlameBillboard(fx - 0.10, fy + 0.10, fz + 0.04, 0.40, 0.42, 1.08, 0.70, 0.40, 21.4);
      pushFlameBillboard(fx + 0.02, fy + 0.12, fz + 0.08, 0.30, 0.34, 1.20, 0.82, 0.50, 31.8);
      fxFlush(progFlame, true, timeVal);

      // Dark backlit curling smoke column + low cool ground mist drifting across the clearing floor
      fxReset();
      for (let k = 0; k < 4; k++) {
        const ph = (timeVal * 0.24 + k * 0.25) % 1.0;
        pushBillboard(fx + Math.sin(timeVal * 0.65 + k * 2.1) * 0.34 * ph, fy + 0.86 + ph * 2.6, fz - 0.08, 0.78 + ph * 1.05, 0.85, 0.55, 0.32, (1.0 - ph) * 0.20);
      }
      for (let m = 0; m < 6; m++) {
        const mx = -4.2 + m * 1.7 + Math.sin(timeVal * 0.18 + m * 2.3) * 0.55;
        pushBillboard(mx, 0.22 + (m % 2) * 0.14, -1.35 + (m % 3) * 0.85, 2.4, 0.12, 0.16, 0.26, 0.11);
      }
      fxFlush(progSmoke, false, timeVal);

      // Campfire ember sparks + drifting ash motes + restrained smoky-amethyst orb halo!
      fxReset();
      pushBillboard(titleOrbWorld[0], titleOrbWorld[1], titleOrbWorld[2], 0.22 + Math.sin(timeVal * 5.2) * 0.02, 0.46, 0.14, 0.92, 0.36);
      pushBillboard(titleOrbWorld[0], titleOrbWorld[1], titleOrbWorld[2], 0.10, 0.88, 0.42, 1.45, 0.56);
      for (let i = 0; i < 36; i++) {
        const ph = (timeVal * (0.34 + (i % 5) * 0.08) + i * 0.19) % 1.0;
        const ex = fx + Math.sin(i * 4.7 + timeVal * 2.1) * (0.16 + ph * 0.72) + ph * (i % 2 === 0 ? 0.30 : -0.26);
        const ey = fy + 0.24 + ph * 3.2;
        const ez = fz + Math.cos(i * 3.1 + timeVal * 1.7) * (0.14 + ph * 0.50);
        pushBillboard(ex, ey, ez, 0.032 + (i % 3) * 0.012, 2.1, 0.85, 0.20, (1.0 - ph) * 0.94);
      }
      for (let i = 0; i < 20; i++) {
        const ph = (timeVal * 0.10 + i * 0.27) % 1.0;
        const ax = -5.0 + ((i * 1.37 + timeVal * 0.18) % 10.0);
        const ay = 0.4 + ph * 3.0;
        const az = -2.6 + (i % 5) * 0.9;
        pushBillboard(ax, ay, az, 0.028, 0.62, 0.68, 0.82, Math.sin(ph * Math.PI) * 0.22);
      }
      fxFlush(progFX, true);
      return;
    }

    // Remove tacky permanent yellow wireframe circle under player in town!
    if (state.player) {
      const p = state.player, cd = SOA.CLASSES[p.classId || 'warrior'] || SOA.CLASSES.warrior;
      const av = p.buffs && (p.buffs.avatar > 0 || p.buffs.w_avatar > 0);
      const tp = p.buffs && (p.buffs.tempest > 0 || p.buffs.m_tempest > 0);
      const inCombatBuff = av || tp || (p.buffs && p.buffs.warcry > 0);
      if (inCombatBuff) {
        drawRuneQuad(p.x, 0.035, p.z, av ? 1.95 : 1.35, 0, av ? [1.0, 0.42, 0.08] : tp ? [0.42, 0.74, 1.0] : cd.auraColor, av ? 0.58 : 0.36, 0, timeVal, false);
      } else if (!curBiome.isSafe) {
        drawRuneQuad(p.x, 0.032, p.z, 0.92, 0, cd.auraColor, 0.16, 0, timeVal, false);
      }
    }

    // Enemy auras + Azrael crown flare (progFX) + Boss Sweeping Laser Beams (progRibbon) + Spinning Spectral Scythes (progPBR)
    if (state.enemies) {
      const pushBeamRibbon = (ax, ay, az, bx, by, bz, hw, r, g, bl, a) => {
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const px = -dz / len * hw, pz = dx / len * hw;
        fxPushVert(ax - px, ay, az - pz, 0, 0, r, g, bl, a);
        fxPushVert(ax + px, ay, az + pz, 0, 1, r, g, bl, a);
        fxPushVert(bx + px, by, bz + pz, 1, 1, r, g, bl, a);
        fxPushVert(ax - px, ay, az - pz, 0, 0, r, g, bl, a);
        fxPushVert(bx + px, by, bz + pz, 1, 1, r, g, bl, a);
        fxPushVert(bx - px, by, bz - pz, 1, 0, r, g, bl, a);
      };

      // Pass A: Ground boss/elite runes & Azrael crown additive flares
      fxReset();
      for (const e of state.enemies) {
        if (!e || (e.hp !== undefined && e.hp <= 0)) continue;
        const type = String(e.meshType || e.typeId || e.type || '').toLowerCase();
        if (e.isBoss || e.isElite || e.elite) {
          drawRuneQuad(e.x, 0.032, e.z, e.isBoss ? 2.15 : 1.22, 0, e.isBoss ? [0.92, 0.24, 0.08] : [0.85, 0.58, 0.16], e.isBoss ? 0.42 : 0.28, 0, timeVal, false);
        }
        if (type.includes('dreadlord') || type.includes('dread_lord')) {
          const s = e.scale || 1.55;
          const pulse = 0.88 + 0.14 * Math.sin(timeVal * 6.0);
          pushBillboard(e.x, (e.y || 0) + 2.65 * s, e.z, 0.78 * pulse, 1.4, 0.45, 0.12, 0.58);
          pushBillboard(e.x, (e.y || 0) + 2.65 * s, e.z, 0.44 * pulse, 2.6, 1.65, 0.58, 0.78);
        }
      }
      fxFlush(progFX, true);

      // Pass B: Sweeping Boss Laser Beams (Archbishop Malakor single, Azrael dual!)
      fxReset();
      const beamHits = [];
      for (const e of state.enemies) {
        if (!e || (e.hp !== undefined && e.hp <= 0)) continue;
        if ((e.bossBeamActive || e.bossBeam2Active) && e.bossBeamLength > 0) {
          const bCol = e.bossBeamColor || [1.0, 0.48, 0.12];
          const bLen = e.bossBeamLength, bw = (e.bossBeamWidth || 1.22) * 0.5;
          const by = 1.42 + (e.airborneHeight || 0) * 0.45;
          const angles = [];
          if (e.bossBeamActive) angles.push(e.bossBeamAngle || 0);
          if (e.bossBeam2Active) angles.push(e.bossBeam2Angle || 0);
          for (const ba of angles) {
            const sx = e.x + Math.sin(ba) * 0.8, sz = e.z + Math.cos(ba) * 0.8;
            const ex = e.x + Math.sin(ba) * bLen, ez = e.z + Math.cos(ba) * bLen;
            pushBeamRibbon(sx, by, sz, ex, 0.36, ez, bw * 1.45, bCol[0], bCol[1], bCol[2], 0.36);
            pushBeamRibbon(sx, by, sz, ex, 0.36, ez, bw * 0.65, bCol[0] * 1.5, bCol[1] * 1.4, bCol[2] * 1.2, 0.78);
            pushBeamRibbon(sx, by, sz, ex, 0.36, ez, bw * 0.22, 2.8, 2.6, 2.2, 0.96);
            beamHits.push({ sx, sy: by, sz, ex, ez, col: bCol });
          }
        }
      }
      fxFlush(progRibbon, true);
      if (beamHits.length > 0) {
        fxReset();
        for (const bh of beamHits) {
          drawRuneQuad(bh.ex, 0.08, bh.ez, 1.45, 0, bh.col, 0.72, 10, timeVal, false);
          pushBillboard(bh.sx, bh.sy, bh.sz, 0.95, bh.col[0] * 1.8, bh.col[1] * 1.5, bh.col[2] * 1.1, 0.82);
          pushBillboard(bh.ex, 0.38, bh.ez, 1.25, bh.col[0] * 1.9, bh.col[1] * 1.6, bh.col[2] * 1.2, 0.78);
        }
        fxFlush(progFX, true);
      }

      // Pass C: Spinning Boomerang Spectral Scythes (Plague Warden!)
      const activeOrbiters = [];
      for (const e of state.enemies) {
        if (!e || (e.hp !== undefined && e.hp <= 0) || !e.bossOrbiters || e.bossOrbiters.length === 0) continue;
        for (const ob of e.bossOrbiters) {
          const oc = ob.color || [0.28, 1.0, 0.50];
          drawRuneQuad(ob.x, ob.y || 1.22, ob.z, ob.radius || 1.35, ob.angle || 0, oc, 0.70, 10, timeVal, false);
          activeOrbiters.push({ ob, oc });
        }
      }
      if (activeOrbiters.length > 0) {
        gl.useProgram(progPBR.prog);
        if (shadowTex) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }
        for (const { ob, oc } of activeOrbiters) {
          M.mat4TRS(matTmp, ob.x, ob.y || 1.22, ob.z, Math.PI * 0.5, ob.angle || 0, 0, 1.35, 1.35, 1.35);
          drawPBRMesh('weapon_axe', matTmp, 'iron_forged', oc, { emissive: [oc[0] * 1.4, oc[1] * 1.4, oc[2] * 1.4], metallic: 0.90, roughness: 0.22 }, ['metal_dark']);
        }
      }
    }

    // Waypoint flushed subtle muted warm-amber carved stone runes (ZERO bright neon cyan frisbee!)
    if (mapCache) {
      for (const wp of mapCache.waypoints) drawRuneQuad(wp.x, 0.044, wp.z, 1.04, 0, [0.78, 0.52, 0.20], 0.36, 5, timeVal, false);
      for (const st of mapCache.stairsDown) drawRuneQuad(st.x, 1.56, st.z, 1.05, 0, mapCache.isMolten ? [1.0, 0.4, 0.08] : [0.66, 0.36, 1.0], 0.88, 4, timeVal, true);
      for (const st of mapCache.stairsUp) drawRuneQuad(st.x, 1.56, st.z, 1.05, 0, [0.42, 0.82, 1.0], 0.85, 4, timeVal, true);
    }
    if (state.townPortal && state.townPortal.floor === state.floor) drawRuneQuad(state.townPortal.x, 1.48, state.townPortal.z, 1.02, 0, [0.28, 0.72, 1.0], 0.95, 4, timeVal, true);
    for (const sh of (state.shrines || [])) if (!sh.used) drawRuneQuad(sh.x, 0.048, sh.z, 1.45, 0, sh.color ? toRGB(sh.color) : [0.72, 0.58, 0.28], 0.44, 5, timeVal, false);
    for (const aoe of (state.aoeEffects || [])) {
      const lifeT = aoe.maxLife ? Math.max(0, Math.min(1, aoe.life / aoe.maxLife)) : 0.85;
      const aCol = aoe.color ? toRGB(aoe.color) : [0.95, 0.44, 0.14];
      if (aoe.shape === 'line' && aoe.length) {
        const ba = aoe.angle || 0, bl = aoe.length, bw = (aoe.width || 1.5) * 0.5;
        fxReset();
        const px = -Math.cos(ba) * bw, pz = Math.sin(ba) * bw;
        const ex = aoe.x + Math.sin(ba) * bl, ez = aoe.z + Math.cos(ba) * bl;
        fxPushVert(aoe.x - px, 0.06, aoe.z - pz, 0, 0, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxPushVert(aoe.x + px, 0.06, aoe.z + pz, 0, 1, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxPushVert(ex + px, 0.06, ez + pz, 1, 1, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxPushVert(aoe.x - px, 0.06, aoe.z - pz, 0, 0, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxPushVert(ex + px, 0.06, ez + pz, 1, 1, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxPushVert(ex - px, 0.06, ez - pz, 1, 0, aCol[0], aCol[1], aCol[2], lifeT * 0.45);
        fxFlush(progRibbon, true);
      } else {
        const isRing = aoe.kind === 'shockwave' || aoe.type === 'shockwave' || aoe.kind === 'nova' || aoe.type === 'nova';
        drawRuneQuad(aoe.x, 0.052, aoe.z, aoe.radius || 2.5, 0, aCol, lifeT * (isRing ? 0.78 : 0.62), isRing ? 10 : 3, timeVal, false);
      }
    }

    for (const d of (state.lootDrops || [])) {
      const item = d.item || d, rar = (SOA.RARITY && SOA.RARITY[item.rarity]) || SOA.RARITY.common;
      if (!rar.beamColor) continue;
      drawLootBeam(d.x, 0.08, d.z, item.rarity === 'legendary' ? 0.30 : 0.20, item.rarity === 'legendary' ? 6.2 : item.rarity === 'epic' ? 5.0 : item.rarity === 'rare' ? 4.0 : 2.8, rar.beamColor, item.rarity === 'legendary' ? 0.56 : item.rarity === 'epic' ? 0.44 : item.rarity === 'rare' ? 0.34 : 0.24, timeVal);
    }

    // 3D Socket-Attached Weapon Smear Ribbons (SOA.Anim.getActiveTrails): tapered steel-core + elemental-edge quads
    if (!isTitle && SOA.Anim && typeof SOA.Anim.getActiveTrails === 'function') {
      let activeTrails = null;
      try { activeTrails = SOA.Anim.getActiveTrails(); } catch (err) { reportAnimError('getActiveTrails', err); activeTrails = null; }
      if (activeTrails && activeTrails.length > 0) {
        fxReset();
        for (let ti = 0; ti < activeTrails.length; ti++) {
          const tr = activeTrails[ti];
          if (!tr || !tr.samples) continue;
          const n = Math.min(tr.samples.length, tr.count !== undefined ? tr.count : tr.samples.length);
          if (n < 2) continue;
          const tc = resolveTrailColor(tr.color, TRAIL_COL_HERO_WARRIOR);
          const cr = tc[0], cg = tc[1], cb = tc[2];
          for (let i = 0; i < n - 1; i++) {
            const a = tr.samples[i], b = tr.samples[i + 1];
            if (!a || !b) continue;
            const ma = a.maxAge > 0 ? a.maxAge : 0.22, mb = b.maxAge > 0 ? b.maxAge : 0.22;
            let fa = 1 - (a.age || 0) / ma, fb = 1 - (b.age || 0) / mb;
            if (fa <= 0.015 || fb <= 0.015) continue;
            if (fa > 1) fa = 1;
            if (fb > 1) fb = 1;
            // Taper the visible blade span: as a sample ages, its hilt end recedes toward the tip so
            // the ribbon narrows to a razor point at expiry (fade 1 = full blade, fade 0 = collapsed to tip)
            const ta = 1 - fa, tb = 1 - fb;
            const iax = a.bx + (a.tx - a.bx) * ta, iay = a.by + (a.ty - a.by) * ta, iaz = a.bz + (a.tz - a.bz) * ta;
            const ibx = b.bx + (b.tx - b.bx) * tb, iby = b.by + (b.ty - b.by) * tb, ibz = b.bz + (b.tz - b.bz) * tb;
            // Steel-core midpoint (58% along the tapered blade)
            const mxa = iax + (a.tx - iax) * 0.58, mya = iay + (a.ty - iay) * 0.58, mza = iaz + (a.tz - iaz) * 0.58;
            const mxb = ibx + (b.tx - ibx) * 0.58, myb = iby + (b.ty - iby) * 0.58, mzb = ibz + (b.tz - ibz) * 0.58;
            // Hot outer cutting edge (extends to 104% of the tapered blade tip)
            const oax = iax + (a.tx - iax) * 1.04, oay = iay + (a.ty - iay) * 1.04, oaz = iaz + (a.tz - iaz) * 1.04;
            const obx = ibx + (b.tx - ibx) * 1.04, oby = iby + (b.ty - iby) * 1.04, obz = ibz + (b.tz - ibz) * 1.04;
            // Layer 1: sleek burnished-steel inner blade sweep (dim hilt -> bright mid-blade)
            fxPushVert(iax, iay, iaz, 0, 0, 0.42, 0.50, 0.64, fa * 0.14);
            fxPushVert(mxa, mya, mza, 0, 1, 0.92, 1.02, 1.20, fa * 0.74);
            fxPushVert(mxb, myb, mzb, 1, 1, 0.92, 1.02, 1.20, fb * 0.74);
            fxPushVert(iax, iay, iaz, 0, 0, 0.42, 0.50, 0.64, fa * 0.14);
            fxPushVert(mxb, myb, mzb, 1, 1, 0.92, 1.02, 1.20, fb * 0.74);
            fxPushVert(ibx, iby, ibz, 1, 0, 0.42, 0.50, 0.64, fb * 0.14);
            // Layer 2: crisp luminous elemental leading edge (mid -> razor outer)
            fxPushVert(mxa, mya, mza, 0, 0, cr * 1.30, cg * 1.20, cb * 1.05, fa * 0.44);
            fxPushVert(oax, oay, oaz, 0, 1, cr * 2.20, cg * 2.00, cb * 1.85, fa * 0.95);
            fxPushVert(obx, oby, obz, 1, 1, cr * 2.20, cg * 2.00, cb * 1.85, fb * 0.95);
            fxPushVert(mxa, mya, mza, 0, 0, cr * 1.30, cg * 1.20, cb * 1.05, fa * 0.44);
            fxPushVert(obx, oby, obz, 1, 1, cr * 2.20, cg * 2.00, cb * 1.85, fb * 0.95);
            fxPushVert(mxb, myb, mzb, 1, 0, cr * 1.30, cg * 1.20, cb * 1.05, fb * 0.44);
          }
        }
        fxFlush(progRibbon, true);
      }
    }

    // Sharpened melee cleave slash ribbons: sleek tapered burnished-steel core + glowing ember leading edge
    if (state.slashArcs && state.slashArcs.length > 0) {
      fxReset();
      for (const sa of state.slashArcs) {
        const lifeT = Math.max(0, sa.life / (sa.maxLife || 0.25)), col = sa.color ? toRGB(sa.color) : [1.0, 0.58, 0.16];
        const rad = sa.radius || 2.4, arc = sa.arcSpan || sa.arc || Math.PI * 0.75, startA = (sa.angle || 0) - arc * 0.5, y = sa.y || 1.15;
        const segs = 20;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs, t1 = (i + 1) / segs;
          const a0 = startA + t0 * arc, a1 = startA + t1 * arc;
          const s0 = Math.sin(t0 * Math.PI), s1 = Math.sin(t1 * Math.PI);
          const taper0 = Math.pow(s0, 0.72), taper1 = Math.pow(s1, 0.72);
          const f0 = taper0 * lifeT, f1 = taper1 * lifeT;
          // Razor-sleek kinetic ribbon: drastically narrowed steel glint + ember edge tapering to sharp tips
          const outer0 = rad * (0.86 + 0.14 * taper0), outer1 = rad * (0.86 + 0.14 * taper1);
          const steelInner0 = outer0 - rad * 0.18 * taper0, steelInner1 = outer1 - rad * 0.18 * taper1;
          const steelMid0 = outer0 - rad * 0.045 * taper0, steelMid1 = outer1 - rad * 0.045 * taper1;
          const sin0 = Math.sin(a0), cos0 = Math.cos(a0), sin1 = Math.sin(a1), cos1 = Math.cos(a1);
          // Layer 1: sharp burnished-steel kinetic glint ribbon (alpha 0.28 max — no blown-out white sheet!)
          const steelA = 0.28;
          fxPushVert(sa.x + sin0 * steelInner0, y, sa.z + cos0 * steelInner0, t0, 0.0, 0.50, 0.62, 0.82, f0 * steelA * 0.22);
          fxPushVert(sa.x + sin0 * steelMid0,   y, sa.z + cos0 * steelMid0,   t0, 0.82, 0.94, 1.06, 1.26, f0 * steelA);
          fxPushVert(sa.x + sin1 * steelMid1,   y, sa.z + cos1 * steelMid1,   t1, 0.82, 0.94, 1.06, 1.26, f1 * steelA);
          fxPushVert(sa.x + sin0 * steelInner0, y, sa.z + cos0 * steelInner0, t0, 0.0, 0.50, 0.62, 0.82, f0 * steelA * 0.22);
          fxPushVert(sa.x + sin1 * steelMid1,   y, sa.z + cos1 * steelMid1,   t1, 0.82, 0.94, 1.06, 1.26, f1 * steelA);
          fxPushVert(sa.x + sin1 * steelInner1, y, sa.z + cos1 * steelInner1, t1, 0.0, 0.50, 0.62, 0.82, f1 * steelA * 0.22);
          // Layer 2: thin glowing ember / elemental leading cutting edge (alpha 0.62 max)
          const edgeInner0 = outer0 - rad * 0.07 * taper0, edgeInner1 = outer1 - rad * 0.07 * taper1;
          const edgeOuter0 = outer0 + rad * 0.018 * taper0, edgeOuter1 = outer1 + rad * 0.018 * taper1;
          const edgeA = 0.62;
          fxPushVert(sa.x + sin0 * edgeInner0, y + 0.01, sa.z + cos0 * edgeInner0, t0, 0.15, col[0] * 1.12, col[1] * 0.70, col[2] * 0.42, f0 * edgeA * 0.34);
          fxPushVert(sa.x + sin0 * edgeOuter0, y + 0.01, sa.z + cos0 * edgeOuter0, t0, 0.85, col[0] * 1.55, col[1] * 0.95, col[2] * 0.50, f0 * edgeA);
          fxPushVert(sa.x + sin1 * edgeOuter1, y + 0.01, sa.z + cos1 * edgeOuter1, t1, 0.85, col[0] * 1.55, col[1] * 0.95, col[2] * 0.50, f1 * edgeA);
          fxPushVert(sa.x + sin0 * edgeInner0, y + 0.01, sa.z + cos0 * edgeInner0, t0, 0.15, col[0] * 1.12, col[1] * 0.70, col[2] * 0.42, f0 * edgeA * 0.34);
          fxPushVert(sa.x + sin1 * edgeOuter1, y + 0.01, sa.z + cos1 * edgeOuter1, t1, 0.85, col[0] * 1.55, col[1] * 0.95, col[2] * 0.50, f1 * edgeA);
          fxPushVert(sa.x + sin1 * edgeInner1, y + 0.01, sa.z + cos1 * edgeInner1, t1, 0.15, col[0] * 1.12, col[1] * 0.70, col[2] * 0.42, f1 * edgeA * 0.34);
        }
      }
      fxFlush(progRibbon, true);
    }

    // Studio-quality Bloomed Multi-Pass Lightning (wide halo + corona + white-hot core + branches + impact scorch!)
    if (state.lightningBolts && state.lightningBolts.length > 0) {
      const pushBoltSeg = (ax, ay, az, bx, by, bz, hw, r, g, bl, a) => {
        const rx = camRight[0] * hw, ry = camRight[1] * hw, rz = camRight[2] * hw;
        fxPushVert(ax - rx, ay - ry, az - rz, 0, 0, r, g, bl, a);
        fxPushVert(ax + rx, ay + ry, az + rz, 0, 1, r, g, bl, a);
        fxPushVert(bx + rx, by + ry, bz + rz, 1, 1, r, g, bl, a);
        fxPushVert(ax - rx, ay - ry, az - rz, 0, 0, r, g, bl, a);
        fxPushVert(bx + rx, by + ry, bz + rz, 1, 1, r, g, bl, a);
        fxPushVert(bx - rx, by - ry, bz - rz, 1, 0, r, g, bl, a);
      };
      fxReset();
      const boltImpacts = [];
      for (let bi = 0; bi < state.lightningBolts.length; bi++) {
        const b = state.lightningBolts[bi];
        const lifeT = Math.max(0, b.life / (b.maxLife || 0.25));
        const bCol = b.color ? toRGB(b.color) : [0.38, 0.62, 1.0];
        const seed = (b.seed !== undefined ? b.seed : (b.x1 * 13.7 + b.z2 * 7.3 + bi * 5.1));
        const flicker = Math.floor(timeVal * 28.0) * 1.43;
        const segs = 24;
        const wMod = 0.72 + lifeT * 0.42;
        // Drastically narrowed arc profile: razor core / tight corona / deep blue-violet halo
        const coreW = 0.032 * wMod, coronaW = 0.095 * wMod, haloW = 0.26 * wMod;
        let px = b.x1, py = b.y1, pz = b.z1;
        boltImpacts.push({ x: b.x2, z: b.z2, lifeT, col: bCol, seed });
        for (let i = 1; i <= segs; i++) {
          const t = i / segs;
          let nx = M.lerp(b.x1, b.x2, t), ny = M.lerp(b.y1, b.y2, t), nz = M.lerp(b.z1, b.z2, t);
          if (i < segs) {
            // Jagged high-frequency midpoint jitter (fractal crackle) strongest mid-span
            const amp = 0.42 * Math.sin(t * Math.PI);
            const hf = Math.sin(i * 41.3 + seed * 1.7 + flicker) * 0.36;
            nx += (Math.sin(i * 19.7 + seed + flicker) * 0.64 + hf) * amp;
            ny += Math.cos(i * 23.1 + seed * 1.3 + flicker * 0.7) * (amp * 0.36);
            nz += (Math.cos(i * 17.3 + seed * 0.9 - flicker) * 0.64 + Math.sin(i * 37.9 + seed + flicker) * 0.36) * amp;
          }
          // Wide electric royal-blue/violet halo + narrow corona + razor white-hot core
          pushBoltSeg(px, py, pz, nx, ny, nz, haloW, 0.24, 0.42, 1.80, lifeT * 0.30);
          pushBoltSeg(px, py, pz, nx, ny, nz, coronaW, 0.46, 0.66, 2.25, lifeT * 0.62);
          pushBoltSeg(px, py, pz, nx, ny, nz, coreW, 2.8, 3.0, 3.8, lifeT * 0.98);

          // 5 thin jagged branching micro-forks splitting off the main channel
          if (i === 4 || i === 8 || i === 12 || i === 16 || i === 20) {
            let bx0 = nx, by0 = ny, bz0 = nz;
            const forkId = i / 4;
            const sideSign = (((i / 4) + bi) % 2 === 0 ? 1 : -1);
            const yaw = seed * 0.7 + forkId * 1.9;
            for (let k = 1; k <= 5; k++) {
              const step = 0.30;
              const jx = Math.sin(k * 7.1 + seed + forkId) * 0.55;
              const jz = Math.cos(k * 9.3 + seed - flicker * 0.6 + forkId) * 0.55;
              const bx1 = bx0 + (Math.sin(yaw) * 0.85 * sideSign + jx) * step;
              const by1 = Math.max(0.08, by0 - (0.36 + 0.26 * Math.cos(k * 5.3 + seed + forkId * 0.7)) * step);
              const bz1 = bz0 + (Math.cos(yaw) * 0.85 + jz) * step;
              const ff = 1.0 - k * 0.15;
              pushBoltSeg(bx0, by0, bz0, bx1, by1, bz1, haloW * 0.40 * ff, 0.24, 0.42, 1.80, lifeT * 0.24 * ff);
              pushBoltSeg(bx0, by0, bz0, bx1, by1, bz1, coreW * 0.72 * ff, 2.2, 2.5, 3.4, lifeT * 0.82 * ff);
              bx0 = bx1; by0 = by1; bz0 = bz1;
            }
          }
          px = nx; py = ny; pz = nz;
        }
      }
      fxFlush(progRibbon, true);

      // Floor scorch flash & spark burst at lightning strike endpoints
      for (const imp of boltImpacts) {
        drawRuneQuad(imp.x, 0.048, imp.z, 1.15, imp.seed, [0.025, 0.022, 0.028], imp.lifeT * 0.55, 8, timeVal, false);
        drawRuneQuad(imp.x, 0.068, imp.z, 1.55 * (0.65 + (1.0 - imp.lifeT) * 0.75), 0, imp.col, imp.lifeT * 0.72, 10, timeVal, false);
      }
      fxReset();
      for (const imp of boltImpacts) {
        pushBillboard(imp.x, 0.25, imp.z, 1.15 * imp.lifeT, imp.col[0] * 1.4, imp.col[1] * 1.6, imp.col[2] * 2.4, imp.lifeT * 0.65);
        for (let k = 0; k < 6; k++) {
          const ang = k * 1.047 + imp.seed;
          const dist = (1.0 - imp.lifeT) * 1.65 + 0.15;
          pushBillboard(imp.x + Math.cos(ang) * dist, 0.18 + Math.sin(imp.lifeT * Math.PI) * 0.45, imp.z + Math.sin(ang) * dist, 0.085, 2.4, 2.6, 3.2, imp.lifeT * 0.92);
        }
      }
      fxFlush(progFX, true);
    }

    // Asymmetric Flickering Fire Tongues (braziers, tripod braziers, torches, forge hearth, campfires — NO lava wallpaper walls!)
    fxReset();
    for (let i = 0; i < (state.props || []).length; i++) {
      const p = state.props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type;
      if (m === 'brazier' || m === 'tripod_brazier' || m === 'torch_stand' || m === 'campfire') {
        const c = curBiome.accentLight || [1.0, 0.50, 0.14];
        const tr = c[1] > c[0] * 1.1 ? 0.25 : 1.06, tg = c[1] > c[0] * 1.1 ? 1.35 : 0.86, tb = c[1] > c[0] * 1.1 ? 0.75 : 0.62;
        const fy = m === 'torch_stand' ? 2.00 : m === 'campfire' ? 0.20 : (m === 'tripod_brazier' ? 1.36 : 1.16);
        const w = m === 'torch_stand' ? 0.56 : 0.88, h = m === 'torch_stand' ? 0.88 : 1.18;
        pushFlameBillboard(p.x, fy, p.z, w, h, tr, tg, tb, i * 13.7 + 1.3);
        pushFlameBillboard(p.x + 0.14, fy + 0.03, p.z - 0.06, w * 0.66, h * 0.72, tr * 1.12, tg * 0.92, tb, i * 23.1 + 5.7);
        pushFlameBillboard(p.x - 0.12, fy + 0.02, p.z + 0.08, w * 0.58, h * 0.56, tr * 1.05, tg * 0.82, tb, i * 31.3 + 9.4);
      } else if (m === 'forge_dome') {
        const pAng = p.angle !== undefined ? p.angle : (p.ry !== undefined ? p.ry : (p.rotY !== undefined ? p.rotY : (p.rot || 0)));
        const fx = (p.x || 0) + Math.sin(pAng) * 0.52, fz = (p.z || 0) + Math.cos(pAng) * 0.52;
        const flick = 0.5 + 0.5 * Math.sin(timeVal * 13.7 + i * 1.9);
        pushFlameBillboard(fx, 0.64, fz, 0.72, 0.70, 1.08, 0.82, 0.56, 4.2);
        pushFlameBillboard(fx - Math.cos(pAng) * 0.18, 0.66, fz + Math.sin(pAng) * 0.18, 0.50, 0.56, 1.15, 0.88, 0.64, 9.7);
        // Small lively flickering flame tongue licking up over the charred coals inside the firebox
        pushFlameBillboard(fx + Math.sin(timeVal * 9.3 + i) * 0.03, 0.60, fz + Math.cos(timeVal * 8.1 + i) * 0.03,
          0.30 + flick * 0.07, 0.34 + flick * 0.15, 1.24, 0.92, 0.58, 17.3 + i * 2.1);
      } else if (m === 'candelabra_cluster') {
        // 5 tiny warm flickering candle flames perched on the iron candelabra arms (y = 1.55..1.85)
        const cs = p.scale || 1.0;
        for (let k = 0; k < 5; k++) {
          const co = candleClusterOffsets[k];
          const cfl = 0.86 + 0.14 * Math.sin(timeVal * (11.0 + k * 1.7) + i * 2.3 + k * 1.9);
          pushFlameBillboard((p.x || 0) + co[0] * cs, (p.y || 0) + 1.53 + co[1] * cs, (p.z || 0) + co[2] * cs,
            0.105, 0.21 * cfl, 1.18, 0.90, 0.58, i * 17.3 + k * 7.1 + 2.4);
        }
      }
    }
    if (state.decals) {
      const mp = state.map, ts = (mp && mp.tileSize) || SOA.TILE_SIZE;
      const mox = (mp && mp.offsetX) || 0, moz = (mp && mp.offsetZ) || 0;
      for (let i = 0; i < state.decals.length; i++) {
        const dc = state.decals[i];
        if (dc && (dc.type === 'fire' || dc.type === 'burning')) {
          const r = dc.radius || 0.9;
          let fy = 0.03;
          if (mp && mp.tiles) {
            const gx = Math.floor((dc.x - mox) / ts), gz = Math.floor((dc.z - moz) / ts);
            if (getTile(mp, gx, gz) === T.BRIDGE) fy = 0.098;
          }
          pushFlameBillboard(dc.x, fy, dc.z, r * 1.10, r * 0.98, 1.08, 0.84, 0.54, i * 7.3 + 1.9);
          pushFlameBillboard(dc.x + r * 0.22, fy, dc.z - r * 0.14, r * 0.64, r * 0.72, 1.14, 0.88, 0.60, i * 11.1);
        }
      }
    }
    fxFlush(progFlame, true, timeVal);

    // Restrained dark volcanic smoke wisps over fissures & soot wisps over braziers
    let sortedLava = [];
    if (mapCache && mapCache.lavaGlowCenters.length > 0) {
      sortedLava = mapCache.lavaGlowCenters
        .map((lc, idx) => ({ lc, idx, d2: (lc.x - camTarget[0]) ** 2 + (lc.z - camTarget[2]) ** 2 }))
        .sort((a, b) => a.d2 - b.d2)
        .slice(0, 22);
    }
    fxReset();
    for (let i = 0; i < (state.props || []).length; i++) {
      const p = state.props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type;
      if (m === 'brazier' || m === 'tripod_brazier' || m === 'forge_dome' || m === 'campfire') {
        const baseY = m === 'forge_dome' ? 3.5 : m === 'campfire' ? 0.9 : 1.95;
        for (let k = 0; k < 2; k++) {
          const ph = (timeVal * 0.30 + i * 0.37 + k * 0.5) % 1.0;
          pushBillboard(p.x + Math.sin(timeVal * 0.7 + i + k) * 0.42 * ph, baseY + ph * 2.8, p.z, 0.88 + ph * 1.25, 0.85, 0.52, 0.28, (1 - ph) * 0.19);
        }
      }
    }
    for (let i = 0; i < sortedLava.length; i++) {
      const lc = sortedLava[i].lc, idx = sortedLava[i].idx;
      const ph = (timeVal * 0.18 + idx * 0.29) % 1.0;
      const size = (1.6 + (idx % 5) * 0.22) * (0.85 + ph * 0.45);
      pushBillboard(lc.x + Math.sin(timeVal * 0.45 + idx) * 0.65 * ph, -0.15 + ph * 2.6, lc.z, size, 0.55, 0.22, 0.08, (1 - ph) * 0.22);
    }
    fxFlush(progSmoke, false, timeVal);

    // Crisp bright rising ember sparks from braziers, forge & cooling lava fissures!
    fxReset();
    for (let i = 0; i < (state.props || []).length; i++) {
      const p = state.props[i];
      if (!p || p.broken || p.destroyed) continue;
      const m = p.mesh || p.type;
      if (m === 'brazier' || m === 'tripod_brazier' || m === 'forge_dome' || m === 'campfire') {
        for (let k = 0; k < 6; k++) {
          const ph = (timeVal * (0.45 + (k % 3) * 0.11) + i * 0.31 + k * 0.17) % 1.0;
          pushBillboard(p.x + Math.sin(timeVal * 2.4 + i + k * 2.4) * (0.14 + ph * 0.48), (m === 'campfire' ? 0.38 : 1.32) + ph * 2.6, p.z + Math.cos(timeVal * 2.0 + k * 3.1) * 0.22, 0.034 + (k % 2) * 0.016, 2.8, 1.15, 0.25, (1.0 - ph) * 0.94);
        }
      }
    }
    for (let i = 0; i < sortedLava.length; i++) {
      const lc = sortedLava[i].lc, idx = sortedLava[i].idx;
      for (let k = 0; k < 2; k++) {
        const ph = (timeVal * (0.28 + k * 0.12) + idx * 0.37 + k * 0.4) % 1.0;
        pushBillboard(lc.x + Math.sin(timeVal * 1.4 + idx + k * 3.0) * 0.55, -0.40 + ph * 2.2, lc.z + Math.cos(timeVal * 1.1 + idx) * 0.55, 0.042, 2.6, 0.92, 0.18, (1 - ph) * 0.86);
      }
    }
    for (let i = 0; i < 18; i++) {
      const ph = (timeVal * 0.08 + i * 0.21) % 1.0;
      const ax = camTarget[0] + Math.sin(i * 4.3 + timeVal * 0.14) * 14.0;
      const az = camTarget[2] + Math.cos(i * 2.9 + timeVal * 0.12) * 14.0;
      pushBillboard(ax, 0.6 + ph * 4.6, az, 0.045, 0.68, 0.72, 0.78, Math.sin(ph * Math.PI) * 0.22);
    }
    fxFlush(progFX, true);

    // Cathedral volumetric moonlight shafts
    if (curBiome.id === 'cathedral') {
      const pm = getMesh('plane');
      const bx = Math.round(camTarget[0] / 8.0) * 8.0, bz = Math.round(camTarget[2] / 8.0) * 8.0;
      gl.useProgram(progRune.prog); gl.uniformMatrix4fv(progRune.u.u_vp, false, matVP);
      gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(pm.vao);
      const offs = [[-8, -6], [0, -2], [6, 4], [-5, 7], [10, -5]];
      for (let i = 0; i < offs.length; i++) {
        M.mat4TRS(matTmp, bx + offs[i][0], 4.6, bz + offs[i][1], Math.PI * 0.5, 0.68, -0.38, 3.2 + (i % 2) * 0.9, 1, 12.5);
        gl.uniformMatrix4fv(progRune.u.u_model, false, matTmp);
        gl.uniform3f(progRune.u.u_color, 0.32, 0.52, 0.94); gl.uniform1f(progRune.u.u_alpha, 0.055 + (i % 3) * 0.012);
        gl.uniform1f(progRune.u.u_time, timeVal + i * 1.7); gl.uniform1i(progRune.u.u_style, 7);
        gl.drawElements(gl.TRIANGLES, pm.count, pm.indexType, 0);
      }
      gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
    }

    // Fireball Comet VFX (swirling orange-gold multi-sprite core + dark curling trailing smoke + ember flecks)
    // and crisp elemental projectile wakes
    if (state.projectiles && state.projectiles.length > 0) {
      const isFireProjectile = (pr, col) => {
        const isArrow = pr.kind === 'arrow' || pr.type === 'arrow';
        if (isArrow) return false;
        const pIdent = String((pr.kind || '') + ' ' + (pr.type || '') + ' ' + (pr.element || '') + ' ' + (pr.spellId || pr.spell || '') + ' ' + (pr.id || '') + ' ' + (pr.name || '')).toLowerCase();
        return /fire|magma|meteor|flame|lava|ember|inferno/.test(pIdent)
          || (!/arcane|frost|ice|lightning|poison|shadow|holy/.test(pIdent) && col[0] > 0.62 && col[0] > col[1] * 1.2);
      };

      // Pass 1: Dark curling trailing smoke comet behind fiery projectiles
      fxReset();
      for (let pi = 0; pi < state.projectiles.length; pi++) {
        const pr = state.projectiles[pi];
        const col = pr.color ? toRGB(pr.color) : [1.0, 0.48, 0.08];
        if (!isFireProjectile(pr, col)) continue;
        const rad = pr.radius || 0.28, py = pr.y || 1.15;
        const vx = pr.vx || 0, vz = pr.vz || 0, vl = Math.hypot(vx, vz) || 1;
        const dx = vx / vl, dz = vz / vl, px = -dz, pz = dx;
        for (let k = 1; k <= 6; k++) {
          const dist = k * (rad * 1.12 + 0.18);
          const curl = Math.sin(timeVal * 8.5 + pi * 2.7 - k * 1.15) * (0.06 + k * 0.045);
          const lift = k * 0.045 + Math.cos(timeVal * 6.2 + k * 1.4) * 0.04;
          const sz = rad * (1.75 + k * 0.48);
          pushBillboard(pr.x - dx * dist + px * curl, py + lift, pr.z - dz * dist + pz * curl, sz, 0.95, 0.46, 0.18, Math.max(0.05, 0.42 - k * 0.055));
        }
      }
      fxFlush(progSmoke, false, timeVal);

      // Pass 2: Swirling flame tongue envelope on fire comets
      fxReset();
      for (let pi = 0; pi < state.projectiles.length; pi++) {
        const pr = state.projectiles[pi];
        const col = pr.color ? toRGB(pr.color) : [1.0, 0.48, 0.08];
        if (!isFireProjectile(pr, col)) continue;
        const rad = pr.radius || 0.28, py = pr.y || 1.15;
        const vx = pr.vx || 0, vz = pr.vz || 0, vl = Math.hypot(vx, vz) || 1;
        const dx = vx / vl, dz = vz / vl;
        const swX = Math.cos(timeVal * 14.0 + pi * 3.1) * rad * 0.22;
        const swZ = Math.sin(timeVal * 14.0 + pi * 3.1) * rad * 0.22;
        pushFlameBillboard(pr.x + swX, py - rad * 0.72, pr.z + swZ, rad * 2.4, rad * 2.7, 1.18, 0.84, 0.44, pi * 11.3 + 2.1);
        pushFlameBillboard(pr.x - dx * rad * 0.95 - swX * 0.6, py - rad * 0.56, pr.z - dz * rad * 0.95 - swZ * 0.6, rad * 1.9, rad * 2.1, 1.05, 0.68, 0.30, pi * 19.7 + 7.4);
      }
      fxFlush(progFlame, true, timeVal);

      // Pass 3: Swirling fiery orange-gold core + lively ember flecks & elemental wakes
      fxReset();
      for (let pi = 0; pi < state.projectiles.length; pi++) {
        const pr = state.projectiles[pi];
        const col = pr.color ? toRGB(pr.color) : [1.0, 0.48, 0.08], rad = pr.radius || 0.28, py = pr.y || 1.15;
        const vx = pr.vx || 0, vz = pr.vz || 0, vl = Math.hypot(vx, vz) || 1;
        const dx = vx / vl, dz = vz / vl, px = -dz, pz = dx;
        if (isFireProjectile(pr, col)) {
          // Layered swirling orange-gold comet head (no blown-out white capsule!)
          pushBillboard(pr.x, py, pr.z, rad * 2.65, 2.15, 0.82, 0.14, 0.72);
          for (let s = 0; s < 3; s++) {
            const ang = timeVal * 13.5 + pi * 2.3 + s * 2.094;
            const orb = rad * 0.34;
            pushBillboard(
              pr.x + (px * Math.cos(ang) - dx * 0.25) * orb,
              py + Math.sin(ang) * orb * 0.75,
              pr.z + (pz * Math.cos(ang) - dz * 0.25) * orb,
              rad * 1.45, 2.55, 1.42, 0.32, 0.68
            );
          }
          // Glowing fiery inner wake + lively detached ember flecks
          for (let k = 1; k <= 4; k++) {
            const step = k * (rad * 0.72 + 0.11);
            const jit = Math.sin(timeVal * 18.0 + pi * 5.1 + k * 2.9) * (0.04 + k * 0.025);
            pushBillboard(pr.x - dx * step + px * jit, py + Math.cos(timeVal * 15.0 + k) * 0.04, pr.z - dz * step + pz * jit, rad * (1.85 - k * 0.32), 2.05, 0.64, 0.10, 0.56 - k * 0.11);
          }
          for (let e = 0; e < 7; e++) {
            const ph = (timeVal * (2.6 + (e % 3) * 0.65) + pi * 0.37 + e * 0.19) % 1.0;
            const lag = 0.15 + ph * (rad * 4.8 + 1.35);
            const spread = Math.sin(e * 4.9 + pi * 3.1 + timeVal * 7.0) * (0.10 + ph * 0.48);
            const rise = (Math.cos(e * 3.7 + timeVal * 5.0) * 0.18 + ph * 0.32);
            pushBillboard(pr.x - dx * lag + px * spread, py + rise, pr.z - dz * lag + pz * spread, 0.045 + (e % 3) * 0.018, 2.85, 1.25, 0.26, (1.0 - ph) * 0.94);
          }
        } else {
          // Crisp elemental / arrow trail
          const isArrow = pr.kind === 'arrow' || pr.type === 'arrow';
          pushBillboard(pr.x, py, pr.z, rad * (isArrow ? 1.5 : 2.35), col[0] * 1.65, col[1] * 1.45, col[2] * 1.35, 0.74);
          for (let k = 1; k <= 4; k++) {
            const step = k * 0.24;
            pushBillboard(pr.x - dx * step, py + Math.sin(timeVal * 16 + k) * 0.03, pr.z - dz * step, rad * (isArrow ? (1.1 - k * 0.18) : (1.9 - k * 0.32)), col[0] * 1.35, col[1] * 1.15, col[2] * 1.05, 0.52 - k * 0.10);
          }
        }
      }
      fxFlush(progFX, true);
    }

    // Subtle glowing elemental enchant particles/trails along equipped legendary/elemental weapon blade
    if (!isTitle && enchantBladeActive && state.player) {
      fxReset();
      const bx = enchantBladeBase[0], by = enchantBladeBase[1], bz = enchantBladeBase[2];
      const tx = enchantBladeTip[0], ty = enchantBladeTip[1], tz = enchantBladeTip[2];
      const cr = enchantBladeCol[0], cg = enchantBladeCol[1], cb = enchantBladeCol[2];
      for (let i = 0; i < 6; i++) {
        const ph = (timeVal * (1.25 + (i % 3) * 0.28) + i * 0.167) % 1.0;
        const along = 0.15 + ph * 0.85;
        const ang = timeVal * 5.2 + i * 1.57;
        const orbit = 0.045 + Math.sin(ph * Math.PI) * 0.055;
        const px = M.lerp(bx, tx, along) + Math.cos(ang) * orbit;
        const py = M.lerp(by, ty, along) + Math.sin(ang * 1.3) * 0.04 + ph * 0.08;
        const pz = M.lerp(bz, tz, along) + Math.sin(ang) * orbit;
        const a = Math.sin(ph * Math.PI) * 0.68;
        pushBillboard(px, py, pz, 0.055 + (i % 2) * 0.025, cr, cg, cb, a);
      }
      // Gentle tip shimmer spark
      const tipPulse = 0.65 + 0.35 * Math.sin(timeVal * 7.5);
      pushBillboard(tx, ty, tz, 0.14 * tipPulse, cr * 1.15, cg * 1.15, cb * 1.15, 0.42 * tipPulse);
      fxFlush(progFX, true);
    }

    // Crisp high-contrast specular/spark attack telegraph glint star-flashes before impact!
    if (!isTitle && telegraphGlintCount > 0) {
      // Pass 1: Elongated razor-sharp cross-glint specular rays (camera-facing)
      fxReset();
      const pushRay = (gx, gy, gz, dx, dy, dz, px, py, pz, len, hw, r, g, b, a) => {
        fxPushQuad(
          [gx - dx * len - px * hw, gy - dy * len - py * hw, gz - dz * len - pz * hw],
          [gx + dx * len - px * hw, gy + dy * len - py * hw, gz + dz * len - pz * hw],
          [gx + dx * len + px * hw, gy + dy * len + py * hw, gz + dz * len + pz * hw],
          [gx - dx * len + px * hw, gy - dy * len + py * hw, gz - dz * len + pz * hw],
          r, g, b, a, 0, 0, 1, 1
        );
      };
      for (let i = 0; i < telegraphGlintCount; i++) {
        const glt = telegraphGlints[i];
        const inten = glt.intensity;
        const pulse = 0.85 + 0.30 * Math.sin(timeVal * 42.0 + i * 2.1);
        const hLen = (0.48 + 0.34 * inten) * pulse;
        const vLen = (0.34 + 0.24 * inten) * pulse;
        const dLen = hLen * 0.48;
        const hw = 0.036 + 0.018 * inten;
        // Horizontal flare
        pushRay(glt.x, glt.y, glt.z, camRight[0], camRight[1], camRight[2], camUp[0], camUp[1], camUp[2], hLen, hw, glt.r * 2.4, glt.g * 2.4, glt.b * 2.4, Math.min(1.0, inten * 0.95));
        // Vertical flare
        pushRay(glt.x, glt.y, glt.z, camUp[0], camUp[1], camUp[2], camRight[0], camRight[1], camRight[2], vLen, hw * 0.9, glt.r * 2.2, glt.g * 2.2, glt.b * 2.2, Math.min(1.0, inten * 0.88));
        // Subtle 45-degree diagonal star rays
        const d1x = (camRight[0] + camUp[0]) * 0.7071, d1y = (camRight[1] + camUp[1]) * 0.7071, d1z = (camRight[2] + camUp[2]) * 0.7071;
        const d2x = (camRight[0] - camUp[0]) * 0.7071, d2y = (camRight[1] - camUp[1]) * 0.7071, d2z = (camRight[2] - camUp[2]) * 0.7071;
        pushRay(glt.x, glt.y, glt.z, d1x, d1y, d1z, d2x, d2y, d2z, dLen, hw * 0.65, glt.r * 1.9, glt.g * 1.9, glt.b * 1.9, Math.min(0.85, inten * 0.65));
        pushRay(glt.x, glt.y, glt.z, d2x, d2y, d2z, d1x, d1y, d1z, dLen, hw * 0.65, glt.r * 1.9, glt.g * 1.9, glt.b * 1.9, Math.min(0.85, inten * 0.65));
      }
      fxFlush(progRibbon, true);

      // Pass 2: White-hot pinpoint core & soft outer spark halo
      fxReset();
      for (let i = 0; i < telegraphGlintCount; i++) {
        const glt = telegraphGlints[i];
        const inten = glt.intensity;
        pushBillboard(glt.x, glt.y, glt.z, 0.52 * inten, glt.r * 1.45, glt.g * 1.25, glt.b * 0.95, Math.min(0.75, inten * 0.58));
        pushBillboard(glt.x, glt.y, glt.z, 0.22 * inten, 3.2, 3.05, 2.75, Math.min(1.0, inten * 0.98));
      }
      fxFlush(progFX, true);
    }

    // General particles (alpha & additive passes)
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
        pushBillboard(pt.x, pt.y, pt.z, (pt.size || 0.30) * (0.65 + 0.35 * lt), col[0] * 1.75, col[1] * 1.65, col[2] * 1.55, (pt.alpha !== undefined ? pt.alpha : 0.85) * lt);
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

      // Optional AAA post-processing module (SOA.PostFX): title night sky, SSR, god rays, DOF, grading...
      if (SOA.PostFX && typeof SOA.PostFX.init === 'function') {
        try { SOA.PostFX.init(gl); } catch (err) { reportPostFxError('init', err); }
      }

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
      refreshTexSet();
      buildLocalMeshes(gl);
      this.applyGraphicsQuality((SOA.State && SOA.State.settings && SOA.State.settings.graphicsQuality) || 'high');
      if (!shadowFBO) createShadowTarget();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      return true;
    },

    applyGraphicsQuality(level) {
      const q = String(level || 'high').toLowerCase();
      const normalized = (q === 'low' || q === 'medium' || q === 'high') ? q : 'high';
      curGraphicsQuality = normalized;
      if (SOA.State && SOA.State.settings) {
        SOA.State.settings.graphicsQuality = normalized;
      }
      let targetShadow = 4096;
      if (normalized === 'low') {
        targetShadow = 512;
        curPomSteps = 0.0;
        curBloomLevels = 1;
        curFoliageTierCap = 0;
        curGrassStride = 4;
      } else if (normalized === 'medium') {
        targetShadow = 2048;
        curPomSteps = 12.0;
        curBloomLevels = 2;
        curFoliageTierCap = 1;
        curGrassStride = 2;
      } else {
        targetShadow = 4096;
        curPomSteps = 24.0;
        curBloomLevels = 3;
        curFoliageTierCap = 2;
        curGrassStride = 1;
      }
      if (shadowSize !== targetShadow || (gl && !shadowFBO)) {
        shadowSize = targetShadow;
        if (gl) createShadowTarget();
      }
      return normalized;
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
        if (SOA.PostFX && typeof SOA.PostFX.resize === 'function') {
          try { SOA.PostFX.resize(cw, ch); } catch (err) { reportPostFxError('resize', err); }
        }
      }
    },

    buildMapGeometry,
    rebuildMap: buildMapGeometry,

    render(state, dtArg) {
      if (!gl || !progPBR) return;
      const st = state || SOA.State, timeVal = st.time || 0, isTitle = st.mode === 'title';
      curTime = timeVal;

      // Frame delta + SOA.Anim.beginFrame(dt, timeVal) once per rendered frame
      let fdt = 0;
      if (typeof dtArg === 'number' && isFinite(dtArg) && dtArg > 0) fdt = dtArg;
      else if (typeof st.dt === 'number' && isFinite(st.dt) && st.dt > 0) fdt = st.dt;
      else if (lastAnimTime >= 0) fdt = timeVal - lastAnimTime;
      if (!isFinite(fdt) || fdt <= 0) fdt = 0.016;
      if (fdt > 0.1) fdt = 0.1;
      curFrameDt = fdt;
      lastAnimTime = timeVal;
      heroPoseCache.clear();
      enemyPoseCache.clear();
      npcPoseCache.clear();
      propMotionCache.clear();
      if (SOA.Anim && typeof SOA.Anim.beginFrame === 'function') {
        try { SOA.Anim.beginFrame(curFrameDt, timeVal); } catch (err) { reportAnimError('beginFrame', err); }
      }
      if (!isTitle && st.map && st.map !== builtMapRef) buildMapGeometry(st.map);
      curBiome = isTitle ? SOA.BIOMES.town : (SOA.BIOMES[st.biomeId] || SOA.BIOMES.cathedral);

      const cam = st.camera;
      if (isTitle) {
        // D2R box-art portrait framing: low eye-level camera looking up past the central foreground campfire
        // toward 3 heroes framed by silhouetted watchtower, ruined arch, gnarled dead trees & stormy night sky.
        camTarget[0] = 0.0; camTarget[1] = 0.92; camTarget[2] = -0.35;
        camPos[0] = 0.0; camPos[1] = 1.38; camPos[2] = 6.65;
        M.mat4Perspective(matProj, 39 * Math.PI / 180, viewW / Math.max(1, viewH), 0.25, 80);
      } else {
        const zoom = cam.zoom || 1.0;
        const activeBoss = st.bossActive;
        let targetBossScale = 1.0;
        if (activeBoss && !activeBoss.dead && (activeBoss.hp === undefined || activeBoss.hp > 0)) {
          if (typeof st.bossCameraScale === 'number' && st.bossCameraScale > 1.0) {
            targetBossScale = M.clamp(st.bossCameraScale, 1.0, 1.35);
          } else {
            const bIdent = String((activeBoss.meshType || '') + ' ' + (activeBoss.typeId || '') + ' ' + (activeBoss.type || '') + ' ' + (activeBoss.id || '') + ' ' + (activeBoss.name || '')).toLowerCase();
            targetBossScale = (bIdent.includes('dread_lord') || bIdent.includes('dreadlord') || bIdent.includes('azrael')) ? 1.20 : 1.17;
          }
        }
        bossCamScale = M.lerp(bossCamScale, targetBossScale, 0.06);
        const effZoom = zoom * bossCamScale;
        if (st.player) { cam.x = M.lerp(cam.x, st.player.x, 0.14); cam.z = M.lerp(cam.z, st.player.z, 0.14); }
        camTarget[0] = cam.x + (cam.shakeX || 0);
        camTarget[1] = 0.8 + (bossCamScale - 1.0) * 1.5;
        camTarget[2] = cam.z + (cam.shakeY || 0);
        camPos[0] = camTarget[0] + 14.5 * effZoom;
        camPos[1] = 17.8 * effZoom;
        camPos[2] = camTarget[2] + 14.5 * effZoom;
        M.mat4Perspective(matProj, 28 * Math.PI / 180, viewW / Math.max(1, viewH), 0.5, 140);
      }
      M.mat4LookAt(matView, camPos, camTarget, [0, 1, 0]);
      M.mat4Multiply(matVP, matProj, matView);
      M.mat4Invert(matInvVP, matVP);
      updateCamBasis();
      gatherLights(st, timeVal, isTitle);

      // 1) Dynamic-Resolution Shadow Map Pass (4096 / 2048 / 512)
      const sd = isTitle ? [0.42, -0.78, -0.46] : curBiome.sunDir;
      const sunLen = Math.hypot(sd[0], sd[1], sd[2]) || 1;
      const sdx = sd[0] / sunLen, sdy = sd[1] / sunLen, sdz = sd[2] / sunLen;
      const orthoR = isTitle ? 14.0 : 26.0, tw = (orthoR * 2) / shadowSize;
      const sx = Math.round(camTarget[0] / tw) * tw, sz = Math.round(camTarget[2] / tw) * tw;
      M.mat4LookAt(matLightView, [sx - sdx * 30, -sdy * 30, sz - sdz * 30], [sx, 0, sz], [0, 1, 0]);
      M.mat4Ortho(matLightProj, -orthoR, orthoR, -orthoR, orthoR, 2.0, 96.0);
      M.mat4Multiply(matLightVP, matLightProj, matLightView);

      if (shadowFBO) {
        isShadowPass = true;
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
        gl.viewport(0, 0, shadowSize, shadowSize);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(progShadow.prog);
        gl.uniformMatrix4fv(progShadow.u.u_lightVP, false, matLightVP);
        gl.cullFace(gl.FRONT);
        drawSceneGeometry(st, timeVal, isTitle, sdx, sdy, sdz);
        gl.cullFace(gl.BACK);
        isShadowPass = false;
      }

      // Reset per-frame zero-GC telegraph glint pool before main geometry pass
      telegraphGlintCount = 0;

      // 2) Main HDR Pass
      // Unbind any previous-frame textures (e.g. hdrTex / hdrDepth left bound by SOA.PostFX) before rendering into hdrFBO
      for (let tu = 0; tu < 8; tu++) { gl.activeTexture(gl.TEXTURE0 + tu); gl.bindTexture(gl.TEXTURE_2D, null); }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, postReady ? hdrFBO : null);
      gl.viewport(0, 0, viewW, viewH);
      const clearBg = isTitle ? [0.020, 0.024, 0.032] : curBiome.fogColor;
      gl.clearColor(clearBg[0], clearBg[1], clearBg[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // Dramatic stormy moonlit night sky dome behind the outdoor Campfire ruins (SOA.PostFX optional)
      if (isTitle && SOA.PostFX && typeof SOA.PostFX.renderTitleSky === 'function') {
        try {
          SOA.PostFX.renderTitleSky(gl, matInvVP, camPos, timeVal, emptyVAO);
        } catch (err) {
          reportPostFxError('renderTitleSky', err);
        }
        // Restore clean state for the main geometry pass regardless of what the sky dome pass touched
        gl.bindFramebuffer(gl.FRAMEBUFFER, postReady ? hdrFBO : null);
        gl.viewport(0, 0, viewW, viewH);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.enable(gl.CULL_FACE);
        gl.bindVertexArray(null);
      }

      gl.useProgram(progPBR.prog);
      gl.uniformMatrix4fv(progPBR.u.u_vp, false, matVP);
      gl.uniformMatrix4fv(progPBR.u.u_lightVP, false, matLightVP);
      gl.uniform3f(progPBR.u.u_camPos, camPos[0], camPos[1], camPos[2]);
      gl.uniform1f(progPBR.u.u_time, curTime);
      gl.uniform1f(progPBR.u.u_windAmp, 0.0);
      gl.uniform1f(progPBR.u.u_windPhase, 0.0);
      gl.uniform1f(progPBR.u.u_pomSteps, curPomSteps);
      const ambT = isTitle ? [0.032, 0.048, 0.088] : curBiome.ambientTop;
      const ambB = isTitle ? [0.012, 0.012, 0.016] : curBiome.ambientBottom;
      gl.uniform3f(progPBR.u.u_ambientTop, ambT[0], ambT[1], ambT[2]);
      gl.uniform3f(progPBR.u.u_ambientBottom, ambB[0], ambB[1], ambB[2]);
      gl.uniform3f(progPBR.u.u_sunDir, sdx, sdy, sdz);
      const sunCol = isTitle ? [0.30, 0.46, 0.85] : curBiome.sunColor;
      gl.uniform3f(progPBR.u.u_sunColor, sunCol[0], sunCol[1], sunCol[2]);
      gl.uniform1f(progPBR.u.u_sunIntensity, isTitle ? 0.34 : curBiome.sunIntensity);
      const rimCol = isTitle ? [0.40, 0.60, 1.0] : curBiome.id === 'molten' ? [1.0, 0.36, 0.12] : curBiome.id === 'catacombs' ? [0.22, 0.92, 0.62] : curBiome.id === 'town' ? [0.84, 0.72, 0.52] : [0.44, 0.68, 1.0];
      curRimColor[0] = rimCol[0]; curRimColor[1] = rimCol[1]; curRimColor[2] = rimCol[2];
      gl.uniform3f(progPBR.u.u_rimColor, rimCol[0], rimCol[1], rimCol[2]);
      curRimStrength = isTitle ? 0.62 : (curBiome.id === 'molten' ? 0.50 : 0.36);
      gl.uniform1f(progPBR.u.u_rimStrength, curRimStrength);
      gl.uniform3f(progPBR.u.u_fogColor, clearBg[0], clearBg[1], clearBg[2]);
      gl.uniform1f(progPBR.u.u_fogStart, isTitle ? 12.0 : curBiome.fogStart);
      gl.uniform1f(progPBR.u.u_fogEnd, isTitle ? 38.0 : curBiome.fogEnd);
      gl.uniform1i(progPBR.u.u_numLights, curNumLights);
      gl.uniform4fv(progPBR.u.u_lightPosRad, lightPosRadData);
      gl.uniform4fv(progPBR.u.u_lightColInt, lightColIntData);
      gl.uniform2f(progPBR.u.u_shadowTexel, 1 / shadowSize, 1 / shadowSize);
      gl.uniform1f(progPBR.u.u_shadowEnabled, shadowFBO ? 1.0 : 0.0);
      if (shadowTex) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }

      drawSceneGeometry(st, timeVal, isTitle, sdx, sdy, sdz);
      if (!isTitle) drawLiquids(timeVal);
      drawVFXAndAuras(st, timeVal, isTitle);

      // 3) AAA Post-Processing: SOA.PostFX (SSR, depth fog, god rays, DOF, grading, bloom) with built-in fallback
      let postHandled = false;
      if (postReady && SOA.PostFX && typeof SOA.PostFX.isReady === 'function' && typeof SOA.PostFX.renderPost === 'function') {
        try {
          if (SOA.PostFX.isReady()) {
            const handled = SOA.PostFX.renderPost(gl, hdrTex, hdrDepth, emptyVAO, {
              viewW, viewH, projMat: matProj,
              near: isTitle ? 0.25 : 0.5,
              far: isTitle ? 80.0 : 140.0,
              biomeId: isTitle ? 'title' : curBiome.id,
              isTitle, timeVal, useHDR, quality: curGraphicsQuality
            });
            postHandled = !!handled;
          }
        } catch (err) {
          reportPostFxError('renderPost', err);
          postHandled = false;
        }
        if (postHandled) {
          // Normalize GL state after the external post pipeline so the next frame starts clean
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, viewW, viewH);
          gl.bindVertexArray(null);
          gl.disable(gl.BLEND);
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(true);
          gl.enable(gl.CULL_FACE);
        }
      }

      // Built-in fallback: Quality-Scaled Selective HDR Bloom Pyramid (3 / 2 / 1 levels) + D2R ACES Filmic Composite
      if (postReady && !postHandled) {
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(emptyVAO);

        const b0 = bloomLevels[0], b1 = bloomLevels[1], b2 = bloomLevels[2];
        gl.bindFramebuffer(gl.FRAMEBUFFER, b0.fbo[0]);
        gl.viewport(0, 0, b0.w, b0.h);
        gl.useProgram(progBright.prog);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hdrTex);
        gl.uniform1i(progBright.u.u_tex, 0);
        gl.uniform1f(progBright.u.u_threshold, useHDR ? 1.18 : 0.85);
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
        if (curBloomLevels >= 2) { downCopy(b0, b1); blurLevel(b1); }
        if (curBloomLevels >= 3) { downCopy(b1, b2); blurLevel(b2); }

        const bw0 = curBloomLevels >= 3 ? 0.42 : curBloomLevels === 2 ? 0.50 : 0.68;
        const bw1 = curBloomLevels >= 3 ? 0.34 : curBloomLevels === 2 ? 0.38 : 0.0;
        const bw2 = curBloomLevels >= 3 ? 0.28 : 0.0;

        const grade = {
          title:     { sh: [0.85, 0.90, 1.08], hi: [1.10, 0.98, 0.86], bloom: 0.44, crush: 0.28, exp: 1.24 },
          cathedral: { sh: [0.84, 0.92, 1.12], hi: [1.06, 1.00, 0.92], bloom: 0.44, crush: 0.34, exp: 1.20 },
          molten:    { sh: [0.98, 0.84, 0.82], hi: [1.10, 0.98, 0.86], bloom: 0.52, crush: 0.24, exp: 1.18 },
          town:      { sh: [0.86, 0.94, 0.92], hi: [1.08, 1.01, 0.88], bloom: 0.38, crush: 0.20, exp: 1.12 },
          catacombs: { sh: [0.84, 1.02, 0.94], hi: [1.02, 1.06, 0.96], bloom: 0.44, crush: 0.28, exp: 1.16 }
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
        gl.uniform3f(progComposite.u.u_bloomWeights, bw0, bw1, bw2);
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
