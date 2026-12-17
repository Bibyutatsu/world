import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads the 512x512 Highland heightmap, injects triplanar cliff-rock & grass
 * detail blending via onBeforeCompile, and scatters sculpted cliff_outcrop.glb
 * boulders around the castle cliffs and rocky shorelines.
 */
export async function loadHogwartsTerrain(textures, tier) {
  const isUltra = tier?.id === 'pcUltra';
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/terrain.json'),
    fetch('./data/terrain_heights.bin'),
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

  const cDeepShore = new THREE.Color('#34322e');
  const cGrass = new THREE.Color('#6f824b');
  const cOlive = new THREE.Color('#867e52');
  const cHeather = new THREE.Color('#6c5659');
  const cRock = new THREE.Color('#787570');
  const cHighRock = new THREE.Color('#8b898a');
  const cSnow = new THREE.Color('#ecf1f7');
  const temp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);

    const patch1 = 0.5 + 0.5 * Math.sin(x * 0.042 + z * 0.015) * Math.cos(z * 0.05);
    const patch2 = 0.5 + 0.5 * Math.sin(x * 0.09 - z * 0.07);
    temp.copy(cGrass).lerp(cOlive, patch1 * 0.55).lerp(cHeather, patch2 * 0.25);

    // Dirt footpath winding from Clock Tower bridge (86, 26) -> Hagrid's Hut (106, 48)
    const distToPath = Math.abs((x - 86) * 0.72 - (z - 26) * 0.69);
    if (x > 76 && x < 116 && z > 18 && z < 60 && distToPath < 2.1) {
      temp.lerp(new THREE.Color('#8a785d'), 0.78);
    }

    // Steep cliff rock faces
    const rockFactor = THREE.MathUtils.smoothstep(1.0 - ny, 0.1, 0.3);
    temp.lerp(cRock, rockFactor);

    // High mountain ridges & snow-dusted peaks
    const highFactor = THREE.MathUtils.smoothstep(y, 52, 92);
    temp.lerp(cHighRock, highFactor * 0.72);

    const snowFactor =
      THREE.MathUtils.smoothstep(y, 76, 118) * THREE.MathUtils.smoothstep(ny, 0.58, 0.88);
    temp.lerp(cSnow, snowFactor * 0.85);

    // Dark pine-needle forest floor AO under Forbidden Forest slopes
    const inForest = (x > 58 || z < -72) && y > 4.5 && y < 52 && Math.hypot(x + 142, z + 62) > 62;
    if (inForest) {
      temp.multiplyScalar(0.68);
    }

    // Wet shoreline pebbles near Black Lake (y = 0)
    const shoreFactor = 1.0 - THREE.MathUtils.smoothstep(y, -1.2, 2.4);
    temp.lerp(cDeepShore, shoreFactor);

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainAlbedo,
    normalMap: isUltra && textures.ultraTerrNormal ? textures.ultraTerrNormal : textures.terrainNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.85 : 1.2, isUltra ? 1.85 : 1.2),
    roughnessMap: textures.terrainRoughness,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });

  // Triplanar steep-cliff rock texture injection directly into terrain surface
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCliffMap = { value: textures.cliffAlbedo };
    shader.uniforms.uCavityMap = { value: isUltra ? textures.ultraTerrCavity : null };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrPos;
         varying vec3 vTerrNorm;
         varying vec2 vMacroUv;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vTerrPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrNorm = normalize(mat3(modelMatrix) * objectNormal);
         vMacroUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uCliffMap;
         ${isUltra ? 'uniform sampler2D uCavityMap;' : ''}
         varying vec3 vTerrPos;
         varying vec3 vTerrNorm;
         varying vec2 vMacroUv;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // World-space triplanar sampling of real photographic rock face on cliffs
         vec3 blendW = abs(normalize(vTerrNorm));
         blendW = pow(blendW, vec3(4.0));
         blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
         vec2 uvX = vTerrPos.zy * 0.075;
         vec2 uvY = vTerrPos.xz * 0.075;
         vec2 uvZ = vTerrPos.xy * 0.075;
         vec3 cliffSample = texture2D(uCliffMap, uvX).rgb * blendW.x +
                            texture2D(uCliffMap, uvY).rgb * blendW.y +
                            texture2D(uCliffMap, uvZ).rgb * blendW.z;
         float steep = smoothstep(0.84, 0.56, vTerrNorm.y);
         // Micro-detail contrast so grass & rocks never look blurry close up
         float detail = 0.85 + 0.3 * sin(vTerrPos.x * 0.45) * cos(vTerrPos.z * 0.45);
         diffuseColor.rgb = mix(diffuseColor.rgb * detail, cliffSample * 1.15, steep * 0.88);
         ${isUltra ? 'float cav = texture2D(uCavityMap, vMacroUv).r; diffuseColor.rgb *= mix(0.68, 1.06, cav);' : ''}
         // Wet darkening right along shoreline
         float wet = 1.0 - smoothstep(0.0, 1.4, vTerrPos.y);
         diffuseColor.rgb *= mix(1.0, 0.55, wet);`,
      );
  };
  terrainMat.customProgramCacheKey = () => `hogwarts_terrain_triplanar_${isUltra ? 'ultra' : 'std'}`;

  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // Load cliff GLB(s) and place along steep promontory cliffs
  const gltfLoader = new GLTFLoader();
  const cliffUrls = isUltra
    ? ['./models/ultra/cliff_granite_0.glb', './models/ultra/cliff_granite_1.glb', './models/ultra/cliff_granite_2.glb']
    : ['./models/cliff_outcrop.glb'];
  const cliffGltfs = await Promise.all(cliffUrls.map((u) => gltfLoader.loadAsync(u)));
  const rockGeos = cliffGltfs
    .map((g) => {
      let found = null;
      g.scene.traverse((c) => {
        if (c.isMesh && !found) found = c.geometry;
      });
      if (found && !found.attributes.normal) found.computeVertexNormals();
      return found;
    })
    .filter(Boolean);

  if (rockGeos.length > 0) {
    const cliffRockMat = new THREE.MeshStandardMaterial({
      map: textures.cliffAlbedo,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(isUltra ? 1.8 : 1.3, isUltra ? 1.8 : 1.3),
      roughnessMap: textures.cliffRoughness,
      roughness: 0.88,
      metalness: 0.04,
    });

    if (isUltra) {
      cliffRockMat.onBeforeCompile = (shader) => {
        shader.uniforms.uCliffAlbedo = { value: textures.cliffAlbedo };
        shader.uniforms.uMossColor = { value: new THREE.Color('#3b4a26') };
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
             uniform vec3 uMossColor;
             varying vec3 vRockWPos;
             varying vec3 vRockWNorm;`,
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             vec3 rbw = pow(abs(normalize(vRockWNorm)), vec3(4.0));
             rbw /= (rbw.x + rbw.y + rbw.z + 1e-5);
             vec3 triCol = texture2D(uCliffAlbedo, vRockWPos.zy * 0.14).rgb * rbw.x +
                           texture2D(uCliffAlbedo, vRockWPos.xz * 0.14).rgb * rbw.y +
                           texture2D(uCliffAlbedo, vRockWPos.xy * 0.14).rgb * rbw.z;
             float moss = smoothstep(0.64, 0.9, vRockWNorm.y) * smoothstep(2.0, 9.0, vRockWPos.y);
             diffuseColor.rgb = mix(triCol * 0.88, uMossColor, moss * 0.52);`,
          );
      };
      cliffRockMat.customProgramCacheKey = () => 'hogwarts_cliff_triplanar_ultra';
    }

    const rockCount = 135;
    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const buckets = rockGeos.map(() => []);
    let placedRocks = 0;
    let tries = 0;
    while (placedRocks < rockCount && tries < 2500) {
      tries++;
      const x = -65 + rand() * 125;
      const z = -58 + rand() * 125;
      const y = sampleHeight(x, z);
      if (y < 0.4 || y > 22.0) continue;

      const dh =
        Math.abs(sampleHeight(x + 2, z) - sampleHeight(x - 2, z)) +
        Math.abs(sampleHeight(x, z + 2) - sampleHeight(x, z - 2));
      if (dh < 1.6) continue;

      // Exclude Boathouse & pier and Viaduct water channel
      if (Math.abs(x + 22) < 10 && Math.abs(z - 52) < 16) continue;
      if (Math.abs(x - 8) < 12 && Math.abs(z - 16) < 12) continue;

      const sx = 2.0 + rand() * 3.6;
      const sy = 1.6 + rand() * 3.2;
      const sz = 2.0 + rand() * 3.6;
      buckets[placedRocks % rockGeos.length].push({
        x,
        y: y - sy * (isUltra ? 0.46 : 0.35),
        z,
        rx: (rand() - 0.5) * (isUltra ? 0.28 : 0.4),
        ry: rand() * Math.PI * 2,
        rz: (rand() - 0.5) * (isUltra ? 0.28 : 0.4),
        sx,
        sy,
        sz,
      });
      placedRocks++;
    }

    const dummy = new THREE.Object3D();
    for (let gIdx = 0; gIdx < rockGeos.length; gIdx++) {
      const list = buckets[gIdx];
      if (list.length === 0) continue;
      const cliffRocks = new THREE.InstancedMesh(rockGeos[gIdx], cliffRockMat, list.length);
      cliffRocks.castShadow = true;
      cliffRocks.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        cliffRocks.setMatrixAt(i, dummy.matrix);
      }
      cliffRocks.instanceMatrix.needsUpdate = true;
      cliffRocks.matrixAutoUpdate = false;
      cliffRocks.updateMatrix();
      group.add(cliffRocks);
    }
  }
  group.updateMatrix();

  return {
    mesh: group,
    meta,
    sampleHeight,
  };
}
