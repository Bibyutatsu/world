import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMistMaterial } from './shaders.js';

/**
 * Builds high-density, frustum-culled Hogwarts Grounds:
 * - Up to 3,600 Scots Pines across 4 spatial quadrant InstancedMeshes (6 tris/tree, 0 shadow-pass stalls)
 * - 3D Instanced Highland grass & heather tufts
 * - Scale-accurate Hagrid's Hut with continuous dry-stone garden wall & pumpkin patch
 * - Weathered Quidditch Stadium with 3-tier open timber bleachers & golden hoops
 */
export function buildHogwartsGrounds({ textures, sampleHeight, tier, atmoKey }) {
  const group = new THREE.Group();

  // =========================================================================
  // 1. FORBIDDEN FOREST: 4-Quadrant Chunked Conifer Cards (6 tris per tree!)
  // =========================================================================
  const maxTotalTrees = 3600;
  const maxPerQuad = 1200;

  // 3 intersecting vertical planes (0°, 60°, 120°) with base at y = 0, height = 11.5m
  const card = new THREE.PlaneGeometry(7.2, 11.5);
  card.translate(0, 5.75, 0);
  const c0 = card.clone().toNonIndexed();
  const c1 = card.clone().toNonIndexed();
  c1.rotateY(Math.PI / 3);
  const c2 = card.clone().toNonIndexed();
  c2.rotateY((Math.PI * 2) / 3);
  card.dispose();

  const treeGeo = mergeGeometries([c0, c1, c2], false);
  c0.dispose();
  c1.dispose();
  c2.dispose();

  const treeMat = new THREE.MeshStandardMaterial({
    map: textures.pineTreeCard,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.02,
  });

  const quadrants = ['NE', 'NW', 'SE', 'SW'];
  const quadBuckets = { NE: [], NW: [], SE: [], SW: [] };
  const treePositions = [];

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let totalPlaced = 0;
  let attempts = 0;

  while (totalPlaced < maxTotalTrees && attempts < 22000) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 56 + Math.sqrt(rand()) * 215; // denser coverage out to mountain slopes
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const h = sampleHeight(x, z);
    if (h < 4.5 || h > 64) continue;

    // Exclude Castle Promontory, Viaduct, Courtyards, and Greenhouses
    if (x > -55 && x < 98 && z > -64 && z < 66) continue;
    // Exclude Boathouse Cove
    if (Math.hypot(x + 22, z - 52) < 34) continue;
    // Exclude Quidditch Pitch valley
    if (Math.hypot(x + 142, z + 62) < 62) continue;
    // Exclude Hagrid's Hut clearing
    if (Math.hypot(x - 105, z - 49) < 17) continue;
    // Exclude Owlery crag
    if (Math.hypot(x + 64, z + 52) < 15) continue;
    // Keep Forbidden Forest Spider Glade open so spiders & paths stay clear
    if (Math.hypot(x - 134, z - 50) < 19) continue;

    // Dense Forbidden Forest blanketing East & North slopes; lighter scatter West
    const eastNorthBias = x > 52 || z < -68 ? 0.96 : 0.22;
    if (rand() > eastNorthBias) continue;

    const qKey = (z < 0 ? 'N' : 'S') + (x >= 0 ? 'E' : 'W');
    if (quadBuckets[qKey].length >= maxPerQuad) continue;

    const s = 1.05 + rand() * 0.72; // 12m - 19.5m realistic Scots pines
    quadBuckets[qKey].push({
      x,
      y: h - 0.4,
      z,
      rx: (rand() - 0.5) * 0.06,
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.06,
      sx: s,
      sy: s * (0.9 + rand() * 0.28),
      sz: s,
      shade: 0.72 + rand() * 0.45,
    });
    if (x > 95 && z > 15 && z < 85) {
      treePositions.push({ x, z });
    }
    totalPlaced++;
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const quadMeshes = [];

  for (const qKey of quadrants) {
    const items = quadBuckets[qKey];
    if (items.length === 0) continue;
    const mesh = new THREE.InstancedMesh(treeGeo, treeMat, items.length);
    // Crucial perf win: foliage cards skip dynamic shadow pass (terrain has baked forest AO)
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      color.setRGB(it.shade, it.shade, it.shade);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    quadMeshes.push({ mesh, maxCount: items.length });
  }

  function applyForestBudget(targetCount) {
    const ratio = Math.min(1, targetCount / Math.max(1, totalPlaced));
    for (const q of quadMeshes) {
      q.mesh.count = Math.round(q.maxCount * ratio);
    }
  }
  applyForestBudget(tier.forestCount);

  // =========================================================================
  // 2. 3D HIGHLAND GRASS & HEATHER TUFTS (InstancedMesh crossed cards)
  // =========================================================================
  const maxGrass = 2600;
  const gPlane = new THREE.PlaneGeometry(1.1, 0.75);
  gPlane.translate(0, 0.36, 0);
  const g1 = gPlane.clone().toNonIndexed();
  const g2 = gPlane.clone().toNonIndexed();
  g2.rotateY(Math.PI / 2);
  gPlane.dispose();
  const grassGeo = mergeGeometries([g1, g2], false);
  g1.dispose();
  g2.dispose();

  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassTuft,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.9,
  });

  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, maxGrass);
  let placedGrass = 0;
  let grassTries = 0;
  while (placedGrass < maxGrass && grassTries < 9500) {
    grassTries++;
    const zone = grassTries % 4;
    let x, z;
    if (zone === 0) {
      x = 55 + rand() * 95;
      z = -35 + rand() * 105;
    } else if (zone === 1) {
      x = -190 + rand() * 100;
      z = -110 + rand() * 100;
    } else {
      x = -90 + rand() * 210;
      z = -80 + rand() * 170;
    }

    const h = sampleHeight(x, z);
    if (h < 1.2 || h > 36) continue;
    if (x > -34 && x < 48 && z > -42 && z < 26) continue;
    if (Math.hypot(x + 142, z + 62) < 28) continue;

    const gs = 0.8 + rand() * 0.85;
    dummy.position.set(x, h - 0.08, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(gs, gs, gs);
    dummy.updateMatrix();
    grassInst.setMatrixAt(placedGrass, dummy.matrix);
    placedGrass++;
  }
  grassInst.count = Math.min(placedGrass, tier.grassCount);
  grassInst.instanceMatrix.needsUpdate = true;
  grassInst.computeBoundingSphere();
  grassInst.matrixAutoUpdate = false;
  grassInst.updateMatrix();
  group.add(grassInst);

  // =========================================================================
  // 3. HAGRID'S HUT & TERRAIN-HUGGING DRY-STONE GARDEN (106, y, 48)
  // =========================================================================
  const hagGroup = new THREE.Group();
  const hagY = sampleHeight(106, 48);
  hagGroup.position.set(106, hagY, 48);

  const hutStoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneAlbedo,
    normalMap: textures.stoneNormal,
    roughnessMap: textures.stoneRoughness,
    roughness: 0.92,
  });
  const hutRoofMat = new THREE.MeshStandardMaterial({
    map: textures.slateAlbedo,
    normalMap: textures.slateNormal,
    roughness: 0.72,
  });
  const hutTimberMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    normalMap: textures.barkNormal,
    color: new THREE.Color('#6b5039'),
    roughness: 0.88,
  });
  const warmWinMat = new THREE.MeshStandardMaterial({
    map: textures.windowAlbedo,
    emissiveMap: textures.windowEmissive,
    emissive: '#ff9d2e',
    emissiveIntensity: 0.0,
  });

  const hutBody = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.65, 4.2, 10), hutStoneMat);
  hutBody.position.y = 1.9;
  hutBody.castShadow = true;
  hutBody.receiveShadow = true;

  const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 3.4, 10), hutRoofMat);
  hutRoof.position.y = 5.5;
  hutRoof.castShadow = true;

  const hutAnnex = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.2, 3.2, 10), hutStoneMat);
  hutAnnex.position.set(3.2, 1.4, 1.2);
  const annexRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.4, 10), hutRoofMat);
  annexRoof.position.set(3.2, 4.1, 1.2);

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.5, 0.9), hutStoneMat);
  chimney.position.set(-1.6, 5.4, -1.4);

  const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.28), hutTimberMat);
  door.position.set(0, 1.08, 3.45);
  const doorStep = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.35, 1.1), hutStoneMat);
  doorStep.position.set(0, 0.15, 3.9);

  const hutWin1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.18), warmWinMat);
  hutWin1.position.set(-2.35, 2.2, 2.55);
  hutWin1.rotation.y = -0.75;
  const hutWin2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.18), warmWinMat);
  hutWin2.position.set(2.35, 2.2, 2.55);
  hutWin2.rotation.y = 0.75;

  const hagLight = new THREE.PointLight('#ff9a35', 0, 24, 1.8);
  hagLight.position.set(0, 2.8, 5.2);
  hagGroup.add(hutBody, hutRoof, hutAnnex, annexRoof, chimney, door, doorStep, hutWin1, hutWin2, hagLight);
  hagGroup.matrixAutoUpdate = false;
  hagGroup.updateMatrix();

  // Continuous terrain-following dry-stone garden wall
  const wallPostGeo = new THREE.BoxGeometry(2.75, 1.25, 0.58);
  const wallCount = 24;
  const gardenWalls = new THREE.InstancedMesh(wallPostGeo, hutStoneMat, wallCount);
  gardenWalls.castShadow = true;
  gardenWalls.receiveShadow = true;
  let wallIdx = 0;
  for (let i = 0; i < wallCount; i++) {
    const a = (i / wallCount) * Math.PI * 2;
    if (a > 2.2 && a < 2.75) continue;
    const wx = 104.5 + Math.cos(a) * 9.5;
    const wz = 49.5 + Math.sin(a) * 9.5;
    const wy = sampleHeight(wx, wz);
    dummy.position.set(wx, wy + 0.42, wz);
    dummy.rotation.set(0, -a + Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    gardenWalls.setMatrixAt(wallIdx++, dummy.matrix);
  }
  gardenWalls.count = wallIdx;
  gardenWalls.instanceMatrix.needsUpdate = true;
  gardenWalls.matrixAutoUpdate = false;
  gardenWalls.updateMatrix();
  group.add(gardenWalls);

  const soilBed = new THREE.Mesh(
    new THREE.CircleGeometry(3.6, 20),
    new THREE.MeshStandardMaterial({ color: '#3b2c1e', roughness: 0.96 }),
  );
  soilBed.rotation.x = -Math.PI / 2;
  soilBed.position.set(99.5, sampleHeight(99.5, 52.5) + 0.06, 52.5);
  soilBed.matrixAutoUpdate = false;
  soilBed.updateMatrix();
  group.add(soilBed);

  const pumpkinGeo = new THREE.SphereGeometry(0.45, 10, 7);
  const pPos = pumpkinGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const vx = pPos.getX(i);
    const vy = pPos.getY(i);
    const vz = pPos.getZ(i);
    const rib = 1.0 + 0.1 * Math.cos(Math.atan2(vz, vx) * 8.0);
    pPos.setXYZ(i, vx * 1.15 * rib, vy * 0.78, vz * 1.15 * rib);
  }
  pumpkinGeo.computeVertexNormals();
  const pumpkinMat = new THREE.MeshStandardMaterial({ color: '#d46218', roughness: 0.76 });
  const pumpkins = new THREE.InstancedMesh(pumpkinGeo, pumpkinMat, 16);
  for (let i = 0; i < 16; i++) {
    const px = 101.2 - (i % 4) * 1.35;
    const pz = 50.8 + Math.floor(i / 4) * 1.25;
    const py = sampleHeight(px, pz);
    dummy.position.set(px, py + 0.3, pz);
    dummy.rotation.set(0, i * 0.7, 0);
    const ps = 0.78 + (i % 3) * 0.25;
    dummy.scale.set(ps, ps, ps);
    dummy.updateMatrix();
    pumpkins.setMatrixAt(i, dummy.matrix);
  }
  pumpkins.instanceMatrix.needsUpdate = true;
  pumpkins.matrixAutoUpdate = false;
  pumpkins.updateMatrix();
  group.add(pumpkins);
  group.add(hagGroup);

  // =========================================================================
  // 4. QUIDDITCH STADIUM (-142, y, -62)
  // =========================================================================
  const quidGroup = new THREE.Group();
  const quidY = sampleHeight(-142, -62);
  quidGroup.position.set(-142, quidY, -62);
  quidGroup.rotation.y = 0.35;

  const turfGeo = new THREE.CircleGeometry(30, 40);
  turfGeo.rotateX(-Math.PI / 2);
  turfGeo.scale(0.68, 1, 1.42);
  const turfMat = new THREE.MeshStandardMaterial({
    map: textures.terrainAlbedo,
    normalMap: textures.terrainNormal,
    color: new THREE.Color('#5a7a42'),
    roughness: 0.92,
  });
  const turf = new THREE.Mesh(turfGeo, turfMat);
  turf.position.y = 0.08;
  turf.receiveShadow = true;
  quidGroup.add(turf);

  const chalkMat = new THREE.MeshBasicMaterial({ color: '#d9dfd0', side: THREE.DoubleSide, transparent: true, opacity: 0.72 });
  const centerRing = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.45, 32), chalkMat);
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.14;
  const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(39, 0.25), chalkMat);
  centerLine.rotation.x = -Math.PI / 2;
  centerLine.position.y = 0.14;
  quidGroup.add(centerRing, centerLine);

  const houseCloths = ['#6b2222', '#22452b', '#243a5e', '#997a33'];
  const standTowerGeo = new THREE.CylinderGeometry(1.25, 1.65, 14.5, 8);
  const standDeckGeo = new THREE.CylinderGeometry(1.9, 1.5, 1.1, 8);
  const standRoofGeo = new THREE.ConeGeometry(2.1, 4.8, 8);

  const bTier1 = new THREE.BoxGeometry(7.6, 0.45, 0.85).toNonIndexed();
  bTier1.translate(0, 1.0, -0.75);
  const bTier2 = new THREE.BoxGeometry(7.6, 0.45, 0.85).toNonIndexed();
  bTier2.translate(0, 2.0, 0.0);
  const bTier3 = new THREE.BoxGeometry(7.6, 0.45, 0.85).toNonIndexed();
  bTier3.translate(0, 3.0, 0.75);
  const bPostL = new THREE.BoxGeometry(0.3, 3.3, 2.2).toNonIndexed();
  bPostL.translate(-3.4, 1.65, 0);
  const bPostR = new THREE.BoxGeometry(0.3, 3.3, 2.2).toNonIndexed();
  bPostR.translate(3.4, 1.65, 0);
  const bleacherBase = mergeGeometries([bTier1, bTier2, bTier3, bPostL, bPostR], false);
  for (const bg of [bTier1, bTier2, bTier3, bPostL, bPostR]) bg.dispose();

  // Batch Quidditch stadium static pieces into 7 draw calls instead of 60
  const quidTimberParts = [];
  const quidRoofParts = [];
  const quidGoldParts = [];
  const clothBuckets = [[], [], [], []];
  const qMat4 = new THREE.Matrix4();
  const qLook = new THREE.Object3D();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tx = Math.cos(a) * 22.0;
    const tz = Math.sin(a) * 43.0;

    const pGeo = standTowerGeo.clone().toNonIndexed();
    qMat4.makeTranslation(tx, 7.2, tz);
    pGeo.applyMatrix4(qMat4);
    quidTimberParts.push(pGeo);

    const cGeo = standDeckGeo.clone().toNonIndexed();
    qMat4.makeTranslation(tx, 14.5, tz);
    cGeo.applyMatrix4(qMat4);
    clothBuckets[i % 4].push(cGeo);

    const rGeo = standRoofGeo.clone().toNonIndexed();
    qMat4.makeTranslation(tx, 17.4, tz);
    rGeo.applyMatrix4(qMat4);
    quidRoofParts.push(rGeo);

    const ba = ((i + 0.5) / 12) * Math.PI * 2;
    qLook.position.set(Math.cos(ba) * 21.8, 0, Math.sin(ba) * 42.6);
    qLook.lookAt(0, 0, 0);
    qLook.updateMatrix();
    const bGeo = bleacherBase.clone();
    bGeo.applyMatrix4(qLook.matrix);
    quidTimberParts.push(bGeo);
  }
  standTowerGeo.dispose();
  standDeckGeo.dispose();
  standRoofGeo.dispose();
  bleacherBase.dispose();

  const goldMat = new THREE.MeshStandardMaterial({
    color: '#d9ad45',
    roughness: 0.25,
    metalness: 0.88,
  });
  for (const endSign of [-1, 1]) {
    const ez = endSign * 33;
    for (const o of [
      { x: -4.2, h: 10.5 },
      { x: 0, h: 15.0 },
      { x: 4.2, h: 10.5 },
    ]) {
      const poleG = new THREE.CylinderGeometry(0.14, 0.18, o.h, 8).toNonIndexed();
      qMat4.makeTranslation(o.x, o.h * 0.5, ez);
      poleG.applyMatrix4(qMat4);
      quidGoldParts.push(poleG);

      const hoopG = new THREE.TorusGeometry(1.75, 0.14, 8, 24).toNonIndexed();
      qMat4.makeTranslation(o.x, o.h + 1.75, ez);
      hoopG.applyMatrix4(qMat4);
      quidGoldParts.push(hoopG);
    }
  }

  const quidTimberMesh = new THREE.Mesh(mergeGeometries(quidTimberParts, false), hutTimberMat);
  quidTimberMesh.castShadow = true;
  quidTimberMesh.receiveShadow = true;
  const quidRoofMesh = new THREE.Mesh(mergeGeometries(quidRoofParts, false), hutRoofMat);
  const quidGoldMesh = new THREE.Mesh(mergeGeometries(quidGoldParts, false), goldMat);
  quidGroup.add(quidTimberMesh, quidRoofMesh, quidGoldMesh);
  for (const list of [quidTimberParts, quidRoofParts, quidGoldParts]) {
    for (const g of list) g.dispose();
  }
  for (let c = 0; c < 4; c++) {
    const cMat = new THREE.MeshStandardMaterial({ color: houseCloths[c], roughness: 0.85 });
    const cMesh = new THREE.Mesh(mergeGeometries(clothBuckets[c], false), cMat);
    quidGroup.add(cMesh);
    for (const g of clothBuckets[c]) g.dispose();
  }

  const quidLight = new THREE.PointLight('#ffd28a', 0, 110, 1.4);
  quidLight.position.set(0, 24, 0);
  quidGroup.add(quidLight);
  quidGroup.matrixAutoUpdate = false;
  quidGroup.updateMatrix();
  group.add(quidGroup);

  // =========================================================================
  // 5. DRIFTING HIGHLAND MIST RIBBONS
  // =========================================================================
  const mistMat = createMistMaterial(atmoKey);
  const mistGeo = new THREE.PlaneGeometry(95, 52);
  mistGeo.rotateX(-Math.PI / 2);

  const maxMist = 12;
  const mistMeshes = [];
  for (let i = 0; i < maxMist; i++) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const angle = (i / maxMist) * Math.PI * 2;
    const rad = 40 + (i % 5) * 32;
    m.position.set(
      Math.cos(angle) * rad - 12,
      2.5 + (i % 4) * 5.2,
      Math.sin(angle) * rad + 45,
    );
    m.rotation.y = angle * 0.5;
    m.visible = i < tier.mistLayers;
    group.add(m);
    mistMeshes.push({ mesh: m, baseX: m.position.x, speed: 0.8 + (i % 3) * 0.4, phase: i * 1.3 });
  }

  return {
    group,
    mistMat,
    treePositions,
    setQuality(nextTier) {
      applyForestBudget(nextTier.forestCount);
      grassInst.count = Math.min(placedGrass, nextTier.grassCount);
      for (let i = 0; i < mistMeshes.length; i++) {
        mistMeshes[i].mesh.visible = i < nextTier.mistLayers;
      }
    },
    setAtmosphere(cfg) {
      mistMat.uniforms.uColor.value.copy(cfg.mistColor);
      mistMat.uniforms.uOpacity.value = cfg.mistOpacity;
      warmWinMat.emissiveIntensity = cfg.windowEmissive;
      hagLight.intensity = cfg.windowEmissive > 0.1 ? 55 : 0;
      quidLight.intensity = cfg.windowEmissive > 0.1 ? 240 : 0;
    },
    update(dt, elapsed) {
      mistMat.uniforms.uTime.value = elapsed;
      for (const item of mistMeshes) {
        if (!item.mesh.visible) continue;
        item.mesh.position.x = item.baseX + Math.sin(elapsed * 0.08 * item.speed + item.phase) * 14;
      }
    },
  };
}
