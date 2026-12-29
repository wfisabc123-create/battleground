import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextures {
  concrete: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  roof: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  container: THREE.CanvasTexture;
  containerBump: THREE.CanvasTexture;
  metal: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  foliage: THREE.CanvasTexture;
  sandbag: THREE.CanvasTexture;
}

let cachedTextures: ProceduralTextures | null = null;

export function getProceduralTextures(): ProceduralTextures {
  if (cachedTextures) return cachedTextures;

  // 1. Concrete / plaster wall
  const [cConc, ctxConc] = createCanvas(256, 256);
  ctxConc.fillStyle = '#c4beaf';
  ctxConc.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 168 + Math.floor(Math.random() * 44);
    ctxConc.fillStyle = `rgba(${v},${v - 4},${v - 12},0.35)`;
    ctxConc.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  // Subtle panel seams & weathering streaks
  ctxConc.strokeStyle = 'rgba(70,66,58,0.22)';
  ctxConc.lineWidth = 2;
  ctxConc.strokeRect(0, 0, 256, 128);
  ctxConc.strokeRect(0, 128, 256, 128);
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * 256;
    const grad = ctxConc.createLinearGradient(x, 0, x, 60 + Math.random() * 90);
    grad.addColorStop(0, 'rgba(65,62,55,0.2)');
    grad.addColorStop(1, 'rgba(65,62,55,0)');
    ctxConc.fillStyle = grad;
    ctxConc.fillRect(x, 0, 4 + Math.random() * 8, 120);
  }

  // Concrete bump
  const [cConcB, ctxConcB] = createCanvas(256, 256);
  ctxConcB.fillStyle = '#808080';
  ctxConcB.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const v = 90 + Math.floor(Math.random() * 76);
    ctxConcB.fillStyle = `rgb(${v},${v},${v})`;
    ctxConcB.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  // 2. Brick wall
  const [cBrick, ctxBrick] = createCanvas(256, 256);
  ctxBrick.fillStyle = '#9c8f7d';
  ctxBrick.fillRect(0, 0, 256, 256);
  const bw = 32;
  const bh = 16;
  for (let row = 0; row < 16; row++) {
    const offset = (row % 2) * (bw / 2);
    for (let col = -1; col < 9; col++) {
      const r = 132 + Math.floor(Math.random() * 34);
      const g = 74 + Math.floor(Math.random() * 22);
      const b = 56 + Math.floor(Math.random() * 18);
      ctxBrick.fillStyle = `rgb(${r},${g},${b})`;
      ctxBrick.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
    }
  }

  // 3. Roof tile / metal shingle
  const [cRoof, ctxRoof] = createCanvas(256, 256);
  ctxRoof.fillStyle = '#6c382c';
  ctxRoof.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 16; col++) {
      const shade = 0.85 + Math.random() * 0.25;
      ctxRoof.fillStyle = `rgb(${Math.floor(115 * shade)},${Math.floor(56 * shade)},${Math.floor(42 * shade)})`;
      ctxRoof.fillRect(col * 16 + 1, row * 16 + 1, 14, 14);
      ctxRoof.fillStyle = 'rgba(0,0,0,0.22)';
      ctxRoof.fillRect(col * 16, row * 16 + 13, 16, 3);
    }
  }

  // 4. Wood crate / plank
  const [cWood, ctxWood] = createCanvas(256, 256);
  ctxWood.fillStyle = '#8b633d';
  ctxWood.fillRect(0, 0, 256, 256);
  for (let p = 0; p < 8; p++) {
    const y = p * 32;
    const tone = 115 + Math.floor(Math.random() * 26);
    ctxWood.fillStyle = `rgb(${tone + 18},${tone - 14},${tone - 46})`;
    ctxWood.fillRect(0, y, 256, 30);
    ctxWood.fillStyle = 'rgba(35,20,10,0.35)';
    ctxWood.fillRect(0, y + 30, 256, 2);
    for (let g = 0; g < 18; g++) {
      ctxWood.fillStyle = 'rgba(52,32,14,0.16)';
      ctxWood.fillRect(0, y + Math.random() * 28, 256, 1.5);
    }
  }

  // 5. Corrugated shipping container
  const [cCont, ctxCont] = createCanvas(256, 256);
  const [cContB, ctxContB] = createCanvas(256, 256);
  for (let x = 0; x < 256; x += 16) {
    const grad = ctxCont.createLinearGradient(x, 0, x + 16, 0);
    grad.addColorStop(0, '#c8cdd2');
    grad.addColorStop(0.25, '#f2f5f7');
    grad.addColorStop(0.55, '#d6dce2');
    grad.addColorStop(0.85, '#8c949c');
    grad.addColorStop(1, '#c8cdd2');
    ctxCont.fillStyle = grad;
    ctxCont.fillRect(x, 0, 16, 256);

    const bGrad = ctxContB.createLinearGradient(x, 0, x + 16, 0);
    bGrad.addColorStop(0, '#808080');
    bGrad.addColorStop(0.3, '#ffffff');
    bGrad.addColorStop(0.8, '#303030');
    bGrad.addColorStop(1, '#808080');
    ctxContB.fillStyle = bGrad;
    ctxContB.fillRect(x, 0, 16, 256);
  }
  // Rust & dirt weathering on container
  for (let i = 0; i < 45; i++) {
    ctxCont.fillStyle = 'rgba(115,65,32,0.16)';
    ctxCont.beginPath();
    ctxCont.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 14, 0, Math.PI * 2);
    ctxCont.fill();
  }
  ctxCont.strokeStyle = 'rgba(30,35,40,0.45)';
  ctxCont.lineWidth = 8;
  ctxCont.strokeRect(4, 4, 248, 248);

  // 6. Brushed tactical metal
  const [cMetal, ctxMetal] = createCanvas(256, 256);
  ctxMetal.fillStyle = '#5c6670';
  ctxMetal.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    const v = 70 + Math.floor(Math.random() * 55);
    ctxMetal.fillStyle = `rgba(${v},${v + 4},${v + 8},0.22)`;
    ctxMetal.fillRect(0, Math.random() * 256, 256, 1 + Math.random() * 2);
  }

  // 7. Ground detail bump
  const [cGrassB, ctxGrassB] = createCanvas(256, 256);
  ctxGrassB.fillStyle = '#808080';
  ctxGrassB.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 70 + Math.floor(Math.random() * 116);
    ctxGrassB.fillStyle = `rgb(${v},${v},${v})`;
    ctxGrassB.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  // 8. Tree bark
  const [cBark, ctxBark] = createCanvas(128, 256);
  ctxBark.fillStyle = '#4e3b2b';
  ctxBark.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 128;
    ctxBark.fillStyle = i % 2 === 0 ? 'rgba(30,20,12,0.45)' : 'rgba(105,82,60,0.28)';
    ctxBark.fillRect(x, 0, 2 + Math.random() * 4, 256);
  }

  // 9. Foliage canopy
  const [cFol, ctxFol] = createCanvas(128, 128);
  ctxFol.fillStyle = '#2e5928';
  ctxFol.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 320; i++) {
    const g = 75 + Math.floor(Math.random() * 58);
    ctxFol.fillStyle = `rgba(${Math.floor(g * 0.5)},${g},${Math.floor(g * 0.4)},0.6)`;
    ctxFol.beginPath();
    ctxFol.arc(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 6, 0, Math.PI * 2);
    ctxFol.fill();
  }

  // 10. Sandbag burlap
  const [cSand, ctxSand] = createCanvas(128, 128);
  ctxSand.fillStyle = '#a9956b';
  ctxSand.fillRect(0, 0, 128, 128);
  ctxSand.strokeStyle = 'rgba(72,58,36,0.25)';
  for (let i = 0; i < 128; i += 4) {
    ctxSand.beginPath();
    ctxSand.moveTo(i, 0);
    ctxSand.lineTo(i, 128);
    ctxSand.stroke();
    ctxSand.beginPath();
    ctxSand.moveTo(0, i);
    ctxSand.lineTo(128, i);
    ctxSand.stroke();
  }

  cachedTextures = {
    concrete: makeTexture(cConc, 2, 1),
    concreteBump: makeTexture(cConcB, 2, 1, false),
    brick: makeTexture(cBrick, 2, 1),
    roof: makeTexture(cRoof, 2, 2),
    wood: makeTexture(cWood, 1, 1),
    container: makeTexture(cCont, 1, 1),
    containerBump: makeTexture(cContB, 1, 1, false),
    metal: makeTexture(cMetal, 1, 1),
    grassBump: makeTexture(cGrassB, 42, 42, false),
    bark: makeTexture(cBark, 1, 2),
    foliage: makeTexture(cFol, 1, 1),
    sandbag: makeTexture(cSand, 2, 1)
  };

  return cachedTextures;
}
