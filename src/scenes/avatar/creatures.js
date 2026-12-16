import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createWoodspriteParticles } from './shaders.js';

/**
 * Loads sculpted banshee_ikran.glb and animates:
 * - 8 iridescent Mountain Banshees (Ikran) with 4-wing articulation on collision-free
 *   CatmullRomCurve3 loops weaving between the Floating Hallelujah Mountains
 * - 1 larger crimson-gold Great Leonopteryx (Toruk) soaring above the valley & lagoon
 * - 480 floating additive glowing Woodsprite (Atokirina) particles around the Tree of Souls
 */
export async function buildPandoraCreatures({
  textures,
  sampleHeight,
  monolithObstacles = [],
  meta,
  atmoCfg,
}) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const bansheeGltf = await gltfLoader.loadAsync('./models/banshee_ikran.glb');
  let bansheeGeo = null;
  bansheeGltf.scene.traverse((c) => {
    if (c.isMesh && !bansheeGeo) {
      bansheeGeo = c.geometry;
      if (!bansheeGeo.attributes.normal) bansheeGeo.computeVertexNormals();
    }
  });

  // Reusable scratch vectors (zero per-frame allocations)
  const _curr = new THREE.Vector3();
  const _next = new THREE.Vector3();
  const _ahead = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _dirNext = new THREE.Vector3();

  /**
   * Aligns an object whose local forward axis is -Z along (nextPos - currPos)
   * with aerodynamic banking roll.
   */
  function orientMinusZForward(obj, currPos, nextPos, bank = 0) {
    _dir.subVectors(nextPos, currPos);
    const len = _dir.length();
    if (len < 1e-5) return;
    _dir.multiplyScalar(1 / len);
    const yaw = Math.atan2(-_dir.x, -_dir.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(_dir.y, -0.92, 0.92));
    obj.rotation.set(pitch, yaw, bank, 'YXZ');
  }

  // Build cambered right/left wing pairs with leading-edge spar facing -Z
  function makeWingGeo(span, chord, isLeft) {
    const geo = new THREE.PlaneGeometry(span, chord, 7, 3);
    geo.rotateX(-Math.PI / 2);
    geo.translate(isLeft ? -span * 0.5 : span * 0.5, 0, chord * 0.28);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = Math.abs(x) / span; // 0 at body root, 1 at outer wingtip
      // Graceful swept dihedral camber & slight backward sweep toward tip
      const camber = Math.sin(t * Math.PI) * 0.34 * (span / 5.5);
      pos.setY(i, pos.getY(i) + camber);
      pos.setZ(i, pos.getZ(i) + t * t * (chord * 0.45));
      if (isLeft) {
        uv.setX(i, 1.0 - uv.getX(i));
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  const frontWingR = makeWingGeo(5.6, 2.5, false);
  const frontWingL = makeWingGeo(5.6, 2.5, true);
  const hindWingR = makeWingGeo(2.5, 1.25, false);
  const hindWingL = makeWingGeo(2.5, 1.25, true);

  const sharedWingUniforms = { uBioGlow: { value: atmoCfg.bioGlow } };

  function createWingMaterial({ tint, isToruk = false }) {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.bansheeWing,
      color: tint,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.52,
      metalness: 0.14,
    });

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, sharedWingUniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uBioGlow;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           ${
             isToruk
               ? `
           // Remap wing hues into fiery crimson-scarlet, gold bands & obsidian spars for Toruk
           float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
           float band = smoothstep(0.32, 0.72, diffuseColor.r + diffuseColor.g * 0.35);
           vec3 scarlet = vec3(0.86, 0.11, 0.06);
           vec3 gold = vec3(1.0, 0.68, 0.12);
           vec3 obsidian = vec3(0.08, 0.05, 0.07);
           diffuseColor.rgb = mix(obsidian, mix(scarlet, gold, band), smoothstep(0.18, 0.68, lum));`
               : ''
           }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float edgeGlow = smoothstep(0.45, 0.85, diffuseColor.b + diffuseColor.g * 0.5);
           totalEmissiveRadiance += ${
             isToruk
               ? 'vec3(1.0, 0.35, 0.08) * smoothstep(0.4, 0.85, diffuseColor.r) * (0.18 + uBioGlow * 0.35)'
               : 'diffuseColor.rgb * edgeGlow * (0.12 + uBioGlow * 0.55)'
           };`,
        );
    };
    mat.customProgramCacheKey = () => `avatar_wing_${isToruk ? 'toruk' : 'ikran'}_v1`;
    return mat;
  }

  function buildBanshee({ bodyColor, wingTint, isToruk = false }) {
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.48,
      metalness: 0.18,
    });

    if (bansheeGeo) {
      const bodyMesh = new THREE.Mesh(bansheeGeo, bodyMat);
      bodyMesh.castShadow = true;
      root.add(bodyMesh);
    }

    if (isToruk) {
      // Extra towering crimson-gold head crest & lower crest blade for Great Leonopteryx
      const crestMat = new THREE.MeshStandardMaterial({
        color: '#ff9e22',
        emissive: '#7a1204',
        emissiveIntensity: 0.35,
        roughness: 0.42,
      });
      const crestBlade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.35, 6), crestMat);
      crestBlade.rotation.x = 1.05;
      crestBlade.position.set(0, 0.72, -1.65);
      const lowerBlade = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.95, 6), crestMat);
      lowerBlade.rotation.x = -1.95;
      lowerBlade.position.set(0, 0.02, -1.92);
      root.add(crestBlade, lowerBlade);
    }

    const wingMat = createWingMaterial({ tint: wingTint, isToruk });

    const wingLPivot = new THREE.Group();
    wingLPivot.position.set(-0.34, 0.24, -0.52);
    const wl = new THREE.Mesh(frontWingL, wingMat);
    wl.castShadow = true;
    wingLPivot.add(wl);

    const wingRPivot = new THREE.Group();
    wingRPivot.position.set(0.34, 0.24, -0.52);
    const wr = new THREE.Mesh(frontWingR, wingMat);
    wr.castShadow = true;
    wingRPivot.add(wr);

    const hindLPivot = new THREE.Group();
    hindLPivot.position.set(-0.22, 0.08, 0.85);
    hindLPivot.add(new THREE.Mesh(hindWingL, wingMat));

    const hindRPivot = new THREE.Group();
    hindRPivot.position.set(0.22, 0.08, 0.85);
    hindRPivot.add(new THREE.Mesh(hindWingR, wingMat));

    root.add(wingLPivot, wingRPivot, hindLPivot, hindRPivot);
    return { group: root, wingLPivot, wingRPivot, hindLPivot, hindRPivot };
  }

  const treeOrigin = meta.treeOfSouls || { x: 0, y: 4.8, z: 8 };

  /**
   * Pushes a point safely clear of every Floating Hallelujah Monolith, the Tree of Souls,
   * and ground terrain so soaring Banshees and Toruk never clip geometry.
   */
  function pushPointSafe(pt, margin = 11.0) {
    for (let pass = 0; pass < 3; pass++) {
      // Keep clear of Tree of Souls canopy
      const dxT = pt.x - treeOrigin.x;
      const dzT = pt.z - treeOrigin.z;
      const distT = Math.hypot(dxT, dzT);
      if (distT < 24 && pt.y < 32) {
        const k = 24 / Math.max(0.5, distT);
        pt.x = treeOrigin.x + dxT * k;
        pt.z = treeOrigin.z + dzT * k;
      }

      // Keep clear of all 10 Floating Hallelujah Monoliths
      for (const m of monolithObstacles) {
        if (pt.y >= m.bottomY - 6.0 && pt.y <= m.topY + 12.0) {
          const dx = pt.x - m.x;
          const dz = pt.z - m.z;
          const dist = Math.hypot(dx, dz);
          const safeR = m.radius + margin;
          if (dist < safeR) {
            if (pt.y > m.topY - 3.5) {
              pt.y = m.topY + 13.0;
            } else {
              const push = safeR / Math.max(0.5, dist);
              pt.x = m.x + dx * push;
              pt.z = m.z + dz * push;
            }
          }
        }
      }

      const groundMin = Math.max(6.5, sampleHeight(pt.x, pt.z) + 10.5);
      if (pt.y < groundMin) pt.y = groundMin;
    }
    return pt;
  }

  function buildSafeFlightCurve(rawPoints, margin = 11.0) {
    const pts = rawPoints.map(([x, y, z]) => pushPointSafe(new THREE.Vector3(x, y, z), margin));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);

    // Secondary spline verification pass: nudge closest waypoint if curve sags into a monolith
    for (let iter = 0; iter < 2; iter++) {
      let adjusted = false;
      for (let s = 0; s < 64; s++) {
        const sample = curve.getPointAt(s / 64);
        const beforeY = sample.y;
        const beforeX = sample.x;
        const beforeZ = sample.z;
        pushPointSafe(sample, margin);
        if (
          Math.abs(sample.x - beforeX) > 0.2 ||
          Math.abs(sample.y - beforeY) > 0.2 ||
          Math.abs(sample.z - beforeZ) > 0.2
        ) {
          // Find nearest control point and shift it outward
          let bestIdx = 0;
          let bestD = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const d = pts[i].distanceToSquared(sample);
            if (d < bestD) {
              bestD = d;
              bestIdx = i;
            }
          }
          pts[bestIdx].add(new THREE.Vector3(sample.x - beforeX, sample.y - beforeY, sample.z - beforeZ));
          pushPointSafe(pts[bestIdx], margin);
          adjusted = true;
        }
      }
      if (!adjusted) break;
    }
    return new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  }

  // 8 Mountain Banshees weaving across distinct corridors between floating peaks & lagoon
  const bansheePalettes = [
    { body: '#1f7a8c', wing: '#8ff2ff' },
    { body: '#276a9c', wing: '#ffd28a' },
    { body: '#4a3d8a', wing: '#9bf5e8' },
    { body: '#1c7c64', wing: '#b8ffda' },
    { body: '#355496', wing: '#8ce6ff' },
    { body: '#6e3a7a', wing: '#f2b8ff' },
    { body: '#1e6e78', wing: '#ffe29e' },
    { body: '#287a58', wing: '#9af5ff' },
  ];

  const bansheeRoutes = [
    [[-32, 34, 48], [28, 38, 42], [46, 52, -16], [10, 62, -62], [-34, 50, -40], [-48, 36, 12]],
    [[68, 66, 36], [34, 74, -22], [2, 82, -78], [-58, 72, -48], [-52, 54, 18], [16, 48, 64]],
    [[-104, 24, -42], [-66, 32, -8], [-12, 26, 44], [52, 36, 32], [38, 48, -32], [-44, 42, -52]],
    [[96, 60, -56], [42, 70, -82], [-22, 84, -98], [-88, 74, -64], [-72, 52, -10], [18, 44, -18]],
    [[-118, 64, 18], [-64, 62, 68], [14, 58, 76], [76, 62, 52], [58, 72, -12], [-28, 68, -22]],
    [[48, 86, -42], [-8, 92, -88], [-68, 88, -62], [-78, 72, 16], [-18, 62, 42], [62, 74, 14]],
    [[-48, 28, 78], [24, 24, 72], [54, 34, 18], [18, 44, -44], [-42, 38, -28], [-66, 32, 32]],
    [[118, 52, 12], [72, 46, 74], [-8, 44, 96], [-84, 52, 76], [-54, 64, 10], [42, 58, -14]],
  ];

  const flyers = [];
  for (let i = 0; i < 8; i++) {
    const pal = bansheePalettes[i];
    const rig = buildBanshee({ bodyColor: pal.body, wingTint: pal.wing, isToruk: false });
    const sc = 0.92 + (i % 3) * 0.14;
    rig.group.scale.setScalar(sc);
    group.add(rig.group);
    flyers.push({
      ...rig,
      curve: buildSafeFlightCurve(bansheeRoutes[i], 10.5),
      speed: 0.032 + (i % 4) * 0.005,
      offset: (i * 0.13) % 1.0,
      flapSpeed: 3.4 + (i % 3) * 0.45,
      flapAmp: 0.46,
    });
  }

  // 1 Majestic Crimson-Gold Great Leonopteryx (Toruk) soaring high between the peaks
  const torukRig = buildBanshee({
    bodyColor: '#9e1912',
    wingTint: '#ffffff',
    isToruk: true,
  });
  torukRig.group.scale.setScalar(2.05);
  group.add(torukRig.group);

  const torukCurve = buildSafeFlightCurve(
    [
      [-36, 72, 48],
      [42, 68, 36],
      [54, 76, -34],
      [2, 86, -86],
      [-56, 78, -46],
      [-64, 64, 14],
    ],
    14.5,
  );
  flyers.push({
    ...torukRig,
    curve: torukCurve,
    speed: 0.022,
    offset: 0.18,
    flapSpeed: 2.35,
    flapAmp: 0.38,
  });

  // 480 Floating Additive Glowing Woodsprites (Atokirina) around the Tree of Souls
  const woodsprites = createWoodspriteParticles(480, treeOrigin);
  woodsprites.setAtmosphere(atmoCfg);
  group.add(woodsprites.points);

  return {
    group,
    setAtmosphere(cfg) {
      sharedWingUniforms.uBioGlow.value = cfg.bioGlow;
      woodsprites.setAtmosphere(cfg);
    },
    update(dt, elapsed) {
      for (let i = 0; i < flyers.length; i++) {
        const f = flyers[i];
        const u = (elapsed * f.speed + f.offset) % 1;
        const uNext = (u + 0.006) % 1;
        const uAhead = (u + 0.012) % 1;

        f.curve.getPointAt(u, _curr);
        f.curve.getPointAt(uNext, _next);
        f.curve.getPointAt(uAhead, _ahead);

        _dir.subVectors(_next, _curr).normalize();
        _dirNext.subVectors(_ahead, _next).normalize();
        const turnCross = _dir.x * _dirNext.z - _dir.z * _dirNext.x;
        const bank = THREE.MathUtils.clamp(turnCross * 8.5, -0.58, 0.58);

        f.group.position.copy(_curr);
        orientMinusZForward(f.group, _curr, _next, bank);

        // Occasional soaring glide interspersed with rhythmic wingbeats
        const glideMix = 0.68 + 0.32 * Math.sin(elapsed * 0.55 + i * 1.4);
        const flap = Math.sin(elapsed * f.flapSpeed + f.offset * 12.0) * f.flapAmp * glideMix;
        f.wingLPivot.rotation.z = -flap;
        f.wingRPivot.rotation.z = flap;
        f.hindLPivot.rotation.z = -flap * 0.65;
        f.hindRPivot.rotation.z = flap * 0.65;
      }

      woodsprites.update(elapsed);
    },
  };
}
