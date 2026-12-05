import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads sculpted GLB creature meshes and animates forward-facing (-Z) organic paths:
 * - 14 Quidditch players on figure-8/weaving broomstick curves + Golden Snitch
 * - 2 Sculpted Highland Dragons soaring along collision-free CatmullRom valley/lake loops
 * - 5 Articulated Acromantula Spiders patrolling open glades avoiding trees & Hagrid's Hut
 * - Swaying Whomping Willow with weeping foliage curtains
 */
export async function buildHogwartsCreatures({ textures, sampleHeight, treePositions = [] }) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const [dragonGltf, spiderGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/dragon_body.glb'),
    gltfLoader.loadAsync('./models/spider_body.glb'),
  ]);

  let dragonBodyGeo = null;
  dragonGltf.scene.traverse((c) => {
    if (c.isMesh && !dragonBodyGeo) {
      dragonBodyGeo = c.geometry;
      if (!dragonBodyGeo.attributes.normal) dragonBodyGeo.computeVertexNormals();
    }
  });

  let spiderBodyGeo = null;
  spiderGltf.scene.traverse((c) => {
    if (c.isMesh && !spiderBodyGeo) {
      spiderBodyGeo = c.geometry;
      if (!spiderBodyGeo.attributes.normal) spiderBodyGeo.computeVertexNormals();
    }
  });

  // Reusable scratch vectors (zero per-frame allocations)
  const _curr = new THREE.Vector3();
  const _next = new THREE.Vector3();
  const _ahead = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _dirNext = new THREE.Vector3();
  const _upVec = new THREE.Vector3(0, 1, 0);

  /**
   * Aligns an object whose local front faces -Z (like dragon_body, spider_body, and broom riders)
   * along (nextPos - currPos) with optional banking roll.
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
  // 1. QUIDDITCH PLAYERS ON WEAVING CURVES + GOLDEN SNITCH
  // =========================================================================
  const pitchCenter = new THREE.Vector3(-142, sampleHeight(-142, -62), -62);
  const pitchRot = 0.35;
  const cosR = Math.cos(pitchRot);
  const sinR = Math.sin(pitchRot);

  const broomMat = new THREE.MeshStandardMaterial({ color: '#4f331c', roughness: 0.8 });
  const twigMat = new THREE.MeshStandardMaterial({ color: '#7a5c32', roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#e2baa0', roughness: 0.7 });
  const gryffMat = new THREE.MeshStandardMaterial({ color: '#7a1f1f', roughness: 0.82 });
  const slythMat = new THREE.MeshStandardMaterial({ color: '#1e4a2d', roughness: 0.82 });

  const broomStickGeo = new THREE.CylinderGeometry(0.045, 0.045, 2.3, 6);
  broomStickGeo.rotateX(Math.PI / 2);
  const broomTailGeo = new THREE.ConeGeometry(0.18, 0.75, 6);
  broomTailGeo.rotateX(-Math.PI / 2);
  const torsoGeo = new THREE.CapsuleGeometry(0.2, 0.55, 4, 8);
  torsoGeo.rotateX(-0.6);
  const capeGeo = new THREE.PlaneGeometry(0.55, 0.95);
  capeGeo.rotateX(Math.PI * 0.42);
  const headGeo = new THREE.SphereGeometry(0.16, 8, 8);

  const flyers = [];
  for (let i = 0; i < 14; i++) {
    const isGryff = i < 7;
    const flyer = new THREE.Group();
    const stick = new THREE.Mesh(broomStickGeo, broomMat);
    const tail = new THREE.Mesh(broomTailGeo, twigMat);
    tail.position.z = 1.25;
    const robeMat = isGryff ? gryffMat : slythMat;
    const torso = new THREE.Mesh(torsoGeo, robeMat);
    torso.position.set(0, 0.42, -0.05);
    const cape = new THREE.Mesh(
      capeGeo,
      new THREE.MeshStandardMaterial({
        color: isGryff ? '#7a1f1f' : '#1e4a2d',
        side: THREE.DoubleSide,
        roughness: 0.85,
      }),
    );
    cape.position.set(0, 0.52, 0.45);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 0.86, -0.38);
    flyer.add(stick, tail, torso, cape, head);
    group.add(flyer);

    flyers.push({
      mesh: flyer,
      cape,
      phase: (i / 14) * Math.PI * 2,
      speed: 0.48 + (i % 5) * 0.11,
      rx: 8 + (i % 4) * 2.4,
      rz: 14 + (i % 3) * 4.5,
      alt: 6.5 + (i % 5) * 3.0,
      figureEight: i % 3 === 0,
      dir: i % 2 === 0 ? 1 : -1,
    });
  }

  const snitch = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 8, 8),
    new THREE.MeshStandardMaterial({
      color: '#ffd966',
      emissive: '#ffbe3b',
      emissiveIntensity: 1.6,
      metalness: 0.9,
      roughness: 0.2,
    }),
  );
  group.add(snitch);

  // =========================================================================
  // 2. SCULPTED HIGHLAND DRAGONS ON COLLISION-FREE SPLINE LOOPS
  // =========================================================================
  const wingTex = textures.dragonWing;
  const wingGeoL = new THREE.PlaneGeometry(7.8, 4.2, 6, 3);
  wingGeoL.rotateX(-Math.PI / 2);
  wingGeoL.translate(-3.9, 0, 0.6);
  const wPosL = wingGeoL.attributes.position;
  for (let i = 0; i < wPosL.count; i++) {
    const x = wPosL.getX(i);
    wPosL.setY(i, Math.sin((-x / 7.8) * Math.PI) * 0.45);
  }
  wingGeoL.computeVertexNormals();

  const wingGeoR = new THREE.PlaneGeometry(7.8, 4.2, 6, 3);
  wingGeoR.rotateX(-Math.PI / 2);
  wingGeoR.scale(-1, 1, 1);
  wingGeoR.translate(3.9, 0, 0.6);
  const wPosR = wingGeoR.attributes.position;
  for (let i = 0; i < wPosR.count; i++) {
    const x = wPosR.getX(i);
    wPosR.setY(i, Math.sin((x / 7.8) * Math.PI) * 0.45);
  }
  wingGeoR.computeVertexNormals();

  function buildDragon({ scaleColor, wingTint }) {
    const dGroup = new THREE.Group();
    const scaleMat = new THREE.MeshStandardMaterial({
      map: textures.cliffAlbedo,
      normalMap: textures.cliffNormal,
      color: scaleColor,
      roughness: 0.55,
      metalness: 0.22,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      map: wingTex,
      color: wingTint,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.62,
    });

    if (dragonBodyGeo) {
      const bodyMesh = new THREE.Mesh(dragonBodyGeo, scaleMat);
      bodyMesh.castShadow = true;
      dGroup.add(bodyMesh);
    }

    const wingLPivot = new THREE.Group();
    wingLPivot.position.set(-0.55, 0.35, -0.7);
    const wingL = new THREE.Mesh(wingGeoL, wingMat);
    wingL.castShadow = true;
    wingLPivot.add(wingL);

    const wingRPivot = new THREE.Group();
    wingRPivot.position.set(0.55, 0.35, -0.7);
    const wingR = new THREE.Mesh(wingGeoR, wingMat);
    wingR.castShadow = true;
    wingRPivot.add(wingR);

    dGroup.add(wingLPivot, wingRPivot);
    return { group: dGroup, wingLPivot, wingRPivot };
  }

  /**
   * Builds a safe CatmullRomCurve3 dragon flight path: pushes any waypoint out of
   * the castle keep exclusion cylinder (r > 72m around (-4, -14)) and keeps altitude >= terrain + 28m.
   */
  function buildSafeDragonCurve(rawPoints) {
    const castleX = -4;
    const castleZ = -14;
    const safePts = rawPoints.map(([x, y, z]) => {
      let sx = x;
      let sz = z;
      const dx = sx - castleX;
      const dz = sz - castleZ;
      const d = Math.hypot(dx, dz);
      if (d < 74 && y < 114) {
        const push = 74 / Math.max(1, d);
        sx = castleX + dx * push;
        sz = castleZ + dz * push;
      }
      const sy = Math.max(y, sampleHeight(sx, sz) + 28);
      return new THREE.Vector3(sx, sy, sz);
    });
    return new THREE.CatmullRomCurve3(safePts, true, 'catmullrom', 0.5);
  }

  // Sweeping figure-8 / valley-carving dragon loops (never circular, never clipping castle!)
  const dragon1Curve = buildSafeDragonCurve([
    [-110, 68, 95],
    [-40, 52, 138],
    [45, 64, 118],
    [108, 86, 48],
    [82, 108, -62],
    [12, 118, -110],
    [-85, 102, -95],
    [-148, 72, -18],
    [-95, 58, 38],
    [-128, 78, 74],
  ]);

  const dragon2Curve = buildSafeDragonCurve([
    [95, 76, -88],
    [136, 84, -12],
    [92, 62, 82],
    [-12, 48, 128],
    [-98, 74, 88],
    [-132, 92, -32],
    [-68, 114, -92],
    [28, 116, -98],
  ]);

  const dragons = [
    {
      ...buildDragon({ scaleColor: '#5c493c', wingTint: '#8a6b56' }),
      curve: dragon1Curve,
      speed: 0.026,
      offset: 0.08,
      flapSpeed: 3.1,
    },
    {
      ...buildDragon({ scaleColor: '#3f5a44', wingTint: '#5d8062' }),
      curve: dragon2Curve,
      speed: 0.023,
      offset: 0.55,
      flapSpeed: 2.8,
    },
  ];
  for (const d of dragons) {
    d.group.scale.setScalar(1.25);
    group.add(d.group);
  }

  // =========================================================================
  // 3. SCULPTED ACROMANTULA SPIDERS ON TREE-SAFE FOREST GLADE CURVES
  // =========================================================================
  const spiderMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    normalMap: textures.barkNormal,
    color: '#2e2622',
    roughness: 0.85,
  });
  const femurGeo = new THREE.CylinderGeometry(0.065, 0.045, 1.35, 6);
  femurGeo.translate(0, 0.65, 0);
  const tibiaGeo = new THREE.CylinderGeometry(0.045, 0.02, 1.75, 6);
  tibiaGeo.translate(0, -0.85, 0);

  function nudgeAwayFromObstacles(x, z) {
    let sx = x;
    let sz = z;
    // Keep away from Hagrid's Hut & garden wall (104.5, 49.5, r=14m)
    const hx = sx - 104.5;
    const hz = sz - 49.5;
    const hd = Math.hypot(hx, hz);
    if (hd < 15.5) {
      const k = 15.5 / Math.max(0.5, hd);
      sx = 104.5 + hx * k;
      sz = 49.5 + hz * k;
    }
    // Nudge clear of any nearby Forbidden Forest tree trunk
    for (let pass = 0; pass < 2; pass++) {
      for (const tp of treePositions) {
        const dx = sx - tp.x;
        const dz = sz - tp.z;
        const d = Math.hypot(dx, dz);
        if (d < 4.2) {
          const push = (4.2 - d) / Math.max(0.2, d);
          sx += dx * push;
          sz += dz * push;
        }
      }
    }
    return [sx, sz];
  }

  // Non-overlapping curving spider patrol territories inside the open forest glade
  const spiderPaths = [
    [[119, 39], [124, 35], [128, 41], [125, 47], [119, 45]],
    [[134, 36], [141, 35], [145, 41], [140, 45], [134, 42]],
    [[138, 50], [145, 49], [148, 56], [142, 60], [137, 56]],
    [[122, 54], [129, 53], [132, 60], [126, 63], [120, 59]],
    [[129, 44], [134, 45], [136, 51], [131, 52], [127, 48]],
  ];
  const spiderScales = [1.05, 1.25, 0.9, 1.1, 0.95];
  const spiderSpeeds = [0.075, 0.064, 0.085, 0.07, 0.08];

  // Single InstancedMesh for ALL 80 spider leg segments (cuts 80 draw calls -> 1!)
  const legSegGeo = new THREE.CylinderGeometry(0.055, 0.025, 1.0, 5);
  legSegGeo.translate(0, 0.5, 0);
  const legInst = new THREE.InstancedMesh(legSegGeo, spiderMat, spiderPaths.length * 16);
  legInst.frustumCulled = false;
  group.add(legInst);

  const legDummy = new THREE.Object3D();
  const spiders = [];
  for (let i = 0; i < spiderPaths.length; i++) {
    const sGroup = new THREE.Group();
    if (spiderBodyGeo) {
      const body = new THREE.Mesh(spiderBodyGeo, spiderMat);
      body.castShadow = true;
      sGroup.add(body);
    }

    const legs = [];
    for (let l = 0; l < 8; l++) {
      const side = l < 4 ? -1 : 1;
      const idx = l % 4;
      const coxa = new THREE.Group();
      coxa.position.set(side * 0.35, 0.25, -0.35 + idx * 0.25);

      const femurEnd = new THREE.Object3D();
      femurEnd.position.set(0, 1.32, 0);
      const femurPivot = new THREE.Group();
      femurPivot.rotation.z = side * -1.05;
      femurPivot.rotation.x = (idx - 1.5) * 0.34;
      femurPivot.add(femurEnd);
      coxa.add(femurPivot);

      const tibiaPivot = new THREE.Group();
      tibiaPivot.rotation.z = side * 1.4;
      const tibiaTip = new THREE.Object3D();
      tibiaTip.position.set(0, -1.72, 0);
      tibiaPivot.add(tibiaTip);
      femurEnd.add(tibiaPivot);

      sGroup.add(coxa);
      legs.push({
        coxa,
        femurPivot,
        femurEnd,
        tibiaPivot,
        tibiaTip,
        side,
        idx,
        baseInstIdx: (i * 8 + l) * 2,
      });
    }

    const pts = spiderPaths[i].map(([px, pz]) => {
      const [sx, sz] = nudgeAwayFromObstacles(px, pz);
      return new THREE.Vector3(sx, 0, sz);
    });
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);

    const sc = spiderScales[i];
    sGroup.scale.setScalar(sc);
    group.add(sGroup);
    spiders.push({
      group: sGroup,
      legs,
      curve,
      scale: sc,
      speed: spiderSpeeds[i],
      phase: i * 0.21,
    });
  }

  // =========================================================================
  // 4. WHOMPING WILLOW (Bark trunk + alpha-tested weeping willow_branch.png)
  // =========================================================================
  const wwX = 72;
  const wwZ = 38;
  const wwY = sampleHeight(wwX, wwZ);
  const willowGroup = new THREE.Group();
  willowGroup.position.set(wwX, wwY, wwZ);

  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    normalMap: textures.barkNormal,
    roughness: 0.94,
  });
  const willowCurtainMat = new THREE.MeshStandardMaterial({
    map: textures.willowBranch,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.88,
  });

  const wwTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 1.45, 5.2, 9), barkMat);
  wwTrunk.position.y = 2.4;
  wwTrunk.rotation.z = 0.12;
  wwTrunk.castShadow = true;
  willowGroup.add(wwTrunk);

  const willowBranches = [];
  const curtainGeo = new THREE.PlaneGeometry(4.4, 5.2);
  curtainGeo.translate(0, -2.4, 0);
  for (let b = 0; b < 8; b++) {
    const a = (b / 8) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * 0.35, 4.4, Math.sin(a) * 0.35);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.32, 4.6, 6), barkMat);
    arm.position.y = 1.9;
    arm.rotation.z = 0.78;
    const curtain1 = new THREE.Mesh(curtainGeo, willowCurtainMat);
    curtain1.position.set(-2.5, 3.8, 0);
    const curtain2 = new THREE.Mesh(curtainGeo, willowCurtainMat);
    curtain2.position.set(-2.5, 3.8, 0);
    curtain2.rotation.y = Math.PI / 2;
    pivot.rotation.y = a;
    pivot.add(arm, curtain1, curtain2);
    willowGroup.add(pivot);
    willowBranches.push({ pivot, phase: b * 1.1 });
  }
  group.add(willowGroup);

  function evalQuidditchPos(f, t, outVec) {
    const lx = f.figureEight ? Math.sin(t) * f.rx : Math.sin(t) * f.rx + Math.sin(t * 2.0) * 2.4;
    const lz = f.figureEight ? Math.sin(t * 2.0) * (f.rz * 0.65) : Math.cos(t * 0.9) * f.rz;
    const ly = f.alt + Math.sin(t * 2.1 + f.phase) * 2.8;
    outVec.set(
      pitchCenter.x + lx * cosR - lz * sinR,
      pitchCenter.y + ly,
      pitchCenter.z + lx * sinR + lz * cosR,
    );
  }

  return {
    group,
    update(dt, elapsed) {
      // 1. Quidditch flyers (strictly forward along -Z with banking)
      for (const f of flyers) {
        const t = elapsed * f.speed * f.dir + f.phase;
        evalQuidditchPos(f, t, _curr);
        evalQuidditchPos(f, t + 0.04 * f.dir, _next);
        evalQuidditchPos(f, t + 0.08 * f.dir, _ahead);

        _dir.subVectors(_next, _curr).normalize();
        _dirNext.subVectors(_ahead, _next).normalize();
        const turnCross = _dir.x * _dirNext.z - _dir.z * _dirNext.x;
        const bank = THREE.MathUtils.clamp(turnCross * 4.5, -0.55, 0.55);

        f.mesh.position.copy(_curr);
        orientMinusZForward(f.mesh, _curr, _next, bank);
        f.cape.rotation.x = Math.PI * 0.42 + Math.sin(elapsed * 9.0 + f.phase) * 0.14;
      }

      const st = elapsed * 2.1;
      const sx = Math.sin(st * 1.7) * 11;
      const sz = Math.cos(st * 1.3) * 22;
      snitch.position.set(
        pitchCenter.x + sx * cosR - sz * sinR,
        pitchCenter.y + 12 + Math.sin(st * 2.9) * 4.5,
        pitchCenter.z + sx * sinR + sz * cosR,
      );

      // 2. Dragons soaring forward along organic splines with turn banking
      for (const d of dragons) {
        const u = (elapsed * d.speed + d.offset) % 1;
        const uNext = (u + 0.006) % 1;
        const uAhead = (u + 0.012) % 1;

        d.curve.getPointAt(u, _curr);
        d.curve.getPointAt(uNext, _next);
        d.curve.getPointAt(uAhead, _ahead);

        _dir.subVectors(_next, _curr).normalize();
        _dirNext.subVectors(_ahead, _next).normalize();
        const turnCross = _dir.x * _dirNext.z - _dir.z * _dirNext.x;
        const bank = THREE.MathUtils.clamp(turnCross * 9.0, -0.52, 0.52);

        d.group.position.copy(_curr);
        orientMinusZForward(d.group, _curr, _next, bank);

        const flap = Math.sin(elapsed * d.flapSpeed + d.offset * 10) * 0.56;
        d.wingLPivot.rotation.z = -flap;
        d.wingRPivot.rotation.z = flap;
      }

      // 3. Acromantula Spiders scuttling forward along forest glade curves
      const _pA = _curr;
      const _pB = _next;
      const _pC = _ahead;

      for (const s of spiders) {
        const u = (elapsed * s.speed + s.phase) % 1;
        const uNext = (u + 0.012) % 1;

        s.curve.getPointAt(u, _pA);
        s.curve.getPointAt(uNext, _pB);
        _pA.y = sampleHeight(_pA.x, _pA.z) + 0.72 * s.scale;
        _pB.y = sampleHeight(_pB.x, _pB.z) + 0.72 * s.scale;

        s.group.position.copy(_pA);
        orientMinusZForward(s.group, _pA, _pB, 0);
        s.group.updateMatrixWorld(true);

        for (const leg of s.legs) {
          const gait = Math.sin(elapsed * 10.5 + leg.idx * 1.5 + (leg.side > 0 ? Math.PI : 0));
          leg.coxa.rotation.y = gait * 0.25;
          leg.coxa.rotation.z = leg.side * (0.08 + Math.max(0, gait) * 0.14);
          leg.tibiaPivot.rotation.z = leg.side * (1.4 + gait * 0.14);
          leg.coxa.updateMatrixWorld(true);

          leg.coxa.getWorldPosition(_pA);
          leg.femurEnd.getWorldPosition(_pB);
          leg.tibiaTip.getWorldPosition(_pC);

          // Femur segment instance
          _dir.subVectors(_pB, _pA);
          const lenF = _dir.length();
          legDummy.position.copy(_pA);
          legDummy.quaternion.setFromUnitVectors(_upVec, _dir.multiplyScalar(1 / Math.max(1e-4, lenF)));
          legDummy.scale.set(s.scale, lenF, s.scale);
          legDummy.updateMatrix();
          legInst.setMatrixAt(leg.baseInstIdx, legDummy.matrix);

          // Tibia segment instance
          _dir.subVectors(_pC, _pB);
          const lenT = _dir.length();
          legDummy.position.copy(_pB);
          legDummy.quaternion.setFromUnitVectors(_upVec, _dir.multiplyScalar(1 / Math.max(1e-4, lenT)));
          legDummy.scale.set(s.scale * 0.75, lenT, s.scale * 0.75);
          legDummy.updateMatrix();
          legInst.setMatrixAt(leg.baseInstIdx + 1, legDummy.matrix);
        }
      }
      legInst.instanceMatrix.needsUpdate = true;

      // 4. Whomping Willow whipping branches
      for (const b of willowBranches) {
        b.pivot.rotation.x = Math.sin(elapsed * 1.7 + b.phase) * 0.26;
        b.pivot.rotation.z = Math.cos(elapsed * 1.3 + b.phase) * 0.22;
      }
    },
  };
}
