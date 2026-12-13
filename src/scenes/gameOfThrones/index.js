import * as THREE from 'three';
import {
  GOT_ATMOS_PRESETS,
  loadGotAtmosphereHDR,
  createAstrolabeWardMaterial,
} from './shaders.js';
import { loadGotWorldTerrain } from './terrain.js';
import { buildGotAstrolabe } from './astrolabe.js';
import { buildGotLandmarks } from './landmarks.js';
import { createGotUI } from './ui.js';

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
    atlasNormal,
    astrolabeRelief,
    astrolabeNormal,
    woodAlbedo,
    woodNormal,
    woodRoughness,
    darkwoodAlbedo,
    darkwoodNormal,
    darkwoodRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
    rustAlbedo,
    rustNormal,
    rustRoughness,
    parchmentAlbedo,
    parchmentNormal,
    parchmentRoughness,
    snowAlbedo,
  ] = await Promise.all([
    loadTex(texLoader, './textures/got/got_atlas_albedo.jpg', { srgb: true }),
    loadTex(texLoader, './textures/got/got_atlas_normal.jpg'),
    loadTex(texLoader, './textures/got/got_astrolabe_relief.png', { srgb: true }),
    loadTex(texLoader, './textures/got/got_astrolabe_normal.png'),
    loadTex(texLoader, './textures/got/wood_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/wood_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/wood_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_albedo.jpg', { srgb: true, repeatX: 14, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_normal.jpg', { repeatX: 14, repeatY: 2 }),
    loadTex(texLoader, './textures/got/darkwood_roughness.jpg', { repeatX: 14, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/metal_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/rust_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/rust_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/rust_roughness.jpg', { repeatX: 2, repeatY: 2 }),
    loadTex(texLoader, './textures/got/parchment_albedo.jpg', { srgb: true }),
    loadTex(texLoader, './textures/got/parchment_normal.jpg'),
    loadTex(texLoader, './textures/got/parchment_roughness.jpg'),
    loadTex(texLoader, './textures/got/snow_albedo.jpg', { srgb: true, repeatX: 6, repeatY: 2 }),
  ]);

  atlasAlbedo.wrapS = atlasAlbedo.wrapT = THREE.ClampToEdgeWrapping;
  atlasNormal.wrapS = atlasNormal.wrapT = THREE.ClampToEdgeWrapping;

  const textures = {
    atlasAlbedo,
    atlasNormal,
    astrolabeRelief,
    astrolabeNormal,
    woodAlbedo,
    woodNormal,
    woodRoughness,
    darkwoodAlbedo,
    darkwoodNormal,
    darkwoodRoughness,
    metalAlbedo,
    metalNormal,
    metalRoughness,
    rustAlbedo,
    rustNormal,
    rustRoughness,
    parchmentAlbedo,
    parchmentNormal,
    parchmentRoughness,
    snowAlbedo,
  };

  let currentAtmoKey = GOT_ATMOS_PRESETS[atmosphere] ? atmosphere : 'sunny';
  const atmoCfg = GOT_ATMOS_PRESETS[currentAtmoKey];
  scene.fog = new THREE.FogExp2(atmoCfg.fogColor.getHex(), atmoCfg.fogDensity);

  const initialHDR = await loadGotAtmosphereHDR(renderer, atmoCfg.envKey);
  scene.background = initialHDR.background;
  scene.backgroundIntensity = atmoCfg.bgIntensity;
  scene.environment = initialHDR.environment;
  scene.environmentIntensity = atmoCfg.envIntensity;

  // Lighting: Warm hemisphere + single directional shadow light
  const hemiLight = new THREE.HemisphereLight(
    atmoCfg.hemiSky,
    atmoCfg.hemiGround,
    atmoCfg.hemiIntensity,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(atmoCfg.sunColor, atmoCfg.sunIntensity);
  sunLight.position.copy(atmoCfg.sunDir).multiplyScalar(250);
  sunLight.target.position.set(-20, 8, 0);
  sunLight.castShadow = tier.shadows;
  sunLight.shadow.mapSize.setScalar(tier.shadowMapSize);
  sunLight.shadow.camera.left = -205;
  sunLight.shadow.camera.right = 205;
  sunLight.shadow.camera.top = 195;
  sunLight.shadow.camera.bottom = -195;
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight.target, sunLight);

  // 1. Curved GIS Wood-Plate Terrain, Clockwork Sea, Mountains, Trees, & Galleons
  const terrain = await loadGotWorldTerrain({ textures, tier, atmoCfg });
  scene.add(terrain.group);

  // 2. Central Armillary Sun Astrolabe & Framing Horizon Rings
  const astrolabe = buildGotAstrolabe({ textures });
  astrolabe.setAtmosphere(atmoCfg);
  scene.add(astrolabe.group);

  // 3. 23 Interactive Clockwork Strongholds, 300-Mile Wall, & Riveted Map Plaques
  const landmarks = await buildGotLandmarks({
    textures,
    meta: terrain.meta,
    sampleHeight: terrain.sampleHeight,
    tier,
  });
  landmarks.setAtmosphere(atmoCfg);
  scene.add(landmarks.group);

  // 4. Protective Meridian Ward Curtain at the Edge of the Known World
  const boundaryRadius = 238;
  const wardMat = createAstrolabeWardMaterial();
  const wardCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(boundaryRadius, boundaryRadius, 175, 72, 1, true),
    wardMat,
  );
  wardCylinder.position.y = 85;
  wardCylinder.matrixAutoUpdate = false;
  wardCylinder.updateMatrix();
  scene.add(wardCylinder);

  // Build Viewpoints (Astrolabe Sun + Signature Landmarks)
  const lmMap = new Map(terrain.meta.landmarks.map((l) => [l.id, l]));
  function makeLandmarkView(id, label, offsetX = -10, offsetY = 18, offsetZ = 22) {
    const lm = lmMap.get(id);
    if (!lm) return null;
    const ly = terrain.sampleHeight(lm.x, lm.z);
    return {
      id,
      label: label || lm.name,
      landmarkId: id,
      position: new THREE.Vector3(lm.x + offsetX, ly + offsetY, lm.z + offsetZ),
      target: new THREE.Vector3(lm.x, ly + 2.5, lm.z),
    };
  }

  const viewpoints = [
    {
      id: 'overview',
      label: 'Known World',
      position: new THREE.Vector3(-40, 152, 186),
      target: new THREE.Vector3(-14, 16, -2),
    },
    {
      id: 'astrolabe',
      label: 'Astrolabe Sun',
      position: new THREE.Vector3(10, 102, 42),
      target: astrolabe.corePosition.clone(),
    },
    makeLandmarkView('kings-landing', "King's Landing", -12, 19, 24),
    makeLandmarkView('winterfell', 'Winterfell', -11, 18, 22),
    makeLandmarkView('the-wall', 'The Wall', -4, 18, 22),
    makeLandmarkView('the-eyrie', 'The Eyrie', 12, 19, 20),
    makeLandmarkView('pyke', 'Pyke', -14, 16, 20),
    makeLandmarkView('dragonstone', 'Dragonstone', 12, 16, 20),
    makeLandmarkView('braavos', 'Braavos', -10, 16, 22),
    makeLandmarkView('meereen', 'Meereen', -11, 20, 22),
    makeLandmarkView('vaes-dothrak', 'Vaes Dothrak', -8, 15, 19),
    makeLandmarkView('oldtown', 'Oldtown', -12, 19, 20),
    makeLandmarkView('sunspear', 'Sunspear', -10, 16, 20),
  ].filter(Boolean);

  // Guided Title Sequence Tour Stops (chronological Elastic intro choreography)
  const tourOrderIds = [
    'astrolabe',
    'kings-landing',
    'dragonstone',
    'the-eyrie',
    'pyke',
    'winterfell',
    'the-wall',
    'braavos',
    'vaes-dothrak',
    'meereen',
    'overview',
  ];
  const tourStops = tourOrderIds
    .map((id) => viewpoints.find((v) => v.id === id))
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
    controller.flyTo(stop.position, stop.target, 1.6);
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

  // Mount Interactive Lore HUD & Toolbar
  const ui = createGotUI({
    attribution: terrain.meta.attribution,
    onToggleTour() {
      tourActive = !tourActive;
      ui.setTourActive(tourActive);
      if (tourActive) {
        advanceTour(0);
      }
    },
    onToggleUnfoldAll(enabled) {
      landmarks.setUnfoldAll(enabled);
    },
    onToggleRegions(visible) {
      terrain.setRegionVisibility(visible);
    },
    onTogglePlaques(visible) {
      landmarks.setPlaquesVisible(visible);
    },
    onReplayRise(id) {
      landmarks.replayLandmarkRise(id);
    },
    onNextStop(currentId) {
      stopTour();
      const all = terrain.meta.landmarks;
      const curIdx = all.findIndex((l) => l.id === currentId);
      const nextLm = all[(curIdx + 1) % all.length];
      if (nextLm) selectLandmarkById(nextLm.id, true);
    },
  });

  // Wire Raycasting on Layer 1 (Click & Hover) while respecting AerialController drags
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
    if (hit.object === landmarks.sigilInst && typeof hit.instanceId === 'number') {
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
    if (moved > 6) return;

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

  // Sync HUD viewpoint clicks with Inspector card!
  const viewpointBar = document.getElementById('viewpoint-bar');
  const onViewpointClick = (e) => {
    const btn = e.target.closest('.vp-btn');
    if (!btn) return;
    stopTour();
    const label = btn.textContent;
    const match = viewpoints.find((v) => v.label === label);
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
    currentAtmoKey = GOT_ATMOS_PRESETS[nextKey] ? nextKey : 'sunny';
    const token = ++atmoToken;
    const cfg = GOT_ATMOS_PRESETS[currentAtmoKey];

    scene.fog.color.copy(cfg.fogColor);
    scene.fog.density = cfg.fogDensity;

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(250);

    terrain.setAtmosphere(cfg);
    astrolabe.setAtmosphere(cfg);
    landmarks.setAtmosphere(cfg);

    const hdr = await loadGotAtmosphereHDR(renderer, cfg.envKey);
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
      maxY: 188.0,
      groundClearance: 6.0,
      sampleGroundHeight: terrain.sampleHeight,
    },
    setQuality(nextTier) {
      sunLight.castShadow = nextTier.shadows;
      terrain.setQuality(nextTier, GOT_ATMOS_PRESETS[currentAtmoKey]);
      landmarks.setQuality(nextTier);
    },
    setAtmosphere(nextKey) {
      applyAtmosphere(nextKey);
    },
    update(dt, elapsed, cam) {
      const cfg = GOT_ATMOS_PRESETS[currentAtmoKey];
      terrain.update(dt, elapsed, cfg.winterProgress);
      astrolabe.update(dt, elapsed);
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
