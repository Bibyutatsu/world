import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLSL_HEX_TILE_HELPERS } from '../../ultra/materials.js';

/**
 * Loads the Highland heightmap (1024x1024 eroded DEM on PC Ultra & Laptop Ultra, 512x512 on Mobile),
 * injects anti-tiled terrain + triplanar (albedo & normal) cool Scottish granite cliffs,
 * and embeds fractured granite cliff buttresses deep into steep slopes.
 */
export async function loadHogwartsTerrain(textures, tier) {
  const isUltra = tier?.id === 'pcUltra';
  const isLaptop = tier?.id === 'laptop';
  const useUltraDem = isUltra || isLaptop;
  const [metaRes, binRes] = await Promise.all([
    fetch('./data/terrain.json'),
    fetch(useUltraDem ? './data/ultra/hogwarts_terrain_heights_ultra.bin' : './data/terrain_heights.bin'),
  ]);
  const meta = await metaRes.json();
  const buffer = await binRes.arrayBuffer();
  const heights = new Float32Array(buffer);

  const res = Math.round(Math.sqrt(heights.length));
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

  // Eroded 1024x1024 DEM + baked normal map lets Laptop Ultra drop vertex grid to 383x383 (-44% tris) with sharper peaks
  const meshSegs = isUltra ? 575 : isLaptop ? 383 : 319;
  const geo = new THREE.PlaneGeometry(worldSize, worldSize, meshSegs, meshSegs);
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const pz = posAttr.getZ(i);
    posAttr.setY(i, sampleHeight(px, pz));
  }
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);

  const cDeepShore = new THREE.Color('#2d3133');
  const cGrass = new THREE.Color('#5a6d3f');
  const cOlive = new THREE.Color('#6c6844');
  const cHeather = new THREE.Color('#5c4a4e');
  const cRock = new THREE.Color('#5c6166');
  const cHighRock = new THREE.Color('#6e7378');
  const cSnow = new THREE.Color('#e4ecf4');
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
      temp.lerp(new THREE.Color('#7b6c54'), 0.78);
    }

    // Steep cliff granite rock faces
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
    normalMap: useUltraDem && textures.ultraTerrNormal ? textures.ultraTerrNormal : textures.terrainNormal,
    normalScale: new THREE.Vector2(isUltra ? 1.85 : isLaptop ? 1.65 : 1.2, isUltra ? 1.85 : isLaptop ? 1.65 : 1.2),
    roughnessMap: textures.terrainRoughness,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });

  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCliffMap = { value: textures.cliffAlbedo };
    shader.uniforms.uCliffNormal = { value: textures.cliffNormal };
    shader.uniforms.uCliffRough = { value: textures.cliffRoughness };
    shader.uniforms.uDetailNormal = { value: textures.terrainNormal };
    shader.uniforms.uCavityMap = { value: useUltraDem ? textures.ultraTerrCavity : null };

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

    if (isUltra) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uCliffMap;
           uniform sampler2D uCliffNormal;
           uniform sampler2D uCliffRough;
           uniform sampler2D uDetailNormal;
           uniform sampler2D uCavityMap;
           varying vec3 vTerrPos;
           varying vec3 vTerrNorm;
           varying vec2 vMacroUv;
           ${GLSL_HEX_TILE_HELPERS}

           vec3 sampleTriplanarColorHex(sampler2D tex, vec3 wp, vec3 bw, float sc) {
             return sampleHexDetiled(tex, wp.zy * sc).rgb * bw.x +
                    sampleHexDetiled(tex, wp.xz * sc).rgb * bw.y +
                    sampleHexDetiled(tex, wp.xy * sc).rgb * bw.z;
           }

           float sampleTriplanarFloat(sampler2D tex, vec3 wp, vec3 bw, float sc) {
             return texture2D(tex, wp.zy * sc).g * bw.x +
                    texture2D(tex, wp.xz * sc).g * bw.y +
                    texture2D(tex, wp.xy * sc).g * bw.z;
           }

           // Whiteout triplanar world-space normal reconstruction
           vec3 sampleTriplanarWorldNormal(sampler2D nmap, vec3 wp, vec3 wn, vec3 bw, float sc) {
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
          `vec3 tNormN = normalize(vTerrNorm);
           vec3 blendW = pow(abs(tNormN), vec3(5.0));
           blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
           float steep = smoothstep(0.84, 0.52, tNormN.y);
           float highRock = smoothstep(56.0, 96.0, vTerrPos.y) * smoothstep(0.88, 0.65, tNormN.y);
           float rockBlend = clamp(max(steep, highRock * 0.72), 0.0, 1.0);

           // Hex-detiled flat grass/soil albedo (no 34x34 repeating squares)
           #ifdef USE_MAP
             vec4 grassTex = sampleHexDetiled(map, vTerrPos.xz * 0.065);
             diffuseColor *= grassTex;
           #endif

           // Hex-detiled triplanar cliff albedo color-graded to cool Scottish granite
           vec3 rawCliff = sampleTriplanarColorHex(uCliffMap, vTerrPos, blendW, 0.065);
           float lumC = dot(rawCliff, vec3(0.299, 0.587, 0.114));
           vec3 graniteCol = mix(rawCliff, vec3(lumC) * vec3(0.92, 0.96, 1.02), 0.66) * 0.86;
           diffuseColor.rgb = mix(diffuseColor.rgb, graniteCol, rockBlend * 0.9);

           // Eroded cavity AO + damp shoreline darkening
           float cav = texture2D(uCavityMap, vMacroUv).r;
           diffuseColor.rgb *= mix(0.66, 1.05, cav);
           float wet = 1.0 - smoothstep(0.0, 1.5, vTerrPos.y);
           diffuseColor.rgb *= mix(1.0, 0.52, wet);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           // Add close-range grass micro-detail normal on flat slopes + triplanar rock normal on steep cliffs (zero stretching!)
           vec3 tW = normalize(vTerrNorm);
           vec3 bwN = pow(abs(tW), vec3(5.0));
           bwN /= (bwN.x + bwN.y + bwN.z + 1e-5);
           float steepN = smoothstep(0.84, 0.52, tW.y);
           vec3 triWorldN = sampleTriplanarWorldNormal(uCliffNormal, vTerrPos, tW, bwN, 0.075);
           vec3 triViewN = normalize((viewMatrix * vec4(triWorldN, 0.0)).xyz);
           vec3 grassDetailN = texture2D(uDetailNormal, vTerrPos.xz * 0.14).xyz * 2.0 - 1.0;
           vec3 flatViewN = normalize(normal + vec3(grassDetailN.x, 0.0, grassDetailN.y) * 0.25);
           normal = normalize(mix(flatViewN, triViewN, steepN * 0.82));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             roughnessFactor *= sampleHexDetiled(roughnessMap, vTerrPos.xz * 0.065).g;
           #endif
           vec3 bwR = pow(abs(normalize(vTerrNorm)), vec3(5.0));
           bwR /= (bwR.x + bwR.y + bwR.z + 1e-5);
           float triRough = sampleTriplanarFloat(uCliffRough, vTerrPos, bwR, 0.065);
           float steepR = smoothstep(0.84, 0.52, normalize(vTerrNorm).y);
           float wetR = 1.0 - smoothstep(0.0, 1.4, vTerrPos.y);
           roughnessFactor = mix(roughnessFactor, triRough * 0.94, steepR * 0.88);
           roughnessFactor = mix(roughnessFactor, 0.34, wetR * 0.72);`,
        );
    } else if (isLaptop) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uCliffMap;
           uniform sampler2D uCliffNormal;
           uniform sampler2D uDetailNormal;
           uniform sampler2D uCavityMap;
           varying vec3 vTerrPos;
           varying vec3 vTerrNorm;
           varying vec2 vMacroUv;

           float lHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
           float lNoise(vec2 p) {
             vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
             return mix(mix(lHash(i), lHash(i + vec2(1,0)), f.x), mix(lHash(i + vec2(0,1)), lHash(i + vec2(1,1)), f.x), f.y);
           }

           // Single-pass Whiteout triplanar normal (zero cliff normal stretching at 1/3 PC Ultra texture cost)
           vec3 sampleTriplanarWorldNormalFast(sampler2D nmap, vec3 wp, vec3 wn, vec3 bw, float sc) {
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
          `vec3 tNormN = normalize(vTerrNorm);
           vec3 blendW = pow(abs(tNormN), vec3(4.5));
           blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
           float steep = smoothstep(0.84, 0.52, tNormN.y);
           float highRock = smoothstep(56.0, 96.0, vTerrPos.y) * smoothstep(0.88, 0.65, tNormN.y);
           float rockBlend = clamp(max(steep, highRock * 0.72), 0.0, 1.0);

           // Fast 2-tap rotated stochastic anti-tiling breaks up 34x34 grass grid without hex overhead
           #ifdef USE_MAP
             vec2 rotUv = mat2(0.8, 0.6, -0.6, 0.8) * (vTerrPos.xz * 0.048) + vec2(0.37, 0.71);
             float tileMask = smoothstep(0.28, 0.72, lNoise(vTerrPos.xz * 0.07));
             vec4 grassTex = mix(texture2D(map, vTerrPos.xz * 0.065), texture2D(map, rotUv), tileMask);
             diffuseColor *= grassTex;
           #endif

           vec3 rawCliff = texture2D(uCliffMap, vTerrPos.zy * 0.065).rgb * blendW.x +
                           texture2D(uCliffMap, vTerrPos.xz * 0.065).rgb * blendW.y +
                           texture2D(uCliffMap, vTerrPos.xy * 0.065).rgb * blendW.z;
           float lumC = dot(rawCliff, vec3(0.299, 0.587, 0.114));
           vec3 graniteCol = mix(rawCliff, vec3(lumC) * vec3(0.92, 0.96, 1.02), 0.66) * 0.86;
           diffuseColor.rgb = mix(diffuseColor.rgb, graniteCol, rockBlend * 0.9);

           float cav = texture2D(uCavityMap, vMacroUv).r;
           diffuseColor.rgb *= mix(0.68, 1.05, cav);
           float wet = 1.0 - smoothstep(0.0, 1.5, vTerrPos.y);
           diffuseColor.rgb *= mix(1.0, 0.52, wet);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           vec3 tW = normalize(vTerrNorm);
           vec3 bwN = pow(abs(tW), vec3(4.5));
           bwN /= (bwN.x + bwN.y + bwN.z + 1e-5);
           float steepN = smoothstep(0.84, 0.52, tW.y);
           vec3 triWorldN = sampleTriplanarWorldNormalFast(uCliffNormal, vTerrPos, tW, bwN, 0.075);
           vec3 triViewN = normalize((viewMatrix * vec4(triWorldN, 0.0)).xyz);
           normal = normalize(mix(normal, triViewN, steepN * 0.82));`,
        );
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uCliffMap;
           varying vec3 vTerrPos;
           varying vec3 vTerrNorm;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec3 blendW = abs(normalize(vTerrNorm));
           blendW = pow(blendW, vec3(4.0));
           blendW /= (blendW.x + blendW.y + blendW.z + 1e-5);
           vec2 uvX = vTerrPos.zy * 0.075;
           vec2 uvY = vTerrPos.xz * 0.075;
           vec2 uvZ = vTerrPos.xy * 0.075;
           vec3 rawCliff = texture2D(uCliffMap, uvX).rgb * blendW.x +
                           texture2D(uCliffMap, uvY).rgb * blendW.y +
                           texture2D(uCliffMap, uvZ).rgb * blendW.z;
           float lumC = dot(rawCliff, vec3(0.299, 0.587, 0.114));
           vec3 cliffSample = mix(rawCliff, vec3(lumC) * vec3(0.92, 0.96, 1.02), 0.58) * 0.95;
           float steep = smoothstep(0.84, 0.56, vTerrNorm.y);
           float detail = 0.85 + 0.3 * sin(vTerrPos.x * 0.45) * cos(vTerrPos.z * 0.45);
           diffuseColor.rgb = mix(diffuseColor.rgb * detail, cliffSample, steep * 0.88);
           float wet = 1.0 - smoothstep(0.0, 1.4, vTerrPos.y);
           diffuseColor.rgb *= mix(1.0, 0.55, wet);`,
        );
    }
  };
  terrainMat.customProgramCacheKey = () =>
    `hogwarts_terrain_triplanar_${isUltra ? 'ultra_v2' : isLaptop ? 'laptop_v3' : 'std_v2'}`;

  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // Load fractured granite buttresses (PC Ultra & Laptop Ultra) or legacy cliff_outcrop.glb (Mobile)
  const gltfLoader = new GLTFLoader();
  const cliffUrls = useUltraDem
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
      normalScale: new THREE.Vector2(useUltraDem ? 1.75 : 1.3, useUltraDem ? 1.75 : 1.3),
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
             varying vec3 vRockWNorm;
             ${GLSL_HEX_TILE_HELPERS}`,
          )
          .replace(
            '#include <map_fragment>',
            `vec3 rbw = pow(abs(normalize(vRockWNorm)), vec3(4.0));
             rbw /= (rbw.x + rbw.y + rbw.z + 1e-5);
             vec3 rawTri = sampleHexDetiled(uCliffAlbedo, vRockWPos.zy * 0.1).rgb * rbw.x +
                           sampleHexDetiled(uCliffAlbedo, vRockWPos.xz * 0.1).rgb * rbw.y +
                           sampleHexDetiled(uCliffAlbedo, vRockWPos.xy * 0.1).rgb * rbw.z;
             // Cool Scottish slate-granite grade matching terrain cliffs seamlessly
             float lumR = dot(rawTri, vec3(0.299, 0.587, 0.114));
             vec3 granite = mix(rawTri, vec3(lumR) * vec3(0.92, 0.96, 1.02), 0.68) * 0.85;
             float moss = smoothstep(0.62, 0.88, vRockWNorm.y) * smoothstep(2.0, 9.0, vRockWPos.y);
             diffuseColor.rgb = mix(granite, uMossColor, moss * 0.56);
             float wetRock = 1.0 - smoothstep(0.0, 1.5, vRockWPos.y);
             diffuseColor.rgb *= mix(1.0, 0.52, wetRock);`,
          );
      };
      cliffRockMat.customProgramCacheKey = () => 'hogwarts_cliff_triplanar_ultra_v2';
    } else if (isLaptop) {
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
            `vec3 rbw = pow(abs(normalize(vRockWNorm)), vec3(4.0));
             rbw /= (rbw.x + rbw.y + rbw.z + 1e-5);
             vec3 rawTri = texture2D(uCliffAlbedo, vRockWPos.zy * 0.1).rgb * rbw.x +
                           texture2D(uCliffAlbedo, vRockWPos.xz * 0.1).rgb * rbw.y +
                           texture2D(uCliffAlbedo, vRockWPos.xy * 0.1).rgb * rbw.z;
             float lumR = dot(rawTri, vec3(0.299, 0.587, 0.114));
             vec3 granite = mix(rawTri, vec3(lumR) * vec3(0.92, 0.96, 1.02), 0.68) * 0.85;
             float moss = smoothstep(0.62, 0.88, vRockWNorm.y) * smoothstep(2.0, 9.0, vRockWPos.y);
             diffuseColor.rgb = mix(granite, uMossColor, moss * 0.56);
             float wetRock = 1.0 - smoothstep(0.0, 1.5, vRockWPos.y);
             diffuseColor.rgb *= mix(1.0, 0.52, wetRock);`,
          );
      };
      cliffRockMat.customProgramCacheKey = () => 'hogwarts_cliff_triplanar_laptop_v3';
    }

    const rockCount = isUltra ? 115 : isLaptop ? 95 : 85;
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

      const dhx = sampleHeight(x + 2, z) - sampleHeight(x - 2, z);
      const dhz = sampleHeight(x, z + 2) - sampleHeight(x, z - 2);
      const dh = Math.abs(dhx) + Math.abs(dhz);
      if (dh < 1.6) continue;

      // Exclude Boathouse & pier and Viaduct water channel
      if (Math.abs(x + 22) < 10 && Math.abs(z - 52) < 16) continue;
      if (Math.abs(x - 8) < 12 && Math.abs(z - 16) < 12) continue;

      // Larger cliff buttress modules sunk deep (55% embedded) & tilted into slope
      const sx = useUltraDem ? 2.6 + rand() * 3.4 : 2.0 + rand() * 3.6;
      const sy = useUltraDem ? 1.8 + rand() * 2.8 : 1.6 + rand() * 3.2;
      const sz = useUltraDem ? 2.5 + rand() * 3.2 : 2.0 + rand() * 3.6;
      const slopeTiltX = useUltraDem ? THREE.MathUtils.clamp(-dhz * 0.08, -0.35, 0.35) : (rand() - 0.5) * 0.4;
      const slopeTiltZ = useUltraDem ? THREE.MathUtils.clamp(dhx * 0.08, -0.35, 0.35) : (rand() - 0.5) * 0.4;

      buckets[placedRocks % rockGeos.length].push({
        x,
        y: y - sy * (useUltraDem ? 0.58 : 0.35),
        z,
        rx: slopeTiltX,
        ry: rand() * Math.PI * 2,
        rz: slopeTiltZ,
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
