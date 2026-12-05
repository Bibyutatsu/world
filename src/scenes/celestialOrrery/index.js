import * as THREE from 'three';

/**
 * Second dynamic scene ("Celestial Orrery") demonstrating lazy scene switching,
 * independent aerial bounds, and clean GPU disposal.
 */
export async function createScene({ scene, tier }) {
  scene.background = new THREE.Color('#060811');
  scene.fog = new THREE.FogExp2('#060811', 0.004);

  const hemi = new THREE.HemisphereLight('#78a2ff', '#1a120b', 0.9);
  const key = new THREE.DirectionalLight('#ffd38a', 2.8);
  key.position.set(25, 35, 20);
  const coreLight = new THREE.PointLight('#ff9f40', 220, 80, 1.5);
  scene.add(hemi, key, coreLight);

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d4a64a',
    roughness: 0.24,
    metalness: 0.88,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    color: '#181c26',
    roughness: 0.45,
    metalness: 0.35,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: '#ffe5a3',
    emissive: '#ff9c38',
    emissiveIntensity: 2.6,
    roughness: 0.2,
  });

  const group = new THREE.Group();

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(4.2, 2), coreMat);
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(7.2, 1), obsidianMat);
  shell.material.wireframe = true;
  group.add(core, shell);

  const rings = [];
  const ringConfigs = [
    { r: 10, tube: 0.24, speedX: 0.35, speedY: 0.2 },
    { r: 14.5, tube: 0.22, speedX: -0.22, speedY: 0.38 },
    { r: 19.5, tube: 0.28, speedX: 0.16, speedY: -0.26 },
    { r: 25, tube: 0.18, speedX: -0.14, speedY: -0.18 },
  ];

  for (const rc of ringConfigs) {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(rc.r, rc.tube, 14, 72), brassMat);
    mesh.rotation.set(rc.r * 0.2, rc.r * 0.3, 0);
    group.add(mesh);
    rings.push({ mesh, ...rc });
  }

  // Starfield
  const starCount = tier.starCount;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 90 + Math.random() * 140;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: '#d8e4ff', size: 0.6, sizeAttenuation: true }),
  );
  scene.add(stars, group);

  const viewpoints = [
    {
      id: 'orrery-wide',
      label: 'Orrery Wide',
      position: new THREE.Vector3(0, 14, 46),
      target: new THREE.Vector3(0, 0, 0),
    },
    {
      id: 'orrery-core',
      label: 'Clockwork Core',
      position: new THREE.Vector3(16, 8, 18),
      target: new THREE.Vector3(0, 0, 0),
    },
  ];

  return {
    initialView: viewpoints[0],
    viewpoints,
    bounds: {
      centerX: 0,
      centerZ: 0,
      maxRadius: 85,
      minY: -35,
      maxY: 65,
      groundClearance: 0,
      sampleGroundHeight: null,
    },
    setQuality() {},
    setAtmosphere() {},
    update(dt, elapsed) {
      core.rotation.y += dt * 0.35;
      shell.rotation.y -= dt * 0.22;
      shell.rotation.z = Math.sin(elapsed * 0.4) * 0.25;
      for (const r of rings) {
        r.mesh.rotation.x += dt * r.speedX;
        r.mesh.rotation.y += dt * r.speedY;
      }
    },
    dispose() {},
  };
}
