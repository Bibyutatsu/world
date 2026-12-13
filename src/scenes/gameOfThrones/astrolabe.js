import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function createSunCoronaTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 248, 220, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 206, 112, 0.85)');
  g.addColorStop(0.55, 'rgba(240, 142, 46, 0.25)');
  g.addColorStop(1.0, 'rgba(200, 95, 20, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCartoucheTexture(text = 'GAME OF THRONES') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3c2a12';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e2b659';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#f2cc78';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mergeTransformed(items) {
  const list = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (const { geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } of items) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(x, y, z);
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    mat4.compose(pos, quat, scale);
    g.applyMatrix4(mat4);
    list.push(g);
    geo.dispose();
  }
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return merged;
}

/**
 * Builds the iconic Game of Thrones Armillary Sun Astrolabe suspended high above
 * the Narrow Sea:
 * - Glowing filigree sun sphere + radial corona + 40-blade starburst crown
 * - Merged filigree cage + diagonal brass gnomon spear
 * - 4 counter-rotating engraved relief rings (merged brass rails/rims for low draw calls!)
 * - Upper-hemisphere overhead meridian cradle arches (never clip below sea or block camera)
 */
export function buildGotAstrolabe({ textures }) {
  const root = new THREE.Group();

  const coreGroup = new THREE.Group();
  coreGroup.position.set(-28, 94, 0);
  root.add(coreGroup);

  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#dfa94c'),
    roughness: 0.24,
    metalness: 0.9,
  });

  const darkBronzeMat = new THREE.MeshStandardMaterial({
    map: textures.rustAlbedo,
    normalMap: textures.rustNormal,
    roughnessMap: textures.rustRoughness,
    color: new THREE.Color('#7a592b'),
    roughness: 0.42,
    metalness: 0.78,
  });

  const reliefMat = new THREE.MeshStandardMaterial({
    map: textures.astrolabeRelief,
    normalMap: textures.astrolabeNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.34,
    metalness: 0.84,
    side: THREE.DoubleSide,
  });

  const sunCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff4cf'),
    emissive: new THREE.Color('#ffaa38'),
    emissiveIntensity: 3.4,
    roughness: 0.15,
  });

  // 1. Glowing Sun Core + Corona + PointLight
  const sunSphere = new THREE.Mesh(new THREE.SphereGeometry(3.9, 20, 16), sunCoreMat);
  coreGroup.add(sunSphere);

  const coronaTex = createSunCoronaTexture();
  const coronaSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: coronaTex,
      color: new THREE.Color('#ffd076'),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  coronaSprite.scale.set(26, 26, 1);
  coreGroup.add(coronaSprite);

  const sunLight = new THREE.PointLight('#ffbd5c', 420, 260, 1.15);
  coreGroup.add(sunLight);

  // Merge 3 filigree cage rings + diagonal gnomon spear into 1 single mesh!
  const cageParts = [
    { geo: new THREE.CylinderGeometry(0.16, 0.28, 42, 10), rx: 0.45, ry: 0.25, rz: 0.82 },
  ];
  for (let i = 0; i < 3; i++) {
    cageParts.push({
      geo: new THREE.TorusGeometry(4.9, 0.22, 8, 44),
      rx: i === 1 ? Math.PI / 2 : 0.4,
      ry: i === 2 ? Math.PI / 2 : 0.2,
      rz: i * 0.7,
    });
  }
  coreGroup.add(new THREE.Mesh(mergeTransformed(cageParts), brassMat));

  // 2. Double-Tiered 40-Blade Starburst Crown (1 InstancedMesh)
  const rayCount = 40;
  const rayGeo = new THREE.ConeGeometry(0.88, 10.5, 4);
  rayGeo.translate(0, 5.25, 0);
  const rayInst = new THREE.InstancedMesh(rayGeo, brassMat, rayCount);
  const dummy = new THREE.Object3D();
  const starburstGroup = new THREE.Group();
  starburstGroup.rotation.set(0.32, 0.2, 0.14);

  for (let i = 0; i < rayCount; i++) {
    const a = (i / rayCount) * Math.PI * 2;
    const tierOffset = i % 2 === 0 ? 0.0 : 0.16;
    const lenScale = i % 2 === 0 ? 1.12 : 0.8;
    dummy.position.set(Math.cos(a) * 4.9, Math.sin(a) * 4.9, tierOffset);
    dummy.rotation.set(0, 0, a - Math.PI / 2);
    dummy.scale.set(0.85, lenScale, 0.35);
    dummy.updateMatrix();
    rayInst.setMatrixAt(i, dummy.matrix);
  }
  rayInst.instanceMatrix.needsUpdate = true;
  starburstGroup.add(rayInst);
  coreGroup.add(starburstGroup);

  // 3. Four Counter-Rotating Engraved Historical Armillary Bands (compact r<=25.5 so never clips sea!)
  const bandSpecs = [
    { r: 15.0, h: 2.0, tiltX: 0.55, tiltZ: 0.25, speedY: 0.19, speedX: 0.05 },
    { r: 18.4, h: 2.3, tiltX: -0.48, tiltZ: 0.62, speedY: -0.15, speedX: -0.04 },
    { r: 22.0, h: 2.5, tiltX: 0.85, tiltZ: -0.35, speedY: 0.12, speedX: 0.03 },
    { r: 25.5, h: 2.8, tiltX: 0.2, tiltZ: -0.74, speedY: -0.09, speedX: 0.025 },
  ];

  const bandGroups = [];
  bandSpecs.forEach((cfg, idx) => {
    const bg = new THREE.Group();
    bg.rotation.set(cfg.tiltX, idx * 0.9, cfg.tiltZ);

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(cfg.r, cfg.r, cfg.h, 64, 1, true),
      reliefMat,
    );
    bg.add(band);

    // Merge both brass edge rails + both medallion discs & rims into 1 single brass mesh per band!
    const brassItems = [];
    for (const sy of [-1, 1]) {
      brassItems.push({
        geo: new THREE.TorusGeometry(cfg.r, 0.21, 8, 64),
        y: sy * (cfg.h * 0.5),
        rx: Math.PI / 2,
      });
    }
    for (let m = 0; m < 2; m++) {
      const a = m * Math.PI + idx * 0.7;
      const mx = Math.cos(a) * (cfg.r + 0.24);
      const mz = Math.sin(a) * (cfg.r + 0.24);
      brassItems.push({
        geo: new THREE.CylinderGeometry(1.35, 1.35, 0.42, 14),
        x: mx,
        z: mz,
        ry: -a,
        rz: Math.PI / 2,
      });
      brassItems.push({
        geo: new THREE.TorusGeometry(1.48, 0.17, 6, 18),
        x: mx,
        z: mz,
        ry: -a + Math.PI / 2,
      });
    }
    bg.add(new THREE.Mesh(mergeTransformed(brassItems), brassMat));

    if (idx === bandSpecs.length - 1) {
      const plaqueTex = createCartoucheTexture('GAME OF THRONES');
      const plaqueMat = new THREE.MeshStandardMaterial({
        map: plaqueTex,
        emissiveMap: plaqueTex,
        emissive: new THREE.Color('#c89336'),
        emissiveIntensity: 0.35,
        roughness: 0.32,
        metalness: 0.75,
      });
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(8.0, 2.0, 0.52), plaqueMat);
      plaque.position.set(0, 0, cfg.r + 0.32);
      bg.add(plaque);
    }

    coreGroup.add(bg);
    bandGroups.push({ group: bg, ...cfg });
  });

  // 4. Two Overhead Upper-Hemisphere Meridian Cradle Arches (framed behind horizon so they never sweep past camera)
  const overheadCradle = new THREE.Group();
  overheadCradle.position.y = 15.0;
  const cradleItems = [
    { geo: new THREE.TorusGeometry(214, 1.55, 10, 84, Math.PI), ry: 0.12, rx: -0.22 },
    { geo: new THREE.TorusGeometry(216, 1.35, 10, 84, Math.PI), ry: -0.58, rx: -0.32 },
  ];
  overheadCradle.add(new THREE.Mesh(mergeTransformed(cradleItems), darkBronzeMat));
  root.add(overheadCradle);

  return {
    group: root,
    corePosition: coreGroup.position,
    setAtmosphere(cfg) {
      sunCoreMat.emissive.copy(cfg.sunGlow);
      coronaSprite.material.color.copy(cfg.sunGlow);
      sunLight.color.copy(cfg.sunGlow);
      sunLight.intensity = cfg.key === 'night' ? 210 : 420;
    },
    update(dt, elapsed) {
      starburstGroup.rotation.z += dt * 0.12;
      starburstGroup.rotation.y = Math.sin(elapsed * 0.22) * 0.18;
      for (const b of bandGroups) {
        b.group.rotation.y += dt * b.speedY;
        b.group.rotation.x += dt * b.speedX * 0.25;
      }
      overheadCradle.rotation.y = Math.sin(elapsed * 0.12) * 0.08;
    },
  };
}
