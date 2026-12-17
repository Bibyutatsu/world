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

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();

/**
 * Assigns world-space triplanar UVs ONCE PER TRIANGLE using the geometric face normal.
 * Prevents adjacent vertices on 45-deg bevels or 4-sided cone pinnacles from choosing
 * different projection planes and smearing textures into vertical/diagonal streaks.
 */
export function applyTriangleTriplanarUvs(geo, tileMeters = 3.2) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return;
  const inv = 1.0 / tileMeters;

  for (let i = 0; i + 2 < pos.count; i += 3) {
    _v0.fromBufferAttribute(pos, i);
    _v1.fromBufferAttribute(pos, i + 1);
    _v2.fromBufferAttribute(pos, i + 2);
    _e1.subVectors(_v1, _v0);
    _e2.subVectors(_v2, _v0);
    _fn.crossVectors(_e1, _e2);

    const ax = Math.abs(_fn.x);
    const ay = Math.abs(_fn.y);
    const az = Math.abs(_fn.z);

    if (ay >= ax && ay >= az) {
      uv.setXY(i, _v0.x * inv, _v0.z * inv);
      uv.setXY(i + 1, _v1.x * inv, _v1.z * inv);
      uv.setXY(i + 2, _v2.x * inv, _v2.z * inv);
    } else if (ax >= az) {
      uv.setXY(i, _v0.z * inv, _v0.y * inv);
      uv.setXY(i + 1, _v1.z * inv, _v1.y * inv);
      uv.setXY(i + 2, _v2.z * inv, _v2.y * inv);
    } else {
      uv.setXY(i, _v0.x * inv, _v0.y * inv);
      uv.setXY(i + 1, _v1.x * inv, _v1.y * inv);
      uv.setXY(i + 2, _v2.x * inv, _v2.y * inv);
    }
  }
  uv.needsUpdate = true;
}

/**
 * Assigns seamless 360-degree cylindrical/conical UVs around (cx, cz) per triangle,
 * unwrapping seam crossings so masonry & slate courses wrap cleanly around round towers
 * and conical roofs with zero vertical bands.
 */
export function applyCylindricalUvs(geo, cx, cz, refRadius, tileMeters = 3.5, vSlopeScale = 1.0) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return;

  const inv = 1.0 / tileMeters;
  // Snap integer tile repeats around circumference so the 360-deg wrap aligns perfectly
  const circRepeats = Math.max(2, Math.round((2 * Math.PI * Math.max(0.8, refRadius)) * inv));
  const twoPi = Math.PI * 2;

  for (let i = 0; i + 2 < pos.count; i += 3) {
    _v0.fromBufferAttribute(pos, i);
    _v1.fromBufferAttribute(pos, i + 1);
    _v2.fromBufferAttribute(pos, i + 2);
    _e1.subVectors(_v1, _v0);
    _e2.subVectors(_v2, _v0);
    _fn.crossVectors(_e1, _e2).normalize();

    // Flat top/bottom cap disks use planar XZ UVs
    if (Math.abs(_fn.y) > 0.88) {
      uv.setXY(i, _v0.x * inv, _v0.z * inv);
      uv.setXY(i + 1, _v1.x * inv, _v1.z * inv);
      uv.setXY(i + 2, _v2.x * inv, _v2.z * inv);
      continue;
    }

    let a0 = Math.atan2(_v0.z - cz, _v0.x - cx);
    let a1 = Math.atan2(_v1.z - cz, _v1.x - cx);
    let a2 = Math.atan2(_v2.z - cz, _v2.x - cx);

    // Handle cone apex vertex where dx==0 && dz==0 by matching centroid angle
    const r0 = Math.hypot(_v0.x - cx, _v0.z - cz);
    const r1 = Math.hypot(_v1.x - cx, _v1.z - cz);
    const r2 = Math.hypot(_v2.x - cx, _v2.z - cz);
    if (r0 < 1e-4) a0 = (a1 + a2) * 0.5;
    if (r1 < 1e-4) a1 = a0;
    if (r2 < 1e-4) a2 = a0;

    // Unwrap angles relative to a0 across -PI/+PI seam
    while (a1 - a0 > Math.PI) a1 -= twoPi;
    while (a1 - a0 < -Math.PI) a1 += twoPi;
    while (a2 - a0 > Math.PI) a2 -= twoPi;
    while (a2 - a0 < -Math.PI) a2 += twoPi;

    uv.setXY(i, (a0 / twoPi) * circRepeats, _v0.y * inv * vSlopeScale);
    uv.setXY(i + 1, (a1 / twoPi) * circRepeats, _v1.y * inv * vSlopeScale);
    uv.setXY(i + 2, (a2 / twoPi) * circRepeats, _v2.y * inv * vSlopeScale);
  }
  uv.needsUpdate = true;
}
