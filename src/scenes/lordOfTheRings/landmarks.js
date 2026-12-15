import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

class ColorGeoBatcher {
  constructor() {
    this.list = [];
    this._mat4 = new THREE.Matrix4();
    this._quat = new THREE.Quaternion();
    this._euler = new THREE.Euler();
    this._pos = new THREE.Vector3();
    this._scale = new THREE.Vector3(1, 1, 1);
    this._color = new THREE.Color();
  }

  add(rawGeo, x, y, z, hexColor = '#d2cbb8', rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    this._pos.set(x, y, z);
    this._euler.set(rx, ry, rz);
    this._quat.setFromEuler(this._euler);
    this._scale.set(sx, sy, sz);
    this._mat4.compose(this._pos, this._quat, this._scale);
    geo.applyMatrix4(this._mat4);

    this._color.set(hexColor);
    const count = geo.attributes.position.count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = this._color.r;
      cols[i * 3 + 1] = this._color.g;
      cols[i * 3 + 2] = this._color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    this.list.push(geo);
    rawGeo.dispose();
  }

  buildMesh(material, castShadow = true) {
    if (this.list.length === 0) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list = [];
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
}

function createPlaqueAtlasTexture(landmarks) {
  const cols = 5;
  const rows = 5;
  const cellW = 512;
  const cellH = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  landmarks.forEach((lm, idx) => {
    const cx = (idx % cols) * cellW;
    const cy = Math.floor(idx / cols) * cellH;
    const padX = 16;
    const padY = 12;

    ctx.fillStyle = '#18130d';
    ctx.beginPath();
    ctx.roundRect(cx + padX, cy + padY, cellW - padX * 2, cellH - padY * 2, 12);
    ctx.fill();

    ctx.strokeStyle = '#dfb55c';
    ctx.lineWidth = 4;
    ctx.stroke();

    for (const rx of [cx + padX + 16, cx + cellW - padX - 16]) {
      for (const ry of [cy + padY + 16, cy + cellH - padY - 16]) {
        ctx.fillStyle = '#efd07d';
        ctx.beginPath();
        ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const title = lm.name.toUpperCase();
    const fontSize = title.length > 20 ? 24 : title.length > 14 ? 30 : 35;
    ctx.font = `bold ${fontSize}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#090704';
    ctx.fillText(title, cx + cellW / 2 + 2, cy + cellH / 2 + 2);
    ctx.fillStyle = '#f8dea0';
    ctx.fillText(title, cx + cellW / 2, cy + cellH / 2);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cols, rows };
}

function createCrestAtlasTexture(landmarks) {
  const cols = 5;
  const rows = 5;
  const cell = 192;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  landmarks.forEach((lm, idx) => {
    const ox = (idx % cols) * cell;
    const oy = Math.floor(idx / cols) * cell;
    const c = cell * 0.5;
    const r = cell * 0.44;
    const [fg, bg] = lm.sigilColors || ['#f0d07a', '#1b2029'];

    ctx.save();
    ctx.translate(ox + c, oy + c);

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#e0b75e';
    ctx.lineWidth = 9;
    ctx.stroke();

    ctx.strokeStyle = fg;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.strokeStyle = fg;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const icon = lm.sigilIcon;
    if (icon === 'eye') {
      ctx.beginPath();
      ctx.ellipse(0, 0, 44, 22, 0, 0, Math.PI * 2);
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'tree') {
      ctx.beginPath();
      ctx.moveTo(0, 34);
      ctx.lineTo(0, -16);
      ctx.lineWidth = 6;
      ctx.stroke();
      for (const a of [-0.7, -0.35, 0.35, 0.7]) {
        ctx.beginPath();
        ctx.moveTo(0, 4);
        ctx.lineTo(Math.sin(a) * 32, -26 + Math.abs(a) * 14);
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, -34, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'star') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const len = i % 2 === 0 ? 40 : 24;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.lineWidth = i % 2 === 0 ? 5 : 3;
        ctx.stroke();
      }
    } else if (icon === 'hobbit') {
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'leaf') {
      ctx.beginPath();
      ctx.moveTo(0, -36);
      ctx.quadraticCurveTo(32, -8, 0, 34);
      ctx.quadraticCurveTo(-32, -8, 0, -36);
      ctx.fill();
    } else if (icon === 'volcano' || icon === 'mountain') {
      ctx.beginPath();
      ctx.moveTo(-38, 28);
      ctx.lineTo(-10, -28);
      ctx.lineTo(10, -28);
      ctx.lineTo(38, 28);
      ctx.closePath();
      ctx.fill();
    } else if (icon === 'crown') {
      ctx.beginPath();
      ctx.moveTo(-34, 22);
      ctx.lineTo(-34, -14);
      ctx.lineTo(-14, 4);
      ctx.lineTo(0, -26);
      ctx.lineTo(14, 4);
      ctx.lineTo(34, -14);
      ctx.lineTo(34, 22);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(30, 0);
      ctx.lineTo(0, 34);
      ctx.lineTo(-30, 0);
      ctx.closePath();
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.font = 'bold 30px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lm.name[0], 0, 2);
    }
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cols, rows };
}

function createFlameGlowTex() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0.0, 'rgba(255, 250, 210, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 148, 36, 0.85)');
  g.addColorStop(0.62, 'rgba(220, 62, 12, 0.25)');
  g.addColorStop(1.0, 'rgba(120, 20, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createInstancedAtlasMaterial({ map, cols, rows, roughness, metalness, cacheKey }) {
  const mat = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.25,
    roughness,
    metalness,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec2 aCellOffset;
         varying vec2 vAtlasOffset;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
         vAtlasOffset = aCellOffset;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vAtlasOffset;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
         vec2 cellUv = vAtlasOffset + vMapUv * vec2(${(1 / cols).toFixed(4)}, ${(1 / rows).toFixed(4)});
         vec4 sampledDiffuseColor = texture2D(map, cellUv);
         diffuseColor *= sampledDiffuseColor;
         #endif`,
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
}

function createInstancedAtlasGeo(width, height, landmarks, cols, rows) {
  const geo = new THREE.PlaneGeometry(width, height);
  const offsets = new Float32Array(landmarks.length * 2);
  landmarks.forEach((_, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    offsets[idx * 2] = col / cols;
    offsets[idx * 2 + 1] = 1.0 - (row + 1) / rows;
  });
  geo.setAttribute('aCellOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  return geo;
}

/**
 * Builds all 25 interactive Middle-earth strongholds, sculpted Argonath & Orthanc
 * GLBs, the 7 Beacons of Gondor, animated Eye of Sauron & Mount Doom lava/embers,
 * toggleable 3D Quest Routes, clickable realm medallions, and engraved map plaques.
 */
export async function buildMiddleEarthLandmarks({ textures, meta, sampleHeight, tier }) {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneAlbedo,
    normalMap: textures.stoneNormal,
    roughnessMap: textures.stoneRoughness,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.08,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.marbleAlbedo,
    normalMap: textures.marbleNormal,
    roughnessMap: textures.marbleRoughness,
    vertexColors: true,
    roughness: 0.45,
    metalness: 0.08,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    map: textures.mordorAlbedo,
    normalMap: textures.mordorNormal,
    roughnessMap: textures.mordorRoughness,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.34,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    normalMap: textures.woodNormal,
    roughnessMap: textures.woodRoughness,
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.06,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    map: textures.metalAlbedo,
    normalMap: textures.metalNormal,
    roughnessMap: textures.metalRoughness,
    vertexColors: true,
    roughness: 0.25,
    metalness: 0.88,
  });

  const stoneB = new ColorGeoBatcher();
  const marbleB = new ColorGeoBatcher();
  const obsidianB = new ColorGeoBatcher();
  const woodB = new ColorGeoBatcher();
  const goldB = new ColorGeoBatcher();

  const flameTex = createFlameGlowTex();

  // Animated landmark refs
  let sauronEyeGroup = null;
  let sauronEyeCoreMat = null;
  let sauronBeamMat = null;
  let doomCraterMat = null;
  let doomEmbers = null;
  let doomEmberBase = null;
  let morgulMat = null;
  let ithildinMat = null;
  let lothlorienMirrorMat = null;

  // Build each of the 25 landmarks cleanly at sampled terrain height
  for (const lm of meta.landmarks) {
    const x = lm.x;
    const z = lm.z;
    const y = sampleHeight(x, z);

    if (lm.id === 'minas-tirith') {
      // 7 Ascending concentric white marble tiers + Citadel prow + Tower of Ecthelion
      for (let t = 0; t < 7; t++) {
        const r = 4.6 - t * 0.52;
        const h = 0.85 + t * 0.14;
        const cy = y + 0.35 + t * 0.62;
        marbleB.add(new THREE.CylinderGeometry(r * 0.96, r, h, 14, 1, false, -Math.PI * 0.78, Math.PI * 1.56), x, cy, z - t * 0.22, '#eef1f6', 0, Math.PI * 0.15, 0);
        // Outer wall parapet ring accent
        marbleB.add(new THREE.TorusGeometry(r * 0.96, 0.11, 6, 18), x, cy + h * 0.45, z - t * 0.22, '#f8fafc', Math.PI / 2, 0, 0);
      }
      // Great stone prow jutting forward (+Z / SE)
      marbleB.add(new THREE.BoxGeometry(0.95, 4.4, 4.8), x + 0.45, y + 2.5, z + 1.2, '#e4e9f0', 0, -0.35, 0);
      // Tower of Ecthelion
      marbleB.add(new THREE.CylinderGeometry(0.38, 0.55, 3.8, 10), x, y + 5.8, z - 1.4, '#f6f8fc');
      goldB.add(new THREE.ConeGeometry(0.48, 1.35, 10), x, y + 8.3, z - 1.4, '#f2cc68');
      // Ground-hugging Pelennor outer wall (Rammas Echor segments sampled to terrain slope)
      for (let s = 0; s < 14; s++) {
        const ang = -0.7 + (s / 13) * Math.PI * 1.15;
        const wx = x + Math.cos(ang) * 6.8;
        const wz = z + Math.sin(ang) * 6.8;
        const wy = sampleHeight(wx, wz);
        stoneB.add(new THREE.BoxGeometry(1.5, 0.9, 0.45), wx, wy + 0.35, wz, '#9ea5ae', 0, -ang + Math.PI / 2, 0);
      }
    } else if (lm.id === 'barad-dur') {
      // Dark Tower obsidian fortress + flanking buttresses + twin horns + Eye of Sauron
      obsidianB.add(new THREE.CylinderGeometry(1.75, 2.95, 3.4, 8), x, y + 1.5, z, '#231c1b');
      obsidianB.add(new THREE.CylinderGeometry(1.05, 1.65, 5.2, 8), x, y + 5.3, z, '#1a1515');
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.4;
        obsidianB.add(new THREE.BoxGeometry(0.55, 5.4, 1.35), x + Math.cos(a) * 1.85, y + 2.6, z + Math.sin(a) * 1.85, '#2b211f', 0, -a, 0);
      }
      // Twin curved crown horns
      for (const side of [-1, 1]) {
        obsidianB.add(new THREE.ConeGeometry(0.38, 3.2, 6), x + side * 0.95, y + 9.2, z, '#161110', 0, 0, side * -0.18);
      }
      // Blazing Eye of Sauron
      sauronEyeGroup = new THREE.Group();
      sauronEyeGroup.position.set(x, y + 9.6, z);
      sauronEyeCoreMat = new THREE.MeshStandardMaterial({
        color: '#ffb74d',
        emissive: '#ff5214',
        emissiveIntensity: 3.4,
        roughness: 0.2,
      });
      const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.58, 12, 10), sauronEyeCoreMat);
      eyeMesh.scale.set(1.25, 0.72, 0.42);
      const pupilMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.72, 0.56),
        new THREE.MeshBasicMaterial({ color: '#120503' }),
      );
      const eyeHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: flameTex,
          color: '#ff6d1f',
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      eyeHalo.scale.set(4.5, 3.2, 1);

      // Sweeping searchlight beam
      sauronBeamMat = new THREE.MeshBasicMaterial({
        color: '#ff6a1f',
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamGeo = new THREE.ConeGeometry(3.2, 16.0, 12, 1, true);
      beamGeo.translate(0, -8.0, 0);
      beamGeo.rotateX(Math.PI / 2);
      const beam = new THREE.Mesh(beamGeo, sauronBeamMat);
      beam.rotation.x = 0.25;
      sauronEyeGroup.add(eyeMesh, pupilMesh, eyeHalo, beam);
      group.add(sauronEyeGroup);
    } else if (lm.id === 'mount-doom') {
      // Jagged volcanic cone + glowing Sammath Naur crater + rising ember cloud
      obsidianB.add(new THREE.CylinderGeometry(1.65, 4.6, 5.2, 12, 1, false), x, y + 1.8, z, '#2e221e');
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        obsidianB.add(new THREE.ConeGeometry(0.65, 2.1, 5), x + Math.cos(a) * 1.4, y + 4.4, z + Math.sin(a) * 1.4, '#3a2a24');
      }
      doomCraterMat = new THREE.MeshStandardMaterial({
        color: '#ff8a24',
        emissive: '#ff3b08',
        emissiveIntensity: 3.2,
        roughness: 0.35,
      });
      const craterDisc = new THREE.Mesh(new THREE.CircleGeometry(1.5, 16), doomCraterMat);
      craterDisc.rotation.x = -Math.PI / 2;
      craterDisc.position.set(x, y + 4.45, z);
      group.add(craterDisc);

      // Rising volcanic ash/ember points
      const eCount = tier.id === 'mobile' ? 32 : 70;
      const ePos = new Float32Array(eCount * 3);
      doomEmberBase = [];
      for (let i = 0; i < eCount; i++) {
        const ang = (i * 2.399) % (Math.PI * 2);
        const rad = 0.25 + (i % 7) * 0.22;
        const bx = x + Math.cos(ang) * rad;
        const bz = z + Math.sin(ang) * rad;
        const by = y + 4.5;
        doomEmberBase.push([bx, by, bz, (i / eCount)]);
        ePos[i * 3] = bx;
        ePos[i * 3 + 1] = by;
        ePos[i * 3 + 2] = bz;
      }
      const eGeo = new THREE.BufferGeometry();
      eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
      const eMat = new THREE.PointsMaterial({
        map: flameTex,
        color: '#ff7a2e',
        size: 1.5,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      doomEmbers = new THREE.Points(eGeo, eMat);
      doomEmbers.frustumCulled = false;
      group.add(doomEmbers);
    } else if (lm.id === 'hobbiton') {
      // Emerald hobbit mounds + painted round doors + Party Tree + Brandywine bridge
      const doors = [
        [0.0, 0.65, -0.5, '#3b7a44'],
        [-1.8, 0.45, 1.1, '#d99b38'],
        [1.9, 0.45, 0.9, '#b34637'],
        [-1.1, 0.4, -1.6, '#3b7485'],
      ];
      for (const [dx, dy, dz, dcol] of doors) {
        stoneB.add(new THREE.SphereGeometry(1.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), x + dx, y + dy - 0.35, z + dz, '#558746');
        woodB.add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), x + dx, y + dy + 0.15, z + dz + 0.95, dcol, Math.PI / 2, 0, 0);
      }
      // Party Tree
      woodB.add(new THREE.CylinderGeometry(0.18, 0.28, 1.6, 7), x + 0.8, y + 0.9, z + 2.3, '#614228');
      woodB.add(new THREE.DodecahedronGeometry(1.05, 0), x + 0.8, y + 2.0, z + 2.3, '#579642');
    } else if (lm.id === 'rivendell') {
      // Elven valley pavilions + arched marble bridge
      marbleB.add(new THREE.BoxGeometry(3.4, 0.45, 1.2), x, y + 0.45, z + 1.4, '#e9edf2', 0, 0.3, 0);
      for (const [px, pz, h] of [[0, -0.5, 2.2], [-1.7, 0.3, 1.6], [1.7, -0.8, 1.7]]) {
        marbleB.add(new THREE.CylinderGeometry(0.55, 0.72, h, 8), x + px, y + h * 0.5 + 0.2, z + pz, '#eef2f5');
        goldB.add(new THREE.ConeGeometry(0.85, 1.1, 8), x + px, y + h + 0.72, z + pz, '#d9b566');
      }
    } else if (lm.id === 'isengard') {
      // Thick solid Ring of Isengard masonry walls hugging terrain + dark inner courtyard
      stoneB.add(new THREE.CylinderGeometry(4.1, 4.3, 0.45, 24), x, y + 0.18, z, '#3f434a');
      for (let s = 0; s < 20; s++) {
        if (s === 5) continue; // Southern gateway opening
        const ang = (s / 20) * Math.PI * 2;
        const wx = x + Math.cos(ang) * 4.5;
        const wz = z + Math.sin(ang) * 4.5;
        const wy = sampleHeight(wx, wz);
        stoneB.add(new THREE.BoxGeometry(1.42, 2.1, 0.85), wx, wy + 0.88, wz, '#747980', 0, -ang + Math.PI / 2, 0);
      }
      // Twin gateway pillars at southern entrance
      for (const side of [-0.95, 0.95]) {
        const wy = sampleHeight(x + side, z + 4.5);
        stoneB.add(new THREE.BoxGeometry(0.68, 2.7, 1.05), x + side, wy + 1.15, z + 4.5, '#595d63');
      }
    } else if (lm.id === 'helms-deep') {
      // Curved Deeping Wall + Hornburg keep wedged against the gorge
      stoneB.add(new THREE.TorusGeometry(3.4, 0.52, 6, 14, Math.PI * 0.75), x, y + 0.85, z + 0.6, '#90969e', Math.PI / 2, 0, 0.38);
      stoneB.add(new THREE.CylinderGeometry(1.15, 1.4, 3.2, 8), x - 0.8, y + 1.6, z - 0.7, '#a7adb5');
      goldB.add(new THREE.ConeGeometry(1.25, 1.15, 8), x - 0.8, y + 3.7, z - 0.7, '#9c8c68');
    } else if (lm.id === 'khazad-dum') {
      // Twin Misty Mountain spires + glowing Ithildin Doors of Durin
      stoneB.add(new THREE.ConeGeometry(2.2, 5.2, 5), x - 1.5, y + 2.2, z - 0.6, '#8f98a3');
      stoneB.add(new THREE.ConeGeometry(2.5, 6.2, 5), x + 1.6, y + 2.7, z - 0.4, '#a2acb8');
      stoneB.add(new THREE.BoxGeometry(2.2, 1.9, 1.2), x, y + 0.9, z + 1.6, '#767d87');
      ithildinMat = new THREE.MeshStandardMaterial({
        color: '#b8f0ff',
        emissive: '#6ad5ff',
        emissiveIntensity: 1.4,
        roughness: 0.25,
      });
      const door = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.45), ithildinMat);
      door.position.set(x, y + 0.95, z + 2.24);
      group.add(door);
    } else if (lm.id === 'lothlorien') {
      // Golden elevated terrace + glowing Mirror of Galadriel basin
      marbleB.add(new THREE.CylinderGeometry(2.6, 3.0, 0.45, 12), x, y + 0.25, z, '#e6dfc8');
      goldB.add(new THREE.CylinderGeometry(0.65, 0.85, 1.4, 8), x, y + 1.0, z, '#ebd07a');
      lothlorienMirrorMat = new THREE.MeshStandardMaterial({
        color: '#d8f4ff',
        emissive: '#89d8ff',
        emissiveIntensity: 1.35,
        roughness: 0.1,
        metalness: 0.6,
      });
      const mirror = new THREE.Mesh(new THREE.CircleGeometry(0.62, 16), lothlorienMirrorMat);
      mirror.rotation.x = -Math.PI / 2;
      mirror.position.set(x, y + 1.72, z);
      group.add(mirror);
    } else if (lm.id === 'argonath') {
      // Stone cascade terrace (sculpted twin king colossi loaded via argonath.glb below)
      stoneB.add(new THREE.BoxGeometry(5.6, 0.8, 2.2), x, y + 0.35, z, '#8f969e');
    } else if (lm.id === 'erebor') {
      // Lonely Mountain cone + carved Dwarven gate + Lake-town stilts nearby
      stoneB.add(new THREE.ConeGeometry(4.2, 7.2, 7), x, y + 3.2, z, '#8f9399');
      goldB.add(new THREE.BoxGeometry(1.75, 1.85, 1.6), x, y + 1.1, z + 2.8, '#d9ab4c');
      // Nearby Lake-town (Esgaroth) timber stilts south-east on Long Lake
      const lx = x + 2.0;
      const lz = z + 14.0;
      const ly = Math.max(0.15, sampleHeight(lx, lz));
      woodB.add(new THREE.CylinderGeometry(2.4, 2.6, 0.35, 10), lx, ly + 0.55, lz, '#755333');
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        woodB.add(new THREE.BoxGeometry(0.75, 0.7, 0.9), lx + Math.cos(a) * 1.15, ly + 1.0, lz + Math.sin(a) * 1.15, '#8f6741');
      }
    } else if (lm.id === 'edoras') {
      stoneB.add(new THREE.CylinderGeometry(2.5, 3.0, 0.7, 10), x, y + 0.35, z, '#98917d');
      woodB.add(new THREE.BoxGeometry(1.5, 1.0, 2.4), x, y + 1.15, z, '#6f4e2e');
      goldB.add(new THREE.ConeGeometry(1.55, 1.15, 4), x, y + 2.15, z, '#e3ba52', 0, Math.PI / 4, 0);
    } else if (lm.id === 'osgiliath') {
      marbleB.add(new THREE.BoxGeometry(4.4, 0.85, 1.1), x, y + 0.45, z, '#b9bec4');
      marbleB.add(new THREE.CylinderGeometry(0.65, 0.75, 1.8, 8), x - 1.3, y + 1.1, z, '#aeb4bc');
      marbleB.add(new THREE.CylinderGeometry(0.55, 0.65, 1.3, 8), x + 1.3, y + 0.9, z, '#a4aab2');
    } else if (lm.id === 'minas-morgul') {
      morgulMat = new THREE.MeshStandardMaterial({
        color: '#a8f2c2',
        emissive: '#3ef07d',
        emissiveIntensity: 1.45,
        roughness: 0.35,
      });
      const tower = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.4, 6), morgulMat);
      tower.position.set(x, y + 2.2, z);
      group.add(tower);
      stoneB.add(new THREE.CylinderGeometry(2.0, 2.4, 0.9, 8), x, y + 0.45, z, '#737c75');
    } else if (lm.id === 'black-gate') {
      for (const s of [-1, 1]) {
        obsidianB.add(new THREE.CylinderGeometry(0.75, 1.1, 4.6, 6), x + s * 2.2, y + 2.3, z, '#241e1d');
      }
      obsidianB.add(new THREE.BoxGeometry(4.4, 2.2, 0.85), x, y + 1.1, z, '#1e1918');
    } else if (lm.id === 'weathertop') {
      stoneB.add(new THREE.CylinderGeometry(1.9, 2.4, 0.9, 10), x, y + 0.45, z, '#9c9684');
      stoneB.add(new THREE.TorusGeometry(1.45, 0.25, 6, 10, Math.PI * 1.4), x, y + 1.1, z, '#b5ae9a', Math.PI / 2, 0, 0.4);
    } else if (lm.id === 'grey-havens' || lm.id === 'dol-amroth' || lm.id === 'umbar') {
      const col = lm.id === 'umbar' ? '#c99b62' : '#edf1f6';
      marbleB.add(new THREE.TorusGeometry(2.4, 0.42, 6, 14, Math.PI * 1.25), x, y + 0.4, z, col, Math.PI / 2, 0, 0.5);
      marbleB.add(new THREE.CylinderGeometry(0.45, 0.65, 3.4, 8), x + 1.4, y + 1.7, z - 0.5, col);
      goldB.add(new THREE.SphereGeometry(0.42, 8, 8), x + 1.4, y + 3.6, z - 0.5, '#f2ca6b');
    } else {
      // Cirith Ungol, Bree, Dol Guldur, Thranduil's Halls, Gundabad, Carn Dum
      const isDark = ['cirith-ungol', 'dol-guldur', 'mount-gundabad', 'carn-dum'].includes(lm.id);
      const bucket = isDark ? obsidianB : lm.id === 'bree' || lm.id === 'thranduils-halls' ? woodB : stoneB;
      const hex = isDark ? '#343038' : lm.id === 'bree' ? '#8c6642' : '#85917a';
      bucket.add(new THREE.CylinderGeometry(1.4, 1.8, 1.1, 8), x, y + 0.55, z, hex);
      bucket.add(new THREE.CylinderGeometry(0.6, 0.85, 2.6, 6), x, y + 2.0, z, hex);
    }
  }

  // Load & place Sculpted GLB Hero Models (Argonath Colossi & Orthanc Spire)
  const gltfLoader = new GLTFLoader();
  const [argonathGltf, orthancGltf] = await Promise.all([
    gltfLoader.loadAsync('./models/argonath.glb'),
    gltfLoader.loadAsync('./models/orthanc_tower.glb'),
  ]);
  let argonathGeo = null;
  argonathGltf.scene.traverse((c) => {
    if (c.isMesh && !argonathGeo) argonathGeo = c.geometry;
  });
  let orthancGeo = null;
  orthancGltf.scene.traverse((c) => {
    if (c.isMesh && !orthancGeo) orthancGeo = c.geometry;
  });

  const argonathLm = meta.landmarks.find((l) => l.id === 'argonath');
  if (argonathGeo && argonathLm) {
    const ay = sampleHeight(argonathLm.x, argonathLm.z);
    const argMat = new THREE.MeshStandardMaterial({
      map: textures.marbleAlbedo,
      normalMap: textures.marbleNormal,
      color: new THREE.Color('#ced5de'),
      roughness: 0.55,
      metalness: 0.08,
    });
    for (const side of [-1, 1]) {
      const statue = new THREE.Mesh(argonathGeo, argMat);
      statue.position.set(argonathLm.x + side * 1.95, ay + 0.55, argonathLm.z);
      statue.scale.set(side * 1.25, 1.35, 1.25); // Mirror right king symmetrically
      statue.rotation.y = Math.PI; // Facing northward (+Z/-Z) toward river travelers
      statue.castShadow = tier.shadows;
      statue.receiveShadow = true;
      statue.matrixAutoUpdate = false;
      statue.updateMatrix();
      group.add(statue);
    }
  }

  const isengardLm = meta.landmarks.find((l) => l.id === 'isengard');
  if (orthancGeo && isengardLm) {
    const iy = sampleHeight(isengardLm.x, isengardLm.z);
    const orthMat = new THREE.MeshStandardMaterial({
      map: textures.mordorAlbedo,
      normalMap: textures.mordorNormal,
      color: new THREE.Color('#23252b'),
      roughness: 0.35,
      metalness: 0.55,
    });
    const spire = new THREE.Mesh(orthancGeo, orthMat);
    spire.position.set(isengardLm.x, iy + 0.35, isengardLm.z);
    spire.scale.setScalar(0.95);
    spire.castShadow = tier.shadows;
    spire.receiveShadow = true;
    spire.matrixAutoUpdate = false;
    spire.updateMatrix();
    group.add(spire);
  }

  // -------------------------------------------------------------------------
  // The 7 Beacons of Gondor (East -> West Ignition Cascade)
  // -------------------------------------------------------------------------
  const beacons = [];
  for (const b of meta.beacons || []) {
    const by = sampleHeight(b.x, b.z);
    stoneB.add(new THREE.CylinderGeometry(0.85, 1.15, 0.85, 6), b.x, by + 0.35, b.z, '#9aa1aa');
    woodB.add(new THREE.ConeGeometry(0.65, 0.85, 6), b.x, by + 1.05, b.z, '#5e4126');

    const flameMat = new THREE.MeshBasicMaterial({
      color: '#ff942e',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.9, 8), flameMat);
    flameCone.position.set(b.x, by + 2.1, b.z);
    flameCone.visible = false;

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: flameTex,
        color: '#ff8a24',
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.set(b.x, by + 2.2, b.z);
    halo.scale.set(5.5, 5.5, 1);
    halo.visible = false;

    group.add(flameCone, halo);
    beacons.push({ ...b, by, flameCone, flameMat, halo, intensity: 0 });
  }

  // Commit all batched landmark & beacon plinth geometry (only 5 draw calls!)
  const staticMeshes = [
    stoneB.buildMesh(stoneMat, tier.shadows),
    marbleB.buildMesh(marbleMat, tier.shadows),
    obsidianB.buildMesh(obsidianMat, tier.shadows),
    woodB.buildMesh(woodMat, tier.shadows),
    goldB.buildMesh(goldMat, tier.shadows),
  ].filter(Boolean);
  for (const m of staticMeshes) group.add(m);

  // -------------------------------------------------------------------------
  // 3 Toggleable 3D Quest Routes (Fellowship, Aragorn, Thorin)
  // -------------------------------------------------------------------------
  const questGroup = new THREE.Group();
  const questTravelers = [];
  for (const q of meta.quests || []) {
    const curvePts = q.points.map(([qx, , qz]) => new THREE.Vector3(qx, sampleHeight(qx, qz) + 1.35, qz));
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const tubeGeo = new THREE.TubeGeometry(curve, 180, 0.36, 6, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(q.color),
      emissive: new THREE.Color(q.color),
      emissiveIntensity: 1.25,
      roughness: 0.3,
      transparent: true,
      opacity: 0.86,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.matrixAutoUpdate = false;
    tubeMesh.updateMatrix();
    questGroup.add(tubeMesh);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    );
    const orbGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: flameTex,
        color: q.color,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    orbGlow.scale.set(4.5, 4.5, 1);
    orb.add(orbGlow);
    questGroup.add(orb);
    questTravelers.push({ orb, curve, speed: 0.045 + questTravelers.length * 0.01 });
  }
  group.add(questGroup);

  // -------------------------------------------------------------------------
  // Camera-Facing Engraved Map Plaques (1 InstancedMesh draw call!)
  // -------------------------------------------------------------------------
  const plaqueOffsets = {
    'mount-doom': [-2.8, 5.4],
    'barad-dur': [5.6, 4.2],
    'erebor': [-5.8, -3.8],
    'minas-tirith': [-3.2, 6.6],
    'osgiliath': [0.5, -4.6],
    'minas-morgul': [0.8, 5.4],
    'cirith-ungol': [3.6, 4.4],
    'black-gate': [0.0, -4.8],
    'bree': [0.0, 5.2],
    'isengard': [0.0, 6.8],
    'edoras': [-2.8, -5.2],
  };

  const plaqueAtlas = createPlaqueAtlasTexture(meta.landmarks);
  const plaqueGeo = createInstancedAtlasGeo(7.6, 1.9, meta.landmarks, plaqueAtlas.cols, plaqueAtlas.rows);
  const plaqueMat = createInstancedAtlasMaterial({
    map: plaqueAtlas.tex,
    cols: plaqueAtlas.cols,
    rows: plaqueAtlas.rows,
    roughness: 0.42,
    metalness: 0.55,
    cacheKey: 'lotr_plaque_atlas_v1',
  });
  const plaqueMeta = [];
  const plaqueInst = new THREE.InstancedMesh(plaqueGeo, plaqueMat, meta.landmarks.length);
  const _pDummy = new THREE.Object3D();

  meta.landmarks.forEach((lm, idx) => {
    const [dx, dz] = plaqueOffsets[lm.id] || [0, 4.6];
    const px = lm.x + dx;
    const pz = lm.z + dz;
    const py = Math.max(sampleHeight(lm.x, lm.z), sampleHeight(px, pz)) + 2.35;
    plaqueMeta.push({ x: px, y: py, z: pz });
    _pDummy.position.set(px, py, pz);
    _pDummy.updateMatrix();
    plaqueInst.setMatrixAt(idx, _pDummy.matrix);
  });
  plaqueInst.instanceMatrix.needsUpdate = true;
  plaqueInst.computeBoundingSphere();
  group.add(plaqueInst);

  // Clickable Realm Crest Medallions on Layer 1 (1 single InstancedMesh draw call!)
  const crestAtlas = createCrestAtlasTexture(meta.landmarks);
  const crestGeo = createInstancedAtlasGeo(3.3, 3.3, meta.landmarks, crestAtlas.cols, crestAtlas.rows);
  const crestMeta = meta.landmarks.map((lm) => ({
    id: lm.id,
    x: lm.x,
    z: lm.z,
    baseY: Math.max(1.5, sampleHeight(lm.x, lm.z)) + (lm.heroTier === 'hero' ? 7.8 : 5.4),
  }));
  const crestMat = createInstancedAtlasMaterial({
    map: crestAtlas.tex,
    cols: crestAtlas.cols,
    rows: crestAtlas.rows,
    roughness: 0.34,
    metalness: 0.45,
    cacheKey: 'lotr_crest_atlas_v1',
  });

  const crestInst = new THREE.InstancedMesh(crestGeo, crestMat, meta.landmarks.length);
  crestInst.layers.enable(1);
  const _cDummy = new THREE.Object3D();
  for (let i = 0; i < crestMeta.length; i++) {
    const cm = crestMeta[i];
    _cDummy.position.set(cm.x, cm.baseY, cm.z);
    _cDummy.updateMatrix();
    crestInst.setMatrixAt(i, _cDummy.matrix);
  }
  crestInst.instanceMatrix.needsUpdate = true;
  crestInst.computeBoundingSphere();
  group.add(crestInst);
  const pickables = [crestInst];

  // State
  let selectedId = null;
  let beaconsLit = false;
  let beaconCascadeTime = 0;
  const _orbPos = new THREE.Vector3();

  return {
    group,
    pickables,
    crestInst,
    setSelectedLandmark(id) {
      selectedId = id;
    },
    setBeaconsLit(lit) {
      beaconsLit = lit;
      if (lit) beaconCascadeTime = 0;
    },
    setQuestsVisible(visible) {
      questGroup.visible = visible;
    },
    setPlaquesVisible(visible) {
      plaqueInst.visible = visible;
    },
    setQuality(nextTier) {
      for (const m of staticMeshes) m.castShadow = nextTier.shadows;
    },
    setAtmosphere(cfg) {
      if (sauronEyeCoreMat) sauronEyeCoreMat.emissiveIntensity = 2.2 + cfg.mordorGlow * 0.9;
      if (sauronBeamMat) sauronBeamMat.opacity = cfg.key === 'sunny' ? 0.14 : 0.32;
      if (doomCraterMat) doomCraterMat.emissiveIntensity = 2.0 + cfg.mordorGlow * 1.1;
      if (ithildinMat) ithildinMat.emissiveIntensity = 0.7 + cfg.evenstarGlow * 1.25;
      if (lothlorienMirrorMat) lothlorienMirrorMat.emissiveIntensity = 0.75 + cfg.evenstarGlow * 1.1;
      if (morgulMat) morgulMat.emissiveIntensity = 0.85 + cfg.evenstarGlow * 0.9;
    },
    update(dt, elapsed, camPos) {
      // Eye of Sauron sweeps slowly across Mordor & Gondor
      if (sauronEyeGroup) {
        sauronEyeGroup.rotation.y = Math.sin(elapsed * 0.42) * 0.95 - 0.5;
      }

      // Mount Doom embers drift upward continuously
      if (doomEmbers && doomEmberBase) {
        const attr = doomEmbers.geometry.attributes.position;
        for (let i = 0; i < doomEmberBase.length; i++) {
          const [bx, by, bz, phase] = doomEmberBase[i];
          const t = (elapsed * 0.28 + phase) % 1.0;
          attr.setXYZ(
            i,
            bx + Math.sin(elapsed * 1.6 + i) * 0.9 * t,
            by + t * 8.5,
            bz + Math.cos(elapsed * 1.4 + i) * 0.9 * t,
          );
        }
        attr.needsUpdate = true;
      }

      // Sequential Beacon ignition cascade (Amon Din -> Halifirien)
      if (beaconsLit) {
        beaconCascadeTime += dt;
      }
      for (let i = 0; i < beacons.length; i++) {
        const b = beacons[i];
        const delay = i * 0.62;
        const targetInt = beaconsLit && beaconCascadeTime >= delay ? 1.0 : 0.0;
        b.intensity = THREE.MathUtils.lerp(b.intensity, targetInt, 1 - Math.exp(-dt * 4.2));
        const active = b.intensity > 0.02;
        b.flameCone.visible = active;
        b.halo.visible = active;
        if (active) {
          const flicker = 0.85 + 0.22 * Math.sin(elapsed * 9.5 + i * 2.1);
          b.flameCone.scale.set(b.intensity, b.intensity * flicker, b.intensity);
          b.flameMat.opacity = b.intensity * 0.85;
          b.halo.material.opacity = b.intensity * 0.88 * flicker;
          b.halo.scale.setScalar(5.5 * b.intensity * flicker);
        }
      }

      // Animated quest travelers gliding along visible routes
      if (questGroup.visible) {
        for (const qt of questTravelers) {
          const t = (elapsed * qt.speed) % 1.0;
          qt.curve.getPointAt(t, _orbPos);
          qt.orb.position.copy(_orbPos);
        }
      }

      // Camera-facing engraved plaques (always legible from every direction)
      if (plaqueInst.visible) {
        for (let i = 0; i < plaqueMeta.length; i++) {
          const pm = plaqueMeta[i];
          _pDummy.position.set(pm.x, pm.y, pm.z);
          _pDummy.lookAt(camPos.x, pm.y + 0.85, camPos.z);
          _pDummy.updateMatrix();
          plaqueInst.setMatrixAt(i, _pDummy.matrix);
        }
        plaqueInst.instanceMatrix.needsUpdate = true;
      }

      // Medallions gently face camera & bob slightly (1 InstancedMesh draw call!)
      for (let i = 0; i < crestMeta.length; i++) {
        const cm = crestMeta[i];
        const isSel = cm.id === selectedId;
        const bob = Math.sin(elapsed * 2.0 + i) * 0.22;
        _cDummy.position.set(cm.x, cm.baseY + bob + (isSel ? 1.35 : 0.0), cm.z);
        _cDummy.scale.setScalar(isSel ? 1.32 : 1.0);
        _cDummy.lookAt(camPos.x, _cDummy.position.y + 1.2, camPos.z);
        _cDummy.updateMatrix();
        crestInst.setMatrixAt(i, _cDummy.matrix);
      }
      crestInst.instanceMatrix.needsUpdate = true;
    },
  };
}
