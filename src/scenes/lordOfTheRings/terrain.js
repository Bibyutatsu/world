import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  TABLE_HALF_W,
  TABLE_HALF_H,
  TABLE_CHAMFER_SUM,
  applyLotrTerrainShader,
  createMiddleEarthWaterMaterial,
} from './shaders.js';

function mergeParts(items) {
  const list = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (const { geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } of items) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    pos.set(x, y, z);
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    scale.set(sx, sy, sz);
    mat4.compose(pos, quat, scale);
    g.applyMatrix4(mat4);
    list.push(g);
    geo.dispose();
  }
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return merged;
}

function buildOctagonTableRing(innerInset, outerOutset, height, yCenter) {
  const wIn = TABLE_HALF_W + innerInset;
  const hIn = TABLE_HALF_H + innerInset;
  const sIn = TABLE_CHAMFER_SUM + innerInset * 1.414;

  const wOut = TABLE_HALF_W + outerOutset;
  const hOut = TABLE_HALF_H + outerOutset;
  const sOut = TABLE_CHAMFER_SUM + outerOutset * 1.414;

  function makeOctPts(w, h, s) {
    const cx = s - h;
    const cz = s - w;
    return [
      [cx, h],
      [w, cz],
      [w, -cz],
      [cx, -h],
      [-cx, -h],
      [-w, -cz],
      [-w, cz],
      [-cx, h],
    ];
  }

  const outerShape = new THREE.Shape();
  const oPts = makeOctPts(wOut, hOut, sOut);
  outerShape.moveTo(oPts[0][0], oPts[0][1]);
  for (let i = 1; i < oPts.length; i++) outerShape.lineTo(oPts[i][0], oPts[i][1]);
  outerShape.closePath();

  const hole = new THREE.Path();
  const iPts = makeOctPts(wIn, hIn, sIn);
  hole.moveTo(iPts[0][0], iPts[0][1]);
  for (let i = iPts.length - 1; i >= 0; i--) hole.lineTo(iPts[i][0], iPts[i][1]);
  hole.closePath();
  outerShape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outerShape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.45,
    bevelSize: 0.45,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, yCenter + height * 0.5, 0);
  return geo;
}

/**
 * Loads the Arda 10K DEM + ME-GIS Middle-earth heightmap, constructs the
 * chamfered Oak/Stone/Leather/Brass Cartographer's Map Table, depth-aware
 * Belegaer & Anduin water, 3 biome InstancedMesh forests (Pines, Mirkwood,
 * Golden Mallorns), soaring Great Eagles, and sailing Elven Swan-Ships.
 */
export async function loadMiddleEarthTerrain({ textures, tier, atmoCfg }) {
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/lotr_map.json'),
    fetch('./data/lotr_terrain_heights.bin'),
  ]);
  const meta = await metaRes.json();
  const heights = new Float32Array(await binRes.arrayBuffer());

  const gw = meta.gridW;
  const gh = meta.gridH;
  const worldW = meta.worldW;
  const worldH = meta.worldH;
  const halfW = worldW * 0.5;
  const halfH = worldH * 0.5;
  const cellX = worldW / (gw - 1);
  const cellZ = worldH / (gh - 1);

  function sampleHeight(x, z) {
    const gx = THREE.MathUtils.clamp((x + halfW) / cellX, 0, gw - 1.001);
    const gz = THREE.MathUtils.clamp((z + halfH) / cellZ, 0, gh - 1.001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const i00 = iz * gw + ix;
    const i10 = i00 + 1;
    const i01 = (iz + 1) * gw + ix;
    const i11 = i01 + 1;
    const h0 = heights[i00] * (1 - fx) + heights[i10] * fx;
    const h1 = heights[i01] * (1 - fx) + heights[i11] * fx;
    return h0 * (1 - fz) + h1 * fz;
  }

  const group = new THREE.Group();

  // 1. Displaced Middle-earth DEM Terrain Mesh
  const segX = tier.id === 'mobile' ? 196 : 288;
  const segZ = tier.id === 'mobile' ? 152 : 224;
  const terrainGeo = new THREE.PlaneGeometry(worldW, worldH, segX, segZ);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, sampleHeight(x, z));
  }
  terrainGeo.computeVertexNormals();

  const mordorLm = meta.landmarks.find((l) => l.id === 'mount-doom') || { x: 64, z: 18 };
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.atlasAlbedo,
    normalMap: textures.atlasNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: textures.cliffRoughness,
    roughness: 0.84,
    metalness: 0.04,
  });
  const terrainUniforms = applyLotrTerrainShader(terrainMat, {
    parchmentMap: textures.parchmentAlbedo,
    rockMap: textures.cliffAlbedo,
    mordorX: mordorLm.x + 7.0,
    mordorZ: mordorLm.z + 2.0,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // 2. Depth-Aware Great Sea (Belegaer), Bay of Belfalas & Sea of Rhun Water
  const wSegX = tier.id === 'mobile' ? 96 : 148;
  const wSegZ = tier.id === 'mobile' ? 76 : 114;
  const waterGeo = new THREE.PlaneGeometry(worldW, worldH, wSegX, wSegZ);
  waterGeo.rotateX(-Math.PI / 2);
  const wPos = waterGeo.attributes.position;
  const shoreDist = new Float32Array(wPos.count);

  for (let i = 0; i < wPos.count; i++) {
    const x = wPos.getX(i);
    const z = wPos.getZ(i);
    wPos.setY(i, 0.04);

    let minDist = 11.0;
    for (let r = 1.6; r <= 8.8; r += 2.4) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        if (sampleHeight(x + Math.cos(a) * r, z + Math.sin(a) * r) > 0.08) {
          if (r < minDist) minDist = r;
        }
      }
    }
    shoreDist[i] = minDist;
  }
  waterGeo.setAttribute('aShoreDist', new THREE.BufferAttribute(shoreDist, 1));
  waterGeo.computeVertexNormals();

  let waterMat = createMiddleEarthWaterMaterial(tier.waterQuality, atmoCfg);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.matrixAutoUpdate = false;
  waterMesh.updateMatrix();
  group.add(waterMesh);

  // 3. Chamfered Oak, Stone, Leather & Brass Cartographer's Map Table Frame
  const oakFrameMat = new THREE.MeshStandardMaterial({
    map: textures.darkwoodAlbedo,
    normalMap: textures.darkwoodNormal,
    roughnessMap: textures.darkwoodRoughness,
    color: new THREE.Color('#6a4a2e'),
    roughness: 0.64,
    metalness: 0.12,
  });
  const stonePlinthMat = new THREE.MeshStandardMaterial({
    map: textures.marbleAlbedo,
    normalMap: textures.marbleNormal,
    roughnessMap: textures.marbleRoughness,
    color: new THREE.Color('#9ea2a6'),
    roughness: 0.58,
    metalness: 0.1,
  });
  const leatherTrimMat = new THREE.MeshStandardMaterial({
    map: textures.leatherAlbedo,
    normalMap: textures.leatherNormal,
    roughnessMap: textures.leatherRoughness,
    color: new THREE.Color('#5a3723'),
    roughness: 0.68,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#d8aa4e'),
    roughness: 0.26,
    metalness: 0.88,
  });

  // Inner carved Gondorian stone ledge + middle leather inlay + outer dark oak rail + base apron
  const stoneInner = new THREE.Mesh(buildOctagonTableRing(-0.6, 2.4, 3.2, -0.3), stonePlinthMat);
  const leatherInlay = new THREE.Mesh(buildOctagonTableRing(2.2, 5.2, 2.8, -0.4), leatherTrimMat);
  const oakOuter = new THREE.Mesh(buildOctagonTableRing(4.8, 12.2, 8.6, -2.9), oakFrameMat);
  const tableUnder = new THREE.Mesh(new THREE.BoxGeometry(worldW + 10, 6.0, worldH + 10), oakFrameMat);
  tableUnder.position.y = -6.2;

  for (const m of [stoneInner, leatherInlay, oakOuter, tableUnder]) {
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
  }

  // Brass degree studs & 8 chamfer corner bosses merged into 1 single mesh!
  const brassItems = [];
  const cx = TABLE_CHAMFER_SUM - TABLE_HALF_H;
  const cz = TABLE_CHAMFER_SUM - TABLE_HALF_W;
  const corners = [
    [cx + 6.5, TABLE_HALF_H + 6.5],
    [TABLE_HALF_W + 6.5, cz + 6.5],
    [TABLE_HALF_W + 6.5, -cz - 6.5],
    [cx + 6.5, -TABLE_HALF_H - 6.5],
    [-cx - 6.5, -TABLE_HALF_H - 6.5],
    [-TABLE_HALF_W - 6.5, -cz - 6.5],
    [-TABLE_HALF_W - 6.5, cz + 6.5],
    [-cx - 6.5, TABLE_HALF_H + 6.5],
  ];
  for (const [bx, bz] of corners) {
    brassItems.push({ geo: new THREE.CylinderGeometry(2.6, 3.1, 1.5, 8), x: bx, y: 1.8, z: bz });
    brassItems.push({ geo: new THREE.OctahedronGeometry(1.5, 0), x: bx, y: 2.8, z: bz });
  }
  for (let x = -170; x <= 170; x += 34) {
    for (const sz of [-TABLE_HALF_H - 8.2, TABLE_HALF_H + 8.2]) {
      brassItems.push({ geo: new THREE.BoxGeometry(1.0, 0.8, 2.4), x, y: 1.75, z: sz });
    }
  }
  for (let z = -120; z <= 120; z += 30) {
    for (const sx of [-TABLE_HALF_W - 8.2, TABLE_HALF_W + 8.2]) {
      brassItems.push({ geo: new THREE.BoxGeometry(2.4, 0.8, 1.0), x: sx, y: 1.75, z });
    }
  }
  const brassBosses = new THREE.Mesh(mergeParts(brassItems), brassMat);
  brassBosses.matrixAutoUpdate = false;
  brassBosses.updateMatrix();
  group.add(brassBosses);

  // 4. Three Biome Instanced Forest Layers (Pines, Dark Mirkwood, Golden Mallorns)
  const coniferGeo = mergeParts([
    { geo: new THREE.ConeGeometry(0.56, 1.25, 6), y: 0.65 },
    { geo: new THREE.ConeGeometry(0.42, 1.05, 6), y: 1.25 },
  ]);
  const pineMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    roughness: 0.86,
    metalness: 0.04,
  });
  const pineList = meta.forests.pines || [];
  const pineInst = new THREE.InstancedMesh(coniferGeo, pineMat, pineList.length);
  pineInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < pineList.length; i++) {
    const [tx, tz, ts] = pineList[i];
    const ty = sampleHeight(tx, tz);
    dummy.position.set(tx, ty - 0.1, tz);
    dummy.rotation.set(0, (i * 1.9) % 6.28, 0);
    dummy.scale.set(ts, ts * (0.9 + (i % 3) * 0.15), ts);
    dummy.updateMatrix();
    pineInst.setMatrixAt(i, dummy.matrix);

    if (tx < -70) col.set('#3f6436'); // Shire / Eriador green woods
    else if (tz > 35) col.set('#385735'); // Gondor Ithilien / Druadan
    else col.set('#2c4b34'); // Fangorn & Misty slopes
    pineInst.setColorAt(i, col);
  }
  pineInst.instanceMatrix.needsUpdate = true;
  if (pineInst.instanceColor) pineInst.instanceColor.needsUpdate = true;
  pineInst.count = Math.min(pineList.length, tier.id === 'mobile' ? 900 : pineList.length);
  pineInst.matrixAutoUpdate = false;
  pineInst.updateMatrix();
  group.add(pineInst);

  // Dark Mirkwood Conifers
  const mirkList = meta.forests.mirkwood || [];
  const mirkMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    color: new THREE.Color('#21362c'),
    roughness: 0.88,
    metalness: 0.04,
  });
  const mirkInst = new THREE.InstancedMesh(coniferGeo, mirkMat, mirkList.length);
  mirkInst.receiveShadow = true;
  for (let i = 0; i < mirkList.length; i++) {
    const [tx, tz, ts] = mirkList[i];
    dummy.position.set(tx, sampleHeight(tx, tz) - 0.1, tz);
    dummy.rotation.set(0, (i * 2.3) % 6.28, 0);
    dummy.scale.set(ts * 1.05, ts * 1.22, ts * 1.05);
    dummy.updateMatrix();
    mirkInst.setMatrixAt(i, dummy.matrix);
  }
  mirkInst.instanceMatrix.needsUpdate = true;
  mirkInst.count = Math.min(mirkList.length, tier.id === 'mobile' ? 520 : mirkList.length);
  mirkInst.matrixAutoUpdate = false;
  mirkInst.updateMatrix();
  group.add(mirkInst);

  // Luminous Golden Mallorn Trees of Lothlorien (pale silver trunks + broad gold crowns)
  const mallornList = meta.forests.mallorns || [];
  const mallornCanopyGeo = mergeParts([
    { geo: new THREE.CylinderGeometry(0.11, 0.18, 1.35, 6), y: 0.65 },
    { geo: new THREE.DodecahedronGeometry(0.68, 0), y: 1.55, sx: 1.25, sy: 0.72, sz: 1.25 },
  ]);
  const mallornMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f2c85b'),
    emissive: new THREE.Color('#d99b26'),
    emissiveIntensity: 0.18,
    roughness: 0.65,
    metalness: 0.12,
  });
  const mallornInst = new THREE.InstancedMesh(mallornCanopyGeo, mallornMat, mallornList.length);
  mallornInst.receiveShadow = true;
  for (let i = 0; i < mallornList.length; i++) {
    const [tx, tz, ts] = mallornList[i];
    dummy.position.set(tx, sampleHeight(tx, tz) - 0.08, tz);
    dummy.rotation.set(0, (i * 1.4) % 6.28, 0);
    dummy.scale.set(ts * 1.15, ts * 1.15, ts * 1.15);
    dummy.updateMatrix();
    mallornInst.setMatrixAt(i, dummy.matrix);
  }
  mallornInst.instanceMatrix.needsUpdate = true;
  mallornInst.matrixAutoUpdate = false;
  mallornInst.updateMatrix();
  group.add(mallornInst);

  // 5. Soaring Great Eagles + Sailing Elven Swan-Ships
  const gltfLoader = new GLTFLoader();
  const [eagleGltf, shipGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/great_eagle.glb'),
    gltfLoader.loadAsync('./models/elven_ship.glb'),
  ]);

  let eagleGeo = null;
  eagleGltf.scene.traverse((c) => {
    if (c.isMesh && !eagleGeo) eagleGeo = c.geometry;
  });
  let shipGeo = null;
  shipGltf.scene.traverse((c) => {
    if (c.isMesh && !shipGeo) shipGeo = c.geometry;
  });

  const eagleRoutes = (meta.eagleRoutes || []).map(
    (pts) => new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true),
  );
  const eagles = [];
  if (eagleGeo && eagleRoutes.length > 0) {
    const eagleMat = new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      color: new THREE.Color('#8a6845'),
      roughness: 0.58,
      metalness: 0.18,
    });
    for (let i = 0; i < eagleRoutes.length * 2; i++) {
      const m = new THREE.Mesh(eagleGeo, eagleMat);
      m.scale.setScalar(1.9);
      m.castShadow = tier.shadows;
      group.add(m);
      eagles.push({
        mesh: m,
        curve: eagleRoutes[i % eagleRoutes.length],
        phase: (i >= eagleRoutes.length ? 0.5 : 0.0) + (i % 2) * 0.22,
        speed: 0.042 + (i % 3) * 0.008,
      });
    }
  }

  const shipRoutes = (meta.shipRoutes || []).map(
    (pts) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0.28, z)), true),
  );
  const shipCount = shipRoutes.length * 2;
  let shipInst = null;
  if (shipGeo && shipCount > 0) {
    const shipMat = new THREE.MeshStandardMaterial({
      map: textures.marbleAlbedo,
      color: new THREE.Color('#eef2f6'),
      roughness: 0.36,
      metalness: 0.25,
    });
    shipInst = new THREE.InstancedMesh(shipGeo, shipMat, shipCount);
    shipInst.castShadow = tier.shadows;
    group.add(shipInst);
  }

  const _pos = new THREE.Vector3();
  const _next = new THREE.Vector3();
  const _ahead = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _dir2 = new THREE.Vector3();
  const _shipDummy = new THREE.Object3D();

  let targetParchment = 0.0;

  return {
    group,
    meta,
    sampleHeight,
    setParchmentMode(enabled) {
      targetParchment = enabled ? 1.0 : 0.0;
    },
    setQuality(nextTier, currentAtmoCfg) {
      pineInst.count = Math.min(pineList.length, nextTier.id === 'mobile' ? 900 : pineList.length);
      mirkInst.count = Math.min(mirkList.length, nextTier.id === 'mobile' ? 520 : mirkList.length);
      for (const e of eagles) e.mesh.castShadow = nextTier.shadows;
      if (shipInst) shipInst.castShadow = nextTier.shadows;
      const nextWater = createMiddleEarthWaterMaterial(nextTier.waterQuality, currentAtmoCfg);
      nextWater.uniforms.uParchmentMix.value = terrainUniforms.uParchmentMix.value;
      waterMat.dispose();
      waterMat = nextWater;
      waterMesh.material = waterMat;
    },
    setAtmosphere(cfg) {
      terrainUniforms.uMordorGlow.value = cfg.mordorGlow;
      mallornMat.emissiveIntensity = 0.18 + cfg.evenstarGlow * 0.45;
      waterMat.uniforms.uSunDir.value.copy(cfg.sunDir);
      waterMat.uniforms.uSunColor.value.copy(cfg.sunColor);
      waterMat.uniforms.uDeepColor.value.copy(cfg.seaDeep);
      waterMat.uniforms.uShallowColor.value.copy(cfg.seaShallow);
      waterMat.uniforms.uFogColor.value.copy(cfg.fogColor);
      waterMat.uniforms.uFogDensity.value = cfg.fogDensity;
    },
    update(dt, elapsed) {
      const curP = terrainUniforms.uParchmentMix.value;
      const nextP = THREE.MathUtils.lerp(curP, targetParchment, 1 - Math.exp(-dt * 4.5));
      terrainUniforms.uParchmentMix.value = nextP;
      terrainUniforms.uTime.value = elapsed;
      waterMat.uniforms.uTime.value = elapsed;
      waterMat.uniforms.uParchmentMix.value = nextP;

      // Hide 3D conifers subtly when in pure Parchment atlas mode or keep low profile
      const treeScaleY = 1.0 - nextP * 0.45;
      if (Math.abs(pineInst.scale.y - treeScaleY) > 0.005) {
        pineInst.scale.y = treeScaleY;
        pineInst.updateMatrix();
        mirkInst.scale.y = treeScaleY;
        mirkInst.updateMatrix();
      }

      for (let i = 0; i < eagles.length; i++) {
        const e = eagles[i];
        const t = (elapsed * e.speed + e.phase) % 1.0;
        const t2 = (t + 0.008) % 1.0;
        const t3 = (t + 0.016) % 1.0;
        e.curve.getPointAt(t, _pos);
        e.curve.getPointAt(t2, _next);
        e.curve.getPointAt(t3, _ahead);

        _pos.y += Math.sin(elapsed * 1.4 + i * 2.1) * 1.4;
        _next.y += Math.sin((elapsed + 0.16) * 1.4 + i * 2.1) * 1.4;

        _dir.subVectors(_next, _pos).normalize();
        _dir2.subVectors(_ahead, _next).normalize();
        const yaw = Math.atan2(-_dir.x, -_dir.z);
        const pitch = Math.asin(THREE.MathUtils.clamp(_dir.y, -0.85, 0.85));
        const turnCross = _dir.x * _dir2.z - _dir.z * _dir2.x;
        const bank = THREE.MathUtils.clamp(turnCross * 9.0, -0.42, 0.42);

        e.mesh.position.copy(_pos);
        e.mesh.rotation.set(pitch, yaw, bank, 'YXZ');
      }

      if (shipInst) {
        for (let i = 0; i < shipCount; i++) {
          const curve = shipRoutes[i % shipRoutes.length];
          const offset = i >= shipRoutes.length ? 0.5 : 0.0;
          const t = (elapsed * 0.02 + offset + (i % shipRoutes.length) * 0.17) % 1.0;
          curve.getPointAt(t, _pos);
          curve.getTangentAt(t, _dir);
          _shipDummy.position.set(_pos.x, 0.25 + Math.sin(elapsed * 2.2 + i) * 0.08, _pos.z);
          _shipDummy.rotation.set(
            Math.sin(elapsed * 2.0 + i) * 0.04,
            Math.atan2(-_dir.x, -_dir.z),
            Math.cos(elapsed * 1.8 + i) * 0.045,
          );
          _shipDummy.scale.setScalar(1.35);
          _shipDummy.updateMatrix();
          shipInst.setMatrixAt(i, _shipDummy.matrix);
        }
        shipInst.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
