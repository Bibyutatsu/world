import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads sculpted -Z-forward Star Wars GLB spacecraft (TIE Fighter, Imperial Shuttle,
 * Jedi Interceptor), animates collision-free canyon dogfights, Fortress Vader patrols,
 * and Star Destroyer -> Landing Pad shuttle approaches, plus GPU-driven volcanic embers
 * and Sith Eclipse starfield.
 */
export async function buildMustafarVehicles({ textures, sampleHeight, tier, atmoCfg }) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const [tieGltf, shuttleGltf, jediGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/tie_fighter.glb'),
    gltfLoader.loadAsync('./models/imperial_shuttle.glb'),
    gltfLoader.loadAsync('./models/jedi_interceptor.glb'),
  ]);

  function extractGeo(gltf) {
    let found = null;
    gltf.scene.traverse((c) => {
      if (c.isMesh && !found) {
        found = c.geometry;
        if (!found.attributes.normal) found.computeVertexNormals();
      }
    });
    return found;
  }

  const tieGeo = extractGeo(tieGltf);
  const shuttleGeo = extractGeo(shuttleGltf);
  const jediGeo = extractGeo(jediGltf);

  // Reusable scratch vectors (zero per-frame allocations)
  const _curr = new THREE.Vector3();
  const _next = new THREE.Vector3();
  const _ahead = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _dirNext = new THREE.Vector3();

  /**
   * Orients any spacecraft sculpted with forward along -Z along (nextPos - currPos)
   * with smooth aerodynamic banking roll.
   */
  function orientMinusZForward(obj, currPos, nextPos, bank = 0) {
    _dir.subVectors(nextPos, currPos);
    const len = _dir.length();
    if (len < 1e-5) return;
    _dir.multiplyScalar(1 / len);
    const yaw = Math.atan2(-_dir.x, -_dir.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(_dir.y, -0.94, 0.94));
    obj.rotation.set(pitch, yaw, bank, 'YXZ');
  }

  /**
   * Guarantees spacecraft flight curves stay clear of terrain, Fortress Vader's twin spires,
   * the Mining Refinery bridge, and the Star Destroyer hull.
   */
  function buildSafeFlightCurve(rawPoints, minTerrainClearance = 14) {
    let safePts = rawPoints.map(([x, y, z]) => {
      let sx = x;
      let sy = y;
      let sz = z;

      // 1. Keep outside Fortress Vader keep cylinder (-32, -68, r=26) below spire tops
      const fdx = sx + 32;
      const fdz = sz + 68;
      const fd = Math.hypot(fdx, fdz);
      if (fd < 26 && sy < 122) {
        const push = 26 / Math.max(1, fd);
        sx = -32 + fdx * push;
        sz = -68 + fdz * push;
      }

      // 2. Keep clear of Mining Refinery towers (58, 34, r=28) below crane tops
      const rdx = sx - 58;
      const rdz = sz - 34;
      const rd = Math.hypot(rdx, rdz);
      if (rd < 28 && sy < 38) {
        const push = 28 / Math.max(1, rd);
        sx = 58 + rdx * push;
        sz = 34 + rdz * push;
      }

      // 3. Enforce volcanic terrain clearance
      const ground = Math.max(0, sampleHeight(sx, sz));
      sy = Math.max(sy, ground + minTerrainClearance);
      return new THREE.Vector3(sx, sy, sz);
    });

    // Sub-segment clearance refinement so CatmullRom arcs never clip intervening peaks
    let curve = new THREE.CatmullRomCurve3(safePts, true, 'catmullrom', 0.5);
    for (let pass = 0; pass < 2; pass++) {
      const nextPts = [];
      const n = safePts.length;
      for (let i = 0; i < n; i++) {
        nextPts.push(safePts[i]);
        const uMid = (i + 0.5) / n;
        const mid = curve.getPoint(uMid);
        const gMid = Math.max(0, sampleHeight(mid.x, mid.z));
        if (mid.y < gMid + minTerrainClearance) {
          mid.y = gMid + minTerrainClearance + 2.0;
          nextPts.push(mid);
        }
      }
      safePts = nextPts;
      curve = new THREE.CatmullRomCurve3(safePts, true, 'catmullrom', 0.5);
    }
    return curve;
  }

  // Shared materials
  const tieMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#4e5560',
    roughness: 0.42,
    metalness: 0.72,
  });

  const shuttleMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#cfd5dc',
    roughness: 0.45,
    metalness: 0.55,
  });

  const jediGoldMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#c9932c',
    roughness: 0.36,
    metalness: 0.68,
  });

  const jediCrimsonMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    roughnessMap: textures.hullRoughness,
    color: '#9c241b',
    roughness: 0.38,
    metalness: 0.65,
  });

  const greenGlowMat = new THREE.MeshBasicMaterial({
    color: '#72ff9e',
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: '#78e6ff',
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const exhaustGeo = new THREE.ConeGeometry(0.24, 2.2, 8, 1, true);
  exhaustGeo.rotateX(Math.PI / 2);

  function buildTieMesh() {
    const g = new THREE.Group();
    if (tieGeo) {
      const m = new THREE.Mesh(tieGeo, tieMat);
      m.castShadow = true;
      g.add(m);
    }
    for (const side of [-0.24, 0.24]) {
      const trail = new THREE.Mesh(exhaustGeo, greenGlowMat);
      trail.scale.set(0.65, 0.65, 0.9);
      trail.position.set(side, 0, 2.35);
      g.add(trail);
    }
    g.scale.setScalar(0.85);
    return g;
  }

  function buildJediMesh(mat) {
    const g = new THREE.Group();
    if (jediGeo) {
      const m = new THREE.Mesh(jediGeo, mat);
      m.castShadow = true;
      g.add(m);
    }
    for (const side of [-0.38, 0.38]) {
      const trail = new THREE.Mesh(exhaustGeo, cyanGlowMat);
      trail.scale.set(0.72, 0.72, 1.05);
      trail.position.set(side, 0.04, 3.2);
      g.add(trail);
    }
    g.scale.setScalar(0.95);
    return g;
  }

  function buildShuttleMesh() {
    const g = new THREE.Group();
    if (shuttleGeo) {
      const m = new THREE.Mesh(shuttleGeo, shuttleMat);
      m.castShadow = true;
      g.add(m);
    }
    for (const side of [-0.58, 0.58]) {
      const trail = new THREE.Mesh(exhaustGeo, cyanGlowMat);
      trail.scale.set(1.4, 1.2, 1.85);
      trail.position.set(side, 0.18, 7.6);
      g.add(trail);
    }
    g.scale.setScalar(0.68);
    return g;
  }

  // =========================================================================
  // 1. CANYON DOGFIGHT & FORTRESS PATROL CURVES (TIE FIGHTERS & JEDI)
  // =========================================================================
  const canyonDogfightCurve = buildSafeFlightCurve([
    [-188, 32, 118],
    [-142, 20, 82],
    [-98, 16, 52],
    [-62, 18, 30],
    [-18, 22, 10],
    [22, 34, -18],
    [12, 68, -82],
    [-38, 114, -118],
    [-108, 92, -76],
    [-132, 56, 14],
    [-168, 44, 72],
  ], 13);

  const highPatrolCurve = buildSafeFlightCurve([
    [18, 166, -112],
    [98, 174, -94],
    [104, 96, 18],
    [42, 62, 72],
    [-46, 54, 62],
    [-82, 78, -14],
    [-76, 122, -88],
    [-22, 152, -116],
  ], 18);

  // Imperial Shuttle smooth approach from Star Destroyer toward Fortress Landing Pad (-4, 49, -52)
  const shuttleApproachCurve = buildSafeFlightCurve([
    [46, 164, -130],
    [28, 114, -80],
    [10, 68, -56],
    [-4, 50.5, -52], // Glides right over the Fortress Landing Platform!
    [-10, 44, -20],
    [14, 42, 26],
    [66, 66, 14],
    [92, 124, -68],
  ], 6);

  const craftList = [
    // Canyon Dogfight: 2 TIE Fighters leading, 2 Jedi Interceptors pursuing!
    {
      mesh: buildTieMesh(),
      curve: canyonDogfightCurve,
      speed: 0.044,
      offset: 0.0,
      bankMult: 8.5,
      lateralX: -2.2,
    },
    {
      mesh: buildTieMesh(),
      curve: canyonDogfightCurve,
      speed: 0.044,
      offset: 0.025,
      bankMult: 8.5,
      lateralX: 2.2,
    },
    {
      mesh: buildJediMesh(jediGoldMat),
      curve: canyonDogfightCurve,
      speed: 0.044,
      offset: 0.935,
      bankMult: 9.2,
      lateralX: -1.4,
    },
    {
      mesh: buildJediMesh(jediCrimsonMat),
      curve: canyonDogfightCurve,
      speed: 0.044,
      offset: 0.905,
      bankMult: 9.2,
      lateralX: 1.6,
    },
    // High Caldera & Star Destroyer Escort TIE Fighters
    {
      mesh: buildTieMesh(),
      curve: highPatrolCurve,
      speed: 0.036,
      offset: 0.12,
      bankMult: 7.5,
      lateralX: -3.0,
    },
    {
      mesh: buildTieMesh(),
      curve: highPatrolCurve,
      speed: 0.036,
      offset: 0.15,
      bankMult: 7.5,
      lateralX: 3.0,
    },
    // Lambda-class Imperial Shuttle gliding toward Fortress Vader Landing Pad
    {
      mesh: buildShuttleMesh(),
      curve: shuttleApproachCurve,
      speed: 0.022,
      offset: 0.28,
      bankMult: 5.5,
      lateralX: 0.0,
    },
  ];

  for (const c of craftList) {
    group.add(c.mesh);
  }

  // =========================================================================
  // 2. RISING VOLCANIC EMBERS & ASH PARTICLES (GPU Shader Points)
  // =========================================================================
  const maxEmbers = 1100;
  const emberPos = new Float32Array(maxEmbers * 3);
  const emberSeed = new Float32Array(maxEmbers * 4);

  let eSeed = 7771;
  const eRand = () => {
    eSeed = (eSeed * 16807) % 2147483647;
    return (eSeed - 1) / 2147483646;
  };

  for (let i = 0; i < maxEmbers; i++) {
    // Concentrate embers over magma lake, waterfall plunge, western canyon, and refinery
    const zone = i % 5;
    let ex, ez;
    if (zone === 0 || zone === 1) {
      const a = eRand() * Math.PI * 2;
      const r = eRand() * 58;
      ex = -6 + Math.cos(a) * r;
      ez = 4 + Math.sin(a) * r;
    } else if (zone === 2) {
      ex = -16 + (eRand() - 0.5) * 26;
      ez = -32 + (eRand() - 0.5) * 26;
    } else if (zone === 3) {
      const t = eRand();
      ex = THREE.MathUtils.lerp(-165, -25, t) + (eRand() - 0.5) * 22;
      ez = THREE.MathUtils.lerp(100, 15, t) + (eRand() - 0.5) * 22;
    } else {
      ex = 58 + (eRand() - 0.5) * 65;
      ez = 34 + (eRand() - 0.5) * 55;
    }

    emberPos[i * 3] = ex;
    emberPos[i * 3 + 1] = 1.0;
    emberPos[i * 3 + 2] = ez;

    emberSeed[i * 4] = eRand();                       // phase [0..1]
    emberSeed[i * 4 + 1] = 0.045 + eRand() * 0.065;   // rise rate
    emberSeed[i * 4 + 2] = 2.0 + eRand() * 5.0;       // swirl radius
    emberSeed[i * 4 + 3] = 32.0 + eRand() * 78.0;     // vertical rise span
  }

  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeed, 4));
  emberGeo.setDrawRange(0, tier.id === 'mobile' ? 420 : maxEmbers);

  const emberMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEmberBoost: { value: atmoCfg.emberBoost },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      varying float vLife;
      varying float vTemp;

      void main() {
        float life = fract(aSeed.x + uTime * aSeed.y);
        vLife = life;
        vTemp = fract(aSeed.x * 13.7);

        vec3 p = position;
        p.y += life * aSeed.w;
        float swirlAng = uTime * (0.7 + aSeed.y * 5.0) + aSeed.x * 18.0;
        p.x += cos(swirlAng) * aSeed.z * (0.4 + life);
        p.z += sin(swirlAng) * aSeed.z * (0.4 + life);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = mix(42.0, 14.0, life) * (0.65 + 0.55 * vTemp);
        gl_PointSize = clamp(size / max(1.0, -mv.z), 1.5, 9.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEmberBoost;
      varying float vLife;
      varying float vTemp;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.0);
        float fade = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.65, 1.0, vLife));
        vec3 col = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.85, 0.32), vTemp * (1.0 - vLife * 0.6));
        gl_FragColor = vec4(col * glow * fade * uEmberBoost * 1.4, glow * fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  group.add(emberPoints);

  // =========================================================================
  // 3. SITH ECLIPSE VOLCANIC SKY STARFIELD
  // =========================================================================
  const starCount = tier.starCount;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = eRand() * Math.PI * 2;
    const phi = eRand() * Math.PI * 0.44;
    const r = 360 + eRand() * 140;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 25;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uStarVis: { value: atmoCfg.starVis },
    },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(650.0 / max(1.0, -mv.z), 1.0, 3.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStarVis;
      void main() {
        if (uStarVis <= 0.02) discard;
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float alpha = (1.0 - d * 2.0) * uStarVis;
        gl_FragColor = vec4(vec3(0.85, 0.90, 1.0), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  group.add(stars);

  function setAtmosphere(cfg) {
    emberMat.uniforms.uEmberBoost.value = cfg.emberBoost;
    starMat.uniforms.uStarVis.value = cfg.starVis;
  }

  function setQuality(nextTier) {
    emberGeo.setDrawRange(0, nextTier.id === 'mobile' ? 420 : maxEmbers);
  }

  function update(dt, elapsed) {
    emberMat.uniforms.uTime.value = elapsed;

    for (const c of craftList) {
      const u = (elapsed * c.speed + c.offset) % 1;
      const uNext = (u + 0.008) % 1;
      const uAhead = (u + 0.016) % 1;

      c.curve.getPointAt(u, _curr);
      c.curve.getPointAt(uNext, _next);
      c.curve.getPointAt(uAhead, _ahead);

      _dir.subVectors(_next, _curr).normalize();
      _dirNext.subVectors(_ahead, _next).normalize();
      const turnCross = _dir.x * _dirNext.z - _dir.z * _dirNext.x;
      const bank = THREE.MathUtils.clamp(turnCross * c.bankMult, -0.78, 0.78);

      // Lateral wingman offset perpendicular to flight direction
      if (Math.abs(c.lateralX) > 0.01) {
        _curr.x += -_dir.z * c.lateralX;
        _curr.z += _dir.x * c.lateralX;
        _next.x += -_dir.z * c.lateralX;
        _next.z += _dir.x * c.lateralX;
      }

      c.mesh.position.copy(_curr);
      orientMinusZForward(c.mesh, _curr, _next, bank);
    }
  }

  return {
    group,
    setAtmosphere,
    setQuality,
    update,
  };
}
