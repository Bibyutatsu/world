import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  applyMustafarTerrainShader,
  createLavaMaterial,
  createLavaWaterfallMaterial,
  createSulfurMistMaterial,
} from './shaders.js';

/**
 * Loads the 512x512 Mustafar volcanic caldera heightmap, builds the depth-aware
 * molten lava lake & braided river channels, constructs the animated Lava Waterfall
 * plunging beneath Fortress Vader, scatters volcanic basalt outcrops, and manages
 * sulfur vapor mist layers.
 */
export async function loadMustafarTerrain({ textures, tier, atmoCfg }) {
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/starwars_terrain.json'),
    fetch('./data/starwars_terrain_heights.bin'),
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

  const group = new THREE.Group();

  // 1. Volcanic Caldera Terrain Mesh
  const segs = tier.id === 'mobile' ? 255 : 511;
  const geo = new THREE.PlaneGeometry(worldSize, worldSize, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, sampleHeight(x, z));
  }
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);

  const cCharred = new THREE.Color('#140d0c');
  const cScorched = new THREE.Color('#2b1e1a');
  const cAsh = new THREE.Color('#42332c');
  const cObsidianCliff = new THREE.Color('#221f22');
  const cRidge = new THREE.Color('#383030');
  const temp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);

    const patch = 0.5 + 0.5 * Math.sin(x * 0.045 + z * 0.022) * Math.cos(z * 0.052);
    temp.copy(cScorched).lerp(cAsh, patch * 0.65);

    const steep = THREE.MathUtils.smoothstep(1.0 - ny, 0.08, 0.32);
    temp.lerp(cObsidianCliff, steep * 0.85);

    const high = THREE.MathUtils.smoothstep(y, 58, 120);
    temp.lerp(cRidge, high * 0.58);

    // Charred slag near lava river shorelines
    const shore = 1.0 - THREE.MathUtils.smoothstep(y, -1.5, 3.2);
    temp.lerp(cCharred, shore * 0.9);

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.basaltAlbedo,
    normalMap: textures.basaltNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.basaltRoughness,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.08,
  });
  const terrainUniforms = applyMustafarTerrainShader(terrainMat, {
    basaltMap: textures.basaltAlbedo,
    initialLavaIntensity: atmoCfg.lavaIntensity,
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // 2. Depth-Aware Molten Lava Lake & Braided River Surface
  const lavaSegs = tier.id === 'mobile' ? 105 : 155;
  const lavaGeo = new THREE.PlaneGeometry(740, 740, lavaSegs, lavaSegs);
  lavaGeo.rotateX(-Math.PI / 2);
  const lPos = lavaGeo.attributes.position;
  const groundYAttr = new Float32Array(lPos.count);
  for (let i = 0; i < lPos.count; i++) {
    groundYAttr[i] = sampleHeight(lPos.getX(i), lPos.getZ(i));
  }
  lavaGeo.setAttribute('aGroundY', new THREE.BufferAttribute(groundYAttr, 1));

  let lavaMat = createLavaMaterial(tier.waterQuality, atmoCfg);
  const lavaMesh = new THREE.Mesh(lavaGeo, lavaMat);
  lavaMesh.position.y = meta.lavaLevel;
  lavaMesh.matrixAutoUpdate = false;
  lavaMesh.updateMatrix();
  group.add(lavaMesh);

  // Upper Fortress Lava Feeder Stream (y = 43.3) pouring to waterfall lip (-16, -40.2)
  const feederGeo = new THREE.PlaneGeometry(6.2, 34.0, 10, 28);
  feederGeo.rotateX(-Math.PI / 2);
  const fPos = feederGeo.attributes.position;
  const fGroundY = new Float32Array(fPos.count);
  for (let i = 0; i < fPos.count; i++) {
    const lx = fPos.getX(i);
    const edgeFactor = Math.min(1, Math.abs(lx) / 2.8);
    fGroundY[i] = THREE.MathUtils.lerp(40.2, 43.35, edgeFactor * edgeFactor);
  }
  feederGeo.setAttribute('aGroundY', new THREE.BufferAttribute(fGroundY, 1));
  let feederMat = createLavaMaterial(tier.waterQuality, atmoCfg);
  const feederMesh = new THREE.Mesh(feederGeo, feederMat);
  feederMesh.position.set(-16.0, 43.35, -57.0);
  feederMesh.matrixAutoUpdate = false;
  feederMesh.updateMatrix();
  group.add(feederMesh);

  // 3. Animated Lava Waterfall plunging down the Fortress cliff (-16, 43.3 -> -16, -1.2)
  const wfCols = 12;
  const wfRows = 28;
  const wfGeo = new THREE.PlaneGeometry(1.0, 1.0, wfCols, wfRows);
  const wfPos = wfGeo.attributes.position;
  const wfUv = wfGeo.attributes.uv;
  for (let i = 0; i < wfPos.count; i++) {
    const u = wfUv.getX(i); // 0..1 across width
    const v = wfUv.getY(i); // 1 at top lip, 0 at plunge base
    const t = 1.0 - v; // 0 at top -> 1 at bottom
    const width = THREE.MathUtils.lerp(5.4, 8.6, t * t * 0.7 + t * 0.3);
    const x = -16.0 + (u - 0.5) * width;
    // Ballistic arc out over the cliff edge then plunging straight into magma lake
    const z = -40.2 + 8.6 * Math.pow(t, 0.72);
    const y = 43.4 * (1.0 - Math.pow(t, 1.35)) - 1.2 * t;
    wfPos.setXYZ(i, x, y, z);
  }
  wfGeo.computeVertexNormals();
  const waterfallMat = createLavaWaterfallMaterial(atmoCfg);
  const waterfallMesh = new THREE.Mesh(wfGeo, waterfallMat);
  waterfallMesh.matrixAutoUpdate = false;
  waterfallMesh.updateMatrix();
  group.add(waterfallMesh);

  // Warm lava plunge pool bounce light illuminating Fortress cliff base
  const plungeLight = new THREE.PointLight('#ff5a14', 420, 85, 1.6);
  plungeLight.position.set(-16.0, 5.5, -28.0);
  const lakeGlowLight = new THREE.PointLight('#ff460a', 360, 110, 1.6);
  lakeGlowLight.position.set(-2.0, 7.5, 10.0);
  group.add(plungeLight, lakeGlowLight);

  // 4. Sculpted Volcanic Basalt Outcrops (reusing cliff_outcrop.glb with basalt PBR)
  const gltfLoader = new GLTFLoader();
  const cliffGltf = await gltfLoader.loadAsync('./models/cliff_outcrop.glb');
  let rockGeo = null;
  cliffGltf.scene.traverse((c) => {
    if (c.isMesh && !rockGeo) rockGeo = c.geometry;
  });

  if (rockGeo) {
    rockGeo = rockGeo.clone();
    if (!rockGeo.attributes.normal) rockGeo.computeVertexNormals();
    // Scale UVs cleanly so 32x32 repeated basalt texture tiles crisply on rocks
    if (rockGeo.attributes.uv) {
      const uv = rockGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * 0.045, uv.getY(i) * 0.045);
      }
    }

    const basaltRockMat = new THREE.MeshStandardMaterial({
      map: textures.basaltAlbedo,
      normalMap: textures.basaltNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: textures.basaltRoughness,
      color: '#52423d',
      roughness: 0.9,
      metalness: 0.08,
    });

    const maxRocks = 130;
    const rockInst = new THREE.InstancedMesh(rockGeo, basaltRockMat, maxRocks);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const dummy = new THREE.Object3D();
    let placed = 0;
    let tries = 0;
    while (placed < maxRocks && tries < 4200) {
      tries++;
      const angle = rand() * Math.PI * 2;
      const rad = 22 + Math.sqrt(rand()) * 170;
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;
      const y = sampleHeight(x, z);

      // Moderate/low talus slopes only — never on sheer canyon walls or high cliff lips
      if (y < 0.8 || y > 34.0) continue;
      // Keep Fortress Vader plateau, landing pad, and waterfall cliff clear
      if (Math.hypot(x + 30, z + 68) < 36) continue;
      if (Math.hypot(x + 4, z + 52) < 20) continue;
      if (x > -34 && x < 4 && z > -52 && z < -18) continue;
      // Keep Mining Refinery banks & 3/4 approach corridor clear
      if (Math.hypot(x - 58, z - 34) < 30) continue;
      // Keep Canyon Dogfight foreground unobstructed
      if (x > -165 && x < -105 && z > 62 && z < 105) continue;

      const d = 2.6;
      const hE = sampleHeight(x + d, z);
      const hW = sampleHeight(x - d, z);
      const hN = sampleHeight(x, z + d);
      const hS = sampleHeight(x, z - d);
      const minN = Math.min(hE, hW, hN, hS);
      const maxDiff = Math.max(
        Math.abs(hE - y),
        Math.abs(hW - y),
        Math.abs(hN - y),
        Math.abs(hS - y),
      );
      // Reject sheer vertical cliffs & sharp drop-off lips so boulders stay firmly embedded
      if (maxDiff < 0.55 || maxDiff > 4.2) continue;
      if (y - minN > 3.2) continue;

      const sx = 1.9 + rand() * 3.2;
      const sy = 1.6 + rand() * 2.8;
      const sz = 1.9 + rand() * 3.2;
      const anchorY = Math.min(y, minN + sy * 0.25) - sy * 0.62;
      dummy.position.set(x, anchorY, z);
      dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    rockInst.count = placed;
    rockInst.instanceMatrix.needsUpdate = true;
    rockInst.computeBoundingSphere();
    rockInst.matrixAutoUpdate = false;
    rockInst.updateMatrix();
    group.add(rockInst);
  }

  // 5. Layered Sulfurous Vapor & Volcanic Mist Sheets
  const mistMat = createSulfurMistMaterial(atmoCfg);
  const mistSheets = [];
  const mistGeo = new THREE.PlaneGeometry(165, 165);
  mistGeo.rotateX(-Math.PI / 2);

  const mistCoords = [
    [-10, 6.5, 14, 1.15],
    [-85, 14.0, 52, 0.95],
    [68, 12.5, 42, 0.9],
    [-42, 24.0, -28, 0.85],
    [25, 22.0, -45, 0.95],
    [115, 28.0, 88, 1.1],
    [-135, 32.0, -35, 1.05],
    [18, 36.0, 128, 1.2],
    [-110, 40.0, 118, 1.15],
    [125, 44.0, -68, 1.1],
    [-18, 52.0, -110, 1.25],
    [65, 58.0, -115, 1.2],
  ];

  for (let i = 0; i < mistCoords.length; i++) {
    const [mx, my, mz, ms] = mistCoords[i];
    const m = new THREE.Mesh(mistGeo, mistMat);
    m.position.set(mx, my, mz);
    m.scale.setScalar(ms);
    m.rotation.y = i * 0.72;
    m.visible = i < tier.mistLayers;
    group.add(m);
    mistSheets.push({ mesh: m, baseX: mx, baseZ: mz, phase: i * 1.37 });
  }

  function setAtmosphere(cfg) {
    terrainUniforms.uLavaIntensity.value = cfg.lavaIntensity;
    for (const lm of [lavaMat, feederMat]) {
      lm.uniforms.uFogColor.value.copy(cfg.fogColor);
      lm.uniforms.uFogDensity.value = cfg.fogDensity;
      lm.uniforms.uLavaIntensity.value = cfg.lavaIntensity;
    }
    waterfallMat.uniforms.uFogColor.value.copy(cfg.fogColor);
    waterfallMat.uniforms.uFogDensity.value = cfg.fogDensity;
    waterfallMat.uniforms.uLavaIntensity.value = cfg.lavaIntensity;
    mistMat.uniforms.uColor.value.copy(cfg.mistColor);
    mistMat.uniforms.uOpacity.value = cfg.mistOpacity;
  }

  function setQuality(nextTier, currentAtmoCfg) {
    const nextLava = createLavaMaterial(nextTier.waterQuality, currentAtmoCfg);
    const nextFeeder = createLavaMaterial(nextTier.waterQuality, currentAtmoCfg);
    lavaMat.dispose();
    feederMat.dispose();
    lavaMat = nextLava;
    feederMat = nextFeeder;
    lavaMesh.material = lavaMat;
    feederMesh.material = feederMat;

    for (let i = 0; i < mistSheets.length; i++) {
      mistSheets[i].mesh.visible = i < nextTier.mistLayers;
    }
  }

  function update(dt, elapsed) {
    terrainUniforms.uTime.value = elapsed;
    lavaMat.uniforms.uTime.value = elapsed;
    feederMat.uniforms.uTime.value = elapsed;
    waterfallMat.uniforms.uTime.value = elapsed;
    mistMat.uniforms.uTime.value = elapsed;

    const flicker = 1.0 + Math.sin(elapsed * 5.4) * 0.08 + Math.cos(elapsed * 9.2) * 0.05;
    plungeLight.intensity = 420 * flicker;
    lakeGlowLight.intensity = 340 * (0.94 + Math.sin(elapsed * 3.1) * 0.06);

    for (let i = 0; i < mistSheets.length; i++) {
      const s = mistSheets[i];
      if (!s.mesh.visible) continue;
      s.mesh.position.x = s.baseX + Math.sin(elapsed * 0.08 + s.phase) * 8.0;
      s.mesh.position.z = s.baseZ + Math.cos(elapsed * 0.06 + s.phase) * 6.0;
    }
  }

  return {
    group,
    meta,
    sampleHeight,
    setAtmosphere,
    setQuality,
    update,
  };
}
