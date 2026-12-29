import * as THREE from 'three';
import { AirdropState, LootItem, PlaneState, ZoneState } from './types';
import { RARITY_COLORS } from './constants';

interface Tracer {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  grow: number;
}

export interface SmokeCloud {
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  group: THREE.Group;
}

export class VFXManager {
  private scene: THREE.Scene;
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  public smokeClouds: SmokeCloud[] = [];
  private lootMeshes = new Map<number, THREE.Group>();
  private airdropMeshes = new Map<number, THREE.Group>();

  // Blue Zone 3D Wall
  private zoneMesh: THREE.Mesh;
  private zoneUniforms: { uTime: { value: number } };

  // Transport / Airdrop Plane
  private planeGroup: THREE.Group;
  private propellers: THREE.Object3D[] = [];

  // Shared particle geometries
  private sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private smokeGeo = new THREE.DodecahedronGeometry(1, 1);

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // 1. Electric Blue Zone Wall
    this.zoneUniforms = { uTime: { value: 0 } };
    const zoneGeo = new THREE.CylinderGeometry(1, 1, 160, 72, 1, true);
    const zoneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.zoneUniforms.uTime,
        uColor: { value: new THREE.Color(0x1da1ff) }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          float scan = sin(vWorldPos.y * 1.4 - uTime * 4.5) * 0.5 + 0.5;
          float grid = sin(vUv.x * 160.0 + uTime * 1.2) * 0.5 + 0.5;
          float edgeFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
          float alpha = (0.16 + scan * 0.12 + grid * 0.06) * edgeFade;
          vec3 col = mix(uColor, vec3(0.75, 0.94, 1.0), scan * 0.45);
          gl_FragColor = vec4(col, alpha);
        }
      `
    });
    this.zoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
    this.zoneMesh.position.y = 75;
    this.scene.add(this.zoneMesh);

    // 2. C-130 Cargo Plane
    this.planeGroup = this.buildPlane();
    this.planeGroup.visible = false;
    this.scene.add(this.planeGroup);
  }

  private buildPlane(): THREE.Group {
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.55, metalness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.6 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.4 });

    // Fuselage
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.2, 22, 12), hullMat);
    body.rotation.x = Math.PI / 2;
    g.add(body);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 10), hullMat);
    nose.scale.set(1, 0.9, 1.6);
    nose.position.z = 11;
    g.add(nose);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 8, 10), hullMat);
    tailCone.rotation.x = -Math.PI / 2;
    tailCone.position.set(0, 0.5, -14.5);
    g.add(tailCone);

    // High Wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(34, 0.55, 4.4), wingMat);
    wing.position.set(0, 1.6, 1.5);
    g.add(wing);

    // Tail fins
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 4.0), wingMat);
    vFin.position.set(0, 3.8, -14.5);
    g.add(vFin);
    const hFin = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.35, 2.4), wingMat);
    hFin.position.set(0, 1.5, -15.0);
    g.add(hFin);

    // 4 Engines + Spinning Propellers
    for (const ex of [-10.5, -5.5, 5.5, 10.5]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 3.2, 8), darkMat);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(ex, 0.8, 3.4);
      g.add(eng);

      const prop = new THREE.Group();
      prop.position.set(ex, 0.8, 5.2);
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.18, 0.08), darkMat);
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.08), darkMat);
      prop.add(blade1, blade2);
      g.add(prop);
      this.propellers.push(prop);
    }

    return g;
  }

  public spawnTracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffe082): void {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.075, maxLife: 0.075 });
  }

  public spawnImpact(x: number, y: number, z: number, type: 'blood' | 'spark' | 'dust'): void {
    const count = type === 'blood' ? 8 : 6;
    const color = type === 'blood' ? 0xdc2626 : type === 'spark' ? 0xfbbf24 : 0xa89b82;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, mat.clone());
      mesh.position.set(x, y, z);
      const spd = type === 'blood' ? 3.5 : 4.5;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * spd * 2,
        vy: 1.5 + Math.random() * spd,
        vz: (Math.random() - 0.5) * spd * 2,
        gravity: 13,
        life: 0.3 + Math.random() * 0.2,
        maxLife: 0.45,
        grow: type === 'dust' ? 2.2 : -0.5
      });
    }
  }

  public spawnExplosion(x: number, y: number, z: number): void {
    // Fireball puffs + black smoke + sparks
    for (let i = 0; i < 24; i++) {
      const isFire = i < 12;
      const mat = new THREE.MeshBasicMaterial({
        color: isFire ? (i % 2 === 0 ? 0xff7b00 : 0xffd166) : 0x2a2a2e,
        transparent: true,
        opacity: isFire ? 0.95 : 0.82
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 1.2, y + 0.4, z + (Math.random() - 0.5) * 1.2);
      const s = isFire ? 0.65 + Math.random() * 0.6 : 0.9 + Math.random() * 0.8;
      mesh.scale.setScalar(s);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * (isFire ? 11 : 7),
        vy: 3.5 + Math.random() * (isFire ? 9 : 7),
        vz: (Math.random() - 0.5) * (isFire ? 11 : 7),
        gravity: isFire ? 4 : -1.5,
        life: isFire ? 0.45 + Math.random() * 0.25 : 1.1 + Math.random() * 0.6,
        maxLife: isFire ? 0.7 : 1.7,
        grow: isFire ? 3.8 : 2.6
      });
    }
  }

  public spawnSmokeCloud(x: number, y: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.82
    });
    for (let i = 0; i < 14; i++) {
      const puff = new THREE.Mesh(this.smokeGeo, mat);
      const angle = (i / 14) * Math.PI * 2;
      const dist = Math.random() * 3.8;
      puff.position.set(Math.cos(angle) * dist, 1.2 + Math.random() * 2.5, Math.sin(angle) * dist);
      const sc = 1.8 + Math.random() * 1.4;
      puff.scale.setScalar(sc);
      group.add(puff);
    }
    group.scale.setScalar(0.15);
    this.scene.add(group);
    this.smokeClouds.push({ x, y, z, radius: 5.5, life: 13.0, group });
  }

  public syncLootMeshes(items: LootItem[]): void {
    const activeIds = new Set<number>();
    for (const item of items) {
      if (item.pickedUp) continue;
      activeIds.add(item.id);
      if (!this.lootMeshes.has(item.id)) {
        const mesh = this.createLootMesh(item);
        mesh.position.set(item.x, item.y + 0.18, item.z);
        this.scene.add(mesh);
        this.lootMeshes.set(item.id, mesh);
      }
    }

    for (const [id, mesh] of this.lootMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.lootMeshes.delete(id);
      }
    }
  }

  private createLootMesh(item: LootItem): THREE.Group {
    const g = new THREE.Group();
    const rarityHex = new THREE.Color(RARITY_COLORS[item.rarity] || '#ffffff');

    // Glowing rarity floor ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.38, 16),
      new THREE.MeshBasicMaterial({ color: rarityHex, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.12;
    g.add(ring);

    const itemMeshGroup = new THREE.Group();
    if (item.category === 'weapon') {
      const gunMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.45, metalness: 0.65 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.72), gunMat);
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.35), gunMat);
      barrel.position.set(0, 0.02, 0.45);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: rarityHex }));
      accent.position.y = 0.06;
      itemMeshGroup.add(body, barrel, accent);
    } else if (item.category === 'med') {
      const isDrink = item.subType === 'drink';
      const mesh = isDrink
        ? new THREE.Mesh(
            new THREE.CylinderGeometry(0.09, 0.09, 0.28, 10),
            new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.6 })
          )
        : new THREE.Mesh(
            new THREE.BoxGeometry(0.38, 0.22, 0.32),
            new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 })
          );
      itemMeshGroup.add(mesh);
      if (!isDrink) {
        const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 0.06), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
        cross1.position.y = 0.12;
        const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.18), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
        cross2.position.y = 0.12;
        itemMeshGroup.add(cross1, cross2);
      }
    } else if (item.category === 'helmet') {
      const h = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 8),
        new THREE.MeshStandardMaterial({ color: item.subType === '3' ? 0x1c2026 : 0x3b4d3b, roughness: 0.45, metalness: 0.45 })
      );
      itemMeshGroup.add(h);
    } else if (item.category === 'vest') {
      const v = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.4, 0.2),
        new THREE.MeshStandardMaterial({ color: item.subType === '3' ? 0x1e2228 : 0x4b5848, roughness: 0.6 })
      );
      itemMeshGroup.add(v);
    } else if (item.category === 'scope') {
      const sc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.07, 0.34, 10),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.8 })
      );
      sc.rotation.z = Math.PI / 2;
      itemMeshGroup.add(sc);
    } else if (item.category === 'throwable') {
      const gr = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 8, 8),
        new THREE.MeshStandardMaterial({ color: item.subType === 'frag' ? 0x365314 : 0x94a3b8, roughness: 0.6 })
      );
      itemMeshGroup.add(gr);
    } else {
      // Ammo box
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.2, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.65, metalness: 0.2 })
      );
      itemMeshGroup.add(box);
    }

    itemMeshGroup.name = 'spinner';
    g.add(itemMeshGroup);

    // Subtle vertical beacon for rare+ items
    if (item.rarity === 'epic' || item.rarity === 'mythic' || item.rarity === 'rare') {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.14, item.rarity === 'mythic' ? 3.2 : 1.5, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: rarityHex, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })
      );
      beam.position.y = item.rarity === 'mythic' ? 1.5 : 0.7;
      g.add(beam);
    }

    return g;
  }

  public syncAirdrops(airdrops: AirdropState[], dt: number): void {
    const active = new Set<number>();
    for (const drop of airdrops) {
      active.add(drop.id);
      let mesh = this.airdropMeshes.get(drop.id);
      if (!mesh) {
        mesh = this.createAirdropMesh();
        this.scene.add(mesh);
        this.airdropMeshes.set(drop.id, mesh);
      }
      mesh.position.set(drop.x, drop.y, drop.z);
      const chute = mesh.getObjectByName('chute');
      if (chute) chute.visible = !drop.landed;
      const smoke = mesh.getObjectByName('redsmoke');
      if (smoke) {
        smoke.visible = drop.landed && !drop.looted;
        if (smoke.visible) {
          smoke.rotation.y += dt * 0.8;
        }
      }
    }
    for (const [id, mesh] of this.airdropMeshes.entries()) {
      if (!active.has(id)) {
        this.scene.remove(mesh);
        this.airdropMeshes.delete(id);
      }
    }
  }

  private createAirdropMesh(): THREE.Group {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 1.65, 1.75),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.72 })
    );
    box.position.y = 0.82;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);

    const tarp = new THREE.Mesh(
      new THREE.BoxGeometry(1.82, 0.45, 1.82),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.65 })
    );
    tarp.position.y = 1.52;
    g.add(tarp);

    const chute = new THREE.Group();
    chute.name = 'chute';
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, roughness: 0.8 })
    );
    canopy.position.y = 5.2;
    chute.add(canopy);
    g.add(chute);

    // Rising Red Smoke Beacon!
    const redSmoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.4, 34, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    redSmoke.name = 'redsmoke';
    redSmoke.position.y = 18;
    redSmoke.visible = false;
    g.add(redSmoke);

    return g;
  }

  public update(dt: number, zone: ZoneState, plane: PlaneState): void {
    this.zoneUniforms.uTime.value += dt;

    // Update Blue Zone wall position & radius
    const r = Math.max(0.5, zone.currentRadius);
    this.zoneMesh.position.set(zone.currentX, 75, zone.currentZ);
    this.zoneMesh.scale.set(r, 1, r);

    // Update Plane
    this.planeGroup.visible = plane.active;
    if (plane.active) {
      this.planeGroup.position.set(plane.x, plane.y, plane.z);
      this.planeGroup.rotation.y = plane.yaw;
      for (const prop of this.propellers) {
        prop.rotation.z += dt * 28;
      }
    }

    // Spin loot items gently
    const t = performance.now() * 0.002;
    for (const mesh of this.lootMeshes.values()) {
      const sp = mesh.getObjectByName('spinner');
      if (sp) {
        sp.rotation.y = t;
        sp.position.y = Math.sin(t * 1.5) * 0.06;
      }
    }

    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = (tr.life / tr.maxLife) * 0.85;
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vy -= p.gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        if (p.grow !== 0) {
          const s = Math.max(0.05, p.mesh.scale.x + p.grow * dt);
          p.mesh.scale.setScalar(s);
        }
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, p.life / p.maxLife);
      }
    }

    // Update smoke clouds
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.scene.remove(sc.group);
        this.smokeClouds.splice(i, 1);
      } else {
        const targetScale = sc.life < 2.2 ? Math.max(0.05, sc.life / 2.2) : 1.0;
        const curr = sc.group.scale.x;
        const next = curr + (targetScale - curr) * Math.min(1, dt * 2.8);
        sc.group.scale.setScalar(next);
        sc.group.rotation.y += dt * 0.18;
      }
    }
  }

  public clearAll(): void {
    for (const tr of this.tracers) {
      this.scene.remove(tr.line);
      tr.line.geometry.dispose();
    }
    this.tracers = [];
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles = [];
    for (const sc of this.smokeClouds) {
      this.scene.remove(sc.group);
    }
    this.smokeClouds = [];
    for (const m of this.lootMeshes.values()) {
      this.scene.remove(m);
    }
    this.lootMeshes.clear();
    for (const m of this.airdropMeshes.values()) {
      this.scene.remove(m);
    }
    this.airdropMeshes.clear();
  }
}
