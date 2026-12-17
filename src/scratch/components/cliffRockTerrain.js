import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLSL_HEX_TILE_HELPERS, loadUltraTexture } from '../../ultra/materials.js';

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
      shader.uniforms.uCliffRough = { value: cliffRough };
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
           uniform sampler2D uCliffNormal;
           uniform sampler2D uCliffRough;
           uniform sampler2D uDetailNormal;
           uniform sampler2D uCavityMap;
           varying vec3 vTerrWPos;
           varying vec3 vTerrWNorm;
           varying vec2 vMacroUv;
           ${GLSL_HEX_TILE_HELPERS}

           vec3 triplanarColorHex(sampler2D tex, vec3 wp, vec3 bw, float sc) {
             return sampleHexDetiled(tex, wp.zy * sc).rgb * bw.x +
                    sampleHexDetiled(tex, wp.xz * sc).rgb * bw.y +
                    sampleHexDetiled(tex, wp.xy * sc).rgb * bw.z;
           }

           float triplanarFloat(sampler2D tex, vec3 wp, vec3 bw, float sc) {
             return texture2D(tex, wp.zy * sc).g * bw.x +
                    texture2D(tex, wp.xz * sc).g * bw.y +
                    texture2D(tex, wp.xy * sc).g * bw.z;
           }

           vec3 triplanarWorldNormal(sampler2D nmap, vec3 wp, vec3 wn, vec3 bw, float sc) {
             vec3 tx = texture2D(nmap, wp.zy * sc).xyz * 2.0 - 1.0;
             vec3 ty = texture2D(nmap, wp.xz * sc).xyz * 2.0 - 1.0;
             vec3 tz = texture2D(nmap, wp.xy * sc).xyz * 2.0 - 1.0;
             vec3 nx = vec3(0.0, tx.y, tx.x * sign(wn.x + 1e-5)) + vec3(wn.x, 0.0, 0.0);
             vec3 ny = vec3(ty.x, 0.0, ty.y * sign(wn.y + 1e-5)) + vec3(0.0, wn.y, 0.0);
             vec3 nz = vec3(tz.x * sign(wn.z + 1e-5), tz.y, 0.0) + vec3(0.0, 0.0, wn.z);
             return normalize(nx * bw.x + ny * bw.y + nz * bw.z);
           }`,
        )
        .replace(
          '#include <map_fragment>',
          `vec3 tNorm = normalize(vTerrWNorm);
           vec3 bw = pow(abs(tNorm), vec3(5.0));
           bw /= (bw.x + bw.y + bw.z + 1e-5);
           #ifdef USE_MAP
             diffuseColor *= sampleHexDetiled(map, vTerrWPos.xz * 0.12);
           #endif
           vec3 rawCliff = triplanarColorHex(uCliffAlbedo, vTerrWPos, bw, 0.11);
           float lumC = dot(rawCliff, vec3(0.299, 0.587, 0.114));
           vec3 granite = mix(rawCliff, vec3(lumC) * vec3(0.92, 0.96, 1.02), 0.66) * 0.86;
           float steep = smoothstep(0.86, 0.54, tNorm.y);
           diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.74, 0.84, 0.54), granite, steep * 0.92);
           float cav = texture2D(uCavityMap, vMacroUv * 0.35 + 0.35).r;
           diffuseColor.rgb *= mix(0.65, 1.06, cav);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           vec3 tnW = normalize(vTerrWNorm);
           vec3 bwN = pow(abs(tnW), vec3(5.0));
           bwN /= (bwN.x + bwN.y + bwN.z + 1e-5);
           float steepN = smoothstep(0.86, 0.54, tnW.y);
           vec3 triWorldN = triplanarWorldNormal(uCliffNormal, vTerrWPos, tnW, bwN, 0.11);
           vec3 triViewN = normalize((viewMatrix * vec4(triWorldN, 0.0)).xyz);
           vec3 detailN = texture2D(uDetailNormal, vTerrWPos.xz * 0.22).xyz * 2.0 - 1.0;
           vec3 flatViewN = normalize(normal + vec3(detailN.x, 0.0, detailN.y) * 0.26);
           normal = normalize(mix(flatViewN, triViewN, steepN * 0.84));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             roughnessFactor *= sampleHexDetiled(roughnessMap, vTerrWPos.xz * 0.12).g;
           #endif
           vec3 bwR = pow(abs(normalize(vTerrWNorm)), vec3(5.0));
           bwR /= (bwR.x + bwR.y + bwR.z + 1e-5);
           float triRough = triplanarFloat(uCliffRough, vTerrWPos, bwR, 0.11);
           float steepR = smoothstep(0.86, 0.54, normalize(vTerrWNorm).y);
           roughnessFactor = mix(roughnessFactor, triRough * 0.94, steepR * 0.88);`,
        );
    };
    terrMat.customProgramCacheKey = () => 'scratch_terr_triplanar_ultra_v2';
  }

  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  terrMesh.castShadow = false;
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
    // Hex-detiled triplanar cool Scottish granite (color, normal & roughness) + moss shelves
    cliffMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCliffAlbedo = { value: cliffAlbedo };
      shader.uniforms.uCliffNormal = { value: cliffNormal };
      shader.uniforms.uCliffRough = { value: cliffRough };
      shader.uniforms.uGrassTint = { value: new THREE.Color('#42522d') };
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
           uniform sampler2D uCliffNormal;
           uniform sampler2D uCliffRough;
           uniform vec3 uGrassTint;
           varying vec3 vRockWPos;
           varying vec3 vRockWNorm;
           ${GLSL_HEX_TILE_HELPERS}`,
        )
        .replace(
          '#include <map_fragment>',
          `vec3 rNorm = normalize(vRockWNorm);
           vec3 rbw = pow(abs(rNorm), vec3(4.0));
           rbw /= (rbw.x + rbw.y + rbw.z + 1e-5);
           vec3 triCol = sampleHexDetiled(uCliffAlbedo, vRockWPos.zy * 0.13).rgb * rbw.x +
                         sampleHexDetiled(uCliffAlbedo, vRockWPos.xz * 0.13).rgb * rbw.y +
                         sampleHexDetiled(uCliffAlbedo, vRockWPos.xy * 0.13).rgb * rbw.z;
           float lumR = dot(triCol, vec3(0.299, 0.587, 0.114));
           vec3 graniteCol = mix(triCol, vec3(lumR) * vec3(0.92, 0.96, 1.02), 0.68) * 0.86;
           float moss = smoothstep(0.60, 0.88, rNorm.y);
           diffuseColor.rgb = mix(graniteCol, uGrassTint, moss * 0.62);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           vec3 rn = normalize(vRockWNorm);
           vec3 rbwN = pow(abs(rn), vec3(4.0));
           rbwN /= (rbwN.x + rbwN.y + rbwN.z + 1e-5);
           vec3 tx = texture2D(uCliffNormal, vRockWPos.zy * 0.13).xyz * 2.0 - 1.0;
           vec3 ty = texture2D(uCliffNormal, vRockWPos.xz * 0.13).xyz * 2.0 - 1.0;
           vec3 tz = texture2D(uCliffNormal, vRockWPos.xy * 0.13).xyz * 2.0 - 1.0;
           vec3 triWN = normalize((vec3(0.0, tx.y, tx.x * sign(rn.x + 1e-5)) + vec3(rn.x, 0.0, 0.0)) * rbwN.x +
                                  (vec3(ty.x, 0.0, ty.y * sign(rn.y + 1e-5)) + vec3(0.0, rn.y, 0.0)) * rbwN.y +
                                  (vec3(tz.x * sign(rn.z + 1e-5), tz.y, 0.0) + vec3(0.0, 0.0, rn.z)) * rbwN.z);
           normal = normalize(mix(normal, normalize((viewMatrix * vec4(triWN, 0.0)).xyz), 0.82));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           vec3 rbwR = pow(abs(normalize(vRockWNorm)), vec3(4.0));
           rbwR /= (rbwR.x + rbwR.y + rbwR.z + 1e-5);
           float trR = texture2D(uCliffRough, vRockWPos.zy * 0.13).g * rbwR.x +
                       texture2D(uCliffRough, vRockWPos.xz * 0.13).g * rbwR.y +
                       texture2D(uCliffRough, vRockWPos.xy * 0.13).g * rbwR.z;
           roughnessFactor = clamp(trR * 0.94, 0.48, 0.98);`,
        );
    };
    cliffMat.customProgramCacheKey = () => 'scratch_cliff_granite_triplanar_v2';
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
    const slopeZ = (hillHeight(x, z + 1.5) - hillHeight(x, z - 1.5)) / 3.0;
    const y = hillHeight(x, z) - (isUltra ? 2.85 : 1.1);
    placements.push({
      x,
      y,
      z,
      rx: THREE.MathUtils.clamp(slopeZ * 0.42 + (rand() - 0.5) * 0.14, -0.48, 0.48),
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.18,
      sx: isUltra ? 3.8 + rand() * 2.8 : 2.2 + rand() * 2.1,
      sy: isUltra ? 1.9 + rand() * 1.4 : 1.8 + rand() * 2.2,
      sz: isUltra ? 3.6 + rand() * 2.7 : 2.1 + rand() * 2.0,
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
      ? 'PC Ultra: Hex-detiled triplanar granite cliffs (albedo+normal+roughness), 58%-sunk flared buttresses & 1K detail normal/cavity terrain.'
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
