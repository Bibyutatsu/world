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
    bgIntensity: 0.88,
    lavaIntensity: 1.28,
    sanctumGlow: 1.55,
    beamGlow: 1.65,
    sdGlow: 1.3,
    emberBoost: 1.0,
    starVis: 0.0,
    mistColor: new THREE.Color('#b86e42'),
    mistOpacity: 0.11,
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
    bgIntensity: 0.72,
    lavaIntensity: 1.85,
    sanctumGlow: 2.35,
    beamGlow: 2.15,
    sdGlow: 2.0,
    emberBoost: 1.5,
    starVis: 0.22,
    mistColor: new THREE.Color('#8f391f'),
    mistOpacity: 0.18,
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
    bgIntensity: 0.52,
    lavaIntensity: 2.45,
    sanctumGlow: 3.4,
    beamGlow: 2.85,
    sdGlow: 2.85,
    emberBoost: 1.7,
    starVis: 0.95,
    mistColor: new THREE.Color('#3b2022'),
    mistOpacity: 0.12,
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
    bgIntensity: 0.74,
    lavaIntensity: 1.55,
    sanctumGlow: 1.9,
    beamGlow: 2.1,
    sdGlow: 1.8,
    emberBoost: 1.2,
    starVis: 0.0,
    mistColor: new THREE.Color('#c99d49'),
    mistOpacity: 0.36,
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

/**
 * Loads shared 1K Poly Haven HDRIs + builds PMREM environment textures.
 * Only HDR/PMREM textures are cached (SceneManager never disposes them).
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
    background: hdrTex,
    environment: pmremRT.texture,
  };
  envCache.set(envKey, bundle);
  return bundle;
}

/**
 * Enhances Mustafar caldera basalt terrain with triplanar steep-cliff rock detail,
 * scorched ash strata, and pulsing glowing magma fissures along lava banks & faults.
 */
export function applyMustafarTerrainShader(material, { basaltMap, initialLavaIntensity = 1.28 }) {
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

         // Stratified volcanic ash/basalt horizontal layering on tall ridges
         float strata = sin(vMustafarPos.y * 0.72 + mNoise(vMustafarPos.xz * 0.09) * 3.2) * 0.5 + 0.5;
         diffuseColor.rgb *= mix(0.84, 1.14, strata * cliffSteep);

         // Glowing shoreline heat cracks & volcanic fault fissures
         float bankZone = (1.0 - smoothstep(0.2, 8.5, vMustafarPos.y)) * smoothstep(-3.0, 0.2, vMustafarPos.y);
         float fault = mNoise(vMustafarPos.xz * 0.16 + vec2(0.0, mNoise(vMustafarPos.xz * 0.06) * 2.2));
         float fissure = 1.0 - smoothstep(0.015, 0.095, abs(fault - 0.5));
         float pulse = 0.74 + 0.26 * sin(uTime * 2.2 + vMustafarPos.x * 0.22 - vMustafarPos.z * 0.18);
         float heatGlow = fissure * (bankZone * 1.15 + 0.18 * (1.0 - smoothstep(8.0, 48.0, vMustafarPos.y)));
         vec3 magmaGlow = mix(vec3(0.95, 0.18, 0.02), vec3(1.0, 0.68, 0.14), fissure) * heatGlow * uLavaIntensity * pulse;

         // Warm scorched lava bounce light on underside cliff ledges near the lake
         float underGlow = smoothstep(24.0, 1.0, vMustafarPos.y) * smoothstep(0.45, -0.35, vMustafarNorm.y);
         vec3 bounce = vec3(0.95, 0.26, 0.04) * underGlow * 0.26 * uLavaIntensity;

         diffuseColor.rgb += magmaGlow * 0.65 + bounce * 0.35;
         totalEmissiveRadiance += magmaGlow * 1.35 + bounce * 0.75;`,
      );
  };
  material.customProgramCacheKey = () => 'mustafar_terrain_v1';
  return uniforms;
}

/**
 * Adds scorched ash weathering, heat-vent glows, and lower magma underglow
 * to Fortress Vader's dark obsidian architectural armor.
 */
export function applyObsidianWeatheringShader(material, { initialLavaIntensity = 1.28 } = {}) {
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

         // Scorched heat-seam ember lines near Fortress cliff foundation & magma glow bounce
         float baseBand = (1.0 - smoothstep(42.0, 56.0, vObsWorldPos.y)) * smoothstep(14.0, 42.0, vObsWorldPos.y);
         float heatVent = smoothstep(0.84, 0.96, sin(vObsWorldPos.y * 1.65) * 0.5 + 0.5) *
                          smoothstep(0.55, 0.85, soot) * baseBand;
         float pulse = 0.78 + 0.22 * sin(uTime * 2.5 + vObsWorldPos.x * 0.3);

         float underGlow = (1.0 - smoothstep(12.0, 78.0, vObsWorldPos.y)) *
                           smoothstep(0.45, -0.45, vObsWorldNorm.y);
         vec3 emberBounce = vec3(0.92, 0.24, 0.05) * (underGlow * 0.28 + heatVent * 0.65 * pulse) * uLavaIntensity;
         totalEmissiveRadiance += emberBounce;`,
      );
  };
  material.customProgramCacheKey = () => 'mustafar_obsidian_v1';
  return uniforms;
}

/**
 * Custom GLSL Molten Lava Lake & Braided River material with animated convection currents,
 * fractured cooling black basalt crust plates, and terrain-edge (aGroundY) incandescent crusting.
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
        float heave = sin(wp.x * 0.08 + uTime * 0.65) * cos(wp.z * 0.09 - uTime * 0.55) * 0.12;
        wp.y += heave * smoothstep(0.15, 3.0, depth);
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

      float voronoiCrack(vec2 p) {
        vec2 n = floor(p);
        vec2 f = fract(p);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(lHash(n + g), lHash(n + g + vec2(37.0, 17.0)));
            o = 0.5 + 0.42 * sin(uTime * 0.25 + 6.2831 * o);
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

        // Flow advecting from NW waterfall / canyon toward SE refinery channel
        vec2 flowDir = vec2(0.75, 0.52);
        vec2 uv = vWorldPos.xz * 0.068 - flowDir * (uTime * 0.14);

        // Domain-warped convection currents
        vec2 warp = vec2(
          fbm(uv + vec2(uTime * 0.05, -uTime * 0.04)),
          fbm(uv + vec2(5.2, 1.3) - vec2(uTime * 0.04, uTime * 0.06))
        );
        float conv = fbm(uv * 1.45 + warp * 1.8);

        // Cooling fractured black basalt crust islands vs incandescent fissures
        float crustThreshold = mix(0.56, 0.38, smoothstep(0.2, 2.2, vDepth));
        float crackEdge = 0.0;
        #if ULTRA_LAVA
          float vCrack = voronoiCrack(vWorldPos.xz * 0.16 + warp * 0.9 - flowDir * (uTime * 0.08));
          crackEdge = 1.0 - smoothstep(0.02, 0.16, vCrack);
          conv = mix(conv, conv * 0.72 + crackEdge * 0.52, 0.55);
        #else
          float ridge = 1.0 - abs(lNoise(uv * 2.4 + warp) - 0.5) * 2.0;
          crackEdge = smoothstep(0.72, 0.96, ridge);
          conv = mix(conv, conv * 0.78 + crackEdge * 0.45, 0.45);
        #endif

        // Shoreline glowing thermal seam where magma meets volcanic rock
        float shoreGlow = (1.0 - smoothstep(0.08, 1.85, vDepth)) * smoothstep(0.01, 0.14, vDepth);
        float heat = clamp(conv * 1.25 - crustThreshold * 0.45 + shoreGlow * 0.55 + crackEdge * 0.35, 0.0, 1.0);

        // Temperature color ramp: charred crust -> crimson -> molten orange -> yellow-white
        vec3 colCrust = vec3(0.055, 0.028, 0.024);
        vec3 colCrimson = vec3(0.68, 0.07, 0.01);
        vec3 colOrange = vec3(1.0, 0.36, 0.03);
        vec3 colYellow = vec3(1.0, 0.84, 0.28);
        vec3 colWhite = vec3(1.0, 0.97, 0.78);

        vec3 col = mix(colCrust, colCrimson, smoothstep(0.18, 0.42, heat));
        col = mix(col, colOrange, smoothstep(0.40, 0.68, heat));
        col = mix(col, colYellow, smoothstep(0.66, 0.88, heat));
        col = mix(col, colWhite, smoothstep(0.86, 1.0, heat));

        // Emissive luminance boost for blazing magma fissures while keeping cooled crust dark
        float emissiveBoost = mix(0.85, uLavaIntensity, smoothstep(0.24, 0.75, heat));
        col *= emissiveBoost;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = smoothstep(0.01, 0.32, vDepth);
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
        // vUv.y = 1 at top cliff lip, 0 at plunge pool; scroll upward in UV so flow falls down
        float fallSpeed = uTime * 0.85;
        vec2 st1 = vec2(vUv.x * 6.5, vUv.y * 3.2 + fallSpeed);
        vec2 st2 = vec2(vUv.x * 13.0 + 1.4, vUv.y * 6.5 + fallSpeed * 1.45);
        float streak = wfNoise(st1) * 0.65 + wfNoise(st2) * 0.35;

        // Bright core stream down the middle, cooled slag edges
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

        // Energy grid arcs & vertical scanning pulses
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
