import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const ATMOS_PRESETS = {
  sunny: {
    label: 'Sunny Day',
    zenith: new THREE.Color('#2a63a8'),
    horizon: new THREE.Color('#bdddf2'),
    sunGlow: new THREE.Color('#fff2d6'),
    sunDir: new THREE.Vector3(-0.62, 0.56, 0.55).normalize(),
    sunColor: new THREE.Color('#fff3dc'),
    sunIntensity: 3.4,
    hemiSky: new THREE.Color('#95c6f2'),
    hemiGround: new THREE.Color('#474d3a'),
    hemiIntensity: 1.25,
    fogColor: new THREE.Color('#b0cfe2'),
    fogDensity: 0.00095,
    windowEmissive: 0.0,
    envIntensity: 1.0,
    bgIntensity: 1.05,
    waterDeep: new THREE.Color('#092742'),
    waterShallow: new THREE.Color('#255d73'),
    mistColor: new THREE.Color('#dbe8f0'),
    mistOpacity: 0.08,
  },
  dusk: {
    label: 'Golden Dusk',
    zenith: new THREE.Color('#132245'),
    horizon: new THREE.Color('#cf7852'),
    sunGlow: new THREE.Color('#ffbf6e'),
    sunDir: new THREE.Vector3(-0.62, 0.22, -0.75).normalize(),
    sunColor: new THREE.Color('#ffbe78'),
    sunIntensity: 2.8,
    hemiSky: new THREE.Color('#7f8ec7'),
    hemiGround: new THREE.Color('#30352b'),
    hemiIntensity: 1.15,
    fogColor: new THREE.Color('#66515b'),
    fogDensity: 0.00145,
    windowEmissive: 2.2,
    envIntensity: 0.78,
    bgIntensity: 0.95,
    waterDeep: new THREE.Color('#0a1929'),
    waterShallow: new THREE.Color('#1d3a4c'),
    mistColor: new THREE.Color('#bfa19a'),
    mistOpacity: 0.18,
  },
  night: {
    label: 'Moonlit Night',
    zenith: new THREE.Color('#050b1c'),
    horizon: new THREE.Color('#16284a'),
    sunGlow: new THREE.Color('#a4c8ff'),
    sunDir: new THREE.Vector3(0.45, 0.42, -0.78).normalize(),
    sunColor: new THREE.Color('#a0c3ff'),
    sunIntensity: 1.75,
    hemiSky: new THREE.Color('#3b568a'),
    hemiGround: new THREE.Color('#181f28'),
    hemiIntensity: 0.9,
    fogColor: new THREE.Color('#0e1a30'),
    fogDensity: 0.00175,
    windowEmissive: 3.1,
    envIntensity: 0.55,
    bgIntensity: 0.85,
    waterDeep: new THREE.Color('#040c1a'),
    waterShallow: new THREE.Color('#11263d'),
    mistColor: new THREE.Color('#536e96'),
    mistOpacity: 0.14,
  },
  mist: {
    label: 'Highland Mist',
    zenith: new THREE.Color('#3c4f61'),
    horizon: new THREE.Color('#95a8b0'),
    sunGlow: new THREE.Color('#e3ebee'),
    sunDir: new THREE.Vector3(-0.35, 0.48, -0.8).normalize(),
    sunColor: new THREE.Color('#dce6ec'),
    sunIntensity: 2.1,
    hemiSky: new THREE.Color('#9db0bc'),
    hemiGround: new THREE.Color('#374034'),
    hemiIntensity: 1.25,
    fogColor: new THREE.Color('#8496a0'),
    fogDensity: 0.0029,
    windowEmissive: 1.8,
    envIntensity: 0.85,
    bgIntensity: 0.95,
    waterDeep: new THREE.Color('#10222e'),
    waterShallow: new THREE.Color('#2b4550'),
    mistColor: new THREE.Color('#c3d0d8'),
    mistOpacity: 0.32,
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

/**
 * Loads a Poly Haven 1K HDRI and builds a PMREM environment map + equirectangular
 * background texture, cached per atmosphere key for instant switching.
 */
export async function loadAtmosphereHDR(renderer, atmoKey = 'sunny') {
  if (envCache.has(atmoKey)) {
    return envCache.get(atmoKey);
  }
  const hdrTex = await hdrLoader.loadAsync(`./env/${atmoKey}_1k.hdr`);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const pmremRT = pmrem.fromEquirectangular(hdrTex);
  pmrem.dispose();

  const bundle = {
    background: hdrTex,
    environment: pmremRT.texture,
    dispose() {
      hdrTex.dispose();
      pmremRT.dispose();
    },
  };
  envCache.set(atmoKey, bundle);
  return bundle;
}

/**
 * Enhances stone/slate PBR materials with world-space macro weathering,
 * damp moss staining near cliff bases, and crevice grime so walls never
 * look like clean repeating wallpaper.
 */
export function applyStoneWeatheringShader(material, { baseMossY = 27.5, mossAmount = 0.42 } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBaseMossY = { value: baseMossY };
    shader.uniforms.uMossAmount = { value: mossAmount };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWeatherWorldPos;
         varying vec3 vWeatherWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpWeather = modelMatrix * vec4(transformed, 1.0);
         vWeatherWorldPos = wpWeather.xyz;
         vWeatherWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uBaseMossY;
         uniform float uMossAmount;
         varying vec3 vWeatherWorldPos;
         varying vec3 vWeatherWorldNorm;

         float wNoise(vec3 p) {
           return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
         }
         float wSmooth(vec3 p) {
           vec3 i = floor(p);
           vec3 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           float a = mix(mix(wNoise(i), wNoise(i + vec3(1,0,0)), f.x),
                         mix(wNoise(i + vec3(0,1,0)), wNoise(i + vec3(1,1,0)), f.x), f.y);
           float b = mix(mix(wNoise(i + vec3(0,0,1)), wNoise(i + vec3(1,0,1)), f.x),
                         mix(wNoise(i + vec3(0,1,1)), wNoise(i + vec3(1,1,1)), f.x), f.y);
           return mix(a, b, f.z);
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float macro = wSmooth(vWeatherWorldPos * 0.09) * 0.65 + wSmooth(vWeatherWorldPos * 0.27) * 0.35;
         // Subtle soot/grime variation across stonework
         diffuseColor.rgb *= mix(0.76, 1.12, macro);

         // Vertical water-streak weathering below parapets & ledges
         float streak = wSmooth(vec3(vWeatherWorldPos.x * 0.65, vWeatherWorldPos.y * 0.08, vWeatherWorldPos.z * 0.65));
         diffuseColor.rgb *= mix(0.84, 1.02, streak);

         // Damp moss & lichen staining near cliff base & water
         float dampBand = 1.0 - smoothstep(uBaseMossY - 5.0, uBaseMossY + 3.2, vWeatherWorldPos.y);
         float mossPatch = smoothstep(0.42, 0.76, macro) * dampBand * uMossAmount;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.21, 0.11), mossPatch);

         // Subtle darkening on underside overhangs
         float underside = smoothstep(0.0, -0.7, vWeatherWorldNorm.y);
         diffuseColor.rgb *= 1.0 - underside * 0.25;`,
      );
  };
  material.customProgramCacheKey = () => `weather_${baseMossY}_${mossAmount}`;
}

export function createWaterMaterial(quality = 'ultra', atmoKey = 'sunny') {
  const cfg = ATMOS_PRESETS[atmoKey] || ATMOS_PRESETS.sunny;
  const isUltra = quality === 'ultra';

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: cfg.sunDir.clone() },
      uSunColor: { value: cfg.sunColor.clone() },
      uSkyZenith: { value: cfg.zenith.clone() },
      uSkyHorizon: { value: cfg.horizon.clone() },
      uDeepColor: { value: cfg.waterDeep.clone() },
      uShallowColor: { value: cfg.waterShallow.clone() },
      uFogColor: { value: cfg.fogColor.clone() },
      uFogDensity: { value: cfg.fogDensity },
      uCastleGlowStrength: { value: cfg.windowEmissive * 0.28 },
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
        float w1 = sin(worldPos.x * 0.073 + worldPos.z * 0.051 + uTime * 1.05);
        float w2 = cos(worldPos.x * -0.044 + worldPos.z * 0.089 - uTime * 0.85);
        float swell = (w1 + w2) * 0.032 * smoothstep(0.0, 2.0, depth);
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
      uniform float uCastleGlowStrength;

      varying vec3 vWorldPos;
      varying float vDist;
      varying float vDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float waveHeight(vec2 p, float t) {
        vec2 p1 = mat2(0.866, 0.500, -0.500, 0.866) * p;
        vec2 p2 = mat2(-0.540, 0.841, -0.841, -0.540) * p;
        vec2 w = p + vec2(vNoise(p1 * 0.14 + t * 0.07), vNoise(p2 * 0.17 - t * 0.06)) * 1.35;
        vec2 w1 = mat2(0.866, 0.500, -0.500, 0.866) * w;
        vec2 w2 = mat2(-0.540, 0.841, -0.841, -0.540) * w;
        float h = 0.0;
        h += (vNoise(w1 * 0.46 + vec2(t * 0.24, -t * 0.17)) - 0.5) * 0.46;
        h += (vNoise(w2 * 1.33 + vec2(-t * 0.31, t * 0.23)) - 0.5) * 0.30;
        #if ULTRA_WATER
          vec2 p3 = mat2(0.326, -0.946, 0.946, 0.326) * p;
          vec2 p4 = mat2(0.951, -0.309, 0.309, 0.951) * p;
          h += (vNoise(p3 * 3.55 + vec2(t * 0.46, t * 0.19)) - 0.5) * 0.16;
          h += (vNoise(p4 * 7.80 - vec2(t * 0.62, -t * 0.35)) - 0.5) * 0.08;
        #endif
        return h;
      }

      void main() {
        if (vDepth <= 0.01) discard;

        vec2 p = vWorldPos.xz;
        float eps = 0.12;
        float hC = waveHeight(p, uTime);
        float hX = waveHeight(p + vec2(eps, 0.0), uTime);
        float hZ = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 normal = normalize(vec3((hC - hX) * 0.95, 1.0, (hC - hZ) * 0.95));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.5);
        fresnel = clamp(0.06 + fresnel * 0.88, 0.0, 0.94);

        vec3 reflDir = reflect(-viewDir, normal);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.65, 0.0, 1.0));
        float cliffShade = mix(0.45, 1.0, smoothstep(0.25, 14.0, vDepth));

        // Realistic shallow-to-deep absorption tinted subtly by shoreline shade
        float depthFactor = smoothstep(0.1, 4.5, vDepth);
        vec3 waterCol = mix(uShallowColor * vec3(0.72, 0.80, 0.75), uDeepColor, depthFactor);
        vec3 col = mix(waterCol, skyRefl * cliffShade, fresnel);

        // Sun / Moon specular glints
        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(dot(normal, halfVec), 0.0), ULTRA_WATER == 1 ? 260.0 : 110.0);
        col += uSunColor * spec * 2.1;

        // Animated shoreline wave foam along shallow edges
        float shoreBand = 1.0 - smoothstep(0.05, 1.85, vDepth);
        float foamWave = smoothstep(0.05, 0.55, sin(vDepth * 8.0 - uTime * 2.4 + hC * 3.0) * 0.5 + 0.5);
        col = mix(col, vec3(0.90, 0.94, 0.96), shoreBand * foamWave * 0.72);

        #if ULTRA_WATER
          if (uCastleGlowStrength > 0.02) {
            float castleBand = exp(-pow((vWorldPos.x + 4.0) / 48.0, 2.0)) *
                               smoothstep(16.0, 56.0, vWorldPos.z) *
                               (1.0 - smoothstep(56.0, 160.0, vWorldPos.z));
            float nGlint = vNoise(mat2(0.8, 0.6, -0.6, 0.8) * p * 1.8 + vec2(uTime * 0.42, -uTime * 0.28));
            float shimmer = pow(clamp(nGlint * 0.7 + (hC + 0.45) * 0.5 - abs(normal.x) * 0.9, 0.0, 1.0), 3.0);
            col += vec3(1.0, 0.66, 0.28) * castleBand * (0.14 + 0.68 * shimmer) * uCastleGlowStrength;
          }
        #endif

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Feather alpha right at shoreline so water never forms a sharp polygon seam
        float alpha = smoothstep(0.02, 0.45, vDepth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createMistMaterial(atmoKey = 'sunny') {
  const cfg = ATMOS_PRESETS[atmoKey] || ATMOS_PRESETS.sunny;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: cfg.mistColor.clone() },
      uOpacity: { value: cfg.mistOpacity },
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
        vec2 uv = vUv;
        float radial = smoothstep(0.5, 0.08, length(uv - 0.5));
        float n = noise(uv * 4.5 + vec2(uTime * 0.035, -uTime * 0.018)) * 0.65 +
                  noise(uv * 9.0 - vec2(uTime * 0.05, uTime * 0.02)) * 0.35;
        float alpha = radial * smoothstep(0.28, 0.85, n) * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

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
        float gridX = smoothstep(0.94, 1.0, abs(sin(vWorldPos.x * 0.25 + vWorldPos.z * 0.25)));
        float gridY = smoothstep(0.92, 1.0, abs(sin(vWorldPos.y * 0.35 - uTime * 1.4)));
        float shimmer = 0.22 + 0.78 * max(gridX, gridY);
        float verticalFade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        vec3 col = mix(vec3(0.45, 0.75, 1.0), vec3(1.0, 0.76, 0.32), shimmer);
        gl_FragColor = vec4(col, uProximity * 0.38 * shimmer * verticalFade);
      }
    `,
  });
}
