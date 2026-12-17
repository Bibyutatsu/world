import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  ToneMappingEffect,
  ToneMappingMode,
  SMAAEffect,
  SMAAPreset,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GodraysPass } from 'three-good-godrays';

/**
 * Track A PC Ultra post-processing pipeline:
 * RenderPass -> N8AOPostPass (contact AO) -> optional GodraysPass ->
 * single merged EffectPass (Selective HDR Bloom + AgX/ACES ToneMapping + SMAA + subtle Vignette).
 */
export class UltraPostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.composer = null;
    this.n8aoPass = null;
    this.godraysPass = null;
    this.effectPass = null;
    this.bloomEffect = null;
    this.toneEffect = null;
    this.smaaEffect = null;
    this.vignetteEffect = null;

    this.options = {
      n8ao: true,
      godrays: true,
      bloom: true,
      agx: true,
      aoRadius: 1.4,
      aoIntensity: 2.6,
      godrayColor: new THREE.Color('#ffe8c4'),
    };
  }

  rebuild(sunLight, opts = {}) {
    Object.assign(this.options, opts);
    this.dispose();

    const w = window.innerWidth;
    const h = window.innerHeight;

    // Renderer toneMapping must be NoToneMapping when postprocessing applies ToneMappingEffect
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });
    this.composer.setSize(w, h);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    if (this.options.n8ao) {
      this.n8aoPass = new N8AOPostPass(this.scene, this.camera, w, h);
      this.n8aoPass.configuration.aoRadius = this.options.aoRadius;
      this.n8aoPass.configuration.distanceFalloff = 1.0;
      this.n8aoPass.configuration.intensity = this.options.aoIntensity;
      this.n8aoPass.configuration.aoSamples = 12;
      this.n8aoPass.configuration.denoiseSamples = 6;
      this.n8aoPass.configuration.halfRes = true;
      this.n8aoPass.configuration.gammaCorrection = false;
      this.composer.addPass(this.n8aoPass);
    }

    if (this.options.godrays && sunLight && sunLight.castShadow) {
      this.godraysPass = new GodraysPass(sunLight, this.camera, {
        density: 1 / 185,
        maxDensity: 0.24,
        edgeStrength: 1.8,
        edgeRadius: 2.0,
        distanceAttenuation: 1.8,
        color: this.options.godrayColor,
        raymarchSteps: 36,
        blur: true,
        gammaCorrection: false,
      });
      this.composer.addPass(this.godraysPass);
    }

    const effects = [];

    if (this.options.bloom) {
      this.bloomEffect = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.05,
        luminanceSmoothing: 0.18,
        intensity: 0.55,
      });
      effects.push(this.bloomEffect);
    }

    this.toneEffect = new ToneMappingEffect({
      mode: this.options.agx ? ToneMappingMode.AGX : ToneMappingMode.ACES_FILMIC,
    });
    effects.push(this.toneEffect);

    this.vignetteEffect = new VignetteEffect({
      eskil: false,
      offset: 0.22,
      darkness: 0.28,
    });
    effects.push(this.vignetteEffect);

    this.smaaEffect = new SMAAEffect({
      preset: SMAAPreset.HIGH,
    });
    effects.push(this.smaaEffect);

    this.effectPass = new EffectPass(this.camera, ...effects);
    this.composer.addPass(this.effectPass);
  }

  setSize(w, h) {
    if (this.composer) {
      this.composer.setSize(w, h);
    }
  }

  render(dt) {
    if (this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.n8aoPass = null;
    this.godraysPass = null;
    this.effectPass = null;
    this.bloomEffect = null;
    this.toneEffect = null;
    this.smaaEffect = null;
    this.vignetteEffect = null;
  }
}
