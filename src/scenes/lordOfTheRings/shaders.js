import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const LOTR_ATMOS_PRESETS = {
  sunny: {
    key: 'sunny',
    label: 'Third Age Dawn',
    envKey: 'got_sun',
    sunDir: new THREE.Vector3(-0.42, 0.68, 0.60).normalize(),
    sunColor: new THREE.Color('#ffe0a8'),
    sunIntensity: 3.3,
    hemiSky: new THREE.Color('#f4d8a6'),
    hemiGround: new THREE.Color('#3b3224'),
    hemiIntensity: 1.32,
    fogColor: new THREE.Color('#191510'),
    fogDensity: 0.00068,
    envIntensity: 1.12,
    bgIntensity: 0.42,
    seaDeep: new THREE.Color('#092433'),
    seaShallow: new THREE.Color('#1f5968'),
    sunGlow: new THREE.Color('#ffd988'),
    ringEmissiveColor: new THREE.Color('#f3be5a'),
    ringEmissiveIntensity: 0.48,
    mordorGlow: 0.55,
    evenstarGlow: 0.25,
  },
  dusk: {
    key: 'dusk',
    label: 'Shadow of Mordor',
    envKey: 'dusk',
    sunDir: new THREE.Vector3(0.58, 0.34, -0.74).normalize(),
    sunColor: new THREE.Color('#ff8e4d'),
    sunIntensity: 2.95,
    hemiSky: new THREE.Color('#c8684b'),
    hemiGround: new THREE.Color('#241414'),
    hemiIntensity: 1.12,
    fogColor: new THREE.Color('#1e0d0c'),
    fogDensity: 0.00095,
    envIntensity: 0.92,
    bgIntensity: 0.52,
    seaDeep: new THREE.Color('#091620'),
    seaShallow: new THREE.Color('#253b46'),
    sunGlow: new THREE.Color('#ff6e2e'),
    ringEmissiveColor: new THREE.Color('#ff5d1a'),
    ringEmissiveIntensity: 2.35,
    mordorGlow: 2.9,
    evenstarGlow: 0.35,
  },
  night: {
    key: 'night',
    label: 'Evenstar Night',
    envKey: 'night',
    sunDir: new THREE.Vector3(-0.35, 0.62, -0.70).normalize(),
    sunColor: new THREE.Color('#9ec4f6'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#5678ad'),
    hemiGround: new THREE.Color('#131b26'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#08111f'),
    fogDensity: 0.00108,
    envIntensity: 0.78,
    bgIntensity: 0.66,
    seaDeep: new THREE.Color('#050f1a'),
    seaShallow: new THREE.Color('#16364e'),
    sunGlow: new THREE.Color('#94d2ff'),
    ringEmissiveColor: new THREE.Color('#86d8ff'),
    ringEmissiveIntensity: 1.55,
    mordorGlow: 1.95,
    evenstarGlow: 2.35,
  },
  mist: {
    key: 'mist',
    label: 'Misty Mountains',
    envKey: 'mist',
    sunDir: new THREE.Vector3(-0.38, 0.62, 0.68).normalize(),
    sunColor: new THREE.Color('#dce7ee'),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color('#a4bbc7'),
    hemiGround: new THREE.Color('#2d3833'),
    hemiIntensity: 1.28,
    fogColor: new THREE.Color('#2b3842'),
    fogDensity: 0.00148,
    envIntensity: 0.90,
    bgIntensity: 0.54,
    seaDeep: new THREE.Color('#0b2029'),
    seaShallow: new THREE.Color('#234c57'),
    sunGlow: new THREE.Color('#cfe0eb'),
    ringEmissiveColor: new THREE.Color('#d4bc84'),
    ringEmissiveIntensity: 0.68,
    mordorGlow: 0.95,
    evenstarGlow: 0.85,
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

export async function loadLotrAtmosphereHDR(renderer, envKey = 'got_sun') {
  if (envCache.has(envKey)) {
    return envCache.get(envKey);
  }
  const hdrTex = await hdrLoader.loadAsync(`./env/${envKey}_1k.hdr`);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const pmremRT = pmrem.fromEquirectangular(hdrTex);
  pmrem.dispose();

  const bundle = {
    background: hdrTex,
    environment: pmremRT.texture,
  };
  envCache.set(envKey, bundle);
  return bundle;
}

// Chamfered cartographer table footprint (matches terrain mesh, sea, and oak/brass frame)
export const TABLE_HALF_W = 206.0;
export const TABLE_HALF_H = 160.0;
export const TABLE_CHAMFER_SUM = 344.0; // trims ~22u diagonal corners cleanly

/**
 * Injects live Parchment Mode crossfade, triplanar mountain rock strata,
 * and glowing Mordor volcanic fissures into the Middle-earth terrain surface.
 */
export function applyLotrTerrainShader(
  material,
  { parchmentMap, rockMap, mordorX, mordorZ },
) {
  const uniforms = {
    uParchmentMap: { value: parchmentMap },
    uRockMap: { value: rockMap },
    uParchmentMix: { value: 0.0 },
    uMordorGlow: { value: 0.55 },
    uMordorCenter: { value: new THREE.Vector2(mordorX, mordorZ) },
    uTime: { value: 0.0 },
  };
  material.userData.lotrUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vLotrWorldPos;
         varying vec3 vLotrWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vLotrWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vLotrWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uParchmentMap;
         uniform sampler2D uRockMap;
         uniform float uParchmentMix;
         uniform float uMordorGlow;
         uniform vec2 uMordorCenter;
         uniform float uTime;
         varying vec3 vLotrWorldPos;
         varying vec3 vLotrWorldNorm;

         float lotrHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float lotrNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(lotrHash(i), lotrHash(i + vec2(1.0, 0.0)), u.x),
             mix(lotrHash(i + vec2(0.0, 1.0)), lotrHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         if (abs(vLotrWorldPos.x) > ${TABLE_HALF_W.toFixed(1)} ||
             abs(vLotrWorldPos.z) > ${TABLE_HALF_H.toFixed(1)} ||
             (abs(vLotrWorldPos.x) + abs(vLotrWorldPos.z)) > ${TABLE_CHAMFER_SUM.toFixed(1)}) {
           discard;
         }

         // Triplanar cliff rock strata detail on steep mountain slopes
         vec3 nAbs = abs(vLotrWorldNorm);
         vec3 rockX = texture2D(uRockMap, vLotrWorldPos.zy * 0.075).rgb;
         vec3 rockZ = texture2D(uRockMap, vLotrWorldPos.xy * 0.075).rgb;
         vec3 rockY = texture2D(uRockMap, vLotrWorldPos.xz * 0.075).rgb;
         vec3 triRock = (rockX * nAbs.x + rockY * nAbs.y + rockZ * nAbs.z) / (nAbs.x + nAbs.y + nAbs.z + 0.001);
         float slopeAmt = smoothstep(0.92, 0.62, vLotrWorldNorm.y) * smoothstep(2.0, 8.0, vLotrWorldPos.y);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(0.75), triRock * 1.45, 0.65), slopeAmt);

         // Subtle illuminated Tolkien parchment mode crossfade
         vec3 parchCol = texture2D(uParchmentMap, vMapUv).rgb;
         diffuseColor.rgb = mix(diffuseColor.rgb, parchCol, uParchmentMix);

         // Mordor Gorgoroth pulsing volcanic lava fissures (suppressed in pure Parchment mode)
         float distMordor = length((vLotrWorldPos.xz - uMordorCenter) * vec2(0.85, 1.15));
         if (distMordor < 32.0 && uParchmentMix < 0.95) {
           float mMask = (1.0 - smoothstep(10.0, 32.0, distMordor)) * (1.0 - uParchmentMix);
           float fissure = abs(lotrNoise(vLotrWorldPos.xz * 0.34) - 0.5) * 2.0;
           float crack = (1.0 - smoothstep(0.02, 0.14, fissure)) * smoothstep(0.6, 4.5, vLotrWorldPos.y);
           float pulse = 0.72 + 0.28 * sin(uTime * 2.1 + vLotrWorldPos.x * 0.25);
           vec3 magma = vec3(1.0, 0.32, 0.06) * crack * mMask * uMordorGlow * pulse * 1.25;
           diffuseColor.rgb += magma;
           totalEmissiveRadiance += magma * 0.9;
         }`,
      );
  };
  material.customProgramCacheKey = () => 'lotr_terrain_v1';
  return uniforms;
}

/**
 * Depth-aware Belegaer & Sea of Rhun water shader uniting Hogwarts' coastal reef
 * shimmer and Fresnel reflections with Tolkien parchment coastal contour lines.
 */
export function createMiddleEarthWaterMaterial(quality = 'ultra', atmoCfg) {
  const isUltra = quality === 'ultra';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunColor: { value: atmoCfg.sunColor.clone() },
      uDeepColor: { value: atmoCfg.seaDeep.clone() },
      uShallowColor: { value: atmoCfg.seaShallow.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
      uParchmentMix: { value: 0.0 },
    },
    defines: {
      ULTRA_WATER: isUltra ? 1 : 0,
    },
    vertexShader: /* glsl */ `
      attribute float aShoreDist;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying float vDist;
      varying float vShore;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float swell = sin(wp.x * 0.14 + uTime * 0.9) * cos(wp.z * 0.12 - uTime * 0.75) * 0.055;
        wp.y += swell * smoothstep(0.0, 2.5, aShoreDist);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        vShore = aShoreDist;
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uParchmentMix;

      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying float vDist;
      varying float vShore;

      void main() {
        if (abs(vWorldPos.x) > ${TABLE_HALF_W.toFixed(1)} ||
            abs(vWorldPos.z) > ${TABLE_HALF_H.toFixed(1)} ||
            (abs(vWorldPos.x) + abs(vWorldPos.z)) > ${TABLE_CHAMFER_SUM.toFixed(1)}) {
          discard;
        }

        float coastBand = smoothstep(8.5, 0.0, vShore);
        float ripple = sin(vShore * 2.5 - uTime * 1.15) * 0.5 + 0.5;
        float foamEdge = smoothstep(1.3, 0.05, vShore) * (0.45 + 0.55 * sin(vWorldPos.x * 0.9 + vWorldPos.z * 0.8 - uTime * 2.0));

        vec3 baseSea = mix(uDeepColor, uShallowColor, coastBand * 0.78 + ripple * 0.16);
        baseSea += vec3(0.45, 0.58, 0.62) * max(0.0, foamEdge) * 0.32;

        // Etched cartographic longitude/latitude grid
        vec2 gUv = abs(fract(vWorldPos.xz * 0.062 - 0.5) - 0.5) / fwidth(vWorldPos.xz * 0.062);
        float gridLine = 1.0 - min(min(gUv.x, gUv.y), 1.0);
        baseSea *= 1.0 - gridLine * 0.16;

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNorm + vec3(
          sin(vWorldPos.x * 0.72 + uTime * 1.1) * 0.042,
          0.0,
          cos(vWorldPos.z * 0.68 - uTime * 0.95) * 0.042
        ));
        vec3 H = normalize(normalize(uSunDir) + V);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        float spec = pow(max(dot(N, H), 0.0), ULTRA_WATER == 1 ? 68.0 : 32.0);

        vec3 livingCol = baseSea + uSunColor * (spec * 0.45 + fresnel * 0.18 + ripple * coastBand * 0.06);

        // Antique parchment sea tint with hand-inked coastal wave contours
        float inkContours = smoothstep(0.65, 0.95, sin(vShore * 3.1) * 0.5 + 0.5) * coastBand;
        vec3 parchSea = mix(vec3(0.73, 0.66, 0.52), vec3(0.56, 0.48, 0.36), inkContours * 0.45 + gridLine * 0.22);

        vec3 col = mix(livingCol, parchSea, uParchmentMix);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = mix(mix(0.95, 0.76, coastBand * 0.65), 0.22, uParchmentMix);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Outer Elven Starlight Meridian Ward curtain at the map boundary.
 */
export function createMiddleEarthWardMaterial() {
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
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProximity;
      varying vec2 vUv;
      void main() {
        float wave = sin(vUv.y * 36.0 - uTime * 1.8) * 0.5 + 0.5;
        float runes = step(0.87, fract(vUv.x * 84.0));
        float fade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.38, vUv.y);
        float alpha = uProximity * (0.14 + 0.22 * wave + 0.16 * runes) * fade;
        vec3 col = mix(vec3(0.84, 0.68, 0.30), vec3(0.62, 0.86, 1.0), wave);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
