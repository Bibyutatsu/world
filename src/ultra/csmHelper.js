import * as THREE from 'three';

/**
 * Attaches Three.js CSM to a material without overwriting any existing
 * onBeforeCompile hook (such as POM, triplanar cliffs, or wind sway).
 */
export function setupMaterialCsmSafe(csmInstance, material) {
  if (!csmInstance || !material) return;
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) return;

  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;

  csmInstance.setupMaterial(material);
  const csmCompile = material.onBeforeCompile;

  material.onBeforeCompile = function (shader, rendererRef) {
    if (csmCompile) csmCompile.call(this, shader, rendererRef);
    if (prevCompile) prevCompile.call(this, shader, rendererRef);
  };

  material.customProgramCacheKey = () => {
    const base = prevKey ? prevKey.call(material) : '';
    return `${base}_csm_${csmInstance.cascades}_${csmInstance.fade ? 1 : 0}`;
  };
}

export function applyCsmToHierarchy(csmInstance, root) {
  if (!csmInstance || !root) return;
  const visited = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!visited.has(m)) {
        visited.add(m);
        setupMaterialCsmSafe(csmInstance, m);
      }
    }
  });
}

export function createBeveledBox(w, h, d, bevel = 0.08, bevelSegs = 1) {
  const hw = Math.max(0.02, w * 0.5 - bevel);
  const hh = Math.max(0.02, h * 0.5 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevelSegs,
    steps: 1,
  });
  geo.translate(0, 0, -(d - bevel * 2) * 0.5);
  return geo;
}
