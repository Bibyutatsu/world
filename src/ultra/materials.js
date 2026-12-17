import * as THREE from 'three';

const texCache = new Map();

/**
 * Loads a texture with hardware anisotropy and proper color space,
 * cached by URL + parameters (used in Scratch Component Lab).
 */
export function loadUltraTexture(loader, url, { srgb = false, repeatX = 1, repeatY = 1, clamp = false, maxAniso = 8 } = {}) {
  const key = `${url}|${srgb}|${repeatX}|${repeatY}|${clamp}`;
  if (texCache.has(key)) return Promise.resolve(texCache.get(key));

  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = maxAniso;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        texCache.set(key, tex);
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

/**
 * Compact GLSL ES 3.00 3-tap triangle/hex stochastic de-tiling sampler.
 * Eliminates repeating tile seams on organic ground/rock/moss without ghosting masonry courses.
 * Uses textureGrad with original screen-space derivatives so mipmaps never produce cell seam lines.
 */
export const GLSL_HEX_TILE_HELPERS = /* glsl */ `
vec2 hexHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

vec4 sampleHexDetiled(sampler2D tex, vec2 uv) {
  vec2 ddx = dFdx(uv);
  vec2 ddy = dFdy(uv);

  // Skew into equilateral triangle grid
  const float s = 1.7320508; // sqrt(3)
  vec2 skewUv = mat2(1.0, 0.0, -0.57735027, 1.15470054) * uv * 3.464;
  vec2 cell = floor(skewUv);
  vec3 frac = vec3(skewUv - cell, 0.0);
  frac.z = 1.0 - frac.x - frac.y;

  vec2 i1, i2, i3;
  vec3 w;
  if (frac.z > 0.0) {
    i1 = cell;
    i2 = cell + vec2(1.0, 0.0);
    i3 = cell + vec2(0.0, 1.0);
    w = vec3(frac.z, frac.x, frac.y);
  } else {
    i1 = cell + vec2(1.0, 1.0);
    i2 = cell + vec2(1.0, 0.0);
    i3 = cell + vec2(0.0, 1.0);
    w = vec3(-frac.z, 1.0 - frac.y, 1.0 - frac.x);
  }

  vec2 off1 = hexHash2(i1);
  vec2 off2 = hexHash2(i2);
  vec2 off3 = hexHash2(i3);

  vec4 c1 = textureGrad(tex, uv + off1, ddx, ddy);
  vec4 c2 = textureGrad(tex, uv + off2, ddx, ddy);
  vec4 c3 = textureGrad(tex, uv + off3, ddx, ddy);

  // Contrast-preserving weight sharpening
  w = pow(max(w, vec3(0.0001)), vec3(4.5));
  w /= (w.x + w.y + w.z);
  return c1 * w.x + c2 * w.y + c3 * w.z;
}
`;

/**
 * Enhances stone/slate MeshStandardMaterial with:
 * - Screen-space derivative cotangent Parallax Occlusion Mapping (POM) using a heightmap
 * - World-space macro weathering, rainwater streaks, moss near cliff bases, and overhang darkening
 */
export function applyPomWeatheringShader(
  material,
  heightMap,
  { pomScale = 0.038, pomSteps = 8, baseMossY = 2.0, mossAmount = 0.45 } = {},
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightMap = { value: heightMap };
    shader.uniforms.uPomScale = { value: pomScale };
    shader.uniforms.uBaseMossY = { value: baseMossY };
    shader.uniforms.uMossAmount = { value: mossAmount };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPomWorldPos;
         varying vec3 vPomWorldNorm;
         varying vec2 vPomUv;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpPom = modelMatrix * vec4(transformed, 1.0);
         vPomWorldPos = wpPom.xyz;
         vPomWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
         vPomUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uHeightMap;
         uniform float uPomScale;
         uniform float uBaseMossY;
         uniform float uMossAmount;
         varying vec3 vPomWorldPos;
         varying vec3 vPomWorldNorm;
         varying vec2 vPomUv;

         float uNoise(vec3 p) {
           return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
         }
         float uSmooth(vec3 p) {
           vec3 i = floor(p);
           vec3 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           float a = mix(mix(uNoise(i), uNoise(i + vec3(1,0,0)), f.x),
                         mix(uNoise(i + vec3(0,1,0)), uNoise(i + vec3(1,1,0)), f.x), f.y);
           float b = mix(mix(uNoise(i + vec3(0,0,1)), uNoise(i + vec3(1,0,1)), f.x),
                         mix(uNoise(i + vec3(0,1,1)), uNoise(i + vec3(1,1,1)), f.x), f.y);
           return mix(a, b, f.z);
         }

         vec2 computePomUv(vec2 baseUv, vec3 worldPos, vec3 worldN) {
           float camDist = length(cameraPosition - worldPos);
           if (camDist > 120.0) return baseUv;
           vec3 V = normalize(cameraPosition - worldPos);
           vec3 dp1 = dFdx(worldPos);
           vec3 dp2 = dFdy(worldPos);
           vec2 duv1 = dFdx(baseUv);
           vec2 duv2 = dFdy(baseUv);
           vec3 N = normalize(worldN);
           vec3 dp2perp = cross(dp2, N);
           vec3 dp1perp = cross(N, dp1);
           vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
           vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
           float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
           T *= invmax;
           B *= invmax;
           vec3 viewTS = vec3(dot(T, V), dot(B, V), dot(N, V));
           float vz = max(abs(viewTS.z), 0.28);
           float distFade = 1.0 - smoothstep(45.0, 120.0, camDist);
           vec2 P = (viewTS.xy / vz) * (uPomScale * distFade);
           float layerDepth = 1.0 / ${pomSteps}.0;
           vec2 deltaUv = P * layerDepth;
           vec2 curUv = baseUv;
           float curLayer = 0.0;
           float hSample = 1.0 - texture2D(uHeightMap, curUv).r;
           for (int i = 0; i < ${pomSteps}; i++) {
             if (curLayer >= hSample) break;
             curUv -= deltaUv;
             hSample = 1.0 - texture2D(uHeightMap, curUv).r;
             curLayer += layerDepth;
           }
           vec2 prevUv = curUv + deltaUv;
           float afterD = hSample - curLayer;
           float beforeD = (1.0 - texture2D(uHeightMap, prevUv).r) - curLayer + layerDepth;
           float w = afterD / (afterD - beforeD + 1e-5);
           return mix(curUv, prevUv, clamp(w, 0.0, 1.0));
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 pomUv = computePomUv(vPomUv, vPomWorldPos, vPomWorldNorm);
         float pomHeight = texture2D(uHeightMap, pomUv).r;
         #ifdef USE_MAP
           vec4 sampledDiffuseColor = texture2D(map, pomUv);
           diffuseColor *= sampledDiffuseColor;
         #endif
         diffuseColor.rgb *= mix(0.68, 1.06, smoothstep(0.12, 0.72, pomHeight));

         float macro = uSmooth(vPomWorldPos * 0.14) * 0.65 + uSmooth(vPomWorldPos * 0.42) * 0.35;
         diffuseColor.rgb *= mix(0.76, 1.12, macro);

         float streak = uSmooth(vec3(vPomWorldPos.x * 0.75, vPomWorldPos.y * 0.11, vPomWorldPos.z * 0.75));
         diffuseColor.rgb *= mix(0.84, 1.02, streak);

         float dampBand = 1.0 - smoothstep(uBaseMossY - 3.5, uBaseMossY + 2.8, vPomWorldPos.y);
         float mossPatch = smoothstep(0.42, 0.76, macro) * dampBand * uMossAmount;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.21, 0.10), mossPatch);

         float underside = smoothstep(0.0, -0.7, vPomWorldNorm.y);
         diffuseColor.rgb *= 1.0 - underside * 0.28;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_OBJECTSPACE
           normal = texture2D(normalMap, pomUv).xyz * 2.0 - 1.0;
           #ifdef FLIP_SIDED
             normal = -normal;
           #endif
           #ifdef DOUBLE_SIDED
             normal = normal * faceDirection;
           #endif
           normal = normalize(normalMatrix * normal);
         #elif defined(USE_NORMALMAP_TANGENTSPACE)
           vec3 mapN = texture2D(normalMap, pomUv).xyz * 2.0 - 1.0;
           #if defined(USE_PACKED_NORMALMAP)
             mapN = vec3(mapN.xy, sqrt(saturate(1.0 - dot(mapN.xy, mapN.xy))));
           #endif
           mapN.xy *= normalScale;
           normal = normalize(tbn * mapN);
         #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
         #ifdef USE_ROUGHNESSMAP
           vec4 texelRoughness = texture2D(roughnessMap, pomUv);
           roughnessFactor *= texelRoughness.g;
         #endif`,
      );
  };
  material.customProgramCacheKey = () => `ultra_pom_${pomScale}_${pomSteps}_${baseMossY}_${mossAmount}`;
}

/**
 * Creates a Gothic Leaded-Glass Window Material with Interior Parallax Room Depth,
 * beveled lead lattice, sky specular reflection, and warm HDR candlelight glow.
 */
export function createGothicWindowMaterial({ emissiveIntensity = 1.2 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uEmissiveIntensity: { value: emissiveIntensity },
      uSkyTint: { value: new THREE.Color('#8bb4d9') },
      uCandleColor: { value: new THREE.Color('#ffaa46') },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEmissiveIntensity;
      uniform vec3 uSkyTint;
      uniform vec3 uCandleColor;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(up, N));
        vec3 B = cross(N, T);
        vec3 viewTS = vec3(dot(T, V), dot(B, V), max(abs(dot(N, V)), 0.2));

        vec2 p = vUv * 2.0 - 1.0;
        vec2 rayXY = -(viewTS.xy / viewTS.z);
        float roomDepth = 1.15;
        vec2 backUv = p + rayXY * roomDepth;

        float vault = smoothstep(1.2, 0.15, length(backUv * vec2(0.85, 0.65)));
        float candleFlicker = 0.92 + 0.08 * sin(uTime * 3.7 + vWorldPos.x * 2.1 + vWorldPos.z * 1.7);
        float chandelier = smoothstep(0.45, 0.0, length(backUv - vec2(0.0, 0.18)));

        vec3 interiorLit = mix(vec3(0.06, 0.045, 0.035), uCandleColor * 1.45, vault * 0.55 + chandelier * 0.95);
        interiorLit *= candleFlicker * max(0.18, uEmissiveIntensity);

        vec2 grid = vUv * vec2(6.0, 12.0);
        float diag1 = abs(fract(grid.x + grid.y) - 0.5);
        float diag2 = abs(fract(grid.x - grid.y) - 0.5);
        float lead = 1.0 - smoothstep(0.045, 0.085, min(diag1, diag2));
        float archFrame = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) *
                          smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.94, vUv.y);

        vec2 cell = floor(vec2(grid.x + grid.y, grid.x - grid.y));
        float paneVar = 0.85 + 0.25 * hash21(cell);
        float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.2);
        vec3 glassReflect = uSkyTint * (0.28 + 0.95 * fresnel) * paneVar;

        vec3 glassCol = mix(interiorLit * paneVar + glassReflect, vec3(0.05, 0.05, 0.06), lead * 0.92);
        glassCol = mix(vec3(0.08, 0.08, 0.09), glassCol, archFrame);

        gl_FragColor = vec4(glassCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
