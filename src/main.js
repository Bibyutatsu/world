import { SceneManager } from './core/sceneManager.js';
import { SCENE_REGISTRY } from './scenes/registry.js';
import { detectDeviceTier } from './core/deviceTier.js';

const canvasRoot = document.getElementById('canvas-root');
const sceneSelect = document.getElementById('scene-select');
const sceneBadge = document.getElementById('scene-badge');
const qualitySelect = document.getElementById('quality-select');
const atmosphereGroup = document.getElementById('atmosphere-group');
const viewpointBar = document.getElementById('viewpoint-bar');
const perfReadout = document.getElementById('perf-readout');
const boundaryBanner = document.getElementById('boundary-banner');
const touchControls = document.getElementById('touch-controls');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingTitle = document.getElementById('loading-title');
const loadingSub = document.getElementById('loading-sub');

// Populate dynamic scene selector
for (const entry of SCENE_REGISTRY) {
  const opt = document.createElement('option');
  opt.value = entry.id;
  opt.textContent = entry.name;
  sceneSelect.appendChild(opt);
}

// Show touch controls automatically on touch devices or narrow screens
function syncTouchVisibility() {
  const isTouch = navigator.maxTouchPoints > 0 || window.innerWidth <= 820;
  touchControls.classList.toggle('hidden', !isTouch);
}
syncTouchVisibility();
window.addEventListener('resize', syncTouchVisibility);

let boundaryHideTimer = null;

const manager = new SceneManager({
  container: canvasRoot,
  onBoundaryProximity({ hitBoundary, proximity }) {
    if (hitBoundary || proximity > 0.92) {
      boundaryBanner.classList.remove('hidden');
      clearTimeout(boundaryHideTimer);
      boundaryHideTimer = setTimeout(() => {
        boundaryBanner.classList.add('hidden');
      }, 900);
    }
  },
  onPerfUpdate({ fps, calls, tier }) {
    perfReadout.textContent = `${fps} FPS · ${calls}dc`;
    perfReadout.title = `Active Tier: ${tier}`;
  },
  onSceneLoaded({ entry, viewpoints, tier }) {
    sceneBadge.textContent = `${entry.badge} · ${tier.label}`;
    atmosphereGroup.classList.toggle('hidden', !entry.hasAtmosphere);
    const defaultAtmoLabels = {
      sunny: 'Sunny',
      dusk: 'Dusk',
      night: 'Night',
      mist: 'Mist',
    };
    const labels = entry.atmosphereLabels || defaultAtmoLabels;
    atmosphereGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      const key = btn.dataset.atmo;
      if (labels[key]) btn.textContent = labels[key];
    });
    renderViewpoints(viewpoints);

    loadingOverlay.classList.add('fade-out');
    setTimeout(() => loadingOverlay.classList.add('hidden'), 350);
  },
});

function renderViewpoints(viewpoints) {
  viewpointBar.innerHTML = '';
  viewpoints.forEach((vp, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vp-btn${idx === 0 ? ' active' : ''}`;
    btn.textContent = vp.label;
    btn.addEventListener('click', () => {
      viewpointBar.querySelectorAll('.vp-btn').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      manager.flyToViewpoint(vp);
    });
    viewpointBar.appendChild(btn);
  });
}

async function selectSceneById(id) {
  const entry = SCENE_REGISTRY.find((s) => s.id === id) || SCENE_REGISTRY[0];
  loadingTitle.textContent = `Loading ${entry.name}…`;
  loadingSub.textContent = `Tier: ${manager.tier.label}`;
  loadingOverlay.classList.remove('hidden', 'fade-out');

  try {
    await manager.loadScene(entry);
  } catch (err) {
    console.error('Failed to load scene:', err);
    loadingTitle.textContent = 'Scene Load Error';
    loadingSub.textContent = err.message || 'Check console for details';
  }
}

sceneSelect.addEventListener('change', (e) => {
  selectSceneById(e.target.value);
});

qualitySelect.addEventListener('change', async (e) => {
  await manager.setQualityMode(e.target.value);
  const currentEntry = SCENE_REGISTRY.find((s) => s.id === manager.activeSceneId);
  if (currentEntry) {
    sceneBadge.textContent = `${currentEntry.badge} · ${manager.tier.label}`;
  }
});

atmosphereGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  atmosphereGroup.querySelectorAll('.seg-btn').forEach((el) => el.classList.remove('active'));
  btn.classList.add('active');
  manager.setAtmosphere(btn.dataset.atmo);
});

// Wire touch flight buttons
touchControls.querySelectorAll('.pad-btn').forEach((btn) => {
  const dir = btn.dataset.dir;
  const start = (e) => {
    e.preventDefault();
    manager.controller.setTouchDirection(dir, true);
  };
  const stop = (e) => {
    e.preventDefault();
    manager.controller.setTouchDirection(dir, false);
  };
  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('pointerleave', stop);
});

// Set initial quality readout
qualitySelect.value = 'auto';
qualitySelect.title = `Detected device: ${detectDeviceTier()}`;

// Boot default scene (Hogwarts)
selectSceneById(SCENE_REGISTRY[0].id);
