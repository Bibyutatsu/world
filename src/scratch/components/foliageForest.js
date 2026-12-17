import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATMOS_PRESETS } from '../../scenes/hogwarts/shaders.js';
import { GLSL_HEX_TILE_HELPERS, loadUltraTexture } from '../../ultra/materials.js';
import {
  bakeTreeOctahedralImpostor,
  createOctahedralImpostorMaterial,
} from '../../ultra/octahedralImpostor.js';

function build3DScotsPineGeometries() {
  // Tapered slightly crooked Scots pine trunk
  const trunk = new THREE.CylinderGeometry(0.05, 0.36, 9.6, 7, 4);
  trunk.translate(0, 4.8, 0);
  const tPos = trunk.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    tPos.setX(i, tPos.getX(i) + Math.sin(y * 0.42) * 0.16);
    tPos.setZ(i, tPos.getZ(i) + Math.cos(y * 0.35) * 0.08);
  }
  trunk.computeVertexNormals();

  let pSeed = 9187;
  const pRand = () => {
    pSeed = (pSeed * 16807) % 2147483647;
    return (pSeed - 1) / 2147483646;
  };

  // Crossed dihedral 3D bough sprays (volumetric from both top-down & side views)
  const boughs = [];
  const tiers = 8;
  for (let t = 0; t < tiers; t++) {
    const frac = t / (tiers - 1);
    const y = 3.0 + frac * 6.5;
    const radius = (1.0 - frac * 0.72) * 2.8 + 0.52;
    const branchesInTier = t < 4 ? 4 : 3;
    for (let b = 0; b < branchesInTier; b++) {
      const yaw = (b / branchesInTier) * Math.PI * 2 + t * 0.94 + (pRand() - 0.5) * 0.38;
      const bLen = radius * (0.88 + pRand() * 0.3);
      const pitch = Math.PI * 0.5 + 0.22 - frac * 0.34 + (pRand() - 0.5) * 0.2;
      for (const roll of [-0.58, 0.58]) {
        const card = new THREE.PlaneGeometry(bLen * 1.28, bLen * 1.22);
        card.translate(0, bLen * 0.48, 0);
        card.rotateY(roll);
        card.rotateX(pitch + (roll > 0 ? 0.08 : -0.06));
        card.rotateY(yaw);
        card.translate(0, y + (pRand() - 0.5) * 0.22, 0);
        boughs.push(card.toNonIndexed());
        card.dispose();
      }
    }
  }
  for (const apexYaw of [0.2, 1.77]) {
    const apex = new THREE.PlaneGeometry(1.5, 1.65);
    apex.translate(0, 0.72, 0);
    apex.rotateX(0.32);
    apex.rotateY(apexYaw);
    apex.translate(0, 9.0, 0);
    boughs.push(apex.toNonIndexed());
    apex.dispose();
  }
  const canopyGeo = mergeGeometries(boughs, false);
  for (const g of boughs) g.dispose();
  return { trunkGeo: trunk, canopyGeo };
}

function buildCurvedGrassBladeGeo() {
  // Compact 5-blade arched Highland grass tussock (0.22-0.36m base height)
  const blades = [];
  const angles = [0.0, 1.25, 2.51, 3.77, 5.03];
  const tilts = [0.22, 0.34, 0.19, 0.38, 0.27];
  const heights = [0.34, 0.26, 0.31, 0.23, 0.29];
  const bends = [0.09, 0.12, 0.08, 0.13, 0.1];
  for (let b = 0; b < 5; b++) {
    const h = heights[b];
    const bend = bends[b];
    const positions = new Float32Array([
      -0.042, 0.0, 0.0,
       0.042, 0.0, 0.0,
      -0.028, 0.52 * h, bend * 0.35,
       0.028, 0.52 * h, bend * 0.35,
       0.0, h, bend,
    ]);
    const normals = new Float32Array([
      0, 0.3, 0.95,
      0, 0.3, 0.95,
      0, 0.45, 0.89,
      0, 0.45, 0.89,
      0, 0.65, 0.76,
    ]);
    const uvs = new Float32Array([
      0, 0,
      1, 0,
      0, 0.5,
      1, 0.5,
      0.5, 1,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    const nonIdx = g.toNonIndexed();
    g.dispose();
    nonIdx.rotateX(tilts[b]);
    nonIdx.rotateY(angles[b]);
    const offsetR = b === 0 ? 0.02 : 0.075;
    nonIdx.translate(Math.sin(angles[b]) * offsetR, 0, Math.cos(angles[b]) * offsetR);
    blades.push(nonIdx);
  }
  const merged = mergeGeometries(blades, false);
  for (const bg of blades) bg.dispose();
  return merged;
}

export async function createFoliageForestComponent({ mode, renderer = null, atmoKey = 'sunny', atmoCfg = null }) {
  const activeCfg = atmoCfg || ATMOS_PRESETS[atmoKey] || ATMOS_PRESETS.sunny;
  const group = new THREE.Group();
  const isUltra = mode === 'ultra';
  const loader = new THREE.TextureLoader();

  const [
    terrainAlbedo,
    terrainNormal,
    barkAlbedo,
    barkNormal,
    pineTreeCard,
    pineBranchAlbedo,
    pineBranchNormal,
    grassTuft,
  ] = await Promise.all([
    loadUltraTexture(loader, './textures/terrain_albedo.jpg', { srgb: true, repeatX: 7, repeatY: 7 }),
    loadUltraTexture(loader, './textures/terrain_normal.jpg', { repeatX: 7, repeatY: 7 }),
    loadUltraTexture(loader, './textures/bark_albedo.jpg', { srgb: true }),
    loadUltraTexture(loader, './textures/bark_normal.jpg'),
    loadUltraTexture(loader, './textures/pine_tree_card.png', { srgb: true, clamp: true }),
    loadUltraTexture(loader, './textures/ultra/pine_branch_albedo.png', { srgb: true, clamp: true }),
    loadUltraTexture(loader, './textures/ultra/pine_branch_normal.png', { clamp: true }),
    loadUltraTexture(loader, './textures/grass_tuft.png', { srgb: true, clamp: true }),
  ]);

  // Rolling forest clearing terrain
  const groundGeo = new THREE.PlaneGeometry(72, 72, 64, 64);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  const groundY = (x, z) => Math.sin(x * 0.08) * Math.cos(z * 0.09) * 2.4 + Math.max(0, (Math.hypot(x, z) - 16) * 0.14);
  for (let i = 0; i < gPos.count; i++) {
    gPos.setY(i, groundY(gPos.getX(i), gPos.getZ(i)));
  }
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    map: terrainAlbedo,
    normalMap: terrainNormal,
    color: new THREE.Color('#667749'),
    roughness: 0.94,
    metalness: 0.02,
  });
  if (isUltra) {
    groundMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFloorWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFloorWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vFloorWPos;\n${GLSL_HEX_TILE_HELPERS}`)
        .replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor *= sampleHexDetiled(map, vFloorWPos.xz * 0.14);\n#endif');
    };
    groundMat.customProgramCacheKey = () => 'scratch_foliage_floor_hex';
  }
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  const windUniforms = { uTime: { value: 0 } };
  let impostorAtlas = null;
  let impostorMat = null;
  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const treeCount = 100;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  if (isUltra) {
    const { trunkGeo, canopyGeo } = build3DScotsPineGeometries();
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkAlbedo,
      normalMap: barkNormal,
      roughness: 0.92,
      metalness: 0.02,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      map: pineBranchAlbedo,
      normalMap: pineBranchNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.02,
    });

    // Wind sway + subtle backlit subsurface foliage glow
    canopyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           varying float vCanopyH;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
           float gust = sin(uTime * 1.45 + instOrigin.x * 0.25 + instOrigin.z * 0.22);
           float hWeight = clamp(position.y / 10.0, 0.0, 1.0);
           transformed.x += gust * 0.28 * hWeight * hWeight;
           transformed.z += cos(uTime * 1.15 + instOrigin.z * 0.3) * 0.16 * hWeight * hWeight;
           vCanopyH = hWeight;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying float vCanopyH;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           diffuseColor.rgb *= mix(0.68, 1.16, vCanopyH);`,
        );
    };
    canopyMat.customProgramCacheKey = () => 'scratch_3d_pine_canopy_v2';

    const trunkIM = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopyIM = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    trunkIM.castShadow = true;
    trunkIM.receiveShadow = true;
    canopyIM.castShadow = true;
    canopyIM.receiveShadow = true;

    let placed = 0;
    while (placed < treeCount) {
      const a = rand() * Math.PI * 2;
      const r = 6.5 + Math.sqrt(rand()) * 15.5;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.85 + rand() * 0.65;
      dummy.position.set(x, groundY(x, z) - 0.25, z);
      dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
      dummy.scale.set(s, s * (0.9 + rand() * 0.25), s);
      dummy.updateMatrix();
      trunkIM.setMatrixAt(placed, dummy.matrix);
      canopyIM.setMatrixAt(placed, dummy.matrix);
      const shade = 0.74 + rand() * 0.38;
      color.setRGB(shade, shade * (0.98 + rand() * 0.08), shade * 0.94);
      canopyIM.setColorAt(placed, color);
      placed++;
    }
    trunkIM.instanceMatrix.needsUpdate = true;
    canopyIM.instanceMatrix.needsUpdate = true;
    if (canopyIM.instanceColor) canopyIM.instanceColor.needsUpdate = true;
    group.add(trunkIM, canopyIM);

    // Far arc of runtime-baked Octahedral Impostors behind the hero clearing for side-by-side check
    if (renderer) {
      impostorAtlas = bakeTreeOctahedralImpostor(renderer, {
        trunkGeo,
        canopyGeo,
        barkMat: trunkMat,
        canopyMat,
        grid: 8,
        atlasSize: 1024,
      });
      impostorMat = createOctahedralImpostorMaterial(impostorAtlas, activeCfg);
      const impGeo = new THREE.PlaneGeometry(1, 1);
      const impCount = 44;
      const impIM = new THREE.InstancedMesh(impGeo, impostorMat, impCount);
      for (let i = 0; i < impCount; i++) {
        const a = Math.PI + (i / Math.max(1, impCount - 1) - 0.5) * Math.PI * 1.45;
        const r = 24.5 + rand() * 8.5;
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        const s = 0.88 + rand() * 0.55;
        dummy.position.set(x, groundY(x, z) - 0.25, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(s, s * (0.9 + rand() * 0.24), s);
        dummy.updateMatrix();
        impIM.setMatrixAt(i, dummy.matrix);
        const shade = 0.74 + rand() * 0.36;
        color.setRGB(shade, shade * 1.02, shade * 0.96);
        impIM.setColorAt(i, color);
      }
      impIM.instanceMatrix.needsUpdate = true;
      if (impIM.instanceColor) impIM.instanceColor.needsUpdate = true;
      group.add(impIM);
    }

    // 10,000 Clustered Low-Profile 5-Blade Grass Tussocks in 1 draw call (ground-matched palette)
    const bladeCount = 10000;
    const bladeGeo = buildCurvedGrassBladeGeo();
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    bladeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           varying float vBladeTip;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 bBase = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
           float wind = sin(uTime * 2.2 + bBase.x * 0.38 + bBase.z * 0.29) + 0.5 * cos(uTime * 3.8 + bBase.x * 0.8);
           float tip = uv.y;
           transformed.x += wind * 0.08 * tip * tip;
           transformed.z += wind * 0.04 * tip * tip;
           vBladeTip = tip;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying float vBladeTip;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           diffuseColor.rgb *= mix(0.58, 1.14, smoothstep(0.0, 0.85, vBladeTip));`,
        );
    };

    const grassIM = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
    grassIM.receiveShadow = true;
    const c1 = new THREE.Color('#4a5b35');
    const c2 = new THREE.Color('#646540');
    const cHeather = new THREE.Color('#5c4a4e');

    const clusters = [];
    for (let c = 0; c < 95; c++) {
      const a = rand() * Math.PI * 2;
      const r = 1.5 + Math.sqrt(rand()) * 22.0;
      clusters.push({
        cx: Math.cos(a) * r,
        cz: Math.sin(a) * r,
        rad: 1.8 + rand() * 3.2,
        tintBias: rand(),
        heather: rand() < 0.14,
      });
    }

    for (let i = 0; i < bladeCount; i++) {
      const cl = clusters[i % clusters.length];
      const a = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 1.35) * cl.rad;
      const x = cl.cx + Math.cos(a) * r;
      const z = cl.cz + Math.sin(a) * r;
      dummy.position.set(x, groundY(x, z) - 0.02, z);
      dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
      const gs = 0.78 + rand() * 0.48;
      dummy.scale.set(gs * (0.9 + rand() * 0.3), gs * (0.82 + rand() * 0.44), gs * (0.9 + rand() * 0.3));
      dummy.updateMatrix();
      grassIM.setMatrixAt(i, dummy.matrix);

      color.copy(c1).lerp(c2, THREE.MathUtils.clamp(cl.tintBias * 0.7 + rand() * 0.3, 0, 1));
      if (cl.heather && rand() < 0.42) color.lerp(cHeather, 0.7);
      grassIM.setColorAt(i, color);
    }
    grassIM.instanceMatrix.needsUpdate = true;
    if (grassIM.instanceColor) grassIM.instanceColor.needsUpdate = true;
    group.add(grassIM);
  } else {
    // Legacy 3-plane pine tree cards & 2-plane grass cards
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
      map: pineTreeCard,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
    });
    const treeIM = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
    treeIM.castShadow = false;
    treeIM.receiveShadow = true;

    for (let i = 0; i < treeCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = 7.5 + Math.sqrt(rand()) * 25.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.85 + rand() * 0.65;
      dummy.position.set(x, groundY(x, z) - 0.3, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      treeIM.setMatrixAt(i, dummy.matrix);
    }
    treeIM.instanceMatrix.needsUpdate = true;
    group.add(treeIM);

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
      map: grassTuft,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });
    const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, 500);
    for (let i = 0; i < 500; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 24.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      dummy.position.set(x, groundY(x, z) - 0.05, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      grassIM.setMatrixAt(i, dummy.matrix);
    }
    grassIM.instanceMatrix.needsUpdate = true;
    group.add(grassIM);
  }

  return {
    group,
    cameraPreset: {
      position: new THREE.Vector3(0, 12.5, 29),
      target: new THREE.Vector3(0, 4.0, -4),
    },
    notes: isUltra
      ? 'PC Ultra: Crossed dihedral 3D pines + outer 8x8 Octahedral Impostors + 10k clustered ground-matched grass tussocks & hex-detiled forest floor.'
      : 'Legacy: Flat 3-plane pine_tree_card.png billboards (no shadow casting, no wind) + 500 crossed grass cards.',
    setAtmosphere(cfg) {
      if (impostorMat) {
        impostorMat.uniforms.uSunDir.value.copy(cfg.sunDir);
        impostorMat.uniforms.uSunColor.value.copy(cfg.sunColor);
        impostorMat.uniforms.uSunIntensity.value = cfg.sunIntensity ?? 3.0;
        impostorMat.uniforms.uHemiSky.value.copy(cfg.hemiSky);
        impostorMat.uniforms.uHemiGround.value.copy(cfg.hemiGround);
        impostorMat.uniforms.uHemiIntensity.value = cfg.hemiIntensity ?? 1.2;
        impostorMat.uniforms.uFogColor.value.copy(cfg.fogColor);
        impostorMat.uniforms.uFogDensity.value = cfg.fogDensity * 0.45;
      }
    },
    update(_dt, elapsed) {
      windUniforms.uTime.value = elapsed;
    },
    dispose() {
      if (impostorAtlas) impostorAtlas.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
