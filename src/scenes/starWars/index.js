import * as THREE from 'three';
import {
  MUSTAFAR_ATMOS_PRESETS,
  loadMustafarAtmosphereHDR,
  createMustafarSkyMaterial,
  createMustafarWardMaterial,
} from './shaders.js';
import { loadMustafarTerrain } from './terrain.js';
import { buildMustafarCitadel } from './citadel.js';
import { buildMustafarVehicles } from './vehicles.js';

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
    basaltAlbedo,
    basaltNormal,
    basaltRoughness,
    obsidianAlbedo,
    obsidianNormal,
    obsidianRoughness,
    hullAlbedo,
    hullNormal,
    hullRoughness,
  ] = await Promise.all([
    loadTexture(texLoader, './textures/starwars/basalt_albedo.jpg', { srgb: true, repeatX: 32, repeatY: 32 }),
    loadTexture(texLoader, './textures/starwars/basalt_normal.jpg', { repeatX: 32, repeatY: 32 }),
    loadTexture(texLoader, './textures/starwars/basalt_roughness.jpg', { repeatX: 32, repeatY: 32 }),
    loadTexture(texLoader, './textures/starwars/obsidian_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/starwars/obsidian_normal.jpg'),
    loadTexture(texLoader, './textures/starwars/obsidian_roughness.jpg'),
    loadTexture(texLoader, './textures/starwars/hull_albedo.jpg', { srgb: true }),
    loadTexture(texLoader, './textures/starwars/hull_normal.jpg'),
    loadTexture(texLoader, './textures/starwars/hull_roughness.jpg'),
  ]);

  const textures = {
    basaltAlbedo,
    basaltNormal,
    basaltRoughness,
    obsidianAlbedo,
    obsidianNormal,
    obsidianRoughness,
    hullAlbedo,
    hullNormal,
    hullRoughness,
  };

  let currentAtmoKey = MUSTAFAR_ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = MUSTAFAR_ATMOS_PRESETS[currentAtmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);
  scene.background = atmoCfg.fogColor.clone();

  const initialHDR = await loadMustafarAtmosphereHDR(renderer, atmoCfg.envKey);
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // Procedural Mustafar Volcanic Sky Dome (replaces HDRI background cleanly)
  const skyMat = createMustafarSkyMaterial(atmoCfg);
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(580, 48, 32), skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  skyDome.position.set(24, 86, 138);
  scene.add(skyDome);

  // 1. Lighting: Volcanic Hemisphere + Tight Directional Shadow Pass
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(235);
  sunLight.target.position.set(-10, 22, -16);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -175;
  sunLight.shadow.camera.right = 175;
  sunLight.shadow.camera.top = 165;
  sunLight.shadow.camera.bottom = -165;
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 460;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.032;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 2. Volcanic Caldera Terrain, Molten Lava Lake & Rivers, Lava Waterfall, & Mist
  const terrain = await loadMustafarTerrain({ textures, tier, atmoCfg });
  scene.add(terrain.group);

  // 3. Fortress Vader, Mining Refinery & Collector Pylons, & Imperial Star Destroyer
  const citadel = buildMustafarCitadel({ textures, atmoCfg });
  citadel.setAtmosphere(atmoCfg);
  scene.add(citadel.group);

  // 4. Sculpted -Z-Forward TIE Fighters, Imperial Shuttle, Jedi Interceptors & Embers
  const vehicles = await buildMustafarVehicles({
    textures,
    sampleHeight: terrain.sampleHeight,
    tier,
    atmoCfg,
  });
  vehicles.setAtmosphere(atmoCfg);
  scene.add(vehicles.group);

  // 5. Outer Perimeter Boundary Ward Cylinder
  const boundaryRadius = 245;
  const wardMat = createMustafarWardMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 240, 64, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 112;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  const viewpoints = [
    {
      id: 'overview',
      label: 'Caldera Overview',
      position: new THREE.Vector3(24, 86, 138),
      target: new THREE.Vector3(-14, 36, -24),
    },
    {
      id: 'fortress-vader',
      label: 'Fortress Vader',
      position: new THREE.Vector3(16, 68, -6),
      target: new THREE.Vector3(-28, 72, -66),
    },
    {
      id: 'lava-waterfall',
      label: 'Lava Waterfall',
      position: new THREE.Vector3(6, 22, -4),
      target: new THREE.Vector3(-16, 20, -37),
    },
    {
      id: 'mining-refinery',
      label: 'Mining Refinery',
      position: new THREE.Vector3(26, 36, 48),
      target: new THREE.Vector3(58, 16, 34),
    },
    {
      id: 'canyon-dogfight',
      label: 'Canyon Dogfight',
      position: new THREE.Vector3(-148, 38, 90),
      target: new THREE.Vector3(-74, 22, 40),
    },
    {
      id: 'star-destroyer',
      label: 'Star Destroyer',
      position: new THREE.Vector3(-14, 204, -56),
      target: new THREE.Vector3(50, 196, -148),
    },
    {
      id: 'sith-sanctum',
      label: 'Sith Sanctum',
      position: new THREE.Vector3(-10, 86, -42),
      target: new THREE.Vector3(-32, 82, -68),
    },
  ];

  let atmoToken = 0;

  async function applyAtmosphere(nextKey) {
    currentAtmoKey = MUSTAFAR_ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = MUSTAFAR_ATMOS_PRESETS[currentAtmoKey];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;
    if (scene.background?.isColor) {
      scene.background.copy(cfg.fogColor);
    }

    skyMat.uniforms.uSunDir.value.copy(cfg.sunDir);
    skyMat.uniforms.uSunColor.value.copy(cfg.sunColor);
    skyMat.uniforms.uSkyZenith.value.copy(cfg.skyZenith);
    skyMat.uniforms.uSkyHorizon.value.copy(cfg.skyHorizon);
    skyMat.uniforms.uSkyCloud.value.copy(cfg.skyCloud);
    skyMat.uniforms.uSkyUnderbelly.value.copy(cfg.skyUnderbelly);
    skyMat.uniforms.uFogColor.value.copy(cfg.fogColor);
    skyMat.uniforms.uLavaIntensity.value = cfg.lavaIntensity;
    skyMat.uniforms.uStarVis.value = cfg.starVis;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(235);

    terrain.setAtmosphere(cfg);
    citadel.setAtmosphere(cfg);
    vehicles.setAtmosphere(cfg);

    const hdr = await loadMustafarAtmosphereHDR(renderer, cfg.envKey);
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
      maxY: 245.0,
      groundClearance: 4.5,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      sunLight.castShadow = nextTier.shadows;
      terrain.setQuality(nextTier, MUSTAFAR_ATMOS_PRESETS[currentAtmoKey]);
      vehicles.setQuality(nextTier);
    },
    setAtmosphere(nextKey) {
      applyAtmosphere(nextKey);
    },
    update(dt, elapsed, camera) {
      skyMat.uniforms.uTime.value = elapsed;
      skyDome.position.copy(camera.position);
      wardMat.uniforms.uTime.value = elapsed;

      const distXZ = Math.hypot(camera.position.x, camera.position.z);
      const prox = THREE.MathUtils.clamp((distXZ - boundaryRadius * 0.88) / (boundaryRadius * 0.12), 0, 1);
      wardMat.uniforms.uProximity.value = prox;

      terrain.update(dt, elapsed);
      citadel.update(dt, elapsed);
      vehicles.update(dt, elapsed);
    },
    dispose() {},
  };
}
