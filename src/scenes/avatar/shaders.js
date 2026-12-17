import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const AVATAR_ATMOS_PRESETS = {
  sunny: {
    key: 'sunny',
    label: 'Jungle Sun',
    envKey: 'sunny',
    zenith: new THREE.Color('#14629c'),
    horizon: new THREE.Color('#88d8d6'),
    skyCloud: new THREE.Color('#eaf8f8'),
    skyCloudAlpha: 0.42,
    skySunGlow: new THREE.Color('#fff0c8'),
    sunDir: new THREE.Vector3(-0.54, 0.62, 0.56).normalize(),
    sunColor: new THREE.Color('#fff1d0'),
    sunIntensity: 3.3,
    hemiSky: new THREE.Color('#80daec'),
    hemiGround: new THREE.Color('#1c3c28'),
    hemiIntensity: 1.32,
    fogColor: new THREE.Color('#88c4cb'),
    fogDensity: 0.00086,
    envIntensity: 0.88,
    waterDeep: new THREE.Color('#043644'),
    waterShallow: new THREE.Color('#149992'),
    bioGlow: 0.14,
    willowGlow: 0.72,
    polyphemusAlpha: 0.52,
    starAlpha: 0.0,
    eclipseMode: 0.0,
    mistColor: new THREE.Color('#d7f1ef'),
    mistOpacity: 0.08,
  },
  dusk: {
    key: 'dusk',
    label: 'Polyphemus Eclipse',
    envKey: 'dusk',
    zenith: new THREE.Color('#120826'),
    horizon: new THREE.Color('#9e3e72'),
    skyCloud: new THREE.Color('#e084a4'),
    skyCloudAlpha: 0.48,
    skySunGlow: new THREE.Color('#ff9668'),
    sunDir: new THREE.Vector3(-0.36, 0.26, -0.89).normalize(),
    sunColor: new THREE.Color('#ff96ba'),
    sunIntensity: 2.25,
    hemiSky: new THREE.Color('#8a58a6'),
    hemiGround: new THREE.Color('#15222c'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#2c1738'),
    fogDensity: 0.00122,
    envIntensity: 0.64,
    waterDeep: new THREE.Color('#071d36'),
    waterShallow: new THREE.Color('#166878'),
    bioGlow: 0.68,
    willowGlow: 1.75,
    polyphemusAlpha: 0.96,
    starAlpha: 0.48,
    eclipseMode: 1.0,
    mistColor: new THREE.Color('#a470ae'),
    mistOpacity: 0.16,
  },
  night: {
    key: 'night',
    label: 'Bioluminescent Night',
    envKey: 'night',
    zenith: new THREE.Color('#02040d'),
    horizon: new THREE.Color('#081a34'),
    skyCloud: new THREE.Color('#163866'),
    skyCloudAlpha: 0.24,
    skySunGlow: new THREE.Color('#4874b8'),
    sunDir: new THREE.Vector3(0.42, 0.50, -0.76).normalize(),
    sunColor: new THREE.Color('#6aa2f0'),
    sunIntensity: 0.92,
    hemiSky: new THREE.Color('#1c335c'),
    hemiGround: new THREE.Color('#05101a'),
    hemiIntensity: 0.62,
    fogColor: new THREE.Color('#040b19'),
    fogDensity: 0.00136,
    envIntensity: 0.30,
    waterDeep: new THREE.Color('#020a18'),
    waterShallow: new THREE.Color('#083d54'),
    bioGlow: 1.42,
    willowGlow: 3.10,
    polyphemusAlpha: 0.94,
    starAlpha: 1.0,
    eclipseMode: 0.35,
    mistColor: new THREE.Color('#2b6a94'),
    mistOpacity: 0.13,
  },
  mist: {
    key: 'mist',
    label: 'Canopy Mist',
    envKey: 'mist',
    zenith: new THREE.Color('#365664'),
    horizon: new THREE.Color('#80a6ac'),
    skyCloud: new THREE.Color('#cfe4e8'),
    skyCloudAlpha: 0.68,
    skySunGlow: new THREE.Color('#dcf2ee'),
    sunDir: new THREE.Vector3(-0.42, 0.52, -0.74).normalize(),
    sunColor: new THREE.Color('#d4f2ed'),
    sunIntensity: 2.05,
    hemiSky: new THREE.Color('#8ab5be'),
    hemiGround: new THREE.Color('#1d3532'),
    hemiIntensity: 1.18,
    fogColor: new THREE.Color('#698d94'),
    fogDensity: 0.00228,
    envIntensity: 0.72,
    waterDeep: new THREE.Color('#082834'),
    waterShallow: new THREE.Color('#1b6e72'),
    bioGlow: 0.48,
    willowGlow: 1.45,
    polyphemusAlpha: 0.32,
    starAlpha: 0.0,
    eclipseMode: 0.0,
    mistColor: new THREE.Color('#bfe3e7'),
    mistOpacity: 0.35,
  },
};

/**
 * Creates a scene-scoped HDR loader/cache whose PMREM & background textures
 * are cleanly disposed when the Avatar scene unloads (never leaked across reloads).
 */
export function createAvatarEnvLoader(renderer) {
  const loader = new HDRLoader();
  const cache = new Map();

  return {
    async load(atmoKey = 'sunny') {
      if (cache.has(atmoKey)) return cache.get(atmoKey);
      const hdrTex = await loader.loadAsync(`./env/${atmoKey}_1k.hdr`);
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;

      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const pmremRT = pmrem.fromEquirectangular(hdrTex);
      pmrem.dispose();
      hdrTex.dispose();

      const bundle = {
        environment: pmremRT.texture,
        dispose() {
          pmremRT.dispose();
        },
      };
      cache.set(atmoKey, bundle);
      return bundle;
    },
    dispose() {
      for (const bundle of cache.values()) {
        bundle.dispose();
      }
      cache.clear();
    },
  };
}

/**
 * Injects triplanar mossy cliff-rock detail, wet shoreline darkening, and
 * animated bioluminescent mycelial moss veins & Tree of Souls root pulses.
 */
export function applyPandoraTerrainShader(material, { mossAlbedo, treeCenter }) {
  const uniforms = {
    uMossMap: { value: mossAlbedo },
    uTime: { value: 0 },
    uBioGlow: { value: 0.14 },
    uTreeCenter: { value: new THREE.Vector2(treeCenter.x, treeCenter.z) },
  };
  material.userData.avatarUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPanPos;
         varying vec3 vPanNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vPanPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vPanNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uMossMap;
         uniform float uTime;
         uniform float uBioGlow;
         uniform vec2 uTreeCenter;
         varying vec3 vPanPos;
         varying vec3 vPanNorm;

         float panHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float panNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(panHash(i), panHash(i + vec2(1.0, 0.0)), u.x),
             mix(panHash(i + vec2(0.0, 1.0)), panHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec3 blendW = pow(abs(normalize(vPanNorm)), vec3(4.0));
         blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
         vec3 cliffSample = texture2D(uMossMap, vPanPos.zy * 0.068).rgb * blendW.x +
                            texture2D(uMossMap, vPanPos.xz * 0.068).rgb * blendW.y +
                            texture2D(uMossMap, vPanPos.xy * 0.068).rgb * blendW.z;
         float steep = smoothstep(0.84, 0.50, vPanNorm.y);
         float detail = 0.86 + 0.28 * sin(vPanPos.x * 0.42) * cos(vPanPos.z * 0.42);
         diffuseColor.rgb = mix(diffuseColor.rgb * detail, cliffSample * 1.12, steep * 0.88);
         float wet = 1.0 - smoothstep(-0.4, 1.4, vPanPos.y);
         diffuseColor.rgb *= mix(1.0, 0.52, wet);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (uBioGlow > 0.02) {
           vec2 p = vPanPos.xz;
           float n1 = panNoise(p * 0.14);
           float n2 = panNoise(p * 0.36 + vec2(3.7, 1.9));
           // Organic mycelial vein filaments across jungle floor & moss banks
           float veinWave = abs(sin(p.x * 0.28 + n1 * 4.2) * cos(p.y * 0.28 - n2 * 3.8));
           float veins = 1.0 - smoothstep(0.015, 0.095, veinWave);
           float spots = smoothstep(0.74, 0.92, n2) * smoothstep(0.45, 0.82, n1);
           float floorMask = smoothstep(0.4, 2.2, vPanPos.y) *
                             (1.0 - smoothstep(34.0, 56.0, vPanPos.y)) *
                             smoothstep(0.52, 0.85, vPanNorm.y);
           float pulse = 0.72 + 0.28 * sin(uTime * 1.35 + n1 * 6.28);

           vec3 cyanVein = vec3(0.05, 0.92, 0.88);
           vec3 magSpot = vec3(0.86, 0.26, 0.96);
           vec3 bioCol = cyanVein * veins * 0.65 + magSpot * spots * 0.85;

           // Sacred Tree of Souls island glowing root veins radiating from center
           float dTree = length(p - uTreeCenter);
           if (dTree < 21.0) {
             float ang = atan(p.y - uTreeCenter.y, p.x - uTreeCenter.x);
             float radialRoots = pow(0.5 + 0.5 * sin(ang * 11.0 + n2 * 2.5 + dTree * 0.25), 5.0);
             float islFade = (1.0 - smoothstep(9.0, 20.5, dTree)) * smoothstep(0.2, 2.5, vPanPos.y);
             float wavePulse = 0.68 + 0.32 * sin(n1 * 6.28 + n2 * 4.5 - uTime * 1.5);
             bioCol += mix(vec3(0.95, 0.38, 0.92), vec3(0.22, 0.94, 1.0), radialRoots) *
                       (radialRoots * 1.45 + 0.28) * islFade * wavePulse;
           }

           totalEmissiveRadiance += bioCol * floorMask * uBioGlow * pulse;
         }`,
      );
  };
  material.customProgramCacheKey = () => 'avatar_pandora_terrain_v1';
  return uniforms;
}

/**
 * Enhances floating Hallelujah Monoliths & Stone Arch with mossy top cap,
 * dark overhang rock shading, and bioluminescent fissure veins at night.
 */
export function applyFloatingRockShader(material, { mossAlbedo }) {
  const uniforms = {
    uMossMap: { value: mossAlbedo },
    uTime: { value: 0 },
    uBioGlow: { value: 0.14 },
  };
  material.userData.avatarUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vRockWorldPos;
         varying vec3 vRockWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpRock = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpRock = instanceMatrix * wpRock;
         #endif
         wpRock = modelMatrix * wpRock;
         vRockWorldPos = wpRock.xyz;
         vec3 wnRock = objectNormal;
         #ifdef USE_INSTANCING
           wnRock = mat3(instanceMatrix) * wnRock;
         #endif
         vRockWorldNorm = normalize(mat3(modelMatrix) * wnRock);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uMossMap;
         uniform float uTime;
         uniform float uBioGlow;
         varying vec3 vRockWorldPos;
         varying vec3 vRockWorldNorm;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec3 rw = pow(abs(normalize(vRockWorldNorm)), vec3(4.0));
         rw /= (rw.x + rw.y + rw.z + 1e-5);
         vec3 triRock = texture2D(uMossMap, vRockWorldPos.zy * 0.08).rgb * rw.x +
                        texture2D(uMossMap, vRockWorldPos.xz * 0.08).rgb * rw.y +
                        texture2D(uMossMap, vRockWorldPos.xy * 0.08).rgb * rw.z;
         diffuseColor.rgb = mix(diffuseColor.rgb, triRock * 1.05, 0.45);
         // Lush emerald moss blanket on upward-facing plateau surfaces
         float topMoss = smoothstep(0.45, 0.82, vRockWorldNorm.y);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.28, 0.14), topMoss * 0.52);
         // Darken underside floating crags
         float underside = smoothstep(0.0, -0.75, vRockWorldNorm.y);
         diffuseColor.rgb *= 1.0 - underside * 0.42;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (uBioGlow > 0.04) {
           float topGlow = smoothstep(0.55, 0.88, vRockWorldNorm.y);
           float mossSpark = pow(max(0.0, sin(vRockWorldPos.x * 0.65) * cos(vRockWorldPos.z * 0.65)), 6.0);
           // Magnetic flux crystal fissures along underside cliffs
           float fissure = pow(max(0.0, sin(vRockWorldPos.y * 0.55 + vRockWorldPos.x * 0.22) *
                                         cos(vRockWorldPos.z * 0.31 - vRockWorldPos.y * 0.42)), 7.0);
           float sideMask = 1.0 - abs(vRockWorldNorm.y);
           vec3 glow = vec3(0.08, 0.92, 0.85) * topGlow * mossSpark * 0.72 +
                       vec3(0.32, 0.78, 1.0) * fissure * sideMask * 0.58;
           totalEmissiveRadiance += glow * uBioGlow * (0.78 + 0.22 * sin(uTime * 1.5 + vRockWorldPos.x * 0.2));
         }`,
      );
  };
  material.customProgramCacheKey = () => 'avatar_floating_rock_v1';
  return uniforms;
}

/**
 * Adds gentle wind sway + atmosphere-driven bioluminescent cyan/magenta glow
 * to instanced Pandora canopy trees and spiral ferns.
 */
export function applyBioluminescentFoliageShader(material, { isFern = false } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uBioGlow: { value: 0.14 },
  };
  material.userData.avatarUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         varying vec3 vBioWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           instOrigin = instanceMatrix * instOrigin;
         #endif
         float swayPhase = instOrigin.x * 0.35 + instOrigin.z * 0.28;
         float swayAmp = smoothstep(0.18, 0.95, uv.y) * ${isFern ? '0.16' : '0.32'};
         transformed.x += sin(uTime * 1.35 + swayPhase) * swayAmp;
         transformed.z += cos(uTime * 1.05 + swayPhase * 1.3) * swayAmp * 0.7;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpBio = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpBio = instanceMatrix * wpBio;
         #endif
         vBioWorldPos = (modelMatrix * wpBio).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uBioGlow;
         varying vec3 vBioWorldPos;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (uBioGlow > 0.02) {
           // Highlight bright cyan/blue/magenta flower & vein pixels on RGBA cards
           float cyanMask = ${
             isFern
               ? 'smoothstep(0.52, 0.92, diffuseColor.b)'
               : 'smoothstep(0.72, 0.94, diffuseColor.b) * smoothstep(0.68, 0.92, diffuseColor.g)'
           };
           float magMask = smoothstep(0.42, 0.80, diffuseColor.r * 0.9 + diffuseColor.b * 0.45 - diffuseColor.g * 0.85);
           float pulse = 0.76 + 0.24 * sin(uTime * 1.7 + vBioWorldPos.x * 0.22 + vBioWorldPos.z * 0.19);
           vec3 bioColor = vec3(0.08, 0.96, 0.95) * cyanMask * ${isFern ? '1.35' : '1.15'} +
                           vec3(1.0, 0.28, 0.90) * magMask * 1.45;
           totalEmissiveRadiance += bioColor * uBioGlow * pulse;
         }`,
      );
  };
  material.customProgramCacheKey = () => `avatar_bio_foliage_${isFern ? 'fern' : 'tree'}_v1`;
  return uniforms;
}

/**
 * Depth-aware Pandora Sacred Lagoon & emerald river water shader with waterfall
 * plunge foam rings and Tree of Souls bioluminescent reflection shimmer.
 */
export function createPandoraWaterMaterial(quality = 'ultra', atmoCfg, poolCenters = []) {
  const isUltra = quality === 'ultra';
  const pools = [];
  for (let i = 0; i < 5; i++) {
    const p = poolCenters[i];
    pools.push(p ? new THREE.Vector3(p.x, p.z, p.radius || 12) : new THREE.Vector3(9999, 9999, 1));
  }

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunColor: { value: atmoCfg.sunColor.clone() },
      uSkyZenith: { value: atmoCfg.zenith.clone() },
      uSkyHorizon: { value: atmoCfg.horizon.clone() },
      uDeepColor: { value: atmoCfg.waterDeep.clone() },
      uShallowColor: { value: atmoCfg.waterShallow.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
      uBioGlow: { value: atmoCfg.bioGlow },
      uTreePos: { value: new THREE.Vector2(0, 8) },
      uPools: { value: pools },
    },
    defines: {
      ULTRA_WATER: isUltra ? 1 : 0,
    },
    vertexShader: /* glsl */ `
      attribute float aGroundY;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vDist;
      varying float vDepth;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float depth = max(0.0, worldPos.y - aGroundY);
        float swell = sin(worldPos.x * 0.11 + uTime * 1.2) * cos(worldPos.z * 0.09 + uTime * 0.95) * 0.055 * smoothstep(0.0, 2.0, depth);
        worldPos.y += swell;
        vWorldPos = worldPos.xyz;
        vDepth = depth;
        vec4 mv = viewMatrix * worldPos;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uBioGlow;
      uniform vec2 uTreePos;
      uniform vec3 uPools[5];

      varying vec3 vWorldPos;
      varying float vDist;
      varying float vDepth;

      float wHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float wNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
          mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float waveHeight(vec2 p, float t) {
        float h = 0.0;
        h += sin(p.x * 0.44 + p.y * 0.28 + t * 1.55) * 0.26;
        h += sin(p.x * -0.34 + p.y * 0.49 + t * 1.22) * 0.20;
        #if ULTRA_WATER
          h += sin(p.x * 1.22 + p.y * 0.92 - t * 2.3) * 0.10;
          h += cos(p.x * 2.45 - p.y * 1.75 + t * 2.9) * 0.045;
        #endif
        return h;
      }

      void main() {
        if (vDepth <= 0.01) discard;

        vec2 p = vWorldPos.xz;
        float eps = 0.14;
        float hC = waveHeight(p, uTime);
        float hX = waveHeight(p + vec2(eps, 0.0), uTime);
        float hZ = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 normal = normalize(vec3((hC - hX) * 0.65, 1.0, (hC - hZ) * 0.65));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.4);
        fresnel = clamp(0.07 + fresnel * 0.85, 0.0, 0.92);

        vec3 reflDir = reflect(-viewDir, normal);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.6, 0.0, 1.0));

        float depthFactor = smoothstep(0.1, 4.8, vDepth);
        vec3 waterCol = mix(uShallowColor, uDeepColor, depthFactor);
        vec3 col = mix(waterCol, skyRefl, fresnel);

        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(dot(normal, halfVec), 0.0), ULTRA_WATER == 1 ? 240.0 : 100.0);
        col += uSunColor * spec * 1.85;

        // Shoreline froth & bioluminescent teal shallows
        float shoreBand = 1.0 - smoothstep(0.05, 1.95, vDepth);
        float foamWave = smoothstep(0.08, 0.62, sin(vDepth * 7.5 - uTime * 2.3 + hC * 3.2) * 0.5 + 0.5);
        col = mix(col, vec3(0.84, 0.96, 0.96), shoreBand * foamWave * 0.62);

        if (uBioGlow > 0.02) {
          float nA = wNoise(p * 0.14 + vec2(uTime * 0.08, -uTime * 0.06));
          float nB = wNoise(p * 0.28 - vec2(uTime * 0.11, uTime * 0.09) + nA * 1.9);
          float caustic = pow(1.0 - abs(nB * 2.0 - 1.0), 3.4);
          float coral = smoothstep(0.35, 0.85, nA);
          col += vec3(0.08, 0.92, 0.90) * shoreBand * (coral * 0.32 + caustic * 0.48) * uBioGlow;

          // Organic flowing mycelial cyan/magenta water caustics around Tree of Souls island
          float dTree = length(p - uTreePos);
          float islandHalo = exp(-pow(max(0.0, dTree - 16.0) / 26.0, 2.0));
          float swirlMix = smoothstep(0.25, 0.78, wNoise(p * 0.09 + vec2(uTime * 0.05, 0.0)));
          vec3 bioTint = mix(vec3(0.95, 0.32, 0.88), vec3(0.18, 0.95, 1.0), swirlMix);
          col += bioTint * islandHalo * (0.14 + 0.65 * caustic) * uBioGlow * 0.62;
        }

        // Chaotic turbulent waterfall plunge pool aeration foam (no concentric rings)
        for (int i = 0; i < 5; i++) {
          vec2 delta = p - uPools[i].xy;
          float dp = length(delta);
          float rad = uPools[i].z;
          if (dp < rad * 1.65) {
            float falloff = smoothstep(0.0, 1.0, 1.0 - dp / (rad * 1.6));
            vec2 outDir = delta / max(0.001, dp);
            float fNoise = wNoise(p * 0.42 - outDir * (uTime * 1.45)) * 0.65 +
                           wNoise(p * 0.88 + vec2(hC * 2.0, -uTime * 0.9)) * 0.35;
            float froth = smoothstep(0.32, 0.82, fNoise + falloff * 0.38);
            vec3 foamCol = mix(vec3(0.84, 0.97, 1.0), vec3(0.24, 0.96, 0.98), clamp(uBioGlow * 0.55, 0.0, 0.7));
            col = mix(col, foamCol, falloff * froth * 0.85);
          }
        }

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = smoothstep(0.02, 0.45, vDepth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Animated cascading waterfall foam ribbon shader pouring from floating islands
 * down into the Sacred Lagoon.
 */
export function createWaterfallMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uBioGlow: { value: atmoCfg.bioGlow },
      uWaterTint: { value: atmoCfg.waterShallow.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBioGlow;
      uniform vec3 uWaterTint;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying float vDist;

      float wfHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float wfNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wfHash(i), wfHash(i + vec2(1.0, 0.0)), u.x),
          mix(wfHash(i + vec2(0.0, 1.0)), wfHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // vUv.y = 1 at cliff lip, 0 at lagoon splash base
        float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float verticalFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.94, vUv.y);

        vec2 flow1 = vec2(vUv.x * 7.5, vUv.y * 5.0 + uTime * 2.4);
        vec2 flow2 = vec2(vUv.x * 14.0 + 1.3, vUv.y * 9.5 + uTime * 3.8);
        float streak1 = wfNoise(flow1);
        float streak2 = wfNoise(flow2);
        float foam = smoothstep(0.28, 0.85, streak1 * 0.62 + streak2 * 0.45);

        // Extra splash froth near bottom plunge and crest lip
        float lipFoam = smoothstep(0.82, 0.98, vUv.y);
        float baseMist = 1.0 - smoothstep(0.0, 0.25, vUv.y);
        float totalFoam = clamp(foam * 0.85 + lipFoam * 0.45 + baseMist * 0.55, 0.0, 1.0);

        vec3 baseCol = mix(uWaterTint * 1.15, vec3(0.86, 0.97, 1.0), totalFoam);
        // Subtle bioluminescent cyan-aqua waterfall luminescence at night
        baseCol += vec3(0.14, 0.90, 0.96) * uBioGlow * (0.28 + 0.45 * foam);

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        baseCol = mix(baseCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = edgeFade * verticalFade * (0.42 + 0.52 * totalFoam);
        gl_FragColor = vec4(baseCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Drifting layered Pandora canopy cloud sea & waterfall mist plume shader.
 */
export function createMistMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: atmoCfg.mistColor.clone() },
      uOpacity: { value: atmoCfg.mistOpacity },
      uBioGlow: { value: atmoCfg.bioGlow },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uBioGlow;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float radial = smoothstep(0.5, 0.08, length(vUv - 0.5));
        float n = noise(vUv * 4.5 + vec2(uTime * 0.04, -uTime * 0.02)) * 0.65 +
                  noise(vUv * 9.5 - vec2(uTime * 0.06, uTime * 0.025)) * 0.35;
        float alpha = radial * smoothstep(0.24, 0.84, n) * uOpacity;
        vec3 col = mix(uColor, vec3(0.25, 0.88, 0.96), clamp(uBioGlow * 0.22, 0.0, 0.35));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Procedural Pandora Sky Dome (BackSide sphere) replacing earthly Poly Haven
 * horizon backgrounds while HDRIs stay on scene.environment for PBR reflections.
 */
export function createPandoraSkyDome(atmoCfg) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: atmoCfg.zenith.clone() },
      uHorizon: { value: atmoCfg.horizon.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uCloudColor: { value: atmoCfg.skyCloud.clone() },
      uCloudAlpha: { value: atmoCfg.skyCloudAlpha },
      uSunGlow: { value: atmoCfg.skySunGlow.clone() },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uEclipse: { value: atmoCfg.eclipseMode },
      uStarAlpha: { value: atmoCfg.starAlpha },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uFogColor;
      uniform vec3 uCloudColor;
      uniform float uCloudAlpha;
      uniform vec3 uSunGlow;
      uniform vec3 uSunDir;
      uniform float uEclipse;
      uniform float uStarAlpha;
      varying vec3 vWorldPos;

      float sHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x),
          mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float sFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += sNoise(p) * a;
          p = p * 2.04 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldPos - cameraPosition);
        float h = clamp(d.y, 0.0, 1.0);

        // Smooth zenith-to-horizon sky dome gradient
        vec3 skyCol = mix(uHorizon, uZenith, pow(h, 0.52));

        // Blend seamlessly into valley fog color near and below the horizon
        float horizonMist = 1.0 - smoothstep(-0.02, 0.16, d.y);
        skyCol = mix(skyCol, uFogColor, horizonMist * 0.88);

        // Solar / Eclipsed atmospheric scatter glow around sun direction
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunCos, 6.0) * 0.42 + pow(sunCos, 42.0) * 0.65;
        float sunDisc = smoothstep(0.997, 0.9994, sunCos) * (1.0 - uEclipse * 0.75) * (1.0 - uStarAlpha * 0.8);
        skyCol += uSunGlow * (halo * (1.0 - uStarAlpha * 0.45) + sunDisc * 1.4);

        // Drifting layered Pandoran cloud wisps across upper sky
        if (d.y > 0.02) {
          vec2 cUv = d.xz / (d.y + 0.18) * 1.35 + vec2(uTime * 0.008, -uTime * 0.004);
          float c1 = sFbm(cUv);
          float c2 = sFbm(cUv * 2.2 - vec2(uTime * 0.012, 0.0));
          float cloudMask = smoothstep(0.46, 0.82, c1 * 0.7 + c2 * 0.3) * smoothstep(0.02, 0.22, d.y);
          vec3 cLit = mix(uCloudColor, uSunGlow, pow(sunCos, 4.0) * 0.48);
          skyCol = mix(skyCol, cLit, cloudMask * uCloudAlpha);
        }

        gl_FragColor = vec4(skyCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(960, 48, 32), mat);
  mesh.renderOrder = -10;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  return {
    mesh,
    setAtmosphere(cfg) {
      mat.uniforms.uZenith.value.copy(cfg.zenith);
      mat.uniforms.uHorizon.value.copy(cfg.horizon);
      mat.uniforms.uFogColor.value.copy(cfg.fogColor);
      mat.uniforms.uCloudColor.value.copy(cfg.skyCloud);
      mat.uniforms.uCloudAlpha.value = cfg.skyCloudAlpha;
      mat.uniforms.uSunGlow.value.copy(cfg.skySunGlow);
      mat.uniforms.uSunDir.value.copy(cfg.sunDir);
      mat.uniforms.uEclipse.value = cfg.eclipseMode;
      mat.uniforms.uStarAlpha.value = cfg.starAlpha;
    },
    update(elapsed) {
      mat.uniforms.uTime.value = elapsed;
    },
  };
}

/**
 * Giant banded gas giant Polyphemus, twin companion moons, and Pandora starfield.
 */
export function createPolyphemusSystem(atmoCfg, starCount = 1400) {
  const group = new THREE.Group();

  const polyMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uAlpha: { value: atmoCfg.polyphemusAlpha },
      uEclipse: { value: atmoCfg.eclipseMode },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uAlpha;
      uniform float uEclipse;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      float pHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float pNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(pHash(i), pHash(i + vec2(1.0, 0.0)), u.x),
          mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float lat = vLocalPos.y;
        float lon = atan(vLocalPos.z, vLocalPos.x) + uTime * 0.004;
        float swirl = pNoise(vec2(lon * 2.4, lat * 6.0)) * 0.25 + pNoise(vec2(lon * 5.0, lat * 12.0)) * 0.12;
        float band = sin((lat + swirl * 0.28) * 18.0) * 0.5 + 0.5;
        float fineBand = sin((lat * 38.0) + swirl * 6.0) * 0.5 + 0.5;

        // Alpha Centauri gas-giant indigo, sapphire, ochre & cream cloud bands
        vec3 colDeep = vec3(0.14, 0.24, 0.44);
        vec3 colMid = vec3(0.32, 0.54, 0.72);
        vec3 colCream = vec3(0.84, 0.76, 0.68);
        vec3 colRust = vec3(0.68, 0.36, 0.34);

        vec3 gasCol = mix(colDeep, colMid, band);
        gasCol = mix(gasCol, colCream, smoothstep(0.55, 0.92, fineBand) * 0.55);
        gasCol = mix(gasCol, colRust, smoothstep(0.62, 0.95, swirl * 2.5) * 0.55);

        // Giant swirling vortex storm eye
        vec2 eyeOff = vec2(lon - 1.15, (lat + 0.14) * 2.2);
        float eyeDist = length(eyeOff);
        float vortex = 1.0 - smoothstep(0.08, 0.28, eyeDist);
        gasCol = mix(gasCol, vec3(0.24, 0.74, 0.88), vortex * 0.75);

        // Crescent solar phase + eclipsed magenta-gold atmospheric rim
        float ndl = dot(N, L);
        float lit = smoothstep(-0.18, 0.42, ndl);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 rimColor = mix(vec3(0.45, 0.76, 1.0), vec3(1.0, 0.44, 0.78), uEclipse);

        vec3 finalCol = gasCol * (0.14 + 0.92 * lit) + rimColor * rim * (0.55 + 0.75 * uEclipse);
        // Atmospheric fade on the unlit dark side so it blends into Pandora's sky
        float diskAlpha = uAlpha * (0.28 + 0.72 * max(lit, rim * 0.85));
        gl_FragColor = vec4(finalCol, clamp(diskAlpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const polyMesh = new THREE.Mesh(new THREE.SphereGeometry(142, 48, 36), polyMat);
  polyMesh.position.set(-220, 275, -510);
  polyMesh.rotation.z = 0.22;
  polyMesh.renderOrder = -5;
  polyMesh.matrixAutoUpdate = false;
  polyMesh.updateMatrix();
  group.add(polyMesh);

  // Two sister moons flanking Polyphemus
  const moonConfigs = [
    { pos: new THREE.Vector3(-82, 218, -470), r: 22, tint: new THREE.Color('#9cd4ec'), shadowTint: new THREE.Color('#1a2a42') },
    { pos: new THREE.Vector3(-365, 215, -455), r: 16, tint: new THREE.Color('#e09e78'), shadowTint: new THREE.Color('#2a1828') },
  ];
  const moonMats = [];
  for (const mc of moonConfigs) {
    const mMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: atmoCfg.sunDir.clone() },
        uAlpha: { value: atmoCfg.polyphemusAlpha },
        uTint: { value: mc.tint },
        uDark: { value: mc.shadowTint },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWN;
        varying vec3 vLP;
        void main() {
          vLP = normalize(position);
          vWN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uAlpha;
        uniform vec3 uTint;
        uniform vec3 uDark;
        varying vec3 vWN;
        varying vec3 vLP;
        void main() {
          float crater = 0.85 + 0.15 * sin(vLP.x * 16.0) * cos(vLP.y * 14.0 + vLP.z * 11.0);
          float lit = smoothstep(-0.12, 0.38, dot(normalize(vWN), normalize(uSunDir)));
          vec3 col = mix(uDark, uTint * crater, lit);
          gl_FragColor = vec4(col, uAlpha * (0.25 + 0.75 * lit));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mMesh = new THREE.Mesh(new THREE.SphereGeometry(mc.r, 24, 18), mMat);
    mMesh.position.copy(mc.pos);
    mMesh.renderOrder = -5;
    mMesh.matrixAutoUpdate = false;
    mMesh.updateMatrix();
    group.add(mMesh);
    moonMats.push(mMat);
  }

  // Pandora Sky Starfield
  const maxStars = Math.max(starCount, 1600);
  const starPos = new Float32Array(maxStars * 3);
  const starSize = new Float32Array(maxStars);
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < maxStars; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.08 + rand() * 0.92); // upper hemisphere
    const rad = 590 + rand() * 55;
    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
    starPos[i * 3 + 1] = Math.cos(phi) * rad;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
    starSize[i] = 1.6 + rand() * 2.8;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uStarAlpha: { value: atmoCfg.starAlpha },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        vTwinkle = 0.65 + 0.35 * sin(uTime * 1.8 + position.x * 0.1 + position.z * 0.1);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (340.0 / max(80.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStarAlpha;
      varying float vTwinkle;
      void main() {
        if (uStarAlpha <= 0.01) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vec3(0.82, 0.92, 1.0) * core, core * uStarAlpha * vTwinkle);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.geometry.setDrawRange(0, starCount);
  stars.renderOrder = -6;
  group.add(stars);

  return {
    group,
    setAtmosphere(cfg) {
      polyMat.uniforms.uSunDir.value.copy(cfg.sunDir);
      polyMat.uniforms.uAlpha.value = cfg.polyphemusAlpha;
      polyMat.uniforms.uEclipse.value = cfg.eclipseMode;
      for (const mMat of moonMats) {
        mMat.uniforms.uSunDir.value.copy(cfg.sunDir);
        mMat.uniforms.uAlpha.value = cfg.polyphemusAlpha;
      }
      starMat.uniforms.uStarAlpha.value = cfg.starAlpha;
    },
    setQuality(nextTier) {
      stars.geometry.setDrawRange(0, Math.min(maxStars, nextTier.starCount || 800));
    },
    update(elapsed) {
      polyMat.uniforms.uTime.value = elapsed;
      starMat.uniforms.uTime.value = elapsed;
    },
  };
}

/**
 * 450+ floating additive glowing Woodsprite (Atokirina) particles drifting up
 * around the Tree of Souls and sacred lagoon.
 */
export function createWoodspriteParticles(count = 480, origin = { x: 0, y: 5, z: 8 }) {
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const speed = new Float32Array(count);
  const seed = new Float32Array(count);

  let rngSeed = 7711;
  const rand = () => {
    rngSeed = (rngSeed * 16807) % 2147483647;
    return (rngSeed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    // 65% clustered gracefully around Tree of Souls, 35% drifting across lagoon
    const isSacred = i < count * 0.65;
    const rad = isSacred ? 2.5 + Math.pow(rand(), 0.7) * 26.0 : 18.0 + rand() * 88.0;
    const ang = rand() * Math.PI * 2;
    pos[i * 3] = origin.x + Math.cos(ang) * rad;
    pos[i * 3 + 1] = origin.y + rand() * (isSacred ? 34.0 : 28.0);
    pos[i * 3 + 2] = origin.z + Math.sin(ang) * rad;
    phase[i] = rand() * Math.PI * 2;
    speed[i] = 0.55 + rand() * 0.95;
    seed[i] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBioGlow: { value: 0.14 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aSeed;
      uniform float uTime;
      varying float vSeed;
      varying float vPulse;

      void main() {
        vSeed = aSeed;
        float t = uTime * aSpeed + aPhase;
        vec3 p = position;
        // Gentle helical updraft loop
        float rise = mod(uTime * 1.15 * aSpeed + aPhase * 5.0, 32.0);
        p.y = 4.0 + rise;
        p.x += sin(t * 0.8 + p.y * 0.18) * (1.4 + aSeed * 1.8);
        p.z += cos(t * 0.72 + p.y * 0.16) * (1.4 + aSeed * 1.8);

        vPulse = 0.55 + 0.45 * sin(t * 2.4) * smoothstep(0.0, 4.0, rise) * (1.0 - smoothstep(26.0, 32.0, rise));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (18.0 + aSeed * 18.0) * (120.0 / max(18.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBioGlow;
      varying float vSeed;
      varying float vPulse;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;

        // Jellyfish-like Woodsprite halo + crisp luminous core + delicate filament rays
        float ang = atan(uv.y, uv.x);
        float filaments = 0.72 + 0.28 * sin(ang * 7.0 + vSeed * 12.0);
        float halo = pow(1.0 - d * 2.0, 2.1) * filaments;
        float core = smoothstep(0.16, 0.02, d);

        vec3 wCol = mix(vec3(0.45, 0.96, 1.0), vec3(1.0, 0.62, 0.96), step(0.66, vSeed));
        wCol = mix(wCol, vec3(0.95, 0.98, 1.0), core);
        float intensity = (0.35 + 0.92 * clamp(uBioGlow, 0.0, 1.25)) * vPulse;

        gl_FragColor = vec4(wCol * (halo * 0.85 + core * 1.25) * intensity, clamp(halo * intensity, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    setAtmosphere(cfg) {
      mat.uniforms.uBioGlow.value = cfg.bioGlow;
    },
    update(elapsed) {
      mat.uniforms.uTime.value = elapsed;
    },
  };
}

/**
 * Pandoran bioluminescent perimeter ward curtain shown near boundaryRadius.
 */
export function createBoundaryWardMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProximity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProximity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        if (uProximity <= 0.01) discard;
        float gridX = smoothstep(0.92, 1.0, abs(sin(vWorldPos.x * 0.24 + vWorldPos.z * 0.24)));
        float gridY = smoothstep(0.90, 1.0, abs(sin(vWorldPos.y * 0.32 - uTime * 1.5)));
        float shimmer = 0.24 + 0.76 * max(gridX, gridY);
        float verticalFade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        vec3 col = mix(vec3(0.14, 0.92, 0.94), vec3(0.92, 0.38, 0.96), shimmer);
        gl_FragColor = vec4(col, uProximity * 0.42 * shimmer * verticalFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
