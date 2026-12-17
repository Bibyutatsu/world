import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  applyObsidianWeatheringShader,
  createContainmentShieldMaterial,
} from './shaders.js';

/**
 * Collects architectural geometry per material bucket, computes uniform world-space
 * triplanar UVs, and merges each bucket into a single draw call.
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

  add(bucket, rawGeo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, tileMeters = 5.0) {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();

    this._pos.set(x, y, z);
    this._euler.set(rx, ry, rz);
    this._quat.setFromEuler(this._euler);
    this._mat4.compose(this._pos, this._quat, this._scale);
    geo.applyMatrix4(this._mat4);

    if (tileMeters > 0) {
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      if (!geo.attributes.uv) {
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
      }
      const uv = geo.attributes.uv;
      const inv = 1.0 / tileMeters;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const ax = Math.abs(norm.getX(i));
        const ay = Math.abs(norm.getY(i));
        const az = Math.abs(norm.getZ(i));
        if (ay >= ax && ay >= az) {
          uv.setXY(i, px * inv, pz * inv);
        } else if (ax >= az) {
          uv.setXY(i, pz * inv, py * inv);
        } else {
          uv.setXY(i, px * inv, py * inv);
        }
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

/**
 * Creates a tapered rectangular/trapezoidal monolith block via ExtrudeGeometry.
 */
function createTaperedBlock(wBottom, wTop, height, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-wBottom * 0.5, 0);
  shape.lineTo(wBottom * 0.5, 0);
  shape.lineTo(wTop * 0.5, height);
  shape.lineTo(-wTop * 0.5, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Creates a faceted wedge hull section for the Imperial Star Destroyer (-Z nose, +Z stern).
 */
function createWedgeHullGeo(length, halfWidth, dorsalHeight, ventralDepth) {
  const zNose = -length * 0.5;
  const zStern = length * 0.5;
  const verts = new Float32Array([
    0, 0.35, zNose,             // 0: sharp prow tip
    -halfWidth, 0, zStern,      // 1: port stern wingtip
    halfWidth, 0, zStern,       // 2: starboard stern wingtip
    0, dorsalHeight, zStern,    // 3: dorsal spine stern
    0, -ventralDepth, zStern,   // 4: ventral keel stern
  ]);
  const indices = [
    // Dorsal faces
    0, 3, 1,
    0, 2, 3,
    // Ventral faces
    0, 1, 4,
    0, 4, 2,
    // Stern bulkhead
    1, 3, 2,
    1, 2, 4,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(indices);
  const nonIdx = geo.toNonIndexed();
  geo.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/**
 * Generates a fresh Imperial deck micro-window emissive texture (never cached across reloads).
 */
function createImperialWindowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#080b10';
  ctx.fillRect(0, 0, 256, 64);

  let seed = 1977;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let row = 6; row < 58; row += 10) {
    for (let col = 4; col < 250; col += 8) {
      if (rand() < 0.38) continue;
      ctx.fillStyle = rand() < 0.72 ? '#ccecff' : '#ffe3b3';
      ctx.fillRect(col, row, 4, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds Mustafar's three monumental landmarks:
 * 1. Fortress Vader with twin obsidian tuning-fork spires, Sith Kyber Sanctum, & landing pad
 * 2. Lava Mining Refinery & Collector Pylons with rotating arms & cyan containment shields
 * 3. High-Orbit Imperial Star Destroyer hovering above the northern caldera rim
 */
export function buildMustafarCitadel({ textures, atmoCfg }) {
  const group = new THREE.Group();

  // Shared materials (disposed cleanly by SceneManager on scene unload)
  const obsidianMat = new THREE.MeshStandardMaterial({
    map: textures.obsidianAlbedo,
    normalMap: textures.obsidianNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.obsidianRoughness,
    color: '#282930',
    roughness: 0.34,
    metalness: 0.48,
  });
  const obsidianUniforms = applyObsidianWeatheringShader(obsidianMat, {
    initialLavaIntensity: atmoCfg.lavaIntensity,
  });

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.hullRoughness,
    color: '#5c636c',
    roughness: 0.45,
    metalness: 0.74,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#23272e',
    roughness: 0.48,
    metalness: 0.78,
  });

  const sdHullMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#9aa3ad',
    roughness: 0.5,
    metalness: 0.62,
  });

  const winTex = createImperialWindowTexture();
  const sdWindowMat = new THREE.MeshStandardMaterial({
    map: winTex,
    emissiveMap: winTex,
    emissive: '#cceeff',
    emissiveIntensity: atmoCfg.sdGlow,
    roughness: 0.3,
  });

  const crimsonGlowMat = new THREE.MeshStandardMaterial({
    color: '#ff2b14',
    emissive: '#ff1a06',
    emissiveIntensity: atmoCfg.sanctumGlow,
    roughness: 0.2,
  });

  const amberBeaconMat = new THREE.MeshStandardMaterial({
    color: '#ff9c38',
    emissive: '#ff7b14',
    emissiveIntensity: 2.0,
    roughness: 0.25,
  });

  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: '#7be8ff',
    emissive: '#29c8ff',
    emissiveIntensity: atmoCfg.beamGlow,
    roughness: 0.15,
  });

  // =========================================================================
  // 1. FORTRESS VADER (-32, 46, -68) + LANDING PAD (-4, 45.2, -52)
  // =========================================================================
  const fortGroup = new THREE.Group();
  const fx = -32;
  const fy = 46.0;
  const fz = -68;

  const fortBatch = new GeometryBatcher();

  // Deep cliff-gripping stepped armored bedrock plinths (penetrating down to y = 8..10)
  fortBatch.add('obsidian', createTaperedBlock(42, 26, 48, 34), fx, fy - 36, fz, 0, 0, 0, 6.0);
  fortBatch.add('obsidian', createTaperedBlock(34, 24, 24, 26), fx, fy - 12, fz, 0, 0, 0, 6.0);
  fortBatch.add('obsidian', createTaperedBlock(24, 18, 16, 20), fx, fy + 8, fz, 0, 0, 0, 5.5);

  // Sloped front cliff retaining bastions plunging deep into the magma lake bedrock (y = -6..58)
  for (const side of [-1, 1]) {
    fortBatch.add(
      'obsidian',
      createTaperedBlock(13.0, 6.8, 64, 18),
      fx + side * 12.5,
      fy - 52,
      fz + 13.5,
      -0.14,
      side * 0.22,
      0,
      5.5,
    );
    // Flanking angular lower wing bastions grounded into side rock
    fortBatch.add(
      'obsidian',
      createTaperedBlock(12.5, 5.5, 36, 18),
      fx + side * 16.5,
      fy - 16,
      fz + 2.5,
      0,
      side * 0.35,
      side * -0.14,
      5.5,
    );
  }

  // Twin Iconic Tuning-Fork Sith Spires rising from y = 58 up to y = 116!
  for (const side of [-1, 1]) {
    // Lower swept shoulder rising outward
    fortBatch.add(
      'obsidian',
      createTaperedBlock(8.8, 6.2, 26, 11.5),
      fx + side * 7.8,
      fy + 10,
      fz,
      0,
      0,
      side * -0.16,
      5.0,
    );
    // Mid vertical monolith blade
    fortBatch.add(
      'obsidian',
      createTaperedBlock(6.4, 4.4, 24, 9.2),
      fx + side * 9.6,
      fy + 34,
      fz,
      0,
      0,
      side * 0.08,
      5.0,
    );
    // Upper razor-sharp inward-canting Sith horn needle
    fortBatch.add(
      'obsidian',
      createTaperedBlock(4.4, 1.1, 18, 6.4),
      fx + side * 8.2,
      fy + 56,
      fz,
      0,
      0,
      side * 0.17,
      4.5,
    );
    // Outer spine fin rib
    fortBatch.add(
      'steel',
      createTaperedBlock(2.4, 0.7, 52, 12.8),
      fx + side * 11.4,
      fy + 16,
      fz,
      0,
      0,
      side * 0.04,
      4.0,
    );
  }

  // Central Obsidian Sanctum Bridge & Gatehouse Arch
  fortBatch.add('obsidian', createTaperedBlock(18, 13, 10, 12), fx, fy + 16, fz, 0, 0, 0, 5.0);
  fortBatch.add('steel', new THREE.BoxGeometry(10.5, 2.2, 11.5), fx, fy + 21, fz, 0, 0, 0, 4.0);

  // Glowing crimson Sith light-slit ribs up the fortress facade & horns
  for (const side of [-1, 1]) {
    fortBatch.add('crimson', new THREE.BoxGeometry(0.45, 22, 0.5), fx + side * 6.4, fy + 26, fz + 5.2, 0, 0, 0, 0);
    fortBatch.add('crimson', new THREE.BoxGeometry(0.35, 34, 0.5), fx + side * 8.6, fy + 44, fz + 4.4, 0, 0, side * 0.08, 0);
  }
  fortBatch.add('crimson', new THREE.BoxGeometry(1.1, 12, 0.8), fx, fy + 8, fz + 9.8, 0, 0, 0, 0);

  // Causeway bridge arching across the Lava Waterfall feeder stream (x = -16) to the Landing Pad (-4, -52)
  fortBatch.add('obsidian', new THREE.BoxGeometry(24, 2.8, 6.8), -17.5, fy - 0.8, -56, 0, -0.34, 0, 4.5);
  // Deep bedrock support piers & angled cantilevered struts anchoring the landing pad into cliff rock
  fortBatch.add('obsidian', createTaperedBlock(9.5, 6.8, 44, 9.5), -9.0, fy - 42, -55.0, 0, -0.34, 0, 5.0);
  fortBatch.add('steel', new THREE.BoxGeometry(4.8, 34, 5.6), -7.2, fy - 17.5, -53.2, 0, -0.34, 0.22, 4.0);
  fortBatch.add('steel', new THREE.BoxGeometry(15.0, 2.6, 5.0), -8.5, fy - 3.6, -53.2, 0, -0.34, 0.36, 4.0);

  // Cantilevered Imperial Landing Platform at (-4, 45.2, -52)
  const padX = -4;
  const padY = 45.2;
  const padZ = -52;
  fortBatch.add('steel', new THREE.CylinderGeometry(10.5, 8.6, 1.5, 8), padX, padY, padZ, 0, Math.PI / 8, 0, 4.0);
  fortBatch.add('obsidian', new THREE.CylinderGeometry(7.2, 7.2, 0.3, 8), padX, padY + 0.82, padZ, 0, Math.PI / 8, 0, 4.0);
  // Landing pad perimeter guide lights & blast shield
  fortBatch.add('steel', new THREE.BoxGeometry(10, 2.6, 0.8), padX - 2, padY + 1.8, padZ - 8.4, 0.25, -0.35, 0, 4.0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    fortBatch.add(
      'amber',
      new THREE.BoxGeometry(1.1, 0.45, 0.5),
      padX + Math.cos(a) * 9.4,
      padY + 0.9,
      padZ + Math.sin(a) * 9.4,
      0,
      -a,
      0,
      0,
    );
  }

  for (const [bKey, mat, cs, rs] of [
    ['obsidian', obsidianMat, true, true],
    ['steel', darkSteelMat, true, true],
    ['crimson', crimsonGlowMat, false, false],
    ['amber', amberBeaconMat, false, false],
  ]) {
    const m = fortBatch.buildMesh(bKey, mat, cs, rs);
    if (m) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      fortGroup.add(m);
    }
  }

  // Animated Sith Kyber Resonance Sanctum Core between Vader's twin horns (y = 82)
  const sanctumGroup = new THREE.Group();
  sanctumGroup.position.set(fx, fy + 36, fz);

  const kyberCore = new THREE.Mesh(new THREE.OctahedronGeometry(2.35, 0), crimsonGlowMat);
  kyberCore.scale.set(0.85, 1.45, 0.85);
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#1e1f26',
    emissive: '#990e04',
    emissiveIntensity: 0.9,
    metalness: 0.88,
    roughness: 0.25,
  });
  const kyberRingA = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.22, 8, 32), ringMat);
  const kyberRingB = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.16, 8, 32), ringMat);

  const sanctumBeamMat = new THREE.MeshBasicMaterial({
    color: '#ff2810',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sanctumBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.1, 46, 12, 1, true), sanctumBeamMat);
  sanctumBeam.position.y = 8;

  const sanctumLight = new THREE.PointLight('#ff220a', 520, 95, 1.5);
  const padLight = new THREE.PointLight('#ff8a2b', 180, 42, 1.6);
  padLight.position.set(padX, padY + 4.5, padZ);

  sanctumGroup.add(kyberCore, kyberRingA, kyberRingB, sanctumBeam, sanctumLight);
  fortGroup.add(sanctumGroup, padLight);
  group.add(fortGroup);

  // =========================================================================
  // 2. MINING REFINERY & COLLECTOR PYLONS (58, 0, 34)
  // =========================================================================
  const refGroup = new THREE.Group();
  refGroup.position.set(58, 0, 34);
  refGroup.rotation.y = -Math.atan2(46 - 22, 75 - 41); // spans West bank (-21) -> East bank (+21)

  const refBatch = new GeometryBatcher();

  // Grounded bank anchor piers & industrial silos (x = ±20.5, sinking down to y = -2)
  for (const side of [-1, 1]) {
    const bx = side * 20.5;
    refBatch.add('steel', new THREE.BoxGeometry(7.2, 22, 10.5), bx, 9.0, 0, 0, 0, 0, 4.5);
    refBatch.add('hull', new THREE.CylinderGeometry(3.2, 3.6, 13, 12), bx, 21.5, -2.6, 0, 0, 0, 4.0);
    refBatch.add('hull', new THREE.SphereGeometry(3.15, 12, 8), bx, 28.0, -2.6, 0, 0, 0, 4.0);
    refBatch.add('steel', new THREE.CylinderGeometry(1.4, 1.8, 15, 10), bx - side * 1.4, 22.5, 2.8, 0, 0, 0, 4.0);
    refBatch.add('amber', new THREE.CylinderGeometry(1.5, 1.5, 0.5, 10), bx - side * 1.4, 30.2, 2.8, 0, 0, 0, 0);
  }

  // Main Gantry Bridge Deck & Warren Truss Struts spanning the molten river (x = -21..+21)
  refBatch.add('steel', new THREE.BoxGeometry(44, 1.6, 8.2), 0, 17.6, 0, 0, 0, 0, 5.0);
  refBatch.add('hull', new THREE.BoxGeometry(43, 0.9, 1.1), 0, 23.8, -3.5, 0, 0, 0, 4.0);
  refBatch.add('hull', new THREE.BoxGeometry(43, 0.9, 1.1), 0, 23.8, 3.5, 0, 0, 0, 4.0);
  refBatch.add('steel', new THREE.CylinderGeometry(0.65, 0.65, 42, 8), 0, 20.6, -2.2, 0, 0, Math.PI / 2, 4.0);
  refBatch.add('steel', new THREE.CylinderGeometry(0.65, 0.65, 42, 8), 0, 20.6, 2.2, 0, 0, Math.PI / 2, 4.0);

  for (let i = -3; i <= 3; i++) {
    const tx = i * 5.8;
    for (const tz of [-3.5, 3.5]) {
      refBatch.add('steel', new THREE.BoxGeometry(0.7, 6.2, 0.7), tx, 20.8, tz, 0, 0, 0, 4.0);
      if (i < 3) {
        refBatch.add('steel', new THREE.BoxGeometry(0.55, 8.2, 0.55), tx + 2.9, 20.8, tz, 0, 0, 0.74, 4.0);
      }
    }
  }

  // 3 Collector Pylon Derricks suspended over the molten channel
  const pylonXs = [-9.2, 0.0, 9.2];
  for (const px of pylonXs) {
    refBatch.add('hull', new THREE.CylinderGeometry(1.4, 2.2, 7.5, 8), px, 27.2, 0, 0, 0, 0, 4.0);
    refBatch.add('steel', new THREE.CylinderGeometry(1.8, 0.85, 6.5, 8), px, 14.2, 0, 0, 0, 0, 4.0);
    refBatch.add('cyan', new THREE.CylinderGeometry(1.1, 0.6, 1.4, 8), px, 10.8, 0, 0, 0, 0, 0);
  }

  for (const [bKey, mat, cs, rs] of [
    ['steel', darkSteelMat, true, true],
    ['hull', hullMat, true, true],
    ['amber', amberBeaconMat, false, false],
    ['cyan', cyanGlowMat, false, false],
  ]) {
    const m = refBatch.buildMesh(bKey, mat, cs, rs);
    if (m) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      refGroup.add(m);
    }
  }

  // Animated Rotating Collector Arms + Electrostatic Cyan Containment Shields
  const shieldMat = createContainmentShieldMaterial(atmoCfg);
  const collectorSpinners = [];
  const shieldConeGeo = new THREE.CylinderGeometry(1.3, 4.2, 11.4, 18, 1, true);
  const armBladeGeo = new THREE.BoxGeometry(5.8, 0.42, 0.68);

  for (let i = 0; i < pylonXs.length; i++) {
    const px = pylonXs[i];

    // Rotating dual-pronged magnetic collector assembly
    const spinner = new THREE.Group();
    spinner.position.set(px, 11.2, 0);
    const b1 = new THREE.Mesh(armBladeGeo, hullMat);
    const b2 = new THREE.Mesh(armBladeGeo, hullMat);
    b2.rotation.y = Math.PI / 2;
    const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.4, 0.45), cyanGlowMat);
    tipL.position.set(-2.7, -1.2, 0);
    const tipR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.4, 0.45), cyanGlowMat);
    tipR.position.set(2.7, -1.2, 0);
    spinner.add(b1, b2, tipL, tipR);
    refGroup.add(spinner);
    collectorSpinners.push({ mesh: spinner, speed: (i % 2 === 0 ? 1 : -1) * (1.25 + i * 0.25) });

    // Glowing cyan electrostatic containment shield cone dipping toward molten river
    const shieldCone = new THREE.Mesh(shieldConeGeo, shieldMat);
    shieldCone.position.set(px, 5.8, 0);
    refGroup.add(shieldCone);
  }

  // Curved outer containment shield barrier arch over the main refinery deck
  const shieldArchGeo = new THREE.CylinderGeometry(12.5, 12.5, 11.5, 20, 1, true, -0.85, 1.7);
  const shieldArch = new THREE.Mesh(shieldArchGeo, shieldMat);
  shieldArch.position.set(0, 10.5, 0);
  shieldArch.rotation.z = Math.PI / 2;
  refGroup.add(shieldArch);

  const refineryCyanLight = new THREE.PointLight('#2bd4ff', 380, 68, 1.5);
  refineryCyanLight.position.set(0, 10.5, 0);
  refGroup.add(refineryCyanLight);
  group.add(refGroup);

  // =========================================================================
  // 3. HIGH-ORBIT IMPERIAL STAR DESTROYER (55, 196, -155)
  // =========================================================================
  const sdGroup = new THREE.Group();
  sdGroup.position.set(55, 196, -155);
  // Aim dagger prow dramatically across the caldera toward Fortress Vader & central lake
  sdGroup.rotation.set(0.06, 0.44, -0.05, 'YXZ');

  const sdBatch = new GeometryBatcher();

  // Primary massive dagger hull (~124m long, 68m wide) with recessed equatorial trench
  sdBatch.add('sdHull', createWedgeHullGeo(124, 34, 6.6, 0.25), 0, 0.65, 0, 0, 0, 0, 8.0);
  sdBatch.add('sdHull', createWedgeHullGeo(124, 34, 0.25, 5.2), 0, -0.65, 0, 0, 0, 0, 8.0);
  // Recessed beveled mechanical equatorial trench core & flanking ribs
  sdBatch.add('steel', createWedgeHullGeo(118, 31.6, 0.95, 0.95), 0, 0.0, 0.8, 0, 0, 0, 7.0);

  // 3-Tier Layered Terraced Triangular Dorsal Superstructures
  sdBatch.add('sdHull', createWedgeHullGeo(64, 18.5, 3.8, 0.2), 0, 3.9, 22, 0, 0, 0, 6.0);
  sdBatch.add('sdHull', createWedgeHullGeo(46, 13.5, 3.4, 0.2), 0, 7.3, 27, 0, 0, 0, 6.0);
  sdBatch.add('sdHull', createWedgeHullGeo(30, 9.0, 3.0, 0.2), 0, 10.4, 31, 0, 0, 0, 5.5);
  sdBatch.add('steel', new THREE.BoxGeometry(12.2, 2.2, 22), 0, 12.6, 35, 0, 0, 0, 5.5);

  // Dorsal spine armor ridge & paired heavy turbolaser barbettes along superstructure flanks
  sdBatch.add('sdHull', new THREE.BoxGeometry(3.2, 1.4, 58), 0, 3.5, -14, 0, 0, 0, 5.0);
  for (const side of [-1, 1]) {
    for (let t = 0; t < 4; t++) {
      sdBatch.add('steel', new THREE.BoxGeometry(2.1, 1.4, 2.8), side * (12.8 - t * 1.4), 7.2, 18 + t * 7.5, 0, 0, 0, 4.0);
    }
  }

  // Refined Raked Command Bridge Tower Neck + Wide Bridge Wing + Deflector Shield Globes
  sdBatch.add('sdHull', createTaperedBlock(7.8, 5.0, 10.8, 5.4), 0, 13.0, 39.5, -0.14, 0, 0, 5.0);
  sdBatch.add('sdHull', new THREE.BoxGeometry(21.0, 3.6, 5.8), 0, 24.4, 40.4, 0, 0, 0, 5.0);

  for (const side of [-1, 1]) {
    sdBatch.add('steel', new THREE.CylinderGeometry(1.2, 1.55, 1.6, 8), side * 6.4, 26.8, 40.4, 0, Math.PI / 8, 0, 4.0);
    sdBatch.add('sdHull', new THREE.IcosahedronGeometry(2.05, 2), side * 6.4, 28.6, 40.4, 0, 0, 0, 4.0);
  }
  sdBatch.add('steel', new THREE.BoxGeometry(6.2, 1.2, 1.2), 0, 27.6, 40.4, 0, 0, 0, 4.0);
  sdBatch.add('steel', new THREE.BoxGeometry(0.45, 3.6, 0.45), 0, 29.2, 40.4, 0, 0, 0, 4.0);

  // Recessed Stern Engine Cowling Bay (+Z = +62) with 3 Primary + 4 Secondary Circular Ion Nozzles
  sdBatch.add('steel', new THREE.BoxGeometry(30, 7.0, 4.6), 0, 0.6, 60.4, 0, 0, 0, 5.0);

  const mainEngineOffsets = [
    [0, 0.8, 62.6, 3.5],
    [-9.8, 0.6, 62.6, 3.3],
    [9.8, 0.6, 62.6, 3.3],
    [-4.9, 3.6, 62.6, 1.6],
    [4.9, 3.6, 62.6, 1.6],
    [-4.9, -2.0, 62.6, 1.6],
    [4.9, -2.0, 62.6, 1.6],
  ];
  for (const [ex, ey, ez, er] of mainEngineOffsets) {
    sdBatch.add('steel', new THREE.CylinderGeometry(er * 1.18, er * 0.96, 3.2, 16), ex, ey, ez - 0.6, Math.PI / 2, 0, 0, 4.0);
    sdBatch.add('cyan', new THREE.CylinderGeometry(er * 0.88, er * 0.88, 0.55, 16), ex, ey, ez + 0.72, Math.PI / 2, 0, 0, 0);
  }

  // Emissive Micro-Window Strips along Command Bridge, Superstructure Decks & Hangar Bay
  sdBatch.add('sdWin', new THREE.BoxGeometry(19.2, 1.25, 6.0), 0, 24.4, 40.4, 0, 0, 0, 0);
  sdBatch.add('sdWin', new THREE.BoxGeometry(12.6, 1.5, 22.4), 0, 12.6, 35.0, 0, 0, 0, 0);
  sdBatch.add('sdWin', new THREE.BoxGeometry(19.0, 1.2, 26.0), 0, 8.6, 30.0, 0, 0, 0, 0);
  // Ventral Hangar Bay glowing opening
  sdBatch.add('sdWin', new THREE.BoxGeometry(9.0, 0.6, 13.0), 0, -3.1, 10.0, 0, 0, 0, 0);

  for (const [bKey, mat, cs, rs] of [
    ['sdHull', sdHullMat, true, true],
    ['steel', darkSteelMat, true, true],
    ['cyan', cyanGlowMat, false, false],
    ['sdWin', sdWindowMat, false, false],
  ]) {
    const m = sdBatch.buildMesh(bKey, mat, cs, rs);
    if (m) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      sdGroup.add(m);
    }
  }

  // Additive Cyan Ion Thruster Plume Cones behind the Star Destroyer
  const plumeMat = new THREE.MeshBasicMaterial({
    color: '#63e3ff',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plumes = [];
  for (let i = 0; i < mainEngineOffsets.length; i++) {
    const [ex, ey, ez, er] = mainEngineOffsets[i];
    const len = er * 3.8;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(er * 0.92, len, 10, 1, true), plumeMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(ex, ey, ez + len * 0.5 + 0.6);
    sdGroup.add(cone);
    plumes.push({ cone, baseScale: 1.0, phase: i * 1.1 });
  }

  const sdEngineLight = new THREE.PointLight('#4ddbff', 480, 130, 1.5);
  sdEngineLight.position.set(0, 1, 66);
  sdGroup.add(sdEngineLight);
  group.add(sdGroup);

  function setAtmosphere(cfg) {
    obsidianUniforms.uLavaIntensity.value = cfg.lavaIntensity;
    crimsonGlowMat.emissiveIntensity = cfg.sanctumGlow;
    cyanGlowMat.emissiveIntensity = cfg.beamGlow;
    sdWindowMat.emissiveIntensity = cfg.sdGlow;
    shieldMat.uniforms.uBeamGlow.value = cfg.beamGlow;
    sanctumLight.intensity = 320 + cfg.sanctumGlow * 140;
    refineryCyanLight.intensity = 220 + cfg.beamGlow * 120;
    sdEngineLight.intensity = 280 + cfg.sdGlow * 120;
  }

  function update(dt, elapsed) {
    obsidianUniforms.uTime.value = elapsed;
    shieldMat.uniforms.uTime.value = elapsed;

    // Kyber Resonance Sanctum Core levitation & counter-rotating containment rings
    kyberCore.rotation.y += dt * 0.85;
    kyberCore.position.y = Math.sin(elapsed * 2.2) * 0.65;
    kyberRingA.rotation.x = elapsed * 0.75;
    kyberRingA.rotation.y = elapsed * 0.45;
    kyberRingB.rotation.y = -elapsed * 0.65;
    kyberRingB.rotation.z = elapsed * 0.52;
    sanctumBeamMat.opacity = 0.34 + 0.12 * Math.sin(elapsed * 4.5);

    // Mining Refinery collector arms rotating over the lava channel
    for (const c of collectorSpinners) {
      c.mesh.rotation.y += dt * c.speed;
    }

    // Subtle ion thruster plume flicker on the Star Destroyer
    for (const p of plumes) {
      const pulse = 0.88 + 0.16 * Math.sin(elapsed * 14.0 + p.phase);
      p.cone.scale.set(1, pulse, 1);
    }
  }

  return {
    group,
    setAtmosphere,
    update,
  };
}
