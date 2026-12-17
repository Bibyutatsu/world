import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyStoneWeatheringShader } from './shaders.js';
import { applyPomWeatheringShader, createGothicWindowMaterial } from '../../ultra/materials.js';
import {
  createBeveledBox,
  applyTriangleTriplanarUvs,
  applyCylindricalUvs,
} from '../../ultra/csmHelper.js';

/**
 * Collects architectural geometry per material bucket, assigns uniform
 * per-triangle triplanar or seamless cylindrical UVs, and merges each bucket
 * into a single draw call.
 */
class GeometryBatcher {
  constructor() {
    this.buckets = new Map();
    this._mat4 = new THREE.Matrix4();
    this._quat = new THREE.Quaternion();
    this._euler = new THREE.Euler();
    this._pos = new THREE.Vector3();
    this._scale = new THREE.Vector3(1, 1, 1);
  }

  add(bucket, rawGeo, x, y, z, rx = 0, ry = 0, rz = 0, uvSpec = 4.2) {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();

    this._pos.set(x, y, z);
    this._euler.set(rx, ry, rz);
    this._quat.setFromEuler(this._euler);
    this._mat4.compose(this._pos, this._quat, this._scale);
    geo.applyMatrix4(this._mat4);

    if (geo.attributes.uv) {
      if (typeof uvSpec === 'object' && uvSpec !== null && uvSpec.cylindrical) {
        applyCylindricalUvs(
          geo,
          x,
          z,
          uvSpec.radius,
          uvSpec.tileMeters ?? 4.2,
          uvSpec.vSlopeScale ?? 1.0,
        );
      } else if (typeof uvSpec === 'number' && uvSpec > 0) {
        applyTriangleTriplanarUvs(geo, uvSpec);
      }
    }

    if (!this.buckets.has(bucket)) this.buckets.set(bucket, []);
    this.buckets.get(bucket).push(geo);
    rawGeo.dispose();
  }

  buildMesh(bucket, material, castShadow = true, receiveShadow = true) {
    const list = this.buckets.get(bucket);
    if (!list || list.length === 0) return null;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }
}

function createGablePrismGeometry(width, height, length, beveled = false) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(width * 0.5, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: beveled,
    bevelThickness: beveled ? 0.09 : 0,
    bevelSize: beveled ? 0.08 : 0,
    bevelSegments: beveled ? 1 : 1,
    steps: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

function createViaductWallGeometry(length, height, thickness, archCount = 7, beveled = false) {
  const halfL = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL, 0);
  shape.lineTo(halfL, height);
  shape.lineTo(-halfL, height);
  shape.closePath();

  const span = length / archCount;
  const archW = span * 0.58;
  const archH = height * 0.72;
  for (let i = 0; i < archCount; i++) {
    const cx = -halfL + (i + 0.5) * span;
    const hw = archW * 0.5;
    const hole = new THREE.Path();
    hole.moveTo(cx - hw, 0);
    hole.lineTo(cx - hw, archH * 0.62);
    hole.quadraticCurveTo(cx - hw * 0.4, archH * 0.96, cx, archH);
    hole.quadraticCurveTo(cx + hw * 0.4, archH * 0.96, cx + hw, archH * 0.62);
    hole.lineTo(cx + hw, 0);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: beveled,
    bevelThickness: beveled ? 0.08 : 0,
    bevelSize: beveled ? 0.07 : 0,
    bevelSegments: 1,
    curveSegments: beveled ? 14 : 10,
  });
  geo.translate(0, 0, -thickness * 0.5);
  return geo;
}

function createClockFaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1d1915';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 114);
  grad.addColorStop(0, '#efe0c0');
  grad.addColorStop(0.75, '#c49d5e');
  grad.addColorStop(1, '#4f3a1c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 110, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#2a1d10';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 104, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(a);
    ctx.fillStyle = '#23170b';
    ctx.fillRect(-3, -98, 6, 17);
    ctx.restore();
  }

  ctx.strokeStyle = '#1f1408';
  ctx.lineCap = 'round';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128, 56);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(180, 146);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildHogwartsCastle({ textures, sampleHeight, tier }) {
  const isUltra = tier?.id === 'pcUltra';
  const isLaptop = tier?.id === 'laptop';
  const useEnhanced = isUltra || isLaptop;
  const group = new THREE.Group();
  const b = new GeometryBatcher();
  const box = (w, h, d, bevel = 0.08) => (isUltra ? createBeveledBox(w, h, d, bevel, 1) : new THREE.BoxGeometry(w, h, d));
  const gable = (w, h, l) => createGablePrismGeometry(w, h, l, isUltra);
  const segs = isUltra ? 32 : isLaptop ? 28 : 20;

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneAlbedo,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.6 : 1.35, isUltra ? 1.6 : 1.35),
    roughnessMap: textures.stoneRoughness,
    roughness: 0.9,
    metalness: 0.03,
  });
  if (isUltra && textures.stoneHeight) {
    applyPomWeatheringShader(stoneMat, textures.stoneHeight, { pomScale: 0.038, pomSteps: 8, baseMossY: 26.5, mossAmount: 0.55 });
  } else {
    applyStoneWeatheringShader(stoneMat, { baseMossY: 26.5, mossAmount: 0.55 });
  }

  const slateMat = new THREE.MeshStandardMaterial({
    map: textures.slateAlbedo,
    normalMap: textures.slateNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.45 : 1.15, isUltra ? 1.45 : 1.15),
    roughnessMap: textures.slateRoughness,
    roughness: isUltra ? 0.72 : 0.62,
    metalness: 0.07,
  });
  if (isUltra && textures.slateHeight) {
    applyPomWeatheringShader(slateMat, textures.slateHeight, { pomScale: 0.03, pomSteps: 6, baseMossY: 22.0, mossAmount: 0.22 });
  } else {
    applyStoneWeatheringShader(slateMat, { baseMossY: 22.0, mossAmount: 0.22 });
  }

  const windowMat = useEnhanced
    ? createGothicWindowMaterial({ emissiveIntensity: 0.45 })
    : new THREE.MeshStandardMaterial({
        map: textures.windowAlbedo,
        emissiveMap: textures.windowEmissive,
        emissive: new THREE.Color('#ffba59'),
        emissiveIntensity: 0.0,
        roughness: 0.14,
        metalness: 0.5,
      });

  const cobbleMat = new THREE.MeshStandardMaterial({
    map: textures.cobbleAlbedo,
    normalMap: textures.cobbleNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: textures.cobbleRoughness,
    roughness: 0.88,
    metalness: 0.03,
  });
  if (isUltra && textures.stoneHeight) {
    applyPomWeatheringShader(cobbleMat, textures.stoneHeight, { pomScale: 0.025, pomSteps: 6, baseMossY: 24.0, mossAmount: 0.35 });
  } else {
    applyStoneWeatheringShader(cobbleMat, { baseMossY: 24.0, mossAmount: 0.35 });
  }

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    normalMap: textures.barkNormal,
    color: new THREE.Color('#6f5844'),
    roughness: 0.88,
    metalness: 0.04,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#23262b'),
    roughness: 0.48,
    metalness: 0.82,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfa144'),
    roughness: 0.25,
    metalness: 0.88,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7caab2'),
    roughness: 0.08,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.72,
    envMapIntensity: 1.8,
  });

  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffe0a3'),
    emissive: new THREE.Color('#ffaa3b'),
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });

  const baseY = 25.0;

  // Stone-framed recessed Gothic lancet window with center vertical mullion & pointed arch hood
  function addLancetWindow(x, y, z, rotY, width = 1.4, height = 3.6) {
    const dx = Math.sin(rotY);
    const dz = Math.cos(rotY);
    if (useEnhanced) {
      b.add('window', new THREE.PlaneGeometry(width, height), x + dx * 0.04, y, z + dz * 0.04, 0, rotY, 0, -1);
    } else {
      b.add('window', new THREE.BoxGeometry(width, height, 0.12), x, y, z, 0, rotY, 0, -1);
    }
    const rx = Math.cos(rotY) * (width * 0.5 + 0.12);
    const rz = -Math.sin(rotY) * (width * 0.5 + 0.12);
    b.add('stone', box(0.24, height + 0.3, 0.36, 0.04), x - rx + dx * 0.08, y, z - rz + dz * 0.08, 0, rotY, 0, 3.0);
    b.add('stone', box(0.24, height + 0.3, 0.36, 0.04), x + rx + dx * 0.08, y, z + rz + dz * 0.08, 0, rotY, 0, 3.0);
    if (width >= 1.3) {
      b.add('stone', box(0.14, height, 0.22, 0.025), x + dx * 0.07, y, z + dz * 0.07, 0, rotY, 0, 3.0);
    }
    if (useEnhanced && width > 2.4) {
      const mx = Math.cos(rotY) * (width * 0.25);
      const mz = -Math.sin(rotY) * (width * 0.25);
      b.add('stone', box(0.11, height, 0.2, 0.02), x - mx + dx * 0.07, y, z - mz + dz * 0.07, 0, rotY, 0, 3.0);
      b.add('stone', box(0.11, height, 0.2, 0.02), x + mx + dx * 0.07, y, z + mz + dz * 0.07, 0, rotY, 0, 3.0);
      b.add('stone', box(width, 0.14, 0.2, 0.02), x + dx * 0.07, y + height * 0.12, z + dz * 0.07, 0, rotY, 0, 3.0);
    }
    b.add('stone', box(width + 0.6, 0.28, 0.44, 0.04), x + dx * 0.1, y - height * 0.5 - 0.12, z + dz * 0.1, 0, rotY, 0, 3.0);
    if (useEnhanced) {
      b.add('stone', gable(width + 0.68, Math.min(1.15, width * 0.5), 0.42), x + dx * 0.09, y + height * 0.5 + 0.04, z + dz * 0.09, 0, rotY, 0, 3.0);
    } else {
      b.add('stone', new THREE.ConeGeometry((width + 0.55) * 0.65, 0.85, 4), x + dx * 0.08, y + height * 0.5 + 0.4, z + dz * 0.08, 0, rotY + Math.PI / 4, 0, 3.0);
    }
  }

  function addCorbelRings(x, y, z, topRadius, height = 3.2, rings = 4) {
    for (let i = 0; i < rings; i++) {
      const t = i / rings;
      const r = topRadius * (1.0 - t * 0.58);
      const ry = y - i * (height / rings);
      b.add('stone', new THREE.CylinderGeometry(r, r * 0.85, height / rings + 0.1, 16), x, ry, z, 0, 0, 0, {
        cylindrical: true,
        radius: r,
        tileMeters: 3.2,
      });
    }
  }

  function addCylBattlements(x, y, z, radius, count = 16) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      b.add(
        'stone',
        new THREE.BoxGeometry(0.95, 1.15, 0.65),
        x + Math.cos(a) * radius,
        y + 0.55,
        z + Math.sin(a) * radius,
        0,
        -a + Math.PI / 2,
        0,
        3.2,
      );
    }
  }

  function addFinial(x, apexY, z, h = 2.8) {
    b.add('iron', new THREE.CylinderGeometry(0.05, 0.12, h, 6), x, apexY + h * 0.5, z, 0, 0, 0, -1);
    b.add('iron', new THREE.OctahedronGeometry(0.24, 0), x, apexY + h * 0.68, z, 0, 0, 0, -1);
  }

  // Dormers recessed properly into conical slate slopes
  function addConicalDormers(x, coneBaseY, z, coneR, coneH, tiers = [0.26, 0.52]) {
    for (const t of tiers) {
      const ringR = coneR * (1.0 - t) - 0.15;
      const ringY = coneBaseY + coneH * t;
      const count = Math.max(5, Math.round(ringR * 1.05));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + t * 1.1;
        const dx = Math.cos(a) * ringR;
        const dz = Math.sin(a) * ringR;
        const rotY = Math.atan2(dx, dz);
        b.add('stone', new THREE.BoxGeometry(1.05, 1.45, 1.8), x + dx, ringY, z + dz, 0, rotY, 0, 2.5);
        b.add('slate', createGablePrismGeometry(1.2, 0.95, 2.0), x + dx, ringY + 0.72, z + dz, 0, rotY, 0, 2.2);
        b.add('window', new THREE.BoxGeometry(0.55, 0.85, 0.12), x + Math.cos(a) * (ringR + 0.88), ringY, z + Math.sin(a) * (ringR + 0.88), 0, rotY, 0, -1);
      }
    }
  }

  function addCylTower(x, baseElev, z, radius, height, roofH, opts = {}) {
    const embed = opts.embed ?? 12;
    const totalH = height + embed;

    b.add(
      'stone',
      new THREE.CylinderGeometry(radius, radius * 1.03, totalH, segs),
      x,
      baseElev + height * 0.5 - embed * 0.5,
      z,
      0,
      0,
      0,
      { cylindrical: true, radius, tileMeters: 4.5 },
    );

    // Cornice & string-course moldings
    b.add('stone', new THREE.CylinderGeometry(radius * 1.08, radius * 1.02, 1.3, segs), x, baseElev + height - 0.15, z, 0, 0, 0, {
      cylindrical: true,
      radius: radius * 1.05,
      tileMeters: 4.0,
    });
    b.add('stone', new THREE.CylinderGeometry(radius * 1.045, radius * 1.015, 0.65, segs), x, baseElev + height * 0.55, z, 0, 0, 0, {
      cylindrical: true,
      radius: radius * 1.03,
      tileMeters: 4.0,
    });

    if (opts.battlements !== false) {
      addCylBattlements(x, baseElev + height + 0.45, z, radius * 1.01, Math.max(10, Math.round(radius * 2.2)));
    }

    const coneBaseY = baseElev + height + 0.6;
    const coneSlope = Math.hypot(radius * 1.13, roofH) / Math.max(0.1, roofH);
    b.add('slate', new THREE.ConeGeometry(radius * 1.13, roofH, segs), x, coneBaseY + roofH * 0.5, z, 0, 0, 0, {
      cylindrical: true,
      radius: radius * 0.68,
      tileMeters: 3.2,
      vSlopeScale: coneSlope,
    });
    addFinial(x, coneBaseY + roofH, z, Math.max(1.8, roofH * 0.14));

    if (opts.dormers) {
      addConicalDormers(x, coneBaseY, z, radius * 1.12, roofH, opts.dormers);
    }

    const rings = opts.windowRings ?? 3;
    const perRing = opts.windowsPerRing ?? Math.max(6, Math.round(radius * 1.25));
    for (let r = 0; r < rings; r++) {
      const wy = baseElev + height * (0.28 + (r * 0.56) / Math.max(1, rings));
      for (let i = 0; i < perRing; i++) {
        if ((i + r) % 3 === 2 && radius < 7) continue;
        const a = (i / perRing) * Math.PI * 2 + r * 0.35;
        addLancetWindow(
          x + Math.sin(a) * (radius + 0.05),
          wy,
          z + Math.cos(a) * (radius + 0.05),
          a,
          radius > 8 ? 1.35 : 0.95,
          radius > 8 ? 3.5 : 2.6,
        );
      }
    }
  }

  function addSquareTower(x, baseElev, z, width, depth, height, roofH, opts = {}) {
    const embed = opts.embed ?? 12;
    const totalH = height + embed;

    b.add('stone', box(width, totalH, depth, 0.1), x, baseElev + height * 0.5 - embed * 0.5, z, 0, 0, 0, 4.5);

    const hw = width * 0.5;
    const hd = depth * 0.5;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.add('stone', box(1.15, totalH + 1.2, 1.15, 0.08), x + sx * hw, baseElev + height * 0.5 - embed * 0.5 + 0.6, z + sz * hd, 0, 0, 0, 4.0);
        b.add('stone', new THREE.ConeGeometry(0.75, 2.8, useEnhanced ? 8 : 4), x + sx * hw, baseElev + height + 2.4, z + sz * hd, 0, Math.PI / 4, 0, 3.0);
      }
    }

    b.add('stone', box(width * 1.07, 1.4, depth * 1.07, 0.1), x, baseElev + height + 0.3, z, 0, 0, 0, 4.0);

    const r = Math.hypot(width, depth) * 0.55;
    const roofBaseY = baseElev + height + 0.9;
    b.add('slate', new THREE.ConeGeometry(r, roofH, 4), x, roofBaseY + roofH * 0.5, z, 0, Math.PI / 4, 0, 3.2);
    addFinial(x, roofBaseY + roofH, z, 2.6);

    const levels = opts.levels ?? 2;
    const skipSouthUpper = opts.skipSouthUpper ?? false;
    for (let lv = 0; lv < levels; lv++) {
      const wy = baseElev + height * (0.4 + lv * 0.32);
      for (const side of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        if (skipSouthUpper && side === 0 && lv === levels - 1) continue;
        const dist = Math.abs(Math.cos(side)) > 0.5 ? hd : hw;
        for (const off of [-width * 0.22, width * 0.22]) {
          const rx = Math.sin(side) * dist + Math.cos(side) * off;
          const rz = Math.cos(side) * dist - Math.sin(side) * off;
          addLancetWindow(x + rx, wy, z + rz, side, 1.15, 3.1);
        }
      }
    }
  }

  // =========================================================================
  // 1. GRAND STAIRCASE TOWER ((-14, 25, -18))
  // =========================================================================
  const gsX = -14;
  const gsZ = -18;
  addCylTower(gsX, baseY, gsZ, 11.2, 42, 25, {
    windowRings: 4,
    windowsPerRing: 12,
    dormers: [0.22, 0.45, 0.68],
  });

  for (const angle of [0.4, 2.1, 3.8, 5.2]) {
    const tx = gsX + Math.cos(angle) * 10.6;
    const tz = gsZ + Math.sin(angle) * 10.6;
    addCorbelRings(tx, baseY + 23, tz, 2.5, 4.2, 4);
    addCylTower(tx, baseY + 24, tz, 2.4, 18, 9.5, {
      embed: 1,
      windowRings: 1,
      windowsPerRing: 4,
      battlements: false,
    });
  }

  // =========================================================================
  // 2. THE GREAT HALL ((-16, 25, 2))
  // =========================================================================
  const ghX = -16;
  const ghZ = 2;
  const ghW = 16.5;
  const ghH = 15.5;
  const ghL = 29;

  b.add('stone', box(ghW, ghH + 16, ghL, 0.12), ghX, baseY + ghH * 0.5 - 8.0, ghZ, 0, 0, 0, 4.5);
  b.add('slate', gable(ghW + 2.0, 10.5, ghL + 1.2), ghX, baseY + ghH, ghZ, 0, 0, 0, 3.2);
  b.add('stone', box(0.65, 0.85, ghL + 1.0, 0.06), ghX, baseY + ghH + 10.5, ghZ, 0, 0, 0, 3.0);

  for (let i = -2; i <= 2; i++) {
    const dz = ghZ + i * 5.4;
    for (const sx of [-1, 1]) {
      const dx = ghX + sx * (ghW * 0.26);
      const dy = baseY + ghH + 4.4;
      b.add('stone', box(1.1, 1.5, 1.4, 0.05), dx, dy, dz, 0, 0, 0, 2.5);
      b.add('slate', new THREE.ConeGeometry(0.85, 1.2, 4), dx, dy + 1.25, dz, 0, Math.PI / 4, 0, 2.5);
    }
  }

  addCylTower(ghX, baseY + ghH + 6.5, ghZ, 1.45, 7.2, 8.0, {
    embed: 2,
    windowRings: 1,
    windowsPerRing: 6,
    battlements: false,
  });

  for (let i = -3; i <= 3; i++) {
    const bz = ghZ + i * 4.4;
    for (const sx of [-1, 1]) {
      const bx = ghX + sx * (ghW * 0.5 + 0.75);
      b.add('stone', box(1.6, ghH + 14, 1.4, 0.09), bx, baseY + ghH * 0.5 - 6.5, bz, 0, 0, 0, 4.2);
      b.add('stone', new THREE.ConeGeometry(0.92, 3.6, useEnhanced ? 8 : 4), bx, baseY + ghH + 2.2, bz, 0, Math.PI / 4, 0, 3.0);
    }
    if (i < 3) {
      const wz = bz + 2.2;
      addLancetWindow(ghX - ghW * 0.5 - 0.05, baseY + 8.5, wz, -Math.PI / 2, 1.8, 6.2);
      addLancetWindow(ghX + ghW * 0.5 + 0.05, baseY + 8.5, wz, Math.PI / 2, 1.8, 6.2);
    }
  }
  addLancetWindow(ghX, baseY + 9.2, ghZ + ghL * 0.5 + 0.08, 0, 4.6, 7.6);
  addCylTower(ghX - ghW * 0.5, baseY, ghZ + ghL * 0.5, 2.2, 17, 7.5, { embed: 12, windowRings: 1 });
  addCylTower(ghX + ghW * 0.5, baseY, ghZ + ghL * 0.5, 2.2, 17, 7.5, { embed: 12, windowRings: 1 });

  // Lower Cloister Courtyard
  b.add('cobble', new THREE.BoxGeometry(16, 1.4, 14), -6, baseY - 2.2, 16, 0, 0, 0, 3.2);
  b.add('stone', new THREE.BoxGeometry(17, 16, 15), -6, baseY - 10.8, 16, 0, 0, 0, 4.5);
  b.add('stone', new THREE.BoxGeometry(1.4, 2.4, 14), -14, baseY - 0.6, 16, 0, 0, 0, 3.2);
  addCylTower(-14, baseY - 12, 23, 2.3, 15, 5.5, { embed: 8, windowRings: 1 });

  // =========================================================================
  // 3. ZIG-ZAG CLIFFSIDE STAIRCASE & BOATHOUSE (Grounded piers into cliff!)
  // =========================================================================
  const stairSegs = [
    { from: new THREE.Vector3(-14, 23.0, 22), to: new THREE.Vector3(-27, 14.5, 30) },
    { from: new THREE.Vector3(-27, 14.5, 30), to: new THREE.Vector3(-16, 7.5, 37) },
    { from: new THREE.Vector3(-16, 7.5, 37), to: new THREE.Vector3(-22, 2.2, 44) },
  ];
  for (const seg of stairSegs) {
    const mid = new THREE.Vector3().addVectors(seg.from, seg.to).multiplyScalar(0.5);
    const d = new THREE.Vector3().subVectors(seg.to, seg.from);
    const len = d.length();
    const yaw = Math.atan2(d.x, d.z);
    const pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z));
    // Deep masonry retaining wall anchored down into the rocky cliff
    b.add('stone', new THREE.BoxGeometry(3.2, 14.0, len + 1.2), mid.x, mid.y - 5.6, mid.z, pitch, yaw, 0, 4.0);
    b.add('slate', createGablePrismGeometry(3.6, 1.5, len + 1.0), mid.x, mid.y + 1.4, mid.z, pitch, yaw, 0, 3.0);
  }

  // Boathouse at (-22, 0.2, 48) with deep stone seawall
  const bhX = -22;
  const bhZ = 48;
  b.add('stone', new THREE.BoxGeometry(8.5, 8.2, 11.5), bhX, 1.8, bhZ, 0, 0.15, 0, 3.6);
  b.add('slate', createGablePrismGeometry(9.8, 4.8, 12.2), bhX, 5.9, bhZ, 0, 0.15, 0, 3.0);
  addLancetWindow(bhX + 4.3, 3.4, bhZ, Math.PI / 2 + 0.15, 1.2, 2.2);
  addLancetWindow(bhX - 4.3, 3.4, bhZ, -Math.PI / 2 + 0.15, 1.2, 2.2);
  b.add('wood', new THREE.BoxGeometry(4.0, 0.45, 14), bhX + 2.0, 0.55, bhZ + 12, 0, 0.15, 0, 2.5);
  for (let i = 0; i < 4; i++) {
    const lx = bhX + 1.2 + Math.sin(0.15) * (6 + i * 4.0);
    const lz = bhZ + 5.5 + Math.cos(0.15) * (6 + i * 4.0);
    b.add('wood', new THREE.CylinderGeometry(0.12, 0.15, 2.2, 6), lx, 1.5, lz, 0, 0, 0, 2.0);
    b.add('lantern', new THREE.SphereGeometry(0.22, 8, 8), lx, 2.7, lz, 0, 0, 0, -1);
  }

  // =========================================================================
  // 4. OPEN-ARCH STONE VIADUCT OVER SEA CHASM
  // =========================================================================
  const vStart = new THREE.Vector3(-4, 22.8, 17);
  const vEnd = new THREE.Vector3(26, 22.2, 14);
  const vMid = new THREE.Vector3().addVectors(vStart, vEnd).multiplyScalar(0.5);
  const vDelta = new THREE.Vector3().subVectors(vEnd, vStart);
  const vLen = vDelta.length();
  const vYaw = Math.atan2(vDelta.z, -vDelta.x);

  const viaductGeo = createViaductWallGeometry(vLen, 26.5, 6.2, 7, isUltra);
  b.add('stone', viaductGeo, vMid.x, -4.0, vMid.z, 0, vYaw, 0, 4.2);
  b.add('cobble', box(vLen, 0.8, 6.6, 0.06), vMid.x, 22.6, vMid.z, 0, vYaw, 0, 3.2);
  for (let p = 0; p < 12; p++) {
    const t = (p + 0.5) / 12;
    const px = THREE.MathUtils.lerp(vStart.x, vEnd.x, t);
    const pz = THREE.MathUtils.lerp(vStart.z, vEnd.z, t);
    const nx = -Math.sin(vYaw) * 3.1;
    const nz = Math.cos(vYaw) * 3.1;
    b.add('stone', new THREE.BoxGeometry(1.4, 1.3, 0.65), px + nx, 23.6, pz + nz, 0, vYaw, 0, 3.0);
    b.add('stone', new THREE.BoxGeometry(1.4, 1.3, 0.65), px - nx, 23.6, pz - nz, 0, vYaw, 0, 3.0);
    if (p % 3 === 1) {
      b.add('lantern', new THREE.SphereGeometry(0.2, 8, 8), px + nx, 24.6, pz + nz, 0, 0, 0, -1);
      b.add('lantern', new THREE.SphereGeometry(0.2, 8, 8), px - nx, 24.6, pz - nz, 0, 0, 0, -1);
    }
  }

  // =========================================================================
  // 5. EAST COURTYARD, TWIN BELL TOWERS, CLOCK TOWER & WOODEN BRIDGE
  // =========================================================================
  b.add('cobble', new THREE.BoxGeometry(26, 2.0, 22), 35, 22.0, 12, 0, 0, 0, 3.4);
  b.add('stone', new THREE.BoxGeometry(27, 15, 23), 35, 13.5, 12, 0, 0, 0, 4.5);
  b.add('stone', new THREE.BoxGeometry(20, 11, 6.2), 34, 22.5 + 5.5, 2, 0, 0, 0, 4.2);
  b.add('slate', createGablePrismGeometry(7.2, 4.4, 20), 34, 22.5 + 11.0, 2, 0, Math.PI / 2, 0, 3.2);
  addSquareTower(25, 22.5, 2, 7.2, 7.2, 27, 15, { levels: 2 });
  addSquareTower(25, 22.5, -15, 7.2, 7.2, 27, 15, { levels: 2 });

  // Clock Tower (omit South upper windows so Clock Dial sits cleanly inside its stone bezel!)
  const ctX = 45;
  const ctY = 22.5;
  const ctZ = 14;
  addSquareTower(ctX, ctY, ctZ, 11.0, 11.0, 31, 15.5, { levels: 2, skipSouthUpper: true });
  // Carved projecting stone clock housing
  b.add('stone', new THREE.CylinderGeometry(3.55, 3.55, 0.7, 24), ctX, ctY + 25.5, ctZ + 5.45, Math.PI / 2, 0, 0, 3.0);

  // Astronomy Tower cornice & battlements
  const astroBaseCorniceR = 7.9;
  // (also uses cylindrical UV on observatory deck below)

  // Covered Wooden Bridge spanning cleanly above the eastern gully
  const brStart = new THREE.Vector3(51, 22.5, 14);
  const brEnd = new THREE.Vector3(82, 18.2, 14);
  const brMid = new THREE.Vector3().addVectors(brStart, brEnd).multiplyScalar(0.5);
  const brDelta = new THREE.Vector3().subVectors(brEnd, brStart);
  const brLen = brDelta.length();
  const brYaw = Math.atan2(brDelta.x, brDelta.z);
  const brPitch = -Math.atan2(brDelta.y, Math.hypot(brDelta.x, brDelta.z));

  b.add('wood', new THREE.BoxGeometry(4.0, 3.6, brLen), brMid.x, brMid.y + 1.8, brMid.z, brPitch, brYaw, 0, 2.5);
  b.add('slate', createGablePrismGeometry(4.8, 2.5, brLen + 0.5), brMid.x, brMid.y + 3.6, brMid.z, brPitch, brYaw, 0, 3.0);
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    b.add(
      'wood',
      new THREE.BoxGeometry(3.2, 12, 1.1),
      THREE.MathUtils.lerp(brStart.x, brEnd.x, t),
      THREE.MathUtils.lerp(brStart.y, brEnd.y, t) - 5.5,
      THREE.MathUtils.lerp(brStart.z, brEnd.z, t),
      0,
      brYaw,
      0,
      2.5,
    );
  }

  // =========================================================================
  // 6. QUADRANGLE, ASTRONOMY TOWER & NORTH DEFENSE CLUSTER
  // =========================================================================
  b.add('stone', new THREE.BoxGeometry(24, 13, 8.5), 4, baseY + 6.5, -16, 0, -0.2, 0, 4.5);
  b.add('slate', createGablePrismGeometry(9.6, 5.8, 24), 4, baseY + 13.0, -16, 0, Math.PI / 2 - 0.2, 0, 3.2);
  for (let i = -2; i <= 2; i++) {
    addLancetWindow(4 + i * 4.2, baseY + 7.5, -11.7 - i * 0.85, -0.2, 1.3, 3.8);
  }

  b.add('cobble', new THREE.BoxGeometry(24, 1.2, 22), 10, baseY - 0.2, -26, 0, 0, 0, 3.4);
  b.add('stone', new THREE.BoxGeometry(26, 11.5, 4.4), 10, baseY + 5.7, -37, 0, 0, 0, 4.5);
  b.add('slate', createGablePrismGeometry(5.4, 3.8, 26), 10, baseY + 11.4, -37, 0, Math.PI / 2, 0, 3.2);

  const astroX = 8;
  const astroZ = -34;
  addCylTower(astroX, baseY, astroZ, 5.8, 54, 24, {
    windowRings: 4,
    windowsPerRing: 8,
    dormers: [0.3, 0.56],
  });
  b.add('stone', new THREE.CylinderGeometry(7.9, 6.1, 1.8, useEnhanced ? 28 : 20), astroX, baseY + 47.5, astroZ, 0, 0, 0, {
    cylindrical: true,
    radius: 7.0,
    tileMeters: 3.5,
  });
  addCylBattlements(astroX, baseY + 48.6, astroZ, 7.6, 16);

  addCylTower(-28, baseY, -28, 5.4, 32, 15.5, { windowRings: 3, dormers: [0.35] });
  addCylTower(-34, baseY, -10, 4.2, 24, 11.5, { windowRings: 2 });
  addCylTower(-4, baseY, -44, 4.8, 28, 14, { windowRings: 2 });
  addCylTower(24, baseY, -38, 5.0, 30, 14.5, { windowRings: 2 });

  // =========================================================================
  // 7. THE OWLERY ((-64, y, -52))
  // =========================================================================
  const owlY = sampleHeight(-64, -52);
  addCylTower(-64, owlY, -52, 4.2, 19, 10.5, { windowRings: 2 });

  // =========================================================================
  // 8. TERRACED HERBOLOGY GREENHOUSES (Seated cleanly on East terrace)
  // =========================================================================
  const greenhouseSpecs = [
    { x: 80, z: -18, w: 6.5, l: 17, h: 3.4 },
    { x: 88.5, z: -14, w: 6.5, l: 17, h: 3.4 },
    { x: 84, z: -3.5, w: 12, l: 6.0, h: 3.8 },
  ];
  for (const g of greenhouseSpecs) {
    const gy = Math.max(
      sampleHeight(g.x, g.z),
      sampleHeight(g.x, g.z - g.l * 0.4),
      sampleHeight(g.x, g.z + g.l * 0.4),
    );
    b.add('stone', new THREE.BoxGeometry(g.w + 0.6, 4.0, g.l + 0.6), g.x, gy - 0.5, g.z, 0, 0.15, 0, 3.2);
    b.add('glass', new THREE.BoxGeometry(g.w, g.h, g.l), g.x, gy + 1.5 + g.h * 0.5, g.z, 0, 0.15, 0, -1);
    b.add('glass', createGablePrismGeometry(g.w, 2.2, g.l), g.x, gy + 1.5 + g.h, g.z, 0, 0.15, 0, -1);
    b.add('iron', new THREE.BoxGeometry(0.18, 0.22, g.l + 0.2), g.x, gy + 1.5 + g.h + 2.2, g.z, 0, 0.15, 0, -1);
    for (let r = -2; r <= 2; r++) {
      const rz = g.z + r * (g.l * 0.22);
      b.add('iron', new THREE.BoxGeometry(g.w + 0.15, g.h + 0.1, 0.14), g.x, gy + 1.5 + g.h * 0.5, rz, 0, 0.15, 0, -1);
    }
  }

  const materialMap = {
    stone: [stoneMat, true, true],
    slate: [slateMat, true, true],
    window: [windowMat, false, false],
    cobble: [cobbleMat, false, true],
    wood: [woodMat, true, true],
    iron: [ironMat, true, false],
    glass: [glassMat, false, true],
    lantern: [lanternGlowMat, false, false],
  };

  for (const [key, [mat, cast, recv]] of Object.entries(materialMap)) {
    const mesh = b.buildMesh(key, mat, cast, recv);
    if (mesh) {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    }
  }

  // Clock Face seated inside stone bezel (zero intersecting windows)
  const clockTex = createClockFaceTexture();
  const clockMat = new THREE.MeshStandardMaterial({
    map: clockTex,
    emissiveMap: clockTex,
    emissive: new THREE.Color('#ffcf80'),
    emissiveIntensity: 0.12,
    roughness: 0.4,
  });
  const clockMesh = new THREE.Mesh(new THREE.CircleGeometry(3.15, 28), clockMat);
  clockMesh.position.set(ctX, ctY + 25.5, ctZ + 5.82);
  group.add(clockMesh);

  // Astronomy Tower Rotating Brass Astrolabe
  const orreryGroup = new THREE.Group();
  orreryGroup.position.set(astroX, baseY + 53.5, astroZ);
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.15, 10, 48), brassMat);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.12, 10, 42), brassMat);
  ring1.rotation.x = Math.PI * 0.36;
  ring2.rotation.y = Math.PI * 0.25;
  orreryGroup.add(ring1, ring2);
  group.add(orreryGroup);

  // Moored wooden boats at Boathouse pier
  const boatsGroup = new THREE.Group();
  const boatHullGeo = new THREE.CylinderGeometry(0.55, 0.38, 2.8, 8);
  boatHullGeo.rotateX(Math.PI / 2);
  boatHullGeo.scale(1.0, 0.55, 1.0);
  const boatLanternGeo = new THREE.SphereGeometry(0.16, 8, 8);

  const boats = [];
  for (let i = 0; i < 3; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(boatHullGeo, woodMat);
    const lantern = new THREE.Mesh(boatLanternGeo, lanternGlowMat);
    lantern.position.set(0, 0.5, 1.2);
    boat.add(hull, lantern);
    boat.position.set(-18 + i * 3.8, 0.18, 63 + (i % 2) * 3.2);
    boat.rotation.y = 0.2 + i * 0.16;
    boatsGroup.add(boat);
    boats.push({ mesh: boat, phase: i * 2.1, baseY: 0.18 });
  }
  group.add(boatsGroup);

  // Circling Owls around Owlery
  const owlCount = 16;
  const owlGeo = new THREE.ConeGeometry(0.22, 0.7, 4);
  owlGeo.rotateX(Math.PI / 2);
  const owlMat = new THREE.MeshStandardMaterial({ color: '#d8cfc4', roughness: 0.8 });
  const owlInst = new THREE.InstancedMesh(owlGeo, owlMat, owlCount);
  const owlDummy = new THREE.Object3D();
  const owlData = [];
  for (let i = 0; i < owlCount; i++) {
    owlData.push({
      angle: (i / owlCount) * Math.PI * 2,
      radius: 9 + (i % 4) * 3.5,
      height: owlY + 17 + (i % 5) * 3.2,
      speed: 0.34 + (i % 3) * 0.09,
    });
  }
  group.add(owlInst);

  const viaductLight = new THREE.PointLight('#ff9e3d', 0, 55, 1.8);
  viaductLight.position.set(vMid.x, 26, vMid.z);
  const boathouseLight = new THREE.PointLight('#ffaa44', 0, 42, 1.8);
  boathouseLight.position.set(bhX + 2, 4.2, bhZ + 12);
  const hallLight = new THREE.PointLight('#ffb152', 0, 65, 1.7);
  hallLight.position.set(ghX, baseY + 12, ghZ);
  group.add(viaductLight, boathouseLight, hallLight);

  let lightScale = 0;

  return {
    group,
    materials: { windowMat, lanternGlowMat },
    update(dt, elapsed) {
      ring1.rotation.z += dt * 0.25;
      ring2.rotation.x += dt * 0.18;
      if (useEnhanced && windowMat.uniforms) {
        windowMat.uniforms.uTime.value = elapsed;
      }

      for (const bItem of boats) {
        bItem.mesh.position.y = bItem.baseY + Math.sin(elapsed * 1.6 + bItem.phase) * 0.08;
        bItem.mesh.rotation.z = Math.sin(elapsed * 1.2 + bItem.phase) * 0.035;
      }

      for (let i = 0; i < owlCount; i++) {
        const o = owlData[i];
        const a = o.angle + elapsed * o.speed;
        const ox = -64 + Math.cos(a) * o.radius;
        const oz = -52 + Math.sin(a) * o.radius;
        const oy = o.height + Math.sin(elapsed * 2.2 + i) * 1.1;
        owlDummy.position.set(ox, oy, oz);
        owlDummy.rotation.set(0, -a, Math.sin(elapsed * 7 + i) * 0.18);
        owlDummy.updateMatrix();
        owlInst.setMatrixAt(i, owlDummy.matrix);
      }
      owlInst.instanceMatrix.needsUpdate = true;

      if (lightScale > 0.05) {
        const flicker = 1.0 + Math.sin(elapsed * 7.3) * 0.06 + Math.cos(elapsed * 11.1) * 0.04;
        viaductLight.intensity = 135 * lightScale * flicker;
        boathouseLight.intensity = 105 * lightScale * flicker;
        hallLight.intensity = 160 * lightScale;
      } else {
        viaductLight.intensity = 0;
        boathouseLight.intensity = 0;
        hallLight.intensity = 0;
      }
    },
    setAtmosphere(cfg) {
      if (useEnhanced && windowMat.uniforms) {
        windowMat.uniforms.uEmissiveIntensity.value = Math.max(0.45, cfg.windowEmissive);
        windowMat.uniforms.uSkyTint.value.copy(cfg.hemiSky);
      } else {
        windowMat.emissiveIntensity = cfg.windowEmissive;
      }
      lanternGlowMat.emissiveIntensity = cfg.windowEmissive > 0.1 ? cfg.windowEmissive * 1.35 : 0.45;
      clockMat.emissiveIntensity = cfg.windowEmissive > 0.1 ? 1.5 : 0.12;
      lightScale = cfg.windowEmissive > 0.1 ? 1.0 : 0.0;
    },
  };
}
