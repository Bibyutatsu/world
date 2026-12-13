import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  getDishLift,
  applyGotMapTerrainShader,
  createClockworkSeaMaterial,
} from './shaders.js';

/**
 * Loads the GIS heightmap & 2K cartographic wood atlas, applies concave astrolabe
 * dish curvature, builds the carved Oak & Brass Basin Rim, animated Clockwork Sea,
 * faceted origami mountain prisms, carved forest cones, and gliding sea galleons.
 */
export async function loadGotWorldTerrain({ textures, tier, atmoCfg }) {
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/got_map.json'),
    fetch('./data/got_terrain_heights.bin'),
  ]);
  const meta = await metaRes.json();
  const heights = new Float32Array(await binRes.arrayBuffer());

  const res = meta.resolution;
  const worldSize = meta.worldSize;
  const half = worldSize * 0.5;
  const cellSize = worldSize / (res - 1);
  const dishR = meta.dishRadius;
  const dishLift = meta.dishLift;

  function sampleLocalRelief(x, z) {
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

  function sampleHeight(x, z) {
    return sampleLocalRelief(x, z) + getDishLift(x, z, dishR, dishLift);
  }

  const group = new THREE.Group();

  // 1. Concave Wooden Relief Terrain Mesh (280x280 segments)
  const segs = tier.id === 'mobile' ? 192 : 280;
  const geo = new THREE.PlaneGeometry(worldSize, worldSize, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, sampleHeight(x, z));
  }
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.atlasAlbedo,
    normalMap: textures.atlasNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: textures.woodRoughness,
    roughness: 0.78,
    metalness: 0.08,
  });
  const terrainUniforms = applyGotMapTerrainShader(terrainMat, {
    woodTex: textures.woodAlbedo,
    dishRadius: dishR,
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // 2. Brushed Metallic Clockwork Sea (with coastal contour wave distance attribute)
  const seaSegs = tier.id === 'mobile' ? 110 : 160;
  const seaGeo = new THREE.PlaneGeometry(worldSize, worldSize, seaSegs, seaSegs);
  seaGeo.rotateX(-Math.PI / 2);
  const sPos = seaGeo.attributes.position;
  const shoreDistAttr = new Float32Array(sPos.count);

  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const z = sPos.getZ(i);
    sPos.setY(i, getDishLift(x, z, dishR, dishLift) + 0.06);

    // Quick 8-direction probe for coastal wave contours
    let minLandDist = 12.0;
    for (let r = 1.8; r <= 9.0; r += 2.4) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        if (sampleLocalRelief(x + Math.cos(a) * r, z + Math.sin(a) * r) > 0.1) {
          if (r < minLandDist) minLandDist = r;
        }
      }
    }
    shoreDistAttr[i] = minLandDist;
  }
  seaGeo.setAttribute('aShoreDist', new THREE.BufferAttribute(shoreDistAttr, 1));
  seaGeo.computeVertexNormals();

  let seaMat = createClockworkSeaMaterial(tier.waterQuality, atmoCfg, dishR);
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.matrixAutoUpdate = false;
  seaMesh.updateMatrix();
  group.add(seaMesh);

  // 3. Carved Dark-Oak & Engraved Brass Meridian Basin Rim (encircles R = 212)
  const rimProfile = [
    new THREE.Vector2(dishR - 1.5, dishLift - 6.0),
    new THREE.Vector2(dishR - 1.2, dishLift + 2.4),
    new THREE.Vector2(dishR + 2.6, dishLift + 3.2),
    new THREE.Vector2(dishR + 6.5, dishLift + 1.8),
    new THREE.Vector2(dishR + 8.5, dishLift - 4.5),
    new THREE.Vector2(dishR + 1.5, dishLift - 11.0),
    new THREE.Vector2(dishR - 3.5, dishLift - 9.0),
  ];
  const oakRimGeo = new THREE.LatheGeometry(rimProfile, 96);
  const oakRimMat = new THREE.MeshStandardMaterial({
    map: textures.darkwoodAlbedo,
    normalMap: textures.darkwoodNormal,
    roughnessMap: textures.darkwoodRoughness,
    color: new THREE.Color('#6b4e34'),
    roughness: 0.65,
    metalness: 0.14,
  });
  const oakRim = new THREE.Mesh(oakRimGeo, oakRimMat);
  oakRim.receiveShadow = true;
  oakRim.matrixAutoUpdate = false;
  oakRim.updateMatrix();
  group.add(oakRim);

  // Inner & outer brass bezel bands + 72 brass rivets around the basin rim
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#d2a24a'),
    roughness: 0.28,
    metalness: 0.88,
  });
  const innerBezel = new THREE.Mesh(
    new THREE.TorusGeometry(dishR - 0.6, 0.72, 10, 128),
    brassMat,
  );
  innerBezel.rotation.x = Math.PI / 2;
  innerBezel.position.y = dishLift + 2.3;
  innerBezel.matrixAutoUpdate = false;
  innerBezel.updateMatrix();

  const outerBezel = new THREE.Mesh(
    new THREE.TorusGeometry(dishR + 5.8, 0.88, 10, 128),
    brassMat,
  );
  outerBezel.rotation.x = Math.PI / 2;
  outerBezel.position.y = dishLift + 1.9;
  outerBezel.matrixAutoUpdate = false;
  outerBezel.updateMatrix();
  group.add(innerBezel, outerBezel);

  // Brass degree lugs around outer rim (1 InstancedMesh!)
  const lugCount = 72;
  const lugGeo = new THREE.BoxGeometry(0.65, 0.65, 2.2);
  const lugInst = new THREE.InstancedMesh(lugGeo, brassMat, lugCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    dummy.position.set(
      Math.cos(a) * (dishR + 2.6),
      dishLift + (isMajor ? 3.55 : 3.25),
      Math.sin(a) * (dishR + 2.6),
    );
    dummy.rotation.set(0, -a + Math.PI / 2, 0);
    dummy.scale.set(isMajor ? 1.45 : 0.8, isMajor ? 1.5 : 0.9, isMajor ? 1.65 : 0.9);
    dummy.updateMatrix();
    lugInst.setMatrixAt(i, dummy.matrix);
  }
  lugInst.instanceMatrix.needsUpdate = true;
  lugInst.matrixAutoUpdate = false;
  lugInst.updateMatrix();
  group.add(lugInst);

  // 4. Origami / Faceted Carved Wood-and-Bronze Mountain Prisms (1 InstancedMesh!)
  // Skirt extends -2.2u below y=0 and seats at min surrounding height so corners never float.
  const peaks = meta.mountains || [];
  const peakGeo = new THREE.ConeGeometry(1.5, 5.4, 4);
  peakGeo.translate(0, 0.5, 0);
  const peakMat = new THREE.MeshStandardMaterial({
    map: textures.parchmentAlbedo,
    normalMap: textures.parchmentNormal,
    roughnessMap: textures.parchmentRoughness,
    roughness: 0.72,
    metalness: 0.14,
  });
  const peakInst = new THREE.InstancedMesh(peakGeo, peakMat, peaks.length);
  peakInst.castShadow = false;
  peakInst.receiveShadow = true;

  const col = new THREE.Color();
  for (let i = 0; i < peaks.length; i++) {
    const [px, pz, ps] = peaks[i];
    const r = ps * 1.4;
    const minH = Math.min(
      sampleHeight(px, pz),
      sampleHeight(px - r, pz - r),
      sampleHeight(px + r, pz - r),
      sampleHeight(px - r, pz + r),
      sampleHeight(px + r, pz + r),
    );
    dummy.position.set(px, minH + 0.4, pz);
    dummy.rotation.set(0, ((px * 0.37 + pz * 0.61) % 6.28), 0);
    dummy.scale.set(ps * 1.08, ps * (0.85 + (i % 3) * 0.2), ps * 1.02);
    dummy.updateMatrix();
    peakInst.setMatrixAt(i, dummy.matrix);

    if (pz < -118) col.set('#dde6ef'); // Frostfangs snow
    else if (pz > 22 && px < -40) col.set('#cfa96c'); // Red Mountains Dorne
    else if (px > 75) col.set('#b89868'); // Bone Mountains
    else col.set('#a89b84');
    peakInst.setColorAt(i, col);
  }
  peakInst.instanceMatrix.needsUpdate = true;
  if (peakInst.instanceColor) peakInst.instanceColor.needsUpdate = true;
  peakInst.matrixAutoUpdate = false;
  peakInst.updateMatrix();
  group.add(peakInst);

  // 5. Carved Wooden Forest Cones (1 InstancedMesh scaled by device tier!)
  const trees = meta.trees || [];
  const treeGeo = new THREE.ConeGeometry(0.54, 1.65, 6);
  treeGeo.translate(0, 0.8, 0);
  const treeMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    roughness: 0.85,
    metalness: 0.05,
  });
  const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, trees.length);
  treeInst.castShadow = false;
  treeInst.receiveShadow = true;

  for (let i = 0; i < trees.length; i++) {
    const [tx, tz, ts] = trees[i];
    const ty = sampleHeight(tx, tz);
    dummy.position.set(tx, ty - 0.15, tz);
    dummy.rotation.set(0, (i * 1.7) % 6.28, 0);
    dummy.scale.set(ts, ts * (0.9 + (i % 4) * 0.14), ts);
    dummy.updateMatrix();
    treeInst.setMatrixAt(i, dummy.matrix);

    if (tz < -80) col.set('#2c3a32'); // Haunted Forest / Wolfswood dark pine
    else if (tx > -10) col.set('#465836'); // Forest of Qohor
    else col.set('#384d32'); // Kingswood / Rainwood
    treeInst.setColorAt(i, col);
  }
  treeInst.instanceMatrix.needsUpdate = true;
  if (treeInst.instanceColor) treeInst.instanceColor.needsUpdate = true;
  treeInst.count = Math.min(trees.length, tier.id === 'mobile' ? 1050 : trees.length);
  treeInst.matrixAutoUpdate = false;
  treeInst.updateMatrix();
  group.add(treeInst);

  // 6. Animated Clockwork Sailing Ships (glTF InstancedMesh gliding on curved sea routes!)
  const gltfLoader = new GLTFLoader();
  const shipGltf = await gltfLoader.loadAsync('./models/clockwork_ship.glb');
  let shipGeo = null;
  shipGltf.scene.traverse((c) => {
    if (c.isMesh && !shipGeo) shipGeo = c.geometry;
  });

  const routes = (meta.shipRoutes || []).map(
    (pts) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true),
  );
  const shipCount = routes.length * 2;
  let shipInst = null;
  if (shipGeo && shipCount > 0) {
    const shipMat = new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      color: new THREE.Color('#c89d54'),
      roughness: 0.42,
      metalness: 0.48,
    });
    shipInst = new THREE.InstancedMesh(shipGeo, shipMat, shipCount);
    shipInst.castShadow = tier.shadows;
    group.add(shipInst);
  }

  const _shipPos = new THREE.Vector3();
  const _shipTan = new THREE.Vector3();
  const _shipDummy = new THREE.Object3D();

  return {
    group,
    meta,
    sampleHeight,
    sampleLocalRelief,
    setRegionVisibility(visible) {
      terrainUniforms.uShowRegions.value = visible ? 1.0 : 0.0;
    },
    setQuality(nextTier, currentAtmoCfg) {
      treeInst.count = Math.min(trees.length, nextTier.id === 'mobile' ? 1050 : trees.length);
      const nextSea = createClockworkSeaMaterial(nextTier.waterQuality, currentAtmoCfg, dishR);
      seaMat.dispose();
      seaMat = nextSea;
      seaMesh.material = seaMat;
    },
    setAtmosphere(cfg) {
      seaMat.uniforms.uSunDir.value.copy(cfg.sunDir);
      seaMat.uniforms.uSunColor.value.copy(cfg.sunColor);
      seaMat.uniforms.uDeepColor.value.copy(cfg.seaDeep);
      seaMat.uniforms.uShallowColor.value.copy(cfg.seaShallow);
      seaMat.uniforms.uFogColor.value.copy(cfg.fogColor);
      seaMat.uniforms.uFogDensity.value = cfg.fogDensity;
    },
    update(dt, elapsed, targetWinter) {
      const curW = terrainUniforms.uWinterProgress.value;
      const nextW = THREE.MathUtils.lerp(curW, targetWinter, 1 - Math.exp(-dt * 2.2));
      terrainUniforms.uWinterProgress.value = nextW;
      terrainUniforms.uTime.value = elapsed;
      seaMat.uniforms.uTime.value = elapsed;
      seaMat.uniforms.uWinterProgress.value = nextW;

      if (shipInst) {
        for (let i = 0; i < shipCount; i++) {
          const curve = routes[i % routes.length];
          const offset = i >= routes.length ? 0.5 : 0.0;
          const t = (elapsed * 0.018 + offset + (i % routes.length) * 0.13) % 1.0;
          curve.getPointAt(t, _shipPos);
          curve.getTangentAt(t, _shipTan);
          const y = getDishLift(_shipPos.x, _shipPos.z, dishR, dishLift) + 0.35;
          _shipDummy.position.set(_shipPos.x, y + Math.sin(elapsed * 2.4 + i) * 0.08, _shipPos.z);
          _shipDummy.rotation.set(
            Math.sin(elapsed * 2.1 + i) * 0.04,
            Math.atan2(-_shipTan.x, -_shipTan.z),
            Math.cos(elapsed * 1.9 + i) * 0.05,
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
