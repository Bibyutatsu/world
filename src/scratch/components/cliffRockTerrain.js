import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadUltraTexture } from '../../ultra/materials.js';

export async function createCliffTerrainComponent({ mode }) {
  const group = new THREE.Group();
  const isUltra = mode === 'ultra';
  const loader = new THREE.TextureLoader();

  const [
    terrainAlbedo,
    terrainNormal,
    terrainRough,
    cliffAlbedo,
    cliffNormal,
    cliffRough,
    ultraTerrNormal,
    ultraTerrCavity,
  ] = await Promise.all([
    loadUltraTexture(loader, './textures/terrain_albedo.jpg', { srgb: true, repeatX: 6, repeatY: 6 }),
    loadUltraTexture(loader, './textures/terrain_normal.jpg', { repeatX: 6, repeatY: 6 }),
    loadUltraTexture(loader, './textures/terrain_roughness.jpg', { repeatX: 6, repeatY: 6 }),
    loadUltraTexture(loader, './textures/cliff_albedo.jpg', { srgb: true }),
    loadUltraTexture(loader, './textures/cliff_normal.jpg'),
    loadUltraTexture(loader, './textures/cliff_roughness.jpg'),
    loadUltraTexture(loader, './data/ultra/hogwarts_terrain_normal.png', { clamp: true }),
    loadUltraTexture(loader, './data/ultra/hogwarts_terrain_cavity.png', { clamp: true }),
  ]);

  // Representative Scottish Highland promontory cliff ridge (68m x 68m)
  const segs = isUltra ? 192 : 64;
  const terrGeo = new THREE.PlaneGeometry(68, 68, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const pos = terrGeo.attributes.position;

  function hillHeight(x, z) {
    const ridge = Math.exp(-((z + 6) ** 2) / 280) * 14.0;
    const drop = Math.max(0, 12.0 - Math.max(0, z - 6) * 0.68);
    const crag =
      (1.0 - Math.abs(Math.sin(x * 0.14 + z * 0.09))) * 3.8 +
      Math.sin(x * 0.31) * Math.cos(z * 0.27) * 1.4;
    return ridge * 0.45 + drop + crag * (isUltra ? 1.15 : 0.75) - 4.0;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, hillHeight(x, z));
  }
  terrGeo.computeVertexNormals();

  const terrMat = new THREE.MeshStandardMaterial({
    map: terrainAlbedo,
    normalMap: isUltra ? ultraTerrNormal : terrainNormal,
    normalScale: new THREE.Vector2(isUltra ? 2.15 : 1.1, isUltra ? 2.15 : 1.1),
    roughnessMap: terrainRough,
    roughness: 0.92,
    metalness: 0.02,
  });

  if (isUltra) {
    terrMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCliffAlbedo = { value: cliffAlbedo };
      shader.uniforms.uCliffNormal = { value: cliffNormal };
      shader.uniforms.uDetailNormal = { value: terrainNormal };
      shader.uniforms.uCavityMap = { value: ultraTerrCavity };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrWPos;
           varying vec3 vTerrWNorm;
           varying vec2 vMacroUv;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vTerrWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vTerrWNorm = normalize(mat3(modelMatrix) * objectNormal);
           vMacroUv = uv;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uCliffAlbedo;
           uniform sampler2D uCavityMap;
           varying vec3 vTerrWPos;
           varying vec3 vTerrWNorm;
           varying vec2 vMacroUv;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec3 bw = pow(abs(normalize(vTerrWNorm)), vec3(5.0));
           bw /= (bw.x + bw.y + bw.z + 1e-5);
           vec3 cTri = texture2D(uCliffAlbedo, vTerrWPos.zy * 0.14).rgb * bw.x +
                       texture2D(uCliffAlbedo, vTerrWPos.xz * 0.14).rgb * bw.y +
                       texture2D(uCliffAlbedo, vTerrWPos.xy * 0.14).rgb * bw.z;
           float steep = smoothstep(0.86, 0.54, vTerrWNorm.y);
           diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.76, 0.86, 0.56), cTri * 0.92, steep);
           float cav = texture2D(uCavityMap, vMacroUv * 0.35 + 0.35).r;
           diffuseColor.rgb *= mix(0.65, 1.06, cav);`,
        );
    };
  }

  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  terrMesh.castShadow = true;
  group.add(terrMesh);

  // Cliff outcrops: 1 smooth clay blob (Legacy) vs 3 angular fractured granite variants (Ultra)
  const gltfLoader = new GLTFLoader();
  const cliffUrls = isUltra
    ? ['./models/ultra/cliff_granite_0.glb', './models/ultra/cliff_granite_1.glb', './models/ultra/cliff_granite_2.glb']
    : ['./models/cliff_outcrop.glb'];

  const gltfs = await Promise.all(cliffUrls.map((u) => gltfLoader.loadAsync(u)));

  const cliffMat = new THREE.MeshStandardMaterial({
    map: cliffAlbedo,
    normalMap: cliffNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.85 : 1.0, isUltra ? 1.85 : 1.0),
    roughnessMap: cliffRough,
    roughness: 0.9,
    metalness: 0.04,
  });

  if (isUltra) {
    // World-space triplanar cliff projection + mossy top shelves
    cliffMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCliffAlbedo = { value: cliffAlbedo };
      shader.uniforms.uGrassTint = { value: new THREE.Color('#3b4a26') };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRockWPos;
           varying vec3 vRockWNorm;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 rwp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
           vRockWPos = rwp.xyz;
           vRockWNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uCliffAlbedo;
           uniform vec3 uGrassTint;
           varying vec3 vRockWPos;
           varying vec3 vRockWNorm;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec3 rbw = pow(abs(normalize(vRockWNorm)), vec3(4.0));
           rbw /= (rbw.x + rbw.y + rbw.z + 1e-5);
           vec3 triCol = texture2D(uCliffAlbedo, vRockWPos.zy * 0.16).rgb * rbw.x +
                         texture2D(uCliffAlbedo, vRockWPos.xz * 0.16).rgb * rbw.y +
                         texture2D(uCliffAlbedo, vRockWPos.xy * 0.16).rgb * rbw.z;
           float moss = smoothstep(0.62, 0.9, vRockWNorm.y);
           diffuseColor.rgb = mix(triCol * 0.85, uGrassTint, moss * 0.58);`,
        );
    };
  }

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const placements = [];
  for (let i = 0; i < 36; i++) {
    const x = -22 + (i % 9) * 5.5 + (rand() - 0.5) * 2.2;
    const z = 4 + Math.floor(i / 9) * 4.4 + (rand() - 0.5) * 2.0;
    const y = hillHeight(x, z) - (isUltra ? 1.65 : 1.1);
    placements.push({
      x,
      y,
      z,
      rx: (rand() - 0.5) * 0.28,
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.28,
      sx: isUltra ? 2.7 + rand() * 2.3 : 2.2 + rand() * 2.1,
      sy: isUltra ? 1.6 + rand() * 1.9 : 1.8 + rand() * 2.2,
      sz: isUltra ? 2.5 + rand() * 2.2 : 2.1 + rand() * 2.0,
      variant: i % gltfs.length,
    });
  }

  const dummy = new THREE.Object3D();
  for (let v = 0; v < gltfs.length; v++) {
    let geo = null;
    gltfs[v].scene.traverse((c) => {
      if (c.isMesh && !geo) geo = c.geometry;
    });
    if (!geo) continue;
    const list = placements.filter((p) => p.variant === v);
    const im = new THREE.InstancedMesh(geo, cliffMat, list.length);
    im.castShadow = true;
    im.receiveShadow = true;
    list.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  }

  return {
    group,
    cameraPreset: {
      position: new THREE.Vector3(24, 15, 29),
      target: new THREE.Vector3(0, 6, 8),
    },
    notes: isUltra
      ? 'PC Ultra: 3 Voronoi-cleaved granite GLBs with crease-split normals, world-triplanar rock + moss shelves, & eroded 1K detail normal/cavity terrain.'
      : 'Legacy: Repeated smooth icosphere clay blobs (cliff_outcrop.glb) on 64x64 smoothly shaded hill.',
    setAtmosphere() {},
    update() {},
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
