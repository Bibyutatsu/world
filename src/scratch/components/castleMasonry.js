import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyStoneWeatheringShader } from '../../scenes/hogwarts/shaders.js';
import { applyPomWeatheringShader, createGothicWindowMaterial, loadUltraTexture } from '../../ultra/materials.js';

function applyWorldTriplanarUvs(geo, tileMeters = 3.2) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!uv) return;
  const inv = 1.0 / tileMeters;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, px * inv, pz * inv);
    else if (ax >= az) uv.setXY(i, pz * inv, py * inv);
    else uv.setXY(i, px * inv, py * inv);
  }
}

class Batcher {
  constructor() {
    this.buckets = new Map();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }
  add(bucket, rawGeo, x, y, z, rx = 0, ry = 0, rz = 0, tileMeters = 3.2) {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    this._p.set(x, y, z);
    this._e.set(rx, ry, rz);
    this._q.setFromEuler(this._e);
    this._m.compose(this._p, this._q, this._s);
    g.applyMatrix4(this._m);
    if (tileMeters > 0) applyWorldTriplanarUvs(g, tileMeters);
    if (!this.buckets.has(bucket)) this.buckets.set(bucket, []);
    this.buckets.get(bucket).push(g);
    rawGeo.dispose();
  }
  build(bucket, mat, cast = true, receive = true) {
    const list = this.buckets.get(bucket);
    if (!list?.length) return null;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }
}

function createBeveledBox(w, h, d, bevel = 0.08, bevelSegs = 2) {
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

function createGableGeo(width, height, length, beveled = false) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(width * 0.5, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: beveled,
    bevelThickness: beveled ? 0.1 : 0,
    bevelSize: beveled ? 0.08 : 0,
    bevelSegments: beveled ? 2 : 1,
    steps: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

export async function createCastleMasonryComponent({ mode, atmoCfg }) {
  const group = new THREE.Group();
  const loader = new THREE.TextureLoader();
  const isUltra = mode === 'ultra';

  const [
    stoneAlbedo,
    stoneNormal,
    stoneRough,
    stoneHeight,
    slateAlbedo,
    slateNormal,
    slateRough,
    slateHeight,
    cobbleAlbedo,
    cobbleNormal,
    cobbleRough,
    windowAlbedo,
    windowEmissive,
  ] = await Promise.all([
    loadUltraTexture(loader, './textures/stone_albedo.jpg', { srgb: true }),
    loadUltraTexture(loader, './textures/stone_normal.jpg'),
    loadUltraTexture(loader, './textures/stone_roughness.jpg'),
    loadUltraTexture(loader, './textures/ultra/stone_height.png'),
    loadUltraTexture(loader, './textures/slate_albedo.jpg', { srgb: true }),
    loadUltraTexture(loader, './textures/slate_normal.jpg'),
    loadUltraTexture(loader, './textures/slate_roughness.jpg'),
    loadUltraTexture(loader, './textures/ultra/slate_height.png'),
    loadUltraTexture(loader, './textures/cobble_albedo.jpg', { srgb: true }),
    loadUltraTexture(loader, './textures/cobble_normal.jpg'),
    loadUltraTexture(loader, './textures/cobble_roughness.jpg'),
    loadUltraTexture(loader, './textures/window_albedo.png', { srgb: true, clamp: true }),
    loadUltraTexture(loader, './textures/window_emissive.png', { srgb: true, clamp: true }),
  ]);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneAlbedo,
    normalMap: stoneNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.65 : 1.35, isUltra ? 1.65 : 1.35),
    roughnessMap: stoneRough,
    roughness: 0.9,
    metalness: 0.03,
  });

  const slateMat = new THREE.MeshStandardMaterial({
    map: slateAlbedo,
    normalMap: slateNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.55 : 1.15, isUltra ? 1.55 : 1.15),
    roughnessMap: slateRough,
    roughness: isUltra ? 0.72 : 0.62,
    metalness: 0.06,
  });

  const cobbleMat = new THREE.MeshStandardMaterial({
    map: cobbleAlbedo,
    normalMap: cobbleNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: cobbleRough,
    roughness: 0.88,
    metalness: 0.03,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: '#252930',
    roughness: 0.42,
    metalness: 0.85,
  });

  if (isUltra) {
    applyPomWeatheringShader(stoneMat, stoneHeight, { pomScale: 0.042, pomSteps: 10, baseMossY: 2.2, mossAmount: 0.55 });
    applyPomWeatheringShader(slateMat, slateHeight, { pomScale: 0.032, pomSteps: 8, baseMossY: 1.0, mossAmount: 0.25 });
    applyPomWeatheringShader(cobbleMat, stoneHeight, { pomScale: 0.03, pomSteps: 8, baseMossY: 1.5, mossAmount: 0.38 });
  } else {
    applyStoneWeatheringShader(stoneMat, { baseMossY: 2.2, mossAmount: 0.55 });
    applyStoneWeatheringShader(slateMat, { baseMossY: 1.0, mossAmount: 0.22 });
    applyStoneWeatheringShader(cobbleMat, { baseMossY: 1.5, mossAmount: 0.35 });
  }

  const windowMat = isUltra
    ? createGothicWindowMaterial({ emissiveIntensity: Math.max(0.4, atmoCfg.windowEmissive) })
    : new THREE.MeshStandardMaterial({
        map: windowAlbedo,
        emissiveMap: windowEmissive,
        emissive: new THREE.Color('#ffba59'),
        emissiveIntensity: atmoCfg.windowEmissive,
        roughness: 0.14,
        metalness: 0.5,
      });

  const b = new Batcher();
  const box = (w, h, d) => (isUltra ? createBeveledBox(w, h, d, 0.09, 2) : new THREE.BoxGeometry(w, h, d));

  // Courtyard cobblestone plinth
  b.add('cobble', box(34, 1.4, 28), 0, -0.7, 0, 0, 0, 0, 3.6);

  // Great Hall Wing
  const hallW = 11.5;
  const hallH = 12.2;
  const hallL = 20.5;
  b.add('stone', box(hallW, hallH, hallL), 0, hallH * 0.5, 0, 0, 0, 0, 3.4);
  b.add('slate', createGableGeo(hallW + 1.2, 6.2, hallL + 1.0, isUltra), 0, hallH - 0.1, 0, 0, 0, 0, 3.2);

  if (isUltra) {
    // Copper/lead ridge beam + finial spires on roof crest
    b.add('iron', createBeveledBox(0.36, 0.42, hallL + 1.2, 0.05, 1), 0, hallH + 6.1, 0, 0, 0, 0, -1);
    for (const rz of [-hallL * 0.48, 0, hallL * 0.48]) {
      b.add('iron', new THREE.CylinderGeometry(0.05, 0.14, 2.2, 8), 0, hallH + 7.2, rz, 0, 0, 0, -1);
      b.add('iron', new THREE.OctahedronGeometry(0.22, 0), 0, hallH + 7.9, rz, 0, 0, 0, -1);
    }
    // Stone plinth water-table molding around Hall base
    b.add('stone', createBeveledBox(hallW + 0.65, 1.35, hallL + 0.65, 0.14, 2), 0, 0.68, 0, 0, 0, 0, 3.2);
  }

  // Stepped Gothic Buttresses + Pinnacles along both sides
  for (let i = -2; i <= 2; i++) {
    const z = i * 4.2;
    for (const side of [-1, 1]) {
      const bx = side * (hallW * 0.5 + 0.55);
      b.add('stone', box(1.15, hallH * 0.92, 0.95), bx, hallH * 0.46, z, 0, 0, 0, 3.0);
      if (isUltra) {
        // Stepped lower buttress tier + chamfered stone pinnacle cap
        b.add('stone', createBeveledBox(1.55, 5.4, 1.25, 0.1, 2), bx + side * 0.22, 2.7, z, 0, 0, 0, 3.0);
        b.add('stone', new THREE.ConeGeometry(0.66, 2.35, 8), bx, hallH + 0.9, z, 0, Math.PI / 8, 0, 2.8);
      } else {
        b.add('stone', new THREE.ConeGeometry(0.62, 2.0, 4), bx, hallH + 0.7, z, 0, Math.PI / 4, 0, 2.8);
      }
    }
  }

  // Gothic Lancet Windows (recessed with tracery in Ultra vs flat box in Legacy)
  function addWindow(x, y, z, rotY, w, h) {
    const dx = Math.sin(rotY);
    const dz = Math.cos(rotY);
    if (isUltra) {
      // Recessed glowing glass pane
      b.add('window', new THREE.PlaneGeometry(w, h), x + dx * 0.04, y, z + dz * 0.04, 0, rotY, 0, -1);
      // Deep stone jambs, sill, pointed arch hood, and 3D Y-tracery mullions
      const rx = Math.cos(rotY) * (w * 0.5 + 0.14);
      const rz = -Math.sin(rotY) * (w * 0.5 + 0.14);
      b.add('stone', createBeveledBox(0.28, h + 0.45, 0.46, 0.05, 1), x - rx + dx * 0.14, y, z - rz + dz * 0.14, 0, rotY, 0, 2.6);
      b.add('stone', createBeveledBox(0.28, h + 0.45, 0.46, 0.05, 1), x + rx + dx * 0.14, y, z + rz + dz * 0.14, 0, rotY, 0, 2.6);
      b.add('stone', createBeveledBox(w + 0.65, 0.34, 0.54, 0.06, 1), x + dx * 0.16, y - h * 0.5 - 0.14, z + dz * 0.16, 0, rotY, 0, 2.6);
      // Pointed gothic arch hood + transom
      b.add('stone', createGableGeo(w + 0.72, Math.min(1.25, w * 0.52), 0.52, true), x + dx * 0.16, y + h * 0.5 + 0.05, z + dz * 0.16, 0, rotY, 0, 2.6);
      b.add('stone', createBeveledBox(0.14, h, 0.24, 0.03, 1), x + dx * 0.1, y, z + dz * 0.1, 0, rotY, 0, 2.6);
      if (w > 2.0) {
        // Extra side mullions + transom bar on Great End Window
        const mx = Math.cos(rotY) * (w * 0.25);
        const mz = -Math.sin(rotY) * (w * 0.25);
        b.add('stone', createBeveledBox(0.12, h, 0.22, 0.03, 1), x - mx + dx * 0.1, y, z - mz + dz * 0.1, 0, rotY, 0, 2.6);
        b.add('stone', createBeveledBox(0.12, h, 0.22, 0.03, 1), x + mx + dx * 0.1, y, z + mz + dz * 0.1, 0, rotY, 0, 2.6);
        b.add('stone', createBeveledBox(w, 0.14, 0.22, 0.03, 1), x + dx * 0.1, y + h * 0.12, z + dz * 0.1, 0, rotY, 0, 2.6);
      }
    } else {
      b.add('window', new THREE.BoxGeometry(w, h, 0.12), x + dx * 0.05, y, z + dz * 0.05, 0, rotY, 0, -1);
    }
  }

  for (let i = -1; i <= 1; i++) {
    addWindow(-hallW * 0.5 - 0.02, 6.2, i * 4.2 + 2.1, -Math.PI / 2, 1.35, 5.4);
    addWindow(hallW * 0.5 + 0.02, 6.2, i * 4.2 + 2.1, Math.PI / 2, 1.35, 5.4);
  }
  addWindow(0, 6.6, hallL * 0.5 + 0.03, 0, 4.2, 6.8);

  // Corner Turret + Conical Spire
  const tx = -7.8;
  const tz = 9.8;
  const segs = isUltra ? 36 : 16;
  b.add('stone', new THREE.CylinderGeometry(3.2, 3.6, 17.5, segs), tx, 8.75, tz, 0, 0, 0, 3.4);
  b.add('stone', new THREE.CylinderGeometry(3.55, 3.25, 1.2, segs), tx, 17.8, tz, 0, 0, 0, 3.2);
  b.add('slate', new THREE.ConeGeometry(3.85, 8.4, segs), tx, 22.5, tz, 0, 0, 0, 3.0);
  if (isUltra) {
    // Battlements + corbel rings + roof dormers
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      b.add('stone', createBeveledBox(0.85, 1.1, 0.58, 0.06, 1), tx + Math.cos(a) * 3.32, 18.85, tz + Math.sin(a) * 3.32, 0, -a + Math.PI / 2, 0, 3.0);
      b.add('stone', createBeveledBox(0.32, 0.65, 0.48, 0.04, 1), tx + Math.cos(a) * 3.25, 17.1, tz + Math.sin(a) * 3.25, 0, -a + Math.PI / 2, 0, 2.8);
    }
    b.add('iron', new THREE.CylinderGeometry(0.05, 0.14, 2.6, 8), tx, 28.0, tz, 0, 0, 0, -1);
    // Conical spire dormers
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const dx = Math.cos(a) * 2.55;
      const dz = Math.sin(a) * 2.55;
      const ry = Math.atan2(dx, dz);
      b.add('stone', createBeveledBox(1.05, 1.45, 1.5, 0.05, 1), tx + dx, 19.6, tz + dz, 0, ry, 0, 2.6);
      b.add('slate', createGableGeo(1.25, 0.9, 1.6, true), tx + dx, 20.3, tz + dz, 0, ry, 0, 2.6);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + 0.35;
    addWindow(tx + Math.sin(a) * 3.34, 12.2, tz + Math.cos(a) * 3.34, a, 0.95, 2.4);
  }

  for (const [key, mat] of [
    ['stone', stoneMat],
    ['slate', slateMat],
    ['cobble', cobbleMat],
    ['window', windowMat],
    ['iron', ironMat],
  ]) {
    const m = b.build(key, mat, key !== 'window', true);
    if (m) group.add(m);
  }

  return {
    group,
    cameraPreset: {
      position: new THREE.Vector3(18, 13, 24),
      target: new THREE.Vector3(-1, 8, 2),
    },
    notes: isUltra
      ? 'PC Ultra: Beveled stone extrusions, 3D lancet tracery, Frankot-Chellappa POM mortar depth, & interior candlelight parallax.'
      : 'Legacy: Sharp un-beveled Box/Cylinder primitives, flat window PNG, and basic weathering without POM or AO.',
    setAtmosphere(cfg) {
      if (isUltra) {
        windowMat.uniforms.uEmissiveIntensity.value = Math.max(0.45, cfg.windowEmissive);
        windowMat.uniforms.uSkyTint.value.copy(cfg.hemiSky);
      } else {
        windowMat.emissiveIntensity = cfg.windowEmissive;
      }
    },
    update(_dt, elapsed) {
      if (isUltra && windowMat.uniforms) {
        windowMat.uniforms.uTime.value = elapsed;
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
