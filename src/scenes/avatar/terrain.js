import * as THREE from 'three';
import { applyPandoraTerrainShader, applyFloatingRockShader } from './shaders.js';

/**
 * Loads the 512x512 Pandora heightmap, applies triplanar mossy cliff blending &
 * bioluminescent mycelial moss veins, and builds the Natural Stone Arch spanning
 * the NW Gorge River + shoreline mossy crag boulders.
 */
export async function loadPandoraTerrain({ textures, atmoCfg }) {
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/avatar_terrain.json'),
    fetch('./data/avatar_terrain_heights.bin'),
  ]);
  const meta = await metaRes.json();
  const heights = new Float32Array(await binRes.arrayBuffer());

  const res = meta.resolution;
  const worldSize = meta.worldSize;
  const half = worldSize * 0.5;
  const cellSize = worldSize / (res - 1);

  function sampleHeight(x, z) {
    const gx = THREE.MathUtils.clamp((x + half) / cellSize, 0, res - 1.001);
    const gz = THREE.MathUtils.clamp((z + half) / cellSize, 0, res - 1.001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const i00 = iz * res + ix;
    const i10 = i00 + 1;
    const i01 = (iz + 1) * res + ix;
    const i11 = i01 + 1;

    const h0 = heights[i00] * (1 - fx) + heights[i10] * fx;
    const h1 = heights[i01] * (1 - fx) + heights[i11] * fx;
    return h0 * (1 - fz) + h1 * fz;
  }

  const geo = new THREE.PlaneGeometry(worldSize, worldSize, res - 1, res - 1);
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const iz = Math.floor(i / res);
    const ix = i % res;
    posAttr.setY(i, heights[iz * res + ix]);
  }
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);

  const cLagoonSand = new THREE.Color('#275450');
  const cJungleFloor = new THREE.Color('#244f2c');
  const cEmeraldMoss = new THREE.Color('#34683a');
  const cTealLichen = new THREE.Color('#1f564c');
  const cCliffRock = new THREE.Color('#474d44');
  const cHighRidge = new THREE.Color('#404652');
  const cSacredMoss = new THREE.Color('#48685c');
  const temp = new THREE.Color();

  const treeCenter = meta.treeOfSouls || { x: 0, y: 4.8, z: 8 };

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);

    const p1 = 0.5 + 0.5 * Math.sin(x * 0.045 + z * 0.02) * Math.cos(z * 0.052);
    const p2 = 0.5 + 0.5 * Math.sin(x * 0.08 - z * 0.065);
    temp.copy(cJungleFloor).lerp(cEmeraldMoss, p1 * 0.65).lerp(cTealLichen, p2 * 0.35);

    // Sacred Tree of Souls island moss highlight
    const dTree = Math.hypot(x - treeCenter.x, z - treeCenter.z);
    if (dTree < 21.0) {
      temp.lerp(cSacredMoss, (1.0 - THREE.MathUtils.smoothstep(dTree, 4.0, 20.0)) * 0.55);
    }

    // Steep canyon rock faces
    const rockFactor = THREE.MathUtils.smoothstep(1.0 - ny, 0.1, 0.34);
    temp.lerp(cCliffRock, rockFactor);

    // High rim cliffs
    const highFactor = THREE.MathUtils.smoothstep(y, 58, 108);
    temp.lerp(cHighRidge, highFactor * 0.68);

    // Wet shoreline mineral sand near waterLevel = 0
    const shoreFactor = 1.0 - THREE.MathUtils.smoothstep(y, -1.6, 2.2);
    temp.lerp(cLagoonSand, shoreFactor);

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.jungledirtAlbedo,
    normalMap: textures.jungledirtNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.jungledirtRoughness,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
  });
  const terrainUniforms = applyPandoraTerrainShader(terrainMat, {
    mossAlbedo: textures.mossrockAlbedo,
    treeCenter,
  });
  terrainUniforms.uBioGlow.value = atmoCfg.bioGlow;

  const group = new THREE.Group();
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // =========================================================================
  // NATURAL STONE ARCH BRIDGING THE NW GORGE RIVER (-126, -28) -> (-88, -80)
  // =========================================================================
  const archMat = new THREE.MeshStandardMaterial({
    map: textures.mossrockAlbedo,
    normalMap: textures.mossrockNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.mossrockRoughness,
    roughness: 0.88,
    metalness: 0.04,
  });
  const archUniforms = applyFloatingRockShader(archMat, { mossAlbedo: textures.mossrockAlbedo });
  archUniforms.uBioGlow.value = atmoCfg.bioGlow;

  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-128, 18, -26),
    new THREE.Vector3(-115, 37, -41),
    new THREE.Vector3(-102, 43, -55),
    new THREE.Vector3(-92, 33, -68),
    new THREE.Vector3(-88, 10, -81),
  ]);
  const archGeo = new THREE.TubeGeometry(archCurve, 44, 5.2, 14, false);
  // Sculpt craggy stratified rock irregularities along the arch spine
  const aPos = archGeo.attributes.position;
  for (let i = 0; i < aPos.count; i++) {
    const vx = aPos.getX(i);
    const vy = aPos.getY(i);
    const vz = aPos.getZ(i);
    const strata = Math.sin(vy * 1.15 + vx * 0.25) * 0.95 + Math.cos(vz * 0.45 - vy * 0.65) * 0.75;
    const taper = 1.0 + 0.22 * Math.sin(vx * 0.14);
    aPos.setXYZ(i, vx + strata * 0.42 * taper, vy + strata * 0.35, vz + strata * 0.42);
  }
  archGeo.computeVertexNormals();

  const archMesh = new THREE.Mesh(archGeo, archMat);
  archMesh.castShadow = true;
  archMesh.receiveShadow = true;
  archMesh.matrixAutoUpdate = false;
  archMesh.updateMatrix();
  group.add(archMesh);

  // Hanging mossy arch vines dangling from the stone arch underside
  const vineMat = new THREE.MeshStandardMaterial({
    map: textures.spiritbarkAlbedo,
    normalMap: textures.spiritbarkNormal,
    color: new THREE.Color('#2d4d2c'),
    roughness: 0.92,
  });
  const archVineGeo = new THREE.CylinderGeometry(0.14, 0.04, 1.0, 5);
  archVineGeo.translate(0, -0.5, 0);
  const archVines = new THREE.InstancedMesh(archVineGeo, vineMat, 22);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 22; i++) {
    const u = 0.2 + (i / 21) * 0.6;
    const pt = archCurve.getPointAt(u);
    const len = 4.5 + ((i * 37) % 10) * 0.85;
    dummy.position.set(pt.x + ((i % 3) - 1) * 1.6, pt.y - 3.6, pt.z + (((i + 1) % 3) - 1) * 1.6);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(1, len, 1);
    dummy.updateMatrix();
    archVines.setMatrixAt(i, dummy.matrix);
  }
  archVines.instanceMatrix.needsUpdate = true;
  archVines.matrixAutoUpdate = false;
  archVines.updateMatrix();
  group.add(archVines);

  // =========================================================================
  // MOSSY CANYON & SHORELINE BOULDERS (InstancedMesh)
  // =========================================================================
  const rockGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const crag = 0.85 + 0.16 * Math.sin(vx * 3.8 + vy * 2.4) + 0.12 * Math.cos(vz * 4.2 - vy * 3.1);
    rPos.setXYZ(i, vx * crag * 1.25, vy * crag * 0.82, vz * crag * 1.15);
  }
  rockGeo.computeVertexNormals();

  const maxRocks = 110;
  const rocks = new THREE.InstancedMesh(rockGeo, archMat, maxRocks);
  rocks.castShadow = true;
  rocks.receiveShadow = true;

  let seed = 5507;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let placedRocks = 0;
  let tries = 0;
  while (placedRocks < maxRocks && tries < 2400) {
    tries++;
    const x = -185 + rand() * 370;
    const z = -185 + rand() * 370;
    const y = sampleHeight(x, z);
    if (y < -0.5 || y > 32.0) continue;

    // Keep Tree of Souls inner dais uncluttered
    if (Math.hypot(x - treeCenter.x, z - treeCenter.z) < 13.5) continue;

    const dh =
      Math.abs(sampleHeight(x + 2, z) - sampleHeight(x - 2, z)) +
      Math.abs(sampleHeight(x, z + 2) - sampleHeight(x, z - 2));
    if (dh < 1.2 && y > 3.0) continue;

    const sx = 1.8 + rand() * 3.8;
    const sy = 1.4 + rand() * 2.8;
    const sz = 1.8 + rand() * 3.8;
    dummy.position.set(x, y - sy * 0.25, z);
    dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rocks.setMatrixAt(placedRocks++, dummy.matrix);
  }
  rocks.count = placedRocks;
  rocks.instanceMatrix.needsUpdate = true;
  rocks.matrixAutoUpdate = false;
  rocks.updateMatrix();
  group.add(rocks);

  return {
    group,
    meta,
    sampleHeight,
    setAtmosphere(cfg) {
      terrainUniforms.uBioGlow.value = cfg.bioGlow;
      archUniforms.uBioGlow.value = cfg.bioGlow;
    },
    update(dt, elapsed) {
      terrainUniforms.uTime.value = elapsed;
      archUniforms.uTime.value = elapsed;
    },
  };
}
