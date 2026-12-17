import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  applyFloatingRockShader,
  applyBioluminescentFoliageShader,
  createWaterfallMaterial,
  createMistMaterial,
} from './shaders.js';

/**
 * Builds the 10 Floating Hallelujah Monoliths, hanging vine-root bridges,
 * 5 animated cascading waterfalls + mist plumes, the Tree of Souls sanctuary,
 * bioluminescent instanced forest/spiral ferns, and canopy mist layers.
 */
export async function buildPandoraIslands({ textures, sampleHeight, meta, tier, atmoCfg }) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const monolithGltf = await gltfLoader.loadAsync('./models/floating_monolith.glb');
  let monolithGeo = null;
  monolithGltf.scene.traverse((c) => {
    if (c.isMesh && !monolithGeo) {
      monolithGeo = c.geometry;
      if (!monolithGeo.attributes.normal) monolithGeo.computeVertexNormals();
    }
  });

  // =========================================================================
  // 1. 10 FLOATING HALLELUJAH MONOLITHS (y = 40..102)
  // =========================================================================
  const monolithSpecs = [
    { id: 'sovereign-spire', x: -60, y: 68, z: -86, rx: 22, rz: 20, hScale: 18.5, rotY: 0.4 },
    { id: 'eywa-crown', x: 66, y: 86, z: -90, rx: 24, rz: 21, hScale: 20.5, rotY: 1.5 },
    { id: 'arch-sentinel', x: -128, y: 78, z: -20, rx: 19, rz: 17, hScale: 16.5, rotY: 2.3 },
    { id: 'waterfall-twin', x: 80, y: 52, z: -22, rx: 20, rz: 18, hScale: 14.0, rotY: 0.9 },
    { id: 'canopy-heart', x: -94, y: 50, z: 50, rx: 23, rz: 21, hScale: 11.8, rotY: 1.9 },
    { id: 'emerald-bastion', x: 116, y: 74, z: 42, rx: 21, rz: 19, hScale: 17.5, rotY: 2.9 },
    { id: 'toruk-roost', x: -4, y: 102, z: -138, rx: 26, rz: 23, hScale: 22.0, rotY: 0.1 },
    { id: 'lagoon-gate-w', x: -138, y: 64, z: 104, rx: 17, rz: 15, hScale: 13.5, rotY: 1.1 },
    { id: 'lagoon-gate-e', x: 78, y: 56, z: 74, rx: 18, rz: 17, hScale: 11.5, rotY: 2.4 },
    { id: 'sky-needle', x: 30, y: 92, z: -48, rx: 13, rz: 12, hScale: 16.5, rotY: 0.7 },
  ];

  const monolithMat = new THREE.MeshStandardMaterial({
    map: textures.mossrockAlbedo,
    normalMap: textures.mossrockNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.mossrockRoughness,
    roughness: 0.88,
    metalness: 0.04,
  });
  const monolithUniforms = applyFloatingRockShader(monolithMat, {
    mossAlbedo: textures.mossrockAlbedo,
  });
  monolithUniforms.uBioGlow.value = atmoCfg.bioGlow;

  const monolithObstacles = [];
  if (monolithGeo) {
    const monolithInst = new THREE.InstancedMesh(monolithGeo, monolithMat, monolithSpecs.length);
    monolithInst.castShadow = true;
    monolithInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < monolithSpecs.length; i++) {
      const m = monolithSpecs[i];
      const groundY = Math.max(0, sampleHeight(m.x, m.z));
      const maxSafeH = (m.y - (groundY + 12.5)) / 2.55;
      const safeHScale = Math.max(7.5, Math.min(m.hScale, maxSafeH));

      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(m.rx, safeHScale, m.rz);
      dummy.updateMatrix();
      monolithInst.setMatrixAt(i, dummy.matrix);

      monolithObstacles.push({
        id: m.id,
        x: m.x,
        topY: m.y,
        bottomY: m.y - safeHScale * 2.55,
        radius: Math.max(m.rx, m.rz) * 1.08,
      });
    }
    monolithInst.instanceMatrix.needsUpdate = true;
    monolithInst.computeBoundingSphere();
    monolithInst.matrixAutoUpdate = false;
    monolithInst.updateMatrix();
    group.add(monolithInst);
  }

  // =========================================================================
  // 2. HANGING VINE-ROOT BRIDGES LINKING FLOATING PEAKS
  // =========================================================================
  const vineMat = new THREE.MeshStandardMaterial({
    map: textures.spiritbarkAlbedo,
    normalMap: textures.spiritbarkNormal,
    roughnessMap: textures.spiritbarkRoughness,
    color: new THREE.Color('#3b4e32'),
    roughness: 0.92,
  });

  const bridgeLinks = [
    [6, 0], // Toruk Roost <-> Sovereign Spire
    [6, 1], // Toruk Roost <-> Eywa Crown
    [0, 2], // Sovereign Spire <-> Arch Sentinel
    [2, 4], // Arch Sentinel <-> Canopy Heart
    [1, 3], // Eywa Crown <-> Waterfall Twin
    [3, 5], // Waterfall Twin <-> Emerald Bastion
    [5, 8], // Emerald Bastion <-> Lagoon Gate East
    [0, 9], // Sovereign Spire <-> Sky Needle
  ];

  const vineParts = [];
  for (let idx = 0; idx < bridgeLinks.length; idx++) {
    const [ia, ib] = bridgeLinks[idx];
    const a = monolithSpecs[ia];
    const b = monolithSpecs[ib];
    const dirX = b.x - a.x;
    const dirZ = b.z - a.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;

    const p0 = new THREE.Vector3(a.x + nx * a.rx * 0.72, a.y - 2.5, a.z + nz * a.rz * 0.72);
    const p2 = new THREE.Vector3(b.x - nx * b.rx * 0.72, b.y - 2.5, b.z - nz * b.rz * 0.72);
    const sag = Math.min(18.0, len * 0.16);
    const p1 = new THREE.Vector3((p0.x + p2.x) * 0.5, (p0.y + p2.y) * 0.5 - sag, (p0.z + p2.z) * 0.5);

    const mainCurve = new THREE.CatmullRomCurve3([p0, p1, p2]);
    vineParts.push(new THREE.TubeGeometry(mainCurve, 22, 0.62, 6, false).toNonIndexed());

    // Braided companion root strand slightly offset
    const sideOffset = new THREE.Vector3(-nz * 1.4, -1.2, nx * 1.4);
    const braidCurve = new THREE.CatmullRomCurve3([
      p0.clone().add(sideOffset),
      p1.clone().add(new THREE.Vector3(nz * 1.5, -2.4, -nx * 1.5)),
      p2.clone().add(sideOffset),
    ]);
    vineParts.push(new THREE.TubeGeometry(braidCurve, 18, 0.36, 5, false).toNonIndexed());

    // 3 hanging liana drapes dropping from under each vine bridge
    for (let h = 1; h <= 3; h++) {
      const pt = mainCurve.getPointAt(h * 0.25);
      const dropLen = 6.0 + ((idx * 5 + h * 3) % 7) * 1.3;
      const hangCurve = new THREE.CatmullRomCurve3([
        pt,
        new THREE.Vector3(pt.x + 0.6, pt.y - dropLen * 0.5, pt.z - 0.5),
        new THREE.Vector3(pt.x - 0.3, pt.y - dropLen, pt.z + 0.4),
      ]);
      vineParts.push(new THREE.TubeGeometry(hangCurve, 6, 0.14, 4, false).toNonIndexed());
    }
  }

  // Hanging root clusters dangling under monolith spires
  for (let i = 0; i < monolithSpecs.length; i++) {
    const m = monolithSpecs[i];
    const obs = monolithObstacles[i];
    if (!obs) continue;
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + i * 0.7;
      const rx = Math.cos(ang) * m.rx * 0.48;
      const rz = Math.sin(ang) * m.rz * 0.48;
      const startY = m.y - (m.y - obs.bottomY) * 0.42;
      const drop = 7.5 + (k % 3) * 3.5;
      const rCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(m.x + rx, startY, m.z + rz),
        new THREE.Vector3(m.x + rx * 0.92, startY - drop * 0.55, m.z + rz * 0.92),
        new THREE.Vector3(m.x + rx * 0.85, startY - drop, m.z + rz * 0.85),
      ]);
      vineParts.push(new THREE.TubeGeometry(rCurve, 6, 0.20, 4, false).toNonIndexed());
    }
  }

  const mergedVines = mergeGeometries(vineParts, false);
  for (const g of vineParts) g.dispose();
  const vineMesh = new THREE.Mesh(mergedVines, vineMat);
  vineMesh.castShadow = true;
  vineMesh.matrixAutoUpdate = false;
  vineMesh.updateMatrix();
  group.add(vineMesh);

  // =========================================================================
  // 3. 5 ANIMATED CASCADING WATERFALLS + MIST PLUMES
  // =========================================================================
  function buildWaterfallRibbonGeometry(start, end, width = 8.0, segY = 26, segX = 6) {
    const positions = [];
    const uvs = [];
    const indices = [];

    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const horizLen = Math.hypot(dx, dz) || 1;
    const perpX = -dz / horizLen;
    const perpZ = dx / horizLen;

    for (let iy = 0; iy <= segY; iy++) {
      const t = iy / segY; // 0 = top cliff lip, 1 = lagoon surface
      // Parabolic cascade arc: projects forward off lip then plunges vertically
      const hProg = Math.pow(t, 0.46);
      const yProg = Math.pow(t, 1.72);
      const cx = start.x + dx * hProg;
      const cy = THREE.MathUtils.lerp(start.y, end.y, yProg);
      const cz = start.z + dz * hProg;
      const w = width * (0.78 + 0.42 * t);

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const side = (u - 0.5) * w;
        const bulge = Math.sin(u * Math.PI) * 1.15;
        positions.push(
          cx + perpX * side + (dx / horizLen) * bulge,
          cy,
          cz + perpZ * side + (dz / horizLen) * bulge,
        );
        uvs.push(u, 1.0 - t);
      }
    }

    const row = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iy * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  const waterfallSpecs = [
    { start: new THREE.Vector3(-46, 66.5, -72), end: new THREE.Vector3(-36, -0.6, -60), width: 9.5, radius: 13 },
    { start: new THREE.Vector3(50, 84.5, -74), end: new THREE.Vector3(41, -0.6, -63), width: 10.5, radius: 14 },
    { start: new THREE.Vector3(64, 50.8, -14), end: new THREE.Vector3(56, -0.6, -10), width: 8.5, radius: 12 },
    { start: new THREE.Vector3(64, 54.5, 62), end: new THREE.Vector3(55, -0.6, 52), width: 8.2, radius: 11 },
    { start: new THREE.Vector3(-126, 36.0, -52), end: new THREE.Vector3(-106, -0.6, -58), width: 8.0, radius: 11 },
  ];

  const waterfallMat = createWaterfallMaterial(atmoCfg);
  const waterfallPools = [];
  for (const wf of waterfallSpecs) {
    const wfGeo = buildWaterfallRibbonGeometry(wf.start, wf.end, wf.width);
    const wfMesh = new THREE.Mesh(wfGeo, waterfallMat);
    wfMesh.matrixAutoUpdate = false;
    wfMesh.updateMatrix();
    group.add(wfMesh);
    waterfallPools.push({ x: wf.end.x, z: wf.end.z, radius: wf.radius });
  }

  // Plunge Mist Plumes at waterfall bases
  const plumeMat = createMistMaterial(atmoCfg);
  plumeMat.uniforms.uOpacity.value = Math.max(0.24, atmoCfg.mistOpacity * 1.8);
  const plumeGeo = new THREE.PlaneGeometry(24, 15);
  const plumeMeshes = [];
  for (let i = 0; i < waterfallSpecs.length; i++) {
    const wf = waterfallSpecs[i];
    for (let k = 0; k < 2; k++) {
      const p = new THREE.Mesh(plumeGeo, plumeMat);
      p.position.set(wf.end.x + (k - 0.5) * 3.5, 3.8 + k * 2.2, wf.end.z + (k - 0.5) * 3.5);
      p.rotation.y = (i * 0.9 + k * 1.57) % Math.PI;
      group.add(p);
      plumeMeshes.push({ mesh: p, baseY: p.position.y, phase: i * 1.4 + k });
    }
  }

  // =========================================================================
  // 4. TREE OF SOULS (EYWA'S SACRED WILLOW) ON LAGOON ISLAND (0, 4.8, 8)
  // =========================================================================
  const treeOrigin = meta.treeOfSouls || { x: 0, y: 4.8, z: 8 };
  const treeGroup = new THREE.Group();
  treeGroup.position.set(treeOrigin.x, treeOrigin.y, treeOrigin.z);

  const spiritBarkMat = new THREE.MeshStandardMaterial({
    map: textures.spiritbarkAlbedo,
    normalMap: textures.spiritbarkNormal,
    roughnessMap: textures.spiritbarkRoughness,
    color: new THREE.Color('#eae4f4'),
    emissive: new THREE.Color('#5a2d78'),
    emissiveIntensity: 0.25,
    roughness: 0.78,
  });

  const trunkParts = [];
  // 6 braided pale spirit trunks spiraling upward into a wide cradle canopy
  for (let s = 0; s < 6; s++) {
    const a0 = (s / 6) * Math.PI * 2;
    const pts = [];
    for (let step = 0; step <= 8; step++) {
      const t = step / 8;
      const twist = a0 + t * 1.35;
      const rad = 2.9 * (1.0 - t * 0.65) + Math.sin(t * Math.PI) * 1.35;
      const y = -0.5 + t * 14.5;
      pts.push(new THREE.Vector3(Math.cos(twist) * rad, y, Math.sin(twist) * rad));
    }
    const tCurve = new THREE.CatmullRomCurve3(pts);
    trunkParts.push(new THREE.TubeGeometry(tCurve, 18, 0.72, 7, false).toNonIndexed());
  }

  // 10 sweeping canopy crown boughs curving outward and upward like cradle ribs
  const boughTips = [];
  for (let b = 0; b < 10; b++) {
    const a = (b / 10) * Math.PI * 2;
    const reach = 12.5 + (b % 2) * 3.8;
    const topH = 19.5 + (b % 3) * 2.4;
    const bCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 1.2, 11.5, Math.sin(a) * 1.2),
      new THREE.Vector3(Math.cos(a) * (reach * 0.55), topH + 1.8, Math.sin(a) * (reach * 0.55)),
      new THREE.Vector3(Math.cos(a) * reach, topH - 2.2, Math.sin(a) * reach),
    ]);
    trunkParts.push(new THREE.TubeGeometry(bCurve, 14, 0.38, 6, false).toNonIndexed());
    boughTips.push({ curve: bCurve, angle: a, reach });
  }

  const mergedTrunk = mergeGeometries(trunkParts, false);
  for (const g of trunkParts) g.dispose();
  const trunkMesh = new THREE.Mesh(mergedTrunk, spiritBarkMat);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  trunkMesh.matrixAutoUpdate = false;
  trunkMesh.updateMatrix();
  treeGroup.add(trunkMesh);

  // Glowing root veins radiating across the island out into shallow water
  const rootMat = new THREE.MeshStandardMaterial({
    map: textures.spiritbarkAlbedo,
    color: new THREE.Color('#c8a8f0'),
    emissive: new THREE.Color('#d25aff'),
    emissiveIntensity: 0.75,
    roughness: 0.65,
  });
  const rootParts = [];
  for (let r = 0; r < 10; r++) {
    const a = (r / 10) * Math.PI * 2 + 0.18;
    const pts = [];
    for (let k = 0; k < 6; k++) {
      const dist = 2.0 + k * 3.4;
      const rx = Math.cos(a + Math.sin(k * 0.9) * 0.14) * dist;
      const rz = Math.sin(a + Math.sin(k * 0.9) * 0.14) * dist;
      const wy = sampleHeight(treeOrigin.x + rx, treeOrigin.z + rz) - treeOrigin.y + 0.18;
      pts.push(new THREE.Vector3(rx, wy, rz));
    }
    const rCurve = new THREE.CatmullRomCurve3(pts);
    rootParts.push(new THREE.TubeGeometry(rCurve, 14, 0.24, 5, false).toNonIndexed());
  }
  const mergedRoots = mergeGeometries(rootParts, false);
  for (const g of rootParts) g.dispose();
  const rootsMesh = new THREE.Mesh(mergedRoots, rootMat);
  rootsMesh.matrixAutoUpdate = false;
  rootsMesh.updateMatrix();
  treeGroup.add(rootsMesh);

  // 34 Swaying Glowing Pink/Magenta spirit_willow.png Tendril Curtains
  const willowMat = new THREE.MeshStandardMaterial({
    map: textures.spiritWillow,
    emissiveMap: textures.spiritWillow,
    color: new THREE.Color('#ffcef8'),
    emissive: new THREE.Color('#ff55cc'),
    emissiveIntensity: atmoCfg.willowGlow,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.65,
  });

  const curtainGeo = new THREE.PlaneGeometry(5.6, 12.2);
  curtainGeo.translate(0, -6.1, 0);
  const willowPivots = [];

  for (let b = 0; b < boughTips.length; b++) {
    const tip = boughTips[b];
    for (const uFrac of [0.48, 0.76, 0.98]) {
      const pt = tip.curve.getPointAt(uFrac);
      const pivot = new THREE.Group();
      pivot.position.copy(pt);
      const p1 = new THREE.Mesh(curtainGeo, willowMat);
      const p2 = new THREE.Mesh(curtainGeo, willowMat);
      p2.rotation.y = Math.PI * 0.5;
      const sc = 0.78 + uFrac * 0.36;
      pivot.scale.set(sc, sc, sc);
      pivot.add(p1, p2);
      treeGroup.add(pivot);
      willowPivots.push({ pivot, phase: b * 0.9 + uFrac * 4.2 });
    }
  }
  // Extra inner crown curtains
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * 3.8, 17.5, Math.sin(a) * 3.8);
    const p1 = new THREE.Mesh(curtainGeo, willowMat);
    const p2 = new THREE.Mesh(curtainGeo, willowMat);
    p2.rotation.y = Math.PI * 0.5;
    pivot.add(p1, p2);
    treeGroup.add(pivot);
    willowPivots.push({ pivot, phase: k * 1.6 });
  }

  const sacredLight = new THREE.PointLight('#ff6ce8', 110, 68, 1.5);
  sacredLight.position.set(0, 11.5, 0);
  treeGroup.add(sacredLight);
  group.add(treeGroup);

  // =========================================================================
  // 5. BIOLUMINESCENT CANOPY FOREST & ALIEN SPIRAL FERNS (Valley + Islands)
  // =========================================================================
  const maxTrees = 3600;
  const maxPerQuad = 1200;

  const tPlane = new THREE.PlaneGeometry(7.6, 11.8);
  tPlane.translate(0, 5.9, 0);
  const tc0 = tPlane.clone().toNonIndexed();
  const tc1 = tPlane.clone().toNonIndexed();
  tc1.rotateY(Math.PI / 3);
  const tc2 = tPlane.clone().toNonIndexed();
  tc2.rotateY((Math.PI * 2) / 3);
  tPlane.dispose();
  const canopyGeo = mergeGeometries([tc0, tc1, tc2], false);
  tc0.dispose();
  tc1.dispose();
  tc2.dispose();

  const canopyMat = new THREE.MeshStandardMaterial({
    map: textures.pandoraCanopy,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.02,
  });
  const canopyUniforms = applyBioluminescentFoliageShader(canopyMat, { isFern: false });
  canopyUniforms.uBioGlow.value = atmoCfg.bioGlow;

  const quadrants = ['NE', 'NW', 'SE', 'SW'];
  const quadBuckets = { NE: [], NW: [], SE: [], SW: [] };

  let seed = 31415;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let totalTrees = 0;

  // First: place lush canopy trees atop all 10 Floating Hallelujah Monoliths!
  for (let mIdx = 0; mIdx < monolithSpecs.length; mIdx++) {
    const m = monolithSpecs[mIdx];
    const crownCount = mIdx === 4 ? 38 : Math.round(m.rx * 1.15);
    for (let k = 0; k < crownCount && totalTrees < maxTrees; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * m.rx * 0.74;
      const x = m.x + Math.cos(ang) * rad;
      const z = m.z + Math.sin(ang) * (rad * (m.rz / m.rx));
      const qKey = (z < 0 ? 'N' : 'S') + (x >= 0 ? 'E' : 'W');
      if (quadBuckets[qKey].length >= maxPerQuad) continue;

      const s = 0.72 + rand() * 0.58;
      quadBuckets[qKey].push({
        x,
        y: m.y - 0.35,
        z,
        rx: (rand() - 0.5) * 0.08,
        ry: rand() * Math.PI * 2,
        rz: (rand() - 0.5) * 0.08,
        sx: s,
        sy: s * (0.85 + rand() * 0.35),
        sz: s,
        shade: 0.75 + rand() * 0.42,
      });
      totalTrees++;
    }
  }

  // Second: blanket the Pandora jungle valley floor & canyon benches
  let attempts = 0;
  while (totalTrees < maxTrees && attempts < 24000) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 52 + Math.sqrt(rand()) * 215;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const h = sampleHeight(x, z);
    if (h < 1.8 || h > 54.0) continue;

    // Exclude Tree of Souls inner sacred dais & Stone Arch span
    if (Math.hypot(x - treeOrigin.x, z - treeOrigin.z) < 24) continue;
    if (Math.hypot(x + 104, z + 54) < 22) continue;

    // Keep SE overview sightline slightly more open near lagoon shore
    if (x > -20 && x < 48 && z > 85 && z < 165 && rand() < 0.65) continue;

    const qKey = (z < 0 ? 'N' : 'S') + (x >= 0 ? 'E' : 'W');
    if (quadBuckets[qKey].length >= maxPerQuad) continue;

    const s = 0.95 + rand() * 0.85;
    quadBuckets[qKey].push({
      x,
      y: h - 0.45,
      z,
      rx: (rand() - 0.5) * 0.08,
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.08,
      sx: s,
      sy: s * (0.88 + rand() * 0.35),
      sz: s,
      shade: 0.68 + rand() * 0.48,
    });
    totalTrees++;
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const quadMeshes = [];

  for (const qKey of quadrants) {
    const items = quadBuckets[qKey];
    if (items.length === 0) continue;
    const mesh = new THREE.InstancedMesh(canopyGeo, canopyMat, items.length);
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
    const ratio = Math.min(1, targetCount / Math.max(1, totalTrees));
    for (const q of quadMeshes) {
      q.mesh.count = Math.round(q.maxCount * ratio);
    }
  }
  applyForestBudget(tier.forestCount);

  // Alien Spiral Bioluminescent Ferns (InstancedMesh crossed cards)
  const maxFerns = 2600;
  const fPlane = new THREE.PlaneGeometry(2.1, 1.85);
  fPlane.translate(0, 0.9, 0);
  const fg0 = fPlane.clone().toNonIndexed();
  const fg1 = fPlane.clone().toNonIndexed();
  fg1.rotateY(Math.PI / 2);
  fPlane.dispose();
  const fernGeo = mergeGeometries([fg0, fg1], false);
  fg0.dispose();
  fg1.dispose();

  const fernMat = new THREE.MeshStandardMaterial({
    map: textures.pandoraFern,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.8,
  });
  const fernUniforms = applyBioluminescentFoliageShader(fernMat, { isFern: true });
  fernUniforms.uBioGlow.value = atmoCfg.bioGlow;

  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, maxFerns);
  let placedFerns = 0;

  // Ring of glowing ferns around the Tree of Souls island edge & floating monolith tops
  for (let i = 0; i < 46 && placedFerns < maxFerns; i++) {
    const a = (i / 46) * Math.PI * 2 + rand() * 0.1;
    const rad = 7.5 + rand() * 8.5;
    const fx = treeOrigin.x + Math.cos(a) * rad;
    const fz = treeOrigin.z + Math.sin(a) * rad;
    const fy = sampleHeight(fx, fz);
    if (fy < 1.0) continue;
    const fs = 0.85 + rand() * 0.75;
    dummy.position.set(fx, fy - 0.1, fz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(fs, fs, fs);
    dummy.updateMatrix();
    fernInst.setMatrixAt(placedFerns++, dummy.matrix);
  }
  for (const m of monolithSpecs) {
    for (let k = 0; k < 24 && placedFerns < maxFerns; k++) {
      const a = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * m.rx * 0.8;
      const fx = m.x + Math.cos(a) * rad;
      const fz = m.z + Math.sin(a) * (rad * (m.rz / m.rx));
      const fs = 0.8 + rand() * 0.75;
      dummy.position.set(fx, m.y - 0.15, fz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(fs, fs, fs);
      dummy.updateMatrix();
      fernInst.setMatrixAt(placedFerns++, dummy.matrix);
    }
  }

  let fernTries = 0;
  while (placedFerns < maxFerns && fernTries < 12000) {
    fernTries++;
    const x = -195 + rand() * 390;
    const z = -195 + rand() * 390;
    const h = sampleHeight(x, z);
    if (h < 1.0 || h > 42.0) continue;
    if (Math.hypot(x - treeOrigin.x, z - treeOrigin.z) < 6.5) continue;

    const fs = 0.8 + rand() * 0.95;
    dummy.position.set(x, h - 0.1, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(fs, fs, fs);
    dummy.updateMatrix();
    fernInst.setMatrixAt(placedFerns++, dummy.matrix);
  }
  fernInst.count = Math.min(placedFerns, tier.grassCount);
  fernInst.instanceMatrix.needsUpdate = true;
  fernInst.computeBoundingSphere();
  fernInst.matrixAutoUpdate = false;
  fernInst.updateMatrix();
  group.add(fernInst);

  // =========================================================================
  // 6. DRIFTING LAYERED CANOPY MIST / CLOUD SEA WEAVING BETWEEN MONOLITHS
  // =========================================================================
  const mistMat = createMistMaterial(atmoCfg);
  const mistGeo = new THREE.PlaneGeometry(135, 82);
  mistGeo.rotateX(-Math.PI / 2);

  const maxMist = 12;
  const mistMeshes = [];
  for (let i = 0; i < maxMist; i++) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const angle = (i / maxMist) * Math.PI * 2;
    const rad = 52 + (i % 4) * 38;
    m.position.set(
      Math.cos(angle) * rad,
      19.0 + (i % 5) * 11.5,
      Math.sin(angle) * rad - 18,
    );
    m.rotation.y = angle * 0.45;
    m.visible = i < tier.mistLayers;
    group.add(m);
    mistMeshes.push({ mesh: m, baseX: m.position.x, speed: 0.65 + (i % 3) * 0.35, phase: i * 1.25 });
  }

  return {
    group,
    monolithObstacles,
    waterfallPools,
    setQuality(nextTier) {
      applyForestBudget(nextTier.forestCount);
      fernInst.count = Math.min(placedFerns, nextTier.grassCount);
      for (let i = 0; i < mistMeshes.length; i++) {
        mistMeshes[i].mesh.visible = i < nextTier.mistLayers;
      }
    },
    setAtmosphere(cfg) {
      monolithUniforms.uBioGlow.value = cfg.bioGlow;
      canopyUniforms.uBioGlow.value = cfg.bioGlow;
      fernUniforms.uBioGlow.value = cfg.bioGlow;

      waterfallMat.uniforms.uBioGlow.value = cfg.bioGlow;
      waterfallMat.uniforms.uWaterTint.value.copy(cfg.waterShallow);
      waterfallMat.uniforms.uFogColor.value.copy(cfg.fogColor);
      waterfallMat.uniforms.uFogDensity.value = cfg.fogDensity;

      mistMat.uniforms.uColor.value.copy(cfg.mistColor);
      mistMat.uniforms.uOpacity.value = cfg.mistOpacity;
      mistMat.uniforms.uBioGlow.value = cfg.bioGlow;

      plumeMat.uniforms.uColor.value.copy(cfg.mistColor);
      plumeMat.uniforms.uOpacity.value = Math.max(0.24, cfg.mistOpacity * 1.8);
      plumeMat.uniforms.uBioGlow.value = cfg.bioGlow;

      willowMat.emissiveIntensity = cfg.willowGlow;
      spiritBarkMat.emissiveIntensity = 0.14 + cfg.bioGlow * 0.35;
      rootMat.emissiveIntensity = 0.25 + cfg.bioGlow * 1.35;
      sacredLight.intensity = 45 + cfg.willowGlow * 65;
    },
    update(dt, elapsed) {
      monolithUniforms.uTime.value = elapsed;
      canopyUniforms.uTime.value = elapsed;
      fernUniforms.uTime.value = elapsed;
      waterfallMat.uniforms.uTime.value = elapsed;
      mistMat.uniforms.uTime.value = elapsed;
      plumeMat.uniforms.uTime.value = elapsed;

      for (const wp of willowPivots) {
        wp.pivot.rotation.x = Math.sin(elapsed * 0.85 + wp.phase) * 0.085;
        wp.pivot.rotation.z = Math.cos(elapsed * 0.72 + wp.phase) * 0.075;
      }
      for (const pm of plumeMeshes) {
        pm.mesh.position.y = pm.baseY + Math.sin(elapsed * 0.95 + pm.phase) * 0.75;
      }
      for (const item of mistMeshes) {
        if (!item.mesh.visible) continue;
        item.mesh.position.x = item.baseX + Math.sin(elapsed * 0.075 * item.speed + item.phase) * 16;
      }
    },
  };
}
