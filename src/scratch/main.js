import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { ATMOS_PRESETS, loadAtmosphereHDR } from '../scenes/hogwarts/shaders.js';
import { UltraPostPipeline } from '../ultra/postPipeline.js';
import { createCastleMasonryComponent } from './components/castleMasonry.js';
import { createCliffTerrainComponent } from './components/cliffRockTerrain.js';
import { createFoliageForestComponent } from './components/foliageForest.js';
import { createBlackLakeWaterComponent } from './components/blackLakeWater.js';

const COMPONENT_BUILDERS = {
  'castle-masonry': createCastleMasonryComponent,
  'cliff-terrain': createCliffTerrainComponent,
  'foliage-forest': createFoliageForestComponent,
  'black-lake-water': createBlackLakeWaterComponent,
};

const canvasRoot = document.getElementById('canvas-root');
const compSelect = document.getElementById('comp-select');
const modeGroup = document.getElementById('mode-group');
const atmoGroup = document.getElementById('atmo-group');
const chkCsm = document.getElementById('chk-csm');
const chkN8ao = document.getElementById('chk-n8ao');
const chkGodrays = document.getElementById('chk-godrays');
const chkBloom = document.getElementById('chk-bloom');
const chkSmaa = document.getElementById('chk-smaa');
const chkAgx = document.getElementById('chk-agx');
const chkReflect = document.getElementById('chk-reflect');
const chkWire = document.getElementById('chk-wire');
const dprSelect = document.getElementById('dpr-select');
const labStats = document.getElementById('lab-stats');
const compNotes = document.getElementById('comp-notes');

function getActiveDpr() {
  const target = parseFloat(dprSelect?.value || '1.25');
  return Math.min(window.devicePixelRatio || 1, target);
}

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(getActiveDpr());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
canvasRoot.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.25, 600);
camera.position.set(18, 13, 24);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;

const post = new UltraPostPipeline(renderer, scene, camera);

let currentCompId = 'castle-masonry';
let currentMode = 'ultra';
let currentAtmo = 'sunny';
let activeComp = null;
let csm = null;
let sunLight = null;
let hemiLight = null;
let loadToken = 0;

function clearLightsAndCsm() {
  if (csm) {
    csm.dispose();
    for (const l of csm.lights) {
      if (l.target) scene.remove(l.target);
      scene.remove(l);
    }
    csm = null;
  }
  if (sunLight) {
    if (sunLight.target) scene.remove(sunLight.target);
    scene.remove(sunLight);
    sunLight = null;
  }
  if (hemiLight) {
    scene.remove(hemiLight);
    hemiLight = null;
  }
}

function setupLighting() {
  clearLightsAndCsm();
  const cfg = ATMOS_PRESETS[currentAtmo];

  hemiLight = new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity);
  scene.add(hemiLight);

  const useCsm = currentMode === 'ultra' && chkCsm.checked;
  if (useCsm) {
    csm = new CSM({
      maxFar: 180,
      cascades: 3,
      mode: 'practical',
      parent: scene,
      shadowMapSize: 2048,
      lightDirection: cfg.sunDir.clone().negate().normalize(),
      lightIntensity: cfg.sunIntensity * 0.85,
      camera,
    });
    csm.fade = true;
    for (const l of csm.lights) {
      l.color.copy(cfg.sunColor);
      l.shadow.normalBias = 0.025;
      l.shadow.bias = -0.0002;
    }
    // Use the widest CSM cascade light for Godrays (never add a 4th shadow DirectionalLight)
    sunLight = null;
  } else {
    sunLight = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
    sunLight.position.copy(cfg.sunDir).multiplyScalar(110);
    sunLight.target.position.set(0, 4, 0);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.setScalar(2048);
    sunLight.shadow.camera.left = -48;
    sunLight.shadow.camera.right = 48;
    sunLight.shadow.camera.top = 48;
    sunLight.shadow.camera.bottom = -48;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    sunLight.shadow.bias = -0.0003;
    sunLight.shadow.normalBias = 0.03;
    sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(sunLight.target, sunLight);
  }
}

function getGodrayLight() {
  if (csm && csm.lights.length > 0) {
    return csm.lights[csm.lights.length - 1];
  }
  return sunLight;
}

function setupMaterialCsmSafe(csmInstance, material) {
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  csmInstance.setupMaterial(material);
  const csmCompile = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, rendererRef) {
    csmCompile.call(this, shader, rendererRef);
    if (prevCompile) prevCompile.call(this, shader, rendererRef);
  };
  material.customProgramCacheKey = () => {
    const base = prevKey ? prevKey.call(material) : '';
    return `${base}_csm_${csmInstance.cascades}_${csmInstance.fade ? 1 : 0}`;
  };
}

function syncPipeline() {
  const cfg = ATMOS_PRESETS[currentAtmo];
  if (currentMode === 'ultra') {
    post.rebuild(getGodrayLight(), {
      n8ao: chkN8ao.checked,
      godrays: chkGodrays.checked,
      bloom: chkBloom.checked,
      smaa: chkSmaa.checked,
      agx: chkAgx.checked,
      aoRadius: 1.45,
      aoIntensity: 2.5,
      godrayColor: cfg.sunGlow,
    });
  } else {
    post.dispose();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
  }
}

async function applyAtmosphere() {
  const cfg = ATMOS_PRESETS[currentAtmo];
  const hdr = await loadAtmosphereHDR(renderer, currentAtmo);
  scene.background = hdr.background;
  scene.backgroundIntensity = cfg.bgIntensity;
  scene.environment = hdr.environment;
  scene.environmentIntensity = cfg.envIntensity;
  scene.fog = new THREE.FogExp2(cfg.fogColor.getHex(), cfg.fogDensity * 0.45);

  if (hemiLight) {
    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;
  }
  if (csm) {
    csm.lightDirection.copy(cfg.sunDir).negate().normalize();
    for (const l of csm.lights) {
      l.color.copy(cfg.sunColor);
      l.intensity = cfg.sunIntensity * 0.85;
    }
  }
  if (sunLight) {
    sunLight.color.copy(cfg.sunColor);
    sunLight.position.copy(cfg.sunDir).multiplyScalar(110);
    sunLight.intensity = csm ? 0.0 : cfg.sunIntensity;
  }
  activeComp?.setAtmosphere?.(cfg, currentAtmo);
  syncPipeline();
}

async function loadComponent(resetCam = true) {
  const token = ++loadToken;
  compNotes.textContent = `Loading ${currentCompId} (${currentMode})…`;

  if (activeComp) {
    scene.remove(activeComp.group);
    activeComp.dispose?.();
    activeComp = null;
  }

  setupLighting();
  const cfg = ATMOS_PRESETS[currentAtmo];
  const builder = COMPONENT_BUILDERS[currentCompId];
  const built = await builder({ mode: currentMode, atmoKey: currentAtmo, atmoCfg: cfg, renderer });
  if (token !== loadToken) {
    built.dispose?.();
    return;
  }

  activeComp = built;
  if (csm) {
    const setupDone = new Set();
    activeComp.group.traverse((o) => {
      if (o.isMesh && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!setupDone.has(m) && (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) {
            setupDone.add(m);
            setupMaterialCsmSafe(csm, m);
          }
        }
      }
    });
  }
  scene.add(activeComp.group);

  if (chkWire.checked) applyWireframe(true);
  activeComp?.setReflectEnabled?.(chkReflect.checked);
  if (resetCam && activeComp.cameraPreset) {
    camera.position.copy(activeComp.cameraPreset.position);
    controls.target.copy(activeComp.cameraPreset.target);
    controls.update();
  }

  await applyAtmosphere();
  compNotes.textContent = activeComp.notes;
}

function applyWireframe(enabled) {
  activeComp?.group.traverse((o) => {
    if (o.isMesh && o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.wireframe = enabled;
    }
  });
}

// UI Bindings
compSelect.addEventListener('change', (e) => {
  currentCompId = e.target.value;
  loadComponent(true);
});

modeGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  modeGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  currentMode = btn.dataset.mode;
  loadComponent(false);
});

atmoGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  atmoGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  currentAtmo = btn.dataset.atmo;
  applyAtmosphere();
});

chkCsm.addEventListener('change', () => loadComponent(false));
for (const chk of [chkN8ao, chkGodrays, chkBloom, chkSmaa, chkAgx]) {
  chk.addEventListener('change', () => syncPipeline());
}
chkReflect.addEventListener('change', () => activeComp?.setReflectEnabled?.(chkReflect.checked));
dprSelect.addEventListener('change', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(getActiveDpr());
  renderer.setSize(w, h);
  post.setSize(w, h);
  syncPipeline();
});
chkWire.addEventListener('change', () => applyWireframe(chkWire.checked));

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (activeComp?.cameraPreset) {
      camera.position.copy(activeComp.cameraPreset.position);
      controls.target.copy(activeComp.cameraPreset.target);
      controls.update();
    }
  }
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(getActiveDpr());
  renderer.setSize(w, h);
  post.setSize(w, h);
  csm?.updateFrustums();
});

const timer = new THREE.Timer();
timer.connect(document);
let fpsFrames = 0;
let fpsAccum = 0;

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  const elapsed = timer.getElapsed();

  controls.update();
  activeComp?.update?.(dt, elapsed);
  csm?.update();

  if (currentMode === 'ultra') {
    post.render(dt);
  } else {
    renderer.render(scene, camera);
  }

  const calls = renderer.info.render.calls;
  const tris = renderer.info.render.triangles;
  renderer.info.reset();

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    const fps = Math.round(fpsFrames / fpsAccum);
    labStats.textContent = `${fps} FPS · ${calls} dc · ${(tris / 1000).toFixed(1)}k tris · geo ${renderer.info.memory.geometries} · tex ${renderer.info.memory.textures}`;
    fpsFrames = 0;
    fpsAccum = 0;
  }
});

loadComponent(true);
