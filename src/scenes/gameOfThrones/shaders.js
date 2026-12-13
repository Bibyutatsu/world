import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const GOT_ATMOS_PRESETS = {
  sunny: {
    key: 'sunny',
    label: 'Astrolabe Sun',
    envKey: 'got_sun',
    sunDir: new THREE.Vector3(-0.36, 0.76, 0.54).normalize(),
    sunColor: new THREE.Color('#ffdea6'),
    sunIntensity: 3.35,
    hemiSky: new THREE.Color('#f6d49c'),
    hemiGround: new THREE.Color('#3b2e21'),
    hemiIntensity: 1.35,
    fogColor: new THREE.Color('#19130e'),
    fogDensity: 0.00072,
    envIntensity: 1.18,
    bgIntensity: 0.34,
    seaDeep: new THREE.Color('#0a2029'),
    seaShallow: new THREE.Color('#1e4a56'),
    sunGlow: new THREE.Color('#ffd37a'),
    winterProgress: 0.0,
    beaconIntensity: 1.15,
  },
  dusk: {
    key: 'dusk',
    label: 'Red Comet',
    envKey: 'dusk',
    sunDir: new THREE.Vector3(0.56, 0.34, -0.75).normalize(),
    sunColor: new THREE.Color('#ff9457'),
    sunIntensity: 2.95,
    hemiSky: new THREE.Color('#c76e52'),
    hemiGround: new THREE.Color('#241617'),
    hemiIntensity: 1.15,
    fogColor: new THREE.Color('#1f1011'),
    fogDensity: 0.00095,
    envIntensity: 0.96,
    bgIntensity: 0.48,
    seaDeep: new THREE.Color('#0b1720'),
    seaShallow: new THREE.Color('#283c47'),
    sunGlow: new THREE.Color('#ff7a42'),
    winterProgress: 0.0,
    beaconIntensity: 2.1,
  },
  night: {
    key: 'night',
    label: 'Long Night',
    envKey: 'night',
    sunDir: new THREE.Vector3(-0.32, 0.58, -0.75).normalize(),
    sunColor: new THREE.Color('#95beee'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#5173a3'),
    hemiGround: new THREE.Color('#131b26'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#09111d'),
    fogDensity: 0.00115,
    envIntensity: 0.78,
    bgIntensity: 0.62,
    seaDeep: new THREE.Color('#050f19'),
    seaShallow: new THREE.Color('#14314a'),
    sunGlow: new THREE.Color('#8ac7ff'),
    winterProgress: 1.0,
    beaconIntensity: 2.8,
  },
  mist: {
    key: 'mist',
    label: 'Narrow Sea',
    envKey: 'mist',
    sunDir: new THREE.Vector3(-0.38, 0.64, 0.66).normalize(),
    sunColor: new THREE.Color('#dce7ed'),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color('#a4bac7'),
    hemiGround: new THREE.Color('#2e3733'),
    hemiIntensity: 1.3,
    fogColor: new THREE.Color('#2d3942'),
    fogDensity: 0.00145,
    envIntensity: 0.92,
    bgIntensity: 0.52,
    seaDeep: new THREE.Color('#0b2028'),
    seaShallow: new THREE.Color('#234c56'),
    sunGlow: new THREE.Color('#cfe0eb'),
    winterProgress: 0.28,
    beaconIntensity: 1.65,
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

export async function loadGotAtmosphereHDR(renderer, envKey = 'got_sun') {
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

/**
 * Shared concave astrolabe dish curvature matching terrain, sea, props, and camera bounds.
 */
export function getDishLift(x, z, dishRadius = 212, dishLift = 14) {
  const r2 = Math.min(1.25, (x * x + z * z) / (dishRadius * dishRadius));
  return r2 * dishLift;
}

/**
 * Injects world-space carved wood grain, circular medallion cutoff, regional wash toggle,
 * and Season 8 "Long Night" icy-blue tile-flip spread from the Wall southward.
 */
export function applyGotMapTerrainShader(material, { woodTex, dishRadius = 212 }) {
  const uniforms = {
    uWoodMap: { value: woodTex },
    uShowRegions: { value: 1.0 },
    uWinterProgress: { value: 0.0 },
    uTime: { value: 0.0 },
    uDishRadius: { value: dishRadius },
  };
  material.userData.gotUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vMapWorldPos;
         varying vec3 vMapWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vMapWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vMapWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uWoodMap;
         uniform float uShowRegions;
         uniform float uWinterProgress;
         uniform float uTime;
         uniform float uDishRadius;
         varying vec3 vMapWorldPos;
         varying vec3 vMapWorldNorm;

         float tileHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         if (length(vMapWorldPos.xz) > uDishRadius + 1.5) discard;

         // High-frequency carved wood fiber overlay
         vec3 woodGrain = texture2D(uWoodMap, vMapWorldPos.xz * 0.045).rgb;
         float grainLum = dot(woodGrain, vec3(0.299, 0.587, 0.114));
         diffuseColor.rgb *= mix(0.84, 1.18, grainLum);

         // Optional neutral parchment-wood toggle (turns off regional paint tints)
         float baseLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
         vec3 neutralWood = vec3(baseLum * 1.06, baseLum * 0.94, baseLum * 0.74);
         diffuseColor.rgb = mix(neutralWood, diffuseColor.rgb, uShowRegions);

         // Subtle darkening on vertical wood step risers
         float riser = smoothstep(0.95, 0.62, vMapWorldNorm.y);
         diffuseColor.rgb *= 1.0 - riser * 0.28;

         // Season 8 Long Night: mechanical grid tiles flip icy-blue from The Wall (z=-117) south
         if (uWinterProgress > 0.005) {
           vec2 tileCoord = floor(vMapWorldPos.xz * 0.24);
           float rnd = tileHash(tileCoord);
           // Wall sits around z = -117; sweep south down to z = -66 around Winterfell
           float southLimit = mix(-145.0, -64.0, uWinterProgress) + (rnd - 0.5) * 14.0;
           float westMask = 1.0 - smoothstep(-58.0, -34.0, vMapWorldPos.x);
           float flipBand = smoothstep(southLimit + 3.0, southLimit - 3.0, vMapWorldPos.z) * westMask;
           if (flipBand > 0.02) {
             vec2 cellUv = fract(vMapWorldPos.xz * 0.24);
             float seam = smoothstep(0.0, 0.09, min(min(cellUv.x, 1.0 - cellUv.x), min(cellUv.y, 1.0 - cellUv.y)));
             vec3 frostTile = mix(vec3(0.16, 0.39, 0.64), vec3(0.72, 0.90, 0.99), rnd * 0.65 + 0.2);
             frostTile *= 0.68 + 0.32 * seam;
             diffuseColor.rgb = mix(diffuseColor.rgb, frostTile, flipBand * 0.88);
           }
         }`,
      );
  };
  material.customProgramCacheKey = () => 'got_map_terrain_v1';
  return uniforms;
}

/**
 * Brushed metallic clockwork ocean shader with concentric coastal contour wave ripples,
 * square cartographic grid etching, and specular golden astrolabe reflections.
 */
export function createClockworkSeaMaterial(quality = 'ultra', atmoCfg, dishRadius = 212) {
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
      uWinterProgress: { value: atmoCfg.winterProgress },
      uDishRadius: { value: dishRadius },
    },
    defines: {
      ULTRA_SEA: isUltra ? 1 : 0,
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
        float ripple = sin(wp.x * 0.14 + uTime * 0.85) * cos(wp.z * 0.14 - uTime * 0.7) * 0.04;
        wp.y += ripple * smoothstep(0.0, 2.5, aShoreDist);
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
      uniform float uWinterProgress;
      uniform float uDishRadius;

      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying float vDist;
      varying float vShore;

      void main() {
        float r = length(vWorldPos.xz);
        if (r > uDishRadius + 0.5) discard;

        // Concentric metallic wave contours hugging coastlines
        float coastBand = smoothstep(8.5, 0.0, vShore);
        float contourWave = sin(vShore * 2.4 - uTime * 1.1) * 0.5 + 0.5;
        contourWave *= coastBand;

        // Brushed anisotropic metal texture streaks
        float brush = sin(vWorldPos.x * 1.8 + sin(vWorldPos.z * 0.35) * 2.0) * 0.06
                    + cos(vWorldPos.z * 2.6 + uTime * 0.18) * 0.04;

        vec3 baseSea = mix(uDeepColor, uShallowColor, coastBand * 0.72 + contourWave * 0.25);
        baseSea += vec3(0.06, 0.11, 0.13) * brush;

        // Etched cartographic square grid across the ocean sheet
        vec2 gUv = abs(fract(vWorldPos.xz * 0.0725 - 0.5) - 0.5) / fwidth(vWorldPos.xz * 0.0725);
        float gridLine = 1.0 - min(min(gUv.x, gUv.y), 1.0);
        baseSea *= 1.0 - gridLine * 0.22;

        // Specular astrolabe sun highlight & rim Fresnel
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNorm + vec3(
          sin(vWorldPos.x * 0.8 + uTime) * 0.035,
          0.0,
          cos(vWorldPos.z * 0.8 - uTime * 0.9) * 0.035
        ));
        vec3 H = normalize(normalize(uSunDir) + V);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        float spec = pow(max(dot(N, H), 0.0), ULTRA_SEA == 1 ? 64.0 : 32.0);

        vec3 col = baseSea + uSunColor * (spec * 0.42 + fresnel * 0.14 + contourWave * 0.08);

        // Shivering Sea ice sheen during Long Night
        float northIce = smoothstep(-50.0, -130.0, vWorldPos.z) * uWinterProgress;
        col = mix(col, vec3(0.45, 0.68, 0.86), northIce * 0.42);

        // Exponential squared fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Outer Astrolabe Meridian Ward curtain when approaching the map edge.
 */
export function createAstrolabeWardMaterial() {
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
        float bands = sin(vUv.y * 42.0 - uTime * 2.0) * 0.5 + 0.5;
        float ticks = step(0.88, fract(vUv.x * 96.0));
        float verticalFade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float alpha = uProximity * (0.14 + 0.22 * bands + 0.18 * ticks) * verticalFade;
        vec3 col = mix(vec3(0.76, 0.54, 0.22), vec3(1.0, 0.86, 0.48), bands);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
