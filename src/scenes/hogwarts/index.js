import * as THREE from 'three';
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

function loadTexture(loader, url, { srgb = false, repeatX = 1, repeatY = 1 } = {}) {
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
    loadTexture(texLoader, './textures/pine_tree_card.png', { srgb: true }),
    loadTexture(texLoader, './textures/grass_tuft.png', { srgb: true }),
    loadTexture(texLoader, './textures/willow_branch.png', { srgb: true }),
    loadTexture(texLoader, './textures/dragon_wing.png', { srgb: true }),
  ]);

  for (const card of [pineTreeCard, grassTuft, willowBranch, dragonWing]) {
    card.wrapS = THREE.ClampToEdgeWrapping;
    card.wrapT = THREE.ClampToEdgeWrapping;
  }

  const textures = {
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
  };

  const atmoKey = ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = ATMOS_PRESETS[atmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const initialHDR = await loadAtmosphereHDR(renderer, atmoKey);
  scene.background = initialHDR.background;
  scene.backgroundIntensity = atmoCfg.bgIntensity;
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // 1. Lighting: Single tight DirectionalLight shadow pass (2x faster than dual-cascade SunLight)
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(220);
  sunLight.target.position.set(-10, 18, -10);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -165;
  sunLight.shadow.camera.right = 165;
  sunLight.shadow.camera.top = 155;
  sunLight.shadow.camera.bottom = -155;
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 420;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.03;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 2. Terrain Heightmap + Triplanar Cliffs + Sculpted cliff_outcrop.glb
  const terrain = await loadHogwartsTerrain(textures);
  scene.add(terrain.mesh);

  // 3. Depth-Aware Black Lake Water Plane
  const waterSegs = 120;
  const waterGeo = new THREE.PlaneGeometry(740, 740, waterSegs, waterSegs);
  waterGeo.rotateX(-Math.PI / 2);
  const wPos = waterGeo.attributes.position;
  const groundYAttr = new Float32Array(wPos.count);
  for (let i = 0; i < wPos.count; i++) {
    groundYAttr[i] = terrain.sampleHeight(wPos.getX(i), wPos.getZ(i));
  }
  waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(groundYAttr, 1));

  let waterMat = createWaterMaterial(tier.waterQuality, atmoKey);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = terrain.meta.waterLevel;
  waterMesh.matrixAutoUpdate = false;
  waterMesh.updateMatrix();
  scene.add(waterMesh);

  // 4. Hogwarts Castle, High-Density Grounds & Forward-Facing Creatures
  const castle = buildHogwartsCastle({
    textures,
    sampleHeight: terrain.sampleHeight,
  });
  castle.setAtmosphere(atmoCfg);
  scene.add(castle.group);

  const grounds = buildHogwartsGrounds({
    textures,
    sampleHeight: terrain.sampleHeight,
    tier,
    atmoKey,
  });
  grounds.setAtmosphere(atmoCfg);
  scene.add(grounds.group);

  const creatures = await buildHogwartsCreatures({
    textures,
    sampleHeight: terrain.sampleHeight,
    treePositions: grounds.treePositions,
  });
  scene.add(creatures.group);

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

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(220);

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
      sunLight.castShadow = nextTier.shadows;
      const nextWater = createWaterMaterial(nextTier.waterQuality, currentAtmo);
      waterMat.dispose();
      waterMat = nextWater;
      waterMesh.material = waterMat;
      grounds.setQuality(nextTier);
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

      castle.update(dt, elapsed);
      grounds.update(dt, elapsed);
      creatures.update(dt, elapsed);
    },
    dispose() {},
  };
}
