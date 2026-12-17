import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const DUNE_ATMOS_PRESETS = {
  sunny: {
    key: 'sunny',
    label: 'High Noon',
    envKey: 'dune_noon',
    sunDir: new THREE.Vector3(-0.55, 0.72, 0.42).normalize(),
    sunColor: new THREE.Color('#ffe8b6'),
    sunIntensity: 3.85,
    hemiSky: new THREE.Color('#f7d89c'),
    hemiGround: new THREE.Color('#80542c'),
    hemiIntensity: 1.25,
    fogColor: new THREE.Color('#deb98a'),
    fogDensity: 0.00082,
    envIntensity: 1.02,
    skyZenith: new THREE.Color('#2b6ba6'),
    skyMid: new THREE.Color('#8db4cc'),
    skyHorizon: new THREE.Color('#edd09c'),
    skySunGlow: new THREE.Color('#fff2cc'),
    skySunPower: 28.0,
    skyDustMix: 0.14,
    spiceShimmer: 0.95,
    sandRippleStrength: 1.0,
    stormDustOpacity: 0.14,
    stormSpeed: 0.55,
    troughMistColor: new THREE.Color('#e6c99b'),
    troughMistOpacity: 0.05,
    beaconEmissive: 0.25,
    torchEmissive: 0.20,
    starOpacity: 0.0,
    moonOpacity: 0.18,
  },
  dusk: {
    key: 'dusk',
    label: 'Coriolis Storm',
    envKey: 'dusk',
    sunDir: new THREE.Vector3(-0.75, 0.24, -0.62).normalize(),
    sunColor: new THREE.Color('#ff8e47'),
    sunIntensity: 2.95,
    hemiSky: new THREE.Color('#cf7346'),
    hemiGround: new THREE.Color('#4a2819'),
    hemiIntensity: 1.15,
    fogColor: new THREE.Color('#a45a30'),
    fogDensity: 0.00315,
    envIntensity: 0.84,
    skyZenith: new THREE.Color('#662d16'),
    skyMid: new THREE.Color('#b05728'),
    skyHorizon: new THREE.Color('#db7e3d'),
    skySunGlow: new THREE.Color('#ffb96b'),
    skySunPower: 14.0,
    skyDustMix: 0.72,
    spiceShimmer: 0.85,
    sandRippleStrength: 1.15,
    stormDustOpacity: 0.56,
    stormSpeed: 2.65,
    troughMistColor: new THREE.Color('#c76e3b'),
    troughMistOpacity: 0.24,
    beaconEmissive: 2.6,
    torchEmissive: 2.4,
    starOpacity: 0.0,
    moonOpacity: 0.24,
  },
  night: {
    key: 'night',
    label: 'Two Moons',
    envKey: 'night',
    sunDir: new THREE.Vector3(0.42, 0.56, -0.71).normalize(),
    sunColor: new THREE.Color('#94bdf5'),
    sunIntensity: 1.9,
    hemiSky: new THREE.Color('#3b548a'),
    hemiGround: new THREE.Color('#191522'),
    hemiIntensity: 0.98,
    fogColor: new THREE.Color('#0c1328'),
    fogDensity: 0.00138,
    envIntensity: 0.60,
    skyZenith: new THREE.Color('#030612'),
    skyMid: new THREE.Color('#0a122b'),
    skyHorizon: new THREE.Color('#192446'),
    skySunGlow: new THREE.Color('#6b95d8'),
    skySunPower: 36.0,
    skyDustMix: 0.08,
    spiceShimmer: 1.45,
    sandRippleStrength: 0.9,
    stormDustOpacity: 0.10,
    stormSpeed: 0.42,
    troughMistColor: new THREE.Color('#3f5585'),
    troughMistOpacity: 0.11,
    beaconEmissive: 3.8,
    torchEmissive: 4.0,
    starOpacity: 1.0,
    moonOpacity: 1.0,
  },
  mist: {
    key: 'mist',
    label: 'Pre-Dawn Mist',
    envKey: 'mist',
    sunDir: new THREE.Vector3(0.62, 0.28, 0.73).normalize(),
    sunColor: new THREE.Color('#d8d2e8'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#98a6c0'),
    hemiGround: new THREE.Color('#4a403a'),
    hemiIntensity: 1.18,
    fogColor: new THREE.Color('#948a98'),
    fogDensity: 0.00235,
    envIntensity: 0.82,
    skyZenith: new THREE.Color('#323b58'),
    skyMid: new THREE.Color('#6c6480'),
    skyHorizon: new THREE.Color('#cca18a'),
    skySunGlow: new THREE.Color('#f0c8a8'),
    skySunPower: 20.0,
    skyDustMix: 0.34,
    spiceShimmer: 0.7,
    sandRippleStrength: 0.95,
    stormDustOpacity: 0.15,
    stormSpeed: 0.36,
    troughMistColor: new THREE.Color('#b6b9cc'),
    troughMistOpacity: 0.36,
    beaconEmissive: 1.6,
    torchEmissive: 1.85,
    starOpacity: 0.32,
    moonOpacity: 0.58,
  },
};

const hdrLoader = new HDRLoader();
const envCache = new Map();

/**
 * Loads an atmosphere HDRI and builds its PMREM environment texture for scene.environment IBL.
 */
export async function loadDuneAtmosphereHDR(renderer, envKey = 'dune_noon') {
  if (envCache.has(envKey)) {
    return envCache.get(envKey);
  }
  let hdrTex;
  try {
    hdrTex = await hdrLoader.loadAsync(`./env/${envKey}_1k.hdr`);
  } catch {
    hdrTex = await hdrLoader.loadAsync('./env/got_sun_1k.hdr');
  }
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const pmremRT = pmrem.fromEquirectangular(hdrTex);
  pmrem.dispose();

  const bundle = {
    environment: pmremRT.texture,
  };
  envCache.set(envKey, bundle);
  return bundle;
}

/**
 * Injects wind-rippled sand micro-normals across dunes, triplanar sandstone strata
 * strictly on Shield Wall & Sietch rock zones, and smooth continuous Spice Melange shimmer.
 */
export function applyArrakisSandShader(
  material,
  { sandstoneMap, harvesterX = 74, harvesterZ = -18 } = {},
) {
  const uniforms = {
    uSandstoneMap: { value: sandstoneMap },
    uTime: { value: 0 },
    uSpiceShimmer: { value: 1.0 },
    uRippleStrength: { value: 1.0 },
    uHarvesterPos: { value: new THREE.Vector2(harvesterX, harvesterZ) },
  };
  material.userData.arrakisUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aRockMask;
         varying float vRockMask;
         varying vec3 vArrakisWorldPos;
         varying vec3 vArrakisWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vRockMask = aRockMask;
         vArrakisWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vArrakisWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uSandstoneMap;
         uniform float uTime;
         uniform float uSpiceShimmer;
         uniform float uRippleStrength;
         uniform vec2 uHarvesterPos;
         varying float vRockMask;
         varying vec3 vArrakisWorldPos;
         varying vec3 vArrakisWorldNorm;

         float dHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float dNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(dHash(i), dHash(i + vec2(1.0, 0.0)), u.x),
             mix(dHash(i + vec2(0.0, 1.0)), dHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec3 wNorm = normalize(vArrakisWorldNorm);
         // Restrict sandstone cliff coloring strictly to rock zones / Shield Wall / Sietch / high mesas
         float rockZone = clamp(max(vRockMask, smoothstep(31.5, 36.5, vArrakisWorldPos.y)), 0.0, 1.0);
         float cliffSteep = clamp(
           rockZone * smoothstep(0.84, 0.56, wNorm.y) +
           rockZone * smoothstep(34.0, 44.0, vArrakisWorldPos.y) * 0.68,
           0.0,
           1.0
         );
         float sandMask = (1.0 - rockZone * 0.92) * (1.0 - cliffSteep) * smoothstep(2.0, 6.0, vArrakisWorldPos.y);

         // Triplanar red sandstone strata on Shield Wall escarpments & Sietch Tabr mesa
         vec3 blendW = pow(abs(wNorm), vec3(4.0));
         blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
         vec3 rockX = texture2D(uSandstoneMap, vArrakisWorldPos.zy * 0.055).rgb;
         vec3 rockY = texture2D(uSandstoneMap, vArrakisWorldPos.xz * 0.055).rgb;
         vec3 rockZ = texture2D(uSandstoneMap, vArrakisWorldPos.xy * 0.055).rgb;
         vec3 triCliff = rockX * blendW.x + rockY * blendW.y + rockZ * blendW.z;

         float strataNoise = dNoise(vArrakisWorldPos.xz * 0.06);
         float strataBand = sin(vArrakisWorldPos.y * 0.92 + strataNoise * 3.5) * 0.5 + 0.5;
         vec3 strataTint = mix(vec3(0.68, 0.36, 0.24), vec3(1.12, 0.78, 0.54), strataBand);
         vec3 cliffCol = triCliff * strataTint * 1.16;

         // Wind-rippled sand albedo contrast across sweeping golden dunes
         vec2 windDir = normalize(vec2(0.72, 0.69));
         vec2 crossDir = vec2(-windDir.y, windDir.x);
         float rippleCoord = dot(vArrakisWorldPos.xz, windDir) * 2.55
                           + sin(dot(vArrakisWorldPos.xz, crossDir) * 0.42) * 1.55
                           + dNoise(vArrakisWorldPos.xz * 0.14) * 2.4;
         float rippleWave = sin(rippleCoord);
         float grainDetail = 0.92 + 0.16 * dNoise(vArrakisWorldPos.xz * 0.85);
         diffuseColor.rgb *= mix(1.0, grainDetail * (0.95 + 0.07 * rippleWave), sandMask);
         diffuseColor.rgb = mix(diffuseColor.rgb, cliffCol, cliffSteep * 0.92);

         // Smooth continuous dual-frequency Spice Melange shimmer gated strictly to sand (zero squares/cliffs)
         float harvProx = 1.0 - smoothstep(8.0, 58.0, length(vArrakisWorldPos.xz - uHarvesterPos));
         float troughMask = smoothstep(21.0, 7.0, vArrakisWorldPos.y) * sandMask;
         float veinNoise = smoothstep(0.56, 0.88, dNoise(vArrakisWorldPos.xz * 0.046));
         float spiceMask = clamp(max(harvProx * 0.85, troughMask * veinNoise * 0.70), 0.0, 1.0) * sandMask;

         float nA = dNoise(vArrakisWorldPos.xz * 1.35 + vec2(3.1, 7.4));
         float nB = dNoise(vArrakisWorldPos.xz * 2.95 - vec2(11.7, 4.9));
         float nC = dNoise(vArrakisWorldPos.xz * 4.6 + vec2(uTime * 0.08, -uTime * 0.06));
         float glint = pow(clamp(nA * nB * 1.85, 0.0, 1.0), 4.5) * (0.45 + 0.55 * sin(nC * 12.566 + uTime * 2.1));
         vec3 spiceHue = mix(vec3(0.92, 0.55, 0.20), vec3(0.68, 0.34, 0.86), smoothstep(0.35, 0.85, dNoise(vArrakisWorldPos.xz * 0.10)));

         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.82 + spiceHue * 0.30, spiceMask * 0.42);
         totalEmissiveRadiance += spiceHue * (glint * (0.14 + 0.65 * spiceMask) + spiceMask * 0.06) * sandMask * uSpiceShimmer;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           vec3 wN = normalize(vArrakisWorldNorm);
           float rZone = clamp(max(vRockMask, smoothstep(31.5, 36.5, vArrakisWorldPos.y)), 0.0, 1.0);
           float cSteep = clamp(rZone * smoothstep(0.84, 0.56, wN.y) + rZone * smoothstep(34.0, 44.0, vArrakisWorldPos.y) * 0.68, 0.0, 1.0);
           float sMask = (1.0 - rZone * 0.92) * (1.0 - cSteep) * smoothstep(2.0, 6.0, vArrakisWorldPos.y);
           vec2 wDir = normalize(vec2(0.72, 0.69));
           vec2 cDir = vec2(-wDir.y, wDir.x);
           float rCoord = dot(vArrakisWorldPos.xz, wDir) * 2.55
                        + sin(dot(vArrakisWorldPos.xz, cDir) * 0.42) * 1.55
                        + dNoise(vArrakisWorldPos.xz * 0.14) * 2.4;
           float rSlope = cos(rCoord) * 0.24 * sMask * uRippleStrength;
           float microSlope = cos(dot(vArrakisWorldPos.xz, wDir * 1.6 + cDir * 0.6) * 5.2) * 0.09 * sMask * uRippleStrength;
           vec3 worldPerturb = vec3(-(wDir.x * rSlope + cDir.x * microSlope), 0.0, -(wDir.y * rSlope + cDir.y * microSlope));
           normal = normalize(normal + mat3(viewMatrix) * worldPerturb);
         }`,
      );
  };
  material.customProgramCacheKey = () => 'arrakis_sand_triplanar_v2';
  return uniforms;
}

/**
 * Generates a freshly created cratered moon CanvasTexture (never cached across scene reloads).
 */
function createMoonTexture(baseHex, mareHex, cratersSeed) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  let s = cratersSeed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let i = 0; i < 24; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 14 + rand() * 34;
    const grad = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    grad.addColorStop(0, mareHex);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 3 + rand() * 9;
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.25)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the procedural Arrakis Desert Sky Dome ShaderMaterial, starfield (tier.starCount),
 * and dual moons Krelln & Arvon (eliminating any earthly mountains from HDR backgrounds).
 */
export function buildArrakisSky({ tier, atmoCfg }) {
  const group = new THREE.Group();

  // 1. Procedural Arrakis Sky Dome (BackSide sphere radius 680)
  const skyDomeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: atmoCfg.skyZenith.clone() },
      uMid: { value: atmoCfg.skyMid.clone() },
      uHorizon: { value: atmoCfg.skyHorizon.clone() },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunGlow: { value: atmoCfg.skySunGlow.clone() },
      uSunPower: { value: atmoCfg.skySunPower },
      uDustMix: { value: atmoCfg.skyDustMix },
    },
    vertexShader: /* glsl */ `
      varying vec3 vSkyDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vSkyDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlow;
      uniform float uSunPower;
      uniform float uDustMix;
      varying vec3 vSkyDir;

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

      void main() {
        vec3 d = normalize(vSkyDir);
        float elev = clamp(d.y, 0.0, 1.0);

        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.24, elev));
        sky = mix(sky, uZenith, smoothstep(0.18, 0.88, elev));

        // Atmospheric desert dust wisps & Coriolis storm bands near horizon
        float az = atan(d.z, d.x);
        vec2 bandUv = vec2(az * 2.4 + uTime * 0.014, elev * 8.0);
        float dustFbm = sNoise(bandUv) * 0.65 + sNoise(bandUv * 2.3 - vec2(uTime * 0.02, 0.0)) * 0.35;
        float horizonBand = (1.0 - smoothstep(0.02, 0.46, elev)) * uDustMix;
        sky = mix(sky, uHorizon * 1.08, horizonBand * dustFbm);

        // Desert solar / lunar atmospheric scattering halo
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, uSunPower) * 0.85 + pow(sunDot, 4.5) * 0.18;
        sky += uSunGlow * halo;

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(680, 36, 24), skyDomeMat);
  skyDome.renderOrder = -10;
  skyDome.matrixAutoUpdate = false;
  skyDome.updateMatrix();
  group.add(skyDome);

  // 2. Starfield scaled to tier.starCount (inside skyDome radius 680)
  const starCount = tier.starCount || 1200;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const c = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.06 + rand() * 0.94);
    const r = 510 + rand() * 90;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = rand();
    if (tint < 0.25) c.set('#b8d4ff');
    else if (tint < 0.55) c.set('#fff4dc');
    else c.set('#ffdcb0');
    const lum = 0.65 + rand() * 0.35;
    starCol[i * 3] = c.r * lum;
    starCol[i * 3 + 1] = c.g * lum;
    starCol[i * 3 + 2] = c.b * lum;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.3,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.matrixAutoUpdate = false;
  stars.updateMatrix();
  group.add(stars);

  // 3. Dual Moons of Arrakis: Krelln (larger ochre-ivory) & Arvon (smaller silver-blue)
  const krellnTex = createMoonTexture('#e8d9be', 'rgba(128, 108, 86, 0.38)', 701);
  const krellnMat = new THREE.MeshStandardMaterial({
    map: krellnTex,
    emissiveMap: krellnTex,
    emissive: new THREE.Color('#ffe8c4'),
    emissiveIntensity: 0.95,
    roughness: 0.92,
    transparent: true,
    opacity: 1.0,
    fog: false,
  });
  const krelln = new THREE.Mesh(new THREE.SphereGeometry(24, 24, 18), krellnMat);
  krelln.position.set(-195, 255, -350);
  krelln.matrixAutoUpdate = false;
  krelln.updateMatrix();
  group.add(krelln);

  const arvonTex = createMoonTexture('#cad8eb', 'rgba(72, 92, 128, 0.42)', 913);
  const arvonMat = new THREE.MeshStandardMaterial({
    map: arvonTex,
    emissiveMap: arvonTex,
    emissive: new THREE.Color('#b8d4ff'),
    emissiveIntensity: 0.85,
    roughness: 0.9,
    transparent: true,
    opacity: 1.0,
    fog: false,
  });
  const arvon = new THREE.Mesh(new THREE.SphereGeometry(13.5, 20, 14), arvonMat);
  arvon.position.set(-96, 205, -375);
  arvon.matrixAutoUpdate = false;
  arvon.updateMatrix();
  group.add(arvon);

  return {
    group,
    setAtmosphere(cfg) {
      skyDomeMat.uniforms.uZenith.value.copy(cfg.skyZenith);
      skyDomeMat.uniforms.uMid.value.copy(cfg.skyMid);
      skyDomeMat.uniforms.uHorizon.value.copy(cfg.skyHorizon);
      skyDomeMat.uniforms.uSunDir.value.copy(cfg.sunDir);
      skyDomeMat.uniforms.uSunGlow.value.copy(cfg.skySunGlow);
      skyDomeMat.uniforms.uSunPower.value = cfg.skySunPower;
      skyDomeMat.uniforms.uDustMix.value = cfg.skyDustMix;

      starMat.opacity = cfg.starOpacity;
      stars.visible = cfg.starOpacity > 0.01;
      krellnMat.opacity = cfg.moonOpacity;
      krellnMat.emissiveIntensity = 0.35 + cfg.moonOpacity * 0.75;
      krelln.visible = cfg.moonOpacity > 0.02;
      arvonMat.opacity = cfg.moonOpacity * 0.92;
      arvonMat.emissiveIntensity = 0.3 + cfg.moonOpacity * 0.65;
      arvon.visible = cfg.moonOpacity > 0.02;
    },
    update(elapsed) {
      skyDomeMat.uniforms.uTime.value = elapsed;
    },
  };
}

/**
 * Drifting Pre-Dawn Mist / Coriolis Dust ribbons hovering in dune troughs.
 */
export function createDesertMistMaterial(atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: atmoCfg.troughMistColor.clone() },
      uOpacity: { value: atmoCfg.troughMistOpacity },
      uSpeed: { value: atmoCfg.stormSpeed },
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
      uniform float uSpeed;
      varying vec2 vUv;

      float h2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float n2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x),
          mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float radial = smoothstep(0.5, 0.08, length(vUv - 0.5));
        vec2 drift = vec2(uTime * 0.03 * uSpeed, uTime * 0.025 * uSpeed);
        float fbm = n2(vUv * 4.5 + drift) * 0.65 + n2(vUv * 9.5 - drift * 1.4) * 0.35;
        float alpha = radial * smoothstep(0.24, 0.85, fbm) * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Perimeter boundary ward curtain warning pilots approaching the Arrakis flight limit.
 */
export function createDuneBoundaryMaterial() {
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
        float bands = smoothstep(0.90, 1.0, abs(sin(vWorldPos.y * 0.32 - uTime * 1.6)));
        float ribs = smoothstep(0.93, 1.0, abs(sin((vWorldPos.x + vWorldPos.z) * 0.22)));
        float shimmer = 0.24 + 0.76 * max(bands, ribs);
        float vFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        vec3 col = mix(vec3(0.95, 0.62, 0.22), vec3(0.45, 0.78, 1.0), bands);
        gl_FragColor = vec4(col, uProximity * 0.36 * shimmer * vFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
