import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Generates a vertical House Atreides heraldic banner CanvasTexture (emerald, black & golden hawk).
 */
function createAtreidesBannerTexture() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep Atreides green & obsidian split field
  ctx.fillStyle = '#0f2d1e';
  ctx.fillRect(0, 0, w * 0.5, h);
  ctx.fillStyle = '#151817';
  ctx.fillRect(w * 0.5, 0, w * 0.5, h);

  // Gold border trim
  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 18);

  // Stylized Red-Gold Atreides Hawk silhouette
  ctx.fillStyle = '#b83227';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 58);
  ctx.lineTo(w * 0.84, 92);
  ctx.lineTo(w * 0.64, 108);
  ctx.lineTo(w * 0.72, 165);
  ctx.lineTo(w * 0.5, 146);
  ctx.lineTo(w * 0.28, 165);
  ctx.lineTo(w * 0.36, 108);
  ctx.lineTo(w * 0.16, 92);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#dfb152';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial sandy-ochre & cinnamon spice-dust puff texture (non-emissive dust haze).
 */
function createSpicePlumeTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(232, 186, 126, 0.48)');
  grad.addColorStop(0.45, 'rgba(196, 134, 78, 0.24)');
  grad.addColorStop(0.78, 'rgba(146, 88, 108, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Helper to create a tapered brutalist buttress / trapezoidal pylon geometry.
 */
function createTaperedBox(wBot, wTop, h, dBot, dTop) {
  const geo = new THREE.BoxGeometry(1, h, 1).toNonIndexed();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = (y / h) + 0.5; // 0 at bottom, 1 at top
    const wx = THREE.MathUtils.lerp(wBot, wTop, t);
    const dz = THREE.MathUtils.lerp(dBot, dTop, t);
    pos.setX(i, pos.getX(i) * wx);
    pos.setZ(i, pos.getZ(i) * dz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the Arrakis landmarks:
 * - Arrakeen Brutalist Citadel (tapered buttresses, recessed courtyard, landing pad & beacons, Atreides banners)
 * - Sietch Tabr cliff fortress carved into the southern mesa with warm amber torch slits
 * - Crawling Spice Harvester (spice_harvester.glb) with towering golden spice-blow plume particles
 */
export async function buildArrakisLandmarks({ textures, meta, sampleHeight, tier }) {
  const group = new THREE.Group();
  const gltfLoader = new GLTFLoader();

  const brutalistMat = new THREE.MeshStandardMaterial({
    map: textures.sandstoneAlbedo,
    normalMap: textures.sandstoneNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.sandstoneRoughness,
    color: new THREE.Color('#bfa584'),
    roughness: 0.86,
    metalness: 0.06,
  });

  const sietchRockMat = new THREE.MeshStandardMaterial({
    map: textures.sandstoneAlbedo,
    normalMap: textures.sandstoneNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.sandstoneRoughness,
    color: new THREE.Color('#a45d42'),
    roughness: 0.9,
    metalness: 0.04,
  });

  const metalPadMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#8e8578'),
    roughness: 0.62,
    metalness: 0.55,
  });

  const beaconMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffdca0'),
    emissive: new THREE.Color('#ffaa38'),
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });

  const torchSlitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffb85c'),
    emissive: new THREE.Color('#ff7e1a'),
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });

  // =========================================================================
  // 1. ARRAKEEN BRUTALIST CITADEL (-38, y=14, -62)
  // =========================================================================
  const arr = meta.arrakeen;
  const arrGroup = new THREE.Group();
  arrGroup.position.set(arr.x, arr.y, arr.z);
  // Orient monumental facade & landing pad toward SE (+X, +Z) facing open erg
  arrGroup.rotation.y = Math.PI * 0.25;

  const arrStoneParts = [];
  const mat4 = new THREE.Matrix4();

  function addPart(geo, tx, ty, tz, ry = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (ry !== 0) {
      mat4.makeRotationY(ry);
      g.applyMatrix4(mat4);
    }
    mat4.makeTranslation(tx, ty, tz);
    g.applyMatrix4(mat4);
    arrStoneParts.push(g);
    geo.dispose();
  }

  // Heavy battered perimeter foundation plinth & recessed courtyard deck (deeply skirted)
  addPart(createTaperedBox(38, 33, 4.8, 36, 31), 0, 0.8, -2);
  // Side courtyard flanking bastions enclosing recessed central plaza
  for (const side of [-1, 1]) {
    addPart(createTaperedBox(6.8, 5.2, 13.5, 24.0, 21.0), side * 12.8, 6.75, 2.0);
    addPart(createTaperedBox(4.4, 3.0, 18.0, 6.2, 4.6), side * 13.2, 9.0, 13.2);
    // Flanking monumental gate pylons framing recessed approach stair
    addPart(createTaperedBox(4.6, 2.8, 12.5, 5.4, 3.6), side * 5.8, 6.25, 14.5);
  }
  // Stepped processional courtyard ramp stairs
  for (let s = 0; s < 5; s++) {
    addPart(new THREE.BoxGeometry(9.2, 0.7, 1.8), 0, 0.35 + s * 0.55, 16.5 - s * 1.4);
  }

  // Towering central Brutalist Ziggurat Keep (height ~ 38m)
  addPart(createTaperedBox(24.0, 18.5, 16.0, 18.0, 13.5), 0, 11.2, -7.0);
  addPart(createTaperedBox(17.5, 13.0, 12.5, 12.5, 9.2), 0, 25.0, -7.5);
  addPart(createTaperedBox(12.2, 8.8, 9.5, 8.5, 6.2), 0, 35.5, -7.8);

  // 8 Monumental angled buttress fins bracing the Ziggurat Keep
  for (const bx of [-7.8, -3.2, 3.2, 7.8]) {
    addPart(createTaperedBox(2.4, 1.1, 27.0, 8.2, 2.6), bx, 14.2, -1.8);
    addPart(createTaperedBox(2.2, 1.0, 24.0, 7.2, 2.2), bx, 13.0, -13.6);
  }

  // Cantilevered brutalist roof crown cornice & communication spire plinth
  addPart(new THREE.BoxGeometry(10.8, 1.4, 7.6), 0, 40.6, -7.8);
  addPart(createTaperedBox(4.8, 2.4, 4.6, 4.4, 2.2), 0, 43.2, -7.8);

  // Merge all Citadel masonry into 1 crisp shadow-casting draw call
  const arrCitadelGeo = mergeGeometries(arrStoneParts, false);
  for (const p of arrStoneParts) p.dispose();
  const arrCitadelMesh = new THREE.Mesh(arrCitadelGeo, brutalistMat);
  arrCitadelMesh.castShadow = true;
  arrCitadelMesh.receiveShadow = true;
  arrGroup.add(arrCitadelMesh);

  // Glowing slit windows recessed along Citadel Keep & wing facades
  const slitParts = [];
  for (let row = 0; row < 3; row++) {
    for (const sx of [-5.5, 0, 5.5]) {
      const sg = new THREE.BoxGeometry(0.42, 4.6, 0.25).toNonIndexed();
      mat4.makeTranslation(sx, 14.5 + row * 8.2, 1.4 - row * 1.4);
      sg.applyMatrix4(mat4);
      slitParts.push(sg);
    }
  }
  const arrSlitsGeo = mergeGeometries(slitParts, false);
  for (const p of slitParts) p.dispose();
  const arrSlitsMesh = new THREE.Mesh(arrSlitsGeo, beaconMat);
  arrGroup.add(arrSlitsMesh);

  // House Atreides Banners (animated gentle breeze sway)
  const bannerTex = createAtreidesBannerTexture();
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  const bannerGeo = new THREE.PlaneGeometry(2.1, 6.2, 1, 4);
  bannerGeo.translate(0, -3.1, 0);
  const banners = [];
  const bannerAnchors = [
    [-5.8, 12.0, 16.5],
    [5.8, 12.0, 16.5],
    [-12.8, 13.0, 14.6],
    [12.8, 13.0, 14.6],
    [-7.8, 22.0, 1.6],
    [7.8, 22.0, 1.6],
  ];
  bannerAnchors.forEach(([bx, by, bz], idx) => {
    const bMesh = new THREE.Mesh(bannerGeo, bannerMat);
    bMesh.position.set(bx, by, bz);
    bMesh.castShadow = true;
    arrGroup.add(bMesh);
    banners.push({ mesh: bMesh, phase: idx * 1.1 });
  });

  // Heavy Spaceport Landing Pad & 12 Glowing Perimeter Markers (skirted deep into apron)
  const padGeo = new THREE.CylinderGeometry(9.6, 11.4, 3.2, 16);
  const padMesh = new THREE.Mesh(padGeo, metalPadMat);
  padMesh.position.set(0, -0.82, 24.5);
  padMesh.receiveShadow = true;
  padMesh.castShadow = true;
  arrGroup.add(padMesh);

  // Painted H / landing ring marker
  const padRing = new THREE.Mesh(
    new THREE.RingGeometry(6.4, 6.95, 24),
    new THREE.MeshBasicMaterial({ color: '#d89b44', side: THREE.DoubleSide }),
  );
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.set(0, 0.82, 24.5);
  arrGroup.add(padRing);

  const beaconGeo = new THREE.SphereGeometry(0.36, 8, 8);
  const padBeacons = new THREE.InstancedMesh(beaconGeo, beaconMat, 12);
  const bDummy = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    bDummy.position.set(Math.cos(a) * 9.2, 0.95, 24.5 + Math.sin(a) * 9.2);
    bDummy.updateMatrix();
    padBeacons.setMatrixAt(i, bDummy.matrix);
  }
  padBeacons.instanceMatrix.needsUpdate = true;
  arrGroup.add(padBeacons);

  // Arrakeen Night/Storm Lighting
  const arrCourtyardLight = new THREE.PointLight('#ffaa44', 0, 58, 1.6);
  arrCourtyardLight.position.set(0, 12.0, 9.0);
  const arrPadLight = new THREE.PointLight('#ffd27a', 0, 48, 1.6);
  arrPadLight.position.set(0, 6.5, 24.5);
  arrGroup.add(arrCourtyardLight, arrPadLight);

  arrGroup.matrixAutoUpdate = false;
  arrGroup.updateMatrix();
  group.add(arrGroup);

  // =========================================================================
  // 2. SIETCH TABR CLIFF FORTRESS (Southern Mesa at (95, y=26, 107))
  // =========================================================================
  const sietch = meta.sietchTabr;
  const sietchGroup = new THREE.Group();
  sietchGroup.position.set(sietch.x, sietch.y, sietch.z);
  // Face NW toward open erg (-X, -Z) so portal opens onto terrace while cliff wall rises behind
  sietchGroup.rotation.y = -Math.PI * 0.75;

  const sParts = [];
  function addSPart(geo, tx, ty, tz, ry = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (ry !== 0) {
      mat4.makeRotationY(ry);
      g.applyMatrix4(mat4);
    }
    mat4.makeTranslation(tx, ty, tz);
    g.applyMatrix4(mat4);
    sParts.push(g);
    geo.dispose();
  }

  // Carved terraced cliff plaza & twin massive trapezoidal sandstone cave-gate pylons
  addSPart(new THREE.BoxGeometry(22.0, 2.8, 14.0), 0, -0.1, 2.0);
  addSPart(createTaperedBox(5.2, 3.6, 14.0, 7.5, 5.2), -5.6, 7.0, -3.5);
  addSPart(createTaperedBox(5.2, 3.6, 14.0, 7.5, 5.2), 5.6, 7.0, -3.5);
  // Overhanging lintel rock bridge crowning the Sietch cave portal
  addSPart(createTaperedBox(18.0, 16.5, 4.8, 8.2, 7.0), 0, 15.2, -4.8);
  // Upper carved Fremen rock gallery & windtrap towers crowning the mesa ridge
  addSPart(createTaperedBox(15.0, 12.5, 6.2, 7.0, 5.5), 0, 20.4, -7.5);
  for (const wx of [-5.2, 5.2]) {
    addSPart(createTaperedBox(2.8, 1.8, 7.8, 2.8, 1.8), wx, 25.0, -9.2);
  }
  // Low protective parapet wall along NW terrace rim
  for (const px of [-7.0, 7.0]) {
    addSPart(new THREE.BoxGeometry(5.6, 1.4, 1.2), px, 1.6, 8.2);
  }

  const sietchMesh = new THREE.Mesh(mergeGeometries(sParts, false), sietchRockMat);
  for (const p of sParts) p.dispose();
  sietchMesh.castShadow = true;
  sietchMesh.receiveShadow = true;
  sietchGroup.add(sietchMesh);

  // Recessed dark sandstone masonry portal archways & deep shadowed inner cavern hall
  const portalRecessMat = new THREE.MeshStandardMaterial({
    map: textures.sandstoneAlbedo,
    normalMap: textures.sandstoneNormal,
    color: new THREE.Color('#3b2219'),
    roughness: 0.96,
    metalness: 0.02,
  });
  const portalFrameParts = [];
  // 3 stepped masonry arch ribs stepping inward to create genuine cave depth
  for (let step = 0; step < 3; step++) {
    const zPos = -2.2 - step * 1.45;
    const spanW = 6.4 - step * 0.7;
    const spanH = 11.4 - step * 0.9;
    // Left & right stone doorjamb ribs
    for (const side of [-1, 1]) {
      const jamb = new THREE.BoxGeometry(1.1, spanH, 1.3).toNonIndexed();
      mat4.makeTranslation(side * (spanW * 0.5), spanH * 0.5, zPos);
      jamb.applyMatrix4(mat4);
      portalFrameParts.push(jamb);
    }
    // Recessed lintel arch beam
    const lintel = new THREE.BoxGeometry(spanW + 1.1, 1.3, 1.3).toNonIndexed();
    mat4.makeTranslation(0, spanH + 0.55, zPos);
    lintel.applyMatrix4(mat4);
    portalFrameParts.push(lintel);
    // Stepped stone threshold stairs leading into the Sietch shadow
    const stair = new THREE.BoxGeometry(spanW, 0.55, 1.4).toNonIndexed();
    mat4.makeTranslation(0, 1.35 + step * 0.45, zPos + 1.1);
    stair.applyMatrix4(mat4);
    portalFrameParts.push(stair);
  }
  // Inner flanking shadow piers framing deep dark threshold
  for (const side of [-1, 1]) {
    const pier = new THREE.BoxGeometry(1.4, 9.6, 4.5).toNonIndexed();
    mat4.makeTranslation(side * 2.8, 4.8, -8.2);
    pier.applyMatrix4(mat4);
    portalFrameParts.push(pier);
  }
  const portalMasonry = new THREE.Mesh(mergeGeometries(portalFrameParts, false), portalRecessMat);
  for (const p of portalFrameParts) p.dispose();
  portalMasonry.castShadow = true;
  portalMasonry.receiveShadow = true;
  sietchGroup.add(portalMasonry);

  const caveVoid = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 10.6, 6.2),
    new THREE.MeshStandardMaterial({ color: '#0d0706', roughness: 0.98 }),
  );
  caveVoid.position.set(0, 5.4, -8.8);
  sietchGroup.add(caveVoid);

  // Warm amber Fremen torch slits lining terrace, portal, and upper rock galleries
  const torchParts = [];
  for (const tx of [-2.4, 0, 2.4]) {
    const tg = new THREE.BoxGeometry(0.45, 1.5, 0.3).toNonIndexed();
    mat4.makeTranslation(tx, 10.2, -3.1);
    tg.applyMatrix4(mat4);
    torchParts.push(tg);
  }
  for (const tx of [-6.0, -3.0, 0, 3.0, 6.0]) {
    const tg = new THREE.BoxGeometry(0.65, 1.1, 0.3).toNonIndexed();
    mat4.makeTranslation(tx, 20.6, -4.4);
    tg.applyMatrix4(mat4);
    torchParts.push(tg);
  }
  for (const side of [-1, 1]) {
    const tg = new THREE.BoxGeometry(0.5, 0.85, 0.5).toNonIndexed();
    mat4.makeTranslation(side * 4.4, 2.4, 8.2);
    tg.applyMatrix4(mat4);
    torchParts.push(tg);
  }
  const sietchTorches = new THREE.Mesh(mergeGeometries(torchParts, false), torchSlitMat);
  for (const p of torchParts) p.dispose();
  sietchGroup.add(sietchTorches);

  const sietchLight = new THREE.PointLight('#ff8a24', 0, 56, 1.5);
  sietchLight.position.set(0, 7.2, 1.5);
  sietchGroup.add(sietchLight);

  sietchGroup.matrixAutoUpdate = false;
  sietchGroup.updateMatrix();
  group.add(sietchGroup);

  // =========================================================================
  // 3. SPICE HARVESTER CRAWLER + TOWERING SPICE-BLOW PLUME (74, y=9, -18)
  // =========================================================================
  const harvGltf = await gltfLoader.loadAsync('./models/spice_harvester.glb');
  const harvesterRoot = new THREE.Group();

  const harvBodyMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    color: new THREE.Color('#a8875a'),
    roughness: 0.62,
    metalness: 0.65,
  });
  const harvTrackMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    color: new THREE.Color('#473f38'),
    roughness: 0.78,
    metalness: 0.55,
  });
  const harvVisorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffcf78'),
    emissive: new THREE.Color('#ff8e24'),
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  harvGltf.scene.traverse((child) => {
    if (!child.isMesh) return;
    if (!child.geometry.attributes.normal) child.geometry.computeVertexNormals();
    const nm = child.name || '';
    if (nm.includes('Tracks')) {
      child.material = harvTrackMat;
    } else if (nm.includes('Visor')) {
      child.material = harvVisorMat;
    } else {
      child.material = harvBodyMat;
    }
    child.castShadow = true;
    child.receiveShadow = true;
  });
  harvesterRoot.add(harvGltf.scene);
  harvesterRoot.scale.setScalar(1.15);

  const harvLight = new THREE.PointLight('#ffaa44', 0, 44, 1.5);
  harvLight.position.set(0, 7.5, -10.5);
  harvesterRoot.add(harvLight);

  const harvPan = meta.harvesterPan;
  const harvPos = new THREE.Vector3(harvPan.x, sampleHeight(harvPan.x, harvPan.z), harvPan.z);
  const harvNext = new THREE.Vector3();
  const harvDir = new THREE.Vector3();
  harvesterRoot.position.copy(harvPos);
  group.add(harvesterRoot);

  // Towering Golden Spice-Blow Plume Particles billowing behind & above Harvester
  const plumeCount = tier.id === 'mobile' ? 160 : 320;
  const plumePos = new Float32Array(plumeCount * 3);
  const plumeLife = new Float32Array(plumeCount);
  const plumeSeed = new Float32Array(plumeCount);
  let pSeed = 5151;
  const pRand = () => {
    pSeed = (pSeed * 16807) % 2147483647;
    return (pSeed - 1) / 2147483646;
  };
  for (let i = 0; i < plumeCount; i++) {
    plumeLife[i] = pRand();
    plumeSeed[i] = pRand() * Math.PI * 2;
    plumePos[i * 3] = harvPan.x;
    plumePos[i * 3 + 1] = harvPan.y + 4;
    plumePos[i * 3 + 2] = harvPan.z;
  }
  const plumeGeo = new THREE.BufferGeometry();
  plumeGeo.setAttribute('position', new THREE.BufferAttribute(plumePos, 3));
  const plumeTex = createSpicePlumeTexture();
  const plumeMat = new THREE.PointsMaterial({
    map: plumeTex,
    color: new THREE.Color('#dfb078'),
    size: 7.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const plumePoints = new THREE.Points(plumeGeo, plumeMat);
  plumePoints.frustumCulled = false;
  group.add(plumePoints);

  function evalHarvesterPos(t, out) {
    const a = t * 0.14;
    const x = harvPan.x + Math.cos(a) * 11.5;
    const z = harvPan.z + Math.sin(a) * 9.5;
    out.set(x, sampleHeight(x, z), z);
  }

  return {
    group,
    setAtmosphere(cfg) {
      beaconMat.emissiveIntensity = cfg.beaconEmissive;
      torchSlitMat.emissiveIntensity = cfg.torchEmissive;
      harvVisorMat.emissiveIntensity = 0.55 + cfg.beaconEmissive * 0.85;

      const nightBoost = cfg.key === 'night' ? 1.0 : cfg.key === 'dusk' ? 0.72 : cfg.key === 'mist' ? 0.45 : 0.0;
      arrCourtyardLight.intensity = 155 * nightBoost;
      arrPadLight.intensity = 120 * nightBoost;
      sietchLight.intensity = 185 * nightBoost;
      harvLight.intensity = 110 * nightBoost;

      plumeMat.opacity = cfg.key === 'dusk' ? 0.42 : cfg.key === 'night' ? 0.28 : 0.32;
    },
    update(dt, elapsed) {
      // Gentle banner breeze at Arrakeen
      for (const b of banners) {
        b.mesh.rotation.x = 0.08 + Math.sin(elapsed * 2.4 + b.phase) * 0.08;
      }

      // Harvester slow forward (-Z) crawl across flat spice pan
      evalHarvesterPos(elapsed, harvPos);
      evalHarvesterPos(elapsed + 0.05, harvNext);
      harvesterRoot.position.copy(harvPos);
      harvDir.subVectors(harvNext, harvPos);
      if (harvDir.lengthSq() > 1e-6) {
        harvDir.normalize();
        const yaw = Math.atan2(-harvDir.x, -harvDir.z);
        harvesterRoot.rotation.set(0, yaw, 0, 'YXZ');
      }

      // Update towering spice-blow plume rising & swirling off harvester stacks/auger
      const pArr = plumeGeo.attributes.position.array;
      for (let i = 0; i < plumeCount; i++) {
        let life = plumeLife[i] + dt * 0.24;
        if (life > 1.0) life -= 1.0;
        plumeLife[i] = life;

        const swirlAngle = plumeSeed[i] + elapsed * 1.4 + life * 4.2;
        const spread = 1.6 + Math.pow(life, 1.35) * 14.5;
        const backOffset = (life - 0.1) * 8.0;
        pArr[i * 3] = harvPos.x - harvDir.x * backOffset + Math.cos(swirlAngle) * spread;
        pArr[i * 3 + 1] = harvPos.y + 3.8 + life * 32.0;
        pArr[i * 3 + 2] = harvPos.z - harvDir.z * backOffset + Math.sin(swirlAngle) * spread;
      }
      plumeGeo.attributes.position.needsUpdate = true;
    },
  };
}
