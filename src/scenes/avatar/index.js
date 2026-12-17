import * as THREE from 'three';
import {
  AVATAR_ATMOS_PRESETS,
  createAvatarEnvLoader,
  createPandoraSkyDome,
  createPandoraWaterMaterial,
  createPolyphemusSystem,
  createBoundaryWardMaterial,
} from './shaders.js';
import { loadPandoraTerrain } from './terrain.js';
import { buildPandoraIslands } from './islands.js';
import { buildPandoraCreatures } from './creatures.js';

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
  // Fresh texture load per scene activation (never cached across reloads, as SceneManager disposes them)
  const texLoader = new THREE.TextureLoader();

  const [
    mossrockAlbedo,
    mossrockNormal,
    mossrockRoughness,
    jungledirtAlbedo,
    jungledirtNormal,
    jungledirtRoughness,
    spiritbarkAlbedo,
    spiritbarkNormal,
    spiritbarkRoughness,
    bansheeWing,
    spiritWillow,
    pandoraFern,
    pandoraCanopy,
  ] = await Promise.all([
    loadTexture(texLoader, './textures/avatar/mossrock_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/avatar/mossrock_normal.jpg'),
    loadTexture(texLoader, './textures/avatar/mossrock_roughness.jpg'),
    loadTexture(texLoader, './textures/avatar/jungledirt_albedo.jpg', { srgb: true, repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/avatar/jungledirt_normal.jpg', { repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/avatar/jungledirt_roughness.jpg', { repeatX: 34, repeatY: 34 }),
    loadTexture(texLoader, './textures/avatar/spiritbark_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/avatar/spiritbark_normal.jpg'),
    loadTexture(texLoader, './textures/avatar/spiritbark_roughness.jpg'),
    loadTexture(texLoader, './textures/avatar/banshee_wing.png', { srgb: true }),
    loadTexture(texLoader, './textures/avatar/spirit_willow.png', { srgb: true }),
    loadTexture(texLoader, './textures/avatar/pandora_fern.png', { srgb: true }),
    loadTexture(texLoader, './textures/avatar/pandora_canopy.png', { srgb: true }),
  ]);

  for (const card of [bansheeWing, spiritWillow, pandoraFern, pandoraCanopy]) {
    card.wrapS = THREE.ClampToEdgeWrapping;
    card.wrapT = THREE.ClampToEdgeWrapping;
  }

  const textures = {
    mossrockAlbedo,
    mossrockNormal,
    mossrockRoughness,
    jungledirtAlbedo,
    jungledirtNormal,
    jungledirtRoughness,
    spiritbarkAlbedo,
    spiritbarkNormal,
    spiritbarkRoughness,
    bansheeWing,
    spiritWillow,
    pandoraFern,
    pandoraCanopy,
  };

  let currentAtmoKey = AVATAR_ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = AVATAR_ATMOS_PRESETS[currentAtmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const envLoader = createAvatarEnvLoader(renderer);
  const initialHDR = await envLoader.load(atmoCfg.envKey);
  scene.background = atmoCfg.fogColor.clone();
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // 1. Lighting: Hemisphere + tight DirectionalLight frustum casting floating mountain shadows
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(245);
  sunLight.target.position.set(0, 12, -10);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -210;
  sunLight.shadow.camera.right = 210;
  sunLight.shadow.camera.top = 210;
  sunLight.shadow.camera.bottom = -210;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 540;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 2. Procedural Pandora Sky Dome, Polyphemus Gas Giant, Twin Moons & Starfield
  const skyDome = createPandoraSkyDome(atmoCfg);
  scene.add(skyDome.mesh);

  const polyphemus = createPolyphemusSystem(atmoCfg, tier.starCount || 1400);
  scene.add(polyphemus.group);

  // 3. Pandora 512x512 Terrain, Natural Stone Arch & Mossy Canyon Boulders
  const terrain = await loadPandoraTerrain({ textures, atmoCfg });
  scene.add(terrain.group);

  // 4. Floating Hallelujah Monoliths, Vine Bridges, Waterfalls, Tree of Souls & Flora
  const islands = await buildPandoraIslands({
    textures,
    sampleHeight: terrain.sampleHeight,
    meta: terrain.meta,
    tier,
    atmoCfg,
  });
  scene.add(islands.group);

  // 5. Depth-Aware Sacred Lagoon & Emerald River Water Plane
  const waterSegs = 128;
  const waterGeo = new THREE.PlaneGeometry(740, 740, waterSegs, waterSegs);
  waterGeo.rotateX(-Math.PI / 2);
  const wPos = waterGeo.attributes.position;
  const groundYAttr = new Float32Array(wPos.count);
  for (let i = 0; i < wPos.count; i++) {
    groundYAttr[i] = terrain.sampleHeight(wPos.getX(i), wPos.getZ(i));
  }
  waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(groundYAttr, 1));

  let waterMat = createPandoraWaterMaterial(tier.waterQuality, atmoCfg, islands.waterfallPools);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = terrain.meta.waterLevel;
  waterMesh.matrixAutoUpdate = false;
  waterMesh.updateMatrix();
  scene.add(waterMesh);

  // 6. Mountain Banshees, Great Leonopteryx & Woodsprites
  const creatures = await buildPandoraCreatures({
    textures,
    sampleHeight: terrain.sampleHeight,
    monolithObstacles: islands.monolithObstacles,
    meta: terrain.meta,
    atmoCfg,
  });
  scene.add(creatures.group);

  // 7. Protective Pandora Boundary Ward Cylinder
  const boundaryRadius = 242;
  const wardMat = createBoundaryWardMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 210, 64, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 95;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  const viewpoints = [
    {
      id: 'overview',
      label: 'Hallelujah Overview',
      position: new THREE.Vector3(18, 72, 168),
      target: new THREE.Vector3(-8, 42, -32),
    },
    {
      id: 'tree-of-souls',
      label: 'Tree of Souls',
      position: new THREE.Vector3(-24, 18, 36),
      target: new THREE.Vector3(0, 14, 8),
    },
    {
      id: 'arch-falls',
      label: 'Floating Arch & Falls',
      position: new THREE.Vector3(-52, 21, -12),
      target: new THREE.Vector3(-104, 22, -54),
    },
    {
      id: 'sacred-lagoon',
      label: 'Sacred Lagoon',
      position: new THREE.Vector3(44, 13, 58),
      target: new THREE.Vector3(-8, 22, -16),
    },
    {
      id: 'leonopteryx',
      label: 'Leonopteryx Flight',
      position: new THREE.Vector3(-26, 76, 40),
      target: new THREE.Vector3(10, 66, -48),
    },
    {
      id: 'canopy-heart',
      label: 'Canopy Heart',
      position: new THREE.Vector3(-66, 59, 76),
      target: new THREE.Vector3(-94, 52, 48),
    },
    {
      id: 'polyphemus-sky',
      label: 'Polyphemus Sky',
      position: new THREE.Vector3(28, 58, 48),
      target: new THREE.Vector3(-75, 118, -145),
    },
    {
      id: 'toruk-summit',
      label: 'Toruk Roost',
      position: new THREE.Vector3(34, 112, -98),
      target: new THREE.Vector3(-4, 96, -138),
    },
  ];

  let atmoToken = 0;

  async function applyAtmosphere(nextKey) {
    currentAtmoKey = AVATAR_ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = AVATAR_ATMOS_PRESETS[currentAtmoKey];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(245);

    waterMat.uniforms.uSunDir.value.copy(cfg.sunDir);
    waterMat.uniforms.uSunColor.value.copy(cfg.sunColor);
    waterMat.uniforms.uSkyZenith.value.copy(cfg.zenith);
    waterMat.uniforms.uSkyHorizon.value.copy(cfg.horizon);
    waterMat.uniforms.uDeepColor.value.copy(cfg.waterDeep);
    waterMat.uniforms.uShallowColor.value.copy(cfg.waterShallow);
    waterMat.uniforms.uFogColor.value.copy(cfg.fogColor);
    waterMat.uniforms.uFogDensity.value = cfg.fogDensity;
    waterMat.uniforms.uBioGlow.value = cfg.bioGlow;

    scene.background = cfg.fogColor.clone();
    skyDome.setAtmosphere(cfg);
    polyphemus.setAtmosphere(cfg);
    terrain.setAtmosphere(cfg);
    islands.setAtmosphere(cfg);
    creatures.setAtmosphere(cfg);

    const hdr = await envLoader.load(cfg.envKey);
    if (token !== atmoToken) return;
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
      maxY: 175.0,
      groundClearance: 4.5,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      sunLight.castShadow = nextTier.shadows;
      const cfg = AVATAR_ATMOS_PRESETS[currentAtmoKey];
      const nextWater = createPandoraWaterMaterial(nextTier.waterQuality, cfg, islands.waterfallPools);
      waterMat.dispose();
      waterMat = nextWater;
      waterMesh.material = waterMat;
      islands.setQuality(nextTier);
      polyphemus.setQuality(nextTier);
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

      skyDome.update(elapsed);
      polyphemus.update(elapsed);
      terrain.update(dt, elapsed);
      islands.update(dt, elapsed);
      creatures.update(dt, elapsed);
    },
    dispose() {
      atmoToken++;
      envLoader.dispose();
    },
  };
}
