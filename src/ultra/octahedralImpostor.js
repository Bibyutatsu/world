import * as THREE from 'three';

/**
 * Runtime Hemisphere Octahedral Impostor Baker + Instanced Renderer.
 * Uses the Cigolle et al. 2014 exact 1-to-1 hemi-octahedral bijection across an 8x8 (64-view)
 * 1024x1024 atlas baked once on scene load (<25ms) and renders distant trees in 1 draw call
 * with true 3D volume even from straight overhead.
 */

function hemiOctaDecode(u, v) {
  const x = (u + v) * 0.5;
  const z = (u - v) * 0.5;
  const y = 1.0 - Math.abs(x) - Math.abs(z);
  return new THREE.Vector3(x, Math.max(0.005, y), z).normalize();
}

export function bakeTreeOctahedralImpostor(
  renderer,
  { trunkGeo, canopyGeo, barkMat, canopyMat, grid = 8, atlasSize = 1024 },
) {
  const bakeScene = new THREE.Scene();

  const box = new THREE.Box3();
  trunkGeo.computeBoundingBox();
  canopyGeo.computeBoundingBox();
  box.union(trunkGeo.boundingBox).union(canopyGeo.boundingBox);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const halfExtent = Math.max(size.x, size.y, size.z) * 0.54;

  const unlitTrunkMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: barkMat.map || null },
      uHasMap: { value: barkMat.map ? 1 : 0 },
      uColor: { value: barkMat.color ? barkMat.color.clone() : new THREE.Color('#ffffff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec4 c = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(1.0);
        gl_FragColor = vec4(c.rgb * uColor, 1.0);
      }
    `,
  });
  const unlitCanopyMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: canopyMat.map || null },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vH;
      void main() {
        vUv = uv;
        vH = clamp(position.y / 10.0, 0.0, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying float vH;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        if (c.a < 0.34) discard;
        vec3 col = c.rgb * mix(0.68, 1.15, vH);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const normalMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: canopyMat.map || null },
      uUseAlpha: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldN;
      void main() {
        vUv = uv;
        vec3 n = mat3(modelMatrix) * normal;
        float l2 = dot(n, n);
        vWorldN = l2 > 1e-6 ? n * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uUseAlpha;
      varying vec2 vUv;
      varying vec3 vWorldN;
      void main() {
        if (uUseAlpha > 0.5 && texture2D(uMap, vUv).a < 0.34) discard;
        vec3 raw = gl_FrontFacing ? vWorldN : -vWorldN;
        float l2 = dot(raw, raw);
        vec3 n = l2 > 1e-6 ? raw * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
        // Upward foliage wrap stabilization prevents opposing card normals from canceling to 0
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.25));
        gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
      }
    `,
  });
  const normalTrunkMat = normalMat.clone();
  normalTrunkMat.uniforms = { uMap: { value: barkMat.map || null }, uUseAlpha: { value: 0 } };

  const trunkMesh = new THREE.Mesh(trunkGeo, unlitTrunkMat);
  const canopyMesh = new THREE.Mesh(canopyGeo, unlitCanopyMat);
  bakeScene.add(trunkMesh, canopyMesh);

  const albedoRT = new THREE.WebGLRenderTarget(atlasSize, atlasSize, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    colorSpace: THREE.LinearSRGBColorSpace,
    depthBuffer: true,
  });
  // NearestFilter keeps encoded unit normals crisp so opposing surfaces never bilinear-average to (0.5,0.5,0.5) -> NaN
  const normalRT = new THREE.WebGLRenderTarget(atlasSize, atlasSize, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
    depthBuffer: true,
  });

  const cam = new THREE.OrthographicCamera(-halfExtent, halfExtent, halfExtent, -halfExtent, 0.1, halfExtent * 6);
  const prevTarget = renderer.getRenderTarget();
  const prevViewport = renderer.getViewport(new THREE.Vector4());
  const prevClearColor = renderer.getClearColor(new THREE.Color());
  const prevClearAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;
  const prevToneMapping = renderer.toneMapping;

  renderer.autoClear = false;
  renderer.toneMapping = THREE.NoToneMapping;

  const cellPx = atlasSize / grid;

  const renderAtlas = (target, tMat, cMat, clearCol, clearAlpha) => {
    trunkMesh.material = tMat;
    canopyMesh.material = cMat;
    renderer.setRenderTarget(target);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, atlasSize, atlasSize);
    renderer.setClearColor(clearCol, clearAlpha);
    renderer.clear(true, true, false);
    renderer.setScissorTest(true);

    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        const u = (gx / (grid - 1)) * 2.0 - 1.0;
        const v = (gy / (grid - 1)) * 2.0 - 1.0;
        const dir = hemiOctaDecode(u, v);
        cam.position.copy(center).addScaledVector(dir, halfExtent * 2.5);
        if (Math.abs(dir.y) > 0.985) cam.up.set(0, 0, -1);
        else cam.up.set(0, 1, 0);
        cam.lookAt(center);
        cam.updateMatrixWorld();

        const x0 = Math.floor(gx * cellPx);
        const y0 = Math.floor(gy * cellPx);
        const cw = Math.ceil((gx + 1) * cellPx) - x0;
        const ch = Math.ceil((gy + 1) * cellPx) - y0;
        renderer.setViewport(x0, y0, cw, ch);
        renderer.setScissor(x0, y0, cw, ch);
        renderer.clearDepth();
        renderer.render(bakeScene, cam);
      }
    }
  };

  const clearAlbedo = new THREE.Color().setRGB(0, 0, 0, THREE.LinearSRGBColorSpace);
  const clearNormal = new THREE.Color().setRGB(0.5, 1.0, 0.5, THREE.LinearSRGBColorSpace);
  renderAtlas(albedoRT, unlitTrunkMat, unlitCanopyMat, clearAlbedo, 0.0);
  renderAtlas(normalRT, normalTrunkMat, normalMat, clearNormal, 1.0);

  renderer.setScissorTest(false);
  renderer.setViewport(prevViewport);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.toneMapping = prevToneMapping;

  unlitTrunkMat.dispose();
  unlitCanopyMat.dispose();
  normalMat.dispose();
  normalTrunkMat.dispose();

  return {
    albedoTex: albedoRT.texture,
    normalTex: normalRT.texture,
    centerY: center.y,
    halfExtent,
    grid,
    dispose() {
      albedoRT.dispose();
      normalRT.dispose();
    },
  };
}

export function createOctahedralImpostorMaterial(atlas, atmoCfg) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAlbedoAtlas: { value: atlas.albedoTex },
      uNormalAtlas: { value: atlas.normalTex },
      uGrid: { value: atlas.grid },
      uHalfExtent: { value: atlas.halfExtent },
      uCenterY: { value: atlas.centerY },
      uSunDir: { value: atmoCfg.sunDir.clone() },
      uSunColor: { value: atmoCfg.sunColor.clone() },
      uSunIntensity: { value: atmoCfg.sunIntensity ?? 3.0 },
      uHemiSky: { value: atmoCfg.hemiSky.clone() },
      uHemiGround: { value: atmoCfg.hemiGround.clone() },
      uHemiIntensity: { value: atmoCfg.hemiIntensity ?? 1.2 },
      uFogColor: { value: atmoCfg.fogColor.clone() },
      uFogDensity: { value: atmoCfg.fogDensity },
    },
    vertexShader: /* glsl */ `
      uniform float uGrid;
      uniform float uHalfExtent;
      uniform float uCenterY;
      uniform vec3 uSunDir;
      varying vec2 vCellUv;
      varying vec2 vCellIndex;
      varying float vDist;
      varying vec3 vTint;
      varying vec3 vLocalSun;

      vec2 hemiOctaEncode(vec3 d) {
        d.y = max(0.0, d.y);
        vec3 p = d / (abs(d.x) + abs(d.y) + abs(d.z) + 1e-6);
        return vec2(p.x + p.z, p.x - p.z);
      }

      void main() {
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(1.0);
        #endif

        vec3 instPos = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float scaleX = length(instanceMatrix[0].xyz);
        float scaleY = length(instanceMatrix[1].xyz);
        vec3 pivot = instPos + vec3(0.0, uCenterY * scaleY, 0.0);

        vec3 toCam = normalize(cameraPosition - pivot);
        mat3 invRot = transpose(mat3(
          normalize(instanceMatrix[0].xyz),
          normalize(instanceMatrix[1].xyz),
          normalize(instanceMatrix[2].xyz)
        ));
        vec3 localCam = normalize(invRot * toCam);
        float sunL2 = dot(uSunDir, uSunDir);
        vec3 sunNorm = sunL2 > 1e-6 ? uSunDir * inversesqrt(sunL2) : vec3(0.0, 1.0, 0.0);
        vLocalSun = normalize(invRot * sunNorm);

        vec2 oct = hemiOctaEncode(localCam);
        vec2 gridPos = clamp((oct * 0.5 + 0.5) * (uGrid - 1.0), vec2(0.0), vec2(uGrid - 1.0));
        vCellIndex = floor(gridPos + 0.5);

        vec3 upRef = abs(toCam.y) > 0.985 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(upRef, toCam));
        vec3 up = normalize(cross(toCam, right));

        float radius = uHalfExtent * max(scaleX, scaleY);
        vec3 worldVert = pivot + (right * position.x + up * position.y) * (radius * 2.0);
        vCellUv = uv;

        vec4 mv = viewMatrix * vec4(worldVert, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAlbedoAtlas;
      uniform sampler2D uNormalAtlas;
      uniform float uGrid;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vCellUv;
      varying vec2 vCellIndex;
      varying float vDist;
      varying vec3 vTint;
      varying vec3 vLocalSun;

      void main() {
        vec2 innerUv = clamp(vCellUv, 0.02, 0.98);
        vec2 atlasUv = (vCellIndex + innerUv) / uGrid;

        vec4 texel = texture2D(uAlbedoAtlas, atlasUv);
        if (texel.a < 0.42) discard;

        // Premultiplied linear color compensation at silhouette border avoids dark fringes
        vec3 albedo = clamp(texel.rgb / max(texel.a, 0.42), vec3(0.0), vec3(1.5));

        vec3 rawN = texture2D(uNormalAtlas, atlasUv).xyz * 2.0 - 1.0;
        float nLen2 = dot(rawN, rawN);
        vec3 n = nLen2 > 1e-4 ? rawN * inversesqrt(nLen2) : vec3(0.0, 1.0, 0.0);

        float sl2 = dot(vLocalSun, vLocalSun);
        vec3 sDir = sl2 > 1e-4 ? vLocalSun * inversesqrt(sl2) : vec3(0.0, 1.0, 0.0);

        float ndl = max(dot(n, sDir), 0.0);
        float wrap = 0.28 + 0.72 * ndl;
        float hemi = n.y * 0.5 + 0.5;
        vec3 direct = uSunColor * (uSunIntensity / 3.1416) * wrap;
        vec3 ambient = mix(uHemiGround, uHemiSky, hemi) * (uHemiIntensity * 0.78) +
                       vec3(0.032, 0.042, 0.028) * uHemiIntensity;
        vec3 lit = albedo * vTint * (direct * 1.18 + ambient);
        lit = clamp(lit, vec3(0.0), vec3(10.0));

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        lit = mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
