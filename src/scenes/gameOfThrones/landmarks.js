import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Collects architectural geometry and bakes per-part vertex color so complex
 * multi-tone masonry/timber/brass structures merge into minimal draw calls.
 */
class ColorGeoBatcher {
  constructor() {
    this.list = [];
    this._mat4 = new THREE.Matrix4();
    this._quat = new THREE.Quaternion();
    this._euler = new THREE.Euler();
    this._pos = new THREE.Vector3();
    this._scale = new THREE.Vector3(1, 1, 1);
    this._color = new THREE.Color();
  }

  add(rawGeo, x, y, z, hexColor = '#c8b89a', rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) {
      const count = geo.attributes.position.count;
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    this._pos.set(x, y, z);
    this._euler.set(rx, ry, rz);
    this._quat.setFromEuler(this._euler);
    this._scale.set(sx, sy, sz);
    this._mat4.compose(this._pos, this._quat, this._scale);
    geo.applyMatrix4(this._mat4);

    this._color.set(hexColor);
    const count = geo.attributes.position.count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = this._color.r;
      cols[i * 3 + 1] = this._color.g;
      cols[i * 3 + 2] = this._color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    this.list.push(geo);
    rawGeo.dispose();
  }

  buildGeometry() {
    if (this.list.length === 0) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list = [];
    return merged;
  }
}

function createGearGeometry(outerR = 1.4, innerR = 0.45, teeth = 12, depth = 0.25) {
  const shape = new THREE.Shape();
  const rootR = outerR * 0.82;
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.78;
    const pts = [
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * rootR, Math.sin(a1) * rootR],
      [Math.cos(a2) * outerR, Math.sin(a2) * outerR],
      [Math.cos(a3) * outerR, Math.sin(a3) * outerR],
      [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
    ];
    if (i === 0) shape.moveTo(pts[0][0], pts[0][1]);
    else shape.lineTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) shape.lineTo(pts[k][0], pts[k][1]);
  }
  shape.closePath();

  if (innerR > 0.05) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -depth * 0.5, 0);
  return geo;
}

/**
 * Draws a 4x6 atlas of riveted bronze map plaques (1 draw call for all 23 labels).
 */
function createPlaqueAtlasTexture(landmarks) {
  const cols = 4;
  const rows = 6;
  const cellW = 512;
  const cellH = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  landmarks.forEach((lm, idx) => {
    const cx = (idx % cols) * cellW;
    const cy = Math.floor(idx / cols) * cellH;
    const padX = 16;
    const padY = 12;

    ctx.fillStyle = '#1b130a';
    ctx.beginPath();
    ctx.roundRect(cx + padX, cy + padY, cellW - padX * 2, cellH - padY * 2, 12);
    ctx.fill();

    ctx.strokeStyle = '#d4a64a';
    ctx.lineWidth = 4;
    ctx.stroke();

    for (const rx of [cx + padX + 16, cx + cellW - padX - 16]) {
      for (const ry of [cy + padY + 16, cy + cellH - padY - 16]) {
        ctx.fillStyle = '#e5be6a';
        ctx.beginPath();
        ctx.arc(rx, ry, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const title = lm.name.toUpperCase();
    const fontSize = title.length > 18 ? 27 : title.length > 13 ? 32 : 38;
    ctx.font = `bold ${fontSize}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#0c0804';
    ctx.fillText(title, cx + cellW / 2 + 2, cy + cellH / 2 + 2);
    ctx.fillStyle = '#f2d38a';
    ctx.fillText(title, cx + cellW / 2, cy + cellH / 2);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cols, rows };
}

/**
 * Draws a 4x6 House Sigil Medallion Atlas so all 23 clickable sigil coins
 * render via ONE single InstancedMesh draw call.
 */
function createSigilAtlasTexture(landmarks) {
  const cols = 4;
  const rows = 6;
  const cell = 192;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');

  landmarks.forEach((lm, idx) => {
    const ox = (idx % cols) * cell;
    const oy = Math.floor(idx / cols) * cell;
    const c = cell * 0.5;
    const r = cell * 0.45;
    const [fg, bg] = lm.sigilColors || ['#d4a64a', '#1b1d22'];

    ctx.save();
    ctx.translate(ox + c, oy + c);

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#d8ae56';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = fg;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.strokeStyle = fg;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const icon = lm.sigilIcon;
    if (icon === 'stag' || icon === 'sun') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.lineWidth = 5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'dragon') {
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(36, 12);
      ctx.lineTo(14, 4);
      ctx.lineTo(24, 34);
      ctx.lineTo(0, 18);
      ctx.lineTo(-24, 34);
      ctx.lineTo(-14, 4);
      ctx.lineTo(-36, 12);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'wolf' || icon === 'lion') {
      ctx.beginPath();
      ctx.moveTo(-24, -30);
      ctx.lineTo(-8, -14);
      ctx.lineTo(8, -14);
      ctx.lineTo(24, -30);
      ctx.lineTo(26, 10);
      ctx.lineTo(0, 36);
      ctx.lineTo(-26, 10);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'falcon') {
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0.4, Math.PI * 1.65);
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-16, 10);
      ctx.lineTo(24, -18);
      ctx.lineTo(4, 14);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'wall' || icon === 'twins') {
      ctx.fillRect(-34, -22, 22, 46);
      ctx.fillRect(12, -22, 22, 46);
      ctx.fillRect(-14, -6, 28, 16);
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -36);
      ctx.lineTo(34, 0);
      ctx.lineTo(0, 36);
      ctx.lineTo(-34, 0);
      ctx.closePath();
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.font = 'bold 34px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lm.name[0], 0, 2);
    }
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cols, rows };
}

/**
 * Builds the 300-mile sawtooth-plated Wall with integrated Season 8 Eastwatch Breach,
 * 8 Hero multi-stage clockwork dioramas, 15 secondary strongholds, 1 merged static base mesh,
 * 1 InstancedMesh of all cogwheels, 1 InstancedMesh of House Sigils, and 1 merged plaque mesh.
 */
export async function buildGotLandmarks({ textures, meta, sampleHeight, tier }) {
  const root = new THREE.Group();

  const gltfLoader = new GLTFLoader();
  const [titanGltf, dragonstoneGltf, weirwoodGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/titan_braavos.glb'),
    gltfLoader.loadAsync('./models/dragonstone_spire.glb'),
    gltfLoader.loadAsync('./models/weirwood_tree.glb'),
  ]);

  const extractGeo = (gltf) => {
    let found = null;
    gltf.scene.traverse((c) => {
      if (c.isMesh && !found) found = c.geometry;
    });
    return found;
  };
  const titanGeo = extractGeo(titanGltf);
  const dragonstoneGeo = extractGeo(dragonstoneGltf);
  const weirwoodGeo = extractGeo(weirwoodGltf);

  const architectureMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    normalMap: textures.woodNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.woodRoughness,
    vertexColors: true,
    roughness: 0.66,
    metalness: 0.24,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#dfa94c'),
    roughness: 0.26,
    metalness: 0.88,
  });

  const bronzeMat = new THREE.MeshStandardMaterial({
    map: textures.rustAlbedo,
    normalMap: textures.rustNormal,
    roughnessMap: textures.rustRoughness,
    color: new THREE.Color('#966d3b'),
    roughness: 0.42,
    metalness: 0.78,
  });

  const wallIceMat = new THREE.MeshStandardMaterial({
    map: textures.snowAlbedo,
    normalMap: textures.metalNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: new THREE.Color('#cddde8'),
    emissive: new THREE.Color('#47a9eb'),
    emissiveIntensity: 0.0,
    roughness: 0.44,
    metalness: 0.35,
  });

  // =========================================================================
  // 1. THE 300-MILE SAWTOOTH WALL + SWAPPABLE SEASON 8 EASTWATCH BREACH
  // =========================================================================
  const wallBatch = new ColorGeoBatcher();
  const eastSolidBatch = new ColorGeoBatcher();
  const wallPts = meta.wall || [];
  for (let i = 0; i < wallPts.length - 1; i++) {
    const [x0, z0] = wallPts[i];
    const [x1, z1] = wallPts[i + 1];
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const len = Math.hypot(x1 - x0, z1 - z0) + 0.5;
    const ang = Math.atan2(x1 - x0, z1 - z0);
    const my = sampleHeight(mx, mz);

    const targetBatch = i === 0 ? eastSolidBatch : wallBatch;
    targetBatch.add(new THREE.BoxGeometry(2.1, 7.6, len), mx, my + 2.4, mz, '#d4e2ec', 0, ang, 0);
    targetBatch.add(new THREE.BoxGeometry(2.4, 0.35, len), mx, my + 4.4, mz, '#8c99a6', 0, ang, 0);
    targetBatch.add(new THREE.BoxGeometry(2.4, 0.35, len), mx, my + 2.2, mz, '#8c99a6', 0, ang, 0);
    if (i % 2 === 0) {
      targetBatch.add(new THREE.BoxGeometry(5.6, 3.0, len * 0.85), mx, my + 0.4, mz - 1.8, '#b8cad8', 0, ang, 0);
    }
  }
  const wallGeo = wallBatch.buildGeometry();
  if (wallGeo) {
    const wallMesh = new THREE.Mesh(wallGeo, wallIceMat);
    wallMesh.castShadow = tier.shadows;
    wallMesh.receiveShadow = true;
    wallMesh.matrixAutoUpdate = false;
    wallMesh.updateMatrix();
    root.add(wallMesh);
  }

  const eastSolidMesh = new THREE.Mesh(eastSolidBatch.buildGeometry() || new THREE.BufferGeometry(), wallIceMat);
  eastSolidMesh.castShadow = tier.shadows;
  eastSolidMesh.receiveShadow = true;
  root.add(eastSolidMesh);

  // Season 8 Viserion Breach at Eastwatch (segment 0: wallPts[0] -> wallPts[1])
  const breachBatch = new ColorGeoBatcher();
  const breachGroup = new THREE.Group();
  let breachLight = null;
  if (wallPts.length >= 2) {
    const [bx0, bz0] = wallPts[0];
    const [bx1, bz1] = wallPts[1];
    const bx = (bx0 + bx1) * 0.5;
    const bz = (bz0 + bz1) * 0.5;
    const by = sampleHeight(bx, bz);
    const bAng = Math.atan2(bx1 - bx0, bz1 - bz0);
    // Shattered jagged cobalt-ice shards flanking the blown-open breach gap
    for (let s = -2; s <= 2; s++) {
      if (s === 0) continue;
      breachBatch.add(
        new THREE.ConeGeometry(1.35, 6.8 - Math.abs(s) * 0.8, 5),
        bx + Math.sin(bAng) * s * 1.15,
        by + 2.8,
        bz + Math.cos(bAng) * s * 1.15,
        '#7fe2ff',
        (s % 2) * 0.25,
        bAng,
        s * 0.28,
      );
    }
    // Glowing core fissure crystal spilling onto the southern ice
    breachBatch.add(new THREE.OctahedronGeometry(1.75, 0), bx, by + 1.8, bz + 0.8, '#aeefff');
    breachLight = new THREE.PointLight('#4ec8ff', 0, 28, 1.5);
    breachLight.position.set(bx, by + 4.5, bz + 1.2);
    breachGroup.add(breachLight);
  }
  const breachGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8ce6ff'),
    emissive: new THREE.Color('#2bb8ff'),
    emissiveIntensity: 3.4,
    roughness: 0.16,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
  });
  const breachMesh = new THREE.Mesh(breachBatch.buildGeometry() || new THREE.BufferGeometry(), breachGlowMat);
  breachGroup.add(breachMesh);
  breachGroup.visible = false;
  root.add(breachGroup);

  // =========================================================================
  // 2. ALL STATIC BASES MERGED INTO ONE DRAW CALL (Deep Skirts = 0 Float)
  // =========================================================================
  const allBaseBatch = new ColorGeoBatcher();
  const gearGeo = createGearGeometry(1.0, 0.34, 14, 0.28);
  const gearRecords = [];

  const landmarks = meta.landmarks || [];
  const landmarkActors = [];
  const pickables = [];

  const houseBatch = new ColorGeoBatcher();
  houseBatch.add(new THREE.BoxGeometry(0.68, 0.48, 0.82), 0, 0.24, 0, '#9c7853');
  houseBatch.add(new THREE.ConeGeometry(0.58, 0.45, 4), 0, 0.68, 0, '#c89158', 0, Math.PI / 4, 0);
  const klHouseGeo = houseBatch.buildGeometry();
  const klHousesInst = new THREE.InstancedMesh(klHouseGeo, architectureMat, 140);
  klHousesInst.castShadow = false;
  klHousesInst.receiveShadow = true;
  const klHouseCoords = [];

  function addCurtainWall(batch, radius, wallH, sides, colWall, colTower, towerH, cx = 0, cz = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * radius;
      const z0 = cz + Math.sin(a0) * radius;
      const x1 = cx + Math.cos(a1) * radius;
      const z1 = cz + Math.sin(a1) * radius;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const segLen = Math.hypot(x1 - x0, z1 - z0) + 0.15;
      const rot = Math.atan2(x1 - x0, z1 - z0);
      batch.add(new THREE.BoxGeometry(0.45, wallH, segLen), mx, wallH * 0.5, mz, colWall, 0, rot, 0);
      batch.add(new THREE.CylinderGeometry(0.42, 0.48, towerH, 8), x0, towerH * 0.5, z0, colTower);
      batch.add(new THREE.ConeGeometry(0.48, 0.65, 8), x0, towerH + 0.32, z0, '#8d6c47');
    }
  }

  let specialBeaconLight = null;
  let elevatorCageMesh = null;
  let elevatorBaseY = 0;

  const plaqueBackingBatch = new ColorGeoBatcher();
  const plaqueGeos = [];
  const plaqueAtlas = createPlaqueAtlasTexture(landmarks);
  const sigilAtlas = createSigilAtlasTexture(landmarks);
  const sigilLocations = [];

  for (let idx = 0; idx < landmarks.length; idx++) {
    const lm = landmarks[idx];
    const wx = lm.x;
    const wz = lm.z;
    const wy = sampleHeight(wx, wz);
    const isHero = lm.heroTier === 'hero';

    const anchor = new THREE.Group();
    anchor.position.set(wx, wy, wz);
    root.add(anchor);

    const riseGroup = new THREE.Group();
    const crownGroup = new THREE.Group();
    if (isHero) riseGroup.add(crownGroup);
    anchor.add(riseGroup);

    const riseBatch = new ColorGeoBatcher();
    const crownBatch = isHero ? new ColorGeoBatcher() : riseBatch;

    // Deep foundation plinth skirt seated -2.4u into terrain so slopes never expose overhangs
    allBaseBatch.add(
      new THREE.CylinderGeometry(isHero ? 3.5 : 3.0, isHero ? 4.1 : 3.5, 2.8, 16),
      wx,
      wy - 1.15,
      wz,
      '#2f251b',
    );
    gearRecords.push({ x: wx, y: wy + 0.28, z: wz, scale: isHero ? 2.5 : 2.1, rotX: 0, speed: 0.45, baseAngle: idx });

    if (lm.id === 'kings-landing') {
      addCurtainWall(allBaseBatch, 5.4, 2.2, 10, '#a8845a', '#b99364', 2.8, wx, wz);
      riseBatch.add(new THREE.CylinderGeometry(1.75, 2.05, 3.8, 10), 2.1, 1.9, -0.8, '#9b6745');
      riseBatch.add(new THREE.BoxGeometry(2.6, 3.2, 2.4), 1.4, 1.6, 0.3, '#8f5d3e');
      for (const [sx, sz, sr, sh] of [
        [2.4, -1.2, 0.58, 5.8],
        [1.1, -1.7, 0.48, 4.9],
        [2.9, 0.5, 0.52, 5.2],
        [1.5, 1.1, 0.44, 4.4],
        [0.4, -0.3, 0.42, 4.2],
      ]) {
        riseBatch.add(new THREE.CylinderGeometry(sr * 0.86, sr, sh, 10), sx, sh * 0.5, sz, '#a87450');
        crownBatch.add(new THREE.CylinderGeometry(sr * 0.65, sr * 0.72, 1.6, 10), sx, sh + 0.6, sz, '#c99b56');
        crownBatch.add(new THREE.ConeGeometry(sr * 0.92, 1.45, 10), sx, sh + 1.95, sz, '#d4a64a');
      }
      riseBatch.add(new THREE.CylinderGeometry(1.25, 1.35, 1.6, 12), -2.2, 0.8, -0.6, '#d8c9ae');
      crownBatch.add(new THREE.SphereGeometry(1.22, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), -2.2, 1.6, -0.6, '#e0c784');
      crownBatch.add(new THREE.CylinderGeometry(1.45, 1.45, 0.35, 16), -0.6, 1.1, 1.2, '#e2b652');
      for (let s = 0; s < 8; s++) {
        const sa = (s / 8) * Math.PI * 2;
        crownBatch.add(
          new THREE.ConeGeometry(0.28, 0.95, 4),
          -0.6 + Math.cos(sa) * 1.65,
          1.1,
          1.2 + Math.sin(sa) * 1.65,
          '#e2b652',
          0,
          -sa,
          -Math.PI / 2,
        );
      }
      gearRecords.push({ x: wx + 3.4, y: wy + 0.42, z: wz + 1.8, scale: 1.55, rotX: 0, speed: -0.9, baseAngle: 0.4 });
      gearRecords.push({ x: wx + 2.1, y: wy + 5.6, z: wz - 0.8, scale: 1.2, rotX: 0, speed: 1.1, baseAngle: 0 });

      for (let h = 0; h < 140; h++) {
        const ha = h * 2.39996;
        const hr = 1.1 + Math.sqrt(h / 140) * 3.85;
        const hx = Math.cos(ha) * hr - 0.5;
        const hz = Math.sin(ha) * hr;
        if (Math.hypot(hx - 1.9, hz + 0.4) < 2.2) continue;
        if (Math.hypot(hx + 2.2, hz + 0.6) < 1.5) continue;
        klHouseCoords.push({ x: wx + hx, y: wy + 0.1, z: wz + hz, rot: ha, s: 0.72 + (h % 3) * 0.14 });
      }
    } else if (lm.id === 'winterfell') {
      allBaseBatch.add(new THREE.CylinderGeometry(4.6, 5.1, 2.6, 8), wx, wy - 0.95, wz, '#2a3036');
      addCurtainWall(riseBatch, 4.1, 1.45, 8, '#7f878d', '#929ba1', 2.25);
      riseBatch.add(new THREE.BoxGeometry(2.3, 2.6, 2.2), -0.8, 1.3, -0.3, '#8f969c');
      riseBatch.add(new THREE.CylinderGeometry(0.95, 1.05, 3.8, 12), 1.3, 1.9, -1.1, '#798188');
      crownBatch.add(new THREE.ConeGeometry(1.12, 1.2, 12), 1.3, 4.3, -1.1, '#505c66');
      riseBatch.add(new THREE.CylinderGeometry(0.8, 0.9, 2.9, 10), -1.6, 1.45, 1.5, '#7e868c');
      crownBatch.add(new THREE.CylinderGeometry(1.25, 1.25, 0.32, 16), 0.7, 1.05, 1.4, '#8d9ca8');

      const gwX = 6.4;
      allBaseBatch.add(new THREE.BoxGeometry(2.1, 1.6, 0.9), wx + 4.4, wy - 0.3, wz, '#626a70');
      allBaseBatch.add(new THREE.CylinderGeometry(2.5, 2.9, 2.4, 14), wx + gwX, wy - 0.85, wz, '#303b31');
      addCurtainWall(riseBatch, 2.4, 1.05, 10, '#6e767c', '#7d858b', 1.45, gwX, 0);
      riseBatch.add(new THREE.CylinderGeometry(0.65, 0.75, 2.4, 10), gwX + 1.2, 1.2, -0.8, '#727b82');
      for (let k = 0; k < 10; k++) {
        const ga = (k / 10) * Math.PI * 2;
        riseBatch.add(new THREE.ConeGeometry(0.32, 1.15, 6), gwX + Math.cos(ga) * 1.65, 0.7, Math.sin(ga) * 1.65, '#2b4032');
      }
      if (weirwoodGeo) {
        const weirMesh = new THREE.Mesh(
          weirwoodGeo,
          new THREE.MeshStandardMaterial({ color: '#e6e2da', roughness: 0.72 }),
        );
        weirMesh.position.set(gwX - 0.3, 0.3, 0.2);
        weirMesh.scale.setScalar(0.88);
        riseGroup.add(weirMesh);

        const canopy = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.15, 1),
          new THREE.MeshStandardMaterial({ color: '#a82222', roughness: 0.78 }),
        );
        canopy.position.set(gwX - 0.3, 2.75, 0.2);
        canopy.scale.set(1.35, 0.68, 1.35);
        crownGroup.add(canopy);
      }
      gearRecords.push({ x: wx + 0.7, y: wy + 0.48, z: wz + 1.4, scale: 1.65, rotX: 0, speed: -0.75, baseAngle: 0 });
    } else if (lm.id === 'the-wall') {
      allBaseBatch.add(new THREE.BoxGeometry(5.8, 2.0, 4.0), wx, wy - 0.6, wz + 2.4, '#36291e');
      riseBatch.add(new THREE.BoxGeometry(1.8, 1.2, 1.3), -1.4, 0.65, 2.3, '#543c29');
      riseBatch.add(new THREE.ConeGeometry(1.15, 0.85, 4), -1.4, 1.6, 2.3, '#3c2a1d', 0, Math.PI / 4, 0);
      riseBatch.add(new THREE.BoxGeometry(1.6, 1.4, 1.2), 1.4, 0.7, 2.2, '#4f3826');
      riseBatch.add(new THREE.BoxGeometry(0.45, 7.2, 0.45), 0, 3.6, 1.2, '#4a3728');

      elevatorCageMesh = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.88, 0.72), bronzeMat);
      elevatorBaseY = wy + 1.1;
      elevatorCageMesh.position.set(wx, elevatorBaseY, wz + 1.35);
      root.add(elevatorCageMesh);

      gearRecords.push({ x: wx + 0.2, y: wy + 1.1, z: wz + 2.4, scale: 1.45, rotX: Math.PI / 2, speed: 1.3, baseAngle: 0 });
      gearRecords.push({ x: wx - 1.5, y: wy + 0.52, z: wz + 3.2, scale: 1.15, rotX: 0, speed: -1.1, baseAngle: 0.5 });
    } else if (lm.id === 'the-eyrie') {
      allBaseBatch.add(new THREE.CylinderGeometry(2.6, 3.8, 3.8, 7), wx, wy - 0.2, wz, '#8d8272');
      riseBatch.add(new THREE.CylinderGeometry(2.0, 2.3, 1.6, 10), 0, 3.6, 0, '#ded6c7');
      riseBatch.add(new THREE.CylinderGeometry(1.6, 1.8, 1.8, 12), 0, 5.2, 0, '#e8e2d6');
      crownBatch.add(new THREE.SphereGeometry(1.45, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, 6.1, 0, '#4f6275');
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        riseBatch.add(new THREE.CylinderGeometry(0.32, 0.42, 4.6, 8), Math.cos(a) * 1.9, 4.4, Math.sin(a) * 1.9, '#e2dacb');
        crownBatch.add(new THREE.ConeGeometry(0.42, 1.15, 8), Math.cos(a) * 1.9, 7.2, Math.sin(a) * 1.9, '#4c86c6');
      }
      crownBatch.add(new THREE.TorusGeometry(0.48, 0.1, 6, 18, Math.PI * 1.4), 0, 8.1, 0, '#e3b852');
      gearRecords.push({ x: wx, y: wy + 3.1, z: wz, scale: 1.9, rotX: 0, speed: 1.25, baseAngle: 0 });
    } else if (lm.id === 'pyke') {
      const stacks = [[-2.0, -0.5, 2.8], [0.4, 0.8, 3.8], [2.4, -0.8, 2.4]];
      for (const [sx, sz, sh] of stacks) {
        allBaseBatch.add(new THREE.CylinderGeometry(0.85, 1.55, sh + 2.2, 6), wx + sx, wy + sh * 0.4 - 1.1, wz + sz, '#474c52');
        riseBatch.add(new THREE.CylinderGeometry(0.68, 0.82, 2.4, 8), sx, sh + 0.8, sz, '#6e737a');
        crownBatch.add(new THREE.ConeGeometry(0.82, 1.15, 8), sx, sh + 2.4, sz, '#363b40');
      }
      crownBatch.add(new THREE.BoxGeometry(2.6, 0.22, 0.38), -0.8, 3.4, 0.15, '#8a6842', 0, -0.48, 0.25);
      crownBatch.add(new THREE.BoxGeometry(2.5, 0.22, 0.38), 1.4, 3.3, 0.0, '#8a6842', 0, 0.66, -0.35);
      gearRecords.push({ x: wx + 0.4, y: wy + 0.55, z: wz + 0.8, scale: 1.85, rotX: 0, speed: -0.85, baseAngle: 0 });
    } else if (lm.id === 'dragonstone') {
      allBaseBatch.add(new THREE.CylinderGeometry(2.8, 3.9, 3.2, 9), wx, wy - 1.2, wz, '#363234');
      if (dragonstoneGeo) {
        const dsMesh = new THREE.Mesh(
          dragonstoneGeo,
          new THREE.MeshStandardMaterial({
            map: textures.rustAlbedo,
            normalMap: textures.rustNormal,
            color: new THREE.Color('#3b373a'),
            roughness: 0.55,
            metalness: 0.45,
          }),
        );
        dsMesh.scale.setScalar(1.45);
        dsMesh.castShadow = tier.shadows;
        riseGroup.add(dsMesh);
      }
      crownBatch.add(new THREE.BoxGeometry(0.7, 0.55, 3.8), 0, 0.45, 2.8, '#4e4648');
      gearRecords.push({ x: wx, y: wy + 0.35, z: wz, scale: 2.3, rotX: 0, speed: 0.65, baseAngle: 0.2 });
    } else if (lm.id === 'braavos') {
      allBaseBatch.add(new THREE.CylinderGeometry(3.8, 4.3, 2.4, 12), wx - 0.5, wy - 1.0, wz + 0.2, '#4d5d66');
      addCurtainWall(riseBatch, 2.8, 0.9, 8, '#a89f8d', '#b8ad98', 1.45);
      if (titanGeo) {
        const titanMesh = new THREE.Mesh(titanGeo, bronzeMat);
        titanMesh.position.set(1.2, 0.2, 1.4);
        titanMesh.rotation.y = -0.55;
        titanMesh.scale.setScalar(1.02);
        titanMesh.castShadow = tier.shadows;
        riseGroup.add(titanMesh);
      }
      gearRecords.push({ x: wx - 2.2, y: wy + 1.4, z: wz + 1.4, scale: 1.15, rotX: Math.PI / 2, speed: 1.4, baseAngle: 0 });
      gearRecords.push({ x: wx - 1.1, y: wy + 1.2, z: wz - 2.0, scale: 1.0, rotX: Math.PI / 2, speed: -1.4, baseAngle: 1.1 });
    } else if (lm.id === 'meereen') {
      let accY = 0;
      for (const [tw, th] of [[3.4, 1.1], [2.6, 1.05], [1.9, 1.0], [1.25, 0.95]]) {
        riseBatch.add(new THREE.BoxGeometry(tw, th, tw), 0, accY + th * 0.5, 0, '#cca56a');
        accY += th;
      }
      crownBatch.add(new THREE.CylinderGeometry(0.55, 0.72, 0.65, 8), 0, accY + 0.32, 0, '#d9a848');
      crownBatch.add(new THREE.ConeGeometry(0.65, 1.15, 4), 0, accY + 1.15, 0, '#e8bf5a');
      gearRecords.push({ x: wx, y: wy + 0.35, z: wz, scale: 2.6, rotX: 0, speed: -0.6, baseAngle: 0 });
    } else if (lm.id === 'oldtown') {
      addCurtainWall(riseBatch, 3.1, 1.0, 8, '#cbb997', '#d8c8a8', 1.4);
      riseBatch.add(new THREE.CylinderGeometry(0.95, 1.28, 3.2, 10), 0, 1.6, 0, '#d6c6a8');
      riseBatch.add(new THREE.CylinderGeometry(0.62, 0.88, 3.0, 10), 0, 4.6, 0, '#e0d2b6');
      riseBatch.add(new THREE.CylinderGeometry(0.42, 0.58, 2.2, 8), 0, 7.0, 0, '#d4af57');
      const beaconMat = new THREE.MeshStandardMaterial({
        color: '#b7f5a6',
        emissive: '#64e369',
        emissiveIntensity: 2.2,
        roughness: 0.2,
      });
      specialBeaconLight = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), beaconMat);
      specialBeaconLight.position.set(0, 8.6, 0);
      riseGroup.add(specialBeaconLight);
    } else if (lm.id === 'the-twins') {
      riseBatch.add(new THREE.BoxGeometry(1.5, 2.8, 1.5), -2.0, 1.4, 0, '#8d8980');
      riseBatch.add(new THREE.BoxGeometry(1.5, 2.8, 1.5), 2.0, 1.4, 0, '#8d8980');
      riseBatch.add(new THREE.BoxGeometry(4.2, 0.65, 0.85), 0, 1.65, 0, '#a39d92');
      riseBatch.add(new THREE.BoxGeometry(1.1, 1.35, 1.1), 0, 2.55, 0, '#6b7e99');
    } else if (lm.id === 'casterly-rock') {
      riseBatch.add(new THREE.ConeGeometry(2.9, 4.2, 6), 0, 2.1, 0, '#b58d58');
      riseBatch.add(new THREE.BoxGeometry(2.2, 1.8, 1.6), 0, 3.4, 0.3, '#cfa34e');
      riseBatch.add(new THREE.ConeGeometry(1.1, 1.5, 6), 0, 4.9, 0.3, '#9a2722');
    } else if (lm.id === 'highgarden') {
      riseBatch.add(new THREE.CylinderGeometry(2.9, 3.1, 0.9, 12), 0, 0.45, 0, '#d9d3be');
      riseBatch.add(new THREE.CylinderGeometry(2.0, 2.15, 1.5, 12), 0, 1.2, 0, '#e3decb');
      riseBatch.add(new THREE.CylinderGeometry(1.15, 1.25, 2.1, 12), 0, 2.1, 0, '#6a8e58');
      riseBatch.add(new THREE.ConeGeometry(0.9, 1.25, 8), 0, 3.6, 0, '#dfb852');
    } else if (lm.id === 'sunspear') {
      riseBatch.add(new THREE.BoxGeometry(3.2, 1.1, 2.8), 0, 0.55, 0, '#d2ae6d');
      riseBatch.add(new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), -0.6, 1.1, 0, '#df933a');
      riseBatch.add(new THREE.CylinderGeometry(0.18, 0.42, 4.4, 8), 0.7, 2.8, 0, '#e5b84b');
      riseBatch.add(new THREE.TorusGeometry(0.65, 0.1, 6, 16), 0.7, 3.4, 0, '#df722b');
    } else if (lm.id === 'vaes-dothrak') {
      riseBatch.add(new THREE.ConeGeometry(1.85, 2.4, 8), 0, 1.2, 0, '#856540');
      riseBatch.add(new THREE.TorusGeometry(2.15, 0.24, 8, 22, Math.PI), 0, 0.4, 1.8, '#c89242');
    } else if (lm.id === 'qarth') {
      riseBatch.add(new THREE.CylinderGeometry(3.3, 3.5, 1.2, 14, 1, true), 0, 0.6, 0, '#c8a66e');
      riseBatch.add(new THREE.CylinderGeometry(2.3, 2.45, 1.8, 12, 1, true), 0, 0.9, 0, '#ba8b48');
      riseBatch.add(new THREE.CylinderGeometry(1.3, 1.45, 2.4, 10), 0, 1.2, 0, '#44464b');
      riseBatch.add(new THREE.SphereGeometry(1.25, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 2.4, 0, '#e0ba62');
    } else if (lm.id === 'old-valyria') {
      riseBatch.add(new THREE.ConeGeometry(1.6, 3.2, 5), -0.8, 1.4, -0.4, '#362b28');
      riseBatch.add(new THREE.ConeGeometry(1.3, 2.6, 5), 1.1, 1.1, 0.7, '#3a2d29');
      riseBatch.add(new THREE.TorusGeometry(1.9, 0.22, 6, 18), 0, 0.35, 0, '#d94d21');
    } else {
      const colMain = lm.sigilColors?.[0] || '#b8a27c';
      if (lm.id === 'harrenhal') {
        for (let t = 0; t < 5; t++) {
          const ta = (t / 5) * Math.PI * 2;
          riseBatch.add(new THREE.CylinderGeometry(0.45, 0.58, 2.4 + (t % 3) * 0.9, 8), Math.cos(ta) * 1.4, 1.4, Math.sin(ta) * 1.4, '#3a3430', (t % 2) * 0.08, 0, 0);
        }
      } else if (lm.id === 'storms-end') {
        riseBatch.add(new THREE.CylinderGeometry(1.9, 2.25, 3.4, 14), 0, 1.7, 0, '#9fa2a0');
        riseBatch.add(new THREE.TorusGeometry(1.95, 0.22, 6, 16), 0, 3.4, 0, '#c89b44', Math.PI / 2, 0, 0);
      } else if (lm.id === 'pentos') {
        riseBatch.add(new THREE.BoxGeometry(2.8, 1.4, 2.6), 0, 0.7, 0, '#c29963');
        riseBatch.add(new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.4, 0, '#dba954');
      } else {
        addCurtainWall(riseBatch, 2.35, 1.1, lm.id === 'riverrun' ? 3 : 4, '#928878', colMain, 1.8);
        riseBatch.add(new THREE.CylinderGeometry(0.75, 0.9, 2.6, 8), 0, 1.3, 0, '#a39886');
        riseBatch.add(new THREE.ConeGeometry(0.95, 1.15, 8), 0, 3.05, 0, colMain);
      }
    }

    const rGeo = riseBatch.buildGeometry();
    if (rGeo) {
      const m = new THREE.Mesh(rGeo, architectureMat);
      m.castShadow = tier.shadows;
      m.receiveShadow = true;
      riseGroup.add(m);
    }

    if (isHero) {
      const cGeo = crownBatch.buildGeometry();
      if (cGeo) {
        const m = new THREE.Mesh(cGeo, architectureMat);
        m.castShadow = tier.shadows;
        m.receiveShadow = true;
        crownGroup.add(m);
      }
    }

    // Determine clear seaward/flat offset for floating House Sigil Medallion
    let sigDx = isHero ? 4.2 : 3.2;
    let sigDz = isHero ? 2.6 : 2.1;
    if (lm.id === 'meereen') {
      sigDx = -4.0;
      sigDz = 3.2;
    } else if (lm.id === 'braavos') {
      sigDx = -4.2;
      sigDz = 2.6;
    }
    const sx = wx + sigDx;
    const sz = wz + sigDz;
    const sy = Math.max(wy, sampleHeight(sx, sz)) + 2.35;

    const colIdx = idx % sigilAtlas.cols;
    const rowIdx = Math.floor(idx / sigilAtlas.cols);
    sigilLocations.push({
      x: sx,
      y: sy,
      z: sz,
      u0: colIdx / sigilAtlas.cols,
      v0: 1.0 - (rowIdx + 1) / sigilAtlas.rows,
      u1: (colIdx + 1) / sigilAtlas.cols,
      v1: 1.0 - rowIdx / sigilAtlas.rows,
    });

    // Invisible click hit proxy over keep (0 draw calls!)
    const hitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(isHero ? 5.2 : 3.8, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitProxy.position.y = 2.2;
    hitProxy.layers.enable(1);
    hitProxy.userData.landmarkId = lm.id;
    anchor.add(hitProxy);
    pickables.push(hitProxy);

    // Low-profile Riveted Bronze Map Plaque resting flush on thin beveled plate (toggleable together!)
    const pw = isHero ? 8.2 : 6.6;
    const ph = isHero ? 2.05 : 1.65;
    let pOffX = 0;
    let pOffZ = isHero ? 7.8 : 5.6;
    if (lm.id === 'meereen') {
      pOffX = -3.6;
      pOffZ = 6.8;
    } else if (lm.id === 'the-wall') {
      pOffX = -5.6;
      pOffZ = 6.0;
    }
    const px = wx + pOffX;
    const pz = wz + pOffZ;
    const plaqueY = Math.max(
      sampleHeight(px, pz),
      sampleHeight(px - pw * 0.42, pz),
      sampleHeight(px + pw * 0.42, pz),
      sampleHeight(px, pz - ph * 0.42),
      sampleHeight(px, pz + ph * 0.42),
    ) + 0.34;

    plaqueBackingBatch.add(
      new THREE.BoxGeometry(pw + 0.22, 0.36, ph + 0.18),
      px,
      plaqueY - 0.19,
      pz,
      '#241a10',
    );

    const pGeo = new THREE.PlaneGeometry(pw, ph);
    pGeo.rotateX(-Math.PI / 2);
    const pu0 = (idx % plaqueAtlas.cols) / plaqueAtlas.cols;
    const pu1 = ((idx % plaqueAtlas.cols) + 1) / plaqueAtlas.cols;
    const pv1 = 1.0 - Math.floor(idx / plaqueAtlas.cols) / plaqueAtlas.rows;
    const pv0 = 1.0 - (Math.floor(idx / plaqueAtlas.cols) + 1) / plaqueAtlas.rows;
    const uv = pGeo.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, THREE.MathUtils.lerp(pu0, pu1, uv.getX(k)), THREE.MathUtils.lerp(pv0, pv1, uv.getY(k)));
    }
    pGeo.translate(px, plaqueY, pz);
    plaqueGeos.push(pGeo.toNonIndexed());
    pGeo.dispose();

    landmarkActors.push({
      data: lm,
      anchor,
      riseGroup,
      crownGroup: isHero ? crownGroup : null,
      unfold: isHero ? 0.45 : 0.35,
      targetUnfold: 1.0,
    });
  }

  // Build 1 Merged Mesh for ALL static landmark bases + plaque pedestals
  const allBasesGeo = allBaseBatch.buildGeometry();
  if (allBasesGeo) {
    const basesMesh = new THREE.Mesh(allBasesGeo, architectureMat);
    basesMesh.castShadow = tier.shadows;
    basesMesh.receiveShadow = true;
    basesMesh.matrixAutoUpdate = false;
    basesMesh.updateMatrix();
    root.add(basesMesh);
  }

  // King's Landing houses InstancedMesh
  const klDummy = new THREE.Object3D();
  klHouseCoords.slice(0, 140).forEach((h, i) => {
    klDummy.position.set(h.x, h.y, h.z);
    klDummy.rotation.set(0, h.rot, 0);
    klDummy.scale.setScalar(h.s);
    klDummy.updateMatrix();
    klHousesInst.setMatrixAt(i, klDummy.matrix);
  });
  klHousesInst.count = Math.min(140, klHouseCoords.length);
  klHousesInst.instanceMatrix.needsUpdate = true;
  klHousesInst.matrixAutoUpdate = false;
  klHousesInst.updateMatrix();
  root.add(klHousesInst);

  // Shared Cogwheels InstancedMesh
  const cogInst = new THREE.InstancedMesh(gearGeo, brassMat, gearRecords.length);
  cogInst.castShadow = false;
  cogInst.receiveShadow = true;
  root.add(cogInst);

  // Shared House Sigil Medallions InstancedMesh (1 draw call + atlas UV attribute!)
  const sigilGeo = new THREE.CylinderGeometry(1.32, 1.32, 0.28, 20);
  const sigilCount = sigilLocations.length;
  const uvRectArr = new Float32Array(sigilCount * 4);
  const selArr = new Float32Array(sigilCount);
  sigilLocations.forEach((sl, i) => {
    uvRectArr[i * 4] = sl.u0;
    uvRectArr[i * 4 + 1] = sl.v0;
    uvRectArr[i * 4 + 2] = sl.u1;
    uvRectArr[i * 4 + 3] = sl.v1;
  });
  const aUvRectAttr = new THREE.InstancedBufferAttribute(uvRectArr, 4);
  const aSelectedAttr = new THREE.InstancedBufferAttribute(selArr, 1);
  sigilGeo.setAttribute('aUvRect', aUvRectAttr);
  sigilGeo.setAttribute('aSelected', aSelectedAttr);

  const sigilMat = new THREE.MeshStandardMaterial({
    map: sigilAtlas.tex,
    roughness: 0.34,
    metalness: 0.45,
    emissive: new THREE.Color('#f0c259'),
    emissiveIntensity: 0.16,
  });
  sigilMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aUvRect;
         attribute float aSelected;
         varying vec4 vSigilUvRect;
         varying float vSigilSelected;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vSigilUvRect = aUvRect;
         vSigilSelected = aSelected;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec4 vSigilUvRect;
         varying float vSigilSelected;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
           vec2 remappedUv = mix(vSigilUvRect.xy, vSigilUvRect.zw, vMapUv);
           vec4 sampledDiffuseColor = texture2D( map, remappedUv );
           diffuseColor *= sampledDiffuseColor;
         #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance *= (1.0 + vSigilSelected * 3.5);`,
      );
  };
  sigilMat.customProgramCacheKey = () => 'got_sigil_atlas_inst_v1';

  const sigilInst = new THREE.InstancedMesh(sigilGeo, sigilMat, sigilCount);
  sigilInst.layers.enable(1);
  sigilInst.userData.isSigilInst = true;
  root.add(sigilInst);
  pickables.unshift(sigilInst);

  // Merged Riveted Map Name Plaques + Thin Backing Slabs grouped together (clean hide/show!)
  const plaqueGroup = new THREE.Group();
  const backingGeo = plaqueBackingBatch.buildGeometry();
  if (backingGeo) {
    const backingMesh = new THREE.Mesh(backingGeo, architectureMat);
    backingMesh.receiveShadow = true;
    backingMesh.matrixAutoUpdate = false;
    backingMesh.updateMatrix();
    plaqueGroup.add(backingMesh);
  }
  const mergedPlaquesGeo = mergeGeometries(plaqueGeos, false);
  for (const g of plaqueGeos) g.dispose();
  const plaquesMesh = new THREE.Mesh(
    mergedPlaquesGeo,
    new THREE.MeshBasicMaterial({
      map: plaqueAtlas.tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  plaquesMesh.matrixAutoUpdate = false;
  plaquesMesh.updateMatrix();
  plaqueGroup.add(plaquesMesh);
  root.add(plaqueGroup);

  let unfoldAllMode = false;
  let activeLandmarkId = null;

  const _cogDummy = new THREE.Object3D();
  const _sigDummy = new THREE.Object3D();

  return {
    group: root,
    actors: landmarkActors,
    pickables,
    sigilInst,
    setPlaquesVisible(visible) {
      plaqueGroup.visible = visible;
    },
    setUnfoldAll(enabled) {
      unfoldAllMode = enabled;
    },
    setSelectedLandmark(id) {
      activeLandmarkId = id;
    },
    replayLandmarkRise(id) {
      const actor = landmarkActors.find((a) => a.data.id === id);
      if (actor) actor.unfold = 0.04;
    },
    setAtmosphere(cfg) {
      const showBreach = cfg.winterProgress > 0.45;
      wallIceMat.emissiveIntensity = cfg.winterProgress * 0.48;
      eastSolidMesh.visible = !showBreach;
      breachGroup.visible = showBreach;
      if (breachLight) {
        breachLight.intensity = showBreach ? 180 : 0;
      }
      if (specialBeaconLight) {
        specialBeaconLight.material.emissiveIntensity = cfg.beaconIntensity * 1.4;
      }
    },
    setQuality(nextTier) {
      for (const a of landmarkActors) {
        a.riseGroup.traverse((c) => {
          if (c.isMesh) c.castShadow = nextTier.shadows;
        });
      }
    },
    update(dt, elapsed, cameraPos) {
      if (elevatorCageMesh) {
        elevatorCageMesh.position.y = elevatorBaseY + (0.5 + 0.5 * Math.sin(elapsed * 0.72)) * 4.9;
      }
      if (specialBeaconLight) {
        specialBeaconLight.rotation.y += dt * 1.8;
      }

      for (let i = 0; i < gearRecords.length; i++) {
        const g = gearRecords[i];
        _cogDummy.position.set(g.x, g.y, g.z);
        _cogDummy.rotation.set(g.rotX, g.baseAngle + elapsed * g.speed, 0);
        _cogDummy.scale.setScalar(g.scale);
        _cogDummy.updateMatrix();
        cogInst.setMatrixAt(i, _cogDummy.matrix);
      }
      cogInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < landmarkActors.length; i++) {
        const a = landmarkActors[i];
        const dist = Math.hypot(cameraPos.x - a.data.x, cameraPos.z - a.data.z);
        const isSelected = a.data.id === activeLandmarkId;
        a.targetUnfold = unfoldAllMode || isSelected || dist < 58 ? 1.0 : 0.28;
        a.unfold = THREE.MathUtils.lerp(a.unfold, a.targetUnfold, 1 - Math.exp(-dt * 2.8));

        const u = a.unfold;
        a.riseGroup.scale.y = THREE.MathUtils.lerp(0.2, 1.0, u);
        a.riseGroup.position.y = THREE.MathUtils.lerp(-0.4, 0.0, u);
        if (a.crownGroup) {
          a.crownGroup.position.y = THREE.MathUtils.lerp(-1.1, 0.0, Math.min(1, u * 1.15));
        }

        const sl = sigilLocations[i];
        _sigDummy.position.set(sl.x, sl.y + Math.sin(elapsed * 1.6 + i) * 0.14, sl.z);
        _sigDummy.rotation.set(Math.PI * 0.34, elapsed * (isSelected ? 1.5 : 0.55), 0);
        _sigDummy.scale.setScalar(isSelected ? 1.18 : 1.0);
        _sigDummy.updateMatrix();
        sigilInst.setMatrixAt(i, _sigDummy.matrix);
        selArr[i] = isSelected ? 1.0 : 0.0;
      }
      sigilInst.instanceMatrix.needsUpdate = true;
      aSelectedAttr.needsUpdate = true;
    },
  };
}
