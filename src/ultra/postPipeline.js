import * as THREE from 'three';
import {
  Effect,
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
 * NaN-safe linear contrast, brightness, and saturation grade for AgX output.
 * Avoids BrightnessContrastEffect/HueSaturationEffect's sRGBToLinear pow(negative, 2.4) NaN trap on dark foliage.
 */
class AgxGradeEffect extends Effect {
  constructor({ brightness = -0.012, contrast = 1.16, saturation = 1.15 } = {}) {
    super(
      'AgxGradeEffect',
      /* glsl */ `
        uniform float brightness;
        uniform float contrast;
        uniform float saturation;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 c = max(inputColor.rgb, vec3(0.0));
          // sqrt / square approximates gamma 2.0 pivot with zero pow(<=0) undefined behavior
          vec3 g = sqrt(c);
          g = clamp((g - 0.5) * contrast + 0.5 + brightness, vec3(0.0), vec3(1.0));
          c = g * g;
          float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = clamp(mix(vec3(luma), c, saturation), vec3(0.0), vec3(1.0));
          outputColor = vec4(c, inputColor.a);
        }
      `,
      {
        uniforms: new Map([
          ['brightness', new THREE.Uniform(brightness)],
          ['contrast', new THREE.Uniform(contrast)],
          ['saturation', new THREE.Uniform(saturation)],
        ]),
      },
    );
  }
}

/**
 * Track A PC Ultra post-processing pipeline:
 * RenderPass -> N8AOPostPass (half-res contact AO) -> optional GodraysPass ->
 * single merged EffectPass (Selective HDR Bloom + AgX ToneMapping + Contrast/Sat Grading + Vignette + SMAA).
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

    this.options = {
      n8ao: true,
      godrays: false,
      bloom: true,
      agx: true,
      smaa: true,
      aoRadius: 1.4,
      aoIntensity: 2.3,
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
        density: 1 / 240,
        maxDensity: 0.12,
        edgeStrength: 1.8,
        edgeRadius: 2.0,
        distanceAttenuation: 2.5,
        color: this.options.godrayColor,
        raymarchSteps: 32,
        blur: true,
        gammaCorrection: false,
      });
      this.composer.addPass(this.godraysPass);
    }

    const effects = [];

    if (this.options.bloom) {
      effects.push(
        new BloomEffect({
          mipmapBlur: true,
          luminanceThreshold: 1.08,
          luminanceSmoothing: 0.18,
          intensity: 0.48,
        }),
      );
    }

    effects.push(
      new ToneMappingEffect({
        mode: this.options.agx ? ToneMappingMode.AGX : ToneMappingMode.ACES_FILMIC,
      }),
    );

    if (this.options.agx) {
      // Compensate AgX's flatter shadow/midtone contrast & saturation safely in linear space
      effects.push(
        new AgxGradeEffect({
          brightness: -0.012,
          contrast: 1.16,
          saturation: 1.15,
        }),
      );
    }

    effects.push(
      new VignetteEffect({
        eskil: false,
        offset: 0.25,
        darkness: 0.22,
      }),
    );

    if (this.options.smaa) {
      effects.push(
        new SMAAEffect({
          preset: SMAAPreset.MEDIUM,
        }),
      );
    }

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
    this.n8aoPass?.dispose?.();
    this.godraysPass?.dispose?.();
    this.effectPass?.dispose?.();
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.n8aoPass = null;
    this.godraysPass = null;
    this.effectPass = null;
  }
}
