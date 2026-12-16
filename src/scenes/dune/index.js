import * as THREE from 'three';
import {
  DUNE_ATMOS_PRESETS,
  loadDuneAtmosphereHDR,
  buildArrakisSky,
  createDuneBoundaryMaterial,
} from './shaders.js';
import { loadArrakisTerrain } from './terrain.js';
import { buildArrakisLandmarks } from './landmarks.js';
import { buildArrakisCreatures } from './creatures.js';

function loadTex(loader, url, { srgb = false, repeatX = 1, repeatY = 1 } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = 4;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

export async function createScene({ scene, renderer, tier, atmosphere }) {
  const texLoader = new THREE.TextureLoader();

  const [
    sandAlbedo,
    sandNormal,
    sandRoughness,
    sandstoneAlbedo,
    sandstoneNormal,
    sandstoneRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
    ornithopterWing,
    desertScrub,
  ] = await Promise.all([
    loadTex(texLoader, './textures/dune/sand_albedo.jpg', { srgb: true, repeatX: 38, repeatY: 38 }),
    loadTex(texLoader, './textures/dune/sand_normal.jpg', { repeatX: 38, repeatY: 38 }),
    loadTex(texLoader, './textures/dune/sand_roughness.jpg', { repeatX: 38, repeatY: 38 }),
    loadTex(texLoader, './textures/dune/sandstone_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/sandstone_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/sandstone_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/metal_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/metal_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/metal_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/dune/ornithopter_wing.png', { srgb: true }),
    loadTex(texLoader, './textures/dune/desert_scrub.png', { srgb: true }),
  ]);

  for (const card of [ornithopterWing, desertScrub]) {
    card.wrapS = THREE.ClampToEdgeWrapping;
    card.wrapT = THREE.ClampToEdgeWrapping;
  }

  const textures = {
    sandAlbedo,
    sandNormal,
    sandRoughness,
    sandstoneAlbedo,
    sandstoneNormal,
    sandstoneRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
    ornithopterWing,
    desertScrub,
  };

  let currentAtmoKey = DUNE_ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = DUNE_ATMOS_PRESETS[currentAtmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const initialHDR = await loadDuneAtmosphereHDR(renderer, atmoCfg.envKey);
  scene.background = initialHDR.background;
  scene.backgroundIntensity = atmoCfg.bgIntensity;
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // 1. Desert Lighting Rig (Hemisphere + tight shadow-casting DirectionalLight)
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(245);
  sunLight.target.position.set(10, 14, 0);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -205;
  sunLight.shadow.camera.right = 205;
  sunLight.shadow.camera.top = 195;
  sunLight.shadow.camera.bottom = -195;
  sunLight.shadow.camera.near = 35;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 2. Arrakis Starlit Sky + Dual Moons (Krelln & Arvon)
  const sky = buildArrakisSky({ tier });
  sky.setAtmosphere(atmoCfg);
  scene.add(sky.group);

  // 3. 512x512 Arrakis Dunes, Shield Wall Sandstone Strata, Spice Shimmer & Dust Particles
  const terrain = await loadArrakisTerrain({ textures, tier, atmoCfg });
  scene.add(terrain.group);

  // 4. Arrakeen Citadel, Sietch Tabr Mesa Fortress, and Crawling Spice Harvester
  const landmarks = await buildArrakisLandmarks({
    textures,
    meta: terrain.meta,
    sampleHeight: terrain.sampleHeight,
    tier,
  });
  landmarks.setAtmosphere(atmoCfg);
  scene.add(landmarks.group);

  // 5. Shai-Hulud Sandworms & Atreides Ornithopters
  const creatures = await buildArrakisCreatures({
    textures,
    meta: terrain.meta,
    sampleHeight: terrain.sampleHeight,
    tier,
  });
  scene.add(creatures.group);

  // 6. Protective Perimeter Boundary Ward Cylinder
  const boundaryRadius = 245;
  const wardMat = createDuneBoundaryMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 195, 64, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 92;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  const viewpoints = [
    {
      id: 'overview',
      label: 'Arrakis Overview',
      position: new THREE.Vector3(12, 116, 206),
      target: new THREE.Vector3(4, 18, -8),
    },
    {
      id: 'arrakeen',
      label: 'Arrakeen Citadel',
      position: new THREE.Vector3(10, 44, -14),
      target: new THREE.Vector3(-36, 26, -60),
    },
    {
      id: 'shield-wall-pass',
      label: 'Shield Wall Pass',
      position: new THREE.Vector3(-156, 44, -134),
      target: new THREE.Vector3(-82, 24, -58),
    },
    {
      id: 'shai-hulud',
      label: 'Shai-Hulud Breach',
      position: new THREE.Vector3(-16, 42, 118),
      target: new THREE.Vector3(-62, 24, 72),
    },
    {
      id: 'spice-harvester',
      label: 'Spice Harvester',
      position: new THREE.Vector3(36, 32, 18),
      target: new THREE.Vector3(74, 15, -18),
    },
    {
      id: 'sietch-tabr',
      label: 'Sietch Tabr',
      position: new THREE.Vector3(56, 46, 68),
      target: new THREE.Vector3(98, 34, 110),
    },
    {
      id: 'ornithopter-patrol',
      label: 'Ornithopter Patrol',
      position: new THREE.Vector3(-56, 62, -16),
      target: new THREE.Vector3(-92, 38, -74),
    },
    {
      id: 'two-moons',
      label: 'Two Moons Horizon',
      position: new THREE.Vector3(18, 40, 124),
      target: new THREE.Vector3(-85, 86, -180),
    },
  ];

  let atmoToken = 0;

  async function applyAtmosphere(nextKey) {
    currentAtmoKey = DUNE_ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = DUNE_ATMOS_PRESETS[currentAtmoKey];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(245);

    sky.setAtmosphere(cfg);
    terrain.setAtmosphere(cfg);
    landmarks.setAtmosphere(cfg);

    const hdr = await loadDuneAtmosphereHDR(renderer, cfg.envKey);
    if (token !== atmoToken) return;
    scene.background = hdr.background;
    scene.backgroundIntensity = cfg.bgIntensity;
    scene.environment = hdr.environment;
    scene.environmentIntensity = cfg.envIntensity;
  }

  return {
    initialView: viewpoints[0],
    viewpoints,
    bounds: {
      centerX: 0,
      centerZ: 0,
      maxRadius: boundaryRadius - 6,
      minY: 8.0,
      maxY: 185.0,
      groundClearance: 5.5,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      sunLight.castShadow = nextTier.shadows;
      terrain.setQuality(nextTier);
    },
    setAtmosphere(nextKey) {
      applyAtmosphere(nextKey);
    },
    update(dt, elapsed, camera) {
      terrain.update(dt, elapsed);
      landmarks.update(dt, elapsed);
      creatures.update(dt, elapsed);

      wardMat.uniforms.uTime.value = elapsed;
      const distXZ = Math.hypot(camera.position.x, camera.position.z);
      const prox = THREE.MathUtils.clamp((distXZ - boundaryRadius * 0.88) / (boundaryRadius * 0.12), 0, 1);
      wardMat.uniforms.uProximity.value = prox;
    },
    dispose() {},
  };
}
