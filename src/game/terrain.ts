import { HALF_MAP, MAP_SIZE, POIS, WATER_LEVEL } from './constants';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isCover?: boolean;
  material?: 'stone' | 'wood' | 'metal' | 'foliage';
}

export interface CylinderCollider {
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
  material?: 'wood' | 'stone' | 'metal';
}

export interface RoadSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

export const ROADS: RoadSegment[] = [
  // Main North-South highway through Pochinki to Military Base
  { x1: -10, z1: -175, x2: 0, z2: -12, width: 8.5 },
  { x1: 0, z1: -12, x2: 18, z2: 122, width: 8.5 },
  // West road from Georgopol to Pochinki
  { x1: -115, z1: -85, x2: 0, z2: -12, width: 7.5 },
  // East road from Pochinki to Ruins & Lighthouse
  { x1: 0, z1: -12, x2: 108, z2: -88, width: 7.0 },
  { x1: 0, z1: -12, x2: 132, z2: 42, width: 6.5 },
  // Southwest loop through Woodlands to Military Base
  { x1: -115, z1: -85, x2: -102, z2: 76, width: 6.5 },
  { x1: -102, z1: 76, x2: 18, z2: 122, width: 7.0 }
];

// Deterministic PRNG (Mulberry32)
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - x1, pz - z1);
  let t = ((px - x1) * dx + (pz - z1) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function getRoadDistance(x: number, z: number): { dist: number; halfWidth: number } {
  let best = 9999;
  let bestHalf = 4;
  for (const r of ROADS) {
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
    if (d < best) {
      best = d;
      bestHalf = r.width * 0.5;
    }
  }
  return { dist: best, halfWidth: bestHalf };
}

export function getTerrainHeight(x: number, z: number): number {
  // Island distance mask (rounded organic island shape)
  const angle = Math.atan2(z, x);
  const coastJitter =
    Math.sin(angle * 3 + 0.6) * 14 +
    Math.cos(angle * 5 - 1.1) * 9 +
    Math.sin(angle * 7 + 2.2) * 5;
  const distFromCenter = Math.hypot(x, z);
  const islandRadius = 196 + coastJitter;

  // Smooth falloff near coast into ocean
  const edgeT = (distFromCenter - (islandRadius - 36)) / 48;
  const coastMask = 1 - Math.max(0, Math.min(1, edgeT));
  const smoothMask = coastMask * coastMask * (3 - 2 * coastMask);

  if (smoothMask <= 0.001) {
    return -3.2;
  }

  // Rolling hills using layered harmonics (fast & deterministic)
  let h =
    3.6 +
    Math.sin(x * 0.017 + 0.4) * Math.cos(z * 0.015 - 0.3) * 5.2 +
    Math.sin(x * 0.036 - z * 0.029) * 2.5 +
    Math.cos(x * 0.068 + z * 0.054 + 1.2) * 0.85;

  // Ridge hills in the north-west and south-east for sniper vantage points
  const hill1 = Math.exp(-((x + 48) ** 2 + (z + 112) ** 2) / 2100) * 11.5;
  const hill2 = Math.exp(-((x - 78) ** 2 + (z - 12) ** 2) / 1800) * 9.5;
  const hill3 = Math.exp(-((x + 65) ** 2 + (z - 18) ** 2) / 1600) * 7.0;
  h += hill1 + hill2 + hill3;

  // Flatten major POIs smoothly so buildings sit flush on the ground
  const poiFlats: Array<{ x: number; z: number; r: number; targetH: number }> = [
    { x: POIS[0].x, z: POIS[0].z, r: 44, targetH: 4.5 }, // Pochinki
    { x: POIS[1].x, z: POIS[1].z, r: 48, targetH: 4.2 }, // Military Base
    { x: POIS[2].x, z: POIS[2].z, r: 44, targetH: 2.8 }, // Georgopol Container Yard
    { x: POIS[3].x, z: POIS[3].z, r: 36, targetH: 7.2 }, // Ruins (elevated!)
    { x: POIS[4].x, z: POIS[4].z, r: 28, targetH: 4.0 }, // Woodlands
    { x: POIS[5].x, z: POIS[5].z, r: 22, targetH: 2.2 }  // Lighthouse
  ];

  for (const p of poiFlats) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 18) {
      const t = Math.max(0, Math.min(1, (d - p.r) / 18));
      const s = t * t * (3 - 2 * t);
      h = p.targetH * (1 - s) + h * s;
    }
  }

  return -3.2 + (h + 3.2) * smoothMask;
}

export function getTerrainSlope(x: number, z: number): number {
  const e = 1.5;
  const hx = getTerrainHeight(x + e, z) - getTerrainHeight(x - e, z);
  const hz = getTerrainHeight(x, z + e) - getTerrainHeight(x, z - e);
  return Math.hypot(hx, hz) / (2 * e);
}

export interface RaycastHit {
  dist: number;
  x: number;
  y: number;
  z: number;
  material: 'terrain' | 'stone' | 'wood' | 'metal' | 'foliage';
}

export class WorldCollision {
  public boxes: BoxCollider[] = [];
  public cylinders: CylinderCollider[] = [];
  public bushes: Array<{ x: number; y: number; z: number; radius: number }> = [];
  public lootSpawnPoints: Array<{ x: number; y: number; z: number; tier: 'high' | 'mid' | 'low' }> = [];

  public clear(): void {
    this.boxes = [];
    this.cylinders = [];
    this.bushes = [];
    this.lootSpawnPoints = [];
  }

  public addBox(box: BoxCollider): void {
    this.boxes.push(box);
  }

  public addCylinder(cyl: CylinderCollider): void {
    this.cylinders.push(cyl);
  }

  // Resolve horizontal circle vs boxes/cylinders and return updated x, z + floorY
  public resolveMovement(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number
  ): { x: number; z: number; floorY: number } {
    let nx = Math.max(-HALF_MAP + 10, Math.min(HALF_MAP - 10, x));
    let nz = Math.max(-HALF_MAP + 10, Math.min(HALF_MAP - 10, z));
    let floorY = Math.max(WATER_LEVEL - 0.8, getTerrainHeight(nx, nz));

    // Check boxes (building walls, floors, containers, crates)
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (nx + radius < b.minX || nx - radius > b.maxX || nz + radius < b.minZ || nz - radius > b.maxZ) {
        continue;
      }

      // Standing on top of box (floor/roof/container)
      if (y >= b.maxY - 0.55 && y <= b.maxY + 0.65) {
        if (b.maxY > floorY) floorY = b.maxY;
        continue;
      }

      // Vertical overlap?
      if (y + height <= b.minY + 0.05 || y >= b.maxY - 0.1) {
        continue;
      }

      // Push horizontally out of AABB
      const closestX = Math.max(b.minX, Math.min(nx, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(nz, b.maxZ));
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          nx += (dx / dist) * overlap;
          nz += (dz / dist) * overlap;
        } else {
          // Inside box: push along shallowest axis
          const penLeft = Math.abs(nx - b.minX);
          const penRight = Math.abs(b.maxX - nx);
          const penFront = Math.abs(nz - b.minZ);
          const penBack = Math.abs(b.maxZ - nz);
          const m = Math.min(penLeft, penRight, penFront, penBack);
          if (m === penLeft) nx = b.minX - radius;
          else if (m === penRight) nx = b.maxX + radius;
          else if (m === penFront) nz = b.minZ - radius;
          else nz = b.maxZ + radius;
        }
      }
    }

    // Check cylinders (tree trunks, rocks, lighthouse)
    for (let i = 0; i < this.cylinders.length; i++) {
      const c = this.cylinders[i];
      if (y + height <= c.minY || y >= c.maxY) continue;
      const dx = nx - c.x;
      const dz = nz - c.z;
      const minDist = radius + c.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.00001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        nx += (dx / dist) * push;
        nz += (dz / dist) * push;
      }
    }

    return { x: nx, z: nz, floorY };
  }

  // Raycast against boxes, cylinders, and terrain
  public raycastWorld(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): RaycastHit | null {
    let closestDist = maxDist;
    let hitMat: RaycastHit['material'] = 'stone';
    let didHit = false;

    const invDx = dx !== 0 ? 1 / dx : 1e9;
    const invDy = dy !== 0 ? 1 / dy : 1e9;
    const invDz = dz !== 0 ? 1 / dz : 1e9;

    // 1. AABB boxes
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      const t1 = (b.minX - ox) * invDx;
      const t2 = (b.maxX - ox) * invDx;
      const t3 = (b.minY - oy) * invDy;
      const t4 = (b.maxY - oy) * invDy;
      const t5 = (b.minZ - oz) * invDz;
      const t6 = (b.maxZ - oz) * invDz;

      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));

      if (tmax >= 0 && tmin <= tmax && tmin > 0.02 && tmin < closestDist) {
        closestDist = tmin;
        hitMat = b.material || 'stone';
        didHit = true;
      }
    }

    // 2. Cylinders (2D ray-circle + Y bounds)
    const a = dx * dx + dz * dz;
    if (a > 0.00001) {
      for (let i = 0; i < this.cylinders.length; i++) {
        const c = this.cylinders[i];
        const fx = ox - c.x;
        const fz = oz - c.z;
        const bCoef = 2 * (fx * dx + fz * dz);
        const cCoef = fx * fx + fz * fz - c.radius * c.radius;
        const disc = bCoef * bCoef - 4 * a * cCoef;
        if (disc < 0) continue;
        const t = (-bCoef - Math.sqrt(disc)) / (2 * a);
        if (t > 0.02 && t < closestDist) {
          const hy = oy + dy * t;
          if (hy >= c.minY && hy <= c.maxY) {
            closestDist = t;
            hitMat = c.material || 'wood';
            didHit = true;
          }
        }
      }
    }

    // 3. Terrain marching (fast coarse + refine)
    const step = 3.0;
    let prevT = 0;
    for (let t = step; t <= closestDist; t += step) {
      const px = ox + dx * t;
      const py = oy + dy * t;
      const pz = oz + dz * t;
      const th = getTerrainHeight(px, pz);
      if (py <= th) {
        // Binary refine between prevT and t
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          const my = oy + dy * mid;
          const mh = getTerrainHeight(ox + dx * mid, oz + dz * mid);
          if (my <= mh) hi = mid;
          else lo = mid;
        }
        closestDist = hi;
        hitMat = 'terrain';
        didHit = true;
        break;
      }
      prevT = t;
    }

    if (!didHit) return null;
    return {
      dist: closestDist,
      x: ox + dx * closestDist,
      y: oy + dy * closestDist,
      z: oz + dz * closestDist,
      material: hitMat
    };
  }
}

// Generate baked island terrain texture + minimap canvas from heightmap & roads
export function generateTerrainMapCanvas(size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    const wz = ((py / (size - 1)) - 0.5) * MAP_SIZE;
    for (let px = 0; px < size; px++) {
      const wx = ((px / (size - 1)) - 0.5) * MAP_SIZE;
      const h = getTerrainHeight(wx, wz);
      const slope = getTerrainSlope(wx, wz);
      const road = getRoadDistance(wx, wz);
      const idx = (py * size + px) * 4;

      // High-frequency organic noise
      const n1 = Math.sin(wx * 0.27) * Math.cos(wz * 0.23) * 0.5 + 0.5;
      const n2 = Math.sin(wx * 0.71 + wz * 0.53) * 0.5 + 0.5;
      const micro = (n1 * 0.65 + n2 * 0.35 - 0.5) * 18;

      let r = 0;
      let g = 0;
      let b = 0;

      if (h < WATER_LEVEL - 0.35) {
        // Deep to shallow sea floor
        const depth = Math.min(1, (WATER_LEVEL - h) / 3.2);
        r = 24 + (1 - depth) * 32;
        g = 62 + (1 - depth) * 48;
        b = 88 + (1 - depth) * 38;
      } else if (h < 1.35) {
        // Sandy shoreline & beach
        const t = Math.max(0, Math.min(1, (h - (WATER_LEVEL - 0.35)) / 1.7));
        r = 188 + t * 24 + micro * 0.7;
        g = 172 + t * 18 + micro * 0.6;
        b = 128 + t * 10 + micro * 0.5;
      } else {
        // Lush Erangel olive/meadow grass with elevation variation
        const elev = Math.min(1, (h - 1.35) / 14);
        r = 86 + elev * 28 + micro;
        g = 116 - elev * 10 + micro * 1.1;
        b = 58 + elev * 6 + micro * 0.5;

        // Rocky outcrops on steeper slopes
        if (slope > 0.34) {
          const rockT = Math.min(1, (slope - 0.34) / 0.32);
          r = r * (1 - rockT) + (122 + micro) * rockT;
          g = g * (1 - rockT) + (116 + micro) * rockT;
          b = b * (1 - rockT) + (105 + micro) * rockT;
        }
      }

      // Asphalt roads with gravel shoulders
      if (h > 0.6 && road.dist < road.halfWidth + 2.2) {
        if (road.dist < road.halfWidth) {
          const edgeFade = Math.max(0, (road.dist - (road.halfWidth - 0.7)) / 0.7);
          const asphalt = 58 + micro * 0.4;
          r = asphalt * (1 - edgeFade) + r * edgeFade;
          g = (asphalt + 2) * (1 - edgeFade) + g * edgeFade;
          b = (asphalt + 6) * (1 - edgeFade) + b * edgeFade;
          // Center yellow dashed line
          if (road.dist < 0.28 && Math.sin((wx + wz) * 0.85) > 0.1) {
            r = 212;
            g = 176;
            b = 72;
          }
        } else {
          // Dirt shoulder
          const shT = 1 - (road.dist - road.halfWidth) / 2.2;
          r = r * (1 - shT * 0.55) + 132 * shT * 0.55;
          g = g * (1 - shT * 0.55) + 118 * shT * 0.55;
          b = b * (1 - shT * 0.55) + 86 * shT * 0.55;
        }
      }

      // Subtle contour / hillshading
      const shade = 1 + (getTerrainHeight(wx + 2, wz - 2) - h) * 0.08;
      data[idx] = Math.max(0, Math.min(255, r * shade));
      data[idx + 1] = Math.max(0, Math.min(255, g * shade));
      data[idx + 2] = Math.max(0, Math.min(255, b * shade));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}
