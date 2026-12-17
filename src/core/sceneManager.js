import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { resolveTierPreset } from './deviceTier.js';
import { AerialController } from './aerialController.js';
import { UltraPostPipeline } from '../ultra/postPipeline.js';

/**
 * Manages WebGLRenderer, adaptive Mobile / Laptop / PC Ultra postprocessing pipeline,
 * dynamic lazy scene loading/disposal, and aerial camera control.
 */
export class SceneManager {
  constructor({ container, onSceneLoaded, onBoundaryProximity, onPerfUpdate }) {
    this.container = container;
    this.onSceneLoaded = onSceneLoaded;
    this.onBoundaryProximity = onBoundaryProximity;
    this.onPerfUpdate = onPerfUpdate;

    this.qualityMode = 'auto';
    this.tier = resolveTierPreset('auto');
    this.atmosphere = 'sunny';

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.tier.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.tier.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 1400);
    this.camera.position.set(0, 62, 165);

    this.controller = new AerialController(this.camera, this.renderer.domElement, {
      onBoundaryProximity: this.onBoundaryProximity,
    });

    this.composer = null;
    this.bloomPass = null;
    this.ultraPost = new UltraPostPipeline(this.renderer, this.scene, this.camera);
    this.activeSceneModule = null;
    this.activeSceneId = null;
    this.activeEntry = null;

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this._fpsFrames = 0;
    this._fpsTime = 0;
    this._loadToken = 0;

    this._rebuildPostProcessing();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.renderer.setAnimationLoop(() => this._tick());
  }

  _rebuildPostProcessing() {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomPass = null;
    }
    this.ultraPost.dispose();

    if (this.tier.postProcessing === 'ultra') {
      const sunLight = this.activeSceneModule?.getGodrayLight?.() ?? null;
      const aoRadius = this.activeSceneModule?.aoRadius ?? 1.5;
      const isDiorama = aoRadius < 0.8;
      this.ultraPost.rebuild(sunLight, {
        n8ao: true,
        godrays: false, // Avoid screen-wide milky haze from CSM frustums; N8AO + Selective Bloom + AgX + SMAA stays crisp
        bloom: true,
        agx: true,
        aoRadius,
        aoIntensity: isDiorama ? 2.2 : 2.3,
      });
      return;
    }

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    if (!this.tier.postProcessing) {
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const target = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.maxDpr));
    this.composer.setSize(w, h);

    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      this.tier.bloomStrength,
      this.tier.bloomRadius,
      this.tier.bloomThreshold,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  async loadScene(entry) {
    const token = ++this._loadToken;
    this.activeEntry = entry;

    if (this.activeSceneModule) {
      this.activeSceneModule.dispose?.();
      this.activeSceneModule = null;
    }

    this._clearSceneGraph();
    this.activeSceneId = entry.id;

    const mod = await entry.loader();
    if (token !== this._loadToken) return;

    const instance = await mod.createScene({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      controller: this.controller,
      tier: this.tier,
      atmosphere: this.atmosphere,
    });

    if (token !== this._loadToken) {
      instance.dispose?.();
      return;
    }

    this.activeSceneModule = instance;
    if (instance.bounds) {
      this.controller.setBounds(instance.bounds);
    }
    if (instance.initialView) {
      this.camera.position.copy(instance.initialView.position);
      this.controller.lookAtPoint(instance.initialView.target);
    }

    this._rebuildPostProcessing();

    // Pre-compile all shader programs during load to eliminate first-frame stalls
    if (this.renderer.compileAsync) {
      await this.renderer.compileAsync(this.scene, this.camera);
    }

    this.onSceneLoaded?.({
      entry,
      viewpoints: instance.viewpoints || [],
      tier: this.tier,
    });
  }

  async setQualityMode(mode) {
    this.qualityMode = mode;
    const prevTierId = this.tier.id;
    const nextTier = resolveTierPreset(mode);
    const changed = nextTier.id !== prevTierId;
    this.tier = nextTier;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.maxDpr));
    this.renderer.shadowMap.enabled = this.tier.shadows;
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    if (changed) {
      const crossedUltra = prevTierId === 'pcUltra' || nextTier.id === 'pcUltra';
      if (crossedUltra && this.activeEntry) {
        await this.loadScene(this.activeEntry);
      } else {
        this._rebuildPostProcessing();
        this.activeSceneModule?.setQuality?.(this.tier);
      }
    }
  }

  setAtmosphere(atmo) {
    this.atmosphere = atmo;
    this.activeSceneModule?.setAtmosphere?.(atmo);
    if (this.tier.postProcessing === 'ultra') {
      this._rebuildPostProcessing();
    }
  }

  flyToViewpoint(vp) {
    if (!vp) return;
    this.controller.flyTo(vp.position, vp.target, 1.15);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.maxDpr));
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier.maxDpr));
      this.composer.setSize(w, h);
    }
    this.ultraPost.setSize(w, h);
    this.activeSceneModule?.resize?.(w, h);
  }

  _clearSceneGraph() {
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          for (const val of Object.values(m)) {
            if (val && typeof val === 'object' && val.isTexture) {
              val.dispose();
            }
          }
          m.dispose();
        }
      }
    });
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.scene.fog = null;
    this.scene.background = null;
    this.scene.environment = null;
  }

  _tick() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const elapsed = this.timer.getElapsed();

    this.controller.update(dt);
    this.activeSceneModule?.update?.(dt, elapsed, this.camera);

    if (this.tier.postProcessing === 'ultra') {
      this.ultraPost.render(dt);
    } else if (this.composer && this.tier.postProcessing) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    const calls = this.renderer.info.render.calls;
    const triangles = this.renderer.info.render.triangles;
    this.renderer.info.reset();

    this._fpsFrames++;
    this._fpsTime += dt;
    if (this._fpsTime >= 0.5) {
      const fps = Math.round(this._fpsFrames / this._fpsTime);
      this.onPerfUpdate?.({
        fps,
        calls,
        triangles,
        tier: this.tier.label,
      });
      this._fpsFrames = 0;
      this._fpsTime = 0;
    }
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._onResize);
    this.activeSceneModule?.dispose?.();
    this._clearSceneGraph();
    this.composer?.dispose();
    this.ultraPost.dispose();
    this.controller.dispose();
    this.renderer.dispose();
  }
}
