import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  ATMOS_PRESETS,
  loadAtmosphereHDR,
  createWaterMaterial,
  createBoundaryWardMaterial,
} from './shaders.js';
import { loadHogwartsTerrain } from './terrain.js';
import { buildHogwartsCastle } from './castle.js';
import { buildHogwartsGrounds } from './grounds.js';
import { buildHogwartsCreatures } from './creatures.js';
import { applyCsmToHierarchy } from '../../ultra/csmHelper.js';

function loadTexture(loader, url, { srgb = false, repeatX = 1, repeatY = 1, anisotropy = 4 } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = anisotropy;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

function createReflectiveLakeMaterial(reflector, atmoCfg) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uReflectTex: { value: reflector.getRenderTarget().texture },
      uTextureMatrix: { value: reflector.material.uniforms.textureMatrix.value },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunColor: { value: atmoCfg.sunColor.clone() },
      uSkyZenith: { value: atmoCfg.zenith.clone() },
      uSkyHorizon: { value: atmoCfg.horizon.clone() },
      uDeepColor: { value: atmoCfg.waterDeep.clone() },
      uShallowColor: { value: atmoCfg.waterShallow.clone() },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
      uCastleGlowStrength: { value: atmoCfg.windowEmissive * 0.28 },
    },
    vertexShader: /* glsl */ `
      attribute float aGroundY;
      uniform float uTime;
      uniform mat4 uTextureMatrix;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying vec4 vReflectUv;

      void main() {
        vec3 p = position;
        float depth = max(0.0, 0.0 - aGroundY);
        float damp = smoothstep(0.0, 2.2, depth);
        float sw1 = sin(p.x * 0.31 + p.y * 0.22 + uTime * 1.15);
        float sw2 = cos(p.x * -0.24 + p.y * 0.41 - uTime * 0.92);
        p.z += (sw1 * 0.032 + sw2 * 0.026) * damp;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vDepth = depth;
        vReflectUv = uTextureMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uReflectTex;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying vec4 vReflectUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
                   mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float waveField(vec2 p, float t, out float midOut, out float swellOut) {
        vec2 p1 = mat2(0.866, 0.500, -0.500, 0.866) * p;
        vec2 p2 = mat2(-0.540, 0.841, -0.841, -0.540) * p;
        vec2 w = p + vec2(vNoise(p1 * 0.14 + t * 0.06), vNoise(p2 * 0.17 - t * 0.05)) * 1.25;
        vec2 w1 = mat2(0.866, 0.500, -0.500, 0.866) * w;
        vec2 w2 = mat2(-0.540, 0.841, -0.841, -0.540) * w;
        vec2 p3 = mat2(0.326, -0.946, 0.946, 0.326) * p;
        vec2 p4 = mat2(0.951, -0.309, 0.309, 0.951) * p;
        swellOut = vNoise(w1 * 0.56 + vec2(t * 0.24, -t * 0.18));
        midOut = vNoise(w2 * 1.68 + vec2(-t * 0.33, t * 0.22));
        float f3 = vNoise(p3 * 4.35 + vec2(t * 0.48, t * 0.16));
        float f4 = vNoise(p4 * 9.20 - vec2(t * 0.62, -t * 0.32));
        return swellOut * 0.44 + midOut * 0.28 + f3 * 0.18 + f4 * 0.10;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float midN, swellN, tmpA, tmpB;
        float hC = waveField(p, uTime, midN, swellN);
        float eps = 0.11;
        float hX = waveField(p + vec2(eps, 0.0), uTime, tmpA, tmpB);
        float hZ = waveField(p + vec2(0.0, eps), uTime, tmpA, tmpB);
        vec3 N = normalize(vec3((hC - hX) * 1.35, 1.0, (hC - hZ) * 1.35));
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec4 projUv = vReflectUv;
        projUv.xy += N.xz * projUv.w * 0.075;
        vec3 refl = texture2DProj(uReflectTex, projUv).rgb;

        float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 3.8);
        float beer = 1.0 - exp(-vDepth * 0.58);
        vec3 bedTint = vec3(0.16, 0.18, 0.15);
        vec3 waterBody = mix(mix(bedTint, uShallowColor, 0.68), uDeepColor, beer);

        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 210.0) * 2.2;

        float shoreDist = vDepth;
        float foamBand = (1.0 - smoothstep(0.02, 0.55, shoreDist)) * (0.45 + 0.55 * midN);
        float rippleFoam = smoothstep(0.55, 0.8, sin(shoreDist * 9.0 - uTime * 2.2 + swellN * 4.0) * 0.5 + 0.5) *
                           (1.0 - smoothstep(0.05, 1.35, shoreDist)) * 0.32;
        float foam = clamp(foamBand + rippleFoam, 0.0, 1.0);

        vec3 col = mix(waterBody, refl, clamp(fresnel * 1.08, 0.16, 0.92)) + uSunColor * spec;
        col = mix(col, vec3(0.84, 0.89, 0.92), foam * 0.52);

        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export async function createScene({ scene, camera, renderer, tier, atmosphere }) {
  const isUltra = tier?.id === 'pcUltra';
  const isLaptop = tier?.id === 'laptop';
  const anisotropy = isUltra ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : isLaptop ? Math.min(6, renderer.capabilities.getMaxAnisotropy()) : 2;
  const texLoader = new THREE.TextureLoader();

  const [
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    slateAlbedo,
    slateNormal,
    slateRoughness,
    windowAlbedo,
    windowEmissive,
    cobbleAlbedo,
    cobbleNormal,
    cobbleRoughness,
    terrainAlbedo,
    terrainNormal,
    terrainRoughness,
    cliffAlbedo,
    cliffNormal,
    cliffRoughness,
    barkAlbedo,
    barkNormal,
    barkRoughness,
    pineTreeCard,
    grassTuft,
    willowBranch,
    dragonWing,
  ] = await Promise.all([
    loadTexture(texLoader, './textures/stone_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/stone_normal.jpg'),
    loadTexture(texLoader, './textures/stone_roughness.jpg'),
    loadTexture(texLoader, './textures/slate_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/slate_normal.jpg'),
    loadTexture(texLoader, './textures/slate_roughness.jpg'),
    loadTexture(texLoader, './textures/window_albedo.png', { srgb: true }),
    loadTexture(texLoader, './textures/window_emissive.png', { srgb: true }),
    loadTexture(texLoader, './textures/cobble_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/cobble_normal.jpg'),
    loadTexture(texLoader, './textures/cobble_roughness.jpg'),
    loadTexture(texLoader, './textures/terrain_albedo.jpg', { srgb: true, repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/terrain_normal.jpg', { repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/terrain_roughness.jpg', { repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/cliff_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/cliff_normal.jpg'),
    loadTexture(texLoader, './textures/cliff_roughness.jpg'),
    loadTexture(texLoader, './textures/bark_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/bark_normal.jpg'),
    loadTexture(texLoader, './textures/bark_roughness.jpg'),
    loadTexture(texLoader, './textures/pine_tree_card.png', { srgb: true, anisotropy }),
    loadTexture(texLoader, './textures/grass_tuft.png', { srgb: true, anisotropy }),
    loadTexture(texLoader, './textures/willow_branch.png', { srgb: true, anisotropy }),
    loadTexture(texLoader, './textures/dragon_wing.png', { srgb: true, anisotropy }),
  ]);

  let stoneHeight = null;
  let slateHeight = null;
  let ultraTerrNormal = null;
  let ultraTerrCavity = null;
  let pineBranchAlbedo = null;
  let pineBranchNormal = null;
  if (isUltra) {
    [
      stoneHeight,
      slateHeight,
      ultraTerrNormal,
      ultraTerrCavity,
      pineBranchAlbedo,
      pineBranchNormal,
    ] = await Promise.all([
      loadTexture(texLoader, './textures/ultra/stone_height.png', { anisotropy }),
      loadTexture(texLoader, './textures/ultra/slate_height.png', { anisotropy }),
      loadTexture(texLoader, './data/ultra/hogwarts_terrain_normal.png', { anisotropy }),
      loadTexture(texLoader, './data/ultra/hogwarts_terrain_cavity.png', { anisotropy }),
      loadTexture(texLoader, './textures/ultra/pine_branch_albedo.png', { srgb: true, anisotropy }),
      loadTexture(texLoader, './textures/ultra/pine_branch_normal.png', { anisotropy }),
    ]);
    ultraTerrNormal.wrapS = ultraTerrNormal.wrapT = THREE.ClampToEdgeWrapping;
    ultraTerrCavity.wrapS = ultraTerrCavity.wrapT = THREE.ClampToEdgeWrapping;
    pineBranchAlbedo.wrapS = pineBranchAlbedo.wrapT = THREE.ClampToEdgeWrapping;
    pineBranchNormal.wrapS = pineBranchNormal.wrapT = THREE.ClampToEdgeWrapping;
  } else if (isLaptop) {
    [
      ultraTerrNormal,
      ultraTerrCavity,
      pineBranchAlbedo,
      pineBranchNormal,
    ] = await Promise.all([
      loadTexture(texLoader, './data/ultra/hogwarts_terrain_normal.png', { anisotropy }),
      loadTexture(texLoader, './data/ultra/hogwarts_terrain_cavity.png', { anisotropy }),
      loadTexture(texLoader, './textures/ultra/pine_branch_albedo.png', { srgb: true, anisotropy }),
      loadTexture(texLoader, './textures/ultra/pine_branch_normal.png', { anisotropy }),
    ]);
    ultraTerrNormal.wrapS = ultraTerrNormal.wrapT = THREE.ClampToEdgeWrapping;
    ultraTerrCavity.wrapS = ultraTerrCavity.wrapT = THREE.ClampToEdgeWrapping;
    pineBranchAlbedo.wrapS = pineBranchAlbedo.wrapT = THREE.ClampToEdgeWrapping;
    pineBranchNormal.wrapS = pineBranchNormal.wrapT = THREE.ClampToEdgeWrapping;
  }

  for (const card of [pineTreeCard, grassTuft, willowBranch, dragonWing]) {
    card.wrapS = THREE.ClampToEdgeWrapping;
    card.wrapT = THREE.ClampToEdgeWrapping;
  }

  const textures = {
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    stoneHeight,
    slateAlbedo,
    slateNormal,
    slateRoughness,
    slateHeight,
    windowAlbedo,
    windowEmissive,
    cobbleAlbedo,
    cobbleNormal,
    cobbleRoughness,
    terrainAlbedo,
    terrainNormal,
    terrainRoughness,
    ultraTerrNormal,
    ultraTerrCavity,
    cliffAlbedo,
    cliffNormal,
    cliffRoughness,
    barkAlbedo,
    barkNormal,
    barkRoughness,
    pineTreeCard,
    pineBranchAlbedo,
    pineBranchNormal,
    grassTuft,
    willowBranch,
    dragonWing,
  };

  const atmoKey = ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = ATMOS_PRESETS[atmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const initialHDR = await loadAtmosphereHDR(renderer, atmoKey);
  scene.background = initialHDR.background;
  scene.backgroundIntensity = atmoCfg.bgIntensity;
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // 1. Lighting: 3-Cascade CSM on PC Ultra vs Single tight DirectionalLight on Laptop/Mobile
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  let csm = null;
  let sunLight = null;
  if (isUltra) {
    csm = new CSM({
      maxFar: 320,
      cascades: tier.csmCascades || 3,
      mode: 'practical',
      parent: scene,
      shadowMapSize: tier.shadowMapSize,
      lightDirection: atmoCfg.sunDir.clone().negate().normalize(),
      lightIntensity: atmoCfg.sunIntensity * 0.85,
      camera,
    });
    csm.fade = true;
    for (const l of csm.lights) {
      l.color.copy(atmoCfg.sunColor);
      l.shadow.normalBias = 0.028;
      l.shadow.bias = -0.0002;
    }
  } else {
    sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
    sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(220);
    sunLight.target.position.set(-10, 18, -10);
    sunLight.castShadow = tier.shadows;
    sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
    sunLight.shadow.camera.left = -132;
    sunLight.shadow.camera.right = 132;
    sunLight.shadow.camera.top = 128;
    sunLight.shadow.camera.bottom = -128;
    sunLight.shadow.camera.near = 40;
    sunLight.shadow.camera.far = 390;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(sunLight.target, sunLight);
  }

  // 2. Terrain Heightmap + Triplanar Cliffs + Fractured Granite / cliff_outcrop
  const terrain = await loadHogwartsTerrain(textures, tier);
  scene.add(terrain.mesh);

  // 3. Depth-Aware Black Lake Water Plane (Planar Reflector on PC Ultra)
  const waterSegs = isUltra ? 140 : 120;
  let waterGeo;
  let reflector = null;
  let waterMat;
  let waterMesh;

  if (isUltra) {
    waterGeo = new THREE.PlaneGeometry(740, 740, waterSegs, waterSegs);
    const wPos = waterGeo.attributes.position;
    const groundYAttr = new Float32Array(wPos.count);
    for (let i = 0; i < wPos.count; i++) {
      // Local XY rotated -90 deg X maps (lx, ly, 0) -> (lx, 0, -ly)
      groundYAttr[i] = terrain.sampleHeight(wPos.getX(i), -wPos.getY(i));
    }
    waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(groundYAttr, 1));

    reflector = new Reflector(new THREE.PlaneGeometry(740, 740), {
      clipBias: 0.003,
      textureWidth: Math.floor(window.innerWidth * 0.42),
      textureHeight: Math.floor(window.innerHeight * 0.42),
      color: 0xffffff,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = terrain.meta.waterLevel;
    reflector.updateMatrixWorld(true);

    waterMat = createReflectiveLakeMaterial(reflector, atmoCfg);
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = terrain.meta.waterLevel;
    waterMesh.matrixAutoUpdate = false;
    waterMesh.updateMatrix();
    waterMesh.onBeforeRender = (rend, scn, cam) => {
      if (!reflector) return;
      waterMesh.visible = false;
      reflector.onBeforeRender(rend, scn, cam);
      waterMesh.visible = true;
    };
    scene.add(waterMesh);
  } else {
    waterGeo = new THREE.PlaneGeometry(740, 740, waterSegs, waterSegs);
    waterGeo.rotateX(-Math.PI / 2);
    const wPos = waterGeo.attributes.position;
    const groundYAttr = new Float32Array(wPos.count);
    for (let i = 0; i < wPos.count; i++) {
      groundYAttr[i] = terrain.sampleHeight(wPos.getX(i), wPos.getZ(i));
    }
    waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(groundYAttr, 1));

    waterMat = createWaterMaterial(tier.waterQuality, atmoKey);
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = terrain.meta.waterLevel;
    waterMesh.matrixAutoUpdate = false;
    waterMesh.updateMatrix();
    scene.add(waterMesh);
  }

  // 4. Hogwarts Castle, High-Density Grounds & Forward-Facing Creatures
  const castle = buildHogwartsCastle({
    textures,
    sampleHeight: terrain.sampleHeight,
    tier,
  });
  castle.setAtmosphere(atmoCfg);
  scene.add(castle.group);

  const grounds = buildHogwartsGrounds({
    textures,
    sampleHeight: terrain.sampleHeight,
    tier,
    atmoKey,
    renderer,
  });
  grounds.setAtmosphere(atmoCfg);
  scene.add(grounds.group);

  const creatures = await buildHogwartsCreatures({
    textures,
    sampleHeight: terrain.sampleHeight,
    treePositions: grounds.treePositions,
  });
  scene.add(creatures.group);

  if (csm) {
    applyCsmToHierarchy(csm, terrain.mesh);
    applyCsmToHierarchy(csm, castle.group);
    applyCsmToHierarchy(csm, grounds.group);
    applyCsmToHierarchy(csm, creatures.group);
  }

  // 5. Protective Perimeter Boundary Ward Cylinder
  const boundaryRadius = 245;
  const wardMat = createBoundaryWardMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 195, 64, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 88;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  const viewpoints = [
    {
      id: 'overview',
      label: 'Lake Overview',
      position: new THREE.Vector3(-42, 46, 134),
      target: new THREE.Vector3(6, 26, -6),
    },
    {
      id: 'great-hall',
      label: 'Great Hall',
      position: new THREE.Vector3(-48, 42, 34),
      target: new THREE.Vector3(-16, 35, 0),
    },
    {
      id: 'viaduct',
      label: 'Viaduct & Clock Tower',
      position: new THREE.Vector3(24, 52, 78),
      target: new THREE.Vector3(24, 34, 12),
    },
    {
      id: 'staircase',
      label: 'Grand Staircase',
      position: new THREE.Vector3(-58, 76, 14),
      target: new THREE.Vector3(-12, 52, -18),
    },
    {
      id: 'astronomy',
      label: 'Astronomy Tower',
      position: new THREE.Vector3(48, 86, -4),
      target: new THREE.Vector3(8, 64, -34),
    },
    {
      id: 'boathouse',
      label: 'Boathouse Cove',
      position: new THREE.Vector3(-46, 16, 84),
      target: new THREE.Vector3(-22, 6, 48),
    },
    {
      id: 'quidditch',
      label: 'Quidditch Match',
      position: new THREE.Vector3(-90, 40, -16),
      target: new THREE.Vector3(-142, 20, -62),
    },
    {
      id: 'greenhouses',
      label: 'Greenhouses',
      position: new THREE.Vector3(62, 34, -32),
      target: new THREE.Vector3(85, 21, -12),
    },
    {
      id: 'hagrid',
      label: "Hagrid's Hut",
      position: new THREE.Vector3(82, 26, 66),
      target: new THREE.Vector3(103, 16, 49),
    },
    {
      id: 'spiders',
      label: 'Forbidden Spiders',
      position: new THREE.Vector3(114, 24, 64),
      target: new THREE.Vector3(134, 15, 48),
    },
  ];

  let currentAtmo = atmoKey;
  let atmoToken = 0;

  async function applyAtmosphere(nextKey) {
    currentAtmo = ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = ATMOS_PRESETS[currentAtmo];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    if (csm) {
      csm.lightDirection.copy(cfg.sunDir).negate().normalize();
      for (const l of csm.lights) {
        l.color.copy(cfg.sunColor);
        l.intensity = cfg.sunIntensity * 0.85;
      }
    } else if (sunLight) {
      sunLight.color.copy(cfg.sunColor);
      sunLight.intensity = cfg.sunIntensity;
      sunLight.position.copy(cfg.sunDir).multiplyScalar(220);
    }

    waterMat.uniforms.uSunDir.value.copy(cfg.sunDir);
    waterMat.uniforms.uSunColor.value.copy(cfg.sunColor);
    waterMat.uniforms.uSkyZenith.value.copy(cfg.zenith);
    waterMat.uniforms.uSkyHorizon.value.copy(cfg.horizon);
    waterMat.uniforms.uDeepColor.value.copy(cfg.waterDeep);
    waterMat.uniforms.uShallowColor.value.copy(cfg.waterShallow);
    waterMat.uniforms.uFogColor.value.copy(cfg.fogColor);
    waterMat.uniforms.uFogDensity.value = cfg.fogDensity;
    waterMat.uniforms.uCastleGlowStrength.value = cfg.windowEmissive * 0.28;

    castle.setAtmosphere(cfg);
    grounds.setAtmosphere(cfg);

    const hdr = await loadAtmosphereHDR(renderer, currentAtmo);
    if (token !== atmoToken) return;
    scene.background = hdr.background;
    scene.backgroundIntensity = cfg.bgIntensity;
    scene.environment = hdr.environment;
    scene.environmentIntensity = cfg.envIntensity;
  }

  return {
    initialView: viewpoints[0],
    viewpoints,
    aoRadius: 1.5,
    getGodrayLight() {
      if (csm && csm.lights.length > 0) return csm.lights[csm.lights.length - 1];
      return sunLight;
    },
    bounds: {
      centerX: 0,
      centerZ: 0,
      maxRadius: boundaryRadius,
      minY: 5.0,
      maxY: 168.0,
      groundClearance: 4.5,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      if (sunLight) sunLight.castShadow = nextTier.shadows;
      if (!isUltra) {
        const nextWater = createWaterMaterial(nextTier.waterQuality, currentAtmo);
        waterMat.dispose();
        waterMat = nextWater;
        waterMesh.material = waterMat;
      }
      grounds.setQuality(nextTier);
    },
    resize(w, h) {
      if (reflector) {
        reflector.getRenderTarget().setSize(Math.floor(w * 0.42), Math.floor(h * 0.42));
      }
      csm?.updateFrustums();
    },
    setAtmosphere(nextKey) {
      applyAtmosphere(nextKey);
    },
    update(dt, elapsed, camera) {
      waterMat.uniforms.uTime.value = elapsed;
      wardMat.uniforms.uTime.value = elapsed;

      const distXZ = Math.hypot(camera.position.x, camera.position.z);
      const prox = THREE.MathUtils.clamp((distXZ - boundaryRadius * 0.88) / (boundaryRadius * 0.12), 0, 1);
      wardMat.uniforms.uProximity.value = prox;

      csm?.update();
      castle.update(dt, elapsed);
      grounds.update(dt, elapsed);
      creatures.update(dt, elapsed);
    },
    dispose() {
      grounds.dispose?.();
      if (reflector) {
        reflector.dispose();
        reflector = null;
      }
      if (csm) {
        csm.dispose();
        for (const l of csm.lights) {
          if (l.target) scene.remove(l.target);
          scene.remove(l);
        }
        csm = null;
      }
    },
  };
}
