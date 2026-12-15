import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function createEvenstarGlowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 252, 232, 1.0)');
  g.addColorStop(0.24, 'rgba(255, 218, 128, 0.82)');
  g.addColorStop(0.55, 'rgba(232, 165, 62, 0.24)');
  g.addColorStop(1.0, 'rgba(200, 110, 30, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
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
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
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
 * Builds the overhead Celestial Star-Compass & Tengwar Ring Halo suspended
 * high above Middle-earth, framing panoramic views without obscuring landmarks.
 */
export function buildCelestialRing({ textures }) {
  const root = new THREE.Group();
  const coreGroup = new THREE.Group();
  coreGroup.position.set(-14, 108, -8);
  root.add(coreGroup);

  const goldMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#e5b44f'),
    roughness: 0.22,
    metalness: 0.92,
  });

  const mithrilMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#cfdbe6'),
    roughness: 0.24,
    metalness: 0.90,
  });

  const tengwarMat = new THREE.MeshStandardMaterial({
    map: textures.ringTengwar,
    normalMap: textures.ringNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    emissiveMap: textures.ringTengwar,
    emissive: new THREE.Color('#f3be5a'),
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.88,
    side: THREE.DoubleSide,
  });

  const starCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff9e6'),
    emissive: new THREE.Color('#ffd47a'),
    emissiveIntensity: 2.8,
    roughness: 0.12,
  });

  // 1. Evenstar Crystal Core + Corona + Ambient PointLight
  const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), starCoreMat);
  coreGroup.add(starCore);

  const haloTex = createEvenstarGlowTexture();
  const haloSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: haloTex,
      color: new THREE.Color('#ffd88a'),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  haloSprite.scale.set(22, 22, 1);
  coreGroup.add(haloSprite);

  const haloLight = new THREE.PointLight('#ffd27a', 360, 260, 1.15);
  coreGroup.add(haloLight);

  // 2. 8-Pointed Star of Eärendil Compass Rose surrounding the core
  const starRays = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const isMajor = i % 2 === 0;
    const len = isMajor ? 11.5 : 7.2;
    const geo = new THREE.ConeGeometry(isMajor ? 0.65 : 0.42, len, 4);
    geo.translate(0, len * 0.5 + 2.8, 0);
    starRays.push({ geo, rz: a - Math.PI / 2 });
  }
  const starCompass = new THREE.Mesh(mergeTransformed(starRays), mithrilMat);
  coreGroup.add(starCompass);

  // 3. Counter-Rotating One Ring Tengwar Bands + Mithril Meridian Ring
  const innerRing = new THREE.Group();
  innerRing.rotation.set(0.38, 0.2, 0.24);
  const innerBand = new THREE.Mesh(new THREE.CylinderGeometry(16.5, 16.5, 2.8, 72, 1, true), tengwarMat);
  const innerRails = new THREE.Mesh(
    mergeTransformed([
      { geo: new THREE.TorusGeometry(16.5, 0.24, 8, 72), y: 1.4, rx: Math.PI / 2 },
      { geo: new THREE.TorusGeometry(16.5, 0.24, 8, 72), y: -1.4, rx: Math.PI / 2 },
    ]),
    goldMat,
  );
  innerRing.add(innerBand, innerRails);
  coreGroup.add(innerRing);

  const outerRing = new THREE.Group();
  outerRing.rotation.set(-0.42, -0.35, 0.52);
  const outerBand = new THREE.Mesh(new THREE.CylinderGeometry(24.5, 24.5, 2.2, 84, 1, true), tengwarMat);
  const outerRails = new THREE.Mesh(
    mergeTransformed([
      { geo: new THREE.TorusGeometry(24.5, 0.22, 8, 84), y: 1.1, rx: Math.PI / 2 },
      { geo: new THREE.TorusGeometry(24.5, 0.22, 8, 84), y: -1.1, rx: Math.PI / 2 },
    ]),
    mithrilMat,
  );
  outerRing.add(outerBand, outerRails);
  coreGroup.add(outerRing);

  // 4. Sweeping Overhead Meridian Cradle Arches anchoring to frame corners
  const archGroup = new THREE.Group();
  const archItems = [
    { geo: new THREE.TorusGeometry(226, 1.35, 10, 88, Math.PI), ry: 0.62, rx: -0.22 },
    { geo: new THREE.TorusGeometry(226, 1.25, 10, 88, Math.PI), ry: -0.62, rx: -0.26 },
  ];
  archGroup.add(new THREE.Mesh(mergeTransformed(archItems), goldMat));
  archGroup.position.y = 4.0;
  root.add(archGroup);

  return {
    group: root,
    corePosition: coreGroup.position,
    setAtmosphere(cfg) {
      tengwarMat.emissive.copy(cfg.ringEmissiveColor);
      tengwarMat.emissiveIntensity = cfg.ringEmissiveIntensity;
      starCoreMat.emissive.copy(cfg.sunGlow);
      haloSprite.material.color.copy(cfg.sunGlow);
      haloLight.color.copy(cfg.sunGlow);
      haloLight.intensity = cfg.key === 'night' ? 240 : 380;
    },
    update(dt, elapsed) {
      starCore.rotation.y += dt * 0.45;
      starCompass.rotation.z += dt * 0.14;
      innerRing.rotation.y += dt * 0.22;
      outerRing.rotation.y -= dt * 0.15;
      archGroup.rotation.y = Math.sin(elapsed * 0.1) * 0.05;
    },
  };
}
