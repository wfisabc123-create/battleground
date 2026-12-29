import * as THREE from 'three';
import { GraphicsQuality } from './types';
import { HALF_MAP, MAP_SIZE, POIS, WATER_LEVEL } from './constants';
import { getProceduralTextures } from './textures';
import {
  createRng,
  generateTerrainMapCanvas,
  getRoadDistance,
  getTerrainHeight,
  getTerrainSlope,
  WorldCollision
} from './terrain';

export interface WorldHandles {
  root: THREE.Group;
  water: THREE.Mesh;
  waterUniforms: { uTime: { value: number } };
  clouds: THREE.Group;
  beaconLight: THREE.Object3D | null;
  sunLight: THREE.DirectionalLight;
  minimapCanvas: HTMLCanvasElement;
  buildingRects: Array<{ x: number; z: number; w: number; d: number; color: string }>;
}

export function buildWorld(
  scene: THREE.Scene,
  collision: WorldCollision,
  seed: number,
  quality: GraphicsQuality
): WorldHandles {
  collision.clear();
  const rng = createRng(seed);
  const tex = getProceduralTextures();
  const root = new THREE.Group();
  scene.add(root);

  const buildingRects: WorldHandles['buildingRects'] = [];

  // 1. Sky Dome + Atmospheric Fog + Sun Lighting
  scene.fog = new THREE.FogExp2(0xbfd4e6, quality === 'high' ? 0.0021 : 0.0026);

  const skyGeo = new THREE.SphereGeometry(720, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(0x2864a8) },
      uMidColor: { value: new THREE.Color(0x88b8df) },
      uHorizonColor: { value: new THREE.Color(0xead9be) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.42, -0.72).normalize() }
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.85, h));
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.88, 0.65) * pow(sunAmt, 16.0) * 0.42;
        col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9965, 0.9992, sunAmt) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  root.add(skyMesh);

  // Soft stylized clouds
  const clouds = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.78
  });
  const cloudGeo = new THREE.SphereGeometry(1, 8, 6);
  for (let i = 0; i < 26; i++) {
    const cg = new THREE.Group();
    const cx = (rng() - 0.5) * 620;
    const cz = (rng() - 0.5) * 620;
    const cy = 115 + rng() * 42;
    const puffs = 3 + Math.floor(rng() * 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      m.position.set((p - 1.5) * 11 + (rng() - 0.5) * 6, (rng() - 0.5) * 3, (rng() - 0.5) * 8);
      m.scale.set(11 + rng() * 10, 3.8 + rng() * 2.5, 8 + rng() * 7);
      cg.add(m);
    }
    cg.position.set(cx, cy, cz);
    clouds.add(cg);
  }
  root.add(clouds);

  // Hemisphere & Directional Sun Light
  const hemi = new THREE.HemisphereLight(0xaad2f5, 0x5c533c, 0.92);
  root.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.25);
  sunLight.position.set(140, 128, -165);
  sunLight.castShadow = true;
  const shadowSize = quality === 'high' ? 2048 : 1024;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 480;
  const d = 145;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  root.add(sunLight);
  root.add(sunLight.target);

  // 2. Terrain Mesh + Baked Map Texture
  const terrainTexSize = quality === 'high' ? 1024 : 512;
  const terrainCanvas = generateTerrainMapCanvas(terrainTexSize);
  const terrainTexture = new THREE.CanvasTexture(terrainCanvas);
  terrainTexture.colorSpace = THREE.SRGBColorSpace;
  terrainTexture.anisotropy = 8;

  // Separate crisp minimap canvas (512x512)
  const minimapCanvas = document.createElement('canvas');
  minimapCanvas.width = 512;
  minimapCanvas.height = 512;
  const mctx = minimapCanvas.getContext('2d')!;
  mctx.drawImage(terrainCanvas, 0, 0, 512, 512);

  const segs = quality === 'high' ? 168 : 112;
  const terrainGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, getTerrainHeight(vx, vz));
  }
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTexture,
    bumpMap: tex.grassBump,
    bumpScale: 0.25,
    roughness: 0.92,
    metalness: 0.02
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // 3. Animated Shimmering Ocean
  const waterUniforms = { uTime: { value: 0 } };
  const waterGeo = new THREE.PlaneGeometry(1300, 1300, 48, 48);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: waterUniforms.uTime,
      uDeepColor: { value: new THREE.Color(0x0b3a58) },
      uShallowColor: { value: new THREE.Color(0x1f7a96) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.42, -0.72).normalize() }
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      void main() {
        vec3 p = position;
        float w = sin(p.x * 0.08 + uTime * 1.4) * 0.14 + cos(p.z * 0.09 + uTime * 1.1) * 0.12;
        p.y += w;
        vWave = w;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying float vWave;
      void main() {
        float distCenter = length(vWorldPos.xz);
        float shallow = 1.0 - smoothstep(155.0, 260.0, distCenter);
        vec3 col = mix(uDeepColor, uShallowColor, shallow);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vec3(
          cos(vWorldPos.x * 0.25 + uTime * 1.9) * 0.12,
          1.0,
          sin(vWorldPos.z * 0.27 + uTime * 1.6) * 0.12
        ));
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        col = mix(col, vec3(0.65, 0.85, 0.96), fresnel * 0.42);
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 96.0);
        col += vec3(1.0, 0.94, 0.8) * spec * 0.95;
        col += vec3(0.12, 0.18, 0.22) * smoothstep(0.14, 0.24, vWave);
        gl_FragColor = vec4(col, 0.88);
      }
    `
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = WATER_LEVEL;
  root.add(water);

  // Shared materials for structures
  const concreteMat = new THREE.MeshStandardMaterial({
    map: tex.concrete,
    bumpMap: tex.concreteBump,
    bumpScale: 0.12,
    roughness: 0.88
  });
  const warmWallMat = new THREE.MeshStandardMaterial({
    map: tex.concrete,
    color: 0xe6d4b3,
    roughness: 0.86
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: tex.brick,
    roughness: 0.9
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: tex.roof,
    roughness: 0.8
  });
  const darkRoofMat = new THREE.MeshStandardMaterial({
    map: tex.metal,
    color: 0x3b434d,
    roughness: 0.65,
    metalness: 0.35
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.wood,
    roughness: 0.85
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: tex.metal,
    roughness: 0.5,
    metalness: 0.55
  });
  const sandbagMat = new THREE.MeshStandardMaterial({
    map: tex.sandbag,
    roughness: 0.95
  });

  // Helper to add a box mesh + collider
  const addSolidBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    materialType: 'stone' | 'wood' | 'metal' = 'stone',
    castShadow = true
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    root.add(mesh);
    collision.addBox({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y,
      maxY: y + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      material: materialType
    });
    return mesh;
  };

  // Helper: Enterable PUBG-style House (4 walls with 2 doorways + windows + pitched roof + interior loot!)
  const buildHouse = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    wallH: number,
    wallStyle: 'concrete' | 'brick' | 'warm',
    tier: 'high' | 'mid' | 'low',
    doorAxis: 'z' | 'x' = 'z'
  ) => {
    const baseY = getTerrainHeight(cx, cz) - 0.15;
    const mat = wallStyle === 'brick' ? brickMat : wallStyle === 'warm' ? warmWallMat : concreteMat;
    const t = 0.35; // wall thickness
    const doorW = 2.4;

    // Foundation slab
    addSolidBox(cx, baseY - 0.6, cz, w + 0.4, 0.8, d + 0.4, concreteMat, 'stone', false);
    const floorY = baseY + 0.2;

    if (doorAxis === 'z') {
      // Front & Back walls with doorways
      const sideW = (w - doorW) / 2;
      for (const s of [-1, 1]) {
        const wz = cz + s * (d / 2 - t / 2);
        addSolidBox(cx - (doorW / 2 + sideW / 2), floorY, wz, sideW, wallH, t, mat, 'stone');
        addSolidBox(cx + (doorW / 2 + sideW / 2), floorY, wz, sideW, wallH, t, mat, 'stone');
        // Lintel above doorway
        addSolidBox(cx, floorY + 2.55, wz, doorW, wallH - 2.55, t, mat, 'stone', false);
      }
      // Left & Right walls with window cutouts
      const segD = d * 0.32;
      for (const s of [-1, 1]) {
        const wx = cx + s * (w / 2 - t / 2);
        addSolidBox(wx, floorY, cz - (d / 2 - segD / 2), t, wallH, segD, mat, 'stone');
        addSolidBox(wx, floorY, cz + (d / 2 - segD / 2), t, wallH, segD, mat, 'stone');
        // Window sill & header
        const winD = d - segD * 2;
        addSolidBox(wx, floorY, cz, t, 1.05, winD, mat, 'stone');
        addSolidBox(wx, floorY + 2.35, cz, t, wallH - 2.35, winD, mat, 'stone', false);
      }
    } else {
      // Doors on X sides
      const sideD = (d - doorW) / 2;
      for (const s of [-1, 1]) {
        const wx = cx + s * (w / 2 - t / 2);
        addSolidBox(wx, floorY, cz - (doorW / 2 + sideD / 2), t, wallH, sideD, mat, 'stone');
        addSolidBox(wx, floorY, cz + (doorW / 2 + sideD / 2), t, wallH, sideD, mat, 'stone');
        addSolidBox(wx, floorY + 2.55, cz, t, wallH - 2.55, doorW, mat, 'stone', false);
      }
      const segW = w * 0.32;
      for (const s of [-1, 1]) {
        const wz = cz + s * (d / 2 - t / 2);
        addSolidBox(cx - (w / 2 - segW / 2), floorY, wz, segW, wallH, t, mat, 'stone');
        addSolidBox(cx + (w / 2 - segW / 2), floorY, wz, segW, wallH, t, mat, 'stone');
        const winW = w - segW * 2;
        addSolidBox(cx, floorY, wz, winW, 1.05, t, mat, 'stone');
        addSolidBox(cx, floorY + 2.35, wz, winW, wallH - 2.35, t, mat, 'stone', false);
      }
    }

    // Ceiling & Pitched Roof
    const roofGeo = new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.5, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roofMesh = new THREE.Mesh(roofGeo, wallStyle === 'concrete' ? darkRoofMat : roofMat);
    roofMesh.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    roofMesh.position.set(cx, floorY + wallH + 1.15, cz);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    root.add(roofMesh);

    // Ceiling blocker
    collision.addBox({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: floorY + wallH - 0.1,
      maxY: floorY + wallH + 0.3,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      material: 'stone'
    });

    // Interior crates & loot spawn points
    addSolidBox(cx - w * 0.28, floorY, cz - d * 0.25, 1.1, 1.0, 1.1, woodMat, 'wood');
    collision.lootSpawnPoints.push({ x: cx + w * 0.18, y: floorY + 0.15, z: cz + d * 0.16, tier });
    collision.lootSpawnPoints.push({ x: cx - w * 0.16, y: floorY + 0.15, z: cz + d * 0.18, tier });
    collision.lootSpawnPoints.push({ x: cx + w * 0.2, y: floorY + 0.15, z: cz - d * 0.2, tier });

    buildingRects.push({ x: cx, z: cz, w, d, color: '#d4c2a1' });
  };

  // Helper: Corrugated Shipping Container
  const containerColors = [0xb9382c, 0x255a8c, 0x2e6e48, 0xc78f24, 0x7a472e, 0x4b5563];
  const buildContainer = (cx: number, cz: number, rotated: boolean, stacked = false, colorIdx = 0) => {
    const w = rotated ? 2.8 : 7.6;
    const d = rotated ? 7.6 : 2.8;
    const h = 2.8;
    const baseY = getTerrainHeight(cx, cz) - 0.05;
    const cMat = new THREE.MeshStandardMaterial({
      map: tex.container,
      bumpMap: tex.containerBump,
      bumpScale: 0.15,
      color: containerColors[colorIdx % containerColors.length],
      roughness: 0.62,
      metalness: 0.38
    });
    addSolidBox(cx, baseY, cz, w, h, d, cMat, 'metal');
    if (stacked) {
      const cMat2 = cMat.clone();
      cMat2.color.setHex(containerColors[(colorIdx + 2) % containerColors.length]);
      addSolidBox(cx, baseY + h, cz, w, h, d, cMat2, 'metal');
    }
    buildingRects.push({ x: cx, z: cz, w, d, color: '#60a5fa' });
  };

  // ==========================================
  // POI 1: POCHINKI (Central Town)
  // ==========================================
  const px0 = POIS[0].x;
  const pz0 = POIS[0].z;
  buildHouse(px0 - 19, pz0 - 16, 10, 8.5, 3.6, 'warm', 'high', 'z');
  buildHouse(px0 + 19, pz0 - 15, 11, 9, 3.6, 'brick', 'high', 'z');
  buildHouse(px0 - 20, pz0 + 14, 9.5, 9, 3.6, 'concrete', 'high', 'x');
  buildHouse(px0 + 20, pz0 + 16, 10.5, 8.5, 3.6, 'warm', 'high', 'x');
  buildHouse(px0 - 34, pz0 - 1, 8.5, 11, 3.6, 'brick', 'mid', 'x');
  buildHouse(px0 + 35, pz0 + 1, 9, 10, 3.6, 'concrete', 'mid', 'x');

  // Town center sandbag cover & crates
  const pCenterY = getTerrainHeight(px0, pz0);
  addSolidBox(px0 - 5, pCenterY, pz0, 1.0, 1.15, 4.5, sandbagMat, 'stone');
  addSolidBox(px0 + 5, pCenterY, pz0, 1.0, 1.15, 4.5, sandbagMat, 'stone');
  addSolidBox(px0, pCenterY, pz0 - 6, 4.2, 1.15, 1.0, sandbagMat, 'stone');
  collision.lootSpawnPoints.push({ x: px0, y: pCenterY + 0.15, z: pz0, tier: 'high' });

  // ==========================================
  // POI 2: MILITARY BASE (South Compound)
  // ==========================================
  const mx0 = POIS[1].x;
  const mz0 = POIS[1].z;
  const mBaseY = getTerrainHeight(mx0, mz0);

  // Military Hangar (Large open-ended curved hangar!)
  const hx = mx0 - 14;
  const hz = mz0 - 6;
  const hW = 14;
  const hD = 22;
  addSolidBox(hx, mBaseY - 0.5, hz, hW + 1, 0.7, hD + 1, concreteMat, 'stone', false);
  addSolidBox(hx - hW / 2, mBaseY + 0.2, hz, 0.5, 5.2, hD, metalMat, 'metal');
  addSolidBox(hx + hW / 2, mBaseY + 0.2, hz, 0.5, 5.2, hD, metalMat, 'metal');
  const hangarRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(hW / 2 + 0.2, hW / 2 + 0.2, hD + 0.4, 14, 1, false, 0, Math.PI),
    darkRoofMat
  );
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.y = Math.PI / 2;
  hangarRoof.position.set(hx, mBaseY + 5.3, hz);
  hangarRoof.castShadow = true;
  hangarRoof.receiveShadow = true;
  root.add(hangarRoof);
  buildingRects.push({ x: hx, z: hz, w: hW, d: hD, color: '#94a3b8' });

  // Crates & High-tier loot inside Hangar
  addSolidBox(hx - 3.5, mBaseY + 0.2, hz - 4, 2.2, 1.6, 2.2, woodMat, 'wood');
  addSolidBox(hx + 3.2, mBaseY + 0.2, hz + 5, 2.2, 1.6, 2.2, woodMat, 'wood');
  collision.lootSpawnPoints.push({ x: hx, y: mBaseY + 0.35, z: hz - 6, tier: 'high' });
  collision.lootSpawnPoints.push({ x: hx, y: mBaseY + 0.35, z: hz + 2, tier: 'high' });
  collision.lootSpawnPoints.push({ x: hx + 2.5, y: mBaseY + 0.35, z: hz - 2, tier: 'high' });

  // Military Barracks & Watchtower
  buildHouse(mx0 + 18, mz0 - 8, 12, 9, 3.8, 'concrete', 'high', 'x');
  buildHouse(mx0 + 16, mz0 + 16, 11, 8.5, 3.8, 'concrete', 'high', 'z');

  // Watchtower
  const wtx = mx0 - 12;
  const wtz = mz0 + 19;
  const wtY = getTerrainHeight(wtx, wtz);
  for (const sx of [-2.2, 2.2]) {
    for (const sz of [-2.2, 2.2]) {
      addSolidBox(wtx + sx, wtY, wtz + sz, 0.45, 7.5, 0.45, metalMat, 'metal');
    }
  }
  addSolidBox(wtx, wtY + 6.8, wtz, 5.4, 0.35, 5.4, woodMat, 'wood');
  addSolidBox(wtx, wtY + 7.15, wtz - 2.55, 5.4, 1.1, 0.25, metalMat, 'metal');
  addSolidBox(wtx, wtY + 7.15, wtz + 2.55, 5.4, 1.1, 0.25, metalMat, 'metal');
  addSolidBox(wtx - 2.55, wtY + 7.15, wtz, 0.25, 1.1, 5.0, metalMat, 'metal');
  addSolidBox(wtx + 2.55, wtY + 7.15, wtz, 0.25, 1.1, 5.0, metalMat, 'metal');
  const wtRoof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 1.8, 4), darkRoofMat);
  wtRoof.rotation.y = Math.PI / 4;
  wtRoof.position.set(wtx, wtY + 10.6, wtz);
  wtRoof.castShadow = true;
  root.add(wtRoof);
  // Sandbag perimeter around Military Base
  addSolidBox(mx0, mBaseY, mz0 - 24, 9, 1.2, 1.1, sandbagMat, 'stone');
  addSolidBox(mx0 + 14, mBaseY, mz0 - 24, 8, 1.2, 1.1, sandbagMat, 'stone');
  addSolidBox(mx0 - 27, mBaseY, mz0 + 6, 1.1, 1.2, 10, sandbagMat, 'stone');

  // ==========================================
  // POI 3: GEORGOPOL CONTAINER YARD (Northwest)
  // ==========================================
  const gx0 = POIS[2].x;
  const gz0 = POIS[2].z;
  const gBaseY = getTerrainHeight(gx0, gz0);
  // Concrete pier pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(58, 0.4, 54), concreteMat);
  pad.position.set(gx0, gBaseY - 0.1, gz0);
  pad.receiveShadow = true;
  root.add(pad);

  const containerLayout: Array<[number, number, boolean, boolean, number]> = [
    [-16, -15, false, true, 0],
    [-4, -15, false, false, 1],
    [10, -15, false, true, 2],
    [-18, -3, true, false, 3],
    [-6, -2, false, true, 4],
    [9, -2, false, false, 0],
    [19, -4, true, true, 1],
    [-14, 10, false, false, 2],
    [0, 11, false, true, 5],
    [13, 12, false, false, 3],
    [-20, 16, false, false, 1]
  ];
  for (const [ox, oz, rot, stack, ci] of containerLayout) {
    buildContainer(gx0 + ox, gz0 + oz, rot, stack, ci);
  }
  for (let i = 0; i < 9; i++) {
    collision.lootSpawnPoints.push({
      x: gx0 + (rng() - 0.5) * 42,
      y: gBaseY + 0.2,
      z: gz0 + (rng() - 0.5) * 38,
      tier: 'high'
    });
  }

  // ==========================================
  // POI 4: SCHOOL & RUINS (Northeast)
  // ==========================================
  const rx0 = POIS[3].x;
  const rz0 = POIS[3].z;
  const rBaseY = getTerrainHeight(rx0, rz0);
  buildHouse(rx0 + 12, rz0 - 12, 13, 9, 4.0, 'brick', 'mid', 'z');
  // Ancient stone ruin walls & columns forming tactical cover arena
  addSolidBox(rx0 - 14, rBaseY, rz0 - 8, 12, 2.8, 0.9, concreteMat, 'stone');
  addSolidBox(rx0 - 18, rBaseY, rz0 + 4, 0.9, 3.2, 12, concreteMat, 'stone');
  addSolidBox(rx0 - 6, rBaseY, rz0 + 14, 14, 2.4, 0.9, concreteMat, 'stone');
  addSolidBox(rx0 + 8, rBaseY, rz0 + 8, 0.9, 2.9, 10, concreteMat, 'stone');
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const colX = rx0 - 6 + Math.cos(angle) * 8;
    const colZ = rz0 + 3 + Math.sin(angle) * 8;
    const colH = 2.6 + (i % 3) * 1.1;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, colH, 10), concreteMat);
    col.position.set(colX, rBaseY + colH / 2, colZ);
    col.castShadow = true;
    col.receiveShadow = true;
    root.add(col);
    collision.addCylinder({ x: colX, z: colZ, radius: 0.65, minY: rBaseY, maxY: rBaseY + colH, material: 'stone' });
  }
  collision.lootSpawnPoints.push({ x: rx0 - 6, y: rBaseY + 0.2, z: rz0 + 3, tier: 'high' });
  collision.lootSpawnPoints.push({ x: rx0 - 13, y: rBaseY + 0.2, z: rz0 + 6, tier: 'mid' });
  collision.lootSpawnPoints.push({ x: rx0 + 3, y: rBaseY + 0.2, z: rz0 + 10, tier: 'mid' });

  // ==========================================
  // POI 5: WOODLANDS CABINS (Southwest)
  // ==========================================
  const wx0 = POIS[4].x;
  const wz0 = POIS[4].z;
  buildHouse(wx0 - 10, wz0 - 8, 8.5, 7.5, 3.3, 'warm', 'mid', 'z');
  buildHouse(wx0 + 11, wz0 + 9, 9.0, 8.0, 3.3, 'brick', 'mid', 'x');
  // Timber log piles
  const wBaseY = getTerrainHeight(wx0, wz0);
  addSolidBox(wx0, wBaseY, wz0 + 2, 5.0, 1.35, 1.6, woodMat, 'wood');
  addSolidBox(wx0 + 2, wBaseY, wz0 - 10, 1.6, 1.35, 4.8, woodMat, 'wood');
  collision.lootSpawnPoints.push({ x: wx0, y: wBaseY + 0.2, z: wz0 - 2, tier: 'mid' });

  // ==========================================
  // POI 6: LIGHTHOUSE BEACH (East Coast)
  // ==========================================
  const lx0 = POIS[5].x;
  const lz0 = POIS[5].z;
  const lBaseY = getTerrainHeight(lx0, lz0);
  // Red & white striped lighthouse tower
  const lhGroup = new THREE.Group();
  const stripeColors = [0xdc2626, 0xf8fafc, 0xdc2626, 0xf8fafc, 0xdc2626];
  for (let i = 0; i < 5; i++) {
    const rBot = 3.2 - i * 0.28;
    const rTop = 3.2 - (i + 1) * 0.28;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, 3.2, 16),
      new THREE.MeshStandardMaterial({ color: stripeColors[i], roughness: 0.72 })
    );
    seg.position.y = i * 3.2 + 1.6;
    seg.castShadow = true;
    seg.receiveShadow = true;
    lhGroup.add(seg);
  }
  // Lantern room & rotating beacon
  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(1.7, 1.7, 2.2, 12),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfbbf24, emissiveIntensity: 1.6, roughness: 0.2 })
  );
  lantern.position.y = 17.1;
  lhGroup.add(lantern);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.6, 12), darkRoofMat);
  cap.position.y = 19.0;
  lhGroup.add(cap);
  const beaconLight = new THREE.Group();
  beaconLight.position.y = 17.1;
  const beamGeo = new THREE.ConeGeometry(2.4, 24, 10, 1, true);
  beamGeo.rotateZ(-Math.PI / 2);
  beamGeo.translate(12, 0, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  beaconLight.add(new THREE.Mesh(beamGeo, beamMat));
  lhGroup.add(beaconLight);
  lhGroup.position.set(lx0, lBaseY - 0.3, lz0);
  root.add(lhGroup);
  collision.addCylinder({ x: lx0, z: lz0, radius: 3.1, minY: lBaseY, maxY: lBaseY + 18, material: 'stone' });
  buildHouse(lx0 - 14, lz0 + 10, 8.5, 7.5, 3.3, 'warm', 'mid', 'z');
  // Wooden pier extending into ocean
  addSolidBox(lx0 + 16, WATER_LEVEL + 0.5, lz0, 18, 0.4, 4.2, woodMat, 'wood');
  collision.lootSpawnPoints.push({ x: lx0 + 4, y: lBaseY + 0.2, z: lz0 - 5, tier: 'mid' });
  collision.lootSpawnPoints.push({ x: lx0 + 18, y: WATER_LEVEL + 0.95, z: lz0, tier: 'high' });

  // Scattered small roadside shacks & cover crates across the island
  const shackCoords: Array<[number, number]> = [
    [-58, -56], [56, -54], [-58, 42], [68, 72], [-18, -118], [52, -135], [-132, 8]
  ];
  for (const [sx, sz] of shackCoords) {
    const sy = getTerrainHeight(sx, sz);
    if (sy < 1.5) continue;
    buildHouse(sx, sz, 6.2, 5.8, 3.1, 'warm', 'low', rng() > 0.5 ? 'z' : 'x');
  }

  // Draw building footprints onto minimap canvas
  mctx.save();
  for (const br of buildingRects) {
    const mx = ((br.x + HALF_MAP) / MAP_SIZE) * 512;
    const mz = ((br.z + HALF_MAP) / MAP_SIZE) * 512;
    const mw = (br.w / MAP_SIZE) * 512;
    const md = (br.d / MAP_SIZE) * 512;
    mctx.fillStyle = br.color;
    mctx.fillRect(mx - mw / 2, mz - md / 2, Math.max(2, mw), Math.max(2, md));
    mctx.strokeStyle = 'rgba(0,0,0,0.5)';
    mctx.lineWidth = 0.8;
    mctx.strokeRect(mx - mw / 2, mz - md / 2, Math.max(2, mw), Math.max(2, md));
  }
  mctx.restore();

  // ==========================================
  // 4. Wrecked Tactical Vehicles (Props & Cover)
  // ==========================================
  const vehicleSpots: Array<[number, number, number]> = [
    [12, -48, 0.2], [-28, 32, 1.3], [48, 22, -0.7], [-66, -16, 0.8], [16, 78, -0.25], [-46, 98, 2.1]
  ];
  const jeepBodyMat = new THREE.MeshStandardMaterial({ color: 0x3f4d36, roughness: 0.72, metalness: 0.25 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x7aa2b8, roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.65 });

  for (const [vx, vz, rot] of vehicleSpots) {
    const vy = getTerrainHeight(vx, vz);
    const jeep = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 4.3), jeepBodyMat);
    chassis.position.y = 0.85;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    jeep.add(chassis);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.85, 2.2), jeepBodyMat);
    cabin.position.set(0, 1.65, -0.2);
    cabin.castShadow = true;
    jeep.add(cabin);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.62, 0.12), glassMat);
    wind.position.set(0, 1.65, 0.92);
    jeep.add(wind);
    for (const wx of [-1.02, 1.02]) {
      for (const wz of [-1.35, 1.35]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.32, 12), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.45, wz);
        wheel.castShadow = true;
        jeep.add(wheel);
      }
    }
    jeep.position.set(vx, vy - 0.05, vz);
    jeep.rotation.y = rot;
    root.add(jeep);
    collision.addCylinder({ x: vx, z: vz, radius: 1.85, minY: vy, maxY: vy + 2.1, material: 'metal' });
  }

  // ==========================================
  // 5. Instanced Nature: Pine Trees, Oak Trees, Rocks, Bushes, Grass
  // ==========================================
  const isBlockedSpot = (x: number, z: number, minPad = 2.5): boolean => {
    const h = getTerrainHeight(x, z);
    if (h < 1.6) return true;
    if (getRoadDistance(x, z).dist < 7.5) return true;
    for (const br of buildingRects) {
      if (Math.abs(x - br.x) < br.w / 2 + minPad && Math.abs(z - br.z) < br.d / 2 + minPad) {
        return true;
      }
    }
    for (const c of collision.cylinders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + minPad) return true;
    }
    return false;
  };

  // Place Trees (InstancedMesh for crisp shadows & ultra-high FPS)
  const treeCount = quality === 'high' ? 280 : 185;
  const pinePositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const oakPositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];

  for (let tries = 0; tries < treeCount * 6 && pinePositions.length + oakPositions.length < treeCount; tries++) {
    const tx = (rng() - 0.5) * (MAP_SIZE - 85);
    const tz = (rng() - 0.5) * (MAP_SIZE - 85);
    if (isBlockedSpot(tx, tz, 4.2)) continue;
    // Denser in Woodlands POI
    const distWood = Math.hypot(tx - POIS[4].x, tz - POIS[4].z);
    if (Math.hypot(tx - POIS[0].x, tz - POIS[0].z) < 38 && rng() < 0.78) continue;
    if (Math.hypot(tx - POIS[1].x, tz - POIS[1].z) < 42 && rng() < 0.85) continue;
    if (Math.hypot(tx - POIS[2].x, tz - POIS[2].z) < 40 && rng() < 0.9) continue;

    const ty = getTerrainHeight(tx, tz);
    const scale = 0.85 + rng() * 0.55;
    const entry = { x: tx, y: ty, z: tz, s: scale, rot: rng() * Math.PI * 2 };
    if (distWood < 75 || rng() < 0.58) {
      pinePositions.push(entry);
    } else {
      oakPositions.push(entry);
    }
    collision.addCylinder({
      x: tx,
      z: tz,
      radius: 0.42 * scale,
      minY: ty,
      maxY: ty + 6.5 * scale,
      material: 'wood'
    });
  }

  const dummy = new THREE.Object3D();
  const trunkMat = new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 0.95 });
  const pineLeafMat = new THREE.MeshStandardMaterial({ map: tex.foliage, color: 0x3b6e3c, roughness: 0.88 });
  const oakLeafMat = new THREE.MeshStandardMaterial({ map: tex.foliage, color: 0x57823a, roughness: 0.88 });

  // Pine instances (trunk + 2 layered cones)
  if (pinePositions.length > 0) {
    const pTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.36, 4.0, 7), trunkMat, pinePositions.length);
    const pCone1 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 5.2, 7), pineLeafMat, pinePositions.length);
    const pCone2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.75, 4.2, 7), pineLeafMat, pinePositions.length);
    pTrunk.castShadow = true;
    pCone1.castShadow = true;
    pCone2.castShadow = true;
    pCone1.receiveShadow = true;

    pinePositions.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 1.8 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      pTrunk.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 5.1 * p.s, p.z);
      dummy.updateMatrix();
      pCone1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.5 * p.s, p.z);
      dummy.updateMatrix();
      pCone2.setMatrixAt(i, dummy.matrix);
    });
    root.add(pTrunk, pCone1, pCone2);
  }

  // Oak instances (trunk + organic icosahedron canopy)
  if (oakPositions.length > 0) {
    const oTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 4.2, 7), trunkMat, oakPositions.length);
    const oCrown = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.55, 1), oakLeafMat, oakPositions.length);
    oTrunk.castShadow = true;
    oCrown.castShadow = true;
    oCrown.receiveShadow = true;

    oakPositions.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 2.0 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      oTrunk.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 5.2 * p.s, p.z);
      dummy.scale.set(p.s * 1.15, p.s * 0.9, p.s * 1.1);
      dummy.updateMatrix();
      oCrown.setMatrixAt(i, dummy.matrix);
    });
    root.add(oTrunk, oCrown);
  }

  // Boulders & Tactical Rocks (cover on open hills!)
  const rockCount = quality === 'high' ? 110 : 75;
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x777671, roughness: 0.94, flatShading: true });
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];

  for (let tries = 0; tries < rockCount * 5 && rocks.length < rockCount; tries++) {
    const rx = (rng() - 0.5) * (MAP_SIZE - 80);
    const rz = (rng() - 0.5) * (MAP_SIZE - 80);
    if (isBlockedSpot(rx, rz, 3.0)) continue;
    const ry = getTerrainHeight(rx, rz);
    const slope = getTerrainSlope(rx, rz);
    const sx = 1.1 + rng() * 1.9 + (slope > 0.25 ? 0.8 : 0);
    const sy = 0.85 + rng() * 1.3;
    const sz = 1.1 + rng() * 1.8;
    rocks.push({ x: rx, y: ry, z: rz, sx, sy, sz, rot: rng() * Math.PI * 2 });
    collision.addCylinder({
      x: rx,
      z: rz,
      radius: Math.max(sx, sz) * 0.78,
      minY: ry - 0.5,
      maxY: ry + sy * 0.95,
      material: 'stone'
    });
  }

  if (rocks.length > 0) {
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;
    rocks.forEach((r, i) => {
      dummy.position.set(r.x, r.y + r.sy * 0.35, r.z);
      dummy.rotation.set(rng() * 0.4, r.rot, rng() * 0.4);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    });
    root.add(rockInst);
  }

  // Crouch-Cover Bushes (non-colliding so players can hide inside!)
  const bushCount = quality === 'high' ? 190 : 120;
  const bushMat = new THREE.MeshStandardMaterial({ map: tex.foliage, color: 0x3b642c, roughness: 0.92 });
  const bushInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.05, 1), bushMat, bushCount);
  bushInst.receiveShadow = true;
  let bIdx = 0;
  for (let tries = 0; tries < bushCount * 5 && bIdx < bushCount; tries++) {
    const bx = (rng() - 0.5) * (MAP_SIZE - 90);
    const bz = (rng() - 0.5) * (MAP_SIZE - 90);
    if (isBlockedSpot(bx, bz, 2.0)) continue;
    const by = getTerrainHeight(bx, bz);
    const bs = 0.85 + rng() * 0.55;
    dummy.position.set(bx, by + bs * 0.55, bz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(bs * 1.15, bs * 0.85, bs * 1.1);
    dummy.updateMatrix();
    bushInst.setMatrixAt(bIdx, dummy.matrix);
    collision.bushes.push({ x: bx, y: by, z: bz, radius: bs });
    bIdx++;
  }
  bushInst.count = bIdx;
  root.add(bushInst);

  // Add outdoor loot spawns near roads, rocks, and POIs so looting is rich everywhere
  for (let i = 0; i < 48; i++) {
    const lx = (rng() - 0.5) * (MAP_SIZE - 110);
    const lz = (rng() - 0.5) * (MAP_SIZE - 110);
    const ly = getTerrainHeight(lx, lz);
    if (ly < 1.8) continue;
    collision.lootSpawnPoints.push({ x: lx, y: ly + 0.15, z: lz, tier: rng() < 0.3 ? 'mid' : 'low' });
  }

  return {
    root,
    water,
    waterUniforms,
    clouds,
    beaconLight,
    sunLight,
    minimapCanvas,
    buildingRects
  };
}
