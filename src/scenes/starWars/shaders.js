import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const MUSTAFAR_ATMOS_PRESETS = {
  sunny: {
    key: 'sunny',
    label: 'Volcanic Glare',
    envKey: 'got_sun',
    sunDir: new THREE.Vector3(-0.52, 0.54, 0.66).normalize(),
    sunColor: new THREE.Color('#ffc57a'),
    sunIntensity: 3.55,
    hemiSky: new THREE.Color('#f2aa68'),
    hemiGround: new THREE.Color('#4a170a'),
    hemiIntensity: 1.15,
    fogColor: new THREE.Color('#4a2414'),
    fogDensity: 0.00095,
    envIntensity: 1.05,
    lavaIntensity: 1.32,
    sanctumGlow: 1.55,
    beamGlow: 1.65,
    sdGlow: 1.35,
    emberBoost: 1.0,
    starVis: 0.0,
    mistColor: new THREE.Color('#b86e42'),
    mistOpacity: 0.11,
    skyZenith: new THREE.Color('#1f120f'),
    skyHorizon: new THREE.Color('#b34b19'),
    skyCloud: new THREE.Color('#38201a'),
    skyUnderbelly: new THREE.Color('#ff7222'),
  },
  dusk: {
    key: 'dusk',
    label: 'Ash & Ember',
    envKey: 'dusk',
    sunDir: new THREE.Vector3(0.62, 0.24, -0.75).normalize(),
    sunColor: new THREE.Color('#ff6e36'),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color('#bf502e'),
    hemiGround: new THREE.Color('#420e06'),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color('#280c08'),
    fogDensity: 0.0014,
    envIntensity: 0.82,
    lavaIntensity: 1.88,
    sanctumGlow: 2.35,
    beamGlow: 2.15,
    sdGlow: 2.05,
    emberBoost: 1.5,
    starVis: 0.22,
    mistColor: new THREE.Color('#8f391f'),
    mistOpacity: 0.18,
    skyZenith: new THREE.Color('#110609'),
    skyHorizon: new THREE.Color('#9c240c'),
    skyCloud: new THREE.Color('#261011'),
    skyUnderbelly: new THREE.Color('#ff4412'),
  },
  night: {
    key: 'night',
    label: 'Sith Eclipse',
    envKey: 'night',
    sunDir: new THREE.Vector3(-0.42, 0.56, -0.71).normalize(),
    sunColor: new THREE.Color('#7c9ce0'),
    sunIntensity: 1.35,
    hemiSky: new THREE.Color('#2c3c63'),
    hemiGround: new THREE.Color('#421107'),
    hemiIntensity: 0.82,
    fogColor: new THREE.Color('#0c0608'),
    fogDensity: 0.00132,
    envIntensity: 0.5,
    lavaIntensity: 2.45,
    sanctumGlow: 3.4,
    beamGlow: 2.85,
    sdGlow: 2.85,
    emberBoost: 1.7,
    starVis: 0.95,
    mistColor: new THREE.Color('#3b2022'),
    mistOpacity: 0.12,
    skyZenith: new THREE.Color('#040308'),
    skyHorizon: new THREE.Color('#3b0e08'),
    skyCloud: new THREE.Color('#100a0e'),
    skyUnderbelly: new THREE.Color('#d42b0a'),
  },
  mist: {
    key: 'mist',
    label: 'Sulfur Haze',
    envKey: 'mist',
    sunDir: new THREE.Vector3(-0.36, 0.48, 0.80).normalize(),
    sunColor: new THREE.Color('#ffcf76'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#cca150'),
    hemiGround: new THREE.Color('#40240e'),
    hemiIntensity: 1.24,
    fogColor: new THREE.Color('#735726'),
    fogDensity: 0.00235,
    envIntensity: 0.82,
    lavaIntensity: 1.55,
    sanctumGlow: 1.9,
    beamGlow: 2.1,
    sdGlow: 1.85,
    emberBoost: 1.2,
    starVis: 0.0,
    mistColor: new THREE.Color('#c99d49'),
    mistOpacity: 0.36,
    skyZenith: new THREE.Color('#3d2f18'),
    skyHorizon: new THREE.Color('#ad8236'),
    skyCloud: new THREE.Color('#5c4623'),
    skyUnderbelly: new THREE.Color('#e69a38'),
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

/**
 * Loads shared 1K Poly Haven HDRIs for PBR environment reflections ONLY
 * (never used as scene.background so earthly scenery never appears behind Mustafar).
 */
export async function loadMustafarAtmosphereHDR(renderer, envKey = 'got_sun') {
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
    environment: pmremRT.texture,
  };
  hdrTex.dispose();
  envCache.set(envKey, bundle);
  return bundle;
}

/**
 * Procedural Mustafar Volcanic Sky Dome (BackSide sphere) with dark smoky obsidian-crimson
 * cloud layers, glowing magma-lit cloud underbellies, sulfur ash horizon haze, veiled
 * volcanic sun/eclipse disc, and subtle stars in Sith Eclipse.
 */
export function createMustafarSkyMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunColor: { value: atmoCfg.sunColor.clone() },
      uSkyZenith: { value: atmoCfg.skyZenith.clone() },
      uSkyHorizon: { value: atmoCfg.skyHorizon.clone() },
      uSkyCloud: { value: atmoCfg.skyCloud.clone() },
      uSkyUnderbelly: { value: atmoCfg.skyUnderbelly.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uLavaIntensity: { value: atmoCfg.lavaIntensity },
      uStarVis: { value: atmoCfg.starVis },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyCloud;
      uniform vec3 uSkyUnderbelly;
      uniform vec3 uFogColor;
      uniform float uLavaIntensity;
      uniform float uStarVis;

      varying vec3 vLocalDir;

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
          v += a * sNoise(p);
          p = p * 2.04 + vec2(13.7, 29.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        float elev = clamp(dir.y, 0.0, 1.0);

        // Base volcanic sky gradient + fiery ash horizon band
        float horizonPow = pow(1.0 - elev, 2.35);
        vec3 col = mix(uSkyZenith, uSkyHorizon, horizonPow);

        // Distant veiled sun / Sith eclipse glow
        vec3 sunDir = normalize(uSunDir);
        float sunCos = max(dot(dir, sunDir), 0.0);
        float sunHalo = pow(sunCos, 10.0) * 0.42 + pow(sunCos, 90.0) * 0.65;
        float eclipseCore = smoothstep(0.9965, 0.9988, sunCos);
        float sunAtten = mix(1.0, 0.25, uStarVis);
        col += uSunColor * sunHalo * sunAtten;
        if (uStarVis > 0.45) {
          // Dark eclipsed core rimmed by fiery corona
          float corona = pow(sunCos, 160.0) * 1.4;
          col += vec3(1.0, 0.34, 0.08) * corona * uStarVis;
          col *= 1.0 - eclipseCore * 0.85 * uStarVis;
        }

        // Subtle high-altitude stars in Sith Eclipse / Ash & Ember
        if (uStarVis > 0.05 && dir.y > 0.12) {
          vec2 starGrid = dir.xz / (dir.y + 0.35) * 115.0;
          vec2 cell = floor(starGrid);
          vec2 f = fract(starGrid) - 0.5;
          float rnd = sHash(cell);
          if (rnd > 0.972) {
            float d = length(f);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + rnd * 90.0);
            float star = smoothstep(0.24, 0.02, d) * twinkle * smoothstep(0.12, 0.42, dir.y);
            col += vec3(0.86, 0.90, 1.0) * star * uStarVis * 0.95;
          }
        }

        // Drifting volcanic smoke & ash storm clouds with magma-lit underbellies
        vec2 cloudUv = dir.xz / (max(0.14, abs(dir.y) + 0.22));
        vec2 drift = vec2(uTime * 0.012, -uTime * 0.007);
        float warp = sFbm(cloudUv * 0.85 + drift);
        float c1 = sFbm(cloudUv * 1.45 + vec2(warp * 1.2) + drift * 1.4);
        float c2 = sFbm(cloudUv * 2.9 - drift * 0.8 + vec2(3.4, 1.8));
        float cloudDensity = smoothstep(0.36, 0.78, c1 * 0.7 + c2 * 0.3);
        float bandMask = smoothstep(-0.08, 0.06, dir.y) * (1.0 - smoothstep(0.55, 0.98, dir.y) * 0.35);
        cloudDensity *= bandMask;

        // Lower/edge regions of ash clouds catch fiery magma bounce from below
        float underLit = smoothstep(0.32, 0.62, c1) * (1.0 - smoothstep(0.52, 0.82, c2)) *
                         (1.0 - smoothstep(0.05, 0.58, dir.y));
        vec3 cloudCol = mix(uSkyCloud, uSkyUnderbelly * clamp(uLavaIntensity * 0.58, 0.45, 1.35), underLit * 0.82);
        col = mix(col, cloudCol, cloudDensity * 0.88);

        // Blend seamlessly into distance fog right at the horizon
        float horizonFog = smoothstep(0.14, -0.06, dir.y);
        col = mix(col, uFogColor, horizonFog * 0.92);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Enhances Mustafar caldera basalt terrain with triplanar steep-cliff rock detail,
 * ash strata, and glowing magma fissures strictly restricted to flat/gentle low
 * caldera floors (wNorm.y > 0.72 and y < 14) so cliffs never get vertical streaks.
 */
export function applyMustafarTerrainShader(material, { basaltMap, initialLavaIntensity = 1.32 }) {
  const uniforms = {
    uBasaltMap: { value: basaltMap },
    uTime: { value: 0 },
    uLavaIntensity: { value: initialLavaIntensity },
  };
  material.userData.mustafarUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vMustafarPos;
         varying vec3 vMustafarNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vMustafarPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vMustafarNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uBasaltMap;
         uniform float uTime;
         uniform float uLavaIntensity;
         varying vec3 vMustafarPos;
         varying vec3 vMustafarNorm;

         float mHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float mNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
             mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec3 nAbs = abs(normalize(vMustafarNorm));
         vec3 bW = pow(nAbs, vec3(4.0));
         bW /= (bW.x + bW.y + bW.z + 1e-5);
         vec3 rX = texture2D(uBasaltMap, vMustafarPos.zy * 0.065).rgb;
         vec3 rY = texture2D(uBasaltMap, vMustafarPos.xz * 0.065).rgb;
         vec3 rZ = texture2D(uBasaltMap, vMustafarPos.xy * 0.065).rgb;
         vec3 triBasalt = rX * bW.x + rY * bW.y + rZ * bW.z;

         float cliffSteep = smoothstep(0.86, 0.54, vMustafarNorm.y);
         float detail = 0.84 + 0.32 * sin(vMustafarPos.x * 0.38) * cos(vMustafarPos.z * 0.38);
         diffuseColor.rgb = mix(diffuseColor.rgb * detail, triBasalt * 0.72, cliffSteep * 0.84);

         // Stratified horizontal volcanic ash & basalt layers on steep cliffs
         float strata = sin(vMustafarPos.y * 0.72 + mNoise(vMustafarPos.xz * 0.09) * 2.8) * 0.5 + 0.5;
         diffuseColor.rgb *= mix(0.82, 1.14, strata * cliffSteep);

         // Glowing fissures ONLY on gentle/flat low caldera floors (wNorm.y > 0.72 & y < 14)
         float flatFloor = smoothstep(0.72, 0.88, vMustafarNorm.y);
         float lowFloor = (1.0 - smoothstep(2.5, 14.0, vMustafarPos.y)) * smoothstep(-2.0, 0.25, vMustafarPos.y);
         float fault = mNoise(vMustafarPos.xz * 0.16 + vec2(0.0, mNoise(vMustafarPos.xz * 0.06) * 2.2));
         float fissure = 1.0 - smoothstep(0.015, 0.09, abs(fault - 0.5));
         float pulse = 0.76 + 0.24 * sin(uTime * 2.1 + vMustafarPos.x * 0.22 - vMustafarPos.z * 0.18);
         float heatGlow = fissure * flatFloor * lowFloor * 1.15;
         vec3 magmaGlow = mix(vec3(0.95, 0.18, 0.02), vec3(1.0, 0.68, 0.14), fissure) * heatGlow * uLavaIntensity * pulse;

         // Subtle warm red-orange magma bounce on low underside overhangs near lake
         float underGlow = smoothstep(18.0, 0.5, vMustafarPos.y) * smoothstep(0.25, -0.45, vMustafarNorm.y);
         vec3 bounce = vec3(0.88, 0.20, 0.03) * underGlow * 0.22 * uLavaIntensity;

         diffuseColor.rgb += magmaGlow * 0.55 + bounce * 0.30;
         totalEmissiveRadiance += magmaGlow * 1.25 + bounce * 0.65;`,
      );
  };
  material.customProgramCacheKey = () => 'mustafar_terrain_v2';
  return uniforms;
}

/**
 * Adds scorched ash weathering, heat-vent glows, and lower magma underglow
 * to Fortress Vader's dark obsidian architectural armor.
 */
export function applyObsidianWeatheringShader(material, { initialLavaIntensity = 1.32 } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uLavaIntensity: { value: initialLavaIntensity },
  };
  material.userData.obsidianUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vObsWorldPos;
         varying vec3 vObsWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vObsWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vObsWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uLavaIntensity;
         varying vec3 vObsWorldPos;
         varying vec3 vObsWorldNorm;

         float oHash(vec3 p) {
           return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
         }
         float oNoise(vec3 p) {
           vec3 i = floor(p);
           vec3 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           float a = mix(mix(oHash(i), oHash(i + vec3(1,0,0)), f.x),
                         mix(oHash(i + vec3(0,1,0)), oHash(i + vec3(1,1,0)), f.x), f.y);
           float b = mix(mix(oHash(i + vec3(0,0,1)), oHash(i + vec3(1,0,1)), f.x),
                         mix(oHash(i + vec3(0,1,1)), oHash(i + vec3(1,1,1)), f.x), f.y);
           return mix(a, b, f.z);
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float soot = oNoise(vec3(vObsWorldPos.x * 0.14, vObsWorldPos.y * 0.04, vObsWorldPos.z * 0.14));
         float micro = oNoise(vObsWorldPos * 0.38);
         diffuseColor.rgb *= mix(0.74, 1.16, soot * 0.65 + micro * 0.35);

         // Subtle volcanic ash dust settling on upward horizontal ledges
         float topDust = smoothstep(0.6, 0.95, vObsWorldNorm.y) * smoothstep(0.45, 0.85, micro);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.15, 0.14), topDust * 0.32);

         // Scorched heat-seam ember lines near Fortress cliff foundation & magma bounce
         float baseBand = (1.0 - smoothstep(42.0, 56.0, vObsWorldPos.y)) * smoothstep(10.0, 42.0, vObsWorldPos.y);
         float heatVent = smoothstep(0.84, 0.96, sin(vObsWorldPos.y * 1.65) * 0.5 + 0.5) *
                          smoothstep(0.55, 0.85, soot) * baseBand;
         float pulse = 0.78 + 0.22 * sin(uTime * 2.5 + vObsWorldPos.x * 0.3);

         float underGlow = (1.0 - smoothstep(10.0, 78.0, vObsWorldPos.y)) *
                           smoothstep(0.45, -0.45, vObsWorldNorm.y);
         vec3 emberBounce = vec3(0.92, 0.24, 0.05) * (underGlow * 0.28 + heatVent * 0.65 * pulse) * uLavaIntensity;
         totalEmissiveRadiance += emberBounce;`,
      );
  };
  material.customProgramCacheKey = () => 'mustafar_obsidian_v1';
  return uniforms;
}

/**
 * Custom GLSL Molten Lava Lake & Braided River material with multi-scale cooling
 * basalt crust slabs, hotter glowing magma fissures, and smooth shoreline darkening.
 */
export function createLavaMaterial(quality = 'ultra', atmoCfg) {
  const isUltra = quality === 'ultra';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
      uLavaIntensity: { value: atmoCfg.lavaIntensity },
    },
    defines: {
      ULTRA_LAVA: isUltra ? 1 : 0,
    },
    vertexShader: /* glsl */ `
      attribute float aGroundY;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vDist;
      varying float vDepth;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float depth = max(0.0, wp.y - aGroundY);
        float heave = sin(wp.x * 0.08 + uTime * 0.65) * cos(wp.z * 0.09 - uTime * 0.55) * 0.11;
        wp.y += heave * smoothstep(0.25, 3.0, depth);
        vWorldPos = wp.xyz;
        vDepth = depth;
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uLavaIntensity;

      varying vec3 vWorldPos;
      varying float vDist;
      varying float vDepth;

      float lHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float lNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(lHash(i), lHash(i + vec2(1.0, 0.0)), u.x),
          mix(lHash(i + vec2(0.0, 1.0)), lHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * lNoise(p);
          p = p * 2.03 + vec2(17.1, 31.4);
          a *= 0.5;
        }
        return v;
      }

      float voronoiCrack(vec2 p, float speed) {
        vec2 n = floor(p);
        vec2 f = fract(p);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(lHash(n + g), lHash(n + g + vec2(37.0, 17.0)));
            o = 0.5 + 0.42 * sin(uTime * speed + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) {
              md2 = md;
              md = d;
            } else if (d < md2) {
              md2 = d;
            }
          }
        }
        return sqrt(md2) - sqrt(md);
      }

      void main() {
        if (vDepth <= 0.01) discard;

        vec2 flowDir = vec2(0.75, 0.52);
        vec2 uv = vWorldPos.xz * 0.062 - flowDir * (uTime * 0.13);

        // Domain-warped convection currents
        vec2 warp = vec2(
          fbm(uv + vec2(uTime * 0.045, -uTime * 0.035)),
          fbm(uv + vec2(5.2, 1.3) - vec2(uTime * 0.035, uTime * 0.055))
        );
        float conv = fbm(uv * 1.35 + warp * 1.7);

        // Multi-scale cooling basalt crust slabs & incandescent cracks
        float crustGrain = lNoise(vWorldPos.xz * 1.15) * 0.55 + lNoise(vWorldPos.xz * 3.1) * 0.45;
        float crackEdge = 0.0;
        #if ULTRA_LAVA
          float macroCrack = voronoiCrack(vWorldPos.xz * 0.11 + warp * 0.85 - flowDir * (uTime * 0.06), 0.18);
          float microCrack = voronoiCrack(vWorldPos.xz * 0.28 + warp * 0.5 - flowDir * (uTime * 0.09), 0.28);
          float c1 = 1.0 - smoothstep(0.015, 0.14, macroCrack);
          float c2 = (1.0 - smoothstep(0.01, 0.11, microCrack)) * 0.65;
          crackEdge = max(c1, c2);
        #else
          float ridge = 1.0 - abs(lNoise(uv * 2.3 + warp) - 0.5) * 2.0;
          crackEdge = smoothstep(0.68, 0.96, ridge);
        #endif

        // Smooth shoreline cooling & darkening right against rock banks (vDepth < 0.35),
        // with glowing thermal fissures slightly inboard (0.35..1.65)
        float shoreDarken = smoothstep(0.02, 0.38, vDepth);
        float shoreSeam = smoothstep(0.18, 0.55, vDepth) * (1.0 - smoothstep(0.65, 2.1, vDepth));
        float crustThresh = mix(0.58, 0.36, smoothstep(0.35, 2.6, vDepth));

        float heat = clamp(
          conv * 1.18 - crustThresh * 0.42 + crackEdge * 0.48 + shoreSeam * 0.28,
          0.0,
          1.0
        ) * mix(0.28, 1.0, shoreDarken);

        // Cooled textured basalt crust -> molten crimson -> hot orange -> white-gold core
        vec3 colCrust = mix(vec3(0.032, 0.018, 0.016), vec3(0.085, 0.045, 0.038), crustGrain);
        vec3 colCrimson = vec3(0.72, 0.08, 0.01);
        vec3 colOrange = vec3(1.0, 0.38, 0.03);
        vec3 colYellow = vec3(1.0, 0.86, 0.28);
        vec3 colWhite = vec3(1.0, 0.98, 0.82);

        vec3 col = mix(colCrust, colCrimson, smoothstep(0.16, 0.40, heat));
        col = mix(col, colOrange, smoothstep(0.38, 0.66, heat));
        col = mix(col, colYellow, smoothstep(0.64, 0.86, heat));
        col = mix(col, colWhite, smoothstep(0.85, 1.0, heat));

        float emissiveBoost = mix(0.85, uLavaIntensity * 1.12, smoothstep(0.22, 0.72, heat));
        col *= emissiveBoost;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = smoothstep(0.01, 0.28, vDepth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Animated vertical Lava Waterfall shader pouring off Fortress Vader's cliff edge.
 */
export function createLavaWaterfallMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
      uLavaIntensity: { value: atmoCfg.lavaIntensity },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vDist;

      void main() {
        vUv = uv;
        vec3 pos = position;
        float surge = sin(uv.y * 12.0 + uTime * 5.2) * cos(uv.x * 7.0 - uTime * 2.1) * 0.28;
        pos.z += surge * sin(uv.y * 3.14159);
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uLavaIntensity;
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
        float fallSpeed = uTime * 0.85;
        vec2 st1 = vec2(vUv.x * 6.5, vUv.y * 3.2 + fallSpeed);
        vec2 st2 = vec2(vUv.x * 13.0 + 1.4, vUv.y * 6.5 + fallSpeed * 1.45);
        float streak = wfNoise(st1) * 0.65 + wfNoise(st2) * 0.35;

        float centerMask = 1.0 - smoothstep(0.18, 0.52, abs(vUv.x - 0.5));
        float splashBase = 1.0 - smoothstep(0.0, 0.18, vUv.y);
        float heat = clamp(streak * 0.82 + centerMask * 0.42 + splashBase * 0.45, 0.0, 1.0);

        vec3 colSlag = vec3(0.09, 0.03, 0.02);
        vec3 colRed = vec3(0.88, 0.14, 0.02);
        vec3 colOrange = vec3(1.0, 0.48, 0.06);
        vec3 colWhite = vec3(1.0, 0.94, 0.66);

        vec3 col = mix(colSlag, colRed, smoothstep(0.24, 0.46, heat));
        col = mix(col, colOrange, smoothstep(0.45, 0.72, heat));
        col = mix(col, colWhite, smoothstep(0.74, 0.96, heat));
        col *= uLavaIntensity * 1.25;

        float edgeFade = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));
        float alpha = clamp(edgeFade * (0.72 + 0.28 * centerMask + splashBase * 0.3), 0.0, 1.0);
        if (alpha < 0.05) discard;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Glowing cyan/blue electrostatic containment shield material for Mining Refinery pylons.
 */
export function createContainmentShieldMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBeamGlow: { value: atmoCfg.beamGlow },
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
      uniform float uTime;
      uniform float uBeamGlow;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - abs(dot(V, normalize(vWorldNorm))), 2.1);

        float arc = pow(abs(sin(vUv.y * 28.0 - uTime * 4.5 + sin(vUv.x * 18.0))), 6.0);
        float ribs = smoothstep(0.85, 1.0, abs(sin(vUv.x * 32.0 + uTime * 1.4)));
        float edgeFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y));

        float intensity = (0.18 + fresnel * 0.85 + arc * 0.72 + ribs * 0.35) * edgeFade;
        vec3 col = mix(vec3(0.08, 0.56, 1.0), vec3(0.62, 0.94, 1.0), clamp(arc + fresnel * 0.5, 0.0, 1.0));
        col *= uBeamGlow * 0.72;

        gl_FragColor = vec4(col, clamp(intensity * 0.62, 0.0, 0.95));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Drifting sulfurous volcanic mist / vapor layers hugging the caldera ridges.
 */
export function createSulfurMistMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: atmoCfg.mistColor.clone() },
      uOpacity: { value: atmoCfg.mistOpacity },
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
      varying vec2 vUv;

      float sHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x),
          mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float radial = smoothstep(0.5, 0.08, length(vUv - 0.5));
        float n = sNoise(vUv * 4.2 + vec2(uTime * 0.032, -uTime * 0.015)) * 0.65 +
                  sNoise(vUv * 8.6 - vec2(uTime * 0.045, uTime * 0.02)) * 0.35;
        float alpha = radial * smoothstep(0.26, 0.84, n) * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Perimeter containment ward visible only near the outer 245m caldera flight boundary.
 */
export function createMustafarWardMaterial() {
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
        float gridX = smoothstep(0.94, 1.0, abs(sin(vWorldPos.x * 0.25 + vWorldPos.z * 0.25)));
        float gridY = smoothstep(0.92, 1.0, abs(sin(vWorldPos.y * 0.35 - uTime * 1.6)));
        float shimmer = 0.22 + 0.78 * max(gridX, gridY);
        float verticalFade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        vec3 col = mix(vec3(1.0, 0.22, 0.06), vec3(1.0, 0.65, 0.18), shimmer);
        gl_FragColor = vec4(col, uProximity * 0.38 * shimmer * verticalFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
