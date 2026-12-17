/**
 * Detects device compute capability and returns tuned rendering presets
 * for Laptop Ultra vs Mobile Fast tiers — targeting 60 FPS across both.
 */

export const TIER_PRESETS = {
  pcUltra: {
    id: 'pcUltra',
    label: 'PC Ultra',
    maxDpr: 1.25,
    shadows: true,
    shadowMapSize: 2048,
    csmCascades: 3,
    postProcessing: 'ultra',
    waterQuality: 'cinematic',
    forestCount: 3600,
    grassCount: 14000,
    mistLayers: 14,
    starCount: 2200,
    antialias: true,
  },
  laptop: {
    id: 'laptop',
    label: 'Laptop Ultra',
    maxDpr: 1.15,
    shadows: true,
    shadowMapSize: 1536,
    postProcessing: false, // Direct hardware MSAA + ACESFilmic gives crispest image cleanly on laptops
    waterQuality: 'ultra',
    forestCount: 2800,
    grassCount: 4500,
    mistLayers: 8,
    starCount: 1200,
    antialias: true,
  },
  mobile: {
    id: 'mobile',
    label: 'Mobile Fast',
    maxDpr: 1.25,
    shadows: false,
    shadowMapSize: 512,
    postProcessing: false,
    waterQuality: 'fast',
    forestCount: 1400,
    grassCount: 800,
    mistLayers: 5,
    starCount: 550,
    antialias: false,
  },
};

export function detectDeviceTier() {
  if (typeof window === 'undefined') return 'laptop';

  const ua = navigator.userAgent || '';
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const hasTouch = navigator.maxTouchPoints > 0;
  const smallViewport = Math.min(window.innerWidth, window.innerHeight) < 760;
  const lowCores = (navigator.hardwareConcurrency || 8) <= 4;
  const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 4;

  if (isMobileUa || (hasTouch && smallViewport) || (lowCores && lowMem)) {
    return 'mobile';
  }
  return 'laptop';
}

export function resolveTierPreset(mode = 'auto') {
  const tierId = mode === 'auto' ? detectDeviceTier() : mode;
  return TIER_PRESETS[tierId] || TIER_PRESETS.laptop;
}
