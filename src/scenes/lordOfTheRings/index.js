import * as THREE from 'three';
import {
  LOTR_ATMOS_PRESETS,
  loadLotrAtmosphereHDR,
  createMiddleEarthWardMaterial,
} from './shaders.js';
import { loadMiddleEarthTerrain } from './terrain.js';
import { buildCelestialRing } from './celestialRing.js';
import { buildMiddleEarthLandmarks } from './landmarks.js';
import { createLotrUI } from './ui.js';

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

export async function createScene({ scene, camera, renderer, controller, tier, atmosphere }) {
  const texLoader = new THREE.TextureLoader();

  const [
    atlasAlbedo,
    parchmentAlbedo,
    atlasNormal,
    ringTengwar,
    ringNormal,
    marbleAlbedo,
    marbleNormal,
    marbleRoughness,
    mordorAlbedo,
    mordorNormal,
    mordorRoughness,
    leatherAlbedo,
    leatherNormal,
    leatherRoughness,
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    cliffAlbedo,
    cliffRoughness,
    woodAlbedo,
    woodNormal,
    woodRoughness,
    darkwoodAlbedo,
    darkwoodNormal,
    darkwoodRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
  ] = await Promise.all([
    loadTex(texLoader, './textures/lotr/lotr_atlas_albedo.jpg', { srgb: true }),
    loadTex(texLoader, './textures/lotr/lotr_parchment_albedo.jpg', { srgb: true }),
    loadTex(texLoader, './textures/lotr/lotr_atlas_normal.jpg'),
    loadTex(texLoader, './textures/lotr/lotr_ring_tengwar.png', { srgb: true }),
    loadTex(texLoader, './textures/lotr/lotr_ring_normal.png'),
    loadTex(texLoader, './textures/lotr/marble_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/marble_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/marble_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/mordor_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/mordor_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/mordor_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/lotr/leather_albedo.jpg', { srgb: true, repeatX: 4, repeatY: 4 }),
    loadTex(texLoader, './textures/lotr/leather_normal.jpg', { repeatX: 4, repeatY: 4 }),
    loadTex(texLoader, './textures/lotr/leather_roughness.jpg', { repeatX: 4, repeatY: 4 }),
    loadTex(texLoader, './textures/stone_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/stone_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/stone_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/cliff_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/cliff_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/wood_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/wood_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/wood_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_albedo.jpg', { srgb: true, repeatX: 6, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_normal.jpg', { repeatX: 6, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_roughness.jpg', { repeatX: 6, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_roughness.jpg', { repeatX: 2, repeatY: 2 }),
  ]);

  for (const map of [atlasAlbedo, parchmentAlbedo, atlasNormal]) {
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
  }

  const textures = {
    atlasAlbedo,
    parchmentAlbedo,
    atlasNormal,
    ringTengwar,
    ringNormal,
    marbleAlbedo,
    marbleNormal,
    marbleRoughness,
    mordorAlbedo,
    mordorNormal,
    mordorRoughness,
    leatherAlbedo,
    leatherNormal,
    leatherRoughness,
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    cliffAlbedo,
    cliffRoughness,
    woodAlbedo,
    woodNormal,
    woodRoughness,
    darkwoodAlbedo,
    darkwoodNormal,
    darkwoodRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
  };

  let currentAtmoKey = LOTR_ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = LOTR_ATMOS_PRESETS[currentAtmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const initialHDR = await loadLotrAtmosphereHDR(renderer, atmoCfg.envKey);
  scene.background = initialHDR.background;
  scene.backgroundIntensity = atmoCfg.bgIntensity;
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // Lighting: Hemisphere + tight DirectionalLight shadow frustum covering Middle-earth
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(255);
  sunLight.target.position.set(0, 6, 0);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -220;
  sunLight.shadow.camera.right = 220;
  sunLight.shadow.camera.top = 185;
  sunLight.shadow.camera.bottom = -185;
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 490;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 1. Real Arda 10K DEM Terrain, Chamfered Cartographer Table, Belegaer Sea, Forests, Eagles & Ships
  const terrain = await loadMiddleEarthTerrain({ textures, tier, atmoCfg });
  scene.add(terrain.group);

  // 2. Overhead Tengwar Ring & Star-Compass Halo
  const celestialRing = buildCelestialRing({ textures });
  celestialRing.setAtmosphere(atmoCfg);
  scene.add(celestialRing.group);

  // 3. 25 Landmarks, Argonath & Orthanc GLBs, 7 Gondor Beacons, Quest Routes & Plaques
  const landmarks = await buildMiddleEarthLandmarks({
    textures,
    meta: terrain.meta,
    sampleHeight: terrain.sampleHeight,
    tier,
  });
  landmarks.setAtmosphere(atmoCfg);
  scene.add(landmarks.group);

  // 4. Outer Meridian Ward Curtain
  const boundaryRadius = 258;
  const wardMat = createMiddleEarthWardMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 185, 72, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 85;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  // Build Viewpoints
  const lmMap = new Map(terrain.meta.landmarks.map((l) => [l.id, l]));
  function makeLandmarkView(id, label, offsetX = -10, offsetY = 20, offsetZ = 24) {
    const lm = lmMap.get(id);
    if (!lm) return null;
    const ly = terrain.sampleHeight(lm.x, lm.z);
    return {
      id,
      label: label || lm.name,
      landmarkId: id,
      position: new THREE.Vector3(lm.x + offsetX, ly + offsetY, lm.z + offsetZ),
      target: new THREE.Vector3(lm.x, ly + 2.6, lm.z),
    };
  }

  const viewpoints = [
    {
      id: 'overview',
      label: 'Middle-earth',
      position: new THREE.Vector3(-24, 154, 198),
      target: new THREE.Vector3(0, 8, 2),
    },
    {
      id: 'tengwar-halo',
      label: 'Tengwar Halo',
      position: new THREE.Vector3(16, 118, 44),
      target: celestialRing.corePosition.clone(),
    },
    makeLandmarkView('hobbiton', 'The Shire', -8, 15, 20),
    makeLandmarkView('rivendell', 'Rivendell', -10, 18, 22),
    makeLandmarkView('khazad-dum', 'Moria', -12, 20, 24),
    makeLandmarkView('lothlorien', 'Lothlórien', -8, 17, 20),
    makeLandmarkView('isengard', 'Isengard', -10, 18, 22),
    makeLandmarkView('helms-deep', "Helm's Deep", 10, 18, 20),
    makeLandmarkView('edoras', 'Edoras', 10, 18, -22),
    makeLandmarkView('argonath', 'Argonath', 4, 16, 20),
    makeLandmarkView('minas-tirith', 'Minas Tirith', 14, 19, 25),
    makeLandmarkView('black-gate', 'Black Gate', -10, 18, 22),
    makeLandmarkView('barad-dur', 'Barad-dûr', -12, 22, 25),
    makeLandmarkView('mount-doom', 'Mount Doom', -12, 20, 22),
    makeLandmarkView('erebor', 'Erebor', 10, 19, 24),
    makeLandmarkView('grey-havens', 'Grey Havens', -12, 16, 20),
  ].filter(Boolean);

  // Guided Fellowship Tour Stops
  const tourOrderIds = [
    'hobbiton',
    'weathertop',
    'rivendell',
    'khazad-dum',
    'lothlorien',
    'argonath',
    'isengard',
    'helms-deep',
    'edoras',
    'minas-tirith',
    'black-gate',
    'mount-doom',
    'barad-dur',
    'erebor',
    'overview',
  ];
  const tourStops = tourOrderIds
    .map((id) => viewpoints.find((v) => v.id === id) || makeLandmarkView(id))
    .filter(Boolean);

  let tourActive = false;
  let tourIndex = 0;
  let tourTimer = 0;

  function syncActiveViewpointPill(labelText) {
    const bar = document.getElementById('viewpoint-bar');
    if (!bar) return;
    bar.querySelectorAll('.vp-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.textContent === labelText);
    });
  }

  function selectLandmarkById(id, fly = true) {
    const lm = lmMap.get(id);
    if (!lm) return;
    landmarks.setSelectedLandmark(id);
    ui.showInspector(lm);
    const vp = viewpoints.find((v) => v.landmarkId === id);
    syncActiveViewpointPill(vp ? vp.label : null);
    if (fly) {
      const targetVp = vp || makeLandmarkView(id, lm.name);
      if (targetVp) controller.flyTo(targetVp.position, targetVp.target, 1.35);
    }
  }

  function advanceTour(stepIdx) {
    tourIndex = stepIdx % tourStops.length;
    tourTimer = 0;
    const stop = tourStops[tourIndex];
    controller.flyTo(stop.position, stop.target, 1.65);
    syncActiveViewpointPill(stop.label);
    if (stop.landmarkId) {
      landmarks.setSelectedLandmark(stop.landmarkId);
      const lm = lmMap.get(stop.landmarkId);
      if (lm) ui.showInspector(lm);
    } else {
      landmarks.setSelectedLandmark(null);
      ui.hideInspector();
    }
  }

  function stopTour() {
    if (!tourActive) return;
    tourActive = false;
    ui.setTourActive(false);
  }

  const ui = createLotrUI({
    attribution: terrain.meta.attribution,
    quests: terrain.meta.quests,
    onToggleTour() {
      tourActive = !tourActive;
      ui.setTourActive(tourActive);
      if (tourActive) advanceTour(0);
    },
    onToggleBeacons(lit) {
      landmarks.setBeaconsLit(lit);
      if (lit) {
        stopTour();
        // Frame the White Mountains beacon ridge from Minas Tirith toward Rohan
        controller.flyTo(
          new THREE.Vector3(24, 52, 76),
          new THREE.Vector3(16, 10, 20),
          1.45,
        );
      }
    },
    onToggleQuests(visible) {
      landmarks.setQuestsVisible(visible);
    },
    onToggleParchment(enabled) {
      terrain.setParchmentMode(enabled);
    },
    onTogglePlaques(visible) {
      landmarks.setPlaquesVisible(visible);
    },
    onFocusLandmark(id) {
      stopTour();
      const lm = lmMap.get(id);
      if (!lm) return;
      const ly = terrain.sampleHeight(lm.x, lm.z);
      controller.flyTo(
        new THREE.Vector3(lm.x - 5, ly + 11, lm.z + 13),
        new THREE.Vector3(lm.x, ly + 2.5, lm.z),
        1.25,
      );
    },
    onNextStop(currentId) {
      stopTour();
      const all = terrain.meta.landmarks;
      const curIdx = all.findIndex((l) => l.id === currentId);
      const nextLm = all[(curIdx + 1) % all.length];
      if (nextLm) selectLandmarkById(nextLm.id, true);
    },
  });

  // Layer 1 Picking (Click & Hover) respecting AerialController drag gestures
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(1);
  const pointer = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let isPointerDown = false;

  const updatePointerNDC = (e) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  const onPointerDown = (e) => {
    isPointerDown = true;
    downX = e.clientX;
    downY = e.clientY;
  };

  const extractHitLandmarkId = (hit) => {
    if (!hit) return null;
    if (hit.object === landmarks.crestInst && typeof hit.instanceId === 'number') {
      return terrain.meta.landmarks[hit.instanceId]?.id || null;
    }
    return hit.object.userData.landmarkId || null;
  };

  const onPointerMove = (e) => {
    if (isPointerDown) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
        stopTour();
        ui.setHoverTip(null);
      }
      return;
    }
    if (e.target !== renderer.domElement) {
      renderer.domElement.style.cursor = '';
      ui.setHoverTip(null);
      return;
    }
    updatePointerNDC(e);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(landmarks.pickables, false);
    if (hits.length > 0) {
      const id = extractHitLandmarkId(hits[0]);
      const lm = lmMap.get(id);
      if (lm) {
        renderer.domElement.style.cursor = 'pointer';
        ui.setHoverTip(lm, e.clientX, e.clientY);
        return;
      }
    }
    renderer.domElement.style.cursor = '';
    ui.setHoverTip(null);
  };

  const onPointerUp = (e) => {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    isPointerDown = false;
    if (moved > 6 || e.target !== renderer.domElement) return;

    updatePointerNDC(e);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(landmarks.pickables, false);
    if (hits.length > 0) {
      stopTour();
      const id = extractHitLandmarkId(hits[0]);
      if (id) selectLandmarkById(id, true);
    }
  };

  const onKeyDown = (e) => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      stopTour();
    }
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  const viewpointBar = document.getElementById('viewpoint-bar');
  const onViewpointClick = (e) => {
    const btn = e.target.closest('.vp-btn');
    if (!btn) return;
    stopTour();
    const match = viewpoints.find((v) => v.label === btn.textContent);
    if (match?.landmarkId) {
      selectLandmarkById(match.landmarkId, false);
    } else {
      landmarks.setSelectedLandmark(null);
      ui.hideInspector();
    }
  };
  viewpointBar?.addEventListener('click', onViewpointClick);

  let atmoToken = 0;

  async function applyAtmosphere(nextKey) {
    currentAtmoKey = LOTR_ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = LOTR_ATMOS_PRESETS[currentAtmoKey];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(255);

    terrain.setAtmosphere(cfg);
    celestialRing.setAtmosphere(cfg);
    landmarks.setAtmosphere(cfg);

    const hdr = await loadLotrAtmosphereHDR(renderer, cfg.envKey);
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
      minY: 6.0,
      maxY: 190.0,
      groundClearance: 6.0,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      sunLight.castShadow = nextTier.shadows;
      terrain.setQuality(nextTier, LOTR_ATMOS_PRESETS[currentAtmoKey]);
      landmarks.setQuality(nextTier);
    },
    setAtmosphere(nextKey) {
      applyAtmosphere(nextKey);
    },
    update(dt, elapsed, cam) {
      terrain.update(dt, elapsed);
      celestialRing.update(dt, elapsed);
      landmarks.update(dt, elapsed, cam.position);

      wardMat.uniforms.uTime.value = elapsed;
      const distXZ = Math.hypot(cam.position.x, cam.position.z);
      const prox = THREE.MathUtils.clamp((distXZ - boundaryRadius * 0.86) / (boundaryRadius * 0.14), 0, 1);
      wardMat.uniforms.uProximity.value = prox;

      if (tourActive) {
        tourTimer += dt;
        if (tourTimer >= 5.2) {
          advanceTour(tourIndex + 1);
        }
      }
    },
    dispose() {
      stopTour();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      viewpointBar?.removeEventListener('click', onViewpointClick);
      renderer.domElement.style.cursor = '';
      ui.dispose();
    },
  };
}
