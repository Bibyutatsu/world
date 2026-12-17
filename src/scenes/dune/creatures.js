import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function createSandSprayTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(236, 198, 140, 0.45)');
  grad.addColorStop(0.55, 'rgba(198, 148, 86, 0.18)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds sculpted GLB creatures & flying machines along collision-free CatmullRomCurve3 paths:
 * - 2 Giant Shai-Hulud Sandworms (sandworm_head.glb + 22 articulated scaled segments + breach sand-spray)
 * - 5 Atreides Ornithopters (ornithopter.glb + 4 high-frequency flapping dragonfly wings each)
 */
export async function buildArrakisCreatures({ textures, meta, sampleHeight, tier }) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const [wormGltf, thopterGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/sandworm_head.glb'),
    gltfLoader.loadAsync('./models/ornithopter.glb'),
  ]);

  // Reusable scratch vectors (zero per-frame allocations)
  const _curr = new THREE.Vector3();
  const _next = new THREE.Vector3();
  const _ahead = new THREE.Vector3();
  const _segCurr = new THREE.Vector3();
  const _segNext = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _dirNext = new THREE.Vector3();

  /**
   * Aligns an object whose local front faces -Z along (nextPos - currPos) with optional banking roll.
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

  // =========================================================================
  // 1. SHAI-HULUD SANDWORMS (2 Giants, 22 Articulated Segments Each)
  // =========================================================================
  const wormArmorMat = new THREE.MeshStandardMaterial({
    map: textures.sandstoneAlbedo,
    normalMap: textures.sandstoneNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.sandstoneRoughness,
    color: new THREE.Color('#6b4f3b'),
    roughness: 0.78,
    metalness: 0.12,
  });

  const makerTeethMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f5e6c8'),
    emissive: new THREE.Color('#4d3018'),
    emissiveIntensity: 0.45,
    roughness: 0.18,
    metalness: 0.16,
  });

  // Sculpted ribbed ring segment geometry aligned along -Z/+Z for InstancedMesh
  const segGeo = new THREE.CylinderGeometry(3.85, 4.15, 3.35, 22, 3);
  const sPos = segGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const y = sPos.getY(i);
    const z = sPos.getZ(i);
    // Bulge central chitinous armor ring ridge
    const ridge = 1.0 + 0.11 * Math.cos((y / 1.675) * Math.PI);
    sPos.setXYZ(i, x * ridge, y, z * ridge);
  }
  segGeo.rotateX(Math.PI / 2);
  segGeo.computeVertexNormals();

  const segmentsPerWorm = 22;
  const wormConfigs = [
    {
      name: 'Elder Maker (SW Erg)',
      scale: 1.12,
      speed: 0.022,
      offset: 0.085,
      // Alternating sky-breach crests & deep sand-dives strictly in open SW/Central Erg
      points: [
        [-102, 11.5, 44],   // breach rise
        [-62, 14.5, 76],    // peak breach near Shai-Hulud viewpoint
        [-22, -13.0, 96],   // dive beneath dunes
        [18, 12.0, 88],     // breach crest
        [34, -12.0, 44],    // submerged sweep
        [2, 11.0, 12],      // breach arc
        [-48, -13.0, 18],   // dive clear of Arrakeen
        [-98, -11.0, 26],   // dive clear of Shield Wall
      ],
    },
    {
      name: 'Dune Maker (East Erg)',
      scale: 0.94,
      speed: 0.025,
      offset: 0.52,
      // Sweeping deep-desert loop east of Spice Harvester & north of Sietch Tabr
      points: [
        [124, 10.5, -88],   // breach crest
        [172, -12.0, -72],  // dive
        [192, 13.5, -22],   // high breach
        [172, -12.0, 24],   // dive clear of Sietch Tabr
        [126, 11.5, 18],    // breach
        [118, -13.0, -40],  // dive clear of Harvester pan
      ],
    },
  ];

  // Single InstancedMesh for ALL 44 articulated segments (1 draw call!)
  const totalSegs = wormConfigs.length * segmentsPerWorm;
  const segInst = new THREE.InstancedMesh(segGeo, wormArmorMat, totalSegs);
  segInst.castShadow = true;
  segInst.receiveShadow = true;
  segInst.frustumCulled = false;
  group.add(segInst);

  const segDummy = new THREE.Object3D();
  const sandworms = [];

  // Shared sand-spray particles kicked up at active breach coordinates
  const sprayPerWorm = tier.id === 'mobile' ? 90 : 180;
  const totalSpray = wormConfigs.length * sprayPerWorm;
  const sprayPos = new Float32Array(totalSpray * 3);
  const sprayLife = new Float32Array(totalSpray);
  const sprayAngle = new Float32Array(totalSpray);
  let spSeed = 8282;
  const spRand = () => {
    spSeed = (spSeed * 16807) % 2147483647;
    return (spSeed - 1) / 2147483646;
  };
  for (let i = 0; i < totalSpray; i++) {
    sprayLife[i] = spRand();
    sprayAngle[i] = spRand() * Math.PI * 2;
    sprayPos[i * 3 + 1] = -999;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    map: createSandSprayTexture(),
    color: new THREE.Color('#e2bd84'),
    size: 6.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  group.add(sprayPoints);

  function buildWormCurve(rawPoints) {
    const arrX = meta.arrakeen.x;
    const arrZ = meta.arrakeen.z;
    const harvX = meta.harvesterPan.x;
    const harvZ = meta.harvesterPan.z;
    const stX = meta.sietchTabr.cliffX;
    const stZ = meta.sietchTabr.cliffZ;

    const pts = rawPoints.map(([x, relY, z]) => {
      let sx = x;
      let sz = z;
      // Guarantee clearance from Arrakeen plateau, Harvester pan, and Sietch Tabr mesa
      const avoid = [
        [arrX, arrZ, 52],
        [harvX, harvZ, 38],
        [stX, stZ, 58],
      ];
      for (const [ax, az, minR] of avoid) {
        const dx = sx - ax;
        const dz = sz - az;
        const d = Math.hypot(dx, dz);
        if (d < minR) {
          const k = minR / Math.max(0.5, d);
          sx = ax + dx * k;
          sz = az + dz * k;
        }
      }
      const gy = sampleHeight(sx, sz);
      return new THREE.Vector3(sx, gy + relY, sz);
    });
    return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  }

  wormConfigs.forEach((cfg, idx) => {
    const headRoot = wormGltf.scene.clone();
    headRoot.traverse((c) => {
      if (!c.isMesh) return;
      if (!c.geometry.attributes.normal) c.geometry.computeVertexNormals();
      c.material = (c.name || '').includes('Teeth') ? makerTeethMat : wormArmorMat;
      c.castShadow = true;
      c.receiveShadow = true;
    });
    headRoot.scale.setScalar(cfg.scale);
    group.add(headRoot);

    const curve = buildWormCurve(cfg.points);
    sandworms.push({
      head: headRoot,
      curve,
      curveLen: curve.getLength(),
      scale: cfg.scale,
      speed: cfg.speed,
      offset: cfg.offset,
      baseSegIdx: idx * segmentsPerWorm,
      sprayOffset: idx * sprayPerWorm,
      breachAnchor: new THREE.Vector3(),
      breachActive: false,
    });
  });

  // =========================================================================
  // 2. 5 ATREIDES ORNITHOPTERS (4 High-Frequency Flapping Dragonfly Wings Each)
  // =========================================================================
  const thopterHullMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#6a7264'),
    roughness: 0.44,
    metalness: 0.72,
  });
  const thopterCanopyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1d2e26'),
    roughness: 0.14,
    metalness: 0.88,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    map: textures.ornithopterWing,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.38,
    metalness: 0.46,
  });

  // Dragonfly blade wing geometries (pivoted at wing root x = 0)
  const wingGeoR = new THREE.PlaneGeometry(4.8, 0.96, 4, 1);
  wingGeoR.rotateX(-Math.PI / 2);
  wingGeoR.translate(2.4, 0, 0);

  const wingGeoL = new THREE.PlaneGeometry(4.8, 0.96, 4, 1);
  wingGeoL.rotateX(-Math.PI / 2);
  wingGeoL.scale(-1, 1, 1);
  wingGeoL.translate(-2.4, 0, 0);

  function buildOrnithopter() {
    const root = new THREE.Group();
    const hull = thopterGltf.scene.clone();
    hull.traverse((c) => {
      if (!c.isMesh) return;
      if (!c.geometry.attributes.normal) c.geometry.computeVertexNormals();
      c.material = (c.name || '').includes('Canopy') ? thopterCanopyMat : thopterHullMat;
      c.castShadow = true;
    });
    root.add(hull);

    // 4 Articulated Dragonfly Wing Blades (fore L/R, aft L/R)
    const foreLPivot = new THREE.Group();
    foreLPivot.position.set(-0.82, 0.38, -0.52);
    const foreL = new THREE.Mesh(wingGeoL, wingMat);
    foreL.castShadow = true;
    foreLPivot.add(foreL);

    const foreRPivot = new THREE.Group();
    foreRPivot.position.set(0.82, 0.38, -0.52);
    const foreR = new THREE.Mesh(wingGeoR, wingMat);
    foreR.castShadow = true;
    foreRPivot.add(foreR);

    const aftLPivot = new THREE.Group();
    aftLPivot.position.set(-0.76, 0.36, 0.48);
    aftLPivot.rotation.y = 0.14;
    const aftL = new THREE.Mesh(wingGeoL, wingMat);
    aftL.scale.set(0.86, 1, 0.9);
    aftL.castShadow = true;
    aftLPivot.add(aftL);

    const aftRPivot = new THREE.Group();
    aftRPivot.position.set(0.76, 0.36, 0.48);
    aftRPivot.rotation.y = -0.14;
    const aftR = new THREE.Mesh(wingGeoR, wingMat);
    aftR.scale.set(0.86, 1, 0.9);
    aftR.castShadow = true;
    aftRPivot.add(aftR);

    root.add(foreLPivot, foreRPivot, aftLPivot, aftRPivot);
    return { root, foreLPivot, foreRPivot, aftLPivot, aftRPivot };
  }

  function buildSafeFlightCurve(rawPoints) {
    const arrX = meta.arrakeen.x;
    const arrZ = meta.arrakeen.z;
    const stX = meta.sietchTabr.cliffX;
    const stZ = meta.sietchTabr.cliffZ;

    const pts = rawPoints.map(([x, minAlt, z]) => {
      let sx = x;
      let sz = z;
      // Keep clear of Arrakeen Ziggurat Keep spire (y=58 around (-38,-62)) if flying low
      const da = Math.hypot(sx - arrX, sz - arrZ);
      if (da < 26 && minAlt < 64) {
        const k = 26 / Math.max(1, da);
        sx = arrX + (sx - arrX) * k;
        sz = arrZ + (sz - arrZ) * k;
      }
      // Keep clear of Sietch Tabr mesa cliffs
      const ds = Math.hypot(sx - stX, sz - stZ);
      if (ds < 24 && minAlt < 66) {
        const k = 24 / Math.max(1, ds);
        sx = stX + (sx - stX) * k;
        sz = stZ + (sz - stZ) * k;
      }
      const sy = Math.max(minAlt, sampleHeight(sx, sz) + 13.5);
      return new THREE.Vector3(sx, sy, sz);
    });
    return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  }

  const thopterSpecs = [
    // 1 & 2: Banking directly through Habbanya Canyon Pass & skimming Arrakeen landing pad
    {
      scale: 1.05,
      speed: 0.036,
      offset: 0.22,
      points: [
        [-152, 34, -130],
        [-118, 33, -94],   // straight through Habbanya Pass
        [-78, 32, -56],
        [-16, 36, -34],    // over Arrakeen Landing Pad
        [34, 48, -28],
        [-8, 66, -104],    // climb high over Shield Wall ridge
        [-84, 68, -148],
      ],
    },
    {
      scale: 0.95,
      speed: 0.033,
      offset: 0.68,
      points: [
        [-144, 38, -124],
        [-114, 35, -90],
        [-68, 34, -42],
        [-14, 42, -16],
        [44, 52, -58],
        [2, 72, -128],
        [-94, 62, -142],
      ],
    },
    // 3 & 4: Spice Harvester patrol & escort circles
    {
      scale: 1.0,
      speed: 0.038,
      offset: 0.22,
      points: [
        [42, 34, -36],
        [74, 38, -48],
        [108, 36, -18],
        [92, 32, 16],
        [54, 34, 10],
        [34, 40, -14],
      ],
    },
    {
      scale: 0.92,
      speed: 0.034,
      offset: 0.72,
      points: [
        [106, 44, -46],
        [68, 38, -58],
        [36, 36, -24],
        [56, 40, 14],
        [104, 46, 12],
        [124, 44, -18],
      ],
    },
    // 5: Long-range Erg Scout linking Sietch Tabr, SW Sandworm Erg & Arrakeen
    {
      scale: 1.02,
      speed: 0.026,
      offset: 0.58,
      points: [
        [68, 46, 86],      // skim front of Sietch Tabr
        [14, 44, 96],
        [-58, 46, 68],     // fly over SW Shai-Hulud breach zone
        [-96, 42, 12],
        [-32, 46, -28],    // pass Arrakeen pad
        [52, 44, 18],
      ],
    },
  ];

  const ornithopters = thopterSpecs.map((spec, idx) => {
    const built = buildOrnithopter();
    built.root.scale.setScalar(spec.scale);
    group.add(built.root);
    return {
      ...built,
      curve: buildSafeFlightCurve(spec.points),
      speed: spec.speed,
      offset: spec.offset,
      phase: idx * 1.47,
    };
  });

  return {
    group,
    update(dt, elapsed) {
      // 1. Update 2 Giant Shai-Hulud Sandworms & 44 Articulated Segments
      const spArr = sprayGeo.attributes.position.array;

      for (const w of sandworms) {
        const uHead = (elapsed * w.speed + w.offset) % 1;
        const uNext = (uHead + 0.005) % 1;
        w.curve.getPointAt(uHead, _curr);
        w.curve.getPointAt(uNext, _next);

        w.head.position.copy(_curr);
        orientMinusZForward(w.head, _curr, _next, 0);

        // Hide head only if far deep underground (not strictly needed since terrain occludes,
        // but keeps shadow pass clean when submerged)
        const headGround = sampleHeight(_curr.x, _curr.z);
        w.head.visible = _curr.y > headGround - 7.5;

        // Track active surface crossing point for sand-spray particles
        w.breachActive = false;
        if (Math.abs(_curr.y - headGround) < 7.5) {
          w.breachAnchor.copy(_curr);
          w.breachAnchor.y = headGround;
          w.breachActive = true;
        }

        // Update 22 articulated scaled body segments trailing smoothly along spline
        for (let s = 0; s < segmentsPerWorm; s++) {
          const arcBack = (4.15 + s * 2.85) * w.scale;
          const uSeg = (((uHead - arcBack / w.curveLen) % 1) + 1) % 1;
          const uSegNext = (uSeg + 0.004) % 1;

          w.curve.getPointAt(uSeg, _segCurr);
          w.curve.getPointAt(uSegNext, _segNext);

          const segGround = sampleHeight(_segCurr.x, _segCurr.z);
          if (!w.breachActive && Math.abs(_segCurr.y - segGround) < 6.0) {
            w.breachAnchor.copy(_segCurr);
            w.breachAnchor.y = segGround;
            w.breachActive = true;
          }

          // Smooth anatomical taper from neck to tail; collapse cleanly when deep underground
          const tTail = s / (segmentsPerWorm - 1);
          const taper = (1.02 - 0.62 * Math.pow(tTail, 1.35)) * w.scale;

          segDummy.position.copy(_segCurr);
          orientMinusZForward(segDummy, _segCurr, _segNext, 0);
          if (_segCurr.y < segGround - 6.5) {
            segDummy.scale.setScalar(0.001);
          } else {
            segDummy.scale.set(taper, taper, w.scale);
          }
          segDummy.updateMatrix();
          segInst.setMatrixAt(w.baseSegIdx + s, segDummy.matrix);
        }

        // Kicking sand-spray plume around breach locus
        for (let p = 0; p < sprayPerWorm; p++) {
          const idx = w.sprayOffset + p;
          let life = sprayLife[idx] + dt * 0.95;
          if (life > 1.0) life -= 1.0;
          sprayLife[idx] = life;

          if (!w.breachActive) {
            spArr[idx * 3 + 1] = -999;
            continue;
          }
          const a = sprayAngle[idx] + elapsed * 1.2;
          const rad = (2.5 + life * 11.5) * w.scale;
          const arcY = (life * (1.0 - life) * 4.0) * 10.5 * w.scale;
          spArr[idx * 3] = w.breachAnchor.x + Math.cos(a) * rad;
          spArr[idx * 3 + 1] = w.breachAnchor.y + arcY;
          spArr[idx * 3 + 2] = w.breachAnchor.z + Math.sin(a) * rad;
        }
      }
      segInst.instanceMatrix.needsUpdate = true;
      sprayGeo.attributes.position.needsUpdate = true;

      // 2. Update 5 Atreides Ornithopters (banking + high-frequency dragonfly flapping)
      for (const o of ornithopters) {
        const u = (elapsed * o.speed + o.offset) % 1;
        const uNext = (u + 0.006) % 1;
        const uAhead = (u + 0.012) % 1;

        o.curve.getPointAt(u, _curr);
        o.curve.getPointAt(uNext, _next);
        o.curve.getPointAt(uAhead, _ahead);

        _dir.subVectors(_next, _curr).normalize();
        _dirNext.subVectors(_ahead, _next).normalize();
        const turnCross = _dir.x * _dirNext.z - _dir.z * _dirNext.x;
        const bank = THREE.MathUtils.clamp(turnCross * 9.5, -0.58, 0.58);

        o.root.position.copy(_curr);
        orientMinusZForward(o.root, _curr, _next, bank);

        // Intermittent glide-to-high-frequency dragonfly wing beat
        const glideEnv = THREE.MathUtils.smoothstep(Math.sin(elapsed * 0.72 + o.phase), -0.65, -0.15);
        const amp = 0.06 + 0.36 * glideEnv;
        const foreFlap = Math.sin(elapsed * 29.0 + o.phase) * amp;
        const aftFlap = Math.sin(elapsed * 29.0 + o.phase - 0.85) * amp * 0.92;
        const pitchTwist = Math.cos(elapsed * 29.0 + o.phase) * 0.14 * glideEnv;

        o.foreLPivot.rotation.z = -foreFlap;
        o.foreRPivot.rotation.z = foreFlap;
        o.foreLPivot.rotation.x = pitchTwist;
        o.foreRPivot.rotation.x = pitchTwist;

        o.aftLPivot.rotation.z = -aftFlap;
        o.aftRPivot.rotation.z = aftFlap;
        o.aftLPivot.rotation.x = -pitchTwist * 0.8;
        o.aftRPivot.rotation.x = -pitchTwist * 0.8;
      }
    },
  };
}
