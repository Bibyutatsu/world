import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyArrakisSandShader, createDesertMistMaterial } from './shaders.js';

/**
 * Loads the 512x512 Arrakis heightmap, injects wind-rippled sand micro-normals,
 * triplanar sandstone strata, and spice shimmer, and populates cliff boulders,
 * arid desert scrub, trough mist ribbons, and blowing Coriolis sand particles.
 */
export async function loadArrakisTerrain({ textures, tier, atmoCfg }) {
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/dune_terrain.json'),
    fetch('./data/dune_terrain_heights.bin'),
  ]);
  const meta = await metaRes.json();
  const buffer = await binRes.arrayBuffer();
  const heights = new Float32Array(buffer);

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
  const rockMasks = new Float32Array(posAttr.count);

  const wallSpine = [
    [-255, 42],
    [-205, -24],
    [-152, -74],
    [-116, -96],
    [-68, -134],
    [-8, -162],
    [68, -184],
    [145, -206],
  ];
  function distToWallSpine(px, pz) {
    let minD = 999;
    for (let s = 0; s < wallSpine.length - 1; s++) {
      const [ax, az] = wallSpine[s];
      const [bx, bz] = wallSpine[s + 1];
      const vx = bx - ax;
      const vz = bz - az;
      const t = THREE.MathUtils.clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1);
      const d = Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
      if (d < minD) minD = d;
    }
    return minD;
  }

  const cTroughSand = new THREE.Color('#c88d50');
  const cMidSand = new THREE.Color('#e6b676');
  const cCrestSand = new THREE.Color('#f8d89f');
  const cSpiceSand = new THREE.Color('#bd6a4c');
  const cRedRock = new THREE.Color('#9a4f34');
  const cHighRock = new THREE.Color('#b56c4c');
  const cArrakeenStone = new THREE.Color('#a48e74');
  const temp = new THREE.Color();

  const arrX = meta.arrakeen.x;
  const arrZ = meta.arrakeen.z;
  const harvX = meta.harvesterPan.x;
  const harvZ = meta.harvesterPan.z;
  const stCliffX = meta.sietchTabr.cliffX;
  const stCliffZ = meta.sietchTabr.cliffZ;

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);

    const wallMask = 1.0 - THREE.MathUtils.smoothstep(distToWallSpine(x, z), 24.0, 54.0);
    const sietchMask = 1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - stCliffX, z - stCliffZ), 24.0, 48.0);
    const elevMask = THREE.MathUtils.smoothstep(y, 31.0, 36.5);
    const rockZone = Math.min(
      1.0,
      Math.max(elevMask, Math.max(wallMask, sietchMask) * THREE.MathUtils.smoothstep(y, 17.5, 25.0)),
    );
    rockMasks[i] = rockZone;

    const hBlend = THREE.MathUtils.smoothstep(y, 6.0, 27.0);
    const patch = 0.5 + 0.5 * Math.sin(x * 0.036 + z * 0.024) * Math.cos(z * 0.044 - x * 0.018);
    temp.copy(cTroughSand).lerp(cMidSand, THREE.MathUtils.clamp(hBlend * 0.8 + patch * 0.25, 0, 1));
    temp.lerp(cCrestSand, THREE.MathUtils.smoothstep(y, 19.0, 32.0) * 0.74);

    // Rich cinnamon-ochre spice pan around Harvester (only on sand, never rock)
    const dHarv = Math.hypot(x - harvX, z - harvZ);
    const spiceFactor = (1.0 - THREE.MathUtils.smoothstep(dHarv, 8.0, 36.0)) * (1.0 - rockZone);
    temp.lerp(cSpiceSand, spiceFactor * 0.52);

    // Steep sandstone escarpments & mesas ONLY inside rock zones (keep dune slip-faces golden sand!)
    const rockSlope = rockZone * THREE.MathUtils.smoothstep(1.0 - ny, 0.12, 0.36);
    const highMesa = THREE.MathUtils.smoothstep(y, 35.0, 62.0) * rockZone;
    temp.lerp(cRedRock, Math.max(rockSlope, highMesa * 0.75));
    temp.lerp(cHighRock, THREE.MathUtils.smoothstep(y, 58.0, 96.0) * 0.55);

    // Compacted Arrakeen basin floor
    const dArr = Math.hypot(x - arrX, z - arrZ);
    const arrMask = 1.0 - THREE.MathUtils.smoothstep(dArr, 24.0, 38.0);
    temp.lerp(cArrakeenStone, arrMask * 0.82);

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aRockMask', new THREE.BufferAttribute(rockMasks, 1));

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.sandAlbedo,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.sandRoughness,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
  });

  const shaderUniforms = applyArrakisSandShader(terrainMat, {
    sandstoneMap: textures.sandstoneAlbedo,
    harvesterX: harvX,
    harvesterZ: harvZ,
  });

  const group = new THREE.Group();

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // Sculpted cliff_outcrop.glb boulders along Shield Wall, Canyon Pass, and Sietch Tabr talus
  const gltfLoader = new GLTFLoader();
  const cliffGltf = await gltfLoader.loadAsync('./models/cliff_outcrop.glb');
  let rockGeo = null;
  cliffGltf.scene.traverse((c) => {
    if (c.isMesh && !rockGeo) rockGeo = c.geometry;
  });

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  if (rockGeo) {
    if (!rockGeo.attributes.normal) rockGeo.computeVertexNormals();
    const sandstoneMat = new THREE.MeshStandardMaterial({
      map: textures.sandstoneAlbedo,
      normalMap: textures.sandstoneNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: textures.sandstoneRoughness,
      color: new THREE.Color('#c87650'),
      roughness: 0.9,
      metalness: 0.04,
    });

    const maxRocks = 140;
    const cliffRocks = new THREE.InstancedMesh(rockGeo, sandstoneMat, maxRocks);
    cliffRocks.castShadow = true;
    cliffRocks.receiveShadow = true;

    let placedRocks = 0;
    let tries = 0;
    while (placedRocks < maxRocks && tries < 3200) {
      tries++;
      const x = -225 + rand() * 380;
      const z = -205 + rand() * 370;
      const y = sampleHeight(x, z);

      // Keep Arrakeen plateau, Harvester pan, and Sietch terrace clear
      if (Math.hypot(x - arrX, z - arrZ) < 36) continue;
      if (Math.hypot(x - harvX, z - harvZ) < 28) continue;
      if (Math.hypot(x - meta.sietchTabr.x, z - meta.sietchTabr.z) < 16) continue;
      // Keep central Habbanya Pass corridor open for Ornithopters
      const passDist = Math.abs((x + 118) * 0.7 - (z + 94) * 0.71);
      const alongPass = (x + 118) * 0.71 + (z + 94) * 0.7;
      if (Math.abs(alongPass) < 62 && passDist < 12) continue;

      const hE = sampleHeight(x + 2.2, z);
      const hW = sampleHeight(x - 2.2, z);
      const hN = sampleHeight(x, z + 2.2);
      const hS = sampleHeight(x, z - 2.2);
      const minNY = Math.min(hE, hW, hN, hS);
      const maxNY = Math.max(hE, hW, hN, hS);
      const dh = Math.abs(hE - hW) + Math.abs(hN - hS);

      // Moderate talus slopes only (1.2 < dh < 6.0, y < 42) and no sharp dropoffs on neighbors
      if (y >= 42.0 || dh <= 1.2 || dh >= 6.0) continue;
      if ((y - minNY) > 2.0 || (maxNY - minNY) > 4.4) continue;

      const nearWall = distToWallSpine(x, z) < 56.0 && y > 18.0;
      const nearSietch = Math.hypot(x - stCliffX, z - stCliffZ) < 52.0 && y > 16.0;
      if (!nearWall && !nearSietch) continue;

      const sx = 2.0 + rand() * 3.8;
      const sy = 1.5 + rand() * 3.0;
      const sz = 2.0 + rand() * 3.6;
      // Sink deeply into lowest neighbor footing so boulders never float
      dummy.position.set(x, Math.min(y, minNY + 0.35) - sy * 0.62, z);
      dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      cliffRocks.setMatrixAt(placedRocks++, dummy.matrix);
    }
    cliffRocks.count = placedRocks;
    cliffRocks.instanceMatrix.needsUpdate = true;
    cliffRocks.computeBoundingSphere();
    cliffRocks.matrixAutoUpdate = false;
    cliffRocks.updateMatrix();
    group.add(cliffRocks);
  }

  // Arid Desert Scrub InstancedMesh (crossed alpha-tested cards) hugging sheltered rock ledges
  const sPlane = new THREE.PlaneGeometry(1.75, 1.35);
  sPlane.translate(0, 0.62, 0);
  const s1 = sPlane.clone().toNonIndexed();
  const s2 = sPlane.clone().toNonIndexed();
  s2.rotateY(Math.PI / 2);
  sPlane.dispose();
  const scrubGeo = mergeGeometries([s1, s2], false);
  s1.dispose();
  s2.dispose();

  const scrubMat = new THREE.MeshStandardMaterial({
    map: textures.desertScrub,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.92,
  });

  const maxScrub = 1200;
  const scrubInst = new THREE.InstancedMesh(scrubGeo, scrubMat, maxScrub);
  let placedScrub = 0;
  let scrubTries = 0;
  while (placedScrub < maxScrub && scrubTries < 14000) {
    scrubTries++;
    const angle = rand() * Math.PI * 2;
    const rad = 28 + rand() * 195;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const y = sampleHeight(x, z);

    // Grow scrub only near rocky foothills, canyon margins, and sheltered lee basins
    if (y < 9.5 || y > 34.0) continue;
    if (Math.hypot(x - arrX, z - arrZ) < 33) continue;
    if (Math.hypot(x - harvX, z - harvZ) < 26) continue;

    const dh =
      Math.abs(sampleHeight(x + 2, z) - sampleHeight(x - 2, z)) +
      Math.abs(sampleHeight(x, z + 2) - sampleHeight(x, z - 2));
    const nearPassOrMesa =
      Math.hypot(x - meta.shieldWallPass.x, z - meta.shieldWallPass.z) < 68 ||
      Math.hypot(x - meta.sietchTabr.x, z - meta.sietchTabr.z) < 55;
    if (!nearPassOrMesa && dh < 0.95) continue;
    if (dh > 4.2) continue;

    const sc = 0.72 + rand() * 0.9;
    dummy.position.set(x, y - 0.1, z);
    dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
    dummy.scale.set(sc, sc * (0.85 + rand() * 0.3), sc);
    dummy.updateMatrix();
    scrubInst.setMatrixAt(placedScrub++, dummy.matrix);
  }
  scrubInst.count = Math.min(placedScrub, Math.round(tier.grassCount * 0.45));
  scrubInst.instanceMatrix.needsUpdate = true;
  scrubInst.computeBoundingSphere();
  scrubInst.matrixAutoUpdate = false;
  scrubInst.updateMatrix();
  group.add(scrubInst);

  // Drifting Pre-Dawn Mist / Dust Haze ribbons in interdune troughs
  const mistMat = createDesertMistMaterial(atmoCfg);
  const mistGeo = new THREE.PlaneGeometry(110, 58);
  mistGeo.rotateX(-Math.PI / 2);

  const maxMist = 12;
  const mistItems = [];
  for (let i = 0; i < maxMist; i++) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const ang = (i / maxMist) * Math.PI * 2;
    const rad = 45 + (i % 4) * 38;
    const mx = Math.cos(ang) * rad + 15;
    const mz = Math.sin(ang) * rad + 15;
    const my = Math.max(10.5, sampleHeight(mx, mz) + 2.5 + (i % 3) * 2.8);
    m.position.set(mx, my, mz);
    m.rotation.y = ang * 0.45;
    m.visible = i < tier.mistLayers;
    group.add(m);
    mistItems.push({ mesh: m, baseX: mx, baseZ: mz, speed: 0.6 + (i % 3) * 0.35, phase: i * 1.15 });
  }

  // Blowing Coriolis Sand / Dust Particles drifting NW -> SE across the erg
  const dustCount = tier.id === 'mobile' ? 650 : 1600;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (rand() - 0.5) * 440;
    dustPos[i * 3 + 1] = 8 + rand() * 58;
    dustPos[i * 3 + 2] = (rand() - 0.5) * 440;
    dustSeed[i] = 0.6 + rand() * 0.9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: new THREE.Color('#f0c282'),
    size: 1.45,
    sizeAttenuation: true,
    transparent: true,
    opacity: atmoCfg.stormDustOpacity,
    depthWrite: false,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  let currentDustSpeed = atmoCfg.stormSpeed;

  return {
    group,
    meta,
    sampleHeight,
    setQuality(nextTier) {
      scrubInst.count = Math.min(placedScrub, Math.round(nextTier.grassCount * 0.45));
      for (let i = 0; i < mistItems.length; i++) {
        mistItems[i].mesh.visible = i < nextTier.mistLayers;
      }
    },
    setAtmosphere(cfg) {
      shaderUniforms.uSpiceShimmer.value = cfg.spiceShimmer;
      shaderUniforms.uRippleStrength.value = cfg.sandRippleStrength;
      mistMat.uniforms.uColor.value.copy(cfg.troughMistColor);
      mistMat.uniforms.uOpacity.value = cfg.troughMistOpacity;
      mistMat.uniforms.uSpeed.value = cfg.stormSpeed;
      dustMat.opacity = cfg.stormDustOpacity;
      dustMat.color.copy(cfg.key === 'night' ? new THREE.Color('#7084ad') : cfg.key === 'mist' ? new THREE.Color('#b6bfd1') : new THREE.Color('#f2b672'));
      dustMat.size = cfg.key === 'dusk' ? 2.15 : 1.35;
      currentDustSpeed = cfg.stormSpeed;
    },
    update(dt, elapsed) {
      shaderUniforms.uTime.value = elapsed;
      mistMat.uniforms.uTime.value = elapsed;

      for (const item of mistItems) {
        if (!item.mesh.visible) continue;
        const drift = Math.sin(elapsed * 0.1 * item.speed + item.phase) * 14;
        item.mesh.position.x = item.baseX + drift * 0.72;
        item.mesh.position.z = item.baseZ + drift * 0.69;
      }

      // Advect blowing sand grains NW -> SE
      const posArr = dustGeo.attributes.position.array;
      const vx = 18.0 * currentDustSpeed;
      const vz = 17.2 * currentDustSpeed;
      for (let i = 0; i < dustCount; i++) {
        const s = dustSeed[i];
        let px = posArr[i * 3] + vx * s * dt;
        let pz = posArr[i * 3 + 2] + vz * s * dt;
        if (px > 220) px -= 440;
        if (pz > 220) pz -= 440;
        posArr[i * 3] = px;
        posArr[i * 3 + 2] = pz;
        posArr[i * 3 + 1] += Math.sin(elapsed * 1.8 + i) * 0.8 * dt;
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}
