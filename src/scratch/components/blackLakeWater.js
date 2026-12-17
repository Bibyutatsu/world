import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { createWaterMaterial } from '../../scenes/hogwarts/shaders.js';
import { loadUltraTexture } from '../../ultra/materials.js';

export async function createBlackLakeWaterComponent({ mode, atmoKey, atmoCfg }) {
  const group = new THREE.Group();
  const isUltra = mode === 'ultra';
  const loader = new THREE.TextureLoader();

  const [stoneAlbedo, stoneNormal, slateAlbedo, cliffAlbedo, cliffNormal] = await Promise.all([
    loadUltraTexture(loader, './textures/stone_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadUltraTexture(loader, './textures/stone_normal.jpg', { repeatX: 2, repeatY: 2 }),
    loadUltraTexture(loader, './textures/slate_albedo.jpg', { srgb: true, repeatX: 2, repeatY: 2 }),
    loadUltraTexture(loader, './textures/cliff_albedo.jpg', { srgb: true, repeatX: 4, repeatY: 4 }),
    loadUltraTexture(loader, './textures/cliff_normal.jpg', { repeatX: 4, repeatY: 4 }),
  ]);

  // Shoreline basin + Boathouse + Turret + Shoreline granite crags
  const shoreGeo = new THREE.PlaneGeometry(80, 80, 96, 96);
  shoreGeo.rotateX(-Math.PI / 2);
  const sPos = shoreGeo.attributes.position;
  const shoreY = (x, z) => {
    const bank = Math.max(-4.5, (-z - 2.0) * 0.38 + Math.sin(x * 0.14) * 1.15);
    return bank + Math.sin(x * 0.45) * Math.cos(z * 0.45) * 0.22;
  };
  for (let i = 0; i < sPos.count; i++) {
    sPos.setY(i, shoreY(sPos.getX(i), sPos.getZ(i)));
  }
  shoreGeo.computeVertexNormals();
  const shoreMat = new THREE.MeshStandardMaterial({
    map: cliffAlbedo,
    normalMap: cliffNormal,
    color: new THREE.Color('#8e8982'),
    roughness: 0.9,
  });
  const shore = new THREE.Mesh(shoreGeo, shoreMat);
  shore.receiveShadow = true;
  group.add(shore);

  // Boathouse & beacon turret on the bank (reflection targets)
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneAlbedo, normalMap: stoneNormal, roughness: 0.88 });
  const slateMat = new THREE.MeshStandardMaterial({ map: slateAlbedo, roughness: 0.68, metalness: 0.06 });
  const bh = new THREE.Mesh(new THREE.BoxGeometry(6.5, 4.4, 8.0), stoneMat);
  bh.position.set(-4, 2.0, -5.5);
  bh.castShadow = true;
  bh.receiveShadow = true;
  const bhRoof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 3.8, 4), slateMat);
  bhRoof.position.set(-4, 6.1, -5.5);
  bhRoof.rotation.y = Math.PI / 4;
  bhRoof.castShadow = true;
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 14, 28), stoneMat);
  turret.position.set(8.5, 6.5, -9.5);
  turret.castShadow = true;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.1, 6.2, 28), slateMat);
  spire.position.set(8.5, 16.5, -9.5);
  spire.castShadow = true;
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 0.85) }),
  );
  lantern.position.set(-4, 2.4, -1.3);
  group.add(bh, bhRoof, turret, spire, lantern);

  if (isUltra) {
    const gltfLoader = new GLTFLoader();
    const rockGltf = await gltfLoader.loadAsync('./models/ultra/cliff_granite_0.glb');
    let rockGeo = null;
    rockGltf.scene.traverse((c) => {
      if (c.isMesh && !rockGeo) rockGeo = c.geometry;
    });
    if (rockGeo) {
      const rockMat = new THREE.MeshStandardMaterial({
        map: cliffAlbedo,
        normalMap: cliffNormal,
        normalScale: new THREE.Vector2(1.6, 1.6),
        roughness: 0.9,
      });
      const crags = [
        [-11.5, -0.4, -3.5, 2.2, 1.8, 2.0, 0.4],
        [3.2, -0.2, -2.5, 1.7, 1.4, 1.6, 1.8],
        [14.5, 0.1, -4.0, 2.5, 2.1, 2.2, 2.7],
      ];
      for (const [rx, ry, rz, sx, sy, sz, rotY] of crags) {
        const m = new THREE.Mesh(rockGeo, rockMat);
        m.position.set(rx, ry, rz);
        m.rotation.y = rotY;
        m.scale.set(sx, sy, sz);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
    }
  }

  let reflector = null;
  let waterMat = null;
  let waterMesh = null;

  if (isUltra) {
    // Keep waterGeo & reflector in IDENTICAL local XY space (rotated -90 deg X on the Mesh)
    // and NEVER add reflector to scene graph so Reflector's internal scope.visible=true cannot poke through wave troughs.
    const waterGeo = new THREE.PlaneGeometry(80, 80, 96, 96);
    const wPos = waterGeo.attributes.position;
    const aGroundY = new Float32Array(wPos.count);
    for (let i = 0; i < wPos.count; i++) {
      const lx = wPos.getX(i);
      const ly = wPos.getY(i);
      // Rotating -90 deg around X maps local (x, y, 0) -> world (x, 0, -y)
      aGroundY[i] = shoreY(lx, -ly);
    }
    waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(aGroundY, 1));

    reflector = new Reflector(new THREE.PlaneGeometry(80, 80), {
      clipBias: 0.003,
      textureWidth: Math.floor(window.innerWidth * 0.5),
      textureHeight: Math.floor(window.innerHeight * 0.5),
      color: 0xffffff,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = 0.0;
    reflector.updateMatrixWorld(true);

    waterMat = new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uReflectTex: { value: reflector.getRenderTarget().texture },
        uTextureMatrix: { value: reflector.material.uniforms.textureMatrix.value },
        uSunDir: { value: atmoCfg.sunDir.clone() },
        uSunColor: { value: atmoCfg.sunColor.clone() },
        uDeepColor: { value: atmoCfg.waterDeep.clone() },
        uShallowColor: { value: atmoCfg.waterShallow.clone() },
      },
      vertexShader: /* glsl */ `
        attribute float aGroundY;
        uniform float uTime;
        uniform mat4 uTextureMatrix;
        varying float vDepth;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;

        void main() {
          vec3 p = position;
          float depth = max(0.0, 0.0 - aGroundY);
          float damp = smoothstep(0.0, 1.8, depth);
          // Displace along local +Z (which becomes world +Y after -90 deg X rotation)
          p.z += (sin(p.x * 0.7 + uTime * 1.3) * 0.045 + cos(p.y * 0.9 - uTime * 1.05) * 0.035) * damp;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vDepth = depth;
          vReflectUv = uTextureMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uReflectTex;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        varying float vDepth;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;

        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x),
                     mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float n1 = vNoise(p * 1.35 + vec2(uTime * 0.35, -uTime * 0.25));
          float n2 = vNoise(p * 3.8 - vec2(uTime * 0.42, uTime * 0.31));
          float n3 = vNoise(p * 9.5 + vec2(uTime * 0.65, uTime * 0.18));
          float eps = 0.08;
          float nx = (vNoise((p + vec2(eps, 0.0)) * 1.35 + vec2(uTime * 0.35, -uTime * 0.25)) - n1) * 0.48 +
                     (vNoise((p + vec2(eps, 0.0)) * 3.8 - vec2(uTime * 0.42, uTime * 0.31)) - n2) * 0.32 +
                     (vNoise((p + vec2(eps, 0.0)) * 9.5 + vec2(uTime * 0.65, uTime * 0.18)) - n3) * 0.18;
          float nz = (vNoise((p + vec2(0.0, eps)) * 1.35 + vec2(uTime * 0.35, -uTime * 0.25)) - n1) * 0.48 +
                     (vNoise((p + vec2(0.0, eps)) * 3.8 - vec2(uTime * 0.42, uTime * 0.31)) - n2) * 0.32 +
                     (vNoise((p + vec2(0.0, eps)) * 9.5 + vec2(uTime * 0.65, uTime * 0.18)) - n3) * 0.18;
          vec3 N = normalize(vec3(-nx * 1.5, 1.0, -nz * 1.5));
          vec3 V = normalize(cameraPosition - vWorldPos);

          vec4 projUv = vReflectUv;
          projUv.xy += N.xz * projUv.w * 0.08;
          vec3 refl = texture2DProj(uReflectTex, projUv).rgb;

          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 3.8);
          float beer = 1.0 - exp(-vDepth * 0.68);
          vec3 bedTint = vec3(0.18, 0.19, 0.16);
          vec3 waterBody = mix(mix(bedTint, uShallowColor, 0.65), uDeepColor, beer);

          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 220.0) * 2.2;

          float shoreDist = vDepth;
          float foamBand = (1.0 - smoothstep(0.02, 0.42, shoreDist)) * (0.45 + 0.55 * n2);
          float rippleFoam = smoothstep(0.54, 0.78, sin(shoreDist * 14.0 - uTime * 2.4 + n1 * 4.0) * 0.5 + 0.5) *
                             (1.0 - smoothstep(0.05, 0.95, shoreDist)) * 0.35;
          float foam = clamp(foamBand + rippleFoam, 0.0, 1.0);

          vec3 col = mix(waterBody, refl, clamp(fresnel * 1.05, 0.14, 0.92)) + uSunColor * spec;
          col = mix(col, vec3(0.84, 0.89, 0.92), foam * 0.58);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.onBeforeRender = (renderer, scene, camera) => {
      if (!reflector) return;
      waterMesh.visible = false;
      reflector.onBeforeRender(renderer, scene, camera);
      waterMesh.visible = true;
    };
    group.add(waterMesh);
  } else {
    const waterGeo = new THREE.PlaneGeometry(80, 80, 96, 96);
    waterGeo.rotateX(-Math.PI / 2);
    const wPos = waterGeo.attributes.position;
    const aGroundY = new Float32Array(wPos.count);
    for (let i = 0; i < wPos.count; i++) {
      aGroundY[i] = shoreY(wPos.getX(i), wPos.getZ(i));
    }
    waterGeo.setAttribute('aGroundY', new THREE.BufferAttribute(aGroundY, 1));
    waterMat = createWaterMaterial('ultra', atmoKey);
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    group.add(waterMesh);
  }

  return {
    group,
    cameraPreset: {
      position: new THREE.Vector3(-12, 8.5, 22),
      target: new THREE.Vector3(2, 3.0, -4),
    },
    notes: isUltra
      ? 'PC Ultra: Real-time half-res planar Reflector mirroring boathouse, turret, granite cliffs & sky + capillary wave normals + Beer-Lambert depth absorption.'
      : 'Legacy: Analytic gradient sky reflection (does not reflect castle/cliffs) + sine waves.',
    setAtmosphere(cfg, key) {
      if (isUltra && waterMat.uniforms) {
        waterMat.uniforms.uSunDir.value.copy(cfg.sunDir);
        waterMat.uniforms.uSunColor.value.copy(cfg.sunColor);
        waterMat.uniforms.uDeepColor.value.copy(cfg.waterDeep);
        waterMat.uniforms.uShallowColor.value.copy(cfg.waterShallow);
      } else if (waterMat.uniforms?.uSkyZenith) {
        waterMat.uniforms.uSkyZenith.value.copy(cfg.zenith);
        waterMat.uniforms.uSkyHorizon.value.copy(cfg.horizon);
        waterMat.uniforms.uSunDir.value.copy(cfg.sunDir);
        waterMat.uniforms.uSunColor.value.copy(cfg.sunColor);
        waterMat.uniforms.uDeepColor.value.copy(cfg.waterDeep);
        waterMat.uniforms.uShallowColor.value.copy(cfg.waterShallow);
      }
      void key;
    },
    update(_dt, elapsed) {
      if (waterMat?.uniforms?.uTime) {
        waterMat.uniforms.uTime.value = elapsed;
      }
    },
    dispose() {
      if (reflector) reflector.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
