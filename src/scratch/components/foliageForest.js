import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadUltraTexture } from '../../ultra/materials.js';

function build3DScotsPineGeometries() {
  // Tapered slightly crooked Scots pine trunk
  const trunk = new THREE.CylinderGeometry(0.04, 0.34, 9.6, 8, 5);
  trunk.translate(0, 4.8, 0);
  const tPos = trunk.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    tPos.setX(i, tPos.getX(i) + Math.sin(y * 0.42) * 0.14);
  }
  trunk.computeVertexNormals();

  // Layered 3D drooping bough whorl cards (bare lower trunk, dense natural crown)
  const boughs = [];
  const tiers = 11;
  for (let t = 0; t < tiers; t++) {
    const frac = t / (tiers - 1);
    const y = 3.1 + frac * 6.9;
    const radius = (1.0 - frac * 0.78) * 2.85 + 0.42;
    const branchesInTier = t < 6 ? 4 : 3;
    for (let b = 0; b < branchesInTier; b++) {
      const yaw = (b / branchesInTier) * Math.PI * 2 + t * 0.85;
      const card = new THREE.PlaneGeometry(radius * 1.45, radius * 1.25);
      card.translate(0, radius * 0.52, 0);
      card.rotateX(Math.PI * 0.5 + 0.36 - frac * 0.14);
      card.rotateY(yaw);
      card.translate(0, y, 0);
      boughs.push(card.toNonIndexed());
      card.dispose();
    }
  }
  const canopyGeo = mergeGeometries(boughs, false);
  for (const g of boughs) g.dispose();
  return { trunkGeo: trunk, canopyGeo };
}

function buildCurvedGrassBladeGeo() {
  // 5-vertex curved grass blade with vertex color AO factor in uv.y
  const positions = new Float32Array([
    -0.06, 0.0, 0.0,
     0.06, 0.0, 0.0,
    -0.045, 0.38, 0.04,
     0.045, 0.38, 0.04,
     0.0, 0.85, 0.16,
  ]);
  const normals = new Float32Array([
    0, 0.25, 1,
    0, 0.25, 1,
    0, 0.35, 0.94,
    0, 0.35, 0.94,
    0, 0.5, 0.86,
  ]);
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    0, 0.5,
    1, 0.5,
    0.5, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  return geo;
}

export async function createFoliageForestComponent({ mode }) {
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
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  const windUniforms = { uTime: { value: 0 } };
  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const treeCount = 140;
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
           // Darken inner shaded core, brighten sun-kissed upper needles
           diffuseColor.rgb *= mix(0.65, 1.18, vCanopyH);`,
        );
    };

    const trunkIM = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopyIM = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    trunkIM.castShadow = true;
    trunkIM.receiveShadow = true;
    canopyIM.castShadow = true;
    canopyIM.receiveShadow = true;

    let placed = 0;
    while (placed < treeCount) {
      const a = rand() * Math.PI * 2;
      const r = 7.5 + Math.sqrt(rand()) * 25.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.85 + rand() * 0.72;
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

    // 8,000 Curved 3D Instanced Grass Blades in 1 draw call
    const bladeCount = 8000;
    const bladeGeo = buildCurvedGrassBladeGeo();
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.74,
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
           transformed.x += wind * 0.16 * tip * tip;
           transformed.z += wind * 0.08 * tip * tip;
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
           // Root ambient occlusion + sunlit tip sheen
           diffuseColor.rgb *= mix(0.28, 1.25, smoothstep(0.0, 0.85, vBladeTip));`,
        );
    };

    const grassIM = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
    grassIM.receiveShadow = true;
    const c1 = new THREE.Color('#4d6832');
    const c2 = new THREE.Color('#7c8b43');
    const cHeather = new THREE.Color('#6f5865');
    for (let i = 0; i < bladeCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 27.0;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      dummy.position.set(x, groundY(x, z) - 0.03, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.18);
      const gs = 0.7 + rand() * 0.85;
      dummy.scale.set(gs, gs * (0.75 + rand() * 0.75), gs);
      dummy.updateMatrix();
      grassIM.setMatrixAt(i, dummy.matrix);

      color.copy(c1).lerp(c2, rand());
      if (rand() < 0.09) color.lerp(cHeather, 0.75);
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
      position: new THREE.Vector3(21, 10.5, 28),
      target: new THREE.Vector3(0, 3.6, 0),
    },
    notes: isUltra
      ? 'PC Ultra: 3D tapered trunks + angled bough whorls (edge-dilated pine_branch_albedo + normalMap, castShadow, wind sway) + 8,000 curved 3D grass blades in 1 draw call.'
      : 'Legacy: Flat 3-plane pine_tree_card.png billboards (no shadow casting, no wind) + 500 crossed grass cards.',
    setAtmosphere() {},
    update(_dt, elapsed) {
      windUniforms.uTime.value = elapsed;
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
